# One image for API and worker. The Compose `command` selects which one runs.
FROM node:26.15.0-bookworm-slim AS base
RUN npm install --global pnpm@12.18.0
WORKDIR /repo

# Dependencies change far less often than code. Fetching them from the lockfile alone keeps this
# layer cached across code changes, so ordinary rebuilds skip the download.
FROM base AS deps
# The Prisma migration engine, used by the `migrate` target, needs OpenSSL.
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN pnpm fetch

FROM deps AS build
COPY . .
RUN pnpm install --offline --frozen-lockfile --filter "@zewarhub/api..."
RUN pnpm --filter @zewarhub/contracts build
RUN pnpm --filter @zewarhub/api db:generate
RUN pnpm --filter @zewarhub/api build
RUN pnpm --filter @zewarhub/api deploy --prefer-offline --prod --legacy /out

# Applies migrations with the owner role, then exits. It needs the Prisma CLI, unlike runtime.
FROM build AS migrate
WORKDIR /repo/apps/api
USER node
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

FROM node:26.15.0-bookworm-slim AS runtime
ENV NODE_ENV=production
# The worker converts product videos with ffmpeg, always called with argument arrays.
RUN apt-get update -y && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/package.json ./package.json
COPY --from=build --chown=node:node /repo/apps/api/dist ./dist
# Fonts for Urdu PDF reports (SIL Open Font License, see assets/fonts/OFL.txt).
COPY --from=build --chown=node:node /repo/apps/api/assets ./assets
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.API_PORT||4000)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "dist/main.js"]
