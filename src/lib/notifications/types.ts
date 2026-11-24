/**
 * Tipos e Contratos para o Módulo de Notificações Transacionais
 * Meu Chamado - Desenvolvimento Ministerial
 */

export type NotificationChannel = "email" | "in_app" | "sms" | "whatsapp";

export type NotificationType =
  | "visitor_welcome"
  | "next_step_assigned"
  | "scale_reminder"
  | "prayer_alert"
  | "team_invitation"
  | "broadcast_announcement"
  | "sla_alert";

export interface NotificationRecipient {
  personId?: string;
  name: string;
  email: string;
  phone?: string;
}

export interface NotificationPayload {
  churchId: string;
  churchName: string;
  type: NotificationType;
  channel: NotificationChannel;
  recipient: NotificationRecipient;
  data: Record<string, string | number | boolean | null | undefined>;
  idempotencyKey?: string;
}

export interface NotificationTemplate {
  subject: string;
  text: string;
  html: string;
}

export interface NotificationDispatchResult {
  success: boolean;
  idempotencyKey: string;
  channel: NotificationChannel;
  type: NotificationType;
  recipientEmail: string;
  sentAt: string;
  error?: string;
}
