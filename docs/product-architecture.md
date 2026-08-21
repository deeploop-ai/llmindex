# Mossbase 产品与架构：Source → Body → Page

> **状态：** ✅ v0.6 — **已确认**（grill-with-docs，2026-08-14）  
> **词汇：** [CONTEXT.md](../CONTEXT.md) · [ADR 0001](adr/0001-content-addressed-source.md) · [ADR 0002](adr/0002-compile-reads-body.md)  
> **定位：** 产品 + 架构实施规格。2a 排期见 [phase-2-plan.md](phase-2-plan.md) M12–M15。  
> **取代：** v0.5 的 Resource/View 说法；[`serial-read-design.md`](serial-read-design.md) 为历史草案。  
> **代码基准：** Extract skills、OPT-14 已落地；`packages/core/src/works/` 不存在，也不创建。

---

## 目录

1. [产品命题](#1-产品命题)
2. [名词](#2-名词)
3. [用户能看见什么](#3-用户能看见什么)
4. [入口矩阵](#4-入口矩阵)
5. [一次多节点 Ingest](#5-一次多节点-ingest)
6. [编译管道](#6-编译管道)
7. [磁盘、身份、OKF](#7-磁盘身份okf)
8. [Outline 与 Body](#8-outline-与-body)
9. [查询](#9-查询)
10. [长文档、多模态、data-catalog](#10-长文档多模态data-catalog)
11. [类型与算法](#11-类型与算法)
12. [接口与配置](#12-接口与配置)
13. [安全、成本、风险、回滚](#13-安全成本风险回滚)
14. [范围与否决](#14-范围与否决)
15. [关键决策](#15-关键决策)
16. [实施切片](#16-实施切片)
17. [参考文献](#17-参考文献)

---

## 1. 产品命题

Mossbase 是 **Agent 知识编译运行时**。文件系统就是知识库。Agent 把不可变证据编译成可交叉引用、可溯源、可 lint 的 OKF 页。

> 不要在每次提问时从原件重新发现知识。编译一次，保持新鲜，随时可引用。

网页、教材、图片、音频、系列文章、数据集 schema 快照，走同一条 **Ingest**（采集 → 结构 → Compile）。不新增第 8 种命令，没有 `mossbase read`。

**北极星（沿用 phase-2-plan，去掉 `read`）：** 7 天内发生第二次主动 `ingest` 的占比。

---

## 2. 名词

两大名词：**Source**（证据）和 **Page**（wiki 身份）。大纲和正文是 Source 的两面，不是第三种对象。完整定义见 [CONTEXT.md](../CONTEXT.md)。

```
Locator ──acquire──► Source (hash)
                        │
                        ├── Outline   目录树（一份 markdown）
                        └── Body      每节点一份正文
                                │
                                └── Compile × Span ──► Pages
```

| | **Source** | **Outline / Body** | **Page** |
|--|------------|----------------------|----------|
| 是什么 | 一份不可变字节 | 目录树 + 按节点正文 | `type`+`title`+`description` 的 wiki 文件 |
| 身份 | 内容 hash | 无（一面 / 派生文件） | 一个 `.md` 路径 |
| 变吗 | 否。新字节 = 新 Source | 人可 Recut / 改正文 / Void | 跨次 Compile **augment**；Pin 不被覆盖 |
| 是 OKF 吗 | 否 | 否 | **是** |
| 路径 | `sources/raw/sha256/…` | `sources/extracted/<id>/` | pack 目录 |

**Span** = 一个大纲节点 = 一次 Compile 读的那一份 Body。`--spans 3-5` 是节点 3、4、5 **三步**。要把两章当一章读，先 **Recut**。

**Ingest** 是人对着 locator 做的整件事。**Compile** 只是最后一阶段：读 Body，写 Page。

| 输入 | 大纲 | 节点数 | 2a |
|------|------|--------|-----|
| 短 md / 短网页 | 1 根 | 1 | 兼容今日 `ingest`（§2.1） |
| 教材（无 skill） | 物理页窗 | N | 新；不承诺章/图 |
| 教材（有 layout skill） | 章/节 + 图 | N | **2b** |
| crawl | — | 每个 URL 一个 Source | **breaking**：不再拼成一份 |
| 数据集快照 | 每表一节点 | N | 写出 Table Page |
| 散图 | 1 根 | 1 | 一篇 Page（PR 14 / M15） |
| 音频 | 1 | 1 | 2b+ skill |

### 2.1 两条路径：单节点外壳 vs 多节点编排

产品入口 `runIngest` 对外仍叫 ingest；内部编排函数是 `runCompile`。路径由**该 Source 的大纲节点数**和是否传 `--spans` 决定：

| 条件 | 路径 |
|------|------|
| 恰好 1 个节点 **且** 未传 `--spans` | **单节点外壳**：lock + acquire(cache) + 可选落盘。validate / tuning / draft / `write_index` / `git_commit` / `append_log` **仍在 `runIngest` 内**，顺序与今日相同。**不传** `compileContext`。 |
| 节点 > 1 **或** 传了 `--spans` | **多节点编排**：见 §5。 |

单节点外壳 — **不许变**（黄金测试：`mossbase ingest ./article.md`）：

| # | 必须与今日一致 |
|---|----------------|
| a | Page 集合、slug、`sources[].source_id` 主键 |
| b | draft 名：`createDraftBranchName('ingest')` → `mossbase/draft/ingest-YYYYMMDD-HHMMSS`（不要塞 sourceId） |
| c | validate 拒绝 → **无 draft** |
| d | agent 自己 `write_index` / `git_commit` / `append_log` |
| e | 不因 vault 里其它 Source 的 `ingest-*` 而拒绝 |

单节点外壳 — **允许变**：磁盘可有 `sources/extracted/<id>/` 与 `.mossbase/compile/<id>.*`；extract 已单独落盘时 compile 失败 **不撤** Outline/Body。

crawl **不是**「一个 Source 的 N 个节点」。见 §5.1。

---

## 3. 用户能看见什么

### 3.1 P0-core

```bash
mossbase ingest ./notes.md
mossbase ingest ./book.pdf --phase structure    # 大 PDF 默认停在这里
mossbase ingest ./book.pdf --force              # 才进入 N 次 Compile
mossbase ingest ./book.pdf --spans 3-5 --resume
mossbase status                                 # 各 Source 的大纲 + 进度
mossbase query "第 40–49 页这块在讲什么"       # 先 Page；可读一个 Span
```

无 layout skill：

- 大纲是物理页窗（默认每 10 页一个节点），不是「第 12 章」。
- 出处是物理页或节点 id，**不能**承诺印刷页 / fig 6.4。
- `page_count > 40`（或无法估页）且无 `--force`、无 `--phase compile`：structure 后打印大纲，退出 0。

人翻书：打开 `sources/extracted/<id>/outline.md` 和 `nodes/*.md`，或看 `status` / Web 的 Source 侧栏。图谱和 `query` 只走 Page。

### 3.2 2b：有 layout 的教材

Docling/MinerU skill 之后，同一条 `ingest` 才有章/节/印刷页/图号。

### 3.3 散图 / 音频

```bash
mossbase ingest ./architecture.png    # M15；今日 SOURCE_ERROR。1 Source → 1 篇 Page
mossbase ingest ./lecture.mp3         # 2b+ skill；无 skill → EXTRACT_ERROR
```

文内图：0 篇 Page，挂到某篇概念页上。散图和文内图不是一种东西。

### 3.4 不出现

没有 `mossbase read`；不把章做成 wiki 页；不为文内每张图建 Page；不为读书换 pack。core 不自动建「这本书」入口页。pack **可以建议** 一篇普通 Topic 作入口，不建也能用。

---

## 4. 入口矩阵

**Ingest / Compile**（从 Source 的 Body 产生/更新 Page）必须进 `runCompile`。禁止旁路直接 `runIngest`（测试可调 `runIngestUnlocked`）。

**Revise**（自然语言修正、`lint --fix`、`query --save`）**不走** `runCompile`。它们只改 Page。

| 入口 | 2a 行为 |
|------|---------|
| CLI `ingest` | `runCompile` |
| CLI `extract` | acquire + 写 Body（短文可一份正文）。**不**写 CompileState，**不**建多节点大纲。`needs_manual_review` → 退出码 7。随后 `ingest` 复用 |
| CLI `ingest --phase acquire` | 与 `extract` 同盘、同退出码 |
| CLI `ingest --phase structure` | 写 `outline.md` + 每节点 Body。大 PDF 默认在此停 |
| CLI `rebuild` | `runCompile({ source: 'all', reset: true })` |
| CLI `status` | `listPages` + 各 Source 大纲/进度 |
| MCP `run_ingest` | 同 CLI；job `result` 为 `CompileReport`（1 节点时仍带旧 `IngestRunResult` 常用字段） |
| Shell / TUI | 改调 `runCompile` |
| Web | ingest → `runCompile`。`listPages` 只扫 Page；`docs()` 列 Source / Outline，不当 Page |
| `mossbase view` / graph | 只走 wiki glob |

Query **只读**不加锁。`lint --fix` / Revise 与进行中的 Compile **互斥**（`VAULT_BUSY`）。

2a 人手改 `sources/` 下的大纲和 Body = 当前分支上的普通文件编辑。下一次 Compile / Revise 仍上 draft。

### 4.1 Revise（2b，Page 层）

改知识库不是再 ingest。「把 backprop 页里那句改掉」是 **Revise**。

| | Compile | Revise |
|--|---------|--------|
| 读 | 一个 Span 的 Body | 已有 Page（必要时 `get_span` 核对） |
| 写 | 新/augment Page | 已有 Page；默认可建 Note；Topic/Table 须点名 |
| Source / Body | acquire 可写新 Source | **不改** `sources/**` |
| 锁 | 整次 write lock | 同一把，与 Compile 互斥 |
| draft | `ingest-*` / `rebuild-*` | `revise-*` 或复用 `lint-*` |
| 批准 | 要 | 要 |

**2a 必须留好、否则再 Compile 会盖掉人的字：**

1. Page 上用 `verified.by: human:` 表示 **Pin**。Compile 对钉住区域 **不覆盖**（只追加；冲突标 lint）。
2. `write_page` deny `sources/**`。Body 校对是改 `sources/` 文件，不是 `write_page`。
3. 不实现 `runRevise`。现有 `lint --fix`、`query --save` 继续可用。

修正方式（均只改 Page；2b）见下。改大纲不是 Revise，是 Recut。

| 类 | 做什么 |
|----|--------|
| 改一句 / 补缺口 / 删过度提取 | rewrite 或删页 + Pin |
| 合并两概念 | 并正文与 `sources[]`；旧路径留 **Redirect**（不是 Page） |
| 拆分 / 改名 / 改 type | 新页或新路径 + 改链 + 旧路径 Redirect |
| 矛盾裁决 / 改链 / 改出处 | 改输的一侧；胜者 Pin |
| 钉住 / 松钉 | Pin / 清 Pin 后对该节点 `--resume` |
| 弃用源 | 各页 `sources[]` 去掉该 id；不删 Source |
| 表/指标 | 同合并；不默默改 `# Schema` 列 |

---

## 5. 一次多节点 Ingest

仅当**该 Source** 大纲 > 1 或用户传了 `--spans`。短文不走本节。

以 `mossbase ingest ./book.pdf --force` 为例。

1. 取 write lock（整次 Ingest，CLI = MCP）。
2. acquire：字节进 CAS；同一 hash 复用 Source，locator 列表追加。失败则解锁，无 draft。
3. structure：写 `outline.md` + 每个节点一份 Body（见 §8）。已有 Body Pin 的节点 **不覆盖**。`page_count>40` 且无 `--force` 且无 `--phase compile`：打印大纲，退出 0。
4. 本 Source 一条 draft：`ingest-<sourceId>-YYYYMMDD-HHMMSS`。拒绝条件：该 Source 的 `CompileState.draft_branch` 已指向另一条未合并分支，且非 `--resume`。
5. plan：tuning **一次**（大纲 + `list_pages`，不读全书）。
6. 对每个 pending 节点：`runIngest`（`source` = 该节点 Body 文件）→ mutation commit → **然后** `spans[].status=complete`。
7. `max_tokens` 在下一节点前检查；超则 `BUDGET_EXCEEDED`；已 commit 的节点留在同一 draft。
8. finalize：编排层 `regenerateIndexes` + `append_log` + **一次** `git_commit`。节点内工具列表 **去掉** `git_commit` / `write_index` / `git_create_branch` / 无界 `read_source`。
9. 部分失败 → `PARTIAL_FAILURE`（8）。`--resume` 跳过 complete；与 `--spans 3-5` 只处理交集里未 complete 的；`--retry-failed` 把 failed 改回 pending。

`approve` / `reject` 针对整条 draft。

**Recut（2a）：** 人手改 `outline.md`。合并两节点：按序拼接 Body 文件，Pin 跟着文字走；再 `--phase compile`。拆开则人手把一份 Body 切成两份。

**Void（2a）：** 删掉该节点 Body 文件（及钉）。下一次 structure 只重写被删的节点。

再 structure（同一 hash，例如后来装了 skill）：未 Void 的 Body Pin 留下；切分变化标出来，不默默盖。进行中的页窗 draft 作废。

### 5.1 crawl = 一批 Source

每个 URL 是自己的 Source（自己的 hash、自己的一节点大纲）。一次 crawl 是一批 acquire + Compile：

- 一把 write lock，一条 draft：`ingest-crawl-YYYYMMDD-HHMMSS`。
- 内部每源 `noDraft: true`，走单节点外壳（通常一页一文）。
- 没有「整站这本书」。今日把 crawl 拼成一次 ingest 是 **breaking**，写 CHANGELOG。

`run_extract` **保持今日语义**，不等于 `runCompile({ phase: 'acquire' })`。

---

## 6. 编译管道

```mermaid
flowchart LR
  L[Locator] --> A[acquire]
  A --> S[Source]
  S --> St[structure]
  St --> O[Outline + Body]
  O --> P[plan]
  P --> C[Compile × Span]
  C --> F[finalize]
  F --> Pg[Pages]
  O --> Q[query 一个 Span]
  Pg --> Q
```

`runCompile` 只持 `withVaultLock`，**禁止**外层 `runInMutation`。每个 Span 用 `runIngest` 自带 mutation。今日 `runRebuild` 全书一 journal 要拆掉。

**写契约**

| 可以 | 不可以 |
|------|--------|
| augment 已有 Page（跳过 Pin 区域） | `write_page` / `write_index` 任何 `sources/**` 或 `.mossbase/**` |
| `list_pages` 确认无近重复后新建 Page | 把 Body 全文贴进 wiki |
| 文内图：`![](…/assets/…)` + 出处指 Source | 为文内每张图建 Page |
| | 把大纲做成目录 Page |
| | 多节点：Span 内 `git_commit` / `write_index` / `git_create_branch` / 无界 `read_source` |

有 `compileContext` 时：`ingest.md` 只写 Page；`pick-tools` 去掉上表禁用工具，加入 `get_span` / `read_asset` / `get_structure`。单节点外壳不改工具列表。

core 不为书开 `type` 分支。pack 可建议一篇入口 Topic；2a 没有也能用。

---

## 7. 磁盘、身份、OKF

### 7.1 布局

```
vault/
├── sources/
│   ├── manifest.yaml              # Source 记录 + locators[]
│   ├── raw/
│   │   ├── <slug>.pdf             # 旧布局，双读
│   │   └── sha256/ab/cd/<hash>.pdf
│   └── extracted/
│       └── <sourceId>/
│           ├── outline.md         # 人读/手改的大纲；不是 Page
│           ├── nodes/
│           │   ├── p001-010.md    # 该 Span 的 Body
│           │   └── p011-020.md
│           ├── text.md            # 可选全书拼接（短文可只留这一份）
│           └── assets/
├── topics/*.md                    # Pages
└── .mossbase/compile/<sourceId>.{state,overlay}.json
```

短文可仍是 `extracted/<id>.md` 单文件（根节点 + 一份 Body）。CAS **是新布局**。PR：写新路径、读旧 `raw/<slug>`。

### 7.2 Source 身份

见 [ADR 0001](adr/0001-content-addressed-source.md)。

- 主键 = 内容 hash（`sha256:<hex>`）。`manifest.sources[].id` 对新 Source 用此值。
- `locators[]`：曾解析到这些字节的路径/URL。同一 hash、新 locator → **同一** Source，追加 locator。
- 同一路径、新字节 → **新** Source。旧 Source 留在 CAS。该路径成为新 Source 的 locator。
- 无稳定字节的 URL：hash 用响应体 / 提取正文（今日 extract meta），不进 CAS 树。
- 旧 vault：slug id 双读；新 ingest 按 hash 合并。
- `CompileState` 挂在 `sourceId` 上。全部目标节点 complete 才写 `ingested_at`。

**不要**再按 `sourceManifestId(uri, hash)` 把路径算进身份（今日实现）。迁移期保留函数做旧 id 查找。

### 7.3 什么是 Page

```typescript
export function isWikiPagePath(vaultRelativePath: string): boolean;
```

deny：`sources/`、`node_modules/`、`.mossbase/`。  
不是 Page：`index.md`、`log.md`、带 redirect 标记的 stub。

用于：`listPages`、`search-kb`、lint、`graph`、`index-builder`（`sources/` 下不生成 `index.md`）、`write_page` / `write_index` **deny**。

`SearchKbOptions.includeSources?: boolean` 逃生舱。CHANGELOG 标 breaking（`index.md` 不再进概念搜索）。

Web `docs()` 列 manifest / Outline，不是 Page。

### 7.4 出处 SourceRef

```typescript
export interface SourceRef {
  source_id: string;       // Source hash id；1 节点无 compileContext 时仍是今日单个 id
  section?: string;
  locator?: string;        // 当时的路径/URL（可选）
  node_id?: string;        // 大纲节点
  pages?: string;
  asset_id?: string;
  body_edited?: boolean;
  t_ms?: [number, number];
}
```

`mergeAugmentSources` 仍只按 `source_id`。多节点：`source_id` 仍是 Source hash（不要每节点一个假 Source）；用 `node_id` 区分 Span。

给人看的引用：标题 + 页码/节点 + 可选 wiki 链。不要假设 CAS 二进制在 clone 后还在。

Pin 存成 `verified.by: human`（页级或段级 HTML 注释 / 区域标记）。Body Pin：该节点文件头 `body_edited: true` 或 `<!-- moss:pin -->` 围住改过的段。2a 最低要求：人改过的 Body **整文件**视为钉住。

### 7.5 跨书 slug

默认同 slug 合并。`sources[]` 用 `source_id` + `node_id` 区分书。pack 可要求前缀；core 不自动加。

---

## 8. Outline 与 Body

见 [ADR 0002](adr/0002-compile-reads-body.md)。Compile 读 Body，不直接读 Source 字节。

### 8.1 `outline.md`

人能读的目录，不是 Page。2a 手改 = Recut。

```markdown
# Goodfellow et al. — Deep Learning

- [p001-010](nodes/p001-010.md) <!-- pages=1-10 -->
- [p011-020](nodes/p011-020.md) <!-- pages=11-20 -->
```

运行时解析为 `OutlineNode[]`。合并两行 = Recut：拼接对应 `nodes/*.md`，写成新文件，改这两行。

### 8.2 节点 Body

无 skill PDF / 页窗 **必须**物化文件，`OutlineNode.extract_path` 必填且存在：

```
sources/extracted/<sourceId>/
  outline.md
  nodes/p001-010.md          # 该窗全文 + 每页 <!-- moss:anchor page=N -->
  nodes/p011-020.md
```

- fallback：`\f` 优先切页；否则按 `numpages` 均分 `pdf-parse` 文本；缺失则整篇一页。
- 默认每 10 物理页一个节点。
- `runIngest.source` = 该 Body 文件。`FileSourceAdapter` 只能读这一份。

**必须改的 extract 写链路**（与 v0.5 §8 相同范围，目标改为 outline + nodes）：

`output-policy.ts`、`cleanup-artifacts.ts`、`extract-tools.ts`、`resolve-output.ts`、`extract-runner.ts`、`extract-cache.ts`、`fallback-extract.ts`、`infer-extract-kind.ts`。

目录存在且有 `outline.md` 或 `nodes/` 或 `text.md` 视为已抽取。finalize hash = `sha256(outline.md + sorted nodes/*.md)`。人改过的节点文件不参与「自动刷新覆盖」。

### 8.3 短文

一个根节点 + 一份正文（`text.md` 或单文件 `.md`）。看起来像今天，模型仍是「一节点一份 Body」。

---

## 9. 查询

```
get_structure({ target, node_id?, depth? })
get_span({ target, node_id? | pages? | lines? | t_ms?, include_assets? })
read_asset({ target, asset_id, mode?: 'caption' | 'text' | 'path' })
```

**target：** 先当 Page 路径（`isWikiPagePath`）；否则 `sourceId`；再否则 `extracted/<id>` 目录名。歧义 → 报错并列候选。

Query 先搜 Page。需要核对出处时读 **一个** Span。禁止把整份 Outline 灌进对话。

`get_page_structure` / `read_page({ lines })` 保留为 Page 别名。

多节点 Compile：`source` 必须是节点 Body 文件。PR 同步 `QUERY_TOOL_NAMES`、`READ_TOOL_NAMES`、`capabilities.ts`。

`search.strategy` 是唯一检索配置键。hybrid 只索引 Page + 大纲节点的 title/summary。

validate：1 节点 = 今日整源 validate。N 节点：acquire 后对 Body 做启发式，不再每节点跑全书 validate。

---

## 10. 长文档、多模态、data-catalog

### 10.1 大纲怎么来

flash（默认无 LLM）：layout/TOC → ATX 标题 → 页窗（每 10 物理页）。dataset：JSON 键或二级标题 = 表节点，**不要**把列切页窗。

### 10.2 优先级

| 级 | 内容 |
|----|------|
| 2a | MD；PDF 页窗；wiki glob；`runCompile`；查询可读一个 Span；status 打大纲；CAS；crawl=N Source；散图 → 1 Page；Pin 字段 |
| 2b | NL Revise + NL Recut；Docling/MinerU；catalog 现场连接 skill |
| 更后 | EPUB/OCR/音频；ColPali；视频 |
| 不做 | `read` 命令；Book Agent；Dataplex Bridge；默认云 PDF |

Vision：`compile.images.vision_model: null`。开时只发缺 caption 的单张资产。

data-catalog：**同一条 Ingest**。Source = schema 快照文件；大纲节点 = 表；**写出**现有 `data/tables/*.md` + metrics/joins。表是 Page，不是「和章一样只当读窗口」。`# Schema` 保留。现场连 BQ 是 2b skill。

---

## 11. 类型与算法

```typescript
// packages/core/src/compile/types.ts

export type SpanStatus = 'pending' | 'complete' | 'failed' | 'skipped';
export type CompileStatus =
  | 'pending' | 'acquiring' | 'structuring' | 'planning'
  | 'compiling' | 'complete' | 'failed' | 'budget';

export interface SourceRecord {
  id: string;                 // sha256:<hex>
  locators: string[];
  raw_path?: string;
  content_hash: string;
}

export interface SourceAsset {
  id: string;
  kind: 'figure' | 'table' | 'equation' | 'page_image' | 'audio' | 'video' | 'other';
  path: string;
  caption?: string;
  latex?: string;
  page?: number;
  sha256: string;
}

export interface OutlineAnchor {
  physical_page?: number;
  print_page?: string;
  line?: number;
  t_ms?: number;
  block_id?: string;
}

export interface OutlineNode {
  node_id: string;
  title: string;
  kind: 'root' | 'section' | 'pages' | 'table' | 'figure';
  start: OutlineAnchor;
  end: OutlineAnchor;
  extract_path: string;
  summary?: string;
  asset_ids?: string[];
  children: OutlineNode[];
}

export interface Span {
  source_id: string;
  span_id: string;            // = node_id
  node_id: string;
  title: string;
  path: string;               // Body 文件
  physical_pages?: { start: number; end: number };
  print_pages?: { start: string; end: string };
}

export interface CompileState {
  source_id: string;
  status: CompileStatus;
  draft_branch: string | null;
  tokens_used: number;
  spans: Array<{
    span_id: string;
    title: string;
    status: SpanStatus;
    last_error?: string;
  }>;
}

export interface CompileReport {
  sourceId: string | 'all' | 'crawl';
  phasesRun: CompilePhase[];
  spansTotal: number;
  spansComplete: number;
  spansFailed: string[];
  draftBranch?: string;
  tokensUsed?: number;
  results: Array<{
    spanId: string;
    status: 'complete' | 'incomplete' | 'rejected' | 'skipped' | 'error';
    affects?: string[];
  }>;
  status?: 'complete' | 'incomplete' | 'rejected' | 'error';
  text?: string;
  affects?: string[];
}
```

### `resolveSpan`

输入：`vaultRoot`、`Span` 或 `{ source_id, node_id? | pages? | lines? | t_ms? }`、`maxChars`（默认 32_768）。

优先级：`node_id` → `pages` → `lines` → `t_ms`。

1. 载入该 Source 的 `outline.md`。
2. `node_id`：读 `extract_path`。
3. `pages`：扫 `<!-- moss:anchor page=N -->`；否则该节点全文 + `truncated`。
4. 文本 > maxChars 则切尾，`truncated=true`。
5. `include_assets`：范围内资产的 caption + 相对路径，无字节。
6. 缺文件 / 越界：不抛；已有文本 + `truncated=true`。

### rebuild（`source==='all'`）

- **串行** Source，一把 write lock。
- **外层一条** draft：`rebuild-YYYYMMDD-HHMMSS`。每源 `noDraft: true`。
- 每源独立 `CompileState`。
- CLI 默认 `reset: true`。reset 清 wiki（preserve `sources/`）并删除 `*.state.json`。`reset`+`resume` → `INVALID_ARGUMENT`。
- 该源所有目标节点 complete 则跳过。
- 部分失败：`PARTIAL_FAILURE`。

---

## 12. 接口与配置

### 12.1 `runCompile`

```typescript
export type CompilePhase = 'auto' | 'acquire' | 'structure' | 'plan' | 'compile' | 'finalize';

export interface CompileOptions {
  vaultRoot: string;
  source: string | 'all';
  phase?: CompilePhase;
  resume?: boolean;
  retryFailed?: boolean;
  stopOnError?: boolean;
  spans?: string;             // "3-5" = 节点 3、4、5 三步
  maxSpans?: number;
  maxTokens?: number;
  force?: boolean;
  reset?: boolean;
  noCache?: boolean;
  noDraft?: boolean;
  model?: ModelSpec;
  abortSignal?: AbortSignal;
}

export function runCompile(opts: CompileOptions): Promise<CompileReport>;
```

暴露 `runIngestUnlocked` 给编排器。

### 12.2 编排器如何调 `runIngest`

```typescript
// 多节点
await runIngest({
  vaultRoot,
  source: span.path,          // 节点 Body，不是 Source 根
  kind: 'file',
  noExtract: true,
  noDraft: true,
  skipValidate: true,
  skipTuning: true,
  qualityOverlay: overlay,
  compileContext: { sourceId, spanId: span.span_id, nodeId: span.node_id, span },
  maxSteps: config.compile.ingest.max_steps,
  abortSignal,
});

// 单节点外壳：不传 compileContext
await runIngest({
  vaultRoot,
  source: fileOrTextMd,
  kind: 'file',
  noExtract: extractAlreadyFresh,
});
```

### 12.3 配置

```yaml
compile:
  extract: { max_pages: 500, ocr: auto }
  ingest:
    skip_tuning: after_first
    max_steps: 80
    max_span_chars: 40000
    max_spans: null
    max_tokens: null
    structure_stop_pages: 40
    page_window: 10
  images: { vision_model: null, max_describe: 20 }
  index: { mode: auto }
assets:
  max_bytes_per_file: 8388608
  gitignore_binaries: true
```

`BUDGET_EXCEEDED` → CLI `USER_ERROR`。部分失败 → `PARTIAL_FAILURE`（8）。

---

## 13. 安全、成本、风险、回滚

| 威胁 | 缓解 |
|------|------|
| 整书上云 | 默认本地；VL 只发单资产 |
| 提示注入 | `wrapUserContent` |
| 路径穿越 | `path-safety`；`read_asset` 只返相对路径 |
| clone 断图 | caption / GFM 是 git 真相 |

成本：400 页 extract 5–25 min，Compile 1.5–4 h。大 PDF 默认先 structure。

| 风险 | 缓解 |
|------|------|
| 无 skill 页窗质量差 | 默认停在 structure；layout skill 是 2b 教材前提 |
| 大纲切错 | 手改 `outline.md`；`--spans` |
| 再 structure 盖掉校对 | Body Pin + Void |
| 再 Compile 盖掉人改的 Page | Page Pin |
| 范围变回 RAG | Query 最多一个 Span；对照 §14 |

**回滚一本失败的书：** `reject` draft；可选删 `extracted/<id>/` 与 `compile/<id>.*`；CAS **默认留**。不改其它 Source。

---

## 14. 范围与否决

**2a 做：** CAS Source；`outline.md` + 节点 Body；wiki 只扫 Page；一条 Ingest 覆盖书/图/网页/表快照；页窗 PDF；crawl = 一批 Source；散图一篇 Page；Pin 字段就位。

**2a 不做：** NL Revise；NL Recut；Docling/MinerU 必装；现场连库；音频。

**永不做（除非另开一轮）：** `mossbase read`；Book/Vision Agent；`type: Work` 进 core；每书一 pack；Dataplex Bridge；一章一 Page；ColPali-first。

---

## 15. 关键决策

1. 两大名词：Source、Page。Outline / Body 是 Source 的面。
2. 身份是 hash。[ADR 0001](adr/0001-content-addressed-source.md)
3. Compile 读 Body。[ADR 0002](adr/0002-compile-reads-body.md)
4. Span = 一个大纲节点。`--spans 3-5` 是三步。
5. Recut 改树（合并则拼接 Body）。Void 作废 Body 再抽。改正文不是 Recut。
6. 不新增 `read`。入口仍是 `ingest` / `runCompile`。
7. 写出物由 pack 定：章 → 概念页；表 → Table 页；文内图 → 0；散图 → 1。
8. `isWikiPagePath` + `write_page` deny `sources/**`。`index.md` / Redirect 不是 Page。
9. 无 skill PDF = 页窗 10 页；`>40` 默认停 structure。
10. crawl = N 个 Source，一条 crawl draft。
11. 整次 Ingest 一把 write lock。Query 无锁。Revise / lint --fix 互斥。
12. 单节点外壳不走 §5。rebuild 一条 `rebuild-*` draft。
13. Page Pin 与 Body Pin。2a 留字段并遵守；NL Revise 在 2b。
14. 入口 Topic 可选，是普通 Page，不是书。
15. 2a 改大纲/Body = 当前分支改文件。

---

## 16. 实施切片

映射到 [phase-2-plan.md](phase-2-plan.md) M12–M15。**不要**创建 `packages/core/src/works/`。

| PR | 里程碑 | 内容 |
|----|--------|------|
| 1 | M12 | 类型 + `compile` 配置 + `BUDGET_EXCEEDED` |
| 2 | M12 | CAS 双读 + Source id=hash + `locators[]` |
| 3 | M12 | extract 写链路 → `outline.md` + `nodes/*.md` |
| 4 | M12 | `isWikiPagePath`；`index.md` / Redirect 除外；`write_page` deny |
| 5 | M13 | flash 大纲（页窗 10）+ 大文件停 structure |
| 6 | M13 | outline → `Span[]`；Recut 拼接 / Void 删文件的小函数 |
| 7 | M13 | `runCompile`；rebuild 委托；`runIngestUnlocked` |
| 8 | M13 | `compileContext`；禁无界 `read_source` / 节点内 `git_commit`；Pin 不覆盖 |
| 9 | M14 | `get_structure` / `get_span` / `read_asset` + capabilities |
| 10 | M14 | CLI flags + `status` 打大纲 |
| 11 | M14 | MCP job = CompileReport；Shell + Web 改 `runCompile` |
| 12 | M15 | crawl = 一批 Source（breaking） |
| 13 | M15 | 散图 → 1 Source → 1 Page |
| 14 | M15 | 10 章 / 页窗 PDF e2e + **CLI 单节点黄金测试** |
| 15 | M15 | 文档：取代 serial-read 字面；CHANGELOG |

验收：§2.1 单节点「不许变」对同一短 md 经 **CLI** 为绿。多节点：每个 Span 有独立 `nodes/p*.md`，agent 读不到其它窗。不依赖 Python。

---

## 17. 参考文献

[CONTEXT.md](../CONTEXT.md) · [phase-2-plan.md](phase-2-plan.md) · [product-design.md](product-design.md) · [okf-spec.md](okf-spec.md) · [serial-read-design.md](serial-read-design.md) · [longform-multimodal-design.md](longform-multimodal-design.md)

[OKF v0.2](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md) · [PageIndex](https://github.com/VectifyAI/PageIndex) · [Docling](https://github.com/docling-project/docling)
