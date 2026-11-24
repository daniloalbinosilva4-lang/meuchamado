-- =============================================================================
-- Rollback: 202611210011_mobile_device_push_tokens_rollback.sql
-- Reverte a criação da tabela public.device_push_tokens e suas políticas RLS.
-- =============================================================================

BEGIN;

DROP POLICY IF EXISTS "device_push_tokens_delete_own" ON public.device_push_tokens;
DROP POLICY IF EXISTS "device_push_tokens_update_own" ON public.device_push_tokens;
DROP POLICY IF EXISTS "device_push_tokens_insert_own" ON public.device_push_tokens;
DROP POLICY IF EXISTS "device_push_tokens_select_own" ON public.device_push_tokens;

DROP INDEX IF EXISTS public.idx_device_push_tokens_user_active;
DROP INDEX IF EXISTS public.idx_device_push_tokens_church_active;

DROP TABLE IF EXISTS public.device_push_tokens;

COMMIT;
