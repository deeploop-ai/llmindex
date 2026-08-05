import { ArrowLeft, Check, FilePenLine, Loader2, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import {
  deletePage,
  getPage,
  getPageLinks,
  putPage,
  type PageDoc,
  type PageLinkInfo,
} from '@/api/vault';
import { MarkdownView, stripFrontmatter } from '@/components/MarkdownView';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { titleFromPath } from '@/lib/utils';

export function PageView() {
  const { '*': rawPath = '' } = useParams();
  const path = normalize(rawPath);
  const navigate = useNavigate();
  const { t } = useTranslation(['pages', 'common']);

  const [doc, setDoc] = useState<PageDoc | null>(null);
  const [links, setLinks] = useState<PageLinkInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setNotFound(false);
    void getPage(path)
      .then((d) => {
        setDoc(d);
        setDraft(serialize(d));
      })
      .catch((error) => {
        if ((error as { status?: number }).status === 404) {
          setNotFound(true);
        } else {
          toast.error(t('common:error'), { description: String(error) });
        }
      })
      .finally(() => setLoading(false));
    void getPageLinks(path)
      .then(setLinks)
      .catch(() => setLinks(null));
  }, [path, t]);

  useEffect(() => {
    setEditing(false);
    load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      await putPage(path, draft);
      toast.success(t('page.saved'));
      setEditing(false);
      load();
    } catch (error) {
      toast.error(t('common:error'), { description: String(error) });
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleting(true);
    try {
      await deletePage(path);
      toast.success(t('common:delete'));
      navigate('/pages');
    } catch (error) {
      toast.error(t('common:error'), { description: String(error) });
    } finally {
      setDeleting(false);
    }
  };

  const go = (target: string) => {
    navigate(`/pages/${encodePath(target)}`);
  };

  const body = doc ? stripFrontmatter(doc.body) : '';

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-border px-8 py-3">
        <button
          onClick={() => navigate('/pages')}
          className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          title={t('common:back')}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <h1 className="truncate text-lg font-semibold tracking-tight">{titleFromPath(path)}</h1>
        <div className="ml-auto flex items-center gap-2">
          {!editing && (
            <>
              <Button variant="outline" size="sm" onClick={() => { setDraft(serialize(doc ?? { path, frontmatter: {}, body: '' })); setEditing(true); }}>
                <FilePenLine className="h-3.5 w-3.5" />
                {t('page.edit')}
              </Button>
              <Button variant="outline" size="sm" onClick={onDelete} disabled={deleting} className={confirmDelete ? 'border-destructive text-destructive hover:bg-destructive/10' : ''}>
                {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                {confirmDelete ? t('common:confirm') : t('common:delete')}
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-8 py-6">
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-8 w-1/2" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-5/6" />
            </div>
          ) : notFound ? (
            <Card>
              <CardContent className="p-8 text-center text-sm text-muted-foreground">
                {t('page.notFound')}
              </CardContent>
            </Card>
          ) : editing ? (
            <Editor
              draft={draft}
              setDraft={setDraft}
              saving={saving}
              onSave={save}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <div className="flex flex-col gap-6 lg:flex-row">
              <article className="min-w-0 flex-1">
                {doc && <FrontmatterTable doc={doc} />}
                <div className="mt-4">
                  <MarkdownView content={body} currentPath={path} onNavigate={go} />
                </div>
              </article>
              {(links?.links.length ?? 0) > 0 || (links?.backlinks.length ?? 0) > 0 ? (
                <aside className="w-full shrink-0 space-y-4 lg:w-56">
                  <LinkPanel title={t('page.links', { count: links?.links.length ?? 0 })} items={links?.links ?? []} go={go} empty={t('page.noLinks')} />
                  <LinkPanel title={t('page.backlinks', { count: links?.backlinks.length ?? 0 })} items={links?.backlinks ?? []} go={go} empty={t('page.noLinks')} />
                </aside>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Editor({
  draft,
  setDraft,
  saving,
  onSave,
  onCancel,
}: {
  draft: string;
  setDraft: (v: string) => void;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation(['pages', 'common']);
  return (
    <div className="flex flex-col gap-3">
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        spellCheck={false}
        className="h-[55vh] w-full resize-y rounded-xl border border-input bg-card p-4 font-mono text-sm leading-6 outline-none focus-visible:ring-1 focus-visible:ring-ring"
      />
      <div className="flex items-center gap-2">
        <Button onClick={onSave} disabled={saving}>
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          {t('page.save')}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          <X className="h-3.5 w-3.5" />
          {t('common:cancel')}
        </Button>
      </div>
    </div>
  );
}

function FrontmatterTable({ doc }: { doc: PageDoc }) {
  const { t } = useTranslation('pages');
  const entries = Object.entries(doc.frontmatter ?? {});
  if (entries.length === 0) return null;
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="border-b border-border bg-muted/50 px-4 py-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {t('page.frontmatter')}
      </div>
      <table className="w-full text-sm">
        <tbody>
          {entries.map(([key, value]) => (
            <tr key={key} className="border-b border-border/50 last:border-0">
              <td className="w-40 px-4 py-1.5 font-mono text-xs text-muted-foreground">{key}</td>
              <td className="px-4 py-1.5">{formatValue(value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function formatValue(value: unknown): string {
  if (Array.isArray(value)) return value.join(', ');
  if (value && typeof value === 'object') return JSON.stringify(value);
  return String(value ?? '');
}

function LinkPanel({
  title,
  items,
  go,
  empty,
}: {
  title: string;
  items: string[];
  go: (p: string) => void;
  empty: string;
}) {
  return (
    <Card>
      <CardHeader className="p-3 pb-1.5">
        <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{title}</CardTitle>
      </CardHeader>
      <CardContent className="p-3 pt-1">
        {items.length === 0 ? (
          <p className="text-xs text-muted-foreground/70">{empty}</p>
        ) : (
          <ul className="space-y-1">
            {items.slice(0, 30).map((item) => (
              <li key={item}>
                <button
                  onClick={() => go(item)}
                  className="block w-full truncate rounded-md px-1.5 py-1 text-left font-mono text-xs text-primary transition-colors hover:bg-accent"
                >
                  {item}
                </button>
              </li>
            ))}
            {items.length > 30 && <li className="px-1.5 text-[10px] text-muted-foreground">+{items.length - 30}</li>}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function serialize(doc: PageDoc): string {
  const fm = doc.frontmatter ?? {};
  const keys = Object.keys(fm);
  if (keys.length === 0) return doc.body;
  const yaml = keys
    .map((k) => {
      const v = fm[k];
      if (typeof v === 'string') return `${k}: ${JSON.stringify(v)}`;
      return `${k}: ${JSON.stringify(v)}`;
    })
    .join('\n');
  return `---\n${yaml}\n---\n\n${doc.body}`;
}

function normalize(raw: string): string {
  let p = raw;
  if (!p.endsWith('.md')) p = `${p}.md`;
  return p;
}

function encodePath(path: string): string {
  return path.split('/').map((s) => encodeURIComponent(s)).join('/');
}
