import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { check, lock, type LockOptions } from 'proper-lockfile';
import { MossbaseError } from '../errors.js';

export type VaultLockMode = 'read' | 'write';

const LOCK_OPTIONS: LockOptions = {
  stale: 60_000,
  update: 10_000,
  realpath: false,
  retries: { retries: 30, factor: 1.2, minTimeout: 200, maxTimeout: 1_000 },
};

const NO_WAIT_OPTIONS: LockOptions = {
  ...LOCK_OPTIONS,
  retries: 0,
};

interface HeldLock {
  mode: VaultLockMode;
  count: number;
  release: () => Promise<void>;
}

const heldLocks = new Map<string, HeldLock>();

function lockDirFor(vaultRoot: string): string {
  return join(vaultRoot, '.mossbase');
}

function lockFileFor(vaultRoot: string): string {
  return join(lockDirFor(vaultRoot), 'vault.lock');
}

function normalize(vaultRoot: string): string {
  return resolve(vaultRoot);
}

async function acquire(
  file: string,
  options: LockOptions,
): Promise<() => Promise<void>> {
  mkdirSync(lockDirFor(file), { recursive: true });
  try {
    return await lock(file, options);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ELOCKED') {
      throw new MossbaseError(
        'VAULT_BUSY',
        `Vault is busy: another process holds the vault lock (${file})`,
      );
    }
    throw error;
  }
}

/**
 * Run `fn` while holding the vault's write lock (cross-process, via
 * proper-lockfile). Same-process calls are reentrant (the lock is reference
 * counted). Read mode runs `fn` without a file lock — readers never block.
 */
export async function withVaultLock<T>(
  vaultRoot: string,
  mode: VaultLockMode,
  fn: () => Promise<T>,
): Promise<T> {
  const key = normalize(vaultRoot);
  const held = heldLocks.get(key);
  if (held) {
    held.count += 1;
    try {
      return await fn();
    } finally {
      held.count -= 1;
      if (held.count === 0) {
        heldLocks.delete(key);
        await held.release();
      }
    }
  }

  if (mode === 'read') {
    return fn();
  }

  const release = await acquire(lockFileFor(key), LOCK_OPTIONS);
  heldLocks.set(key, { mode: 'write', count: 1, release });
  try {
    return await fn();
  } finally {
    heldLocks.delete(key);
    await release();
  }
}

/**
 * Try to acquire the vault lock without waiting. Throws `VAULT_BUSY` when
 * another process holds it. Returns a release function on success.
 */
export async function tryAcquireVaultLock(
  vaultRoot: string,
): Promise<() => Promise<void>> {
  const key = normalize(vaultRoot);
  const held = heldLocks.get(key);
  if (held) {
    held.count += 1;
    let released = false;
    return async () => {
      if (released) {
        return;
      }
      released = true;
      held.count -= 1;
      if (held.count === 0) {
        heldLocks.delete(key);
        await held.release();
      }
    };
  }

  const release = await acquire(lockFileFor(key), NO_WAIT_OPTIONS);
  heldLocks.set(key, { mode: 'write', count: 1, release });
  let released = false;
  return async () => {
    if (released) {
      return;
    }
    released = true;
    heldLocks.delete(key);
    await release();
  };
}

/** Returns true when the vault lock is currently held (in-process or on disk). */
export async function isVaultLocked(vaultRoot: string): Promise<boolean> {
  const key = normalize(vaultRoot);
  if (heldLocks.has(key)) {
    return true;
  }
  try {
    return await check(lockFileFor(key), { realpath: false });
  } catch {
    return false;
  }
}
