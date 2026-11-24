import assert from 'node:assert/strict';
import test from 'node:test';
import { formatPeopleCount, formatPhone, formatRole } from '../src/utils/roleFormatter.js';
import { formatDate, formatDateForInput, parseAndValidateBirthDate } from '../src/utils/dateFormatter.js';
import { authService } from '../src/services/authService.js';
import { pastoralService } from '../src/services/pastoralService.js';
import { giftsService } from '../src/services/giftsService.js';
import { resetMobileSupabaseClient, setMobileSupabaseClient } from '../src/services/supabase.js';
import { MemberProfileScreen } from '../src/screens/member/MemberProfileScreen.js';
import { PersonDetailScreen } from '../src/screens/leader/PersonDetailScreen.js';
import { GiftsResultScreen } from '../src/screens/member/GiftsResultScreen.js';
import { SpiritualGiftsTestResult } from '../src/types/gifts.js';
import { UserProfile, ActiveChurch } from '../src/types/auth.js';
import { PersonUnderCare } from '../src/types/pastoral.js';

function findByTestId(tree: any, testId: string): any {
  if (!tree) return null;
  if (tree.props && tree.props.testID === testId) return tree;
  if (tree.props && tree.props.children) {
    const children = Array.isArray(tree.props.children)
      ? tree.props.children
      : [tree.props.children];
    for (const child of children) {
      const found = findByTestId(child, testId);
      if (found) return found;
    }
  }
  return null;
}

test('Fase 75: 1. roleFormatter traduz papéis e pluralização corretamente', () => {
  assert.equal(formatRole('owner'), 'Responsável pela igreja');
  assert.equal(formatRole('administrator'), 'Administrador');
  assert.equal(formatRole('pastor'), 'Pastor');
  assert.equal(formatRole('leader'), 'Líder');
  assert.equal(formatRole('member'), 'Membro');
  assert.equal(formatRole('volunteer'), 'Voluntário');
  assert.equal(formatRole('unknown_role'), 'unknown_role');

  assert.equal(formatPeopleCount(0), 'Nenhuma pessoa acompanhada');
  assert.equal(formatPeopleCount(1), '1 pessoa acompanhada');
  assert.equal(formatPeopleCount(2), '2 pessoas acompanhadas');
  assert.equal(formatPeopleCount(10), '10 pessoas acompanhadas');

  assert.equal(formatPhone('11941454333'), '(11) 94145-4333');
  assert.equal(formatPhone('1133334444'), '(11) 3333-4444');
  assert.equal(formatPhone(null), 'Não informado');
});

test('Fase 75: 2. updateUserProfile valida campos obrigatórios e rejeita entradas inválidas', async () => {
  // Rejeita nome vazio
  await assert.rejects(
    () => authService.updateUserProfile('usr_1', { fullName: '   ' }),
    /O nome não pode estar em branco/
  );

  // Rejeita nome excessivamente longo (> 150)
  await assert.rejects(
    () => authService.updateUserProfile('usr_1', { fullName: 'A'.repeat(151) }),
    /O nome não pode exceder 150 caracteres/
  );

  // Rejeita telefone excessivamente longo (> 30)
  await assert.rejects(
    () => authService.updateUserProfile('usr_1', { fullName: 'Danilo', phone: '1'.repeat(31) }),
    /O telefone não pode exceder 30 caracteres/
  );

  // Rejeita data de nascimento inválida
  await assert.rejects(
    () => authService.updateUserProfile('usr_1', { fullName: 'Danilo', birthDate: 'data-invalida' }),
    /Formato de data inválido/
  );

  // Rejeita ano inválido como 0033
  await assert.rejects(
    () => authService.updateUserProfile('usr_1', { fullName: 'Danilo', birthDate: '0033-01-31' }),
    /Ano de nascimento inválido/
  );
  await assert.rejects(
    () => authService.updateUserProfile('usr_1', { fullName: 'Danilo', birthDate: '31/01/0033' }),
    /Ano de nascimento inválido/
  );

  // Rejeita data futura
  await assert.rejects(
    () => authService.updateUserProfile('usr_1', { fullName: 'Danilo', birthDate: '2099-01-01' }),
    /Data de nascimento não pode ser no futuro/
  );
});

test('Fase 75: 3. updateUserProfile persiste alterações no user_profiles e people com cliente simulado', async () => {
  let updatedUserProfile: any = null;
  let updatedPerson: any = null;

  const mockClient: any = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { preferences: { existing_pref: true } },
            error: null,
          }),
        }),
      }),
      update: (payload: any) => ({
        eq: (col1: string, val1: any) => ({
          eq: async (col2: string, val2: any) => {
            if (table === 'people') updatedPerson = { col1, val1, col2, val2, payload };
            return { error: null };
          },
          then: async (resolve: any) => {
            if (table === 'user_profiles') updatedUserProfile = { col1, val1, payload };
            return resolve({ error: null });
          },
        }),
      }),
    }),
  };

  setMobileSupabaseClient(mockClient);
  try {
    const updated = await authService.updateUserProfile(
      'usr_test_1',
      {
        fullName: 'Danilo Atualizado',
        phone: '11941454333',
        birthDate: '1985-06-20',
      },
      'church_test_1',
      'person_test_1'
    );

    assert.equal(updated.fullName, 'Danilo Atualizado');
    assert.equal(updated.phone, '11941454333');
    assert.equal(updated.birthDate, '1985-06-20');

    assert.ok(updatedUserProfile, 'Deve atualizar user_profiles');
    assert.equal(updatedUserProfile.payload.display_name, 'Danilo Atualizado');
    assert.equal(updatedUserProfile.payload.preferences.phone, '11941454333');

    assert.ok(updatedPerson, 'Deve sincronizar people da igreja ativa');
    assert.equal(updatedPerson.payload.full_name, 'Danilo Atualizado');
    assert.equal(updatedPerson.payload.preferred_name, 'Danilo Atualizado');
    assert.equal(updatedPerson.payload.phone, '11941454333');
    assert.equal(updatedPerson.payload.phone_normalized, '11941454333');
    assert.equal(updatedPerson.payload.birth_date, '1985-06-20');
  } finally {
    resetMobileSupabaseClient();
  }
});

test('Fase 75: 4. pastoralService.getPersonGifts bloqueia membros comuns e papéis não autorizados', async () => {
  // Membro comum tentando consultar dons
  const memberResult = await pastoralService.getPersonGifts('p1', 'ch1', 'member');
  assert.equal(memberResult, null, 'Membro comum não pode consultar Dons de terceiros');

  // Papel nulo ou indefinido
  const undefinedResult = await pastoralService.getPersonGifts('p1', 'ch1', undefined);
  assert.equal(undefinedResult, null, 'Sem papel definido deve bloquear consulta');

  // Papel desconhecido
  const unknownResult = await pastoralService.getPersonGifts('p1', 'ch1', 'guest' as any);
  assert.equal(unknownResult, null, 'Papel não pastoral deve ser bloqueado');
});

test('Fase 75: 5. pastoralService.getPersonGifts autoriza liderança e isola por igreja (multi-tenant)', async () => {
  const mockGifts: SpiritualGiftsTestResult = {
    id: 'res_1',
    personId: 'p_leonardo',
    churchId: 'ch_teste',
    completedAt: '2026-10-21T10:00:00.000Z',
    scores: [
      { id: 'pastoreio', name: 'Pastoreio', score: 14, maxScore: 15, percentage: 93, ministrySuggestions: ['Life', 'Cuidado'] },
      { id: 'ensino', name: 'Ensino', score: 13, maxScore: 15, percentage: 87, ministrySuggestions: ['Discipulado'] },
      { id: 'servico_pratico', name: 'Serviço', score: 12, maxScore: 15, percentage: 80, ministrySuggestions: ['Diaconia'] },
    ],
    topGifts: [
      { id: 'pastoreio', name: 'Pastoreio', score: 14, maxScore: 15, percentage: 93, ministrySuggestions: ['Life', 'Cuidado'] },
      { id: 'ensino', name: 'Ensino', score: 13, maxScore: 15, percentage: 87, ministrySuggestions: ['Discipulado'] },
      { id: 'servico_pratico', name: 'Serviço', score: 12, maxScore: 15, percentage: 80, ministrySuggestions: ['Diaconia'] },
    ],
    recommendedMinistries: ['Life', 'Cuidado', 'Discipulado', 'Diaconia'],
  };

  // Salva no giftsService para simular resultado persistido
  await giftsService.saveResult(mockGifts);

  // Líder da mesma igreja obtém resultado
  const leaderResult = await pastoralService.getPersonGifts('p_leonardo', 'ch_teste', 'owner');
  assert.ok(leaderResult, 'Líder da mesma igreja deve visualizar resultado');
  assert.equal(leaderResult?.personId, 'p_leonardo');
  assert.equal(leaderResult?.topGifts.length, 3);
  assert.equal(leaderResult?.topGifts[0].name, 'Pastoreio');
  assert.equal(leaderResult?.topGifts[0].percentage, 93);

  // Tentativa de consulta com churchId divergente (cross-tenant)
  const crossTenantResult = await pastoralService.getPersonGifts('p_leonardo', 'ch_outra_estrangeira', 'owner');
  assert.equal(crossTenantResult, null, 'Não deve retornar resultado de pessoa de outra igreja');
});

test('Fase 75: 6. PersonDetailScreen exibe Dons e Chamado com ranking ou estado vazio amigável', () => {
  const mockPerson: PersonUnderCare = {
    id: 'p_1',
    churchId: 'ch_1',
    fullName: 'Leonardo Casagrande',
    role: 'member',
    journeyStarted: true,
    journeyProgress: 50,
    pendingActionsCount: 0,
    hasOverdueAction: false,
  };

  const mockGifts: SpiritualGiftsTestResult = {
    id: 'res_1',
    personId: 'p_1',
    churchId: 'ch_1',
    completedAt: '2026-10-21T10:00:00.000Z',
    scores: [
      { id: 'pastoreio', name: 'Pastoreio', score: 14, maxScore: 15, percentage: 93, ministrySuggestions: ['Life'] },
      { id: 'ensino', name: 'Ensino', score: 13, maxScore: 15, percentage: 87, ministrySuggestions: ['Discipulado'] },
      { id: 'servico_pratico', name: 'Serviço', score: 12, maxScore: 15, percentage: 80, ministrySuggestions: ['Diaconia'] },
    ],
    topGifts: [
      { id: 'pastoreio', name: 'Pastoreio', score: 14, maxScore: 15, percentage: 93, ministrySuggestions: ['Life'] },
      { id: 'ensino', name: 'Ensino', score: 13, maxScore: 15, percentage: 87, ministrySuggestions: ['Discipulado'] },
      { id: 'servico_pratico', name: 'Serviço', score: 12, maxScore: 15, percentage: 80, ministrySuggestions: ['Diaconia'] },
    ],
    recommendedMinistries: ['Life', 'Discipulado', 'Diaconia'],
  };

  // 1. Com resultado de Dons
  const screenWithGifts = PersonDetailScreen({
    person: mockPerson,
    journey: null,
    actions: [],
    gifts: mockGifts,
    onStartJourney: async () => {},
    onCompleteMilestone: async () => {},
    onCreateAction: () => {},
    onSelectAction: () => {},
    onBack: () => {},
  }) as any;

  const cardGifts = findByTestId(screenWithGifts, 'card_person_gifts');
  assert.ok(cardGifts, 'Card de Dons e Chamado deve ser renderizado');
  const topGift1 = findByTestId(screenWithGifts, 'leader_top_gift_pastoreio');
  assert.ok(topGift1, 'Top gift 1 deve estar visível');
  const toggleBtn = findByTestId(screenWithGifts, 'btn_toggle_all_gifts');
  assert.ok(toggleBtn, 'Botão para ver os 18 dons deve existir');

  // 2. Sem resultado de Dons (estado vazio amigável)
  const screenEmptyGifts = PersonDetailScreen({
    person: mockPerson,
    journey: null,
    actions: [],
    gifts: null,
    onStartJourney: async () => {},
    onCompleteMilestone: async () => {},
    onCreateAction: () => {},
    onSelectAction: () => {},
    onBack: () => {},
  }) as any;

  const emptyBox = findByTestId(screenEmptyGifts, 'empty_gifts_box');
  assert.ok(emptyBox, 'Estado vazio amigável deve ser exibido quando pessoa não realizou o teste');
});

test('Fase 75: 7. MemberProfileScreen renderiza dados pessoais, badge traduzido e botão de editar', () => {
  const mockUser: UserProfile = {
    id: 'usr_danilo',
    fullName: 'Danilo Albino',
    email: 'danilo@meuchamado.org',
    phone: '11941454333',
    birthDate: '1985-06-20',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  };

  const mockChurch: ActiveChurch = {
    id: 'ch_teste',
    name: 'Teste Church',
    slug: 'teste-church',
    role: 'owner',
    personId: null,
  };

  const screen = MemberProfileScreen({
    user: mockUser,
    activeChurch: mockChurch,
    churches: [],
    currentView: 'member',
    canSwitchToLeader: true,
    onToggleRoleView: () => {},
    onLogout: async () => {},
  }) as any;

  // Botão de editar dados
  const btnEdit = findByTestId(screen, 'btn_edit_profile');
  assert.ok(btnEdit, 'Botão Editar Dados Pessoais deve estar presente');

  // Valores formatados
  const phoneValue = findByTestId(screen, 'profile_phone_value');
  assert.ok(phoneValue);
  assert.equal(phoneValue.props.children, '(11) 94145-4333');

  // Papel traduzido: owner -> Responsável pela igreja
  const roleBadge = findByTestId(screen, 'badge_church_role');
  assert.ok(roleBadge);
  assert.equal(roleBadge.props.label, 'Responsável pela igreja');

  // Botão discreto de logout com confirmação
  const btnLogout = findByTestId(screen, 'btn_logout');
  assert.ok(btnLogout, 'Botão de logout com estilo outline deve existir');
});

test('Fase 75.1: 8. updateUserProfile para conta sem person_id persiste em user_profiles sem afetar people', async () => {
  let updatedUserProfile: any = null;
  let updatedPerson: any = null;

  const mockClient: any = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { preferences: { dark_mode: false } },
            error: null,
          }),
        }),
      }),
      update: (payload: any) => ({
        eq: (col1: string, val1: any) => ({
          eq: async (col2: string, val2: any) => {
            if (table === 'people') updatedPerson = { col1, val1, col2, val2, payload };
            return { error: null };
          },
          then: async (resolve: any) => {
            if (table === 'user_profiles') updatedUserProfile = { col1, val1, payload };
            return resolve({ error: null });
          },
        }),
      }),
    }),
  };

  setMobileSupabaseClient(mockClient);
  try {
    const updated = await authService.updateUserProfile(
      'usr_owner_danilo',
      {
        fullName: 'Danilo Albino',
        phone: '11999998888',
        birthDate: '1985-01-01',
      },
      'church_teste',
      null // personId é null (conta administradora sem person_id)
    );

    assert.equal(updated.fullName, 'Danilo Albino');
    assert.equal(updated.phone, '11999998888');
    assert.ok(updatedUserProfile, 'Deve atualizar user_profiles mesmo sem person_id');
    assert.equal(updatedPerson, null, 'NÃO deve tentar atualizar a tabela people se person_id for nulo');
  } finally {
    resetMobileSupabaseClient();
  }
});

test('Fase 75.1 / 75.7B / 75.8.1: 9. Auditoria de integridade do pacote APK (versionCode >= 3, local versioning e segurança)', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');

  const appJson = JSON.parse(
    await fs.readFile(path.resolve(process.cwd(), 'apps/mobile/app.json'), 'utf-8')
  );
  assert.equal(appJson.expo.android.package, 'org.meuchamado.app');
  assert.ok(appJson.expo.android.versionCode >= 3, 'versionCode deve estar incrementado (>= 3)');
  assert.equal(appJson.expo.extra.supabaseUrl, 'https://shdtswqrwrqyzrcvwcgu.supabase.co');

  const easJson = JSON.parse(
    await fs.readFile(path.resolve(process.cwd(), 'apps/mobile/eas.json'), 'utf-8')
  );
  assert.equal(easJson.cli.appVersionSource, 'local', 'cli.appVersionSource deve ser local para gerenciar versionCode');
  assert.equal(easJson.build.preview.android.buildType, 'apk');
  assert.equal(easJson.build.preview.distribution, 'internal');

  // Validação de segurança: anon key não pode ser service_role
  const anonKey = easJson.build.preview.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  const parts = anonKey.split('.');
  assert.equal(parts.length, 3, 'JWT deve possuir 3 partes');
  const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString('utf-8'));
  assert.equal(payload.role, 'anon', 'JWT em eas.json deve possuir estritamente role anon');
  assert.notEqual(payload.role, 'service_role', 'service_role NUNCA deve ser empacotada no cliente mobile');
});

test('Fase 75.3: 10. Normalização e validação de datas de nascimento (rejeição de 0033 e formatos BR/ISO)', () => {
  // 1. Rejeição de anos inválidos (< 1900 como 0033)
  const res33Iso = parseAndValidateBirthDate('0033-01-31');
  assert.equal(res33Iso.isValid, false);
  assert.match(res33Iso.error || '', /Ano de nascimento inválido \(33\)/);

  const res33Br = parseAndValidateBirthDate('31/01/0033');
  assert.equal(res33Br.isValid, false);
  assert.match(res33Br.error || '', /Ano de nascimento inválido \(33\)/);

  // 2. Aceitação de formatos e normalização para AAAA-MM-DD
  const resBr = parseAndValidateBirthDate('27/09/1979');
  assert.equal(resBr.isValid, true);
  assert.equal(resBr.isoDate, '1979-09-27');

  const resHifen = parseAndValidateBirthDate('27-09-1979');
  assert.equal(resHifen.isValid, true);
  assert.equal(resHifen.isoDate, '1979-09-27');

  const resIso = parseAndValidateBirthDate('1979-09-27');
  assert.equal(resIso.isValid, true);
  assert.equal(resIso.isoDate, '1979-09-27');

  // 3. Validação de dias e anos bissextos
  const resBissextoValido = parseAndValidateBirthDate('29/02/2024');
  assert.equal(resBissextoValido.isValid, true);
  assert.equal(resBissextoValido.isoDate, '2024-02-29');

  const resBissextoInvalido = parseAndValidateBirthDate('29/02/2023');
  assert.equal(resBissextoInvalido.isValid, false);
  assert.match(resBissextoInvalido.error || '', /Dia inválido para o mês 02\/2023/);

  // 4. Formatação sem distorção de fuso horário UTC (preserva o dia 27 exato)
  assert.equal(formatDate('1979-09-27'), '27/09/1979');
  assert.equal(formatDate('27-09-1979'), '27/09/1979');
  assert.equal(formatDate('27/09/1979'), '27/09/1979');
  assert.equal(formatDate('0033-01-31'), '-');
  assert.equal(formatDate(null), '-');

  // 5. formatDateForInput retorna DD/MM/AAAA para o formulário
  assert.equal(formatDateForInput('1979-09-27'), '27/09/1979');
  assert.equal(formatDateForInput('27-09-1979'), '27/09/1979');
  assert.equal(formatDateForInput(null), '');
});

test('Fase 75.3: 11. Isolamento estrito entre identidades: dons da pessoa selecionada vs dons do líder', async () => {
  const leaderUserId = 'usr_danilo_owner';
  const personLeonardoId = 'p_leonardo_casagrande';
  const churchId = 'ch_teste_church';

  // Simula resultado local apenas para o Danilo
  const daniloGifts: SpiritualGiftsTestResult = {
    id: 'res_danilo',
    personId: leaderUserId,
    churchId,
    completedAt: '2026-10-21T11:00:00.000Z',
    scores: [
      { id: 'sabedoria', name: 'Sabedoria', score: 13, maxScore: 15, percentage: 87, ministrySuggestions: [] },
      { id: 'contribuicao', name: 'Contribuição', score: 10, maxScore: 15, percentage: 67, ministrySuggestions: [] },
      { id: 'evangelismo', name: 'Evangelismo', score: 10, maxScore: 15, percentage: 67, ministrySuggestions: [] },
    ],
    topGifts: [
      { id: 'sabedoria', name: 'Sabedoria', score: 13, maxScore: 15, percentage: 87, ministrySuggestions: [] },
      { id: 'contribuicao', name: 'Contribuição', score: 10, maxScore: 15, percentage: 67, ministrySuggestions: [] },
      { id: 'evangelismo', name: 'Evangelismo', score: 10, maxScore: 15, percentage: 67, ministrySuggestions: [] },
    ],
    recommendedMinistries: ['Ensino', 'Diaconia', 'Missões'],
  };
  await giftsService.saveResult(daniloGifts);

  // 1. Danilo em sua Visão de Membro consulta seus próprios dons pelo seu ID
  const memberOwnGifts = await giftsService.getLastResult(leaderUserId, churchId);
  assert.ok(memberOwnGifts, 'Danilo deve visualizar seus dons na visão de membro');
  assert.equal(memberOwnGifts?.topGifts[0].name, 'Sabedoria');
  assert.equal(memberOwnGifts?.topGifts[0].percentage, 87);

  // 2. Líder consulta o Leonardo Casagrande no Perfil 360° Pastoral
  const leonardoGifts = await pastoralService.getPersonGifts(personLeonardoId, churchId, 'owner', leaderUserId);
  assert.equal(leonardoGifts, null, 'Leonardo NÃO realizou o teste; deve retornar rigorosamente null');

  // 3. Renderização do Perfil 360° para Leonardo exibe empty state
  const mockPerson: PersonUnderCare = {
    id: personLeonardoId,
    churchId,
    fullName: 'Leonardo Casagrande',
    role: 'member',
    journeyStarted: true,
    journeyProgress: 50,
    pendingActionsCount: 0,
    hasOverdueAction: false,
  };

  const screenLeonardo = PersonDetailScreen({
    person: mockPerson,
    journey: null,
    actions: [],
    gifts: leonardoGifts, // null!
    onStartJourney: async () => {},
    onCompleteMilestone: async () => {},
    onCreateAction: () => {},
    onSelectAction: () => {},
    onBack: () => {},
  }) as any;

  const emptyGiftsBox = findByTestId(screenLeonardo, 'empty_gifts_box');
  assert.ok(emptyGiftsBox, 'Deve exibir o container de teste de dons não realizado para o Leonardo');
  assert.equal(findByTestId(screenLeonardo, 'card_person_gifts') !== null, true);
  assert.equal(findByTestId(screenLeonardo, 'leader_top_gift_sabedoria'), null, 'NÃO pode vazar os dons do Danilo para o Leonardo');
});

test('Fase 75.4: 12. giftsService.saveResult para usuário sem person_id grava localmente com status pending_link e user_profiles.preferences', async () => {
  let updatedUserProfilePrefs: any = null;

  const mockClient: any = {
    from: (table: string) => {
      if (table === 'user_profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { preferences: { existing: 'foo' } },
                error: null,
              }),
            }),
          }),
          update: (payload: any) => ({
            eq: async (col: string, val: any) => {
              updatedUserProfilePrefs = payload;
              return { error: null };
            },
          }),
        };
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
      };
    },
  };

  setMobileSupabaseClient(mockClient);
  try {
    const rawResult: SpiritualGiftsTestResult = {
      id: 'res_danilo_unlinked',
      personId: 'usr_danilo_auth_id',
      churchId: 'ch_teste_church',
      completedAt: '2026-10-21T12:00:00.000Z',
      scores: [
        { id: 'sabedoria', name: 'Sabedoria', score: 13, maxScore: 15, percentage: 87, ministrySuggestions: [] },
      ],
      topGifts: [
        { id: 'sabedoria', name: 'Sabedoria', score: 13, maxScore: 15, percentage: 87, ministrySuggestions: [] },
      ],
      recommendedMinistries: ['Ensino'],
    };

    const syncRes = await giftsService.saveResult(rawResult, {
      userProfileId: 'usr_danilo_auth_id',
      isPersonLinked: false,
    });

    assert.equal(syncRes.savedLocally, true, 'Deve salvar localmente');
    assert.equal(syncRes.synchronized, false, 'Não deve marcar sincronizado com o relational sem person_id');
    assert.equal(syncRes.status, 'pending_link');
    assert.match(syncRes.message, /Aguardando vínculo pastoral/);

    // Valida atualização de preferências no user_profiles
    assert.ok(updatedUserProfilePrefs, 'Deve atualizar preferências no user_profiles');
    assert.equal(updatedUserProfilePrefs.preferences.spiritual_gifts.topGifts[0].name, 'Sabedoria');
    assert.equal(updatedUserProfilePrefs.preferences.existing, 'foo', 'Deve preservar preferências preexistentes');
  } finally {
    resetMobileSupabaseClient();
  }
});

test('Fase 75.4: 13. giftsService.saveResult com person_id vinculado busca/cria participante e grava em public.results', async () => {
  let insertedParticipant: any = null;
  let insertedResult: any = null;

  const mockClient: any = {
    from: (table: string) => {
      if (table === 'user_profiles') {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
          update: () => ({ eq: async () => ({ error: null }) }),
        };
      }
      if (table === 'participants') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({ data: null, error: null }), // Nenhum participante preexistente
                  }),
                }),
              }),
            }),
          }),
          insert: (payload: any) => {
            insertedParticipant = payload;
            return {
              select: () => ({
                single: async () => ({
                  data: { id: 'part_generated_456' },
                  error: null,
                }),
              }),
            };
          },
        };
      }
      if (table === 'results') {
        return {
          upsert: async (payload: any) => {
            insertedResult = payload;
            return { error: null };
          },
        };
      }
      return {};
    },
  };

  setMobileSupabaseClient(mockClient);
  try {
    const rawResult: SpiritualGiftsTestResult = {
      id: 'res_linked_user',
      personId: 'person_valid_uuid_789',
      churchId: 'church_teste_uuid_101',
      completedAt: '2026-10-21T12:30:00.000Z',
      scores: [
        { id: 'ensino', name: 'Ensino', score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] },
      ],
      topGifts: [
        { id: 'ensino', name: 'Ensino', score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] },
      ],
      recommendedMinistries: ['Escola Bíblica'],
    };

    const syncRes = await giftsService.saveResult(rawResult, {
      userProfileId: 'usr_valid_auth',
      isPersonLinked: true,
      personName: 'Danilo Membro',
      personEmail: 'danilo@teste.com',
      personPhone: '11941454333',
    });

    assert.equal(syncRes.savedLocally, true);
    assert.equal(syncRes.synchronized, true);
    assert.equal(syncRes.status, 'synced');

    // Valida criação do participante
    assert.ok(insertedParticipant, 'Deve registrar participante');
    assert.equal(insertedParticipant.person_id, 'person_valid_uuid_789');
    assert.equal(insertedParticipant.church_id, 'church_teste_uuid_101');
    assert.equal(insertedParticipant.name, 'Danilo Membro');

    // Valida gravação em public.results
    assert.ok(insertedResult, 'Deve inserir em public.results');
    assert.equal(insertedResult.participant_id, 'part_generated_456');
    assert.equal(insertedResult.person_id, 'person_valid_uuid_789');
    assert.equal(insertedResult.church_id, 'church_teste_uuid_101');
    assert.deepEqual(insertedResult.top_gifts, ['ensino']);
  } finally {
    resetMobileSupabaseClient();
  }
});

test('Fase 75.4: 14. giftsService.syncPendingResult reprocessa e sincroniza pendência com idempotência', async () => {
  let resultsInsertCount = 0;

  const mockClient: any = {
    from: (table: string) => {
      if (table === 'user_profiles') {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
          update: () => ({ eq: async () => ({ error: null }) }),
        };
      }
      if (table === 'participants') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({ data: { id: 'part_existing_id' }, error: null }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'results') {
        return {
          upsert: async () => {
            resultsInsertCount++;
            return { error: null };
          },
        };
      }
      return {};
    },
  };

  setMobileSupabaseClient(mockClient);
  try {
    const personId = 'p_pending_user_99';
    const churchId = 'ch_teste_99';

    // 1. Salva inicialmente como não vinculado
    await giftsService.saveResult({
      id: 'res_pending_99',
      personId,
      churchId,
      completedAt: '2026-10-21T13:00:00.000Z',
      scores: [{ id: 'fe', name: 'Fé', score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] }],
      topGifts: [{ id: 'fe', name: 'Fé', score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] }],
      recommendedMinistries: ['Oração'],
    }, { isPersonLinked: false });

    // 2. Aciona sincronização pendente após vínculo estabelecido
    const retryRes = await giftsService.syncPendingResult(personId, churchId, {
      isPersonLinked: true,
      userProfileId: 'usr_auth_99',
    });

    assert.ok(retryRes);
    assert.equal(retryRes.status, 'synced');
    assert.equal(resultsInsertCount, 1, 'Deve ter inserido em public.results uma vez');

    // 3. Chamada repetida (idempotência): não re-insere
    const secondRetry = await giftsService.syncPendingResult(personId, churchId, {
      isPersonLinked: true,
    });
    assert.ok(secondRetry);
    assert.equal(secondRetry.status, 'synced');
    assert.equal(resultsInsertCount, 1, 'Idempotência: não deve duplicar insert se já sincronizado');
  } finally {
    resetMobileSupabaseClient();
  }
});

test('Fase 75.4: 15. giftsService.getLastResult recupera dons do user_profiles.preferences quando public.results vazio', async () => {
  const authUserId = 'usr_owner_without_relational_person';
  const churchId = 'ch_teste_church';

  const mockClient: any = {
    from: (table: string) => {
      if (table === 'results') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  maybeSingle: async () => ({ data: null, error: null }), // Relacional vazio
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'journey_events') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: null, error: null }),
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'user_profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  preferences: {
                    spiritual_gifts: {
                      churchId,
                      completedAt: '2026-10-21T10:00:00.000Z',
                      topGifts: [
                        { id: 'sabedoria', name: 'Sabedoria', percentage: 87, score: 13, maxScore: 15, ministrySuggestions: [] },
                      ],
                      scores: [
                        { id: 'sabedoria', name: 'Sabedoria', percentage: 87, score: 13, maxScore: 15, ministrySuggestions: [] },
                      ],
                      recommendedMinistries: ['Ensino'],
                    },
                  },
                },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    },
  };

  setMobileSupabaseClient(mockClient);
  try {
    const res = await giftsService.getLastResult(authUserId, churchId, { userProfileId: authUserId });
    assert.ok(res, 'Deve restaurar resultado a partir de user_profiles.preferences');
    assert.equal(res?.topGifts[0].name, 'Sabedoria');
    assert.equal(res?.topGifts[0].percentage, 87);
    assert.equal(res?.syncStatus, 'pending_link');
  } finally {
    resetMobileSupabaseClient();
  }
});

test('Fase 75.4: 16. GiftsResultScreen renderiza banners de status (synced, pending_link, sync_failed) e aciona onRetrySync', async () => {
  const baseResult: SpiritualGiftsTestResult = {
    id: 'res_test',
    personId: 'p_test',
    churchId: 'ch_test',
    completedAt: '2026-10-21T14:00:00.000Z',
    scores: [{ id: 'misericordia', name: 'Misericórdia', score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] }],
    topGifts: [{ id: 'misericordia', name: 'Misericórdia', score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] }],
    recommendedMinistries: ['Acolhimento'],
  };

  // 1. synced banner
  const treeSynced = GiftsResultScreen({
    result: { ...baseResult, syncStatus: 'synced' },
    onRetake: () => {},
    onGoHome: () => {},
  }) as any;
  assert.ok(findByTestId(treeSynced, 'banner_sync_success'));
  assert.equal(findByTestId(treeSynced, 'banner_sync_pending'), null);
  assert.equal(findByTestId(treeSynced, 'banner_sync_failed'), null);

  // 2. pending_link banner
  const treePending = GiftsResultScreen({
    result: { ...baseResult, syncStatus: 'pending_link' },
    onRetake: () => {},
    onGoHome: () => {},
  }) as any;
  assert.ok(findByTestId(treePending, 'banner_sync_pending'));
  assert.equal(findByTestId(treePending, 'banner_sync_success'), null);
  assert.equal(findByTestId(treePending, 'banner_sync_failed'), null);

  // 3. sync_failed banner com retry button
  let retryCalled = false;
  const treeFailed = GiftsResultScreen({
    result: { ...baseResult, syncStatus: 'sync_failed' },
    onRetake: () => {},
    onGoHome: () => {},
    onRetrySync: async () => {
      retryCalled = true;
    },
  }) as any;
  assert.ok(findByTestId(treeFailed, 'banner_sync_failed'));
  const retryBtn = findByTestId(treeFailed, 'btn_retry_sync');
  assert.ok(retryBtn, 'Deve exibir o botão de tentar novamente');

  // Aciona onPress do botão
  await retryBtn.props.onPress();
  assert.equal(retryCalled, true, 'Deve invocar o callback onRetrySync');
});

test('Fase 75.6B: 17. authService.linkChurchPerson invoca RPC com sessão autenticada sem forjar auth_user_id', async () => {
  let rpcNameCalled = '';
  let rpcParamsCalled: any = null;

  const mockClient: any = {
    rpc: async (fnName: string, params: any) => {
      rpcNameCalled = fnName;
      rpcParamsCalled = params;
      return {
        data: [
          {
            membership_id: 'mem_123',
            church_id: params.target_church_id,
            auth_user_id: 'usr_autenticado_pelo_jwt',
            person_id: 'p_novo_vinculo_456',
            person_name: 'Danilo Albino',
            status: 'linked',
          },
        ],
        error: null,
      };
    },
  };

  setMobileSupabaseClient(mockClient);
  try {
    const res = await authService.linkChurchPerson('ch_teste_church');

    assert.equal(rpcNameCalled, 'link_church_membership_person', 'Deve invocar a RPC correta');
    assert.equal(rpcParamsCalled.target_church_id, 'ch_teste_church');
    assert.equal(rpcParamsCalled.target_person_id, null);
    assert.equal(
      rpcParamsCalled.auth_user_id,
      undefined,
      'Cliente JAMAIS deve passar auth_user_id; a identidade é derivada do JWT pelo Postgres'
    );
    assert.equal(res.personId, 'p_novo_vinculo_456');
    assert.equal(res.status, 'linked');
  } finally {
    resetMobileSupabaseClient();
  }
});
