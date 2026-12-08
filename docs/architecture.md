# Architecture

## Processes

| Process | Job |
| --- | --- |
| Web (Next.js) | UI, server actions, auth, payment webhook. Creates runs and enqueues them. |
| Worker (`src/worker`) | Runs workflows in headless Chromium, starts scheduled runs, fails abandoned ones. |
| PostgreSQL | Application data (Prisma) and the job queue (`pg-boss`). |

## Life of a run

1. The web process checks ownership, builds the execution plan and saves a `PENDING` run with one phase per node.
2. It enqueues the run ID. Scheduled runs are created by the worker instead.
3. The worker claims the run with a conditional update (`PENDING` to `RUNNING`), so a duplicate job does nothing.
4. For each phase it resolves inputs, debits credits and calls the executor for that node type.
5. The run is marked `COMPLETED` or `FAILED` and the browser is closed.

The UI polls for status and logs.

## Guarantees and how they are enforced

| Guarantee | Mechanism | Test (`tests/integration/db.test.ts`) |
| --- | --- | --- |
| Parallel runs cannot overspend | Conditional decrement; the row lock serialises debits | parallel debits |
| A replayed payment webhook adds credits once | Order moves to `PAID` only once | replayed webhook |
| Two schedulers start one run | `FOR UPDATE SKIP LOCKED` | two schedulers |
| A run is not executed twice | Atomic claim; queue retries disabled | already started |
| A dead worker does not leave runs open | Periodic recovery marks them `FAILED` | abandoned runs |

Delivery is **at most once**: a run interrupted by a crash is failed, not retried, because repeating clicks or webhook calls is not safe. Individual read-only steps are retried within a run.

## Data model

`User` owns `Workflow`, `Credential`, `UserBalance`, `CreditTransaction` and `PaymentOrder`.
`Workflow` has many `WorkflowExecution`, each with `ExecutionPhase` rows and their `ExecutionLog` entries.
See [`prisma/schema.prisma`](../prisma/schema.prisma).

## HTTP routes

| Route | Protection |
| --- | --- |
| `POST /api/auth/{register,login,demo,logout}` | Rate limited, except logout |
| `GET /api/workflows/cron` | `Authorization: Bearer $API_SECRET`. Optional external trigger; the worker schedules by itself. |
| `POST /api/payments/webhook` | HMAC signature |
| `POST /api/payments/mock-complete` | Session, and only when mock payments are enabled |
| `GET /api/health` | Public |

## Environment

All variables are listed in [`.env.example`](../.env.example). The app refuses to start with missing or example secrets.
Optional tuning: `WORKER_CONCURRENCY` (2), `STEP_TIMEOUT_MS` (60000), `RUN_TIMEOUT_MS` (300000).
