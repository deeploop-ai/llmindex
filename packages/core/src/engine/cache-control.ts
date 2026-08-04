import type { LanguageModel, SystemModelMessage } from 'ai';

const ANTHROPIC_CACHE_CONTROL = {
  anthropic: {
    cacheControl: { type: 'ephemeral' as const },
  },
};

function isAnthropicProvider(provider: LanguageModel): boolean {
  if (provider == null || typeof provider !== 'object') {
    return false;
  }
  return (
    'provider' in provider &&
    (provider as { provider?: unknown }).provider === 'anthropic'
  );
}

/**
 * Add an Anthropic prompt-caching breakpoint to a system prompt or system
 * message list. Non-Anthropic providers are returned unchanged.
 *
 * For Anthropic models, the AI SDK accepts `providerOptions.anthropic.cacheControl`
 * on `SystemModelMessage` objects (or message parts). Caching the stable system
 * prefix avoids re-processing it on every agent step.
 */
export function withCacheControl(
  provider: LanguageModel,
  messagesOrSystem: string,
): string | SystemModelMessage[];
export function withCacheControl(
  provider: LanguageModel,
  messagesOrSystem: SystemModelMessage[],
): SystemModelMessage[];
export function withCacheControl(
  provider: LanguageModel,
  messagesOrSystem: string | SystemModelMessage[],
): string | SystemModelMessage[] {
  if (!isAnthropicProvider(provider)) {
    return messagesOrSystem;
  }

  if (typeof messagesOrSystem === 'string') {
    return [
      {
        role: 'system',
        content: messagesOrSystem,
        providerOptions: ANTHROPIC_CACHE_CONTROL,
      },
    ];
  }

  if (messagesOrSystem.length === 0) {
    return messagesOrSystem;
  }

  const previous = messagesOrSystem.slice(0, -1);
  const last = messagesOrSystem.at(-1);
  if (last === undefined) {
    return messagesOrSystem;
  }
  const existingAnthropic =
    (last.providerOptions?.anthropic as Record<string, unknown> | undefined) ??
    {};

  return [
    ...previous,
    {
      ...last,
      providerOptions: {
        ...last.providerOptions,
        anthropic: {
          ...existingAnthropic,
          cacheControl: { type: 'ephemeral' as const },
        },
      },
    },
  ];
}
