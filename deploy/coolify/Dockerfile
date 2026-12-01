FROM node:24-bookworm-slim AS base
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

FROM base AS build
WORKDIR /app/shared/activities
COPY shared/activities/package*.json shared/activities/tsconfig.json ./
COPY shared/activities/src ./src
RUN npm ci --include=dev

WORKDIR /app/server
COPY server/package*.json ./
COPY server/prisma ./prisma
RUN npm ci --include=dev && npm run prisma:generate
COPY server/tsconfig.json ./
COPY server/src ./src
RUN npm run build

FROM build AS migration
COPY deploy/coolify/migrate.sh /usr/local/bin/alif-migrate
USER node
CMD ["sh", "/usr/local/bin/alif-migrate"]

FROM build AS production-dependencies
RUN npm prune --omit=dev --ignore-scripts

FROM base AS api
ENV NODE_ENV=production PORT=4000 MEDIA_DIR=/app/server/uploads
WORKDIR /app/server
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node uploads
COPY --from=production-dependencies /app/server/node_modules ./node_modules
COPY --from=build /app/shared/activities/package.json /app/shared/activities/package.json
COPY --from=build /app/shared/activities/dist /app/shared/activities/dist
COPY --from=build /app/server/dist ./dist
COPY server/package.json ./
COPY server/assets ./assets
USER node
EXPOSE 4000
CMD ["node", "dist/server.js"]

FROM postgres:16-alpine AS database
COPY --chmod=0644 deploy/coolify/init-app-role.sh /docker-entrypoint-initdb.d/10-app-role.sh
