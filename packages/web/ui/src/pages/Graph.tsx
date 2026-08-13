import cytoscape, { type Core } from 'cytoscape';
import { RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getGraph, type GraphBundle, type GraphNodeData } from '@/api/vault';
import { MarkdownView } from '@/components/MarkdownView';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const LAYOUTS = ['cose', 'concentric', 'breadthfirst', 'circle', 'grid'] as const;

export function Graph() {
  const { t } = useTranslation(['graph', 'common']);
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);
  const [bundle, setBundle] = useState<GraphBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [layout, setLayout] = useState<(typeof LAYOUTS)[number]>('cose');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void getGraph()
      .then((b) => {
        if (cancelled) return;
        setBundle(b);
        setSelectedId(null);
        setLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  useEffect(() => {
    if (!bundle || !containerRef.current) return;
    const cy = cytoscape({
      container: containerRef.current,
      elements: [...bundle.nodes, ...bundle.edges],
      style: [
        {
          selector: 'node',
          style: {
            'background-color': 'data(color)',
            label: 'data(label)',
            color: '#0f172a',
            'font-size': 11,
            'text-valign': 'bottom',
            'text-margin-y': 4,
            'text-wrap': 'wrap',
            'text-max-width': '120px',
            width: 'data(size)',
            height: 'data(size)',
            'border-width': 1,
            'border-color': '#0f172a',
          },
        },
        {
          selector: 'node:selected',
          style: {
            'border-width': 3,
            'border-color': '#f59e0b',
          },
        },
        {
          selector: 'edge',
          style: {
            width: 1.5,
            'line-color': '#cbd5e1',
            'target-arrow-color': '#cbd5e1',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            'arrow-scale': 0.9,
          },
        },
        {
          selector: 'edge:selected',
          style: {
            'line-color': '#f59e0b',
            'target-arrow-color': '#f59e0b',
            width: 2.5,
          },
        },
        {
          selector: '.dim',
          style: { opacity: 0.15 },
        },
      ],
      layout: { name: 'cose', animate: false, padding: 30 },
      wheelSensitivity: 0.2,
    });
    cyRef.current = cy;

    cy.on('tap', 'node', (evt) => setSelectedId(evt.target.id()));
    cy.on('tap', (evt) => {
      if (evt.target === cy) setSelectedId(null);
    });

    const initial =
      bundle.nodes.find((n) => n.data.type === 'BigQuery Dataset')?.data.id ?? bundle.nodes[0]?.data.id ?? null;
    if (initial) setSelectedId(initial);

    return () => {
      cy.destroy();
      cyRef.current = null;
    };
  }, [bundle]);

  useEffect(() => {
    cyRef.current?.layout({ name: layout, animate: false, padding: 30 }).run();
  }, [layout, bundle]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.elements().removeClass('dim');
    const q = query.trim().toLowerCase();
    const type = typeFilter;
    if (!q && !type) return;
    cy.nodes().forEach((n) => {
      const d = n.data();
      const hay =
        `${d.label ?? ''} ${d.id} ${(d.tags ?? []).join(' ')}`.toLowerCase();
      const matchesQuery = !q || hay.includes(q);
      const matchesType = !type || d.type === type;
      n.toggleClass('dim', !(matchesQuery && matchesType));
    });
    cy.edges().forEach((edge) => {
      edge.toggleClass('dim', edge.source().hasClass('dim') || edge.target().hasClass('dim'));
    });
  }, [query, typeFilter, bundle]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.elements().unselect();
    if (!selectedId) return;
    const node = cy.getElementById(selectedId);
    if (node && node.nonempty()) {
      node.select();
      cy.animate({ center: { eles: node }, zoom: Math.max(cy.zoom(), 1.0) }, { duration: 200 });
    }
  }, [selectedId, bundle]);

  const nodeIndex = useMemo(() => {
    const m = new Map<string, GraphNodeData>();
    bundle?.nodes.forEach((n) => m.set(n.data.id, n.data));
    return m;
  }, [bundle]);

  const backlinks = useMemo(() => {
    const m = new Map<string, string[]>();
    bundle?.edges.forEach((e) => {
      const t = e.data.target;
      m.set(t, [...(m.get(t) ?? []), e.data.source]);
    });
    return m;
  }, [bundle]);

  const selected = selectedId ? nodeIndex.get(selectedId) : undefined;
  const selectedBacklinks = selectedId ? (backlinks.get(selectedId) ?? []) : [];

  const handleReset = useCallback(() => {
    cyRef.current?.fit(undefined, 30);
    setSelectedId(null);
  }, []);

  const openNode = useCallback((id: string) => {
    setSelectedId(id);
  }, []);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        {t('graph:loading')}
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
        <span>{t('graph:error')}</span>
        <span className="font-mono text-xs">{error}</span>
        <Button variant="outline" size="sm" onClick={() => setReloadKey((k) => k + 1)}>
          {t('graph:retry')}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-border px-4 py-2.5">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{t('graph:title')}</span>
          {bundle && (
            <span className="text-xs">
              {t('graph:nodes', { count: bundle.nodes.length })} · {t('graph:edges', { count: bundle.edges.length })}
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('graph:search')}
              className="h-8 w-56 pl-8 text-xs"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="h-8 rounded-md border border-input bg-transparent px-2 text-xs text-muted-foreground focus-visible:outline-none"
            aria-label={t('graph:allTypes')}
          >
            <option value="">{t('graph:allTypes')}</option>
            {bundle?.types.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
          <select
            value={layout}
            onChange={(e) => setLayout(e.target.value as (typeof LAYOUTS)[number])}
            className="h-8 rounded-md border border-input bg-transparent px-2 text-xs text-muted-foreground focus-visible:outline-none"
            aria-label={t('graph:layout.label')}
          >
            {LAYOUTS.map((l) => (
              <option key={l} value={l}>
                {t(`graph:layout.${l}`)}
              </option>
            ))}
          </select>
          <Button variant="outline" size="sm" onClick={handleReset} className="h-8 text-xs">
            {t('graph:reset')}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => setReloadKey((k) => k + 1)}
            title={t('common:refresh')}
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <div ref={containerRef} className="h-full min-w-0 flex-1 bg-background" />
        <aside className="w-[340px] shrink-0 overflow-y-auto border-l border-border bg-card/40">
          {selected ? (
            <NodeDetail
              data={selected}
              body={bundle?.bodies[selected.id] ?? ''}
              backlinks={selectedBacklinks}
              nodeIndex={nodeIndex}
              onOpenNode={openNode}
            />
          ) : (
            <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
              {t('graph:empty')}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function NodeDetail({
  data,
  body,
  backlinks,
  nodeIndex,
  onOpenNode,
}: {
  data: GraphNodeData;
  body: string;
  backlinks: string[];
  nodeIndex: Map<string, GraphNodeData>;
  onOpenNode: (id: string) => void;
}) {
  const { t } = useTranslation('graph');
  return (
    <article className="p-4">
      <div className="flex items-center gap-2">
        <span
          className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium text-white"
          style={{ backgroundColor: data.color }}
        >
          {data.type}
        </span>
        <span className="truncate font-mono text-[11px] text-muted-foreground">{data.id}</span>
      </div>
      <h2 className="mt-2 text-base font-semibold leading-snug">{data.label}</h2>

      <dl className="mt-3 space-y-2 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">{t('description')}</dt>
          <dd className="mt-0.5">{data.description || '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('resource')}</dt>
          <dd className="mt-0.5">
            {data.resource ? (
              <a href={data.resource} target="_blank" rel="noreferrer" className="break-all text-primary hover:underline">
                {data.resource}
              </a>
            ) : (
              '—'
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('tags')}</dt>
          <dd className="mt-1 flex flex-wrap gap-1">
            {data.tags.length > 0 ? (
              data.tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="text-[11px] font-normal">
                  {tag}
                </Badge>
              ))
            ) : (
              <span>—</span>
            )}
          </dd>
        </div>
      </dl>

      {body && (
        <>
          <hr className="my-3 border-border" />
          <div className="moss-prose max-w-none">
            <MarkdownView content={body} />
          </div>
        </>
      )}

      {backlinks.length > 0 && (
        <section className="mt-4">
          <h3 className="text-xs font-medium text-muted-foreground">{t('citedBy')}</h3>
          <ul className="mt-1.5 space-y-1">
            {backlinks.map((src) => (
              <li key={src}>
                <button
                  onClick={() => onOpenNode(src)}
                  className="text-sm text-primary hover:underline"
                >
                  {nodeIndex.get(src)?.label ?? src}
                </button>
                <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">({src})</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
