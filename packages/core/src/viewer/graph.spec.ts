import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { buildGraph, walkConcepts } from './graph.js';

const fixtureRoot = join(
  import.meta.dirname,
  '../../test/fixtures/kc-sample/crypto_bitcoin',
);

describe('walkConcepts', () => {
  it('walks knowledge-catalog sample bundle', () => {
    const concepts = walkConcepts(fixtureRoot);
    expect(concepts.length).toBeGreaterThanOrEqual(3);
    expect(concepts.some((c) => c.id === 'datasets/crypto_bitcoin')).toBe(true);
  });
});

describe('buildGraph', () => {
  it('creates edges for internal markdown links', () => {
    const concepts = walkConcepts(fixtureRoot);
    const graph = buildGraph(concepts);
    expect(graph.nodes.length).toBe(concepts.length);
    expect(graph.edges.length).toBeGreaterThan(0);
    expect(graph.types).toContain('BigQuery Dataset');
  });
});

describe('wikilink edges', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('creates edges for [[wikilink]] targets', () => {
    const root = mkdtempSync(join(tmpdir(), 'mossbase-graph-'));
    tempDirs.push(root);
    writeFileSync(
      join(root, 'a.md'),
      '---\ntitle: Page A\ntype: page\n---\nSee [[page-b]] and [[Page C|alias]].\n',
      'utf8',
    );
    writeFileSync(
      join(root, 'page-b.md'),
      '---\ntitle: Page B\ntype: page\n---\nBack to [[a]].\n',
      'utf8',
    );
    writeFileSync(
      join(root, 'page-c.md'),
      '---\ntitle: Page C\ntype: page\n---\nNo links.\n',
      'utf8',
    );

    const graph = buildGraph(walkConcepts(root));
    const sources = new Map<string, string[]>();
    for (const edge of graph.edges) {
      sources.set(edge.data.source, [...(sources.get(edge.data.source) ?? []), edge.data.target]);
    }
    expect(sources.get('a')).toContain('page-b');
    expect(sources.get('a')).toContain('page-c');
    expect(sources.get('page-b')).toContain('a');
  });

  it('normalizes wikilink targets with spaces and case', () => {
    const root = mkdtempSync(join(tmpdir(), 'mossbase-graph-'));
    tempDirs.push(root);
    writeFileSync(
      join(root, 'home.md'),
      '---\ntitle: Home\ntype: page\n---\nGo to [[Other Page]].\n',
      'utf8',
    );
    writeFileSync(
      join(root, 'other-page.md'),
      '---\ntitle: Other Page\ntype: page\n---\nHi.\n',
      'utf8',
    );

    const graph = buildGraph(walkConcepts(root));
    const sources = new Map<string, string[]>();
    for (const edge of graph.edges) {
      sources.set(edge.data.source, [...(sources.get(edge.data.source) ?? []), edge.data.target]);
    }
    expect(sources.get('home')).toContain('other-page');
  });
});
