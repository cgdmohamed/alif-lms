// Tests default to the dedicated test database. Override with TEST_DATABASE_URL /
// TEST_APP_DATABASE_URL to run against an isolated Postgres instance.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://alif:alif@localhost:5432/alif_platform_test?schema=public';
process.env.APP_DATABASE_URL =
  process.env.TEST_APP_DATABASE_URL ?? 'postgresql://alif_app:alif_app@localhost:5432/alif_platform_test?schema=public';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-16-chars';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-16-chars';
process.env.NODE_ENV = 'test';

// Non-placeholder LiveKit config so token issuance and webhook verification can
// be exercised locally. These are test-only values; real secrets stay server-side.
process.env.LIVEKIT_URL = 'ws://127.0.0.1:7880';
process.env.LIVEKIT_API_KEY = 'test-livekit-key';
process.env.LIVEKIT_API_SECRET = 'test-livekit-secret-at-least-16-chars';
process.env.LIVEKIT_WEBHOOK_SECRET = 'test-livekit-webhook-secret';

// Recording playback needs a URL source. Without one a clean machine (no
// server/.env) cannot exercise the authorized-playback path.
process.env.LIVE_RECORDING_PLAYBACK_URL_TEMPLATE ??= 'https://cdn.example.invalid/recordings/{recordingKey}';
