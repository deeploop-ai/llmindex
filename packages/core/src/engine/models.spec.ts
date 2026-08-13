import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAssistantMessageEventStream, type Context, type Model } from '@earendil-works/pi-ai';
import { MossbaseError } from '../errors.js';
import {
  createRetryStreamFn,
  createTemperatureStreamFn,
  getProvider,
  parseModelOverride,
  resolvePiModel,
} from './models.js';

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
});

const FAKE_MODEL: Model<any> = {
  id: 'faux-1',
  name: 'Faux Model',
  api: 'faux',
  provider: 'faux',
  baseUrl: 'http://localhost:0',
  reasoning: false,
  input: ['text'],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 128000,
  maxTokens: 16384,
};

const CONTEXT: Context = { systemPrompt: 'sys', messages: [] };

describe('resolvePiModel', () => {
  it('throws MISSING_API_KEY when env var is unset', () => {
    delete process.env.ANTHROPIC_API_KEY;

    expect(() =>
      resolvePiModel({ provider: 'anthropic', model: 'claude-haiku-4-5' }),
    ).toThrow(MossbaseError);
  });

  it('resolves an anthropic model when key is present', () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';

    const resolved = resolvePiModel({
      provider: 'anthropic',
      model: 'claude-haiku-4-5',
    });

    expect(resolved.model).toBeDefined();
    expect(resolved.model.id).toBe('claude-haiku-4-5');
    expect(resolved.model.provider).toBe('anthropic');
    expect(typeof resolved.streamFn).toBe('function');
    expect(resolved.getApiKey?.('anthropic')).toBe('test-key');
  });

  it('builds an openai-completions literal routed to the registered completions provider', () => {
    process.env.DEEPSEEK_API_KEY = 'test-key';

    const resolved = resolvePiModel({
      provider: 'openai',
      model: 'deepseek-v4-flash',
      base_url: 'https://api.deepseek.com/v1',
      api_key_env: 'DEEPSEEK_API_KEY',
    });

    expect(resolved.model.id).toBe('deepseek-v4-flash');
    expect(resolved.model.provider).toBe('openai-compatible');
    expect(resolved.model.api).toBe('openai-completions');
    expect(resolved.model.baseUrl).toBe('https://api.deepseek.com/v1');
    expect(resolved.getApiKey?.('openai-compatible')).toBe('test-key');
  });

  it('routes the base_url model to a registered completions provider id', () => {
    process.env.DEEPSEEK_API_KEY = 'test-key';

    const resolved = resolvePiModel({
      provider: 'openai',
      model: 'deepseek-v4-flash',
      base_url: 'https://api.deepseek.com/v1',
      api_key_env: 'DEEPSEEK_API_KEY',
    });

    // `Models.streamSimple` dispatches on `model.provider`; the provider must be
    // registered with the completions API, otherwise the literal would be routed
    // to the single responses-API implementation at `<baseUrl>/responses`.
    const provider = getProvider(resolved.model.provider);
    expect(provider).toBeDefined();
    expect(provider?.id).toBe('openai-compatible');
  });

  it('honors a custom api_key_env name', () => {
    delete process.env.OPENAI_API_KEY;
    process.env.MY_CUSTOM_KEY = 'custom-key';

    const resolved = resolvePiModel({
      provider: 'openai',
      model: 'gpt-4.1-mini',
      api_key_env: 'MY_CUSTOM_KEY',
    });

    expect(resolved.getApiKey?.('openai')).toBe('custom-key');
  });
});

describe('createRetryStreamFn', () => {
  it('injects maxRetries: 4 while preserving other options', () => {
    const streamSimple = vi.fn(() => createAssistantMessageEventStream());
    const streamFn = createRetryStreamFn(streamSimple as never);

    streamFn(FAKE_MODEL, CONTEXT, { temperature: 0.2 });

    expect(streamSimple).toHaveBeenCalledWith(
      FAKE_MODEL,
      CONTEXT,
      expect.objectContaining({ maxRetries: 4, temperature: 0.2 }),
    );
  });
});

describe('createTemperatureStreamFn', () => {
  it('injects the temperature while preserving other options', () => {
    const streamSimple = vi.fn(() => createAssistantMessageEventStream());
    const streamFn = createTemperatureStreamFn(streamSimple as never, 0.7);

    streamFn(FAKE_MODEL, CONTEXT, { maxRetries: 4 });

    expect(streamSimple).toHaveBeenCalledWith(
      FAKE_MODEL,
      CONTEXT,
      expect.objectContaining({ temperature: 0.7, maxRetries: 4 }),
    );
  });
});

describe('parseModelOverride', () => {
  it('parses provider/model format', () => {
    expect(parseModelOverride('openai/gpt-4.1-mini')).toEqual({
      provider: 'openai',
      model: 'gpt-4.1-mini',
    });
  });

  it('includes base_url when provided', () => {
    expect(
      parseModelOverride('openai/deepseek-chat', 'https://api.deepseek.com/v1'),
    ).toEqual({
      provider: 'openai',
      model: 'deepseek-chat',
      base_url: 'https://api.deepseek.com/v1',
    });
  });

  it('rejects invalid format', () => {
    try {
      parseModelOverride('invalid');
      expect.unreachable('should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(MossbaseError);
      expect((error as MossbaseError).code).toBe('INVALID_ARGUMENT');
    }
  });

  it('rejects unsupported provider', () => {
    try {
      parseModelOverride('gemini/gemini-pro');
      expect.unreachable('should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(MossbaseError);
      expect((error as MossbaseError).code).toBe('INVALID_ARGUMENT');
    }
  });
});
