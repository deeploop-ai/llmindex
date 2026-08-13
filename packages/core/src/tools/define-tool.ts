import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core';
import type { Static, TSchema } from 'typebox';
import { Value } from 'typebox/value';
import type { ToolContext } from './context.js';

export interface ToolDefinition<T extends TSchema> {
  name: string;
  label: string;
  description: string;
  parameters: T;
  execute: (args: Static<T>, ctx: ToolContext) => Promise<unknown>;
}

/** Convert a plain tool result payload into a pi `AgentToolResult`. */
export function toAgentToolResult(result: unknown): AgentToolResult<unknown> {
  const text =
    typeof result === 'string'
      ? result
      : JSON.stringify(result ?? {}, (_key, value) =>
          typeof value === 'bigint' ? String(value) : value,
        );
  return { content: [{ type: 'text', text }], details: result };
}

/**
 * Apply TypeBox `default` annotations to raw tool-call arguments. pi's
 * `validateToolArguments` coerces and checks but does not apply defaults, so
 * tools that read optional fields must normalize them here.
 */
export function applyDefaults<T extends TSchema>(
  parameters: T,
  args: unknown,
): Static<T> {
  return Value.Default(parameters, args) as Static<T>;
}

/**
 * pi-flavored tool builder. Wraps a TypeBox schema and a business-logic
 * executor into an `AgentTool`; throw on failure (the runtime converts throws
 * into `isError` tool results).
 *
 * The pi validator (`validateToolArguments`) coerces and checks but does not
 * apply `default` annotations, so fill them here with TypeBox `Value.Default`
 * before the executor runs.
 */
export function defineTool<T extends TSchema>(
  ctx: ToolContext,
  definition: ToolDefinition<T>,
): AgentTool<T> {
  return {
    name: definition.name,
    label: definition.label,
    description: definition.description,
    parameters: definition.parameters,
    execute: async (_toolCallId, args) => {
      const resolved = applyDefaults(definition.parameters, args);
      return toAgentToolResult(await definition.execute(resolved, ctx));
    },
  };
}
