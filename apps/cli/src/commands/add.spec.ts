import { describe, expect, it } from 'vitest';
import { mainCommand, shouldLaunchShell } from '../cli.js';
import { ingestCommand } from './ingest.js';

describe('add command', () => {
  it('is registered as an alias of ingest', () => {
    const subs = (mainCommand.subCommands ?? {}) as Record<string, unknown>;
    expect(subs['add']).toBe(ingestCommand);
  });

  it('does not fall through to the shell REPL', () => {
    expect(shouldLaunchShell(['add'])).toBe(false);
  });
});
