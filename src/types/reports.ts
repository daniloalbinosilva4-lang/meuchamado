/**
 * Tipos e Funções Utilitárias para o Módulo de Relatórios e Indicadores
 * Meu Chamado - Desenvolvimento Ministerial
 */

export interface DemographicMetrics {
  totalPeople: number;
  membersCount: number;
  visitorsCount: number;
  activeCount: number;
  inactiveCount: number;
  archivedCount: number;
}

export interface NextStepsMetrics {
  total: number;
  pending: number;
  inProgress: number;
  completed: number;
  cancelled: number;
  completionRatePercent: number;
}

export interface DiscipleshipMetrics {
  totalJourneys: number;
  activeJourneys: number;
  completedJourneys: number;
  averageProgressPercent: number;
  disciplesWithMentorCount: number;
  discipleshipCoveragePercent: number;
}

export interface MinistryEngagementMetrics {
  totalMinistries: number;
  activeMinistries: number;
  totalVolunteers: number;
  averageVolunteersPerMinistry: number;
}

/**
 * Agrega e calcula métricas demográficas de pessoas.
 */
export function calculateDemographicMetrics(
  people: Array<{ situation: string }>
): DemographicMetrics {
  const totalPeople = people.length;
  let membersCount = 0;
  let visitorsCount = 0;
  let activeCount = 0;
  let inactiveCount = 0;
  let archivedCount = 0;

  for (const p of people) {
    if (p.situation === "member") membersCount++;
    else if (p.situation === "visitor") visitorsCount++;
    else if (p.situation === "active") activeCount++;
    else if (p.situation === "inactive") inactiveCount++;
    else if (p.situation === "archived") archivedCount++;
  }

  return {
    totalPeople,
    membersCount,
    visitorsCount,
    activeCount,
    inactiveCount,
    archivedCount,
  };
}

/**
 * Calcula taxa de conclusão e distribuição de próximos passos.
 */
export function calculateNextStepsMetrics(
  steps: Array<{ status: string }>
): NextStepsMetrics {
  const total = steps.length;
  let pending = 0;
  let inProgress = 0;
  let completed = 0;
  let cancelled = 0;

  for (const s of steps) {
    if (s.status === "completed") completed++;
    else if (s.status === "in_progress") inProgress++;
    else if (s.status === "cancelled") cancelled++;
    else pending++;
  }

  const finishedOrActive = total - cancelled;
  const completionRatePercent =
    finishedOrActive > 0 ? Math.round((completed / finishedOrActive) * 100) : 0;

  return {
    total,
    pending,
    inProgress,
    completed,
    cancelled,
    completionRatePercent,
  };
}

/**
 * Calcula cobertura e avanço espiritual de discipulado.
 */
export function calculateDiscipleshipMetrics(
  journeys: Array<{
    status: string;
    progress_percent?: number | string | null;
    responsible_person_id?: string | null;
  }>,
  totalMembers: number
): DiscipleshipMetrics {
  const totalJourneys = journeys.length;
  let activeJourneys = 0;
  let completedJourneys = 0;
  let sumProgress = 0;
  let disciplesWithMentorCount = 0;

  for (const j of journeys) {
    if (j.status === "active") activeJourneys++;
    else if (j.status === "completed") completedJourneys++;

    const progress = Number(j.progress_percent) || 0;
    sumProgress += progress;

    if (j.responsible_person_id) {
      disciplesWithMentorCount++;
    }
  }

  const averageProgressPercent =
    totalJourneys > 0 ? Math.round(sumProgress / totalJourneys) : 0;

  const discipleshipCoveragePercent =
    totalMembers > 0
      ? Math.min(100, Math.round((totalJourneys / totalMembers) * 100))
      : 0;

  return {
    totalJourneys,
    activeJourneys,
    completedJourneys,
    averageProgressPercent,
    disciplesWithMentorCount,
    discipleshipCoveragePercent,
  };
}
