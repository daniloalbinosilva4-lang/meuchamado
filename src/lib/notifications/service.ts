import crypto from "node:crypto";
import type {
  NotificationPayload,
  NotificationDispatchResult,
} from "./types";
import { renderNotificationTemplate } from "./templates";

/**
 * Gera uma chave de idempotência determinística para evitar envios duplicados.
 */
export function calculateNotificationIdempotencyKey(
  payload: NotificationPayload
): string {
  if (payload.idempotencyKey) {
    return payload.idempotencyKey;
  }

  const raw = `${payload.churchId}:${payload.type}:${payload.recipient.email}:${payload.channel}:${JSON.stringify(payload.data)}`;
  return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 32);
}

export interface DispatchNotificationOptions {
  isDryRun?: boolean;
  apiKey?: string;
  fromEmail?: string;
}

/**
 * Dispara uma notificação transacional com suporte a idempotência e modo dry-run para testes locais.
 */
export async function dispatchTransactionalNotification(
  payload: NotificationPayload,
  options: DispatchNotificationOptions = {}
): Promise<NotificationDispatchResult> {
  const idempotencyKey = calculateNotificationIdempotencyKey(payload);
  const now = new Date().toISOString();

  // Validação básica do destinatário
  if (!payload.recipient.email || !payload.recipient.email.includes("@")) {
    return {
      success: false,
      idempotencyKey,
      channel: payload.channel,
      type: payload.type,
      recipientEmail: payload.recipient.email || "",
      sentAt: now,
      error: "Endereço de e-mail do destinatário ausente ou inválido.",
    };
  }

  const template = renderNotificationTemplate(payload);

  // Modo Dry-run para testes seguros sem disparo externo
  if (options.isDryRun ?? true) {
    return {
      success: true,
      idempotencyKey,
      channel: payload.channel,
      type: payload.type,
      recipientEmail: payload.recipient.email,
      sentAt: now,
    };
  }

  // Em produção, se as chaves do Resend estiverem presentes, dispara via fetch
  const apiKey = options.apiKey ?? process.env.RESEND_API_KEY;
  const fromEmail = options.fromEmail ?? process.env.RESEND_FROM_EMAIL;

  if (!apiKey || !fromEmail) {
    return {
      success: false,
      idempotencyKey,
      channel: payload.channel,
      type: payload.type,
      recipientEmail: payload.recipient.email,
      sentAt: now,
      error: "Credenciais de envio (RESEND_API_KEY / RESEND_FROM_EMAIL) não configuradas no ambiente.",
    };
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `Meu Chamado <${fromEmail}>`,
        to: [payload.recipient.email],
        subject: template.subject,
        html: template.html,
        text: template.text,
      }),
    });

    if (!response.ok) {
      return {
        success: false,
        idempotencyKey,
        channel: payload.channel,
        type: payload.type,
        recipientEmail: payload.recipient.email,
        sentAt: now,
        error: `Falha na API do provedor (status ${response.status}).`,
      };
    }

    return {
      success: true,
      idempotencyKey,
      channel: payload.channel,
      type: payload.type,
      recipientEmail: payload.recipient.email,
      sentAt: now,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Erro de rede desconhecido.";
    return {
      success: false,
      idempotencyKey,
      channel: payload.channel,
      type: payload.type,
      recipientEmail: payload.recipient.email,
      sentAt: now,
      error: errorMsg,
    };
  }
}

export function isResendLiveEnabled(): boolean {
  return process.env.RESEND_LIVE_ENABLED === "true";
}
