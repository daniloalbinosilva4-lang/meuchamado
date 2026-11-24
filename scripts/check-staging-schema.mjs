import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire("file:///C:/Projetos/Meu-Chamado-Codex/package.json");
const { createClient } = require("@supabase/supabase-js");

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

const STAGING_URL = process.env.STAGING_SUPABASE_URL || authConfig.stagingUrl || "https://shdtswqrwrqyzrcvwcgu.supabase.co";
const STAGING_SERVICE_KEY = process.env.STAGING_SUPABASE_SERVICE_ROLE_KEY || authConfig.stagingServiceKey || "";

if (!STAGING_SERVICE_KEY) {
  console.error("ERRO: STAGING_SUPABASE_SERVICE_ROLE_KEY ausente!");
  process.exit(1);
}

const supabase = createClient(STAGING_URL, STAGING_SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  console.log("=== INSPEÇÃO DO SUPABASE STAGING ===");
  console.log("URL:", STAGING_URL);

  // 1. Verificar tabela journey_models
  const { data: models, error: modelsErr } = await supabase
    .from("journey_models")
    .select("id, church_id, name, is_default, version");
  console.log("journey_models:", modelsErr ? `ERRO: ${modelsErr.message}` : models);

  // 2. Verificar journey_milestones
  const { data: milestones, error: milesErr } = await supabase
    .from("journey_milestones")
    .select("id, journey_model_id, display_name, internal_key, position, is_active")
    .order("position");
  console.log("journey_milestones:", milesErr ? `ERRO: ${milesErr.message}` : milestones);

  // 3. Verificar se a função complete_journey_milestone existe
  console.log("\nVerificando RPC complete_journey_milestone...");
  const { error: rpcErr } = await supabase.rpc("complete_journey_milestone", {
    target_person_journey_id: "00000000-0000-0000-0000-000000000000",
    target_milestone_id: "00000000-0000-0000-0000-000000000000",
  });
  console.log("RPC complete_journey_milestone retorno:", rpcErr ? rpcErr.message : "Sem erro");

  // 4. Verificar igrejas cadastradas em Staging
  const { data: churches, error: chErr } = await supabase
    .from("churches")
    .select("id, name, slug, status")
    .limit(5);
  console.log("\nIgrejas no Staging:", chErr ? `ERRO: ${chErr.message}` : churches);
}

main().catch(err => {
  console.error("Falha geral:", err);
  process.exit(1);
});
