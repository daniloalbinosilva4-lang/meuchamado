import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = "C:\\Projetos\\Meu-Chamado-Codex";
const JORNADA_PAGE_PATH = path.join(ROOT, "src", "app", "admin", "jornada", "page.tsx");
const JOURNEY_PAGE_PATH = path.join(ROOT, "src", "app", "admin", "journey", "page.tsx");
const CLIENT_COMP_PATH = path.join(ROOT, "src", "app", "admin", "jornada", "JourneyManagementClient.tsx");
const ACTIONS_PATH = path.join(ROOT, "src", "app", "admin", "jornada", "actions.ts");
const ICON_HELPER_PATH = path.join(ROOT, "src", "components", "journey", "JourneyIcon.tsx");

test("PACOTE 75.73.3 — Editor Administrativo da Jornada Personalizável", async (t) => {
  assert.ok(fs.existsSync(JORNADA_PAGE_PATH), "Página canônica /admin/jornada deve existir");
  assert.ok(fs.existsSync(JOURNEY_PAGE_PATH), "Rota de redirecionamento /admin/journey deve existir");
  assert.ok(fs.existsSync(CLIENT_COMP_PATH), "Componente interativo JourneyManagementClient deve existir");
  assert.ok(fs.existsSync(ACTIONS_PATH), "Server Actions em /admin/jornada/actions.ts devem existir");
  assert.ok(fs.existsSync(ICON_HELPER_PATH), "Helper JourneyIcon deve existir");

  const pageContent = fs.readFileSync(JORNADA_PAGE_PATH, "utf-8");
  const journeyRedirectContent = fs.readFileSync(JOURNEY_PAGE_PATH, "utf-8");
  const clientContent = fs.readFileSync(CLIENT_COMP_PATH, "utf-8");
  const actionsContent = fs.readFileSync(ACTIONS_PATH, "utf-8");
  const iconContent = fs.readFileSync(ICON_HELPER_PATH, "utf-8");

  await t.test("1. Rota Oficial e Redirecionamento Canônico sem Duplicações", () => {
    assert.ok(
      journeyRedirectContent.includes('redirect("/admin/jornada")'),
      "/admin/journey deve redirecionar de forma transparente para /admin/jornada"
    );
    assert.ok(
      pageContent.includes('export const dynamic = "force-dynamic"'),
      "A página administrativa deve forçar renderização dinâmica para evitar dados de cache obsoletos"
    );
    assert.ok(
      pageContent.includes("resolveCurrentChurchContext"),
      "Deve resolver o contexto da igreja autenticada na sessão"
    );
  });

  await t.test("2. Autorização RBAC na Rota e no Componente Servidor", () => {
    assert.ok(
      pageContent.includes('["owner", "administrator", "pastor"].includes(context.role)'),
      "Acesso restrito estritamente a Owner, Administrator e Pastor"
    );
    assert.ok(
      pageContent.includes("Acesso Restrito à Liderança"),
      "Usuários sem autorização devem receber tela de aviso sem expor dados da igreja"
    );
    assert.ok(
      !pageContent.includes('"leader"') && !pageContent.includes('"member"'),
      "Membros e líderes comuns NÃO devem possuir permissão para editar a jornada ministerial"
    );
  });

  await t.test("3. Exibição da Jornada e Segmentação em Abas (Ativas vs Arquivadas)", () => {
    assert.ok(
      clientContent.includes('setActiveTab("active")') && clientContent.includes('setActiveTab("archived")'),
      "Deve oferecer navegação entre etapas ativas e etapas arquivadas"
    );
    assert.ok(
      clientContent.includes("Etapas Ativas ("),
      "Deve exibir contagem total de etapas ativas"
    );
    assert.ok(
      clientContent.includes("Etapas Arquivadas ("),
      "Deve exibir contagem total de etapas arquivadas"
    );
    assert.ok(
      clientContent.includes("Histórico Preservado"),
      "Deve conter texto pastoral explicando que arquivar preserva o histórico de membros"
    );
  });

  await t.test("4. Distinção de Etapas Obrigatórias e Opcionais", () => {
    assert.ok(
      clientContent.includes("Obrigatória"),
      "Deve exibir badge de etapa Obrigatória"
    );
    assert.ok(
      clientContent.includes("Opcional"),
      "Deve exibir badge de etapa Opcional"
    );
    assert.ok(
      clientContent.includes("Como funciona o progresso"),
      "Deve esclarecer o papel das etapas obrigatórias na composição do percentual oficial"
    );
  });

  await t.test("5. Proteção da Regra P0 do Teste de Dons na Interface", () => {
    assert.ok(
      clientContent.includes("Protegida (Dons)"),
      "Deve conter badge visual específico para a etapa de Teste de Dons"
    );
    assert.ok(
      clientContent.includes("Lock"),
      "Deve renderizar ícone de cadeado na etapa protegida"
    );
    assert.ok(
      clientContent.includes("preenchimento oficial do questionário"),
      "Deve conter alerta explicando a impossibilidade de conclusão manual por líderes"
    );
  });

  await t.test("6. Controles Acessíveis de Reordenação (Subir e Descer)", () => {
    assert.ok(
      clientContent.includes('handleMove(index, "up")'),
      "Deve conter ação para mover etapa para cima"
    );
    assert.ok(
      clientContent.includes('handleMove(index, "down")'),
      "Deve conter ação para mover etapa para baixo"
    );
    assert.ok(
      clientContent.includes("index === 0"),
      "Primeira etapa deve ter o botão Subir desabilitado"
    );
    assert.ok(
      clientContent.includes("index === activeMilestones.length - 1"),
      "Última etapa deve ter o botão Descer desabilitado"
    );
    assert.ok(
      clientContent.includes("aria-label="),
      "Botões de ordenação devem conter rótulos acessíveis para leitores de tela"
    );
  });

  await t.test("7. Criação de Etapa e Validação de Entrada", () => {
    assert.ok(
      clientContent.includes("Adicionar Nova Etapa"),
      "Deve conter modal de adição de etapa"
    );
    assert.ok(
      clientContent.includes("Nome da Etapa *"),
      "Nome da etapa deve ser obrigatório"
    );
    assert.ok(
      actionsContent.includes("displayName.length < 2 || displayName.length > 100"),
      "Server Action deve validar comprimento do nome entre 2 e 100 caracteres"
    );
    assert.ok(
      actionsContent.includes("createChurchJourneyMilestoneAction"),
      "Deve despachar para a RPC canônica create_church_journey_milestone"
    );
  });

  await t.test("8. Edição de Etapa com Alerta de Recálculo", () => {
    assert.ok(
      clientContent.includes("Editar Etapa"),
      "Deve conter modal de edição de etapa"
    );
    assert.ok(
      clientContent.includes("Alterar a obrigatoriedade recalculará o progresso acumulado"),
      "Deve alertar a liderança sobre impacto no percentual dos membros ativos"
    );
    assert.ok(
      actionsContent.includes("updateChurchJourneyMilestoneAction"),
      "Deve despachar para a RPC canônica update_church_journey_milestone"
    );
  });

  await t.test("9. Arquivamento Seguro (Soft Archive) sem Exclusão Física", () => {
    assert.ok(
      clientContent.includes("Arquivar Etapa"),
      "Deve disponibilizar ação de arquivamento"
    );
    assert.ok(
      clientContent.includes("Nenhum histórico de membro é apagado"),
      "Deve tranquilizar o usuário quanto à integridade histórica"
    );
    assert.ok(
      clientContent.includes("activeMilestones.length <= 1"),
      "Deve impedir o arquivamento da última etapa restante"
    );
    assert.ok(
      !clientContent.includes("Excluir Etapa") && !actionsContent.includes("DELETE FROM"),
      "JAMAIS deve oferecer exclusão física destrutiva de etapas na interface"
    );
  });

  await t.test("10. Restauração de Etapa Arquivada", () => {
    assert.ok(
      clientContent.includes("Restaurar Etapa"),
      "Aba de arquivadas deve permitir restaurar etapas"
    );
    assert.ok(
      actionsContent.includes("restoreChurchJourneyMilestoneAction"),
      "Deve despachar para a RPC canônica restore_church_journey_milestone"
    );
  });

  await t.test("11. Modelos Prontos de Referência (Templates Denominacionais)", () => {
    assert.ok(
      clientContent.includes("Modelos de Referência"),
      "Deve disponibilizar modal de modelos prontos"
    );
    assert.ok(
      clientContent.includes("padrao_nacional") &&
      clientContent.includes("paz_church") &&
      clientContent.includes("quadrangular"),
      "Deve apresentar os 3 modelos de referência fornecidos"
    );
    assert.ok(
      clientContent.includes("Compreendo e confirmo a alteração da trilha"),
      "Deve exigir confirmação explícita por checkbox antes de aplicar template"
    );
    assert.ok(
      actionsContent.includes('["owner", "administrator"].includes(context.role)'),
      "Aplicação de templates deve ser estritamente restrita a Owner e Admin"
    );
  });

  await t.test("12. Isolamento Multi-tenant e Proteção no Servidor", () => {
    assert.ok(
      actionsContent.includes("churchId !== context.churchId"),
      "Server Actions devem rejeitar qualquer discrepância de churchId entre cliente e sessão"
    );
    assert.ok(
      actionsContent.includes("revalidatePath"),
      "Deve revalidar as rotas impactadas (/admin/jornada, /pessoas, /central-pastoral)"
    );
  });

  await t.test("13. Estados Vazios e Feedback Visual", () => {
    assert.ok(
      clientContent.includes("Nenhuma etapa ativa"),
      "Deve conter estado vazio ilustrado para igrejas sem etapas ativas"
    );
    assert.ok(
      clientContent.includes("Nenhuma etapa arquivada"),
      "Deve conter estado vazio para a aba de arquivadas"
    );
    assert.ok(
      clientContent.includes("errorMessage") && clientContent.includes("successMessage"),
      "Deve renderizar alertas de sucesso e erro com auto-dismiss"
    );
  });

  await t.test("14. Catálogo de Ícones Espirituais e Paleta de Cores", () => {
    assert.ok(
      iconContent.includes("AVAILABLE_JOURNEY_ICONS") && iconContent.includes("AVAILABLE_JOURNEY_COLORS"),
      "Helper JourneyIcon deve disponibilizar catálogo oficial de ícones e cores"
    );
    assert.ok(
      iconContent.includes("user-plus") && iconContent.includes("sparkles") && iconContent.includes("droplet"),
      "Deve conter ícones para Batismo, Dons e Visitantes"
    );
  });
});
