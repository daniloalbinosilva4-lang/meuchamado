-- ==============================================================================
-- MIGRAÇÃO PROPOSTA: 202611260001_church_billing_monetization_core.sql
-- SPRINT DE MONETIZAÇÃO (F1) — Mercado Pago (Pix + Cartão, CPF inicialmente)
--
-- OBJETIVO:
--   1. Criar catálogo configurável de faixas por pessoas engajadas
--      (public.billing_plan_tiers) com seed idempotente das 4 faixas comerciais.
--   2. Criar controle de assinatura e régua por igreja (public.church_subscriptions)
--      com trial automático de 30 dias via trigger aditivo em public.churches
--      e backfill idempotente para igrejas já existentes (sem quebrar onboarding).
--   3. Criar registro de cobranças/faturas (public.billing_invoices) e log
--      idempotente de webhooks (public.billing_webhook_events).
--   4. Criar função SQL segura public.get_church_engaged_people_count(uuid)
--      computando COUNT(DISTINCT person_id) ativo em Pequenos Grupos (lifes/life_members)
--      e Ministérios/Departamentos (ministries/ministry_memberships), filtrando
--      por church_id e pessoas não arquivadas/inativas.
--   5. Criar função SQL segura public.get_church_billing_access_state(uuid) para
--      guards de UI/API sem vazar PII financeira para papéis não administrativos.
--   6. Ativar RLS + FORCE RLS com isolamento estrito por church_id.
--
-- CONTENÇÃO OPERACIONAL:
--   NÃO executada remotamente. Aplicar somente após aprovação em Staging e Produção.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. CATÁLOGO CONFIGURÁVEL DE FAIXAS (public.billing_plan_tiers)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.billing_plan_tiers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    min_engaged_people INTEGER NOT NULL CHECK (min_engaged_people >= 0),
    max_engaged_people INTEGER,
    monthly_price_cents INTEGER,
    currency TEXT NOT NULL DEFAULT 'BRL',
    is_custom_quote BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    sort_order INTEGER NOT NULL DEFAULT 0,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT billing_plan_tiers_code_check
        CHECK (length(btrim(code)) >= 2 AND length(btrim(code)) <= 64),
    CONSTRAINT billing_plan_tiers_range_check
        CHECK (max_engaged_people IS NULL OR max_engaged_people >= min_engaged_people),
    CONSTRAINT billing_plan_tiers_price_check
        CHECK (
            (is_custom_quote = true AND (monthly_price_cents IS NULL OR monthly_price_cents > 0))
            OR (is_custom_quote = false AND monthly_price_cents IS NOT NULL AND monthly_price_cents > 0)
        )
);

CREATE INDEX IF NOT EXISTS idx_billing_plan_tiers_active_sort
    ON public.billing_plan_tiers (is_active, sort_order, min_engaged_people);

ALTER TABLE public.billing_plan_tiers OWNER TO postgres;
ALTER TABLE public.billing_plan_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_plan_tiers FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.billing_plan_tiers FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "billing_plan_tiers_select_authenticated" ON public.billing_plan_tiers;
CREATE POLICY "billing_plan_tiers_select_authenticated"
    ON public.billing_plan_tiers
    FOR SELECT
    TO authenticated
    USING (is_active = true);

GRANT SELECT ON TABLE public.billing_plan_tiers TO authenticated;
GRANT ALL ON TABLE public.billing_plan_tiers TO service_role;

-- Seed idempotente das 4 faixas oficiais
INSERT INTO public.billing_plan_tiers (
    code,
    name,
    description,
    min_engaged_people,
    max_engaged_people,
    monthly_price_cents,
    currency,
    is_custom_quote,
    is_active,
    sort_order
) VALUES
    (
        'tier_100',
        'Até 100 pessoas engajadas',
        'Plano mensal para igrejas com até 100 pessoas engajadas em pequenos grupos, ministérios ou departamentos.',
        0,
        100,
        7990,
        'BRL',
        false,
        true,
        1
    ),
    (
        'tier_500',
        '101 a 500 pessoas engajadas',
        'Plano mensal para igrejas de 101 a 500 pessoas engajadas.',
        101,
        500,
        9990,
        'BRL',
        false,
        true,
        2
    ),
    (
        'tier_2000',
        '501 a 2.000 pessoas engajadas',
        'Plano mensal para igrejas de 501 a 2.000 pessoas engajadas.',
        501,
        2000,
        13990,
        'BRL',
        false,
        true,
        3
    ),
    (
        'enterprise_custom',
        'Acima de 2.000 pessoas engajadas',
        'Plano sob consulta ou faixa superior configurável para igrejas acima de 2.000 pessoas engajadas.',
        2001,
        NULL,
        NULL,
        'BRL',
        true,
        true,
        4
    )
ON CONFLICT (code) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 2. ASSINATURA E RÉGUA DE ACESSO POR IGREJA (public.church_subscriptions)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.church_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL UNIQUE REFERENCES public.churches(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'trial',
    plan_tier_code TEXT NOT NULL DEFAULT 'tier_100'
        REFERENCES public.billing_plan_tiers(code) ON DELETE RESTRICT,
    custom_monthly_price_cents INTEGER,
    trial_starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    trial_ends_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
    current_period_start TIMESTAMPTZ,
    current_period_end TIMESTAMPTZ,
    past_due_since TIMESTAMPTZ,
    restricted_at TIMESTAMPTZ,
    suspended_at TIMESTAMPTZ,
    engaged_people_snapshot INTEGER NOT NULL DEFAULT 0,
    engaged_people_calculated_at TIMESTAMPTZ,
    payment_provider TEXT NOT NULL DEFAULT 'mercadopago',
    provider_customer_id TEXT,
    provider_subscription_id TEXT,
    payer_document_type TEXT,
    payer_document_last4 TEXT,
    payer_email TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT church_subscriptions_status_check
        CHECK (status IN ('trial', 'active', 'past_due', 'restricted', 'suspended')),
    CONSTRAINT church_subscriptions_custom_price_check
        CHECK (custom_monthly_price_cents IS NULL OR custom_monthly_price_cents > 0),
    CONSTRAINT church_subscriptions_trial_window_check
        CHECK (trial_ends_at >= trial_starts_at),
    CONSTRAINT church_subscriptions_engaged_count_check
        CHECK (engaged_people_snapshot >= 0),
    CONSTRAINT church_subscriptions_provider_check
        CHECK (payment_provider IN ('mercadopago', 'manual')),
    CONSTRAINT church_subscriptions_payer_doc_type_check
        CHECK (payer_document_type IS NULL OR payer_document_type IN ('CPF', 'CNPJ')),
    CONSTRAINT church_subscriptions_payer_doc_last4_check
        CHECK (payer_document_last4 IS NULL OR payer_document_last4 ~ '^[0-9]{4}$')
);

CREATE INDEX IF NOT EXISTS idx_church_subscriptions_status
    ON public.church_subscriptions (status);

CREATE INDEX IF NOT EXISTS idx_church_subscriptions_trial_ends
    ON public.church_subscriptions (trial_ends_at)
    WHERE status = 'trial';

CREATE INDEX IF NOT EXISTS idx_church_subscriptions_period_end
    ON public.church_subscriptions (current_period_end)
    WHERE status IN ('active', 'past_due', 'restricted');

ALTER TABLE public.church_subscriptions OWNER TO postgres;
ALTER TABLE public.church_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.church_subscriptions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.church_subscriptions FROM PUBLIC, anon, authenticated;

-- Somente owner e administrator leem os detalhes completos de cobrança da própria igreja
DROP POLICY IF EXISTS "church_subscriptions_select_admins" ON public.church_subscriptions;
CREATE POLICY "church_subscriptions_select_admins"
    ON public.church_subscriptions
    FOR SELECT
    TO authenticated
    USING (
        public.has_church_role(church_id, ARRAY['owner'::text, 'administrator'::text])
    );

GRANT SELECT ON TABLE public.church_subscriptions TO authenticated;
GRANT ALL ON TABLE public.church_subscriptions TO service_role;

-- ------------------------------------------------------------------------------
-- 3. FATURAS / COBRANÇAS MERCADO PAGO (public.billing_invoices)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.billing_invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    subscription_id UUID NOT NULL REFERENCES public.church_subscriptions(id) ON DELETE CASCADE,
    billing_cycle_start TIMESTAMPTZ NOT NULL,
    billing_cycle_end TIMESTAMPTZ NOT NULL,
    due_at TIMESTAMPTZ NOT NULL,
    engaged_people_count INTEGER NOT NULL DEFAULT 0 CHECK (engaged_people_count >= 0),
    plan_tier_code TEXT NOT NULL REFERENCES public.billing_plan_tiers(code) ON DELETE RESTRICT,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    currency TEXT NOT NULL DEFAULT 'BRL',
    status TEXT NOT NULL DEFAULT 'pending',
    payment_method TEXT,
    payment_provider TEXT NOT NULL DEFAULT 'mercadopago',
    provider_preference_id TEXT,
    provider_payment_id TEXT UNIQUE,
    external_reference TEXT NOT NULL UNIQUE,
    checkout_url TEXT,
    pix_qr_code TEXT,
    pix_qr_code_base64 TEXT,
    pix_expires_at TIMESTAMPTZ,
    paid_at TIMESTAMPTZ,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT billing_invoices_cycle_check
        CHECK (billing_cycle_end >= billing_cycle_start),
    CONSTRAINT billing_invoices_status_check
        CHECK (status IN ('pending', 'paid', 'overdue', 'cancelled', 'refunded', 'failed')),
    CONSTRAINT billing_invoices_payment_method_check
        CHECK (payment_method IS NULL OR payment_method IN ('pix', 'card', 'checkout_pro', 'manual')),
    CONSTRAINT billing_invoices_provider_check
        CHECK (payment_provider IN ('mercadopago', 'manual')),
    CONSTRAINT billing_invoices_paid_at_consistency
        CHECK (status <> 'paid' OR paid_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_billing_invoices_church_created
    ON public.billing_invoices (church_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_billing_invoices_church_status_due
    ON public.billing_invoices (church_id, status, due_at DESC);

CREATE INDEX IF NOT EXISTS idx_billing_invoices_subscription
    ON public.billing_invoices (subscription_id, created_at DESC);

ALTER TABLE public.billing_invoices OWNER TO postgres;
ALTER TABLE public.billing_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_invoices FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.billing_invoices FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "billing_invoices_select_admins" ON public.billing_invoices;
CREATE POLICY "billing_invoices_select_admins"
    ON public.billing_invoices
    FOR SELECT
    TO authenticated
    USING (
        public.has_church_role(church_id, ARRAY['owner'::text, 'administrator'::text])
    );

GRANT SELECT ON TABLE public.billing_invoices TO authenticated;
GRANT ALL ON TABLE public.billing_invoices TO service_role;

-- ------------------------------------------------------------------------------
-- 4. AUDITORIA E IDEMPOTÊNCIA DE WEBHOOKS (public.billing_webhook_events)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.billing_webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider TEXT NOT NULL DEFAULT 'mercadopago',
    provider_event_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    resource_id TEXT,
    church_id UUID REFERENCES public.churches(id) ON DELETE SET NULL,
    invoice_id UUID REFERENCES public.billing_invoices(id) ON DELETE SET NULL,
    signature_valid BOOLEAN NOT NULL DEFAULT false,
    processing_status TEXT NOT NULL DEFAULT 'received',
    error_message TEXT,
    payload_sanitized JSONB NOT NULL DEFAULT '{}'::jsonb,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    processed_at TIMESTAMPTZ,

    CONSTRAINT billing_webhook_events_provider_event_unique
        UNIQUE (provider, provider_event_id),
    CONSTRAINT billing_webhook_events_processing_status_check
        CHECK (processing_status IN ('received', 'processed', 'ignored', 'failed'))
);

CREATE INDEX IF NOT EXISTS idx_billing_webhook_events_church_received
    ON public.billing_webhook_events (church_id, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_billing_webhook_events_resource
    ON public.billing_webhook_events (provider, resource_id);

ALTER TABLE public.billing_webhook_events OWNER TO postgres;
ALTER TABLE public.billing_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_webhook_events FORCE ROW LEVEL SECURITY;

-- Acesso estritamente server-side via service_role (zero exposição a anon/authenticated)
REVOKE ALL ON TABLE public.billing_webhook_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.billing_webhook_events TO service_role;

-- ------------------------------------------------------------------------------
-- 5. TRIGGERS DE UPDATED_AT E INICIALIZAÇÃO AUTOMÁTICA DO TRIAL DE 30 DIAS
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_billing_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at := pg_catalog.now();
    RETURN NEW;
END;
$$;

ALTER FUNCTION public.sync_billing_updated_at() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.sync_billing_updated_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_billing_plan_tiers_updated_at ON public.billing_plan_tiers;
CREATE TRIGGER trg_billing_plan_tiers_updated_at
    BEFORE UPDATE ON public.billing_plan_tiers
    FOR EACH ROW EXECUTE FUNCTION public.sync_billing_updated_at();

DROP TRIGGER IF EXISTS trg_church_subscriptions_updated_at ON public.church_subscriptions;
CREATE TRIGGER trg_church_subscriptions_updated_at
    BEFORE UPDATE ON public.church_subscriptions
    FOR EACH ROW EXECUTE FUNCTION public.sync_billing_updated_at();

DROP TRIGGER IF EXISTS trg_billing_invoices_updated_at ON public.billing_invoices;
CREATE TRIGGER trg_billing_invoices_updated_at
    BEFORE UPDATE ON public.billing_invoices
    FOR EACH ROW EXECUTE FUNCTION public.sync_billing_updated_at();

-- Trigger aditivo: toda igreja criada (self-service ou operador) recebe trial de 30 dias
CREATE OR REPLACE FUNCTION public.init_church_subscription_on_church_create()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_start TIMESTAMPTZ := COALESCE(NEW.created_at, pg_catalog.now());
BEGIN
    INSERT INTO public.church_subscriptions (
        church_id,
        status,
        plan_tier_code,
        trial_starts_at,
        trial_ends_at
    ) VALUES (
        NEW.id,
        'trial',
        'tier_100',
        v_start,
        v_start + interval '30 days'
    )
    ON CONFLICT (church_id) DO NOTHING;

    RETURN NEW;
END;
$$;

ALTER FUNCTION public.init_church_subscription_on_church_create() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.init_church_subscription_on_church_create() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_churches_init_subscription ON public.churches;
CREATE TRIGGER trg_churches_init_subscription
    AFTER INSERT ON public.churches
    FOR EACH ROW EXECUTE FUNCTION public.init_church_subscription_on_church_create();

-- Backfill idempotente para igrejas já existentes: 30 dias grátis a partir da ativação
-- da monetização (evitando que igrejas piloto criadas anteriormente nasçam expiradas)
INSERT INTO public.church_subscriptions (
    church_id,
    status,
    plan_tier_code,
    trial_starts_at,
    trial_ends_at
)
SELECT
    c.id,
    'trial',
    'tier_100',
    now(),
    now() + interval '30 days'
FROM public.churches c
ON CONFLICT (church_id) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 6. CÁLCULO CANÔNICO DE PESSOAS ENGAJADAS POR IGREJA (COUNT DISTINCT)
--    Considera pessoas ativas da própria igreja vinculadas em:
--      - Pequenos Grupos (public.lifes ativos + public.life_members e líderes ativos)
--      - Ministérios / Departamentos (public.ministries ativos + public.ministry_memberships ativos)
--    Obs.: Não confia em church_id enviado sem validação de membership quando
--    chamado por usuário autenticado.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_church_engaged_people_count(
    target_church_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_is_service BOOLEAN;
    v_count INTEGER := 0;
BEGIN
    IF target_church_id IS NULL THEN
        RAISE EXCEPTION 'church_id é obrigatório.' USING ERRCODE = '22023';
    END IF;

    v_is_service := (
        COALESCE(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
        OR CURRENT_USER IN ('service_role', 'postgres', 'supabase_admin')
    );

    IF NOT v_is_service THEN
        IF NOT public.has_active_church_membership(target_church_id) THEN
            RAISE EXCEPTION 'Permissão negada para consultar engajamento desta igreja.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    WITH engaged_ids AS (
        -- Participantes em Pequenos Grupos / Lifes ativos
        SELECT lm.person_id
        FROM public.life_members lm
        JOIN public.lifes l
          ON l.id = lm.life_id
        WHERE l.church_id = target_church_id
          AND l.is_active = true
          AND lm.person_id IS NOT NULL

        UNION

        -- Líder principal em Pequenos Grupos / Lifes ativos
        SELECT l.leader_person_id AS person_id
        FROM public.lifes l
        WHERE l.church_id = target_church_id
          AND l.is_active = true
          AND l.leader_person_id IS NOT NULL

        UNION

        -- Co-líder / auxiliar em Pequenos Grupos / Lifes ativos
        SELECT l.co_leader_person_id AS person_id
        FROM public.lifes l
        WHERE l.church_id = target_church_id
          AND l.is_active = true
          AND l.co_leader_person_id IS NOT NULL

        UNION

        -- Vínculos ativos em Ministérios / Departamentos ativos
        SELECT mm.person_id
        FROM public.ministry_memberships mm
        JOIN public.ministries m
          ON m.id = mm.ministry_id
         AND m.church_id = mm.church_id
        WHERE mm.church_id = target_church_id
          AND mm.status = 'active'
          AND m.is_active = true
          AND mm.person_id IS NOT NULL
    )
    SELECT pg_catalog.count(DISTINCT p.id)::INTEGER
    INTO v_count
    FROM engaged_ids e
    JOIN public.people p
      ON p.id = e.person_id
     AND p.church_id = target_church_id
    WHERE p.situation NOT IN ('inactive', 'archived');

    RETURN COALESCE(v_count, 0);
END;
$$;

ALTER FUNCTION public.get_church_engaged_people_count(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_church_engaged_people_count(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_church_engaged_people_count(UUID) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 7. LEITURA MÍNIMA DE ESTADO DE ACESSO PARA GUARDS DE UI/API (SEM VAZAR PII)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_church_billing_access_state(
    target_church_id UUID
)
RETURNS TABLE (
    church_id UUID,
    status TEXT,
    plan_tier_code TEXT,
    trial_starts_at TIMESTAMPTZ,
    trial_ends_at TIMESTAMPTZ,
    current_period_end TIMESTAMPTZ,
    past_due_since TIMESTAMPTZ,
    restricted_at TIMESTAMPTZ,
    suspended_at TIMESTAMPTZ,
    engaged_people_snapshot INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_is_service BOOLEAN;
BEGIN
    IF target_church_id IS NULL THEN
        RAISE EXCEPTION 'church_id é obrigatório.' USING ERRCODE = '22023';
    END IF;

    v_is_service := (
        COALESCE(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
        OR CURRENT_USER IN ('service_role', 'postgres', 'supabase_admin')
    );

    IF NOT v_is_service THEN
        IF NOT public.has_active_church_membership(target_church_id) THEN
            RAISE EXCEPTION 'Permissão negada para consultar assinatura desta igreja.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    RETURN QUERY
    SELECT
        cs.church_id,
        cs.status,
        cs.plan_tier_code,
        cs.trial_starts_at,
        cs.trial_ends_at,
        cs.current_period_end,
        cs.past_due_since,
        cs.restricted_at,
        cs.suspended_at,
        cs.engaged_people_snapshot
    FROM public.church_subscriptions cs
    WHERE cs.church_id = target_church_id
    LIMIT 1;
END;
$$;

ALTER FUNCTION public.get_church_billing_access_state(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_church_billing_access_state(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_church_billing_access_state(UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
