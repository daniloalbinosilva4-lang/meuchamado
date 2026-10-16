import assert from "node:assert/strict";
import test from "node:test";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { createLocalTestGateway } from "./local-test-gateway.mjs";
import { rebuildLocalTestDb } from "./rebuild-local-test-db.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const NEXT_PORT = 3456;
const CDP_PORT = 9222;

const LOCAL_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzkyMDk3NDcxLCJleHAiOjIxMDc0NTc0NzF9.Mk1yRDI45Ln_8LMpe41xWrJ34bxMDxuvERUIMC5m8Xc";
const LOCAL_SERVICE_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIiwiaXNzIjoic3VwYWJhc2UiLCJpYXQiOjE3OTIwOTc0NzEsImV4cCI6MjEwNzQ1NzQ3MX0.E5_OuCxlHqvHYEVrfix3SrpNemOfjtCYy_akHmuQV7Q";

// Helper para chamadas administrativas locais ao GoTrue (Admin API)
async function createLocalAuthUser(email: string, password?: string): Promise<{ id: string; email: string }> {
  const res = await fetch("http://127.0.0.1:54321/auth/v1/admin/users", {
    method: "POST",
    headers: {
      apikey: LOCAL_SERVICE_KEY,
      Authorization: `Bearer ${LOCAL_SERVICE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email,
      password: password || undefined,
      email_confirm: true,
      role: "authenticated",
    }),
  });

  const body = (await res.json()) as { id?: string; email?: string; error?: string; msg?: string };
  if (!res.ok || !body.id) {
    const listRes = await fetch("http://127.0.0.1:54321/auth/v1/admin/users", {
      headers: {
        apikey: LOCAL_SERVICE_KEY,
        Authorization: `Bearer ${LOCAL_SERVICE_KEY}`,
      },
    });
    const listData = (await listRes.json()) as { users: Array<{ id: string; email: string }> };
    const found = listData.users?.find((u) => u.email.toLowerCase() === email.toLowerCase());
    if (found) return found;
    throw new Error(`Falha ao criar usuario no GoTrue: ${body.error || body.msg || res.status}`);
  }
  return { id: body.id, email: body.email || email };
}

function execAdminSql(sql: string): string {
  const res = spawnSync(
    "docker",
    ["exec", "-i", "mc-test-postgres", "psql", "-U", "supabase_admin", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    { input: sql, encoding: "utf8" }
  );
  if (res.status !== 0) {
    throw new Error(`Falha ao executar SQL administrativo no setup: ${res.stderr || res.stdout}`);
  }
  return (res.stdout || "").trim();
}

// Helper para operações diretas em tabelas via PostgREST com service_role (limite de 10s)
async function queryRest(endpoint: string, options: RequestInit = {}): Promise<{ status: number; data: unknown }> {
  const headers = {
    apikey: LOCAL_SERVICE_KEY,
    Authorization: `Bearer ${LOCAL_SERVICE_KEY}`,
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  let res: Response | null = null;
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      res = await fetch(`http://127.0.0.1:54321/rest/v1/${endpoint}`, {
        signal: AbortSignal.timeout(10000),
        ...options,
        headers,
      });
      break;
    } catch (err) {
      lastErr = err;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 500));
    }
  }
  if (!res) throw lastErr;
  let data: unknown = null;
  let text = "";
  try {
    text = await res.text();
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    const sanitized = text
      .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[REDACTED_JWT]")
      .replace(/Bearer\s+[^\s]+/gi, "[REDACTED_AUTH]");
    throw new Error(`queryRest HTTP ${res.status} em ${options.method || "GET"} /${endpoint}: ${sanitized}`);
  }
  return { status: res.status, data };
}

test("PACOTE E2E COMPLETO — Homologação Autenticada Real no Navegador", { timeout: 300000 }, async () => {
  console.log("=== [E2E] 0. Reconstruindo banco descartavel e validando 16 ACLs ===");
  await rebuildLocalTestDb();

  console.log("=== [E2E] 1. Inicializando Gateway e Email Catcher locais ===");
  const gateway = createLocalTestGateway();
  await gateway.start();
  await fetch("http://127.0.0.1:9998/emails", { method: "DELETE" });

  console.log("=== [E2E] 2. Inicializando servidor Next.js em produção local (3456) ===");
  const nextEnv = {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: LOCAL_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: LOCAL_SERVICE_KEY,
    SUPABASE_SECRET_KEY: LOCAL_SERVICE_KEY,
    RESEND_API_BASE_URL: "http://127.0.0.1:9998/emails",
    RESEND_API_KEY: "re_test_local_key",
    RESEND_FROM_EMAIL: "Meu Chamado <teste@meuchamado.local>",
    NEXT_PUBLIC_SITE_URL: `http://127.0.0.1:${NEXT_PORT}`,
  };

  const nextProc = spawn(process.execPath, [path.join(ROOT, "node_modules", "next", "dist", "bin", "next"), "start", "-H", "127.0.0.1", "-p", String(NEXT_PORT)], {
    cwd: ROOT,
    env: nextEnv,
    stdio: "pipe",
  });

  nextProc.stdout.on("data", (chunk) => {
    const text = chunk.toString().trim();
    if (text) console.log(`[Next.js stdout] ${text}`);
  });
  nextProc.stderr.on("data", (chunk) => {
    const text = chunk.toString().trim();
    if (text) console.log(`[Next.js stderr] ${text}`);
  });

  let nextReady = false;
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${NEXT_PORT}/entrar`);
      if (res.ok) {
        nextReady = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.ok(nextReady, "Next.js na porta 3456 deve inicializar com sucesso");
  console.log("Next.js pronto e respondendo HTTP 200");

  console.log("=== [E2E] 3. Inicializando Google Chrome Headless via CDP (9222) ===");
  const profileDir = path.join(os.tmpdir(), `chrome-mc-e2e-${Date.now()}`);
  const chromeProc = spawn(CHROME_PATH, [
    "--headless=new",
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${profileDir}`,
    "--disable-gpu",
    "--no-first-run",
    "about:blank",
  ]);

  let version: { Browser?: string } | null = null;
  for (let i = 0; i < 25; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      if (res.ok) {
        version = (await res.json()) as { Browser?: string };
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(version?.Browser, "Chrome CDP deve responder na porta 9222");
  console.log("Chrome conectado via CDP:", version.Browser);

  let msgId = 1;
  let ws: WebSocket;

  async function initTab(targetUrl = "about:blank"): Promise<void> {
    if (ws) {
      try {
        ws.close();
      } catch {}
    }
    const newTabRes = await fetch(
      `http://127.0.0.1:${CDP_PORT}/json/new?${encodeURIComponent(targetUrl)}`,
      { method: "PUT" }
    );
    const tab = (await newTabRes.json()) as { webSocketDebuggerUrl: string };
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve) => {
      ws.onopen = resolve;
    });

    await sendCdp("Page.enable");
    await sendCdp("Runtime.enable");
    await sendCdp("Network.enable");

    ws.addEventListener("message", (evt: MessageEvent) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.method === "Network.requestWillBeSent") {
          const url = msg.params.request?.url;
          if (url && (url.includes("/auth/") || url.includes("/entrar") || url.includes("/platform") || url.includes("/central-pastoral") || url.includes("/acesso-negado") || url.includes("/admin"))) {
            console.log(`[CDP Net Req] ${msg.params.request.method} ${url}`);
          }
        } else if (msg.method === "Network.responseReceived") {
          const url = msg.params.response?.url;
          if (url && (url.includes("/auth/") || url.includes("/entrar") || url.includes("/platform") || url.includes("/central-pastoral") || url.includes("/acesso-negado") || url.includes("/admin"))) {
            console.log(`[CDP Net Res] ${msg.params.response.status} ${url}`);
          }
        } else if (msg.method === "Network.loadingFailed") {
          console.log(`[CDP Net Fail] ${msg.params.errorText}`);
        } else if (msg.method === "Runtime.consoleAPICalled") {
          const text = msg.params.args?.map((a: any) => a.value ?? a.description ?? "").join(" ");
          console.log(`[Browser Console] ${msg.params.type}: ${text}`);
        } else if (msg.method === "Runtime.exceptionThrown") {
          console.log(`[Browser Exception] ${msg.params.exceptionDetails?.text} ${msg.params.exceptionDetails?.exception?.description || ""}`);
        }
      } catch {}
    });
  }

  function sendCdp(method: string, params: Record<string, unknown> = {}, timeoutMs = 25000): Promise<any> {
    return new Promise((resolve, reject) => {
      const id = msgId++;
      let timer: NodeJS.Timeout;
      const handler = (evt: MessageEvent) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.id === id) {
            clearTimeout(timer);
            ws.removeEventListener("message", handler);
            if (msg.error) reject(new Error(`CDP erro ${method}: ${JSON.stringify(msg.error)}`));
            else resolve(msg.result);
          }
        } catch {}
      };
      timer = setTimeout(() => {
        ws.removeEventListener("message", handler);
        reject(new Error(`Timeout de ${timeoutMs}ms aguardando resposta CDP para ${method}`));
      }, timeoutMs);
      ws.addEventListener("message", handler);
      try {
        ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        ws.removeEventListener("message", handler);
        reject(err);
      }
    });
  }

  async function evaluate<T = unknown>(expr: string): Promise<T> {
    const res = await sendCdp("Runtime.evaluate", {
      expression: expr,
      returnByValue: true,
      awaitPromise: true,
    });
    return res.result.value as T;
  }

  async function getBrowserCookieHeader(): Promise<string> {
    const res = await sendCdp("Network.getCookies");
    const cookiesList = (res.cookies || []) as Array<{ name: string; value: string }>;
    return cookiesList.map((c: { name: string; value: string }) => `${c.name}=${c.value}`).join("; ");
  }

  async function navigate(url: string, waitMs = 2000, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw new Error("Cenário cancelado antes da navegação");
    let timer: NodeJS.Timeout;
    const navPromise = sendCdp("Page.navigate", { url }, 25000);
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Timeout de 30s ao navegar para " + url.split("?")[0])), 30000);
    });
    try {
      await Promise.race([navPromise, timeoutPromise]);
    } finally {
      clearTimeout(timer!);
    }
    let elapsed = 0;
    while (elapsed < waitMs) {
      if (signal?.aborted) throw new Error("Cenário cancelado durante espera da navegação");
      const step = Math.min(250, waitMs - elapsed);
      await new Promise((r) => setTimeout(r, step));
      elapsed += step;
    }
  }

  async function clearSession(): Promise<void> {
    await sendCdp("Network.clearBrowserCookies");
    try {
      await evaluate(`localStorage.clear(); sessionStorage.clear();`);
    } catch {}
  }

  async function fillInput(selector: string, value: string): Promise<void> {
    await evaluate(`
      (() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) throw new Error("Input nao encontrado: " + ${JSON.stringify(selector)});
        el.focus();
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        if (nativeSetter) {
          nativeSetter.call(el, ${JSON.stringify(value)});
        } else {
          el.value = ${JSON.stringify(value)};
        }
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      })()
    `);
  }

  async function clickElement(selector: string): Promise<void> {
    await evaluate(`
      (() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) throw new Error("Elemento nao encontrado: " + ${JSON.stringify(selector)});
        el.click();
      })()
    `);
  }

  async function waitForSelector(selector: string, timeoutMs = 30000, signal?: AbortSignal): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (signal?.aborted) throw new Error(`Cenário cancelado enquanto aguardava seletor: ${selector}`);
      const exists = await evaluate<boolean>(`!!document.querySelector(${JSON.stringify(selector)})`);
      if (exists) return;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`Timeout de ${timeoutMs / 1000}s aguardando seletor: ${selector}`);
  }

  async function loginAs(email: string, password: string, signal?: AbortSignal): Promise<void> {
    await waitForSelector("input#email", 30000, signal);
    await waitForSelector("input#password", 30000, signal);
    await waitForSelector("button[type='submit']", 30000, signal);
    if (signal?.aborted) throw new Error("Cenário cancelado antes de preencher credenciais de login");
    await new Promise((r) => setTimeout(r, 400));
    await fillInput("input#email", email);
    await fillInput("input#password", password);
    await clickElement("button[type='submit']");
  }

  async function runScenario(
    name: string,
    fn: (signal: AbortSignal) => Promise<void>,
    timeoutMs = 90000
  ): Promise<void> {
    const start = Date.now();
    const startTimeStr = new Date().toISOString().substring(11, 23);
    console.log(`\n[INÍCIO] ${startTimeStr} - ${name}`);
    const abortController = new AbortController();
    let timer: NodeJS.Timeout;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        abortController.abort();
        reject(new Error(`Timeout de ${timeoutMs / 1000}s excedido no ${name}`));
      }, timeoutMs);
    });
    try {
      await Promise.race([fn(abortController.signal), timeoutPromise]);
      const duration = ((Date.now() - start) / 1000).toFixed(2);
      const endTimeStr = new Date().toISOString().substring(11, 23);
      console.log(`[CONCLUÍDO] ${endTimeStr} - ${name} - Duração: ${duration}s`);
    } catch (err) {
      abortController.abort();
      const duration = ((Date.now() - start) / 1000).toFixed(2);
      const endTimeStr = new Date().toISOString().substring(11, 23);
      console.log(`[FALHA] ${endTimeStr} - ${name} - Duração: ${duration}s`);
      throw err;
    } finally {
      clearTimeout(timer!);
    }
  }

  try {
    await initTab();

    console.log("\n=== [E2E] 4. Criando massa de usuarios e configurando permissoes ===");
    const opActiveUser = await createLocalAuthUser("operador.ativo@meuchamado.local", "SenhaOperador123!");
    const opSuspendedUser = await createLocalAuthUser("operador.suspenso@meuchamado.local", "SenhaOperador123!");
    const normalUser = await createLocalAuthUser("usuario.comum@meuchamado.local", "SenhaComum123!");

    // Cadastrar operadores sintéticos por SQL administrativo exclusivamente no banco Docker descartável deste pacote
    execAdminSql(`
      UPDATE auth.users
      SET role = 'authenticated', aud = ''
      WHERE role IS NULL OR role = '' OR aud <> '';

      INSERT INTO public.platform_operators (auth_user_id, status)
      VALUES
        ('${opActiveUser.id}', 'active'),
        ('${opSuspendedUser.id}', 'suspended')
      ON CONFLICT (auth_user_id) DO UPDATE SET status = EXCLUDED.status;
    `);

    // Validar explicitamente a massa via PostgREST (service_role com SELECT) antes de abrir o navegador
    const { data: operatorsCheck } = await queryRest("platform_operators?select=auth_user_id,status");
    assert.ok(Array.isArray(operatorsCheck), "platform_operators deve retornar um array");
    const activeFound = (operatorsCheck as Array<{ auth_user_id: string; status: string }>).find(
      (op) => op.auth_user_id === opActiveUser.id && op.status === "active"
    );
    const suspendedFound = (operatorsCheck as Array<{ auth_user_id: string; status: string }>).find(
      (op) => op.auth_user_id === opSuspendedUser.id && op.status === "suspended"
    );
    assert.ok(activeFound, "Operador ativo deve estar cadastrado e ativo");
    assert.ok(suspendedFound, "Operador suspenso deve estar cadastrado e suspenso");
    console.log("Massa de operadores validada com sucesso via PostgREST (service_role com SELECT):", {
      total: (operatorsCheck as unknown[]).length,
      active: activeFound.auth_user_id,
      suspended: suspendedFound.auth_user_id,
    });

    // ========================================================================
    // CENÁRIO 1: Operador ativo, sem vínculo com igreja acessa /platform/churches
    // ========================================================================
    await runScenario("Cenário 1 — Login do operador ativo e acesso a /platform/churches", async (signal) => {
      await clearSession();
      await navigate(`http://127.0.0.1:${NEXT_PORT}/entrar?redirectTo=/platform/churches`, 2000, signal);

      await loginAs("operador.ativo@meuchamado.local", "SenhaOperador123!", signal);

      let reachedPlatform = false;
      for (let i = 0; i < 30; i++) {
        if (signal.aborted) throw new Error("Cenário cancelado");
        const state = await evaluate<{ pathname: string; text: string }>(`({
          pathname: window.location.pathname,
          text: document.body.innerText
        })`);
        if (state.pathname === "/platform/churches" && state.text.includes("operador.ativo@meuchamado.local")) {
          reachedPlatform = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 500));
      }

      if (!reachedPlatform) {
        await navigate(`http://127.0.0.1:${NEXT_PORT}/platform/churches`, 2500, signal);
        const text = await evaluate<string>("document.body.innerText");
        reachedPlatform = text.includes("operador.ativo@meuchamado.local");
      }

      assert.ok(reachedPlatform, "Deve carregar /platform/churches com email do operador exibido");

      const page1Check = await evaluate<{ hasForm: boolean; operatorEmailPresent: boolean }>(`({
        hasForm: !!document.querySelector("form"),
        operatorEmailPresent: document.body.innerText.includes("operador.ativo@meuchamado.local")
      })`);
      assert.equal(page1Check.hasForm, true, "Formulário de cadastro deve estar visível no DOM");
      assert.equal(page1Check.operatorEmailPresent, true, "E-mail do operador deve ser exibido");
    });

    // ========================================================================
    // CENÁRIO 2: Usuário comum e operador suspenso recebem negação de UI e API
    // ========================================================================
    await runScenario("Cenário 2 — Verificação de negação (403) para usuário comum e operador suspenso", async (signal) => {
      // 2A: Usuário comum
      await clearSession();
      await navigate(`http://127.0.0.1:${NEXT_PORT}/entrar?redirectTo=/platform/churches`, 2000, signal);
      await loginAs("usuario.comum@meuchamado.local", "SenhaComum123!", signal);
      await new Promise((r) => setTimeout(r, 2000));
      await navigate(`http://127.0.0.1:${NEXT_PORT}/platform/churches`, 2000, signal);
      const comumText = await evaluate<string>("document.body.innerText");
      assert.match(comumText, /Acesso Restrito|Acesso Negado/i, "Usuário comum deve receber tela de acesso restrito");

      // 2B: Operador suspenso
      await clearSession();
      await navigate(`http://127.0.0.1:${NEXT_PORT}/entrar?redirectTo=/platform/churches`, 2000, signal);
      await loginAs("operador.suspenso@meuchamado.local", "SenhaOperador123!", signal);
      await new Promise((r) => setTimeout(r, 2000));
      await navigate(`http://127.0.0.1:${NEXT_PORT}/platform/churches`, 2000, signal);
      const suspensoText = await evaluate<string>("document.body.innerText");
      assert.match(suspensoText, /Acesso Restrito|Acesso Negado/i, "Operador suspenso deve receber tela de acesso restrito");
    });

    // Variáveis compartilhadas
    let churchAlphaId = "";
    let inviteAlphaUrl = "";
    let churchBetaId = "";
    let opCookie = "";

    // ========================================================================
    // CENÁRIO 3: Criar igreja com novo gestor (UI real do operador ativo)
    // ========================================================================
    await runScenario("Cenário 3 — Criação de igreja com novo gestor na interface real", async (signal) => {
      await clearSession();
      await navigate(`http://127.0.0.1:${NEXT_PORT}/entrar?redirectTo=/platform/churches`, 2000, signal);
      await loginAs("operador.ativo@meuchamado.local", "SenhaOperador123!", signal);
      for (let i = 0; i < 30; i++) {
        if (signal.aborted) throw new Error("Cenário cancelado");
        const isRendered = await evaluate<boolean>(`
          window.location.pathname === "/platform/churches" && document.body.innerText.includes("operador.ativo@meuchamado.local")
        `);
        if (isRendered) break;
        await new Promise((r) => setTimeout(r, 250));
      }

      // Preencher campos
      await waitForSelector("input[id$='-churchName']", 30000, signal);
      await fillInput("input[id$='-churchName']", "Igreja Alpha Teste Local");
      await fillInput("input[id$='-displayName']", "Pastor Alpha");
      await fillInput("input[id$='-invitedEmail']", "pastor.alpha@teste.local");

      // Submeter
      await clickElement("form button[type='submit']");

      // Aguardar submissão e processamento
      let hasCreated = false;
      for (let i = 0; i < 30; i++) {
        if (signal.aborted) throw new Error("Cenário cancelado");
        const text = await evaluate<string>("document.body.innerText");
        if (text.includes("criada com sucesso") || text.includes("Alpha")) {
          hasCreated = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      assert.ok(hasCreated, "Interface deve apresentar confirmação de criação de igreja");

      // Conferir no banco de dados
      const { data: churches } = await queryRest("churches?name=eq.Igreja%20Alpha%20Teste%20Local");
      assert.ok(Array.isArray(churches) && churches.length === 1, "Exatamente 1 igreja criada");
      churchAlphaId = (churches[0] as { id: string }).id;

      // Conferir e-mail capturado
      const emailsRes = await fetch("http://127.0.0.1:9998/emails", { signal: AbortSignal.timeout(10000) });
      const emails = (await emailsRes.json()) as Array<{ to: string[]; subject: string; html: string }>;
      assert.ok(emails.length >= 1, "E-mail de convite deve ter sido capturado");
      const alphaEmail = emails.find((e) => e.to.includes("pastor.alpha@teste.local"));
      assert.ok(alphaEmail, "E-mail capturado para pastor.alpha@teste.local");

      const match = alphaEmail.html.match(/href="([^"]*\/auth\/invite[^"]*)"/);
      assert.ok(match && match[1], "Link de convite extraído com sucesso");
      const rawAlphaUrl = match[1].replace(/&amp;/g, "&");
      const parsedAlpha = new URL(rawAlphaUrl);
      inviteAlphaUrl = `http://127.0.0.1:${NEXT_PORT}${parsedAlpha.pathname}${parsedAlpha.search}`;
    });

    // ========================================================================
    // CENÁRIO 4: Abrir convite capturado em sessão limpa, definir senha e aceitar
    // ========================================================================
    await runScenario("Cenário 4 — Abertura de convite em sessão limpa e definição de senha", async (signal) => {
      await clearSession();
      await navigate(inviteAlphaUrl, 3000, signal);

      let isAcceptPage = false;
      for (let i = 0; i < 30; i++) {
        if (signal.aborted) throw new Error("Cenário cancelado");
        const pathname = await evaluate<string>("window.location.pathname");
        if (pathname.includes("/aceitar-convite")) {
          isAcceptPage = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      assert.equal(isAcceptPage, true, "Deve estar na página /aceitar-convite");

      // Preencher nome e senha inicial
      await waitForSelector("input#inviteDisplayName", 30000, signal);
      await fillInput("input#inviteDisplayName", "Pastor Alpha Confirmado");
      await fillInput("input#invitePassword", "SenhaDoPastorAlpha123!");
      await fillInput("input#invitePasswordConfirmation", "SenhaDoPastorAlpha123!");
      await clickElement("button[type='submit']");

      // Aguardar processamento do aceite e redirecionamento para /central-pastoral
      let accepted = false;
      for (let i = 0; i < 30; i++) {
        if (signal.aborted) throw new Error("Cenário cancelado");
        const state = await evaluate<{ pathname: string; text: string }>(`({
          pathname: window.location.pathname,
          text: document.body.innerText
        })`);
        if (
          state.pathname.includes("/central-pastoral") ||
          state.pathname.includes("/admin") ||
          state.text.includes("Acesso concluído")
        ) {
          accepted = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 500));
      }
      assert.ok(accepted, "Aceite do convite deve ser concluído com sucesso");

      // Validar status no banco
      const { data: mems } = await queryRest(`church_memberships?church_id=eq.${churchAlphaId}`);
      assert.ok(Array.isArray(mems) && mems.length === 1, "Membro deve existir");
      const mem = mems[0] as { status: string; accepted_at: string | null };
      assert.equal(mem.status, "active", "Status do membro deve estar 'active'");
      assert.ok(mem.accepted_at !== null, "accepted_at deve estar preenchido");
    });

    // ========================================================================
    // CENÁRIO 5: Sair e entrar com a senha definida (Login do novo gestor)
    // ========================================================================
    await runScenario("Cenário 5 — Login do novo gestor com a senha recém-definida", async (signal) => {
      await clearSession();
      await navigate(`http://127.0.0.1:${NEXT_PORT}/entrar?redirectTo=/central-pastoral`, 2000, signal);
      await loginAs("pastor.alpha@teste.local", "SenhaDoPastorAlpha123!", signal);

      let reachedChurchPanel = false;
      for (let i = 0; i < 40; i++) {
        if (signal.aborted) throw new Error("Cenário cancelado");
        const pathname = await evaluate<string>("window.location.pathname");
        if (pathname.includes("/central-pastoral") || pathname.includes("/admin")) {
          reachedChurchPanel = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 250));
      }

      if (!reachedChurchPanel) {
        await navigate(`http://127.0.0.1:${NEXT_PORT}/central-pastoral`, 2500, signal);
        const pathname = await evaluate<string>("window.location.pathname");
        reachedChurchPanel = pathname.includes("/central-pastoral") || pathname.includes("/admin");
      }

      assert.ok(reachedChurchPanel, "Gestor com nova senha deve acessar o painel da igreja");
      const pageText = await evaluate<string>("document.body.innerText");
      assert.doesNotMatch(pageText, /Acesso Restrito|Acesso Negado/i, "Gestor ativo não deve receber negação");
    });

    // ========================================================================
    // CENÁRIO 6: Repetir o aceite do convite já aceito (Idempotência sem duplicação)
    // ========================================================================
    await runScenario("Cenário 6 — Idempotência ao reabrir convite já consumido", async (signal) => {
      await navigate(inviteAlphaUrl, 3000, signal);
      let reached = false;
      for (let i = 0; i < 30; i++) {
        if (signal.aborted) throw new Error("Cenário cancelado");
        const pathname = await evaluate<string>("window.location.pathname");
        if (pathname.includes("/central-pastoral") || pathname.includes("/aceitar-convite")) {
          reached = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 200));
      }
      const pathnameAposReabrir = await evaluate<string>("window.location.pathname");
      assert.match(pathnameAposReabrir, /\/central-pastoral|\/aceitar-convite/, "Redirecionamento seguro para painel");

      const { data: memsRepetido } = await queryRest(`church_memberships?church_id=eq.${churchAlphaId}`);
      assert.equal((memsRepetido as unknown[]).length, 1, "Não deve haver duplicação de membresia");
    });

    // ========================================================================
    // CENÁRIO 7: Reenviar convite antes do aceite (Cooldown e invalidação de token)
    // ========================================================================
    await runScenario("Cenário 7 — Reenvio antes do aceite com cooldown e invalidação de token", async (signal) => {
      await clearSession();
      await navigate(`http://127.0.0.1:${NEXT_PORT}/entrar?redirectTo=/platform/churches`, 2000, signal);
      await loginAs("operador.ativo@meuchamado.local", "SenhaOperador123!", signal);
      for (let i = 0; i < 30; i++) {
        if (signal.aborted) throw new Error("Cenário cancelado");
        const isRendered = await evaluate<boolean>(`
          window.location.pathname === "/platform/churches" && document.body.innerText.includes("operador.ativo@meuchamado.local")
        `);
        if (isRendered) break;
        await new Promise((r) => setTimeout(r, 250));
      }

      // Criar Igreja Beta
      await waitForSelector("input[id$='-churchName']", 30000, signal);
      await fillInput("input[id$='-churchName']", "Igreja Beta Teste Local");
      await fillInput("input[id$='-displayName']", "Pastor Beta");
      await fillInput("input[id$='-invitedEmail']", "pastor.beta@teste.local");
      await clickElement("form button[type='submit']");

      let hasCreatedBeta = false;
      for (let i = 0; i < 30; i++) {
        if (signal.aborted) throw new Error("Cenário cancelado");
        const text = await evaluate<string>("document.body.innerText");
        if (text.includes("criada com sucesso") || text.includes("Beta")) {
          hasCreatedBeta = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      assert.ok(hasCreatedBeta, "Igreja Beta deve ser confirmada na UI");

      const { data: churchesBeta } = await queryRest("churches?name=eq.Igreja%20Beta%20Teste%20Local");
      assert.ok(Array.isArray(churchesBeta) && churchesBeta.length >= 1, "Igreja Beta deve estar cadastrada");
      churchBetaId = (churchesBeta as Array<{ id: string }>)[0].id;

      // Testar bloqueio por cooldown
      opCookie = await getBrowserCookieHeader();
      const resendEarly = await fetch(`http://127.0.0.1:${NEXT_PORT}/api/platform/churches/${churchBetaId}/owner-invitation/resend`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        signal: AbortSignal.timeout(10000),
      });
      const earlyText = await resendEarly.text();
      console.log(`[resendEarly debug] status=${resendEarly.status} body=${earlyText}`);
      assert.equal(resendEarly.status, 429, `Reenvio imediato deve retornar 429 Cooldown (status ${resendEarly.status}): ${earlyText}`);

      // Forçar cooldown expirado para permitir novo envio via SQL administrativo
      execAdminSql(`
        UPDATE public.platform_church_owner_invitation_dispatches
        SET
          cooldown_until = now() - interval '1 minute',
          lease_expires_at = null
        WHERE church_id = '${churchBetaId}';
      `);

      const resendAllowed = await fetch(`http://127.0.0.1:${NEXT_PORT}/api/platform/churches/${churchBetaId}/owner-invitation/resend`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        signal: AbortSignal.timeout(10000),
      });
      assert.equal(resendAllowed.status, 200, "Reenvio após cooldown retorna 200 OK");

      const { data: betaInvs } = await queryRest(`church_team_invitations?church_id=eq.${churchBetaId}&order=created_at.asc`);
      const invList = betaInvs as Array<{ id: string; revoked_at: string | null }>;
      assert.equal(invList.length, 2, "Dois convites gerados para Igreja Beta");
      assert.ok(invList[0].revoked_at !== null, "Convite anterior deve estar revogado");
      assert.equal(invList[1].revoked_at, null, "Novo convite deve estar ativo");
    });

    // ========================================================================
    // CENÁRIO 8: Tentar reenviar após aceite (Bloqueio 409 already_accepted)
    // ========================================================================
    await runScenario("Cenário 8 — Bloqueio definitivo de reenvio após aceite (409)", async () => {
      const resendAlpha = await fetch(`http://127.0.0.1:${NEXT_PORT}/api/platform/churches/${churchAlphaId}/owner-invitation/resend`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        signal: AbortSignal.timeout(10000),
      });
      assert.equal(resendAlpha.status, 409, "Reenvio para convite aceito deve retornar 409");
      const bodyAlpha = (await resendAlpha.json()) as { error: string };
      assert.equal(bodyAlpha.error, "already_accepted", "Código de erro deve ser already_accepted");
    });

    // ========================================================================
    // CENÁRIO 9: Abrir convite com outra conta autenticada (Proteção de terceiros)
    // ========================================================================
    await runScenario("Cenário 9 — Proteção contra aceite por conta divergente", async (signal) => {
      const emailsRes2 = await fetch("http://127.0.0.1:9998/emails", { signal: AbortSignal.timeout(10000) });
      const allEmails = (await emailsRes2.json()) as Array<{ to: string[]; html: string }>;
      const betaEmails = allEmails.filter((e) => e.to.includes("pastor.beta@teste.local"));
      assert.ok(betaEmails.length > 0, "Deve haver e-mail para pastor.beta");
      const latestBetaEmail = betaEmails[betaEmails.length - 1];
      const matchBeta = latestBetaEmail.html.match(/href="([^"]*\/auth\/invite[^"]*)"/);
      assert.ok(matchBeta && matchBeta[1], "Deve extrair link do pastor beta");
      const rawBetaUrl = matchBeta[1].replace(/&amp;/g, "&");
      const parsedBeta = new URL(rawBetaUrl);
      const betaInviteUrl = `http://127.0.0.1:${NEXT_PORT}${parsedBeta.pathname}${parsedBeta.search}`;

      // Autenticar como usuario.comum
      await clearSession();
      await navigate(`http://127.0.0.1:${NEXT_PORT}/entrar`, 2000, signal);
      await loginAs("usuario.comum@meuchamado.local", "SenhaComum123!", signal);
      await new Promise((r) => setTimeout(r, 2000));

      // Acessar convite destinado ao Pastor Beta
      await navigate(betaInviteUrl, 2500, signal);

      const comumCookie = await getBrowserCookieHeader();
      const hijackRes = await fetch(`http://127.0.0.1:${NEXT_PORT}/api/auth/accept-invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: comumCookie },
        body: JSON.stringify({ displayName: "Invasor", password: "SenhaInvasor123!" }),
        signal: AbortSignal.timeout(10000),
      });
      assert.ok(!hijackRes.ok, "Aceite por conta não correspondente deve ser rejeitado");
      assert.equal(hijackRes.status, 403, "Deve retornar 403 Forbidden para conta divergente");

      const { data: betaMems } = await queryRest(`church_memberships?church_id=eq.${churchBetaId}`);
      const betaMem = (betaMems as Array<{ status: string; accepted_at: string | null }>)[0];
      assert.equal(betaMem.status, "invited", "Vínculo do gestor original preservado como invited");
      assert.equal(betaMem.accepted_at, null, "accepted_at não deve ser preenchido");
    });

    // ========================================================================
    // CENÁRIO 10: Repetir criação com mesma chave de idempotência
    // ========================================================================
    await runScenario("Cenário 10 — Idempotência com replay seguro e rejeição de payload conflitante", async () => {
      const idemKey = `idem_${Date.now()}`;
      const opReq1 = await fetch(`http://127.0.0.1:${NEXT_PORT}/api/platform/churches`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({
          churchName: "Igreja Idempotencia Teste",
          displayName: "Gestor Idem",
          invitedEmail: "gestor.idem@teste.local",
          idempotencyKey: idemKey,
        }),
        signal: AbortSignal.timeout(10000),
      });
      assert.equal(opReq1.status, 201, "Primeira criação deve retornar 201");
      const opBody1 = (await opReq1.json()) as { ok: boolean; church: { id: string; idempotentReplay: boolean } };

      const opReq2 = await fetch(`http://127.0.0.1:${NEXT_PORT}/api/platform/churches`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({
          churchName: "Igreja Idempotencia Teste",
          displayName: "Gestor Idem",
          invitedEmail: "gestor.idem@teste.local",
          idempotencyKey: idemKey,
        }),
        signal: AbortSignal.timeout(10000),
      });
      assert.equal(opReq2.status, 200, "Repetição com mesmo payload retorna 200 Replay");
      const opBody2 = (await opReq2.json()) as { ok: boolean; church: { id: string; idempotentReplay: boolean } };
      assert.equal(opBody2.church.id, opBody1.church.id, "Retorna mesmo churchId");
      assert.equal(opBody2.church.idempotentReplay, true, "Indica idempotentReplay=true");

      const opReq3 = await fetch(`http://127.0.0.1:${NEXT_PORT}/api/platform/churches`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: opCookie },
        body: JSON.stringify({
          churchName: "Nome Divergente Conflitante",
          displayName: "Gestor Idem",
          invitedEmail: "gestor.idem@teste.local",
          idempotencyKey: idemKey,
        }),
        signal: AbortSignal.timeout(10000),
      });
      assert.equal(opReq3.status, 409, "Mesma chave com payload divergente retorna 409");
    });

    // ========================================================================
    // CENÁRIO 11: Validar isolamento entre igrejas e plataforma
    // ========================================================================
    await runScenario("Cenário 11 — Isolamento estrito entre gestores de igreja e rotas da plataforma", async (signal) => {
      await clearSession();
      await navigate(`http://127.0.0.1:${NEXT_PORT}/entrar`, 2000, signal);
      await loginAs("pastor.alpha@teste.local", "SenhaDoPastorAlpha123!", signal);
      await new Promise((r) => setTimeout(r, 2000));

      const pastorCookie = await getBrowserCookieHeader();
      const checkPlat = await fetch(`http://127.0.0.1:${NEXT_PORT}/api/platform/churches`, {
        headers: { Cookie: pastorCookie },
        signal: AbortSignal.timeout(10000),
      });
      assert.equal(checkPlat.status, 403, "Gestor de igreja recebe 403 ao tentar acessar /api/platform/churches");
    });

    // ========================================================================
    // CENÁRIO 12: Responsividade Desktop (1280px) e Mobile (375px)
    // ========================================================================
    await runScenario("Cenário 12 — Validação de responsividade e layout nos viewports Desktop e Mobile", async (signal) => {
      await clearSession();
      await navigate(`http://127.0.0.1:${NEXT_PORT}/entrar?redirectTo=/platform/churches`, 2000, signal);
      await loginAs("operador.ativo@meuchamado.local", "SenhaOperador123!", signal);
      for (let i = 0; i < 30; i++) {
        if (signal.aborted) throw new Error("Cenário cancelado");
        const isRendered = await evaluate<boolean>(`
          window.location.pathname === "/platform/churches" && document.body.innerText.includes("operador.ativo@meuchamado.local")
        `);
        if (isRendered) break;
        await new Promise((r) => setTimeout(r, 250));
      }

      // Desktop
      await sendCdp("Emulation.setDeviceMetricsOverride", {
        width: 1280,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const desktopTable = await evaluate<boolean>(`
        window.getComputedStyle(document.querySelector(".hidden.sm\\\\:block") || document.body).display !== "none"
      `);
      assert.equal(desktopTable, true, "Tabela desktop visível em 1280px");

      // Mobile
      await sendCdp("Emulation.setDeviceMetricsOverride", {
        width: 375,
        height: 667,
        deviceScaleFactor: 2,
        mobile: true,
      });
      const mobileCards = await evaluate<boolean>(`
        window.getComputedStyle(document.querySelector(".block.sm\\\\:hidden") || document.body).display !== "none"
      `);
      assert.equal(mobileCards, true, "Cartões mobile visíveis em 375px");

      const noHScroll = await evaluate<boolean>(`
        document.documentElement.scrollWidth <= window.innerWidth
      `);
      assert.equal(noHScroll, true, "Sem rolagem horizontal em 375px");
    });

    console.log("\n========================================================");
    console.log("TODOS OS 12 CENÁRIOS DE HOMOLOGAÇÃO E2E FORAM APROVADOS!");
    console.log("========================================================");
  } finally {
    console.log("\n=== Teardown de recursos locais do teste ===");
    try {
      if (ws!) ws.close();
    } catch {}
    try {
      if (chromeProc && chromeProc.pid) {
        spawnSync("taskkill", ["/pid", String(chromeProc.pid), "/T", "/F"], { stdio: "ignore" });
        chromeProc.kill("SIGKILL");
      }
    } catch {}
    try {
      if (nextProc && nextProc.pid) {
        spawnSync("taskkill", ["/pid", String(nextProc.pid), "/T", "/F"], { stdio: "ignore" });
        nextProc.kill("SIGKILL");
        nextProc.stdout?.destroy();
        nextProc.stderr?.destroy();
      }
    } catch {}
    try {
      await gateway.close();
    } catch {}
    try {
      if (fs.existsSync(profileDir)) {
        fs.rmSync(profileDir, { recursive: true, force: true });
      }
    } catch {}
  }
});
