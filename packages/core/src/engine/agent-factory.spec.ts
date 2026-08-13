import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import type { Context, Model } from '@earendil-works/pi-ai';
import { Type } from 'typebox';
import { runMossbaseAgent } from './agent-factory.js';
import { createFakeStreamFn, fakeStreamFromStep } from '../../test/e2e/fake-stream.js';

vi.mock('./models.js', () => ({
  resolvePiModel: vi.fn(),
  parseModelOverride: vi.fn(),
  createRetryStreamFn: vi.fn(),
  createTemperatureStreamFn: (streamFn: unknown) => streamFn,
  streamFn: vi.fn(),
}));

import { resolvePiModel } from './models.js';

const mockedResolvePiModel = vi.mocked(resolvePiModel);

const FAKE_MODEL: Model<any> = {
  id: 'faux-1',
  name: 'Faux Model',
  api: 'faux',
  provider: 'faux',
  baseUrl: 'http://localhost:0',
  reasoning: false,
  input: ['text'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 128000,
  maxTokens: 16384,
};

const NOOP_TOOL: AgentTool = {
  name: 'noop',
  label: 'No-op',
  description: 'Does nothing.',
  parameters: Type.Object({}),
  execute: async () => ({ content: [{ type: 'text', text: 'ok' }], details: {} }),
};

const tempDirs: string[] = [];

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function installFakeStream(steps: Parameters<typeof createFakeStreamFn>[0]) {
  const { streamFn, calls } = createFakeStreamFn(steps);
  mockedResolvePiModel.mockReturnValue({
    model: FAKE_MODEL,
    streamFn,
    getApiKey: () => 'test-key',
  });
  return calls;
}

function baseOptions(overrides: Partial<Parameters<typeof runMossbaseAgent>[0]> = {}) {
  return {
    model: { provider: 'anthropic' as const, model: 'claude-haiku-4-5' },
    systemPrompt: 'You are a helpful assistant.',
    prompt: 'Say hello.',
    tools: [] as AgentTool[],
    vaultRoot: process.cwd(),
    sessionTask: 'query',
    maxTurns: 5,
    ...overrides,
  };
}

describe('runMossbaseAgent status mapping', () => {
  it('returns complete when the run ends naturally', async () => {
    installFakeStream([{ text: 'Hello!' }]);

    const result = await runMossbaseAgent(baseOptions());

    expect(result.status).toBe('complete');
    expect(result.text).toBe('Hello!');
    expect(result.messages.length).toBeGreaterThanOrEqual(2);
    expect(result.errorMessage).toBeUndefined();
  });

  it('returns error when the stream reports an LLM failure', async () => {
    installFakeStream([{ error: 'upstream 500' }]);

    const result = await runMossbaseAgent(baseOptions());

    expect(result.status).toBe('error');
    expect(result.errorMessage).toBe('upstream 500');
    expect(result.text).toContain('upstream 500');
  });

  it('returns incomplete when the step cap fires mid tool-call chain', async () => {
    installFakeStream([{ toolCalls: [{ name: 'noop', arguments: {} }] }]);

    const result = await runMossbaseAgent(
      baseOptions({ tools: [NOOP_TOOL], maxTurns: 1 }),
    );

    expect(result.status).toBe('incomplete');
    expect(result.errorMessage).toBeUndefined();
  });

  it('stays complete when the run uses exactly the cap and finishes naturally', async () => {
    installFakeStream([{ text: 'Done at the cap.' }]);

    const result = await runMossbaseAgent(
      baseOptions({ maxTurns: 1 }),
    );

    expect(result.status).toBe('complete');
    expect(result.text).toBe('Done at the cap.');
  });

  it('returns only the final assistant text across multiple turns', async () => {
    // Turn 1: narrative text + a tool call; turn 2: final answer.
    const steps = [
      {
        text: 'Let me look that up.',
        toolCalls: [{ name: 'noop', arguments: {} }],
      },
      { text: 'The answer is 42.' },
    ];
    installFakeStream(steps);

    const result = await runMossbaseAgent(
      baseOptions({ tools: [NOOP_TOOL], maxTurns: 10 }),
    );

    expect(result.status).toBe('complete');
    expect(result.text).toBe('The answer is 42.');
    expect(result.text).not.toContain('Let me look that up.');
  });

  it('propagates abort as an error status', async () => {
    installFakeStream([{ text: 'Hello' }]);
    const controller = new AbortController();

    const promise = runMossbaseAgent(baseOptions({ abortSignal: controller.signal }));
    // Abort before the microtask that pushes the fake stream events.
    controller.abort();

    const result = await promise;
    expect(result.status).toBe('error');
    expect(result.text).toContain('abort');
  });
});

describe('runMossbaseAgent retry injection', () => {
  it('passes maxRetries: 4 through the retry-injecting streamFn', async () => {
    const { createRetryStreamFn: realCreateRetryStreamFn } = await vi.importActual<
      typeof import('./models.js')
    >('./models.js');
    const streamSimple = vi.fn(
      (_m: Model<any>, _c: Context, o?: { maxRetries?: number }) => {
        void o;
        return fakeStreamFromStep({ text: 'Retried and ok.' });
      },
    );
    const wrapped = realCreateRetryStreamFn(streamSimple as never);
    mockedResolvePiModel.mockReturnValue({
      model: FAKE_MODEL,
      streamFn: wrapped,
      getApiKey: () => 'test-key',
    });

    const result = await runMossbaseAgent(baseOptions());

    expect(result.status).toBe('complete');
    expect(streamSimple).toHaveBeenCalledWith(
      FAKE_MODEL,
      expect.anything(),
      expect.objectContaining({ maxRetries: 4 }),
    );
  });

  it('passes temperature through the injected streamFn', async () => {
    const { createTemperatureStreamFn: realCreateTemperatureStreamFn } =
      await vi.importActual<typeof import('./models.js')>('./models.js');
    const streamSimple = vi.fn(
      (_m: Model<any>, _c: Context, o?: { temperature?: number }) => {
        void o;
        return fakeStreamFromStep({ text: 'Tuned.' });
      },
    );
    mockedResolvePiModel.mockReturnValue({
      model: FAKE_MODEL,
      streamFn: realCreateTemperatureStreamFn(
        streamSimple as never,
        0.7,
      ),
      getApiKey: () => 'test-key',
    });

    const result = await runMossbaseAgent(
      baseOptions({ temperature: 0.7 }),
    );

    expect(result.status).toBe('complete');
    expect(streamSimple).toHaveBeenCalledWith(
      FAKE_MODEL,
      expect.anything(),
      expect.objectContaining({ temperature: 0.7 }),
    );
  });
});

describe('runMossbaseAgent session persistence', () => {
  function createVaultRoot(): string {
    const root = mkdtempSync(join(tmpdir(), 'mossbase-agent-session-'));
    tempDirs.push(root);
    mkdirSync(join(root, '.mossbase'), { recursive: true });
    return root;
  }

  it('writes a JSONL session under the cwd-encoded sessions dir', async () => {
    const vaultRoot = createVaultRoot();
    const sessionDir = join(vaultRoot, '.mossbase', 'sessions');
    installFakeStream([{ text: 'Persisted.' }]);

    const result = await runMossbaseAgent(
      baseOptions({
        model: { provider: 'anthropic', model: 'claude-haiku-4-5' },
        sessionDir,
        sessionTask: 'query',
      }),
    );

    expect(result.status).toBe('complete');

    const files = findJsonlFiles(sessionDir);
    expect(files).toHaveLength(1);

    const content = readFileSync(files[0], 'utf8');
    const lines = content.trim().split('\n');
    expect(lines.length).toBeGreaterThanOrEqual(1);

    const header = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(header.kind).toBe('header');
    expect(header.metadata).toEqual({
      task: 'query',
      model: 'anthropic/claude-haiku-4-5',
    });

    const mutations = lines
      .slice(1)
      .map((line) => JSON.parse(line) as { kind?: string; type?: string });
    const messages = mutations.filter(
      (mutation) => mutation.kind === 'entry' && mutation.type === 'message',
    );
    // user prompt + assistant response (and any tool results)
    expect(messages.length).toBeGreaterThanOrEqual(2);
  });

  it('logs a warning and still succeeds when session creation fails', async () => {
    const vaultRoot = createVaultRoot();
    // sessionDir exists as a FILE, so the sessions directory cannot be created.
    const sessionDir = join(vaultRoot, '.mossbase', 'sessions');
    writeFileSync(sessionDir, 'blocking file');
    installFakeStream([{ text: 'Still ok.' }]);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const result = await runMossbaseAgent(
      baseOptions({ sessionDir, sessionTask: 'query' }),
    );

    expect(result.status).toBe('complete');
    expect(result.text).toBe('Still ok.');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('warns only and still completes when session.appendMessage rejects', async () => {
    const vaultRoot = createVaultRoot();
    const sessionDir = join(vaultRoot, '.mossbase', 'sessions');
    installFakeStream([{ text: 'Persist fails.' }]);

    // Mock a session repo whose `create` returns a session whose appendMessage
    // always rejects — simulating a transient disk failure.
    const appendMessage = vi.fn().mockRejectedValue(new Error('disk full'));
    const { JsonlSessionRepo } = await import('@earendil-works/pi-agent-core');
    const createSpy = vi
      .spyOn(JsonlSessionRepo.prototype, 'create')
      .mockResolvedValue({ appendMessage } as never);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const result = await runMossbaseAgent(
      baseOptions({ sessionDir, sessionTask: 'query' }),
    );

    expect(result.status).toBe('complete');
    expect(result.text).toBe('Persist fails.');
    expect(appendMessage).toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    createSpy.mockRestore();
    warn.mockRestore();
  });
});

function findJsonlFiles(root: string): string[] {
  const results: string[] = [];
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(full);
      } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        results.push(full);
      }
    }
  };
  if (statSync(root, { throwIfNoEntry: false })) {
    visit(root);
  }
  return results;
}
