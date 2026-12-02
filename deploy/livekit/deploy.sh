#!/usr/bin/env bash
# Alif media-host deployment: LiveKit + Redis + Egress + Caddy (automatic
# HTTPS signaling) on a DEDICATED media VPS - the two-server setup.
#
# The API, admin dashboard, and PostgreSQL run on a different host
# (deploy/deploy.sh or Coolify). After deploying here, set the same
# LIVEKIT_API_KEY / LIVEKIT_API_SECRET pair (and LIVEKIT_URL, EGRESS_S3_*)
# on the API host and redeploy it there.
#
# Usage:
#   bash deploy/livekit/deploy.sh      first run: creates deploy/livekit/.env, then deploys
#   bash deploy/livekit/deploy.sh      re-run any time: idempotent
#
# Server prerequisites:
#   - Linux with root or sudo; the script installs what is missing before
#     deploying (openssl/curl via the distro package manager, Docker Engine
#     + Compose v2 via Docker's official get.docker.com script)
#   - DNS A record for LIVEKIT_DOMAIN -> this server ("DNS only", no CDN proxy)
#   - Firewall open on TCP 80, 443, 7881 and UDP 50000-60000
#
# Do not run this on a host that already runs the single-server alif-prod
# stack: it contains LiveKit and Egress already, and the two stacks would
# fight for ports 80/443/7881 and the WebRTC UDP range.

# Re-exec under bash when started with sh (the script uses bash features).
if [ -z "${BASH_VERSION:-}" ]; then
  if command -v bash >/dev/null 2>&1; then
    exec bash "$0" "$@"
  fi
  echo "Run this script with bash: bash deploy/livekit/deploy.sh" >&2
  exit 1
fi

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$SCRIPT_DIR/.env"
ENV_EXAMPLE="$SCRIPT_DIR/.env.prod.example"
COMPOSE_FILE="$SCRIPT_DIR/docker-compose.prod.yml"
RUNTIME_DIR="$SCRIPT_DIR/runtime"
LIVEKIT_TEMPLATE="$SCRIPT_DIR/livekit-server.yaml"
EGRESS_TEMPLATE="$SCRIPT_DIR/egress.yaml"
WEBHOOK_ANCHOR="https://api.example.invalid/api/v1/live/recordings/webhook"
RECORDING_PREFIX="live-recordings"
COMPOSE_NAME="alif-media"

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
Usage: bash deploy/livekit/deploy.sh

Deploys the Alif media stack on one (dedicated) server:
  LiveKit + Redis + Egress + Caddy (automatic HTTPS for signaling).

First run creates deploy/livekit/.env (from deploy/livekit/.env.prod.example)
with generated LiveKit credentials and exits; fill in the REQUIRED fields,
then run the script again. Afterwards set the same LIVEKIT_API_KEY /
LIVEKIT_API_SECRET pair on the API host and redeploy it there.

Requires:  root or sudo. Docker + Compose v2, openssl and curl are
           installed automatically when missing.
DNS:       LIVEKIT_DOMAIN -> this server (A record; DNS-only, no CDN proxy).
           API_DOMAIN -> the API host (webhook target).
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
If you ran this script as a normal user, re-run it as root: sudo bash deploy/livekit/deploy.sh
(or add yourself to the docker group: sudo usermod -aG docker \$USER, then log in again)
Otherwise inspect the daemon with: journalctl -u docker -e"
  fi
fi

# This script is only for a DEDICATED media host.
if docker ps -a --format '{{.Names}}' 2>/dev/null | grep -q '^alif-prod-'; then
  die "This host already runs the single-server stack (alif-prod-* containers).
That stack includes LiveKit and Egress; this script is for a separate media host."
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
# deploy/livekit/.env: create once with generated credentials, then validate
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
  info "Created $ENV_FILE (permissions 600) with generated LiveKit credentials."
  fill_if_empty LIVEKIT_API_KEY "$(gen_hex 16)"
  fill_if_empty LIVEKIT_API_SECRET "$(gen_hex 32)"
  cat <<EOF

Fill in the REQUIRED fields in $ENV_FILE:
  LIVEKIT_DOMAIN, API_DOMAIN, ACME_EMAIL,
  EGRESS_S3_BUCKET, EGRESS_S3_REGION, EGRESS_S3_ACCESS_KEY,
  EGRESS_S3_SECRET_ACCESS_KEY.

Then point LIVEKIT_DOMAIN at this server (DNS A record, DNS-only) and re-run:
  bash deploy/livekit/deploy.sh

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

LIVEKIT_DOMAIN="$(env_get LIVEKIT_DOMAIN)"
API_DOMAIN="$(env_get API_DOMAIN)"
ACME_EMAIL="$(env_get ACME_EMAIL)"
EGRESS_S3_BUCKET="$(env_get EGRESS_S3_BUCKET)"
EGRESS_S3_REGION="$(env_get EGRESS_S3_REGION)"
EGRESS_S3_ACCESS_KEY="$(env_get EGRESS_S3_ACCESS_KEY)"
EGRESS_S3_SECRET_ACCESS_KEY="$(env_get EGRESS_S3_SECRET_ACCESS_KEY)"
LIVEKIT_API_KEY="$(env_get LIVEKIT_API_KEY)"
LIVEKIT_API_SECRET="$(env_get LIVEKIT_API_SECRET)"
LIVEKIT_USE_EXTERNAL_IP="$(env_get LIVEKIT_USE_EXTERNAL_IP)"

reject_placeholder() {
  # $1 = variable name, $2 = value
  case "$2" in
    ''|*change-me*|*example.com*|*example.invalid*|*example.org*|*your-domain*|*YOUR_*|*localhost*)
      die "$1 is not set to a real value in $ENV_FILE." ;;
  esac
}

reject_placeholder LIVEKIT_DOMAIN "$LIVEKIT_DOMAIN"
reject_placeholder API_DOMAIN "$API_DOMAIN"
reject_placeholder ACME_EMAIL "$ACME_EMAIL"
reject_placeholder EGRESS_S3_BUCKET "$EGRESS_S3_BUCKET"

for v in "$LIVEKIT_DOMAIN" "$API_DOMAIN"; do
  [[ "$v" =~ ^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)+$ ]] \
    || die "Not a valid hostname: $v"
done
if [ "$LIVEKIT_DOMAIN" = "$API_DOMAIN" ]; then
  die "LIVEKIT_DOMAIN and API_DOMAIN must be distinct (this host vs the API host)."
fi
[[ "$ACME_EMAIL" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] \
  || die "ACME_EMAIL must be a real email address."
[[ "$EGRESS_S3_BUCKET" =~ ^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$ ]] \
  || die "EGRESS_S3_BUCKET looks invalid (lowercase letters, digits, dots, dashes)."
[[ "$EGRESS_S3_REGION" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]] \
  || die "EGRESS_S3_REGION looks invalid (for example us-east-1)."
[ -n "$EGRESS_S3_ACCESS_KEY" ] || die "EGRESS_S3_ACCESS_KEY is empty in $ENV_FILE."
[ -n "$EGRESS_S3_SECRET_ACCESS_KEY" ] || die "EGRESS_S3_SECRET_ACCESS_KEY is empty in $ENV_FILE."

[ -n "$LIVEKIT_API_KEY" ] || die "LIVEKIT_API_KEY is empty in $ENV_FILE (deploy.sh generates it)."
[ "${#LIVEKIT_API_SECRET}" -ge 32 ] \
  || die "LIVEKIT_API_SECRET must be at least 32 characters (LiveKit requirement)."

LIVEKIT_USE_EXTERNAL_IP="${LIVEKIT_USE_EXTERNAL_IP:-true}"
case "$LIVEKIT_USE_EXTERNAL_IP" in
  true|false) ;;
  *) die "LIVEKIT_USE_EXTERNAL_IP must be true or false." ;;
esac

# ---------------------------------------------------------------------------
# Host and DNS sanity checks (warnings only; the final HTTPS check decides)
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
  resolved="$(getent hosts "$LIVEKIT_DOMAIN" 2>/dev/null | awk '{print $1; exit}' || true)"
  if [ -z "$resolved" ]; then
    warn "$LIVEKIT_DOMAIN does not resolve from this server yet. HTTPS will fail until DNS is set up."
  elif [ "$resolved" != "$public_ip" ]; then
    warn "$LIVEKIT_DOMAIN resolves to $resolved but this server's public IP is $public_ip.
If a CDN proxy is enabled for it, switch it to DNS-only; WebRTC needs direct access."
  fi
  api_resolved="$(getent hosts "$API_DOMAIN" 2>/dev/null | awk '{print $1; exit}' || true)"
  if [ -z "$api_resolved" ]; then
    warn "$API_DOMAIN does not resolve from this server. Recording webhooks cannot be delivered."
  fi
fi

cat <<EOF

Deploying the Alif media stack (Compose project: ${COMPOSE_NAME})
  Signaling:  wss://${LIVEKIT_DOMAIN}
  Webhook ->  https://${API_DOMAIN}/api/v1/live/recordings/webhook
  Recordings: s3://${EGRESS_S3_BUCKET} (${RECORDING_PREFIX}/)

Firewall: allow TCP 80, 443, 7881 and UDP 50000-60000.
Caddy binds 80/443: no other web server may run on this host.
EOF

# ---------------------------------------------------------------------------
# Render LiveKit/Egress configs (templates stay the single source of truth)
# ---------------------------------------------------------------------------

info "Rendering LiveKit/Egress configs into deploy/livekit/runtime/ ..."
mkdir -p "$RUNTIME_DIR"
chmod 700 "$RUNTIME_DIR" 2>/dev/null || true

grep -q -- "$WEBHOOK_ANCHOR" "$LIVEKIT_TEMPLATE" \
  || die "Webhook anchor not found in $LIVEKIT_TEMPLATE; the template changed - update deploy.sh."
# Write in place (never mv/cp) so bind mounts keep pointing at the same inode.
{
  echo "# Rendered by deploy/livekit/deploy.sh (webhook -> ${API_DOMAIN}). Do not edit;"
  echo "# re-run deploy/livekit/deploy.sh to regenerate."
  sed "s|${WEBHOOK_ANCHOR}|https://${API_DOMAIN}/api/v1/live/recordings/webhook|" "$LIVEKIT_TEMPLATE"
} > "$RUNTIME_DIR/livekit-server.yaml"

grep -q '^  prefix: live-recordings$' "$EGRESS_TEMPLATE" \
  || die "Prefix anchor not found in $EGRESS_TEMPLATE; the template changed - update deploy.sh."
grep -q '^    bucket: alif-local-recordings$' "$EGRESS_TEMPLATE" \
  || die "Bucket anchor not found in $EGRESS_TEMPLATE; the template changed - update deploy.sh."
{
  echo "# Rendered by deploy/livekit/deploy.sh (bucket ${EGRESS_S3_BUCKET}/${EGRESS_S3_REGION};"
  echo "# empty worker prefix - the API supplies '${RECORDING_PREFIX}'). Do not edit;"
  echo "# re-run deploy/livekit/deploy.sh to regenerate."
  sed -e 's|^  prefix: live-recordings$|  prefix: ""|' \
      -e 's|^  # Keep the key prefix here\. Set app server EGRESS_S3_KEY_PREFIX empty so its$|  # deploy.sh: the worker prefix is empty; the app server owns the prefix.|' \
      -e '\|^  # request filepath does not add a second prefix\. Never set both\.$|d' \
      -e "s|^    bucket: alif-local-recordings\$|    bucket: ${EGRESS_S3_BUCKET}|" \
      -e "s|^    region: us-east-1\$|    region: ${EGRESS_S3_REGION}|" \
      "$EGRESS_TEMPLATE"
} > "$RUNTIME_DIR/egress.yaml"
chmod 644 "$RUNTIME_DIR/livekit-server.yaml" "$RUNTIME_DIR/egress.yaml"

# ---------------------------------------------------------------------------
# Start and wait (all images are pulled, none are built)
# ---------------------------------------------------------------------------

info "Validating the Compose file with your env ..."
compose config --quiet || die "Compose configuration is invalid (see errors above)."

info "Starting the media stack (pulls images on the first run) ..."
compose up -d || die "docker compose up failed. See the errors above."

wait_for_running() {
  # Blocks until service $1 is running; dies with logs if it exits.
  local service="$1" timeout="$2" cid state
  local deadline=$((SECONDS + timeout))
  while [ "$SECONDS" -lt "$deadline" ]; do
    cid="$(compose ps -aq "$service" 2>/dev/null || true)"
    if [ -n "$cid" ]; then
      state="$(docker inspect -f '{{.State.Status}}' "$cid" 2>/dev/null || true)"
      if [ "$state" = "running" ]; then
        return 0
      fi
      if [ "$state" = "exited" ]; then
        compose logs --tail=30 "$service" 2>/dev/null || true
        die "The $service container exited. Check the log above."
      fi
    fi
    sleep 5
  done
  return 124
}

info "Waiting for the media stack to come up ..."
for svc in livekit egress caddy; do
  wait_for_running "$svc" 300 || die "$svc did not reach the running state within 5 minutes."
done

# ---------------------------------------------------------------------------
# Verify through the public HTTPS endpoint
# ---------------------------------------------------------------------------

info "Verifying public HTTPS signaling (first certificate issuance can take a minute) ..."
livekit_code="$(curl -sS -o /dev/null -w '%{http_code}' --retry 20 --retry-delay 5 --retry-connrefused \
                  --max-time 30 "https://${LIVEKIT_DOMAIN}/" 2>/dev/null || echo 000)"
case "$livekit_code" in
  2*|3*|4*) info "LiveKit signaling reachable (HTTP ${livekit_code})." ;;
  *)
    compose logs --tail=30 caddy livekit 2>/dev/null || true
    die "Signaling check failed: https://${LIVEKIT_DOMAIN}/ returned ${livekit_code}.
Check DNS and the certificate, then the logs above."
    ;;
esac

if ! curl -fsS --max-time 15 "https://${API_DOMAIN}/health" >/dev/null 2>&1; then
  warn "The API host did not answer https://${API_DOMAIN}/health yet.
Recording webhooks will fail until the API is deployed and reachable there."
fi

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------

cat <<EOF

======================================================================
 Alif media stack deployed

 LiveKit signaling  wss://${LIVEKIT_DOMAIN}
 Recordings bucket  s3://${EGRESS_S3_BUCKET} (${RECORDING_PREFIX}/)
 Webhook target     https://${API_DOMAIN}/api/v1/live/recordings/webhook

 On the API host, set (deploy/.env there, or the Coolify variables):
   LIVEKIT_URL=wss://${LIVEKIT_DOMAIN}
   LIVEKIT_API_KEY / LIVEKIT_API_SECRET = the SAME pair generated in
   deploy/livekit/.env on this host
   EGRESS_S3_BUCKET / EGRESS_S3_REGION / EGRESS_S3_ACCESS_KEY /
   EGRESS_S3_SECRET_ACCESS_KEY = the same bucket and credential
 then redeploy the API (bash deploy/deploy.sh there).

 Useful commands:
   docker compose --env-file deploy/livekit/.env -f deploy/livekit/docker-compose.prod.yml ps
   docker compose --env-file deploy/livekit/.env -f deploy/livekit/docker-compose.prod.yml logs -f livekit
   docker compose --env-file deploy/livekit/.env -f deploy/livekit/docker-compose.prod.yml logs -f egress
   Update later: git pull && bash deploy/livekit/deploy.sh

 Backups: recordings live in the S3 bucket; redis_data only holds live
 room state. Keep a copy of deploy/livekit/.env (the LiveKit key pair).
======================================================================
EOF

info "Done."
