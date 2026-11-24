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

async function run() {
  console.log("=== PRE-FLIGHT READ-ONLY AUDIT: SUPABASE STAGING ===");
  console.log("Staging URL:", STAGING_URL);
  const refMatch = STAGING_URL.match(/https:\/\/([a-z0-9]+)\.supabase\.co/);
  console.log("Project Ref:", refMatch ? refMatch[1] : "unknown");

  // 1. Verificar Teste Church
  const { data: churches, error: chErr } = await supabase
    .from("churches")
    .select("id, name, slug, status")
    .eq("id", "91b66075-0300-461f-a731-4f2f337f8332");
  console.log("\n[1] Teste Church:", chErr ? `ERRO: ${chErr.message}` : churches);

  // 2. Verificar conta de homologação (Danilo) em auth e church_memberships
  const { data: memberships, error: memErr } = await supabase
    .from("church_memberships")
    .select("id, church_id, auth_user_id, role, status, person_id, accepted_at")
    .eq("church_id", "91b66075-0300-461f-a731-4f2f337f8332");
  console.log("\n[2] Membresias na Teste Church:", memErr ? `ERRO: ${memErr.message}` : memberships);

  // 3. Verificar se há duplicidades de person_id ativo para o futuro índice único
  const activeLinked = (memberships || []).filter(m => m.status === 'active' && m.person_id !== null);
  console.log("\n[3] Membresias ativas com person_id preenchido:", activeLinked.length);
  const seenPersons = new Set();
  let hasDuplicate = false;
  for (const m of activeLinked) {
    if (seenPersons.has(m.person_id)) {
      hasDuplicate = true;
      console.error("CONFLITO ENCONTRADO para person_id:", m.person_id);
    }
    seenPersons.add(m.person_id);
  }
  console.log("Conflito potencial para idx_church_memberships_unique_active_person:", hasDuplicate ? "SIM (BLOQUEANTE)" : "NÃO (SEGURO)");

  // 4. Verificar existência prévia da RPC link_church_membership_person
  const { error: rpcErr } = await supabase.rpc("link_church_membership_person", {
    target_church_id: "00000000-0000-4000-8000-000000000000",
    target_person_id: null,
  });
  console.log("\n[4] Checagem RPC link_church_membership_person:", rpcErr ? rpcErr.message : "RPC JÁ INSTALADA");

  // 5. Verificar cadastro e jornada de Leonardo Casagrande
  const { data: leonardoPerson, error: leoErr } = await supabase
    .from("people")
    .select("id, church_id, full_name, email, phone, situation")
    .eq("id", "9c9aa311-4612-4186-899b-8321857f0f05");
  console.log("\n[5] Pessoa Leonardo Casagrande:", leoErr ? `ERRO: ${leoErr.message}` : leonardoPerson);

  const { data: leonardoEvents, error: evErr } = await supabase
    .from("journey_events")
    .select("id, person_id, event_type_id, occurred_at")
    .eq("person_id", "9c9aa311-4612-4186-899b-8321857f0f05");
  console.log("Marcos de Jornada de Leonardo:", evErr ? `ERRO: ${evErr.message}` : `${leonardoEvents?.length} eventos encontrados`);

  // Total de pessoas na Teste Church
  const { data: allPeople, error: allPErr } = await supabase
    .from("people")
    .select("id, full_name, email")
    .eq("church_id", "91b66075-0300-461f-a731-4f2f337f8332");
  if (allPErr) console.warn("Aviso:", allPErr.message);
  console.log("Total de pessoas na Teste Church:", allPeople?.length, allPeople);

  // 6. Verificar tabela results
  const { data: results, error: resErr } = await supabase
    .from("results")
    .select("id, person_id, participant_id")
    .eq("church_id", "91b66075-0300-461f-a731-4f2f337f8332");
  console.log("\n[6] Resultados de Dons na Teste Church:", resErr ? `ERRO: ${resErr.message}` : `${results?.length} resultados existentes`);

  // 7. Verificar user_profiles de Danilo
  const { data: profile, error: profErr } = await supabase
    .from("user_profiles")
    .select("auth_user_id, display_name, status, preferences")
    .eq("auth_user_id", "6931e956-7967-4786-9860-a5dee6da0ee0");
  console.log("\n[7] Perfil de Danilo:", profErr ? `ERRO: ${profErr.message}` : profile);
}

run().catch(console.error);
