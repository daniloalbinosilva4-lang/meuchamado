/**
 * Fase 5 (Cuidado Integral P1 — Membros & Voluntários)
 * Identificação determinística e factual de lacunas operacionais de cuidado:
 *   1. Membros sem interação registrada nos últimos 30 dias.
 *   2. Voluntários ativos em ministérios sem cuidador de referência ou discipulador ativo.
 *
 * REGRA DE NEGÓCIO INVIOLÁVEL:
 * Nunca pontuar espiritualidade nem rotular ausência operacional como crise espiritual.
 */

export type IntegralCareGapKind = "member_no_recent_interaction" | "volunteer_unassigned_care";

export type IntegralCareItem = {
  personId: string;
  fullName: string;
  kind: IntegralCareGapKind;
  label: string;
  detail: string;
  daysWithoutInteraction: number | null;
  ministryNames: string[];
  href: string;
};

export type IntegralCareSummary = {
  membersWithoutRecentInteractionCount: number;
  volunteersWithoutCareCount: number;
  items: IntegralCareItem[];
};

export function buildIntegralCareCoverage(input: {
  referenceDate: Date;
  people: Array<{ id: string; full_name: string; situation: string }>;
  latestEventByPersonId: Map<string, string>;
  activeMinistryNamesByPersonId: Map<string, string[]>;
  activeCaregiverPersonIds: Set<string>;
  responsiblePersonByPersonId: Map<string, string | null>;
  openNextStepPersonIds: Set<string>;
}): IntegralCareSummary {
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const refMs = input.referenceDate.getTime();
  const items: IntegralCareItem[] = [];
  let membersCount = 0;
  let volunteersCount = 0;

  for (const person of input.people) {
    if (person.situation === "archived" || person.situation === "visitor") {
      continue;
    }

    const activeMinistries = input.activeMinistryNamesByPersonId.get(person.id) ?? [];
    const hasActiveCaregiver = input.activeCaregiverPersonIds.has(person.id);
    const hasDiscipler = Boolean(input.responsiblePersonByPersonId.get(person.id));
    const hasOpenStep = input.openNextStepPersonIds.has(person.id);

    const lastEventIso = input.latestEventByPersonId.get(person.id) ?? null;
    const daysSinceEvent = lastEventIso
      ? Math.max(0, Math.floor((refMs - new Date(lastEventIso).getTime()) / (24 * 60 * 60 * 1000)))
      : null;

    if (activeMinistries.length > 0 && !hasActiveCaregiver && !hasDiscipler) {
      volunteersCount++;
      items.push({
        personId: person.id,
        fullName: person.full_name,
        kind: "volunteer_unassigned_care",
        label: "Voluntário sem acompanhamento designado",
        detail: `Atua em ${activeMinistries.join(", ")} e ainda não possui cuidador ou discipulador ativo.`,
        daysWithoutInteraction: daysSinceEvent,
        ministryNames: activeMinistries,
        href: `/pessoas/${person.id}`,
      });
      continue;
    }

    const isStaleInteraction =
      !lastEventIso || refMs - new Date(lastEventIso).getTime() > thirtyDaysMs;

    if (
      (person.situation === "member" || person.situation === "active") &&
      isStaleInteraction &&
      !hasOpenStep
    ) {
      membersCount++;
      items.push({
        personId: person.id,
        fullName: person.full_name,
        kind: "member_no_recent_interaction",
        label: "Sem interação registrada (>30 dias)",
        detail:
          daysSinceEvent !== null
            ? `Último registro operacional há ${daysSinceEvent} dias.`
            : "Sem registro recente de acompanhamento na timeline.",
        daysWithoutInteraction: daysSinceEvent,
        ministryNames: activeMinistries,
        href: `/pessoas/${person.id}`,
      });
    }
  }

  return {
    membersWithoutRecentInteractionCount: membersCount,
    volunteersWithoutCareCount: volunteersCount,
    items,
  };
}
