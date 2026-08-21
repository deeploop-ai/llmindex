import { consola } from 'consola';
import { MossbaseError, type AgentEvent } from '@mossbase/core';
import { ExitCode, type ExitCodeValue } from '../exit-codes.js';

export function handleCommandError(error: unknown): never {
  if (error instanceof MossbaseError) {
    consola.error(`[${error.code}] ${error.message}`);
    const code = mapMossbaseErrorToExit(error);
    process.exit(code);
  }

  if (error instanceof Error) {
    consola.error(error.message);
    process.exit(ExitCode.RUNTIME_ERROR);
  }

  consola.error(String(error));
  process.exit(ExitCode.RUNTIME_ERROR);
}

function mapMossbaseErrorToExit(error: MossbaseError): ExitCodeValue {
  switch (error.code) {
    case 'VAULT_NOT_FOUND':
    case 'VAULT_EXISTS':
    case 'OKF_VALIDATION_ERROR':
    case 'POLICY_VIOLATION':
    case 'BUDGET_EXCEEDED':
      return ExitCode.USER_ERROR;
    case 'MISSING_API_KEY':
    case 'GIT_ERROR':
    case 'FETCH_ERROR':
    case 'SOURCE_ERROR':
    case 'OKF_DOCUMENT_ERROR':
      return ExitCode.RUNTIME_ERROR;
    case 'AGENT_INCOMPLETE':
      return ExitCode.AGENT_INCOMPLETE;
    default:
      return ExitCode.RUNTIME_ERROR;
  }
}

export function logAgentStep(toolName: string, input: unknown): void {
  consola.info(`→ ${toolName}`, input ?? '');
}

/** Build an `onEvent` handler that prints tool-call activity like before. */
export function createStepEventLogger(): (event: AgentEvent) => void {
  return (event) => {
    if (event.type === 'tool_execution_start') {
      logAgentStep(event.toolName, event.args);
    } else if (event.type === 'tool_execution_end' && event.isError) {
      const result = event.result as { content?: unknown[] } | null | undefined;
      const detail = (result?.content ?? [])
        .filter((block): block is { type: string; text?: string } =>
          Boolean(
            block &&
              typeof block === 'object' &&
              'type' in block &&
              (block as { type: string }).type === 'text',
          ),
        )
        .map((block) => block.text ?? '')
        .join('');
      consola.warn(`→ ${event.toolName} failed: ${detail || 'tool error'}`);
    }
  };
}
