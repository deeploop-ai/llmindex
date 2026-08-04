import { describe, expect, it } from 'vitest';
import { mainCommand, shouldLaunchShell } from '../cli.js';
import { webCommand } from './web.js';

describe('web command', () => {
  it('is registered as a subcommand', () => {
    const subs = (mainCommand.subCommands ?? {}) as Record<string, unknown>;
    expect(subs['web']).toBe(webCommand);
  });

  it('does not fall through to the shell REPL', () => {
    expect(shouldLaunchShell(['web'])).toBe(false);
  });
});
