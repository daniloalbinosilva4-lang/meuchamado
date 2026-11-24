export interface MinistryJourneyCriteria {
  requireGiftsTest?: boolean;
  requiredMilestoneKeys?: string[];
  minProgressPercent?: number;
}

export interface MinistryEligibility {
  eligible: boolean;
  completedLabels: string[];
  missingLabels: string[];
  hasCriteria: boolean;
}

export interface Ministry {
  id: string;
  churchId: string;
  name: string;
  description?: string | null;
  leaderId: string;
  leaderName: string;
  membersCount: number;
  category?: string | null;
  isEnrolled?: boolean;
  membershipRole?: string | null;
  journeyCriteria?: MinistryJourneyCriteria;
  eligibility?: MinistryEligibility;
  status: 'active' | 'inactive';
}

export interface MinistryMember {
  id: string;
  ministryId: string;
  personId: string;
  personName: string;
  role: 'leader' | 'supervisor' | 'volunteer' | 'in_training';
  joinedAt: string;
}
