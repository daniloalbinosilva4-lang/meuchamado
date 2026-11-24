import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = path.resolve(__dirname, "..");
const MIGRATION_PATH = path.join(
  ROOT,
  "supabase",
  "proposed_migrations",
  "202610240002_upgrade_teste_church_journey_to_9_milestones.sql"
);
const ROLLBACK_PATH = path.join(
  ROOT,
  "supabase",
  "rollback",
  "202610240002_upgrade_teste_church_journey_to_9_milestones_rollback.sql"
);

test("ITEM 1 & 9: Validação Estática e Isolamento Multi-Tenant do SQL", () => {
  assert.ok(fs.existsSync(MIGRATION_PATH), "Arquivo de migração deve existir");
  assert.ok(fs.existsSync(ROLLBACK_PATH), "Arquivo de rollback deve existir");

  const migrationSql = fs.readFileSync(MIGRATION_PATH, "utf8");
  const rollbackSql = fs.readFileSync(ROLLBACK_PATH, "utf8");

  // Transação Atômica
  assert.match(migrationSql, /^\s*BEGIN;/m, "Migração deve iniciar com BEGIN;");
  assert.match(migrationSql, /COMMIT;\s*$/m, "Migração deve finalizar com COMMIT;");
  assert.match(rollbackSql, /^\s*BEGIN;/m, "Rollback deve iniciar com BEGIN;");
  assert.match(rollbackSql, /COMMIT;\s*$/m, "Rollback deve finalizar com COMMIT;");

  // Isolamento estrito à Teste Church
  const targetId = "91b66075-0300-461f-a731-4f2f337f8332";
  assert.ok(
    migrationSql.includes(targetId),
    "Migração deve conter o ID exclusivo da Teste Church"
  );
  assert.ok(
    rollbackSql.includes(targetId),
    "Rollback deve conter o ID exclusivo da Teste Church"
  );

  // Proibição de menção a outras igrejas ou produção
  const prodChurchId = "tzhtvtgzxlfdmeupcgpg";
  assert.ok(!migrationSql.includes(prodChurchId), "Não deve conter referência à produção");
  assert.ok(!rollbackSql.includes(prodChurchId), "Não deve conter referência à produção");
});

test("ITEM 2, 3, 4, 5, 6: Simulação de Estados, Constraints e Idempotência", () => {
  type Milestone = {
    id: string;
    journey_model_id: string;
    internal_key: string;
    display_name: string;
    position: number;
    is_active: boolean;
    created_at: string;
  };

  type PersonMilestone = {
    id: string;
    person_journey_id: string;
    milestone_id: string;
    status: string;
    started_at: string | null;
    completed_at: string | null;
  };

  type PersonJourney = {
    id: string;
    church_id: string;
    person_id: string;
    journey_model_id: string;
    current_milestone_id: string | null;
    progress_percent: number;
  };

  const TESTE_CHURCH_ID = "91b66075-0300-461f-a731-4f2f337f8332";
  const TESTE_MODEL_ID = "c3199f52-d3d7-45b6-889c-c0643d92df38";
  const OTHER_CHURCH_ID = "00000000-0000-0000-0000-000000000002";
  const OTHER_MODEL_ID = "00000000-0000-0000-0000-000000000003";

  // Estado Inicial: Teste Church com 6 marcos legados
  const milestones: Milestone[] = [
    { id: "m_int", journey_model_id: TESTE_MODEL_ID, internal_key: "integration", display_name: "Integração", position: 1, is_active: true, created_at: "2026-09-01" },
    { id: "m_lif", journey_model_id: TESTE_MODEL_ID, internal_key: "community_life", display_name: "Life", position: 2, is_active: true, created_at: "2026-09-01" },
    { id: "m_bat", journey_model_id: TESTE_MODEL_ID, internal_key: "baptism", display_name: "Batismo", position: 3, is_active: true, created_at: "2026-09-01" },
    { id: "m_grw", journey_model_id: TESTE_MODEL_ID, internal_key: "growth", display_name: "Crescimento", position: 4, is_active: true, created_at: "2026-09-01" },
    { id: "m_srv", journey_model_id: TESTE_MODEL_ID, internal_key: "service", display_name: "Serviço", position: 5, is_active: true, created_at: "2026-09-01" },
    { id: "m_lid", journey_model_id: TESTE_MODEL_ID, internal_key: "leadership", display_name: "Liderança", position: 6, is_active: true, created_at: "2026-09-01" },

    // Outra igreja com seus próprios marcos
    { id: "oth_1", journey_model_id: OTHER_MODEL_ID, internal_key: "integration", display_name: "Integração", position: 1, is_active: true, created_at: "2026-09-01" },
    { id: "oth_2", journey_model_id: OTHER_MODEL_ID, internal_key: "leadership", display_name: "Liderança", position: 2, is_active: true, created_at: "2026-09-01" },
  ];

  // Leonardo Casagrande com 4 concluídos de 6 (66.67%)
  const LEONARDO_JOURNEY_ID = "8c84fa67-e56f-4e89-98de-aaeadc98dfcb";
  const personJourneys: PersonJourney[] = [
    {
      id: LEONARDO_JOURNEY_ID,
      church_id: TESTE_CHURCH_ID,
      person_id: "9c9aa311-4612-4186-899b-8321857f0f05",
      journey_model_id: TESTE_MODEL_ID,
      current_milestone_id: "m_srv",
      progress_percent: 66.67,
    },
    {
      id: "oth_pj_1",
      church_id: OTHER_CHURCH_ID,
      person_id: "oth_person",
      journey_model_id: OTHER_MODEL_ID,
      current_milestone_id: "oth_1",
      progress_percent: 50.00,
    },
  ];

  const personMilestones: PersonMilestone[] = [
    { id: "pm_1", person_journey_id: LEONARDO_JOURNEY_ID, milestone_id: "m_int", status: "completed", started_at: "2026-10-19", completed_at: "2026-10-19" },
    { id: "pm_2", person_journey_id: LEONARDO_JOURNEY_ID, milestone_id: "m_lif", status: "completed", started_at: "2026-10-19", completed_at: "2026-10-19" },
    { id: "pm_3", person_journey_id: LEONARDO_JOURNEY_ID, milestone_id: "m_bat", status: "completed", started_at: "2026-10-21", completed_at: "2026-10-21" },
    { id: "pm_4", person_journey_id: LEONARDO_JOURNEY_ID, milestone_id: "m_grw", status: "completed", started_at: "2026-10-22", completed_at: "2026-10-22" },
    { id: "pm_5", person_journey_id: LEONARDO_JOURNEY_ID, milestone_id: "m_srv", status: "in_progress", started_at: "2026-10-23", completed_at: null },
    { id: "pm_6", person_journey_id: LEONARDO_JOURNEY_ID, milestone_id: "m_lid", status: "pending", started_at: null, completed_at: null },

    { id: "pm_oth_1", person_journey_id: "oth_pj_1", milestone_id: "oth_1", status: "completed", started_at: "2026-10-01", completed_at: "2026-10-02" },
    { id: "pm_oth_2", person_journey_id: "oth_pj_1", milestone_id: "oth_2", status: "pending", started_at: null, completed_at: null },
  ];

  // Helper de validação de constraints
  function assertConstraints() {
    // Unique (journey_model_id, position)
    const posMap = new Map<string, Set<number>>();
    for (const m of milestones) {
      assert.ok(m.position > 0, `Position deve ser > 0: ${m.position}`);
      if (!posMap.has(m.journey_model_id)) {
        posMap.set(m.journey_model_id, new Set());
      }
      const set = posMap.get(m.journey_model_id)!;
      assert.ok(!set.has(m.position), `Colisão de posição detectada: model ${m.journey_model_id}, pos ${m.position}`);
      set.add(m.position);
    }

    // Unique (person_journey_id, milestone_id)
    const pmSet = new Set<string>();
    for (const pm of personMilestones) {
      const key = `${pm.person_journey_id}:${pm.milestone_id}`;
      assert.ok(!pmSet.has(key), `Colisão em person_journey_milestones: ${key}`);
      pmSet.add(key);
    }
  }

  assertConstraints();

  // Função simuladora do SQL de Migração
  function executeMigration() {
    // 1. Shift temporário +100
    for (const m of milestones) {
      if (m.journey_model_id === TESTE_MODEL_ID) {
        m.position += 100;
      }
    }

    // 2. Reposicionar existentes
    const posUpdates: Record<string, number> = {
      integration: 2,
      community_life: 3,
      baptism: 4,
      growth: 5,
      service: 7,
      leadership: 8,
    };
    for (const m of milestones) {
      if (m.journey_model_id === TESTE_MODEL_ID && posUpdates[m.internal_key]) {
        m.position = posUpdates[m.internal_key];
      }
    }

    // 3. Inserir ou atualizar os 3 novos marcos
    const newMilestonesDef = [
      { key: "first_contact", name: "Primeiro Contato", pos: 1 },
      { key: "calling_discovery", name: "Descoberta do Chamado", pos: 6 },
      { key: "multiplication", name: "Multiplicação", pos: 9 },
    ];

    const insertedIds: string[] = [];
    for (const def of newMilestonesDef) {
      const existing = milestones.find(
        (m) => m.journey_model_id === TESTE_MODEL_ID && m.internal_key === def.key
      );
      if (!existing) {
        const newId = `new_${def.key}`;
        milestones.push({
          id: newId,
          journey_model_id: TESTE_MODEL_ID,
          internal_key: def.key,
          display_name: def.name,
          position: def.pos,
          is_active: true,
          created_at: new Date().toISOString(),
        });
        insertedIds.push(newId);
      } else {
        existing.position = def.pos;
        existing.is_active = true;
        insertedIds.push(existing.id);
      }
    }

    // 4. Inserir pendentes em person_journey_milestones (ON CONFLICT DO NOTHING)
    for (const pj of personJourneys.filter((p) => p.church_id === TESTE_CHURCH_ID && p.journey_model_id === TESTE_MODEL_ID)) {
      for (const mId of insertedIds) {
        const already = personMilestones.find(
          (pm) => pm.person_journey_id === pj.id && pm.milestone_id === mId
        );
        if (!already) {
          personMilestones.push({
            id: `pm_${pj.id}_${mId}`,
            person_journey_id: pj.id,
            milestone_id: mId,
            status: "pending",
            started_at: null,
            completed_at: null,
          });
        }
      }

      // 5. Recalcular progresso
      const activeMilestones = milestones.filter(
        (m) => m.journey_model_id === TESTE_MODEL_ID && m.is_active
      );
      const completed = personMilestones.filter(
        (pm) => pm.person_journey_id === pj.id && pm.status === "completed"
      );
      pj.progress_percent = Number(
        ((completed.length / activeMilestones.length) * 100).toFixed(2)
      );
    }

    assertConstraints();
  }

  // --- EXECUÇÃO 1 DA MIGRAÇÃO ---
  executeMigration();

  // Verificações Pós-Migração 1
  const testeMilestones = milestones
    .filter((m) => m.journey_model_id === TESTE_MODEL_ID)
    .sort((a, b) => a.position - b.position);
  assert.equal(testeMilestones.length, 9, "Teste Church deve ter exatamente 9 marcos");
  assert.deepEqual(
    testeMilestones.map((m) => m.position),
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
    "Posições devem ser exatamente de 1 a 9 sequenciais"
  );

  // Outra igreja 100% inalterada
  const otherMilestones = milestones.filter((m) => m.journey_model_id === OTHER_MODEL_ID);
  assert.equal(otherMilestones.length, 2, "Outra igreja não deve ser alterada");

  // Leonardo Casagrande
  const leonardoPj = personJourneys.find((p) => p.id === LEONARDO_JOURNEY_ID)!;
  assert.equal(leonardoPj.progress_percent, 44.44, "Progresso de Leonardo deve ser exatamente 44.44% (4/9)");
  assert.equal(leonardoPj.current_milestone_id, "m_srv", "current_milestone_id deve ser preservado");

  // Verificar status dos 3 novos marcos de Leonardo
  const newKeys = ["first_contact", "calling_discovery", "multiplication"];
  for (const k of newKeys) {
    const m = milestones.find((m) => m.journey_model_id === TESTE_MODEL_ID && m.internal_key === k)!;
    const pm = personMilestones.find((p) => p.person_journey_id === LEONARDO_JOURNEY_ID && p.milestone_id === m.id)!;
    assert.equal(pm.status, "pending", `${k} deve estar estritamente como 'pending'`);
    assert.equal(pm.completed_at, null, `${k} não deve ter data de conclusão`);
  }

  // --- EXECUÇÃO 2 DA MIGRAÇÃO (TESTE DE IDEMPOTÊNCIA) ---
  executeMigration();

  const testeMilestones2 = milestones.filter((m) => m.journey_model_id === TESTE_MODEL_ID);
  assert.equal(testeMilestones2.length, 9, "Segunda execução não deve duplicar marcos");
  assert.equal(leonardoPj.progress_percent, 44.44, "Progresso permanece 44.44%");

  // --- SIMULAÇÃO DE INTERAÇÃO DO USUÁRIO APÓS MIGRAÇÃO ---
  // Usuário inicia 'descoberta_chamado' e define como marco atual
  const cdMilestone = milestones.find((m) => m.internal_key === "calling_discovery")!;
  leonardoPj.current_milestone_id = cdMilestone.id;

  // --- EXECUÇÃO DO ROLLBACK ---
  function executeRollback() {
    const intMilestone = milestones.find((m) => m.journey_model_id === TESTE_MODEL_ID && m.internal_key === "integration")!;

    // Redireciona current_milestone_id caso aponte para um dos novos
    const targetKeys = ["first_contact", "calling_discovery", "multiplication"];
    const targetIds = milestones
      .filter((m) => m.journey_model_id === TESTE_MODEL_ID && targetKeys.includes(m.internal_key))
      .map((m) => m.id);

    for (const pj of personJourneys.filter((p) => p.church_id === TESTE_CHURCH_ID && p.journey_model_id === TESTE_MODEL_ID)) {
      if (pj.current_milestone_id && targetIds.includes(pj.current_milestone_id)) {
        pj.current_milestone_id = intMilestone.id;
      }
    }

    // 1. Remover de person_journey_milestones
    for (let i = personMilestones.length - 1; i >= 0; i--) {
      if (targetIds.includes(personMilestones[i].milestone_id)) {
        personMilestones.splice(i, 1);
      }
    }

    // 2. Remover de journey_milestones
    for (let i = milestones.length - 1; i >= 0; i--) {
      if (targetIds.includes(milestones[i].id)) {
        milestones.splice(i, 1);
      }
    }

    // 3. Shift temporário +100
    for (const m of milestones) {
      if (m.journey_model_id === TESTE_MODEL_ID) {
        m.position += 100;
      }
    }

    // Restaurar posições legadas 1 a 6
    const legacyPositions: Record<string, number> = {
      integration: 1,
      community_life: 2,
      baptism: 3,
      growth: 4,
      service: 5,
      leadership: 6,
    };
    for (const m of milestones) {
      if (m.journey_model_id === TESTE_MODEL_ID && legacyPositions[m.internal_key]) {
        m.position = legacyPositions[m.internal_key];
      }
    }

    // 4. Recalcular progresso
    for (const pj of personJourneys.filter((p) => p.church_id === TESTE_CHURCH_ID && p.journey_model_id === TESTE_MODEL_ID)) {
      const active = milestones.filter((m) => m.journey_model_id === TESTE_MODEL_ID && m.is_active);
      const completed = personMilestones.filter((pm) => pm.person_journey_id === pj.id && pm.status === "completed");
      pj.progress_percent = Number(((completed.length / active.length) * 100).toFixed(2));
    }

    assertConstraints();
  }

  executeRollback();

  // Verificações Pós-Rollback
  const rollbackMilestones = milestones
    .filter((m) => m.journey_model_id === TESTE_MODEL_ID)
    .sort((a, b) => a.position - b.position);
  assert.equal(rollbackMilestones.length, 6, "Rollback deve retornar exatamente a 6 marcos");
  assert.deepEqual(
    rollbackMilestones.map((m) => m.position),
    [1, 2, 3, 4, 5, 6],
    "Posições devem voltar a ser 1 a 6"
  );
  assert.equal(leonardoPj.progress_percent, 66.67, "Progresso de Leonardo deve voltar a ser 66.67% (4/6)");
  assert.equal(leonardoPj.current_milestone_id, "m_int", "current_milestone_id que apontava para novo marco foi redirecionado com segurança para integration");
});
