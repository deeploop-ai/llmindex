import { describe, expect, it } from 'vitest';
import { Transcript } from './transcript.js';

const ESC = String.fromCharCode(27);
const ANSI_PATTERN = new RegExp(`${ESC}\\[[0-9;]*m`, 'g');

function plain(lines: string[]): string[] {
  // Strip ANSI escape sequences so assertions read the visible text.
  return lines.map((line) => line.replace(ANSI_PATTERN, ''));
}

describe('Transcript', () => {
  it('appends static message lines with role labels', () => {
    const transcript = new Transcript();
    transcript.appendUser('hello');
    transcript.appendSystem('running', 'ingest');
    transcript.appendError('boom');

    const lines = plain(transcript.render(40));
    expect(lines.join('\n')).toContain('you');
    expect(lines.join('\n')).toContain('hello');
    expect(lines.join('\n')).toContain('· (ingest)');
    expect(lines.join('\n')).toContain('running');
    expect(lines.join('\n')).toContain('!');
    expect(lines.join('\n')).toContain('boom');
  });

  it('streams text_delta tokens into a single growing block', () => {
    const transcript = new Transcript();
    transcript.appendStreamDelta('Hello ');
    transcript.appendStreamDelta('world');

    const lines = plain(transcript.render(60));
    expect(lines.join('\n')).toContain('Hello world');
  });

  it('starts a fresh streaming block after resetStream', () => {
    const transcript = new Transcript();
    transcript.appendStreamDelta('first');
    transcript.resetStream();
    transcript.appendStreamDelta('second');

    const lines = plain(transcript.render(60));
    expect(lines.join('\n')).toContain('first');
    expect(lines.join('\n')).toContain('second');
  });

  it('renders assistant content as markdown', () => {
    const transcript = new Transcript();
    transcript.appendAssistant('**bold** and `code`');

    const lines = transcript.render(60);
    const joined = lines.join('\n');
    expect(joined).toContain('mossbase');
    expect(joined).toContain('\x1b[1m'); // bold ANSI from markdown theme
    expect(plain(lines).join('\n')).toContain('bold');
  });

  it('truncates long content to the configured cap', () => {
    const transcript = new Transcript();
    transcript.appendSystem('x'.repeat(5000));

    // Strip ANSI + all whitespace (the Text component pads lines to width).
    const text = plain(transcript.render(5000))
      .join('\n')
      .replace(/\s/g, '');
    // label ('·') + 4000 chars + ellipsis
    expect(text).toHaveLength(4002);
    expect(text.endsWith('x…')).toBe(true);
  });

  it('keeps only the last MAX_VISIBLE_ENTRIES blocks', () => {
    const transcript = new Transcript();
    for (let i = 0; i < 50; i += 1) {
      transcript.appendSystem(`entry-${i}`);
    }
    const text = plain(transcript.render(60)).join('\n');
    expect(text).toContain('entry-49');
    expect(text).not.toContain('entry-0');
  });
});
