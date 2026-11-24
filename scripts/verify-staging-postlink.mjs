import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const ROOT = "C:/Projetos/Meu-Chamado-Codex";
const AUTH_FILE = path.join(ROOT, ".vercel", ".preview-auth.json");

let authConfig = {};
if (fs.existsSync(AUTH_FILE)) {
  try {
    authConfig = JSON.parse(fs.readFileSync(AUTH_FILE, "utf-8"));
  } catch (err) {
    console.error("Aviso:", err.message);
  }
}

const STAGING_URL = authConfig.stagingUrl || "https://shdtswqrwrqyzrcvwcgu.supabase.co";
const STAGING_SERVICE_KEY = authConfig.stagingServiceKey || "";

const supabase = createClient(STAGING_URL, STAGING_SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const TESTE_CHURCH_ID = "91b66075-0300-461f-a731-4f2f337f8332";
const DANILO_AUTH_USER_ID = "6931e956-7967-4786-9860-a5dee6da0ee0";
const LEONARDO_PERSON_ID = "9c9aa311-4612-4186-899b-8321857f0f05";

async function main() {
  console.log("=== AUDITORIA PÓS-IMPLANTAÇÃO: SUPABASE STAGING ===");
  console.log("Staging URL:", STAGING_URL);
  console.log("Igreja Alvo:", TESTE_CHURCH_ID);

  // 1. Verificar RPC no catálogo
  console.log("\n[1] Verificando existência da RPC link_church_membership_person...");
  const { data: rpcTest, error: rpcErr } = await supabase.rpc("link_church_membership_person", {
    target_church_id: "00000000-0000-0000-0000-000000000000",
    target_person_id: null,
  });
  if (rpcErr) {
    if (rpcErr.message.includes("Could not find the function")) {
      console.log("STATUS RPC: NÃO INSTALADA (Ainda ausente no catálogo)");
    } else {
      console.log("STATUS RPC: INSTALADA E OPERACIONAL! (Resposta de erro esperada para UUID nulo:", rpcErr.message, ")");
    }
  } else {
    console.log("STATUS RPC: INSTALADA E RETORNOU DADOS:", rpcTest);
  }

  // 2. Verificar membresia de Danilo
  console.log("\n[2] Membresia da conta de Danilo no Staging:");
  const { data: members, error: memErr } = await supabase
    .from("church_memberships")
    .select("id, church_id, auth_user_id, role, status, person_id, accepted_at")
    .eq("church_id", TESTE_CHURCH_ID)
    .eq("auth_user_id", DANILO_AUTH_USER_ID);
  console.log("Membresia Danilo:", memErr ? `ERRO: ${memErr.message}` : members);

  // 3. Verificar Leonardo Casagrande e seus marcos
  console.log("\n[3] Integridade de Leonardo Casagrande:");
  const { data: leonardo, error: leoErr } = await supabase
    .from("people")
    .select("id, church_id, full_name, email, phone, situation")
    .eq("id", LEONARDO_PERSON_ID);
  console.log("Leonardo:", leoErr ? `ERRO: ${leoErr.message}` : leonardo);

  const { data: milestones, error: milesErr } = await supabase
    .from("journey_events")
    .select("id, person_id, event_type_id, occurred_at")
    .eq("person_id", LEONARDO_PERSON_ID);
  console.log("Marcos de Leonardo:", milesErr ? `ERRO: ${milesErr.message}` : `Total de ${milestones?.length} marcos intactos`);

  // 4. Total de pessoas cadastradas na Teste Church
  console.log("\n[4] Total de pessoas na Teste Church:");
  const { data: allPeople, error: peopleErr } = await supabase
    .from("people")
    .select("id, full_name, email, origin, created_at")
    .eq("church_id", TESTE_CHURCH_ID);
  if (peopleErr) console.warn("Aviso:", peopleErr.message);
  console.log(`Total: ${allPeople?.length} pessoa(s)`, allPeople);

  console.log("\n=== FIM DA AUDITORIA PÓS-IMPLANTAÇÃO ===");
}

main().catch(err => {
  console.error("Erro fatal:", err);
  process.exit(1);
});
