import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import {
  handleSelectChurch as POST,
  handleDeleteActiveChurch as DELETE,
} from "../src/app/api/auth/select-church/route";
import { ACTIVE_CHURCH_COOKIE } from "../src/lib/auth/active-church-cookie";

function createMockRequest(
  options: {
    method?: string;
    origin?: string;
    host?: string;
    body?: unknown;
    rawBody?: string;
  } = {},
): NextRequest {
  const origin = options.origin ?? "https://www.meuchamado.org";
  const host = options.host ?? "www.meuchamado.org";

  const headers: Record<string, string> = {
    host,
    "x-forwarded-host": host,
    origin,
    "content-type": "application/json",
  };

  const bodyStr =
    options.rawBody !== undefined
      ? options.rawBody
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : JSON.stringify({
            churchId: "11111111-1111-4111-8111-111111111111",
          });

  return new NextRequest("https://www.meuchamado.org/api/auth/select-church", {
    method: options.method ?? "POST",
    headers,
    body: options.method === "DELETE" ? undefined : bodyStr,
  });
}

function createMockSupabase(overrides: {
  user?: { id: string } | null;
  userError?: { message: string } | null;
  profile?: { status: string } | null;
  membership?: { id: string; role: string } | null;
} = {}) {
  const user = overrides.user !== undefined ? overrides.user : { id: "user-123" };
  const userError = overrides.userError !== undefined ? overrides.userError : null;
  const profile = overrides.profile !== undefined ? overrides.profile : { status: "active" };
  const membership =
    overrides.membership !== undefined
      ? overrides.membership
      : { id: "membership-123", role: "pastor" };

  return {
    auth: {
      async getUser() {
        return { data: { user }, error: userError };
      },
    },
    from(table: string) {
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: async () => ({
                  data: table === "user_profiles" ? profile : membership,
                  error: null,
                }),
                eq() {
                  return {
                    eq() {
                      return {
                        not() {
                          return {
                            maybeSingle: async () => ({
                              data: membership,
                              error: null,
                            }),
                          };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  } as unknown as NonNullable<Parameters<typeof POST>[1]>["supabaseClient"];
}

test("1. Rejeita requisição com origem divergente (403 forbidden)", async () => {
  const req = createMockRequest({
    origin: "https://attacker-origin.com",
    host: "www.meuchamado.org",
  });

  const res = await POST(req);
  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.error, "Origem não permitida.");
});

test("2. Rejeita sessão não autenticada (401 unauthorized)", async () => {
  const req = createMockRequest();
  const supabase = createMockSupabase({ user: null });

  const res = await POST(req, { supabaseClient: supabase });
  assert.equal(res.status, 401);
  const data = await res.json();
  assert.equal(data.error, "Sessão não autenticada.");
});

test("3. Rejeita corpo malformado ou campos não UUID (400 bad request)", async () => {
  const supabase = createMockSupabase();

  // JSON malformado
  const resBadJson = await POST(createMockRequest({ rawBody: "not-json" }), {
    supabaseClient: supabase,
  });
  assert.equal(resBadJson.status, 400);
  assert.equal((await resBadJson.json()).error, "Corpo da requisição inválido.");

  // UUID de igreja inválido
  const resBadUuid = await POST(
    createMockRequest({ body: { churchId: "not-a-valid-uuid" } }),
    { supabaseClient: supabase },
  );
  assert.equal(resBadUuid.status, 400);
  assert.equal(
    (await resBadUuid.json()).error,
    "Identificador de igreja inválido.",
  );
});

test("4. Rejeita quando perfil do usuário não estiver ativo (403 forbidden)", async () => {
  const req = createMockRequest();
  const supabase = createMockSupabase({ profile: { status: "suspended" } });

  const res = await POST(req, { supabaseClient: supabase });
  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.error, "Perfil inativo ou não autorizado.");
});

test("5. Rejeita quando usuário não possui vínculo ativo e aceito na igreja (403 forbidden)", async () => {
  const req = createMockRequest();
  // Vínculo inexistente, suspenso ou não aceito resulta em data: null
  const supabase = createMockSupabase({ membership: null });

  const res = await POST(req, { supabaseClient: supabase });
  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.error, "Acesso não autorizado para esta igreja.");
});

test("6. Seleciona igreja com sucesso e grava cookie com atributos seguros (200 OK)", async () => {
  const churchId = "11111111-1111-4111-8111-111111111111";
  const req = createMockRequest({ body: { churchId } });
  const supabase = createMockSupabase({
    membership: { id: "membership-123", role: "administrator" },
  });

  const res = await POST(req, { supabaseClient: supabase });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");

  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.churchId, churchId);
  assert.equal(data.role, "administrator");

  // Cookie da igreja ativa
  const cookieHeader = res.headers.get("set-cookie");
  assert.ok(cookieHeader, "Deve definir o cabeçalho Set-Cookie");
  assert.match(cookieHeader, new RegExp(`${ACTIVE_CHURCH_COOKIE}=${churchId}`));
  assert.match(cookieHeader, /HttpOnly/i);
  assert.match(cookieHeader, /SameSite=Lax/i);
  assert.match(cookieHeader, /Path=\//i);
});

test("7. DELETE limpa o cookie de igreja ativa com maxAge: 0 (200 OK)", async () => {
  const req = createMockRequest({ method: "DELETE" });
  const res = await DELETE(req);

  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");

  const data = await res.json();
  assert.equal(data.ok, true);

  const cookieHeader = res.headers.get("set-cookie");
  assert.ok(cookieHeader, "Deve definir o cabeçalho Set-Cookie para expirar o cookie");
  assert.match(cookieHeader, new RegExp(`${ACTIVE_CHURCH_COOKIE}=;`));
  assert.match(cookieHeader, /Max-Age=0/i);
});

test("8. DELETE rejeita requisição com origem divergente (403 forbidden)", async () => {
  const req = createMockRequest({
    method: "DELETE",
    origin: "https://evil-site.com",
    host: "www.meuchamado.org",
  });

  const res = await DELETE(req);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, "Origem não permitida.");
});

test("9. Fallback via adminClient resolve troca quando RLS oculta perfil/vínculo no cliente comum", async () => {
  const churchId = "00000000-0000-0000-0000-000000000007";
  const req = createMockRequest({ body: { churchId } });

  // Cliente comum autenticado, mas RLS retorna null em perfil/membership
  const userClient = createMockSupabase({
    profile: null,
    membership: null,
  });

  // Admin client enxerga perfil ativo e membership aceito
  const adminClient = {
    auth: userClient.auth,
    from(table: string) {
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: async () => ({
                  data: table === "user_profiles" ? { status: "active" } : null,
                  error: null,
                }),
                eq() {
                  return {
                    eq() {
                      return {
                        not() {
                          return {
                            maybeSingle: async () => ({
                              data: { id: "mem-admin-fallback", role: "owner" },
                              error: null,
                            }),
                            order() {
                              return {
                                limit() {
                                  return {
                                    maybeSingle: async () => ({
                                      data: { id: "mem-admin-fallback", role: "owner" },
                                      error: null,
                                    }),
                                  };
                                },
                              };
                            },
                          };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  } as unknown as NonNullable<Parameters<typeof POST>[1]>["adminClient"];

  const res = await POST(req, {
    supabaseClient: userClient,
    adminClient,
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.churchId, churchId);
  assert.equal(data.role, "owner");

  const cookieHeader = res.headers.get("set-cookie");
  assert.ok(cookieHeader?.includes(`${ACTIVE_CHURCH_COOKIE}=${churchId}`));
});

test("10. Fallback via adminClient ainda bloqueia quando perfil está suspenso (403 forbidden)", async () => {
  const churchId = "11111111-1111-1111-1111-111111111111";
  const req = createMockRequest({ body: { churchId } });

  const userClient = createMockSupabase({
    profile: null,
    membership: null,
  });
  const adminClient = createMockSupabase({
    profile: { status: "suspended" },
    membership: { id: "mem-suspended", role: "owner" },
  }) as unknown as NonNullable<Parameters<typeof POST>[1]>["adminClient"];

  const res = await POST(req, {
    supabaseClient: userClient,
    adminClient,
  });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, "Perfil inativo ou não autorizado.");
});
