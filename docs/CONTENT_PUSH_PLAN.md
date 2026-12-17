# 项目卡片下方内容推送 · 设计方案（Project Signal）

> 状态：**MVP 已实现**（2026-12-17）。目标：让每个项目通过 API 把「各种格式的内容」推送到城市光链页面，
> 显示在项目卡片下面，并由页面通过 API 实时获取、自动更新。示例：股市走势图、统计数字、表格、动态列表等。
>
> **已确认并落地的取舍**：① 图表用展示页自带的**纯 SVG 自绘**（折线/面积/柱状/K 线，无 ECharts / canvas）；② 内容由**项目主动 PUT 推送**，图谱服务不主动抓行情；③ **不做 `embed` / 自定义 iframe**，只做声明式内置块；④ 页面每 **5 秒**轮询一次（带 `If-None-Match`/ETag），落在 3–10 秒目标内。
>
> **当前实际实现**：`PUT / GET / DELETE /api/v1/projects/{id}/content`；`project_content` 表；服务端校验/归一化；前端 `ProjectContentUI`（5s 轮询、缓存、切换项目立即加载）；SVG 渲染器；内容区位于左侧项目卡片下方；支持 `stat-grid / chart / markdown / list / table / progress / image`。**尚未实现**：`PATCH`、SSE 实时流（当前轮询已满足 5s 刷新）、`embed`、上游 `feedUrl` 定时拉取、管理窗口的内容 JSON 编辑器与预览、revision 历史回滚。以下设计文档保留这些作为后续扩展。实际 API 与字段口径以 [INTEGRATION.md](INTEGRATION.md) 2.9 节与 `docs/openapi.json` 为准。

## 1. 为什么用「声明式内容块」而不是直接推 HTML

推荐让项目推送 **结构化 JSON（内容块 / widgets）**，前端按块类型渲染，而不是推任意 HTML：

- **安全**：项目推送的内容是不可信数据。禁止原始 HTML / inline script，就没有 XSS 面；现有页面约定所有文本用 `textContent` 渲染。
- **风格统一**：同一套深色玻璃主题、字体、强调色、动画；各种格式由前端统一渲染。
- **可控的实时更新**：每个块有稳定结构，服务端只做校验/存储/广播，前端按块增量更新。
- **可扩展**：新增一种格式 = 新增一个 `kind` 渲染器（如 `chart`、`candlestick`、`stat-grid`、`table`、`embed`），旧页面可平滑降级。

> 如果确实需要完全自定义的交互内容，再用受限的 `embed` 块（iframe + sandbox + 来源白名单），不把任意脚本注入主页面。

## 2. 数据流与接口

```text
项目后端 / Cron / GitHub Action
        │  PUT /api/v1/projects/{id}/content   (ATLAS_PUSH_TOKEN)
        ▼
atlas 服务 (SQLite project_contents + revision + ETag)
        │  SSE  GET /api/v1/projects/{id}/content/stream
        │  或轮询 GET /api/v1/projects/{id}/content (If-None-Match)
        ▼
城市光链页面 → 右侧项目卡片下方 <section class="project-content"> 渲染
```

### 2.1 接口

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| `PUT` | `/api/v1/projects/{id}/content` | Token | 整体替换某个项目的最新内容（幂等 + revision 自增 + ETag） |
| `PATCH` | `/api/v1/projects/{id}/content` | Token | 局部更新（如只替换某个 block） |
| `DELETE` | `/api/v1/projects/{id}/content` | Token | 清空该项目内容 |
| `GET` | `/api/v1/projects/{id}/content` | 否 | 最新内容 + `revision` / `updatedAt` / `etag`；支持 `If-None-Match` → 304 |
| `GET` | `/api/v1/projects/{id}/content/stream` | 否 | **SSE**：内容变化时推送 `event: content`，每 20s 心跳 `event: ping`；重连带 `Last-Event-ID` |
| `GET` | `/api/v1/content/stream` | 否 | 可选：所有公开项目的变更通知（只推 projectId + revision，前端只拉当前选中项目） |

- SSE 是单向服务器→浏览器推送，适合这里「内容在服务端被项目随时更新」；浏览器原生 `EventSource` 自动重连，经过反向代理也比 WebSocket 简单。**轮询兜底**：SSE 不可用时每 10s（可配置）带 ETag 请求 GET，成本极低。
- 页面只为**当前显示的项目**建立 SSE 连接；切换卡片/卫星时断开旧连接、从缓存立即渲染、按需连新连接。
- 服务端发送 `Cache-Control: no-cache`、`ETag: "rev-N"`；SSE 代理关闭缓冲（`X-Accel-Buffering: no`）。
- 写接口沿用现有 `ATLAS_PUSH_TOKEN`、CORS、限流（建议独立 `CONTENT_RATE_LIMIT_PER_HOUR` 或共用 push 限流）。内容不存在时 GET 返回 `{ content: null }` 而不是 404，页面不显示内容区。
- 存储：SQLite 新表 `project_content(project_id PK, revision INTEGER, payload TEXT, updated_at TEXT, etag TEXT)`；保留最近 5 个 revision 便于回滚/审计（可选）。

### 2.2 推送示例（股市 + 统计）

```bash
curl -fsS -X PUT "http://127.0.0.1:4173/api/v1/projects/ashares-pk/content" \
  -H "Authorization: Bearer $ATLAS_PUSH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "version": 1,
    "title": "A股盘面",
    "updatedAt": "2026-12-17T02:30:00Z",
    "blocks": [
      {
        "kind": "stat-grid",
        "items": [
          { "label": "上证指数", "value": "3,245.67", "delta": "+0.86%", "direction": "up" },
          { "label": "北向资金", "value": "42.3 亿", "delta": "+12.1 亿", "direction": "up" },
          { "label": "涨跌家数", "value": "3120 / 1890", "delta": "偏多", "direction": "up" }
        ]
      },
      {
        "kind": "chart",
        "chart": "line",
        "title": "上证指数 · 分时",
        "height": 120,
        "xLabel": "09:30 → 15:00",
        "series": [
          { "name": "上证", "tone": "mint",
            "points": [["09:30", 3220.1], ["10:00", 3231.4], ["10:30", 3228.8], ["11:00", 3239.2], ["13:00", 3241.5], ["14:00", 3248.7], ["15:00", 3245.67]] }
        ]
      },
      { "kind": "markdown", "text": "**资金面**：北向净流入，题材集中于算力与半导体。" },
      { "kind": "list", "items": [
        { "label": "今日最活跃", "value": "算力 · 11 只涨停", "tone": "amber" },
        { "label": "下一个解禁日", "value": "12-19", "tone": "muted" }
      ] }
    ]
  }'
```

K 线也能直接表达：

```json
{
  "kind": "chart",
  "chart": "candlestick",
  "height": 140,
  "series": [{
    "name": "日K",
    "points": [
      { "t": "12-15", "o": 3201.2, "h": 3240.0, "l": 3198.4, "c": 3238.1, "v": 3821 },
      { "t": "12-16", "o": 3239.0, "h": 3261.7, "l": 3226.2, "c": 3245.67, "v": 4120 }
    ]
  }]
}
```

## 3. 内容 JSON 结构（v1）

```json
{
  "version": 1,
  "projectId": "ashares-pk",
  "title": "可选标题",
  "updatedAt": "2026-12-17T02:30:00Z",
  "revision": 42,
  "refresh": { "intervalMs": 10000 },
  "blocks": [ { "kind": "…" } ]
}
```

- `revision` / `updatedAt` 由服务端生成；`version` 用于 schema 演进。
- `blocks` 最多 12 个；整包建议 ≤ 48 KB（图表数据可压缩到 2~3 位小数；折线最多 240 点、K 线最多 120 根）。
- 每个 block 都有可选 `id`（用于 PATCH 定位）、`title`、`tone`、`span`（`full` 或 `half`，用于两列网格）。

### 3.1 推荐的内置块（第一批）

| `kind` | 用途 | 主要字段 |
| --- | --- | --- |
| `stat-grid` | 统计信息（可 2–3 列） | `items[{label, value, unit?, delta?, direction?("up"/"down"/"flat"), tone?}]` |
| `chart` | 折线 / 面积 / 柱状 / K 线 | `chart: "line"|"area"|"bar"|"candlestick"`、`series[]`、`xLabel?`、`yLabel?`、`height?`、`legend?` |
| `markdown` | 短文案 / 资讯 | `text`（仅支持粗体、斜体、行内代码、链接、换行、列表；前端转义后再排版） |
| `table` | 表格 | `columns[{key,label,align?}]`、`rows[]{…}` |
| `list` | 榜单 / 状态行 | `items[{label, value, tone?, delta?, href?}]` |
| `progress` | 进度 / 占比 | `items[{label, value(0-100), display?, tone?}]` |
| `image` | 图片（https 或站内） | `src`、`alt`、`href?`、`height?` |
| `embed` | 兜底：复杂第三方组件 | `src`（白名单域名）、`height`、`title`；使用 `<iframe sandbox="allow-scripts allow-same-origin">`，无 allow-top-navigation / allow-popups |

图表不引入重型图表库也可用 SVG 自绘（折线/面积/柱状/K 线 + 网格 + 悬浮提示），保持页面轻量与视觉统一；若需要交互缩放/多指标叠加，可评估按需加载 ECharts（作为 `chart` 渲染器的可选依赖）。

### 3.2 数据来源的两种模式

1. **项目主动推送（推荐先做）**：项目自己的后端/定时器从行情源拿到数据，归一化后 `PUT /content`。项目完全控制数据口径，图谱服务只做展示。
2. **图谱服务拉取（后续）**：项目在内容里登记 `feedUrl`（或单独配置），服务端按 `refresh.intervalMs` 定时拉取并缓存，再广播 SSE。需要 URL 白名单 / SSRF 防护 / 超时 / 重试 / 响应大小上限，复杂度更高，放到二期。

> 实时性口径：图谱 API 不会替项目去抓行情；它负责把项目推上来的最新内容尽快送到浏览器（SSE 通知 + revision 校验）。项目侧行情刷新频率决定真正的内容新鲜度。

## 4. 页面渲染与布局

- 位置：项目卡片**下面**，在右侧 `.project-panel` 内新增 `<section class="project-content">`（卡片 → 内容 → 分页圆点/箭头）。内容区高度限制（例如桌面 180–260px，内部滚动），避免把卡片面板撑到与底部标语重叠；空内容时不渲染标题与占位，保持现在的紧凑卡片。
- 加载/更新：切到某个项目时若有缓存立即渲染（避免闪白），同时发 `GET /content` 校验 revision；SSE 收到 `content` 事件后比较 revision，只更新变化区域。顶部显示小型 `LIVE · 2s 前更新` 或时间戳（可选）；加载失败静默保留旧内容。
- 移动端：内容区随面板叠在卡片下方，最大高度 160px，内部滚动；图表宽度自适应。
- 管理窗口（`管理项目`）后续可加「内容 JSON」编辑框 + 实时预览 + 校验报错；先支持 API 推送。
- 内容属于公开数据（匿名可读）；不要在内容里放密钥/用户隐私数据。隐藏项目的内容接口返回 404 / 不展示。

## 5. 安全与校验清单

- 仅允许已注册的 block 类型；未知 `kind` 跳过并在推送时返回 `400 validation_error`（带 `details[].path`）。
- 文本字段长度限制；URL 仅 `https:` 或站内 `/`；拒绝 `javascript:`/`data:`；图片只允许 https 或站内；`embed` 域名白名单 + `sandbox`。
- 不使用 `innerHTML` 渲染远程字段；Markdown 先转义再应用有限的格式化。
- 整包大小 / block 数 / 图表点数上限；推送限流；写接口 Token 鉴权；CORS 写白名单沿用现有策略；GET/SSE 公开只读。
- 内容与项目绑定：项目被隐藏/删除后内容不展示；项目 ID 不存在返回 404。
- 所有图表/表格数据只读展示，不执行远程脚本；SSE 负载仅包含 `event` + JSON。

## 6. 实施阶段（建议）

- **Phase 1（MVP）**：`project_content` 表、PUT/GET/DELETE/PATCH + SSE（+轮询兜底）、schema 校验、`stat-grid` / `chart`(line/area/bar/candlestick) / `markdown` / `list` / `table` 的 SVG 渲染、右侧卡片下方内容区、文档 + OpenAPI + 测试；管理窗口 JSON 编辑器与预览作为加分项。
- **Phase 2**：`embed` 白名单 iframe、`image`/`progress`、上游 `feedUrl` 定时拉取、revision 历史/回滚、内容模板（如「股票卡片」一键生成 JSON）、主题色自定义。

## 7. 需要确认的点

1. 图表范围：先做 SVG 自绘（轻量、统一）还是直接引入 ECharts（交互更强、体积更大）？
2. 推送是项目主动 `PUT`，还是希望图谱服务主动去拉项目的行情接口？前者简单可靠，建议先做。
3. `embed` 自定义 iframe 是否需要？如果需要，请提供允许的域名清单。
4. 实时更新频率目标：行情类 3–10 秒级可以接受吗（SSE 推送 + 项目侧刷新）？
