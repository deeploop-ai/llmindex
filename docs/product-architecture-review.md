# Design Document Review: Mossbase 产品与架构：Resource → View → Page

> **后续：** 规格已升为 [product-architecture.md](product-architecture.md) **v0.4**，针对下列 14 条做了修订。本文保留为 v0.3 评审原文。

**文档：** [`docs/product-architecture.md`](product-architecture.md) v0.3（2026-08-13）  
**评审日期：** 2026-08-13  
**对照代码基准：** `packages/core` / `packages/mcp` / `apps/cli` 当前主线（Extract skills、OPT-14 已落地；`packages/core/src/works/` 确认不存在）

### Summary

**需要修订，不可按本文开工。** 产品命题（一条 `ingest` 管道、三个名词、不新增 `read`）方向对，且若干对活代码的诊断是准的（wiki 五处表面、extract allow-list 会删 View 工件、`search.strategy` 不是 `search.mode`、`runRebuild` 外层 mutation 债）。但作为声称取代 `serial-read-design.md` 与 phase-2-plan M12–M15 的 **SSOT**，本文是一篇干净叙事，不是一份能写 PR 1 的规格：类型字段、`resolveSpan` 算法、`runIngest` 调用契约、draft/锁/mutation 特例条件都被蒸馏掉了。按字面实现会改掉今日 `mossbase ingest ./article.md`，而「1 Span 是 N 的精确特例」在当前 `runIngest` 锁 + mutation 语义下不成立。

---

### Issue 1: Extract 输出契约仍只改了 allow-list 冰山一角，View 落盘在现栈上是假的
- **Severity**: critical
- **Section**: §6.3、§13 PR 2–3
- **Description**: 本文正确指出 `output-policy.ts` / `cleanup-artifacts.ts` 只留 `*.md` / `*.url.txt`，`.json` 在 `ARTIFACT_EXTENSIONS` 里，cleanup 会删 `layout.json` / png / `bundle.yaml`。这确实是上一稿的死因。但「允许这些扩展名」远不够让 View 合法：
  1. `extract-tools.ts` 的 `write_file` / `copy_file` 描述与 schema 写死 **「.md only」**；`resolveWritablePath` 走 `isAllowedExtractAgentOutput`。只改 policy 而不改 tool schema / 文案，agent 仍不能合法写出 `bundle.yaml` / `layout.json`（只能靠 bash 绕过，再指望 cleanup 放过）。
  2. `extract-runner.ts` 的 `resolveOutputPaths` 永远产出 `sources/extracted/<slug>.md`；`buildExtractPrompt` 要求「Write the final markdown to the output path」；`buildMetaFromOutput` / cache heal 对 `output_path` 做 `readFileSync`。本文只写了一句「`outputPath` 可以是目录」和「cache heal 禁止对目录 `readFileSync`」，没有给出目录时的 `content_hash`、`ExtractMeta`、`ExtractRunResult.outputPath`、以及 `resolveIngestSource` 把什么交给 ingest。
  3. `resolve-output.ts` 只按「找一个 `.md` 文件并 normalize 到 canonical slug.md」工作，与 View 目录模型冲突。
  4. 今日 fallback（`fallback-extract.ts`）对 PDF 是 `pdf-parse` **整份纯文本写成一个 `.md`**，meta 不带 `quality_status`。本文 §6.3「按 `\f` 或 `numpages` 写成页窗 View + `needs_manual_review`」是新行为，不是现行为；PR 3 未列出 `extract-runner.ts` / `extract-tools.ts` / `infer-extract-kind.ts` / `ExtractMeta` 的配套改动。
- **Suggestion**: 把 longform §7 / PR 3 的文件清单收回 SSOT：policy + extract-tools + extract-runner + resolve-output + extract-cache + fallback + `ExtractKind`/`ExtractMeta`。明确：单文件 `.md` 仍合法（今日短文）；目录 View 的判定（`bundle.yaml` 或 `text.md` / `chapters/*.md`）；目录时 hash 什么。在这些写清之前，PR 2–3 不能合。
- **Status**: open

### Issue 2: 「1 Span 是 N 的精确特例」与 live `runIngest` 锁 / mutation / draft / extract 语义矛盾
- **Severity**: critical
- **Section**: §2、§5、§9.1–9.2、§12 决策 1 / 12、验收句
- **Description**: 本文两处硬承诺：
  - §2：「1 个 Span 必须是 N 个 Span 的精确特例：今日 `mossbase ingest ./article.md` 的行为不得改变。」
  - §5：「`runCompile` 是**唯一编排器**：持 `withVaultLock`，**禁止**外层 `runInMutation`。每个 Span 用 `runIngest` 自带的 mutation。」
  - §13 验收：「1 Span 黄金测试与今日 `runIngest` 对同一短 md 行为一致。」

  对照活代码，这三句不能同时为真：

  1. **Mutation 边界会变。** 今日 `runIngest` = `withVaultLock` + `runInMutation('ingest')`，其内部 `resolveIngestSource` → `runExtract` 再套一层 mutation，而 `runInMutation` 遇已有 mutation **并入外层**（`mutation.ts` 186–190 行）。因此今日 extract 失败回滚会连同 extract 落盘一起撤掉。`runCompile` 若禁止外层 mutation、acquire 单独 `runExtract`，extract 会在 compile 失败后留下。短 md 的失败语义已经不同。
  2. **Draft 未定义谁创建。** 今日每个 `runIngest` 在 extract/validate/tune **之后** `ensureDraftBranch(..., 'ingest')`，除非 `noDraft`。`compileContext` 增量只有 `resourceId/spanId/nodeId/span/maxSteps`，没有 `noExtract` / `noDraft` / `skipValidate`。N Span 若每段自己开 draft，会得到 N 条 `mossbase/draft/ingest-*`，与 §4「approve / reject 不变」冲突。Longform 写过 `noExtract: true` + `noDraft: true` + 编排层一条 draft；本文丢掉了。
  3. **会重跑 extract。** 无 `noExtract` 时每个 Span 的 `runIngest` 都会再走 `resolveIngestSource` → `runExtract`。教材会把同一 PDF extract N 次。
  4. **磁盘产物必变。** 即便 Span 数为 1，`runCompile` 仍会写 `.mossbase/compile/<id>.{tree,state}.*`，且 Extract 升级为 View 后路径从 `extracted/<slug>.md` 变成 `extracted/<id>/`。这不是「行为不得改变」。
  5. **锁本身不是死锁**（`withVaultLock` 同进程可重入，MCP `tryAcquireVaultLock` 也计入 `heldLocks`），所以问题不是死锁，是 **1 Span 路径不再等于今日 `runIngest` 公开入口**。§9.1「CLI `mossbase ingest` 调 `runCompile`」把所有短文都赶进新编排器，黄金测试若只 mock 到 `runIngestUnlocked`，测不到产品入口。

  crawl 更明显：今日一次 ingest 把多页 crawl 目录当一个 file source（`readAllSourceText` 拼接）；本文表里 crawl = N Span。这是行为变更，不是特例退化。
- **Suggestion**: 把「精确特例」改成可证伪的清单，例如：同一短 md，(a) 写出的 Page 集合与 frontmatter `sources` 主键一致；(b) 仍一条 draft；(c) validate/tuning 仍跑一次；(d) 失败时 extract 是否回滚必须显式选边。并在 `runIngest` 上写清编排器调用约定：`noExtract`、`noDraft`、`skipTuning`/`qualityOverlay`、`skipValidate`，以及是否暴露 `runIngestUnlocked` / `alreadyLocked`。1 Span 且无显式 `--spans` 时应 **不传** `compileContext`（沿用 `readAllSourceText`），与 longform 1460 行一致。
- **Status**: open

### Issue 3: 作为 SSOT，PR 1 以及 `resolveSpan` / 编排调用无法实现
- **Severity**: critical
- **Section**: §9、§13 PR 1 / 6 / 7 / 9、§14
- **Description**: §14 称「无阻塞 PR 1–12 的产品分叉」。§13 PR 1 是「`Resource` / `View` / `Span` / `CompileState` 类型；`BUDGET_EXCEEDED`；`compile` 配置」。本文给出了 `CompileOptions` YAML 形配置和 `compileContext` 的四个字段，但 **没有**：
  - `Resource` / `View` / `ViewSpan` / `Span` / `CompileState` / `CompileReport` 的字段（状态机、`print_pages` 用 string 还是 number、outline 节点形状、`spanId` 与 `nodeId` 是否同一、失败/跳过/预算中止怎么记）。
  - `resolveSpan` 算法：从 outline 节点如何截 `text.md` / `chapters/*.md` / 页窗；越界、缺文件、`max_span_chars` 截断点、是否带 caption。
  - `runCompile` 如何调用 `runIngest`（`source` 传 View 根还是章文件？）。
  - `resourceId` 与今日 `sourceManifestId(uri, rawContentHash)` 的关系。
  - MCP `run_ingest` 增量字段的 Zod、`CompileReport` 如何塞进现有 `McpIngestJob.result?: IngestRunResult`。

  这些在 `longform-multimodal-design.md` §8.4 / §12 / §21 / PR 1–12 里曾经有过（含 `CompileReport`、`{{compile_context}}`、`noExtract`/`noDraft`、job `unitProgress`）。蒸馏时删掉了，却宣布 longform「实现不跟」。工程师若只读本文，PR 1 只能再发明一套类型；若回头读 longform，则 SSOT 名不副实。
- **Suggestion**: 把类型、`resolveSpan`、`runIngest({...})` 伪代码、`CompileReport`、MCP job 形状收回本文（或明确「PR 1–12 的实现附录仍以 longform §21–22 为准」——那就不要说 longform 只是推导）。在类型未定稿前不要改 `phase-2-plan.md`。
- **Status**: open

### Issue 4: 教材英雄用例建立在 pdf-parse 页窗上，P0-core 交不出 §3.1
- **Severity**: major
- **Section**: §3.1、§6.3、§8.2 P0-core / P0-skill
- **Description**: §3.1 用户感知是：`mossbase ingest ./Deep-Learning.pdf` → 章/节/页大纲 → 出处指向原 PDF 页码 → 中途能问「书里第 3 章在哪」→ `query "第 6 章那张训练循环图说了什么"`。§8.2 却写明：**无 layout skill 时只有物理页窗，此时才有章号/印刷页/fig 引用的是 P0-skill（Docling/MinerU）**。

  活代码：`fallback-extract.ts` / `source-file.ts` 都是 `pdf-parse` 抽纯文本。无页对象、无栏、无图表；`pdf-parse` 的 `text` 通常也不稳定提供 `\f`。对教材双栏/公式，页窗只是把垃圾切成 10 页一块，再让 ingest agent 写概念页。§6.3 还规定 `needs_manual_review` **可继续** compile。结果是：用户按 §3.1 敲同一条命令，会花 §10 所说的 1.5–4 小时 / 1.6–4M tokens，编译一堆不可引用的断言。北极星「7 天内第二次 ingest」会被第一次教材失败打死。

  Longform §19 把「无 skill 时 PDF 质量仍差」标为高风险，并要求文档把 Docling/MinerU 当作读教材前提。本文删了风险表，却保留了教材 CLI 示例。
- **Suggestion**: §3.1 分成两条用户路径：(1) P0-core：已拆 MD / 页窗 PDF，query 只能说「第 40–49 页窗」，不能承诺章/图；(2) P0-skill：有 layout 才有章号与 fig。无 skill 的大 PDF 应在 `--phase structure` 之后默认停，或超页数要求显式 `--force`，不要静默进入 N 次 ingest。
- **Status**: open

### Issue 5: 去掉 `type: Work` / `Chapter` 后门户与引用 UX 没有着落
- **Severity**: major
- **Section**: §2 旧称表、§3.4、§5 写契约、§6.4、§12 决策 8
- **Description**: 「core 不分支、摘要是 pack 政策」作为 runtime 原则成立，上游 OKF 也确实无中央 type 注册表。但产品层留下一个洞：

  - 读完一本教材后，vault 里没有「这本书」对象可打开。`regenerateIndexes` 只按已有 Page 的 `type` 分组，不会长出书门户。research pack 今日词表是 `Topic` / `Reference` / `Note`（`okf-spec.md`），没有 instructions 要求写 `Work`/`Chapter`。
  - §3.1「编译到一半也能问第 3 章在哪」完全依赖 View.outline + 尚未落地的 `get_structure`。人在文件系统里看不到书；Agent 若只走 `search_kb`（只扫 Page）也看不到。
  - 引用：活 `SourceRef` 只有 `{ source_id, section? }`（`okf/types.ts`）。`sources[].resource` 是新字段；`mergeAugmentSources` 只按 `source_id` 键合并——这一点本文说对了。但 `resource` 指向 `sources/raw/sha256/...`（默认 gitignore）时，wiki 里的引用既不是可点的 Page，也不是 clone 后稳定的相对路径。没有 Work 页可挂 `# Citations`。
  - Longform 曾用「多 unit 时 finalize 再生 `index.md` 就够当门户」。根 `index.md` 列的是概念 type，不是书。这不够替代门户。
- **Suggestion**: 二选一写进决策，不要只说「pack 可选」：(A) research/personal pack 的 `instructions.md` **必须**在 `spans>1` 时写一篇普通 Page（路径/slug/标题约定），runtime 仍不 `if (type===Chapter)`；(B) 承认 2a 没有书对象，query/status 必须能打印 View.outline，并给 `mossbase status` 明确输出（见 Issue 11）。同时补 `SourceRef` 接口与 `okf-spec.md` 示例，说明 `resource` 与 gitignore 共存时 citation 怎么给人看。
- **Status**: open

### Issue 6: `runCompile` 全书持锁 vs「MCP 按 Span 持锁」互相否定
- **Severity**: major
- **Section**: §5、§4、§12 决策 12
- **Description**: §5：「`runCompile` … 持 `withVaultLock`」。§12.12：「MCP 按 Span 持锁；Query 无锁」。若 CLI `ingest` → `runCompile` 一次持锁 4 小时，MCP 不可能「按 Span 持锁」，除非 MCP **不**调用完整 `runCompile`、自己循环 Span——那就有两套编排。

  活代码：`withVaultLock` 的 `read` 模式本来就不拿文件锁；`runQuery` 也不进锁。所以「编译到一半也能问」对 Query **今天就成立**，不依赖按 Span 持锁。Longform 决策 22 的真正理由是「4 小时 write lock 会堵掉整个下午的 ingest/lint」。本文留下结论、删了理由，造成实现分叉：另一个进程的 `lint --fix` / 第二次 `ingest` 到底该 `VAULT_BUSY` 还是允许插队？插队时 draft / `CompileState` / `writtenPages` 怎么隔离？
- **Suggestion**: 拍板一条。推荐：`runCompile`（CLI 与 MCP 同一条）整次 compile 持 write lock；Query 继续无锁。若必须允许 lint 插队，则 MCP 不能调整段 `runCompile`，要另写「单 Span 入口」并规定不能与另一 compile 交错同一 `resourceId`。删掉与选定模型矛盾的那一句。
- **Status**: open

### Issue 7: compile 期 ingest agent 仍能灌全书；Query 工具推广未接到执行层
- **Severity**: major
- **Section**: §7、§9.2、§13 PR 9–10
- **Description**: §9.2：有 `compileContext` 时禁止 `readAllSourceText`，改 `resolveSpan`。这只挡了 **prompt 预加载**。活 `INGEST_TOOL_NAMES` 含 `read_source` / `list_sources`，不含 `get_page_structure`。`FileSourceAdapter` 对目录会收集全部 `.md/.txt/.pdf` 再 `readItem` 整文件。若 `runIngest.source` 仍是 View 根（本文没说不是），agent 第一轮 `list_sources` 就能把整书读回 context，`max_span_chars` 形同虚设。

  §7 的 `get_structure` / `get_span` / `read_asset` 是 OPT-14（已落地的 `get_page_structure` + `read_page({ lines })`）的推广，方向对。但：
  - 今日 `QUERY_TOOL_NAMES` 没有这些新工具；`READ_TOOL_NAMES`（MCP read capability）也没有。
  - PR 10 只写「保留 Page 别名」，没写是否加入 `INGEST_TOOL_NAMES`、是否从 compile ingest 拿掉无界 `read_source`。
  - `target` = wiki 路径或 Resource id，未定义歧义：`topics/foo.md` vs manifest `source_id` vs 本文的 `resourceId`。
- **Suggestion**: 写明 compile 期 `source` 必须是该 Span 的投影文件（或专用 adapter 只暴露该 Span）。PR 9 禁止无界 `read_source`；PR 10 把 `get_span`/`read_asset` 加进 query **和** compile ingest，并更新 `capabilities.ts`。给出 `target` 解析顺序。
- **Status**: open

### Issue 8: 「hashed Resource 沿用 archive-original」与活布局不符
- **Severity**: major
- **Section**: §6.1、§13 PR 2
- **Description**: §6.1 画的是 `sources/raw/sha256/ab/cd/<hash>.pdf`。PR 2 写「hashed Resource（沿用 `archive-original`）」。活 `archive-original.ts` 是 `extraction.raw_dir`（默认 `sources/raw`）下的 **`<slug><ext>`**，slug 可带 content hash，但 **不是** `sha256/aa/bb/` 内容寻址树，也没有 gitignore 策略。这是新存储布局，不是沿用。旧 vault 的 `raw_path` 会全部对不上。
- **Suggestion**: 承认 CAS 是新布局。PR 2 必须包含：读旧 `raw/<slug>.pdf`、写新路径、manifest `raw_path` 迁移或双读，以及 schema-pack `.gitignore` 模板。不要写「沿用」。
- **Status**: open

### Issue 9: `write_page` 禁写 `sources/**` 没有实现点，PR 计划也漏了
- **Severity**: major
- **Section**: §5 写契约、§6.2、§13
- **Description**: 写契约「不可以 `write_page` 任何 `sources/**` 或 `.mossbase/**`」是 View≠Page 的运行时钉。活 `createWritePageTool` 对路径没有 wiki 身份检查；`validateForWrite` 只要求 `type/title/description`。agent 今天就能把 `sources/extracted/foo.md` 写成一篇「合法」OKF 页，然后被 `listPages` / lint / graph / `regenerateIndexes` 收进去——这正是 §6.2 要修的洞的写入侧。`isWikiPagePath` 只解决 **读/列举**。PR 1–12 没有任何一项改 `page-tools.ts` / `validateForWrite`。
- **Suggestion**: 在 `write_page`（以及 `write_index`）里用同一 `isWikiPagePath` deny；PR 4 或 PR 9 必须包含该文件。单测：对 `sources/extracted/**` 写回要失败。
- **Status**: open

### Issue 10: `runRebuild` → `runCompile({ source: 'all' })` 的并发、resume、reset 没有组合语义
- **Severity**: major
- **Section**: §4、§5、§9.1、§13 PR 7
- **Description**: 今日 `runRebuild`：外层 lock+mutation、`mapWithConcurrency` 多源并行、`resume` 按 manifest `ingested_at` 跳源、默认 `reset` 清 wiki（`reset-wiki.ts` 已 preserve `sources/`）。本文一句「`runRebuild` 调 `runCompile({ source: 'all', reset })`」并「拆外层 mutation」。未定义：
  - 多 Resource 串行还是并行（并行则与「唯一编排器持一把锁」冲突，且每源 `CompileState` / draft 交叉）。
  - 源级 resume（`ingested_at`）与 Span 级 resume（`CompileState`）谁优先。
  - `reset: true` 时是否丢掉所有 `.mossbase/compile/*.state.json`（否则 resume 会跳过刚被 reset 的书）。
  - 部分源失败是否仍 `PARTIAL_FAILURE`（8）——今日 CLI 是这样，本文只在 Span 失败时提到。
- **Suggestion**: 指定 `source==='all'` 为串行 Resource 循环；每源独立 `CompileState`；`reset` 必须清 compile sidecar；resume 语义画一张表（reset+resume 非法或 reset 覆盖）。保留 rebuild 的 `from` / `dryRun` 或显式删除并改 CLI。
- **Status**: open

### Issue 11: 产品闭环（draft / resume / 成本 / status）对「一条 ingest 读进教材」没闭合
- **Severity**: major
- **Section**: §3.1、§4、§9、§10、§13 PR 11–12
- **Description**: 用户心智是「还是 `mossbase ingest`」。未回答：
  - 4 小时任务的 **一条** draft 何时创建、中断后工作树在哪条分支、`approve` 是整书还是已完成 Span？
  - `--resume` 与 `--spans 3-5` 同时出现时，已 complete 的 3–5 是跳过还是重跑？`retryFailed` 呢？
  - 超预算停在「下一 Span 之前」：已 commit 的 Span 是否留在 draft 里等人 `approve` 半本书？
  - §4 status「读 `.mossbase/compile/*.state.json`」，活 `apps/cli/src/commands/status.ts` 只 `listPages` + git。PR 11–12 不含 `status.ts`。
  - 成本 1.6–4M tokens 没有对应「先 structure 再确认」的默认 UX；§3.1 把 `--phase structure` 写成可选彩蛋。
- **Suggestion**: 补一节「一次教材 ingest 的用户时间线」（命令、分支、可中断点、approve 粒度、status 输出字段）。把 `status` 列入 PR 11。默认大 PDF 先停在 structure。
- **Status**: open

### Issue 12: 蒸馏丢掉了替代方案、风险、回滚，SSOT 薄到无法做权衡审查
- **Severity**: major
- **Section**: 全文相对 `longform-multimodal-design.md`；§11–§14
- **Description**: longform 有 §14 七个否决方案（纯 PageIndex、ColPali-first、每书一 pack、云 indexer、第 8 种 `read`、并列 `runSerialIngest`、一章一概念）、§19 风险表、§17 回滚清单、§16 指标文件。本文 §11 只列「不做」条目，§14 开放问题把「是否还要 Work 子系统 / 无 skill PDF 页窗还是拒绝 / 是否正式取代旧文」又打开了——与「无阻塞分叉」矛盾。

  没有替代方案和风险，评审无法判断「去掉 Work」和「无 skill 也编译」是权衡过还是图省事。回滚未列：失败的半本书留下哪些目录、如何 `reject`、如何从 CAS raw 退回。
- **Suggestion**: 收回一张否决表（至少 E/F/G：新 `read` 命令、并列 serial runner、一章一 Page）和一张风险表（PDF 质量、slug 漂移、成本、双源不一致）。回滚列出 `sources/extracted/<id>/`、`.mossbase/compile/*`、draft 分支、是否保留 raw。§14 要么关掉那三个已拍板项，要么承认未拍板、不能改 phase-2-plan。
- **Status**: open

### Issue 13: wiki glob 五处表面点名正确，但 `regenerateIndexes` 算法与 PR 4 文件清单不够
- **Severity**: major
- **Section**: §6.2、§12 决策 5、§13 PR 4
- **Description**: 活代码确认 **不只 `search_kb`**：
  | 表面 | 实现 | 今日是否扫到 `sources/**/*.md` |
  |------|------|-------------------------------|
  | `listPages` | `fs-store.ts` `fg('**/*.md')`，只滤 reserved | 是 |
  | `searchKb` | **自己**再 `fg('**/*.md')`，不用 `listPages` | 是 |
  | lint | `checks.ts` / `vault-lint.ts` 走 `listPages` | 随 listPages |
  | graph | `viewer/graph.ts` `walkMarkdownFiles`，只跳 `.git` / `node_modules` / `.mossbase` | 是（含 sources） |
  | `regenerateIndexes` | `index-builder.ts` 自走目录 | 是，且会在含 md 的目录写 `index.md` |

  五处点名是对的，比「只改 search_kb」强。但 PR 4 只有「`isWikiPagePath`」一个词，没点文件。更关键：`directoriesToIndex` 只要目录里有任何 `.md` 就会为该目录生成 `index.md`。只在「条目」上滤 `isWikiPagePath`、仍走进 `sources/extracted/<id>/chapters/`，可能写出 `sources/extracted/.../index.md`（或只含 Subdirectories 的空壳索引）。graph 的独立 walk 也必须改，改 listPages 不够。

  另外 `reset-wiki.ts` / `migrate/runner.ts` / web `listPages` / CLI status 都消费 `listPages`，随 store 修复；`searchKb` 与 graph、index-builder **不会**自动修好。
- **Suggestion**: PR 4 写回 longform 的文件列表：`wiki-glob.ts`、`fs-store.ts`、`search-kb.ts`、`index-builder.ts`、`viewer/graph.ts`。规定：`sources/` 下 **不生成** `index.md`，不是只从条目里拿掉投影 md。`SearchKbOptions.includeSources` 是新字段（今日只有 `maxResults`），CHANGELOG 标 breaking。
- **Status**: open

### Issue 14: 散图 / 音频英雄命令与 P0-core 及 live adapter 不一致（且配置键有意覆盖 M15 后未接到路由）
- **Severity**: minor
- **Section**: §3.2、§8.2、§13 PR 14
- **Description**: §3.2 把 `mossbase ingest ./architecture.png` / `./lecture.mp3` 写成与文章同一条命令。活代码：`SUPPORTED_EXTENSIONS = {'.md','.txt','.pdf'}`，png 会 `SOURCE_ERROR: No supported files`；`inferExtractKind` 无 `image`/`epub`，音频无 skill → `EXTRACT_ERROR`（这一点 §6.3 / P1 说对了）。散图被放在 PR 14，却出现在 §3 用户能看见什么。`compile.images.vision_model` 覆盖 phase-2-plan M15.1.5 的意图清楚，但 `FileSourceAdapter` / `ExtractKind` 扩扩展名未进 PR 1–12。
- **Suggestion**: §3.2 标明「PR 14 / P1 之后」。P0-core 用户可见命令只保留 md / 已拆文件 / PDF 页窗。
- **Status**: open

---

### Strengths

- **产品方向收得对。** 不新增第 8 种操作 `read`、不把书做成 core 分支、网页/书/图只差 Span 个数，比 `serial-read-design.md` 的 Work manifest + `mossbase read` + `run_read` 更贴 Mossbase「编译一次」的内核。`packages/core/src/works/` 确实不存在，没有假装已有子系统。
- **对活代码的几处诊断准确。** `search.strategy` 存在于 `vault-config.ts`，phase-2-plan M17.3.1 的 `search.mode` 是错的。`ErrorCode` 无 `BUDGET_EXCEEDED`、CLI 已有 `PARTIAL_FAILURE = 8`。OPT-14 的 `get_page_structure` + `read_page({ lines })` 已在 `page-tools.ts`。`mergeAugmentSources` 只认 `source_id`。wiki 身份问题确实是五处表面，不是只改 `search_kb`。
- **`runRebuild` 外层 mutation 是真债。** `rebuild/runner.ts` 73–74 行外套 `runInMutation`，内层 `runIngest` 并入同一 journal，单源失败无法按源回滚。拆掉是必要的。
- **Extract allow-list / cache 读目录** 被明确写成硬前置，没有假装 skill 已经能写版式。
- **P0-skill 与「不做云 PDF / 不做 ColPali」** 作为非目标是清楚的；Vision 默认 `null` 与本地优先一致。
- **取代关系声明诚实**：文首写了待评审、不要按本文开工，并指向 longform 为推导稿。问题是正文后半又按 SSOT 口吻写了 PR 切片。

---

### 建议的修订门槛（通过后再改 phase-2-plan）

在宣布取代 `serial-read-design.md` / product-design §6.8 / phase-2-plan M12–M15 之前，至少补上：

1. Resource / View / Span / CompileState / CompileReport 的完整类型（可从 longform 回收并删掉 `WorkKind`）。
2. `runCompile` → `runIngest` 的实参表（`noExtract` / `noDraft` / source 路径 / 1 Span 是否带 `compileContext`）。
3. `resolveSpan` 算法与 `write_page` deny。
4. 锁模型一条；draft/resume/status 用户时间线。
5. §3.1 与 P0-core 能力对齐；风险与回滚各一表。
6. PR 1–12 补文件：`extract-tools.ts`、`page-tools.ts`、`index-builder.ts`、`viewer/graph.ts`、`status.ts`、`mcp-schemas.ts`、`okf/types.ts`。

未补之前，本文宜保持「候选叙事」，不要当实施 SSOT。
