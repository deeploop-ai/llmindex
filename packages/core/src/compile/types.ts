import type { ModelSpec } from '../config/vault-config.js';

export type SpanStatus = 'pending' | 'complete' | 'failed' | 'skipped';

export type CompileStatus =
  | 'pending'
  | 'acquiring'
  | 'structuring'
  | 'planning'
  | 'compiling'
  | 'complete'
  | 'failed'
  | 'budget';

export interface SourceRecord {
  /** Content-addressed identity, `sha256:<hex>`. */
  id: string;
  locators: string[];
  raw_path?: string;
  content_hash: string;
}

export interface SourceAsset {
  id: string;
  kind: 'figure' | 'table' | 'equation' | 'page_image' | 'audio' | 'video' | 'other';
  path: string;
  caption?: string;
  latex?: string;
  page?: number;
  sha256: string;
}

export interface OutlineAnchor {
  physical_page?: number;
  print_page?: string;
  line?: number;
  t_ms?: number;
  block_id?: string;
}

export interface OutlineNode {
  node_id: string;
  title: string;
  kind: 'root' | 'section' | 'pages' | 'table' | 'figure';
  start: OutlineAnchor;
  end: OutlineAnchor;
  extract_path: string;
  summary?: string;
  asset_ids?: string[];
  children: OutlineNode[];
}

export interface Span {
  source_id: string;
  span_id: string;
  node_id: string;
  title: string;
  /** Body file for this span. */
  path: string;
  physical_pages?: { start: number; end: number };
  print_pages?: { start: string; end: string };
}

export interface CompileState {
  source_id: string;
  status: CompileStatus;
  draft_branch: string | null;
  tokens_used: number;
  spans: Array<{
    span_id: string;
    title: string;
    status: SpanStatus;
    last_error?: string;
  }>;
}

export interface CompileReport {
  sourceId: string | 'all' | 'crawl';
  phasesRun: CompilePhase[];
  spansTotal: number;
  spansComplete: number;
  spansFailed: string[];
  draftBranch?: string;
  tokensUsed?: number;
  results: Array<{
    spanId: string;
    status: 'complete' | 'incomplete' | 'rejected' | 'skipped' | 'error';
    affects?: string[];
  }>;
  status?: 'complete' | 'incomplete' | 'rejected' | 'error';
  text?: string;
  affects?: string[];
}

export type CompilePhase =
  | 'auto'
  | 'acquire'
  | 'structure'
  | 'plan'
  | 'compile'
  | 'finalize';

export interface CompileOptions {
  vaultRoot: string;
  source: string | 'all';
  phase?: CompilePhase;
  resume?: boolean;
  retryFailed?: boolean;
  stopOnError?: boolean;
  /** "3-5" = nodes 3, 4, 5 as three spans. */
  spans?: string;
  maxSpans?: number;
  maxTokens?: number;
  force?: boolean;
  reset?: boolean;
  noCache?: boolean;
  noDraft?: boolean;
  model?: ModelSpec;
  abortSignal?: AbortSignal;
}
