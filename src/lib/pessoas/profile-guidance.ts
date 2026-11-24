import { classifyWelcomeSla } from "@/lib/visitors/sla";
import { normalizeSmallGroupTerm } from "@/lib/small-group-term";

export interface GuidanceItem {
  id: string;
  label: string;
  detail: string;
  tone: "urgent" | "warning" | "info" | "ok";
  href?: string;
}

export interface DeterministicGuidanceInput {
  personId: string;
  situation: string;
  hasJourney: boolean;
  journeyStatus: string | null;
  hasResponsibleLeader: boolean;
  hasCaregiver: boolean;
  hasActiveLife: boolean;
  lifeName: string | null;
  smallGroupTerm?: string | null;
  hasGiftsResult: boolean;
  openNextStep: {
    id: string;
    title: string;
    dueAt: string | null;
    status: string;
  } | null;
  referenceDate?: Date;
}

/**
 * Gera orientação operacional determinística e estritamente factual para o Perfil 360°.
 * Nunca classifica espiritualidade nem inventa pontuações.
 */
export function buildDeterministicCareGuidance(
  input: DeterministicGuidanceInput,
): GuidanceItem[] {
  const items: GuidanceItem[] = [];
  const now = input.referenceDate ?? new Date();

  if (input.openNextStep) {
    const sla = classifyWelcomeSla(
      input.openNextStep.dueAt,
      input.openNextStep.status,
      now,
    );
    items.push({
      id: "open-step",
      label: input.openNextStep.title,
      detail:
        sla.level === "overdue"
          ? `Prazo vencido (${sla.label}). Priorizar retorno.`
          : sla.level === "warning_4h"
            ? `Prazo próximo (${sla.label}).`
            : "Ação aberta em acompanhamento.",
      tone:
        sla.level === "overdue"
          ? "urgent"
          : sla.level === "warning_4h"
            ? "warning"
            : "info",
    });
  } else {
    items.push({
      id: "schedule-next-step",
      label: "Nenhum próximo passo aberto",
      detail: "Agende uma ação prática conforme a etapa atual.",
      tone: "info",
      href: `/pessoas/${input.personId}/proximo-passo`,
    });
  }

  if (!input.hasJourney) {
    items.push({
      id: "no-journey",
      label: "Jornada Ministerial não iniciada",
      detail: "Inicie a jornada formal para acompanhar marcos e responsáveis.",
      tone: "info",
    });
  } else if (
    !input.hasResponsibleLeader &&
    input.journeyStatus !== "completed"
  ) {
    items.push({
      id: "no-discipler",
      label: "Sem discipulador / líder responsável",
      detail: "Atribua um responsável no painel superior ou em Discipulado.",
      tone: "warning",
      href: "/discipulado",
    });
  }

  const groupTerm = normalizeSmallGroupTerm(input.smallGroupTerm);

  if (input.hasActiveLife && input.lifeName) {
    items.push({
      id: "in-life",
      label: `Participa de ${groupTerm}: ${input.lifeName}`,
      detail: `Vínculo ativo em ${groupTerm.toLowerCase()} registrado.`,
      tone: "ok",
    });
  } else if (input.situation === "member" || input.situation === "active") {
    items.push({
      id: "no-life",
      label: `Sem participação em ${groupTerm} registrada`,
      detail: `Avalie convidar para um ${groupTerm} próximo.`,
      tone: "info",
      href: "/lifes",
    });
  }

  if (!input.hasGiftsResult) {
    items.push({
      id: "no-gifts",
      label: "Teste de Dons ainda não realizado",
      detail: "Disponível para auxiliar na descoberta de áreas de serviço.",
      tone: "info",
      href: "/teste",
    });
  }

  if (input.situation === "visitor" && !input.hasCaregiver) {
    items.push({
      id: "no-caregiver",
      label: "Visitante sem cuidador de referência",
      detail: "Você pode designar um cuidador aprovado no cabeçalho.",
      tone: "info",
      href: "/cuidados",
    });
  }

  return items;
}

/**
 * Separa eventos operacionais da timeline geral dos registros confidenciais
 * (visibility = 'pastoral'), garantindo ocultação estrita para quem não é pastor/owner.
 */
export function splitTimelineAndPastoralNotes<
  T extends { visibility?: string | null },
>(
  events: T[],
  role: string,
): {
  canViewPastoral: boolean;
  operationalEvents: T[];
  pastoralEvents: T[];
} {
  const canViewPastoral = role === "owner" || role === "pastor";
  const operationalEvents = events.filter((ev) => ev.visibility !== "pastoral");
  const pastoralEvents = canViewPastoral
    ? events.filter((ev) => ev.visibility === "pastoral")
    : [];

  return {
    canViewPastoral,
    operationalEvents,
    pastoralEvents,
  };
}
