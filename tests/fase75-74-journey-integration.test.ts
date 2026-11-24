import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  calculateJourneyProgress,
  calculateChurchDashboardJourneyMetrics,
  isSpiritualGiftsMilestone,
  getChurchJourneyMilestones,
  getPersonJourneyWithMilestones,
} from "../src/lib/journey/church-journey-service";

const ROOT = "C:\\Projetos\\Meu-Chamado-Codex";
const SERVICE_PATH = path.join(ROOT, "src", "lib", "journey", "church-journey-service.ts");
const PERFIL_PAGE_PATH = path.join(ROOT, "src", "app", "pessoas", "[id]", "page.tsx");
const ACTION_BUTTONS_PATH = path.join(ROOT, "src", "app", "pessoas", "[id]", "MilestoneActionButtons.tsx");
const CENTRAL_PAGE_PATH = path.join(ROOT, "src", "app", "central-pastoral", "page.tsx");
const PAINEL_PAGE_PATH = path.join(ROOT, "src", "app", "painel", "page.tsx");
const PROXIMO_PASSO_PAGE_PATH = path.join(ROOT, "src", "app", "pessoas", "[id]", "proximo-passo", "page.tsx");
const COMPLETE_ROUTE_PATH = path.join(ROOT, "src", "app", "api", "journey", "milestones", "complete", "route.ts");
const START_ROUTE_PATH = path.join(ROOT, "src", "app", "api", "journey", "milestones", "start", "route.ts");

test("PACOTE 75.73.4 — Integração da Jornada Personalizável ao Perfil 360°, Pastoreio e Dashboard", async (t) => {
  assert.ok(fs.existsSync(SERVICE_PATH), "Serviço canônico church-journey-service.ts deve existir");
  assert.ok(fs.existsSync(PERFIL_PAGE_PATH), "Perfil 360° deve existir");
  assert.ok(fs.existsSync(ACTION_BUTTONS_PATH), "MilestoneActionButtons deve existir");
  assert.ok(fs.existsSync(CENTRAL_PAGE_PATH), "Central Pastoral deve existir");
  assert.ok(fs.existsSync(PAINEL_PAGE_PATH), "Dashboard deve existir");
  assert.ok(fs.existsSync(PROXIMO_PASSO_PAGE_PATH), "Próximo Passo deve existir");
  assert.ok(fs.existsSync(COMPLETE_ROUTE_PATH), "API complete route deve existir");
  assert.ok(fs.existsSync(START_ROUTE_PATH), "API start route deve existir");

  const serviceContent = fs.readFileSync(SERVICE_PATH, "utf-8");
  const perfilContent = fs.readFileSync(PERFIL_PAGE_PATH, "utf-8");
  const actionButtonsContent = fs.readFileSync(ACTION_BUTTONS_PATH, "utf-8");
  const centralContent = fs.readFileSync(CENTRAL_PAGE_PATH, "utf-8");
  const painelContent = fs.readFileSync(PAINEL_PAGE_PATH, "utf-8");
  const proximoPassoContent = fs.readFileSync(PROXIMO_PASSO_PAGE_PATH, "utf-8");
  const completeRouteContent = fs.readFileSync(COMPLETE_ROUTE_PATH, "utf-8");
  const startRouteContent = fs.readFileSync(START_ROUTE_PATH, "utf-8");

  // 1. Igreja com dez marcos existentes
  await t.test("1. Igreja com dez marcos existentes", () => {
    const tenMilestones = Array.from({ length: 10 }, (_, i) => ({
      id: `m-${i + 1}`,
      is_required: true,
      is_active: true,
      is_archived: false,
    }));
    const completed = new Set(["m-1", "m-2", "m-3"]);
    const progress = calculateJourneyProgress(tenMilestones, completed);
    assert.equal(progress.totalRequired, 10);
    assert.equal(progress.completedRequired, 3);
    assert.equal(progress.progressPercent, 30);
    assert.equal(progress.progressFormatted, "30%");
    assert.equal(progress.isConfigured, true);
  });

  // 2. Igreja com etapas personalizadas (e.g. 12 marcos)
  await t.test("2. Igreja com etapas personalizadas (12 marcos)", () => {
    const twelveMilestones = Array.from({ length: 12 }, (_, i) => ({
      id: `custom-m-${i + 1}`,
      is_required: true,
      is_active: true,
      is_archived: false,
    }));
    const completed = new Set(["custom-m-1", "custom-m-2", "custom-m-3", "custom-m-4"]);
    const progress = calculateJourneyProgress(twelveMilestones, completed);
    assert.equal(progress.totalRequired, 12);
    assert.equal(progress.completedRequired, 4);
    assert.equal(progress.progressPercent, 33.33);
    assert.equal(progress.progressFormatted, "33,33%");
    assert.equal(progress.isConfigured, true);
  });

  // 3. Igreja sem etapas configuradas (0 marcos)
  await t.test("3. Igreja sem etapas configuradas (0 marcos — sem divisão por zero)", () => {
    const emptyMilestones: Array<{ id: string; is_required?: boolean; is_active?: boolean }> = [];
    const completed = new Set<string>();
    const progress = calculateJourneyProgress(emptyMilestones, completed);
    assert.equal(progress.totalRequired, 0);
    assert.equal(progress.completedRequired, 0);
    assert.equal(progress.progressPercent, 0);
    assert.equal(progress.progressFormatted, "0,00%");
    assert.equal(progress.isConfigured, false);
    assert.ok(!isNaN(progress.progressPercent));
  });

  // 4. Etapas obrigatórias
  await t.test("4. Etapas obrigatórias determinam o denominador de maturidade", () => {
    const milestones = [
      { id: "m-1", is_required: true, is_active: true, is_archived: false },
      { id: "m-2", is_required: true, is_active: true, is_archived: false },
      { id: "m-3", is_required: false, is_active: true, is_archived: false }, // Opcional
    ];
    const progress = calculateJourneyProgress(milestones, new Set(["m-1"]));
    assert.equal(progress.totalRequired, 2, "Apenas as obrigatórias contam no total");
    assert.equal(progress.completedRequired, 1);
    assert.equal(progress.progressPercent, 50);
  });

  // 5. Etapas opcionais
  await t.test("5. Conclusão de etapa opcional não distorce o percentual", () => {
    const milestones = [
      { id: "m-1", is_required: true, is_active: true, is_archived: false },
      { id: "m-2", is_required: true, is_active: true, is_archived: false },
      { id: "m-opt", is_required: false, is_active: true, is_archived: false },
    ];
    // Se completou a opcional e uma obrigatória:
    const progress = calculateJourneyProgress(milestones, new Set(["m-1", "m-opt"]));
    assert.equal(progress.totalRequired, 2, "Denominador permanece 2");
    assert.equal(progress.completedRequired, 1, "Obrigatórias completas permanecem 1");
    assert.equal(progress.progressPercent, 50, "Progresso permanece 50%");
  });

  // 6. Etapas arquivadas
  await t.test("6. Etapas arquivadas são excluídas do denominador ativo", () => {
    const milestones = [
      { id: "m-1", is_required: true, is_active: true, is_archived: false },
      { id: "m-2", is_required: true, is_active: true, is_archived: false },
      { id: "m-archived", is_required: true, is_active: true, is_archived: true },
    ];
    const progress = calculateJourneyProgress(milestones, new Set(["m-1", "m-archived"]));
    assert.equal(progress.totalRequired, 2, "Marco arquivado não inflaciona o denominador");
    assert.equal(progress.completedRequired, 1, "Marco arquivado não pontua como obrigatório ativo");
    assert.equal(progress.progressPercent, 50);
  });

  // 7. Mudança de ordem
  await t.test("7. Mudança de ordem preserva status e IDs dos marcos", () => {
    const orderA = [
      { id: "m-1", is_required: true, is_active: true, is_archived: false },
      { id: "m-2", is_required: true, is_active: true, is_archived: false },
    ];
    const orderB = [
      { id: "m-2", is_required: true, is_active: true, is_archived: false },
      { id: "m-1", is_required: true, is_active: true, is_archived: false },
    ];
    const completed = new Set(["m-1"]);
    const progA = calculateJourneyProgress(orderA, completed);
    const progB = calculateJourneyProgress(orderB, completed);
    assert.equal(progA.progressPercent, progB.progressPercent, "Progresso não muda por simples reordenação");
  });

  // 8. Mudança de nome
  await t.test("8. Mudança de nome é refletida na interface dinamicamente", () => {
    assert.ok(
      perfilContent.includes("stage.name"),
      "Perfil 360° exibe o display_name dinâmico da etapa"
    );
    assert.ok(
      centralContent.includes("stage.name") || centralContent.includes("milestone.display_name"),
      "Central Pastoral exibe nomes dinâmicos dos marcos"
    );
  });

  // 9. Histórico preservado
  await t.test("9. Histórico preserva conclusões mesmo de etapas arquivadas", () => {
    assert.ok(
      serviceContent.includes("archivedCompletedMilestones"),
      "O serviço consulta e inclui etapas arquivadas que foram concluídas no passado"
    );
    assert.ok(
      perfilContent.includes("stage.isArchived"),
      "Perfil 360° identifica etapas históricas com badge especial"
    );
  });

  // 10. Progresso individual
  await t.test("10. Cálculo de progresso individual é rigoroso e formatado", () => {
    const milestones = Array.from({ length: 4 }, (_, i) => ({
      id: `step-${i}`,
      is_required: true,
      is_active: true,
      is_archived: false,
    }));
    const progress = calculateJourneyProgress(milestones, ["step-0", "step-1", "step-2", "step-3"]);
    assert.equal(progress.progressPercent, 100);
    assert.equal(progress.progressFormatted, "100%");
  });

  // 11. Progresso do Dashboard
  await t.test("11. Métricas do Dashboard têm denominadores consistentes e sem NaN", () => {
    // Caso com 0 etapas configuradas
    const unconfigured = calculateChurchDashboardJourneyMetrics([], 0);
    assert.equal(unconfigured.isConfigured, false);
    assert.equal(unconfigured.averageProgress, 0);
    assert.equal(unconfigured.progressFormatted, "0,00%");

    // Caso com jornadas e etapas configuradas
    const journeys = [
      { progress_percent: 50, status: "active" },
      { progress_percent: 100, status: "completed" },
    ];
    const configured = calculateChurchDashboardJourneyMetrics(journeys, 5);
    assert.equal(configured.isConfigured, true);
    assert.equal(configured.totalJourneys, 2);
    assert.equal(configured.activeJourneys, 1);
    assert.equal(configured.completedJourneys, 1);
    assert.equal(configured.averageProgress, 75);
    assert.equal(configured.progressFormatted, "75%");
  });

  // 12. Central Pastoral
  await t.test("12. Central Pastoral consome marcos do modelo ativo da congregação", () => {
    assert.ok(
      centralContent.includes("getChurchJourneyMilestones"),
      "Central Pastoral utiliza o serviço canônico para carregar marcos da igreja"
    );
    assert.ok(
      centralContent.includes("context.churchId"),
      "Central Pastoral isola estritamente por context.churchId"
    );
  });

  // 13. Próximos Passos
  await t.test("13. Próximos Passos respeita os marcos dinâmicos da igreja ativa", () => {
    assert.ok(
      proximoPassoContent.includes("getChurchJourneyMilestones"),
      "Próximo Passo consulta os marcos ativos do modelo da congregação"
    );
    assert.ok(
      proximoPassoContent.includes("context.churchId"),
      "Próximo Passo não vincula etapas cross-tenant"
    );
  });

  // 14. Proteção do Teste de Dons (Regra Crítica P0)
  await t.test("14. Regra P0: Teste de Dons protegido contra início e conclusão manual", () => {
    assert.ok(
      isSpiritualGiftsMilestone({ internal_key: "spiritual_gifts_test" }),
      "Identifica chave spiritual_gifts_test"
    );
    assert.ok(
      isSpiritualGiftsMilestone({ internal_key: "descobrir_dons" }),
      "Identifica chave descobrir_dons"
    );
    assert.ok(
      isSpiritualGiftsMilestone({ completion_type: "spiritual_gifts_test" }),
      "Identifica completion_type spiritual_gifts_test"
    );
    assert.ok(
      !isSpiritualGiftsMilestone({ internal_key: "baptism", completion_type: "manual" }),
      "Não confunde marcos manuais com teste de dons"
    );

    // Verificação de bloqueio em MilestoneActionButtons
    assert.ok(
      actionButtonsContent.includes("Via Teste Oficial"),
      "MilestoneActionButtons renderiza aviso 'Via Teste Oficial' para dons"
    );
    assert.ok(
      actionButtonsContent.includes("completionType === \"spiritual_gifts_test\""),
      "MilestoneActionButtons valida completionType"
    );

    // Verificação de bloqueio estrito nas rotas de API
    assert.ok(
      completeRouteContent.includes("spiritual_gifts_test") &&
      completeRouteContent.includes("completion_type === \"spiritual_gifts_test\""),
      "API complete route bloqueia conclusão manual de dons"
    );
    assert.ok(
      startRouteContent.includes("spiritual_gifts_test") &&
      startRouteContent.includes("completion_type === \"spiritual_gifts_test\""),
      "API start route bloqueia início manual de dons"
    );
  });

  // 15. Igreja incorreta (Isolamento Multi-tenant)
  await t.test("15. Isolamento Multi-Tenant: church_id vazio ou divergente retorna vazio", async () => {
    const mockSupabase = {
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
    const milestones = await getChurchJourneyMilestones(mockSupabase, "");
    assert.deepEqual(milestones, [], "Retorna vazio se churchId não for fornecido");

    const detail = await getPersonJourneyWithMilestones(mockSupabase, "", "p1");
    assert.equal(detail, null, "Retorna null se churchId não for fornecido");
  });

  // 16. Usuário sem autorização
  await t.test("16. Usuário sem autorização é bloqueado no Perfil e na Central", () => {
    assert.ok(
      perfilContent.includes("resolveCurrentChurchContext"),
      "Perfil 360° valida contexto e autenticação no servidor"
    );
    assert.ok(
      centralContent.includes("resolveCurrentChurchContext"),
      "Central Pastoral valida contexto e autenticação no servidor"
    );
    assert.ok(
      painelContent.includes("resolveCurrentChurchContext"),
      "Painel valida contexto e autenticação no servidor"
    );
  });

  // 17. Compatibilidade com dados legados
  await t.test("17. Compatibilidade com dados legados (fallback gracioso)", async () => {
    // Simular banco onde novas colunas não existem (erro 42703)
    const createChainable = (res: any) => {
      const b: any = {
        eq: () => b,
        order: async () => res,
      };
      return b;
    };

    const mockSupabase = {
      from: (table: string) => ({
        select: (cols: string) => {
          if (cols.includes("is_archived")) {
            return createChainable({
              data: null,
              error: { code: "42703", message: 'column "is_archived" does not exist' },
            });
          }
          return createChainable({
            data: [
              {
                id: "m-legacy-1",
                journey_model_id: "mod-1",
                internal_key: "first_contact",
                display_name: "Primeiro Contato",
                position: 1,
                is_active: true,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
            ],
            error: null,
          });
        },
      }),
    };

    const milestones = await getChurchJourneyMilestones(mockSupabase, "church-1", { modelId: "mod-1" });
    assert.equal(milestones.length, 1);
    assert.equal(milestones[0].id, "m-legacy-1");
    assert.equal(milestones[0].is_archived, false, "Fallback define is_archived = false");
    assert.equal(milestones[0].is_required, true, "Fallback define is_required = true");
    assert.equal(milestones[0].completion_type, "manual");
  });

  // 18. Falha na consulta (PostgreSQL ou rede)
  await t.test("18. Erros reais de permissão ou rede NÃO são mascarados", async () => {
    const createChainable = (res: any) => {
      const b: any = {
        eq: () => b,
        order: async () => res,
      };
      return b;
    };

    const mockSupabase = {
      from: () => ({
        select: () =>
          createChainable({
            data: null,
            error: { code: "42501", message: "permission denied for table journey_milestones" },
          }),
      }),
    };

    await assert.rejects(
      async () => {
        await getChurchJourneyMilestones(mockSupabase, "church-1", { modelId: "mod-1" });
      },
      (err: any) => err.code === "42501",
      "Deve propagar erro de autorização sem mascarar como fallback"
    );
  });

  // 19. Ausência da migração remota
  await t.test("19. Resiliência transparente à ausência da migração remota 202611080001", () => {
    assert.ok(
      serviceContent.includes("isMissingColumnError"),
      "Serviço detecta explicitamente erros de coluna ausente para fallback controlado"
    );
    assert.ok(
      completeRouteContent.includes("legacyRes"),
      "API complete route possui fallback seguro caso completion_type ainda não exista no banco"
    );
    assert.ok(
      startRouteContent.includes("legacyRes"),
      "API start route possui fallback seguro caso completion_type ainda não exista no banco"
    );
  });

  // 20. Compatibilidade dos contratos Mobile
  await t.test("20. Contratos Web e Mobile preservam campos fundamentais", () => {
    // O Perfil 360° e APIs continuam expondo personJourneyId, milestoneId, internalKey, status
    assert.ok(
      actionButtonsContent.includes("personJourneyId") &&
      actionButtonsContent.includes("milestoneId") &&
      actionButtonsContent.includes("status"),
      "MilestoneActionButtons preserva contratos de ação"
    );
    assert.ok(
      completeRouteContent.includes("personJourneyId") &&
      completeRouteContent.includes("milestoneId"),
      "API de conclusão preserva payload compatível"
    );
  });
});
