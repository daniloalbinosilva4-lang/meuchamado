-- ==============================================================================
-- Rollback de Migração: 202610190002_ministry_scales_rollback.sql
-- Módulo: Escalas Ministeriais
-- Autor: Antigravity / Meu Chamado
-- ==============================================================================

BEGIN;

DROP TABLE IF EXISTS public.scale_assignments CASCADE;
DROP TABLE IF EXISTS public.ministry_scales CASCADE;

COMMIT;
