// Browser regression for the embeddable per-project tracker (/tracker.js):
// a cross-origin demo page loads the tracker, counts pageviews per project and
// can read that project's stats via window.Io011Tracker.stats().
// Usage: node scripts/tracker-test.mjs

import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAtlasServer } from '../server/app.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-tracker-test-'));
const app = createAtlasServer({
  root,
  config: {
    port: 0,
    dataDir,
    pushToken: 'tracker-test-token',
    geoProvider: 'timezone',
    githubSyncMinutes: 0,
    hashSalt: 'tracker-test-salt',
    visitRateLimitPerHour: 300,
    pushRateLimitPerHour: 300,
  },
});
const { url: BASE } = await app.listen();

const results = [];
let failed = 0;
function check(name, cond, detail = '') {
  const ok = !!cond;
  if (!ok) failed += 1;
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function projectStats(id = 'io011') {
  const res = await fetch(`${BASE}/api/v1/projects/${id}/stats`);
  return res.json();
}
async function waitForVisits(min, { timeout = 10000, id = 'io011' } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const stats = await projectStats(id);
    if (stats?.totals?.visits >= min) return stats;
    await sleep(120);
  }
  return projectStats(id);
}

const html = (auto) => [
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Demo project page</title></head><body>',
  '<h1>Demo project page</h1><p id="stats">stats not loaded</p>',
  `<script defer src="${BASE}/tracker.js" data-project="io011"${auto ? '' : ' data-auto="off"'}></script>`,
  '</body></html>',
].join('\n');

// A second local origin (different port) stands in for a project's own site.
const siteServer = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
  const auto = reqUrl.searchParams.get('auto') !== 'off';
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html(auto));
});
await new Promise((resolve) => siteServer.listen(0, '127.0.0.1', resolve));
const SITE = `http://127.0.0.1:${siteServer.address().port}`;

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--hide-scrollbars'],
});
const pageErrors = [];

async function openProjectPage(context, { auto = true } = {}) {
  const page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.goto(`${SITE}/${auto ? '' : '?auto=off'}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.Io011Tracker && typeof window.Io011Tracker.stats === 'function', null, { timeout: 10000 });
  return page;
}

// ---------------------------------------------------------------------------
// 1. First pageview, cross-origin (demo-site.test → 127.0.0.1 API)
// ---------------------------------------------------------------------------
const ctx1 = await browser.newContext({ viewport: { width: 900, height: 700 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
const page1 = await openProjectPage(ctx1);
const trackerInfo = await page1.evaluate(() => ({
  projectId: window.Io011Tracker.projectId,
  endpoint: window.Io011Tracker.endpoint,
  base: window.Io011Tracker.base,
  hasFetch: typeof window.Io011Tracker.track === 'function',
}));
check('tracker loads cross-origin and exposes Io011Tracker', trackerInfo.projectId === 'io011' && trackerInfo.endpoint === `${BASE}/api/v1/projects/io011/visits` && trackerInfo.base === BASE && trackerInfo.hasFetch, JSON.stringify(trackerInfo));

let stats = await waitForVisits(1);
check('a cross-origin project pageview is recorded', stats.totals.visits === 1 && stats.totals.uniqueVisitors === 1 && stats.totals.todayVisits === 1, JSON.stringify(stats.totals));
check('project stats include region, name, url and lastVisitAt', stats.topRegions[0]?.countryCode === 'CN' && stats.topRegions[0]?.city === '上海' && stats.name.startsWith('IO011') && stats.url === 'https://io011.com' && typeof stats.lastVisitAt === 'string', JSON.stringify(stats.topRegions[0]));

const inPageStats = await page1.evaluate(() => window.Io011Tracker.stats());
check('page-side Io011Tracker.stats() reads the same totals', inPageStats.totals.visits === 1 && inPageStats.projectId === 'io011');
const vid = await page1.evaluate(() => localStorage.getItem('io011-visitor-id'));
check('tracker persists a random visitor id in localStorage', /^[A-Za-z0-9_-]{8,80}$/.test(vid || ''), String(vid));
const siteSummary = await (await fetch(`${BASE}/api/v1/visits/summary`)).json();
check('project tracking does not touch the showcase visit counter', siteSummary.totals.visits === 0 && siteSummary.totals.uniqueVisitors === 0, JSON.stringify(siteSummary.totals));

// Reload: same visitor → visits +1, unique unchanged
await page1.reload({ waitUntil: 'load' });
await page1.waitForFunction(() => window.Io011Tracker && typeof window.Io011Tracker.stats === 'function', null, { timeout: 10000 });
stats = await waitForVisits(2);
check('reloading counts another pageview but the same unique visitor', stats.totals.visits === 2 && stats.totals.uniqueVisitors === 1, JSON.stringify(stats.totals));

// Manual track() for SPA route changes
await page1.evaluate(() => window.Io011Tracker.track({ path: '/virtual-route', referrer: 'https://demo-site.test/home' }));
stats = await waitForVisits(3);
check('manual Io011Tracker.track() adds a pageview for SPA routes', stats.totals.visits === 3 && stats.totals.uniqueVisitors === 1, JSON.stringify(stats.totals));
await ctx1.close();

// ---------------------------------------------------------------------------
// 2. New browser context = new visitor
// ---------------------------------------------------------------------------
const ctx2 = await browser.newContext({ viewport: { width: 900, height: 700 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
const page2 = await openProjectPage(ctx2);
stats = await waitForVisits(4);
check('a new browser context counts as a new unique visitor', stats.totals.visits === 4 && stats.totals.uniqueVisitors === 2, JSON.stringify(stats.totals));
await ctx2.close();

// ---------------------------------------------------------------------------
// 3. Bots are ignored (server returns 202, totals unchanged)
// ---------------------------------------------------------------------------
const ctxBot = await browser.newContext({
  viewport: { width: 900, height: 700 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', userAgent: 'ExampleBot/1.0 (+http://bot.example)',
});
const botPage = await openProjectPage(ctxBot);
await sleep(1300);
stats = await projectStats();
check('bot pageviews are not counted', stats.totals.visits === 4 && stats.totals.uniqueVisitors === 2, JSON.stringify(stats.totals));
await ctxBot.close();

// ---------------------------------------------------------------------------
// 4. data-auto="off" lets a SPA choose when to track
// ---------------------------------------------------------------------------
const ctx3 = await browser.newContext({ viewport: { width: 900, height: 700 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
const page3 = await openProjectPage(ctx3, { auto: false });
await sleep(1100);
let noAuto = await projectStats();
check('data-auto="off" suppresses the automatic pageview', noAuto.totals.visits === 4, JSON.stringify(noAuto.totals));
await page3.evaluate(() => window.Io011Tracker.track({ path: '/app/start' }));
noAuto = await waitForVisits(5);
check('the same page can then track a route manually', noAuto.totals.visits === 5 && noAuto.totals.uniqueVisitors === 3, JSON.stringify(noAuto.totals));
await ctx3.close();

// ---------------------------------------------------------------------------
// 5. Unknown project is rejected by the API (and stats endpoint returns 404)
// ---------------------------------------------------------------------------
const unknown = await fetch(`${BASE}/api/v1/projects/does-not-exist/stats`);
const unknownVisit = await fetch(`${BASE}/api/v1/projects/does-not-exist/visits`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visitorId: 'visitor-unknown-1' }),
});
check('unknown projects cannot be tracked or queried', unknown.status === 404 && unknownVisit.status === 404);

console.log('\nPAGE_ERRORS', JSON.stringify(pageErrors.slice(0, 8)));
console.log(`\nSUMMARY ${results.length - failed}/${results.length} passed`);

await browser.close();
await app.close();
await new Promise((resolve) => siteServer.close(resolve));
try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
process.exit(failed ? 1 : 0);
