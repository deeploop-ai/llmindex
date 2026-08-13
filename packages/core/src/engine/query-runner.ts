import {
  buildSystemPrompt,
  createPromptContext,
  QUERY_COMPARISON_INSTRUCTIONS,
  QUERY_SAVE_HEURISTIC,
  QUERY_SAVE_INSTRUCTIONS,
} from './context.js';
import { pickTools, QUERY_SAVE_TOOL_NAMES, QUERY_TOOL_NAMES } from './pick-tools.js';
import { defaultSessionDir, runMossbaseAgent } from './agent-factory.js';
import {
  assertNoInjection,
  withHardening,
  wrapUserContent,
} from './prompt-safety.js';
import {
  createRunnerSetup,
  resolveRunnerModel,
  vaultExists,
} from './runner-setup.js';
import type { QueryRunOptions, QueryRunResult } from './types.js';
import { MossbaseError } from '../errors.js';

export async function runQuery(opts: QueryRunOptions): Promise<QueryRunResult> {
  if (!vaultExists(opts.vaultRoot)) {
    throw new MossbaseError(
      'VAULT_NOT_FOUND',
      `No vault found at ${opts.vaultRoot}`,
    );
  }

  const setup = createRunnerSetup({
    vaultRoot: opts.vaultRoot,
    draftMode: opts.save ?? false,
  });

  const extra: Record<string, string> = {};
  if (opts.save) {
    extra.save_instructions = QUERY_SAVE_INSTRUCTIONS;
  } else if (opts.suggestSave) {
    extra.save_instructions = QUERY_SAVE_HEURISTIC;
  }
  if (opts.format === 'comparison') {
    extra.format_instructions = QUERY_COMPARISON_INSTRUCTIONS;
  }

  const wrappedQuestion = wrapUserContent(opts.question, 'user_document');
  const injectionHardening = assertNoInjection(opts.question);

  const promptCtx = createPromptContext(opts.vaultRoot, setup.config);
  const system = withHardening(
    buildSystemPrompt({
      ...promptCtx,
      prompt: 'query',
      extra,
    }),
    injectionHardening,
  );

  const toolNames = opts.save ? QUERY_SAVE_TOOL_NAMES : QUERY_TOOL_NAMES;
  const tools = pickTools(setup.tools, toolNames);
  const model = resolveRunnerModel(setup.config, 'flash', opts.model);

  const agentResult = await runMossbaseAgent({
    model,
    systemPrompt: system,
    prompt: wrappedQuestion,
    tools: Object.values(tools),
    maxTurns: setup.config.agent.max_steps,
    temperature: setup.config.agent.temperature,
    abortSignal: opts.abortSignal,
    onEvent: opts.onEvent,
    vaultRoot: opts.vaultRoot,
    sessionDir: defaultSessionDir(opts.vaultRoot),
    sessionTask: 'query',
  });

  return { ...agentResult };
}
