import {
  Check,
  CheckCircle2,
  Circle,
  FileUp,
  GitMerge,
  GitPullRequestDraft,
  Globe,
  Loader2,
  Trash2,
  TriangleAlert,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { streamIngest, streamUpload, type IngestFinal } from '@/api/ingest';
import { approveDraft, getDocs, getStatus, rejectDraft, type DocumentInfo, type GitStatusInfo } from '@/api/vault';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

interface StepRow {
  text: string;
  toolCalls: Array<{ toolName: string; input: unknown }>;
  done: boolean;
}

interface RunState {
  source: string;
  steps: StepRow[];
  warnings: string[];
  final?: IngestFinal;
  error?: string;
  uploading?: string;
}

export function Ingest() {
  const { t } = useTranslation('ingest');
  const [url, setUrl] = useState('');
  const [kind, setKind] = useState<'auto' | 'web' | 'github'>('auto');
  const [useDraft, setUseDraft] = useState(true);
  const [extract, setExtract] = useState(true);
  const [crawl, setCrawl] = useState(false);
  const [running, setRunning] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [run, setRun] = useState<RunState | null>(null);
  const [docs, setDocs] = useState<DocumentInfo[]>([]);
  const [status, setStatus] = useState<GitStatusInfo | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(() => {
    void getDocs().then(setDocs).catch(() => setDocs([]));
    void getStatus().then(setStatus).catch(() => setStatus(null));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const beginRun = (source: string, runKind: 'file' | 'web' | 'github' | 'auto') => {
    const newRun: RunState = { source, steps: [], warnings: [] };
    setRun(newRun);
    setRunning(true);
    const abort = new AbortController();
    abortRef.current = abort;

    const pushStep = (step: { stepNumber: number; text: string; toolCalls: Array<{ toolName: string; input: unknown }> }) => {
      setRun((prev) => {
        if (!prev) return prev;
        const steps = prev.steps.filter((s) => !(s.text === step.text && s.done === false));
        return { ...prev, steps: [...steps, { text: step.text, toolCalls: step.toolCalls, done: false }] };
      });
    };

    const finish = (promise: Promise<IngestFinal>) => {
      promise
        .then((final) => {
          setRun((prev) => (prev ? { ...prev, final, steps: (prev.steps ?? []).map((s) => ({ ...s, done: true })) } : prev));
          if (final.status === 'error' || final.status === 'rejected') {
            toast.error(t('progress.finalized', { status: t(`progress.status.${final.status}`) }), { description: final.text?.slice(0, 500) });
          } else {
            toast.success(t('progress.finalized', { status: t(`progress.status.${final.status}`) }));
          }
          refresh();
        })
        .catch(() => {})
        .finally(() => {
          setRunning(false);
          abortRef.current = null;
        });
    };

    if (runKind === 'file') {
      return;
    }
    finish(
      streamIngest(
        {
          source,
          kind: runKind,
          noDraft: !useDraft,
          extract: extract ? 'auto' : false,
          crawl: crawl ? { maxPages: 20 } : undefined,
        },
        {
          onStep: pushStep,
          onWarning: (message) => setRun((prev) => (prev ? { ...prev, warnings: [...prev.warnings, message] } : prev)),
          onError: (message) => setRun((prev) => (prev ? { ...prev, error: message } : prev)),
        },
        abort.signal,
      ),
    );
  };

  const submitUrl = () => {
    const source = url.trim();
    if (!source || running) return;
    beginRun(source, kind);
    setUrl('');
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const files = [...e.dataTransfer.files];
    if (files.length === 0 || running) return;
    uploadFile(files[0]);
  };

  const uploadFile = (file: File) => {
    const newRun: RunState = { source: file.name, steps: [], warnings: [] };
    setRun(newRun);
    setRunning(true);
    const abort = new AbortController();
    abortRef.current = abort;
    const pushStep = (step: { stepNumber: number; text: string; toolCalls: Array<{ toolName: string; input: unknown }> }) => {
      setRun((prev) => (prev ? { ...prev, steps: [...prev.steps, { text: step.text, toolCalls: step.toolCalls, done: false }] } : prev));
    };
    void streamUpload(
      file,
      { noDraft: !useDraft, extract },
      {
        onFileStart: (name) => setRun((prev) => (prev ? { ...prev, uploading: name } : prev)),
        onFileDone: () => setRun((prev) => (prev ? { ...prev, uploading: undefined } : prev)),
        onStep: pushStep,
        onWarning: (message) => setRun((prev) => (prev ? { ...prev, warnings: [...prev.warnings, message] } : prev)),
        onError: (message) => setRun((prev) => (prev ? { ...prev, error: message } : prev)),
      },
      abort.signal,
    )
      .then((final) => {
        setRun((prev) => (prev ? { ...prev, final, steps: prev.steps.map((s) => ({ ...s, done: true })) } : prev));
        if (final.status === 'error' || final.status === 'rejected') {
          toast.error(t('progress.finalized', { status: t(`progress.status.${final.status}`) }), { description: final.text?.slice(0, 500) });
        } else {
          toast.success(t('progress.finalized', { status: t(`progress.status.${final.status}`) }));
        }
        refresh();
      })
      .catch(() => {})
      .finally(() => {
        setRunning(false);
        abortRef.current = null;
      });
  };

  const stop = () => {
    abortRef.current?.abort();
    setRunning(false);
    abortRef.current = null;
  };

  const onApprove = async () => {
    try {
      const res = await approveDraft();
      toast.success(t('draft.approved', { branch: res.branch }));
      refresh();
    } catch (error) {
      toast.error(String(error));
    }
  };

  const onReject = async () => {
    try {
      const res = await rejectDraft();
      toast.success(t('draft.rejected', { branch: res.branch }));
      refresh();
    } catch (error) {
      toast.error(String(error));
    }
  };

  return (
    <div className="mx-auto h-full max-w-4xl overflow-y-auto px-8 py-8">
      <h1 className="text-xl font-semibold tracking-tight">{t('title')}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>

      {/* Dropzone */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
        onDragLeave={() => setDragActive(false)}
        onDrop={onDrop}
        onClick={() => fileInputRef.current?.click()}
        className={cn(
          'mt-5 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-all',
          dragActive
            ? 'border-primary bg-primary/5'
            : 'border-border bg-card hover:border-primary/50 hover:bg-card/60',
          running && 'pointer-events-none opacity-60',
        )}
      >
        <UploadCloud className={cn('h-8 w-8', dragActive ? 'text-primary' : 'text-muted-foreground')} />
        <p className="text-sm font-medium">{t('dropzone.title')}</p>
        <p className="text-xs text-muted-foreground">{t('dropzone.hint')}</p>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            if (files.length > 0) uploadFile(files[0]);
            e.target.value = '';
          }}
        />
      </div>

      {/* URL ingest */}
      <div className="mt-4 rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 shrink-0 text-muted-foreground" />
          <Input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submitUrl()}
            placeholder={kind === 'github' ? t('url.githubPlaceholder') : t('url.placeholder')}
            className="flex-1"
            disabled={running}
          />
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
            className="h-9 rounded-md border border-input bg-transparent px-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            disabled={running}
          >
            <option value="auto">{t('url.kind.auto')}</option>
            <option value="web">{t('url.kind.web')}</option>
            <option value="github">{t('url.kind.github')}</option>
          </select>
          <Button onClick={submitUrl} disabled={!url.trim() || running}>
            {t('url.submit')}
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
          <ToggleRow checked={useDraft} onChange={setUseDraft} label={t('options.draft')} />
          <ToggleRow checked={extract} onChange={setExtract} label={t('options.extract')} />
          <ToggleRow checked={crawl} onChange={setCrawl} label={t('options.crawl')} />
        </div>
      </div>

      {/* Running progress */}
      {running && (
        <Card className="mt-4 animate-fade-in">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-medium">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                {run?.uploading ? t('dropzone.processing', { name: run.uploading }) : t('progress.running')}
              </span>
              <Button variant="outline" size="sm" onClick={stop}>{t('common:close')}</Button>
            </div>
            {run && <RunSteps run={run} />}
          </CardContent>
        </Card>
      )}

      {/* Draft branch */}
      {status?.onDraft && !running && (
        <Card className="mt-4 border-amber-500/40 bg-amber-500/5">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <GitPullRequestDraft className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              {t('draft.title')}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <p className="text-xs text-muted-foreground">{t('draft.desc')}</p>
            <div className="mt-3 flex gap-2">
              <Button size="sm" onClick={onApprove}>
                <GitMerge className="h-3.5 w-3.5" />
                {t('draft.approve')}
              </Button>
              <Button size="sm" variant="outline" onClick={onReject}>
                <Trash2 className="h-3.5 w-3.5" />
                {t('draft.reject')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Docs history */}
      <section className="mt-8 pb-10">
        <h2 className="text-sm font-medium text-muted-foreground">{t('docs.title')}</h2>
        {docs.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">{t('docs.empty')}</p>
        ) : (
          <div className="mt-2 overflow-hidden rounded-xl border border-border bg-card">
            {docs.slice(0, 50).map((doc, i) => (
              <div key={doc.id} className={cn('flex items-center gap-3 px-4 py-2.5', i > 0 && 'border-t border-border/60')}>
                <FileUp className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{doc.uri}</span>
                {doc.affects && doc.affects.length > 0 && (
                  <span className="shrink-0 text-[11px] text-muted-foreground">{t('draft.affected', { count: doc.affects.length })}</span>
                )}
                <span className="shrink-0 text-[11px] text-muted-foreground/70">{doc.ingestedAt ?? doc.fetchedAt ?? ''}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function ToggleRow({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
      <Switch checked={checked} onCheckedChange={onChange} className="h-4 w-7 [&>span]:h-3 [&>span]:w-3 [&>span]:data-[state=checked]:translate-x-3" />
      {label}
    </label>
  );
}

function RunSteps({ run }: { run: RunState }) {
  const { t } = useTranslation('ingest');
  const active = run.steps.length - 1;
  return (
    <div className="mt-3 space-y-1.5">
      {run.steps.map((step, i) => (
        <div key={i} className="flex items-center gap-2 text-xs">
          {step.done ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-green-600 dark:text-green-400" />
          ) : i === active ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
          ) : (
            <Circle className="h-3.5 w-3.5 shrink-0 text-muted-foreground/40" />
          )}
          <span className={step.done ? 'text-muted-foreground line-through decoration-muted-foreground/30' : ''}>
            {step.text || t('progress.step', { step: i + 1 })}
          </span>
          {step.toolCalls.length > 0 && (
            <span className="ml-auto font-mono text-[10px] text-primary">
              {step.toolCalls.map((c) => c.toolName).join(', ')}
            </span>
          )}
        </div>
      ))}
      {run.warnings.map((w, i) => (
        <div key={`w${i}`} className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400">
          <TriangleAlert className="h-3.5 w-3.5 shrink-0" />
          <span>{w}</span>
        </div>
      ))}
      {run.error && (
        <div className="flex items-center gap-2 text-xs text-destructive">
          <XCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{run.error}</span>
        </div>
      )}
      {run.final && (
        <div className="flex items-center gap-2 text-xs text-green-700 dark:text-green-400">
          <Check className="h-3.5 w-3.5 shrink-0" />
          <span>{t('progress.finalized', { status: t(`progress.status.${run.final.status}`) })}</span>
          {run.final.affects && run.final.affects.length > 0 && (
            <span className="ml-auto font-mono text-[10px] text-muted-foreground">
              {t('draft.affected', { count: run.final.affects.length })}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
