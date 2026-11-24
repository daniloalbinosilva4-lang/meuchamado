import test from "node:test";
import assert from "node:assert/strict";
import {
  projectBaptismMilestone,
  type JourneyTimelineMilestone,
} from "../src/lib/journey-timeline";

test("Pacote 75.52 — Jornada Ministerial Web: Projeção do Batismo após Life em Jornada Legada", () => {
  const legacyMilestones: JourneyTimelineMilestone[] = [
    { id: "m1", displayName: "Primeiro Contato", internalKey: "first_contact", isActive: true, position: 1 },
    { id: "m2", displayName: "Integração", internalKey: "integration", isActive: true, position: 2 },
    { id: "m3", displayName: "Life", internalKey: "community_life", isActive: true, position: 3 },
    { id: "m5", displayName: "Crescimento", internalKey: "growth", isActive: true, position: 5 },
    { id: "m6", displayName: "Descoberta de Dons", internalKey: "spiritual_gifts", isActive: true, position: 6 },
    { id: "m7", displayName: "Descoberta do Chamado", internalKey: "calling_discovery", isActive: true, position: 7 },
    { id: "m8", displayName: "Serviço", internalKey: "service", isActive: true, position: 8 },
    { id: "m9", displayName: "Liderança", internalKey: "leadership", isActive: true, position: 9 },
    { id: "m10", displayName: "Multiplicação", internalKey: "multiplication", isActive: true, position: 10 },
  ];

  const baptismDefinition: JourneyTimelineMilestone = {
    id: "m4-baptism",
    displayName: "Batismo",
    internalKey: "baptism",
    isActive: true,
    position: 4,
  };

  const projectedTrail = projectBaptismMilestone(legacyMilestones, baptismDefinition);

  // A lista deve passar de 9 para 10 marcos
  assert.equal(projectedTrail.length, 10);

  // O Batismo deve estar posicionado logo após community_life (índice 3, 4ª posição)
  const baptismIndex = projectedTrail.findIndex((m) => m.internalKey === "baptism");
  assert.equal(baptismIndex, 3);
  assert.equal(projectedTrail[baptismIndex].displayName, "Batismo");
  assert.equal(projectedTrail[baptismIndex].isProjected, true);

  // O marco imediatamente anterior é community_life
  assert.equal(projectedTrail[baptismIndex - 1].internalKey, "community_life");
  // O marco imediatamente posterior é growth
  assert.equal(projectedTrail[baptismIndex + 1].internalKey, "growth");
});

test("Pacote 75.52 — Jornada Ministerial Web: Idempotência da Projeção de Batismo", () => {
  const modelWithBaptism: JourneyTimelineMilestone[] = [
    { id: "m1", displayName: "Primeiro Contato", internalKey: "first_contact", isActive: true, position: 1 },
    { id: "m2", displayName: "Integração", internalKey: "integration", isActive: true, position: 2 },
    { id: "m3", displayName: "Life", internalKey: "community_life", isActive: true, position: 3 },
    { id: "m4", displayName: "Batismo", internalKey: "baptism", isActive: true, position: 4 },
    { id: "m5", displayName: "Crescimento", internalKey: "growth", isActive: true, position: 5 },
  ];

  const baptismDefinition: JourneyTimelineMilestone = {
    id: "m4-definition",
    displayName: "Batismo",
    internalKey: "baptism",
    isActive: true,
    position: 4,
  };

  // Se o modelo já tem o batismo, a projeção não deve duplicar o marco
  const result = projectBaptismMilestone(modelWithBaptism, baptismDefinition);
  assert.equal(result.length, 5);
  const baptismCount = result.filter((m) => m.internalKey === "baptism").length;
  assert.equal(baptismCount, 1);
});

test("Pacote 75.52 — Jornada Ministerial Web: Não Projeta se Batismo Estiver Inativo ou Nulo", () => {
  const milestones: JourneyTimelineMilestone[] = [
    { id: "m1", displayName: "Primeiro Contato", internalKey: "first_contact", isActive: true, position: 1 },
    { id: "m3", displayName: "Life", internalKey: "community_life", isActive: true, position: 2 },
  ];

  // Caso 1: nulo
  const resNull = projectBaptismMilestone(milestones, null);
  assert.equal(resNull.length, 2);

  // Caso 2: inativo
  const inactiveBaptism: JourneyTimelineMilestone = {
    id: "m4",
    displayName: "Batismo",
    internalKey: "baptism",
    isActive: false, // inativo
    position: 3,
  };
  const resInactive = projectBaptismMilestone(milestones, inactiveBaptism);
  assert.equal(resInactive.length, 2);
});
