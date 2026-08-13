import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { FsKnowledgeStore } from '../adapters/fs-store.js';
import { SimpleGitAdapter } from '../adapters/simple-git.js';
import { loadVaultConfig } from '../config/vault-config.js';
import { PolicyRunner } from '../policies/runner.js';
import { MossbaseError } from '../errors.js';
import {
  createAppendLogTool,
  createDeletePageTool,
  createGetPageStructureTool,
  createReadIndexTool,
  createReadLogTool,
  createReadPageTool,
  createWriteIndexTool,
  createWritePageTool,
} from './page-tools.js';
import type { ToolContext } from './context.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function createContext(ingestSourceId?: string): ToolContext {
  const vaultRoot = mkdtempSync(join(tmpdir(), 'mossbase-page-tools-'));
  tempDirs.push(vaultRoot);
  mkdirSync(join(vaultRoot, '.mossbase'), { recursive: true });
  mkdirSync(join(vaultRoot, 'topics'), { recursive: true });

  const configYaml = [
    'name: page-tools-vault',
    'okf_version: "0.1"',
    'schema_pack: research',
    'agent:',
    '  default_model:',
    '    provider: anthropic',
    '    model: claude-sonnet-4-6',
    '  lightweight_model:',
    '    provider: anthropic',
    '    model: claude-haiku-4-5',
    'git:',
    '  enabled: false',
  ].join('\n');
  writeFileSync(join(vaultRoot, '.mossbase', 'config.yaml'), configYaml);

  const config = loadVaultConfig(vaultRoot);
  return {
    store: new FsKnowledgeStore(vaultRoot),
    git: new SimpleGitAdapter(vaultRoot),
    config,
    policies: new PolicyRunner(config),
    draftMode: false,
    ingestSourceId,
  };
}

describe('createWritePageTool', () => {
  it('auto-fills verified_at and ingest source on new pages', async () => {
    const ctx = createContext('example-com-article');
    ctx.policies.augment.markRead('topics/article-summary.md');
    const writePage = createWritePageTool(ctx);

    await writePage.execute!('test', 
      {
        path: 'topics/article-summary.md',
        frontmatter: {
          type: 'Concept',
          title: 'Article Summary',
          description: 'Summary of the ingested article.',
        },
        body: [
          '# Article Summary',
          '',
          'This page captures the key ideas from the ingested article with enough detail to be useful.',
          '',
          '# Citations',
          '',
          '- [Article](https://example.com/article)',
        ].join('\n'),
      });

    const doc = await ctx.store.readPage('topics/article-summary.md');
    expect(typeof doc.frontmatter.verified_at).toBe('string');
    expect(doc.frontmatter.sources).toEqual([{ source_id: 'example-com-article' }]);
  });

  it('merges sources when updating an existing page', async () => {
    const ctx = createContext('example-com-update');
    const writePage = createWritePageTool(ctx);

    await ctx.store.writePage('topics/existing.md', {
      frontmatter: {
        type: 'Concept',
        title: 'Existing',
        description: 'Existing page.',
        sources: [{ source_id: 'example-com-original', section: 'intro' }],
        verified_at: '2026-06-01T00:00:00.000Z',
      },
      body: '# Existing\n\nOriginal content with enough length to pass validation checks easily.\n\n# Citations\n\n- [Original](https://example.com/original)',
    });
    ctx.policies.augment.markRead('topics/existing.md');

    await writePage.execute!('test', 
      {
        path: 'topics/existing.md',
        frontmatter: {
          type: 'Concept',
          title: 'Existing',
          description: 'Existing page updated.',
        },
        body: '# Existing\n\nUpdated content with enough length to pass validation checks easily.\n\n# Citations\n\n- [Original](https://example.com/original)',
      });

    const doc = await ctx.store.readPage('topics/existing.md');
    expect(doc.frontmatter.sources).toEqual([
      { source_id: 'example-com-original', section: 'intro' },
      { source_id: 'example-com-update' },
    ]);
    expect(doc.frontmatter.verified_at).toBe('2026-06-01T00:00:00.000Z');
  });
});

describe('page tool policies', () => {
  it('requires read before delete_page', async () => {
    const ctx = createContext();
    await ctx.store.writePage('topics/remove-me.md', {
      frontmatter: {
        type: 'Concept',
        title: 'Remove Me',
        description: 'Temporary page.',
      },
      body: '# Remove Me\n',
    });

    const deletePage = createDeletePageTool(ctx);
    await expect(
      deletePage.execute!('test', 
        { path: 'topics/remove-me.md' }),
    ).rejects.toThrow(MossbaseError);

    ctx.policies.augment.markRead('topics/remove-me.md');
    await deletePage.execute!('test', 
      { path: 'topics/remove-me.md' });
    await expect(ctx.store.readPage('topics/remove-me.md')).rejects.toThrow();
  });

  it('requires read before write_index and append_log', async () => {
    const ctx = createContext();
    const writeIndex = createWriteIndexTool(ctx);
    const appendLog = createAppendLogTool(ctx);
    const readIndex = createReadIndexTool(ctx);
    const readLog = createReadLogTool(ctx);

    await expect(
      writeIndex.execute!('test', 
        { dir: 'topics', content: '# Topics\n' }),
    ).rejects.toThrow(MossbaseError);

    await readIndex.execute!('test', 
      { dir: 'topics' });
    await writeIndex.execute!('test', 
      { dir: 'topics', content: '# Topics\n' });

    await expect(
      appendLog.execute!('test', 
        { line: '- ingest complete' }),
    ).rejects.toThrow(MossbaseError);

    await readLog.execute!('test', {});
    await appendLog.execute!('test', 
      { line: '- ingest complete' });
  });
});

describe('createGetPageStructureTool', () => {
  it('returns frontmatter, headings tree, and line ranges without body text', async () => {
    const ctx = createContext();
    await ctx.store.writePage('topics/structured.md', {
      frontmatter: {
        type: 'Topic',
        title: 'Structured',
        description: 'A structured page.',
      },
      body: [
        '# Introduction',
        '',
        'This is the intro body.',
        '',
        '# Details',
        '',
        'Some details here.',
        '',
        '## Subsection A',
        '',
        'Content for subsection A.',
        '',
        '## Subsection B',
        '',
        'Content for subsection B.',
        '',
        '# Conclusion',
        '',
        'Final words.',
      ].join('\n'),
    });

    const getStructure = createGetPageStructureTool(ctx);
    const result = (await getStructure.execute!('test', 
      { path: 'topics/structured.md' })) as {
      path: string;
      exists: boolean;
      frontmatter: Record<string, unknown>;
      headings: Array<{
        level: number;
        title: string;
        startLine: number;
        endLine: number;
        children: unknown[];
      }>;
    };

    expect(result.details.exists).toBe(true);
    expect(result.details.frontmatter.title).toBe('Structured');
    expect(result.details.body).toBeUndefined();
    expect(result.details.headings).toHaveLength(3);

    const [intro, details, conclusion] = result.details.headings;
    expect(intro).toEqual({
      level: 1,
      title: 'Introduction',
      startLine: 1,
      endLine: 4,
      children: [],
    });
    expect(details).toMatchObject({
      level: 1,
      title: 'Details',
      startLine: 5,
      endLine: 16,
    });
    expect(details.children).toHaveLength(2);
    expect(details.children[0]).toMatchObject({
      level: 2,
      title: 'Subsection A',
      startLine: 9,
      endLine: 12,
    });
    expect(details.children[1]).toMatchObject({
      level: 2,
      title: 'Subsection B',
      startLine: 13,
      endLine: 16,
    });
    expect(conclusion).toMatchObject({
      level: 1,
      title: 'Conclusion',
      startLine: 17,
      endLine: 19,
    });
  });

  it('returns empty headings for a page without headings', async () => {
    const ctx = createContext();
    await ctx.store.writePage('topics/plain.md', {
      frontmatter: { type: 'Note', title: 'Plain' },
      body: 'Just some text.\n\nMore text.\n',
    });

    const getStructure = createGetPageStructureTool(ctx);
    const result = (await getStructure.execute!('test', 
      { path: 'topics/plain.md' })) as {
      exists: boolean;
      headings: unknown[];
    };

    expect(result.details.exists).toBe(true);
    expect(result.details.headings).toEqual([]);
  });

  it('reports non-existent pages with exists: false', async () => {
    const ctx = createContext();
    const getStructure = createGetPageStructureTool(ctx);
    const result = (await getStructure.execute!('test', 
      { path: 'topics/missing.md' })) as { exists: boolean };

    expect(result.details.exists).toBe(false);
  });
});

describe('createReadPageTool line ranges', () => {
  async function writeNumberedPage(ctx: ToolContext) {
    const lines: string[] = [];
    for (let i = 1; i <= 50; i++) {
      lines.push(`Line ${i}`);
    }
    await ctx.store.writePage('topics/numbered.md', {
      frontmatter: { type: 'Note', title: 'Numbered' },
      body: lines.join('\n'),
    });
  }

  it('returns the full body when lines is omitted', async () => {
    const ctx = createContext();
    await writeNumberedPage(ctx);

    const readPage = createReadPageTool(ctx);
    const result = (await readPage.execute!('test', 
      { path: 'topics/numbered.md' })) as { exists: boolean; body: string; lines?: string };

    expect(result.details.exists).toBe(true);
    expect(result.details.body.trimEnd().split('\n')).toHaveLength(50);
    expect(result.details.lines).toBeUndefined();
    expect(result.details.body).toContain('Line 50');
  });

  it('returns only the requested line range', async () => {
    const ctx = createContext();
    await writeNumberedPage(ctx);

    const readPage = createReadPageTool(ctx);
    const result = (await readPage.execute!('test', 
      { path: 'topics/numbered.md', lines: '10-40' })) as { exists: boolean; body: string; lines: string };

    expect(result.details.exists).toBe(true);
    expect(result.details.lines).toBe('10-40');
    expect(result.details.body).toBe(
      Array.from({ length: 31 }, (_, i) => `Line ${i + 10}`).join('\n'),
    );
  });

  it('clamps out-of-bounds ranges', async () => {
    const ctx = createContext();
    await writeNumberedPage(ctx);

    const readPage = createReadPageTool(ctx);
    const result = (await readPage.execute!('test', 
      { path: 'topics/numbered.md', lines: '45-60' })) as { body: string; lines: string };

    expect(result.details.lines).toBe('45-50');
    expect(result.details.body).toBe(
      Array.from({ length: 6 }, (_, i) => `Line ${i + 45}`).join('\n'),
    );
  });

  it('normalizes reversed ranges by clamping', async () => {
    const ctx = createContext();
    await writeNumberedPage(ctx);

    const readPage = createReadPageTool(ctx);
    const result = (await readPage.execute!('test', 
      { path: 'topics/numbered.md', lines: '40-10' })) as { body: string; lines: string };

    expect(result.details.lines).toBe('10-40');
    expect(result.details.body).toBe(
      Array.from({ length: 31 }, (_, i) => `Line ${i + 10}`).join('\n'),
    );
  });

  it('throws for malformed line ranges', async () => {
    const ctx = createContext();
    await writeNumberedPage(ctx);

    const readPage = createReadPageTool(ctx);
    await expect(
      readPage.execute!('test', 
        { path: 'topics/numbered.md', lines: 'not-a-range' }),
    ).rejects.toThrow(MossbaseError);
  });

  it('reports non-existent pages with exists: false', async () => {
    const ctx = createContext();
    const readPage = createReadPageTool(ctx);
    const result = (await readPage.execute!('test', 
      { path: 'topics/missing.md' })) as { exists: boolean };

    expect(result.details.exists).toBe(false);
  });
});
