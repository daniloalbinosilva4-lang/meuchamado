import assert from 'node:assert/strict';
import test from 'node:test';
import { CANONICAL_JOURNEY_MILESTONES } from '../src/constants/journeyMilestones.js';
import { JourneyMilestone } from '../src/types/journey.js';
import { calculateJourneyProgress, findCurrentMilestone, isJourneyComplete } from '../src/utils/journeyCalculator.js';

test('Mobile Jornada: 1. Retorna 0% para lista vazia ou nula', () => {
  assert.equal(calculateJourneyProgress(null), 0);
  assert.equal(calculateJourneyProgress(undefined), 0);
  assert.equal(calculateJourneyProgress([]), 0);
});

test('Mobile Jornada: 2. Calcula percentual proporcional rigoroso para o modelo padrão de 9 marcos', () => {
  const milestones: JourneyMilestone[] = CANONICAL_JOURNEY_MILESTONES.map((m) => ({
    id: `m_${m.code}`,
    code: m.code,
    title: m.title,
    description: m.description,
    orderIndex: m.orderIndex,
    status: 'not_started',
  }));

  // Todos not_started -> 0%
  assert.equal(calculateJourneyProgress(milestones), 0);

  // 1 concluído -> 1/9 = 11.11%
  milestones[0].status = 'completed';
  assert.equal(calculateJourneyProgress(milestones), 11.11);

  // 2 concluídos -> 2/9 = 22.22%
  milestones[1].status = 'completed';
  assert.equal(calculateJourneyProgress(milestones), 22.22);

  // 3 concluídos -> 3/9 = 33.33%
  milestones[2].status = 'completed';
  assert.equal(calculateJourneyProgress(milestones), 33.33);

  // 9 concluídos -> 9/9 = 100%
  milestones.forEach((m) => (m.status = 'completed'));
  assert.equal(calculateJourneyProgress(milestones), 100);
});

test('Mobile Jornada: 2b. Calcula percentual proporcional rigoroso para modelo personalizado com 6 marcos', () => {
  const sixMilestones: JourneyMilestone[] = [
    { id: 'm1', code: 'integracao', title: 'Integração', description: '', orderIndex: 1, status: 'not_started' },
    { id: 'm2', code: 'life', title: 'Life', description: '', orderIndex: 2, status: 'not_started' },
    { id: 'm3', code: 'batismo', title: 'Batismo', description: '', orderIndex: 3, status: 'not_started' },
    { id: 'm4', code: 'crescimento', title: 'Crescimento', description: '', orderIndex: 4, status: 'not_started' },
    { id: 'm5', code: 'servico', title: 'Serviço', description: '', orderIndex: 5, status: 'not_started' },
    { id: 'm6', code: 'lideranca', title: 'Liderança', description: '', orderIndex: 6, status: 'not_started' },
  ];

  assert.equal(calculateJourneyProgress(sixMilestones), 0);

  sixMilestones[0].status = 'completed';
  assert.equal(calculateJourneyProgress(sixMilestones), 16.67);

  sixMilestones[1].status = 'completed';
  assert.equal(calculateJourneyProgress(sixMilestones), 33.33);

  sixMilestones[2].status = 'completed';
  assert.equal(calculateJourneyProgress(sixMilestones), 50);

  sixMilestones.forEach((m) => (m.status = 'completed'));
  assert.equal(calculateJourneyProgress(sixMilestones), 100);
});

test('Mobile Jornada: 3. Localiza corretamente o marco atual da pessoa (modelo padrão de 9 marcos)', () => {
  const milestones: JourneyMilestone[] = CANONICAL_JOURNEY_MILESTONES.map((m) => ({
    id: `m_${m.code}`,
    code: m.code,
    title: m.title,
    description: m.description,
    orderIndex: m.orderIndex,
    status: 'not_started',
  }));

  // Inicial: o primeiro not_started é 'primeiro_contato'
  assert.equal(findCurrentMilestone(milestones)?.code, 'primeiro_contato');

  // Quando o primeiro conclui e o segundo está em andamento
  milestones[0].status = 'completed';
  milestones[1].status = 'in_progress';
  assert.equal(findCurrentMilestone(milestones)?.code, 'integracao');

  // Quando todos estão concluídos, retorna o último marco ('multiplicacao')
  milestones.forEach((m) => (m.status = 'completed'));
  assert.equal(findCurrentMilestone(milestones)?.code, 'multiplicacao');
});

test('Mobile Jornada: 4. isJourneyComplete valida conclusão integral de todos os 9 marcos', () => {
  const milestones: JourneyMilestone[] = CANONICAL_JOURNEY_MILESTONES.map((m) => ({
    id: `m_${m.code}`,
    code: m.code,
    title: m.title,
    description: m.description,
    orderIndex: m.orderIndex,
    status: 'not_started',
  }));

  assert.equal(isJourneyComplete(milestones), false);

  milestones.slice(0, 8).forEach((m) => (m.status = 'completed'));
  assert.equal(isJourneyComplete(milestones), false);

  milestones[8].status = 'completed';
  assert.equal(isJourneyComplete(milestones), true);
});

test('Mobile Jornada: 5. Estado real de homologação: 2 concluídos, 1 em andamento, 3 pendentes', () => {
  // Simula exatamente o caso de Leonardo Casagrande na Test Church
  const milestones: JourneyMilestone[] = [
    {
      id: 'm1',
      code: 'integracao',
      title: 'Integração',
      description: 'Boas-vindas',
      orderIndex: 1,
      status: 'completed',
      completedAt: '2026-10-19T16:28:16Z',
    },
    {
      id: 'm2',
      code: 'life',
      title: 'Life',
      description: 'Grupo pequeno',
      orderIndex: 2,
      status: 'completed',
      completedAt: '2026-10-19T16:28:28Z',
    },
    {
      id: 'm3',
      code: 'batismo',
      title: 'Batismo',
      description: 'Confissão pública',
      orderIndex: 3,
      status: 'in_progress',
    },
    {
      id: 'm4',
      code: 'crescimento',
      title: 'Crescimento',
      description: 'Maturidade espiritual',
      orderIndex: 4,
      status: 'pending',
    },
    {
      id: 'm5',
      code: 'servico',
      title: 'Serviço',
      description: 'Ministério e dons',
      orderIndex: 5,
      status: 'pending',
    },
    {
      id: 'm6',
      code: 'lideranca',
      title: 'Liderança',
      description: 'Desenvolvimento de líderes',
      orderIndex: 6,
      status: 'pending',
    },
  ];

  // Percentual deve ser exatamente 33.33% (2/6)
  assert.equal(calculateJourneyProgress(milestones), 33.33);

  // Marco atual deve ser o marco em andamento (batismo)
  const current = findCurrentMilestone(milestones);
  assert.ok(current);
  assert.equal(current?.code, 'batismo');
  assert.equal(current?.status, 'in_progress');
});

test('Mobile Jornada: 6. PersonDetailScreen exibe botão de conclusão APENAS no marco em andamento', async () => {
  const { PersonDetailScreen } = await import('../src/screens/leader/PersonDetailScreen.js');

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

  const milestones: JourneyMilestone[] = [
    {
      id: 'm1',
      code: 'integracao',
      title: 'Integração',
      description: 'Boas-vindas',
      orderIndex: 1,
      status: 'completed',
      completedAt: '2026-10-19T16:28:16Z',
    },
    {
      id: 'm2',
      code: 'life',
      title: 'Life',
      description: 'Grupo pequeno',
      orderIndex: 2,
      status: 'completed',
      completedAt: '2026-10-19T16:28:28Z',
    },
    {
      id: 'm3',
      code: 'batismo',
      title: 'Batismo',
      description: 'Confissão pública',
      orderIndex: 3,
      status: 'in_progress',
    },
    {
      id: 'm4',
      code: 'crescimento',
      title: 'Crescimento',
      description: 'Maturidade espiritual',
      orderIndex: 4,
      status: 'pending',
    },
    {
      id: 'm5',
      code: 'servico',
      title: 'Serviço',
      description: 'Ministério e dons',
      orderIndex: 5,
      status: 'pending',
    },
    {
      id: 'm6',
      code: 'lideranca',
      title: 'Liderança',
      description: 'Desenvolvimento de líderes',
      orderIndex: 6,
      status: 'pending',
    },
  ];

  const person = {
    id: 'p_leo',
    churchId: 'ch_1',
    fullName: 'Leonardo Casagrande',
    role: 'member' as const,
    journeyStarted: true,
    journeyProgress: 33.33,
    currentMilestoneTitle: 'Batismo',
    pendingActionsCount: 0,
    hasOverdueAction: false,
  };

  const journey = {
    id: 'pj_leo',
    personId: 'p_leo',
    churchId: 'ch_1',
    startedAt: '2026-10-19T16:27:58Z',
    status: 'in_progress' as const,
    progressPercentage: 33.33,
    currentMilestone: milestones[2],
    milestones,
  };

  const screen = PersonDetailScreen({
    person,
    journey,
    actions: [],
    onStartJourney: async () => {},
    onCompleteMilestone: async () => {},
    onCreateAction: () => {},
    onSelectAction: () => {},
    onBack: () => {},
  }) as any;

  // Marcos concluídos NÃO devem ter botão de conclusão
  assert.equal(findByTestId(screen, 'btn_complete_milestone_integracao'), null);
  assert.equal(findByTestId(screen, 'btn_complete_milestone_life'), null);

  // Marco em andamento DEVE ter botão de conclusão
  const btnBatismo = findByTestId(screen, 'btn_complete_milestone_batismo');
  assert.ok(btnBatismo, 'Botão de concluir marco atual deve existir');

  // Marcos futuros pendentes NÃO devem ter botão de conclusão
  assert.equal(findByTestId(screen, 'btn_complete_milestone_crescimento'), null);
  assert.equal(findByTestId(screen, 'btn_complete_milestone_servico'), null);
  assert.equal(findByTestId(screen, 'btn_complete_milestone_lideranca'), null);
});

test('Mobile Ícones: 7. Icon resolve variantes -outline sem fallback indevido', async () => {
  const { Icon } = await import('../src/components/Icon.js');

  const iconHome = Icon({ name: 'home-outline' }) as any;
  const iconCompass = Icon({ name: 'compass-outline' }) as any;
  const iconSparkles = Icon({ name: 'sparkles-outline' }) as any;
  const iconPeople = Icon({ name: 'people-outline' }) as any;
  const iconGrid = Icon({ name: 'grid-outline' }) as any;
  const iconCheckbox = Icon({ name: 'checkbox-outline' }) as any;

  assert.notEqual(iconHome.props.children.props.children, '✦');
  assert.notEqual(iconCompass.props.children.props.children, '✦');
  assert.notEqual(iconPeople.props.children.props.children, '✦');
  assert.notEqual(iconGrid.props.children.props.children, '✦');
  assert.notEqual(iconCheckbox.props.children.props.children, '✦');
});
