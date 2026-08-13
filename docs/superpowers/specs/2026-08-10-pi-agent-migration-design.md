# Mossbase Agent Core Migration to pi-agent — Design Spec

**Date:** 2026-08-10
**Revised:** 2026-08-11 — incorporated independent review findings (M1–M6, S1–S9)
**Status:** Approved direction, reviewed, ready for implementation planning
**Scope:** `packages/core` (agent engine + tools), `apps/cli` (commands + TUI), `packages/mcp`, `packages/web`

---

## 1. Background and Goal

Mossbase's current agent core (`packages/core/src/engine/`) is a thin wrapper over the
Vercel AI SDK (`ai` v6 + `@ai-sdk/anthropic` + `@ai-sdk/openai`): a hand-rolled agent loop
(`orchestrator.ts`), a model registry, a retry wrapper, and Anthropic cache-control plumbing.
On top of it sit seven task runners (ingest / extract / query / lint / validate / tuning /
shell) and ~25 tools defined with AI SDK `tool()` + Zod schemas.

The goal is a **full migration** of the agent runtime to the pi stack
(`@earendil-works/pi-agent-core` + `@earendil-works/pi-ai`, npm v0.84.1), replacing the
LLM call layer, agent loop, retry, cache control, event model, and tool schema system,
plus per-run session persistence. As a second phase, the interactive shell REPL
(currently Ink/React) is rebuilt on `@earendil-works/pi-tui`.

### Locked decisions (from user)

| Question | Decision |
|---|---|
| Migration depth | Full migration to pi (runtime, events, tools, sessions) |
| How pi is consumed | npm dependencies (`@earendil-works/pi-agent-core`, `@earendil-works/pi-ai`, later `@earendil-works/pi-tui`) |
| Node version | Raise engines to `^22.19.0 \|\| ^24.0.0` (pi requires >= 22.19) |
| Public API stability | Public API redesign allowed; CLI/MCP/Web consumers are updated |
| Tool schemas | Migrate ~25 tool schemas from Zod to TypeBox (see §6 for evidence) |
| Session persistence | Adopt pi `JsonlSessionRepo`; transcripts persisted under `.mossbase/sessions/` |

### Explicitly rejected

- Keeping Vercel AI SDK as an alternative backend (no dual implementation).
- Depending on `@earendil-works/pi-coding-agent` (pulls in `pi-tui`, `photon-node`,
  `pi-client`, `pi-protocol`, ~14 MB; its session/tool model is coding-specific).
- Copying pi source or git submodule (pi is consumed as published npm packages only).

---

## 2. Research findings (evidence base)

### 2.1 Current mossbase agent core

- Engine: `packages/core/src/engine/` — `orchestrator.ts` (`runAgentLoop`, `runAgentStream`),
  `model-registry.ts` (`resolveModel(ModelSpec)`), `llm-retry.ts`
  (`generateTextWithRetry`, `streamTextWithRetry`), `cache-control.ts`,
  `context.ts` (Mustache system-prompt assembly), `prompts/*.md`.
- Runners: `ingest-runner.ts`, `extract-runner.ts`, `query-runner.ts`, `lint-runner.ts`,
  `validate-runner.ts`, `tuning-runner.ts`, `shell/shell-runner.ts` — all funnel into
  `runAgentLoop`.
- Tools: `tools/define-tool.ts` wraps AI SDK `tool()`; registries in `tools/registry.ts`
  (18 tools), `tools/extract-tools.ts`, `tools/validate-tools.ts`, `tools/tuning-tools.ts`,
  `shell/shell-tools.ts`; subsets picked by `engine/pick-tools.ts`.
- Events today: `onStepFinish(AgentStepSummary)`, `onTextDelta` (query only, and it is
  per-step, not token-level), `onWarning`.
- Consumers: `apps/cli/src/commands/*`, `packages/mcp/src/mcp-tools.ts`,
  `packages/web/src/data.ts` — all only via `@mossbase/core` public API.
- Tests heavily `vi.mock('ai')` and use `test/e2e/mock-model.ts`.
- **Error semantics today:** the orchestrator never throws for LLM failures — it returns
  a result object with `status: 'error'` (`orchestrator.ts:46-58,101-110`). Step-cap
  exhaustion returns `status: 'incomplete'` (`orchestrator.ts:34-37`). Runners and CLI
  depend on these `status` values.
- Every runner has a step cap: ingest/lint/query use `config.agent.max_steps`
  (`ingest-runner.ts:213`, `lint-runner.ts:128`, `query-runner.ts:68`), extract uses
  `config.extraction.max_steps` (`extract-runner.ts:575`), validate/tuning/shell use
  module constants (`validate-runner.ts:146`, `tuning-runner.ts:79`,
  `shell-runner.ts:60`).
- There is **no dynamic tool activation** in mossbase: `activate_skill` only loads skill
  instructions and sets `ctx.activeSkillBaseDir` (`extract-tools.ts:140-159`); the
  extract tool set is a fixed 5-tool registry (`extract-tools.ts:254-262`).

### 2.2 pi stack (D:/Codes/ai/pi, published as @earendil-works/* v0.84.1)

- `pi-agent-core`: pure library, ESM-only, Node >= 22.19. Exports `Agent`
  (`packages/agent/src/agent.ts:173`), `agentLoop`, `AgentHarness`, session abstractions
  (`Session`, `JsonlSessionRepo`), and `NodeExecutionEnv` via the
  `@earendil-works/pi-agent-core/node` subpath. Transitive dep:
  `@earendil-works/pi-telemetry`.
- `pi-ai`: provider abstraction (`createModels()`, `models.setProvider(...)`), unified
  `streamSimple`/`completeSimple`. ~30 built-in providers incl. anthropic, openai,
  deepseek. **Provider factories are NOT in the main entry** — import from subpaths, e.g.
  `@earendil-works/pi-ai/providers/anthropic`.
- Key API shapes (from `packages/agent/src/types.ts:333-443`):

```ts
interface AgentState {
  systemPrompt: string;
  model: Model<any>;
  thinkingLevel: ThinkingLevel;
  tools: AgentTool<any>[];
  messages: AgentMessage[];
  readonly isStreaming: boolean;
  readonly errorMessage?: string;
}

interface AgentTool<TParameters extends TSchema = TSchema, TDetails = any> {
  name: string; description: string; label: string;
  parameters: TParameters;                       // TypeBox schema (runtime = JSON Schema)
  prepareArguments?: (args: unknown) => Static<TParameters>;
  execute: (toolCallId: string, params: Static<TParameters>,
            signal?: AbortSignal, onUpdate?: AgentToolUpdateCallback<TDetails>)
    => Promise<AgentToolResult<TDetails>>;
  executionMode?: "sequential" | "parallel";
}

interface AgentToolResult<T> {
  content: (TextContent | ImageContent)[];
  details: T;
  usage?: Usage;
  addedToolNames?: string[];   // cache-friendly deferred-loading marker only;
                               // NOT a runtime tool-activation mechanism
  terminate?: boolean;         // stop agent after this tool batch
}

type AgentEvent =
  | { type: "agent_start" } | { type: "agent_end"; messages: AgentMessage[] }
  | { type: "turn_start" } | { type: "turn_end"; message; toolResults }
  | { type: "message_start"; message }
  | { type: "message_update"; message; assistantMessageEvent }  // token-level deltas
  | { type: "message_end"; message }        // fires for user/assistant/toolResult msgs
  | { type: "tool_execution_start"; toolCallId; toolName; args }
  | { type: "tool_execution_update"; ...; partialResult }
  | { type: "tool_execution_end"; toolCallId; toolName; result; isError };
```

- `Agent` class: `new Agent({ initialState: { systemPrompt, model, tools }, streamFn,
  getApiKey?, beforeToolCall?, afterToolCall?, shouldStopAfterTurn?, toolExecution? })`
  (`agent.ts:97-123`); `agent.subscribe(listener)`, `await agent.prompt(text)`,
  `agent.abort()`, `await agent.waitForIdle()`. `initialState` is
  `Partial<Omit<AgentState, …>>` — putting `tools` there is legal
  (`agent.ts:98-99,216-238`).
- **`AgentOptions` has NO `maxRetries`** (only `maxRetryDelayMs`, `agent.ts:121`);
  retry options must be injected through the `streamFn` wrapper (see §4.2).
- pi-ai provider retry exists (`packages/ai/src/utils/provider-retry.ts:23-67`):
  408/409/429/5xx + network errors with backoff, honors `retry-after` /
  `retry-after-ms` / `x-should-retry`, configurable via `maxRetries` /
  `maxRetryDelayMs` stream options — **but `maxRetries` defaults to 0**
  (`provider-retry.ts:109`). Retry is opt-in per call.
- Anthropic prompt caching is automatic: `resolveCacheRetention` defaults to `"short"`
  (`api/anthropic-messages.ts:45-57`) and applies `cache_control` markers to the system
  prompt (`anthropic-messages.ts:945-997`), the last tool
  (`anthropic-messages.ts:1320`), and the last user message
  (`anthropic-messages.ts:1256-1273`). This is a superset of mossbase's
  `cache-control.ts` (system prompt only). No configuration needed.
- Tool argument validation (`packages/ai/src/utils/validation.ts:285`) compiles the
  schema with TypeBox `Compile` but accepts plain JSON Schema at runtime (covered by
  pi's own tests). Still, **all** pi examples and docs use TypeBox; there is no Zod
  bridge anywhere in the pi ecosystem.
- Tool `execute` throw → runtime converts to `isError` tool result
  (`agent-loop.ts:701-707`).
- `pi-tui`: full terminal framework (retain-mode class components, no React), deps only
  `marked` + `get-east-asian-width`, Node >= 22.19. Native prebuilds only for
  darwin/win32 (modifier-key detection); absence degrades gracefully. Takes exclusive
  control of stdin/stdout (raw mode) — cannot coexist with Ink/consola while active.
  Reference consumer: `packages/coding-agent/src/modes/interactive/interactive-mode.ts`.

### 2.3 Verified replacements for existing infrastructure

| mossbase today | pi equivalent | Verdict |
|---|---|---|
| `llm-retry.ts` (429/5xx retry, 4 retries) | pi-ai `retryProviderRequest` — **opt-in**, must pass `maxRetries: 4` through a streamFn wrapper | Delete ours, but explicitly enable pi retry (§4.2) |
| `cache-control.ts` (Anthropic ephemeral cache, system prompt only) | pi-ai `cacheRetention`, default `"short"`, broader coverage | Delete ours, no replacement code |
| `model-registry.ts` (anthropic/openai/base_url) | pi-ai `createModels()` + `setProvider`; custom endpoints = hand-built `Model` literal (§4.2) | Rewrite thin |
| `orchestrator.ts` agent loop | pi `Agent` | Replace; keep status-object error semantics (§4.3) |
| `onStepFinish` / `onTextDelta` | `AgentEvent` stream + per-turn aggregator (§5.3) | Expose pi events |
| none (no transcript persistence) | `JsonlSessionRepo` under `.mossbase/sessions/` | Add (§7) |

---

## 3. Architecture after migration

```
apps/cli ─┐
packages/mcp ─┼─► @mossbase/core public API (redesigned, §8)
packages/web ─┘        │
                       ▼
        engine/ runners (ingest, extract, query, lint, validate, tuning, shell)
                       │  create per run
                       ▼
        engine/agent-factory.ts ──► pi Agent (subscribe → onEvent, session append)
                       │                    │
        engine/models.ts (pi-ai Models)     ├─ tools: AgentTool[] (TypeBox)
                       │                    └─ JsonlSessionRepo → .mossbase/sessions/
                       ▼
        @earendil-works/pi-ai (providers, retry opt-in, automatic cache control)
```

Runners keep their orchestration role (e.g. ingest = extract → validate → tuning →
write pass; lint = deterministic checks → agent audit/fix). What changes is only how a
single agent run is executed and observed.

---

## 4. Phase 1 — module-by-module changes (`packages/core`)

### 4.1 Deleted

- `engine/llm-retry.ts` (+ `llm-retry.spec.ts`)
- `engine/cache-control.ts` (+ `cache-control.spec.ts`, `test/e2e/cache-control.spec.ts`)
- `engine/model-registry.ts` → replaced by `engine/models.ts`
- `engine/orchestrator.ts` → replaced by `engine/agent-factory.ts`
- `tools/define-tool.ts` → replaced by pi-flavored `define-tool.ts`
- `tools/tool-schemas.ts` (after tool migration completes)

### 4.2 `engine/models.ts` (new)

Responsibilities:

- Keep existing `ModelSpec` shape (`{ provider, model, base_url?, api_key_env? }`) and
  `parseModelOverride` semantics — vault config and CLI flags keep working unchanged.
- Build a pi-ai `Models` instance: `createModels()`, then
  `models.setProvider(anthropicProvider())` / `setProvider(openaiProvider())` /
  `setProvider(deepseekProvider())` as needed. Provider factories import from subpaths
  (`@earendil-works/pi-ai/providers/anthropic`, etc.).
- OpenAI-compatible endpoints (`base_url` set): `openaiProvider()` takes no arguments
  (pi `providers/openai.ts:6-15`), so construct a full `Model` literal instead —
  `{ provider: "openai", api: "openai-completions", baseUrl: <override>, … }`.
  `Models.streamSimple` resolves the provider by `model.provider` and passes the model
  through unchanged (`models.ts:628-634,690-696`), so the overridden `baseUrl` takes
  effect. This covers the current DeepSeek-via-openai-provider usage.
- `ModelSpec.api_key_env`: resolve the env var named by the spec and supply it through
  `AgentOptions.getApiKey` (pi `agent.ts:102`) or a per-model auth override; missing
  key → `MossbaseError(MISSING_API_KEY)` with today's message format.
- Export `resolvePiModel(spec): { model: Model<Api>; streamFn: StreamFn }`.
- **The returned `streamFn` wraps `models.streamSimple` to inject retry options**,
  because pi's `maxRetries` defaults to 0 and `AgentOptions` cannot set it:

```ts
const streamFn: StreamFn = (model, context, options) =>
  models.streamSimple(model, context, { ...options, maxRetries: 4 });
```

  This preserves today's `DEFAULT_MAX_RETRIES = 4` behavior
  (`llm-retry.ts:21`) for 429/5xx/network errors. Non-retryable errors (401/403/404)
  still fail immediately, matching pi's retry policy.
- `temperature`: `SimpleStreamOptions` supports `temperature` (pi `types.ts:181`).
  `MossbaseAgentRunOptions` carries an optional `temperature` (from
  `config.agent.temperature`), injected through the same streamFn wrapper.

**Correction (2026-08-12, post-implementation review):** the earlier draft of this
section assumed a `{ provider: "openai", api: "openai-completions", baseUrl }` literal
would reach the completions endpoint. Verified false: pi's dispatch table is
`single ?? byApi[model.api]` (`models.ts:779`) and `openaiProvider()` registers only a
single responses-API implementation, so such a literal is routed to
`<baseUrl>/responses`. The correct approach is to register a custom provider via the
pi-ai main-entry exports `createProvider` + `openAICompletionsApi`:

```ts
models.setProvider(createProvider({
  id: "openai-compatible",
  name: "OpenAI Compatible",
  baseUrl: "https://api.openai.com/v1",   // overridden per-model via baseUrl
  auth: { apiKey: envApiKeyAuth("OpenAI-compatible API key", ["OPENAI_API_KEY"]) },
  models: [],
  api: openAICompletionsApi(),
}));
```

  `ModelSpec` with `base_url` then resolves to a literal
  `{ provider: "openai-compatible", api: "openai-completions", baseUrl: spec.base_url }`.
  API key supply stays via `AgentOptions.getApiKey` (override wins over env auth,
  pi `auth/resolve.ts:73`).

### 4.3 `engine/agent-factory.ts` (new)

Single place that constructs and runs a pi `Agent` for one mossbase task:

```ts
interface MossbaseAgentRunOptions {
  model: ModelSpec;
  systemPrompt: string;
  prompt: string;                 // user/task prompt (already wrapped by prompt-safety)
  tools: AgentTool<any>[];
  abortSignal?: AbortSignal;
  onEvent?: (event: AgentEvent) => void;
  sessionDir?: string;            // <vaultRoot>/.mossbase/sessions; undefined = no persistence
  sessionTask: string;            // "ingest" | "extract" | ... (for session metadata)
  maxTurns?: number;              // per-runner step cap, maps to shouldStopAfterTurn
}

interface MossbaseAgentRunResult {
  status: "complete" | "incomplete" | "error";   // SAME contract as today's AgentResult
  text: string;                   // final assistant text
  messages: AgentMessage[];       // full transcript
  usage?: Usage;
  errorMessage?: string;          // set when status === "error"
}

async function runMossbaseAgent(opts: MossbaseAgentRunOptions): Promise<MossbaseAgentRunResult>
```

Behavior:

- `new Agent({ initialState: { systemPrompt, model, tools }, streamFn })` with the
  retry-injecting `streamFn` from §4.2. Anthropic cache control is automatic (§2.2) —
  no code needed.
- **Error semantics preserved (no throw for LLM failures):** after
  `await agent.prompt(...)` + `waitForIdle()`, inspect `agent.state.errorMessage`.
  If set, return `{ status: "error", errorMessage, … }` — exactly today's
  `status: 'error'` contract; runners/CLI keep their existing error branches.
  Only programmer errors (bad args, tool construction) may throw.
- **Step-cap semantics preserved:** `shouldStopAfterTurn` counts turns (1 pi turn ≈ 1
  AI SDK step). The closure records when it triggered — **but only when the stopped
  turn still had an unfinished tool-call chain** (`shouldStopAfterTurn` also fires
  after a naturally-ending final turn; check the context's last message for pending
  tool calls / `stopReason === "toolUse"` before flagging). If the run ends because
  the cap fired mid-chain, return `status: "incomplete"` — matching today's
  `finishReason === 'tool-calls'` → `'incomplete'` mapping
  (`orchestrator.ts:34-37`). A run that uses exactly the cap and finishes naturally
  stays `"complete"`.
- `finishReason` (AI SDK type) disappears from the public surface; run results expose
  only the `status` union above (mossbase-local type, replaces
  `AgentResult.finishReason` in `engine/types.ts`).
- If `sessionDir` set: append every `message_end` message to a JSONL session (§7).
- Forward all events to `opts.onEvent`; wire `abortSignal` → `agent.abort()`.
- Mutating tools keep today's one-at-a-time semantics: pass
  `toolExecution: "sequential"` (or per-tool `executionMode`) so tool batches don't
  parallelize writes (pi mechanism: `agent-loop.ts:418-426`).

### 4.4 Prompts, context, safety

- `engine/context.ts`: `buildSystemPrompt` already returns `string` (`context.ts:55`) —
  unchanged. `createPromptContext` unchanged.
- `engine/prompts/*.md` templates unchanged.
- `engine/prompt-safety.ts` **must be rewritten**: it imports `SystemModelMessage`
  (`prompt-safety.ts:1`) and `withHardening` is typed over the
  `string | SystemModelMessage[]` union (`prompt-safety.ts:73-101`). With
  cache-control gone, everything operates on plain `string`.
- `engine/mutation.ts` unchanged (AsyncLocalStorage vault-write transactions are
  orthogonal to the LLM runtime).
- `engine/pick-tools.ts` unchanged in behavior; types change from AI SDK `ToolSet` to
  `AgentTool[]`.

### 4.5 Runners

All seven runners keep names, orchestration steps, and `*RunResult` shapes. Changes:

- Replace `generateTextWithRetry`/`runAgentLoop` calls with `runMossbaseAgent`.
- Options: drop `onStepFinish`/`onTextDelta`; add `onEvent?: (event: AgentEvent) => void`.
  `onWarning` stays (it is not an LLM concept).
- Each runner passes its existing step cap as `maxTurns` (values in §2.1).
- `query-runner`: token-level streaming now works via `message_update` /
  `assistantMessageEvent.type === "text_delta"` — no special casing needed.
- `extract-runner`: the tool set is a fixed 5-tool registry (§2.1); migrate as-is.
  No dynamic-tool mechanism is needed — pi's `addedToolNames` is a cache-deferral
  marker, not runtime activation, and mossbase never had runtime activation.
- `shell/shell-runner.ts`: same treatment; shell tools migrated like the rest.

### 4.6 Files importing `ai` / `@ai-sdk/*` that must change (complete list)

Beyond §4.1 deletions, these files reference AI SDK types and must be updated:

- `engine/types.ts:1-6` — `FinishReason`, `LanguageModel`, `SystemModelMessage`,
  `ToolSet`: root of runner public types. Replace with mossbase-local status union +
  pi types (`AgentEvent`, `AgentMessage`).
- `engine/runner-setup.ts:11` — `resolveRunnerModel` return type (`LanguageModel` →
  pi `Model`/`StreamFn` pair from `engine/models.ts`).
- `engine/step-summary.ts:1-2` — `StepResult`/`ToolSet`. **Decision: delete
  `AgentStepSummary` from the core public API.** The web producer synthesizes its own
  step objects per §5.3 (wire format unchanged); no other consumer remains.
- `engine/prompt-safety.ts:1` — see §4.4.
- `tools/extract-schema.ts:1` — `Tool` type → `AgentTool`.
- `engine/index.ts` / `src/index.ts` — remove AI SDK type re-exports; export pi types
  needed by consumers (`AgentEvent`, `AgentMessage`, type-only).

Test files importing `'ai'` (covered by the test rewrite in §10, listed here so the
"zero imports" acceptance grep passes): `engine/prompt-safety.spec.ts:1`,
`test/e2e/mock-model.ts:1`, `test/e2e/rebuild-resume.spec.ts:23`.

---

## 5. Phase 1 — consumer changes

### 5.1 `apps/cli/src/commands/*` and existing Ink shell

- Replace `onStepFinish` handlers with an `onEvent` handler that renders:
  - `tool_execution_start` → `› toolName(args-summary)` (current UX preserved)
  - `message_update` text deltas → streamed output for `query`
  - `tool_execution_end` with `isError` → warning line
- The Ink shell (`apps/cli/src/tui/` + `packages/core/src/shell/dispatch.ts`) gets a
  **minimal** adaptation only: map `tool_execution_start` → current step log entries
  and `text_delta` → transcript appends. No UX work — it is thrown away in Phase 2.
- `--model` override parsing unchanged (`parseModelOverride` kept).

### 5.2 `packages/mcp`

- `mcp-tools.ts`: option mapping updated (`onEvent` generally unused; job status
  reporting keeps existing shapes). No LLM SDK types leak through MCP today — keep it
  that way.

### 5.3 `packages/web`

- `data.ts`: SSE wire format (`step`, `delta` events) **unchanged** — the UI consumes
  `step` as `{stepNumber, text, toolCalls: [{toolName, input}]}` (`web/ui/src/api/query.ts:13`).
  The producer side needs a **per-turn aggregator**: accumulate
  `tool_execution_start/end` between `turn_start` and `turn_end`, then synthesize one
  `step` SSE event at `turn_end` (which carries `message` + `toolResults`).
- `delta` events map from `message_update` `text_delta`. Note: token-level deltas are
  far more frequent than today's per-step pseudo-streaming; add lightweight throttling
  on the web producer if profiling shows chatter.

---

## 6. Tool migration pattern (Zod → TypeBox)

Evidence (from pi repo): tool argument validation accepts any JSON Schema at runtime,
but the entire pi ecosystem defines `parameters` with TypeBox; there is no Zod bridge.
With ~25 schemas, a direct rewrite is cheap and keeps full static typing
(`Static<typeof Params>` in `execute`).

Standard before/after pattern:

```ts
// before (tools/page-tools.ts)
const readPage = tool({
  description: "Read a page from the knowledge base",
  inputSchema: z.object({ path: z.string() }),
  execute: async ({ path }) => { /* business logic */ },
});

// after
const ReadPageParams = Type.Object({ path: Type.String() });

const readPage: AgentTool<typeof ReadPageParams, ReadPageDetails> = {
  name: "read_page",
  label: "Read page",
  description: "Read a page from the knowledge base",
  parameters: ReadPageParams,
  execute: async (_toolCallId, { path }) => {
    /* same business logic, returns AgentToolResult */
    return { content: [{ type: "text", text }], details: { ... } };
  },
};
```

Rules:

- Business logic inside `execute` is moved verbatim; only the wrapper and the return
  shape change (tool results become `AgentToolResult.content` text blocks).
- Error semantics: pi convention is *throw on failure* — the runtime converts throws
  into `isError` tool results (`agent-loop.ts:701-707`). Migrate tools that returned
  `{ error: ... }` payloads to throw `MossbaseError`. Tools whose "error" is legitimate
  domain output (e.g. lint findings) keep returning content.
- Tool names, descriptions, and parameter JSON shapes stay byte-compatible where
  possible — prompts reference them.
- Zod remains a dependency for config/schema-pack validation (non-tool code paths).
- Affected files: `tools/registry.ts`, `tools/page-tools.ts`, `tools/index-tools.ts`,
  `tools/search-tools.ts`, `tools/git-tools.ts`, `tools/source-tools.ts`,
  `tools/fetch-tools.ts`, `tools/log-tools.ts`, `tools/extract-tools.ts`,
  `tools/extract-schema.ts`, `tools/validate-tools.ts`, `tools/tuning-tools.ts`,
  `shell/shell-tools.ts`.

---

## 7. Session persistence

- Location: `<vaultRoot>/.mossbase/sessions/`. On-disk layout is
  `sessionsRoot/<cwd-encoded-dir>/<ISO-timestamp>_<id>.jsonl`
  (pi `jsonl/repo.ts:27-34`) — the cwd-encoding is pi's scheme, leave it as-is.
  Ensure `.mossbase/sessions` is covered by vault `.gitignore` (add entry if missing).
- Session id: **do NOT use ISO timestamps in the id** — `JsonlSessionRepo` validates
  ids against `/^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/` (`jsonl/repo.ts:16-25`)
  and ISO strings contain `:`. Omit the id (repo generates uuidv7) and put
  `{ task, model }` in `metadata` instead.
- fs adapter: `NodeExecutionEnv` from `@earendil-works/pi-agent-core/node` satisfies
  `JsonlSessionRepoFileSystem` directly (verified: `harness/env/nodejs.ts:359-669` vs
  `harness/types.ts:231-256`). Construct it with `{ cwd: vaultRoot }` or pass absolute
  `sessionsRoot` — its relative paths resolve against its own cwd.
- Repo instance: one `JsonlSessionRepo` per process, `sessionsRoot` =
  `<vaultRoot>/.mossbase/sessions`.
- Wiring: `agent.subscribe` → on `message_end`, `session.appendMessage(event.message)`
  (fires for user/assistant/toolResult messages — full transcript captured).
- Failure policy: session-write failures log a warning and never fail the run.
- Distinct from `shell/session-store.ts` (shell UI state under the user config dir) —
  the two coexist; do not merge.
- No new CLI commands (no `sessions list` etc.) — YAGNI; files are for audit/debug.

---

## 8. Environment and dependency changes

| Location | Change |
|---|---|
| `packages/core` | deps: −`ai`, −`@ai-sdk/anthropic`, −`@ai-sdk/openai`; +`@earendil-works/pi-agent-core@0.84.1` (exact), +`@earendil-works/pi-ai@0.84.1` (exact), +`typebox@1.3.7` (exact, matches pi) |
| all publishable packages + CLI | `engines.node`: `^22.19.0 \|\| ^24.0.0` |
| `scripts/prepare-cli-publish.mjs:42` | hardcoded published engines string updated likewise |
| `apps/cli/src/tui/terminal.ts:10-21` | `SUPPORTED_NODE_MAJORS = [20, 22, 24]` runtime check: compare full version, require >= 22.19 when major is 22 |
| `apps/cli/src/cli.spec.ts:44-47` | version-gate tests updated: `20.19.0` and `22.12.0` must now be rejected |
| `apps/cli` build | esbuild `target: node20` → `node22` |
| `docs/phase-1-technical-design.md` | outdated Node 20 mentions corrected |

CI matrix is `[22, 24]` (`.github/workflows/ci.yml:18`) — resolves to latest 22.x
(>= 22.19), so no CI breakage. No `.nvmrc` exists.

Exact-version pinning for the pi packages controls upgrade cadence (pi itself pins all
direct deps); the rest of mossbase keeps its `^` ranges.

Note: pi-ai carries all provider SDKs as regular deps (openai, @anthropic-ai/sdk,
@google/genai, @aws-sdk/*, …), and pi-agent-core adds `@earendil-works/pi-telemetry`.
Install size grows. Accepted.

Build/packaging verification (from review): `packages/core` builds with plain `tsc` +
`nodenext` — pi's ESM-only exports and `./providers/*` wildcards resolve fine. CLI uses
esbuild `bundle:false`, so pi packages arrive as transitive npm deps; pi ships only
compiled `dist/` (no `.ts` sources). Vitest 4.1 handles ESM-only deps. No landmines.

---

## 9. Phase 2 — shell REPL rebuilt on pi-tui (`apps/cli/src/tui`)

Scope: replace the Ink/React interactive shell (~1028 lines, 10 files) with pi-tui.
Subcommand (non-TTY, citty/consola) paths are untouched.

- New components: `Editor` (prompt input, multiline, history), `ScrollView` +
  `Markdown` (transcript, streaming), `Loader` (busy state), `SelectList`-style
  confirm/approve prompts for draft approval flow.
- Consumes runner `onEvent` directly: `text_delta` streams into the current assistant
  message; `tool_execution_start/end` render tool call blocks (reference:
  pi-coding-agent `tool-execution.ts` pattern).
- Behavior preserved: intent fast-path → `runShellAgentTurn` → task dispatch
  (ingest/query/lint/approve/reject/status), vault header, draft approve flow,
  `open_refs` action.
- Keep `shell-repl-readline.ts` fallback for non-TTY.
- Lifecycle: replicate pi-coding-agent's terminal recovery (register `tui.stop()` on
  SIGINT/SIGTERM/`uncaughtException`; restore cooked mode). pi-tui must not run while
  consola prints — shell owns the terminal exclusively while active.
- Deps: −`ink`, −`ink-spinner`, −`ink-text-input`, −`react`, −`@types/react`;
  +`@earendil-works/pi-tui@0.84.1` (pinned).
- Windows/macOS native prebuild absence degrades modifier-key detection only —
  acceptable.

Phase 2 starts only after Phase 1 is merged and verified; the Ink TUI is adapted
minimally in Phase 1 (§5.1) so the CLI keeps working between phases.

---

## 10. Testing strategy

- Delete all `vi.mock('ai')` / `vi.mock('./model-registry.js')` setups.
- New test seam: pi `Agent` accepts a custom `streamFn`. Add
  `packages/core/test/e2e/fake-stream.ts` — a scripted `StreamFn` factory (mirrors
  today's `mock-model.ts` `createMockGenerateTextFromSteps`). `AssistantMessageEventStream`
  is a simple push/end/result + async-iterator (`packages/ai/src/utils/event-stream.ts:4-88`);
  pi's faux helpers `fauxAssistantMessage` / `fauxToolCall` / `fauxText` are exported
  from the pi-ai main entry (`packages/ai/src/index.ts:36`,
  `providers/faux.ts:52-99`) and can be used directly to script steps.
- Rewrite specs: `orchestrator.spec.ts` → `agent-factory.spec.ts` (including
  status/incomplete/error mapping and retry-injection);
  `model-registry.spec.ts` → `models.spec.ts` (incl. baseUrl literal construction and
  `api_key_env`); delete `llm-retry.spec.ts`, `cache-control.spec.ts`;
  `runners.spec.ts` updated to fake streamFn; tool specs updated for TypeBox +
  `AgentToolResult` shape.
- E2E (`core-loop.spec.ts`, `lint-fix-orphan.spec.ts`, `rebuild-resume.spec.ts`,
  provenance specs) run against fake streamFn; no live API keys in CI.
- New: session persistence spec (run with `sessionDir` → JSONL exists under the
  cwd-encoded dir, valid header + message entries; `repo.create`/`appendMessage`
  failure → warning logged, run still succeeds).
- Validation gate: `pnpm nx run-many -t build,test,lint -p @mossbase/core,@mossbase/cli,@mossbase/mcp-server,@mossbase/web`
  green; plus manual smoke: `mossbase query` and bare `mossbase` shell against a real
  Anthropic key in `test-vault/`.

---

## 11. Risks

- **R1 — Node >= 22.19 hard requirement.** engines + runtime check + tests updated
  (§8); CI already on 22/24.
- **R2 — pi-ai dependency weight.** All provider SDKs installed transitively. Accepted.
- **R3 — Retry silently off.** pi `maxRetries` defaults to 0 and `AgentOptions` can't
  set it; forgetting the streamFn wrapper (§4.2) silently removes all retries. Covered
  by an `agent-factory.spec.ts` test asserting `maxRetries: 4` is passed.
- **R4 — extract tool permission model** (`bash`, `write_file`, `copy_file` run with
  vault-scoped guards). Top regression-focus area; e2e extract tests must pass before
  merge.
- **R5 — pi API drift.** Packages pinned to exact 0.84.1; upgrades are deliberate.
- **R6 — pi-tui terminal exclusivity.** Shell must stop the TUI before any consola
  output; covered by lifecycle handling in §9.
- **R7 — Session id validation.** ISO timestamps in ids throw `SessionError`; ids are
  omitted (uuidv7) per §7.
- **R8 — Behavioral drift in agent trajectories.** New runtime = different tool-call
  batching/parallelism. Mutating tools forced sequential (§4.3) to match today's
  one-step-at-a-time semantics.

---

## 12. Acceptance criteria

Phase 1:

1. No imports of `ai`, `@ai-sdk/*` anywhere in the repo (full list in §4.6);
   `LanguageModel`/`ToolSet`/`StepResult`/`FinishReason`/`SystemModelMessage` gone from
   public API.
2. All existing runner behaviors preserved: same `*RunResult` shapes (modulo the
   mossbase-local replacement of `finishReason`/`steps` per §4.3/§4.6), same
   `status: complete|incomplete|error` contract (LLM failures return, not throw;
   step-cap mid-chain → `incomplete`; natural completion at cap → `complete`),
   same per-runner step caps.
3. `onEvent(AgentEvent)` exposed on all runners; CLI shows tool calls, `query` streams
   token-level deltas; web SSE wire format unchanged (per-turn aggregation allowed).
4. Retries active: streamFn injects `maxRetries: 4`; 401/403/404 fail immediately.
5. `.mossbase/sessions/**/<ISO>_<uuid>.jsonl` written per run; session failures never
   fail a run.
6. engines >= 22.19 everywhere (incl. `prepare-cli-publish.mjs` and the TUI runtime
   check); esbuild target node22; CI green.

Phase 2:

7. Bare `mossbase` shell runs on pi-tui with streaming answers, tool-call display, and
   the draft-approve flow intact; readline fallback still works with `MOSSBASE_NO_TUI=1`
   or non-TTY.
8. `ink`/`react` deps removed from `apps/cli`.

---

## 13. Implementation order (for the plan)

1. deps + engines + esbuild target + Node version gate/tests
2. `engine/models.ts` (incl. retry-injecting streamFn) + `engine/agent-factory.ts`
   + fake streamFn test seam
3. `engine/types.ts`, `engine/runner-setup.ts`, `engine/step-summary.ts`,
   `engine/prompt-safety.ts` type decoupling
4. tool migration (registry → extract → validate/tuning/shell)
5. runners one by one (query first — simplest; extract last — riskiest)
6. public API cleanup + consumers (CLI commands, Ink-shell minimal adaptation, MCP, web)
7. session persistence
8. test rewrite + e2e green
9. Phase 2: pi-tui shell (separate PR)
