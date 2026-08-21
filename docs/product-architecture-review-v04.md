# Design Document Review: Mossbase 产品与架构：Resource → View → Page（v0.4）

> **后续：** 规格已升为 [product-architecture.md](product-architecture.md) **v0.5**，针对下列 4 major + 2 minor。本文保留为 v0.4 评审原文。

**文档：** [`docs/product-architecture.md`](product-architecture.md) v0.4（2026-08-13，待复审）  
**上一轮：** [`docs/product-architecture-review.md`](product-architecture-review.md)（v0.3，14 条）  
**评审日期：** 2026-08-14  
**对照代码基准：** `packages/core` / `packages/mcp` / `apps/cli` / `packages/web` 当前主线（Extract skills、OPT-14 已落地；`packages/core/src/works/` 仍不存在）

### Summary

**需要修订，PR 7 之前不能按本文开工。** v0.4 把 v0.3 的 14 条大多真正写进了规格（不再只是声称）：Extract 整条写链路、可证伪的 1 Span 清单、类型 / `resolveSpan` / `runIngest` 实参、锁模型一条、CAS 双读、wiki glob 文件清单、教材分档、风险回滚表都在。作为 SSOT 已经从「干净叙事」变成「大半能写 PR」。但仍有 4 个 major：§2.1 兼容清单与 §5 / §12.2 时间线互相打架；`rebuild` 的 draft 与「已有 `ingest-*` 则拒绝」互斥；P0-core 页窗没有投影文件，`source: span.path` 落空；Web 写路径仍旁路 `runIngest`。这四处按字面实现会改掉今日短文 ingest，或让 `mossbase rebuild` / 无 skill PDF 编不下去。

---

### v0.3 闭合核对

| # | v0.3 议题 | v0.4 结论 | 证据 |
|---|-----------|-----------|------|
| 1 | Extract 只改 allow-list | **闭合** | §8 表覆盖 `extract-tools` / `resolve-output` / `extract-runner` / cache / fallback / `ExtractMeta`；目录判定与 hash 已写 |
| 2 | 「1 Span 精确特例」vs 锁/mutation/draft | **仍开放** | 清单 a–f 与选边 (e) 是对的，但 §5 把 draft 提前到 validate 之前，且分支名 / finalize 与今日不一致（见 Issue 1） |
| 3 | 类型 / `resolveSpan` / 调用契约 / MCP job | **闭合** | §11 类型 + `resolveSpan`；§12.2 实参；§4 job = `CompileReport`。剩余缺口降为本次新问题，不再阻塞 PR 1 |
| 4 | 教材英雄路径 vs pdf-parse 页窗 | **闭合** | §3.1 / §3.2 分档；大 PDF 默认停 structure；无 skill 不承诺章/图 |
| 5 | 去掉 Work/Chapter 后无书对象 | **闭合** | 决策 8：`status` / `get_structure` 当 2a 书对象；pack 只建议写 Topic 入口；`SourceRef` 补 `resource` |
| 6 | 全书锁 vs MCP 按 Span 锁 | **闭合** | 决策 12 + §4：CLI=MCP 一把 write lock；Query 无锁；lint --fix 互斥 |
| 7 | `read_source` 灌全书；query 工具未接线 | **部分闭合** | 禁 View 根 + 拿掉无界 `read_source` 已写；页窗无 `span.path` 时仍会灌全书（见 Issue 3） |
| 8 | CAS 冒充 archive-original | **闭合** | §7.1 承认新布局 + 双读旧 `raw/<slug>.ext` |
| 9 | `write_page` deny `sources/**` | **闭合** | §7.3 + PR 4 含 `page-tools.ts` |
| 10 | rebuild 并发 / resume / reset | **部分闭合** | 串行、清 `*.state.json`、`reset+resume` 非法、保留 `from`/`dryRun` 已写；draft 组合未写（见 Issue 2） |
| 11 | draft / resume / status / 成本 UX | **闭合** | §5 时间线 + PR 11 `status.ts`；大 PDF 默认 structure |
| 12 | 蒸馏掉否决 / 风险 / 回滚 | **闭合** | §13–§14 + §17 关掉三个已拍板项 |
| 13 | wiki glob 文件清单 + `sources/` 下 `index.md` | **闭合** | §7.3 + PR 4 点名五处 + 「`sources/` 下不生成 index.md」 |
| 14 | png/mp3 出现在 §3 vs P0-core | **闭合** | §3.3 标明 PR 14 / P1；今日 `SOURCE_ERROR` / `EXTRACT_ERROR` |

额外清单（评审后补查）：Resource = `sourceManifestId`、raw gitignore 不重算 hash、跨书 slug、data-catalog 同管线、手改 `tree.json`、N Span validate、CAS 双读、crawl breaking —— **已写入**。仍缺：Web 入口、`extract` vs `--phase acquire`、页窗投影文件、rebuild draft。

---

### Issue 1: §2.1「必须与今日一致」仍被 §5 / §12.2 自己推翻
- **Severity**: major
- **Section**: §2.1、§5 步骤 4–8、§12.2
- **Description**: v0.3 Issue 2 的「精确特例」已改成可证伪清单，选边 (e)（compile 失败保留 View）也清楚。但清单标题仍写「必须与今日 `mossbase ingest ./article.md` 一致」，下面四条做不到：

  1. **Draft 创建时机。** 今日 `runIngestUnlocked`（`ingest-runner.ts` 115–184 行）是 extract → **validate** → tuning → **`ensureDraftBranch(..., 'ingest')`**。validate 拒绝则无 draft。§5 步骤 3–6 却是 acquire → structure → **先建 draft** → plan/tuning → 再 `runIngest`（1 Span 时 `skipValidate: spansTotal > 1` 为 false，validate 在 draft **之后**）。§2.1 d 只保证 acquire 失败无 draft，validate 拒绝会留下空的 `ingest-*` 分支。
  2. **Draft 名字被写进兼容清单，却不是今日格式。** 今日 `createDraftBranchName('ingest')` → `mossbase/draft/ingest-YYYYMMDD-HHMMSS`（`simple-git.ts` 5–12 行）。§2.1 b / §5.4 写成 `ingest-${resourceId}-…`。黄金测试若断言分支名会红。
  3. **新拒绝条件不在清单里。** §5.4「vault 已有其它未合并的 `ingest-*` 且非 `--resume`：拒绝」今日不存在——未合并 draft 停在别的分支时，再 ingest 一篇短 md 仍会新开分支。
  4. **Finalize 对 1 Span 会双写。** 入口一律 `runCompile`，mermaid / §5.8 总是 `regenerateIndexes` + `append_log` + 编排层 `git_commit`。1 节点且无 `--spans` 时不传 `compileContext`（§2.1 f），`ingest.md` 仍命令 agent 自己 `write_index` / `git_commit`（活文件 23–28、63 行）。结果是短文多一次 commit、可能多一条 log，违反「行为与今日一致」。

  §2.1 c「validate、tuning 各一次（在第一个 Span 之前）」也和 §12.2 矛盾：1 Span 的 validate 在 `runIngest` **内部**，不在 Span 之前。
- **Suggestion**: 把 §2.1 改成「允许变 / 不许变」两列。建议 1 Span 且无 `--spans`：**不走** §5 步骤 3–4–8 的多 Span 外壳——validate/tune/draft 仍在 `runIngest` 内按今日顺序；`runCompile` 只包 lock + acquire(cache) + 可选 sidecar。N Span 才编排层一条 draft、finalize 才 `git_commit`。分支名要么继续 `ingest-YYYYMMDD-HHMMSS`，要么把改名标成 breaking，不要放进「必须一致」。已有 `ingest-*` 的拒绝范围限定为 **同一 `resourceId`**（读 `CompileState.draft_branch`），不要误伤 vault 里别的书。
- **Status**: open

### Issue 2: `runCompile({ source: 'all' })` 的 draft 与 §5「已有 ingest-* 则拒绝」互斥
- **Severity**: major
- **Section**: §4、§5 步骤 4、§11 rebuild、§16 PR 7
- **Description**: v0.3 Issue 10 的并发 / resume / reset 已补。没补的是 **draft 组合**，而 §5.4 的新规则会把 rebuild 打死。

  今日 `runRebuild`（`rebuild/runner.ts` 155–188 行）：外层 **一条** `createDraftBranchName('rebuild')`，每个源 `runIngest({ noDraft: true })`。CLI 默认 `reset: true`。

  v0.4：§4 写 `runCompile({ source: 'all' })`（**没传 `reset`**，今日默认清 wiki 的语义未钉死）；§5 每个 Resource 建 `ingest-${resourceId}`，且「已有未合并 `ingest-*` 则拒绝」。串行第二本书时第一条 draft 尚未 approve，必拒绝。一把 write lock 上也无法切到第二条 `ingest-*` 分支。

  `CompileOptions.noDraft` 有字段，但 `source==='all'` 是沿用一条 `rebuild-*`、还是 N 条 `ingest-*`、还是禁止 draft，正文没选。
- **Suggestion**: 拍板：`source==='all'` 外层一条 `mossbase/draft/rebuild-…`（或用户已在 draft 上则复用），每源 `noDraft: true` + 独立 `CompileState`；§5.4 的「已有 ingest-* 拒绝」**不**适用于这层循环。CLI `rebuild` 继续默认 `reset: true`，显式写成 `runCompile({ source: 'all', reset: true })`。
- **Status**: open

### Issue 3: P0-core 页窗 Span 没有投影文件，`source: span.path` 落空
- **Severity**: major
- **Section**: §8 fallback、§9、§11 `ViewSpan` / `resolveSpan`、§12.2
- **Description**: 这是 v0.3 Issue 7 在页窗路径上的残留，P0-core 英雄用例会踩中。

  §12.2：`source: span.path`，「禁止把 View 根交给 `FileSourceAdapter`」。`ViewSpan.path` 是必填。但：

  - 活 `fallback-extract.ts` 把 `pdf-parse` **整份纯文本写成一个 `.md`**，无页文件、无 `<!-- moss:anchor page=N -->`。
  - §8 只说「写目录 View + 每页 fake layout」，没说是否物化 `chapters/page-N.md`，也没给 fake layout 字段（`physical_page` / `reading_order` / 锚点）。
  - `OutlineNode.path` 是可选的。flash 页窗（每 10 物理页）通常只有 `start/end`，没有独立投影文件。
  - `resolveSpan` 无 path 时可对 `text.md` 切片，但 **`runIngest` 吃的是 `span.path` 不是 `resolveSpan` 文本**。path 空或等于 `text.md` 时，活 `FileSourceAdapter`（`source-file.ts` 16–37、85–104 行）会读整文件；N Span 虽去掉 prompt 里的 `readAllSourceText`，`list_sources` / 误留的读工具仍能灌全书。

  无 skill 的教材 PDF 正是「目录 View + 页窗、无章文件」。P0-core 管道在规格上接不上。
- **Suggestion**: 二选一写死：(A) structure 为每个 Span 物化投影文件（`chapters/p040-049.md` 或临时 slice），`span.path` 必指向该文件；(B) `runIngest` 在有 `compileContext` 时 **不**走 `FileSourceAdapter`，source 用虚拟 URI，正文只来自 `resolveSpan`。同时规定 fallback 的 fake layout 最小字段，以及无 `\f` 时锚点怎么写，否则 `resolveSpan` 步骤 3 的 `<!-- moss:anchor page=N -->` 永远命中不了。
- **Status**: open

### Issue 4: 「全部写路径进 `runCompile`」漏了 Web
- **Severity**: major
- **Section**: §4 入口矩阵、§16 PR 12
- **Description**: §4 开篇：「全部写路径必须进 `runCompile`。禁止旁路直接 `runIngest`。」矩阵里 CLI ingest / rebuild / MCP / Shell·TUI 都改了。Web 一行只写「`listPages` 只扫 Page；`docs()` 继续列 Resource/View」——**没说 ingest**。

  活代码 `packages/web/src/data.ts` 434–448 行直接 `runIngest({...})`。PR 12 文件清单是 `mcp-jobs.ts` / `mcp-schemas.ts` / `dispatch.ts` / `intent-fast-path.ts`，没有 `packages/web/src/data.ts`。按本文合并后，网页 ingest 仍绕过 `runCompile`：无 `--phase` / `--force` / 大 PDF 熔断，也无 `CompileState`，与「不新增第 8 种入口」冲突。

  TUI 经 `executeShellTask` → `dispatch.ts`，矩阵已覆盖，这条只针对 Web。
- **Suggestion**: 矩阵补一行：Web ingest = `runCompile`（flags 对齐 CLI 的 phase/force/spans/resume）。PR 12 加上 `packages/web/src/data.ts`。若 2a 故意不改 Web，写明「Web 仍调 `runIngest`，大 PDF 在 Web 上不受 structure 熔断保护」。
- **Status**: open

### Issue 5: compile 期仍只改了 prompt，`git_commit` / `write_index` 留在工具列表
- **Severity**: minor
- **Section**: §5.8、§6、§16 PR 9
- **Description**: §5.8 / §6 要求有 `compileContext` 时 agent **禁止** `git_commit` / `write_index`（改 `ingest.md`）。PR 9 同步禁 `read_source`。活 `INGEST_TOOL_NAMES`（`pick-tools.ts` 3–17 行）仍含这两者。只改 prompt、不从 `pickTools` 拿掉，agent 仍能中途 commit，§5.8「编排层一次 `git_commit`」和「`approve` 整条 draft」会被撕碎。这是 Issue 7 对 `read_source` 用过的同一模式，这里没套用。
- **Suggestion**: 有 `compileContext` 时从 ingest 工具列表去掉 `git_commit` / `write_index` / `git_create_branch`（可留 `git_diff`）。写进 PR 9，与禁 `read_source` 同一段。
- **Status**: open

### Issue 6: `mossbase extract` 与 `ingest --phase acquire` 仍是语义不同的双入口
- **Severity**: minor
- **Section**: §4、§5 步骤 2–3、§8
- **Description**: 额外清单要求写清双入口。§4 说 CLI `extract` = 只 `runExtract`，不写 CompileState ingest 进度。没说 `ingest --phase acquire` 写不写 `tree.json` / `CompileState.status=acquiring`，以及 `needs_manual_review` 的退出码。

  活 `extract.ts` 在 `quality_status === 'needs_manual_review'` 时 `process.exit(EXTRACT_NEEDS_REVIEW)`（7）。`--phase acquire` 若走 §5 步骤 2 然后停，多半 exit 0。同一 PDF 两条命令、两种成功定义。MCP 同时暴露 `run_extract` 与 `run_ingest`，同样分叉。
- **Suggestion**: 表列三列：写盘、sidecar、退出码。建议 `--phase acquire` 复用 extract 的 7；`CompileState` 仅在 `--phase structure` 及之后出现。MCP `run_extract` 保持今日语义，不假装等于 `runCompile({ phase: 'acquire' })`。
- **Status**: open

---

### Strengths

- **v0.3 的结构性空洞基本补上了。** §11 类型（`print_page` 一律 string、`spanId === node_id`、`CompileReport` 1 Span 兼容字段）、§12.2 实参（`noExtract` / `noDraft` / `skipValidate` / 1 节点不传 `compileContext`）、§8 整表、§5 用户时间线、§13–14 风险否决，工程师可以开始写 PR 1–4、6、8、10 而不必回翻 longform 发明字段。
- **对活代码的新诊断仍然准。** `search.strategy`（`vault-config.ts` 88–89 行）、无 `BUDGET_EXCEEDED`（`errors.ts`）、`PARTIAL_FAILURE = 8`、`mergeAugmentSources` 只按 `source_id`、`QUERY_TOOL_NAMES` 无 `get_span`、`FileSourceAdapter.SUPPORTED_EXTENSIONS` 无 png、`runRebuild` 外层 mutation、`isWikiPagePath` 尚不存在——这些 v0.3 判词在 v0.4 里都变成了可执行约束，而不是再叙述一遍。
- **产品分档收住了。** 教材不再假装 pdf-parse 能交出章/图；大 PDF 默认 `--phase structure`；散图/音频从 P0-core 命令里拿掉；crawl → N Span 标明 breaking。北极星不会被第一次静默 4 小时编译打死。
- **锁与身份选边清楚。** 决策 12 删掉「MCP 按 Span 持锁」；`resourceId = sourceManifestId(uri, rawContentHash)`；raw gitignore 不重算、只警告缺文件——都和 `provenance-stale.ts` / `manifest.ts` 现状对齐，而不是另起一套主键。
- **文首状态诚实。** 仍写「复审通过并改写 phase-2-plan 之前不要开工」。在 Issue 1–4 关掉之前，应维持这句话。

---

### 建议的修订门槛（相对 v0.3 已降低）

PR 1–4（类型、CAS 双读、Extract 写契约、wiki glob + `write_page` deny）可以按 v0.4 开，不必再等 longform。在改 `phase-2-plan.md` 的 M12–M15、以及开 PR 7（`runCompile` / rebuild）之前，至少补上：

1. 1 Span：draft / validate / finalize 的允许变与不许变（Issue 1）。
2. `source==='all'` 的单条 rebuild draft 与 `reset` 默认值（Issue 2）。
3. 页窗 Span 的投影文件或专用 adapter（Issue 3）。
4. Web 写路径是否进 `runCompile`（Issue 4）。
