async function verifyOnline() {
  console.log("=== VERIFICAÇÃO ONLINE DO NOVO DEPLOY STAGING ===");
  const url = "https://meuchamado-staging.vercel.app/preview-access";
  const res = await fetch(url);
  const html = await res.text();

  // 1. Verificar tag SVG do Logo
  const svgIndex = html.indexOf("<svg");
  const svgEnd = html.indexOf(">", svgIndex);
  const svgTag = html.substring(svgIndex, svgEnd + 1);
  console.log("Tag SVG:", svgTag);

  // 2. Verificar que contém width=44 e height=44
  const hasDimensions = svgTag.includes('width="44"') && svgTag.includes('height="44"');
  console.log("SVG tem width e height 44 explícitos?", hasDimensions);

  // 3. Verificar link CSS
  const cssMatch = html.match(/href="(\/_next\/static\/chunks\/[^"]+\.css)"/);
  console.log("Link do CSS:", cssMatch ? cssMatch[1] : "NÃO ACHOU");

  if (cssMatch) {
    const cssRes = await fetch(`https://meuchamado-staging.vercel.app${cssMatch[1]}`);
    const cssText = await cssRes.text();
    console.log("Tamanho do CSS:", cssText.length, "bytes");
    console.log("Contém .h-11:", cssText.includes("h-11"));
    console.log("Contém .min-h-screen:", cssText.includes("min-h-screen"));
    console.log("Contém .bg-[#F6F2E9]:", cssText.includes("F6F2E9"));
    console.log("Contém .rounded-xl:", cssText.includes("rounded-xl"));
    console.log("Contém .shadow-lg:", cssText.includes("shadow-lg"));
  }

  // 4. Teste de bloqueio de API privada sem autenticação
  console.log("\n=== TESTE DE BLOQUEIO DE APIS PRIVADAS ===");
  const apiRes = await fetch("https://meuchamado-staging.vercel.app/api/pessoas");
  console.log("GET /api/pessoas (sem senha da barreira): Status", apiRes.status);
  const apiJson = await apiRes.json();
  console.log("Resposta JSON:", apiJson);

  // 5. Teste de integridade de Produção
  console.log("\n=== TESTE DE INTEGRIDADE DE PRODUÇÃO (www.meuchamado.org) ===");
  const prodRes = await fetch("https://www.meuchamado.org/", { redirect: "manual" });
  console.log("Status Produção:", prodRes.status);
  console.log("X-Robots-Tag Produção (deve ser null):", prodRes.headers.get("x-robots-tag"));
}

verifyOnline();
