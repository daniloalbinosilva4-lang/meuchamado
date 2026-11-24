/**
-- ==============================================================================
-- TIPOS CANÔNICOS: JORNADA MINISTERIAL PERSONALIZÁVEL POR IGREJA
-- PACOTE 75.73.2 — FUNDAÇÃO DA JORNADA PERSONALIZÁVEL
-- ==============================================================================
*/

export type JourneyMilestoneCompletionType =
  | 'manual'
  | 'spiritual_gifts_test'
  | 'course_completion'
  | 'event_attendance';

export type JourneyTemplateKey =
  | 'padrao_nacional'
  | 'paz_church'
  | 'quadrangular';

export interface JourneyModel {
  id: string;
  church_id: string;
  name: string;
  description: string | null;
  is_default: boolean;
  status: 'active' | 'draft' | 'inactive' | 'archived';
  version: number;
  settings: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface JourneyMilestone {
  id: string;
  journey_model_id: string;
  internal_key: string;
  display_name: string;
  description: string | null;
  position: number;
  icon_name: string | null;
  color_hex: string | null;
  is_required: boolean;
  is_active: boolean;
  is_archived: boolean;
  is_custom: boolean;
  completion_type: JourneyMilestoneCompletionType;
  estimated_days: number | null;
  archived_at: string | null;
  completion_criteria?: Record<string, unknown>;
  suggested_actions?: unknown[];
  created_at: string;
  updated_at: string;
}

export interface PersonJourney {
  id: string;
  person_id: string;
  church_id: string;
  journey_model_id: string;
  current_milestone_id: string | null;
  progress_percent: number;
  status: 'active' | 'completed' | 'paused' | 'not_started';
  last_progress_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PersonJourneyMilestone {
  id: string;
  person_journey_id: string;
  milestone_id: string;
  status: 'pending' | 'in_progress' | 'completed' | 'skipped' | 'blocked';
  started_at: string | null;
  completed_at: string | null;
  completed_by: string | null;
  completion_source: 'manual' | 'rule' | 'module' | 'migration';
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateChurchJourneyMilestoneInput {
  churchId: string;
  displayName: string;
  description?: string | null;
  isRequired?: boolean;
  position?: number | null;
  internalKey?: string | null;
  iconName?: string | null;
  colorHex?: string | null;
  completionType?: JourneyMilestoneCompletionType;
  estimatedDays?: number | null;
}

export interface UpdateChurchJourneyMilestoneInput {
  churchId: string;
  milestoneId: string;
  displayName?: string | null;
  description?: string | null;
  isRequired?: boolean | null;
  iconName?: string | null;
  colorHex?: string | null;
  estimatedDays?: number | null;
}

export interface ReorderChurchJourneyMilestonesInput {
  churchId: string;
  modelId: string;
  milestoneIds: string[];
}

export interface ArchiveChurchJourneyMilestoneInput {
  churchId: string;
  milestoneId: string;
  reason?: string | null;
}

export interface RestoreChurchJourneyMilestoneInput {
  churchId: string;
  milestoneId: string;
}

export interface ApplyJourneyModelTemplateInput {
  churchId: string;
  templateKey: JourneyTemplateKey;
}

export interface JourneyActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}
