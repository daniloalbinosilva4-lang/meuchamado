import test from "node:test";
import assert from "node:assert";
import type { NextRequest } from "next/server";
import type { CurrentChurchContextResult } from "@/lib/auth/require-current-church-context";
import {
  handleGetPeople,
  handleCreatePerson,
} from "../src/app/api/pessoas/route";
import {
  handleGetPerson,
  handleUpdatePerson,
} from "../src/app/api/pessoas/[id]/route";
import {
  createPerson,
  updatePerson,
  archivePerson,
} from "../src/app/pessoas/actions";

const CHURCH_A = "11111111-1111-1111-1111-111111111111";
const CHURCH_B = "22222222-2222-2222-2222-222222222222";
const USER_A = "33333333-3333-3333-3333-333333333333";
const PERSON_A = "44444444-4444-4444-4444-444444444444";
const PERSON_B = "55555555-5555-5555-5555-555555555555";

function createMockRequest(
  url = "https://app.meuchamado.com/api/pessoas",
  options?: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
  }
): NextRequest {
  const method = options?.method ?? "GET";
  const body = options?.body !== undefined ? JSON.stringify(options.body) : undefined;
  const headers = new Headers({
    host: "app.meuchamado.com",
    origin: "https://app.meuchamado.com",
    ...(body ? { "content-type": "application/json" } : {}),
    ...(options?.headers ?? {}),
  });

  return new Request(url, {
    method,
    headers,
    body,
  }) as unknown as NextRequest;
}

function createMockContext(overrides?: Partial<CurrentChurchContextResult>): CurrentChurchContextResult {
  return {
    ok: true,
    context: {
      userId: USER_A,
      churchId: CHURCH_A,
      role: "pastor",
      membershipId: "mem-123",
      membershipStatus: "active",
      membershipAcceptedAt: "2026-01-01T00:00:00Z",
      membershipRole: "pastor",
    },
    ...overrides,
  };
}

// -----------------------------------------------------------------------------
// GET /api/pessoas
// -----------------------------------------------------------------------------

test("API /api/pessoas GET: 1. Rejeita requisição com origem divergente (403)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/pessoas", {
    headers: { origin: "https://malicious.com" },
  });
  const res = await handleGetPeople(req, { contextResult: createMockContext() });
  assert.strictEqual(res.status, 403);
});

test("API /api/pessoas GET: 2. Rejeita sessão não autenticada (401)", async () => {
  const req = createMockRequest();
  const res = await handleGetPeople(req, {
    contextResult: { ok: false, reason: "unauthenticated" },
  });
  assert.strictEqual(res.status, 401);
});

test("API /api/pessoas GET: 3. Rejeita papel não autorizado como member (403)", async () => {
  const req = createMockRequest();
  const res = await handleGetPeople(req, {
    contextResult: createMockContext({
      context: {
        userId: USER_A,
        churchId: CHURCH_A,
        role: "member",
        membershipId: "mem-123",
        membershipStatus: "active",
        membershipAcceptedAt: "2026-01-01T00:00:00Z",
        membershipRole: "member",
      },
    }),
  });
  assert.strictEqual(res.status, 403);
});

test("API /api/pessoas GET: 4. Retorna pessoas da igreja ativa com isolamento por tenant (200)", async () => {
  const req = createMockRequest();
  let queriedChurchId: string | null = null;

  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: (_col: string, val: unknown) => {
          if (table === "people") queriedChurchId = String(val);
          return {
            eq: () => ({
              order: () => Promise.resolve({
                data: [
                  { id: PERSON_A, full_name: "Ana Silva", situation: "active", email: "ana@teste.com" },
                ],
                error: null,
              }),
            }),
            order: () => Promise.resolve({
              data: [
                { id: PERSON_A, full_name: "Ana Silva", situation: "active", email: "ana@teste.com" },
              ],
              error: null,
            }),
          };
        },
      }),
    }),
  };

  const res = await handleGetPeople(req, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(queriedChurchId, CHURCH_A);

  const data = (await res.json()) as { people: Array<{ full_name: string }> };
  assert.strictEqual(data.people.length, 1);
  assert.strictEqual(data.people[0].full_name, "Ana Silva");
});

test("API /api/pessoas GET: 5. Filtra por busca textual q", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/pessoas?q=Carlos");
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => Promise.resolve({
            data: [
              { id: PERSON_A, full_name: "Ana Silva", email: "ana@teste.com" },
              { id: "carlos-id", full_name: "Carlos Souza", email: "carlos@teste.com" },
            ],
            error: null,
          }),
        }),
      }),
    }),
  };

  const res = await handleGetPeople(req, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });
  assert.strictEqual(res.status, 200);

  const data = (await res.json()) as { people: Array<{ full_name: string }> };
  assert.strictEqual(data.people.length, 1);
  assert.strictEqual(data.people[0].full_name, "Carlos Souza");
});

// -----------------------------------------------------------------------------
// POST /api/pessoas
// -----------------------------------------------------------------------------

test("API /api/pessoas POST: 6. Rejeita nome vazio ou inválido (400)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/pessoas", {
    method: "POST",
    body: { full_name: "   " },
  });
  const res = await handleCreatePerson(req, { contextResult: createMockContext() });
  assert.strictEqual(res.status, 400);
  const data = (await res.json()) as { message: string };
  assert.match(data.message, /nome/i);
});

test("API /api/pessoas POST: 7. Rejeita e-mail com formato inválido (400)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/pessoas", {
    method: "POST",
    body: { full_name: "Carlos Alberto", email: "email-invalido" },
  });
  const res = await handleCreatePerson(req, { contextResult: createMockContext() });
  assert.strictEqual(res.status, 400);
});

test("API /api/pessoas POST: 8. Rejeita situação inválida (400)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/pessoas", {
    method: "POST",
    body: { full_name: "Carlos Alberto", situation: "status_inexistente" },
  });
  const res = await handleCreatePerson(req, { contextResult: createMockContext() });
  assert.strictEqual(res.status, 400);
});

test("API /api/pessoas POST: 9. Cria pessoa com sucesso no tenant ativo (201)", async () => {
  let insertedPayload: Record<string, unknown> | null = null;
  const revalidatedPaths: string[] = [];

  const mockSupabase = {
    from: () => ({
      insert: (payload: Record<string, unknown>) => {
        insertedPayload = payload;
        return {
          select: () => ({
            single: async () => ({
              data: { id: PERSON_A, ...payload },
              error: null,
            }),
          }),
        };
      },
    }),
  };

  const req = createMockRequest("https://app.meuchamado.com/api/pessoas", {
    method: "POST",
    body: {
      full_name: "Marcos Paulo",
      preferred_name: "Marquinhos",
      email: "marcos@teste.com",
      phone: "11988887777",
      situation: "visitor",
    },
  });

  const res = await handleCreatePerson(req, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
    revalidate: (p) => revalidatedPaths.push(p),
  });

  assert.strictEqual(res.status, 201);
  assert.ok(insertedPayload);
  assert.strictEqual(insertedPayload.church_id, CHURCH_A);
  assert.strictEqual(insertedPayload.full_name, "Marcos Paulo");
  assert.strictEqual(insertedPayload.situation, "visitor");
  assert.ok(revalidatedPaths.includes("/pessoas"));
});

// -----------------------------------------------------------------------------
// GET /api/pessoas/[id]
// -----------------------------------------------------------------------------

test("API /api/pessoas/[id] GET: 10. Rejeita UUID inválido (400)", async () => {
  const req = createMockRequest();
  const res = await handleGetPerson(
    req,
    { id: "invalid-uuid" },
    { contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 400);
});

test("API /api/pessoas/[id] GET: 11. Retorna 404 quando pessoa pertence a outra igreja (isolamento)", async () => {
  const req = createMockRequest();
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: (_col1: string, val1: unknown) => ({
          eq: (_col2: string, val2: unknown) => ({
            maybeSingle: async () => {
              // Se a igreja consultada não bater com a da pessoa, retorna null
              if (val1 === PERSON_B && val2 === CHURCH_A) {
                return { data: null, error: null };
              }
              return { data: { id: PERSON_B, church_id: CHURCH_B }, error: null };
            },
          }),
        }),
      }),
    }),
  };

  const res = await handleGetPerson(
    req,
    { id: PERSON_B },
    { supabaseClient: mockSupabase, contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 404);
});

test("API /api/pessoas/[id] GET: 12. Retorna Perfil 360° completo da pessoa (200)", async () => {
  const req = createMockRequest();
  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => {
            if (table === "people") {
              return {
                maybeSingle: async () => ({
                  data: {
                    id: PERSON_A,
                    church_id: CHURCH_A,
                    full_name: "Beatriz Costa",
                    situation: "member",
                  },
                  error: null,
                }),
              };
            }
            if (table === "person_journeys") {
              return {
                maybeSingle: async () => ({
                  data: { id: "journey-1", status: "active", progress_percent: 50 },
                  error: null,
                }),
              };
            }
            if (table === "next_steps") {
              return Promise.resolve({
                data: [{ id: "step-1", status: "pending", title: "Conversar com pastor" }],
                error: null,
              });
            }
            if (table === "ministry_memberships") {
              return {
                eq: () => Promise.resolve({
                  data: [{ id: "mem-1", role: "member", ministries: { name: "Louvor" } }],
                  error: null,
                }),
              };
            }
            return { maybeSingle: async () => ({ data: null, error: null }) };
          },
        }),
      }),
    }),
  };

  const res = await handleGetPerson(
    req,
    { id: PERSON_A },
    { supabaseClient: mockSupabase, contextResult: createMockContext() }
  );

  assert.strictEqual(res.status, 200);
  const data = (await res.json()) as {
    person: { full_name: string };
    journey: { status: string };
    activeNextStepsCount: number;
    activeMinistries: unknown[];
  };
  assert.strictEqual(data.person.full_name, "Beatriz Costa");
  assert.strictEqual(data.journey.status, "active");
  assert.strictEqual(data.activeNextStepsCount, 1);
  assert.strictEqual(data.activeMinistries.length, 1);
});

// -----------------------------------------------------------------------------
// PATCH /api/pessoas/[id]
// -----------------------------------------------------------------------------

test("API /api/pessoas/[id] PATCH: 13. Rejeita transição para situação inválida (400)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/pessoas/" + PERSON_A, {
    method: "PATCH",
    body: { situation: "desconhecido" },
  });
  const res = await handleUpdatePerson(
    req,
    { id: PERSON_A },
    { contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 400);
});

test("API /api/pessoas/[id] PATCH: 14. Retorna 404 ao tentar atualizar pessoa de outra igreja", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/pessoas/" + PERSON_B, {
    method: "PATCH",
    body: { full_name: "Novo Nome" },
  });

  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    }),
  };

  const res = await handleUpdatePerson(
    req,
    { id: PERSON_B },
    { supabaseClient: mockSupabase, contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 404);
});

test("API /api/pessoas/[id] PATCH: 15. Atualiza situação para archived e dados cadastrais (200)", async () => {
  const revalidatedPaths: string[] = [];
  let updatedPayload: Record<string, unknown> | null = null;

  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: PERSON_A, situation: "active" },
              error: null,
            }),
          }),
        }),
      }),
      update: (payload: Record<string, unknown>) => {
        updatedPayload = payload;
        return {
          eq: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: async () => ({
                  data: { id: PERSON_A, ...payload },
                  error: null,
                }),
              }),
            }),
          }),
        };
      },
    }),
  };

  const req = createMockRequest("https://app.meuchamado.com/api/pessoas/" + PERSON_A, {
    method: "PATCH",
    body: {
      full_name: "Beatriz C. Silva",
      city: "São Paulo",
      state: "SP",
      situation: "archived",
    },
  });

  const res = await handleUpdatePerson(
    req,
    { id: PERSON_A },
    {
      supabaseClient: mockSupabase,
      contextResult: createMockContext(),
      revalidate: (p) => revalidatedPaths.push(p),
    }
  );

  assert.strictEqual(res.status, 200);
  assert.ok(updatedPayload);
  assert.strictEqual(updatedPayload.full_name, "Beatriz C. Silva");
  assert.strictEqual(updatedPayload.situation, "archived");
  assert.strictEqual(updatedPayload.city, "São Paulo");
  assert.ok(revalidatedPaths.includes("/pessoas"));
  assert.ok(revalidatedPaths.includes(`/pessoas/${PERSON_A}`));
});

// -----------------------------------------------------------------------------
// Server Actions
// -----------------------------------------------------------------------------

test("Server Action createPerson: 16. Cria pessoa e revalida caminhos", async () => {
  const revalidatedPaths: string[] = [];
  const mockSupabase = {
    from: () => ({
      insert: (payload: Record<string, unknown>) => ({
        select: () => ({
          single: async () => ({
            data: { id: PERSON_A, full_name: payload.full_name, situation: payload.situation },
            error: null,
          }),
        }),
      }),
    }),
  };

  const formData = new FormData();
  formData.set("full_name", "Lucas Daniel");
  formData.set("situation", "active");

  const result = await createPerson(formData, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
    revalidate: (p) => revalidatedPaths.push(p),
  });

  assert.strictEqual(result.success, true);
  assert.ok(result.person);
  assert.strictEqual(result.person.full_name, "Lucas Daniel");
  assert.ok(revalidatedPaths.includes("/pessoas"));
});

test("Server Action updatePerson: 17. Rejeita pessoa não encontrada no tenant", async () => {
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    }),
  };

  const formData = new FormData();
  formData.set("full_name", "Lucas Silva");

  const result = await updatePerson(PERSON_B, formData, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(result.error, "Pessoa não encontrada nesta igreja.");
});

test("Server Action archivePerson: 18. Arquiva pessoa com sucesso", async () => {
  let archivedSituation: unknown = null;
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: PERSON_A },
              error: null,
            }),
          }),
        }),
      }),
      update: (payload: Record<string, unknown>) => {
        archivedSituation = payload.situation;
        return {
          eq: () => ({
            eq: () => Promise.resolve({ error: null }),
          }),
        };
      },
    }),
  };

  const result = await archivePerson(PERSON_A, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(result.success, true);
  assert.strictEqual(archivedSituation, "archived");
});
