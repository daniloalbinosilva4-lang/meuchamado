import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(__dirname, "..");

test("Cabeçalho Inteligente: 1. Header.tsx existe e integra HeaderAuthActions", () => {
  const headerPath = path.join(REPO_ROOT, "src", "components", "layout", "Header.tsx");
  assert.ok(fs.existsSync(headerPath), "Header.tsx deve existir");

  const content = fs.readFileSync(headerPath, "utf-8");
  assert.ok(content.includes("HeaderAuthActions"), "Deve importar e utilizar HeaderAuthActions");
  assert.ok(content.includes("createServerSupabaseClient"), "Deve verificar sessão via Supabase Server SSR");
  assert.ok(content.includes("resolveCurrentChurchContext"), "Deve resolver contexto de igreja ativa");
  assert.ok(content.includes("isMobileNav={false}"), "Deve renderizar ações desktop");
  assert.ok(content.includes("isMobileNav={true}"), "Deve renderizar ações mobile");
});

test("Cabeçalho Inteligente: 2. HeaderAuthActions.tsx existe e implementa os 5 cenários", () => {
  const actionsPath = path.join(REPO_ROOT, "src", "components", "layout", "HeaderAuthActions.tsx");
  assert.ok(fs.existsSync(actionsPath), "HeaderAuthActions.tsx deve existir");

  const content = fs.readFileSync(actionsPath, "utf-8");
  assert.ok(content.includes('"use client"'), "Deve ser Client Component");
  assert.ok(content.includes("onAuthStateChange"), "Deve escutar mudanças de autenticação em tempo real sem F5");
  assert.ok(content.includes("createBrowserSupabaseClient"), "Deve usar cliente Supabase browser");
  assert.ok(content.includes("SIGNED_OUT"), "Deve tratar evento SIGNED_OUT");
  assert.ok(content.includes("SIGNED_IN"), "Deve tratar evento SIGNED_IN");
});

test("Cabeçalho Inteligente: 3. Cenário 1 — Visitante não autenticado", () => {
  const headerContent = fs.readFileSync(path.join(REPO_ROOT, "src", "components", "layout", "Header.tsx"), "utf-8");
  const actionsContent = fs.readFileSync(path.join(REPO_ROOT, "src", "components", "layout", "HeaderAuthActions.tsx"), "utf-8");

  // Fallback e estado inicial para visitante
  assert.ok(headerContent.includes("isAuthenticated: false"), "Visitante inicializa isAuthenticated: false");
  assert.ok(actionsContent.includes('href="/entrar"'), "Visitante vê link para /entrar");
  assert.ok(actionsContent.includes("Entrar"), "Texto Entrar presente para visitante");
  assert.ok(actionsContent.includes('href="/cadastro-igreja"'), "Visitante vê CTA Começar agora para /cadastro-igreja");
  assert.ok(actionsContent.includes("Começar agora"), "Texto Começar agora presente");
  assert.ok(headerContent.includes('href: "/teste-de-dons"') || headerContent.includes('"/teste-de-dons"'), "Navegação mantém acesso secundário ao Teste de Dons");
});

test("Cabeçalho Inteligente: 4. Cenário 2 — Usuário autenticado com igreja ativa", () => {
  const headerContent = fs.readFileSync(path.join(REPO_ROOT, "src", "components", "layout", "Header.tsx"), "utf-8");
  const actionsContent = fs.readFileSync(path.join(REPO_ROOT, "src", "components", "layout", "HeaderAuthActions.tsx"), "utf-8");

  // Usuário autenticado com igreja
  assert.ok(headerContent.includes('initialAuth.dashboardHref = "/painel"'));
  assert.ok(headerContent.includes('initialAuth.actionLabel = "Meu Painel"'));
  assert.ok(actionsContent.includes("auth.isAuthenticated ?"));
  assert.ok(actionsContent.includes("auth.dashboardHref"));
  assert.ok(actionsContent.includes("auth.actionLabel"));
});

test("Cabeçalho Inteligente: 5. Cenário 3 — Usuário autenticado sem igreja ativa", () => {
  const headerContent = fs.readFileSync(path.join(REPO_ROOT, "src", "components", "layout", "Header.tsx"), "utf-8");

  // Se membership_missing -> direciona para cadastro de igreja
  assert.ok(headerContent.includes('membership_missing'));
  assert.ok(headerContent.includes('/cadastro-igreja'));
  assert.ok(headerContent.includes('Cadastrar Igreja'));
});

test("Cabeçalho Inteligente: 6. Cenário 4 e 5 — Logout e Sessão expirada atualizam sem F5", () => {
  const actionsContent = fs.readFileSync(path.join(REPO_ROOT, "src", "components", "layout", "HeaderAuthActions.tsx"), "utf-8");

  // Logout sem F5 via router.refresh() e atualização de estado
  assert.ok(actionsContent.includes("router.refresh()"));
  assert.ok(actionsContent.includes("setAuth({"));
});

test("Cabeçalho Inteligente: 7. Responsividade Mobile e Desktop", () => {
  const headerContent = fs.readFileSync(path.join(REPO_ROOT, "src", "components", "layout", "Header.tsx"), "utf-8");

  // Desktop utiliza lg:flex e Mobile utiliza lg:hidden
  assert.ok(headerContent.includes("hidden items-center gap-6 lg:flex"));
  assert.ok(headerContent.includes("border-t border-white/10 px-4 py-2.5 lg:hidden"));
});

test("Cabeçalho Inteligente: 8. Landing Page é dinâmica para avaliar cookies de sessão", () => {
  const pageContent = fs.readFileSync(path.join(REPO_ROOT, "src", "app", "page.tsx"), "utf-8");
  assert.ok(pageContent.includes('export const dynamic = "force-dynamic"'));
});

test("Cabeçalho Inteligente: 9. Opção 'Sair' visível e acessível em Desktop e Mobile", () => {
  const actionsContent = fs.readFileSync(path.join(REPO_ROOT, "src", "components", "layout", "HeaderAuthActions.tsx"), "utf-8");

  // Botão Sair deve estar presente na renderização mobile
  assert.ok(actionsContent.includes('title="Sair da conta"'), "Deve possuir atributo acessível de logout");
  assert.ok(actionsContent.includes("LogOut"), "Deve utilizar ícone de logout");
  assert.ok(actionsContent.includes("<span>Sair</span>"), "Texto 'Sair' claramente visível");
  assert.ok(actionsContent.includes("handleSignOut"), "Deve invocar handler centralizado de logout");
});

test("Cabeçalho Inteligente: 10. Fluxo seguro de Logout com limpeza de sessão e contexto", () => {
  const actionsContent = fs.readFileSync(path.join(REPO_ROOT, "src", "components", "layout", "HeaderAuthActions.tsx"), "utf-8");

  // Limpa cookie de igreja ativa e faz signOut no Supabase
  assert.ok(actionsContent.includes("/api/auth/select-church"), "Deve chamar rota de limpeza de contexto");
  assert.ok(actionsContent.includes("supabase.auth.signOut()"), "Deve chamar signOut da API de autenticação");
  assert.ok(actionsContent.includes('router.replace("/entrar")'), "Deve redirecionar para tela de login");
  assert.ok(actionsContent.includes("isAuthenticated: false"), "Deve resetar estado de autenticação para falso");
});

test("Cabeçalho Inteligente: 11. Tratamento seguro de falhas de logout (nunca apresenta falsamente sessão encerrada)", () => {
  const actionsContent = fs.readFileSync(path.join(REPO_ROOT, "src", "components", "layout", "HeaderAuthActions.tsx"), "utf-8");

  // Deve verificar se a sessão ainda está ativa quando signOut falha
  assert.ok(actionsContent.includes("signOutError"), "Deve tratar erro retornado por signOut");
  assert.ok(actionsContent.includes("getSession()"), "Deve checar se sessão permanece ativa");
  assert.ok(actionsContent.includes("sessionCheck?.session"), "Verifica se objeto de sessão ainda existe");
  assert.ok(actionsContent.includes("setIsLeaving(false)"), "Restaura estado visual do botão ao abortar");
});

test("Cabeçalho Inteligente: 12. Pacote 75.72.6 — Elimina duplicidade de Meu Painel e Sair fora do menu", () => {
  const actionsContent = fs.readFileSync(path.join(REPO_ROOT, "src", "components", "layout", "HeaderAuthActions.tsx"), "utf-8");

  // O botão 'Começar agora' e o botão 'Minha Conta' são os únicos itens visíveis no header autenticado
  assert.ok(actionsContent.includes('Começar agora'), "Começar agora está presente");
  assert.ok(actionsContent.includes('Minha Conta'), "Botão do menu de conta presente");
  assert.ok(actionsContent.includes('header-account-menu-button'), "Identificador acessível do botão do menu");
  assert.ok(actionsContent.includes('header-account-menu-dropdown'), "Dropdown do menu de conta identificado");

  // No mobile nav secundário, não renderiza duplicatas
  assert.ok(actionsContent.includes('if (isMobileNav) {\n    return null;\n  }'), "Mobile nav secundário não duplica acessos");
});

test("Cabeçalho Inteligente: 13. Pacote 75.72.6 — Acessibilidade de teclado e fechamento externo", () => {
  const actionsContent = fs.readFileSync(path.join(REPO_ROOT, "src", "components", "layout", "HeaderAuthActions.tsx"), "utf-8");

  // Suporte a Escape
  assert.ok(actionsContent.includes('e.key === "Escape"'), "Fecha com tecla Escape");
  // Cliques / toques externos
  assert.ok(actionsContent.includes('mousedown'), "Fecha com clique externo do mouse");
  assert.ok(actionsContent.includes('touchstart'), "Fecha com toque externo em mobile");
  // Atributos ARIA
  assert.ok(actionsContent.includes('aria-expanded={isMenuOpen}'), "Gerencia aria-expanded");
  assert.ok(actionsContent.includes('aria-haspopup="menu"'), "Especifica aria-haspopup");
  assert.ok(actionsContent.includes('role="menu"'), "Menu dropdown com role semanticamente correto");
  assert.ok(actionsContent.includes('role="menuitem"'), "Itens com role menuitem");
});
