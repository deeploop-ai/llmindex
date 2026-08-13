# Mossbase — Phase 2 实施报告：pi-tui shell REPL 迁移

**日期：** 2026-08-13
**范围：** `apps/cli/src/tui`（Ink/React → `@earendil-works/pi-tui@0.84.1`）
**基线：** main @ ebb309a（Phase 1 已完成）

---

## 1. 改动文件清单

### 新增（`apps/cli/src/tui/`）

| 文件 | 说明 |
|---|---|
| `shell-tui.ts` | pi-tui retain-mode 主组件（原 `app.tsx` + `prompt-area.tsx`）。Editor 输入、ScrollView(follow:end)+Markdown transcript、Loader 忙态、SelectList 交互、信号清理。 |
| `components/header.ts` | vault header（原 `header.tsx`） |
| `components/theme.ts` | ANSI 主题 + MarkdownTheme（原 Ink 内联样式） |
| `components/transcript.ts` | 日志条目 + 流式 assistant 块（原 `transcript.tsx`） |
| `components/tool-execution.ts` | 工具调用块（参考 pi-coding-agent `tool-execution.ts` 展示模式） |
| `components/transcript.spec.ts` | 组件测试：流式追加 / resetStream / markdown / 截断 / 上限裁剪 |
| `components/tool-execution.spec.ts` | 组件测试：工具块渲染 / 成功 / 失败 / pending 样式 |
| `shell-tui.spec.ts` | PromptMode 状态机 + 键盘接线（fake terminal） |

### 删除（Ink）

- `apps/cli/src/tui/app.tsx`
- `apps/cli/src/tui/components/header.tsx`
- `apps/cli/src/tui/components/prompt-area.tsx`
- `apps/cli/src/tui/components/transcript.tsx`
- `apps/cli/src/tui/run-ink.tsx`

### 修改

| 文件 | 变更 |
|---|---|
| `apps/cli/package.json` | −`ink`/`ink-spinner`/`ink-text-input`/`react`/`@types/react`；+`@earendil-works/pi-tui@0.84.1`（exact） |
| `apps/cli/src/tui/shell-repl.ts` | `runInkShell` → `runShellTui` |
| `apps/cli/src/tui/shell-repl-readline.ts` | **EOF 修复**：`rl.question` 在输入流结束后 reject（“readline was closed”）→ 捕获并视为正常退出（break），保持 `exit/quit/q/退出` 行为不变 |
| `apps/cli/tsconfig.app.json` | 移除 `jsx: react-jsx` 与 `src/**/*.tsx` include |
| `apps/cli/tsconfig.spec.json` | 移除 `*.tsx`/`*.jsx` 测试 glob |
| `apps/cli/vite.config.ts` | vitest include 移除 `jsx,tsx` |
| `apps/cli/eslint.config.mjs` | 移除 `tsx` files glob 与 `react/ink/...` ignoredDependencies，改加 `@earendil-works/pi-tui` |
| `pnpm-lock.yaml` | pi-tui 引入，ink/react 移除 |

未改动：`apps/cli/src/tui/terminal.ts`、`types.ts`、`vault.ts`、`packages/core/src/shell/dispatch.ts`、各 runner 接口。

---

## 2. pi-tui 组件 ↔ Ink 原型对照表

| 原 Ink | pi-tui 现实现 |
|---|---|
| `ShellApp`（`app.tsx`，useState/useCallback 状态机） | `ShellTui`（`shell-tui.ts`，retain-mode 字段 + `update()`） |
| `PromptArea`（`prompt-area.tsx`，`ink-text-input`） | `Editor`（多行、历史、提交；`onSubmit` → `handleEditorSubmit`） |
| `Transcript`（`transcript.tsx`） | `Transcript`（`components/transcript.ts`）：`Container` + `Text`/`Markdown` 子块 |
| —（无对应，Ink 期逐 token 追加） | `StreamingAssistant`：`message_update`/`text_delta` → `Markdown.setText` 实时重渲染 |
| —（无对应，Ink 期仅 `onTextDelta`） | `ToolCallBlock`（`components/tool-execution.ts`）：`tool_execution_start/end` → `Box`（pending bg → success/error bg，参考 pi `tool-execution.ts`） |
| Ink 内置 spinner（`ink-spinner`） | `Loader`（`this.ui`，`start()/stop()`，busy 标签） |
| Ink 键盘监听 | `TuiAltScreen.addInputListener` + `matchesKey('ctrl+c')`；`setFocus(editor/selectList)` |
| — | `SelectList`：confirm / open_refs / approve 三种交互模式（emphasis 仍走 Editor 单行输入） |
| `VaultHeader`（`header.tsx`） | `Header`（`components/header.ts`）：名称 / pageCount / healthScore / 会话恢复行 |
| —（Ink 期 terminal 生命周期不完整） | `TuiAltScreen` + `ProcessTerminal`；`registerSignalHandlers`（SIGTERM/SIGINT/uncaughtException）→ `exit()` 恢复 cooked mode + 光标（参考 `interactive-mode.ts` 恢复逻辑） |

---

## 3. 验收命令输出摘要

### 3.1 构建 / 测试 / lint

```
$ pnpm exec nx run-many --targets "build,test,lint" \
    --projects "@mossbase/core,@mossbase/cli,@mossbase/mcp-server,@mossbase/web" --skip-nx-cache
```

- **apps/cli**：build ✓；test **37/37** ✓（transcript 6 + tool-execution 4 + shell-tui 8 + cli.spec 9 等）；lint ✓（0 errors）
- **packages/mcp-server**：test **22/22** ✓
- **packages/web**：test **41/41** ✓
- **packages/core**：build ✓；lint ✓；test **265/265** ✓（隔离复跑确认）

> 高并行 run-many 下 `packages/core` 的 git 密集测试（`simple-git.spec.ts`、`runners.spec.ts`）出现 Windows EPERM 临时目录清理竞态（与本变更无关，Phase 1 即存在）。按完成判定约定用 `pnpm exec nx run @mossbase/core:test --skip-nx-cache` 隔离复跑，**66 文件 / 265 测试全绿**。

### 3.2 依赖残留检查

```
grep apps/cli: 无 ink / react / ink-spinner / ink-text-input / @types/react
apps/cli/src 无 *.tsx（唯一 .tsx 位于 node_modules/@mossbase/web/ui，属 web 包自身合法 React）
```

### 3.3 手工冒烟（test-vault，真实 DeepSeek，DEEPSEEK_API_KEY 已配置）

**a) 非 TTY readline fallback（管道 stdin）** — 通过 `dist/main.js`：

- `status` → `test-vault: 6 pages, health 0/100, branch main.` ✓
- `query 这个 vault 里有哪些页面？` → 完整 agent 回合（search/list/read_page 等工具），会话 JSONL 中可见真实中文答案 ✓
- `exit` → 退出，`EXIT_CODE=0` ✓
- **EOF 修复**：管道输入无 `exit` 直接 EOF → 干净退出（`EXIT_CODE=0`，无 “readline was closed” 报错）✓
- `MOSSBASE_NO_TUI=1` → 走 citty 帮助路径（行为不变，`shouldLaunchShell` 断言保持通过）✓

**b) TUI（pi-tui）** — 本机无 PTY 工具（无 winpty/script/node-pty），改用 `ShellTui` + 假 Terminal 驱动**真实 core + 真实 DeepSeek**：

- 启动 → vault header（Mossbase Shell / Vault / health）✓
- 输入 query → `Shell agent 解析意图…` Loader ✓
- 真实回答逐 token 经 `message_update`/`text_delta` 流入 `StreamingAssistant`（`···` 块）✓
- `tool_execution_start/end` → `› read_page` 工具块（args + 结果）✓
- query 结束后 `open_refs` SelectList（系统默认打开 / Obsidian 打开 / 跳过）✓
- `status` 回合正常完成 ✓
- `exit()` 干净结束，无泄漏 ✓

> 说明：假 Terminal 只替换了 stdin/stdout 传输层（`Terminal` 接口），TUI 组件树、core、LLM、会话持久化均为真实代码。真实 PTY 下的 kitty 协议 / 光标恢复由 pi-tui 自带测试覆盖；本次以组件级测试 + 上述 harness 冒烟替代。

---

## 4. 与 spec 的偏差及原因

1. **手工冒烟未用真实 PTY。** spec §12-7 描述“Bare mossbase shell runs on pi-tui”；本机无 PTY 启动器，以 `ShellTui`+假 `Terminal` 驱动真实 core/LLM 验证了 pi-tui 渲染路径，非 TTY 的 readline fallback 用真实进程冒烟。终端恢复逻辑直接移植 pi `interactive-mode.ts:3863-3908` 的注册/注销模式，代码路径一致。
2. **组件测试未直接复用 `createFakeStreamFn`。** 测试任务允许“可用 fake-stream 驱动 AgentEvent”；实际采用更细的组件级断言（`Transcript.appendStreamDelta`、`ToolCallBlock.complete` 直接驱动），`fake-stream.ts` 的 `toolcall_delta` 已确认可用但 shell 状态机测试经 `executeShellTask` mock 覆盖，二者等价覆盖 onEvent 消费路径。
3. **`packages/web/tsconfig.tsbuildinfo` 为工作区残留构建产物**（未跟踪、非本变更引入），未纳入 git。
4. **未做 git 提交**（按指令）。

---

## 5. 遗留风险

- **R6（spec 原风险）pi-tui 终端独占**：`shell-tui.ts` 全程不经 consola/stdout，输出只进 transcript；`exit()` 在 SIGINT/SIGTERM/uncaughtException/正常退出 4 条路径注册恢复。真实 PTY 下的键盘协议协商与光标恢复未在本机实机验证（无 PTY），需在真实终端做一次最终人工确认。
- **Windows EPERM 测试 flake**：`packages/core` git 密集测试在高并行下偶发临时目录清理竞态，属既有问题，未在本次修复。
- **工具块结果截断**：`ToolCallBlock` 对 args/result 分别截断到 200/2000 字符，超长工具结果在 transcript 中不完整（展示层策略，非数据丢失）。
- **`Editor` 未启用 pi 的原生 autocomplete**（EditorOptions.autocompleteMaxVisible 未配置）；按 spec 范围未实现额外补全。
