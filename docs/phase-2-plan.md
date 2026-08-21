# Mossbase — Phase 2 开发计划（个人与小团队）

> **文档状态：** 🚧 **活跃** — M11 ✅ 已完成（2026-06-30）；**当前焦点 M12**（CAS Source + Outline/Body）。  
> 完成度索引：[DOC-STATUS.md](DOC-STATUS.md)  
> 2a 规格：[product-architecture.md](product-architecture.md) v0.6 · 词汇：[CONTEXT.md](../CONTEXT.md)

**日期：** 2026-08-14  
**周期：** 6–14 个月（Phase 2a：0–8 周 · Phase 2b：8–20 周 · Phase 2c：按需）  
**定位：** 个人研究者、独立开发者、5–15 人小团队 — **不**以企业数据目录 / Dataplex 同步为主叙事  

**北极星指标：** 7 天内发生第二次主动 `ingest` 的用户占比  

> 上下文：[产品架构 v0.6](product-architecture.md) · [产品设计 v0.2](product-design.md) · [Phase 1 计划](phase-1-plan.md) · [质量待办](quality-todo.md)

---

## 1. 目标与非目标

### 1.1 Phase 2 要解决的问题

Phase 1 已验证 **Ingest → Query → Lint → Approve** 核心环。Phase 2 解决三类真实瓶颈：

| 瓶颈 | 用户场景 | Phase 2 答案 |
|------|----------|--------------|
| **读不进** | 整本书、几百页 PDF、系列文章、表快照 | 同一条 `ingest`：Source → Outline/Body → 按节点 Compile |
| **信不过** | vault 变大后不敢 approve；溯源断裂；再 ingest 盖掉人工修改 | Provenance 写回 + Page/Body Pin + draft 批准 |
| **查不准 / 分不出** | >100 页检索漏页；想分享给队友 | Local Discover + 混合检索 + `publish` |

### 1.2 非目标（Phase 2 明确不做）

| 项目 | 原因 | 归属 |
|------|------|------|
| `@mossbase/catalog-bridge` / mdcode sync | 个人用户无 Dataplex；小团队用 Git 即可 | Phase 3+ 或按需分支 |
| Dataplex / BigQuery 实时连接器 | 企业基础设施依赖 | Phase 3 可选 |
| RBAC / 审计日志 / 托管 SaaS | 超出小团队刚需 | Phase 3 |
| `mossbase read` / Work 子系统 / Book Agent | 已否决；长文走 `ingest` + `runCompile` | — |
| Web UI / Desktop 应用 | 只读 Web 已落地；不做大 UI 投入 | 已有 `mossbase web` |
| Context A/B eval 平台 | 先有本地 retrieval eval 即可 | Phase 2b 最小集 |

### 1.3 与 Google Knowledge Catalog 的关系

- **继承：** OKF 格式、专用 Agent 边界、MCP 出口、metrics/joins 参考页约定  
- **不竞争：** always-on 元数据采集、IAM 检索、血缘治理、Data Products 控制面  
- **定位句：** *Mossbase 是 Agent 知识编译运行时；OKF 是与 KC 生态互操作的格式，不是 GCP KC Cloud 的开源替代。*

---

## 2. 交付物总览

### Phase 2a（0–8 周）— 读得进 + 信得过

| 交付 | 包/路径 | 用户可见 | 状态 |
|------|---------|----------|------|
| Provenance 写回闭环 | ingest prompt + policies | 页 frontmatter 含 `sources` / `verified_at` | ✅ M11 |
| E2E 信任测试 | `packages/core/test/e2e/` | CI 全链路绿 | ✅ M11 |
| CAS Source + Outline/Body | `packages/core/src/compile/` | `sources/raw/sha256/`、`outline.md`、`nodes/*.md` | 📋 M12 |
| `runCompile` 多节点编排 | `compile-runner.ts` | `ingest ./book.pdf --phase structure --force --spans` | 📋 M13 |
| CLI / MCP / Web / status | ingest + mcp + web | 大纲进度；query 可读一个 Span | 📋 M14 |
| crawl=N Source + 散图 | crawl + `source-file` | 不再拼成一书；`ingest ./x.png` | 📋 M15 |

### Phase 2b（8–20 周）— 查得准 + 分得出去

| 交付 | 包/路径 | 用户可见 |
|------|---------|----------|
| Local Discover | `packages/core/src/engine/discover-runner.ts` | `mossbase discover` |
| 混合检索 | `packages/search/` | 大 vault 自动增强检索 |
| Publish bundle | `packages/core/src/publish/` | `mossbase publish` |
| Retrieval eval（最小） | `packages/core/test/eval/` | `mossbase eval retrieval` |
| Query save UX | TUI + shell | 高价值回答一键写回 |

### Phase 2c（按需，不阻塞主线）— 数据文档用户

| 交付 | 条件 | 用户可见 |
|------|------|----------|
| Golden queries | `data-catalog` pack 有明确需求 | `references/queries/` |
| `mossbase enrich --target` | 用户反馈单表深化刚需 | 单资产 enrich |

---

## 3. 里程碑时间线

```
Phase 2a（Week 1–8）— 信任 + 长文
──────────────────────────────────
M11: Provenance 写回 + E2E           ✅ 已完成
M12: CAS Source + Outline/Body       (W1–2)  ← 当前
M13: runCompile 多节点编排           (W2–4)
M14: CLI / MCP / Web / query Span    (W4–6)
M15: crawl 分源 + 散图 + e2e         (W6–8)

Phase 2b（Week 9–20）— 检索 + 修正 + 分享
──────────────────────────────────
M16: Local Discover                  (W9–11)
M17: 混合检索 @mossbase/search         (W11–14)
M18: mossbase publish                  (W14–16)
M19: NL Revise + Retrieval eval      (W16–18)
M20: 文档 + 示例 + Phase 2 收尾      (W18–20)
```

依赖关系：M13 依赖 M12；M14 依赖 M13；M15 依赖 M14 的入口。M16–M18 可部分并行。NL Revise 在 M19，不挡 2a。

切片对照：[product-architecture.md §16](product-architecture.md#16-实施切片)。

---

## 4. Phase 2a — 详细任务分解

### Milestone 11：Provenance 写回闭环 + E2E（Week 1–2）✅ 已完成

**目标：** 用户 approve 前能信任 Agent 写出的页与源之间的可追溯关系；CI 覆盖核心环。

#### 11.1 Ingest Agent 写回 frontmatter

| 状态 | ID | 任务 | 文件 | 验收标准 |
|------|----|------|------|----------|
| ✅ | 11.1.1 | 更新 `ingest.md`：要求每次 `write_page` 写入 `sources` 数组 | `packages/core/src/engine/prompts/ingest.md` | prompt 含示例 frontmatter |
| ✅ | 11.1.2 | 更新 `augment` 策略：更新页时合并而非覆盖 `sources` | `packages/core/src/policies/augment.ts` | 单测：旧 sources 保留 + 新 source 追加 |
| ✅ | 11.1.3 | `write_page` 工具：自动填充 `verified_at`（ISO 时间） | `packages/core/src/tools/page-tools.ts` | agent 不写时工具层补全 |
| ✅ | 11.1.4 | ingest runner 传入 `source_id` 到 tool context | `packages/core/src/engine/ingest-runner.ts` | manifest 注册后 ID 可用 |
| ✅ | 11.1.5 | `data-catalog` overlay 同步要求 `# Citations` + sources | `packages/core/src/engine/prompts/overlays/data-catalog.md` | GA4 示例 ingest 后 frontmatter 合规 |

#### 11.2 Lint 与 provenance 对齐

| 状态 | ID | 任务 | 文件 | 验收标准 |
|------|----|------|------|----------|
| ✅ | 11.2.1 | 缺 `sources` 的 agent 新页 → lint `info`（非 error，避免旧 vault 爆炸） | `packages/core/src/lint/checks.ts` | 可 `--min-score` 配置是否升级 |
| ✅ | 11.2.2 | `lint --fix` orphan 补链：prompt 强化 + E2E 样例 | `packages/core/src/engine/prompts/lint.md` | 固定 fixture vault 跑通 |
| ✅ | 11.2.3 | `lint-report.json` 输出 `provenance_coverage` 指标 | `packages/core/src/lint/vault-lint.ts` | JSON schema 文档化 |

#### 11.3 E2E 测试（mock model）

| 状态 | ID | 任务 | 文件 | 验收标准 |
|------|----|------|------|----------|
| ✅ | 11.3.1 | Mock LLM provider：确定性 tool-call 序列 | `packages/core/test/e2e/mock-model.ts` | 可注入 ingest/query/lint |
| ✅ | 11.3.2 | 场景：web ingest → draft → approve → query 命中新页 | `packages/core/test/e2e/core-loop.spec.ts` | `pnpm nx test core -- test/e2e/` 绿 |
| ✅ | 11.3.3 | 场景：re-ingest 同 URL hash 变化 → lint stale 警告 | `packages/core/test/e2e/provenance-stale.spec.ts` | `STALE_VERIFIED_AT` 出现 |
| ✅ | 11.3.4 | CI workflow 加入 e2e job | `.github/workflows/` | PR 必跑 |

**M11 退出标准：**

- [x] 新 ingest 的页 100% 含 `verified_at`；90%+ 含 `sources`
- [x] E2E core-loop 在 CI 稳定通过（3 次连续绿）
- [x] `quality-todo.md` P0 E2E 项标记完成

---

### Milestone 12：CAS Source + Outline / Body（Week 1–2）📋 未开始

**目标：** 身份与磁盘先立住。无 LLM。**不**创建 `packages/core/src/works/`。

> 规格：[product-architecture.md](product-architecture.md) §7–8 · [ADR 0001](adr/0001-content-addressed-source.md)

#### 12.1 类型与配置

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 12.1.1 | `SourceRecord` / `OutlineNode` / `Span` / `CompileState` / `CompileReport` | `packages/core/src/compile/types.ts` | 与规格 §11 字段一致 |
| 12.1.2 | `compile.*` 配置默认值（`page_window: 10`、`structure_stop_pages: 40`） | `vault-config.ts` | schema + 单测 |
| 12.1.3 | `BUDGET_EXCEEDED` 错误码 | `errors.ts` | CLI 映射 `USER_ERROR` |

#### 12.2 CAS 与 Source 身份

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 12.2.1 | 写入 `sources/raw/sha256/ab/cd/<hash>.<ext>`；读旧 `raw/<slug>` | `archive-original.ts` | 双读单测 |
| 12.2.2 | 新 Source `id = sha256:<hex>`；`locators[]` 追加 | `provenance/manifest.ts` | 同 hash 两路径 → 一条记录 |
| 12.2.3 | 同路径新字节 → 新 Source，旧记录保留 | 同上 | 单测 |
| 12.2.4 | 旧 slug id 仍能按 id 查到（迁移期） | `sourceManifestId` 保留作查找 | 旧 fixture 不炸 |

#### 12.3 Outline / Body 落盘

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 12.3.1 | extract 写链路允许 `outline.md` + `nodes/*.md` + assets | 规格 §8 所列 extraction 文件 | 清理不误删节点文件 |
| 12.3.2 | 无 skill PDF fallback：页窗物化 `nodes/pXXX-YYY.md` | `fallback-extract.ts` | fixture 20 页 → 2 个节点文件 |
| 12.3.3 | 短文仍可单文件 `.md`（一根节点） | `resolve-output.ts` | 现有 extract 测试绿 |

#### 12.4 wiki glob

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 12.4.1 | `isWikiPagePath`：排除 `sources/`、`index.md`、`log.md`、redirect | `okf/wiki-glob.ts` | 单测 |
| 12.4.2 | `listPages` / `search-kb` / graph / index-builder / `write_page` 全改 | 各调用点 | `write_page` deny `sources/**` |

**M12 退出标准：**

- [ ] 同一 PDF 从两个路径 ingest acquire，manifest 只有一条 Source
- [ ] 页窗 PDF 能写出 `outline.md` + `nodes/p*.md`
- [ ] `search_kb` 打不到 `sources/extracted/**` 和 `index.md`

---

### Milestone 13：`runCompile` 多节点编排（Week 2–4）

**目标：** 一条管道走完 acquire → structure → plan → Compile × Span → finalize。短文走单节点外壳，黄金测试不许变。

> 规格：§2.1、§5、§6、§12 · [ADR 0002](adr/0002-compile-reads-body.md)

#### 13.1 大纲与 Span

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 13.1.1 | 解析 `outline.md` → `OutlineNode[]` | `compile/outline.ts` | 手改后的目录能 round-trip |
| 13.1.2 | 节点 → `Span[]`（`--spans 3-5` = 三步） | `compile/spans.ts` | 单测 |
| 13.1.3 | Recut 合并：拼接 Body，Pin 跟着走 | `compile/recut.ts` | 两文件 → 一文件 |
| 13.1.4 | Void：删节点 Body；再 structure 只重写它 | `compile/void.ts` | 钉住的其它节点不动 |
| 13.1.5 | `page_count>40` 默认停在 structure | compile-runner | 无 `--force` 退出 0 |

#### 13.2 编排器

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 13.2.1 | `runCompile` + `CompileOptions` | `compile/compile-runner.ts` | 只持一把 `withVaultLock` |
| 13.2.2 | `runIngestUnlocked` | `ingest-runner.ts` | 编排器不再抢锁 |
| 13.2.3 | 单节点外壳：不传 `compileContext`；draft 名/时机与今日相同 | 同上 | CLI 黄金测试 |
| 13.2.4 | 多节点：一条 `ingest-<sourceId>-*` draft；每节点 `noDraft` | 同上 | 拒绝只看本 Source 的 draft |
| 13.2.5 | 每节点 `source` = Body 文件；去掉节点内 `git_commit` / `write_index` / 无界 `read_source` | `pick-tools.ts` + `ingest.md` | agent 读不到其它窗 |
| 13.2.6 | `--resume` / `--retry-failed` / `BUDGET_EXCEEDED` | compile-runner | 单测 |
| 13.2.7 | rebuild：外层一条 `rebuild-*`；每源 `noDraft` | `rebuild/runner.ts` | 拆掉全书一 journal |
| 13.2.8 | Page Pin：`write_page` / augment 不覆盖 `verified.by: human` | `page-tools.ts`、`augment.ts` | 单测 |

#### 13.3 Tuning

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 13.3.1 | 多节点 tuning 一次：读大纲 + `list_pages`，不读全书 | `tuning-runner.ts` | overlay 写入 `.mossbase/compile/<id>.overlay.md` |

**M13 退出标准：**

- [ ] `mossbase ingest ./article.md` 与 M11 基线 Page 集合/draft 名一致
- [ ] `ingest ./book.pdf --force` 对页窗 fixture：每节点独立 Body，draft 一条，`--resume` 跳过 complete
- [ ] 钉住的段落再 Compile 不被改写

---

### Milestone 14：入口与查询（Week 4–6）

**目标：** 人能看见大纲、按节点恢复、query 能打开一个 Span。没有 `read` 命令。

#### 14.1 查询工具

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 14.1.1 | `get_structure` / `get_span` / `read_asset` | `tools/structure-tools.ts` | query 最多读一个 Span |
| 14.1.2 | `resolveSpan` | `compile/span.ts` | 缺文件不抛 |
| 14.1.3 | capabilities + `QUERY_TOOL_NAMES` | `packages/mcp` + `pick-tools.ts` | 无 `run_read` |

#### 14.2 CLI / status

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 14.2.1 | `ingest --phase --force --spans --resume --retry-failed` | `apps/cli/src/commands/ingest.ts` | `--help` 与规格一致 |
| 14.2.2 | `status` 打印各 Source 大纲 + 节点进度 | `status.ts` | 无书对象、无 Work |
| 14.2.3 | `docs/cli-reference.md` | 文档 | 含大 PDF 先 structure 的例子 |

#### 14.3 MCP / Shell / Web

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 14.3.1 | `run_ingest` job result = `CompileReport` | `mcp-jobs.ts` | 1 节点仍带旧常用字段 |
| 14.3.2 | Shell 路径正则扩扩展名；调 `runCompile` | `dispatch.ts` | 无 `read` task |
| 14.3.3 | Web ingest → `runCompile`；`docs()` 列 Source/Outline | `packages/web/src/data.ts` | `listPages` 不含 `sources/` |

**M14 退出标准：**

- [ ] `status` 能画出页窗树；`query` 问「第 40–49 页」会 `get_span` 一次
- [ ] MCP 异步 ingest 长 PDF 能按节点轮询进度
- [ ] Web 侧栏能看见 Source，图谱里没有章页

---

### Milestone 15：crawl 分源 + 散图 + 收尾（Week 6–8）

**目标：** 拍板的两个 breaking/新能力落地；2a 可宣布完成。

#### 15.1 crawl = 一批 Source

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 15.1.1 | 每 URL 独立 acquire；同 hash 合并 locator | crawl 路径 | 去重后每 hash 一个 Source |
| 15.1.2 | 一条 `ingest-crawl-*` draft；内部 `noDraft` | compile-runner | CHANGELOG 写 breaking |
| 15.1.3 | 不再把 crawl 拼成一份 text 再 ingest | 删除/停用拼接 | 旧行为测试改为新语义 |

#### 15.2 散图

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 15.2.1 | `SUPPORTED_EXTENSIONS` 含常见图片 | `source-file.ts` | `ingest ./x.png` 不再 `SOURCE_ERROR` |
| 15.2.2 | 1 Source、1 节点、Compile 一篇 Page | ingest prompt | e2e fixture |
| 15.2.3 | `compile.images.vision_model` 默认 null | vault-config | 关 VL 时仍能落盘 |

#### 15.3 验收与文档

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 15.3.1 | 单节点 CLI 黄金测试锁进 CI | `test/e2e/` | 短 md 基线 |
| 15.3.2 | 页窗 PDF + 10 节 MD 书 e2e | `test/e2e/compile-spans.spec.ts` | mock model |
| 15.3.3 | `examples/short-book/` | examples | README <15 分钟 |
| 15.3.4 | 文档：serial-read 字面清掉；README 徽章 | 根目录 + DOC-STATUS | 无 `mossbase read` 推荐 |

**M15 / Phase 2a 总退出标准：**

- [ ] 路径：PDF → `--phase structure` → 手改大纲 → `--force` → approve → query 带 Source+节点出处
- [ ] 短文 `ingest` 与 M11 行为一致
- [ ] crawl 不再拼成一书
- [ ] 散图至少 1 个 e2e
- [ ] M12–M15 单测 + e2e CI 绿
- [ ] **没有** `works/` 包、**没有** `mossbase read`

---

## 5. Phase 2b — 详细任务分解

### Milestone 16：Local Discover（Week 9–11）

**目标：** 不接外部 catalog，增强大 vault 上的「找对页」能力；可作为 `query` 前置。

#### 16.1 Discover Runner

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 16.1.1 | `discover.md` system prompt | `packages/core/src/engine/prompts/discover.md` | 分解为 ≤3 变体 + baseline |
| 16.1.2 | `runDiscover`：分解 → 并行 `search_kb` → 去重 | `packages/core/src/engine/discover-runner.ts` | 无外部 API |
| 16.1.3 | LLM rerank：top-K 页 + 理由 | 同上 | 默认 K=10 |
| 16.1.4 | 输出 `DiscoverResult { queries, hits[], ranked[] }` | 同上 | JSON 可序列化 |
| 16.1.5 | `mossbase discover "<q>"` CLI | `apps/cli/src/commands/discover.ts` | 人类可读 + `--json` |
| 16.1.6 | `mossbase query --discover` 链式调用 | query command | 先 discover 再 query |
| 16.1.7 | MCP `run_discover` | `packages/mcp/` | agent 级工具 |

#### 16.2 性能与阈值

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 16.2.1 | `list_pages` 计数 > 阈值时 query 默认 `--discover` | `vault-config.ts` | 默认阈值 80，可关 |
| 16.2.2 | discover 分解用 lightweight model | discover-runner | 成本可控 |

**M16 退出标准：**

- [ ] 200 页 fixture vault：discover 召回率优于单次 search_kb（eval 集验证）
- [ ] `mossbase discover` P95 < 30s（本地 grep，不含 rerank LLM）

---

### Milestone 17：混合检索 `@mossbase/search`（Week 11–14）

**目标：** vault >200 页时自动 BM25 + vector，用户无感切换。

#### 17.1 包脚手架

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 17.1.1 | Nx lib `packages/search` | `packages/search/` | `pnpm nx build search` |
| 17.1.2 | 依赖：`@mossbase/core` 只读 vault 路径 | `package.json` | 无循环依赖 |
| 17.1.3 | 索引存储：`.mossbase/search-index/` | `packages/search/src/index-store.ts` | gitignore 文档化 |

#### 17.2 索引实现

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 17.2.1 | BM25：基于 `fast-glob` + 倒排 | `packages/search/src/bm25.ts` | 单测 |
| 17.2.2 | Vector：本地 embedding（OpenAI / 可选 Ollama） | `packages/search/src/vector.ts` | 配置 `search.embedding` |
| 17.2.3 | `buildIndex(vaultRoot)` 全量 | `packages/search/src/build.ts` | ingest/approve 后可重建 |
| 17.2.4 | `hybridSearch(query, opts)` RRf 融合 | `packages/search/src/hybrid.ts` | top-20 结果 |
| 17.2.5 | 增量更新 hook（approve 后） | `packages/core` ingest 回调 | 可选 `--search-incremental` |

#### 17.3 集成

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 17.3.1 | `search_kb` 工具：超阈值走 hybrid | `packages/core/src/tools/search-kb.ts` | 配置 `search.mode: auto` |
| 17.3.2 | `mossbase index rebuild` CLI | `apps/cli/src/commands/index.ts` | 手动重建 |
| 17.3.3 | lint：索引陈旧检测（可选 warning） | `packages/core/src/lint/checks.ts` | mtime 比对 |

**M17 退出标准：**

- [ ] 500 页 synthetic vault：hybrid 召回@10 优于纯 grep（固定 eval 集）
- [ ] 无 embedding API 时降级为 BM25-only，不 crash

---

### Milestone 18：`mossbase publish`（Week 14–16）

**目标：** 小团队通过 git / zip 分享自包含知识 bundle。

#### 18.1 Publish 核心

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 18.1.1 | `computeClosure(scope)`：BFS 跨链引用 | `packages/core/src/publish/closure.ts` | 无悬空 link |
| 18.1.2 | `publishBundle(opts)` 复制闭包 + sources 子集 | `packages/core/src/publish/bundle.ts` | 可 `--include-sources` |
| 18.1.3 | 重写相对链接（可选扁平化） | `packages/core/src/publish/rewrite-links.ts` | 单测 |
| 18.1.4 | 生成 `bundle.yaml` manifest | `packages/core/src/publish/manifest.ts` | 含 version、created_at、scope |
| 18.1.5 | 附带 `viz.html`（复用 graph viewer） | 调用 `viewer/generate.ts` | 零依赖打开 |
| 18.1.6 | `mossbase publish --scope topics/foo --output ./dist/foo-bundle` | `apps/cli/src/commands/publish.ts` | — |
| 18.1.7 | `--tag` 过滤 frontmatter tags | publish command | 多主题打包 |

#### 18.2 轻量 Data Product manifest（可选）

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 18.2.1 | `product.yaml`：`owner` `description` `freshness_sla` `pages[]` | `packages/core/src/publish/product.ts` | 不强制，CLI `--product` |

**M18 退出标准：**

- [ ] 发布的 bundle 在新目录 `mossbase query` 可回答（含引用）
- [ ] zip 解压后 `viz.html` 可浏览图谱

---

### Milestone 19：NL Revise + Retrieval Eval（Week 16–18）

> Revise 规格：[product-architecture.md §4.1](product-architecture.md#41-revise2bpage-层)。2a 已留 Pin 字段与 `write_page` deny。

#### 19.0 `runRevise`

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 19.0.1 | `runRevise`：draft `revise-*`；工具集 = query/lint + `get_span` | `engine/revise-runner.ts` | 不走 `runCompile`；不写 `sources/**` |
| 19.0.2 | 合并两 Page → survivor + Redirect（Redirect 不是 Page） | revise + wiki-glob | `listPages` 不计 stub |
| 19.0.3 | CLI `mossbase revise "..."` 或 `query --fix` | CLI | 与 Compile 互斥 |
| 19.0.4 | NL Recut：「把 3–4 章并成一章」改 `outline.md` + 拼接 Body | 复用 `compile/recut.ts` | 不是 Revise |

---

#### 19.1 Eval 最小集

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 19.1.1 | Eval 集格式：`eval/queries.yaml` | `docs/eval-format.md` | query + expected_pages[] |
| 19.1.2 | `mossbase eval retrieval [--discover] [--search-mode]` | `apps/cli/src/commands/eval.ts` | 输出 recall@k |
| 19.1.3 | 内置 eval 集：`examples/ga4-ecommerce/eval/` | examples | CI 回归 |
| 19.1.4 | CI：recall@5 不低于 baseline | `.github/workflows/` | 防退化 |

#### 19.2 Query 格式（低优先级）

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 19.2.1 | `--format marp` 幻灯片输出 | query-runner | quality-todo 项关闭 |

**M19 退出标准：**

- [ ] 「把这两页合并」产出一篇 Page + 一个非 Page 的 Redirect
- [ ] 钉住的段落再 Compile 仍在
- [ ] `mossbase eval retrieval` 在 GA4 示例上 recall@5 ≥ 0.6
- [ ] discover 开启后 recall 高于 baseline（同 eval 集）

---

### Milestone 20：文档 + Phase 2 收尾（Week 18–20）

| ID | 任务 | 文件 | 验收标准 |
|----|------|------|----------|
| 20.1 | Phase 2 用户指南 | `docs/phase-2-user-guide.md` | ingest 长文 / revise / discover / publish |
| 20.2 | 更新 product-design 路线图章节 | `docs/product-design.md` | Phase 2 完成态 |
| 20.3 | `examples/research-topic/` 扩充 discover + publish | examples | 端到端故事 |
| 20.4 | CHANGELOG Phase 2 汇总 | `CHANGELOG.md` | — |
| 20.5 | Phase 2 retrospective：是否启动 2c | 内部 | 数据驱动 |

**Phase 2b 总退出标准：**

- [ ] 200+ 页 vault：query with discover 用户主观满意度可用（内测 N≥5）
- [ ] publish bundle 被至少 1 个外部测试者独立打开并 query 成功

---

## 6. Phase 2c — 按需任务（不阻塞发布）

触发条件：≥3 个用户主动要求数据目录深化，或 `data-catalog` pack 下载/使用显著。

| ID | 任务 | 预估 | 说明 |
|----|------|------|------|
| 2c.1 | `references/queries/<slug>.md` golden SQL 类型 | 1 周 | frontmatter: `validated`, `dialect` |
| 2c.2 | lint：query 引用表存在于 vault | 3 天 | data-catalog checks 扩展 |
| 2c.3 | `mossbase enrich --target <page>` | 2 周 | 单页垂直；MCP 外部源可选 |
| 2c.4 | `mossbase bridge` 只读 mac-to-okf（无 sync） | 1 周 | 导入 KC 样例 bundle |

---

## 7. 技术依赖（Phase 2 新增）

| 依赖 | 用途 | 里程碑 |
|------|------|--------|
| 现有 `ai` + providers | book-tuning, discover, rerank | M13, M16 |
| 可选 `@xenova/transformers` 或 embedding API | 本地 vector | M17 |
| 无新强制运行时 | Phase 2a 不引入 DB | — |

> 具体版本在实现 M17 时锁定于 `phase-1-technical-design.md` 附录更新。

---

## 8. 风险与缓解

| 风险 | 概率 | 影响 | 缓解 |
|------|------|------|------|
| 整书 ingest 成本高 | 高 | 中 | `dry-run`、resume、章级 skip、`max_steps` 配置 |
| PDF 拆分质量差 | 中 | 高 | 优先 MD/EPUB；PDF 推荐 extract skill；`files` 策略手工拆章 |
| Hybrid search 无 API key | 中 | 低 | BM25-only 降级 |
| Discover rerank 慢 | 中 | 中 | lightweight model；可 `--no-rerank` |
| 范围蔓延至企业 catalog | 中 | 高 | 本文档非目标清单；PR review 检查 |

---

## 9. 任务看板视图（按优先级排序）

便于 sprint 规划，所有任务 ID 可直映射 GitHub Issues。

### Sprint 1（W1–2）
- 11.1.1 – 11.1.5
- 11.3.1 – 11.3.4
- 12.1.1 – 12.1.3

### Sprint 2（W3–4）
- 11.2.1 – 11.2.3
- 12.1.4 – 12.2.5
- 13.1.1 – 13.1.3

### Sprint 3（W5–6）
- 13.1.4 – 13.2.9
- 13.3.1 – 13.4.3

### Sprint 4（W7–8）
- 14.1.1 – 14.3.2
- 15.1.1 – 15.3.3

### Sprint 5（W9–11）
- 16.1.1 – 16.2.2

### Sprint 6（W12–14）
- 17.1.1 – 17.3.3

### Sprint 7（W15–16）
- 18.1.1 – 18.2.1

### Sprint 8（W17–20）
- 19.1.1 – 19.2.1
- 20.1 – 20.5

---

## 10. 成功指标

| 指标 | Phase 2a 目标 | Phase 2b 目标 | 测量方式 |
|------|---------------|---------------|----------|
| 7 日二次 ingest/read 率 | ≥25%（内测） | ≥35% | 匿名 CLI telemetry（opt-in）或访谈 |
| Read 完成率 | ≥70% 启动用户 approve | — | work manifest `status=complete` |
| Lint health_score 中位数 | ≥75 | ≥80 | 示例 vault CI |
| Retrieval recall@5 | — | ≥0.6（GA4 eval） | `mossbase eval` |
| Publish 采用 | — | ≥3 次外部 bundle 使用 | 社区反馈 |

---

## 11. 相关文档

- [文档状态索引](DOC-STATUS.md)
- [Phase 1 计划](phase-1-plan.md)
- [Serial Read 技术设计](serial-read-design.md)
- [产品设计 v0.2](product-design.md)
- [质量待办](quality-todo.md)
- [CLI 参考](cli-reference.md)
- [lint-report JSON Schema](lint-report-schema.json)
- [Extraction Skills 设计](extraction-skills-design.md)

---

## 附录 A：Issue 模板建议

```markdown
## 任务 ID
M13.2.5

## 描述
runSerialIngest ingest 阶段：循环 runIngest per chapter

## 验收标准
- [ ] ...
- [ ] 单测 / e2e

## 依赖
M12, M13.1

## 参考
docs/phase-2-plan.md § M13.2.5
docs/serial-read-design.md §5.2
```

## 附录 B：与 Phase 1 计划变更对照

| Phase 1 延后项 | Phase 2 本计划处置 |
|----------------|-------------------|
| `mossbase read` / Serial Read | **M12–M14，P0** |
| `mossbase discover` | **M16，本地版** |
| Hybrid search | **M17** |
| `mossbase publish` | **M18** |
| catalog-bridge / sync | **推迟 Phase 3** |
| `mossbase enrich` | **Phase 2c 按需** |
| Web/Desktop UI | **不纳入 Phase 2** |
