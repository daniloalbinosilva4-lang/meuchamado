import fs from "fs";

const keyFilePath = "C:\\Projetos\\.preview-access-staging.key";
if (!fs.existsSync(keyFilePath)) {
  console.error("ERRO: Arquivo de chave não encontrado em " + keyFilePath);
  process.exit(1);
}

const keyFileRaw = fs.readFileSync(keyFilePath, "utf8");
let newPassword = "";
for (const line of keyFileRaw.split("\n")) {
  const trimmed = line.trim();
  if (trimmed.startsWith("PREVIEW_ACCESS_PASSWORD=")) {
    newPassword = trimmed.slice("PREVIEW_ACCESS_PASSWORD=".length).trim();
  }
}

if (!newPassword) {
  console.error("ERRO: PREVIEW_ACCESS_PASSWORD não encontrada no arquivo!");
  process.exit(1);
}

const oldPassword = "mc_preview_457977bc3cf6b6b79034c6e5afe0093118a1";

console.log("=== INICIANDO VALIDAÇÃO ONLINE DA BARREIRA DE HOMOLOGAÇÃO ===");
console.log("Chave carregada do arquivo local seguro fora do repositório.");
console.log("Comprimento da nova senha:", newPassword.length);

async function runTests() {
  let passed = 0;
  let failed = 0;

  // Test 1: POST /api/preview-barrier with OLD password
  console.log("\n[TESTE 1] Tentando autenticação com a SENHA ANTIGA (revogada)...");
  try {
    const resOld = await fetch("https://meuchamado-staging.vercel.app/api/preview-barrier", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: oldPassword }),
    });
    const dataOld = await resOld.json();
    if (resOld.status === 401 && dataOld.error && dataOld.error.includes("Senha de acesso incorreta")) {
      console.log(`✓ SUCESSO: Senha antiga rejeitada com HTTP 401: "${dataOld.error}" (Tentativas restantes: ${dataOld.remainingAttempts}).`);
      passed++;
    } else {
      console.error(`✗ FALHA: Resposta inesperada: HTTP ${resOld.status}`, dataOld);
      failed++;
    }
  } catch (err) {
    console.error("✗ FALHA no Teste 1:", err.message);
    failed++;
  }

  // Test 2: POST /api/preview-barrier with NEW password
  console.log("\n[TESTE 2] Tentando autenticação com a NOVA SENHA...");
  let cookieHeader = null;
  try {
    const resNew = await fetch("https://meuchamado-staging.vercel.app/api/preview-barrier", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: newPassword }),
    });
    const dataNew = await resNew.json();
    const setCookie = resNew.headers.get("set-cookie");

    if (resNew.status === 200 && dataNew.ok === true) {
      console.log(`✓ SUCESSO: Nova senha aceita com HTTP 200: "${dataNew.message}".`);
      console.log("Set-Cookie presente:", !!setCookie);
      if (setCookie && setCookie.includes("_mc_preview_barrier=")) {
        cookieHeader = setCookie.split(";")[0];
        console.log("✓ Cookie de barreira _mc_preview_barrier emitido com sucesso.");
      }
      passed++;
    } else {
      console.error(`✗ FALHA: Nova senha rejeitada: HTTP ${resNew.status}`, dataNew);
      failed++;
    }
  } catch (err) {
    console.error("✗ FALHA no Teste 2:", err.message);
    failed++;
  }

  // Test 3: GET /api/pessoas WITHOUT barrier cookie
  console.log("\n[TESTE 3] Acesso a /api/pessoas SEM cookie de barreira...");
  try {
    const resNoCookie = await fetch("https://meuchamado-staging.vercel.app/api/pessoas");
    const dataNoCookie = await resNoCookie.json();
    if (resNoCookie.status === 401 && dataNoCookie.error === "preview_barrier_required") {
      console.log("✓ SUCESSO: API bloqueada corretamente com HTTP 401 (preview_barrier_required).");
      passed++;
    } else {
      console.error(`✗ FALHA: Bloqueio ausente ou incorreto: HTTP ${resNoCookie.status}`, dataNoCookie);
      failed++;
    }
  } catch (err) {
    console.error("✗ FALHA no Teste 3:", err.message);
    failed++;
  }

  // Test 4: GET /api/pessoas WITH barrier cookie
  console.log("\n[TESTE 4] Acesso a /api/pessoas COM cookie de barreira...");
  if (!cookieHeader) {
    console.error("✗ IGNORADO: Cookie não disponível do Teste 2.");
    failed++;
  } else {
    try {
      const resWithCookie = await fetch("https://meuchamado-staging.vercel.app/api/pessoas", {
        headers: {
          Cookie: cookieHeader,
        },
      });
      const text = await resWithCookie.text();
      let isBarrierBlocked = false;
      try {
        const json = JSON.parse(text);
        if (json.error === "preview_barrier_required") isBarrierBlocked = true;
      } catch (e) {}

      if (!isBarrierBlocked) {
        console.log(`✓ SUCESSO: Barreira transposta com o cookie! Resposta HTTP ${resWithCookie.status} recebida da aplicação.`);
        passed++;
      } else {
        console.error("✗ FALHA: Cookie de barreira rejeitado.");
        failed++;
      }
    } catch (err) {
      console.error("✗ FALHA no Teste 4:", err.message);
      failed++;
    }
  }

  // Test 5: GET Production www.meuchamado.org
  console.log("\n[TESTE 5] Verificando integridade da Produção (https://www.meuchamado.org)...");
  try {
    const resProd = await fetch("https://www.meuchamado.org", {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
    });
    const robots = resProd.headers.get("x-robots-tag");
    if (resProd.status === 200 && (!robots || !robots.includes("noindex"))) {
      console.log(`✓ SUCESSO: Produção respondendo HTTP 200 OK sem restrições de noindex.`);
      passed++;
    } else {
      console.error(`✗ FALHA: Produção com status inesperado: HTTP ${resProd.status}, robots: ${robots}`);
      failed++;
    }
  } catch (err) {
    console.error("✗ FALHA no Teste 5:", err.message);
    failed++;
  }

  console.log(`\n=== RESUMO: ${passed} APROVADOS, ${failed} FALHAS ===`);
  if (failed > 0) process.exit(1);
}

runTests();
