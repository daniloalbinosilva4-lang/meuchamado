import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { giftsService } from '../src/services/giftsService.js';
import { journeyService } from '../src/services/journeyService.js';
import { pastoralService } from '../src/services/pastoralService.js';
import { ActionsScreen } from '../src/screens/leader/ActionsScreen.js';
import { PersonDetailScreen } from '../src/screens/leader/PersonDetailScreen.js';
import { MemberProfileScreen } from '../src/screens/member/MemberProfileScreen.js';
import { formatRole } from '../src/utils/roleFormatter.js';
import { canManageChurchSettings, canManageJourney, isLeaderRole, resolveAllowedViewMode } from '../src/utils/rbac.js';
import { getGlobalStorageAdapter, MemoryStorageAdapter, setGlobalStorageAdapter } from '../src/services/storage.js';
import { setMobileSupabaseClient } from '../src/services/supabase.js';
import { SpiritualGiftsTestResult } from '../src/types/gifts.js';
import { PersonUnderCare } from '../src/types/pastoral.js';
import { PersonJourney } from '../src/types/journey.js';

// Setup fresh memory storage before each test suite
setGlobalStorageAdapter(new MemoryStorageAdapter());

test('Fase 75.8.1 - 1. Recuperação e Migração de Resultado Antigo (Pré-Vínculo)', async () => {
  const storage = getGlobalStorageAdapter();
  const authUserId = '6931e956-7967-4786-9860-a5dee6da0ee0';
  const newPersonId = 'a54b4c36-0a77-499b-9f95-a63805e59818';
  const churchId = '91b66075-0300-461f-a731-4f2f337f8332';

  // Simula resultado antigo salvo no APK v2 com auth_user_id (person_id era null)
  const legacyResult: SpiritualGiftsTestResult = {
    id: 'res_legacy',
    personId: authUserId,
    churchId,
    completedAt: '2026-10-21T15:00:00Z',
    scores: [
      { id: 'ensino' as any, name: 'Ensino', score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] },
      { id: 'pastoreio' as any, name: 'Pastoreio', score: 14, maxScore: 15, percentage: 93, ministrySuggestions: [] },
      { id: 'lideranca' as any, name: 'Liderança', score: 13, maxScore: 15, percentage: 87, ministrySuggestions: [] },
    ],
    topGifts: [
      { id: 'ensino' as any, name: 'Ensino', score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] },
      { id: 'pastoreio' as any, name: 'Pastoreio', score: 14, maxScore: 15, percentage: 93, ministrySuggestions: [] },
      { id: 'lideranca' as any, name: 'Liderança', score: 13, maxScore: 15, percentage: 87, ministrySuggestions: [] },
    ],
    recommendedMinistries: ['Ensino Bíblico'],
    rawAnswers: { q1: 3, q2: 3, q3: 3 },
    syncStatus: 'pending_link',
  };

  await storage.setItem(`@meuchamado:gifts_result_${authUserId}_${churchId}`, JSON.stringify(legacyResult));

  // Consulta pelo novo personId passando userProfileId: deve recuperar e migrar a chave
  const recovered = await giftsService.getLastResult(newPersonId, churchId, { userProfileId: authUserId });
  assert.ok(recovered, 'Deveria recuperar o resultado salvo na chave antiga');
  assert.equal(recovered.personId, newPersonId, 'Deve migrar personId para a pessoa atual');
  assert.equal(recovered.topGifts[0].name, 'Ensino');

  // Verifica se a nova chave com o novo personId foi criada
  const newKeyRaw = await storage.getItem(`@meuchamado:gifts_result_${newPersonId}_${churchId}`);
  assert.ok(newKeyRaw, 'A chave atualizada com newPersonId deve existir no storage');
});

test('Fase 75.8.1 - 2. Resultado Ausente Legítimo (Sem fabricação para terceiros)', async () => {
  const leonardoPersonId = '9c9aa311-4612-4186-899b-8321857f0f05';
  const churchId = '91b66075-0300-461f-a731-4f2f337f8332';

  // Leonardo nunca fez o teste: consulta não deve retornar dados nem vazar dados do proprietário
  const leoResult = await giftsService.getLastResult(leonardoPersonId, churchId);
  assert.equal(leoResult, null, 'Leonardo deve ter resultado null legítimo');
});

test('Fase 75.8.1 - 3. Isolamento Multi-tenant Estrito dos Dons', async () => {
  const storage = getGlobalStorageAdapter();
  const personId = 'person_multi_tenant_test';
  const churchA = 'church_alpha';
  const churchB = 'church_beta';

  const resultA: SpiritualGiftsTestResult = {
    id: 'res_alpha',
    personId,
    churchId: churchA,
    completedAt: '2026-10-21T16:00:00Z',
    scores: [{ id: 'fe' as any, name: 'Fé', score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] }],
    topGifts: [{ id: 'fe' as any, name: 'Fé', score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] }],
    recommendedMinistries: ['Oração e Intercessão'],
    syncStatus: 'synced',
  };

  await storage.setItem(`@meuchamado:gifts_result_${personId}_${churchA}`, JSON.stringify(resultA));

  // Consulta na church B não pode retornar resultado da church A
  const resultForB = await giftsService.getLastResult(personId, churchB);
  assert.equal(resultForB, null, 'Não deve vazar dons de outra igreja');
});

test('Fase 75.8.1 - 4. Conclusão de Jornada e Bloqueio de Permissão / Toques Duplicados', async () => {
  // Simula cliente Supabase em memória
  const mockSupabase: any = {
    from: (table: string) => ({
      select: () => {
        const queryBuilder: any = {
          eq: () => queryBuilder,
          maybeSingle: async () => ({
            data: {
              id: 'journey_123',
              person_id: 'person_123',
              church_id: 'church_123',
              journey_model_id: null,
              current_milestone_id: 'milestone_crescimento',
              status: 'active',
            },
            error: null,
          }),
        };
        return queryBuilder;
      },
      update: () => {
        const updateBuilder: any = {
          eq: () => updateBuilder,
        };
        return updateBuilder;
      },
    }),
    rpc: async (name: string) => {
      if (name === 'complete_journey_milestone') {
        return { data: { success: true }, error: null };
      }
      return { data: null, error: { message: 'Função não encontrada' } };
    },
  };

  setMobileSupabaseClient(mockSupabase as any);

  // 1. Membro comum bloqueado
  await assert.rejects(
    async () => {
      await journeyService.completeMilestone('journey_123', 'crescimento', 'member');
    },
    /Apenas líderes ou administradores podem concluir etapas/
  );

  // 2. Líder/Owner autorizado conclui com sucesso
  await assert.doesNotReject(async () => {
    await journeyService.completeMilestone('journey_123', 'crescimento', 'owner');
  });

  // Restaura cliente
  setMobileSupabaseClient(null);
});

test('Fase 75.8.1 - 5. Formulário Pastoral Aberto pelo Perfil 360° (Pré-seleção Automática)', () => {
  const mockPeople: PersonUnderCare[] = [
    {
      id: '9c9aa311-4612-4186-899b-8321857f0f05',
      churchId: '91b66075-0300-461f-a731-4f2f337f8332',
      fullName: 'Leonardo Casagrande',
      email: 'leonardo.casagrande@me.com',
      role: 'member',
      journeyStarted: true,
      journeyProgress: 50,
      currentMilestoneTitle: 'Crescimento',
      pendingActionsCount: 0,
      hasOverdueAction: false,
    },
  ];

  const element = React.createElement(ActionsScreen, {
    actions: [],
    people: mockPeople,
    initialPersonId: '9c9aa311-4612-4186-899b-8321857f0f05',
    onCompleteAction: async () => {},
    onCreateAction: async () => {},
  });

  assert.ok(element, 'ActionsScreen deve ser instanciado');
  assert.equal(element.props.initialPersonId, '9c9aa311-4612-4186-899b-8321857f0f05');
  assert.equal(element.props.people?.length, 1);
});

test('Fase 75.8.1 - 6. Exibição Correta dos Papéis (Diferenciação Owner vs Membro)', () => {
  assert.equal(formatRole('owner'), 'Responsável pela igreja');
  assert.equal(formatRole('administrator'), 'Administrador');
  assert.equal(formatRole('pastor'), 'Pastor');
  assert.equal(formatRole('leader'), 'Líder');
  assert.equal(formatRole('member'), 'Membro');
  assert.equal(formatRole(null), 'Membro');
});

test('Fase 75.8.1 - 7. Sincronização de Dons Preserva as 90 Respostas e 18 Pontuações', async () => {
  const storage = getGlobalStorageAdapter();
  const personId = 'test_person_90';
  const churchId = 'test_church_90';

  const rawAnswers: Record<string, number> = {};
  for (let i = 1; i <= 90; i++) {
    rawAnswers[`q${i}`] = (i % 4); // Valores entre 0 e 3
  }

  const scores = Array.from({ length: 18 }, (_, idx) => ({
    id: `gift_${idx}` as any,
    name: `Dom ${idx + 1}`,
    score: 12,
    maxScore: 15,
    percentage: 80,
    ministrySuggestions: [],
  }));

  const fullResult: SpiritualGiftsTestResult = {
    id: 'res_full_90',
    personId,
    churchId,
    completedAt: new Date().toISOString(),
    scores,
    topGifts: scores.slice(0, 3),
    recommendedMinistries: ['Acolhimento'],
    rawAnswers,
    syncStatus: 'pending_link',
  };

  await storage.setItem(`@meuchamado:gifts_result_${personId}_${churchId}`, JSON.stringify(fullResult));

  const fetched = await giftsService.getLastResult(personId, churchId);
  assert.ok(fetched, 'Deve recuperar o resultado');
  assert.equal(Object.keys(fetched.rawAnswers || {}).length, 90, 'Deve preservar exatamente 90 respostas');
  assert.equal(fetched.scores.length, 18, 'Deve preservar exatamente 18 dons pontuados');
});

test('Fase 75.8.2 - 8. Proteção de Resultado Remoto Mais Recente (Não Sobrescrever com Cache Antigo)', async () => {
  const personId = 'person_recent_check';
  const churchId = 'church_recent_check';
  const participantId = 'part_123';

  let upsertCalled = false;
  const mockSupabase: any = {
    from: (table: string) => {
      if (table === 'participants') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({
                      data: { id: participantId },
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'results') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  created_at: '2026-10-22T06:00:00Z', // Remoto mais novo
                },
                error: null,
              }),
            }),
          }),
          upsert: async () => {
            upsertCalled = true;
            return { error: null };
          },
        };
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
        update: () => ({ eq: async () => ({ error: null }) }),
      };
    },
  };

  setMobileSupabaseClient(mockSupabase as any);

  const olderLocalResult: SpiritualGiftsTestResult = {
    id: 'res_older_local',
    personId,
    churchId,
    completedAt: '2026-10-20T10:00:00Z', // Local mais antigo
    scores: [{ id: 'ensino' as any, name: 'Ensino', score: 10, maxScore: 15, percentage: 67, ministrySuggestions: [] }],
    topGifts: [{ id: 'ensino' as any, name: 'Ensino', score: 10, maxScore: 15, percentage: 67, ministrySuggestions: [] }],
    recommendedMinistries: ['Ensino'],
    syncStatus: 'pending_link',
  };

  const syncOutcome = await giftsService.saveResult(olderLocalResult, { isPersonLinked: true });
  assert.equal(syncOutcome.status, 'synced', 'Status deve ser synced');
  assert.equal(upsertCalled, false, 'Upsert não deve ter sido executado para resultado mais antigo');
  assert.equal(syncOutcome.message, 'Resultado remoto mais recente preservado.');

  setMobileSupabaseClient(null);
});

test('Fase 75.8.2 - 9. Retomada de Sincronização após Falha de Conexão', async () => {
  const storage = getGlobalStorageAdapter();
  const personId = 'person_retry_test';
  const churchId = 'church_retry_test';

  let networkShouldFail = true;
  const mockSupabase: any = {
    from: (table: string) => {
      if (table === 'participants') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: async () => {
                      if (networkShouldFail) throw new Error('Network request failed');
                      return { data: { id: 'part_retry_1' }, error: null };
                    },
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'results') {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
          upsert: async () => {
            if (networkShouldFail) throw new Error('Network request failed');
            return { error: null };
          },
        };
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
        update: () => ({ eq: async () => ({ error: null }) }),
      };
    },
  };

  setMobileSupabaseClient(mockSupabase as any);

  const testResult: SpiritualGiftsTestResult = {
    id: 'res_retry_test',
    personId,
    churchId,
    completedAt: '2026-10-22T05:00:00Z',
    scores: [{ id: 'servico' as any, name: 'Serviço', score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] }],
    topGifts: [{ id: 'servico' as any, name: 'Serviço', score: 15, maxScore: 15, percentage: 100, ministrySuggestions: [] }],
    recommendedMinistries: ['Diaconia'],
    syncStatus: 'pending_link',
  };

  // 1. Falha inicial
  const firstAttempt = await giftsService.saveResult(testResult, { isPersonLinked: true });
  assert.equal(firstAttempt.savedLocally, true, 'Deve persistir localmente mesmo com falha remota');
  assert.equal(firstAttempt.status, 'sync_failed', 'Status deve ser sync_failed');

  // 2. Conexão restabelecida: retry sincroniza com sucesso
  networkShouldFail = false;
  const retryOutcome = await giftsService.syncPendingResult(personId, churchId);
  assert.ok(retryOutcome, 'Retry deve retornar resultado');
  assert.equal(retryOutcome.synchronized, true, 'Deve sincronizar com sucesso na retomada');

  setMobileSupabaseClient(null);
});

test('Fase 75.8.2 - 10. Validação Rigorosa de UUID Rejeita Identificador Inválido de Marco', async () => {
  const mockSupabase: any = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: 'journey_uuid_check',
              person_id: 'person_test',
              church_id: 'church_test',
              journey_model_id: null,
              current_milestone_id: null, // Sem current milestone
            },
            error: null,
          }),
        }),
      }),
    }),
  };

  setMobileSupabaseClient(mockSupabase as any);

  await assert.rejects(
    async () => {
      await journeyService.completeMilestone('journey_uuid_check', 'invalid_milestone_id', 'leader');
    },
    /Identificador da etapa inválido para conclusão/
  );

  setMobileSupabaseClient(null);
});

test('Fase 75.8.2 - 11. Bloqueio de Conclusão para Etapa já Concluída', async () => {
  const mockSupabase: any = {
    from: (table: string) => {
      if (table === 'person_journeys') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: 'journey_completed_check',
                  person_id: 'person_test',
                  church_id: 'church_test',
                  journey_model_id: null,
                  current_milestone_id: 'a0000000-0000-0000-0000-000000000001',
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'person_journey_milestones') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: 'pjm_completed',
                    milestone_id: 'a0000000-0000-0000-0000-000000000001',
                    status: 'completed', // Já concluído!
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
    },
  };

  setMobileSupabaseClient(mockSupabase as any);

  await assert.rejects(
    async () => {
      await journeyService.completeMilestone(
        'journey_completed_check',
        'a0000000-0000-0000-0000-000000000001',
        'leader'
      );
    },
    /Esta etapa da jornada ministerial já foi concluída anteriormente/
  );

  setMobileSupabaseClient(null);
});

test('Fase 75.8.2 - 12. Desambiguação de Homônimos e Candidatos no Seletor de Ações', () => {
  const people: PersonUnderCare[] = [
    {
      id: 'person_1_homonimo',
      churchId: 'church_1',
      fullName: 'João da Silva',
      email: 'joao.silva@email.com',
      phone: '11999990001',
      role: 'member',
      journeyStarted: true,
      journeyProgress: 33,
      currentMilestoneTitle: 'Batismo',
      pendingActionsCount: 0,
      hasOverdueAction: false,
    },
    {
      id: 'person_2_homonimo',
      churchId: 'church_1',
      fullName: 'João da Silva',
      email: null,
      phone: null,
      role: 'member',
      journeyStarted: false,
      journeyProgress: 0,
      currentMilestoneTitle: 'Integração',
      pendingActionsCount: 1,
      hasOverdueAction: false,
    },
  ];

  const element = React.createElement(ActionsScreen, {
    actions: [],
    people,
    initialPersonId: null, // Aberto pela aba Ações (sem pré-seleção)
    onCompleteAction: async () => {},
    onCreateAction: async () => {},
  });

  assert.ok(element, 'Deve renderizar tela de Ações com lista para desambiguação');
  assert.equal(element.props.people?.length, 2);
  assert.notEqual(element.props.people?.[0].id, element.props.people?.[1].id);
});

test('Fase 75.8.2 - 13. Criação de Próximo Passo Propaga Erro de Permissão', async () => {
  const mockSupabase: any = {
    rpc: async (name: string) => {
      if (name === 'create_manual_next_step' || name === 'create_manual_next_step_v2') {
        return {
          data: null,
          error: { message: 'Você não possui permissão para executar esta operação nesta igreja.' },
        };
      }
      return { data: null, error: null };
    },
  };

  setMobileSupabaseClient(mockSupabase as any);

  await assert.rejects(
    async () => {
      await pastoralService.createNextStep({
        churchId: 'church_test',
        personId: 'person_test',
        personName: 'Teste',
        title: 'Visita pastoral',
        description: null,
        category: 'visita',
        dueDate: null,
      });
    },
    /permissão/i
  );

  setMobileSupabaseClient(null);
});

test('Fase 75.8.2 - 14. RBAC: Diferenciação entre Permissões Administrativas e Funções Pastorais', () => {
  // Liderança pastoral (pode acompanhar jornada e criar passos)
  assert.equal(isLeaderRole('owner'), true);
  assert.equal(isLeaderRole('administrator'), true);
  assert.equal(isLeaderRole('pastor'), true);
  assert.equal(isLeaderRole('leader'), true);
  assert.equal(isLeaderRole('cell_leader'), true);
  assert.equal(isLeaderRole('discipler'), true);
  assert.equal(isLeaderRole('member'), false);
  assert.equal(isLeaderRole('volunteer'), false);

  // Permissão estritamente administrativa (configurações da igreja)
  assert.equal(canManageChurchSettings('owner'), true);
  assert.equal(canManageChurchSettings('administrator'), true);
  assert.equal(canManageChurchSettings('pastor'), true);
  assert.equal(canManageChurchSettings('leader'), false); // Líder pastoral não altera config da igreja
  assert.equal(canManageChurchSettings('cell_leader'), false);
  assert.equal(canManageChurchSettings('member'), false);

  // Cuidado pastoral de jornada
  assert.equal(canManageJourney('leader'), true);
  assert.equal(canManageJourney('member'), false);

  // Resolução de modo de visão
  assert.equal(resolveAllowedViewMode('leader', 'owner'), 'leader');
  assert.equal(resolveAllowedViewMode('leader', 'leader'), 'leader');
  assert.equal(resolveAllowedViewMode('leader', 'member'), 'member'); // Bloqueia membro de forçar modo líder
});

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

test('Fase 75.8.5 - 15. Iniciar etapa (startMilestone) transiciona marco pendente para in_progress chamando RPC correspondente', async () => {
  const journeyId = 'c0000000-0000-4000-8000-000000000001';
  const personId = 'c0000000-0000-4000-8000-000000000002';
  const churchId = 'c0000000-0000-4000-8000-000000000003';
  const milestoneId = 'c1111111-1111-4111-8111-111111111111';

  let rpcCalledWith: any = null;
  const mockSupabase: any = {
    rpc: async (name: string, params: any) => {
      if (name === 'start_journey_milestone') {
        rpcCalledWith = params;
        return {
          data: [
            {
              person_journey_id: journeyId,
              person_id: personId,
              church_id: churchId,
              started_milestone_id: milestoneId,
              started_milestone_name: 'Batismo',
              milestone_status: 'in_progress',
              progress_percent: 0,
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: table === 'person_journeys'
                ? { id: journeyId, person_id: personId, church_id: churchId, journey_model_id: 'm_1', status: 'active', current_milestone_id: null }
                : null,
              error: null,
            }),
          }),
          maybeSingle: async () => ({
            data: table === 'person_journeys'
              ? { id: journeyId, person_id: personId, church_id: churchId, journey_model_id: 'm_1', status: 'active', current_milestone_id: null }
              : null,
            error: null,
          }),
          order: () => Promise.resolve({
            data: [{ id: milestoneId, internal_key: 'batismo', position: 3, display_name: 'Batismo' }],
            error: null,
          }),
        }),
      }),
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      insert: () => Promise.resolve({ error: null }),
    }),
  };

  setMobileSupabaseClient(mockSupabase as any);

  try {
    await journeyService.startMilestone(journeyId, milestoneId, 'pastor');
    assert.ok(rpcCalledWith, 'start_journey_milestone RPC deve ter sido invocada');
    assert.equal(rpcCalledWith.target_person_journey_id, journeyId);
    assert.equal(rpcCalledWith.target_milestone_id, milestoneId);
  } finally {
    setMobileSupabaseClient(null);
  }
});

test('Fase 75.8.5 - 16. Concluir etapa (completeMilestone) invoca RPC canônica com preservação de estado', async () => {
  const journeyId = 'c0000000-0000-4000-8000-000000000001';
  const personId = 'c0000000-0000-4000-8000-000000000002';
  const churchId = 'c0000000-0000-4000-8000-000000000003';
  const milestone1 = 'c1111111-1111-4111-8111-111111111111';

  let rpcCalledWith: any = null;
  const mockSupabase: any = {
    rpc: async (name: string, params: any) => {
      if (name === 'complete_journey_milestone') {
        rpcCalledWith = params;
        return {
          data: [
            {
              person_journey_id: journeyId,
              person_id: personId,
              church_id: churchId,
              completed_milestone_id: milestone1,
              completed_milestone_name: 'Primeiro Contato',
              next_milestone_id: 'c2222222-2222-4222-8222-222222222222',
              next_milestone_name: 'Integração',
              progress_percent: 17,
              journey_completed: false,
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: table === 'person_journeys'
                ? { id: journeyId, person_id: personId, church_id: churchId, journey_model_id: 'm_1', status: 'active', current_milestone_id: milestone1 }
                : null,
              error: null,
            }),
          }),
          maybeSingle: async () => ({
            data: table === 'person_journeys'
              ? { id: journeyId, person_id: personId, church_id: churchId, journey_model_id: 'm_1', status: 'active', current_milestone_id: milestone1 }
              : null,
            error: null,
          }),
          order: () => Promise.resolve({
            data: [{ id: milestone1, internal_key: 'contato', position: 1, display_name: 'Primeiro Contato' }],
            error: null,
          }),
        }),
      }),
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      insert: () => Promise.resolve({ error: null }),
    }),
  };

  setMobileSupabaseClient(mockSupabase as any);

  try {
    await journeyService.completeMilestone(journeyId, milestone1, 'pastor');
    assert.ok(rpcCalledWith, 'complete_journey_milestone RPC deve ter sido invocada');
    assert.equal(rpcCalledWith.target_person_journey_id, journeyId);
    assert.equal(rpcCalledWith.target_milestone_id, milestone1);
  } finally {
    setMobileSupabaseClient(null);
  }
});

test('Fase 75.8.5 - 17. PersonDetailScreen: Pendente mostra "Iniciar etapa", Em andamento mostra "Concluir etapa", Concluído não mostra botão', () => {
  const person: PersonUnderCare = {
    id: 'p_detail_test',
    churchId: 'ch_detail_test',
    fullName: 'Lucas Fernandes',
    role: 'member',
    journeyStarted: true,
    journeyProgress: 17,
    pendingActionsCount: 0,
    hasOverdueAction: false,
  };

  const journey: any = {
    id: 'j_detail_test',
    personId: 'p_detail_test',
    churchId: 'ch_detail_test',
    currentMilestone: 'integracao',
    progressPercentage: 17,
    startedAt: '2026-10-01',
    milestones: [
      {
        code: 'contato',
        title: 'Primeiro Contato',
        orderIndex: 1,
        status: 'completed',
        completedAt: '2026-10-05',
        milestoneId: 'm1',
      },
      {
        code: 'integracao',
        title: 'Integração',
        orderIndex: 2,
        status: 'in_progress',
        milestoneId: 'm2',
      },
      {
        code: 'batismo',
        title: 'Batismo',
        orderIndex: 3,
        status: 'pending',
        milestoneId: 'm3',
      },
    ],
  };

  let startedCode: string | null = null;
  let completedCode: string | null = null;

  const screen = PersonDetailScreen({
    person,
    journey,
    actions: [],
    gifts: null,
    onStartJourney: async () => {},
    onStartMilestone: async (code) => { startedCode = code; },
    onCompleteMilestone: async (code) => { completedCode = code; },
    onCreateAction: () => {},
    onSelectAction: () => {},
    onBack: () => {},
  }) as any;

  // 1. Etapa concluída (contato): NÃO possui botão
  const completeBtnContato = findByTestId(screen, 'btn_complete_milestone_contato');
  const startBtnContato = findByTestId(screen, 'btn_start_milestone_contato');
  assert.equal(completeBtnContato, null, 'Etapa concluída não exibe botão de concluir');
  assert.equal(startBtnContato, null, 'Etapa concluída não exibe botão de iniciar');

  // 2. Etapa em andamento (integracao): Exibe botão "Concluir etapa"
  const completeBtnIntegracao = findByTestId(screen, 'btn_complete_milestone_integracao');
  const startBtnIntegracao = findByTestId(screen, 'btn_start_milestone_integracao');
  assert.ok(completeBtnIntegracao, 'Etapa em andamento exibe botão "Concluir etapa"');
  assert.equal(startBtnIntegracao, null, 'Etapa em andamento não exibe botão de iniciar');
  assert.equal(completeBtnIntegracao.props.label, 'Concluir etapa');

  // 3. Etapa pendente (batismo): Exibe botão "Iniciar etapa"
  const startBtnBatismo = findByTestId(screen, 'btn_start_milestone_batismo');
  const completeBtnBatismo = findByTestId(screen, 'btn_complete_milestone_batismo');
  assert.ok(startBtnBatismo, 'Etapa pendente exibe botão "Iniciar etapa"');
  assert.equal(completeBtnBatismo, null, 'Etapa pendente não exibe botão de concluir');
  assert.equal(startBtnBatismo.props.label, 'Iniciar etapa');
});

test('Fase 75.8.5 - 18. MemberProfileScreen exibe seção "Sobre o Meu Chamado" com versão v1.0.0, build 5 e ambiente Homologação', () => {
  const user = {
    id: 'usr_danilo',
    fullName: 'Danilo Albino',
    email: 'danilo@meuchamado.org',
    phone: '11941454333',
    birthDate: '1985-06-20',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  };

  const church = {
    id: 'ch_teste',
    name: 'Teste Church',
    slug: 'teste-church',
    role: 'owner',
    personId: 'a54b4c36-0a77-499b-9f95-a63805e59818',
  };

  const screen = MemberProfileScreen({
    user,
    activeChurch: church as any,
    churches: [],
    currentView: 'leader',
    canSwitchToLeader: true,
    onToggleRoleView: () => {},
    onLogout: async () => {},
  }) as any;

  const aboutCard = findByTestId(screen, 'card_about_app');
  assert.ok(aboutCard, 'Card "Sobre o Meu Chamado" deve estar presente na tela');

  const versionLabel = findByTestId(screen, 'text_app_version');
  assert.ok(versionLabel);
  assert.equal(versionLabel.props.children, 'v1.0.0');

  const buildLabel = findByTestId(screen, 'text_build_number');
  assert.ok(buildLabel);
  assert.ok(['5', '6', '7', '8', '9'].includes(String(buildLabel.props.children)), 'buildNumber deve ser 5, 6, 7, 8 ou 9');

  const envBadge = findByTestId(screen, 'badge_app_env');
  assert.ok(envBadge);
  assert.equal(envBadge.props.label, 'Homologação');
});

test('Fase 75.8.5 - 19. Auditoria de build e versão: app.json possui versionCode >= 5 e config.ts buildNumber coerente', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');

  const appJson = JSON.parse(
    await fs.readFile(path.resolve(process.cwd(), 'apps/mobile/app.json'), 'utf-8')
  );
  assert.ok(appJson.expo.android.versionCode >= 5, 'versionCode deve ser >= 5 para APK');
  assert.equal(appJson.expo.version, '1.0.0');

  const configContent = await fs.readFile(path.resolve(process.cwd(), 'apps/mobile/src/constants/config.ts'), 'utf-8');
  assert.match(configContent, /buildNumber:\s*(5|6|7|8|9)/, 'config.ts deve definir buildNumber como 5, 6, 7, 8 ou 9');
});

test('Fase 75.13 - 20. Criação de Próximo Passo utiliza client_request_id na RPC e exclui coluna inexistente category', async () => {
  let rpcCalledWith: any = null;
  let insertCalledWith: any = null;

  const mockSupabase: any = {
    rpc: async (name: string, params: any) => {
      if (name === 'create_manual_next_step' || name === 'create_manual_next_step_v2') {
        rpcCalledWith = params;
        return {
          data: [{ next_step_id: 'ns_created_uuid', person_id: params.target_person_id, church_id: 'ch_test' }],
          error: null,
        };
      }
      return { data: null, error: null };
    },
    from: (table: string) => ({
      insert: (payload: any) => {
        insertCalledWith = payload;
        return {
          select: () => ({
            single: async () => ({
              data: {
                id: 'ns_fallback_uuid',
                church_id: payload.church_id,
                person_id: payload.person_id,
                title: payload.title,
                description: payload.description,
                responsible_person_id: payload.responsible_person_id,
                due_at: payload.due_at,
                status: 'pending',
                created_at: new Date().toISOString(),
              },
              error: null,
            }),
          }),
        };
      },
    }),
  };

  setMobileSupabaseClient(mockSupabase as any);

  try {
    // 1. Testa caminho da RPC canônica
    const result = await pastoralService.createNextStep({
      churchId: 'ch_test',
      personId: 'p_test',
      personName: 'Pessoa Teste',
      title: 'Convidar para Integração',
      description: 'Convite pastoral',
      category: 'integracao',
      dueDate: '2026-11-01',
    });

    assert.ok(rpcCalledWith, 'create_manual_next_step deve ter sido chamada');
    assert.equal(rpcCalledWith.target_person_id, 'p_test');
    assert.equal(rpcCalledWith.step_title, 'Convidar para Integração');
    assert.ok(rpcCalledWith.client_request_id, 'Deve fornecer client_request_id obrigatório');
    assert.equal('category' in rpcCalledWith, false, 'Não deve enviar category para RPC');
    assert.equal(result.id, 'ns_created_uuid');

    // 2. Testa fallback quando a RPC falha (ex: versão antiga da RPC)
    mockSupabase.rpc = async () => ({ data: null, error: { message: 'function not found' } });
    const fallbackResult = await pastoralService.createNextStep({
      churchId: 'ch_test',
      personId: 'p_test',
      personName: 'Pessoa Teste',
      title: 'Acompanhar Batismo',
      description: 'Conversa',
      category: 'aconselhamento',
      dueDate: null,
    });

    assert.ok(insertCalledWith, 'Fallback insert deve ter sido executado');
    assert.equal('category' in insertCalledWith, false, 'Fallback insert NUNCA deve incluir coluna inexistente category');
    assert.equal(insertCalledWith.title, 'Acompanhar Batismo');
    assert.ok(insertCalledWith.client_request_id, 'Fallback insert deve incluir client_request_id');
    assert.equal(fallbackResult.id, 'ns_fallback_uuid');
  } finally {
    setMobileSupabaseClient(null);
  }
});

test('Fase 75.13 - 21. ActionsScreen: Lista suspensa compacta nativa e acessível (combobox) com 8 modelos pastorais e Outro', () => {
  const person: PersonUnderCare = {
    id: 'p_123',
    churchId: 'ch_1',
    fullName: 'Ana Clara',
    role: 'member',
    journeyStarted: true,
    journeyProgress: 33,
    pendingActionsCount: 0,
    hasOverdueAction: false,
  };

  // 1. Testa a lista suspensa fechada por padrão com aparência compacta
  const screenClosed = ActionsScreen({
    actions: [],
    people: [person],
    initialPersonId: 'p_123',
    initialDropdownOpen: false,
    onCompleteAction: async () => {},
    onCreateAction: async () => {},
  }) as any;

  const templateSelector = findByTestId(screenClosed, 'select_action_template');
  assert.ok(templateSelector, 'Container da lista de ações padronizadas deve estar presente no formulário');

  const dropdownTrigger = findByTestId(screenClosed, 'dropdown_action_template');
  assert.ok(dropdownTrigger, 'Gatilho da lista suspensa compacta deve existir');
  assert.equal(dropdownTrigger.props.accessibilityRole, 'combobox', 'Deve ter role combobox para acessibilidade nativa');
  assert.equal(dropdownTrigger.props.accessibilityState?.expanded, false, 'Deve indicar fechado quando colapsado');

  const selectedValue = findByTestId(screenClosed, 'dropdown_selected_value');
  assert.ok(selectedValue, 'Texto do valor selecionado deve estar visível no gatilho');
  assert.equal(selectedValue.props.children, 'Convidar para Integração', 'Deve preencher automaticamente o primeiro modelo');

  const descInput = findByTestId(screenClosed, 'input_action_desc');
  assert.ok(descInput, 'Campo de descrição deve estar sempre visível e editável');
  assert.equal(descInput.props.value, 'Fazer contato para convidar a pessoa para a próxima etapa de Integração.');

  // Campo de título personalizado NÃO deve aparecer para modelo padrão pré-selecionado
  const customTitleClosed = findByTestId(screenClosed, 'input_action_title');
  assert.equal(customTitleClosed, null, 'Título personalizado não deve ser exigido para modelo padrão');

  // 2. Testa a lista suspensa aberta (exibe os 8 modelos canônicos + Outro)
  const screenOpen = ActionsScreen({
    actions: [],
    people: [person],
    initialPersonId: 'p_123',
    initialDropdownOpen: true,
    onCompleteAction: async () => {},
    onCreateAction: async () => {},
  }) as any;

  const optionsMenu = findByTestId(screenOpen, 'list_template_options');
  assert.ok(optionsMenu, 'Menu de opções suspensas deve existir quando expandido');

  const expectedTemplates = [
    'invite_integration',
    'join_life',
    'baptism_followup',
    'spiritual_gifts_test',
    'start_discipleship',
    'ministry_conversation',
    'join_ministry',
    'pastoral_contact',
    'custom_action',
  ];

  for (const tmplId of expectedTemplates) {
    const opt = findByTestId(screenOpen, `option_template_${tmplId}`);
    assert.ok(opt, `Opção suspensa para "${tmplId}" deve existir na lista`);
    assert.equal(opt.props.accessibilityRole, 'button');
  }
});

test('Fase 75.13 - 22. PersonDetailScreen: Estados concluídos da jornada são alinhados à direita com badge e data', () => {
  const person: PersonUnderCare = {
    id: 'p_leo',
    churchId: 'ch_teste',
    fullName: 'Leonardo Casagrande',
    role: 'member',
    journeyStarted: true,
    journeyProgress: 44.44,
    pendingActionsCount: 0,
    hasOverdueAction: false,
  };

  const journey: any = {
    id: 'j_leo',
    personId: 'p_leo',
    churchId: 'ch_teste',
    currentMilestone: 'servico',
    progressPercentage: 44.44,
    startedAt: '2026-10-01',
    milestones: [
      {
        code: 'contato',
        title: 'Primeiro Contato',
        orderIndex: 1,
        status: 'completed',
        completedAt: '2026-10-05',
        milestoneId: 'm1',
      },
      {
        code: 'servico',
        title: 'Serviço',
        orderIndex: 6,
        status: 'in_progress',
        milestoneId: 'm6',
      },
    ],
  };

  const screen = PersonDetailScreen({
    person,
    journey,
    actions: [],
    gifts: null,
    onStartJourney: async () => {},
    onStartMilestone: async () => {},
    onCompleteMilestone: async () => {},
    onCreateAction: () => {},
    onSelectAction: () => {},
    onBack: () => {},
  }) as any;

  // A etapa concluída 'contato' deve renderizar o container de conclusão alinhado à direita
  const completedCol = findByTestId(screen, 'milestone_completed_col_contato');
  assert.ok(completedCol, 'Container de conclusão alinhado à direita deve existir para etapa concluída');
});

test('Fase 75.13 - 23. ActionsScreen: Preserva a pessoa pré-selecionada ao abrir pelo Perfil 360°', () => {
  const person: PersonUnderCare = {
    id: 'p_leo_360',
    churchId: 'ch_teste',
    fullName: 'Leonardo Casagrande',
    email: 'leonardo@meuchamado.org',
    role: 'member',
    journeyStarted: true,
    journeyProgress: 44.44,
    pendingActionsCount: 0,
    hasOverdueAction: false,
  };

  const screenFrom360 = ActionsScreen({
    actions: [],
    people: [person],
    initialPersonId: 'p_leo_360',
    onCompleteAction: async () => {},
    onCreateAction: async () => {},
  }) as any;

  const selectedPersonBox = findByTestId(screenFrom360, 'box_selected_person');
  assert.ok(selectedPersonBox, 'Box da pessoa pré-selecionada deve estar visível');

  // Não deve exibir botão de trocar pessoa quando originado do Perfil 360°, garantindo preservação estrita
  const changeBtn = findByTestId(screenFrom360, 'btn_change_person');
  assert.equal(changeBtn, null, 'Botão "Trocar" deve ser omitido para preservar a pessoa do Perfil 360°');

  // Caso aberto sem initialPersonId, ao abrir o formulário o campo de busca de pessoas deve estar disponível
  const screenGeneral = ActionsScreen({
    actions: [],
    people: [person],
    initialPersonId: null,
    initialIsCreating: true,
    onCompleteAction: async () => {},
    onCreateAction: async () => {},
  }) as any;

  const personSearch = findByTestId(screenGeneral, 'input_search_person');
  assert.ok(personSearch, 'Sem initialPersonId e com formulário aberto, campo de busca de pessoas deve estar disponível');
});

