import { MossbaseError } from '../errors.js';
import { validateForWrite } from '../okf/validator.js';
import {
  enforcePolicyViolation,
  violationToWarning,
} from '../policies/enforce.js';
import { mergeAugmentSources } from '../policies/augment.js';
import type { ToolContext } from './context.js';
import { defineTool } from './define-tool.js';
import {
  appendLogSchema,
  emptySchema,
  fetchUrlSchema,
  getPageStructureSchema,
  gitCommitSchema,
  gitCreateBranchSchema,
  gitDiffSchema,
  gitLogSchema,
  gitMergeSchema,
  listPagesSchema,
  pathSchema,
  readIndexSchema,
  readPageSchema,
  readSourceSchema,
  searchKbSchema,
  writeIndexSchema,
  writePageSchema,
} from './schemas.js';
import type { OKFFrontmatter, SourceRef } from '../okf/types.js';
import { mergeFrontmatter, normalizeToolPath, toolResult } from './utils.js';

function indexRelativePath(dir?: string): string {
  const normalized = dir ? normalizeToolPath(dir) : '';
  return normalized ? `${normalized}/index.md` : 'index.md';
}

const LOG_PATH = 'log.md';

interface HeadingNode {
  level: number;
  title: string;
  startLine: number;
  endLine: number;
  children: HeadingNode[];
}

function getBodyLines(body: string): string[] {
  const trimmed = body.replace(/\r?\n$/, '');
  if (trimmed === '') {
    return [];
  }
  return trimmed.split(/\r?\n/);
}

function parseLineRange(range: string): { start: number; end: number } | null {
  const match = range.trim().match(/^(\d+)-(\d+)$/);
  if (!match) {
    return null;
  }
  return { start: parseInt(match[1], 10), end: parseInt(match[2], 10) };
}

function clampLineRange(
  range: { start: number; end: number },
  maxLine: number,
): { start: number; end: number } {
  let start = Math.min(range.start, range.end);
  let end = Math.max(range.start, range.end);
  start = Math.max(1, Math.min(start, maxLine));
  end = Math.max(1, Math.min(end, maxLine));
  return { start, end };
}

function extractHeadings(body: string): HeadingNode[] {
  const lines = getBodyLines(body);
  const root: HeadingNode[] = [];
  const stack: HeadingNode[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line === undefined) {
      continue;
    }
    const match = line.match(/^(#{1,6})\s+(.+)$/);
    if (!match) {
      continue;
    }

    const level = match[1].length;
    const title = match[2].trim();
    const node: HeadingNode = {
      level,
      title,
      startLine: i + 1,
      endLine: lines.length,
      children: [],
    };

    let parent = stack[stack.length - 1];
    while (parent && parent.level >= level) {
      parent.endLine = i;
      stack.pop();
      parent = stack[stack.length - 1];
    }

    if (parent) {
      parent.children.push(node);
    } else {
      root.push(node);
    }

    stack.push(node);
  }

  while (stack.length > 0) {
    const closed = stack.pop();
    if (closed) {
      closed.endLine = lines.length;
    }
  }

  return root;
}

export function createReadPageTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'read_page',
    label: 'Read page',
    description:
      'Read an OKF page from the vault. Optionally request a specific line range within the body.',
    parameters: readPageSchema,
    execute: async ({ path, lines }) => {
      const normalized = normalizeToolPath(path);
      ctx.policies.augment.markRead(normalized);

      if (!(await ctx.store.exists(normalized))) {
        return { path: normalized, exists: false, frontmatter: {}, body: '' };
      }

      const doc = await ctx.store.readPage(normalized);

      if (!lines) {
        return {
          path: normalized,
          exists: true,
          frontmatter: doc.frontmatter,
          body: doc.body,
        };
      }

      const range = parseLineRange(lines);
      if (!range) {
        throw new MossbaseError(
          'INVALID_ARGUMENT',
          `Invalid line range "${lines}". Use format "start-end" with positive integers (e.g. "10-40").`,
        );
      }

      const bodyLines = getBodyLines(doc.body);
      const clamped = clampLineRange(range, bodyLines.length);
      const selected = bodyLines.slice(clamped.start - 1, clamped.end);

      return {
        path: normalized,
        exists: true,
        frontmatter: doc.frontmatter,
        body: selected.join('\n'),
        lines: `${clamped.start}-${clamped.end}`,
      };
    },
  });
}

export function createGetPageStructureTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'get_page_structure',
    label: 'Get page structure',
    description:
      'Get the structure of an OKF page: frontmatter, heading tree, and section line ranges. Does not return body text.',
    parameters: getPageStructureSchema,
    execute: async ({ path }) => {
      const normalized = normalizeToolPath(path);
      ctx.policies.augment.markRead(normalized);

      if (!(await ctx.store.exists(normalized))) {
        return {
          path: normalized,
          exists: false,
          frontmatter: {} as OKFFrontmatter,
          headings: [],
        };
      }

      const doc = await ctx.store.readPage(normalized);
      return {
        path: normalized,
        exists: true,
        frontmatter: doc.frontmatter,
        headings: extractHeadings(doc.body),
      };
    },
  });
}

export function createWritePageTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'write_page',
    label: 'Write page',
    description: 'Write or update an OKF page in the vault.',
    parameters: writePageSchema,
    execute: async ({ path, frontmatter, body }) => {
      const normalized = normalizeToolPath(path);
      const warnings: import('../policies/types.js').PolicyWarning[] = [];

      ctx.policies.augment.assertReadFirst(normalized);

      const exists = await ctx.store.exists(normalized);
      const existing = exists ? await ctx.store.readPage(normalized) : null;
      let mergedFrontmatter = existing
        ? mergeFrontmatter(existing.frontmatter, frontmatter)
        : frontmatter;

      const existingSources = existing?.frontmatter.sources as SourceRef[] | undefined;
      const incomingSources = frontmatter.sources as SourceRef[] | undefined;
      const autoSource = ctx.ingestSourceId
        ? { source_id: ctx.ingestSourceId }
        : undefined;
      mergedFrontmatter = {
        ...mergedFrontmatter,
        sources: mergeAugmentSources(existingSources, incomingSources, autoSource),
      };

      if (!mergedFrontmatter.verified_at) {
        mergedFrontmatter = {
          ...mergedFrontmatter,
          verified_at: new Date().toISOString(),
        };
      }

      if (existing) {
        for (const check of [
          ctx.policies.augment.checkHeadingsPreserved(existing.body, body),
          ctx.policies.augment.checkResourceUnchanged(
            existing.frontmatter,
            mergedFrontmatter,
          ),
          ctx.policies.augment.checkBodyNotShrunk(existing.body, body),
        ]) {
          if (check) {
            enforcePolicyViolation(check);
            if (check.action === 'warn') {
              warnings.push(violationToWarning(check));
            }
          }
        }
      } else {
        const mintCheck = ctx.policies.referenceMint.checkNewReferencePage(
          normalized,
          mergedFrontmatter,
          body,
        );
        if (mintCheck) {
          enforcePolicyViolation(mintCheck);
          if (mintCheck.action === 'warn') {
            warnings.push(violationToWarning(mintCheck));
          }
        }
      }

      validateForWrite({ frontmatter: mergedFrontmatter, body }, normalized);

      const citationCheck = ctx.policies.citation.check(body);
      if (citationCheck) {
        enforcePolicyViolation(citationCheck);
        if (citationCheck.action === 'warn') {
          warnings.push(violationToWarning(citationCheck));
        }
      }

      await ctx.store.writePage(normalized, {
        frontmatter: mergedFrontmatter,
        body,
      });

      ctx.policies.recordWrite(normalized);

      return toolResult({ path: normalized, written: true }, warnings);
    },
  });
}

export function createListPagesTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'list_pages',
    label: 'List pages',
    description: 'List OKF pages in the vault, optionally scoped to a directory.',
    parameters: listPagesSchema,
    execute: async ({ dir }) => ({
      pages: await ctx.store.listPages(dir ? normalizeToolPath(dir) : undefined),
    }),
  });
}

export function createDeletePageTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'delete_page',
    label: 'Delete page',
    description: 'Delete an OKF page from the vault.',
    parameters: pathSchema,
    execute: async ({ path }) => {
      const normalized = normalizeToolPath(path);
      ctx.policies.augment.assertReadFirst(normalized);
      await ctx.store.deletePage(normalized);
      return { path: normalized, deleted: true };
    },
  });
}

export function createReadIndexTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'read_index',
    label: 'Read index',
    description: 'Read an index.md file from the vault.',
    parameters: readIndexSchema,
    execute: async ({ dir }) => {
      const indexPath = indexRelativePath(dir);
      ctx.policies.augment.markRead(indexPath);
      return {
        dir: dir ?? '',
        content: await ctx.store.readIndex(dir ? normalizeToolPath(dir) : undefined),
      };
    },
  });
}

export function createWriteIndexTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'write_index',
    label: 'Write index',
    description: 'Write an index.md file in the vault.',
    parameters: writeIndexSchema,
    execute: async ({ dir, content }) => {
      const normalized = normalizeToolPath(dir);
      ctx.policies.augment.assertReadFirst(indexRelativePath(dir));
      await ctx.store.writeIndex(normalized, content);
      return { dir: normalized, written: true };
    },
  });
}

export function createReadLogTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'read_log',
    label: 'Read log',
    description: 'Read the vault activity log.',
    parameters: emptySchema,
    execute: async () => {
      ctx.policies.augment.markRead(LOG_PATH);
      return { content: await ctx.store.readLog() };
    },
  });
}

export function createAppendLogTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'append_log',
    label: 'Append log',
    description: 'Append a line to the vault activity log.',
    parameters: appendLogSchema,
    execute: async ({ line, date }) => {
      ctx.policies.augment.assertReadFirst(LOG_PATH);
      await ctx.store.appendLog(line, date);
      return { appended: true };
    },
  });
}

export function createSearchKbTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'search_kb',
    label: 'Search knowledge base',
    description: 'Search the knowledge base using grep-style matching.',
    parameters: searchKbSchema,
    execute: async ({ query, maxResults }) => ({
      results: await import('./search-kb.js').then((mod) =>
        mod.searchKb(ctx.store, query, { maxResults }),
      ),
    }),
  });
}

export function createFetchUrlTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'fetch_url',
    label: 'Fetch URL',
    description: 'Fetch a URL and return markdown text.',
    parameters: fetchUrlSchema,
    execute: async ({ url }) => {
      const { fetchUrl } = await import('../adapters/fetch.js');
      const result = await fetchUrl(url);
      return {
        url: result.url,
        title: result.title,
        mime: result.mime,
        text: result.text,
        links: result.links,
      };
    },
  });
}

export function createListSourcesTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'list_sources',
    label: 'List source items',
    description: 'List items available from the active source adapter.',
    parameters: emptySchema,
    execute: async () => {
      if (!ctx.source) {
        throw new MossbaseError('SOURCE_ERROR', 'No source adapter configured');
      }
      return { items: await ctx.source.listItems() };
    },
  });
}

export function createReadSourceTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'read_source',
    label: 'Read source item',
    description: 'Read one item from the active source adapter.',
    parameters: readSourceSchema,
    execute: async ({ id }) => {
      if (!ctx.source) {
        throw new MossbaseError('SOURCE_ERROR', 'No source adapter configured');
      }
      return await ctx.source.readItem(id);
    },
  });
}

function requireGit(ctx: ToolContext) {
  if (!ctx.config.git.enabled) {
    throw new MossbaseError('GIT_ERROR', 'Git is disabled for this vault');
  }
}

export function createGitCommitTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'git_commit',
    label: 'Git commit',
    description: 'Stage all changes and create a git commit.',
    parameters: gitCommitSchema,
    execute: async ({ message }) => {
      requireGit(ctx);
      const hash = await ctx.git.commit(message);
      return { hash };
    },
  });
}

export function createGitDiffTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'git_diff',
    label: 'Git diff',
    description: 'Show the current git diff.',
    parameters: gitDiffSchema,
    execute: async ({ ref }) => {
      requireGit(ctx);
      return { diff: await ctx.git.diff(ref) };
    },
  });
}

export function createGitLogTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'git_log',
    label: 'Git log',
    description: 'Show recent git commits.',
    parameters: gitLogSchema,
    execute: async ({ limit }) => {
      requireGit(ctx);
      return { commits: await ctx.git.log(limit) };
    },
  });
}

export function createGitCreateBranchTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'git_create_branch',
    label: 'Git create branch',
    description: 'Create and checkout a git branch.',
    parameters: gitCreateBranchSchema,
    execute: async ({ name }) => {
      requireGit(ctx);
      await ctx.git.createBranch(name);
      return { branch: name };
    },
  });
}

export function createGitMergeTool(ctx: ToolContext) {
  return defineTool(ctx, {
    name: 'git_merge',
    label: 'Git merge',
    description: 'Merge a git branch into the current branch.',
    parameters: gitMergeSchema,
    execute: async ({ branch, ffOnly }) => {
      requireGit(ctx);
      await ctx.git.merge(branch, { ffOnly });
      return { merged: branch };
    },
  });
}
