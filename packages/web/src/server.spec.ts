import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createVaultServer } from './server.js';
import type { Server } from 'node:http';

let root: string;
let server: Server;
let base: string;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'mossbase-web-server-'));
  mkdirSync(join(root, '.mossbase'), { recursive: true });
  writeFileSync(join(root, '.mossbase', 'config.yaml'), 'name: E2E Vault\n', 'utf8');
  writeFileSync(
    join(root, 'evil.md'),
    '---\ntype: Note\ntitle: Evil\ndescription: d\ntags: []\ntimestamp: 2026-01-01\nsources: []\n---\n<script>alert(1)</script>\n\n[x](javascript:alert(1))\n',
    'utf8',
  );
  server = createVaultServer({ vaultRoot: root });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(root, { recursive: true, force: true });
});

describe('vault server (live http)', () => {
  it('serves home with CSP header', async () => {
    const res = await fetch(`${base}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(await res.text()).toContain('E2E Vault');
  });

  it('renders malicious page safely', async () => {
    const res = await fetch(`${base}/pages/evil.md`);
    const body = await res.text();
    expect(body).not.toContain('<script>alert');
    expect(body).not.toContain('javascript:');
    expect(body).toContain('&lt;script&gt;');
  });

  it('rejects traversal', async () => {
    const res = await fetch(`${base}/pages/..%2Fsecret.md`);
    expect(res.status).toBe(400);
  });

  it('serves json api', async () => {
    const res = await fetch(`${base}/api/pages`);
    expect(await res.json()).toContain('evil.md');
  });
});
