import { normalizeSmallGroupTerm } from "@/lib/small-group-term";

export const CANONICAL_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type CanonicalPriority = (typeof CANONICAL_PRIORITIES)[number];

export function isValidPriority(priority: unknown): priority is CanonicalPriority {
  return typeof priority === "string" && CANONICAL_PRIORITIES.includes(priority as CanonicalPriority);
}

export type NextStepTemplate = {
  id: string;
  title: string;
  description: string;
  reason: string;
  priority: CanonicalPriority;
  relatedMilestoneKey?: string;
  categoryLabel?: string;
};

export const NEXT_STEP_TEMPLATES: NextStepTemplate[] = [
  {
    id: "invite_integration",
    title: "Convidar para Integração",
    description: "Fazer contato para convidar a pessoa para a próxima etapa de Integração.",
    reason: "Facilitar o processo de integração e pertencimento à igreja.",
    priority: "medium",
    relatedMilestoneKey: "integration",
    categoryLabel: "Acolhimento & Integração",
  },
  {
    id: "join_life",
    title: "Inserir em Pequeno Grupo",
    description: "Apresentar as opções de pequenos grupos adequados ao perfil da pessoa.",
    reason: "Promover a comunhão e o cuidado pastoral contínuo.",
    priority: "medium",
    relatedMilestoneKey: "community_life",
    categoryLabel: "Comunhão & Pequenos Grupos",
  },
  {
    id: "baptism_followup",
    title: "Acompanhar Batismo",
    description: "Conversar sobre a decisão e os passos necessários para o batismo.",
    reason: "A pessoa encontra-se no momento ideal para tomar esta decisão pública de fé.",
    priority: "medium",
    relatedMilestoneKey: "baptism",
    categoryLabel: "Testemunho & Batismo",
  },
  {
    id: "start_discipleship",
    title: "Iniciar Discipulado",
    description: "Propor o início de um relacionamento de discipulado um a um.",
    reason: "Promover crescimento espiritual e prestação de contas mútua.",
    priority: "medium",
    relatedMilestoneKey: "growth",
    categoryLabel: "Fundamentos & Crescimento",
  },
  {
    id: "spiritual_gifts_test",
    title: "Realizar Teste de Dons",
    description: "Orientar a pessoa a acessar e concluir o seu Teste de Dons.",
    reason: "O Teste de Dons pode apoiar a descoberta do chamado e ajudar na identificação de oportunidades de desenvolvimento.",
    priority: "medium",
    relatedMilestoneKey: "spiritual_gifts",
    categoryLabel: "Mapeamento de Dons",
  },
  {
    id: "ministry_conversation",
    title: "Conversar sobre dons e ministérios",
    description: "Agendar uma conversa para alinhar os resultados do Teste de Dons com as oportunidades ministeriais.",
    reason: "A pessoa já tem o Teste de Dons e precisa de apoio para identificar onde servir.",
    priority: "medium",
    relatedMilestoneKey: "calling_discovery",
    categoryLabel: "Descoberta do Chamado",
  },
  {
    id: "ministerial_plan",
    title: "Definição do Plano Ministerial",
    description: "Definir em conjunto com a pessoa o plano prático e direcionamento de atuação na igreja.",
    reason: "Estruturar a vocação identificada em um plano ministerial prático.",
    priority: "medium",
    relatedMilestoneKey: "calling_discovery",
    categoryLabel: "Descoberta do Chamado",
  },
  {
    id: "join_ministry",
    title: "Inserir em Ministério de Serviço",
    description: "Acompanhar a inclusão da pessoa na equipe do ministério escolhido para servir ativamente.",
    reason: "A pessoa está pronta para servir em um ministério específico.",
    priority: "medium",
    relatedMilestoneKey: "service",
    categoryLabel: "Serviço Ministerial",
  },
  {
    id: "ministry_initial_followup",
    title: "Acompanhamento Inicial no Ministério",
    description: "Avaliar as primeiras semanas de atuação voluntária e acolher feedbacks.",
    reason: "Garantir o bom acolhimento e desenvolvimento da pessoa no serviço ministerial.",
    priority: "medium",
    relatedMilestoneKey: "service",
    categoryLabel: "Serviço Ministerial",
  },
  {
    id: "leadership_training",
    title: "Formação de Liderança",
    description: "Capacitar e mentorear para o exercício da liderança servidora na comunidade.",
    reason: "Desenvolver habilidades pastorais e ministeriais para liderança.",
    priority: "high",
    relatedMilestoneKey: "leadership",
    categoryLabel: "Formação de Liderança",
  },
  {
    id: "leadership_practice",
    title: "Exercício e Supervisão de Liderança",
    description: "Supervisionar a liderança prática de equipe, célula ou área ministerial.",
    reason: "Acompanhar a pessoa liderando sua primeira equipe ou grupo com supervisão pastoral.",
    priority: "high",
    relatedMilestoneKey: "leadership",
    categoryLabel: "Exercício de Liderança",
  },
  {
    id: "multiplication_prep",
    title: "Preparação para Multiplicação",
    description: "Preparar a multiplicação do grupo ou equipe com formação de novos líderes.",
    reason: "Estruturar o processo reprodutivo do discipulado e expansão do grupo.",
    priority: "high",
    relatedMilestoneKey: "multiplication",
    categoryLabel: "Multiplicação de Discípulos",
  },
  {
    id: "multiplication_realized",
    title: "Consolidação da Multiplicação",
    description: "Acompanhar os novos grupos e líderes gerados no processo reprodutivo do discipulado.",
    reason: "Consolidar os frutos da multiplicação com cuidado e pastoreio contínuos.",
    priority: "high",
    relatedMilestoneKey: "multiplication",
    categoryLabel: "Multiplicação de Discípulos",
  },
  {
    id: "pastoral_contact",
    title: "Fazer contato de acompanhamento",
    description: "Entrar em contato para saber como a pessoa está e se precisa de algum apoio.",
    reason: "Manter o vínculo e o cuidado pastoral ativos.",
    priority: "low",
    categoryLabel: "Cuidado Pastoral Geral",
  },
  {
    id: "pastoral_counseling",
    title: "Aconselhamento Pastoral",
    description: "Sessão individual de escuta, orientação bíblica e oração pastoral.",
    reason: "Oferecer suporte espiritual e pastoreio individual em momentos de transição ou necessidade.",
    priority: "medium",
    categoryLabel: "Cuidado Pastoral Geral",
  },
  {
    id: "custom_action",
    title: "Outro (personalizado)",
    description: "Definir uma ação pastoral específica.",
    reason: "Ação personalizada sob demanda.",
    priority: "medium",
    categoryLabel: "Personalizado",
  },
];

export function getEligibleNextStepTemplates(
  completedKeys: string[] = [],
  currentKey?: string,
  smallGroupTerm?: string | null,
): NextStepTemplate[] {
  const completedSet = new Set(completedKeys);
  const groupTerm = normalizeSmallGroupTerm(smallGroupTerm);

  const adapted = NEXT_STEP_TEMPLATES.map((tpl) => {
    if (tpl.id === "join_life" && smallGroupTerm) {
      return {
        ...tpl,
        title: `Inserir em ${groupTerm}`,
        description: `Apresentar as opções de ${groupTerm.toLowerCase()} adequados ao perfil da pessoa.`,
      };
    }
    return tpl;
  });

  const filtered = adapted.filter((tpl) => {
    if (!tpl.relatedMilestoneKey) return true;
    return !completedSet.has(tpl.relatedMilestoneKey);
  });

  return filtered.sort((a, b) => {
    if (a.id === "custom_action") return 1;
    if (b.id === "custom_action") return -1;
    if (currentKey && a.relatedMilestoneKey === currentKey && b.relatedMilestoneKey !== currentKey) return -1;
    if (currentKey && b.relatedMilestoneKey === currentKey && a.relatedMilestoneKey !== currentKey) return 1;
    return 0;
  });
}
