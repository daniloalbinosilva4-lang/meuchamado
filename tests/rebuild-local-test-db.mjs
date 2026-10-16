import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

function run(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, { stdio: "pipe", encoding: "utf8", cwd: ROOT, ...options });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    const errorMsg = `Command failed: ${cmd} ${args.join(" ")}\nExit code: ${res.status}\nStdout: ${res.stdout}\nStderr: ${res.stderr}`;
    throw new Error(errorMsg);
  }
  return res.stdout ? res.stdout.trim() : "";
}

export async function rebuildLocalTestDb() {
  console.log("=== [1/8] Verificando e encerrando containers de teste descartaveis ===");
  const containers = ["mc-test-postgrest", "mc-test-gotrue", "mc-test-postgres"];
  for (const name of containers) {
    try {
      spawnSync("docker", ["rm", "-f", name], { stdio: "ignore" });
    } catch {}
  }

  // Garantir rede mc-test-net
  try {
    run("docker", ["network", "create", "mc-test-net"]);
  } catch {}

  console.log("=== [2/8] Iniciando mc-test-postgres isolado em mc-test-net ===");
  run("docker", [
    "run",
    "-d",
    "--name",
    "mc-test-postgres",
    "--network",
    "mc-test-net",
    "-p",
    "54399:5432",
    "-e",
    "POSTGRES_PASSWORD=root",
    "public.ecr.aws/supabase/postgres:17.11.0.004",
  ]);

  // Aguardar PostgreSQL estar pronto e estavel (3 conexoes consecutivas bem-sucedidas)
  console.log("Aguardando PostgreSQL aceitar conexoes de forma estavel...");
  let consecutiveSuccesses = 0;
  for (let i = 0; i < 45; i++) {
    const res = spawnSync("docker", [
      "exec",
      "mc-test-postgres",
      "psql",
      "-U",
      "supabase_admin",
      "-d",
      "postgres",
      "-c",
      "SELECT 1;",
    ], { encoding: "utf8" });
    if (res.status === 0 && (res.stdout || "").includes("1")) {
      consecutiveSuccesses++;
      if (consecutiveSuccesses >= 3) {
        break;
      }
    } else {
      consecutiveSuccesses = 0;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (consecutiveSuccesses < 3) throw new Error("mc-test-postgres nao estabilizou conexoes dentro do tempo limite.");
  await new Promise((r) => setTimeout(r, 1000));

  console.log("=== [3/8] Configurando papeis e schema auth para GoTrue ===");
  const setupAuthSql = `
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
        CREATE ROLE supabase_auth_admin WITH LOGIN PASSWORD 'root' SUPERUSER;
      ELSE
        ALTER ROLE supabase_auth_admin WITH LOGIN PASSWORD 'root';
      END IF;
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticator') THEN
        CREATE ROLE authenticator WITH LOGIN PASSWORD 'root' NOINHERIT;
      ELSE
        ALTER ROLE authenticator WITH LOGIN PASSWORD 'root' NOINHERIT;
      END IF;
    END $$;

    GRANT CREATE ON DATABASE postgres TO supabase_auth_admin;
    CREATE SCHEMA IF NOT EXISTS auth AUTHORIZATION supabase_auth_admin;
    GRANT USAGE, CREATE ON SCHEMA auth TO supabase_auth_admin;
    GRANT anon, authenticated, service_role TO authenticator;
    GRANT USAGE ON SCHEMA public TO authenticator;
  `;
  let setupOk = false;
  let setupErr = null;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      run("docker", ["exec", "-i", "mc-test-postgres", "psql", "-U", "supabase_admin", "-d", "postgres"], {
        input: setupAuthSql,
      });
      setupOk = true;
      break;
    } catch (err) {
      setupErr = err;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  if (!setupOk) throw setupErr;

  console.log("=== [4/8] Executando migracoes do GoTrue (schema auth isolado) ===");
  let migOk = false;
  let lastErr = null;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      run("docker", [
        "run",
        "--rm",
        "--network",
        "mc-test-net",
        "-e",
        "GOTRUE_DB_DRIVER=postgres",
        "-e",
        "GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:root@mc-test-postgres:5432/postgres?sslmode=disable&search_path=auth",
        "-e",
        "API_EXTERNAL_URL=http://localhost:54321/auth/v1",
        "-e",
        "GOTRUE_SITE_URL=http://127.0.0.1:3456",
        "-e",
        "GOTRUE_URI_ALLOW_LIST=*",
        "-e",
        "GOTRUE_JWT_SECRET=super-secret-jwt-token-with-at-least-32-characters-long",
        "public.ecr.aws/supabase/gotrue:v2.197.0",
        "gotrue",
        "migrate",
      ]);
      migOk = true;
      break;
    } catch (err) {
      lastErr = err;
      console.log(`Tentativa ${attempt}/5 de migracoes GoTrue falhou. Aguardando 2s...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  if (!migOk) throw lastErr;

  // Garantir que novos usuarios criados no GoTrue tenham role e aud padrão 'authenticated'
  run("docker", ["exec", "-i", "mc-test-postgres", "psql", "-U", "supabase_admin", "-d", "postgres"], {
    input: `
      ALTER TABLE auth.users ALTER COLUMN aud SET DEFAULT '';
      ALTER TABLE auth.users ALTER COLUMN role SET DEFAULT 'authenticated';
    `,
  });

  console.log("=== [5/8] Aplicando baseline schema_remoto.sql com ON_ERROR_STOP=1 ===");
  const schemaPath = path.join(ROOT, "schema_remoto.sql");
  const schemaSql = fs.readFileSync(schemaPath, "utf8");
  run("docker", ["exec", "-i", "mc-test-postgres", "psql", "-U", "supabase_admin", "-d", "postgres", "-v", "ON_ERROR_STOP=1"], {
    input: schemaSql,
  });

  console.log("=== [6/8] Aplicando as 6 migracoes da plataforma em ordem estrita ===");
  const migrations = [
    "supabase/migrations/20261012180000_platform_operators.sql",
    "supabase/migrations/20261012193000_platform_create_church_with_owner_invitation.sql",
    "supabase/migrations/20261012213000_platform_onboarding_auth_intents.sql",
    "supabase/migrations/20261012220000_platform_create_church_with_auth_intents.sql",
    "supabase/migrations/20261013200000_platform_owner_invitation_dispatch_coordination.sql",
    "supabase/migrations/20261015110000_platform_initial_password_and_acceptance_resumption.sql",
  ];

  for (const mig of migrations) {
    console.log(` -> Aplicando: ${mig}`);
    const migSql = fs.readFileSync(path.join(ROOT, mig), "utf8");
    run("docker", ["exec", "-i", "mc-test-postgres", "psql", "-U", "supabase_admin", "-d", "postgres", "-v", "ON_ERROR_STOP=1"], {
      input: migSql,
    });
  }

  console.log("=== [7/8] Validando ACLs e testes negativos da migration 6 (sem grants ampliados) ===");
  const testAclSql = fs.readFileSync(
    path.join(ROOT, "tests/platform-initial-password-and-acceptance-resumption.sql"),
    "utf8"
  );
  const testRes = spawnSync(
    "docker",
    ["exec", "-i", "mc-test-postgres", "psql", "-U", "supabase_admin", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    { input: testAclSql, encoding: "utf8" }
  );
  const combined = (testRes.stdout || "") + "\n" + (testRes.stderr || "");
  if (testRes.status !== 0 || !combined.includes("CHECK_1C_SERVICE_ROLE_ENCAPSULAMENTO_OK") || !combined.includes("ROLLBACK")) {
    throw new Error(`Validacao de ACLs falhou (status ${testRes.status}):\n${combined}`);
  }
  console.log("Sucesso: Todas as 16 validacoes e testes de encapsulamento de ACLs aprovados!");

  console.log("=== [8/8] Iniciando GoTrue e PostgREST isolados ===");
  const jwtSecret = "super-secret-jwt-token-with-at-least-32-characters-long";

  // GoTrue
  run("docker", [
    "run",
    "-d",
    "--name",
    "mc-test-gotrue",
    "--network",
    "mc-test-net",
    "-p",
    "9999:9999",
    "-e",
    "GOTRUE_API_HOST=0.0.0.0",
    "-e",
    "API_EXTERNAL_URL=http://localhost:54321/auth/v1",
    "-e",
    "PORT=9999",
    "-e",
    "GOTRUE_DB_DRIVER=postgres",
    "-e",
    "GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:root@mc-test-postgres:5432/postgres?sslmode=disable&search_path=auth",
    "-e",
    `GOTRUE_JWT_SECRET=${jwtSecret}`,
    "-e",
    "GOTRUE_JWT_EXP=3600",
    "-e",
    "GOTRUE_SITE_URL=http://127.0.0.1:3456",
    "-e",
    "GOTRUE_URI_ALLOW_LIST=*",
    "-e",
    "GOTRUE_MAILER_AUTOCONFIRM=false",
    "-e",
    "GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated",
    "-e",
    "GOTRUE_EXTERNAL_EMAIL_ENABLED=true",
    "-e",
    "GOTRUE_SMTP_HOST=127.0.0.1",
    "-e",
    "GOTRUE_SMTP_PORT=2525",
    "-e",
    "GOTRUE_SMTP_ADMIN_EMAIL=admin@meuchamado.local",
    "public.ecr.aws/supabase/gotrue:v2.197.0",
    "gotrue",
    "serve",
  ]);

  // PostgREST
  run("docker", [
    "run",
    "-d",
    "--name",
    "mc-test-postgrest",
    "--network",
    "mc-test-net",
    "-p",
    "3001:3000",
    "-e",
    "PGRST_DB_URI=postgres://authenticator:root@mc-test-postgres:5432/postgres",
    "-e",
    "PGRST_DB_SCHEMAS=public",
    "-e",
    "PGRST_DB_ANON_ROLE=anon",
    "-e",
    `PGRST_JWT_SECRET=${jwtSecret}`,
    "public.ecr.aws/supabase/postgrest:v16.4",
  ]);

  // Aguardar GoTrue /health
  console.log("Aguardando GoTrue /health na porta 9999...");
  let gotrueOk = false;
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch("http://127.0.0.1:9999/health");
      if (res.ok) {
        gotrueOk = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!gotrueOk) throw new Error("GoTrue local nao respondeu com 200 em /health");

  // Aguardar PostgREST na porta 3001
  console.log("Aguardando PostgREST na porta 3001...");
  let postgrestOk = false;
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch("http://127.0.0.1:3001/platform_operators");
      if (res.status === 200 || res.status === 401) {
        postgrestOk = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!postgrestOk) throw new Error("PostgREST local nao respondeu na porta 3001");

  console.log("=== Ambiente local reconstruido com fidelidade total e ACLs validada! ===");
}

if (process.argv[1] && process.argv[1].endsWith("rebuild-local-test-db.mjs")) {
  rebuildLocalTestDb().catch((err) => {
    console.error("Erro fatal ao reconstruir banco de teste:", err);
    process.exit(1);
  });
}
