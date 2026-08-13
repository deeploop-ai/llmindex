import { describe, expect, it } from 'vitest';
import { mainCommand, shouldLaunchShell } from '../cli.js';
import { vaultCommand } from './vault.js';

describe('vault command', () => {
  it('is registered as a subcommand', () => {
    const subs = (mainCommand.subCommands ?? {}) as Record<string, unknown>;
    expect(subs['vault']).toBe(vaultCommand);
  });

  it('exposes list, add, remove and set-default subcommands', () => {
    const subs = (vaultCommand.subCommands ?? {}) as Record<string, unknown>;
    expect(Object.keys(subs).sort()).toEqual([
      'add',
      'list',
      'remove',
      'set-default',
    ]);
  });

  it('does not fall through to the shell REPL', () => {
    expect(shouldLaunchShell(['vault', 'list'])).toBe(false);
  });
});
