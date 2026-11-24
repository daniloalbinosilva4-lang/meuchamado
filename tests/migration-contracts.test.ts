import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(__dirname, "..");
const MIGRATIONS_DIR = path.join(REPO_ROOT, "supabase", "migrations");
const PROPOSED_DIR = path.join(REPO_ROOT, "supabase", "proposed_migrations");
const ROLLBACK_DIR = path.join(REPO_ROOT, "supabase", "rollback");

test("Auditoria de Migrações: 1. Todas as 20 migrações históricas existem e possuem conteúdo válido", () => {
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql"));
  assert.strictEqual(files.length, 20, "Devem existir exatamente 20 migrações históricas");

  for (const file of files) {
    const content = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf-8");
    assert.ok(content.length > 50, `Arquivo de migração ${file} não deve estar vazio`);
  }
});

test("Auditoria de Migrações: 2. As 5 migrações propostas existem e possuem pares 1:1 de rollback", () => {
  const proposedFiles = fs.readdirSync(PROPOSED_DIR).filter((f) => f.endsWith(".sql") && f.startsWith("20261019"));
  assert.strictEqual(proposedFiles.length, 5, "Devem existir exatamente 5 migrações propostas da Fase 19");

  for (const file of proposedFiles) {
    const baseName = file.replace(".sql", "");
    const rollbackFile = path.join(ROLLBACK_DIR, `${baseName}_rollback.sql`);
    assert.ok(
      fs.existsSync(rollbackFile),
      `Cada migração proposta deve possuir rollback correspondente: ${baseName}_rollback.sql`
    );

    const rollbackContent = fs.readFileSync(rollbackFile, "utf-8");
    assert.ok(
      rollbackContent.includes("BEGIN;") && rollbackContent.includes("COMMIT;"),
      `Rollback ${baseName} deve ser transacional`
    );
    assert.ok(
      rollbackContent.includes("DROP TABLE IF EXISTS"),
      `Rollback ${baseName} deve usar DROP TABLE IF EXISTS`
    );
  }
});

test("Auditoria de Migrações: 3. Migrações propostas ativam RLS obrigatoriamente em todas as tabelas", () => {
  const proposedFiles = fs.readdirSync(PROPOSED_DIR).filter((f) => f.endsWith(".sql") && f.startsWith("20261019"));

  const expectedTables = [
    "public.lifes",
    "public.life_members",
    "public.ministry_scales",
    "public.scale_assignments",
    "public.events",
    "public.event_registrations",
    "public.courses",
    "public.course_modules",
    "public.course_enrollments",
    "public.notification_logs",
  ];

  const allProposedContent = proposedFiles
    .map((f) => fs.readFileSync(path.join(PROPOSED_DIR, f), "utf-8"))
    .join("\n");

  for (const table of expectedTables) {
    const rlsPattern = new RegExp(`ALTER TABLE ${table.replace(".", "\\.")} ENABLE ROW LEVEL SECURITY`, "i");
    assert.ok(
      rlsPattern.test(allProposedContent),
      `Tabela ${table} deve ter RLS explicitamente habilitado`
    );
  }
});

test("Auditoria de Migrações: 4. Políticas de isolamento multi-tenant garantem segregação por church_id", () => {
  const proposedFiles = fs.readdirSync(PROPOSED_DIR).filter((f) => f.endsWith(".sql") && f.startsWith("20261019"));

  for (const file of proposedFiles) {
    const content = fs.readFileSync(path.join(PROPOSED_DIR, file), "utf-8");
    assert.ok(
      content.includes("CREATE POLICY"),
      `Migração ${file} deve definir políticas de segurança`
    );
    assert.ok(
      content.includes("church_memberships") || content.includes("IN (SELECT id FROM"),
      `Migração ${file} deve isolar dados por membership da igreja ou hierarquia de tabela pai`
    );
    assert.ok(
      content.includes("auth.uid()"),
      `Migração ${file} deve validar o usuário autenticado via auth.uid()`
    );
  }
});

test("Auditoria de Migrações: 5. Migrações propostas são transacionais e usam declarações idempotentes", () => {
  const proposedFiles = fs.readdirSync(PROPOSED_DIR).filter((f) => f.endsWith(".sql") && f.startsWith("20261019"));

  for (const file of proposedFiles) {
    const content = fs.readFileSync(path.join(PROPOSED_DIR, file), "utf-8");
    assert.ok(content.includes("BEGIN;"), `Migração ${file} deve iniciar com BEGIN;`);
    assert.ok(content.includes("COMMIT;"), `Migração ${file} deve finalizar com COMMIT;`);
    assert.ok(content.includes("CREATE TABLE IF NOT EXISTS"), `Migração ${file} deve usar IF NOT EXISTS para tabelas`);
    assert.ok(content.includes("CREATE INDEX IF NOT EXISTS"), `Migração ${file} deve usar IF NOT EXISTS para índices`);
  }
});
