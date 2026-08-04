import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { FsKnowledgeStore } from '../adapters/fs-store.js';
import { getCurrentMutation, recoverPendingJournals, runInMutation } from './mutation.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeVault(): FsKnowledgeStore {
  const root = mkdtempSync(join(tmpdir(), 'mossbase-mutation-'));
  tempDirs.push(root);
  return new FsKnowledgeStore(root);
}

function simplePage(title: string): { frontmatter: Record<string, unknown>; body: string } {
  return {
    frontmatter: {
      type: 'Concept',
      title,
      description: `${title} description.`,
      sources: [{ source_id: 'seed' }],
      verified_at: '2026-06-28T00:00:00.000Z',
    },
    body: `# ${title}\n\nBody of ${title}.\n`,
  };
}

function journalDirs(vaultRoot: string): string[] {
  const root = join(vaultRoot, '.mossbase', 'journal');
  if (!existsSync(root)) {
    return [];
  }
  return readdirSync(root).filter((name) => name !== '.gitkeep');
}

describe('runInMutation', () => {
  it('rolls back writes when the callback throws', async () => {
    const store = makeVault();
    await store.writePage('topics/existing.md', simplePage('Existing'));
    const original = await store.readPage('topics/existing.md');

    await runInMutation(store.vaultRoot, 'test', async () => {
      await store.writePage('topics/existing.md', simplePage('Modified'));
      await store.writePage('topics/new.md', simplePage('New'));
      await store.deletePage('topics/new.md');
      await store.writePage('topics/another.md', simplePage('Another'));
      throw new Error('boom');
    }).catch(() => undefined);

    const after = await store.readPage('topics/existing.md');
    expect(after.body).toBe(original.body);
    expect(await store.exists('topics/another.md')).toBe(false);
    expect(journalDirs(store.vaultRoot)).toHaveLength(0);
  });

  it('restores deleted files on rollback', async () => {
    const store = makeVault();
    await store.writePage('topics/keep.md', simplePage('Keep'));

    await runInMutation(store.vaultRoot, 'test', async () => {
      await store.deletePage('topics/keep.md');
      throw new Error('boom');
    }).catch(() => undefined);

    expect(await store.exists('topics/keep.md')).toBe(true);
  });

  it('commits successfully and removes the journal', async () => {
    const store = makeVault();
    await runInMutation(store.vaultRoot, 'test', async () => {
      await store.writePage('topics/ok.md', simplePage('Ok'));
    });

    expect(await store.exists('topics/ok.md')).toBe(true);
    expect(journalDirs(store.vaultRoot)).toHaveLength(0);
  });

  it('exposes the current mutation to the store via async context', async () => {
    const store = makeVault();
    let seen: string | undefined;
    await runInMutation(store.vaultRoot, 'test', async () => {
      seen = getCurrentMutation()?.op;
      await store.writePage('topics/ctx.md', simplePage('Ctx'));
    });
    expect(seen).toBe('test');
  });

  it('nested mutations merge into the outer one', async () => {
    const store = makeVault();
    await runInMutation(store.vaultRoot, 'outer', async () => {
      await store.writePage('topics/outer.md', simplePage('Outer'));
      await runInMutation(store.vaultRoot, 'inner', async () => {
        await store.writePage('topics/inner.md', simplePage('Inner'));
        throw new Error('inner boom');
      }).catch(() => undefined);
      throw new Error('outer boom');
    }).catch(() => undefined);

    expect(await store.exists('topics/outer.md')).toBe(false);
    expect(await store.exists('topics/inner.md')).toBe(false);
  });
});

describe('recoverPendingJournals', () => {
  it('rolls back an orphaned active journal from disk', async () => {
    const store = makeVault();
    await store.writePage('topics/base.md', simplePage('Base'));
    const original = await store.readPage('topics/base.md');

    const journalRoot = join(store.vaultRoot, '.mossbase', 'journal');
    const id = 'crash-sim';
    const journalDir = join(journalRoot, id);
    mkdirSync(join(journalDir, 'snapshots'), { recursive: true });

    const snapshotName = createHash('sha1').update('topics/base.md').digest('hex');
    writeFileSync(
      join(journalDir, 'snapshots', snapshotName),
      readFileSync(join(store.vaultRoot, 'topics', 'base.md')),
    );

    await store.writePage('topics/base.md', simplePage('Corrupted'));
    await store.writePage('topics/extra.md', simplePage('Extra'));

    writeFileSync(
      join(journalDir, 'journal.json'),
      JSON.stringify({
        id,
        op: 'crashed',
        status: 'active',
        startedAt: new Date().toISOString(),
        entries: [
          { relPath: 'topics/base.md', snapshot: snapshotName },
          { relPath: 'topics/extra.md' },
        ],
      }),
    );

    const report = recoverPendingJournals(store.vaultRoot);
    expect(report.recovered).toEqual(['crash-sim']);

    expect((await store.readPage('topics/base.md')).body).toBe(original.body);
    expect(await store.exists('topics/extra.md')).toBe(false);
    expect(journalDirs(store.vaultRoot)).toHaveLength(0);
  });

  it('cleans up committed journals left behind', async () => {
    const store = makeVault();
    const journalRoot = join(store.vaultRoot, '.mossbase', 'journal');
    const fakeDir = join(journalRoot, 'leftover');
    mkdirSync(fakeDir, { recursive: true });
    writeFileSync(
      join(fakeDir, 'journal.json'),
      JSON.stringify({
        id: 'leftover',
        op: 'test',
        status: 'committed',
        startedAt: new Date().toISOString(),
        entries: [],
      }),
    );

    const report = recoverPendingJournals(store.vaultRoot);
    expect(report.cleaned).toEqual(['leftover']);
    expect(existsSync(fakeDir)).toBe(false);
  });
});
