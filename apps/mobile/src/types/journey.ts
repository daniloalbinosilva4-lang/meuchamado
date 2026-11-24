export type CanonicalMilestoneCode =
  | 'primeiro_contato'
  | 'integracao'
  | 'life'
  | 'batismo'
  | 'crescimento'
  | 'teste_dons'
  | 'descoberta_chamado'
  | 'servico'
  | 'lideranca'
  | 'multiplicacao';

export type MilestoneStatus = 'not_started' | 'in_progress' | 'completed' | 'skipped' | 'pending';

export interface JourneyMilestone {
  id: string;
  milestoneId?: string | null;
  code: CanonicalMilestoneCode;
  title: string;
  description: string;
  orderIndex: number;
  status: MilestoneStatus;
  completedAt?: string | null;
  completedBy?: string | null;
  notes?: string | null;
}

export interface PersonJourney {
  id: string;
  personId: string;
  churchId: string;
  startedAt: string;
  completedAt?: string | null;
  status: 'active' | 'in_progress' | 'completed' | 'paused' | 'not_started';
  progressPercentage: number;
  currentMilestone?: JourneyMilestone | null;
  milestones: JourneyMilestone[];
}

export interface TimelineEvent {
  id: string;
  personId: string;
  type: 'milestone_completed' | 'action_completed' | 'note_added' | 'status_changed' | 'journey_started';
  title: string;
  description?: string;
  createdAt: string;
  actorName?: string;
}
