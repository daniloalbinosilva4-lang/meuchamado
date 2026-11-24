import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const AUTH_FILE = path.join(ROOT, ".vercel", ".preview-auth.json");

function runVercelEnvAdd(key, value) {
  return new Promise((resolve, reject) => {
    console.log(`Configurando segredo ${key} no escopo Preview da Vercel (via stdin)...`);
    const proc = spawn(
      "npx.cmd",
      ["vercel", "env", "add", key, "preview", "--sensitive", "--force", "--yes"],
      {
        cwd: ROOT,
        stdio: ["pipe", "pipe", "pipe"],
        shell: true,
      }
    );

    // Envia o segredo exclusivamente via stdin sem expor em argumentos de linha de comando (argv)
    proc.stdin.write(value + "\n");
    proc.stdin.end();

    let stdout = "";
    let stderr = "";
    let resolved = false;

    proc.stdout.on("data", (data) => {
      const text = data.toString();
      stdout += text;
      if (text.includes("Added") || text.includes("Overwritten") || text.includes("Success")) {
        if (!resolved) {
          resolved = true;
          setTimeout(() => {
            try {
              proc.kill();
            } catch {}
            resolve(stdout);
          }, 500);
        }
      }
    });

    proc.stderr.on("data", (data) => {
      stderr += data.toString();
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

    // Timeout de 12s
    setTimeout(() => {
      if (!resolved) {
        resolved = true;
        try {
          proc.kill();
        } catch {}
        if (stdout.includes("Added") || stdout.includes("Overwritten")) {
          resolve(stdout);
        } else {
          reject(new Error(`Timeout ao adicionar ${key}`));
        }
      }
    }, 12000);
  });
}

async function main() {
  let existingData = {};

  if (fs.existsSync(AUTH_FILE)) {
    try {
      existingData = JSON.parse(fs.readFileSync(AUTH_FILE, "utf-8"));
    } catch {}
  }

  let password = existingData.password;
  let secret = existingData.secret;

  if (!password) {
    // Senha segura com 24 bytes em hex (48 caracteres)
    password = `mc_preview_${crypto.randomBytes(18).toString("hex")}`;
  }
  if (!secret) {
    secret = crypto.randomBytes(32).toString("hex");
  }

  fs.writeFileSync(
    AUTH_FILE,
    JSON.stringify({ ...existingData, password, secret }, null, 2),
    "utf-8"
  );

  await runVercelEnvAdd("PREVIEW_ACCESS_PASSWORD", password);
  await runVercelEnvAdd("PREVIEW_BARRIER_SECRET", secret);

  console.log("✓ Credenciais de Preview configuradas na Vercel com sucesso (escopo: Preview, tipo: Secret, via stdin).");
}

main().catch((err) => {
  console.error("Erro ao configurar credenciais:", err.message);
  process.exit(1);
});
