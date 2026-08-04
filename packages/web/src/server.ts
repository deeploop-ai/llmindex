import { createServer, type Server } from 'node:http';
import { createVaultData } from './data.js';
import { createRouter } from './routes.js';

export interface VaultServerOptions {
  vaultRoot: string;
}

/** Create a read-only vault browsing server (not yet listening). */
export function createVaultServer(opts: VaultServerOptions): Server {
  const router = createRouter(createVaultData(opts.vaultRoot));
  return createServer((req, res) => {
    router(req.method ?? 'GET', req.url ?? '/')
      .then(({ status, contentType, body, headers }) => {
        res.writeHead(status, { 'content-type': contentType, ...headers });
        res.end(body);
      })
      .catch(() => {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Internal server error');
      });
  });
}
