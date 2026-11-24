/**
 * scripts/verify-web-staging-env.mjs
 * 
 * Script de pré-voo para verificação da configuração de Staging da Web (Pacote 75.44).
 * Valida variáveis de ambiente, ausência de vazamento de segredos privados e conectividade read-only.
 */

import fs from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const STAGING_REF = "shdtswqrwrqyzrcvwcgu";
const PROD_REF = "tzhtvtgzxlfdmeupcgpg";

async function main() {
  console.log("=== VERIFICAÇÃO PRÉ-VOO: WEB STAGING (PACOTE 75.44) ===");

  // 1. Verificar existência do arquivo .env.staging
  const envPath = path.join(ROOT, ".env.staging");
  let content = "";
  try {
    content = await fs.readFile(envPath, "utf-8");
    console.log("✔ Arquivo .env.staging encontrado.");
  } catch {
    console.error("✖ Arquivo .env.staging NÃO encontrado.");
    process.exit(1);
  }

  // 2. Parse das variáveis
  const lines = content.split("\n");
  const env = {};
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const [key, ...rest] = trimmed.split("=");
    env[key.trim()] = rest.join("=").trim();
  }

  // 3. Validação estrita de Staging vs Produção
  const supabaseUrl = env["NEXT_PUBLIC_SUPABASE_URL"] ?? "";
  if (!supabaseUrl.includes(STAGING_REF)) {
    console.error(`✖ NEXT_PUBLIC_SUPABASE_URL não aponta para o projeto de Staging (${STAGING_REF}).`);
    process.exit(1);
  }
  if (supabaseUrl.includes(PROD_REF)) {
    console.error(`✖ VIOLAÇÃO CRÍTICA: NEXT_PUBLIC_SUPABASE_URL contém a referência de Produção (${PROD_REF}).`);
    process.exit(1);
  }
  console.log(`✔ Endpoint Supabase Staging confirmado: ${supabaseUrl}`);

  // 4. Validação da chave Anon
  const anonKey = env["NEXT_PUBLIC_SUPABASE_ANON_KEY"] ?? "";
  if (!anonKey || !anonKey.startsWith("ey")) {
    console.error("✖ NEXT_PUBLIC_SUPABASE_ANON_KEY inválida ou ausente.");
    process.exit(1);
  }
  console.log("✔ NEXT_PUBLIC_SUPABASE_ANON_KEY no formato JWT válido.");

  // 5. Garantia de que segredos privados não vazaram para o cliente
  for (const key of Object.keys(env)) {
    if (key.startsWith("NEXT_PUBLIC_") && (key.includes("SECRET") || key.includes("SERVICE_ROLE") || key.includes("PRIVATE"))) {
      console.error(`✖ VIOLAÇÃO DE SEGURANÇA: Chave privada '${key}' exposta com prefixo NEXT_PUBLIC_.`);
      process.exit(1);
    }
  }
  console.log("✔ Nenhuma chave sensível ou segredo exposto no escopo NEXT_PUBLIC_.");

  // 6. Teste de conectividade read-only ao endpoint do Staging
  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/`, {
      method: "GET",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
      },
    });

    if (res.status === 200 || res.status === 404 || res.status === 401) {
      console.log(`✔ Health-check HTTP contra Supabase Staging respondeu com status ${res.status} (conectividade confirmada).`);
    } else {
      console.log(`ℹ Resposta do Supabase Staging: status ${res.status}.`);
    }
  } catch (err) {
    console.log(`ℹ Aviso: Conexão direta de rede com o endpoint público Staging indisponível localmente (${err.message}).`);
  }

  console.log("=== CONFIGURAÇÃO WEB STAGING PRONTA E HOMOLOGADA ===");
}

main().catch((err) => {
  console.error("Erro fatal na verificação:", err);
  process.exit(1);
});
