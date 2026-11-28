-- PR-0 security hardening.
-- School role is exposed as transaction-local DB context for the future static
-- permission matrix. It is intentionally not referenced by any policy yet.
CREATE OR REPLACE FUNCTION app_current_school_role() RETURNS "MembershipRole"
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.current_school_role', true), '')::"MembershipRole"
$$;

-- Course categories are a global catalogue, not school-owned records. Any
-- authenticated caller may read them; only platform actors may change them.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['CourseCategory', 'CourseCategoryLink'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY catalog_read ON %I FOR SELECT USING (app_is_platform() OR app_current_user_id() IS NOT NULL)',
      t
    );
    EXECUTE format(
      'CREATE POLICY catalog_write ON %I FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform())',
      t
    );
  END LOOP;
END $$;

-- The LiveKit webhook ledger is a system record keyed by eventKey. It has no
-- schoolId and must not be readable by caller-scoped school contexts.
ALTER TABLE "LiveRecordingEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LiveRecordingEvent" FORCE ROW LEVEL SECURITY;
CREATE POLICY live_recording_event_system ON "LiveRecordingEvent"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());
