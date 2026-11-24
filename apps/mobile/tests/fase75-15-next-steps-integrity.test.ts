import test from 'node:test';
import assert from 'node:assert/strict';
import { pastoralService } from '../src/services/pastoralService.js';
import { setMobileSupabaseClient } from '../src/services/supabase.js';
import { STANDARD_NEXT_STEP_OPTIONS } from '../src/constants/pastoralTemplates.js';
import { NextStepAction } from '../src/types/pastoral.js';

// Setup Mock Supabase Helper
function createMockSupabase(options: {
  rpcResult?: { data: any; error: any };
  rpcHandler?: (name: string, params: any) => Promise<{ data: any; error: any }>;
  insertResult?: { data: any; error: any };
  existingByClientRequestId?: any;
}) {
  const insertCalls: any[] = [];
  const rpcCalls: any[] = [];

  const mockClient: any = {
    rpc: async (name: string, params: any) => {
      rpcCalls.push({ name, params });
      if (options.rpcHandler) {
        return options.rpcHandler(name, params);
      }
      return options.rpcResult || { data: [{ next_step_id: 'ns_default_rpc' }], error: null };
    },
    from: (table: string) => {
      return {
        select: (columns: string) => ({
          eq: (field: string, value: any) => ({
            maybeSingle: async () => ({
              data: options.existingByClientRequestId ?? null,
              error: null,
            }),
          }),
        }),
        insert: (payload: any) => {
          insertCalls.push({ table, payload });
          return {
            select: () => ({
              single: async () => {
                if (options.insertResult) {
                  return options.insertResult;
                }
                return {
                  data: {
                    id: 'ns_fallback_123',
                    church_id: payload.church_id,
                    person_id: payload.person_id,
                    title: payload.title,
                    description: payload.description,
                    responsible_person_id: payload.responsible_person_id,
                    due_at: payload.due_at,
                    status: 'pending',
                    created_at: new Date().toISOString(),
                    client_request_id: payload.client_request_id,
                  },
                  error: null,
                };
              },
            }),
          };
        },
      };
    },
  };

  return { mockClient, insertCalls, rpcCalls };
}

test('75.15.1 - 1. Criação de ação pastoral via RPC canônica com sucesso', async () => {
  const { mockClient, rpcCalls, insertCalls } = createMockSupabase({
    rpcResult: {
      data: [{ next_step_id: 'ns_rpc_success_1', person_id: 'p_100', church_id: 'ch_100' }],
      error: null,
    },
  });
  setMobileSupabaseClient(mockClient);

  const result = await pastoralService.createNextStep({
    churchId: 'ch_100',
    personId: 'p_100',
    personName: 'Carlos Silva',
    title: 'Visita pastoral de acolhimento',
    description: 'Realizar visita após primeiro contato',
    category: 'visita',
    dueDate: '2026-11-20T10:00:00Z',
  });

  assert.equal(result.id, 'ns_rpc_success_1');
  assert.equal(result.churchId, 'ch_100');
  assert.equal(result.personId, 'p_100');
  assert.equal(result.title, 'Visita pastoral de acolhimento');
  assert.equal(result.status, 'pending');
  assert.equal(rpcCalls.length, 1);
  assert.ok(['create_manual_next_step_v2', 'create_manual_next_step'].includes(rpcCalls[0].name));
  assert.equal(rpcCalls[0].params.target_person_id, 'p_100');
  assert.equal(rpcCalls[0].params.step_title, 'Visita pastoral de acolhimento');
  assert.ok(rpcCalls[0].params.client_request_id, 'client_request_id deve ser gerado');
  assert.equal(insertCalls.length, 0, 'Não deve acionar insert direto quando a RPC tiver sucesso');
});

test('75.15.1 - 2. Envio duplicado com mesmo client_request_id é reconciliado', async () => {
  const customClientId = '11111111-2222-4333-8444-555555555555';
  const { mockClient, rpcCalls } = createMockSupabase({
    rpcResult: {
      data: [{ next_step_id: 'ns_existing_dedup', person_id: 'p_100', church_id: 'ch_100' }],
      error: null,
    },
  });
  setMobileSupabaseClient(mockClient);

  const result1 = await pastoralService.createNextStep({
    churchId: 'ch_100',
    personId: 'p_100',
    personName: 'Carlos Silva',
    title: 'Convidar para Integração',
    category: 'integracao',
    clientRequestId: customClientId,
  });

  const result2 = await pastoralService.createNextStep({
    churchId: 'ch_100',
    personId: 'p_100',
    personName: 'Carlos Silva',
    title: 'Convidar para Integração',
    category: 'integracao',
    clientRequestId: customClientId,
  });

  assert.equal(result1.id, 'ns_existing_dedup');
  assert.equal(result2.id, 'ns_existing_dedup');
  assert.equal(rpcCalls[0].params.client_request_id, customClientId);
  assert.equal(rpcCalls[1].params.client_request_id, customClientId);
});

test('75.15.1 - 3. Idempotência no fallback resiliente se RPC estiver ausente', async () => {
  const customClientId = '99999999-8888-4777-8666-555555555555';
  const existingRecord = {
    id: 'ns_persisted_fallback',
    church_id: 'ch_100',
    person_id: 'p_100',
    title: 'Acompanhar Batismo',
    description: 'Orientações sobre o batismo',
    responsible_person_id: null,
    due_at: '2026-12-01T00:00:00Z',
    status: 'pending',
    created_at: '2026-10-26T10:00:00Z',
  };

  const { mockClient, insertCalls } = createMockSupabase({
    rpcResult: { data: null, error: { code: '42883', message: 'function create_manual_next_step does not exist' } },
    existingByClientRequestId: existingRecord,
  });
  setMobileSupabaseClient(mockClient);

  const result = await pastoralService.createNextStep({
    churchId: 'ch_100',
    personId: 'p_100',
    personName: 'Maria Oliveira',
    title: 'Acompanhar Batismo',
    category: 'discipulado',
    clientRequestId: customClientId,
  });

  assert.equal(result.id, 'ns_persisted_fallback');
  assert.equal(result.title, 'Acompanhar Batismo');
  assert.equal(insertCalls.length, 0, 'Não deve chamar insert se registro já existir por client_request_id');
});

test('75.15.1 - 4. Ação com responsável é repassada corretamente para RPC e Fallback', async () => {
  const { mockClient, rpcCalls } = createMockSupabase({
    rpcResult: {
      data: [{ next_step_id: 'ns_with_resp', person_id: 'p_100', church_id: 'ch_100' }],
      error: null,
    },
  });
  setMobileSupabaseClient(mockClient);

  const result = await pastoralService.createNextStep({
    churchId: 'ch_100',
    personId: 'p_100',
    personName: 'Carlos Silva',
    title: 'Iniciar Discipulado',
    assignedToId: 'leader_uuid_456',
    category: 'discipulado',
  });

  assert.equal(rpcCalls[0].params.target_responsible_person_id, 'leader_uuid_456');
  assert.equal(result.assignedToId, 'leader_uuid_456');
});

test('75.15.1 - 5. Ação com prazo futuro é repassada corretamente', async () => {
  const futureIso = '2026-12-31T23:59:59.000Z';
  const { mockClient, rpcCalls } = createMockSupabase({
    rpcResult: {
      data: [{ next_step_id: 'ns_with_due', person_id: 'p_100', church_id: 'ch_100' }],
      error: null,
    },
  });
  setMobileSupabaseClient(mockClient);

  const result = await pastoralService.createNextStep({
    churchId: 'ch_100',
    personId: 'p_100',
    personName: 'Carlos Silva',
    title: 'Conversar sobre dons',
    dueDate: futureIso,
    category: 'aconselhamento',
  });

  assert.equal(rpcCalls[0].params.step_due_at, futureIso);
  assert.equal(result.dueDate, futureIso);
});

test('75.15.1 - 6. Ação sem prazo passa null e persiste sem erro', async () => {
  const { mockClient, rpcCalls } = createMockSupabase({
    rpcResult: {
      data: [{ next_step_id: 'ns_no_due', person_id: 'p_100', church_id: 'ch_100' }],
      error: null,
    },
  });
  setMobileSupabaseClient(mockClient);

  const result = await pastoralService.createNextStep({
    churchId: 'ch_100',
    personId: 'p_100',
    personName: 'Carlos Silva',
    title: 'Contato pastoral fraterno',
    dueDate: null,
    category: 'ligacao',
  });

  assert.equal(rpcCalls[0].params.step_due_at, null);
  assert.equal(result.dueDate, null);
});

test('75.15.1 - 7. Ação padronizada carrega títulos e descrições dos modelos canônicos', () => {
  assert.ok(STANDARD_NEXT_STEP_OPTIONS.length >= 9, 'Deve possuir modelos pastorais canônicos e opção Outro');

  const titles = STANDARD_NEXT_STEP_OPTIONS.map((o) => o.title);
  assert.ok(titles.includes('Convidar para Integração'));
  assert.ok(titles.includes('Inserir em um Life'));
  assert.ok(titles.includes('Acompanhar Batismo'));
  assert.ok(titles.includes('Realizar Teste de Dons'));
  assert.ok(titles.includes('Iniciar Discipulado'));
  assert.ok(titles.includes('Conversar sobre dons e ministérios'));
  assert.ok(titles.some((t) => t.includes('Ministério')));
  assert.ok(titles.includes('Fazer contato de acompanhamento'));
  assert.ok(titles.includes('Outro (personalizado)'));
});

test('75.15.1 - 8. Ação personalizada (Outro) valida tamanho mínimo de título', async () => {
  const { mockClient } = createMockSupabase({
    rpcResult: {
      data: null,
      error: { code: 'P0001', message: 'O título deve possuir pelo menos 3 caracteres.' },
    },
  });
  setMobileSupabaseClient(mockClient);

  await assert.rejects(
    async () => {
      await pastoralService.createNextStep({
        churchId: 'ch_100',
        personId: 'p_100',
        personName: 'Carlos Silva',
        title: 'Oi',
        category: 'outro',
      });
    },
    /O título deve possuir pelo menos 3 caracteres/
  );
});

test('75.15.1 - 9. Descrição vazia passa null e preenchida é preservada', async () => {
  const { mockClient, rpcCalls } = createMockSupabase({
    rpcResult: {
      data: [{ next_step_id: 'ns_desc_test', person_id: 'p_100', church_id: 'ch_100' }],
      error: null,
    },
  });
  setMobileSupabaseClient(mockClient);

  // Vazia
  await pastoralService.createNextStep({
    churchId: 'ch_100',
    personId: 'p_100',
    personName: 'Carlos Silva',
    title: 'Visita Pastoral',
    description: '',
    category: 'visita',
  });
  assert.equal(rpcCalls[0].params.step_description, null);

  // Preenchida
  await pastoralService.createNextStep({
    churchId: 'ch_100',
    personId: 'p_100',
    personName: 'Carlos Silva',
    title: 'Visita Pastoral',
    description: 'Orientações detalhadas para oração',
    category: 'visita',
  });
  assert.equal(rpcCalls[1].params.step_description, 'Orientações detalhadas para oração');
});

test('75.15.1 - 10. Pessoa inexistente ou arquivada falha sem contorno', async () => {
  const { mockClient, insertCalls } = createMockSupabase({
    rpcResult: {
      data: null,
      error: { code: 'P0001', message: 'A pessoa não foi encontrada ou está arquivada.' },
    },
  });
  setMobileSupabaseClient(mockClient);

  await assert.rejects(
    async () => {
      await pastoralService.createNextStep({
        churchId: 'ch_100',
        personId: 'p_inexistente',
        personName: 'Fantasma',
        title: 'Visita pastoral',
        category: 'visita',
      });
    },
    /A pessoa não foi encontrada ou está arquivada/
  );

  assert.equal(insertCalls.length, 0, 'Bypass silencioso deve ser bloqueado para pessoa arquivada');
});

test('75.15.1 - 11. Pessoa de outra igreja (cross-tenant) falha com isolamento', async () => {
  const { mockClient, insertCalls } = createMockSupabase({
    rpcResult: {
      data: null,
      error: { code: 'P0001', message: 'O responsável não pertence à mesma igreja.' },
    },
  });
  setMobileSupabaseClient(mockClient);

  await assert.rejects(
    async () => {
      await pastoralService.createNextStep({
        churchId: 'ch_100',
        personId: 'p_100',
        assignedToId: 'leader_outra_igreja',
        personName: 'Carlos Silva',
        title: 'Visita Pastoral',
        category: 'visita',
      });
    },
    /O responsável não pertence à mesma igreja/
  );

  assert.equal(insertCalls.length, 0, 'Bypass silencioso deve ser bloqueado para cross-tenant');
});

test('75.15.1 - 12. Usuário sem permissão (RBAC) falha com mensagem clara', async () => {
  const { mockClient, insertCalls } = createMockSupabase({
    rpcResult: {
      data: null,
      error: { code: '42501', message: 'Você não possui permissão para criar ações nesta igreja.' },
    },
  });
  setMobileSupabaseClient(mockClient);

  await assert.rejects(
    async () => {
      await pastoralService.createNextStep({
        churchId: 'ch_100',
        personId: 'p_100',
        personName: 'Carlos Silva',
        title: 'Visita Pastoral',
        category: 'visita',
      });
    },
    /permissão/i
  );

  assert.equal(insertCalls.length, 0, 'Bypass silencioso deve ser bloqueado quando o usuário não tiver permissão');
});

test('75.15.1 - 13. Sessão expirada (401) falha com orientação de autenticação', async () => {
  const { mockClient, insertCalls } = createMockSupabase({
    rpcResult: {
      data: null,
      error: { code: '401', message: 'É necessário estar autenticado para criar um próximo passo.' },
    },
  });
  setMobileSupabaseClient(mockClient);

  await assert.rejects(
    async () => {
      await pastoralService.createNextStep({
        churchId: 'ch_100',
        personId: 'p_100',
        personName: 'Carlos Silva',
        title: 'Visita Pastoral',
        category: 'visita',
      });
    },
    /autenticado|sessão/i
  );

  assert.equal(insertCalls.length, 0, 'Bypass não deve tentar salvar sem autenticação');
});

test('75.15.1 - 14. Falha temporária da RPC não executa bypass silencioso', async () => {
  const { mockClient, insertCalls } = createMockSupabase({
    rpcResult: {
      data: null,
      error: { code: '500', message: 'Erro interno temporário no cluster Postgres' },
    },
  });
  setMobileSupabaseClient(mockClient);

  await assert.rejects(
    async () => {
      await pastoralService.createNextStep({
        churchId: 'ch_100',
        personId: 'p_100',
        personName: 'Carlos Silva',
        title: 'Visita Pastoral',
        category: 'visita',
      });
    },
    /Erro interno temporário no cluster Postgres|Falha ao executar validação pastoral do próximo passo/
  );

  assert.equal(insertCalls.length, 0, 'Falha temporária de infraestrutura não deve fazer bypass das regras de integridade');
});

test('75.15.1 - 15. Falha de conexão ou rede é propagada sem quebra', async () => {
  const { mockClient } = createMockSupabase({
    rpcHandler: async () => {
      throw new Error('Network request failed: timeout connecting to Supabase');
    },
  });
  setMobileSupabaseClient(mockClient);

  await assert.rejects(
    async () => {
      await pastoralService.createNextStep({
        churchId: 'ch_100',
        personId: 'p_100',
        personName: 'Carlos Silva',
        title: 'Visita Pastoral',
        category: 'visita',
      });
    },
    /Network request failed/
  );
});

test('75.15.1 - Bônus: Ausência de regressão na coluna inexistente next_steps.category no Fallback', async () => {
  const { mockClient, insertCalls } = createMockSupabase({
    rpcResult: {
      data: null,
      error: { code: '42883', message: 'function create_manual_next_step does not exist' },
    },
  });
  setMobileSupabaseClient(mockClient);

  await pastoralService.createNextStep({
    churchId: 'ch_100',
    personId: 'p_100',
    personName: 'Carlos Silva',
    title: 'Acolhimento Presencial',
    description: 'Conversar no foyer',
    category: 'visita',
  });

  assert.equal(insertCalls.length, 1);
  const payload = insertCalls[0].payload;
  assert.equal(payload.church_id, 'ch_100');
  assert.equal(payload.person_id, 'p_100');
  assert.equal(payload.title, 'Acolhimento Presencial');
  assert.equal(payload.description, 'Conversar no foyer');
  assert.equal(payload.status, 'pending');
  assert.equal(payload.origin, 'manual');
  assert.ok(payload.client_request_id, 'client_request_id deve constar no payload');
  assert.equal('category' in payload, false, 'A coluna inexistente "category" NUNCA deve ser enviada para next_steps');
});
