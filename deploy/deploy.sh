#!/usr/bin/env bash
# Alif single-server deployment: PostgreSQL, migrations, API, admin dashboard,
# LiveKit, Redis, Egress, and Caddy (automatic HTTPS) - one host, one command.
#
# Usage:
#   bash deploy/deploy.sh      first run: creates deploy/.env, then deploys
#   bash deploy/deploy.sh      re-run any time: idempotent
#
# Server prerequisites:
#   - Linux with root or sudo; the script installs what is missing before
#     deploying (openssl/curl via the distro package manager, Docker Engine
#     + Compose v2 via Docker's official get.docker.com script)
#   - DNS A records for API_DOMAIN / ADMIN_DOMAIN / LIVEKIT_DOMAIN -> this
#     server; "DNS only" for the LiveKit hostname (no CDN proxy)
#   - Firewall open on TCP 80, 443, 7881 and UDP 50000-60000
#
# Re-running never touches data volumes (postgres_data, api_uploads,
# redis_data, caddy_data): it rebuilds changed images and re-creates only the
# containers whose configuration changed.

# Re-exec under bash when started with sh (the script uses bash features).
if [ -z "${BASH_VERSION:-}" ]; then
  if command -v bash >/dev/null 2>&1; then
    exec bash "$0" "$@"
  fi
  echo "Run this script with bash: bash deploy/deploy.sh" >&2
  exit 1
fi

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$SCRIPT_DIR/.env"
ENV_EXAMPLE="$SCRIPT_DIR/.env.prod.example"
COMPOSE_FILE="$SCRIPT_DIR/docker-compose.prod.yml"
RUNTIME_DIR="$SCRIPT_DIR/runtime"
LIVEKIT_TEMPLATE="$SCRIPT_DIR/livekit/livekit-server.yaml"
EGRESS_TEMPLATE="$SCRIPT_DIR/livekit/egress.yaml"
WEBHOOK_ANCHOR="https://api.example.invalid/api/v1/live/recordings/webhook"
RECORDING_PREFIX="live-recordings"
COMPOSE_NAME="alif-prod"

info() { printf '[deploy] %s\n' "$*"; }
warn() { printf '[warn]  %s\n' "$*"; }
error() { printf '[error] %s\n' "$*" >&2; }
die() { error "$*"; exit 1; }

compose() {
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

case "${1:-}" in
  -h|--help)
    cat <<'USAGE'
Usage: bash deploy/deploy.sh

Deploys the full Alif stack on one server:
  PostgreSQL + migrations + API + admin dashboard (nginx)
  + LiveKit + Redis + Egress + Caddy (automatic HTTPS).

First run creates deploy/.env (from deploy/.env.prod.example) with generated
secrets and exits; fill in the REQUIRED fields, then run the script again.

Requires:  root or sudo. Docker + Compose v2, openssl and curl are
           installed automatically when missing.
DNS:       API_DOMAIN / ADMIN_DOMAIN / LIVEKIT_DOMAIN -> this server
           (A records; DNS-only for the LiveKit hostname).
Firewall:  TCP 80, 443, 7881 and UDP 50000-60000 open.
USAGE
    exit 0
    ;;
esac

# ---------------------------------------------------------------------------
# Pre-flight: verify the required software and install what is missing
# ---------------------------------------------------------------------------

SUDO=""
ensure_root() {
  # Sets SUDO to "" when already root, or "sudo" when it is available.
  if [ "$(id -u)" -eq 0 ]; then
    SUDO=""
  elif command -v sudo >/dev/null 2>&1; then
    SUDO="sudo"
  else
    die "This step needs root. Re-run the script as root, or install sudo first."
  fi
}

pkg_install() {
  # Installs the given packages with the host's package manager.
  ensure_root
  info "Installing missing packages: $*"
  if command -v apt-get >/dev/null 2>&1; then
    $SUDO apt-get update -y || die "apt-get update failed (network or repository problem)."
    $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "$@" \
      || die "Package installation failed: $*"
  elif command -v dnf >/dev/null 2>&1; then
    $SUDO dnf install -y "$@" || die "Package installation failed: $*"
  elif command -v zypper >/dev/null 2>&1; then
    $SUDO zypper --non-interactive install "$@" || die "Package installation failed: $*"
  elif command -v apk >/dev/null 2>&1; then
    $SUDO apk add --no-cache "$@" || die "Package installation failed: $*"
  else
    die "No supported package manager found (apt-get/dnf/zypper/apk).
Install these packages manually, then re-run: $*"
  fi
}

missing_pkgs=()
for cmd in openssl curl; do
  command -v "$cmd" >/dev/null 2>&1 || missing_pkgs+=("$cmd")
done
[ "${#missing_pkgs[@]}" -eq 0 ] || pkg_install "${missing_pkgs[@]}"

if ! command -v docker >/dev/null 2>&1; then
  info "Docker is not installed - installing it with Docker's official script (get.docker.com)."
  ensure_root
  curl -fsSL https://get.docker.com | $SUDO sh \
    || die "Docker installation failed. Install it manually: https://docs.docker.com/engine/install/"
fi

if ! docker compose version >/dev/null 2>&1; then
  info "Docker Compose v2 is missing - installing the compose plugin."
  compose_installed=0
  if command -v apt-get >/dev/null 2>&1; then
    ensure_root
    $SUDO apt-get update -y >/dev/null 2>&1 || true
    if $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y docker-compose-v2 >/dev/null 2>&1; then
      info "Installed docker-compose-v2 from the distro repository."
      compose_installed=1
    fi
  fi
  if [ "$compose_installed" -ne 1 ]; then
    warn "Falling back to Docker's official repository (this may also upgrade the installed Docker engine)."
    ensure_root
    curl -fsSL https://get.docker.com | $SUDO sh \
      || die "Could not install the Compose v2 plugin. Install it manually: https://docs.docker.com/compose/install/linux/"
  fi
fi

if ! docker info >/dev/null 2>&1; then
  if command -v systemctl >/dev/null 2>&1; then
    info "The Docker daemon is not reachable - starting it."
    ensure_root
    $SUDO systemctl enable --now docker 2>/dev/null || true
  fi
  daemon_ready=0
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if docker info >/dev/null 2>&1; then
      daemon_ready=1
      break
    fi
    sleep 3
  done
  if [ "$daemon_ready" -ne 1 ]; then
    die "The Docker daemon is not reachable.
If you ran this script as a normal user, re-run it as root: sudo bash deploy/deploy.sh
(or add yourself to the docker group: sudo usermod -aG docker \$USER, then log in again)
Otherwise inspect the daemon with: journalctl -u docker -e"
  fi
fi

# Refuse to run beside the separate single-purpose media stack.
old_media="$(docker ps -a --format '{{.Names}}' 2>/dev/null | grep -x 'alif-livekit-server\|alif-livekit-redis\|alif-livekit-egress' || true)"
if [ -n "$old_media" ]; then
  die "Containers from the separate media stack exist ($old_media).
Stop it first - it would fight this stack for ports 7881/50000-60000:
  docker compose -f deploy/livekit/docker-compose.yml down"
fi

docker_port_owner() {
  # Prints the name of the running container that publishes host port $1.
  local port="$1" name
  docker ps --format '{{.Names}}' 2>/dev/null | while read -r name; do
    if docker port "$name" 2>/dev/null | grep -qE "^${port}/(tcp|udp) "; then
      printf '%s\n' "$name"
      return 0
    fi
  done
}

for port in 80 443 7881; do
  owner="$(docker_port_owner "$port" || true)"
  if [ -n "$owner" ] \
     && [ "$owner" != "${COMPOSE_NAME}-caddy-1" ] \
     && [ "$owner" != "${COMPOSE_NAME}-livekit-1" ]; then
    die "Port $port is already published by container '$owner'.
Caddy needs 80/443 and LiveKit needs 7881; stop that container first."
  fi
done

# ---------------------------------------------------------------------------
# deploy/.env: create once with generated secrets, then validate on every run
# ---------------------------------------------------------------------------

gen_hex() { openssl rand -hex "$1"; }

fill_if_empty() {
  # Assigns a generated value to an empty KEY= line in the env file.
  local key="$1" value="$2"
  if grep -q "^${key}=$" "$ENV_FILE"; then
    sed -i "s|^${key}=$|${key}=${value}|" "$ENV_FILE"
  fi
}

if [ ! -f "$ENV_FILE" ]; then
  [ -f "$ENV_EXAMPLE" ] || die "Missing template: $ENV_EXAMPLE"
  umask 077
  cp "$ENV_EXAMPLE" "$ENV_FILE"
  info "Created $ENV_FILE (permissions 600) with generated secrets."
  fill_if_empty POSTGRES_PASSWORD "$(gen_hex 32)"
  fill_if_empty POSTGRES_APP_PASSWORD "$(gen_hex 32)"
  fill_if_empty JWT_ACCESS_SECRET "$(gen_hex 32)"
  fill_if_empty JWT_REFRESH_SECRET "$(gen_hex 32)"
  fill_if_empty LIVEKIT_API_KEY "$(gen_hex 16)"
  fill_if_empty LIVEKIT_API_SECRET "$(gen_hex 32)"
  cat <<EOF

Fill in the REQUIRED fields in $ENV_FILE:
  API_DOMAIN, ADMIN_DOMAIN, LIVEKIT_DOMAIN, ACME_EMAIL,
  EGRESS_S3_BUCKET, EGRESS_S3_REGION, EGRESS_S3_ACCESS_KEY,
  EGRESS_S3_SECRET_ACCESS_KEY
  and, for a new database, PLATFORM_OWNER_EMAIL + PLATFORM_OWNER_PASSWORD.

Then point the three DNS names at this server and re-run:
  bash deploy/deploy.sh

EOF
  exit 0
fi

env_get() {
  # Prints the last value assigned to KEY in the env file (empty if absent).
  local key="$1" line k v result=""
  while IFS= read -r line; do
    line="${line#"${line%%[![:space:]]*}"}"
    case "$line" in ''|\#*) continue ;; esac
    case "$line" in *=*) ;; *) continue ;; esac
    k="${line%%=*}"
    v="${line#*=}"
    if [ "$k" = "$key" ]; then
      case "$v" in
        \"*\") v="${v#\"}${v%\"}" ;;
        \'*\') v="${v#\'}${v%\'}" ;;
      esac
      result="$v"
    fi
  done < "$ENV_FILE"
  printf '%s\n' "$result"
}

API_DOMAIN="$(env_get API_DOMAIN)"
ADMIN_DOMAIN="$(env_get ADMIN_DOMAIN)"
LIVEKIT_DOMAIN="$(env_get LIVEKIT_DOMAIN)"
ACME_EMAIL="$(env_get ACME_EMAIL)"
EGRESS_S3_BUCKET="$(env_get EGRESS_S3_BUCKET)"
EGRESS_S3_REGION="$(env_get EGRESS_S3_REGION)"
EGRESS_S3_ACCESS_KEY="$(env_get EGRESS_S3_ACCESS_KEY)"
EGRESS_S3_SECRET_ACCESS_KEY="$(env_get EGRESS_S3_SECRET_ACCESS_KEY)"
PLATFORM_OWNER_EMAIL="$(env_get PLATFORM_OWNER_EMAIL)"
PLATFORM_OWNER_PASSWORD="$(env_get PLATFORM_OWNER_PASSWORD)"
POSTGRES_PASSWORD="$(env_get POSTGRES_PASSWORD)"
POSTGRES_APP_PASSWORD="$(env_get POSTGRES_APP_PASSWORD)"
JWT_ACCESS_SECRET="$(env_get JWT_ACCESS_SECRET)"
JWT_REFRESH_SECRET="$(env_get JWT_REFRESH_SECRET)"
LIVEKIT_API_KEY="$(env_get LIVEKIT_API_KEY)"
LIVEKIT_API_SECRET="$(env_get LIVEKIT_API_SECRET)"
LIVEKIT_USE_EXTERNAL_IP="$(env_get LIVEKIT_USE_EXTERNAL_IP)"
CORS_ORIGIN="$(env_get CORS_ORIGIN)"

reject_placeholder() {
  # $1 = variable name, $2 = value
  case "$2" in
    ''|*change-me*|*example.com*|*example.invalid*|*example.org*|*your-domain*|*YOUR_*|*localhost*)
      die "$1 is not set to a real value in $ENV_FILE." ;;
  esac
}

reject_placeholder API_DOMAIN "$API_DOMAIN"
reject_placeholder ADMIN_DOMAIN "$ADMIN_DOMAIN"
reject_placeholder LIVEKIT_DOMAIN "$LIVEKIT_DOMAIN"
reject_placeholder ACME_EMAIL "$ACME_EMAIL"
reject_placeholder EGRESS_S3_BUCKET "$EGRESS_S3_BUCKET"

for v in "$API_DOMAIN" "$ADMIN_DOMAIN" "$LIVEKIT_DOMAIN"; do
  [[ "$v" =~ ^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)+$ ]] \
    || die "Not a valid hostname: $v"
done
if [ "$API_DOMAIN" = "$ADMIN_DOMAIN" ] || [ "$API_DOMAIN" = "$LIVEKIT_DOMAIN" ] \
   || [ "$ADMIN_DOMAIN" = "$LIVEKIT_DOMAIN" ]; then
  die "API_DOMAIN, ADMIN_DOMAIN and LIVEKIT_DOMAIN must be distinct hostnames."
fi
[[ "$ACME_EMAIL" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] \
  || die "ACME_EMAIL must be a real email address."
[[ "$EGRESS_S3_BUCKET" =~ ^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$ ]] \
  || die "EGRESS_S3_BUCKET looks invalid (lowercase letters, digits, dots, dashes)."
[[ "$EGRESS_S3_REGION" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]] \
  || die "EGRESS_S3_REGION looks invalid (for example us-east-1)."
[ -n "$EGRESS_S3_ACCESS_KEY" ] || die "EGRESS_S3_ACCESS_KEY is empty in $ENV_FILE."
[ -n "$EGRESS_S3_SECRET_ACCESS_KEY" ] || die "EGRESS_S3_SECRET_ACCESS_KEY is empty in $ENV_FILE."

[ -n "$POSTGRES_PASSWORD" ] && [ -n "$POSTGRES_APP_PASSWORD" ] \
  || die "POSTGRES_PASSWORD / POSTGRES_APP_PASSWORD must be set (deploy.sh generates them)."
[ -n "$JWT_ACCESS_SECRET" ] && [ -n "$JWT_REFRESH_SECRET" ] \
  || die "JWT_ACCESS_SECRET / JWT_REFRESH_SECRET must be set (deploy.sh generates them)."
[ -n "$LIVEKIT_API_KEY" ] || die "LIVEKIT_API_KEY is empty in $ENV_FILE."
[ "${#LIVEKIT_API_SECRET}" -ge 32 ] \
  || die "LIVEKIT_API_SECRET must be at least 32 characters (LiveKit requirement)."

if [ -n "$PLATFORM_OWNER_EMAIL" ] || [ -n "$PLATFORM_OWNER_PASSWORD" ]; then
  [ -n "$PLATFORM_OWNER_EMAIL" ] && [ -n "$PLATFORM_OWNER_PASSWORD" ] \
    || die "Set BOTH PLATFORM_OWNER_EMAIL and PLATFORM_OWNER_PASSWORD, or leave both empty."
fi

LIVEKIT_USE_EXTERNAL_IP="${LIVEKIT_USE_EXTERNAL_IP:-true}"
case "$LIVEKIT_USE_EXTERNAL_IP" in
  true|false) ;;
  *) die "LIVEKIT_USE_EXTERNAL_IP must be true or false." ;;
esac

if [ -z "$CORS_ORIGIN" ]; then
  if grep -q "^CORS_ORIGIN=$" "$ENV_FILE"; then
    sed -i "s|^CORS_ORIGIN=$|CORS_ORIGIN=https://${ADMIN_DOMAIN}|" "$ENV_FILE"
    CORS_ORIGIN="https://${ADMIN_DOMAIN}"
    info "CORS_ORIGIN was empty; set it to https://${ADMIN_DOMAIN} in deploy/.env."
  else
    die "CORS_ORIGIN is missing from $ENV_FILE."
  fi
elif ! grep -q "https://${ADMIN_DOMAIN}" <<<"$CORS_ORIGIN"; then
  warn "CORS_ORIGIN does not include https://${ADMIN_DOMAIN}; dashboard login may fail."
fi

# ---------------------------------------------------------------------------
# Host and DNS sanity checks (warnings only; the final HTTPS checks decide)
# ---------------------------------------------------------------------------

if [ -r /proc/meminfo ]; then
  mem_mb="$(awk '/^MemTotal:/ {print int($2/1024); exit}' /proc/meminfo)"
  if [ "${mem_mb:-0}" -lt 3500 ]; then
    warn "Only ~${mem_mb} MB RAM on this host. A room-composite recording needs ~2 GB headroom; add memory or a swap file."
  fi
fi

public_ip="$(curl -fsS --max-time 10 https://api.ipify.org 2>/dev/null || true)"
if [ -z "$public_ip" ]; then
  public_ip="$(curl -fsS --max-time 10 https://ifconfig.me 2>/dev/null || true)"
fi
if [ -n "$public_ip" ] && command -v getent >/dev/null 2>&1; then
  for d in "$API_DOMAIN" "$ADMIN_DOMAIN" "$LIVEKIT_DOMAIN"; do
    resolved="$(getent hosts "$d" 2>/dev/null | awk '{print $1; exit}' || true)"
    if [ -z "$resolved" ]; then
      warn "$d does not resolve from this server yet. HTTPS will fail until DNS is set up."
    elif [ "$resolved" != "$public_ip" ]; then
      warn "$d resolves to $resolved but this server's public IP is $public_ip.
If a CDN proxy is enabled for it, switch it to DNS-only; WebRTC needs direct access."
    fi
  done
fi

cat <<EOF

Deploying Alif (Compose project: ${COMPOSE_NAME})
  API:        https://${API_DOMAIN}
  Admin:      https://${ADMIN_DOMAIN}
  LiveKit:    wss://${LIVEKIT_DOMAIN}
  Recordings: s3://${EGRESS_S3_BUCKET} (${RECORDING_PREFIX}/)
  Webhook:    https://${API_DOMAIN}/api/v1/live/recordings/webhook
  CORS:       ${CORS_ORIGIN}

Firewall: allow TCP 80, 443, 7881 and UDP 50000-60000.
Caddy binds 80/443: no other web server may run on this host.
EOF

# ---------------------------------------------------------------------------
# Render LiveKit/Egress configs (templates stay the single source of truth)
# ---------------------------------------------------------------------------

info "Rendering LiveKit/Egress configs into deploy/runtime/ ..."
mkdir -p "$RUNTIME_DIR"
chmod 700 "$RUNTIME_DIR" 2>/dev/null || true

grep -q -- "$WEBHOOK_ANCHOR" "$LIVEKIT_TEMPLATE" \
  || die "Webhook anchor not found in $LIVEKIT_TEMPLATE; the template changed - update deploy.sh."
# Write in place (never mv/cp) so bind mounts keep pointing at the same inode.
{
  echo "# Rendered by deploy/deploy.sh (webhook -> ${API_DOMAIN}). Do not edit;"
  echo "# re-run deploy/deploy.sh to regenerate."
  sed "s|${WEBHOOK_ANCHOR}|https://${API_DOMAIN}/api/v1/live/recordings/webhook|" "$LIVEKIT_TEMPLATE"
} > "$RUNTIME_DIR/livekit-server.yaml"

grep -q '^  prefix: live-recordings$' "$EGRESS_TEMPLATE" \
  || die "Prefix anchor not found in $EGRESS_TEMPLATE; the template changed - update deploy.sh."
grep -q '^    bucket: alif-local-recordings$' "$EGRESS_TEMPLATE" \
  || die "Bucket anchor not found in $EGRESS_TEMPLATE; the template changed - update deploy.sh."
{
  echo "# Rendered by deploy/deploy.sh (bucket ${EGRESS_S3_BUCKET}/${EGRESS_S3_REGION};"
  echo "# empty worker prefix - the API supplies '${RECORDING_PREFIX}'). Do not edit;"
  echo "# re-run deploy/deploy.sh to regenerate."
  sed -e 's|^  prefix: live-recordings$|  prefix: ""|' \
      -e 's|^  # Keep the key prefix here\. Set app server EGRESS_S3_KEY_PREFIX empty so its$|  # deploy.sh: the worker prefix is empty; the app server owns the prefix.|' \
      -e '\|^  # request filepath does not add a second prefix\. Never set both\.$|d' \
      -e "s|^    bucket: alif-local-recordings\$|    bucket: ${EGRESS_S3_BUCKET}|" \
      -e "s|^    region: us-east-1\$|    region: ${EGRESS_S3_REGION}|" \
      "$EGRESS_TEMPLATE"
} > "$RUNTIME_DIR/egress.yaml"
chmod 644 "$RUNTIME_DIR/livekit-server.yaml" "$RUNTIME_DIR/egress.yaml"

# ---------------------------------------------------------------------------
# Build, start, wait
# ---------------------------------------------------------------------------

info "Validating the Compose file with your env ..."
compose config --quiet || die "Compose configuration is invalid (see errors above)."

info "Building images (cached on re-runs) ..."
compose build || die "Image build failed. See the errors above."

info "Starting the stack ..."
compose up -d || die "docker compose up failed. See the errors above."

wait_for_exit() {
  # Blocks until service $1 exits; returns its exit code (124 = timeout).
  # Keep the deadline arithmetic in its own local statement: within a single
  # local command every argument is expanded before any assignment happens.
  local service="$1" timeout="$2" cid state code
  local deadline=$((SECONDS + timeout))
  while [ "$SECONDS" -lt "$deadline" ]; do
    cid="$(compose ps -aq "$service" 2>/dev/null || true)"
    if [ -n "$cid" ]; then
      state="$(docker inspect -f '{{.State.Status}}' "$cid" 2>/dev/null || true)"
      if [ "$state" = "exited" ]; then
        code="$(docker inspect -f '{{.State.ExitCode}}' "$cid" 2>/dev/null || echo 1)"
        return "$code"
      fi
    fi
    sleep 5
  done
  return 124
}

info "Waiting for the one-shot migration service ..."
migrate_exit=0
wait_for_exit migrate 900 || migrate_exit=$?
if [ "$migrate_exit" -eq 124 ]; then
  compose logs --tail=50 migrate 2>/dev/null || true
  die "Migrations did not finish within 15 minutes. Check the log above, then re-run."
elif [ "$migrate_exit" -ne 0 ]; then
  compose logs --tail=50 migrate 2>/dev/null || true
  die "The migration service failed (exit code $migrate_exit). Check the log above."
fi

wait_for_healthy() {
  # Blocks until service $1 reports healthy; returns 0 or 124 (timeout).
  local service="$1" timeout="$2" cid status
  local deadline=$((SECONDS + timeout))
  while [ "$SECONDS" -lt "$deadline" ]; do
    cid="$(compose ps -aq "$service" 2>/dev/null || true)"
    if [ -n "$cid" ]; then
      status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$cid" 2>/dev/null || true)"
      if [ "$status" = "healthy" ]; then
        return 0
      fi
    fi
    sleep 5
  done
  return 124
}

info "Waiting for the API to become healthy ..."
api_wait=0
wait_for_healthy api 300 || api_wait=$?
if [ "$api_wait" -ne 0 ]; then
  compose logs --tail=50 api 2>/dev/null || true
  compose logs --tail=20 postgres 2>/dev/null || true
  die "The API is not healthy. Check the logs above; common causes: bad database secrets or a failed migration."
fi

caddy_cid="$(compose ps -aq caddy 2>/dev/null || true)"
if [ -z "$caddy_cid" ]; then
  die "The Caddy container was not created."
fi
caddy_state="$(docker inspect -f '{{.State.Status}}' "$caddy_cid" 2>/dev/null || true)"
if [ "$caddy_state" != "running" ]; then
  compose logs --tail=30 caddy 2>/dev/null || true
  die "Caddy is not running (state: ${caddy_state}). Is another web server holding ports 80/443?"
fi

# ---------------------------------------------------------------------------
# Verify through the public HTTPS endpoints
# ---------------------------------------------------------------------------

info "Verifying public HTTPS endpoints (first certificate issuance can take a minute) ..."
if ! api_body="$(curl -fsS --retry 20 --retry-delay 5 --retry-connrefused --max-time 30 \
                   "https://${API_DOMAIN}/health" 2>&1)"; then
  die "Health check failed: https://${API_DOMAIN}/health
${api_body}
Check DNS and certificates: docker compose --env-file deploy/.env -f deploy/docker-compose.prod.yml logs caddy"
fi
info "API health: ${api_body}"

if ! admin_head="$(curl -fsS --retry 20 --retry-delay 5 --retry-connrefused --max-time 30 \
                      "https://${ADMIN_DOMAIN}/" 2>/dev/null | head -c 60)"; then
  die "The admin dashboard is not reachable at https://${ADMIN_DOMAIN}."
fi
info "Admin dashboard responds: ${admin_head}"

livekit_code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 30 "https://${LIVEKIT_DOMAIN}/" 2>/dev/null || echo 000)"
case "$livekit_code" in
  2*|3*|4*) info "LiveKit signaling reachable (HTTP ${livekit_code})." ;;
  *) warn "LiveKit signaling check returned ${livekit_code}. Inspect:
  docker compose --env-file deploy/.env -f deploy/docker-compose.prod.yml logs caddy livekit" ;;
esac

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------

cat <<EOF

======================================================================
 Alif is deployed

 API base URL       https://${API_DOMAIN}/api/v1
 Admin dashboard    https://${ADMIN_DOMAIN}
 LiveKit signaling  wss://${LIVEKIT_DOMAIN}
 Recordings bucket  s3://${EGRESS_S3_BUCKET} (prefix ${RECORDING_PREFIX}/)
EOF
if [ -n "$PLATFORM_OWNER_EMAIL" ]; then
  printf ' Platform owner    %s (seed never resets an existing owner password)\n' "$PLATFORM_OWNER_EMAIL"
fi
cat <<EOF

 Useful commands:
   docker compose --env-file deploy/.env -f deploy/docker-compose.prod.yml ps
   docker compose --env-file deploy/.env -f deploy/docker-compose.prod.yml logs -f api
   docker compose --env-file deploy/.env -f deploy/docker-compose.prod.yml logs -f egress
   Update later: git pull && bash deploy/deploy.sh

 Still manual:
   - S3 bucket CORS must allow GET/HEAD from https://${ADMIN_DOMAIN}
     (deploy/livekit/s3-cors.example.json) and the lifecycle policy
     (deploy/livekit/s3-lifecycle.example.json).
   - Android builds: set EXPO_PUBLIC_API_URL to https://${API_DOMAIN}/api/v1
     when building the APK (mobile/.env locally, or the
     alif_android_production group in Codemagic).
   - Backups: the docker volumes ${COMPOSE_NAME}_postgres_data and
     ${COMPOSE_NAME}_api_uploads hold your data.
   - Once the owner can sign in, you may remove PLATFORM_OWNER_EMAIL and
     PLATFORM_OWNER_PASSWORD from deploy/.env and re-run this script.
======================================================================
EOF

info "Done."
