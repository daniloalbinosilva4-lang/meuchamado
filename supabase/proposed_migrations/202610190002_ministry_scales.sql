-- ==============================================================================
-- Proposta de Migração: 202610190002_ministry_scales.sql
-- Módulo: Escalas Ministeriais e Alocações
-- Autor: Antigravity / Meu Chamado
-- Status: PROPOSTO PARA HOMOLOGAÇÃO SUPERVISIONADA (NÃO APLICADO REMOTAMENTE)
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.ministry_scales (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    ministry_id UUID NOT NULL REFERENCES public.ministries(id) ON DELETE CASCADE,
    event_name TEXT NOT NULL,
    event_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft', -- 'draft', 'published', 'canceled'
    notes TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.scale_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scale_id UUID NOT NULL REFERENCES public.ministry_scales(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    role_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'assigned', -- 'assigned', 'confirmed', 'declined'
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT scale_assignments_unique_assignment UNIQUE (scale_id, person_id, role_name)
);

-- Índices
CREATE INDEX IF NOT EXISTS idx_scales_church_date ON public.ministry_scales(church_id, event_date);
CREATE INDEX IF NOT EXISTS idx_scales_ministry_id ON public.ministry_scales(ministry_id);
CREATE INDEX IF NOT EXISTS idx_scale_assignments_scale_id ON public.scale_assignments(scale_id);
CREATE INDEX IF NOT EXISTS idx_scale_assignments_person_id ON public.scale_assignments(person_id);

-- Ativação de RLS
ALTER TABLE public.ministry_scales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scale_assignments ENABLE ROW LEVEL SECURITY;

-- Políticas RLS para Escalas
DROP POLICY IF EXISTS "ministry_scales_select_isolation" ON public.ministry_scales;
CREATE POLICY "ministry_scales_select_isolation" ON public.ministry_scales
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

DROP POLICY IF EXISTS "ministry_scales_modify_isolation" ON public.ministry_scales;
CREATE POLICY "ministry_scales_modify_isolation" ON public.ministry_scales
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() 
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'ministry_leader', 'leader')
        )
    );

-- Políticas RLS para Alocações de Escala
DROP POLICY IF EXISTS "scale_assignments_select_isolation" ON public.scale_assignments;
CREATE POLICY "scale_assignments_select_isolation" ON public.scale_assignments
    FOR SELECT TO authenticated
    USING (
        scale_id IN (SELECT id FROM public.ministry_scales)
    );

DROP POLICY IF EXISTS "scale_assignments_modify_isolation" ON public.scale_assignments;
CREATE POLICY "scale_assignments_modify_isolation" ON public.scale_assignments
    FOR ALL TO authenticated
    USING (
        scale_id IN (
            SELECT id FROM public.ministry_scales
            WHERE church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid() 
                  AND status = 'active'
                  AND role IN ('owner', 'administrator', 'pastor', 'ministry_leader', 'leader')
            )
        )
    );

-- Permissões
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ministry_scales TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.scale_assignments TO authenticated;
GRANT ALL ON TABLE public.ministry_scales TO service_role;
GRANT ALL ON TABLE public.scale_assignments TO service_role;

COMMIT;
