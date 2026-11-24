import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

test("PACOTE 75.73.6 — Estabilidade e UX da Jornada Personalizável", async (t) => {
  // ---------------------------------------------------------------------------
  // 1. REORDENAÇÃO SQL: Eliminação de Posição Negativa e Proteção de Constraint
  // ---------------------------------------------------------------------------
  await t.test("1. Procedure reorder_church_journey_milestones não gera posições negativas", () => {
    const migrationPath = path.join(
      ROOT,
      "supabase",
      "proposed_migrations",
      "202611090001_fix_reorder_church_journey_milestones.sql"
    );
    const sql = fs.readFileSync(migrationPath, "utf-8");

    // Verificar que o antigo código com posição negativa foi eliminado
    assert.doesNotMatch(
      sql,
      /position\s*=\s*-1\s*\*/,
      "A procedure não pode conter multiplicação por -1 ou posições negativas."
    );

    // Verificar que agora utiliza offset estritamente positivo
    assert.match(
      sql,
      /coalesce\(max\(position\),\s*0\)\s*\+\s*10000/,
      "A procedure deve calcular offset positivo baseado no max(position) + 10000."
    );

    assert.match(
      sql,
      /SET\s+position\s*=\s*position\s*\+\s*v_offset/,
      "A procedure deve deslocar temporariamente usando adição de offset positivo."
    );

    // Verificar validações rigorosas de entrada
    assert.match(
      sql,
      /count\(DISTINCT\s+m_id\)/,
      "A procedure deve validar que a lista de reordenação não possui IDs duplicados."
    );
    assert.match(
      sql,
      /id\s*=\s*ANY\(p_milestone_ids\)/,
      "A procedure deve validar que todos os IDs pertencem a etapas ativas deste modelo."
    );
    assert.match(
      sql,
      /v_expected_count\s*<=\s*1/,
      "A procedure deve tratar de forma limpa listas com 0 ou 1 etapa ativa."
    );
  });

  // ---------------------------------------------------------------------------
  // 2. SEGURANÇA E PRIVILÉGIOS DA RPC DE REORDENAÇÃO
  // ---------------------------------------------------------------------------
  await t.test("2. RPC reorder_church_journey_milestones possui SECURITY DEFINER e negação a anon", () => {
    const migrationPath = path.join(
      ROOT,
      "supabase",
      "proposed_migrations",
      "202611090001_fix_reorder_church_journey_milestones.sql"
    );
    const sql = fs.readFileSync(migrationPath, "utf-8");

    assert.match(sql, /SECURITY DEFINER/, "Deve ser SECURITY DEFINER.");
    assert.match(sql, /SET search_path = public, pg_temp/, "Deve ter search_path restrito.");
    assert.match(sql, /REVOKE ALL ON FUNCTION public\.reorder_church_journey_milestones.*FROM PUBLIC;/, "Deve revogar PUBLIC.");
    assert.match(sql, /REVOKE EXECUTE ON FUNCTION public\.reorder_church_journey_milestones.*FROM anon;/, "Deve revogar anon.");
    assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.reorder_church_journey_milestones.*TO authenticated, service_role;/, "Deve conceder apenas a authenticated e service_role.");
  });

  // ---------------------------------------------------------------------------
  // 3. REORDENAÇÃO NO CLIENTE: Limites de Borda (Topo e Base)
  // ---------------------------------------------------------------------------
  await t.test("3. Lógica de movimento no frontend protege primeiro e último elemento", () => {
    const clientPath = path.join(ROOT, "src", "app", "admin", "jornada", "JourneyManagementClient.tsx");
    const code = fs.readFileSync(clientPath, "utf-8");

    // Verificar guarda de bounds
    assert.match(
      code,
      /if\s*\(targetIndex\s*<\s*0\s*\|\|\s*targetIndex\s*>=\s*activeMilestones\.length\)\s*return;/,
      "handleMove deve abortar se targetIndex estiver fora dos limites."
    );

    // Verificar disabled nos botões
    assert.match(
      code,
      /disabled=\{index === 0 \|\| isPending \|\| !canManageJourney\}/,
      "Botão de subir deve estar desabilitado no primeiro item (index === 0)."
    );
    assert.match(
      code,
      /disabled=\{\s*index === activeMilestones\.length - 1\s*\|\|\s*isPending\s*\|\|\s*!canManageJourney\s*\}/,
      "Botão de descer deve estar desabilitado no último item."
    );
  });

  // ---------------------------------------------------------------------------
  // 4. ATUALIZAÇÃO AUTOMÁTICA DA UI: Sincronização de Estado sem F5
  // ---------------------------------------------------------------------------
  await t.test("4. JourneyManagementClient possui useEffect para sincronizar props com estado local", () => {
    const clientPath = path.join(ROOT, "src", "app", "admin", "jornada", "JourneyManagementClient.tsx");
    const code = fs.readFileSync(clientPath, "utf-8");

    // Verificar que useEffect foi importado
    assert.match(code, /import\s+React,\s*\{\s*useState,\s*useTransition,\s*useEffect\s*\}\s*from\s*"react";/);

    // Verificar useEffect para initialActive
    assert.match(
      code,
      /useEffect\(\(\)\s*=>\s*\{\s*setActiveMilestones\(initialActive\);\s*\},?\s*\[initialActive\]\);/,
      "Deve haver useEffect sincronizando initialActive com activeMilestones."
    );

    // Verificar useEffect para initialArchived
    assert.match(
      code,
      /useEffect\(\(\)\s*=>\s*\{\s*setArchivedMilestones\(initialArchived\);\s*\},?\s*\[initialArchived\]\);/,
      "Deve haver useEffect sincronizando initialArchived com archivedMilestones."
    );

    // Verificar atualizações locais otimistas em create, update, archive e restore
    assert.match(code, /setActiveMilestones\(\(prev\)\s*=>\s*\[\.\.\.prev,\s*createdMilestone\]\);/, "handleCreateMilestone deve atualizar estado local imediatamente.");
    assert.match(code, /setActiveMilestones\(\(prev\)\s*=>\s*prev\.filter\(\(m\)\s*=>\s*m\.id\s*!==\s*archivingMilestone\.id\)\);/, "handleArchiveMilestone deve remover etapa ativa imediatamente.");
    assert.match(code, /setArchivedMilestones\(\(prev\)\s*=>\s*\[archivedItem,\s*\.\.\.prev\]\);/, "handleArchiveMilestone deve adicionar etapa arquivada imediatamente.");
    assert.match(code, /setActiveMilestones\(\(prev\)\s*=>\s*\[\.\.\.prev,\s*restoredItem\]\);/, "handleRestoreMilestone deve adicionar etapa restaurada imediatamente.");
  });

  // ---------------------------------------------------------------------------
  // 5. REVALIDAÇÃO COMPLETA NAS SERVER ACTIONS
  // ---------------------------------------------------------------------------
  await t.test("5. Server Actions revalidam todos os caminhos (/painel, /pessoas, /central-pastoral)", () => {
    const actionsPath = path.join(ROOT, "src", "app", "admin", "jornada", "actions.ts");
    const code = fs.readFileSync(actionsPath, "utf-8");

    // Todas as 6 actions devem revalidar /painel
    const matches = code.match(/revalidatePath\("\/painel"\);/g);
    assert.ok(matches && matches.length >= 6, "Todas as 6 actions devem conter revalidatePath('/painel').");

    // Reorder action deve conter todos os caminhos
    assert.match(code, /export async function reorderChurchJourneyMilestonesAction/);
    assert.match(code, /revalidatePath\("\/admin\/jornada"\);/);
    assert.match(code, /revalidatePath\("\/pessoas"\);/);
    assert.match(code, /revalidatePath\("\/central-pastoral"\);/);
  });

  // ---------------------------------------------------------------------------
  // 6. ALINHAMENTO VISUAL NO PERFIL 360
  // ---------------------------------------------------------------------------
  await t.test("6. MilestoneActionButtons renderiza caixas uniformes de altura h-8 para todos os estados", () => {
    const buttonsPath = path.join(ROOT, "src", "app", "pessoas", "[id]", "MilestoneActionButtons.tsx");
    const code = fs.readFileSync(buttonsPath, "utf-8");

    // Não deve haver retorno null silencioso que destrua a régua visual
    assert.doesNotMatch(
      code,
      /if\s*\(!canManage\s*\|\|\s*status\s*===\s*"completed"/,
      "Não deve ter retorno null prematuro para completed ou read-only."
    );

    // Deve conter classes h-8 para padronização de altura
    const h8Matches = code.match(/h-8/g);
    assert.ok(h8Matches && h8Matches.length >= 6, "Todas as variantes de status devem usar altura padronizada h-8.");

    // Status 'completed' deve renderizar badge 'Concluído'
    assert.match(code, /status === "completed"/);
    assert.match(code, /Concluído/);

    // Regra P0 do teste de dons deve ter badge com Lock
    assert.match(code, /isGiftsMilestone/);
    assert.match(code, /Via Teste Oficial/);

    // Etapa arquivada deve ter badge uniforme
    assert.match(code, /isArchived/);
    assert.match(code, /Arquivada/);
  });

  await t.test("7. Perfil 360 possui régua alinhada no Desktop e responsividade no Mobile", () => {
    const pagePath = path.join(ROOT, "src", "app", "pessoas", "[id]", "page.tsx");
    const code = fs.readFileSync(pagePath, "utf-8");

    // Desktop: cards verticais com min-height padronizado de títulos e badges
    assert.match(code, /min-h-\[38px\] flex items-center justify-center/, "Título do marco deve ter min-h-[38px] para manter a régua.");
    assert.match(code, /min-h-\[22px\] flex items-center justify-center/, "Badges devem ter min-h-[22px] para manter a régua.");
    assert.match(code, /overflow-x-auto pb-4 pt-1/, "Trilha horizontal deve ter scroll seguro em telas médias/largas.");
    assert.match(code, /border-t border-\[#122B4A\]\/5/, "Bloco inferior deve ter borda e espaçamento padronizados.");

    // Mobile: lista vertical com caixas de largura padronizada
    assert.match(code, /w-32 sm:w-36 shrink-0 flex items-center justify-end/, "No mobile o container de ação/status deve ter largura fixa alinhada.");
  });

  // ---------------------------------------------------------------------------
  // 7. SEGURANÇA E PRESERVAÇÃO DE PRODUÇÃO
  // ---------------------------------------------------------------------------
  await t.test("8. Vínculo de Produção (.vercel/project.json) permanece estritamente intocado", () => {
    const projectJsonPath = path.join(ROOT, ".vercel", "project.json");
    assert.ok(fs.existsSync(projectJsonPath), "Arquivo .vercel/project.json deve existir na raiz.");
    const content = JSON.parse(fs.readFileSync(projectJsonPath, "utf-8"));

    assert.equal(content.projectName, "meuchamado", "Projeto raiz deve ser meuchamado (Produção).");
    assert.equal(content.projectId, "prj_oYwCpxYmIh3eyLvVdCjp8FFBg10H", "Project ID de Produção preservado.");
  });
});
