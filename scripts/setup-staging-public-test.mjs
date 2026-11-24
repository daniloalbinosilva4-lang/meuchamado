import { spawn } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const PROJECT_NAME = "meuchamado-staging";
const TEST_CHURCH_ID = "91b66075-0300-461f-a731-4f2f337f8332"; // Teste Church (Staging)

console.log("=== CONFIGURANDO PUBLIC_TEST_CHURCH_ID NO PROJETO VERCEL meuchamado-staging ===");
console.log(`Projeto: ${PROJECT_NAME}`);
console.log(`Church ID: ${TEST_CHURCH_ID}`);

function addEnvVar(key, value) {
  return new Promise((resolve, reject) => {
    console.log(`[ENV] Configurando ${key}...`);
    const args = [
      "vercel",
      "env",
      "add",
      key,
      "--environment",
      "production,preview,development",
      "--project",
      PROJECT_NAME,
      "--no-sensitive",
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

    let out = "";
    let err = "";

    proc.stdout.on("data", (d) => (out += d.toString()));
    proc.stderr.on("data", (d) => (err += d.toString()));

    proc.on("close", (code) => {
      if (code === 0) {
        console.log(`✓ ${key} configurado com sucesso!`);
        resolve();
      } else {
        console.error(`✗ Erro ao configurar ${key}:`, err || out);
        reject(new Error(err || out));
      }
    });
  });
}

export async function configureStagingPublicTestChurch() {
  await addEnvVar("PUBLIC_TEST_CHURCH_ID", TEST_CHURCH_ID);
  console.log("✓ Configuração de PUBLIC_TEST_CHURCH_ID finalizada.");
}

// Se chamado diretamente
if (process.argv[1]?.endsWith("setup-staging-public-test.mjs")) {
  configureStagingPublicTestChurch().catch((err) => {
    console.error("Falha:", err.message);
    process.exit(1);
  });
}
