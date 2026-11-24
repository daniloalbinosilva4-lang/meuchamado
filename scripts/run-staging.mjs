import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

// 1. Carrega as variáveis de .env.staging diretamente para process.env
const envFile = path.resolve(process.cwd(), ".env.staging");
if (fs.existsSync(envFile)) {
  const envContent = fs.readFileSync(envFile, "utf-8");
  for (const line of envContent.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const idx = trimmed.indexOf("=");
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    process.env[key] = val;
  }
}

// 2. Inicia o Next.js com as variáveis de ambiente herdadas no processo
const args = process.argv.slice(2);
const nextBin = path.resolve(process.cwd(), "node_modules/next/dist/bin/next");

const child = spawn(process.execPath, [nextBin, ...args], {
  stdio: "inherit",
  env: process.env,
});

child.on("exit", (code) => {
  process.exit(code ?? 0);
});
