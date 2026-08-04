import {
  generateText,
  streamText,
  APICallError,
  TypeValidationError,
  InvalidResponseDataError,
  type ToolSet,
} from 'ai';
import { ZodError } from 'zod';
import { MossbaseError } from '../errors.js';

export interface LlmRetryConfig {
  /** Maximum number of retry attempts. Default: 4. */
  maxRetries?: number;
  /** Delay between retries in milliseconds. Default: 1000. */
  retryDelayMs?: number;
  /** Sleep implementation; inject a no-op in tests to keep them fast. */
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_MAX_RETRIES = 4;
const DEFAULT_RETRY_DELAY_MS = 1000;

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function isRetryableError(error: unknown): boolean {
  if (error instanceof Error && error.name === 'AbortError') {
    return false;
  }

  // Zod / schema validation errors are client-side and should not be retried.
  if (
    TypeValidationError.isInstance(error) ||
    InvalidResponseDataError.isInstance(error) ||
    error instanceof ZodError
  ) {
    return false;
  }

  if (APICallError.isInstance(error)) {
    const { statusCode, isRetryable } = error;

    if (statusCode === 429 || (statusCode !== undefined && statusCode >= 500)) {
      return true;
    }

    // 401/403/404 and other non-retryable client errors fail fast.
    if (
      statusCode === 401 ||
      statusCode === 403 ||
      statusCode === 404 ||
      (statusCode !== undefined && statusCode < 500)
    ) {
      return false;
    }

    // Network-level APICallError without a status code: rely on provider hint,
    // defaulting to retryable.
    return isRetryable ?? true;
  }

  // Treat unknown errors (e.g. plain network timeouts) as retryable.
  return true;
}

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function classifyError(error: unknown): MossbaseError {
  const message = formatErrorMessage(error);

  if (
    TypeValidationError.isInstance(error) ||
    InvalidResponseDataError.isInstance(error) ||
    error instanceof ZodError
  ) {
    return new MossbaseError('LLM_ERROR', `LLM schema validation failed: ${message}`);
  }

  if (APICallError.isInstance(error)) {
    const statusCode = error.statusCode;
    if (statusCode === 401 || statusCode === 403 || statusCode === 404) {
      return new MossbaseError(
        'LLM_ERROR',
        `LLM request failed (${statusCode}): ${message}`,
      );
    }
  }

  return new MossbaseError('LLM_ERROR', `LLM request failed: ${message}`);
}

async function withRetry<T>(
  operation: () => T | Promise<T>,
  retryConfig: LlmRetryConfig = {},
): Promise<T> {
  const maxRetries = retryConfig.maxRetries ?? DEFAULT_MAX_RETRIES;
  const retryDelayMs = retryConfig.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const sleep = retryConfig.sleep ?? defaultSleep;

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;

      if (!isRetryableError(error) || attempt === maxRetries) {
        throw classifyError(error);
      }

      await sleep(retryDelayMs);
    }
  }

  // Unreachable: the loop always returns or throws. Kept for type safety.
  throw classifyError(lastError);
}

export async function generateTextWithRetry<TOOLS extends ToolSet>(
  options: Parameters<typeof generateText<TOOLS>>[0],
  retryConfig?: LlmRetryConfig,
): Promise<Awaited<ReturnType<typeof generateText<TOOLS>>>> {
  return withRetry(
    () => generateText<TOOLS>({ ...options, maxRetries: 0 }),
    retryConfig,
  );
}

export async function streamTextWithRetry<TOOLS extends ToolSet>(
  options: Parameters<typeof streamText<TOOLS>>[0],
  retryConfig?: LlmRetryConfig,
): Promise<ReturnType<typeof streamText<TOOLS>>> {
  return withRetry(
    () => streamText<TOOLS>({ ...options, maxRetries: 0 }),
    retryConfig,
  );
}
