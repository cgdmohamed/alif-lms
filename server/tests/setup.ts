process.env.DATABASE_URL =
  'postgresql://alif:alif@localhost:5432/alif_platform_test?schema=public';
process.env.APP_DATABASE_URL =
  'postgresql://alif_app:alif_app@localhost:5432/alif_platform_test?schema=public';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-16-chars';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-16-chars';
process.env.NODE_ENV = 'test';
