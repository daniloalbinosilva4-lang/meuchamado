import assert from "node:assert/strict";
import test from "node:test";

import {
  onboardChurchWithOwner,
  type OnboardChurchWithOwnerInput,
  type PlatformOperator,
  type PlatformOnboardingAdminClientLike,
} from "../src/lib/platform/owner-onboarding";

const activeOperator: PlatformOperator = {
  id: "00000000-0000-0000-0000-000000000001",
  authUserId: "11111111-1111-1111-1111-111111111111",
  status: "active",
  createdAt: "2026-10-12T18:00:00Z",
  createdBy: null,
};

const defaultInput: OnboardChurchWithOwnerInput = {
  operator: activeOperator,
  idempotencyKey: "test-idempotency-key-12345",
  churchName: "Igreja Central de Testes",
  invitedEmail: "pastor.titular@exemplo.org",
  displayName: "Pastor Titular da Silva",
};

type MockHandler = (
  name: string,
  params?: Record<string, unknown>
) => Promise<{ data?: unknown; error?: unknown }> | { data?: unknown; error?: unknown };

type CreateUserHandler = (attrs: {
  email: string;
  email_confirm?: boolean;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
}) => Promise<{ data?: unknown; error?: unknown }> | { data?: unknown; error?: unknown };

type MockClientError = {
  message?: string;
  code?: string;
  status?: number;
  details?: string;
};

type MockCreateUserData = {
  user: {
    id: string;
    email?: string;
    app_metadata?: Record<string, unknown>;
  } | null;
};

function createMockAdminClient(options: {
  onRpc?: MockHandler;
  onCreateUser?: CreateUserHandler;
  onDeleteUser?: (id: string) => Promise<unknown> | unknown;
}): {
  client: PlatformOnboardingAdminClientLike;
  rpcCalls: Array<{ name: string; params?: Record<string, unknown> }>;
  createUserCalls: Array<Record<string, unknown>>;
  deleteUserCalls: Array<string>;
} {
  const rpcCalls: Array<{ name: string; params?: Record<string, unknown> }> = [];
  const createUserCalls: Array<Record<string, unknown>> = [];
  const deleteUserCalls: Array<string> = [];

  const client: PlatformOnboardingAdminClientLike = {
    async rpc(name, params) {
      rpcCalls.push({ name, params });
      if (options.onRpc) {
        const res = await options.onRpc(name, params);
        return {
          data: res.data ?? null,
          error: (res.error as MockClientError) ?? null,
        };
      }
      return { data: null, error: null };
    },
    auth: {
      admin: {
        async createUser(attrs) {
          createUserCalls.push(attrs);
          if (options.onCreateUser) {
            const res = await options.onCreateUser(attrs);
            return {
              data: (res.data as MockCreateUserData) ?? { user: null },
              error: (res.error as MockClientError) ?? null,
            };
          }
          return {
            data: {
              user: {
                id: "22222222-2222-2222-2222-222222222222",
                email: attrs.email,
                app_metadata: attrs.app_metadata,
              },
            },
            error: null,
          };
        },
        async deleteUser(id: string) {
          deleteUserCalls.push(id);
          if (options.onDeleteUser) {
            return options.onDeleteUser(id);
          }
          return {};
        },
      },
    },
  };

  return { client, rpcCalls, createUserCalls, deleteUserCalls };
}

test("1. guard: operador ausente ou nulo retorna unauthenticated", async () => {
  const { client } = createMockAdminClient({});
  const result = await onboardChurchWithOwner(
    {
      ...defaultInput,
      operator: null as unknown as PlatformOperator,
    },
    { adminClient: client }
  );

  assert.equal(result.ok, false);
  assert.equal(result.reason, "unauthenticated");
});

test("2. guard: operador inativo ou suspenso retorna forbidden", async () => {
  const { client } = createMockAdminClient({});
  const result = await onboardChurchWithOwner(
    {
      ...defaultInput,
      operator: {
        ...activeOperator,
        status: "suspended",
      },
    },
    { adminClient: client }
  );

  assert.equal(result.ok, false);
  assert.equal(result.reason, "forbidden");
});

test("3. validacao: rejeita chave curta, e-mail malformado ou nomes invalidos", async () => {
  const { client } = createMockAdminClient({});

  // Chave curta (< 16)
  const res1 = await onboardChurchWithOwner(
    { ...defaultInput, idempotencyKey: "short-key" },
    { adminClient: client }
  );
  assert.equal(res1.ok, false);
  assert.equal(res1.reason, "invalid_input");

  // Email invalido
  const res2 = await onboardChurchWithOwner(
    { ...defaultInput, invitedEmail: "not-an-email" },
    { adminClient: client }
  );
  assert.equal(res2.ok, false);
  assert.equal(res2.reason, "invalid_input");

  // Nome da igreja curto (< 3)
  const res3 = await onboardChurchWithOwner(
    { ...defaultInput, churchName: "AB" },
    { adminClient: client }
  );
  assert.equal(res3.ok, false);
  assert.equal(res3.reason, "invalid_input");
});

test("4. conta existente: resolved_preexisting nao chama createUser, mantem requires_password=false e gera token bruto", async () => {
  const existingUserId = "33333333-3333-3333-3333-333333333333";
  const intentId = "44444444-4444-4444-4444-444444444444";

  const { client, createUserCalls, deleteUserCalls } = createMockAdminClient({
    onRpc(name, params) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "resolved_preexisting",
              account_origin: "preexisting",
              invited_auth_user_id: existingUserId,
              requires_password: false,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_create_church_with_owner_invitation") {
        assert.equal(params?.input_requires_password, false);
        assert.equal(params?.input_invited_auth_user_id, existingUserId);
        assert.ok(typeof params?.input_token_digest === "string");
        return {
          data: [
            {
              invitation_id: "55555555-5555-5555-5555-555555555555",
              church_id: "66666666-6666-6666-6666-666666666666",
              membership_id: "77777777-7777-7777-7777-777777777777",
              expires_at: "2026-10-15T18:00:00Z",
              requires_password: false,
              idempotent_replay: false,
            },
          ],
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(createUserCalls.length, 0, "createUser NUNCA deve ser chamado para conta preexistente");
  assert.equal(deleteUserCalls.length, 0, "deleteUser NUNCA deve ser chamado");
  assert.equal(res.result.requiresPassword, false);
  assert.equal(res.result.idempotentReplay, false);
  assert.ok(typeof res.result.invitationToken === "string" && res.result.invitationToken.length === 43);
  assert.equal(res.result.invitedAuthUserId, existingUserId);
});

test("5. conta nova: pending_auth_creation cria conta com email_confirm=false, sem senha, marcador em app_metadata, reconcilia e confirma nova criacao com token", async () => {
  const intentId = "44444444-4444-4444-4444-444444444444";
  const newUserId = "88888888-8888-8888-8888-888888888888";

  const { client, createUserCalls, deleteUserCalls } = createMockAdminClient({
    onRpc(name, params) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "pending_auth_creation",
              account_origin: "onboarding_created",
              invited_auth_user_id: null,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_reconcile_owner_onboarding_auth_intent") {
        assert.equal(params?.input_intent_id, intentId);
        assert.equal(params?.input_auth_outcome_uncertain, false);
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "reconciled_onboarding_account",
              account_origin: "onboarding_created",
              invited_auth_user_id: newUserId,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_create_church_with_owner_invitation") {
        assert.equal(params?.input_requires_password, true);
        assert.equal(params?.input_invited_auth_user_id, newUserId);
        return {
          data: [
            {
              invitation_id: "55555555-5555-5555-5555-555555555555",
              church_id: "66666666-6666-6666-6666-666666666666",
              membership_id: "77777777-7777-7777-7777-777777777777",
              expires_at: "2026-10-15T18:00:00Z",
              requires_password: true,
              idempotent_replay: false,
            },
          ],
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
    onCreateUser(attrs) {
      // Verificacao explicita e estrita dos argumentos exigidos em createUser
      assert.equal(attrs.email, defaultInput.invitedEmail, "Email deve ser o normalizado");
      assert.equal(attrs.email_confirm, false, "email_confirm deve ser explicitamente false");
      assert.deepEqual(attrs.app_metadata, {
        platform_onboarding_intent_id: intentId,
      }, "app_metadata deve conter exatamente o platform_onboarding_intent_id");
      assert.equal("password" in attrs, false, "Nao deve fornecer propriedade password na chamada createUser");
      assert.deepEqual(attrs.user_metadata, {
        full_name: defaultInput.displayName,
      });

      return {
        data: {
          user: {
            id: newUserId,
            email: attrs.email,
            app_metadata: attrs.app_metadata,
          },
        },
      };
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(createUserCalls.length, 1);
  assert.equal(deleteUserCalls.length, 0);
  assert.equal(res.result.requiresPassword, true);
  assert.equal(res.result.idempotentReplay, false);
  assert.ok(typeof res.result.invitationToken === "string" && res.result.invitationToken.length === 43);
});

test("6. corrida: duas execucoes da mesma intencao; falha de email duplicado reconcilia conta com marcador e prossegue", async () => {
  const intentId = "44444444-4444-4444-4444-444444444444";
  const concurrentUserId = "99999999-9999-9999-9999-999999999999";

  const { client, deleteUserCalls } = createMockAdminClient({
    onRpc(name) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "pending_auth_creation",
              account_origin: "onboarding_created",
              invited_auth_user_id: null,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_reconcile_owner_onboarding_auth_intent") {
        // Reconciliacao consulta auth.users e encontra o marcador correspondente
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "reconciled_onboarding_account",
              account_origin: "onboarding_created",
              invited_auth_user_id: concurrentUserId,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_create_church_with_owner_invitation") {
        return {
          data: [
            {
              invitation_id: "55555555-5555-5555-5555-555555555555",
              church_id: "66666666-6666-6666-6666-666666666666",
              membership_id: "77777777-7777-7777-7777-777777777777",
              expires_at: "2026-10-15T18:00:00Z",
              requires_password: true,
              idempotent_replay: false,
            },
          ],
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
    onCreateUser(attrs) {
      assert.equal(attrs.email_confirm, false);
      assert.equal("password" in attrs, false);
      return {
        data: { user: null },
        error: {
          message: "User already registered",
          code: "user_already_registered",
          status: 422,
        },
      };
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(deleteUserCalls.length, 0, "deleteUser NUNCA deve ser chamado em corrida");
  assert.equal(res.result.invitedAuthUserId, concurrentUserId);
  assert.equal(res.result.requiresPassword, true);
});

test("7. timeout Auth antes da criacao: createUser falha, reconciliacao uncertain nao encontra usuario e nao exclui", async () => {
  const intentId = "44444444-4444-4444-4444-444444444444";

  const { client, deleteUserCalls } = createMockAdminClient({
    onRpc(name, params) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "pending_auth_creation",
              account_origin: "onboarding_created",
              invited_auth_user_id: null,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_reconcile_owner_onboarding_auth_intent") {
        assert.equal(params?.input_auth_outcome_uncertain, true);
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "auth_outcome_uncertain",
              account_origin: "onboarding_created",
              invited_auth_user_id: null,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
    onCreateUser(attrs) {
      assert.equal(attrs.email_confirm, false);
      assert.equal("password" in attrs, false);
      throw new Error("ETIMEDOUT: Connection to Auth timed out");
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, false);
  assert.equal(res.reason, "auth_outcome_uncertain");
  assert.equal(deleteUserCalls.length, 0, "deleteUser NUNCA deve ser chamado em timeout");
});

test("8. timeout Auth depois da criacao: createUser sofre timeout, mas reconciliacao encontra usuario com marcador e conclui", async () => {
  const intentId = "44444444-4444-4444-4444-444444444444";
  const createdUserId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

  const { client, deleteUserCalls } = createMockAdminClient({
    onRpc(name, params) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "pending_auth_creation",
              account_origin: "onboarding_created",
              invited_auth_user_id: null,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_reconcile_owner_onboarding_auth_intent") {
        assert.equal(params?.input_auth_outcome_uncertain, true);
        // Supabase gravou a conta com o marcador antes da conexao cair
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "reconciled_onboarding_account",
              account_origin: "onboarding_created",
              invited_auth_user_id: createdUserId,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_create_church_with_owner_invitation") {
        return {
          data: [
            {
              invitation_id: "55555555-5555-5555-5555-555555555555",
              church_id: "66666666-6666-6666-6666-666666666666",
              membership_id: "77777777-7777-7777-7777-777777777777",
              expires_at: "2026-10-15T18:00:00Z",
              requires_password: true,
              idempotent_replay: false,
            },
          ],
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
    onCreateUser(attrs) {
      assert.equal(attrs.email_confirm, false);
      assert.equal("password" in attrs, false);
      throw new Error("HTTP 504 Gateway Timeout");
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(deleteUserCalls.length, 0);
  assert.equal(res.result.invitedAuthUserId, createdUserId);
  assert.equal(res.result.requiresPassword, true);
});

test("9. conta concorrente sem marcador: erro no createUser seguido de reconciliacao sem marcador resulta em conflito sem exclusao", async () => {
  const intentId = "44444444-4444-4444-4444-444444444444";

  const { client, deleteUserCalls } = createMockAdminClient({
    onRpc(name) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "pending_auth_creation",
              account_origin: "onboarding_created",
              invited_auth_user_id: null,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_reconcile_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "conflict_unverified_auth_user",
              account_origin: null,
              invited_auth_user_id: null,
              requires_password: null,
              conflict_reason: "concurrent_unmarked_account",
              idempotent_replay: false,
            },
          ],
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
    onCreateUser(attrs) {
      assert.equal(attrs.email_confirm, false);
      assert.equal("password" in attrs, false);
      return {
        data: { user: null },
        error: { message: "User already registered", status: 422 },
      };
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, false);
  assert.equal(res.reason, "conflict_unverified_auth_user");
  assert.equal(res.conflictReason, "concurrent_unmarked_account");
  assert.equal(deleteUserCalls.length, 0, "NUNCA deve excluir conta de terceiros");
});

test("10. RPC rejeitada apos criacao Auth: erro na RPC de criacao falha com erro sanitizado e NUNCA chama deleteUser", async () => {
  const intentId = "44444444-4444-4444-4444-444444444444";
  const newUserId = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

  const { client, deleteUserCalls } = createMockAdminClient({
    onRpc(name) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "pending_auth_creation",
              account_origin: "onboarding_created",
              invited_auth_user_id: null,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_reconcile_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "reconciled_onboarding_account",
              account_origin: "onboarding_created",
              invited_auth_user_id: newUserId,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_create_church_with_owner_invitation") {
        return {
          data: null,
          error: {
            message: "invalid platform church invitation",
            code: "P0001",
          },
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
    onCreateUser(attrs) {
      assert.equal(attrs.email_confirm, false);
      assert.equal("password" in attrs, false);
      return {
        data: {
          user: {
            id: newUserId,
            email: attrs.email,
            app_metadata: attrs.app_metadata,
          },
        },
      };
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, false);
  assert.equal(res.reason, "database_error");
  assert.equal(deleteUserCalls.length, 0, "Conta permanece com marcador para reconciliacao futura; NUNCA deleteUser");
});

test("11. timeout RPC apos commit: RPC sofre timeout mas recupera IDs via replay, retornando idempotentReplay=true e token=null", async () => {
  const intentId = "44444444-4444-4444-4444-444444444444";
  const resolvedUserId = "cccccccc-cccc-cccc-cccc-cccccccccccc";
  let createChurchAttempts = 0;

  const { client, deleteUserCalls } = createMockAdminClient({
    onRpc(name, params) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "resolved_preexisting",
              account_origin: "preexisting",
              invited_auth_user_id: resolvedUserId,
              requires_password: false,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_create_church_with_owner_invitation") {
        createChurchAttempts += 1;
        if (createChurchAttempts === 1) {
          // Primeira tentativa: timeout de conexao (o commit ocorreu no banco)
          throw new Error("FetchError: network timeout");
        }
        // Segunda tentativa (recuperacao): chamada de replay recupera os dados commitados
        assert.equal(params?.input_token_digest, null);
        assert.equal(params?.input_expires_at, null);
        return {
          data: [
            {
              invitation_id: "55555555-5555-5555-5555-555555555555",
              church_id: "66666666-6666-6666-6666-666666666666",
              membership_id: "77777777-7777-7777-7777-777777777777",
              expires_at: "2026-10-15T18:00:00Z",
              requires_password: false,
              idempotent_replay: true,
            },
          ],
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(deleteUserCalls.length, 0);
  assert.equal(res.result.idempotentReplay, true);
  assert.equal(res.result.invitationToken, null, "Token bruto NUNCA deve ser recuperado em resposta perdida");
  assert.equal(res.result.churchId, "66666666-6666-6666-6666-666666666666");
});

test("12. retomada completed: begin retorna completed; recupera IDs via replay sem chamar Auth e sem token bruto", async () => {
  const completedUserId = "dddddddd-dddd-dddd-dddd-dddddddddddd";
  const intentId = "44444444-4444-4444-4444-444444444444";

  const { client, createUserCalls, deleteUserCalls } = createMockAdminClient({
    onRpc(name, params) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "completed",
              account_origin: "onboarding_created",
              invited_auth_user_id: completedUserId,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: true,
            },
          ],
        };
      }
      if (name === "platform_create_church_with_owner_invitation") {
        assert.equal(params?.input_token_digest, null);
        assert.equal(params?.input_expires_at, null);
        assert.equal(params?.input_requires_password, true);
        return {
          data: [
            {
              invitation_id: "55555555-5555-5555-5555-555555555555",
              church_id: "66666666-6666-6666-6666-666666666666",
              membership_id: "77777777-7777-7777-7777-777777777777",
              expires_at: "2026-10-15T18:00:00Z",
              requires_password: true,
              idempotent_replay: true,
            },
          ],
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(createUserCalls.length, 0, "Nao deve chamar Auth no replay completed");
  assert.equal(deleteUserCalls.length, 0);
  assert.equal(res.result.idempotentReplay, true);
  assert.equal(res.result.invitationToken, null, "Token bruto NUNCA deve ser retornado em replay");
  assert.equal(res.result.requiresPassword, true);
});

test("13. payload divergente: begin retorna erro de mismatch e servico retorna idempotency_conflict", async () => {
  const { client } = createMockAdminClient({
    onRpc(name) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: null,
          error: {
            message: "idempotency key payload mismatch",
            code: "P0001",
          },
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, false);
  assert.equal(res.reason, "idempotency_conflict");
});

test("14. conflito de intencao concorrente: begin retorna conflict_concurrent_intent", async () => {
  const { client } = createMockAdminClient({
    onRpc(name) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: "44444444-4444-4444-4444-444444444444",
              intent_status: "conflict_concurrent_intent",
              account_origin: null,
              invited_auth_user_id: null,
              requires_password: null,
              conflict_reason: "active_intent_for_email",
              idempotent_replay: false,
            },
          ],
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, false);
  assert.equal(res.reason, "conflict_concurrent_intent");
  assert.equal(res.conflictReason, "active_intent_for_email");
});

test("15. sanitizacao rigorosa: logs de erro nunca expõem email, nome, token ou credenciais", async () => {
  const capturedLogs: Array<{ msg: string; meta?: unknown }> = [];
  const originalError = console.error;
  console.error = (msg: string, meta?: unknown) => {
    capturedLogs.push({ msg, meta });
  };

  try {
    const { client } = createMockAdminClient({
      onRpc(name) {
        if (name === "platform_begin_owner_onboarding_auth_intent") {
          return {
            data: null,
            error: {
              message: "invalid platform onboarding auth intent: sensitive details in db error",
              code: "P0001",
            },
          };
        }
        throw new Error(`Unexpected RPC ${name}`);
      },
    });

    const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });
    assert.equal(res.ok, false);

    assert.ok(capturedLogs.length > 0, "Deve emitir log de diagnostico sanitizado");
    for (const log of capturedLogs) {
      const fullLogString = JSON.stringify(log);
      assert.ok(!fullLogString.includes(defaultInput.invitedEmail), "Log nao deve conter email");
      assert.ok(!fullLogString.includes(defaultInput.displayName), "Log nao deve conter nome");
      assert.ok(!fullLogString.includes(defaultInput.churchName), "Log nao deve conter nome da igreja");
      assert.ok(!fullLogString.includes("sensitive details"), "Log nao deve conter mensagem bruta do banco");
    }
  } finally {
    console.error = originalError;
  }
});

// ============================================================================
// NOVOS TESTES (Ajustes de Robustez e Resiliência)
// ============================================================================

test("16. novo: payload com campo não string retorna invalid_input sem lançar exceção", async () => {
  const { client } = createMockAdminClient({});

  // number no churchName
  const res1 = await onboardChurchWithOwner(
    { ...defaultInput, churchName: 12345 as unknown as string },
    { adminClient: client }
  );
  assert.equal(res1.ok, false);
  assert.equal(res1.reason, "invalid_input");

  // boolean no idempotencyKey
  const res2 = await onboardChurchWithOwner(
    { ...defaultInput, idempotencyKey: true as unknown as string },
    { adminClient: client }
  );
  assert.equal(res2.ok, false);
  assert.equal(res2.reason, "invalid_input");

  // object no invitedEmail
  const res3 = await onboardChurchWithOwner(
    { ...defaultInput, invitedEmail: {} as unknown as string },
    { adminClient: client }
  );
  assert.equal(res3.ok, false);
  assert.equal(res3.reason, "invalid_input");

  // null no displayName
  const res4 = await onboardChurchWithOwner(
    { ...defaultInput, displayName: null as unknown as string },
    { adminClient: client }
  );
  assert.equal(res4.ok, false);
  assert.equal(res4.reason, "invalid_input");
});

test("17. novo: estado begin desconhecido interrompe sem chamar createUser", async () => {
  const { client, createUserCalls } = createMockAdminClient({
    onRpc(name) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: "44444444-4444-4444-4444-444444444444",
              intent_status: "unknown_future_status_xyz",
              account_origin: null,
              invited_auth_user_id: null,
              requires_password: null,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, false);
  assert.equal(res.reason, "database_error");
  assert.equal(createUserCalls.length, 0, "NUNCA deve chamar createUser para estado desconhecido");
});

test("18. novo: reconciliação preventiva vazia ou com estado inesperado interrompe sem chamar createUser", async () => {
  // Caso A: Reconciliacao retorna array vazio
  const { client: clientA, createUserCalls: callsA } = createMockAdminClient({
    onRpc(name) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: "44444444-4444-4444-4444-444444444444",
              intent_status: "auth_outcome_uncertain",
              account_origin: "onboarding_created",
              invited_auth_user_id: null,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_reconcile_owner_onboarding_auth_intent") {
        return { data: [] }; // Resposta vazia
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
  });

  const resA = await onboardChurchWithOwner(defaultInput, { adminClient: clientA });
  assert.equal(resA.ok, false);
  assert.equal(resA.reason, "database_error");
  assert.equal(callsA.length, 0, "Nao deve chamar createUser se reconciliacao preventiva for vazia");

  // Caso B: Reconciliacao retorna estado inesperado
  const { client: clientB, createUserCalls: callsB } = createMockAdminClient({
    onRpc(name) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: "44444444-4444-4444-4444-444444444444",
              intent_status: "auth_outcome_uncertain",
              account_origin: "onboarding_created",
              invited_auth_user_id: null,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_reconcile_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: "44444444-4444-4444-4444-444444444444",
              intent_status: "unexpected_state_from_db",
              account_origin: null,
              invited_auth_user_id: null,
              requires_password: null,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
  });

  const resB = await onboardChurchWithOwner(defaultInput, { adminClient: clientB });
  assert.equal(resB.ok, false);
  assert.equal(resB.reason, "database_error");
  assert.equal(callsB.length, 0, "Nao deve chamar createUser se reconciliacao preventiva retornar estado inesperado");
});

test("19. novo: retomada uncertain com conta já reconciliada prossegue sem chamar createUser", async () => {
  const intentId = "44444444-4444-4444-4444-444444444444";
  const reconciledUserId = "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee";

  const { client, createUserCalls } = createMockAdminClient({
    onRpc(name) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "auth_outcome_uncertain",
              account_origin: "onboarding_created",
              invited_auth_user_id: null,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_reconcile_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "reconciled_onboarding_account",
              account_origin: "onboarding_created",
              invited_auth_user_id: reconciledUserId,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_create_church_with_owner_invitation") {
        return {
          data: [
            {
              invitation_id: "55555555-5555-5555-5555-555555555555",
              church_id: "66666666-6666-6666-6666-666666666666",
              membership_id: "77777777-7777-7777-7777-777777777777",
              expires_at: "2026-10-15T18:00:00Z",
              requires_password: true,
              idempotent_replay: false,
            },
          ],
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(createUserCalls.length, 0, "Nao deve chamar createUser se a reconciliacao preventiva ja confirmou a conta");
  assert.equal(res.result.invitedAuthUserId, reconciledUserId);
  assert.equal(res.result.requiresPassword, true);
});

test("20. novo: erro de transporte retornado pelo SDK em { error } recupera commit via replay", async () => {
  const intentId = "44444444-4444-4444-4444-444444444444";
  const userId = "ffffffff-ffff-ffff-ffff-ffffffffffff";
  let rpcCallsCount = 0;

  const { client } = createMockAdminClient({
    onRpc(name) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "resolved_preexisting",
              account_origin: "preexisting",
              invited_auth_user_id: userId,
              requires_password: false,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_create_church_with_owner_invitation") {
        rpcCallsCount += 1;
        if (rpcCallsCount === 1) {
          // SDK PostgREST retornou erro de rede capturado em { error } (sem status e com code vazio)
          return {
            data: null,
            error: {
              message: "FetchError: network connection reset by peer",
              code: "",
              details: "FetchError: connection reset",
            },
          };
        }
        // Segunda chamada (replay) recupera o onboarding commitado
        return {
          data: [
            {
              invitation_id: "55555555-5555-5555-5555-555555555555",
              church_id: "66666666-6666-6666-6666-666666666666",
              membership_id: "77777777-7777-7777-7777-777777777777",
              expires_at: "2026-10-15T18:00:00Z",
              requires_password: false,
              idempotent_replay: true,
            },
          ],
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.result.idempotentReplay, true);
  assert.equal(res.result.invitationToken, null);
  assert.equal(res.result.churchId, "66666666-6666-6666-6666-666666666666");
});

test("21. novo: resposta de sucesso incompleta na criacao de igreja retorna database_error", async () => {
  const intentId = "44444444-4444-4444-4444-444444444444";
  const userId = "ffffffff-ffff-ffff-ffff-ffffffffffff";

  const { client } = createMockAdminClient({
    onRpc(name) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "resolved_preexisting",
              account_origin: "preexisting",
              invited_auth_user_id: userId,
              requires_password: false,
              conflict_reason: null,
              idempotent_replay: false,
            },
          ],
        };
      }
      if (name === "platform_create_church_with_owner_invitation") {
        // Retorna linha sem expires_at e com church_id vazio
        return {
          data: [
            {
              invitation_id: "55555555-5555-5555-5555-555555555555",
              church_id: "",
              membership_id: "77777777-7777-7777-7777-777777777777",
              expires_at: "data_invalida",
              requires_password: false,
              idempotent_replay: false,
            },
          ],
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, false);
  assert.equal(res.reason, "database_error");
});

test("22. novo: código de erro contendo dado sensível não registrado é sanitizado para unknown_error / auth_failure", async () => {
  const capturedLogs: Array<{ msg: string; meta?: unknown }> = [];
  const originalError = console.error;
  console.error = (msg: string, meta?: unknown) => {
    capturedLogs.push({ msg, meta });
  };

  try {
    let reconcileFailureCodePassed: string | null = null;
    const { client } = createMockAdminClient({
      onRpc(name, params) {
        if (name === "platform_begin_owner_onboarding_auth_intent") {
          return {
            data: [
              {
                intent_id: "44444444-4444-4444-4444-444444444444",
                intent_status: "pending_auth_creation",
                account_origin: "onboarding_created",
                invited_auth_user_id: null,
                requires_password: true,
                conflict_reason: null,
                idempotent_replay: false,
              },
            ],
          };
        }
        if (name === "platform_reconcile_owner_onboarding_auth_intent") {
          reconcileFailureCodePassed = (params?.input_failure_code as string) ?? null;
          return {
            data: [
              {
                intent_id: "44444444-4444-4444-4444-444444444444",
                intent_status: "pending_auth_creation",
                account_origin: "onboarding_created",
                invited_auth_user_id: null,
                requires_password: true,
                conflict_reason: null,
                idempotent_replay: false,
              },
            ],
          };
        }
        throw new Error(`Unexpected RPC ${name}`);
      },
      onCreateUser() {
        return {
          data: { user: null },
          error: {
            message: "Some error",
            code: "secret_pii_token_email_leak_12345", // Código contendo informação não autorizada
          },
        };
      },
    });

    const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });
    assert.equal(res.ok, false);

    // O failure_code passado ao banco deve ter sido sanitizado para auth_failure
    assert.equal(reconcileFailureCodePassed, "auth_failure");

    // Os logs não devem conter a string sensível
    for (const log of capturedLogs) {
      const fullLogString = JSON.stringify(log);
      assert.ok(!fullLogString.includes("secret_pii_token_email_leak_12345"));
    }
  } finally {
    console.error = originalError;
  }
});

test("23. novo: RPC de criação retornando P0001 com mensagem contendo 'connection timeout' resulta em database_error sem replay", async () => {
  const intentId = "44444444-4444-4444-4444-444444444444";
  const userId = "12121212-1212-1212-1212-121212121212";
  let createChurchCalls = 0;

  const capturedLogs: Array<{ msg: string; meta?: unknown }> = [];
  const originalError = console.error;
  console.error = (msg: string, meta?: unknown) => {
    capturedLogs.push({ msg, meta });
  };

  try {
    const { client } = createMockAdminClient({
      onRpc(name) {
        if (name === "platform_begin_owner_onboarding_auth_intent") {
          return {
            data: [
              {
                intent_id: intentId,
                intent_status: "resolved_preexisting",
                account_origin: "preexisting",
                invited_auth_user_id: userId,
                requires_password: false,
                conflict_reason: null,
                idempotent_replay: false,
              },
            ],
          };
        }
        if (name === "platform_create_church_with_owner_invitation") {
          createChurchCalls += 1;
          return {
            data: null,
            error: {
              code: "P0001",
              message: "invalid platform church invitation: simulated connection timeout in validation",
              status: 400,
            },
          };
        }
        throw new Error(`Unexpected RPC ${name}`);
      },
    });

    const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

    assert.equal(res.ok, false);
    assert.equal(res.reason, "database_error");
    assert.equal(
      createChurchCalls,
      1,
      "RPC de criação deve ser chamada apenas uma vez (sem chamada de recuperação/replay)"
    );
    assert.ok(
      !res.message.toLowerCase().includes("connection timeout"),
      "Mensagem de retorno não deve conter 'connection timeout'"
    );

    for (const log of capturedLogs) {
      const fullLogString = JSON.stringify(log).toLowerCase();
      assert.ok(
        !fullLogString.includes("connection timeout"),
        "Logs de diagnóstico nunca devem expor a mensagem bruta do erro"
      );
    }
  } finally {
    console.error = originalError;
  }
});

test("24. novo: recoverCompletedReplay com idempotent_replay === false é rejeitado como resposta inconsistente", async () => {
  const completedUserId = "34343434-3434-3434-3434-343434343434";
  const intentId = "44444444-4444-4444-4444-444444444444";

  const { client } = createMockAdminClient({
    onRpc(name) {
      if (name === "platform_begin_owner_onboarding_auth_intent") {
        return {
          data: [
            {
              intent_id: intentId,
              intent_status: "completed",
              account_origin: "onboarding_created",
              invited_auth_user_id: completedUserId,
              requires_password: true,
              conflict_reason: null,
              idempotent_replay: true,
            },
          ],
        };
      }
      if (name === "platform_create_church_with_owner_invitation") {
        return {
          data: [
            {
              invitation_id: "55555555-5555-5555-5555-555555555555",
              church_id: "66666666-6666-6666-6666-666666666666",
              membership_id: "77777777-7777-7777-7777-777777777777",
              expires_at: "2026-10-15T18:00:00Z",
              requires_password: true,
              idempotent_replay: false, // Inconsistência: caminho de recuperação concluída deve ser replay
            },
          ],
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
  });

  const res = await onboardChurchWithOwner(defaultInput, { adminClient: client });

  assert.equal(res.ok, false);
  assert.equal(res.reason, "database_error");
  assert.equal(res.message, "Resposta inconsistente ao recuperar onboarding concluído.");
});
