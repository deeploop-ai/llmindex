import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, describe, expect, it } from 'vitest';
import { tryAcquireVaultLock } from './vault-lock.js';

const tempDirs: string[] = [];
const children: ReturnType<typeof spawn>[] = [];

afterAll(() => {
  for (const child of children) {
    child.kill();
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('cross-process vault lock', () => {
  it('second process fails fast with VAULT_BUSY while first holds the lock', async () => {
    const vault = mkdtempSync(join(tmpdir(), 'mossbase-vault-xproc-'));
    tempDirs.push(vault);
    mkdirSync(join(vault, '.mossbase'), { recursive: true });

    const lockPath = join(vault, '.mossbase', 'vault.lock');
    const script = `
      const { lock } = require(${JSON.stringify(
        join(process.cwd(), 'node_modules/proper-lockfile'),
      )});
      lock(${JSON.stringify(lockPath)}, { realpath: false })
        .then((release) => {
          process.send('locked');
          setTimeout(() => { release().then(() => process.exit(0)); }, 600);
        })
        .catch((err) => { console.error(err); process.exit(1); });
    `;
    const child = spawn(process.execPath, ['-e', script], {
      cwd: process.cwd(),
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    children.push(child);

    await new Promise<void>((resolve, reject) => {
      child.on('message', (msg: unknown) => {
        if (msg === 'locked') resolve();
      });
      child.on('error', reject);
      child.on('exit', (code) => {
        if (code !== 0) reject(new Error(`child exited ${code}`));
      });
    });

    await expect(tryAcquireVaultLock(vault)).rejects.toMatchObject({
      code: 'VAULT_BUSY',
    });
  });
});
