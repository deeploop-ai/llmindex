import { createDraftBranchName, SimpleGitAdapter } from '../adapters/simple-git.js';
import { loadVaultConfig, type ModelSpec } from '../config/vault-config.js';
import { runIngest } from '../engine/ingest-runner.js';
import type { AgentStepSummary } from '../engine/types.js';
import { MossbaseError } from '../errors.js';
import { regenerateIndexes } from '../okf/index-builder.js';
import { vaultExists } from '../engine/runner-setup.js';
import { withVaultLock } from '../adapters/vault-lock.js';
import { runInMutation } from '../engine/mutation.js';
import { mapWithConcurrency } from '../utils/concurrency.js';
import { loadSourceManifest, type SourceManifest } from '../provenance/manifest.js';
import {
  discoverRebuildSources,
  type RebuildSource,
  type RebuildSourceOrigin,
} from './discover-sources.js';
import { resetWikiContent } from './reset-wiki.js';

export interface RebuildOptions {
  vaultRoot: string;
  from?: RebuildSourceOrigin;
  reset?: boolean;
  noDraft?: boolean;
  noCache?: boolean;
  skipValidate?: boolean;
  dryRun?: boolean;
  schemaPacksRoot?: string;
  model?: ModelSpec;
  resume?: boolean;
  abortSignal?: AbortSignal;
  onStepFinish?: (step: AgentStepSummary) => void;
  onWarning?: (message: string) => void;
  onSourceStart?: (source: RebuildSource, index: number, total: number) => void;
  onSourceComplete?: (
    source: RebuildSource,
    result: RebuildSourceResult,
    index: number,
    total: number,
  ) => void;
}

export type RebuildSourceStatus = 'complete' | 'incomplete' | 'rejected' | 'error';

export interface RebuildSourceResult {
  source: string;
  origin: RebuildSourceOrigin;
  status: RebuildSourceStatus;
  text?: string;
  error?: string;
  totalSteps?: number;
}

export interface RebuildFailure {
  source: string;
  origin: RebuildSourceOrigin;
  error: string;
}

export interface RebuildReport {
  sources: RebuildSource[];
  reset: boolean;
  pagesRemoved: number;
  results: RebuildSourceResult[];
  failed: RebuildFailure[];
  indexesRebuilt: string[];
  draftBranch?: string;
  dryRun: boolean;
  resumed: boolean;
  skipped: number;
}

export async function runRebuild(opts: RebuildOptions): Promise<RebuildReport> {
  return withVaultLock(opts.vaultRoot, 'write', () =>
    runInMutation(opts.vaultRoot, 'rebuild', () => runRebuildUnlocked(opts)),
  );
}

function sourceWasIngested(source: RebuildSource, manifest: SourceManifest): boolean {
  return manifest.sources.some(
    (entry) => entry.uri === source.uri && typeof entry.ingested_at === 'string' && entry.ingested_at.length > 0,
  );
}

function normalizeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  return String(error);
}

async function runRebuildUnlocked(
  opts: RebuildOptions,
): Promise<RebuildReport> {
  if (!vaultExists(opts.vaultRoot)) {
    throw new MossbaseError(
      'VAULT_NOT_FOUND',
      `No vault found at ${opts.vaultRoot}`,
    );
  }

  const from = opts.from ?? 'manifest';
  const sources = discoverRebuildSources(opts.vaultRoot, from);
  if (sources.length === 0) {
    throw new MossbaseError(
      'VAULT_NOT_FOUND',
      `No sources found (origin: ${from}). Add sources via ingest or place files under sources/raw/.`,
    );
  }

  const reset = opts.reset !== false;
  const dryRun = opts.dryRun === true;
  const resume = opts.resume === true;

  const manifest = loadSourceManifest(opts.vaultRoot);
  const skippedSources: RebuildSource[] = [];
  let sourcesToProcess = sources;

  if (resume) {
    const processed = new Set<string>();
    for (const source of sources) {
      if (sourceWasIngested(source, manifest)) {
        processed.add(source.uri);
        skippedSources.push(source);
      }
    }
    sourcesToProcess = sources.filter((source) => !processed.has(source.uri));
  }

  if (dryRun) {
    return {
      sources,
      reset,
      pagesRemoved: 0,
      results: [],
      failed: [],
      indexesRebuilt: [],
      dryRun: true,
      resumed: resume,
      skipped: skippedSources.length,
    };
  }

  const config = loadVaultConfig(opts.vaultRoot);
  let pagesRemoved = 0;

  if (reset) {
    const resetReport = await resetWikiContent(opts.vaultRoot, config, {
      schemaPacksRoot: opts.schemaPacksRoot,
    });
    pagesRemoved = resetReport.pagesRemoved;
  }

  const git = new SimpleGitAdapter(opts.vaultRoot);
  const useDraft = !opts.noDraft && config.git.enabled && config.git.draft_branch;
  let draftBranch: string | undefined;

  if (useDraft) {
    if (!(await git.isRepo())) {
      await git.init();
    }
    draftBranch = createDraftBranchName('rebuild');
    await git.createBranch(draftBranch);
  }

  const skippedResults: RebuildSourceResult[] = skippedSources.map((source) => ({
    source: source.uri,
    origin: source.origin,
    status: 'complete',
    text: 'Skipped (already ingested)',
  }));

  const total = sourcesToProcess.length;
  const processedResults = await mapWithConcurrency(
    sourcesToProcess,
    config.agent.max_concurrency,
    async (source, index) => {
      opts.onSourceStart?.(source, index + 1, total);

      try {
        const ingestResult = await runIngest({
          vaultRoot: opts.vaultRoot,
          source: source.uri,
          kind: 'auto',
          extract: 'auto',
          noDraft: true,
          noCache: opts.noCache,
          skipValidate: opts.skipValidate,
          model: opts.model,
          abortSignal: opts.abortSignal,
          onStepFinish: opts.onStepFinish,
          onWarning: opts.onWarning,
          emphasis:
            'Full vault rebuild: treat this as a fresh integration pass. Create or rewrite pages as needed for this source.',
        });

        const result: RebuildSourceResult = {
          source: source.uri,
          origin: source.origin,
          status: ingestResult.status,
          text: ingestResult.text,
          totalSteps: ingestResult.totalSteps,
        };
        if (result.status !== 'complete') {
          result.error = result.text ?? `Status: ${result.status}`;
        }

        opts.onSourceComplete?.(source, result, index + 1, total);
        return result;
      } catch (error) {
        const message = normalizeError(error);
        opts.onWarning?.(`Source failed: ${source.uri} — ${message}`);
        const result: RebuildSourceResult = {
          source: source.uri,
          origin: source.origin,
          status: 'error',
          text: message,
          error: message,
          totalSteps: 0,
        };
        opts.onSourceComplete?.(source, result, index + 1, total);
        return result;
      }
    },
  );

  const results: RebuildSourceResult[] = [...skippedResults, ...processedResults];

  const failed: RebuildFailure[] = results
    .filter((result) => result.status !== 'complete')
    .map((result) => ({
      source: result.source,
      origin: result.origin,
      error: result.error ?? result.text ?? `Status: ${result.status}`,
    }));

  const indexesRebuilt = regenerateIndexes(opts.vaultRoot);

  if (config.git.enabled && config.git.auto_commit) {
    if (!(await git.isRepo())) {
      await git.init();
    }
    await git.commit(
      `chore: rebuild knowledge base from ${sources.length} source(s)`,
    );
  }

  return {
    sources,
    reset,
    pagesRemoved,
    results,
    failed,
    indexesRebuilt,
    draftBranch,
    dryRun: false,
    resumed: resume,
    skipped: skippedSources.length,
  };
}
