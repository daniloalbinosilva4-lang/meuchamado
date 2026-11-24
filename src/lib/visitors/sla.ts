import type { WelcomeSlaClassification } from "@/types/visitor";

const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

/**
 * Classifica o SLA de primeiro contato (24h) de um Próximo Passo.
 */
export function classifyWelcomeSla(
  dueAt: string | null | undefined,
  status: string | null | undefined,
  referenceDate: Date = new Date(),
): WelcomeSlaClassification {
  if (status === "completed") {
    return {
      level: "completed",
      label: "Contato Realizado",
      minutesRemaining: null,
    };
  }

  if (!dueAt || (status !== "pending" && status !== "in_progress")) {
    return {
      level: "no_sla",
      label: "Sem prazo ativo",
      minutesRemaining: null,
    };
  }

  const dueMs = new Date(dueAt).getTime();
  if (Number.isNaN(dueMs)) {
    return {
      level: "no_sla",
      label: "Prazo inválido",
      minutesRemaining: null,
    };
  }

  const diffMs = dueMs - referenceDate.getTime();
  const minutesRemaining = Math.round(diffMs / 60_000);

  if (diffMs < 0) {
    const absHours = Math.max(1, Math.floor(Math.abs(diffMs) / (60 * 60 * 1000)));
    return {
      level: "overdue",
      label: absHours >= 24
        ? `Vencido (${Math.floor(absHours / 24)}d)`
        : `Vencido (${absHours}h)`,
      minutesRemaining,
    };
  }

  if (diffMs <= FOUR_HOURS_MS) {
    const hoursLeft = Math.max(0, Math.floor(diffMs / (60 * 60 * 1000)));
    const minsLeft = Math.max(1, Math.ceil((diffMs % (60 * 60 * 1000)) / 60_000));
    return {
      level: "warning_4h",
      label: hoursLeft > 0 ? `Atenção (${hoursLeft}h restantes)` : `Atenção (${minsLeft}min)`,
      minutesRemaining,
    };
  }

  const hoursLeft = Math.ceil(diffMs / (60 * 60 * 1000));
  return {
    level: "on_track",
    label: `No prazo (${hoursLeft}h restantes)`,
    minutesRemaining,
  };
}

/**
 * Formata link direto wa.me somente quando há consentimento ativo ('granted')
 * e o canal permitido inclui WhatsApp/Telefone. Nunca conclui tarefa automaticamente.
 */
export function buildWhatsAppContactUrl(params: {
  phone: string | null | undefined;
  visitorName: string;
  consentStatus: string | null | undefined;
  channelPreference: string | null | undefined;
}): string | null {
  if (params.consentStatus !== "granted") {
    return null;
  }

  if (
    params.channelPreference &&
    params.channelPreference !== "whatsapp" &&
    params.channelPreference !== "phone_call"
  ) {
    return null;
  }

  if (!params.phone) {
    return null;
  }

  let digits = params.phone.replace(/\D/g, "");
  if (digits.length < 8) {
    return null;
  }

  if (digits.length === 10 || digits.length === 11) {
    digits = `55${digits}`;
  }

  const firstName = params.visitorName.trim().split(/\s+/)[0] || "visitante";
  const text = `Olá, ${firstName}! Que alegria receber você em nossa igreja. Como podemos orar e abençoar você esta semana?`;

  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
