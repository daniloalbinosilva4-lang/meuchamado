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
  recipientQueryError?: { code?: string; message?: string } | null;
  recipientRowOverride?: Record<string, unknown> | null;
  stateError?: { code?: string; message?: string } | null;
  stateOverride?: Record<string, unknown> | null;
  updateUserError?: { code?: string; message?: string } | null;
  acceptRpcError?: { code?: string; message?: string } | null;
  acceptRpcResult?: Record<string, unknown> | null;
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

      if (name === "accept_team_invitation") {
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

  // Prova comportamental: ZERO chamadas a updateUser
  assert.equal(harness.updateUserCalls.length, 0);

  // Prova comportamental: ZERO chamadas a accept_team_invitation
  const acceptCalls = harness.rpcCalls.filter((c) => c.name === "accept_team_invitation");
  assert.equal(acceptCalls.length, 0);

  // Prova comportamental de ordem: get_team_invitation_state -> from:church_team_invitations -> aborta antes de updateUser
  assert.deepEqual(harness.executionOrder, [
    "getUser",
    "rpc:get_team_invitation_state",
    "from:church_team_invitations",
  ]);

  // Consulta filtrou estritamente por token_digest correto
  assert.equal(harness.tableQueryCalls.length, 1);
  assert.equal(harness.tableQueryCalls[0].table, "church_team_invitations");
  assert.equal(harness.tableQueryCalls[0].select, "invited_auth_user_id");
  assert.equal(harness.tableQueryCalls[0].column, "token_digest");
  assert.equal(harness.tableQueryCalls[0].value, harness.tokenDigest);
});

test("2. sessao de A com convite de A: fluxo permitido com ordem estrita de execucao", async () => {
  const harness = createMockHarness({
    userId: "user-a-id-1111",
    invitedAuthUserId: "user-a-id-1111",
    requiresPassword: true,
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

  // Prova comportamental: exatamente UMA chamada a updateUser
  assert.equal(harness.updateUserCalls.length, 1);
  assert.equal(harness.updateUserCalls[0].password, "SenhaSuperSegura123!");
  assert.equal(harness.updateUserCalls[0].data?.display_name, "Pastor Aprovado");

  // Prova comportamental: exatamente UMA chamada a accept_team_invitation
  const acceptCalls = harness.rpcCalls.filter((c) => c.name === "accept_team_invitation");
  assert.equal(acceptCalls.length, 1);
  assert.equal(acceptCalls[0].params?.input_auth_user_id, "user-a-id-1111");
  assert.equal(acceptCalls[0].params?.input_token_digest, harness.tokenDigest);
  assert.equal(acceptCalls[0].params?.input_display_name, "Pastor Aprovado");

  // Prova de ordem estrita: consulta de identidade ANTES de updateUser e aceite apos updateUser
  assert.deepEqual(harness.executionOrder, [
    "getUser",
    "rpc:get_team_invitation_state",
    "from:church_team_invitations",
    "updateUser",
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

  // Prova comportamental: ZERO chamadas a updateUser
  assert.equal(harness.updateUserCalls.length, 0);

  // Prova comportamental: ZERO chamadas a accept_team_invitation
  const acceptCalls = harness.rpcCalls.filter((c) => c.name === "accept_team_invitation");
  assert.equal(acceptCalls.length, 0);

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

  // Caso 4c: invited_auth_user_id eh string vazia ou espacos
  {
    const harness = createMockHarness({
      userId: "user-a-id-1111",
      invitedAuthUserId: "   ",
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

  // Caso 4d: invited_auth_user_id nao eh string (tipo inesperado)
  {
    const harness = createMockHarness({
      userId: "user-a-id-1111",
      recipientRowOverride: { invited_auth_user_id: 12345 },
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

  // Prova comportamental: ZERO chamadas a updateUser
  assert.equal(harness.updateUserCalls.length, 0);

  // Prova comportamental: exatamente UMA chamada a accept_team_invitation
  const acceptCalls = harness.rpcCalls.filter((c) => c.name === "accept_team_invitation");
  assert.equal(acceptCalls.length, 1);
  assert.equal(acceptCalls[0].params?.input_auth_user_id, "user-a-id-1111");

  // Ordem de execucao: valida estado, valida identidade, pula updateUser e chama aceite
  assert.deepEqual(harness.executionOrder, [
    "getUser",
    "rpc:get_team_invitation_state",
    "from:church_team_invitations",
    "rpc:accept_team_invitation",
  ]);
});

test("6. POST route handler rejeita request com origem invalida", async () => {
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
