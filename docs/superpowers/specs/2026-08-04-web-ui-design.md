# Mossbase 浏览型 WebUI 设计（packages/web）

> 日期：2026-08-04
> 状态：待实施
> 参考：OpenKB `api.py` + `frontend/`（docs/research/openkb-analysis.md §9）

## 1. 目标与定位

给 mossbase 加一个**只读浏览型 WebUI**：本地 HTTP 服务 + 零依赖静态前端，浏览器里浏览 vault 页面、链接图与 lint 报告。对标 OpenKB WebUI 的浏览部分，不做其 chat/ingest/settings。

已确认的取舍：

- 范围：浏览型（页面列表、Markdown 渲染、graph viewer、lint 报告），只读
- 前端：零依赖静态前端（原生 HTML/CSS/JS，无构建步骤，复用 viewer 的 asset 内嵌模式）
- 刷新：手动刷新，无文件监听/livereload
- 架构：独立 `packages/web`（@mossbase/web），照抄 packages/mcp 的 library/publishable 模式

## 2. 架构

```
packages/web/
├── src/
│   ├── server.ts          # createVaultServer(vaultRoot, opts) → node:http server（零依赖）
│   ├── routes.ts          # 路由表 + handler，纯函数易测
│   ├── data.ts            # 数据装配层：包装 FsKnowledgeStore / runLintDeterministic / buildGraph
│   ├── render/            # 服务端 HTML 渲染（字符串模板）
│   │   ├── page.ts        # 页面浏览 HTML
│   │   ├── index.ts       # 首页（页面列表 + 健康分）
│   │   ├── lint.ts        # lint 报告 HTML
│   │   └── markdown.ts    # 轻量 Markdown→HTML 渲染器（纯函数）
│   └── assets/            # app.css / app.js（原生 JS，无构建）
└── package.json           # @mossbase/web，deps 仅 @mossbase/core（workspace:*）
```

- 启动：CLI 新增 `mossbase serve [--port 4100] [--vault ...]`，内部调 `createVaultServer()`。vault 定位复用 `resolveVaultRoot`/`discoverVaultPath`。
- 默认绑定 `127.0.0.1`（本地工具定位，无认证）。
- 只读：只暴露 GET；不调用 core 任何写方法，天然规避 vault 锁/mutation 问题。
- 数据流：请求 → `data.ts`（每次请求现读文件系统，无缓存——手动刷新语义）→ JSON 或 HTML。
- 包配置照抄 `packages/mcp`：`type: module`、exports 指向 dist、`@nx/js/typescript` 构建、tags `["scope:web", "type:lib", "publishable"]`，并加入 nx.json release 项目列表（如该列表需显式维护）。

### 复用的 core 公共导出（已存在）

- `FsKnowledgeStore`（`listPages`/`readPage`/`readIndex`）
- `runLintDeterministic(vaultRoot)` → `LintReport`（纯确定性，无 LLM，秒级）
- `walkConcepts`/`buildGraph`（graph JSON，与 `mossbase graph` 同源）
- `resolveLink`（`okf/paths.ts`，wikilink 归一化）
- `discoverVaultPath`（vault 定位，CLI 侧用）

若个别导出缺失（如 `walkConcepts`/`buildGraph`/`resolveLink` 未在 index.ts 导出），在 core 做最小补导出并跑 core 回归。

## 3. 路由与 API

全部 GET：

| 路由 | 内容 | 数据来源 |
|---|---|---|
| `/` | 首页 HTML：vault 名、页面数、健康分、按目录分组的页面列表 | `listPages` + `runLintDeterministic` |
| `/pages/*path` | 页面详情 HTML：frontmatter 表 + 渲染正文（内链可跳转） | `readPage` + markdown 渲染 |
| `/graph` | 链接图页：复用 viz.html 模式内嵌 graph JSON | `walkConcepts`/`buildGraph` |
| `/lint` | lint 报告 HTML：健康分、按 severity 分组 issues、provenance 覆盖率 | `runLintDeterministic` |
| `/api/pages` | JSON：页面路径列表 | 同上 |
| `/api/pages/*path` | JSON：`{ path, frontmatter, body }` | 同上 |
| `/api/graph` | JSON：graph bundle | 同上 |
| `/api/lint` | JSON：`LintReport` | 同上 |
| `/assets/*` | 静态 CSS/JS | assets/ 目录，文件名白名单 |

约定：

- 路径安全：`/pages/*`、`/api/pages/*` 路径 resolve 后必须仍在 vaultRoot 内（防 `../` 逃逸），违例 400；页面不存在 404 HTML。
- lint lazy：仅访问 `/`、`/lint`、`/api/lint` 时跑 `runLintDeterministic`，启动时不跑。
- 错误页：统一错误 HTML 模板；`MossbaseError` 显示错误码，其他 500 generic。

## 4. Markdown 渲染与安全

渲染范围（v1 取舍）：

- 支持：标题、段落、粗斜体、行内代码/代码块（escape 后 `<pre>`）、列表、GFM 简单表格、链接
- 内链：`[text](topics/foo.md)` 经 `resolveLink` 归一化后渲染为 `/pages/...` 站内链接；死链加 `class="dangling"` 标灰
- 不做：Katex、Mermaid、语法高亮、图片显示（见下）

实现：自研轻量渲染器（约 150 行，正则分块），`render/markdown.ts`，纯函数 `renderMarkdown(body, currentPath) → string`。

安全（浏览不可信 vault 内容）：

- 输出编码：正文先整体 HTML-escape，渲染器只生成白名单标签；frontmatter 值一律 escape
- 链接 scheme 白名单：href 仅允许 http/https/相对路径；`javascript:` 等剥离
- 图片：v1 不渲染 `<img>`，显示 alt 占位文本（避免再开静态文件攻击面）
- CSP header：`default-src 'none'; style-src 'self'`；graph 页例外（viz.html 内嵌 CSS 与脚本，沿用 viewer 的 `embedJsonInScript` 转义模式，该路由允许 `style-src 'self' 'unsafe-inline'; script-src 'unsafe-inline'`）

## 5. 测试与验收

测试：

- 单测：`render/markdown.ts`（语法/escape/scheme 白名单/wikilink 归一化）、`data.ts`、`routes.ts`（路径逃逸 400、404、各路由 200）
- 集成：`server.spec.ts` 起真实 server（`listen(0)` 随机端口）+ fetch 端到端断言 `/`、`/pages/...`、`/api/*`、`/lint`、`/graph`
- fixture：`mkdtempSync` + `.mossbase/config.yaml` 临时 vault（沿用仓库现有模式）
- 质量门：`pnpm nx test/typecheck/lint @mossbase/web` 全绿；core/mcp 回归不受影响

验收标准：

1. `mossbase serve` 在真实 vault（如 examples/ga4-ecommerce）启动，浏览器可完成：页面列表 → 页面详情（内链点击跳转）→ graph → lint 报告
2. 手动刷新可见磁盘最新内容（无缓存）
3. 含 `<script>alert(1)</script>` 与 `[x](javascript:alert(1))` 的恶意页面被安全渲染（script 变文本、坏链接剥离）
4. `../` 路径逃逸返回 400

## 6. 明确不做（v1 范围外）

- 任何写操作（编辑、ingest、lint --fix 触发）
- query/chat 界面、SSE
- 文件监听/livereload、vault 内图片服务、Katex/Mermaid/语法高亮
- 认证/多用户、多 vault 管理
