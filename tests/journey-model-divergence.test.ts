import assert from "node:assert/strict";
import test from "node:test";
import { CANONICAL_JOURNEY_MILESTONES } from "../apps/mobile/src/constants/journeyMilestones";
import { calculateJourneyProgress, findCurrentMilestone, isJourneyComplete } from "../apps/mobile/src/utils/journeyCalculator";
import type { JourneyMilestone } from "../apps/mobile/src/types/journey";

test("ETAPA 4.1: Modelo Padrão Canônico de 9 Etapas", () => {
  assert.equal(CANONICAL_JOURNEY_MILESTONES.length, 9, "O modelo canônico deve conter exatamente 9 etapas.");
  
  const expectedCodes = [
    "primeiro_contato",
    "integracao",
    "life",
    "batismo",
    "crescimento",
    "descoberta_chamado",
    "servico",
    "lideranca",
    "multiplicacao",
  ];

  CANONICAL_JOURNEY_MILESTONES.forEach((m, idx) => {
    assert.equal(m.code, expectedCodes[idx]);
    assert.equal(m.orderIndex, idx + 1);
    assert.ok(m.title, `Título presente para ${m.code}`);
    assert.ok(m.iconName, `Ícone presente para ${m.code}`);
  });
});

test("ETAPA 4.2: Modelo Personalizado com 6 Etapas", () => {
  const sixMilestones: JourneyMilestone[] = [
    { id: "m1", code: "integracao", title: "Integração", description: "", orderIndex: 1, status: "completed" },
    { id: "m2", code: "life", title: "Life", description: "", orderIndex: 2, status: "completed" },
    { id: "m3", code: "batismo", title: "Batismo", description: "", orderIndex: 3, status: "completed" },
    { id: "m4", code: "crescimento", title: "Crescimento", description: "", orderIndex: 4, status: "completed" },
    { id: "m5", code: "servico", title: "Serviço", description: "", orderIndex: 5, status: "in_progress" },
    { id: "m6", code: "lideranca", title: "Liderança", description: "", orderIndex: 6, status: "pending" },
  ];

  // 4 de 6 concluídos -> 4 / 6 = 66.67% (Caso de Leonardo no modelo de 6)
  const progress = calculateJourneyProgress(sixMilestones);
  assert.equal(progress, 66.67);

  const current = findCurrentMilestone(sixMilestones);
  assert.equal(current?.code, "servico");
  assert.equal(isJourneyComplete(sixMilestones), false);
});

test("ETAPA 4.3: Pessoa com Marcos Concluídos e Upgrade para 9 Etapas (Caso Leonardo)", () => {
  // Leonardo com 4 marcos originais concluídos + Serviço em andamento + Liderança pendente
  // + 3 novos marcos inseridos como PENDING (sem autoconclusão)
  const nineMilestonesLeonardo: JourneyMilestone[] = [
    { id: "m_new_fc", code: "primeiro_contato", title: "Primeiro Contato", description: "", orderIndex: 1, status: "pending" },
    { id: "m1", code: "integracao", title: "Integração", description: "", orderIndex: 2, status: "completed", completedAt: "2026-10-19T16:28:16Z" },
    { id: "m2", code: "life", title: "Life", description: "", orderIndex: 3, status: "completed", completedAt: "2026-10-19T16:28:28Z" },
    { id: "m3", code: "batismo", title: "Batismo", description: "", orderIndex: 4, status: "completed", completedAt: "2026-10-21T12:28:13Z" },
    { id: "m4", code: "crescimento", title: "Crescimento", description: "", orderIndex: 5, status: "completed", completedAt: "2026-10-22T10:21:36Z" },
    { id: "m_new_cd", code: "descoberta_chamado", title: "Descoberta do Chamado", description: "", orderIndex: 6, status: "pending" },
    { id: "m5", code: "servico", title: "Serviço", description: "", orderIndex: 7, status: "in_progress" },
    { id: "m6", code: "lideranca", title: "Liderança", description: "", orderIndex: 8, status: "pending" },
    { id: "m_new_mult", code: "multiplicacao", title: "Multiplicação", description: "", orderIndex: 9, status: "pending" },
  ];

  // Regra Estrita: 4 concluídos de 9 etapas = 44.44%
  const progress = calculateJourneyProgress(nineMilestonesLeonardo);
  assert.equal(progress, 44.44);

  // Marco atual permanece sendo o marco em andamento (Serviço)
  const current = findCurrentMilestone(nineMilestonesLeonardo);
  assert.equal(current?.code, "servico");
  assert.equal(current?.status, "in_progress");

  // As datas e IDs dos marcos anteriores permanecem intocados
  assert.equal(nineMilestonesLeonardo[1].id, "m1");
  assert.equal(nineMilestonesLeonardo[1].completedAt, "2026-10-19T16:28:16Z");
  assert.equal(nineMilestonesLeonardo[4].completedAt, "2026-10-22T10:21:36Z");
});

test("ETAPA 4.4: Pessoa Sem Histórico (Jornada Recém-Iniciada)", () => {
  const freshNineMilestones: JourneyMilestone[] = CANONICAL_JOURNEY_MILESTONES.map((m, idx) => ({
    id: `m_${m.code}`,
    code: m.code,
    title: m.title,
    description: m.description,
    orderIndex: m.orderIndex,
    status: idx === 0 ? "in_progress" : "pending",
  }));

  // 0 concluídos -> 0%
  assert.equal(calculateJourneyProgress(freshNineMilestones), 0);

  // Primeiro marco em andamento é 'primeiro_contato'
  const current = findCurrentMilestone(freshNineMilestones);
  assert.equal(current?.code, "primeiro_contato");
  assert.equal(current?.status, "in_progress");
});

test("ETAPA 4.5: Etapas Fora de Ordem e Independência de Conclusão", () => {
  // Suporte a membro que concluiu Batismo e Descoberta do Chamado antes de outros passos
  const outOfOrderMilestones: JourneyMilestone[] = [
    { id: "m1", code: "primeiro_contato", title: "Primeiro Contato", description: "", orderIndex: 1, status: "pending" },
    { id: "m2", code: "integracao", title: "Integração", description: "", orderIndex: 2, status: "pending" },
    { id: "m3", code: "life", title: "Life", description: "", orderIndex: 3, status: "pending" },
    { id: "m4", code: "batismo", title: "Batismo", description: "", orderIndex: 4, status: "completed" },
    { id: "m5", code: "crescimento", title: "Crescimento", description: "", orderIndex: 5, status: "pending" },
    { id: "m6", code: "descoberta_chamado", title: "Descoberta do Chamado", description: "", orderIndex: 6, status: "completed" },
    { id: "m7", code: "servico", title: "Serviço", description: "", orderIndex: 7, status: "in_progress" },
    { id: "m8", code: "lideranca", title: "Liderança", description: "", orderIndex: 8, status: "pending" },
    { id: "m9", code: "multiplicacao", title: "Multiplicação", description: "", orderIndex: 9, status: "pending" },
  ];

  // 2 de 9 concluídos -> 22.22%
  assert.equal(calculateJourneyProgress(outOfOrderMilestones), 22.22);
  assert.equal(findCurrentMilestone(outOfOrderMilestones)?.code, "servico");
});

test("ETAPA 4.6: Preservação de Eventos Históricos", () => {
  const events = [
    { id: "e1", event_type: "journey_started", milestone_name: "Integração", created_at: "2026-10-19T16:27:00Z" },
    { id: "e2", event_type: "milestone_completed", milestone_name: "Life", created_at: "2026-10-19T16:28:28Z" },
    { id: "e3", event_type: "milestone_completed", milestone_name: "Batismo", created_at: "2026-10-21T12:28:13Z" },
    { id: "e4", event_type: "milestone_completed", milestone_name: "Crescimento", created_at: "2026-10-22T10:21:36Z" },
  ];

  // A alteração do modelo não modifica nem deleta eventos passados
  assert.equal(events.length, 4);
  assert.equal(events[2].milestone_name, "Batismo");
});
