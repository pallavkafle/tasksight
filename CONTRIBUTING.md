# Contributing

Thanks for taking a look at TaskSight. Setup, architecture and decisions are in the [README](README.md).

## Requirements

Node 22 or newer and pnpm 12.18.0.

## Checks

Run these before you open a pull request. CI runs the same steps.

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm format:check
pnpm test
pnpm --filter @tasksight/api build
pnpm --filter @tasksight/web build
pnpm eval:replay
```

## Branches and pull requests

`v2` is where development comes together. `main` is the stable branch, and every merge into it is deployed.

1. Update `v2` and branch from it: `feat/...`, `fix/...`, `refactor/...`, `chore/...`, `test/...` or `docs/...`.
2. Build one feature or fix per branch, in a few meaningful commits: for example the API, its tests, the web part
   and the documentation. Each commit should pass the checks.
3. When it is complete, open one pull request into `v2`. Do not open one per commit, and keep unrelated work out.
4. Merge with **Create a merge commit** after CI passes, so the separate commits stay visible.

Use conventional commits that describe the work, for example `feat(api): add transactional change records`. Do not use
version or phase names. Never force-push `main` or `v2`.

## Releases

`main` only receives a stable release that was decided on, not every finished feature. It is one pull request from `v2`,
merged with **Create a merge commit** so the history of both branches stays connected. Tags are never moved.

## Code style

- TypeScript in strict mode with `noUncheckedIndexedAccess`. No `any`.
- Prettier formats the code: double quotes, semicolons, trailing commas, print width 100.
- Validate every request body, query and path parameter with a Zod schema from `packages/shared`.
- Scope every database query by workspace. Never trust a client-supplied workspace id without a membership
  check.
- Model calls go through `apps/api/src/llm` only. Text from users or tasks that goes into a prompt is wrapped in
  delimiters and sanitized.

## Tests

- API tests use Vitest, Supertest and an in-memory MongoDB. They never call the network or need an API key; use
  the fake provider in `apps/api/tests/helpers`.
- Add a test for every behavior change. Prove a bug fix by showing the test fails before the fix.

## Security

Never commit `.env` files or keys. Use synthetic data for demos and screenshots.
