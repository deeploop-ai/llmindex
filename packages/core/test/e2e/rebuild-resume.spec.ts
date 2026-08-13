import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SimpleGitAdapter } from '../../src/adapters/simple-git.js';
import { runRebuild } from '../../src/rebuild/runner.js';
import { loadSourceManifest, saveSourceManifest } from '../../src/provenance/manifest.js';
import {
  createResolvingStreamFn,
  type FakeStreamCall,
} from './fake-stream.js';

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

const tempDirs: string[] = [];

afterEach(() => {
  vi.clearAllMocks();
  for (const dir of tempDirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows may hold git index locks briefly after merge.
    }
  }
});

function userPromptText(call: FakeStreamCall): string {
  const message = call.context.messages.find((m) => m.role === 'user');
  if (!message) {
    return '';
  }
  if (typeof message.content === 'string') {
    return message.content;
  }
  return message.content
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join('');
}

async function initVaultGit(vaultRoot: string): Promise<void> {
  const git = new SimpleGitAdapter(vaultRoot);
  await git.init();
  await git.commit('Initial vault scaffold');
}

function createVault(): string {
  const root = mkdtempSync(join(tmpdir(), 'mossbase-rebuild-resume-'));
  tempDirs.push(root);
  mkdirSync(join(root, '.mossbase'), { recursive: true });
  mkdirSync(join(root, 'topics'), { recursive: true });
  writeFileSync(
    join(root, '.mossbase', 'config.yaml'),
    [
      'name: e2e-rebuild-vault',
      'okf_version: "0.1"',
      'schema_pack: research',
      'agent:',
      '  default_model:',
      '    provider: anthropic',
      '    model: claude-sonnet-4-6',
      '  lightweight_model:',
      '    provider: anthropic',
      '    model: claude-haiku-4-5',
      '  max_steps: 10',
      '  max_concurrency: 2',
      '  temperature: 0.2',
      'git:',
      '  enabled: true',
      '  auto_commit: true',
      '  draft_branch: true',
      'provenance:',
      '  enabled: true',
      '  track_source_hash: true',
      'policies:',
      '  provenance:',
      '    track_affects: true',
      '    stale_check_on_lint: warn',
    ].join('\n'),
  );
  writeFileSync(join(root, '.mossbase', 'instructions.md'), 'E2E vault.');
  writeFileSync(join(root, 'index.md'), '# Index\n');
  writeFileSync(join(root, '.gitignore'), '.mossbase/sessions/\n');
  return root;
}

function createSourceFile(vaultRoot: string, name: string): string {
  const filePath = join(vaultRoot, `${name}.md`);
  writeFileSync(filePath, [`# ${name}`, '', `Content for ${name}.`].join('\n'));
  return filePath.replace(/\\/g, '/');
}

function buildMockImplementation(
  sources: { uri: string; name: string }[],
  failingUri: string,
): FakeStreamCall[] {
  const calls: FakeStreamCall[] = [];
  const perSourceCalls = new Map<string, number>();

  const { streamFn } = createResolvingStreamFn((context, options) => {
    calls.push({ model: FAKE_MODEL, context, options });
    const system = context.systemPrompt ?? '';
    const prompt = userPromptText(calls[calls.length - 1]);

    // Tuning pass: return a minimal result so the ingest run proceeds.
    if (system.includes('Tuning Agent')) {
      return { text: 'No tuning overlay.' };
    }

    if (failingUri && prompt.includes(failingUri)) {
      return { error: `Mock failure for ${failingUri}` };
    }

    const matched = sources.find((s) => prompt.includes(s.uri));
    if (!matched) {
      throw new Error(`Unexpected source in prompt: ${prompt}`);
    }

    const count = perSourceCalls.get(matched.uri) ?? 0;
    perSourceCalls.set(matched.uri, count + 1);

    if (count === 0) {
      return {
        toolCalls: [
          { name: 'read_page', arguments: { path: `topics/${matched.name}.md` } },
          {
            name: 'write_page',
            arguments: {
              path: `topics/${matched.name}.md`,
              frontmatter: {
                type: 'Concept',
                title: matched.name,
                description: `${matched.name} concept`,
              },
              body: [
                `# ${matched.name}`,
                '',
                `Content for ${matched.name}.`,
                '',
                '# Citations',
                '',
                `- [${matched.name}](${matched.uri})`,
              ].join('\n'),
            },
          },
        ],
      };
    }

    return { text: `Ingested ${matched.name}` };
  });

  mockedResolvePiModel.mockReturnValue({
    model: FAKE_MODEL,
    streamFn,
    getApiKey: () => 'test-key',
  });
  return calls;
}

describe('E2E rebuild failure isolation and resume @e2e', () => {
  it(
    'continues after one source fails and resumes by retrying only the failed source',
    async () => {
      const vaultRoot = createVault();
      await initVaultGit(vaultRoot);

      const sourceA = createSourceFile(vaultRoot, 'source-a');
      const sourceB = createSourceFile(vaultRoot, 'source-b');
      const sourceC = createSourceFile(vaultRoot, 'source-c');
      const sources = [
        { uri: sourceA, name: 'source-a' },
        { uri: sourceB, name: 'source-b' },
        { uri: sourceC, name: 'source-c' },
      ];

      saveSourceManifest(
        vaultRoot,
        {
          sources: sources.map((source, index) => ({
            id: `rebuild-resume-${index}`,
            uri: source.uri,
            content_hash: `sha256:${index}`,
          })),
        },
      );

      // First rebuild: source B fails, A and C succeed.
      buildMockImplementation(sources, sourceB);

      const firstReport = await runRebuild({
        vaultRoot,
        reset: false,
        skipValidate: true,
      });

      expect(firstReport.sources).toHaveLength(3);
      expect(firstReport.results.filter((r) => r.status === 'complete')).toHaveLength(2);
      expect(firstReport.failed).toHaveLength(1);
      expect(firstReport.failed[0]).toMatchObject({
        source: sourceB,
        error: expect.stringContaining('Mock failure'),
      });

      expect(existsSync(join(vaultRoot, 'topics', 'source-a.md'))).toBe(true);
      expect(existsSync(join(vaultRoot, 'topics', 'source-b.md'))).toBe(false);
      expect(existsSync(join(vaultRoot, 'topics', 'source-c.md'))).toBe(true);

      const manifestAfterFirst = loadSourceManifest(vaultRoot);
      expect(
        manifestAfterFirst.sources.some(
          (entry) => entry.uri === sourceA && entry.ingested_at,
        ),
      ).toBe(true);
      expect(
        manifestAfterFirst.sources.some(
          (entry) => entry.uri === sourceC && entry.ingested_at,
        ),
      ).toBe(true);
      expect(
        manifestAfterFirst.sources.some(
          (entry) => entry.uri === sourceB && entry.ingested_at,
        ),
      ).toBe(false);

      // Resume: only source B should be retried.
      vi.clearAllMocks();
      const resumeCalls = buildMockImplementation(sources, '');

      const resumeReport = await runRebuild({
        vaultRoot,
        reset: false,
        resume: true,
        skipValidate: true,
      });

      expect(resumeReport.resumed).toBe(true);
      expect(resumeReport.skipped).toBe(2);
      expect(resumeReport.failed).toHaveLength(0);
      expect(existsSync(join(vaultRoot, 'topics', 'source-b.md'))).toBe(true);

      // Verify only source B was processed during resume: every ingest prompt
      // observed after the reset must mention source B. pi splits the
      // tool-call turn and the final text turn into two separate LLM calls.
      const ingestCallsAfterResume = resumeCalls.filter(
        (call) => (call.context.systemPrompt ?? '').includes('Ingest Agent'),
      );
      expect(ingestCallsAfterResume).toHaveLength(2);
      for (const call of ingestCallsAfterResume) {
        expect(userPromptText(call)).toContain(sourceB);
        expect(userPromptText(call)).not.toContain(sourceA);
        expect(userPromptText(call)).not.toContain(sourceC);
      }

      const manifestAfterResume = loadSourceManifest(vaultRoot);
      expect(
        manifestAfterResume.sources.some(
          (entry) => entry.uri === sourceB && entry.ingested_at,
        ),
      ).toBe(true);
    },
    30_000,
  );
});
