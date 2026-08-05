import { FileText, FolderClosed, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { listPages } from '@/api/vault';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { dirOf, titleFromPath } from '@/lib/utils';

interface Group {
  dir: string;
  pages: string[];
}

export function Pages() {
  const { t } = useTranslation(['pages', 'common']);
  const navigate = useNavigate();
  const [pages, setPages] = useState<string[] | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    void listPages().then(setPages).catch(() => setPages([]));
  }, []);

  const groups = useMemo<Group[]>(() => {
    const list = (pages ?? []).filter((p) =>
      query ? p.toLowerCase().includes(query.toLowerCase()) : true,
    );
    const map = new Map<string, string[]>();
    for (const p of list) {
      const dir = dirOf(p);
      if (!map.has(dir)) map.set(dir, []);
      map.get(dir)!.push(p);
    }
    const order = (d: string) => {
      const rank = ['', 'index', 'topics', 'references', 'notes'].indexOf(d);
      return rank === -1 ? 99 : rank;
    };
    return [...map.entries()]
      .sort((a, b) => order(a[0]) - order(b[0]) || a[0].localeCompare(b[0]))
      .map(([dir, pageList]) => ({ dir, pages: pageList.sort() }));
  }, [pages, query]);

  return (
    <div className="mx-auto h-full max-w-4xl px-8 py-8">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold tracking-tight">{t('title')}</h1>
        {pages !== null && (
          <span className="text-xs text-muted-foreground">
            {t('count', { count: pages.length })}
          </span>
        )}
      </div>

      <div className="relative mt-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('searchPlaceholder')}
          className="pl-9"
        />
      </div>

      <div className="mt-5 space-y-5 pb-8">
        {pages === null ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        ) : groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          groups.map((group) => (
            <section key={group.dir}>
              <h2 className="flex items-center gap-1.5 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <FolderClosed className="h-3.5 w-3.5" />
                {group.dir || t('dirs.index')}
                <span className="font-normal">({group.pages.length})</span>
              </h2>
              <div className="mt-1.5 overflow-hidden rounded-xl border border-border bg-card">
                {group.pages.map((path, i) => (
                  <button
                    key={path}
                    onClick={() => navigate(`/pages/${encodePath(path)}`)}
                    className={`group flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-accent ${i > 0 ? 'border-t border-border/60' : ''}`}
                  >
                    <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="truncate text-sm">{titleFromPath(path)}</span>
                    <span className="ml-auto truncate font-mono text-[11px] text-muted-foreground/70">
                      {path}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}

function encodePath(path: string): string {
  return path.split('/').map((s) => encodeURIComponent(s)).join('/');
}
