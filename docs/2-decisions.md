# Architectural Decision Records (ADRs)

This document formalizes the foundational architectural choices governing **FlowCraft**. Each record details the business and technical context, architectural decision, specific failure points of rejected alternatives, and operational trade-offs.

---

## ADR-001: Database Abstraction & Persistence Strategy

### Status
**Accepted**

### Context
FlowCraft requires a persistent relational store to manage:
1. Deeply nested entity hierarchies: `Workflow` $\to$ `WorkflowExecution` $\to$ `ExecutionPhase` $\to$ `ExecutionLog`.
2. Strict cascade-deletion guarantees: deleting a workflow must automatically purge all associated execution runs, phase definitions, and high-volume log lines without leaving orphaned database rows.
3. Rapid batch inserts during workflow execution (e.g., streaming execution logs via `createMany` in [`finalizePhase()`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/lib/workflow/executeWorkflow.ts#L196)).
4. Developer onboarding with zero external database provisioning, while maintaining an enterprise cloud migration path.

### Decision
We selected **Prisma ORM** as the unified data access layer, utilizing **SQLite (`file:./dev.db`)** for local development and targeting **PostgreSQL** for multi-tenant production hosting.

### Technical Implementation
- Schema definitions are centralized in [`prisma/schema.prisma`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/prisma/schema.prisma).
- Cascading deletes are enforced at the database level down the execution hierarchy:
  ```prisma
  model ExecutionPhase {
    workflowExecutionId String
    execution           WorkflowExecution @relation(fields: [workflowExecutionId], references: [id], onDelete: Cascade)
    logs                ExecutionLog[]
  }
  ```
- Type-safe database clients are generated automatically via `npx prisma generate`.

### Rejected Alternatives: In-Depth Technical Vulnerabilities

1. **MongoDB / Document NoSQL (Mongoose / Prisma Mongo)**:
   - *Technical Vulnerability*: In a scraping automation tool, execution runs and phase logs grow exponentially relative to workflow definitions. In MongoDB, documents are constrained to 16 MB (`BSON` document limit). Storing execution logs inside a nested workflow document quickly breaches the 16 MB limit. Conversely, storing logs in separate collections eliminates native DBMS cascading deletes; deleting a workflow would require multi-document distributed transactions or custom application cleanup scripts, leading to storage leaks when background worker processes crash mid-deletion.
2. **Raw SQL with Direct Database Drivers (`pg` / `better-sqlite3`)**:
   - *Technical Vulnerability*: Managing manual SQL migrations across dual engines (SQLite locally vs. PostgreSQL in production) introduces SQL dialect drift (e.g., datetime handling, `RETURNING` clauses, upsert syntax). Prisma abstracts engine-specific SQL through an abstract syntax tree (AST), eliminating dual-codebase maintenance.
3. **Cloud-Only PostgreSQL Managed Instance (e.g., Neon / Supabase from Day 1)**:
   - *Technical Vulnerability*: Requiring internet access and active cloud account credentials creates friction during developer onboarding and prevents automated local CI/CD testing without network mocks.

### Trade-offs & Production Realities
- **SQLite Concurrency Bottleneck**: SQLite utilizes a single-writer file-locking model (`SQLITE_BUSY`). Under concurrent execution runs, write contention causes transaction timeouts. Production deployments must alter `provider = "postgresql"` in `prisma/schema.prisma` and enable PgBouncer connection pooling.
- **Unconstrained User Foreign Keys**: Because the `User` model was added after initial schema creation, `userId` is an application-level string rather than an enforced DBMS foreign key, requiring application-level data integrity checks.

---

## ADR-002: API Protocol & Internal Data Exchange Architecture

### Status
**Accepted**

### Context
FlowCraft combines visual canvas manipulation (React Flow), asynchronous job orchestration (cron and webhooks), and real-time execution monitoring (polling phase logs and credit changes).

We evaluated how client components should communicate with the backend, how background triggers should be invoked, and how execution logs should be delivered to the UI.

### Decision
We adopted a **Hybrid Protocol Strategy**:
1. **Next.js Server Actions (`"use server"`)** for internal UI mutations and RPC operations ([`src/actions/*`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/actions)).
2. **REST Route Handlers (`src/app/api/*`)** for external, headless, and webhook interactions ([`src/app/api/workflows/*`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api/workflows), [`src/app/api/stripe/*`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api/stripe)).
3. **HTTP Polling via TanStack Query (1000ms)** for real-time execution log visualization ([`RunExecutionSidebar.tsx`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/workflow/runs/[workflowId]/[executionId]/_components/RunExecutionSidebar.tsx#L47)).

### Rejected Alternatives: In-Depth Technical Vulnerabilities

1. **Bidirectional WebSockets (Socket.io / ws)**:
   - *Technical Vulnerability*: Stateful WebSocket connections break stateless container autoscaling and standard serverless infrastructure (e.g., AWS ALB without sticky sessions, Vercel Edge). Maintaining stateful socket connection pools in server memory creates a single point of failure and requires dedicated Redis Pub/Sub infrastructure for horizontal fanout. The 1000ms short-polling model leverages standard HTTP/2 multiplexing, caching, and stateless autoscaling with zero socket connection state in server memory.
2. **GraphQL API**:
   - *Technical Vulnerability*: Imposes substantial operational overhead (schema stitching, query complexity calculation, N+1 DataLoader plumbing) without demonstrable benefit. In FlowCraft, frontend components fetch dedicated, predictable data slices (e.g., `GetWorkflowExecutionWithPhases`), which Server Actions deliver natively with zero serialization boilerplate.
3. **tRPC Framework**:
   - *Technical Vulnerability*: While tRPC provides full-stack type safety, it requires maintaining a dedicated router structure (`src/server/routers`), context adapters, and a client bridge. Next.js Server Actions achieve identical compile-time end-to-end type safety directly through TypeScript function imports, eliminating an entire abstraction layer.

### Trade-offs & Production Realities
- **Polling Network Ingress Overhead**: Polling every 1000ms generates continuous HTTP requests while an execution is running. If 100 users monitor active scraping jobs simultaneously, the server processes 100 requests/sec. As the platform scales, this should evolve into lightweight Server-Sent Events (SSE).

---

## ADR-003: Authentication & Session Strategy

### Status
**Accepted**

### Context
User authentication must support secure web sessions, protected API routes, and background cron executions without compromising data isolation or introducing external network dependencies.

### Decision
We implemented a **Stateless JWT Cookie Authentication Strategy** using `jose` (Web Crypto API compliant) and `bcryptjs`, coupled with **Next.js Edge Middleware** ([`src/middleware.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/middleware.ts)).

### Technical Implementation
- Passwords are salted and hashed using `bcryptjs` with a work factor of **12** ([`src/lib/auth.ts:16`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/lib/auth.ts#L16)).
- Sessions are encapsulated in HS256-signed JWTs containing `{ userId, email, name }` with a **7-day expiration** ([`src/lib/jwt.ts:20`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/lib/jwt.ts#L20)).
- Cookies enforce `httpOnly: true`, `sameSite: "lax"`, and `secure: process.env.NODE_ENV === "production"`.
- Edge Middleware verifies signatures statelessly in sub-millisecond local CPU time without database round-trips.

### Rejected Alternatives: In-Depth Technical Vulnerabilities

1. **Third-Party Identity as a Service (Clerk / Auth0)**:
   - *Technical Vulnerability*: External SaaS identity providers introduce external network latency on every authentication handshake, incur monthly active user (MAU) subscription costs, and prevent deployment in air-gapped, on-premise, or local offline development environments. Self-hosted JWTs ensure 100% data sovereignty.
2. **Stateful Redis-Backed Server Sessions**:
   - *Technical Vulnerability*: In Next.js App Router, Edge Middleware intercepts every matched incoming request. Querying a centralized Redis session store on every page navigation and static asset fetch introduces 2–15ms of network latency per request and transforms Redis into a single point of failure for edge routing.
3. **Client-Accessible LocalStorage Tokens**:
   - *Technical Vulnerability*: Storing authentication tokens in browser `localStorage` leaves them vulnerable to theft via Cross-Site Scripting (XSS) attacks. Using `httpOnly` cookies ensures JavaScript execution contexts cannot access the raw session token.

### Trade-offs & Production Realities
- **Stateless Revocation Delay**: A compromised JWT remains valid until its 7-day expiration time unless a distributed token revocation blocklist is implemented.
- **Middleware Matching Sensitivity**: Because Edge Middleware intercepts all matched paths, external webhook endpoints (e.g., `/api/stripe/webhook` and `/api/workflows/cron`) must be explicitly whitelisted in `PUBLIC_PREFIXES` to avoid unwanted redirection to `/sign-in`.
