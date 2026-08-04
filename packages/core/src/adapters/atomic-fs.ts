import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { dirname, join, parse } from 'node:path';
import { randomBytes } from 'node:crypto';

function tempFileName(targetPath: string): string {
  const { base } = parse(targetPath);
  const rand = randomBytes(4).toString('hex');
  return `.${base}.tmp-${process.pid}-${rand}`;
}

/**
 * Atomically write a file by creating a temporary file in the same directory,
 * fsync-ing it, then renaming it over the target path. The containing
 * directory is also fsync-ed on platforms that support it.
 */
export function writeFileAtomic(targetPath: string, data: string | Buffer): void {
  const dir = dirname(targetPath);
  const tmpPath = join(dir, tempFileName(targetPath));

  try {
    mkdirSync(dir, { recursive: true });

    const fd = openSync(tmpPath, 'wx');
    try {
      if (typeof data === 'string') {
        writeSync(fd, data);
      } else {
        writeSync(fd, data);
      }
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }

    renameSync(tmpPath, targetPath);

    try {
      const dirFd = openSync(dir, 'r');
      try {
        fsyncSync(dirFd);
      } finally {
        closeSync(dirFd);
      }
    } catch {
      // Directory fsync is not supported on Windows; ignore.
    }
  } catch (error) {
    try {
      unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup failures.
    }
    throw error;
  }
}

/**
 * Append a single line to a file and fsync the result.
 * Creates the file if it does not exist.
 */
export function appendFileAtomic(targetPath: string, line: string): void {
  const fd = openSync(targetPath, 'a');
  try {
    writeSync(fd, line);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
