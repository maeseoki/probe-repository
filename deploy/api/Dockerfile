# Multi-stage Docker image for @probe/api (Node.js 24 LTS)
# Strictly read-only API service: contains zero original PDFs, zero corpus/, and zero media assets.
FROM node:24-alpine AS builder
WORKDIR /app

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@11.5.1 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/tsconfig.json ./packages/core/
COPY packages/core/src ./packages/core/src
COPY packages/retrieval/package.json packages/retrieval/tsconfig.json ./packages/retrieval/
COPY packages/retrieval/src ./packages/retrieval/src
COPY packages/api/package.json packages/api/tsconfig.json ./packages/api/
COPY packages/api/src ./packages/api/src

RUN pnpm install --frozen-lockfile --offline || pnpm install --frozen-lockfile
RUN pnpm --filter @probe/core build && pnpm --filter @probe/retrieval build && pnpm --filter @probe/api build
RUN pnpm --filter @probe/api --legacy deploy --prod /prod/api

FROM node:24-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PROBE_API_HOST=0.0.0.0 \
    PROBE_API_PORT=4380 \
    PROBE_API_BUNDLE_PATH=/data/api-bundle/retrieval-bundle.json.gz

COPY --from=builder /prod/api ./

RUN mkdir -p /data/api-bundle && chown -R node:node /app /data/api-bundle
USER node

EXPOSE 4380

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PROBE_API_PORT || 4380) + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server.js"]
