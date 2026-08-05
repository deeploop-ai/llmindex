import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createVaultServer, listenVaultServer } from './server.js';
import { safePagePath } from './routes.js';

let root: string;
let server: Server | null = null;
let base = '';

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'mossbase-web-server-'));
  mkdirSync(join(root, '.mossbase'), { recursive: true });
  writeFileSync(
    join(root, '.mossbase', 'config.yaml'),
    [
      'name: Test Vault',
      'agent:',
      '  default_model:',
      '    provider: anthropic',
      '    model: claude-test',
      '    api_key_env: MOSS_TEST_NEVER_SET_KEY',
      '  flash_model:',
      '    provider: anthropic',
      '    model: claude-flash-test',
      '    api_key_env: MOSS_TEST_NEVER_SET_KEY',
    ].join('\n') + '\n',
    'utf8',
  );
  mkdirSync(join(root, 'topics'), { recursive: true });
  writeFileSync(
    join(root, 'topics', 'foo.md'),
    '---\ntype: Note\ntitle: Foo\n---\n# Foo\n\nLink to [bar](topics/bar.md)\n',
    'utf8',
  );
  mkdirSync(join(root, 'notes'), { recursive: true });
  writeFileSync(join(root, 'notes', 'baz.md'), '# Baz\n', 'utf8');
  base = await (async () => {
    server = createVaultServer({ vaultRoot: root });
    const { url } = await listenVaultServer(server, 0);
    return url;
  })();
});

afterEach(() => {
  server?.close();
  server = null;
  rmSync(root, { recursive: true, force: true });
});

describe('vault HTTP API', () => {
  it('GET /api/meta returns vault meta', async () => {
    const res = await fetch(`${base}api/meta`);
    expect(res.status).toBe(200);
    const meta = (await res.json()) as { name: string; version: string };
    expect(meta.name).toBe('Test Vault');
    expect(meta.version).toBeTruthy();
  });

  it('GET /api/pages lists pages', async () => {
    const res = await fetch(`${base}api/pages`);
    const pages = (await res.json()) as string[];
    expect(pages).toContain('topics/foo.md');
    expect(pages).toContain('notes/baz.md');
  });

  it('GET /api/pages/<path> returns page doc', async () => {
    const res = await fetch(`${base}api/pages/topics/foo.md`);
    expect(res.status).toBe(200);
    const doc = (await res.json()) as { path: string; frontmatter: { title: string }; body: string };
    expect(doc.path).toBe('topics/foo.md');
    expect(doc.frontmatter.title).toBe('Foo');
  });

  it('GET /api/pages/<path> 404s for missing page', async () => {
    const res = await fetch(`${base}api/pages/topics/missing.md`);
    expect(res.status).toBe(404);
  });

  it('rejects path traversal with 400', async () => {
    const res = await fetch(`${base}api/pages/..%2F..%2Fetc%2Fpasswd`);
    expect(res.status).toBe(400);
  });

  it('GET /api/page/links/<path> returns link info', async () => {
    const res = await fetch(`${base}api/page/links/topics/foo.md`);
    expect(res.status).toBe(200);
    const info = (await res.json()) as { links: string[]; backlinks: string[] };
    expect(info.links).toContain('topics/bar.md');
    expect(info.backlinks).toEqual([]);
  });

  it('PUT /api/page/<path> writes and DELETE removes', async () => {
    const put = await fetch(`${base}api/page/topics/new.md`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: '---\ntype: Note\ntitle: New\ndescription: d\n---\n# New page\n' }),
    });
    expect(put.status).toBe(200);
    const pages = (await (await fetch(`${base}api/pages`)).json()) as string[];
    expect(pages).toContain('topics/new.md');

    const del = await fetch(`${base}api/page/topics/new.md`, { method: 'DELETE' });
    expect(del.status).toBe(200);
    const after = (await (await fetch(`${base}api/pages`)).json()) as string[];
    expect(after).not.toContain('topics/new.md');
  });

  it('PUT with invalid OKF content returns 400', async () => {
    const res = await fetch(`${base}api/page/topics/bad.md`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: '{{ not yaml' }),
    });
    expect(res.status).toBe(400);
  });

  it('GET /api/config and PATCH /api/config', async () => {
    const get = await fetch(`${base}api/config`);
    expect((await get.json()).name).toBe('Test Vault');
    const patch = await fetch(`${base}api/config`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Patched', search: { strategy: 'grep' } }),
    });
    expect(patch.status).toBe(200);
    const updated = (await patch.json()) as { name: string; search: { strategy: string } };
    expect(updated.name).toBe('Patched');
    expect(updated.search.strategy).toBe('grep');
  });

  it('GET /api/graph returns JSON bundle, /api/graph/html returns html', async () => {
    const graph = await fetch(`${base}api/graph`);
    const bundle = (await graph.json()) as { nodes: unknown[] };
    expect(Array.isArray(bundle.nodes)).toBe(true);

    const html = await fetch(`${base}api/graph/html`);
    expect(html.status).toBe(200);
    const body = await html.text();
    expect(body).toContain('<html');
  });

  it('GET /api/lint returns report', async () => {
    const res = await fetch(`${base}api/lint`);
    const report = (await res.json()) as { page_count: number; health_score: number };
    expect(report.page_count).toBe(2);
    expect(typeof report.health_score).toBe('number');
  });

  it('GET /api/log returns lines', async () => {
    writeFileSync(join(root, 'log.md'), 'a\n\nb\n', 'utf8');
    const res = await fetch(`${base}api/log`);
    expect(await res.json()).toEqual(['b', 'a']);
  });

  it('GET /api/docs lists raw files and manifest', async () => {
    mkdirSync(join(root, 'sources', 'raw'), { recursive: true });
    writeFileSync(join(root, 'sources', 'raw', 'input.pdf'), 'x', 'utf8');
    const res = await fetch(`${base}api/docs`);
    const docs = (await res.json()) as Array<{ source: string; path?: string }>;
    expect(docs.some((d) => d.path === 'sources/raw/input.pdf')).toBe(true);
  });

  it('GET /api/status reports git availability', async () => {
    const res = await fetch(`${base}api/status`);
    const status = (await res.json()) as { available: boolean };
    expect(status.available).toBe(false);
  });

  it('POST /api/query streams error + done without API key', async () => {
    const res = await fetch(`${base}api/query`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: 'What is the vault about?' }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const body = await res.text();
    expect(body).toContain('event: error');
    expect(body).toContain('event: done');
    expect(body).toContain('MOSS_TEST_NEVER_SET_KEY');
  });

  it('POST /api/ingest streams error + done for missing file', async () => {
    const res = await fetch(`${base}api/ingest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: join(root, 'nope', 'missing.pdf'), kind: 'file' }),
    });
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('event: error');
    expect(body).toContain('event: done');
  });

  it('POST /api/ingest/upload streams file events then error', async () => {
    const res = await fetch(`${base}api/ingest/upload?filename=doc.pdf`, {
      method: 'POST',
      body: 'fake pdf bytes',
    });
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('event: file_start');
    expect(body).toContain('event: file_done');
    expect(body).toContain('event: done');
    // file persisted
    const docs = (await (await fetch(`${base}api/docs`)).json()) as Array<{ path?: string }>;
    expect(docs.some((d) => d.path === 'sources/raw/doc.pdf')).toBe(true);
  });

  it('POST /api/lint/run streams step/final/error events', async () => {
    const res = await fetch(`${base}api/lint/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fix: false }),
    });
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('event: error'); // no API key for LLM lint
    expect(body).toContain('event: done');
  });

  it('POST /api/draft/approve without git errors cleanly', async () => {
    const res = await fetch(`${base}api/draft/approve`, { method: 'POST' });
    expect(res.status).toBe(500);
  });

  it('unknown api route returns 404', async () => {
    const res = await fetch(`${base}api/unknown`);
    expect(res.status).toBe(404);
  });

  it('SPA fallback: unknown path renders the app shell or a build hint', async () => {
    const res = await fetch(`${base}pages/topics/foo.md`);
    // Either the built SPA (200 html) or a "frontend not built" hint (404 text).
    expect([200, 404]).toContain(res.status);
    expect(res.headers.get('content-type') ?? '').toContain('text/');
  });

  it('non-GET api method returns 404/error rather than crash', async () => {
    const res = await fetch(`${base}api/pages`, { method: 'DELETE' });
    expect(res.status).toBe(404);
  });
});

describe('safePagePath', () => {
  it('normalizes valid paths', () => {
    expect(safePagePath('topics/foo.md')).toBe('topics/foo.md');
    expect(safePagePath('foo')).toBeNull();
  });

  it('rejects traversal and absolute paths', () => {
    expect(safePagePath('..%2Fsecret')).toBeNull();
    expect(safePagePath('%2Fetc%2Fpasswd')).toBeNull();
    expect(safePagePath('a%2F..%2Fb.md')).toBeNull();
    expect(safePagePath('..\\..\\win.md')).toBeNull();
  });

  it('rejects non-md paths', () => {
    expect(safePagePath('topics/foo.txt')).toBeNull();
    expect(safePagePath('topics/foo')).toBeNull();
  });
});
