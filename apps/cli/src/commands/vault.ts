import { defineCommand } from 'citty';
import { consola } from 'consola';
import { resolve } from 'pathe';
import { basename } from 'node:path';
import {
  getRegisteredDefaultVault,
  isVaultRoot,
  listRegisteredVaults,
  registerVault,
  setDefaultVault,
  unregisterVault,
} from '@mossbase/core';

function requireVaultPath(value: string | undefined): string {
  if (!value) {
    throw new Error('A vault path is required.');
  }
  return resolve(value);
}

function assertVaultRoot(path: string): void {
  if (!isVaultRoot(path)) {
    throw new Error(
      `No vault found at ${path} (expected .mossbase/config.yaml inside).`,
    );
  }
}

export const vaultCommand = defineCommand({
  meta: {
    name: 'vault',
    description: 'Manage registered vaults',
  },
  subCommands: {
    list: defineCommand({
      meta: {
        name: 'list',
        description: 'List registered vaults',
      },
      async run() {
        const vaults = listRegisteredVaults();
        if (vaults.length === 0) {
          consola.info(
            'No registered vaults. Create one with `mossbase init` or register with `mossbase vault add <path>`.',
          );
          return;
        }

        const defaultPath = getRegisteredDefaultVault();
        for (const record of vaults) {
          const isDefault =
            defaultPath !== undefined &&
            resolve(defaultPath) === resolve(record.path);
          consola.log(
            `${isDefault ? '*' : ' '} ${record.name ?? basename(record.path)}  ${record.path}`,
          );
        }
        consola.log('');
        consola.info('Marked with * is the default vault.');
        consola.info(
          'Change it with `mossbase vault set-default <path>`.',
        );
      },
    }),
    add: defineCommand({
      meta: {
        name: 'add',
        description: 'Register an existing vault',
      },
      args: {
        path: {
          type: 'positional',
          description: 'Vault root path',
          required: true,
        },
        name: {
          type: 'string',
          description: 'Display name (defaults to the directory basename)',
        },
      },
      async run({ args }) {
        const path = requireVaultPath(args.path);
        assertVaultRoot(path);
        registerVault(path, { name: args.name });
        consola.success(`Registered vault at ${path}`);
        consola.info('List vaults with `mossbase vault list`.');
      },
    }),
    remove: defineCommand({
      meta: {
        name: 'remove',
        description: 'Unregister a vault (does not delete files)',
      },
      args: {
        path: {
          type: 'positional',
          description: 'Vault root path',
          required: true,
        },
      },
      async run({ args }) {
        const path = requireVaultPath(args.path);
        const vaults = listRegisteredVaults();
        const record = vaults.find((v) => resolve(v.path) === path);
        if (!record) {
          consola.warn(`Vault is not registered: ${path}`);
          return;
        }
        unregisterVault(path);
        consola.success(`Unregistered vault ${record.name ?? path}`);
      },
    }),
    'set-default': defineCommand({
      meta: {
        name: 'set-default',
        description: 'Set the default vault',
      },
      args: {
        path: {
          type: 'positional',
          description: 'Vault root path',
          required: true,
        },
      },
      async run({ args }) {
        const path = requireVaultPath(args.path);
        assertVaultRoot(path);
        setDefaultVault(path);
        consola.success(`Default vault set to ${path}`);
      },
    }),
  },
});
