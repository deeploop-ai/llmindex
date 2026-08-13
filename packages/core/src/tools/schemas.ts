import { Type } from 'typebox';

export const pathSchema = Type.Object({
  path: Type.String({ description: 'Vault-relative path to the OKF page' }),
});

export const readPageSchema = Type.Object({
  path: Type.String({ description: 'Vault-relative path to the OKF page' }),
  lines: Type.Optional(
    Type.String({
      description:
        'Optional 1-based inclusive line range within the page body, e.g. "10-40". Must match ranges returned by get_page_structure.',
    }),
  ),
});

export const getPageStructureSchema = Type.Object({
  path: Type.String({ description: 'Vault-relative path to the OKF page' }),
});

export const writePageSchema = Type.Object({
  path: Type.String({ description: 'Vault-relative path to the OKF page' }),
  frontmatter: Type.Record(Type.String(), Type.Unknown(), {
    description: 'YAML frontmatter fields',
  }),
  body: Type.String({ description: 'Markdown body' }),
});

export const listPagesSchema = Type.Object({
  dir: Type.Optional(Type.String({ description: 'Optional directory scope' })),
});

export const readIndexSchema = Type.Object({
  dir: Type.Optional(
    Type.String({ description: 'Directory containing index.md' }),
  ),
});

export const writeIndexSchema = Type.Object({
  dir: Type.String({ description: 'Directory to write index.md into' }),
  content: Type.String({ description: 'index.md markdown content' }),
});

export const emptySchema = Type.Object({});

export const appendLogSchema = Type.Object({
  line: Type.String({ description: 'Log line to append' }),
  date: Type.Optional(
    Type.String({ description: 'ISO date group (YYYY-MM-DD)' }),
  ),
});

export const searchKbSchema = Type.Object({
  query: Type.String({ description: 'Case-insensitive substring search query' }),
  maxResults: Type.Optional(
    Type.Integer({
      minimum: 1,
      description: 'Maximum results to return (default 50)',
    }),
  ),
});

export const fetchUrlSchema = Type.Object({
  url: Type.String({ format: 'uri', description: 'URL to fetch' }),
});

export const readSourceSchema = Type.Object({
  id: Type.String({ description: 'Source item identifier' }),
});

export const gitCommitSchema = Type.Object({
  message: Type.String({ description: 'Commit message' }),
});

export const gitDiffSchema = Type.Object({
  ref: Type.Optional(
    Type.String({ description: 'Optional git ref to diff against' }),
  ),
});

export const gitLogSchema = Type.Object({
  limit: Type.Optional(
    Type.Integer({ minimum: 1, description: 'Maximum commits to return' }),
  ),
});

export const gitCreateBranchSchema = Type.Object({
  name: Type.String({ description: 'Branch name to create and checkout' }),
});

export const gitMergeSchema = Type.Object({
  branch: Type.String({ description: 'Branch to merge into the current branch' }),
  ffOnly: Type.Optional(
    Type.Boolean({ description: 'Fast-forward only merge' }),
  ),
});
