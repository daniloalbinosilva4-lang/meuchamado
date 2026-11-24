import {
  calculateJourneyProgress,
  isSpiritualGiftsMilestone,
} from "@/lib/journey/church-journey-service";

export { isSpiritualGiftsMilestone };

export type RetroactiveMilestoneCandidate = {
  id: string;
  internal_key?: string | null;
  display_name?: string | null;
  completion_type?: string | null;
  position?: number | null;
  is_required?: boolean;
  is_active?: boolean;
  is_archived?: boolean;
};

export type RetroactiveSelectionValidationResult =
  | {
      ok: true;
      completedIds: string[];
      completedSet: Set<string>;
      nextManualMilestoneId: string | null;
      nextManualMilestoneName: string | null;
      progressPercent: number;
      journeyCompleted: boolean;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Valida a seleção múltipla de etapas já concluídas para membros antigos.
 * REGRA OBRIGATÓRIA P0: Nenhuma etapa vinculada ao Teste de Dons Espirituais
 * pode ser marcada manualmente ou retroativamente sem a execução real do teste.
 */
export function validateRetroactiveCompletedMilestones(
  activeMilestones: RetroactiveMilestoneCandidate[],
  completedMilestoneIds: string[],
): RetroactiveSelectionValidationResult {
  const uniqueIds = Array.from(
    new Set(
      completedMilestoneIds
        .map((id) => (typeof id === "string" ? id.trim() : ""))
        .filter(Boolean),
    ),
  );

  const milestoneById = new Map<string, RetroactiveMilestoneCandidate>();
  for (const milestone of activeMilestones) {
    if (milestone.is_active !== false && milestone.is_archived !== true) {
      milestoneById.set(milestone.id, milestone);
    }
  }

  for (const id of uniqueIds) {
    const milestone = milestoneById.get(id);
    if (!milestone) {
      return {
        ok: false,
        error: "Uma ou mais etapas selecionadas não pertencem à jornada ativa desta igreja.",
      };
    }

    if (isSpiritualGiftsMilestone(milestone)) {
      return {
        ok: false,
        error:
          "A etapa de Teste de Dons não pode ser marcada como concluída manualmente ou retroativamente sem a execução real do teste.",
      };
    }
  }

  const completedSet = new Set(uniqueIds);
  const sortedActive = [...milestoneById.values()].sort(
    (a, b) => (a.position ?? 0) - (b.position ?? 0),
  );

  const nextManualMilestone =
    sortedActive.find(
      (milestone) =>
        !completedSet.has(milestone.id) && !isSpiritualGiftsMilestone(milestone),
    ) ?? null;

  const progress = calculateJourneyProgress(sortedActive, completedSet);
  const journeyCompleted =
    progress.isConfigured &&
    progress.totalRequired > 0 &&
    progress.completedRequired >= progress.totalRequired;

  return {
    ok: true,
    completedIds: uniqueIds,
    completedSet,
    nextManualMilestoneId: journeyCompleted ? null : (nextManualMilestone?.id ?? null),
    nextManualMilestoneName: journeyCompleted
      ? null
      : (nextManualMilestone?.display_name ?? null),
    progressPercent: progress.progressPercent,
    journeyCompleted,
  };
}
