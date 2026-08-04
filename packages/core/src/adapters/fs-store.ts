import {
  accessSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import fg from 'fast-glob';
import { MossbaseError } from '../errors.js';
import { parseOKF, serializeOKF } from '../okf/document.js';
import { isReservedFilename } from '../okf/paths.js';
import type { OKFDocument } from '../okf/types.js';
import {
  normalizeRelativePath,
  resolveContainedPath,
} from '../utils/path-safety.js';
import { appendFileAtomic, writeFileAtomic } from './atomic-fs.js';
import type { KnowledgeStore } from './types.js';
import { getCurrentMutation } from '../engine/mutation.js';

const LOG_FILE = 'log.md';
const INDEX_FILE = 'index.md';
const LOG_HEADER = '# Knowledge Base Activity Log';
const LOG_TAIL_READ_SIZE = 4096;

function resolveVaultPath(vaultRoot: string, relativePath: string): string {
  return resolveContainedPath(vaultRoot, relativePath);
}

function ensureParentDir(filePath: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
}

export class FsKnowledgeStore implements KnowledgeStore {
  readonly vaultRoot: string;

  constructor(vaultRoot: string) {
    this.vaultRoot = resolve(vaultRoot);
  }

  async exists(relativePath: string): Promise<boolean> {
    try {
      accessSync(resolveVaultPath(this.vaultRoot, relativePath));
      return true;
    } catch {
      return false;
    }
  }

  async readPage(relativePath: string): Promise<OKFDocument> {
    const absolute = resolveVaultPath(this.vaultRoot, relativePath);
    try {
      return parseOKF(readFileSync(absolute, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new MossbaseError('VAULT_NOT_FOUND', `Page not found: ${relativePath}`);
      }
      throw error;
    }
  }

  async writePage(relativePath: string, doc: OKFDocument): Promise<void> {
    const absolute = resolveVaultPath(this.vaultRoot, relativePath);
    ensureParentDir(absolute);
    getCurrentMutation()?.snapshot(relativePath);
    writeFileAtomic(absolute, serializeOKF(doc));
  }

  async deletePage(relativePath: string): Promise<void> {
    const absolute = resolveVaultPath(this.vaultRoot, relativePath);
    getCurrentMutation()?.snapshot(relativePath);
    try {
      unlinkSync(absolute);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new MossbaseError('VAULT_NOT_FOUND', `Page not found: ${relativePath}`);
      }
      throw error;
    }
  }

  async listPages(dir = ''): Promise<string[]> {
    const normalizedDir = normalizeRelativePath(dir);
    if (normalizedDir) {
      resolveVaultPath(this.vaultRoot, normalizedDir);
    }
    const pattern = normalizedDir ? `${normalizedDir}/**/*.md` : '**/*.md';
    const files = await fg(pattern, {
      cwd: this.vaultRoot,
      onlyFiles: true,
      dot: false,
    });

    return files
      .map((file) => file.replace(/\\/g, '/'))
      .filter((file) => !isReservedFilename(file))
      .sort();
  }

  async readIndex(dir = ''): Promise<string | null> {
    const relative = normalizeRelativePath(dir ? `${dir}/${INDEX_FILE}` : INDEX_FILE);
    if (!(await this.exists(relative))) {
      return null;
    }
    return readFileSync(resolveVaultPath(this.vaultRoot, relative), 'utf8');
  }

  async writeIndex(dir: string, content: string): Promise<void> {
    const relative = normalizeRelativePath(dir ? `${dir}/${INDEX_FILE}` : INDEX_FILE);
    const absolute = resolveVaultPath(this.vaultRoot, relative);
    ensureParentDir(absolute);
    const body = content.endsWith('\n') ? content : `${content}\n`;
    getCurrentMutation()?.snapshot(relative);
    writeFileAtomic(absolute, body);
  }

  async readLog(): Promise<string> {
    if (!(await this.exists(LOG_FILE))) {
      return `${LOG_HEADER}\n`;
    }
    return readFileSync(resolveVaultPath(this.vaultRoot, LOG_FILE), 'utf8');
  }

  async appendLog(line: string, date?: string): Promise<void> {
    const logDate = date ?? new Date().toISOString().slice(0, 10);
    const absolute = resolveVaultPath(this.vaultRoot, LOG_FILE);
    ensureParentDir(absolute);
    getCurrentMutation()?.snapshot(LOG_FILE);

    const dateHeader = `## ${logDate}`;
    let needsDateHeader = true;
    let needsLogHeader = false;

    try {
      const stats = statSync(absolute);
      const readSize = Math.min(stats.size, LOG_TAIL_READ_SIZE);
      const fd = openSync(absolute, 'r');
      let tail = '';
      try {
        const buffer = Buffer.alloc(readSize);
        readSync(fd, buffer, 0, readSize, stats.size - readSize);
        tail = buffer.toString('utf8');
      } finally {
        closeSync(fd);
      }
      needsDateHeader = !tail.split(/\r?\n/).some((value) => value.trim() === dateHeader);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        needsDateHeader = true;
        needsLogHeader = true;
      } else {
        throw error;
      }
    }

    const parts: string[] = [];
    if (needsLogHeader) {
      parts.push(`${LOG_HEADER}\n\n`);
    }
    if (needsDateHeader) {
      parts.push(`${dateHeader}\n`);
    }
    parts.push(`* ${line}\n`);

    appendFileAtomic(absolute, parts.join(''));
  }
}
