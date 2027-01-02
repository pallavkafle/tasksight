# Architecture: TaskSight

## 1. Stack

| Layer | Choice |
|---|---|
| Web | Next.js 16 (App Router), TypeScript, Tailwind, shadcn/ui, TanStack Query, dnd-kit, recharts |
| API | Express 5, TypeScript, Mongoose, Zod, Pino + pino-http, helmet, express-rate-limit |
| Auth | Access JWT (15 min, `jose`) and a rotating refresh token in an httpOnly cookie, plus RBAC |
| Database | MongoDB Atlas M0 with Atlas Vector Search |
| LLM | Provider-agnostic `llm/` module. Gemini Flash Lite as the default model, Gemini Embedding 001 at 768 dimensions |
| Jobs | In-process queue for embeddings |
| Quality | Vitest, Supertest, mongodb-memory-server, GitHub Actions |
| Hosting | Vercel (web), Render free tier (API) |

The API runs as a separate Express service, and the web app forwards browser API requests through a same-origin rewrite.

## 2. Repo layout (pnpm monorepo)
```
TaskSight/
  apps/
    api/        Express API
      src/
        config/env.ts       Zod-validated env
        errors/             AppError, central handler
        routes/ modules/    feature modules
        middleware/         requireAuth, rbac, validate, limiters
        db/                 connection, models
        llm/                provider interface, limiter, cache, prompts
        app.ts              builds the app (no listen)
        server.ts           listens, graceful shutdown
    web/        Next.js web app
  packages/
    shared/     Zod schemas and types used by api and web
  evals/        cases.jsonl, fixtures/, run.ts, results/
  docs/ architecture.md, design.md, product.md, internal/
```

`@tasksight/shared` exports raw TypeScript (`exports: "./src/index.ts"`):
- The API runs it with `tsx` in development.
- The web app lists it in `transpilePackages`.
- The API production build uses `tsup` with `noExternal: ["@tasksight/shared"]`, because `tsc` cannot compile a package outside the API `rootDir`.
- `shared` is isomorphic: no Node built-ins, no Mongoose, no server-only imports.

## 3. Same-origin API
The browser calls `/api/*` on the web origin. Next.js rewrites it to the API.

```mermaid
flowchart LR
  U[Browser] -->|/api/*| W[Next.js on Vercel]
  W -->|rewrite| A[Express on Render]
  A --> M[(MongoDB Atlas)]
  A --> V[(Atlas Vector Search)]
  A --> L[LLM provider]
  A --> Q[Embedding worker]
  Q --> L
  Q --> V
```

- Rewrite: `/api/:path*` to `${API_ORIGIN}/:path*`. In development `API_ORIGIN` is `http://localhost:4000`, so dev and prod behave the same.
- The API serves `/auth/*` and `/health` at its own root. Only the browser-facing prefix is `/api`.
- Reason: Safari and Firefox block third-party cookies, so a `SameSite=None` refresh cookie between `*.vercel.app` and `*.onrender.com` is unreliable. With the rewrite the cookie is first-party and can be `SameSite=Lax`.
- API responses send `Cache-Control: no-store`. If Vercel still caches a rewritten response, also send `Vercel-CDN-Cache-Control: no-store`.
- CORS is an origin allowlist from env, mainly for local tools.
- `TRUST_PROXY_HOPS` env sets Express `trust proxy` to an exact hop count (never `true`). The deployed value is set in `render.yaml`.
- AI responses are returned whole, not streamed. The web app shows a loading state while it waits.

## 4. Auth
- **Access token:** 15 minutes, HS256 only, held in memory on the client, never in localStorage. It carries the session id (`sid`), and every request checks that the session still exists, so ending a session works at once. `JWT_ACCESS_SECRET` must be at least 32 characters in production.
- **Sessions:** one `Session` record per signed-in device. The refresh cookie is `sid.secret`; only the SHA-256 hash of the secret is stored. A session ends after `REFRESH_TOKEN_TTL_DAYS` (default 14) without use and after `SESSION_MAX_DAYS` (default 90) in any case. A user keeps 10 sessions; signing in on another device ends the least recently used one. The record holds a short device name such as "Chrome on Windows", never the IP address or the full User-Agent. MongoDB deletes expired records.
- **Cookie:** `refreshToken`, `HttpOnly`, `SameSite=Lax`, `Secure` in production, `Path=/api/auth`.
- **Refresh:** each refresh swaps the secret in one database write. The next secret is an HMAC of the old one, so tabs that send the same cookie together get the same new cookie. A secret that was replaced less than `REFRESH_GRACE_SECONDS` (default 10) ago gets the current cookie, which covers several tabs and lost replies. Any other old secret means the cookie was copied: the session ends for everyone who holds it.
- **Passwords:** Argon2id via `@node-rs/argon2` with explicit parameters (`memoryCost` 19456 KiB, `timeCost` 2, `parallelism` 1). `node-argon2` defaults to 64 MiB per hash, too much for a 512 MB container. A semaphore caps concurrent hashes at 2. An unknown email goes through the same check, so the response time does not reveal which emails have accounts.
- **Client refresh (single-flight):**
  - Trigger: a 401 with `code: "UNAUTHORIZED"` on a protected endpoint.
  - One refresh at a time; later 401s attach to the same promise.
  - A 401 from `/auth/refresh`, `/auth/login` or `/auth/register` never triggers a refresh.
  - On success, replay each queued request once. A second 401 redirects to `/login`.
  - On rejection (the refresh call answers 401 or 403): clear the token, clear the TanStack Query cache, and the protected layout redirects to `/login`.
  - Network errors, 429 and 5xx do NOT log the user out. The request fails with a web-only `NETWORK` error and the user can retry. A replay that still returns 401 after a successful refresh also ends the session.
  - After the app loads, call `GET /api/health` before the first refresh to wake the API; show the wake screen if it is slow. If checking the session then fails with anything but a 401, show the same retry screen instead of the login page. The wake screen appears after the first failed check, and a "did not respond" screen with a retry button appears after 90 seconds.
  - Scope is per tab. The server grace window covers simultaneous tabs.

## 5. API contract
Paths are the API's own. The browser uses the same paths behind `/api`.

| Endpoint | Request | Success | Failure |
|---|---|---|---|
| `GET /health` | none | 200 `{status:"ok", uptime, version}`. `version` comes from `APP_VERSION` (default `"0.0.0"`). Exempt from rate limiting | n/a |
| `POST /auth/register` | `{name, email, password}` (password 8 to 128 chars) | 201 `{accessToken, user:{id,name,email}}` plus refresh cookie. Also creates a personal workspace named "My Workspace" with the new user as owner | 400, 409 email exists, 429 |
| `POST /auth/login` | `{email, password}` | 200 same body plus cookie | 401 invalid credentials, 429 |
| `POST /auth/refresh` | cookie only | 200 `{accessToken, user}`, cookie rotated | 401 invalid, expired, or an old cookie used again |
| `POST /auth/logout` | cookie | 204, cookie cleared | n/a |
| `GET /auth/me` | `Authorization: Bearer` | 200 `{user}` | 401 |
| `PUT /auth/me/ai-consent` | `{accepted, version}` + Bearer. `version` is the AI notice the person read | 200 `{user}`. `accepted: false` takes the agreement back | 400, 401, 409 the notice has changed |
| `POST /auth/change-password` | `{currentPassword, newPassword}` + Bearer | 204. Every other device is signed out | 400 also for a wrong current password (401 would mean the session is over), 401, 409 changed elsewhere at the same time, 429 |
| `GET /auth/sessions` | Bearer | 200 `{sessions:[{id,device,createdAt,lastUsedAt,current}]}`, own devices only | 401 |
| `DELETE /auth/sessions/:sessionId` | Bearer, own only | 204, that device is signed out on its next request | 401, 404 |
| `POST /auth/sessions/revoke-others` | Bearer | 204, every other device is signed out | 401 |
| `GET /workspaces` | `Authorization: Bearer` | 200 `{workspaces:[{id,name,ownerId}]}` | 401 |
| `POST /workspaces` | `{name}` + Bearer | 201 `{workspace:{id,name,ownerId}}` | 400, 401 |
| `GET /workspaces/:workspaceId` | Bearer, any role | 200 `{workspace, members:[{userId,role,name,email}]}` | 401, 403, 404 |
| `PATCH /workspaces/:workspaceId/ai` | `{enabled}` + Bearer, owner | 200 `{workspace}`. Turning it off deletes the workspace's search data | 400, 401, 403, 404 |
| `PATCH /workspaces/:workspaceId/members/:userId` | `{role}` + Bearer, owner | 204 | 400, 401, 403, 404 |
| `DELETE /workspaces/:workspaceId/members/:userId` | Bearer, owner | 204 | 401, 403, 404 |
| `DELETE /workspaces/:workspaceId/leave` | Bearer, any role | 204 | 401, 403, 404 |
| `POST /workspaces/:workspaceId/invites` | `{role: member or viewer, label? (max 60)}` + Bearer, owner | 201 `{invite:{id,role,label,createdAt,expiresAt}, token}`. The token is shown only here | 400, 401, 403, 409 when 20 are open |
| `GET /workspaces/:workspaceId/invites` | Bearer, owner | 200 `{invites:[...]}`, open invites only, never tokens | 401, 403, 404 |
| `DELETE /workspaces/:workspaceId/invites/:inviteId` | Bearer, owner | 204, the link stops working | 401, 403, 404 |
| `POST /invites/preview` | `{token}`, no sign-in | 200 `{workspaceName, inviterName, role, expiresAt, aiEnabled}` | 400, 404 not valid any more, 429 |
| `POST /invites/accept` | `{token}` + Bearer | 200 `{workspace}`. A repeat by the same person succeeds while they are still a member | 400, 401, 404 not valid any more, 409 already a member, 429 |
| `GET /workspaces/:workspaceId/tasks` | Bearer, viewer+; query: status, priority, assigneeId, label, dueFrom, dueTo, sort, limit(1-100), cursor | 200 `{items:[Task], nextCursor}` | 400, 401, 403, 404 |
| `POST /workspaces/:workspaceId/tasks` | `{title, ...}` + Bearer, member+ | 201 `{task}` | 400, 401, 403 |
| `GET /workspaces/:workspaceId/tasks/:taskId` | Bearer, viewer+ | 200 `{task}` | 401, 403, 404 |
| `PATCH /workspaces/:workspaceId/tasks/:taskId` | partial + Bearer, member+ | 200 `{task}` | 400, 401, 403, 404 |
| `DELETE /workspaces/:workspaceId/tasks/:taskId` | Bearer, member+ | 204 | 401, 403, 404 |
| `GET /workspaces/:workspaceId/tasks/stats` | Bearer, viewer+; query: `tz` (IANA name, default `UTC`) | 200 `{counts:{todo,in_progress,done}, total, overdue, dueThisWeek, completedByDay:[{date,count}] x7, completedLast7Days}` | 400, 401, 403, 404 |
| `POST /ai/ask` | `{question (trim, 1 to 500 chars), workspaceId, tz? (IANA zone, default UTC)}` + Bearer; workspace member; top `ASK_TOP_K` (default 5) | 200 `text/plain; charset=utf-8`; raw answer, no JSON/SSE; sample answers set `X-Ask-From-Sample: true` | 400, 401, 403, 429, 500 |
| `POST /ai/parse-task` | `{text (1 to 500 chars), tz? (IANA zone, default UTC), workspaceId}` + Bearer; workspace member | 200 `{task:{title,priority,dueDate (ISO at 12:00 UTC or null),labels[]}, fromSample}` | 400, 401, 403, 429, 500 |
| `POST /ai/subtasks` | `{taskId, workspaceId}` + Bearer; workspace member or owner; task must belong to workspace | 200 `{subtasks:[{title,done:false}], fromSample}`; trimmed titles are 1-200 chars, invalid output is retried once, and suggestions are not saved or allowed to exceed 30 total | 400, 401, 403, 404, 429, 500 |
| `POST /ai/agent/propose` | `{workspaceId, taskIds:[1..10]}` + Bearer; member+; every task must belong to the workspace | 201 `{proposal:{id,actions:[{id,taskId,tool,description,taskTitle,before,after}],expiresAt}, idempotencyKey}`; up to 10 actions, matching `DiffView`; stores target versions and before-snapshot but writes no tasks. TTL is `AGENT_PROPOSAL_TTL_MINUTES` (default 10) | 400, 401, 403, 404, 429, 500 |
| `POST /ai/agent/approve` | `{proposalId, idempotencyKey}` + Bearer; member+ re-checked in the proposal's workspace | 200 `{alreadyApproved:false,appliedActionIds,staleActionIds}`; same-key repeat returns `{alreadyApproved:true}` without writes. Expired or preflight-stale proposals are marked expired and rejected with 409 before writes; a version race during apply skips and reports that action | 400, 401, 403, 404, 409 |
| `GET /ai/usage` | Bearer; query: `days` (1-30, default 7) | 200 `{days, byFeature, total, quota:{limit,usedToday,embedLimit,embedUsedToday,resetsAt}}`; each metric has calls, failures, cacheHits, samples, tokensIn, tokensOut, estCost and p95LatencyMs. p95 uses nearest-rank over real model attempts, excluding cache/sample and quota/limiter/unavailable fallbacks | 400, 401, 429 |

- **Task stats:** `GET /workspaces/:workspaceId/tasks/stats?tz=Area/City` returns counts by status, the total, unfinished tasks due before today (`overdue`) and due within the next 7 days including today (`dueThisWeek`), and the number of tasks completed on each of the last 7 calendar days in the given time zone (zero-filled, oldest first), plus their sum. The route is registered before `/tasks/:taskId`. An invalid `tz` returns 400.
- **Error shape:** `{ error: { code, message, details? } }`, with `details` as `Array<{ path: string, message: string }>` or omitted.
- **Codes:** `VALIDATION_ERROR` 400, `PAYLOAD_TOO_LARGE` 413, `UNAUTHORIZED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `CONFLICT` 409, `RATE_LIMITED` 429, `INTERNAL` 500.
- **AI errors:** when a feature has no sample answer, a reached daily limit or a provider rate limit returns `RATE_LIMITED`, and any other AI failure returns `INTERNAL`. Messages are fixed, so provider details are never sent. A refused AI call returns `FORBIDDEN` with `details[0].path` set to `ai.workspace` (an owner has not turned AI on) or `ai.consent` (this person has not agreed).
- **User shape:** `{ id, name, email, aiConsentVersion }`, where the last one is null without an agreement. A Mongoose `toJSON` transform maps `_id` to `id` and drops `passwordHash`.
- **Workspace shape:** `{ id, name, ownerId, aiEnabled }`. `ownerId` is the User id string. `toJSON` maps `_id` → `id`.
- **Workspace member shape:** `{ userId, role, name, email }`. `role` ∈ `owner | member | viewer`. `name` and `email` are joined from User.
- **Invites:** a link works once, for 7 days, and never grants `owner`. Only the SHA-256 hash of the 256-bit token is stored, and the token is sent in request bodies because URLs are logged. Unknown, used, expired and revoked links get the same answer. Accepting uses the link and creates the membership in one transaction. When an owner is demoted or removed, their open links are revoked.
- **Roles:** `owner > member > viewer`. `requireRole(min)` allows `role >= min`. The last owner cannot demote themselves or leave (returns `FORBIDDEN`). Membership changes in one workspace run one at a time in a transaction (`db/workspaceLock.ts`), so two owners who leave at the same moment cannot leave it without an owner.
- **Task shape:** `{ id, workspaceId, title, description, status, priority, dueDate, labels[], assigneeId, subtasks[], createdBy, version, embeddingStatus, completedAt, createdAt, updatedAt }`. `status` ∈ `todo | in_progress | done`; `priority` ∈ `low | medium | high`; `dueDate` and `assigneeId` nullable; `subtasks` capped at 30. Every successful task PATCH increments `version` atomically. `completedAt` is an ISO string or null. It is set when a task is created as `done` or moves to `done`, cleared when it leaves `done`, and stays null for tasks that were already done before the field existed.
- **Task pagination:** cursor is base64url JSON `{v, i}` where `v` is the sort value (createdAt or dueDate with null-sentinel) and `i` is the `_id` tiebreak. Sort is 2-key (`sortVal`, `_id`) so pages never duplicate or skip. `null` dueDate sorts last in both directions.

## 6. Request pipeline (Express 5)
Order: pino-http, helmet, cors, `/health`, rate limiter, `express.json({ limit: "100kb" })`, routes, 404 handler, error handler. The overall limits sit before body parsing so throttled requests stay cheap. All limits are in `middleware/rateLimits.ts`:

| What | Default limit |
|---|---|
| All requests | 3000 per 15 minutes per address, and 600 per signed-in person |
| `/auth/*` | 1500 per 15 minutes per address |
| Failed password attempts (sign-in and change password) | Per 15 minutes: 10 per account and address, 50 per address, 100 per account |
| New accounts | 10 per hour per address (a taken email also counts), and 50 per hour in total |
| `/invites/*` | 30 per 15 minutes per address |
| `/ai/*` | 30 per 10 minutes per person |

People can share an address (a campus, a mobile network), so the limits that matter most follow the account. The address limits are an outer layer and are only as good as `TRUST_PROXY_HOPS`. The 100-per-account limit stops guessing from many addresses; the cost is that someone can block new sign-ins to an account for 15 minutes, while devices already signed in keep working. `RATE_LIMIT_ENABLED=false` turns every limit off (local development only). Counters are kept in memory: they reset when Render spins down and cover one instance only.

Validation: a Zod middleware parses `params`, `query` and `body` and stores the result on `req.valid` (typed). Express 5 makes `req.query` a read-only getter, so it is never assigned. Mongoose runs with strict schemas and `sanitizeFilter: true` for NoSQL operator injection.

## 7. Data model

| Collection | Key fields |
|---|---|
| User | name, email (unique), passwordHash, aiConsent (version, acceptedAt; null without an agreement). Records from v1 may still hold an unused refreshTokens[] |
| Session | sid (unique), userId, currentHash, recent[] (hash, usedAt; last 5), device, createdAt, lastUsedAt, expiresAt (deleted automatically), maxExpiresAt |
| Workspace | name, ownerId (who created it; permissions come from WorkspaceMember), membershipVersion, aiEnabled (off by default), aiChangedBy, aiChangedAt |
| WorkspaceMember | workspaceId, userId, role (`owner`, `member`, `viewer`) |
| WorkspaceInvite | workspaceId, tokenHash (unique), role, label, createdBy, expiresAt, usedBy, usedAt, revokedAt. Deleted 30 days after expiry |
| Task | workspaceId, title, description, status, priority, dueDate, labels[], assigneeId, subtasks[] (`{title, done}`, max 30), createdBy, version, embeddingStatus (`clean`, `dirty`), completedAt, timestamps |
| RagChunk | workspaceId, sourceType, sourceId, text, embedding (768 floats), updatedAt |
| AgentProposal | workspaceId, createdBy, actions[], targetVersions, expiresAt, idempotencyKey, status, snapshot |
| AiLog | userId, workspaceId, feature, model, tokensIn, tokensOut, latencyMs, estCost (null when the model has no price), success, cacheHit, fromSample, errorCode. Never stores prompt or response text. workspaceId is nullable |
| AiQuota | _id (`userId:day:kind`, where the day is US Pacific and the kind is `text` or `embed`), used, expiresAt. Deleted after 3 days |

Indexes: `{workspaceId, status}`, `{workspaceId, dueDate}`, `{workspaceId, completedAt}`, `Session.sid`, `Session.{userId, lastUsedAt}`, and one vector index on `RagChunk.embedding` with `workspaceId` and `sourceType` as filter fields. MongoDB has no row-level security, so isolation is enforced in code and inside every `$vectorSearch` filter. Subtasks are embedded and capped to avoid unbounded arrays and `$lookup`.

Atlas M0 limits that shape the design: 512 MB storage, 100 operations per second, 500 connections, and at most 3 search and vector indexes combined. A 768-float vector is 3,072 bytes.

## 8. LLM layer and AI features

| Feature | Mechanism |
|---|---|
| Quick-add | Model returns JSON validated with Zod, one retry, confirm chip. On quota, rate limit, outage or parse failure the API returns an error, never a sample, and the UI opens the task form with the text the user typed |
| Subtasks | Same pattern. The API returns suggestions; the user adds the ones they want to the task form, and they are saved as embedded checklist items when the task is saved |
| Insight | Task-only vector search pre-filtered by workspaceId after membership check; status, priority, dates and assignee are read live from the database for each match; member names in the question and the assignee are sent as "Member 1" and put back into the answer; it sees only the top matches, so it cannot give complete lists; plain-text answer; retain each `[task:<id>]` only when retrieved and confirmed to exist in that workspace |
| Agent | Proposals only (section 9) |
| Observability | Each call writes an `AiLog` row. The Usage page shows p95 latency and estimated cost per feature |

**`llm/` module:** provider interface, token-bucket limiter, retry with exponential backoff and jitter, response cache keyed by (prompt hash, model), per-user quota, cached sample fallback, logging. No provider SDK is called anywhere else. Model IDs and limits come from env.

**Models:** by default `gemini-3.1-flash-lite` for text (with `gemini-3.5-flash-lite` as the fallback) and `gemini-embedding-001` for embeddings at 768 dimensions through `outputDimensionality`. All are set through environment variables, and the embedding dimensions must match the vector index.

**Provider limits:** request and daily quotas depend on the provider account and can change. The `llm/` module reads per-model limits from environment variables. When a limit is reached, features that have a saved sample answer return it instead of failing.

**Permission to use AI:** two permissions are needed, and both are off until someone gives them. An owner turns AI on for the workspace, and each person agrees to the AI notice before using AI features. `assertAiAllowed` in `modules/ai/consent.ts` checks both for every route that calls the provider, and the embedding worker only reads workspaces where AI is on. The workspace switch covers tasks written by all its members, including those who have not agreed themselves. Raising `AI_CONSENT_VERSION` asks everyone again. The notice itself is `components/ai-notice.tsx` in the web app, so change both together.

| Feature | Sent to Google |
|---|---|
| Search index (automatic while AI is on) | Title, description, subtasks, labels |
| Quick add | The text typed |
| Subtasks | Title, description, existing subtasks |
| Insight | The question, and up to `ASK_TOP_K` matching tasks with status, dates and assignee as "Member 1" |
| Agent proposals | Title, description, status, dates and subtasks of the chosen tasks |

Emails and passwords are never added. Names and other details that people write inside a task are sent as they are. Turning AI off stops new calls at once and deletes the search data; a call already on its way can finish at Google, but its result is thrown away. Turning it on marks every task for indexing again.

**Limits per person:** each person gets `LLM_USER_DAILY_QUOTA` text calls (default 30) and `LLM_USER_DAILY_EMBEDS` embeddings (default 200) per US Pacific day. A call is counted in one database write before it is sent, so parallel requests cannot pass the limit, and is given back if the provider does not answer. Cache hits and samples are free. Insight checks the text limit before it spends an embedding. When someone runs out of embeddings, the worker leaves only that person's tasks until the reset.

**Embeddings:**
- 768 dimensions (quality is about the same as 3072, with 75% less storage). Normalize vectors in code (L2) for dimensions other than 3072.
- `RETRIEVAL_DOCUMENT` for ingestion and `RETRIEVAL_QUERY` for searches. One model and dimension per index; switching models means re-embedding everything.
- Chunk and embed in the background. A task edit only sets `embeddingStatus: "dirty"` and the worker re-embeds. Saving a task never calls the LLM.
- One `RagChunk` collection with a `sourceType` filter keeps the index count low.
- `embedContent` can return 429 even under quota, so it always uses backoff with jitter.

**Retrieval:** filter by `workspaceId` only. Callers must be workspace members; roles apply to the workspace, not individual tasks. Per-task restricted visibility is out of scope. Hybrid keyword + vector retrieval is a later improvement.

**Prompt injection:** task text is untrusted. Use delimiters, never let retrieved text trigger actions, validate outputs with Zod, enforce citations, and require approval for writes.

## 9. Agent safety
Each proposal stores the target document versions (preconditions), a short TTL, a single-use idempotency key, and a snapshot taken before changes for undo and audit. On approval the server re-checks the approver's role and that each target still matches its stored version; a mismatch aborts that action. v1 has two tools: generate subtasks and reschedule overdue tasks.

## 10. Evals
```
evals/cases.jsonl    {id, feature, input, expected}, 50 cases
evals/fixtures/      recorded model responses
evals/fixtures/live/ provider-specific recordings produced on demand (not committed)
evals/run.ts         runs cases and prints a results table
evals/results/       offline baseline and latest live comparison table
```

| Tier | When | Checks |
|---|---|---|
| Replay | Every PR, no API calls | Validates recorded outputs. For ask cases, retrieval and groundedness are fixture-consistency checks (recorded retrieved IDs vs expected IDs, and citations vs recorded retrieved/existing IDs); live vector retrieval quality is not measured. CI enforces the recorded thresholds. |
| Live | On demand (`pnpm eval:record`) | Records responses from real providers for a comparison; the result can be partial (see below) |

Live comparisons call real providers and are separate from offline replay, which is what pull requests run. Groq is used only by the eval runner and is never selected by the production `getLlm()`. The runner uses an isolated in-memory database and stops when a provider reports rate limiting or paid usage, so a comparison can be partial; the latest live report says which providers finished. Agent cases are graded by the final database state, including whether unrelated tasks changed. Replay metrics describe recorded fixtures, not live model or vector-search quality. A model without a price is reported as unpriced, not as zero cost.

## 11. Testing approach
- API tests use Vitest, Supertest and mongodb-memory-server as a one-node replica set (transactions need one), with the Mongo binary cached in CI.
- mongodb-memory-server cannot run `$vectorSearch`. Vector queries sit behind a repository interface; CI uses a fake, and real retrieval is tested locally against the dev Atlas cluster or `mongodb-atlas-local` (indexing lags by several seconds after seeding).

## 12. Deployment
- **API (Render):** `render.yaml` defines the service, frozen-lockfile install, API build/start commands and `/health` health check. The start script runs `node dist/server.js`. Enter `MONGODB_URI` and `CORS_ORIGIN` privately in Render; the manifest generates `JWT_ACCESS_SECRET` (at least 32 characters in production). Other settings use the defaults in `apps/api/src/config/env.ts`; set `GEMINI_API_KEY` to enable live AI calls.
- **Web (Vercel):** `apps/web/vercel.json` identifies the Next.js app. Set `API_ORIGIN` to the Render service origin for the existing rewrite. Set Render's `CORS_ORIGIN` to the Vercel site origin.
- **Proxy:** `render.yaml` sets `TRUST_PROXY_HOPS=1`. Inspect the API's `requestIp` and `xForwardedFor` log fields behind the deployed proxy chain and adjust the hop count if the logged address is not the real client.
- **Atlas:** allow `0.0.0.0/0` only at deploy time, with a strong password. An idle M0 cluster can pause, so confirm it is active before a demo.

## Implementation notes

- The dashboard chart uses recharts.
- The web client keeps the workspace choice in `localStorage` (`tasksight.workspaceId`), always inside try/catch.
- Every task query key starts with `["tasks", workspaceId]`, so one invalidation refreshes the board and the dashboard.
- The board loads pages of 100 up to 300 tasks, then shows a notice.
- `ApiError.code` can be `NETWORK` (web only, not one of the shared error codes).
- The API is bundled with tsup for production. Render and Vercel are configured in `render.yaml` and `apps/web/vercel.json`.
- Known gaps are tracked in `docs/internal/issues.md`; improvement ideas are in `docs/internal/improvements.md`.
- Every model call goes through `getLlm()`, which handles caching, per-user quotas, rate limits, retries, sample fallbacks for supported features, and usage logging. Prices are in `llm/pricing.ts`; a model without a price gives `estCost: null`.
- The API starts without `GEMINI_API_KEY`; subtasks and Insight then return saved sample answers, and quick add returns an error.
