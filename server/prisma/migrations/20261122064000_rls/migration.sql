-- Tenant isolation helpers. Values are set transaction-locally by src/db.ts.
CREATE OR REPLACE FUNCTION app_current_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app_current_school_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.current_school_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app_is_platform() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('app.is_platform', true), ''), 'off') = 'on'
$$;

-- Every row that belongs to a school is confined to that school.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'SchoolMembership', 'ClassGroup', 'Attempt', 'Progress',
    'SubscriptionOffer', 'OfferItem', 'Invoice', 'Installment',
    'License', 'Assignment', 'LiveSession', 'AuditLog'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($policy$
      CREATE POLICY tenant_isolation ON %I
      USING (app_is_platform() OR "schoolId" = app_current_school_id())
      WITH CHECK (app_is_platform() OR "schoolId" = app_current_school_id())
    $policy$, t);
  END LOOP;
END $$;

-- The course library is readable by any authenticated user, writable only by the platform.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['Course', 'Module', 'Lesson', 'Question'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY library_read ON %I FOR SELECT USING (app_is_platform() OR app_current_user_id() IS NOT NULL)', t
    );
    EXECUTE format(
      'CREATE POLICY library_write ON %I FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform())', t
    );
  END LOOP;
END $$;

-- Schools are visible to the platform and to their own members; written only by the platform.
ALTER TABLE "School" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "School" FORCE ROW LEVEL SECURITY;
CREATE POLICY school_read ON "School"
  FOR SELECT USING (app_is_platform() OR "id" = app_current_school_id());
CREATE POLICY school_write ON "School"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());

-- Users: own record, school members, or platform actors.
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "User" FORCE ROW LEVEL SECURITY;
CREATE POLICY user_read ON "User"
  FOR SELECT USING (
    app_is_platform()
    OR "id" = app_current_user_id()
    OR EXISTS (
      SELECT 1 FROM "SchoolMembership" m
      WHERE m."userId" = "User"."id"
        AND m."schoolId" = app_current_school_id()
    )
  );
CREATE POLICY user_write ON "User"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());

-- Refresh tokens: only the owner or platform actors.
ALTER TABLE "RefreshToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RefreshToken" FORCE ROW LEVEL SECURITY;
CREATE POLICY refresh_token_access ON "RefreshToken"
  FOR ALL USING (app_is_platform() OR "userId" = app_current_user_id())
  WITH CHECK (app_is_platform() OR "userId" = app_current_user_id());
