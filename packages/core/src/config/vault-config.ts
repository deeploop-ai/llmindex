import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { MossbaseError } from '../errors.js';
import {
  parsePoliciesConfig,
  policiesConfigSchema,
  type PoliciesConfig,
} from '../policies/config.js';
import { resolveSchemaPacksRoot } from '../schema-pack/resolve-root.js';
import { deepMergeRecord } from './merge.js';
import { getUserConfigPath } from './user-paths.js';

export const modelSpecSchema = z.object({
  provider: z.enum(['anthropic', 'openai']),
  model: z.string(),
  base_url: z.string().url().optional(),
  api_key_env: z.string().optional(),
});

export type ModelSpec = z.infer<typeof modelSpecSchema>;

export const extractionConfigSchema = z.object({
  enabled: z.boolean().default(true),
  auto_select: z.boolean().default(true),
  cache: z.boolean().default(true),
  output_dir: z.string().default('sources/extracted'),
  skills: z.record(z.string(), z.string()).default({}),
  skill_overrides: z.record(z.string(), z.string()).default({}),
  model: modelSpecSchema.optional(),
  max_steps: z.number().int().positive().default(15),
  bash_timeout_ms: z.number().int().positive().default(120_000),
  trust_project_skills: z.boolean().default(false),
  fast_path: z.boolean().default(true),
  archive_original: z.enum(['auto', 'always', 'never']).default('auto'),
  raw_dir: z.string().default('sources/raw'),
});

export type ExtractionConfig = z.infer<typeof extractionConfigSchema>;

export const compileConfigSchema = z.object({
  extract: z
    .object({
      max_pages: z.number().int().positive().default(500),
      ocr: z.enum(['auto', 'always', 'never']).default('auto'),
    })
    .default({ max_pages: 500, ocr: 'auto' }),
  ingest: z
    .object({
      skip_tuning: z
        .enum(['after_first', 'always', 'never'])
        .default('after_first'),
      max_steps: z.number().int().positive().default(80),
      max_span_chars: z.number().int().positive().default(40_000),
      max_spans: z.number().int().positive().nullable().default(null),
      max_tokens: z.number().int().positive().nullable().default(null),
      structure_stop_pages: z.number().int().positive().default(40),
      page_window: z.number().int().positive().default(10),
    })
    .default({
      skip_tuning: 'after_first',
      max_steps: 80,
      max_span_chars: 40_000,
      max_spans: null,
      max_tokens: null,
      structure_stop_pages: 40,
      page_window: 10,
    }),
  images: z
    .object({
      vision_model: modelSpecSchema.nullable().default(null),
      max_describe: z.number().int().nonnegative().default(20),
    })
    .default({ vision_model: null, max_describe: 20 }),
  index: z
    .object({
      mode: z.enum(['auto', 'off']).default('auto'),
    })
    .default({ mode: 'auto' }),
});

export type CompileConfig = z.infer<typeof compileConfigSchema>;

export const assetsConfigSchema = z.object({
  max_bytes_per_file: z.number().int().positive().default(8_388_608),
  gitignore_binaries: z.boolean().default(true),
});

export type AssetsConfig = z.infer<typeof assetsConfigSchema>;

export { policiesConfigSchema, type PoliciesConfig };

const DEFAULT_FLASH_MODEL: ModelSpec = {
  provider: 'anthropic',
  model: 'claude-haiku-4-5',
};

const agentConfigSchema = z
  .object({
    default_model: modelSpecSchema,
    flash_model: modelSpecSchema.optional(),
    /** @deprecated Use flash_model */
    lightweight_model: modelSpecSchema.optional(),
    max_steps: z.number().int().positive().default(50),
    temperature: z.number().min(0).max(2).default(0.3),
    max_concurrency: z.number().int().positive().default(4),
  })
  .transform((agent) => ({
    default_model: agent.default_model,
    flash_model:
      agent.flash_model ??
      agent.lightweight_model ??
      DEFAULT_FLASH_MODEL,
    max_steps: agent.max_steps,
    temperature: agent.temperature,
    max_concurrency: agent.max_concurrency,
  }));

export type AgentConfig = z.infer<typeof agentConfigSchema>;

export const vaultConfigSchema = z.object({
  name: z.string(),
  description: z.string().default(''),
  mode: z.enum(['wiki', 'catalog', 'hybrid']).default('wiki'),
  okf_version: z.literal('0.1'),
  schema_pack: z
    .enum(['personal', 'research', 'data-catalog'])
    .default('research'),
  agent: agentConfigSchema,
  policies: policiesConfigSchema.default(policiesConfigSchema.parse({})),
  git: z.object({
    enabled: z.boolean().default(true),
    auto_commit: z.boolean().default(true),
    draft_branch: z.boolean().default(true),
  }),
  search: z.object({
    strategy: z.enum(['auto', 'index', 'grep', 'hybrid']).default('auto'),
    hybrid_threshold_pages: z.number().int().default(200),
  }),
  provenance: z.object({
    enabled: z.boolean().default(false),
    track_source_hash: z.boolean().default(false),
  }),
  extraction: extractionConfigSchema.default({
    enabled: true,
    auto_select: true,
    cache: true,
    output_dir: 'sources/extracted',
    skills: {},
    skill_overrides: {},
    max_steps: 15,
    bash_timeout_ms: 120_000,
    trust_project_skills: false,
    fast_path: true,
    archive_original: 'auto',
    raw_dir: 'sources/raw',
  }),
  compile: compileConfigSchema.default(compileConfigSchema.parse({})),
  assets: assetsConfigSchema.default(assetsConfigSchema.parse({})),
});

export type VaultConfig = z.infer<typeof vaultConfigSchema>;

/** Shared user-level defaults; all fields optional. */
export const userConfigSchema = vaultConfigSchema.partial();

export type UserConfig = z.infer<typeof userConfigSchema>;

export function parseVaultConfig(data: unknown): VaultConfig {
  return vaultConfigSchema.parse(data);
}

export function parseUserConfig(data: unknown): UserConfig {
  return userConfigSchema.parse(data);
}

export function loadUserConfig(): UserConfig | undefined {
  const configPath = getUserConfigPath();
  if (!existsSync(configPath)) {
    return undefined;
  }

  try {
    const raw = parseYaml(readFileSync(configPath, 'utf8'));
    return parseUserConfig(raw);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown user config error';
    throw new MossbaseError(
      'VAULT_NOT_FOUND',
      `Failed to load user config at ${configPath}: ${message}`,
    );
  }
}

/**
 * Ensure `~/.mossbase/config.yaml` exists, generating it from the shared
 * `schema-packs/common/` template when missing. Returns `true` when created.
 */
export function ensureUserConfigExists(): boolean {
  const configPath = getUserConfigPath();
  if (existsSync(configPath)) {
    return false;
  }

  try {
    const sourcePath = join(resolveSchemaPacksRoot(), 'common', 'config.yaml');
    if (!existsSync(sourcePath)) {
      return false;
    }
    mkdirSync(dirname(configPath), { recursive: true });
    writeFileSync(configPath, readFileSync(sourcePath, 'utf8'), 'utf8');
    return true;
  } catch {
    return false;
  }
}

export function loadVaultConfig(vaultRoot: string): VaultConfig {
  const userDefaults = loadUserConfig();
  const configPath = join(vaultRoot, '.mossbase', 'config.yaml');

  let vaultRaw: Record<string, unknown> | undefined;
  try {
    vaultRaw = parseYaml(readFileSync(configPath, 'utf8')) as Record<
      string,
      unknown
    >;
  } catch (error) {
    if (userDefaults) {
      return mergeVaultConfigLayers(userDefaults);
    }
    const message =
      error instanceof Error ? error.message : 'Unknown vault config error';
    throw new MossbaseError(
      'VAULT_NOT_FOUND',
      `Failed to load vault config at ${configPath}: ${message}`,
    );
  }

  return mergeVaultConfigLayers(userDefaults, vaultRaw);
}

function mergeVaultConfigLayers(
  userDefaults?: UserConfig,
  vaultOverrides?: Record<string, unknown>,
): VaultConfig {
  let merged = createDefaultVaultConfig() as Record<string, unknown>;

  if (userDefaults) {
    merged = deepMergeRecord(merged, userDefaults as Record<string, unknown>);
  }
  if (vaultOverrides) {
    merged = deepMergeRecord(merged, vaultOverrides);
  }

  return parseVaultConfig(merged);
}

export function createDefaultVaultConfig(
  overrides: Partial<VaultConfig> = {},
): VaultConfig {
  return vaultConfigSchema.parse({
    name: 'test-vault',
    okf_version: '0.1',
    agent: {
      default_model: { provider: 'anthropic', model: 'claude-sonnet-4-6' },
      flash_model: { provider: 'anthropic', model: 'claude-haiku-4-5' },
    },
    policies: parsePoliciesConfig({}),
    git: { enabled: true, auto_commit: true, draft_branch: true },
    search: { strategy: 'auto', hybrid_threshold_pages: 200 },
    provenance: { enabled: false, track_source_hash: false },
    extraction: {
      enabled: true,
      auto_select: true,
      cache: true,
      output_dir: 'sources/extracted',
      skills: {},
      skill_overrides: {},
      max_steps: 15,
      bash_timeout_ms: 120_000,
      trust_project_skills: false,
      fast_path: true,
      archive_original: 'auto',
      raw_dir: 'sources/raw',
    },
    compile: compileConfigSchema.parse({}),
    assets: assetsConfigSchema.parse({}),
    ...overrides,
  });
}
