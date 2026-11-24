import { APP_CONFIG } from '../constants/config.js';
import { ActiveChurch, AuthSession, ChurchMembership, ChurchRole, UserProfile } from '../types/auth.js';
import { parseAndValidateBirthDate } from '../utils/dateFormatter.js';
import { getGlobalSecureStorageAdapter, getGlobalStorageAdapter } from './storage.js';
import { getMobileSupabaseClient } from './supabase.js';

export class AuthService {
  private static instance: AuthService;

  private constructor() {}

  public static getInstance(): AuthService {
    if (!AuthService.instance) {
      AuthService.instance = new AuthService();
    }
    return AuthService.instance;
  }

  async signIn(email: string, password: string, options?: { timeoutMs?: number }): Promise<AuthSession> {
    const supabase = getMobileSupabaseClient();
    const timeoutMs = options?.timeoutMs ?? 15000;

    let timer: any = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Tempo limite de conexão excedido. Verifique sua conexão com a internet.'));
      }, timeoutMs);
    });

    try {
      const authPromise = supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      const { data, error } = await Promise.race([authPromise, timeoutPromise]);
      if (timer) clearTimeout(timer);

      if (error || !data.user || !data.session) {
        const msg = error?.message?.toLowerCase() || '';
        let friendlyMessage = 'Falha na autenticação. Verifique suas credenciais.';
        if (
          msg.includes('invalid login credentials') ||
          msg.includes('invalid credentials') ||
          msg.includes('user not found')
        ) {
          friendlyMessage = 'E-mail ou senha incorretos. Verifique seus dados.';
        } else if (msg.includes('email not confirmed')) {
          friendlyMessage = 'Seu e-mail ainda não foi confirmado. Verifique sua caixa de entrada.';
        } else if (
          msg.includes('network') ||
          msg.includes('failed to fetch') ||
          msg.includes('timeout') ||
          msg.includes('tempo limite') ||
          msg.includes('abort')
        ) {
          friendlyMessage = 'Não foi possível conectar ao servidor. Verifique sua conexão com a internet.';
        } else if (msg.includes('invalid api key')) {
          friendlyMessage = 'Falha na comunicação com o servidor de homologação.';
        } else if (error?.message) {
          friendlyMessage = error.message;
        }
        throw new Error(friendlyMessage);
      }

      const userId = data.user.id;
      const userEmail = data.user.email || email.trim();
      const profile = await this.fetchUserProfile(userId, userEmail);
      const churches = await this.fetchUserChurches(userId);

      const storage = getGlobalStorageAdapter();
      const storedChurchId = await storage.getItem(APP_CONFIG.storageKeys.activeChurchId);

      let activeChurch: ActiveChurch | null = null;
      if (storedChurchId) {
        const match = churches.find((c) => c.churchId === storedChurchId);
        if (match) {
          activeChurch = {
            id: match.churchId,
            name: match.churchName,
            slug: match.churchSlug,
            personId: match.personId || null,
            role: match.role,
          };
        }
      }

      if (!activeChurch && churches.length > 0) {
        const first = churches[0];
        activeChurch = {
          id: first.churchId,
          name: first.churchName,
          slug: first.churchSlug,
          personId: first.personId || null,
          role: first.role,
        };
        await storage.setItem(APP_CONFIG.storageKeys.activeChurchId, activeChurch.id);
      }

      let finalProfile = profile;
      if (activeChurch) {
        if (!activeChurch.personId && typeof (supabase as any).rpc === 'function') {
          try {
            const linked = await this.linkChurchPerson(activeChurch.id);
            if (linked?.personId) {
              activeChurch.personId = linked.personId;
              const match = churches.find((c) => c.churchId === activeChurch!.id);
              if (match) match.personId = linked.personId;
            }
          } catch {
            // Best-effort auto-link: prossegue normalmente caso conta não tenha person compatível ainda
          }
        }
        finalProfile = await this.fetchUserProfile(userId, userEmail, activeChurch.id, activeChurch.personId);
      }

      const session: AuthSession = {
        token: data.session.access_token,
        refreshToken: data.session.refresh_token,
        user: finalProfile,
        churches,
        activeChurch,
        expiresAt: (data.session.expires_at || 0) * 1000,
      };

      const secureStorage = getGlobalSecureStorageAdapter();
      await secureStorage.setItem(APP_CONFIG.storageKeys.userSession, JSON.stringify(session));
      await secureStorage.setItem(APP_CONFIG.storageKeys.authToken, session.token);
      return session;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async switchChurch(churchId: string, currentSession: AuthSession): Promise<AuthSession> {
    const match = currentSession.churches.find((c) => c.churchId === churchId);
    if (!match) {
      throw new Error('Você não possui vínculo ativo com esta igreja.');
    }
    const activeChurch: ActiveChurch = {
      id: match.churchId,
      name: match.churchName,
      slug: match.churchSlug,
      personId: match.personId || null,
      role: match.role,
    };

    if (!activeChurch.personId) {
      try {
        const linked = await this.linkChurchPerson(activeChurch.id);
        if (linked?.personId) {
          activeChurch.personId = linked.personId;
          match.personId = linked.personId;
        }
      } catch {
        // Offline/mock fallback
      }
    }

    let refreshedUser = currentSession.user;
    if (activeChurch.personId && currentSession.user?.id) {
      try {
        refreshedUser = await this.fetchUserProfile(
          currentSession.user.id,
          currentSession.user.email,
          activeChurch.id,
          activeChurch.personId
        );
      } catch {
        // Offline/mock fallback: preserve existing session user
      }
    }

    const updatedSession: AuthSession = {
      ...currentSession,
      user: refreshedUser,
      activeChurch,
    };
    const storage = getGlobalStorageAdapter();
    const secureStorage = getGlobalSecureStorageAdapter();
    await storage.setItem(APP_CONFIG.storageKeys.activeChurchId, churchId);
    await secureStorage.setItem(APP_CONFIG.storageKeys.userSession, JSON.stringify(updatedSession));
    return updatedSession;
  }

  async signOut(): Promise<void> {
    const supabase = getMobileSupabaseClient();
    await supabase.auth.signOut();
    const secureStorage = getGlobalSecureStorageAdapter();
    await secureStorage.removeItem(APP_CONFIG.storageKeys.userSession);
    await secureStorage.removeItem(APP_CONFIG.storageKeys.authToken);
  }

  async restoreSession(): Promise<AuthSession | null> {
    const secureStorage = getGlobalSecureStorageAdapter();
    const raw = await secureStorage.getItem(APP_CONFIG.storageKeys.userSession);
    if (!raw) return null;

    try {
      const session = JSON.parse(raw) as AuthSession;
      if (session.expiresAt && session.expiresAt < Date.now()) {
        await this.signOut();
        return null;
      }
      return session;
    } catch {
      await this.signOut();
      return null;
    }
  }

  async fetchUserProfile(
    userId: string,
    emailFallback?: string,
    churchId?: string,
    personId?: string | null
  ): Promise<UserProfile> {
    const supabase = getMobileSupabaseClient();
    let displayName = 'Membro Meu Chamado';
    let avatarUrl: string | null = null;
    let phone: string | null = null;
    let birthDate: string | null = null;
    let baptismDate: string | null = null;
    let createdAt = new Date().toISOString();
    let updatedAt = new Date().toISOString();

    try {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('auth_user_id, display_name, avatar_url, status, preferences, created_at, updated_at')
        .eq('auth_user_id', userId)
        .maybeSingle();

      if (!error && data) {
        displayName = data.display_name || displayName;
        avatarUrl = data.avatar_url || null;
        createdAt = data.created_at || createdAt;
        updatedAt = data.updated_at || updatedAt;
        const prefs = (data.preferences || {}) as Record<string, any>;
        phone = prefs.phone || null;
        birthDate = prefs.birth_date || null;
        baptismDate = prefs.baptism_date || null;
      }
    } catch {
      // Fallback
    }

    // If there is an active person record linked to this membership, fetch additional details
    if (personId && churchId) {
      try {
        const { data: personData, error: personError } = await supabase
          .from('people')
          .select('full_name, preferred_name, phone, birth_date')
          .eq('id', personId)
          .eq('church_id', churchId)
          .maybeSingle();

        if (!personError && personData) {
          if (personData.phone) phone = personData.phone;
          if (personData.birth_date) birthDate = personData.birth_date;
          if (!displayName || displayName === 'Membro Meu Chamado') {
            displayName = personData.preferred_name || personData.full_name || displayName;
          }
        }
      } catch {
        // Fallback
      }
    }

    return {
      id: userId,
      fullName: displayName,
      email: emailFallback || '',
      phone,
      avatarUrl,
      birthDate,
      baptismDate,
      createdAt,
      updatedAt,
    };
  }

  async updateUserProfile(
    userId: string,
    updates: {
      fullName: string;
      phone?: string | null;
      birthDate?: string | null;
    },
    churchId?: string,
    personId?: string | null
  ): Promise<UserProfile> {
    const trimmedName = updates.fullName.trim();
    if (!trimmedName) {
      throw new Error('O nome não pode estar em branco.');
    }
    if (trimmedName.length > 150) {
      throw new Error('O nome não pode exceder 150 caracteres.');
    }

    const trimmedPhone = updates.phone ? updates.phone.trim() : null;
    if (trimmedPhone && trimmedPhone.length > 30) {
      throw new Error('O telefone não pode exceder 30 caracteres.');
    }

    let validatedBirthDate: string | null = null;
    if (updates.birthDate && updates.birthDate.trim()) {
      const birthValidation = parseAndValidateBirthDate(updates.birthDate);
      if (!birthValidation.isValid) {
        throw new Error(birthValidation.error || 'Data de nascimento informada é inválida.');
      }
      validatedBirthDate = birthValidation.isoDate || null;
    }

    const supabase = getMobileSupabaseClient();
    const nowIso = new Date().toISOString();

    // 1. Fetch current preferences to preserve existing keys
    let currentPrefs: Record<string, any> = {};
    try {
      const { data } = await supabase
        .from('user_profiles')
        .select('preferences')
        .eq('auth_user_id', userId)
        .maybeSingle();
      if (data?.preferences) {
        currentPrefs = data.preferences as Record<string, any>;
      }
    } catch {
      // Ignore
    }

    const newPrefs = {
      ...currentPrefs,
      phone: trimmedPhone,
      birth_date: validatedBirthDate,
    };

    // 2. Update user_profiles (authenticated user has select & update RLS on auth_user_id = auth.uid())
    const { error: profileError } = await supabase
      .from('user_profiles')
      .update({
        display_name: trimmedName,
        preferences: newPrefs,
        updated_at: nowIso,
      })
      .eq('auth_user_id', userId);

    if (profileError) {
      throw new Error(profileError.message || 'Falha ao atualizar perfil.');
    }

    // 3. If linked to a person record in the active church, also sync name, phone and birth_date to people
    if (personId && churchId) {
      try {
        await supabase
          .from('people')
          .update({
            full_name: trimmedName,
            preferred_name: trimmedName,
            phone: trimmedPhone,
            phone_normalized: trimmedPhone ? trimmedPhone.replace(/\D/g, '') : null,
            birth_date: validatedBirthDate,
            updated_at: nowIso,
          })
          .eq('id', personId)
          .eq('church_id', churchId);
      } catch {
        // Person record sync is best-effort depending on role
      }
    }

    // 4. Update stored session in secure storage so offline cache and active state stay in sync
    const secureStorage = getGlobalSecureStorageAdapter();
    const raw = await secureStorage.getItem(APP_CONFIG.storageKeys.userSession);
    let sessionUserEmail = '';
    let sessionAvatarUrl: string | null = null;
    let sessionBaptismDate: string | null = null;
    if (raw) {
      try {
        const session = JSON.parse(raw) as AuthSession;
        sessionUserEmail = session.user.email;
        sessionAvatarUrl = session.user.avatarUrl || null;
        sessionBaptismDate = session.user.baptismDate || null;
        session.user = {
          ...session.user,
          fullName: trimmedName,
          phone: trimmedPhone,
          birthDate: validatedBirthDate,
          updatedAt: nowIso,
        };
        await secureStorage.setItem(APP_CONFIG.storageKeys.userSession, JSON.stringify(session));
      } catch {
        // Ignore
      }
    }

    return {
      id: userId,
      fullName: trimmedName,
      email: sessionUserEmail,
      phone: trimmedPhone,
      avatarUrl: sessionAvatarUrl,
      birthDate: validatedBirthDate,
      baptismDate: sessionBaptismDate,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  async fetchUserChurches(userId: string): Promise<ChurchMembership[]> {
    const supabase = getMobileSupabaseClient();
    try {
      let query: any = supabase
        .from('church_memberships')
        .select('id, church_id, person_id, role, status, accepted_at, churches(name, short_name)')
        .eq('auth_user_id', userId)
        .eq('status', 'active');

      if (typeof query.not === 'function') {
        query = query.not('accepted_at', 'is', null);
      }

      const { data, error } = await query;

      if (!error && data && Array.isArray(data)) {
        return data
          .filter((item: any) => Boolean(item.accepted_at))
          .map((item: any) => {
            const churchInfo = Array.isArray(item.churches) ? item.churches[0] : item.churches;
            return {
              id: item.id,
              userId,
              churchId: item.church_id,
              personId: item.person_id || null,
              role: (item.role as ChurchRole) || 'member',
              status: item.status || 'active',
              churchName: churchInfo?.name || 'Igreja',
              churchSlug: churchInfo?.short_name || 'igreja',
              joinedAt: item.accepted_at || new Date().toISOString(),
            };
          });
      }
    } catch {
      // Fallback below
    }

    return [];
  }

  async linkChurchPerson(churchId: string): Promise<{ personId: string; personName: string; status: string }> {
    const supabase = getMobileSupabaseClient();
    const { data, error } = await supabase.rpc('link_church_membership_person', {
      target_church_id: churchId,
      target_person_id: null,
    });

    if (error) {
      throw new Error(error.message || 'Falha ao vincular pessoa à congregação ativa.');
    }

    if (!data || !Array.isArray(data) || data.length === 0) {
      throw new Error('Nenhum resultado retornado pelo serviço de vinculação.');
    }

    const row = data[0];
    const personId = row.person_id;
    const personName = row.person_name;
    const status = row.status;

    // Atualiza a sessão local em cache com o novo personId
    try {
      const secureStorage = getGlobalSecureStorageAdapter();
      const raw = await secureStorage.getItem(APP_CONFIG.storageKeys.userSession);
      if (raw) {
        const session = JSON.parse(raw) as AuthSession;
        if (session.activeChurch && session.activeChurch.id === churchId) {
          session.activeChurch.personId = personId;
        }
        const membership = session.churches.find((c) => c.churchId === churchId);
        if (membership) {
          membership.personId = personId;
        }
        await secureStorage.setItem(APP_CONFIG.storageKeys.userSession, JSON.stringify(session));
      }
    } catch {
      // Ignorar falha de cache local
    }

    return {
      personId,
      personName,
      status,
    };
  }
}

export const authService = AuthService.getInstance();
