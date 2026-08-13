import type { AgentTool } from '@earendil-works/pi-agent-core';
import type { TSchema } from 'typebox';

/** Read the TypeBox parameters (runtime JSON Schema) attached to a pi tool. */
export function getToolInputSchema(tool: AgentTool): TSchema {
  return tool.parameters;
}
