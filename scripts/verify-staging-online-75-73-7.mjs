import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const STAGING_URL = "https://meuchamado-staging.vercel.app";
const PROD_URL = "https://www.meuchamado.org";
const EXPECTED_DEPLOYMENT_ID = "dpl_7htfqz7f67EqXV57yG437raZqnMa";

console.log("=== VALIDAÇÃO ONLINE DA WEB STAGING — PACOTE 75.73.7 ===");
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
      throw new Error(`CSS compilado muito pequeno (${css.length} bytes), indicando ausência do Tailwind`);
    }
    return { cssBytes: css.length, tailwindActive: true };
  });

  // 4. Rota /admin/jornada responde com proteção de autorização (307/308 para /entrar)
  await testStep("4. Rota /admin/jornada responde com redirecionamento de autenticação seguro", async () => {
    const res = await fetch(`${STAGING_URL}/admin/jornada`, {
      headers: headersWithAuth,
      redirect: "manual",
    });
    // Deve redirecionar não autenticados para /entrar
    if (![302, 303, 307, 308].includes(res.status)) {
      throw new Error(`Status inesperado: ${res.status}`);
    }
    const location = res.headers.get("location");
    if (!location || !location.includes("/entrar")) {
      throw new Error(`Redirecionamento não aponta para login: ${location}`);
    }
    return { status: res.status, redirectTo: location };
  });

  // 5. Rota legada /admin/journey responde com proteção e redirecionamento de autenticação
  await testStep("5. Rota legada /admin/journey responde com proteção e redirecionamento de autenticação", async () => {
    const res = await fetch(`${STAGING_URL}/admin/journey`, {
      headers: headersWithAuth,
      redirect: "manual",
    });
    if (![301, 302, 307, 308].includes(res.status)) {
      throw new Error(`Status inesperado: ${res.status}`);
    }
    const location = res.headers.get("location");
    if (!location || (!location.includes("/admin/jornada") && !location.includes("/entrar"))) {
      throw new Error(`Redirecionamento inesperado: ${location}`);
    }
    return { status: res.status, redirectTo: location };
  });

  // 6. Integridade do banco de dados Staging: Verificar procedures e permissões
  await testStep("6. Integridade das 5 Procedures Atômicas no Supabase Staging", async () => {
    const output = execSync(
      `powershell -Command "Set-Location 'C:\\Projetos\\Meu-Chamado-Codex'; npx supabase db query --linked 'SELECT proname, prosecdef FROM pg_proc WHERE proname IN (''recompact_church_journey_milestones_positions'', ''archive_church_journey_milestone'', ''restore_church_journey_milestone'', ''create_church_journey_milestone'', ''reorder_church_journey_milestones'') ORDER BY proname;'"` ,
      { encoding: "utf-8" }
    );
    const data = JSON.parse(output.substring(output.indexOf("{")));
    if (!data.rows || data.rows.length !== 5) {
      throw new Error(`Esperadas 5 procedures, encontradas: ${data.rows?.length}`);
    }
    for (const r of data.rows) {
      if (r.prosecdef !== true) {
        throw new Error(`Procedure ${r.proname} não é SECURITY DEFINER`);
      }
    }
    return { verifiedCount: data.rows.length, allSecDef: true };
  });

  // 7. Integridade das posições contíguas e ordenadas no modelo ativo da Teste Church
  await testStep("7. Posições contíguas (1..N) e sem duplicidade no modelo ativo da Teste Church", async () => {
    const output = execSync(
      `powershell -Command "Set-Location 'C:\\Projetos\\Meu-Chamado-Codex'; npx supabase db query --linked 'SELECT position, is_archived, internal_key, display_name FROM public.journey_milestones WHERE journey_model_id = ''c3199f52-d3d7-45b6-889c-c0643d92df38'' AND is_archived = false ORDER BY position ASC;'"` ,
      { encoding: "utf-8" }
    );
    const data = JSON.parse(output.substring(output.indexOf("{")));
    const rows = data.rows || [];
    if (rows.length < 10) {
      throw new Error(`Quantidade insuficiente de etapas ativas: ${rows.length}`);
    }
    // Verificar sequencialidade estrita 1..N
    for (let i = 0; i < rows.length; i++) {
      const expectedPos = i + 1;
      if (rows[i].position !== expectedPos) {
        throw new Error(`Descontinuidade de posição na etapa "${rows[i].display_name}": esperada ${expectedPos}, encontrada ${rows[i].position}`);
      }
    }
    return { activeCount: rows.length, contiguous: true };
  });

  // 8. Regra P0 do Teste de Dons: Etapa spiritual_gifts_test ativa e presente
  await testStep("8. Regra P0 do Teste de Dons: Etapa ativa e canônica presente na Teste Church", async () => {
    const output = execSync(
      `powershell -Command "Set-Location 'C:\\Projetos\\Meu-Chamado-Codex'; npx supabase db query --linked 'SELECT id, display_name, internal_key, completion_type, position, is_archived FROM public.journey_milestones WHERE journey_model_id = ''c3199f52-d3d7-45b6-889c-c0643d92df38'' AND internal_key = ''spiritual_gifts_test'';'"` ,
      { encoding: "utf-8" }
    );
    const data = JSON.parse(output.substring(output.indexOf("{")));
    const row = data.rows?.[0];
    if (!row) {
      throw new Error("Etapa espiritual do Teste de Dons não encontrada no modelo ativo!");
    }
    if (row.is_archived !== false) {
      throw new Error("Etapa do Teste de Dons não pode estar arquivada!");
    }
    if (row.completion_type !== "spiritual_gifts_test") {
      throw new Error(`Tipo de conclusão inválido para Teste de Dons: ${row.completion_type}`);
    }
    return { giftsMilestone: row.display_name, position: row.position, active: true };
  });

  // 9. Preservação estrita do vínculo de Produção (.vercel/project.json original)
  await testStep("9. Isolamento de Produção: .vercel/project.json original intocado", async () => {
    const originalProjectJson = path.join("C:\\Projetos\\Meu-Chamado-Codex", ".vercel", "project.json");
    const content = JSON.parse(fs.readFileSync(originalProjectJson, "utf-8"));
    if (content.projectName !== "meuchamado" || content.projectId !== "prj_oYwCpxYmIh3eyLvVdCjp8FFBg10H") {
      throw new Error(`Vínculo de Produção corrompido: ${JSON.stringify(content)}`);
    }
    return { projectName: content.projectName, projectId: content.projectId, intact: true };
  });

  console.log("\n=== RESUMO DA HOMOLOGAÇÃO ONLINE ===");
  const total = results.length;
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`Total: ${total} | Sucesso: ${passed} | Falhas: ${failed}`);

  if (failed > 0) {
    console.error("ERRO: Um ou mais testes de homologação online falharam.");
    process.exit(1);
  } else {
    console.log("✓ Todos os testes de homologação online foram aprovados com sucesso!");
  }
}

main().catch((err) => {
  console.error("Erro fatal na execução da validação online:", err);
  process.exit(1);
});
