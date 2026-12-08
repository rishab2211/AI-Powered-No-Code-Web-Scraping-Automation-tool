# FlowCraft

Visual, no-code web scraping and browser automation platform powered by Next.js, Puppeteer, PostgreSQL (`pg-boss`), and Google Gemini.

![Workflow editor demo](public/demo-assets/demo-ai-webscrapper.gif)

> **Demo account:** not deployed yet. Locally, use the **Try Demo Account** button on `/sign-in` to explore starter templates (`books.toscrape.com`, `quotes.toscrape.com`) with a daily credit cap and domain allowlist.

## What It Does

- **Visual DAG Workflow Builder**: Drag and connect browser, DOM/Cheerio, JSON, AI extraction (`@google/genai`), and webhook delivery nodes on a React Flow canvas.
- **Durable Background Worker**: Next.js creates the execution and enqueues a job; a separate Node worker (`pg-boss` on PostgreSQL) executes headless Chromium runs with concurrency limits, per-step/per-run timeouts, and crash recovery.
- **Built-in Cron Scheduler**: The worker atomically claims due published workflows (`FOR UPDATE SKIP LOCKED`) and enqueues them without self-calling HTTP loops.
- **SSRF & Security Controls**: Blocks private, loopback, and cloud metadata IPs (including DNS resolution, HTTP redirects, and Puppeteer subresources), encrypts user credentials with AES-256-CBC, and enforces ownership checks on all queries.
- **Credits Ledger & INR Billing**: Append-only `CreditTransaction` ledger updated atomically with `UserBalance`; supports Razorpay test mode and an opt-in mock payment provider (`ENABLE_MOCK_PAYMENTS=true`) with signature-verified, idempotent webhooks.

## Architecture

```
+------------------+       enqueue job        +-------------------+
|   Next.js Web    | -----------------------> |   PostgreSQL      |
|  (App + Actions) |                          | (Prisma + pg-boss)|
+------------------+                          +-------------------+
         ^                                              ^
         | poll status / logs                           | claim jobs &
         |                                              | due schedules
+------------------+                          +-------------------+
|  Browser Client  |                          |  Worker Process   |
|  (React Flow UI) |                          | (Puppeteer + AI)  |
+------------------+                          +-------------------+
```

## Setup

### Prerequisites
- Node.js 22 LTS (see `.nvmrc`)
- Docker & Docker Compose (for PostgreSQL and containerized deployment)

### Quick Start (Docker Compose)

1. Copy `.env.example` to `.env`, then fill in the empty values. `openssl rand -hex 32` works for `JWT_SECRET`, `ENCRYPTION_SECRET_KEY` and `API_SECRET`; use `openssl rand -hex 16` for `POSTGRES_PASSWORD`:
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL, run migrations, and launch the web + worker services:
   ```bash
   docker compose up --build
   ```
3. Open `http://localhost:3000`.

### Local Development

```bash
# in .env, put POSTGRES_PASSWORD into DATABASE_URL as well
npm ci
docker compose up -d postgres
npx prisma generate
npx prisma migrate deploy
npm run dev       # web server on :3000
npm run worker    # background worker, in a second terminal
```

### Verification Commands

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

The database tests are skipped unless `TEST_DATABASE_URL` points to a disposable PostgreSQL database whose name ends in `_test` (they delete its data). CI runs them.

```bash
docker compose exec postgres createdb -U flowcraft flowcraft_test
export TEST_DATABASE_URL="postgresql://flowcraft:<password>@localhost:5432/flowcraft_test"
DATABASE_URL="$TEST_DATABASE_URL" npx prisma migrate deploy
npm test
```

More detail: [docs/architecture.md](docs/architecture.md).

## Three Design Decisions & Tradeoffs

1. **`pg-boss` on PostgreSQL instead of Redis + BullMQ**
   - *Why*: Eliminates an extra stateful service (Redis) on a single-VM deployment and lets workflow creation and job enqueueing share PostgreSQL.
   - *Tradeoff*: Lower raw throughput than Redis for tens of thousands of jobs/sec, which is acceptable for browser-bound scraping workloads.
2. **Kahn's Topological Sort (DAG) with Server-Side Validation**
   - *Why*: Rejects cycles and missing inputs on both the canvas and the server (`UpdateWorkflow`, `PublishWorkflow`, `RunWorkflow`), preventing infinite loops or malformed runs.
   - *Tradeoff*: Loops/pagination must be modeled explicitly rather than via cyclic graph edges.
3. **No Automatic Credit Refunds on Failed Steps**
   - *Why*: Credits are debited atomically per step immediately before execution. Once a step starts, browser/network/AI costs are incurred, so failed steps are not refunded; subsequent steps after a failure are never started or debited.
   - *Tradeoff*: Users pay for the step that failed (e.g., bad selector), keeping accounting simple and preventing abuse of intentionally failing runs.

## Known Limits

- **Single-VM Worker Scaling**: Browser scraping is memory-intensive; `WORKER_CONCURRENCY` defaults to `2` to stay within small VM RAM limits.
- **Anti-Bot / CAPTCHA Sites**: FlowCraft uses standard headless Chromium and does not bypass Cloudflare/CAPTCHAs.
- **At-most-once runs**: A run interrupted by a crash is marked failed and is not retried.
- **SSRF protection is not complete**: Addresses are checked before the request, so DNS rebinding is possible, and popups and WebSockets are not intercepted. Firewall the worker from internal services.
- **Rate limits are in memory** and trust `X-Forwarded-For`, so run one web instance behind a proxy that sets it.
- **No Cyclic Loops**: Workflows must be Directed Acyclic Graphs (DAGs).

## License

[MIT](LICENSE)
