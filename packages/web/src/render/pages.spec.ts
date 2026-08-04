import { describe, expect, it } from 'vitest';
import { layout } from './layout.js';
import { renderHome } from './home.js';
import { renderPage } from './page.js';
import { renderLint } from './lint.js';
import { renderError } from './error.js';
import type { LintReport } from '@mossbase/core';

const report: LintReport = {
  health_score: 87,
  page_count: 2,
  summary: { errors: 1, warnings: 2, info: 0 },
  issues: [
    { severity: 'error', code: 'DANGLING_LINK', path: 'topics/foo.md', message: 'missing target' },
    { severity: 'warning', code: 'ORPHAN_PAGE', path: 'topics/bar.md', message: 'no inbound links' },
  ],
  provenance_coverage: {
    total_pages: 2,
    with_sources: 1,
    with_verified_at: 0,
    sources_pct: 50,
    verified_at_pct: 0,
  },
  generated_at: '2026-08-04T00:00:00Z',
};

describe('layout', () => {
  it('wraps content with nav and stylesheet, escapes title', () => {
    const html = layout('<b>x</b>', '<p>hi</p>');
    expect(html).toContain('/assets/app.css');
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/graph"');
    expect(html).toContain('href="/lint"');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).toContain('<p>hi</p>');
  });
});

describe('renderHome', () => {
  it('lists pages grouped by directory with health score', () => {
    const html = renderHome('My Vault', ['topics/foo.md', 'notes/bar.md'], report);
    expect(html).toContain('My Vault');
    expect(html).toContain('87');
    expect(html).toContain('href="/pages/topics/foo.md"');
    expect(html).toContain('topics');
  });
});

describe('renderPage', () => {
  it('renders frontmatter table and markdown body, escaping values', () => {
    const doc = {
      frontmatter: { type: 'Note', title: '<i>T</i>', description: '', tags: ['a'], timestamp: '', sources: [] },
      body: '# Hello\n\n[link](other.md)',
    };
    const html = renderPage('topics/foo.md', doc as never, new Set(['topics/foo.md']));
    expect(html).toContain('&lt;i&gt;T&lt;/i&gt;');
    expect(html).toContain('<h1>Hello</h1>');
    expect(html).toContain('class="dangling"');
  });

  it('falls back to path when title is empty', () => {
    const doc = {
      frontmatter: { type: 'Note', title: '', description: '', tags: [], timestamp: '', sources: [] },
      body: 'body',
    };
    const html = renderPage('topics/empty-title.md', doc as never, new Set(['topics/empty-title.md']));
    expect(html).toContain('<title>topics/empty-title.md</title>');
    expect(html).toContain('<h1>topics/empty-title.md</h1>');
  });
});

describe('renderLint', () => {
  it('groups issues by severity and links paths', () => {
    const html = renderLint(report);
    expect(html).toContain('DANGLING_LINK');
    expect(html).toContain('href="/pages/topics/foo.md"');
    expect(html).toContain('ORPHAN_PAGE');
  });
});

describe('renderError', () => {
  it('renders status and escaped message', () => {
    const html = renderError(404, 'not <found>');
    expect(html).toContain('404');
    expect(html).toContain('not &lt;found&gt;');
  });
});
