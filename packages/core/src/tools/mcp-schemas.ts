import { z } from 'zod';

/**
 * MCP protocol schemas for the run_* tools. These are Zod schemas (not agent
 * tool schemas) because the MCP SDK validates tool input with Zod and the
 * consumers rely on `z.infer`.
 */
export const runIngestSchema = z.object({
  source: z
    .string()
    .describe(
      'Source URI, path, or URL to add to the knowledge base (extract + ingest pipeline)',
    ),
  kind: z.enum(['auto', 'file', 'web', 'github']).optional().describe('Source adapter kind'),
  noDraft: z.boolean().optional().describe('Write directly to the current branch'),
  skill: z.string().optional().describe('Extraction skill name'),
  extract: z
    .union([z.boolean(), z.literal('auto')])
    .optional()
    .describe('Extraction mode; default auto'),
  noExtract: z.boolean().optional().describe('Skip extraction before ingest'),
  noCache: z.boolean().optional().describe('Bypass extract cache during ingest'),
  skipValidate: z
    .boolean()
    .optional()
    .describe('Skip pre-ingest content validation agent'),
  skipTuning: z.boolean().optional().describe('Skip pre-ingest tuning pass'),
  emphasis: z
    .string()
    .optional()
    .describe('Steer ingest priorities; overrides tuning skip recommendations'),
  model: z.string().optional().describe('Model override (provider/model)'),
  baseUrl: z
    .string()
    .optional()
    .describe('OpenAI-compatible base URL (with model openai/...)'),
  async: z
    .boolean()
    .optional()
    .describe(
      'When true, return immediately with jobId (MCP: poll run_ingest_status)',
    ),
});

export const runIngestStatusSchema = z.object({
  jobId: z.string().describe('Job ID returned by async run_ingest'),
});

export const runExtractSchema = z.object({
  source: z
    .string()
    .describe(
      'Source URI, path, or URL to extract to markdown only (does not update the knowledge base)',
    ),
  kind: z.enum(['auto', 'file', 'web', 'github']).optional().describe('Source kind hint'),
  skill: z.string().optional().describe('Extraction skill name'),
  noCache: z.boolean().optional().describe('Bypass extract cache'),
  model: z.string().optional().describe('Model override (provider/model)'),
  baseUrl: z
    .string()
    .optional()
    .describe('OpenAI-compatible base URL (with model openai/...)'),
});

export const runQuerySchema = z.object({
  question: z.string().describe('Natural-language question'),
  save: z.boolean().optional().describe('Save the answer as a Note page'),
  suggestSave: z
    .boolean()
    .optional()
    .describe('Suggest saving high-value answers without auto-writing'),
  format: z
    .enum(['default', 'comparison'])
    .optional()
    .describe('Answer format (default or comparison)'),
  model: z.string().optional().describe('Model override (provider/model)'),
  baseUrl: z
    .string()
    .optional()
    .describe('OpenAI-compatible base URL (with model openai/...)'),
});

export const runLintSchema = z.object({
  fix: z.boolean().optional().describe('Propose fixes on a draft branch'),
  minScore: z.number().optional().describe('Minimum health score to pass'),
  reportPath: z.string().optional().describe('Write lint report JSON to this path'),
  model: z.string().optional().describe('Model override (provider/model)'),
  baseUrl: z
    .string()
    .optional()
    .describe('OpenAI-compatible base URL (with model openai/...)'),
});
