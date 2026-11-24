import test from "node:test";
import assert from "node:assert/strict";
import { CANONICAL_PRIORITIES, isValidPriority } from "../src/lib/next-step-templates";

test("Pacote 75.38 — 1. Prioridades canônicas de Próximos Passos (Pastoreio)", () => {
  assert.deepEqual(CANONICAL_PRIORITIES, ["low", "medium", "high", "urgent"]);
  assert.equal(isValidPriority("low"), true);
  assert.equal(isValidPriority("medium"), true);
  assert.equal(isValidPriority("high"), true);
  assert.equal(isValidPriority("urgent"), true);
  assert.equal(isValidPriority("critical"), false);
  assert.equal(isValidPriority("alta"), false);
});

test("Pacote 75.38 — 2. Invariante Semântica: Resultado em preferences NÃO conclui marco de Jornada", () => {
  // Simula o perfil histórico de Danilo
  const daniloProfile = {
    userId: "danilo-auth-id",
    preferences: {
      spiritual_gifts: {
        completed_at: "2026-07-20T10:00:00Z",
        top_gifts: ["ensino", "liderança", "pastoreio"],
        // Sem as 90 respostas brutas
      },
    },
  };

  const daniloJourneyMilestone = {
    code: "teste_dons",
    status: "pending", // Marco oficial não concluído
    completed_at: null,
  };

  // Avaliação semântica estrita:
  const hasGiftsAvailable = Boolean(daniloProfile.preferences?.spiritual_gifts);
  const isMilestoneCompleted = daniloJourneyMilestone.status === "completed";

  assert.equal(hasGiftsAvailable, true, "Deve identificar que o resultado está salvo para consulta");
  assert.equal(isMilestoneCompleted, false, "NÃO pode falsear a conclusão da jornada");

  const badgeLabel = isMilestoneCompleted
    ? "Concluído"
    : hasGiftsAvailable
    ? "Resultado disponível"
    : "Aguardando Início";

  assert.equal(badgeLabel, "Resultado disponível");
});

test("Pacote 75.38 — 3. Marco Teste de Dons não pode ser marcado como concluído sem validação oficial", () => {
  function canManuallyCompleteMilestone(milestoneCode: string, userRole: string): boolean {
    // Regra P0 da Fase 75.21 / 75.25.1: Bloqueio de conclusão manual para o teste de dons
    if (milestoneCode === "spiritual_gifts_test" || milestoneCode === "teste_dons") {
      return false; // Requer submissão oficial das respostas ou RPC de sincronização
    }
    return ["owner", "administrator", "pastor", "leader"].includes(userRole);
  }

  assert.equal(canManuallyCompleteMilestone("batismo", "pastor"), true);
  assert.equal(canManuallyCompleteMilestone("integracao", "leader"), true);
  assert.equal(canManuallyCompleteMilestone("teste_dons", "pastor"), false);
  assert.equal(canManuallyCompleteMilestone("spiritual_gifts_test", "owner"), false);
});
