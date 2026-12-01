set -eu

if { [ -n "${PLATFORM_OWNER_EMAIL:-}" ] && [ -z "${PLATFORM_OWNER_PASSWORD:-}" ]; } ||
   { [ -z "${PLATFORM_OWNER_EMAIL:-}" ] && [ -n "${PLATFORM_OWNER_PASSWORD:-}" ]; }; then
    echo "Set both PLATFORM_OWNER_EMAIL and PLATFORM_OWNER_PASSWORD, or leave both empty." >&2
    exit 1
fi

./node_modules/.bin/prisma migrate deploy

if [ -n "${PLATFORM_OWNER_EMAIL:-}" ]; then
    npm run prisma:seed
fi
