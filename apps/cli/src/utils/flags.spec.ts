import { describe, expect, it } from 'vitest';
import { negativeFlag } from './flags.js';

describe('negativeFlag', () => {
  it('is true when the declared no* arg is set', () => {
    expect(negativeFlag({ noCache: true }, 'noCache', 'cache')).toBe(true);
  });

  it('is true when citty negates the positive name (--no-cache → cache: false)', () => {
    expect(negativeFlag({ noCache: false, cache: false }, 'noCache', 'cache')).toBe(true);
  });

  it('is false when neither form is present', () => {
    expect(negativeFlag({ noCache: false }, 'noCache', 'cache')).toBe(false);
  });

  it('is false when the positive form is explicitly enabled', () => {
    expect(negativeFlag({ noCache: false, cache: true }, 'noCache', 'cache')).toBe(false);
  });
});
