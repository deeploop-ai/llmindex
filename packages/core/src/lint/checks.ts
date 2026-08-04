import { dirname, posix } from 'node:path';
import type { KnowledgeStore } from '../adapters/types.js';
import { loadVaultConfig } from '../config/vault-config.js';
import { resolveLink } from '../okf/paths.js';
import { mapWithConcurrency } from '../utils/concurrency.js';

export type LintSeverity = 'error' | 'warning' | 'info';

export interface LintIssue {
  severity: LintSeverity;
  code: string;
  path?: string;
  message: string;
}

export interface LintCheckResult {
  issues: LintIssue[];
  pageCount: number;
  provenanceCoverage: ProvenanceCoverage;
}

export interface ProvenanceCoverage {
  total_pages: number;
  with_sources: number;
  with_verified_at: number;
  sources_pct: number;
  verified_at_pct: number;
}

const CITATIONS_HEADING = /^#\s+Citations\s*$/m;
const DEFAULT_MAX_CONCURRENCY = 4;

function isReservedPage(path: string): boolean {
  const base = path.split('/').pop() ?? path;
  return base === 'index.md' || base === 'log.md';
}

function resolveConcurrency(vaultRoot: string): number {
  try {
    return loadVaultConfig(vaultRoot).agent.max_concurrency;
  } catch {
    return DEFAULT_MAX_CONCURRENCY;
  }
}

/**
 * Resolve one raw link target to its candidate vault-relative paths. Both the
 * canonical resolveLink form and the file-relative fallback (bare `foo.md`
 * meaning same-directory) are returned, matching writer-side resolution.
 */
function extractLinkCandidates(page: string, rawTarget: string): string[] {
  const candidates: string[] = [];
  try {
    candidates.push(resolveLink(page, rawTarget));
  } catch {
    // Malformed link target; skip.
  }
  if (!rawTarget.startsWith('/')) {
    const fileRelative = rawTarget.split('#')[0]?.split('?')[0] ?? '';
    candidates.push(
      posix.normalize(posix.join(dirname(page.replace(/\\/g, '/')), fileRelative)),
    );
  }
  return candidates;
}

export async function runDeterministicLint(
  store: KnowledgeStore,
): Promise<LintCheckResult> {
  const pages = await store.listPages();
  const contentPages = pages.filter((page) => !isReservedPage(page));
  const issues: LintIssue[] = [];
  const inboundLinks = new Map<string, number>();
  const existingPages = new Set(pages);
  const danglingLinks: Array<{ page: string; target: string }> = [];
  let withSources = 0;
  let withVerifiedAt = 0;

  const concurrency = resolveConcurrency(store.vaultRoot);

  await mapWithConcurrency(contentPages, concurrency, async (page) => {
    const linkPattern = /\[[^\]]+\]\(([^)]+)\)/g;
    if (!(await store.exists(page))) {
      return;
    }
    const doc = await store.readPage(page);
    const body = doc.body;
    const fm = doc.frontmatter;

    if (!fm.title || !fm.description) {
      issues.push({
        severity: 'warning',
        code: 'MISSING_FRONTMATTER',
        path: page,
        message: 'Missing title or description in frontmatter',
      });
    }

    const sources = fm.sources;
    const hasSources = Array.isArray(sources) && sources.length > 0;
    if (hasSources) {
      withSources += 1;
    }
    if (typeof fm.verified_at === 'string' && fm.verified_at) {
      withVerifiedAt += 1;
    }

    if (!CITATIONS_HEADING.test(body)) {
      const hasSubstance = body
        .split('\n')
        .some((line) => line.trim().length >= 80 && !line.trim().startsWith('#'));
      if (hasSubstance) {
        issues.push({
          severity: 'warning',
          code: 'MISSING_CITATIONS',
          path: page,
          message: 'Substantive content without # Citations section',
        });
      }
    }

    if (!hasSources) {
      const hasSubstance = body
        .split('\n')
        .some((line) => line.trim().length >= 80 && !line.trim().startsWith('#'));
      if (hasSubstance) {
        issues.push({
          severity: 'info',
          code: 'MISSING_SOURCES',
          path: page,
          message: 'Substantive content without sources in frontmatter',
        });
      }
    }

    let match: RegExpExecArray | null;
    while ((match = linkPattern.exec(body)) !== null) {
      const rawTarget = match[1];
      if (!rawTarget.trim() || rawTarget.startsWith('http')) {
        continue;
      }
      const candidates = extractLinkCandidates(page, rawTarget);
      const mdCandidates = candidates.filter((target) => target.endsWith('.md'));
      for (const target of mdCandidates) {
        inboundLinks.set(target, (inboundLinks.get(target) ?? 0) + 1);
      }
      if (
        mdCandidates.length > 0 &&
        !mdCandidates.some((target) => existingPages.has(target))
      ) {
        danglingLinks.push({ page, target: mdCandidates[0]! });
      }
    }
  });

  for (const page of contentPages) {
    const count = inboundLinks.get(page) ?? 0;
    if (count === 0) {
      issues.push({
        severity: 'warning',
        code: 'ORPHAN_PAGE',
        path: page,
        message: 'No inbound markdown links from other pages',
      });
    }
  }

  const danglingSeen = new Set<string>();
  for (const { page, target } of danglingLinks) {
    const key = `${page}->${target}`;
    if (danglingSeen.has(key)) {
      continue;
    }
    danglingSeen.add(key);
    issues.push({
      severity: 'warning',
      code: 'DANGLING_LINK',
      path: page,
      message: `Link target does not exist in vault: ${target}`,
    });
  }

  for (const page of contentPages) {
    const dir = page.includes('/') ? page.slice(0, page.lastIndexOf('/')) : '';
    let indexContent = '';
    try {
      indexContent = (await store.readIndex(dir || undefined)) ?? '';
    } catch {
      indexContent = '';
    }
    const base = page.split('/').pop() ?? page;
    if (indexContent && !indexContent.includes(base)) {
      issues.push({
        severity: 'info',
        code: 'INDEX_GAP',
        path: page,
        message: `Page not linked from ${dir ? `${dir}/` : ''}index.md`,
      });
    }
  }

  const totalPages = contentPages.length;
  const provenanceCoverage: ProvenanceCoverage = {
    total_pages: totalPages,
    with_sources: withSources,
    with_verified_at: withVerifiedAt,
    sources_pct:
      totalPages === 0 ? 100 : Math.round((withSources / totalPages) * 100),
    verified_at_pct:
      totalPages === 0 ? 100 : Math.round((withVerifiedAt / totalPages) * 100),
  };

  return { issues, pageCount: totalPages, provenanceCoverage };
}
