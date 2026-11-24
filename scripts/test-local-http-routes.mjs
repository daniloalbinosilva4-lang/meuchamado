async function testRoutes() {
  const routes = [
    { name: "Página Inicial (Landing)", path: "/" },
    { name: "Entrar / Login", path: "/entrar" },
    { name: "Teste de Dons (Público)", path: "/teste" },
    { name: "Resultado de Dons", path: "/resultado" },
    { name: "Termos de Uso", path: "/termos" },
    { name: "Acesso Negado", path: "/acesso-negado" },
    { name: "Recuperar Senha", path: "/recuperar-senha" },
    { name: "Dashboard (Protegido)", path: "/painel" },
    { name: "Gestão de Pessoas (Protegido)", path: "/pessoas" },
    { name: "Central Pastoral (Protegido)", path: "/central-pastoral" },
    { name: "Pequenos Grupos (Protegido)", path: "/lifes" },
    { name: "Ministérios (Protegido)", path: "/ministerios" },
    { name: "Escalas Ministeriais (Protegido)", path: "/escalas" },
    { name: "Eventos e Inscrições (Protegido)", path: "/eventos" },
  ];

  console.log("================================================================================");
  console.log("   MEU CHAMADO — HOMOLOGAÇÃO HTTP REAL LOCAL (STAGING shdtswqrwrqyzrcvwcgu)   ");
  console.log("================================================================================");

  let successCount = 0;
  for (const r of routes) {
    const url = `http://localhost:3000${r.path}`;
    try {
      const res = await fetch(url, { redirect: "manual" });
      const location = res.headers.get("location") || "";
      const status = res.status;
      const isRedirect = status === 307 || status === 302 || status === 308;
      const isOk = status === 200;

      let verdict = "OK";
      if (r.path === "/painel" || r.path === "/pessoas" || r.path === "/central-pastoral" ||
          r.path === "/lifes" || r.path === "/ministerios" || r.path === "/escalas" || r.path === "/eventos") {
        // Rotas protegidas devem redirecionar para /entrar sem autenticação
        if (isRedirect && (location.includes("/entrar") || location.includes("/login"))) {
          verdict = "PROTEGIDO (Redirecionou para /entrar conforme esperado)";
        } else if (status === 200) {
          verdict = "ACESSO DIRETO (200 OK)";
        }
      } else {
        if (isOk) {
          verdict = "PÚBLICO ACESSÍVEL (200 OK)";
        } else if (isRedirect) {
          verdict = `REDIRECIONAMENTO (${status} -> ${location})`;
        }
      }

      console.log(`[HTTP ${status}] ${r.name.padEnd(35)} ${r.path.padEnd(20)} -> ${verdict} ${location ? `(${location})` : ""}`);
      successCount++;
    } catch (err) {
      console.error(`[FALHA] ${r.name} (${r.path}): ${err.message}`);
    }
  }

  console.log("================================================================================");
  console.log(`Total de rotas testadas com sucesso: ${successCount}/${routes.length}`);
  console.log("================================================================================");

  console.log("\n--- TESTANDO CABEÇALHOS HTTP DE SEGURANÇA E AMBIENTE (/termos) ---");
  try {
    const headerRes = await fetch("http://localhost:3000/termos");
    console.log(`X-Frame-Options: ${headerRes.headers.get("x-frame-options")}`);
    console.log(`X-Content-Type-Options: ${headerRes.headers.get("x-content-type-options")}`);
    console.log(`Referrer-Policy: ${headerRes.headers.get("referrer-policy")}`);
    console.log(`X-Robots-Tag: ${headerRes.headers.get("x-robots-tag")}`);
  } catch (e) {
    console.error("Erro ao inspecionar headers:", e.message);
  }

  console.log("\n--- TESTANDO ENDPOINTS DE API (PROTEÇÃO E VALIDAÇÃO) ---");
  // 1. POST /api/auth/select-church sem body
  try {
    const res1 = await fetch("http://localhost:3000/api/auth/select-church", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const json1 = await res1.json();
    console.log(`POST /api/auth/select-church (sem dados): [HTTP ${res1.status}] -> ${JSON.stringify(json1)}`);
  } catch (e) {
    console.error("Erro em /api/auth/select-church:", e.message);
  }

  // 2. POST /api/next-steps sem auth
  try {
    const res2 = await fetch("http://localhost:3000/api/next-steps", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        personId: "11111111-1111-4111-8111-111111111111",
        clientRequestId: "22222222-2222-4222-8222-222222222222",
        title: "Teste",
        priority: "high",
      }),
    });
    const json2 = await res2.json();
    console.log(`POST /api/next-steps (sem auth): [HTTP ${res2.status}] -> ${JSON.stringify(json2)}`);
  } catch (e) {
    console.error("Erro em /api/next-steps:", e.message);
  }

  // 3. POST /api/journey/milestones/complete sem auth
  try {
    const res3 = await fetch("http://localhost:3000/api/journey/milestones/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        personJourneyId: "11111111-1111-4111-8111-111111111111",
        milestoneId: "22222222-2222-4222-8222-222222222222",
      }),
    });
    const json3 = await res3.json();
    console.log(`POST /api/journey/milestones/complete (sem auth): [HTTP ${res3.status}] -> ${JSON.stringify(json3)}`);
  } catch (e) {
    console.error("Erro em /api/journey/milestones/complete:", e.message);
  }

  console.log("================================================================================");
}

testRoutes();
