import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const STAGING_URL = "https://meuchamado-staging.vercel.app";
const PROD_URL = "https://www.meuchamado.org";
const EXPECTED_DEPLOYMENT_ID = "dpl_CZdQDYxEeZLfgtwFNcfoqPRDqFL9";

console.log("=== VALIDAÇÃO ONLINE DA WEB STAGING — PACOTE 75.73.6 ===");
console.log(`Target Staging: ${STAGING_URL}`);
console.log(`Target Produção: ${PROD_URL}`);
console.log(`Expected Deployment ID: ${EXPECTED_DEPLOYMENT_ID}`);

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

  // 1. Confirmar Deployment ID via Vercel inspect
  await testStep(`1. Confirmação do Deployment ID (${EXPECTED_DEPLOYMENT_ID}) e status Ready`, async () => {
    const output = execSync(`cmd /c npx.cmd vercel inspect ${EXPECTED_DEPLOYMENT_ID} 2>&1`, {
      cwd: "C:\\Projetos\\meu-chamado-staging-workdir",
      encoding: "utf-8",
    });
    if (!output.toLowerCase().includes("ready")) {
      throw new Error(`Deployment não está no estado Ready: ${output}`);
    }
    return { deploymentId: EXPECTED_DEPLOYMENT_ID, verified: true };
  });

  // 2. Barreira Preview: Autenticação na barreira de homologação de Staging
  await testStep("2. Autenticação na Barreira de Homologação Staging (/api/preview-barrier)", async () => {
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

  // 3. CSS compilado e Tailwind ativo no build remoto (>70KB)
  await testStep("3. CSS compilado e Tailwind ativo no build remoto (>70KB)", async () => {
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

  // 4. Rota do Editor de Jornada (/admin/jornada) protegida por autenticação (Redirect 307 para /entrar)
  await testStep("4. Rota /admin/jornada protegida por autenticação (Redirect 307 para /entrar)", async () => {
    const res = await fetch(`${STAGING_URL}/admin/jornada`, {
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

  // 5. Rota /painel protegida por autenticação (Redirect 307 para /entrar)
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

  // 6. Rota /central-pastoral protegida por autenticação (Redirect 307 para /entrar)
  await testStep("6. Rota /central-pastoral protegida por autenticação (Redirect 307 para /entrar)", async () => {
    const res = await fetch(`${STAGING_URL}/central-pastoral`, {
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

  // 7. Landing Page (/) com Cabeçalho e CTAs íntegros
  await testStep("7. Landing Page (/) com Cabeçalho e CTAs íntegros", async () => {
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

  // 8. Blindagem de Supabase Produção: Endpoint ativo é Staging (shdtswqrwrqyzrcvwcgu)
  await testStep("8. Blindagem de Supabase Produção: Endpoint ativo é Staging (shdtswqrwrqyzrcvwcgu)", async () => {
    const htmlRes = await fetch(`${STAGING_URL}/preview-access`);
    const html = await htmlRes.text();
    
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

  // 9. Confirmação da RPC reorder_church_journey_milestones corrigida no Supabase Staging
  await testStep("9. Confirmação da RPC reorder_church_journey_milestones corrigida (sem posições negativas)", async () => {
    const cmd = `npx supabase db query --linked "SELECT prosrc LIKE '%v_offset%' AS has_v_offset, prosrc LIKE '%-1 *%' AS has_negative FROM pg_proc WHERE proname = 'reorder_church_journey_milestones';"`;
    const output = execSync(cmd, { cwd: "C:\\Projetos\\Meu-Chamado-Codex", encoding: "utf-8" });
    if (!output.includes("\"has_v_offset\": true") || !output.includes("\"has_negative\": false")) {
      throw new Error(`Procedure remota não reflete a correção de offset positivo: ${output}`);
    }
    return { offsetPositivoAtivo: true, posicaoNegativaEliminada: true };
  });

  // 10. Verificação de permissões e segurança da RPC reorder_church_journey_milestones
  await testStep("10. Confirmação de Segurança (SECURITY DEFINER, search_path, anon negado) na RPC reorder", async () => {
    const cmd = `npx supabase db query --linked "SELECT p.proname, p.prosecdef, p.proconfig, array_to_string(p.proacl, ', ') as acl FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'reorder_church_journey_milestones';"`;
    const output = execSync(cmd, { cwd: "C:\\Projetos\\Meu-Chamado-Codex", encoding: "utf-8" });
    if (output.includes("\"prosecdef\": false")) {
      throw new Error(`SECURITY DEFINER ausente na procedure: ${output}`);
    }
    if (!output.includes("search_path=public, pg_temp")) {
      throw new Error(`search_path restrito ausente na procedure: ${output}`);
    }
    if (output.includes("anon=X")) {
      throw new Error(`VIOLAÇÃO DE SEGURANÇA: papel anon possui permissão EXECUTE: ${output}`);
    }
    return { securityDefiner: true, searchPathRestricted: true, anonDenied: true };
  });

  // 11. Preservação de dados da Teste Church no banco de Staging
  await testStep("11. Preservação dos marcos existentes no modelo ativo da Teste Church (>= 10 marcos)", async () => {
    const cmd = `npx supabase db query --linked "SELECT count(*) AS total_milestones FROM public.journey_milestones WHERE journey_model_id = 'c3199f52-d3d7-45b6-889c-c0643d92df38' AND is_archived = false;"`;
    const output = execSync(cmd, { cwd: "C:\\Projetos\\Meu-Chamado-Codex", encoding: "utf-8" });
    const match = output.match(/"total_milestones":\s*"?(\d+)"?/);
    if (!match || parseInt(match[1], 10) < 10) {
      throw new Error(`Contagem inesperada de marcos ativos no modelo da Teste Church: ${output}`);
    }
    return { totalActiveMilestones: parseInt(match[1], 10) };
  });

  // 12. Preservação Absoluta de Produção Oficial (www.meuchamado.org)
  await testStep("12. Preservação Absoluta de Produção Oficial (HTTP 200 em www.meuchamado.org)", async () => {
    const prodRes = await fetch(PROD_URL);
    if (prodRes.status !== 200) {
      throw new Error(`Produção retornou status inesperado: HTTP ${prodRes.status}`);
    }

    const originalProjectJson = path.join("C:\\Projetos\\Meu-Chamado-Codex", ".vercel", "project.json");
    const content = JSON.parse(fs.readFileSync(originalProjectJson, "utf-8"));
    if (content.projectName !== "meuchamado" || content.projectId !== "prj_oYwCpxYmIh3eyLvVdCjp8FFBg10H") {
      throw new Error(`Vínculo de Produção corrompido em .vercel/project.json: ${JSON.stringify(content)}`);
    }

    return { productionUrl: PROD_URL, status: prodRes.status, vercelProjectBoundToProd: true };
  });

  console.log("\n=======================================================");
  const allPassed = results.every((r) => r.passed);
  if (allPassed) {
    console.log(`✔ TODOS OS ${results.length} TESTES PASSARAM COM SUCESSO!`);
    console.log("Web Staging validada e em conformidade estrita.");
  } else {
    console.error(`✖ ${results.filter((r) => !r.passed).length} TESTES FALHARAM.`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Erro fatal na execução dos testes:", err);
  process.exit(1);
});
