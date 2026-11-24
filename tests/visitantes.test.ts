import test from "node:test";
import assert from "node:assert";
import type { NextRequest } from "next/server";
import type { CurrentChurchContextResult } from "@/lib/auth/require-current-church-context";
import {
  handleGetVisitors,
  handleRegisterVisitor,
} from "../src/app/api/visitantes/route";
import {
  handleConvertVisitorToMember,
} from "../src/app/api/visitantes/[id]/converter/route";
import {
  registerVisitorAction,
  convertVisitorToMemberAction,
} from "../src/app/visitantes/actions";

const CHURCH_A = "11111111-1111-1111-1111-111111111111";
const USER_A = "33333333-3333-3333-3333-333333333333";
const VISITOR_A = "44444444-4444-4444-4444-444444444444";
const VISITOR_B = "55555555-5555-5555-5555-555555555555";

function createMockRequest(
  url = "https://app.meuchamado.com/api/visitantes",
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
      authUserId: USER_A,
      churchId: CHURCH_A,
      role: "pastor",
      membershipId: "mem-123",
      personId: null,
      displayName: "Pastor Teste",
    },
    ...overrides,
  };
}

// -----------------------------------------------------------------------------
// GET /api/visitantes
// -----------------------------------------------------------------------------

test("API /api/visitantes GET: 1. Rejeita requisição com origem divergente (403)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/visitantes", {
    headers: { origin: "https://evil.com" },
  });
  const res = await handleGetVisitors(req, { contextResult: createMockContext() });
  assert.strictEqual(res.status, 403);
});

test("API /api/visitantes GET: 2. Rejeita sessão não autenticada (401)", async () => {
  const req = createMockRequest();
  const res = await handleGetVisitors(req, {
    contextResult: { ok: false, reason: "unauthenticated" },
  });
  assert.strictEqual(res.status, 401);
});

test("API /api/visitantes GET: 3. Rejeita papel sem privilégio pastoral (403)", async () => {
  const req = createMockRequest();
  const res = await handleGetVisitors(req, {
    contextResult: createMockContext({
      context: {
        authUserId: USER_A,
        churchId: CHURCH_A,
        role: "member",
        membershipId: "mem-123",
        personId: null,
        displayName: "Membro Teste",
      },
    }),
  });
  assert.strictEqual(res.status, 403);
});

test("API /api/visitantes GET: 4. Retorna exclusivamente visitantes do tenant ativo (200)", async () => {
  const req = createMockRequest();
  let queriedChurchId: string | null = null;
  let queriedSituation: string | null = null;

  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: (_col1: string, val1: unknown) => {
          queriedChurchId = String(val1);
          return {
            eq: (_col2: string, val2: unknown) => {
              queriedSituation = String(val2);
              return {
                order: () => Promise.resolve({
                  data: [
                    { id: VISITOR_A, full_name: "Visitante João", situation: "visitor" },
                  ],
                  error: null,
                }),
              };
            },
          };
        },
      }),
    }),
  };

  const res = await handleGetVisitors(req, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(queriedChurchId, CHURCH_A);
  assert.strictEqual(queriedSituation, "visitor");

  const data = (await res.json()) as { visitors: Array<{ full_name: string }> };
  assert.strictEqual(data.visitors.length, 1);
  assert.strictEqual(data.visitors[0].full_name, "Visitante João");
});

// -----------------------------------------------------------------------------
// POST /api/visitantes
// -----------------------------------------------------------------------------

test("API /api/visitantes POST: 5. Rejeita visitante sem nome (400)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/visitantes", {
    method: "POST",
    body: { full_name: "" },
  });
  const res = await handleRegisterVisitor(req, { contextResult: createMockContext() });
  assert.strictEqual(res.status, 400);
});

test("API /api/visitantes POST: 6. Rejeita e-mail malformado (400)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/visitantes", {
    method: "POST",
    body: { full_name: "Visitante Novo", email: "email_invalido" },
  });
  const res = await handleRegisterVisitor(req, { contextResult: createMockContext() });
  assert.strictEqual(res.status, 400);
});

test("API /api/visitantes POST: 7. Bloqueia duplicidade de visitante com mesmo contato (409)", async () => {
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => Promise.resolve({
          data: [
            { id: VISITOR_A, full_name: "João Silva", email: "joao@teste.com", phone: "11999998888", situation: "visitor" },
          ],
          error: null,
        }),
      }),
    }),
  };

  const req = createMockRequest("https://app.meuchamado.com/api/visitantes", {
    method: "POST",
    body: {
      full_name: "João da Silva",
      email: "joao@teste.com",
    },
  });

  const res = await handleRegisterVisitor(req, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(res.status, 409);
  const data = (await res.json()) as { message: string };
  assert.match(data.message, /já existe/i);
});

test("API /api/visitantes POST: 8. Cadastra visitante e gera próximo passo de acolhimento (201)", async () => {
  let createdPerson: Record<string, unknown> | null = null;
  let createdNextStep: Record<string, unknown> | null = null;
  const revalidatedPaths: string[] = [];

  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => Promise.resolve({ data: [], error: null }),
      }),
      insert: (payload: Record<string, unknown>) => {
        if (table === "people") {
          createdPerson = payload;
          return {
            select: () => ({
              single: async () => ({
                data: { id: VISITOR_A, ...payload },
                error: null,
              }),
            }),
          };
        }
        if (table === "next_steps") {
          createdNextStep = payload;
          return {
            select: () => ({
              single: async () => ({
                data: { id: "step-1", ...payload },
                error: null,
              }),
            }),
          };
        }
        return { select: () => ({ single: async () => ({ data: null, error: null }) }) };
      },
    }),
  };

  const req = createMockRequest("https://app.meuchamado.com/api/visitantes", {
    method: "POST",
    body: {
      full_name: "Roberta Souza",
      email: "roberta@visitante.com",
      phone: "11977776666",
      city: "Campinas",
      consent_status: "granted",
    },
  });

  const res = await handleRegisterVisitor(req, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
    revalidate: (p) => revalidatedPaths.push(p),
  });

  assert.strictEqual(res.status, 201);
  assert.ok(createdPerson);
  assert.strictEqual(createdPerson!.situation, "visitor");
  assert.strictEqual(createdPerson!.origin, "visitor");
  assert.strictEqual(createdPerson!.church_id, CHURCH_A);

  assert.ok(createdNextStep);
  assert.strictEqual(createdNextStep!.title, "Primeiro Contato com Visitante");
  assert.strictEqual(createdNextStep!.priority, "high");
  assert.ok(revalidatedPaths.includes("/pessoas"));
});

test("API /api/visitantes POST: 8B. Compatibilidade legada: requisição sem consentimento explícito NÃO gera tarefa de contato (LGPD)", async () => {
  let createdPerson: Record<string, unknown> | null = null;
  let createdNextStep: Record<string, unknown> | null = null;

  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => Promise.resolve({ data: [], error: null }),
      }),
      insert: (payload: Record<string, unknown>) => {
        if (table === "people") {
          createdPerson = payload;
          return {
            select: () => ({
              single: async () => ({
                data: { id: VISITOR_B, ...payload },
                error: null,
              }),
            }),
          };
        }
        if (table === "next_steps") {
          createdNextStep = payload;
          return {
            select: () => ({
              single: async () => ({
                data: { id: "step-2", ...payload },
                error: null,
              }),
            }),
          };
        }
        return { select: () => ({ single: async () => ({ data: null, error: null }) }) };
      },
    }),
  };

  const req = createMockRequest("https://app.meuchamado.com/api/visitantes", {
    method: "POST",
    body: {
      full_name: "Visitante Legado Sem Consentimento",
      email: "legado@visitante.com",
      phone: "11966665555",
    },
  });

  const res = await handleRegisterVisitor(req, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(res.status, 201);
  assert.ok(createdPerson);
  assert.strictEqual(createdPerson!.situation, "visitor");
  assert.strictEqual(createdNextStep, null, "Ausência de consentimento não pode gerar tarefa de contato");
});

// -----------------------------------------------------------------------------
// POST /api/visitantes/[id]/converter
// -----------------------------------------------------------------------------

test("API /api/visitantes/[id]/converter: 9. Rejeita UUID inválido (400)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/visitantes/not-uuid/converter", {
    method: "POST",
  });
  const res = await handleConvertVisitorToMember(
    req,
    { id: "not-uuid" },
    { contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 400);
});

test("API /api/visitantes/[id]/converter: 10. Retorna 404 para visitante de outro tenant", async () => {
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

  const req = createMockRequest();
  const res = await handleConvertVisitorToMember(
    req,
    { id: VISITOR_B },
    { supabaseClient: mockSupabase, contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 404);
});

test("API /api/visitantes/[id]/converter: 11. Rejeita conversão de pessoa arquivada (400)", async () => {
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: VISITOR_A, situation: "archived" },
              error: null,
            }),
          }),
        }),
      }),
    }),
  };

  const req = createMockRequest();
  const res = await handleConvertVisitorToMember(
    req,
    { id: VISITOR_A },
    { supabaseClient: mockSupabase, contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 400);
  const data = (await res.json()) as { message: string };
  assert.match(data.message, /arquivada/i);
});

test("API /api/visitantes/[id]/converter: 12. Idempotência: retorna 200 se pessoa já é membro", async () => {
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: VISITOR_A, situation: "member" },
              error: null,
            }),
          }),
        }),
      }),
    }),
  };

  const req = createMockRequest();
  const res = await handleConvertVisitorToMember(
    req,
    { id: VISITOR_A },
    { supabaseClient: mockSupabase, contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 200);
  const data = (await res.json()) as { message: string };
  assert.match(data.message, /já se encontra cadastrada como membro/i);
});

test("API /api/visitantes/[id]/converter: 13. Converte visitante em membro e integra acompanhamento pastoral (200)", async () => {
  let updatedSituation: string | null = null;
  let nextStepCreated: Record<string, unknown> | null = null;
  const revalidatedPaths: string[] = [];

  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: VISITOR_A, full_name: "Roberta Souza", situation: "visitor" },
              error: null,
            }),
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: "step-first-contact" },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
      update: (payload: Record<string, unknown>) => {
        if (payload.situation) updatedSituation = String(payload.situation);
        return {
          eq: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: async () => ({
                  data: { id: VISITOR_A, full_name: "Roberta Souza", situation: "member" },
                  error: null,
                }),
              }),
            }),
          }),
        };
      },
      insert: (payload: Record<string, unknown>) => {
        nextStepCreated = payload;
        return Promise.resolve({ error: null });
      },
    }),
  };

  const req = createMockRequest();
  const res = await handleConvertVisitorToMember(
    req,
    { id: VISITOR_A },
    {
      supabaseClient: mockSupabase,
      contextResult: createMockContext(),
      revalidate: (p) => revalidatedPaths.push(p),
    }
  );

  assert.strictEqual(res.status, 200);
  assert.strictEqual(updatedSituation, "member");
  assert.ok(nextStepCreated);
  assert.strictEqual(nextStepCreated!.title, "Inserir em um Life");
  assert.ok(revalidatedPaths.includes("/pessoas"));
  assert.ok(revalidatedPaths.includes(`/pessoas/${VISITOR_A}`));
});

// -----------------------------------------------------------------------------
// Server Actions
// -----------------------------------------------------------------------------

test("Server Action registerVisitorAction: 14. Cadastra visitante com sucesso", async () => {
  const revalidatedPaths: string[] = [];
  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => Promise.resolve({ data: [], error: null }),
      }),
      insert: (payload: Record<string, unknown>) => {
        if (table === "people") {
          return {
            select: () => ({
              single: async () => ({
                data: { id: VISITOR_A, full_name: payload.full_name, situation: "visitor" },
                error: null,
              }),
            }),
          };
        }
        return Promise.resolve({ error: null });
      },
    }),
  };

  const formData = new FormData();
  formData.set("full_name", "Thiago Mendes");
  formData.set("email", "thiago@teste.com");

  const result = await registerVisitorAction(formData, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
    revalidate: (p) => revalidatedPaths.push(p),
  });

  assert.strictEqual(result.success, true);
  assert.ok(result.visitor);
  assert.strictEqual(result.visitor.full_name, "Thiago Mendes");
  assert.ok(revalidatedPaths.includes("/pessoas"));
});

test("Server Action convertVisitorToMemberAction: 15. Converte com sucesso", async () => {
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: VISITOR_A, situation: "visitor" },
              error: null,
            }),
          }),
        }),
      }),
      update: () => ({
        eq: () => ({
          eq: () => Promise.resolve({ error: null }),
        }),
      }),
    }),
  };

  const result = await convertVisitorToMemberAction(VISITOR_A, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(result.success, true);
});
