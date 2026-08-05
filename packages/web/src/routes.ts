import {
  MossbaseError,
  OKFValidationError,
  type OKFDocument,
} from '@mossbase/core';
import { createWriteStream, existsSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import type { VaultData } from './data.js';
import { startSse } from './sse.js';

const APP_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self' blob:; worker-src 'self' blob:; font-src 'self' data:";
const GRAPH_CSP =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' https:; img-src 'self' data:; connect-src 'self' https: http:; font-src 'self' data: https: http:";

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const UI_DIR = join(pkgRoot, 'dist', 'ui');
const INDEX_HTML = join(UI_DIR, 'index.html');

const MAX_JSON_BODY = 2 * 1024 * 1024;
const MAX_UPLOAD = 512 * 1024 * 1024;

export interface Router {
  handle(
    method: string,
    rawUrl: string,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void>;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(payload);
}

function sendText(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}

function sendHtml(
  res: ServerResponse,
  status: number,
  body: string,
  csp: string,
): void {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': csp,
    'cache-control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(
  req: IncomingMessage,
  maxBytes = MAX_JSON_BODY,
): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > maxBytes) {
      throw new Error('Request body too large');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return undefined;
  }
  return JSON.parse(raw) as unknown;
}

function jsonBody(body: unknown): Record<string, unknown> {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  return {};
}

function stringField(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new MossbaseError(
      'INVALID_ARGUMENT',
      `Field "${key}" must be a non-empty string`,
    );
  }
  return value;
}

function booleanField(body: Record<string, unknown>, key: string): boolean {
  const value = body[key];
  if (value === undefined) {
    return false;
  }
  if (typeof value !== 'boolean') {
    throw new MossbaseError(
      'INVALID_ARGUMENT',
      `Field "${key}" must be a boolean`,
    );
  }
  return value;
}

/** Validate a page path from a URL segment → vault-relative path, or null. */
export function safePagePath(raw: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const normalized = decoded.replace(/\\/g, '/');
  if (
    normalized.startsWith('/') ||
    normalized === '..' ||
    normalized.startsWith('../') ||
    normalized.includes('/../') ||
    normalized.includes('..\\') ||
    !normalized.endsWith('.md')
  ) {
    return null;
  }
  return normalized;
}

function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'upload';
  const cleaned = base
    .replace(/[^a-zA-Z0-9._\-\u00a0-\uffff]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 200)
    .trim();
  return cleaned || 'upload';
}

function errorStatus(error: unknown): number {
  if (error instanceof OKFValidationError) {
    return 400;
  }
  if (error instanceof MossbaseError) {
    switch (error.code) {
      case 'VAULT_NOT_FOUND':
        return 404;
      case 'VAULT_BUSY':
        return 409;
      case 'INVALID_ARGUMENT':
      case 'OKF_DOCUMENT_ERROR':
      case 'POLICY_VIOLATION':
        return 400;
      default:
        return 500;
    }
  }
  return 500;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function serveUiFile(
  res: ServerResponse,
  relativePath: string,
): boolean {
  if (!existsSync(INDEX_HTML)) {
    sendText(
      res,
      404,
      'Frontend not built. Run `pnpm nx build @mossbase/web` first.',
    );
    return true;
  }
  let filePath = join(UI_DIR, relativePath);
  try {
    if (!statSync(filePath).isFile()) {
      throw new Error('not a file');
    }
  } catch {
    // SPA fallback for hash routes and unknown paths.
    filePath = INDEX_HTML;
  }
  const ext = filePath.slice(filePath.lastIndexOf('.') + 1).toLowerCase();
  const contentTypes: Record<string, string> = {
    html: 'text/html; charset=utf-8',
    js: 'text/javascript; charset=utf-8',
    css: 'text/css; charset=utf-8',
    svg: 'image/svg+xml',
    png: 'image/png',
    ico: 'image/x-icon',
    json: 'application/json; charset=utf-8',
    map: 'application/json; charset=utf-8',
    woff2: 'font/woff2',
    txt: 'text/plain; charset=utf-8',
  };
  const contentType =
    contentTypes[ext] ?? 'application/octet-stream';
  const body = readFileSync(filePath);
  res.writeHead(200, {
    'content-type': contentType,
    'content-security-policy': APP_CSP,
    'cache-control': ext === 'html' ? 'no-store' : 'public, max-age=31536000, immutable',
  });
  res.end(body);
  return true;
}

export function createRouter(data: VaultData): Router {
  async function handleStream(
    method: string,
    pathname: string,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<boolean> {
    const isStreamRoute =
      (method === 'POST' && pathname === '/api/query') ||
      (method === 'POST' && pathname === '/api/ingest') ||
      (method === 'POST' && pathname === '/api/ingest/upload') ||
      (method === 'POST' && pathname === '/api/lint/run');
    if (!isStreamRoute) {
      return false;
    }
    const abort = new AbortController();
    const sink = startSse(req, res, abort);
    if (!sink) {
      return true;
    }
    if (method === 'POST' && pathname === '/api/query') {
      try {
        const body = jsonBody(await readJsonBody(req));
        const question = stringField(body, 'question');
        await data.runQuery(
          { question, save: booleanField(body, 'save'), abortSignal: abort.signal },
          sink,
        );
      } catch (error) {
        sink.send('error', { message: errorMessage(error) });
        sink.send('done', {});
      } finally {
        sink.close();
      }
      return true;
    }
    if (method === 'POST' && pathname === '/api/ingest') {
      try {
        const body = jsonBody(await readJsonBody(req));
        await data.runIngest(
          {
            source: stringField(body, 'source'),
            kind: (body.kind as 'file' | 'web' | 'github' | 'auto') ?? 'auto',
            noDraft: body.noDraft === true,
            extract: body.extract as boolean | 'auto' | undefined,
            skipTuning: body.skipTuning === true,
            crawl: body.crawl as
              | { maxPages?: number; allowedHosts?: string[] }
              | undefined,
            emphasis: typeof body.emphasis === 'string' ? body.emphasis : undefined,
            abortSignal: abort.signal,
          },
          sink,
        );
      } catch (error) {
        sink.send('error', { message: errorMessage(error) });
        sink.send('done', {});
      } finally {
        sink.close();
      }
      return true;
    }
    if (method === 'POST' && pathname === '/api/ingest/upload') {
      try {
        const filename = sanitizeFilename(url.searchParams.get('filename') ?? 'upload');
        const rawDir = join(data.vaultRoot, 'sources', 'raw');
        await import('node:fs').then((fs) =>
          fs.promises.mkdir(rawDir, { recursive: true }),
        );
        const target = join(rawDir, filename);
        sink.send('file_start', { name: filename });
        let size = 0;
        const writeStream = createWriteStream(target);
        req.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_UPLOAD) {
            writeStream.destroy(new Error('Upload too large'));
          }
        });
        await pipeline(req, writeStream);
        sink.send('file_done', { name: filename });
        const extractRaw = url.searchParams.get('extract');
        const extract =
          extractRaw === 'false'
            ? false
            : extractRaw === 'true'
              ? true
              : 'auto';
        await data.runIngest(
          {
            source: target,
            kind: 'file',
            noDraft: url.searchParams.get('noDraft') === 'true',
            extract,
            abortSignal: abort.signal,
          },
          sink,
        );
      } catch (error) {
        sink.send('error', { message: errorMessage(error) });
        sink.send('done', {});
      } finally {
        sink.close();
      }
      return true;
    }
    if (method === 'POST' && pathname === '/api/lint/run') {
      try {
        const body = jsonBody(await readJsonBody(req));
        await data.runDeepLint({ fix: body.fix === true }, sink);
      } catch (error) {
        sink.send('error', { message: errorMessage(error) });
        sink.send('done', {});
      } finally {
        sink.close();
      }
      return true;
    }    return false;
  }

  return {
    async handle(method, rawUrl, req, res) {
      let url: URL;
      try {
        url = new URL(rawUrl, 'http://localhost');
      } catch {
        sendJson(res, 400, { error: 'Bad request' });
        return;
      }
      const pathname = url.pathname;

      try {
        if (await handleStream(method, pathname, url, req, res)) {
          return;
        }

        // ---- Static UI (SPA) ----
        if (method === 'GET') {
          if (
            pathname === '/' ||
            pathname === '/index.html' ||
            pathname.startsWith('/assets/') ||
            pathname.startsWith('/favicon')
          ) {
            serveUiFile(
              res,
              pathname === '/' ? 'index.html' : pathname.slice(1),
            );
            return;
          }
          if (!pathname.startsWith('/api/')) {
            // SPA fallback: unknown paths render the app shell.
            serveUiFile(res, 'index.html');
            return;
          }
        }

        // ---- JSON API ----
        if (pathname === '/api/meta' && method === 'GET') {
          sendJson(res, 200, data.meta());
          return;
        }
        if (pathname === '/api/config' && method === 'GET') {
          sendJson(res, 200, data.config());
          return;
        }
        if (pathname === '/api/config' && method === 'PATCH') {
          const patch = jsonBody(await readJsonBody(req));
          sendJson(res, 200, data.patchConfig(patch));
          return;
        }
        if (pathname === '/api/pages' && method === 'GET') {
          sendJson(res, 200, await data.listPages());
          return;
        }
        if (pathname.startsWith('/api/pages/') && method === 'GET') {
          const pagePath = safePagePath(pathname.slice('/api/pages/'.length));
          if (!pagePath) {
            sendJson(res, 400, { error: 'Invalid page path' });
            return;
          }
          const doc = await data.readPage(pagePath);
          sendJson(res, 200, { path: pagePath, ...doc } as OKFDocument & {
            path: string;
          });
          return;
        }
        if (pathname.startsWith('/api/page/links/') && method === 'GET') {
          const pagePath = safePagePath(pathname.slice('/api/page/links/'.length));
          if (!pagePath) {
            sendJson(res, 400, { error: 'Invalid page path' });
            return;
          }
          sendJson(res, 200, await data.pageLinks(pagePath));
          return;
        }
        if (pathname.startsWith('/api/page/') && method === 'PUT') {
          const pagePath = safePagePath(pathname.slice('/api/page/'.length));
          if (!pagePath) {
            sendJson(res, 400, { error: 'Invalid page path' });
            return;
          }
          const body = jsonBody(await readJsonBody(req));
          const content = stringField(body, 'content');
          const doc = await data.writePage(pagePath, content);
          sendJson(res, 200, { path: pagePath, ...doc });
          return;
        }
        if (pathname.startsWith('/api/page/') && method === 'DELETE') {
          const pagePath = safePagePath(pathname.slice('/api/page/'.length));
          if (!pagePath) {
            sendJson(res, 400, { error: 'Invalid page path' });
            return;
          }
          await data.deletePage(pagePath);
          sendJson(res, 200, { ok: true, path: pagePath });
          return;
        }
        if (pathname === '/api/graph' && method === 'GET') {
          sendJson(res, 200, data.graph());
          return;
        }
        if (pathname === '/api/graph/html' && method === 'GET') {
          sendHtml(res, 200, data.graphHtml(), GRAPH_CSP);
          return;
        }
        if (pathname === '/api/lint' && method === 'GET') {
          sendJson(res, 200, await data.lintReport());
          return;
        }
        if (pathname === '/api/log' && method === 'GET') {
          const limit = Number(url.searchParams.get('limit') ?? '30');
          sendJson(
            res,
            200,
            await data.logLines(Number.isInteger(limit) ? limit : 30),
          );
          return;
        }
        if (pathname === '/api/docs' && method === 'GET') {
          sendJson(res, 200, await data.docs());
          return;
        }
        if (pathname === '/api/status' && method === 'GET') {
          sendJson(res, 200, await data.gitStatus());
          return;
        }
        if (pathname === '/api/draft/approve' && method === 'POST') {
          const branch = await data.approveDraft();
          sendJson(res, 200, { ok: true, branch });
          return;
        }
        if (pathname === '/api/draft/reject' && method === 'POST') {
          const body = jsonBody(await readJsonBody(req));
          const branch =
            typeof body.branch === 'string' ? body.branch : undefined;
          const rejected = await data.rejectDraft(branch);
          sendJson(res, 200, { ok: true, branch: rejected });
          return;
        }

        sendJson(res, 404, {
          error: `Not found: ${method} ${pathname}`,
        });
      } catch (error) {
        sendJson(res, errorStatus(error), {
          error: errorMessage(error),
          code: error instanceof MossbaseError ? error.code : undefined,
        });
      }
    },
  };
}
