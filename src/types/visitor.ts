/**
 * Tipos e Contratos para o Módulo de Visitantes e Acolhimento Consentido (LGPD)
 * Pacote 75.74.1 — MVP de Acolhimento: Cadastro Consentido e Fundação Segura
 */

export type VisitorConsentStatus = "granted" | "denied" | "revoked";

export type VisitorChannelPreference = "whatsapp" | "phone_call" | "email" | "none";

export type VisitorOriginType =
  | "sunday_service"
  | "weekday_service"
  | "life_group"
  | "event"
  | "referral"
  | "other";

export interface VisitorConsentRecord {
  id: string;
  churchId: string;
  personId: string;
  purpose: string;
  status: VisitorConsentStatus;
  channelPreference: VisitorChannelPreference;
  visitOrigin: VisitorOriginType;
  originDetails?: string | null;
  grantedAt: string;
  revokedAt?: string | null;
  registeredByAuthUserId?: string | null;
  revokedByAuthUserId?: string | null;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RegisterVisitorInput {
  churchId?: string;
  fullName: string;
  preferredName?: string | null;
  phone?: string | null;
  email?: string | null;
  city?: string | null;
  state?: string | null;
  consentStatus?: VisitorConsentStatus;
  channelPreference?: VisitorChannelPreference;
  visitOrigin?: VisitorOriginType;
  originDetails?: string | null;
  notes?: string | null;
}

export interface RegisterVisitorResult {
  success: boolean;
  visitor?: {
    id: string;
    fullName: string;
    preferredName?: string | null;
    email?: string | null;
    phone?: string | null;
    city?: string | null;
    state?: string | null;
    situation: string;
    createdAt?: string;
  };
  consent?: {
    id: string;
    status: VisitorConsentStatus;
    channelPreference: VisitorChannelPreference;
    visitOrigin: VisitorOriginType;
    originDetails?: string | null;
    grantedAt: string;
  };
  nextStep?: {
    id: string;
    title: string;
    priority: string;
    status: string;
    dueAt?: string | null;
  } | null;
  taskCreated?: boolean;
  isExistingPerson?: boolean;
  isIdempotent?: boolean;
  error?: string;
}

export interface RevokeVisitorConsentInput {
  churchId?: string;
  personId: string;
  purpose?: string;
  notes?: string | null;
}

export interface RevokeVisitorConsentResult {
  success: boolean;
  revokedCount?: number;
  cancelledTasksCount?: number;
  error?: string;
}

export type WelcomeAttemptChannel = "whatsapp" | "phone_call" | "email" | "in_person";

export type WelcomeAttemptOutcome =
  | "contacted"
  | "no_answer"
  | "message_sent"
  | "wrong_phone"
  | "opted_out"
  | "needs_callback"
  | "pastoral_referral";

export interface WelcomeContactAttemptRecord {
  id: string;
  churchId: string;
  personId: string;
  nextStepId: string | null;
  responsiblePersonId: string | null;
  attemptedByUserId: string | null;
  attemptedAt: string;
  channel: WelcomeAttemptChannel;
  outcome: WelcomeAttemptOutcome;
  nextAction: string | null;
  notes: string | null;
  createdAt: string;
}

export type WelcomeSlaLevel = "overdue" | "warning_4h" | "on_track" | "completed" | "no_sla";

export interface WelcomeSlaClassification {
  level: WelcomeSlaLevel;
  label: string;
  minutesRemaining: number | null;
}

export interface ResponsibleCandidate {
  personId: string;
  fullName: string;
  role: string;
}
