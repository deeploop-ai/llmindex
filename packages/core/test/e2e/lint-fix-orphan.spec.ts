import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runLint } from '../../src/engine/lint-runner.js';
import { runLintDeterministic } from '../../src/engine/lint-runner.js';
import { createFakeStreamFn, type FakeStreamCall } from './fake-stream.js';

vi.mock('../../src/engine/models.js', () => ({
  resolvePiModel: vi.fn(),
  parseModelOverride: vi.fn(),
  createRetryStreamFn: vi.fn(),
  createTemperatureStreamFn: (streamFn: unknown) => streamFn,
  streamFn: vi.fn(),
}));

import { resolvePiModel } from '../../src/engine/models.js';
import type { Model } from '@earendil-works/pi-ai';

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

const fixtureRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  '../fixtures/vault-orphan-fix',
);
const tempDirs: string[] = [];

afterEach(() => {
  vi.clearAllMocks();
  for (const dir of tempDirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore Windows file locks
    }
  }
});

function mockStream(steps: Parameters<typeof createFakeStreamFn>[0]): FakeStreamCall[] {
  const { streamFn, calls } = createFakeStreamFn(steps);
  mockedResolvePiModel.mockReturnValue({
    model: FAKE_MODEL,
    streamFn,
    getApiKey: () => 'test-key',
  });
  return calls;
}

function copyFixtureVault(): string {
  const root = mkdtempSync(join(tmpdir(), 'mossbase-orphan-fix-'));
  tempDirs.push(root);
  cpSync(fixtureRoot, root, { recursive: true });
  return root;
}

describe('E2E lint --fix orphan @e2e', () => {
  it('fake lint agent adds hub cross-link and clears ORPHAN_PAGE', async () => {
    const vaultRoot = copyFixtureVault();

    const before = await runLintDeterministic(vaultRoot);
    expect(
      before.issues.some(
        (issue) => issue.code === 'ORPHAN_PAGE' && issue.path === 'orphan.md',
      ),
    ).toBe(true);

    const hubBodyWithLink = [
      '# Hub Page',
      '',
      'This hub connects related concepts.',
      '',
      '## Related',
      '',
      '- [Linked concept](linked.md)',
      '- [Orphan concept](orphan.md)',
      '',
      '# Citations',
      '',
      '- [Fixture source](https://example.com/hub)',
    ].join('\n');

    const calls = mockStream([
      {
        toolCalls: [
          { name: 'list_pages', arguments: {} },
          { name: 'read_page', arguments: { path: 'hub.md' } },
          { name: 'read_page', arguments: { path: 'orphan.md' } },
          {
            name: 'write_page',
            arguments: {
              path: 'hub.md',
              frontmatter: {
                type: 'Concept',
                title: 'Hub Page',
                description:
                  'Central hub linking to related concepts in this fixture vault.',
                sources: [{ source_id: 'fixture-hub' }],
                verified_at: '2026-06-28T00:00:00.000Z',
              },
              body: hubBodyWithLink,
            },
          },
        ],
      },
      { text: 'Added orphan cross-link from hub.' },
    ]);

    const fixResult = await runLint({
      vaultRoot,
      fix: true,
    });

    expect(fixResult.status).toBe('complete');
    const lintCall = calls[0];
    expect(lintCall.context.systemPrompt).toContain('Orphan pages');

    const after = await runLintDeterministic(vaultRoot);
    expect(
      after.issues.some(
        (issue) => issue.code === 'ORPHAN_PAGE' && issue.path === 'orphan.md',
      ),
    ).toBe(false);
  });
});
