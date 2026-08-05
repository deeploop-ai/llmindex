import { ExternalLink, FolderRoot, Save } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getConfig, getMeta, patchConfig, type VaultMeta } from '@/api/vault';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

type Config = Record<string, any>;
type Tab = 'general' | 'agent' | 'about';

export function Settings() {
  const { t } = useTranslation(['settings', 'common']);
  const [tab, setTab] = useState<Tab>('general');
  const [config, setConfig] = useState<Config | null>(null);
  const [baseline, setBaseline] = useState<Config | null>(null);
  const [meta, setMeta] = useState<VaultMeta | null>(null);

  const load = useCallback(() => {
    void getConfig().then((c) => {
      setConfig(c);
      setBaseline(c);
    }).catch(() => {});
    void getMeta().then(setMeta).catch(() => {});
  }, []);

  useEffect(load, [load]);

  const dirty = useMemo(() => {
    if (!config || !baseline) return false;
    return JSON.stringify(config) !== JSON.stringify(baseline);
  }, [config, baseline]);

  const set = (path: string[], value: unknown) => {
    setConfig((prev) => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      let cur: Record<string, any> = next;
      for (const key of path.slice(0, -1)) {
        if (!cur[key] || typeof cur[key] !== 'object') cur[key] = {};
        cur = cur[key];
      }
      cur[path[path.length - 1]] = value;
      return next;
    });
  };

  const save = async () => {
    if (!config) return;
    try {
      const updated = await patchConfig(config);
      setConfig(updated);
      setBaseline(updated);
      toast.success(t('saveBar.saved'));
    } catch (error) {
      toast.error(t('common:error'), { description: String(error) });
    }
  };

  if (!config) {
    return <div className="p-8 text-sm text-muted-foreground">{t('common:loading')}</div>;
  }

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'general', label: t('tabs.general') },
    { id: 'agent', label: t('tabs.agent') },
    { id: 'about', label: t('tabs.about') },
  ];

  return (
    <div className="mx-auto h-full max-w-3xl overflow-y-auto px-8 py-8 pb-24">
      <h1 className="text-xl font-semibold tracking-tight">{t('title')}</h1>
      <div className="mt-4 flex gap-1 rounded-xl bg-muted p-1">
        {tabs.map((tabItem) => (
          <button
            key={tabItem.id}
            onClick={() => setTab(tabItem.id)}
            className={cn(
              'flex-1 rounded-lg px-3 py-1.5 text-sm transition-colors',
              tab === tabItem.id ? 'bg-card font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {tabItem.label}
          </button>
        ))}
      </div>

      {tab === 'general' && (
        <div className="mt-5 space-y-4">
          <Field label={t('general.name')}>
            <Input value={config.name ?? ''} onChange={(e) => set(['name'], e.target.value)} />
          </Field>
          <Field label={t('general.description')}>
            <Input value={config.description ?? ''} onChange={(e) => set(['description'], e.target.value)} />
          </Field>
          <Field label={t('general.mode')}>
            <select
              value={config.mode ?? 'wiki'}
              onChange={(e) => set(['mode'], e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="wiki">{t('general.modeWiki')}</option>
              <option value="catalog">{t('general.modeCatalog')}</option>
              <option value="hybrid">{t('general.modeHybrid')}</option>
            </select>
          </Field>
          <Separator />
          <SwitchRow label={t('general.gitEnabled')} checked={config.git?.enabled ?? true} onChange={(v) => set(['git', 'enabled'], v)} />
          <SwitchRow label={t('general.gitAutoCommit')} checked={config.git?.auto_commit ?? true} onChange={(v) => set(['git', 'auto_commit'], v)} />
          <SwitchRow label={t('general.gitDraftBranch')} checked={config.git?.draft_branch ?? true} onChange={(v) => set(['git', 'draft_branch'], v)} />
          <Separator />
          <Field label={t('general.searchStrategy')}>
            <select
              value={config.search?.strategy ?? 'auto'}
              onChange={(e) => set(['search', 'strategy'], e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="auto">auto</option>
              <option value="index">index</option>
              <option value="grep">grep</option>
              <option value="hybrid">hybrid</option>
            </select>
          </Field>
          <SwitchRow label={t('general.provenance')} checked={config.provenance?.enabled ?? false} onChange={(v) => set(['provenance', 'enabled'], v)} />
        </div>
      )}

      {tab === 'agent' && (
        <div className="mt-5 space-y-4">
          <ModelEditor label={t('agent.defaultModel')} hint={t('agent.defaultModelHint')} model={config.agent?.default_model} onChange={(m) => set(['agent', 'default_model'], m)} />
          <ModelEditor label={t('agent.flashModel')} hint={t('agent.flashModelHint')} model={config.agent?.flash_model} onChange={(m) => set(['agent', 'flash_model'], m)} />
          <Separator />
          <Field label={t('agent.maxSteps')}>
            <Input
              type="number"
              min={1}
              value={config.agent?.max_steps ?? 50}
              onChange={(e) => set(['agent', 'max_steps'], Number(e.target.value))}
              className="w-32"
            />
          </Field>
          <Field label={t('agent.temperature')}>
            <Input
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={config.agent?.temperature ?? 0.3}
              onChange={(e) => set(['agent', 'temperature'], Number(e.target.value))}
              className="w-32"
            />
          </Field>
        </div>
      )}

      {tab === 'about' && (
        <div className="mt-5 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{t('about.title')}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">{t('about.description')}</CardContent>
          </Card>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <InfoTile label={t('about.webVersion')} value={meta?.version ?? '—'} />
            <InfoTile label={t('about.coreVersion')} value={meta?.coreVersion ?? '—'} />
          </div>
          <InfoTile label={t('about.vaultRoot')} value={meta?.vaultRoot ?? '—'} mono />
          <a
            href="https://github.com/deeploop-ai/mossbase"
            target="_blank"
            rel="noreferrer"
            className="flex w-fit items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            {t('about.repo')}
          </a>
        </div>
      )}

      {dirty && (
        <div className="fixed bottom-6 left-[260px] right-6 z-40 flex items-center justify-end gap-3 pr-8">
          <div className="glass flex items-center gap-3 rounded-full px-4 py-2 shadow-xl">
            <span className="text-xs text-muted-foreground">{t('saveBar.dirty')}</span>
            <Button size="sm" onClick={save}>
              <Save className="h-3.5 w-3.5" />
              {t('saveBar.save')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[180px_1fr] items-center gap-4">
      <Label className="text-sm text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function SwitchRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between">
      <Label className="text-sm text-muted-foreground">{label}</Label>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function ModelEditor({
  label,
  hint,
  model,
  onChange,
}: {
  label: string;
  hint: string;
  model?: { provider?: string; model?: string; base_url?: string; api_key_env?: string };
  onChange: (m: Record<string, string | undefined>) => void;
}) {
  const { t } = useTranslation('settings');
  const m = model ?? {};
  const setField = (key: string, value: string) => onChange({ ...m, [key]: value });
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="text-sm font-medium">{label}</div>
      <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Field label={t('agent.provider')}>
          <select
            value={m.provider ?? 'anthropic'}
            onChange={(e) => setField('provider', e.target.value)}
            className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <option value="anthropic">anthropic</option>
            <option value="openai">openai</option>
          </select>
        </Field>
        <Field label={t('agent.model')}>
          <Input value={m.model ?? ''} onChange={(e) => setField('model', e.target.value)} placeholder="claude-sonnet-4-6" />
        </Field>
        <Field label={t('agent.baseUrl')}>
          <Input value={m.base_url ?? ''} onChange={(e) => setField('base_url', e.target.value)} placeholder="https://api.anthropic.com" />
        </Field>
        <Field label={t('agent.apiKeyEnv')}>
          <Input value={m.api_key_env ?? ''} onChange={(e) => setField('api_key_env', e.target.value)} placeholder="ANTHROPIC_API_KEY" />
        </Field>
      </div>
    </div>
  );
}

function InfoTile({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn('mt-0.5 flex items-center gap-1.5 truncate text-sm', mono && 'font-mono')}>
        <FolderRoot className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
        <span className="truncate">{value}</span>
      </div>
    </div>
  );
}
