-- ==============================================================================
-- Rollback de Migração: 202610190005_notifications_and_preferences_rollback.sql
-- Módulo: Comunicação e Notificações Transacionais
-- Autor: Antigravity / Meu Chamado
-- ==============================================================================

BEGIN;

DROP TABLE IF EXISTS public.notification_logs CASCADE;

COMMIT;
