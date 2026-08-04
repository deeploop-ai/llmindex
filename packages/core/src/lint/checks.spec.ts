import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { FsKnowledgeStore } from '../adapters/fs-store.js';
import { runDeterministicLint } from './checks.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function createVault(): FsKnowledgeStore {
  const root = mkdtempSync(join(tmpdir(), 'mossbase-lint-checks-'));
  tempDirs.push(root);
  mkdirSync(join(root, 'topics'), { recursive: true });
  return new FsKnowledgeStore(root);
}

function validPage(
  title: string,
  description: string,
  bodyLine = 'Short.',
): { frontmatter: Record<string, unknown>; body: string } {
  return {
    frontmatter: {
      type: 'Concept',
      title,
      description,
      sources: [{ source_id: 'example-com-doc' }],
      verified_at: '2026-06-28T00:00:00.000Z',
    },
    body: [
      `# ${title}`,
      '',
      bodyLine,
      '',
      '# Citations',
      '',
      '- [Example](https://example.com)',
    ].join('\n'),
  };
}

describe('runDeterministicLint', () => {
  it('flags substantive pages missing sources as info', async () => {
    const store = createVault();
    await store.writePage('topics/no-sources.md', {
      frontmatter: {
        type: 'Concept',
        title: 'No Sources',
        description: 'Page without provenance frontmatter.',
      },
      body: [
        '# No Sources',
        '',
        'This page has substantive factual content that should carry provenance metadata in frontmatter.',
        '',
        '# Citations',
        '',
        '- [Example](https://example.com)',
      ].join('\n'),
    });

    const result = await runDeterministicLint(store);
    const issue = result.issues.find(
      (entry) => entry.code === 'MISSING_SOURCES' && entry.path === 'topics/no-sources.md',
    );
    expect(issue?.severity).toBe('info');
    expect(result.provenanceCoverage.with_sources).toBe(0);
  });

  it('counts pages with sources and verified_at', async () => {
    const store = createVault();
    await store.writePage('topics/provenanced.md', {
      frontmatter: {
        type: 'Concept',
        title: 'Provenanced',
        description: 'Page with provenance.',
        sources: [{ source_id: 'example-com-doc' }],
        verified_at: '2026-06-28T00:00:00.000Z',
      },
      body: '# Provenanced\n\nShort.',
    });

    const result = await runDeterministicLint(store);
    expect(result.provenanceCoverage.with_sources).toBe(1);
    expect(result.provenanceCoverage.with_verified_at).toBe(1);
    expect(result.provenanceCoverage.sources_pct).toBe(100);
  });

  it('counts same-directory relative links when resolving orphan pages', async () => {
    const store = createVault();
    await store.writePage('topics/target.md', validPage('Target', 'Target page.'));
    await store.writePage(
      'topics/same-dir.md',
      validPage('Same Dir', 'Same directory link.', 'Link to [target](target.md).'),
    );

    const result = await runDeterministicLint(store);
    const orphanPaths = result.issues
      .filter((issue) => issue.code === 'ORPHAN_PAGE')
      .map((issue) => issue.path);
    expect(orphanPaths).not.toContain('topics/target.md');
  });

  it('counts parent-directory relative links when resolving orphan pages', async () => {
    const store = createVault();
    mkdirSync(join(store.vaultRoot, 'sub'), { recursive: true });
    await store.writePage('topics/target.md', validPage('Target', 'Target page.'));
    await store.writePage(
      'sub/nested.md',
      validPage('Nested', 'Parent directory link.', 'Link to [target](../topics/target.md).'),
    );

    const result = await runDeterministicLint(store);
    const orphanPaths = result.issues
      .filter((issue) => issue.code === 'ORPHAN_PAGE')
      .map((issue) => issue.path);
    expect(orphanPaths).not.toContain('topics/target.md');
  });

  it('counts vault-relative links when resolving orphan pages', async () => {
    const store = createVault();
    await store.writePage('topics/target.md', validPage('Target', 'Target page.'));
    await store.writePage(
      'root-link.md',
      validPage('Root Link', 'Vault-relative link.', 'Link to [target](topics/target.md).'),
    );

    const result = await runDeterministicLint(store);
    const orphanPaths = result.issues
      .filter((issue) => issue.code === 'ORPHAN_PAGE')
      .map((issue) => issue.path);
    expect(orphanPaths).not.toContain('topics/target.md');
  });

  it('counts markdown links with anchors when resolving orphan pages', async () => {
    const store = createVault();
    await store.writePage('topics/target.md', validPage('Target', 'Target page.'));
    await store.writePage(
      'topics/anchor-link.md',
      validPage('Anchor Link', 'Anchor link.', 'Link to [target](target.md#section).'),
    );

    const result = await runDeterministicLint(store);
    const orphanPaths = result.issues
      .filter((issue) => issue.code === 'ORPHAN_PAGE')
      .map((issue) => issue.path);
    expect(orphanPaths).not.toContain('topics/target.md');
  });

  it('does not report a linked subdirectory page as orphan end-to-end', async () => {
    const store = createVault();
    mkdirSync(join(store.vaultRoot, 'sub'), { recursive: true });
    await store.writePage('topics/target.md', validPage('Target', 'Target page.'));
    await store.writePage(
      'topics/same-dir.md',
      validPage('Same Dir', 'Same directory link.', 'Link to [target](target.md).'),
    );
    await store.writePage(
      'sub/nested.md',
      validPage('Nested', 'Parent directory link.', 'Link to [target](../topics/target.md).'),
    );

    const result = await runDeterministicLint(store);
    const orphanPaths = result.issues
      .filter((issue) => issue.code === 'ORPHAN_PAGE')
      .map((issue) => issue.path);
    expect(orphanPaths).not.toContain('topics/target.md');
    expect(orphanPaths).toEqual(
      expect.arrayContaining(['topics/same-dir.md', 'sub/nested.md']),
    );
  });

  it('flags a link to a missing page as dangling', async () => {
    const store = createVault();
    await store.writePage(
      'topics/from.md',
      validPage('From', 'From page.', 'Link to [ghost](ghost.md).'),
    );

    const result = await runDeterministicLint(store);
    const dangling = result.issues.filter((issue) => issue.code === 'DANGLING_LINK');
    expect(dangling).toHaveLength(1);
    expect(dangling[0]).toMatchObject({
      severity: 'warning',
      path: 'topics/from.md',
    });
    expect(dangling[0]!.message).toContain('ghost.md');
  });

  it('resolves relative links before reporting dangling targets', async () => {
    const store = createVault();
    mkdirSync(join(store.vaultRoot, 'sub'), { recursive: true });
    await store.writePage(
      'sub/from.md',
      validPage('From', 'From page.', 'Link to [ghost](../topics/ghost.md).'),
    );
    await store.writePage(
      'topics/other.md',
      validPage('Other', 'Other page.', 'Link to [ghost](ghost.md).'),
    );

    const result = await runDeterministicLint(store);
    const dangling = result.issues.filter((issue) => issue.code === 'DANGLING_LINK');
    expect(dangling.map((issue) => issue.path)).toEqual(
      expect.arrayContaining(['sub/from.md', 'topics/other.md']),
    );
  });

  it('does not report existing, http, or non-markdown links as dangling', async () => {
    const store = createVault();
    await store.writePage(
      'topics/from.md',
      validPage(
        'From',
        'From page.',
        [
          'Links: [ok](target.md), [web](https://example.com), [img](../assets/pic.png).',
        ].join('\n'),
      ),
    );
    await store.writePage('topics/target.md', validPage('Target', 'Target page.'));

    const result = await runDeterministicLint(store);
    const dangling = result.issues.filter((issue) => issue.code === 'DANGLING_LINK');
    expect(dangling).toHaveLength(0);
  });
});
