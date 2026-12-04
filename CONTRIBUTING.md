# Contributing

Thanks for helping improve AI Video Factory. Keep pull requests focused and explain the user-visible change, the checks you ran, and any provider or platform assumptions.

## Development setup

- Use Node.js 24 or newer and the exact pnpm version declared by `package.json` (`pnpm 11.25.0`).
- Install with `pnpm install`, then run `pnpm doctor:setup` (the `setup` name is reserved by pnpm). It checks local tools and creates `.env` only when absent; edit credentials locally and never commit `.env`.
- Do not call live media or model providers from tests. Use the existing fake agents, gateways, stores and fixtures.
- Dependencies must be exact-pinned in package manifests; do not add version ranges.

## Branches and pull requests

1. Branch from an up-to-date `main` using a short descriptive name, such as `fix/photo-budget-copy`.
2. Keep each change focused. Update English and Turkish user-facing documentation together.
3. Push your branch and open a pull request against `main`. Include a concise summary, test evidence and screenshots for UI changes.
4. Address review feedback on the same pull request and wait for required checks before merge.

## Project conventions

- Code comments are written in Turkish. Documentation and agent instructions are in English; narration follows the episode language.
- Studio UI strings must use `msg()`/the project i18n dictionary in both Turkish and English. Pipeline logs and user errors use `msg()` with `LocalizedError` and the corresponding `packages/core/src/messages/` entries.
- Preserve existing work kinds, approval gates, cost boundaries and provider-free test patterns. Do not introduce a live provider call into tests.
- Keep dependency versions exact and update the lockfile with the repository's pnpm version.

## Required checks

Run all three checks before requesting review:

```sh
pnpm typecheck && pnpm test && pnpm test:coverage
```

Coverage is gated at 100% for lines, branches, functions and statements. Add tests for every new behavior; do not lower thresholds or mask uncovered code without a documented reason.
