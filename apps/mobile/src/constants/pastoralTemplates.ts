import { ActionCategory } from '../types/pastoral.js';
import { CanonicalMilestoneCode, JourneyMilestone } from '../types/journey.js';

export interface StandardNextStepOption {
  id: string;
  title: string;
  description: string;
  category: ActionCategory;
  categoryLabel: string;
  relatedMilestoneKey?: CanonicalMilestoneCode;
}

export const STANDARD_NEXT_STEP_OPTIONS: StandardNextStepOption[] = [
  // 1. Integração
  {
    id: 'invite_integration',
    title: 'Convidar para Integração',
    description: 'Fazer contato para convidar a pessoa para a próxima etapa de Integração.',
    category: 'integracao',
    categoryLabel: 'Acolhimento & Integração',
    relatedMilestoneKey: 'integracao',
  },

  // 2. Life (Pequeno Grupo)
  {
    id: 'join_life',
    title: 'Inserir em um Life',
    description: 'Apresentar as opções de Life (Pequenos Grupos) adequados ao perfil da pessoa.',
    category: 'integracao',
    categoryLabel: 'Comunhão & Pequenos Grupos',
    relatedMilestoneKey: 'life',
  },

  // 3. Batismo
  {
    id: 'baptism_followup',
    title: 'Acompanhar Batismo',
    description: 'Conversar sobre a decisão e os passos necessários para o batismo nas águas.',
    category: 'aconselhamento',
    categoryLabel: 'Testemunho & Batismo',
    relatedMilestoneKey: 'batismo',
  },

  // 4. Crescimento
  {
    id: 'start_discipleship',
    title: 'Iniciar Discipulado',
    description: 'Propor o início de um relacionamento de discipulado bíblico um a um.',
    category: 'discipulado',
    categoryLabel: 'Fundamentos & Crescimento',
    relatedMilestoneKey: 'crescimento',
  },

  // 5. Teste de Dons
  {
    id: 'spiritual_gifts_test',
    title: 'Realizar Teste de Dons',
    description: 'Orientar a pessoa a acessar e concluir o seu Teste de Dons na plataforma.',
    category: 'discipulado',
    categoryLabel: 'Mapeamento de Dons',
    relatedMilestoneKey: 'teste_dons',
  },

  // 6. Descoberta do Chamado (Subetapas 7.1 e 7.2)
  {
    id: 'ministry_conversation',
    title: 'Conversar sobre dons e ministérios',
    description: 'Agendar conversa pastoral para alinhar os resultados do Teste de Dons com as oportunidades ministeriais.',
    category: 'aconselhamento',
    categoryLabel: 'Descoberta do Chamado',
    relatedMilestoneKey: 'descoberta_chamado',
  },
  {
    id: 'ministerial_plan',
    title: 'Definição do Plano Ministerial',
    description: 'Definir em conjunto com a pessoa o plano prático e direcionamento de atuação na igreja.',
    category: 'aconselhamento',
    categoryLabel: 'Descoberta do Chamado',
    relatedMilestoneKey: 'descoberta_chamado',
  },

  // 7. Serviço (Subetapas 8.1 e 8.2)
  {
    id: 'join_ministry',
    title: 'Inserir em Ministério de Serviço',
    description: 'Acompanhar a inclusão da pessoa na equipe do ministério escolhido para servir ativamente.',
    category: 'outro',
    categoryLabel: 'Serviço Ministerial',
    relatedMilestoneKey: 'servico',
  },
  {
    id: 'ministry_initial_followup',
    title: 'Acompanhamento Inicial no Ministério',
    description: 'Avaliar as primeiras semanas de atuação voluntária e acolher feedbacks.',
    category: 'outro',
    categoryLabel: 'Serviço Ministerial',
    relatedMilestoneKey: 'servico',
  },

  // 8. Liderança (Subetapas 9.1 e 9.2)
  {
    id: 'leadership_training',
    title: 'Formação de Liderança',
    description: 'Capacitar e mentorear para o exercício da liderança servidora na comunidade.',
    category: 'discipulado',
    categoryLabel: 'Formação de Liderança',
    relatedMilestoneKey: 'lideranca',
  },
  {
    id: 'leadership_practice',
    title: 'Exercício e Supervisão de Liderança',
    description: 'Supervisionar a liderança prática de equipe, célula ou área ministerial.',
    category: 'discipulado',
    categoryLabel: 'Exercício de Liderança',
    relatedMilestoneKey: 'lideranca',
  },

  // 9. Multiplicação (Subetapas 10.1 e 10.2)
  {
    id: 'multiplication_prep',
    title: 'Preparação para Multiplicação',
    description: 'Preparar a multiplicação do Life ou equipe com formação de novos líderes.',
    category: 'discipulado',
    categoryLabel: 'Multiplicação de Discípulos',
    relatedMilestoneKey: 'multiplicacao',
  },
  {
    id: 'multiplication_realized',
    title: 'Consolidação da Multiplicação',
    description: 'Acompanhar os novos grupos e líderes gerados no processo reprodutivo do discipulado.',
    category: 'discipulado',
    categoryLabel: 'Multiplicação de Discípulos',
    relatedMilestoneKey: 'multiplicacao',
  },

  // 10. Ações Gerais e Acompanhamento Pastoral (sempre elegíveis)
  {
    id: 'pastoral_contact',
    title: 'Fazer contato de acompanhamento',
    description: 'Entrar em contato para saber como a pessoa está e se precisa de algum apoio.',
    category: 'ligacao',
    categoryLabel: 'Cuidado Pastoral Geral',
  },
  {
    id: 'pastoral_counseling',
    title: 'Aconselhamento Pastoral',
    description: 'Sessão individual de escuta, orientação bíblica e oração pastoral.',
    category: 'aconselhamento',
    categoryLabel: 'Cuidado Pastoral Geral',
  },
  {
    id: 'custom_action',
    title: 'Outro (personalizado)',
    description: 'Definir uma ação pastoral específica.',
    category: 'outro',
    categoryLabel: 'Personalizado',
  },
];

/**
 * Filtra as opções de próximos passos com base no estágio real da pessoa na jornada:
 * - REGRA A: Marcos concluídos NÃO são oferecidos (evita reiniciar etapa terminada).
 * - Prioriza ações do marco em andamento e marcos seguintes.
 * - Mantém ações gerais e "Outro" sempre acessíveis.
 */
export function getEligibleNextStepOptions(
  options: StandardNextStepOption[] = STANDARD_NEXT_STEP_OPTIONS,
  milestones?: JourneyMilestone[] | null
): StandardNextStepOption[] {
  if (!milestones || !Array.isArray(milestones) || milestones.length === 0) {
    return options;
  }

  // Conjunto de códigos concluídos
  const completedCodes = new Set<string>();
  const inProgressCodes = new Set<string>();

  for (const m of milestones) {
    if (m.status === 'completed') {
      completedCodes.add(m.code);
    } else if (m.status === 'in_progress') {
      inProgressCodes.add(m.code);
    }
  }

  // Filtragem: exclui opções de marcos já concluídos
  const filtered = options.filter((opt) => {
    if (!opt.relatedMilestoneKey) return true; // Ações gerais sempre válidas
    return !completedCodes.has(opt.relatedMilestoneKey);
  });

  // Ordenação contextual:
  // 1. Ações vinculadas ao marco atualmente em andamento
  // 2. Ações de marcos futuros pendentes
  // 3. Ações gerais
  // 4. Custom action no final
  return filtered.sort((a, b) => {
    if (a.id === 'custom_action') return 1;
    if (b.id === 'custom_action') return -1;

    const aIsCurrent = a.relatedMilestoneKey ? inProgressCodes.has(a.relatedMilestoneKey) : false;
    const bIsCurrent = b.relatedMilestoneKey ? inProgressCodes.has(b.relatedMilestoneKey) : false;

    if (aIsCurrent && !bIsCurrent) return -1;
    if (!aIsCurrent && bIsCurrent) return 1;

    return 0;
  });
}
