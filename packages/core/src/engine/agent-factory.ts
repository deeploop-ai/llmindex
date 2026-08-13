import {
  Agent,
  JsonlSessionRepo,
  type AgentEvent,
  type AgentMessage,
  type AgentTool,
  type Session,
} from '@earendil-works/pi-agent-core';
import { NodeExecutionEnv } from '@earendil-works/pi-agent-core/node';
import type { Usage } from '@earendil-works/pi-ai';
import { join } from 'node:path';
import type { ModelSpec } from '../config/vault-config.js';
import {
  createTemperatureStreamFn,
  resolvePiModel,
  type ResolvedPiModel,
} from './models.js';

/** `<vaultRoot>/.mossbase/sessions` — transcript persistence root per vault. */
export function defaultSessionDir(vaultRoot: string): string {
  return join(vaultRoot, '.mossbase', 'sessions');
}

export interface MossbaseAgentRunOptions {
  /** Raw `ModelSpec`, or a pre-resolved pi model/streamFn pair. */
  model: ModelSpec | ResolvedPiModel;
  systemPrompt: string;
  /** User/task prompt (already wrapped by prompt-safety). */
  prompt: string;
  tools: AgentTool[];
  abortSignal?: AbortSignal;
  onEvent?: (event: AgentEvent) => void;
  /** Vault root — used as the session repo cwd. */
  vaultRoot: string;
  /** `<vaultRoot>/.mossbase/sessions`; undefined = no persistence. */
  sessionDir?: string;
  /** Task label stored in session metadata ("ingest" | "extract" | ...). */
  sessionTask: string;
  /** Per-runner step cap; maps to `shouldStopAfterTurn`. */
  maxTurns?: number;
  /** Sampling temperature injected into streamFn options (config.agent.temperature). */
  temperature?: number;
}

export interface MossbaseAgentRunResult {
  /** Same contract as today's `AgentResult.status`. */
  status: 'complete' | 'incomplete' | 'error';
  text: string;
  /** Full transcript. */
  messages: AgentMessage[];
  usage?: Usage;
  /** Set when `status === "error"`. */
  errorMessage?: string;
}

function aggregateUsage(messages: AgentMessage[]): Usage | undefined {
  let usage: Usage | undefined;
  for (const message of messages) {
    if (message.role !== 'assistant' || !message.usage) {
      continue;
    }
    if (!usage) {
      usage = {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      };
    }
    usage.input += message.usage.input;
    usage.output += message.usage.output;
    usage.cacheRead += message.usage.cacheRead;
    usage.cacheWrite += message.usage.cacheWrite;
    usage.totalTokens += message.usage.totalTokens;
    usage.cost.input += message.usage.cost.input;
    usage.cost.output += message.usage.cost.output;
    usage.cost.cacheRead += message.usage.cost.cacheRead;
    usage.cost.cacheWrite += message.usage.cost.cacheWrite;
    usage.cost.total += message.usage.cost.total;
  }
  return usage;
}

/** One `JsonlSessionRepo` per process, keyed by its sessions root. */
const sessionRepos = new Map<string, JsonlSessionRepo>();

function getSessionRepo(sessionDir: string, vaultRoot: string): JsonlSessionRepo {
  let repo = sessionRepos.get(sessionDir);
  if (!repo) {
    repo = new JsonlSessionRepo({
      fs: new NodeExecutionEnv({ cwd: vaultRoot }),
      sessionsRoot: sessionDir,
    });
    sessionRepos.set(sessionDir, repo);
  }
  return repo;
}

/**
 * Construct and run a pi `Agent` for one mossbase task.
 *
 * Error semantics: LLM failures never throw — they return `{ status: "error" }`
 * after inspecting `agent.state.errorMessage`. Only programmer errors (bad
 * args, tool construction) may throw.
 */
export async function runMossbaseAgent(
  opts: MossbaseAgentRunOptions,
): Promise<MossbaseAgentRunResult> {
  const { model, streamFn, getApiKey } =
    'streamFn' in opts.model ? opts.model : resolvePiModel(opts.model);

  const effectiveStreamFn =
    opts.temperature !== undefined
      ? createTemperatureStreamFn(streamFn, opts.temperature)
      : streamFn;

  let stoppedMidChain = false;
  let turnCount = 0;

  const agent = new Agent({
    initialState: {
      systemPrompt: opts.systemPrompt,
      model,
      tools: opts.tools,
    },
    streamFn: effectiveStreamFn,
    getApiKey,
    // Mutating tools keep today's one-at-a-time semantics.
    toolExecution: 'sequential',
    shouldStopAfterTurn: (context) => {
      turnCount += 1;
      if (opts.maxTurns !== undefined && turnCount >= opts.maxTurns) {
        // The cap also fires after a naturally-ending final turn. Only flag an
        // incomplete run when the stopped turn still had an unfinished tool
        // call chain (the model asked for tools it never got to run).
        const lastAssistant =
          context.message.role === 'assistant'
            ? context.message
            : context.context.messages.at(-1);
        if (lastAssistant?.role === 'assistant' && lastAssistant.stopReason === 'toolUse') {
          stoppedMidChain = true;
        }
        return true;
      }
      return false;
    },
  });

  let session: Session | undefined;
  if (opts.sessionDir) {
    const vaultRoot = opts.vaultRoot;
    const repo = getSessionRepo(opts.sessionDir, vaultRoot);
    const modelLabel =
      'streamFn' in opts.model
        ? `${opts.model.model.provider}/${opts.model.model.id}`
        : `${opts.model.provider}/${opts.model.model}`;
    try {
      session = await repo.create({
        cwd: vaultRoot,
        metadata: {
          task: opts.sessionTask,
          model: modelLabel,
        },
      });
    } catch (error) {
      console.warn(
        `[mossbase] Failed to create session: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  agent.subscribe((event): void | Promise<void> => {
    opts.onEvent?.(event);
    if (event.type === 'message_end' && session) {
      // Drop explicit `undefined` fields before persisting (JSONL is strict).
      const message = JSON.parse(
        JSON.stringify(event.message),
      ) as AgentMessage;
      // Session failures are logged and never fail the run.
      return session.appendMessage(message).then(
        () => undefined,
        (error) => {
          console.warn(
            `[mossbase] Failed to persist session message: ${error instanceof Error ? error.message : String(error)}`,
          );
        },
      );
    }
  });

  const onAbort = () => agent.abort();
  opts.abortSignal?.addEventListener('abort', onAbort, { once: true });
  try {
    await agent.prompt(opts.prompt);
    await agent.waitForIdle();
  } finally {
    opts.abortSignal?.removeEventListener('abort', onAbort);
  }

  const { state } = agent;
  if (state.errorMessage) {
    const aborted = opts.abortSignal?.aborted ?? false;
    return {
      status: 'error',
      text: aborted
        ? `Agent aborted: ${state.errorMessage}`
        : `Agent error: ${state.errorMessage}`,
      messages: state.messages,
      errorMessage: state.errorMessage,
    };
  }

  return {
    status: stoppedMidChain ? 'incomplete' : 'complete',
    text: lastAssistantText(state.messages),
    messages: state.messages,
    usage: aggregateUsage(state.messages),
  };
}

/**
 * Final assistant text, matching the old AI SDK `generateText` `result.text`
 * semantics: the final assistant turn's text only, never an accumulation of
 * every turn's `text_delta`.
 */
function lastAssistantText(messages: AgentMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message?.role !== 'assistant') {
      continue;
    }
    return message.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('');
  }
  return '';
}
