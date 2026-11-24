export type ActionCategory =
  | 'visita'
  | 'ligacao'
  | 'oracao'
  | 'aconselhamento'
  | 'integracao'
  | 'discipulado'
  | 'outro';

export type ActionStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';

export type ActionPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface NextStepAction {
  id: string;
  churchId: string;
  personId: string;
  personName: string;
  category: ActionCategory;
  priority?: ActionPriority;
  title: string;
  description?: string | null;
  assignedToId?: string | null;
  assignedToName?: string | null;
  dueDate?: string | null;
  status: ActionStatus;
  visibility?: 'person' | 'leaders' | 'pastoral' | 'administrative';
  completedAt?: string | null;
  completedNotes?: string | null;
  clientRequestId?: string | null;
  milestoneId?: string | null;
  actionKey?: string | null;
  createdAt: string;
}

export interface VisitorRecord {
  id: string;
  churchId: string;
  fullName: string;
  phone?: string | null;
  email?: string | null;
  visitDate: string;
  howDidYouHear?: string | null;
  wantsContact: boolean;
  status: 'visited' | 'contacted' | 'integrated' | 'converted';
  notes?: string | null;
  createdAt: string;
}

export interface PersonUnderCare {
  id: string;
  churchId: string;
  fullName: string;
  phone?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
  role: string;
  journeyStarted: boolean;
  journeyProgress: number;
  currentMilestoneTitle?: string | null;
  pendingActionsCount: number;
  hasOverdueAction: boolean;
  lastContactAt?: string | null;
}
