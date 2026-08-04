import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLI_VERSION } from './version.js';

describe('@mossbase/cli version', () => {
  it('reads the CLI package version from package.json', () => {
    const pkg = JSON.parse(
      readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'),
    ) as { version: string };
    expect(CLI_VERSION).toBe(pkg.version);
  });
});
