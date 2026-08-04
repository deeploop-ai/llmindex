import { describe, expect, it } from 'vitest';
import { escapeHtml } from './escape.js';
import { renderMarkdown } from './markdown.js';

describe('escapeHtml', () => {
  it('escapes html special chars', () => {
    expect(escapeHtml('<script>alert("1")</script>')).toBe(
      '&lt;script&gt;alert(&quot;1&quot;)&lt;/script&gt;',
    );
  });
});

describe('renderMarkdown', () => {
  it('renders headings, bold, italic, inline code', () => {
    const html = renderMarkdown('# Title\n\nSome **bold** and *em* and `code`.', 'a.md');
    expect(html).toContain('<h1>Title</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<em>em</em>');
    expect(html).toContain('<code>code</code>');
  });

  it('escapes raw html in body (XSS)', () => {
    const html = renderMarkdown('<script>alert(1)</script>', 'a.md');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('renders fenced code blocks with escaped content', () => {
    const html = renderMarkdown('```\n<b>x</b>\n```', 'a.md');
    expect(html).toContain('<pre><code>&lt;b&gt;x&lt;/b&gt;</code></pre>');
  });

  it('renders unordered and ordered lists', () => {
    const html = renderMarkdown('- one\n- two\n\n1. first\n2. second', 'a.md');
    expect(html).toContain('<ul><li>one</li><li>two</li></ul>');
    expect(html).toContain('<ol><li>first</li><li>second</li></ol>');
  });

  it('renders gfm tables', () => {
    const html = renderMarkdown('| a | b |\n|---|---|\n| 1 | 2 |', 'a.md');
    expect(html).toContain('<table>');
    expect(html).toContain('<th>a</th>');
    expect(html).toContain('<td>2</td>');
  });

  it('rewrites internal links to /pages/ via resolveLink', () => {
    const html = renderMarkdown('[see](../topics/foo.md)', 'notes/a.md');
    expect(html).toContain('<a href="/pages/topics/foo.md">see</a>');
  });

  it('marks dangling internal links', () => {
    const known = new Set(['topics/exists.md']);
    const html = renderMarkdown('[ok](topics/exists.md) [bad](topics/missing.md)', 'a.md', known);
    expect(html).toContain('<a href="/pages/topics/exists.md">ok</a>');
    expect(html).toContain('class="dangling"');
  });

  it('allows http/https links, strips javascript: scheme', () => {
    const html = renderMarkdown('[x](https://example.com) [y](javascript:alert(1))', 'a.md');
    expect(html).toContain('<a href="https://example.com" rel="noopener noreferrer">x</a>');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('y');
  });

  it('renders images as alt placeholder (no img tag)', () => {
    const html = renderMarkdown('![chart](chart.png)', 'a.md');
    expect(html).not.toContain('<img');
    expect(html).toContain('chart');
  });

  it('keeps anchor links', () => {
    const html = renderMarkdown('[jump](#sec)', 'a.md');
    expect(html).toContain('<a href="#sec">jump</a>');
  });
});
