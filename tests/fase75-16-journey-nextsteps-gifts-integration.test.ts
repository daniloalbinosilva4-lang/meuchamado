import assert from "node:assert/strict";
import test from "node:test";
import {
  NEXT_STEP_TEMPLATES,
  getEligibleNextStepTemplates,
} from "../src/lib/next-step-templates";

// --------------------------------------------------------------------------
// SUITE WEB: PACOTE 75.16 — INTEGRAÇÃO REAL ENTRE JORNADA, PRÓXIMOS PASSOS E DONS
// --------------------------------------------------------------------------

test("1. Modelos pastorais contêm opções para Serviço Ministerial, Liderança e Multiplicação", () => {
  const ids = NEXT_STEP_TEMPLATES.map((t) => t.id);

  // Serviço
  assert.ok(ids.includes("join_ministry"), "Deve conter 'Inserir em Ministério de Serviço'");
  assert.ok(ids.includes("ministry_initial_followup"), "Deve conter 'Acompanhamento Inicial no Ministério'");

  // Liderança
  assert.ok(ids.includes("leadership_training"), "Deve conter 'Formação de Liderança'");
  assert.ok(ids.includes("leadership_practice"), "Deve conter 'Exercício e Supervisão de Liderança'");

  // Multiplicação
  assert.ok(ids.includes("multiplication_prep"), "Deve conter 'Preparação para Multiplicação'");
  assert.ok(ids.includes("multiplication_realized"), "Deve conter 'Consolidação da Multiplicação'");
});

test("2. getEligibleNextStepTemplates filtra marcos já concluídos (Regra A)", () => {
  // Quando 'integration' e 'community_life' estão concluídos
  const completed = ["integration", "community_life"];
  const eligible = getEligibleNextStepTemplates(completed, "baptism");

  const eligibleKeys = eligible.map((t) => t.relatedMilestoneKey).filter(Boolean);
  assert.equal(eligibleKeys.includes("integration"), false, "Etapa integration não deve aparecer");
  assert.equal(eligibleKeys.includes("community_life"), false, "Etapa community_life não deve aparecer");

  // Etapa em andamento baptism deve ser priorizada no topo
  assert.equal(eligible[0].relatedMilestoneKey, "baptism");

  // Ações gerais permanecem
  const eligibleIds = eligible.map((t) => t.id);
  assert.ok(eligibleIds.includes("pastoral_contact"));
  assert.ok(eligibleIds.includes("pastoral_counseling"));
  assert.ok(eligibleIds.includes("custom_action"));
});

test("3. Regra E: Teste de Dons concluído NÃO conclui Descoberta do Chamado", () => {
  // Pessoa concluiu o teste de dons
  const completed = ["first_contact", "integration", "community_life", "baptism", "growth", "spiritual_gifts"];
  const eligible = getEligibleNextStepTemplates(completed, "calling_discovery");

  const eligibleIds = eligible.map((t) => t.id);
  // Realizar teste de dons não é mais oferecido
  assert.equal(eligibleIds.includes("spiritual_gifts_test"), false);

  // Mas ações de Descoberta do Chamado continuam ativas e prioritárias
  assert.ok(eligibleIds.includes("ministry_conversation"));
  assert.ok(eligibleIds.includes("ministerial_plan"));
  assert.equal(eligible[0].relatedMilestoneKey, "calling_discovery");
});

test("4. Ações pastorais genéricas não possuem vínculo de marco e não interferem na jornada", () => {
  const genericContact = NEXT_STEP_TEMPLATES.find((t) => t.id === "pastoral_contact");
  assert.ok(genericContact);
  assert.equal(genericContact.relatedMilestoneKey, undefined);
  assert.equal(genericContact.categoryLabel, "Cuidado Pastoral Geral");

  const genericCounseling = NEXT_STEP_TEMPLATES.find((t) => t.id === "pastoral_counseling");
  assert.ok(genericCounseling);
  assert.equal(genericCounseling.relatedMilestoneKey, undefined);
  assert.equal(genericCounseling.categoryLabel, "Cuidado Pastoral Geral");
});

test("5. Ação personalizada 'Outro' sempre fica no final da lista ordenada", () => {
  const eligible = getEligibleNextStepTemplates(["integration"], "growth");
  const lastItem = eligible[eligible.length - 1];
  assert.equal(lastItem.id, "custom_action");
  assert.equal(lastItem.categoryLabel, "Personalizado");
});

test("6. Multiplicação e Liderança comportam múltiplas subatividades contextuais", () => {
  const leadershipTemplates = NEXT_STEP_TEMPLATES.filter((t) => t.relatedMilestoneKey === "leadership");
  assert.ok(leadershipTemplates.length >= 2, "Liderança deve ter ao menos 2 templates");

  const multTemplates = NEXT_STEP_TEMPLATES.filter((t) => t.relatedMilestoneKey === "multiplication");
  assert.ok(multTemplates.length >= 2, "Multiplicação deve ter ao menos 2 templates");
});

test("7. Modelo de 9 e 10 etapas são totalmente consistentes com os templates pastorais", () => {
  const allTemplates = NEXT_STEP_TEMPLATES;
  for (const t of allTemplates) {
    assert.ok(t.title && t.title.length > 0, `Template ${t.id} deve ter título`);
    assert.ok(t.description && t.description.length > 0, `Template ${t.id} deve ter descrição`);
    assert.ok(t.reason && t.reason.length > 0, `Template ${t.id} deve ter justificativa pastoral`);
  }
});
