import { lazy, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';

interface MarkdownViewProps {
  content: string;
  currentPath?: string;
  onNavigate?: (path: string) => void;
  className?: string;
}

/** Render a markdown string to React nodes (headings, lists, tables, code,
 *  KaTeX, mermaid, links, wikilinks). No raw HTML is ever emitted. */
export function MarkdownView({ content, currentPath, onNavigate, className }: MarkdownViewProps) {
  const navigate = useNavigate();
  const blocks = useMemo(() => parseBlocks(content), [content]);
  const go = (path: string) => {
    if (onNavigate) {
      onNavigate(path);
    } else {
      navigate(`/pages/${encodePath(path)}`);
    }
  };
  return (
    <div className={`moss-prose ${className ?? ''}`}>
      {blocks.map((block, i) => (
        <Block key={i} block={block} go={go} currentPath={currentPath} />
      ))}
    </div>
  );
}

function encodePath(path: string): string {
  return path.split('/').map((s) => encodeURIComponent(s)).join('/');
}

type Block =
  | { kind: 'h1' | 'h2' | 'h3' | 'h4'; text: string }
  | { kind: 'p'; text: string }
  | { kind: 'ul' | 'ol'; items: string[][] }
  | { kind: 'quote'; text: string }
  | { kind: 'code'; lang: string; text: string }
  | { kind: 'math'; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] }
  | { kind: 'hr' };

function parseBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === '') {
      i++;
      continue;
    }

    // fenced code / mermaid / math
    const fence = line.match(/^```(.*)$/);
    if (fence) {
      const lang = fence[1].trim();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      i++; // closing fence
      if (lang === 'math' || lang.startsWith('math ')) {
        blocks.push({ kind: 'math', text: buf.join('\n') });
      } else {
        blocks.push({ kind: 'code', lang, text: buf.join('\n') });
      }
      continue;
    }

    // math block \[ ... \]
    if (/^\s*\\\[/.test(line)) {
      const buf: string[] = [line.replace(/^\s*\\\[\s*/, '')];
      i++;
      while (i < lines.length && !/\\\]/.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      buf.push((lines[i] ?? '').replace(/\\\]\s*$/, ''));
      i++;
      blocks.push({ kind: 'math', text: buf.join('\n') });
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const kind = level === 1 ? 'h1' : level === 2 ? 'h2' : level === 3 ? 'h3' : 'h4';
      blocks.push({ kind, text: heading[2] ?? '' });
      i++;
      continue;
    }

    if (/^---+$/.test(line.trim()) || /^\*\*\*+$/.test(line.trim())) {
      blocks.push({ kind: 'hr' });
      i++;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const buf: string[] = [line.replace(/^>\s?/, '')];
      i++;
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ kind: 'quote', text: buf.join('\n') });
      continue;
    }

    // lists
    if (/^[-*+]\s+/.test(line) || /^\d+[.)]\s+/.test(line)) {
      const ordered = /^\d+[.)]\s+/.test(line);
      const items: string[][] = [];
      const pattern = ordered ? /^(\d+)[.)]\s+(.*)$/ : /^[-*+]\s+(.*)$/;
      while (i < lines.length) {
        const m = lines[i].match(pattern);
        if (!m) break;
        const content = m[2] ?? '';
        const sub: string[] = [content];
        i++;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i])) {
          sub.push(lines[i].trim());
          i++;
        }
        items.push(sub);
      }
      blocks.push({ kind: ordered ? 'ol' : 'ul', items });
      continue;
    }

    // table
    if (i + 1 < lines.length && line.includes('|') && /^\s*\|?[\s:-]+\|/.test(lines[i + 1])) {
      const parseRow = (l: string) =>
        l
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const header = parseRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|')) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      blocks.push({ kind: 'table', header, rows });
      continue;
    }

    // paragraph: gather consecutive text lines
    const buf: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^```/.test(lines[i]) &&
      !/^#{1,4}\s/.test(lines[i]) &&
      !/^>\s?/.test(lines[i]) &&
      !/^[-*+]\s+/.test(lines[i]) &&
      !/^\d+[.)]\s+/.test(lines[i]) &&
      !/^---+$/.test(lines[i].trim())
    ) {
      buf.push(lines[i]);
      i++;
    }
    blocks.push({ kind: 'p', text: buf.join(' ') });
  }
  return blocks;
}

function Block({ block, go, currentPath }: { block: Block; go: (p: string) => void; currentPath?: string }) {
  switch (block.kind) {
    case 'h1':
      return <h1>{renderInline(block.text, go, currentPath)}</h1>;
    case 'h2':
      return <h2>{renderInline(block.text, go, currentPath)}</h2>;
    case 'h3':
      return <h3>{renderInline(block.text, go, currentPath)}</h3>;
    case 'h4':
      return <h4>{renderInline(block.text, go, currentPath)}</h4>;
    case 'p':
      return <p>{renderInline(block.text, go, currentPath)}</p>;
    case 'quote':
      return <blockquote>{renderInline(block.text, go, currentPath)}</blockquote>;
    case 'hr':
      return <hr />;
    case 'code':
      return <CodeBlock lang={block.lang} text={block.text} />;
    case 'math':
      return <MathBlock text={block.text} />;
    case 'table':
      return (
        <div className="overflow-x-auto">
          <table>
            <thead>
              <tr>
                {block.header.map((h, i) => (
                  <th key={i}>{renderInline(h, go, currentPath)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci}>{renderInline(cell, go, currentPath)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'ul':
    case 'ol':
      return (
        <ListBlock kind={block.kind} items={block.items} go={go} currentPath={currentPath} />
      );
  }
}

function ListBlock({
  kind,
  items,
  go,
  currentPath,
}: {
  kind: 'ul' | 'ol';
  items: string[][];
  go: (p: string) => void;
  currentPath?: string;
}) {
  const Tag = kind === 'ul' ? 'ul' : 'ol';
  return (
    <Tag>
      {items.map((item, i) => (
        <li key={i}>
          {renderInline(item[0], go, currentPath)}
          {item.length > 1 && (
            <ul className="mt-1 list-disc pl-4">
              {item.slice(1).map((sub, j) => (
                <li key={j}>{renderInline(sub, go, currentPath)}</li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </Tag>
  );
}

function CodeBlock({ lang, text }: { lang: string; text: string }) {
  if (lang === 'mermaid' || lang === 'mmd') {
    return <MermaidBlock text={text} />;
  }
  return (
    <pre>
      <code>{text}</code>
    </pre>
  );
}

function MermaidBlock({ text }: { text: string }) {
  return <MermaidLazy text={text} />;
}

function MermaidLazy({ text }: { text: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void import('mermaid').then(async (mod) => {
      if (cancelled) return;
      const mermaid = mod.default;
      try {
        mermaid.initialize({ startOnLoad: false, theme: document.documentElement.classList.contains('dark') ? 'dark' : 'default' });
        const id = `mmd-${Math.random().toString(36).slice(2, 10)}`;
        const { svg } = await mermaid.render(id, text);
        if (!cancelled) setSvg(svg);
      } catch {
        if (!cancelled) setFailed(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [text]);
  if (failed) {
    return (
      <pre>
        <code>{text}</code>
      </pre>
    );
  }
  if (svg === null) {
    return <div className="animate-pulse rounded-lg bg-muted p-6 text-xs text-muted-foreground">mermaid…</div>;
  }
  return <div dangerouslySetInnerHTML={{ __html: svg }} />;
}

function MathBlock({ text }: { text: string }) {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    void import('katex').then((mod) => {
      try {
        const rendered = mod.default.renderToString(text, { displayMode: true, throwOnError: false });
        setHtml(rendered);
      } catch {
        setHtml(null);
      }
    });
  }, [text]);
  if (html === null) {
    return <div className="overflow-x-auto text-muted-foreground">{text}</div>;
  }
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Inline tokenizer: bold, italic, strike, code, katex, links, wikilinks. */
function renderInline(text: string, go: (p: string) => void, currentPath?: string): React.ReactNode {
  return <InlineRenderer text={text} go={go} currentPath={currentPath} />;
}

interface InlineToken {
  type: 'text' | 'bold' | 'italic' | 'strike' | 'code' | 'math' | 'link' | 'wiki' | 'image';
  text?: string;
  href?: string;
}

const TOKEN_RE =
  /(\*\*([^*]+)\*\*)|(~~([^~]+)~~)|(\*([^*\n]+)\*)|(`([^`]+)`)|(\\\(([^\\]+)\\\))|(!\[([^\]]*)\]\(([^)]+)\))|(\[([^\]]+)\]\(([^)]+)\))|(\[\[([^\]|]+)(?:\|([^\]]+))?\]\])/g;

function tokenize(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN_RE)) {
    if (match.index! > last) {
      tokens.push({ type: 'text', text: text.slice(last, match.index) });
    }
    const [, , boldText, , strikeText, , italicText, , codeText, , mathText, , imgAlt, imgSrc, , linkText, linkHref, , wikiTarget, wikiAlias] = match;
    if (boldText !== undefined) {
      tokens.push({ type: 'bold', text: boldText });
    } else if (strikeText !== undefined) {
      tokens.push({ type: 'strike', text: strikeText });
    } else if (italicText !== undefined) {
      tokens.push({ type: 'italic', text: italicText });
    } else if (codeText !== undefined) {
      tokens.push({ type: 'code', text: codeText });
    } else if (mathText !== undefined) {
      tokens.push({ type: 'math', text: mathText });
    } else if (imgSrc !== undefined) {
      tokens.push({ type: 'image', text: imgAlt, href: imgSrc });
    } else if (linkHref !== undefined) {
      tokens.push({ type: 'link', text: linkText, href: linkHref });
    } else if (wikiTarget !== undefined) {
      tokens.push({ type: 'wiki', text: wikiAlias ?? wikiTarget, href: wikiTarget });
    }
    last = match.index! + match[0].length;
  }
  if (last < text.length) {
    tokens.push({ type: 'text', text: text.slice(last) });
  }
  return tokens;
}

function isSafeUrl(href: string): boolean {
  const trimmed = href.trim();
  if (/^(https?:|mailto:)/i.test(trimmed) || trimmed.startsWith('#') || trimmed.startsWith('/')) {
    return true;
  }
  // relative markdown page links
  if (/^[\w./-]+$/.test(trimmed)) {
    return true;
  }
  return false;
}

function InlineRenderer({ text, go, currentPath }: { text: string; go: (p: string) => void; currentPath?: string }) {
  const tokens = tokenize(text);
  return (
    <>
      {tokens.map((token, i) => {
        switch (token.type) {
          case 'text':
            return <span key={i}>{token.text}</span>;
          case 'bold':
            return <strong key={i}>{token.text}</strong>;
          case 'italic':
            return <em key={i}>{token.text}</em>;
          case 'strike':
            return <s key={i}>{token.text}</s>;
          case 'code':
            return <code key={i}>{token.text}</code>;
          case 'math':
            return <InlineMath key={i} text={token.text ?? ''} />;
          case 'link':
            return token.href && isSafeUrl(token.href) ? (
              <a key={i} href={token.href} target={/^https?:/i.test(token.href) ? '_blank' : undefined} rel="noreferrer">
                {token.text}
              </a>
            ) : (
              <span key={i}>{token.text}</span>
            );
          case 'image':
            return (
              <span key={i} className="img-placeholder">
                {token.text ? `[image: ${token.text}]` : '[image]'}
              </span>
            );
          case 'wiki': {
            const target = normalizeWikiTarget(token.href ?? '');
            if (!target) {
              return <span key={i}>{token.text}</span>;
            }
            return (
              <a
                key={i}
                href={`#/pages/${encodePath(target)}`}
                className={target === currentPath ? 'font-semibold' : ''}
                onClick={(e) => {
                  e.preventDefault();
                  go(target);
                }}
              >
                {token.text}
              </a>
            );
          }
        }
      })}
    </>
  );
}

function normalizeWikiTarget(target: string): string {
  let t = target.trim();
  if (t.startsWith('./')) t = t.slice(2);
  if (t.startsWith('../')) {
    t = t.replace(/^\.\.\//, '');
  }
  if (!t.endsWith('.md')) t = `${t}.md`;
  if (t.includes(' ')) {
    t = t.replace(/\s+/g, '-').toLowerCase();
  }
  return t;
}

const InlineMath = lazy(() =>
  import('katex').then((mod) => ({
    default: function InlineMathComp({ text }: { text: string }) {
      try {
        const html = mod.default.renderToString(text, { throwOnError: false });
        return <span dangerouslySetInnerHTML={{ __html: html }} />;
      } catch {
        return <span>${text}</span>;
      }
    },
  })),
);

export function stripFrontmatter(content: string): string {
  const trimmed = content.trimStart();
  if (!trimmed.startsWith('---')) return content;
  const end = trimmed.indexOf('\n---', 3);
  if (end < 0) return content;
  return trimmed.slice(end + 4);
}

export function looksLikeYamlLine(line: string): boolean {
  return /^[a-zA-Z0-9_-]+:\s*/.test(line.trim());
}
