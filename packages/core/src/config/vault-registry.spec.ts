import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getRegisteredDefaultVault,
  listRegisteredVaults,
  loadVaultRegistry,
  registerVault,
  setDefaultVault,
  unregisterVault,
} from './vault-registry.js';
import * as userPaths from './user-paths.js';

const tempDirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function useFakeRegistry(): string {
  const dir = mkdtempSync(join(tmpdir(), 'mossbase-registry-'));
  tempDirs.push(dir);
  const registryPath = join(dir, 'vaults.yaml');
  vi.spyOn(userPaths, 'getVaultRegistryPath').mockReturnValue(registryPath);
  return registryPath;
}

describe('vault registry', () => {
  it('registers a vault and makes the first one the default', () => {
    const registryPath = useFakeRegistry();
    const v1 = join(tmpdir(), 'vault-a');
    const v2 = join(tmpdir(), 'vault-b');

    registerVault(v1, { name: 'alpha' });
    registerVault(v2, { name: 'beta' });

    expect(existsSync(registryPath)).toBe(true);
    expect(readFileSync(registryPath, 'utf8')).toContain('vault-a');
    expect(getRegisteredDefaultVault()).toBe(v1);
    expect(listRegisteredVaults().map((v) => v.name)).toEqual([
      'alpha',
      'beta',
    ]);
  });

  it('setDefaultVault switches the default and auto-registers', () => {
    useFakeRegistry();
    const v1 = join(tmpdir(), 'vault-a');
    const v2 = join(tmpdir(), 'vault-b');

    registerVault(v1);
    setDefaultVault(v2);

    expect(getRegisteredDefaultVault()).toBe(v2);
    expect(listRegisteredVaults()).toHaveLength(2);
  });

  it('registerVault is idempotent by resolved path', () => {
    useFakeRegistry();
    const v1 = join(tmpdir(), 'vault-a');

    registerVault(v1, { name: 'first' });
    registerVault(v1, { name: 'renamed' });

    const vaults = listRegisteredVaults();
    expect(vaults).toHaveLength(1);
    expect(vaults[0].name).toBe('renamed');
  });

  it('unregisterVault removes the entry and reassigns the default', () => {
    useFakeRegistry();
    const v1 = join(tmpdir(), 'vault-a');
    const v2 = join(tmpdir(), 'vault-b');

    registerVault(v1);
    registerVault(v2);
    setDefaultVault(v1);
    unregisterVault(v1);

    expect(listRegisteredVaults()).toHaveLength(1);
    expect(getRegisteredDefaultVault()).toBe(v2);
  });

  it('loadVaultRegistry tolerates a missing file', () => {
    useFakeRegistry();
    expect(loadVaultRegistry()).toEqual({ vaults: [] });
    expect(getRegisteredDefaultVault()).toBeUndefined();
  });
});
