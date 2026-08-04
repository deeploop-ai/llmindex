import type { OKFDocument } from '@mossbase/core';
import { escapeHtml } from './escape.js';
import { layout } from './layout.js';
import { renderMarkdown } from './markdown.js';

function formatFrontmatterValue(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === 'object' && item !== null ? JSON.stringify(item) : String(item))).join(', ');
  }
  return String(value ?? '');
}

export function renderPage(path: string, doc: OKFDocument, knownPages: ReadonlySet<string>): string {
  const title = doc.frontmatter.title || path;
  const rows = Object.entries(doc.frontmatter)
    .map(([key, value]) => {
      const rendered = formatFrontmatterValue(value);
      return `<tr><th>${escapeHtml(key)}</th><td>${escapeHtml(rendered)}</td></tr>`;
    })
    .join('');

  return layout(String(title), `
<p class="breadcrumb"><a href="/">← all pages</a></p>
<h1>${escapeHtml(String(title))}</h1>
<table class="frontmatter">${rows}</table>
<article>
${renderMarkdown(doc.body, path, knownPages)}
</article>`);
}
