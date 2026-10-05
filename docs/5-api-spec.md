# API Contract & Error Specification

## 1. Executive Summary

This document specifies the concrete API contracts, HTTP response semantics, payload schemas, and known middleware edge behaviors of the **FlowCraft** platform based on an audit of [`src/app/api/`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api) and [`src/actions/`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/actions).

---

## 2. Global Error Responses: Current vs. Target Standard

### 2.1 Current Codebase Implementation
Across the active route handlers, error response shapes vary by endpoint:
- **Auth Routes (`/api/auth/*`)**: Return a single-key JSON object:
  ```json
  { "error": "Invalid email or password" }
  ```
- **Workflow Execute Route (`/api/workflows/execute`)**: Returns:
  ```json
  { "error": "Bad request" }
  ```
  *(Note: Catch blocks in this route return status `400` even for unexpected exceptions)*.
- **Stripe Webhook (`/api/stripe/webhook`)**: Returns raw text strings:
  ```http
  HTTP/1.1 400 Bad Request
  Content-Type: text/plain;charset=UTF-8

  Webhook Error: No signatures found matching the expected signature for payload
  ```

### 2.2 Target RFC 7807 Standard (Recommended Evolution)
For API versioning and enterprise client integration, the platform is moving toward the RFC 7807 standard:

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "GlobalErrorResponse",
  "type": "object",
  "required": ["error", "code", "timestamp"],
  "properties": {
    "error": { "type": "string" },
    "code": {
      "type": "string",
      "enum": [
        "BAD_REQUEST",
        "UNAUTHORIZED",
        "FORBIDDEN",
        "NOT_FOUND",
        "CONFLICT",
        "INTERNAL_SERVER_ERROR"
      ]
    },
    "details": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["field", "message"],
        "properties": {
          "field": { "type": "string" },
          "message": { "type": "string" }
        }
      }
    },
    "timestamp": { "type": "string", "format": "date-time" }
  }
}
```

---

## 3. High-Severity Ingress Finding: The Middleware Route Trap

> [!CAUTION]
> **CRITICAL ARCHITECTURAL FINDING**: 
> In [`src/middleware.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/middleware.ts#L6-L7), the public API allowlist is declared strictly as:
> ```typescript
> const PUBLIC_ROUTES = ["/sign-in", "/sign-up", "/"];
> const PUBLIC_PREFIXES = ["/api/auth"];
> ```
> Because `config.matcher` matches `"/(api|trpc)(.*)"`, **external requests to `/api/workflows/cron`, `/api/workflows/execute`, and `/api/stripe/webhook` that do not send a `session` cookie are intercepted by middleware and redirected to `/sign-in` (HTTP 307)**!
>
> **Required Code Fix**: Update `PUBLIC_PREFIXES` in `src/middleware.ts`:
> ```diff
> - const PUBLIC_PREFIXES = ["/api/auth"];
> + const PUBLIC_PREFIXES = ["/api/auth", "/api/workflows", "/api/stripe"];
> ```

---

## 4. Endpoint Registry

### 4.1 REST Route Handlers (`src/app/api/*`)

| Domain | Verb | Route Path | Auth Method | Code Handler | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Auth** | `POST` | `/api/auth/register` | Public (Unauthenticated) | [`src/app/api/auth/register/route.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api/auth/register/route.ts) | Creates user, seeds 250 credits in transaction, sets `session` cookie. |
| **Auth** | `POST` | `/api/auth/login` | Public (Unauthenticated) | [`src/app/api/auth/login/route.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api/auth/login/route.ts) | Verifies bcrypt password, sets 7-day `session` cookie. |
| **Auth** | `POST` | `/api/auth/logout` | Authenticated (Cookie) | [`src/app/api/auth/logout/route.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api/auth/logout/route.ts) | Sets `session` cookie with `maxAge: 0`. |
| **Orchestration** | `GET` | `/api/workflows/cron` | Header `Authorization: Bearer <API_SECRET>` | [`src/app/api/workflows/cron/route.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api/workflows/cron/route.ts) | Queries published workflows where `nextRunAt <= now` and fires async fetches to trigger. |
| **Orchestration** | `GET` | `/api/workflows/execute` | Header `Authorization: Bearer <API_SECRET>` | [`src/app/api/workflows/execute/route.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api/workflows/execute/route.ts) | Instantiates run records and awaits `ExecuteWorkflow()`. |
| **Billing** | `POST` | `/api/stripe/webhook` | Header `Stripe-Signature` | [`src/app/api/stripe/webhook/route.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api/stripe/webhook/route.ts) | Increments `UserBalance.credits` on `checkout.session.completed`. |

---

### 4.2 Server Actions Registry (`src/actions/*`)

| Functional Domain | Server Action Name | Parameters | Returns / Side Effects |
| :--- | :--- | :--- | :--- |
| **Workflows** | `createWorkflow` | `{ name: string, description?: string }` | Creates workflow in `DRAFT` status; redirects to `/workflow/editor/[id]`. |
| **Workflows** | `updateWorkflow` | `{ id: string, definition: string }` | Updates serialized React Flow definition in DB. |
| **Workflows** | `publishWorkflow` | `{ id: string, flowDefinition: string }` | Compiles topological plan, calculates credit cost, sets `PUBLISHED`. |
| **Workflows** | `unPublishWorkflow` | `id: string` | Resets status to `DRAFT`. |
| **Workflows** | `RunWorkflow` | `{ workflowId: string, flowDefinition?: string }` | Validates, creates `WorkflowExecution`, calls unawaited `ExecuteWorkflow()`, redirects to runs view. |
| **Workflows** | `updateCronWorkflow` | `{ id: string, cron: string }` | Parses cron, evaluates `nextRunAt` in UTC, updates schedule. |
| **Workflows** | `CancelCron` | `id: string` | Sets `cron = null`, `nextRunAt = null`. |
| **Workflows** | `deleteWorkflow` | `id: string` | Deletes workflow (triggers cascade delete down execution tree). |
| **Workflows** | `duplicateWorkflow` | `{ workflowId: string }` | Creates cloned workflow in `DRAFT` status. |
| **Credentials** | `CreateCredential` | `{ name: string, value: string }` | Encrypts value via AES-256-CBC, persists to database. |
| **Credentials** | `deleteCredentials` | `name: string` | Deletes credential by name and session user ID. |
| **Billing** | `PurchaseCredits` | `packId: PackId` | Creates Stripe Checkout session, redirects to Stripe hosted URL. |

---

## 5. Deep-Dive Core Route Contracts

### 5.1 Route 1: `POST /api/auth/register`

- **Source**: [`src/app/api/auth/register/route.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api/auth/register/route.ts)
- **Validation Schema**:
  ```typescript
  z.object({
    name: z.string().min(2, "Name must be at least 2 characters"),
    email: z.string().email("Invalid email address"),
    password: z.string().min(8, "Password must be at least 8 characters"),
  });
  ```

#### Request Headers & Body
```http
POST /api/auth/register HTTP/1.1
Host: localhost:3000
Content-Type: application/json

{
  "name": "Alex Mercer",
  "email": "alex@flowcraft.io",
  "password": "Password123!"
}
```

#### Response: 201 Created (Success)
```http
HTTP/1.1 201 Created
Content-Type: application/json
Set-Cookie: session=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...; Path=/; Max-Age=604800; HttpOnly; SameSite=Lax

{
  "success": true
}
```

#### Response: 400 Bad Request (Validation Error)
```http
HTTP/1.1 400 Bad Request
Content-Type: application/json

{
  "error": "Password must be at least 8 characters"
}
```

#### Response: 409 Conflict (Duplicate Email)
```http
HTTP/1.1 409 Conflict
Content-Type: application/json

{
  "error": "An account with this email already exists"
}
```

#### Response: 500 Internal Server Error (Database Exception)
```http
HTTP/1.1 500 Internal Server Error
Content-Type: application/json

{
  "error": "Internal server error"
}
```

---

### 5.2 Route 2: `POST /api/auth/login`

- **Source**: [`src/app/api/auth/login/route.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api/auth/login/route.ts)

#### Request Body
```json
{
  "email": "alex@flowcraft.io",
  "password": "Password123!"
}
```

#### Response: 200 OK (Success)
```http
HTTP/1.1 200 OK
Content-Type: application/json
Set-Cookie: session=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...; Path=/; Max-Age=604800; HttpOnly; SameSite=Lax

{
  "success": true
}
```

#### Response: 401 Unauthorized (Invalid Password or Non-Existent User)
```http
HTTP/1.1 401 Unauthorized
Content-Type: application/json

{
  "error": "Invalid email or password"
}
```

---

### 5.3 Route 3: `GET /api/workflows/execute`

- **Source**: [`src/app/api/workflows/execute/route.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api/workflows/execute/route.ts)
- **Authentication**: Constant-time verification of `API_SECRET` via `src/lib/apiAuth.ts:isValidSecret`.

#### Request
```http
GET /api/workflows/execute?workflowId=clx8912300000abcdef HTTP/1.1
Host: localhost:3000
Authorization: Bearer your_api_secret_key_here
```

#### Response: 200 OK (Success)
*Note: Returns status 200 with an empty body (`new Response(null, { status: 200 })`)*:
```http
HTTP/1.1 200 OK
```

#### Response: 401 Unauthorized (Missing or Invalid Token)
```http
HTTP/1.1 401 Unauthorized
Content-Type: application/json

{
  "error": "Unauthorized"
}
```

#### Response: 400 Bad Request (Missing `workflowId` or Non-Existent Workflow)
```http
HTTP/1.1 400 Bad Request
Content-Type: application/json

{
  "error": "Bad request"
}
```

#### Response: 400 Bad Request on Execution Exception (Codebase Quirk)
*Notice: Code lines 78–80 return status code `400` despite the `"internal server error"` message*:
```http
HTTP/1.1 400 Bad Request
Content-Type: application/json

{
  "error": "internal server error"
}
```

---

### 5.4 Route 4: `POST /api/stripe/webhook`

- **Source**: [`src/app/api/stripe/webhook/route.ts`](file:///home/rishab/Personal/WebDev/AI-Powered-No-Code-Web-Scraping-Automation-tool/src/app/api/stripe/webhook/route.ts)

#### Request Headers
```http
POST /api/stripe/webhook HTTP/1.1
Host: localhost:3000
Stripe-Signature: t=1728189000,v1=9e8c45d3789b5...
Content-Type: application/json
```

#### Response: 200 OK (Success)
```http
HTTP/1.1 200 OK
Content-Type: application/json

{
  "received": true
}
```

#### Response: 400 Bad Request (Missing Secret or Invalid Signature)
*Notice: The handler returns raw plain text, not JSON*:
```http
HTTP/1.1 400 Bad Request
Content-Type: text/plain;charset=UTF-8

Missing signature or webhook secret
```
*(or)*
```http
HTTP/1.1 400 Bad Request
Content-Type: text/plain;charset=UTF-8

Webhook Error: No signatures found matching the expected signature for payload
```
