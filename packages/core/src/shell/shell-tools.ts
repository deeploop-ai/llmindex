import type { AgentTool } from '@earendil-works/pi-agent-core';
import { Type, type Static } from 'typebox';
import type { ToolContext } from '../tools/context.js';
import { applyDefaults, toAgentToolResult } from '../tools/define-tool.js';
import type { ShellTaskProposal } from './session.js';

export const proposeTaskSchema = Type.Object({
  task: Type.Union([
    Type.Literal('ingest'),
    Type.Literal('query'),
    Type.Literal('lint'),
    Type.Literal('approve'),
    Type.Literal('reject'),
    Type.Literal('status'),
  ]),
  params: Type.Optional(
    Type.Record(Type.String(), Type.Unknown(), { default: {} }),
  ),
  rationale: Type.Optional(Type.String()),
});

export type ProposeTaskParams = Static<typeof proposeTaskSchema>;

export interface ShellProposalState {
  proposal?: ShellTaskProposal;
}

export function createProposeTaskTool(
  state: ShellProposalState,
): AgentTool<typeof proposeTaskSchema> {
  return {
    name: 'propose_task',
    label: 'Propose vault task',
    description:
      'Propose a vault task for user confirmation. Does not execute the task.',
    parameters: proposeTaskSchema,
    execute: async (_toolCallId, input) => {
      state.proposal = applyDefaults(
        proposeTaskSchema,
        input,
      ) as unknown as ShellTaskProposal;
      return toAgentToolResult({ proposed: true, task: input.task });
    },
  };
}

const getVaultStatusSchema = Type.Object({});

export function createGetVaultStatusTool(ctx: ToolContext): AgentTool<typeof getVaultStatusSchema> {
  return {
    name: 'get_vault_status',
    label: 'Get vault status',
    description: 'Get vault page count, schema pack, and git branch summary.',
    parameters: getVaultStatusSchema,
    execute: async () => {
      const pages = await ctx.store.listPages();
      const branch = ctx.config.git.enabled
        ? await ctx.git.getCurrentBranch().catch(() => 'unknown')
        : 'git-disabled';
      return toAgentToolResult({
        name: ctx.config.name,
        schemaPack: ctx.config.schema_pack,
        pageCount: pages.length,
        gitBranch: branch,
      });
    },
  };
}

const getRecentLogSchema = Type.Object({
  lines: Type.Optional(
    Type.Integer({ minimum: 1, maximum: 20, default: 5 }),
  ),
});

export function createGetRecentLogTool(ctx: ToolContext): AgentTool<typeof getRecentLogSchema> {
  return {
    name: 'get_recent_log',
    label: 'Get recent log',
    description: 'Read recent entries from log.md.',
    parameters: getRecentLogSchema,
    execute: async (_toolCallId, input) => {
      const { lines } = applyDefaults(getRecentLogSchema, input);
      const content = await ctx.store.readLog();
      const tail = content.split('\n').filter(Boolean).slice(-(lines ?? 5));
      return toAgentToolResult({ lines: tail });
    },
  };
}

export function createShellToolRegistry(
  ctx: ToolContext,
  state: ShellProposalState,
): Record<string, AgentTool> {
  return {
    get_vault_status: createGetVaultStatusTool(ctx),
    get_recent_log: createGetRecentLogTool(ctx),
    propose_task: createProposeTaskTool(state),
  };
}
