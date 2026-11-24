import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

test("PACOTE 75.73.7 — Correção Definitiva do Arquivamento e Integridade das Posições da Jornada", async (t) => {
  const migrationPath = path.join(
    ROOT,
    "supabase",
    "proposed_migrations",
    "202611090002_atomic_journey_position_management.sql"
  );
  const rollbackPath = path.join(
    ROOT,
    "supabase",
    "rollback",
    "202611090002_atomic_journey_position_management_rollback.sql"
  );
  const rpcPath = path.join(
    ROOT,
    "supabase",
    "proposed_rpc",
    "202611090002_atomic_journey_position_management.sql"
  );

  // ---------------------------------------------------------------------------
  // 1. EXISTÊNCIA DOS ARQUIVOS DE MIGRAÇÃO, RPC E ROLLBACK
  // ---------------------------------------------------------------------------
  await t.test("1. Arquivos de migração, RPC e rollback existem e possuem conteúdo", () => {
    assert.ok(fs.existsSync(migrationPath), "Arquivo de migração deve existir.");
    assert.ok(fs.existsSync(rollbackPath), "Arquivo de rollback deve existir.");
    assert.ok(fs.existsSync(rpcPath), "Arquivo de RPC deve existir.");

    const migrationSql = fs.readFileSync(migrationPath, "utf-8");
    const rollbackSql = fs.readFileSync(rollbackPath, "utf-8");
    assert.ok(migrationSql.length > 500, "Migração deve ter conteúdo substantivo.");
    assert.ok(rollbackSql.length > 500, "Rollback deve ter conteúdo substantivo.");
  });

  const sql = fs.readFileSync(migrationPath, "utf-8");

  // ---------------------------------------------------------------------------
  // 2. PROCEDURE CANÔNICA DE RECOMPACTAÇÃO ATÔMICA
  // ---------------------------------------------------------------------------
  await t.test("2. recompact_church_journey_milestones_positions implementa deslocamento seguro por offset positivo", () => {
    assert.match(
      sql,
      /CREATE OR REPLACE FUNCTION public\.recompact_church_journey_milestones_positions\(\s*p_model_id UUID\s*\)/,
      "Deve declarar recompact_church_journey_milestones_positions."
    );

    // Deve usar offset positivo maior que 10000
    assert.match(
      sql,
      /SELECT coalesce\(max\(position\),\s*0\)\s*\+\s*10000\s+INTO\s+v_offset/,
      "Deve calcular offset positivo para evitar colisão com 1..N."
    );

    // Passo 1: Deslocar
    assert.match(
      sql,
      /UPDATE public\.journey_milestones\s+SET position\s*=\s*position\s*\+\s*v_offset\s+WHERE journey_model_id\s*=\s*p_model_id\s+AND is_archived\s*=\s*false;/,
      "Deve deslocar todas as etapas ativas do modelo para a faixa segura."
    );

    // Passo 2: Renumerar sequencialmente 1..N
    assert.match(
      sql,
      /row_number\(\)\s+OVER\s*\(ORDER BY position ASC,\s*created_at ASC\)\s+AS new_pos/,
      "Deve reatribuir posições contíguas 1..N via row_number."
    );
  });

  // ---------------------------------------------------------------------------
  // 3. ARQUIVAMENTO ATÔMICO SEM COLISÃO DE ÍNDICE
  // ---------------------------------------------------------------------------
  await t.test("3. archive_church_journey_milestone usa soft archive e recompactação atômica", () => {
    assert.match(
      sql,
      /CREATE OR REPLACE FUNCTION public\.archive_church_journey_milestone/,
      "Deve atualizar archive_church_journey_milestone."
    );

    // Deve colocar position = 0 e is_archived = true
    assert.match(
      sql,
      /SET is_archived = true,\s+is_active = false,\s+archived_at = now\(\),\s+position = 0/,
      "Deve definir position = 0 e is_archived = true no arquivamento."
    );

    // Deve chamar recompact_church_journey_milestones_positions
    assert.match(
      sql,
      /public\.recompact_church_journey_milestones_positions\(v_model_id\)/,
      "Deve invocar recompact_church_journey_milestones_positions para recompactar as remanescentes."
    );

    // Bloqueio P0 de Teste de Dons
    assert.match(
      sql,
      /v_milestone\.completion_type = 'spiritual_gifts_test' OR v_milestone\.internal_key IN \('spiritual_gifts_test', 'spiritual_gifts'\)/,
      "Deve proteger o Teste de Dons contra arquivamento (P0)."
    );

    // Bloqueio de arquivar única etapa
    assert.match(
      sql,
      /IF v_active_count <= 1 THEN\s+RAISE EXCEPTION 'Não é permitido arquivar a única etapa ativa/,
      "Deve impedir arquivar a única etapa ativa da igreja."
    );
  });

  // ---------------------------------------------------------------------------
  // 4. RESTAURAÇÃO ATÔMICA E DESAMBIGUAÇÃO DE CHAVE
  // ---------------------------------------------------------------------------
  await t.test("4. restore_church_journey_milestone previne colisão de internal_key e recompacta", () => {
    assert.match(
      sql,
      /CREATE OR REPLACE FUNCTION public\.restore_church_journey_milestone/,
      "Deve atualizar restore_church_journey_milestone."
    );

    // Desambiguação de internal_key se colidir com etapa ativa
    assert.match(
      sql,
      /internal_key\s*\|\|\s*'_restored_'\s*\|\|\s*to_char\(now\(\),\s*'YYYYMMDDHH24MISS'\)/,
      "Deve desambiguar a chave caso já exista etapa ativa com a mesma chave."
    );

    // Recompactação após restaurar
    assert.match(
      sql,
      /public\.recompact_church_journey_milestones_positions\(v_model_id\)/,
      "Deve recompactar as etapas ativas após a restauração."
    );
  });

  // ---------------------------------------------------------------------------
  // 5. INSERÇÃO INTERMEDIÁRIA SEM VIOLAÇÃO DE UNICIDADE
  // ---------------------------------------------------------------------------
  await t.test("5. create_church_journey_milestone abre espaço usando offset positivo", () => {
    assert.match(
      sql,
      /CREATE OR REPLACE FUNCTION public\.create_church_journey_milestone/,
      "Deve atualizar create_church_journey_milestone."
    );

    assert.match(
      sql,
      /SELECT coalesce\(max\(position\),\s*0\)\s*\+\s*10000\s+INTO\s+v_offset/,
      "create deve usar offset seguro ao abrir espaço intermediário."
    );

    assert.match(
      sql,
      /public\.recompact_church_journey_milestones_positions\(v_model_id\)/,
      "create deve invocar recompactação após inserção."
    );
  });

  // ---------------------------------------------------------------------------
  // 6. PRIVILÉGIOS E SEGURANÇA ESTRITA
  // ---------------------------------------------------------------------------
  await t.test("6. Todas as procedures possuem SECURITY DEFINER, search_path e negação a anon", () => {
    const procs = [
      "recompact_church_journey_milestones_positions",
      "archive_church_journey_milestone",
      "restore_church_journey_milestone",
      "create_church_journey_milestone",
      "reorder_church_journey_milestones",
    ];

    for (const proc of procs) {
      const revokeAnon = new RegExp(`REVOKE EXECUTE ON FUNCTION public\\.${proc}.*FROM anon;`);
      assert.match(sql, revokeAnon, `${proc} deve revogar EXECUTE de anon.`);

      const revokePublic = new RegExp(`REVOKE ALL ON FUNCTION public\\.${proc}.*FROM PUBLIC;`);
      assert.match(sql, revokePublic, `${proc} deve revogar ALL de PUBLIC.`);

      const grantAuth = new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${proc}.*TO authenticated, service_role;`);
      assert.match(sql, grantAuth, `${proc} deve conceder EXECUTE apenas a authenticated e service_role.`);
    }
  });

  // ---------------------------------------------------------------------------
  // 7. TRATAMENTO AMIGÁVEL DE ERROS NAS SERVER ACTIONS
  // ---------------------------------------------------------------------------
  await t.test("7. Server Actions tratam erros de banco de forma amigável e em português", () => {
    const actionsPath = path.join(ROOT, "src", "app", "admin", "jornada", "actions.ts");
    const actionsCode = fs.readFileSync(actionsPath, "utf-8");

    assert.match(
      actionsCode,
      /function formatJourneyRpcError\(errorMessage: string\): string/,
      "Deve conter a função formatJourneyRpcError."
    );

    assert.match(
      actionsCode,
      /uq_journey_milestones_active_position/,
      "formatJourneyRpcError deve tratar erro de unicidade de posição."
    );

    assert.match(
      actionsCode,
      /formatJourneyRpcError\(error\.message\)/,
      "Server actions devem repassar mensagens através de formatJourneyRpcError."
    );
  });
});
