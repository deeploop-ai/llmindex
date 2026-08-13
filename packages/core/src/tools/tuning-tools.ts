import type { AgentTool } from '@earendil-works/pi-agent-core';
import { Type, type Static } from 'typebox';
import type { ToolContext } from './context.js';
import { applyDefaults, toAgentToolResult } from './define-tool.js';
import {
  createListPagesTool,
  createReadIndexTool,
  createReadSourceTool,
  createFetchUrlTool,
} from './page-tools.js';

export const tuningReportSchema = Type.Object({
  summary: Type.String(),
  emphasis: Type.Optional(Type.Array(Type.String(), { default: [] })),
  skip_patterns: Type.Optional(Type.Array(Type.String(), { default: [] })),
  cross_link_targets: Type.Optional(
    Type.Array(Type.String(), { default: [] }),
  ),
  pack_hints: Type.Optional(Type.Array(Type.String(), { default: [] })),
  proposed_pages: Type.Optional(
    Type.Array(
      Type.Object({
        path: Type.String(),
        action: Type.Union([Type.Literal('create'), Type.Literal('update')]),
      }),
      { default: [] },
    ),
  ),
  confidence: Type.Optional(
    Type.Union(
      [Type.Literal('high'), Type.Literal('medium'), Type.Literal('low')],
      { default: 'medium' },
    ),
  ),
});

export type TuningReport = Static<typeof tuningReportSchema>;

export interface TuningReportState {
  report?: TuningReport;
}

export function createReportTuningTool(
  state: TuningReportState,
): AgentTool<typeof tuningReportSchema> {
  return {
    name: 'report_tuning',
    label: 'Report tuning plan',
    description: 'Submit the ingest tuning plan. Call exactly once.',
    parameters: tuningReportSchema,
    execute: async (_toolCallId, input) => {
      state.report = applyDefaults(tuningReportSchema, input);
      return toAgentToolResult({ recorded: true });
    },
  };
}

export function createTuningToolRegistry(
  ctx: ToolContext,
  state: TuningReportState,
  allowFetch: boolean,
): Record<string, AgentTool> {
  const tools: Record<string, AgentTool> = {
    list_pages: createListPagesTool(ctx),
    read_index: createReadIndexTool(ctx),
    read_source: createReadSourceTool(ctx),
    report_tuning: createReportTuningTool(state),
  };
  if (allowFetch) {
    tools.fetch_url = createFetchUrlTool(ctx);
  }
  return tools;
}

export function formatTuningOverlay(report: TuningReport): string {
  const emphasis = report.emphasis ?? [];
  const skipPatterns = report.skip_patterns ?? [];
  const crossLinkTargets = report.cross_link_targets ?? [];
  const packHints = report.pack_hints ?? [];
  const proposedPages = report.proposed_pages ?? [];
  const lines = [
    `**Summary:** ${report.summary}`,
    `**Confidence:** ${report.confidence ?? 'medium'}`,
  ];
  if (emphasis.length > 0) {
    lines.push(`**Emphasis:** ${emphasis.join('; ')}`);
  }
  if (skipPatterns.length > 0) {
    lines.push(`**Skip:** ${skipPatterns.join('; ')}`);
  }
  if (crossLinkTargets.length > 0) {
    lines.push(`**Cross-link targets:** ${crossLinkTargets.join(', ')}`);
  }
  if (packHints.length > 0) {
    lines.push(`**Hints:** ${packHints.join('; ')}`);
  }
  if (proposedPages.length > 0) {
    lines.push('**Proposed pages:**');
    for (const page of proposedPages) {
      lines.push(`- ${page.action}: \`${page.path}\``);
    }
  }
  return lines.join('\n');
}
