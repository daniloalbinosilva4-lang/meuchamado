-- ==============================================================================
-- MIGRAÇÃO PROPOSTA: 202611210014_church_onboarding_links_and_drafts.sql
-- OBJETIVO:
--   Criar tabela idempotente public.church_onboarding_links para links únicos de
--   onboarding (/onboarding/[token]) com escopo estrito por church_id, hash
--   SHA-256 do token, expiração, revogação e persistência de rascunho/resumo
--   de importação (JSONB).
--
-- OBS: Aplicar em Staging (shdtswqrwrqyzrcvwcgu) e, somente após janela
--      aprovada, em Produção (tzhtvtgzxlfdmeupcgpg). Não contém dados fictícios.
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.church_onboarding_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    token_hash BYTEA NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    label TEXT,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '14 days'),
    revoked_at TIMESTAMPTZ,
    revoked_by_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_by_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    draft_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_draft_saved_at TIMESTAMPTZ,
    last_imported_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    last_import_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT church_onboarding_links_token_hash_unique UNIQUE (token_hash),
    CONSTRAINT church_onboarding_links_status_check
        CHECK (status IN ('active', 'completed', 'revoked', 'expired'))
);

CREATE INDEX IF NOT EXISTS idx_church_onboarding_links_church_status
    ON public.church_onboarding_links (church_id, status, expires_at DESC);

ALTER TABLE public.church_onboarding_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.church_onboarding_links FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.church_onboarding_links FROM PUBLIC;
REVOKE ALL ON TABLE public.church_onboarding_links FROM anon;
REVOKE ALL ON TABLE public.church_onboarding_links FROM authenticated;

DROP POLICY IF EXISTS "church_onboarding_links_select_church_admins" ON public.church_onboarding_links;
CREATE POLICY "church_onboarding_links_select_church_admins"
    ON public.church_onboarding_links
    FOR SELECT
    TO authenticated
    USING (
        public.has_church_role(church_id, ARRAY['owner'::text, 'administrator'::text])
    );

DROP POLICY IF EXISTS "church_onboarding_links_update_church_admins" ON public.church_onboarding_links;
CREATE POLICY "church_onboarding_links_update_church_admins"
    ON public.church_onboarding_links
    FOR UPDATE
    TO authenticated
    USING (
        public.has_church_role(church_id, ARRAY['owner'::text, 'administrator'::text])
    )
    WITH CHECK (
        public.has_church_role(church_id, ARRAY['owner'::text, 'administrator'::text])
    );

GRANT SELECT, UPDATE ON TABLE public.church_onboarding_links TO authenticated;
GRANT ALL ON TABLE public.church_onboarding_links TO service_role;

COMMIT;
