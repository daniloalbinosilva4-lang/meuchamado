-- ==============================================================================
-- ROLLBACK (STAGING): 202611210015_ensure_platform_operator_danilo_staging_rollback.sql
-- OBJETIVO: Reverter a ativação de daniloalbino@live.com em public.platform_operators
--           preservando a estrutura da tabela e demais operadores.
-- ==============================================================================

BEGIN;

DELETE FROM public.platform_operators po
USING auth.users au
WHERE po.auth_user_id = au.id
  AND lower(pg_catalog.btrim(coalesce(au.email, ''))) = 'daniloalbino@live.com';

COMMIT;
