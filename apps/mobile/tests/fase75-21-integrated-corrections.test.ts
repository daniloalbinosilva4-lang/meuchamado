import test from 'node:test';
import assert from 'node:assert/strict';
import { journeyService } from '../src/services/journeyService.js';
import { pastoralService } from '../src/services/pastoralService.js';
import { setMobileSupabaseClient } from '../src/services/supabase.js';
import { JourneyMilestone } from '../src/types/journey.js';

function createMockSupabase(options?: {
  rpcHandler?: (name: string, params: any) => Promise<{ data: any; error: any }>;
  tablesHandler?: (table: string) => any;
}) {
  const rpcCalls: Array<{ name: string; params: any }> = [];

  const client: any = {
    rpc: async (name: string, params: any) => {
      rpcCalls.push({ name, params });
      if (options?.rpcHandler) {
        return options.rpcHandler(name, params);
      }
      return { data: null, error: null };
    },
    from: (table: string) => {
      if (options?.tablesHandler) {
        const custom = options.tablesHandler(table);
        if (custom) return custom;
      }
      const createBuilder = (): any => {
        const builder: any = {
          select: () => builder,
          eq: () => builder,
          in: () => builder,
          order: () => builder,
          limit: () => builder,
          maybeSingle: async () => ({ data: null, error: null }),
          single: async () => ({ data: null, error: null }),
          insert: async () => ({ data: null, error: null }),
          update: () => builder,
          upsert: async () => ({ data: null, error: null }),
        };
        return builder;
      };
      return createBuilder();
    },
    rpcCalls,
  };

  return client;
}

test('Fase 75.21 — P0 Regra Crítica: Bloqueio de Conclusão e Início Manual no Marco Teste de Dons', async (t) => {
  await t.test('journeyService.completeMilestone bloqueia manual em spiritual_gifts_test para qualquer papel', async () => {
    const mock = createMockSupabase();
    setMobileSupabaseClient(mock);

    // Tentativa por líder
    await assert.rejects(
      async () => {
        await journeyService.completeMilestone('journey-1', 'spiritual_gifts_test', 'leader');
      },
      /O marco de Teste de Dons não pode ser concluído manualmente/
    );

    // Tentativa por pastor
    await assert.rejects(
      async () => {
        await journeyService.completeMilestone('journey-1', 'spiritual_gifts_test', 'pastor');
      },
      /O marco de Teste de Dons não pode ser concluído manualmente/
    );

    // Tentativa por administrador
    await assert.rejects(
      async () => {
        await journeyService.completeMilestone('journey-1', 'spiritual_gifts_test', 'administrator');
      },
      /O marco de Teste de Dons não pode ser concluído manualmente/
    );

    // Tentativa por owner
    await assert.rejects(
      async () => {
        await journeyService.completeMilestone('journey-1', 'spiritual_gifts_test', 'owner');
      },
      /O marco de Teste de Dons não pode ser concluído manualmente/
    );

    // Código alternativo 'spiritual_gifts' também é protegido
    await assert.rejects(
      async () => {
        await journeyService.completeMilestone('journey-1', 'spiritual_gifts', 'owner');
      },
      /O marco de Teste de Dons não pode ser concluído manualmente/
    );

    // Nenhuma RPC genérica deve ter sido enviada
    assert.equal(mock.rpcCalls.length, 0);
  });

  await t.test('journeyService.startMilestone bloqueia manual em spiritual_gifts_test', async () => {
    const mock = createMockSupabase();
    setMobileSupabaseClient(mock);

    await assert.rejects(
      async () => {
        await journeyService.startMilestone('journey-1', 'spiritual_gifts_test', 'leader');
      },
      /O marco de Teste de Dons é iniciado exclusivamente através da realização do teste/
    );

    assert.equal(mock.rpcCalls.length, 0);
  });
});

test('Fase 75.21 — P0 Conclusão Automática e Exclusiva via syncSpiritualGiftsMilestone', async (t) => {
  await t.test('Conclui automaticamente quando há resultado válido persistido', async () => {
    let calledRpc = false;
    let rpcPayload: any = null;

    const mock = createMockSupabase({
      rpcHandler: async (name, params) => {
        if (name === 'sync_spiritual_gifts_journey_milestone') {
          calledRpc = true;
          rpcPayload = params;
          return {
            data: {
              success: true,
              journey_id: 'journey-real-123',
              milestone_id: 'milestone-gifts-456',
              progress_percentage: 50.0,
              reconciled: false,
            },
            error: null,
          };
        }
        return { data: null, error: null };
      },
    });
    setMobileSupabaseClient(mock);

    const res = await journeyService.syncSpiritualGiftsMilestone('person-real-1', 'church-teste');
    assert.equal(res.success, true);
    assert.equal(calledRpc, true);
    assert.equal(rpcPayload.target_person_id, 'person-real-1');
    assert.equal(rpcPayload.target_church_id, 'church-teste');
  });

  await t.test('Propaga erro de regra se persistência do resultado falhar', async () => {
    const mock = createMockSupabase({
      rpcHandler: async (name) => {
        if (name === 'sync_spiritual_gifts_journey_milestone') {
          return {
            data: null,
            error: { message: 'Nenhum resultado de Teste de Dons encontrado para este participante.' },
          };
        }
        return { data: null, error: null };
      },
    });
    setMobileSupabaseClient(mock);

    await assert.rejects(
      async () => {
        await journeyService.syncSpiritualGiftsMilestone('person-sem-resultado', 'church-teste');
      },
      /Nenhum resultado de Teste de Dons/
    );
  });
});

test('Fase 75.21 — Etapa 1: Segregação de Identidade entre Danilo (Auth/Owner) e Leonardo (Ovelha)', async (t) => {
  await t.test('Leonardo sem registro em results retorna null na visão 360°, sem vazamento de Danilo', async () => {
    const mock = createMockSupabase({
      tablesHandler: (table) => {
        if (table === 'results') {
          let filterPersonId: string | null = null;
          const builder: any = {
            select: () => builder,
            eq: (col: string, val: any) => {
              if (col === 'person_id') filterPersonId = val;
              return builder;
            },
            in: () => builder,
            order: () => builder,
            limit: () => builder,
            maybeSingle: async () => {
              if (filterPersonId === '9c9aa311-4612-4186-899b-8321857f0f05') {
                return { data: null, error: null };
              }
              if (filterPersonId === 'a54b4c36-0a77-499b-9f95-a63805e59818') {
                return {
                  data: {
                    id: 'result-danilo-1',
                    person_id: 'a54b4c36-0a77-499b-9f95-a63805e59818',
                    church_id: '91b66075-0300-461f-a731-4f2f337f8332',
                    top_gifts: ['ensino', 'lideranca', 'pastoreio'],
                    scores: { ensino: 90, lideranca: 85, pastoreio: 80 },
                    created_at: new Date().toISOString(),
                  },
                  error: null,
                };
              }
              return { data: null, error: null };
            },
          };
          return builder;
        }
        return null;
      },
    });
    setMobileSupabaseClient(mock);

    // Consulta de Leonardo
    const leonardoGifts = await pastoralService.getPersonGifts(
      '9c9aa311-4612-4186-899b-8321857f0f05',
      '91b66075-0300-461f-a731-4f2f337f8332',
      'owner',
      'danilo-person-id',
      { isSelf: false }
    );
    assert.equal(leonardoGifts, null, 'Leonardo não deve ter dons inventados ou herdados de Danilo');

    // Consulta de Danilo (próprio perfil)
    const daniloGifts = await pastoralService.getPersonGifts(
      'a54b4c36-0a77-499b-9f95-a63805e59818',
      '91b66075-0300-461f-a731-4f2f337f8332',
      'owner',
      'a54b4c36-0a77-499b-9f95-a63805e59818',
      { isSelf: true }
    );
    assert.ok(daniloGifts !== null, 'Danilo deve ter seu resultado legítimo');
    assert.ok(daniloGifts?.topGifts.length! > 0);
  });
});

test('Fase 75.21 — Etapa 2: Revisão de Conclusão de Marco com Justificativa Obrigatória e Auditoria', async (t) => {
  await t.test('Rejeita justificativa curta (< 5 caracteres)', async () => {
    const mock = createMockSupabase();
    setMobileSupabaseClient(mock);

    await assert.rejects(
      async () => {
        await journeyService.reviewMilestoneCompletion('j-1', 'service', 'abc', 'owner');
      },
      /mínimo de 5 caracteres/
    );
  });

  await t.test('Rejeita papel não autorizado (ex: member)', async () => {
    const mock = createMockSupabase();
    setMobileSupabaseClient(mock);

    await assert.rejects(
      async () => {
        await journeyService.reviewMilestoneCompletion(
          'j-1',
          'service',
          'Marco foi concluído por engano durante o teste',
          'member'
        );
      },
      /Somente pastores e administradores possuem permissão/
    );
  });

  await t.test('Executa com sucesso quando autorizado (owner/pastor/admin) e envia RPC auditada', async () => {
    let rpcCalled = false;
    let payloadSent: any = null;

    const mock = createMockSupabase({
      rpcHandler: async (name, params) => {
        if (name === 'review_journey_milestone_completion') {
          rpcCalled = true;
          payloadSent = params;
          return {
            data: {
              success: true,
              milestone_id: 'm-1',
              status: 'pending',
              new_progress_percentage: 30.0,
            },
            error: null,
          };
        }
        return { data: null, error: null };
      },
      tablesHandler: (table) => {
        if (table === 'person_journeys') {
          const builder: any = {
            select: () => builder,
            eq: () => builder,
            maybeSingle: async () => ({
              data: {
                id: 'journey-uuid-1',
                person_id: 'p-1',
                church_id: 'church-1',
                journey_model_id: 'jm-1',
                current_milestone_id: 'm-1',
                status: 'active',
              },
              error: null,
            }),
            single: async () => ({
              data: {
                id: 'journey-uuid-1',
                person_id: 'p-1',
                church_id: 'church-1',
                journey_model_id: 'jm-1',
                current_milestone_id: 'm-1',
                status: 'active',
              },
              error: null,
            }),
            update: () => builder,
          };
          return builder;
        }
        return null;
      },
    });
    setMobileSupabaseClient(mock);

    await journeyService.reviewMilestoneCompletion(
      'journey-uuid-1',
      'service',
      'Concluído indevidamente durante homologação sem conclusão do ministério',
      'owner'
    );

    assert.equal(rpcCalled, true);
    assert.equal(payloadSent.target_person_journey_id, 'journey-uuid-1');
    assert.ok(payloadSent.review_reason.length >= 5);
  });
});

test('Fase 75.21 — Etapa 3: Bloqueio do Marco Serviço por Ações Pendentes Associadas', async (t) => {
  const fakeJourneyHandler = (table: string) => {
    if (table === 'person_journeys') {
      const builder: any = {
        select: () => builder,
        eq: () => builder,
        maybeSingle: async () => ({
          data: {
            id: 'journey-leonardo',
            person_id: 'leonardo-id',
            church_id: 'church-teste',
            journey_model_id: 'model-teste',
            current_milestone_id: 'service-id',
            status: 'active',
          },
          error: null,
        }),
        single: async () => ({
          data: {
            id: 'journey-leonardo',
            person_id: 'leonardo-id',
            church_id: 'church-teste',
            journey_model_id: 'model-teste',
            current_milestone_id: 'service-id',
            status: 'active',
          },
          error: null,
        }),
        update: () => builder,
      };
      return builder;
    }
    return null;
  };

  await t.test('completeMilestone para Serviço falha se houver ações pendentes atreladas', async () => {
    const mock = createMockSupabase({
      tablesHandler: fakeJourneyHandler,
      rpcHandler: async (name) => {
        if (name === 'complete_journey_milestone') {
          return {
            data: null,
            error: {
              message: 'Não é possível concluir esta etapa enquanto houver próximos passos pendentes vinculados a ela.',
            },
          };
        }
        return { data: null, error: null };
      },
    });
    setMobileSupabaseClient(mock);

    await assert.rejects(
      async () => {
        await journeyService.completeMilestone('journey-leonardo', 'service', 'leader');
      },
      /Não é possível concluir esta etapa enquanto houver próximos passos pendentes/
    );
  });

  await t.test('completeMilestone conclui com sucesso quando não há ações bloqueadoras', async () => {
    let rpcSuccess = false;
    const mock = createMockSupabase({
      tablesHandler: fakeJourneyHandler,
      rpcHandler: async (name) => {
        if (name === 'complete_journey_milestone') {
          rpcSuccess = true;
          return {
            data: {
              success: true,
              milestone_code: 'service',
              progress_percentage: 70.0,
            },
            error: null,
          };
        }
        return { data: null, error: null };
      },
    });
    setMobileSupabaseClient(mock);

    await journeyService.completeMilestone('journey-leonardo', 'service', 'leader');
    assert.equal(rpcSuccess, true);
  });
});

test('Fase 75.21 — Etapa 4: Vínculo Contextual Atômico em Próximos Passos', async (t) => {
  await t.test('createNextStep passa target_milestone_id e target_action_key ao RPC sem herança cega', async () => {
    let capturedParams: any = null;
    const mock = createMockSupabase({
      rpcHandler: async (name, params) => {
        if (name === 'create_manual_next_step' || name === 'create_manual_next_step_v2') {
          capturedParams = params;
          return {
            data: [{ next_step_id: 'ns-atomic-1' }],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    });
    setMobileSupabaseClient(mock);

    await pastoralService.createNextStep({
      churchId: 'church-1',
      personId: 'person-1',
      personName: 'Leonardo Casagrande',
      title: 'Realizar Teste de Dons',
      category: 'discipulado',
      milestoneId: 'milestone-uuid-spiritual-gifts',
      actionKey: 'spiritual_gifts_test',
    });

    assert.ok(capturedParams !== null);
    assert.equal(capturedParams.target_milestone_id, 'milestone-uuid-spiritual-gifts');
    assert.equal(capturedParams.target_action_key, 'spiritual_gifts_test');
    assert.equal(capturedParams.step_title, 'Realizar Teste de Dons');
  });

  await t.test('Ação geral envia target_milestone_id como null', async () => {
    let capturedParams: any = null;
    const mock = createMockSupabase({
      rpcHandler: async (name, params) => {
        if (name === 'create_manual_next_step' || name === 'create_manual_next_step_v2') {
          capturedParams = params;
          return {
            data: [{ next_step_id: 'ns-general-1' }],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    });
    setMobileSupabaseClient(mock);

    await pastoralService.createNextStep({
      churchId: 'church-1',
      personId: 'person-1',
      personName: 'Membro',
      title: 'Visita de Boas-Vindas',
      category: 'integracao',
    });

    assert.ok(capturedParams !== null);
    assert.equal(capturedParams.target_milestone_id, null);
    assert.equal(capturedParams.target_action_key, null);
  });
});

test('Fase 75.21 — Etapa 5: Catálogo dos Marcos da Igreja (10 marcos) na Visão Membro', async (t) => {
  await t.test('getChurchMilestones busca os marcos da igreja ativa ordenados', async () => {
    const mockMilestones = [
      { id: 'm1', internal_key: 'first_contact', display_name: 'Primeiro Contato', position: 1, is_active: true },
      { id: 'm2', internal_key: 'decision', display_name: 'Decisão por Jesus', position: 2, is_active: true },
      { id: 'm3', internal_key: 'baptism', display_name: 'Batismo nas Águas', position: 3, is_active: true },
      { id: 'm4', internal_key: 'life_group', display_name: 'Grupo Life', position: 4, is_active: true },
      { id: 'm5', internal_key: 'discipleship', display_name: 'Discipulado', position: 5, is_active: true },
      { id: 'm6', internal_key: 'spiritual_gifts_test', display_name: 'Teste de Dons', position: 6, is_active: true },
      { id: 'm7', internal_key: 'service', display_name: 'Serviço', position: 7, is_active: true },
      { id: 'm8', internal_key: 'leadership_prep', display_name: 'Preparação de Liderança', position: 8, is_active: true },
      { id: 'm9', internal_key: 'calling_discovery', display_name: 'Descoberta do Chamado', position: 9, is_active: true },
      { id: 'm10', internal_key: 'multiplication', display_name: 'Multiplicação', position: 10, is_active: true },
    ];

    const mock = createMockSupabase({
      tablesHandler: (table) => {
        if (table === 'journey_models') {
          const builder: any = {
            select: () => builder,
            eq: () => builder,
            order: () => builder,
            limit: () => builder,
            maybeSingle: async () => ({
              data: { id: 'model-teste-10', name: 'Trilha Teste Church', description: '10 marcos' },
              error: null,
            }),
          };
          return builder;
        }
        if (table === 'journey_milestones') {
          const builder: any = {
            select: () => builder,
            eq: () => builder,
            order: () => Promise.resolve({ data: mockMilestones, error: null }),
          };
          return builder;
        }
        return null;
      },
    });
    setMobileSupabaseClient(mock);

    const catalog = await journeyService.getChurchMilestones('church-teste');
    assert.equal(catalog.length, 10, 'A igreja Teste Church possui 10 marcos configurados');
    assert.ok(catalog[5].code === 'teste_dons' || (catalog[5].code as string) === 'spiritual_gifts_test');
    assert.equal(catalog[5].title, 'Teste de Dons');
    assert.ok(catalog[9].code === 'multiplicacao' || (catalog[9].code as string) === 'multiplication');
  });
});

test('Fase 75.21 — Etapa 6: Parsing de Data no Formato Brasileiro DD/MM/AAAA', async (t) => {
  await t.test('Converte DD/MM/AAAA corretamente para ISO UTC', () => {
    const brDate = '28/10/2026';
    const match = brDate.match(/^(\d{2})[/.-](\d{2})[/.-](\d{4})$/);
    assert.ok(match !== null);
    const [, day, month, year] = match;
    const isoString = `${year}-${month}-${day}`;
    const parsed = new Date(`${isoString}T23:59:59.000Z`);

    assert.equal(isNaN(parsed.getTime()), false);
    assert.equal(parsed.getUTCFullYear(), 2026);
    assert.equal(parsed.getUTCMonth(), 9); // Outubro = mês 9 (0-indexed)
    assert.equal(parsed.getUTCDate(), 28);
  });

  await t.test('Suporta formato ISO AAAA-MM-DD', () => {
    const isoDate = '2026-10-28';
    const parsed = new Date(`${isoDate}T23:59:59.000Z`);
    assert.equal(isNaN(parsed.getTime()), false);
    assert.equal(parsed.getUTCFullYear(), 2026);
    assert.equal(parsed.getUTCMonth(), 9);
    assert.equal(parsed.getUTCDate(), 28);
  });
});
