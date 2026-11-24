import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { handleGetPerson } from "../src/app/api/pessoas/[id]/route";

test("Pacote 75.47 — Perfil 360°: Agregação Completa de Cadastro, Jornada, Próximos Passos e Ministérios", async () => {
  const churchId = "11111111-7524-0001-0001-000000000001";
  const personId = "aaaa1111-1111-4111-8111-111111111111";

  const pastorContext = {
    ok: true as const,
    context: {
      userId: "pastor-uuid",
      churchId,
      role: "pastor",
      churchName: "Igreja Esperança Viva",
      isPendingApproval: false,
    },
  };

  // Mock de Supabase com dados correlacionados 360°
  const mockSupabase = {
    from: (table: string) => {
      const chain: any = {
        select: (cols?: string) => chain,
        eq: (col: string, val: any) => chain,
        maybeSingle: async () => {
          if (table === "people") {
            return {
              data: {
                id: personId,
                church_id: churchId,
                full_name: "Mariana Souza",
                preferred_name: "Mari",
                email: "mariana@esperanca.org",
                phone: "11988880001",
                birth_date: "1995-04-12",
                city: "São Paulo",
                state: "SP",
                situation: "member",
                origin: "manual",
                created_at: "2026-01-01T10:00:00Z",
                updated_at: "2026-01-01T10:00:00Z",
              },
              error: null,
            };
          }
          if (table === "person_journeys") {
            return {
              data: {
                id: "journey-uuid-1",
                status: "in_progress",
                progress_percent: 60,
                current_milestone_id: "milestone-descoberta-dons",
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        then: (onfulfilled: any) => {
          if (table === "next_steps") {
            return Promise.resolve({
              data: [
                {
                  id: "step-1",
                  title: "Acompanhamento de Integração",
                  priority: "high",
                  status: "pending",
                  due_at: "2026-11-05T18:00:00Z",
                  created_at: "2026-10-25T10:00:00Z",
                },
                {
                  id: "step-2",
                  title: "Agendar Teste de Dons",
                  priority: "medium",
                  status: "completed",
                  due_at: null,
                  created_at: "2026-10-20T10:00:00Z",
                },
              ],
              error: null,
            }).then(onfulfilled);
          }
          if (table === "ministry_memberships") {
            return Promise.resolve({
              data: [
                {
                  id: "mm-1",
                  ministry_id: "min-louvor",
                  role: "volunteer",
                  status: "active",
                  joined_at: "2026-02-01",
                  ministries: { name: "Ministério de Louvor", is_active: true },
                },
              ],
              error: null,
            }).then(onfulfilled);
          }
          return Promise.resolve({ data: [], error: null }).then(onfulfilled);
        },
      };
      return chain;
    },
  };

  const req = new NextRequest(`http://localhost:3000/api/pessoas/${personId}`, {
    headers: { origin: "http://localhost:3000", host: "localhost:3000" },
  });

  const res = await handleGetPerson(req, { id: personId }, {
    supabaseClient: mockSupabase as any,
    contextResult: pastorContext as any,
  });

  assert.equal(res.status, 200);
  const data = await res.json();

  // Validações da visão 360°
  assert.equal(data.person.id, personId);
  assert.equal(data.person.full_name, "Mariana Souza");
  assert.equal(data.person.situation, "member");

  // Jornada ministerial
  assert.ok(data.journey);
  assert.equal(data.journey.status, "in_progress");
  assert.equal(data.journey.progress_percent, 60);

  // Próximos passos ativos (apenas 'pending' ou 'in_progress')
  assert.equal(data.activeNextStepsCount, 1);
  assert.equal(data.activeNextSteps[0].title, "Acompanhamento de Integração");
  assert.equal(data.activeNextSteps[0].priority, "high");

  // Ministérios ativos
  assert.equal(data.activeMinistries.length, 1);
  assert.equal(data.activeMinistries[0].ministries.name, "Ministério de Louvor");
});

test("Pacote 75.47 — Perfil 360°: Bloqueio Rigoroso de Acesso por Membro Comum", async () => {
  const churchId = "11111111-7524-0001-0001-000000000001";
  const personId = "aaaa1111-1111-4111-8111-111111111111";

  const memberContext = {
    ok: true as const,
    context: {
      userId: "member-uuid",
      churchId,
      role: "member", // Membro comum sem privilégio pastoral/administrativo
      churchName: "Igreja Esperança Viva",
      isPendingApproval: false,
    },
  };

  const req = new NextRequest(`http://localhost:3000/api/pessoas/${personId}`, {
    headers: { origin: "http://localhost:3000", host: "localhost:3000" },
  });

  const res = await handleGetPerson(req, { id: personId }, {
    supabaseClient: {} as any,
    contextResult: memberContext as any,
  });

  assert.equal(res.status, 403, "Membro comum recebe HTTP 403 Forbidden");
  const data = await res.json();
  assert.ok(data.message.includes("permissão"));
});

test("Pacote 75.47 — Perfil 360°: Isolamento de Tenant Retorna 404 para Registro de Outra Igreja", async () => {
  const churchIdAlpha = "11111111-7524-0001-0001-000000000001";
  const personIdFromBeta = "bbbb2222-2222-4222-8222-222222222222";

  const pastorContextAlpha = {
    ok: true as const,
    context: {
      userId: "pastor-uuid",
      churchId: churchIdAlpha,
      role: "pastor",
      churchName: "Igreja Esperança Viva",
      isPendingApproval: false,
    },
  };

  // Mock retorna null quando filtrado por church_id de Alpha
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

  const req = new NextRequest(`http://localhost:3000/api/pessoas/${personIdFromBeta}`, {
    headers: { origin: "http://localhost:3000", host: "localhost:3000" },
  });

  const res = await handleGetPerson(req, { id: personIdFromBeta }, {
    supabaseClient: mockSupabase as any,
    contextResult: pastorContextAlpha as any,
  });

  assert.equal(res.status, 404, "Pessoa de outro tenant é invisível (404)");
});
