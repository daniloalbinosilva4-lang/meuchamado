import test from 'node:test';
import assert from 'node:assert/strict';
import { pastoralService } from '../src/services/pastoralService.js';
import { setMobileSupabaseClient } from '../src/services/supabase.js';
import { STANDARD_NEXT_STEP_OPTIONS, getEligibleNextStepOptions } from '../src/constants/pastoralTemplates.js';
import { JourneyMilestone, PersonJourney } from '../src/types/journey.js';

function createMockSupabase(options?: {
  rpcHandler?: (name: string, params: any) => Promise<{ data: any; error: any }>;
  updatedRows?: any[];
  insertedRows?: any[];
}) {
  const updatedRows: any[] = options?.updatedRows || [];
  const insertedRows: any[] = options?.insertedRows || [];
  const rpcCalls: any[] = [];

  const client: any = {
    rpc: async (name: string, params: any) => {
      rpcCalls.push({ name, params });
      if (options?.rpcHandler) {
        return options.rpcHandler(name, params);
      }
      return {
        data: [{ next_step_id: 'ns-rpc-created-123', person_id: params.target_person_id, church_id: 'church-1' }],
        error: null,
      };
    },
    from: (table: string) => {
      const builder: any = {
        select: (_cols?: string) => builder,
        eq: (_col: string, _val: any) => builder,
        in: (_col: string, _vals: any[]) => builder,
        order: () => builder,
        limit: () => builder,
        maybeSingle: async () => ({ data: null, error: null }),
        single: async () => {
          if (table === 'next_steps') {
            return {
              data: {
                id: 'ns-fallback-created-456',
                church_id: 'church-1',
                person_id: 'person-1',
                title: 'Ação de Teste',
                status: 'pending',
                created_at: new Date().toISOString(),
                milestone_id: 'milestone-fallback-123',
                action_key: 'spiritual_gifts_test',
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        update: (values: any) => {
          updatedRows.push({ table, values });
          return {
            eq: (_col: string, _val: any) => Promise.resolve({ data: null, error: null }),
          };
        },
        insert: (values: any) => {
          insertedRows.push({ table, values });
          return builder;
        },
      };
      return builder;
    },
    _rpcCalls: rpcCalls,
    _updatedRows: updatedRows,
    _insertedRows: insertedRows,
  };

  return client;
}

test('1. Modelo de 10 marcos: Realizar Teste de Dons vincula explicitamente ao marco spiritual_gifts_test', () => {
  const template = STANDARD_NEXT_STEP_OPTIONS.find((t) => t.id === 'spiritual_gifts_test');
  assert.ok(template, 'Template spiritual_gifts_test deve existir');
  assert.equal(template.relatedMilestoneKey, 'teste_dons');

  // Simular jornada de 10 marcos com Serviço em andamento (posição 8)
  const journey10: PersonJourney = {
    id: 'j-leonardo',
    personId: 'p-leonardo',
    churchId: 'ch-teste',
    startedAt: '2026-10-19T00:00:00Z',
    status: 'active',
    progressPercentage: 40,
    currentMilestone: {
      id: 'm-service',
      milestoneId: 'm-service-uuid',
      code: 'servico',
      title: 'Serviço',
      description: '',
      orderIndex: 8,
      status: 'in_progress',
    },
    milestones: [
      { id: 'm-1', milestoneId: 'm-1-uuid', code: 'primeiro_contato', title: 'Primeiro Contato', description: '', orderIndex: 1, status: 'pending' },
      { id: 'm-2', milestoneId: 'm-2-uuid', code: 'integracao', title: 'Integração', description: '', orderIndex: 2, status: 'completed' },
      { id: 'm-3', milestoneId: 'm-3-uuid', code: 'life', title: 'Life', description: '', orderIndex: 3, status: 'completed' },
      { id: 'm-4', milestoneId: 'm-4-uuid', code: 'batismo', title: 'Batismo', description: '', orderIndex: 4, status: 'completed' },
      { id: 'm-5', milestoneId: 'm-5-uuid', code: 'crescimento', title: 'Crescimento', description: '', orderIndex: 5, status: 'completed' },
      { id: 'm-6', milestoneId: 'm-gifts-uuid', code: 'teste_dons', title: 'Teste de Dons', description: '', orderIndex: 6, status: 'pending' },
      { id: 'm-7', milestoneId: 'm-calling-uuid', code: 'descoberta_chamado', title: 'Descoberta do Chamado', description: '', orderIndex: 7, status: 'pending' },
      { id: 'm-8', milestoneId: 'm-service-uuid', code: 'servico', title: 'Serviço', description: '', orderIndex: 8, status: 'in_progress' },
      { id: 'm-9', milestoneId: 'm-lead-uuid', code: 'lideranca', title: 'Liderança', description: '', orderIndex: 9, status: 'pending' },
      { id: 'm-10', milestoneId: 'm-mult-uuid', code: 'multiplicacao', title: 'Multiplicação', description: '', orderIndex: 10, status: 'pending' },
    ],
  };

  // Resolução explícita:
  const matched = journey10.milestones.find((m) => m.code === template.relatedMilestoneKey);
  const resolvedMilestoneId = matched?.milestoneId || matched?.id || null;

  assert.equal(resolvedMilestoneId, 'm-gifts-uuid');
  // Garante que NÃO herda cegamente o marco atual (Serviço)
  assert.notEqual(resolvedMilestoneId, journey10.currentMilestone?.milestoneId);
});

test('2. Inserir em Ministério vincula explicitamente ao marco service', () => {
  const template = STANDARD_NEXT_STEP_OPTIONS.find((t) => t.id === 'join_ministry');
  assert.ok(template, 'Template join_ministry deve existir');
  assert.equal(template.relatedMilestoneKey, 'servico');

  const milestones: JourneyMilestone[] = [
    { id: 'm-gifts', milestoneId: 'm-gifts-uuid', code: 'teste_dons', title: 'Teste de Dons', description: '', orderIndex: 6, status: 'completed' },
    { id: 'm-service', milestoneId: 'm-service-uuid', code: 'servico', title: 'Serviço', description: '', orderIndex: 8, status: 'in_progress' },
  ];

  const matched = milestones.find((m) => m.code === template.relatedMilestoneKey);
  const resolvedMilestoneId = matched?.milestoneId || matched?.id || null;

  assert.equal(resolvedMilestoneId, 'm-service-uuid');
});

test('3. Ações gerais (Fazer contato, Aconselhamento, Outro) definem milestoneId como null', () => {
  const generalTemplates = ['pastoral_contact', 'pastoral_counseling', 'custom_action'];

  for (const tid of generalTemplates) {
    const template = STANDARD_NEXT_STEP_OPTIONS.find((t) => t.id === tid);
    assert.ok(template, `Template ${tid} deve existir`);
    assert.equal(template.relatedMilestoneKey, undefined, `Template ${tid} não deve ter relatedMilestoneKey`);

    // Resolução: sem relatedMilestoneKey, o milestoneId DEVE ser null (não herda o marco da pessoa)
    const resolvedMilestoneId = template.relatedMilestoneKey ? 'some_id' : null;
    assert.equal(resolvedMilestoneId, null, `Template ${tid} deve resultar em milestoneId nulo`);
  }
});

test('4. Compatibilidade com igrejas de modelo customizado (sem marco correspondente)', () => {
  // Modelo customizado de 6 etapas que não possui teste_dons
  const customMilestones: JourneyMilestone[] = [
    { id: 'cm-1', milestoneId: 'cm-1-uuid', code: 'integracao', title: 'Integração', description: '', orderIndex: 1, status: 'completed' },
    { id: 'cm-2', milestoneId: 'cm-2-uuid', code: 'life', title: 'Life', description: '', orderIndex: 2, status: 'completed' },
    { id: 'cm-3', milestoneId: 'cm-3-uuid', code: 'batismo', title: 'Batismo', description: '', orderIndex: 3, status: 'completed' },
    { id: 'cm-4', milestoneId: 'cm-4-uuid', code: 'crescimento', title: 'Crescimento', description: '', orderIndex: 4, status: 'in_progress' },
    { id: 'cm-5', milestoneId: 'cm-5-uuid', code: 'servico', title: 'Serviço', description: '', orderIndex: 5, status: 'pending' },
    { id: 'cm-6', milestoneId: 'cm-6-uuid', code: 'lideranca', title: 'Liderança', description: '', orderIndex: 6, status: 'pending' },
  ];

  const templateGifts = STANDARD_NEXT_STEP_OPTIONS.find((t) => t.id === 'spiritual_gifts_test')!;
  const matched = customMilestones.find((m) => m.code === templateGifts.relatedMilestoneKey);
  const resolvedMilestoneId = matched?.milestoneId || matched?.id || null;

  // Como o modelo customizado não possui o marco, deve resultar em null sem falha
  assert.equal(resolvedMilestoneId, null);
});

test('5. pastoralService.createNextStep vincula milestone_id e action_key atomicamente via RPC v2 sem UPDATE secundário', async () => {
  const updatedRows: any[] = [];
  const rpcCalls: any[] = [];
  const mockClient = createMockSupabase({ updatedRows });
  mockClient.rpc = async (name: string, params: any) => {
    rpcCalls.push({ name, params });
    return {
      data: [{ next_step_id: 'ns-rpc-created-123', person_id: params.target_person_id, church_id: 'church-1' }],
      error: null,
    };
  };
  setMobileSupabaseClient(mockClient);

  const result = await pastoralService.createNextStep({
    churchId: 'church-1',
    personId: 'person-1',
    personName: 'Leonardo Casagrande',
    category: 'discipulado',
    title: 'Realizar Teste de Dons',
    description: 'Orientar a realizar teste',
    milestoneId: 'm-gifts-uuid',
    actionKey: 'spiritual_gifts_test',
  });

  assert.equal(result.id, 'ns-rpc-created-123');
  assert.equal(result.milestoneId, 'm-gifts-uuid');
  assert.equal(result.actionKey, 'spiritual_gifts_test');

  // Verifica que chamou a RPC v2 com os 10 parâmetros corretos
  assert.equal(rpcCalls[0].name, 'create_manual_next_step_v2');
  assert.equal(rpcCalls[0].params.target_milestone_id, 'm-gifts-uuid');
  assert.equal(rpcCalls[0].params.target_action_key, 'spiritual_gifts_test');

  // Confirma eliminação da reconciliação por UPDATE secundário
  const updateOp = updatedRows.find((r) => r.table === 'next_steps');
  assert.equal(updateOp, undefined, 'Não deve executar UPDATE pós-RPC: a escrita é atômica na RPC v2');
});

test('6. pastoralService.createNextStep no fallback direto insere milestone_id e action_key', async () => {
  const insertedRows: any[] = [];
  const mockClient = createMockSupabase({
    rpcHandler: async () => {
      // Simula ausência física da RPC no banco
      const err: any = new Error('function create_manual_next_step_v2 does not exist');
      err.code = '42883';
      return { data: null, error: err };
    },
    insertedRows,
  });
  setMobileSupabaseClient(mockClient);

  const result = await pastoralService.createNextStep({
    churchId: 'church-1',
    personId: 'person-1',
    personName: 'Leonardo Casagrande',
    category: 'outro',
    title: 'Inserir em Ministério de Serviço',
    description: 'Acompanhar ministério',
    milestoneId: 'm-service-uuid',
    actionKey: 'join_ministry',
  });

  assert.ok(result);
  const insertOp = insertedRows.find((r) => r.table === 'next_steps');
  assert.ok(insertOp, 'Deve ter executado insert no fallback');
  assert.equal(insertOp.values.milestone_id, 'm-service-uuid');
  assert.equal(insertOp.values.action_key, 'join_ministry');
});

test('7. pastoralService.createNextStep com ação geral (milestoneId = null) vincula milestone_id nulo via RPC v2 sem UPDATE secundário', async () => {
  const updatedRows: any[] = [];
  const rpcCalls: any[] = [];
  const mockClient = createMockSupabase({ updatedRows });
  mockClient.rpc = async (name: string, params: any) => {
    rpcCalls.push({ name, params });
    return {
      data: [{ next_step_id: 'ns-rpc-created-123', person_id: params.target_person_id, church_id: 'church-1' }],
      error: null,
    };
  };
  setMobileSupabaseClient(mockClient);

  const result = await pastoralService.createNextStep({
    churchId: 'church-1',
    personId: 'person-1',
    personName: 'Leonardo Casagrande',
    category: 'ligacao',
    title: 'Fazer contato de acompanhamento',
    milestoneId: null,
    actionKey: 'pastoral_contact',
  });

  assert.equal(result.milestoneId, null);
  assert.equal(result.actionKey, 'pastoral_contact');

  assert.equal(rpcCalls[0].name, 'create_manual_next_step_v2');
  assert.equal(rpcCalls[0].params.target_milestone_id, null);
  assert.equal(rpcCalls[0].params.target_action_key, 'pastoral_contact');

  const updateOp = updatedRows.find((r) => r.table === 'next_steps');
  assert.equal(updateOp, undefined, 'Não deve executar UPDATE secundário');
});
