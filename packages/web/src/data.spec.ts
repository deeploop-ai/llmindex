import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createVaultData } from './data.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'mossbase-web-data-'));
  mkdirSync(join(root, '.mossbase'), { recursive: true });
  writeFileSync(join(root, '.mossbase', 'config.yaml'), 'name: Test Vault\n', 'utf8');
  mkdirSync(join(root, 'topics'), { recursive: true });
  writeFileSync(
    join(root, 'topics', 'foo.md'),
    '---\ntype: Note\ntitle: Foo\ndescription: d\ntags: []\ntimestamp: 2026-01-01\nsources: []\n---\n# Foo\nbody\n',
    'utf8',
  );
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('createVaultData', () => {
  it('lists pages and reads one', async () => {
    const data = createVaultData(root);
    expect(await data.listPages()).toContain('topics/foo.md');
    const doc = await data.readPage('topics/foo.md');
    expect(doc.frontmatter.title).toBe('Foo');
    expect(doc.body).toContain('# Foo');
  });

  it('returns vault name from config', () => {
    expect(createVaultData(root).vaultName()).toBe('Test Vault');
  });

  it('produces a lint report without LLM', async () => {
    const report = await createVaultData(root).lintReport();
    expect(report.page_count).toBe(1);
    expect(typeof report.health_score).toBe('number');
  });

  it('builds a graph bundle', () => {
    const graph = createVaultData(root).graph();
    expect(graph.nodes.some((n) => n.data.label === 'Foo')).toBe(true);
  });
});
