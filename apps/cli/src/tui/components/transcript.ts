import { Container, Markdown, Text } from '@earendil-works/pi-tui';
import type { ShellTaskType } from '@mossbase/core';
import type { LogRole } from '../types.js';
import { ToolCallBlock } from './tool-execution.js';
import { markdownTheme, theme } from './theme.js';

const MAX_CONTENT_LENGTH = 4000;
const MAX_VISIBLE_ENTRIES = 40;

const ROLE_LABELS: Record<LogRole, string> = {
  user: 'you',
  assistant: 'mossbase',
  system: '·',
  stream: '···',
  error: '!',
};

const ROLE_STYLE: Record<LogRole, (text: string) => string> = {
  user: theme.green,
  assistant: theme.white,
  system: theme.cyan,
  stream: theme.gray,
  error: theme.red,
};

function truncate(text: string, max = MAX_CONTENT_LENGTH): string {
  if (text.length <= max) {
    return text;
  }
  return `${text.slice(0, max)}…`;
}

/** One static transcript line: label + wrapped content. */
class MessageLine extends Container {
  constructor(role: LogRole, content: string, task?: ShellTaskType) {
    super();
    const label = `${ROLE_LABELS[role]}${task ? ` (${task})` : ''}`;
    const style = ROLE_STYLE[role];
    this.addChild(new Text(theme.bold(style(label)), 1, 0));
    if (role === 'assistant') {
      this.addChild(new Markdown(truncate(content), 1, 0, markdownTheme));
    } else {
      this.addChild(new Text(style(truncate(content)), 1, 0));
    }
  }
}

/** The active streaming assistant block; each text_delta is appended live. */
class StreamingAssistant extends Container {
  private readonly markdown: Markdown;
  private content = '';

  constructor() {
    super();
    this.addChild(new Text(theme.gray('···'), 1, 0));
    this.markdown = new Markdown('', 1, 0, markdownTheme);
    this.addChild(this.markdown);
  }

  append(delta: string): void {
    this.content += delta;
    this.markdown.setText(truncate(this.content));
  }
}

/**
 * Retain-mode transcript (replaces the legacy `Transcript` component).
 * Log entries, streaming answers and tool-call blocks are appended as child
 * components; the view keeps the last {@link MAX_VISIBLE_ENTRIES} blocks.
 */
export class Transcript extends Container {
  private streaming: StreamingAssistant | null = null;
  private readonly toolCalls = new Map<string, ToolCallBlock>();

  appendUser(content: string): void {
    this.addEntry('user', content);
  }

  appendAssistant(content: string, task?: ShellTaskType): void {
    this.addEntry('assistant', content, task);
  }

  appendSystem(content: string, task?: ShellTaskType): void {
    this.addEntry('system', content, task);
  }

  appendError(content: string): void {
    this.addEntry('error', content);
  }

  /** Drop the active streaming block so the next run starts a fresh one. */
  resetStream(): void {
    this.streaming = null;
  }

  appendStreamDelta(delta: string): void {
    if (!this.streaming) {
      this.streaming = new StreamingAssistant();
      this.addChild(this.streaming);
      this.trimEntries();
    }
    this.streaming.append(delta);
  }

  toolStart(toolCallId: string, toolName: string, args: unknown): void {
    if (this.toolCalls.has(toolCallId)) {
      return;
    }
    const block = new ToolCallBlock(toolName, args);
    this.toolCalls.set(toolCallId, block);
    this.addChild(block);
    this.trimEntries();
  }

  toolEnd(toolCallId: string, result: unknown, isError: boolean): void {
    const block = this.toolCalls.get(toolCallId);
    if (!block) {
      return;
    }
    this.toolCalls.delete(toolCallId);
    block.complete(result, isError);
  }

  private addEntry(role: LogRole, content: string, task?: ShellTaskType): void {
    this.addChild(new MessageLine(role, content, task));
    this.trimEntries();
  }

  private trimEntries(): void {
    while (this.children.length > MAX_VISIBLE_ENTRIES) {
      this.children.shift();
    }
  }
}
