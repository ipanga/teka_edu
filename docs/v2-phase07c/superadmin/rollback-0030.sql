-- TEKA V2 Phase 07-C: emergency down script for migration 0030 (local Superadmin console). Disposable / local databases
-- only; production never received 0030. Run as teka_migrator. Removes exactly what 0030 added, and its journal row.
-- The review records (teka_superadmin.media_review_event) are DROPPED with the schema: export them first if they matter
-- (their audit_event rows stay: audit_event is append-only).
BEGIN;
DROP POLICY household_superadmin_aggregate ON public.household;
DROP POLICY household_membership_superadmin_aggregate ON public.household_membership;
DROP POLICY child_profile_superadmin_aggregate ON public.child_profile;
DROP POLICY child_enrollment_superadmin_aggregate ON public.child_enrollment;
DROP POLICY child_grade_enrollment_superadmin_aggregate ON teka_v2.child_grade_enrollment;
DROP SCHEMA teka_superadmin CASCADE;
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797400000000;
COMMIT;
