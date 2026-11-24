import test from "node:test";
import assert from "node:assert/strict";
import {
  CANONICAL_PRIORITIES,
  isValidPriority,
  getEligibleNextStepTemplates,
  NEXT_STEP_TEMPLATES,
} from "../src/lib/next-step-templates";

test("Pacote 75.53 — Pastoreio e Próximos Passos: Prioridades Canônicas Rigorosas", () => {
  // As 4 prioridades canônicas do sistema
  assert.deepEqual(CANONICAL_PRIORITIES, ["low", "medium", "high", "urgent"]);

  // Validador de tipo deve aprovar apenas as 4
  assert.equal(isValidPriority("low"), true);
  assert.equal(isValidPriority("medium"), true);
  assert.equal(isValidPriority("high"), true);
  assert.equal(isValidPriority("urgent"), true);

  // Valores arbitrários ou legados devem ser terminantemente rejeitados
  assert.equal(isValidPriority("critical"), false);
  assert.equal(isValidPriority("top"), false);
  assert.equal(isValidPriority("normal"), false);
  assert.equal(isValidPriority(""), false);
  assert.equal(isValidPriority(null), false);
  assert.equal(isValidPriority(undefined), false);
});

test("Pacote 75.53 — Pastoreio e Próximos Passos: Filtragem de Templates por Marcos Concluídos", () => {
  // Cenário: Pessoa já concluiu os marcos 'first_contact', 'integration' e 'community_life'
  const completedMilestones = ["first_contact", "integration", "community_life"];

  const eligibleTemplates = getEligibleNextStepTemplates(completedMilestones);

  // Nenhum template relacionado a 'integration' ou 'community_life' deve ser retornado
  assert.ok(!eligibleTemplates.some((t) => t.relatedMilestoneKey === "integration"));
  assert.ok(!eligibleTemplates.some((t) => t.relatedMilestoneKey === "community_life"));

  // Mas templates de marcos futuros (como 'baptism', 'growth', 'spiritual_gifts') e gerais devem estar presentes
  assert.ok(eligibleTemplates.some((t) => t.relatedMilestoneKey === "baptism"));
  assert.ok(eligibleTemplates.some((t) => t.relatedMilestoneKey === "growth"));
  assert.ok(eligibleTemplates.some((t) => t.relatedMilestoneKey === "spiritual_gifts"));
  assert.ok(eligibleTemplates.some((t) => t.id === "pastoral_contact"));
});

test("Pacote 75.53 — Pastoreio e Próximos Passos: Priorização do Marco Atual no Topo", () => {
  // Cenário: O marco atual da pessoa é 'growth' (Crescimento)
  const currentMilestoneKey = "growth";
  const completedMilestones = ["first_contact", "integration"];

  const eligibleTemplates = getEligibleNextStepTemplates(completedMilestones, currentMilestoneKey);

  // O primeiro template elegível deve pertencer ao marco atual 'growth'
  assert.equal(eligibleTemplates[0].relatedMilestoneKey, "growth");

  // O template genérico 'custom_action' deve sempre estar posicionado no final
  const lastTemplate = eligibleTemplates[eligibleTemplates.length - 1];
  assert.equal(lastTemplate.id, "custom_action");
});
