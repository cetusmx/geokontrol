FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app

FROM base AS build
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/tsconfig.json ./packages/core/
COPY packages/telemetry/package.json packages/telemetry/tsconfig.json ./packages/telemetry/
COPY packages/analysis/package.json packages/analysis/tsconfig.json ./packages/analysis/
COPY packages/fuel/package.json packages/fuel/tsconfig.json ./packages/fuel/
COPY apps/api/package.json apps/api/tsconfig.json ./apps/api/
COPY apps/worker/package.json apps/worker/tsconfig.json ./apps/worker/
RUN pnpm install --frozen-lockfile

COPY packages/core/src ./packages/core/src
COPY packages/telemetry/src ./packages/telemetry/src
COPY packages/analysis/src ./packages/analysis/src
COPY packages/fuel/src ./packages/fuel/src
COPY apps/api/src ./apps/api/src
COPY apps/worker/src ./apps/worker/src
COPY infra/migrations ./infra/migrations

RUN pnpm --filter @geokontrol/core build && \
    pnpm --filter @geokontrol/telemetry build && \
    pnpm --filter @geokontrol/analysis build && \
    pnpm --filter @geokontrol/fuel build && \
    pnpm --filter @geokontrol/api build && \
    pnpm --filter @geokontrol/worker build

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/core/package.json ./packages/core/package.json
COPY --from=build /app/packages/core/dist ./packages/core/dist
COPY --from=build /app/packages/core/node_modules ./packages/core/node_modules
COPY --from=build /app/packages/telemetry/package.json ./packages/telemetry/package.json
COPY --from=build /app/packages/telemetry/dist ./packages/telemetry/dist
COPY --from=build /app/packages/telemetry/node_modules ./packages/telemetry/node_modules
COPY --from=build /app/packages/analysis/package.json ./packages/analysis/package.json
COPY --from=build /app/packages/analysis/dist ./packages/analysis/dist
COPY --from=build /app/packages/analysis/node_modules ./packages/analysis/node_modules
COPY --from=build /app/packages/fuel/package.json ./packages/fuel/package.json
COPY --from=build /app/packages/fuel/dist ./packages/fuel/dist
COPY --from=build /app/packages/fuel/node_modules ./packages/fuel/node_modules
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/worker/package.json ./apps/worker/package.json
COPY --from=build /app/apps/worker/dist ./apps/worker/dist
COPY --from=build /app/apps/worker/node_modules ./apps/worker/node_modules
COPY --from=build /app/infra/migrations ./infra/migrations

CMD ["node", "apps/api/dist/server.js"]
