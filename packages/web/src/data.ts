import {
  CORE_VERSION,
  FsKnowledgeStore,
  SimpleGitAdapter,
  approveDraftBranch,
  buildGraph,
  createDefaultVaultConfig,
  deepMergeRecord,
  extractVaultLinks,
  isDraftBranch,
  loadSourceManifest,
  loadVaultConfig,
  parseOKF,
  parseVaultConfig,
  rejectDraftBranch,
  runIngest,
  runLint,
  runLintDeterministic,
  runQuery,
  validateForWrite,
  walkConcepts,
  withVaultLock,
  writeFileAtomic,
  type AgentEvent,
  type AgentMessage,
  type GraphBundle,
  type LintReport,
  type OKFDocument,
  type VaultConfig,
} from '@mossbase/core';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { WEB_VERSION } from './version.js';

export interface StreamSink {
  send(event: string, data: unknown): void;
}

function assistantText(message: AgentMessage): string {
  if (message.role !== 'assistant') {
    return '';
  }
  return message.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('');
}

/**
 * Per-turn aggregator that turns the pi event stream into the legacy SSE wire
 * format: one `step` event at `turn_end` (carrying text + tool calls observed
 * between `turn_start`/`turn_end`) and `delta` events from `text_delta`.
 */
function createStepAggregator(
  send: StreamSink['send'],
  options: { emitDeltas?: boolean } = {},
): (event: AgentEvent) => void {
  let stepNumber = 0;
  let pendingToolCalls: Array<{ toolName: string; input: unknown }> = [];

  return (event) => {
    switch (event.type) {
      case 'turn_start':
        stepNumber += 1;
        pendingToolCalls = [];
        break;
      case 'tool_execution_start':
        pendingToolCalls.push({ toolName: event.toolName, input: event.args });
        break;
      case 'message_update':
        if (
          options.emitDeltas &&
          event.assistantMessageEvent.type === 'text_delta'
        ) {
          send('delta', { text: event.assistantMessageEvent.delta });
        }
        break;
      case 'turn_end':
        send('step', {
          stepNumber,
          text: assistantText(event.message),
          toolCalls: pendingToolCalls,
        });
        pendingToolCalls = [];
        break;
    }
  };
}

export interface VaultMeta {
  version: string;
  coreVersion: string;
  name: string;
  description: string;
  vaultRoot: string;
}

export interface PageLinkInfo {
  path: string;
  links: string[];
  backlinks: string[];
}

export interface GitStatusInfo {
  available: boolean;
  branch?: string;
  onDraft: boolean;
  uncommitted: boolean;
  recentCommits?: Array<{ hash: string; message: string; date: string }>;
}

export interface DocumentInfo {
  id: string;
  uri: string;
  source: 'manifest' | 'raw';
  path?: string;
  fetchedAt?: string;
  ingestedAt?: string;
  affects?: string[];
}

export interface QueryInput {
  question: string;
  save?: boolean;
  abortSignal?: AbortSignal;
}

export interface IngestInput {
  source: string;
  kind?: 'file' | 'web' | 'github' | 'auto';
  noDraft?: boolean;
  extract?: boolean | 'auto';
  skipTuning?: boolean;
  crawl?: { maxPages?: number; allowedHosts?: string[] };
  emphasis?: string;
  abortSignal?: AbortSignal;
}

export interface DeepLintInput {
  fix?: boolean;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function stripMarkdownPagePath(path: string): string {
  return path.endsWith('.md') ? path : `${path}.md`;
}

/** Collect all page paths that link to the given target (normalized to .md). */
async function findBacklinks(
  store: FsKnowledgeStore,
  pages: string[],
  target: string,
): Promise<string[]> {
  const normalized = stripMarkdownPagePath(target);
  const backlinks: string[] = [];
  for (const page of pages) {
    if (page === normalized) {
      continue;
    }
    try {
      const doc = await store.readPage(page);
      if (extractVaultLinks(doc.body).includes(normalized)) {
        backlinks.push(page);
      }
    } catch {
      // Skip unreadable pages.
    }
  }
  return backlinks;
}

function listRawFiles(vaultRoot: string): string[] {
  const rawDir = join(vaultRoot, 'sources', 'raw');
  if (!existsSync(rawDir)) {
    return [];
  }
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        out.push(...walk(full));
      } else {
        out.push(full);
      }
    }
    return out;
  };
  return walk(rawDir)
    .map((file) => file.slice(vaultRoot.length + 1).replace(/\\/g, '/'))
    .sort();
}

export interface VaultData {
  readonly vaultRoot: string;
  meta(): VaultMeta;
  config(): VaultConfig;
  patchConfig(patch: Record<string, unknown>): VaultConfig;
  listPages(): Promise<string[]>;
  readPage(relativePath: string): Promise<OKFDocument>;
  writePage(relativePath: string, content: string): Promise<OKFDocument>;
  deletePage(relativePath: string): Promise<void>;
  pageLinks(relativePath: string): Promise<PageLinkInfo>;
  lintReport(): Promise<LintReport>;
  runDeepLint(input: DeepLintInput, sink: StreamSink): Promise<void>;
  graph(): GraphBundle;
  logLines(limit: number): Promise<string[]>;
  docs(): Promise<DocumentInfo[]>;
  gitStatus(): Promise<GitStatusInfo>;
  approveDraft(): Promise<string>;
  rejectDraft(branch?: string): Promise<string>;
  runQuery(input: QueryInput, sink: StreamSink): Promise<void>;
  runIngest(input: IngestInput, sink: StreamSink): Promise<void>;
}

export function createVaultData(vaultRoot: string): VaultData {
  const store = new FsKnowledgeStore(vaultRoot);

  return {
    vaultRoot: store.vaultRoot,

    meta(): VaultMeta {
      const config = loadVaultConfig(store.vaultRoot);
      return {
        version: WEB_VERSION,
        coreVersion: CORE_VERSION,
        name: config.name,
        description: config.description,
        vaultRoot: store.vaultRoot,
      };
    },

    config(): VaultConfig {
      return loadVaultConfig(store.vaultRoot);
    },

    patchConfig(patch: Record<string, unknown>): VaultConfig {
      const configPath = join(store.vaultRoot, '.mossbase', 'config.yaml');
      let raw: Record<string, unknown> = {};
      if (existsSync(configPath)) {
        const parsed = parseYaml(readFileSync(configPath, 'utf8')) as unknown;
        if (
          parsed &&
          typeof parsed === 'object' &&
          !Array.isArray(parsed)
        ) {
          raw = parsed as Record<string, unknown>;
        }
      }
      const cleaned: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined) {
          cleaned[key] = value;
        }
      }
      const merged = deepMergeRecord(raw, cleaned);
      // Validate before persisting: rejects wrong types/unknown fields.
      parseVaultConfig(
        deepMergeRecord(
          createDefaultVaultConfig() as unknown as Record<string, unknown>,
          merged,
        ),
      );
      mkdirSync(join(store.vaultRoot, '.mossbase'), { recursive: true });
      writeFileAtomic(configPath, stringifyYaml(merged));
      return loadVaultConfig(store.vaultRoot);
    },

    listPages: () => store.listPages(),

    readPage: (relativePath) => store.readPage(relativePath),

    async writePage(relativePath, content) {
      const doc = parseOKF(content);
      validateForWrite(doc, relativePath);
      await withVaultLock(store.vaultRoot, 'write', () =>
        store.writePage(relativePath, doc),
      );
      return doc;
    },

    async deletePage(relativePath) {
      await withVaultLock(store.vaultRoot, 'write', () =>
        store.deletePage(relativePath),
      );
    },

    async pageLinks(relativePath) {
      const pages = await store.listPages();
      const normalized = stripMarkdownPagePath(relativePath);
      const page = await store.readPage(normalized);
      const links = extractVaultLinks(page.body).map((link) =>
        stripMarkdownPagePath(link),
      );
      const backlinks = await findBacklinks(store, pages, normalized);
      return { path: normalized, links, backlinks };
    },

    lintReport: () => runLintDeterministic(store.vaultRoot),

    async runDeepLint(input, sink) {
      try {
        const result = await runLint({
          vaultRoot: store.vaultRoot,
          fix: input.fix,
          onEvent: createStepAggregator(sink.send),
        });
        sink.send('final', {
          status: result.status,
          report: result.report ?? null,
          text: result.text,
          draftBranch: result.draftBranch,
          diff: result.diff,
        });
        sink.send('done', {});
      } catch (error) {
        sink.send('error', { message: errorMessage(error) });
        sink.send('done', {});
      }
    },

    graph: () => buildGraph(walkConcepts(store.vaultRoot)),

    logLines: async (limit) => {
      const log = await store.readLog();
      const lines = log
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      return lines.slice(-limit).reverse();
    },

    async docs() {
      const manifest = loadSourceManifest(store.vaultRoot);
      const entries: DocumentInfo[] = manifest.sources.map((entry) => ({
        id: entry.id,
        uri: entry.uri,
        source: 'manifest' as const,
        path: entry.raw_path ?? entry.extracted_path,
        fetchedAt: entry.fetched_at,
        ingestedAt: entry.ingested_at,
        affects: entry.affects,
      }));
      const rawFiles = listRawFiles(store.vaultRoot);
      const known = new Set(
        manifest.sources.flatMap((entry) => [
          entry.raw_path,
          entry.extracted_path,
        ]),
      );
      for (const file of rawFiles) {
        if (known.has(file)) {
          continue;
        }
        entries.push({
          id: file,
          uri: file,
          source: 'raw',
          path: file,
        });
      }
      return entries.sort((a, b) =>
        (b.ingestedAt ?? b.fetchedAt ?? '').localeCompare(
          a.ingestedAt ?? a.fetchedAt ?? '',
        ),
      );
    },

    async gitStatus() {
      const git = new SimpleGitAdapter(store.vaultRoot);
      try {
        if (!(await git.isRepo())) {
          return { available: false, onDraft: false, uncommitted: false };
        }
        const branch = await git.getCurrentBranch();
        const uncommitted = await git.hasUncommittedChanges();
        const commits = await git.log(5);
        return {
          available: true,
          branch,
          onDraft: isDraftBranch(branch),
          uncommitted,
          recentCommits: commits.map((commit) => ({
            hash: commit.hash,
            message: commit.message,
            date: commit.date,
          })),
        };
      } catch {
        return { available: false, onDraft: false, uncommitted: false };
      }
    },

    async approveDraft() {
      return withVaultLock(store.vaultRoot, 'write', () =>
        approveDraftBranch(store.vaultRoot),
      );
    },

    async rejectDraft(branch) {
      return withVaultLock(store.vaultRoot, 'write', () =>
        rejectDraftBranch(store.vaultRoot, branch),
      );
    },

    async runQuery(input, sink) {
      try {
        const result = await runQuery({
          vaultRoot: store.vaultRoot,
          question: input.question,
          save: input.save,
          abortSignal: input.abortSignal,
          onEvent: createStepAggregator(sink.send, { emitDeltas: true }),
        });
        sink.send('final', {
          status: result.status,
          text: result.text,
          savedNotePath: result.savedNotePath,
        });
        sink.send('done', {});
      } catch (error) {
        sink.send('error', { message: errorMessage(error) });
        sink.send('done', {});
      }
    },

    async runIngest(input, sink) {
      try {
        const result = await runIngest({
          vaultRoot: store.vaultRoot,
          source: input.source,
          kind: input.kind === 'auto' ? undefined : input.kind,
          noDraft: input.noDraft,
          extract: input.extract,
          skipTuning: input.skipTuning,
          crawl: input.crawl,
          emphasis: input.emphasis,
          abortSignal: input.abortSignal,
          onEvent: createStepAggregator(sink.send),
          onWarning: (message) => sink.send('warning', { message }),
        });
        sink.send('final', {
          status: result.status,
          text: result.text,
          draftBranch: result.draftBranch,
          affects: result.affects,
          diff: result.diff,
        });
        sink.send('done', {});
      } catch (error) {
        sink.send('error', { message: errorMessage(error) });
        sink.send('done', {});
      }
    },
  };
}
