import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

const ROOT = "C:/Projetos/Meu-Chamado-Codex";
const AUTH_FILE = path.join(ROOT, ".vercel", ".preview-auth.json");
const authConfig = JSON.parse(fs.readFileSync(AUTH_FILE, "utf-8"));

const STAGING_URL = authConfig.stagingUrl;
const STAGING_SERVICE_KEY = authConfig.stagingServiceKey;
const STAGING_ANON_KEY = authConfig.stagingAnonKey;

const TESTE_CHURCH_ID = "91b66075-0300-461f-a731-4f2f337f8332";
const DANILO_AUTH_USER_ID = "6931e956-7967-4786-9860-a5dee6da0ee0";
const SERVICE_MILESTONE_ID = "2e73d95f-8848-4ffe-9527-1cdb007dddce"; // Serviço

const adminClient = createClient(STAGING_URL, STAGING_SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const { data: userData } = await adminClient.auth.admin.getUserById(DANILO_AUTH_USER_ID);
const { data: linkData } = await adminClient.auth.admin.generateLink({
  type: "magiclink",
  email: userData.user.email,
});

const userClient = createClient(STAGING_URL, STAGING_ANON_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

await userClient.auth.verifyOtp({
  token_hash: linkData.properties.hashed_token,
  type: "magiclink",
});

// Criar pessoa sintética descartável
const { data: createdPerson } = await adminClient
  .from("people")
  .insert({
    church_id: TESTE_CHURCH_ID,
    full_name: "Membro Sintético Homologação Explícita Serviço",
    email: `synth_service_${Date.now()}@teste.app`,
    situation: "active",
    origin: "manual",
  })
  .select()
  .single();

try {
  const clientRequestId = "550e8400-e29b-41d4-a716-" + String(Date.now()).slice(-12);
  const explicitPayload = {
    target_person_id: createdPerson.id,
    step_title: "Ação de Serviço Vinculada Diretamente",
    client_request_id: clientRequestId,
    step_description: "Vinculado explicitamente ao marco de Serviço via RPC v2",
    step_reason: "Ativação no ministério de louvor",
    step_priority: "high",
    step_due_at: new Date(Date.now() + 86400000 * 5).toISOString(),
    target_responsible_person_id: null,
    target_milestone_id: SERVICE_MILESTONE_ID,
    target_action_key: "ministry_connection",
  };

  console.log("Enviando payload idêntico ao Android v9 / pastoralService.ts:");
  console.log(JSON.stringify(explicitPayload, null, 2));

  const { data: rpcResult, error: rpcError } = await userClient.rpc("create_manual_next_step_v2", explicitPayload);

  if (rpcError) {
    console.error("❌ ERRO NA CHAMADA RPC V2:", rpcError);
    process.exit(1);
  }

  console.log("✅ SUCESSO TOTAL NA CHAMADA RPC V2!");
  console.log("Retorno:", rpcResult);

  const stepId = rpcResult[0]?.next_step_id;
  const { data: stepInDb } = await adminClient.from("next_steps").select("*").eq("id", stepId).single();
  
  console.log("\n--- CONFERÊNCIA DOS CAMPOS NO BANCO ---");
  console.log("ID da ação:", stepInDb.id);
  console.log("Título:", stepInDb.title);
  console.log("Person ID:", stepInDb.person_id);
  console.log("Church ID:", stepInDb.church_id);
  console.log("Milestone ID gravado:", stepInDb.milestone_id);
  console.log("Action Key gravada:", stepInDb.action_key);
  console.log("Status:", stepInDb.status);
  console.log("Due At:", stepInDb.due_at);
  console.log("Prioridade:", stepInDb.priority);

  if (stepInDb.milestone_id === SERVICE_MILESTONE_ID && stepInDb.action_key === "ministry_connection") {
    console.log("🎉 VÍNCULO DO MARCO GRAVADO COM PERFEIÇÃO!");
  } else {
    console.error("❌ DIVERGÊNCIA NO VÍNCULO DO MARCO");
  }

  await adminClient.from("next_steps").delete().eq("id", stepId);
  console.log("✓ Ação sintética removida");
} finally {
  await adminClient.from("people").delete().eq("id", createdPerson.id);
  console.log("✓ Pessoa sintética removida");
}
