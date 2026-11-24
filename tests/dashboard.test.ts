import test from "node:test";
import assert from "node:assert";

interface AggregationInput {
  people: Array<{ situation: string }>;
  ministries: Array<{ id: string; is_active: boolean }>;
  journeys: Array<{ id: string; status: string }>;
  nextSteps: Array<{ status: string }>;
}

function calculateDashboardMetrics(data: AggregationInput) {
  const peopleCounts = { total: 0, members: 0, visitors: 0, active: 0, inactive: 0 };
  data.people.forEach((p) => {
    peopleCounts.total++;
    if (p.situation === "member") peopleCounts.members++;
    else if (p.situation === "visitor") peopleCounts.visitors++;
    else if (p.situation === "active") peopleCounts.active++;
    else if (p.situation === "inactive") peopleCounts.inactive++;
  });

  const activeMinistries = data.ministries.filter((m) => m.is_active).length;
  const activeJourneys = data.journeys.filter((j) => j.status === "active" || j.status === "not_started").length;

  const nextStepsCounts = { pending: 0, in_progress: 0, completed: 0, open: 0 };
  data.nextSteps.forEach((s) => {
    if (s.status === "pending") {
      nextStepsCounts.pending++;
      nextStepsCounts.open++;
    } else if (s.status === "in_progress") {
      nextStepsCounts.in_progress++;
      nextStepsCounts.open++;
    } else if (s.status === "completed") {
      nextStepsCounts.completed++;
    }
  });

  return {
    peopleCounts,
    activeMinistries,
    activeJourneys,
    nextStepsCounts,
  };
}

test("Dashboard Administrativo: 1. Agregação precisa de pessoas por situação", () => {
  const input: AggregationInput = {
    people: [
      { situation: "member" },
      { situation: "member" },
      { situation: "visitor" },
      { situation: "active" },
      { situation: "inactive" },
    ],
    ministries: [{ id: "1", is_active: true }, { id: "2", is_active: false }],
    journeys: [{ id: "j1", status: "active" }, { id: "j2", status: "completed" }],
    nextSteps: [{ status: "pending" }, { status: "in_progress" }, { status: "completed" }],
  };

  const metrics = calculateDashboardMetrics(input);

  assert.strictEqual(metrics.peopleCounts.total, 5);
  assert.strictEqual(metrics.peopleCounts.members, 2);
  assert.strictEqual(metrics.peopleCounts.visitors, 1);
  assert.strictEqual(metrics.peopleCounts.active, 1);
  assert.strictEqual(metrics.peopleCounts.inactive, 1);
  assert.strictEqual(metrics.activeMinistries, 1);
  assert.strictEqual(metrics.activeJourneys, 1);
  assert.strictEqual(metrics.nextStepsCounts.open, 2);
  assert.strictEqual(metrics.nextStepsCounts.completed, 1);
});

test("Dashboard Administrativo: 2. Empty state quando igreja não possui dados cadastrados", () => {
  const input: AggregationInput = {
    people: [],
    ministries: [],
    journeys: [],
    nextSteps: [],
  };

  const metrics = calculateDashboardMetrics(input);

  assert.strictEqual(metrics.peopleCounts.total, 0);
  assert.strictEqual(metrics.peopleCounts.members, 0);
  assert.strictEqual(metrics.activeMinistries, 0);
  assert.strictEqual(metrics.nextStepsCounts.open, 0);
});

test("Dashboard Administrativo: 3. Formatação segura de dados para Recharts", () => {
  const peopleCounts = { total: 10, members: 6, visitors: 3, active: 1, inactive: 0 };
  const chartData = [
    { name: "Membros", count: peopleCounts.members, color: "#0B1D36" },
    { name: "Visitantes", count: peopleCounts.visitors, color: "#C4A35A" },
    { name: "Ativos", count: peopleCounts.active, color: "#10B981" },
    { name: "Inativos", count: peopleCounts.inactive, color: "#9CA3AF" },
  ];

  assert.strictEqual(chartData.length, 4);
  assert.strictEqual(chartData[0]?.name, "Membros");
  assert.strictEqual(chartData[0]?.count, 6);
  assert.strictEqual(chartData[1]?.count, 3);
});
