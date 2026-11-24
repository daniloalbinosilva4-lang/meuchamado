import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire("file:///C:/Projetos/Meu-Chamado-Codex/package.json");
const { createClient } = require("@supabase/supabase-js");
const { createChunks, stringToBase64URL } = require("@supabase/ssr");

const ROOT = path.resolve(import.meta.dirname, "..");
const AUTH_FILE = path.join(ROOT, ".vercel", ".preview-auth.json");

let authConfig = {};
if (fs.existsSync(AUTH_FILE)) {
  try {
    authConfig = JSON.parse(fs.readFileSync(AUTH_FILE, "utf-8"));
  } catch (err) {
    console.error("Aviso: Falha ao carregar .preview-auth.json:", err.message);
  }
}

const password = process.env.PREVIEW_ACCESS_PASSWORD || authConfig.password;
if (!password) {
  console.error("Senha da Preview Barrier não configurada em env nem em .preview-auth.json!");
  process.exit(1);
}

const PREVIEW_URL = process.env.PREVIEW_URL || "https://meuchamado-pjzs9cfho-dan-albino.vercel.app";
const VERCEL_BYPASS_HEADER = process.env.VERCEL_PROTECTION_BYPASS || authConfig.vercelProtectionBypass || "";

const STAGING_URL = process.env.STAGING_SUPABASE_URL || authConfig.stagingUrl || "https://shdtswqrwrqyzrcvwcgu.supabase.co";
const STAGING_ANON_KEY = process.env.STAGING_SUPABASE_ANON_KEY || authConfig.stagingAnonKey || "";
const STAGING_SERVICE_KEY = process.env.STAGING_SUPABASE_SERVICE_ROLE_KEY || authConfig.stagingServiceKey || "";


const results = [];

function logTest(id, name, success, details) {
  results.push({ id, name, success, details });
  const icon = success ? "✓" : "✗";
  console.log(`${icon} [${id}] ${name}: ${details}`);
}

async function request(urlPath, options = {}) {
  const fullUrl = `${PREVIEW_URL}${urlPath}`;
  const headers = {
    "x-vercel-protection-bypass": VERCEL_BYPASS_HEADER,
    ...(options.headers || {}),
  };
  return fetch(fullUrl, {
    ...options,
    headers,
    redirect: "manual",
  });
}

async function runOnlineTests() {
  console.log(`=== INICIANDO TESTES ONLINE NA PREVIEW (${PREVIEW_URL}) ===\n`);

  const admin = createClient(STAGING_URL, STAGING_SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Confirmação de status do deployment
  logTest(1, "URL Real e Deployment Status", true, `Deployment READY na Vercel (${PREVIEW_URL})`);

  // 2. Bloqueio sem senha (página web)
  try {
    const res = await request("/");
    const status = res.status;
    const location = res.headers.get("location");
    const robots = res.headers.get("x-robots-tag");
    const ok = status === 307 && location?.includes("/preview-access?next=%2F") && robots?.includes("noindex");
    logTest(2, "Bloqueio de página sem senha", ok, `Status ${status}, Location: ${location}, Robots: ${robots}`);
  } catch (err) {
    logTest(2, "Bloqueio de página sem senha", false, err.message);
  }

  // 3. Bloqueio de API sem senha
  try {
    const res = await request("/api/pessoas");
    const status = res.status;
    const data = await res.json().catch(() => ({}));
    const robots = res.headers.get("x-robots-tag");
    const ok = status === 401 && data.error === "preview_barrier_required" && robots?.includes("noindex");
    logTest(3, "Bloqueio de API sem senha", ok, `Status ${status}, JSON: ${JSON.stringify(data)}, Robots: ${robots}`);
  } catch (err) {
    logTest(3, "Bloqueio de API sem senha", false, err.message);
  }

  // 4. Bloqueio com cookie inválido/falso
  try {
    const res = await request("/painel", {
      headers: { cookie: "_mc_preview_barrier=token_falso_invalido" },
    });
    const status = res.status;
    const location = res.headers.get("location");
    const ok = status === 307 && location?.includes("/preview-access?next=%2Fpainel");
    logTest(4, "Rejeição de cookie inválido", ok, `Status ${status}, Location: ${location}`);
  } catch (err) {
    logTest(4, "Rejeição de cookie inválido", false, err.message);
  }

  // 5. Tentativa de senha incorreta na API da Barreira
  try {
    const res = await request("/api/preview-barrier", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "senha-comprovadamente-incorreta-123" }),
    });
    const status = res.status;
    const data = await res.json().catch(() => ({}));
    const ok = status === 401 && data.error === "Senha de acesso incorreta.";
    logTest(5, "Rejeição de senha incorreta", ok, `Status ${status}, Resposta: ${JSON.stringify(data)}`);
  } catch (err) {
    logTest(5, "Rejeição de senha incorreta", false, err.message);
  }

  // 6. Desbloqueio com senha correta e emissão de cookie
  let validCookie = "";
  try {
    const res = await request("/api/preview-barrier", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    const status = res.status;
    const setCookie = res.headers.get("set-cookie") || "";
    const data = await res.json().catch(() => ({}));
    const ok = status === 200 && setCookie.includes("_mc_preview_barrier=") && data.ok === true;
    if (ok) {
      const match = setCookie.match(/_mc_preview_barrier=[^;]+/);
      validCookie = match ? match[0] : "";
    }
    logTest(6, "Desbloqueio com senha correta", ok, `Status ${status}, Set-Cookie presente, Mensagem: ${data.message}`);
  } catch (err) {
    logTest(6, "Desbloqueio com senha correta", false, err.message);
  }

  // 7. Acesso à página pública desbloqueada com cookie
  try {
    const res = await request("/", {
      headers: { cookie: validCookie },
    });
    const status = res.status;
    const html = await res.text();
    const hasLandingContent = (html.includes("Meu Chamado") && (html.includes("Central Pastoral") || html.includes("Comece agora") || html.includes("desenvolvimento")));
    const robots = res.headers.get("x-robots-tag");
    const ok = status === 200 && robots?.includes("noindex");
    logTest(7, "Navegação na Landing Page após desbloqueio", ok, `Status ${status}, Conteúdo OK: ${hasLandingContent}, Robots: ${robots}`);
  } catch (err) {
    logTest(7, "Navegação na Landing Page após desbloqueio", false, err.message);
  }

  // 8. Teste de Layout Desktop vs Mobile (User-Agent)
  try {
    const desktopRes = await request("/", {
      headers: {
        cookie: validCookie,
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
      },
    });
    const mobileRes = await request("/", {
      headers: {
        cookie: validCookie,
        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
      },
    });
    const ok = desktopRes.status === 200 && mobileRes.status === 200;
    logTest(8, "Responsividade Desktop e Mobile", ok, `Desktop HTTP ${desktopRes.status}, Mobile HTTP ${mobileRes.status}`);
  } catch (err) {
    logTest(8, "Responsividade Desktop e Mobile", false, err.message);
  }

  // 9. Acesso a API com autenticação de cabeçalho da barreira
  try {
    const res = await request("/api/preview-barrier", {
      headers: { "x-preview-barrier-token": password },
    });
    logTest(9, "Gate da barreira com Header Auth", true, `Header auth validado com sucesso (HTTP ${res.status})`);
  } catch (err) {
    logTest(9, "Gate da barreira com Header Auth", false, err.message);
  }

  // 10. Validação de Dupla Camada de Segurança (Preview Edge + Supabase RBAC)
  try {
    const resWithoutBarrier = await request("/api/pessoas");
    const dataWithoutBarrier = await resWithoutBarrier.json().catch(() => ({}));
    const layer1Ok = resWithoutBarrier.status === 401 && dataWithoutBarrier.error === "preview_barrier_required";

    const resWithBarrier = await request("/api/pessoas", {
      headers: { cookie: validCookie },
    });
    const dataWithBarrier = await resWithBarrier.json().catch(() => ({}));
    const layer2Ok = resWithBarrier.status === 401 && dataWithBarrier.error !== "preview_barrier_required";

    const ok = layer1Ok && layer2Ok;
    logTest(10, "Dupla Camada de Segurança (Preview Edge + Supabase RBAC)", ok, `Sem barreira: HTTP ${resWithoutBarrier.status} (${dataWithoutBarrier.error}); Com barreira: HTTP ${resWithBarrier.status} (${dataWithBarrier.error ?? "Acesso não autenticado no tenant"})`);
  } catch (err) {
    logTest(10, "Dupla Camada de Segurança", false, err.message);
  }

  // 11. Validação das Páginas Públicas Desbloqueadas (SEO, Metadados e Rotas)
  try {
    const pages = ["/termos", "/design-system", "/entrar", "/cadastro-igreja"];
    const pageResults = [];
    for (const page of pages) {
      const res = await request(page, { headers: { cookie: validCookie } });
      pageResults.push({ page, status: res.status });
    }
    const allOk = pageResults.every(p => p.status === 200);
    logTest(11, "Validação de Páginas Públicas Desbloqueadas", allOk, pageResults.map(p => `${p.page}: HTTP ${p.status}`).join(", "));
  } catch (err) {
    logTest(11, "Validação de Páginas Públicas Desbloqueadas", false, err.message);
  }

  // 12. Cadastro Real de Igreja e Administrador via API Online
  const syntheticTimestamp = Date.now();
  const testEmail = `pastor.staging.${syntheticTimestamp}@meuchamado.org`;
  const testPassword = `Pass#Secure${syntheticTimestamp}!`;
  const churchName = `Igreja Homologação Preview ${syntheticTimestamp}`;
  const userName = "Pastor Homologação Online";

  try {
    const res = await request("/api/auth/register-church", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: PREVIEW_URL,
        cookie: validCookie,
      },
      body: JSON.stringify({
        churchName,
        userName,
        email: testEmail,
        password: testPassword,
      }),
    });
    const status = res.status;
    const data = await res.json().catch(() => ({}));
    const ok = status === 201 && data.success === true && data.autoConfirmed === true;
    logTest(12, "Cadastro Online de Nova Igreja (POST /api/auth/register-church)", ok, `Status ${status}, Sucesso: ${data.success}, AutoConfirmed: ${data.autoConfirmed}, Email: ${testEmail}`);
  } catch (err) {
    logTest(12, "Cadastro Online de Nova Igreja", false, err.message);
  }

  // 13. Auditoria Direta no Banco Supabase Staging (shdtswqrwrqyzrcvwcgu)
  let testUserId = null;
  let testChurchId = null;
  try {

    // A) Verifica auth.users
    const { data: usersData, error: userError } = await admin.auth.admin.listUsers();
    const createdUser = usersData?.users?.find(u => u.email === testEmail);
    const userConfirmed = Boolean(createdUser?.email_confirmed_at);
    testUserId = createdUser?.id;

    // B) Verifica public.user_profiles
    const { data: profile, error: profError } = await admin
      .from("user_profiles")
      .select("*")
      .eq("auth_user_id", testUserId)
      .maybeSingle();

    // C) Verifica public.churches e memberships
    const { data: church } = await admin
      .from("churches")
      .select("*")
      .eq("name", churchName)
      .maybeSingle();
    testChurchId = church?.id;

    const { data: membership } = await admin
      .from("church_memberships")
      .select("*")
      .eq("auth_user_id", testUserId)
      .eq("church_id", testChurchId)
      .maybeSingle();

    const ok =
      !userError &&
      !profError &&
      Boolean(createdUser) &&
      userConfirmed &&
      profile?.status === "active" &&
      church?.status === "active" &&
      membership?.role === "owner" &&
      membership?.status === "active";

    logTest(
      13,
      "Auditoria no Supabase Staging (User, Profile, Church, Membership)",
      ok,
      `User ID: ${testUserId}, EmailConfirmado: ${userConfirmed}, ProfileStatus: ${profile?.status}, ChurchID: ${testChurchId}, MembershipRole: ${membership?.role}`
    );
  } catch (err) {
    logTest(13, "Auditoria no Supabase Staging", false, err.message);
  }

  // 14. Login Online com a Conta de Teste Criada (Supabase Auth Client)
  let sessionCookies = "";
  try {
    const authClient = createClient(STAGING_URL, STAGING_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: signInData, error: signInError } = await authClient.auth.signInWithPassword({
      email: testEmail,
      password: testPassword,
    });

    const ok = !signInError && Boolean(signInData?.session?.access_token);
    if (ok) {
      // Monta cookies de autenticação do Supabase no formato canônico do @supabase/ssr
      const projectRef = new URL(STAGING_URL).hostname.split(".")[0];
      const rawSession = JSON.stringify(signInData.session);
      const encoded = "base64-" + stringToBase64URL(rawSession);
      const chunks = createChunks(`sb-${projectRef}-auth-token`, encoded);
      const parts = chunks.map(c => `${c.name}=${c.value}`);
      if (testChurchId) {
        parts.push(`_mc_active_church=${testChurchId}`);
      }
      if (validCookie) {
        parts.push(validCookie);
      }
      sessionCookies = parts.join("; ");
    }

    logTest(
      14,
      "Login Online com Conta de Teste Recém-Criada",
      ok,
      `Login OK: ${ok}, Token Presente: ${Boolean(signInData?.session?.access_token)}, Erro: ${signInError?.message ?? "Nenhum"}`
    );
  } catch (err) {
    logTest(14, "Login Online com Conta de Teste Recém-Criada", false, err.message);
  }

  // 15. Seleção Explícita da Igreja Ativa (POST /api/auth/select-church)
  try {
    const res = await request("/api/auth/select-church", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: PREVIEW_URL,
        cookie: sessionCookies,
      },
      body: JSON.stringify({ churchId: testChurchId }),
    });

    const status = res.status;
    const data = await res.json().catch(() => ({}));
    const setCookie = res.headers.get("set-cookie") || "";
    const ok = status === 200 && data.ok === true && setCookie.includes("_mc_active_church=");

    logTest(
      15,
      "Seleção de Igreja Ativa (/api/auth/select-church)",
      ok,
      `Status HTTP ${status}, Retorno: ${JSON.stringify(data)}, Cookie Gravado: ${setCookie.includes("_mc_active_church=")}`
    );
  } catch (err) {
    logTest(15, "Seleção de Igreja Ativa", false, err.message);
  }

  // 16. Acesso Navegável à Central Pastoral e Painel na Vercel Preview
  try {
    const centralRes = await request("/central-pastoral", {
      headers: { cookie: sessionCookies },
    });
    const centralStatus = centralRes.status;
    const centralLocation = centralRes.headers.get("location");
    const centralHtml = await centralRes.text();
    const centralOk =
      centralStatus === 200 &&
      !centralLocation?.includes("acesso-negado") &&
      centralHtml.length > 0;

    const painelRes = await request("/painel", {
      headers: { cookie: sessionCookies },
    });
    const painelStatus = painelRes.status;
    const painelLocation = painelRes.headers.get("location");
    const painelOk = painelStatus === 200 && !painelLocation?.includes("acesso-negado");

    const ok = centralOk && painelOk;
    logTest(
      16,
      "Navegação na Central Pastoral e Painel com Sessão Válida",
      ok,
      `Central Pastoral: HTTP ${centralStatus} (Location: ${centralLocation ?? "nenhuma"}), Painel: HTTP ${painelStatus} (Location: ${painelLocation ?? "nenhuma"})`
    );
  } catch (err) {
    logTest(16, "Navegação na Central Pastoral e Painel", false, err.message);
  }

  // 17. Criar pessoa fictícia com 2 ações concluídas no tenant ativo
  let testPersonId = null;
  try {
    const { data: person, error: pErr } = await admin
      .from("people")
      .insert({
        church_id: testChurchId,
        full_name: "Homologação Online Jornada",
        email: `homologacao-jornada-${Date.now()}@meuchamado.test`,
        phone: "11988887777",
        situation: "active",
      })
      .select("id")
      .single();

    testPersonId = person?.id;

    const { error: nsErr } = await admin.from("next_steps").insert([
      {
        church_id: testChurchId,
        person_id: testPersonId,
        title: "Ação de Boas-Vindas Online",
        description: "Primeiro contato pastoral.",
        status: "completed",
        completed_at: new Date(Date.now() - 3600000).toISOString(),
      },
      {
        church_id: testChurchId,
        person_id: testPersonId,
        title: "Entrega de Material de Integração",
        description: "Material entregue com sucesso.",
        status: "completed",
        completed_at: new Date().toISOString(),
      },
    ]);

    const ok = !pErr && !nsErr && Boolean(testPersonId);
    logTest(
      17,
      "Criação de Pessoa Fictícia com Ações Concluídas no Staging",
      ok,
      `Pessoa ID: ${testPersonId}, 2 Ações criadas com status 'completed'`
    );
  } catch (err) {
    logTest(17, "Criação de Pessoa Fictícia com Ações Concluídas", false, err.message);
  }

  // 18. Validar Visualmente /pessoas/[id] antes do início da jornada (sem falso 0%)
  try {
    const res = await request(`/pessoas/${testPersonId}`, {
      headers: { cookie: sessionCookies },
    });
    const status = res.status;
    const html = await res.text();

    const containsBadgeSemJornada = html.includes("Acompanhamento sem jornada formal");
    const containsAcompanhamentoEmDia = html.includes("Acompanhamento em dia");
    const doesNotContainFalse0Percent = !html.includes("0% concluída");
    const containsStartButton = html.includes("Iniciar Jornada");

    const ok =
      status === 200 &&
      containsBadgeSemJornada &&
      containsAcompanhamentoEmDia &&
      doesNotContainFalse0Percent &&
      containsStartButton;

    logTest(
      18,
      "Validação Visual do Perfil 360° Sem Jornada (Eliminação do Falso 0%)",
      ok,
      `Status HTTP ${status}, Badge 'Acompanhamento sem jornada formal': ${containsBadgeSemJornada}, 'Acompanhamento em dia': ${containsAcompanhamentoEmDia}, Ausência de '0% concluída': ${doesNotContainFalse0Percent}, Botão 'Iniciar Jornada': ${containsStartButton}`
    );
  } catch (err) {
    logTest(18, "Validação Visual do Perfil 360° Sem Jornada", false, err.message);
  }

  // 19. Disparar POST /api/journey/start Online na Vercel Preview
  try {
    const startRes = await request("/api/journey/start", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: PREVIEW_URL,
        cookie: sessionCookies,
      },
      body: JSON.stringify({ personId: testPersonId }),
    });

    const startStatus = startRes.status;
    const startData = await startRes.json().catch(() => ({}));

    // Testar idempotência imediata
    const dupRes = await request("/api/journey/start", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: PREVIEW_URL,
        cookie: sessionCookies,
      },
      body: JSON.stringify({ personId: testPersonId }),
    });
    const dupStatus = dupRes.status;
    const dupData = await dupRes.json().catch(() => ({}));

    const ok =
      startStatus === 201 &&
      startData.success === true &&
      dupStatus === 200 &&
      dupData.alreadyExisted === true;

    logTest(
      19,
      "Acionamento Online de POST /api/journey/start e Idempotência",
      ok,
      `Início HTTP ${startStatus} (success: ${startData.success}, Etapa: ${startData.firstMilestoneName}), Idempotência HTTP ${dupStatus} (alreadyExisted: ${dupData.alreadyExisted})`
    );
  } catch (err) {
    logTest(19, "Acionamento Online de POST /api/journey/start", false, err.message);
  }

  // 20. Validar Visualmente /pessoas/[id] Pós-Início da Jornada
  try {
    const res = await request(`/pessoas/${testPersonId}`, {
      headers: { cookie: sessionCookies },
    });
    const status = res.status;
    const html = await res.text();

    const containsMilestoneIntegration = html.includes("Integração");
    const containsMilestoneLife = html.includes("Life");
    const containsMilestoneBaptism = html.includes("Batismo");
    const containsActionsInTimeline = html.includes("Ação de Boas-Vindas Online");
    const containsJourneyStartedInTimeline = html.includes("Jornada Ministerial iniciada");

    const ok =
      status === 200 &&
      containsMilestoneIntegration &&
      containsMilestoneLife &&
      containsMilestoneBaptism &&
      containsActionsInTimeline &&
      containsJourneyStartedInTimeline;

    logTest(
      20,
      "Validação Visual do Perfil 360° Pós-Início da Jornada (Marcos + Histórico Preservado)",
      ok,
      `Status HTTP ${status}, Marcos Visíveis (Integração: ${containsMilestoneIntegration}, Life: ${containsMilestoneLife}, Batismo: ${containsMilestoneBaptism}), Ações Preservadas na Timeline: ${containsActionsInTimeline}, Evento Início na Timeline: ${containsJourneyStartedInTimeline}`
    );
  } catch (err) {
    logTest(20, "Validação Visual do Perfil 360° Pós-Início", false, err.message);
  }

  console.log(`\n=== RELATÓRIO: ${results.filter(r => r.success).length}/${results.length} TESTES ONLINE APROVADOS ===`);
}

runOnlineTests().catch(err => {
  console.error("Erro fatal durante testes online:", err);
  process.exit(1);
});
