import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initVaultFromSchemaPack } from './schema-pack.js';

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
