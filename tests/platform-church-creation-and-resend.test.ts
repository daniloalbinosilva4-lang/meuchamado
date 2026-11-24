import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import {
  handleCreatePlatformChurch,
  handleListPlatformChurches,
  type CreatePlatformChurchDependencies,
} from "../src/app/api/platform/churches/logic";
import {
  handleResendOwnerInvitation,
  type ResendOwnerInvitationDependencies,
} from "../src/app/api/platform/churches/[churchId]/owner-invitation/resend/logic";
import type { SupabaseAuthClientLike } from "../src/lib/auth/platform-operator";

function createMockRequest(
  url: string,
  options: {
    method?: string;
    body?: unknown;
    origin?: string;
    host?: string;
  } = {}
): NextRequest {
  const method = options.method ?? "POST";
  const origin = options.origin ?? "https://www.meuchamado.org";
  const host = options.host ?? "www.meuchamado.org";

  const headers: Record<string, string> = {
    host,
    "x-forwarded-host": host,
    origin,
    "content-type": "application/json",
  };

  const init: RequestInit = {
    method,
    headers,
  };

  if (options.body !== undefined && method !== "GET") {
    init.body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
  }

  return new NextRequest(
    new URL(url, origin).toString(),
    init as unknown as ConstructorParameters<typeof NextRequest>[1]
  );
}

function createMockSessionClient(user: { id: string; email?: string } | null): SupabaseAuthClientLike {
  return {
    auth: {
      async getUser() {
        if (!user) {
          return { data: { user: null }, error: null };
        }
        return { data: { user }, error: null };
      },
    },
  };
}

type MockRpcResult = {
  data?: unknown;
  error?: { message?: string; code?: string; status?: number; details?: string } | null;
};

type MockRpcHandler = (
  name: string,
  params?: Record<string, unknown>
) => MockRpcResult | Promise<MockRpcResult>;

function createMockAdminClient(config: {
  operator?: { id: string; auth_user_id: string; status: string } | null;
  church?: { id: string; name: string; status: string } | null;
  onboarding?: Record<string, unknown> | null;
  membership?: { id: string; status: string; accepted_at: string | null } | null;
  onRpc?: MockRpcHandler;
}) {
  const rpcCalls: Array<{ name: string; params?: Record<string, unknown> }> = [];

  const client = {
    rpcCalls,
    async rpc(name: string, params?: Record<string, unknown>) {
      rpcCalls.push({ name, params });
      if (config.onRpc) {
        return config.onRpc(name, params);
      }
      return { data: null, error: null };
    },
    from(table: string) {
      function makeQuery() {
        const query: Record<string, unknown> & {
          then: (
            resolve: (val: { data: unknown; error: unknown }) => void,
            reject: (err: unknown) => void,
          ) => void;
          select: () => unknown;
          eq: () => unknown;
          in: () => unknown;
          is: () => unknown;
          order: () => unknown;
          limit: () => unknown;
          maybeSingle: () => Promise<{ data: unknown; error: unknown }>;
        } = {
          then(resolve, reject) {
            try {
              let data: unknown = null;
              if (table === "churches") {
                data = config.church ? [config.church] : [];
              } else if (table === "church_memberships") {
                const onboardingRecord = config.onboarding as Record<string, unknown> | null | undefined;
                const churchId =
                  (typeof onboardingRecord?.church_id === "string" ? onboardingRecord.church_id : null) ??
                  config.church?.id ??
                  "church-1";
                const mem = config.membership
                  ? {
                      church_id: churchId,
                      ...config.membership,
                    }
                  : null;
                data = mem ? [mem] : [];
              } else if (table === "platform_church_onboardings") {
                data = config.onboarding ? [config.onboarding] : [];
              } else if (table === "church_team_invitations") {
                data = config.onboarding
                  ? [
                      {
                        church_id: config.onboarding.church_id ?? "church-1",
                        membership_id: config.onboarding.membership_id ?? "mem-1",
                        invited_email: config.onboarding.invited_email_normalized,
                        invited_email_normalized: config.onboarding.invited_email_normalized,
                        requires_password: config.onboarding.requires_password,
                        created_at: config.onboarding.created_at,
                      },
                    ]
                  : [];
              } else if (table === "people") {
                data = config.onboarding?.display_name_normalized
                  ? [{ id: "p-1", full_name: config.onboarding.display_name_normalized }]
                  : [];
              }
              resolve({ data, error: null });
            } catch (err) {
              reject(err);
            }
          },
          select() {
            return query;
          },
          eq() {
            return query;
          },
          in() {
            return query;
          },
          is() {
            return query;
          },
          order() {
            return query;
          },
          limit() {
            return query;
          },
          async maybeSingle() {
            if (table === "platform_operators") {
              return { data: config.operator ?? null, error: null };
            }
            if (table === "churches") {
              return { data: config.church ?? null, error: null };
            }
            if (table === "platform_church_onboardings") {
              return { data: config.onboarding ?? null, error: null };
            }
            if (table === "church_memberships") {
              return { data: config.membership ?? null, error: null };
            }
            if (table === "church_team_invitations") {
              const data = config.onboarding
                ? {
                    invited_email_normalized: config.onboarding.invited_email_normalized ?? "pastor@ativa.org",
                    requires_password: config.onboarding.requires_password ?? false,
                  }
                : null;
              return { data, error: null };
            }
            if (table === "people") {
              return { data: { full_name: config.onboarding?.display_name_normalized ?? null }, error: null };
            }
            return { data: null, error: null };
          },
        };
        return query;
      }
      return makeQuery();
    },
    auth: {
      admin: {
        async createUser(params: { email: string }) {
          return {
            data: { user: { id: "user-new-id-999", email: params.email } },
            error: null,
          };
        },
        async generateLink(params: { email: string }) {
          return {
            data: {
              properties: {
                hashed_token: "mock_hash_123",
                verification_type: "invite",
              },
              user: { id: "user-new-id-999", email: params.email },
            },
            error: null,
          };
        },
      },
    },
  };

  return client;
}

const activeOperatorAuthUserId = "11111111-1111-4111-8111-111111111111";
const activeOperatorRow = {
  id: "op-id-1",
  auth_user_id: activeOperatorAuthUserId,
  status: "active",
};

test("1. Autorização: requisição anônima retorna 401 unauthenticated e zero RPCs", async () => {
  const req = createMockRequest("https://www.meuchamado.org/api/platform/churches", {
    body: {
      churchName: "Igreja Central",
      displayName: "Pastor João",
      invitedEmail: "joao@igreja.org",
      idempotencyKey: "key_test_1234567890_abc",
    },
  });

  const sessionClient = createMockSessionClient(null);
  const adminClient = createMockAdminClient({});

  const res = await handleCreatePlatformChurch(req, {
    supabaseClient: sessionClient,
    adminClient: adminClient as unknown as CreatePlatformChurchDependencies["adminClient"],
  });

  assert.strictEqual(res.status, 401);
  const data = await res.json();
  assert.strictEqual(data.error, "unauthenticated");
  assert.strictEqual(adminClient.rpcCalls.length, 0);
});

test("2. Autorização: usuário autenticado comum (não operador) retorna 403 forbidden e zero RPCs", async () => {
  const req = createMockRequest("https://www.meuchamado.org/api/platform/churches", {
    body: {
      churchName: "Igreja Central",
      displayName: "Pastor João",
      invitedEmail: "joao@igreja.org",
      idempotencyKey: "key_test_1234567890_abc",
    },
  });

  const sessionClient = createMockSessionClient({ id: "user-pastor-normal-id" });
  const adminClient = createMockAdminClient({ operator: null });

  const res = await handleCreatePlatformChurch(req, {
    supabaseClient: sessionClient,
    adminClient: adminClient as unknown as CreatePlatformChurchDependencies["adminClient"],
  });

  assert.strictEqual(res.status, 403);
  const data = await res.json();
  assert.strictEqual(data.error, "forbidden");
  assert.strictEqual(adminClient.rpcCalls.length, 0);
});

test("3. Autorização: operador com status suspended retorna 403 forbidden e zero RPCs", async () => {
  const req = createMockRequest("https://www.meuchamado.org/api/platform/churches", {
    body: {
      churchName: "Igreja Central",
      displayName: "Pastor João",
      invitedEmail: "joao@igreja.org",
      idempotencyKey: "key_test_1234567890_abc",
    },
  });

  const sessionClient = createMockSessionClient({ id: "user-suspended-operator" });
  const adminClient = createMockAdminClient({
    operator: {
      id: "op-suspended",
      auth_user_id: "user-suspended-operator",
      status: "suspended",
    },
  });

  const res = await handleCreatePlatformChurch(req, {
    supabaseClient: sessionClient,
    adminClient: adminClient as unknown as CreatePlatformChurchDependencies["adminClient"],
  });

  assert.strictEqual(res.status, 403);
  const data = await res.json();
  assert.strictEqual(data.error, "forbidden");
  assert.strictEqual(adminClient.rpcCalls.length, 0);
});

test("4. Proteção de Origem: origem divergente retorna 403 invalid_origin", async () => {
  const req = createMockRequest("https://www.meuchamado.org/api/platform/churches", {
    origin: "https://evil-attacker.com",
    host: "www.meuchamado.org",
    body: {
      churchName: "Igreja Central",
      displayName: "Pastor João",
      invitedEmail: "joao@igreja.org",
      idempotencyKey: "key_test_1234567890_abc",
    },
  });

  const sessionClient = createMockSessionClient({ id: activeOperatorAuthUserId });
  const adminClient = createMockAdminClient({ operator: activeOperatorRow });

  const res = await handleCreatePlatformChurch(req, {
    supabaseClient: sessionClient,
    adminClient: adminClient as unknown as CreatePlatformChurchDependencies["adminClient"],
  });

  assert.strictEqual(res.status, 403);
  const data = await res.json();
  assert.strictEqual(data.error, "invalid_origin");
  assert.strictEqual(adminClient.rpcCalls.length, 0);
});

test("5. Validação de Payload: campos ausentes ou inválidos retornam 400 invalid_input", async () => {
  const invalidPayloads = [
    {},
    { churchName: "AB" }, // muito curto (< 3)
    { churchName: "Igreja Central", displayName: "A" }, // displayName < 3
    {
      churchName: "Igreja Central",
      displayName: "Pastor João",
      invitedEmail: "email_invalido",
      idempotencyKey: "key_1234567890123456",
    },
    {
      churchName: "Igreja Central",
      displayName: "Pastor João",
      invitedEmail: "pastor@igreja.org",
      idempotencyKey: "curta", // < 16 chars
    },
  ];

  for (const body of invalidPayloads) {
    const req = createMockRequest("https://www.meuchamado.org/api/platform/churches", {
      body,
    });
    const sessionClient = createMockSessionClient({ id: activeOperatorAuthUserId });
    const adminClient = createMockAdminClient({ operator: activeOperatorRow });

    const res = await handleCreatePlatformChurch(req, {
      supabaseClient: sessionClient,
      adminClient: adminClient as unknown as CreatePlatformChurchDependencies["adminClient"],
    });

    assert.strictEqual(res.status, 400);
    const data = await res.json();
    assert.strictEqual(data.error, "invalid_input");
    assert.strictEqual(adminClient.rpcCalls.length, 0);
  }
});

test("6. Criação com sucesso: operador ativo cria igreja, gera link e despacha e-mail (201 Created)", async () => {
  const churchId = "22222222-2222-4222-8222-222222222222";
  const membershipId = "33333333-3333-4333-8333-333333333333";
  const invitationId = "44444444-4444-4444-8444-444444444444";
  const attemptId = "55555555-5555-4555-8555-555555555555";

  let capturedToEmail = "";
  let capturedChurchName = "";
  const mockEmailProvider = {
    async sendEmail(params: {
      attemptId: string;
      toEmail: string;
      inviteeName: string;
      churchName: string;
      inviteUrl: string;
    }) {
      capturedToEmail = params.toEmail;
      capturedChurchName = params.churchName;
      return { ok: true, providerMessageId: "msg_resend_999" };
    },
  };

  const adminClient = createMockAdminClient({
    operator: activeOperatorRow,
    onRpc(name) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: "intent-1",
              intent_status: "reconciled_onboarding_account",
              account_origin: "created_by_onboarding",
              invited_auth_user_id: "user-new-id-999",
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
          error: null,
        };
      }
      if (name === "platform_create_church_with_owner_invitation") {
        return {
          data: [
            {
              church_id: churchId,
              membership_id: membershipId,
              invitation_id: invitationId,
              expires_at: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
              requires_password: true,
              idempotent_replay: false,
            },
          ],
          error: null,
        };
      }
      if (name === "platform_acquire_initial_owner_invitation_dispatch") {
        return {
          data: [{ attempt_id: attemptId, acquired: true, rejection_reason: null }],
          error: null,
        };
      }
      if (name === "platform_mark_owner_invitation_dispatch_in_flight") {
        return { data: true, error: null };
      }
      if (name === "platform_finalize_owner_invitation_dispatch") {
        return {
          data: [{ finalized: true, was_stale: false, current_status: "accepted_by_provider" }],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  });

  const req = createMockRequest("https://www.meuchamado.org/api/platform/churches", {
    body: {
      churchName: "Igreja Batista Nacional",
      displayName: "Pr. Marcos Santos",
      invitedEmail: "marcos@ibn.org",
      idempotencyKey: "key_onboard_test_1234567890_success",
    },
  });

  const sessionClient = createMockSessionClient({ id: activeOperatorAuthUserId });

  const res = await handleCreatePlatformChurch(req, {
    supabaseClient: sessionClient,
    adminClient: adminClient as unknown as CreatePlatformChurchDependencies["adminClient"],
    emailProvider: mockEmailProvider,
  });

  assert.strictEqual(res.status, 201);
  const data = await res.json();
  assert.strictEqual(data.ok, true);
  assert.strictEqual(data.church.id, churchId);
  assert.strictEqual(data.church.name, "Igreja Batista Nacional");
  assert.strictEqual(data.church.membershipId, membershipId);
  assert.strictEqual(data.church.idempotentReplay, false);
  assert.strictEqual(data.dispatch.status, "accepted_by_provider");

  // Verificar que nenhuma credencial ou token foi vazada
  assert.strictEqual(data.invitationToken, undefined);
  assert.strictEqual(data.token_hash, undefined);
  assert.strictEqual(data.inviteUrl, undefined);

  // E-mail enviado com dados sanitizados
  assert.strictEqual(capturedToEmail, "marcos@ibn.org");
  assert.strictEqual(capturedChurchName, "Igreja Batista Nacional");
});

test("7. Idempotência: repetição com a mesma chave retorna 200 OK e pula novo envio de e-mail", async () => {
  const churchId = "22222222-2222-4222-8222-222222222222";
  const membershipId = "33333333-3333-4333-8333-333333333333";
  const invitationId = "44444444-4444-4444-8444-444444444444";

  let sendCalls = 0;
  const mockEmailProvider = {
    async sendEmail() {
      sendCalls++;
      return { ok: true };
    },
  };

  const adminClient = createMockAdminClient({
    operator: activeOperatorRow,
    onRpc(name) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: "intent-1",
              intent_status: "completed",
              account_origin: "created_by_onboarding",
              invited_auth_user_id: "user-new-id-999",
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: true,
            },
          ],
          error: null,
        };
      }
      if (name === "platform_create_church_with_owner_invitation") {
        return {
          data: [
            {
              church_id: churchId,
              membership_id: membershipId,
              invitation_id: invitationId,
              expires_at: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
              requires_password: true,
              idempotent_replay: true,
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  });

  const req = createMockRequest("https://www.meuchamado.org/api/platform/churches", {
    body: {
      churchName: "Igreja Batista Nacional",
      displayName: "Pr. Marcos Santos",
      invitedEmail: "marcos@ibn.org",
      idempotencyKey: "key_onboard_test_1234567890_success",
    },
  });

  const sessionClient = createMockSessionClient({ id: activeOperatorAuthUserId });

  const res = await handleCreatePlatformChurch(req, {
    supabaseClient: sessionClient,
    adminClient: adminClient as unknown as CreatePlatformChurchDependencies["adminClient"],
    emailProvider: mockEmailProvider,
  });

  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.ok, true);
  assert.strictEqual(data.church.id, churchId);
  assert.strictEqual(data.church.idempotentReplay, true);
  assert.strictEqual(data.dispatch.status, "replay_skipped");
  assert.strictEqual(sendCalls, 0); // E-mail NÃO é reenviado em replay
});

test("8. Falha parcial: onboarding cria a igreja, mas despacho sofre timeout no provedor -> diferencia claramente", async () => {
  const churchId = "22222222-2222-4222-8222-222222222222";
  const membershipId = "33333333-3333-4333-8333-333333333333";
  const invitationId = "44444444-4444-4444-8444-444444444444";
  const attemptId = "55555555-5555-4555-8555-555555555555";

  const mockEmailProvider = {
    async sendEmail() {
      return {
        ok: false,
        errorType: "network_timeout" as const,
        failureReason: "network_timeout",
      };
    },
  };

  const adminClient = createMockAdminClient({
    operator: activeOperatorRow,
    onRpc(name) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: "intent-1",
              intent_status: "reconciled_onboarding_account",
              account_origin: "created_by_onboarding",
              invited_auth_user_id: "user-new-id-999",
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
          error: null,
        };
      }
      if (name === "platform_create_church_with_owner_invitation") {
        return {
          data: [
            {
              church_id: churchId,
              membership_id: membershipId,
              invitation_id: invitationId,
              expires_at: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
              requires_password: true,
              idempotent_replay: false,
            },
          ],
          error: null,
        };
      }
      if (name === "platform_acquire_initial_owner_invitation_dispatch") {
        return {
          data: [{ attempt_id: attemptId, acquired: true, rejection_reason: null }],
          error: null,
        };
      }
      if (name === "platform_mark_owner_invitation_dispatch_in_flight") {
        return { data: true, error: null };
      }
      if (name === "platform_finalize_owner_invitation_dispatch") {
        return {
          data: [{ finalized: true, was_stale: false, current_status: "unknown_outcome" }],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  });

  const req = createMockRequest("https://www.meuchamado.org/api/platform/churches", {
    body: {
      churchName: "Igreja com Falha Parcial",
      displayName: "Pr. Lucas",
      invitedEmail: "lucas@igreja.org",
      idempotencyKey: "key_onboard_test_partial_failure_123",
    },
  });

  const sessionClient = createMockSessionClient({ id: activeOperatorAuthUserId });

  const res = await handleCreatePlatformChurch(req, {
    supabaseClient: sessionClient,
    adminClient: adminClient as unknown as CreatePlatformChurchDependencies["adminClient"],
    emailProvider: mockEmailProvider,
  });

  assert.strictEqual(res.status, 504);
  const data = await res.json();
  assert.strictEqual(data.ok, false);
  assert.strictEqual(data.stage, "dispatch");
  assert.strictEqual(data.churchCreated, true); // Comprova que a igreja FOI criada no banco
  assert.strictEqual(data.church.id, churchId);
  assert.strictEqual(data.dispatch.status, "unconfirmed");
  assert.strictEqual(data.dispatch.reason, "unknown_outcome");
});

test("9. Reenvio: operador não autenticado ou comum retorna 401/403", async () => {
  const churchId = "22222222-2222-4222-8222-222222222222";
  const req = createMockRequest(
    `https://www.meuchamado.org/api/platform/churches/${churchId}/owner-invitation/resend`,
    { method: "POST" }
  );

  const sessionAnon = createMockSessionClient(null);
  const adminClient = createMockAdminClient({});

  const resAnon = await handleResendOwnerInvitation(
    req,
    { churchId },
    {
      supabaseClient: sessionAnon,
      adminClient: adminClient as unknown as ResendOwnerInvitationDependencies["adminClient"],
    }
  );
  assert.strictEqual(resAnon.status, 401);

  const sessionUser = createMockSessionClient({ id: "common-user-id" });
  const resForbidden = await handleResendOwnerInvitation(
    req,
    { churchId },
    {
      supabaseClient: sessionUser,
      adminClient: adminClient as unknown as ResendOwnerInvitationDependencies["adminClient"],
    }
  );
  assert.strictEqual(resForbidden.status, 403);
});

test("10. Reenvio: churchId inválido (não-UUID) retorna 400 invalid_input", async () => {
  const req = createMockRequest(
    "https://www.meuchamado.org/api/platform/churches/invalid-id/owner-invitation/resend",
    { method: "POST" }
  );
  const sessionClient = createMockSessionClient({ id: activeOperatorAuthUserId });
  const adminClient = createMockAdminClient({ operator: activeOperatorRow });

  const res = await handleResendOwnerInvitation(
    req,
    { churchId: "invalid-id" },
    {
      supabaseClient: sessionClient,
      adminClient: adminClient as unknown as ResendOwnerInvitationDependencies["adminClient"],
    }
  );
  assert.strictEqual(res.status, 400);
  const data = await res.json();
  assert.strictEqual(data.error, "invalid_input");
});

test("11. Reenvio: igreja ou onboarding não encontrados retornam 404", async () => {
  const churchId = "22222222-2222-4222-8222-222222222222";
  const req = createMockRequest(
    `https://www.meuchamado.org/api/platform/churches/${churchId}/owner-invitation/resend`,
    { method: "POST" }
  );
  const sessionClient = createMockSessionClient({ id: activeOperatorAuthUserId });
  const adminClient = createMockAdminClient({ operator: activeOperatorRow, church: null });

  const res = await handleResendOwnerInvitation(
    req,
    { churchId },
    {
      supabaseClient: sessionClient,
      adminClient: adminClient as unknown as ResendOwnerInvitationDependencies["adminClient"],
    }
  );
  assert.strictEqual(res.status, 404);
  const data = await res.json();
  assert.strictEqual(data.error, "church_not_found");
});

test("12. Reenvio: gestor já ativo (membership aceita) retorna 409 already_accepted", async () => {
  const churchId = "22222222-2222-4222-8222-222222222222";
  const membershipId = "33333333-3333-4333-8333-333333333333";

  const req = createMockRequest(
    `https://www.meuchamado.org/api/platform/churches/${churchId}/owner-invitation/resend`,
    { method: "POST" }
  );
  const sessionClient = createMockSessionClient({ id: activeOperatorAuthUserId });
  const adminClient = createMockAdminClient({
    operator: activeOperatorRow,
    church: { id: churchId, name: "Igreja Ativa", status: "active" },
    onboarding: {
      membership_id: membershipId,
      church_name_normalized: "Igreja Ativa",
      invited_email_normalized: "pastor@ativa.org",
      display_name_normalized: "Pastor Ativo",
      requires_password: false,
      invited_auth_user_id: "user-ativo-id",
    },
    membership: {
      id: membershipId,
      status: "active",
      accepted_at: new Date().toISOString(),
    },
  });

  const res = await handleResendOwnerInvitation(
    req,
    { churchId },
    {
      supabaseClient: sessionClient,
      adminClient: adminClient as unknown as ResendOwnerInvitationDependencies["adminClient"],
    }
  );
  assert.strictEqual(res.status, 409);
  const data = await res.json();
  assert.strictEqual(data.error, "already_accepted");
  assert.strictEqual(adminClient.rpcCalls.length, 0);
});

test("13. Reenvio com sucesso: substitui convite atomicamente, coordena e despacha (200 OK)", async () => {
  const churchId = "22222222-2222-4222-8222-222222222222";
  const membershipId = "33333333-3333-4333-8333-333333333333";
  const newInvitationId = "99999999-9999-4999-8999-999999999999";
  const attemptId = "88888888-8888-4888-8888-888888888888";

  let sendCalls = 0;
  const mockEmailProvider = {
    async sendEmail() {
      sendCalls++;
      return { ok: true, providerMessageId: "msg_resend_new_123" };
    },
  };

  const adminClient = createMockAdminClient({
    operator: activeOperatorRow,
    church: { id: churchId, name: "Igreja Esperança", status: "active" },
    onboarding: {
      membership_id: membershipId,
      church_name_normalized: "Igreja Esperança",
      invited_email_normalized: "pastor@esperanca.org",
      display_name_normalized: "Pastor Esperança",
      requires_password: true,
      invited_auth_user_id: "user-new-id-999",
    },
    membership: {
      id: membershipId,
      status: "invited",
      accepted_at: null,
    },
    onRpc(name) {
      if (name === "platform_replace_church_owner_invitation_with_dispatch") {
        return {
          data: [
            {
              invitation_id: newInvitationId,
              attempt_id: attemptId,
              requires_password: true,
              cooldown_until: new Date(Date.now() + 15000).toISOString(),
            },
          ],
          error: null,
        };
      }
      if (name === "platform_mark_owner_invitation_dispatch_in_flight") {
        return { data: true, error: null };
      }
      if (name === "platform_finalize_owner_invitation_dispatch") {
        return {
          data: [{ finalized: true, was_stale: false, current_status: "accepted_by_provider" }],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  });

  const req = createMockRequest(
    `https://www.meuchamado.org/api/platform/churches/${churchId}/owner-invitation/resend`,
    { method: "POST" }
  );
  const sessionClient = createMockSessionClient({ id: activeOperatorAuthUserId });

  const res = await handleResendOwnerInvitation(
    req,
    { churchId },
    {
      supabaseClient: sessionClient,
      adminClient: adminClient as unknown as ResendOwnerInvitationDependencies["adminClient"],
      emailProvider: mockEmailProvider,
    }
  );

  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.ok, true);
  assert.strictEqual(data.status, "accepted_by_provider");
  assert.strictEqual(sendCalls, 1);
  assert.strictEqual(data.invitationToken, undefined); // Token nunca vazado
});

test("14. Reenvio bloqueado por lease ativo ou cooldown: retorna 409 ou 429", async () => {
  const churchId = "22222222-2222-4222-8222-222222222222";
  const membershipId = "33333333-3333-4333-8333-333333333333";
  const mockEmailProvider = {
    async sendEmail() {
      return { ok: true, providerMessageId: "msg_ok" };
    },
  };

  // Caso 1: dispatch_in_progress
  const adminClientInProgress = createMockAdminClient({
    operator: activeOperatorRow,
    church: { id: churchId, name: "Igreja Esperança", status: "active" },
    onboarding: {
      membership_id: membershipId,
      church_name_normalized: "Igreja Esperança",
      invited_email_normalized: "pastor@esperanca.org",
      display_name_normalized: "Pastor Esperança",
      requires_password: true,
      invited_auth_user_id: "user-esperanca-id",
    },
    membership: { id: membershipId, status: "invited", accepted_at: null },
    onRpc(name) {
      if (name === "platform_replace_church_owner_invitation_with_dispatch") {
        return { data: null, error: { message: "dispatch_in_progress" } };
      }
      return { data: null, error: null };
    },
  });

  const req = createMockRequest(
    `https://www.meuchamado.org/api/platform/churches/${churchId}/owner-invitation/resend`,
    { method: "POST" }
  );
  const sessionClient = createMockSessionClient({ id: activeOperatorAuthUserId });

  const resInProgress = await handleResendOwnerInvitation(
    req,
    { churchId },
    {
      supabaseClient: sessionClient,
      adminClient: adminClientInProgress as unknown as ResendOwnerInvitationDependencies["adminClient"],
      emailProvider: mockEmailProvider,
    }
  );
  assert.strictEqual(resInProgress.status, 409);
  const dataInProgress = await resInProgress.json();
  assert.strictEqual(dataInProgress.error, "coordination_in_progress");

  // Caso 2: cooldown_active
  const adminClientCooldown = createMockAdminClient({
    operator: activeOperatorRow,
    church: { id: churchId, name: "Igreja Esperança", status: "active" },
    onboarding: {
      membership_id: membershipId,
      church_name_normalized: "Igreja Esperança",
      invited_email_normalized: "pastor@esperanca.org",
      display_name_normalized: "Pastor Esperança",
      requires_password: true,
      invited_auth_user_id: "user-esperanca-id",
    },
    membership: { id: membershipId, status: "invited", accepted_at: null },
    onRpc(name) {
      if (name === "platform_replace_church_owner_invitation_with_dispatch") {
        return { data: null, error: { message: "cooldown_active" } };
      }
      return { data: null, error: null };
    },
  });

  const resCooldown = await handleResendOwnerInvitation(
    req,
    { churchId },
    {
      supabaseClient: sessionClient,
      adminClient: adminClientCooldown as unknown as ResendOwnerInvitationDependencies["adminClient"],
      emailProvider: mockEmailProvider,
    }
  );
  assert.strictEqual(resCooldown.status, 429);
  const dataCooldown = await resCooldown.json();
  assert.strictEqual(dataCooldown.error, "coordination_cooldown");
});

test("15. Listagem de igrejas: operador ativo lista igrejas criadas de forma sanitizada", async () => {
  const req = createMockRequest("https://www.meuchamado.org/api/platform/churches", {
    method: "GET",
  });
  const sessionClient = createMockSessionClient({ id: activeOperatorAuthUserId });
  const adminClient = createMockAdminClient({
    operator: activeOperatorRow,
    church: { id: "church-1", name: "Igreja Alpha", status: "active" },
    onboarding: {
      id: "onb-1",
      church_id: "church-1",
      membership_id: "mem-1",
      church_name_normalized: "Igreja Alpha",
      invited_email_normalized: "alpha@igreja.org",
      display_name_normalized: "Pastor Alpha",
      requires_password: true,
      created_at: new Date().toISOString(),
    },
    membership: {
      id: "mem-1",
      status: "invited",
      accepted_at: null,
    },
  });

  const res = await handleListPlatformChurches(req, {
    supabaseClient: sessionClient,
    adminClient: adminClient as unknown as CreatePlatformChurchDependencies["adminClient"],
  });

  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.ok, true);
  assert.ok(Array.isArray(data.churches));
  assert.strictEqual(data.churches.length, 1);
  assert.strictEqual(data.churches[0].churchName, "Igreja Alpha");
  assert.strictEqual(data.churches[0].invitedEmail, "alpha@igreja.org");
  assert.strictEqual(data.churches[0].invitationToken, undefined); // Token nunca exposto
});
