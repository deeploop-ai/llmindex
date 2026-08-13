import type { AgentTool } from '@earendil-works/pi-agent-core';
import { Type, type Static } from 'typebox';
import type { ToolContext } from './context.js';
import { toAgentToolResult } from './define-tool.js';
import { createListSourcesTool, createReadSourceTool } from './page-tools.js';

export const reportValidationSchema = Type.Object({
  approved: Type.Boolean({
    description: 'True when content is suitable for knowledge-base ingestion',
  }),
  summary: Type.String({ description: 'One-sentence verdict for the user' }),
  issues: Type.Array(Type.String(), {
    description: 'Specific problems; empty when approved is true',
  }),
});

export type ValidationReport = Static<typeof reportValidationSchema>;

export interface ValidationReportState {
  report?: ValidationReport;
}

export function createReportValidationTool(
  state: ValidationReportState,
): AgentTool<typeof reportValidationSchema> {
  return {
    name: 'report_validation',
    label: 'Report validation verdict',
    description:
      'Submit the final validation verdict. Call exactly once after reviewing the source.',
    parameters: reportValidationSchema,
    execute: async (_toolCallId, input) => {
      state.report = input;
      return toAgentToolResult({ recorded: true });
    },
  };
}

export function createValidateToolRegistry(
  ctx: ToolContext,
  state: ValidationReportState,
): Record<string, AgentTool> {
  return {
    read_source: createReadSourceTool(ctx),
    list_sources: createListSourcesTool(ctx),
    report_validation: createReportValidationTool(state),
  };
}
