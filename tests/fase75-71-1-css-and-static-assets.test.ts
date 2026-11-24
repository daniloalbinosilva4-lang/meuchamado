import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { isPreviewBarrierEnabled } from "../src/lib/auth/preview-barrier";

const ROOT = path.resolve(import.meta.dirname, "..");

test("Pacote 75.71.1 — 1. postcss.config.mjs existe e configura @tailwindcss/postcss para Next.js Turbopack", () => {
  const postcssPath = path.join(ROOT, "postcss.config.mjs");
  assert.ok(fs.existsSync(postcssPath), "postcss.config.mjs deve existir na raiz");

  const content = fs.readFileSync(postcssPath, "utf-8");
  assert.ok(content.includes("@tailwindcss/postcss"), "Deve conter o plugin @tailwindcss/postcss");
});

test("Pacote 75.71.1 — 2. globals.css importa tailwindcss", () => {
  const globalsCssPath = path.join(ROOT, "src", "app", "globals.css");
  assert.ok(fs.existsSync(globalsCssPath), "globals.css deve existir");

  const content = fs.readFileSync(globalsCssPath, "utf-8");
  assert.ok(content.includes('@import "tailwindcss";'), "Deve importar tailwindcss");
});

test("Pacote 75.71.1 — 3. Componente Logo possui dimensões nativas e style defensivo contra estouro de SVG", () => {
  const logoPath = path.join(ROOT, "src", "components", "brand", "Logo.tsx");
  const content = fs.readFileSync(logoPath, "utf-8");

  assert.ok(content.includes('width="44"'), "SVG deve ter width explícito");
  assert.ok(content.includes('height="44"'), "SVG deve ter height explícito");
  assert.ok(content.includes('maxWidth: "44px"'), "SVG deve ter maxWidth no style de fallback");
});

test("Pacote 75.71.1 — 4. Barreira de Preview em src/proxy.ts isenta recursos estáticos essenciais", () => {
  const proxyPath = path.join(ROOT, "src", "proxy.ts");
  const content = fs.readFileSync(proxyPath, "utf-8");

  assert.ok(content.includes('pathname.startsWith("/_next/")'), "Deve liberar _next/");
  assert.ok(content.includes('pathname.endsWith(".css")'), "Deve liberar arquivos .css");
  assert.ok(content.includes('pathname.endsWith(".woff2")'), "Deve liberar fontes .woff2");
  assert.ok(content.includes('pathname.endsWith(".svg")'), "Deve liberar arquivos .svg");
  assert.ok(content.includes('pathname.endsWith(".png")'), "Deve liberar arquivos .png");
});

test("Pacote 75.71.1 — 5. Lista de deploy isolado contém postcss.config.mjs", () => {
  const deployScriptPath = path.join(ROOT, "scripts", "execute-isolated-deploy.mjs");
  const content = fs.readFileSync(deployScriptPath, "utf-8");

  assert.ok(content.includes('"postcss.config.mjs"'), "Script de deploy isolado deve copiar postcss.config.mjs");
});
