import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Terminal } from '@earendil-works/pi-tui';
import type { ShellTaskProposal } from '@mossbase/core';
import { ShellTui } from './shell-tui.js';
import type { PromptMode } from './types.js';

vi.mock('@mossbase/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@mossbase/core')>();
  return {
    ...actual,
    classifyIntentFastPath: vi.fn(),
    isWriteTask: vi.fn(),
    executeShellTask: vi.fn(),
    extractVaultLinks: vi.fn(),
    loadShellSession: vi.fn(),
    saveShellSession: vi.fn(),
    openObsidianPage: vi.fn(),
    openVaultPage: vi.fn(),
    runShellAgentTurn: vi.fn(),
    runTuningPass: vi.fn(),
  };
});

vi.mock('./vault.js', () => ({
  resolveShellVault: vi.fn().mockResolvedValue('C:/fake/vault'),
  loadVaultHeader: vi.fn().mockResolvedValue({
    name: 'Fake Vault',
    pageCount: 10,
    healthScore: 85,
  }),
}));

import {
  classifyIntentFastPath,
  executeShellTask,
  extractVaultLinks,
  isWriteTask,
  loadShellSession,
  openObsidianPage,
  openVaultPage,
  runShellAgentTurn,
  runTuningPass,
  saveShellSession,
} from '@mossbase/core';

class FakeTerminal implements Terminal {
  writes: string[] = [];
  private inputHandler?: (data: string) => void;
  constructor(
    public columns = 80,
    public rows = 24,
  ) {}

  start(onInput: (data: string) => void): void {
    this.inputHandler = onInput;
  }
  async drainInput(): Promise<void> {
    void 0;
  }
  stop(): void {
    this.inputHandler = undefined;
  }
  write(data: string): void {
    this.writes.push(data);
  }
  get kittyProtocolActive(): boolean {
    return true;
  }
  moveBy(): void {
    void 0;
  }
  hideCursor(): void {
    void 0;
  }
  showCursor(): void {
    void 0;
  }
  clearLine(): void {
    void 0;
  }
  clearFromCursor(): void {
    void 0;
  }
  clearScreen(): void {
    void 0;
  }
  setTitle(): void {
    void 0;
  }
  setProgress(): void {
    void 0;
  }
  sendInput(data: string): void {
    this.inputHandler?.(data);
  }
  get buffer(): string {
    return this.writes.join('');
  }
}

interface ShellHandle {
  handleEditorSubmit(text: string): void;
  handleConfirm(accepted: boolean): void;
  handleApprove(accepted: boolean): void;
  handleOpenRefs(choice: 'default' | 'obsidian' | 'skip'): void;
  exit(): Promise<void>;
  run(): Promise<void>;
  promptMode: PromptMode;
  busy: boolean;
  vaultRoot: string | null;
}

function asHandle(shell: unknown): ShellHandle {
  return shell as unknown as ShellHandle;
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const WRITE_TASKS = ['ingest', 'lint', 'approve', 'reject'];

function queryProposal(
  question: string,
): ShellTaskProposal {
  return { task: 'query', params: { question } };
}

describe('ShellTui prompt-mode state machine', () => {
  let terminal: FakeTerminal;
  let shell: ShellTui;

  beforeEach(() => {
    vi.clearAllMocks();
    terminal = new FakeTerminal();
    shell = new ShellTui(undefined, terminal);

    vi.mocked(classifyIntentFastPath).mockReturnValue(undefined);
    vi.mocked(isWriteTask).mockImplementation((task) =>
      WRITE_TASKS.includes(task),
    );
    vi.mocked(runTuningPass).mockResolvedValue({
      overlay: 'tuning overlay',
      report: { summary: 'tuning summary' },
    } as never);
    vi.mocked(extractVaultLinks).mockReturnValue([]);
    vi.mocked(loadShellSession).mockReturnValue(undefined);
    vi.mocked(saveShellSession).mockReturnValue(undefined as never);
    vi.mocked(runShellAgentTurn).mockResolvedValue({
      text: '',
      status: 'complete',
    } as never);
    vi.mocked(openVaultPage).mockResolvedValue(true);
    vi.mocked(openObsidianPage).mockResolvedValue(true);
    asHandle(shell).vaultRoot = 'C:/fake/vault';
  });

  afterEach(async () => {
    await asHandle(shell).exit();
  });

  it('transitions query → open_refs → input on skip', async () => {
    vi.mocked(classifyIntentFastPath).mockImplementation((message) => ({
      proposal: queryProposal(message),
      confidence: 'high',
    }));
    vi.mocked(executeShellTask).mockImplementation(async (opts) => ({
      result: {
        task: opts.proposal.task,
        success: true,
        summary: 'Query answered.',
        detail: 'Answer with [[page.md]] link',
      },
    }));
    vi.mocked(extractVaultLinks).mockReturnValue(['page.md']);

    asHandle(shell).handleEditorSubmit('what is x?');
    await flush();
    await flush();

    expect(executeShellTask).toHaveBeenCalledWith(
      expect.objectContaining({
        proposal: expect.objectContaining({ task: 'query' }),
      }),
    );
    expect(asHandle(shell).promptMode.type).toBe('open_refs');

    asHandle(shell).handleOpenRefs('skip');
    expect(asHandle(shell).promptMode.type).toBe('input');
    expect(openVaultPage).not.toHaveBeenCalled();
  });

  it('opens vault pages when open_refs chooses default', async () => {
    vi.mocked(classifyIntentFastPath).mockImplementation((message) => ({
      proposal: queryProposal(message),
      confidence: 'high',
    }));
    vi.mocked(executeShellTask).mockImplementation(async (opts) => ({
      result: {
        task: opts.proposal.task,
        success: true,
        summary: 'Query answered.',
        detail: 'See [[other.md]]',
      },
    }));
    vi.mocked(extractVaultLinks).mockReturnValue(['other.md']);

    asHandle(shell).handleEditorSubmit('compare?');
    await flush();
    await flush();
    expect(asHandle(shell).promptMode.type).toBe('open_refs');

    asHandle(shell).handleOpenRefs('default');
    await flush();
    expect(openVaultPage).toHaveBeenCalledWith('C:/fake/vault', 'other.md');
    expect(asHandle(shell).promptMode.type).toBe('input');
  });

  it('rejects a write-task confirmation without running the task', async () => {
    vi.mocked(classifyIntentFastPath).mockReturnValue({
      proposal: { task: 'lint', params: {} },
      confidence: 'high',
    });

    asHandle(shell).handleEditorSubmit('lint my vault');
    await flush();
    await flush();

    expect(asHandle(shell).promptMode.type).toBe('confirm');

    asHandle(shell).handleConfirm(false);
    expect(asHandle(shell).promptMode.type).toBe('input');
    expect(executeShellTask).not.toHaveBeenCalled();
  });

  it('accepts a write-task confirmation and runs the task', async () => {
    vi.mocked(classifyIntentFastPath).mockReturnValue({
      proposal: { task: 'lint', params: {} },
      confidence: 'high',
    });
    vi.mocked(executeShellTask).mockImplementation(async (opts) => ({
      result: {
        task: opts.proposal.task,
        success: true,
        summary: 'Lint complete.',
        detail: 'clean',
      },
    }));

    asHandle(shell).handleEditorSubmit('lint');
    await flush();
    await flush();
    expect(asHandle(shell).promptMode.type).toBe('confirm');

    asHandle(shell).handleConfirm(true);
    await flush();
    await flush();

    expect(executeShellTask).toHaveBeenCalledWith(
      expect.objectContaining({
        proposal: expect.objectContaining({ task: 'lint' }),
      }),
    );
    expect(asHandle(shell).promptMode.type).toBe('input');
  });

  it('runs ingest → confirm → emphasis → approve draft', async () => {
    vi.mocked(classifyIntentFastPath).mockReturnValue({
      proposal: {
        task: 'ingest',
        params: { source: 'https://example.com' },
      },
      confidence: 'high',
    });
    vi.mocked(executeShellTask).mockImplementation(async (opts) => {
      if (opts.proposal.task === 'ingest') {
        return {
          result: {
            task: 'ingest',
            success: true,
            summary: 'Ingest complete.',
            detail: 'ingested',
          },
          ingest: { draftBranch: 'mossbase/draft/1' },
        } as never;
      }
      if (opts.proposal.task === 'approve') {
        return {
          result: {
            task: 'approve',
            success: true,
            summary: 'Merged mossbase/draft/1 into main.',
          },
        };
      }
      return {
        result: { task: opts.proposal.task, success: true, summary: 'ok' },
      };
    });

    asHandle(shell).handleEditorSubmit('ingest https://example.com');
    await flush();
    await flush();
    expect(asHandle(shell).promptMode.type).toBe('confirm');
    expect(runTuningPass).toHaveBeenCalled();

    asHandle(shell).handleConfirm(true);
    expect(asHandle(shell).promptMode.type).toBe('emphasis');

    asHandle(shell).handleEditorSubmit('');
    await flush();
    await flush();
    expect(asHandle(shell).promptMode.type).toBe('approve');

    asHandle(shell).handleApprove(true);
    await flush();
    await flush();

    expect(executeShellTask).toHaveBeenCalledWith(
      expect.objectContaining({
        proposal: expect.objectContaining({ task: 'approve' }),
      }),
    );
    expect(asHandle(shell).promptMode.type).toBe('input');
  });

  it('skips the draft merge when approve is declined', async () => {
    vi.mocked(classifyIntentFastPath).mockReturnValue({
      proposal: {
        task: 'ingest',
        params: { source: 'https://example.com' },
      },
      confidence: 'high',
    });
    vi.mocked(executeShellTask).mockImplementation(async (opts) => {
      if (opts.proposal.task === 'ingest') {
        return {
          result: {
            task: 'ingest',
            success: true,
            summary: 'Ingest complete.',
            detail: 'ingested',
          },
          ingest: { draftBranch: 'mossbase/draft/1' },
        } as never;
      }
      return {
        result: { task: opts.proposal.task, success: true, summary: 'ok' },
      };
    });

    asHandle(shell).handleEditorSubmit('ingest https://example.com');
    await flush();
    await flush();
    asHandle(shell).handleConfirm(true);
    asHandle(shell).handleEditorSubmit('');
    await flush();
    await flush();
    expect(asHandle(shell).promptMode.type).toBe('approve');

    asHandle(shell).handleApprove(false);
    expect(asHandle(shell).promptMode.type).toBe('input');
    const approveCall = vi.mocked(executeShellTask).mock.calls.filter(
      ([opts]) => opts.proposal.task === 'approve',
    );
    expect(approveCall).toHaveLength(0);
  });
});

describe('ShellTui keyboard wiring', () => {
  let terminal: FakeTerminal;

  beforeEach(() => {
    vi.clearAllMocks();
    terminal = new FakeTerminal();

    vi.mocked(classifyIntentFastPath).mockImplementation((message) => ({
      proposal: queryProposal(message),
      confidence: 'high',
    }));
    vi.mocked(isWriteTask).mockImplementation((task) =>
      WRITE_TASKS.includes(task),
    );
    vi.mocked(executeShellTask).mockImplementation(async (opts) => {
      if (opts.proposal.task === 'lint') {
        return {
          result: {
            task: 'lint',
            success: true,
            summary: 'Lint complete.',
            detail: 'clean',
          },
        };
      }
      return {
        result: { task: opts.proposal.task, success: true, summary: 'ok' },
      };
    });
    vi.mocked(extractVaultLinks).mockReturnValue([]);
    vi.mocked(loadShellSession).mockReturnValue(undefined);
    vi.mocked(saveShellSession).mockReturnValue(undefined as never);
    vi.mocked(runShellAgentTurn).mockResolvedValue({
      text: '',
      status: 'complete',
    } as never);
    vi.mocked(runTuningPass).mockResolvedValue({
      overlay: 'o',
      report: { summary: 's' },
    } as never);
  });

  it('submits typed input and answers the confirm prompt with Y', async () => {
    vi.mocked(classifyIntentFastPath).mockImplementation(() => ({
      proposal: { task: 'lint', params: {} },
      confidence: 'high',
    }));
    const shell = new ShellTui(undefined, terminal);
    try {
      await asHandle(shell).run();
      expect(asHandle(shell).promptMode.type).toBe('input');

      for (const char of 'lint') {
        terminal.sendInput(char);
      }
      terminal.sendInput('\r');
      await wait(80);
      expect(asHandle(shell).promptMode.type).toBe('confirm');
      expect(terminal.buffer).toContain('确认执行');

      terminal.sendInput('y');
      await wait(80);

      expect(executeShellTask).toHaveBeenCalledWith(
        expect.objectContaining({
          proposal: expect.objectContaining({ task: 'lint' }),
        }),
      );
      expect(asHandle(shell).promptMode.type).toBe('input');
    } finally {
      await asHandle(shell).exit();
    }
  });

  it('answers the open_refs prompt with N to skip', async () => {
    const shell = new ShellTui(undefined, terminal);
    try {
      await asHandle(shell).run();

      vi.mocked(extractVaultLinks).mockReturnValue(['page.md']);
      vi.mocked(executeShellTask).mockImplementation(async (opts) => ({
        result: {
          task: opts.proposal.task,
          success: true,
          summary: 'Query answered.',
          detail: 'See [[page.md]]',
        },
      }));

      for (const char of 'hi') {
        terminal.sendInput(char);
      }
      terminal.sendInput('\r');
      await wait(80);

      expect(terminal.buffer).toContain('打开引用页');
      terminal.sendInput('n');
      await wait(40);

      expect(asHandle(shell).promptMode.type).toBe('input');
      expect(openVaultPage).not.toHaveBeenCalled();
    } finally {
      await asHandle(shell).exit();
    }
  });
});
