import test from "node:test";
import assert from "node:assert";
import {
  calculateDemographicMetrics,
  calculateNextStepsMetrics,
  calculateDiscipleshipMetrics,
} from "../src/types/reports";

test("Relatórios: 1. Agrega métricas demográficas corretamente", () => {
  const people = [
    { situation: "member" },
    { situation: "member" },
    { situation: "visitor" },
    { situation: "active" },
    { situation: "inactive" },
    { situation: "archived" },
  ];

  const metrics = calculateDemographicMetrics(people);
  assert.strictEqual(metrics.totalPeople, 6);
  assert.strictEqual(metrics.membersCount, 2);
  assert.strictEqual(metrics.visitorsCount, 1);
  assert.strictEqual(metrics.activeCount, 1);
  assert.strictEqual(metrics.inactiveCount, 1);
  assert.strictEqual(metrics.archivedCount, 1);
});

test("Relatórios: 2. Calcula taxa de conclusão de próximos passos excluindo cancelados", () => {
  const steps = [
    { status: "completed" },
    { status: "completed" },
    { status: "pending" },
    { status: "in_progress" },
    { status: "cancelled" },
  ];

  const metrics = calculateNextStepsMetrics(steps);
  assert.strictEqual(metrics.total, 5);
  assert.strictEqual(metrics.completed, 2);
  assert.strictEqual(metrics.cancelled, 1);
  // Concluídos (2) / (Total - Cancelados = 4) = 50%
  assert.strictEqual(metrics.completionRatePercent, 50);
});

test("Relatórios: 3. Calcula cobertura de discipulado e média de progresso", () => {
  const journeys = [
    { status: "active", progress_percent: 50, responsible_person_id: "leader-1" },
    { status: "active", progress_percent: 70, responsible_person_id: "leader-2" },
    { status: "completed", progress_percent: 100, responsible_person_id: null },
  ];

  const totalMembers = 10;
  const metrics = calculateDiscipleshipMetrics(journeys, totalMembers);

  assert.strictEqual(metrics.totalJourneys, 3);
  assert.strictEqual(metrics.activeJourneys, 2);
  assert.strictEqual(metrics.completedJourneys, 1);
  assert.strictEqual(metrics.disciplesWithMentorCount, 2);
  // (50 + 70 + 100) / 3 = 73.33 -> 73%
  assert.strictEqual(metrics.averageProgressPercent, 73);
  // 3 jornadas / 10 membros = 30%
  assert.strictEqual(metrics.discipleshipCoveragePercent, 30);
});

test("Relatórios: 4. Trata lista vazia sem divisão por zero", () => {
  const emptySteps = calculateNextStepsMetrics([]);
  assert.strictEqual(emptySteps.total, 0);
  assert.strictEqual(emptySteps.completionRatePercent, 0);

  const emptyDiscipleship = calculateDiscipleshipMetrics([], 0);
  assert.strictEqual(emptyDiscipleship.totalJourneys, 0);
  assert.strictEqual(emptyDiscipleship.averageProgressPercent, 0);
  assert.strictEqual(emptyDiscipleship.discipleshipCoveragePercent, 0);
});

test("Relatórios & Inteligência: 5. Cuidado Integral P1, BI Executivo e Dons x Ministérios", async () => {
  const { buildIntegralCareCoverage } = await import("../src/lib/care/integral-coverage");
  const {
    calculateExecutiveBiMetrics,
    buildMinistryGiftRecommendations,
  } = await import("../src/lib/reports/executive-intelligence");

  const refDate = new Date("2026-11-21T12:00:00Z");
  const care = buildIntegralCareCoverage({
    referenceDate: refDate,
    people: [
      { id: "p-member", full_name: "Membro Antigo", situation: "member" },
      { id: "p-vol", full_name: "Voluntário Sem Cuidado", situation: "active" },
      { id: "p-visitor", full_name: "Visitante Recente", situation: "visitor" },
    ],
    latestEventByPersonId: new Map([["p-member", "2026-09-01T12:00:00Z"]]),
    activeMinistryNamesByPersonId: new Map([["p-vol", ["Atmosfera"]]]),
    activeCaregiverPersonIds: new Set(),
    responsiblePersonByPersonId: new Map(),
    openNextStepPersonIds: new Set(),
  });

  assert.strictEqual(care.membersWithoutRecentInteractionCount, 1);
  assert.strictEqual(care.volunteersWithoutCareCount, 1);
  assert.strictEqual(care.items.length, 2);

  const bi = calculateExecutiveBiMetrics({
    people: [
      { id: "v1", situation: "visitor", origin: "visitor_reception" },
      { id: "v2", situation: "member", origin: "visitor_reception" },
    ],
    lifeMemberPersonIds: new Set(["v2"]),
    journeys: [{ person_id: "v2", responsible_person_id: "leader-1", status: "active" }],
    activeMinistryPersonIds: new Set(["v2"]),
  });
  assert.strictEqual(bi.totalVisitorsRecorded, 2);
  assert.strictEqual(bi.visitorsConvertedToMembers, 1);
  assert.strictEqual(bi.lifeToDiscipleshipConversionPercent, 100);
  assert.strictEqual(bi.ministryEngagementPercent, 50);

  const recs = buildMinistryGiftRecommendations({
    people: [{ id: "p-1", full_name: "Carlos Dons", situation: "member" }],
    topGiftsByPersonId: new Map([["p-1", ["Hospitalidade", "Ajuda"]]]),
    activeMinistryPersonIds: new Set(),
    ministries: [
      { id: "m-1", name: "Atmosfera" },
      { id: "m-2", name: "Louvor" },
    ],
    currentStageByPersonId: new Map([["p-1", "Descoberta do Chamado"]]),
  });

  assert.strictEqual(recs.length, 1);
  assert.strictEqual(recs[0]?.suggestedMinistryName, "Atmosfera");
});
