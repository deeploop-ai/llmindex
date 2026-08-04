import { parseHTML } from 'linkedom';
import { Readability } from '@mozilla/readability';
import TurndownService from 'turndown';
import { MossbaseError } from '../errors.js';

const USER_AGENT =
  'mossbase/0.1 (+https://github.com/deeploop-ai/mossbase)';
const MAX_MARKDOWN_BYTES = 40 * 1024;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 30_000;

export interface FetchResult {
  url: string;
  title?: string;
  mime: string;
  text: string;
  links: string[];
}

function assertHttpUrl(url: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new MossbaseError('FETCH_ERROR', `Invalid URL: ${url}`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new MossbaseError('FETCH_ERROR', `Only http/https URLs are allowed: ${url}`);
  }
  return parsed;
}

function truncateUtf8(text: string, maxBytes: number): string {
  const encoded = Buffer.from(text, 'utf8');
  if (encoded.length <= maxBytes) {
    return text;
  }
  // A byte-level cut can split a multi-byte UTF-8 sequence, which decodes to
  // trailing U+FFFD replacement chars — strip them so downstream encoding
  // checks don't flag the truncation point as corruption.
  const cut = encoded
    .subarray(0, maxBytes)
    .toString('utf8')
    .replace(/�+$/, '');
  return `${cut}\n\n[...truncated...]`;
}

async function readTextWithLimit(
  response: Response,
  maxBytes: number,
): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) {
    return truncateUtf8(await response.text(), maxBytes);
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  let streamDone = false;

  while (!streamDone) {
    const { done, value } = await reader.read();
    if (done) {
      streamDone = true;
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      const overflow = total - maxBytes;
      chunks.push(value.subarray(0, value.byteLength - overflow));
      truncated = true;
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }

  // Same split-sequence guard as truncateUtf8 when the stream was cut mid-character.
  const text = Buffer.concat(chunks)
    .toString('utf8')
    .replace(/�+$/, '');
  return truncated ? truncateUtf8(text, maxBytes) : text;
}

function extractLinks(html: string, baseUrl: string): string[] {
  const { document } = parseHTML(html);
  const seen = new Set<string>();
  const links: string[] = [];

  for (const anchor of document.querySelectorAll('a[href]')) {
    const href = anchor.getAttribute('href')?.trim();
    if (!href) {
      continue;
    }
    let absolute: string;
    try {
      absolute = new URL(href, baseUrl).toString();
    } catch {
      continue;
    }
    const protocol = new URL(absolute).protocol;
    if (!['http:', 'https:'].includes(protocol)) {
      continue;
    }
    if (seen.has(absolute)) {
      continue;
    }
    seen.add(absolute);
    links.push(absolute);
  }

  return links;
}

function htmlToMarkdown(html: string): { title?: string; text: string } {
  const { document } = parseHTML(html);
  const article = new Readability(document).parse();
  const turndown = new TurndownService({ headingStyle: 'atx' });
  const title = article?.title ?? document.querySelector('title')?.textContent?.trim();
  const content = article?.content ?? html;
  const text = turndown.turndown(content);
  return { title: title || undefined, text };
}

export async function fetchUrl(url: string, init?: RequestInit): Promise<FetchResult> {
  const parsed = assertHttpUrl(url);
  const response = await fetch(parsed.toString(), {
    ...init,
    headers: {
      Accept: 'text/html,text/markdown,text/plain,*/*;q=0.5',
      'User-Agent': USER_AGENT,
      ...init?.headers,
    },
    redirect: 'follow',
    signal: init?.signal ?? AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new MossbaseError(
      'FETCH_ERROR',
      `HTTP ${response.status} fetching ${parsed.toString()}`,
    );
  }

  const finalUrl = response.url || parsed.toString();
  assertHttpUrl(finalUrl);

  const contentType = response.headers.get('content-type') ?? '';
  const lowerType = contentType.toLowerCase();

  if (lowerType.includes('text/markdown') || finalUrl.endsWith('.md')) {
    const text = truncateUtf8(
      await readTextWithLimit(response, MAX_RESPONSE_BYTES),
      MAX_MARKDOWN_BYTES,
    );
    return {
      url: finalUrl,
      mime: 'text/markdown',
      text,
      links: [],
    };
  }

  if (lowerType.includes('text/plain')) {
    const text = truncateUtf8(
      await readTextWithLimit(response, MAX_RESPONSE_BYTES),
      MAX_MARKDOWN_BYTES,
    );
    return {
      url: finalUrl,
      mime: 'text/plain',
      text,
      links: [],
    };
  }

  if (!lowerType.includes('text/html')) {
    throw new MossbaseError(
      'FETCH_ERROR',
      `Unsupported content-type: ${contentType || 'unknown'}`,
    );
  }

  const html = await readTextWithLimit(response, MAX_RESPONSE_BYTES);
  const links = extractLinks(html, finalUrl);
  const { title, text } = htmlToMarkdown(html);

  return {
    url: finalUrl,
    title,
    mime: 'text/markdown',
    text: truncateUtf8(text, MAX_MARKDOWN_BYTES),
    links,
  };
}
