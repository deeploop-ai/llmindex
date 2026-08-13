import { Box, Container, Text } from '@earendil-works/pi-tui';
import { theme } from './theme.js';

interface ToolResultLike {
  content?: Array<{ type?: string; text?: string }>;
}

const MAX_ARG_LENGTH = 200;
const MAX_RESULT_LENGTH = 2000;

function truncate(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  return `${text.slice(0, max)}…`;
}

function formatArgsSummary(args: unknown): string {
  if (args === undefined || args === null) {
    return '';
  }
  let text: string;
  try {
    text = typeof args === 'string' ? args : JSON.stringify(args);
  } catch {
    text = String(args);
  }
  return truncate(text.replace(/\s+/g, ' ').trim(), MAX_ARG_LENGTH);
}

function formatResultText(result: unknown): string {
  if (!result || typeof result !== 'object') {
    return '';
  }
  const content = (result as { content?: Array<{ type?: string; text?: string }> })
    .content;
  if (!Array.isArray(content)) {
    return '';
  }
  const text = content
    .filter(
      (block) => block.type === 'text' && typeof block.text === 'string',
    )
    .map((block) => block.text as string)
    .join('\n')
    .trim();
  return truncate(text, MAX_RESULT_LENGTH);
}

/**
 * A single tool-invocation block rendered into the transcript.
 * Mirrors the pi-coding-agent tool-execution.ts display pattern: a
 * background box whose fill changes from "pending" to success/error once the
 * tool finishes.
 */
export class ToolCallBlock extends Container {
  private readonly box: Box;

  constructor(toolName: string, args: unknown) {
    super();
    this.box = new Box(1, 0, theme.toolPendingBg);
    this.box.addChild(
      new Text(theme.cyanBright(theme.bold(`› ${toolName}`)), 0, 0),
    );
    const summary = formatArgsSummary(args);
    if (summary) {
      this.box.addChild(new Text(theme.gray(summary), 0, 0));
    }
    this.addChild(this.box);
  }

  complete(result: unknown, isError: boolean): void {
    this.box.setBgFn(isError ? theme.toolErrorBg : theme.toolSuccessBg);
    const text = formatResultText(result as ToolResultLike | undefined);
    if (text) {
      this.box.addChild(
        new Text(isError ? theme.redBright(text) : theme.dim(text), 0, 0),
      );
    }
  }
}
