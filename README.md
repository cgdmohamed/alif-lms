# Alif LMS

Alif is an Arabic, right-to-left learning platform for schools. It includes an Expo app for learners and instructors, a web dashboard for administrators, and a Node.js API backed by PostgreSQL. School data is isolated with PostgreSQL row-level security.

## Self-hosting guide

This guide takes you from DNS and credentials to logging in on Android, hosting a live class, and playing its recording.

| Component | Example address or location |
| --- | --- |
| API, migrations, and PostgreSQL | Coolify; public API at `https://api.aliffuture.com` |
| LiveKit, Redis, and Egress | Your media host; public signaling at `wss://livekit.aliffuture.com` |
| Recording storage | A private Amazon S3 bucket |
| Admin dashboard | A static host, for example `https://admin.aliffuture.com` |
| Android app | Built with Expo (local release build or Codemagic Production APK/AAB); connects to the public API |

You can use one VPS with two stacks if it has capacity for a live class and a recording. Use the existing HTTPS proxy for both hostnames when sharing a VPS. With two VPSs, put Coolify/API/PostgreSQL on one and LiveKit/Redis/Egress on the other; each points to the other's public hostname, and Redis and PostgreSQL stay private. If you already run LiveKit and Egress, reuse them and apply the settings below to that deployment.

### Quick path: one server, one script

`deploy/deploy.sh` deploys the full stack on a single Linux server with Docker Compose: PostgreSQL + migrations + API (the same images as the Coolify path), the admin dashboard as an nginx container, LiveKit + Redis + Egress, and Caddy for automatic HTTPS on the three public hostnames. The script creates `deploy/.env` from [`deploy/.env.prod.example`](deploy/.env.prod.example) with generated secrets, renders the LiveKit webhook and Egress S3 settings into `deploy/runtime/`, builds, starts, and verifies the public endpoints.

Prerequisites: a Linux server with root or sudo — the script checks for Docker with Compose v2, `openssl`, and `curl`, and installs whatever is missing (distro package manager, or Docker's official `get.docker.com` script) before deploying; DNS A records for the API, dashboard, and LiveKit hostnames pointing at the server (DNS-only for LiveKit); firewall open on TCP 80/443/7881 and UDP 50000–60000. Nothing else may use ports 80/443 on the server — if a proxy already runs there (for example Coolify's Traefik), use a clean server or stop it.

```bash
bash deploy/deploy.sh     # creates deploy/.env with generated secrets, then edit it
nano deploy/.env          # domains, ACME email, S3 bucket + keys, first owner account
bash deploy/deploy.sh     # deploys and verifies
```

Re-running is safe: existing `deploy/.env`, data volumes, and certificates are kept, and only changed images and containers are rebuilt. Prefer a host with ≥4 GB RAM; one room-composite recording needs ~2 GB of headroom. Manual follow-ups remain: apply the bucket CORS rule with `https://<ADMIN_DOMAIN>` as an allowed origin ([`deploy/livekit/s3-cors.example.json`](deploy/livekit/s3-cors.example.json), plus the lifecycle policy), and rebuild the Android APK with `EXPO_PUBLIC_API_URL` pointing at the new API.

The numbered sections below describe the component-by-component alternative (Coolify for the API and a separate media host for LiveKit/Egress).

### 1. Set up DNS and network access

- Point `api.aliffuture.com` to Coolify, `livekit.aliffuture.com` to your media host, and the dashboard hostname to your static host. Use public TLS certificates for the API, dashboard, and LiveKit signaling.
- On the media host allow incoming TCP **80/443** for HTTP-to-HTTPS and TLS, TCP **7881** for WebRTC fallback, and UDP **50000–60000** for WebRTC media. The TCP/UDP media ports go directly to LiveKit; the HTTPS proxy only handles signaling and LiveKit's HTTP API. If you use a DNS provider with an HTTP proxy, use DNS-only for the LiveKit hostname unless your proxy is configured to pass the RTC traffic.
- Keep PostgreSQL, Redis, the Egress health port, and LiveKit's raw signaling port `7880` off the public Internet. Egress needs network access to LiveKit, Redis, and S3. LiveKit needs outbound HTTPS access to the Alif webhook.

### 2. Deploy the API with Coolify

1. Point `api.aliffuture.com` at the Coolify server in DNS.
2. In Coolify, add this Git repository as a **Docker Compose** application. Select `main`, use `/` as the base directory, and set the Compose location to `/docker-compose.coolify.yml`.
3. Add these runtime environment variables in Coolify. Generate a different value for each with `openssl rand -hex 32`. Use hex values so the database passwords work directly in the connection URLs.

   | Variable | Used for |
   | --- | --- |
   | `POSTGRES_PASSWORD` | PostgreSQL owner connection for migrations |
   | `POSTGRES_APP_PASSWORD` | Restricted `alif_app` connection for the API |
   | `JWT_ACCESS_SECRET` | Access tokens |
   | `JWT_REFRESH_SECRET` | Refresh tokens |

   For a **new database**, also set `PLATFORM_OWNER_EMAIL` and `PLATFORM_OWNER_PASSWORD` to create the first administrator after migrations. Set both or leave both unset. Remove both from Coolify and redeploy after confirming that the owner can sign in. Set `CORS_ORIGIN` to the comma-separated browser origins you will use, for example `https://admin.aliffuture.com`. Android does not need a CORS origin.
4. Assign **`https://api.aliffuture.com:4000`** to the `api` service. Coolify uses `4000` as the internal target port; clients use standard HTTPS. Leave `postgres` and `migrate` without public domains or ports.
5. Deploy. The `migrate` service should exit successfully, then the API should become healthy. Check from outside the server:

   ```bash
   curl -fsS https://api.aliffuture.com/health
   ```

   Expect HTTP 200 with `"status":"ok"` and `"db":"ok"`. The client API base URL is `https://api.aliffuture.com/api/v1`.

Run one API replica with this stack and back up `postgres_data` and `api_uploads`. Use a fresh volume for a new database. For a restored database, provision the restricted `alif_app` login with the matching password before deployment; PostgreSQL only runs initialization scripts on an empty volume. Updating Coolify variables alone does not change existing database passwords.

### 3. Configure recording storage

1. Create a private S3 bucket, enable Block Public Access, and note its name and region. Use the `live-recordings/` object prefix.
2. Create a dedicated S3 credential scoped to this bucket and prefix. The API needs `s3:GetObject` for signed playback and downloads, and `s3:PutObject` for merged recordings. The worker uses the same scoped credential for uploads in this setup. Use the object-scope examples in [`iam-policy.example.json`](deploy/livekit/iam-policy.example.json); replace the bucket name and grant only the actions you need. This API path requires explicit `EGRESS_S3_ACCESS_KEY` and `EGRESS_S3_SECRET_ACCESS_KEY`; a worker IAM role by itself does not enable API playback or pause/resume merging.
3. For browser playback, edit [`s3-cors.example.json`](deploy/livekit/s3-cors.example.json) so `AllowedOrigins` contains your actual dashboard and web app origins. Keep `GET` and `HEAD`. For expiration, [`s3-lifecycle.example.json`](deploy/livekit/s3-lifecycle.example.json) matches the API's default 30-day retention.

   Apply the edited rules with the AWS console or an administrative AWS CLI profile, from the repository root:

   ```bash
   aws s3api put-bucket-cors --bucket YOUR_BUCKET \
     --cors-configuration file://deploy/livekit/s3-cors.example.json
   aws s3api put-bucket-lifecycle-configuration --bucket YOUR_BUCKET \
     --lifecycle-configuration file://deploy/livekit/s3-lifecycle.example.json
   ```

   These commands replace the bucket's corresponding configurations. For an existing bucket, merge the rules before applying them.

### 4. Configure and start LiveKit and Egress

For a new media stack, clone the repository on the media host and work in [`deploy/livekit/`](deploy/livekit/). The [Compose file](deploy/livekit/docker-compose.yml) runs LiveKit, Redis, and one Egress worker. A room-composite recording needs dedicated CPU and memory headroom; start by validating one recording at a time.

**Quick path:** run `bash deploy/livekit/deploy.sh` on the media host instead of the manual steps. It installs missing prerequisites (Docker + Compose v2, `openssl`, `curl`), creates `deploy/livekit/.env` from [`deploy/livekit/.env.prod.example`](deploy/livekit/.env.prod.example) with generated LiveKit credentials, renders the webhook URL and the Egress S3 settings into `deploy/livekit/runtime/`, and starts Redis, LiveKit, Egress, and a Caddy container that obtains the certificate for `wss://<LIVEKIT_DOMAIN>` automatically. It refuses to run on a host that already runs the single-server `alif-prod` stack. Afterwards, copy the generated `LIVEKIT_API_KEY`/`LIVEKIT_API_SECRET` pair to the API host's environment (with `LIVEKIT_URL` and the Egress S3 variables) and redeploy the API. Re-running is safe. The manual flow below remains for hosts that already run their own TLS proxy.

```bash
cd deploy/livekit
umask 077
cp .env.example .env             # Run once; keep an existing .env when updating.
openssl rand -hex 16            # LiveKit API key
openssl rand -hex 32            # LiveKit API secret
```

Set the generated values as `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` in the media host's `.env`, and set `EGRESS_S3_BUCKET` and `EGRESS_S3_REGION`. Keep `LIVEKIT_USE_EXTERNAL_IP=true` for a public host. Keep real keys out of Git and out of client builds.

- In [`livekit-server.yaml`](deploy/livekit/livekit-server.yaml), set `webhook.urls` to `https://api.aliffuture.com/api/v1/live/recordings/webhook`. Compose sets the webhook signing key from `LIVEKIT_API_KEY`. Keep the RTC port range in this file matched to the firewall and Compose mappings.
- In [`egress.yaml`](deploy/livekit/egress.yaml), set `storage.s3.bucket` and `storage.s3.region` to your bucket and region. Set `storage.prefix: ""`: the API supplies `live-recordings` in the output path for both segments and merged recordings. Clear the example `EGRESS_S3_KEY_PREFIX` value in the **media host's** `.env` as well. For an existing stack, check where recordings were written before changing the prefix.
- The bundled worker uses `ws://livekit:7880` and `redis:6379` on its private Docker network. Keep `insecure: true` for that internal connection only. If moving Egress to another host, give it private access to the same Redis and a reachable LiveKit endpoint; set `insecure: false` when using `wss://`. Add worker capacity before scheduling concurrent recordings.

```bash
docker compose config --quiet
docker compose up -d
docker compose ps
docker compose logs --tail=50 livekit egress
```

**TLS proxy:** The bundled stack publishes signaling only at `127.0.0.1:7880`. On a dedicated media VPS, configure a host-level proxy with WebSocket support. For example, with Caddy installed as a host service, add this site to its Caddyfile and reload:

```caddyfile
livekit.aliffuture.com {
    reverse_proxy 127.0.0.1:7880
}
```

**Same VPS with Coolify's Traefik proxy:** Use the existing proxy rather than starting a second one on ports 80/443. Confirm the proxy's Docker network in Coolify's proxy configuration (normally `coolify`). In `deploy/livekit/`, create `proxy.override.yml` to attach only LiveKit to that network:

```yaml
services:
  livekit:
    networks:
      proxy:
        aliases:
          - alif-livekit-signal
networks:
  proxy:
    external: true
    name: coolify
```

Use the override on every media-stack update: `docker compose -f docker-compose.yml -f proxy.override.yml up -d`. In **Servers → your server → Proxy → Dynamic Configurations**, add `alif-livekit.yaml`:

```yaml
http:
  routers:
    alif-livekit:
      rule: 'Host(`livekit.aliffuture.com`)'
      entryPoints: [https]
      service: alif-livekit
      tls:
        certResolver: letsencrypt
  services:
    alif-livekit:
      loadBalancer:
        servers:
          - url: http://alif-livekit-signal:7880
```

If your proxy uses a custom network or certificate resolver, substitute its actual name. Traefik reaches the LiveKit container by its Docker alias; the proxy container's `127.0.0.1` is not the host loopback. Redis and Egress remain on the private media network.

### 5. Connect the API to LiveKit and S3

In the **Coolify API application's runtime environment**, set:

| Variable | Value |
| --- | --- |
| `LIVEKIT_URL` | `wss://livekit.aliffuture.com` or your existing public LiveKit URL |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | The same pair as on your media host |
| `EGRESS_S3_BUCKET`, `EGRESS_S3_REGION` | The same bucket and region as Egress |
| `EGRESS_S3_KEY_PREFIX` | `live-recordings` |
| `EGRESS_S3_ACCESS_KEY`, `EGRESS_S3_SECRET_ACCESS_KEY` | The scoped S3 credentials from step 3 |
| `EGRESS_S3_ENDPOINT` | Leave unset for AWS S3 |

Redeploy the API. It uses the LiveKit API secret to verify webhook signatures, authorizes access to rooms and recordings, and issues temporary playback links. No LiveKit or S3 credentials are entered in the dashboard or Android app. For this setup, no CDN is needed.

### 6. Publish the dashboard and set up school access

Build with Node.js 24 from the repository root:

```bash
npm --prefix shared/activities ci
cd admin-web
npm ci
VITE_API_URL=https://api.aliffuture.com/api/v1 VITE_SITE_URL=https://admin.aliffuture.com npm run build
```

The build prerenders indexable marketing HTML, `robots.txt`, `sitemap.xml`, and `404.html` into `admin-web/dist/`, plus `admin.html` (noindex) and `shell.html` for live-Settings routes. Publish `dist/` over HTTPS using `deploy/admin.nginx.conf`: direct static marketing routes, SPA shells only for `/admin` and `/individuals` (with `X-Robots-Tag: noindex`), and a real HTTP 404 for unknown paths — do **not** fall back every unknown path to `index.html`. Confirm the dashboard origin is in `CORS_ORIGIN`. Sign in with the platform owner account, create a school, publish a course and license it to that school, then create a student access code. Assign an instructor and schedule a live class visible to the school to test live delivery.

### 7. Build and connect the Android app

Two ways to get an app that runs without Metro:

- **Local release APK (quick path, no Codemagic needed):** from `mobile/`, with Node 24 and the Android SDK installed:

  ```bash
  npm --prefix ../shared/activities ci
  npm ci
  EXPO_PUBLIC_API_URL=https://api.aliffuture.com/api/v1 npx expo run:android --variant release
  ```

  The command prebuilds the native project, builds a release APK signed with the generated debug key, and installs it on the connected device. It installs as `com.alif.platform`, opens directly, and connects to the Coolify API above.
- **Codemagic Production (signed and managed):** connect this repository in Codemagic, start a new build from `main`, and choose **Android Production (signed APK and AAB)**. Set `EXPO_PUBLIC_API_URL` (HTTPS, `/api/v1`) and `ANDROID_VERSION_CODE` in the `alif_android_production` group and upload the production keystore once; the workflow returns a signed APK for devices and an AAB for Google Play.

Install it on a test device and sign in with the student access code. If you change the public API host, set `EXPO_PUBLIC_API_URL` accordingly when building (`mobile/.env` locally, or the Codemagic production group) and build a new APK. The [Android testing reference](docs/ANDROID_TESTING.md) covers Development (debug/Metro) builds and device checks.

### 8. Verify the whole setup

1. From outside your server, check `curl -fsS https://api.aliffuture.com/health`. Confirm that the dashboard and Android can both sign in and that the test student sees the licensed course.
2. Start the scheduled class as the assigned instructor, join from Android as the student on a separate connection (such as cellular), and confirm that the student receives audio and video. A successful API health check does not test LiveKit or the media ports.
3. Start a recording, share audio and video, then stop. Test pause/resume in a separate recording to exercise the API's merge path. Check the Egress logs and the private S3 bucket for the MP4. Confirm that the recording appears in the course and plays for an authorized student in both the dashboard and Android where applicable.

| Symptom | First place to check |
| --- | --- |
| API fails to start or health is not ready | Coolify `migrate`, `postgres`, and `api` logs; verify the four required secrets. |
| Browser login fails but Android works | Dashboard build-time `VITE_API_URL` and API `CORS_ORIGIN`. |
| Live session fails to join, or joins without audio/video | Check LiveKit hostname, TLS, WebSocket proxy, and matching key pair for join failures. For missing media, check advertised IP and the TCP/UDP firewall rules. |
| Recording never starts | Check Egress capacity, worker logs, and its LiveKit and Redis connections. |
| MP4 exists but never appears in the course | Check LiveKit webhook delivery, public webhook URL, signing key, and API logs. |
| Recording appears but does not play | Check the S3 bucket, object key, region, and `GetObject` permission. If only browser playback fails, check S3 CORS and byte-range requests. |

Back up the database and upload volumes, protect your S3 data with a lifecycle policy, and keep a secure copy of deployment secrets. Re-run the live and recording checks after changes to the proxy, LiveKit, Egress, or storage.

### Individuals channel («ألف للأفراد»)

The individuals channel shares the same API, dashboard build, and mobile app — no separate deployment.

**Single-server (`deploy/deploy.sh`):** add the variables below to `deploy/.env` — the compose file (`deploy/docker-compose.prod.yml`) maps them into the API container automatically.

**Coolify:** add each variable in the Coolify application's runtime environment for the `api` service. The Docker container only reads `process.env`; it never mounts `server/.env`.

| Variable | Used for |
| --- | --- |
| `INDIVIDUALS_ENABLED` | Channel kill switch (`true`/`false`). When `false`, buyer signup/login and catalog return 403; admin order management stays available. |
| `PLATFORM_VAT_NUMBER` | Platform VAT number printed on direct-sale invoices and embedded in the ZATCA QR (TLV base64). Without it, invoices generate without the QR. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` / `SMTP_FROM` | Transactional email: buyer email verification, order-paid confirmation with the invoice attached. **SMTP is required for the interactive signup-to-purchase flow** — without it, verification links are captured in-memory (tests only) and cannot be retrieved. See the three local-development options in [`docs/STOREFRONT.md`](docs/STOREFRONT.md#بيئة-التطوير-بدون-smtp). |
| `STOREFRONT_URL` | Absolute public `http(s)` base URL used in email links (e.g. `https://your-domain`). Required when SMTP is configured; blank falls back to `http://localhost:5173` only for local dev/test. |

- **Staff-assisted onboarding:** Finance staff (`INDIVIDUALS_MANAGE`) can create buyer accounts and learner profiles from the admin workspace (*Individuals → Customer Management*), either one at a time or by CSV import. The system emails the buyer a single-use “set your password / activate your account” link (valid for 48 hours). Staff never set passwords and never mark an email as verified. See [`docs/STOREFRONT.md`](docs/STOREFRONT.md).

Mobile app: add `EXPO_PUBLIC_INDIVIDUAL_AUTH=true` to the build environment to show the «متعلم مستقل» login mode. Without it, the app behaves identically to before.

Full operations guide: [`docs/STOREFRONT.md`](docs/STOREFRONT.md) · Architecture decisions: [`docs/adr/README.md`](docs/adr/README.md)

## Run locally

Prerequisites: Node.js 24, npm, and Docker with Compose. Use a fresh local database volume for `alif_platform`; never point these commands at the legacy `alif` database or reuse `infra_postgres_data`.

From the repository root, start PostgreSQL and prepare the API:

```bash
docker compose -p alif-local -f infra/docker-compose.yml up -d --wait
# Run once per fresh local database, before the first migration.
docker compose -p alif-local -f infra/docker-compose.yml exec postgres psql -U alif -d alif_platform -v ON_ERROR_STOP=1 -c "CREATE ROLE alif_app LOGIN PASSWORD 'alif_app' NOSUPERUSER NOBYPASSRLS"

npm --prefix shared/activities ci
cd server
cp .env.example .env
npm ci
npm run prisma:generate
npx prisma migrate deploy
npm run prisma:seed
npm run dev
```

The local API is at `http://localhost:4000/api/v1`. The credentials in `server/.env.example` are for local use only.

In separate terminals, from the repository root:

```bash
# Admin dashboard: http://localhost:5173
cd admin-web
cp .env.example .env
npm ci
npm run dev
```

```bash
# Learner web app: http://localhost:19006
cd mobile
npm ci
npx expo start --web --port 19006
```

## Reference

- [API](docs/API.md) and [architecture](docs/ARCHITECTURE.md)
- [LiveKit integration testing](docs/LIVEKIT_TESTING.md)
- [Changelog](CHANGELOG.md)
