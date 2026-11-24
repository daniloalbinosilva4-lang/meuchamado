import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { Header } from '../src/components/Header.js';
import { CommunityScreen } from '../src/screens/member/CommunityScreen.js';
import { JourneyScreen } from '../src/screens/member/JourneyScreen.js';
import { MemberHomeScreen } from '../src/screens/member/MemberHomeScreen.js';
import { MemberProfileScreen } from '../src/screens/member/MemberProfileScreen.js';
import { authService } from '../src/services/authService.js';
import { communityService } from '../src/services/communityService.js';
import { journeyService } from '../src/services/journeyService.js';
import { pastoralService } from '../src/services/pastoralService.js';
import { pushNotificationService } from '../src/services/pushNotificationService.js';
import { resetMobileSupabaseClient, setMobileSupabaseClient } from '../src/services/supabase.js';

function collectByTestId(node: any, results: Record<string, any> = {}): Record<string, any> {
  if (!node) return results;
  if (Array.isArray(node)) {
    for (const item of node) collectByTestId(item, results);
    return results;
  }
  if (typeof node !== 'object') return results;
  if (node.props?.testID) {
    results[node.props.testID] = node;
  }
  const children = node.props?.children;
  if (children) {
    collectByTestId(children, results);
  }
  return results;
}

function collectText(node: any): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!node || typeof node !== 'object') return '';
  const children = node.props?.children;
  if (Array.isArray(children)) return children.map(collectText).join(' ');
  return collectText(children);
}

test('Bloco 1: app.json, eas.json e .env.example seguem padrões dual-platform e Staging sem apontar para Produção', async () => {
  const root = process.cwd();
  const appJson = JSON.parse(await fs.readFile(path.resolve(root, 'apps/mobile/app.json'), 'utf-8'));
  const easJson = JSON.parse(await fs.readFile(path.resolve(root, 'apps/mobile/eas.json'), 'utf-8'));
  const envExample = await fs.readFile(path.resolve(root, 'apps/mobile/.env.example'), 'utf-8');

  assert.equal(appJson.expo.name, 'Meu Chamado');
  assert.equal(appJson.expo.slug, 'meu-chamado');
  assert.equal(appJson.expo.scheme, 'meuchamado');
  assert.equal(appJson.expo.android.package, 'org.meuchamado.app');
  assert.equal(appJson.expo.ios.bundleIdentifier, 'org.meuchamado.app');
  assert.equal(appJson.expo.ios.supportsTablet, true);
  assert.ok(appJson.expo.ios.infoPlist?.NSCameraUsageDescription, 'NSCameraUsageDescription em PT-BR obrigatório');
  assert.ok(appJson.expo.ios.infoPlist?.NSUserNotificationsUsageDescription, 'NSUserNotificationsUsageDescription obrigatório');

  const perms: string[] = appJson.expo.android.permissions || [];
  assert.ok(perms.includes('POST_NOTIFICATIONS'), 'Android deve declarar POST_NOTIFICATIONS');
  assert.ok(perms.includes('CAMERA'), 'Android deve declarar CAMERA');
  assert.equal(perms.includes('READ_EXTERNAL_STORAGE'), false, 'Não deve manter READ_EXTERNAL_STORAGE');
  assert.equal(perms.includes('WRITE_EXTERNAL_STORAGE'), false, 'Não deve manter WRITE_EXTERNAL_STORAGE');

  assert.equal(easJson.build.preview.android.buildType, 'apk');
  assert.equal(easJson.build.preview.ios.simulator, false);
  assert.equal(easJson.build.production.android.buildType, 'app-bundle');
  assert.equal(easJson.build.production.autoIncrement, true);
  assert.equal(easJson.build.preview.env.EXPO_PUBLIC_SUPABASE_URL, 'https://shdtswqrwrqyzrcvwcgu.supabase.co');
  assert.ok(!JSON.stringify(easJson).includes('tzhtvtgzxlfdmeupcgpg'), 'Nunca apontar eas.json para Produção');

  assert.match(envExample, /EXPO_PUBLIC_SUPABASE_URL=/);
  assert.match(envExample, /EXPO_PUBLIC_SUPABASE_ANON_KEY=/);
});

test('Bloco 2: fetchUserChurches filtra apenas vínculos accepted_at != null e Header/Profile exibem seletor multi-igreja', async () => {
  const mockClient: any = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            not: async () => ({
              data: [
                {
                  id: 'cm-accepted',
                  church_id: 'church-1',
                  person_id: 'p-1',
                  role: 'pastor',
                  status: 'active',
                  accepted_at: '2026-10-01T10:00:00Z',
                  churches: { name: 'Paz Church Mogi', short_name: 'paz-mogi' },
                },
                {
                  id: 'cm-pending-accept',
                  church_id: 'church-2',
                  person_id: 'p-2',
                  role: 'member',
                  status: 'active',
                  accepted_at: null,
                  churches: { name: 'Igreja Não Aceita', short_name: 'pendente' },
                },
              ],
              error: null,
            }),
          }),
        }),
      }),
    }),
  };

  setMobileSupabaseClient(mockClient);
  try {
    const churches = await authService.fetchUserChurches('usr-multi');
    assert.equal(churches.length, 1);
    assert.equal(churches[0].churchId, 'church-1');
  } finally {
    resetMobileSupabaseClient();
  }

  const twoChurches = [
    {
      id: 'cm-1',
      userId: 'u1',
      churchId: 'c1',
      personId: 'p1',
      role: 'pastor' as const,
      status: 'active' as const,
      churchName: 'Paz Church Mogi',
      churchSlug: 'paz',
      joinedAt: '2026-01-01',
    },
    {
      id: 'cm-2',
      userId: 'u1',
      churchId: 'c2',
      personId: 'p2',
      role: 'member' as const,
      status: 'active' as const,
      churchName: 'Kadosh Mogi',
      churchSlug: 'kadosh',
      joinedAt: '2026-02-01',
    },
  ];

  const headerTree = Header({
    title: 'Olá!',
    subtitle: 'Paz Church Mogi',
    churches: twoChurches,
    activeChurchId: 'c1',
    onSwitchChurch: async () => {},
  });
  const headerIds = collectByTestId(headerTree);
  assert.ok(headerIds.btn_header_church_selector, 'Header deve exibir gatilho de troca quando há >1 igreja');

  let switchedTo: string | null = null;
  const profileTree = MemberProfileScreen({
    user: {
      id: 'u1',
      fullName: 'Danilo',
      email: 'danilo@meuchamado.org',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    activeChurch: { id: 'c1', name: 'Paz Church Mogi', slug: 'paz', personId: 'p1', role: 'pastor' },
    churches: twoChurches,
    currentView: 'member',
    onSwitchChurch: async (id) => {
      switchedTo = id;
    },
    onLogout: async () => {},
  });
  const profileIds = collectByTestId(profileTree);
  assert.ok(profileIds.church_selector_list, 'Profile deve listar seletor multi-igreja');
  assert.ok(profileIds.btn_switch_church_c2, 'Botão da segunda igreja deve existir');
  await profileIds.btn_switch_church_c2.props.onPress();
  assert.equal(switchedTo, 'c2');
});

test('Bloco 3: Sigilo pastoral (visibility = pastoral) bloqueado para membros e líderes comuns em ações e timeline', async () => {
  const sampleRows = [
    {
      id: 'ns-public',
      church_id: 'c1',
      person_id: 'p1',
      title: 'Integrar ao Life Central',
      description: 'Participar do encontro de quarta',
      priority: 'medium',
      status: 'pending',
      visibility: 'person',
      created_at: '2026-11-20T10:00:00Z',
      people: { full_name: 'Maria Silva' },
    },
    {
      id: 'ns-secret',
      church_id: 'c1',
      person_id: 'p1',
      title: 'Acompanhamento pastoral confidencial',
      description: 'Assunto sigiloso do gabinete',
      priority: 'urgent',
      status: 'pending',
      visibility: 'pastoral',
      created_at: '2026-11-20T11:00:00Z',
      people: { full_name: 'Maria Silva' },
    },
  ];

  const makeChain = (rows: any[]) => {
    const chain: any = {
      eq: () => chain,
      in: () => chain,
      order: () => chain,
      then: (resolve: any) => resolve({ data: rows, error: null }),
    };
    return chain;
  };

  const timelineRows = [
    {
      id: 'je-1',
      church_id: 'c1',
      person_id: 'p1',
      title: 'Batismo nas águas',
      visibility: 'person',
      occurred_at: '2026-11-10T10:00:00Z',
    },
    {
      id: 'je-pastoral',
      church_id: 'c1',
      person_id: 'p1',
      title: 'Nota confidencial de gabinete',
      visibility: 'pastoral',
      occurred_at: '2026-11-15T10:00:00Z',
    },
  ];

  const mockClient: any = {
    from: (table: string) => ({
      select: () => makeChain(table === 'journey_events' ? timelineRows : sampleRows),
    }),
  };

  setMobileSupabaseClient(mockClient);
  try {
    const memberSteps = await pastoralService.getMyNextSteps('p1', 'c1', 'member', mockClient);
    assert.equal(memberSteps.length, 1);
    assert.equal(memberSteps[0].id, 'ns-public');

    const leaderActions = await pastoralService.getPendingActions('c1', 'leader', 'leader-1');
    assert.equal(leaderActions.length, 1);
    assert.equal(leaderActions[0].id, 'ns-public');

    const pastorActions = await pastoralService.getPendingActions('c1', 'pastor', 'pastor-1');
    assert.equal(pastorActions.length, 2);

    const memberTimeline = await journeyService.getTimeline('p1', 'c1', 'member', mockClient);
    assert.equal(memberTimeline.length, 1);
    assert.equal(memberTimeline[0].id, 'je-1');

    const ownerTimeline = await journeyService.getTimeline('p1', 'c1', 'owner', mockClient);
    assert.equal(ownerTimeline.length, 2);
  } finally {
    resetMobileSupabaseClient();
  }
});

test('Bloco 3: CommunityService + CommunityScreen suportam encontros de Life (RPC), substituição de escala, cursos e QR de eventos', async () => {
  let rpcPayload: any = null;
  let scaleUpdateArgs: any = null;

  const mockClient: any = {
    rpc: async (fnName: string, params: any) => {
      if (fnName === 'record_life_meeting_with_attendance') {
        rpcPayload = params;
        return { data: { meeting_id: 'mtg-1' }, error: null };
      }
      return { data: null, error: null };
    },
    from: (table: string) => {
      if (table === 'scale_assignments') {
        return {
          update: (payload: any) => {
            scaleUpdateArgs = { payload, filters: [] as any[] };
            const chain: any = {
              eq: (col: string, val: string) => {
                scaleUpdateArgs.filters.push([col, val]);
                return chain;
              },
              then: (resolve: any) => resolve({ error: null }),
            };
            return chain;
          },
        };
      }
      if (table === 'courses') {
        return {
          select: () => ({
            eq: () => ({
              eq: async () => ({
                data: [{ id: 'course-1', church_id: 'c1', title: 'Liderança Servindo', workload_hours: 6, is_active: true }],
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'course_modules') {
        return {
          select: () => ({
            in: () => ({
              order: async () => ({
                data: [
                  { id: 'mod-1', course_id: 'course-1', title: 'Módulo 1', order_index: 1 },
                  { id: 'mod-2', course_id: 'course-1', title: 'Módulo 2', order_index: 2 },
                ],
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'course_enrollments') {
        return {
          select: () => ({
            eq: () => ({
              in: async () => ({
                data: [{ course_id: 'course-1', status: 'enrolled', progress_percent: 50, completed_module_ids: ['mod-1'] }],
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'events') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({
                  data: [
                    {
                      id: 'ev-1',
                      church_id: 'c1',
                      title: 'Conferência Chamado',
                      event_date: '2026-12-05',
                      requires_registration: true,
                      is_published: true,
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'event_registrations') {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                neq: async () => ({
                  data: [{ id: 'reg-99887766', event_id: 'ev-1', status: 'confirmed', checked_in_at: null }],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      return {};
    },
  };

  await communityService.recordLifeMeetingWithAttendance(
    {
      lifeId: 'life-1',
      meetingDate: '2026-11-22',
      topic: 'Comunhão no Lar',
      visitorsCount: 2,
      attendances: [{ person_id: 'p1', present: true }],
    },
    mockClient
  );
  assert.equal(rpcPayload.p_life_id, 'life-1');
  assert.equal(rpcPayload.p_visitors_count, 2);

  await communityService.respondToScale('assign-1', 'substituted', mockClient, { churchId: 'c1', personId: 'p1' });
  assert.equal(scaleUpdateArgs.payload.confirmation_status, 'substituted');
  assert.deepEqual(scaleUpdateArgs.filters, [['id', 'assign-1'], ['church_id', 'c1'], ['person_id', 'p1']]);

  const courses = await communityService.getCourses('c1', 'p1', mockClient);
  assert.equal(courses[0].progressPercent, 50);
  assert.equal(courses[0].modules?.length, 2);
  assert.equal(courses[0].completedLessons, 1);

  const events = await communityService.getEvents('c1', 'p1', mockClient);
  assert.equal(events[0].isRegistered, true);
  assert.equal(events[0].registrationId, 'reg-99887766');

  const screenTree = CommunityScreen({
    myLife: {
      id: 'life-1',
      churchId: 'c1',
      name: 'Life Esperança',
      leaderId: 'p1',
      leaderName: 'Danilo',
      weekday: 'wednesday',
      meetingTime: '20:00',
      membersCount: 8,
      status: 'active',
    },
    lifeMeetings: [{ id: 'mt-1', lifeId: 'life-1', date: '2026-11-15', topic: 'Fé Viva', attendeesCount: 7, visitorsCount: 1 }],
    lifeMembers: [{ id: 'lm-1', lifeId: 'life-1', personId: 'p1', personName: 'Danilo', role: 'leader', joinedAt: '2026-01-01' }],
    canRecordLifeMeeting: true,
    onRecordLifeMeeting: async () => {},
    myMinistries: [],
    myScales: [],
    events,
    courses,
    onConfirmScale: async () => {},
    onDeclineScale: async () => {},
    onSubstituteScale: async () => {},
    onRegisterEvent: async () => {},
    onEnrollCourse: async () => {},
  });
  const ids = collectByTestId(screenTree);
  assert.ok(ids.btn_open_record_meeting, 'Líder deve ver botão para registrar encontro de Life');
  assert.ok(ids.life_meetings_list, 'Deve listar encontros do Life');

  // Also check JourneyScreen / MemberHomeScreen next step completion & Teste de Dons lock
  const homeTree = MemberHomeScreen({
    user: { id: 'u1', fullName: 'Maria', email: 'm@t.com', createdAt: '2026-01-01', updatedAt: '2026-01-01' },
    activeChurch: { id: 'c1', name: 'Paz Church', slug: 'paz', personId: 'p1', role: 'member' },
    journey: null,
    nextStep: {
      id: 'step-1',
      churchId: 'c1',
      personId: 'p1',
      personName: 'Maria',
      category: 'integracao',
      title: 'Conhecer um Life',
      status: 'pending',
      createdAt: '2026-11-20',
    },
    onCompleteNextStep: async () => {},
    onNavigateToJourney: () => {},
    onNavigateToGifts: () => {},
    onNavigateToCommunity: () => {},
    onNavigateToProfile: () => {},
  });
  assert.ok(collectByTestId(homeTree).btn_complete_next_step, 'MemberHome deve permitir concluir próximo passo');

  const journeyTree = JourneyScreen({
    journey: {
      id: 'j1',
      personId: 'p1',
      churchId: 'c1',
      startedAt: '2026-01-01',
      status: 'active',
      progressPercentage: 25,
      milestones: [
        { id: 'm1', code: 'teste_dons', title: 'Teste de Dons', description: 'Oficial', orderIndex: 6, status: 'in_progress' },
      ],
    },
    timeline: [],
    myNextSteps: [
      {
        id: 'ns-open',
        churchId: 'c1',
        personId: 'p1',
        personName: 'Maria',
        category: 'discipulado',
        title: 'Ler Evangelho de João',
        status: 'pending',
        createdAt: '2026-11-20',
      },
    ],
    onNavigateToGifts: () => {},
    onCompleteNextStep: async () => {},
  });
  const jIds = collectByTestId(journeyTree);
  assert.ok(jIds.btn_member_milestone_gifts_test, 'Teste de Dons direciona apenas ao teste oficial');
  assert.ok(jIds['btn_complete_journey_step_ns-open'], 'JourneyScreen permite concluir próximos passos pessoais');
});

test('Bloco 4: PushNotificationService + migration 202611210011 e rollback configurados com RLS e fallback seguro', async () => {
  const root = process.cwd();
  const migrationSql = await fs.readFile(
    path.resolve(root, 'supabase/proposed_migrations/202611210011_mobile_device_push_tokens.sql'),
    'utf-8'
  );
  const rollbackSql = await fs.readFile(
    path.resolve(root, 'supabase/rollback/202611210011_mobile_device_push_tokens_rollback.sql'),
    'utf-8'
  );

  assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS public\.device_push_tokens/);
  assert.match(migrationSql, /auth\.uid\(\) = auth_user_id/);
  assert.match(migrationSql, /UNIQUE \(auth_user_id, expo_push_token\)/);
  assert.match(rollbackSql, /DROP TABLE IF EXISTS public\.device_push_tokens/);

  // Garantir compatibilidade com Metro bundler (somente require com string literal)
  const pushServiceSource = await fs.readFile(
    path.resolve(root, 'apps/mobile/src/services/pushNotificationService.ts'),
    'utf-8'
  );
  const requireCalls = [...pushServiceSource.matchAll(/\brequire\(([^)]+)\)/g)].map((m) => m[1].trim());
  assert.ok(requireCalls.length >= 2, 'Deve carregar módulos Expo via require estático dentro de try/catch');
  for (const arg of requireCalls) {
    assert.match(arg, /^['"][^'"]+['"]$/, `Metro requer string literal em require(${arg})`);
  }

  // 1. Registered successfully on physical device mock
  let upserted: any = null;
  const mockSupabase: any = {
    from: (table: string) => ({
      upsert: async (payload: any, opts: any) => {
        upserted = { table, payload, opts };
        return { error: null };
      },
    }),
  };
  const grantedRes = await pushNotificationService.registerDevicePushToken('usr-1', 'church-1', {
    platformOS: 'android',
    deviceModule: { isDevice: true, modelName: 'Pixel 8' },
    notificationsModule: {
      AndroidImportance: { DEFAULT: 3 },
      setNotificationChannelAsync: async () => {},
      getPermissionsAsync: async () => ({ status: 'undetermined' }),
      requestPermissionsAsync: async () => ({ status: 'granted' }),
      getExpoPushTokenAsync: async () => ({ data: 'ExponentPushToken[abc123]' }),
    },
    client: mockSupabase,
  });
  assert.equal(grantedRes.status, 'registered');
  assert.equal(grantedRes.token, 'ExponentPushToken[abc123]');
  assert.equal(upserted.table, 'device_push_tokens');
  assert.equal(upserted.payload.church_id, 'church-1');

  // 2. Emulator graceful fallback
  const emulatorRes = await pushNotificationService.registerDevicePushToken('usr-1', 'church-1', {
    platformOS: 'ios',
    deviceModule: { isDevice: false },
    notificationsModule: { getExpoPushTokenAsync: async () => ({ data: 'ignored' }) },
    client: mockSupabase,
  });
  assert.equal(emulatorRes.status, 'emulator_unsupported');

  // 3. Permission denied fallback
  const deniedRes = await pushNotificationService.registerDevicePushToken('usr-1', 'church-1', {
    platformOS: 'ios',
    deviceModule: { isDevice: true },
    notificationsModule: {
      getPermissionsAsync: async () => ({ status: 'denied' }),
      requestPermissionsAsync: async () => ({ status: 'denied' }),
      getExpoPushTokenAsync: async () => ({ data: 'ignored' }),
    },
    client: mockSupabase,
  });
  assert.equal(deniedRes.status, 'permission_denied');
});

test('Bloco 5: MemberProfileScreen exibe conformidade LGPD (Privacidade, Termos e Exclusão de Conta) e MOBILE_RELEASE_RUNBOOK existe', async () => {
  const runbook = await fs.readFile(path.resolve(process.cwd(), 'apps/mobile/MOBILE_RELEASE_RUNBOOK.md'), 'utf-8');
  assert.match(runbook, /eas build --platform android --profile preview/);
  assert.match(runbook, /eas build --platform android --profile production/);

  const profileTree = MemberProfileScreen({
    user: {
      id: 'u1',
      fullName: 'Danilo',
      email: 'danilo@meuchamado.org',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    activeChurch: { id: 'c1', name: 'Paz Church', slug: 'paz', personId: 'p1', role: 'owner' },
    churches: [],
    currentView: 'member',
    onLogout: async () => {},
  });
  const ids = collectByTestId(profileTree);
  assert.ok(ids.card_compliance_legal);
  assert.ok(ids.btn_open_privacy_policy);
  assert.ok(ids.btn_open_terms);
  assert.ok(ids.btn_request_account_deletion);
  assert.match(collectText(profileTree), /LGPD/);
});

test('Correções Paz Church & Redesign Web-Aligned: getVisitors sem coluna notes, getPendingActions sem embed ambíguo, getLifeMembers sem church_id, UI limpa e seed owner person_id', async () => {
  const { COLORS } = await import('../src/theme/tokens.js');
  const { VisitorsScreen } = await import('../src/screens/leader/VisitorsScreen.js');
  const { PeopleUnderCareScreen } = await import('../src/screens/leader/PeopleUnderCareScreen.js');

  assert.equal(COLORS.backgroundLight, '#F8FAFC');
  assert.equal(COLORS.surfaceCard, '#FFFFFF');
  assert.equal(COLORS.borderLight, '#E2E8F0');

  let peopleSelectStr = '';
  let nextStepsSelectStr = '';
  let lifeMembersHasChurchIdFilter = false;
  let welcomeRpcCalled: any = null;

  const mockClient: any = {
    rpc: async (fn: string, params: any) => {
      if (fn === 'register_welcome_contact_attempt') {
        welcomeRpcCalled = params;
        return { data: { status: 'recorded' }, error: null };
      }
      return { data: null, error: null };
    },
    from: (table: string) => {
      if (table === 'people') {
        return {
          select: (cols: string) => {
            if (cols.includes('origin')) peopleSelectStr = cols;
            const chain: any = {
              eq: () => chain,
              in: () => chain,
              order: () => chain,
              then: (resolve: any) =>
                resolve({
                  data: [
                    {
                      id: 'vis-1',
                      church_id: 'ch-paz',
                      full_name: 'Fernanda Visitante',
                      phone: '(11) 98112-0001',
                      email: 'fernanda@teste.com',
                      origin: 'visitor',
                      metadata: { visit_origin: 'sunday_service' },
                      created_at: '2026-11-22T10:00:00Z',
                    },
                  ],
                  error: null,
                }),
            };
            return chain;
          },
        };
      }
      if (table === 'person_contact_consents') {
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          then: (resolve: any) =>
            resolve({
              data: [{ person_id: 'vis-1', status: 'granted', origin_details: 'Culto Domingo Noite', notes: 'Prefere WhatsApp' }],
              error: null,
            }),
        };
        return chain;
      }
      if (table === 'welcome_contact_attempts') {
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          order: () => chain,
          then: (resolve: any) => resolve({ data: [], error: null }),
        };
        return chain;
      }
      if (table === 'next_steps') {
        return {
          select: (cols: string) => {
            nextStepsSelectStr = cols;
            const chain: any = {
              eq: () => chain,
              in: () => chain,
              then: (resolve: any) =>
                resolve({
                  data: [
                    {
                      id: 'ns-1',
                      church_id: 'ch-paz',
                      person_id: 'vis-1',
                      title: 'Primeiro Contato',
                      priority: 'high',
                      status: 'pending',
                      visibility: 'leaders',
                      created_at: '2026-11-22T10:00:00Z',
                    },
                  ],
                  error: null,
                }),
            };
            return chain;
          },
        };
      }
      if (table === 'lifes') {
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({ data: { id: 'life-1' }, error: null }),
        };
        return chain;
      }
      if (table === 'life_members') {
        const chain: any = {
          select: () => chain,
          eq: (col: string) => {
            if (col === 'church_id') lifeMembersHasChurchIdFilter = true;
            return chain;
          },
          then: (resolve: any) =>
            resolve({
              data: [{ id: 'lm-1', life_id: 'life-1', person_id: 'p-own', role: 'co_leader', joined_at: '2026-10-01', people: { full_name: 'Danilo Albino' } }],
              error: null,
            }),
        };
        return chain;
      }
      return {};
    },
  };

  setMobileSupabaseClient(mockClient);
  try {
    const visitors = await pastoralService.getVisitors('ch-paz', 'owner');
    assert.ok(!peopleSelectStr.includes('notes'), 'getVisitors não deve selecionar coluna inexistente people.notes');
    assert.equal(visitors.length, 1);
    assert.equal(visitors[0].howDidYouHear, 'Culto Domingo Noite');
    assert.equal(visitors[0].wantsContact, true);

    const actions = await pastoralService.getPendingActions('ch-paz', 'owner');
    assert.ok(!nextStepsSelectStr.includes('people('), 'getPendingActions não deve usar embed ambíguo people(...)');
    assert.equal(actions.length, 1);
    assert.equal(actions[0].personName, 'Fernanda Visitante');

    await pastoralService.registerWelcomeContactAttempt('ch-paz', 'vis-1', 'owner', {
      channel: 'whatsapp',
      outcome: 'contacted',
      notes: 'Boas-vindas enviadas',
    });
    assert.equal(welcomeRpcCalled.p_church_id, 'ch-paz');
    assert.equal(welcomeRpcCalled.p_person_id, 'vis-1');

    const members = await communityService.getLifeMembers('life-1', 'ch-paz', mockClient);
    assert.equal(lifeMembersHasChurchIdFilter, false, 'life_members não possui church_id no schema');
    assert.equal(members.length, 1);
  } finally {
    resetMobileSupabaseClient();
  }

  // UI: CommunityScreen tab bar sem maxHeight, VisitorsScreen contato rápido, PeopleUnderCareScreen filtros & + Passo
  const commTree = CommunityScreen({
    myLife: null,
    myMinistries: [],
    myScales: [],
    events: [],
    courses: [],
    onConfirmScale: async () => {},
    onDeclineScale: async () => {},
    onRegisterEvent: async () => {},
    onEnrollCourse: async () => {},
  });
  assert.ok(collectByTestId(commTree).community_tabs_bar, 'CommunityScreen deve exibir barra de abas pill sem cortes');

  const visTree = VisitorsScreen({
    visitors: [
      {
        id: 'vis-1',
        churchId: 'ch-paz',
        fullName: 'Fernanda Gomes',
        visitDate: '2026-11-22',
        wantsContact: true,
        status: 'visited',
        createdAt: '2026-11-22',
      },
    ],
    onConvertVisitor: async () => {},
    onRegisterContact: async () => {},
  });
  const visIds = collectByTestId(visTree);
  assert.ok(visIds.visitors_filter_bar);
  assert.ok(visIds['btn_contact_visitor_vis-1']);

  const peopleTree = PeopleUnderCareScreen({
    people: [
      {
        id: 'p-1',
        churchId: 'ch-paz',
        fullName: 'Lucas Costa',
        role: 'leader',
        journeyStarted: true,
        journeyProgress: 50,
        pendingActionsCount: 1,
        hasOverdueAction: true,
      },
    ],
    onSelectPerson: () => {},
    onCreateActionForPerson: () => {},
  });
  const peopleIds = collectByTestId(peopleTree);
  assert.ok(peopleIds.people_filter_bar);
  assert.ok(peopleIds['btn_quick_action_p-1']);

  const seedSql = await fs.readFile(
    path.resolve(process.cwd(), 'supabase/proposed_migrations/202611210010_seed_full_simulation_staging.sql'),
    'utf-8'
  );
  assert.match(seedSql, /v_owner_person_id/);
  assert.match(seedSql, /person_id = COALESCE\(person_id, v_owner_person_id\)/);
  assert.match(seedSql, /life_members \(life_id, person_id, role, joined_at\)/);
});

test('Correções Visuais (Login & Escalas) + Presença com Validação do Líder + Louvores no Life + Ministérios Critérios 360°', async () => {
  const { LoginScreen } = await import('../src/screens/auth/LoginScreen.js');
  const { evaluateMinistryCriteria } = await import('../src/services/communityService.js');

  // 1. Login usa tema claro com texto escuro legível (nunca branco sobre branco)
  const loginTree = LoginScreen({ onLogin: async () => {} });
  const loginIds = collectByTestId(loginTree);
  assert.equal(loginIds.login_brand_logo.props.theme, 'light');
  const brandLogoSource = await fs.readFile(
    path.resolve(process.cwd(), 'apps/mobile/src/components/BrandLogo.tsx'),
    'utf-8'
  );
  assert.match(brandLogoSource, /isDark \? COLORS\.surfaceCard : COLORS\.textPrimary/);
  const { COLORS: themeColors } = await import('../src/theme/tokens.js');
  assert.equal(themeColors.textPrimary, '#0F172A');

  // 2. Migration 202611210012 e rollback válidos
  const root = process.cwd();
  const migSql = await fs.readFile(
    path.resolve(root, 'supabase/proposed_migrations/202611210012_life_attendance_worship_and_ministry_criteria.sql'),
    'utf-8'
  );
  const rbSql = await fs.readFile(
    path.resolve(root, 'supabase/rollback/202611210012_life_attendance_worship_and_ministry_criteria_rollback.sql'),
    'utf-8'
  );
  assert.match(migSql, /attendance_status/);
  assert.match(migSql, /mark_life_meeting_attendance/);
  assert.match(migSql, /validate_life_meeting_attendances/);
  assert.match(migSql, /CREATE TABLE IF NOT EXISTS public\.life_worship_songs/);
  assert.match(migSql, /life-worship-assets/);
  assert.match(migSql, /ADD COLUMN IF NOT EXISTS journey_criteria JSONB/);
  assert.match(rbSql, /DROP TABLE IF EXISTS public\.life_worship_songs/);

  // 3. Presença membro (pending_validation) vs validação líder (validated) + Louvor upload/sugestão
  const rpcCalls: any[] = [];
  let uploadedPath: string | null = null;
  let insertedSong: any = null;
  const mockSupabase: any = {
    rpc: async (fn: string, params: any) => {
      rpcCalls.push({ fn, params });
      return { data: { ok: true }, error: null };
    },
    storage: {
      from: () => ({
        upload: async (filePath: string) => {
          uploadedPath = filePath;
          return { error: null };
        },
      }),
    },
    from: (table: string) => {
      if (table === 'life_worship_songs') {
        return {
          insert: (payload: any) => ({
            select: () => ({
              single: async () => {
                insertedSong = payload;
                return { data: { id: 'song-1', created_at: '2026-11-22', ...payload }, error: null };
              },
            }),
          }),
        };
      }
      return {};
    },
  };

  await communityService.markSelfLifeAttendance('mtg-1', 'c1', 'p1', true, 'Chego às 20h', mockSupabase);
  assert.equal(rpcCalls[0].fn, 'mark_life_meeting_attendance');
  assert.equal(rpcCalls[0].params.p_present, true);

  await communityService.validateLifeAttendances('mtg-1', 'c1', ['p1'], 'validated', mockSupabase);
  assert.equal(rpcCalls[1].fn, 'validate_life_meeting_attendances');
  assert.deepEqual(rpcCalls[1].params.p_person_ids, ['p1']);

  const song = await communityService.suggestLifeWorshipSong(
    {
      churchId: 'c1',
      lifeId: 'life-1',
      title: 'Bondade de Deus',
      artist: 'Isaías Saad',
      musicalKey: 'G',
      attachmentUri: 'file:///tmp/cifra.jpg',
      attachmentName: 'cifra.jpg',
      attachmentMimeType: 'image/jpeg',
    },
    mockSupabase
  );
  assert.match(String(uploadedPath), /^c1\/life-1\//);
  assert.equal(insertedSong.musical_key, 'G');
  assert.equal(song.title, 'Bondade de Deus');

  // 4. Critérios Jornada 360° em Ministérios (respeitando bloqueio Teste de Dons)
  const sampleJourney: any = {
    id: 'j1',
    personId: 'p1',
    churchId: 'c1',
    startedAt: '2026-01-01',
    status: 'active',
    progressPercentage: 40,
    milestones: [
      { id: 'm1', code: 'integracao', title: 'Integração', description: '', orderIndex: 2, status: 'completed' },
      { id: 'm2', code: 'batismo', title: 'Batismo', description: '', orderIndex: 4, status: 'not_started' },
    ],
  };

  const pendingEligibility = evaluateMinistryCriteria(
    { requireGiftsTest: true, requiredMilestoneKeys: ['integration', 'baptism'], minProgressPercent: 30 },
    sampleJourney,
    false
  );
  assert.equal(pendingEligibility.eligible, false);
  assert.ok(pendingEligibility.missingLabels.some((l) => l.includes('Teste de Dons')));
  assert.ok(pendingEligibility.missingLabels.some((l) => l.includes('Batismo')));
  assert.ok(pendingEligibility.completedLabels.some((l) => l.includes('Integração')));

  const aptoEligibility = evaluateMinistryCriteria(
    { requireGiftsTest: true, requiredMilestoneKeys: ['integration'], minProgressPercent: 30 },
    sampleJourney,
    true
  );
  assert.equal(aptoEligibility.eligible, true);
  assert.equal(aptoEligibility.missingLabels.length, 0);

  // 5. CommunityScreen renderiza escalas flexíveis, validação de presença do líder, card de louvores e critérios em ministérios
  const screenTree = CommunityScreen({
    myLife: {
      id: 'life-1',
      churchId: 'c1',
      name: 'Life Esperança',
      leaderId: 'p-leader',
      leaderName: 'Danilo',
      weekday: 'wednesday',
      meetingTime: '20:00',
      membersCount: 8,
      status: 'active',
    },
    currentPersonId: 'p-member',
    canRecordLifeMeeting: true,
    lifeMeetings: [
      {
        id: 'mtg-1',
        lifeId: 'life-1',
        date: '2026-11-22',
        topic: 'Alegria em Cristo',
        attendeesCount: 5,
        visitorsCount: 1,
        attendances: [
          {
            id: 'att-1',
            meetingId: 'mtg-1',
            personId: 'p-member',
            personName: 'Maria Silva',
            present: true,
            attendanceStatus: 'pending_validation',
          },
        ],
      },
    ],
    lifeWorshipSongs: [
      {
        id: 's1',
        churchId: 'c1',
        lifeId: 'life-1',
        title: 'Bondade de Deus',
        musicalKey: 'G',
        createdAt: '2026-11-22',
      },
    ],
    onMarkSelfLifeAttendance: async () => {},
    onValidateLifeAttendances: async () => {},
    onSuggestWorshipSong: async () => {},
    myMinistries: [],
    churchMinistries: [
      {
        id: 'min-louvor',
        churchId: 'c1',
        name: 'Louvor & Adoração',
        leaderId: '',
        leaderName: 'Liderança',
        membersCount: 0,
        status: 'active',
        eligibility: pendingEligibility,
      },
    ],
    myScales: [
      {
        id: 'sc-1',
        scaleId: 'ms-1',
        ministryId: 'min-louvor',
        ministryName: 'Louvor',
        personId: 'p-member',
        personName: 'Maria',
        role: 'Vocal',
        eventTitle: 'Culto Domingo Noite',
        date: '2099-12-01',
        startTime: '19:00',
        endTime: '21:00',
        status: 'pending',
      },
    ],
    events: [],
    courses: [],
    onConfirmScale: async () => {},
    onDeclineScale: async () => {},
    onSubstituteScale: async () => {},
    onRegisterEvent: async () => {},
    onEnrollCourse: async () => {},
  });
  const ids = collectByTestId(screenTree);
  assert.ok(ids['btn_self_checkin_mtg-1']);
  assert.ok(ids['leader_validation_box_mtg-1']);
  assert.ok(ids['btn_validate_all_mtg-1']);
  assert.ok(ids['btn_validate_attendance_mtg-1_p-member']);
  assert.ok(ids.card_life_worship);
  assert.ok(ids.btn_open_suggest_song);
});
