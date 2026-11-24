-- ==============================================================================
-- MIGRAÇÃO: 202611210009_church_financial_core.sql
-- FASE 14 — Módulo Financeiro da Igreja (Isolado e Estritamente Restrito)
-- OBJETIVO:
--   1. Criar public.financial_categories, public.financial_cost_centers e
--      public.financial_transactions com isolamento por church_id.
--   2. Função helper public.has_church_financial_access(uuid) restrita a
--      owner, administrator ou vínculo ativo com metadata->>'financial_access' = 'true'.
--      (Nunca visível para líderes comuns, cuidadores, discipuladores ou membros.)
--   3. Ativar RLS estrita em todas as tabelas financeiras.
-- ==============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. FUNÇÃO DE AUTORIZAÇÃO FINANCEIRA ISOLADA POR IGREJA
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_church_financial_access(target_church_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.church_memberships cm
        JOIN public.user_profiles up
          ON up.auth_user_id = cm.auth_user_id
         AND up.status = 'active'
        WHERE cm.auth_user_id = auth.uid()
          AND cm.church_id = target_church_id
          AND cm.status = 'active'
          AND cm.accepted_at IS NOT NULL
          AND (
              cm.role IN ('owner', 'administrator')
              OR coalesce(cm.metadata->>'financial_access', 'false') = 'true'
          )
    );
$$;

REVOKE ALL ON FUNCTION public.has_church_financial_access(UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.has_church_financial_access(UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.has_church_financial_access(UUID) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. CATEGORIAS FINANCEIRAS (public.financial_categories)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_financial_categories_church_name_type
    ON public.financial_categories(church_id, lower(name), type);
CREATE INDEX IF NOT EXISTS idx_financial_categories_church
    ON public.financial_categories(church_id);

ALTER TABLE public.financial_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "financial_categories_isolation" ON public.financial_categories;
CREATE POLICY "financial_categories_isolation" ON public.financial_categories
    FOR ALL TO authenticated
    USING (public.has_church_financial_access(church_id))
    WITH CHECK (public.has_church_financial_access(church_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.financial_categories TO authenticated;
GRANT ALL ON TABLE public.financial_categories TO service_role;

-- -----------------------------------------------------------------------------
-- 3. CENTROS DE CUSTO (public.financial_cost_centers)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_cost_centers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_financial_cost_centers_church_name
    ON public.financial_cost_centers(church_id, lower(name));
CREATE INDEX IF NOT EXISTS idx_financial_cost_centers_church
    ON public.financial_cost_centers(church_id);

ALTER TABLE public.financial_cost_centers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "financial_cost_centers_isolation" ON public.financial_cost_centers;
CREATE POLICY "financial_cost_centers_isolation" ON public.financial_cost_centers
    FOR ALL TO authenticated
    USING (public.has_church_financial_access(church_id))
    WITH CHECK (public.has_church_financial_access(church_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.financial_cost_centers TO authenticated;
GRANT ALL ON TABLE public.financial_cost_centers TO service_role;

-- -----------------------------------------------------------------------------
-- 4. LANÇAMENTOS FINANCEIROS (public.financial_transactions)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
    category_id UUID REFERENCES public.financial_categories(id) ON DELETE SET NULL,
    cost_center_id UUID REFERENCES public.financial_cost_centers(id) ON DELETE SET NULL,
    amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
    transaction_date DATE NOT NULL DEFAULT CURRENT_DATE,
    description TEXT NOT NULL,
    payment_method TEXT NOT NULL DEFAULT 'pix' CHECK (payment_method IN ('pix', 'cash', 'card', 'transfer', 'boleto', 'other')),
    status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('pending', 'paid', 'cancelled')),
    created_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_financial_transactions_church_date
    ON public.financial_transactions(church_id, transaction_date DESC);
CREATE INDEX IF NOT EXISTS idx_financial_transactions_status
    ON public.financial_transactions(church_id, status);

ALTER TABLE public.financial_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "financial_transactions_isolation" ON public.financial_transactions;
CREATE POLICY "financial_transactions_isolation" ON public.financial_transactions
    FOR ALL TO authenticated
    USING (public.has_church_financial_access(church_id))
    WITH CHECK (public.has_church_financial_access(church_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.financial_transactions TO authenticated;
GRANT ALL ON TABLE public.financial_transactions TO service_role;

COMMIT;
