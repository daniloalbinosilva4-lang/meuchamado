import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { handleSelectChurch, handleDeleteActiveChurch } from "../src/app/api/auth/select-church/route";
import { handleGetPeople, handleCreatePerson } from "../src/app/api/pessoas/route";
import { handleCreateNextStep } from "../src/app/api/next-steps/route";
import { ACTIVE_CHURCH_COOKIE } from "../src/lib/auth/active-church-cookie";

/**
 * PACOTE 75.45 — TESTE DE INTEGRAÇÃO REAL DE FLUXOS WEB (IN-MEMORY TEST HARNESS)
 *
 * Exercita o fluxo completo de um líder/pastor:
 * 1. Autenticação e Seleção de Igreja (Cookie mc_active_church gravado)
 * 2. Consulta de Pessoas no tenant ativo
 * 3. Criação de nova Pessoa com validações
 * 4. Atribuição de Próximo Passo com prioridade canônica e idempotência
 * 5. Logout com expurgo de sessão e limpeza de cookies
 */

const CHURCH_ALPHA = "11111111-1111-4111-8111-111111111111";
const USER_PASTOR = "user-pastor-uuid";

// Banco de dados em memória para teste fiel de integração
function createInMemoryIntegrationDatabase() {
  const state = {
    users: [{ id: USER_PASTOR, email: "pastor@alpha.org" }],
    profiles: [{ auth_user_id: USER_PASTOR, status: "active", display_name: "Pastor João" }],
    churches: [{ id: CHURCH_ALPHA, name: "Igreja Alpha", small_group_term: "Life" }],
    memberships: [
      {
        id: "mem-pastor-alpha",
        auth_user_id: USER_PASTOR,
        church_id: CHURCH_ALPHA,
        role: "pastor",
        status: "active",
        is_primary: true,
        accepted_at: "2026-01-01T00:00:00Z",
      },
    ],
    people: [] as Array<{
      id: string;
      church_id: string;
      full_name: string;
      email: string | null;
      situation: string;
    }>,
    nextSteps: [] as Array<{
      id: string;
      church_id: string;
      person_id: string;
      title: string;
      priority: string;
      status: string;
      client_request_id?: string | null;
    }>,
  };

  const client = {
    auth: {
      getUser: async () => ({
        data: { user: { id: USER_PASTOR } },
        error: null,
      }),
    },
    from: (table: string) => {
      if (table === "user_profiles") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({
              maybeSingle: async () => {
                const found = state.profiles.find((p) => p.auth_user_id === val);
                return { data: found ?? null, error: null };
              },
            }),
          }),
        };
      }

      if (table === "church_memberships") {
        return {
          select: () => ({
            eq: (_c1: string, v1: string) => ({
              eq: (_c2: string, v2: string) => ({
                eq: (_c3: string, v3: string) => ({
                  not: () => ({
                    maybeSingle: async () => {
                      const found = state.memberships.find(
                        (m) => m.auth_user_id === v1 && m.church_id === v2 && m.status === v3
                      );
                      return { data: found ?? null, error: null };
                    },
                  }),
                }),
              }),
            }),
          }),
        };
      }

      if (table === "people") {
        return {
          select: () => {
            let filteredChurch = "";
            let filteredSituation: string | null = null;
            const chain = {
              eq: (col: string, val: string) => {
                if (col === "church_id") filteredChurch = val;
                if (col === "situation") filteredSituation = val;
                return chain;
              },
              order: () => Promise.resolve({
                data: state.people.filter((p) => {
                  const matchChurch = !filteredChurch || p.church_id === filteredChurch;
                  const matchSituation = !filteredSituation || p.situation === filteredSituation;
                  return matchChurch && matchSituation;
                }),
                error: null,
              }),
            };
            return chain;
          },
          insert: (payload: any) => ({
            select: () => ({
              single: async () => {
                const newPerson = {
                  id: "55555555-5555-4555-8555-555555555555",
                  church_id: payload.church_id,
                  full_name: payload.full_name,
                  email: payload.email ?? null,
                  situation: payload.situation ?? "active",
                };
                state.people.push(newPerson);
                return { data: newPerson, error: null };
              },
            }),
          }),
        };
      }

      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      };
    },
    rpc: async (fn: string, params: any) => {
      if (fn === "create_manual_next_step_v2" || fn === "create_manual_next_step") {
        // Verificar idempotência
        const clientReqId = params.client_request_id || params.p_client_request_id;
        if (clientReqId) {
          const existing = state.nextSteps.find((s) => s.client_request_id === clientReqId);
          if (existing) {
            return {
              data: [{ next_step_id: existing.id, person_id: existing.person_id, title: existing.title, is_new: false }],
              error: null,
            };
          }
        }

        const newStep = {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          church_id: "11111111-1111-4111-8111-111111111111",
          person_id: params.target_person_id || params.p_person_id,
          title: params.step_title || params.p_title,
          priority: params.step_priority ?? params.p_priority ?? "medium",
          status: "pending",
          client_request_id: clientReqId,
        };
        state.nextSteps.push(newStep);

        return {
          data: [{ next_step_id: newStep.id, person_id: newStep.person_id, title: newStep.title, is_new: true }],
          error: null,
        };
      }

      return { data: null, error: null };
    },
  };

  return { state, client };
}

test("Pacote 75.45 — Fluxo Real Integrado: Seleção de Igreja -> Pessoas -> Próximo Passo -> Logout", async () => {
  const { state, client } = createInMemoryIntegrationDatabase();

  // ETAPA 1: Seleção de Igreja (Login / Context Switch)
  const selectReq = new NextRequest("http://localhost:3000/api/auth/select-church", {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "content-type": "application/json",
    },
    body: JSON.stringify({ churchId: CHURCH_ALPHA }),
  });

  const selectRes = await handleSelectChurch(selectReq, { supabaseClient: client as any });
  assert.equal(selectRes.status, 200);
  const selectData = await selectRes.json();
  assert.equal(selectData.ok, true);
  assert.equal(selectData.churchId, CHURCH_ALPHA);
  assert.equal(selectData.role, "pastor");

  const setCookie = selectRes.headers.get("set-cookie");
  assert.ok(setCookie?.includes(ACTIVE_CHURCH_COOKIE));

  // Contexto mock autenticado na Igreja Alpha
  const churchContext = {
    ok: true as const,
    context: {
      authUserId: USER_PASTOR,
      churchId: CHURCH_ALPHA,
      membershipId: "mem-pastor-alpha",
      personId: null,
      role: "pastor",
      displayName: "Pastor João",
    },
  };

  // ETAPA 2: Consulta inicial de pessoas (Lista vazia inicialmente)
  const listReq1 = new NextRequest("http://localhost:3000/api/pessoas", {
    method: "GET",
    headers: { origin: "http://localhost:3000", host: "localhost:3000" },
  });
  const listRes1 = await handleGetPeople(listReq1, {
    supabaseClient: client as any,
    contextResult: churchContext as any,
  });
  assert.equal(listRes1.status, 200);
  const listData1 = await listRes1.json();
  assert.equal(listData1.total, 0);

  // ETAPA 3: Cadastro de nova pessoa no tenant
  const createPersonReq = new NextRequest("http://localhost:3000/api/pessoas", {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      full_name: "Carlos Teste Integrado",
      email: "carlos@alpha.org",
      situation: "active",
    }),
  });
  const createPersonRes = await handleCreatePerson(createPersonReq, {
    adminSupabaseClient: client as any,
    contextResult: churchContext as any,
  });
  assert.equal(createPersonRes.status, 201);
  const createdPersonData = await createPersonRes.json();
  const createdPersonId = createdPersonData.person.id;
  assert.ok(createdPersonId);
  assert.equal(createdPersonData.person.full_name, "Carlos Teste Integrado");

  // ETAPA 4: Consulta de pessoas reflete o novo cadastro (total 1)
  const listRes2 = await handleGetPeople(listReq1, {
    supabaseClient: client as any,
    contextResult: churchContext as any,
  });
  const listData2 = await listRes2.json();
  assert.equal(listData2.total, 1);
  assert.equal(listData2.people[0].full_name, "Carlos Teste Integrado");

  // ETAPA 5: Criação de Próximo Passo pastoral para a pessoa cadastrada
  const nextStepReq = new NextRequest("http://localhost:3000/api/next-steps", {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      personId: createdPersonId,
      title: "Primeiro Contato Pastoral",
      priority: "high",
      clientRequestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    }),
  });
  const nextStepRes = await handleCreateNextStep(nextStepReq, {
    supabaseClient: client as any,
    contextResult: churchContext as any,
    revalidate: () => {},
  });
  assert.equal(nextStepRes.status, 201);
  const stepData = await nextStepRes.json();
  assert.ok(stepData.nextStepId);
  assert.equal(stepData.created, true);

  // ETAPA 6: Idempotência sob duplicidade de requisição com mesmo clientRequestId
  const nextStepDupeReq = new NextRequest("http://localhost:3000/api/next-steps", {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      personId: createdPersonId,
      title: "Primeiro Contato Pastoral",
      priority: "high",
      clientRequestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    }),
  });
  const nextStepDupeRes = await handleCreateNextStep(nextStepDupeReq, {
    supabaseClient: client as any,
    contextResult: churchContext as any,
    revalidate: () => {},
  });
  assert.equal(nextStepDupeRes.status, 201);
  const dupeData = await nextStepDupeRes.json();
  assert.equal(dupeData.nextStepId, stepData.nextStepId);
  assert.equal(state.nextSteps.length, 1, "Requisição repetida não cria duplicata no banco");

  // ETAPA 7: Logout e expurgo do cookie ativo
  const logoutReq = new NextRequest("http://localhost:3000/api/auth/select-church", {
    method: "DELETE",
    headers: { origin: "http://localhost:3000", host: "localhost:3000" },
  });
  const logoutRes = await handleDeleteActiveChurch(logoutReq);
  assert.equal(logoutRes.status, 200);
  const clearCookie = logoutRes.headers.get("set-cookie");
  assert.ok(clearCookie?.includes("Max-Age=0"));
});
