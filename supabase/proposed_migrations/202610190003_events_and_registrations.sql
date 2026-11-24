-- ==============================================================================
-- Proposta de Migração: 202610190003_events_and_registrations.sql
-- Módulo: Eventos e Inscrições
-- Autor: Antigravity / Meu Chamado
-- Status: PROPOSTO PARA HOMOLOGAÇÃO SUPERVISIONADA (NÃO APLICADO REMOTAMENTE)
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    event_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME,
    location TEXT,
    max_capacity INTEGER,
    requires_registration BOOLEAN NOT NULL DEFAULT true,
    is_published BOOLEAN NOT NULL DEFAULT false,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.event_registrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    status TEXT NOT NULL DEFAULT 'confirmed', -- 'confirmed', 'waitlist', 'checked_in', 'cancelled'
    checked_in_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT event_registrations_unique_person UNIQUE (event_id, person_id)
);

CREATE INDEX IF NOT EXISTS idx_events_church_date ON public.events(church_id, event_date);
CREATE INDEX IF NOT EXISTS idx_event_registrations_event ON public.event_registrations(event_id);

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "events_select_isolation" ON public.events;
CREATE POLICY "events_select_isolation" ON public.events
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
        )
    );

DROP POLICY IF EXISTS "events_modify_isolation" ON public.events;
CREATE POLICY "events_modify_isolation" ON public.events
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() 
              AND status = 'active'
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

DROP POLICY IF EXISTS "event_registrations_select_isolation" ON public.event_registrations;
CREATE POLICY "event_registrations_select_isolation" ON public.event_registrations
    FOR SELECT TO authenticated
    USING (
        event_id IN (SELECT id FROM public.events)
    );

DROP POLICY IF EXISTS "event_registrations_modify_isolation" ON public.event_registrations;
CREATE POLICY "event_registrations_modify_isolation" ON public.event_registrations
    FOR ALL TO authenticated
    USING (
        event_id IN (
            SELECT id FROM public.events
            WHERE church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid() 
                  AND status = 'active'
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.event_registrations TO authenticated;
GRANT ALL ON TABLE public.events TO service_role;
GRANT ALL ON TABLE public.event_registrations TO service_role;

COMMIT;
