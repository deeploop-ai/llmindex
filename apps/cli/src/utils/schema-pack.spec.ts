import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as core from '@mossbase/core';
import {
  initVaultFromSchemaPack,
  seedUserCommonConfig,
} from './schema-pack.js';

const tempDirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('initVaultFromSchemaPack', () => {
  it('creates a research vault with token replacement', () => {
    const target = mkdtempSync(join(tmpdir(), 'mossbase-init-'));
    tempDirs.push(target);

    initVaultFromSchemaPack(target, 'research', {
      name: 'my-research',
      description: 'Test vault',
    });

    expect(existsSync(join(target, '.mossbase', 'config.yaml'))).toBe(true);
    const config = readFileSync(join(target, '.mossbase', 'config.yaml'), 'utf8');
    expect(config).toContain('name: my-research');
    expect(config).toContain('description: "Test vault"');
    expect(existsSync(join(target, 'topics', 'index.md'))).toBe(true);
    expect(existsSync(join(target, 'log.md'))).toBe(true);
  });

  it('keeps common config out of the vault config', () => {
    const target = mkdtempSync(join(tmpdir(), 'mossbase-init-'));
    tempDirs.push(target);

    initVaultFromSchemaPack(target, 'research', {
      name: 'my-research',
      description: 'Test vault',
    });

    const config = readFileSync(join(target, '.mossbase', 'config.yaml'), 'utf8');
    expect(config).toContain('schema_pack: research');
    expect(config).not.toContain('agent:');
    expect(config).not.toContain('policies:');
    expect(config).not.toContain('git:');
    expect(config).not.toContain('extraction:');
  });

  it('keeps data-catalog pack-specific overrides in the vault config', () => {
    const target = mkdtempSync(join(tmpdir(), 'mossbase-init-'));
    tempDirs.push(target);

    initVaultFromSchemaPack(target, 'data-catalog', {
      name: 'my-catalog',
      description: 'Catalog vault',
    });

    const config = readFileSync(join(target, '.mossbase', 'config.yaml'), 'utf8');
    expect(config).toContain('schema_pack: data-catalog');
    expect(config).toContain('web-crawl: crawl4ai');
    expect(config).not.toContain('agent:');
  });
});

describe('seedUserCommonConfig', () => {
  it('writes the shared config when ~/.mossbase/config.yaml is missing', () => {
    const fakeHome = mkdtempSync(join(tmpdir(), 'mossbase-home-'));
    tempDirs.push(fakeHome);
    const userConfigPath = join(fakeHome, '.mossbase', 'config.yaml');
    vi.spyOn(core, 'getUserConfigPath').mockReturnValue(userConfigPath);

    expect(seedUserCommonConfig()).toBe(true);
    const config = readFileSync(userConfigPath, 'utf8');
    expect(config).toContain('agent:');
    expect(config).toContain('default_model:');
    expect(config).toContain('policies:');
  });

  it('does not overwrite an existing user config', () => {
    const fakeHome = mkdtempSync(join(tmpdir(), 'mossbase-home-'));
    tempDirs.push(fakeHome);
    const userConfigPath = join(fakeHome, '.mossbase', 'config.yaml');
    vi.spyOn(core, 'getUserConfigPath').mockReturnValue(userConfigPath);

    mkdirSync(join(fakeHome, '.mossbase'), { recursive: true });
    writeFileSync(userConfigPath, 'name: my-shared\n', 'utf8');

    expect(seedUserCommonConfig()).toBe(false);
    expect(readFileSync(userConfigPath, 'utf8')).toBe('name: my-shared\n');
  });
});
