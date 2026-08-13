import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { z } from 'zod';
import { getVaultRegistryPath } from './user-paths.js';

export const vaultRegistrySchema = z.object({
  /** Absolute path of the default vault. */
  default: z.string().optional(),
  vaults: z
    .array(
      z.object({
        path: z.string(),
        name: z.string().optional(),
        registered_at: z.string().optional(),
      }),
    )
    .default([]),
});

export type VaultRegistry = z.infer<typeof vaultRegistrySchema>;
export type VaultRecord = VaultRegistry['vaults'][number];

/** `~/.mossbase/vaults.yaml` — the registry of vaults known to this user. */
export function loadVaultRegistry(): VaultRegistry {
  const registryPath = getVaultRegistryPath();
  if (!existsSync(registryPath)) {
    return { vaults: [] };
  }
  const raw = parseYaml(readFileSync(registryPath, 'utf8')) as unknown;
  return vaultRegistrySchema.parse(raw ?? {});
}

export function saveVaultRegistry(registry: VaultRegistry): void {
  const registryPath = getVaultRegistryPath();
  mkdirSync(dirname(registryPath), { recursive: true });
  writeFileSync(registryPath, `${stringifyYaml(registry).trim()}\n`, 'utf8');
}

export interface RegisterVaultOptions {
  /** Display name (defaults to the directory basename). */
  name?: string;
  /** Force this vault to become the default. */
  setDefault?: boolean;
}

/** Register a vault path. The first registered vault becomes the default. */
export function registerVault(
  vaultPath: string,
  options: RegisterVaultOptions = {},
): VaultRegistry {
  const resolved = resolve(vaultPath);
  const registry = loadVaultRegistry();
  const existing = registry.vaults.find(
    (record) => resolve(record.path) === resolved,
  );

  if (existing) {
    if (options.name) {
      existing.name = options.name;
    }
  } else {
    registry.vaults.push({
      path: resolved,
      name: options.name,
      registered_at: new Date().toISOString(),
    });
  }

  if (options.setDefault === true) {
    registry.default = resolved;
  } else if (!registry.default) {
    registry.default = resolved;
  }

  saveVaultRegistry(registry);
  return registry;
}

export function unregisterVault(vaultPath: string): VaultRegistry {
  const resolved = resolve(vaultPath);
  const registry = loadVaultRegistry();
  registry.vaults = registry.vaults.filter(
    (record) => resolve(record.path) !== resolved,
  );
  if (registry.default && resolve(registry.default) === resolved) {
    registry.default = registry.vaults[0]?.path;
  }
  saveVaultRegistry(registry);
  return registry;
}

/** Set the default vault, registering the path first if needed. */
export function setDefaultVault(vaultPath: string): VaultRegistry {
  const resolved = resolve(vaultPath);
  const registry = loadVaultRegistry();
  if (!registry.vaults.some((record) => resolve(record.path) === resolved)) {
    registry.vaults.push({
      path: resolved,
      registered_at: new Date().toISOString(),
    });
  }
  registry.default = resolved;
  saveVaultRegistry(registry);
  return registry;
}

export function listRegisteredVaults(): VaultRecord[] {
  return loadVaultRegistry().vaults;
}

/** Resolved path of the registered default vault, if any. */
export function getRegisteredDefaultVault(): string | undefined {
  const registry = loadVaultRegistry();
  return registry.default ? resolve(registry.default) : undefined;
}
