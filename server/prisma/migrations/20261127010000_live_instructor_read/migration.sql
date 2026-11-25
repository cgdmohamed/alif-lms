-- Platform instructors teach across schools and have no school membership, so
-- the tenant policy alone cannot expose their own sessions to them under RLS.
-- Other policies (tenant isolation and visibleSchoolIds) continue to apply.
DROP POLICY IF EXISTS live_instructor_read ON "LiveSession";
CREATE POLICY live_instructor_read ON "LiveSession" FOR SELECT
  USING ("instructorId" = app_current_user_id());
