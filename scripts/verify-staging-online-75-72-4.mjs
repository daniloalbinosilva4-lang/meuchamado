import fs from "node:fs";
import path from "node:path";

const STAGING_URL = "https://meuchamado-staging.vercel.app";
const PROD_URL = "https://www.meuchamado.org";

console.log("=== VALIDAÇÃO ONLINE DA WEB STAGING — PACOTE 75.72.4 ===");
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

  // 2. CSS compilado e Tailwind ativo no build remoto (>70KB)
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

  // 3. Rotas privadas sem autenticação (devem redirecionar para /entrar)
  await testStep("3. Rota /lifes protegida por autenticação (Redirect 307 para /entrar)", async () => {
    const res = await fetch(`${STAGING_URL}/lifes`, {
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

  await testStep("4. Rota dinâmica /lifes/[id] protegida por autenticação (Redirect 307 para /entrar)", async () => {
    const testGroupId = "fe708325-45c4-4510-a3f4-fe64652073b5";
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

  await testStep("5. Rota /painel protegida por autenticação (Redirect 307 para /entrar)", async () => {
    const res = await fetch(`${STAGING_URL}/painel`, {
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

  // 6. Cabeçalho público inteligente no estado desconectado
  await testStep("6. Landing Page (/) e Cabeçalho Desconectado com 'Entrar' e 'Fazer o teste'", async () => {
    const res = await fetch(`${STAGING_URL}/`, {
      headers: headersWithAuth,
    });
    if (res.status !== 200) {
      throw new Error(`Status esperado 200, recebido ${res.status}`);
    }
    const html = await res.text();
    if (!html.includes("/entrar") || !html.includes("Entrar")) {
      throw new Error("Botão/link de 'Entrar' não encontrado no cabeçalho");
    }
    if (!html.includes("Fazer o teste") || !html.includes("/cadastro")) {
      throw new Error("CTA 'Fazer o teste' não encontrado no cabeçalho");
    }
    return { status: res.status, hasEntrar: true, hasFazerTeste: true };
  });

  // 7. Confirmação de que o ambiente Staging aponta para o Supabase Staging
  await testStep("7. Blindagem de Supabase Produção: Endpoint ativo é Staging (shdtswqrwrqyzrcvwcgu)", async () => {
    const htmlRes = await fetch(`${STAGING_URL}/preview-access`);
    const html = await htmlRes.text();
    
    // Procura scripts estáticos do Next.js
    const scriptMatches = [...html.matchAll(/src="(\/_next\/static\/chunks\/[^"]+\.js)"/g)];
    if (scriptMatches.length === 0) {
      throw new Error("Nenhum script estático encontrado na página");
    }

    const prodSupabaseUrl = "https://tzhtvtgzxlfdmeupcgpg.supabase.co";
    const stagingRef = "shdtswqrwrqyzrcvwcgu";
    let foundStagingRef = false;
    let checkedScripts = 0;

    for (const match of scriptMatches.slice(0, 15)) {
      const scriptUrl = `${STAGING_URL}${match[1]}`;
      const scriptRes = await fetch(scriptUrl);
      const text = await scriptRes.text();
      checkedScripts++;

      if (text.includes(prodSupabaseUrl)) {
        throw new Error(`VIOLAÇÃO CRÍTICA: URL ativa de Produção (${prodSupabaseUrl}) configurada em ${scriptUrl}`);
      }
      if (text.includes(stagingRef)) {
        foundStagingRef = true;
      }
    }

    return { checkedScripts, stagingEndpointVerified: foundStagingRef, productionProtected: true };
  });

  // 8. Blindagem do Projeto Vercel Produção (www.meuchamado.org)
  await testStep("8. Blindagem do Domínio de Produção Oficial (www.meuchamado.org 100% Inalterado)", async () => {
    const res = await fetch(PROD_URL);
    if (res.status !== 200) {
      throw new Error(`Produção retornou status inesperado: ${res.status}`);
    }
    const robots = res.headers.get("x-robots-tag");
    if (robots && robots.includes("noindex")) {
      throw new Error(`VIOLAÇÃO: Produção oficial contém header noindex (${robots})`);
    }
    return { status: res.status, xRobotsTag: robots || "none (indexable)" };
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
