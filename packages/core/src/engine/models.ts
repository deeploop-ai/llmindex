import {
  createModels,
  createProvider,
  envApiKeyAuth,
  type Api,
  type Context,
  type Model,
  type SimpleStreamOptions,
} from '@earendil-works/pi-ai';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import type { StreamFn } from '@earendil-works/pi-agent-core';
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic';
import { deepseekProvider } from '@earendil-works/pi-ai/providers/deepseek';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import type { ModelSpec } from '../config/vault-config.js';
import { MossbaseError } from '../errors.js';

const DEFAULT_KEY_ENV: Record<ModelSpec['provider'], string> = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
};

const DEFAULT_BASE_URL: Record<ModelSpec['provider'], string> = {
  anthropic: 'https://api.anthropic.com',
  openai: 'https://api.openai.com/v1',
};

/** pi's `maxRetries` defaults to 0 and `AgentOptions` cannot set it. */
const MAX_RETRIES = 4;

const models = createModels();
models.setProvider(anthropicProvider());
models.setProvider(openaiProvider());
models.setProvider(deepseekProvider());
// OpenAI-compatible endpoints (DeepSeek, etc.) expose /chat/completions only.
// pi's `openaiProvider()` registers a single responses-API implementation, so a
// `{ provider: "openai", api: "openai-completions" }` literal would be routed to
// `<baseUrl>/responses`. Register a dedicated completions provider instead
// (spec §4.2 Correction 2026-08-12).
models.setProvider(
  createProvider({
    id: 'openai-compatible',
    name: 'OpenAI Compatible',
    // Overridden per-model via the model literal's `baseUrl`.
    baseUrl: 'https://api.openai.com/v1',
    auth: { apiKey: envApiKeyAuth('OpenAI-compatible API key', ['OPENAI_API_KEY']) },
    models: [],
    api: openAICompletionsApi(),
  }),
);

/**
 * Provider registry snapshot keyed by provider id. Exported so tests can assert
 * that a resolved `model.provider` names a registered completions provider.
 */
export function getProvider(id: string): { id: string } | undefined {
  const provider = models.getProvider(id);
  return provider ? { id: provider.id } : undefined;
}

/**
 * Wrap a `streamSimple` implementation so every call injects the retry policy.
 * Preserves mossbase's historical `DEFAULT_MAX_RETRIES = 4` for 429/5xx/network
 * errors; non-retryable errors (401/403/404) still fail immediately.
 */
export function createRetryStreamFn(streamSimple: StreamFn): StreamFn {
  return (model: Model<Api>, context: Context, options?: SimpleStreamOptions) =>
    streamSimple(model, context, { ...options, maxRetries: MAX_RETRIES });
}

/**
 * Wrap a `streamFn` so every call injects a fixed temperature, mirroring the
 * `createRetryStreamFn` injection pattern for per-run `config.agent.temperature`.
 */
export function createTemperatureStreamFn(
  streamSimple: StreamFn,
  temperature: number,
): StreamFn {
  return (model: Model<Api>, context: Context, options?: SimpleStreamOptions) =>
    streamSimple(model, context, { ...options, temperature });
}

export const streamFn: StreamFn = createRetryStreamFn((model, context, options) =>
  models.streamSimple(model, context, options),
);

export interface ResolvedPiModel {
  model: Model<Api>;
  streamFn: StreamFn;
  getApiKey?: (provider: string) => string | undefined;
}

function buildModelLiteral(
  spec: ModelSpec,
  api: Api,
  provider: string = spec.provider,
): Model<Api> {
  return {
    id: spec.model,
    name: spec.model,
    api,
    provider,
    baseUrl: spec.base_url ?? DEFAULT_BASE_URL[spec.provider],
    reasoning: false,
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128_000,
    maxTokens: 16_384,
  };
}

function defaultApi(provider: ModelSpec['provider']): Api {
  return provider === 'anthropic' ? 'anthropic-messages' : 'openai-responses';
}

/** Resolve a pi `Model` + retry-injecting `streamFn` for a mossbase `ModelSpec`. */
export function resolvePiModel(spec: ModelSpec): ResolvedPiModel {
  const envVar = spec.api_key_env ?? DEFAULT_KEY_ENV[spec.provider];
  const apiKey = process.env[envVar];
  if (!apiKey) {
    throw new MossbaseError(
      'MISSING_API_KEY',
      `Set ${envVar} for provider "${spec.provider}"`,
    );
  }

  let model: Model<Api>;
  if (spec.base_url) {
    // OpenAI-compatible endpoints (DeepSeek, etc.) expose /chat/completions only.
    // Route through the registered "openai-compatible" completions provider
    // (spec §4.2 Correction 2026-08-12), which `Models.streamSimple` looks up
    // by `model.provider` and passes the overridden baseUrl through unchanged.
    model = buildModelLiteral(spec, 'openai-completions', 'openai-compatible');
  } else {
    model =
      models.getModel(spec.provider, spec.model) ??
      buildModelLiteral(spec, defaultApi(spec.provider));
  }

  return {
    model,
    streamFn,
    getApiKey: () => apiKey,
  };
}

/** Parse `provider/model` override strings (CLI / MCP). */
export function parseModelOverride(
  value: string,
  baseUrl?: string,
): ModelSpec {
  const slash = value.indexOf('/');
  if (slash <= 0 || slash === value.length - 1) {
    throw new MossbaseError(
      'INVALID_ARGUMENT',
      `Invalid model override "${value}". Expected format: provider/model`,
    );
  }

  const provider = value.slice(0, slash);
  if (provider !== 'anthropic' && provider !== 'openai') {
    throw new MossbaseError(
      'INVALID_ARGUMENT',
      `Unsupported provider "${provider}". Use anthropic or openai.`,
    );
  }

  return {
    provider,
    model: value.slice(slash + 1),
    ...(baseUrl ? { base_url: baseUrl } : {}),
  };
}
