import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface MarkdownViewProps {
  content: string;
  currentPath?: string;
  onNavigate?: (path: string) => void;
  className?: string;
}

function encodePath(path: string): string {
  return path
    .split('/')
    .map((s) => encodeURIComponent(s))
    .join('/');
}

function decodePagePath(href: string): string | null {
  const m = href.match(/^#\/pages\/(.+)$/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

function preprocessMarkdown(src: string): string {
  let out = src;

  // [[target|alias]] or [[target]] → [alias](#/pages/encoded.md)
  out = out.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, alias?: string) => {
    const label = alias ?? target;
    const encoded = encodePath(target.trim());
    return `[${label}](#/pages/${encoded})`;
  });

  // Block math: \[...\] → code block with lang="math"
  out = out.replace(/\\\[[\s\S]*?\\\]/g, (match) => {
    const inner = match.slice(2, -2).trim();
    return `\n\`\`\`math\n${inner}\n\`\`\`\n`;
  });

  return out;
}

/** Render a markdown string to React nodes using react-markdown. */
export function MarkdownView({ content, currentPath, onNavigate, className }: MarkdownViewProps) {
  const navigate = useNavigate();
  const go = (path: string) => {
    if (onNavigate) {
      onNavigate(path);
    } else {
      navigate(`/pages/${encodePath(path)}`);
    }
  };

  const processed = useMemo(() => preprocessMarkdown(content), [content]);

  return (
    <div className={`moss-prose ${className ?? ''}`}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre(props) {
            const child = props.children;
            const className =
              child && typeof child === 'object' && 'props' in child
                ? (child.props as { className?: string }).className ?? ''
                : '';
            const lang = className.replace(/^language-/, '').trim();
            const text =
              child && typeof child === 'object' && 'props' in child
                ? String((child.props as { children?: unknown }).children ?? '').replace(/\n$/, '')
                : '';

            if (lang === 'math' || lang.startsWith('math ')) {
              return <MathBlock text={text} />;
            }
            if (lang === 'mermaid' || lang === 'mmd') {
              return <MermaidBlock text={text} />;
            }
            return <pre {...props} />;
          },
          code(props) {
            const { className, children, ...rest } = props;
            return (
              <code className={className} {...rest}>
                {children}
              </code>
            );
          },
          a(props) {
            const { href, children, ...rest } = props;
            const target = href ? decodePagePath(href) : null;
            if (target) {
              return (
                <a
                  href={href}
                  className={target === currentPath ? 'font-semibold' : ''}
                  onClick={(e) => {
                    e.preventDefault();
                    go(target);
                  }}
                  {...rest}
                >
                  {children}
                </a>
              );
            }
            const isExternal = /^https?:/i.test(href ?? '');
            return (
              <a href={href} target={isExternal ? '_blank' : undefined} rel={isExternal ? 'noreferrer' : undefined} {...rest}>
                {children}
              </a>
            );
          },
          img(props) {
            const { alt } = props;
            return (
              <span className="img-placeholder">{alt ? `[image: ${alt}]` : '[image]'}</span>
            );
          },
        }}
      >
        {processed}
      </Markdown>
    </div>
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
        mermaid.initialize({
          startOnLoad: false,
          theme: document.documentElement.classList.contains('dark') ? 'dark' : 'default',
        });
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
    return (
      <div className="animate-pulse rounded-lg bg-muted p-6 text-xs text-muted-foreground">
        mermaid…
      </div>
    );
  }
  return <div dangerouslySetInnerHTML={{ __html: svg }} />;
}

function MathBlock({ text }: { text: string }) {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    void import('katex').then((mod) => {
      try {
        const rendered = mod.default.renderToString(text, {
          displayMode: true,
          throwOnError: false,
        });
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
