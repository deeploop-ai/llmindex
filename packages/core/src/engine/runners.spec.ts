import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runQuery } from './query-runner.js';
import { runIngest } from './ingest-runner.js';
import { runValidate } from './validate-runner.js';
import { runLintDeterministic } from './lint-runner.js';
import { FsKnowledgeStore } from '../adapters/fs-store.js';
import { MossbaseError } from '../errors.js';
import {
  createFakeStreamFn,
  type FakeResponseStep,
  type FakeStreamCall,
} from '../../test/e2e/fake-stream.js';

vi.mock('./models.js', () => ({
  resolvePiModel: vi.fn(),
  parseModelOverride: vi.fn(),
  createRetryStreamFn: vi.fn(),
  createTemperatureStreamFn: (streamFn: unknown) => streamFn,
  streamFn: vi.fn(),
}));

import { resolvePiModel } from './models.js';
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
    rmSync(dir, { recursive: true, force: true });
  }
});

function mockStream(steps: FakeResponseStep[]): FakeStreamCall[] {
  const { streamFn, calls } = createFakeStreamFn(steps);
  mockedResolvePiModel.mockReturnValue({
    model: FAKE_MODEL,
    streamFn,
    getApiKey: () => 'test-key',
  });
  return calls;
}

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

function hasTool(call: FakeStreamCall, name: string): boolean {
  return Boolean(call.context.tools?.some((tool) => tool.name === name));
}

function createVault(): string {
  const root = mkdtempSync(join(tmpdir(), 'mossbase-runner-'));
  tempDirs.push(root);
  mkdirSync(join(root, '.mossbase'), { recursive: true });
  mkdirSync(join(root, 'topics'), { recursive: true });
  writeFileSync(
    join(root, '.mossbase', 'config.yaml'),
    [
      'name: runner-vault',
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
      '  temperature: 0.2',
      'git:',
      '  enabled: true',
      '  auto_commit: true',
      '  draft_branch: true',
      'search:',
      '  strategy: auto',
      '  hybrid_threshold_pages: 200',
      'provenance:',
      '  enabled: false',
      '  track_source_hash: false',
    ].join('\n'),
  );
  writeFileSync(join(root, '.mossbase', 'instructions.md'), 'Test instructions.');
  writeFileSync(join(root, 'index.md'), '# Index\n');
  return root;
}

describe('runQuery', () => {
  it('throws when vault is missing', async () => {
    await expect(
      runQuery({ vaultRoot: '/nonexistent/vault', question: 'hello?' }),
    ).rejects.toThrow(MossbaseError);
  });

  it('calls streamFn with query system prompt and lightweight tools', async () => {
    const calls = mockStream([{ text: 'Answer with citation.' }]);

    const vaultRoot = createVault();
    const result = await runQuery({
      vaultRoot,
      question: 'What is in the vault?',
    });

    expect(result.status).toBe('complete');
    expect(result.text).toBe('Answer with citation.');
    expect(calls).toHaveLength(1);

    const call = calls[0];
    expect(userPromptText(call)).toContain('<user_document>');
    expect(userPromptText(call)).toContain('What is in the vault?');
    expect(call.context.systemPrompt).toContain('Query Agent');
    expect(call.context.systemPrompt).toContain('runner-vault');
    expect(hasTool(call, 'read_page')).toBe(true);
    expect(hasTool(call, 'write_page')).toBe(false);
  });

  it('includes write tools when save is enabled', async () => {
    const calls = mockStream([{ text: 'Saved.' }]);

    const vaultRoot = createVault();
    await runQuery({
      vaultRoot,
      question: 'Summarize topics',
      save: true,
    });

    expect(hasTool(calls[0], 'write_page')).toBe(true);
    expect(calls[0].context.systemPrompt).toContain('Save mode');
  });
});

describe('runIngest', () => {
  it('creates draft branch and passes ingest tools', async () => {
    const calls = mockStream([{ text: 'Ingest complete.' }]);

    const vaultRoot = createVault();
    const sourcePath = join(vaultRoot, 'article.md');
    writeFileSync(
      sourcePath,
      '# Article\n\nContent about prompt injection defenses.',
    );
    const result = await runIngest({
      vaultRoot,
      source: sourcePath,
      kind: 'file',
      extract: false,
      skipValidate: true,
      skipTuning: true,
    });

    expect(result.status).toBe('complete');
    expect(result.draftBranch).toMatch(/^mossbase\/draft\/ingest-/);

    const ingestCall = calls.at(-1)!;
    expect(ingestCall.context.systemPrompt).toContain('Ingest Agent');
    expect(hasTool(ingestCall, 'read_source')).toBe(true);
    expect(hasTool(ingestCall, 'write_page')).toBe(true);
    expect(hasTool(ingestCall, 'git_commit')).toBe(true);
    expect(userPromptText(ingestCall)).toContain(sourcePath);
    expect(userPromptText(ingestCall)).toContain('<user_document>');
    expect(userPromptText(ingestCall)).toContain('prompt injection defenses');
  });

  it('aborts ingest when pre-validation rejects content', async () => {
    const calls = mockStream([]);

    const vaultRoot = createVault();
    const badPath = join(vaultRoot, 'bad-source.md');
    writeFileSync(
      badPath,
      '<!DOCTYPE html><html><head><script></script></head><body>Page</body></html>',
    );

    const result = await runIngest({
      vaultRoot,
      source: badPath,
      kind: 'file',
      extract: false,
    });

    expect(result.status).toBe('rejected');
    expect(result.validation?.method).toBe('heuristic');
    expect(calls).toHaveLength(0);
  });
});

describe('runValidate', () => {
  it('rejects raw HTML via heuristics without calling the model', async () => {
    const calls = mockStream([]);

    const vaultRoot = createVault();
    const badPath = join(vaultRoot, 'bad-source.md');
    writeFileSync(
      badPath,
      '<!DOCTYPE html><html><head><script></script></head><body>Page</body></html>',
    );

    const result = await runValidate({
      vaultRoot,
      source: badPath,
      kind: 'file',
    });

    expect(result.approved).toBe(false);
    expect(result.method).toBe('heuristic');
    expect(calls).toHaveLength(0);
  });

  it('rejects broken PDF extraction via heuristics without calling the model', async () => {
    const calls = mockStream([]);

    const vaultRoot = createVault();
    const badPath = join(vaultRoot, 'broken-pdf.md');
    const lines: string[] = [];
    for (let i = 0; i < 120; i += 1) {
      lines.push('w', 'i', '∈', 'w', '1:N');
      lines.push(`1.${i % 9}.${i % 3}  n-grams. . . . . . . . . . . . . . . . . . ${i}`);
    }
    writeFileSync(badPath, lines.join('\n'));

    const result = await runValidate({
      vaultRoot,
      source: badPath,
      kind: 'file',
      extracted: true,
    });

    expect(result.approved).toBe(false);
    expect(result.method).toBe('heuristic');
    expect(result.issues.some((i) => i.includes('broken PDF'))).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('uses the validation agent when heuristics pass', async () => {
    const calls = mockStream([
      {
        toolCalls: [
          {
            name: 'report_validation',
            arguments: {
              approved: true,
              summary: 'Content looks suitable.',
              issues: [],
            },
          },
        ],
      },
      { text: 'Approved.' },
    ]);

    const vaultRoot = createVault();
    const sourcePath = join(vaultRoot, 'good-source.md');
    writeFileSync(
      sourcePath,
      [
        '# Event Router',
        '',
        'Go 实现的 DAG 事件路由器，支持 Source → Transform → Sink 拓扑处理流式数据。',
        '文档包含配置说明、部署方式与可观测性指标。',
      ].join('\n'),
    );

    const result = await runValidate({
      vaultRoot,
      source: sourcePath,
      kind: 'file',
    });

    expect(result.approved).toBe(true);
    expect(result.method).toBe('agent');
    expect(calls).toHaveLength(2);
    const call = calls[0];
    expect(call.context.systemPrompt).toContain('Validate Agent');
    expect(hasTool(call, 'report_validation')).toBe(true);
    expect(userPromptText(call)).toContain('<user_document>');
    expect(userPromptText(call)).toContain('Event Router');
  });
});

describe('E2E: ingest → query → lint pipeline', () => {
  it('full pipeline with fake model: ingest creates draft, query answers, lint scores', async () => {
    const ingestCalls = mockStream([{ text: 'Ingest complete.' }]);

    const vaultRoot = createVault();
    const sourcePath = join(vaultRoot, 'data-architecture.md');
    writeFileSync(
      sourcePath,
      [
        '# Data Architecture',
        '',
        'A data pipeline moves data from source to destination through stages.',
      ].join('\n'),
    );

    // Step 1: Ingest a local source file
    const ingestResult = await runIngest({
      vaultRoot,
      source: sourcePath,
      kind: 'file',
      extract: false,
      skipValidate: true,
      skipTuning: true,
    });

    expect(ingestResult.status).toBe('complete');
    expect(ingestResult.draftBranch).toMatch(/^mossbase\/draft\/ingest-/);

    // Verify ingest agent received the full write-enabled tool set.
    const ingestCall = ingestCalls.at(-1)!;
    expect(ingestCall.context.systemPrompt).toContain('Ingest Agent');
    expect(hasTool(ingestCall, 'read_source')).toBe(true);
    expect(hasTool(ingestCall, 'write_page')).toBe(true);
    expect(hasTool(ingestCall, 'git_commit')).toBe(true);
    expect(userPromptText(ingestCall)).toContain('<user_document>');
    expect(userPromptText(ingestCall)).toContain('Data Architecture');

    // Step 2: Simulate agent writing a page to the vault (what the agent would do)
    const store = new FsKnowledgeStore(vaultRoot);
    await store.writePage('topics/data-pipeline.md', {
      frontmatter: {
        type: 'Concept',
        title: 'Data Pipeline',
        description: 'An end-to-end data pipeline from ingestion to serving.',
        tags: ['data-engineering', 'etl'],
        timestamp: '2026-06-28',
      },
      body: [
        '# Data Pipeline',
        '',
        'A data pipeline moves data from source to destination through stages.',
        '',
        '## Stages',
        '',
        '- **Ingestion**: collecting raw data',
        '- **Transformation**: cleaning and shaping data',
        '- **Serving**: making data available for consumption',
        '',
        '# Citations',
        '',
        '- [Data Architecture](https://example.com/data-architecture)',
      ].join('\n'),
    });

    await store.appendLog('**Ingest**: [Data Architecture](https://example.com/data-architecture) — Created [data-pipeline](topics/data-pipeline.md).');

    // Verify page was written with correct frontmatter
    const written = await store.readPage('topics/data-pipeline.md');
    expect(written.frontmatter.type).toBe('Concept');
    expect(written.frontmatter.title).toBe('Data Pipeline');

    // Step 3: Query the vault
    const queryCalls = mockStream([
      {
        text: 'The vault contains a page about Data Pipelines which describes the three stages: ingestion, transformation, and serving.',
      },
    ]);

    const queryResult = await runQuery({
      vaultRoot,
      question: 'What is a data pipeline?',
    });

    expect(queryResult.status).toBe('complete');
    expect(queryResult.text).toContain('Data Pipeline');

    // Query uses read-only tools by default
    expect(hasTool(queryCalls[0], 'read_page')).toBe(true);
    expect(hasTool(queryCalls[0], 'search_kb')).toBe(true);
    expect(hasTool(queryCalls[0], 'write_page')).toBe(false);

    // Step 4: Run deterministic lint
    const lintResult = await runLintDeterministic(vaultRoot);
    expect(lintResult.issues.length).toBeGreaterThanOrEqual(0);
    expect(typeof lintResult.health_score).toBe('number');
    expect(lintResult.page_count).toBeGreaterThanOrEqual(1);

    // Orphan page should be detected if no other pages link to it
    const orphanIssue = lintResult.issues.find(
      (i) => i.code === 'ORPHAN_PAGE' && i.path === 'topics/data-pipeline.md',
    );
    expect(orphanIssue).toBeDefined();
    expect(orphanIssue?.severity).toBe('warning');
  });

  it('handles ingest validation rejection and returns rejected status', async () => {
    const calls = mockStream([]);

    const vaultRoot = createVault();
    const badPath = join(vaultRoot, 'raw-html.md');
    writeFileSync(
      badPath,
      '<!DOCTYPE html><html><head><script></script></head><body>Page</body></html>',
    );

    // Validation should detect raw HTML and reject without calling the model
    const result = await runIngest({
      vaultRoot,
      source: badPath,
      kind: 'file',
      extract: false,
    });

    expect(result.status).toBe('rejected');
    expect(result.validation?.method).toBe('heuristic');
    expect(result.text).toContain('aborted');
    // Model should NOT be called for heuristic rejection
    expect(calls).toHaveLength(0);
  });

  it('query with save mode enables write tools', async () => {
    const calls = mockStream([
      { text: 'Key concepts found: data pipeline, ETL, streaming.' },
    ]);

    const vaultRoot = createVault();
    // Pre-populate a page
    const store = new FsKnowledgeStore(vaultRoot);
    await store.writePage('topics/etl.md', {
      frontmatter: {
        type: 'Concept',
        title: 'ETL',
        description: 'Extract, Transform, Load pattern.',
      },
      body: '# ETL\n\nETL is a data integration pattern.\n\n# Citations\n\n- [ETL Definition](https://example.com)',
    });

    const result = await runQuery({
      vaultRoot,
      question: 'What is ETL?',
      save: true,
    });

    expect(result.status).toBe('complete');

    // With save mode, write tools should be available
    expect(hasTool(calls[0], 'write_page')).toBe(true);
    expect(hasTool(calls[0], 'append_log')).toBe(true);
    expect(calls[0].context.systemPrompt).toContain('Save mode');
  });
});
