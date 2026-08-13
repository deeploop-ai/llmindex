# Mossbase 产品与架构：Resource → View → Page

> **状态：** 📝 设计稿 v0.3 — **待评审，实现未开始**  
> **日期：** 2026-08-13  
> **定位：** 产品设计 + 架构规格。评审通过并改写 [`phase-2-plan.md`](phase-2-plan.md) 之前，**不要按本文开工**。  
> **取代关系：** 本文是长文本 / 多模态与编译管道的**候选 SSOT**。  
> - [`product-design.md`](product-design.md) v0.2 仍描述 Phase 1 产品内核；§6.8 Read、§9 Phase 2a 以本文为准。  
> - [`serial-read-design.md`](serial-read-design.md)、[`longform-multimodal-design.md`](longform-multimodal-design.md) 为推导过程，实现不跟它们。  
> **代码基准：** Extract skills、OPT-14（`get_page_structure` + `read_page({ lines })`）已落地；`packages/core/src/works/` 不存在。

---

## 目录

1. [产品命题](#1-产品命题)
2. [三个名词](#2-三个名词)
3. [用户能看见什么](#3-用户能看见什么)
4. [核心操作](#4-核心操作)
5. [编译管道](#5-编译管道)
6. [磁盘与 OKF](#6-磁盘与-okf)
7. [查询](#7-查询)
8. [长文档与多模态](#8-长文档与多模态)
9. [接口与配置](#9-接口与配置)
10. [安全、成本、可观测](#10-安全成本可观测)
11. [范围](#11-范围)
12. [关键决策](#12-关键决策)
13. [实施切片](#13-实施切片)
14. [开放问题](#14-开放问题)
15. [参考文献](#15-参考文献)

---

## 1. 产品命题

Mossbase 是 **Agent 知识编译运行时**。文件系统就是知识库。Agent 把不可变证据编译成可交叉引用、可溯源、可 lint 的 OKF 页。

一句话：

> 不要在每次提问时从原件重新发现知识。编译一次，保持新鲜，随时可引用。

这不是 RAG，也不是第 8 种命令。网页、教材、图片、音频、系列文章是**同一种变换的不同输入**。

| 我们是 | 我们不是 |
|--------|----------|
| 把证据编译成断言 | 向量库 / NotebookLM / 文档聊天 |
| OKF wiki + 本地优先 | GCP Knowledge Catalog 的开源替代 |
| 一条 `ingest` 管道 | 书、图、crawl 各走一条旁路 |
| Agent 维护、人审批 | 又一个 Book Agent / Vision Agent |

**北极星（沿用 phase-2-plan）：** 7 天内发生第二次主动 `ingest` 的用户占比。读得进一本教材、一张图、一组文章，都应表现为再一次 `ingest`，而不是学会新动词。

---

## 2. 三个名词

运行时只承认：

```
Resource  ──acquire──►  View  ──compile spans──►  Page
不可变证据              派生投影 + 大纲              OKF 断言
```

| | **Resource** | **View** | **Page** |
|--|--------------|----------|----------|
| 是什么 | 原件：PDF、URL、png、wav、仓库 | 文本 + 版式 + 资产 + **大纲** | 带 `type`/`title`/`description` 的 wiki 页 |
| 变吗 | 否（内容寻址） | 源变则重建 | 跨次 ingest **augment** |
| 是 OKF 吗 | 否 | 否 | **是** |
| 路径 | `sources/raw/sha256/…` | `sources/extracted/<id>/` + `.mossbase/compile/<id>.tree.json` | `topics/` 等 pack 目录 |
| 今日退化 | 一个 URI | 一个 `extracted.md` | 一次 ingest 写下的几页 |

**Span** 不是第四个名词，是 `View.outline` 上的有界窗口（一章、一页窗、一张图、一段转写）。`runIngest` 每次读一个 Span，更新若干 Page。

旧设计里的专名全部降为别名：

| 旧称 | 现称 |
|------|------|
| 原件 / raw | Resource |
| SourceBundle / 源包 / Artifact | View |
| StructureTree | `View.outline` |
| CompilationUnit / 章 / 页窗 | Span |
| 概念 / 门户 / 章摘要 | Page |
| `type: Work` / `Chapter` / WorkKind | schema-pack **可选词表**，core 不分支 |

网页、书、图、音频的差别只有一件事：**这个 View 的大纲上有几个 Span**。

| 输入 | Resource | outline | Span 数 |
|------|----------|---------|---------|
| 网页 / 短 PDF / 一张图 | 1 | 1 个根 | 1 |
| 教材（有 layout skill） | 1 个 PDF | 章/节 + 图/表 | N |
| 教材（无 skill） | 1 个 PDF | 物理页窗 | N |
| crawl | N 个 URL | 每页一节点 | N |
| 音频 | 1 | 整段或 cue | 1 或 N |
| 数据集 / dbt 工程 | 一份 schema 快照 | 每表 / 每 model 一节点 | N |
| 单表文档 | 1 | 1 个根 | 1 |

1 个 Span 必须是 N 个 Span 的精确特例：今日 `mossbase ingest ./article.md` 的行为不得改变。

---

## 3. 用户能看见什么

### 3.1 读进一本教材

```bash
mossbase ingest ./Deep-Learning.pdf
mossbase ingest ./Deep-Learning.pdf --phase structure   # 只建大纲，先看树
mossbase ingest ./Deep-Learning.pdf --spans 3-5 --resume
mossbase query "第 6 章那张训练循环图说了什么"
```

用户感知：

1. 原 PDF 进 vault，不进 git（默认）。
2. 抽出可读投影 + 一棵大纲（章/节/页；无 skill 时是页窗）。
3. 按 Span 编译：概念页被创建或 **augment**，出处指向原 PDF 页码。
4. 编译到一半也能问「书里第 3 章在哪」——查的是 View.outline，不是尚未写完的 wiki。
5. 中断后续跑。超预算停在下一 Span 之前。

### 3.2 读进一张图 / 一段音频

```bash
mossbase ingest ./architecture.png
mossbase ingest ./lecture.mp3
```

同一条命令。图是 1 个 Span 的 View（像素在 View.assets，知识写在引用它的 Page 上）。音频是转写 + `cues.json`。默认不把整书或整段音视频送上云。

### 3.3 查询

```bash
mossbase query "backprop 和书上第 214 页是什么关系"
```

先走已编译的 Page（概念图），需要原文时再按大纲拉 Span。回答同时引用 wiki 路径和 Resource 的页/资产。没有「书模式」开关。

### 3.4 不出现的东西

- 没有 `mossbase read`
- 没有「先把书拆成一章一个 wiki 页」
- 没有每张图一篇知识页
- 没有为读书换 schema pack

---

## 4. 核心操作

Phase 1 的七种操作保留。**不增加第 8 种。**

| 操作 | 产品含义 | 实现 |
|------|----------|------|
| **ingest** | 加入 Resource，编译进 Page | `runCompile`（1 或 N 个 Span） |
| **query** | 问已编译知识，可下钻原文 | `runQuery` + `get_structure` / `get_span` |
| **lint** | 健康检查；`sources/` 不是 Page | 随 `isWikiPagePath` |
| **extract** | 只做 acquire（Resource → View） | 现有 `runExtract`，输出升级为 View |
| **rebuild** | 对全部 Resource 再编译 | `runCompile({ source: 'all' })` |
| **approve / reject** | 合并或丢弃 draft | 不变 |
| **status** | 含各 Resource 的 Span 进度 | 读 `.mossbase/compile/*.state.json` |

MCP：扩展现有 `run_ingest`（`phase` / `spans` / `resume`），不新增 `run_read`。Query 无写锁。

---

## 5. 编译管道

```mermaid
flowchart LR
  R[Resource] --> A[acquire<br/>runExtract]
  A --> V[View]
  V --> O[structure<br/>outline]
  O --> P[plan<br/>runTuningPass]
  P --> C[compile<br/>runIngest × Span]
  C --> F[finalize<br/>regenerateIndexes]
  F --> Pg[Pages]
  V --> Q[query]
  Pg --> Q
```

| 阶段 | Runner | LLM | 失败 |
|------|--------|-----|------|
| acquire | `runExtract` | skill 可选 | 硬失败则停；`needs_manual_review` 可继续 |
| structure | `buildOutline`（无 agent） | 默认否 | 无 TOC → heading → 页窗 |
| plan | 现有 `runTuningPass` | 每 Resource 一次 | 可 skip；1 Span 时 = 今日 tuning |
| compile | 现有 `runIngest` × Span | 是 | Span 失败隔离 |
| finalize | 现有 `regenerateIndexes` | 否 | 不挡已完成 Span |

`runCompile` 是**唯一编排器**：持 `withVaultLock`，**禁止**外层 `runInMutation`。每个 Span 用 `runIngest` 自带的 mutation；commit 之后再写 `complete`。今日 `runRebuild` 全书一个 mutation 是要拆的债。

**写契约：**

| 可以 | 不可以 |
|------|--------|
| augment 已有 Page（同 slug） | `write_page` 任何 `sources/**` 或 `.mossbase/**` |
| 确认无近重复后新建 Page | 把 View 投影全文贴进 wiki |
| 概念正文引用图：`![](…/assets/fig.png)`，`sources[].resource` 指 **Resource** | 为每张图建 Page |
| | 把 outline 物化成目录 Page |

core **不为书开分支**。需要 `type: Chapter` 摘要时，由 pack 的 `instructions.md` / overlay 决定，runtime 不 `if (spans>1)`。

---

## 6. 磁盘与 OKF

### 6.1 布局

```
vault/
├── sources/
│   ├── manifest.yaml                 # Resource 注册表
│   ├── raw/sha256/ab/cd/<hash>.pdf   # Resource 字节；默认 gitignore
│   └── extracted/<id>/               # View
│       ├── bundle.yaml
│       ├── text.md / chapters/*.md   # 投影，无 type，禁止 write_page
│       ├── layout.json               # 可分片；默认 gitignore
│       ├── assets/fig-3-2.png
│       ├── assets/fig-3-2.caption.md # sidecar，不是 Page
│       └── cues.json
├── topics/backpropagation.md         # Page
├── topics/<id>-synthesis.md          # 可选综合 Page（pack 约定）
├── index.md / log.md                 # 保留文件
└── .mossbase/compile/<id>.{tree,state,overlay}.*
```

### 6.2 Page 身份（OKF 兼容性修复）

上游 OKF：非保留名 `.md` 必须有 `type`。今日 `listPages` / `search_kb` / lint / graph / `regenerateIndexes` 把 `sources/**/*.md` 当 wiki，短文能忍，书会让整库不再 conformant。

```typescript
// packages/core/src/okf/wiki-glob.ts
export function isWikiPagePath(vaultRelativePath: string): boolean;
// deny: sources/、node_modules/；reserved: index.md / log.md
// 用于 listPages、searchKb、lint、graph、regenerateIndexes
```

`SearchKbOptions.includeSources` 是逃生舱。这是 **breaking**：依赖 grep 提取物的 vault 需显式打开。`.mossbase/` 因 `dot: false` 本就不可见。

### 6.3 Extract 必须先允许 View

今日 `output-policy.ts` / `cleanup-artifacts.ts` 只留 `*.md` / `*.url.txt`，会删掉 `layout.json` 和 png。在改 allow-list 之前，任何「skill 写版式」都是假的。

允许：`**/*.md`、`**/*.url.txt`、`**/bundle.yaml`、`**/layout.json`、`**/layout/*.json`、`**/cues.json`、`**/assets/*.{png,jpg,jpeg,webp,gif,tiff,html,tex}`。

`outputPath` 可以是目录。cache heal **禁止**对目录 `readFileSync`；读 `text.md` 或 `chapters/*.md`。

无 skill 的 PDF：`fallback-extract.ts` 按 `\f` 或 `numpages` 写成页窗 View + `needs_manual_review`。无 skill 的 EPUB/音频与今日一样：`EXTRACT_ERROR`。

### 6.4 与 OKF 的关系

Page 是 OKF 概念。Resource / View 不是。`sources[].resource` 指向原件（靠向 OKF v0.2），键仍用 `source_id`（`mergeAugmentSources` 只认它）。每 Span：`source_id = {resourceId}-u{spanId}`。

生态（pi-llm-wiki、book-to-okf、OpenKB、OKFy）的共识：源不是概念；图没有官方模型；拆书按知识对象 augment，不要一章一概念。本文站这一侧。详见推导稿 [`longform-multimodal-design.md`](longform-multimodal-design.md) §5。

---

## 7. 查询

Page 和 View 都有大纲。工具只有一套：

```
get_structure({ target, node_id?, depth? })
get_span({ target, node_id? | pages? | lines? | t_ms?, include_assets? })
read_asset({ target, asset_id, mode?: 'caption' | 'text' | 'path' })
```

`target` = wiki 路径或 Resource id。今日 `get_page_structure` / `read_page({ lines })` 是 Page 别名。`read_asset` 只返回 vault-relative 路径。

工作流：`read_index` → 点名源/章/页/图则 `get_structure(resource)` → 否则 `search_kb`（只扫 Page）→ 概念用 Page 别名 → 原文用 `get_span`。多跳优先 wiki 链接。

配置键是已有的 `search.strategy`（纠正 phase-2-plan 的 `search.mode`）。hybrid 只索引 Page + outline 的 title/summary，不索引章投影全文。

---

## 8. 长文档与多模态

二者不是两个功能。教材 PDF 同时是长文和多模态，因为它们共享同一个 View。

### 8.1 大纲怎么来

优先级（flash，默认无 LLM）：

1. View 里已有 layout/TOC
2. 投影 Markdown 的 ATX 标题
3. 物理页窗（每 N 页，默认 10）

deep（可选）：抽样页 + TOC 校验 + 节点摘要，走 `wrapUserContent`。

### 8.2 优先级

| 级 | 内容 |
|----|------|
| **P0-core** | MD / 已拆文件；PDF 页窗 fallback；wiki glob；`runCompile` 接到 ingest/rebuild；StructuredDoc 工具 |
| **P0-skill** | Docling/MinerU → layout 映射 + fixture；此时才有章号/印刷页/fig 引用 |
| **P0-core** | 散图 = 1 个 Span 的 View（扩 `FileSourceAdapter`） |
| **P1** | EPUB skill、OCR、音频转写（无 skill → `EXTRACT_ERROR`） |
| **P2** | ColPali、版次 `supersedes`、视频关键帧 |
| **不做** | Audio Overview、实时语音、手写批改、默认云 PDF |

Vision：`compile.images.vision_model` 默认 `null`（刻意覆盖 phase-2-plan M15.1.5）。开时只描述缺 caption 的单张资产，禁止上传整本 Resource。

二进制默认 gitignore。进 git 的是：投影 md、caption/GFM/tex、outline、manifest、Pages。不强制 LFS。

### 8.3 数据资产（data-catalog）走同一套

**能融入，而且比教材更贴 OKF 原意。** 官方 OKF sample（GA4、Stack Overflow、Bitcoin）就是「一个数据资产 = 一篇概念，`resource` 指表 URI」。Mossbase 的 `data-catalog` pack 已经在写这种 Page（`type: BigQuery Table` / `Metric`，`# Schema` 不可缩）。缺的只是把「schema 快照」做成 View，而不是另开一条 catalog 管道。

| | 教材 PDF | 数据集 / dbt |
|--|----------|----------------|
| **Resource** | 文件字节 | **不可变快照**：INFORMATION_SCHEMA dump、dbt `manifest.json`、或文档站；活表 URI 记在 `resource`，默认不把线上表当可变原件 |
| **View** | 正文 + layout + 图 | schema IR：库 → 表 → 列 / 分区 / FK；确定性，尽量无 LLM |
| **outline** | 章 / 节 / 页窗 | 每张表（或每个 dbt model）一个节点 |
| **Span** | 一章 | **一张表** |
| **Page** | `Topic` 概念 | 已有约定：`data/tables/<name>.md`、`references/metrics/`、`references/joins/` |

compile 规则与书相同：Span 是读窗口；agent **只写 Page**。差别是 pack overlay，不是 runner：

- 表 Page **保留** `# Schema` 字段表（overlay 已写：never shrink）。这不是「把 View 贴进 wiki」，而是把结构化投影编译成可引用的断言，并补用法、坑、指标链接。
- 指标 / join 是跨表编译产物，和书里跨章 augment 同一 slug 同构。
- 1 张表 = 1 Span = 今日 ingest 一篇表文档。一个 dataset 快照 = N Span，和一本教材相同。

**不要硬套的：**

- 不要把列切成页窗（10 列一块）。
- 不要为 catalog 发明 `type: Work`。需要「这个 dataset」入口时，pack 写一篇普通 Page（`type: Dataset` 即可）。
- **不要把 Dataplex / mdcode / `catalog.yaml` 同步塞进这条管道。** 那是 product-design 的 Catalog Snapshot 轨道，phase-2-plan 已标非目标。RVP 覆盖的是 **vault 里的 data-catalog pack**，不是 GCP 控制面。

**Acquire（P1/P2，不挡文档 P0）：** 官方 skill 把 `bq ls` / INFORMATION_SCHEMA / dbt manifest 写成 View（`schema.json` + 每表一段投影）。无 skill 时，人丢一份 schema markdown / JSON 进来，flash 按二级标题或 JSON 键拆 Span。活连接器仍按 phase-2-plan 不做。

**查询：** `get_structure` 看 dataset 大纲（有哪些表）；`get_span` 拉一张表的 schema 投影；Page 侧走现有表/指标文档。`resource` 指向 `bigquery://project.dataset.table`（或快照路径），与书指向 PDF 同一字段。

---

## 9. 接口与配置

### 9.1 `runCompile`

```typescript
// packages/core/src/engine/compile-runner.ts
export type CompilePhase = 'auto' | 'acquire' | 'structure' | 'plan' | 'compile' | 'finalize';

export interface CompileOptions {
  vaultRoot: string;
  source: string | 'all';
  phase?: CompilePhase;
  resume?: boolean;
  retryFailed?: boolean;
  stopOnError?: boolean;
  spans?: string;            // "3-5" | "03,07"
  maxSpans?: number;
  maxTokens?: number;
  keepLayout?: boolean;
  reset?: boolean;           // 仅 source==='all'
  model?: ModelSpec;
  abortSignal?: AbortSignal;
}

export function runCompile(opts: CompileOptions): Promise<CompileReport>;
```

CLI `mossbase ingest` 调 `runCompile`。`runRebuild` 调 `runCompile({ source: 'all', reset })`。

### 9.2 `IngestRunOptions` 增量

```typescript
compileContext?: {
  resourceId: string;
  spanId: string;
  nodeId: string;
  span: ViewSpan;
};
maxSteps?: number;
```

有 `compileContext` 时禁止 `readAllSourceText` 灌全书，改为 `resolveSpan`（截断到 `max_span_chars`）。

### 9.3 配置（`vault-config.ts`）

```yaml
# .mossbase/config.yaml
compile:
  extract:
    max_pages: 500
    ocr: auto          # auto | always | never
    keep_layout: false
  ingest:
    skip_tuning: after_first
    max_steps: 80
    max_span_chars: 40000
    max_spans: null
    max_tokens: null
  images:
    vision_model: null
    max_describe: 20
  index:
    mode: auto         # flash | deep | auto
assets:
  max_bytes_per_file: 8388608
  max_page_images: 0
  gitignore_binaries: true
```

错误：超预算用新 `ErrorCode` `BUDGET_EXCEEDED`（CLI → `USER_ERROR`）。部分 Span 失败用已有退出码 `PARTIAL_FAILURE`（8），不是 core error。

---

## 10. 安全、成本、可观测

| 威胁 | 缓解 |
|------|------|
| 整书上云 | 默认本地；云 VL 只发单张资产；CLI 先打印清单 |
| 源内提示注入 | `wrapUserContent` 覆盖 structure deep 与 ingest |
| 路径穿越 / MCP 泄绝对路径 | `path-safety`；`read_asset` 只返 vault-relative |
| 巨型 layout 进 prompt | 工具只回 Span 文本 + caption |
| clone 后断图 | caption / GFM / LaTeX 是 git 真相 |

400 页教材量级：本地 extract 5–25 分钟；ingest 1.5–4 小时可 resume；约 1.6–4M tokens。开关：`--phase structure`、`--spans`、`max_pages` / `max_tokens`。

日志：每阶段一行，每 Span 一行。进度在 `CompileState`。Query 观察项：已编译 vault、flash 模型、下钻 ≤ 3 次时 p95 < 30s（不作 2a 退出门槛）。

---

## 11. 范围

**做**

- 抬升 Extract → 完整 View；wiki 只扫 Page
- 一条 `ingest` / `rebuild` 管道覆盖书、图、网页、音频、**以及 data-catalog 的表/指标**（dataset 快照 = N 个表 Span）
- 查询能指回章/节/页/资产（有 layout skill 时）；无 skill 时指回物理页窗
- 默认本地优先

**不做**

- 第 8 种操作 `read`、Book/Vision/Query Agent
- 把 Mossbase 做成 RAG / 向量产品 / NotebookLM
- 每书一个 schema pack；`type: Work` 进 core
- Phase 2a 强制 Docling / 向量库 / ColPali / GraphRAG
- 默认云 PDF（Adobe / LlamaParse / PageIndex Cloud）
- Dataplex / mdcode / `@mossbase/catalog-bridge`（控制面同步；不是 RVP）

---

## 12. 关键决策

1. **三个名词，一条管道。** 书/图/网页只差 Span 个数。
2. **不新增 `read`。** CLI/MCP 扩展 `ingest`。
3. **Span 是读窗口，只写 Page。** 跨 Span augment 同一 slug。
4. **View.outline 与 Page 并行。** 树回答「证据在哪」，Page 回答「我们相信什么」。
5. **`isWikiPagePath` 覆盖全部五处 wiki 表面。** 这是 OKF 兼容性修复。
6. **Extract allow-list 扩到 View 工件**，否则 bundle 会被删。
7. **无 skill PDF = 页窗 View + `needs_manual_review`**，不拒文件。
8. **`type: Work` / `Chapter` 退出 core。** 摘要页是 pack 政策。
9. **`sources[].resource` 指 Resource**，`source_id = {id}-u{span}`。
10. **不为每张图建 Page**；caption 留在 View。
11. **Vision 默认关**；确定性解析优先。
12. **`runCompile` 无外层 mutation**；MCP 按 Span 持锁；Query 无锁。
13. **配置键 `search.strategy`**，不是 `search.mode`。
14. **二进制默认 gitignore**，不强制 LFS。
15. **修订 phase-2-plan M12–M15**，不沿用 Works / `mossbase read` / M15 分叉。
16. **data-catalog 是同一管道上的 pack，不是第二条轨道。** 表 = Span；`# Schema` 保留是 overlay。Dataplex Bridge 仍在管道外。

---

## 13. 实施切片

顺序：类型 → View 合法化 → wiki glob → outline → `runCompile` → Span ingest → 查询工具 → 扩展 ingest/rebuild → skill/fixture。

| PR | 内容 |
|----|------|
| 1 | `Resource` / `View` / `Span` / `CompileState` 类型；`BUDGET_EXCEEDED`；`compile` 配置 |
| 2 | View 落盘 + hashed Resource（沿用 `archive-original`） |
| 3 | Extract allow-list + `fallback-extract` 页窗 + cache heal（禁止 `readFileSync` 目录） |
| 4 | `isWikiPagePath`（可与 1–3 并行） |
| 5 | flash outline（MD heading + 页窗） |
| 6 | outline → Span[] |
| 7 | `runCompile`；`runRebuild` 委托给它；拆外层 mutation |
| 8 | tuning 读 outline（1 Span = 今日行为） |
| 9 | `compileContext` + `resolveSpan` + per-span `source_id` |
| 10 | `get_structure` / `get_span` / `read_asset`（保留 Page 别名） |
| 11 | CLI `ingest --phase --spans --resume` |
| 12 | MCP `run_ingest` 同字段；按 Span 持锁 |

随后：Docling fixture 映射（13）、散图扩 `source-file.ts`（14）、10 章 MD e2e（15）、EPUB/音频 skill 与文档替换（16–17）。

验收：1 Span 黄金测试与今日 `runIngest` 对同一短 md 行为一致。多 Span 不依赖 Python。

---

## 14. 开放问题

无阻塞 PR 1–12 的产品分叉。评审若推翻下列已拍板项，改第 12 节即可：

- Resource / View / Page 是否够用，还是仍要 Work 子系统
- 无 skill 的 PDF 是页窗还是拒绝
- 本文是否在通过后正式取代 `serial-read-design.md` 与 phase-2-plan M12–M15 字面

---

## 15. 参考文献

**内部：** [product-design.md](product-design.md) · [phase-2-plan.md](phase-2-plan.md) · [okf-spec.md](okf-spec.md) · [extraction-skills-design.md](extraction-skills-design.md) · [serial-read-design.md](serial-read-design.md) · [longform-multimodal-design.md](longform-multimodal-design.md)（推导与竞品长表） · [research/pageindex-analysis.md](research/pageindex-analysis.md) · [research/openkb-analysis.md](research/openkb-analysis.md)

**外部：** [OKF Spec v0.2](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md) · [pi-llm-wiki](https://github.com/zosmaai/pi-llm-wiki) · [book-to-okf](https://github.com/yzfly/awesome-okf/tree/main/skills/book-to-okf) · [OKFy](https://github.com/0dust/OKFy) · [PageIndex](https://github.com/VectifyAI/PageIndex) · [Docling](https://github.com/docling-project/docling)
