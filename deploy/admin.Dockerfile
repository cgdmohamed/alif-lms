# Admin dashboard image: Vite build -> nginx static hosting with SPA fallback.
# Build context must be the repository root (docker-compose.prod.yml sets it),
# because @alif/activities is a file: dependency resolved from ../shared and
# two components import mobile/assets/images/alif-logo.png.

FROM node:24-bookworm-slim AS build

WORKDIR /app/shared/activities
COPY shared/activities/package*.json shared/activities/tsconfig.json ./
COPY shared/activities/src ./src
# Installs typescript so the file: dependency's prepare step can compile dist.
RUN npm ci --include=dev

WORKDIR /app/admin-web
COPY admin-web/package.json admin-web/package-lock.json ./
# Packs shared/activities into node_modules, running its prepare build.
RUN npm ci
COPY admin-web ./
# Two dashboard components import the shared Alif logo from the mobile assets.
COPY mobile/assets/images/alif-logo.png /app/mobile/assets/images/alif-logo.png

ARG VITE_API_URL
RUN test -n "${VITE_API_URL}" \
    || { echo 'VITE_API_URL build arg is required (set API_DOMAIN in deploy/.env)'; exit 1; }
RUN VITE_API_URL="${VITE_API_URL}" npm run build

FROM nginx:alpine
COPY deploy/admin.nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/admin-web/dist /usr/share/nginx/html
EXPOSE 80
