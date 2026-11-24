-- ==============================================================================
-- Proposta de Migração: 202610190001_lifes_and_members.sql
-- Módulo: Lifes e Células (Pequenos Grupos)
-- Autor: Antigravity / Meu Chamado
-- Status: PROPOSTO PARA HOMOLOGAÇÃO SUPERVISIONADA (NÃO APLICADO REMOTAMENTE)
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.lifes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    leader_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    co_leader_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    host_name TEXT,
    address TEXT,
    neighborhood TEXT,
    meeting_day TEXT,
    meeting_time TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.life_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    life_id UUID NOT NULL REFERENCES public.lifes(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member', -- 'leader', 'co_leader', 'host', 'member', 'visitor'
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT life_members_life_person_unique UNIQUE (life_id, person_id)
);

-- Índices de desempenho e isolamento
CREATE INDEX IF NOT EXISTS idx_lifes_church_id ON public.lifes(church_id);
CREATE INDEX IF NOT EXISTS idx_lifes_leader_id ON public.lifes(leader_person_id);
CREATE INDEX IF NOT EXISTS idx_life_members_life_id ON public.life_members(life_id);
CREATE INDEX IF NOT EXISTS idx_life_members_person_id ON public.life_members(person_id);

-- Ativação de RLS
ALTER TABLE public.lifes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.life_members ENABLE ROW LEVEL SECURITY;

-- Políticas de RLS para Lifes
DROP POLICY IF EXISTS "lifes_select_isolation" ON public.lifes;
CREATE POLICY "lifes_select_isolation" ON public.lifes
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

DROP POLICY IF EXISTS "lifes_modify_isolation" ON public.lifes;
CREATE POLICY "lifes_modify_isolation" ON public.lifes
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() 
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

-- Políticas de RLS para Membros de Lifes
DROP POLICY IF EXISTS "life_members_select_isolation" ON public.life_members;
CREATE POLICY "life_members_select_isolation" ON public.life_members
    FOR SELECT TO authenticated
    USING (
        life_id IN (SELECT id FROM public.lifes)
    );

DROP POLICY IF EXISTS "life_members_modify_isolation" ON public.life_members;
CREATE POLICY "life_members_modify_isolation" ON public.life_members
    FOR ALL TO authenticated
    USING (
        life_id IN (
            SELECT id FROM public.lifes
            WHERE church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid() 
                  AND status = 'active'
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    );

-- Permissões de roles do Supabase
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.lifes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.life_members TO authenticated;
GRANT ALL ON TABLE public.lifes TO service_role;
GRANT ALL ON TABLE public.life_members TO service_role;

COMMIT;
