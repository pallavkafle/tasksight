# TaskSight

A shared task board for small teams, with optional AI that proposes and never changes anything on its own.

[![CI](https://github.com/pallavkafle/tasksight/actions/workflows/ci.yml/badge.svg)](https://github.com/pallavkafle/tasksight/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**[Live demo](https://tasksight-one.vercel.app/)** · [API health](https://tasksight-api.onrender.com/health)

> The demo runs on free hosting, so the first request can take up to a minute. **Use made-up data only**, and only if you are 18 or over (see [AI and privacy](#ai-and-privacy)).

## Why TaskSight

Small teams lose time in two ways: turning loose notes into tasks, and finding out what is going on. AI can help with both, but a tool that edits shared work by itself, or sends it to a third party without asking, is hard to trust.

TaskSight is a normal task board first. Everything works without AI. Where AI helps, it suggests, a person decides, and nothing leaves the workspace until an owner allows it.

It is built for individuals and small teams of adults who plan work together.

## Features

- **Board and dashboard:** tasks by status with drag and drop, filters, subtasks, due dates, labels and assignees, and a summary of what is overdue and done.
- **History:** every task shows who changed what, and when, including changes that AI proposed. If two people edit the same field, the second one sees both versions and decides.
- **Undo:** take back any edit in the history, or a whole approved AI proposal, unless the same field was changed again later. Deleted tasks can be restored for 30 days.
- **Workspaces:** owner, member and viewer roles, and single-use invite links that people have to accept.
- **Account:** see and sign out your devices, and change your password.
- **Quick add (AI):** type "submit report Friday, high priority" and confirm the task it reads from that.
- **Insight (AI):** ask about your tasks and get an answer that links to the tasks it used.
- **Subtasks and agent (AI):** get suggested subtasks, or a before-and-after proposal that is applied only when you approve it.
- **Usage:** AI calls, tokens, estimated cost, daily limits and p95 latency.

## Screenshots

![Dashboard with task statistics, overdue and in-progress lists, and weekly progress](assets/screenshots/dashboard.png)

| Board                                                                            | Insight                                                                              |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| ![Board with task columns, filters and task cards](assets/screenshots/board.png) | ![Insight conversation with answers linked to tasks](assets/screenshots/insight.png) |

| Agent                                                                                          | Usage                                                                                      |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| ![Agent proposal with the proposed changes and approval buttons](assets/screenshots/agent.png) | ![Usage page with calls, tokens, estimated cost and latency](assets/screenshots/usage.png) |

## Tech stack

| Area    | Technology                                                                    |
| ------- | ----------------------------------------------------------------------------- |
| Web     | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, TanStack Query |
| API     | Express 5, TypeScript, Zod, Pino                                              |
| Data    | MongoDB Atlas with Vector Search, Mongoose 9                                  |
| AI      | Google Gemini API: `gemini-3.1-flash-lite` and `gemini-embedding-001`         |
| Quality | Vitest, Supertest, in-memory MongoDB, GitHub Actions                          |
| Hosting | Vercel (web), Render (API)                                                    |

## Architecture

```mermaid
flowchart LR
    browser["Browser"] -->|"/api/*"| web["Next.js on Vercel"]
    web -->|rewrite| api["Express API on Render"]
    api --> db[("MongoDB Atlas")]
    api --> vector[("Vector Search")]
    api --> llm["llm module"] --> gemini["Gemini API"]
    worker["Embedding worker"] --> llm
    worker --> vector
```

- **A request** passes the rate limits, authentication, a role check for the workspace and Zod validation before it reaches a service. The same Zod schemas, in `packages/shared`, type the web app and the API.
- **Insight** checks membership and consent, finds the closest tasks inside that workspace, and reads their current status, dates and assignee from the database. It asks the model, then keeps only citations of tasks that were found and still exist.
- **A task change** takes one path, whether a person edits, someone approves an AI proposal or a member leaves. One transaction checks the role and whether the task has changed in the meantime, saves the task and records the old and new values. Undo is one more change on the same path.
- **An agent proposal** stores the version of every task it touches. Approval applies all of it, or nothing if one of those tasks has changed since.
- **The worker** updates the search data in the background, so saving a task never waits for the AI.

```text
apps/api          Express API: routes, modules, models, llm
apps/web          Next.js web app
packages/shared   Zod schemas and types used by both
evals             Recorded AI cases, replayed offline in CI
```

The endpoints are in `apps/api/src/routes`, and their inputs and outputs in `packages/shared/src`. Errors always look like `{ error: { code, message, details? } }`.

## Engineering decisions

| Decision                                                                                                      | Why                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The browser calls the API through the web origin                                                              | The refresh cookie stays first-party. Safari and Firefox block it otherwise                                                                                                                                     |
| Membership and task changes in one workspace run one after another, each in a transaction                     | Two owners who leave at the same moment cannot leave it without an owner, and a task cannot change without a history record. Saves in one workspace wait for each other briefly, which is fine for a small team |
| History is a separate collection, numbered per workspace                                                      | Approving several tasks stays all or nothing, and the board does not load old versions. Two changes can have the same time, but not the same number                                                             |
| An edit sends only the changed fields and the version it started from. The API compares them with the history | Edits to different fields are both kept, and only a real conflict interrupts someone                                                                                                                            |
| Deleted tasks move to their own collection, and the database removes them after 30 days                       | No task query can show a deleted task by mistake, and no cleanup job is needed                                                                                                                                  |
| One database record per signed-in device, checked on every request                                            | Signing a device out works at once. A copied refresh cookie is detected when it is used again, and ends the session                                                                                             |
| Limits follow the account as well as the address                                                              | People on one network do not block each other, and one account cannot be guessed from many addresses                                                                                                            |
| Each AI call is counted in one database write before it is sent                                               | Parallel requests cannot pass the daily limit                                                                                                                                                                   |
| Workspace filters are part of every query, including vector search                                            | MongoDB has no row-level security                                                                                                                                                                               |
| 768-dimension embeddings                                                                                      | A quarter of the storage of the full size, which matters on the free database tier                                                                                                                              |
| Only the `llm` module talks to a provider                                                                     | Limits, retries, caching and logging are in one place, and tests use a fake                                                                                                                                     |

## Security

- Passwords use Argon2id. Access tokens last 15 minutes and stay in memory. Refresh tokens rotate, are stored only as hashes, and are sent in an `HttpOnly`, `SameSite=Lax` cookie.
- Invite links work once, expire after 7 days and never grant ownership. Only a hash is stored.
- Roles are checked on the server for every workspace request.
- Task text is treated as untrusted in prompts, and model output is validated before use. The AI cannot write to a task without approval.

### AI and privacy

AI is off until an owner turns it on for the workspace, and each person also has to agree before using it. Both can be taken back.

| Feature                 | Sent to Google when AI is on                                           |
| ----------------------- | ---------------------------------------------------------------------- |
| Search data (automatic) | Title, description, subtasks and labels of every task in the workspace |
| Quick add               | The text you type                                                      |
| Subtasks, agent         | The chosen task                                                        |
| Insight                 | Your question and the closest tasks. Members appear as "Member 1"      |

This project uses the free tier of the Gemini API. Under [Google's terms](https://ai.google.dev/gemini-api/terms) (effective 23 March 2026), Google may use that content to improve its products, people may read it, and personal or confidential information must not be submitted. The terms also do not allow apps aimed at, or likely to be used by, people under 18, and require the paid tier for users in the EEA, Switzerland or the UK. That is why TaskSight is a demonstration for made-up data, not a service for real teams.

Usage records never contain prompts or answers.

## Design principles

- Show errors next to what caused them, and explain why something is unavailable.
- Never apply an AI suggestion without a clear confirmation.
- Keep everything usable with a keyboard and by touch, in the light and dark themes. Colours are tokens in `apps/web/src/app/globals.css`: teal is for actions, and coral only marks what needs attention.

## Getting started

You need Node.js 22 or newer, pnpm 12.18.0 and a MongoDB database. It has to be a replica set, because the API uses transactions. Atlas is one by default.

```text
pnpm install --frozen-lockfile
```

Copy `apps/api/.env.example` to `apps/api/.env`, fill in the values below, then start both apps in separate terminals:

```text
pnpm --filter @tasksight/api dev
pnpm --filter @tasksight/web dev
```

The web app runs on `http://localhost:3000` and the API on `http://localhost:4000`.

### Configuration

| Variable            | Needed        | Purpose                                                                                                        |
| ------------------- | ------------- | -------------------------------------------------------------------------------------------------------------- |
| `MONGODB_URI`       | Yes           | Database connection                                                                                            |
| `JWT_ACCESS_SECRET` | Yes           | Signs access tokens. At least 32 characters in production                                                      |
| `CORS_ORIGIN`       | When deployed | Origin of the web app                                                                                          |
| `API_ORIGIN`        | When deployed | Set for the web app: origin of the API                                                                         |
| `TRUST_PROXY_HOPS`  | When deployed | Number of proxies in front of the API. It must match the host, or the address limits count the wrong address   |
| `GEMINI_API_KEY`    | No            | Without it, quick add opens the form, subtasks and Insight show labelled samples, and the agent is unavailable |

Every other setting has a default. They are listed in `apps/api/.env.example` and validated in `apps/api/src/config/env.ts`. Render and Vercel are configured in `render.yaml` and `apps/web/vercel.json`.

<details>
<summary>Vector Search index for Insight</summary>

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

</details>

### Deployment

- **Render** runs the API from `render.yaml`. Enter `MONGODB_URI`, `CORS_ORIGIN` and, for AI, `GEMINI_API_KEY` in its settings. `JWT_ACCESS_SECRET` is generated.
- **Vercel** runs the web app from `apps/web`. Set `API_ORIGIN` to the address of the API.
- Both deploy from `main`.

## Testing and development

```text
pnpm lint
pnpm typecheck
pnpm format:check
pnpm test
pnpm eval:replay
```

API tests run against a real in-memory MongoDB replica set, with races repeated in parallel, and never call the network. `pnpm eval:replay` checks 50 recorded AI cases against fixed thresholds. It tests the recordings and the code around them, not live model quality. `pnpm eval:record` compares real providers on demand and needs their keys. CI runs all of this and both builds on every pull request.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow.

## Limitations and next steps

- There is no way to reset a forgotten password.
- A list of subtasks counts as one field, so two people who tick different subtasks at the same moment are asked to choose.
- History starts with the first change after this feature was added and is kept for 180 days. A deleted task is removed with its old contents after 30 days. The list of deleted tasks shows the latest 50.
- Insight sees the closest matches, so it cannot list or count every task.
- The board shows up to 300 tasks.
- Rate limits are kept in memory, so they cover one API instance and reset when it restarts.
- There is no browser test suite yet.

Planned work is in [GitHub Issues](https://github.com/pallavkafle/tasksight/issues).

## License

MIT. See [LICENSE](LICENSE).
