import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {
  PROD_SUPABASE_REF,
  STAGING_SUPABASE_REF,
  validateEnvironmentSecurity,
  isStagingEnvironment,
} from "../src/lib/env";
import {
  isPreviewBarrierEnabled,
  sanitizeNextRedirect,
  timingSafeEqualStr,
} from "../src/lib/auth/preview-barrier";

describe("Pacote 75.69 — Prontidão e Homologação da Web Staging", () => {
  it("valida integridade de .env.staging apontando exclusivamente para o Staging", async () => {
    const envStaging = await fs.readFile(
      path.join(process.cwd(), ".env.staging"),
      "utf-8"
    );

    assert.ok(
      envStaging.includes(STAGING_SUPABASE_REF),
      "Deve conter a referência oficial do Supabase Staging"
    );
    assert.ok(
      !envStaging.includes(PROD_SUPABASE_REF),
      "NÃO PODE conter a referência do Supabase de Produção"
    );
    assert.ok(
      !envStaging.includes("service_role"),
      "NÃO PODE expor chave service_role no arquivo público"
    );
    assert.ok(
      !envStaging.includes("SUPABASE_SECRET_KEY"),
      "NÃO PODE conter chaves de serviço administrativas"
    );
  });

  it("garante proteção de isolamento de ambientes via validateEnvironmentSecurity", () => {
    const stagingUrl = `https://${STAGING_SUPABASE_REF}.supabase.co`;
    const prodUrl = `https://${PROD_SUPABASE_REF}.supabase.co`;

    // 1. Staging com URL oficial de Staging deve ser aprovado
    assert.doesNotThrow(() => {
      validateEnvironmentSecurity(stagingUrl, "staging");
    });

    // 2. Staging com URL de Produção deve lançar erro fatal imediato
    assert.throws(
      () => {
        validateEnvironmentSecurity(prodUrl, "staging");
      },
      /FATAL_ENVIRONMENT_MISCONFIGURATION/,
      "Deve bloquear incondicionalmente URL de produção em Staging"
    );

    // 3. Desenvolvimento com URL de Produção deve lançar erro fatal imediato
    assert.throws(
      () => {
        validateEnvironmentSecurity(prodUrl, "development");
      },
      /FATAL_ENVIRONMENT_MISCONFIGURATION/,
      "Deve bloquear incondicionalmente URL de produção em Desenvolvimento"
    );
  });

  it("valida que a barreira de preview nunca é ativada em ambiente de produção", () => {
    // 1. Em Produção oficial, barreira é sumariamente desativada
    assert.equal(
      isPreviewBarrierEnabled({ VERCEL_ENV: "production" }),
      false,
      "Produção nunca deve ser bloqueada por barreira de preview"
    );

    // 2. Em Preview da Vercel, barreira é ativada em modo fail-closed
    assert.equal(
      isPreviewBarrierEnabled({ VERCEL_ENV: "preview" }),
      true,
      "Preview deve manter barreira ativada para proteger homologação"
    );

    // 3. Com flag explícita PREVIEW_BARRIER_ENABLED=true
    assert.equal(
      isPreviewBarrierEnabled({ PREVIEW_BARRIER_ENABLED: "true" }),
      true
    );

    // 4. Com flag explícita PREVIEW_BARRIER_ENABLED=false
    assert.equal(
      isPreviewBarrierEnabled({ PREVIEW_BARRIER_ENABLED: "false" }),
      false
    );
  });

  it("garante proteção contra Open Redirect na navegação pós-login", () => {
    // Redirecionamentos internos válidos
    assert.equal(sanitizeNextRedirect("/painel"), "/painel");
    assert.equal(sanitizeNextRedirect("/pessoas?filtro=ativo"), "/pessoas?filtro=ativo");
    assert.equal(sanitizeNextRedirect("/central-pastoral"), "/central-pastoral");

    // Tentativas de Open Redirect maliciosas devem reverter para /
    assert.equal(sanitizeNextRedirect("https://evil.com"), "/");
    assert.equal(sanitizeNextRedirect("//attacker.org/steal"), "/");
    assert.equal(sanitizeNextRedirect("/\\evil.com"), "/");
    assert.equal(sanitizeNextRedirect("javascript:alert(1)"), "/");
    assert.equal(sanitizeNextRedirect(null), "/");
  });

  it("valida a configuração de cabeçalhos de segurança em vercel.json sem poluição de SEO", async () => {
    const vercelConfigRaw = await fs.readFile(
      path.join(process.cwd(), "vercel.json"),
      "utf-8"
    );
    const vercelConfig = JSON.parse(vercelConfigRaw);

    assert.ok(Array.isArray(vercelConfig.headers), "vercel.json deve conter headers");
    const globalHeader = vercelConfig.headers.find((h: any) => h.source === "/(.*)");
    assert.ok(globalHeader, "Deve haver regra de header global para /(.*)");

    const headerKeys = globalHeader.headers.map((h: any) => h.key);
    assert.ok(headerKeys.includes("X-Frame-Options"), "Deve conter X-Frame-Options");
    assert.ok(headerKeys.includes("X-Content-Type-Options"), "Deve conter X-Content-Type-Options");
    assert.ok(headerKeys.includes("Referrer-Policy"), "Deve conter Referrer-Policy");

    // X-Robots-Tag não deve estar hardcoded em vercel.json para não vazar para Produção
    assert.ok(!headerKeys.includes("X-Robots-Tag"), "X-Robots-Tag não deve estar hardcoded em vercel.json");
  });

  it("compara tokens de autorização em tempo constante contra timing attacks", () => {
    assert.equal(timingSafeEqualStr("token-secreto-123", "token-secreto-123"), true);
    assert.equal(timingSafeEqualStr("token-secreto-123", "token-errado-999"), false);
    assert.equal(timingSafeEqualStr("token-secreto-123", "token"), false);
    assert.equal(timingSafeEqualStr(null, "token"), false);
    assert.equal(timingSafeEqualStr(undefined, undefined), false);
  });
});
