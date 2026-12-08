FROM node:22-alpine AS build
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app

ARG VITE_API_BASE_URL=/api/v1
ARG VITE_APP_TIMEZONE=America/Mexico_City
ARG VITE_GOOGLE_MAPS_API_KEY=
ARG VITE_DEFAULT_MAP_CENTER_LAT=21.1219
ARG VITE_DEFAULT_MAP_CENTER_LNG=-101.6824
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_APP_TIMEZONE=$VITE_APP_TIMEZONE \
    VITE_GOOGLE_MAPS_API_KEY=$VITE_GOOGLE_MAPS_API_KEY \
    VITE_DEFAULT_MAP_CENTER_LAT=$VITE_DEFAULT_MAP_CENTER_LAT \
    VITE_DEFAULT_MAP_CENTER_LNG=$VITE_DEFAULT_MAP_CENTER_LNG

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/tsconfig.json ./packages/core/
COPY apps/web/package.json apps/web/tsconfig.json ./apps/web/
RUN pnpm install --frozen-lockfile

COPY packages/core/src ./packages/core/src
COPY apps/web ./apps/web
RUN pnpm --filter @geokontrol/core build && pnpm --filter @geokontrol/web build

FROM caddy:2-alpine
COPY infra/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /usr/share/caddy
EXPOSE 80 443
