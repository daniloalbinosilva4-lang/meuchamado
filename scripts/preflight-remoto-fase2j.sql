-- ============================================================================
-- SCRIPT DE PREFLIGHT REMOTO — FASE 2J (ESTRITAMENTE READ-ONLY)
-- Projeto Supabase Alvo: tzhtvtgzxlfdmeupcgpg (Meu Chamado)
-- Finalidade: Auditoria de catálogos e metadados antes das 6 migrations da plataforma.
--
-- Regras de Segurança:
-- 1. Estritamente SELECT sobre pg_catalog, information_schema e supabase_migrations.
-- 2. Zero efeitos colaterais: nenhuma escrita (INSERT/UPDATE/DELETE/DDL).
-- 3. Nenhuma chamada a funções de negócio/aplicação.
-- 4. Nenhum acesso a dados pessoais, senhas, tokens ou segredos de usuários.
-- 5. Compatível com execução direta no SQL Editor do Supabase Dashboard.
-- ============================================================================

-- ============================================================================
-- 1. SESSÃO, AMBIENTE E PRIVILÉGIOS DO EXECUTOR
-- ============================================================================
SELECT
  current_database() AS database_name,
  current_user AS session_user,
  session_user AS authenticated_role,
  version() AS postgres_version,
  (SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname = current_user) AS is_superuser,
  (SELECT rolcreaterole FROM pg_catalog.pg_roles WHERE rolname = current_user) AS can_create_role,
  has_schema_privilege(current_user, 'public', 'USAGE') AS has_public_usage,
  has_schema_privilege(current_user, 'public', 'CREATE') AS has_public_create,
  has_schema_privilege(current_user, 'auth', 'USAGE') AS has_auth_usage;

-- ============================================================================
-- 2. HISTÓRICO DE MIGRATIONS REGISTRADAS (supabase_migrations)
-- ============================================================================
-- 2A. Verificar se alguma das 6 migrations da Fase 2J já consta como aplicada:
SELECT
  version,
  inserted_at
FROM supabase_migrations.schema_migrations
WHERE version IN (
  '20261012180000',
  '20261012193000',
  '20261012213000',
  '20261012220000',
  '20261013200000',
  '20261015110000'
)
ORDER BY version;

-- 2B. Últimas 10 migrations registradas no banco remoto (para contexto de baseline):
SELECT
  version,
  inserted_at
FROM supabase_migrations.schema_migrations
ORDER BY version DESC
LIMIT 10;

-- ============================================================================
-- 3. DETECÇÃO DE CONFLITOS DE TABELAS ALVO (MIGRATIONS 1 A 6)
-- Verifica se alguma das novas tabelas da plataforma já existe na base remota
-- ============================================================================
SELECT
  c.relname AS table_name,
  pg_catalog.pg_get_userbyid(c.relowner) AS owner_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'platform_operators',
    'platform_church_onboardings',
    'platform_onboarding_auth_intents',
    'platform_church_owner_invitation_dispatches',
    'church_team_initial_password_intents'
  )
ORDER BY c.relname;

-- ============================================================================
-- 4. DETECÇÃO DE CONFLITOS DE FUNÇÕES / RPCs ALVO (MIGRATIONS 1 A 6)
-- Verifica se alguma função com prefixo platform_ já existe na base remota
-- ============================================================================
SELECT
  p.proname AS function_name,
  pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_arguments,
  pg_catalog.pg_get_userbyid(p.proowner) AS owner_name,
  p.prosecdef AS is_security_definer,
  coalesce(p.proconfig, '{}') AS search_path_config
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND (
    p.proname LIKE 'platform_%'
    OR p.proname = 'touch_church_team_initial_password_intent_updated_at'
  )
ORDER BY p.proname;

-- ============================================================================
-- 5. VERIFICAÇÃO DAS TABELAS DEPENDENTES (ESTRUTURA, OWNER E RLS)
-- As 6 migrations dependem da integridade dessas tabelas pré-existentes
-- ============================================================================
SELECT
  c.relname AS table_name,
  pg_catalog.pg_get_userbyid(c.relowner) AS owner_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced,
  (
    SELECT count(*)
    FROM pg_catalog.pg_attribute a
    WHERE a.attrelid = c.oid
      AND a.attnum > 0
      AND NOT a.attisdropped
  ) AS column_count
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'churches',
    'church_memberships',
    'church_team_invitations',
    'church_team_audit_logs',
    'user_profiles',
    'people'
  )
ORDER BY c.relname;

-- ============================================================================
-- 6. UNICIDADE CRÍTICA DE church_memberships(id, church_id)
-- Valida a constraint única requerida pelas FKs compostas das migrations 2, 5 e 6
-- ============================================================================
SELECT
  tc.table_name,
  tc.constraint_name,
  tc.constraint_type,
  pg_catalog.string_agg(kcu.column_name, ', ' ORDER BY kcu.ordinal_position) AS constrained_columns
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name
  AND tc.table_schema = kcu.table_schema
WHERE tc.table_schema = 'public'
  AND tc.table_name = 'church_memberships'
  AND tc.constraint_type IN ('PRIMARY KEY', 'UNIQUE')
GROUP BY tc.table_name, tc.constraint_name, tc.constraint_type
ORDER BY tc.constraint_type, tc.constraint_name;

-- ============================================================================
-- 7. COLUNAS RELEVANTES DE auth.users (ESTRITAMENTE METADADOS DO SCHEMA)
-- Garante que auth.users possui id, email, raw_app_meta_data para reconciliação
-- ============================================================================
SELECT
  c.table_schema,
  c.table_name,
  c.column_name,
  c.data_type,
  c.is_nullable
FROM information_schema.columns c
WHERE c.table_schema = 'auth'
  AND c.table_name = 'users'
  AND c.column_name IN ('id', 'email', 'raw_app_meta_data', 'raw_user_meta_data')
ORDER BY c.ordinal_position;

-- ============================================================================
-- 8. DISPONIBILIDADE DE gen_random_uuid() E EXTENSÕES INSTALADAS
-- ============================================================================
SELECT
  p.proname AS function_name,
  n.nspname AS schema_name,
  pg_catalog.pg_get_function_result(p.oid) AS return_type
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE p.proname = 'gen_random_uuid';

SELECT
  e.extname AS extension_name,
  n.nspname AS schema_name,
  e.extversion AS version
FROM pg_catalog.pg_extension e
JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
ORDER BY e.extname;

-- ============================================================================
-- 9. RPCs PREEXISTENTES A SEREM ATUALIZADAS (ASSINATURAS E GRANTS)
-- Inspeciona as funções cujo código será substituído/reconciliado
-- ============================================================================
SELECT
  p.proname AS function_name,
  pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_arguments,
  pg_catalog.pg_get_userbyid(p.proowner) AS owner_name,
  p.prosecdef AS is_security_definer,
  coalesce(p.proconfig, '{}') AS search_path_config,
  has_function_privilege('anon', p.oid, 'execute') AS anon_can_execute,
  has_function_privilege('authenticated', p.oid, 'execute') AS authenticated_can_execute,
  has_function_privilege('service_role', p.oid, 'execute') AS service_role_can_execute
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'accept_team_invitation',
    'create_or_replace_team_invitation',
    'prepare_team_invitation'
  )
ORDER BY p.proname;

-- ============================================================================
-- 10. GRANTS ATUAIS DAS TABELAS DEPENDENTES
-- ============================================================================
SELECT
  table_name,
  grantee,
  string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND table_name IN (
    'churches',
    'church_memberships',
    'church_team_invitations',
    'church_team_audit_logs'
  )
  AND grantee IN ('anon', 'authenticated', 'service_role')
GROUP BY table_name, grantee
ORDER BY table_name, grantee;

-- ============================================================================
-- 11. RELATÓRIO CONSOLIDADO EM JSON (DIAGNÓSTICO COMPLETO EM UMA ÚNICA CÉLULA)
-- Facilita copiar o resultado completo do SQL Editor do Supabase com um clique
-- ============================================================================
SELECT jsonb_pretty(
  jsonb_build_object(
    'audit_metadata', jsonb_build_object(
      'executed_at', now(),
      'database', current_database(),
      'session_user', current_user,
      'postgres_version', version()
    ),
    'executor_privileges', jsonb_build_object(
      'is_superuser', (SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname = current_user),
      'can_create_role', (SELECT rolcreaterole FROM pg_catalog.pg_roles WHERE rolname = current_user),
      'has_public_usage', has_schema_privilege(current_user, 'public', 'USAGE'),
      'has_public_create', has_schema_privilege(current_user, 'public', 'CREATE'),
      'has_auth_usage', has_schema_privilege(current_user, 'auth', 'USAGE')
    ),
    'church_memberships_unique_constraint', (
      SELECT jsonb_agg(jsonb_build_object(
        'constraint_name', tc.constraint_name,
        'constraint_type', tc.constraint_type,
        'columns', cols.columns
      ))
      FROM information_schema.table_constraints tc
      JOIN (
        SELECT constraint_name, table_schema, string_agg(column_name, ', ' ORDER BY ordinal_position) AS columns
        FROM information_schema.key_column_usage
        GROUP BY constraint_name, table_schema
      ) cols ON cols.constraint_name = tc.constraint_name AND cols.table_schema = tc.table_schema
      WHERE tc.table_schema = 'public'
        AND tc.table_name = 'church_memberships'
        AND tc.constraint_type IN ('PRIMARY KEY', 'UNIQUE')
    ),
    'gen_random_uuid_available', EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc WHERE proname = 'gen_random_uuid'
    ),
    'dependent_tables_status', (
      SELECT jsonb_object_agg(
        c.relname,
        jsonb_build_object(
          'owner', pg_catalog.pg_get_userbyid(c.relowner),
          'rls_enabled', c.relrowsecurity,
          'rls_forced', c.relforcerowsecurity
        )
      )
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname IN ('churches', 'church_memberships', 'church_team_invitations', 'church_team_audit_logs', 'user_profiles', 'people')
    ),
    'conflicting_platform_tables', (
      SELECT coalesce(jsonb_agg(c.relname), '[]'::jsonb)
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname IN (
          'platform_operators',
          'platform_church_onboardings',
          'platform_onboarding_auth_intents',
          'platform_church_owner_invitation_dispatches',
          'church_team_initial_password_intents'
        )
    ),
    'conflicting_platform_rpcs', (
      SELECT coalesce(jsonb_agg(p.proname), '[]'::jsonb)
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND (p.proname LIKE 'platform_%' OR p.proname = 'touch_church_team_initial_password_intent_updated_at')
    ),
    'existing_rpcs_status', (
      SELECT jsonb_object_agg(
        p.proname,
        jsonb_build_object(
          'arguments', pg_catalog.pg_get_function_identity_arguments(p.oid),
          'owner', pg_catalog.pg_get_userbyid(p.proowner),
          'is_security_definer', p.prosecdef,
          'service_role_execute', has_function_privilege('service_role', p.oid, 'execute')
        )
      )
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname IN ('accept_team_invitation', 'create_or_replace_team_invitation', 'prepare_team_invitation')
    ),
    'phase2j_migrations_in_history', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('version', version, 'inserted_at', inserted_at)), '[]'::jsonb)
      FROM supabase_migrations.schema_migrations
      WHERE version IN (
        '20261012180000', '20261012193000', '20261012213000',
        '20261012220000', '20261013200000', '20261015110000'
      )
    )
  )
) AS preflight_diagnostic_report;
