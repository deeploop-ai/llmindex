import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createVaultData } from './data.js';
import { createRouter } from './routes.js';

let root: string;
let router: (method: string, rawUrl: string) => Promise<{ status: number; contentType: string; body: string }>;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'mossbase-web-routes-'));
  mkdirSync(join(root, '.mossbase'), { recursive: true });
  writeFileSync(join(root, '.mossbase', 'config.yaml'), 'name: Test Vault\n', 'utf8');
  mkdirSync(join(root, 'topics'), { recursive: true });
  writeFileSync(
    join(root, 'topics', 'foo.md'),
    '---\ntype: Note\ntitle: Foo\ndescription: d\ntags: []\ntimestamp: 2026-01-01\nsources: []\n---\n# Foo\n\n[bar](bar.md)\n',
    'utf8',
  );
  router = createRouter(createVaultData(root));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('router', () => {
  it('serves home page', async () => {
    const res = await router('GET', '/');
    expect(res.status).toBe(200);
    expect(res.body).toContain('Test Vault');
    expect(res.body).toContain('/pages/topics/foo.md');
  });

  it('serves a page with rewritten links', async () => {
    const res = await router('GET', '/pages/topics/foo.md');
    expect(res.status).toBe(200);
    expect(res.body).toContain('<h1>Foo</h1>');
    expect(res.body).toContain('dangling'); // bar.md does not exist
  });

  it('rejects path escape with 400', async () => {
    const res = await router('GET', '/pages/..%2F..%2Fetc%2Fpasswd');
    expect(res.status).toBe(400);
  });

  it('returns 404 for missing page', async () => {
    const res = await router('GET', '/pages/topics/missing.md');
    expect(res.status).toBe(404);
  });

  it('serves graph html with relaxed CSP', async () => {
    const res = await router('GET', '/graph');
    expect(res.status).toBe(200);
    expect(res.headers?.['content-security-policy']).toContain("script-src 'unsafe-inline'");
  });

  it('serves lint html and json', async () => {
    const html = await router('GET', '/lint');
    expect(html.status).toBe(200);
    const json = await router('GET', '/api/lint');
    expect(json.status).toBe(200);
    expect(JSON.parse(json.body).page_count).toBe(1);
  });

  it('serves json apis', async () => {
    const pages = await router('GET', '/api/pages');
    expect(JSON.parse(pages.body)).toContain('topics/foo.md');
    const page = await router('GET', '/api/pages/topics/foo.md');
    expect(JSON.parse(page.body).frontmatter.title).toBe('Foo');
    const graph = await router('GET', '/api/graph');
    expect(Array.isArray(JSON.parse(graph.body).nodes)).toBe(true);
  });

  it('serves app.css and rejects unknown assets', async () => {
    const css = await router('GET', '/assets/app.css');
    expect(css.status).toBe(200);
    expect(css.contentType).toContain('text/css');
    expect(await router('GET', '/assets/evil.js')).toMatchObject({ status: 404 });
  });

  it('rejects non-GET with 405', async () => {
    expect(await router('POST', '/')).toMatchObject({ status: 405 });
  });
});
