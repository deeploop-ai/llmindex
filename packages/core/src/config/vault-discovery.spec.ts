import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { discoverVaultPath, findVaultInAncestors, isVaultRoot } from './vault-discovery.js';
import * as userPaths from './user-paths.js';
import * as vaultRegistry from './vault-registry.js';

const tempDirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function writeVaultConfig(root: string): void {
  mkdirSync(join(root, '.mossbase'), { recursive: true });
  writeFileSync(
    join(root, '.mossbase', 'config.yaml'),
    [
      'name: x',
      'okf_version: "0.1"',
      'agent:',
      '  default_model:',
      '    provider: anthropic',
      '    model: claude-sonnet-4-6',
      '  lightweight_model:',
      '    provider: anthropic',
      '    model: claude-haiku-4-5',
    ].join('\n'),
  );
}

describe('discoverVaultPath', () => {
  it('finds vault by walking up from cwd', () => {
    const root = mkdtempSync(join(tmpdir(), 'mossbase-discover-'));
    tempDirs.push(root);
    writeVaultConfig(root);

    const nested = join(root, 'topics');
    mkdirSync(nested, { recursive: true });

    expect(isVaultRoot(root)).toBe(true);
    expect(findVaultInAncestors(nested)).toBe(root);
    expect(discoverVaultPath({ cwd: nested })).toBe(root);
  });

  it('falls back to the default vault when cwd is outside any vault', () => {
    const defaultVault = mkdtempSync(join(tmpdir(), 'mossbase-default-vault-'));
    tempDirs.push(defaultVault);
    writeVaultConfig(defaultVault);

    const unrelated = mkdtempSync(join(tmpdir(), 'mossbase-unrelated-'));
    tempDirs.push(unrelated);

    vi.spyOn(userPaths, 'getDefaultVaultPath').mockReturnValue(defaultVault);
    vi.spyOn(vaultRegistry, 'getRegisteredDefaultVault').mockReturnValue(
      undefined,
    );

    expect(discoverVaultPath({ cwd: unrelated })).toBe(defaultVault);
  });

  it('prefers an ancestor vault over the default vault', () => {
    const defaultVault = mkdtempSync(join(tmpdir(), 'mossbase-default-vault-'));
    tempDirs.push(defaultVault);
    writeVaultConfig(defaultVault);

    const projectVault = mkdtempSync(join(tmpdir(), 'mossbase-project-vault-'));
    tempDirs.push(projectVault);
    writeVaultConfig(projectVault);

    vi.spyOn(userPaths, 'getDefaultVaultPath').mockReturnValue(defaultVault);

    expect(discoverVaultPath({ cwd: projectVault })).toBe(projectVault);
  });

  it('does not treat the user config directory as a vault root', () => {
    const fakeHome = mkdtempSync(join(tmpdir(), 'mossbase-home-'));
    tempDirs.push(fakeHome);
    const userConfigDir = join(fakeHome, '.mossbase');
    mkdirSync(userConfigDir, { recursive: true });
    writeFileSync(join(userConfigDir, 'config.yaml'), 'name: shared\nokf_version: "0.1"\n');

    vi.spyOn(userPaths, 'getUserConfigDir').mockReturnValue(userConfigDir);

    expect(isVaultRoot(fakeHome)).toBe(false);
    expect(isVaultRoot(userConfigDir)).toBe(false);
    // Discovery must not resolve to the (fake) user config home even when the
    // real user home above it happens to contain a vault.
    expect(findVaultInAncestors(join(fakeHome, 'projects', 'app'))).not.toBe(
      fakeHome,
    );
  });

  it('prefers the registered default vault over the legacy default path', () => {
    const legacyDefault = mkdtempSync(join(tmpdir(), 'mossbase-legacy-'));
    tempDirs.push(legacyDefault);
    writeVaultConfig(legacyDefault);

    const registeredVault = mkdtempSync(join(tmpdir(), 'mossbase-registered-'));
    tempDirs.push(registeredVault);
    writeVaultConfig(registeredVault);

    const unrelated = mkdtempSync(join(tmpdir(), 'mossbase-outside-'));
    tempDirs.push(unrelated);

    vi.spyOn(userPaths, 'getDefaultVaultPath').mockReturnValue(legacyDefault);
    vi.spyOn(vaultRegistry, 'getRegisteredDefaultVault').mockReturnValue(
      registeredVault,
    );

    expect(discoverVaultPath({ cwd: unrelated })).toBe(registeredVault);
  });
});
