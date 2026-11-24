export type CaregiverProfileStatus = "pending" | "approved" | "suspended" | "revoked";

export type CaregiverAssignmentStatus = "active" | "transferred" | "ended";

export interface CaregiverProfileItem {
  id: string;
  churchId: string;
  personId: string;
  personName: string;
  status: CaregiverProfileStatus;
  supervisorPersonId: string | null;
  supervisorName: string | null;
  trainingNotes: string | null;
  maxCareLoad: number;
  activeLoad: number;
  approvedAt: string | null;
}

export interface CareAssignmentItem {
  assignmentId: string;
  personId: string;
  personName: string;
  preferredName: string | null;
  phone: string | null;
  email: string | null;
  situation: string;
  caregiverProfileId: string;
  caregiverName: string;
  supervisorPersonId: string | null;
  supervisorName: string | null;
  startedAt: string;
  handoffNotes: string | null;
  nextOperationalContactAt: string | null;
  nextOperationalStepTitle: string | null;
}

export interface CaregiverPersonOption {
  personId: string;
  fullName: string;
  situation: string;
}
