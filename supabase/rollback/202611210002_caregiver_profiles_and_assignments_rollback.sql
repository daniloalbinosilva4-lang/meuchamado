-- ==============================================================================
-- ROLLBACK: 202611210002_caregiver_profiles_and_assignments_rollback.sql
-- PACOTE 75.74.3 — ROLLBACK DE CUIDADOR DE REFERÊNCIA
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.request_caregiver_pastoral_referral(UUID, UUID, TEXT, TEXT, UUID);
DROP FUNCTION IF EXISTS public.assign_person_caregiver(UUID, UUID, UUID, TEXT, UUID);
DROP FUNCTION IF EXISTS public.upsert_caregiver_profile(UUID, UUID, TEXT, UUID, TEXT, INTEGER, UUID);
DROP TABLE IF EXISTS public.person_caregiver_assignments CASCADE;
DROP TABLE IF EXISTS public.caregiver_profiles CASCADE;

COMMIT;
