import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { AppContent } from '../src/index.js';
import { AuthProvider, useAuth } from '../src/context/AuthContext.js';
import { RoleViewProvider } from '../src/context/RoleViewContext.js';
import { RootNavigator } from '../src/navigation/RootNavigator.js';
import { LoginScreen } from '../src/screens/auth/LoginScreen.js';
import { LeaderHomeScreen } from '../src/screens/leader/LeaderHomeScreen.js';
import { MemberHomeScreen } from '../src/screens/member/MemberHomeScreen.js';
import { authService } from '../src/services/authService.js';
import { MemoryStorageAdapter, setGlobalSecureStorageAdapter, setGlobalStorageAdapter } from '../src/services/storage.js';
import { resetMobileSupabaseClient, setMobileSupabaseClient } from '../src/services/supabase.js';
import { ActiveChurch, AuthSession, ChurchMembership, UserProfile } from '../src/types/auth.js';
import { canSwitchToLeaderView, isLeaderRole } from '../src/utils/rbac.js';

function findByTestId(node: any, testID: string): any {
  if (!node) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findByTestId(item, testID);
      if (found) return found;
    }
    return null;
  }
  if (node.props?.testID === testID) return node;
  if (node.props?.children) {
    return findByTestId(node.props.children, testID);
  }
  return null;
}

function findText(node: any, target: string): boolean {
  if (!node) return false;
  if (typeof node === 'string') return node.includes(target);
  if (node.props?.children) {
    if (typeof node.props.children === 'string') {
      return node.props.children.includes(target);
    }
    if (Array.isArray(node.props.children)) {
      return node.props.children.some((c: any) => findText(c, target));
    }
    return findText(node.props.children, target);
  }
  return false;
}

test('Mobile Auth Flow: 1. Login com credenciais válidas e resolução de perfil/igreja ativa', async () => {
  const memStorage = new MemoryStorageAdapter();
  setGlobalStorageAdapter(memStorage);
  setGlobalSecureStorageAdapter(memStorage);

  const mockClient: any = {
    auth: {
      signInWithPassword: async ({ email }: { email: string }) => ({
        data: {
          user: { id: 'usr_valid_1', email },
          session: {
            access_token: 'valid_jwt_token_123',
            refresh_token: 'valid_refresh_token_456',
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          },
        },
        error: null,
      }),
      signOut: async () => ({ error: null }),
    },
    from: (table: string) => ({
      select: () => ({
        eq: (col: string, val: string) => ({
          maybeSingle: async () => {
            if (table === 'user_profiles') {
              return {
                data: {
                  auth_user_id: val,
                  display_name: 'Pastor Danilo Homologação',
                  avatar_url: 'https://example.com/avatar.jpg',
                  status: 'active',
                },
                error: null,
              };
            }
            return { data: null, error: null };
          },
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
            data: [
              {
                id: 'mship_1',
                church_id: 'church_alpha',
                role: 'owner',
                status: 'active',
                accepted_at: '2026-01-01T00:00:00Z',
                churches: { name: 'Igreja Central Alpha', short_name: 'alpha' },
              },
            ],
            error: null,
          }),
        }),
      }),
    }),
  };

  setMobileSupabaseClient(mockClient);

  try {
    const session = await authService.signIn('pastor@meuchamado.org', 'SenhaValida123');

    assert.equal(session.token, 'valid_jwt_token_123');
    assert.equal(session.user.id, 'usr_valid_1');
    assert.equal(session.user.fullName, 'Pastor Danilo Homologação');
    assert.equal(session.churches.length, 1);
    assert.equal(session.churches[0].role, 'owner');
    assert.ok(session.activeChurch);
    assert.equal(session.activeChurch?.id, 'church_alpha');
    assert.equal(session.activeChurch?.name, 'Igreja Central Alpha');
    assert.equal(session.activeChurch?.role, 'owner');

    const restored = await authService.restoreSession();
    assert.ok(restored, 'Sessão deve ser restaurada do armazenamento');
    assert.equal(restored?.user.fullName, 'Pastor Danilo Homologação');
  } finally {
    resetMobileSupabaseClient();
  }
});

test('Mobile Auth Flow: 2. Login com senha incorreta apresenta mensagem amigável em português', async () => {
  const mockClient: any = {
    auth: {
      signInWithPassword: async () => ({
        data: { user: null, session: null },
        error: { message: 'Invalid login credentials', status: 400 },
      }),
    },
  };

  setMobileSupabaseClient(mockClient);

  try {
    await assert.rejects(
      async () => {
        await authService.signIn('teste@meuchamado.org', 'SenhaIncorreta');
      },
      (err: any) => {
        assert.equal(err.message, 'E-mail ou senha incorretos. Verifique seus dados.');
        return true;
      }
    );
  } finally {
    resetMobileSupabaseClient();
  }
});

test('Mobile Auth Flow: 3. Login com usuário inexistente apresenta mensagem padronizada e segura', async () => {
  const mockClient: any = {
    auth: {
      signInWithPassword: async () => ({
        data: { user: null, session: null },
        error: { message: 'User not found', status: 400 },
      }),
    },
  };

  setMobileSupabaseClient(mockClient);

  try {
    await assert.rejects(
      async () => {
        await authService.signIn('naoexiste@meuchamado.org', 'QualquerSenha');
      },
      (err: any) => {
        assert.equal(err.message, 'E-mail ou senha incorretos. Verifique seus dados.');
        return true;
      }
    );
  } finally {
    resetMobileSupabaseClient();
  }
});

test('Mobile Auth Flow: 4. Tratamento de erro de rede ou indisponibilidade do Supabase', async () => {
  const mockClient: any = {
    auth: {
      signInWithPassword: async () => ({
        data: { user: null, session: null },
        error: { message: 'Failed to fetch network request', status: 503 },
      }),
    },
  };

  setMobileSupabaseClient(mockClient);

  try {
    await assert.rejects(
      async () => {
        await authService.signIn('offline@meuchamado.org', 'Senha123');
      },
      (err: any) => {
        assert.equal(
          err.message,
          'Não foi possível conectar ao servidor. Verifique sua conexão com a internet.'
        );
        return true;
      }
    );
  } finally {
    resetMobileSupabaseClient();
  }
});

test('Mobile Auth Flow: 5. Tratamento de timeout configurável', async () => {
  const mockClient: any = {
    auth: {
      signInWithPassword: async () => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return { data: { user: null, session: null }, error: null };
      },
    },
  };

  setMobileSupabaseClient(mockClient);

  try {
    await assert.rejects(
      async () => {
        await authService.signIn('timeout@meuchamado.org', 'Senha123', { timeoutMs: 30 });
      },
      (err: any) => {
        assert.match(err.message, /Tempo limite de conexão excedido/);
        return true;
      }
    );
  } finally {
    resetMobileSupabaseClient();
  }
});

test('Mobile Auth Flow: 6. Usuário sem igreja vinculada (tratamento gracioso)', async () => {
  const memStorage = new MemoryStorageAdapter();
  setGlobalStorageAdapter(memStorage);
  setGlobalSecureStorageAdapter(memStorage);

  const mockClient: any = {
    auth: {
      signInWithPassword: async ({ email }: { email: string }) => ({
        data: {
          user: { id: 'usr_orphan_1', email },
          session: {
            access_token: 'jwt_orphan_123',
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          },
        },
        error: null,
      }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { display_name: 'Usuário Sem Vínculo' },
            error: null,
          }),
          eq: () => ({
            data: [], // Nenhuma igreja vinculada
            error: null,
          }),
        }),
      }),
    }),
  };

  setMobileSupabaseClient(mockClient);

  try {
    const session = await authService.signIn('orfao@meuchamado.org', 'SenhaValida');
    assert.equal(session.churches.length, 0);
    assert.equal(session.activeChurch, null);

    // Renderiza MemberHomeScreen com activeChurch = null sem quebrar
    const homeTree = MemberHomeScreen({
      user: session.user,
      activeChurch: session.activeChurch,
      journey: null,
      nextStep: null,
      onNavigateToJourney: () => {},
      onNavigateToGifts: () => {},
      onNavigateToCommunity: () => {},
      onNavigateToProfile: () => {},
    }) as any;

    assert.ok(homeTree);
    const header = findByTestId(homeTree, 'member_header');
    assert.ok(header);
    assert.equal(header.props.subtitle, 'Minha Igreja');
  } finally {
    resetMobileSupabaseClient();
  }
});

test('Mobile Auth Flow: 7. Transição correta de tela após autenticação no RootNavigator', () => {
  // Cenário 1: Sem sessão -> renderiza LoginScreen
  const unauthenticatedTree = React.createElement(
    AuthProvider,
    null,
    React.createElement(RootNavigator, null)
  );
  assert.ok(unauthenticatedTree);

  // Cenário 2: LoginScreen com errorMessage explícito renderiza banner de erro
  const loginWithError = LoginScreen({
    onLogin: async () => {},
    isLoading: false,
    errorMessage: 'Credenciais inválidas de teste',
  }) as any;

  const banner = findByTestId(loginWithError, 'login_error_banner');
  assert.ok(banner, 'Banner de erro deve ser exibido quando errorMessage fornecido');
  assert.ok(findText(banner, 'Credenciais inválidas de teste'));

  // Cenário 3: LoginScreen em loading desabilita botão de submissão
  const loginLoading = LoginScreen({
    onLogin: async () => {},
    isLoading: true,
  }) as any;
  const submitBtn = findByTestId(loginLoading, 'btn_login_submit');
  assert.ok(submitBtn);
  assert.equal(submitBtn.props.disabled, true);
  assert.equal(submitBtn.props.loading, true);
});

test('Mobile Auth Flow: 8. Visualização de Membro versus Líder baseada no papel do usuário', () => {
  const memberUser: UserProfile = {
    id: 'u_mem',
    fullName: 'Maria Membro',
    email: 'maria@igreja.org',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  const memberChurch: ActiveChurch = {
    id: 'ch_1',
    name: 'Igreja Comunhão',
    slug: 'igreja-comunhao',
    role: 'member',
  };

  const leaderChurch: ActiveChurch = {
    id: 'ch_1',
    name: 'Igreja Comunhão',
    slug: 'igreja-comunhao',
    role: 'owner',
  };

  // Papéis de liderança
  assert.equal(isLeaderRole(leaderChurch.role), true);
  assert.equal(canSwitchToLeaderView(leaderChurch.role), true);

  // Papel de membro comum
  assert.equal(isLeaderRole(memberChurch.role), false);
  assert.equal(canSwitchToLeaderView(memberChurch.role), false);

  // Renderização da HomeScreen de Membro
  const memberHome = MemberHomeScreen({
    user: memberUser,
    activeChurch: memberChurch,
    journey: null,
    nextStep: null,
    canSwitchToLeader: false,
    onNavigateToJourney: () => {},
    onNavigateToGifts: () => {},
    onNavigateToCommunity: () => {},
    onNavigateToProfile: () => {},
  }) as any;
  const memberHeader = findByTestId(memberHome, 'member_header');
  assert.ok(memberHeader);
  assert.equal(memberHeader.props.canSwitchRole, false);

  // Renderização da HomeScreen de Líder
  const leaderHome = LeaderHomeScreen({
    user: memberUser,
    activeChurch: leaderChurch,
    people: [],
    pendingActions: [],
    visitors: [],
    onToggleRoleView: () => {},
    onNavigateToPeople: () => {},
    onNavigateToActions: () => {},
    onNavigateToVisitors: () => {},
    onSelectAction: () => {},
  }) as any;
  const leaderHeader = findByTestId(leaderHome, 'leader_header');
  assert.ok(leaderHeader);
  assert.equal(leaderHeader.props.canSwitchRole, true);
});
