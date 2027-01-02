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

`v2` is where development comes together. `main` is the stable branch, and every merge into it is deployed.

1. Update `v2` and branch from it: `feat/...`, `fix/...`, `refactor/...`, `chore/...`, `test/...` or `docs/...`.
2. Make one improvement per branch, with its tests. Put unrelated work in another pull request.
3. Open a pull request into `v2`. Use a conventional commit that describes the work as the title, for example
   `fix(auth): isolate login limits by account`. Do not use version or phase names.
4. Merge with **Squash and merge** after CI passes. The title becomes the commit on `v2`.

## Releases

1. Open a pull request from `v2` into `main`. The title says what the release brings, for example
   `release: workspace invitations and session management`.
2. Merge with **Create a merge commit**. Never squash a release: that hides the separate commits behind one, and
   causes conflicts in the next release.
3. Tag `main` when a release is worth returning to. `v1.0.0` marks the first public version. Tags are never moved.

Commits `50c848b` and `e25cc73` on `main` are two releases that were squashed. Their separate commits are pull
requests 79 to 98 on `v2`.

Never force-push `main` or `v2`.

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
