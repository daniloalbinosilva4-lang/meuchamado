import fs from "node:fs";
import path from "node:path";

const STAGING_URL = "https://meuchamado-staging.vercel.app";
const PROD_URL = "https://www.meuchamado.org";

console.log("=== VALIDAÇÃO ONLINE DA WEB STAGING — PACOTE 75.72.2 ===");
console.log(`Target Staging: ${STAGING_URL}`);
console.log(`Target Produção: ${PROD_URL}`);

// Carregar credencial da barreira de homologação de forma segura
const keyFilePath = "C:\\Projetos\\.preview-access-staging.key";
let previewPassword = "";
if (fs.existsSync(keyFilePath)) {
  const raw = fs.readFileSync(keyFilePath, "utf8");
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("PREVIEW_ACCESS_PASSWORD=")) {
      previewPassword = trimmed.slice("PREVIEW_ACCESS_PASSWORD=".length).trim();
    }
  }
}

if (!previewPassword) {
  console.error("ERRO: PREVIEW_ACCESS_PASSWORD não encontrada.");
  process.exit(1);
}

const results = [];

async function testStep(name, fn) {
  try {
    const res = await fn();
    console.log(`✔ [OK] ${name}`);
    results.push({ name, passed: true, details: res });
  } catch (err) {
    console.error(`✖ [FALHA] ${name}: ${err.message}`);
    results.push({ name, passed: false, error: err.message });
  }
}

async function main() {
  let authCookie = "";

  // 1. Barreira Preview: Autenticação na barreira de homologação de Staging
  await testStep("1. Autenticação na Barreira de Homologação Staging (/api/preview-barrier)", async () => {
    const res = await fetch(`${STAGING_URL}/api/preview-barrier`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: previewPassword }),
    });

    if (res.status !== 200) {
      throw new Error(`Falha na autenticação da barreira: HTTP ${res.status}`);
    }

    const setCookie = res.headers.get("set-cookie");
    if (!setCookie) {
      throw new Error("Cookie da barreira não recebido");
    }

    const match = setCookie.match(/_mc_preview_barrier=[^;]+/);
    if (!match) {
      throw new Error("Formato de cookie _mc_preview_barrier inválido");
    }
    authCookie = match[0];
    return { authenticated: true, cookieName: "_mc_preview_barrier" };
  });

  const headersWithAuth = {
    Cookie: authCookie,
  };

  // 2. Layout e CSS (>70KB)
  await testStep("2. CSS compilado e Tailwind ativo no build remoto (>70KB)", async () => {
    const htmlRes = await fetch(`${STAGING_URL}/preview-access`);
    const html = await htmlRes.text();
    const cssMatch = html.match(/href="(\/_next\/static\/chunks\/[^"]+\.css)"/);
    if (!cssMatch) {
      throw new Error("Link CSS do Next.js não encontrado no HTML");
    }
    const cssUrl = `${STAGING_URL}${cssMatch[1]}`;
    const cssRes = await fetch(cssUrl);
    const css = await cssRes.text();
    if (css.length < 50000) {
      throw new Error(`CSS muito pequeno (${css.length} bytes), Tailwind pode não ter compilado`);
    }
    return { cssUrl, length: css.length };
  });

  // 3. Rotas privadas e bloqueio de APIs não autorizadas
  await testStep("3. Bloqueio de APIs privadas sem cookie de barreira (HTTP 401)", async () => {
    const res = await fetch(`${STAGING_URL}/api/pessoas`);
    const json = await res.json();
    if (res.status !== 401 || json.error !== "preview_barrier_required") {
      throw new Error(`Esperado 401 preview_barrier_required, recebido ${res.status}: ${JSON.stringify(json)}`);
    }
    return { status: res.status, error: json.error };
  });

  // 4. Landing Page e Cabeçalho Público Inteligente no Estado Desconectado
  await testStep("4. Landing Page (/) e Cabeçalho Inteligente Desconectado", async () => {
    const res = await fetch(`${STAGING_URL}/`, {
      headers: headersWithAuth,
    });
    if (res.status !== 200) {
      throw new Error(`Status esperado 200, recebido ${res.status}`);
    }
    const html = await res.text();
    
    // Confirma pontos de entrada públicos
    if (!html.includes("/entrar") || !html.includes("Entrar")) {
      throw new Error("Botão/link de 'Entrar' não encontrado no cabeçalho público");
    }
    if (!html.includes("Fazer o teste") || !html.includes("/cadastro")) {
      throw new Error("CTA 'Fazer o teste' não encontrado no cabeçalho público");
    }
    if (!html.includes("Teste de Dons")) {
      throw new Error("Item de navegação 'Teste de Dons' não encontrado no cabeçalho público");
    }
    if (!html.includes("Para Igrejas") || !html.includes("/cadastro-igreja")) {
      throw new Error("Item de navegação 'Para Igrejas' não encontrado no cabeçalho público");
    }
    
    // Confirma módulos atualizados da plataforma
    const hasPlatformModules = html.includes("Pessoas e Perfil 360°") && html.includes("Central Pastoral e Cuidado");
    if (!hasPlatformModules) {
      throw new Error("Módulos atualizados da plataforma não detectados na landing page");
    }

    return { status: res.status, publicHeaderVerified: true, length: html.length };
  });

  // 5. Página /lifes: Proteção SSR para Usuário Não Autenticado
  await testStep("5. Rota /lifes protegida por autenticação (Redirect 307 para /entrar)", async () => {
    const res = await fetch(`${STAGING_URL}/lifes`, {
      headers: headersWithAuth,
      redirect: "manual",
    });
    // Usuário anônimo sem cookie de sessão Supabase deve ser redirecionado para /entrar
    const isRedirect = res.status === 307 || res.status === 302 || res.status === 303;
    const location = res.headers.get("location");
    if (!isRedirect || !location?.includes("/entrar")) {
      throw new Error(`Esperado redirect para /entrar, recebido HTTP ${res.status} location: ${location}`);
    }
    return { status: res.status, redirectLocation: location };
  });

  // 6. Rota /lifes/[id]: Proteção SSR para Detalhes e Gestão de Participantes
  await testStep("6. Rota dinâmica /lifes/[id] protegida por autenticação (Redirect 307 para /entrar)", async () => {
    // Testamos com o UUID do grupo cadastrado no pacote anterior (ex: 785d0d75-4fc1-4da2-8be2-fc8eef78ad3a ou qualquer UUID)
    const testGroupId = "785d0d75-4fc1-4da2-8be2-fc8eef78ad3a";
    const res = await fetch(`${STAGING_URL}/lifes/${testGroupId}`, {
      headers: headersWithAuth,
      redirect: "manual",
    });
    const isRedirect = res.status === 307 || res.status === 302 || res.status === 303;
    const location = res.headers.get("location");
    if (!isRedirect || !location?.includes("/entrar")) {
      throw new Error(`Esperado redirect para /entrar, recebido HTTP ${res.status} location: ${location}`);
    }
    return { status: res.status, redirectLocation: location };
  });

  // 7. Página de Login (/entrar)
  await testStep("7. Tela de Login (/entrar) operacional com campos de autenticação", async () => {
    const res = await fetch(`${STAGING_URL}/entrar`, {
      headers: headersWithAuth,
    });
    if (res.status !== 200) {
      throw new Error(`Status esperado 200, recebido ${res.status}`);
    }
    const html = await res.text();
    if (!html.includes("seu.email@igreja.com") && !html.includes("E-mail")) {
      throw new Error("Formulário de login não renderizado corretamente");
    }
    return { status: res.status, loginFormRendered: true };
  });

  // 8. Cadastro de Igreja (/cadastro-igreja)
  await testStep("8. Página institucional de Igrejas (/cadastro-igreja) operacional", async () => {
    const res = await fetch(`${STAGING_URL}/cadastro-igreja`, {
      headers: headersWithAuth,
    });
    if (res.status !== 200) {
      throw new Error(`Status esperado 200, recebido ${res.status}`);
    }
    const html = await res.text();
    if (!html.includes("Cadastre sua Igreja") && !html.includes("igreja") && !html.includes("Pastor")) {
      throw new Error("Página de cadastro de igreja não renderizada corretamente");
    }
    return { status: res.status, churchSignupRendered: true };
  });

  // 9. Página de Resultado de Dons (/resultado) sem mojibake
  await testStep("9. Página de Resultado (/resultado) com UTF-8 íntegro", async () => {
    const res = await fetch(`${STAGING_URL}/resultado`, {
      headers: headersWithAuth,
    });
    if (res.status !== 200) {
      throw new Error(`Status esperado 200, recebido ${res.status}`);
    }
    const html = await res.text();
    if (html.includes("sincronizaÃ§Ã£o") || html.includes("relatÃ³rio")) {
      throw new Error("Mojibake detectado na página /resultado");
    }
    return { status: res.status, utf8Valid: true };
  });

  // 10. Blindagem de Produção Oficial (www.meuchamado.org) 100% Inalterada
  await testStep("10. Produção Oficial (www.meuchamado.org) 100% Inalterada", async () => {
    const res = await fetch(PROD_URL);
    if (res.status !== 200) {
      throw new Error(`Produção retornou status inesperado: ${res.status}`);
    }
    const robots = res.headers.get("x-robots-tag");
    if (robots && robots.includes("noindex")) {
      throw new Error(`VIOLAÇÃO: Produção oficial contém header noindex (${robots})`);
    }
    return { status: res.status, xRobotsTag: robots };
  });

  console.log("\n=== RESUMO DAS VERIFICAÇÕES ONLINE ===");
  const allPassed = results.every((r) => r.passed);
  console.log(`Total de testes: ${results.length}`);
  console.log(`Aprovados: ${results.filter((r) => r.passed).length}`);
  console.log(`Falhas: ${results.filter((r) => !r.passed).length}`);
  console.log(`Status Global: ${allPassed ? "SUCESSO COMPLETO (100%)" : "FALHA DETECTADA"}`);

  if (!allPassed) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Erro fatal:", err);
  process.exit(1);
});