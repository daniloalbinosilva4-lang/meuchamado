-- =============================================================================
-- Migration: 202611210011_mobile_device_push_tokens.sql
-- Objetivo:  Armazenar tokens Expo Push por usuário, igreja ativa e dispositivo
--            Android/iOS com isolamento estrito por auth.uid() e church_id.
-- Ambiente:  Staging (shdtswqrwrqyzrcvwcgu) — NÃO executar em Produção sem aprovação.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.device_push_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    auth_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    expo_push_token TEXT NOT NULL,
    platform TEXT NOT NULL CHECK (platform IN ('ios', 'android')),
    device_name TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT device_push_tokens_user_token_unique UNIQUE (auth_user_id, expo_push_token)
);

CREATE INDEX IF NOT EXISTS idx_device_push_tokens_church_active
    ON public.device_push_tokens(church_id, is_active);

CREATE INDEX IF NOT EXISTS idx_device_push_tokens_user_active
    ON public.device_push_tokens(auth_user_id, is_active);

ALTER TABLE public.device_push_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "device_push_tokens_select_own" ON public.device_push_tokens;
CREATE POLICY "device_push_tokens_select_own"
    ON public.device_push_tokens
    FOR SELECT
    TO authenticated
    USING (
        auth.uid() = auth_user_id
        AND church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
        )
    );

DROP POLICY IF EXISTS "device_push_tokens_insert_own" ON public.device_push_tokens;
CREATE POLICY "device_push_tokens_insert_own"
    ON public.device_push_tokens
    FOR INSERT
    TO authenticated
    WITH CHECK (
        auth.uid() = auth_user_id
        AND church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
        )
    );

DROP POLICY IF EXISTS "device_push_tokens_update_own" ON public.device_push_tokens;
CREATE POLICY "device_push_tokens_update_own"
    ON public.device_push_tokens
    FOR UPDATE
    TO authenticated
    USING (
        auth.uid() = auth_user_id
        AND church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
        )
    )
    WITH CHECK (
        auth.uid() = auth_user_id
        AND church_id IN (
            SELECT cm.church_id
            FROM public.church_memberships cm
            WHERE cm.auth_user_id = auth.uid()
              AND cm.status = 'active'
              AND cm.accepted_at IS NOT NULL
        )
    );

DROP POLICY IF EXISTS "device_push_tokens_delete_own" ON public.device_push_tokens;
CREATE POLICY "device_push_tokens_delete_own"
    ON public.device_push_tokens
    FOR DELETE
    TO authenticated
    USING (auth.uid() = auth_user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.device_push_tokens TO authenticated;
GRANT ALL ON TABLE public.device_push_tokens TO service_role;

COMMIT;
