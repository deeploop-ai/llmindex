import { ArrowLeft, BookMarked, Check, ChevronDown, Loader2, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import {
  deleteSession,
  listSessions,
  loadSession,
  newSessionId,
  saveSession,
  titleOf,
  type ChatMessage,
  type ChatSession,
} from '@/api/query';
import { streamQuery, type QueryFinal } from '@/api/query';
import { ChatInput } from '@/components/ChatInput';
import { MarkdownView } from '@/components/MarkdownView';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { formatRelativeTime } from '@/lib/utils';

export function Chat() {
  const { id = 'new' } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation('chat');

  const [session, setSession] = useState<ChatSession>(() => {
    if (id !== 'new') {
      const existing = loadSession(id);
      if (existing) return existing;
    }
    return { id: id === 'new' ? newSessionId() : id, title: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] };
  });
  const [streaming, setStreaming] = useState(false);
  const [saveNote, setSaveNote] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [sessions, setSessions] = useState<ChatSession[]>(listSessions());

  const persist = (next: ChatSession) => {
    setSession(next);
    saveSession(next);
    setSessions(listSessions());
  };

  const send = (text: string) => {
    const userMsg: ChatMessage = { id: `u${Date.now()}`, role: 'user', text };
    const assistantMsg: ChatMessage = { id: `a${Date.now()}`, role: 'assistant', text: '', steps: [] };
    const next: ChatSession = {
      ...session,
      title: session.title || titleOf(text),
      updatedAt: new Date().toISOString(),
      messages: [...session.messages, userMsg, assistantMsg],
    };
    persist(next);
    if (id === 'new') {
      navigate(`/chat/${next.id}`, { replace: true });
    }
    setStreaming(true);

    const abort = new AbortController();
    abortRef.current = abort;

    const updateLast = (
      patch: Partial<ChatMessage> | ((prev: ChatMessage) => Partial<ChatMessage>),
    ) => {
      console.log('[updateLast] patch:', JSON.stringify(patch).slice(0, 120));
      setSession((prev) => {
        console.log('[updateLast] prev messages:', prev.messages.length);
        const last = prev.messages[prev.messages.length - 1];
        if (!last || last.role !== 'assistant') {
          console.log('[updateLast] NO assistant last message:', last?.role);
          return prev;
        }
        const resolved = typeof patch === 'function' ? patch(last) : patch;
        const messages = [...prev.messages.slice(0, -1), { ...last, ...resolved }];
        const updated = { ...prev, messages, updatedAt: new Date().toISOString() };
        saveSession(updated);
        return updated;
      });
    };

    void streamQuery(
      text,
      saveNote,
      {
        onDelta: (delta) => updateLast((prev) => ({ text: `${prev.text}${delta}` })),
        onStep: (step) => updateLast((prev) => ({ steps: [...(prev.steps ?? []), step] })),
        onError: (message) => updateLast({ error: message }),
        onFinal: (final: QueryFinal) => {
          updateLast({
            text: final.text || undefined,
            savedNotePath: final.savedNotePath,
          });
        },
      },
      abort.signal,
    )
      .catch(() => {})
      .finally(() => {
        setStreaming(false);
        abortRef.current = null;
      });
  };

  const stop = () => {
    abortRef.current?.abort();
    setStreaming(false);
    abortRef.current = null;
  };

  useEffect(() => {
    if (id === 'new') {
      setSession({ id: newSessionId(), title: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] });
      return;
    }
    const existing = loadSession(id);
    if (existing) {
      setSession(existing);
    } else {
      navigate(`/chat/${newSessionId()}`, { replace: true });
    }
  }, [id]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [session.messages.length, session.messages[session.messages.length - 1]?.text.length]);

  const switchSession = (sid: string) => {
    if (sid === id) return;
    navigate(`/chat/${sid}`);
  };

  const onDeleteSession = (sid: string) => {
    deleteSession(sid);
    setSessions(listSessions());
    if (sid === id) {
      navigate(`/chat/${newSessionId()}`, { replace: true });
    }
  };

  const messages = session.messages;

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-border px-6 py-3">
        <button
          onClick={() => navigate('/')}
          className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          title={t('common:back')}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <span className="truncate text-sm font-medium">{session.title || t('newChat')}</span>
        <span className="ml-auto flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger className="flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-xs text-muted-foreground transition-colors hover:bg-accent">
              {t('history')}
              <ChevronDown className="h-3 w-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
              {sessions.map((s) => (
                <DropdownMenuItem key={s.id} onClick={() => switchSession(s.id)} className="flex items-center justify-between gap-6">
                  <span className="max-w-[220px] truncate">{s.title || t('newChat')}</span>
                  <span className="text-[10px] text-muted-foreground">{formatRelativeTime(s.updatedAt)}</span>
                </DropdownMenuItem>
              ))}
              {sessions.length === 0 && (
                <div className="px-2 py-1.5 text-xs text-muted-foreground">{t('history')} —</div>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate(`/chat/${newSessionId()}`)}>
                <Plus className="h-3.5 w-3.5" />
                {t('sessions.new')}
              </DropdownMenuItem>
              {id !== 'new' && (
                <DropdownMenuItem onClick={() => onDeleteSession(id)} className="text-destructive focus:text-destructive">
                  {t('common:delete')}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </header>

      <div ref={scrollRef} className="flex-1 overflow-y-auto scroll-mask-y">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-8 text-center">
            <BookMarked className="h-8 w-8 text-muted-foreground/60" />
            <p className="max-w-md text-sm text-muted-foreground">{t('empty')}</p>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-6 px-8 py-8">
            {messages.map((msg) => (
              <Message key={msg.id} msg={msg} streaming={streaming && msg.id === messages[messages.length - 1].id} />
            ))}
          </div>
        )}
      </div>

      <div className="mx-auto w-full max-w-3xl px-8 pb-5 pt-2">
        <div className="mb-2 flex items-center justify-end gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
            <Switch checked={saveNote} onCheckedChange={setSaveNote} className="h-4 w-7 [&>span]:h-3 [&>span]:w-3 [&>span]:data-[state=checked]:translate-x-3" />
            {t('save.label')}
          </label>
        </div>
        <ChatInput onSend={send} onStop={stop} disabled={streaming} />
      </div>
    </div>
  );
}

function Message({ msg, streaming }: { msg: ChatMessage; streaming: boolean }) {
  const { t } = useTranslation('chat');
  if (msg.role === 'user') {
    return (
      <div className="animate-fade-up self-end max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground shadow-sm">
        {msg.text}
      </div>
    );
  }
  const steps = msg.steps ?? [];
  const done = steps.length > 0 && !streaming;
  return (
    <div className="animate-fade-up flex flex-col gap-2">
      {steps.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {steps.map((step, i) => (
            <span
              key={i}
              className="flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] text-muted-foreground"
            >
              {done ? <Check className="h-3 w-3 text-green-600 dark:text-green-400" /> : <Loader2 className="h-3 w-3 animate-spin" />}
              {step.text || `#${step.stepNumber}`}
              {step.toolCalls.length > 0 && (
                <span className="ml-1 font-mono text-[10px] text-primary">
                  {step.toolCalls.map((c) => c.toolName).join(', ')}
                </span>
              )}
            </span>
          ))}
        </div>
      )}
      {msg.error ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {msg.error}
        </div>
      ) : msg.text ? (
        <MarkdownView content={msg.text} />
      ) : streaming ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {t('thinking')}
        </div>
      ) : null}
      {msg.savedNotePath && (
        <Badge variant="success" className="w-fit">
          <BookMarked className="mr-1 h-3 w-3" />
          {t('save.saved', { path: msg.savedNotePath })}
        </Badge>
      )}
    </div>
  );
}
