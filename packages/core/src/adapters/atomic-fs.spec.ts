import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { appendFileAtomic, writeFileAtomic } from './atomic-fs.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'mossbase-atomic-'));
  tempDirs.push(dir);
  return dir;
}

describe('writeFileAtomic', () => {
  it('writes data that can be read back', () => {
    const dir = makeTempDir();
    const target = join(dir, 'out.txt');

    writeFileAtomic(target, 'hello world');

    expect(readFileSync(target, 'utf8')).toBe('hello world');
  });

  it('writes Buffer data', () => {
    const dir = makeTempDir();
    const target = join(dir, 'out.bin');

    writeFileAtomic(target, Buffer.from([0, 1, 2, 3]));

    expect(readFileSync(target)).toEqual(Buffer.from([0, 1, 2, 3]));
  });

  it('overwrites an existing file', () => {
    const dir = makeTempDir();
    const target = join(dir, 'out.txt');
    writeFileAtomic(target, 'first');

    writeFileAtomic(target, 'second');

    expect(readFileSync(target, 'utf8')).toBe('second');
  });

  it('creates parent directories when needed', () => {
    const dir = makeTempDir();
    const target = join(dir, 'nested', 'dir', 'out.txt');

    writeFileAtomic(target, 'nested content');

    expect(readFileSync(target, 'utf8')).toBe('nested content');
  });

  it('leaves no temporary file when rename fails', () => {
    const dir = makeTempDir();
    const targetDir = join(dir, 'target-dir');
    mkdirSync(targetDir);

    expect(() => writeFileAtomic(targetDir, 'data')).toThrow();

    expect(readdirSync(dir)).toEqual(['target-dir']);
  });
});

describe('appendFileAtomic', () => {
  it('creates a file and appends a line', () => {
    const dir = makeTempDir();
    const target = join(dir, 'log.txt');

    appendFileAtomic(target, 'first line\n');

    expect(readFileSync(target, 'utf8')).toBe('first line\n');
  });

  it('appends to an existing file without overwriting', () => {
    const dir = makeTempDir();
    const target = join(dir, 'log.txt');
    mkdirSync(dir, { recursive: true });
    writeFileAtomic(target, 'initial\n');

    appendFileAtomic(target, 'appended\n');

    expect(readFileSync(target, 'utf8')).toBe('initial\nappended\n');
  });
});
