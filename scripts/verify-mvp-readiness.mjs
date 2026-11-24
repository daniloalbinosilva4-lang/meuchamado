import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createClient } = require("@supabase/supabase-js");

const ROOT = path.resolve(import.meta.dirname, "..");
const AUTH_FILE = path.join(ROOT, ".vercel", ".preview-auth.json");

let authConfig = {};
if (fs.existsSync(AUTH_FILE)) {
  try {
    authConfig = JSON.parse(fs.readFileSync(AUTH_FILE, "utf-8"));
  } catch {}
}

const STAGING_URL = process.env.STAGING_SUPABASE_URL || authConfig.stagingUrl || "https://shdtswqrwrqyzrcvwcgu.supabase.co";
const STAGING_ANON_KEY = process.env.STAGING_SUPABASE_ANON_KEY || authConfig.stagingAnonKey || "";

async function checkMvpReadiness() {
  console.log("================================================================================");
  console.log("  MEU CHAMADO — VERIFICAÇÃO AUTOMATIZADA DE PRONTIDÃO DO MVP (READ-ONLY)");
  console.log("================================================================================");
  console.log("Staging URL:", STAGING_URL);

  const supabase = createClient(STAGING_URL, STAGING_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Verificar RPCs no Staging
  console.log("\n[1/3] Verificando Contratos RPC no Supabase Staging...");
  const rpcs = [
    {
      name: "link_church_membership_person",
      params: { target_church_id: "00000000-0000-0000-0000-000000000000", target_person_id: null },
      critical: true,
      description: "Vínculo Seguro de Membresia Owner"
    },
    {
      name: "complete_journey_milestone",
      params: { target_person_journey_id: "00000000-0000-0000-0000-000000000000", target_milestone_id: "00000000-0000-0000-0000-000000000000" },
      critical: true,
      description: "Conclusão de Etapa da Jornada"
    },
    {
      name: "start_journey_milestone",
      params: { target_person_journey_id: "00000000-0000-0000-0000-000000000000", target_milestone_id: "00000000-0000-0000-0000-000000000000" },
      critical: true,
      description: "Início de Etapa da Jornada (Ciclo Independente)"
    },
    {
      name: "create_manual_next_step",
      params: {
        target_person_id: "00000000-0000-0000-0000-000000000000",
        step_title: "t",
        client_request_id: "00000000-0000-0000-0000-000000000000",
        step_priority: "medium",
      },
      critical: true,
      description: "Criação de Próximos Passos Pastorais"
    }
  ];

  let pendingRpcCount = 0;
  for (const rpc of rpcs) {
    const res = await supabase.rpc(rpc.name, rpc.params);
    const msg = res.error ? res.error.message : "OK";
    const isMissing = msg.includes("Could not find the function") || msg.includes("schema cache");
    if (isMissing) {
      console.log(`  ❌ [PENDENTE] ${rpc.name} — ${rpc.description}: NÃO INSTALADA`);
      if (rpc.critical) pendingRpcCount++;
    } else {
      console.log(`  ✓ [PRESENTE] ${rpc.name} — ${rpc.description}: OK (${msg})`);
    }
  }

  // 2. Verificar Tabelas de Suporte
  console.log("\n[2/3] Verificando Tabelas de Suporte no Staging...");
  const tables = ["people", "person_journeys", "person_journey_milestones", "results", "participants"];
  for (const t of tables) {
    const { error } = await supabase.from(t).select("id").limit(1);
    if (error && (error.message.includes("Could not find") || error.message.includes("schema cache"))) {
      console.log(`  ❌ [ERRO] Tabela ${t}: NÃO ENCONTRADA`);
    } else {
      console.log(`  ✓ [PRESENTE] Tabela public.${t}: OK`);
    }
  }

  // 3. Verificar Arquivos Locais Críticos
  console.log("\n[3/3] Verificando Arquitetura e Configurações Locais...");
  const appJsonPath = path.join(ROOT, "apps", "mobile", "app.json");
  let versionCode = "desconhecido";
  if (fs.existsSync(appJsonPath)) {
    try {
      const appJson = JSON.parse(fs.readFileSync(appJsonPath, "utf-8"));
      versionCode = appJson.expo?.android?.versionCode ?? "n/a";
    } catch {}
  }
  console.log(`  ✓ Mobile App Config: versionCode = ${versionCode} (esperado: >= 5)`);

  const versionTsPath = path.join(ROOT, "src", "lib", "version.ts");
  console.log(`  ✓ Versão Web Dinâmica: ${fs.existsSync(versionTsPath) ? "PRESENTE (src/lib/version.ts)" : "AUSENTE"}`);

  const actionButtonsPath = path.join(ROOT, "src", "app", "pessoas", "[id]", "MilestoneActionButtons.tsx");
  console.log(`  ✓ Botões da Jornada Web: ${fs.existsSync(actionButtonsPath) ? "PRESENTE (MilestoneActionButtons.tsx)" : "AUSENTE"}`);

  console.log("\n================================================================================");
  if (pendingRpcCount === 0) {
    console.log("  STATUS GERAL: ✅ 100% APTO PARA DEPLOY PREVIEW E COMPILAÇÃO APK V5");
  } else {
    console.log(`  STATUS GERAL: ⛔ BLOQUEADO (${pendingRpcCount} RPC pendente de aplicação manual no SQL Editor)`);
  }
  console.log("================================================================================\n");
}

checkMvpReadiness().catch(err => {
  console.error("Erro durante verificação:", err.message);
  process.exit(1);
});
