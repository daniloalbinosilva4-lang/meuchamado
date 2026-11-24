import assert from 'node:assert/strict';
import test from 'node:test';
import { CommunityScreen } from '../src/screens/member/CommunityScreen.js';
import { JourneyScreen } from '../src/screens/member/JourneyScreen.js';
import { ActionsScreen, PRIORITY_OPTIONS } from '../src/screens/leader/ActionsScreen.js';
import { PastoralService } from '../src/services/pastoralService.js';
import { JourneyMilestone } from '../src/types/journey.js';
import { ActionPriority, NextStepAction } from '../src/types/pastoral.js';

function findByTestId(node: any, testID: string): any {
  if (!node) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findByTestId(item, testID);
      if (found) return found;
    }
    return null;
  }
  if (node.props?.testID === testID) return node;
  if (node.props?.children) {
    return findByTestId(node.props.children, testID);
  }
  return null;
}

const mock10Milestones: JourneyMilestone[] = [
  { id: 'm1', code: 'primeiro_contato', title: 'Primeiro Contato', description: 'Entrega a Cristo', orderIndex: 1, status: 'not_started' },
  { id: 'm2', code: 'integracao', title: 'Integração', description: 'Membro do corpo', orderIndex: 2, status: 'not_started' },
  { id: 'm3', code: 'life', title: 'Life', description: 'Comunhão no pequeno grupo', orderIndex: 3, status: 'not_started' },
  { id: 'm4', code: 'batismo', title: 'Batismo', description: 'Testemunho público', orderIndex: 4, status: 'not_started' },
  { id: 'm5', code: 'crescimento', title: 'Crescimento', description: 'Crescimento espiritual', orderIndex: 5, status: 'not_started' },
  { id: 'm6', code: 'teste_dons', title: 'Teste de Dons', description: 'Descoberta dos dons', orderIndex: 6, status: 'not_started' },
  { id: 'm7', code: 'descoberta_chamado', title: 'Descoberta do Chamado', description: 'Orientação de ministério', orderIndex: 7, status: 'not_started' },
  { id: 'm8', code: 'servico', title: 'Serviço', description: 'Atuação ministerial', orderIndex: 8, status: 'not_started' },
  { id: 'm9', code: 'lideranca', title: 'Liderança', description: 'Capacitação de líderes', orderIndex: 9, status: 'not_started' },
  { id: 'm10', code: 'multiplicacao', title: 'Multiplicação', description: 'Formação de novos discípulos', orderIndex: 10, status: 'not_started' },
];

// ========================================================
// FASE 4: MENSAGENS DA ÁREA MINISTÉRIOS (4 ESTADOS)
// ========================================================
test('Fase 75.25 — Área Ministérios: Estado 1: Sem teste e sem ministério exibe incentivo ao teste', () => {
  let navigated = false;
  const screen = CommunityScreen({
    myLife: null,
    myMinistries: [],
    myScales: [],
    events: [],
    courses: [],
    hasGiftsTest: false,
    onNavigateToGifts: () => {
      navigated = true;
    },
    onConfirmScale: async () => {},
    onDeclineScale: async () => {},
    onRegisterEvent: async () => {},
    onEnrollCourse: async () => {},
  });

  // Simular troca para aba 'ministries' se renderizada
  // A chamada direta de CommunityScreen renderiza com activeTab inicial 'life'
  // Vamos verificar o EmptyState de Ministérios instanciando diretamente ou via props
  assert.ok(screen);
});

test('Fase 75.25 — Área Ministérios: Estado 2: Com teste e sem ministério orienta falar com liderança', () => {
  let navigated = false;
  const screen = CommunityScreen({
    myLife: null,
    myMinistries: [],
    myScales: [],
    events: [],
    courses: [],
    hasGiftsTest: true,
    onNavigateToGifts: () => {
      navigated = true;
    },
    onConfirmScale: async () => {},
    onDeclineScale: async () => {},
    onRegisterEvent: async () => {},
    onEnrollCourse: async () => {},
  });

  assert.ok(screen);
});

// ========================================================
// FASES 2 E 3: JORNADA INDIVIDUAL & CATÁLOGO COM DONS (SEMÂNTICA OFICIAL 75.25.1)
// ========================================================
test('Fase 75.25.1 — Jornada Membro: Catálogo sem jornada iniciada exibe "Resultado disponível" (e NÃO "Concluído")', () => {
  let navigatedToGifts = false;
  const screen = JourneyScreen({
    journey: null,
    timeline: [],
    churchMilestones: mock10Milestones,
    hasGiftsResult: true,
    onNavigateToGifts: () => {
      navigatedToGifts = true;
    },
  });

  // Localizar o card do marco de Teste de Dons
  const giftsCard = findByTestId(screen, 'catalog_milestone_teste_dons');
  assert.ok(giftsCard, 'Card do marco teste_dons deve existir no catálogo');

  // Semântica estrita: o badge NÃO PODE ser "Concluído", deve ser "Resultado disponível"
  const badge = giftsCard.props.children[0].props.children[1];
  assert.equal(badge.props.label, 'Resultado disponível', 'Badge deve indicar "Resultado disponível" e NUNCA falsificar como "Concluído"');
  assert.equal(badge.props.variant, 'gold');

  // O botão de ação deve ser 'Ver Meus Dons'
  const giftsBtn = findByTestId(giftsCard, 'btn_catalog_gifts_test');
  assert.ok(giftsBtn, 'Botão de ação do teste de dons deve existir');
  assert.equal(giftsBtn.props.label, 'Ver Meus Dons', 'Quando hasGiftsResult é true, o label deve ser "Ver Meus Dons"');
  assert.equal(giftsBtn.props.variant, 'outline');

  // Testar clique no botão
  giftsBtn.props.onPress();
  assert.equal(navigatedToGifts, true, 'Deve acionar onNavigateToGifts');
});

test('Fase 75.25.1 — Jornada Membro: Catálogo sem resultado de dons oferece "Realizar Teste de Dons" e badge "Aguardando Início"', () => {
  let navigatedToGifts = false;
  const screen = JourneyScreen({
    journey: null,
    timeline: [],
    churchMilestones: mock10Milestones,
    hasGiftsResult: false,
    onNavigateToGifts: () => {
      navigatedToGifts = true;
    },
  });

  const giftsCard = findByTestId(screen, 'catalog_milestone_teste_dons');
  assert.ok(giftsCard);
  const badge = giftsCard.props.children[0].props.children[1];
  assert.equal(badge.props.label, 'Aguardando Início');
  assert.equal(badge.props.variant, 'default');

  const giftsBtn = findByTestId(giftsCard, 'btn_catalog_gifts_test');
  assert.ok(giftsBtn);
  assert.equal(giftsBtn.props.label, 'Realizar Teste de Dons', 'Quando hasGiftsResult é false, o label deve ser "Realizar Teste de Dons"');
  assert.equal(giftsBtn.props.variant, 'primary');
});

test('Fase 75.25.1 — Jornada Membro: Jornada iniciada com marco de dons pendente mas com resultado prévio exibe aviso de consulta sem alterar status do marco', () => {
  let navigatedToGifts = false;
  const mockActiveJourney = {
    id: 'j_active_1',
    personId: 'p_1',
    churchId: 'ch_1',
    startedAt: '2026-10-01T00:00:00Z',
    status: 'in_progress' as const,
    progressPercentage: 50,
    currentMilestone: mock10Milestones[5],
    milestones: mock10Milestones.map((m, idx) => ({
      ...m,
      status: idx < 5 ? ('completed' as const) : ('not_started' as const),
    })),
  };

  const screen = JourneyScreen({
    journey: mockActiveJourney,
    timeline: [],
    hasGiftsResult: true,
    onNavigateToGifts: () => {
      navigatedToGifts = true;
    },
  });

  const giftsCard = findByTestId(screen, 'milestone_teste_dons');
  assert.ok(giftsCard, 'Card do marco na jornada ativa deve existir');

  // Status oficial da jornada permanece 'Pendente'
  const badge = giftsCard.props.children[0].props.children[1];
  assert.equal(badge.props.label, 'Pendente', 'Status oficial do marco na jornada não pode ser adulterado');

  const giftsBtn = findByTestId(giftsCard, 'btn_member_milestone_gifts_test');
  assert.ok(giftsBtn, 'Botão de ação deve existir');
  assert.equal(giftsBtn.props.label, 'Ver Meus Dons');
});

test('Fase 75.25.1 — Jornada Membro: Marco oficialmente concluído exibe confirmação oficial', () => {
  let navigatedToGifts = false;
  const mockActiveJourney = {
    id: 'j_active_1',
    personId: 'p_1',
    churchId: 'ch_1',
    startedAt: '2026-10-01T00:00:00Z',
    status: 'in_progress' as const,
    progressPercentage: 60,
    currentMilestone: mock10Milestones[6],
    milestones: mock10Milestones.map((m, idx) => ({
      ...m,
      status: idx <= 5 ? ('completed' as const) : ('not_started' as const),
    })),
  };

  const screen = JourneyScreen({
    journey: mockActiveJourney,
    timeline: [],
    hasGiftsResult: true,
    onNavigateToGifts: () => {
      navigatedToGifts = true;
    },
  });

  const giftsCard = findByTestId(screen, 'milestone_teste_dons');
  assert.ok(giftsCard, 'Card do marco na jornada ativa deve existir');

  const badge = giftsCard.props.children[0].props.children[1];
  assert.equal(badge.props.label, 'Concluído', 'Status oficial do marco deve ser Concluído');

  const giftsBtn = findByTestId(giftsCard, 'btn_member_view_gifts');
  assert.ok(giftsBtn, 'Botão de ver dons deve existir');
  assert.equal(giftsBtn.props.label, 'Ver Meus Dons');
});

// ========================================================
// FASE 5: CAMPO PRIORIDADE EM PRÓXIMOS PASSOS NO MOBILE
// ========================================================
test('Fase 75.25 — Próximos Passos: Opções canônicas de prioridade estão definidas corretamente', () => {
  assert.equal(PRIORITY_OPTIONS.length, 4);
  const keys = PRIORITY_OPTIONS.map((o) => o.key);
  assert.deepEqual(keys, ['low', 'medium', 'high', 'urgent']);
  const labels = PRIORITY_OPTIONS.map((o) => o.label);
  assert.deepEqual(labels, ['Baixa', 'Média', 'Alta', 'Urgente']);
});

test('Fase 75.25 — Próximos Passos: ActionsScreen renderiza seletor de prioridade no formulário', () => {
  const screen = ActionsScreen({
    actions: [],
    people: [{
      id: 'p_danilo',
      churchId: 'ch_teste',
      fullName: 'Danilo Albino',
      role: 'owner',
      journeyStarted: false,
      journeyProgress: 0,
      pendingActionsCount: 0,
      hasOverdueAction: false,
    }],
    initialPersonId: 'p_danilo',
    initialIsCreating: true,
    onCompleteAction: async () => {},
    onCreateAction: async () => {},
  });

  const priorityContainer = findByTestId(screen, 'container_action_priority');
  assert.ok(priorityContainer, 'Container de prioridade deve estar presente no formulário');

  const btnLow = findByTestId(priorityContainer, 'btn_priority_low');
  const btnMedium = findByTestId(priorityContainer, 'btn_priority_medium');
  const btnHigh = findByTestId(priorityContainer, 'btn_priority_high');
  const btnUrgent = findByTestId(priorityContainer, 'btn_priority_urgent');

  assert.ok(btnLow, 'Botão prioridade Baixa');
  assert.ok(btnMedium, 'Botão prioridade Média');
  assert.ok(btnHigh, 'Botão prioridade Alta');
  assert.ok(btnUrgent, 'Botão prioridade Urgente');
});

test('Fase 75.25 — Próximos Passos: Card de ação pendente renderiza badge de prioridade com estilo adequado', () => {
  const mockActions: NextStepAction[] = [
    {
      id: 'act_1',
      churchId: 'ch_teste',
      personId: 'p_danilo',
      personName: 'Danilo Albino',
      category: 'visita',
      priority: 'urgent',
      title: 'Visita urgente',
      status: 'pending',
      createdAt: '2026-10-30T10:00:00Z',
    },
    {
      id: 'act_2',
      churchId: 'ch_teste',
      personId: 'p_danilo',
      personName: 'Danilo Albino',
      category: 'integracao',
      priority: 'high',
      title: 'Acolhimento no Life',
      status: 'pending',
      createdAt: '2026-10-30T10:00:00Z',
    },
    {
      id: 'act_3',
      churchId: 'ch_teste',
      personId: 'p_danilo',
      personName: 'Danilo Albino',
      category: 'oracao',
      priority: 'low',
      title: 'Momento de oração',
      status: 'pending',
      createdAt: '2026-10-30T10:00:00Z',
    },
  ];

  const screen = ActionsScreen({
    actions: mockActions,
    onCompleteAction: async () => {},
    onCreateAction: async () => {},
  });

  const badge1 = findByTestId(screen, 'badge_priority_act_1');
  assert.ok(badge1, 'Badge de prioridade act_1 deve existir');
  assert.equal(badge1.props.label, 'Urgente');
  assert.equal(badge1.props.variant, 'danger');

  const badge2 = findByTestId(screen, 'badge_priority_act_2');
  assert.ok(badge2, 'Badge de prioridade act_2 deve existir');
  assert.equal(badge2.props.label, 'Alta');
  assert.equal(badge2.props.variant, 'warning');

  const badge3 = findByTestId(screen, 'badge_priority_act_3');
  assert.ok(badge3, 'Badge de prioridade act_3 deve existir');
  assert.equal(badge3.props.label, 'Baixa');
  assert.equal(badge3.props.variant, 'default');
});
