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
    console.error("Aviso:", err.message);
  }
}

const STAGING_URL = process.env.STAGING_SUPABASE_URL || authConfig.stagingUrl || "https://shdtswqrwrqyzrcvwcgu.supabase.co";
const STAGING_SERVICE_KEY = process.env.STAGING_SUPABASE_SERVICE_ROLE_KEY || authConfig.stagingServiceKey || "";

const supabase = createClient(STAGING_URL, STAGING_SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function checkColumns(tableName) {
  // Let's do a select limit 0 or query information_schema if possible via rpc or just select empty
  const { data, error } = await supabase.from(tableName).select("*").limit(1);
  if (error) {
    console.log(`Tabela ${tableName}: ERRO - ${error.message}`);
  } else {
    console.log(`Tabela ${tableName}: OK (Amostra / chaves disponíveis:`, data.length > 0 ? Object.keys(data[0]) : "Tabela vazia, schema acessível");
  }
}

async function main() {
  await checkColumns("journey_models");
  await checkColumns("journey_milestones");
  await checkColumns("person_journeys");
  await checkColumns("person_journey_milestones");
  await checkColumns("journey_events");
  await checkColumns("journey_event_types");
  await checkColumns("next_steps");
  await checkColumns("people");
}

main().catch(console.error);
