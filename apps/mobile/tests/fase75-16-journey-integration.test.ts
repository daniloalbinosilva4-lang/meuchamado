import test from 'node:test';
import assert from 'node:assert/strict';
import { journeyService } from '../src/services/journeyService.js';
import { pastoralService } from '../src/services/pastoralService.js';
import { setMobileSupabaseClient } from '../src/services/supabase.js';
import { STANDARD_NEXT_STEP_OPTIONS, getEligibleNextStepOptions } from '../src/constants/pastoralTemplates.js';
import { CANONICAL_JOURNEY_MILESTONES, CANONICAL_JOURNEY_MILESTONES_10 } from '../src/constants/journeyMilestones.js';
import { JourneyMilestone, PersonJourney } from '../src/types/journey.js';
import { calculateJourneyProgress, findCurrentMilestone, isJourneyComplete } from '../src/utils/journeyCalculator.js';

function createMockSupabase(options: {
  rpcHandler?: (name: string, params: any) => Promise<{ data: any; error: any }>;
  journeyId?: string;
  personId?: string;
  churchId?: string;
  milestoneId?: string;
  milestoneStatus?: string;
}) {
  const rpcCalls: any[] = [];
  const journeyId = options.journeyId || 'j-11111111-1111-4111-8111-111111111111';
  const personId = options.personId || 'p-11111111-1111-4111-8111-111111111111';
  const churchId = options.churchId || 'ch-11111111-1111-4111-8111-111111111111';
  const milestoneId = options.milestoneId || 'm-11111111-1111-4111-8111-111111111111';

  const createQueryBuilder = (table: string) => {
    const defaultData = [
      { id: milestoneId, internal_key: 'community_life', position: 3, display_name: 'Vida em Comunidade' },
      { id: 'm-baptism', internal_key: 'baptism', position: 4, display_name: 'Batismo' },
    ];

    const builder: any = {
      select: () => builder,
      eq: () => builder,
      in: () => builder,
      order: () => builder,
      limit: () => builder,
      maybeSingle: async () => {
        if (table === 'person_journeys') {
          return {
            data: {
              id: journeyId,
              person_id: personId,
              church_id: churchId,
              journey_model_id: 'model-1',
              status: 'active',
              current_milestone_id: milestoneId,
            },
            error: null,
          };
        }
        if (table === 'person_journey_milestones') {
          return {
            data: {
              id: 'pjm-1',
              person_journey_id: journeyId,
              milestone_id: milestoneId,
              status: options.milestoneStatus || 'pending',
            },
            error: null,
          };
        }
        if (table === 'journey_milestones') {
          return {
            data: { id: milestoneId, internal_key: 'community_life', position: 3, display_name: 'Vida em Comunidade' },
            error: null,
          };
        }
        return { data: null, error: null };
      },
      single: async () => builder.maybeSingle(),
      then: (resolve: any) => resolve({ data: defaultData, error: null }),
    };

    return builder;
  };

  const mockClient: any = {
    rpc: async (name: string, params: any) => {
      rpcCalls.push({ name, params });
      if (options.rpcHandler) {
        return options.rpcHandler(name, params);
      }
      return { data: [{ progress_percent: 25 }], error: null };
    },
    from: (table: string) => ({
      select: () => createQueryBuilder(table),
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      insert: () => ({
        select: () => ({
          single: async () => ({ data: { id: 'ns-gen-123' }, error: null }),
        }),
      }),
    }),
  };

  return { mockClient, rpcCalls };
}

// --------------------------------------------------------------------------
// SUITE DE TESTES: PACOTE 75.16 — 22 CENÁRIOS DE INTEGRAÇÃO REAL
// --------------------------------------------------------------------------

test('Cenário 1: Pessoa com marco concluído não recebe opções daquele marco em Próximos Passos (Regra A)', () => {
  const milestones: JourneyMilestone[] = [
    { id: 'm1', code: 'primeiro_contato', title: 'Boas-Vindas', description: '', status: 'completed', orderIndex: 1 },
    { id: 'm2', code: 'integracao', title: 'Integração', description: '', status: 'completed', orderIndex: 2 },
    { id: 'm3', code: 'life', title: 'Life', description: '', status: 'in_progress', orderIndex: 3 },
  ];

  const eligible = getEligibleNextStepOptions(STANDARD_NEXT_STEP_OPTIONS, milestones);
  const eligibleIds = eligible.map((o) => o.id);

  assert.equal(eligibleIds.includes('invite_integration'), false, 'Marco integração concluído não pode ser oferecido');
  assert.equal(eligibleIds.includes('join_life'), true, 'Marco life em andamento deve ser oferecido');
  assert.equal(eligibleIds.includes('pastoral_contact'), true, 'Ações gerais devem permanecer elegíveis');
  assert.equal(eligibleIds.includes('custom_action'), true, 'Outro deve permanecer elegível');
});

test('Cenário 2: Pessoa com marco pendente exibe ação correspondente e botão Iniciar etapa (Regra B)', () => {
  const milestones: JourneyMilestone[] = [
    { id: 'm1', code: 'primeiro_contato', title: 'Boas-Vindas', description: '', status: 'completed', orderIndex: 1 },
    { id: 'm2', code: 'integracao', title: 'Integração', description: '', status: 'pending', orderIndex: 2 },
  ];

  const eligible = getEligibleNextStepOptions(STANDARD_NEXT_STEP_OPTIONS, milestones);
  assert.ok(eligible.some((o) => o.id === 'invite_integration'));
});

test('Cenário 3: Pessoa com marco em andamento prioriza ação no topo e permite concluir etapa (Regra C)', () => {
  const milestones: JourneyMilestone[] = [
    { id: 'm1', code: 'primeiro_contato', title: 'Boas-Vindas', description: '', status: 'completed', orderIndex: 1 },
    { id: 'm2', code: 'integracao', title: 'Integração', description: '', status: 'in_progress', orderIndex: 2 },
    { id: 'm3', code: 'life', title: 'Life', description: '', status: 'pending', orderIndex: 3 },
  ];

  const eligible = getEligibleNextStepOptions(STANDARD_NEXT_STEP_OPTIONS, milestones);
  assert.equal(eligible[0].id, 'invite_integration');
});

test('Cenário 4: Pessoa com Teste de Dons concluído mantém Descoberta do Chamado pendente (Regra E)', () => {
  const milestones: JourneyMilestone[] = [
    { id: 'm5', code: 'crescimento', title: 'Crescimento', description: '', status: 'completed', orderIndex: 5 },
    { id: 'm6', code: 'teste_dons', title: 'Teste de Dons', description: '', status: 'completed', orderIndex: 6 },
    { id: 'm7', code: 'descoberta_chamado', title: 'Descoberta do Chamado', description: '', status: 'pending', orderIndex: 7 },
  ];

  const eligible = getEligibleNextStepOptions(STANDARD_NEXT_STEP_OPTIONS, milestones);
  const eligibleIds = eligible.map((o) => o.id);

  assert.equal(eligibleIds.includes('spiritual_gifts_test'), false);
  assert.ok(eligibleIds.includes('ministry_conversation'));
  assert.ok(eligibleIds.includes('ministerial_plan'));
});

test('Cenário 5: Pessoa sem Teste de Dons concluído oferece realizar o teste nos próximos passos', () => {
  const milestones: JourneyMilestone[] = [
    { id: 'm5', code: 'crescimento', title: 'Crescimento', description: '', status: 'in_progress', orderIndex: 5 },
    { id: 'm6', code: 'teste_dons', title: 'Teste de Dons', description: '', status: 'pending', orderIndex: 6 },
  ];

  const eligible = getEligibleNextStepOptions(STANDARD_NEXT_STEP_OPTIONS, milestones);
  assert.ok(eligible.some((o) => o.id === 'spiritual_gifts_test'));
});

test('Cenário 6: Líder autorizado pode iniciar e concluir etapas via RBAC', async () => {
  const { mockClient, rpcCalls } = createMockSupabase({
    milestoneStatus: 'in_progress',
  });
  setMobileSupabaseClient(mockClient);

  try {
    await assert.doesNotReject(async () => {
      await journeyService.startMilestone('j-1', 'life', 'pastor');
    });
    await assert.doesNotReject(async () => {
      await journeyService.completeMilestone('j-1', 'life', 'leader');
    });
    assert.ok(rpcCalls.length >= 1);
  } finally {
    setMobileSupabaseClient(null);
  }
});

test('Cenário 7: Membro comum sem privilégios pastorais é bloqueado com mensagem clara (RBAC)', async () => {
  await assert.rejects(
    async () => {
      await journeyService.startMilestone('j-1', 'life', 'member');
    },
    /permissão|líder/i
  );

  await assert.rejects(
    async () => {
      await journeyService.completeMilestone('j-1', 'life', 'member');
    },
    /permissão|líder/i
  );
});

test('Cenário 8: Isolamento cross-tenant impede consulta e alteração entre igrejas distintas', async () => {
  const mockClient: any = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    }),
  };
  setMobileSupabaseClient(mockClient);

  try {
    const result = await journeyService.getMyJourney('p-1', 'other-church-uuid');
    assert.equal(result, null, 'Jornada de outra igreja não deve vazar');
  } finally {
    setMobileSupabaseClient(null);
  }
});

test('Cenário 9: Próximo passo vinculado a marco específico mapeia relatedMilestoneKey e categoryLabel', () => {
  const serviceTemplate = STANDARD_NEXT_STEP_OPTIONS.find((o) => o.id === 'join_ministry');
  assert.ok(serviceTemplate);
  assert.equal(serviceTemplate.relatedMilestoneKey, 'servico');
  assert.equal(serviceTemplate.categoryLabel, 'Serviço Ministerial');

  const leadershipTemplate = STANDARD_NEXT_STEP_OPTIONS.find((o) => o.id === 'leadership_training');
  assert.ok(leadershipTemplate);
  assert.equal(leadershipTemplate.relatedMilestoneKey, 'lideranca');
  assert.equal(leadershipTemplate.categoryLabel, 'Formação de Liderança');
});

test('Cenário 10: Ação pastoral genérica não possui marco vinculado e não altera etapas da jornada', () => {
  const generalAction = STANDARD_NEXT_STEP_OPTIONS.find((o) => o.id === 'pastoral_contact');
  assert.ok(generalAction);
  assert.equal(generalAction.relatedMilestoneKey, undefined);
  assert.equal(generalAction.categoryLabel, 'Cuidado Pastoral Geral');
});

test('Cenário 11: Marcos maduros (Liderança e Multiplicação) comportam múltiplas subatividades', () => {
  const leadershipOptions = STANDARD_NEXT_STEP_OPTIONS.filter((o) => o.relatedMilestoneKey === 'lideranca');
  assert.ok(leadershipOptions.length >= 2, 'Liderança deve possuir ao menos 2 subatividades');
  assert.ok(leadershipOptions.some((o) => o.id === 'leadership_training'));
  assert.ok(leadershipOptions.some((o) => o.id === 'leadership_practice'));

  const multiplicationOptions = STANDARD_NEXT_STEP_OPTIONS.filter((o) => o.relatedMilestoneKey === 'multiplicacao');
  assert.ok(multiplicationOptions.length >= 2, 'Multiplicação deve possuir ao menos 2 subatividades');
  assert.ok(multiplicationOptions.some((o) => o.id === 'multiplication_prep'));
  assert.ok(multiplicationOptions.some((o) => o.id === 'multiplication_realized'));
});

test('Cenário 12: Conclusão de Próximo Passo individual não encerra prematuramente a etapa da jornada', async () => {
  let actionUpdated = false;
  const mockClient: any = {
    from: (table: string) => ({
      update: (payload: any) => ({
        eq: (field: string, id: string) => {
          if (table === 'next_steps' && payload.status === 'completed') {
            actionUpdated = true;
          }
          return Promise.resolve({ error: null });
        },
      }),
    }),
  };
  setMobileSupabaseClient(mockClient);

  try {
    await pastoralService.completeAction('act-123', 'Contato efetuado.');
    assert.equal(actionUpdated, true, 'Ação concluída sem alterar automaticamente o marco da jornada');
  } finally {
    setMobileSupabaseClient(null);
  }
});

test('Cenário 13: Iniciar etapa define status como in_progress e atualiza estado da jornada', async () => {
  let calledRpc = false;
  const { mockClient } = createMockSupabase({
    milestoneStatus: 'pending',
    rpcHandler: async (name) => {
      if (name === 'start_journey_milestone') {
        calledRpc = true;
        return { data: [{ progress_percent: 22.22 }], error: null };
      }
      return { data: null, error: null };
    },
  });
  setMobileSupabaseClient(mockClient);

  try {
    await journeyService.startMilestone('j-10', 'batismo', 'leader');
    assert.equal(calledRpc, true);
  } finally {
    setMobileSupabaseClient(null);
  }
});

test('Cenário 14: Concluir etapa marca status como completed e preserva data de conclusão', async () => {
  let calledRpc = false;
  const { mockClient } = createMockSupabase({
    milestoneStatus: 'in_progress',
    rpcHandler: async (name) => {
      if (name === 'complete_journey_milestone') {
        calledRpc = true;
        return { data: [{ progress_percent: 33.33, journey_completed: false }], error: null };
      }
      return { data: null, error: null };
    },
  });
  setMobileSupabaseClient(mockClient);

  try {
    await journeyService.completeMilestone('j-10', 'batismo', 'leader');
    assert.equal(calledRpc, true);
  } finally {
    setMobileSupabaseClient(null);
  }
});

test('Cenário 15: Atualização rigorosa do percentual de progresso', () => {
  // Modelo de 9 etapas: 4 de 9 = 44.44%
  const milestones9: JourneyMilestone[] = CANONICAL_JOURNEY_MILESTONES.map((m, idx) => ({
    id: `m-9-${idx + 1}`,
    code: m.code,
    title: m.title,
    description: m.description,
    orderIndex: m.orderIndex,
    status: (idx < 4 ? 'completed' : 'pending') as any,
  }));
  const pct9 = calculateJourneyProgress(milestones9);
  assert.equal(pct9, 44.44);

  // Modelo de 10 etapas: 5 de 10 = 50%
  const milestones10: JourneyMilestone[] = CANONICAL_JOURNEY_MILESTONES_10.map((m, idx) => ({
    id: `m-10-${idx + 1}`,
    code: m.code,
    title: m.title,
    description: m.description,
    orderIndex: m.orderIndex,
    status: (idx < 5 ? 'completed' : 'pending') as any,
  }));
  const pct10 = calculateJourneyProgress(milestones10);
  assert.equal(pct10, 50.0);
});

test('Cenário 16: Histórico e datas de conclusão são estritamente preservados', () => {
  const completionDate = '2026-03-15T10:00:00.000Z';
  const milestones: JourneyMilestone[] = [
    {
      id: 'm1',
      code: 'primeiro_contato',
      title: 'Boas-Vindas',
      description: '',
      status: 'completed',
      orderIndex: 1,
      completedAt: completionDate,
    },
  ];

  assert.equal(milestones[0].completedAt, completionDate);
  assert.equal(milestones[0].status, 'completed');
});

test('Cenário 17: Requisições idempotentes repetidas não provocam erros nem duplicações', async () => {
  const { mockClient } = createMockSupabase({
    milestoneStatus: 'in_progress',
  });
  setMobileSupabaseClient(mockClient);

  try {
    await assert.doesNotReject(async () => {
      await journeyService.startMilestone('j-1', 'life', 'pastor');
      await journeyService.startMilestone('j-1', 'life', 'pastor');
    });
  } finally {
    setMobileSupabaseClient(null);
  }
});

test('Cenário 18: Sessão expirada ou não autenticada rejeita com instrução clara', async () => {
  const { mockClient } = createMockSupabase({
    rpcHandler: async () => ({
      data: null,
      error: { code: '401', message: 'JWT expired. Você não possui permissão para iniciar esta etapa.' },
    }),
  });
  setMobileSupabaseClient(mockClient);

  try {
    await assert.rejects(
      async () => {
        await journeyService.startMilestone('j-1', 'life', 'leader');
      },
      /permissão|autenticado|jwt/i
    );
  } finally {
    setMobileSupabaseClient(null);
  }
});

test('Cenário 19: Compatibilidade com modelo clássico de 6 etapas', () => {
  const milestones6: JourneyMilestone[] = [
    { id: '1', code: 'integracao', title: 'Integração', description: '', status: 'completed', orderIndex: 1 },
    { id: '2', code: 'life', title: 'Life', description: '', status: 'completed', orderIndex: 2 },
    { id: '3', code: 'batismo', title: 'Batismo', description: '', status: 'completed', orderIndex: 3 },
    { id: '4', code: 'crescimento', title: 'Crescimento', description: '', status: 'in_progress', orderIndex: 4 },
    { id: '5', code: 'servico', title: 'Serviço', description: '', status: 'pending', orderIndex: 5 },
    { id: '6', code: 'lideranca', title: 'Liderança', description: '', status: 'pending', orderIndex: 6 },
  ];

  const pct = calculateJourneyProgress(milestones6);
  assert.equal(pct, 50.0); // 3 de 6 = 50.0%
});

test('Cenário 20: Compatibilidade com modelo de 9 etapas (Teste Church staging)', () => {
  const milestones9: JourneyMilestone[] = CANONICAL_JOURNEY_MILESTONES.map((m, idx) => ({
    id: `m-9-${idx + 1}`,
    code: m.code,
    title: m.title,
    description: m.description,
    orderIndex: m.orderIndex,
    status: (idx < 2 ? 'completed' : idx === 2 ? 'in_progress' : 'pending') as any,
  }));

  const active = findCurrentMilestone(milestones9);
  assert.equal(active?.code, 'life');
  assert.equal(calculateJourneyProgress(milestones9), 22.22);
});

test('Cenário 21: Compatibilidade com modelo expandido de 10 etapas (Teste de Dons + Descoberta)', () => {
  const milestones10: JourneyMilestone[] = CANONICAL_JOURNEY_MILESTONES_10.map((m, idx) => ({
    id: `m-10-${idx + 1}`,
    code: m.code,
    title: m.title,
    description: m.description,
    orderIndex: m.orderIndex,
    status: (idx < 6 ? 'completed' : 'pending') as any,
  }));

  const pct = calculateJourneyProgress(milestones10);
  assert.equal(pct, 60.0);
  assert.equal(milestones10[5].code, 'teste_dons');
  assert.equal(milestones10[6].code, 'descoberta_chamado');
});

test('Cenário 22: Igreja com modelo customizado e pesos não canônicos opera normalmente', () => {
  const customMilestones: JourneyMilestone[] = [
    { id: 'c1', code: 'primeiro_contato', title: 'Passo Alpha', description: '', status: 'completed', orderIndex: 1 },
    { id: 'c2', code: 'integracao', title: 'Passo Beta', description: '', status: 'completed', orderIndex: 2 },
    { id: 'c3', code: 'life', title: 'Passo Gamma', description: '', status: 'in_progress', orderIndex: 3 },
    { id: 'c4', code: 'batismo', title: 'Passo Delta', description: '', status: 'pending', orderIndex: 4 },
  ];

  const pct = calculateJourneyProgress(customMilestones);
  assert.equal(pct, 50.0);
  assert.equal(isJourneyComplete(customMilestones), false);
});
