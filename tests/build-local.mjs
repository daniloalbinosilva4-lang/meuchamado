import { spawnSync } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const LOCAL_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzkyMDk3NDcxLCJleHAiOjIxMDc0NTc0NzF9.Mk1yRDI45Ln_8LMpe41xWrJ34bxMDxuvERUIMC5m8Xc";
const LOCAL_SERVICE_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIiwiaXNzIjoic3VwYWJhc2UiLCJpYXQiOjE3OTIwOTc0NzEsImV4cCI6MjEwNzQ1NzQ3MX0.E5_OuCxlHqvHYEVrfix3SrpNemOfjtCYy_akHmuQV7Q";

const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: LOCAL_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: LOCAL_SERVICE_KEY,
  SUPABASE_SECRET_KEY: LOCAL_SERVICE_KEY,
  RESEND_API_BASE_URL: "http://127.0.0.1:9998/emails",
  RESEND_API_KEY: "re_test_local_key",
  RESEND_FROM_EMAIL: "teste@meuchamado.local",
  NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:3456",
};

console.log("=== Compilando Next.js com variaveis de ambiente locais (sem alterar .env.local) ===");
const res = spawnSync(
  process.execPath,
  [path.join(ROOT, "node_modules", "next", "dist", "bin", "next"), "build"],
  {
    cwd: ROOT,
    env,
    stdio: "inherit",
  }
);
process.exit(res.status ?? 0);
