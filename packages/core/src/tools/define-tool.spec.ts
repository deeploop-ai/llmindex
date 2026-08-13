import { describe, expect, it, vi } from 'vitest';
import { Type } from 'typebox';
import { applyDefaults, defineTool } from './define-tool.js';
import type { ToolContext } from './context.js';

function createCtx(): ToolContext {
  return {
    store: {} as ToolContext['store'],
    git: {} as ToolContext['git'],
    config: {} as ToolContext['config'],
    policies: {} as ToolContext['policies'],
    draftMode: false,
  };
}

describe('applyDefaults', () => {
  const schema = Type.Object({
    lines: Type.Optional(Type.Integer({ minimum: 1, maximum: 20, default: 5 })),
    params: Type.Optional(
      Type.Record(Type.String(), Type.Unknown(), { default: {} }),
    ),
    confidence: Type.Optional(
      Type.Union(
        [Type.Literal('high'), Type.Literal('medium'), Type.Literal('low')],
        { default: 'medium' },
      ),
    ),
  });

  it('fills default values for missing optional fields', () => {
    const args = applyDefaults(schema, {});
    expect(args).toEqual({ lines: 5, params: {}, confidence: 'medium' });
  });

  it('keeps explicitly provided values', () => {
    const args = applyDefaults(schema, { lines: 10, confidence: 'high' });
    expect(args).toEqual({ lines: 10, params: {}, confidence: 'high' });
  });
});

describe('defineTool default injection', () => {
  it('passes defaulted args to the executor when optional params are omitted', async () => {
    const schema = Type.Object({
      emphasis: Type.Optional(Type.Array(Type.String(), { default: [] })),
      skip_patterns: Type.Optional(Type.Array(Type.String(), { default: [] })),
    });
    const execute = vi.fn(async () => 'ok');

    const tool = defineTool(createCtx(), {
      name: 'test_tool',
      label: 'Test tool',
      description: 'A test tool.',
      parameters: schema,
      execute,
    });

    await tool.execute('call-1', {});

    expect(execute).toHaveBeenCalledWith(
      { emphasis: [], skip_patterns: [] },
      expect.anything(),
    );
  });

  it('leaves provided args untouched', async () => {
    const schema = Type.Object({
      emphasis: Type.Optional(Type.Array(Type.String(), { default: [] })),
    });
    const execute = vi.fn(async () => 'ok');

    const tool = defineTool(createCtx(), {
      name: 'test_tool',
      label: 'Test tool',
      description: 'A test tool.',
      parameters: schema,
      execute,
    });

    await tool.execute('call-1', { emphasis: ['draft'] });

    expect(execute).toHaveBeenCalledWith(
      { emphasis: ['draft'] },
      expect.anything(),
    );
  });
});
