import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { FsKnowledgeStore } from '../adapters/fs-store.js';
import { writeFileAtomic } from '../adapters/atomic-fs.js';
import type { VaultConfig } from '../config/vault-config.js';
import { getCurrentMutation } from '../engine/mutation.js';
import { MossbaseError } from '../errors.js';
import { resolveSchemaPacksRoot } from '../schema-pack/resolve-root.js';

const TOKEN_PATTERN = /\{\{(name|description|date)\}\}/g;
const PRESERVE_PREFIXES = ['sources/', '.mossbase/cache/'];

function shouldPreservePage(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, '/');
  return PRESERVE_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function copyWikiSkeleton(
  schemaPackRoot: string,
  vaultRoot: string,
  config: VaultConfig,
): void {
  const replacements = {
    name: config.name,
    description: config.description,
    date: new Date().toISOString().slice(0, 10),
  };

  function walk(sourceRoot: string, targetRoot: string): void {
    for (const entry of readdirSync(sourceRoot)) {
      const sourcePath = join(sourceRoot, entry);
      const targetPath = join(targetRoot, entry);
      const stats = statSync(sourcePath);

      if (stats.isDirectory()) {
        if (entry === 'sources') {
          continue;
        }
        mkdirSync(targetPath, { recursive: true });
        walk(sourcePath, targetPath);
        continue;
      }

      if (entry === '.gitkeep') {
        continue;
      }

      const relative = targetPath
        .slice(resolve(vaultRoot).length + 1)
        .replace(/\\/g, '/');
      if (relative === '.mossbase/config.yaml') {
        continue;
      }

      const raw = readFileSync(sourcePath, 'utf8');
      const rendered = raw.replace(TOKEN_PATTERN, (_, key: string) => {
        return replacements[key as keyof typeof replacements] ?? '';
      });
      mkdirSync(dirname(targetPath), { recursive: true });
      getCurrentMutation()?.snapshot(relative);
      writeFileAtomic(targetPath, rendered);
    }
  }

  walk(schemaPackRoot, vaultRoot);
}

/** Remove wiki pages and restore the schema-pack skeleton (sources/ untouched). */
export async function resetWikiContent(
  vaultRoot: string,
  config: VaultConfig,
  options: { schemaPacksRoot?: string } = {},
): Promise<{ pagesRemoved: number }> {
  const store = new FsKnowledgeStore(vaultRoot);
  const pages = await store.listPages();
  let pagesRemoved = 0;

  for (const page of pages) {
    if (shouldPreservePage(page)) {
      continue;
    }
    await store.deletePage(page);
    pagesRemoved += 1;
  }

  const schemaPackRoot = join(
    resolveSchemaPacksRoot(options.schemaPacksRoot),
    config.schema_pack,
  );
  if (!existsSync(schemaPackRoot)) {
    throw new MossbaseError(
      'VAULT_NOT_FOUND',
      `Schema pack "${config.schema_pack}" not found at ${schemaPackRoot}`,
    );
  }

  copyWikiSkeleton(schemaPackRoot, vaultRoot, config);

  for (const dirName of ['topics', 'references', 'notes', 'tables', 'data']) {
    const dirPath = join(vaultRoot, dirName);
    if (!existsSync(dirPath)) {
      continue;
    }
    pruneEmptyDirectories(dirPath);
  }

  return { pagesRemoved };
}

function pruneEmptyDirectories(dirPath: string): void {
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const childPath = join(dirPath, entry.name);
    pruneEmptyDirectories(childPath);
    if (readdirSync(childPath).length === 0) {
      rmSync(childPath, { recursive: true, force: true });
    }
  }
}
