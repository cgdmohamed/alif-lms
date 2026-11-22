-- Application runs with a non-superuser role so Postgres RLS is actually enforced.
-- Migrations themselves run as the database owner/superuser.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'alif_app') THEN
    CREATE ROLE alif_app LOGIN PASSWORD 'alif_app';
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO alif_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO alif_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO alif_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO alif_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO alif_app;
