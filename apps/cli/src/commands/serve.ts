import { defineCommand } from 'citty';
import { mcpCommand } from './mcp.js';

export const serveCommand = defineCommand({
  meta: {
    name: 'serve',
    description: 'Start the MCP server on stdio (alias for "mossbase mcp")',
  },
  args: mcpCommand.args,
  async run(context) {
    await mcpCommand.run?.(context);
  },
});
