# Alif LMS

Alif is an Arabic, right-to-left learning platform for schools. It includes an Expo app for learners and instructors, a web dashboard for administrators, and a Node.js API backed by PostgreSQL. School data is isolated with PostgreSQL row-level security.

## Deploy the API with Coolify

1. Point `api.aliffuture.com` at the Coolify server in DNS.
2. In Coolify, add this Git repository as a **Docker Compose** application. Select `main`, use `/` as the base directory, and set the Compose location to `/docker-compose.coolify.yml`.
3. Add these runtime environment variables in Coolify. Generate a different value for each with `openssl rand -hex 32`. Use hex values so the database passwords work directly in the connection URLs.

   | Variable | Used for |
   | --- | --- |
   | `POSTGRES_PASSWORD` | PostgreSQL owner connection for migrations |
   | `POSTGRES_APP_PASSWORD` | Restricted `alif_app` connection for the API |
   | `JWT_ACCESS_SECRET` | Access tokens |
   | `JWT_REFRESH_SECRET` | Refresh tokens |

   For a **new database**, also set `PLATFORM_OWNER_EMAIL` and `PLATFORM_OWNER_PASSWORD` to create the first administrator after migrations. Set both or leave both unset. Remove both from Coolify and redeploy after confirming that the owner can sign in. To allow browser clients, set `CORS_ORIGIN` to their comma-separated HTTPS origins.
4. Assign **`https://api.aliffuture.com:4000`** to the `api` service. Coolify uses `4000` as the internal target port; clients use standard HTTPS. Leave `postgres` and `migrate` without public domains or ports.
5. Deploy. The `migrate` service should exit successfully, then the API should become healthy. Check from outside the server:

   ```bash
   curl -fsS https://api.aliffuture.com/health
   ```

   Expect HTTP 200 with `"status":"ok"` and `"db":"ok"`. The client API base URL is `https://api.aliffuture.com/api/v1`.

Back up the `postgres_data` and `api_uploads` volumes and run one API replica. Use a new production database volume. For a restored database, provision the restricted `alif_app` login with the matching password before deployment; PostgreSQL only runs initialization scripts on an empty volume. Updating Coolify variables alone does not change existing database passwords.

The stack deploys the API and database. Host `admin-web/` separately as a static site: set `VITE_API_URL=https://api.aliffuture.com/api/v1` at build time, run `npm ci` and `npm run build` from `admin-web/`, and serve `admin-web/dist/` with a fallback to `index.html`. Include the dashboard origin in `CORS_ORIGIN`. For live classes and recordings, follow the separate [LiveKit and Egress guide](deploy/livekit/README.md).

## Build an Android test APK with Codemagic

Connect the repository in Codemagic, start a new build from `main`, and choose **Android QA (standalone APK, no signing upload)**. Download `app-release.apk` from the build artifacts. This workflow uses Expo's bundled debug key, needs no signing upload or variable group, and runs without Metro. It installs as `com.alif.platform.qa` and connects to the Coolify API above.

Use the web dashboard to sign in as the platform owner, provision a school, and create a student access code for APK login. See the [Android guide](docs/ANDROID_TESTING.md) for the other workflows, signing, and device checks.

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
