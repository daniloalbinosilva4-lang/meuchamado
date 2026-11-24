import assert from "node:assert/strict";
import test from "node:test";
import {
  handleRegisterChurch as POST,
  isAutoConfirmAllowed,
} from "../src/app/api/auth/register-church/route";

function createMockRequest(
  options: {
    origin?: string;
    host?: string;
    body?: unknown;
    rawBody?: string;
    contentLength?: number;
  } = {},
): Request {
  const origin = options.origin ?? "https://www.meuchamado.org";
  const host = options.host ?? "www.meuchamado.org";

  const headers: Record<string, string> = {
    host,
    "x-forwarded-host": host,
    origin,
    "content-type": "application/json",
  };

  if (options.contentLength !== undefined) {
    headers["content-length"] = String(options.contentLength);
  }

  const bodyStr =
    options.rawBody !== undefined
      ? options.rawBody
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : JSON.stringify({
            churchName: "Igreja Graça e Paz",
            userName: "Pastor João Silva",
            email: "joao.silva@example.com",
            password: "SecurePassword123!",
          });

  return new Request("https://www.meuchamado.org/api/auth/register-church", {
    method: "POST",
    headers,
    body: bodyStr,
  });
}

function createMockClients(options: {
  signUpUser?: { id: string; identities?: unknown[] } | null;
  signUpError?: { message: string; status?: number } | null;
  churchInsertError?: boolean;
  membershipInsertError?: boolean;
  profileInsertError?: boolean;
} = {}) {
  const deletedUserIds: string[] = [];
  const deletedChurchIds: string[] = [];
  const deletedProfileIds: string[] = [];
  const insertedChurches: unknown[] = [];
  const insertedMemberships: unknown[] = [];
  const insertedProfiles: unknown[] = [];
  const confirmedUserIds: string[] = [];

  const signUpUser =
    options.signUpUser !== undefined
      ? options.signUpUser
      : { id: "user-new-uuid", identities: [{ id: "identity-1" }] };

  const serverClient = {
    auth: {
      async signUp(_params: {
        email: string;
        password: string;
        options: { data: { full_name: string } };
      }) {
        void _params;
        if (options.signUpError) {
          return { data: { user: null }, error: options.signUpError };
        }
        return {
          data: {
            user: signUpUser,
          },
          error: null,
        };
      },
    },
  };

  const adminClient = {
    from(table: string) {
      return {
        insert(payload: Record<string, unknown>) {
          if (table === "churches") {
            if (options.churchInsertError) {
              return {
                select() {
                  return {
                    single: async () => ({
                      data: null,
                      error: { message: "DB Error inserting church" },
                    }),
                  };
                },
              };
            }
            insertedChurches.push(payload);
            return {
              select() {
                return {
                  single: async () => ({
                    data: { id: "church-new-uuid" },
                    error: null,
                  }),
                };
              },
            };
          }

          if (table === "church_memberships") {
            if (options.membershipInsertError) {
              return Promise.resolve({
                error: { message: "DB Error inserting membership" },
              });
            }
            insertedMemberships.push(payload);
            return Promise.resolve({ error: null });
          }

          if (table === "user_profiles") {
            if (options.profileInsertError) {
              return Promise.resolve({
                error: { message: "DB Error inserting user profile" },
              });
            }
            insertedProfiles.push(payload);
            return Promise.resolve({ error: null });
          }

          return Promise.resolve({ error: null });
        },
        upsert(payload: Record<string, unknown>) {
          if (table === "user_profiles") {
            if (options.profileInsertError) {
              return Promise.resolve({
                error: { message: "DB Error upserting user profile" },
              });
            }
            insertedProfiles.push(payload);
            return Promise.resolve({ error: null });
          }
          return Promise.resolve({ error: null });
        },
        delete() {
          return {
            eq(col: string, val: string) {
              if (table === "churches") {
                deletedChurchIds.push(val);
              }
              if (table === "user_profiles") {
                deletedProfileIds.push(val);
              }
              return Promise.resolve({ error: null });
            },
          };
        },
      };
    },
    auth: {
      admin: {
        async deleteUser(userId: string) {
          deletedUserIds.push(userId);
          return { data: {}, error: null };
        },
        async updateUserById(userId: string, attributes: { email_confirm?: boolean }) {
          if (attributes.email_confirm) {
            confirmedUserIds.push(userId);
          }
          return { data: {}, error: null };
        },
      },
    },
  };

  return {
    serverClient,
    adminClient,
    deletedUserIds,
    deletedChurchIds,
    deletedProfileIds,
    insertedChurches,
    insertedMemberships,
    insertedProfiles,
    confirmedUserIds,
  };
}

test("1. Rejeita requisição com origem divergente (403 forbidden)", async () => {
  const req = createMockRequest({
    origin: "https://unauthorized-origin.com",
    host: "www.meuchamado.org",
  });

  const res = await POST(req);
  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.error, "Origem não permitida.");
});

test("2. Rejeita payload maior que 20_000 bytes (413 payload too large)", async () => {
  const req = createMockRequest({
    contentLength: 25_000,
  });

  const res = await POST(req);
  assert.equal(res.status, 413);
  const data = await res.json();
  assert.equal(data.error, "Solicitação muito grande.");
});

test("3. Rejeita corpo malformado e dados incompletos ou inválidos (400 bad request)", async () => {
  // JSON malformado
  const resBadJson = await POST(createMockRequest({ rawBody: "not-json" }));
  assert.equal(resBadJson.status, 400);
  assert.equal((await resBadJson.json()).error, "Corpo da requisição inválido.");

  // Dados incompletos
  const resMissing = await POST(
    createMockRequest({
      body: {
        churchName: "Igreja Viva",
        userName: "Pastor",
        // email ausente
        password: "password123",
      },
    }),
  );
  assert.equal(resMissing.status, 400);
  assert.equal((await resMissing.json()).error, "Dados incompletos fornecidos.");

  // Nome da igreja muito curto (< 2 caracteres)
  const resShortChurch = await POST(
    createMockRequest({
      body: {
        churchName: "A",
        userName: "Pastor Teste",
        email: "teste@example.com",
        password: "password123",
      },
    }),
  );
  assert.equal(resShortChurch.status, 400);
  assert.equal(
    (await resShortChurch.json()).error,
    "O nome da igreja deve ter entre 2 e 180 caracteres.",
  );

  // E-mail inválido
  const resBadEmail = await POST(
    createMockRequest({
      body: {
        churchName: "Igreja Central",
        userName: "Pastor Teste",
        email: "not-an-email",
        password: "password123",
      },
    }),
  );
  assert.equal(resBadEmail.status, 400);
  assert.equal((await resBadEmail.json()).error, "E-mail inválido.");

  // Senha muito curta (< 6 caracteres)
  const resShortPassword = await POST(
    createMockRequest({
      body: {
        churchName: "Igreja Central",
        userName: "Pastor Teste",
        email: "pastor@example.com",
        password: "123",
      },
    }),
  );
  assert.equal(resShortPassword.status, 400);
  assert.equal((await resShortPassword.json()).error, "A senha deve ter pelo menos 6 caracteres.");
});

test("4. Trata erro de usuário já cadastrado no Auth (400 bad request)", async () => {
  const req = createMockRequest();
  const mocks = createMockClients({
    signUpError: { message: "User already registered" },
  });

  const res = await POST(req, {
    serverSupabaseClient: mocks.serverClient,
    adminSupabaseClient: mocks.adminClient,
  });

  assert.equal(res.status, 400);
  const data = await res.json();
  assert.equal(
    data.error,
    "Este e-mail já está cadastrado. Entre ou utilize a recuperação de senha.",
  );
});

test("5. Trata erro 422 de requisitos de senha do Auth (400 bad request)", async () => {
  const req = createMockRequest();
  const mocks = createMockClients({
    signUpError: { message: "Password is too weak", status: 422 },
  });

  const res = await POST(req, {
    serverSupabaseClient: mocks.serverClient,
    adminSupabaseClient: mocks.adminClient,
  });

  assert.equal(res.status, 400);
  const data = await res.json();
  assert.equal(
    data.error,
    "Os dados informados não atendem aos requisitos de cadastro. Verifique o e-mail e a senha e tente novamente.",
  );
});

test("6. Bloqueia resposta anti-enumeração do Supabase (identities vazio) (400 bad request)", async () => {
  const req = createMockRequest();
  const mocks = createMockClients({
    signUpUser: { id: "fake-user-uuid", identities: [] },
  });

  const res = await POST(req, {
    serverSupabaseClient: mocks.serverClient,
    adminSupabaseClient: mocks.adminClient,
  });

  assert.equal(res.status, 400);
  const data = await res.json();
  assert.equal(
    data.error,
    "Este e-mail já está cadastrado. Entre ou utilize a recuperação de senha.",
  );
  // Não cria igreja nem membership
  assert.equal(mocks.insertedChurches.length, 0);
  assert.equal(mocks.insertedMemberships.length, 0);
});

test("7. Criação bem-sucedida de igreja e vínculo de owner (201 Created)", async () => {
  const req = createMockRequest();
  const mocks = createMockClients();

  const res = await POST(req, {
    serverSupabaseClient: mocks.serverClient,
    adminSupabaseClient: mocks.adminClient,
  });

  assert.equal(res.status, 201);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const data = await res.json();
  assert.equal(data.success, true);

  // Confirmação da criação da igreja
  assert.equal(mocks.insertedChurches.length, 1);
  assert.deepEqual(mocks.insertedChurches[0], {
    name: "Igreja Graça e Paz",
    status: "active",
  });

  // Confirmação do vínculo owner
  assert.equal(mocks.insertedMemberships.length, 1);
  const membership = mocks.insertedMemberships[0] as {
    church_id: string;
    auth_user_id: string;
    role: string;
    status: string;
    is_primary: boolean;
    accepted_at: string;
  };
  assert.equal(membership.church_id, "church-new-uuid");
  assert.equal(membership.auth_user_id, "user-new-uuid");
  assert.equal(membership.role, "owner");
  assert.equal(membership.status, "active");
  // Confirmação do perfil de usuário ativo
  assert.equal(mocks.insertedProfiles.length, 1);
  const profile = mocks.insertedProfiles[0] as {
    auth_user_id: string;
    display_name: string;
    status: string;
  };
  assert.equal(profile.auth_user_id, "user-new-uuid");
  assert.equal(profile.display_name, "Pastor João Silva");
  assert.equal(profile.status, "active");
});

test("8. Rollback compensatório ao falhar na criação da igreja (500 internal error)", async () => {
  const req = createMockRequest();
  const mocks = createMockClients({ churchInsertError: true });

  const res = await POST(req, {
    serverSupabaseClient: mocks.serverClient,
    adminSupabaseClient: mocks.adminClient,
  });

  assert.equal(res.status, 500);
  const data = await res.json();
  assert.equal(data.error, "Não foi possível concluir o cadastro. Tente novamente.");

  // O usuário recém-criado deve ser excluído pelo rollback
  assert.deepEqual(mocks.deletedUserIds, ["user-new-uuid"]);
});

test("9. Rollback compensatório ao falhar no vínculo de membership (500 internal error)", async () => {
  const req = createMockRequest();
  const mocks = createMockClients({ membershipInsertError: true });

  const res = await POST(req, {
    serverSupabaseClient: mocks.serverClient,
    adminSupabaseClient: mocks.adminClient,
  });

  assert.equal(res.status, 500);
  const data = await res.json();
  assert.equal(data.error, "Não foi possível concluir o cadastro. Tente novamente.");

  // O usuário e a igreja órfã devem ser excluídos pelo rollback
  assert.deepEqual(mocks.deletedUserIds, ["user-new-uuid"]);
  assert.deepEqual(mocks.deletedChurchIds, ["church-new-uuid"]);
});

test("10. Rollback compensatório ao falhar no perfil de usuário (500 internal error)", async () => {
  const req = createMockRequest();
  const mocks = createMockClients({ profileInsertError: true });

  const res = await POST(req, {
    serverSupabaseClient: mocks.serverClient,
    adminSupabaseClient: mocks.adminClient,
  });

  assert.equal(res.status, 500);
  const data = await res.json();
  assert.equal(data.error, "Não foi possível concluir o cadastro. Tente novamente.");

  // Usuário, igreja órfã e perfil devem ser limpos
  assert.deepEqual(mocks.deletedUserIds, ["user-new-uuid"]);
  assert.deepEqual(mocks.deletedChurchIds, ["church-new-uuid"]);
  assert.deepEqual(mocks.deletedProfileIds, ["user-new-uuid"]);
});

test("11. Auto-confirma e-mail do usuário quando em ambiente preview (VERCEL_ENV=preview)", async () => {
  const previousEnv = process.env.VERCEL_ENV;
  process.env.VERCEL_ENV = "preview";

  try {
    const req = createMockRequest();
    const mocks = createMockClients();

    const res = await POST(req, {
      serverSupabaseClient: mocks.serverClient,
      adminSupabaseClient: mocks.adminClient,
    });

    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.autoConfirmed, true);
    assert.deepEqual(mocks.confirmedUserIds, ["user-new-uuid"]);
  } finally {
    process.env.VERCEL_ENV = previousEnv;
  }
});

test("12. Guardrail de Produção: isAutoConfirmAllowed rejeita VERCEL_ENV=production incondicionalmente", () => {
  const prevVercelEnv = process.env.VERCEL_ENV;
  const prevAutoConfirm = process.env.AUTO_CONFIRM_TEST_USERS;

  try {
    process.env.VERCEL_ENV = "production";
    process.env.AUTO_CONFIRM_TEST_USERS = "true";

    assert.equal(isAutoConfirmAllowed(), false);
  } finally {
    process.env.VERCEL_ENV = prevVercelEnv;
    process.env.AUTO_CONFIRM_TEST_USERS = prevAutoConfirm;
  }
});

test("13. Guardrail de Produção: isAutoConfirmAllowed rejeita NEXT_PUBLIC_SUPABASE_URL apontando para produção", () => {
  const prevVercelEnv = process.env.VERCEL_ENV;
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

  try {
    process.env.VERCEL_ENV = "preview";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://tzhtvtgzxlfdmeupcgpg.supabase.co";

    assert.equal(isAutoConfirmAllowed(), false);
  } finally {
    process.env.VERCEL_ENV = prevVercelEnv;
    process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
  }
});

test("14. Guardrail de Produção: isAutoConfirmAllowed rejeita NEXT_PUBLIC_APP_URL apontando para meuchamado.org", () => {
  const prevVercelEnv = process.env.VERCEL_ENV;
  const prevAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  try {
    process.env.VERCEL_ENV = "preview";
    process.env.NEXT_PUBLIC_APP_URL = "https://www.meuchamado.org";

    assert.equal(isAutoConfirmAllowed(), false);
  } finally {
    process.env.VERCEL_ENV = prevVercelEnv;
    process.env.NEXT_PUBLIC_APP_URL = prevAppUrl;
  }
});

test("15. Guardrail de Produção: handleRegisterChurch NUNCA auto-confirma quando em VERCEL_ENV=production", async () => {
  const prevVercelEnv = process.env.VERCEL_ENV;
  const prevAutoConfirm = process.env.AUTO_CONFIRM_TEST_USERS;

  try {
    process.env.VERCEL_ENV = "production";
    process.env.AUTO_CONFIRM_TEST_USERS = "true";

    const req = createMockRequest();
    const mocks = createMockClients();

    const res = await POST(req, {
      serverSupabaseClient: mocks.serverClient,
      adminSupabaseClient: mocks.adminClient,
    });

    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.autoConfirmed, false);
    assert.deepEqual(mocks.confirmedUserIds, []);
  } finally {
    process.env.VERCEL_ENV = prevVercelEnv;
    process.env.AUTO_CONFIRM_TEST_USERS = prevAutoConfirm;
  }
});

test("16. Guardrail de Produção: handleRegisterChurch NUNCA auto-confirma com URL Supabase de produção", async () => {
  const prevVercelEnv = process.env.VERCEL_ENV;
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

  try {
    process.env.VERCEL_ENV = "preview";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://tzhtvtgzxlfdmeupcgpg.supabase.co";

    const req = createMockRequest();
    const mocks = createMockClients();

    const res = await POST(req, {
      serverSupabaseClient: mocks.serverClient,
      adminSupabaseClient: mocks.adminClient,
    });

    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.autoConfirmed, false);
    assert.deepEqual(mocks.confirmedUserIds, []);
  } finally {
    process.env.VERCEL_ENV = prevVercelEnv;
    process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
  }
});

test("17. Guardrail de Produção: handleRegisterChurch NUNCA auto-confirma com NEXT_PUBLIC_APP_URL de produção", async () => {
  const prevVercelEnv = process.env.VERCEL_ENV;
  const prevAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  try {
    process.env.VERCEL_ENV = "preview";
    process.env.NEXT_PUBLIC_APP_URL = "https://www.meuchamado.org";

    const req = createMockRequest();
    const mocks = createMockClients();

    const res = await POST(req, {
      serverSupabaseClient: mocks.serverClient,
      adminSupabaseClient: mocks.adminClient,
    });

    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.autoConfirmed, false);
    assert.deepEqual(mocks.confirmedUserIds, []);
  } finally {
    process.env.VERCEL_ENV = prevVercelEnv;
    process.env.NEXT_PUBLIC_APP_URL = prevAppUrl;
  }
});

