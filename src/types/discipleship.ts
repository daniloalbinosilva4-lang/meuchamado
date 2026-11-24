export type DiscipleshipFilterScope = "mine" | "unassigned" | "all";

export type JourneyEventVisibility = "person" | "leaders" | "pastoral" | "administrative";

export interface DiscipleshipMeetingItem {
  id: string;
  personId: string;
  title: string;
  description: string | null;
  occurredAt: string;
  visibility: JourneyEventVisibility;
}

export interface DisciplerOption {
  membershipId: string;
  personId: string;
  fullName: string;
  role: string;
  isSuggestedLifeLeader?: boolean;
}

export interface DiscipleCardItem {
  journeyId: string;
  personId: string;
  fullName: string;
  photoUrl: string | null;
  status: string;
  progressPercent: number;
  currentMilestoneName: string;
  responsiblePersonId: string | null;
  responsibleMembershipId: string | null;
  responsibleName: string;
  lifeId: string | null;
  lifeName: string | null;
  lifeLeaderPersonId: string | null;
  lifeLeaderName: string | null;
  nextStepsCount: number;
  lastProgressAt: string | null;
  recentMeetings: DiscipleshipMeetingItem[];
}

export function canViewPastoralConfidential(role: string): boolean {
  return role === "owner" || role === "pastor";
}

export function filterEventsByVisibilityRole<T extends { visibility: string }>(
  events: T[],
  role: string,
): T[] {
  if (canViewPastoralConfidential(role)) {
    return events;
  }
  return events.filter((ev) => ev.visibility !== "pastoral");
}

export function filterDiscipleshipItemsByRoleAndScope<
  T extends { responsiblePersonId: string | null },
>(
  items: T[],
  role: string,
  userPersonId: string | null,
  scope: DiscipleshipFilterScope,
): T[] {
  // Discipulador vê estritamente os discípulos sob seu cuidado
  if (role === "discipler") {
    if (!userPersonId) return [];
    return items.filter((item) => item.responsiblePersonId === userPersonId);
  }

  if (scope === "mine") {
    if (!userPersonId) return [];
    return items.filter((item) => item.responsiblePersonId === userPersonId);
  }

  if (scope === "unassigned") {
    return items.filter((item) => !item.responsiblePersonId);
  }

  return items;
}
