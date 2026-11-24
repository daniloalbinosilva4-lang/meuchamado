import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const AUTH_FILE = path.join(ROOT, ".vercel", ".preview-auth.json");
const HMAC_FILE = path.join(ROOT, ".vercel", ".preview-hmac.json");
const PROJECT_NAME = "meuchamado-staging";

if (!fs.existsSync(AUTH_FILE) || !fs.existsSync(HMAC_FILE)) {
  console.error("Arquivos de credenciais de Staging não encontrados!");
  process.exit(1);
}

const authData = JSON.parse(fs.readFileSync(AUTH_FILE, "utf-8"));
const hmacData = JSON.parse(fs.readFileSync(HMAC_FILE, "utf-8"));

const envVars = [
  { key: "NEXT_PUBLIC_ENVIRONMENT", value: "staging", sensitive: false },
  { key: "IS_STAGING_PROJECT", value: "true", sensitive: false },
  { key: "NEXT_PUBLIC_SUPABASE_URL", value: authData.stagingUrl, sensitive: false },
  { key: "NEXT_PUBLIC_SUPABASE_ANON_KEY", value: authData.stagingAnonKey, sensitive: false },
  { key: "SUPABASE_SERVICE_ROLE_KEY", value: authData.stagingServiceKey, sensitive: true },
  { key: "PREVIEW_ACCESS_PASSWORD", value: authData.password, sensitive: true },
  { key: "PREVIEW_BARRIER_SECRET", value: authData.secret, sensitive: true },
  { key: "PHOTO_VALIDATION_KEY_ID", value: hmacData.PHOTO_VALIDATION_KEY_ID, sensitive: false },
  { key: "PHOTO_VALIDATION_SECRET", value: hmacData.PHOTO_VALIDATION_SECRET, sensitive: true },
  { key: "NEXT_PUBLIC_APP_URL", value: `https://${PROJECT_NAME}.vercel.app`, sensitive: false },
  { key: "PUBLIC_TEST_CHURCH_ID", value: "91b66075-0300-461f-a731-4f2f337f8332", sensitive: false },
];

function addEnvVar(key, value, sensitive) {
  return new Promise((resolve, reject) => {
    console.log(`[ENV] Configurando ${key} no projeto ${PROJECT_NAME}...`);
    const args = [
      "vercel",
      "env",
      "add",
      key,
      "--environment",
      "production,preview,development",
      "--project",
      PROJECT_NAME,
      sensitive ? "--sensitive" : "--no-sensitive",
      "--force",
      "--yes",
    ];

    const proc = spawn("npx.cmd", args, {
      cwd: ROOT,
      stdio: ["pipe", "pipe", "pipe"],
      shell: true,
    });

    proc.stdin.write(value + "\n");
    proc.stdin.end();

    let stdout = "";
    let stderr = "";
    let resolved = false;

    proc.stdout.on("data", (d) => {
      stdout += d.toString();
      if (stdout.includes("Added") || stdout.includes("Overwritten") || stdout.includes("Success")) {
        if (!resolved) {
          resolved = true;
          setTimeout(() => {
            try { proc.kill(); } catch {}
            resolve(stdout);
          }, 300);
        }
      }
    });

    proc.stderr.on("data", (d) => {
      stderr += d.toString();
    });

    proc.on("close", (code) => {
      if (!resolved) {
        resolved = true;
        if (code === 0 || stdout.includes("Added") || stdout.includes("Overwritten")) {
          resolve(stdout);
        } else {
          reject(new Error(`Falha ao adicionar ${key}: ${stderr || stdout}`));
        }
      }
    });

    setTimeout(() => {
      if (!resolved) {
        resolved = true;
        try { proc.kill(); } catch {}
        if (stdout.includes("Added") || stdout.includes("Overwritten")) {
          resolve(stdout);
        } else {
          reject(new Error(`Timeout ao adicionar ${key}`));
        }
      }
    }, 15000);
  });
}

async function configureAllEnvVars() {
  console.log(`=== CONFIGURANDO VARIÁVEIS NO PROJETO VERCEL ${PROJECT_NAME} ===`);
  for (const item of envVars) {
    try {
      await addEnvVar(item.key, item.value, item.sensitive);
      console.log(`✓ ${item.key} configurada com sucesso.`);
    } catch (err) {
      console.error(`Erro ao configurar ${item.key}:`, err.message);
      process.exit(1);
    }
  }
  console.log(`=== TODAS AS VARIÁVEIS CONFIGURADAS COM SUCESSO! ===`);
}

configureAllEnvVars();
