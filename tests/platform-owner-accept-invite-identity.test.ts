import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST } from "../src/app/api/auth/accept-invite/route";
import {
  handleAcceptInvite,
  type AcceptInviteAdminClientLike,
  type AcceptInviteSupabaseClientLike,
  type AcceptInviteCookieStoreLike,
} from "../src/app/api/auth/accept-invite/logic";
import {
  createTeamInvitationToken,
  digestTeamInvitationToken,
  TEAM_INVITATION_COOKIE,
} from "../src/lib/auth/team-invitation-token";

type RpcCall = {
  name: string;
  params?: Record<string, unknown>;
};

type TableQueryCall = {
  table: string;
  select: string;
  column: string;
  value: unknown;
};

type UpdateUserCall = {
  password?: string;
  data?: Record<string, unknown>;
};

function createMockHarness(options: {
  userId: string;
  invitedAuthUserId?: string | null;
  requiresPassword?: boolean;
  passwordState?: string;
  isAlreadyAccepted?: boolean;
  canResume?: boolean;
  resumptionRejectionReason?: string | null;
  recipientQueryError?: { code?: string; message?: string } | null;
  recipientRowOverride?: Record<string, unknown> | null;
  stateError?: { code?: string; message?: string } | null;
  stateOverride?: Record<string, unknown> | null;
  resumptionError?: { code?: string; message?: string } | null;
  resumptionOverride?: Record<string, unknown> | null;
  resumptionCallback?: () => Record<string, unknown>;
  acquireError?: { code?: string; message?: string } | null;
  acquireOverride?: Record<string, unknown> | null;
  updateUserError?: { code?: string; message?: string; status?: number } | null;
  updateUserThrows?: boolean;
  confirmError?: { code?: string; message?: string } | null;
  confirmOverride?: Record<string, unknown> | null;
  acceptRpcError?: { code?: string; message?: string } | null;
  acceptRpcResult?: Record<string, unknown> | null;
  acceptRpcThrows?: boolean;
  token?: string;
  otpHash?: string;
  otpType?: string;
}) {
  const token = options.token ?? createTeamInvitationToken();
  const tokenDigest = digestTeamInvitationToken(token);
  const executionOrder: string[] = [];
  const rpcCalls: RpcCall[] = [];
  const tableQueryCalls: TableQueryCall[] = [];
  const updateUserCalls: UpdateUserCall[] = [];

  const cookieStore: AcceptInviteCookieStoreLike = {
    get(name: string) {
      if (name === TEAM_INVITATION_COOKIE) return { value: token };
      if (name === "_mc_otp_hash" && options.otpHash) return { value: options.otpHash };
      if (name === "_mc_otp_type" && options.otpType) return { value: options.otpType };
      return undefined;
    },
  };

  const supabaseClient: AcceptInviteSupabaseClientLike = {
    auth: {
      async verifyOtp() {
        executionOrder.push("verifyOtp");
        return { error: null };
      },
      async getUser() {
        executionOrder.push("getUser");
        return {
          data: { user: { id: options.userId } },
          error: null,
        };
      },
      async updateUser(attrs) {
        executionOrder.push("updateUser");
        updateUserCalls.push(attrs);
        if (options.updateUserThrows) {
          throw new Error("network timeout in updateUser");
        }
        if (options.updateUserError) {
          return { error: options.updateUserError };
        }
        return { error: null };
      },
    },
  };

  const adminClient: AcceptInviteAdminClientLike = {
    async rpc(name, params) {
      executionOrder.push(`rpc:${name}`);
      rpcCalls.push({ name, params });

      if (name === "get_team_invitation_state") {
        if (options.stateError) {
          return { data: null, error: options.stateError };
        }
        if (options.stateOverride !== undefined) {
          return { data: options.stateOverride, error: null };
        }
        return {
          data: {
            church_name: "Igreja Central de Teste",
            invited_role: "owner",
            requires_password: options.requiresPassword ?? true,
            expires_at: new Date(Date.now() + 86400000).toISOString(),
          },
          error: null,
        };
      }

      if (name === "platform_get_team_invitation_resumption_state") {
        if (options.resumptionError) {
          return { data: null, error: options.resumptionError };
        }
        if (options.resumptionCallback) {
          return { data: options.resumptionCallback(), error: null };
        }
        if (options.resumptionOverride !== undefined) {
          return { data: options.resumptionOverride, error: null };
        }
        return {
          data: {
            can_resume: options.canResume ?? true,
            is_already_accepted: options.isAlreadyAccepted ?? false,
            requires_password: options.requiresPassword ?? true,
            password_state: options.passwordState ?? (options.requiresPassword === false ? "not_required" : "not_started"),
            church_id: "00000000-0000-0000-0000-000000000001",
            membership_id: "00000000-0000-0000-0000-000000000002",
            church_name: "Igreja Central de Teste",
            rejection_reason: options.resumptionRejectionReason ?? null,
          },
          error: null,
        };
      }

      if (name === "platform_acquire_initial_password_attempt") {
        if (options.acquireError) {
          return { data: null, error: options.acquireError };
        }
        if (options.acquireOverride !== undefined) {
          return { data: options.acquireOverride, error: null };
        }
        return {
          data: {
            attempt_id: "00000000-0000-0000-0000-000000000099",
            state: "in_progress",
            allowed: true,
            rejection_reason: null,
          },
          error: null,
        };
      }

      if (name === "platform_confirm_initial_password_attempt") {
        if (options.confirmError) {
          return { data: null, error: options.confirmError };
        }
        if (options.confirmOverride !== undefined) {
          return { data: options.confirmOverride, error: null };
        }
        return {
          data: {
            confirmed: true,
            state: "confirmed",
            rejection_reason: null,
          },
          error: null,
        };
      }

      if (name === "platform_record_initial_password_attempt_unknown") {
        return {
          data: {
            recorded: true,
            state: "unknown_outcome",
            rejection_reason: null,
          },
          error: null,
        };
      }

      if (name === "accept_team_invitation") {
        if (options.acceptRpcThrows) {
          throw new Error("timeout during accept_team_invitation");
        }
        if (options.acceptRpcError) {
          return { data: null, error: options.acceptRpcError };
        }
        if (options.acceptRpcResult !== undefined) {
          return { data: options.acceptRpcResult, error: null };
        }
        return {
          data: [
            {
              accepted_church_id: "00000000-0000-0000-0000-000000000001",
              accepted_membership_id: "00000000-0000-0000-0000-000000000002",
            },
          ],
          error: null,
        };
      }

      return { data: null, error: null };
    },

    from(table: string) {
      return {
        select(columns: string) {
          return {
            eq(column: string, value: unknown) {
              return {
                async maybeSingle() {
                  executionOrder.push(`from:${table}`);
                  tableQueryCalls.push({ table, select: columns, column, value });

                  if (options.recipientQueryError) {
                    return { data: null, error: options.recipientQueryError };
                  }

                  if (options.recipientRowOverride !== undefined) {
                    return { data: options.recipientRowOverride, error: null };
                  }

                  if (options.invitedAuthUserId === undefined) {
                    return {
                      data: { invited_auth_user_id: options.userId },
                      error: null,
                    };
                  }

                  if (options.invitedAuthUserId === null) {
                    return {
                      data: { invited_auth_user_id: null },
                      error: null,
                    };
                  }

                  return {
                    data: { invited_auth_user_id: options.invitedAuthUserId },
                    error: null,
                  };
                },
              };
            },
          };
        },
      };
    },
  };

  function createRequest(bodyOverrides?: Record<string, unknown>) {
    return new NextRequest("http://localhost:3000/api/auth/accept-invite", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        host: "localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        displayName: "Pastor Valido",
        password: "NovaSenhaForte123!",
        ...bodyOverrides,
      }),
    });
  }

  return {
    token,
    tokenDigest,
    cookieStore,
    supabaseClient,
    adminClient,
    executionOrder,
    rpcCalls,
    tableQueryCalls,
    updateUserCalls,
    createRequest,
  };
}

test("1. sessao de B com convite de A: rejeita com 403, zero updateUser e zero aceite", async () => {
  const harness = createMockHarness({
    userId: "user-b-id-4444",
    invitedAuthUserId: "user-a-id-1111",
    requiresPassword: true,
  });

  const req = harness.createRequest();
  const response = await handleAcceptInvite(req, {
    cookieStore: harness.cookieStore,
    supabaseClient: harness.supabaseClient,
    adminClient: harness.adminClient,
  });

  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.message, "Convite inválido ou indisponível.");

  assert.equal(harness.updateUserCalls.length, 0);
  assert.equal(harness.rpcCalls.filter((c) => c.name === "accept_team_invitation").length, 0);

  assert.deepEqual(harness.executionOrder, [
    "getUser",
    "rpc:get_team_invitation_state",
    "from:church_team_invitations",
  ]);

  assert.equal(harness.tableQueryCalls.length, 1);
  assert.equal(harness.tableQueryCalls[0].table, "church_team_invitations");
  assert.equal(harness.tableQueryCalls[0].select, "invited_auth_user_id");
  assert.equal(harness.tableQueryCalls[0].column, "token_digest");
  assert.equal(harness.tableQueryCalls[0].value, harness.tokenDigest);
});

test("2. sessao de A com convite de A: inicializacao normal com ordem estrita de execucao", async () => {
  const harness = createMockHarness({
    userId: "user-a-id-1111",
    invitedAuthUserId: "user-a-id-1111",
    requiresPassword: true,
    passwordState: "not_started",
  });

  const req = harness.createRequest({
    displayName: "Pastor Aprovado",
    password: "SenhaSuperSegura123!",
  });

  const response = await handleAcceptInvite(req, {
    cookieStore: harness.cookieStore,
    supabaseClient: harness.supabaseClient,
    adminClient: harness.adminClient,
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.success, true);
  assert.equal(body.message, "Acesso finalizado com sucesso.");

  assert.equal(harness.updateUserCalls.length, 1);
  assert.equal(harness.updateUserCalls[0].password, "SenhaSuperSegura123!");
  assert.equal(harness.updateUserCalls[0].data?.display_name, "Pastor Aprovado");

  const acceptCalls = harness.rpcCalls.filter((c) => c.name === "accept_team_invitation");
  assert.equal(acceptCalls.length, 1);
  assert.equal(acceptCalls[0].params?.input_auth_user_id, "user-a-id-1111");
  assert.equal(acceptCalls[0].params?.input_token_digest, harness.tokenDigest);
  assert.equal(acceptCalls[0].params?.input_display_name, "Pastor Aprovado");

  // Ordem estrita:
  // 1. getUser
  // 2. rpc:get_team_invitation_state
  // 3. from:church_team_invitations (identidade do destinatário)
  // 4. rpc:platform_get_team_invitation_resumption_state (retomada)
  // 5. rpc:platform_acquire_initial_password_attempt (aquisição exclusiva)
  // 6. updateUser (Auth)
  // 7. rpc:platform_confirm_initial_password_attempt (confirmação PostgreSQL)
  // 8. rpc:accept_team_invitation (aceite)
  assert.deepEqual(harness.executionOrder, [
    "getUser",
    "rpc:get_team_invitation_state",
    "from:church_team_invitations",
    "rpc:platform_get_team_invitation_resumption_state",
    "rpc:platform_acquire_initial_password_attempt",
    "updateUser",
    "rpc:platform_confirm_initial_password_attempt",
    "rpc:accept_team_invitation",
  ]);
});

test("3. falha na consulta server-side do destinatario: retorna 503 e zero alteracao de senha", async () => {
  const harness = createMockHarness({
    userId: "user-a-id-1111",
    recipientQueryError: { code: "57014", message: "statement_timeout" },
    requiresPassword: true,
  });

  const req = harness.createRequest();
  const response = await handleAcceptInvite(req, {
    cookieStore: harness.cookieStore,
    supabaseClient: harness.supabaseClient,
    adminClient: harness.adminClient,
  });

  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.message, "Convite inválido ou indisponível.");

  assert.equal(harness.updateUserCalls.length, 0);
  assert.equal(harness.rpcCalls.filter((c) => c.name === "accept_team_invitation").length, 0);

  assert.deepEqual(harness.executionOrder, [
    "getUser",
    "rpc:get_team_invitation_state",
    "from:church_team_invitations",
  ]);
});

test("4. destinatario ausente ou invalido: bloqueia com 400 e zero alteracao de senha", async () => {
  // Caso 4a: Registro de convite nao encontrado pelo digest
  {
    const harness = createMockHarness({
      userId: "user-a-id-1111",
      recipientRowOverride: null,
      requiresPassword: true,
    });

    const response = await handleAcceptInvite(harness.createRequest(), {
      cookieStore: harness.cookieStore,
      supabaseClient: harness.supabaseClient,
      adminClient: harness.adminClient,
    });

    assert.equal(response.status, 400);
    assert.equal(harness.updateUserCalls.length, 0);
    assert.equal(harness.rpcCalls.filter((c) => c.name === "accept_team_invitation").length, 0);
  }

  // Caso 4b: invited_auth_user_id eh null no convite
  {
    const harness = createMockHarness({
      userId: "user-a-id-1111",
      invitedAuthUserId: null,
      requiresPassword: true,
    });

    const response = await handleAcceptInvite(harness.createRequest(), {
      cookieStore: harness.cookieStore,
      supabaseClient: harness.supabaseClient,
      adminClient: harness.adminClient,
    });

    assert.equal(response.status, 400);
    assert.equal(harness.updateUserCalls.length, 0);
    assert.equal(harness.rpcCalls.filter((c) => c.name === "accept_team_invitation").length, 0);
  }
});

test("5. conta existente sem necessidade de senha (requires_password=false): nenhuma alteracao de senha", async () => {
  const harness = createMockHarness({
    userId: "user-a-id-1111",
    invitedAuthUserId: "user-a-id-1111",
    requiresPassword: false,
    passwordState: "not_required",
  });

  const req = harness.createRequest({
    displayName: "Pastor com Conta Existente",
    password: "", // Nao fornece senha
  });

  const response = await handleAcceptInvite(req, {
    cookieStore: harness.cookieStore,
    supabaseClient: harness.supabaseClient,
    adminClient: harness.adminClient,
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.success, true);

  assert.equal(harness.updateUserCalls.length, 0);

  const acceptCalls = harness.rpcCalls.filter((c) => c.name === "accept_team_invitation");
  assert.equal(acceptCalls.length, 1);
  assert.equal(acceptCalls[0].params?.input_auth_user_id, "user-a-id-1111");

  assert.deepEqual(harness.executionOrder, [
    "getUser",
    "rpc:get_team_invitation_state",
    "from:church_team_invitations",
    "rpc:platform_get_team_invitation_resumption_state",
    "rpc:accept_team_invitation",
  ]);
});

test("6. submissao concorrente: aquisicao bloqueada retorna 409 e zero updateUser", async () => {
  const harness = createMockHarness({
    userId: "user-a-id-1111",
    invitedAuthUserId: "user-a-id-1111",
    requiresPassword: true,
    passwordState: "not_started",
    acquireOverride: {
      attempt_id: null,
      state: "in_progress",
      allowed: false,
      rejection_reason: "attempt_in_progress",
    },
  });

  const req = harness.createRequest();
  const response = await handleAcceptInvite(req, {
    cookieStore: harness.cookieStore,
    supabaseClient: harness.supabaseClient,
    adminClient: harness.adminClient,
  });

  assert.equal(response.status, 409);
  const body = await response.json();
  assert.equal(body.code, "attempt_in_progress");

  // Zero chamadas a updateUser e zero chamadas ao aceite
  assert.equal(harness.updateUserCalls.length, 0);
  assert.equal(harness.rpcCalls.filter((c) => c.name === "accept_team_invitation").length, 0);

  // Cookie NÃO pode ser limpo
  assert.equal(response.cookies.get(TEAM_INVITATION_COOKIE)?.maxAge, undefined);
});

test("7. senha confirmada anteriormente com aceite pendente: prossegue sem updateUser", async () => {
  const harness = createMockHarness({
    userId: "user-a-id-1111",
    invitedAuthUserId: "user-a-id-1111",
    requiresPassword: true,
    passwordState: "confirmed", // Senha já confirmada
  });

  const req = harness.createRequest({
    displayName: "Pastor com Senha Confirmada",
    password: "", // Não precisa de senha
  });

  const response = await handleAcceptInvite(req, {
    cookieStore: harness.cookieStore,
    supabaseClient: harness.supabaseClient,
    adminClient: harness.adminClient,
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.success, true);

  // ZERO chamadas a updateUser e ZERO chamadas a acquire/confirm
  assert.equal(harness.updateUserCalls.length, 0);
  assert.equal(harness.rpcCalls.filter((c) => c.name === "platform_acquire_initial_password_attempt").length, 0);
  assert.equal(harness.rpcCalls.filter((c) => c.name === "platform_confirm_initial_password_attempt").length, 0);

  // Exatamente UMA chamada a accept_team_invitation
  assert.equal(harness.rpcCalls.filter((c) => c.name === "accept_team_invitation").length, 1);
});

test("8. Auth com resultado desconhecido: timeout em updateUser grava unknown e bloqueia aceite sem repetição", async () => {
  const harness = createMockHarness({
    userId: "user-a-id-1111",
    invitedAuthUserId: "user-a-id-1111",
    requiresPassword: true,
    passwordState: "not_started",
    updateUserThrows: true, // timeout / exceção
  });

  const req = harness.createRequest();
  const response = await handleAcceptInvite(req, {
    cookieStore: harness.cookieStore,
    supabaseClient: harness.supabaseClient,
    adminClient: harness.adminClient,
  });

  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.code, "password_state_uncertain");

  // Exatamente UMA chamada a updateUser (sem repetição automática)
  assert.equal(harness.updateUserCalls.length, 1);

  // Gravou unknown_outcome no PostgreSQL
  const recordUnknownCalls = harness.rpcCalls.filter((c) => c.name === "platform_record_initial_password_attempt_unknown");
  assert.equal(recordUnknownCalls.length, 1);

  // ZERO chamadas a confirm e ZERO chamadas a accept
  assert.equal(harness.rpcCalls.filter((c) => c.name === "platform_confirm_initial_password_attempt").length, 0);
  assert.equal(harness.rpcCalls.filter((c) => c.name === "accept_team_invitation").length, 0);

  // Cookie preservado para permitir reconciliação/retomada
  assert.equal(response.cookies.get(TEAM_INVITATION_COOKIE)?.maxAge, undefined);
});

test("9. confirmacao PostgreSQL com resposta perdida: consulta de retomada constata confirmed e conclui aceite", async () => {
  let resumptionCallCount = 0;

  const harness = createMockHarness({
    userId: "user-a-id-1111",
    invitedAuthUserId: "user-a-id-1111",
    requiresPassword: true,
    confirmError: { code: "57014", message: "statement_timeout" }, // resposta perdida
    resumptionCallback() {
      resumptionCallCount++;
      if (resumptionCallCount === 1) {
        // Primeira chamada (no início do fluxo): ainda not_started
        return {
          can_resume: true,
          is_already_accepted: false,
          requires_password: true,
          password_state: "not_started",
          church_id: "00000000-0000-0000-0000-000000000001",
          membership_id: "00000000-0000-0000-0000-000000000002",
          church_name: "Igreja Central de Teste",
        };
      }
      // Segunda chamada (verificação após confirmError): o commit no banco aconteceu com sucesso
      return {
        can_resume: true,
        is_already_accepted: false,
        requires_password: true,
        password_state: "confirmed",
        church_id: "00000000-0000-0000-0000-000000000001",
        membership_id: "00000000-0000-0000-0000-000000000002",
        church_name: "Igreja Central de Teste",
      };
    },
  });

  const req = harness.createRequest();
  const response = await handleAcceptInvite(req, {
    cookieStore: harness.cookieStore,
    supabaseClient: harness.supabaseClient,
    adminClient: harness.adminClient,
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.success, true);

  // Confirmou que o aceite foi executado com sucesso
  assert.equal(harness.rpcCalls.filter((c) => c.name === "accept_team_invitation").length, 1);
});

test("10. aceite com resposta perdida: consulta de retomada reconhece aceite concluido e retorna 200", async () => {
  let resumptionCallCount = 0;

  const harness = createMockHarness({
    userId: "user-a-id-1111",
    invitedAuthUserId: "user-a-id-1111",
    requiresPassword: true,
    acceptRpcThrows: true, // timeout durante accept_team_invitation
    resumptionCallback() {
      resumptionCallCount++;
      if (resumptionCallCount === 1) {
        return {
          can_resume: true,
          is_already_accepted: false,
          requires_password: true,
          password_state: "not_started",
          church_id: "00000000-0000-0000-0000-000000000001",
          membership_id: "00000000-0000-0000-0000-000000000002",
          church_name: "Igreja Central de Teste",
        };
      }
      // Chamada pós-timeout: o banco já comitou o aceite!
      return {
        can_resume: true,
        is_already_accepted: true,
        requires_password: false,
        password_state: "confirmed",
        church_id: "00000000-0000-0000-0000-000000000001",
        membership_id: "00000000-0000-0000-0000-000000000002",
        church_name: "Igreja Central de Teste",
      };
    },
  });

  const req = harness.createRequest();
  const response = await handleAcceptInvite(req, {
    cookieStore: harness.cookieStore,
    supabaseClient: harness.supabaseClient,
    adminClient: harness.adminClient,
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.success, true);
});

test("11. bloqueio em in_progress e unknown_outcome: rejeita com 409, zero updateUser e zero aceite", async () => {
  // Caso 11A: in_progress
  {
    const harness = createMockHarness({
      userId: "user-a-id-1111",
      invitedAuthUserId: "user-a-id-1111",
      requiresPassword: true,
      passwordState: "in_progress",
    });

    const response = await handleAcceptInvite(harness.createRequest(), {
      cookieStore: harness.cookieStore,
      supabaseClient: harness.supabaseClient,
      adminClient: harness.adminClient,
    });

    assert.equal(response.status, 409);
    const body = await response.json();
    assert.equal(body.code, "in_progress");
    assert.equal(harness.updateUserCalls.length, 0);
    assert.equal(harness.rpcCalls.filter((c) => c.name === "accept_team_invitation").length, 0);
    assert.equal(response.cookies.get(TEAM_INVITATION_COOKIE)?.maxAge, undefined);
  }

  // Caso 11B: unknown_outcome
  {
    const harness = createMockHarness({
      userId: "user-a-id-1111",
      invitedAuthUserId: "user-a-id-1111",
      requiresPassword: true,
      passwordState: "unknown_outcome",
    });

    const response = await handleAcceptInvite(harness.createRequest(), {
      cookieStore: harness.cookieStore,
      supabaseClient: harness.supabaseClient,
      adminClient: harness.adminClient,
    });

    assert.equal(response.status, 409);
    const body = await response.json();
    assert.equal(body.code, "unknown_outcome");
    assert.equal(harness.updateUserCalls.length, 0);
    assert.equal(harness.rpcCalls.filter((c) => c.name === "accept_team_invitation").length, 0);
    assert.equal(response.cookies.get(TEAM_INVITATION_COOKIE)?.maxAge, undefined);
  }
});

test("12. ausencia de repeticao de updateUser se confirmacao nao puder ser comprovada", async () => {
  const harness = createMockHarness({
    userId: "user-a-id-1111",
    invitedAuthUserId: "user-a-id-1111",
    requiresPassword: true,
    passwordState: "not_started",
    confirmError: { code: "500", message: "internal db error" },
    resumptionOverride: {
      can_resume: true,
      is_already_accepted: false,
      requires_password: true,
      password_state: "not_started", // Verificação confirma que NÃO foi comitado como confirmed
      church_id: "00000000-0000-0000-0000-000000000001",
      membership_id: "00000000-0000-0000-0000-000000000002",
      church_name: "Igreja Central de Teste",
    },
  });

  const req = harness.createRequest();
  const response = await handleAcceptInvite(req, {
    cookieStore: harness.cookieStore,
    supabaseClient: harness.supabaseClient,
    adminClient: harness.adminClient,
  });

  assert.equal(response.status, 503);
  // updateUser chamado exatamente 1 vez, sem qualquer repetição automática
  assert.equal(harness.updateUserCalls.length, 1);
  // Aceite bloqueado
  assert.equal(harness.rpcCalls.filter((c) => c.name === "accept_team_invitation").length, 0);
});

test("13. POST route handler rejeita request com origem invalida", async () => {
  const req = new NextRequest("http://localhost:3000/api/auth/accept-invite", {
    method: "POST",
    headers: {
      origin: "http://malicious-site.com",
      host: "localhost:3000",
      "content-type": "application/json",
    },
    body: JSON.stringify({ displayName: "Test", password: "123" }),
  });

  const response = await POST(req);
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.message, "Convite inválido ou indisponível.");
});
