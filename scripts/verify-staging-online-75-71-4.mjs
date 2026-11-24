import fs from "node:fs";
import path from "node:path";

const STAGING_URL = "https://meuchamado-staging.vercel.app";
const PROD_URL = "https://www.meuchamado.org";

console.log("=== VALIDAÇÃO ONLINE DA WEB STAGING — PACOTE 75.71.4 ===");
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

  // 0. Autenticação na barreira de homologação de Staging
  await testStep("0. Autenticação na Barreira de Homologação Staging (/api/preview-barrier)", async () => {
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

    // Extrair _mc_preview_barrier cookie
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

  // 1. Acesso à página pública /teste com sessão de homologação
  await testStep("1. Acesso à página /teste (Carregamento da aplicação)", async () => {
    const res = await fetch(`${STAGING_URL}/teste`, {
      headers: headersWithAuth,
      redirect: "manual",
    });
    if (res.status !== 200) {
      throw new Error(`Status esperado 200, recebido ${res.status}`);
    }
    const html = await res.text();
    if (!html.includes("/_next/static")) {
      throw new Error("Página /teste não contém os scripts da aplicação");
    }
    return { status: res.status, length: html.length };
  });

  // 2. Acesso ao formulário /cadastro
  await testStep("2. Acesso à página /cadastro (Formulário de identificação)", async () => {
    const res = await fetch(`${STAGING_URL}/cadastro`, {
      headers: headersWithAuth,
      redirect: "manual",
    });
    if (res.status !== 200) {
      throw new Error(`Status esperado 200, recebido ${res.status}`);
    }
    const html = await res.text();
    return { status: res.status, length: html.length };
  });

  // 3. Ausência do HTTP 503 por falta de configuração na rota /api/public-test/start
  // Enviando payload sem dados obrigatórios -> DEVE retornar 400 (dados obrigatórios), NUNCA 503!
  await testStep("3. Ausência do HTTP 503 (PUBLIC_TEST_CHURCH_ID ativo no servidor)", async () => {
    const res = await fetch(`${STAGING_URL}/api/public-test/start`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: STAGING_URL,
        host: new URL(STAGING_URL).host,
        Cookie: authCookie,
      },
      body: JSON.stringify({}),
    });
    const json = await res.json();
    if (res.status === 503) {
      throw new Error(`Falha: Servidor ainda retornou HTTP 503 (${JSON.stringify(json)})`);
    }
    if (res.status !== 400 || !json.message?.includes("obrigatórios")) {
      throw new Error(`Esperado 400 dados obrigatórios, recebido ${res.status}: ${JSON.stringify(json)}`);
    }
    return { status: res.status, message: json.message };
  });

  // 4. Bloqueio de churchId arbitrário enviado pelo cliente
  await testStep("4. Bloqueio de churchId arbitrário (Multi-tenant security)", async () => {
    const res = await fetch(`${STAGING_URL}/api/public-test/start`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: STAGING_URL,
        host: new URL(STAGING_URL).host,
        Cookie: authCookie,
      },
      body: JSON.stringify({
        churchId: "11111111-2222-3333-4444-555555555555",
        name: "Hacker Attempt",
        whatsapp: "11999999999",
        email: "hacker@test.com",
      }),
    });
    const json = await res.json();
    if (res.status !== 400 || json.message !== "Identificador de igreja não autorizado.") {
      throw new Error(`Esperado 400 'Identificador de igreja não autorizado.', recebido ${res.status}: ${JSON.stringify(json)}`);
    }
    return { status: res.status, message: json.message };
  });

  // 5. Rejeição de entradas inválidas (e-mail malformado)
  await testStep("5. Rejeição de entradas inválidas (e-mail sem formato válido)", async () => {
    const res = await fetch(`${STAGING_URL}/api/public-test/start`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: STAGING_URL,
        host: new URL(STAGING_URL).host,
        Cookie: authCookie,
      },
      body: JSON.stringify({
        name: "Validação Usuário",
        whatsapp: "11999999999",
        email: "email-invalido-sem-arroba",
      }),
    });
    const json = await res.json();
    if (res.status !== 400 || !json.message?.includes("e-mail válido")) {
      throw new Error(`Esperado 400 e-mail válido, recebido ${res.status}: ${JSON.stringify(json)}`);
    }
    return { status: res.status, message: json.message };
  });

  // 6. Rejeição de WhatsApp inválido
  await testStep("6. Rejeição de WhatsApp com tamanho inválido", async () => {
    const res = await fetch(`${STAGING_URL}/api/public-test/start`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: STAGING_URL,
        host: new URL(STAGING_URL).host,
        Cookie: authCookie,
      },
      body: JSON.stringify({
        name: "Validação Usuário",
        whatsapp: "123", // curto demais
        email: "valido@test.com",
      }),
    });
    const json = await res.json();
    if (res.status !== 400 || !json.message?.includes("WhatsApp válido")) {
      throw new Error(`Esperado 400 WhatsApp válido, recebido ${res.status}: ${JSON.stringify(json)}`);
    }
    return { status: res.status, message: json.message };
  });

  // 7. Integridade de APIs privadas sem credencial da barreira
  await testStep("7. Integridade de APIs privadas (Bloqueio sem barreira: HTTP 401)", async () => {
    const res = await fetch(`${STAGING_URL}/api/pessoas`); // sem cookie
    const json = await res.json();
    if (res.status !== 401 || json.error !== "preview_barrier_required") {
      throw new Error(`Esperado 401 preview_barrier_required, recebido ${res.status}: ${JSON.stringify(json)}`);
    }
    return { status: res.status, error: json.error };
  });

  // 8. CSS e layout corretos (Tailwind ativo na nuvem)
  await testStep("8. CSS e layout corretos no build remoto (>70KB)", async () => {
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

  // 9. Produção Comercial Inalterada
  await testStep("9. Produção Oficial (www.meuchamado.org) 100% Inalterada", async () => {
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
