import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { handleConvertVisitorToMember } from "../src/app/api/visitantes/[id]/converter/route";
import { handleAssignResponsible } from "../src/app/api/journey/responsible/route";
import { handleSelectChurch } from "../src/app/api/auth/select-church/route";
import { updatePerson, archivePerson } from "../src/app/pessoas/actions";
import { executePrepareLogic, executeDeleteLogic } from "../src/app/api/pessoas/[id]/photo/logic";
import { handleCreatePerson } from "../src/app/api/pessoas/route";
import { handleUpdatePerson } from "../src/app/api/pessoas/[id]/route";

const CHURCH_A = "11111111-1111-4111-8111-111111111111";
const CHURCH_B = "22222222-2222-4222-8222-222222222222";

const USER_A = "aaaa1111-1111-4111-8111-111111111111";

const CONTEXT_CHURCH_A = {
  ok: true as const,
  context: {
    authUserId: USER_A,
    churchId: CHURCH_A,
    membershipId: "mem-a-pastor",
    personId: "person-a-pastor",
    role: "pastor",
    displayName: "Pastor da Igreja A",
  },
};

type ChainableMock = {
  eq: (col: string, val: unknown) => ChainableMock;
  in: (col: string, val: unknown) => ChainableMock;
  order: () => ChainableMock;
  select: () => ChainableMock;
  single: () => Promise<{ data: unknown; error: unknown }>;
  maybeSingle: () => Promise<{ data: unknown; error: unknown }>;
};

function createChainMock(resolvedData: unknown = null, error: unknown = null): ChainableMock {
  const m: ChainableMock = {
    eq: () => m,
    in: () => m,
    order: () => m,
    select: () => m,
    single: async () => ({ data: resolvedData, error }),
    maybeSingle: async () => ({ data: resolvedData, error }),
  };
  return m;
}

// -----------------------------------------------------------------------------
// 1. Visitantes: Conversão de pessoa pertencente a outro tenant (Anti-enumeração 404)
// -----------------------------------------------------------------------------
test("Fase 37 - Negativo Multi-Tenant: 1. Rejeita conversão de visitante da Igreja B com 404", async () => {
  const visitorFromChurchB = "33333333-3333-4333-8333-333333333333";
  const req = new NextRequest(`https://www.meuchamado.org/api/visitantes/${visitorFromChurchB}/converter`, {
    method: "POST",
    headers: {
      origin: "https://www.meuchamado.org",
      host: "www.meuchamado.org",
    },
  });

  const mockSupabase = {
    from: (table: string) => {
      if (table === "people") {
        return {
          select: () => createChainMock(null),
        };
      }
      return {
        select: () => createChainMock(null),
        update: () => createChainMock(null),
        insert: () => createChainMock(null),
      };
    },
  };

  const res = await handleConvertVisitorToMember(
    req,
    { params: Promise.resolve({ id: visitorFromChurchB }) },
    {
      supabaseClient: mockSupabase as never,
      contextResult: CONTEXT_CHURCH_A,
    }
  );

  assert.strictEqual(res.status, 404, "Tentativa de converter pessoa de outro tenant deve responder 404");
  const json = await res.json();
  assert.strictEqual(json.message, "Visitante não encontrado nesta igreja.");
});

// -----------------------------------------------------------------------------
// 2. Pessoas: Edição de dados de membro de outro tenant
// -----------------------------------------------------------------------------
test("Fase 37 - Negativo Multi-Tenant: 2. Bloqueia updatePerson para registro da Igreja B", async () => {
  const personFromChurchB = "44444444-4444-4444-8444-444444444444";
  const formData = new FormData();
  formData.append("full_name", "Nome Alterado Maliciosamente");

  const mockSupabase = {
    from: (table: string) => {
      if (table === "people") {
        return {
          select: () => createChainMock(null),
          update: () => createChainMock(null),
        };
      }
      return {
        select: () => createChainMock(null),
      };
    },
  };

  const result = await updatePerson(personFromChurchB, formData, {
    supabaseClient: mockSupabase as never,
    contextResult: CONTEXT_CHURCH_A,
  });

  assert.strictEqual(result.error, "Pessoa não encontrada nesta igreja.");
});

// -----------------------------------------------------------------------------
// 3. Pessoas: Arquivamento de registro de outro tenant
// -----------------------------------------------------------------------------
test("Fase 37 - Negativo Multi-Tenant: 3. Bloqueia archivePerson para registro da Igreja B", async () => {
  const personFromChurchB = "44444444-4444-4444-8444-444444444444";

  const mockSupabase = {
    from: (table: string) => {
      if (table === "people") {
        return {
          select: () => createChainMock(null),
          update: () => createChainMock(null),
        };
      }
      return {
        select: () => createChainMock(null),
      };
    },
  };

  const result = await archivePerson(personFromChurchB, {
    supabaseClient: mockSupabase as never,
    contextResult: CONTEXT_CHURCH_A,
  });

  assert.strictEqual(result.error, "Pessoa não encontrada nesta igreja.");
});

// -----------------------------------------------------------------------------
// 4. Jornadas: Atribuição de responsável pertencente a outro tenant
// -----------------------------------------------------------------------------
test("Fase 37 - Negativo Multi-Tenant: 4. Bloqueia atribuição de responsável de outra congregação", async () => {
  const journeyId = "55555555-5555-4555-8555-555555555555";
  const foreignLeaderId = "66666666-6666-4666-8666-666666666666";

  const req = new NextRequest("https://www.meuchamado.org/api/journey/responsible", {
    method: "POST",
    headers: {
      origin: "https://www.meuchamado.org",
      host: "www.meuchamado.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      personJourneyId: journeyId,
      responsiblePersonId: foreignLeaderId,
    }),
  });

  const mockSupabase = {
    rpc: async (name: string) => {
      if (name === "assign_journey_responsible") {
        return {
          data: null,
          error: { message: "O líder selecionado não está disponível para esta igreja." },
        };
      }
      return { data: null, error: { message: "Função desconhecida" } };
    },
  };

  const res = await handleAssignResponsible(req, {
    supabaseClient: mockSupabase as never,
    contextResult: CONTEXT_CHURCH_A,
  });

  assert.strictEqual(res.status, 400);
  const json = await res.json();
  assert.strictEqual(json.message, "O líder selecionado não está disponível para esta igreja.");
});

// -----------------------------------------------------------------------------
// 5. Fotos de Perfil: Bloqueia upload para pessoa de outro tenant
// -----------------------------------------------------------------------------
test("Fase 37 - Negativo Multi-Tenant: 5. Bloqueia preparação de upload de foto cross-tenant", async () => {
  const foreignPersonId = "77777777-7777-4777-8777-777777777777";
  const mockReq = {
    json: async () => ({ ext: "jpg" }),
    headers: {
      get: (h: string) => (h === "origin" ? "https://www.meuchamado.org" : "www.meuchamado.org"),
    },
  };

  const mockSupabase = {
    rpc: async (name: string) => {
      if (name === "prepare_profile_photo_upload") {
        return {
          data: null,
          error: { message: "A pessoa informada não pertence à congregação ativa." },
        };
      }
      return { data: null, error: null };
    },
  };

  const res = await executePrepareLogic(
    mockReq,
    { id: foreignPersonId },
    mockSupabase as never,
    CONTEXT_CHURCH_A
  );

  assert.strictEqual(res.status, 400);
  const json = await res.json();
  assert.strictEqual(json.message, "A pessoa informada não pertence à congregação ativa.");
});

// -----------------------------------------------------------------------------
// 6. Fotos de Perfil: Bloqueia exclusão de foto com caminho de outro tenant
// -----------------------------------------------------------------------------
test("Fase 37 - Negativo Multi-Tenant: 6. Bloqueia deleção de foto pertencente a outro tenant (Path Injection)", async () => {
  const localPersonId = "88888888-8888-4888-8888-888888888888";
  // Caminho apontando para a pasta da Igreja B em vez da Igreja A
  const maliciousPhotoUrl = `${CHURCH_B}/${localPersonId}/44444444-4444-4444-4444-444444444444.jpg`;

  const mockReq = {
    json: async () => ({ expectedPhotoUrl: maliciousPhotoUrl }),
    headers: {
      get: (h: string) => (h === "origin" ? "https://www.meuchamado.org" : "www.meuchamado.org"),
    },
  };

  const res = await executeDeleteLogic(
    mockReq,
    { id: localPersonId },
    {} as never,
    CONTEXT_CHURCH_A
  );

  assert.strictEqual(res.status, 400, "Deve rejeitar tentativa de apagar arquivo de outro tenant");
  const json = await res.json();
  assert.strictEqual(json.message, "Caminho da foto esperada inválido ou não pertence a esta pessoa.");
});

// -----------------------------------------------------------------------------
// 7. Seleção de Igreja: Bloqueia seleção de congregação sem vínculo aceito (403)
// -----------------------------------------------------------------------------
test("Fase 37 - Negativo Multi-Tenant: 7. Bloqueia troca para Igreja B se usuário não tiver vínculo ativo", async () => {
  const req = new NextRequest("https://www.meuchamado.org/api/auth/select-church", {
    method: "POST",
    headers: {
      origin: "https://www.meuchamado.org",
      host: "www.meuchamado.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({ churchId: CHURCH_B }),
  });

  const mockSupabase = {
    auth: {
      getUser: async () => ({
        data: { user: { id: USER_A } },
        error: null,
      }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { status: "active" }, error: null }),
          eq: () => ({
            eq: () => ({
              not: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        }),
      }),
    }),
  };

  const res = await handleSelectChurch(req, { supabaseClient: mockSupabase as never });
  assert.strictEqual(res.status, 403, "Sem membership ativa na Igreja B deve responder 403");
  const json = await res.json();
  assert.strictEqual(json.error, "Acesso não autorizado para esta igreja.");
});

// -----------------------------------------------------------------------------
// 8. Pessoas POST: Força church_id da congregação ativa mesmo com injeção de tenant
// -----------------------------------------------------------------------------
test("Fase 43 - Negativo Multi-Tenant: 8. Força church_id da congregação ativa no cadastro de pessoa", async () => {
  let capturedPayload: Record<string, unknown> | null = null;
  const req = new NextRequest("https://www.meuchamado.org/api/pessoas", {
    method: "POST",
    headers: {
      origin: "https://www.meuchamado.org",
      host: "www.meuchamado.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      full_name: "Tentativa Injeção Cross-Tenant",
      church_id: CHURCH_B, // Tentativa maliciosa de gravar na Igreja B
      situation: "active",
    }),
  });

  const mockAdminClient = {
    from: (table: string) => ({
      insert: (payload: Record<string, unknown>) => {
        if (table === "people") {
          capturedPayload = payload;
          return {
            select: () => ({
              single: async () => ({
                data: { id: "new-p-1", ...payload },
                error: null,
              }),
            }),
          };
        }
        return { select: () => ({ single: async () => ({ data: null, error: null }) }) };
      },
    }),
  };

  const res = await handleCreatePerson(req, {
    contextResult: CONTEXT_CHURCH_A,
    adminSupabaseClient: mockAdminClient as never,
    revalidate: () => {},
  });

  assert.strictEqual(res.status, 201);
  assert.ok(capturedPayload);
  assert.strictEqual(
    capturedPayload!.church_id,
    CHURCH_A,
    "O backend deve forçar o church_id do contexto seguro (Igreja A) e ignorar o payload injetado"
  );
});

// -----------------------------------------------------------------------------
// 9. Pessoas PATCH: Rejeita edição de pessoa de outro tenant com 404 (Anti-enumeração)
// -----------------------------------------------------------------------------
test("Fase 43 - Negativo Multi-Tenant: 9. Rejeita edição de pessoa pertencente a outro tenant com 404", async () => {
  const foreignPersonId = "99999999-9999-4999-8999-999999999999";
  const req = new NextRequest(`https://www.meuchamado.org/api/pessoas/${foreignPersonId}`, {
    method: "PATCH",
    headers: {
      origin: "https://www.meuchamado.org",
      host: "www.meuchamado.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      full_name: "Nome Alterado Malicioso",
    }),
  });

  // Mock do supabase client: busca por id e church_id da Igreja A retorna nulo (pois pessoa pertence à Igreja B)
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
    { id: foreignPersonId },
    {
      contextResult: CONTEXT_CHURCH_A,
      supabaseClient: mockSupabase as never,
      revalidate: () => {},
    }
  );

  assert.strictEqual(res.status, 404, "Pessoa de outro tenant deve responder 404 anti-enumeração");
  const json = await res.json();
  assert.strictEqual(json.message, "Pessoa não encontrada para atualização.");
});

