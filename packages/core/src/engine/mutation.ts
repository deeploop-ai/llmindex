import { createHash } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
} from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { writeFileAtomic } from '../adapters/atomic-fs.js';
import { MossbaseError } from '../errors.js';
import { resolveContainedPath } from '../utils/path-safety.js';

export type MutationStatus = 'active' | 'committed' | 'rolled_back';

export interface MutationJournalEntry {
  /** Vault-relative posix path of the changed file. */
  relPath: string;
  /** Snapshot file name inside the journal's snapshots dir (absent when the file did not exist before the mutation). */
  snapshot?: string;
}

export interface MutationJournalRecord {
  id: string;
  op: string;
  status: MutationStatus;
  startedAt: string;
  entries: MutationJournalEntry[];
}

export interface Mutation {
  readonly id: string;
  readonly vaultRoot: string;
  readonly op: string;
  /** Capture pre-write state of `relPath` once; no-op if already captured. */
  snapshot(relPath: string): void;
  /** Mark the mutation committed and drop its snapshots. */
  commit(): void;
  /** Restore every captured path from its snapshot; delete files created by the mutation. */
  rollback(): void;
}

const MUTATION_CONTEXT = new AsyncLocalStorage<Mutation>();
const JOURNAL_ROOT = '.mossbase/journal';

function journalDirFor(vaultRoot: string, id: string): string {
  return join(resolve(vaultRoot), JOURNAL_ROOT, id);
}

function journalFileFor(journalDir: string): string {
  return join(journalDir, 'journal.json');
}

function snapshotsDirFor(journalDir: string): string {
  return join(journalDir, 'snapshots');
}

function snapshotName(relPath: string): string {
  return createHash('sha1').update(relPath).digest('hex');
}

function writeJournal(journalDir: string, record: MutationJournalRecord): void {
  writeFileAtomic(journalFileFor(journalDir), `${JSON.stringify(record, null, 2)}\n`);
}

function readJournalRecord(journalDir: string): MutationJournalRecord | undefined {
  const path = journalFileFor(journalDir);
  if (!existsSync(path)) {
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as MutationJournalRecord;
  } catch {
    return undefined;
  }
}

function restoreFromSnapshot(snapshotPath: string, targetPath: string): void {
  mkdirSync(dirname(targetPath), { recursive: true });
  copyFileSync(snapshotPath, targetPath);
}

class MutationImpl implements Mutation {
  readonly id: string;
  readonly vaultRoot: string;
  readonly op: string;
  private readonly journalDir: string;
  private readonly snapshotsDir: string;
  private readonly entries = new Map<string, MutationJournalEntry>();
  private status: MutationStatus = 'active';

  constructor(vaultRoot: string, op: string) {
    this.vaultRoot = resolve(vaultRoot);
    this.op = op;
    this.id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    this.journalDir = journalDirFor(this.vaultRoot, this.id);
    this.snapshotsDir = snapshotsDirFor(this.journalDir);
    recoverPendingJournals(this.vaultRoot);
    mkdirSync(this.snapshotsDir, { recursive: true });
    writeJournal(this.journalDir, this.record());
  }

  private record(): MutationJournalRecord {
    return {
      id: this.id,
      op: this.op,
      status: this.status,
      startedAt: new Date().toISOString(),
      entries: [...this.entries.values()],
    };
  }

  private persist(): void {
    writeJournal(this.journalDir, this.record());
  }

  snapshot(relPath: string): void {
    if (this.status !== 'active') {
      throw new MossbaseError('OKF_DOCUMENT_ERROR', 'Mutation is no longer active');
    }
    const normalized = relPath.replace(/\\/g, '/');
    if (this.entries.has(normalized)) {
      return;
    }

    const absolute = resolveContainedPath(this.vaultRoot, normalized);
    const entry: MutationJournalEntry = { relPath: normalized };

    if (existsSync(absolute)) {
      const name = snapshotName(normalized);
      const snapshotPath = join(this.snapshotsDir, name);
      try {
        linkSync(absolute, snapshotPath);
      } catch {
        copyFileSync(absolute, snapshotPath);
      }
      entry.snapshot = name;
    }

    this.entries.set(normalized, entry);
    this.persist();
  }

  commit(): void {
    if (this.status !== 'active') {
      return;
    }
    this.status = 'committed';
    this.persist();
    rmSync(this.journalDir, { recursive: true, force: true });
  }

  rollback(): void {
    if (this.status !== 'active') {
      return;
    }
    for (const entry of [...this.entries.values()].reverse()) {
      const absolute = resolveContainedPath(this.vaultRoot, entry.relPath);
      if (entry.snapshot) {
        restoreFromSnapshot(join(this.snapshotsDir, entry.snapshot), absolute);
      } else {
        try {
          unlinkSync(absolute);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            throw error;
          }
        }
      }
    }
    this.status = 'rolled_back';
    rmSync(this.journalDir, { recursive: true, force: true });
  }
}

/**
 * Run `fn` inside a new mutation: every file write/delete performed through the
 * knowledge store (and schema-pack skeleton copies) is snapshot-backed and
 * rolled back when `fn` throws. Nested calls merge into the outer mutation so
 * a failure anywhere in the outer scope restores the whole vault.
 */
export function runInMutation<T>(vaultRoot: string, op: string, fn: () => T): T {
  const existing = getCurrentMutation();
  if (existing) {
    return fn();
  }
  const mutation = new MutationImpl(vaultRoot, op);
  return MUTATION_CONTEXT.run(mutation, () => {
    try {
      const result = fn();
      if (result instanceof Promise) {
        return result.then(
          (value) => {
            mutation.commit();
            return value;
          },
          (error) => {
            mutation.rollback();
            throw error;
          },
        ) as T;
      }
      mutation.commit();
      return result;
    } catch (error) {
      mutation.rollback();
      throw error;
    }
  });
}

/** The mutation active in the current async context, if any. */
export function getCurrentMutation(): Mutation | undefined {
  return MUTATION_CONTEXT.getStore();
}

export interface RecoveryReport {
  recovered: string[];
  cleaned: string[];
}

/**
 * Recover from crash-interrupted mutations: roll back every `active` journal
 * found on disk (the owning process is gone) and drop snapshots of `committed`
 * journals whose cleanup was interrupted.
 */
export function recoverPendingJournals(vaultRoot: string): RecoveryReport {
  const root = resolve(vaultRoot);
  const journalRoot = join(root, JOURNAL_ROOT);
  if (!existsSync(journalRoot)) {
    return { recovered: [], cleaned: [] };
  }

  const recovered: string[] = [];
  const cleaned: string[] = [];

  for (const entry of readdirSync(journalRoot)) {
    const journalDir = join(journalRoot, entry);
    const record = readJournalRecord(journalDir);
    if (!record) {
      rmSync(journalDir, { recursive: true, force: true });
      continue;
    }

    if (record.status === 'active') {
      for (const entryRecord of [...record.entries].reverse()) {
        const absolute = resolveContainedPath(root, entryRecord.relPath);
        if (entryRecord.snapshot) {
          const snapshotPath = join(journalDir, 'snapshots', entryRecord.snapshot);
          if (existsSync(snapshotPath)) {
            restoreFromSnapshot(snapshotPath, absolute);
          }
        } else {
          try {
            unlinkSync(absolute);
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
              throw error;
            }
          }
        }
      }
      rmSync(journalDir, { recursive: true, force: true });
      recovered.push(entry);
    } else if (record.status === 'committed') {
      rmSync(journalDir, { recursive: true, force: true });
      cleaned.push(entry);
    }
  }

  return { recovered, cleaned };
}
