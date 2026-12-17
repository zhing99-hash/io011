# io011.com · 项目光链 接入文档

> 面向「想把自己的项目卡片展示到 io011.com 城市光链页面」的项目维护者与 AI 助手。
> 读这一份文档就能完成对接：推送项目信息、读取项目列表、上报与读取来访计数。
>
> 版本：API `v1`（`1.0.0`） · 最后更新：2026-12-16

## 0. 一分钟了解

- 页面地址（本地演示）：`http://127.0.0.1:4173/`
- API 根地址：`http://127.0.0.1:4173/api/v1`
- 机器可读契约：`GET /api/v1/openapi.json`
- 接入文档（本文件）：`GET /docs/INTEGRATION.md`
- 能力发现：`GET /api/v1` 或 `GET /api/v1/meta`
- 公开项目列表：`GET /api/v1/projects`（无需鉴权）；静态降级文件：`GET /data/projects.json`
- **可视化管理窗口**：打开页面后点右上角「管理项目」，输入 `ATLAS_PUSH_TOKEN` 即可添加、编辑、隐藏/恢复、删除项目并上传图标（无需改 JSON）；Token 只保存在当前标签页的 `sessionStorage`。
- **每个项目自己的浏览统计**：把 `<script defer src="http://127.0.0.1:4173/tracker.js" data-project="<项目ID>"></script>` 加到项目自己的每个页面；统计 API 为 `POST /api/v1/projects/{id}/visits`、`GET /api/v1/projects/{id}/stats`（详见 3.5 节），与展示页本身的来访计数彼此独立。
- 需要鉴权的只有 **写项目**、**管理列表**、**图标上传** 和 **手动同步 GitHub**：请求头带 `Authorization: Bearer <ATLAS_PUSH_TOKEN>`

数据分两层：

1. **GitHub 自动同步层**：`zhing99-hash` 的公开仓库（名称、简介、语言、Stars、链接）。默认已同步 12 个仓库到 `data/github-projects.json`，运行中会定时从 GitHub API 刷新，失败时自动回退旧快照。
2. **推送覆盖层**：通过下面的 `PUT/PATCH` 写入 `data/projects.json` 的展示字段（名称、标语、图标、标签、置顶、隐藏等），覆盖在 GitHub 数据之上。

最终展示 = GitHub 基础数据 + 推送覆盖，按 `order` 升序排序。

**图标与项目链接的来源**（合并后的生效值）：

- `icon`：推送/管理窗口保存的覆盖值 → （GitHub 仓库不提供图标）→ 空。为空时前端用 `name` / `id` 生成「首字母 / 首字」徽标 + `accent` 配色。当前只有 `io011` 有自定义图标 `/brand/io011-mark-180.png`，其余 11 个项目都是自动徽标。管理窗口可用图片 URL 或上传 PNG/JPG/WebP（服务端保存到 `data/uploads/icons/`，返回 `/uploads/icons/...` 链接，再写入 `icon`）。
- `url`：推送/管理窗口保存的 `url` 覆盖值 → GitHub 仓库的 `homepage`（必须是合法 `https://`）→ GitHub 仓库地址 `html_url`（仓库名即 id）。例如 `io011` → `https://io011.com`（覆盖），`awesome-dsh-plugin` → `https://awesome-dsh-plugin.com`（GitHub homepage），`oss-workbench` → GitHub 仓库（覆盖）。`dsh-dafeiyu-stockpanel` 的 GitHub homepage 指向了 `dsh-dafeiyu-jinrong`，所以在管理窗口里单独改它的 `url` 即可修正（无需改 GitHub 仓库设置）。

## 1. 鉴权

写接口需要服务端 `.env` 中配置的 `ATLAS_PUSH_TOKEN`：

```http
Authorization: Bearer <ATLAS_PUSH_TOKEN>
```

- Token 只放在调用方服务端 / CI Secret 中，**不要**写进浏览器前端或公开仓库。
- 服务端未配置 Token 时，写接口返回 `503 push_disabled`；缺失或错误返回 `401 unauthorized`。
- 本地 `.env` 已生成随机 Token；`.env.example` 是配置模板。`.env` 不进 git。
- 跨域浏览器调用写接口还需要把来源加入服务端 `CORS_ORIGINS`（逗号分隔）；同源和服务器到服务器调用（curl / CI）不需要。
- 页面内「管理项目」窗口使用同一枚 Token：由使用者手动输入并存入 `sessionStorage`（关闭标签页即清除），不在任何静态文件里；退出管理会立即清除。若 Token 泄露，请修改 `.env` 并重启服务。

## 2. 项目推送 API

### 2.1 接口一览

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/projects` | 否 | 列表；支持 `?featured=1&limit=N` |
| `GET` | `/api/v1/projects/{id}` | 否 | 单个项目；隐藏/不存在返回 404 |
| `PUT` | `/api/v1/projects/{id}` | 是 | **主推送接口**：新增或整体替换该项目的推送覆盖（幂等） |
| `PATCH` | `/api/v1/projects/{id}` | 是 | 局部更新推送覆盖；`null` 表示清除该字段的覆盖 |
| `DELETE` | `/api/v1/projects/{id}` | 是 | 删除项目（GitHub 同步来源的项目会被写入 `hidden:true` 隐藏） |
| `POST` | `/api/v1/projects/sync` | 是 | 立刻从 GitHub 同步一次仓库列表 |
| `GET` | `/api/v1/manage/projects` | 是 | 管理列表：含隐藏项目、`hasOverride` / `fromGithub` 标记（供管理窗口使用） |
| `POST` | `/api/v1/uploads/icon` | 是 | 上传图标（`application/json`，base64 Data URL）；返回站内 `/uploads/icons/...` 链接 |
| `GET` | `/api/v1/projects/{id}/content` | 否 | 读取项目卡片下方推送的最新内容（公开；支持 `If-None-Match` → 304） |
| `PUT` | `/api/v1/projects/{id}/content` | 是 | **推送项目内容**（声明式内容块 JSON，整体替换，revision 自增） |
| `DELETE` | `/api/v1/projects/{id}/content` | 是 | 清空该项目的推送内容 |

`id` 规则：2–40 位小写字母、数字、`.`、`_`、`-`，以字母或数字开头。GitHub 仓库的 id 就是**仓库名的小写形式**（例如 `oss-workbench`、`sttp`、`ashares-pk`）。推送时大小写不敏感，存储为小写。

### 2.2 项目字段

| 字段 | 类型 / 限制 | 写入 | 说明 |
| --- | --- | --- | --- |
| `id` | string，2–40，`[a-z0-9._-]` | 仅 URL | 项目唯一标识，由 URL 决定，body 里的 `id` 会被忽略 |
| `name` | string，1–56 字符 | 可写 | 卡片与卫星显示名称；独立项目必填 |
| `tagline` | string，≤80 字符 | 可写 | 一句话简介；缺省取 GitHub 简介的前 84 字 |
| `description` | string，≤400 字符 | 可写 | 详细说明（纯文本，不渲染 HTML）；缺省取 GitHub 简介 |
| `url` | https 链接，≤300 | 可写 | 点击卡片/卫星后打开的项目网址；独立项目必填；覆盖 GitHub 项目时缺省用 GitHub 主页或仓库地址 |
| `repo` | https 链接，≤300 | 可写 | 源码仓库地址；缺省为 GitHub 仓库地址 |
| `icon` | https 图片链接 或 `/` 开头的站内资源路径，≤500 | 可写 | 方形图标（卡片 + 卫星共用）；缺省时前端用项目名生成字母/汉字徽标。站内路径示例：`/brand/io011-mark-180.png`、上传后的 `/uploads/icons/<hash>.webp` |
| `cover` | https 图片链接，≤500 | 可写 | 预留的卡片封面图（当前卡片不使用） |
| `tags` | string[]，≤6 个，每个 ≤20 字，总长 ≤120 | 可写 | 标签；缺省由 GitHub 语言 + topics 生成 |
| `accent` | `#RRGGBB` | 可写 | 卡片/卫星强调色；缺省按 id 哈希取色 |
| `featured` | boolean | 可写 | 精选标记，参与排序与 `?featured=1` 筛选 |
| `order` | 整数，-999–999 | 可写 | 排序权重，越小越靠前；未设置按 1000 处理 |
| `hidden` | boolean | 可写 | `true` 时不出现在公开列表/详情中 |
| `status` | `active` / `wip` / `archived` | 可写 | 项目状态；缺省 `active`（归档仓库为 `archived`） |
| `language` | string，≤30 | 可写 | 主要语言；缺省取 GitHub 语言 |
| `stars` / `forks` / `fork` | number / number / boolean | 只读 | 来自 GitHub 同步，写入会被忽略 |
| `source` | `github` / `push` / `github+push` | 只读 | 当前记录的数据来源 |
| `updatedAt` | ISO 时间 | 只读 | 最近一次推送覆盖（或 GitHub pushed_at）的时间 |
| `repoUpdatedAt` | ISO 时间 | 只读 | GitHub 仓库的 pushed_at |

> 安全约定：全部文本字段只按纯文本展示，前端不使用 `innerHTML` 渲染项目内容；`url`/`repo`/`icon` 校验协议，拒绝 `javascript:`、`data:` 等；未知字段和只读字段会被忽略。

### 2.3 PUT：新增或整体替换推送覆盖

`PUT` 用请求体**整体替换**该项目的推送字段（没传的字段退回 GitHub 基础数据；独立项目则必须带 `name` 与 `url`）。重复执行同一请求是幂等的。

```bash
ATLAS_URL=http://127.0.0.1:4173
ATLAS_PUSH_TOKEN=<ATLAS_PUSH_TOKEN>

curl -fsS -X PUT "$ATLAS_URL/api/v1/projects/io011" \
  -H "Authorization: Bearer $ATLAS_PUSH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "IO011 · 第三结点",
    "tagline": "企业 AI 连接平台",
    "description": "面向企业自行部署的多助手连接基础：统一接口、身份、权限与数据接入。",
    "url": "https://io011.com",
    "repo": "https://github.com/zhing99-hash/io011",
    "icon": "/brand/io011-mark-180.png",
    "tags": ["AI Gateway", "MCP", "OAuth"],
    "accent": "#4f8cff",
    "featured": true,
    "order": 2
  }'
```

成功响应 `201`（首次写入覆盖）或 `200`（替换已有覆盖）：

```json
{
  "project": {
    "id": "io011",
    "name": "IO011 · 第三结点",
    "tagline": "企业 AI 连接平台",
    "description": "面向企业自行部署的多助手连接基础：统一接口、身份、权限与数据接入。",
    "url": "https://io011.com",
    "repo": "https://github.com/zhing99-hash/io011",
    "icon": "/brand/io011-mark-180.png",
    "cover": null,
    "tags": ["AI Gateway", "MCP", "OAuth"],
    "language": "JavaScript",
    "stars": 1,
    "forks": 0,
    "fork": false,
    "status": "active",
    "featured": true,
    "order": 2,
    "accent": "#4f8cff",
    "hidden": false,
    "source": "github+push",
    "updatedAt": "2026-12-16T05:40:00.000Z",
    "repoUpdatedAt": "2026-12-01T02:11:09.000Z"
  },
  "created": false,
  "replaced": true
}
```

**独立项目**（不是 `zhing99-hash` 的 GitHub 仓库）示例：

```bash
curl -fsS -X PUT "$ATLAS_URL/api/v1/projects/my-tool" \
  -H "Authorization: Bearer $ATLAS_PUSH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "My Tool",
    "tagline": "一句话说明它是什么",
    "url": "https://my-tool.example.com",
    "icon": "https://my-tool.example.com/icon.png",
    "tags": ["CLI", "Open Source"],
    "order": 20
  }'
```

> 覆盖 GitHub 同步的项目时，`url` 可省略（默认取仓库的 Homepage，否则 GitHub 仓库地址）；独立项目省略 `url` 会返回 `400 validation_error`。

### 2.4 PATCH：局部更新

只修改传入的字段；传 `null` 清除该字段的推送覆盖（退回 GitHub 数据或默认值）。

```bash
# 置顶 + 换图标
curl -fsS -X PATCH "$ATLAS_URL/api/v1/projects/epic" \
  -H "Authorization: Bearer $ATLAS_PUSH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "featured": true, "order": 3, "accent": "#ff9a7a" }'

# 隐藏（不出现在页面和公开 GET 中）
curl -fsS -X PATCH "$ATLAS_URL/api/v1/projects/epic" \
  -H "Authorization: Bearer $ATLAS_PUSH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "hidden": true }'

# 取消隐藏；清除自定义图标，退回默认徽标
curl -fsS -X PATCH "$ATLAS_URL/api/v1/projects/epic" \
  -H "Authorization: Bearer $ATLAS_PUSH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "hidden": false, "icon": null }'
```

成功返回 `200 { "project": { ... } }`；项目不存在返回 `404 not_found`。

### 2.5 DELETE

```bash
curl -fsS -X DELETE "$ATLAS_URL/api/v1/projects/my-tool" \
  -H "Authorization: Bearer $ATLAS_PUSH_TOKEN"
```

- 独立推送项目：删除覆盖记录，项目消失。
- GitHub 自动同步的项目：向 `data/projects.json` 写入 `{"id": "...", "hidden": true}` 墓碑，使其隐藏；想恢复请用 `PATCH {"hidden": false}` 或重新 `PUT`。

响应：`{ "deleted": true, "id": "my-tool", "hiddenByOverride": false }`。

### 2.6 公开读取

```bash
curl -fsS "$ATLAS_URL/api/v1/projects" | jq .
curl -fsS "$ATLAS_URL/api/v1/projects/io011" | jq .
curl -fsS "$ATLAS_URL/api/v1/projects?featured=1&limit=4" | jq .
```

列表响应：

```json
{
  "projects": [ { "id": "oss-workbench", "name": "OSS Workbench", "...": "..." } ],
  "meta": {
    "total": 12,
    "returned": 12,
    "pushEnabled": true,
    "github": { "user": "zhing99-hash", "count": 12, "source": "cache", "syncedAt": "2026-12-16T...Z" },
    "generatedAt": "2026-12-16T..."
  }
}
```

- 隐藏项目不会出现在列表与详情中。
- `meta.github.source` 为 `network`（刚同步）、`cache`（运行时缓存）、`seed`（仓库内离线快照）。
- 页面在 API 不可用时会回退请求静态文件 `GET /data/projects.json`（由 `scripts/export-static.mjs` 生成），所以纯静态托管也能展示项目，只是不能在线推送与计数。

### 2.7 GitHub 同步

- 服务端每 `GITHUB_SYNC_MINUTES` 分钟（默认 30）拉取一次 `https://api.github.com/users/{GITHUB_USER}/repos?type=owner&per_page=100`。
- 可选 `GITHUB_TOKEN` 提升速率限制（不配置也能用，未认证为 60 次/小时/IP）。
- 手动触发（需要推送 Token）：

```bash
curl -fsS -X POST "$ATLAS_URL/api/v1/projects/sync" \
  -H "Authorization: Bearer $ATLAS_PUSH_TOKEN"
# → { "sync": { "synced": true, "count": 12, "syncedAt": "...", "source": "network" }, "meta": { ... } }
```

- 同步失败时保留现有快照并返回 `502 upstream_unavailable`。仓库内 `data/github-projects.json` 是离线种子，可用 `node scripts/sync-github.mjs --seed` 手动刷新。

### 2.8 可视化管理窗口与图标上传

页面右上角 **「管理项目」** 是面向维护者的可视化编辑器：

- 输入 `ATLAS_PUSH_TOKEN` 进入；Token 只存当前标签页 `sessionStorage`，点「退出管理」或关闭标签页即清除。
- 左侧是完整项目列表（包含已隐藏项目，并标注「GitHub / 自定义 / 独立 / 已隐藏」）；右侧编辑名称、标语、描述、项目链接、仓库、图标、强调色、排序、标签、状态、语言、精选、隐藏。
- **添加项目**：填写唯一 `id`、名称与 https 项目链接即可创建独立项目（立即写入 `data/projects.json`）。
- **编辑 GitHub 项目**：保存会在 `data/projects.json` 写入覆盖记录，不改 GitHub 仓库本身。
- **隐藏 / 恢复**：勾选「隐藏」保存，公开列表、卡片与卫星立即移除；取消勾选即恢复。GitHub 同步来源项目的「隐藏项目」按钮等价于 `DELETE`（写隐藏墓碑）；独立项目的「删除项目」会永久移除，需点两次确认。
- **图标上传**：选择 PNG/JPG/WebP 后浏览器居中裁成 512×512 方形并转 WebP（≤1.5 MB）再上传；也可直接填图片 HTTPS 地址或站内路径。留空或点「使用自动徽标」→ `icon:null`，回退为名称首字/首字母徽标。
- 保存/隐藏/删除成功后，当前页面的卡片、圆点、卫星即时刷新（无需手动刷新页面）。

管理列表接口（需要 Token，返回含隐藏项目）：

```powershell
curl -fsS "$ATLAS_URL/api/v1/manage/projects" `
  -H "Authorization: Bearer $ATLAS_PUSH_TOKEN"
# → { "projects": [ { ...Project, "hasOverride": true, "fromGithub": true } ], "meta": { "total": 12, "overrideCount": 12, "pushEnabled": true, ... } }
```

上传图标接口（需要 Token；`data` 为图片 base64 Data URL）：

```bash
ICON_B64=$(base64 -w0 icon.png)
curl -fsS -X POST "$ATLAS_URL/api/v1/uploads/icon" \
  -H "Authorization: Bearer $ATLAS_PUSH_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"data\":\"data:image/png;base64,$ICON_B64\"}"
# → 201 { "url": "/uploads/icons/<sha256前24位>.png", "bytes": 12345, "contentType": "image/png" }

# 再把返回的 url 写进项目：
curl -fsS -X PATCH "$ATLAS_URL/api/v1/projects/my-project" \
  -H "Authorization: Bearer $ATLAS_PUSH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"icon":"/uploads/icons/<sha256前24位>.png"}'
```

- 允许类型仅 PNG / JPEG / WebP，服务端会校验 Data URL、魔数（Magic Bytes）与解码后大小（≤1.5 MB）；JSON 请求体上限 3 MB。
- 相同内容按 SHA-256 去重为同一文件；文件存于 `data/uploads/icons/`（不进 git，部署时要保证该目录可写并持久化），通过 `GET /uploads/icons/<hash>.<ext>` 以 `immutable` 缓存提供。
- 上传与所有写操作共用 Token 的 `PUSH_RATE_LIMIT_PER_HOUR` 限流。

### 2.9 推送项目内容（Project Signal · 项目卡片下方）

项目可以在自己的卡片下面推送一块实时内容区。**推荐且当前唯一支持的方式是声明式内容块 JSON**：项目主动 `PUT`，展示页读取并每 **5 秒**轮询一次更新（带 `If-None-Match`，未变化返回 304）；不使用原始 HTML / 内联脚本，图表用展示页自带的轻量 SVG 渲染器绘制，无外部图表库。

```bash
curl -fsS -X PUT "http://127.0.0.1:4173/api/v1/projects/ashares-pk/content" \
  -H "Authorization: Bearer $ATLAS_PUSH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "version": 1,
    "title": "A股盘面",
    "blocks": [
      { "kind": "stat-grid", "items": [
        { "label": "上证指数", "value": "3,245.67", "delta": "+0.86%", "direction": "up" },
        { "label": "北向资金", "value": "42.3", "unit": "亿", "delta": "+12.1 亿", "direction": "up" }
      ] },
      { "kind": "chart", "chart": "candlestick", "title": "上证指数 · 日K", "height": 132,
        "series": [{ "name": "日K", "points": [
          { "t": "12-16", "o": 3238.1, "h": 3261.7, "l": 3230.2, "c": 3245.67 },
          { "t": "12-17", "o": 3245.67, "h": 3268.4, "l": 3239.8, "c": 3261.2 }
        ] }] },
      { "kind": "markdown", "text": "**资金面**：北向净流入，题材集中于算力与半导体。" },
      { "kind": "table", "columns": [{ "key": "name", "label": "板块" }],
        "rows": [{ "name": "算力" }] }
    ]
  }'
```

**接口与响应**

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| `PUT` | `/api/v1/projects/{id}/content` | `ATLAS_PUSH_TOKEN` | 整体替换该项目的展示内容；`revision` 自增，返回 `{ projectId, revision, updatedAt, etag, content }` |
| `GET` | `/api/v1/projects/{id}/content` | 否 | 返回 `{ projectId, content, revision, updatedAt, etag }`；没有内容时 `content:null, revision:0`；支持 `If-None-Match` → 304；带 `ETag` |
| `DELETE` | `/api/v1/projects/{id}/content` | `ATLAS_PUSH_TOKEN` | 清空内容；再次推送会从 revision+1 继续 |

请求体上限 **64 KB**，最多 **12 个内容块**；`version` 目前固定为 `1`。收到新内容后，正在显示该项目的页面会在下一次轮询（≤5 秒）内自动刷新内容区；`PUT`/`DELETE` 本身不会实时推送 WebSocket/SSE。

**支持的内容块（`blocks[].kind`）**

| kind | 用途 | 主要字段 |
| --- | --- | --- |
| `stat-grid` | 统计指标（1–8 项） | `items[{ label, value, unit?, delta?, direction?: "up"｜"down"｜"flat", tone? }]` |
| `chart` | SVG 图表：折线 / 面积 / 柱状 / K 线 | `chart`, `series[{ name?, tone?, points }]`, `height?`(60–260), `xLabel?`, `yLabel?`, `legend?` |
| `markdown` | 短文案 / 资讯（有限语法） | `text`：支持 `**粗体**`、`*斜体*`、`` `行内代码` ``、`[链接](https://…)`、列表；不支持 HTML |
| `list` | 榜单 / 状态行 | `items[{ label, value?, delta?, tone?, href? }]` |
| `table` | 表格（1–6 列、1–30 行） | `columns[{ key, label, align? }]`, `rows[{...}]` |
| `progress` | 进度条（1–8 项） | `items[{ label, value(0–100), display?, tone? }]` |
| `image` | 图片（**仅 https** 或站内 `/...` 路径） | `src`, `alt?`, `height?`(40–260), `href?`（https） |

- `chart.series[].points` 格式：
  - 折线/面积/柱状：`[x, y]` 或 `{ x, y }`（`x` 字符串或数字，`y` 数字），服务端会归一化为 `{ x, y }`；最多 240 点、4 条序列。
  - K 线：`{ t, o, h, l, c }`（开高低收均为数字），最多 240 根。
- 不支持 `embed` / iframe / 自定义 HTML / 远程脚本（未来如有需要单独设计白名单方案）。
- 安全：整包大小、块数、点数、文本长度、URL 协议均有校验；未知 `kind`、非法图表或 `javascript:`/`data:` 等 URL 返回 **400 `validation_error`**（`error.details[0].path` 指明出错位置），已保存的旧内容保持不变；所有文本按 `textContent` 渲染，Markdown 转义后再用受限语法排版。
- 鉴权：`PUT` / `DELETE` 沿用 `ATLAS_PUSH_TOKEN` 和项目管理相同的 CORS 规则；`GET` 公开只读（任意 Origin 可读）。隐藏或未知项目返回 404，不会泄露内容。
- 内容保存在同一个 `data/atlas.sqlite` 的 `project_content` 表；清空 `atlas.sqlite` 会同时清空内容。静态托管（GitHub Pages）没有推送接口与内容区数据。
- 完整内容块字段、示例与设计说明见 **[docs/CONTENT_PUSH_PLAN.md](CONTENT_PUSH_PLAN.md)**；OpenAPI 含 `GET/PUT/DELETE /api/v1/projects/{id}/content` 与 `ProjectContent`、`ProjectContentEnvelope` 等 schema。

## 3. 来访计数 API

### 3.1 记录一次访问

页面加载时由前端自动调用一次（每次页面加载记一次访问，`visitorId` 用于识别独立访客）：

```http
POST /api/v1/visits
Content-Type: application/json

{
  "visitorId": "c7f4d2b0-6a5d-4a0d-9a1e-2f8b7c3d9e11",
  "timezone": "Asia/Shanghai",
  "locale": "zh-CN",
  "path": "/",
  "referrer": ""
}
```

- `visitorId`：前端 `localStorage` 中的随机 ID（8–80 位 `[A-Za-z0-9_-]`），用于独立访客去重；不传时服务端用 IP + User-Agent 的加盐哈希代替。
- `timezone`：浏览器 IANA 时区，用作归属地解析失败时的提示（`source: "timezone"`）。
- `path`、`referrer`：可选，分别截断到 200 / 300 字符。

成功响应 `201`：

```json
{
  "recorded": true,
  "visit": {
    "id": 128,
    "createdAt": "2026-12-16T05:42:11.000Z",
    "region": {
      "country": "China",
      "countryCode": "CN",
      "region": "Jiangsu Sheng",
      "city": "Nanjing",
      "lat": 32.0617,
      "lng": 118.7778,
      "source": "ip"
    }
  },
  "stats": {
    "generatedAt": "2026-12-16T05:42:11.000Z",
    "timezone": "Asia/Shanghai",
    "totals": { "visits": 128, "uniqueVisitors": 57, "todayVisits": 9, "todayUnique": 6, "regions": 14 },
    "topRegions": [
      { "key": "CN|Jiangsu Sheng|Nanjing", "countryCode": "CN", "country": "China", "region": "Jiangsu Sheng", "city": "Nanjing", "visits": 31, "visitors": 18 }
    ]
  }
}
```

- `region` 可能是 `null`（未知地区/内网/解析失败）；访问仍然计数。
- 爬虫/链接预览（User-Agent 命中 bot 规则）返回 `202 { "recorded": false, "reason": "bot", "stats": {...} }`，不计数。
- 频率限制：默认每 IP 每小时 120 次（`VISIT_RATE_LIMIT_PER_HOUR`），超出返回 `429 rate_limited` + `Retry-After`。

`region.source` 含义：

| 值 | 含义 |
| --- | --- |
| `ip` | 由服务端 IP 归属地查询（默认 ipwho.is）解析 |
| `edge-headers` | 来自可信的 Cloudflare / Vercel 地区请求头（`TRUST_GEO_HEADERS=1` 时启用） |
| `timezone` | IP 解析失败，用浏览器时区推断的提示位置 |
| `unknown` | 无法解析 |

### 3.2 读取统计

```bash
curl -fsS "$ATLAS_URL/api/v1/visits/summary"
```

响应字段与上面 `stats` 相同：

- `totals.visits`：累计访问次数（每次成功上报 +1，页面刷新也会 +1）。
- `totals.uniqueVisitors`：累计独立访客（`visitorId` 的加盐 HMAC 去重；未传 visitorId 时用 IP+UA 哈希）。
- `totals.todayVisits` / `todayUnique`：按 **Asia/Shanghai** 自然日统计的今日数据。
- `totals.regions`：出现过的地区（国家 + 一级地区 + 城市）数量。
- `topRegions[]`：按访问次数排序的前 8 个地区；`visitors` 是该地区独立访客数。

### 3.3 隐私口径

- **不落库原始 IP**。IP 仅用于本次归属地查询与限流哈希；数据库只存 `country_code / country / region / city / lat / lng / geo_source / timezone / path / referrer`（后两项截断）与 visitor 哈希。
- `visitor_hash` 是 `HMAC-SHA256(salt, visitorId 或 fallback:ip|ua)`，salt 来自 `ATLAS_HASH_SALT`（未配置时随机生成并存入 SQLite meta）。
- 数据文件：`data/atlas.sqlite`（已加入 `.gitignore`）。当前不会自动过期清理；要清空访问数据，停服后删除该文件即可（会重建空库）。
- 公开展示只暴露聚合数字和地区标签，不提供访客明细查询接口。

### 3.4 页面上的光路

前端拿到 `visit.region` 后，会在 3D 地球上从该经纬度方向发一束暖色光射入球面，点亮该区域并显示「来自 {city/region} · 第 {visits} 位访客」；若该点位于地球背面，光束落在球体边缘的对应方向，不强制转动地球。无有效经纬度时只更新计数，不发光束。

### 3.5 项目自己的访问统计（把统计代码加到各个项目）

展示页的 `/api/v1/visits` 统计的是**城市光链页面本身**的来访，不会自动知道每个项目自己网站的访问量。如果希望「每个项目拿到自己的用户浏览统计」，把下面的一行脚本加到该项目网站的每个页面即可：

```html
<script defer src="http://127.0.0.1:4173/tracker.js" data-project="io011"></script>
```

把 `data-project` 换成项目的 `id`（就是 `GET /api/v1/projects` 里的 `id`，例如 `io011`、`oss-workbench`、`awesome-dsh-plugin`、`dsh-dafeiyu-jinrong`、`epic`、`fengliu-investment`、`jr-skills`、`sttp`、`ashares-pk`、`probak`、`gamedev-resources`）。线上部署时把脚本地址换成公网站点（如 `https://io011.com/tracker.js`）。脚本会：

1. 自动向 `POST {endpoint}/api/v1/projects/{id}/visits` 上报一次页面浏览（`visitorId` 存在项目站点的 `localStorage` 中，时区/语言/path/referrer 一并上报）；**不需要 Token**。
2. 暴露 `window.Io011Tracker`，提供 `track({ path, referrer })`（SPA 路由切换时手动再报）和 `stats()`（读取该项目统计）。

可选属性：`data-endpoint`（统计 API 地址，默认取 `tracker.js` 自身的来源）、`data-auto="off"`（关闭自动上报，完全由 `Io011Tracker.track()` 控制）、`data-path`（固定上报的 path）。当脚本来自另一个域名时，跟踪接口允许任意 Origin（CORS `*`），无需配置 `CORS_ORIGINS`；项目站点若是公网 HTTPS，统计接口也必须是公网 HTTPS（浏览器会拦截 HTTPS → `http://127.0.0.1` 的混合内容 / 私有网络访问）。

**读取统计**（项目页面直接调用 `Io011Tracker.stats()`，或任何服务端/脚本 GET 接口）：

```html
<p>本站累计浏览 <b id="io011-views">—</b> 次</p>
<script defer src="http://127.0.0.1:4173/tracker.js" data-project="io011"></script>
<script>
  window.addEventListener('DOMContentLoaded', async () => {
    try {
      const stats = await window.Io011Tracker.stats();
      document.getElementById('io011-views').textContent = stats.totals.visits;
    } catch { /* 统计服务不可用时保持占位符 */ }
  });
</script>
```

或直接请求：

```bash
curl -fsS "http://127.0.0.1:4173/api/v1/projects/io011/stats"
# → {
#   "projectId": "io011", "name": "IO011 · 第三结点", "url": "https://io011.com",
#   "generatedAt": "...", "timezone": "Asia/Shanghai",
#   "totals": { "visits": 12, "uniqueVisitors": 8, "todayVisits": 3, "todayUnique": 2, "regions": 4 },
#   "topRegions": [ { "key": "CN|上海市|上海", "countryCode": "CN", "country": "China", "region": "上海市", "city": "上海", "visits": 9, "visitors": 6 } ],
#   "lastVisitAt": "2026-12-17T01:30:00.000Z"
# }
```

- 统计口径：`visits` = 页面浏览次数（每次页面加载 / 每次手动 `track()` 各记一次）；`uniqueVisitors` = 项目内按 `visitorId` 加盐 HMAC 去重；`today*` 按 Asia/Shanghai 自然日；`regions` 为出现过的国家 + 一级地区 + 城市数量；`lastVisitAt` 为最近一次访问时间。`topRegions` 最多 5 条。
- 每个项目的统计彼此独立，也与展示页 `/api/v1/visits` 的计数**彼此独立**（不会互相累加）。隐藏项目或未知项目返回 `404`。
- 全部公开项目一次读取：`GET /api/v1/stats/projects` → `{ generatedAt, timezone, projects: [{ projectId, name, url, totals, topCountries, lastVisitAt }] }`；`topCountries` 是按 IP 国家/地区汇总的访客数（最多 5 条，`{ countryCode, country, visits, visitors }`）。
- 展示页会定时（加载时 + 每 10 秒）读取 `/api/v1/stats/projects`，把每个项目的 `totals.visits` 变成对应卫星底部水泡的水位：`min(visits / 1000, 1)`；达到或超过 1000 即满格发光，悬停卫星的标签显示「浏览 N」。浏览量越大水位越高，多出的访问不会超过 100%。
- **城市 → 项目光线**：展示页用每个项目 `topCountries` 的 IP 国家/地区（不需要精确到城市）映射到 15 个城市枢纽之一（例如 CN→上海、US→纽约、JP→东京、DE/FR→巴黎、GB→伦敦、IN→孟买、RU→莫斯科、EG→开罗、BR→圣保罗、SG→新加坡、AU→悉尼；未覆盖国家回退上海），从该城市节点向项目的卫星画一条**细光线**，线上的光点从城市流向卫星；当前激活项目的路线更亮。没有国家信息的访问只计入水泡，不产生光线。
- 爬虫 / 链接预览的 User-Agent 返回 `202 { recorded:false, reason:"bot" }` 且不计入；上报频率与展示页共享每 IP 每小时的 `VISIT_RATE_LIMIT_PER_HOUR` 限流。
- 隐私口径与 3.3 相同：不落库原始 IP，不保存访客明文 ID；只存加盐哈希、地区、截断的 path/referrer 与时区。数据存在同一个 `data/atlas.sqlite` 的 `project_visits` 表里，清空数据库会同时清掉展示页与项目站点的统计。
- 查看全部项目统计的脚本示例（在任意 Node/前端项目里）：

```js
const res = await fetch('http://127.0.0.1:4173/api/v1/stats/projects');
const { projects } = await res.json();
for (const p of projects) console.log(p.projectId, p.totals.visits, '次浏览', p.totals.uniqueVisitors, '位访客');
```

## 4. 通用约定

### 4.1 请求与响应

- 所有请求/响应均为 UTF-8 JSON；写接口要求 `Content-Type: application/json`，否则 `415 unsupported_media_type`。
- 请求体上限：项目写接口 32 KB，访问上报 8 KB；超出返回 `413 payload_too_large`。
- 响应带 `Cache-Control: no-store` 与 `X-Content-Type-Options: nosniff`。
- 错误统一格式：

```json
{
  "error": {
    "code": "validation_error",
    "message": "url: 必须是 https:// 链接。",
    "details": [{ "field": "url", "message": "必须是 https:// 链接。" }]
  }
}
```

### 4.2 错误码

| HTTP | `code` | 场景 |
| --- | --- | --- |
| 400 | `validation_error` | JSON 非法、字段不合法、缺少必填项、id 非法 |
| 401 | `unauthorized` | 缺少/错误 Bearer Token |
| 403 | `forbidden_origin` | 浏览器跨域来源不在 `CORS_ORIGINS` 白名单中 |
| 404 | `not_found` | 项目/接口不存在 |
| 405 | `method_not_allowed` | 不支持的方法 |
| 413 | `payload_too_large` | 请求体超过上限 |
| 415 | `unsupported_media_type` | 非 `application/json` |
| 429 | `rate_limited` | 超过频率限制（带 `Retry-After`） |
| 502 | `upstream_unavailable` | GitHub 同步失败 |
| 503 | `push_disabled` | 服务端未配置 `ATLAS_PUSH_TOKEN` |
| 500 | `internal_error` | 未预期的服务端错误 |

### 4.3 CORS、缓存与版本

- 公开 `GET` 接口返回 `Access-Control-Allow-Origin: *`。
- 写接口：同源请求、无 Origin 的服务器调用直接允许；其他浏览器的 Origin 必须配置在 `CORS_ORIGINS`。`OPTIONS` 预检返回 204。
- 接口前缀 `/api/v1`；不兼容的变更会发新前缀 `/api/v2`，v1 内只做向后兼容的新增字段。
- 页面自身请求同源 API；不使用 Cookie 鉴权，不依赖第三方 CDN。

## 5. 各项目如何接入

### 5.1 最小步骤

1. 确定唯一 `id`（建议 = 仓库名小写），准备卡片文案、https 链接、图标（可选）。
2. 用 `PUT /api/v1/projects/{id}` 推送一次（以后可以改用 `PATCH` 局部更新）。
3. 打开 `http://<站点>/` 刷新，项目会出现在「项目轨道」卡片和卫星中；新项目默认排在最后，用 `order` 调整位置。
4. 如果推送接口还没上线：在 `data/projects.json` 增加一条相同字段的记录并提交 PR，或直接依赖 GitHub 自动同步的默认卡片。
5. 想让项目自己拿到浏览统计：在项目网站的每个页面加入 3.5 节的 `<script src="…/tracker.js" data-project="<id>"></script>`，需要展示时调用 `window.Io011Tracker.stats()` 或 `GET /api/v1/projects/<id>/stats`。

### 5.2 GitHub Actions 自动推送模板

把两个值放到项目仓库的 Secrets/Variables：`ATLAS_URL`（如 `https://atlas.example.com`，注意不要以 `/` 结尾）、`ATLAS_PUSH_TOKEN`。

```yaml
name: Update showcase card
on:
  push:
    branches: [main]
  release:
    types: [published]
  workflow_dispatch:

jobs:
  showcase:
    runs-on: ubuntu-latest
    steps:
      - name: Push project card to io011.com
        env:
          ATLAS_URL: ${{ vars.ATLAS_URL }}
          ATLAS_PUSH_TOKEN: ${{ secrets.ATLAS_PUSH_TOKEN }}
        run: |
          set -euo pipefail
          curl -fsS -X PATCH "$ATLAS_URL/api/v1/projects/my-project" \
            -H "Authorization: Bearer $ATLAS_PUSH_TOKEN" \
            -H "Content-Type: application/json" \
            -d '{"name":"My Project","tagline":"一句话简介","url":"https://github.com/zhing99-hash/my-project","tags":["TypeScript","CLI","Open Source"],"order":20}'
```

> 注意：`PATCH` 要求项目已存在（GitHub 自动同步的仓库或已推送过的独立项目）。全新独立项目第一次请用 `PUT`（完整字段）。
> 如果你的项目不在 `zhing99-hash` 账号下，`PATCH` 新 id 会得到 404，请改用 `PUT`。

### 5.3 Node.js 示例

```js
const ATLAS_URL = process.env.ATLAS_URL ?? 'http://127.0.0.1:4173';
const token = process.env.ATLAS_PUSH_TOKEN;

const res = await fetch(`${ATLAS_URL}/api/v1/projects/my-project`, {
  method: 'PUT',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    name: 'My Project',
    tagline: '一句话简介',
    url: 'https://github.com/zhing99-hash/my-project',
    tags: ['TypeScript', 'CLI'],
    order: 20,
  }),
});
if (!res.ok) throw new Error(`push failed: ${res.status} ${await res.text()}`);
console.log(await res.json());
```

### 5.4 Python 示例

```python
import os, requests

res = requests.put(
    f"{os.environ.get('ATLAS_URL', 'http://127.0.0.1:4173')}/api/v1/projects/my-project",
    headers={"Authorization": f"Bearer {os.environ['ATLAS_PUSH_TOKEN']}"},
    json={"name": "My Project", "tagline": "一句话简介", "url": "https://example.com", "tags": ["Python"], "order": 20},
    timeout=10,
)
res.raise_for_status()
print(res.json())
```

### 5.5 给 AI 助手的接入提示

1. 先读 `GET /api/v1` 和 `GET /api/v1/openapi.json`，确认 `capabilities.projectPush` 为 `true`。
2. 用 `GET /api/v1/projects` 找到目标项目现在的字段，避免覆盖掉别人设置好的图标/置顶。
3. 调 `PATCH` 做局部修改；只有第一次创建独立项目时才用 `PUT`。
4. 任何写操作后，再 GET 一次确认结果；出错时读取 `error.code / error.details`，不要盲目重试 4xx。
5. 不要在日志或回复里打印 `ATLAS_PUSH_TOKEN`。

## 6. 环境变量（服务端）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `HOST` / `PORT` | `127.0.0.1` / `4173` | 绑定地址；命令行参数 `node server.mjs 4173` 覆盖端口 |
| `ATLAS_PUSH_TOKEN` | 空 | 推送 Token；为空时禁用写接口 |
| `ATLAS_HASH_SALT` | 自动生成并存库 | 访客哈希盐 |
| `GITHUB_USER` | `zhing99-hash` | 自动同步的 GitHub 账号 |
| `GITHUB_TOKEN` | 空 | 可选，提高 GitHub API 配额 |
| `GITHUB_SYNC_MINUTES` | `30` | 自动同步间隔；`0` 关闭后台同步 |
| `GEO_PROVIDER` | `auto` | `auto` / `ipwhois` / `headers` / `off` |
| `TRUST_GEO_HEADERS` | `0` | `1` 时信任 Cloudflare/Vercel 地区请求头 |
| `TRUST_PROXY` | `0` | 位于反向代理后时信任 `X-Forwarded-For`（取第一段） |
| `CORS_ORIGINS` | 空 | 允许跨域写接口的 Origin，逗号分隔 |
| `VISIT_RATE_LIMIT_PER_HOUR` | `120` | 每 IP 每小时的访问上报上限 |
| `PUSH_RATE_LIMIT_PER_HOUR` | `600` | 每 Token 每小时的写请求上限 |
| `ATLAS_DATA_DIR` | `./data` | 运行时数据目录（`atlas.sqlite`、`projects.json`、`github-cache.json`、`uploads/icons/`） |

## 7. 部署方式与静态降级

- **本地 / 自有 Node 主机**：`node server.mjs`（Node ≥ 22.5）。完整支持推送、计数、归属地与 GitHub 同步。
- **纯静态托管（GitHub Pages 等）**：只能展示 `data/projects.json` 导出的 `/data/projects.json` 项目快照与地球交互；不会真正执行推送、访问计数和光束（页面自动降级）。要在线能力需要把 Node 服务或等价的 Serverless 后端部署在可访问的位置，并把页面里的 API 基地址指向它（当前默认同源 `/api/v1`）。
- **Cloudflare / Vercel 等带边缘地区头的平台**：设置 `TRUST_GEO_HEADERS=1`、`TRUST_PROXY=1`，`GEO_PROVIDER=auto` 会优先使用 `cf-*` / `x-vercel-ip-*` 请求头，不再调用外部 IP 查询。
- **上传图标**：保存于 `ATLAS_DATA_DIR/uploads/icons/`，需要可写且持久化（容器部署请挂持久卷，否则重启丢失；`data/projects.json` 里的 `/uploads/icons/...` 引用会失效并回退为自动徽标）。管理窗口依赖后端管理/上传接口，纯静态托管下不生效，请直接编辑 `data/projects.json` 后重新导出静态快照。

## 8. 文档维护

- 本文档与实际 API 实现同步维护；接口变更时同时更新 `docs/openapi.json` 和 `scripts/test-api.mjs`。
- 管理窗口（鉴权、添加/编辑/上传图标/隐藏恢复/删除、移动端）由 `scripts/manager-test.mjs` 覆盖；页面主流程由 `scripts/interactions.mjs` 覆盖。
- 项目访问统计（`/tracker.js` 跨域接入、页面浏览计数、独立访客、手动 `track()`、`data-auto="off"`、`stats()`、机器人过滤）由 `scripts/tracker-test.mjs` 与 `scripts/test-api.mjs` 覆盖。
- 静态降级文件：`pnpm run export:static`（或 `node scripts/export-static.mjs`）→ `public/data/projects.json`。
- 重新生成离线 GitHub 快照：`node scripts/sync-github.mjs --seed`。
