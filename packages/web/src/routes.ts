import { readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderGraphHtml, MossbaseError } from '@mossbase/core';
import type { VaultData } from './data.js';
import { renderError } from './render/error.js';
import { renderHome } from './render/home.js';
import { renderLint } from './render/lint.js';
import { renderPage } from './render/page.js';

export interface WebResponse {
  status: number;
  contentType: string;
  body: string;
  headers?: Record<string, string>;
}

const HTML_CSP = "default-src 'none'; style-src 'self'";
const GRAPH_CSP = "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'unsafe-inline'";

const ASSETS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'assets');
const ASSETS: Record<string, string> = {
  'app.css': 'text/css; charset=utf-8',
};

function html(body: string, csp = HTML_CSP, status = 200): WebResponse {
  return {
    status,
    contentType: 'text/html; charset=utf-8',
    body,
    headers: { 'content-security-policy': csp },
  };
}

function json(value: unknown): WebResponse {
  return { status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(value) };
}

/** Validate a /pages/ URL segment → vault-relative path, or null if unsafe. */
export function safePagePath(raw: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const normalized = posix.normalize(decoded.replace(/\\/g, '/'));
  if (
    normalized.startsWith('/') ||
    normalized === '..' ||
    normalized.startsWith('../') ||
    normalized.includes('/../') ||
    !normalized.endsWith('.md')
  ) {
    return null;
  }
  return normalized;
}

export function createRouter(data: VaultData): (method: string, rawUrl: string) => Promise<WebResponse> {
  return async (method, rawUrl) => {
    const pathname = new URL(rawUrl, 'http://localhost').pathname;
    if (method !== 'GET') {
      return html(renderError(405, 'Method not allowed'), HTML_CSP, 405);
    }
    try {
      if (pathname === '/' || pathname === '/index.html') {
        const [pages, report] = await Promise.all([data.listPages(), data.lintReport()]);
        return html(renderHome(data.vaultName(), pages, report));
      }
      if (pathname.startsWith('/pages/')) {
        const pagePath = safePagePath(pathname.slice('/pages/'.length));
        if (!pagePath) return html(renderError(400, 'Invalid page path'), HTML_CSP, 400);
        try {
          const doc = await data.readPage(pagePath);
          const known = new Set(await data.listPages());
          return html(renderPage(pagePath, doc, known));
        } catch {
          return html(renderError(404, `Page not found: ${pagePath}`), HTML_CSP, 404);
        }
      }
      if (pathname === '/graph') {
        return html(renderGraphHtml({ bundleRoot: data.vaultRoot, bundleName: data.vaultName() }), GRAPH_CSP);
      }
      if (pathname === '/lint') {
        return html(renderLint(await data.lintReport()));
      }
      if (pathname === '/api/pages') {
        return json(await data.listPages());
      }
      if (pathname.startsWith('/api/pages/')) {
        const pagePath = safePagePath(pathname.slice('/api/pages/'.length));
        if (!pagePath) {
          return { status: 400, contentType: 'application/json; charset=utf-8', body: JSON.stringify({ error: 'Invalid page path' }) };
        }
        try {
          const doc = await data.readPage(pagePath);
          return json({ path: pagePath, frontmatter: doc.frontmatter, body: doc.body });
        } catch {
          return { status: 404, contentType: 'application/json; charset=utf-8', body: JSON.stringify({ error: 'Not found' }) };
        }
      }
      if (pathname === '/api/graph') {
        return json(data.graph());
      }
      if (pathname === '/api/lint') {
        return json(await data.lintReport());
      }
      if (pathname.startsWith('/assets/')) {
        const name = pathname.slice('/assets/'.length);
        const contentType = ASSETS[name];
        if (!contentType) return html(renderError(404, 'Not found'), HTML_CSP, 404);
        return { status: 200, contentType, body: readFileSync(join(ASSETS_DIR, name), 'utf8') };
      }
      return html(renderError(404, 'Not found'), HTML_CSP, 404);
    } catch (error) {
      const message = error instanceof MossbaseError ? `${error.code}: ${error.message}` : 'Internal server error';
      return html(renderError(500, message), HTML_CSP, 500);
    }
  };
}
