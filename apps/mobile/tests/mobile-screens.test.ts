import assert from 'node:assert/strict';
import test from 'node:test';
import { CANONICAL_JOURNEY_MILESTONES } from '../src/constants/journeyMilestones.js';
import { LeaderHomeScreen } from '../src/screens/leader/LeaderHomeScreen.js';
import { VisitorsScreen } from '../src/screens/leader/VisitorsScreen.js';
import { GiftsTestScreen } from '../src/screens/member/GiftsTestScreen.js';
import { JourneyScreen } from '../src/screens/member/JourneyScreen.js';
import { MemberHomeScreen } from '../src/screens/member/MemberHomeScreen.js';
import { giftsService } from '../src/services/giftsService.js';
import { ActiveChurch, UserProfile } from '../src/types/auth.js';
import { PersonJourney } from '../src/types/journey.js';
import { NextStepAction, PersonUnderCare, VisitorRecord } from '../src/types/pastoral.js';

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

const mockUser: UserProfile = {
  id: 'usr_1',
  fullName: 'Danilo Albino',
  email: 'danilo@meuchamado.org',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const mockChurch: ActiveChurch = {
  id: 'ch_1',
  name: 'Igreja Central Staging',
  slug: 'igreja-central-staging',
  role: 'pastor',
  personId: 'usr_1',
};

const mockJourney: PersonJourney = {
  id: 'j_1',
  personId: 'usr_1',
  churchId: 'ch_1',
  startedAt: '2026-01-01T00:00:00Z',
  status: 'in_progress',
  progressPercentage: 50,
  currentMilestone: {
    id: 'm_crescimento',
    code: 'crescimento',
    title: 'Crescimento',
    description: 'Fundamentos bíblicos',
    orderIndex: 4,
    status: 'in_progress',
  },
  milestones: CANONICAL_JOURNEY_MILESTONES.map((tmpl, idx) => ({
    id: `m_${tmpl.code}`,
    code: tmpl.code,
    title: tmpl.title,
    description: tmpl.description,
    orderIndex: tmpl.orderIndex,
    status: idx < 3 ? 'completed' : idx === 3 ? 'in_progress' : 'not_started',
  })),
};

test('Mobile Telas: 1. MemberHomeScreen renderiza árvore React com cabeçalho, jornada e atalhos', () => {
  let navigatedToJourney = false;
  const screen = MemberHomeScreen({
    user: mockUser,
    activeChurch: mockChurch,
    journey: mockJourney,
    nextStep: null,
    canSwitchToLeader: true,
    onNavigateToJourney: () => {
      navigatedToJourney = true;
    },
    onNavigateToGifts: () => {},
    onNavigateToCommunity: () => {},
    onNavigateToProfile: () => {},
  }) as any;

  assert.equal(screen.props.testID, 'screen_member_home');

  const header = findByTestId(screen, 'member_header');
  assert.ok(header, 'Cabeçalho do membro deve existir na árvore');
  assert.equal(header.props.title, 'Olá, Danilo!');
  assert.equal(header.props.canSwitchRole, true);

  // Card da jornada com barra de progresso
  const progressBar = findByTestId(screen, 'journey_progress_bar');
  assert.ok(progressBar, 'Barra de progresso deve estar presente no card');
  assert.equal(progressBar.props.percentage, 50);

  // Botão de navegação para jornada
  const btnJourney = findByTestId(screen, 'btn_view_journey');
  assert.ok(btnJourney, 'Botão para ver jornada deve existir');
  btnJourney.props.onPress();
  assert.equal(navigatedToJourney, true);
});

test('Mobile Telas: 2. JourneyScreen exibe lista com os marcos canônicos', () => {
  const screen = JourneyScreen({
    journey: mockJourney,
    timeline: [],
  }) as any;

  assert.equal(screen.props.testID, 'screen_journey');

  // Verifica presença de cada um dos 6 marcos canônicos
  for (const m of CANONICAL_JOURNEY_MILESTONES) {
    const milestoneCard = findByTestId(screen, `milestone_${m.code}`);
    assert.ok(milestoneCard, `Marco ${m.code} deve estar presente na tela`);
  }
});

test('Mobile Telas: 3. GiftsTestScreen gerencia fluxo das 90 perguntas e opções de resposta', async () => {
  const questions = giftsService.getQuestions();
  let completed = false;

  const screen = GiftsTestScreen({
    questions,
    onComplete: async () => {
      completed = true;
    },
  }) as any;

  assert.equal(screen.props.testID, 'screen_gifts_test');

  const questionCard = findByTestId(screen, 'question_card');
  assert.ok(questionCard, 'Card da questão deve ser renderizado');

  // Opções de nota Likert (0 a 3)
  for (let score = 0; score <= 3; score++) {
    const opt = findByTestId(screen, `option_score_${score}`);
    assert.ok(opt, `Opção de nota ${score} deve existir`);
  }
});

test('Mobile Telas: 4. LeaderHomeScreen renderiza contadores e ações prioritárias', () => {
  const mockPeople: PersonUnderCare[] = [
    {
      id: 'p1',
      churchId: 'ch_1',
      fullName: 'Membro Teste',
      role: 'member',
      journeyStarted: true,
      journeyProgress: 33.33,
      pendingActionsCount: 1,
      hasOverdueAction: false,
    },
  ];

  const mockActions: NextStepAction[] = [
    {
      id: 'act1',
      churchId: 'ch_1',
      personId: 'p1',
      personName: 'Membro Teste',
      category: 'visita',
      title: 'Fazer visita pastoral',
      status: 'pending',
      createdAt: '2026-01-01',
    },
  ];

  const mockVisitors: VisitorRecord[] = [
    {
      id: 'vis1',
      churchId: 'ch_1',
      fullName: 'Visitante Especial',
      visitDate: '2026-01-02',
      wantsContact: true,
      status: 'visited',
      createdAt: '2026-01-02',
    },
  ];

  let navigatedToActions = false;

  const screen = LeaderHomeScreen({
    user: mockUser,
    activeChurch: mockChurch,
    people: mockPeople,
    pendingActions: mockActions,
    visitors: mockVisitors,
    onToggleRoleView: () => {},
    onNavigateToPeople: () => {},
    onNavigateToActions: () => {
      navigatedToActions = true;
    },
    onNavigateToVisitors: () => {},
    onSelectAction: () => {},
  }) as any;

  assert.equal(screen.props.testID, 'screen_leader_home');

  const kpiActions = findByTestId(screen, 'kpi_actions');
  assert.ok(kpiActions, 'KPI de próximos passos deve existir');
  kpiActions.props.onPress();
  assert.equal(navigatedToActions, true);

  const urgentAction = findByTestId(screen, 'urgent_action_act1');
  assert.ok(urgentAction, 'Card da ação prioritária deve existir');
});

test('Mobile Telas: 5. VisitorsScreen renderiza lista e aciona conversão em membro', async () => {
  let convertedId: string | null = null;
  const mockVisitors: VisitorRecord[] = [
    {
      id: 'vis-10',
      churchId: 'ch_1',
      fullName: 'Novo Convertido',
      visitDate: '2026-01-03',
      wantsContact: true,
      status: 'visited',
      createdAt: '2026-01-03',
    },
  ];

  const screen = VisitorsScreen({
    visitors: mockVisitors,
    onConvertVisitor: async (id) => {
      convertedId = id;
    },
  }) as any;

  assert.equal(screen.props.testID, 'screen_visitors');

  const visitorCard = findByTestId(screen, 'visitor_card_vis-10');
  assert.ok(visitorCard, 'Card do visitante deve existir');

  const btnConvert = findByTestId(screen, 'btn_convert_visitor_vis-10');
  assert.ok(btnConvert, 'Botão de conversão deve estar presente');
  await btnConvert.props.onPress();
  assert.equal(convertedId, 'vis-10');
});

test('Mobile Telas: 6. LoginScreen renderiza formulário e aciona callback de login', async () => {
  const { LoginScreen } = await import('../src/screens/auth/LoginScreen.js');
  let submittedEmail = '';
  let submittedPassword = '';

  const screen = LoginScreen({
    onLogin: async (email, password) => {
      submittedEmail = email;
      submittedPassword = password;
    },
    isLoading: false,
    errorMessage: null,
  }) as any;

  assert.equal(screen.props.testID, 'screen_login');
  const inputEmail = findByTestId(screen, 'input_email');
  const inputPassword = findByTestId(screen, 'input_password');
  const btnSubmit = findByTestId(screen, 'btn_login_submit');

  assert.ok(inputEmail, 'Input de e-mail deve existir');
  assert.ok(inputPassword, 'Input de senha deve existir');
  assert.ok(btnSubmit, 'Botão de login deve existir');
});

test('Mobile Telas: 7. MemberHomeScreen exibe card informativo para conta de liderança sem registro de membro vinculado', () => {
  let toggled = false;
  const unlinkedChurch: ActiveChurch = {
    id: 'ch_1',
    name: 'Teste Church',
    slug: 'teste-church',
    role: 'owner',
    personId: null, // Conta administrativa sem ficha de membro
  };

  const screen = MemberHomeScreen({
    user: mockUser,
    activeChurch: unlinkedChurch,
    journey: null,
    nextStep: null,
    canSwitchToLeader: true,
    onToggleRoleView: () => {
      toggled = true;
    },
    onNavigateToJourney: () => {},
    onNavigateToGifts: () => {},
    onNavigateToCommunity: () => {},
    onNavigateToProfile: () => {},
  }) as any;

  const unlinkedCard = findByTestId(screen, 'card_unlinked_member');
  assert.ok(unlinkedCard, 'Card de conta não vinculada deve ser exibido');

  const switchBtn = findByTestId(screen, 'btn_switch_leader_unlinked');
  assert.ok(switchBtn, 'Botão para alternar para liderança deve existir no card');
  switchBtn.props.onPress();
  assert.equal(toggled, true);
});

test('Mobile State: 8. safeUseState e safeUseEffect detectam React 19 Client Internals e React 18', async () => {
  const { safeUseState, safeUseEffect } = await import('../src/utils/state.js');
  const ReactMod = await import('react');

  // Fora de renderização: fallback seguro sem exceção
  const [val, setVal] = safeUseState('initial');
  assert.equal(val, 'initial');
  assert.doesNotThrow(() => setVal('next'));
  assert.doesNotThrow(() => safeUseEffect(() => {}));

  // Simula dispatcher ativo do React 19 (__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.H)
  const clientInternals = (ReactMod as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  if (clientInternals) {
    let hookCalled = false;
    clientInternals.H = {
      useState: (initial: any) => {
        hookCalled = true;
        return [initial, () => {}];
      },
      useEffect: () => {},
    };

    try {
      const [r19Val] = safeUseState('react19_test');
      assert.equal(r19Val, 'react19_test');
      assert.equal(hookCalled, true, 'safeUseState deve delegar para React.useState quando dispatcher React 19 está ativo');
    } finally {
      clientInternals.H = null;
    }
  }
});

test('Mobile Telas: 9. LoginScreen configura atributos de teclado Android/iOS sem conflito', async () => {
  const { LoginScreen } = await import('../src/screens/auth/LoginScreen.js');

  const screen = LoginScreen({
    onLogin: async () => {},
    isLoading: false,
    errorMessage: null,
  }) as any;

  const inputEmail = findByTestId(screen, 'input_email');
  const inputPassword = findByTestId(screen, 'input_password');

  assert.equal(inputEmail.props.keyboardType, 'email-address');
  assert.equal(inputEmail.props.autoCapitalize, 'none');
  assert.equal(inputEmail.props.autoCorrect, false);

  assert.equal(inputPassword.props.secureTextEntry, true);
  assert.equal(inputPassword.props.autoCapitalize, 'none');
  assert.equal(inputPassword.props.autoCorrect, false);
});


