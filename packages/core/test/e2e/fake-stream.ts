import {
  createAssistantMessageEventStream,
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  type Api,
  type AssistantMessage,
  type AssistantMessageEventStream,
  type Context,
  type Model,
  type SimpleStreamOptions,
  type StreamFn,
} from '@earendil-works/pi-ai';
import type { AgentTool } from '@earendil-works/pi-agent-core';

export interface FakeToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface FakeAssistantStep {
  text?: string;
  toolCalls?: FakeToolCall[];
  stopReason?: AssistantMessage['stopReason'];
}

export type FakeResponseStep = FakeAssistantStep | { error: string };

export interface FakeStreamCall {
  model: Model<Api>;
  context: Context;
  options?: SimpleStreamOptions;
}

/** Best-effort parse of a partial JSON arguments string (never throws). */
function safeParseJson(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Partial JSON chunk — return {} until complete.
  }
  return {};
}

function messageFromStep(step: FakeResponseStep): AssistantMessage {
  if ('error' in step && step.error) {
    return fauxAssistantMessage('', {
      stopReason: 'error',
      errorMessage: step.error,
    });
  }
  const content: AssistantMessage['content'] = [];
  if (step.text) {
    content.push(fauxText(step.text));
  }
  for (const call of step.toolCalls ?? []) {
    content.push(fauxToolCall(call.name, call.arguments));
  }
  const stopReason =
    step.stopReason ?? (step.toolCalls?.length ? 'toolUse' : 'stop');
  return fauxAssistantMessage(content, { stopReason });
}

function streamWithDeltas(
  stream: AssistantMessageEventStream,
  message: AssistantMessage,
  options?: SimpleStreamOptions,
): void {
  if (options?.signal?.aborted) {
    const aborted: AssistantMessage = {
      ...message,
      content: [],
      stopReason: 'aborted',
      errorMessage: 'Request was aborted',
    };
    stream.push({ type: 'error', reason: 'aborted', error: aborted });
    stream.end(aborted);
    return;
  }

  stream.push({ type: 'start', partial: { ...message, content: [] } });

  let content: AssistantMessage['content'] = [];
  let contentIndex = 0;
  for (const block of message.content) {
    if (block.type === 'text') {
      const partialText = { ...message, content: [...content, { type: 'text' as const, text: block.text }] };
      stream.push({
        type: 'text_start',
        contentIndex,
        partial: { ...message, content: [...content, { type: 'text' as const, text: '' }] },
      });
      stream.push({ type: 'text_delta', contentIndex, delta: block.text, partial: partialText });
      stream.push({ type: 'text_end', contentIndex, content: block.text, partial: partialText });
      content = partialText.content;
    } else if (block.type === 'toolCall') {
      const partialCall = { ...message, content: [...content, block] };
      stream.push({
        type: 'toolcall_start',
        contentIndex,
        partial: {
          ...message,
          content: [...content, { type: 'toolCall' as const, id: block.id, name: block.name, arguments: {} }],
        },
      });
      // Emit incremental argument chunks like pi's faux provider
      // (providers/faux.ts:408-420), which the TUI consumes for streaming
      // tool-call rendering.
      const argJson = JSON.stringify(block.arguments);
      const chunkSize = Math.max(8, Math.ceil(argJson.length / 3));
      for (let offset = 0; offset < argJson.length; offset += chunkSize) {
        const delta = argJson.slice(offset, offset + chunkSize);
        const argsSoFar = argJson.slice(0, offset + chunkSize);
        stream.push({
          type: 'toolcall_delta',
          contentIndex,
          delta,
          partial: {
            ...message,
            content: [
              ...content,
              {
                type: 'toolCall' as const,
                id: block.id,
                name: block.name,
                arguments: safeParseJson(argsSoFar),
              },
            ],
          },
        });
      }
      stream.push({ type: 'toolcall_end', contentIndex, toolCall: block, partial: partialCall });
      content = partialCall.content;
    }
    contentIndex += 1;
  }

  if (message.stopReason === 'error' || message.stopReason === 'aborted') {
    stream.push({ type: 'error', reason: message.stopReason, error: message });
    stream.end(message);
    return;
  }

  stream.push({ type: 'done', reason: message.stopReason ?? 'stop', message });
  stream.end(message);
}

/**
 * Build a scripted `StreamFn` that replays deterministic assistant steps.
 *
 * Tool execution is owned by the pi agent loop, not the stream function, so
 * each step only describes what the assistant says/asks for; the loop executes
 * `toolCalls` against the registered tools and feeds results back into the next
 * LLM call. Steps beyond the last are repeated. Captured `calls` expose the
 * options passed to each stream invocation (e.g. for `maxRetries` assertions).
 */
export function createFakeStreamFn(
  steps: FakeResponseStep[],
): { streamFn: StreamFn; calls: FakeStreamCall[] } {
  const calls: FakeStreamCall[] = [];
  let callIndex = 0;

  const streamFn: StreamFn = (model, context, options) => {
    calls.push({ model, context, options });
    const step = steps[callIndex] ?? steps.at(-1)!;
    callIndex += 1;

    const stream = createAssistantMessageEventStream();
    queueMicrotask(() => {
      try {
        streamWithDeltas(stream, messageFromStep(step), options);
      } catch (error) {
        const failure = fauxAssistantMessage('', {
          stopReason: 'error',
          errorMessage: error instanceof Error ? error.message : String(error),
        });
        stream.push({ type: 'error', reason: 'error', error: failure });
        stream.end(failure);
      }
    });
    return stream;
  };

  return { streamFn, calls };
}

/** Produce a single assistant-response stream from one scripted step. */
export function fakeStreamFromStep(
  step: FakeResponseStep,
  options?: SimpleStreamOptions,
): AssistantMessageEventStream {
  const stream = createAssistantMessageEventStream();
  queueMicrotask(() => {
    try {
      streamWithDeltas(stream, messageFromStep(step), options);
    } catch (error) {
      const failure = fauxAssistantMessage('', {
        stopReason: 'error',
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      stream.push({ type: 'error', reason: 'error', error: failure });
      stream.end(failure);
    }
  });
  return stream;
}

/**
 * Build a scripted `StreamFn` whose response is chosen per call by a resolver.
 * Useful when responses depend on the incoming context (system prompt / user
 * prompt), e.g. multi-source rebuild flows.
 */
export function createResolvingStreamFn(
  resolve: (
    context: Context,
    options: SimpleStreamOptions | undefined,
  ) => FakeResponseStep,
): { streamFn: StreamFn } {
  const streamFn: StreamFn = (model, context, options) => {
    const stream = createAssistantMessageEventStream();
    queueMicrotask(() => {
      try {
        streamWithDeltas(stream, messageFromStep(resolve(context, options)), options);
      } catch (error) {
        const failure = fauxAssistantMessage('', {
          stopReason: 'error',
          errorMessage: error instanceof Error ? error.message : String(error),
        });
        stream.push({ type: 'error', reason: 'error', error: failure });
        stream.end(failure);
      }
    });
    return stream;
  };
  return { streamFn };
}

/** Execute tool calls directly against a pi tool map (no agent loop). */
export async function executeToolCalls(
  tools: Record<string, AgentTool>,
  calls: Array<{ toolName: string; input: Record<string, unknown> }>,
): Promise<void> {
  for (const call of calls) {
    const tool = tools[call.toolName];
    if (!tool || typeof tool.execute !== 'function') {
      throw new Error(`Tool "${call.toolName}" is not executable in fake stream`);
    }
    await tool.execute(`fake-${call.toolName}`, call.input as never);
  }
}

/** Approve the current draft branch (mirrors CLI draft-workflow). */
export async function approveDraftBranch(vaultRoot: string): Promise<string> {
  const { SimpleGitAdapter } = await import('../../src/adapters/simple-git.js');
  const { MossbaseError } = await import('../../src/errors.js');

  const git = new SimpleGitAdapter(vaultRoot);
  const draftBranch = await git.getCurrentBranch();

  if (!draftBranch.startsWith('mossbase/draft/')) {
    throw new MossbaseError(
      'GIT_ERROR',
      `Not on a draft branch (current: ${draftBranch})`,
    );
  }

  const branches = await git.listLocalBranches();
  const mainBranch = branches.includes('main')
    ? 'main'
    : branches.includes('master')
      ? 'master'
      : await git.getCurrentBranch();

  await git.checkout(mainBranch);
  await git.merge(draftBranch, { ffOnly: true });
  await git.deleteBranch(draftBranch);
  return draftBranch;
}
