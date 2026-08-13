import type { SourceAdapter, SourceKind } from '../adapters/types.js';
import { MossbaseError } from '../errors.js';
import { checkSourceContent } from '../validation/content-heuristics.js';
import {
  createValidateToolRegistry,
  type ValidationReportState,
} from '../tools/validate-tools.js';
import { buildSystemPrompt, createPromptContext } from './context.js';
import { defaultSessionDir, runMossbaseAgent } from './agent-factory.js';
import {
  assertNoInjection,
  withHardening,
  wrapUserContent,
} from './prompt-safety.js';
import {
  createRunnerSetup,
  createSourceForIngest,
  inferSourceKind,
  resolveRunnerModel,
  vaultExists,
} from './runner-setup.js';
import type { ValidateRunOptions, ValidateRunResult } from './types.js';

const VALIDATE_MAX_STEPS = 8;

async function readAllSourceText(source: SourceAdapter): Promise<string> {
  const items = await source.listItems();
  const parts: string[] = [];
  for (const item of items) {
    const content = await source.readItem(item.id);
    parts.push(content.text);
  }
  return parts.join('\n\n');
}

function buildValidatePrompt(opts: {
  sourceUri: string;
  originalSource: string;
  extracted: boolean;
  wrappedSource: string;
}): string {
  return [
    'Validate whether the following source is suitable for knowledge-base ingestion.',
    '',
    `Source to review: ${opts.sourceUri}`,
    opts.originalSource !== opts.sourceUri
      ? `Original URI: ${opts.originalSource}`
      : '',
    `Already extracted: ${opts.extracted ? 'yes' : 'no'}`,
    '',
    'Source content:',
    opts.wrappedSource,
    '',
    'Read the source, then call report_validation with your verdict.',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function runValidate(
  opts: ValidateRunOptions,
): Promise<ValidateRunResult> {
  if (!vaultExists(opts.vaultRoot)) {
    throw new MossbaseError(
      'VAULT_NOT_FOUND',
      `No vault found at ${opts.vaultRoot}`,
    );
  }

  const sourceKind: SourceKind | 'auto' =
    opts.kind === undefined || opts.kind === 'auto'
      ? inferSourceKind(opts.source)
      : opts.kind;
  const source = createSourceForIngest(opts.source, sourceKind);
  const setup = createRunnerSetup({
    vaultRoot: opts.vaultRoot,
    source,
  });

  const text = await readAllSourceText(source);
  const heuristic = checkSourceContent(text);

  if (heuristic.blocking) {
    return {
      approved: false,
      summary: 'Source content failed automated pre-ingest checks.',
      issues: heuristic.issues,
      method: 'heuristic',
      status: 'complete',
      text: heuristic.issues.join('\n'),
    };
  }

  const reportState: ValidationReportState = {};
  const tools = createValidateToolRegistry(setup.ctx, reportState);

  const wrappedSource = wrapUserContent(text, 'user_document');
  const injectionHardening = assertNoInjection(text);

  const promptCtx = createPromptContext(opts.vaultRoot, setup.config);
  const system = withHardening(
    buildSystemPrompt({
      ...promptCtx,
      prompt: 'validate',
      extra: {
        source_uri: opts.source,
        source_kind: sourceKind,
        extracted: opts.extracted ? 'yes' : 'no',
        heuristic_notes: '_No automated blocking issues detected._',
      },
    }),
    injectionHardening,
  );

  const model = resolveRunnerModel(setup.config, 'flash', opts.model);

  const agentResult = await runMossbaseAgent({
    model,
    systemPrompt: system,
    prompt: buildValidatePrompt({
      sourceUri: opts.source,
      originalSource: opts.originalSource ?? opts.source,
      extracted: opts.extracted ?? false,
      wrappedSource,
    }),
    tools: Object.values(tools),
    maxTurns: VALIDATE_MAX_STEPS,
    temperature: setup.config.agent.temperature,
    abortSignal: opts.abortSignal,
    onEvent: opts.onEvent,
    vaultRoot: opts.vaultRoot,
    sessionDir: defaultSessionDir(opts.vaultRoot),
    sessionTask: 'validate',
  });

  const report = reportState.report;

  if (!report) {
    return {
      approved: false,
      summary: 'Validation agent did not submit a verdict.',
      issues: [
        'The validation agent finished without calling report_validation.',
        'Ingest was aborted as a precaution.',
      ],
      method: 'agent',
      status: agentResult.status,
      text: agentResult.text,
      messages: agentResult.messages,
    };
  }

  return {
    approved: report.approved && agentResult.status === 'complete',
    summary: report.summary,
    issues:
      agentResult.status === 'complete'
        ? report.issues
        : [
            ...report.issues,
            `Validation agent did not complete successfully (status: ${agentResult.status}).`,
          ],
    method: 'agent',
    status: agentResult.status,
    text: agentResult.text,
    messages: agentResult.messages,
  };
}
