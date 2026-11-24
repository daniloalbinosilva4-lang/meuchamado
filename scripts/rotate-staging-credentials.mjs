import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const PROJECT_NAME = "meuchamado-staging";
const OUT_FILE = "C:\\Projetos\\.preview-access-staging.key";

// 1. Gerar novas credenciais de alta entropia
const newPassword = `mc_preview_${crypto.randomBytes(16).toString("hex")}`;
const newSecret = crypto.randomBytes(32).toString("hex");

function updateVercelEnv(key, value) {
  return new Promise((resolve, reject) => {
    console.log(`[ENV] Atualizando ${key} de forma segura no projeto ${PROJECT_NAME}...`);
    const args = [
      "vercel",
      "env",
      "add",
      key,
      "--environment",
      "production,preview,development",
      "--project",
      PROJECT_NAME,
      "--sensitive",
      "--force",
      "--yes",
    ];

    const proc = spawn("npx.cmd", args, {
      cwd: path.resolve(import.meta.dirname, ".."),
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
          reject(new Error(`Falha ao atualizar ${key}: ${stderr || stdout}`));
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
          reject(new Error(`Timeout ao atualizar ${key}`));
        }
      }
    }, 15000);
  });
}

async function main() {
  console.log("=== INICIANDO ROTAÇÃO CONTROLADA DE CREDENCIAIS DE STAGING ===");

  await updateVercelEnv("PREVIEW_ACCESS_PASSWORD", newPassword);
  console.log("✓ PREVIEW_ACCESS_PASSWORD atualizada no projeto Staging.");

  await updateVercelEnv("PREVIEW_BARRIER_SECRET", newSecret);
  console.log("✓ PREVIEW_BARRIER_SECRET atualizada no projeto Staging (cookies antigos invalidados).");

  // Gravar no arquivo seguro fora do repositório para acesso exclusivo do proprietário
  fs.writeFileSync(OUT_FILE, `PREVIEW_ACCESS_PASSWORD=${newPassword}\nPREVIEW_BARRIER_SECRET=${newSecret}\n`, {
    encoding: "utf-8",
    mode: 0o600,
  });
  console.log(`✓ Arquivo de credencial segura salvo em ${OUT_FILE} (fora do repositório).`);

  console.log("=== ROTAÇÃO CONCLUÍDA COM SUCESSO ===");
}

main().catch((err) => {
  console.error("Erro na rotação:", err.message);
  process.exit(1);
});
