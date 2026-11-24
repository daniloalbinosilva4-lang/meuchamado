import { CanonicalMilestoneCode } from '../types/journey.js';

export interface MilestoneTemplate {
  code: CanonicalMilestoneCode;
  orderIndex: number;
  title: string;
  shortDescription: string;
  description: string;
  iconName: string;
}

export const CANONICAL_JOURNEY_MILESTONES: MilestoneTemplate[] = [
  {
    code: 'primeiro_contato',
    orderIndex: 1,
    title: 'Primeiro Contato',
    shortDescription: 'Acolhimento e recepção de novos visitantes',
    description: 'Primeira visita, recepção calorosa, preenchimento de ficha de contato e acolhimento pastoral.',
    iconName: 'heart-handshake',
  },
  {
    code: 'integracao',
    orderIndex: 2,
    title: 'Integração',
    shortDescription: 'Boas-vindas e acolhimento na família da fé',
    description: 'Apresentação da visão, cultura e integração ativa com a congregação.',
    iconName: 'user-check',
  },
  {
    code: 'life',
    orderIndex: 3,
    title: 'Life',
    shortDescription: 'Comunhão e crescimento em pequeno grupo',
    description: 'Inserção em uma célula Life para pastoreio relacional, oração mútua e comunhão semanal.',
    iconName: 'users',
  },
  {
    code: 'batismo',
    orderIndex: 4,
    title: 'Batismo',
    shortDescription: 'Confissão pública da nova vida em Cristo',
    description: 'Passo público de fé, testemunho e aliança com o corpo de Cristo.',
    iconName: 'droplet',
  },
  {
    code: 'crescimento',
    orderIndex: 5,
    title: 'Crescimento',
    shortDescription: 'Fundamentos bíblicos e discipulado pessoal',
    description: 'Participação nas trilhas de formação bíblica, doutrina e acompanhamento discipular.',
    iconName: 'book-open',
  },
  {
    code: 'descoberta_chamado',
    orderIndex: 6,
    title: 'Descoberta do Chamado',
    shortDescription: 'Identificação de dons espirituais e vocação',
    description: 'Realização do Teste de Dons, discernimento de habilidades e direcionamento vocacional.',
    iconName: 'compass',
  },
  {
    code: 'servico',
    orderIndex: 7,
    title: 'Serviço',
    shortDescription: 'Voluntariado ativo e engajamento prático',
    description: 'Engajamento em ministérios específicos de acordo com seus dons espirituais identificados.',
    iconName: 'heart-handshake',
  },
  {
    code: 'lideranca',
    orderIndex: 8,
    title: 'Liderança',
    shortDescription: 'Liderança servidora e supervisão',
    description: 'Capacitação ministerial avançada, pastoreio de novos líderes e reprodução do discipulado.',
    iconName: 'award',
  },
  {
    code: 'multiplicacao',
    orderIndex: 9,
    title: 'Multiplicação',
    shortDescription: 'Formação de novos discípulos e expansão',
    description: 'Mentoria e multiplicação de novos líderes, novos grupos e expansão do Reino.',
    iconName: 'star',
  },
];

export const CANONICAL_JOURNEY_MILESTONES_10: MilestoneTemplate[] = [
  {
    code: 'primeiro_contato',
    orderIndex: 1,
    title: 'Primeiro Contato',
    shortDescription: 'Acolhimento e recepção de novos visitantes',
    description: 'Primeira visita, recepção calorosa, preenchimento de ficha de contato e acolhimento pastoral.',
    iconName: 'heart-handshake',
  },
  {
    code: 'integracao',
    orderIndex: 2,
    title: 'Integração',
    shortDescription: 'Boas-vindas e acolhimento na família da fé',
    description: 'Apresentação da visão, cultura e integração ativa com a congregação.',
    iconName: 'user-check',
  },
  {
    code: 'life',
    orderIndex: 3,
    title: 'Life',
    shortDescription: 'Comunhão e crescimento em pequeno grupo',
    description: 'Inserção em uma célula Life para pastoreio relacional, oração mútua e comunhão semanal.',
    iconName: 'users',
  },
  {
    code: 'batismo',
    orderIndex: 4,
    title: 'Batismo',
    shortDescription: 'Confissão pública da nova vida em Cristo',
    description: 'Passo público de fé, testemunho e aliança com o corpo de Cristo.',
    iconName: 'droplet',
  },
  {
    code: 'crescimento',
    orderIndex: 5,
    title: 'Crescimento',
    shortDescription: 'Fundamentos bíblicos e discipulado pessoal',
    description: 'Participação nas trilhas de formação bíblica, doutrina e acompanhamento discipular.',
    iconName: 'book-open',
  },
  {
    code: 'teste_dons',
    orderIndex: 6,
    title: 'Teste de Dons',
    shortDescription: 'Avaliação bíblica de habilidades e dons',
    description: 'Realização do Teste de Dons para mapeamento inicial de talentos e aptidões espirituais.',
    iconName: 'sparkles',
  },
  {
    code: 'descoberta_chamado',
    orderIndex: 7,
    title: 'Descoberta do Chamado',
    shortDescription: 'Alinhamento pastoral, discernimento e vocação',
    description: 'Avaliação pastoral dos resultados de dons, conversa de direcionamento e plano ministerial.',
    iconName: 'compass',
  },
  {
    code: 'servico',
    orderIndex: 8,
    title: 'Serviço',
    shortDescription: 'Voluntariado ativo e engajamento prático',
    description: 'Engajamento em ministérios específicos de acordo com seus dons espirituais identificados.',
    iconName: 'heart-handshake',
  },
  {
    code: 'lideranca',
    orderIndex: 9,
    title: 'Liderança',
    shortDescription: 'Liderança servidora e supervisão',
    description: 'Capacitação ministerial avançada, pastoreio de novos líderes e reprodução do discipulado.',
    iconName: 'award',
  },
  {
    code: 'multiplicacao',
    orderIndex: 10,
    title: 'Multiplicação',
    shortDescription: 'Formação de novos discípulos e expansão',
    description: 'Mentoria e multiplicação de novos líderes, novos grupos e expansão do Reino.',
    iconName: 'star',
  },
];
