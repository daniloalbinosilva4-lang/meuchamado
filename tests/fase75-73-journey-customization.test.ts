import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = "C:\\Projetos\\Meu-Chamado-Codex";
const MIGRATION_PATH = path.join(
  ROOT,
  "supabase",
  "proposed_migrations",
  "202611080001_configurable_church_journey_milestones.sql"
);
const ROLLBACK_PATH = path.join(
  ROOT,
  "supabase",
  "rollback",
  "202611080001_configurable_church_journey_milestones_rollback.sql"
);

test("PACOTE 75.73.2 — Fundação da Jornada Personalizável: Auditoria de Migração, RPCs e Rollback", async (t) => {
  assert.ok(fs.existsSync(MIGRATION_PATH), "Arquivo de migração proposto deve existir");
  assert.ok(fs.existsSync(ROLLBACK_PATH), "Arquivo de rollback correspondente deve existir");

  const migrationSql = fs.readFileSync(MIGRATION_PATH, "utf-8");
  const rollbackSql = fs.readFileSync(ROLLBACK_PATH, "utf-8");

  await t.test("1. Integridade Transacional e Segurança Básica", () => {
    assert.ok(migrationSql.includes("BEGIN;"), "Migração deve conter BEGIN;");
    assert.ok(migrationSql.includes("COMMIT;"), "Migração deve conter COMMIT;");

    assert.ok(rollbackSql.includes("BEGIN;"), "Rollback deve conter BEGIN;");
    assert.ok(rollbackSql.includes("COMMIT;"), "Rollback deve conter COMMIT;");
  });

  await t.test("2. Evolução de Schema: Colunas e Constraints em journey_milestones", () => {
    // Colunas novas
    assert.ok(
      migrationSql.includes("is_archived BOOLEAN NOT NULL DEFAULT false"),
      "Deve adicionar coluna is_archived com default false"
    );
    assert.ok(
      migrationSql.includes("archived_at TIMESTAMPTZ NULL"),
      "Deve adicionar coluna archived_at"
    );
    assert.ok(
      migrationSql.includes("is_custom BOOLEAN NOT NULL DEFAULT false"),
      "Deve adicionar coluna is_custom"
    );
    assert.ok(
      migrationSql.includes("completion_type TEXT NOT NULL DEFAULT 'manual'"),
      "Deve adicionar coluna completion_type"
    );
    assert.ok(
      migrationSql.includes("estimated_days INTEGER NULL"),
      "Deve adicionar coluna estimated_days"
    );

    // Constraints de validação
    assert.ok(
      migrationSql.includes("journey_milestones_completion_type_check"),
      "Deve definir constraint de validação para completion_type"
    );
    assert.ok(
      migrationSql.includes("'manual', 'spiritual_gifts_test', 'course_completion', 'event_attendance'"),
      "Tipos de conclusão devem ser estritamente definidos"
    );
    assert.ok(
      migrationSql.includes("journey_milestones_estimated_days_check"),
      "Deve validar estimated_days entre 1 e 3650 dias"
    );

    // Ajuste de constraints para Soft Archive
    assert.ok(
      migrationSql.includes("DROP CONSTRAINT IF EXISTS journey_milestones_position_unique"),
      "Deve remover unicidade rígida antiga de position para suportar soft archive"
    );
    assert.ok(
      migrationSql.includes("DROP CONSTRAINT IF EXISTS journey_milestones_key_unique"),
      "Deve remover unicidade rígida antiga de key para suportar soft archive"
    );
    assert.ok(
      migrationSql.includes("CHECK (is_archived = true OR position > 0)"),
      "Position deve aceitar 0 para marcos arquivados"
    );

    // Índices parciais de unicidade ativa
    assert.ok(
      migrationSql.includes("uq_journey_milestones_active_key"),
      "Deve criar índice de unicidade ativa para internal_key"
    );
    assert.ok(
      migrationSql.includes("WHERE (is_archived = false)"),
      "Índices de unicidade devem filtrar estritamente WHERE is_archived = false"
    );
    assert.ok(
      migrationSql.includes("uq_journey_milestones_active_position"),
      "Deve criar índice de unicidade ativa para position"
    );
  });

  await t.test("3. Catálogo de Tipos de Eventos de Auditoria (journey_event_types)", () => {
    assert.ok(
      migrationSql.includes("journey_milestone_created"),
      "Deve registrar tipo de evento journey_milestone_created"
    );
    assert.ok(
      migrationSql.includes("journey_milestone_updated"),
      "Deve registrar tipo de evento journey_milestone_updated"
    );
    assert.ok(
      migrationSql.includes("journey_milestone_reordered"),
      "Deve registrar tipo de evento journey_milestone_reordered"
    );
    assert.ok(
      migrationSql.includes("journey_milestone_archived"),
      "Deve registrar tipo de evento journey_milestone_archived"
    );
    assert.ok(
      migrationSql.includes("journey_milestone_restored"),
      "Deve registrar tipo de evento journey_milestone_restored"
    );
    assert.ok(
      migrationSql.includes("journey_template_applied"),
      "Deve registrar tipo de evento journey_template_applied"
    );
    assert.ok(
      migrationSql.includes("ON CONFLICT (internal_key) WHERE (church_id IS NULL)"),
      "Tipos de eventos de sistema devem ser idempotentes sem colisão"
    );
  });

  await t.test("4. Procedure Auxiliar: recalculate_church_journeys_progress", () => {
    assert.ok(
      migrationSql.includes("CREATE OR REPLACE FUNCTION public.recalculate_church_journeys_progress"),
      "Deve criar recalculate_church_journeys_progress"
    );
    assert.ok(
      migrationSql.includes("SECURITY DEFINER"),
      "recalculate_church_journeys_progress deve ser SECURITY DEFINER"
    );
    assert.ok(
      migrationSql.includes("SET search_path = public, pg_temp"),
      "recalculate_church_journeys_progress deve ter search_path seguro"
    );
    assert.ok(
      migrationSql.includes("is_required = true") && migrationSql.includes("is_archived = false"),
      "Cálculo deve considerar apenas etapas obrigatórias ativas"
    );
    assert.ok(
      migrationSql.includes("v_total_required IS NULL OR v_total_required = 0"),
      "Deve tratar explicitamente o caso de 0 etapas obrigatórias sem divisão por zero"
    );
    assert.ok(
      migrationSql.includes("progress_percent = 0.00"),
      "Quando não houver etapas obrigatórias, define 0.00% e não 100%"
    );
    assert.ok(
      migrationSql.includes("least(coalesce(pc.completed_required_count, 0), v_total_required)::numeric / v_total_required::numeric) * 100.00"),
      "Fórmula matemática oficial deve respeitar teto de 100%"
    );
  });

  await t.test("5. Procedure: create_church_journey_milestone", () => {
    assert.ok(
      migrationSql.includes("CREATE OR REPLACE FUNCTION public.create_church_journey_milestone"),
      "Deve definir create_church_journey_milestone"
    );
    assert.ok(
      migrationSql.includes("public.has_church_role(p_church_id, ARRAY['owner', 'administrator', 'pastor'])"),
      "Deve exigir liderança sênior (owner, administrator, pastor)"
    );
    assert.ok(
      migrationSql.includes("FOR UPDATE"),
      "Deve aplicar Row Lock no modelo de jornada"
    );
    assert.ok(
      migrationSql.includes("p_completion_type = 'spiritual_gifts_test'"),
      "Deve conter guarda para conclusão de dons"
    );
    assert.ok(
      migrationSql.includes("position = position + 1"),
      "Deve deslocar posições subsequentes ao inserir etapa no meio da trilha"
    );
    assert.ok(
      migrationSql.includes("PERFORM public.recalculate_church_journeys_progress(p_church_id, v_model_id);"),
      "Deve acionar recálculo de progresso se o marco for obrigatório"
    );
  });

  await t.test("6. Procedure: update_church_journey_milestone", () => {
    assert.ok(
      migrationSql.includes("CREATE OR REPLACE FUNCTION public.update_church_journey_milestone"),
      "Deve definir update_church_journey_milestone"
    );
    assert.ok(
      migrationSql.includes("FOR UPDATE OF jm"),
      "Deve aplicar Row Lock na etapa editada"
    );
    assert.ok(
      migrationSql.includes("v_required_changed"),
      "Deve detectar alteração de obrigatoriedade"
    );
    assert.ok(
      migrationSql.includes("PERFORM public.recalculate_church_journeys_progress"),
      "Deve recalcular progresso se a obrigatoriedade for modificada"
    );
  });

  await t.test("7. Procedure: reorder_church_journey_milestones", () => {
    assert.ok(
      migrationSql.includes("CREATE OR REPLACE FUNCTION public.reorder_church_journey_milestones"),
      "Deve definir reorder_church_journey_milestones"
    );
    assert.ok(
      migrationSql.includes("position = -1 * (position + 1000)"),
      "Deve usar deslocamento temporário para evitar conflito na constraint de unicidade"
    );
    assert.ok(
      migrationSql.includes("v_expected_count <> v_given_count"),
      "Deve validar contagem completa de etapas ativas do modelo"
    );
  });

  await t.test("8. Procedure: archive_church_journey_milestone (Soft Archive)", () => {
    assert.ok(
      migrationSql.includes("CREATE OR REPLACE FUNCTION public.archive_church_journey_milestone"),
      "Deve definir archive_church_journey_milestone"
    );
    assert.ok(
      migrationSql.includes("v_active_count <= 1"),
      "Não deve permitir arquivar a última etapa ativa da jornada"
    );
    assert.ok(
      migrationSql.includes("is_archived = true") &&
      migrationSql.includes("is_active = false") &&
      migrationSql.includes("position = 0"),
      "Arquivamento deve ser estritamente lógico, zerando a posição ordinal"
    );
    assert.ok(
      !migrationSql.includes("DELETE FROM public.person_journey_milestones"),
      "Soft archive JAMAIS pode deletar registros históricos de conclusão"
    );
    assert.ok(
      !migrationSql.includes("DELETE FROM public.results"),
      "Soft archive JAMAIS pode deletar resultados de testes de dons"
    );
  });

  await t.test("9. Procedure: restore_church_journey_milestone", () => {
    assert.ok(
      migrationSql.includes("CREATE OR REPLACE FUNCTION public.restore_church_journey_milestone"),
      "Deve definir restore_church_journey_milestone"
    );
    assert.ok(
      migrationSql.includes("is_archived = true"),
      "Deve localizar etapa arquivada pertencente à igreja"
    );
    assert.ok(
      migrationSql.includes("coalesce(max(position), 0) + 1"),
      "Etapa restaurada deve assumir o final da sequência ativa"
    );
    assert.ok(
      migrationSql.includes("is_archived = false") &&
      migrationSql.includes("is_active = true") &&
      migrationSql.includes("archived_at = NULL"),
      "Deve reativar e limpar timestamp de arquivamento"
    );
  });

  await t.test("10. Procedure: apply_journey_model_template", () => {
    assert.ok(
      migrationSql.includes("CREATE OR REPLACE FUNCTION public.apply_journey_model_template"),
      "Deve definir apply_journey_model_template"
    );
    assert.ok(
      migrationSql.includes("public.has_church_role(p_church_id, ARRAY['owner', 'administrator'])"),
      "Aplicação de templates deve ser restrita a Owner e Admin"
    );
    assert.ok(
      migrationSql.includes("'padrao_nacional'") &&
      migrationSql.includes("'paz_church'") &&
      migrationSql.includes("'quadrangular'"),
      "Deve suportar os 3 templates denominacionais especificados"
    );
    assert.ok(
      migrationSql.includes("is_archived = true") && migrationSql.includes("position = 0"),
      "Template deve arquivar com segurança etapas anteriores sem perda de dados históricos"
    );
    assert.ok(
      migrationSql.includes("completion_type") && migrationSql.includes("'spiritual_gifts_test'"),
      "Marco de Dons no template deve ser criado com completion_type espiritual_gifts_test protegido"
    );
  });

  await t.test("11. Privilégios e Concessões EXECUTE Mínimas", () => {
    assert.ok(
      migrationSql.includes("REVOKE ALL ON FUNCTION public.create_church_journey_milestone") &&
      migrationSql.includes("GRANT EXECUTE ON FUNCTION public.create_church_journey_milestone"),
      "create_church_journey_milestone deve ter permissões mínimas"
    );
    assert.ok(
      migrationSql.includes("REVOKE ALL ON FUNCTION public.apply_journey_model_template") &&
      migrationSql.includes("GRANT EXECUTE ON FUNCTION public.apply_journey_model_template"),
      "apply_journey_model_template deve ter permissões mínimas"
    );
    assert.ok(
      !migrationSql.includes("GRANT EXECUTE ON FUNCTION public.create_church_journey_milestone TO anon"),
      "Anon NÃO deve ter permissão de execução nas RPCs da jornada"
    );
  });

  await t.test("12. Integridade e Reversibilidade do Rollback", () => {
    assert.ok(
      rollbackSql.includes("DROP FUNCTION IF EXISTS public.apply_journey_model_template"),
      "Rollback deve dropar apply_journey_model_template"
    );
    assert.ok(
      rollbackSql.includes("DROP FUNCTION IF EXISTS public.create_church_journey_milestone"),
      "Rollback deve dropar create_church_journey_milestone"
    );
    assert.ok(
      rollbackSql.includes("DROP INDEX IF EXISTS public.uq_journey_milestones_active_key"),
      "Rollback deve dropar índices parciais novos"
    );
    assert.ok(
      rollbackSql.includes("DROP COLUMN IF EXISTS is_archived"),
      "Rollback deve dropar coluna is_archived"
    );
    assert.ok(
      rollbackSql.includes("DROP COLUMN IF EXISTS completion_type"),
      "Rollback deve dropar coluna completion_type"
    );
  });

  await t.test("13. Simulação Algorítmica da Regra Central de Progresso Individual", () => {
    // Função canônica espelhada da RPC recalculate_church_journeys_progress
    function calculateJourneyProgress(
      activeMilestones: Array<{ id: string; is_required: boolean; is_archived: boolean }>,
      completedMilestoneIds: string[]
    ): { progress_percent: number; status: string } {
      const activeRequired = activeMilestones.filter((m) => m.is_required && !m.is_archived);
      const totalRequired = activeRequired.length;

      if (totalRequired === 0) {
        return { progress_percent: 0.0, status: "not_configured" };
      }

      const activeRequiredIds = new Set(activeRequired.map((m) => m.id));
      const completedRequiredCount = completedMilestoneIds.filter((id) => activeRequiredIds.has(id)).length;

      const progress_percent = Math.round(((Math.min(completedRequiredCount, totalRequired) / totalRequired) * 100) * 100) / 100;
      const status = completedRequiredCount >= totalRequired ? "completed" : "active";

      return { progress_percent, status };
    }

    // Cenário A: Igreja sem etapas obrigatórias ativas -> Deve retornar 0.00% e não 100% (evita divisão por zero)
    const resA = calculateJourneyProgress([], []);
    assert.strictEqual(resA.progress_percent, 0.0);
    assert.strictEqual(resA.status, "not_configured");

    // Cenário B: Trilha de 10 etapas obrigatórias, 6 concluídas -> 60.00%
    const milestones10 = Array.from({ length: 10 }, (_, i) => ({
      id: `m-${i + 1}`,
      is_required: true,
      is_archived: false,
    }));
    const resB = calculateJourneyProgress(milestones10, ["m-1", "m-2", "m-3", "m-4", "m-5", "m-6"]);
    assert.strictEqual(resB.progress_percent, 60.0);
    assert.strictEqual(resB.status, "active");

    // Cenário C: Trilha com etapas opcionais.
    // 8 obrigatórias e 2 opcionais (total 10). Membro concluiu 4 obrigatórias e 2 opcionais.
    // Denominador = 8 (as opcionais não compõem o denominador). Numerador = 4. Progresso = 50.00%
    const milestonesWithOptional = [
      ...Array.from({ length: 8 }, (_, i) => ({ id: `req-${i + 1}`, is_required: true, is_archived: false })),
      { id: "opt-1", is_required: false, is_archived: false },
      { id: "opt-2", is_required: false, is_archived: false },
    ];
    const resC = calculateJourneyProgress(milestonesWithOptional, ["req-1", "req-2", "req-3", "req-4", "opt-1", "opt-2"]);
    assert.strictEqual(resC.progress_percent, 50.0);
    assert.strictEqual(resC.status, "active");

    // Cenário D: Arquivamento de etapa.
    // Membro havia concluído uma etapa que posteriormente foi arquivada logicamente.
    // Etapa arquivada sai do denominador ativo. O histórico permanece registrado,
    // mas o progresso da jornada ativa se ajusta às etapas restantes.
    const milestonesAfterArchive = [
      { id: "m-1", is_required: true, is_archived: false },
      { id: "m-2", is_required: true, is_archived: true }, // arquivada
      { id: "m-3", is_required: true, is_archived: false },
    ];
    // Membro concluiu m-1 e a arquivada m-2:
    const resD = calculateJourneyProgress(milestonesAfterArchive, ["m-1", "m-2"]);
    // Denominador ativo = 2 (m-1, m-3). Numerador ativo = 1 (m-1). Progresso = 50.00%
    assert.strictEqual(resD.progress_percent, 50.0);

    // Cenário E: Conclusão total de todas as etapas obrigatórias -> 100.00% e status 'completed'
    const resE = calculateJourneyProgress(milestonesAfterArchive, ["m-1", "m-3"]);
    assert.strictEqual(resE.progress_percent, 100.0);
    assert.strictEqual(resE.status, "completed");
  });

  await t.test("14. Regras de Isolamento Multi-tenant e Proteção de Concorrência", () => {
    // Checagem estrita de parâmetros nas procedures
    assert.ok(
      migrationSql.includes("WHERE jm.id = p_milestone_id") &&
      migrationSql.includes("AND m.church_id = p_church_id"),
      "Todas as operações de atualização/arquivamento devem verificar se o marco pertence à igreja chamadora"
    );
    assert.ok(
      migrationSql.includes("FOR UPDATE"),
      "Row locks com FOR UPDATE devem ser aplicados para proteção de integridade transacional concorrente"
    );
    assert.ok(
      migrationSql.includes("SET version = version + 1"),
      "Toda alteração estrutural no modelo deve incrementar version para controle otimista de concorrência"
    );
  });
});
