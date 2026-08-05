import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createRouter } from './routes.js';
import { createVaultData, type VaultData } from './data.js';

export interface VaultServerOptions {
  vaultRoot: string;
}

/**
 * Start an HTTP server exposing the vault API and the built SPA UI.
 * Requires the frontend to be built (`pnpm nx build @mossbase/web`).
 */
export function createVaultServer(opts: VaultServerOptions): Server {
  const data: VaultData = createVaultData(opts.vaultRoot);
  const router = createRouter(data);

  return createServer((req, res) => {
    router
      .handle(req.method ?? 'GET', req.url ?? '/', req, res)
      .catch(() => {
        if (!res.headersSent) {
          res.writeHead(500, {
            'content-type': 'application/json; charset=utf-8',
          });
        }
        res.end();
      });
  });
}

export function listenVaultServer(
  server: Server,
  port = 4100,
  host = '127.0.0.1',
): Promise<{ port: number; url: string }> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const address = server.address() as AddressInfo;
      resolve({
        port: address.port,
        url: `http://${host}:${address.port}/`,
      });
    });
  });
}
