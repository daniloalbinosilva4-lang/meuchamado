async function checkPreview() {
  const url = "https://meuchamado-staging.vercel.app/preview-access";
  console.log(`Buscando ${url}...`);
  const res = await fetch(url);
  console.log("Status:", res.status);
  console.log("Headers:", [...res.headers.entries()]);
  const html = await res.text();
  console.log("Tamanho HTML:", html.length);

  // Extrair links CSS
  const linkMatches = [...html.matchAll(/<link\s+[^>]*href=["']([^"']+)["'][^>]*>/gi)];
  console.log("\n=== LINKS (CSS, ICONS, ETC) ===");
  for (const m of linkMatches) {
    console.log(m[0]);
    const href = m[1];
    const assetUrl = href.startsWith("http") ? href : `https://meuchamado-staging.vercel.app${href}`;
    const assetRes = await fetch(assetUrl);
    console.log(`  -> Fetch ${href}: Status ${assetRes.status}, Content-Type: ${assetRes.headers.get("content-type")}, Size: ${assetRes.headers.get("content-length")}`);
  }

  // Extrair imagens
  const imgMatches = [...html.matchAll(/<img\s+[^>]*src=["']([^"']+)["'][^>]*>/gi)];
  console.log("\n=== IMAGENS ===");
  for (const m of imgMatches) {
    console.log(m[0]);
    const src = m[1];
    const assetUrl = src.startsWith("http") ? src : `https://meuchamado-staging.vercel.app${src}`;
    const assetRes = await fetch(assetUrl);
    console.log(`  -> Fetch ${src}: Status ${assetRes.status}, Content-Type: ${assetRes.headers.get("content-type")}`);
  }

  // Extrair scripts
  const scriptMatches = [...html.matchAll(/<script\s+[^>]*src=["']([^"']+)["'][^>]*>/gi)];
  console.log(`\n=== SCRIPTS (${scriptMatches.length}) ===`);
  for (const m of scriptMatches.slice(0, 5)) {
    const src = m[1];
    const assetUrl = src.startsWith("http") ? src : `https://meuchamado-staging.vercel.app${src}`;
    const assetRes = await fetch(assetUrl);
    console.log(`  -> Fetch ${src}: Status ${assetRes.status}, Content-Type: ${assetRes.headers.get("content-type")}`);
  }
}

checkPreview();
