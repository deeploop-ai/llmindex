import { resolveLink } from '@mossbase/core';
import { escapeHtml } from './escape.js';

function renderInline(escaped: string, currentPath: string, knownPages?: ReadonlySet<string>): string {
  // Inline code first, protect spans from further processing.
  const codeSpans: string[] = [];
  let out = escaped.replace(/`([^`]+)`/g, (_m, code: string) => {
    codeSpans.push(`<code>${code}</code>`);
    return `\0${codeSpans.length - 1}\0`;
  });

  out = out
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');

  // Images: alt placeholder only (no <img>, no file-serving attack surface).
  out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt: string) => `<span class="img-placeholder">[image: ${alt}]</span>`);

  // Links.
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (m, text: string, rawHref: string) => {
    const href = rawHref.trim();
    if (/^https?:\/\//i.test(href)) {
      return `<a href="${href}" rel="noopener noreferrer">${text}</a>`;
    }
    if (href.startsWith('#')) {
      return `<a href="${href}">${text}</a>`;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
      return text; // disallowed scheme: strip link, keep text
    }
    let resolved: string;
    try {
      resolved = resolveLink(currentPath, href);
    } catch {
      return text;
    }
    const encoded = resolved.split('/').map(encodeURIComponent).join('/');
    const dangling = knownPages && !knownPages.has(resolved) ? ' class="dangling"' : '';
    return `<a href="/pages/${encoded}"${dangling}>${text}</a>`;
  });

  return out.replace(/\0(\d+)\0/g, (_m, i: string) => codeSpans[Number(i)] ?? '');
}

function renderTable(lines: string[]): string | null {
  const rows = lines.map((l) => l.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
  const [headRow, separator, ...bodyRows] = rows;
  if (!headRow || !separator || !separator.every((c) => /^:?-{3,}:?$/.test(c))) return null;
  const head = headRow.map((c) => `<th>${c}</th>`).join('');
  const body = bodyRows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

export function renderMarkdown(body: string, currentPath: string, knownPages?: ReadonlySet<string>): string {
  const escaped = escapeHtml(body);
  // Split on fenced code blocks: walk lines, toggling fence state.
  const out: string[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let inFence = false;
  let fenceBuf: string[] = [];

  const flushPara = () => {
    if (para.length > 0) {
      out.push(`<p>${renderInline(para.join(' '), currentPath, knownPages)}</p>`);
      para = [];
    }
  };
  const flushList = () => {
    if (list) {
      const tag = list.ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${list.items.map((i) => `<li>${renderInline(i, currentPath, knownPages)}</li>`).join('')}</${tag}>`);
      list = null;
    }
  };

  const lines = escaped.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line === undefined) continue;
    if (line.trimStart().startsWith('```')) {
      if (inFence) {
        out.push(`<pre><code>${fenceBuf.join('\n')}</code></pre>`);
        fenceBuf = [];
        inFence = false;
      } else {
        flushPara();
        flushList();
        inFence = true;
      }
      continue;
    }
    if (inFence) {
      fenceBuf.push(line);
      continue;
    }
    if (line.trim() === '') {
      flushPara();
      flushList();
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1]?.length;
      const title = heading[2];
      if (level && title !== undefined) {
        flushPara();
        flushList();
        out.push(`<h${level}>${renderInline(title, currentPath, knownPages)}</h${level}>`);
      }
      continue;
    }
    const ul = /^\s*[-*]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+\.\s+(.*)$/.exec(line);
    const listMatch = ul ?? ol;
    if (listMatch) {
      const ordered = !ul;
      const item = listMatch[1];
      if (item !== undefined) {
        if (!list || list.ordered !== ordered) {
          flushList();
          list = { ordered, items: [] };
        }
        list.items.push(item);
      }
      continue;
    }
    if (line.startsWith('|')) {
      flushPara();
      flushList();
      const tableLines: string[] = [];
      while (i < lines.length) {
        const tableLine = lines[i];
        if (tableLine === undefined || !tableLine.startsWith('|')) break;
        tableLines.push(tableLine);
        i++;
      }
      i--;
      const table = renderTable(tableLines.map((l) => renderInline(l, currentPath, knownPages)));
      out.push(table ?? tableLines.map((l) => `<p>${l}</p>`).join(''));
      continue;
    }
    para.push(line);
  }
  flushPara();
  flushList();
  if (inFence) {
    out.push(`<pre><code>${fenceBuf.join('\n')}</code></pre>`);
  }
  return out.join('\n');
}
