import {
  Container,
  Editor,
  Loader,
  matchesKey,
  ProcessTerminal,
  ScrollView,
  SelectList,
  Text,
  TuiAltScreen,
  VStack,
  type EditorTheme,
  type SelectItem,
  type SelectListTheme,
  type Terminal,
} from '@earendil-works/pi-tui';
import {
  ShellSession,
  classifyIntentFastPath,
  executeShellTask,
  extractVaultLinks,
  getUserConfigDir,
  isWriteTask,
  loadShellSession,
  openObsidianPage,
  openVaultPage,
  runShellAgentTurn,
  runTuningPass,
  saveShellSession,
  type AgentEvent,
  type ShellTaskProposal,
  type ShellTaskType,
} from '@mossbase/core';
import { Header } from './components/header.js';
import { Transcript } from './components/transcript.js';
import { theme } from './components/theme.js';
import type { PendingRun, PromptMode, VaultHeader } from './types.js';
import { loadVaultHeader, resolveShellVault } from './vault.js';

const selectListTheme: SelectListTheme = {
  selectedPrefix: (text) => theme.yellow(text),
  selectedText: (text) => theme.yellow(text),
  description: (text) => theme.dim(text),
  scrollInfo: (text) => theme.dim(text),
  noMatch: (text) => theme.dim(text),
};

const editorTheme: EditorTheme = {
  borderColor: (text) => theme.gray(text),
  selectList: selectListTheme,
};

type SelectMode = 'confirm' | 'open_refs' | 'approve';

interface ActiveSelectList {
  mode: SelectMode;
  selectList: SelectList;
}

/**
 * pi-tui retain-mode shell (replaces the legacy `ShellApp` + `PromptArea`).
 * Owns the terminal exclusively: all output flows through the transcript,
 * and the TUI is stopped on SIGINT/SIGTERM/uncaughtException to restore
 * cooked mode and the cursor.
 */
export class ShellTui {
  private readonly ui: TuiAltScreen;
  private readonly headerContainer = new Container();
  private readonly transcript = new Transcript();
  private readonly statusContainer = new Container();
  private readonly editorContainer = new Container();
  private readonly editor: Editor;
  private readonly userConfigDir = getUserConfigDir();
  private readonly signalCleanup: Array<() => void> = [];

  private session = new ShellSession();
  private vaultRoot: string | null = null;
  private header: VaultHeader | null = null;
  private restoredTurns?: number;
  private bootError: string | null = null;
  private promptMode: PromptMode = { type: 'input' };
  private pendingRun: PendingRun | null = null;
  private busy = false;
  private busyLabel = '';
  private exitRequested = false;
  private loader: Loader | null = null;
  private promptList: ActiveSelectList | null = null;
  private hadStream = false;

  constructor(
    private readonly vaultArg?: string,
    terminal?: Terminal,
  ) {
    this.ui = new TuiAltScreen(
      terminal ?? new ProcessTerminal(),
      undefined,
      undefined,
      { mouse: true },
    );

    const documentContainer = new Container();
    documentContainer.addChild(this.headerContainer);
    documentContainer.addChild(this.transcript);
    const transcriptScroll = new ScrollView(documentContainer, {
      follow: 'end',
      primary: true,
    });

    this.editor = new Editor(this.ui, editorTheme, { paddingX: 1 });
    this.editor.onSubmit = (text) => void this.handleEditorSubmit(text);

    const dock = new VStack([
      { component: this.statusContainer, shrink: 1, minSize: 0 },
      { component: this.editorContainer, shrink: 1, minSize: 1 },
    ]);
    const layoutRoot = new VStack([
      { component: transcriptScroll, basis: 0, grow: 1, shrink: 1, minSize: 1 },
      { component: dock, basis: 'auto', grow: 0, shrink: 1, minSize: 1 },
    ]);
    this.ui.setLayoutRoot(layoutRoot);

    this.ui.addInputListener((data) => this.handleGlobalInput(data));
  }

  async run(): Promise<void> {
    this.registerSignalHandlers();
    this.ui.start();
    this.update();

    try {
      const vaultRoot = await resolveShellVault(this.vaultArg);
      this.vaultRoot = vaultRoot;
      const saved = loadShellSession(this.userConfigDir, vaultRoot);
      if (saved) {
        this.session = ShellSession.fromState(saved);
        if (saved.turns.length > 0) {
          this.restoredTurns = saved.turns.length;
        }
      }
      this.header = await loadVaultHeader(vaultRoot);
    } catch (error) {
      this.bootError = error instanceof Error ? error.message : String(error);
    }
    this.update();
  }

  private handleGlobalInput(data: string): { consume?: boolean } | undefined {
    if (matchesKey(data, 'ctrl+c')) {
      void this.exit();
      return { consume: true };
    }
    if (this.busy) {
      return undefined;
    }
    if (matchesKey(data, 'escape')) {
      if (this.promptMode.type !== 'input') {
        this.cancelPrompt();
      } else {
        void this.exit();
      }
      return { consume: true };
    }

    const mode = this.promptMode.type;
    if (mode === 'confirm') {
      if (data === 'y' || data === 'Y') {
        void this.handleConfirm(true);
        return { consume: true };
      }
      if (data === 'n' || data === 'N') {
        void this.handleConfirm(false);
        return { consume: true };
      }
    } else if (mode === 'open_refs') {
      if (data === 'o' || data === 'O') {
        void this.handleOpenRefs('default');
        return { consume: true };
      }
      if (data === 'b' || data === 'B') {
        void this.handleOpenRefs('obsidian');
        return { consume: true };
      }
      if (data === 'n' || data === 'N') {
        void this.handleOpenRefs('skip');
        return { consume: true };
      }
    } else if (mode === 'approve') {
      if (data === 'y' || data === 'Y') {
        void this.handleApprove(true);
        return { consume: true };
      }
      if (data === 'n' || data === 'N') {
        void this.handleApprove(false);
        return { consume: true };
      }
    }
    return undefined;
  }

  private handleEditorSubmit(text: string): void {
    if (this.promptMode.type === 'emphasis') {
      const pending = this.pendingRun;
      this.pendingRun = null;
      this.setPromptMode({ type: 'input' });
      if (pending) {
        void this.runTask(pending.proposal, text || undefined);
      }
      return;
    }

    if (this.promptMode.type !== 'input' || this.busy) {
      return;
    }

    const message = text.trim();
    if (!message) {
      return;
    }

    if (/^(exit|quit|q|退出)$/i.test(message)) {
      void this.exit();
      return;
    }

    this.session.addUserTurn(message);
    this.transcript.appendUser(message);
    this.setBusy(true, '识别任务…');

    void (async () => {
      try {
        const proposal = await this.resolveProposal(message);
        if (!proposal) {
          this.transcript.appendSystem('未能识别任务，请换种说法或给出 URL/问题。');
          this.persistSession();
          return;
        }
        await this.beginTaskFlow(proposal);
      } catch (error) {
        this.transcript.appendError(
          error instanceof Error ? error.message : String(error),
        );
        this.persistSession();
      } finally {
        if (this.promptMode.type === 'input') {
          this.setBusy(false, '');
        }
      }
    })();
  }

  private async resolveProposal(
    message: string,
  ): Promise<ShellTaskProposal | undefined> {
    const vaultRoot = this.vaultRoot;
    if (!vaultRoot) {
      return undefined;
    }
    const fast = classifyIntentFastPath(message);
    if (fast) {
      return fast.proposal;
    }
    this.setBusy(true, 'Shell agent 解析意图…');
    try {
      const turn = await runShellAgentTurn({
        vaultRoot,
        message,
        session: this.session,
      });
      if (turn.text) {
        this.transcript.appendAssistant(turn.text);
        this.session.addAssistantTurn(turn.text);
      }
      return turn.proposal;
    } finally {
      this.setBusy(false, '');
    }
  }

  private async beginTaskFlow(proposal: ShellTaskProposal): Promise<void> {
    const vaultRoot = this.vaultRoot;
    if (!vaultRoot) {
      return;
    }
    if (proposal.task === 'ingest') {
      const source = String(proposal.params.source ?? '');
      this.transcript.appendSystem(`计划 ingest: ${source}`, 'ingest');
      if (proposal.params.crawl) {
        this.transcript.appendSystem(
          `Crawl: ${JSON.stringify(proposal.params.crawl)}`,
          'ingest',
        );
      }
      this.setBusy(true, 'Tuning pass…');
      try {
        const tuning = await runTuningPass({ vaultRoot, source });
        this.transcript.appendAssistant(tuning.overlay, 'ingest');
        this.session.addAssistantTurn(tuning.report.summary, 'ingest');
      } catch (error) {
        this.transcript.appendSystem(
          `Tuning pass skipped: ${error instanceof Error ? error.message : String(error)}`,
          'ingest',
        );
      }
      this.setBusy(false, '');
    } else if (proposal.task === 'query') {
      this.transcript.appendSystem(
        `计划 query: ${String(proposal.params.question ?? '')}`,
        'query',
      );
    } else {
      this.transcript.appendSystem(
        `计划 ${proposal.task}: ${proposal.rationale ?? ''}`,
        proposal.task,
      );
    }

    if (isWriteTask(proposal.task)) {
      this.pendingRun = { proposal };
      this.setBusy(false, '');
      this.setPromptMode({ type: 'confirm', proposal });
      return;
    }

    await this.runTask(proposal);
  }

  private async runTask(
    proposal: ShellTaskProposal,
    emphasis?: string,
  ): Promise<void> {
    const vaultRoot = this.vaultRoot;
    if (!vaultRoot) {
      return;
    }
    this.setBusy(true, `执行 ${proposal.task}…`);
    this.hadStream = false;
    this.transcript.resetStream();

    try {
      const outcome = await executeShellTask({
        vaultRoot,
        proposal,
        emphasis,
        onEvent: (event) => this.onAgentEvent(proposal.task, event),
      });

      this.session.setLastTask(outcome.result);
      this.transcript.resetStream();

      if (outcome.result.detail && proposal.task !== 'query') {
        this.transcript.appendAssistant(outcome.result.detail, proposal.task);
      } else if (outcome.result.detail && proposal.task === 'query') {
        if (!this.hadStream) {
          this.transcript.appendAssistant(outcome.result.detail, 'query');
        }
      }

      this.transcript.appendSystem(outcome.result.summary, proposal.task);
      await this.refreshHeader();

      if (proposal.task === 'query' && outcome.result.detail) {
        const links = extractVaultLinks(outcome.result.detail).slice(0, 5);
        if (links.length > 0) {
          this.setPromptMode({
            type: 'open_refs',
            links,
            detail: outcome.result.detail,
          });
          this.setBusy(false, '');
          this.persistSession();
          return;
        }
      }

      if (proposal.task === 'ingest' && outcome.ingest?.draftBranch) {
        this.setPromptMode({
          type: 'approve',
          draftBranch: outcome.ingest.draftBranch,
        });
        this.setBusy(false, '');
        this.persistSession();
        return;
      }
    } catch (error) {
      this.transcript.appendError(
        error instanceof Error ? error.message : String(error),
      );
    }

    this.setBusy(false, '');
    this.setPromptMode({ type: 'input' });
    this.persistSession();
  }

  private onAgentEvent(task: ShellTaskType, event: AgentEvent): void {
    switch (event.type) {
      case 'tool_execution_start':
        this.transcript.toolStart(event.toolCallId, event.toolName, event.args);
        break;
      case 'tool_execution_end':
        this.transcript.toolEnd(
          event.toolCallId,
          event.result as unknown,
          event.isError,
        );
        break;
      case 'message_update':
        if (
          task === 'query' &&
          event.assistantMessageEvent.type === 'text_delta'
        ) {
          this.hadStream = true;
          this.transcript.appendStreamDelta(event.assistantMessageEvent.delta);
        }
        break;
      default:
        return;
    }
    this.ui.requestRender();
  }

  private handleConfirm(accepted: boolean): void {
    const pending = this.pendingRun;
    if (!pending) {
      this.setPromptMode({ type: 'input' });
      return;
    }
    if (!accepted) {
      this.transcript.appendSystem('已取消。');
      this.pendingRun = null;
      this.setPromptMode({ type: 'input' });
      this.persistSession();
      return;
    }
    if (pending.proposal.task === 'ingest') {
      this.pendingRun = pending;
      this.setPromptMode({ type: 'emphasis', proposal: pending.proposal });
      return;
    }
    this.pendingRun = null;
    this.setPromptMode({ type: 'input' });
    void this.runTask(pending.proposal, pending.emphasis);
  }

  private handleOpenRefs(choice: 'default' | 'obsidian' | 'skip'): void {
    const vaultRoot = this.vaultRoot;
    if (this.promptMode.type !== 'open_refs' || !vaultRoot) {
      this.setPromptMode({ type: 'input' });
      return;
    }
    const links = this.promptMode.links;
    void (async () => {
      if (choice !== 'skip') {
        for (const link of links) {
          const opened =
            choice === 'obsidian'
              ? await openObsidianPage(vaultRoot, link)
              : await openVaultPage(vaultRoot, link);
          if (!opened) {
            this.transcript.appendError(`无法打开: ${link}`);
          }
        }
      }
      this.setPromptMode({ type: 'input' });
      this.persistSession();
    })();
  }

  private handleApprove(accepted: boolean): void {
    const vaultRoot = this.vaultRoot;
    if (!accepted || !vaultRoot) {
      if (!accepted) {
        this.transcript.appendSystem('已跳过合并。');
        this.setPromptMode({ type: 'input' });
        this.persistSession();
      }
      return;
    }
    this.setBusy(true, '合并 draft…');
    void (async () => {
      try {
        const outcome = await executeShellTask({
          vaultRoot,
          proposal: { task: 'approve', params: {} },
        });
        this.session.setLastTask(outcome.result);
        this.transcript.appendSystem(outcome.result.summary, 'approve');
        await this.refreshHeader();
      } catch (error) {
        this.transcript.appendError(
          error instanceof Error ? error.message : String(error),
        );
      }
      this.setBusy(false, '');
      this.setPromptMode({ type: 'input' });
      this.persistSession();
    })();
  }

  private cancelPrompt(): void {
    switch (this.promptMode.type) {
      case 'confirm':
        this.handleConfirm(false);
        break;
      case 'approve':
        this.handleApprove(false);
        break;
      case 'open_refs':
        this.handleOpenRefs('skip');
        break;
      default:
        this.setPromptMode({ type: 'input' });
        break;
    }
  }

  private persistSession(): void {
    const vaultRoot = this.vaultRoot;
    if (!vaultRoot) {
      return;
    }
    saveShellSession(
      this.userConfigDir,
      vaultRoot,
      this.session.toJSON(),
    );
  }

  private async refreshHeader(): Promise<void> {
    if (!this.vaultRoot) {
      return;
    }
    this.header = await loadVaultHeader(this.vaultRoot);
    this.update();
  }

  private setPromptMode(mode: PromptMode): void {
    this.promptMode = mode;
    this.update();
  }

  private setBusy(busy: boolean, label: string): void {
    const changed = this.busy !== busy || (busy && this.busyLabel !== label);
    this.busy = busy;
    this.busyLabel = label;
    if (changed) {
      this.update();
    }
  }

  private update(): void {
    this.headerContainer.clear();
    if (this.bootError) {
      this.headerContainer.addChild(
        new Text(theme.red(this.bootError), 1, 0),
      );
      this.headerContainer.addChild(
        new Text(theme.dim('按 Ctrl+C 退出'), 1, 0),
      );
    } else if (this.header) {
      this.headerContainer.addChild(
        new Header(this.header, this.restoredTurns),
      );
    } else {
      this.headerContainer.addChild(
        new Text(theme.yellow('加载 vault…'), 1, 0),
      );
    }

    this.statusContainer.clear();
    this.stopLoader();
    if (this.busy) {
      this.loader = new Loader(this.ui, theme.yellow, theme.dim, this.busyLabel);
      this.loader.start();
      this.statusContainer.addChild(this.loader);
      this.promptList = null;
    } else if (this.promptMode.type === 'confirm') {
      this.ensureSelectPrompt(
        'confirm',
        [
          { value: 'yes', label: '确认执行' },
          { value: 'no', label: '取消' },
        ],
        [theme.yellow('确认执行？ [Y/n]')],
        (item) => this.handleConfirm(item.value === 'yes'),
      );
    } else if (this.promptMode.type === 'open_refs') {
      const links = this.promptMode.links.join(', ');
      this.ensureSelectPrompt(
        'open_refs',
        [
          { value: 'default', label: '系统默认打开' },
          { value: 'obsidian', label: 'Obsidian 打开' },
          { value: 'skip', label: '跳过' },
        ],
        [
          theme.dim(`引用页: ${links}`),
          theme.yellow('打开引用页？ [O=系统默认/B=Obsidian/N=跳过]'),
        ],
        (item) =>
          this.handleOpenRefs(item.value as 'default' | 'obsidian' | 'skip'),
      );
    } else if (this.promptMode.type === 'approve') {
      this.ensureSelectPrompt(
        'approve',
        [
          { value: 'approve', label: '批准合并到 main' },
          { value: 'skip', label: '跳过合并' },
        ],
        [
          theme.dim(`Draft branch: ${this.promptMode.draftBranch}`),
          theme.yellow('批准合并到 main？ [Y/n]'),
        ],
        (item) => this.handleApprove(item.value === 'approve'),
      );
    } else if (this.promptMode.type === 'emphasis') {
      this.promptList = null;
      this.statusContainer.addChild(
        new Text(theme.yellow('补充 emphasis（可留空）: '), 1, 0),
      );
    } else {
      this.promptList = null;
    }

    this.editorContainer.clear();
    const editorActive =
      !this.bootError &&
      !this.busy &&
      (this.promptMode.type === 'input' ||
        this.promptMode.type === 'emphasis');
    if (editorActive) {
      this.editorContainer.addChild(this.editor);
      this.ui.setFocus(this.editor);
    } else if (!this.busy && this.promptList) {
      this.ui.setFocus(this.promptList.selectList);
    } else {
      this.ui.setFocus(null);
    }
    this.ui.requestRender();
  }

  private ensureSelectPrompt(
    mode: SelectMode,
    items: SelectItem[],
    titleLines: string[],
    onSelect: (item: SelectItem) => void,
  ): void {
    if (this.promptList && this.promptList.mode === mode) {
      for (const line of titleLines) {
        this.statusContainer.addChild(new Text(line, 1, 0));
      }
      this.statusContainer.addChild(this.promptList.selectList);
      return;
    }
    const selectList = new SelectList(items, 5, selectListTheme, {
      minPrimaryColumnWidth: 8,
      maxPrimaryColumnWidth: 24,
    });
    selectList.onSelect = (item) => {
      this.promptList = null;
      onSelect(item);
    };
    selectList.onCancel = () => this.cancelPrompt();
    this.promptList = { mode, selectList };
    for (const line of titleLines) {
      this.statusContainer.addChild(new Text(line, 1, 0));
    }
    this.statusContainer.addChild(selectList);
  }

  private stopLoader(): void {
    if (this.loader) {
      this.loader.stop();
      this.loader = null;
    }
  }

  private async exit(): Promise<void> {
    if (this.exitRequested) {
      return;
    }
    this.exitRequested = true;
    try {
      this.persistSession();
    } catch {
      // Session persistence is best-effort.
    }
    this.unregisterSignalHandlers();
    this.stopLoader();
    try {
      await this.ui.terminal.drainInput(1000);
    } catch {
      // Best-effort input drain.
    }
    try {
      this.ui.stop();
    } catch {
      // Best-effort terminal restore.
    }
    // Force a clean exit on a real terminal only. Test harnesses inject a
    // fake terminal and must not be killed by the fallback timer.
    if (this.ui.terminal instanceof ProcessTerminal) {
      setTimeout(() => process.exit(0), 50).unref();
    }
  }

  private registerSignalHandlers(): void {
    const onSigterm = () => {
      void this.exit();
    };
    process.prependListener('SIGTERM', onSigterm);
    this.signalCleanup.push(() => process.off('SIGTERM', onSigterm));

    const onSigint = () => {
      void this.exit();
    };
    process.prependListener('SIGINT', onSigint);
    this.signalCleanup.push(() => process.off('SIGINT', onSigint));

    const onUncaughtException = (error: Error) => {
      if (this.exitRequested) {
        process.exit(1);
      }
      this.exitRequested = true;
      this.unregisterSignalHandlers();
      try {
        this.ui.stop();
      } catch {
        // Best-effort terminal restore.
      }
      console.error('mossbase exited due to uncaughtException:');
      console.error(error);
      process.exit(1);
    };
    process.prependListener('uncaughtException', onUncaughtException);
    this.signalCleanup.push(() =>
      process.off('uncaughtException', onUncaughtException),
    );
  }

  private unregisterSignalHandlers(): void {
    for (const cleanup of this.signalCleanup) {
      cleanup();
    }
    this.signalCleanup.length = 0;
  }
}

export async function runShellTui(vaultArg?: string): Promise<void> {
  const shell = new ShellTui(vaultArg);
  await shell.run();
}
