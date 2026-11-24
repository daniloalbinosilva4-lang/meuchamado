-- ==============================================================================
-- ROLLBACK: 202611210012_life_attendance_worship_and_ministry_criteria_rollback.sql
-- Reverte critérios de jornada em ministries, life_worship_songs e validação de presenças.
-- ==============================================================================

BEGIN;

ALTER TABLE public.ministries
    DROP COLUMN IF EXISTS journey_criteria;

DROP POLICY IF EXISTS "life_worship_songs_modify_leader_isolation" ON public.life_worship_songs;
DROP POLICY IF EXISTS "life_worship_songs_insert_isolation" ON public.life_worship_songs;
DROP POLICY IF EXISTS "life_worship_songs_select_isolation" ON public.life_worship_songs;
DROP INDEX IF EXISTS public.idx_life_worship_songs_church_life;
DROP TABLE IF EXISTS public.life_worship_songs;

DROP FUNCTION IF EXISTS public.validate_life_meeting_attendances(UUID, UUID[], TEXT);
DROP FUNCTION IF EXISTS public.mark_life_meeting_attendance(UUID, BOOLEAN, TEXT);

DROP POLICY IF EXISTS "life_meeting_attendances_member_self_update" ON public.life_meeting_attendances;
DROP POLICY IF EXISTS "life_meeting_attendances_member_self_mark" ON public.life_meeting_attendances;

ALTER TABLE public.life_meeting_attendances
    DROP CONSTRAINT IF EXISTS life_meeting_attendances_status_check;

ALTER TABLE public.life_meeting_attendances
    DROP COLUMN IF EXISTS updated_at,
    DROP COLUMN IF EXISTS validated_at,
    DROP COLUMN IF EXISTS validated_by_person_id,
    DROP COLUMN IF EXISTS marked_by_auth_user_id,
    DROP COLUMN IF EXISTS attendance_status;

COMMIT;
