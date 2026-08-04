import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SimpleGitAdapter } from '../../src/adapters/simple-git.js';
import { runRebuild } from '../../src/rebuild/runner.js';
import { loadSourceManifest, saveSourceManifest } from '../../src/provenance/manifest.js';
import { executeToolCalls } from './mock-model.js';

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
      // Windows may hold git index locks briefly after merge.
    }
  }
});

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
  return root;
}

function createSourceFile(vaultRoot: string, name: string): string {
  const filePath = join(vaultRoot, `${name}.md`);
  writeFileSync(filePath, [`# ${name}`, '', `Content for ${name}.`].join('\n'));
  return filePath.replace(/\\/g, '/');
}

function buildMockImplementation(sources: { uri: string; name: string }[], failingUri: string) {
  return async (opts: {
    system?: unknown;
    prompt?: unknown;
    tools?: import('ai').ToolSet;
    onStepFinish?: (step: unknown) => void;
  }) => {
    const system = typeof opts.system === 'string' ? opts.system : '';
    const prompt = typeof opts.prompt === 'string' ? opts.prompt : '';

    // Tuning pass: return a minimal result so the ingest run proceeds.
    if (system.includes('Tuning Agent')) {
      return {
        text: 'No tuning overlay.',
        finishReason: 'stop',
        steps: [],
      } as Awaited<ReturnType<typeof generateText>>;
    }

    if (failingUri && prompt.includes(failingUri)) {
      throw new Error(`Mock failure for ${failingUri}`);
    }

    const matched = sources.find((s) => prompt.includes(s.uri));
    if (!matched) {
      throw new Error(`Unexpected source in prompt: ${prompt}`);
    }

    const toolCalls = [
      {
        toolName: 'read_page',
        input: {
          path: `topics/${matched.name}.md`,
        },
      },
      {
        toolName: 'write_page',
        input: {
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
    ];

    await executeToolCalls(opts.tools ?? {}, toolCalls);

    const summary = {
      text: `Ingested ${matched.name}`,
      toolCalls: toolCalls.map((call) => ({
        toolName: call.toolName,
        input: call.input,
      })),
    };
    opts.onStepFinish?.(summary);

    return {
      text: `Ingested ${matched.name}`,
      finishReason: 'stop',
      steps: [summary],
    } as Awaited<ReturnType<typeof generateText>>;
  };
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
      mockedGenerateText.mockImplementation(
        buildMockImplementation(sources, sourceB),
      );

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
      mockedGenerateText.mockClear();
      mockedGenerateText.mockImplementation(
        buildMockImplementation(sources, ''), // no failing URI on resume
      );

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
      // observed after mockClear must mention source B.
      const ingestCallsAfterResume = mockedGenerateText.mock.calls.filter(
        (call) => {
          const system = typeof call[0]?.system === 'string' ? call[0].system : '';
          return system.includes('Ingest Agent');
        },
      );
      expect(ingestCallsAfterResume).toHaveLength(1);
      const resumedPrompt =
        typeof ingestCallsAfterResume[0]?.[0]?.prompt === 'string'
          ? ingestCallsAfterResume[0][0].prompt
          : '';
      expect(resumedPrompt).toContain(sourceB);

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
