-- Rollback for 202611250001_life_second_leader_support.sql
BEGIN;

DROP FUNCTION IF EXISTS public.set_life_secondary_leader(UUID, UUID, UUID, UUID);
DROP INDEX IF EXISTS public.idx_lifes_secondary_leader_id;
ALTER TABLE public.lifes DROP COLUMN IF EXISTS secondary_leader_person_id;

COMMIT;
