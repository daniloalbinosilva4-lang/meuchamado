-- ==============================================================================
-- ROLLBACK DA MIGRAÇÃO RPC: 202610220001_journey_lifecycle_and_independent_milestones_rollback.sql
-- Finalidade: Reverter start_journey_milestone e restaurar complete_journey_milestone anterior
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS "public"."start_journey_milestone"("uuid", "uuid");

COMMIT;
