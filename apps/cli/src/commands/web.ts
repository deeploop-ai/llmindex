import { defineCommand } from 'citty';
import { consola } from 'consola';
import type { AddressInfo } from 'node:net';
import open from 'open';
import { createVaultServer } from '@mossbase/web';
import { resolveVaultRoot } from '../utils/vault.js';
import { negativeFlag } from '../utils/flags.js';

export const webCommand = defineCommand({
  meta: {
    name: 'web',
    description: 'Start the web UI for the vault (browse, query, ingest)',
  },
  args: {
    port: {
      type: 'string',
      alias: 'p',
      description: 'Port to listen on (default: 4100)',
      default: '4100',
    },
    vault: {
      type: 'string',
      alias: 'C',
      description: 'Vault root path',
    },
    noOpen: {
      type: 'boolean',
      alias: 'no-open',
      description: 'Do not open the browser automatically',
      default: false,
    },
  },
  async run({ args }) {
    const vaultRoot = resolveVaultRoot(args);
    const port = Number.parseInt(args.port, 10);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      throw new Error(`Invalid port: ${args.port}`);
    }

    const server = createVaultServer({ vaultRoot });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    });
    const address = server.address() as AddressInfo;
    const url = `http://127.0.0.1:${address.port}/`;
    consola.success(`Vault web UI for ${vaultRoot}`);
    consola.info(`Listening on ${url} (read-only, Ctrl+C to stop)`);
    if (!negativeFlag(args, 'noOpen', 'open')) {
      await open(url);
    }
  },
});
