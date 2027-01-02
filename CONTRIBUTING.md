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

`main` is the only permanent branch. It always holds the latest stable version, and every merge into it is deployed.

1. Update `main` and branch from it: `feat/...`, `fix/...`, `refactor/...`, `chore/...`, `test/...` or `docs/...`.
2. Build one milestone per branch, in a few meaningful commits: for example the API, its tests, the web part and the
   documentation. Each commit should pass the checks.
3. When the milestone is complete, open one pull request into `main`. Do not open one per commit, and keep unrelated
   work out.
4. After CI passes, squash and merge, so `main` has one clear commit per milestone. The separate commits stay visible in
   the pull request. Then delete the branch.

Use conventional commits that describe the work, for example `feat(tasks): add safe task undo`. The title of the pull
request becomes the commit on `main`, so it follows the same rule. Do not use version or phase names.

Never force-push `main`. Tags are never moved: `v1.0.0` marks the first public version.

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
