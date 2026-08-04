import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runRebuild } from './runner.js';
import * as ingestRunner from '../engine/ingest-runner.js';
import * as indexBuilder from '../okf/index-builder.js';
import { saveSourceManifest } from '../provenance/manifest.js';

const tempDirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function createVault(): string {
  const root = mkdtempSync(join(tmpdir(), 'mossbase-rebuild-runner-'));
  tempDirs.push(root);
  mkdirSync(join(root, '.mossbase'), { recursive: true });
  writeFileSync(
    join(root, '.mossbase', 'config.yaml'),
    [
      'name: rebuild-runner-vault',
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
      '  enabled: false',
      '  auto_commit: false',
      '  draft_branch: false',
      'provenance:',
      '  enabled: true',
      '  track_source_hash: true',
      'policies:',
      '  provenance:',
      '    track_affects: true',
      '    stale_check_on_lint: warn',
    ].join('\n'),
  );
  writeFileSync(join(root, '.mossbase', 'instructions.md'), 'Test instructions.');
  return root;
}

function setupThreeSources(vaultRoot: string): string[] {
  const uris = [
    'https://example.com/source-a',
    'https://example.com/source-b',
    'https://example.com/source-c',
  ];
  saveSourceManifest(vaultRoot, {
    sources: uris.map((uri, index) => ({
      id: `source-${index}`,
      uri,
      content_hash: `sha256:${index}`,
    })),
  });
  return uris;
}

describe('runRebuild', () => {
  beforeEach(() => {
    vi.spyOn(indexBuilder, 'regenerateIndexes').mockReturnValue([]);
  });

  it('isolates a single source failure and continues ingesting the rest', async () => {
    const vaultRoot = createVault();
    const uris = setupThreeSources(vaultRoot);

    const runIngestSpy = vi
      .spyOn(ingestRunner, 'runIngest')
      .mockImplementation(async ({ source }) => {
        if (source === uris[1]) {
          throw new Error('mock ingest failure');
        }
        return {
          status: 'complete',
          text: `Ingested ${source}`,
          steps: [],
          finishReason: 'stop',
          totalSteps: 1,
        } as never;
      });

    const report = await runRebuild({
      vaultRoot,
      reset: false,
      skipValidate: true,
    });

    expect(report.sources).toHaveLength(3);
    expect(report.results).toHaveLength(3);
    expect(report.results.filter((r) => r.status === 'complete')).toHaveLength(2);
    expect(report.results.filter((r) => r.status === 'error')).toHaveLength(1);

    const failed = report.failed;
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      source: uris[1],
      error: 'mock ingest failure',
    });

    expect(runIngestSpy).toHaveBeenCalledTimes(3);
    const calledSources = runIngestSpy.mock.calls.map((call) => call[0].source);
    expect(calledSources).toEqual(uris);
  });

  it('resumes by skipping sources already marked ingested in the manifest', async () => {
    const vaultRoot = createVault();
    const uris = setupThreeSources(vaultRoot);

    saveSourceManifest(vaultRoot, {
      sources: [
        { id: 'source-0', uri: uris[0], content_hash: 'sha256:0', ingested_at: '2026-08-01T00:00:00.000Z' },
        { id: 'source-1', uri: uris[1], content_hash: 'sha256:1' },
        { id: 'source-2', uri: uris[2], content_hash: 'sha256:2', ingested_at: '2026-08-01T00:00:00.000Z' },
      ],
    });

    const runIngestSpy = vi
      .spyOn(ingestRunner, 'runIngest')
      .mockImplementation(async ({ source }) => ({
        status: 'complete',
        text: `Ingested ${source}`,
        steps: [],
        finishReason: 'stop',
        totalSteps: 1,
      } as never));

    const report = await runRebuild({
      vaultRoot,
      reset: false,
      resume: true,
      skipValidate: true,
    });

    expect(report.resumed).toBe(true);
    expect(report.skipped).toBe(2);
    expect(runIngestSpy).toHaveBeenCalledTimes(1);
    expect(runIngestSpy.mock.calls[0]?.[0].source).toBe(uris[1]);

    expect(report.results).toHaveLength(3);
    expect(report.results.filter((r) => r.status === 'complete')).toHaveLength(3);
    expect(report.failed).toHaveLength(0);
  });

  it('retries previously failed sources on resume', async () => {
    const vaultRoot = createVault();
    const uris = setupThreeSources(vaultRoot);

    saveSourceManifest(vaultRoot, {
      sources: [
        { id: 'source-0', uri: uris[0], content_hash: 'sha256:0', ingested_at: '2026-08-01T00:00:00.000Z' },
        { id: 'source-1', uri: uris[1], content_hash: 'sha256:1' },
        { id: 'source-2', uri: uris[2], content_hash: 'sha256:2', ingested_at: '2026-08-01T00:00:00.000Z' },
      ],
    });

    const runIngestSpy = vi
      .spyOn(ingestRunner, 'runIngest')
      .mockImplementation(async ({ source }) => {
        if (source === uris[1]) {
          throw new Error('still failing');
        }
        return {
          status: 'complete',
          text: `Ingested ${source}`,
          steps: [],
          finishReason: 'stop',
          totalSteps: 1,
        } as never;
      });

    const report = await runRebuild({
      vaultRoot,
      reset: false,
      resume: true,
      skipValidate: true,
    });

    expect(report.resumed).toBe(true);
    expect(report.skipped).toBe(2);
    expect(runIngestSpy).toHaveBeenCalledTimes(1);
    expect(runIngestSpy.mock.calls[0]?.[0].source).toBe(uris[1]);

    expect(report.failed).toHaveLength(1);
    expect(report.failed[0]).toMatchObject({
      source: uris[1],
      error: 'still failing',
    });
  });
});
