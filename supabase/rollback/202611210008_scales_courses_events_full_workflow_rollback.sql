-- ==============================================================================
-- ROLLBACK: 202611210008_scales_courses_events_full_workflow_rollback.sql
-- ==============================================================================

BEGIN;

ALTER TABLE public.event_registrations
    DROP COLUMN IF EXISTS checked_in_by_user_id,
    DROP COLUMN IF EXISTS guardian_name,
    DROP COLUMN IF EXISTS is_child,
    DROP COLUMN IF EXISTS is_visitor;

ALTER TABLE public.events
    DROP COLUMN IF EXISTS allows_visitor_checkin,
    DROP COLUMN IF EXISTS event_type;

ALTER TABLE public.course_enrollments
    DROP CONSTRAINT IF EXISTS course_enrollments_progress_check,
    DROP COLUMN IF EXISTS updated_at,
    DROP COLUMN IF EXISTS progress_percent,
    DROP COLUMN IF EXISTS completed_module_ids;

ALTER TABLE public.courses
    DROP COLUMN IF EXISTS target_role,
    DROP COLUMN IF EXISTS category;

DROP POLICY IF EXISTS "course_modules_modify_isolation" ON public.course_modules;

ALTER TABLE public.scale_assignments
    DROP CONSTRAINT IF EXISTS scale_assignments_confirmation_status_check,
    DROP COLUMN IF EXISTS confirmed_at,
    DROP COLUMN IF EXISTS substituted_by_person_id,
    DROP COLUMN IF EXISTS confirmation_status,
    DROP COLUMN IF EXISTS church_id;

COMMIT;
