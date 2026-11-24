-- ==============================================================================
-- MIGRATION IDEMPOTENTE (STAGING): 202611210015_ensure_platform_operator_danilo_staging.sql
-- OBJETIVO:
--   1. Garantir de forma idempotente que a tabela public.platform_operators
--      (originalmente criada em supabase/migrations/20261012180000_platform_operators.sql)
--      e suas restrições de segurança/RLS existam no ambiente Staging.
--   2. Cadastrar ou reativar (status = 'active') o usuário daniloalbino@live.com
--      como operador autorizado da plataforma para acesso ao console
--      /platform/churches e geração de links /onboarding/[token].
--
-- OBS: Escopo exclusivo de Staging (shdtswqrwrqyzrcvwcgu).
--      NUNCA executar em Produção (tzhtvtgzxlfdmeupcgpg) sem revisão explícita.
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.platform_operators (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE RESTRICT,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    CONSTRAINT platform_operators_status_check CHECK (status IN ('active', 'suspended'))
);

CREATE INDEX IF NOT EXISTS platform_operators_status_idx
    ON public.platform_operators(status);

ALTER TABLE public.platform_operators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_operators FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.platform_operators FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.platform_operators TO service_role;

DO $$
DECLARE
    v_operator_email CONSTANT TEXT := 'daniloalbino@live.com';
    v_auth_user_id UUID;
BEGIN
    SELECT au.id
    INTO v_auth_user_id
    FROM auth.users au
    WHERE lower(pg_catalog.btrim(coalesce(au.email, ''))) = lower(v_operator_email)
      AND au.deleted_at IS NULL
    ORDER BY au.created_at ASC
    LIMIT 1;

    IF v_auth_user_id IS NULL THEN
        RAISE NOTICE 'Usuário "%" não encontrado em auth.users — nenhum operador cadastrado.', v_operator_email;
        RETURN;
    END IF;

    INSERT INTO public.platform_operators (auth_user_id, status)
    VALUES (v_auth_user_id, 'active')
    ON CONFLICT (auth_user_id) DO UPDATE
    SET status = 'active';

    RAISE NOTICE 'Operador da plataforma "%" (%) ativo em public.platform_operators.', v_operator_email, v_auth_user_id;
END $$;

COMMIT;
