import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = "C:\\Projetos\\Meu-Chamado-Codex";
const MIGRATION_PATH = path.join(ROOT, "supabase", "proposed_migrations", "202611080001_configurable_church_journey_milestones.sql");
const RPC_PATH = path.join(ROOT, "supabase", "proposed_rpc", "202611080001_configurable_church_journey_milestones.sql");
const ROLLBACK_PATH = path.join(ROOT, "supabase", "rollback", "202611080001_configurable_church_journey_milestones_rollback.sql");
const SERVICE_PATH = path.join(ROOT, "src", "lib", "journey", "church-journey-service.ts");
const PAINEL_PATH = path.join(ROOT, "src", "app", "painel", "page.tsx");
const PERFIL_PATH = path.join(ROOT, "src", "app", "pessoas", "[id]", "page.tsx");

test("PACOTE 75.73.5 — Auditoria de Pré-Implantação da Jornada Personalizável", async (t) => {
  assert.ok(fs.existsSync(MIGRATION_PATH), "Arquivo de migração deve existir");
  assert.ok(fs.existsSync(RPC_PATH), "Arquivo de RPC deve existir");
  assert.ok(fs.existsSync(ROLLBACK_PATH), "Arquivo de rollback deve existir");
  assert.ok(fs.existsSync(SERVICE_PATH), "Serviço canônico de jornada deve existir");
  assert.ok(fs.existsSync(PAINEL_PATH), "Página do painel deve existir");
  assert.ok(fs.existsSync(PERFIL_PATH), "Página do perfil 360 deve existir");

  const migrationContent = fs.readFileSync(MIGRATION_PATH, "utf-8");
  const rpcContent = fs.readFileSync(RPC_PATH, "utf-8");
  const rollbackContent = fs.readFileSync(ROLLBACK_PATH, "utf-8");
  const painelContent = fs.readFileSync(PAINEL_PATH, "utf-8");
  const perfilContent = fs.readFileSync(PERFIL_PATH, "utf-8");

  await t.test("1. Identidade entre Migração Proposta e RPCs", () => {
    assert.equal(migrationContent, rpcContent, "proposed_migrations e proposed_rpc devem ser 100% idênticos");
  });

  await t.test("2. Todas as 7 Procedures possuem SECURITY DEFINER e search_path restrito", () => {
    const requiredProcedures = [
      "recalculate_church_journeys_progress",
      "create_church_journey_milestone",
      "update_church_journey_milestone",
      "reorder_church_journey_milestones",
      "archive_church_journey_milestone",
      "restore_church_journey_milestone",
      "apply_journey_model_template",
    ];

    for (const proc of requiredProcedures) {
      assert.ok(
        migrationContent.includes(`FUNCTION public.${proc}`),
        `Migração deve definir a procedure ${proc}`
      );
    }

    const secDefinerCount = (migrationContent.match(/SECURITY DEFINER/g) || []).length;
    assert.equal(secDefinerCount, 7, "Exatamente 7 procedures devem ser SECURITY DEFINER");

    const searchPathCount = (migrationContent.match(/SET search_path = public, pg_temp/g) || []).length;
    assert.equal(searchPathCount, 7, "Exatamente 7 procedures devem conter search_path = public, pg_temp");
  });

  await t.test("3. Privilégios EXECUTE mínimos (Sem acesso público ou anônimo)", () => {
    const requiredProcedures = [
      "recalculate_church_journeys_progress",
      "create_church_journey_milestone",
      "update_church_journey_milestone",
      "reorder_church_journey_milestones",
      "archive_church_journey_milestone",
      "restore_church_journey_milestone",
      "apply_journey_model_template",
    ];

    for (const proc of requiredProcedures) {
      assert.ok(
        migrationContent.includes(`REVOKE ALL ON FUNCTION public.${proc}`),
        `Deve revogar privilégios de PUBLIC para ${proc}`
      );
      assert.ok(
        migrationContent.includes(`GRANT EXECUTE ON FUNCTION public.${proc}`) &&
        migrationContent.includes("TO authenticated, service_role"),
        `Deve conceder EXECUTE apenas a authenticated e service_role para ${proc}`
      );
    }
  });

  await t.test("4. Ajuste de Nomenclatura no Dashboard e Perfil (Etapa 4)", () => {
    assert.ok(
      painelContent.includes("progresso médio da Jornada"),
      "Dashboard deve exibir 'progresso médio da Jornada'"
    );
    assert.ok(
      painelContent.includes("Etapas administrativas e formativas"),
      "Dashboard deve conter explicação de etapas formativas e administrativas"
    );
    assert.ok(
      perfilContent.includes("Progresso da Jornada Ministerial"),
      "Perfil 360° deve exibir 'Progresso da Jornada Ministerial'"
    );
    assert.ok(
      perfilContent.includes("não uma avaliação da espiritualidade da pessoa"),
      "Perfil 360° deve conter aviso de que não é uma avaliação espiritual da pessoa"
    );
  });

  await t.test("5. Reversibilidade e Segurança do Rollback", () => {
    assert.ok(
      rollbackContent.includes("DROP FUNCTION IF EXISTS public.create_church_journey_milestone"),
      "Rollback deve dropar as funções criadas"
    );
    assert.ok(
      rollbackContent.includes("DROP COLUMN IF EXISTS is_archived"),
      "Rollback deve dropar colunas criadas"
    );
    assert.ok(
      rollbackContent.includes("ROW_NUMBER() OVER (PARTITION BY journey_model_id"),
      "Rollback deve reatribuir posições únicas sequenciais antes de restaurar a constraint rígida"
    );
    assert.ok(
      rollbackContent.includes("ADD CONSTRAINT journey_milestones_position_unique"),
      "Rollback deve restaurar a constraint original de unicidade ordinal"
    );
  });
});
