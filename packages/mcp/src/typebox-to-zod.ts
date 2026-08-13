import type { TSchema } from 'typebox';
import { z } from 'zod';

type JsonSchemaRecord = Record<string, unknown>;

function isObject(value: unknown): value is JsonSchemaRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Convert a TypeBox schema (which is a JSON Schema at runtime) into the Zod
 * schema the MCP SDK requires for tool input validation. Covers the subset
 * used by the mossbase agent tools (objects, optional/required properties,
 * strings, integers, numbers, booleans, arrays, records, enum, defaults, and
 * literal unions).
 */
export function typeboxToZod(schema: TSchema): z.ZodTypeAny {
  const s = schema as JsonSchemaRecord;

  if (Array.isArray(s.anyOf)) {
    const variants = (s.anyOf as TSchema[]).map(typeboxToZod);
    if (variants.length === 0) {
      return z.unknown();
    }
    if (variants.length === 1) {
      return variants[0] as z.ZodTypeAny;
    }
    return z.union(variants as [z.ZodTypeAny, z.ZodTypeAny, ...z.ZodTypeAny[]]);
  }

  if (s.enum !== undefined) {
    const values = s.enum as Array<string | number | boolean | null>;
    if (values.length === 0) {
      return z.never();
    }
    if (values.length === 1) {
      return z.literal(values[0] as string | number | boolean | null);
    }
    const allStrings = values.every((value) => typeof value === 'string');
    if (allStrings) {
      return z.enum(values as [string, string, ...string[]]);
    }
    const literalVariants = values.map((value) =>
      z.literal(value as string | number | boolean | null),
    );
    return z.union(
      literalVariants as unknown as [
        z.ZodTypeAny,
        z.ZodTypeAny,
        ...z.ZodTypeAny[],
      ],
    );
  }

  if (s.const !== undefined) {
    return z.literal(s.const as string | number | boolean);
  }

  const base = buildBaseZod(s);
  return applyDefault(s, base);
}

function buildBaseZod(s: JsonSchemaRecord): z.ZodTypeAny {
  switch (s.type) {
    case 'object': {
      if (isObject(s.properties) && Object.keys(s.properties).length > 0) {
        const shape: Record<string, z.ZodTypeAny> = {};
        const required = new Set<string>((s.required as string[]) ?? []);
        for (const [key, value] of Object.entries(s.properties)) {
          const propSchema = typeboxToZod(value as TSchema);
          shape[key] = required.has(key) ? propSchema : z.optional(propSchema);
        }
        return z.object(shape);
      }
      // Type.Record renders as patternProperties.
      return z.record(z.string(), z.unknown());
    }
    case 'array': {
      const items = s.items as TSchema | undefined;
      return items ? z.array(typeboxToZod(items)) : z.array(z.unknown());
    }
    case 'string':
      return z.string();
    case 'integer':
      return z.number().int();
    case 'number':
      return z.number();
    case 'boolean':
      return z.boolean();
    case 'null':
      return z.null();
    default:
      return z.unknown();
  }
}

function applyDefault(s: JsonSchemaRecord, base: z.ZodTypeAny): z.ZodTypeAny {
  if (s.default !== undefined) {
    return base.default(s.default);
  }
  return base;
}
