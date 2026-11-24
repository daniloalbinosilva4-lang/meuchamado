import test from "node:test";
import assert from "node:assert";
import type { NextRequest } from "next/server";
import type { CurrentChurchContextResult } from "@/lib/auth/require-current-church-context";
import {
  handleGetMinistries as getMinistries,
  handleCreateMinistry as postMinistry,
} from "../src/app/api/ministerios/route";
import {
  handleGetMinistry as getMinistryDetail,
  handleUpdateMinistry as patchMinistry,
  handleDeleteMinistry as deleteMinistry,
} from "../src/app/api/ministerios/[id]/route";
import {
  handleAddMember as postMinistryMember,
  handleUpdateMember as patchMinistryMember,
  handleRemoveMember as deleteMinistryMember,
} from "../src/app/api/ministerios/[id]/members/route";
import { createMinistry } from "../src/app/ministerios/actions";
import {
  addPersonToMinistry,
  changeMinistryMembershipRole,
  endMinistryMembership,
  updateMinistry,
  toggleMinistryActive,
} from "../src/app/ministerios/[id]/actions";

const CHURCH_A = "33333333-3333-3333-3333-333333333333";
const USER_A = "22222222-2222-2222-2222-222222222222";
const MINISTRY_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const PERSON_A = "44444444-4444-4444-4444-444444444444";
const MEMBERSHIP_A = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

function createMockRequest(
  url = "https://app.meuchamado.com/api/ministerios",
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
    "content-type": "application/json",
    ...(options?.headers ?? {}),
  });

  return new Request(url, {
    method,
    headers,
    body,
  }) as unknown as NextRequest;
}

function createMockContext(
  role: "owner" | "administrator" | "pastor" | "member" = "pastor",
  churchId = CHURCH_A
): CurrentChurchContextResult {
  return {
    ok: true,
    context: {
      churchId,
      role,
      userId: USER_A,
    },
  };
}

test("API /api/ministerios GET: 1. Rejeita requisição com origem divergente (403)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/ministerios", {
    headers: { origin: "https://malicious.org" },
  });
  const res = await getMinistries(req, { contextResult: createMockContext() });
  assert.strictEqual(res.status, 403);
  const data = await res.json();
  assert.strictEqual(data.message, "Origem não permitida.");
});

test("API /api/ministerios GET: 2. Rejeita sessão não autenticada (401)", async () => {
  const req = createMockRequest();
  const res = await getMinistries(req, {
    contextResult: { ok: false, reason: "unauthenticated" },
  });
  assert.strictEqual(res.status, 401);
});

test("API /api/ministerios GET: 3. Rejeita papel não autorizado (403)", async () => {
  const req = createMockRequest();
  const res = await getMinistries(req, {
    contextResult: createMockContext("member"),
  });
  assert.strictEqual(res.status, 403);
});

test("API /api/ministerios GET: 4. Retorna ministérios com contagem correta de voluntários (200)", async () => {
  const req = createMockRequest();
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            order: async () => ({
              data: [
                {
                  id: MINISTRY_A,
                  name: "Louvor",
                  description: "Equipe de música",
                  is_active: true,
                  created_at: "2026-01-01T00:00:00Z",
                  updated_at: "2026-01-01T00:00:00Z",
                },
              ],
              error: null,
            }),
          }),
          eq: async () => ({
            data: [
              { ministry_id: MINISTRY_A, role: "leader" },
              { ministry_id: MINISTRY_A, role: "member" },
              { ministry_id: MINISTRY_A, role: "member" },
            ],
            error: null,
          }),
        }),
      }),
    }),
  };

  const res = await getMinistries(req, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext("pastor"),
  });

  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.ministries.length, 1);
  assert.strictEqual(data.ministries[0].counts.total, 3);
  assert.strictEqual(data.ministries[0].counts.leaders, 1);
  assert.strictEqual(data.ministries[0].counts.members, 2);
});

test("API /api/ministerios POST: 5. Rejeita nome ausente ou vazio (400)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/ministerios", {
    method: "POST",
    body: { name: "   " },
  });
  const res = await postMinistry(req, { contextResult: createMockContext() });
  assert.strictEqual(res.status, 400);
  const data = await res.json();
  assert.strictEqual(data.message, "Informe o nome do ministério.");
});

test("API /api/ministerios POST: 6. Rejeita nome excedendo limite (400)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/ministerios", {
    method: "POST",
    body: { name: "A".repeat(121) },
  });
  const res = await postMinistry(req, { contextResult: createMockContext() });
  assert.strictEqual(res.status, 400);
  const data = await res.json();
  assert.strictEqual(data.message, "O nome do ministério é muito longo.");
});

test("API /api/ministerios POST: 7. Rejeita duplicidade de nome (409)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/ministerios", {
    method: "POST",
    body: { name: "Louvor" },
  });
  const mockSupabase = {
    from: () => ({
      insert: () => ({
        select: () => ({
          single: async () => ({
            data: null,
            error: { code: "23505", message: "Duplicate" },
          }),
        }),
      }),
    }),
  };

  const res = await postMinistry(req, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });
  assert.strictEqual(res.status, 409);
  const data = await res.json();
  assert.strictEqual(data.message, "Já existe um ministério com esse nome nesta igreja.");
});

test("API /api/ministerios POST: 8. Cria ministério com sucesso (201)", async () => {
  let revalidated = "";
  const req = createMockRequest("https://app.meuchamado.com/api/ministerios", {
    method: "POST",
    body: { name: "Acolhimento", description: "Recepção dos visitantes" },
  });
  const mockSupabase = {
    from: () => ({
      insert: (payload: Record<string, unknown>) => ({
        select: () => ({
          single: async () => ({
            data: { id: MINISTRY_A, ...payload },
            error: null,
          }),
        }),
      }),
    }),
  };

  const res = await postMinistry(req, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
    revalidate: (p) => {
      revalidated = p;
    },
  });

  assert.strictEqual(res.status, 201);
  const data = await res.json();
  assert.strictEqual(data.ministry.name, "Acolhimento");
  assert.strictEqual(revalidated, "/ministerios");
});

test("API /api/ministerios/[id] GET: 9. Rejeita ID malformado (400)", async () => {
  const req = createMockRequest();
  const res = await getMinistryDetail(
    req,
    { params: Promise.resolve({ id: "invalid-id" }) },
    { contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 400);
});

test("API /api/ministerios/[id] GET: 10. Retorna 404 se ministério não existe na igreja", async () => {
  const req = createMockRequest();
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
  const res = await getMinistryDetail(
    req,
    { params: Promise.resolve({ id: MINISTRY_A }) },
    { supabaseClient: mockSupabase, contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 404);
});

test("API /api/ministerios/[id] PATCH: 11. Atualiza dados do ministério (200)", async () => {
  const revalidatedPaths: string[] = [];
  const req = createMockRequest("https://app.meuchamado.com/api/ministerios/" + MINISTRY_A, {
    method: "PATCH",
    body: { name: "Louvor e Adoração", is_active: false },
  });
  const mockSupabase = {
    from: () => ({
      update: (payload: Record<string, unknown>) => ({
        eq: () => ({
          eq: () => ({
            select: () => ({
              maybeSingle: async () => ({
                data: { id: MINISTRY_A, ...payload },
                error: null,
              }),
            }),
          }),
        }),
      }),
    }),
  };

  const res = await patchMinistry(
    req,
    { params: Promise.resolve({ id: MINISTRY_A }) },
    {
      supabaseClient: mockSupabase,
      contextResult: createMockContext(),
      revalidate: (p) => revalidatedPaths.push(p),
    }
  );

  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.ministry.name, "Louvor e Adoração");
  assert.strictEqual(data.ministry.is_active, false);
  assert.ok(revalidatedPaths.includes("/ministerios"));
});

test("API /api/ministerios/[id] DELETE: 12. Inativa ministério (200)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/ministerios/" + MINISTRY_A, {
    method: "DELETE",
  });
  const mockSupabase = {
    from: () => ({
      update: () => ({
        eq: () => ({
          eq: () => ({
            select: () => ({
              maybeSingle: async () => ({ data: { id: MINISTRY_A }, error: null }),
            }),
          }),
        }),
      }),
    }),
  };

  const res = await deleteMinistry(
    req,
    { params: Promise.resolve({ id: MINISTRY_A }) },
    { supabaseClient: mockSupabase, contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.message, "Ministério inativado com sucesso.");
});

test("API /api/ministerios/[id]/members POST: 13. Rejeita vinculação em ministério inativo (400)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/ministerios/" + MINISTRY_A + "/members", {
    method: "POST",
    body: { personId: PERSON_A, role: "member" },
  });
  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => {
              if (table === "ministries") return { data: { id: MINISTRY_A, is_active: false }, error: null };
              return { data: { id: PERSON_A, situation: "active" }, error: null };
            },
          }),
        }),
      }),
    }),
  };

  const res = await postMinistryMember(
    req,
    { params: Promise.resolve({ id: MINISTRY_A }) },
    { supabaseClient: mockSupabase, contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 400);
  const data = await res.json();
  assert.strictEqual(data.message, "Não é possível vincular pessoas a um ministério inativo.");
});

test("API /api/ministerios/[id]/members POST: 14. Rejeita vinculação de pessoa arquivada (400)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/ministerios/" + MINISTRY_A + "/members", {
    method: "POST",
    body: { personId: PERSON_A, role: "member" },
  });
  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => {
              if (table === "ministries") return { data: { id: MINISTRY_A, is_active: true }, error: null };
              return { data: { id: PERSON_A, situation: "archived" }, error: null };
            },
          }),
        }),
      }),
    }),
  };

  const res = await postMinistryMember(
    req,
    { params: Promise.resolve({ id: MINISTRY_A }) },
    { supabaseClient: mockSupabase, contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 400);
  const data = await res.json();
  assert.strictEqual(data.message, "Pessoas arquivadas não podem ser vinculadas a ministérios.");
});

test("API /api/ministerios/[id]/members POST: 15. Rejeita vínculo duplicado ativo (409)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/ministerios/" + MINISTRY_A + "/members", {
    method: "POST",
    body: { personId: PERSON_A, role: "member" },
  });
  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => {
              if (table === "ministries") return { data: { id: MINISTRY_A, is_active: true }, error: null };
              if (table === "people") return { data: { id: PERSON_A, situation: "active" }, error: null };
              return { data: null, error: null };
            },
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { id: MEMBERSHIP_A }, error: null }),
              }),
            }),
          }),
        }),
      }),
    }),
  };

  const res = await postMinistryMember(
    req,
    { params: Promise.resolve({ id: MINISTRY_A }) },
    { supabaseClient: mockSupabase, contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 409);
  const data = await res.json();
  assert.strictEqual(data.message, "A pessoa já possui um vínculo ativo neste ministério.");
});

test("API /api/ministerios/[id]/members POST: 16. Vincula pessoa com sucesso (201)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/ministerios/" + MINISTRY_A + "/members", {
    method: "POST",
    body: { personId: PERSON_A, role: "leader" },
  });
  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => {
              if (table === "ministries") return { data: { id: MINISTRY_A, is_active: true }, error: null };
              if (table === "people") return { data: { id: PERSON_A, situation: "active" }, error: null };
              return { data: null, error: null };
            },
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        }),
      }),
      insert: (payload: Record<string, unknown>) => ({
        select: () => ({
          single: async () => ({
            data: { id: MEMBERSHIP_A, ...payload },
            error: null,
          }),
        }),
      }),
    }),
  };

  const res = await postMinistryMember(
    req,
    { params: Promise.resolve({ id: MINISTRY_A }) },
    { supabaseClient: mockSupabase, contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 201);
  const data = await res.json();
  assert.strictEqual(data.membership.role, "leader");
});

test("API /api/ministerios/[id]/members PATCH: 17. Altera papel do membro (200)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/ministerios/" + MINISTRY_A + "/members", {
    method: "PATCH",
    body: { membershipId: MEMBERSHIP_A, role: "leader" },
  });
  const mockSupabase = {
    from: () => ({
      update: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  maybeSingle: async () => ({
                    data: { id: MEMBERSHIP_A, role: "leader", status: "active" },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
    }),
  };

  const res = await patchMinistryMember(
    req,
    { params: Promise.resolve({ id: MINISTRY_A }) },
    { supabaseClient: mockSupabase, contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.membership.role, "leader");
});

test("API /api/ministerios/[id]/members DELETE: 18. Encerra vínculo com sucesso (200)", async () => {
  const req = createMockRequest("https://app.meuchamado.com/api/ministerios/" + MINISTRY_A + "/members", {
    method: "DELETE",
    body: { membershipId: MEMBERSHIP_A },
  });
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: MEMBERSHIP_A, status: "active", joined_at: "2026-01-01T00:00:00Z" },
                error: null,
              }),
            }),
          }),
        }),
      }),
      update: () => ({
        eq: () => ({
          eq: async () => ({ error: null }),
        }),
      }),
    }),
  };

  const res = await deleteMinistryMember(
    req,
    { params: Promise.resolve({ id: MINISTRY_A }) },
    { supabaseClient: mockSupabase, contextResult: createMockContext() }
  );
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.message, "Participação encerrada com sucesso.");
});

test("Server Action createMinistry: 19. Valida permissão e cria ministério", async () => {
  const formData = new FormData();
  formData.append("name", "Diaconia");
  formData.append("description", "Suporte aos membros");

  const mockSupabase = {
    from: () => ({
      insert: async () => ({ error: null }),
    }),
  };

  const result = await createMinistry(formData, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext("pastor"),
    revalidate: () => {},
  });

  assert.strictEqual(result.success, true);
});

test("Server Action addPersonToMinistry: 20. Impede vinculação de pessoa arquivada", async () => {
  const mockSupabase = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => {
              if (table === "ministries") return { data: { id: MINISTRY_A, is_active: true }, error: null };
              return { data: { id: PERSON_A, situation: "archived" }, error: null };
            },
          }),
        }),
      }),
    }),
  };

  const result = await addPersonToMinistry(MINISTRY_A, PERSON_A, "member", {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(result.error, "Pessoas arquivadas não podem ser vinculadas a ministérios.");
});

test("Server Action endMinistryMembership: 21. Idempotência ao encerrar vínculo já inativo", async () => {
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: MEMBERSHIP_A, ministry_id: MINISTRY_A, status: "inactive", joined_at: "2026-01-01" },
              error: null,
            }),
          }),
        }),
      }),
    }),
  };

  const result = await endMinistryMembership(MEMBERSHIP_A, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(result.success, true);
});

test("Server Action changeMinistryMembershipRole: 22. Atualiza função do voluntário com sucesso", async () => {
  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: MEMBERSHIP_A, ministry_id: MINISTRY_A },
                error: null,
              }),
            }),
          }),
        }),
      }),
      update: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: async () => ({
                  data: { id: MEMBERSHIP_A },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
    }),
  };

  const result = await changeMinistryMembershipRole(MEMBERSHIP_A, "leader", {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(result.success, true);
});

test("Server Action updateMinistry: 23. Atualiza dados do ministério com sucesso", async () => {
  let updatedPayload: Record<string, unknown> | null = null;
  const revalidatedPaths: string[] = [];

  const mockSupabase = {
    from: () => ({
      update: (payload: Record<string, unknown>) => {
        updatedPayload = payload;
        return {
          eq: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      },
    }),
  };

  const result = await updateMinistry(
    MINISTRY_A,
    { name: "Ministério de Louvor Renovado", description: "Nova descrição" },
    {
      supabaseClient: mockSupabase,
      contextResult: createMockContext(),
      revalidate: (p) => revalidatedPaths.push(p),
    }
  );

  assert.strictEqual(result.success, true);
  assert.strictEqual(updatedPayload?.["name"], "Ministério de Louvor Renovado");
  assert.strictEqual(revalidatedPaths.includes("/ministerios"), true);
});

test("Server Action toggleMinistryActive: 24. Alterna estado ativo/inativo do ministério", async () => {
  let updatedPayload: Record<string, unknown> | null = null;

  const mockSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: MINISTRY_A, is_active: true },
              error: null,
            }),
          }),
        }),
      }),
      update: (payload: Record<string, unknown>) => {
        updatedPayload = payload;
        return {
          eq: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      },
    }),
  };

  const result = await toggleMinistryActive(MINISTRY_A, {
    supabaseClient: mockSupabase,
    contextResult: createMockContext(),
  });

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.isActive, false);
  assert.strictEqual(updatedPayload?.["is_active"], false);
});


