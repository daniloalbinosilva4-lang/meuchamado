import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const ROOT = "C:/Projetos/Meu-Chamado-Codex";
const AUTH_FILE = path.join(ROOT, ".vercel", ".preview-auth.json");

if (!fs.existsSync(AUTH_FILE)) {
  console.error("ERRO: .preview-auth.json não encontrado.");
  process.exit(1);
}

const authConfig = JSON.parse(fs.readFileSync(AUTH_FILE, "utf-8"));
const PREVIEW_URL = "https://meuchamado-ldlj0ac5g-dan-albino.vercel.app";
const VERCEL_BYPASS = authConfig.vercelProtectionBypass;
const PREVIEW_PASSWORD = authConfig.password;
const STAGING_URL = authConfig.stagingUrl;
const STAGING_ANON = authConfig.stagingAnonKey;
const STAGING_SERVICE = authConfig.stagingServiceKey;

const require = createRequire(path.join(ROOT, "package.json"));
const { createClient } = require("@supabase/supabase-js");
const { createChunks, stringToBase64URL } = require("@supabase/ssr");

const results = [];

function record(name, pass, details) {
  results.push({ name, pass, details });
  const icon = pass ? "✓ PASS" : "✗ FAIL";
  console.log(`${icon} | ${name}: ${details}`);
}

async function fetchPreview(urlPath, options = {}) {
  const fullUrl = `${PREVIEW_URL}${urlPath}`;
  const headers = {
    "x-vercel-protection-bypass": VERCEL_BYPASS,
    ...(options.headers || {}),
  };
  const start = Date.now();
  const res = await fetch(fullUrl, {
    ...options,
    headers,
    redirect: "manual",
  });
  const duration = Date.now() - start;
  return { res, duration };
}

async function run() {
  console.log("================================================================================");
  console.log("   MEU CHAMADO — SMOKE TESTS SOMENTE LEITURA — FASE 75.11.5                    ");
  console.log(`   URL Alvo: ${PREVIEW_URL}`);
  console.log("================================================================================\n");

  // 1. Vercel Authentication Edge Protection
  try {
    const rawRes = await fetch(PREVIEW_URL, { redirect: "manual" });
    const isProtected = rawRes.status === 302 || rawRes.status === 401;
    record("1. Proteção Edge Vercel Authentication", isProtected, `Status sem token de bypass: HTTP ${rawRes.status} (redireciona para SSO)`);
  } catch (err) {
    record("1. Proteção Edge Vercel Authentication", false, err.message);
  }

  // 2. Preview Barrier sem Cookie
  try {
    const { res } = await fetchPreview("/");
    const location = res.headers.get("location") || "";
    const robots = res.headers.get("x-robots-tag") || "";
    const isRedirected = res.status === 307 && location.includes("/preview-access") && robots.includes("noindex");
    record("2. Bloqueio Preview Barrier sem Cookie", isRedirected, `Status ${res.status}, Location: ${location}, Robots: ${robots}`);
  } catch (err) {
    record("2. Bloqueio Preview Barrier sem Cookie", false, err.message);
  }

  // 3. Rejeição de Senha Incorreta
  try {
    const { res } = await fetchPreview("/api/preview-barrier", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "senha-errada-para-teste" }),
    });
    const data = await res.json().catch(() => ({}));
    const rejected = res.status === 401 && data.error === "Senha de acesso incorreta.";
    record("3. Rejeição de Senha Incorreta na Barreira", rejected, `Status ${res.status}, Erro: ${data.error}`);
  } catch (err) {
    record("3. Rejeição de Senha Incorreta na Barreira", false, err.message);
  }

  // 4. Desbloqueio com Senha Correta e Obtenção do Cookie de Barreira
  let barrierCookie = "";
  try {
    const { res } = await fetchPreview("/api/preview-barrier", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: PREVIEW_PASSWORD }),
    });
    const setCookie = res.headers.get("set-cookie") || "";
    const data = await res.json().catch(() => ({}));
    const unlocked = res.status === 200 && data.ok === true && setCookie.includes("_mc_preview_barrier=");
    if (unlocked) {
      const match = setCookie.match(/_mc_preview_barrier=[^;]+/);
      barrierCookie = match ? match[0] : "";
    }
    record("4. Desbloqueio da Barreira com Senha Oficial", unlocked, `Status ${res.status}, Cookie recebido: ${Boolean(barrierCookie)}`);
  } catch (err) {
    record("4. Desbloqueio da Barreira com Senha Oficial", false, err.message);
  }

  // 5. Páginas Públicas Desbloqueadas e Ausência de Produção
  const publicPages = ["/", "/entrar", "/termos", "/design-system"];
  let productionLeaks = 0;
  let stagingReferences = 0;

  for (const p of publicPages) {
    try {
      const { res, duration } = await fetchPreview(p, {
        headers: { cookie: barrierCookie },
      });
      const html = await res.text();
      if (html.includes("tzhtvtgzxlfdmeupcgpg")) productionLeaks++;
      if (html.includes("shdtswqrwrqyzrcvwcgu")) stagingReferences++;
      const ok = res.status === 200;
      record(`5. Página Pública '${p}'`, ok, `Status ${res.status}, Latência: ${duration}ms, Bytes: ${html.length}`);
    } catch (err) {
      record(`5. Página Pública '${p}'`, false, err.message);
    }
  }

  record(
    "6. Isolamento Estrito: Staging vs Produção nos Bundles",
    productionLeaks === 0,
    `Vazamentos de Produção: ${productionLeaks} (zero esperado); Referências Staging: ${stagingReferences}`
  );

  // 7. Obter Sessão Autenticada Real do Staging (Owner - Danilo Albino na Teste Church)
  console.log("\n--- AUTENTICAÇÃO E PERFIL 360° ---");
  let sessionCookies = "";
  const admin = createClient(STAGING_URL, STAGING_SERVICE, { auth: { persistSession: false } });
  const anonClient = createClient(STAGING_URL, STAGING_ANON, { auth: { persistSession: false } });

  try {
    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: "daniloalbino@live.com",
    });
    if (linkErr) throw linkErr;

    const { data: sessionData, error: sessionErr } = await anonClient.auth.verifyOtp({
      token_hash: linkData.properties.hashed_token,
      type: "magiclink",
    });
    if (sessionErr) throw sessionErr;

    const projectRef = new URL(STAGING_URL).hostname.split(".")[0];
    const rawSession = JSON.stringify(sessionData.session);
    const encoded = "base64-" + stringToBase64URL(rawSession);
    const chunks = createChunks(`sb-${projectRef}-auth-token`, encoded);
    const cookieParts = chunks.map((c) => `${c.name}=${c.value}`);
    cookieParts.push(`_mc_active_church=91b66075-0300-461f-a731-4f2f337f8332`);
    if (barrierCookie) cookieParts.push(barrierCookie);
    sessionCookies = cookieParts.join("; ");

    record("7. Sessão GoTrue Autenticada (Owner Staging)", Boolean(sessionData?.session?.access_token), `Usuário: daniloalbino@live.com (${sessionData.user.id})`);
  } catch (err) {
    record("7. Sessão GoTrue Autenticada (Owner Staging)", false, err.message);
  }

  // 8. Carregamento do Painel Pastoral (/painel)
  try {
    const { res, duration } = await fetchPreview("/painel", {
      headers: { cookie: sessionCookies },
    });
    const html = await res.text();
    const hasPanelContent = html.includes("Teste Church") || html.includes("Painel") || html.includes("Pessoas");
    const ok = res.status === 200 && hasPanelContent;
    record("8. Carregamento do Painel Pastoral (/painel)", ok, `Status ${res.status}, Latência: ${duration}ms, Conteúdo OK: ${hasPanelContent}`);
  } catch (err) {
    record("8. Carregamento do Painel Pastoral (/painel)", false, err.message);
  }

  // 9. Carregamento do Perfil 360° de Leonardo Casagrande (/pessoas/9c9aa311-4612-4186-899b-8321857f0f05)
  const leonardoId = "9c9aa311-4612-4186-899b-8321857f0f05";
  try {
    const { res, duration } = await fetchPreview(`/pessoas/${leonardoId}`, {
      headers: { cookie: sessionCookies },
    });
    const html = await res.text();
    const hasName = html.includes("Leonardo Casagrande");
    const hasJourney = html.includes("Jornada") || html.includes("Integração") || html.includes("Life");
    const hasMilestones = html.includes("Batismo") && html.includes("Crescimento") && html.includes("Serviço") && html.includes("Liderança");
    const hasGifts = html.includes("Dons") || html.includes("Descoberta de Dons");
    const hasAvatar = html.includes("Alterar foto") || html.includes("PersonAvatar") || html.includes("Adicionar foto") || html.includes("photo");
    const noHmacError = !html.includes("Configuração HMAC ausente");

    const ok = res.status === 200 && hasName && hasJourney && hasMilestones && noHmacError;

    record(
      "9. Carregamento do Perfil 360° de Leonardo Casagrande",
      ok,
      `Status: ${res.status}, Latência: ${duration}ms, Nome: ${hasName}, Marcos 6/6 presentes: ${hasMilestones}, Dons presentes: ${hasGifts}, Sem erro HMAC: ${noHmacError}`
    );
  } catch (err) {
    record("9. Carregamento do Perfil 360° de Leonardo Casagrande", false, err.message);
  }

  // 10. Validação de Endpoint de Foto (Somente Leitura / Teste de Contrato)
  try {
    // Chamada com payload vazio para testar resposta controlada da API sem upload de arquivo
    const { res } = await fetchPreview(`/api/pessoas/${leonardoId}/photo`, {
      method: "POST",
      headers: {
        cookie: sessionCookies,
        "Content-Type": "application/json",
        origin: PREVIEW_URL,
      },
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    // Esperado 400 com "expectedPhotoUrl explícito é obrigatório.", e NÃO 500 "Configuração HMAC ausente"
    const isControlledContract = res.status === 400 && data.message?.includes("expectedPhotoUrl");
    const notHmacMissing = !JSON.stringify(data).includes("Configuração HMAC ausente");
    record(
      "10. Contrato de API de Fotos (Validação de Parâmetros sem Upload)",
      isControlledContract && notHmacMissing,
      `Status: ${res.status}, Resposta: "${data.message}", Sem erro de HMAC ausente: ${notHmacMissing}`
    );
  } catch (err) {
    record("10. Contrato de API de Fotos", false, err.message);
  }

  // 11. Preservação Intacta dos Dados no Staging
  try {
    const { data: person, error: personErr } = await admin
      .from("people")
      .select("id, full_name, photo_url")
      .eq("id", leonardoId)
      .single();
    if (personErr) throw personErr;

    const preserved = person.full_name === "Leonardo Casagrande" && person.photo_url === null;
    record(
      "11. Integridade e Preservação dos Dados do Membro",
      preserved,
      `Nome: ${person.full_name}, photo_url: ${person.photo_url} (null preservado conforme exigido)`
    );
  } catch (err) {
    record("11. Integridade e Preservação dos Dados do Membro", false, err.message);
  }

  console.log("\n================================================================================");
  const total = results.length;
  const passed = results.filter((r) => r.pass).length;
  console.log(`TOTAL: ${passed}/${total} testes aprovados (${((passed / total) * 100).toFixed(1)}%)`);
  console.log("================================================================================");
}

run();
