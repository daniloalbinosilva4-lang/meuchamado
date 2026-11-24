import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {
  PROD_SUPABASE_REF,
  STAGING_SUPABASE_REF,
  validateEnvironmentSecurity,
  isStagingEnvironment,
} from "../src/lib/env";

test("Pacote 75.44 — 1. .env.staging existe e contém apenas dados de Staging", async () => {
  const content = await fs.readFile(
    path.join(process.cwd(), ".env.staging"),
    "utf-8"
  );
  assert.match(content, new RegExp(STAGING_SUPABASE_REF));
  assert.doesNotMatch(content, new RegExp(PROD_SUPABASE_REF));
});

test("Pacote 75.44 — 2. Validação bloqueia execução de Staging se URL for de Produção", () => {
  const badUrl = `https://${PROD_SUPABASE_REF}.supabase.co`;
  assert.throws(
    () => {
      validateEnvironmentSecurity(badUrl, "staging");
    },
    /FATAL_ENVIRONMENT_MISCONFIGURATION/
  );
});

test("Pacote 75.44 — 3. Validação aprova URL de Staging oficial", () => {
  const goodUrl = `https://${STAGING_SUPABASE_REF}.supabase.co`;
  assert.doesNotThrow(() => {
    validateEnvironmentSecurity(goodUrl, "staging");
  });
});

test("Pacote 75.44 — 4. Inexistência de segredos privados no frontend (.env.staging)", async () => {
  const content = await fs.readFile(
    path.join(process.cwd(), ".env.staging"),
    "utf-8"
  );
  const lines = content.split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const [key] = trimmed.split("=");
    if (key.startsWith("NEXT_PUBLIC_")) {
      assert.doesNotMatch(
        key,
        /SECRET|SERVICE_ROLE|PRIVATE|HMAC/i,
        `Chave pública '${key}' não pode conter segredos privados`
      );
    }
  }
});
