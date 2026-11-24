-- ==============================================================================
-- ROLLBACK: 202611210007_life_meetings_attendance_and_multiplication_rollback.sql
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.multiply_life_group(UUID, TEXT, UUID, TEXT, TEXT, TEXT, UUID[]);
DROP FUNCTION IF EXISTS public.record_life_meeting_with_attendance(UUID, DATE, TEXT, TEXT, INTEGER, JSONB);

DROP TABLE IF EXISTS public.life_meeting_attendances;
DROP TABLE IF EXISTS public.life_meetings;

ALTER TABLE public.lifes
    DROP COLUMN IF EXISTS multiplied_at,
    DROP COLUMN IF EXISTS parent_life_id;

DELETE FROM public.journey_event_types
WHERE church_id IS NULL
  AND internal_key IN ('life_meeting_recorded', 'life_multiplied');

COMMIT;
