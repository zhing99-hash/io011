# 第三结点 · 城市光链 | io011.com

<img src="public/brand/io011-mark-180.png" width="76" align="right" alt="io011.com" />

一个会发光、会停驻、也会迎接访客的 **3D 地球仪 Web 应用**：15 座城市由 25 条流动光链相连；**左侧**是垂直居中的个人项目卡片面板（卡片下方是项目主动推送的实时内容区），**右侧**是 VISITOR SIGNAL 来访光路与城市图层；「把世界，连成一束光。」标语与网络概览固定在**底部居中**并整体下移贴近页面底部（不再显示 B1/B2 小标题）。每有一位访客到来，一束光就会从 ta 所在的地区射入地球，并记入来访计数。还可以把一段 `/tracker.js` 统计代码加到每个项目自己的网站里，让每个项目拿到自己的浏览统计——这些浏览量会变成项目卫星底部水泡里的水位（1000 封顶）；访问按 IP 国家/地区归类后，还会从对应城市枢纽用细光线传到该项目的卫星上。

- 品牌：**第三结点 · io011.com**（`iO011` 标 + 城市光链 ORBITAL ATLAS 副标题）
- 仓库：[zhing99-hash/io011](https://github.com/zhing99-hash/io011)（由原 `oss-workbench/globe` 子项目独立迁移而来）
- 接入文档：[docs/INTEGRATION.md](docs/INTEGRATION.md) · 机器可读契约：[docs/openapi.json](docs/openapi.json)（运行中：`GET /api/v1/openapi.json`）
- 本地演示：**<http://127.0.0.1:4173>**

![桌面端首页](docs/assets/desktop-home.webp)

## 发布流程

io011 每次调整后先构建并运行相关测试。开发端将源码、更新后的 `dist/` 和文档一起提交到 GitHub，合并至 [main](https://github.com/zhing99-hash/io011/tree/main) 后核对远端提交号。

proim 从 GitHub 读取该提交进行部署，发布记录保留完整提交号。所有发布文件取自同一版本。运行库、令牌和上传图标由部署环境维护。三站统计的配置与验收见 [发布交接说明](docs/SITE_STATS.md)。

## 页面里有什么

### 1. 城市光链地球仪（原有交互保留）

- 自动旋转；鼠标移到地球仪或城市节点上**立即停住**，移开后续转；拖拽旋转、滚轮缩放；右下角可暂停/继续、放大、缩小、重置视角。
- 15 座城市（北京、上海、东京、新加坡、悉尼、迪拜、孟买、莫斯科、伦敦、巴黎、开罗、纽约、旧金山、圣保罗、约翰内斯堡）、25 条发光链路，光包沿弧线流动。
- 点击城市 → 地球自动转过去，右侧滑出 **LAYER 02 · 城市图层**：人口、直连节点、平均延迟、24h 流量曲线、当地实时时间、简介与直连城市列表；相关光链变为琥珀色，其余变暗；点击直连城市继续展开下一层；`Esc` / `✕` 关闭。
- 午夜蓝大理石地球（昼面 + 夜间灯光 + 海面高光 + 柔和大气辉光）、星空、轨道环与卫星；城市标签自动避让其他光点、标签、左侧项目面板、右侧访客 HUD、底部标语与城市图层。
- **页面构图（v5）**：桌面端**左侧**为竖版项目卡片面板（垂直居中，样式对齐「LAYER 02 · 城市画像」卡片；有推送内容时在卡片下方展开，可内部滚动）、**右侧**为 VISITOR SIGNAL 来访光路（城市图层也在右侧滑出）、中央为自适应地球 + 项目卫星、底部居中为「把世界，连成一束光。」标语/说明/15-25-35ms 统计。标语模块整体**下移贴近页面底部**（隐藏底部操作提示，旋转状态移到左下，视图控制留在右下，与标语水平错开），给地球与卫星轨道留出更多空间；地球按左侧项目面板、右侧访客 HUD、顶栏、底部标语实测空间缩放取景，中心取左右面板之间的自由区域中心。窄屏/平板从上到下依次是：顶部项目面板（含来访迷你条与可滚动内容区）→ 地球 → 底部居中标语 → 底部控制条。

![城市图层 · 北京](docs/assets/desktop-layer.webp)

![来访光束与首页](docs/assets/desktop-visit-beam.webp)

### 2. 项目轨道（卫星轮换 → 左侧项目卡片）

![项目卫星悬停](docs/assets/desktop-satellite-hover.webp)

- **数据来源**：服务端自动同步 `zhing99-hash` 的公开仓库（当前 12 个，含 2 个 fork），默认种子在 `data/github-projects.json`；运行中每 30 分钟刷新，失败时自动回退旧快照。
- **推送覆盖**：`data/projects.json` 里的策划字段（名称、标语、图标、链接、标签、强调色、排序、隐藏等）覆盖在 GitHub 基础信息之上。支持通过 API 或页面内「管理项目」窗口编辑（见下）。
- **卫星 Logo（`icon`）从哪来**：生效值 = 推送/管理窗口保存的 `icon` →（GitHub 仓库不提供图标）→ 空。为空时前端用 `name` / `id` 生成「首字母 / 首字」徽标，按 `accent` 着色（如 `OSS Workbench` → OW、`Awesome DSH Plugin` → AD、中文项目取首字）。**目前只有 `io011` 配置了自定义图标 `/brand/io011-mark-180.png`（来自你提供的 logo.png 生成的品牌资产），其余 11 个项目都是自动徽标**；可以在管理窗口里为任意项目填图标 URL，或直接上传 PNG/JPG/WebP（存到 `data/uploads/icons/`）。
- **项目链接（`url`）从哪来**：生效值 = 推送/管理窗口保存的 `url` → GitHub 仓库的 `homepage`（必须是合法 `https://`）→ GitHub 仓库地址 `html_url`。当前例子：`io011` → `https://io011.com`（自定义）；`oss-workbench` → GitHub 仓库（自定义）；`awesome-dsh-plugin` → `https://awesome-dsh-plugin.com`（GitHub homepage）；其余多数直接打开 GitHub 仓库。注意 `dsh-dafeiyu-stockpanel` 的 GitHub homepage 指向了另一个仓库 `dsh-dafeiyu-jinrong`，所以它的卡片目前跳到那个仓库——现在可以在管理窗口里单独改它的「项目链接」修正，不用改 GitHub 设置。
- **左侧项目卡片面板**：卡片栏在页面**左侧、垂直居中**，外观参考城市画像卡（玻璃圆角面板、顶部强调线、项目图标 / 名称 / 标语 / 标签 / 进入项目）；一次只显示当前项目卡片，B2「PROJECT ORBIT 项目轨道」标题和 B1「IO011.COM / INTERACTIVE GLOBE」eyebrow 都已去掉，只保留右上角的 `01 / 12` 计数。支持箭头、圆点、`←`/`→` 键、鼠标/手指滑动；悬停或聚焦面板时暂停轮换；点击卡片在新标签页打开项目网址。管理员的「管理项目」弹窗和来访迷你条仍在这个面板内下方；卡片下方是项目推送的内容区（见第 8 节），没有内容时不占位。
- **卫星轮换与底部停顿**：桌面端卫星轨道每 6 秒转过一个项目槽位，接着**在地球正下方最中间的指定点停留 1 秒**（每个项目约 7 秒）。到达指定点的卫星成为当前项目：**放大 1.32 倍并加强辉光**，左侧卡片同步切换；停顿结束后继续转动，下一颗卫星到达底部中心。鼠标指到任意卫星会立即暂停轨道/地球并把卡片切到该项目（标签显示项目名 + 浏览量），移开鼠标恢复轨道指定的项目；点击卫星仍直接打开项目；手动箭头、圆点、`←`/`→` 键选择会让轨道对齐到所选项目。打开城市图层时，卫星、项目面板、标语模块、来访面板都会让位。卫星是否显示由左侧项目面板、右侧访客 HUD、底部标语与地球的位置自动判断：实测 1024×768、1264×805、1280×720、1366×768、1440×900、1920×1080 均可显示；平板与手机不显示。
- **卫星水泡（项目浏览水位）**：每颗卫星底部有一枚小水泡，水位 = 该项目站点统计的累计浏览量 `visits / 1000`；浏览越多水位越高，达到或超过 1000 就满格发光（`is-full`），悬停卫星的项目标签显示「浏览 N / 满」。页面加载时与每 **10 秒**从 `GET /api/v1/stats/projects` 拉取最新项目统计并填充；数字为 0 时水泡为空。示例/截图中的浏览量由临时数据填充，正式数据来自各项目嵌入的 `/tracker.js`。
- **城市 → 项目细光线**：每个项目的访客按 IP **国家/地区**归类（`topCountries`，不需要精确城市）；映射到 15 个城市枢纽之一（CN→上海、US→纽约、JP→东京、DE/FR→巴黎、GB→伦敦、IN→孟买、RU→莫斯科、EG→开罗、BR→圣保罗、SG→新加坡、AU→悉尼等，未覆盖国家回退上海），从该城市节点向对应项目卫星画一条**很细的弧线**，线上的小光点沿弧线流向卫星；当前项目路线更亮，每个项目最多显示前 2 个来源国家。没有国家信息的访问只计入水泡、不产生光线。
- 平板与手机不显示卫星，只保留左侧样式的单卡项目面板（手机端为紧凑单卡 + 轻扫切换；有内容时在面板内滚动）；来访 HUD 在 ≤1300px 时收进项目面板内的迷你计数条。底部标语在平板显示网络概览，在手机只保留单行大字（不再有 eyebrow）。
- 图标缺省使用项目名生成的 1–2 字徽标（`IO011` → IO，`OSS Workbench` → OW，中文项目取首字），按 `accent` 着色；`io011` 使用站内品牌图标。图标来源与管理窗口见「项目管理窗口」一节。

### 3. 来访光束与计数（VISITOR SIGNAL）

![移动端首页](docs/assets/mobile-home.webp)

- 页面打开后上报一次访问：`POST /api/v1/visits`。服务端解析访客所在地区（优先可信边缘请求头 → `ipwho.is` → 浏览器时区提示），返回地区与最新统计。
- 前端随即从该经纬度方向发一束暖色光「射入」地球表面，并显示「来自 xx · 你的光束已抵达」的小标签；如果该点在地球背面，光束落在球体边缘的对应方向，不强行转动地球。
- **右侧** `VISITOR SIGNAL / 来访光路` HUD 显示：累计来访（大数字滚动）、今日来访、独立访客、覆盖地区数、你的来源地、地区 Top 4（含比例条）；每 30 秒刷新一次。窄屏时收进项目面板内的迷你胶囊栏。城市图层也在右侧滑出，打开时让位。
- 计数口径：`visits` = 页面上报次数；`uniqueVisitors` = 按 `localStorage` 中的随机 `visitorId` 做加盐 HMAC 去重；`todayVisits` / `todayUnique` 按 **Asia/Shanghai** 自然日统计；`regions` = 出现过的地区（国家+一级地区+城市）数量。
- 隐私：**原始 IP 不落库**，只用于当次归属地查询与限流哈希；存储的只有地区、粗粒度经纬度、截断的 path/referrer、时区与 visitor 哈希；爬虫 User-Agent 不计入。数据文件 `data/atlas.sqlite` 不进 git。
- 纯静态部署或 API 不可达时，来访 HUD 自动隐藏，页面不报错（此时没有真实计数与光束）。

### 4. 每个项目自己的访问统计（/tracker.js）

点击首页项目卡片上方的 **站点统计**，查看各子站今日与累计浏览量、独立访客、最近访问时间。该面板只读，按北京时间统计，访客只在单站内去重。正式四站发布请先读 [io011 统计交接说明](docs/SITE_STATS.md)。

以下为独立部署的本地演示。展示页的 `POST /api/v1/visits` 单独计数。

```html
<script defer src="http://127.0.0.1:4173/tracker.js" data-project="io011"></script>
```

- 本地演示选择公开的普通项目 ID。正式三站固定来源，使用经过完整性校验的脚本，关闭自动上报，仅在允许统计后上报一次公开页面访问。
- 脚本加载后自动上报一次页面浏览（`POST /api/v1/projects/{id}/visits`，不需要 Token），并在 `localStorage` 里保留随机 `visitorId` 用于独立访客去重；可选属性：`data-endpoint`（API 地址）、`data-auto="off"`（关闭自动上报，SPA 手动调用 `Io011Tracker.track({ path })`）、`data-path`。
- 项目页面可随时读取自己的统计：

```js
const stats = await window.Io011Tracker.stats();      // 或 fetch(`${base}/api/v1/projects/io011/stats`)
console.log(stats.totals); // { visits, uniqueVisitors, todayVisits, todayUnique, regions }
```

- 上报用 `POST /api/v1/projects/{id}/visits`，单站查询用 `GET /api/v1/projects/{id}/stats`，汇总用 `GET /api/v1/stats/projects`。正式三站的来源绑定独立于管理配置 `CORS_ORIGINS`。
- 每个项目的统计彼此独立，也与展示页 `/api/v1/visits` 彼此独立；隐藏/未知项目返回 `404`；爬虫不计入；不保存原始 IP；与展示页共用 `data/atlas.sqlite`（`project_visits` 表）与每 IP 限流。
- **统计 → 卫星水泡 & 城市光线**：展示页加载时与每 10 秒调用 `GET /api/v1/stats/projects`，按 `min(visits / 1000, 1)` 填充每颗卫星底部的水泡；达到 1000 即满格（再多也保持 100%），悬停标签显示该项目累计浏览量。0 次浏览显示空水泡。同一响应里的 `topCountries`（按 IP 国家/地区汇总）驱动城市 → 项目细光线。
- 接入示例、展示浏览数的完整 HTML 片段、隐私口径与 `data-auto` 说明见 [docs/INTEGRATION.md](docs/INTEGRATION.md) 的 3.5 节。

### 5. 项目推送接口（给每个项目对接）

写操作使用 `Authorization: Bearer <ATLAS_PUSH_TOKEN>`；完整文档见 **[docs/INTEGRATION.md](docs/INTEGRATION.md)**，OpenAPI 见 **[docs/openapi.json](docs/openapi.json)**。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/meta` | 能力发现（是否启用推送、文档/契约地址） |
| `GET` | `/api/v1/projects` | 公开项目列表（`?featured=1&limit=N`） |
| `GET` | `/api/v1/projects/{id}` | 单个项目 |
| `PUT` | `/api/v1/projects/{id}` | 新增或整体替换推送覆盖（幂等，主推送接口） |
| `PATCH` | `/api/v1/projects/{id}` | 局部更新（`null` 清除某字段覆盖；`hidden:true` 隐藏） |
| `DELETE` | `/api/v1/projects/{id}` | 删除独立项目；GitHub 同步项目写隐藏墓碑 |
| `POST` | `/api/v1/projects/sync` | 手动触发 GitHub 同步 |
| `GET` | `/api/v1/manage/projects` | 管理列表（需 Token；含隐藏项目、覆盖标记） |
| `POST` | `/api/v1/uploads/icon` | 上传项目图标（需 Token；PNG/JPEG/WebP，返回 `/uploads/icons/...`） |
| `POST` | `/api/v1/visits` | 上报一次访问并返回地区 + 统计 |
| `GET` | `/api/v1/visits/summary` | 读取访问统计 |
| `POST` | `/api/v1/projects/{id}/visits` | 子站上报一次页面浏览，正式三站按来源与项目 ID 校验 |
| `GET` | `/api/v1/projects/{id}/stats` | 读取单个项目的浏览统计（累计/今日/独立/地区/最近访问） |
| `GET` | `/api/v1/stats/projects` | 读取全部公开项目的浏览统计 |
| `GET` | `/tracker.js` | 项目访问统计接入脚本（一行 `<script>` 嵌入任意项目网站） |
| `GET` | `/api/v1/openapi.json` | OpenAPI 3.0.3 契约 |
| `GET` | `/docs/INTEGRATION.md` | 接入文档（Markdown） |

推送示例：

```bash
curl -fsS -X PUT "http://127.0.0.1:4173/api/v1/projects/io011" \
  -H "Authorization: Bearer $ATLAS_PUSH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "IO011 · 第三结点",
    "tagline": "企业 AI 连接平台",
    "url": "https://io011.com",
    "icon": "/brand/io011-mark-180.png",
    "tags": ["AI Gateway", "MCP", "OAuth"],
    "accent": "#4f8cff",
    "featured": true,
    "order": 2
  }'
```

- 只有 `ATLAS_PUSH_TOKEN`、`ATLAS_HASH_SALT`、`GITHUB_TOKEN` 等密钥放服务端 `.env`；`.env` 不进 git，模板见 [.env.example](.env.example)。
- 默认不配置 `CORS_ORIGINS` 时，浏览器跨域写请求被拒绝；项目脚本 / GitHub Actions 等服务器调用不受影响。
- 项目信息为纯文本渲染（`textContent`），URL 仅允许 https（站内图标可用 `/...` 路径），没有 HTML 注入面。

### 6. 项目管理窗口（编辑 / 添加 / 上传 Logo）

![项目管理窗口](docs/assets/manager-desktop.webp)

页面右上角新增 **「管理项目」** 按钮，打开一个与页面风格一致的管理弹窗：

- **鉴权**：输入 `ATLAS_PUSH_TOKEN`（项目根目录 `.env` 中）才能进入；Token 只保存当前标签页的 `sessionStorage`，点「退出管理」或关闭标签页即清除；任何 API 请求都带 `Authorization`，页面静态文件里不含 Token。
- **添加项目**：点「添加项目」，填唯一 ID、名称、https 项目链接即可创建；可补标语、描述、仓库、图标、标签、强调色、排序、状态、精选/隐藏。
- **编辑项目**：左侧列表包含 GitHub 同步项目和已隐藏项目，带「GitHub / 自定义 / 独立 / 已隐藏」标记；选中后右侧表单可修改全部字段（ID 不可改）。保存会写入 `data/projects.json` 的覆盖层；GitHub 基础数据（stars、fork、描述等）不受影响，也不改 GitHub 仓库本身。
- **图标 / Logo**：支持直接填图片 HTTPS URL 或站内路径；也可以点「上传图片…」选 PNG/JPG/WebP（浏览器居中裁成 512×512 方图并转 WebP 上传，≤1.5 MB），保存后卡片与卫星图标立即生效；点「使用自动徽标」清空 `icon`，回退为名称首字/首字母徽标。
- **隐藏 / 恢复 / 删除**：勾选「隐藏」保存即从公开列表、卡片与卫星移除，管理列表仍可见，取消勾选保存即恢复。对 GitHub 同步项目，底部按钮是「隐藏项目」（等价 DELETE，写隐藏墓碑）；对独立项目是「删除项目」（永久移除，两次点击确认）；两者都有防误触的二次确认。
- **即时生效**：保存/隐藏/删除成功后，弹窗外的项目卡片、圆点、卫星和计数会自动重新加载（无需刷新页面），并跳到刚编辑的项目。
- **响应式**：桌面为左右两栏；≤860px 列表在上、表单在下；≤600px 全屏显示，底部保存/删除操作条始终吸底可见。
- 相关接口：`GET /api/v1/manage/projects`（管理列表，含隐藏项目与覆盖标记）、`POST /api/v1/uploads/icon`（上传图标 base64 Data URL）；详见 [docs/INTEGRATION.md](docs/INTEGRATION.md) 的 2.8 节与 [docs/openapi.json](docs/openapi.json)。
- 上传文件保存在 `data/uploads/icons/`（已 gitignore，不进 git）；部署时请保证该目录可写并持久化，否则上传图标会回退为自动徽标。纯静态托管没有后端，管理窗口不可用，请改 `data/projects.json` 后重新导出静态快照。

### 7. 品牌替换

- 顶栏、填充加载页、favicon（16/32/64）、Apple touch icon、页面标题与 README 全部切换为 **第三结点 / io011.com**；`ORBITAL ATLAS` 保留为产品副标题。
- 图标来自提供的 `logo.png`（蓝青渐变 `iO011` + 暖色光球）与横版 `logo02.jpg` 参考；在 `public/brand/` 下生成多尺寸圆角资源，文字标识用本地字体重排，深色背景下保持清晰。原图参考也保存在 `public/brand/io011-mark-source.webp` / `io011-lockup-source.jpg`。
- 界面主色保持薄荷/琥珀，与 logo 的蓝青+暖橙光球呼应。

### 8. 项目卡片下方内容推送（Project Signal · 已实现 MVP）

现在每个项目都可以通过 API 把内容推到自己的卡片**下面**（左侧项目面板内、卡片与分页圆点之间），页面通过 API 每 5 秒轮询更新。按你确认的四个口径实现：**SVG 自绘图表**（折线 / 面积 / 柱状 / K 线，无外部图表库、无 canvas）、**项目主动推送**（不替项目抓行情）、**不做 embed / 自定义 iframe**、**3–10 秒刷新**（当前 5 秒轮询，带 `If-None-Match`/ETag，未变化返回 304）。

支持的声明式内容块（`blocks[].kind`）：`stat-grid`（统计指标）、`chart`（`line` / `area` / `bar` / `candlestick`，最多 4 条序列、240 点）、`markdown`（粗体/斜体/行内代码/https 链接/列表）、`list`、`table`、`progress`、`image`（仅 https 或站内路径）。所有文本按 `textContent` 渲染，不接受原始 HTML / 脚本；`javascript:`、`data:` 等 URL 会被拒绝。

```bash
curl -fsS -X PUT "http://127.0.0.1:4173/api/v1/projects/ashares-pk/content" \
  -H "Authorization: Bearer $ATLAS_PUSH_TOKEN" -H "Content-Type: application/json" \
  -d '{"version":1,"title":"A股盘面","blocks":[
    {"kind":"stat-grid","items":[{"label":"上证指数","value":"3,245.67","delta":"+0.86%","direction":"up"}]},
    {"kind":"chart","chart":"line","title":"分时","series":[{"name":"上证","points":[["09:30",3220.1],["15:00",3245.67]]}]},
    {"kind":"markdown","text":"**资金面**：北向净流入。"}
  ]}'
```

- 推送：`PUT /api/v1/projects/{id}/content`（`ATLAS_PUSH_TOKEN`）整体替换并自增 `revision`；`DELETE` 清空（同样需要 Token）；`GET /api/v1/projects/{id}/content` 公开只读，返回 `{ projectId, content, revision, updatedAt, etag }`；空内容时 `content:null`、`revision:0`。
- 限制：请求体 ≤ **64 KB**、最多 **12 个块**、`version:1`；非法块 / 未知 `kind` / 超限返回 `400 validation_error`，超包返回 `413 payload_too_large`，且不会覆盖旧内容；隐藏或未知项目 404。
- 前端：`src/content.js` 的 `ProjectContentUI` 按当前项目缓存内容、切换项目立即渲染缓存并请求最新版、每 5 秒轮询；内容超过面板可用高度时在内容区内滚动；移动端在可滚动的顶部面板内展示。
- 内容存在 `data/atlas.sqlite` 的 `project_content` 表；静态托管（GitHub Pages）没有推送接口与实时内容区。

完整字段、K 线/统计示例与后续扩展（PATCH、SSE、embed、上游 feed 拉取等，均**尚未实现**）见 **[docs/CONTENT_PUSH_PLAN.md](docs/CONTENT_PUSH_PLAN.md)**；接口口径见 [docs/INTEGRATION.md](docs/INTEGRATION.md) 2.9 节与 [docs/openapi.json](docs/openapi.json)。

## 快速开始

环境要求：**Node.js ≥ 22.5**（使用内置 `node:sqlite`）、现代浏览器（WebGL2）。

```powershell
# 1) 配置密钥（仓库里已有一份本地 .env 时可直接运行）
Copy-Item .env.example .env
#    编辑 .env：至少设置 ATLAS_PUSH_TOKEN（推送）与 ATLAS_HASH_SALT

# 2) 启动（静态页 + API 同一个服务）
node server.mjs            # http://127.0.0.1:4173

# 也可用脚本 / pnpm 脚本
.\start-demo.cmd           # Windows 双击启动；PATH 没有 node 时回退到 DSH 自带运行时
pnpm start                 # 等价于 node server.mjs
pnpm dev                   # Vite 开发服务器（http://127.0.0.1:5173；仅前端，API 仍由 4173 提供，或另行代理）
```

> 本机 PATH 里没有全局 `node`，`start-demo.cmd` 会使用 DSH 运行时里的 Node；`pnpm` 命令同样需要 Node 20+ 环境。演示时直接双击 `start-demo.cmd` 或访问已启动的 <http://127.0.0.1:4173> 即可。
> 进入页面后，点右上角 **「管理项目」**，输入 `.env` 里的 `ATLAS_PUSH_TOKEN`，即可添加/编辑项目、上传图标、隐藏或删除项目（见下文「项目管理窗口」）。

构建与数据脚本：

```powershell
pnpm build            # Vite 构建 → dist/
pnpm sync:github      # 重新抓取 GitHub 仓库快照 → data/github-projects.json（离线种子）
pnpm export:static    # 合并覆盖 → public/data/projects.json（静态降级/纯静态部署用）
pnpm test:api         # 后端 API 回归（103 项，无浏览器）
pnpm test             # Playwright 浏览器回归（自带临时服务与数据目录，84 项）
pnpm test:content     # 项目内容推送浏览器回归（SVG 图表 / K 线 / 轮询更新 / XSS / 移动端）
pnpm test:manager     # 管理窗口回归（新增/编辑/上传图标/隐藏/恢复/删除/移动端，27 项）
pnpm test:tracker     # /tracker.js 跨域接入回归（页面浏览/独立访客/SPA track()/stats()/降噪，13 项）
pnpm test:sites       # 三站来源、脚本完整性、统计去重及手机和桌面展示
pnpm shots            # 重新生成 shots/ 截图（每个视口用全新临时服务）
```

## 目录结构

```text
.
├─ index.html                 # 页面骨架：顶栏（io011 品牌）、左侧项目面板+内容区、右侧来访 HUD、光线图层、底部标语、控制条
├─ src/
│  ├─ main.js                 # 应用壳：城市标签与避让、城市图层、布局联动（v5 左右/安全框）、状态、时钟
│  ├─ globe.js                # Three.js 场景：地球/大气/光链/星空/轨道/来访光束、拾取与镜头
│  ├─ projects.js             # 项目加载（API→静态降级）、左侧单卡、卫星轨道轮换（底部中心停顿 1s 放大）、水泡
│  ├─ content.js              # 项目推送内容：5s 轮询、缓存、声明式块渲染、SVG 折线/面积/柱状/K 线
│  ├─ rays.js                 # 访客国家/地区 → 城市枢纽 → 项目卫星的细光线与流动光点
│  ├─ manager.js              # 管理弹窗：令牌鉴权、项目表单、图标上传、增删改
│  ├─ visits.js               # 访问上报、来访 HUD、地区排行、数字动画
│  ├─ data.js                 # 15 城市 + 25 链路 + 延迟/流量/时间工具
│  ├─ style.css               # 原有设计系统与城市图层样式
│  ├─ atlas-ui.css            # 品牌、左侧项目面板/右侧来访 HUD、内容块、光线、卫星/水泡、底部标语、响应式
│  └─ manager.css             # 管理弹窗样式与移动端适配
├─ server.mjs                 # 启动入口：node server.mjs [port]
├─ server/
│  ├─ app.mjs                 # HTTP 路由：静态页 + /api/v1 + CORS/限流/安全头
│  ├─ projects.mjs            # 项目注册表：GitHub 基础层 + 推送覆盖层 + 校验
│  ├─ github.mjs              # GitHub 公开仓库抓取与快照
│  ├─ store.mjs               # node:sqlite 访问计数 + 项目内容表（不加盐 IP 不落库）
│  ├─ content.mjs             # 项目内容块校验/归一化（白名单类型、大小/长度/URL 限制）
│  ├─ geo.mjs                 # 地区解析：边缘头 / ipwho.is / 时区提示
│  ├─ config.mjs              # 环境变量与 .env 加载
│  └─ util.mjs                # 错误、JSON、哈希、限流、校验工具
├─ data/
│  ├─ projects.json           # 策划好的项目覆盖（也是推送写入的运行时文件，建议进 git 便于追踪）
│  ├─ github-projects.json    # GitHub 离线快照（pnpm sync:github）
│  ├─ uploads/icons/          # 管理窗口上传的图标（已 gitignore）
│  └─ atlas.sqlite / github-cache.json  # 运行时数据（已 gitignore）
├─ docs/
│  ├─ INTEGRATION.md          # 项目接入总文档（推送 + 来访统计 + 示例 + 隐私 + 错误码）
│  ├─ openapi.json            # OpenAPI 3.0.3 契约
│  ├─ CONTENT_PUSH_PLAN.md    # 项目卡片下方内容推送 · 设计说明（MVP 已实现 + 后续扩展）
│  ├─ test-report.txt         # 全量浏览器回归测试日志（84/84）
│  ├─ content-test-report.txt # 内容推送浏览器回归日志（19/19）
│  ├─ manager-test-report.txt # 管理窗口回归日志（27/27）
│  ├─ tracker-test-report.txt # /tracker.js 接入回归日志（13/13）
│  └─ assets/                 # README 用压缩截图（webp）
├─ public/
│  ├─ brand/                  # io011 标识多尺寸资产与来源参考
│  ├─ textures/               # 地球贴图
│  ├─ fonts/                  # Space Grotesk / JetBrains Mono / Noto Serif SC 子集
│  ├─ tracker.js              # 项目站点访问统计接入脚本（一行嵌入）
│  └─ data/projects.json      # 静态降级项目清单（pnpm export:static）
├─ scripts/
│  ├─ test-api.mjs            # 后端 API 回归（含内容推送校验/权限/ETag）
│  ├─ interactions.mjs        # 全量浏览器回归
│  ├─ content-test.mjs        # 项目内容推送浏览器回归
│  ├─ manager-test.mjs        # 管理窗口浏览器回归
│  ├─ tracker-test.mjs        # /tracker.js 跨域接入回归
│  ├─ fixtures.mjs            # 截图/测试共用：按国家分布的示例项目浏览 + 示例内容
│  ├─ fixtures/test-icon.png  # 管理测试用图标
│  ├─ capture.mjs             # 多尺寸截图
│  ├─ sync-github.mjs         # GitHub 快照刷新
│  ├─ export-static.mjs       # 静态清单导出
│  ├─ make-docs-assets.py     # README 截图压缩（webp）
│  └─ make-brand.py           # 标识资源处理（Pillow）
├─ shots/                     # 验收截图
├─ .env.example               # 环境变量模板（复制为 .env）
├─ start-demo.cmd             # Windows 一键启动
└─ server.mjs / package.json / README.md
```

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `HOST` / `PORT` | `127.0.0.1` / `4173` | 绑定地址；`node server.mjs 4173` 覆盖端口 |
| `ATLAS_PUSH_TOKEN` | 空 | 推送 Token；为空时写接口返回 503 |
| `ATLAS_HASH_SALT` | 自动生成并存库 | 访客哈希盐 |
| `GITHUB_USER` | `zhing99-hash` | 自动同步的 GitHub 账号 |
| `GITHUB_TOKEN` | 空 | 可选，提高 GitHub API 配额（只读公开仓库即可） |
| `GITHUB_SYNC_MINUTES` | `30` | 自动同步间隔；`0` 关闭 |
| `GEO_PROVIDER` | `auto` | `auto` / `ipwhois` / `headers` / `off` |
| `TRUST_GEO_HEADERS` | `0` | `1` 时信任 Cloudflare / Vercel 地区请求头 |
| `TRUST_PROXY` | `0` | 反向代理后信任 `X-Forwarded-For` |
| `CORS_ORIGINS` | 空 | 允许跨域写接口的 Origin（逗号分隔） |
| `VISIT_RATE_LIMIT_PER_HOUR` | `120` | 每 IP 每小时的访问上报上限（展示页来访与项目站点统计共用） |
| `PUSH_RATE_LIMIT_PER_HOUR` | `600` | 每 Token 每小时的写请求上限 |
| `ATLAS_DATA_DIR` | `./data` | 运行时数据目录（`atlas.sqlite`、`projects.json`、`github-cache.json`、`uploads/icons/`） |

## 测试与验收

- `pnpm test:api`：**103/103 通过**。覆盖项目列表 / 推送 / 校验 / 权限 / CORS / 限流 / 删除墓碑 / 重启持久化、管理列表鉴权 / 图标上传与魔数校验 / 静态服务与去重、展示页访问计数 / 去重 / 时区 / 机器人过滤 / 重启持久化、项目独立访问计数 / 统计隔离 / 机器人过滤 / 隐藏项目 404 / 批量统计 / 跨域跟踪 CORS、**项目内容 GET/PUT/DELETE（Token、revision、ETag/304、校验失败 400、64KB 413、未知项目 404、删除幂等）与 `topCountries` 国家汇总**、OpenAPI 与文档端点。
- `pnpm test`：**84/84 通过**（见 [docs/test-report.txt](docs/test-report.txt)）。覆盖 io011 品牌、12 项目加载、B1/B2 标题移除、**左侧垂直居中项目面板、右侧访客 HUD、底部标语下移避开地球与两侧控件**、项目卡片按钮/键盘/圆点/滑动、**卫星槽位轮换：下一颗到达底部中心→放大并暂停 1 秒→卡片同步**、悬停卫星即切换卡片并恢复、**按国家汇总的城市→项目细光线（脉动光点、多个枢纽、线宽 ≤1.7）**、卫星水泡水位与 1000 封顶、推送项目上线/隐藏/删除、API 断网静态降级、来访记录/光束/地区、城市图层打开聚焦与关闭恢复、底部居中/地球自适应、手机/平板/1280/1366/1024/1920 布局与无横向溢出。
- `pnpm test:content`：**19/19 通过**（日志见 [docs/content-test-report.txt](docs/content-test-report.txt)）。覆盖左侧卡片下方内容区、**纯 SVG 折线 / 面积 / 柱状 / K 线**、统计/表格/进度/列表/Markdown、项目切换、**5 秒轮询捕获 PUT revision 2（ETag/304）**、**原始 HTML 仅当文本、不注入 img/script**、DELETE 后隐藏、面板增高仍居中、移动端顶部面板内滚动。
- `pnpm test:manager`：**27/27 通过**（日志见 [docs/manager-test-report.txt](docs/manager-test-report.txt)）。覆盖管理入口与 Token 鉴权、错误 Token 提示、GitHub/独立项目加载、添加独立项目、上传图标（自动裁方/转 WebP）、编辑已有项目（修正 stockpanel 链接、精选）、隐藏与恢复、独立项目二次确认删除、保存后页面即时刷新、ESC 关闭、退出管理清除会话、移动端入口与全屏布局。
- `pnpm test:tracker`：**13/13 通过**（日志见 [docs/tracker-test-report.txt](docs/tracker-test-report.txt)）。用第二个本地 Origin 模拟项目网站，验证 `/tracker.js` 跨域加载、页面浏览计数、项目统计接口、`Io011Tracker.stats()`、`localStorage` 访客 ID、刷新去重、手动 `track()`、新访客、`data-auto="off"`、机器人过滤与未知项目 404。
- 说明：测试使用 Playwright 无头 Chrome + SwiftShader 软件渲染（约 4 fps，且 `dt` 被钳制在 0.1s，所以动画模拟时间比真实时间慢）；真实 GPU 浏览器中动画与过渡正常。真实 GPU 环境建议再人工浏览确认一次。
- 截图：`pnpm shots` 会用全新临时数据目录生成 1440×900、1920×1080、1366×768、1280×720、1024×768 的首页与城市图层，以及 390×844 / 375×667 / 768×1024 的首页与底部抽屉，输出到 `shots/`（不进 git）；README 中展示的是 `docs/assets/` 下的压缩版。

## 数据口径与已知边界

- 延迟由城市间大圆距离估算（`distance/215 + 9 + 确定性抖动`，ms）；24h 流量曲线按城市 id 确定性地模拟，仅用于演示；人口为都会区参考值。
- 项目 Stars / Fork / 语言来自 GitHub 公共 API 快照；推送覆盖按字段合并；`order` 越小越靠前。
- IP 归属地查询依赖 `ipwho.is`（免费、无需 key，可能限流/不精确；内网/本机时查询服务器出口 IP，失败回退时区估算）。如部署在 Cloudflare/Vercel 等带边缘地区头的平台，可设 `TRUST_GEO_HEADERS=1`、`TRUST_PROXY=1` 走请求头。
- 访问数据不会自动过期清理；要重置统计或清空所有已推送的项目内容，停服后删除 `data/atlas.sqlite`（及 `-wal`/`-shm`）即可，会同时清掉展示页来访、各项目站点统计（`project_visits` 表）与项目内容（`project_content` 表）。限流计数在内存中，重启后清零。
- 项目统计存于 `atlas.sqlite` 的 `project_visits` 表，独立于展示页计数。公开的 `/tracker.js` 脚本允许匿名跨域加载。上报时按 [站点来源表](docs/SITE_STATS.md) 校验正式三站。
- 管理窗口上传的图标保存在 `data/uploads/icons/`（不自动清理）；要移除某张图标，停服后删除对应文件即可，`data/projects.json` 中的 `/uploads/icons/...` 若找不到会回退为自动徽标。
- 完整功能需要 Node 服务（静态页面 + API）；**纯静态托管（如 GitHub Pages）只展示项目快照与地球交互，推送/计数/光束自动降级**。如需公网在线能力，请把 `server.mjs` 部署到可访问的 Node 主机，或按 [docs/INTEGRATION.md](docs/INTEGRATION.md) 的部署说明移植到 Serverless。
- `io011.com` 当前仍是一个占位页面；项目卡片中 `io011` 的跳转地址已指向 `https://io011.com`，站点上线后无需改代码。若要暂时跳到仓库，把 `data/projects.json` 中 `io011` 的 `url` 改为 GitHub 地址并 `pnpm export:static` 即可。

## 从旧版 ORBITAL ATLAS 升级的点

- 品牌：ORBITAL 主品牌 → 第三结点 / io011.com；地球、城市图层、配色与原有交互动效保留。
- 首页左栏：去掉交互提示行，新增项目轨道轮播；标题/简介/统计更紧凑；新增窄屏与平板布局（地球自动适配左栏下方空间）。
- 新增：`server/` 后端、`data/` 数据、`docs/` 接入文档、`public/brand/` 品牌资产、`public/data/projects.json` 静态回退、项目卫星、来访 HUD、来访光束、`.env.example`。
- 新增：右上角「管理项目」弹窗（`src/manager.js` + `src/manager.css`）：Token 鉴权、项目增删改、隐藏/恢复、图标上传预览与即时刷新；服务端 `GET /api/v1/manage/projects`、`POST /api/v1/uploads/icon` 与 `/uploads/icons/...` 静态服务。
- 构图 v3：标语模块移到**底部中央**（单行大字 + 统计），项目卡片栏上移到左上并放大；地球按卡片栏 / 访客面板 / 底部标语 / 底部控制条实测空间自适应缩放（`GlobeScene.setStageFrame`），各种尺寸下三者不重叠。
- 构图 v4（本轮）：去掉 B1「IO011.COM / INTERACTIVE GLOBE」eyebrow 与 B2「PROJECT ORBIT 项目轨道」标题；项目卡片改为**右侧垂直居中的单卡面板**（对齐城市画像卡样式），VISITOR SIGNAL 移到左侧；项目卫星每次转动一个槽位，指定正上方卫星对应的项目，右侧卡片同步切换，悬停卫星立即切换卡片并显示项目名 + 浏览量；卫星底部新增水泡，由各项目站点浏览量 `visits / 1000` 填充（1000 封顶、满格发光），页面每 30 秒轮询 `/api/v1/stats/projects` 更新。
- 构图 v5：项目模块回到**左侧**垂直居中、城市图层与 VISITOR SIGNAL 统计回到**右侧**；底部「把世界，连成一束光。」整个模块下移贴近页面底部（隐藏底栏提示、旋转状态移左、视图控制留在右下），为地球与卫星让出空间；卫星每 6 秒转过一个槽位，在**地球正下方最中间的指定点放大 1.32 倍并暂停 1 秒**，然后继续轮换，卡片与高亮卫星始终一致；项目站点访客按 IP 国家/地区汇总（`topCountries`），映射到 15 个城市枢纽后用**细光线**把浏览传到对应项目卫星，线上有流动光点；卫星水泡/统计轮询加快到 10 秒。
- 项目内容推送（Project Signal）MVP：`GET/PUT/DELETE /api/v1/projects/{id}/content`、`project_content` 表、服务端校验（白名单块 / 64KB / 12 块 / https）、`src/content.js` 5 秒轮询 + SVG 自绘图表（折线/面积/柱状/K 线）+ 统计/表格/列表/进度/图片/Markdown；内容显示在左侧项目卡片下方；不做 embed、SSE、PATCH；文档见 `docs/INTEGRATION.md` 2.9 与 `docs/CONTENT_PUSH_PLAN.md`。
- 每个项目自己的统计：`public/tracker.js` 一行接入，`POST /api/v1/projects/{id}/visits`、`GET /api/v1/projects/{id}/stats`、`GET /api/v1/stats/projects`；SQLite 新增 `project_visits` 表；跨域 CORS `*`。
- 新增测试：`scripts/test-api.mjs`、`scripts/interactions.mjs`、`scripts/content-test.mjs`、`scripts/manager-test.mjs`、`scripts/tracker-test.mjs`、`scripts/fixtures.mjs`、重写 `scripts/capture.mjs`。

## 素材署名

- 地球贴图：`three.js` 示例资源中的 `earth_atmos_2048.jpg`、`earth_lights_2048.png`、`earth_specular_2048.jpg`、`earth_clouds_1024.png`（源自 NASA Visible Earth / Blue Marble 等公开数据）。
- 字体：Space Grotesk、JetBrains Mono、Noto Serif SC（SIL Open Font License）；Noto Serif SC 仅打包了 demo 用到的汉字子集。
- 品牌标识：由用户提供的 `logo.png` / `logo02.jpg` 参考图处理而来；处理脚本 `scripts/make-brand.py`。
- 代码与界面设计为本项目原创。
