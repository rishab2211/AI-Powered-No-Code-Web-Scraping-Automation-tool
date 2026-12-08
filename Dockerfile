# syntax=docker/dockerfile:1

# Prisma needs openssl present at generate time to pick the right query engine.
FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

FROM base AS deps
WORKDIR /app
# Chromium comes from apt in the runner stage, so skip Puppeteer's download.
ENV PUPPETEER_SKIP_DOWNLOAD=true
COPY package.json package-lock.json ./
RUN npm ci

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
ENV PUPPETEER_SKIP_DOWNLOAD=true

RUN npx prisma generate
RUN npm run build

FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PUPPETEER_SKIP_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

RUN apt-get update && apt-get install -y --no-install-recommends \
  chromium \
  fonts-liberation \
  ca-certificates \
  curl \
  && rm -rf /var/lib/apt/lists/*

RUN groupadd -r flowcraft && useradd -r -g flowcraft -m flowcraft

COPY --from=builder --chown=flowcraft:flowcraft /app/public ./public
COPY --from=builder --chown=flowcraft:flowcraft /app/.next/standalone ./
COPY --from=builder --chown=flowcraft:flowcraft /app/.next/static ./.next/static
COPY --from=builder --chown=flowcraft:flowcraft /app/prisma ./prisma
COPY --from=builder --chown=flowcraft:flowcraft /app/src ./src
COPY --from=builder --chown=flowcraft:flowcraft /app/tsconfig.json ./tsconfig.json
COPY --from=builder --chown=flowcraft:flowcraft /app/package.json ./package.json
COPY --from=builder --chown=flowcraft:flowcraft /app/node_modules ./node_modules

USER flowcraft

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "server.js"]
