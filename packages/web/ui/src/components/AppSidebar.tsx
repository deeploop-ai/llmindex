import { BookOpen, GitBranch, Home, Library, Settings, Sparkles, AlertTriangle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { getMeta, listPages } from '@/api/vault';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { to: '/', icon: Home, key: 'nav.home', end: true },
  { to: '/pages', icon: Library, key: 'nav.pages' },
  { to: '/graph', icon: GitBranch, key: 'nav.graph' },
  { to: '/ingest', icon: Sparkles, key: 'nav.ingest' },
  { to: '/lint', icon: AlertTriangle, key: 'nav.lint' },
  { to: '/settings', icon: Settings, key: 'nav.settings' },
];

export function AppSidebar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [vaultName, setVaultName] = useState<string>('Mossbase');
  const [pageCount, setPageCount] = useState<number | null>(null);

  useEffect(() => {
    void getMeta().then((meta) => setVaultName(meta.name)).catch(() => {});
    void listPages()
      .then((pages) => setPageCount(pages.length))
      .catch(() => {});
  }, []);

  return (
    <aside className="flex w-[236px] shrink-0 flex-col border-r border-border bg-card/50 backdrop-blur-xl">
      <button
        onClick={() => navigate('/')}
        className="flex items-center gap-2.5 px-4 py-4 text-left"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
          <BookOpen className="h-4 w-4" />
        </span>
        <span className="flex flex-col leading-tight">
          <span className="text-sm font-semibold">{vaultName}</span>
          <span className="text-[11px] text-muted-foreground">
            {pageCount === null ? '…' : t('nav.pageCount', { count: pageCount })}
          </span>
        </span>
      </button>

      <nav className="flex flex-col gap-0.5 px-2.5">
        {NAV_ITEMS.map(({ to, icon: Icon, key, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
                isActive && 'bg-accent font-medium text-accent-foreground',
              )
            }
          >
            <Icon className="h-4 w-4" />
            {t(key)}
          </NavLink>
        ))}
      </nav>

      <div className="mt-auto px-4 py-3">
        <div className="rounded-lg border border-border bg-card/60 px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
          {t('sidebar.tagline')}
        </div>
      </div>
    </aside>
  );
}
