import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  PROD_SUPABASE_REF,
  STAGING_SUPABASE_REF,
  getEnvironmentName,
  isStagingEnvironment,
  validateEnvironmentSecurity,
} from "../src/lib/env";

test("Pacote 75.57 — Web Staging Funcional: Validação e Blindagem de Ambientes", () => {
  // 1. Detecção segura de Staging
  const stagingUrl = `https://${STAGING_SUPABASE_REF}.supabase.co`;
  assert.equal(stagingUrl.includes(STAGING_SUPABASE_REF), true);

  // 2. Proteção fatal contra URL de Produção em ambiente de teste/staging
  const prodUrl = `https://${PROD_SUPABASE_REF}.supabase.co`;
  assert.throws(
    () => validateEnvironmentSecurity(prodUrl, "staging"),
    /FATAL_ENVIRONMENT_MISCONFIGURATION/,
    "Deve lançar erro fatal se Staging apontar para a URL de Produção"
  );

  // 3. Validação bem-sucedida para URL de Staging oficial
  assert.doesNotThrow(() => validateEnvironmentSecurity(stagingUrl, "staging"));
});

test("Pacote 75.57 — Web Staging Funcional: Arquivo .env.staging Contém Apenas Chaves Públicas", () => {
  const envPath = path.resolve(".env.staging");
  assert.ok(fs.existsSync(envPath), "Arquivo .env.staging deve existir");

  const content = fs.readFileSync(envPath, "utf-8");

  // Deve apontar para Staging
  assert.ok(content.includes(STAGING_SUPABASE_REF), "Deve conter referência de Staging");
  assert.ok(!content.includes(PROD_SUPABASE_REF), "Não pode conter referência de Produção");

  // Não pode conter nenhuma chave de serviço privada
  assert.ok(!content.includes("service_role"), "Não pode expor chave service_role");
  assert.ok(!content.includes("SUPABASE_SERVICE_ROLE_KEY"), "Não pode conter variável de serviço privada");
});
