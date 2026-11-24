-- ==============================================================================
-- ROLLBACK: PACOTE 75.21 — CONCLUSÃO AUTOMÁTICA DO MARCO TESTE DE DONS
-- Arquivo: supabase/rollback/202610270004_auto_complete_gifts_milestone_on_finish_rollback.sql
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS "public"."sync_spiritual_gifts_journey_milestone"("uuid", "uuid", "uuid");

COMMIT;
