# Contributing

Thanks for taking a look at TaskSight. Setup and scripts are in the [README](README.md), and the design is
described in [docs/architecture.md](docs/architecture.md).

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

- Work on one branch per change, branched from `main`: `feat/...`, `fix/...`, `chore/...` or `docs/...`.
- Use a conventional commit as the pull request title (for example `feat(api): add task export`). Pull
  requests are squash merged, so the title becomes the commit on `main`.
- `main` is protected: the CI checks must pass before a merge.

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
