import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TOOL_NAMES,
  getToolInputSchema,
  pathSchema,
  runIngestSchema,
  runExtractSchema,
  runQuerySchema,
} from '@mossbase/core';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Check as typeboxCheck } from 'typebox/value';
import {
  createMossbaseMcpContext,
  createMossbaseMcpServer,
  MCP_TOOL_NAMES,
  RUN_EXTRACT_TOOL_DESCRIPTION,
  RUN_INGEST_TOOL_DESCRIPTION,
  registerMossbaseTools,
} from './mcp-tools.js';
import { resolveMcpToolNames } from './capabilities.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function createVault(): string {
  const root = mkdtempSync(join(tmpdir(), 'mossbase-mcp-'));
  tempDirs.push(root);
  mkdirSync(join(root, '.mossbase'), { recursive: true });
  mkdirSync(join(root, 'topics'), { recursive: true });
  writeFileSync(
    join(root, '.mossbase', 'config.yaml'),
    [
      'name: mcp-vault',
      'okf_version: "0.1"',
      'schema_pack: research',
      'agent:',
      '  default_model:',
      '    provider: anthropic',
      '    model: claude-sonnet-4-6',
      '  lightweight_model:',
      '    provider: anthropic',
      '    model: claude-haiku-4-5',
      '  max_steps: 10',
      '  temperature: 0.2',
      'git:',
      '  enabled: false',
      '  auto_commit: false',
      '  draft_branch: false',
      'search:',
      '  strategy: auto',
      '  hybrid_threshold_pages: 200',
      'provenance:',
      '  enabled: false',
      '  track_source_hash: false',
    ].join('\n'),
    'utf8',
  );
  writeFileSync(
    join(root, 'topics', 'alpha.md'),
    '---\ntype: Topic\ntitle: Alpha\ndescription: Test topic\n---\n\n# Alpha\n',
    'utf8',
  );
  return root;
}

describe('MCP tool inventory', () => {
  it('exposes all core tools plus runners', () => {
    expect(MCP_TOOL_NAMES).toHaveLength(TOOL_NAMES.length + 5);
    expect(MCP_TOOL_NAMES).toContain('run_extract');
    expect(MCP_TOOL_NAMES).toContain('read_page');
  });

  it('attaches TypeBox/JSON schemas to core tools', () => {
    const vaultRoot = createVault();
    const { registry } = createMossbaseMcpContext(vaultRoot);
    const schema = getToolInputSchema(registry.read_page);
    expect(typeboxCheck(schema, { path: 'topics/alpha.md' })).toBe(true);
    expect(typeboxCheck(schema, {})).toBe(false);
  });

  it('validates runner schemas', () => {
    expect(() =>
      runIngestSchema.parse({ source: 'https://example.com', kind: 'web' }),
    ).not.toThrow();
    expect(() => runQuerySchema.parse({ question: 'What is Alpha?' })).not.toThrow();
    expect(() =>
      runExtractSchema.parse({ source: 'https://example.com/article' }),
    ).not.toThrow();
    expect(typeboxCheck(pathSchema, {})).toBe(false);
  });
});

describe('registerMossbaseTools', () => {
  it('registers only agent tools by default', async () => {
    const vaultRoot = createVault();
    const ctx = createMossbaseMcpContext(vaultRoot);
    const handlers = new Map<string, (args: Record<string, unknown>) => Promise<unknown>>();

    const mockServer = {
      registerTool: vi.fn(
        (
          name: string,
          _config: unknown,
          handler: (args: Record<string, unknown>) => Promise<unknown>,
        ) => {
          handlers.set(name, handler);
        },
      ),
    } as unknown as McpServer;

    registerMossbaseTools(mockServer, ctx, {
      runIngest: async () => ({ ok: true }),
      runIngestStatus: async () => ({ status: 'complete' }),
      runExtract: async () => ({ ok: true }),
      runQuery: async () => ({ answer: 'test' }),
      runLint: async () => ({ issues: [] }),
    });

    expect(mockServer.registerTool).toHaveBeenCalledTimes(5);
    expect(handlers.has('run_query')).toBe(true);
    expect(handlers.has('read_page')).toBe(false);
  });

  it('registers read tools when read capability is enabled', async () => {
    const vaultRoot = createVault();
    const ctx = createMossbaseMcpContext(vaultRoot);
    const handlers = new Map<string, (args: Record<string, unknown>) => Promise<unknown>>();

    const mockServer = {
      registerTool: vi.fn(
        (
          name: string,
          _config: unknown,
          handler: (args: Record<string, unknown>) => Promise<unknown>,
        ) => {
          handlers.set(name, handler);
        },
      ),
    } as unknown as McpServer;

    registerMossbaseTools(
      mockServer,
      ctx,
      {
        runIngest: async () => ({ ok: true }),
        runIngestStatus: async () => ({ status: 'complete' }),
        runExtract: async () => ({ ok: true }),
        runQuery: async () => ({ answer: 'test' }),
        runLint: async () => ({ issues: [] }),
      },
      ['agent', 'read'],
    );

    expect(mockServer.registerTool).toHaveBeenCalledTimes(
      resolveMcpToolNames(['agent', 'read']).length,
    );

    const readPage = handlers.get('read_page');
    expect(readPage).toBeDefined();
    const result = await readPage!({ path: 'topics/alpha.md' });
    const text = result.content[0]?.text;
    expect(text).toContain('"title": "Alpha"');
  });

  it('documents ingest vs extract for MCP clients', () => {
    const vaultRoot = createVault();
    const ctx = createMossbaseMcpContext(vaultRoot);
    const toolConfigs = new Map<string, { description: string }>();

    const mockServer = {
      registerTool: vi.fn(
        (
          name: string,
          config: { description: string },
          _handler: (args: Record<string, unknown>) => Promise<unknown>,
        ) => {
          toolConfigs.set(name, config);
        },
      ),
    } as unknown as McpServer;

    registerMossbaseTools(mockServer, ctx, {
      runIngest: async () => ({ ok: true }),
      runIngestStatus: async () => ({ status: 'complete' }),
      runExtract: async () => ({ ok: true }),
      runQuery: async () => ({ answer: 'test' }),
      runLint: async () => ({ issues: [] }),
    });

    expect(toolConfigs.get('run_ingest')?.description).toBe(
      RUN_INGEST_TOOL_DESCRIPTION,
    );
    expect(toolConfigs.get('run_extract')?.description).toBe(
      RUN_EXTRACT_TOOL_DESCRIPTION,
    );
    expect(RUN_INGEST_TOOL_DESCRIPTION).toMatch(/knowledge base/i);
    expect(RUN_INGEST_TOOL_DESCRIPTION).toMatch(/run_extract/i);
    expect(RUN_EXTRACT_TOOL_DESCRIPTION).toMatch(/Does NOT/i);
    expect(RUN_EXTRACT_TOOL_DESCRIPTION).toMatch(/run_ingest/i);
  });
});

describe('createMossbaseMcpServer', () => {
  it('constructs an MCP server for a vault', () => {
    const vaultRoot = createVault();
    const server = createMossbaseMcpServer(vaultRoot);
    expect(server).toBeInstanceOf(McpServer);
  });
});
