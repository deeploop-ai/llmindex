import { describe, expect, it } from 'vitest';
import type { LanguageModel, SystemModelMessage } from 'ai';
import { withCacheControl } from './cache-control.js';

function mockModel(provider: 'anthropic' | 'openai'): LanguageModel {
  return {
    provider,
    modelId: 'mock-model',
  } as unknown as LanguageModel;
}

describe('withCacheControl', () => {
  it('adds Anthropic cacheControl to a string system prompt', () => {
    const result = withCacheControl(mockModel('anthropic'), 'stable system prompt');

    expect(Array.isArray(result)).toBe(true);
    const messages = result as SystemModelMessage[];
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      role: 'system',
      content: 'stable system prompt',
      providerOptions: {
        anthropic: {
          cacheControl: { type: 'ephemeral' },
        },
      },
    });
  });

  it('leaves non-Anthropic providers unchanged for string prompts', () => {
    const system = 'do not cache me';
    expect(withCacheControl(mockModel('openai'), system)).toBe(system);
  });

  it('leaves string model IDs unchanged', () => {
    const system = 'plain prompt';
    expect(withCacheControl('anthropic/claude-sonnet-4-6', system)).toBe(
      system,
    );
  });

  it('adds cacheControl to the last system message of an array', () => {
    const messages: SystemModelMessage[] = [
      { role: 'system', content: 'prefix' },
      { role: 'system', content: 'stable suffix' },
    ];
    const result = withCacheControl(mockModel('anthropic'), messages);

    expect(result[0]).toEqual({ role: 'system', content: 'prefix' });
    expect(result[1]).toMatchObject({
      role: 'system',
      content: 'stable suffix',
      providerOptions: {
        anthropic: {
          cacheControl: { type: 'ephemeral' },
        },
      },
    });
  });

  it('preserves existing providerOptions when adding cacheControl', () => {
    const messages: SystemModelMessage[] = [
      {
        role: 'system',
        content: 'stable suffix',
        providerOptions: {
          anthropic: { metadata: { userId: 'u1' } },
        } as unknown as SystemModelMessage['providerOptions'],
      },
    ];
    const result = withCacheControl(mockModel('anthropic'), messages);

    expect(result[0]).toMatchObject({
      providerOptions: {
        anthropic: {
          metadata: { userId: 'u1' },
          cacheControl: { type: 'ephemeral' },
        },
      },
    });
  });

  it('returns an empty array unchanged', () => {
    expect(withCacheControl(mockModel('anthropic'), [])).toEqual([]);
  });
});
