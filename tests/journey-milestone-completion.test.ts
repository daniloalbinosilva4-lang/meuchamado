import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { handleCompleteMilestone as POST } from "../src/app/api/journey/milestones/complete/route";
import { handleStartMilestone } from "../src/app/api/journey/milestones/start/route";
import { handleBatchCompleteMilestones } from "../src/app/api/journey/milestones/complete-batch/route";
import { handleFinishPublicTest } from "../src/app/api/public-test/finish/route";
import {
  isSpiritualGiftsMilestone,
  SPIRITUAL_GIFTS_AUTO_COMPLETION_NOTICE,
} from "../src/lib/journey/spiritual-gifts-milestone";

function createMockRequest(
  options: {
    origin?: string;
    host?: string;
    body?: unknown;
    rawBody?: string;
    contentLength?: number;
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

  if (options.contentLength !== undefined) {
    headers["content-length"] = String(options.contentLength);
  }

  const bodyStr =
    options.rawBody !== undefined
      ? options.rawBody
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : JSON.stringify({
            personJourneyId: "11111111-1111-4111-8111-111111111111",
            milestoneId: "22222222-2222-4222-8222-222222222222",
          });

  return new NextRequest("https://www.meuchamado.org/api/journey/milestones/complete", {
    method: "POST",
    headers,
    body: bodyStr,
  });
}

test("1. Rejeita requisição com origem divergente (403 invalid origin)", async () => {
  const req = createMockRequest({
    origin: "https://malicious-attacker.com",
    host: "www.meuchamado.org",
  });

  const res = await POST(req);
  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.message, "Origem da solicitação não autorizada.");
});

test("2. Rejeita payload maior que 10_000 bytes (413 payload too large)", async () => {
  const req = createMockRequest({
    contentLength: 15_000,
  });

  const res = await POST(req);
  assert.equal(res.status, 413);
  const data = await res.json();
  assert.equal(data.message, "Solicitação muito grande.");
});

test("3. Rejeita JSON malformado ou campos não-UUID (400 invalid input)", async () => {
  // JSON malformado
  const reqBadJson = createMockRequest({ rawBody: "not-json" });
  const resBadJson = await POST(reqBadJson);
  assert.equal(resBadJson.status, 400);
  assert.equal((await resBadJson.json()).message, "Dados inválidos.");

  // Campos que não são UUID
  const reqBadUuid = createMockRequest({
    body: {
      personJourneyId: "not-a-uuid",
      milestoneId: "22222222-2222-4222-8222-222222222222",
    },
  });
  const resBadUuid = await POST(reqBadUuid);
  assert.equal(resBadUuid.status, 400);
  assert.equal((await resBadUuid.json()).message, "Jornada ou etapa inválida.");
});

test("4. Rejeita sessão não autenticada (401 unauthenticated)", async () => {
  const req = createMockRequest();
  const res = await POST(req, {
    contextResult: { ok: false, reason: "unauthenticated" },
    supabaseClient: { async rpc() { return { data: null, error: null }; } },
  });

  assert.equal(res.status, 401);
  const data = await res.json();
  assert.equal(data.message, "Sua sessão expirou. Entre novamente.");
});

test("5. Rejeita contexto sem permissão na igreja (403 unauthorized)", async () => {
  const req = createMockRequest();
  const res = await POST(req, {
    contextResult: { ok: false, reason: "forbidden" },
    supabaseClient: { async rpc() { return { data: null, error: null }; } },
  });

  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.message, "Acesso não autorizado.");
});

test("6. Trata e sanitiza erros conhecidos de workflow do PostgreSQL", async () => {
  const mockContext = {
    ok: true as const,
    context: {
      churchId: "33333333-3333-4333-8333-333333333333",
      role: "pastor" as const,
      userId: "44444444-4444-4444-8444-444444444444",
      membershipId: "55555555-5555-4555-8555-555555555555",
    },
  };

  // Erro de workflow de etapa não atual
  const reqWorkflow = createMockRequest();
  const resWorkflow = await POST(reqWorkflow, {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: { message: "A etapa informada não é a etapa atual da jornada." },
        };
      },
    },
  });

  assert.equal(resWorkflow.status, 400);
  assert.equal(
    (await resWorkflow.json()).message,
    "A etapa informada não é a etapa atual da jornada.",
  );

  // Erro técnico de banco (sem fallback) deve registrar e expor o motivo real sem mascarar
  const reqDb = createMockRequest();
  const resDb = await POST(reqDb, {
    contextResult: mockContext,
    supabaseClient: {
      async rpc() {
        return {
          data: null,
          error: {
            code: "42702",
            message: 'column reference "church_id" is ambiguous',
          },
        };
      },
    },
  });

  assert.equal(resDb.status, 500);
  const dbBody = await resDb.json();
  assert.equal(dbBody.errorCode, "42702");
  assert.match(dbBody.message, /column reference "church_id" is ambiguous/);
  assert.match(dbBody.errorDetail, /column reference "church_id" is ambiguous/);
});

test("7. Conclui etapa com sucesso (200 OK) e revalida caminhos da Central", async () => {
  const req = createMockRequest();
  const revalidatedPaths: string[] = [];

  const mockContext = {
    ok: true as const,
    context: {
      churchId: "33333333-3333-4333-8333-333333333333",
      role: "pastor" as const,
      userId: "44444444-4444-4444-8444-444444444444",
      membershipId: "55555555-5555-4555-8555-555555555555",
    },
  };

  const res = await POST(req, {
    contextResult: mockContext,
    revalidate: (p) => {
      revalidatedPaths.push(p);
    },
    supabaseClient: {
      async rpc(name, params) {
        assert.equal(name, "complete_journey_milestone");
        assert.equal(params.target_person_journey_id, "11111111-1111-4111-8111-111111111111");
        assert.equal(params.target_milestone_id, "22222222-2222-4222-8222-222222222222");

        return {
          data: [
            {
              person_journey_id: "11111111-1111-4111-8111-111111111111",
              person_id: "66666666-6666-4666-8666-666666666666",
              church_id: "33333333-3333-4333-8333-333333333333",
              completed_milestone_id: "22222222-2222-4222-8222-222222222222",
              completed_milestone_name: "Encontro com Deus",
              next_milestone_id: "77777777-7777-4777-8777-777777777777",
              next_milestone_name: "Batismo",
              progress_percent: 50,
              journey_completed: false,
            },
          ],
          error: null,
        };
      },
    },
  });

  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");

  const data = await res.json();
  assert.equal(data.completed, true);
  assert.equal(data.completedMilestoneName, "Encontro com Deus");
  assert.equal(data.nextMilestoneName, "Batismo");
  assert.equal(data.progressPercent, 50);
  assert.equal(data.journeyCompleted, false);

  // Confirmação de revalidação
  assert.deepEqual(revalidatedPaths, [
    "/central-pastoral",
    "/pessoas",
    "/pessoas/66666666-6666-4666-8666-666666666666",
  ]);
});

test("8. Ciclo individual completo do primeiro passo (0% concluída -> iniciar -> concluir) com recuperação de erro SQL 42702 na RPC", async () => {
  const churchId = "33333333-3333-4333-8333-333333333333";
  const personId = "66666666-6666-4666-8666-666666666666";
  const personJourneyId = "11111111-1111-4111-8111-111111111111";
  const modelId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const m1FirstContact = "22222222-2222-4222-8222-222222222201";
  const m2Community = "22222222-2222-4222-8222-222222222202";
  const m3Gifts = "22222222-2222-4222-8222-222222222203";
  const m4Service = "22222222-2222-4222-8222-222222222204";

  const milestones = [
    {
      id: m1FirstContact,
      journey_model_id: modelId,
      internal_key: "first_contact",
      display_name: "Primeiro Contato",
      position: 1,
      is_required: true,
      is_active: true,
      is_archived: false,
      completion_type: "manual",
    },
    {
      id: m2Community,
      journey_model_id: modelId,
      internal_key: "community_life",
      display_name: "Pequeno Grupo",
      position: 2,
      is_required: true,
      is_active: true,
      is_archived: false,
      completion_type: "manual",
    },
    {
      id: m3Gifts,
      journey_model_id: modelId,
      internal_key: "spiritual_gifts_test",
      display_name: "Teste de Dons",
      position: 3,
      is_required: true,
      is_active: true,
      is_archived: false,
      completion_type: "spiritual_gifts_test",
    },
    {
      id: m4Service,
      journey_model_id: modelId,
      internal_key: "service",
      display_name: "Serviço",
      position: 4,
      is_required: true,
      is_active: true,
      is_archived: false,
      completion_type: "manual",
    },
  ];

  // Estado inicial em memória: jornada em 0% concluída e etapas pendentes
  const journeyRow: Record<string, unknown> = {
    id: personJourneyId,
    person_id: personId,
    church_id: churchId,
    journey_model_id: modelId,
    current_milestone_id: null,
    status: "not_started",
    started_at: null,
    progress_percent: 0,
  };

  const milestoneStates: Array<Record<string, unknown>> = [
    {
      id: "state-1",
      person_journey_id: personJourneyId,
      milestone_id: m1FirstContact,
      status: "pending",
      started_at: null,
      completed_at: null,
    },
    {
      id: "state-2",
      person_journey_id: personJourneyId,
      milestone_id: m2Community,
      status: "pending",
      started_at: null,
      completed_at: null,
    },
  ];

  const insertedEvents: Array<Record<string, unknown>> = [];

  const mockAdmin = {
    from(table: string) {
      if (table === "person_journeys") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { ...journeyRow }, error: null }),
            }),
          }),
          update(payload: Record<string, unknown>) {
            Object.assign(journeyRow, payload);
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      if (table === "churches") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { small_group_term: "Pequeno Grupo" },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "journey_models") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { name: "Jornada Meu Chamado" },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "journey_milestones") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({ data: milestones, error: null }),
              }),
              maybeSingle: async () => ({
                data: milestones[0],
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "person_journey_milestones") {
        return {
          select: () => ({
            eq: async () => ({
              data: milestoneStates.map((s) => ({ ...s })),
              error: null,
            }),
          }),
          update(payload: Record<string, unknown>) {
            return {
              eq: async (_col: string, id: string) => {
                const target = milestoneStates.find((s) => s.id === id);
                if (target) Object.assign(target, payload);
                return { error: null };
              },
            };
          },
          async insert(payload: Record<string, unknown>) {
            milestoneStates.push({
              id: `state-${milestoneStates.length + 1}`,
              ...payload,
            });
            return { error: null };
          },
        };
      }
      if (table === "next_steps") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "church_memberships") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { person_id: "99999999-9999-4999-8999-999999999999" },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "people") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: "99999999-9999-4999-8999-999999999999" },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "journey_event_types") {
        return {
          select: () => ({
            eq: () => ({
              limit: () => ({
                maybeSingle: async () => ({
                  data: { id: "evt-type-1" },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "journey_events") {
        return {
          async insert(payload: Record<string, unknown>) {
            insertedEvents.push(payload);
            return { error: null };
          },
        };
      }
      throw new Error(`Tabela não mockada: ${table}`);
    },
  };

  const mockContext = {
    ok: true as const,
    context: {
      authUserId: "44444444-4444-4444-8444-444444444444",
      churchId,
      role: "owner" as const,
      membershipId: "55555555-5555-4555-8555-555555555555",
      personId: "99999999-9999-4999-8999-999999999999",
      displayName: "Pastor Owner",
    },
  };

  // Passo A: Iniciar o primeiro passo ("Primeiro Contato") a partir de 0% concluída
  const startReq = new NextRequest(
    "https://www.meuchamado.org/api/journey/milestones/start",
    {
      method: "POST",
      headers: {
        host: "www.meuchamado.org",
        "x-forwarded-host": "www.meuchamado.org",
        origin: "https://www.meuchamado.org",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        personJourneyId,
        milestoneId: m1FirstContact,
      }),
    },
  );

  const startRes = await handleStartMilestone(startReq, {
    contextResult: mockContext,
    adminSupabaseClient: mockAdmin,
    revalidate: () => {},
    supabaseClient: {
      from: mockAdmin.from,
      async rpc() {
        return {
          data: null,
          error: { message: "Could not find the function public.start_journey_milestone" },
        };
      },
    } as never,
  });

  assert.equal(startRes.status, 200);
  const startData = await startRes.json();
  assert.equal(startData.started, true);
  assert.equal(startData.startedMilestoneName, "Primeiro Contato");
  assert.equal(startData.progressPercent, 0);
  assert.equal(milestoneStates[0].status, "in_progress");
  assert.equal(journeyRow.status, "active");

  // Passo B: Concluir o primeiro passo mesmo quando a RPC do Postgres retorna 42702 (ambiguous church_id)
  const completeReq = createMockRequest({
    body: {
      personJourneyId,
      milestoneId: m1FirstContact,
    },
  });

  const completeRes = await POST(completeReq, {
    contextResult: mockContext,
    adminSupabaseClient: mockAdmin,
    revalidate: () => {},
    supabaseClient: {
      from: mockAdmin.from,
      async rpc() {
        return {
          data: null,
          error: {
            code: "42702",
            message: 'column reference "church_id" is ambiguous',
            details: "It could refer to either a PL/pgSQL variable or a table column.",
          },
        };
      },
    } as never,
  });

  assert.equal(completeRes.status, 200);
  const completeData = await completeRes.json();
  assert.equal(completeData.completed, true);
  assert.equal(completeData.completedMilestoneId, m1FirstContact);
  assert.equal(completeData.completedMilestoneName, "Primeiro Contato");
  assert.equal(completeData.nextMilestoneId, m2Community);
  assert.equal(completeData.nextMilestoneName, "Pequeno Grupo");
  assert.equal(completeData.progressPercent, 25);
  assert.equal(completeData.journeyCompleted, false);

  assert.equal(milestoneStates[0].status, "completed");
  assert.equal(milestoneStates[1].status, "in_progress");
  assert.equal(journeyRow.progress_percent, 25);
  assert.equal(journeyRow.current_milestone_id, m2Community);
  assert.equal(insertedEvents.length, 2);

  // Passo C: Regra P0 continua bloqueando estritamente Teste de Dons
  const giftsReq = createMockRequest({
    body: {
      personJourneyId,
      milestoneId: m3Gifts,
    },
  });

  const giftsRes = await POST(giftsReq, {
    contextResult: mockContext,
    adminSupabaseClient: mockAdmin,
    revalidate: () => {},
    supabaseClient: {
      from() {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  internal_key: "spiritual_gifts_test",
                  completion_type: "spiritual_gifts_test",
                },
                error: null,
              }),
            }),
          }),
        };
      },
      async rpc() {
        throw new Error("RPC não deve ser invocada para Teste de Dons");
      },
    } as never,
  });

  assert.equal(giftsRes.status, 400);
  assert.match((await giftsRes.json()).message, /Teste de Dons/);
});

test("9. SQL de produção de complete_journey_milestone qualifica jet.church_id sem ambiguidade 42702", () => {
  for (const relativePath of [
    "supabase/manual_scripts/apply_pending_structural_migrations.sql",
    "supabase/proposed_migrations/202611240001_journey_nomenclature_and_independent_lifecycle.sql",
  ]) {
    const sql = fs.readFileSync(path.join(process.cwd(), relativePath), "utf8");
    assert.doesNotMatch(
      sql,
      /order\s+by\s+church_id\s+nulls\s+first/i,
      `${relativePath} não pode usar ORDER BY church_id sem qualificação dentro de complete_journey_milestone`,
    );
    assert.match(
      sql,
      /from\s+public\.journey_event_types\s+jet[\s\S]*order\s+by\s+jet\.church_id\s+nulls\s+first/i,
      `${relativePath} deve qualificar jet.church_id em complete_journey_milestone`,
    );
  }
});

test("10. Regra P0 (Descoberta do Chamado): bloqueia conclusão manual (individual e lote) com mensagem explicativa", async () => {
  // Detecção unificada reconhece Descoberta do Chamado mesmo com completion_type = 'manual'
  assert.equal(
    isSpiritualGiftsMilestone({
      internal_key: "calling_discovery",
      display_name: "Descoberta do Chamado",
      completion_type: "manual",
    }),
    true,
  );
  assert.equal(
    isSpiritualGiftsMilestone({
      internal_key: "custom_step_7",
      display_name: "Descoberta do Chamado",
      completion_type: "manual",
    }),
    true,
  );
  assert.equal(
    isSpiritualGiftsMilestone({
      internal_key: "descoberta-do-chamado",
      display_name: "Etapa 7",
      completion_type: "manual",
    }),
    true,
  );
  assert.equal(
    isSpiritualGiftsMilestone({
      internal_key: "service",
      display_name: "Serviço",
      completion_type: "manual",
    }),
    false,
  );

  const churchId = "33333333-3333-4333-8333-333333333333";
  const personId = "66666666-6666-4666-8666-666666666666";
  const personJourneyId = "11111111-1111-4111-8111-111111111111";
  const modelId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const callingDiscoveryId = "22222222-2222-4222-8222-222222222207";

  const mockContext = {
    ok: true as const,
    context: {
      authUserId: "44444444-4444-4444-8444-444444444444",
      churchId,
      role: "owner" as const,
      membershipId: "55555555-5555-4555-8555-555555555555",
      personId: "99999999-9999-4999-8999-999999999999",
      displayName: "Pastor Owner",
    },
  };

  // (a1) Conclusão individual bloqueada antes mesmo de chamar a RPC
  const reqIndividual = createMockRequest({
    body: {
      personJourneyId,
      milestoneId: callingDiscoveryId,
    },
  });

  const resIndividual = await POST(reqIndividual, {
    contextResult: mockContext,
    supabaseClient: {
      from() {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  internal_key: "calling_discovery",
                  completion_type: "manual",
                  display_name: "Descoberta do Chamado",
                },
                error: null,
              }),
            }),
          }),
        };
      },
      async rpc() {
        throw new Error("RPC não deve ser chamada para Descoberta do Chamado");
      },
    } as never,
  });

  assert.equal(resIndividual.status, 400);
  const individualData = await resIndividual.json();
  assert.ok(
    individualData.message.includes(SPIRITUAL_GIFTS_AUTO_COMPLETION_NOTICE),
    "Deve exibir a orientação clara de conclusão automática pelo Teste de Dons Espirituais",
  );

  // (a2) Conclusão em lote também bloqueia Descoberta do Chamado
  const reqBatch = new NextRequest(
    "https://www.meuchamado.org/api/journey/milestones/complete-batch",
    {
      method: "POST",
      headers: {
        host: "www.meuchamado.org",
        "x-forwarded-host": "www.meuchamado.org",
        origin: "https://www.meuchamado.org",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        personJourneyId,
        milestoneIds: [callingDiscoveryId],
      }),
    },
  );

  const resBatch = await handleBatchCompleteMilestones(reqBatch, {
    contextResult: mockContext,
    adminSupabaseClient: {
      from(table: string) {
        if (table === "person_journeys") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: personJourneyId,
                    person_id: personId,
                    church_id: churchId,
                    journey_model_id: modelId,
                    status: "active",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "journey_models") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { name: "Trilha" }, error: null }),
              }),
            }),
          };
        }
        if (table === "churches") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { small_group_term: "Pequeno Grupo" },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "journey_milestones") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: async () => ({
                    data: [
                      {
                        id: callingDiscoveryId,
                        journey_model_id: modelId,
                        internal_key: "calling_discovery",
                        display_name: "Descoberta do Chamado",
                        position: 7,
                        is_required: true,
                        is_active: true,
                        is_archived: false,
                        completion_type: "manual",
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        throw new Error(`Tabela inesperada no teste de lote: ${table}`);
      },
    },
  });

  assert.equal(resBatch.status, 400);
  const batchData = await resBatch.json();
  assert.ok(batchData.message.includes(SPIRITUAL_GIFTS_AUTO_COMPLETION_NOTICE));
});

test("11. Conclusão automática de 'Descoberta do Chamado' ao finalizar o Teste de Dons Espirituais (/api/public-test/finish)", async () => {
  const churchId = "33333333-3333-4333-8333-333333333333";
  const personId = "66666666-6666-4666-8666-666666666666";
  const participantId = "77777777-7777-4777-8777-777777777777";
  const assessmentToken = "88888888-8888-4888-8888-888888888888";
  const resultId = "99999999-9999-4999-8999-999999999999";
  const personJourneyId = "11111111-1111-4111-8111-111111111111";
  const modelId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const m1FirstContact = "22222222-2222-4222-8222-222222222201";
  const m2CallingDiscovery = "22222222-2222-4222-8222-222222222202";
  const m3Service = "22222222-2222-4222-8222-222222222203";
  const m4Leadership = "22222222-2222-4222-8222-222222222204";

  const gifts18 = [
    "lideranca",
    "evangelismo",
    "pastoreio",
    "ensino",
    "sabedoria",
    "conhecimento",
    "exortacao",
    "discernimento",
    "contribuicao",
    "socorro_ajuda",
    "misericordia",
    "missionario_apostolado",
    "hospitalidade",
    "fe",
    "administracao",
    "cura",
    "intercessao",
    "servico_pratico",
  ];

  const answers: Record<string, number> = {};
  for (let i = 1; i <= 90; i++) {
    answers[String(i)] = i % 4;
  }
  const scores: Record<string, number> = {};
  for (const gift of gifts18) {
    scores[gift] = 60;
  }

  // Jornada com 'Descoberta do Chamado' ainda não iniciada (sem linha em person_journey_milestones)
  const journeyRow: Record<string, unknown> = {
    id: personJourneyId,
    person_id: personId,
    church_id: churchId,
    journey_model_id: modelId,
    current_milestone_id: m1FirstContact,
    status: "not_started",
    started_at: null,
    progress_percent: 0,
  };

  const milestoneStates: Array<Record<string, unknown>> = [
    {
      id: "state-1",
      person_journey_id: personJourneyId,
      milestone_id: m1FirstContact,
      status: "completed",
      started_at: "2026-11-20T10:00:00Z",
      completed_at: "2026-11-20T11:00:00Z",
    },
  ];
  const insertedEvents: Array<Record<string, unknown>> = [];
  const openNextSteps: Array<Record<string, unknown>> = [
    {
      id: "ns-gifts-1",
      milestone_id: m2CallingDiscovery,
      action_key: "spiritual_gifts_test",
      status: "pending",
      metadata: {},
    },
  ];
  const revalidatedPaths: string[] = [];

  const mockAdmin = {
    async rpc(name: string) {
      if (name === "sync_spiritual_gifts_journey_milestone") {
        // Simula RPC antiga sem suporte a service_role ou calling_discovery
        return {
          data: null,
          error: { message: "É necessário estar autenticado para sincronizar o marco de dons." },
        };
      }
      return { data: null, error: null };
    },
    from(table: string) {
      if (table === "results") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: resultId,
                    person_id: personId,
                    church_id: churchId,
                    created_at: "2026-11-25T14:00:00Z",
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "person_journeys") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: () => ({
                  order: () => ({
                    limit: async () => ({
                      data: [{ ...journeyRow }],
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          }),
          update(payload: Record<string, unknown>) {
            Object.assign(journeyRow, payload);
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      if (table === "journey_models") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { name: "Trilha de Crescimento" }, error: null }),
            }),
          }),
        };
      }
      if (table === "churches") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { small_group_term: "Pequeno Grupo" }, error: null }),
            }),
          }),
        };
      }
      if (table === "journey_milestones") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({
                  data: [
                    { id: m1FirstContact, journey_model_id: modelId, internal_key: "first_contact", display_name: "Primeiro Contato", position: 1, is_required: true, is_active: true, is_archived: false, completion_type: "manual" },
                    { id: m2CallingDiscovery, journey_model_id: modelId, internal_key: "calling_discovery", display_name: "Descoberta do Chamado", position: 2, is_required: true, is_active: true, is_archived: false, completion_type: "manual" },
                    { id: m3Service, journey_model_id: modelId, internal_key: "service", display_name: "Serviço", position: 3, is_required: true, is_active: true, is_archived: false, completion_type: "manual" },
                    { id: m4Leadership, journey_model_id: modelId, internal_key: "leadership", display_name: "Liderança", position: 4, is_required: true, is_active: true, is_archived: false, completion_type: "manual" },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "person_journey_milestones") {
        return {
          select: () => ({
            eq: async () => ({
              data: milestoneStates.map((s) => ({ ...s })),
              error: null,
            }),
          }),
          async insert(payload: Record<string, unknown>) {
            milestoneStates.push({
              id: `state-${milestoneStates.length + 1}`,
              ...payload,
            });
            return { error: null };
          },
          update(payload: Record<string, unknown>) {
            return {
              eq: async (_col: string, id: string) => {
                const row = milestoneStates.find((s) => s.id === id);
                if (row) Object.assign(row, payload);
                return { error: null };
              },
            };
          },
        };
      }
      if (table === "journey_event_types") {
        return {
          select: () => ({
            eq: () => ({
              limit: () => ({
                maybeSingle: async () => ({ data: { id: "evt-type-complete" }, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "journey_events") {
        return {
          async insert(payload: Record<string, unknown>) {
            insertedEvents.push(payload);
            return { error: null };
          },
        };
      }
      if (table === "next_steps") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: async () => ({ data: openNextSteps, error: null }),
              }),
            }),
          }),
          update(payload: Record<string, unknown>) {
            return {
              eq: async (_col: string, id: string) => {
                const step = openNextSteps.find((s) => s.id === id);
                if (step) Object.assign(step, payload);
                return { error: null };
              },
            };
          },
        };
      }
      throw new Error(`Tabela inesperada no teste de conclusão automática: ${table}`);
    },
  };

  const finishReq = new NextRequest("https://www.meuchamado.org/api/public-test/finish", {
    method: "POST",
    headers: {
      host: "www.meuchamado.org",
      "x-forwarded-host": "www.meuchamado.org",
      origin: "https://www.meuchamado.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      participantId,
      assessmentToken,
      answers,
      scores,
      topGifts: gifts18,
    }),
  });

  const finishRes = await handleFinishPublicTest(finishReq, {
    publicResultSessionEnabled: false,
    supabaseClient: {
      async rpc(name) {
        assert.equal(name, "complete_spiritual_gifts_assessment");
        return {
          data: [{ result_id: resultId, person_id: personId }],
          error: null,
        };
      },
    },
    adminSupabaseClient: mockAdmin,
    revalidate: (p) => revalidatedPaths.push(p),
  });

  assert.equal(finishRes.status, 200);
  const finishData = await finishRes.json();
  assert.equal(finishData.synchronized, true);
  assert.equal(finishData.journeySynced, true);
  assert.deepEqual(finishData.completedMilestoneIds, [m2CallingDiscovery]);

  // Verifica que 'Descoberta do Chamado' foi concluída automaticamente com source='module'
  const callingState = milestoneStates.find((s) => s.milestone_id === m2CallingDiscovery);
  assert.ok(callingState, "Etapa 'Descoberta do Chamado' deve ser criada e marcada como concluída");
  assert.equal(callingState.status, "completed");
  assert.equal(callingState.completion_source, "module");

  // Progresso recalculado: 2 de 4 etapas obrigatórias = 50%, status 'active'
  assert.equal(journeyRow.progress_percent, 50);
  assert.equal(journeyRow.status, "active");

  // Evento registrado na timeline e próximo passo aberto concluído automaticamente
  assert.equal(insertedEvents.length, 1);
  assert.match(String(insertedEvents[0].title), /Descoberta do Chamado/);
  assert.equal(openNextSteps[0].status, "completed");
  assert.ok(revalidatedPaths.includes(`/pessoas/${personId}`));
});
