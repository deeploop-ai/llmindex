import { apiStream, type SseEvent } from './client';

export interface QueryFinal {
  status: string;
  text: string;
  savedNotePath?: string;
  totalSteps?: number;
  finishReason?: string;
}

export interface QueryEventHandlers {
  onDelta?: (text: string) => void;
  onStep?: (step: { stepNumber: number; text: string; toolCalls: Array<{ toolName: string; input: unknown }> }) => void;
  onFinal?: (final: QueryFinal) => void;
  onError?: (message: string) => void;
}

export function streamQuery(
  question: string,
  save: boolean,
  handlers: QueryEventHandlers,
  signal?: AbortSignal,
): Promise<QueryFinal> {
  return new Promise((resolve, reject) => {
    (async () => {
      let final: QueryFinal | undefined;
      try {
        for await (const ev of apiStream('/api/query', { question, save }, signal)) {
          console.log('[streamQuery] event:', ev.event, JSON.stringify(ev.data).slice(0, 120));
          handleQueryEvent(ev, handlers, (f) => (final = f));
        }
        if (final) {
          resolve(final);
        } else {
          reject(new Error('Stream ended without a final event'));
        }
      } catch (error) {
        if ((error as Error).name === 'AbortError') {
          // treat as clean stop
          reject(error);
          return;
        }
        handlers.onError?.(messageOf(error));
        reject(error);
      }
    })();
  });
}

function handleQueryEvent(
  ev: SseEvent,
  handlers: QueryEventHandlers,
  onFinal: (final: QueryFinal) => void,
) {
  switch (ev.event) {
    case 'delta':
      handlers.onDelta?.(ev.data.text ?? '');
      break;
    case 'step':
      handlers.onStep?.(ev.data);
      break;
    case 'final':
      handlers.onFinal?.(ev.data as QueryFinal);
      onFinal(ev.data as QueryFinal);
      break;
    case 'error':
      handlers.onError?.(ev.data.message ?? 'Unknown error');
      break;
    case 'done':
      break;
  }
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

// ---- Session persistence (client-side) ----

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  savedNotePath?: string;
  steps?: Array<{ stepNumber: number; text: string; toolCalls: Array<{ toolName: string; input: unknown }> }>;
  error?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

const SESSIONS_KEY = 'mossbase_chat_sessions';
const MAX_SESSIONS = 50;

export function listSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatSession[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function loadSession(id: string): ChatSession | undefined {
  return listSessions().find((s) => s.id === id);
}

export function saveSession(session: ChatSession): void {
  const sessions = listSessions().filter((s) => s.id !== session.id);
  sessions.unshift(session);
  while (sessions.length > MAX_SESSIONS) sessions.pop();
  localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
}

export function deleteSession(id: string): void {
  localStorage.setItem(
    SESSIONS_KEY,
    JSON.stringify(listSessions().filter((s) => s.id !== id)),
  );
}

export function newSessionId(): string {
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function titleOf(question: string): string {
  const clean = question.trim().replace(/\s+/g, ' ').replace(/\n/g, ' ');
  return clean.length > 28 ? `${clean.slice(0, 28)}…` : clean;
}
