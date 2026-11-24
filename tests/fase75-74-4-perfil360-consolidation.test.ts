import test from "node:test";
import assert from "node:assert";
import {
  buildDeterministicCareGuidance,
  splitTimelineAndPastoralNotes,
} from "@/lib/pessoas/profile-guidance";

test("Perfil 360°: splitTimelineAndPastoralNotes oculta estritamente registros pastoral para não-pastor/owner", () => {
  const events = [
    { id: "1", title: "Teste de Dons concluído", visibility: "leaders" },
    { id: "2", title: "Nota Confidencial", visibility: "pastoral" },
    { id: "3", title: "Encontro de Discipulado", visibility: "leaders" },
  ];

  const forLeader = splitTimelineAndPastoralNotes(events, "leader");
  assert.strictEqual(forLeader.canViewPastoral, false);
  assert.strictEqual(forLeader.operationalEvents.length, 2);
  assert.strictEqual(forLeader.pastoralEvents.length, 0);

  const forDiscipler = splitTimelineAndPastoralNotes(events, "discipler");
  assert.strictEqual(forDiscipler.canViewPastoral, false);
  assert.strictEqual(forDiscipler.pastoralEvents.length, 0);

  const forAdmin = splitTimelineAndPastoralNotes(events, "administrator");
  assert.strictEqual(forAdmin.canViewPastoral, false);
  assert.strictEqual(forAdmin.pastoralEvents.length, 0);

  const forPastor = splitTimelineAndPastoralNotes(events, "pastor");
  assert.strictEqual(forPastor.canViewPastoral, true);
  assert.strictEqual(forPastor.operationalEvents.length, 2);
  assert.strictEqual(forPastor.pastoralEvents.length, 1);
  assert.strictEqual(forPastor.pastoralEvents[0]?.id, "2");

  const forOwner = splitTimelineAndPastoralNotes(events, "owner");
  assert.strictEqual(forOwner.canViewPastoral, true);
  assert.strictEqual(forOwner.pastoralEvents.length, 1);
});

test("Perfil 360°: buildDeterministicCareGuidance gera orientações factuais sem inventar scores", () => {
  const ref = new Date("2026-11-21T15:00:00.000Z");

  const guidanceVisitorOverdue = buildDeterministicCareGuidance({
    personId: "p-1",
    situation: "visitor",
    hasJourney: false,
    journeyStatus: null,
    hasResponsibleLeader: false,
    hasCaregiver: false,
    hasActiveLife: false,
    lifeName: null,
    hasGiftsResult: false,
    openNextStep: {
      id: "step-1",
      title: "Primeiro Contato com Visitante",
      dueAt: "2026-11-21T12:00:00.000Z",
      status: "pending",
    },
    referenceDate: ref,
  });

  const openStepItem = guidanceVisitorOverdue.find((g) => g.id === "open-step");
  assert.ok(openStepItem);
  assert.strictEqual(openStepItem?.tone, "urgent");
  assert.ok(guidanceVisitorOverdue.some((g) => g.id === "no-journey"));
  assert.ok(guidanceVisitorOverdue.some((g) => g.id === "no-gifts"));
  assert.ok(guidanceVisitorOverdue.some((g) => g.id === "no-caregiver"));

  const guidanceMemberComplete = buildDeterministicCareGuidance({
    personId: "p-2",
    situation: "member",
    hasJourney: true,
    journeyStatus: "active",
    hasResponsibleLeader: true,
    hasCaregiver: true,
    hasActiveLife: true,
    lifeName: "Life Central",
    hasGiftsResult: true,
    openNextStep: null,
    referenceDate: ref,
  });

  assert.ok(guidanceMemberComplete.some((g) => g.id === "in-life" && g.tone === "ok"));
  assert.strictEqual(guidanceMemberComplete.some((g) => g.id === "no-gifts"), false);
  assert.strictEqual(guidanceMemberComplete.some((g) => g.id === "no-discipler"), false);
});
