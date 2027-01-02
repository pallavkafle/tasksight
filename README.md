# TaskSight

A workspace task manager for planning tasks, asking questions about task data, and reviewing proposed changes.

[![CI](https://github.com/pallavkafle/tasksight/actions/workflows/ci.yml/badge.svg)](https://github.com/pallavkafle/tasksight/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

## Live demo

- Web: [tasksight-one.vercel.app](https://tasksight-one.vercel.app/)
- API health: [tasksight-api.onrender.com/health](https://tasksight-api.onrender.com/health)

The API sleeps when idle on the free hosting plan, so its first request can take up to a minute. Register a free account and use synthetic data only: the free-tier model provider may use requests to improve its products.

AI features are off in a new workspace. To try them, read the notice under Members and turn AI on.

## Screenshots

![TaskSight dashboard with task statistics, overdue and in-progress lists, and weekly progress](docs/images/dashboard.png)

| Board                                                                             | Insight                                                                                 |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| ![Kanban board with task columns, filters, and task cards](docs/images/board.png) | ![Insight conversation with answers linked to workspace tasks](docs/images/insight.png) |

| Agent                                                                                        | Usage                                                                                   |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| ![Agent proposal showing proposed task changes and approval controls](docs/images/agent.png) | ![Usage page showing calls, tokens, estimated cost, and latency](docs/images/usage.png) |

## Features

- Add tasks in natural language, review the parsed task, then confirm or use the manual form.
- Manage tasks on a Kanban board with owner, member, and viewer roles; priority, assignee, and label filters; and touch drag.
- Ask Insight about workspace tasks and follow citations to the tasks used.
- Review proposed task changes and approve them before they are applied.
- Decide whether AI is used: an owner turns it on for the workspace, and each person agrees before using it. Tasks and boards work without it.
- View AI call, token, estimated cost, quota, and p95 latency metrics.
- Create workspaces and manage their members.

## Tech stack

| Area                | Technology                                                          |
| ------------------- | ------------------------------------------------------------------- |
| Web                 | Next.js 16.4.6, React 19.3.0, TypeScript ~6.0.3, Tailwind CSS 4.3.3 |
| API                 | Express ^5.3.0, TypeScript ~6.0.3                                   |
| Data and validation | MongoDB Atlas, Mongoose ^9.12.2, Zod ^4.6.7                         |
| Tooling             | Node.js >=22, pnpm 12.18.0                                          |

## Architecture

```mermaid
flowchart LR
    browser["Browser"] --> web["Next.js on Vercel"]
    web --> api["Express API on Render"]
    api --> db["MongoDB Atlas"]
    api --> vector["Atlas Vector Search"]
    api --> provider["Model provider"]
    api --> worker["Embedding worker"]
    worker --> db
    worker --> provider
```

The browser calls the web app on the same origin; Next.js rewrites `/api/*` requests to the API. This keeps browser requests first-party, including the refresh cookie. The Express API handles authentication, workspaces, tasks, and AI routes, and connects to MongoDB Atlas. An in-process worker creates embeddings for task records, which Insight retrieves with workspace filters. Provider calls go through the API's `llm` module.

## Key design decisions

- Use the same-origin rewrite so refresh cookies remain first-party.
- Use 768-dimension embeddings to keep vector storage small for the free Atlas tier.
- Filter vector searches by workspace in the query because MongoDB does not provide row-level security.
- Require approval for agent changes and check task versions before applying them.

## Local setup

### Prerequisites

- Node.js 22 or newer
- pnpm 12.18.0

### Install and configure

```text
pnpm install --frozen-lockfile
```

Copy the API environment example to a local environment file:

```powershell
Copy-Item apps\api\.env.example apps\api\.env
```

```sh
cp apps/api/.env.example apps/api/.env
```

Required for the API: `MONGODB_URI`. Authentication also needs `JWT_ACCESS_SECRET`; production requires at least 32 characters. Set `CORS_ORIGIN` to the web app's origin when deploying. On Vercel, set `API_ORIGIN` to the API origin.

The API environment names that are optional or have defaults are: `NODE_ENV`, `PORT`, `CORS_ORIGIN`, `APP_VERSION`, `RATE_LIMIT_MAX`, `RATE_LIMIT_USER_MAX`, `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_ENABLED`, `AUTH_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_WINDOW_MS`, `AUTH_BRUTE_LIMIT_MAX`, `AUTH_BRUTE_ADDRESS_MAX`, `AUTH_BRUTE_ACCOUNT_MAX`, `AUTH_BRUTE_LIMIT_WINDOW_MS`, `SIGNUP_LIMIT_MAX`, `SIGNUP_LIMIT_TOTAL_MAX`, `SIGNUP_LIMIT_WINDOW_MS`, `INVITE_RATE_LIMIT_MAX`, `INVITE_RATE_LIMIT_WINDOW_MS`, `TRUST_PROXY_HOPS`, `REFRESH_TOKEN_TTL_DAYS`, `SESSION_MAX_DAYS`, `REFRESH_GRACE_SECONDS`, `GEMINI_API_KEY`, `GEMINI_TEXT_MODEL`, `GEMINI_FALLBACK_MODEL`, `GEMINI_EMBED_MODEL`, `EVAL_GEMMA_MODEL`, `GROQ_API_KEY`, `EVAL_GROQ_MODEL`, `EMBED_DIMENSIONS`, `VECTOR_INDEX_NAME`, `ASK_TOP_K`, `EMBED_WORKER_ENABLED`, `EMBED_WORKER_INTERVAL_MS`, `EMBED_LEASE_SECONDS`, `LLM_TEXT_RPM`, `LLM_TEXT_RPD`, `LLM_FALLBACK_RPM`, `LLM_FALLBACK_RPD`, `LLM_EMBED_RPM`, `LLM_EMBED_RPD`, `LLM_RETRY_ATTEMPTS`, `LLM_RETRY_BASE_MS`, `LLM_CACHE_TTL_SECONDS`, `LLM_CACHE_MAX_ENTRIES`, `LLM_USER_DAILY_QUOTA`, `LLM_USER_DAILY_EMBEDS`, `AI_RATE_LIMIT_MAX`, `AI_RATE_LIMIT_WINDOW_MS`, and `AGENT_PROPOSAL_TTL_MINUTES`.

With `GEMINI_API_KEY` empty, quick add opens the task form with your text, and subtasks and Insight use saved sample answers. Agent proposals need a provider key.

### Atlas Vector Search index

Insight requires a Vector Search index named `rag_chunks_vector` on the `ragchunks` collection. Create it with this definition:

```json
{
  "fields": [
    {
      "type": "vector",
      "path": "embedding",
      "numDimensions": 768,
      "similarity": "cosine"
    },
    { "type": "filter", "path": "workspaceId" },
    { "type": "filter", "path": "sourceType" }
  ]
}
```

Insight requests can fail if the index is missing.

### Run and check the apps

Start the API and web app in separate terminals:

```text
pnpm --filter @tasksight/api dev
pnpm --filter @tasksight/web dev
```

Run the checks and builds:

```text
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm --filter @tasksight/api build
pnpm --filter @tasksight/web build
```

## AI evals and telemetry

Run `pnpm eval:replay` for an offline replay of 50 recorded cases. It uses saved fixtures, makes no network or quota calls, runs in CI, and fails below its thresholds.

For ask cases, retrieval and groundedness are fixture-consistency checks (recorded retrieved IDs vs expected IDs, and citations vs recorded retrieved/existing IDs); live vector retrieval quality is not measured.

The latest live provider comparison is partial: it is marked incomplete and stopped after the provider indicated paid usage. It was generated on 2026-12-01.

The Usage page reports calls, tokens, estimated cost at paid-tier prices, and p95 latency. The p95 calculation excludes cache hits, sample responses, and quota, limiter, or unavailable fallbacks. Each `AiLog` row records call metrics and flags; prompts and answers are not stored.

## Project structure

```text
apps/
  api/          Express API, routes, models, and AI services
  web/          Next.js web app and UI components
packages/
  shared/       Shared schemas and types
evals/          Offline replay cases and recorded fixtures
docs/            Project guides and internal lists
```

## Limitations and next steps

- Insight searches task data, not comments. It reads only the closest matches, so it cannot list or count every task.
- Insight sends the matching tasks, including assignee names, to Gemini.
- Insight returns plain text and does not stream responses.
- Web tests cover helper and client behavior; there is no browser-level UI test suite.
- The board displays up to 300 tasks and shows a notice when the list is truncated.

## Documentation

- [Architecture](docs/architecture.md)
- [Design](docs/design.md)
- [Product brief](docs/product.md)
- [Contributing](CONTRIBUTING.md)

## License

MIT. See [LICENSE](LICENSE).
