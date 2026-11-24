import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import {
  isPreviewBarrierEnabled,
  getExpectedBarrierToken,
  isRequestAuthorized,
  PREVIEW_BARRIER_COOKIE,
  PREVIEW_BARRIER_HEADER,
  sanitizeNextRedirect,
  timingSafeEqualStr,
} from "../src/lib/auth/preview-barrier";
import {
  handlePostPreviewBarrier,
  handleDeletePreviewBarrier,
  resetRateLimitStore,
} from "../src/app/api/preview-barrier/route";
import { proxy } from "../src/proxy";

const TEST_PASSWORD = "segredo-de-homologacao-fase46a-2026";
const TEST_PEPPER = "pepper-adicional-de-assinatura-2026";

// -----------------------------------------------------------------------------
// 1. Regras de Ativação, Imunidade de Produção e Fail-Closed
// -----------------------------------------------------------------------------
test("Preview Barrier: 1. Imunidade de Produção: barreira é SEMPRE desativada em VERCEL_ENV=production", () => {
  const result = isPreviewBarrierEnabled({
    VERCEL_ENV: "production",
    PREVIEW_BARRIER_ENABLED: "true",
    PREVIEW_ACCESS_PASSWORD: TEST_PASSWORD,
  });
  assert.strictEqual(
    result,
    false,
    "A barreira NUNCA pode ser ativada em produção oficial"
  );
});

test("Preview Barrier: 2. Fail-Closed: Ativada em VERCEL_ENV=preview mesmo sem PREVIEW_ACCESS_PASSWORD configurada", () => {
  const isEnabled = isPreviewBarrierEnabled({
    VERCEL_ENV: "preview",
    PREVIEW_ACCESS_PASSWORD: "",
  });
  assert.strictEqual(isEnabled, true, "Deve permanecer ativada para bloquear requisições");

  const req = new Request("https://preview.meuchamado.org/painel");
  const isAuth = isRequestAuthorized(req, "");
  isAuth.then((auth) => {
    assert.strictEqual(auth, false, "Sem senha configurada, o acesso deve falhar fechado");
  });
});

test("Preview Barrier: 3. Permanece desativada quando explicitamente desabilitada via PREVIEW_BARRIER_ENABLED=false", () => {
  const result = isPreviewBarrierEnabled({
    VERCEL_ENV: "preview",
    PREVIEW_BARRIER_ENABLED: "false",
    PREVIEW_ACCESS_PASSWORD: TEST_PASSWORD,
  });
  assert.strictEqual(result, false);
});

test("Preview Barrier: 4. Ativada em VERCEL_ENV=preview com senha configurada", () => {
  const result = isPreviewBarrierEnabled({
    VERCEL_ENV: "preview",
    PREVIEW_ACCESS_PASSWORD: TEST_PASSWORD,
  });
  assert.strictEqual(result, true);
});

test("Preview Barrier: 5. Ativada com PREVIEW_BARRIER_ENABLED=true", () => {
  const result = isPreviewBarrierEnabled({
    PREVIEW_BARRIER_ENABLED: "true",
    PREVIEW_ACCESS_PASSWORD: TEST_PASSWORD,
  });
  assert.strictEqual(result, true);
});

// -----------------------------------------------------------------------------
// 2. Token de Acesso, Criptografia e Timing Attack
// -----------------------------------------------------------------------------
test("Preview Barrier: 6. Gera token determinístico SHA-256 com salt seguro", async () => {
  const token1 = await getExpectedBarrierToken(TEST_PASSWORD);
  const token2 = await getExpectedBarrierToken(TEST_PASSWORD);
  const differentToken = await getExpectedBarrierToken("outra-senha-errada");

  assert.strictEqual(token1, token2);
  assert.notStrictEqual(token1, differentToken);
  assert.strictEqual(token1.length, 64, "Token SHA-256 deve ter 64 caracteres hexadecimais");
});

test("Preview Barrier: 7. PREVIEW_BARRIER_SECRET altera o token derivado (pepper adicional)", async () => {
  const tokenWithoutPepper = await getExpectedBarrierToken(TEST_PASSWORD);
  const tokenWithPepper = await getExpectedBarrierToken(TEST_PASSWORD, TEST_PEPPER);

  assert.notStrictEqual(tokenWithoutPepper, tokenWithPepper);
  assert.strictEqual(tokenWithPepper.length, 64);
});

test("Preview Barrier: 8. timingSafeEqualStr realiza comparação segura em tempo constante", () => {
  assert.strictEqual(timingSafeEqualStr("minha-senha", "minha-senha"), true);
  assert.strictEqual(timingSafeEqualStr("minha-senha", "outra-senha"), false);
  assert.strictEqual(timingSafeEqualStr("minha-senha", "minha"), false);
  assert.strictEqual(timingSafeEqualStr("", ""), true);
  assert.strictEqual(timingSafeEqualStr(null, "senha"), false);
  assert.strictEqual(timingSafeEqualStr(undefined, undefined), false);
});

test("Preview Barrier: 9. isRequestAuthorized rejeita requisição sem credenciais", async () => {
  const req = new Request("https://preview.meuchamado.org/painel");
  const isAuth = await isRequestAuthorized(req, TEST_PASSWORD);
  assert.strictEqual(isAuth, false);
});

test("Preview Barrier: 10. isRequestAuthorized autoriza com cabeçalho x-preview-barrier-token correto", async () => {
  const req = new Request("https://preview.meuchamado.org/api/pessoas", {
    headers: {
      [PREVIEW_BARRIER_HEADER]: TEST_PASSWORD,
    },
  });
  const isAuth = await isRequestAuthorized(req, TEST_PASSWORD);
  assert.strictEqual(isAuth, true);
});

test("Preview Barrier: 11. isRequestAuthorized rejeita cabeçalho com senha incorreta", async () => {
  const req = new Request("https://preview.meuchamado.org/api/pessoas", {
    headers: {
      [PREVIEW_BARRIER_HEADER]: "senha-incorreta",
    },
  });
  const isAuth = await isRequestAuthorized(req, TEST_PASSWORD);
  assert.strictEqual(isAuth, false);
});

test("Preview Barrier: 12. isRequestAuthorized autoriza com cookie de sessão válido", async () => {
  const token = await getExpectedBarrierToken(TEST_PASSWORD);
  const req = new Request("https://preview.meuchamado.org/painel", {
    headers: {
      cookie: `${PREVIEW_BARRIER_COOKIE}=${token}; outro_cookie=123`,
    },
  });
  const isAuth = await isRequestAuthorized(req, TEST_PASSWORD);
  assert.strictEqual(isAuth, true);
});

test("Preview Barrier: 13. isRequestAuthorized rejeita cookie adulterado", async () => {
  const req = new Request("https://preview.meuchamado.org/painel", {
    headers: {
      cookie: `${PREVIEW_BARRIER_COOKIE}=token_falsificado_123456`,
    },
  });
  const isAuth = await isRequestAuthorized(req, TEST_PASSWORD);
  assert.strictEqual(isAuth, false);
});

// -----------------------------------------------------------------------------
// 3. Sanitização contra Open Redirect
// -----------------------------------------------------------------------------
test("Preview Barrier: 14. sanitizeNextRedirect bloqueia URLs externas e malformadas", () => {
  assert.strictEqual(sanitizeNextRedirect("https://evil.com"), "/");
  assert.strictEqual(sanitizeNextRedirect("//evil.com"), "/");
  assert.strictEqual(sanitizeNextRedirect("/\\evil.com"), "/");
  assert.strictEqual(sanitizeNextRedirect("javascript:alert(1)"), "/");
  assert.strictEqual(sanitizeNextRedirect(""), "/");
  assert.strictEqual(sanitizeNextRedirect(null), "/");
  assert.strictEqual(sanitizeNextRedirect("/central-pastoral"), "/central-pastoral");
  assert.strictEqual(sanitizeNextRedirect("/pessoas/123?tab=dados"), "/pessoas/123?tab=dados");
});

// -----------------------------------------------------------------------------
// 4. API Route Handler e Rate Limiting (/api/preview-barrier)
// -----------------------------------------------------------------------------
test("Preview Barrier API: 15. Rejeita corpo malformado com 400", async () => {
  resetRateLimitStore();
  const req = new NextRequest("https://preview.meuchamado.org/api/preview-barrier", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "not-json",
  });
  const res = await handlePostPreviewBarrier(req, { configuredPassword: TEST_PASSWORD });
  assert.strictEqual(res.status, 400);
});

test("Preview Barrier API: 16. Rejeita senha incorreta com 401 e informa tentativas restantes", async () => {
  resetRateLimitStore();
  const req = new NextRequest("https://preview.meuchamado.org/api/preview-barrier", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: "senha-errada" }),
  });
  const res = await handlePostPreviewBarrier(req, {
    configuredPassword: TEST_PASSWORD,
    ipOverride: "test-client-1",
    nowOverride: 1000,
  });
  assert.strictEqual(res.status, 401);
  const data = await res.json();
  assert.strictEqual(data.error, "Senha de acesso incorreta.");
  assert.strictEqual(data.remainingAttempts, 4);
});

test("Preview Barrier API: 17. Bloqueia com 429 após 5 tentativas incorretas (Rate Limiting)", async () => {
  resetRateLimitStore();
  const testIp = "brute-force-attacker";

  for (let i = 1; i <= 4; i++) {
    const req = new NextRequest("https://preview.meuchamado.org/api/preview-barrier", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: `tentativa-${i}` }),
    });
    const res = await handlePostPreviewBarrier(req, {
      configuredPassword: TEST_PASSWORD,
      ipOverride: testIp,
      nowOverride: 1000 + i * 10,
    });
    assert.strictEqual(res.status, 401);
  }

  // 5ª tentativa: atinge o limite
  const req5 = new NextRequest("https://preview.meuchamado.org/api/preview-barrier", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: "tentativa-5" }),
  });
  const res5 = await handlePostPreviewBarrier(req5, {
    configuredPassword: TEST_PASSWORD,
    ipOverride: testIp,
    nowOverride: 1050,
  });
  assert.strictEqual(res5.status, 429);
  assert.strictEqual(res5.headers.get("retry-after"), "900");

  // 6ª tentativa antes de expirar a janela: permanece 429
  const req6 = new NextRequest("https://preview.meuchamado.org/api/preview-barrier", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_PASSWORD }),
  });
  const res6 = await handlePostPreviewBarrier(req6, {
    configuredPassword: TEST_PASSWORD,
    ipOverride: testIp,
    nowOverride: 1100,
  });
  assert.strictEqual(res6.status, 429);
});

test("Preview Barrier API: 18. Aceita senha correta e grava cookie seguro com 200", async () => {
  resetRateLimitStore();
  const req = new NextRequest("https://preview.meuchamado.org/api/preview-barrier", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_PASSWORD }),
  });
  const res = await handlePostPreviewBarrier(req, { configuredPassword: TEST_PASSWORD });
  assert.strictEqual(res.status, 200);

  const cookie = res.cookies.get(PREVIEW_BARRIER_COOKIE);
  assert.ok(cookie, "Deve gravar o cookie da barreira");
  assert.strictEqual(cookie?.httpOnly, true);
  assert.strictEqual(cookie?.sameSite, "lax");
  assert.strictEqual(cookie?.path, "/");
  assert.ok(cookie?.maxAge && cookie.maxAge > 0);
});

test("Preview Barrier API: 19. DELETE revoga a sessão de preview com maxAge: 0", async () => {
  const res = await handleDeletePreviewBarrier();
  assert.strictEqual(res.status, 200);
  const cookie = res.cookies.get(PREVIEW_BARRIER_COOKIE);
  assert.ok(cookie);
  assert.strictEqual(cookie?.maxAge, 0);
});

// -----------------------------------------------------------------------------
// 5. Testes de Integração com Next.js Proxy (Middleware)
// -----------------------------------------------------------------------------
test("Preview Proxy: 20. Em produção oficial, requisições passam sem bloqueio", async () => {
  const originalEnv = { ...process.env };
  try {
    process.env.VERCEL_ENV = "production";
    process.env.PREVIEW_ACCESS_PASSWORD = TEST_PASSWORD;

    const req = new NextRequest("https://www.meuchamado.org/painel");
    const res = await proxy(req);
    // Em produção, não redireciona para /preview-access
    assert.strictEqual(res.headers.get("location"), null);
    assert.notStrictEqual(res.status, 401);
  } finally {
    process.env = originalEnv;
  }
});

test("Preview Proxy: 21. Em preview não autenticada, página redireciona para /preview-access?next=...", async () => {
  const originalEnv = { ...process.env };
  try {
    process.env.VERCEL_ENV = "preview";
    process.env.PREVIEW_ACCESS_PASSWORD = TEST_PASSWORD;

    const req = new NextRequest("https://preview.meuchamado.org/pessoas/123");
    const res = await proxy(req);

    assert.strictEqual(res.status, 307);
    const location = res.headers.get("location");
    assert.ok(location?.includes("/preview-access?next=%2Fpessoas%2F123"));
    assert.strictEqual(res.headers.get("x-robots-tag"), "noindex, nofollow");
  } finally {
    process.env = originalEnv;
  }
});

test("Preview Proxy: 22. Em preview não autenticada, rota /api/* responde 401 JSON", async () => {
  const originalEnv = { ...process.env };
  try {
    process.env.VERCEL_ENV = "preview";
    process.env.PREVIEW_ACCESS_PASSWORD = TEST_PASSWORD;

    const req = new NextRequest("https://preview.meuchamado.org/api/pessoas");
    const res = await proxy(req);

    assert.strictEqual(res.status, 401);
    const data = await res.json();
    assert.strictEqual(data.error, "preview_barrier_required");
    assert.strictEqual(res.headers.get("x-robots-tag"), "noindex, nofollow");
  } finally {
    process.env = originalEnv;
  }
});

test("Preview Proxy: 23. Rotas isentas (/preview-access, /api/preview-barrier) passam diretamente", async () => {
  const originalEnv = { ...process.env };
  try {
    process.env.VERCEL_ENV = "preview";
    process.env.PREVIEW_ACCESS_PASSWORD = TEST_PASSWORD;

    const reqPage = new NextRequest("https://preview.meuchamado.org/preview-access");
    const resPage = await proxy(reqPage);
    assert.strictEqual(resPage.headers.get("location"), null);

    const reqApi = new NextRequest("https://preview.meuchamado.org/api/preview-barrier");
    const resApi = await proxy(reqApi);
    assert.notStrictEqual(resApi.status, 401);
  } finally {
    process.env = originalEnv;
  }
});

test("Preview Proxy: 24. Requisição com cookie de autorização válido tem acesso liberado", async () => {
  const originalEnv = { ...process.env };
  try {
    process.env.VERCEL_ENV = "preview";
    process.env.PREVIEW_ACCESS_PASSWORD = TEST_PASSWORD;

    const token = await getExpectedBarrierToken(TEST_PASSWORD);
    const req = new NextRequest("https://preview.meuchamado.org/painel", {
      headers: {
        cookie: `${PREVIEW_BARRIER_COOKIE}=${token}`,
      },
    });

    const res = await proxy(req);
    assert.strictEqual(res.headers.get("location"), null);
    assert.strictEqual(res.headers.get("x-robots-tag"), "noindex, nofollow");
  } finally {
    process.env = originalEnv;
  }
});

test("Preview Proxy: 25. Redirecionamento da preview sanitiza parâmetro next contra Open Redirect", async () => {
  const originalEnv = { ...process.env };
  try {
    process.env.VERCEL_ENV = "preview";
    process.env.PREVIEW_ACCESS_PASSWORD = TEST_PASSWORD;

    const req = new NextRequest("https://preview.meuchamado.org//evil.com");
    const res = await proxy(req);

    assert.strictEqual(res.status, 307);
    const location = res.headers.get("location");
    // Deve sanitizar '//evil.com' para '/'
    assert.ok(location?.includes("/preview-access?next=%2F"));
  } finally {
    process.env = originalEnv;
  }
});
