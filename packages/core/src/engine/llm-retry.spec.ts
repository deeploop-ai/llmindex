import { describe, expect, it, vi } from 'vitest';
import { APICallError, type StreamTextResult, type ToolSet } from 'ai';
import { ZodError } from 'zod';
import { MossbaseError } from '../errors.js';
import {
  generateTextWithRetry,
  streamTextWithRetry,
  type LlmRetryConfig,
} from './llm-retry.js';

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  return {
    ...actual,
    generateText: vi.fn(),
    streamText: vi.fn(),
  };
});

import { generateText, streamText } from 'ai';

const mockedGenerateText = vi.mocked(generateText);
const mockedStreamText = vi.mocked(streamText);

beforeEach(() => {
  vi.clearAllMocks();
});

function noOpSleep(): Promise<void> {
  return Promise.resolve();
}

function apiError(statusCode: number, isRetryable?: boolean): APICallError {
  return new APICallError({
    message: `HTTP ${statusCode}`,
    url: 'https://api.example.com/v1/chat',
    requestBodyValues: {},
    statusCode,
    isRetryable,
  });
}

function retryConfig(
  overrides: Omit<LlmRetryConfig, 'sleep'> = {},
): LlmRetryConfig {
  return { sleep: noOpSleep, ...overrides };
}

describe('generateTextWithRetry', () => {
  it('retries once on 429 and succeeds', async () => {
    mockedGenerateText
      .mockRejectedValueOnce(apiError(429))
      .mockResolvedValueOnce({
        text: 'Ok.',
        finishReason: 'stop',
        steps: [],
      } as Awaited<ReturnType<typeof generateText>>);

    const result = await generateTextWithRetry(
      {
        model: { modelId: 'mock' } as never,
        prompt: 'hello',
      },
      retryConfig(),
    );

    expect(result.text).toBe('Ok.');
    expect(mockedGenerateText).toHaveBeenCalledTimes(2);
    expect(mockedGenerateText).toHaveBeenLastCalledWith(
      expect.objectContaining({ maxRetries: 0, prompt: 'hello' }),
    );
  });

  it('does not retry 401 and throws MossbaseError', async () => {
    mockedGenerateText.mockRejectedValue(apiError(401));

    await expect(
      generateTextWithRetry(
        { model: { modelId: 'mock' } as never, prompt: 'hello' },
        retryConfig(),
      ),
    ).rejects.toThrow(MossbaseError);

    expect(mockedGenerateText).toHaveBeenCalledTimes(1);

    try {
      await generateTextWithRetry(
        { model: { modelId: 'mock' } as never, prompt: 'hello' },
        retryConfig(),
      );
    } catch (error) {
      expect(error).toBeInstanceOf(MossbaseError);
      expect((error as MossbaseError).code).toBe('LLM_ERROR');
      expect((error as MossbaseError).message).toContain('401');
    }
  });

  it('does not retry 403', async () => {
    mockedGenerateText.mockRejectedValue(apiError(403));

    await expect(
      generateTextWithRetry(
        { model: { modelId: 'mock' } as never, prompt: 'hello' },
        retryConfig(),
      ),
    ).rejects.toThrow(MossbaseError);

    expect(mockedGenerateText).toHaveBeenCalledTimes(1);
  });

  it('does not retry 404', async () => {
    mockedGenerateText.mockRejectedValue(apiError(404));

    await expect(
      generateTextWithRetry(
        { model: { modelId: 'mock' } as never, prompt: 'hello' },
        retryConfig(),
      ),
    ).rejects.toThrow(MossbaseError);

    expect(mockedGenerateText).toHaveBeenCalledTimes(1);
  });

  it('retries up to 4 times on 5xx and then throws', async () => {
    mockedGenerateText.mockRejectedValue(apiError(503));

    await expect(
      generateTextWithRetry(
        { model: { modelId: 'mock' } as never, prompt: 'hello' },
        retryConfig(),
      ),
    ).rejects.toThrow(MossbaseError);

    // initial + 4 retries
    expect(mockedGenerateText).toHaveBeenCalledTimes(5);
  });

  it('retries up to 4 times on network errors and then throws', async () => {
    mockedGenerateText.mockRejectedValue(new Error('ECONNRESET'));

    await expect(
      generateTextWithRetry(
        { model: { modelId: 'mock' } as never, prompt: 'hello' },
        retryConfig(),
      ),
    ).rejects.toThrow(MossbaseError);

    expect(mockedGenerateText).toHaveBeenCalledTimes(5);
  });

  it('does not retry ZodError and throws MossbaseError', async () => {
    const zodError = new ZodError([
      { code: 'invalid_type', expected: 'string', received: 'number', path: ['x'], message: 'Expected string, received number' },
    ]);
    mockedGenerateText.mockRejectedValue(zodError);

    await expect(
      generateTextWithRetry(
        { model: { modelId: 'mock' } as never, prompt: 'hello' },
        retryConfig(),
      ),
    ).rejects.toThrow(MossbaseError);

    expect(mockedGenerateText).toHaveBeenCalledTimes(1);
  });
});

describe('streamTextWithRetry', () => {
  function fakeStreamResult(): StreamTextResult<ToolSet, never> {
    return {
      textStream: (async function* () {
        yield 'Hi';
      })(),
      finishReason: Promise.resolve('stop'),
    } as unknown as StreamTextResult<ToolSet, never>;
  }

  it('retries once on 429 and succeeds', async () => {
    mockedStreamText
      .mockImplementationOnce(() => {
        throw apiError(429);
      })
      .mockImplementationOnce(() => fakeStreamResult());

    const result = await streamTextWithRetry(
      { model: { modelId: 'mock' } as never, prompt: 'hello' },
      retryConfig(),
    );

    expect(result.finishReason).toBeInstanceOf(Promise);
    expect(mockedStreamText).toHaveBeenCalledTimes(2);
    expect(mockedStreamText).toHaveBeenLastCalledWith(
      expect.objectContaining({ maxRetries: 0, prompt: 'hello' }),
    );
  });

  it('does not retry 401 and throws MossbaseError', async () => {
    mockedStreamText.mockImplementation(() => {
      throw apiError(401);
    });

    await expect(
      streamTextWithRetry(
        { model: { modelId: 'mock' } as never, prompt: 'hello' },
        retryConfig(),
      ),
    ).rejects.toThrow(MossbaseError);

    expect(mockedStreamText).toHaveBeenCalledTimes(1);
  });

  it('retries up to 4 times and then throws', async () => {
    mockedStreamText.mockImplementation(() => {
      throw apiError(500);
    });

    await expect(
      streamTextWithRetry(
        { model: { modelId: 'mock' } as never, prompt: 'hello' },
        retryConfig(),
      ),
    ).rejects.toThrow(MossbaseError);

    expect(mockedStreamText).toHaveBeenCalledTimes(5);
  });
});
