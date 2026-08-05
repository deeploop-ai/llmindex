import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createVaultData } from './data.js';

let root: string;

function makeVault(extra: Record<string, string> = {}) {
  root = mkdtempSync(join(tmpdir(), 'mossbase-web-data-'));
  mkdirSync(join(root, '.mossbase'), { recursive: true });
  writeFileSync(
    join(root, '.mossbase', 'config.yaml'),
    [
      'name: Test Vault',
      'description: A test vault',
      "agent:",
      "  default_model:",
      "    provider: anthropic",
      "    model: claude-test",
      "    api_key_env: MOSS_TEST_NEVER_SET_KEY",
      "  flash_model:",
      "    provider: anthropic",
      "    model: claude-flash-test",
      "    api_key_env: MOSS_TEST_NEVER_SET_KEY",
    ].join('\n') + '\n',
    'utf8',
  );
  for (const [path, content] of Object.entries(extra)) {
    const full = join(root, path);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }
}

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('createVaultData', () => {
  beforeEach(() => {
    makeVault({
      'topics/foo.md':
        '---\ntype: Note\ntitle: Foo\n---\n# Foo\n\nLink to [bar](topics/bar.md) and [[notes/baz]]\n',
      'topics/bar.md': '# Bar\n\nBack to [[topics/foo]]\n',
      'notes/baz.md': '# Baz\n',
      'index.md': '# Index\n',
      'sources/raw/input.pdf': 'pdf-bytes',
    });
  });

  it('meta() returns vault name and versions', () => {
    const data = createVaultData(root);
    const meta = data.meta();
    expect(meta.name).toBe('Test Vault');
    expect(meta.description).toBe('A test vault');
    expect(meta.vaultRoot).toBe(root);
    expect(meta.version).toBeTruthy();
    expect(meta.coreVersion).toBeTruthy();
  });

  it('config() loads the vault config', () => {
    const data = createVaultData(root);
    expect(data.config().name).toBe('Test Vault');
    expect(data.config().git.enabled).toBe(true);
  });

  it('patchConfig() deep-merges and persists', () => {
    const data = createVaultData(root);
    const updated = data.patchConfig({ name: 'Renamed', search: { strategy: 'grep' } });
    expect(updated.name).toBe('Renamed');
    expect(updated.search.strategy).toBe('grep');
    // persisted to disk
    const reloaded = createVaultData(root).config();
    expect(reloaded.name).toBe('Renamed');
    expect(reloaded.search.strategy).toBe('grep');
    // other fields untouched
    expect(reloaded.git.enabled).toBe(true);
  });

  it('patchConfig() rejects invalid values', () => {
    const data = createVaultData(root);
    expect(() => data.patchConfig({ agent: { max_steps: 'not-a-number' } })).toThrow();
  });

  it('listPages/readPage round-trip', async () => {
    const data = createVaultData(root);
    const pages = await data.listPages();
    expect(pages).toContain('topics/foo.md');
    expect(pages).not.toContain('index.md'); // reserved filename, listed via readIndex
    const doc = await data.readPage('topics/foo.md');
    expect(doc.frontmatter.title).toBe('Foo');
    expect(doc.body).toContain('# Foo');
  });

  it('readPage throws 404-ish error for missing pages', async () => {
    const data = createVaultData(root);
    await expect(data.readPage('topics/missing.md')).rejects.toThrow();
  });

  it('writePage/deletePage persist changes', async () => {
    const data = createVaultData(root);
    const content = '---\ntype: Note\ntitle: New\ndescription: d\n---\n# New\n';
    const doc = await data.writePage('topics/new.md', content);
    expect(doc.body).toContain('# New');
    expect(await data.listPages()).toContain('topics/new.md');
    await data.deletePage('topics/new.md');
    expect(await data.listPages()).not.toContain('topics/new.md');
  });

  it('writePage rejects invalid OKF content', async () => {
    const data = createVaultData(root);
    await expect(data.writePage('topics/bad.md', '{{ invalid yaml')).rejects.toThrow();
  });

  it('pageLinks computes outlinks and backlinks', async () => {
    const data = createVaultData(root);
    const info = await data.pageLinks('topics/foo.md');
    expect(info.links).toContain('topics/bar.md');
    expect(info.links).toContain('notes/baz.md');
    expect(info.backlinks).toContain('topics/bar.md');
    const bar = await data.pageLinks('topics/bar.md');
    expect(bar.backlinks).toContain('topics/foo.md');
  });

  it('lintReport runs deterministic lint', async () => {
    const data = createVaultData(root);
    const report = await data.lintReport();
    expect(report.page_count).toBe(3);
    expect(typeof report.health_score).toBe('number');
    expect(Array.isArray(report.issues)).toBe(true);
  });

  it('graph() returns a graph bundle', () => {
    const data = createVaultData(root);
    const graph = data.graph();
    expect(Array.isArray(graph.nodes)).toBe(true);
    expect(graph.nodes.length).toBeGreaterThan(0);
  });

  it('graphHtml() returns self-contained html', () => {
    const data = createVaultData(root);
    const html = data.graphHtml();
    expect(html).toContain('<html');
  });

  it('logLines returns recent log lines reversed', async () => {
    writeFileSync(join(root, 'log.md'), 'line1\n\nline2\n\nline3\n', 'utf8');
    const data = createVaultData(root);
    const lines = await data.logLines(10);
    expect(lines[0]).toBe('line3');
    expect(lines).toHaveLength(3);
  });

  it('docs() lists manifest entries and raw files', async () => {
    const data = createVaultData(root);
    const docs = await data.docs();
    expect(docs.some((d) => d.source === 'raw' && d.path === 'sources/raw/input.pdf')).toBe(true);
  });

  it('gitStatus() reports unavailable when no git repo', async () => {
    const data = createVaultData(root);
    const status = await data.gitStatus();
    expect(status.available).toBe(false);
    expect(status.onDraft).toBe(false);
  });

  it('runQuery emits error event without API key', async () => {
    const data = createVaultData(root);
    const events: Array<{ event: string; data: unknown }> = [];
    const sink = {
      send: (event: string, data: unknown) => events.push({ event, data }),
    };
    await data.runQuery({ question: 'hello' }, sink);
    expect(events.map((e) => e.event)).toContain('error');
    expect(events.map((e) => e.event)).toContain('done');
  });

  it('runIngest emits error event for missing file', async () => {
    const data = createVaultData(root);
    const events: Array<{ event: string; data: unknown }> = [];
    const sink = {
      send: (event: string, data: unknown) => events.push({ event, data }),
    };
    await data.runIngest({ source: join(root, 'nope', 'missing.pdf'), kind: 'file' }, sink);
    expect(events.map((e) => e.event)).toContain('error');
  });
});
