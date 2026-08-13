import { describe, expect, it } from 'vitest';
import { Type } from 'typebox';
import { typeboxToZod } from './typebox-to-zod.js';

describe('typeboxToZod', () => {
  it('converts object with required/optional properties', () => {
    const schema = Type.Object({
      path: Type.String(),
      lines: Type.Optional(Type.String()),
    });

    const zod = typeboxToZod(schema);
    expect(zod.safeParse({ path: 'a.md' }).success).toBe(true);
    expect(zod.safeParse({}).success).toBe(false);
  });

  it('converts enums to z.enum', () => {
    const schema = Type.Object({
      action: Type.Enum({ create: 'create', update: 'update' }),
    });

    const zod = typeboxToZod(schema);
    expect(zod.safeParse({ action: 'create' }).success).toBe(true);
    expect(zod.safeParse({ action: 'delete' }).success).toBe(false);
  });

  it('applies defaults through z.default', () => {
    const schema = Type.Object({
      lines: Type.Optional(
        Type.Integer({ minimum: 1, maximum: 20, default: 5 }),
      ),
    });

    const zod = typeboxToZod(schema);
    expect(zod.safeParse({}).success).toBe(true);
    expect(zod.parse({})).toEqual({ lines: 5 });
  });

  it('returns the single variant directly for one-element anyOf', () => {
    const schema = Type.Object({
      task: Type.Union([Type.Literal('query')]),
    });

    const zod = typeboxToZod(schema);
    // Single-variant union collapses to the literal itself.
    expect(zod.safeParse({ task: 'query' }).success).toBe(true);
    expect(zod.safeParse({ task: 'lint' }).success).toBe(false);
  });

  it('converts literal unions to z.union', () => {
    const schema = Type.Object({
      confidence: Type.Union([
        Type.Literal('high'),
        Type.Literal('medium'),
        Type.Literal('low'),
      ]),
    });

    const zod = typeboxToZod(schema);
    expect(zod.safeParse({ confidence: 'high' }).success).toBe(true);
    expect(zod.safeParse({ confidence: 'nope' }).success).toBe(false);
  });

  it('converts records to z.record', () => {
    const schema = Type.Object({
      params: Type.Record(Type.String(), Type.Unknown()),
    });

    const zod = typeboxToZod(schema);
    expect(zod.safeParse({ params: { a: 1 } }).success).toBe(true);
  });

  it('converts arrays and integer bounds', () => {
    const schema = Type.Object({
      tags: Type.Array(Type.String()),
      count: Type.Optional(Type.Integer({ minimum: 1 })),
    });

    const zod = typeboxToZod(schema);
    expect(zod.safeParse({ tags: ['a'], count: 2 }).success).toBe(true);
    expect(zod.safeParse({ tags: ['a'], count: 1.5 }).success).toBe(false);
  });
});
