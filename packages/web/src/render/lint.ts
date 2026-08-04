import type { LintReport } from '@mossbase/core';
import { escapeHtml } from './escape.js';
import { layout } from './layout.js';

const SEVERITIES = ['error', 'warning', 'info'] as const;

export function renderLint(report: LintReport): string {
  const sections = SEVERITIES.map((severity) => {
    const issues = report.issues.filter((i) => i.severity === severity);
    if (issues.length === 0) return '';
    const rows = issues.map((issue) => {
      const link = issue.path
        ? `<a href="/pages/${issue.path.split('/').map(encodeURIComponent).join('/')}">${escapeHtml(issue.path)}</a>`
        : '';
      return `<tr><td>${escapeHtml(issue.code)}</td><td>${link}</td><td>${escapeHtml(issue.message)}</td></tr>`;
    }).join('');
    return `<section><h2>${severity}s (${issues.length})</h2><table>${rows}</table></section>`;
  }).join('\n');

  const coverage = report.provenance_coverage;
  return layout('Lint report', `
<h1>Lint report</h1>
<p class="stats">health score <strong>${report.health_score}</strong> · ${report.page_count} pages ·
provenance ${coverage.with_sources}/${coverage.total_pages}</p>
${sections || '<p>No issues.</p>'}`);
}
