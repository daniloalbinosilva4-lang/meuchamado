-- ==============================================================================
-- ROLLBACK: 202611210003_discipleship_meetings_and_visibility_rollback.sql
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.record_discipleship_meeting(
    UUID, UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, BOOLEAN, TEXT, TIMESTAMPTZ, UUID
);

DELETE FROM public.journey_event_types
WHERE internal_key = 'discipleship_meeting' AND church_id IS NULL;

COMMIT;
