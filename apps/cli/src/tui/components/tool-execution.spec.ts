import { describe, expect, it } from 'vitest';
import { ToolCallBlock } from './tool-execution.js';

const ESC = String.fromCharCode(27);
const ANSI_PATTERN = new RegExp(`${ESC}\\[[0-9;]*m`, 'g');

function plain(lines: string[]): string[] {
  return lines.map((line) => line.replace(ANSI_PATTERN, ''));
}

describe('ToolCallBlock', () => {
  it('renders the tool name and a compact args summary on start', () => {
    const block = new ToolCallBlock('read_page', { path: 'docs/index.md' });
    const lines = plain(block.render(60));
    const text = lines.join('\n');
    expect(text).toContain('› read_page');
    expect(text).toContain('docs/index.md');
  });

  it('appends the text result after completion', () => {
    const block = new ToolCallBlock('read_page', { path: 'docs/index.md' });
    block.complete(
      { content: [{ type: 'text', text: 'The page content.' }] },
      false,
    );
    const text = plain(block.render(60)).join('\n');
    expect(text).toContain('The page content.');
  });

  it('marks failed tools with the error style and message', () => {
    const block = new ToolCallBlock('read_page', { path: 'missing.md' });
    block.complete(
      { content: [{ type: 'text', text: 'Not found' }] },
      true,
    );

    const rendered = block.render(60);
    const joined = rendered.join('\n');
    // Error background is 256-color code 52; success would be 22.
    expect(joined).toContain('\x1b[48;5;52m');
    expect(joined).not.toContain('\x1b[48;5;22m');
    expect(plain(rendered).join('\n')).toContain('Not found');
  });

  it('keeps the pending style until complete() is called', () => {
    const block = new ToolCallBlock('read_page', { path: 'x.md' });
    const joined = block.render(60).join('\n');
    expect(joined).toContain('\x1b[48;5;236m'); // pending background
  });
});
