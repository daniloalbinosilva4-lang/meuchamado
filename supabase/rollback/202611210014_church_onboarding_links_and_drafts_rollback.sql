-- ==============================================================================
-- ROLLBACK: 202611210014_church_onboarding_links_and_drafts_rollback.sql
-- OBJETIVO: Reverter a criação de public.church_onboarding_links.
-- ==============================================================================

BEGIN;

DROP POLICY IF EXISTS "church_onboarding_links_update_church_admins" ON public.church_onboarding_links;
DROP POLICY IF EXISTS "church_onboarding_links_select_church_admins" ON public.church_onboarding_links;

DROP TABLE IF EXISTS public.church_onboarding_links;

COMMIT;
