import { describe, expect, it } from 'vitest';
import { mapWithConcurrency } from './concurrency.js';

describe('mapWithConcurrency', () => {
  it('returns results in input order', async () => {
    const items = [3, 1, 2];
    const result = await mapWithConcurrency(items, 2, async (value) => value * 2);
    expect(result).toEqual([6, 2, 4]);
  });

  it('limits concurrent invocations', async () => {
    const items = [1, 2, 3, 4, 5];
    const limit = 2;
    let running = 0;
    let maxRunning = 0;

    const result = await mapWithConcurrency(items, limit, async (value) => {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((resolve) => setTimeout(resolve, value * 5));
      running -= 1;
      return value * 10;
    });

    expect(result).toEqual([10, 20, 30, 40, 50]);
    expect(maxRunning).toBeLessThanOrEqual(limit);
    expect(maxRunning).toBeGreaterThan(1);
  });

  it('handles empty arrays', async () => {
    const result = await mapWithConcurrency<number, number>([], 4, async (value) => value);
    expect(result).toEqual([]);
  });

  it('allows limit larger than array length', async () => {
    const items = [7, 8];
    const result = await mapWithConcurrency(items, 10, async (value) => value + 1);
    expect(result).toEqual([8, 9]);
  });

  it('uses limit of 1 sequentially', async () => {
    const items = [1, 2, 3];
    let maxRunning = 0;
    let running = 0;

    const result = await mapWithConcurrency(items, 1, async (value) => {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return value;
    });

    expect(result).toEqual([1, 2, 3]);
    expect(maxRunning).toBe(1);
  });

  it('rejects when limit is not positive', async () => {
    await expect(mapWithConcurrency([1], 0, async (value) => value)).rejects.toThrow(
      /positive integer/i,
    );
    await expect(mapWithConcurrency([1], -1, async (value) => value)).rejects.toThrow(
      /positive integer/i,
    );
  });

  it('propagates mapper errors', async () => {
    const items = [1, 2, 3];
    await expect(
      mapWithConcurrency(items, 2, async (value) => {
        if (value === 2) {
          throw new Error('mapper failure');
        }
        return value;
      }),
    ).rejects.toThrow('mapper failure');
  });
});
