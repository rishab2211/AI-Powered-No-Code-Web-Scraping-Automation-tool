# Environment, Configuration & Deployment Runbook

## 1. Executive Summary

This runbook provides verified operational procedures for configuring, launching, deploying, and health-checking **FlowCraft**. It distinguishes between variables actively read by the runtime versus unused legacy keys found in configuration templates.

---

## 2. Environment Variable Matrix: Codebase Audit

Our codebase audit cross-referenced every variable in [`.env.example`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/.env.example) against all `process.env` calls in [`src/`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src):

### 2.1 Active Runtime Variables (Required for Operation)

| Variable Name | Code Location | Type & Sensitivity | Safe Dummy Value | Functional Impact |
| :--- | :--- | :--- | :--- | :--- |
| `DATABASE_URL` | [`prisma/schema.prisma:10`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/prisma/schema.prisma#L10) | Connection String (**Secret**) | `"file:./dev.db"` | Prisma connection string. Required to boot. |
| `JWT_SECRET` | [`src/lib/jwt.ts:4`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/lib/jwt.ts#L4) | String 32+ chars (**Secret**) | `"super-secret-jwt-key-min-32-chars-test"` | Secret key used to sign HS256 authentication cookies. Fallback string exists in code if omitted. |
| `ENCRYPTION_SECRET_KEY` | [`src/lib/encryption.ts:8`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/lib/encryption.ts#L8) | 64 Hex Characters (**Strict Secret**) | `f7a2b91c8...` *(64 hex chars)* | AES-256-CBC key for credential encryption. **Must be exactly 32 bytes (64 hex characters)**. If lost, database credentials cannot be decrypted. |
| `API_SECRET` | [`src/lib/apiAuth.ts:4`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/lib/apiAuth.ts#L4) | String (**Secret**) | `"internal-cron-secret-token-32char"` | Authorizes automated cron triggers and `/api/workflows/execute`. |
| `NEXT_PUBLIC_APP_URL` | [`src/lib/helper.ts:60`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/lib/helper.ts#L60) | URL String (Public) | `"http://localhost:3000"` | Base URL used to construct internal execution trigger fetches. |
| `STRIPE_SECRET_KEY` | [`src/actions/billing/purchaseCredits.ts:20`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/actions/billing/purchaseCredits.ts#L20) | Stripe Key (**Secret**) | `"sk_test_..."` | Required to create Stripe Checkout sessions. Throws error if unset when buying credits. |
| `STRIPE_WEBHOOK_SECRET`| [`src/app/api/stripe/webhook/route.ts:12`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api/stripe/webhook/route.ts#L12) | Webhook Secret (**Secret**) | `"whsec_..."` | Verifies HMAC signature on incoming Stripe billing events. |
| `PUPPETEER_EXECUTABLE_PATH` | [`src/lib/workflow/executor/LaunchBrowserExecutor.ts:18`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/lib/workflow/executor/LaunchBrowserExecutor.ts#L18) | Path (Public) | `"/usr/bin/chromium"` | Points Puppeteer to system Chromium in Docker containers. |
| `PUPPETEER_HEADLESS` | [`src/lib/workflow/executor/LaunchBrowserExecutor.ts:10`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/lib/workflow/executor/LaunchBrowserExecutor.ts#L10) | Boolean String (Public) | `"true"` | When set to `"false"`, launches visible desktop browser for debugging. |
| `NODE_ENV` | [`src/lib/auth.ts:40`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/lib/auth.ts#L40) | String (System) | `"production"` | Controls `secure: true` cookie flag and Prisma global caching. |

### 2.2 Vestigial / Unused Template Variables

> [!WARNING]
> **Audit Finding (Interview Trap)**: 
> The following variables are present in `.env.example`, but **are never read by application code**:
> 1. `GEMINI_API_KEY`: In FlowCraft, Gemini AI keys are **never read from `process.env`**. They are read dynamically from the user's encrypted database vault ([`Credential`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/prisma/schema.prisma#L100)) during phase execution in [`ExtractDataWithAiExecutor.ts:34`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/lib/workflow/executor/ExtractDataWithAiExecutor.ts#L34).
> 2. `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`: The application uses server-side Stripe Checkout session redirects, never initializing Stripe Elements on the client.

---

## 3. Clean-Machine Setup Runbook

Follow these exact CLI commands to configure and boot the application locally:

### Step 1: Clone and Dependencies
```bash
git clone https://github.com/rishab2211/AI-Powered-No-Code-Web-Scraping-Automation-tool.git flowcraft
cd flowcraft
npm ci
```

### Step 2: Generate Cryptographic Secrets
```bash
cp .env.example .env

# Generate required 32-byte cryptographic keys
JWT_SECRET=$(openssl rand -base64 32)
ENCRYPTION_KEY=$(openssl rand -hex 32)
API_SECRET=$(openssl rand -hex 24)

# Safely inject into local .env
sed -i.bak "s|^JWT_SECRET=.*|JWT_SECRET=\"${JWT_SECRET}\"|" .env
sed -i.bak "s|^ENCRYPTION_SECRET_KEY=.*|ENCRYPTION_SECRET_KEY=\"${ENCRYPTION_KEY}\"|" .env
sed -i.bak "s|^API_SECRET=.*|API_SECRET=\"${API_SECRET}\"|" .env
rm -f .env.bak
```

### Step 3: Database Synchronization
```bash
# Generate Prisma Client TypeScript types
npx prisma generate

# Synchronize SQLite schema (dev.db)
npx prisma db push
```

### Step 4: Boot Local Server
```bash
npm run dev
```
Open `http://localhost:3000`. Navigate to `/sign-up` to create an initial account; user registration automatically creates an initial credit balance of 250 credits in [`UserBalance`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/prisma/schema.prisma#L95).

---

## 4. Production Hosting Architecture

```
                    [ Public Ingress (HTTPS / Port 443) ]
                                      |
                                      v
                       +-----------------------------+
                       | Nginx Reverse Proxy / TLS   | ---> Terminates SSL,
                       |                             |      Enforces HSTS & 300s Timeout
                       +-----------------------------+
                                      |
                           HTTP Port 3000 (Internal)
                                      v
                       +-----------------------------+
                       | FlowCraft Containerized App | ---> Next.js 15 App Server,
                       |   (node:20-slim + Chromium) |      Puppeteer Browser Runner
                       +-----------------------------+
                                      |
                       +--------------+--------------+
                       |                             |
                       v                             v
          +-------------------------+   +-------------------------+
          | Managed PostgreSQL DB   |   | Google Gemini AI API    |
          | (Neon / Supabase / RDS) |   | (Dynamic Data Parser)   |
          +-------------------------+   +-------------------------+
```

### 4.1 Production Dockerfile

The production container image builds on Debian `node:20-slim`, installing Chromium and shared system libraries required for headless browser automation:

```dockerfile
FROM node:20-slim AS runner

RUN apt-get update && apt-get install -y \
  chromium \
  fonts-liberation \
  --no-install-recommends \
  && rm -rf /var/lib/apt/lists/*

ENV PUPPETEER_SKIP_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
ENV NODE_ENV=production
ENV PORT=3000

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npx prisma generate
RUN npm run build

EXPOSE 3000
CMD ["npm", "start"]
```

### 4.2 Reverse Proxy Configuration (Nginx)

Scraping workflows can run for up to 300 seconds. The reverse proxy must configure extended read timeouts to prevent HTTP 504 Gateway Timeouts:

```nginx
server {
    listen 80;
    server_name flowcraft.io;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name flowcraft.io;

    ssl_certificate /etc/letsencrypt/live/flowcraft.io/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/flowcraft.io/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # Critical: Puppeteer navigation and AI extraction require long timeouts
        proxy_read_timeout 300s;
        proxy_connect_timeout 120s;
    }
}
```

---

## 5. Target Health Check Route Definitions

These route specifications provide production-ready health check endpoints to be configured in Kubernetes or container orchestrator probes.

### 5.1 Liveness Probe (`/api/health/live`)
Confirms process survival and event loop responsiveness:
```typescript
// Proposed location: src/app/api/health/live/route.ts
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    status: "alive",
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  }, { status: 200 });
}
```

### 5.2 Readiness Probe (`/api/health/ready`)
Validates database connectivity and Chromium binary presence:
```typescript
// Proposed location: src/app/api/health/ready/route.ts
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import fs from "fs";

export const dynamic = "force-dynamic";

export async function GET() {
  let isDbHealthy = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    isDbHealthy = true;
  } catch {
    isDbHealthy = false;
  }

  const chromiumPath = process.env.PUPPETEER_EXECUTABLE_PATH || "/usr/bin/chromium";
  const isChromiumPresent = fs.existsSync(chromiumPath);

  const ready = isDbHealthy && (process.env.NODE_ENV !== "production" || isChromiumPresent);

  return NextResponse.json({
    status: ready ? "ready" : "unhealthy",
    timestamp: new Date().toISOString(),
    checks: {
      database: isDbHealthy ? "ok" : "error",
      chromium: isChromiumPresent ? "ok" : "missing",
    }
  }, { status: ready ? 200 : 503 });
}
```
