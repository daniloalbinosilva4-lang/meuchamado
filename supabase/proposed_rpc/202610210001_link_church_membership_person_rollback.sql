-- ==============================================================================
-- ROLLBACK: 202610210001_link_church_membership_person_rollback.sql
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS "public"."link_church_membership_person"("uuid", "uuid");
DROP INDEX IF EXISTS "public"."idx_church_memberships_unique_active_person";

COMMIT;
