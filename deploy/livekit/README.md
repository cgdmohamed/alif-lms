# Alif — self-hosted LiveKit + Egress → S3

Reference deployment for a self-hosted LiveKit server, one shared Redis instance, and a **separately deployed** LiveKit Egress worker that writes room recordings to Amazon S3.

`docker-compose.yml` is the primary **local / dev / single-host** reference. Production should run LiveKit and Egress as separate services (or Auto Scaling group / ECS service / Kubernetes deployment) that share the same Redis, LiveKit API credentials, and S3 bucket.

No real secrets, keys, bucket names, or public hostnames are stored here. Every value is a `change-me` placeholder or `${VAR}` interpolation.

## Files

| File | Purpose |
| --- | --- |
| `docker-compose.yml` | Redis + LiveKit server + Egress worker, healthchecks and `depends_on` |
| `.env.example` | Placeholder-only environment template (copy to `.env`) |
| `livekit-server.yaml` | LiveKit RTC ports, Redis address, webhook URL placeholder |
| `egress.yaml` | Egress Redis address, LiveKit connection via env, S3 bucket/region/prefix |
| `livekit-keys.example.yaml` | Optional `key_file` variant for LiveKit API keys |
| `iam-policy.example.json` | Minimum scoped S3 IAM policy for recordings |
| `s3-lifecycle.example.json` | Example retention/lifecycle rule for old recordings |
| `s3-cors.example.json` | Browser playback CORS rule for admin/mobile origins |

## Quick start (local/dev)

```bash
cd deploy/livekit
cp .env.example .env
# Replace placeholders in .env; for real recordings also edit egress.yaml
# (bucket / region / prefix) and livekit-server.yaml (webhook hostname).
docker compose config          # validate interpolation and YAML structure
docker compose up -d
docker compose logs -f livekit egress
```

Notes:

- Redis is **not published** to the host. Inspect it with `docker compose exec redis redis-cli`.
- Redis uses `--appendonly yes` and a named volume `redis_data`; back this volume up.
- The webhook URL is `https://api.example.invalid/api/v1/live/recordings/webhook` in `livekit-server.yaml`. Replace `api.example.invalid` with your real public API hostname; LiveKit must be able to reach it over public HTTPS.
- For local webhook testing, point that placeholder at an HTTPS tunnel to your app server. A plain `http://localhost` URL will not work from the LiveKit container.
- `LIVEKIT_USE_EXTERNAL_IP=true` is the cloud default. Set it to `false` in `.env` for a purely local/LAN test.

## Ports and connectivity

| Port | Protocol | Exposure | Purpose |
| --- | --- | --- | --- |
| 7880 | TCP | loopback / reverse proxy only | LiveKit signal + RoomService API; terminate TLS here |
| 7881 | TCP | public | ICE/TCP fallback (must not go through the TLS proxy) |
| 50000–60000 | UDP | public | WebRTC media; keep in sync with `rtc.port_range_start/end` |
| 6379 | TCP | private Docker network only | Redis (LiveKit ↔ Egress) |
| 8080 | TCP | private / monitoring | Egress `health_port` |

Production firewall/security-group rules:

- Inbound **UDP 50000–60000** and **TCP 7881** to the LiveKit host from clients.
- Inbound **TCP 443** to the TLS terminator only; do not expose 7880 directly.
- Redis reachable only from LiveKit and Egress hosts (no public ingress).
- Egress outbound: private access to Redis and LiveKit, plus **HTTPS 443 to S3** (or your S3-compatible endpoint).
- If you change the RTC range, change **both** `livekit-server.yaml` and the compose port mapping.

## Secrets and keys

- API key/secret are injected into the LiveKit server with `LIVEKIT_KEYS` and into Egress with `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`. They are never written into the mounted YAML configs or sent to clients.
- LiveKit server **does not expand `${VAR}` inside its YAML file**. Use the env injection above, or the `key_file` alternative:
  1. `cp livekit-keys.example.yaml livekit-keys.yaml`
  2. Replace the placeholders, `chmod 600 livekit-keys.yaml`
  3. Uncomment `key_file` in `livekit-server.yaml`
  4. Uncomment the `livekit-keys.yaml` volume mount in `docker-compose.yml` and remove `LIVEKIT_KEYS`
- The webhook `api_key` is injected as `LIVEKIT_WEBHOOK_API_KEY=${LIVEKIT_API_KEY}` and must match a key LiveKit knows. Signing uses that key's secret.
- Never add API keys/secrets to `admin-web`, `mobile`, or any client-facing config. Clients only receive short-lived tokens issued by the app server.

## App server environment (`server/.env`)

Set these on the **API server**, using the same values as this deployment. Keep them server-side only.

```dotenv
# Public client URL: wss:// via your TLS terminator (not ws://livekit:7880).
LIVEKIT_URL=wss://livekit.example.invalid
LIVEKIT_API_KEY=change-me-livekit-api-key
LIVEKIT_API_SECRET=change-me-livekit-api-secret-at-least-32-chars
# In this setup signing uses the API key's secret; keep these equal, or omit
# LIVEKIT_WEBHOOK_SECRET so the app defaults to LIVEKIT_API_SECRET.
LIVEKIT_WEBHOOK_SECRET=change-me-livekit-api-secret-at-least-32-chars

EGRESS_S3_BUCKET=change-me-recordings-bucket
EGRESS_S3_REGION=us-east-1
# Leave empty: egress.yaml owns the prefix (storage.prefix). Setting both adds
# a duplicate prefix to recording keys.
EGRESS_S3_KEY_PREFIX=
# PRODUCTION: leave static S3 keys unset so Egress uses its IAM role.
# EGRESS_S3_ACCESS_KEY=change-me-dev-access-key
# EGRESS_S3_SECRET_ACCESS_KEY=change-me-dev-secret-key

# Room Composite profile: audio, camera and screen share (including the
# whiteboard canvas track) are captured in one continuous MP4. speaker/grid
# promote the ScreenShare track to the main tile; single-speaker is rejected.
LIVE_EGRESS_RESOLUTION=1920x1080
LIVE_EGRESS_FPS=15
LIVE_EGRESS_VIDEO_BITRATE_KBPS=2500
LIVE_EGRESS_AUDIO_BITRATE_KBPS=128
LIVE_EGRESS_FORMAT=MP4
LIVE_EGRESS_LAYOUT=speaker

# Safe playback templates; server substitutes placeholders and authorizes first.
LIVE_PLAYBACK_URL_TEMPLATE=https://cdn.example.invalid/live/{roomName}/index.m3u8
LIVE_RECORDING_PLAYBACK_URL_TEMPLATE=https://cdn.example.invalid/{recordingKey}
# Edge/CDN must verify these short-lived HMAC parameters with the same secret.
LIVE_PLAYBACK_SIGNING_SECRET=change-me-playback-signing-secret-at-least-16-chars
LIVE_PLAYBACK_URL_TTL_SECONDS=3600
# Match Expiration.Days in s3-lifecycle.example.json; old URLs are hidden.
LIVE_RECORDING_RETENTION_DAYS=30
```

Important:

- `LIVEKIT_URL` must be `wss://` in production; the Egress worker may use the internal `ws://livekit:7880` on a private network.
- `LIVEKIT_WEBHOOK_SECRET` is **not** a second independent secret here. If you change LiveKit's webhook signing key, change app verification consistently; otherwise leave it equal to `LIVEKIT_API_SECRET`.
- If `EGRESS_S3_ACCESS_KEY` / `EGRESS_S3_SECRET_ACCESS_KEY` are set on the app server, the app sends static S3 credentials with each Egress request. That is **dev-only**. Keep them unset in production so the IAM role on Egress is used.
- Keep `EGRESS_S3_BUCKET`, `EGRESS_S3_REGION`, and the prefix aligned between the app server, `.env`, and `egress.yaml`.
- The app signs playback URLs with `LIVE_PLAYBACK_SIGNING_SECRET` (or `JWT_ACCESS_SECRET` when omitted). The HMAC input is `alif-playback-v1|<origin><path><remaining query>|expires=<epoch seconds>`; configure your CDN/edge to recompute it from the URL and reject requests whose `expires` has passed or whose `signature` does not match. Otherwise a leaked URL stays usable.
- `LIVE_RECORDING_RETENTION_DAYS` must match the lifecycle expiration below. The daily cleanup only removes database references; it does not delete S3 objects.

## S3 credentials and IAM

Production (preferred):

1. Create an IAM role for the Egress worker and attach an instance profile (EC2), task role (ECS), or IRSA role (EKS).
2. Attach a policy scoped to the recordings prefix — see `iam-policy.example.json`.
3. Leave `access_key` / `secret` / `session_token` unset in `egress.yaml` and unset `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` in `.env`.
4. The AWS SDK credential chain will use the role automatically.

Minimum permissions in `iam-policy.example.json`:

- `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` on `arn:aws:s3:::<bucket>/<prefix>/*`
- `s3:ListBucket` on the bucket, conditioned on `s3:prefix` = `<prefix>/*`

Replace `change-me-recordings-bucket` and `live-recordings` before applying. Add `s3:AbortMultipartUpload` on the same object ARN only if you enable multipart uploads or need to clean up incomplete ones manually.

Dev/local only:

- Uncomment `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` in `.env` (they are passed only to the Egress container via `env_file`).
- For S3-compatible storage (MinIO, R2, etc.), also set `endpoint` and `force_path_style: true` in `egress.yaml`. Never use the dev keys in production or commit them.

## Browser playback / CORS

Presigned GETs are already authorized by their SigV4 query string; browsers do **not** send an `Authorization` header to S3. A signed range request returning `206` proves the signature and IAM read permission are valid, but the response still needs CORS headers when the player requests cross-origin media.

`s3-cors.example.json` is a starting point for the recordings bucket. Replace the origins with your real admin/web/mobile hosts, then apply it with an account that has `s3:PutBucketCORS`:

```bash
aws s3api put-bucket-cors \
  --bucket change-me-recordings-bucket \
  --cors-configuration file://s3-cors.example.json
```

Verify it with:

```bash
aws s3api get-bucket-cors --bucket change-me-recordings-bucket
```

A browser range request should then include `Access-Control-Allow-Origin` and expose `Content-Range`. Keep `AllowedMethods` to `GET`/`HEAD`; do not grant write CORS to browser origins.

## Old recordings / lifecycle

- `s3-lifecycle.example.json` is a starting point: expire recordings after 30 days (matching `LIVE_RECORDING_RETENTION_DAYS`) and abort incomplete multipart uploads after 1 day. Adjust both values together if you change the retention policy.
- Scope the lifecycle rule with `Filter.Prefix` to `live-recordings/` (or your chosen prefix).
- If bucket versioning is enabled, add `NoncurrentVersionExpiration` (and `NoncurrentVersionTransitions` if desired).
- When objects expire or are deleted, also clean up stale `Lesson.videoKey` / `LiveSession.recordingKey` references so playback links do not point to missing files. Do this through the app's data layer, not by editing client config.
- Before enforcing expiry, verify playback templates and any CDN cache invalidation behavior.

## Production notes

- **TLS:** terminate TLS on a reverse proxy / load balancer at `wss://livekit.example.invalid` → `127.0.0.1:7880`. Clients and the app server use the `wss://` URL; self-signed certificates are not accepted by LiveKit SDKs.
- **Webhook:** the URL in `livekit-server.yaml` must be public HTTPS and reachable by LiveKit, with a valid certificate and no private-network blocking. LiveKit retries failed deliveries, but an unreachable webhook means recordings are never attached to lessons.
- **Egress reachability:** each worker must reach Redis (`redis:6379` here), the LiveKit server (`ws://livekit:7880` here), and S3 over HTTPS. If they are on different hosts, replace those internal names with private DNS names and re-evaluate `insecure: true`.
- **Independent Egress deployment:** run one worker per concurrent recording (one worker handles one active egress at a time). For production, deploy Egress outside this compose file with the same `egress.yaml` and env/secret injection.
- **Redis:** for multi-host or higher-security deployments, use managed Redis with AUTH/TLS and set `redis.password` (and `tls`) in both `livekit-server.yaml` and `egress.yaml` from your secret manager. The YAML files are not `${VAR}`-expanded by the processes.
- **Chrome sandbox:** room composite recording runs Chrome. Keep `shm_size` generous; for extra isolation enable `enable_chrome_sandbox: true` in `egress.yaml` and apply LiveKit's seccomp profile.
- **Graceful shutdown:** `stop_grace_period: 5m` lets active recordings finish. Scale carefully so in-flight egress is not killed.
- **Monitoring:** Egress exposes `health_port: 8080`; scrape it from your monitoring system. LiveKit Prometheus metrics can be enabled with `prometheus.port` in `livekit-server.yaml` if needed.

## Validate before deploying

```bash
cd deploy/livekit
cp .env.example .env
docker compose config            # parses compose + .env interpolation
python -m json.tool iam-policy.example.json >/dev/null
python -m json.tool s3-lifecycle.example.json >/dev/null
python -m json.tool s3-cors.example.json >/dev/null
```

`livekit-server.yaml` and `egress.yaml` are intentionally inspected as plain YAML; no packages are installed by this reference.
