# Database Schema & Entity Relationships

## 1. Executive Summary

FlowCraft utilizes a relational schema defined in [`prisma/schema.prisma`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/prisma/schema.prisma) and executed against SQLite for local development (`file:./dev.db`). 

A critical systems finding from our architectural audit is that **the database enforces foreign key constraints and cascading deletes exclusively down the workflow execution tree** (`Workflow` $\to$ `WorkflowExecution` $\to$ `ExecutionPhase` $\to$ `ExecutionLog`). The `User` model was introduced in a later migration ([`20260615210714_add_user_model`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/prisma/migrations/20260615210714_add_user_model/migration.sql)); as a result, **`userId` across all models is an unconstrained application-level scalar string, NOT an enforced database foreign key**.

---

## 2. Mermaid Entity Relationship Diagram (ERD)

The diagram below maps physical database entities, attributes, primary keys (`PK`), database-enforced foreign keys (`FK`), unique constraints (`UK`), and distinguishes **physical DBMS cascade relationships** from **logical application-level references**.

```mermaid
erDiagram
    %% Logical Application References (Unenforced at DBMS layer)
    User ||..o{ Workflow : "references logically (userId)"
    User ||..|| UserBalance : "references logically (userId)"
    User ||..o{ Credential : "references logically (userId)"
    User ||..o{ WorkflowExecution : "references logically (userId)"
    User ||..o{ ExecutionPhase : "references logically (userId)"
    
    %% Physical DBMS Foreign Keys with ON DELETE CASCADE
    Workflow ||--o{ WorkflowExecution : "spawns (workflowId, Cascade)"
    WorkflowExecution ||--|{ ExecutionPhase : "contains (workflowExecutionId, Cascade)"
    ExecutionPhase ||--o{ ExecutionLog : "emits (executionPhaseId, Cascade)"

    User {
        String id PK "cuid()"
        String email UK "Unique email address"
        String name "Display name"
        String password "Bcrypt hash (work factor 12)"
        DateTime createdAt "now()"
    }

    UserBalance {
        String userId PK "Scalar String (Not DBMS FK)"
        Int credits "Default: 0"
    }

    Credential {
        String id PK "cuid()"
        String userId "Scalar String (Not DBMS FK)"
        String name "Identifier (e.g. GEMINI_API_KEY)"
        String value "AES-256-CBC (iv:ciphertext)"
        DateTime createdAt "now()"
    }

    Workflow {
        String id PK "cuid()"
        String userId "Scalar String (Not DBMS FK)"
        String name "Workflow title"
        String description "Nullable text"
        String definition "React Flow JSON (nodes, edges)"
        String status "DRAFT | PUBLISHED"
        String executionPlan "Nullable JSON phases"
        Int creditCost "Computed cost (default: 0)"
        DateTime lastRun "Nullable run timestamp"
        String lastRunId "Nullable execution ID"
        String lastRunStatus "Nullable terminal status"
        DateTime nextRunAt "Nullable cron timestamp"
        String cron "Nullable cron expression"
        DateTime createdAt "now()"
        DateTime updatedAt "auto-updated"
    }

    WorkflowExecution {
        String id PK "cuid()"
        String workflowId FK "DBMS FK -> Workflow.id (Cascade)"
        String userId "Scalar String (Not DBMS FK)"
        String trigger "MANUAL | CRON"
        String status "PENDING | RUNNING | COMPLETED | FAILED"
        DateTime createdAt "now()"
        DateTime startedAt "Nullable timestamp"
        DateTime completedAt "Nullable timestamp"
        String definition "Nullable JSON snapshot"
        Int creditsConsumed "Default: 0"
    }

    ExecutionPhase {
        String id PK "cuid()"
        String userId "Scalar String (Not DBMS FK)"
        String status "CREATED | PENDING | RUNNING | COMPLETED | FAILED"
        Int number "Phase sequence index"
        String node "Serialized JSON node"
        String name "Task label"
        DateTime startedAt "Nullable timestamp"
        DateTime completedAt "Nullable timestamp"
        String inputs "Nullable JSON inputs"
        String outputs "Nullable JSON outputs"
        Int creditCost "Nullable phase cost"
        String workflowExecutionId FK "DBMS FK -> WorkflowExecution.id (Cascade)"
    }

    ExecutionLog {
        String id PK "cuid()"
        String logLevel "info | warn | error"
        String message "Log string"
        DateTime timestamp "now()"
        String executionPhaseId FK "DBMS FK -> ExecutionPhase.id (Cascade)"
    }
```

---

## 3. Ground-Truth Data Dictionary

### 3.1 `User`
Stores authentication credentials and user profile information.

| Column | Prisma Type | Nullable | Default | Constraints | Storage & Relational Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `String` | No | `cuid()` | `PRIMARY KEY` | Text-based CUID. |
| `email` | `String` | No | None | `UNIQUE` | Normalized email address used for login. |
| `name` | `String` | No | None | None | User's full name. |
| `password` | `String` | No | None | None | Salting + hashing via `bcryptjs` (work factor 12). |
| `createdAt` | `DateTime` | No | `now()` | None | Creation timestamp. |

> [!WARNING]
> **Relational Isolation Notice**: Deleting a `User` row in SQLite **does not cascade delete** their workflows, credentials, or balances. The database does not declare `@relation` on `User` in `prisma/schema.prisma`.

---

### 3.2 `UserBalance`
Maintains credit currency balance for workflow run deductions.

| Column | Prisma Type | Nullable | Default | Constraints | Storage & Relational Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `userId` | `String` | No | None | `PRIMARY KEY` | Matches `User.id` by application convention, but has **no foreign key constraint** in SQLite schema. |
| `credits` | `Int` | No | `0` | None | Initialized to 250 upon user signup via `prisma.$transaction`. Decremented in `decrementCredits()`. |

---

### 3.3 `Credential`
Stores symmetrically encrypted external credentials (e.g., user-provided Gemini API keys).

| Column | Prisma Type | Nullable | Default | Constraints | Storage & Relational Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `String` | No | `cuid()` | `PRIMARY KEY` | Unique CUID identifier. |
| `userId` | `String` | No | None | None | Unconstrained scalar string linking record to user. |
| `name` | `String` | No | None | None | Unique label per user (e.g. `GEMINI_API_KEY`). |
| `value` | `String` | No | None | None | Encrypted ciphertext formatted as `iv_hex:cipher_hex` (AES-256-CBC). |
| `createdAt` | `DateTime` | No | `now()` | None | Creation timestamp. |

*Compound Unique Constraint*: `@@unique([userId, name])` prevents duplicate credential names per user.

---

### 3.4 `Workflow`
Stores visual flow definitions, schedules, and compiled plans.

| Column | Prisma Type | Nullable | Default | Constraints | Storage & Relational Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `String` | No | `cuid()` | `PRIMARY KEY` | Unique CUID identifier. |
| `userId` | `String` | No | None | None | Unconstrained scalar string linking record to user. |
| `name` | `String` | No | None | None | Display title. |
| `description` | `String?` | **Yes** | None | None | Optional description. |
| `definition` | `String` | No | None | None | Raw JSON string containing `{ nodes: CustomNode[], edges: Edge[] }`. |
| `status` | `String` | No | None | None | State string: `"DRAFT"` or `"PUBLISHED"`. |
| `executionPlan`| `String?` | **Yes** | None | None | Serialized JSON array of sorted phases (`WorkflowExecutionPlan`). |
| `creditCost` | `Int` | No | `0` | None | Sum of node costs computed during `PublishWorkflow()`. |
| `lastRun` | `DateTime?`| **Yes** | None | None | Timestamp of latest execution. |
| `lastRunId` | `String?` | **Yes** | None | None | ID of most recent `WorkflowExecution`. |
| `lastRunStatus`| `String?` | **Yes** | None | None | Terminal status of most recent execution. |
| `nextRunAt` | `DateTime?`| **Yes** | None | None | Evaluated cron target timestamp (UTC). |
| `cron` | `String?` | **Yes** | None | None | Cron expression string (e.g., `* * * * *`). |
| `createdAt` | `DateTime` | No | `now()` | None | Record creation timestamp. |
| `updatedAt` | `DateTime` | No | None | None | Auto-updated by Prisma on update (`@updatedAt`). |

*Compound Unique Constraint*: `@@unique([name, userId])` prevents duplicate workflow names for the same user.

---

### 3.5 `WorkflowExecution`
Audit record tracking single execution instances of a workflow.

| Column | Prisma Type | Nullable | Default | Constraints | Storage & Relational Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `String` | No | `cuid()` | `PRIMARY KEY` | Unique CUID identifier. |
| `workflowId` | `String` | No | None | `FOREIGN KEY` | **Physical DBMS FK** referencing `Workflow.id` (`onDelete: Cascade`). |
| `userId` | `String` | No | None | None | Unconstrained scalar string linking execution to user. |
| `trigger` | `String` | No | None | None | Trigger type: `"MANUAL"` or `"CRON"`. |
| `status` | `String` | No | None | None | `"PENDING"`, `"RUNNING"`, `"COMPLETED"`, `"FAILED"`. |
| `createdAt` | `DateTime` | No | `now()` | None | Instant of record creation. |
| `startedAt` | `DateTime?`| **Yes** | None | None | Set when execution engine begins processing. |
| `completedAt` | `DateTime?`| **Yes** | None | None | Set when execution terminates. |
| `definition` | `String?` | **Yes** | None | None | Snapshot of workflow definition at execution time. |
| `creditsConsumed` | `Int` | No | `0` | None | Cumulative credits charged across executed phases. |

---

### 3.6 `ExecutionPhase`
Represents an individual task node step within an execution plan.

| Column | Prisma Type | Nullable | Default | Constraints | Storage & Relational Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `String` | No | `cuid()` | `PRIMARY KEY` | Unique CUID identifier. |
| `userId` | `String` | No | None | None | Unconstrained scalar string. |
| `status` | `String` | No | None | None | `"CREATED"`, `"PENDING"`, `"RUNNING"`, `"COMPLETED"`, `"FAILED"`. |
| `number` | `Int` | No | None | None | 1-based sequential phase index. |
| `node` | `String` | No | None | None | JSON snapshot of the node definition. |
| `name` | `String` | No | None | None | Human-readable task label from `TaskRegistry`. |
| `startedAt` | `DateTime?`| **Yes** | None | None | Phase start timestamp. |
| `completedAt` | `DateTime?`| **Yes** | None | None | Phase completion timestamp. |
| `inputs` | `String?` | **Yes** | None | None | Serialized JSON dictionary of resolved input values. |
| `outputs` | `String?` | **Yes** | None | None | Serialized JSON dictionary of node outputs. |
| `creditCost` | `Int?` | **Yes** | None | None | Credits billed for this node execution. |
| `workflowExecutionId`| `String` | No | None | `FOREIGN KEY` | **Physical DBMS FK** referencing `WorkflowExecution.id` (`onDelete: Cascade`). |

---

### 3.7 `ExecutionLog`
Granular, timestamped event log line emitted during node execution.

| Column | Prisma Type | Nullable | Default | Constraints | Storage & Relational Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `String` | No | `cuid()` | `PRIMARY KEY` | Unique CUID identifier. |
| `logLevel` | `String` | No | None | None | Severity level: `"info"`, `"warn"`, `"error"`. |
| `message` | `String` | No | None | None | Raw log text. |
| `timestamp` | `DateTime` | No | `now()` | None | Emission timestamp. |
| `executionPhaseId` | `String` | No | None | `FOREIGN KEY` | **Physical DBMS FK** referencing `ExecutionPhase.id` (`onDelete: Cascade`). |

---

## 4. Indexing Strategy & Production Audit

### 4.1 Existing Physical Indexes in SQLite

| Table | Index Name | Columns | Type | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `User` | `User_email_key` | `(email)` | Unique B-Tree | Accelerates authentication queries in `/api/auth/login`. |
| `Workflow` | `Workflow_name_userId_key` | `(name, userId)` | Unique Compound | Prevents duplicate workflow names per user. |
| `Credential` | `Credential_userId_name_key` | `(userId, name)` | Unique Compound | Prevents duplicate credential names per user. |

### 4.2 Critical Missing Indexes (High-Priority Bottlenecks)

Our codebase audit revealed three critical database queries that are completely unindexed in SQLite:

1. **Cron Polling Query Bottleneck (`src/app/api/workflows/cron/route.ts:18`)**:
   ```typescript
   where: {
     status: WorkflowStatus.PUBLISHED,
     cron: { not: null },
     nextRunAt: { lte: now }
   }
   ```
   *Current Behavior*: Full sequential table scan across all workflows on every cron tick.
   *Remediation*: Add `@@index([status, nextRunAt])` in `Workflow`.

2. **Phase Detail Fetch Bottleneck (`src/actions/workflows/getPhaseDetails.ts:14`)**:
   ```typescript
   include: { logs: { orderBy: { timestamp: "asc" } } }
   ```
   *Current Behavior*: In SQLite, `ExecutionLog.executionPhaseId` is not indexed by default unless Prisma foreign key indexing is enabled. Scanning logs for high-iteration workflows causes I/O spikes.
   *Remediation*: Add `@@index([executionPhaseId, timestamp])` in `ExecutionLog`.

3. **Analytics Aggregation Bottleneck (`src/actions/analytics/getCreditsUsageInPeriod.ts`)**:
   *Current Behavior*: Scans `ExecutionPhase` without an index on `(userId, startedAt)`, resulting in linear performance degradation as execution history grows.
   *Remediation*: Add `@@index([userId, startedAt])` in `ExecutionPhase`.
