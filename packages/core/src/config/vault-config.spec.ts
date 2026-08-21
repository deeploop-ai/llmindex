import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createDefaultVaultConfig,
  ensureUserConfigExists,
  loadVaultConfig,
} from './vault-config.js';
import * as userPaths from './user-paths.js';

const tempDirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function writeYaml(path: string, content: string): void {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content, 'utf8');
}

describe('loadVaultConfig', () => {
  it('merges user defaults under vault-specific settings', () => {
    const vaultRoot = mkdtempSync(join(tmpdir(), 'mossbase-vault-config-'));
    tempDirs.push(vaultRoot);

    const userConfigPath = join(vaultRoot, 'user-config.yaml');
    writeYaml(
      userConfigPath,
      [
        'agent:',
        '  default_model:',
        '    provider: openai',
        '    model: gpt-4o',
        '    base_url: https://api.example.com/v1',
        '  lightweight_model:',
        '    provider: openai',
        '    model: gpt-4o-mini',
      ].join('\n'),
    );

    writeYaml(
      join(vaultRoot, '.mossbase', 'config.yaml'),
      [
        'name: project-vault',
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

    vi.spyOn(userPaths, 'getUserConfigPath').mockReturnValue(userConfigPath);

    const config = loadVaultConfig(vaultRoot);
    expect(config.name).toBe('project-vault');
    expect(config.agent.default_model.provider).toBe('anthropic');
    expect(config.agent.default_model.model).toBe('claude-sonnet-4-6');
  });

  it('falls back to user config when vault config is missing', () => {
    const vaultRoot = mkdtempSync(join(tmpdir(), 'mossbase-vault-config-'));
    tempDirs.push(vaultRoot);

    const userConfigPath = join(vaultRoot, 'user-config.yaml');
    writeYaml(
      userConfigPath,
      [
        'name: shared-defaults',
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

    vi.spyOn(userPaths, 'getUserConfigPath').mockReturnValue(userConfigPath);

    const config = loadVaultConfig(vaultRoot);
    expect(config.name).toBe('shared-defaults');
  });
});

describe('compile / assets config', () => {
  it('fills compile and assets defaults in the default vault config', () => {
    const config = createDefaultVaultConfig();

    expect(config.compile.extract.max_pages).toBe(500);
    expect(config.compile.extract.ocr).toBe('auto');
    expect(config.compile.ingest.skip_tuning).toBe('after_first');
    expect(config.compile.ingest.max_steps).toBe(80);
    expect(config.compile.ingest.max_span_chars).toBe(40_000);
    expect(config.compile.ingest.max_spans).toBeNull();
    expect(config.compile.ingest.max_tokens).toBeNull();
    expect(config.compile.ingest.structure_stop_pages).toBe(40);
    expect(config.compile.ingest.page_window).toBe(10);
    expect(config.compile.images.vision_model).toBeNull();
    expect(config.compile.images.max_describe).toBe(20);
    expect(config.compile.index.mode).toBe('auto');
    expect(config.assets.max_bytes_per_file).toBe(8_388_608);
    expect(config.assets.gitignore_binaries).toBe(true);
  });

  it('merges vault-level compile overrides over the defaults', () => {
    const vaultRoot = mkdtempSync(join(tmpdir(), 'mossbase-vault-config-'));
    tempDirs.push(vaultRoot);

    writeYaml(
      join(vaultRoot, '.mossbase', 'config.yaml'),
      [
        'name: project-vault',
        'okf_version: "0.1"',
        'compile:',
        '  ingest:',
        '    page_window: 5',
        '    max_tokens: 100000',
        '  images:',
        '    vision_model:',
        '      provider: anthropic',
        '      model: claude-sonnet-4-6',
      ].join('\n'),
    );

    vi.spyOn(userPaths, 'getUserConfigPath').mockReturnValue(
      join(vaultRoot, 'missing-user-config.yaml'),
    );

    const config = loadVaultConfig(vaultRoot);
    expect(config.compile.ingest.page_window).toBe(5);
    expect(config.compile.ingest.max_tokens).toBe(100_000);
    expect(config.compile.ingest.max_steps).toBe(80);
    expect(config.compile.images.vision_model?.model).toBe('claude-sonnet-4-6');
    expect(config.compile.extract.max_pages).toBe(500);
  });
});

describe('ensureUserConfigExists', () => {
  it('creates ~/.mossbase/config.yaml from the common template when missing', () => {
    const fakeHome = mkdtempSync(join(tmpdir(), 'mossbase-home-'));
    tempDirs.push(fakeHome);
    const userConfigPath = join(fakeHome, '.mossbase', 'config.yaml');
    vi.spyOn(userPaths, 'getUserConfigPath').mockReturnValue(userConfigPath);

    expect(ensureUserConfigExists()).toBe(true);
    const config = readFileSync(userConfigPath, 'utf8');
    expect(config).toContain('agent:');
    expect(config).toContain('default_model:');
    expect(config).toContain('policies:');
  });

  it('does not overwrite an existing user config', () => {
    const fakeHome = mkdtempSync(join(tmpdir(), 'mossbase-home-'));
    tempDirs.push(fakeHome);
    const userConfigPath = join(fakeHome, '.mossbase', 'config.yaml');
    vi.spyOn(userPaths, 'getUserConfigPath').mockReturnValue(userConfigPath);

    mkdirSync(join(fakeHome, '.mossbase'), { recursive: true });
    writeFileSync(userConfigPath, 'name: my-shared\n', 'utf8');

    expect(ensureUserConfigExists()).toBe(false);
    expect(readFileSync(userConfigPath, 'utf8')).toBe('name: my-shared\n');
  });
});
