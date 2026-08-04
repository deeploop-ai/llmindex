import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { lock } from 'proper-lockfile';
import { afterEach, describe, expect, it } from 'vitest';
import { MossbaseError } from '../errors.js';
import {
  isVaultLocked,
  tryAcquireVaultLock,
  withVaultLock,
} from './vault-lock.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeVault(): string {
  const root = mkdtempSync(join(tmpdir(), 'mossbase-vault-lock-'));
  tempDirs.push(root);
  return root;
}

describe('withVaultLock', () => {
  it('serializes concurrent write sections', async () => {
    const vault = makeVault();
    const active = new Set<number>();
    let maxActive = 0;

    const worker = async (id: number): Promise<void> => {
      await withVaultLock(vault, 'write', async () => {
        active.add(id);
        maxActive = Math.max(maxActive, active.size);
        await new Promise((resolve) => setTimeout(resolve, 30));
        active.delete(id);
      });
    };

    await Promise.all([worker(1), worker(2), worker(3)]);

    expect(maxActive).toBe(1);
  });

  it('is reentrant within the same process', async () => {
    const vault = makeVault();
    let ran = false;

    await withVaultLock(vault, 'write', async () => {
      await withVaultLock(vault, 'write', async () => {
        await withVaultLock(vault, 'write', async () => {
          ran = true;
        });
      });
    });

    expect(ran).toBe(true);
  });

  it('releases the lock after the callback finishes', async () => {
    const vault = makeVault();
    await withVaultLock(vault, 'write', async () => undefined);
    expect(await isVaultLocked(vault)).toBe(false);
  });

  it('releases the lock when the callback throws', async () => {
    const vault = makeVault();
    await expect(
      withVaultLock(vault, 'write', async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await isVaultLocked(vault)).toBe(false);
  });
});

describe('tryAcquireVaultLock', () => {
  it('acquires when the vault is free', async () => {
    const vault = makeVault();
    const release = await tryAcquireVaultLock(vault);
    expect(await isVaultLocked(vault)).toBe(true);
    await release();
    expect(await isVaultLocked(vault)).toBe(false);
  });

  it('succeeds reentrantly while the same process holds the lock', async () => {
    const vault = makeVault();
    const releaseOuter = await tryAcquireVaultLock(vault);
    const releaseInner = await tryAcquireVaultLock(vault);
    await releaseInner();
    await releaseOuter();
    expect(await isVaultLocked(vault)).toBe(false);
  });

  it('throws VAULT_BUSY when another process holds the lock', async () => {
    const vault = makeVault();
    mkdirSync(join(vault, '.mossbase'), { recursive: true });
    const release = await lock(join(vault, '.mossbase', 'vault.lock'), {
      realpath: false,
    });

    await expect(tryAcquireVaultLock(vault)).rejects.toThrow(
      expect.objectContaining<Partial<MossbaseError>>({ code: 'VAULT_BUSY' }),
    );

    await release();
  });

  it('waits for a busy lock then acquires it', async () => {
    const vault = makeVault();
    mkdirSync(join(vault, '.mossbase'), { recursive: true });
    const release = await lock(join(vault, '.mossbase', 'vault.lock'), {
      realpath: false,
      stale: 60_000,
      update: 10_000,
    });
    setTimeout(() => void release(), 150);

    const releaseWait = await withVaultLock(vault, 'write', async () => 'done');
    expect(releaseWait).toBe('done');
  });
});
