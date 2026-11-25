import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relativePath), "utf8");
}

test("Frente 1: modais de Iniciar Jornada e BatchComplete usam createPortal no document.body sem flicker dentro de Card", () => {
  const startJourneySource = readRepoFile("src/app/pessoas/[id]/StartJourneyButton.tsx");
  const batchCompleteSource = readRepoFile("src/app/pessoas/[id]/BatchCompleteMilestonesButton.tsx");

  for (const source of [startJourneySource, batchCompleteSource]) {
    assert.match(source, /import\s+\{\s*createPortal\s*\}\s+from\s+["']react-dom["']/);
    assert.match(source, /createPortal\([\s\S]*document\.body/);
    assert.doesNotMatch(source, /backdrop-blur-xs/);
    assert.match(source, /document\.body\.style\.overflow\s*=\s*["']hidden["']/);
    assert.match(source, /(?:event|e)\.key\s*===\s*["']Escape["']/);
  }
});

test("Frente 2: endpoints e botões de etapa tratam P0/duplicidade com feedback claro, useTransition e bloqueio de duplo clique", () => {
  const completeRoute = readRepoFile("src/app/api/journey/milestones/complete/route.ts");
  const startRoute = readRepoFile("src/app/api/journey/milestones/start/route.ts");
  const actionButtons = readRepoFile("src/app/pessoas/[id]/MilestoneActionButtons.tsx");

  assert.match(completeRoute, /A etapa informada não foi encontrada na jornada da pessoa\./);
  assert.match(completeRoute, /Esta etapa já foi concluída anteriormente\./);
  assert.match(completeRoute, /Teste de Dons/);
  assert.match(completeRoute, /shouldUseServerFallback/);

  assert.match(startRoute, /A etapa informada não foi encontrada na jornada da pessoa\./);
  assert.match(startRoute, /Teste de Dons/);

  assert.match(actionButtons, /useTransition/);
  assert.match(actionButtons, /inFlightRef/);
  assert.match(actionButtons, /optimisticStatus/);
  assert.match(actionButtons, /href="\/teste-de-dons"/);
  assert.match(actionButtons, /h-8/);
});

test("Frente 3: skeletons de carregamento existem para todas as rotas principais e queries de lifes rodam em paralelo", () => {
  const expectedLoadingRoutes = [
    "src/app/painel/loading.tsx",
    "src/app/pessoas/loading.tsx",
    "src/app/pessoas/[id]/loading.tsx",
    "src/app/pessoas/nova/loading.tsx",
    "src/app/pessoas/[id]/proximo-passo/loading.tsx",
    "src/app/admin/jornada/loading.tsx",
    "src/app/cuidados/loading.tsx",
    "src/app/escalas/loading.tsx",
    "src/app/lifes/loading.tsx",
  ];

  for (const routeFile of expectedLoadingRoutes) {
    assert.equal(
      fs.existsSync(path.join(process.cwd(), routeFile)),
      true,
      `Skeleton ausente em ${routeFile}`,
    );
    const content = readRepoFile(routeFile);
    assert.match(content, /PageLoadingSkeleton/);
  }

  const shellSource = readRepoFile("src/components/layout/AuthenticatedShell.tsx");
  assert.match(shellSource, /navigatingHref/);
  assert.match(shellSource, /LoaderCircle/);

  const lifesPage = readRepoFile("src/app/lifes/page.tsx");
  const lifeDetailPage = readRepoFile("src/app/lifes/[id]/page.tsx");
  assert.match(lifesPage, /Promise\.all/);
  assert.match(lifeDetailPage, /Promise\.all/);
});

test("Frente 4: suporte a 2º líder por Pequeno Grupo (migration, pacote consolidado, action, cards e gestão)", () => {
  const migrationSql = readRepoFile(
    "supabase/proposed_migrations/202611250001_life_second_leader_support.sql",
  );
  const rollbackSql = readRepoFile(
    "supabase/rollback/202611250001_life_second_leader_support_rollback.sql",
  );
  const consolidatedSql = readRepoFile(
    "supabase/manual_scripts/apply_pending_structural_migrations.sql",
  );
  const actionsSource = readRepoFile("src/app/lifes/actions.ts");
  const lifeCardSource = readRepoFile("src/components/lifes/LifeCard.tsx");
  const membersManagementSource = readRepoFile(
    "src/components/lifes/LifeMembersManagement.tsx",
  );

  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS secondary_leader_person_id UUID/);
  assert.match(migrationSql, /CREATE OR REPLACE FUNCTION public\.set_life_secondary_leader/);
  assert.match(rollbackSql, /DROP COLUMN IF EXISTS secondary_leader_person_id/);

  assert.match(consolidatedSql, /\(37\/37\)/);
  assert.match(consolidatedSql, /\[37\/37\] supabase\/proposed_migrations\/202611250001_life_second_leader_support\.sql/);
  assert.match(consolidatedSql, /CREATE OR REPLACE FUNCTION public\.set_life_secondary_leader/);

  // Garantir que apply_pending_structural_migrations.sql mantém apenas 1 BEGIN no topo e 1 COMMIT no final
  const beginCount = (consolidatedSql.match(/^\s*BEGIN\s*;/gm) ?? []).length;
  const commitCount = (consolidatedSql.match(/^\s*COMMIT\s*;/gm) ?? []).length;
  assert.equal(beginCount, 1, "Pacote consolidado deve ter exatamente 1 BEGIN;");
  assert.equal(commitCount, 1, "Pacote consolidado deve ter exatamente 1 COMMIT;");

  assert.match(actionsSource, /export async function setLifeSecondaryLeaderAction/);
  assert.match(actionsSource, /set_life_secondary_leader/);
  assert.match(lifeCardSource, /secondary_leader_name/);
  assert.match(membersManagementSource, /setLifeSecondaryLeaderAction/);
  assert.match(membersManagementSource, /Definir 2º Líder|Alterar 2º Líder/);
});
