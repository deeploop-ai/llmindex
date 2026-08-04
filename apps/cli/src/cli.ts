import { defineCommand } from 'citty';
import { initCommand } from './commands/init.js';
import { ingestCommand } from './commands/ingest.js';
import { queryCommand } from './commands/query.js';
import { lintCommand } from './commands/lint.js';
import { approveCommand } from './commands/approve.js';
import { rejectCommand } from './commands/reject.js';
import { statusCommand } from './commands/status.js';
import { graphCommand } from './commands/graph.js';
import { mcpCommand } from './commands/mcp.js';
import { serveCommand } from './commands/serve.js';
import { webCommand } from './commands/web.js';
import { extractCommand } from './commands/extract.js';
import { skillCommand } from './commands/skill.js';
import { migrateCommand } from './commands/migrate.js';
import { packCommand } from './commands/pack.js';
import { rebuildCommand } from './commands/rebuild.js';
import { runShellRepl } from './tui/shell-repl.js';
import { CLI_VERSION } from './version.js';

const GLOBAL_FLAGS = new Set([
  '--version',
  '-v',
  '--help',
  '-h',
]);

export function shouldLaunchShell(rawArgs: string[]): boolean {
  if (process.env.MOSSBASE_NO_TUI === '1') {
    return false;
  }
  if (rawArgs.includes('--no-tui') || rawArgs.includes('--noTui')) {
    return false;
  }
  if (rawArgs.some((arg) => GLOBAL_FLAGS.has(arg))) {
    return false;
  }
  const subcommands = new Set([
    'init',
    'ingest',
    'add',
    'query',
    'lint',
    'approve',
    'reject',
    'status',
    'graph',
    'view',
    'mcp',
    'serve',
    'web',
    'extract',
    'skill',
    'migrate',
    'pack',
    'rebuild',
  ]);
  const positional = rawArgs.filter(
    (arg) => !arg.startsWith('-') && arg !== 'mossbase',
  );
  if (positional.length === 0) {
    return true;
  }
  return !subcommands.has(positional[0]);
}

export const mainCommand = defineCommand({
  meta: {
    name: 'mossbase',
    version: CLI_VERSION,
    description: 'Agent-native knowledge runtime',
  },
  args: {
    noTui: {
      type: 'boolean',
      alias: 'no-tui',
      description: 'Disable interactive shell when no subcommand is given',
      default: false,
    },
  },
  subCommands: {
    init: initCommand,
    ingest: ingestCommand,
    add: ingestCommand,
    query: queryCommand,
    lint: lintCommand,
    approve: approveCommand,
    reject: rejectCommand,
    status: statusCommand,
    graph: graphCommand,
    view: graphCommand,
    serve: serveCommand,
    web: webCommand,
    mcp: mcpCommand,
    extract: extractCommand,
    skill: skillCommand,
    migrate: migrateCommand,
    pack: packCommand,
    rebuild: rebuildCommand,
  },
});

export async function runCli(rawArgs: string[]): Promise<void> {
  if (shouldLaunchShell(rawArgs)) {
    await runShellRepl();
    return;
  }
  const { runMain } = await import('citty');
  await runMain(mainCommand, { rawArgs });
}
