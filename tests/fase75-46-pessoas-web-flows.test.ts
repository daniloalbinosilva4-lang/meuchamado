import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { handleGetPeople, handleCreatePerson } from "../src/app/api/pessoas/route";
import { handleGetPerson, handleUpdatePerson } from "../src/app/api/pessoas/[id]/route";

interface MockPerson {
  id: string;
  church_id: string;
  full_name: string;
  preferred_name: string | null;
  email: string | null;
  phone: string | null;
  birth_date?: string | null;
  city: string | null;
  state: string | null;
  situation: string;
  photo_url: string | null;
  created_at: string;
  updated_at: string;
}

function createPessoasMockEnvironment() {
  const churchIdAlpha = "11111111-1111-4111-8111-111111111111";
  const churchIdBeta = "22222222-2222-4222-8222-222222222222";

  const people: MockPerson[] = [
    {
      id: "aaaa1111-1111-4111-8111-111111111111",
      church_id: churchIdAlpha,
      full_name: "Ana Silva",
      preferred_name: "Aninha",
      email: "ana.silva@alpha.org",
      phone: "11988887777",
      birth_date: "1990-05-15",
      city: "São Paulo",
      state: "SP",
      situation: "member",
      photo_url: null,
      created_at: "2026-01-01T10:00:00.000Z",
      updated_at: "2026-01-01T10:00:00.000Z",
    },
    {
      id: "aaaa2222-2222-4222-8222-222222222222",
      church_id: churchIdAlpha,
      full_name: "Bruno Visitante",
      preferred_name: null,
      email: "bruno@visitante.com",
      phone: "11977776666",
      birth_date: null,
      city: "São Paulo",
      state: "SP",
      situation: "visitor",
      photo_url: null,
      created_at: "2026-01-02T10:00:00.000Z",
      updated_at: "2026-01-02T10:00:00.000Z",
    },
    {
      id: "aaaa3333-3333-4333-8333-333333333333",
      church_id: churchIdAlpha,
      full_name: "Carlos Inativo",
      preferred_name: null,
      email: "carlos@inativo.com",
      phone: null,
      birth_date: null,
      city: "Campinas",
      state: "SP",
      situation: "inactive",
      photo_url: null,
      created_at: "2026-01-03T10:00:00.000Z",
      updated_at: "2026-01-03T10:00:00.000Z",
    },
    {
      id: "bbbb1111-1111-4111-8111-111111111111",
      church_id: churchIdBeta,
      full_name: "Daniel Outra Igreja",
      preferred_name: null,
      email: "daniel@beta.org",
      phone: "21999998888",
      birth_date: null,
      city: "Rio de Janeiro",
      state: "RJ",
      situation: "member",
      photo_url: null,
      created_at: "2026-01-04T10:00:00.000Z",
      updated_at: "2026-01-04T10:00:00.000Z",
    },
  ];

  const buildClient = (overrideChurchId = churchIdAlpha) => ({
    from: (table: string) => {
      let filtered = [...people];
      let currentChurchFilter: string | null = null;
      let currentIdFilter: string | null = null;
      let currentSituationFilter: string | null = null;

      const chain: any = {
        select: (cols?: string) => chain,
        eq: (col: string, val: any) => {
          if (col === "church_id") {
            currentChurchFilter = val;
            filtered = filtered.filter((p) => p.church_id === val);
          }
          if (col === "id") {
            currentIdFilter = val;
            filtered = filtered.filter((p) => p.id === val);
          }
          if (col === "situation") {
            currentSituationFilter = val;
            filtered = filtered.filter((p) => p.situation === val);
          }
          if (col === "person_id" || col === "status") {
            // para tabelas associadas em handleGetPerson (journey, next_steps, ministry_memberships)
            return chain;
          }
          return chain;
        },
        order: (col: string, opts?: { ascending?: boolean }) => {
          filtered.sort((a: any, b: any) => (a[col] > b[col] ? 1 : -1));
          return chain;
        },
        maybeSingle: async () => {
          return { data: filtered[0] ?? null, error: null };
        },
        single: async () => {
          if (filtered.length === 0) {
            return { data: null, error: { message: "Item não encontrado." } };
          }
          return { data: filtered[0], error: null };
        },
        insert: (payload: any) => {
          const inserted: MockPerson = {
            id: `new-${Date.now()}-${Math.random().toString(36).substring(7)}`,
            church_id: payload.church_id,
            full_name: payload.full_name,
            preferred_name: payload.preferred_name ?? null,
            email: payload.email ?? null,
            phone: payload.phone ?? null,
            birth_date: payload.birth_date ?? null,
            city: payload.city ?? null,
            state: payload.state ?? null,
            situation: payload.situation ?? "active",
            photo_url: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          people.push(inserted);
          return {
            select: () => ({
              single: async () => ({ data: inserted, error: null }),
            }),
          };
        },
        update: (payload: any) => {
          return {
            eq: (c1: string, v1: any) => ({
              eq: (c2: string, v2: any) => ({
                select: () => ({
                  maybeSingle: async () => {
                    const match = people.find(
                      (p) => (c1 === "id" ? p.id === v1 : p.church_id === v1) &&
                             (c2 === "id" ? p.id === v2 : p.church_id === v2)
                    );
                    if (!match) return { data: null, error: { message: "Não encontrado" } };
                    Object.assign(match, payload);
                    return { data: match, error: null };
                  },
                }),
              }),
            }),
          };
        },
        then: (onfulfilled: any) => {
          return Promise.resolve({ data: filtered, error: null }).then(onfulfilled);
        },
      };

      return chain;
    },
  });

  return {
    churchIdAlpha,
    churchIdBeta,
    people,
    client: buildClient(),
  };
}

test("Pacote 75.46 — Gestão de Pessoas: Listagem, Filtros por Situação e Busca", async () => {
  const env = createPessoasMockEnvironment();
  const pastorContext = {
    ok: true as const,
    context: {
      userId: "pastor-uuid",
      churchId: env.churchIdAlpha,
      role: "pastor",
      churchName: "Igreja Alpha",
      isPendingApproval: false,
    },
  };

  // 1. Listar todas as pessoas da Igreja Alpha (não deve ver a da Igreja Beta)
  const reqAll = new NextRequest("http://localhost:3000/api/pessoas", {
    headers: { origin: "http://localhost:3000", host: "localhost:3000" },
  });
  const resAll = await handleGetPeople(reqAll, {
    supabaseClient: env.client as any,
    contextResult: pastorContext as any,
  });
  assert.equal(resAll.status, 200);
  const dataAll = await resAll.json();
  assert.equal(dataAll.total, 3, "Igreja Alpha tem 3 pessoas cadastradas");
  assert.ok(dataAll.people.every((p: MockPerson) => p.church_id === env.churchIdAlpha));

  // 2. Filtro estrito por situação (apenas 'visitor')
  const reqVisitor = new NextRequest("http://localhost:3000/api/pessoas?situation=visitor", {
    headers: { origin: "http://localhost:3000", host: "localhost:3000" },
  });
  const resVisitor = await handleGetPeople(reqVisitor, {
    supabaseClient: env.client as any,
    contextResult: pastorContext as any,
  });
  assert.equal(resVisitor.status, 200);
  const dataVisitor = await resVisitor.json();
  assert.equal(dataVisitor.total, 1);
  assert.equal(dataVisitor.people[0].full_name, "Bruno Visitante");

  // 3. Busca textual 'q' por e-mail ou nome
  const reqSearch = new NextRequest("http://localhost:3000/api/pessoas?q=ana.silva", {
    headers: { origin: "http://localhost:3000", host: "localhost:3000" },
  });
  const resSearch = await handleGetPeople(reqSearch, {
    supabaseClient: env.client as any,
    contextResult: pastorContext as any,
  });
  assert.equal(resSearch.status, 200);
  const dataSearch = await resSearch.json();
  assert.equal(dataSearch.total, 1);
  assert.equal(dataSearch.people[0].full_name, "Ana Silva");
});

test("Pacote 75.46 — Gestão de Pessoas: RBAC e Proteção contra Membros Comuns", async () => {
  const env = createPessoasMockEnvironment();
  const memberContext = {
    ok: true as const,
    context: {
      userId: "member-uuid",
      churchId: env.churchIdAlpha,
      role: "member",
      churchName: "Igreja Alpha",
      isPendingApproval: false,
    },
  };

  const req = new NextRequest("http://localhost:3000/api/pessoas", {
    headers: { origin: "http://localhost:3000", host: "localhost:3000" },
  });
  const res = await handleGetPeople(req, {
    supabaseClient: env.client as any,
    contextResult: memberContext as any,
  });
  assert.equal(res.status, 403, "Papel 'member' não tem permissão para visualizar lista de pessoas");
});

test("Pacote 75.46 — Gestão de Pessoas: Atualização e Arquivamento", async () => {
  const env = createPessoasMockEnvironment();
  const adminContext = {
    ok: true as const,
    context: {
      userId: "admin-uuid",
      churchId: env.churchIdAlpha,
      role: "administrator",
      churchName: "Igreja Alpha",
      isPendingApproval: false,
    },
  };

  // Atualizar para situação 'archived'
  const updateReq = new NextRequest("http://localhost:3000/api/pessoas/aaaa1111-1111-4111-8111-111111111111", {
    method: "PATCH",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      situation: "archived",
      preferred_name: "Ana S.",
    }),
  });

  const updateRes = await handleUpdatePerson(
    updateReq,
    { id: "aaaa1111-1111-4111-8111-111111111111" },
    {
      supabaseClient: env.client as any,
      contextResult: adminContext as any,
      revalidate: () => {},
    }
  );

  assert.equal(updateRes.status, 200);
  const updatedData = await updateRes.json();
  assert.equal(updatedData.person.situation, "archived");
  assert.equal(updatedData.person.preferred_name, "Ana S.");
});

test("Pacote 75.46 — Gestão de Pessoas: Isolamento Estrito Cross-Tenant no Update", async () => {
  const env = createPessoasMockEnvironment();
  const alphaPastorContext = {
    ok: true as const,
    context: {
      userId: "pastor-uuid",
      churchId: env.churchIdAlpha, // Igreja Alpha
      role: "pastor",
      churchName: "Igreja Alpha",
      isPendingApproval: false,
    },
  };

  // Tentativa do pastor de Alpha alterar pessoa da Igreja Beta (bbbb1111-1111-4111-8111-111111111111)
  const crossTenantReq = new NextRequest(
    "http://localhost:3000/api/pessoas/bbbb1111-1111-4111-8111-111111111111",
    {
      method: "PATCH",
      headers: {
        origin: "http://localhost:3000",
        host: "localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        situation: "inactive",
      }),
    }
  );

  const crossTenantRes = await handleUpdatePerson(
    crossTenantReq,
    { id: "bbbb1111-1111-4111-8111-111111111111" },
    {
      supabaseClient: env.client as any,
      contextResult: alphaPastorContext as any,
      revalidate: () => {},
    }
  );

  // Deve retornar 404 para não vazar a existência do registro em outro tenant
  assert.equal(crossTenantRes.status, 404, "Pessoa de outro tenant é invisível (404)");
});
