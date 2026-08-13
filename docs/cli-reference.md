# Mossbase CLI Reference

Command-line interface for the Mossbase knowledge runtime (`@mossbase/cli`).

---

## Installation

From the monorepo (development):

```bash
pnpm install
pnpm nx build cli
```

Run via:

```bash
node apps/cli/dist/main.js <command>
# or after linking:
pnpm nx run cli:build && node apps/cli/dist/main.js status
```

Global install:

```bash
npm install -g @mossbase/cli
mossbase --version
```

The npm package is `@mossbase/cli`; the executable on your PATH is still `mossbase`.

---

## Vault discovery

Commands that operate on a vault resolve its root in this order:

1. `--vault` / `-C` flag
2. `MOSSBASE_VAULT_PATH` environment variable
3. Walk up from the current directory looking for `.mossbase/config.yaml`

---

## Commands

### `mossbase init [path]`

Create a new vault from a schema pack.

| Flag | Default | Description |
|------|---------|-------------|
| `--pack` | `research` | `personal` or `research` |
| `--name` | directory name | Vault name in config |
| `--description` | `""` | Vault description |

```bash
mossbase init ./my-knowledge --pack research
```

Creates `.mossbase/config.yaml`, directory skeleton, `index.md`, `log.md`, and initializes git when available.

---

### `mossbase ingest <source>`

Alias: `mossbase add <source>` — identical behavior.

Run the ingest agent on a source. Writes to a draft branch when `git.draft_branch` is enabled.

| Flag | Default | Description |
|------|---------|-------------|
| `--type` | `auto` | `auto`, `file`, `web`, or `github` |
| `--no-draft` | false | Write directly to the current branch |
| `--vault` / `-C` | auto | Vault root |

```bash
mossbase ingest "https://example.com/article" --type web
mossbase ingest ./paper.pdf --type file
mossbase approve   # merge draft branch after review
```

Requires API keys configured in `.mossbase/config.yaml` (`agent.default_model`).

---

### `mossbase query <question>`

Search the knowledge base and synthesize a cited answer.

| Flag | Default | Description |
|------|---------|-------------|
| `--save` | false | Write answer as `type: Note` in `notes/` |
| `--model` | config | Override as `provider/model` |
| `--base-url` | — | OpenAI-compatible base URL override |

```bash
mossbase query "What is the data pipeline architecture?"
mossbase query "Compare batch vs streaming" --save
```

Uses `agent.flash_model` by default.

---

### `mossbase lint`

Check vault health: contradictions, orphans, missing cross-refs, index gaps, provenance coverage.

| Flag | Default | Description |
|------|---------|-------------|
| `--fix` | false | Propose fixes on a draft branch |
| `--json` | false | JSON output (when supported) |
| `--report` | — | Write `lint-report.json` (see [lint-report schema](lint-report-schema.json)) |
| `--min-score` | — | Exit non-zero when `health_score` is below N |

The report JSON includes `provenance_coverage` (`sources_pct`, `verified_at_pct`) for M11 provenance tracking.

```bash
mossbase lint
mossbase lint --report lint-report.json
mossbase lint --fix && mossbase approve
```

Exit code `4` when error-level issues are found.

---

### `mossbase approve`

Merge the active draft branch into the main branch (fast-forward when possible).

```bash
mossbase approve
```

---

### `mossbase reject`

Discard the draft branch without merging.

| Flag | Description |
|------|-------------|
| `--branch` | Specific draft branch name |

```bash
mossbase reject
```

---

### `mossbase status`

Show vault summary: page count, links, recent activity, git state.

| Flag | Description |
|------|-------------|
| `--json` | Machine-readable output |
| `--vault` / `-C` | Vault root |

```bash
mossbase status
```

---

### `mossbase view`

Generate an interactive knowledge graph and open it in the default browser.

| Flag | Default | Description |
|------|---------|-------------|
| `--no-open` | false | Generate HTML without opening browser |
| `--output` | `.mossbase/viz.html` | Output path |
| `--vault` / `-C` | auto | Vault root |

```bash
mossbase view
mossbase view --no-open --output ./graph.html
```

Uses Cytoscape.js (CDN) for layout. Works offline for the vault data; CDN scripts require network on first load.

---

### `mossbase mcp` / `mossbase serve`

Start the MCP server on stdio. Exposes all core tools plus `run_ingest`, `run_query`, and `run_lint`. `mossbase serve` is an alias for `mossbase mcp`.

| Flag | Description |
|------|-------------|
| `--vault` / `-C` | Vault root |

**Claude Desktop example** (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "mossbase": {
      "command": "node",
      "args": ["/path/to/mossbase/apps/cli/dist/main.js", "mcp", "--vault", "/path/to/my-knowledge"]
    }
  }
}
```

---

### `mossbase web [--port 4100] [-C vault] [--no-open]`

Start the web UI (React SPA) for the vault: page browsing/editing, knowledge graph, lint reports, chat-style querying (SSE), and source ingestion. Requires the `@mossbase/web` package to be built (`pnpm nx build @mossbase/web`).

| Flag | Default | Description |
|------|---------|-------------|
| `--port` / `-p` | `4100` | Port to listen on |
| `--vault` / `-C` | auto | Vault root |
| `--no-open` | false | Do not open the browser automatically |

```bash
mossbase web
mossbase web --port 8080 --vault ./my-knowledge
mossbase web --no-open
```

Runs on `127.0.0.1` by default. Use `Ctrl+C` to stop.

---

## Exit codes

| Code | Meaning |
|------|---------|
| 0 | Success |
| 1 | User error (invalid args, vault not found) |
| 2 | Runtime error (API, I/O) |
| 3 | Agent did not complete (max steps) |
| 4 | Lint found error-level issues |

---

## Configuration

See `.mossbase/config.yaml` created by `mossbase init`. Key sections:

```yaml
name: my-knowledge
schema_pack: research

agent:
  default_model:
    provider: anthropic    # anthropic | openai
    model: claude-sonnet-4-6
  flash_model:
    provider: anthropic
    model: claude-haiku-4-5
  max_steps: 50
  max_concurrency: 4       # max concurrent page/source operations

git:
  enabled: true
  draft_branch: true

search:
  strategy: auto
```

API keys are read from environment variables (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) or `api_key_env` in the model spec.

---

## Publishing (maintainers)

```bash
npm login
# Create the @mossbase org on npmjs.com if publishing scoped libraries

pnpm publish:libs   # @mossbase/core, @mossbase/mcp
pnpm publish:cli    # @mossbase/cli (bin: mossbase; pulls @mossbase/core + @mossbase/mcp from npm)
```


- [Quickstart](../README.md#quickstart)
- [OKF Spec](okf-spec.md)
- [Phase 1 Plan](phase-1-plan.md)
