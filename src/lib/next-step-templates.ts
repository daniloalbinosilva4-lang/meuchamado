export type NextStepTemplate = {
  id: string;
  title: string;
  description: string;
  reason: string;
  priority: "low" | "medium" | "high" | "urgent";
  relatedMilestoneKey?: string;
};

export const NEXT_STEP_TEMPLATES: NextStepTemplate[] = [
  {
    id: "invite_integration",
    title: "Convidar para Integração",
    description: "Fazer contato para convidar a pessoa para a próxima etapa de Integração.",
    reason: "Facilitar o processo de integração e pertencimento à igreja.",
    priority: "medium",
    relatedMilestoneKey: "integration"
  },
  {
    id: "join_life",
    title: "Inserir em um Life",
    description: "Apresentar as opções de Life (Pequenos Grupos) adequados ao perfil da pessoa.",
    reason: "Promover a comunhão e o cuidado pastoral contínuo.",
    priority: "medium",
    relatedMilestoneKey: "community_life"
  },
  {
    id: "baptism_followup",
    title: "Acompanhar Batismo",
    description: "Conversar sobre a decisão e os passos necessários para o batismo.",
    reason: "A pessoa encontra-se no momento ideal para tomar esta decisão pública de fé.",
    priority: "medium",
    relatedMilestoneKey: "baptism"
  },
  {
    id: "spiritual_gifts_test",
    title: "Realizar Teste de Dons",
    description: "Orientar a pessoa a acessar e concluir o seu Teste de Dons.",
    reason: "O Teste de Dons pode apoiar a descoberta do chamado e ajudar na identificação de oportunidades de desenvolvimento.",
    priority: "medium",
  },
  {
    id: "start_discipleship",
    title: "Iniciar Discipulado",
    description: "Propor o início de um relacionamento de discipulado um a um.",
    reason: "Promover crescimento espiritual e prestação de contas mútua.",
    priority: "medium",
  },
  {
    id: "ministry_conversation",
    title: "Conversar sobre dons e ministérios",
    description: "Agendar uma conversa para alinhar os resultados do Teste de Dons com as oportunidades ministeriais.",
    reason: "A pessoa já tem o Teste de Dons e precisa de apoio para identificar onde servir.",
    priority: "medium",
  },
  {
    id: "join_ministry",
    title: "Inserir em Ministério",
    description: "Acompanhar a inclusão da pessoa na equipe do ministério escolhido.",
    reason: "A pessoa está pronta para servir em um ministério específico.",
    priority: "medium",
  },
  {
    id: "pastoral_contact",
    title: "Fazer contato de acompanhamento",
    description: "Entrar em contato para saber como a pessoa está e se precisa de algum apoio.",
    reason: "Manter o vínculo e o cuidado pastoral ativos.",
    priority: "low",
  },
];
