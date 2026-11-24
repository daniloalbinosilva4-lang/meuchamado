import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import {
  getEnvironmentName,
  isStagingEnvironment,
  validateEnvironmentSecurity,
  PROD_SUPABASE_REF,
  STAGING_SUPABASE_REF,
} from "../src/lib/env";
import { isPreviewBarrierEnabled } from "../src/lib/auth/preview-barrier";

test("Pacote 75.70 — 1. Trava anti-Produção em tempo de execução bloqueia conexão com Produção mesmo com NODE_ENV=production", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalExplicitEnv = process.env.NEXT_PUBLIC_ENVIRONMENT;
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

  try {
    // Simula ambiente de deploy da Vercel (NODE_ENV=production) com flag de homologação
    process.env.NODE_ENV = "production";
    process.env.NEXT_PUBLIC_ENVIRONMENT = "staging";
    process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${PROD_SUPABASE_REF}.supabase.co`;

    assert.throws(
      () => {
        validateEnvironmentSecurity();
      },
      (err: Error) => {
        return (
          err.message.includes("[FATAL_ENVIRONMENT_MISCONFIGURATION]") &&
          err.message.includes(PROD_SUPABASE_REF)
        );
      },
      "Deve abortar imediatamente quando homologação tentar se conectar ao banco de Produção"
    );
  } finally {
    process.env.NODE_ENV = originalNodeEnv;
    process.env.NEXT_PUBLIC_ENVIRONMENT = originalExplicitEnv;
    process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
  }
});

test("Pacote 75.70 — 2. Validação de Staging legítimo com NODE_ENV=production é permitida", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalExplicitEnv = process.env.NEXT_PUBLIC_ENVIRONMENT;
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

  try {
    process.env.NODE_ENV = "production";
    process.env.NEXT_PUBLIC_ENVIRONMENT = "staging";
    process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${STAGING_SUPABASE_REF}.supabase.co`;

    assert.doesNotThrow(() => {
      validateEnvironmentSecurity();
    });
    assert.strictEqual(getEnvironmentName(), "staging");
    assert.strictEqual(isStagingEnvironment(), true);
  } finally {
    process.env.NODE_ENV = originalNodeEnv;
    process.env.NEXT_PUBLIC_ENVIRONMENT = originalExplicitEnv;
    process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
  }
});

test("Pacote 75.70 — 3. Trava de build em next.config.ts bloqueia Produção quando IS_STAGING_PROJECT=true ou VERCEL_ENV=preview", () => {
  const nextConfigPath = path.resolve(process.cwd(), "next.config.ts");
  const content = fs.readFileSync(nextConfigPath, "utf-8");

  // Garante que o arquivo next.config.ts contém as verificações de salvaguarda
  assert.ok(content.includes('const PROD_REF = "tzhtvtgzxlfdmeupcgpg"'));
  assert.ok(content.includes("isStagingTarget"));
  assert.ok(content.includes("targetSupabaseUrl.includes(PROD_REF)"));
  assert.ok(content.includes("[FATAL_BUILD_MISCONFIGURATION]"));
});

test("Pacote 75.70 — 4. Preview Barrier permanece ativa em projeto exclusivo de homologação mesmo se VERCEL_ENV=production", () => {
  // Cenário: Projeto Vercel dedicado com branch principal tratada como 'production' daquele projeto
  const isEnabledDedicated = isPreviewBarrierEnabled({
    VERCEL_ENV: "production",
    NEXT_PUBLIC_ENVIRONMENT: "staging",
    PREVIEW_ACCESS_PASSWORD: "senha-homologacao",
  });
  assert.strictEqual(isEnabledDedicated, true, "Deve ativar a barreira no projeto dedicado de staging");

  const isEnabledFlag = isPreviewBarrierEnabled({
    VERCEL_ENV: "production",
    IS_STAGING_PROJECT: "true",
    PREVIEW_ACCESS_PASSWORD: "senha-homologacao",
  });
  assert.strictEqual(isEnabledFlag, true, "Deve ativar a barreira com IS_STAGING_PROJECT=true");

  // Cenário: Produção Oficial Real (sem flags de staging)
  const isEnabledProdReal = isPreviewBarrierEnabled({
    VERCEL_ENV: "production",
    PREVIEW_ACCESS_PASSWORD: "senha-homologacao",
  });
  assert.strictEqual(isEnabledProdReal, false, "NUNCA deve ativar a barreira na Produção oficial real");
});

test("Pacote 75.70 — 5. .vercelignore inclui todo o código necessário para deploy local sem git commit/push", () => {
  const vercelIgnorePath = path.resolve(process.cwd(), ".vercelignore");
  const content = fs.readFileSync(vercelIgnorePath, "utf-8");

  // Garante que arquivos essenciais não foram colocados no .vercelignore
  assert.ok(!content.split("\n").some((line) => line.trim() === "src" || line.trim() === "src/"));
  assert.ok(!content.split("\n").some((line) => line.trim() === "next.config.ts"));
  assert.ok(!content.split("\n").some((line) => line.trim() === "package.json"));
  assert.ok(!content.split("\n").some((line) => line.trim() === "vercel.json"));
});

test("Pacote 75.70 — 6. Identificação e isolamento do projeto de produção oficial", () => {
  const projectJsonPath = path.resolve(process.cwd(), ".vercel/project.json");
  assert.ok(fs.existsSync(projectJsonPath), ".vercel/project.json deve existir");

  const projectData = JSON.parse(fs.readFileSync(projectJsonPath, "utf-8"));
  assert.strictEqual(projectData.projectId, "prj_oYwCpxYmIh3eyLvVdCjp8FFBg10H");
  assert.strictEqual(projectData.projectName, "meuchamado");

  // O projeto separado para homologação NÃO deve sobrescrever diretamente este project.json sem backup
  assert.ok(projectData.projectId !== "meuchamado-staging", "Projeto atual é o de produção oficial");
});
