-- ==============================================================================
-- ROLLBACK: 202611130001_visitor_consent_and_reception_foundation_rollback.sql
-- PACOTE 75.74.1 — MVP DE ACOLHIMENTO: CADASTRO CONSENTIDO E FUNDAÇÃO SEGURA
-- ==============================================================================

BEGIN;

-- 1. Revogar e remover functions
DROP FUNCTION IF EXISTS public.revoke_visitor_contact_consent(
    UUID, UUID, TEXT, TEXT, UUID
);

DROP FUNCTION IF EXISTS public.register_visitor_with_consent(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
);

-- 2. Remover tabela e seus índices / políticas
DROP TABLE IF EXISTS public.person_contact_consents CASCADE;

COMMIT;
