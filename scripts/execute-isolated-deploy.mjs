import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const SOURCE_ROOT = path.resolve(import.meta.dirname, "..");
const WORKDIR = "C:\\Projetos\\meu-chamado-staging-workdir";
const ORIGINAL_PROJECT_JSON = path.join(SOURCE_ROOT, ".vercel", "project.json");

console.log("=== INICIANDO CRIAÇÃO DE CÓPIA DE TRABALHO ISOLADA ===");
console.log(`Origem: ${SOURCE_ROOT}`);
console.log(`Destino Isolado: ${WORKDIR}`);

// 1. Garantir que o project.json original de Produção existe e é preservado
if (!fs.existsSync(ORIGINAL_PROJECT_JSON)) {
  console.error("Arquivo original .vercel/project.json não encontrado!");
  process.exit(1);
}
const originalProjectContent = fs.readFileSync(ORIGINAL_PROJECT_JSON, "utf-8");
console.log("Original .vercel/project.json:", originalProjectContent.trim());

// 2. Preparar WORKDIR limpo
if (fs.existsSync(WORKDIR)) {
  fs.rmSync(WORKDIR, { recursive: true, force: true });
}
fs.mkdirSync(WORKDIR, { recursive: true });

// 3. Copiar diretórios e arquivos essenciais (INCLUINDO POSTCSS.CONFIG.MJS PARA TAILWIND)
function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const child of fs.readdirSync(src)) {
      copyRecursive(path.join(src, child), path.join(dest, child));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

const itemsToCopy = [
  "src",
  "public",
  "package.json",
  "package-lock.json",
  "next.config.ts",
  "tsconfig.json",
  "postcss.config.mjs", // CRÍTICO: Necessário para compilar o Tailwind CSS no build da Vercel
  "vercel.json",
  ".vercelignore",
  "eslint.config.mjs",
];

for (const item of itemsToCopy) {
  const srcPath = path.join(SOURCE_ROOT, item);
  const destPath = path.join(WORKDIR, item);
  if (fs.existsSync(srcPath)) {
    console.log(`Copiando ${item}...`);
    copyRecursive(srcPath, destPath);
  } else {
    console.error(`ERRO: Item obrigatório não encontrado: ${item}`);
    process.exit(1);
  }
}

console.log("✓ Cópia de trabalho criada com sucesso.");

// 4. Vincular WORKDIR ao projeto meuchamado-staging
console.log("\n=== VINCULANDO WORKDIR AO PROJETO meuchamado-staging ===");
execSync("npx.cmd vercel link --project meuchamado-staging --yes", {
  cwd: WORKDIR,
  stdio: "inherit",
  shell: true,
});

// 5. Limpar qualquer resquício de .env local gerado pela CLI na cópia de trabalho
for (const file of fs.readdirSync(WORKDIR)) {
  if (file.startsWith(".env")) {
    fs.rmSync(path.join(WORKDIR, file), { force: true });
    console.log(`Removido ${file} do workdir (variáveis serão injetadas pelo runtime da Vercel).`);
  }
}

// 6. Verificar que o project.json da Origem NÃO foi modificado
const currentOriginalContent = fs.readFileSync(ORIGINAL_PROJECT_JSON, "utf-8");
if (currentOriginalContent !== originalProjectContent) {
  console.error("ERRO CRÍTICO: .vercel/project.json original foi alterado!");
  process.exit(1);
}
console.log("✓ Confirmado: .vercel/project.json original de Produção está 100% INTACTO.");

// 7. Verificar que o project.json do WORKDIR aponta para meuchamado-staging
const workdirProjectJson = path.join(WORKDIR, ".vercel", "project.json");
const workdirProjectContent = JSON.parse(fs.readFileSync(workdirProjectJson, "utf-8"));
console.log(`✓ Confirmado: WORKDIR vinculado ao projeto '${workdirProjectContent.projectName}' (${workdirProjectContent.projectId}).`);

console.log("\n=== DISPARANDO DEPLOY NA VERCEL (PROJETO meuchamado-staging) ===");
execSync("npx.cmd vercel deploy --prod --yes", {
  cwd: WORKDIR,
  stdio: "inherit",
  shell: true,
});

console.log("\n=== DEPLOY CONTROLADO CONCLUÍDO ===");
