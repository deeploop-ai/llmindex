import { AlertCircle, Info, Loader2, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { apiStream } from '@/api/client';
import { getLintReport } from '@/api/vault';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface LintIssue {
  severity: 'error' | 'warning' | 'info';
  code: string;
  path?: string;
  message: string;
}

interface LintReport {
  health_score: number;
  page_count: number;
  summary: { errors: number; warnings: number; info: number };
  issues: LintIssue[];
  provenance_coverage?: {
    total_pages: number;
    with_sources: number;
    sources_pct: number;
    verified_at_pct: number;
  };
  generated_at: string;
}

export function Lint() {
  const { t } = useTranslation(['lint', 'common']);
  const navigate = useNavigate();
  const [report, setReport] = useState<LintReport | null>(null);
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    void getLintReport().then(setReport).catch(() => {});
  };

  useEffect(load, []);

  const runDeep = async () => {
    setRunning(true);
    setError(null);
    setSteps([]);
    try {
      let finalReport: LintReport | null = null;
      for await (const ev of apiStream('/api/lint/run', { fix: false })) {
        if (ev.event === 'step') {
          setSteps((prev) => [...prev, ev.data.text ?? `#${ev.data.stepNumber}`]);
        } else if (ev.event === 'final') {
          finalReport = ev.data.report ?? null;
        } else if (ev.event === 'error') {
          setError(ev.data.message ?? String(ev.data));
        }
      }
      if (finalReport) setReport(finalReport);
    } catch (err) {
      setError(String(err));
    } finally {
      setRunning(false);
    }
  };

  const score = report?.health_score ?? null;
  const scoreColor = score === null ? '' : score >= 80 ? 'text-green-600 dark:text-green-400' : score >= 60 ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400';

  return (
    <div className="mx-auto h-full max-w-4xl overflow-y-auto px-8 py-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{t('title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        <Button onClick={runDeep} disabled={running} variant={running ? 'secondary' : 'default'}>
          {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
          {running ? t('running') : t('run')}
        </Button>
      </div>

      {running && steps.length > 0 && (
        <Card className="mt-4 animate-fade-in">
          <CardContent className="p-4">
            <ul className="space-y-1.5">
              {steps.map((s, i) => (
                <li key={i} className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3 w-3 shrink-0 animate-spin text-primary" />
                  {s}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {error && (
        <Card className="mt-4 border-destructive/40">
          <CardContent className="p-4 text-sm text-destructive">{error}</CardContent>
        </Card>
      )}

      {report === null && !running ? (
        <div className="mt-6 space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-48" />
        </div>
      ) : (
        report && (
          <>
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Card>
                <CardContent className="flex flex-col items-center justify-center p-6">
                  <span className={cn('text-4xl font-bold tabular-nums', scoreColor)}>{score}</span>
                  <span className="mt-1 text-xs text-muted-foreground">{t('healthScore')}</span>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-6">
                  <div className="text-2xl font-semibold tabular-nums text-red-600 dark:text-red-400">{report.summary.errors}</div>
                  <div className="text-xs text-muted-foreground">{t('summary.errors', { count: report.summary.errors })}</div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex flex-col justify-center p-6">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">{t('provenance.sourcesPct')}</span>
                    <span className="font-semibold tabular-nums">{report.provenance_coverage?.sources_pct ?? 0}%</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${report.provenance_coverage?.sources_pct ?? 0}%` }}
                    />
                  </div>
                  <div className="mt-3 flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">{t('provenance.verifiedAtPct')}</span>
                    <span className="font-semibold tabular-nums">{report.provenance_coverage?.verified_at_pct ?? 0}%</span>
                  </div>
                </CardContent>
              </Card>
            </div>

            <section className="mt-6 pb-10">
              <h2 className="text-sm font-medium text-muted-foreground">{t('issues')}</h2>
              {report.issues.length === 0 ? (
                <Card className="mt-2">
                  <CardContent className="p-6 text-center text-sm text-muted-foreground">{t('empty')}</CardContent>
                </Card>
              ) : (
                <div className="mt-2 space-y-3">
                  {(['error', 'warning', 'info'] as const).map((severity) => {
                    const issues = report.issues.filter((i) => i.severity === severity);
                    if (issues.length === 0) return null;
                    return (
                      <div key={severity} className="overflow-hidden rounded-xl border border-border bg-card">
                        <div className="flex items-center gap-2 border-b border-border bg-muted/50 px-4 py-2">
                          <SeverityIcon severity={severity} />
                          <span className="text-xs font-medium">{t(`severity.${severity}`)}</span>
                          <Badge variant="secondary" className="ml-auto">{issues.length}</Badge>
                        </div>
                        {issues.map((issue, i) => (
                          <div key={i} className={cn('flex items-start gap-3 px-4 py-2.5', i > 0 && 'border-t border-border/60')}>
                            <div className="min-w-0 flex-1">
                              <div className="text-sm">{issue.message}</div>
                              <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                                {t(`codes.${issue.code}`, { defaultValue: issue.code })}
                              </div>
                            </div>
                            {issue.path && (
                              <button
                                onClick={() => navigate(`/pages/${encodePath(issue.path!)}`)}
                                className="shrink-0 font-mono text-[11px] text-primary hover:underline"
                              >
                                {issue.path}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )
      )}
    </div>
  );
}

function SeverityIcon({ severity }: { severity: 'error' | 'warning' | 'info' }) {
  if (severity === 'error') return <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400" />;
  if (severity === 'warning') return <TriangleAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />;
  return <Info className="h-4 w-4 text-sky-600 dark:text-sky-400" />;
}

function encodePath(path: string): string {
  return path.split('/').map((s) => encodeURIComponent(s)).join('/');
}
