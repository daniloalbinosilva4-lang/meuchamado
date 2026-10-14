import assert from "node:assert/strict";
import test from "node:test";

import {
  dispatchInitialOwnerInvitation,
  resendOwnerInvitation,
  resolveCanonicalOrigin,
  onboardChurchWithOwnerAndDispatch,
  createDefaultEmailProvider,
  escapeHtml,
  defaultAuthLinkGenerator,
  type DispatchInitialOwnerInvitationInput,
  type ResendOwnerInvitationInput,
  type OwnerInvitationDispatchEmailProvider,
  type PlatformDispatchAdminClientLike,
  type PlatformOnboardingAndDispatchAdminClientLike,
  type PlatformOperator,
  type AuthLinkGenerator,
  type OnboardChurchWithOwnerInput,
} from "../src/lib/platform/owner-invitation-dispatch";

const activeOperator: PlatformOperator = {
  id: "00000000-0000-0000-0000-000000000001",
  authUserId: "11111111-1111-1111-1111-111111111111",
  status: "active",
  createdAt: "2026-10-12T18:00:00Z",
  createdBy: null,
};

const suspendedOperator: PlatformOperator = {
  id: "00000000-0000-0000-0000-000000000002",
  authUserId: "22222222-2222-2222-2222-222222222222",
  status: "suspended",
  createdAt: "2026-10-12T18:00:00Z",
  createdBy: null,
};

// 43 caracteres url-safe válidos conforme regex ^[A-Za-z0-9_-]{43}$
const validTestToken = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP1";

const defaultInitialInput: DispatchInitialOwnerInvitationInput = {
  operator: activeOperator,
  churchId: "00000000-0000-4000-8000-000000000100",
  membershipId: "00000000-0000-4000-8000-000000000200",
  invitationId: "00000000-0000-4000-8000-000000000300",
  invitedEmail: "pastor@igreja.org",
  churchName: "Igreja Central de Testes",
  displayName: "Pastor Titular",
  requiresPassword: false,
  idempotentReplay: false,
  invitationToken: validTestToken,
};

const defaultResendInput: ResendOwnerInvitationInput = {
  operator: activeOperator,
  churchId: "00000000-0000-4000-8000-000000000100",
  membershipId: "00000000-0000-4000-8000-000000000200",
  invitedEmail: "pastor@igreja.org",
  churchName: "Igreja Central de Testes",
  displayName: "Pastor Titular",
};

type MockRpcHandler = (
  name: string,
  params?: Record<string, unknown>
) => Promise<{ data?: unknown; error?: unknown }> | { data?: unknown; error?: unknown };

type MockAdminClientResult = {
  client: PlatformDispatchAdminClientLike;
  rpcCalls: Array<{ name: string; params?: Record<string, unknown> }>;
};

type MockAdminClientOptions = {
  onRpc?: MockRpcHandler;
  defaultAttemptId?: string;
  defaultNewInvitationId?: string;
  activeInvitationRequiresPassword?: boolean | null;
  hasFromMethod?: boolean;
};

function createMockDispatchAdminClient(options: MockAdminClientOptions = {}): MockAdminClientResult {
  const rpcCalls: Array<{ name: string; params?: Record<string, unknown> }> = [];
  const attemptId = options.defaultAttemptId ?? "aaaaaaaa-bbbb-4000-8000-cccccccccccc";
  const newInvitationId = options.defaultNewInvitationId ?? "dddddddd-eeee-4000-8000-ffffffffffff";
  const activeRequiresPassword =
    options.activeInvitationRequiresPassword !== undefined
      ? options.activeInvitationRequiresPassword
      : false;

  const client: PlatformDispatchAdminClientLike = {
    async rpc(name, params) {
      rpcCalls.push({ name, params });
      if (options.onRpc) {
        const res = await options.onRpc(name, params);
        return {
          data: res.data ?? null,
          error: (res.error as { message?: string; code?: string; status?: number }) ?? null,
        };
      }

      if (name === "platform_acquire_initial_owner_invitation_dispatch") {
        return {
          data: [{ attempt_id: attemptId, acquired: true, rejection_reason: null }],
          error: null,
        };
      }
      if (name === "platform_mark_owner_invitation_dispatch_in_flight") {
        return {
          data: true,
          error: null,
        };
      }
      if (name === "platform_finalize_owner_invitation_dispatch") {
        const status = params?.input_status as string;
        const providerMessageId = params?.input_provider_message_id as string | null | undefined;
        const failureReason = params?.input_failure_reason as string | null | undefined;

        const validStatuses = new Set([
          "accepted_by_provider",
          "confirmed_failure",
          "rate_limited",
          "unknown_outcome",
          "interrupted_pre_send",
        ]);

        if (!status || !validStatuses.has(status)) {
          return {
            data: null,
            error: { message: "invalid finalization parameters", code: "P0001" },
          };
        }

        if (status === "accepted_by_provider") {
          if (
            !providerMessageId ||
            typeof providerMessageId !== "string" ||
            providerMessageId.length < 1 ||
            providerMessageId.length > 255 ||
            (failureReason !== null && failureReason !== undefined)
          ) {
            return {
              data: null,
              error: { message: "invalid accepted payload", code: "P0001" },
            };
          }
        } else {
          if (providerMessageId !== null && providerMessageId !== undefined) {
            return {
              data: null,
              error: {
                message: "provider_message_id not allowed for non-accepted status",
                code: "P0001",
              },
            };
          }

          if (status === "interrupted_pre_send") {
            if (
              failureReason !== null &&
              failureReason !== undefined &&
              !["client_aborted", "bad_request"].includes(failureReason)
            ) {
              return {
                data: null,
                error: { message: "invalid failure reason", code: "P0001" },
              };
            }
          } else {
            const allowedReasons = new Set([
              "bad_request",
              "unauthorized",
              "forbidden",
              "unprocessable_entity",
              "rate_limited",
              "gateway_timeout",
              "network_timeout",
              "connection_error",
              "service_unavailable",
              "internal_provider_error",
              "unknown_provider_error",
              "client_aborted",
            ]);
            if (!failureReason || !allowedReasons.has(failureReason)) {
              return {
                data: null,
                error: { message: "invalid failure reason", code: "P0001" },
              };
            }
          }
        }

        return {
          data: [{ finalized: true, was_stale: false, current_status: status }],
          error: null,
        };
      }
      if (name === "platform_replace_church_owner_invitation_with_dispatch") {
        return {
          data: [
            {
              invitation_id: newInvitationId,
              attempt_id: attemptId,
              expires_at: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
              requires_password: false,
            },
          ],
          error: null,
        };
      }

      return { data: null, error: null };
    },
  };

  if (options.hasFromMethod !== false) {
    client.from = () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      is() {
        return this;
      },
      order() {
        return this;
      },
      limit() {
        return this;
      },
      async maybeSingle() {
        if (typeof activeRequiresPassword === "boolean") {
          return {
            data: { requires_password: activeRequiresPassword },
            error: null,
          };
        }
        return { data: null, error: null };
      },
      async single() {
        if (typeof activeRequiresPassword === "boolean") {
          return {
            data: { requires_password: activeRequiresPassword },
            error: null,
          };
        }
        return { data: null, error: null };
      },
    });
  }

  return { client, rpcCalls };
}

function createMockEmailProvider(options?: {
  shouldFail?: boolean;
  errorType?: "rate_limited" | "bad_request" | "service_unavailable" | "network_timeout" | "unknown_error";
  failureReason?: string;
  providerMessageId?: string | null;
}): {
  provider: OwnerInvitationDispatchEmailProvider;
  sendCalls: Array<{
    attemptId: string;
    toEmail: string;
    inviteeName: string;
    churchName: string;
    inviteUrl: string;
  }>;
} {
  const sendCalls: Array<{
    attemptId: string;
    toEmail: string;
    inviteeName: string;
    churchName: string;
    inviteUrl: string;
  }> = [];

  const provider: OwnerInvitationDispatchEmailProvider = {
    async sendEmail(params) {
      sendCalls.push(params);
      if (options?.shouldFail) {
        return {
          ok: false,
          errorType: options.errorType ?? "unknown_error",
          failureReason: options.failureReason ?? "bad_request",
        };
      }
      return {
        ok: true,
        providerMessageId:
          options && "providerMessageId" in options
            ? options.providerMessageId
            : "resend_mock_msg_12345",
      };
    },
  };

  return { provider, sendCalls };
}

test("1. guard: operador ausente ou nulo retorna unauthenticated", async () => {
  const { client, rpcCalls } = createMockDispatchAdminClient({});
  const { provider, sendCalls } = createMockEmailProvider();

  const res1 = await dispatchInitialOwnerInvitation(
    { ...defaultInitialInput, operator: null as unknown as PlatformOperator },
    { adminClient: client, emailProvider: provider }
  );
  assert.strictEqual(res1.ok, false);
  assert.strictEqual(res1.reason, "unauthenticated");

  const res2 = await resendOwnerInvitation(
    { ...defaultResendInput, operator: undefined as unknown as PlatformOperator },
    { adminClient: client, emailProvider: provider }
  );
  assert.strictEqual(res2.ok, false);
  assert.strictEqual(res2.reason, "unauthenticated");

  assert.strictEqual(rpcCalls.length, 0);
  assert.strictEqual(sendCalls.length, 0);
});

test("2. guard: operador inativo ou suspenso retorna forbidden", async () => {
  const { client, rpcCalls } = createMockDispatchAdminClient({});
  const { provider, sendCalls } = createMockEmailProvider();

  const res1 = await dispatchInitialOwnerInvitation(
    { ...defaultInitialInput, operator: suspendedOperator },
    { adminClient: client, emailProvider: provider }
  );
  assert.strictEqual(res1.ok, false);
  assert.strictEqual(res1.reason, "forbidden");

  const res2 = await resendOwnerInvitation(
    { ...defaultResendInput, operator: suspendedOperator },
    { adminClient: client, emailProvider: provider }
  );
  assert.strictEqual(res2.ok, false);
  assert.strictEqual(res2.reason, "forbidden");

  assert.strictEqual(rpcCalls.length, 0);
  assert.strictEqual(sendCalls.length, 0);
});

test("3. validacao: inputs invalidos retornam invalid_input sem lancar excecao", async () => {
  const { client, rpcCalls } = createMockDispatchAdminClient({});
  const { provider, sendCalls } = createMockEmailProvider();

  // Email inválido
  const resEmail = await dispatchInitialOwnerInvitation(
    { ...defaultInitialInput, invitedEmail: "email-invalido-sem-arroba" },
    { adminClient: client, emailProvider: provider }
  );
  assert.strictEqual(resEmail.ok, false);
  assert.strictEqual(resEmail.reason, "invalid_input");

  // Token inválido (caracteres ou tamanho inadequado)
  const resToken = await dispatchInitialOwnerInvitation(
    { ...defaultInitialInput, invitationToken: "curto" },
    { adminClient: client, emailProvider: provider }
  );
  assert.strictEqual(resToken.ok, false);
  assert.strictEqual(resToken.reason, "invalid_input");

  // Campos não string / vazios
  const resChurch = await resendOwnerInvitation(
    { ...defaultResendInput, churchId: "" },
    { adminClient: client, emailProvider: provider }
  );
  assert.strictEqual(resChurch.ok, false);
  assert.strictEqual(resChurch.reason, "invalid_input");

  assert.strictEqual(rpcCalls.length, 0);
  assert.strictEqual(sendCalls.length, 0);
});

test("4. replay da criacao (idempotentReplay=true) pula envio sem chamar banco nem provedor", async () => {
  const { client, rpcCalls } = createMockDispatchAdminClient({});
  const { provider, sendCalls } = createMockEmailProvider();

  const res = await dispatchInitialOwnerInvitation(
    { ...defaultInitialInput, idempotentReplay: true, invitationToken: null },
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.status, "replay_skipped");
  assert.strictEqual(rpcCalls.length, 0);
  assert.strictEqual(sendCalls.length, 0);
});

test("5. envio inicial com sucesso: adquire coordenacao, marca in_flight, envia email e finaliza accepted_by_provider", async () => {
  const attemptId = "11111111-2222-3333-4444-555555555555";
  const { client, rpcCalls } = createMockDispatchAdminClient({ defaultAttemptId: attemptId });
  const { provider, sendCalls } = createMockEmailProvider({ providerMessageId: "resend_msg_alpha" });

  const res = await dispatchInitialOwnerInvitation(
    defaultInitialInput,
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.status, "accepted_by_provider");
  assert.strictEqual(res.attemptId, attemptId);
  assert.strictEqual(res.providerMessageId, "resend_msg_alpha");
  assert.strictEqual(res.invitationId, defaultInitialInput.invitationId);

  // Verifica sequencia exata de RPCs
  assert.strictEqual(rpcCalls.length, 3);
  assert.strictEqual(rpcCalls[0].name, "platform_acquire_initial_owner_invitation_dispatch");
  assert.strictEqual(rpcCalls[0].params?.input_membership_id, defaultInitialInput.membershipId);
  assert.strictEqual(rpcCalls[0].params?.input_invitation_id, defaultInitialInput.invitationId);

  assert.strictEqual(rpcCalls[1].name, "platform_mark_owner_invitation_dispatch_in_flight");
  assert.strictEqual(rpcCalls[1].params?.input_attempt_id, attemptId);

  assert.strictEqual(rpcCalls[2].name, "platform_finalize_owner_invitation_dispatch");
  assert.strictEqual(rpcCalls[2].params?.input_attempt_id, attemptId);
  assert.strictEqual(rpcCalls[2].params?.input_status, "accepted_by_provider");
  assert.strictEqual(rpcCalls[2].params?.input_provider_message_id, "resend_msg_alpha");
  assert.strictEqual(rpcCalls[2].params?.input_failure_reason, null);

  // Provedor recebeu attemptId como Idempotency-Key
  assert.strictEqual(sendCalls.length, 1);
  assert.strictEqual(sendCalls[0].attemptId, attemptId);
  assert.strictEqual(sendCalls[0].toEmail, defaultInitialInput.invitedEmail);
  assert.ok(sendCalls[0].inviteUrl.includes(validTestToken));
});

test("6. bloqueio de aquisicao inicial: RPC retorna acquired=false e aborta sem chamar in_flight nem provedor", async () => {
  const { client, rpcCalls } = createMockDispatchAdminClient({
    onRpc(name) {
      if (name === "platform_acquire_initial_owner_invitation_dispatch") {
        return {
          data: [{ acquired: false, attempt_id: null, rejection_reason: "already_acquired" }],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  });
  const { provider, sendCalls } = createMockEmailProvider();

  const res = await dispatchInitialOwnerInvitation(
    defaultInitialInput,
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.reason, "coordination_blocked");
  assert.strictEqual(res.rejectionReason, "already_acquired");

  // Apenas a chamada de aquisição foi feita
  assert.strictEqual(rpcCalls.length, 1);
  assert.strictEqual(sendCalls.length, 0);
});

test("7. bloqueio de in_flight: marked=false aborta antes do envio, finaliza interrupted_pre_send e nao chama provedor", async () => {
  const attemptId = "22222222-3333-4444-5555-666666666666";
  const { client, rpcCalls } = createMockDispatchAdminClient({
    defaultAttemptId: attemptId,
    onRpc(name) {
      if (name === "platform_acquire_initial_owner_invitation_dispatch") {
        return { data: [{ acquired: true, attempt_id: attemptId, rejection_reason: null }], error: null };
      }
      if (name === "platform_mark_owner_invitation_dispatch_in_flight") {
        return { data: false, error: null };
      }
      if (name === "platform_finalize_owner_invitation_dispatch") {
        return { data: [{ finalized: true, was_stale: false, current_status: "interrupted_pre_send" }], error: null };
      }
      return { data: null, error: null };
    },
  });
  const { provider, sendCalls } = createMockEmailProvider();

  const res = await dispatchInitialOwnerInvitation(
    defaultInitialInput,
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.reason, "pre_send_interrupted");
  assert.strictEqual(res.rejectionReason, "in_flight_rejected");

  // Verifica que in_flight falhou e finalizou como interrupted_pre_send
  assert.strictEqual(rpcCalls.length, 3);
  assert.strictEqual(rpcCalls[1].name, "platform_mark_owner_invitation_dispatch_in_flight");
  assert.strictEqual(rpcCalls[2].name, "platform_finalize_owner_invitation_dispatch");
  assert.strictEqual(rpcCalls[2].params?.input_status, "interrupted_pre_send");

  // Provedor JAMAIS foi chamado
  assert.strictEqual(sendCalls.length, 0);
});

test("8. falha antes do envio: geracao de link falha e finaliza interrupted_pre_send", async () => {
  const attemptId = "33333333-4444-5555-6666-777777777777";
  const { client, rpcCalls } = createMockDispatchAdminClient({ defaultAttemptId: attemptId });
  const { provider, sendCalls } = createMockEmailProvider();

  const failingLinkGenerator: AuthLinkGenerator = async () => {
    throw new Error("Erro simulado no link generator");
  };

  const res = await dispatchInitialOwnerInvitation(
    defaultInitialInput,
    {
      adminClient: client,
      emailProvider: provider,
      authLinkGenerator: failingLinkGenerator,
    }
  );

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.reason, "pre_send_interrupted");

  // Aquisição foi feita, falhou antes de in_flight, e finalizou com interrupted_pre_send
  assert.strictEqual(rpcCalls.length, 2);
  assert.strictEqual(rpcCalls[0].name, "platform_acquire_initial_owner_invitation_dispatch");
  assert.strictEqual(rpcCalls[1].name, "platform_finalize_owner_invitation_dispatch");
  assert.strictEqual(rpcCalls[1].params?.input_status, "interrupted_pre_send");
  assert.strictEqual(sendCalls.length, 0);
});

test("9. reenvio com sucesso: gera novo token, substitui convite, marca in_flight, envia e finaliza", async () => {
  const attemptId = "44444444-5555-6666-7777-888888888888";
  const newInvitationId = "55555555-6666-7777-8888-999999999999";
  const { client, rpcCalls } = createMockDispatchAdminClient({
    defaultAttemptId: attemptId,
    defaultNewInvitationId: newInvitationId,
  });
  const { provider, sendCalls } = createMockEmailProvider({ providerMessageId: "resend_msg_resend_1" });

  const res = await resendOwnerInvitation(
    defaultResendInput,
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.status, "accepted_by_provider");
  assert.strictEqual(res.attemptId, attemptId);
  assert.strictEqual(res.invitationId, newInvitationId);
  assert.strictEqual(res.providerMessageId, "resend_msg_resend_1");

  // Verifica sequencia de RPCs
  assert.strictEqual(rpcCalls.length, 3);
  assert.strictEqual(rpcCalls[0].name, "platform_replace_church_owner_invitation_with_dispatch");
  assert.ok(typeof rpcCalls[0].params?.input_token_digest === "string");
  assert.ok((rpcCalls[0].params?.input_token_digest as string).startsWith("\\x"));

  assert.strictEqual(rpcCalls[1].name, "platform_mark_owner_invitation_dispatch_in_flight");
  assert.strictEqual(rpcCalls[2].name, "platform_finalize_owner_invitation_dispatch");
  assert.strictEqual(rpcCalls[2].params?.input_status, "accepted_by_provider");

  assert.strictEqual(sendCalls.length, 1);
  assert.strictEqual(sendCalls[0].attemptId, attemptId);
});

test("10. reenvio bloqueado: lease ativo retorna coordination_in_progress sem alterar convite", async () => {
  const { client, rpcCalls } = createMockDispatchAdminClient({
    onRpc(name) {
      if (name === "platform_replace_church_owner_invitation_with_dispatch") {
        return { data: null, error: { message: "dispatch_in_progress", code: "P0001" } };
      }
      return { data: null, error: null };
    },
  });
  const { provider, sendCalls } = createMockEmailProvider();

  const res = await resendOwnerInvitation(
    defaultResendInput,
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.reason, "coordination_in_progress");
  assert.strictEqual(rpcCalls.length, 1);
  assert.strictEqual(sendCalls.length, 0);
});

test("11. reenvio bloqueado: cooldown ativo retorna coordination_cooldown sem alterar convite", async () => {
  const { client, rpcCalls } = createMockDispatchAdminClient({
    onRpc(name) {
      if (name === "platform_replace_church_owner_invitation_with_dispatch") {
        return { data: null, error: { message: "cooldown_active", code: "P0001" } };
      }
      return { data: null, error: null };
    },
  });
  const { provider, sendCalls } = createMockEmailProvider();

  const res = await resendOwnerInvitation(
    defaultResendInput,
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.reason, "coordination_cooldown");
  assert.strictEqual(rpcCalls.length, 1);
  assert.strictEqual(sendCalls.length, 0);
});

test("12. reenvio bloqueado: membership ja aceita retorna invalid_invitation", async () => {
  const { client, rpcCalls } = createMockDispatchAdminClient({
    onRpc(name) {
      if (name === "platform_replace_church_owner_invitation_with_dispatch") {
        return { data: null, error: { message: "invalid platform church invitation", code: "P0001" } };
      }
      return { data: null, error: null };
    },
  });
  const { provider, sendCalls } = createMockEmailProvider();

  const res = await resendOwnerInvitation(
    defaultResendInput,
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.reason, "invalid_invitation");
  assert.strictEqual(rpcCalls.length, 1);
  assert.strictEqual(sendCalls.length, 0);
});

test("13. falha definitiva do provedor (400/422): finaliza com confirmed_failure e nao reenviar", async () => {
  const attemptId = "66666666-7777-8888-9999-000000000000";
  const { client, rpcCalls } = createMockDispatchAdminClient({ defaultAttemptId: attemptId });
  const { provider, sendCalls } = createMockEmailProvider({
    shouldFail: true,
    errorType: "bad_request",
    failureReason: "bad_request",
  });

  const res = await dispatchInitialOwnerInvitation(
    defaultInitialInput,
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.reason, "confirmed_failure");
  assert.strictEqual(res.attemptId, attemptId);

  assert.strictEqual(rpcCalls.length, 3);
  assert.strictEqual(rpcCalls[2].name, "platform_finalize_owner_invitation_dispatch");
  assert.strictEqual(rpcCalls[2].params?.input_status, "confirmed_failure");
  assert.strictEqual(rpcCalls[2].params?.input_failure_reason, "bad_request");
  assert.strictEqual(rpcCalls[2].params?.input_provider_message_id, null);
  assert.strictEqual(sendCalls.length, 1);
});

test("14. rate limit do provedor (429): finaliza com rate_limited e nao reenviar automaticamente", async () => {
  const attemptId = "77777777-8888-9999-0000-111111111111";
  const { client, rpcCalls } = createMockDispatchAdminClient({ defaultAttemptId: attemptId });
  const { provider, sendCalls } = createMockEmailProvider({
    shouldFail: true,
    errorType: "rate_limited",
    failureReason: "rate_limited",
  });

  const res = await dispatchInitialOwnerInvitation(
    defaultInitialInput,
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.reason, "rate_limited");
  assert.strictEqual(res.attemptId, attemptId);

  assert.strictEqual(rpcCalls.length, 3);
  assert.strictEqual(rpcCalls[2].name, "platform_finalize_owner_invitation_dispatch");
  assert.strictEqual(rpcCalls[2].params?.input_status, "rate_limited");
  assert.strictEqual(rpcCalls[2].params?.input_failure_reason, "rate_limited");
  assert.strictEqual(sendCalls.length, 1);
});

test("15. timeout ou resultado desconhecido do provedor: finaliza unknown_outcome sem reenvio automatico", async () => {
  const attemptId = "88888888-9999-0000-1111-222222222222";
  const { client, rpcCalls } = createMockDispatchAdminClient({ defaultAttemptId: attemptId });
  const throwingProvider: OwnerInvitationDispatchEmailProvider = {
    async sendEmail() {
      throw new Error("ETIMEDOUT: Connection timed out to api.resend.com");
    },
  };

  const res = await dispatchInitialOwnerInvitation(
    defaultInitialInput,
    { adminClient: client, emailProvider: throwingProvider }
  );

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.reason, "unknown_outcome");
  assert.strictEqual(res.attemptId, attemptId);

  assert.strictEqual(rpcCalls.length, 3);
  assert.strictEqual(rpcCalls[2].name, "platform_finalize_owner_invitation_dispatch");
  assert.strictEqual(rpcCalls[2].params?.input_status, "unknown_outcome");
  assert.strictEqual(rpcCalls[2].params?.input_failure_reason, "network_timeout");
});

test("16. finalizacao antiga ou expirada (was_stale=true): tratada com seguranca retornando stale_attempt", async () => {
  const attemptId = "99999999-0000-1111-2222-333333333333";
  const { client, rpcCalls } = createMockDispatchAdminClient({
    defaultAttemptId: attemptId,
    onRpc(name) {
      if (name === "platform_acquire_initial_owner_invitation_dispatch") {
        return { data: [{ acquired: true, attempt_id: attemptId, rejection_reason: null }], error: null };
      }
      if (name === "platform_mark_owner_invitation_dispatch_in_flight") {
        return { data: true, error: null };
      }
      if (name === "platform_finalize_owner_invitation_dispatch") {
        return {
          data: [{ finalized: false, was_stale: true, current_status: "unknown_outcome" }],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  });
  const { provider } = createMockEmailProvider();

  const res = await dispatchInitialOwnerInvitation(
    defaultInitialInput,
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.reason, "stale_attempt");
  assert.strictEqual(res.attemptId, attemptId);
  assert.strictEqual(res.externalDispatchAccepted, true);
  assert.strictEqual(res.persistenceUnconfirmed, true);
  assert.strictEqual(rpcCalls.length, 3);
});

test("17. finalizacao conflitante (finalized=false, was_stale=false): tratada com seguranca", async () => {
  const attemptId = "aaaaaaaa-1111-2222-3333-444444444444";
  const { client, rpcCalls } = createMockDispatchAdminClient({
    defaultAttemptId: attemptId,
    onRpc(name) {
      if (name === "platform_acquire_initial_owner_invitation_dispatch") {
        return { data: [{ acquired: true, attempt_id: attemptId, rejection_reason: null }], error: null };
      }
      if (name === "platform_mark_owner_invitation_dispatch_in_flight") {
        return { data: true, error: null };
      }
      if (name === "platform_finalize_owner_invitation_dispatch") {
        return {
          data: [{ finalized: false, was_stale: false, current_status: "accepted_by_provider" }],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  });
  const { provider } = createMockEmailProvider();

  const res = await dispatchInitialOwnerInvitation(
    defaultInitialInput,
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.reason, "finalization_conflict");
  assert.strictEqual(res.attemptId, attemptId);
  assert.strictEqual(res.externalDispatchAccepted, true);
  assert.strictEqual(res.persistenceUnconfirmed, true);
  assert.strictEqual(rpcCalls.length, 3);
});

test("18. ausencia de configuracao: sem emailProvider e sem env vars retorna missing_configuration", async () => {
  const prevKey = process.env.RESEND_API_KEY;
  const prevFrom = process.env.RESEND_FROM_EMAIL;
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM_EMAIL;

  try {
    const { client, rpcCalls } = createMockDispatchAdminClient({});

    const res = await dispatchInitialOwnerInvitation(
      defaultInitialInput,
      { adminClient: client }
    );

    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.reason, "missing_configuration");
    assert.strictEqual(rpcCalls.length, 0);
  } finally {
    if (prevKey) process.env.RESEND_API_KEY = prevKey;
    if (prevFrom) process.env.RESEND_FROM_EMAIL = prevFrom;
  }
});

test("19. resolucao de URL canonica: proibe app.meuchamado.com.br, rejeita *.vercel.app arbitrario e adota meuchamado.org", () => {
  // Proibição estrita de app.meuchamado.com.br
  assert.strictEqual(
    resolveCanonicalOrigin("https://app.meuchamado.com.br"),
    "https://www.meuchamado.org"
  );

  // *.vercel.app arbitrário sem VERCEL_URL configurado é rejeitado e cai no canônico
  assert.strictEqual(
    resolveCanonicalOrigin("https://evil-unauthorized.vercel.app"),
    "https://www.meuchamado.org"
  );

  // Preview autorizado somente quando bate com VERCEL_URL do ambiente
  const prevVercel = process.env.VERCEL_URL;
  try {
    process.env.VERCEL_URL = "preview-123.vercel.app";
    assert.strictEqual(
      resolveCanonicalOrigin("https://preview-123.vercel.app"),
      "https://preview-123.vercel.app"
    );
  } finally {
    if (prevVercel) {
      process.env.VERCEL_URL = prevVercel;
    } else {
      delete process.env.VERCEL_URL;
    }
  }

  // Localhost autorizado para desenvolvimento
  assert.strictEqual(
    resolveCanonicalOrigin("http://localhost:3000"),
    "http://localhost:3000"
  );

  // Produção legada canonicaliza para www.meuchamado.org
  assert.strictEqual(
    resolveCanonicalOrigin("https://meuchamado.org"),
    "https://www.meuchamado.org"
  );
});

test("20. ausencia de dados sensiveis nos logs: console.error sanitizado nunca expoe tokens, urls, emails ou chaves", async () => {
  const loggedErrors: Array<{ stage: string; payload: unknown }> = [];
  const originalError = console.error;
  console.error = (msg: string, payload: unknown) => {
    loggedErrors.push({ stage: msg, payload });
  };

  try {
    const attemptId = "bbbbbbbb-2222-3333-4444-555555555555";
    const { client } = createMockDispatchAdminClient({
      defaultAttemptId: attemptId,
      onRpc(name) {
        if (name === "platform_acquire_initial_owner_invitation_dispatch") {
          return { data: [{ acquired: true, attempt_id: attemptId, rejection_reason: null }], error: null };
        }
        if (name === "platform_mark_owner_invitation_dispatch_in_flight") {
          return {
            data: null,
            error: {
              message: `Error with token=${validTestToken} email=${defaultInitialInput.invitedEmail} key=re_123456789`,
              code: "P0001",
            },
          };
        }
        return { data: null, error: null };
      },
    });

    const { provider } = createMockEmailProvider();

    await dispatchInitialOwnerInvitation(
      defaultInitialInput,
      { adminClient: client, emailProvider: provider }
    );

    assert.ok(loggedErrors.length > 0);
    const combinedLog = JSON.stringify(loggedErrors);

    // Garante que dados sensíveis JAMAIS vazaram para os logs
    assert.strictEqual(combinedLog.includes(validTestToken), false);
    assert.strictEqual(combinedLog.includes(defaultInitialInput.invitedEmail), false);
    assert.strictEqual(combinedLog.includes("re_123456789"), false);
  } finally {
    console.error = originalError;
  }
});

test("21. fronteira do Auth: conta com requires_password=true utiliza authLinkGenerator injetavel", async () => {
  const attemptId = "cccccccc-3333-4444-5555-666666666666";
  const { client } = createMockDispatchAdminClient({ defaultAttemptId: attemptId });
  const { provider, sendCalls } = createMockEmailProvider();

  let linkGeneratorCalled = false;
  const customLinkGenerator: AuthLinkGenerator = async (params) => {
    linkGeneratorCalled = true;
    assert.strictEqual(params.requiresPassword, true);
    assert.strictEqual(params.email, defaultInitialInput.invitedEmail);
    assert.strictEqual(params.invitationToken, validTestToken);
    return {
      inviteUrl: `${params.origin}/auth/invite?invitation_token=${params.invitationToken}&custom_auth=true`,
    };
  };

  const res = await dispatchInitialOwnerInvitation(
    { ...defaultInitialInput, requiresPassword: true },
    {
      adminClient: client,
      emailProvider: provider,
      authLinkGenerator: customLinkGenerator,
    }
  );

  assert.strictEqual(res.ok, true);
  assert.strictEqual(linkGeneratorCalled, true);
  assert.strictEqual(sendCalls.length, 1);
  assert.ok(sendCalls[0].inviteUrl.includes("custom_auth=true"));
});

test("22. integrado: onboardChurchWithOwnerAndDispatch orquestra onboarding + despacho inicial com sucesso", async () => {
  const churchId = "00000000-0000-4000-8000-000000000100";
  const membershipId = "00000000-0000-4000-8000-000000000200";
  const invitationId = "00000000-0000-4000-8000-000000000300";
  const attemptId = "aaaaaaaa-bbbb-4000-8000-cccccccccccc";
  const rpcCalls: Array<{ name: string; params?: Record<string, unknown> }> = [];

  const compositeClient = {
    async rpc(name: string, params?: Record<string, unknown>) {
      rpcCalls.push({ name, params });
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: "99999999-9999-4000-8000-999999999999",
              intent_status: "resolved_preexisting",
              account_origin: "preexisting",
              invited_auth_user_id: "88888888-8888-4000-8000-888888888888",
              requires_password: false,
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
              invitation_id: invitationId,
              church_id: churchId,
              membership_id: membershipId,
              expires_at: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
              requires_password: false,
              idempotent_replay: false,
            },
          ],
          error: null,
        };
      }
      if (name === "platform_acquire_initial_owner_invitation_dispatch") {
        return { data: [{ attempt_id: attemptId, acquired: true, rejection_reason: null }], error: null };
      }
      if (name === "platform_mark_owner_invitation_dispatch_in_flight") {
        return { data: true, error: null };
      }
      if (name === "platform_finalize_owner_invitation_dispatch") {
        return { data: [{ finalized: true, was_stale: false, current_status: "accepted_by_provider" }], error: null };
      }
      return { data: null, error: null };
    },
    auth: {
      admin: {
        async createUser() {
          return { data: { user: null }, error: null };
        },
      },
    },
  };

  const { provider, sendCalls } = createMockEmailProvider({ providerMessageId: "msg_integrated_01" });

  const input: OnboardChurchWithOwnerInput = {
    operator: activeOperator,
    idempotencyKey: "test-idempotency-key-integ",
    churchName: "Igreja Integrada",
    invitedEmail: "pastor.integ@exemplo.org",
    displayName: "Pastor Integrado",
  };

  const res = await onboardChurchWithOwnerAndDispatch(input, {
    adminClient: compositeClient as unknown as PlatformOnboardingAndDispatchAdminClientLike,
    emailProvider: provider,
  });

  assert.strictEqual(res.ok, true);
  if (res.ok) {
    assert.strictEqual(res.onboarding.ok, true);
    assert.strictEqual(res.onboarding.result.churchId, churchId);
    assert.strictEqual(res.dispatch.ok, true);
    if (res.dispatch.ok) {
      assert.strictEqual(res.dispatch.status, "accepted_by_provider");
      assert.strictEqual(res.dispatch.attemptId, attemptId);
      assert.strictEqual(res.dispatch.providerMessageId, "msg_integrated_01");
    }
  }

  assert.strictEqual(sendCalls.length, 1);
  assert.strictEqual(sendCalls[0].attemptId, attemptId);
});

test("23. integrado: replay de onboarding pula envio do despacho sem chamar provedor", async () => {
  const compositeClient = {
    async rpc(name: string) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: "99999999-9999-4000-8000-999999999999",
              intent_status: "completed",
              account_origin: "preexisting",
              invited_auth_user_id: "88888888-8888-4000-8000-888888888888",
              requires_password: false,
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
              invitation_id: "inv-replay",
              church_id: "church-replay",
              membership_id: "member-replay",
              expires_at: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
              requires_password: false,
              idempotent_replay: true,
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    },
    auth: {
      admin: {
        async createUser() {
          return { data: { user: null }, error: null };
        },
      },
    },
  };

  const { provider, sendCalls } = createMockEmailProvider();

  const input: OnboardChurchWithOwnerInput = {
    operator: activeOperator,
    idempotencyKey: "test-idempotency-key-replay",
    churchName: "Igreja Replay",
    invitedEmail: "pastor.replay@exemplo.org",
    displayName: "Pastor Replay",
  };

  const res = await onboardChurchWithOwnerAndDispatch(input, {
    adminClient: compositeClient as unknown as PlatformOnboardingAndDispatchAdminClientLike,
    emailProvider: provider,
  });

  assert.strictEqual(res.ok, true);
  if (res.ok) {
    assert.strictEqual(res.onboarding.result.idempotentReplay, true);
    assert.strictEqual(res.onboarding.result.invitationToken, null);
    assert.strictEqual(res.dispatch.ok, true);
    if (res.dispatch.ok) {
      assert.strictEqual(res.dispatch.status, "replay_skipped");
    }
  }

  assert.strictEqual(sendCalls.length, 0);
});

test("24. integrado: falha no onboarding interrompe fluxo antes do despacho", async () => {
  const compositeClient = {
    async rpc(name: string) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: null,
          error: { message: "database error", code: "P0001" },
        };
      }
      return { data: null, error: null };
    },
    auth: {
      admin: {
        async createUser() {
          return { data: { user: null }, error: null };
        },
      },
    },
  };

  const { provider, sendCalls } = createMockEmailProvider();

  const input: OnboardChurchWithOwnerInput = {
    operator: activeOperator,
    idempotencyKey: "test-idempotency-key-fail",
    churchName: "Igreja Falha",
    invitedEmail: "pastor.fail@exemplo.org",
    displayName: "Pastor Falha",
  };

  const res = await onboardChurchWithOwnerAndDispatch(input, {
    adminClient: compositeClient as unknown as PlatformOnboardingAndDispatchAdminClientLike,
    emailProvider: provider,
  });

  assert.strictEqual(res.ok, false);
  if (!res.ok) {
    assert.strictEqual(res.stage, "onboarding");
  }
  assert.strictEqual(sendCalls.length, 0);
});

test("25. provedor aceita o envio, mas finalizacao falha: preserva dados externos e indica persistencia nao confirmada sem reenvio", async () => {
  const attemptId = "77777777-8888-9999-0000-111111111111";
  const { client, rpcCalls } = createMockDispatchAdminClient({
    defaultAttemptId: attemptId,
    onRpc(name) {
      if (name === "platform_acquire_initial_owner_invitation_dispatch") {
        return { data: [{ attempt_id: attemptId, acquired: true, rejection_reason: null }], error: null };
      }
      if (name === "platform_mark_owner_invitation_dispatch_in_flight") {
        return { data: true, error: null };
      }
      if (name === "platform_finalize_owner_invitation_dispatch") {
        return { data: null, error: { message: "statement timeout", code: "57014" } };
      }
      return { data: null, error: null };
    },
  });
  const { provider, sendCalls } = createMockEmailProvider({
    providerMessageId: "msg_accepted_by_resend_999",
  });

  const res = await dispatchInitialOwnerInvitation(
    defaultInitialInput,
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.reason, "persistence_unconfirmed");
  assert.strictEqual(res.attemptId, attemptId);
  assert.strictEqual(res.providerMessageId, "msg_accepted_by_resend_999");
  assert.strictEqual(res.externalDispatchAccepted, true);
  assert.strictEqual(res.persistenceUnconfirmed, true);

  assert.strictEqual(sendCalls.length, 1);
  assert.strictEqual(rpcCalls.length, 3);
});

test("26. conta nova sem adaptador auth customizado: falha com missing_configuration antes de adquirir coordenacao (0 RPCs)", async () => {
  const { client, rpcCalls } = createMockDispatchAdminClient({});
  const { provider, sendCalls } = createMockEmailProvider();

  const res = await dispatchInitialOwnerInvitation(
    { ...defaultInitialInput, requiresPassword: true },
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.reason, "missing_configuration");
  assert.strictEqual(rpcCalls.length, 0);
  assert.strictEqual(sendCalls.length, 0);
});

test("27. reenvio para conta nova sem adaptador auth customizado: falha antes de revogar/substituir convite (0 RPCs)", async () => {
  const { provider, sendCalls } = createMockEmailProvider();

  // Caso A: requiresPassword omitido e servidor tem activeInvitationRequiresPassword: true -> falha com missing_configuration (0 RPCs)
  const { client: clientA, rpcCalls: rpcCallsA } = createMockDispatchAdminClient({
    activeInvitationRequiresPassword: true,
  });
  const resA = await resendOwnerInvitation(
    defaultResendInput,
    { adminClient: clientA, emailProvider: provider }
  );
  assert.strictEqual(resA.ok, false);
  assert.strictEqual(resA.reason, "missing_configuration");
  assert.strictEqual(rpcCallsA.length, 0);

  // Caso B: entrada do navegador envia requiresPassword: false falso, mas servidor tem requires_password: true -> bloqueia com missing_configuration (0 RPCs)
  const { client: clientB, rpcCalls: rpcCallsB } = createMockDispatchAdminClient({
    activeInvitationRequiresPassword: true,
  });
  const resB = await resendOwnerInvitation(
    { ...defaultResendInput, requiresPassword: false },
    { adminClient: clientB, emailProvider: provider }
  );
  assert.strictEqual(resB.ok, false);
  assert.strictEqual(resB.reason, "missing_configuration");
  assert.strictEqual(rpcCallsB.length, 0);

  // Caso C: estado do servidor não pode ser comprovado (sem método from ou retorno nulo) com requiresPassword omitido -> falha com missing_configuration (0 RPCs)
  const { client: clientC, rpcCalls: rpcCallsC } = createMockDispatchAdminClient({
    hasFromMethod: false,
  });
  const resC = await resendOwnerInvitation(
    defaultResendInput,
    { adminClient: clientC, emailProvider: provider }
  );
  assert.strictEqual(resC.ok, false);
  assert.strictEqual(resC.reason, "missing_configuration");
  assert.strictEqual(rpcCallsC.length, 0);

  // Caso D: requiresPassword omitido, mas servidor comprova com segurança que requires_password: false -> permite reenvio
  const { client: clientD, rpcCalls: rpcCallsD } = createMockDispatchAdminClient({
    activeInvitationRequiresPassword: false,
  });
  const resD = await resendOwnerInvitation(
    defaultResendInput,
    { adminClient: clientD, emailProvider: provider }
  );
  assert.strictEqual(resD.ok, true);
  assert.strictEqual(resD.status, "accepted_by_provider");
  assert.strictEqual(rpcCallsD.length, 3);
  assert.strictEqual(rpcCallsD[0].name, "platform_replace_church_owner_invitation_with_dispatch");

  // Caso E: adaptador customizado explícito injetado -> prossegue mesmo que requires_password seja true
  const { client: clientE, rpcCalls: rpcCallsE } = createMockDispatchAdminClient({
    activeInvitationRequiresPassword: true,
  });
  const customAuthLinkGenerator: AuthLinkGenerator = async ({ invitationToken, origin }) => ({
    inviteUrl: `${origin}/custom-auth-invite?token=${invitationToken}`,
  });
  const resE = await resendOwnerInvitation(
    { ...defaultResendInput, requiresPassword: true },
    {
      adminClient: clientE,
      emailProvider: provider,
      authLinkGenerator: customAuthLinkGenerator,
    }
  );
  assert.strictEqual(resE.ok, true);
  assert.strictEqual(resE.status, "accepted_by_provider");
  assert.strictEqual(rpcCallsE.length, 3);
  assert.strictEqual(rpcCallsE[0].name, "platform_replace_church_owner_invitation_with_dispatch");

  assert.strictEqual(sendCalls.length, 2);
});

test("28. conta existente: gera link canônico com invitation_token e preserva token", async () => {
  const origin = "https://www.meuchamado.org";
  const defaultGenResult = await defaultAuthLinkGenerator({
    email: "pastor@igreja.org",
    requiresPassword: false,
    invitationToken: validTestToken,
    origin,
  });
  assert.ok(defaultGenResult !== null);
  assert.strictEqual(
    defaultGenResult?.inviteUrl,
    `https://www.meuchamado.org/auth/invite?invitation_token=${validTestToken}`
  );

  const defaultGenResultNewAccount = await defaultAuthLinkGenerator({
    email: "novo@igreja.org",
    requiresPassword: true,
    invitationToken: validTestToken,
    origin,
  });
  assert.strictEqual(defaultGenResultNewAccount, null);

  const { client } = createMockDispatchAdminClient({});
  const { provider, sendCalls } = createMockEmailProvider();

  const res = await dispatchInitialOwnerInvitation(
    { ...defaultInitialInput, requiresPassword: false },
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, true);
  assert.strictEqual(sendCalls.length, 1);
  assert.ok(sendCalls[0].inviteUrl.includes(`invitation_token=${validTestToken}`));
});

test("29. resposta 2xx sem ID do provedor ou com ID invalido: nao finaliza accepted_by_provider nem inventa ID, finaliza unknown_outcome", async () => {
  // Caso A: providerMessageId ausente/indefinido
  const attemptIdA = "aaaaaaaa-aaaa-4000-8000-aaaaaaaaaaaa";
  const { client: clientA, rpcCalls: rpcCallsA } = createMockDispatchAdminClient({
    defaultAttemptId: attemptIdA,
  });
  const { provider: providerA, sendCalls: sendCallsA } = createMockEmailProvider({
    providerMessageId: undefined,
  });

  const resA = await dispatchInitialOwnerInvitation(
    defaultInitialInput,
    { adminClient: clientA, emailProvider: providerA }
  );

  assert.strictEqual(resA.ok, false);
  assert.strictEqual(resA.reason, "unknown_outcome");
  assert.strictEqual(resA.attemptId, attemptIdA);
  assert.strictEqual(sendCallsA.length, 1);
  assert.strictEqual(rpcCallsA.length, 3);
  assert.strictEqual(rpcCallsA[2].name, "platform_finalize_owner_invitation_dispatch");
  assert.strictEqual(rpcCallsA[2].params?.input_status, "unknown_outcome");
  assert.strictEqual(rpcCallsA[2].params?.input_provider_message_id, null);
  assert.strictEqual(rpcCallsA[2].params?.input_failure_reason, "unknown_provider_error");

  // Caso B: providerMessageId string vazia ou apenas espaços
  const attemptIdB = "bbbbbbbb-bbbb-4000-8000-bbbbbbbbbbbb";
  const { client: clientB, rpcCalls: rpcCallsB } = createMockDispatchAdminClient({
    defaultAttemptId: attemptIdB,
  });
  const { provider: providerB } = createMockEmailProvider({
    providerMessageId: "   ",
  });

  const resB = await dispatchInitialOwnerInvitation(
    defaultInitialInput,
    { adminClient: clientB, emailProvider: providerB }
  );

  assert.strictEqual(resB.ok, false);
  assert.strictEqual(resB.reason, "unknown_outcome");
  assert.strictEqual(rpcCallsB[2].params?.input_status, "unknown_outcome");
  assert.strictEqual(rpcCallsB[2].params?.input_provider_message_id, null);
  assert.strictEqual(rpcCallsB[2].params?.input_failure_reason, "unknown_provider_error");

  // Caso C: providerMessageId excede limite de tamanho (> 255 caracteres)
  const attemptIdC = "cccccccc-cccc-4000-8000-cccccccccccc";
  const { client: clientC, rpcCalls: rpcCallsC } = createMockDispatchAdminClient({
    defaultAttemptId: attemptIdC,
  });
  const { provider: providerC } = createMockEmailProvider({
    providerMessageId: "x".repeat(256),
  });

  const resC = await dispatchInitialOwnerInvitation(
    defaultInitialInput,
    { adminClient: clientC, emailProvider: providerC }
  );

  assert.strictEqual(resC.ok, false);
  assert.strictEqual(resC.reason, "unknown_outcome");
  assert.strictEqual(rpcCallsC[2].params?.input_status, "unknown_outcome");
  assert.strictEqual(rpcCallsC[2].params?.input_provider_message_id, null);
  assert.strictEqual(rpcCallsC[2].params?.input_failure_reason, "unknown_provider_error");
});

test("30. timeout efetivo do adaptador HTTP padrao com fetch simulado aguardando abort e cobertura de consumo do corpo", async () => {
  const originalFetch = globalThis.fetch;
  const originalClearTimeout = globalThis.clearTimeout;
  const originalKey = process.env.RESEND_API_KEY;
  const originalFrom = process.env.RESEND_FROM_EMAIL;

  process.env.RESEND_API_KEY = "re_test_mock_key";
  process.env.RESEND_FROM_EMAIL = "onboarding@meuchamado.org";

  let clearTimeoutCalls = 0;
  globalThis.clearTimeout = (...args: Parameters<typeof originalClearTimeout>) => {
    clearTimeoutCalls++;
    return originalClearTimeout(...args);
  };

  try {
    // Subteste 1: Aguarda interrupção pelo sinal durante a chamada HTTP
    let receivedSignal1: AbortSignal | null = null;
    globalThis.fetch = async (_input: unknown, init?: RequestInit) => {
      receivedSignal1 = init?.signal ?? null;
      return new Promise<Response>((_resolve, reject) => {
        if (init?.signal) {
          init.signal.addEventListener("abort", () => {
            const err = new Error("The operation was aborted");
            err.name = "AbortError";
            reject(err);
          });
        }
      });
    };

    const timeoutLimitMs = 50;
    const provider1 = await createDefaultEmailProvider({ timeoutMs: timeoutLimitMs });
    const startTime1 = Date.now();
    clearTimeoutCalls = 0;

    const result1 = await provider1.sendEmail({
      attemptId: "timeout-attempt-1",
      toEmail: "timeout@igreja.org",
      inviteeName: "Pastor Timeout",
      churchName: "Igreja Timeout",
      inviteUrl: "https://www.meuchamado.org/auth/invite?token=abc",
    });

    const elapsed1 = Date.now() - startTime1;

    // Comprova que o sinal foi fornecido ao fetch
    assert.ok(receivedSignal1 !== null, "Sinal de aborto deve ser fornecido ao fetch");
    assert.strictEqual((receivedSignal1 as unknown as AbortSignal).aborted, true, "Sinal deve estar abortado ao final");
    // Comprova que o aborto decorreu do limite configurado (~50ms)
    assert.ok(elapsed1 >= 40, `Tempo decorrido (${elapsed1}ms) deve ser compativel com o timeout configurado (${timeoutLimitMs}ms)`);
    // Comprova tipo e motivo compatíveis
    assert.strictEqual(result1.ok, false);
    assert.strictEqual(result1.errorType, "network_timeout");
    assert.strictEqual(result1.failureReason, "network_timeout");
    // Comprova que o temporizador foi cancelado no bloco de limpeza
    assert.ok(clearTimeoutCalls > 0, "clearTimeout deve ser executado no bloco finally");

    // Subteste 2: Integração com dispatchInitialOwnerInvitation comprova unknown_outcome com motivo compatível
    const attemptId = "ttttt-1111-4000-8000-111111111111";
    const { client, rpcCalls } = createMockDispatchAdminClient({ defaultAttemptId: attemptId });
    const dispatchRes = await dispatchInitialOwnerInvitation(
      defaultInitialInput,
      { adminClient: client, emailProvider: provider1 }
    );
    assert.strictEqual(dispatchRes.ok, false);
    assert.strictEqual(dispatchRes.reason, "unknown_outcome");
    assert.strictEqual(rpcCalls.length, 3);
    assert.strictEqual(rpcCalls[2].name, "platform_finalize_owner_invitation_dispatch");
    assert.strictEqual(rpcCalls[2].params?.input_status, "unknown_outcome");
    assert.strictEqual(rpcCalls[2].params?.input_failure_reason, "network_timeout");

    // Subteste 3: Tempo limite cobre o consumo do corpo da resposta (response.json)
    let receivedSignal3: AbortSignal | null = null;
    globalThis.fetch = async (_input: unknown, init?: RequestInit) => {
      receivedSignal3 = init?.signal ?? null;
      return {
        ok: true,
        status: 200,
        headers: new Headers({ "Content-Type": "application/json" }),
        json: () =>
          new Promise((_resolve, reject) => {
            if (init?.signal) {
              init.signal.addEventListener("abort", () => {
                const err = new Error("The operation was aborted");
                err.name = "AbortError";
                reject(err);
              });
            }
          }),
      } as unknown as Response;
    };

    const provider3 = await createDefaultEmailProvider({ timeoutMs: timeoutLimitMs });
    clearTimeoutCalls = 0;
    const startTime3 = Date.now();

    const result3 = await provider3.sendEmail({
      attemptId: "timeout-attempt-body",
      toEmail: "timeout@igreja.org",
      inviteeName: "Pastor Timeout",
      churchName: "Igreja Timeout",
      inviteUrl: "https://www.meuchamado.org/auth/invite?token=abc",
    });

    const elapsed3 = Date.now() - startTime3;
    assert.ok(receivedSignal3 !== null, "Sinal fornecido no subteste de body");
    assert.strictEqual((receivedSignal3 as unknown as AbortSignal).aborted, true);
    assert.ok(elapsed3 >= 40, `Tempo no consumo do corpo (${elapsed3}ms) deve respeitar o timeout`);
    assert.strictEqual(result3.ok, false);
    assert.strictEqual(result3.errorType, "network_timeout");
    assert.strictEqual(result3.failureReason, "network_timeout");
    assert.ok(clearTimeoutCalls > 0, "clearTimeout deve ser executado no bloco finally mesmo com falha no body");
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.clearTimeout = originalClearTimeout;
    if (originalKey) {
      process.env.RESEND_API_KEY = originalKey;
    } else {
      delete process.env.RESEND_API_KEY;
    }
    if (originalFrom) {
      process.env.RESEND_FROM_EMAIL = originalFrom;
    } else {
      delete process.env.RESEND_FROM_EMAIL;
    }
  }
});

test("31. escape de caracteres especiais no HTML do email padrao: sanitiza churchName, inviteeName e inviteUrl", async () => {
  // Teste direto da função escapeHtml
  assert.strictEqual(
    escapeHtml('<script>alert("xss") & \'test\'</script>'),
    "&lt;script&gt;alert(&quot;xss&quot;) &amp; &#39;test&#39;&lt;/script&gt;"
  );

  // Teste no createDefaultEmailProvider
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.RESEND_API_KEY;
  const originalFrom = process.env.RESEND_FROM_EMAIL;

  process.env.RESEND_API_KEY = "re_test_mock_key";
  process.env.RESEND_FROM_EMAIL = "onboarding@meuchamado.org";

  let capturedBody: { subject?: string; html?: string } | null = null;

  try {
    globalThis.fetch = async (_input: unknown, init?: RequestInit) => {
      if (init?.body && typeof init.body === "string") {
        capturedBody = JSON.parse(init.body) as { subject?: string; html?: string };
      }
      return new Response(JSON.stringify({ id: "msg_escape_test_ok" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const provider = await createDefaultEmailProvider();
    const result = await provider.sendEmail({
      attemptId: "escape-attempt-1",
      toEmail: "pastor@igreja.org",
      inviteeName: 'Pastor <João & "Maria">',
      churchName: 'Igreja <Vida> & "Graça" \'Norte\'\r\nInjetada',
      inviteUrl: "https://www.meuchamado.org/auth/invite?token=abc&param=\"x\"&foo='y'",
    });

    assert.strictEqual(result.ok, true);
    assert.strictEqual(result.providerMessageId, "msg_escape_test_ok");
    assert.ok(capturedBody !== null);

    const html = (capturedBody as { html: string }).html;
    const subject = (capturedBody as { subject: string }).subject;

    // Garante que o subject não possui quebras de linha injetadas
    assert.strictEqual(subject.includes("\r"), false);
    assert.strictEqual(subject.includes("\n"), false);

    // Garante que caracteres perigosos no HTML foram escapados
    assert.strictEqual(html.includes("<Vida>"), false);
    assert.strictEqual(html.includes("<João"), false);
    assert.ok(html.includes("&lt;Vida&gt;"));
    assert.ok(html.includes("&lt;João &amp; &quot;Maria&quot;&gt;"));
    assert.ok(html.includes("&quot;Graça&quot;"));
    assert.ok(html.includes("&#39;Norte&#39;"));
    assert.ok(
      html.includes(
        'href="https://www.meuchamado.org/auth/invite?token=abc&amp;param=&quot;x&quot;&amp;foo=&#39;y&#39;"'
      )
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey) {
      process.env.RESEND_API_KEY = originalKey;
    } else {
      delete process.env.RESEND_API_KEY;
    }
    if (originalFrom) {
      process.env.RESEND_FROM_EMAIL = originalFrom;
    } else {
      delete process.env.RESEND_FROM_EMAIL;
    }
  }
});

test("32. resolucao de URL canonica em producao e restricao estrita de previews e credenciais", () => {
  const origNodeEnv = process.env.NODE_ENV;
  const origVercelEnv = process.env.VERCEL_ENV;
  const origVercelUrl = process.env.VERCEL_URL;
  const origSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;

  const env = process.env as Record<string, string | undefined>;

  try {
    // A. Produção: VERCEL_URL não é usado automaticamente; fallback estrito meuchamado.org
    env.NODE_ENV = "production";
    delete process.env.VERCEL_ENV;
    process.env.VERCEL_URL = "meu-chamado-preview.vercel.app";
    delete process.env.NEXT_PUBLIC_SITE_URL;

    assert.strictEqual(resolveCanonicalOrigin(), "https://www.meuchamado.org");
    assert.strictEqual(
      resolveCanonicalOrigin("https://arbitrary.vercel.app"),
      "https://www.meuchamado.org"
    );
    assert.strictEqual(
      resolveCanonicalOrigin("https://user:pass@www.meuchamado.org"),
      "https://www.meuchamado.org"
    );
    assert.strictEqual(
      resolveCanonicalOrigin("http://app.meuchamado.com.br"),
      "https://www.meuchamado.org"
    );
    assert.strictEqual(
      resolveCanonicalOrigin("https://meuchamado.org"),
      "https://www.meuchamado.org"
    );

    // B. Previews autorizados: SOMENTE em modo preview com correspondência exata
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_URL = "pr-123.vercel.app";

    assert.strictEqual(resolveCanonicalOrigin(), "https://pr-123.vercel.app");
    assert.strictEqual(
      resolveCanonicalOrigin("https://pr-123.vercel.app"),
      "https://pr-123.vercel.app"
    );
    // Domínio diferente não autorizado cai no canônico
    assert.strictEqual(
      resolveCanonicalOrigin("https://attacker.vercel.app"),
      "https://www.meuchamado.org"
    );

    // C. Desenvolvimento local
    env.NODE_ENV = "development";
    delete process.env.VERCEL_ENV;

    assert.strictEqual(
      resolveCanonicalOrigin("http://localhost:3000"),
      "http://localhost:3000"
    );
    assert.strictEqual(
      resolveCanonicalOrigin("http://127.0.0.1:3000"),
      "http://127.0.0.1:3000"
    );
    assert.strictEqual(
      resolveCanonicalOrigin("http://[::1]:3000"),
      "http://[::1]:3000"
    );
  } finally {
    env.NODE_ENV = origNodeEnv;
    if (origVercelEnv) {
      process.env.VERCEL_ENV = origVercelEnv;
    } else {
      delete process.env.VERCEL_ENV;
    }
    if (origVercelUrl) {
      process.env.VERCEL_URL = origVercelUrl;
    } else {
      delete process.env.VERCEL_URL;
    }
    if (origSiteUrl) {
      process.env.NEXT_PUBLIC_SITE_URL = origSiteUrl;
    } else {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    }
  }
});

test("33. retorno nao booleano de platform_mark_owner_invitation_dispatch_in_flight bloqueia envio e finaliza interrupted_pre_send", async () => {
  const attemptId = "88888888-4444-4000-8000-888888888888";
  const { client, rpcCalls } = createMockDispatchAdminClient({
    defaultAttemptId: attemptId,
    onRpc(name) {
      if (name === "platform_acquire_initial_owner_invitation_dispatch") {
        return { data: [{ acquired: true, attempt_id: attemptId, rejection_reason: null }], error: null };
      }
      if (name === "platform_mark_owner_invitation_dispatch_in_flight") {
        // Retorno não escalar (formato obsoleto como array de objeto ou número)
        return { data: [{ marked: true }], error: null };
      }
      if (name === "platform_finalize_owner_invitation_dispatch") {
        return { data: [{ finalized: true, was_stale: false, current_status: "interrupted_pre_send" }], error: null };
      }
      return { data: null, error: null };
    },
  });

  const { provider, sendCalls } = createMockEmailProvider();

  const res = await dispatchInitialOwnerInvitation(
    defaultInitialInput,
    { adminClient: client, emailProvider: provider }
  );

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.reason, "pre_send_interrupted");
  assert.strictEqual(res.attemptId, attemptId);

  // Provedor JAMAIS chamado
  assert.strictEqual(sendCalls.length, 0);

  // Finalização para interrupted_pre_send foi invocada
  assert.strictEqual(rpcCalls.length, 3);
  assert.strictEqual(rpcCalls[1].name, "platform_mark_owner_invitation_dispatch_in_flight");
  assert.strictEqual(rpcCalls[2].name, "platform_finalize_owner_invitation_dispatch");
  assert.strictEqual(rpcCalls[2].params?.input_status, "interrupted_pre_send");
});

test("34. adaptador HTTP padrao (createDefaultEmailProvider): resposta 2xx sem ID, ID invalido e JSON malformado", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.RESEND_API_KEY;
  const originalFrom = process.env.RESEND_FROM_EMAIL;

  process.env.RESEND_API_KEY = "re_test_mock_key";
  process.env.RESEND_FROM_EMAIL = "onboarding@meuchamado.org";

  try {
    const provider = await createDefaultEmailProvider();

    // 1. Resposta 2xx sem ID de mensagem ({})
    globalThis.fetch = async () =>
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    const resEmailNoId = await provider.sendEmail({
      attemptId: "attempt-2xx-no-id",
      toEmail: "teste@igreja.org",
      inviteeName: "Pastor Teste",
      churchName: "Igreja Teste",
      inviteUrl: "https://www.meuchamado.org/auth/invite?token=abc",
    });

    assert.strictEqual(resEmailNoId.ok, false);
    assert.strictEqual(resEmailNoId.providerMessageId, undefined);
    assert.strictEqual(resEmailNoId.failureReason, "unknown_provider_error");

    // Integração: dispatch não inventa ID e finaliza com unknown_provider_error sem retry
    const { client: clientNoId, rpcCalls: rpcCallsNoId } = createMockDispatchAdminClient({
      defaultAttemptId: "attempt-no-id",
    });
    const dispatchResNoId = await dispatchInitialOwnerInvitation(
      defaultInitialInput,
      { adminClient: clientNoId, emailProvider: provider }
    );
    assert.strictEqual(dispatchResNoId.ok, false);
    assert.strictEqual(dispatchResNoId.reason, "unknown_outcome");
    assert.strictEqual(dispatchResNoId.providerMessageId, undefined);
    assert.strictEqual(rpcCallsNoId.length, 3);
    assert.strictEqual(rpcCallsNoId[2].params?.input_status, "unknown_outcome");
    assert.strictEqual(rpcCallsNoId[2].params?.input_provider_message_id, null);
    assert.strictEqual(rpcCallsNoId[2].params?.input_failure_reason, "unknown_provider_error");

    // 2. Resposta com ID inválido: apenas espaços
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ id: "   " }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    const resEmailSpaces = await provider.sendEmail({
      attemptId: "attempt-2xx-spaces-id",
      toEmail: "teste@igreja.org",
      inviteeName: "Pastor Teste",
      churchName: "Igreja Teste",
      inviteUrl: "https://www.meuchamado.org/auth/invite?token=abc",
    });
    assert.strictEqual(resEmailSpaces.ok, false);
    assert.strictEqual(resEmailSpaces.providerMessageId, undefined);
    assert.strictEqual(resEmailSpaces.failureReason, "unknown_provider_error");

    const { client: clientSpaces, rpcCalls: rpcCallsSpaces } = createMockDispatchAdminClient({
      defaultAttemptId: "attempt-spaces",
    });
    const dispatchResSpaces = await dispatchInitialOwnerInvitation(
      defaultInitialInput,
      { adminClient: clientSpaces, emailProvider: provider }
    );
    assert.strictEqual(dispatchResSpaces.ok, false);
    assert.strictEqual(dispatchResSpaces.reason, "unknown_outcome");
    assert.strictEqual(dispatchResSpaces.providerMessageId, undefined);
    assert.strictEqual(rpcCallsSpaces[2].params?.input_status, "unknown_outcome");
    assert.strictEqual(rpcCallsSpaces[2].params?.input_provider_message_id, null);
    assert.strictEqual(rpcCallsSpaces[2].params?.input_failure_reason, "unknown_provider_error");

    // 3. Resposta com ID inválido: tamanho excessivo (> 255 caracteres)
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ id: "z".repeat(256) }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    const resEmailLong = await provider.sendEmail({
      attemptId: "attempt-2xx-long-id",
      toEmail: "teste@igreja.org",
      inviteeName: "Pastor Teste",
      churchName: "Igreja Teste",
      inviteUrl: "https://www.meuchamado.org/auth/invite?token=abc",
    });
    assert.strictEqual(resEmailLong.ok, false);
    assert.strictEqual(resEmailLong.providerMessageId, undefined);
    assert.strictEqual(resEmailLong.failureReason, "unknown_provider_error");

    const { client: clientLong, rpcCalls: rpcCallsLong } = createMockDispatchAdminClient({
      defaultAttemptId: "attempt-long",
    });
    const dispatchResLong = await dispatchInitialOwnerInvitation(
      defaultInitialInput,
      { adminClient: clientLong, emailProvider: provider }
    );
    assert.strictEqual(dispatchResLong.ok, false);
    assert.strictEqual(dispatchResLong.reason, "unknown_outcome");
    assert.strictEqual(dispatchResLong.providerMessageId, undefined);
    assert.strictEqual(rpcCallsLong[2].params?.input_status, "unknown_outcome");
    assert.strictEqual(rpcCallsLong[2].params?.input_provider_message_id, null);
    assert.strictEqual(rpcCallsLong[2].params?.input_failure_reason, "unknown_provider_error");

    // 4. Resposta não interpretável como JSON (HTML de proxy/erro em 200)
    globalThis.fetch = async () =>
      new Response("<html><body>Proxy Error</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      });

    const resEmailBadJson = await provider.sendEmail({
      attemptId: "attempt-2xx-bad-json",
      toEmail: "teste@igreja.org",
      inviteeName: "Pastor Teste",
      churchName: "Igreja Teste",
      inviteUrl: "https://www.meuchamado.org/auth/invite?token=abc",
    });
    assert.strictEqual(resEmailBadJson.ok, false);
    assert.strictEqual(resEmailBadJson.providerMessageId, undefined);
    assert.strictEqual(resEmailBadJson.failureReason, "unknown_provider_error");

    const { client: clientBadJson, rpcCalls: rpcCallsBadJson } = createMockDispatchAdminClient({
      defaultAttemptId: "attempt-bad-json",
    });
    const dispatchResBadJson = await dispatchInitialOwnerInvitation(
      defaultInitialInput,
      { adminClient: clientBadJson, emailProvider: provider }
    );
    assert.strictEqual(dispatchResBadJson.ok, false);
    assert.strictEqual(dispatchResBadJson.reason, "unknown_outcome");
    assert.strictEqual(dispatchResBadJson.providerMessageId, undefined);
    assert.strictEqual(rpcCallsBadJson.length, 3);
    assert.strictEqual(rpcCallsBadJson[2].params?.input_status, "unknown_outcome");
    assert.strictEqual(rpcCallsBadJson[2].params?.input_provider_message_id, null);
    assert.strictEqual(rpcCallsBadJson[2].params?.input_failure_reason, "unknown_provider_error");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey) {
      process.env.RESEND_API_KEY = originalKey;
    } else {
      delete process.env.RESEND_API_KEY;
    }
    if (originalFrom) {
      process.env.RESEND_FROM_EMAIL = originalFrom;
    } else {
      delete process.env.RESEND_FROM_EMAIL;
    }
  }
});
