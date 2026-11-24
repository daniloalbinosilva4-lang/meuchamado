-- ==============================================================================
-- Rollback de Migração: 202610190004_courses_and_leadership_rollback.sql
-- Módulo: Cursos e Formação de Líderes
-- Autor: Antigravity / Meu Chamado
-- ==============================================================================

BEGIN;

DROP TABLE IF EXISTS public.course_enrollments CASCADE;
DROP TABLE IF EXISTS public.course_modules CASCADE;
DROP TABLE IF EXISTS public.courses CASCADE;

COMMIT;
