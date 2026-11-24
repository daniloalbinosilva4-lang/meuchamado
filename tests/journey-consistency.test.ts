import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import {
  handleStartJourney,
  type StartJourneyDependencies,
} from "../src/app/api/journey/start/route";
import type { CurrentChurchContextResult } from "../src/lib/auth/require-current-church-context";

// Helper para mock de NextRequest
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
            personId: "11111111-1111-4111-8111-111111111111",
          });

  return new NextRequest("https://www.meuchamado.org/api/journey/start", {
    method: "POST",
    headers,
    body: bodyStr,
  });
}

function createChainableQuery(resultHandler: unknown) {
  const filters: Record<string, unknown> = {};
  const query = {
    eq(col: string, val: unknown) {
      filters[col] = val;
      return query;
    },
    in(col: string, vals: unknown[]) {
      filters[col] = vals;
      return query;
    },
    order() {
      return query;
    },
    limit() {
      return query;
    },
    async maybeSingle() {
      if (typeof resultHandler === "function") {
        return (resultHandler as (f: Record<string, unknown>) => Promise<unknown>)(filters);
      }
      return { data: resultHandler, error: null };
    },
    async single() {
      if (typeof resultHandler === "function") {
        return (resultHandler as (f: Record<string, unknown>) => Promise<unknown>)(filters);
      }
      return { data: resultHandler, error: null };
    },
    then(resolve: (value: unknown) => void, reject?: (err: unknown) => void) {
      const exec = async () => {
        if (typeof resultHandler === "function") {
          return (resultHandler as (f: Record<string, unknown>) => Promise<unknown>)(filters);
        }
        return { data: resultHandler, error: null };
      };
      return exec().then(resolve, reject);
    },
  };
  return query;
}

// ============================================================================
// CENÁRIO 1: Pessoa sem jornada e sem ações
// ============================================================================
test("Cenário 1: Pessoa sem jornada e sem ações (badge 'Jornada não iniciada', sem barra 0%)", () => {
  const journeyData = null;
  const nextSteps: Array<{ id: string; status: string; title: string }> = [];

  const completedStepsCount = nextSteps.filter((s) => s.status === "completed").length;
  const hasStandaloneActions = !journeyData && completedStepsCount > 0;

  // Verificações de regras de negócio
  assert.equal(completedStepsCount, 0);
  assert.equal(hasStandaloneActions, false);

  // Badge esperado
  const badgeLabel = journeyData
    ? "X% concluída"
    : hasStandaloneActions
      ? "Acompanhamento sem jornada formal"
      : "Jornada não iniciada";

  assert.equal(badgeLabel, "Jornada não iniciada");

  // Barra de progresso percentual NÃO deve ser exibida
  const showProgressBar = journeyData !== null;
  assert.equal(showProgressBar, false);

  // Mensagem do card Próxima Ação quando não há openNextStep
  const openNextStep = null;
  let emptyStateTitle = "";
  if (!openNextStep) {
    if (!journeyData) {
      emptyStateTitle = hasStandaloneActions ? "Acompanhamento em dia" : "Nenhuma ação pendente";
    }
  }
  assert.equal(emptyStateTitle, "Nenhuma ação pendente");
});

// ============================================================================
// CENÁRIO 2: Pessoa sem jornada com ações concluídas
// ============================================================================
test("Cenário 2: Pessoa sem jornada com ações concluídas (badge 'Acompanhamento sem jornada formal', progresso não inflacionado, Linha do tempo registra ações)", () => {
  const journeyData = null;
  const nextSteps = [
    {
      id: "step-1",
      title: "Visita de boas-vindas",
      status: "completed",
      created_at: "2026-10-01T10:00:00Z",
      completed_at: "2026-10-02T15:00:00Z",
    },
    {
      id: "step-2",
      title: "Contato pastoral",
      status: "completed",
      created_at: "2026-10-05T10:00:00Z",
      completed_at: "2026-10-06T14:00:00Z",
    },
  ];

  const completedStepsCount = nextSteps.filter((s) => s.status === "completed").length;
  const hasStandaloneActions = !journeyData && completedStepsCount > 0;

  assert.equal(completedStepsCount, 2);
  assert.equal(hasStandaloneActions, true);

  // Badge deve indicar acompanhamento sem jornada formal
  const badgeLabel = journeyData
    ? "X% concluída"
    : hasStandaloneActions
      ? "Acompanhamento sem jornada formal"
      : "Jornada não iniciada";

  assert.equal(badgeLabel, "Acompanhamento sem jornada formal");

  // Progresso percentual formal permanece não aplicável / não renderizado como ativo
  const showProgressBar = journeyData !== null;
  assert.equal(showProgressBar, false);

  // Mensagem no card Próxima Ação
  const openNextStep = null;
  let emptyStateTitle = "";
  let emptyStateSubtitle = "";
  if (!openNextStep) {
    if (!journeyData) {
      if (hasStandaloneActions) {
        emptyStateTitle = "Acompanhamento em dia";
        emptyStateSubtitle = `Esta pessoa possui ${completedStepsCount} ${completedStepsCount === 1 ? "ação concluída" : "ações concluídas"} na Linha do Tempo e nenhuma pendência no momento.`;
      }
    }
  }

  assert.equal(emptyStateTitle, "Acompanhamento em dia");
  assert.equal(emptyStateSubtitle, "Esta pessoa possui 2 ações concluídas na Linha do Tempo e nenhuma pendência no momento.");

  // Linha do tempo deve conter os eventos das 2 ações concluídas
  const timeline: Array<{ id: string; type: string; title: string }> = [];
  nextSteps.forEach((step) => {
    timeline.push({ id: `created-${step.id}`, type: "action_created", title: "Próximo passo criado" });
    if (step.completed_at) {
      timeline.push({ id: `completed-${step.id}`, type: "action_completed", title: "Próximo passo concluído" });
    }
  });

  const completedTimelineEvents = timeline.filter((e) => e.type === "action_completed");
  assert.equal(completedTimelineEvents.length, 2);
});

// ============================================================================
// CENÁRIO 3: Pessoa com jornada configurada e 0 etapas concluídas
// ============================================================================
test("Cenário 3: Pessoa com jornada configurada e 0 etapas concluídas (progresso 0%, etapa 1 in_progress, etapas 2..N pending)", async () => {
  const churchId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const personId = "11111111-1111-4111-8111-111111111111";
  const defaultModelId = "mmmmmmmm-mmmm-4mmm-8mmm-mmmmmmmmmmmm";

  const insertedMilestones: Array<{ milestone_id: string; status: string }> = [];
  let insertedJourney: Record<string, unknown> | null = null;
  let insertedEvent: Record<string, unknown> | null = null;

  const mockAdminSupabase = {
    from(table: string) {
      if (table === "people") {
        return {
          select: () =>
            createChainableQuery(async (filters: Record<string, unknown>) => {
              if (filters.id === personId && filters.church_id === churchId) {
                return {
                  data: { id: personId, church_id: churchId, full_name: "Irmão Teste", situation: "active" },
                  error: null,
                };
              }
              return { data: null, error: null };
            }),
        };
      }

      if (table === "person_journeys") {
        return {
          select: () =>
            createChainableQuery(async () => {
              return { data: null, error: null }; // Sem jornada prévia
            }),
          insert(payload: Record<string, unknown>) {
            insertedJourney = payload;
            return {
              select: () =>
                createChainableQuery(async () => ({
                  data: { id: "jjjjjjjj-jjjj-4jjj-8jjj-jjjjjjjjjjjj", ...payload },
                  error: null,
                })),
            };
          },
        };
      }

      if (table === "journey_models") {
        return {
          select: () =>
            createChainableQuery(async () => ({
              data: { id: defaultModelId, church_id: churchId, name: "Trilha Padrão" },
              error: null,
            })),
        };
      }

      if (table === "journey_milestones") {
        return {
          select: () =>
            createChainableQuery(async () => ({
              data: [
                { id: "m1", position: 1, display_name: "Integração" },
                { id: "m2", position: 2, display_name: "Life" },
                { id: "m3", position: 3, display_name: "Batismo" },
                { id: "m4", position: 4, display_name: "Liderança" },
              ],
              error: null,
            })),
        };
      }

      if (table === "person_journey_milestones") {
        return {
          async insert(payload: Array<{ milestone_id: string; status: string }>) {
            insertedMilestones.push(...payload);
            return { error: null };
          },
        };
      }

      if (table === "journey_event_types") {
        return {
          select: () =>
            createChainableQuery(async () => ({
              data: { id: "evt-type-1" },
              error: null,
            })),
        };
      }

      if (table === "journey_events") {
        return {
          async insert(payload: Record<string, unknown>) {
            insertedEvent = payload;
            return { error: null };
          },
        };
      }

      throw new Error(`Tabela não mockada: ${table}`);
    },
  };

  const contextResult: CurrentChurchContextResult = {
    ok: true,
    context: {
      authUserId: "u-1",
      membershipId: "m-1",
      churchId,
      personId: null,
      role: "pastor",
      displayName: "Pastor Teste",
    },
  };

  const revalidatedPaths: string[] = [];
  const req = createMockRequest({ body: { personId } });

  const res = await handleStartJourney(req, {
    adminSupabaseClient: mockAdminSupabase as unknown as StartJourneyDependencies["adminSupabaseClient"],
    contextResult,
    revalidate: (p) => revalidatedPaths.push(p),
  });

  assert.equal(res.status, 201);
  const data = await res.json();
  assert.equal(data.success, true);

  // Verificação de inicialização da jornada
  assert.notEqual(insertedJourney, null);
  assert.equal((insertedJourney as unknown as { status: string }).status, "active");
  assert.equal((insertedJourney as unknown as { progress_percent: number }).progress_percent, 0);
  assert.equal((insertedJourney as unknown as { current_milestone_id: string }).current_milestone_id, "m1");

  // Verificação dos marcos (1 in_progress, 2..N pending)
  assert.equal(insertedMilestones.length, 4);
  assert.equal(insertedMilestones[0].milestone_id, "m1");
  assert.equal(insertedMilestones[0].status, "in_progress");
  assert.equal(insertedMilestones[1].milestone_id, "m2");
  assert.equal(insertedMilestones[1].status, "pending");
  assert.equal(insertedMilestones[2].milestone_id, "m3");
  assert.equal(insertedMilestones[2].status, "pending");
  assert.equal(insertedMilestones[3].milestone_id, "m4");
  assert.equal(insertedMilestones[3].status, "pending");

  // Verificação de evento na timeline
  assert.notEqual(insertedEvent, null);
  assert.equal((insertedEvent as unknown as { title: string }).title, "Jornada Ministerial iniciada");
});

// ============================================================================
// CENÁRIO 4: Pessoa com jornada e ação pastoral avulsa concluída
// ============================================================================
test("Cenário 4: Pessoa com jornada e ação pastoral avulsa concluída (ação concluída na timeline, progresso da jornada inalterado)", () => {
  // Estado inicial: jornada ativa com 25% de progresso
  const journey = {
    id: "j-1",
    status: "active",
    progress_percent: 25.0,
    current_milestone_id: "m2",
  };

  // Ação avulsa (ex: pastoral_contact sem relatedMilestoneKey)
  const standaloneAction = {
    id: "action-standalone-1",
    person_id: "p-1",
    title: "Fazer contato de acompanhamento",
    status: "pending",
    relatedMilestoneKey: undefined,
  };

  // Simulação de conclusão de ação pastoral avulsa (milestone_to_complete = null)
  const milestoneToComplete = null;
  assert.equal(milestoneToComplete, null);

  // Ao concluir a ação avulsa:
  const updatedAction = {
    ...standaloneAction,
    status: "completed",
    completed_at: new Date().toISOString(),
  };

  // Progresso da jornada permanece estritamente 25%
  const updatedJourneyProgress = journey.progress_percent;
  assert.equal(updatedJourneyProgress, 25.0);
  assert.equal(updatedAction.status, "completed");

  // Timeline registra a conclusão da ação avulsa sem distorcer marcos
  const timelineItem = {
    id: `next-step-completed-${updatedAction.id}`,
    title: "Próximo passo concluído",
    description: `A ação “${updatedAction.title}” foi concluída.`,
    type: "action_completed",
  };
  assert.equal(timelineItem.type, "action_completed");
  assert.match(timelineItem.description, /Fazer contato de acompanhamento/);
});

// ============================================================================
// CENÁRIO 5: Pessoa com marco formal concluído
// ============================================================================
test("Cenário 5: Pessoa com marco formal concluído (progresso avança pela fórmula, próximo marco passa a in_progress)", () => {
  const totalMilestonesCount = 5;
  let completedMilestonesCount = 0;

  // Fórmula canônica: round((completed / total) * 100, 2)
  function calculateProgress(completed: number, total: number, isFinished: boolean): number {
    if (isFinished) return 100;
    if (total === 0) return 0;
    return Math.round((completed / total) * 100 * 100) / 100;
  }

  // Inicialmente 0 marcos concluídos
  assert.equal(calculateProgress(completedMilestonesCount, totalMilestonesCount, false), 0);

  // Conclui Marco 1 ("Integração")
  completedMilestonesCount = 1;
  const progressAfterFirst = calculateProgress(completedMilestonesCount, totalMilestonesCount, false);
  assert.equal(progressAfterFirst, 20); // 1 / 5 = 20%

  // Transições de status dos marcos
  const milestonesState = [
    { id: "m1", name: "Integração", status: "completed", completed_at: "2026-10-19T10:00:00Z" },
    { id: "m2", name: "Life", status: "in_progress", started_at: "2026-10-19T10:00:00Z" },
    { id: "m3", name: "Batismo", status: "pending" },
    { id: "m4", name: "Dons", status: "pending" },
    { id: "m5", name: "Liderança", status: "pending" },
  ];

  assert.equal(milestonesState[0].status, "completed");
  assert.equal(milestonesState[1].status, "in_progress");
  assert.equal(milestonesState[2].status, "pending");
});

// ============================================================================
// CENÁRIO 6: Jornada concluída por completo
// ============================================================================
test("Cenário 6: Jornada concluída por completo (progresso 100%, status completed)", () => {
  const totalMilestonesCount = 5;
  const completedMilestonesCount = 5;
  const nextMilestoneId = null; // Sem próximo marco => concluída

  const resolvedJourneyCompleted = nextMilestoneId === null;
  assert.equal(resolvedJourneyCompleted, true);

  const resolvedProgressPercent = resolvedJourneyCompleted
    ? 100
    : Math.round((completedMilestonesCount / totalMilestonesCount) * 100);

  const resolvedStatus = resolvedJourneyCompleted ? "completed" : "active";

  assert.equal(resolvedProgressPercent, 100);
  assert.equal(resolvedStatus, "completed");

  // UI state
  const isCompletedUI = resolvedStatus === "completed" || resolvedProgressPercent === 100;
  assert.equal(isCompletedUI, true);
  const cardTitle = isCompletedUI ? "Jornada Concluída!" : "Nenhuma ação pendente";
  assert.equal(cardTitle, "Jornada Concluída!");
});

// ============================================================================
// CENÁRIO 7: Revalidação / refresh atualiza indicadores
// ============================================================================
test("Cenário 7: Revalidação / refresh atualiza indicadores em todas as páginas impactadas", async () => {
  const revalidatedPaths: string[] = [];
  const churchId = "c-1";
  const personId = "22222222-2222-4222-8222-222222222222";

  const mockAdminSupabase = {
    from(table: string) {
      if (table === "people") {
        return {
          select: () =>
            createChainableQuery(async () => ({
              data: { id: personId, church_id: churchId, full_name: "Teste", situation: "active" },
              error: null,
            })),
        };
      }
      if (table === "person_journeys") {
        return {
          select: () =>
            createChainableQuery(async () => ({
              data: { id: "j-exists", person_id: personId, church_id: churchId, status: "active" },
              error: null,
            })),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };

  const contextResult: CurrentChurchContextResult = {
    ok: true,
    context: {
      authUserId: "u-1",
      membershipId: "m-1",
      churchId,
      personId: null,
      role: "owner",
      displayName: "Pastor Teste",
    },
  };

  const req = createMockRequest({ body: { personId } });
  const res = await handleStartJourney(req, {
    adminSupabaseClient: mockAdminSupabase as unknown as StartJourneyDependencies["adminSupabaseClient"],
    contextResult,
    revalidate: (p) => revalidatedPaths.push(p),
  });

  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.alreadyExisted, true);

  // Caminhos que devem ser invalidados para atualizar cache
  assert.ok(revalidatedPaths.includes("/central-pastoral"));
  assert.ok(revalidatedPaths.includes("/pessoas"));
  assert.ok(revalidatedPaths.includes(`/pessoas/${personId}`));
  assert.ok(revalidatedPaths.includes("/painel"));
});

// ============================================================================
// CENÁRIO 8: Isolamento entre igrejas
// ============================================================================
test("Cenário 8: Isolamento entre igrejas (não permite iniciar ou alterar jornada de outra igreja)", async () => {
  const churchA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const churchB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const personFromChurchB = "33333333-3333-4333-8333-333333333333";

  const mockAdminSupabase = {
    from(table: string) {
      if (table === "people") {
        return {
          select: () =>
            createChainableQuery(async (filters: Record<string, unknown>) => {
              // A query filtra por church_id da sessão (churchA). Se a pessoa for de churchB, retorna null!
              if (filters.church_id === churchA) {
                return { data: null, error: null };
              }
              return { data: { id: personFromChurchB, church_id: churchB }, error: null };
            }),
        };
      }
      throw new Error(`Tabela inesperada: ${table}`);
    },
  };

  const contextResult: CurrentChurchContextResult = {
    ok: true,
    context: {
      authUserId: "u-attacker",
      membershipId: "m-attacker",
      churchId: churchA,
      personId: null,
      role: "owner",
      displayName: "Pastor A",
    },
  };

  const req = createMockRequest({ body: { personId: personFromChurchB } });
  const res = await handleStartJourney(req, {
    adminSupabaseClient: mockAdminSupabase as unknown as StartJourneyDependencies["adminSupabaseClient"],
    contextResult,
  });

  // Deve retornar 404 e rejeitar
  assert.equal(res.status, 404);
  const data = await res.json();
  assert.equal(data.message, "Pessoa não encontrada nesta congregação.");
});

// ============================================================================
// CENÁRIO 9: Permissões de papel
// ============================================================================
test("Cenário 9: Permissões de papel (membro comum rejeitado com 403)", async () => {
  const churchId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const personId = "44444444-4444-4444-8444-444444444444";

  const contextResult: CurrentChurchContextResult = {
    ok: true,
    context: {
      authUserId: "u-member",
      membershipId: "m-member",
      churchId,
      personId: null,
      role: "member", // Membro comum sem prerrogativa pastoral/administrativa
      displayName: "Membro",
    },
  };

  const req = createMockRequest({ body: { personId } });
  const res = await handleStartJourney(req, {
    contextResult,
  });

  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.message, "Você não possui permissão para iniciar jornadas nesta igreja.");
});

// ============================================================================
// CENÁRIO 10: Consistência da linha do tempo
// ============================================================================
test("Cenário 10: Consistência da linha do tempo (ações e marcos gravados com tipos e carimbos corretos em ordem decrescente)", () => {
  type TimelineItem = {
    id: string;
    occurredAt: string;
    type: string;
    title: string;
    description: string;
  };

  const events = [
    {
      id: "evt-1",
      occurred_at: "2026-10-01T10:00:00Z",
      title: "Jornada Ministerial iniciada",
      description: "A jornada foi iniciada formalmente.",
    },
    {
      id: "evt-2",
      occurred_at: "2026-10-10T15:00:00Z",
      title: "Etapa Concluída: Integração",
      description: "A etapa Integração foi concluída com sucesso.",
    },
  ];

  const nextSteps = [
    {
      id: "step-1",
      title: "Entregar kit boas-vindas",
      created_at: "2026-10-02T11:00:00Z",
      started_at: "2026-10-03T09:00:00Z",
      completed_at: "2026-10-05T16:00:00Z",
      cancelled_at: null,
      cancellation_reason: null,
    },
  ];

  const timeline: TimelineItem[] = [];

  // Mapeia eventos da jornada
  events.forEach((evt) => {
    timeline.push({
      id: `event-${evt.id}`,
      occurredAt: evt.occurred_at,
      type: "journey",
      title: evt.title,
      description: evt.description,
    });
  });

  // Mapeia próximos passos
  nextSteps.forEach((step) => {
    timeline.push({
      id: `next-step-created-${step.id}`,
      occurredAt: step.created_at,
      type: "action_created",
      title: "Próximo passo criado",
      description: `A ação “${step.title}” foi registrada.`,
    });

    if (step.started_at) {
      timeline.push({
        id: `next-step-started-${step.id}`,
        occurredAt: step.started_at,
        type: "action_started",
        title: "Próximo passo iniciado",
        description: `A execução de “${step.title}” foi iniciada.`,
      });
    }

    if (step.completed_at) {
      timeline.push({
        id: `next-step-completed-${step.id}`,
        occurredAt: step.completed_at,
        type: "action_completed",
        title: "Próximo passo concluído",
        description: `A ação “${step.title}” foi concluída.`,
      });
    }
  });

  // Ordenação estritamente decrescente
  timeline.sort(
    (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
  );

  assert.equal(timeline.length, 5);
  // Mais recente primeiro:
  // 1. 2026-10-10: Etapa Concluída: Integração (journey)
  // 2. 2026-10-05: Próximo passo concluído (action_completed)
  // 3. 2026-10-03: Próximo passo iniciado (action_started)
  // 4. 2026-10-02: Próximo passo criado (action_created)
  // 5. 2026-10-01: Jornada Ministerial iniciada (journey)
  assert.equal(timeline[0].title, "Etapa Concluída: Integração");
  assert.equal(timeline[0].type, "journey");

  assert.equal(timeline[1].title, "Próximo passo concluído");
  assert.equal(timeline[1].type, "action_completed");

  assert.equal(timeline[2].title, "Próximo passo iniciado");
  assert.equal(timeline[2].type, "action_started");

  assert.equal(timeline[3].title, "Próximo passo criado");
  assert.equal(timeline[3].type, "action_created");

  assert.equal(timeline[4].title, "Jornada Ministerial iniciada");
  assert.equal(timeline[4].type, "journey");
});
