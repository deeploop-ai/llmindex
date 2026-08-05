import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  GitBranch,
  Library,
  MessageSquare,
  Sparkles,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { getLintReport, getLog, getMeta, listPages, type VaultMeta } from '@/api/vault';
import { listSessions, type ChatSession } from '@/api/query';
import { ChatInput } from '@/components/ChatInput';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatRelativeTime } from '@/lib/utils';

export function Home() {
  const { t } = useTranslation(['home', 'common']);
  const navigate = useNavigate();
  const [meta, setMeta] = useState<VaultMeta | null>(null);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [health, setHealth] = useState<number | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [sessions, setSessions] = useState<ChatSession[]>([]);

  useEffect(() => {
    void getMeta().then(setMeta).catch(() => {});
    void listPages().then((pages) => setPageCount(pages.length)).catch(() => {});
    void getLintReport()
      .then((report) => setHealth(report.health_score))
      .catch(() => {});
    void getLog(12).then(setLog).catch(() => {});
    setSessions(listSessions().slice(0, 5));
  }, []);

  const send = (text: string) => {
    navigate(`/chat/${newSessionId()}`);
  };

  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col px-8 pb-8">
      <div className="flex-1 overflow-y-auto scroll-mask-y pt-14">
        <div className="animate-fade-up">
          <h1 className="text-2xl font-semibold tracking-tight">
            {t('home:greeting', { name: meta?.name ?? 'Mossbase' })}
          </h1>
          {meta?.description && (
            <p className="mt-1 text-sm text-muted-foreground">{meta.description}</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="secondary">
              <Library className="mr-1 h-3 w-3" />
              {pageCount === null ? '…' : t('common:nav.pageCount', { count: pageCount })}
            </Badge>
            {health !== null && <HealthBadge score={health} />}
          </div>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <NavCard
            icon={Library}
            title={t('home:cards.pages.title')}
            desc={t('home:cards.pages.desc')}
            onClick={() => navigate('/pages')}
          />
          <NavCard
            icon={GitBranch}
            title={t('home:cards.graph.title')}
            desc={t('home:cards.graph.desc')}
            onClick={() => navigate('/graph')}
          />
          <NavCard
            icon={Sparkles}
            title={t('home:cards.ingest.title')}
            desc={t('home:cards.ingest.desc')}
            onClick={() => navigate('/ingest')}
          />
          <NavCard
            icon={AlertTriangle}
            title={t('home:cards.lint.title')}
            desc={t('home:cards.lint.desc')}
            onClick={() => navigate('/lint')}
          />
        </div>

        {sessions.length > 0 && (
          <section className="mt-8">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-muted-foreground">
                {t('home:recentSessions')}
              </h2>
              <button
                onClick={() => navigate(`/chat/${newSessionId()}`)}
                className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                {t('home:newChat')}
              </button>
            </div>
            <div className="mt-2 space-y-1.5">
              {sessions.map((s) => (
                <button
                  key={s.id}
                  onClick={() => navigate(`/chat/${s.id}`)}
                  className="group flex w-full items-center justify-between rounded-lg border border-border bg-card px-3.5 py-2.5 text-left transition-colors hover:bg-accent"
                >
                  <span className="truncate text-sm">{s.title}</span>
                  <span className="ml-3 flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                    {formatRelativeTime(s.updatedAt)}
                    <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="mt-8">
          <h2 className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
            <Activity className="h-3.5 w-3.5" />
            {t('home:activity')}
          </h2>
          <Card className="mt-2">
            <CardContent className="p-4">
              {log.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('home:noActivity')}</p>
              ) : (
                <ul className="space-y-1.5">
                  {log.map((line, i) => (
                    <li key={i} className="truncate font-mono text-xs text-muted-foreground">
                      {line}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </section>
      </div>

      <div className="pt-4">
        <ChatInput
          onSend={send}
          placeholder={t('chat:input.placeholder')}
          autoFocus
        />
      </div>
    </div>
  );
}

function NavCard({
  icon: Icon,
  title,
  desc,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  desc: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="group rounded-xl border border-border bg-card p-4 text-left transition-all hover:border-primary/40 hover:shadow-md hover:shadow-primary/5"
    >
      <Icon className="h-[18px] w-[18px] text-primary" />
      <div className="mt-2 text-sm font-semibold">{title}</div>
      <div className="mt-0.5 text-xs text-muted-foreground">{desc}</div>
    </button>
  );
}

export function HealthBadge({ score }: { score: number }) {
  const { t } = useTranslation('common');
  const color =
    score >= 80
      ? 'border-transparent bg-green-600/15 text-green-700 dark:bg-green-500/15 dark:text-green-400'
      : score >= 60
        ? 'border-transparent bg-amber-600/15 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400'
        : 'border-transparent bg-red-600/15 text-red-700 dark:bg-red-500/15 dark:text-red-400';
  const label = score >= 80 ? 'health.excellent' : score >= 60 ? 'health.fair' : 'health.poor';
  return (
    <Badge className={color}>
      <span className="mr-1 h-1.5 w-1.5 rounded-full bg-current" />
      {t('health.score')} {score} · {t(label)}
    </Badge>
  );
}

function newSessionId(): string {
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function HomeSkeleton() {
  return (
    <div className="space-y-4 p-8">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-4 w-96" />
      <div className="grid grid-cols-2 gap-3">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
    </div>
  );
}
