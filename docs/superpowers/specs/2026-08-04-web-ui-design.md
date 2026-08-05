# Mossbase WebUI 设计（packages/web）

> 更新：2026-08-05（v2，对齐 OpenKB WebUI）
> 原始版本（只读 SSR）：2026-08-04

## 1. 目标与定位

给 mossbase 提供一个**功能对齐 OpenKB WebUI 的本地 Web 界面**：React SPA + 本地 HTTP API 服务。覆盖浏览、编辑、问答（SSE）、导入（SSE）、设置、i18n、主题切换。启动方式保持 `mossbase web`（默认 4100，127.0.0.1）。

对齐项（对照 `docs/research/openkb-analysis.md` 中的 OpenKB frontend）：

| OpenKB | Mossbase 对应 |
|---|---|
| AppSidebar（KB 列表 + 导航） | AppSidebar（vault 信息 + Home/Pages/Graph/Ingest/Lint/Settings） |
| Home（最近会话 + 常驻输入框） | Home（vault 概览 + 健康分 + 最近动态 + 常驻输入框） |
| ChatSession（SSE 流式问答） | Chat（SSE query，会话本地持久化 localStorage） |
| KbDetail（index/概念/实体/文档） | Pages 列表 + PageView（frontmatter + Markdown + 编辑/删除 + 出链/反向链接） |
| Documents 上传（SSE 进度） | Ingest（文件拖拽上传 + URL/GitHub，SSE 步骤进度，草稿分支批准/拒绝） |
| Graph（visualize） | Graph（内嵌 core `renderGraphHtml` iframe） |
| Lint 报告 | Lint（健康分 + severity 分组 + 深度检查 SSE） |
| Settings（全局配置） | Settings（vault config 编辑 + agent 模型 + About） |
| 主题 light/dark/system + zh/en i18n | 同左 |
| 401 ConnectionDialog | 不需要（本地服务） |

## 2. 架构

```
packages/web/
├── src/                  # 服务端库（node:http，零框架）
│   ├── server.ts         # createVaultServer + listenVaultServer
│   ├── routes.ts         # 路由表（JSON + SSE + 静态托管 dist/ui）
│   ├── data.ts           # VaultData：读 + 运行时操作（query/ingest/lint/config/page 写）
│   ├── sse.ts            # SSE 连接助手
│   └── version.ts
├── ui/                   # React SPA（Vite + React 19 + Tailwind + shadcn）
│   └── src/…
└── dist/                 # 构建产物：服务端 js + ui/（SPA 静态资源）
```

- 构建：`tsc -p tsconfig.lib.json` → `tsc -p ui/tsconfig.json --noEmit` → `vite build --config ui/vite.config.ts`
- 前端路由：HashRouter（`/#/…`），无服务端 fallback 需求
- 数据流：SPA → `/api/*`（fetch/SSE）→ data.ts → core runners/store

## 3. API 一览

读（GET）：`/api/meta`、`/api/config`、`/api/pages`、`/api/pages/<path>`、`/api/page/links/<path>`、`/api/graph`、`/api/graph/html`、`/api/lint`、`/api/log`、`/api/docs`、`/api/status`

写：`PATCH /api/config`（merge-patch + zod 校验）、`PUT /api/page/<path>`（parseOKF + validateForWrite + vault 锁）、`DELETE /api/page/<path>`

SSE（POST，`text/event-stream`）：`/api/query`（delta/step/final/error/done）、`/api/ingest`（step/warning/final/error/done）、`/api/ingest/upload`（file_start/file_done + ingest 事件，raw body 流式写入 sources/raw）、`/api/lint/run`（step/final{report}/error/done）

Git：`POST /api/draft/approve`、`POST /api/draft/reject`

静态：`/` + `/assets/*` → `dist/ui`（SPA index.html fallback；未构建时 404 提示）

安全：所有 HTML 带 CSP；页面路径白名单（`safePagePath`：拒绝 `../`、绝对路径、非 `.md`）；SSE 客户端断开 → AbortController → runner abortSignal。

## 4. 明确不做

- 多 vault 管理、认证（本地单用户工具）
- deck/skill 类 artifact 命令（mossbase 无此能力）
- 文件监听/livereload

## 5. 测试

- `data.spec.ts`：VaultData 全部读/写/SSE 事件（MISSING_API_KEY 快速失败路径）
- `routes.spec.ts`：真实 HTTP server 端到端（JSON/SSE/路径逃逸/404/写操作）
- CI：`pnpm nx run-many -t lint test build typecheck` 全绿
