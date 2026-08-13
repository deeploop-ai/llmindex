# Contributing to Mossbase

Thank you for your interest in contributing to Mossbase.

## Development setup

```bash
git clone https://github.com/deeploop-ai/mossbase.git
cd mossbase
pnpm install
pnpm nx run-many -t build -p @mossbase/core @mossbase/mcp @mossbase/cli
```

Set an LLM API key for agent flows:

```bash
export ANTHROPIC_API_KEY=sk-ant-...
```

## Common tasks

```bash
# Run all checks (lint, test, build, typecheck)
pnpm nx run-many -t lint test build typecheck

# Run core tests only
pnpm nx test @mossbase/core

# Run E2E tests
pnpm nx test @mossbase/core -- test/e2e/

# Build CLI (builds core/mcp/web first via the dependency graph)
pnpm nx build @mossbase/cli
```

## Project structure

- `packages/core` — OKF model, agent engine, tools, policies, adapters
- `packages/mcp` — MCP server exposing core tools and agent runners
- `apps/cli` — `mossbase` CLI and TUI shell
- `schema-packs/` — vault templates (personal, research, data-catalog)
- `docs/` — design docs and CLI reference

## Code guidelines

- Keep business logic in `@mossbase/core`; CLI and MCP should be thin I/O layers.
- Match existing TypeScript style: strict mode, ESM, colocated `*.spec.ts` tests.
- Prefer minimal, focused diffs. Do not refactor unrelated code in the same PR.
- Run `pnpm nx format:check` before submitting.

## Pull requests

1. Fork and create a feature branch from `main`.
2. Add or update tests for behavior changes.
3. Ensure CI passes locally (`pnpm nx run-many -t lint test build typecheck`).
4. Describe what changed and why in the PR body.

## Reporting issues

Include: Mossbase version (`mossbase --version`), Node version, vault schema pack, reproduction steps, and expected vs actual behavior.

## License

By contributing, you agree that your contributions will be licensed under the [Apache License 2.0](LICENSE).
