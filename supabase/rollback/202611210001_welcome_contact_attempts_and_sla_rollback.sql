-- ==============================================================================
-- ROLLBACK: 202611210001_welcome_contact_attempts_and_sla_rollback.sql
-- PACOTE 75.74.2 — ROLLBACK DO SLA 24H E TENTATIVAS DE CONTATO
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.escalate_welcome_next_step(UUID, UUID, UUID, TEXT, UUID);
DROP FUNCTION IF EXISTS public.register_welcome_contact_attempt(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID);
DROP TABLE IF EXISTS public.welcome_contact_attempts CASCADE;

COMMIT;
