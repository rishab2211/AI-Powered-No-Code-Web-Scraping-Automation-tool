# System Boundaries & Request Lifecycle

## 1. Executive Summary

FlowCraft is a visual web scraping automation orchestrator built on **Next.js 15 (App Router)**, **React 18**, **Prisma ORM 6.2**, **Puppeteer 24**, and the **Google Generative AI SDK**. It transforms user-designed directed acyclic graphs (DAGs) into sequentially ordered execution phases, executing browser interactions and semantic AI parsing.

This document formalizes the container architecture, primary sequence lifecycle, state boundaries, and network security perimeter based on a line-by-line audit of the codebase.

---

## 2. Mermaid C4 Container Diagram

```mermaid
graph TD
    subgraph ClientLayer["Client Perimeter (User Interface)"]
        BrowserClient["Browser Client Engine<br/>(React 18, React Flow 12, TanStack Query 5)"]
    end

    subgraph EdgeLayer["Edge & Ingress Layer"]
        ReverseProxy["Edge CDN / Nginx Reverse Proxy<br/>(TLS 1.3 Termination, Long Timeout Ingress)"]
    end

    subgraph ServerLayer["FlowCraft Server Runtime (Node.js 20 / Next.js 15)"]
        NextMiddleware["Edge Middleware (src/middleware.ts)<br/>Route Guard & JWT Cookie Extraction"]
        
        subgraph CoreApplication["Application Core"]
            ServerActions["Next.js Server Actions (src/actions/*)<br/>Workflow CRUD, RunWorkflow, Billing"]
            APIEndpoints["REST Route Handlers (src/app/api/*)<br/>/api/auth, /api/workflows, /api/stripe"]
            GraphCompiler["DAG Plan Compiler (FlowToExecutionPlan.ts)<br/>Cycle Detection, Topological Sorting"]
            WorkflowEngine["Execution Engine (executeWorkflow.ts)<br/>Phase Runner, Credit Deductions, Log Collector"]
            PuppeteerRuntime["Headless Chromium Runner (Puppeteer 24)<br/>Isolated Browser Contexts & Pages"]
            CryptoModule["Crypto Vault Subsystem (encryption.ts)<br/>AES-256-CBC Symmetric Encryption"]
        end
    end

    subgraph PersistenceLayer["Persistence & Storage Layer"]
        PrismaClient["Prisma Client v6.2 (src/lib/prisma.ts)"]
        Database[("Relational Database<br/>SQLite dev.db / PostgreSQL Production")]
    end

    subgraph ExternalServices["External Ecosystem"]
        GeminiAPI["Google Gemini 1.5 Flash API<br/>(@google/generative-ai)"]
        StripeGateway["Stripe Payments Gateway<br/>(Checkout Sessions & Webhook Events)"]
        TargetWebsites["Target Scrape Websites<br/>(Dynamic Web Pages & SPAs)"]
        DownstreamWebhooks["User Destination Webhooks<br/>(JSON Delivery Nodes)"]
    end

    %% Ingress and Data Flow
    BrowserClient -->|"HTTPS / Cookie Session"| ReverseProxy
    ReverseProxy -->|"Proxy Ingress"| NextMiddleware
    NextMiddleware -->|"Protected Server Action"| ServerActions
    NextMiddleware -->|"API Request"| APIEndpoints
    
    ServerActions -->|"Topological Compilation"| GraphCompiler
    ServerActions -->|"Trigger Run (Unawaited)"| WorkflowEngine
    APIEndpoints -->|"Trigger Scheduled Run"| WorkflowEngine
    
    WorkflowEngine -->|"Spawn & Navigate"| PuppeteerRuntime
    WorkflowEngine -->|"Decrypt Stored Keys"| CryptoModule
    WorkflowEngine -->|"Persist Status & Logs"| PrismaClient
    ServerActions -->|"Mutate State"| PrismaClient
    APIEndpoints -->|"Read / Write"| PrismaClient
    
    PrismaClient -->|"SQL Transactions"| Database

    PuppeteerRuntime -->|"Render Dynamic DOM"| TargetWebsites
    CryptoModule -.->|"Decrypted API Key"| GeminiAPI
    WorkflowEngine -->|"Semantic Extraction"| GeminiAPI
    WorkflowEngine -->|"POST Extracted Data"| DownstreamWebhooks
    ServerActions -->|"Create Checkout Session"| StripeGateway
    StripeGateway -->|"POST /api/stripe/webhook"| APIEndpoints
```

---

## 3. End-to-End Request Lifecycle: Primary User Flow

The sequence diagram below traces the execution of a user triggering a workflow run from the visual editor, capturing the exact interaction points across [`src/middleware.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/middleware.ts), [`RunWorkflow.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/actions/workflows/runWorkflow.ts), [`FlowToExecutionPlan.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/lib/workflow/FlowToExecutionPlan.ts), [`executeWorkflow.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/lib/workflow/executeWorkflow.ts), and [`ExecutionViewer.tsx`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/workflow/runs/[workflowId]/[executionId]/_components/ExecutionViewer.tsx).

```mermaid
sequenceDiagram
    autonumber
    actor User as "User Browser"
    participant Middleware as "Next.js Middleware"
    participant Action as "Server Action (RunWorkflow.ts)"
    participant Compiler as "Plan Compiler (FlowToExecutionPlan.ts)"
    participant DB as "Prisma / SQLite Database"
    participant Engine as "Execution Engine (executeWorkflow.ts)"
    participant Chromium as "Headless Chromium"
    participant Crypto as "Crypto Vault (encryption.ts)"
    participant Gemini as "Google Gemini API"

    User->>Middleware: Trigger Workflow Run (POST /workflow/editor/[id])
    Note over Middleware: Validates 'session' JWT via jose.jwtVerify()<br/>Injects authenticated session context
    Middleware-->>Action: Forward invocation (userId: string)

    Action->>DB: prisma.workflow.findUnique(workflowId, userId)
    DB-->>Action: Workflow Record (definition JSON)

    Action->>Compiler: FlowToExecutionPlan(nodes, edges)
    Note over Compiler: Validates entry-point (LAUNCH_BROWSER),<br/>performs topological sort into ordered phases
    Compiler-->>Action: executionPlan (Phases 1..N)

    Action->>DB: prisma.workflowExecution.create()
    Note over DB: Instantiates WorkflowExecution (PENDING)<br/>and ExecutionPhases (CREATED)
    DB-->>Action: executionId

    Action->>Engine: ExecuteWorkflow(executionId) [UNAWAITED BACKGROUND CALL]
    Action-->>User: HTTP 303 Redirect -> /workflow/runs/[workflowId]/[executionId]

    Note over Engine, Gemini: Asynchronous Background Execution Loop
    Engine->>DB: Update workflowExecution status = RUNNING, startedAt = now()

    loop For Each Phase in ExecutionPlan
        Engine->>DB: Update executionPhase status = RUNNING
        Engine->>DB: decrementCredits(userId, requiredCredits)
        
        alt Insufficient Balance
            DB-->>Engine: Failed to deduct
            Engine->>DB: Update phase status = FAILED, log "insufficient balance"
        else Sufficient Balance
            DB-->>Engine: Balance decremented
            
            opt Phase is Launch Browser
                Engine->>Chromium: puppeteer.launch() & page.goto(url)
                Chromium-->>Engine: Active Page & Browser Instance
            end
            
            opt Phase is Extract Data With AI
                Engine->>DB: Query Credential by ID
                DB-->>Engine: Encrypted Ciphertext
                Engine->>Crypto: symmetricDecrypt(ciphertext, ENCRYPTION_SECRET_KEY)
                Crypto-->>Engine: Decrypted API Key
                Engine->>Gemini: generateContent(prompt + content)
                Gemini-->>Engine: Structured JSON Response
            end
            
            Engine->>DB: Finalize phase status = COMPLETED, flush ExecutionLogs
        end
    end

    Engine->>Chromium: cleanupEnvironment() -> browser.close()
    Engine->>DB: Finalize workflowExecution status = COMPLETED / FAILED

    loop Client Polling (Every 1000ms while RUNNING)
        User->>Action: GetWorkflowExecutionWithPhases(executionId)
        Action->>DB: Find execution with phases & logs
        DB-->>Action: Execution status, phase states, logs
        Action-->>User: Render real-time progress in ExecutionViewer
    end
```

---

## 4. State Boundary Matrix

The application separates state into distinct tiers, preventing concurrency collisions and credential leakage:

| State Tier | Storage Engine | Specific Contents | Lifetime & Eviction | Security & Concurrency Controls |
| :--- | :--- | :--- | :--- | :--- |
| **Client Memory** | Browser RAM / React Flow State / TanStack Cache | Node coordinates, connection handles, active phase selections, UI form states. | Tab session lifecycle. Cleared on refresh. | Local component encapsulation. Polled data synchronized every 1000ms via `RunExecutionSidebar.tsx`. |
| **Server Session** | Encrypted Cookie (`session`) | `{ userId, email, name }` signed via HS256 (`jose`). | Valid for 7 days (`604800`s). Cleared via `/api/auth/logout`. | `httpOnly`, `sameSite: "lax"`, `secure` in production. Verified statelessly in Edge Middleware. |
| **Execution Heap** | Node.js Process Memory (`Environment`) | Puppeteer `Browser` reference, active `Page` reference, phase-to-phase output dictionary, in-memory `LogCollector`. | Duration of single `ExecuteWorkflow()` invocation. | Destroyed upon completion in `cleanupEnvironment()`. Never serialized to client. |
| **Relational Storage** | SQLite (`dev.db`) / PostgreSQL | User credentials (bcrypt), encrypted API keys, workflow topologies, execution plans, run history, phase logs. | Persistent durable disk storage. | Prisma ORM parameterization. Cascade deletions down execution tree. |
| **Third-Party State** | Google AI Studio / Stripe | Stripe Customer Sessions, Gemini multimodal inference context. | Governed by vendor SLA. | Ephemeral transit; decrypted keys used only in RAM during execution. |

---

## 5. Security Perimeter & Ingress Controls

```
               [ Public Internet Traffic ]
                           |
                           v
        +-------------------------------------+
        | Reverse Proxy (Nginx / Cloudflare)  | ---> TLS 1.3 Termination, HSTS,
        |                                     |      300s Execution Proxy Timeouts
        +-------------------------------------+
                           |
                           v
        +-------------------------------------+
        | Next.js Edge Middleware             | ---> Route Matching (src/middleware.ts),
        | (Edge Web Crypto Runtime)           |      Cookie JWT Signature Verification
        +-------------------------------------+
                           |
                           v
        +-------------------------------------+
        | Application Security Layer          | ---> Timing-Safe Secret Comparison (apiAuth.ts),
        | (Node.js Cryptography)              |      AES-256-CBC Decryption (encryption.ts)
        +-------------------------------------+
                           |
                           v
        +-------------------------------------+
        | Database Persistence Layer          | ---> Parameterized SQL (Prisma ORM),
        | (SQLite / PostgreSQL)               |      Bcrypt Work Factor 12 Password Hashing
        +-------------------------------------+
```

### 5.1 Route Guards & Middleware Architecture
[`src/middleware.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/middleware.ts) acts as the primary gatekeeper:
- Intercepts all paths matching `config.matcher`.
- Validates the `session` cookie using `jose.jwtVerify()` against `JWT_SECRET`.
- Redirects authenticated users from `/sign-in` or `/sign-up` to `/dashboard`.
- Redirects unauthenticated users attempting to access `/workflow/*`, `/dashboard`, or `/billing` to `/sign-in`.

### 5.2 Timing-Safe Internal API Authentication
Routes executed by cron schedulers ([`/api/workflows/cron`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api/workflows/cron/route.ts) and [`/api/workflows/execute`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api/workflows/execute/route.ts)) enforce Bearer token validation through [`src/lib/apiAuth.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/lib/apiAuth.ts):
```typescript
export function isValidSecret(secret: string): boolean {
  const API_SECRET = process.env.API_SECRET;
  if (!API_SECRET || !secret || secret.length !== API_SECRET.length) {
    return false;
  }
  try {
    return timingSafeEqual(Buffer.from(secret), Buffer.from(API_SECRET));
  } catch {
    return false;
  }
}
```
Using `crypto.timingSafeEqual` prevents side-channel timing analysis attacks that attempt to reconstruct `API_SECRET` character by character based on string comparison latencies.

### 5.3 Cryptographic Vault Subsystem (AES-256-CBC)
Stored third-party credentials (such as Google Gemini API keys) are protected at rest using symmetric AES-256-CBC in [`src/lib/encryption.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/lib/encryption.ts):
- A cryptographically random 16-byte initialization vector (`iv = crypto.randomBytes(16)`) is generated per record.
- The ciphertext is stored in the database formatted as `iv.toString("hex") + ":" + encrypted.toString("hex")`.
- Keys are decrypted ephemerally in server RAM solely for the duration of the API call and immediately garbage-collected.
