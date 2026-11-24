-- ==============================================================================
-- MIGRAÇÃO: 202611210008_scales_courses_events_full_workflow.sql
-- FASES 6, 7 E 8 — Escalas Ministeriais, Cursos & Formação, Eventos & Check-in
-- OBJETIVO:
--   1. Consolidar/promover public.ministry_scales e public.scale_assignments
--      com confirmation_status ('pending','confirmed','declined','substituted') e RLS.
--   2. Consolidar/promover public.courses, public.course_modules e
--      public.course_enrollments (progresso granular + conclusão) com RLS.
--   3. Consolidar/promover public.events e public.event_registrations
--      (check-in rápido + suporte a visitantes e check-in infantil) com RLS.
-- ==============================================================================

BEGIN;

-- =============================================================================
-- 1. ESCALAS MINISTERIAIS (ministry_scales & scale_assignments)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.ministry_scales (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    ministry_id UUID NOT NULL REFERENCES public.ministries(id) ON DELETE CASCADE,
    event_name TEXT NOT NULL,
    event_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    status TEXT NOT NULL DEFAULT 'published',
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
    status TEXT NOT NULL DEFAULT 'pending',
    confirmation_status TEXT NOT NULL DEFAULT 'pending',
    substituted_by_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    confirmed_at TIMESTAMPTZ NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT scale_assignments_unique_assignment UNIQUE (scale_id, person_id, role_name)
);

ALTER TABLE public.scale_assignments
    ADD COLUMN IF NOT EXISTS church_id UUID REFERENCES public.churches(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS confirmation_status TEXT NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS substituted_by_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ NULL;

UPDATE public.scale_assignments sa
SET church_id = ms.church_id
FROM public.ministry_scales ms
WHERE sa.scale_id = ms.id
  AND sa.church_id IS NULL;

UPDATE public.scale_assignments
SET confirmation_status = CASE
    WHEN status IN ('pending', 'confirmed', 'declined', 'substituted') THEN status
    WHEN status = 'assigned' THEN 'pending'
    ELSE 'pending'
END
WHERE confirmation_status NOT IN ('pending', 'confirmed', 'declined', 'substituted')
   OR (confirmation_status = 'pending' AND status IN ('confirmed', 'declined', 'substituted'));

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'scale_assignments_confirmation_status_check'
    ) THEN
        ALTER TABLE public.scale_assignments
            ADD CONSTRAINT scale_assignments_confirmation_status_check
            CHECK (confirmation_status IN ('pending', 'confirmed', 'declined', 'substituted'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_scales_church_date ON public.ministry_scales(church_id, event_date);
CREATE INDEX IF NOT EXISTS idx_scales_ministry_id ON public.ministry_scales(ministry_id);
CREATE INDEX IF NOT EXISTS idx_scale_assignments_scale_id ON public.scale_assignments(scale_id);
CREATE INDEX IF NOT EXISTS idx_scale_assignments_person_id ON public.scale_assignments(person_id);
CREATE INDEX IF NOT EXISTS idx_scale_assignments_church_id ON public.scale_assignments(church_id);

ALTER TABLE public.ministry_scales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scale_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ministry_scales_select_isolation" ON public.ministry_scales;
CREATE POLICY "ministry_scales_select_isolation" ON public.ministry_scales
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active' AND accepted_at IS NOT NULL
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
              AND accepted_at IS NOT NULL
              AND role IN ('owner', 'administrator', 'pastor', 'ministry_leader', 'leader')
        )
    )
    WITH CHECK (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND accepted_at IS NOT NULL
              AND role IN ('owner', 'administrator', 'pastor', 'ministry_leader', 'leader')
        )
    );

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
            SELECT ms.id FROM public.ministry_scales ms
            WHERE ms.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'ministry_leader', 'leader')
            )
        )
    )
    WITH CHECK (
        scale_id IN (
            SELECT ms.id FROM public.ministry_scales ms
            WHERE ms.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'ministry_leader', 'leader')
            )
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ministry_scales TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.scale_assignments TO authenticated;
GRANT ALL ON TABLE public.ministry_scales TO service_role;
GRANT ALL ON TABLE public.scale_assignments TO service_role;

-- =============================================================================
-- 2. CURSOS & FORMAÇÃO DE LÍDERES (courses, course_modules, course_enrollments)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.courses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    church_id UUID NOT NULL REFERENCES public.churches(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    instructor_person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    workload_hours INTEGER DEFAULT 4,
    is_active BOOLEAN NOT NULL DEFAULT true,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.courses
    ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'leadership',
    ADD COLUMN IF NOT EXISTS target_role TEXT NOT NULL DEFAULT 'leader';

CREATE TABLE IF NOT EXISTS public.course_modules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    order_index INTEGER NOT NULL DEFAULT 1,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.course_enrollments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'enrolled',
    completed_at TIMESTAMPTZ,
    grade NUMERIC(4,2),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT course_enrollments_unique UNIQUE (course_id, person_id)
);

ALTER TABLE public.course_enrollments
    ADD COLUMN IF NOT EXISTS completed_module_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
    ADD COLUMN IF NOT EXISTS progress_percent INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'course_enrollments_progress_check'
    ) THEN
        ALTER TABLE public.course_enrollments
            ADD CONSTRAINT course_enrollments_progress_check
            CHECK (progress_percent >= 0 AND progress_percent <= 100);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_courses_church ON public.courses(church_id);
CREATE INDEX IF NOT EXISTS idx_course_modules_course ON public.course_modules(course_id, order_index);
CREATE INDEX IF NOT EXISTS idx_course_enrollments_person ON public.course_enrollments(person_id);
CREATE INDEX IF NOT EXISTS idx_course_enrollments_course ON public.course_enrollments(course_id);

ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_enrollments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "courses_select_isolation" ON public.courses;
CREATE POLICY "courses_select_isolation" ON public.courses
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active' AND accepted_at IS NOT NULL
        )
    );

DROP POLICY IF EXISTS "courses_modify_isolation" ON public.courses;
CREATE POLICY "courses_modify_isolation" ON public.courses
    FOR ALL TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND accepted_at IS NOT NULL
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    )
    WITH CHECK (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND accepted_at IS NOT NULL
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

DROP POLICY IF EXISTS "course_modules_select_isolation" ON public.course_modules;
CREATE POLICY "course_modules_select_isolation" ON public.course_modules
    FOR SELECT TO authenticated
    USING (
        course_id IN (SELECT id FROM public.courses)
    );

DROP POLICY IF EXISTS "course_modules_modify_isolation" ON public.course_modules;
CREATE POLICY "course_modules_modify_isolation" ON public.course_modules
    FOR ALL TO authenticated
    USING (
        course_id IN (
            SELECT c.id FROM public.courses c
            WHERE c.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    )
    WITH CHECK (
        course_id IN (
            SELECT c.id FROM public.courses c
            WHERE c.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    );

DROP POLICY IF EXISTS "course_enrollments_select_isolation" ON public.course_enrollments;
CREATE POLICY "course_enrollments_select_isolation" ON public.course_enrollments
    FOR SELECT TO authenticated
    USING (
        course_id IN (SELECT id FROM public.courses)
    );

DROP POLICY IF EXISTS "course_enrollments_modify_isolation" ON public.course_enrollments;
CREATE POLICY "course_enrollments_modify_isolation" ON public.course_enrollments
    FOR ALL TO authenticated
    USING (
        course_id IN (
            SELECT c.id FROM public.courses c
            WHERE c.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    )
    WITH CHECK (
        course_id IN (
            SELECT c.id FROM public.courses c
            WHERE c.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.courses TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.course_modules TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.course_enrollments TO authenticated;
GRANT ALL ON TABLE public.courses TO service_role;
GRANT ALL ON TABLE public.course_modules TO service_role;
GRANT ALL ON TABLE public.course_enrollments TO service_role;

-- =============================================================================
-- 3. EVENTOS & CHECK-IN RÁPIDO (events & event_registrations)
-- =============================================================================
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
    is_published BOOLEAN NOT NULL DEFAULT true,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.events
    ADD COLUMN IF NOT EXISTS event_type TEXT NOT NULL DEFAULT 'general',
    ADD COLUMN IF NOT EXISTS allows_visitor_checkin BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.event_registrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    person_id UUID REFERENCES public.people(id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    status TEXT NOT NULL DEFAULT 'confirmed',
    checked_in_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT event_registrations_unique_person UNIQUE (event_id, person_id)
);

ALTER TABLE public.event_registrations
    ADD COLUMN IF NOT EXISTS is_visitor BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS is_child BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS guardian_name TEXT,
    ADD COLUMN IF NOT EXISTS checked_in_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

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
            WHERE auth_user_id = auth.uid() AND status = 'active' AND accepted_at IS NOT NULL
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
              AND accepted_at IS NOT NULL
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    )
    WITH CHECK (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid()
              AND status = 'active'
              AND accepted_at IS NOT NULL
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
            SELECT ev.id FROM public.events ev
            WHERE ev.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    )
    WITH CHECK (
        event_id IN (
            SELECT ev.id FROM public.events ev
            WHERE ev.church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid()
                  AND status = 'active'
                  AND accepted_at IS NOT NULL
                  AND role IN ('owner', 'administrator', 'pastor', 'leader')
            )
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.event_registrations TO authenticated;
GRANT ALL ON TABLE public.events TO service_role;
GRANT ALL ON TABLE public.event_registrations TO service_role;

COMMIT;
