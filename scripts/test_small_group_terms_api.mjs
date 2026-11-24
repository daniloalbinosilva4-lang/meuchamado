import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire("file:///C:/Projetos/Meu-Chamado-Codex/package.json");
const { createClient } = require("@supabase/supabase-js");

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

const STAGING_URL = process.env.STAGING_SUPABASE_URL || authConfig.stagingUrl || "https://shdtswqrwrqyzrcvwcgu.supabase.co";
const STAGING_SERVICE_KEY = process.env.STAGING_SUPABASE_SERVICE_ROLE_KEY || authConfig.stagingServiceKey || "";

const supabase = createClient(STAGING_URL, STAGING_SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// Import smallGroupTerms logic
const { getSmallGroupTerms, pluralizeSmallGroupTerm } = await import(
  "file:///C:/Projetos/Meu-Chamado-Codex/src/lib/small-group-term.ts"
);

console.log("================================================================================");
printHeader("MEU CHAMADO — ETAPA 7: VERIFICAÇÃO DE TERMOS PERSONALIZADOS DE GRUPOS");
console.log("================================================================================\n");

function printHeader(text) {
  console.log(`   ${text}`);
}

async function testTerms() {
  const { data: churches, error } = await supabase
    .from("churches")
    .select("id, name, short_name, small_group_term")
    .eq("settings->>package", "75.24")
    .order("id");

  if (error) {
    console.error("Erro ao buscar igrejas:", error);
    process.exit(1);
  }

  console.log(`Igrejas encontradas com configurações do Pacote 75.24: ${churches.length}\n`);

  for (const ch of churches) {
    const terms = getSmallGroupTerms(ch.small_group_term);
    console.log(`• [${ch.short_name}] ${ch.name}`);
    console.log(`  - ID:                 ${ch.id}`);
    console.log(`  - Raw DB term:        '${ch.small_group_term}'`);
    console.log(`  - Singular resolvido: '${terms.singular}'`);
    console.log(`  - Plural resolvido:   '${terms.plural}'`);
    
    // Buscar também os 5 lifes dessa igreja
    const { data: lifes, error: lErr } = await supabase
      .from("lifes")
      .select("id, name, neighborhood, meeting_day, meeting_time")
      .eq("church_id", ch.id)
      .order("name");
    
    if (lErr) {
      console.error("  Erro ao buscar lifes:", lErr);
    } else {
      console.log(`  - Total de ${terms.plural} cadastrados: ${lifes.length}`);
      for (const l of lifes) {
        console.log(`    * ${l.name} (${l.neighborhood || 'Sem bairro'} - ${l.meeting_day || 'Dia N/D'} ${l.meeting_time || ''})`);
      }
    }
    console.log("");
  }
}

await testTerms();
