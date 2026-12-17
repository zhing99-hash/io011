import { validateProjectContent } from '../server/content.mjs';

// Shared deterministic fixtures for screenshots and browser tests.
// Project pageviews are varied by visitor country so the city → project light
// rays and satellite water levels are visually meaningful.

export const REGION_BY_COUNTRY = {
  CN: { countryCode: 'CN', country: 'China', region: '上海市', city: '上海', lat: 31.23, lng: 121.47, source: 'timezone' },
  US: { countryCode: 'US', country: 'United States', region: 'New York', city: 'New York', lat: 40.71, lng: -74.0, source: 'timezone' },
  JP: { countryCode: 'JP', country: 'Japan', region: 'Tokyo', city: 'Tokyo', lat: 35.68, lng: 139.69, source: 'timezone' },
  GB: { countryCode: 'GB', country: 'United Kingdom', region: 'England', city: 'London', lat: 51.5, lng: -0.12, source: 'timezone' },
  DE: { countryCode: 'DE', country: 'Germany', region: 'Berlin', city: 'Berlin', lat: 52.52, lng: 13.4, source: 'timezone' },
  IN: { countryCode: 'IN', country: 'India', region: 'Maharashtra', city: 'Mumbai', lat: 19.07, lng: 72.87, source: 'timezone' },
  BR: { countryCode: 'BR', country: 'Brazil', region: 'São Paulo', city: 'São Paulo', lat: -23.55, lng: -46.63, source: 'timezone' },
  EG: { countryCode: 'EG', country: 'Egypt', region: 'Cairo', city: 'Cairo', lat: 30.04, lng: 31.23, source: 'timezone' },
  RU: { countryCode: 'RU', country: 'Russia', region: 'Moscow', city: 'Moscow', lat: 55.75, lng: 37.62, source: 'timezone' },
  FR: { countryCode: 'FR', country: 'France', region: 'Île-de-France', city: 'Paris', lat: 48.85, lng: 2.35, source: 'timezone' },
  SG: { countryCode: 'SG', country: 'Singapore', region: 'Singapore', city: 'Singapore', lat: 1.35, lng: 103.82, source: 'timezone' },
  AU: { countryCode: 'AU', country: 'Australia', region: 'New South Wales', city: 'Sydney', lat: -33.87, lng: 151.21, source: 'timezone' },
};

export const PROJECT_VISIT_SEEDS = {
  io011: [['CN', 150], ['US', 60], ['JP', 40]],
  'oss-workbench': [['CN', 420], ['DE', 160], ['GB', 120]],
  'awesome-dsh-plugin': [['US', 500], ['CN', 300], ['IN', 200]],
  epic: [['CN', 600], ['GB', 300], ['EG', 200], ['BR', 100]],
  sttp: [['RU', 200], ['CN', 180], ['FR', 100]],
  probak: [['JP', 50], ['CN', 40]],
  'jr-skills': [['SG', 300], ['AU', 160], ['CN', 150]],
  'dsh-dafeiyu-jinrong': [['CN', 200], ['US', 120]],
};

export const PROJECT_VISIT_TOTALS = { io011: 250, 'oss-workbench': 700, 'awesome-dsh-plugin': 1000, epic: 1200, sttp: 480, probak: 90, 'jr-skills': 610, 'dsh-dafeiyu-jinrong': 320 };

/** Insert deterministic per-project pageviews directly into the store. */
export function seedProjectVisits(app, { batch = 'seed' } = {}) {
  for (const [id, parts] of Object.entries(PROJECT_VISIT_SEEDS)) {
    let counter = 0;
    for (const [cc, count] of parts) {
      const region = REGION_BY_COUNTRY[cc];
      for (let i = 0; i < count; i += 1) {
        app.store.recordProjectVisit({
          projectId: id,
          visitorId: `${batch}-${id}-${cc}-${counter % 11}`,
          region,
          timezone: 'Asia/Shanghai',
          pathName: '/seed',
        });
        counter += 1;
      }
    }
  }
}

const LINE_POINTS = [['12-11', 612], ['12-12', 648], ['12-13', 621], ['12-14', 690], ['12-15', 735], ['12-16', 704], ['12-17', 782]];

export const SAMPLE_CONTENTS = {
  'oss-workbench': {
    version: 1,
    title: '开源工作台 · 最新动态',
    blocks: [
      {
        kind: 'stat-grid', title: '本周概览',
        items: [
          { label: '本周新增 Star', value: '128', delta: '+12%', direction: 'up', tone: 'mint' },
          { label: '待处理 Issue', value: '9', delta: '-3', direction: 'down' },
          { label: '贡献者', value: '42', delta: '+4', direction: 'up' },
        ],
      },
      {
        kind: 'chart', chart: 'line', title: '近 7 日访问', height: 110, legend: true,
        xLabel: '12-11 → 12-17', yLabel: 'views',
        series: [{ name: '浏览量', tone: 'mint', points: LINE_POINTS }],
      },
      { kind: 'markdown', text: '**今日合并** 3 个 Pull Request；MCP 相关修复已进入 `v2.4.1`。' },
      { kind: 'list', items: [{ label: '最活跃仓库', value: 'oss-workbench' }, { label: '运行中 Agent', value: '12', delta: '+2', direction: 'up' }] },
    ],
  },
  'ashares-pk': {
    version: 1,
    title: 'A股盘面',
    blocks: [
      {
        kind: 'stat-grid',
        items: [
          { label: '上证指数', value: '3,245.67', delta: '+0.86%', direction: 'up', tone: 'mint' },
          { label: '北向资金', value: '42.3', unit: '亿', delta: '+12.1 亿', direction: 'up', tone: 'amber' },
          { label: '涨跌家数', value: '3120 / 1890', delta: '偏多', direction: 'up' },
        ],
      },
      {
        kind: 'chart', chart: 'candlestick', title: '上证指数 · 日K', height: 132, xLabel: '12-10 → 12-17', legend: true,
        series: [{
          name: '日K',
          points: [
            { t: '12-10', o: 3198.2, h: 3216.5, l: 3190.4, c: 3211.4 },
            { t: '12-11', o: 3211.4, h: 3232.0, l: 3204.7, c: 3225.3 },
            { t: '12-12', o: 3225.3, h: 3238.8, l: 3212.5, c: 3219.8 },
            { t: '12-13', o: 3219.8, h: 3250.1, l: 3215.6, c: 3241.9 },
            { t: '12-14', o: 3241.9, h: 3248.6, l: 3226.2, c: 3233.5 },
            { t: '12-15', o: 3233.5, h: 3247.9, l: 3222.1, c: 3238.1 },
            { t: '12-16', o: 3238.1, h: 3261.7, l: 3230.2, c: 3245.67 },
            { t: '12-17', o: 3245.67, h: 3268.4, l: 3239.8, c: 3261.2 },
          ],
        }],
      },
      { kind: 'markdown', text: '**资金面**：北向净流入，题材集中于算力与半导体。' },
      {
        kind: 'table',
        columns: [{ key: 'name', label: '板块' }, { key: 'pct', label: '涨跌幅', align: 'right' }, { key: 'flow', label: '主力净流入', align: 'right' }],
        rows: [
          { name: '算力', pct: '+3.21%', flow: '+18.6 亿' },
          { name: '半导体', pct: '+2.48%', flow: '+12.4 亿' },
          { name: '银行', pct: '-0.32%', flow: '-4.1 亿' },
        ],
      },
    ],
  },
  epic: {
    version: 1,
    title: '历史人物图谱 · 动态',
    blocks: [
      { kind: 'stat-grid', items: [{ label: '人物条目', value: '8,420', delta: '+128', direction: 'up' }, { label: '关系边', value: '24,618' }, { label: '今日访问', value: '3,280', delta: '+18%', direction: 'up', tone: 'amber' }] },
      {
        kind: 'chart', chart: 'area', title: '访问趋势 · 14 日', height: 124, xLabel: '12-04 → 12-17', legend: true,
        series: [{ name: '访问', tone: 'amber', points: [['12-04', 1820], ['12-07', 2140], ['12-10', 2480], ['12-12', 2320], ['12-14', 2860], ['12-17', 3280]] }],
      },
      { kind: 'progress', items: [{ label: '人物资料补全', value: 86, display: '86%' }, { label: '关系校验', value: 64, display: '64%' }] },
      { kind: 'list', items: [{ label: '今日新增人物', value: '12 位', tone: 'amber' }, { label: '近期热门', value: '苏轼 · 王安石' }] },
    ],
  },
  'io011': {
    version: 1,
    title: '城市光链 · 运行状态',
    blocks: [
      { kind: 'stat-grid', items: [{ label: '已点亮城市', value: '15', unit: '座' }, { label: '发光链路', value: '25', unit: '条' }, { label: '项目卫星', value: '12', unit: '颗', tone: 'mint' }] },
      { kind: 'progress', items: [{ label: '城市图像采集', value: 100, display: '已完成' }, { label: '项目站点接入', value: 67, display: '8 / 12' }] },
      { kind: 'chart', chart: 'bar', title: '各洲访客', height: 104, xLabel: 'Asia / Europe / Americas', yLabel: 'visits', legend: true, series: [{ name: '访客', points: [['亚洲', 520], ['欧洲', 340], ['北美', 260], ['南美', 90], ['大洋洲', 45]] }] },
      { kind: 'markdown', text: '把世界，连成一束光。\n- 右侧可展开**城市画像**\n- 点击任意项目卫星直达项目' },
    ],
  },
  sttp: {
    version: 1,
    title: 'STTP · 公式图谱',
    blocks: [
      { kind: 'chart', chart: 'bar', title: '公式覆盖率（按学科）', height: 110, xLabel: '代数 → 拓扑', legend: true, series: [{ name: '覆盖率', tone: 'blue', points: [['代数', 92], ['几何', 84], ['分析', 76], ['概率', 68], ['拓扑', 54]] }] },
      { kind: 'list', items: [{ label: '收录公式', value: '3,416' }, { label: '本周新增', value: '48', delta: '+6', direction: 'up' }] },
    ],
  },
};

/** Write the sample contents directly to the store (for tests / capture). */
export function seedSampleContents(app, { projectIds = Object.keys(SAMPLE_CONTENTS) } = {}) {
  for (const id of projectIds) {
    if (SAMPLE_CONTENTS[id]) app.store.putProjectContent(id, validateProjectContent(SAMPLE_CONTENTS[id]));
  }
}
