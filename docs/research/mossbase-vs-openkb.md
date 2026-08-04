# Mossbase 超越 OpenKB —— 功能对比与超越路线图

> **日期：** 2026-08-04
> **目标声明：** mossbase 的功能最终要**全面强于** OpenKB，而不只是"对齐"。
> **依据：**
> - 源码核对：[openkb-analysis.md](openkb-analysis.md)（OpenKB 真实源码，`D:/Codes/VectifyAI/OpenKB`）
> - 优化提案：[optimization-proposal.md](optimization-proposal.md)（含 v2 核对修订）
> - mossbase 现状：Phase 2 计划 [phase-2-plan.md](../phase-2-plan.md) + 当前源码
> **定义：** "更强"不是 CLI 命令数或功能清单的逐项对打，而是**在信任、知识编译、检索质量、生态接口四个维度建立代差**，同时补齐 OpenKB 已验证的可靠性地基（不得弱于）。

---

## 1. 总判断

OpenKB 是 mossbase 的最佳参考系：同一概念同构（文件即数据库、`index.md`/`log.md` 保留文件、agent 维护、无强制向量库），且已经过生产验证。但它有三个结构性局限，恰好是 mossbase 可以超越的破局点：

| OpenKB 结构性局限 | mossbase 的对应优势 |
|-------------------|---------------------|
| **无信任机制**：agent 写什么就是什么，靠人工 review；无 provenance、无 git 工作流 | **信任链**：`sources`/`verified_at` 溯源写回 + git draft branch + approve/reject + E2E 信任测试（已落地） |
| **检索不可度量**：无向量库、无检索 eval；agent 遍历质量无法量化 | **检索质量闭环**：discover + 混合检索 + `eval retrieval` recall@5（M16–M19 规划） |
| **单一 wiki 模型**：目录结构硬编码在 `schema.py`，换用途=改代码 | **schema-pack**：personal/research/data-catalog 声明式复用同一 runtime（已落地） |
| 自研 Web UI（React + FastAPI） | **MCP 接口**：对接 Cherry Studio / Claude Desktop 等 30+ 客户端（已落地），Web UI 作为 2b 末期权衡 |

mossbase 相对 OpenKB 的净差距集中在两类：
1. **可靠性地基**（锁、journal、崩溃恢复、LLM 管线工程化）——OpenKB 强，mossbase 追赶中（见 [optimization-proposal.md](optimization-proposal.md) OPT-1~13，P0 已开工）
2. **少数功能点**（watch 自动摄取、deck 演示输出）——OpenKB 独有，需要吸收或给出更优解

---

## 2. 功能对比矩阵

图例：✅ 已落地 · 📋 规划中 · ❌ 缺失 · ⚠️ 弱于/部分 · 🏆 代差（领先且难以被抄）

### 2.1 信任与工作流

| 能力 | OpenKB | mossbase | 判定 |
|------|--------|----------|------|
| Provenance（来源溯源写回） | ❌ 无 | ✅ `sources`/`verified_at` + manifest + stale 检测 | 🏆 领先 |
| 变更审批（draft/approve/reject） | ❌ 无 | ✅ git draft branch + approve/reject CLI | 🏆 领先 |
| 变更可审计（git 历史） | ⚠️ 依赖用户自配 | ✅ 原生 git adapter + auto_commit | 🏆 领先 |
| E2E 信任测试（mock model） | ⚠️ 无 CI 级 | ✅ `test/e2e/` CI 必跑 | 🏆 领先 |
| 崩溃恢复（journal） | ✅ 生产级 | ❌ 提案 OPT-3（P0） | ⚠️ 追赶中 |
| 进程级锁 | ✅ portalocker | ❌ 提案 OPT-2（P0） | ⚠️ 追赶中 |
| 原子写 | ✅ | ✅ 已实现（atomic-fs.ts） | 持平 |

### 2.2 知识编译（文档 → 知识）

| 能力 | OpenKB | mossbase | 判定 |
|------|--------|----------|------|
| 长文档结构索引 | ✅ PageIndex 树索引（目录级） | ✅ index.md + 链接图 | 持平 |
| 整本书逐章知识编译 | ❌ 无（PageIndex 只建目录树） | 📋 Serial Read（M12–M14）：逐章 ingest → 概念页交叉链接 → synthesis 页 | 🏆 规划领先 |
| 书级 Tuning（quality overlay） | ❌ 无 | 📋 runBookTuning（M13） | 🏆 规划领先 |
| 断点续跑（failed_chapters/resume） | ⚠️ 部分（编译失败记 warning） | 📋 resume/retry-failed（M13.2.8）+ 提案 OPT-12 | 📋 规划领先 |
| 图片 ingest（含 vision 描述） | ✅ PDF 图片提取/页面转图 | 📋 M15（本地图片 + vision skill） | 追赶中 |
| 结构优化（merge/expand 代价模型） | ✅ tree_optimize.py | ❌ 提案 §5.8（P3 方向） | ⚠️ 落后，远期吸收 |

### 2.3 检索与发现

| 能力 | OpenKB | mossbase | 判定 |
|------|--------|----------|------|
| Agent 化检索（结构下钻） | ✅ retrieve.py 三工具 | ⚠️ 工具可组合但无结构层（提案 OPT-14） | 追赶中 |
| 检索质量度量（eval） | ❌ 无 | 📋 `eval retrieval` recall@5 + CI 防退化（M19） | 🏆 规划领先 |
| 混合检索（BM25+vector） | ❌ 明确不做向量 | 📋 `@mossbase/search`（M17，可降级 BM25-only） | 🏆 规划领先 |
| 发现/分解（discover） | ❌ 无 | 📋 runDiscover（M16）+ query 链式 | 🏆 规划领先 |
| 链接图可视化 | ✅ `/graph/html` 自包含 HTML | ✅ `mossbase graph` + viewer | 持平 |

### 2.4 接口与生态

| 能力 | OpenKB | mossbase | 判定 |
|------|--------|----------|------|
| MCP（多客户端接入） | ❌ 无 | ✅ 三级 capability + async jobs | 🏆 领先 |
| Shell REPL（自然语言路由） | ❌ 无 | ✅ shell dispatch + intent fast-path | 🏆 领先 |
| Web UI | ✅ React + FastAPI + SSE | 📋 2b 末期评估（参考 §9 OpenKB 设计） | ⚠️ 落后，低优先 |
| CLI 命令面 | ✅ 14 命令 | ✅ 15 命令（含 approve/reject/pack/migrate/status） | 持平 |
| Chat 会话持久化 | ✅ 会话文件 | ✅ shell session-store | 持平 |

### 2.5 可编程性与扩展

| 能力 | OpenKB | mossbase | 判定 |
|------|--------|----------|------|
| 多用途模型（schema-pack） | ❌ 单一 wiki 模型 | ✅ personal/research/data-catalog | 🏆 领先 |
| Policies（写入策略编程） | ⚠️ 目录白名单硬编码 | ✅ reference-mint/augment 等声明式 policy | 🏆 领先 |
| Skills 扩展 | ✅ 提示包 + marketplace | ✅ extraction skills + catalog | 持平 |
| 配置分层 | ✅ 三层 + CLI | ✅ 分层（env 覆盖提案 OPT-20） | 持平 |
| Deck 演示输出 | ✅ skill 生成 HTML 演示 | ⚠️ 仅 M19 `--format marp`（低优先） | ⚠️ 落后，可选吸收 |

### 2.6 可靠性工程（OpenKB 生产验证、mossbase 追赶）

| 能力 | OpenKB | mossbase | 判定 |
|------|--------|----------|------|
| 并发限制（semaphore） | ✅ 编译并发 5 | ❌ 提案 OPT-9 | 追赶中 |
| LLM 重试/错误分类 | ✅ 10 次重试 + 401/403 快速失败 | ❌ 提案 OPT-8 | 追赶中 |
| Prompt caching（Anthropic breakpoint） | ✅ | ❌ 提案 OPT-10 | 追赶中 |
| Prompt 注入防御 | ✅ 包裹 + hardening | ⚠️ 仅 skill catalog XML 转义（提案 OPT-11） | 追赶中 |
| 失败隔离/断点续跑 | ✅ 单页失败记 warning | ⚠️ rebuild 无隔离（提案 OPT-12） | 追赶中 |
| 链接图健康（ghost-link/死链） | ✅ strip_ghost_wikilinks + find_broken_links | ⚠️ orphan bug 未修、无死链检测（提案 OPT-5/6/7） | 追赶中 |

### 2.7 OpenKB 独有而 mossbase 缺失（吸收清单）

| 功能 | 价值 | 决策 |
|------|------|------|
| `watch` 文件监听自动摄取（watchdog + debounce） | 高——"living knowledge base" 体验 | **吸收**：提案 §5.8 已列 P3 方向；建议提前到 M15 之后 |
| `deck` HTML 演示生成 | 中——OpenKB 特色卖点 | **评估吸收**：与 M19 `--format marp` 合并为一个方向（幻灯片/演示输出）；不做则明确关闭 |
| Web UI | 高但成本高 | **不追**：MCP + CLI 已覆盖主要用户路径；2b 末期再评估 |
| PageIndex Cloud 集成 | 中——SaaS 依赖 | **不抄**：mossbase 本地优先 |
| `feedback` 命令 | 低 | 不做 |
| save exploration | 中 | 已规划（M15.2 query save UX） |

---

## 3. 超越策略（四步走 + 一个前提）

### 前提：可靠性地基不得弱于 OpenKB（M11.5 可靠性加固）

先完成 [optimization-proposal.md](optimization-proposal.md) 的 P0/P1（OPT-1~13），否则"功能更强"没有底座。OpenKB 的锁/journal/ghost-link/重试/缓存是它敢让 agent 长时间自治的资本，mossbase 必须同等拥有。**当前：OPT-1/4 已实现待提交，优先完成剩余收尾 + OPT-2/3/5/6。**

### Step 1 信任链做透（已领先，拉开差距）

- provenance 从"写回"升级为"校验"：lint `sources` 引用与 manifest 对账（`source_id` 必须真实存在）→ 新增 lint check
- approve/reject 支持**逐页 diff review**（`mossbase diff` 显示 draft 分支与 main 的页面级变化，agent 写的每页都可审）
- 过期检测升级：`verified_at` 超期 + source hash 变化 → lint warning（已有 stale 检测，扩展阈值可配置）
- E2E 场景扩充：崩溃恢复（kill -9）进 CI

### Step 2 知识编译建立代差（M12–M15 Serial Read）

这是**从"文档索引"到"知识编译"的维度跃迁**——OpenKB 的 PageIndex 只是把书变成目录树，mossbase 的 Serial Read 把书变成**互相链接的概念图**（逐章 ingest + book tuning overlay + synthesis 页 + 交叉链接）。落地后 mossbase 的长文档问答质量直接碾压"目录树 + agent 下钻"。

- M12–M14 按计划落地；质量验收锚点：10 章 fixture 全书完成 + 概念页交叉链接可图视化
- 配套 OPT-14（三段式检索工具），让 agent 在"index → structure → 局部正文"下钻
- M15 图片 ingest 补齐多模态输入

### Step 3 检索质量可度量（M16–M19）

OpenKB 的检索依赖 agent 自由发挥且无法评估；mossbase 用 `eval retrieval`（recall@5）+ discover + hybrid search 建立**可量化、可回归**的检索质量。这是 OpenKB 在架构上不愿意做（明确无向量）也做不到（无 eval 基建）的维度。

- M16 discover：200 页 fixture recall 优于单次 search_kb
- M17 hybrid：500 页 synthetic vault recall@10 优于纯 grep；无 embedding key 降级 BM25
- M19 eval：CI 防退化，recall@5 ≥ 0.6（GA4 集）
- 落地 OPT-15（search.strategy 死配置）作为前置

### Step 4 生态接口保持领先 + 吸收 OpenKB 独有项

- MCP 持续跟进新客户端协议（async jobs、progress 通知）
- 吸收 `watch`：`mossbase watch` 监听 `sources/inbox/`（debounce + hash 去重 + 复用 ingest mutation），参考 OpenKB `watch_service.py` 但复用 mossbase 的 draft/provenance 管线（比 OpenKB 的裸摄取更安全）
- Deck 方向：合并进 M19 `query --format`（marp/HTML 演示），与 skill 系统打通

---

## 4. 明确不做的（保持克制，避免追尾）

| 不做的 | 原因 |
|--------|------|
| 复制 OpenKB 的 Web UI 栈（FastAPI + React） | MCP + CLI + shell 已覆盖；Web UI 等 2b 末期用户数据说话 |
| PageIndex Cloud 集成 | 依赖 SaaS，与本地优先冲突 |
| 向量库作为强制依赖 | 混合检索做成可选（M17 降级），保持零基础设施 |
| 照抄 OpenKB 的硬编码目录模型 | schema-pack 声明式模型已经是更优解 |
| 追求命令数对打 | 以质量闭环（eval）和信任链取胜，不做功能堆砌 |

---

## 5. 落地时间线

```
当前（2026-08）  OPT-1/4 提交固化 → M11.5a（锁 + orphan bug）→ M11.5b（journal + 死链）
M12–M14         Serial Read（Step 2）+ OPT-8~12、OPT-14（管线工程化补齐）
M15             图片 ingest + ghost-link/命名空间/frontmatter（OPT-7/13/16/17）
M16–M19         discover → hybrid → publish → eval（Step 3，检索质量闭环）
M20+            watch 自动摄取（Step 4）+ deck/marp 演示输出（评估）
```

**判定基准（每个里程碑对照 OpenKB）：** 该里程碑对应能力不低于 OpenKB 的实现深度（可靠地基层），或为 OpenKB 完全没有的能力（信任/编译/检索质量层）。

---

## 6. 结论

mossbase 超越 OpenKB 的路径不是"补功能"，而是已经铺开的三条代差线：

1. **信任**：OpenKB 没有 provenance / draft / approve，mossbase 已有——这是结构性优势，继续做透
2. **知识编译**：Serial Read 把"书"变成"概念图"，OpenKB 的 PageIndex 只做"目录树"
3. **可度量**：eval + discover + hybrid 让检索质量可量化、可回归，OpenKB 的 agent 遍历不可度量

需要追赶的只有：可靠性地基（OPT-1~13，已开工）与两个功能点（watch、deck）。以"不弱于 OpenKB 的可靠性 + 超越 OpenKB 的信任/编译/检索"为完成定义。
