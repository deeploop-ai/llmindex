import type { LintReport } from '@mossbase/core';
import { escapeHtml } from './escape.js';
import { layout } from './layout.js';

export function renderHome(vaultName: string, pages: string[], report: LintReport): string {
  const groups = new Map<string, string[]>();
  for (const page of pages.slice().sort()) {
    const dir = page.includes('/') ? page.slice(0, page.lastIndexOf('/')) : '(root)';
    const list = groups.get(dir) ?? [];
    list.push(page);
    groups.set(dir, list);
  }
  const sections = [...groups.entries()].map(([dir, items]) => {
    const links = items
      .map((p) => `<li><a href="/pages/${p.split('/').map(encodeURIComponent).join('/')}">${escapeHtml(p)}</a></li>`)
      .join('');
    return `<section><h2>${escapeHtml(dir)}</h2><ul>${links}</ul></section>`;
  }).join('\n');

  return layout(`${vaultName} — Mossbase`, `
<h1>${escapeHtml(vaultName)}</h1>
<p class="stats">${pages.length} pages · health score <strong>${report.health_score}</strong>
(${report.summary.errors} errors / ${report.summary.warnings} warnings)</p>
${sections}`);
}
