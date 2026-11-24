-- ==============================================================================
-- Proposta de Migração: 202610190004_courses_and_leadership.sql
-- Módulo: Cursos e Formação de Líderes
-- Autor: Antigravity / Meu Chamado
-- Status: PROPOSTO PARA HOMOLOGAÇÃO SUPERVISIONADA (NÃO APLICADO REMOTAMENTE)
-- ==============================================================================

BEGIN;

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
    status TEXT NOT NULL DEFAULT 'enrolled', -- 'enrolled', 'in_progress', 'completed', 'dropped'
    completed_at TIMESTAMPTZ,
    grade NUMERIC(4,2),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT course_enrollments_unique UNIQUE (course_id, person_id)
);

CREATE INDEX IF NOT EXISTS idx_courses_church ON public.courses(church_id);
CREATE INDEX IF NOT EXISTS idx_course_enrollments_person ON public.course_enrollments(person_id);

ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_enrollments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "courses_select_isolation" ON public.courses;
CREATE POLICY "courses_select_isolation" ON public.courses
    FOR SELECT TO authenticated
    USING (
        church_id IN (
            SELECT church_id FROM public.church_memberships
            WHERE auth_user_id = auth.uid() AND status = 'active'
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
              AND role IN ('owner', 'administrator', 'pastor', 'leader')
        )
    );

DROP POLICY IF EXISTS "course_modules_select_isolation" ON public.course_modules;
CREATE POLICY "course_modules_select_isolation" ON public.course_modules
    FOR SELECT TO authenticated
    USING (
        course_id IN (SELECT id FROM public.courses)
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
            SELECT id FROM public.courses
            WHERE church_id IN (
                SELECT church_id FROM public.church_memberships
                WHERE auth_user_id = auth.uid() 
                  AND status = 'active'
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

COMMIT;
