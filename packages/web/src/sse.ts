import type { IncomingMessage, ServerResponse } from 'node:http';

export interface SseConnection {
  readonly closed: boolean;
  send(event: string, data: unknown): void;
  close(): void;
}

/**
 * Start a Server-Sent-Events response. Returns null if the response is
 * already committed or the client is gone. The caller owns the stream and
 * must call `close()` when the operation finishes — close() always ends the
 * response, even if the client already disconnected.
 */
export function startSse(
  req: IncomingMessage,
  res: ServerResponse,
  abort: AbortController,
): SseConnection | null {
  if (res.headersSent || res.writableEnded) {
    return null;
  }
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.flushHeaders?.();
  let ended = false;
  const onAborted = () => {
    abort.abort();
  };
  req.on('close', onAborted);
  return {
    get closed() {
      return ended;
    },
    send(event, data) {
      if (ended || res.writableEnded || res.destroyed) {
        return;
      }
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    close() {
      if (ended) {
        return;
      }
      ended = true;
      req.off('close', onAborted);
      if (!res.writableEnded) {
        res.end();
      }
    },
  };
}

/** Serialize an SSE chunk for testing without an HTTP server. */
export function formatSseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}
