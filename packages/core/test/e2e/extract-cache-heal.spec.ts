import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/adapters/fetch.js', () => ({
  fetchUrl: vi.fn(),
}));

vi.mock('../../src/engine/models.js', () => ({
  resolvePiModel: vi.fn(),
  parseModelOverride: vi.fn(),
  createTemperatureStreamFn: (streamFn: unknown) => streamFn,
}));

import { fetchUrl } from '../../src/adapters/fetch.js';
import { runExtract } from '../../src/engine/extract-runner.js';
import { resolvePiModel } from '../../src/engine/models.js';
import { createFakeStreamFn } from './fake-stream.js';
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

const mockedFetchUrl = vi.mocked(fetchUrl);

const FFFD = String.fromCharCode(0xfffd);
const SOURCE = 'https://example.com/article';
const CLEAN_TEXT = [
  'A meaningful article about knowledge runtimes and extraction pipelines.',
  'It discusses vaults, pages, provenance, and cached extraction outputs.',
  'Long enough to pass the pre-ingest content heuristics without issues.',
].join('\n\n');

const tempDirs: string[] = [];

beforeEach(() => {
  // If the extract agent path is reached, it must fail so the built-in
  // fallback takes over.
  const { streamFn } = createFakeStreamFn([{ error: 'no model in test' }]);
  mockedResolvePiModel.mockReturnValue({
    model: FAKE_MODEL,
    streamFn,
    getApiKey: () => 'test-key',
  });
});

afterEach(() => {
  vi.clearAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function createVault(): string {
  const root = mkdtempSync(join(tmpdir(), 'mossbase-extract-heal-'));
  tempDirs.push(root);
  mkdirSync(join(root, '.mossbase'), { recursive: true });
  writeFileSync(
    join(root, '.mossbase', 'config.yaml'),
    [
      'name: extract-heal-vault',
      'git:',
      '  enabled: false',
      'extraction:',
      '  archive_original: never',
    ].join('\n'),
  );
  return root;
}

function mockCleanFetch(): void {
  mockedFetchUrl.mockResolvedValue({
    url: SOURCE,
    title: 'Article',
    mime: 'text/html',
    text: CLEAN_TEXT,
    links: [],
  });
}

describe('extract cache self-heal', () => {
  it('re-extracts when the cached output fails content checks', async () => {
    const vaultRoot = createVault();
    mockCleanFetch();

    const first = await runExtract({
      vaultRoot,
      source: SOURCE,
      kind: 'auto',
    });
    expect(first.status).toBe('complete');
    expect(mockedFetchUrl).toHaveBeenCalledTimes(1);
    const outputPath = first.outputPath as string;

    // Poison the cached output, simulating corruption written by an older
    // version (byte-level truncation splitting a multi-byte character).
    appendFileSync(outputPath, FFFD);

    const warnings: string[] = [];
    const second = await runExtract({
      vaultRoot,
      source: SOURCE,
      kind: 'auto',
      onWarning: (message) => warnings.push(message),
    });

    expect(second.status).toBe('complete');
    expect(second.cached).toBeFalsy();
    expect(mockedFetchUrl).toHaveBeenCalledTimes(2);
    expect(readFileSync(outputPath, 'utf8')).not.toContain(FFFD);
    expect(warnings.some((w) => w.includes('re-extracting'))).toBe(true);

    // The re-extracted output is cached again and served as a normal hit.
    const third = await runExtract({
      vaultRoot,
      source: SOURCE,
      kind: 'auto',
    });
    expect(third.cached).toBe(true);
    expect(mockedFetchUrl).toHaveBeenCalledTimes(2);
  });

  it('serves a healthy cached output without re-extracting', async () => {
    const vaultRoot = createVault();
    mockCleanFetch();

    await runExtract({ vaultRoot, source: SOURCE, kind: 'auto' });
    expect(mockedFetchUrl).toHaveBeenCalledTimes(1);

    const warnings: string[] = [];
    const second = await runExtract({
      vaultRoot,
      source: SOURCE,
      kind: 'auto',
      onWarning: (message) => warnings.push(message),
    });

    expect(second.cached).toBe(true);
    expect(mockedFetchUrl).toHaveBeenCalledTimes(1);
    expect(warnings.some((w) => w.includes('re-extracting'))).toBe(false);
  });
});
