import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(__dirname, "..");
const APP_DIR = path.join(REPO_ROOT, "src", "app");

test("Fase 33 - Validação Pública: 1. Todas as rotas públicas essenciais existem no App Router", () => {
  const publicRoutes = [
    "page.tsx", // /
    "teste/page.tsx", // /teste
    "cadastro-igreja/page.tsx", // /cadastro-igreja
    "entrar/page.tsx", // /entrar
    "cadastro/page.tsx", // /cadastro
    "fundacao/page.tsx", // /fundacao
    "termos/page.tsx", // /termos
  ];

  for (const routePath of publicRoutes) {
    const fullPath = path.join(APP_DIR, routePath);
    assert.ok(
      fs.existsSync(fullPath),
      `A rota pública ${routePath} deve existir no App Router`
    );
  }
});

test("Fase 33 - Validação Pública: 2. Metadados de SEO e OpenGraph configurados no Layout Root", () => {
  const layoutContent = fs.readFileSync(path.join(APP_DIR, "layout.tsx"), "utf-8");

  assert.ok(layoutContent.includes("Meu Chamado | Desenvolvimento Ministerial"), "Title default deve estar configurado");
  assert.ok(layoutContent.includes("Plataforma de Desenvolvimento Ministerial"), "Description deve estar configurada");
  assert.ok(layoutContent.includes('applicationName: "Meu Chamado"'), "ApplicationName deve ser Meu Chamado");

  assert.ok(layoutContent.includes('locale: "pt_BR"'), "Locale pt_BR deve estar configurado");
  assert.ok(layoutContent.includes('siteName: "Meu Chamado"'), "SiteName deve estar configurado");
  assert.ok(layoutContent.includes('type: "website"'), "Type website deve estar configurado");

  assert.ok(layoutContent.includes('themeColor: "#0B1D36"'), "ThemeColor institucional deve estar configurada");
  assert.ok(layoutContent.includes('width: "device-width"'), "Viewport device-width deve estar configurado");
});

test("Fase 33 - Validação Pública: 3. Landing Page possui CTAs de conversão e links institucionais", () => {
  const landingContent = fs.readFileSync(path.join(APP_DIR, "page.tsx"), "utf-8");

  // CTAs principais e rotas verificadas
  assert.ok(landingContent.includes('href="/cadastro-igreja"'), "Deve incluir link para cadastro de igreja");
  assert.ok(
    landingContent.includes('href="/teste-de-dons"') || landingContent.includes('href="/teste"') || landingContent.includes('href="/cadastro"'),
    "Deve incluir link para teste de dons",
  );
  assert.ok(landingContent.includes('href="/entrar"'), "Deve incluir link para login");
  assert.ok(landingContent.includes('href="/fundacao"'), "Deve incluir link para fundação");
  assert.ok(landingContent.includes('href="/termos"'), "Deve incluir link para termos");
  assert.ok(landingContent.includes('href="/privacidade"'), "Deve incluir link para privacidade");

  // Seções narrativas e Conceito A (Cuidado 360°)
  assert.ok(landingContent.includes("Discernimento e Cuidado 360°"));
  assert.ok(landingContent.includes("Todos Sendo Cuidados"));
  assert.ok(landingContent.includes("Plataforma de Desenvolvimento Ministerial"));
  assert.ok(landingContent.includes("Trilha de Crescimento"));
  assert.ok(landingContent.includes("Segurança, privacidade e responsabilidade pastoral"));
  assert.ok(!landingContent.includes("multi-tenant"), "Não deve expor termo técnico multi-tenant na home");
});

test("Fase 33 - Validação Pública: 4. Header e Navegação Pública contêm pontos de entrada chave", () => {
  const headerPath = path.join(REPO_ROOT, "src", "components", "layout", "Header.tsx");
  assert.ok(fs.existsSync(headerPath), "Header component deve existir");

  const headerContent = fs.readFileSync(headerPath, "utf-8");
  assert.ok(headerContent.includes('"/teste"') || headerContent.includes('"/teste-de-dons"'), "Header deve linkar para teste de dons");
  assert.ok(headerContent.includes('"/entrar"') || headerContent.includes('href="/entrar"'), "Header deve linkar para entrar");
  assert.ok(headerContent.includes('"/cadastro-igreja"') || headerContent.includes('"/cadastro"'), "Header deve conter CTA de cadastro");
});

test("Fase 33 - Validação Pública: 5. Guia de Preview Local", () => {
  const packageJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf-8"));
  assert.ok(packageJson.scripts.dev, "Script 'dev' deve existir para preview local");
  assert.ok(packageJson.scripts.build, "Script 'build' deve existir para validação de produção");
  assert.ok(packageJson.scripts.start, "Script 'start' deve existir para servidor de homologação");
});

test("Fechamento Visual & PWA: 6. Manifest, ícones PNG reais, PwaInstallPrompt e rotas externas existem", () => {
  const manifestTsPath = path.join(APP_DIR, "manifest.ts");
  assert.ok(fs.existsSync(manifestTsPath), "src/app/manifest.ts deve existir");
  const manifestContent = fs.readFileSync(manifestTsPath, "utf-8");
  assert.ok(manifestContent.includes('name: "Meu Chamado"'));
  assert.ok(manifestContent.includes('short_name: "Meu Chamado"'));
  assert.ok(manifestContent.includes('display: "standalone"'));
  assert.ok(manifestContent.includes('background_color: "#F7F2E8"'));
  assert.ok(manifestContent.includes('theme_color: "#0B1B32"'));

  const iconFiles = [
    path.join(REPO_ROOT, "public", "icons", "icon-192x192.png"),
    path.join(REPO_ROOT, "public", "icons", "icon-512x512.png"),
    path.join(REPO_ROOT, "public", "apple-touch-icon.png"),
  ];
  for (const iconFile of iconFiles) {
    assert.ok(fs.existsSync(iconFile), `Ícone PWA obrigatório ausente: ${iconFile}`);
    const stat = fs.statSync(iconFile);
    assert.ok(stat.size > 1000, `Ícone PWA inválido ou vazio: ${iconFile}`);
  }

  const layoutContent = fs.readFileSync(path.join(APP_DIR, "layout.tsx"), "utf-8");
  assert.ok(layoutContent.includes('manifest: "/manifest.webmanifest"'));
  assert.ok(layoutContent.includes("PwaInstallPrompt"));
  assert.ok(layoutContent.includes("appleWebApp"));
  assert.ok(layoutContent.includes("Sora"), "Fonte Sora deve estar configurada no layout");
  assert.ok(layoutContent.includes("Inter"), "Fonte Inter deve estar configurada no layout");

  const globalsContent = fs.readFileSync(path.join(APP_DIR, "globals.css"), "utf-8");
  assert.ok(globalsContent.includes("--font-sora"), "globals.css deve mapear --font-sora");
  assert.ok(globalsContent.includes("--font-inter"), "globals.css deve mapear --font-inter");

  const extraPublicRoutes = [
    "teste-de-dons/page.tsx",
    "resultado/page.tsx",
    "resultado/[id]/page.tsx",
    "login/page.tsx",
    "privacidade/page.tsx",
    "onboarding/[token]/page.tsx",
  ];
  for (const routePath of extraPublicRoutes) {
    assert.ok(
      fs.existsSync(path.join(APP_DIR, routePath)),
      `Rota pública esperada deve existir: ${routePath}`,
    );
  }
});

test("Saneamento Produção: 7. Script cirúrgico existe e preserva Paz Church Mogi sem seeds", () => {
  const scriptPath = path.join(
    REPO_ROOT,
    "supabase",
    "manual_scripts",
    "sanitize_production_tzhtvtgzxlfdmeupcgpg.sql",
  );
  assert.ok(fs.existsSync(scriptPath), "Script de saneamento deve existir");
  const sql = fs.readFileSync(scriptPath, "utf-8");
  assert.ok(sql.includes("BEGIN;"));
  assert.ok(sql.includes("COMMIT;"));
  assert.ok(sql.includes("4584223c-b995-4837-9976-5385ff6f6d27"));
  assert.ok(sql.includes("9195f3b0-a709-4b14-8b2c-57361424d91c"));
  assert.ok(sql.includes("91c24319-83c2-4f8e-b1e3-73241b46d197"));
  assert.ok(sql.includes("public.platform_operators"));
  assert.ok(!sql.includes("DELETE FROM public.ministries\n  WHERE church_id = ANY(v_all_target_church_ids)"));
});
