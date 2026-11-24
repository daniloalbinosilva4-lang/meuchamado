import fs from "node:fs";
import path from "node:path";

const STAGING_REF = "shdtswqrwrqyzrcvwcgu";
const PROD_REF = "tzhtvtgzxlfdmeupcgpg";

const staticDir = path.resolve(".next", "static");
console.log("=== INSPEÇÃO DE BUNDLE CLIENT-SIDE (.next/static) ===");

if (!fs.existsSync(staticDir)) {
  console.error("Pasta .next/static não encontrada. Execute o build primeiro.");
  process.exit(1);
}

function getAllFiles(dirPath, arrayOfFiles = []) {
  const files = fs.readdirSync(dirPath);
  for (const file of files) {
    const fullPath = path.join(dirPath, file);
    if (fs.statSync(fullPath).isDirectory()) {
      getAllFiles(fullPath, arrayOfFiles);
    } else if (file.endsWith(".js")) {
      arrayOfFiles.push(fullPath);
    }
  }
  return arrayOfFiles;
}

const jsFiles = getAllFiles(staticDir);
console.log(`Analisando ${jsFiles.length} arquivos JavaScript gerados para o cliente...`);

let foundStagingUrl = false;
let foundProdUrl = false;
let foundSecrets = [];

const forbiddenSecrets = [
  "sb_secret_",
  "service_role",
  "re_test_",
  "re_live_",
  "PHOTO_HMAC_SECRET",
  "PREVIEW_BARRIER_PASSWORD",
];

const prodUrl = "https://tzhtvtgzxlfdmeupcgpg.supabase.co";
const stagingUrl = "https://shdtswqrwrqyzrcvwcgu.supabase.co";

for (const file of jsFiles) {
  const content = fs.readFileSync(file, "utf-8");
  if (content.includes(stagingUrl)) {
    foundStagingUrl = true;
  }
  if (content.includes(prodUrl)) {
    foundProdUrl = true;
    console.error(`[ALERTA CRÍTICO] URL ativa de Produção encontrada em: ${file}`);
  }
  for (const secret of forbiddenSecrets) {
    if (content.includes(secret)) {
      foundSecrets.push({ file, secret });
      console.error(`[ALERTA CRÍTICO] Segredo '${secret}' encontrado em: ${file}`);
    }
  }
}

console.log("-------------------------------------------------------");
console.log(`URL Staging (${stagingUrl}) incorporada no client:`, foundStagingUrl ? "SIM (Correto)" : "NÃO");
console.log(`URL Produção (${prodUrl}) incorporada no client:`, foundProdUrl ? "SIM (ERRO CRÍTICO)" : "NÃO (Perfeito - 100% blindado)");
console.log(`Segredos administrativos vazados no bundle:`, foundSecrets.length === 0 ? "ZERO (100% Seguro)" : `${foundSecrets.length} vazamentos!`);
console.log("-------------------------------------------------------");

if (foundProdUrl || foundSecrets.length > 0) {
  process.exit(1);
}
