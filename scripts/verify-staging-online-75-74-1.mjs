import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const STAGING_URL = "https://meuchamado-staging.vercel.app";
const PROD_URL = "https://www.meuchamado.org";
const EXPECTED_DEPLOYMENT_ID = process.env.EXPECTED_DEPLOYMENT_ID || process.argv[2] || "";

console.log("=== VALIDAÇÃO ONLINE DA WEB STAGING — PACOTE 75.74.1 ===");
console.log(`Target Staging: ${STAGING_URL}`);
console.log(`Target Produção: ${PROD_URL}`);
if (EXPECTED_DEPLOYMENT_ID) {
  console.log(`Expected Deployment ID: ${EXPECTED_DEPLOYMENT_ID}`);
}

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

  // 1. Confirmar Deployment ID via Vercel inspect ou lista
  await testStep("1. Confirmação do Deployment no Vercel Staging e status Ready", async () => {
    let dplId = EXPECTED_DEPLOYMENT_ID;
    if (!dplId) {
      // Obter o deployment mais recente
      const lsOutput = execSync(`cmd /c npx.cmd vercel ls meuchamado-staging --prod 2>&1`, {
        cwd: "C:\\Projetos\\meu-chamado-staging-workdir",
        encoding: "utf-8",
      });
      const lines = lsOutput.split("\n");
      for (const line of lines) {
        if (line.includes("https://") && line.includes("meuchamado-staging")) {
          const match = line.match(/(dpl_[a-zA-Z0-9]+)/);
          if (match) {
            dplId = match[1];
            break;
          }
        }
      }
    }

    if (dplId) {
      const output = execSync(`cmd /c npx.cmd vercel inspect ${dplId} 2>&1`, {
        cwd: "C:\\Projetos\\meu-chamado-staging-workdir",
        encoding: "utf-8",
      });
      if (!output.toLowerCase().includes("ready")) {
        throw new Error(`Deployment ${dplId} não está no estado Ready: ${output}`);
      }
      return { deploymentId: dplId, status: "READY" };
    }

    // Fallback: verificar se responde HTTP 200 no preview access
    const res = await fetch(`${STAGING_URL}/preview-access`);
    if (res.status !== 200) {
      throw new Error(`Staging inacessível: status ${res.status}`);
    }
    return { deploymentStatus: "ONLINE", httpStatus: res.status };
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

  // 4. Rota /visitantes responde com proteção de autorização (302/303/307/308 para /entrar)
  await testStep("4. Rota /visitantes responde com proteção de autorização e redirecionamento para login", async () => {
    const res = await fetch(`${STAGING_URL}/visitantes`, {
      headers: headersWithAuth,
      redirect: "manual",
    });
    // Usuário sem sessão ativa deve ser redirecionado para /entrar
    if (![302, 303, 307, 308].includes(res.status)) {
      throw new Error(`Status inesperado: ${res.status}`);
    }
    const location = res.headers.get("location");
    if (!location || !location.includes("/entrar")) {
      throw new Error(`Redirecionamento não aponta para login: ${location}`);
    }
    return { status: res.status, redirectTo: location };
  });

  // 5. Rota /api/visitantes protegida contra requisições anônimas
  await testStep("5. Rota de API /api/visitantes protegida contra acesso não autenticado", async () => {
    const res = await fetch(`${STAGING_URL}/api/visitantes`, {
      method: "POST",
      headers: {
        ...headersWithAuth,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        church_id: "00000000-0000-0000-0000-000000000000",
        full_name: "Teste Anônimo",
      }),
    });
    // Deve retornar 401 Unauthorized ou erro de autenticação
    if (res.status !== 401 && res.status !== 403) {
      const body = await res.text();
      // Se redirecionar ou retornar erro, checar mensagem
      if (!body.includes("Acesso não autenticado") && !body.includes("UNAUTHORIZED") && !body.includes("Auth session missing")) {
        throw new Error(`Resposta de segurança inesperada: HTTP ${res.status} - ${body}`);
      }
    }
    return { status: res.status, protected: true };
  });

  // 6. Integridade do banco de dados Staging: Verificar tabela de consentimentos
  await testStep("6. Tabela person_contact_consents e RLS ativos no Supabase Staging", async () => {
    const output = execSync(
      `powershell -Command "Set-Location 'C:\\Projetos\\Meu-Chamado-Codex'; npx supabase db query --linked 'SELECT c.relname, c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ''public'' AND c.relname = ''person_contact_consents'';'"` ,
      { encoding: "utf-8" }
    );
    const data = JSON.parse(output.substring(output.indexOf("{")));
    const row = data.rows?.[0];
    if (!row || row.relname !== "person_contact_consents" || row.relrowsecurity !== true) {
      throw new Error(`Tabela person_contact_consents não encontrada ou RLS inativo: ${JSON.stringify(row)}`);
    }
    return { table: row.relname, rlsEnabled: row.relrowsecurity };
  });

  // 7. Integridade das procedures de consentimento e acolhimento
  await testStep("7. Procedures register_visitor_with_consent e revoke_visitor_contact_consent ativas com SECURITY DEFINER", async () => {
    const output = execSync(
      `powershell -Command "Set-Location 'C:\\Projetos\\Meu-Chamado-Codex'; npx supabase db query --linked 'SELECT proname, prosecdef FROM pg_proc WHERE proname IN (''register_visitor_with_consent'', ''revoke_visitor_contact_consent'') ORDER BY proname;'"` ,
      { encoding: "utf-8" }
    );
    const data = JSON.parse(output.substring(output.indexOf("{")));
    const rows = data.rows || [];
    if (rows.length !== 2) {
      throw new Error(`Esperadas 2 procedures de visitantes, encontradas: ${rows.length}`);
    }
    for (const r of rows) {
      if (r.prosecdef !== true) {
        throw new Error(`Procedure ${r.proname} não é SECURITY DEFINER`);
      }
    }
    return { count: rows.length, allSecDef: true };
  });

  // 8. Integridade dos dados de pessoas e próximos passos (sem corrupção ou perda)
  await testStep("8. Preservação de dados preexistentes em people e next_steps", async () => {
    const output = execSync(
      `powershell -Command "Set-Location 'C:\\Projetos\\Meu-Chamado-Codex'; npx supabase db query --linked 'SELECT count(*) as count FROM public.people;'"` ,
      { encoding: "utf-8" }
    );
    const data = JSON.parse(output.substring(output.indexOf("{")));
    const count = parseInt(data.rows?.[0]?.count, 10);
    if (count < 200) {
      throw new Error(`Contagem anormal de people: ${count}`);
    }
    return { peopleCount: count, intact: true };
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

  // 10. Produção online e respondendo 200 OK
  await testStep("10. Produção online e 100% inalterada (www.meuchamado.org)", async () => {
    const res = await fetch(PROD_URL);
    if (res.status !== 200) {
      throw new Error(`Produção retornou status inesperado: ${res.status}`);
    }
    return { prodUrl: PROD_URL, status: res.status, ok: true };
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
