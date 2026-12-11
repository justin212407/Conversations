# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.4.1 --activate

FROM base AS services
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY packages/typescript-config ./packages/typescript-config
COPY packages/eslint-config ./packages/eslint-config
COPY packages/shared ./packages/shared
COPY packages/database ./packages/database
COPY packages/service-runtime ./packages/service-runtime
COPY packages/voice-provider ./packages/voice-provider
COPY apps/api ./apps/api
COPY apps/worker ./apps/worker
COPY apps/realtime ./apps/realtime
RUN pnpm install --frozen-lockfile
RUN pnpm --filter '@conversations/*' -r build
ENV NODE_ENV=production HOST=0.0.0.0
USER node
CMD ["node", "apps/api/dist/index.js"]

# Local development frontend target used explicitly by docker-compose.yml.
FROM base AS frontend
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @conversations/shared build
ENV NODE_ENV=development
EXPOSE 3000
CMD ["pnpm", "--filter", "web", "dev", "--hostname", "0.0.0.0"]

# Production web build stage: excludes apps/widget and packages/backend and accepts only public build args.
FROM base AS web-builder
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY packages/typescript-config ./packages/typescript-config
COPY packages/eslint-config ./packages/eslint-config
COPY packages/ui ./packages/ui
COPY packages/shared ./packages/shared
COPY apps/web ./apps/web
RUN pnpm install --frozen-lockfile
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in
ARG NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up
ARG NEXT_PUBLIC_SENTRY_DSN
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY} \
    NEXT_PUBLIC_CLERK_SIGN_IN_URL=${NEXT_PUBLIC_CLERK_SIGN_IN_URL} \
    NEXT_PUBLIC_CLERK_SIGN_UP_URL=${NEXT_PUBLIC_CLERK_SIGN_UP_URL} \
    NEXT_PUBLIC_SENTRY_DSN=${NEXT_PUBLIC_SENTRY_DSN} \
    NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter web build && mkdir -p apps/web/public apps/web/.next/cache

# Production web runtime stage: non-root Next.js server with configurable HOST and PORT.
FROM base AS web
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    NEXT_TELEMETRY_DISABLED=1
RUN mkdir -p /app/apps/web /app/packages/shared /app/packages/ui \
    && chown node:node /app /app/apps /app/apps/web /app/packages /app/packages/shared /app/packages/ui
COPY --from=web-builder --chown=node:node /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=web-builder --chown=node:node /app/node_modules ./node_modules
COPY --from=web-builder --chown=node:node /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=web-builder --chown=node:node /app/packages/shared/dist ./packages/shared/dist
COPY --from=web-builder --chown=node:node /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=web-builder --chown=node:node /app/packages/ui/package.json ./packages/ui/package.json
COPY --from=web-builder --chown=node:node /app/packages/ui/src ./packages/ui/src
COPY --from=web-builder --chown=node:node /app/packages/ui/node_modules ./packages/ui/node_modules
COPY --from=web-builder --chown=node:node /app/apps/web/package.json ./apps/web/package.json
COPY --from=web-builder --chown=node:node /app/apps/web/next.config.mjs ./apps/web/next.config.mjs
COPY --from=web-builder --chown=node:node /app/apps/web/public ./apps/web/public
COPY --from=web-builder --chown=node:node /app/apps/web/.next ./apps/web/.next
COPY --from=web-builder --chown=node:node /app/apps/web/node_modules ./apps/web/node_modules
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in
ARG NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up
ARG NEXT_PUBLIC_SENTRY_DSN
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY} \
    NEXT_PUBLIC_CLERK_SIGN_IN_URL=${NEXT_PUBLIC_CLERK_SIGN_IN_URL} \
    NEXT_PUBLIC_CLERK_SIGN_UP_URL=${NEXT_PUBLIC_CLERK_SIGN_UP_URL} \
    NEXT_PUBLIC_SENTRY_DSN=${NEXT_PUBLIC_SENTRY_DSN}
USER node
EXPOSE 3000
CMD ["sh", "-c", "exec ./apps/web/node_modules/.bin/next start apps/web --hostname \"${HOST:-0.0.0.0}\" --port \"${PORT:-3000}\""]
