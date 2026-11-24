import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = "C:\\Projetos\\Meu-Chamado-Codex";
const VERCEL_DIR = path.join(ROOT, ".vercel");

if (!fs.existsSync(VERCEL_DIR)) {
  fs.mkdirSync(VERCEL_DIR, { recursive: true });
}

const HMAC_CONFIG_PATH = path.join(VERCEL_DIR, ".preview-hmac.json");
const HMAC_SQL_PATH = path.join(VERCEL_DIR, ".staging-hmac.sql");

// Verificar se já existe uma chave de homologação para evitar rotação acidental
let kid, secret;
if (fs.existsSync(HMAC_CONFIG_PATH)) {
  try {
    const existing = JSON.parse(fs.readFileSync(HMAC_CONFIG_PATH, "utf-8"));
    if (existing.PHOTO_VALIDATION_KEY_ID && existing.PHOTO_VALIDATION_SECRET) {
      kid = existing.PHOTO_VALIDATION_KEY_ID;
      secret = existing.PHOTO_VALIDATION_SECRET;
    }
  } catch {}
}

if (!kid || !secret) {
  kid = crypto.randomUUID();
  secret = crypto.randomBytes(32).toString("hex");
  const payload = {
    PHOTO_VALIDATION_KEY_ID: kid,
    PHOTO_VALIDATION_SECRET: secret,
    generated_at: new Date().toISOString(),
    environment: "staging-preview-only"
  };
  fs.writeFileSync(HMAC_CONFIG_PATH, JSON.stringify(payload, null, 2), { encoding: "utf-8", mode: 0o600 });
}

// Gerar o comando SQL isolado
const sqlContent = `-- COMANDO PARA INSERÇÃO DA CHAVE HMAC EXCLUSIVA DO STAGING
-- NÃO COMPARTILHAR OU EXECUTAR EM PRODUÇÃO
INSERT INTO private.photo_validation_keys (kid, secret_key, is_active)
VALUES ('${kid}', '${secret}', true)
ON CONFLICT (kid) DO UPDATE SET secret_key = EXCLUDED.secret_key, is_active = true;
`;

fs.writeFileSync(HMAC_SQL_PATH, sqlContent, { encoding: "utf-8", mode: 0o600 });

console.log("SUCESSO: Chave HMAC exclusiva de homologação/staging configurada.");
console.log("Arquivo de variáveis Preview: .vercel/.preview-hmac.json (protegido, gitignored)");
console.log("Arquivo de comando SQL Staging: .vercel/.staging-hmac.sql (protegido, gitignored)");
console.log("AVISO DE SEGURANÇA: Nenhum segredo foi exibido ou registrado em texto claro no terminal.");
