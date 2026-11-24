-- ==============================================================================
-- ROLLBACK PROPOSTO: 202611240001_journey_nomenclature_and_independent_lifecycle_rollback.sql
-- Reverte apenas as definições de RPC para a versão anterior proposta
-- (não remove small_group_term caso já existente com dados de igrejas).
-- ==============================================================================

BEGIN;

COMMENT ON TABLE public.churches IS 'Cadastro multi-tenant de igrejas (rollback lógico 202611240001 executado sem apagar dados).';

COMMIT;
