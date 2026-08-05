import { apiStream, type SseEvent } from './client';

export interface IngestFinal {
  status: string;
  text: string;
  draftBranch?: string;
  affects?: string[];
  diff?: string;
}

export interface IngestOptions {
  source: string;
  kind?: 'file' | 'web' | 'github' | 'auto';
  noDraft?: boolean;
  extract?: boolean | 'auto';
  skipTuning?: boolean;
  emphasis?: string;
  crawl?: { maxPages?: number; allowedHosts?: string[] };
}

export interface IngestEventHandlers {
  onStep?: (step: { stepNumber: number; text: string; toolCalls: Array<{ toolName: string; input: unknown }> }) => void;
  onWarning?: (message: string) => void;
  onFinal?: (final: IngestFinal) => void;
  onError?: (message: string) => void;
}

export function streamIngest(
  opts: IngestOptions,
  handlers: IngestEventHandlers,
  signal?: AbortSignal,
): Promise<IngestFinal> {
  return new Promise((resolve, reject) => {
    (async () => {
      let final: IngestFinal | undefined;
      try {
        for await (const ev of apiStream('/api/ingest', opts, signal)) {
          handleIngestEvent(ev, handlers, (f) => (final = f));
        }
        if (final) {
          resolve(final);
        } else {
          reject(new Error('Stream ended without a final event'));
        }
      } catch (error) {
        handlers.onError?.(messageOf(error));
        reject(error);
      }
    })();
  });
}

export interface UploadEventHandlers extends IngestEventHandlers {
  onFileStart?: (name: string) => void;
  onFileDone?: (name: string) => void;
}

export function streamUpload(
  file: File,
  opts: { noDraft?: boolean; extract?: boolean | 'auto' },
  handlers: UploadEventHandlers,
  signal?: AbortSignal,
): Promise<IngestFinal> {
  const params = new URLSearchParams();
  params.set('filename', file.name);
  if (opts.noDraft) params.set('noDraft', 'true');
  if (opts.extract !== undefined) params.set('extract', String(opts.extract));
  return new Promise((resolve, reject) => {
    (async () => {
      let final: IngestFinal | undefined;
      try {
        const res = await fetch(`/api/ingest/upload?${params}`, {
          method: 'POST',
          body: file,
          signal,
        });
        if (!res.ok || !res.body) {
          throw new Error(`HTTP ${res.status}`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split('\n\n');
          buffer = parts.pop() ?? '';
          for (const part of parts) {
            const ev = parseEvent(part);
            if (ev) handleIngestEvent(ev, handlers, (f) => (final = f));
          }
        }
        if (final) resolve(final);
        else reject(new Error('Stream ended without a final event'));
      } catch (error) {
        handlers.onError?.(messageOf(error));
        reject(error);
      }
    })();
  });
}

function handleIngestEvent(
  ev: SseEvent,
  handlers: IngestEventHandlers & { onFileStart?: (name: string) => void; onFileDone?: (name: string) => void },
  onFinal: (final: IngestFinal) => void,
) {
  switch (ev.event) {
    case 'file_start':
      handlers.onFileStart?.(ev.data.name ?? '');
      break;
    case 'file_done':
      handlers.onFileDone?.(ev.data.name ?? '');
      break;
    case 'step':
      handlers.onStep?.(ev.data);
      break;
    case 'warning':
      handlers.onWarning?.(ev.data.message ?? '');
      break;
    case 'final':
      onFinal(ev.data as IngestFinal);
      break;
    case 'error':
      handlers.onError?.(ev.data.message ?? 'Unknown error');
      break;
  }
}

function parseEvent(raw: string): SseEvent | null {
  let event = 'message';
  let data = '';
  for (const line of raw.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data += line.slice(5).trim();
  }
  if (!data) return null;
  try {
    return { event, data: JSON.parse(data) };
  } catch {
    return null;
  }
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
