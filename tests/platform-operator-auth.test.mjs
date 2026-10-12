import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { verifyPlatformOperator } from "../src/lib/auth/platform-operator.ts";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

async function source(relativePath) {
  return readFile(path.join(projectRoot, relativePath), "utf8");
}

function createMockAuthClient(user = null, error = null) {
  return {
    auth: {
      async getUser() {
        return {
          data: { user },
          error,
        };
      },
    },
  };
}

function createMockAdminClient(operatorRow = null, error = null) {
  return {
    from(tableName) {
      assert.equal(tableName, "platform_operators");
      return {
        select(columns) {
          assert.equal(
            columns,
            "id, auth_user_id, status, created_at, created_by",
          );
          return {
            eq(column, value) {
              assert.equal(column, "auth_user_id");
              assert.ok(typeof value === "string" && value.length > 0);
              return {
                async maybeSingle() {
                  return {
                    data: operatorRow,
                    error,
                  };
                },
              };
            },
          };
        },
      };
    },
  };
}

test("1. anônimo: sem sessão retorna unauthenticated e NUNCA instancia o cliente administrativo", async () => {
  let adminFactoryCalled = false;
  const adminFactory = () => {
    adminFactoryCalled = true;
    throw new Error("Admin client should not be instantiated for anonymous users");
  };

  const authClient = createMockAuthClient(null, null);

  const result = await verifyPlatformOperator(authClient, adminFactory);

  assert.deepEqual(result, {
    ok: false,
    reason: "unauthenticated",
  });
  assert.equal(
    adminFactoryCalled,
    false,
    "Cliente administrativo não deve ser instanciado para usuário anônimo",
  );
});

test("2. anônimo: erro de sessão ausente retornado por getUser retorna unauthenticated sem instanciar admin", async () => {
  let adminFactoryCalled = false;
  const adminFactory = () => {
    adminFactoryCalled = true;
    throw new Error("Admin client should not be instantiated");
  };

  const authClient = createMockAuthClient(null, {
    message: "Auth session missing",
    code: "session_not_found",
    status: 400,
  });

  const result = await verifyPlatformOperator(authClient, adminFactory);

  assert.deepEqual(result, {
    ok: false,
    reason: "unauthenticated",
  });
  assert.equal(adminFactoryCalled, false);
});

test("3. indisponibilidade do Auth: erro 5xx retornado por getUser retorna database_error", async () => {
  let adminFactoryCalled = false;
  const adminFactory = () => {
    adminFactoryCalled = true;
    return createMockAdminClient();
  };

  const authClient500 = createMockAuthClient(null, {
    message: "Internal Server Error in Auth Service",
    code: "unexpected_failure",
    status: 500,
  });

  const result500 = await verifyPlatformOperator(authClient500, adminFactory);

  assert.deepEqual(result500, {
    ok: false,
    reason: "database_error",
  });
  assert.equal(adminFactoryCalled, false);

  const authClient503 = createMockAuthClient(null, {
    message: "Auth gateway timeout",
    code: "service_unavailable",
    status: 503,
  });

  const result503 = await verifyPlatformOperator(authClient503, adminFactory);

  assert.deepEqual(result503, {
    ok: false,
    reason: "database_error",
  });
  assert.equal(adminFactoryCalled, false);
});

test("4. exceção lançada por getUser retorna database_error (fail-closed)", async () => {
  let adminFactoryCalled = false;
  const adminFactory = () => {
    adminFactoryCalled = true;
    return createMockAdminClient();
  };

  const throwingAuthClient = {
    auth: {
      async getUser() {
        throw new Error("Network timeout contacting auth server");
      },
    },
  };

  const result = await verifyPlatformOperator(throwingAuthClient, adminFactory);

  assert.deepEqual(result, {
    ok: false,
    reason: "database_error",
  });
  assert.equal(adminFactoryCalled, false);
});

test("5. exceção lançada na instanciação do cliente administrativo retorna database_error (fail-closed)", async () => {
  const authClient = createMockAuthClient({
    id: "authenticated-user-uuid",
    email: "user@example.com",
  });

  const throwingAdminFactory = () => {
    throw new Error("SUPABASE_SECRET_KEY is missing on server");
  };

  const result = await verifyPlatformOperator(authClient, throwingAdminFactory);

  assert.deepEqual(result, {
    ok: false,
    reason: "database_error",
  });
});

test("6. exceção lançada durante a consulta do banco retorna database_error (fail-closed)", async () => {
  const authClient = createMockAuthClient({
    id: "authenticated-user-uuid",
    email: "user@example.com",
  });

  const throwingAdminClient = {
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                async maybeSingle() {
                  throw new Error("Socket connection closed by remote DB");
                },
              };
            },
          };
        },
      };
    },
  };

  const result = await verifyPlatformOperator(authClient, throwingAdminClient);

  assert.deepEqual(result, {
    ok: false,
    reason: "database_error",
  });
});

test("7. erro retornado pela consulta do banco retorna database_error e log é sanitizado sem message bruta", async () => {
  const authClient = createMockAuthClient({
    id: "authenticated-user-uuid",
    email: "user@example.com",
  });

  const loggedMessages = [];
  const originalConsoleError = console.error;
  console.error = (...args) => {
    loggedMessages.push(args);
  };

  try {
    const adminClientWithError = createMockAdminClient(null, {
      message: 'relation "public.platform_operators" does not exist (sensitive schema leak)',
      code: "42P01",
    });

    const result = await verifyPlatformOperator(authClient, adminClientWithError);

    assert.deepEqual(result, {
      ok: false,
      reason: "database_error",
    });

    const queryLog = loggedMessages.find(
      (args) => typeof args[0] === "string" && args[0].includes("operator_query_error"),
    );
    assert.ok(queryLog, "Log de erro da query deve ser registrado");
    // Garante que message sensível não foi incluída
    const logDetails = JSON.stringify(queryLog);
    assert.doesNotMatch(logDetails, /relation "public\.platform_operators" does not exist/);
    assert.doesNotMatch(logDetails, /sensitive schema leak/);
    assert.match(logDetails, /"code":"42P01"/);
  } finally {
    console.error = originalConsoleError;
  }
});

test("8. usuário comum e proprietário local sem autorização global retornam forbidden", async () => {
  const authClient = createMockAuthClient({
    id: "user-church-owner-uuid",
    email: "pastor@igrejalocal.org",
  });
  const adminClient = createMockAdminClient(null, null);

  const result = await verifyPlatformOperator(authClient, adminClient);

  assert.deepEqual(result, {
    ok: false,
    reason: "forbidden",
  });
});

test("9. operador suspenso retorna forbidden", async () => {
  const authClient = createMockAuthClient({
    id: "operator-suspended-uuid",
    email: "ex-operador@plataforma.org",
  });
  const adminClient = createMockAdminClient({
    id: "op-record-uuid",
    auth_user_id: "operator-suspended-uuid",
    status: "suspended",
    created_at: "2026-10-12T00:00:00.000Z",
    created_by: null,
  });

  const result = await verifyPlatformOperator(authClient, adminClient);

  assert.deepEqual(result, {
    ok: false,
    reason: "forbidden",
  });
});

test("10. operador ativo retorna autorização ok com dados do operador e usuário", async () => {
  const authClient = createMockAuthClient({
    id: "operator-active-uuid",
    email: "operador@plataforma.org",
  });
  const adminClient = createMockAdminClient({
    id: "op-record-uuid-123",
    auth_user_id: "operator-active-uuid",
    status: "active",
    created_at: "2026-10-12T10:00:00.000Z",
    created_by: "system-bootstrap-uuid",
  });

  const result = await verifyPlatformOperator(authClient, adminClient);

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.operator.id, "op-record-uuid-123");
    assert.equal(result.operator.authUserId, "operator-active-uuid");
    assert.equal(result.operator.status, "active");
    assert.equal(result.operator.createdBy, "system-bootstrap-uuid");
    assert.equal(result.user.id, "operator-active-uuid");
    assert.equal(result.user.email, "operador@plataforma.org");
  }
});

test("11. conformidade estrutural do helper requirePlatformOperator", async () => {
  const helperSource = await source(
    "src/lib/auth/require-platform-operator.ts",
  );

  assert.match(helperSource, /import "server-only";/);
  assert.match(helperSource, /createServerSupabaseClient/);
  assert.match(helperSource, /createAdminSupabaseClient/);
  assert.match(helperSource, /verifyPlatformOperator/);
  assert.doesNotMatch(helperSource, /request\.headers/);
  assert.doesNotMatch(helperSource, /body\./);
  assert.doesNotMatch(helperSource, /church_memberships/);
});

test("12. conformidade da migration platform_operators: RLS estrito e somente SELECT para service_role", async () => {
  const migrationSource = await source(
    "supabase/migrations/20261012180000_platform_operators.sql",
  );

  assert.match(migrationSource, /create table if not exists public\.platform_operators/);
  assert.match(migrationSource, /auth_user_id uuid not null unique references auth\.users\(id\) on delete restrict/);
  assert.match(migrationSource, /status text not null default 'active'/);
  assert.match(migrationSource, /check \(status in \('active', 'suspended'\)\)/);
  assert.match(migrationSource, /created_by uuid references auth\.users\(id\)/);
  assert.match(migrationSource, /alter table public\.platform_operators enable row level security;/);
  assert.match(migrationSource, /alter table public\.platform_operators force row level security;/);
  assert.match(
    migrationSource,
    /revoke all on table public\.platform_operators from public, anon, authenticated, service_role;/,
  );
  assert.match(
    migrationSource,
    /grant select on table public\.platform_operators to service_role;/,
  );
  assert.doesNotMatch(migrationSource, /grant select, insert/);
  assert.doesNotMatch(migrationSource, /grant all on table public\.platform_operators to service_role/);
  assert.doesNotMatch(migrationSource, /grant all on table public\.platform_operators to authenticated/);
  assert.doesNotMatch(migrationSource, /grant select on table public\.platform_operators to anon/);
});
