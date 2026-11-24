export type OnboardingRoleType =
  | "pastor"
  | "leader"
  | "coordinator"
  | "member"
  | "visitor";

export type OnboardingChurchData = {
  name: string;
  shortName: string;
  city: string;
  state: string;
  smallGroupTerm: string;
  phone: string;
  notes: string;
};

export type OnboardingMinistryRow = {
  id: string;
  name: string;
  description: string;
  journeyCriteria: string;
};

export type OnboardingLifeRow = {
  id: string;
  name: string;
  neighborhood: string;
  meetingDay: string;
  meetingTime: string;
  leaderName: string;
  leaderEmail: string;
  coLeaderName: string;
  hostName: string;
  address: string;
};

export type OnboardingPersonRow = {
  id: string;
  fullName: string;
  preferredName: string;
  roleType: OnboardingRoleType;
  email: string;
  phone: string;
  birthDate: string;
  city: string;
  state: string;
  lifeName: string;
  ministryNames: string[];
  notes: string;
};

export type OnboardingDraftPayload = {
  church: OnboardingChurchData;
  ministries: OnboardingMinistryRow[];
  lifes: OnboardingLifeRow[];
  people: OnboardingPersonRow[];
};

export type OnboardingWarningSeverity = "warning" | "info";

export type OnboardingValidationWarning = {
  section: "church" | "ministries" | "lifes" | "people" | "excel";
  rowIndex?: number;
  field?: string;
  severity: OnboardingWarningSeverity;
  message: string;
};

export type OnboardingImportSummary = {
  importedAt: string;
  churchUpdated: boolean;
  ministriesCreated: number;
  ministriesUpdated: number;
  lifesCreated: number;
  lifesUpdated: number;
  peopleCreated: number;
  peopleUpdated: number;
  lifeMembershipsLinked: number;
  ministryMembershipsLinked: number;
  skippedEmptyRows: number;
  warningsCount: number;
};

export type OnboardingSessionView = {
  linkId: string;
  churchId: string;
  status: "active" | "completed";
  label: string | null;
  expiresAt: string;
  lastDraftSavedAt: string | null;
  lastImportedAt: string | null;
  lastImportSummary: OnboardingImportSummary | null;
  payload: OnboardingDraftPayload;
};

export function createEmptyOnboardingPayload(
  church?: Partial<OnboardingChurchData>,
): OnboardingDraftPayload {
  return {
    church: {
      name: church?.name ?? "",
      shortName: church?.shortName ?? "",
      city: church?.city ?? "",
      state: church?.state ?? "",
      smallGroupTerm: church?.smallGroupTerm ?? "Pequeno Grupo",
      phone: church?.phone ?? "",
      notes: church?.notes ?? "",
    },
    ministries: [],
    lifes: [],
    people: [],
  };
}
