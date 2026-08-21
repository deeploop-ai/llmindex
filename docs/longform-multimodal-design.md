# 长文本与多模态：推导过程稿

> **状态：** 📝 过程稿 — 竞品与修订记录。名词以 [CONTEXT.md](../CONTEXT.md) 为准（不要再用 Resource/View；产物叫 Body，不叫 Extract）。  
> **请实现：** [product-architecture.md](product-architecture.md) v0.6。本文不是 SSOT。  
> **索引：** [DOC-STATUS.md](DOC-STATUS.md)

---

## 评审导读

本文供一次完整评审。不需要先读完竞品长文再下判断；建议按下面顺序，并在「请拍板」处留下意见。

### 建议阅读顺序

| 顺序 | 章节 | 审什么 |
|------|------|--------|
| 1 | **§1 概述（三名词）**、§8、§9 | 是否同意 Resource / View / Page 收拢一切 |
| 2 | §5 含 OKF 兼容与生态表 | 是否同意站 book-to-okf / pi-llm-wiki 一侧 |
| 3 | §3 目标 | 命题 |
| 4 | §6 wiki 身份、§7 Extract 契约 | 与活代码的硬约束；不过则管道是假的 |
| 5 | §10 / §11 | 长文本与多模态如何落到同一管道 |
| 6 | §18 / §22 | 决策与 PR；不再有 `read` 命令 |
| 7 | §4 竞品（可选） | 吸收/拒绝；数字均已标明「未复现」 |

§14 替代方案、§15 安全、§16 可观测性、§21 函数签名是配套完整性，可第二遍再看。

### 请重点拍板的命题

设计稿里这些已经写成决策，但都是产品分叉，评审可以推翻：

1. **三名词是否够：** Resource / View / Page 是否覆盖书、图、网页、音频，还是仍要 Work 子系统？
2. **`type: Work` / `type: Chapter` 是否退出 core：** v1.3 把它们降为 pack 可选词表，runtime 不特殊处理。
3. **无 skill 的 PDF：** View 退化为页窗，还是拒绝？
4. **本文是否取代 `serial-read-design.md`？**

### 本文刻意不开放的问题

`print_page` 用 string、图引用只用 Markdown、`search.strategy` 不用 `search.mode`、教材版次放 P2、View 投影不是 Page、core 不为书开 type 分支——已写死。

---

## 目录

1. [概述](#1-概述)
2. [背景与动机](#2-背景与动机)
3. [目标与非目标](#3-目标与非目标)
4. [竞品分析](#4-竞品分析)
5. [对现有 Mossbase 设计的批评](#5-对现有-mossbase-设计的批评)（含 [与 OKF 的兼容性](#与-okf-的兼容性)）
6. [Wiki 页身份](#6-wiki-页身份)
7. [Extract 输出契约](#7-extract-输出契约)
8. [统一管线](#8-统一管线)
9. [源包与 OKF 概念](#9-源包与-okf-概念)
10. [长文本：采集、索引、查询](#10-长文本采集索引查询)
11. [多模态](#11-多模态)
12. [API / 接口变更](#12-api--接口变更)
13. [数据模型变更](#13-数据模型变更)
14. [否决的替代方案](#14-否决的替代方案)
15. [安全与隐私](#15-安全与隐私)
16. [可观测性](#16-可观测性)
17. [发布与回滚](#17-发布与回滚)
18. [关键决策](#18-关键决策)
19. [风险](#19-风险)
20. [开放问题](#20-开放问题)
21. [实现者附录](#21-实现者附录)
22. [PR 计划](#22-pr-计划)
23. [参考文献](#23-参考文献)

---

## 1. 概述

Mossbase 只做一件事：**把不可变的证据编译成可引用的断言。** 长文档、多模态、网页、crawl 不是四种功能，而是同一种变换的不同输入。

运行时只承认三个名词：

```
Resource          View                         Page
不可变证据         派生的、可读的投影              OKF 断言（我们相信什么）
PDF / URL / png   文本 + 版式 + 资产 + 大纲       topics/*.md
wav / 仓库        永远有 outline（短则 1 节点）    标准 frontmatter
```

| | Resource | View | Page |
|--|----------|------|------|
| 变吗 | 否 | 源变则重建 | 跨次 ingest **augment** |
| 是 OKF 吗 | 否 | 否 | **是**（`type` + title + description） |
| 例子 | `sources/raw/sha256/…pdf` | `extracted/<id>/` + `tree.json` | `topics/backprop.md` |
| 今日退化 | 一个 URI | 一个 `extracted.md` | 一次 ingest 写下的几页 |

**一条管道：**

```
acquire     Resource → View          （今日 runExtract）
structure   View.outline             （今日隐式「整份文件」；书则是章/节/页/图）
plan        读 outline，不读全文      （今日 runTuningPass）
compile     对 outline 上每个 Span    （今日 runIngest，恰好 1 个 span）
            更新 Pages
finalize    regenerateIndexes        （今日已有）
```

编排器只有 `runCompile`。`runIngest` 仍是「根据一个 Span 更新 Pages 的 agent」。`runRebuild` = `runCompile({ resource: 'all' })`。

网页、教材、图、音频的差别只有 **View.outline 有几个 Span**：

| 输入 | Resource | View.outline | Span 数 |
|------|----------|--------------|---------|
| 网页 / 短 PDF / 一张图 | 1 | 1 个根 | 1 |
| 教材（有 layout skill） | 1 个 PDF | 章/节 + 图/表 | N |
| 教材（无 skill） | 1 个 PDF | 页窗 | N |
| crawl | N 个 URL | 每页一节点 | N |
| 音频 | 1 个 wav | 整段或 cue | 1 或 N |

**写什么：** Span 是读窗口。agent **只写 Page**。跨 Span 必须 augment 同一 slug。禁止把 View 里的章投影 `write_page` 进 wiki。禁止为每张图建 Page。图的知识写在引用它的 Page 上，`sources[].resource` 指回 Resource。

**不进 core 的：** `type: Work` / `type: Chapter` / `WorkKind`。那是 schema-pack 可选词表（book-to-okf 风格）。runtime 看见的只有 Page。多 Span 时 finalize 已有的 `index.md` 再生就够当门户；pack 若要 `chapters/06.md` 自己用 emphasis 写，core 不分支。

**查询：** Page 与 View 都有大纲，所以 `get_structure` / `get_span` 的 target 是「有大纲的东西」——wiki 路径或 resource id。这就是 OPT-14 的推广，不是第二条车道。

**Phase 2a：** 让 Extract 能产出完整 View（含 outline）、wiki glob 只扫 Page、`runCompile` 按 Span 循环并接到现有 `ingest`/`rebuild`。无 skill 的 PDF，View 退化为页窗。不新增命令。

---

## 2. 背景与动机

### 当前状态（以代码为准）

| 能力 | 代码位置 | 对长文/多模态的含义 |
|------|----------|-------------------|
| 单次 ingest | `packages/core/src/engine/ingest-runner.ts` `runIngest` | 预加载 file 源全文进 prompt；`max_steps` 默认 50；目标 5–15 页更新 |
| Extract | `packages/core/src/engine/extract-runner.ts` `runExtract` | 产出 `sources/extracted/<slug>.md` + `.meta.json`；skill 混合路由已落地 |
| PDF fallback | `packages/core/src/adapters/source-file.ts`、`skills/fallback-extract.ts` | `pdf-parse` 纯文本；无页码、无栏、无图表 |
| ExtractKind | `packages/core/src/skills/types.ts` | 已声明 `audio` / `video`，**无** `epub` / `image`。`layout-pdf` **不是** ExtractKind，只是 bundle/meta 上的品质标签。audio/video **无 fallback** |
| Extract 写契约 | `extraction/output-policy.ts`、`cleanup-artifacts.ts`、`tools/extract-tools.ts` | 只允许 `*.md` / `*.url.txt`；`.json` 在 `ARTIFACT_EXTENSIONS`；cleanup **删除** bundle 所需的 `layout.json` / 图 / `bundle.yaml` |
| Extract 缓存 | `skills/extract-cache.ts` | `output_path` 当文件；`existsSync` + 单文件 hash。目录 bundle 会判不新鲜或读爆 |
| ExtractMeta | `skills/types.ts` | 已有 `quality_status` / `quality_issues` / `pages[]` / `raw_path`；缺的是 bundle 目录契约，不是 meta 为空 |
| 支持扩展名 | `source-file.ts` `SUPPORTED_EXTENSIONS` | 仅 `.md` `.txt` `.pdf` |
| Raw 归档 | `skills/archive-original.ts` | 已把二进制拷到 `extraction.raw_dir`（默认 `sources/raw`），按 hash 去重；**无 git 策略、无页图、无资产索引** |
| 查询 | `engine/prompts/query.md` + `tools/page-tools.ts` | OPT-14 **已实现**：`get_page_structure` + `read_page({ lines })`；`search_kb` 仍是 vault 全文 substring |
| MCP | `packages/mcp/src/mcp-tools.ts` | `run_ingest` / `run_extract` / `run_query` / `run_lint`；job `type: 'ingest'` only |
| CLI | `apps/cli/src/commands/` | 无 `read`；无 image adapter |
| Works | `packages/core/src/works/` | **不存在** |
| vault-config | `config/vault-config.ts` | 无 `works` / `assets` / `multimodal` 段；`search.strategy` 仍是死配置（`search_kb` 固定 grep） |

### 痛点

1. **读不进**：一本教材既不能一次 ingest，也不能按原书结构导航。现有草案假设 extract 已产出干净带 `# Chapter` 的 Markdown，真实 PDF 做不到。
2. **信不过**：没有页码/图号/公式号的 provenance，`sources[].section: "Section 3"` 对教材是空话。
3. **查不准**：wiki 未编译完时查询只能 grep 提取文本；编译完后查询不知道「第 3 章那张架构图」。
4. **模态分裂**：M15 把图片当独立 `kind: image`；教材里的图、表、公式、扫描页与正文是同一对象。
5. **成本不可控**：无页数预算、无「只建结构不编译」、无「只编译第 3–5 章」。

---

## 3. 目标与非目标

### Goals

- 把网页 / 教材 / 图 / 音频 / crawl 收成 **Resource → View → Page**。长短差别是 `View.outline` 上 Span 的个数。
- **Phase 2a：** 抬升 Extract 契约、wiki glob、Structure/Unit、`runCompile` 接入现有 `mossbase ingest` 与 `rebuild`。**不**要求 Docling 才能合并主线。
- 图像、版式、表格、公式是源包上的投影；知识写在引用它们的概念页上，像素不进 OKF。
- 查询：wiki 与源包共用 StructuredDoc 工具，不新增 Work 专用车道。
- **对齐 OKF 生态分层**（pi-llm-wiki 源包 / book-to-okf 对象拆分 / OpenKB sidecar 树）。不把教材做成「一文件一概念」。
- 默认 **本地优先**：`compile.images.vision_model: null`。
- 接口落到现有 `runExtract` / `runIngest` / `runRebuild` 的签名增量，而不是平行 API。

### Non-Goals

- 不把 Mossbase 做成 RAG 框架、向量库产品或 NotebookLM 克隆。
- 不新增 Book Ingest Agent / Vision Agent / Book Query Agent。编排层无 LLM；执行层复用 Extract / Ingest / Query。
- 不以独立 schema pack（`library`）作为首要机制。
- 不在 Phase 2a 强制引入向量数据库、ColPali 索引、GraphRAG 社区检测。
- 不实现视频理解（抽帧问答）、手写批改、实时语音对话（quality-todo 语音输入仍独立）。
- 不替换单次 `mossbase ingest` 的**产品语义**（加入一个源、编译进 wiki）。变的是它能消化的 unit 数量。
- **不**新增第 8 种核心操作 `read`，不新增 Book / Vision / Query Agent。
- 不把 Adobe PDF Extract / Mathpix / PageIndex Cloud 做成默认依赖。

---

## 4. 竞品分析

调研原则：每个对象写清「解决什么 / 机制 / 优劣 / Mossbase 吸收或拒绝」。产品对标看体验，开源对标看可落地管线，论文对标看检索形态。

### 1. 长文本采集 / 解析

#### Docling（IBM，开源）

- **解决什么：** 把 PDF/DOCX/PPTX/XLSX/HTML/EPUB/图像/音频变成带版式的结构化文档（`DoclingDocument`），导出 Markdown / JSON / DocTags。
- **机制：** 页级版面模型（RT-DETR）+ TableFormer + 公式/代码/图像分类 + reading order；2025 年另发 Granite-Docling-258M VLM，用 DocTags 保布局关系而非直接丢成 Markdown。音频走 WAV/MP3 转写。
- **优点：** 本地可跑、格式覆盖面最广、表格结构好、与 LangChain/LlamaIndex 已有集成。独立评测声称 sustainability report 表抽取约 97.9%（Procycons 2025，**未在本仓库复现，不当作验收指标**）。
- **缺点：** Python + 模型权重，Node 运行时不能内嵌；扫描件依赖 OCR 引擎；中文/双栏教材仍需 MinerU 对照。
- **吸收：** 作为 **首选 PDF extract skill**（`extraction.skills.pdf: docling`），输出映射到本文 `LayoutIR`。用户若自行映射 `extraction.skills.epub: docling` 可以，**不是** P0 默认路径（EPUB 见 KD 18）。Granite-Docling 的 DocTags 思想映射为 sidecar JSON，而不是只留 Markdown。
- **拒绝：** 不把 Docling 做成 `@mossbase/core` 内置 native 依赖（违反「无强制 native / Python」的 Phase 1 锁定）；不把 DocTags 提升为 OKF 替代格式。

来源：<https://github.com/docling-project/docling> · <https://arxiv.org/html/2408.09869v5> · <https://www.ibm.com/new/announcements/granite-docling-end-to-end-document-conversion>

#### MinerU（OpenDataLab）

- **解决什么：** 复杂中英文学术/教材 PDF → Markdown；公式 LaTeX、表格 HTML、去页眉页脚、跨页表合并、扫描件。
- **机制：** 版面检测 → 区域专家模型 → reading order；对教材双栏/公式环境明显强于 `pdf-parse`。
- **优点：** 中文教材/论文当前最实用的开源管线之一；公式/表是一等输出。
- **缺点：** 安装重、版本漂移快、Windows 体验差；OmniDocBench 显示中英混排仍掉点。
- **吸收：** 作为 `extraction.skills.pdf` 的 **中文教材备选 skill**；`split: toc` 失败时用其标题层级。
- **拒绝：** 不设为默认（默认 Docling 或用户已装 skill）；不在 core 里 vendor。

来源：<https://github.com/opendatalab/mineru> · OmniDocBench <https://arxiv.org/html/2412.07626v2>

#### Marker / Nougat / texify

- **Marker：** 本地 GPU 加速，PDF/EPUB/Office → 干净 Markdown；Surya OCR + Texify 数学。Markdown 观感最好，适合「已经是数字 PDF 的英文书」。
- **Nougat：** 学术 PDF 端到端视觉转 LaTeX/MD，扫描论文强，通用教材/幻灯片弱，速度慢。
- **texify：** 公式图 → LaTeX（Donut 系）；仓库已 archive（2025-01），能力并入 Marker。
- **吸收：** Marker 可作为英文 STEM 书的 skill；公式统一要求 extract 产出 `$$...$$` 或 sidecar `equations.json`。
- **拒绝：** 不把 Nougat 当默认全书 OCR（太慢、领域窄）。

来源：<https://github.com/VikParuchuri/texify> · Firecrawl 2026 PDF parser 评测 <https://www.firecrawl.dev/blog/best-pdf-parsers>

#### Unstructured / Adobe PDF Extract / GROBID / ScienceParse

- **Unstructured：** 元素级（Title/NarrativeText/Table）分区，RAG 友好；独立评测称高分辨率策略很慢（Procycons 量级，**未复现**），复杂表列漂移。适合「元素流」而不是「一本书」。
- **Adobe PDF Extract：** 商业级 reading order + 表 + 图 + 字体样式 JSON。质量高，**云 API，整书上传不可接受**。
- **GROBID：** 学术 PDF → TEI XML，对 header/作者/参考文献 SOTA，对教材章节/习题/双栏一般。Layout Token（字体+bbox）思想可借鉴。
- **ScienceParse：** 更老的学术解析器，被 GROBID/Docling 覆盖。
- **吸收：** GROBID 仅作为 `extract_kind: pdf` 且检测为学术论文时的可选 skill（参考文献结构化）。Unstructured 的元素类型枚举启发 `LayoutBlock.kind`。
- **拒绝：** Adobe 不做默认；不把 TEI/XML 引进 vault。

来源：<https://developer.adobe.com/document-services/docs/overview/pdf-extract-api/> · <https://grobid.readthedocs.io/en/latest/Principles/> · Procycons 2025 基准 <https://procycons.com/en/blogs/pdf-data-extraction-benchmark/>

#### EPUB / MOBI（Calibre, ebooklib）

- **解决什么：** 电子书自带 TOC、分章 XHTML、元数据，比 PDF 干净一个数量级。
- **机制：** ebooklib 读 `toc` + `EpubHtml` 项；Calibre `ebook-convert` 可先把 MOBI/AZW3 → EPUB，再抽结构。CSS-class 标题会丢语义。
- **吸收：** EPUB 比 PDF 干净，值得做 **P1 官方 skill**（`schema-packs/research/.agents/skills/epub/`）：TOC → 每章 XHTML → Markdown + `SourceBundle`。MOBI/AZW 文档化为用户预装 Calibre 转 EPUB 后再走该 skill。
- **拒绝：** **不**在 `@mossbase/core` 做 Node/JSZip/Turndown fast-path（KD 18）。无 skill 时 `.epub` 与今日 audio/video 相同：`EXTRACT_ERROR`，提示安装官方 skill。不捆绑 Calibre；不解析 DRM。

来源：<https://docs.sourcefabric.org/projects/ebooklib/en/latest/tutorial.html> · <https://manual.calibre-ebook.com/generated/en/ebook-convert.html>

#### 教材特有问题

真实教材不是「带 `#` 的长 Markdown」：

| 现象 | 谁处理得好 | Mossbase 策略 |
|------|-----------|---------------|
| 印刷 TOC + 页码偏移 | PageIndex `calculate_page_offset` | 结构构建阶段校准 `print_page` vs `physical_page` |
| 编号章节（1.2.3）、定理/定义框 | GROBID/Docling 块类型有限 | `BlockKind` 增加 `definition` / `theorem` / `exercise` / `footnote`；启发式 + 可选 LLM 标注 |
| 练习题与答案分离 | 无现成产品做好 | 结构树上 `exercise` 节点，`answer_ref` 指向附录节点；编译时单独 emphasis |
| 脚注、交叉引用「见图 3.2」 | Docling JSON 保留 caption | 章 md / wiki 一律 `[6.4](../assets/fig-6-4.png)` + `<!-- moss:asset fig-6-4 -->` |
| 双栏 / 扫描件 | MinerU、OCR 引擎 | 扫描件强制 OCR skill；数字 PDF 禁止无故 OCR |
| 第 2 版修订 | 无 | Work `edition` + `supersedes`；结构树 diff，不重建整个 wiki |

### 2. 长文本索引 / 检索

#### PageIndex / Vectify（vectorless tree + reasoning navigation）

- **解决什么：** 把长 PDF 变成目录树，查询时 LLM 看树再拉紧页范围，不建向量库。
- **机制：** TOC 检测 → 有/无页码三分支 → 校验标题是否出现在页上 → 大节点递归拆分 → 可选 flash（PDFium 启发式，无 LLM）→ `get_document` / `get_document_structure` / `get_page_content`。OpenKB 用它索引长文档，短文档走 markitdown。
- **优点：** 引用可解释（node_id + 页码）；增量更新便宜；与 Mossbase「agent 下钻」同构。OPT-14 已把同一思想用在 **OKF 页** 上。
- **缺点：** 只建树、不编译概念；查询每次烧 LLM；无跨书知识累积；vision cookbook 仍是 RAG。
- **吸收：** **结构树 schema、三工具、flash/deep 分层、TOC 校验、页码偏移、token 预算、大节点递归。** 作为 Work 的并行层。
- **拒绝：** 不把树当知识终点；不接 PageIndex Cloud；不在查询时放弃 wiki。

来源：仓库分析见 `docs/research/pageindex-analysis.md`；<https://github.com/VectifyAI/PageIndex>

#### RAPTOR

- **机制：** 自底向上对 chunk 聚类 + 摘要，形成多粒度树；检索时在多层摘要上找。
- **优点：** 全局问题（「这本书的主线是什么」）比扁平 RAG 好。
- **缺点：** 树不是原书结构；建树贵；摘要不可当引用。
- **吸收：** `runBookTuning` / synthesis 页的「多层摘要」只用于规划与综合，不替代章节点。
- **拒绝：** 不把聚类树当索引主结构。

来源：<https://arxiv.org/pdf/2401.18059>

#### Microsoft GraphRAG

- **机制：** 抽实体关系 → Leiden 社区 → 社区摘要 → local/global query。
- **优点：** 语料级主题问题强。
- **缺点：** 索引成本极高（HippoRAG 对比约 4×）；社区不是章；实体图与 OKF 概念图重复建设。
- **吸收：** 「全书综合」走 synthesis 页 + ingest 交叉链接，这是 Mossbase 已有的更便宜版本。
- **拒绝：** 不引入社区检测管线。

来源：<https://microsoft.github.io/graphrag/>

#### HippoRAG / MemoRAG

- **HippoRAG：** 海马索引理论，passage → KG，Personalized PageRank 做多跳；索引比 GraphRAG 便宜，在线延迟低。
- **MemoRAG：** 用长记忆模型先写草稿线索再检索。
- **吸收：** 多跳应走 **已编译的概念链接**（wiki 图），而不是再建一套 KG。Query agent 已有 `search_kb` + 读多页。
- **拒绝：** 不在 Phase 2 引入 PPR/记忆模型。

来源：<https://github.com/osu-nlp-group/hipporag>

#### LlamaIndex hierarchical / auto-merging / sentence-window

- **HierarchicalNodeParser：** 2048/512/128 三级 chunk，子节点指父节点。
- **AutoMergingRetriever：** 多数叶子命中则返回父块，减轻碎片。
- **SentenceWindow：** 检索句、生成时带窗口。
- **吸收：** 超长章二次切分时保留父子关系（`StructureNode.parent_id`）；ingest 读章时用「中心段 + 窗口」而不是整章塞 prompt（见 `WorkSpan`）。
- **拒绝：** 不把任意 token 窗口当知识单元；不引入 LlamaIndex 运行时。

来源：<https://developers.llamaindex.ai/python/framework/integrations/retrievers/auto_merging_retriever/>

#### ColBERT / BM25 + rerank

- **BM25** 是无 API 时的正确降级（M17 已规划）。
- **ColBERT late interaction** 是 ColPali 的文本祖先；对已提取文本，Phase 2b hybrid 用 BM25 + 可选 embedding + LLM rerank 即可。
- **吸收：** Work 文本投影进未来 `@mossbase/search` 时带 `work_id`/`node_id` 字段。
- **拒绝：** Phase 2a 不为 Work 单独上 ColBERT。

#### NotebookLM（产品体验对标）

- **机制：** 上传源 → Gemini 多模态理解 → 回答带原文引用高亮；Audio Overview 两人对谈播客；后加 Video Overview / Mind Map / Study Guide。源不离开 notebook，不作跨 notebook 编译。
- **优点：** 「信得过」的引用 UX；音频是学习入口；零配置。
- **缺点：** 云端上传全书；知识不累积成 wiki；引用不进入可 git 的知识图；audio/slides **不带 citation**（官方说明）；无法 MCP/本地。
- **吸收：** **citation 必须能跳回页/段**（WorkSpan + 原文摘录）；synthesis 页可有「章节进展」类 study guide；Audio Overview **明确不做**（P2 以后评估）。
- **拒绝：** notebook 封闭模型；整书上云；用 chat 历史代替 vault。

来源：<https://blog.google/innovation-and-ai/products/notebooklm-audio-overviews/> · <https://notebooklm.google/>

#### Claude Projects / ChatGPT ADA

- **Claude Projects：** 项目级知识 + 长上下文（当前模型窗口级），适合「把书塞进 context」。超长书仍截断；无持久编译；无章级 resume。
- **ChatGPT ADA / Deep Research：** 代码解释器可拆 PDF，但是会话态，不是知识库。
- **吸收：** 「有界读取」——agent 永不一次读 400 页；工具化拉 span。
- **拒绝：** 不把「塞进 context window」当架构。

#### Readwise Reader / Hypothesis / Semantic Reader

- **Readwise Reader：** 后处理阅读（高亮 → 间隔重复），不是编译。
- **Hypothesis：** 页上批注层，Semantic Scholar 曾集成后放弃。
- **Semantic Reader：** 论文增强阅读（引用卡片、skimming highlights）。
- **吸收：** 人的高亮/批注可作为 **可选 ingest 源**（`sources/inbox/`），不是 Work 主路径。结构树节点可挂 `user_notes`。
- **拒绝：** 不做人机共读编辑器（Obsidian 已覆盖阅读）。

来源：<https://www.semanticscholar.org/product/semantic-reader>

#### OpenKB（已有内部分析）

- 长文档 = PageIndex JSON + `summaries/<doc>.md`；短文档 = hash.md；`get_wiki_page_content` 按页范围读 JSON。
- **吸收：** 内容寻址、长/短分流、按页读、图片从 PDF 抽出。
- **拒绝：** 硬编码目录；无 provenance/draft；编译停在 summary/entity，不做逐章概念图。详见 `docs/research/mossbase-vs-openkb.md`。

#### 教材问答文献

Alawwad et al. 2025 等 TQA 工作表明：**章节感知检索 + 多跳 + 图注** 显著优于扁平 chunk。Mossbase 的 chapter-aware 不应靠 embedding 过滤 `chapter_id`，而应靠结构树工具 + ingest 时写入的 frontmatter。

### 3. 多模态

#### 版式理解：LayoutLMv3 / Donut / Pix2Struct / ColPali / ColQwen / GOT-OCR2

| 方法 | 机制 | 对 Mossbase |
|------|------|-------------|
| LayoutLMv3 | 文本+图像+布局联合预训练 | 不在 Node 内跑；思想：bbox 进 LayoutIR |
| Donut / Pix2Struct | OCR-free 图→JSON/文本 | 适合票据/表单，不适合 400 页书 |
| GOT-OCR2 | 通用 OCR，可输出格式化文本 | 扫描页 P1 skill |
| **ColPali / ColQwen** | 页图 patch 多向量 + late interaction；作者声称 ViDoRe 上远超 Unstructured+caption（NDCG@5 约 81.3 vs SigLIP 51.4；索引约 256KB/页 — **论文数字，未复现，非验收门槛**） | **P2 可选视觉定位器**。需 GPU。**不做 P0 主检索。** |

ColPali 论文的关键结论（必须内化）：工业检索的瓶颈往往在 **ingestion pipeline** 而不是 embedding；纯文本管道丢掉图/表后，BM25 与 BGE-M3 差距很小。这直接支持「先把版式 IR 做好，而不是先上向量库」。

来源：<https://arxiv.org/html/2407.01449v2> · <https://huggingface.co/blog/manu/colpali>

#### Vision-language：GPT-4o / Gemini / Claude / Qwen-VL / InternVL

边界必须写死：

| 用途 | 用谁 | 默认 |
|------|------|------|
| **Extract structure**（OCR、表结构、公式 LaTeX、阅读顺序） | 确定性解析器（PDF：Docling/MinerU skill；EPUB：P1 官方 skill，不进 core） | 本地，无 API |
| **Describe**（图意、幻灯片论点、扫描页读不通时的释义） | vault `works.images.vision_model`（可指向 flash 或云 VL） | **默认关**；开时按资产调用，禁止整书上传 |
| **Query-time look** | Query agent 通过 `read_asset` 拿 caption；P2 才允许把单页图送给 VL | 默认不送图 |

拒绝「用 GPT-4o 当 PDF 解析器」（贵、不可复现、泄密）。

#### 跨模态检索：CLIP / SigLIP / Voyage multimodal

- CLIP/SigLIP：自然图强、文档页弱（ColPali 论文 Table 2 声称的 NDCG@5，非本仓库数字）。
- Voyage multimodal-3：文档截图/表图检索强，但是云 embedding，与本地优先冲突。
- **吸收：** P2 若做视觉定位，优先 ColPali/ColQwen 本地；文本→图的 P0 靠 **caption + 结构树**（图注进 BM25/grep）。
- **拒绝：** 不以 CLIP 当教材检索；不强制 Voyage。

来源：<https://blog.voyageai.com/2024/11/12/voyage-multimodal-3/>

#### 音频 / 视频

- **Whisper / faster-whisper / WhisperX：** WhisperX = faster-whisper 批推理 + 音素对齐词级时间戳 + pyannote 说话人。这是转写的正确目标格式。
- **视频：** 抽音轨走同一 ASR；抽帧理解 P2。
- **吸收：** P1 `extract_kind: audio|video` 的 skill 契约：输出带时间戳的 Markdown + `cues.json`。
- **拒绝：** 不内置模型权重；无 GPU 时允许云 ASR（显式 opt-in）或失败并提示。

来源：<https://github.com/m-bain/whisperx>

#### 公式与表格

- 公式：Nougat/texify/Mathpix/Docling 均指向 **LaTeX 进正文**。wiki 用 `$$`；Obsidian/MathJax 可渲染。
- 表格：**结构化 HTML/GFM 进正文**（可检索、可引用）+ **原表截图 sidecar**（防结构丢失）。复杂跨页表只保证「结构尽力 + 图必留」。
- **拒绝：** 表只存图（不可搜）；公式只存图（不可 lint）。

### 对比表

| 维度 | NotebookLM | Claude Projects | OpenKB | PageIndex | LlamaIndex / GraphRAG | Docling+RAG | **Mossbase（本设计）** |
|------|------------|-----------------|--------|-----------|----------------------|-------------|------------------------|
| 知识形态 | notebook 会话 | 项目 context | wiki + 树摘要 | 只有树 | chunk / 社区图 | chunk | **编译 wiki + 结构树** |
| 长书 | 上传后问答 | 塞窗口 | 树检索 | 树检索 | 切块 | 切块 | **逐章编译，树作导航** |
| 引用 | 原文高亮 | 弱 | 页码 | 页码+node | chunk id | chunk | **章/节/页/资产 + source_id** |
| 多模态 | Gemini 原生 | 视模型 | PDF 抽图 | vision RAG cookbook | 插件 | 版式强 | **Bundle 投影，VL 可选** |
| 本地优先 | 否 | 否 | 是 | 可本地 | 视部署 | 是 | **是，默认不上传全书** |
| 信任 | 无 git | 无 | 无 draft | 无 | 无 | 无 | **draft + provenance + lint** |
| 可恢复 | 否 | 否 | 部分 | 否 | 否 | 否 | **章级 resume** |
| 生态 | 封闭 | 封闭 | Web UI | Python lib | 框架 | Python | **CLI + MCP** |
| 向量依赖 | 内部 | 内部 | 无 | 无 | 通常有 | 通常有 | **P0 无；M17 可选** |

### 差异化立场（吸收 / 拒绝清单）

**吸收**

1. Docling/MinerU/Marker 作为 **pluggable extract skills**，输出对齐 `LayoutIR`。
2. PageIndex 的树、三工具、flash/deep、TOC 校验 —— 作为 Work 结构层。
3. OpenKB 的 hash 寻址、长/短分流、按页读、PDF 抽图。
4. NotebookLM 的「回答必须能点回原文位置」。
5. ColPali 的教训：视觉页检索是 **ingestion 失败的补丁**；P0 先修好 ingestion，P2 再加定位器。
6. WhisperX 的词级时间戳契约。
7. LlamaIndex auto-merge 的父子 span，用于超长章有界读取。
8. GROBID/Unstructured 的块类型枚举。

**明确拒绝**

1. 纯 PageIndex / 纯向量库作为产品形态。
2. GraphRAG 社区摘要管线。
3. 默认云 PDF API（Adobe/Mathpix/LlamaParse/Voyage）。
4. 新增 Book/Vision 专用 Agent。
5. 把多模态外包给外部 indexer 而 vault 只存链接。
6. Audio Overview / 播客生成（体验好看，偏离编译内核）。
7. 每本书一个 schema pack。

---

## 5. 对现有 Mossbase 设计的批评

点名现有文档与代码缺口。不是否定方向，而是说明为什么按原文实现会做出「能跑 demo、不能读教材」的系统。

### `serial-read-design.md`（未实现，M12–M14 规格）

| 缺口 | 严重度 | 说明 |
|------|--------|------|
| 把书当成 Markdown 序列 | **P0** | 管线是 Extract → `splitChapters` → 逐章 `runIngest`。`split` 默认 `heading` + `^# Chapter`。真实 PDF 经 `pdf-parse` 没有这些标题。 |
| 没有结构树 | **P0** | 查询在全书编译完成前没有导航物；编译完成后也没有「第 12 章第 3 节」的一等对象。OpenKB/PageIndex 已证明树必须存在。 |
| 没有页码 / 印刷结构 | **P0** | citation `section: "Section 3"` 对教材不够；无法回答「书上第 214 页说了什么」。 |
| 没有资产对象 | **P0** | 图、表、公式、习题不是 Work 的一部分。M15 另起图片 ingest，事后拼不上教材。 |
| `files` / `toc` 策略过弱 | P1 | `toc` 标为 P1 且假设目录是 Markdown 区块。教材 TOC 在 PDF 前 20 页，需要 PageIndex 那套检测/校准。 |
| 成本未量化 | P1 | 无页数上限、无「只索引不编译」、无 token 预算。400 页 × 每章一次 ingest 会让个人用户烧掉预算后放弃。 |
| 版本/版次 | P2 | 同一教材第 2 版会当成新书重编译。 |
| Finalize 无结构回写 | P1 | synthesis 页是自由文本，不强制挂结构目录。 |
| 与 OPT-14 未接线 | P1 | 草案明确「不实现向量 / 仍走 grep」。现在 OPT-14 已在 **wiki 页** 落地，但 Work 层没有对应三工具。 |

仍成立、应保留的决策：

- **不新增 Book Ingest Agent**
- **编排层无 LLM**
- **复用 `runExtract` / `runIngest` / draft / resume**
- **不以 schema pack 作为书的首要机制**
- **不新增第 8 种操作**（v1.1：连 `read` 也不加；书就是多 unit 的 `ingest`）

### `phase-2-plan.md` M12–M15

- M12 把 Works 定义成「manifest + heading split」，会把错误模型写进类型。
- M13 把 book-tuning 输入定为「TOC/首章 16KB」——对无 TOC 扫描件不够；应输入 **结构树序列化**（标题+摘要，无正文）。
- M15 图片路径 `sources/raw/images/<hash>.<ext>` 与已存在的 `archive-original.ts`（`sources/raw/<slug-or-hash>`）**重复且不一致**。
- M15 与 M12 无依赖边，导致教材图变成第二种 ingest。
- M17 hybrid 与 Work 结构检索未定义组合顺序。

### `extraction-skills-design.md`

- `audio` / `video` 已在 `ExtractKind` 与 `infer-extract-kind.ts` 出现，但 fallback 对它们直接抛错（`fallback-extract.ts`）。这是「类型超前、契约缺失」。
- 输出契约只有「一个 md + 一个 meta」。多页 crawl 用目录 + `pages[]` 打了补丁，**书应复用并升级为 Bundle**，而不是再发明第三种输出。
- 未区分 **structure extract** 与 **narrative markdown**。技能被鼓励「写出干净可读 Markdown」，于是页码/bbox/图表被技能丢掉。
- `SourceKind` 仍是 `file | web | github`（`adapters/types.ts`）。图片/EPUB/音频全部挤在 `file` 上，路由只能靠扩展名。

### `product-design.md` §6.8 Read

产品叙述正确（编排不是 mega-agent），但把 Read 写成 Ingest 的加长版，没有「先给一本可导航的书，再编译成 wiki」的两阶段价值主张。用户在编译到第 4 章时就应该能问第 1–4 章的结构问题。

### 代码层额外缺口

- `FileSourceAdapter.readItem` 对 PDF 只返回 `text`，`SourceContent` 没有 `bytes` / `pages` / `assets`。
- `runIngest` 对 file 源 `readAllSourceText` 整章进 prompt——80KB 章会挤爆，且与 OPT-11 wrap 叠加。
- `search_kb` 会扫到 `sources/extracted/` 下的巨型提取物（`fast-glob **/*.md`，`dot: false`，只排除 reserved filename）。`.mossbase/**` **今天已经扫不到**（`dot: false`），不要当成新工作。
- 同一 `**/*.md` 身份还用在 `FsKnowledgeStore.listPages`、`lint/checks.ts`、`okf/index-builder.ts`、`viewer/graph.ts`（graph 只跳过 `.git` / `node_modules` / `.mossbase`）。只改 `search_kb` 不够。
- 无 `works` 配置段；`vault-config.ts` 要扩。

### 与 OKF 的兼容性

**结论：兼容。** 长文档和多模态是 OKF 的 *源与投影*，不是 OKF 的替代格式。冲突只发生在「把源文件当成概念页」——这是 Mossbase 今天已经有的洞，书会把它撕大。

对照两份规格：

| 层 | 规范 | 对长文档 / 多模态的含义 |
|----|------|------------------------|
| 上游 | [OKF Spec v0.2](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md) | 概念 = 带 YAML frontmatter 的 `.md`；`type` 必填且**不注册**；未知 type / 未知 key 必须容忍；body 是标准 Markdown；`resource` / `sources[].resource` 可指向底层资产；二进制不是概念 |
| Mossbase | [`docs/okf-spec.md`](okf-spec.md) + `packages/core/src/okf/` | 写时 `type`+`title`+`description`（`validateForWrite`）；`SourceRef` 现为 `{ source_id, section? }`；`[key: string]: unknown` 已允许扩展；`index.md` / `log.md` 保留 |

#### 天然合得上的

1. **编译产物就是 OKF。** 概念页、综合页、多 unit 门户（`type: Work`）是标准概念文档。上游写明 type **没有中央注册表**，`Work` / `Topic` / `Note` 一样合法；消费者必须把未知 type 当 generic concept。
2. **正文是 Markdown。** 章号引用、GFM/HTML 表、`$$` 公式、`![](../sources/extracted/…/fig-6-4.png)` 都是合法 body。不需要新文件格式。
3. **资产用 `resource` 绑定。** 上游 4.1 / 6.2：概念描述知识，底层资产用 URI 或 bundle 相对路径指出。图/音频/原 PDF 的正确位置是 `resource:` 或 `sources[].resource`，不是把 png 变成一篇概念。
4. **provenance 扩展是合法 frontmatter。** `pages` / `asset_id` / `node_id` 是 producer-defined keys。`write_page` 已 merge 未知 key。不必改 OKF 主版本。
5. **结构树、layout.json、cues.json、sha256 raw 都不是概念。** OKF 只管 `.md` 概念；sidecar 与二进制在格式之外，和今日 `sources/raw/` 一样。
6. **`references/` 惯例。** 上游 6.3 就是「外部材料在 bundle 里的镜像」。`sources/extracted/<id>/` 是这个惯例的实现，不是第二种知识格式。

#### 必须守住的边界（否则就不兼容）

| 若这样做 | 为何违反 OKF |
|----------|----------------|
| 把 `chapters/*.md`、`text.md`、`*.caption.md` 当 wiki 页 | 上游 §11：非保留名 `.md` **必须**有可解析 frontmatter 和 `type`。章投影没有、也不该有。Mossbase `validateForWrite` 会拒，lint 会报 `MISSING_FRONTMATTER` |
| 把整本书写成一篇巨型 OKF 页 | 概念是「一条知识」，不是「一本书的字节」。书是 *source*；编译出的概念才是 concept |
| 每张图强制一篇 `type: Reference` | 合法但不该做：概念爆炸，和「知识编译」相反。图注进引用它的概念页 |
| 把 LayoutIR / StructureTree 塞进 frontmatter | 那是采集 IR，不是知识。OKF 不规定存储基础设施（上游 non-goals） |
| 让 `listPages` / `regenerateIndexes` 扫 `sources/**/*.md` | vault 被当成一个 OKF bundle 时，无 `type` 的提取物会使 **整库不再 conformant**。`isWikiPagePath` 是否认边界，不是优化 |

这最后一条是今天就已经破的：`sources/extracted/*.md` 多数没有 `type`。短文还能忍；一本 20 章的书会让 lint / index / graph 不可用。所以 wiki glob 是 **OKF 兼容性修复**，不是长文档功能的附属品。

#### 与上游 v0.2 的既有方言（不要再拉大）

Mossbase 实现的是 **OKF v0.1 方言**，长文档不应再分叉：

| 点 | 上游 v0.2 | Mossbase 今日 | 本设计 |
|----|-----------|---------------|--------|
| 源条目主键 | `sources[].id` + **必填** `resource` | `source_id` + 可选 `section` | 保留 `source_id`（`mergeAugmentSources` 的键）；**补** 可选 `resource`（章文件或资产的 vault 相对路径），向 v0.2 靠 |
| 句级引用 | 脚注 `[^id]` | body `# Citations` | 继续 `# Citations` + frontmatter；不强制改脚注（v0.2 仍允许读旧 Citations） |
| `type: Work` | 允许的未知 type | `validateForWrite` 无枚举 | 采用；门户链进根 `index.md` |
| 二进制 | 非概念 | 无政策 | gitignore + caption 进 git；符合「概念是 md」 |

#### 一张图里的分层

```
OKF bundle（vault 减去 sources/ 与 .mossbase/）
  works/deep-learning.md          type: Work      ← 可选门户
  topics/backprop.md              type: Topic     ← 编译知识
  topics/deep-learning-synthesis.md

非 OKF（源与 IR，被 isWikiPagePath 排除）
  sources/raw/sha256/…/book.pdf
  sources/extracted/<id>/bundle.yaml
  sources/extracted/<id>/layout.json
  sources/extracted/<id>/chapters/06.md     ← 禁止 write_page
  sources/extracted/<id>/assets/fig-6-4.png
  .mossbase/compile/<id>.tree.json
```

**一句话：** 长文档和多模态与 OKF 兼容，当且仅当 OKF 仍表示 *编译后的概念图*，而书/图/音的字节与版式留在 `sources/`。两者共用 Markdown 和 `sources[]`，不共用「每个 .md 都是概念」这条身份。

#### 其他 OKF 实现怎么做（2026-08 核对）

OKF 于 2026-06 发布，GitHub topic 约 118 仓。认真当「知识 runtime」用的，几乎都走同一条分层，没有一家把书或图做成 OKF 概念本身。

| 项目 | 它是什么 | 长文档 | 多模态 | 源 vs 概念 |
|------|----------|--------|--------|------------|
| **Google Knowledge Catalog** | 规范产地 + Dataplex 产品 | 官方三份 sample 全是表/指标/数据集，没有书 | Issue [#237](https://github.com/GoogleCloudPlatform/knowledge-catalog/issues/237)「要不要支持图/diagram」仍 **open**，规范未答 | 一个数据资产 = 一个概念，`resource` 指 BigQuery URI。`.md` 才是概念 |
| **pi-llm-wiki** | 最接近 Mossbase 的 OKF v0.2 runtime | PDF → MarkItDown → `extracted.md`；**一源一 source 页 + 多概念页**。不按章把投影当 wiki | `attachments/` 标成 *future*；图不是概念 | **四层硬隔离**：`raw/sources/SRC-*/`（original + extracted + manifest）不可变；`wiki/**` 才是 OKF |
| **OKFy** | 文档站/MD 文件夹 → OKF + 只读 MCP | **一页/一文件 = 一概念**；README 写明 *heading-based splitting is not implemented* | Obsidian 的 `![[diagram.png]]` **保持原样、不建概念、不解析** PDF/音/视频 | `resource` 回指 URL 或原文件。本地 import 是快照，不是编译 |
| **awesome-okf `book-to-okf`** | 唯一写清「拆书」的 OKF skill | **禁止一章一文件当知识单元**。按对象拆：`Chapter`（摘要）+ `Concept` + `Entity` + `Theme`，跨章 *augment 同一页* | 配套调研：图/PDF 不是概念；抽知识进正文，原件放 `assets/`，`resource` 回指 | `# Citations` 写章/页；和 Karpathy fan-wiki 同构 |
| **OpenKB**（OKF 近亲，未自称 OKF） | 长 PDF 最完整的开源实现 | 短文 `sources/<hash>.md`；长文 **PageIndex JSON**（非概念）+ `summaries/<doc>.md` | 从 PDF 抽图，不进 wiki 身份 | 源 IR ≠ wiki 页。检索走树，不走概念图 |
| **okf-skills / okf-gem / okfcli** | 校验 / 可视化 / 脚手架 | 不管采集。bundle = 服务/决策/指标那种小概念 | 无 | 只消费已是概念的 `.md` |
| **Kiso** | OKF → 静态站 | 发布层，不拆书 | 随 Markdown 图走 | 纯消费者 |
| **okc** | DB schema → OKF | 表/FK = 概念 | 无 | 和 Google sample 一类 |
| **okf-kit / 飞书·Notion·Obsidian 转换器** | 页面/笔记 → 一概念 | 一对一搬运，不编译 | Obsidian 转换器一般只改 wikilink | 输入已是「一页一主题」时够用 |

共同做法（无例外）：

1. **源材料不是概念。** PDF/HTML/png 用 `resource` 指回去，或放 `raw/` / `assets/` / `attachments/`。
2. **OKF 页是编译或摘录。** 即便 OKFy 做 1:1，写进 bundle 的也是带 `type` 的概念 md，不是原件。
3. **图没有官方解。** 规范 issue 未关；落地方要么忽略，要么 caption 进正文。
4. **拆书有两派，都不是「章 md 进 wiki」：**  
   - 粗：一网页/一文件 = 一概念（OKFy）——书会做成 400 个无交叉引用的巨页。  
   - 细：按知识对象拆 + 跨章 augment（book-to-okf、pi-llm-wiki、Karpathy）——这才是 Mossbase 该站的队。
5. **没有一家在 OKF 里做版式 IR / 结构树。** OpenKB 的树是 sidecar JSON。这支持 v1.1：StructureTree 放 `.mossbase/compile/`，不要做成 `type: Chapter` 目录页替代品。

Mossbase 相对生态的位置：pi-llm-wiki 的源包 + book-to-okf 的对象拆分 + OpenKB 的结构树。**不要学 OKFy 的「一文件一概念」处理教材。**

---

## 6. Wiki 页身份

**一条规则，五处调用。** 什么是「wiki 页」必须在 core 里成为单一函数，不能只改 grep。

```typescript
// packages/core/src/okf/paths.ts  （或新建 okf/wiki-glob.ts 再从 paths 再导出）

const WIKI_DENY_PREFIXES = [
  'sources/',
  'node_modules/',
] as const;
// `.mossbase/` 与 `.git/`：fast-glob `dot: false` 已排除；graph 手写 walk 必须继续跳过。

export function isWikiPagePath(vaultRelativePath: string): boolean {
  const path = vaultRelativePath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!path.endsWith('.md')) return false;
  if (isReservedFilename(path)) return false;
  return !WIKI_DENY_PREFIXES.some((p) => path === p.slice(0, -1) || path.startsWith(p));
}
```

| 调用点 | 今日 | 必须改成 |
|--------|------|----------|
| `FsKnowledgeStore.listPages` | `fg('**/*.md')` 只滤 reserved | 再滤 `!isWikiPagePath` |
| `searchKb` | 同上 | 默认 `isWikiPagePath`；`SearchKbOptions.includeSources?: boolean` 为 true 时才扫 `sources/**/*.md`（**行为 breaking**：依赖 grep 提取物的 vault 需显式开） |
| `lint/checks.ts` `runDeterministicLint` | 用 `listPages()` | 随 `listPages` 自动修好；章 md **不得**再报 `MISSING_FRONTMATTER` / `ORPHAN_PAGE` |
| `okf/index-builder.ts` `directoriesToIndex` | walk 全部 `.md` | 跳过 `sources/`；finalize **禁止**写 `sources/extracted/**/index.md` |
| `viewer/graph.ts` | 跳过 `.git` / `node_modules` / `.mossbase` | 再跳过 `sources/` |

`works/<id>.md`（`type: Work`）**是** wiki 页。`sources/extracted/<id>/chapters/*.md` **不是** wiki 页，**禁止** `write_page`。

Breaking note：写进 `docs/cli-reference.md` 与 CHANGELOG：`search_kb` / `list_pages` / lint / graph / indexes 不再把 `sources/` 当知识页。

---

## 7. Extract 输出契约

当前 `isAllowedExtractAgentOutput` 只放行 `*.md` 与 `*.url.txt`；`isExtractArtifactToRemove` 会删掉 `.json`（含 `layout.json`）以及所有未放行扩展名。`write_file` / `copy_file` 描述写死 “`.md` only”。**在改这四个文件之前，任何「skill 写 LayoutIR」都是假的。**

### 允许写入 `sources/extracted/` 的路径

相对 vault，且必须落在 `extraction.output_dir` 下：

| 模式 | 说明 |
|------|------|
| `**/*.md` | 含 `chapters/`、`assets/*.caption.md` |
| `**/*.url.txt` | 现有 crawl sidecar |
| `**/bundle.yaml` | bundle 清单 |
| `**/layout.json` | 单文件 LayoutIR |
| `**/layout/*.json` | 分片 LayoutIR（`0001.json` …） |
| `**/cues.json` | 音视频 |
| `**/assets/*.{png,jpg,jpeg,webp,gif,tiff,html,tex}` | 二进制与表/公式投影 |

仍禁止：`.meta.json`（系统写）、`.py/.sh/.js/.ts/.exe/.log` 等脚本、任意其它 `.json`。

```typescript
// packages/core/src/extraction/output-policy.ts — 替换实现，保留函数名

const BUNDLE_JSON_RE =
  /(?:^|\/)(?:bundle\.yaml|layout\.json|cues\.json)$/i;
const BUNDLE_LAYOUT_SHARD_RE = /(?:^|\/)layout\/[^/]+\.json$/i;
const BUNDLE_ASSET_RE =
  /(?:^|\/)assets\/[^/]+\.(?:png|jpe?g|webp|gif|tiff|html|tex)$/i;

export function isAllowedExtractAgentOutput(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, '/');
  const base = basename(normalized);
  if (base.endsWith('.md')) return true;
  if (/\.url\.txt$/i.test(base)) return true;
  if (BUNDLE_JSON_RE.test(normalized)) return true;
  if (BUNDLE_LAYOUT_SHARD_RE.test(normalized)) return true;
  if (BUNDLE_ASSET_RE.test(normalized)) return true;
  return false;
}

export function isExtractArtifactToRemove(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, '/');
  if (normalized.endsWith('.meta.json')) return false;
  if (isAllowedExtractAgentOutput(normalized)) return false;
  return extname(normalized).length > 0;
}
```

`extract-tools.ts`：`write_file` / `copy_file` 的 description 改为「markdown **或** bundle 允许清单」；`resolveWritablePath` 继续调用 `isAllowedExtractAgentOutput`（函数语义已扩）。bash 仍可写盘，但 `cleanupExtractArtifacts` 按新 allow-list 保留资产。

### `runExtract` 输出形态

```typescript
function isBundleRoot(dir: string): boolean {
  return existsSync(join(dir, 'bundle.yaml'));
}
```

- 单文件（短文）：`outputPath = sources/extracted/<slug>.md`（今日行为）。缓存 freshness = 该文件存在 + `raw_content_hash`。
- Bundle：skill/fallback 写目录 `sources/extracted/<slug>/`。`outputPath` = **目录**。`finalizeExtractMeta` **禁止** `readFileSync(markdownPath)` 当目录是文件；改为读 `bundle.yaml`，`content_hash = sha256(bundle.yaml + text.md? + sorted chapters/*.md)`。
- `extract-cache.ts`：`existsSync(record.output_path)` 对目录为真即过；额外要求 `bundle.yaml` 存在。
- **Cache heal（活代码，`extract-runner.ts` ~339）：** 今日 `readFileSync(cached.output_path, 'utf8')` 再 `checkSourceContent`。`outputPath` 一旦是目录，cache hit 会 `EISDIR` 崩掉全书。同一 PR 必须改成：

```typescript
function textForExtractHeuristic(outputPath: string): string {
  if (statSync(outputPath).isDirectory()) {
    const bundleText = join(outputPath, 'text.md');
    if (existsSync(bundleText)) return readFileSync(bundleText, 'utf8');
    const chapters = fg.sync('chapters/*.md', { cwd: outputPath, onlyFiles: true }).sort();
    if (chapters[0]) return readFileSync(join(outputPath, chapters[0]), 'utf8');
    return ''; // 无正文则跳过 heuristic，不 readFileSync 目录
  }
  return readFileSync(outputPath, 'utf8');
}
```

Freshness/hash 用 `bundle.yaml` + `text.md` 或 sorted `chapters/*.md`，**永不** `readFileSync` 一个目录。

无 skill 的 PDF fallback（**必须改** `packages/core/src/skills/fallback-extract.ts` + `fallback-extract.spec.ts`，列入 PR 3）：

1. 继续 `pdf-parse` 拿 `text` + `numpages`。
2. 按页切开：优先 `text.split('\f')`（form feed）；否则把全文均分成 `numpages` 段（最后一段吃余数）。`numpages` 缺失或 0 则整篇一页。
3. 写 **bundle 目录**（不是单 md）：`bundle.yaml`、`text.md`（页间 `\n\n`）、`layout.json`（每页一个 `kind: 'paragraph'`，`physical_page = i`，`reading_order = i`）。
4. `quality_status = 'needs_manual_review'`。**这不是版式解析**，只保证 flash 能建页窗。

无 skill 的 `.epub`：**不要**走 fallback。`inferExtractKind === 'epub'` 且无 `--skill` / config 映射 → `MossbaseError('EXTRACT_ERROR', …)`，文案与今日 audio/video 同形（安装 `epub` skill）。

### 章文件身份

`sources/extracted/<id>/chapters/*.md` 与 `text.md` 是 **源投影，不是 OKF**。没有 `type`/`title`/`description` 要求。ingest 只 `read` 它们（经 `get_work_span` 或有界预加载），**永不** `write_page` 回这些路径。

---

## 8. 统一管道

### 8.1 为什么「再加一条路径」是错的

v1.0 和 `serial-read-design.md` 的共同形状：

```
ingest   = 1 源 → 1 次 agent
crawl    = ingest 的旗标
rebuild  = for source: ingest
read     = for chapter: ingest     ← 新增的第四套编排
image    = ingest 的另一种短路径   ← 第五套
```

编排逻辑（锁、draft、resume、预算、失败隔离）被复制，而真正变化的只有 **一次 agent 吃多大一块源**。产品层再多一个「第 8 种操作 Read」，会把书变成特殊公民，图/音频继续旁路，和「教材同时是长文本和多模态」相反。

正确的抬升：运行时三个名词，编排器一个。

### 8.2 三个名词（v1.3）

```
Resource  ──acquire──►  View  ──compile spans──►  Page[]
  原件                   投影 + 大纲                 OKF 断言
```

旧名字都是别名，实现时用右边，左边只出现在注释里：

| 本文曾用（v1.0–v1.2） | v1.3 |
|----------------------|------|
| source / 原件 / raw | **Resource** |
| SourceArtifact / SourceBundle / 源包 / extracted | **View** |
| StructureTree | `View.outline` |
| CompilationUnit / chapter / 页窗 | **Span**（outline 上一个有界窗口） |
| wiki 页 / 概念 / Work 门户 / Chapter 摘要 | **Page** |
| WorkKind / type: Work / type: Chapter | pack 词表，**不是** runtime |

```
Resource
  └─ View                    今日单个 extracted.md = 只有正文、outline 为 1 根的 View
       ├─ text / layout / assets / cues
       └─ outline            永远存在。短文 = 一个根节点
            └─ Span[]        ingest agent 的原子输入
```

| 输入 | View | outline | Span 数 |
|------|------|---------|---------|
| 一篇网页 / 短 PDF / 一张图 | 单文件或单资产 | 1 个 root | 1 |
| 长 Markdown / 已拆章目录 | 章文件 + 可选资产 | heading | N |
| 教材 PDF（有 skill） | layout + 图/表/公式 | TOC | 每章 1，过长再按 section 切 |
| 教材 PDF（无 skill） | 页窗 fake layout | 每 10 页一节点 | N |
| crawl | 每页一份投影 | 列表 | 每页 1 |
| 音频 | 转写 + cues | 整段或 cue | 1 或 N |

**退化是一等的。** 短文不是「走旧路径」，而是 unit 数为 1 的同一条管道。今日 `runIngest` 的行为必须是 `runCompile` 在 `units.length === 1` 时的精确特例（含 tuning / validate / draft）。

### 8.3 阶段（所有源相同）

```mermaid
flowchart LR
  S[Source URI] --> A[Acquire<br/>runExtract]
  A --> Art[SourceArtifact]
  Art --> St[Structure<br/>flash / optional deep]
  St --> U[CompilationUnit]
  U --> P[Plan<br/>runTuningPass]
  P --> C[Compile<br/>runIngest × unit]
  C --> F[Finalize<br/>indexes + optional portal]
  F --> W[OKF wiki]
  Art --> Q[Query: get_structure / get_span]
  W --> Q
```

| 阶段 | Runner | LLM | 失败 |
|------|--------|-----|------|
| Acquire | 现有 `runExtract`（输出升级为 artifact） | skill 可选 | 硬失败则停；`needs_manual_review` 可继续 |
| Structure | `buildStructureTree`（新，无 agent） | 默认否 | 无 TOC → heading → 页窗 |
| Plan | 现有 `runTuningPass` | 是，**每源一次** | 可 skip；1 unit 时行为与今日相同 |
| Compile | 现有 `runIngest` × 每个 pending unit | 是 | unit 失败隔离；不套外层 mutation |
| Finalize | 现有 `regenerateIndexes`；多 unit 才写门户 TOC | 否 | 不挡已完成 unit |

没有「只给书用的阶段」。Plan 在 1 unit 时就是今天的 tuning；Finalize 在 1 unit 时就是今天 ingest 末尾的 index。

### 8.4 两个 runner，不是四个

```
runCompile(source | 'all', phase, units?, resume?)     唯一编排器
   ├─ acquire / structure / plan / finalize
   └─ for unit: runIngest({ unit, noExtract, compileContext })

runIngest                                              未改身份：编译一个 unit 的 agent
runExtract                                             未改身份：源 → artifact
runRebuild                                             薄封装：可选 reset + runCompile({ source: 'all' })
```

`runSerialIngest` **不存在**。`mossbase read` **不存在**（若产品以后要这个动词，只能是 `ingest` 的别名）。MCP 不新增 `run_read`：`run_ingest` 增加 `phase` / `units` / `resume`。

`runIngest` 今日自己 `withVaultLock` + `runInMutation`。`runCompile` **只持** `withVaultLock`，对每个 unit 调 `runIngest` 时传 `noLock` / 已在锁内（或拆出 `runIngestUnlocked`——今日 rebuild 已经套了外层 lock+mutation，这正是要拆开的债）。状态机：unit 的 mutation commit 之后再写 `complete`。

### 8.5 查询：一种 StructuredDoc，不是两条车道

wiki 页和源 artifact 都是「有结构、可按锚点取一段」的文档：

```
StructuredDoc
  get_structure({ target, node_id?, depth? })
  get_span({ target, node_id? | pages? | lines? | t_ms? })
  read_asset({ target, asset_id })          # 仅 artifact
```

`target` 是 wiki 路径 **或** manifest `source_id`。今日的 `get_page_structure` / `read_page({ lines })` 是 `target = 页` 的特例，保留函数名作别名。**不**引入 `get_work` / `get_work_structure` / `get_work_span`。

Query agent 仍是一个。Prompt 改成：点名源/章/页/图时先 `get_structure(source)`，否则走现有 index。没有 Lane A/B/C。

### 8.6 调用关系（接在现有 CLI 上）

```mermaid
sequenceDiagram
  participant CLI as mossbase ingest / rebuild
  participant CC as runCompile
  participant EX as runExtract
  participant ST as buildStructureTree
  participant TN as runTuningPass
  participant IN as runIngest

  CLI->>CC: source, phase, units?, resume
  CC->>EX: acquire → SourceArtifact
  EX-->>CC: artifact
  CC->>ST: flash / deep
  ST-->>CC: tree + CompilationUnit[]
  CC->>TN: outline + list_pages（1 unit 时 = 今日 tuning）
  TN-->>CC: overlay
  loop each pending unit
    CC->>IN: compileContext + span（禁止 readAllSourceText）
    IN-->>CC: status
  end
  CC->>CC: finalize indexes
```

### 8.7 和现有操作的对应

| 用户动作 | v1.0 / 旧草案 | v1.1 |
|----------|---------------|------|
| 一篇文章 | `ingest` | `ingest`（1 unit） |
| 整本书 | **新命令 `read`** | `ingest ./book.pdf`（N unit） |
| 只建目录 | `read --phase index` | `ingest ./book.pdf --phase structure` |
| 续跑第 3–5 章 | `read --chapters 3-5` | `ingest --units 3-5 --resume` |
| 一张图 | M15 短路径 | `ingest ./photo.png`（1 visual unit） |
| 全库重编 | `rebuild` 自己循环 | `rebuild` → `runCompile({ all })` |
| MCP | 新 `run_read` | 现有 `run_ingest` 加字段 |

---

## 9. 源包与 OKF 概念

> **v1.3：** 磁盘上的「源包」就是一个 **View**（加它所来自的 **Resource**）。wiki 里的文件是 **Page**。  
> `Work` / `Chapter` **退出 core**。若 research pack 想要 book-to-okf 风格的摘要页，用 emphasis / pack 词表写普通 Page，runtime 不 `if (type===Chapter)`。  
> 进度：`sources/manifest.yaml` + `.mossbase/compile/<resource-id>.state.json`。实现类型名：`Resource` / `View` / `Span` / `CompileState`。

### Resource 与 View（都不是 OKF）

对齐 pi-llm-wiki 的 `raw/sources/SRC-*/`，映射到 Mossbase 已有路径，不发明第三套目录：

| 源包零件 | 路径 | 进 git？ | 身份 |
|----------|------|----------|------|
| 原件 | `sources/raw/sha256/ab/cd/<hash>.<ext>` | 默认否 | 字节真相 |
| 投影 / IR | `sources/extracted/<source-id>/` | 章 md 是；png/layout 否 | **禁止** `write_page` / `listPages` |
| 注册 | `sources/manifest.yaml` 一条 | 是 | 已有 provenance |
| 结构树 / 进度 | `.mossbase/compile/<id>.{tree,state,overlay}.*` | 树是；state 否 | sidecar，学 OpenKB，不是概念 |

```
vault/
├── sources/
│   ├── manifest.yaml
│   ├── raw/sha256/ab/cd/<hash>.pdf
│   └── extracted/<source-id>/          # SourceArtifact（单 md 仍合法）
│       ├── bundle.yaml
│       ├── text.md
│       ├── layout.json                 # 可分片 layout/
│       ├── chapters/03-linear-algebra.md    # 投影，无 type
│       ├── assets/fig-3-2.png
│       ├── assets/fig-3-2.caption.md   # sidecar 文本，不是概念
│       └── cues.json
├── works/deep-learning.md              # type: Work  门户（仅 units>1）
├── chapters/deep-learning/06.md        # type: Chapter 摘要（仅 units>1）
├── topics/backpropagation.md           # type: Topic   跨章 augment
├── topics/deep-learning-synthesis.md
└── .mossbase/compile/<source-id>.{tree,state,overlay}.*
```

`sources/extracted/.../chapters/` 是 View 里的投影文本，给 agent 读。wiki 里若出现 `chapters/`，那是 pack 自己写的 **Page**，core 不创建、不分支。

### 编译写契约（只写 Page）

| Span ingest 可以写 | 不可以写 |
|--------------------|----------|
| 已有 Page（同 slug augment） | `sources/**`、`.mossbase/**` |
| 新 Page（`list_pages` 确认无近重复） | 把 View 投影全文贴进 wiki |
| 图：Page 正文 `![](…/assets/fig.png)` + `sources[].resource` → **Resource** | 每张图一篇 Page |
| | 把 `View.outline` 物化为目录 Page |

1 个 Span：行为 = 今日 ingest（只写概念 Page）。  
N 个 Span：同样只写概念 Page；`regenerateIndexes` 更新 `index.md`。需要章摘要 / 书门户时，由 **pack emphasis** 决定是否多写几篇 Page——core 没有 `write_chapter_summaries` 开关，也没有 `type: Work` 分支。

### 核心类型

```typescript
// packages/core/src/works/types.ts

export type WorkKind =
  | 'book'
  | 'textbook'
  | 'longform'      // 长文、报告
  | 'serial'        // 系列文章 / crawl
  | 'lecture'       // 幻灯片+讲义
  | 'media';        // 以音视频为主

export type ChapterStatus = 'pending' | 'complete' | 'failed' | 'skipped';
export type WorkStatus =
  | 'pending'
  | 'acquiring'
  | 'indexing'
  | 'planning'
  | 'ingesting'
  | 'complete'
  | 'failed';

export type SplitStrategy =
  | 'structure'     // 默认：由 StructureTree 的 chapter 级节点拆
  | 'heading'
  | 'toc'
  | 'files'
  | 'pages'         // 按物理页窗（扫描件兜底）
  | 'none';

export interface WorkManifest {
  id: string;
  title: string;
  kind: WorkKind;
  source?: string;                 // 原始 URI 或 vault 相对路径
  raw_hash?: string;               // sha256 of bytes
  edition?: string;                // "2nd"
  isbn?: string;
  language?: string;
  supersedes?: string;             // 另一 work id
  bundle_dir: string;              // sources/extracted/<id>
  synthesis_page: string;
  portal_page?: string;            // works/<id>.md

  extract: {
    skill?: string;
    split: SplitStrategy;
    split_pattern?: string;
    max_pages?: number;            // 硬上限，默认 500
    ocr?: 'auto' | 'always' | 'never';
    render_pages?: boolean;        // 是否落页图，默认 auto（扫描件 true）
    keep_layout?: boolean;         // 默认 false — layout.json gitignore
  };

  ingest: {
    emphasis_template: string;
    skip_tuning: 'never' | 'after_first' | 'always';
    max_steps: number;
    skip_validate: boolean;
    max_chapter_chars: number;     // 默认 40_000；超则二次切
    max_chapters?: number;
    max_tokens?: number;
  };

  git: {
    draft_branch: boolean;
    commit_every: number;
  };

  progress: {
    status: WorkStatus;
    draft_branch: string | null;
    completed_chapters: string[];
    failed_chapters: string[];
    last_error: string | null;
    tokens_used?: number;
    pages_indexed?: number;
  };

  chapters: ChapterEntry[];
}

export interface ChapterEntry {
  id: string;                      // "03"
  node_id: string;                 // StructureTree 节点
  title: string;
  path: string;                    // 章 markdown 相对 vault
  status: ChapterStatus;
  physical_pages?: [number, number];
  print_pages?: { start: string; end: string }; // "xiv" | "214" — 与 WorkAnchor.print_page 同型
  asset_ids?: string[];
}

export type BlockKind =
  | 'title'
  | 'heading'
  | 'paragraph'
  | 'list'
  | 'footnote'
  | 'caption'
  | 'definition'
  | 'theorem'
  | 'exercise'
  | 'answer'
  | 'code'
  | 'formula'
  | 'table'
  | 'figure'
  | 'header'
  | 'footer'
  | 'toc'
  | 'unknown';

export interface BBox {
  page: number;                    // 1-based physical
  x: number; y: number; w: number; h: number; // 0–1 normalized
}

export interface LayoutBlock {
  id: string;
  kind: BlockKind;
  text?: string;
  latex?: string;
  html?: string;                   // tables
  bbox?: BBox;
  asset_id?: string;
  reading_order: number;
}

export interface SourceAsset {
  id: string;                      // "fig-3-2"
  kind: 'figure' | 'table' | 'equation' | 'page_image' | 'audio' | 'video' | 'other';
  path: string;                    // 相对 bundle
  caption?: string;
  latex?: string;
  page?: number;
  bbox?: BBox;
  transcript_cue?: { start_ms: number; end_ms: number };
  sha256: string;
}

export interface SourceBundle {
  work_id: string;
  source_uri: string;
  raw_path?: string;
  raw_hash: string;
  extract_skill?: string;
  extracted_at: string;
  page_count?: number;
  duration_ms?: number;
  text_path?: string;
  layout_path?: string;            // layout.json or dir
  assets: SourceAsset[];
  cues_path?: string;
  quality_status: 'ok' | 'needs_manual_review';
  quality_issues?: string[];
}

export interface StructureNode {
  node_id: string;                 // 4-digit DFS like PageIndex, or dotted "03.02"
  title: string;
  kind: 'work' | 'part' | 'chapter' | 'section' | 'exercise_set' | 'asset_group';
  start: WorkAnchor;
  end: WorkAnchor;
  summary?: string;
  key_items?: string[];
  asset_ids?: string[];
  children: StructureNode[];
}

export interface WorkAnchor {
  physical_page?: number;
  print_page?: string;             // "xiv" | "214"；印刷页一律 string
  line?: number;                   // in chapter md
  t_ms?: number;                   // media
  block_id?: string;
}

export interface StructureTree {
  work_id: string;
  title: string;
  page_count?: number;
  print_page_offset?: number;      // print = physical + offset
  built_by: 'flash' | 'deep';
  structure: StructureNode[];
}

/** 有界读取窗口，对应 PageIndex get_page_content / LlamaIndex window */
export interface WorkSpan {
  work_id: string;
  node_id?: string;
  pages?: string;                  // 印刷页或物理页，见 resolveWorkSpan
  lines?: string;                  // "10-40" in a chapter file
  t_ms?: [number, number];
  include_assets?: boolean;
}

/**
 * resolveWorkSpan — 单一实现，get_work_span 与 serial ingest 预加载共用。
 *
 * 优先级（高 → 低；同时给了多项时只用最高项，其余忽略并 warning）：
 *   1. node_id
 *   2. pages
 *   3. lines（必须能解析到唯一章文件：有 node_id 的章，或全书仅一章）
 *   4. t_ms（仅 media work）
 *
 * pages 解析：
 *   a. 用 StructureTree.print_page_offset：print = physical + offset
 *      罗马数字前言（/^[ivxlcdm]+$/i）只查 WorkAnchor.print_page 字符串，不算 offset。
 *   b. 若 bundle 有 layout.json（或 layout/*.json 且 --keep-layout / extract.keep_layout）：
 *      收集 physical_page ∈ 范围的 LayoutBlock，按 reading_order 拼 text。
 *   c. 否则扫章 md 的 `<!-- moss:anchor page=N ... -->`（N = physical_page）。
 *   d. layout 缺失且无锚点：返回该章全文（截断到 max_chapter_chars）+ truncated=true。
 *      不抛错 — 无 skill PDF 必须还能读。
 *
 * 截断：拼出文本 > 32_768 字符则切尾，truncated=true。
 * include_assets：附上节点/页范围内的 SourceAsset（caption + vault-relative path，无字节）。
 */

export interface WorkSpanContent {
  work_id: string;
  node_id?: string;
  title?: string;
  text: string;
  anchors: WorkAnchor[];
  assets: SourceAsset[];
  truncated: boolean;
}
```

### 与 OKF page 的映射

上游 type 不注册。本设计采用的词表（schema-pack 只文档化，不新增 pack）：

| 对象 | 是什么 | 默认路径 | 谁写 |
|------|--------|----------|------|
| 概念 Page | OKF，pack 的 `Topic`/`Concept` | `topics/` | **主产物**，跨 Span augment |
| 综合 Page | 普通 Topic | `topics/<id>-synthesis.md` | plan 骨架 + 各 Span（pack 约定） |
| 书门户 / 章摘要 | **可选** Page，type 由 pack 定 | pack 说了算 | emphasis，不是 core |
| 图/表 | 不是 Page | View `assets/` + 概念正文引用 | caption 留在 View |

core 不创建 `works/`、`chapters/` 目录。research pack 若采用 book-to-okf 词表，在 `instructions.md` / overlay 里写即可。

frontmatter 扩展（OKF 允许未知 key）。**不**在 `write_page` 上 Zod-parse `sources[]`（`validateForWrite` 仍只查 type/title/description；OPT-17 仍是提案）。serial 路径用下面的 `sourceRefSchema` 做 **lint + prompt 清单**，不挡写入。

```yaml
---
type: Topic
title: Backpropagation
sources:
  - source_id: deep-learning-u06
    resource: sources/raw/sha256/ab/cd/<hash>.pdf   # 原件，不是章 md（靠向 OKF v0.2）
    work_id: deep-learning
    chapter_id: "06"
    node_id: "06.03"
    pages: "214-218"
    asset_id: fig-6-4
    section: "6.3 Backprop"
verified_at: 2026-08-13T00:00:00.000Z
---
```

`SourceRef`（`okf/types.ts`）扩展：

```typescript
export interface SourceRef {
  source_id: string;               // 每 unit 唯一：{sourceId}-u{unitId}
  section?: string;
  resource?: string;               // 原件 URI 或 vault 相对路径（OKF v0.2）
  work_id?: string;
  chapter_id?: string;
  node_id?: string;
  pages?: string;
  asset_id?: string;
  t_ms?: [number, number];
}

// packages/core/src/compile/source-ref.ts — lint / 测试用，不接入 write_page
export const sourceRefSchema = z.object({
  source_id: z.string().min(1),
  section: z.string().optional(),
  resource: z.string().optional(),
  work_id: z.string().optional(),
  chapter_id: z.string().optional(),
  node_id: z.string().optional(),
  pages: z.string().optional(),
  asset_id: z.string().optional(),
  t_ms: z.tuple([z.number(), z.number()]).optional(),
});
```

**`mergeAugmentSources` 只按 `source_id` 合并**（`policies/augment.ts`）。因此每个 unit 必须有自己的 `source_id`：`{sourceId}-u{unitId}`，例如 `deep-learning-u06`。全书不得共用一个 `source_id`，否则后一章的 `pages`/`asset_id` 会盖住前一章。

`SourceManifestEntry` 同步增加 `work_id` / `chapter_id` / `asset_id`。

### 页数与存储预算（400 页教材目标）

| 项目 | 估计 | 策略 |
|------|------|------|
| 原始 PDF | 15–60 MB | `sources/raw/sha256/...`；**默认 gitignore**；manifest 留 hash |
| 页图 150dpi（可选） | ~100 MB | 仅 `ocr=always` 或扫描件；gitignore |
| 抽出图/表资产 | 10–40 MB | 同 bundle `assets/`；gitignore 二进制，保留 `.caption.md` / `.html` / `.tex` |
| 章 Markdown | 2–6 MB | **进 git** |
| `layout.json` | 5–25 MB 全量 / 可分片 | 默认 gitignore；`works.extract.keep_layout` 或 CLI `--keep-layout` 时进 git |
| `tree.json` | < 1 MB | **进 git** |
| 编译 wiki | 3–10 MB | **进 git** |
| Extract LLM tokens | 0（本地 skill） | 默认 |
| Deep 结构修复 | < 100k tokens | 可选 |
| Book tuning | < 20k tokens | 一次 |
| 20 章 ingest | 1.6–4M tokens | `max_chapter_chars=40k` + skip_tuning after_first |
| 端到端墙钟 | extract 5–25 min + ingest 1.5–4 h | resume 必开 |
| 章失败率 | 首遍 < 10%，`--retry-failed` 后 < 2% | 隔离 |

成本控制开关：`works.ingest.max_chapters`、`works.ingest.max_tokens`、`extract.max_pages`、`--phase index`、`--chapters 3-5`、`--keep-layout`。`max_tokens` 在 **下一章开始前** 检查，超限抛 `MossbaseError('BUDGET_EXCEEDED')`（新增 ErrorCode），已完成章保留。

---

## 10. 长文本：采集、索引、查询

### 1. 采集：如何变成可编译源

| 输入 | extract_kind（扩展） | 默认路径 |
|------|----------------------|----------|
| 数字 PDF | `pdf`（若 skill 产出 layout 则 meta 标 `layout-pdf`） | skill → Docling/MinerU；无 skill → `fallback-extract.ts` 页窗 bundle（`\f` 或 `numpages` 均分）+ `needs_manual_review` |
| 扫描 PDF | `pdf` + `ocr: always` | skill 必须 OCR；无 skill 则拒绝并提示 |
| EPUB | `epub` | **P1 官方 skill only**。无 skill → `EXTRACT_ERROR`（与今日 audio/video 同形）。**无** Node fast-path |
| MOBI/AZW | （先转 EPUB） | 文档说明用 Calibre；core 不捆绑、不解析 |
| 网页长文 | `web` | 现有 Readability / skill |
| 系列文章 | `web-crawl` | 现有 crawl `pages[]` **升级为 Work `kind: serial`**，每页一章 |
| 纯 Markdown 书 | `markdown` | 跳过 extract；heading/files split |
| 图片（单张/目录） | `image` | 见 Multimodal |
| 音视频 | `audio` / `video` | P1 skill |

版式 / 目录 / 页码 / 图表保留规则：

1. Extract skill 的输出契约从「写一个 md」升级为「写一个 bundle 目录」。现有单文件 md **仍合法**（短文）；`runExtract` 若看到目录 + `bundle.yaml` 则按 bundle 处理。
2. `layout.json` 保留 block kind、reading order、bbox、page。这是页码与图表的真相源。
3. 章 Markdown 在块位置插入稳定锚。图/表 **只使用一种引用语法**（禁止 `[@fig:3.2]`）：

```markdown
<!-- moss:anchor page=214 block=b-1842 -->
## 6.3 Backpropagation

训练循环见图 [6.4](../assets/fig-6-4.png)。
<!-- moss:asset fig-6-4 -->
```

wiki 编译页用同样的 Markdown 图片/链接，路径改成从该页出发的 file-relative 路径，指向 `sources/extracted/<id>/assets/fig-6-4.png`。caption 始终在 `fig-6-4.caption.md`（进 git）；png 默认 gitignore，clone 后图片可断、文字仍在。

4. 页眉页脚在 flash 阶段标记 `header`/`footer`，**不进入章 md**，避免污染 ingest。

内置 PDF 降级（无 skill）必须改变：

```typescript
// fallback 仍可用 pdf-parse，但必须按页切开并写入假 LayoutIR
// 每页一个 paragraph block，physical_page = i
// quality_status = 'needs_manual_review'
```

`FileSourceAdapter` 仍给 ingest 提供 `text`；长 Work 的 ingest **不再走 adapter 读全书**，而走 `readWorkSpan`。

### 2. 索引：结构树是编译的前置/并行层

```typescript
// packages/core/src/works/structure-tree.ts

export interface BuildStructureOptions {
  vaultRoot: string;
  bundle: SourceBundle;
  mode?: 'flash' | 'deep' | 'auto';  // auto: flash，若无 chapter 级节点再 deep
  model?: ModelSpec;                 // deep only
}

export function buildStructureTree(
  opts: BuildStructureOptions,
): Promise<StructureTree>;
```

**flash（默认，无 LLM）优先级（P0-core 保证 heading + 页窗）：**

1. 若 `layout.json` 存在：文前 TOC 块 / 内嵌 outline 标题 + `print_page_offset`（P0-skill）
2. 章 Markdown 的 ATX 标题（`#` / `##`）
3. 页窗（每 N 物理页一节点，N 默认 10）— 无 skill PDF 的唯一结构

EPUB nav **不**在 P0 flash 里实现（无 core EPUB 解析器）。P1 EPUB skill 写出带标题的章 md 后，flash 走第 2 步。

**deep（可选）：** 复用 PageIndex 的 TOC verify + 大节点拆分 + 节点摘要。只把 **标题列表和抽样页** 送进 LLM，包在 `wrapUserContent` 里（OPT-11）。摘要模型用 `flash_model`。

**树与 wiki 的关系（关键决策）：**

- 树回答「书里在哪」。
- wiki 回答「我们相信什么、概念如何相连」。
- 查询两者都看。树 **不** 写入 `topics/` 当目录页替代（避免和 `index.md` 双源）。门户页用树渲染一份人读 TOC。

`splitChapters` 改为结构树的投影：

```typescript
export function splitChaptersFromTree(opts: {
  tree: StructureTree;
  bundleDir: string;
  maxChars: number;
  minChars: number;
}): ChapterEntry[];
```

chapter 级 = `kind: 'chapter'`，若没有 chapter 则用 `part`，再没有则用 depth=1 节点。超 `maxChars` 的章按子 section 二次切，父子留在树上（auto-merge 语义）。

### 3. 查询：同一套 StructuredDoc

不改 query agent 身份，也不加 Work 车道。把 OPT-14 从「wiki 页」推广到「页或源」：

```typescript
get_structure({ target: string, node_id?: string, depth?: number })
get_span({
  target: string,                  // wiki 路径或 manifest source_id
  node_id?: string,
  pages?: string,
  lines?: string,
  t_ms?: [number, number],
  include_assets?: boolean,
})
read_asset({ target: string, asset_id: string, mode?: 'caption' | 'text' | 'path' })
```

`get_page_structure` / `read_page({ lines })` 保留为 `target = 页` 的别名。

`query.md` 工作流：

1. `read_index`
2. 问题点名源/章/页/图 → `get_structure(source_id)`
3. 否则 `search_kb`（`isWikiPagePath`）
4. 候选 wiki 页走现有别名工具
5. 需要原文 → `get_span`；引用同时写 wiki 路径与 `pages` / `asset_id`
6. 多跳：wiki 链接优先；不够再回树上邻接节

与 M17 hybrid：`search.strategy`（不是 `search.mode`）。hybrid 只索引 wiki 页 + 源节点 title/summary，不索引章全文。

### 4. 可恢复性与成本

复用已有：`withVaultLock` + 每章 `runIngest` 自带的 `runInMutation` + extract cache。

多 unit 时的编排（1 unit 时这些开关大多不出现，行为 = 今日 ingest）：

| 机制 | 实现 |
|------|------|
| unit 状态 | `.mossbase/compile/<source-id>.state.json`；`resume` 跳过 complete |
| 失败隔离 | 单 unit `runIngest` try/catch；默认 `stopOnError: false` |
| 草稿分支 | `createDraftBranchName(\`ingest-${sourceId}\`)`。已有其它 ingest draft 且非 `--resume` → 拒绝 |
| mutation | **`runCompile` 只持 `withVaultLock`**。今日 `runRebuild` 外层 mutation 是要拆的债 |
| 状态机 | ingest 返回后再写 unit `complete` |
| `--phase structure` | 停在树，可手修再 `--phase compile` |
| token | `Σ (usage.input+output)`；超限在下一 unit 前抛 `BUDGET_EXCEEDED` |
| 锁 | MCP 按 unit 取放。Query 无锁 |

### 5. 教材场景

- **目录驱动 vs 启发式：** 默认 `split: structure`。有 TOC/outline → 目录驱动；否则 heading；再否则 pages。用户可 `--phase split` 后编辑 manifest。
- **练习/定义/定理：** flash 用规则（行首 “Definition 3.1”、“习题”、“Theorem”）。深标为 P1。编译 emphasis：定义框优先进概念页；习题默认不单独建页，除非 `works.ingest.exercises: true`。
- **版次：** `edition` + `supersedes`。新版建新 work，book-tuning 读旧门户页，要求 **augment 同 slug 概念并标注变更**，禁止复制一整棵 topics。
- **系列文章：** crawl `pages[]` 直接变成 chapters，`kind: serial`，无页码则用 `line` 锚。

### 编排接口（抬升 ingest，不新增入口）

```typescript
// packages/core/src/engine/compile-runner.ts

export type CompilePhase =
  | 'auto'
  | 'acquire'    // = extract
  | 'structure'  // 建树 + 投影 CompilationUnit[]
  | 'plan'       // = 今日 tuning；1 unit 时行为不变
  | 'compile'    // runIngest × pending units
  | 'finalize';

export interface CompileOptions {
  vaultRoot: string;
  source: string | 'all';           // 'all' = rebuild 路径
  phase?: CompilePhase;
  resume?: boolean;                 // 多 unit 时默认 true；1 unit 保持今日语义
  retryFailed?: boolean;
  stopOnError?: boolean;
  units?: string;                   // "3-5" | "03,07"；1 unit 源忽略
  noDraft?: boolean;
  noCache?: boolean;
  skipDeepIndex?: boolean;
  maxUnits?: number;
  maxTokens?: number;
  keepLayout?: boolean;
  reset?: boolean;                  // 仅 source==='all'（rebuild）
  model?: ModelSpec;
  abortSignal?: AbortSignal;
  onUnitStart?: (unit: CompilationUnit, index: number, total: number) => void;
  onUnitComplete?: (
    unit: CompilationUnit,
    result: IngestRunResult,
    index: number,
    total: number,
  ) => void;
  onWarning?: (message: string) => void;
}

export interface CompileReport {
  sourceId: string | 'all';
  phasesRun: CompilePhase[];
  unitsTotal: number;
  unitsComplete: number;
  unitsFailed: string[];
  treePath?: string;
  draftBranch?: string;
  tokensUsed?: number;
  results: Array<{
    unitId: string;
    status: 'complete' | 'incomplete' | 'rejected' | 'skipped' | 'error';
    affects?: string[];
  }>;
}

export function runCompile(opts: CompileOptions): Promise<CompileReport>;
```

`runIngest` 的公开签名保留，供 1 unit 与测试。CLI `mossbase ingest` 改为调 `runCompile`。`runRebuild` 调 `runCompile({ source: 'all', reset })`。

每章 `runIngest`：

```typescript
await runIngest({
  vaultRoot,
  source: chapter.path,
  kind: 'file',
  noExtract: true,
  skipTuning: bookTuningDone,
  skipValidate: manifest.ingest.skip_validate,
  qualityOverlay: bookOverlay,
  emphasis: renderTemplate(manifest.ingest.emphasis_template, ctx),
  noDraft: true,
  // NEW fields on IngestRunOptions:
  compileContext: {
    sourceId: manifest.id,
    unitId: chapter.id,
    nodeId: chapter.node_id,
    synthesisPage: manifest.synthesis_page,
    span: { source_id: manifest.id, node_id: chapter.node_id },
  },
  maxSteps: manifest.ingest.max_steps,
});
```

`IngestRunOptions` 增加可选 `compileContext` 与 `maxSteps`（后者今天只能靠 vault `agent.max_steps`，必须 overlay）。`ingest-runner` 若有 `compileContext`：**禁止** `readAllSourceText` 灌全书；改为 `resolveSpan(compileContext.span)` 文本（截断到 `max_unit_chars`）wrap 进 prompt，并注入 `{{compile_context}}`。1 unit 且无显式 span 时，行为与今日 `readAllSourceText` 等价。

`get_structure` / `read_asset` **不能**在 PR 9 塞进 `pick-tools.ts`：那时它们还不在 `TOOL_NAMES`。多 unit ingest 的工具副本在 **PR 10** 与 `registry.ts` 一起加。

`{{compile_context}}` 清单（写进 `ingest.md`）：

```
## Compile context
Source {{source_id}} unit {{unit_id}} (node {{node_id}}).
- Do not write_page any path under sources/ or .mossbase/.
- This span is INPUT. Do not copy it into the wiki.
- Augment existing topics/; never invent a second slug for a concept already in list_pages.
- Frontmatter sources[] must include
    source_id: {{source_id}}-u{{unit_id}}
    resource: {{original_resource}}
    work_id, chapter_id, node_id, pages.
  Add asset_id when you cite a figure/table.
- Update {{synthesis_page}} subsection for this span only, if that page exists.
- Do not create works/ or chapters/ paths unless the pack overlay explicitly asks.
- Figures: markdown image to the vault-relative asset; caption lives on the concept page.
```

`runBookTuning` 输入改为结构树 outline（title+summary+页码，目标 < 16k tokens）+ `list_pages`，**不读首章 16KB 正文**（正文会带进噪声并在无 TOC 时失效）。

---

## 11. 多模态

### P0 / P1 / P2

| 优先级 | 模态 | 交付 |
|--------|------|------|
| **P0-core** | MD / 已拆章文件；页窗 PDF fallback；wiki glob；Work 工具 | Phase 2a 主线，**无 Python 依赖** |
| **P0-skill** | 版式 PDF 的图/表/公式 + 印刷页码 | 官方 stub skill + Docling/MinerU 映射（下文）；无 skill 不承诺章级引用 |
| **P0-core** | 散图短路径 | `FileSourceAdapter` 扩扩展名 + 可选 caption；`vision_model: null` |
| **P1** | EPUB（官方 skill，不进 core 解析器）；扫描 OCR；音频转写 | skill + 契约 |
| **P1** | 表格双投影（GFM + 截图） | 随 P0-skill |
| **P2** | 视频抽帧；ColPali；云 VL 整页问答；教材第 2 版 `supersedes` 规则 | M17 之后 |
| **不做** | Audio Overview；实时语音输入；手写批改 | — |

### 资产存储与 git

沿用并 **统一** `archive-original.ts`，废弃 M15 的 `sources/raw/images/` 分叉。

```
sources/raw/sha256/<aa>/<bb>/<sha256><ext>
```

- 指针在 `bundle.yaml` / `manifest.yaml` / `SourceAsset.sha256`。
- 默认 `.gitignore`：

```
sources/raw/
sources/extracted/**/assets/*.png
sources/extracted/**/assets/*.jpg
sources/extracted/**/assets/*.webp
sources/extracted/**/layout.json
sources/extracted/**/layout/
.mossbase/works/*.state.json
```

- **进 git：** 章 md、caption md、GFM/HTML 表、`.tex`、tree.json、work yaml、wiki。
- LFS：**不作为默认**。需要时用户自己配；文档给一段可选规则。
- 去重：已有 `hashFileContent`；同一图在书中出现两次只存一份，asset id 可多对一 hash。
- 体积护栏：`assets.max_bytes_per_file` 默认 8 MiB；页图总预算 `assets.max_page_images` 默认 0（数字 PDF）/ 页数（扫描件）。

### 表示层（可编译投影）

| 模态 | 进 vault（人/agent 读） | sidecar（机器） | 不进 git |
|------|-------------------------|-----------------|----------|
| 正文 | 章 Markdown | layout blocks | — |
| 图 | caption md + wiki `![]` | png + bbox | png |
| 表 | GFM 或 HTML 片段 | 原表截图 + bbox | 截图 |
| 公式 | `$...$` / `$$...$$` | `.tex` + bbox | — |
| 扫描页 | OCR 文本进章 md | page_image | 页图 |
| 音频 | 转写 md（段级时间戳） | `cues.json` | wav/mp3 |
| 视频 | 音轨转写；P2 关键帧 caption | cues + 关键帧 | 视频文件 |

### 提取 vs 理解

```mermaid
flowchart LR
  A[字节] --> B{数字文本层?}
  B -->|是| C[确定性解析：PDF skill 或 PDF fallback 页窗]
  B -->|否 扫描/图| D[OCR skill]
  C --> E[LayoutIR + 文本 + 资产]
  D --> E
  E --> F[flash 结构树]
  E --> G[caption: 规则先用图注]
  G -->|图注缺失且 vision 开启| H[单资产 VL describe]
  H --> I[caption.md]
  G -->|默认| I
```

禁止：用 VL 从整书生成「理解后的书」再 ingest。VL 只填 **缺失的 caption**。

配置：

```yaml
# .mossbase/config.yaml
works:
  images:
    vision_model: null          # 默认关；刻意覆盖 M15.1.5
    max_describe: 20            # 单次 work 最多描述 N 张缺 caption 的图
  extract:
    keep_layout: false
  ingest:
    max_chapters: null
    max_tokens: null

assets:
  max_bytes_per_file: 8388608
  max_page_images: 0
  gitignore_binaries: true
```

### 跨模态引用与 provenance

wiki 正文：

```markdown
训练循环见图 [6.4](../sources/extracted/deep-learning/assets/fig-6-4.png)。

# Citations
- [Deep Learning §6.3 pp.214–218](../works/deep-learning.md) · fig-6-4
```

frontmatter `sources[]` 带 `work_id` / `pages` / `asset_id`。lint 新增：

- `UNKNOWN_WORK_REF`：`work_id` 不在 `sources/works/`
- `UNKNOWN_ASSET_REF`：`asset_id` 不在 bundle
- `WORK_CHAPTER_INCOMPLETE`：work status=complete 但仍有 failed 章（error）

### 跨模态查询

| 用户意图 | P0 实现 | P2 |
|----------|---------|----|
| 纯文本找图 | grep caption + 结构树 `asset_ids` + `read_asset` | ColPali |
| 以图搜笔记 | 不算 P0（把图 ingest 为 image work，描述后走文本） | 图 embedding |
| 「第 3 章那张架构图说了什么」 | `get_structure(source)` 找 ch.3 → 列出 figure → caption | 把页图送 VL |

### 统一，不拼接

教材 PDF 走 Acquire → Bundle（含 assets）→ Tree（节点挂 `asset_ids`）→ 章 ingest（emphasis 要求处理本章 `asset_ids`）。M15 的「独立图片 ingest」变成：**无 work 的散图** 走短路径 `runIngest` + `extract_kind: image`（先扩 `FileSourceAdapter.SUPPORTED_EXTENSIONS`）。两条路径共享 `SourceAsset` 与 `archive-original`。

### P0-skill：Docling / MinerU → LayoutIR（可实现映射）

官方 skill **不**在 core 里跑 Python。skill 把工具 JSON 写到 bundle，core 提供确定性转换：

```typescript
// packages/core/src/works/from-docling.ts
export function layoutIrFromDocling(doc: unknown): {
  blocks: LayoutBlock[];
  assets: Omit<SourceAsset, 'sha256'>[];
};

// packages/core/src/works/from-mineru.ts
export function layoutIrFromMinerU(middleJson: unknown): {
  blocks: LayoutBlock[];
  assets: Omit<SourceAsset, 'sha256'>[];
};
```

| LayoutBlock.kind | Docling `label`（export JSON texts/groups） | MinerU `type` / `category` |
|------------------|---------------------------------------------|----------------------------|
| `title` | `title` | `title` |
| `heading` | `section_header` | `title` / `text` with heading flag |
| `paragraph` | `text` / `paragraph` | `text` |
| `list` | `list_item` | `list` |
| `caption` | `caption` | `image_caption` / `table_caption` |
| `footnote` | `footnote` | `footnote` |
| `formula` | `formula` | `equation` |
| `table` | `table` | `table` |
| `figure` | `picture` | `image` |
| `header` | `page_header` | `header` |
| `footer` | `page_footer` | `footer` |
| `code` | `code` | `code` |
| `toc` | `text` on pages flagged TOC | `toc` |

bbox：Docling `prov[0].bbox` `{l,t,r,b}` 像素 → 除以 page size 得 0–1；`page` = `prov[0].page_no`（1-based）。MinerU 用 `page_idx`（0-based）+1。公式 `latex` 取 Docling `text` / MinerU `latex`。表 `html` 取导出 HTML。图片：skill 把裁剪文件放到 `assets/fig-<page>-<n>.png`，转换器只写相对 path + caption。

验收 fixture（检入 `packages/core/test/fixtures/works/docling-sample.json`，3 页含 1 图 1 表 1 公式）：`layoutIrFromDocling` 产出稳定 `LayoutBlock[]`。无本机 Docling 也能跑单测。无 skill 的用户读真实教材时，文档写明「安装 skill 或接受页窗降级」。

### 隐私 / 本地优先

1. 默认：解析与 OCR 本地 skill；`vision_model: null`。
2. 云 VL：仅发送 **单张资产图或单页渲染**，日志记 `asset_id` + hash，禁止把 raw PDF 当附件。
3. 无 API：flash 树 + 无 caption 图以文件名/附近正文为描述；query 承认「图未描述」。
4. Extract `bash` 今日只有可执行文件白名单（`safe-shell.ts`）。OPT-19（`extraction.allowed_hosts`）仍是 **optimization-proposal backlog，未实现**。在 OPT-19 落地前，**不得**发布会把整本 PDF POST 到云端的官方 skill。

---

## 12. API / 接口变更

### ErrorCode

`packages/core/src/errors.ts` 增加 `'BUDGET_EXCEEDED'`。超 `max_pages` / `max_tokens` / `max_chapters` 用它，不用 `INVALID_ARGUMENT` 冒充预算。CLI 映射到 `ExitCode.USER_ERROR`。部分失败仍是 CLI `PARTIAL_FAILURE`，core 不发明同名 error code。

### 保留的现有 API

- `runExtract` / `runIngest` / `runQuery` / `runLint` / `runValidate` / `runTuningPass`
- `get_page_structure` / `read_page({ lines })`
- MCP capability 三级
- 不新增 Agent 种类

### `ExtractKind` 扩展

```typescript
export type ExtractKind =
  | 'web'
  | 'web-crawl'
  | 'github'
  | 'pdf'
  | 'epub'
  | 'markdown'
  | 'text'
  | 'image'
  | 'audio'
  | 'video'
  | 'unknown';
```

`infer-extract-kind.ts` 增加 `.epub` / `.mobi` / 图片扩展名。`.epub` 无 skill → `EXTRACT_ERROR`（不解析）。`.mobi` 无 skill → `EXTRACT_ERROR`，文案要求先转 EPUB。图片见 PR 14（`source-file.ts`）。

### `IngestRunOptions` 增量

```typescript
compileContext?: {
  sourceId: string;
  unitId: string;
  nodeId: string;
  synthesisPage?: string;
  span: SourceSpan;
};
maxSteps?: number;
```

### `runExtract` 增量

当输出是目录时 `ExtractRunResult.outputPath` 指向 bundle 根；`meta` 增加可选 `bundle?: SourceBundle`。向后兼容单 md。

### CLI

不新增命令。扩展现有 `mossbase ingest`：

```bash
mossbase ingest ./article.md
mossbase ingest ./book.pdf
mossbase ingest ./book.pdf --phase structure
mossbase ingest ./book.pdf --phase compile --resume
mossbase ingest ./book.pdf --units 3-5
mossbase ingest ./book.pdf --retry-failed
mossbase ingest ./book.pdf --dry-run
mossbase ingest ./book.pdf --keep-layout
mossbase ingest ./book.pdf --max-units 5 --max-tokens 500000
mossbase ingest ./photo.png
mossbase rebuild                                          # runCompile({ source: 'all' })
```

部分失败：CLI 退出码 `ExitCode.PARTIAL_FAILURE`（`apps/cli/src/exit-codes.ts` = 8），**不是** `MossbaseError` code。超预算：`MossbaseError('BUDGET_EXCEEDED')`，CLI 映射为 `ExitCode.USER_ERROR`（1）。

### MCP

```typescript
// packages/core/src/tools/mcp-schemas.ts
// 扩展现有 runIngestSchema，不新增 run_read
// 增量字段：
phase: z.enum(['auto', 'acquire', 'structure', 'plan', 'compile', 'finalize']).optional(),
resume: z.boolean().optional(),
retryFailed: z.boolean().optional(),
units: z.string().optional(),
keepLayout: z.boolean().optional(),
maxUnits: z.number().int().positive().optional(),
maxTokens: z.number().int().positive().optional(),

// packages/mcp/src/mcp-jobs.ts — 仍是 type: 'ingest'
// result 用 CompileReport（1 unit 时 unitsTotal=1，兼容旧 IngestRunResult 字段）
unitProgress?: { done: number; total: number; current?: string };

### Shell

不增加 `case 'read'`。现有 ingest intent 识别路径时加上 `epub|png|jpe?g|webp`。

### 配置（`vault-config.ts`）

```typescript
export const compileConfigSchema = z.object({
  portal_dir: z.string().default('works'),   // 仅多 unit 门户页，不是第二注册表
  default_synthesis_dir: z.string().default('topics'),
  default_split: z.enum(['structure', 'heading', 'toc', 'files', 'pages', 'none']).default('structure'),
  extract: z.object({
    max_pages: z.number().int().positive().default(500),
    ocr: z.enum(['auto', 'always', 'never']).default('auto'),
    render_pages: z.enum(['auto', 'always', 'never']).default('auto'),
    keep_layout: z.boolean().default(false),
  }).default({}),
  ingest: z.object({
    skip_tuning: z.enum(['never', 'after_first', 'always']).default('after_first'),
    max_steps: z.number().int().positive().default(80),
    max_unit_chars: z.number().int().positive().default(40_000),
    max_units: z.number().int().positive().optional(),
    max_tokens: z.number().int().positive().optional(),
    write_chapter_summaries: z.boolean().optional(), // 默认：units>1 为 true
    exercises: z.boolean().default(false),
  }).default({}),
  git: z.object({
    commit_every: z.number().int().min(0).default(0),
  }).default({}),
  index: z.object({
    mode: z.enum(['flash', 'deep', 'auto']).default('auto'),
  }).default({}),
});

export const assetsConfigSchema = z.object({
  max_bytes_per_file: z.number().int().positive().default(8 * 1024 * 1024),
  max_page_images: z.number().int().min(0).default(0),
  gitignore_binaries: z.boolean().default(true),
});

export const worksImagesConfigSchema = z.object({
  vision_model: modelSpecSchema.nullable().optional(),
  max_describe: z.number().int().min(0).default(20),
});
```

`worksConfigSchema` 增加 `images: worksImagesConfigSchema.default({})`。**不要**新建顶层 `ingest.images`（与 `works.ingest` 撞名）。`works.images.vision_model` 默认 `null`，刻意覆盖 phase-2-plan M15.1.5。

### `search_kb` / Query tools

见上文；`QUERY_TOOL_NAMES` 扩为：

```typescript
export const QUERY_TOOL_NAMES = [
  'read_page',            // 别名：get_span({ target: page, lines })
  'get_page_structure',   // 别名：get_structure({ target: page })
  'read_index',
  'search_kb',
  'get_structure',        // target = 页路径 | source_id
  'get_span',
  'read_asset',
] as const;
```

多 unit ingest 额外允许 `get_structure` / `read_asset`（只读）。**没有** `get_work_*`。

---

## 13. 数据模型变更

- OKF 格式本身不改 delimiter；只扩展可选 frontmatter。
- `sources/manifest.yaml` 条目增量字段，旧条目仍合法。
- 迁移：无。空 `packages/core/src/works/` 新建。旧 vault 无 works 时 query 工具返回空列表。
- schema-pack `research` / `personal` README 增加「PDF 放哪、ingest 怎么跑、Chapter/Work 词表」；**不**新增 pack。
- `docs/okf-spec.md` 增补 `Work` / `Chapter` type、`SourceRef.resource`、源包不是概念。
- 代码落在 `packages/core/src/compile/`，不新建 `works/` 子系统。

---

## 14. 否决的替代方案

### A. 纯 PageIndex，不做编译（OpenKB 路线）

- **做法：** 书 → 树 → query 只在树上推理；wiki 只写 summary。
- **优点：** 实现快、引用页码天然、成本低于逐章 ingest。
- **缺点：** 放弃 Mossbase 内核（概念交叉链接、lint、跨源累积）。与 `mossbase-vs-openkb.md` 的代差策略相反。
- **否决：** 树是必要层，不是产品。

### B. 纯向量库 / ColPali-first

- **做法：** 页图进 ColPali，query 页级检索再 VL 作答。
- **优点：** 图/表问题最强；ingestion 极简。
- **缺点：** GPU/索引体积；不可 git diff；无编译累积；与「文件即数据库」冲突；无 API/GPU 用户零能力。
- **否决为 P0。** P2 可选定位器。

### C. 每书一个 schema pack

- **做法：** `schema-packs/library` 固定 `works/` `chapters/` 约定。
- **优点：** 目录清晰。
- **缺点：** 与「pack 解决领域约定、Read 解决编排」正交性冲突；用户要为读书换 pack。
- **否决为首要机制。** 门户目录用 `config.works.portal_dir` 即可。

### D. 把多模态外包给外部 indexer

- **做法：** 调用 LlamaParse / Unstructured Cloud，vault 只存 URL。
- **优点：** 解析质量外包。
- **缺点：** 整书上云、不可复现、离线失败、provenance 断裂。
- **否决为默认。** 允许用户 skill 调用，但 bundle 必须落本地。

### E. 原 serial-read 草案：新增 `read` 路径，多模态 M15 再挂

- **做法：** 第 8 种操作 + heading split + 图片短路径。
- **优点：** 与 phase-2-plan 字面一致。
- **缺点：** 第四套编排器；教材和图仍是两条路；1 unit 与 N unit 行为分叉。
- **否决。** 抬升 ingest，不新增长命令。

### F. 只加 `runSerialIngest`，CLI 仍叫 `ingest`（v1.0 折中）

- **做法：** 数据面用 Bundle/Tree，但 runner 与 ingest 并列。
- **优点：** 改动面小于 `runCompile` 收编 rebuild。
- **缺点：** rebuild 仍是第三套循环；锁/mutation 债留下。
- **否决。** 编排器必须只剩一个。

### G. OKFy 式「一文件 / 一章 = 一概念」

- **做法：** 每章投影加 `type` 后当 wiki 页；或一本书一篇巨型概念。
- **优点：** 实现最少；OKFy 对文档站够用。
- **缺点：** 无跨章累积；400 页教材变成 400 个互不 augment 的巨页；章 md 缺 type 则整库不再 conformant。
- **否决为教材路径。** 短网页 1 unit 看起来像 1:1，那是退化，不是模型。

---

## 15. 安全与隐私

| 威胁 | 缓解 |
|------|------|
| 整书被云 VL/OCR 上传 | 默认本地；云调用仅单资产；审计 log |
| 教材 PDF 含提示注入 | 已有 `wrapUserContent` + `assertNoInjection`；结构 deep 与 ingest 必须走同一包装 |
| Extract skill 任意 bash | 现有沙箱 + 输出目录白名单；bundle 写入仍限 `extraction.output_dir` |
| 资产路径穿越 | `read_asset` / `get_work_span` 用 `path-safety`，只允许 bundle 内。`read_asset` **只返回 vault-relative 路径**，禁止绝对文件系统路径（MCP 泄路径） |
| 巨型 layout.json 进 prompt | 工具永不返回 layout 全文；只 span 文本 + caption |
| 版权材料进 git / publish | raw 默认 gitignore。`mossbase publish` **尚不存在**（M18）；届时默认不含 `sources/` |
| 扫描件 OCR 隐私 | 本地 skill；无 skill 则失败，不静默送云 |
| 云 extract skill 整书上传 | OPT-19 未实现。官方 skill 在落地前不得 curl 全书。用户自装 skill 自负 |
| clone 后断图 | 产品规则：caption md / GFM / LaTeX 是 git 真相；png 可缺。Query 读 caption |

威胁模型与现有 extract 相同，扩大面是 **页图与云 VL**。

---

## 16. 可观测性

- **日志：** 每阶段一行：`work=… phase=index pages=400 nodes=86`；每章：`chapter=03 status=complete tokens=… affects=…`
- **进度：** CLI 与 MCP job 共用 `progress.status` + `completed_chapters.length/total`
- **指标（本地文件 `.mossbase/works/<id>.metrics.json`，不必上服务）：** `extract_ms`、`index_ms`、`ingest_ms_per_chapter[]`、`tokens`、`assets_count`、`failed_rate`
- **告警（CLI 退出码）：** 部分失败 = `ExitCode.PARTIAL_FAILURE`（8），与 `mossbase rebuild` 相同，**不是** `MossbaseError`。超页数 / 超 token = `MossbaseError('BUDGET_EXCEEDED')`（新增于 `errors.ts`），CLI → `USER_ERROR`（1）。
- **Query 延迟目标：** 已编译 vault、flash 模型、Work 工具下钻 ≤ 3 次时，**p95 < 30s**（墙钟，含 LLM）。只作回归观察，不作 Phase 2a 退出门槛。
- **lint：** work 完整性检查见上。`type: Work` 门户由 finalize 链到根 `index.md`，避免 `ORPHAN_PAGE`。

---

## 17. 发布与回滚

Phase 2a 切片 = **PR 1–12**（类型 → extract 契约 → wiki glob → MD flash → serial → 章 ingest → work 工具 → CLI/MCP/shell）+ 10 章 MD e2e。**不**要求 Docling。

1. 类型 + bundle + extract allow-list（否则后面全假）。
2. wiki glob（否则 lint/graph 爆）。
3. flash（MD heading + 页窗）+ split + serial skeleton。
4. 章 ingest + work 工具 + CLI。
5. P0-skill：Docling fixture 映射 + 资产后处理（可与 4 并行，不挡 `mossbase ingest ./book.md`）。
6. 散图：`source-file.ts` 扩扩展名。
7. 文档 SSOT。P1 EPUB/audio 在 2a 之后。

Feature flag：无需远程 flag。无 manifest 则工具空转。`--init-work` 即开。

回滚必须列全：`sources/works/<id>.yaml`、`.mossbase/works/<id>.{state,tree,overlay,metrics}.*`、`sources/extracted/<id>/`（git 跟踪的章 md 也删或留作源）、`works/<id>.md`、draft `reject`。不改旧 ingest。

---

## 18. 关键决策

0. **三个名词：Resource / View / Page。一条管道。**  
   *Rationale：* 书、图、网页、音频的差别是 View.outline 的 Span 个数。再留 Work/Chapter/Artifact/Tree 是同一事实的第四套名字。`runCompile` 是唯一编排器；`runIngest` 根据一个 Span 更新 Page。

1. **View.outline 与 Page 并行，outline 不替代 Page。**  
   *Rationale：* 树回答「证据在哪」；Page 回答「我们相信什么」。OpenKB 只做前者；Mossbase 的代差在后者。

2. **抬升 `ingest` / `rebuild`，删除 `read` / `runSerialIngest`。**  
   *Rationale：* 旧草案入口名字可以当 CLI 别名，但不能再长一套 runner。1 unit 必须是多 unit 的精确特例。

3. **教材 PDF 走统一契约，但 Phase 2a core 不承诺版式。**  
   *Rationale：* 图/表/公式与正文同属 Bundle。无 layout skill 时只保证页窗 + `needs_manual_review`。章/印刷页/fig 引用是 P0-skill。M15 不再分叉。

4. **确定性解析优先，VL 只补 caption。**  
   *Rationale：* ColPali/ViDoRe 显示 ingestion 质量决定检索上限；云 VL 解析不可复现且违反本地优先。

5. **P0 不做向量、不做 ColPali、不做 GraphRAG。**  
   *Rationale：* 无 GPU/API 用户必须能读完一本书。视觉定位是 P2 补丁。

6. **raw 内容寻址 + 二进制默认 gitignore，不用强制 LFS。**  
   *Rationale：* 已有 `archive-original`；git 爆仓是真实风险；指针 + hash 足够 provenance。

7. **Query 把 OPT-14 提升为 StructuredDoc，不新增 Work 工具家族。**  
   *Rationale：* `get_structure` / `get_span` 的 target 可以是 wiki 页或 source_id。`get_page_structure` 是别名。一个 query agent。

8. **`runCompile` 禁止外层 `runInMutation`；每个 unit 用 `runIngest` 自带 mutation；complete 写在 commit 之后。**  
   *Rationale：* 嵌套 mutation 并入外层 journal（`mutation.ts:187–190`）。今日 `runRebuild` 全书一事务是要拆的债。

9. **wiki 页 = `isWikiPagePath`（deny `sources/`），用于 listPages / searchKb / lint / graph / regenerateIndexes。**  
   *Rationale：* 只改 `search_kb` 会让 ingest 把章文件当 wiki、lint 爆炸、finalize 污染 index。`.mossbase` 已因 `dot: false` 不可见。

10. **默认 flash 结构，deep 可选。**  
    *Rationale：* PageIndex flash 证明结构提取可无 LLM；个人用户成本敏感。

11. **不新增 schema pack。**  
    *Rationale：* 与原草案一致；pack 解决领域，Read 解决编排。

12. **修订而非归档 `phase-2-plan` M12–M15。**  
    *Rationale：* 里程碑名可保留，任务必须改成 Bundle/Tree/wiki-glob 优先。

13. **Extract allow-list 扩到 bundle 工件，否则 SourceBundle 非法。**  
    *Rationale：* `output-policy.ts` / `cleanup-artifacts.ts` 今日会删 `layout.json` 和 png。

14. **无 skill PDF = 页窗 + `needs_manual_review`，不拒绝文件。**  
    *Rationale：* `mossbase ingest ./book.pdf` 必须能跑完同一条管道；不假装有章结构。

15. **每 unit 独立 `source_id` = `{sourceId}-u{unitId}`。**  
    *Rationale：* `mergeAugmentSources` 只按 `source_id` 键合并。

16. **`print_page` / `print_pages` 一律 string。**  
    *Rationale：* 罗马数字前言。`ChapterEntry.print_pages` 为 `{ start: string; end: string }`。

17. **`type: Work` / `type: Chapter` 退出 core。**  
    *Rationale：* 上游允许任意 type，但 runtime 为它们分支会回到「书是特殊公民」。需要摘要页时由 pack emphasis 写普通 Page。根 `index.md` 已是门户。

18. **EPUB 不进 P0 core。P1 官方 skill。无 skill → `EXTRACT_ERROR`。**  
    *Rationale：* 解开 PR 顺序：flash 只做 MD heading + 页窗。禁止 core 内 Node/JSZip/Turndown fast-path。与今日 audio/video 相同：类型可推断，没有 skill 就失败并提示安装。

19. **`search.strategy` 是唯一配置键；纠正 phase-2-plan 的 `search.mode`。**  
    *Rationale：* 与 `vault-config.ts` 一致。

20. **图引用只有 Markdown 图片/链接，没有 `[@fig:]`。**  
    *Rationale：* 一种语法，Obsidian 能渲。

21. **`read_asset` 只返回 vault-relative path。**  
    *Rationale：* MCP 客户端不得拿到绝对路径。

22. **MCP 多 unit `run_ingest` 按 unit 持锁；Query 保证无锁。**  
    *Rationale：* 4 小时 write lock 会堵掉整个下午的 ingest/lint。不新增 job type。

23. **教材版次 / `supersedes` 规则是 P2，类型先留字段。**  
    *Rationale：* Phase 2a 不做新版 augment。

24. **`sources/extracted/**/chapters/*.md` 不是 OKF，禁止 `write_page`。**  
    *Rationale：* 那是源包投影。wiki 里的 `chapters/<id>/*.md` 才是 `type: Chapter` 摘要。两条路径不得混淆。

25. **crawl 不自动写 Work/Chapter；必须 `--init-work` 或 units>1 的文件源。**  
    *Rationale：* 不改变 `mossbase ingest --crawl` 语义。

26. **core 不自动写书门户或章摘要 Page。**  
    *Rationale：* 1 Span 与 N Span 的 runtime 路径相同。摘要是 pack 政策，不是管道分叉。

27. **finalize 门户 TOC 带一行节点 summary（若树里有）。**  
    *Rationale：* 降低第一次 query 下钻成本。

28. **`sources[].resource` 指向原件（raw hash 路径或 URL），不指向章投影。**  
    *Rationale：* 靠向 OKF v0.2 必填 `resource`；pi-llm-wiki / book-to-okf 都指回原书。

29. **不为每张图建概念页；caption sidecar 不是 OKF。**  
    *Rationale：* 生态无官方图像模型。图的知识写在引用它的 Topic 上。

30. **StructureTree 永不物化为 OKF 目录页。**  
    *Rationale：* OpenKB 的树是 sidecar。树回答「书里在哪」，wiki 回答「我们相信什么」。

---

## 19. 风险

| 风险 | 严重度 | 缓解 |
|------|--------|------|
| 无 skill 时 PDF 质量仍差 | 高 | fallback 必须按页切并标 `needs_manual_review`；文档把 Docling/MinerU skill 当作读教材前提；`--phase index` 让人先看树 |
| 结构树切错章 | 高 | dry-run；允许手编 manifest；deep verify；用户 `--split files` 逃生舱 |
| 逐章 ingest 概念 slug 漂移 | 中 | book-tuning 锁定术语表；emphasis 禁止重建已有 slug；lint 近重复（后续） |
| 400 页成本/时间超预期 | 高 | max_pages/max_tokens/只索引；flash 默认；skip_tuning |
| layout.json 体积 | 中 | 分片 + gitignore；工具不回传 |
| Windows 上 Docling/Whisper 难装 | 中 | skill 可选；文档 WSL；内置降级可用 |
| 双源（树 vs wiki）回答不一致 | 中 | prompt：事实以 span 原文为准，概念关系以 wiki 为准；lint 抽查 synthesis 是否过期 |
| 云 VL 误开导致泄密 | 高 | 默认 null；CLI 在首次 describe 前打印将发送的 asset 列表 |
| 范围蔓延回 RAG 框架 | 高 | PR 审查对照 Non-Goals；禁止为 P0 加 embedding 依赖 |

---

## 20. 开放问题

Q1–Q6 已关闭，见 Key Decisions 16–18、25–27。不留「类型已经拍板却还开放」的条目。

无未决产品分叉阻塞 PR 1–12。P1 EPUB skill 的具体运行时（ebooklib vs 未来 TS parser）是 skill 实现细节，不挡 core。

---

## 21. 实现者附录

```typescript
// packages/core/src/okf/wiki-glob.ts
export function isWikiPagePath(vaultRelativePath: string): boolean;

// packages/core/src/works/bundle.ts
export function loadBundle(vaultRoot: string, bundleDir: string): SourceBundle;
export function saveBundle(vaultRoot: string, bundle: SourceBundle): void;
export function isBundleRoot(absDir: string): boolean;

// packages/core/src/works/span.ts
export function resolveWorkSpan(
  vaultRoot: string,
  span: WorkSpan,
  opts?: { maxChars?: number },
): WorkSpanContent;

// packages/core/src/works/split-chapters.ts
export function splitChaptersFromTree(opts: {
  tree: StructureTree;
  bundleDir: string;
  maxChars: number;
  minChars: number;
}): ChapterEntry[];

// packages/core/src/works/structure-tree.ts
export function buildStructureTree(opts: BuildStructureOptions): Promise<StructureTree>;

// packages/core/src/works/from-docling.ts
export function layoutIrFromDocling(doc: unknown): {
  blocks: LayoutBlock[];
  assets: Omit<SourceAsset, 'sha256'>[];
};

// packages/core/src/errors.ts — 追加
// | 'BUDGET_EXCEEDED'
```

Extract allow-list 的正则见 **Extract Output Contract**。wiki deny 见 **Wiki Page Identity**。

---

## 22. PR 计划

Phase 2a = PR 1–12。**不**新增 CLI `read` / MCP `run_read`。P0-skill / 散图 / e2e 为 13–15。P1 EPUB/audio 为 16–17。

顺序：**类型 → artifact+extract-policy → wiki-glob → flash → units → runCompile → compileContext → StructuredDoc 工具 → 扩展 ingest CLI → 扩展 run_ingest / rebuild**。

### PR 1 — CompilationUnit / CompileState / vault-config

- **Title:** `feat(core): add CompilationUnit and CompileState types`
- **Files:** `packages/core/src/compile/types.ts`, `state.ts`, `source-ref.ts`, `state.spec.ts`; `packages/core/src/config/vault-config.ts`（`compile` / `assets`）；`packages/core/src/errors.ts`（`BUDGET_EXCEEDED`）；`packages/core/src/index.ts`
- **Deps:** 无
- **Desc:** Zod `CompileState`；`print_pages: {start,end}` string。无第二套 `sources/works/` 注册表。无 LLM。

### PR 2 — SourceBundle + hashed raw

- **Title:** `feat(core): SourceBundle layout and hashed raw store`
- **Files:** `packages/core/src/works/bundle.ts`, `bundle.spec.ts`; `packages/core/src/skills/archive-original.ts`; schema-pack `.gitignore` 模板
- **Deps:** PR 1
- **Desc:** `loadBundle` / `saveBundle` / `isBundleRoot`。读旧 raw 路径，写 `sha256/aa/bb/`。

### PR 3 — Extract 输出契约（否则 bundle 非法）

- **Title:** `feat(core): allow bundle artifacts in extract output policy`
- **Files:** `packages/core/src/extraction/output-policy.ts`, `output-policy.spec.ts`, `cleanup-artifacts.ts`; `packages/core/src/tools/extract-tools.ts`; `packages/core/src/skills/extract-cache.ts`; `packages/core/src/engine/extract-runner.ts`（cache heal：**禁止** `readFileSync` 目录）；`packages/core/src/extraction/resolve-output.ts`; `packages/core/src/skills/fallback-extract.ts`, `fallback-extract.spec.ts`（无 skill PDF → bundle + 每页 fake `layout.json`）；`packages/core/src/skills/types.ts`, `infer-extract-kind.ts`（加 `epub`/`image`；无 skill EPUB → `EXTRACT_ERROR`，**不**解析）
- **Deps:** PR 2
- **Desc:** 扩 allow-list；cleanup 不再删 bundle 工件；`outputPath` 可为目录；cache/heal 用 `bundle.yaml` + `text.md` 或 `chapters/*.md`。PDF fallback 按 `\f` 或 `numpages` 均分写页窗 bundle。单文件 md 行为不变。无 Node EPUB parser。

### PR 4 — wiki 页身份

- **Title:** `feat(core): isWikiPagePath for listPages, search, lint, graph, indexes`
- **Files:** `packages/core/src/okf/wiki-glob.ts`, `wiki-glob.spec.ts`; `packages/core/src/adapters/fs-store.ts`; `packages/core/src/tools/search-kb.ts`; `packages/core/src/lint/checks.ts`（随 listPages）；`packages/core/src/okf/index-builder.ts`; `packages/core/src/viewer/graph.ts`; `docs/cli-reference.md` breaking note
- **Deps:** 无（可与 1–3 并行）
- **Desc:** deny `sources/`。`SearchKbOptions.includeSources` 逃生舱。CHANGELOG 写 breaking。

### PR 5 — flash StructureTree（MD heading + 页窗）

- **Title:** `feat(core): flash StructureTree from markdown headings and page windows`
- **Files:** `packages/core/src/works/structure-tree.ts`, `structure-tree.spec.ts`；fixtures：三章 MD、无 layout 的假 PDF fallback bundle
- **Deps:** PR 2
- **Desc:** **不含 EPUB TOC。** 有 `layout.json` 时可用 TOC 块；否则 heading；再否则页窗。

### PR 6 — `unitsFromTree`

- **Title:** `feat(core): project StructureTree into CompilationUnits`
- **Files:** `packages/core/src/compile/units.ts`, `units.spec.ts`
- **Deps:** PR 5
- **Desc:** 1 根节点 → 1 unit（今日 ingest 特例）。多节点按 chapter / section / 页窗投影。

### PR 7 — `runCompile` 骨架（唯一编排器）

- **Title:** `feat(core): runCompile orchestrator; rebuild delegates to it`
- **Files:** `packages/core/src/engine/compile-runner.ts`, `compile-runner.spec.ts`; `packages/core/src/rebuild/runner.ts`（改为调 `runCompile({ source: 'all' })`，去掉外层 `runInMutation`）
- **Deps:** PR 3, PR 6
- **Desc:** 只持 `withVaultLock`。1 unit 黄金测试：与今日 `runIngest` 对同一短 md 的 draft/validate/tuning 行为一致。多 unit 用 mock ingest。

### PR 8 — plan 读树 outline

- **Title:** `feat(core): tuning pass accepts structure outline`
- **Files:** `packages/core/src/engine/tuning-runner.ts`, `prompts/tuning.md`; spec
- **Deps:** PR 7
- **Desc:** 多 unit 时输入树 outline + `list_pages`，不读首章 16KB。1 unit 保持今日 tuning。不新建 book-tuning runner。

### PR 9 — unit ingest + compileContext

- **Title:** `feat(core): ingest compileContext and per-unit source_id`
- **Files:** `packages/core/src/engine/types.ts`, `ingest-runner.ts`, `prompts/ingest.md`; `packages/core/src/okf/types.ts`; `packages/core/src/provenance/manifest.ts`; `packages/core/src/compile/span.ts`
- **Deps:** PR 7, PR 8
- **Desc:** `compileContext`、`maxSteps`、`resolveSpan`、`{{compile_context}}`、`source_id={source}-u{n}`、`resource` 指原件。units>1 时写短 `type: Chapter` 摘要。**禁止** `write_page` 源包。**不**改 `TOOL_NAMES`。

### PR 10 — StructuredDoc 工具

- **Title:** `feat(core): get_structure/get_span/read_asset for pages and sources`
- **Files:** `packages/core/src/tools/structure-tools.ts`（或扩展 `page-tools.ts`）；`registry.ts`；`pick-tools.ts`；`prompts/query.md`；`packages/mcp/src/capabilities.ts`；specs
- **Deps:** PR 1, PR 5, PR 9
- **Desc:** `get_page_structure` / `read_page({lines})` 保留为 wiki 别名。`target` 可以是路径或 `source_id`。无 `get_work_*`。

### PR 11 — 扩展 `mossbase ingest`（不新增命令）

- **Title:** `feat(cli): ingest --phase --units --resume on the compile pipeline`
- **Files:** `apps/cli/src/commands/ingest.ts`, `rebuild.ts`; `docs/cli-reference.md`
- **Deps:** PR 7, PR 9
- **Desc:** ingest 调 `runCompile`。rebuild 调 `runCompile({ all })`。部分失败 → `PARTIAL_FAILURE`。

### PR 12 — 扩展 MCP `run_ingest` + Shell ingest

- **Title:** `feat(mcp): run_ingest phase/units/resume; lock per unit`
- **Files:** `packages/core/src/tools/mcp-schemas.ts`；`packages/mcp/src/mcp-tools.ts`, `mcp-jobs.ts`；`intent-fast-path.ts`（扩展名）；**不**改 `ShellTaskType`
- **Deps:** PR 11
- **Desc:** job type 仍是 `ingest`。无 `run_read`。

以上为 Phase 2a 主线。

### PR 13 — P0-skill：layout 映射 + stub skill（不挡 read MD）

- **Title:** `feat(core): Docling/MinerU JSON to LayoutIR and asset sidecars`
- **Files:** `packages/core/src/works/from-docling.ts`, `from-mineru.ts`, `assets.ts`; `packages/core/test/fixtures/works/docling-sample.json`; `schema-packs/research/.agents/skills/docling-pdf/SKILL.md`（stub：读已有 JSON / 若本机有 docling 则调用）
- **Deps:** PR 3, PR 5
- **Desc:** 检入 fixture 单测。无 Python 也能绿。有 `layout.json` 时 flash 用 TOC。

### PR 14 — 图像作为 1 个 visual unit

- **Title:** `feat(core): image files are one-unit artifacts`
- **Files:** `packages/core/src/adapters/source-file.ts`（`SUPPORTED_EXTENSIONS` 加图片）；`infer-extract-kind.ts`；`compile.images` 接线；e2e fixture png
- **Deps:** PR 2, PR 3, PR 9
- **Desc:** 不是短路径。`ingest ./photo.png` 走 `runCompile`，1 个 unit。必须改 `source-file.ts`。

### PR 15 — 多 unit e2e + lint

- **Title:** `test(core): multi-unit compile e2e and source lint checks`
- **Files:** `packages/core/src/lint/checks.ts`; `packages/core/test/e2e/compile-pipeline.spec.ts`; `examples/short-book/`
- **Deps:** PR 9, PR 11, PR 4
- **Desc:** 10 章短 MD + mock ingest；1 unit 回归（旧 ingest 行为）；resume。**不**依赖 Docling。

### PR 16 — P1 EPUB 官方 skill（非 core 解析器）

- **Title:** `feat(skills): official EPUB extract skill writing a SourceBundle`
- **Files:** `schema-packs/research/.agents/skills/epub/` `SKILL.md` + 可选脚本；文档
- **Deps:** PR 3, PR 5
- **Desc:** 无 skill → 明确报错。不把 ebooklib 链进 `@mossbase/core`。

### PR 17 — 文档 SSOT + P1 音频契约

- **Title:** `docs: replace serial-read draft; audio bundle contract`
- **Files:** `docs/serial-read-design.md` banner、`docs/phase-2-plan.md` M12–M15、`docs/DOC-STATUS.md`、`docs/okf-spec.md`、`docs/quality-todo.md`；`packages/core/src/works/cues.ts`；`schema-packs/research/.agents/skills/transcribe/SKILL.md`
- **Deps:** PR 11
- **Desc:** 声明本文为规格。音频 CI 只用 fixture `cues.json`。

P2：ColPali、`supersedes` 版次规则、视频关键帧 — 不进 2a。

按上面 1–17 重新开 issue，不要沿用本文 rev1 的 PR 编号。


---

## 23. 参考文献

### 内部

- [docs/DOC-STATUS.md](docs/DOC-STATUS.md)
- [docs/phase-2-plan.md](docs/phase-2-plan.md)
- [docs/serial-read-design.md](docs/serial-read-design.md)
- [docs/extraction-skills-design.md](docs/extraction-skills-design.md)
- [docs/product-design.md](docs/product-design.md)
- [docs/phase-1-technical-design.md](docs/phase-1-technical-design.md)
- [docs/okf-spec.md](docs/okf-spec.md)
- [docs/research/pageindex-analysis.md](docs/research/pageindex-analysis.md)
- [docs/research/openkb-analysis.md](docs/research/openkb-analysis.md)
- [docs/research/mossbase-vs-openkb.md](docs/research/mossbase-vs-openkb.md)
- [docs/research/optimization-proposal.md](docs/research/optimization-proposal.md)
- [docs/quality-todo.md](docs/quality-todo.md)
- [docs/cli-reference.md](docs/cli-reference.md)
- 代码：`packages/core/src/engine/{ingest,extract,query}-runner.ts`，`tools/page-tools.ts`，`skills/types.ts`，`config/vault-config.ts`，`provenance/manifest.ts`，`rebuild/runner.ts`，`packages/mcp/src/{mcp-tools,mcp-jobs,capabilities}.ts`

### 外部 — 解析

- Docling: <https://github.com/docling-project/docling> · 技术报告 <https://arxiv.org/html/2408.09869v5>
- Granite-Docling: <https://www.ibm.com/new/announcements/granite-docling-end-to-end-document-conversion>
- MinerU: <https://github.com/opendatalab/mineru>
- OmniDocBench: <https://arxiv.org/html/2412.07626v2>
- Marker / texify: <https://github.com/VikParuchuri/texify>
- Unstructured vs Docling vs LlamaParse: <https://procycons.com/en/blogs/pdf-data-extraction-benchmark/>
- PDF parsers 2026: <https://www.firecrawl.dev/blog/best-pdf-parsers>
- Adobe PDF Extract: <https://developer.adobe.com/document-services/docs/overview/pdf-extract-api/>
- GROBID principles: <https://grobid.readthedocs.io/en/latest/Principles/>
- ebooklib: <https://docs.sourcefabric.org/projects/ebooklib/en/latest/tutorial.html>
- Calibre ebook-convert: <https://manual.calibre-ebook.com/generated/en/ebook-convert.html>

### 外部 — 检索与产品

- PageIndex: <https://github.com/VectifyAI/PageIndex>
- RAPTOR: <https://arxiv.org/pdf/2401.18059>
- Microsoft GraphRAG: <https://microsoft.github.io/graphrag/>
- HippoRAG: <https://github.com/osu-nlp-group/hipporag>
- LlamaIndex AutoMergingRetriever: <https://developers.llamaindex.ai/python/framework/integrations/retrievers/auto_merging_retriever/>
- NotebookLM Audio Overviews: <https://blog.google/innovation-and-ai/products/notebooklm-audio-overviews/>
- NotebookLM product: <https://notebooklm.google/>
- Semantic Reader: <https://www.semanticscholar.org/product/semantic-reader>

### 外部 — 多模态

- ColPali: <https://arxiv.org/html/2407.01449v2> · <https://huggingface.co/blog/manu/colpali>
- Voyage multimodal-3: <https://blog.voyageai.com/2024/11/12/voyage-multimodal-3/>
- WhisperX: <https://github.com/m-bain/whisperx>
- Donut: <https://huggingface.co/docs/transformers/en/model_doc/donut>
- Mathpix: <https://mathpix.com/>
