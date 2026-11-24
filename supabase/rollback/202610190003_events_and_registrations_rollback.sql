-- ==============================================================================
-- Rollback de Migração: 202610190003_events_and_registrations_rollback.sql
-- Módulo: Eventos e Inscrições
-- Autor: Antigravity / Meu Chamado
-- ==============================================================================

BEGIN;

DROP TABLE IF EXISTS public.event_registrations CASCADE;
DROP TABLE IF EXISTS public.events CASCADE;

COMMIT;
