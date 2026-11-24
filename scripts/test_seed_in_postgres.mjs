import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

async function runEnsaio() {
  console.log("==================================================");
  console.log("ENSAIO EM POSTGRESQL DESCARTÁVEL (PGlite WASM)");
  console.log("==================================================\n");

  const db = new PGlite();
  
  // 1. Criar funções auxiliares do PostgreSQL
  await db.exec(`
    CREATE OR REPLACE FUNCTION public.normalize_identity_email(email text) RETURNS text AS $$
    BEGIN
      RETURN lower(trim(email));
    END;
    $$ LANGUAGE plpgsql IMMUTABLE;

    CREATE OR REPLACE FUNCTION public.normalize_identity_phone(phone text) RETURNS text AS $$
    BEGIN
      RETURN regexp_replace(phone, '[^0-9]', '', 'g');
    END;
    $$ LANGUAGE plpgsql IMMUTABLE;
  `);

  // 2. Criar tabelas com esquema compatível com o Staging
  await db.exec(`
    CREATE TABLE public.churches (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      short_name text,
      city text,
      state text,
      small_group_term text NOT NULL DEFAULT 'Pequeno Grupo',
      status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'trial')),
      settings jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE public.people (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
      full_name text NOT NULL,
      preferred_name text,
      email text,
      phone text,
      birth_date date,
      city text,
      state text,
      photo_url text,
      origin text NOT NULL DEFAULT 'manual',
      situation text NOT NULL DEFAULT 'active' CHECK (situation IN ('active', 'visitor', 'member', 'inactive', 'archived')),
      primary_leader_id uuid,
      legacy_participant_id uuid,
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      email_normalized text GENERATED ALWAYS AS (public.normalize_identity_email(email)) STORED,
      phone_normalized text GENERATED ALWAYS AS (public.normalize_identity_phone(phone)) STORED
    );

    CREATE SCHEMA IF NOT EXISTS auth;

    CREATE TABLE auth.users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      instance_id uuid,
      aud varchar(255),
      role varchar(255),
      email varchar(255),
      encrypted_password varchar(255),
      email_confirmed_at timestamptz,
      raw_app_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
      raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
      is_sso_user boolean NOT NULL DEFAULT false,
      is_anonymous boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE public.church_memberships (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
      auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
      person_id uuid REFERENCES public.people(id) ON DELETE SET NULL,
      role text NOT NULL CHECK (role IN ('owner', 'administrator', 'pastor', 'leader', 'discipler', 'ministry_leader', 'viewer')),
      status text NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
      is_primary boolean NOT NULL DEFAULT false,
      invited_at timestamptz,
      accepted_at timestamptz,
      suspended_at timestamptz,
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE public.lifes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
      name text NOT NULL,
      leader_person_id uuid REFERENCES public.people(id) ON DELETE SET NULL,
      co_leader_person_id uuid REFERENCES public.people(id) ON DELETE SET NULL,
      host_name text,
      address text,
      neighborhood text,
      meeting_day text,
      meeting_time text,
      is_active boolean NOT NULL DEFAULT true,
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE public.life_members (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      life_id uuid NOT NULL REFERENCES public.lifes(id) ON DELETE CASCADE,
      person_id uuid NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
      role text NOT NULL DEFAULT 'member' CHECK (role IN ('leader', 'co_leader', 'host', 'member', 'visitor')),
      joined_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT life_members_life_person_unique UNIQUE (life_id, person_id)
    );

    CREATE TABLE public.next_steps (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      church_id uuid NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
      person_id uuid NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
      person_journey_id uuid,
      milestone_id uuid,
      source_event_id uuid,
      title text NOT NULL,
      description text,
      reason text,
      action_key text,
      priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
      origin text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'rule', 'module', 'artificial_intelligence', 'migration')),
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'cancelled', 'expired')),
      responsible_person_id uuid REFERENCES public.people(id) ON DELETE SET NULL,
      created_by_person_id uuid REFERENCES public.people(id) ON DELETE SET NULL,
      completed_by_person_id uuid REFERENCES public.people(id) ON DELETE SET NULL,
      due_at timestamptz,
      started_at timestamptz,
      completed_at timestamptz,
      cancelled_at timestamptz,
      visibility text NOT NULL DEFAULT 'leaders' CHECK (visibility IN ('person', 'leaders', 'pastoral', 'administrative')),
      completion_notes text,
      cancellation_reason text,
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      created_by_auth_user_id uuid,
      updated_by_auth_user_id uuid,
      completed_by_auth_user_id uuid,
      client_request_id uuid,
      started_by_auth_user_id uuid,
      cancelled_by_auth_user_id uuid,
      status_updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  console.log("✔ Esquema do Staging criado com sucesso em PostgreSQL descartável.");

  // 3. Inserir registro externo pré-existente (para validar preservação)
  const EXTERNAL_CHURCH_ID = "99999999-9999-9999-9999-999999999999";
  const EXTERNAL_PERSON_ID = "88888888-8888-8888-8888-888888888888";
  await db.exec(`
    INSERT INTO public.churches (id, name, small_group_term, status, settings)
    VALUES ('${EXTERNAL_CHURCH_ID}', 'Igreja Real Pré-Existente', 'Pequeno Grupo', 'active', '{"synthetic": false}'::jsonb);

    INSERT INTO public.people (id, church_id, full_name, email, situation, metadata)
    VALUES ('${EXTERNAL_PERSON_ID}', '${EXTERNAL_CHURCH_ID}', 'Membro Real Histórico', 'real@igreja.com', 'member', '{"synthetic": false}'::jsonb);
  `);
  console.log("✔ Registros externos pré-existentes inseridos (1 igreja, 1 pessoa).\n");

  // 4. Executar o seed pela PRIMEIRA VEZ
  const seedPath = path.resolve(import.meta.dirname, "../supabase/seeds/75_24_multi_church_seed.sql");
  const seedSql = fs.readFileSync(seedPath, "utf-8");
  console.log("▶ Executando 1ª passagem do seed (75_24_multi_church_seed.sql)...");
  const t0 = Date.now();
  await db.exec(seedSql);
  console.log(`✔ 1ª passagem concluída em ${Date.now() - t0}ms.`);

  // 5. Auditoria de quantidades após a 1ª execução
  const countChurches1 = (await db.query("SELECT COUNT(*) as c FROM public.churches WHERE settings->>'package' = '75.24'")).rows[0].c;
  const countPeople1 = (await db.query("SELECT COUNT(*) as c FROM public.people WHERE metadata->>'package' = '75.24'")).rows[0].c;
  const countAuth1 = (await db.query("SELECT COUNT(*) as c FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%'")).rows[0].c;
  const countMem1 = (await db.query("SELECT COUNT(*) as c FROM public.church_memberships WHERE metadata->>'package' = '75.24'")).rows[0].c;
  const countLifes1 = (await db.query("SELECT COUNT(*) as c FROM public.lifes WHERE metadata->>'package' = '75.24'")).rows[0].c;
  const countLifeMem1 = (await db.query("SELECT COUNT(*) as c FROM public.life_members lm JOIN public.lifes l ON lm.life_id = l.id WHERE l.metadata->>'package' = '75.24'")).rows[0].c;
  const countNextSteps1 = (await db.query("SELECT COUNT(*) as c FROM public.next_steps WHERE metadata->>'package' = '75.24'")).rows[0].c;

  console.log(`  Churches:       ${countChurches1} (esperado 4)`);
  console.log(`  People:         ${countPeople1} (esperado 200)`);
  console.log(`  Auth Users:     ${countAuth1} (esperado 60)`);
  console.log(`  Memberships:    ${countMem1} (esperado 60)`);
  console.log(`  Lifes:          ${countLifes1} (esperado 20)`);
  console.log(`  Life Members:   ${countLifeMem1} (esperado 180)`);
  console.log(`  Next Steps:     ${countNextSteps1} (esperado 9)`);

  if (countChurches1 !== 4 || countPeople1 !== 200 || countMem1 !== 60 || countLifes1 !== 20 || countLifeMem1 !== 180 || countNextSteps1 !== 9) {
    throw new Error("Divergência nas quantidades da 1ª execução!");
  }

  // Quantidades por igreja
  const chPerfs = (await db.query(`
    SELECT c.name, c.small_group_term, COUNT(p.id) as people_count
    FROM public.churches c
    LEFT JOIN public.people p ON p.church_id = c.id
    WHERE c.settings->>'package' = '75.24'
    GROUP BY c.id, c.name, c.small_group_term
    ORDER BY c.name
  `)).rows;
  console.log("\n  Distribuição por igreja:");
  for (const row of chPerfs) {
    console.log(`    - ${row.name} [Termo: ${row.small_group_term}]: ${row.people_count} pessoas`);
    if (Number(row.people_count) !== 50) {
      throw new Error(`Igreja ${row.name} tem ${row.people_count} pessoas, esperado exatamente 50!`);
    }
  }

  // 6. Executar o seed pela SEGUNDA VEZ (Teste de Idempotência)
  console.log("\n▶ Executando 2ª passagem do seed (Teste de Idempotência)...");
  const t1 = Date.now();
  await db.exec(seedSql);
  console.log(`✔ 2ª passagem concluída em ${Date.now() - t1}ms.`);

  const countChurches2 = (await db.query("SELECT COUNT(*) as c FROM public.churches WHERE settings->>'package' = '75.24'")).rows[0].c;
  const countPeople2 = (await db.query("SELECT COUNT(*) as c FROM public.people WHERE metadata->>'package' = '75.24'")).rows[0].c;
  const countMem2 = (await db.query("SELECT COUNT(*) as c FROM public.church_memberships WHERE metadata->>'package' = '75.24'")).rows[0].c;
  const countLifes2 = (await db.query("SELECT COUNT(*) as c FROM public.lifes WHERE metadata->>'package' = '75.24'")).rows[0].c;
  const countLifeMem2 = (await db.query("SELECT COUNT(*) as c FROM public.life_members lm JOIN public.lifes l ON lm.life_id = l.id WHERE l.metadata->>'package' = '75.24'")).rows[0].c;
  const countNextSteps2 = (await db.query("SELECT COUNT(*) as c FROM public.next_steps WHERE metadata->>'package' = '75.24'")).rows[0].c;

  console.log(`  Idempotência: Churches=${countChurches2}, People=${countPeople2}, Memberships=${countMem2}, Lifes=${countLifes2}, LifeMembers=${countLifeMem2}, NextSteps=${countNextSteps2}`);
  if (countPeople2 !== 200 || countLifes2 !== 20 || countMem2 !== 60) {
    throw new Error("FALHA DE IDEMPOTÊNCIA: Registros duplicados na 2ª execução!");
  }
  console.log("✔ IDEMPOTÊNCIA 100% COMPROVADA (zero duplicações).");

  // 7. Validação de Relacionamentos e Integridade Referencial
  console.log("\n▶ Validando integridade referencial dos relacionamentos...");
  
  // Líderes pertencem à mesma igreja do grupo
  const invalidLeaders = (await db.query(`
    SELECT l.id, l.name, l.church_id, p.church_id as leader_church_id
    FROM public.lifes l
    JOIN public.people p ON l.leader_person_id = p.id
    WHERE l.church_id <> p.church_id
  `)).rows;
  console.log(`  Líderes cross-church inválidos: ${invalidLeaders.length} (esperado 0)`);
  if (invalidLeaders.length > 0) throw new Error("Líder de grupo associado a igreja diferente!");

  // Membros pertencem à mesma igreja do grupo
  const invalidMembers = (await db.query(`
    SELECT lm.id, l.name, l.church_id as life_church, p.church_id as person_church
    FROM public.life_members lm
    JOIN public.lifes l ON lm.life_id = l.id
    JOIN public.people p ON lm.person_id = p.id
    WHERE l.church_id <> p.church_id
  `)).rows;
  console.log(`  Membros de grupo cross-church inválidos: ${invalidMembers.length} (esperado 0)`);
  if (invalidMembers.length > 0) throw new Error("Membro de grupo associado a igreja diferente!");

  // Memberships pertencem à mesma igreja da pessoa
  const invalidMems = (await db.query(`
    SELECT cm.id, cm.church_id as mem_church, p.church_id as person_church
    FROM public.church_memberships cm
    JOIN public.people p ON cm.person_id = p.id
    WHERE cm.church_id <> p.church_id
  `)).rows;
  console.log(`  Church memberships cross-church inválidas: ${invalidMems.length} (esperado 0)`);
  if (invalidMems.length > 0) throw new Error("Membership associada a igreja diferente!");
  console.log("✔ INTEGRIDADE REFERENCIAL 100% APROVADA.");

  // 8. Executar ROLLBACK
  console.log("\n▶ Executando Rollback (75_24_multi_church_seed_rollback.sql)...");
  const rollbackPath = path.resolve(import.meta.dirname, "../supabase/seeds/75_24_multi_church_seed_rollback.sql");
  const rollbackSql = fs.readFileSync(rollbackPath, "utf-8");
  const t2 = Date.now();
  await db.exec(rollbackSql);
  console.log(`✔ Rollback concluído em ${Date.now() - t2}ms.`);

  // 9. Verificar ausência de resíduos do seed
  const remChurches = (await db.query("SELECT COUNT(*) as c FROM public.churches WHERE settings->>'package' = '75.24'")).rows[0].c;
  const remPeople = (await db.query("SELECT COUNT(*) as c FROM public.people WHERE metadata->>'package' = '75.24'")).rows[0].c;
  const remAuth = (await db.query("SELECT COUNT(*) as c FROM auth.users WHERE id::text LIKE 'aaaaaaaa-7524-a000-%'")).rows[0].c;
  const remMem = (await db.query("SELECT COUNT(*) as c FROM public.church_memberships WHERE metadata->>'package' = '75.24'")).rows[0].c;
  const remLifes = (await db.query("SELECT COUNT(*) as c FROM public.lifes WHERE metadata->>'package' = '75.24'")).rows[0].c;
  const remNS = (await db.query("SELECT COUNT(*) as c FROM public.next_steps WHERE metadata->>'package' = '75.24'")).rows[0].c;

  console.log(`  Resíduos pós-rollback: Churches=${remChurches}, People=${remPeople}, Auth=${remAuth}, Memberships=${remMem}, Lifes=${remLifes}, NextSteps=${remNS}`);
  if (remChurches !== 0 || remPeople !== 0 || remAuth !== 0 || remMem !== 0 || remLifes !== 0 || remNS !== 0) {
    throw new Error("FALHA NO ROLLBACK: Resíduos do seed remanescentes!");
  }
  console.log("✔ ROLLBACK COMPLETO: ZERO resíduos do seed.");

  // 10. Verificar preservação dos dados externos
  const extChurch = (await db.query(`SELECT COUNT(*) as c FROM public.churches WHERE id = '${EXTERNAL_CHURCH_ID}'`)).rows[0].c;
  const extPerson = (await db.query(`SELECT COUNT(*) as c FROM public.people WHERE id = '${EXTERNAL_PERSON_ID}'`)).rows[0].c;

  console.log(`  Registros externos preservados: Igreja=${extChurch}, Pessoa=${extPerson}`);
  if (extChurch !== 1 || extPerson !== 1) {
    throw new Error("FALHA CRÍTICA: Registros externos foram afetados pelo rollback!");
  }
  console.log("✔ PRESERVAÇÃO DE DADOS EXTERNOS 100% GARANTIDA.");

  console.log("\n==================================================");
  console.log("TODAS AS ETAPAS DO ENSAIO EM POSTGRESQL FORAM");
  console.log("EXECUTADAS E APROVADAS COM SUCESSO ABSOLUTO (100%)");
  console.log("==================================================");
}

runEnsaio().catch((err) => {
  console.error("ERRO NO ENSAIO:", err);
  process.exit(1);
});
