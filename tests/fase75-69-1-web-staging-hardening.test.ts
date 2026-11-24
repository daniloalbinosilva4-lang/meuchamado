import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { NextRequest } from "next/server";
import { proxy } from "../src/proxy";
import { PROD_SUPABASE_REF, STAGING_SUPABASE_REF } from "../src/lib/env";

describe("Pacote 75.69.1 — Blindagem Final da Web Staging antes da Publicação", () => {
  it("garante que vercel.json contém cabeçalhos de segurança e NÃO polui a produção com noindex", async () => {
    const raw = await fs.readFile(path.join(process.cwd(), "vercel.json"), "utf-8");
    const json = JSON.parse(raw);

    const globalRule = json.headers.find((h: any) => h.source === "/(.*)");
    assert.ok(globalRule, "Deve conter regra global /(.*)");

    const keys = globalRule.headers.map((h: any) => h.key);
    assert.ok(keys.includes("X-Frame-Options"), "Deve conter X-Frame-Options");
    assert.ok(keys.includes("X-Content-Type-Options"), "Deve conter X-Content-Type-Options");
    assert.ok(keys.includes("Referrer-Policy"), "Deve conter Referrer-Policy");

    // X-Robots-Tag NÃO deve estar estático em vercel.json
    assert.ok(
      !keys.includes("X-Robots-Tag"),
      "X-Robots-Tag NÃO pode estar hardcoded em vercel.json para não desindexar a Produção"
    );
  });

  it("garante injeção dinâmica de X-Robots-Tag: noindex, nofollow em Staging e NUNCA em Produção", async () => {
    // 1. Simulação em ambiente Preview / Staging
    const originalVercelEnv = process.env.VERCEL_ENV;
    const originalSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const originalAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    try {
      process.env.VERCEL_ENV = "preview";
      process.env.NEXT_PUBLIC_ENVIRONMENT = "staging";
      process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${STAGING_SUPABASE_REF}.supabase.co`;
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";

      const reqStaging = new NextRequest("http://localhost:3000/termos");
      const resStaging = await proxy(reqStaging);

      assert.equal(
        resStaging.headers.get("X-Robots-Tag"),
        "noindex, nofollow",
        "Em ambiente Preview/Staging, X-Robots-Tag deve ser noindex, nofollow"
      );

      // 2. Simulação em ambiente de Produção
      process.env.VERCEL_ENV = "production";
      process.env.NEXT_PUBLIC_ENVIRONMENT = "production";
      process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${PROD_SUPABASE_REF}.supabase.co`;

      const reqProd = new NextRequest("http://localhost:3000/termos");
      const resProd = await proxy(reqProd);

      assert.notEqual(
        resProd.headers.get("X-Robots-Tag"),
        "noindex, nofollow",
        "Em ambiente de Produção, X-Robots-Tag NÃO PODE ser noindex, nofollow"
      );
    } finally {
      process.env.VERCEL_ENV = originalVercelEnv;
      process.env.NEXT_PUBLIC_SUPABASE_URL = originalSupabaseUrl;
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnonKey;
    }
  });

  it("verifica scripts dedicados de Staging em package.json", async () => {
    const raw = await fs.readFile(path.join(process.cwd(), "package.json"), "utf-8");
    const pkg = JSON.parse(raw);

    assert.ok(pkg.scripts["dev:staging"], "Deve possuir script dev:staging");
    assert.ok(pkg.scripts["build:staging"], "Deve possuir script build:staging");
    assert.ok(pkg.scripts["start:staging"], "Deve possuir script start:staging");

    assert.match(
      pkg.scripts["dev:staging"],
      /scripts\/run-staging\.mjs dev/,
      "dev:staging deve utilizar o wrapper run-staging.mjs"
    );
    assert.match(
      pkg.scripts["build:staging"],
      /scripts\/run-staging\.mjs build/,
      "build:staging deve utilizar o wrapper run-staging.mjs"
    );
    assert.match(
      pkg.scripts["start:staging"],
      /scripts\/run-staging\.mjs start/,
      "start:staging deve utilizar o wrapper run-staging.mjs"
    );
  });

  it("garante que nenhum segredo administrativo ou chave de serviço vaza para o cliente", async () => {
    // 1. Arquivo .env.staging não contém segredos
    const envStaging = await fs.readFile(path.join(process.cwd(), ".env.staging"), "utf-8");
    assert.doesNotMatch(envStaging, /SUPABASE_SECRET_KEY/);
    assert.doesNotMatch(envStaging, /SUPABASE_SERVICE_ROLE_KEY/);
    assert.doesNotMatch(envStaging, /PHOTO_HMAC_SECRET/);
    assert.doesNotMatch(envStaging, /RESEND_API_KEY/);

    // 2. next.config.ts não injeta segredos no bundle
    const nextConfig = await fs.readFile(path.join(process.cwd(), "next.config.ts"), "utf-8");
    assert.doesNotMatch(nextConfig, /SUPABASE_SECRET_KEY/);
    assert.doesNotMatch(nextConfig, /SUPABASE_SERVICE_ROLE_KEY/);
    assert.doesNotMatch(nextConfig, /RESEND_API_KEY/);
    assert.doesNotMatch(nextConfig, /PHOTO_HMAC_SECRET/);
  });

  it("trava de build aborta imediatamente se build de Staging apontar para Produção", async () => {
    const nextConfigCode = await fs.readFile(path.join(process.cwd(), "next.config.ts"), "utf-8");
    assert.match(
      nextConfigCode,
      /FATAL_BUILD_MISCONFIGURATION/,
      "next.config.ts deve conter a trava explícita FATAL_BUILD_MISCONFIGURATION"
    );
    assert.match(
      nextConfigCode,
      new RegExp(PROD_SUPABASE_REF),
      "next.config.ts deve validar contra a referência de Produção"
    );
  });
});
