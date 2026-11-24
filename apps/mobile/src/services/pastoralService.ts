import { ActionCategory, ActionPriority, NextStepAction, PersonUnderCare, VisitorRecord } from '../types/pastoral.js';
import { SpiritualGiftsTestResult } from '../types/gifts.js';
import { giftsService } from './giftsService.js';
import { getMobileSupabaseClient } from './supabase.js';

const ADMIN_ROLES = ['owner', 'administrator', 'pastor'];
const PASTORAL_SECRET_ROLES = ['owner', 'pastor'];
const LEADER_ROLES = ['leader', 'cell_leader', 'discipler'];

export class PastoralService {
  private static instance: PastoralService;

  private constructor() {}

  public static getInstance(): PastoralService {
    if (!PastoralService.instance) {
      PastoralService.instance = new PastoralService();
    }
    return PastoralService.instance;
  }

  async getPeopleUnderCare(churchId: string, callerRole?: string, leaderId?: string): Promise<PersonUnderCare[]> {
    if (!callerRole || callerRole === 'member') {
      return [];
    }

    const supabase = getMobileSupabaseClient();
    try {
      let query = supabase
        .from('people')
        .select('id, church_id, full_name, email, phone, photo_url, situation, primary_leader_id')
        .eq('church_id', churchId)
        .neq('situation', 'archived');

      // Leaders only see people assigned to them; Admins/Pastors see all people in the church
      if (LEADER_ROLES.includes(callerRole)) {
        if (!leaderId) return [];
        query = query.eq('primary_leader_id', leaderId);
      } else if (!ADMIN_ROLES.includes(callerRole)) {
        return [];
      }

      const { data, error } = await query;
      if (error || !data) return [];

      const personIds = data.map((item: any) => item.id);
      if (personIds.length === 0) return [];

      // Query real person_journeys for these people
      const { data: journeysData } = await supabase
        .from('person_journeys')
        .select('id, person_id, current_milestone_id, progress_percent, status')
        .eq('church_id', churchId)
        .in('person_id', personIds);

      // Collect milestone IDs needed to resolve milestone titles
      const milestoneIds = (journeysData || [])
        .map((j: any) => j.current_milestone_id)
        .filter((id): id is string => Boolean(id));

      const milestoneMap = new Map<string, string>();
      if (milestoneIds.length > 0) {
        const { data: milestonesData } = await supabase
          .from('journey_milestones')
          .select('id, display_name, internal_key')
          .in('id', milestoneIds);
        if (milestonesData) {
          for (const m of milestonesData) {
            milestoneMap.set(m.id, m.display_name || m.internal_key);
          }
        }
      }

      // Query pending next_steps for action count and overdue check (respecting visibility = 'pastoral')
      const { data: nextStepsData } = await supabase
        .from('next_steps')
        .select('id, person_id, due_at, status, visibility')
        .eq('church_id', churchId)
        .in('person_id', personIds)
        .in('status', ['pending', 'in_progress']);

      // Query active church_memberships to resolve real roles for these people (BLOCO D)
      const { data: membershipsData } = await supabase
        .from('church_memberships')
        .select('person_id, role, status')
        .eq('church_id', churchId)
        .eq('status', 'active')
        .in('person_id', personIds);

      const rolesByPerson = new Map<string, string>();
      for (const m of membershipsData || []) {
        if (m.person_id && m.role) {
          rolesByPerson.set(m.person_id, m.role);
        }
      }

      const now = new Date();
      const journeysByPerson = new Map<string, any>();
      for (const j of journeysData || []) {
        journeysByPerson.set(j.person_id, j);
      }

      const canSeePastoral = PASTORAL_SECRET_ROLES.includes(callerRole);
      const actionsByPerson = new Map<string, { count: number; hasOverdue: boolean }>();
      for (const ns of nextStepsData || []) {
        if (!canSeePastoral && ns.visibility === 'pastoral') continue;
        const prev = actionsByPerson.get(ns.person_id) || { count: 0, hasOverdue: false };
        const isOverdue = ns.due_at ? new Date(ns.due_at) < now : false;
        actionsByPerson.set(ns.person_id, {
          count: prev.count + 1,
          hasOverdue: prev.hasOverdue || isOverdue,
        });
      }

      return data.map((item: any) => {
        const pj = journeysByPerson.get(item.id);
        const actions = actionsByPerson.get(item.id) || { count: 0, hasOverdue: false };
        const milestoneTitle = pj?.current_milestone_id
          ? milestoneMap.get(pj.current_milestone_id) || 'Em andamento'
          : pj
          ? (Number(pj.progress_percent) === 100 ? 'Concluída' : 'Integração')
          : 'Não iniciada';

        return {
          id: item.id,
          churchId,
          fullName: item.full_name || 'Membro',
          email: item.email,
          phone: item.phone,
          avatarUrl: item.photo_url,
          role: (rolesByPerson.get(item.id) || 'member') as any,
          journeyStarted: Boolean(pj),
          journeyProgress:
            pj?.progress_percent !== undefined && pj?.progress_percent !== null
              ? Number(pj.progress_percent)
              : 0,
          currentMilestoneTitle: milestoneTitle,
          pendingActionsCount: actions.count,
          hasOverdueAction: actions.hasOverdue,
        };
      });
    } catch {
      return [];
    }
  }

  async getPendingActions(churchId: string, callerRole?: string, leaderId?: string): Promise<NextStepAction[]> {
    if (!callerRole || callerRole === 'member') {
      return [];
    }

    const supabase = getMobileSupabaseClient();
    try {
      // Query sem embed ambíguo `people(...)` (next_steps possui múltiplas FKs para public.people: PGRST201)
      let query = supabase
        .from('next_steps')
        .select('id, church_id, person_id, title, description, priority, due_at, status, visibility, created_at, responsible_person_id, milestone_id, action_key')
        .eq('church_id', churchId)
        .in('status', ['pending', 'in_progress']);

      if (LEADER_ROLES.includes(callerRole)) {
        if (!leaderId) return [];
        query = query.eq('responsible_person_id', leaderId);
      } else if (!ADMIN_ROLES.includes(callerRole)) {
        return [];
      }

      const { data, error } = await query;
      if (error || !data) return [];

      const canSeePastoral = PASTORAL_SECRET_ROLES.includes(callerRole);
      const visibleRows = data.filter((item: any) => canSeePastoral || item.visibility !== 'pastoral');

      // Resolver nomes de pessoas separadamente sem depender de FK única no PostgREST
      const missingNameIds = Array.from(
        new Set(
          visibleRows
            .filter((item: any) => !item.people?.full_name && item.person_id)
            .map((item: any) => item.person_id)
        )
      );
      const peopleMap = new Map<string, string>();
      if (missingNameIds.length > 0) {
        try {
          const { data: peopleRows } = await supabase
            .from('people')
            .select('id, full_name')
            .eq('church_id', churchId)
            .in('id', missingNameIds);
          for (const p of peopleRows || []) {
            if (p.id && p.full_name) peopleMap.set(p.id, p.full_name);
          }
        } catch {
          // Fallback para mocks que não simulam tabela people separada
        }
      }

      return visibleRows.map((item: any) => {
        const personInfo = Array.isArray(item.people) ? item.people[0] : item.people;
        return {
          id: item.id,
          churchId: item.church_id,
          personId: item.person_id,
          personName: personInfo?.full_name || peopleMap.get(item.person_id) || 'Pessoa',
          category: (item.action_key as ActionCategory) || 'outro',
          priority: (item.priority as ActionPriority) || 'medium',
          milestoneId: item.milestone_id || null,
          actionKey: item.action_key || null,
          title: item.title,
          description: item.description,
          dueDate: item.due_at,
          status: item.status,
          visibility: item.visibility || 'leaders',
          createdAt: item.created_at,
        };
      });
    } catch {
      return [];
    }
  }

  async getMyNextSteps(
    personId: string,
    churchId: string,
    callerRole?: string,
    client?: any,
  ): Promise<NextStepAction[]> {
    if (!personId || !churchId) return [];
    const supabase = client ?? getMobileSupabaseClient();
    try {
      const { data, error } = await supabase
        .from('next_steps')
        .select('id, church_id, person_id, title, description, priority, due_at, status, visibility, created_at, milestone_id, action_key')
        .eq('church_id', churchId)
        .eq('person_id', personId)
        .in('status', ['pending', 'in_progress']);

      if (error || !data) return [];

      const canSeePastoral = Boolean(callerRole && PASTORAL_SECRET_ROLES.includes(callerRole));
      return data
        .filter((item: any) => {
          if (item.visibility === 'pastoral' && !canSeePastoral) return false;
          // Membros veem apenas passos direcionados à pessoa (ou sem visibilidade restrita a líderes/admin)
          if (!callerRole || callerRole === 'member' || callerRole === 'volunteer') {
            return !item.visibility || item.visibility === 'person';
          }
          return true;
        })
        .map((item: any) => ({
          id: item.id,
          churchId: item.church_id,
          personId: item.person_id,
          personName: 'Você',
          category: (item.action_key as ActionCategory) || 'discipulado',
          priority: (item.priority as ActionPriority) || 'medium',
          milestoneId: item.milestone_id || null,
          actionKey: item.action_key || null,
          title: item.title,
          description: item.description,
          dueDate: item.due_at,
          status: item.status,
          visibility: item.visibility || 'person',
          createdAt: item.created_at,
        }));
    } catch {
      return [];
    }
  }

  async completeAction(actionId: string, notes?: string, churchId?: string): Promise<void> {
    const supabase = getMobileSupabaseClient();
    let query: any = supabase
      .from('next_steps')
      .update({
        status: 'completed',
        completed_at: new Date().toISOString(),
        completion_notes: notes || null,
      })
      .eq('id', actionId);
    if (churchId && typeof query?.eq === 'function') {
      query = query.eq('church_id', churchId);
    }
    await query;
  }

  async createNextStep(action: Omit<NextStepAction, 'id' | 'createdAt' | 'status'>): Promise<NextStepAction> {
    const supabase = getMobileSupabaseClient();

    const clientRequestId =
      action.clientRequestId ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            const v = c === 'x' ? r : (r & 0x3) | 0x8;
            return v.toString(16);
          }));

    // 1. Tentar RPC canônica com validação de permissão, integridade e deduplicação
    try {
      // 1. Invocação atômica da RPC v2 com todos os 10 parâmetros
      let rpcData: any = null;
      let rpcError: any = null;

      const v2Res = await supabase.rpc('create_manual_next_step_v2', {
        target_person_id: action.personId,
        step_title: action.title,
        client_request_id: clientRequestId,
        step_description: action.description || null,
        step_reason: (action as any).reason || null,
        step_priority: action.priority || 'medium',
        step_due_at: action.dueDate || null,
        target_responsible_person_id: action.assignedToId || null,
        target_milestone_id: action.milestoneId || null,
        target_action_key: action.actionKey || null,
      });

      rpcData = v2Res.data;
      rpcError = v2Res.error;

      // Fallback para RPC legada de 8 parâmetros caso a v2 não exista no schema remoto (ex: ambiente desatualizado)
      if (rpcError) {
        const msg = (rpcError.message || '').toLowerCase();
        const code = (rpcError as any).code || '';
        const isFunctionMissing =
          code === '42883' ||
          code === 'PGRST202' ||
          msg.includes('could not find the function') ||
          msg.includes('function not found') ||
          (msg.includes('function') && (msg.includes('does not exist') || msg.includes('não existe') || msg.includes('not found')));

        if (isFunctionMissing) {
          const legacyRes = await supabase.rpc('create_manual_next_step', {
            target_person_id: action.personId,
            step_title: action.title,
            client_request_id: clientRequestId,
            step_description: action.description || null,
            step_reason: (action as any).reason || null,
            step_priority: action.priority || 'medium',
            step_due_at: action.dueDate || null,
            target_responsible_person_id: action.assignedToId || null,
          });
          rpcData = legacyRes.data;
          rpcError = legacyRes.error;
        }
      }

      if (!rpcError && rpcData) {
        const createdRow = Array.isArray(rpcData) ? rpcData[0] : rpcData;
        const newStepId = createdRow?.next_step_id || createdRow?.id;

        // Sem reconciliação por UPDATE secundário: a criação na v2 já é atômica e definitiva
        return {
          id: newStepId || `ns_${Date.now()}`,
          churchId: action.churchId,
          personId: action.personId,
          personName: action.personName,
          category: action.category || 'outro',
          priority: action.priority || 'medium',
          milestoneId: action.milestoneId || null,
          actionKey: action.actionKey || null,
          title: action.title,
          description: action.description,
          assignedToId: action.assignedToId || null,
          dueDate: action.dueDate || null,
          status: 'pending',
          createdAt: new Date().toISOString(),
          clientRequestId,
        };
      }

      if (rpcError) {
        const msg = (rpcError.message || '').toLowerCase();
        const code = (rpcError as any).code || '';

        // Detecção estrita de RPC inexistente no schema do banco
        const isFunctionMissing =
          code === '42883' ||
          code === 'PGRST202' ||
          msg.includes('could not find the function') ||
          msg.includes('function not found') ||
          (msg.includes('function') && (msg.includes('does not exist') || msg.includes('não existe') || msg.includes('not found')));

        if (!isFunctionMissing) {
          // Erros de permissão, regras de negócio, integridade: lançar sem bypass
          if (
            msg.includes('permissão') ||
            msg.includes('autorizado') ||
            msg.includes('permission') ||
            msg.includes('unauthorized') ||
            code === '42501'
          ) {
            throw new Error(rpcError.message || 'Você não possui permissão para criar próximos passos para esta pessoa.');
          }

          if (msg.includes('autenticado') || code === '401') {
            throw new Error(rpcError.message || 'Sua sessão expirou. Entre novamente.');
          }

          if (msg.includes('não foi encontrada') || msg.includes('arquivada') || msg.includes('não encontrada')) {
            throw new Error(rpcError.message || 'A pessoa não foi encontrada ou está arquivada.');
          }

          if (msg.includes('mesma igreja') || msg.includes('cross-tenant')) {
            throw new Error(rpcError.message || 'O responsável não pertence à mesma igreja.');
          }

          if (msg.includes('passado')) {
            throw new Error(rpcError.message || 'O prazo não pode estar no passado.');
          }

          if (msg.includes('3 caracteres') || msg.includes('caracteres')) {
            throw new Error(rpcError.message || 'O título deve possuir pelo menos 3 caracteres.');
          }

          // Demais erros da RPC: repassar sem bypass silencioso
          throw new Error(rpcError.message || 'Falha ao executar validação pastoral do próximo passo.');
        }
      }
    } catch (err: any) {
      const errMsg = (err?.message || '').toLowerCase();
      const isMissingRpc =
        errMsg.includes('could not find the function') ||
        errMsg.includes('function not found') ||
        (errMsg.includes('function') && (errMsg.includes('does not exist') || errMsg.includes('não existe') || errMsg.includes('not found')));

      if (!isMissingRpc) {
        throw err;
      }
      // Apenas se a função realmente não existir no banco, continua para o fallback resiliente
    }

    // 2. Fallback resiliente usando schema exato de public.next_steps (sem coluna inexistente category)
    // Validação preventiva no fallback
    if (!action.title || action.title.trim().length < 3) {
      throw new Error('O título deve possuir pelo menos 3 caracteres.');
    }
    if (action.dueDate && new Date(action.dueDate).getTime() < Date.now() - 60000) {
      throw new Error('O prazo não pode estar no passado.');
    }

    // Verificação de idempotência no fallback se client_request_id já foi registrado
    if (clientRequestId) {
      try {
        const query = supabase.from('next_steps').select('id, church_id, person_id, title, description, priority, responsible_person_id, due_at, status, created_at');
        if (query && typeof query.eq === 'function') {
          const { data: existing } = await query.eq('client_request_id', clientRequestId).maybeSingle();
          if (existing) {
            return {
              id: existing.id,
              churchId: existing.church_id,
              personId: existing.person_id,
              personName: action.personName,
              category: action.category || 'outro',
              priority: (existing.priority as ActionPriority) || action.priority || 'medium',
              title: existing.title,
              description: existing.description,
              assignedToId: existing.responsible_person_id,
              dueDate: existing.due_at,
              status: (existing.status as any) || 'pending',
              createdAt: existing.created_at,
              clientRequestId,
            };
          }
        }
      } catch {
        // Caso a query de idempotência falhe por falta de suporte no mock, segue para o insert
      }
    }

    const { data, error } = await supabase
      .from('next_steps')
      .insert({
        church_id: action.churchId,
        person_id: action.personId,
        milestone_id: action.milestoneId || null,
        action_key: action.actionKey || null,
        title: action.title.trim(),
        description: action.description ? action.description.trim() : null,
        priority: action.priority || 'medium',
        responsible_person_id: action.assignedToId || null,
        due_at: action.dueDate || null,
        status: 'pending',
        origin: 'manual',
        client_request_id: clientRequestId,
      })
      .select()
      .single();

    if (error || !data) {
      const errorMsg = error?.message || 'Falha ao registrar novo próximo passo.';
      if (errorMsg.toLowerCase().includes('violates row-level security') || error?.code === '42501') {
        throw new Error('Você não possui permissão para criar próximos passos para esta pessoa.');
      }
      throw new Error(errorMsg);
    }

    return {
      id: data.id,
      churchId: data.church_id,
      personId: data.person_id,
      personName: action.personName,
      category: action.category || 'outro',
      priority: (data.priority as ActionPriority) || action.priority || 'medium',
      milestoneId: data.milestone_id || action.milestoneId || null,
      actionKey: data.action_key || action.actionKey || null,
      title: data.title,
      description: data.description,
      assignedToId: data.responsible_person_id,
      dueDate: data.due_at,
      status: 'pending',
      createdAt: data.created_at,
      clientRequestId,
    };
  }

  async getVisitors(churchId: string, callerRole?: string): Promise<VisitorRecord[]> {
    if (!callerRole || callerRole === 'member') {
      return [];
    }

    if (!ADMIN_ROLES.includes(callerRole) && !LEADER_ROLES.includes(callerRole)) {
      return [];
    }

    const supabase = getMobileSupabaseClient();
    // Visitors are stored in 'people' table with situation = 'visitor' (public.people não possui coluna 'notes')
    const { data, error } = await supabase
      .from('people')
      .select('id, church_id, full_name, phone, email, origin, metadata, created_at')
      .eq('church_id', churchId)
      .eq('situation', 'visitor')
      .order('created_at', { ascending: false });

    if (error || !data) return [];

    const visitorIds = data.map((v: any) => v.id).filter(Boolean);
    const consentByPerson = new Map<string, any>();
    const attemptByPerson = new Map<string, any>();

    if (visitorIds.length > 0) {
      try {
        const { data: consents } = await supabase
          .from('person_contact_consents')
          .select('person_id, status, channel_preference, visit_origin, origin_details, notes')
          .eq('church_id', churchId)
          .in('person_id', visitorIds);
        for (const c of consents || []) {
          if (c.person_id && !consentByPerson.has(c.person_id)) {
            consentByPerson.set(c.person_id, c);
          }
        }
      } catch {
        // Consent enrichment is best-effort
      }

      try {
        const { data: attempts } = await supabase
          .from('welcome_contact_attempts')
          .select('person_id, outcome, channel, attempted_at, notes')
          .eq('church_id', churchId)
          .in('person_id', visitorIds)
          .order('attempted_at', { ascending: false });
        for (const a of attempts || []) {
          if (a.person_id && !attemptByPerson.has(a.person_id)) {
            attemptByPerson.set(a.person_id, a);
          }
        }
      } catch {
        // Attempt enrichment is best-effort
      }
    }

    const ORIGIN_LABELS: Record<string, string> = {
      sunday_service: 'Culto de Domingo',
      life_group: 'Pequeno Grupo / Life',
      event: 'Evento Especial',
      visitor: 'Recepção / Culto',
      manual: 'Cadastro Direto',
    };

    return data.map((v: any) => {
      const consent = consentByPerson.get(v.id);
      const attempt = attemptByPerson.get(v.id);
      const meta = (v.metadata || {}) as Record<string, any>;
      const originKey = consent?.visit_origin || meta.visit_origin || v.origin || 'visitor';
      const wantsContact = consent ? consent.status !== 'denied' && consent.status !== 'revoked' : true;

      let status: VisitorRecord['status'] = 'visited';
      if (attempt) {
        status = attempt.outcome === 'contacted' ? 'contacted' : 'contacted';
      }

      return {
        id: v.id,
        churchId: v.church_id,
        fullName: v.full_name || 'Visitante',
        phone: v.phone,
        email: v.email,
        visitDate: v.created_at,
        howDidYouHear:
          consent?.origin_details ||
          meta.how_did_you_hear ||
          ORIGIN_LABELS[originKey] ||
          'Recepção / Culto',
        wantsContact,
        status,
        notes: attempt?.notes || consent?.notes || null,
        createdAt: v.created_at,
      };
    });
  }

  async registerWelcomeContactAttempt(
    churchId: string,
    personId: string,
    callerRole: string | undefined,
    params: {
      channel?: 'whatsapp' | 'phone_call' | 'email' | 'in_person';
      outcome?: 'contacted' | 'no_answer' | 'message_sent' | 'needs_callback';
      notes?: string;
    } = {},
  ): Promise<void> {
    if (
      !callerRole ||
      (!ADMIN_ROLES.includes(callerRole) && !LEADER_ROLES.includes(callerRole) && callerRole !== 'volunteer')
    ) {
      throw new Error('Permissão insuficiente para registrar contato de acolhimento.');
    }

    const supabase = getMobileSupabaseClient();
    const { error } = await supabase.rpc('register_welcome_contact_attempt', {
      p_church_id: churchId,
      p_person_id: personId,
      p_next_step_id: null,
      p_channel: params.channel || 'whatsapp',
      p_outcome: params.outcome || 'contacted',
      p_next_action: null,
      p_notes: (params.notes || '').trim() || 'Contato registrado via aplicativo mobile.',
    });

    if (error) {
      throw new Error(error.message || 'Não foi possível registrar a tentativa de acolhimento.');
    }
  }

  async convertVisitorToMember(visitorId: string, churchId: string, callerRole?: string): Promise<void> {
    if (!callerRole || (!ADMIN_ROLES.includes(callerRole) && !LEADER_ROLES.includes(callerRole))) {
      throw new Error('Apenas líderes ou administradores podem converter visitantes em membros.');
    }

    const supabase = getMobileSupabaseClient();
    const { error } = await supabase
      .from('people')
      .update({
        situation: 'member',
        updated_at: new Date().toISOString(),
      })
      .eq('id', visitorId)
      .eq('church_id', churchId);

    if (error) {
      throw new Error(error.message || 'Falha ao converter visitante em membro.');
    }
  }

  async getPersonGifts(
    personId: string,
    churchId: string,
    callerRole?: string,
    leaderId?: string,
    options?: { userProfileId?: string; isSelf?: boolean }
  ): Promise<SpiritualGiftsTestResult | null> {
    if (!callerRole || callerRole === 'member') {
      return null;
    }

    if (!ADMIN_ROLES.includes(callerRole) && !LEADER_ROLES.includes(callerRole)) {
      return null;
    }

    const resolvedIsSelf =
      options?.isSelf !== undefined ? options.isSelf : (Boolean(leaderId) && personId === leaderId);

    // Scoped strictly to personId and churchId with isSelf isolation
    return giftsService.getLastResult(personId, churchId, {
      ...options,
      isSelf: resolvedIsSelf,
    });
  }
}

export const pastoralService = PastoralService.getInstance();
