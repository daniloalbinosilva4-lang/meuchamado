-- ==============================================================================
-- Rollback: 202610290001_leadership_hierarchy_configurable_rollback.sql
-- Pacote 75.24 — Fase 4
-- EXECUTAR APENAS SE A MIGRAÇÃO FOI APLICADA E PRECISA SER REVERTIDA
-- ==============================================================================

BEGIN;

-- Remove triggers primeiro
DROP TRIGGER IF EXISTS trg_la_anti_circular ON public.leadership_assignments;
DROP FUNCTION IF EXISTS public.trg_leadership_assignments_anti_circular();
DROP FUNCTION IF EXISTS public.check_leadership_circular_reference(UUID, UUID);

-- Remove tabelas (ordem inversa de dependência)
DROP TABLE IF EXISTS public.leadership_movement_log;
DROP TABLE IF EXISTS public.leadership_assignments;
DROP TABLE IF EXISTS public.leadership_levels;

COMMIT;
