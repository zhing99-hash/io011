// Browser regression for the pushed project content area (Project Signal).
// Usage: node scripts/content-test.mjs

import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAtlasServer } from '../server/app.mjs';
import { SAMPLE_CONTENTS, seedProjectVisits, seedSampleContents } from './fixtures.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const TOKEN = 'content-test-token';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-content-test-'));
fs.mkdirSync(path.join(root, 'shots'), { recursive: true });

const app = createAtlasServer({
  root,
  config: {
    port: 0, dataDir, pushToken: TOKEN, geoProvider: 'timezone', githubSyncMinutes: 0,
    hashSalt: 'content-test-salt', visitRateLimitPerHour: 20000, pushRateLimitPerHour: 2000,
  },
});
seedProjectVisits(app, { batch: 'content-seed' });
seedSampleContents(app, { projectIds: ['oss-workbench', 'ashares-pk', 'epic', 'io011', 'sttp'] });
const { url: BASE } = await app.listen();

const results = [];
let failed = 0;
function check(name, cond, detail = '') {
  const ok = !!cond;
  if (!ok) failed += 1;
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function pushContent(id, payload) {
  const res = await fetch(`${BASE}/api/v1/projects/${id}/content`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--hide-scrollbars'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
const page = await context.newPage();
const pageErrors = [];
const consoleErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.body.classList.contains('is-ready'), null, { timeout: 35000 });
const contentReady = await page.waitForFunction(() => {
  const c = document.querySelector('#project-content');
  return c && !c.hidden && c.querySelector('.pc-chart svg') && c.querySelectorAll('.pc-stat').length >= 3;
}, null, { timeout: 12000 }).then(() => true).catch(() => false);
check('pushed content renders below the active card on first load', contentReady);
await page.waitForFunction(() => {
  const svg = document.querySelector('#project-rays');
  return svg && getComputedStyle(svg).display !== 'none' && (window.__atlas.projectRays?.routes?.length || 0) >= 8;
}, null, { timeout: 9000 }).catch(() => {});

const first = await page.evaluate(() => {
  const r = (sel) => { const b = document.querySelector(sel)?.getBoundingClientRect(); return b ? { x: b.x, y: b.y, w: b.width, h: b.height, bottom: b.bottom, right: b.right } : null; };
  const body = document.querySelector('#project-panel');
  const content = document.querySelector('#project-content');
  return {
    active: window.__atlas.projectsUI.activeProject?.id,
    title: document.querySelector('#project-content .pc-title')?.textContent || '',
    live: document.querySelector('#project-content .pc-live')?.textContent || '',
    stats: [...document.querySelectorAll('#project-content .pc-stat')].map((n) => n.textContent.replace(/\s+/g, ' ').trim()),
    polyline: document.querySelectorAll('#project-content .pc-chart svg polyline.pc-line').length,
    canvas: document.querySelectorAll('#project-content canvas').length,
    markdownStrong: document.querySelector('#project-content .pc-md strong')?.textContent || '',
    markdownCode: document.querySelector('#project-content .pc-md code')?.textContent || '',
    listRows: document.querySelectorAll('#project-content .pc-list-row').length,
    card: r('.project-card.is-active'), stage: r('#project-stage'), content: r('#project-content'),
    panel: r('#project-panel'), hero: r('#hero-dock'), globe: (() => { const c = window.__orbitalGlobe.getGlobeCircle(); return { x: c.x, y: c.y, r: c.r }; })(),
    overflow: [document.documentElement.scrollWidth, innerWidth],
    noOrbit: document.body.classList.contains('no-orbit'),
    rays: document.querySelectorAll('#project-rays .project-ray').length,
    panelParent: body?.id,
    contentAfterStage: !!(document.querySelector('#project-stage')?.nextElementSibling?.id === 'project-content'),
  };
});
check('active project content matches the card (OSS Workbench)', first.active === 'oss-workbench' && first.title === '开源工作台 · 最新动态' && first.live === 'LIVE' && first.stats[0].includes('本周新增 Star') && first.stats[0].includes('128'), JSON.stringify({ active: first.active, title: first.title, stats: first.stats }));
check('content area is inside the project panel, directly below the card stage', first.panel && first.card && first.content && first.contentAfterStage && first.content.y >= first.stage.bottom - 1 && first.content.y >= first.card.bottom, JSON.stringify({ stage: first.stage || first.card, content: first.content }));
check('line chart is drawn by our SVG renderer (no canvas, no chart library)', first.polyline >= 1 && first.canvas === 0, JSON.stringify({ polyline: first.polyline, canvas: first.canvas }));
check('markdown renders bold/code safely as DOM text', first.markdownStrong === '今日合并' && first.markdownCode === 'v2.4.1', JSON.stringify({ strong: first.markdownStrong, code: first.markdownCode }));
check('list block renders rows', first.listRows === 2);
check('project panel stays on the left and content does not collide with globe or slogan', first.panel.x <= 80 && first.panel.x + first.panel.w < 720 && first.content.right <= first.panel.right && first.content.bottom <= first.panel.bottom && first.globe.x - first.globe.r >= first.panel.right && first.hero.y >= first.panel.bottom + 20, JSON.stringify({ panel: first.panel, content: first.content, globe: first.globe, hero: first.hero }));
check('content makes the project panel taller while keeping it vertically centred', first.panel.h > 430 && Math.abs((first.panel.y + first.panel.h / 2) - 450) <= 3, JSON.stringify(first.panel));
check('layout has no horizontal overflow while content is open', first.overflow[0] <= first.overflow[1]);
await page.screenshot({ path: path.join(root, 'shots', 'content-oss.png') });

// Freeze the orbit while we switch between projects and test kinds/polling.
await page.evaluate(() => { window.__atlas.projectsUI.reducedMotion = true; });

// ---- K-line + stock stats + table (ashares-pk) -----------------------------
await page.evaluate(() => { const ui = window.__atlas.projectsUI; ui.setActive(ui.projects.findIndex((p) => p.id === 'ashares-pk'), true); });
const stockReady = await page.waitForFunction(() => {
  const c = document.querySelector('#project-content');
  return c && !c.hidden && c.querySelector('.pc-candle-body') && c.textContent.includes('A股盘面') && c.querySelectorAll('.pc-table tbody tr').length === 3;
}, null, { timeout: 9000 }).then(() => true).catch(() => false);
const stock = await page.evaluate(() => {
  const c = document.querySelector('#project-content');
  const chart = c.querySelector('.pc-chart svg');
  return {
    title: c.querySelector('.pc-title')?.textContent || '',
    candles: c.querySelectorAll('.pc-candle-body').length,
    up: c.querySelectorAll('.pc-candle-body.up').length,
    down: c.querySelectorAll('.pc-candle-body.down').length,
    tableRows: c.querySelectorAll('.pc-table tbody tr').length,
    tableText: c.querySelector('.pc-table')?.textContent.replace(/\s+/g, ' ').trim() || '',
    scroll: [c.scrollHeight, c.clientHeight],
    svg: !!chart,
    badges: [...c.querySelectorAll('.pc-stat')].map((n) => n.textContent.replace(/\s+/g, ' ').trim()),
  };
});
check('stock project renders stat-grid, K-line SVG and table', stockReady && stock.title === 'A股盘面' && stock.candles === 8 && stock.up === 6 && stock.down === 2 && stock.tableRows === 3 && stock.svg, JSON.stringify(stock));
check('K-line uses green/red up/down candle classes', stock.up + stock.down === stock.candles && stock.up > 0 && stock.down > 0);
check('content taller than the panel area becomes internally scrollable', stock.scroll[0] > stock.scroll[1] && stock.scroll[1] <= 233, JSON.stringify(stock.scroll));
await page.screenshot({ path: path.join(root, 'shots', 'content-ashares.png') });

// ---- area chart + progress + list (epic) ----------------------------------
await page.evaluate(() => { const ui = window.__atlas.projectsUI; ui.setActive(ui.projects.findIndex((p) => p.id === 'epic'), true); });
const epicReady = await page.waitForFunction(() => {
  const c = document.querySelector('#project-content');
  return c && !c.hidden && c.querySelector('.pc-area') && c.querySelectorAll('.pc-progress-fill').length === 2 && c.textContent.includes('历史人物图谱');
}, null, { timeout: 9000 }).then(() => true).catch(() => false);
check('area chart, progress bars and list blocks render for another project', epicReady);

// ---- bar chart + markdown list (io011) ------------------------------------
await page.evaluate(() => { const ui = window.__atlas.projectsUI; ui.setActive(ui.projects.findIndex((p) => p.id === 'io011'), true); });
const ioReady = await page.waitForFunction(() => {
  const c = document.querySelector('#project-content');
  return c && !c.hidden && c.querySelectorAll('.pc-bar').length >= 5 && c.querySelectorAll('.pc-md li').length === 2 && c.textContent.includes('城市光链 · 运行状态');
}, null, { timeout: 9000 }).then(() => true).catch(() => false);
check('bar chart and Markdown list render for IO011', ioReady);

// ---- live update through the 5s content poll ------------------------------
const rawHtml = '<img src=x onerror="window.__xss=1">';
await page.evaluate(() => { const ui = window.__atlas.projectsUI; ui.setActive(ui.projects.findIndex((p) => p.id === 'oss-workbench'), true); });
await page.waitForFunction(() => document.querySelector('#project-content .pc-title')?.textContent === '开源工作台 · 最新动态', null, { timeout: 9000 }).catch(() => {});
await page.waitForTimeout(250);
const updated = structuredClone(SAMPLE_CONTENTS['oss-workbench']);
updated.title = '开源工作台 · 实时更新';
updated.blocks[0].items[0].value = '999';
updated.blocks.push({ kind: 'markdown', text: `${rawHtml} **安全渲染**` });
const beforeReload = Date.now();
const put = await pushContent('oss-workbench', updated);
const updatedOk = await page.waitForFunction(() => {
  const c = document.querySelector('#project-content');
  return c && !c.hidden && c.textContent.includes('实时更新') && c.textContent.includes('999') && c.textContent.includes('<img src=x onerror');
}, null, { timeout: 10000 }).then(() => true).catch(() => false);
const elapsed = Date.now() - beforeReload;
const afterUpdate = await page.evaluate(() => {
  const c = document.querySelector('#project-content');
  return {
    title: c.querySelector('.pc-title')?.textContent || '',
    stat: c.querySelector('.pc-stat')?.textContent.replace(/\s+/g, ' ').trim() || '',
    imgs: c.querySelectorAll('img').length,
    xss: window.__xss === undefined ? false : true,
    rawText: [...c.querySelectorAll('.pc-md')].some((n) => n.textContent.includes('<img src=x onerror')),
    strong: [...c.querySelectorAll('.pc-md strong')].some((n) => n.textContent === '安全渲染'),
    revision: window.__atlas.contentUI.cache.get('oss-workbench')?.revision || 0,
    etag: window.__atlas.contentUI.cache.get('oss-workbench')?.etag || '',
  };
});
check('PUT revision 2 is detected by the content poll within 10s', put.status === 200 && put.json.revision === 2 && updatedOk && elapsed < 10000 && afterUpdate.title === '开源工作台 · 实时更新' && afterUpdate.stat.includes('999'), JSON.stringify({ elapsed, afterUpdate }));
check('pushed raw HTML stays literal text and cannot inject images/scripts', afterUpdate.rawText && afterUpdate.strong && afterUpdate.imgs === 0 && afterUpdate.xss === false, JSON.stringify({ imgs: afterUpdate.imgs, xss: afterUpdate.xss }));
await page.screenshot({ path: path.join(root, 'shots', 'content-oss-updated.png') });

// ---- DELETE removes the section after the next poll -----------------------
const del = await fetch(`${BASE}/api/v1/projects/oss-workbench/content`, { method: 'DELETE', headers: { Authorization: `Bearer ${TOKEN}` } });
const deleted = await del.json().catch(() => null);
const hiddenAgain = await page.waitForFunction(() => document.querySelector('#project-content')?.hidden === true && document.querySelector('#project-content').childElementCount === 0, null, { timeout: 10000 }).then(() => true).catch(() => false);
check('clearing pushed content hides the section again within one poll', deleted?.deleted === true && hiddenAgain);
await page.screenshot({ path: path.join(root, 'shots', 'content-cleared.png') });

// ---- mobile: content stays usable and does not lock the page ---------------
const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
const mp = await mobileCtx.newPage();
const mErrs = [];
mp.on('pageerror', (e) => mErrs.push(String(e)));
await mp.goto(BASE, { waitUntil: 'domcontentloaded' });
await mp.waitForFunction(() => document.body.classList.contains('is-ready'), null, { timeout: 35000 });
await mp.waitForFunction(() => { const ui = window.__atlas.projectsUI; const i = ui.projects.findIndex((p) => p.id === 'ashares-pk'); ui.setActive(i, true); }, null, { timeout: 6000 }).catch(() => {});
const mobile = await mp.waitForFunction(() => {
  const c = document.querySelector('#project-content');
  return c && !c.hidden && c.querySelector('.pc-candle-body');
}, null, { timeout: 9000 }).then(() => mp.evaluate(() => {
  const r = (sel) => { const b = document.querySelector(sel)?.getBoundingClientRect(); return b ? { x: b.x, y: b.y, w: b.width, h: b.height, bottom: b.bottom } : null; };
  return { panel: r('#project-panel'), content: r('#project-content'), globe: (() => { const c = window.__orbitalGlobe.getGlobeCircle(); return { x: c.x, y: c.y, r: c.r }; })(), hero: r('#hero-dock'), scrollW: document.documentElement.scrollWidth, innerW: innerWidth, noOrbit: document.body.classList.contains('no-orbit'), pageH: document.querySelector('#project-panel').scrollHeight, clientH: document.querySelector('#project-panel').clientHeight };
})).catch(() => null);
check('mobile: pushed content renders inside the scrollable top panel without overflow', !!mobile && mobile.content && mobile.content.y >= mobile.panel.y && mobile.panel.h <= Math.ceil(844 * 0.46) + 1 && mobile.pageH >= mobile.panel.h && mobile.scrollW <= mobile.innerW && mobile.noOrbit, JSON.stringify(mobile));
await mp.screenshot({ path: path.join(root, 'shots', 'content-mobile.png') });
await mobileCtx.close();

check('no page errors from content rendering', pageErrors.length === 0 && mErrs.length === 0, JSON.stringify({ pageErrors, mErrs }));
console.log('\nCONSOLE_ERRORS', JSON.stringify(consoleErrors.slice(0, 6)));
console.log('PAGE_ERRORS', JSON.stringify(pageErrors));
console.log(`\nSUMMARY ${results.length - failed}/${results.length} passed`);

await browser.close();
await context.close();
await app.close();
try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
process.exit(failed ? 1 : 0);
