-- ==============================================================================
-- Rollback de Migração: 202610190001_lifes_and_members_rollback.sql
-- Módulo: Lifes e Células
-- Autor: Antigravity / Meu Chamado
-- ==============================================================================

BEGIN;

DROP TABLE IF EXISTS public.life_members CASCADE;
DROP TABLE IF EXISTS public.lifes CASCADE;

COMMIT;
