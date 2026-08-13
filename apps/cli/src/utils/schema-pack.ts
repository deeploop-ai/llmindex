import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getUserConfigPath,
  MossbaseError,
  resolveSchemaPacksRoot as resolveCoreSchemaPacksRoot,
} from '@mossbase/core';

export type SchemaPackName = 'research' | 'personal' | 'data-catalog';

const TOKEN_PATTERN = /\{\{(name|description|date)\}\}/g;

export function resolveSchemaPacksRoot(): string {
  const besideCliBundle = join(
    dirname(fileURLToPath(import.meta.url)),
    'schema-packs',
  );
  if (existsSync(besideCliBundle)) {
    return besideCliBundle;
  }

  return resolveCoreSchemaPacksRoot();
}

export function initVaultFromSchemaPack(
  targetPath: string,
  pack: SchemaPackName,
  vars: { name: string; description: string },
): void {
  if (existsSync(join(targetPath, '.mossbase', 'config.yaml'))) {
    throw new MossbaseError(
      'VAULT_NOT_FOUND',
      `Vault already exists at ${targetPath}`,
    );
  }

  const sourceRoot = join(resolveSchemaPacksRoot(), pack);
  if (!existsSync(sourceRoot)) {
    throw new MossbaseError(
      'VAULT_NOT_FOUND',
      `Schema pack "${pack}" not found at ${sourceRoot}`,
    );
  }

  const replacements = {
    name: vars.name,
    description: vars.description,
    date: new Date().toISOString().slice(0, 10),
  };

  copyTemplateDir(sourceRoot, targetPath, replacements);
}

function copyTemplateDir(
  sourceRoot: string,
  targetRoot: string,
  replacements: Record<string, string>,
): void {
  mkdirSync(targetRoot, { recursive: true });

  for (const entry of readdirSync(sourceRoot)) {
    const sourcePath = join(sourceRoot, entry);
    const targetPath = join(targetRoot, entry);
    const stats = statSync(sourcePath);

    if (stats.isDirectory()) {
      copyTemplateDir(sourcePath, targetPath, replacements);
      continue;
    }

    if (entry === '.gitkeep') {
      continue;
    }

    const raw = readFileSync(sourcePath, 'utf8');
    const rendered = raw.replace(TOKEN_PATTERN, (_, key: string) => {
      return replacements[key] ?? '';
    });
    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, rendered, 'utf8');
  }
}

/**
 * Seed the shared user config at `~/.mossbase/config.yaml` with the common
 * defaults from `schema-packs/common/`. Common config lives only at the user
 * level; per-vault `config.yaml` holds only vault-specific settings.
 *
 * Returns `true` when the config file was newly written.
 */
export function seedUserCommonConfig(): boolean {
  const targetPath = getUserConfigPath();
  if (existsSync(targetPath)) {
    return false;
  }

  const sourcePath = join(resolveSchemaPacksRoot(), 'common', 'config.yaml');
  if (!existsSync(sourcePath)) {
    return false;
  }

  mkdirSync(dirname(targetPath), { recursive: true });
  writeFileSync(targetPath, readFileSync(sourcePath, 'utf8'), 'utf8');
  return true;
}

export function copySchemaPackForBundle(sourceRoot: string, destRoot: string): void {
  cpSync(sourceRoot, destRoot, { recursive: true });
}
