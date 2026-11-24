import test from "node:test";
import assert from "node:assert/strict";
import {
  PROD_SUPABASE_REF,
  STAGING_SUPABASE_REF,
  getEnvironmentName,
  isStagingEnvironment,
  validateEnvironmentSecurity,
} from "../src/lib/env";

test("Pacote 75.33 — 1. Bloqueia fatalmente tentativa de executar staging/test/preview apontando para Produção", () => {
  const prodUrl = `https://${PROD_SUPABASE_REF}.supabase.co`;

  assert.throws(
    () => {
      validateEnvironmentSecurity(prodUrl, "staging");
    },
    {
      name: "Error",
      message: /FATAL_ENVIRONMENT_MISCONFIGURATION/,
    },
    "Deve lançar erro fatal ao tentar rodar staging contra produção"
  );

  assert.throws(
    () => {
      validateEnvironmentSecurity(prodUrl, "test");
    },
    {
      name: "Error",
      message: /FATAL_ENVIRONMENT_MISCONFIGURATION/,
    },
    "Deve lançar erro fatal ao tentar rodar test contra produção"
  );

  assert.throws(
    () => {
      validateEnvironmentSecurity(prodUrl, "preview");
    },
    {
      name: "Error",
      message: /FATAL_ENVIRONMENT_MISCONFIGURATION/,
    },
    "Deve lançar erro fatal ao tentar rodar preview contra produção"
  );
});

test("Pacote 75.33 — 2. Aprova inicialização com URL do Staging oficial", () => {
  const stagingUrl = `https://${STAGING_SUPABASE_REF}.supabase.co`;

  assert.doesNotThrow(() => {
    validateEnvironmentSecurity(stagingUrl, "staging");
  });

  assert.doesNotThrow(() => {
    validateEnvironmentSecurity(stagingUrl, "test");
  });
});

test("Pacote 75.33 — 3. isStagingEnvironment identifica corretamente endpoint de Staging", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalEnv = process.env.NEXT_PUBLIC_ENVIRONMENT;

  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${STAGING_SUPABASE_REF}.supabase.co`;
    process.env.NEXT_PUBLIC_ENVIRONMENT = "staging";

    assert.equal(isStagingEnvironment(), true);
    assert.equal(getEnvironmentName(), "staging");
  } finally {
    process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    process.env.NEXT_PUBLIC_ENVIRONMENT = originalEnv;
  }
});

test("Pacote 75.33 — 4. Inexistência de segredos privados com prefixo NEXT_PUBLIC_", async () => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  const envFiles = [".env.example", ".env.staging.example"];

  for (const envFile of envFiles) {
    try {
      const content = await fs.readFile(
        path.join(process.cwd(), envFile),
        "utf-8"
      );
      const lines = content.split("\n");

      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith("#") || !trimmed.includes("=")) continue;
        const [key] = trimmed.split("=");

        if (key.startsWith("NEXT_PUBLIC_")) {
          assert.doesNotMatch(
            key,
            /SERVICE_ROLE|SECRET_KEY|HMAC_SECRET|PRIVATE/i,
            `Variável pública '${key}' não pode conter segredos privados em ${envFile}`
          );
        }
      }
    } catch {
      // Arquivo opcional
    }
  }
});
