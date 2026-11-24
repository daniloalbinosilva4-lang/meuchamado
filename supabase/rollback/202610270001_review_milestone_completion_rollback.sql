-- ==============================================================================
-- ROLLBACK: PACOTE 75.21 — REVISÃO DE CONCLUSÃO DE MARCOS NA JORNADA
-- Arquivo: supabase/rollback/202610270001_review_milestone_completion_rollback.sql
-- ==============================================================================

BEGIN;
DROP FUNCTION IF EXISTS "public"."review_journey_milestone_completion"("uuid", "uuid", "text");
COMMIT;
