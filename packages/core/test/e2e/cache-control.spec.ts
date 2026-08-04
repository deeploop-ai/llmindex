import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LanguageModel } from 'ai';
import { runLint } from '../../src/engine/lint-runner.js';
import { resolveModel } from '../../src/engine/model-registry.js';

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  return {
    ...actual,
    generateText: vi.fn(),
  };
});

vi.mock('../../src/engine/model-registry.js', () => ({
  resolveModel: vi.fn(() => ({ modelId: 'mock-model' })),
  parseModelOverride: vi.fn(),
}));

import { generateText } from 'ai';

const mockedGenerateText = vi.mocked(generateText);
const tempDirs: string[] = [];

afterEach(() => {
  vi.clearAllMocks();
  for (const dir of tempDirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows may hold git index locks briefly.
    }
  }
});

function createVault(): string {
  const root = mkdtempSync(join(tmpdir(), 'mossbase-cache-ctl-'));
  tempDirs.push(root);
  mkdirSync(join(root, '.mossbase'), { recursive: true });
  mkdirSync(join(root, 'topics'), { recursive: true });
  writeFileSync(
    join(root, '.mossbase', 'config.yaml'),
    [
      'name: cache-ctl-vault',
      'okf_version: "0.1"',
      'schema_pack: research',
      'agent:',
      '  default_model:',
      '    provider: anthropic',
      '    model: claude-sonnet-4-6',
      '  flash_model:',
      '    provider: anthropic',
      '    model: claude-haiku-4-5',
      '  max_steps: 5',
      '  temperature: 0.2',
      'git:',
      '  enabled: false',
    ].join('\n'),
  );
  writeFileSync(join(root, '.mossbase', 'instructions.md'), 'Cache test vault.');
  writeFileSync(join(root, 'index.md'), '# Index\n');
  return root;
}

describe('E2E prompt caching @e2e', () => {
  it(
    'lint attaches Anthropic cacheControl to the system prompt',
    async () => {
      const vaultRoot = createVault();

      vi.mocked(resolveModel).mockReturnValueOnce({
        modelId: 'mock-model',
        provider: 'anthropic',
      } as unknown as LanguageModel);

      mockedGenerateText.mockResolvedValueOnce({
        text: 'Health: 95/100 (deterministic baseline was 95/100).',
        finishReason: 'stop',
        steps: [],
      } as Awaited<ReturnType<typeof generateText>>);

      const result = await runLint({ vaultRoot });
      expect(result.status).toBe('complete');

      expect(mockedGenerateText).toHaveBeenCalledTimes(1);
      expect(mockedGenerateText).toHaveBeenCalledWith(
        expect.objectContaining({
          system: expect.arrayContaining([
            expect.objectContaining({
              role: 'system',
              providerOptions: {
                anthropic: {
                  cacheControl: { type: 'ephemeral' },
                },
              },
            }),
          ]),
        }),
      );
    },
    15_000,
  );
});
