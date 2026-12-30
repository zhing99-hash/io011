// Local regression for the three subsite origins, the pinned tracker and the
// portal dialog. All domain requests are intercepted; only loopback is used.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createAtlasServer } from '../server/app.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-sites-'));
const sites = [
  ['sttp', 'https://sttp.io011.com', '/demo/'],
  ['epic', 'https://epic.io011.com', '/'],
  ['ashares-pk', 'https://agu.io011.com', '/'],
];
const integrity = 'sha384-JD65KGX9xsGpGHbiecfSEqEH9e5j6bf6Qzco0KVfA7KP2qtAlFIZf150Sjq5Tz6F';
const config = {
  host: '127.0.0.1', port: 0, dataDir, geoProvider: 'off', githubSyncMinutes: 0,
  hashSalt: '', pushToken: '', visitRateLimitPerHour: 100,
};
let app = createAtlasServer({ root, config });
let browser;
const errors = [];
try {
  const { url: base } = await app.listen();
  const summary = () => fetch(base + '/api/v1/stats/projects').then((res) => res.json());
  const tracker = await fetch(base + '/tracker.js');
  assert.equal(tracker.headers.get('access-control-allow-origin'), '*');
  assert.equal((await tracker.arrayBuffer()).byteLength, 4719);
  const other = await fetch(base + '/api/v1/projects/io011/visits', {
    method: 'POST', headers: { Origin: sites[0][1], 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal(other.status, 403);
  for (const [id, origin] of sites) {
    const url = base + '/api/v1/projects/' + id + '/visits';
    const preflight = (headers) => fetch(url, { method: 'OPTIONS', headers: {
      Origin: origin, 'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type', ...headers,
    } });
    const ok = await preflight();
    assert.equal(ok.status, 204);
    assert.equal(ok.headers.get('access-control-allow-origin'), origin);
    assert.equal(ok.headers.get('access-control-allow-credentials'), null);
    assert.equal((await preflight({ 'Access-Control-Request-Headers': 'authorization, content-type' })).status, 403);
    assert.equal((await preflight({ 'Access-Control-Request-Method': 'PUT' })).status, 403);
    const wrong = sites.find(([other]) => other !== id)[1];
    assert.equal((await preflight({ Origin: wrong })).status, 403);
    const post = (headers, body = '{}') => fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body,
    });
    for (const headers of [{}, { Origin: 'null' }, { Origin: wrong }, { Origin: origin + ':1234' }]) {
      const rejected = await post(headers);
      assert.equal(rejected.status, 403);
      assert.equal(rejected.headers.get('access-control-allow-origin'), null);
    }
    assert.equal((await post({ Origin: origin }, ' '.repeat(8193))).status, 413);
    assert.equal((await post({ Origin: origin, 'User-Agent': 'ExampleBot/1.0' })).status, 202);
  }
  assert.ok((await summary()).projects.every((p) => p.totals.visits === 0));
  console.log('PASS  preflights, invalid origins, body limits and bots');

  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || (fs.existsSync(edge) ? edge : undefined),
    headless: true, args: ['--enable-unsafe-swiftshader'],
  });
  for (const [id, origin, pathname] of sites) {
    for (const expected of [[1, 2], [3]]) {
      const page = await browser.newPage({ timezoneId: 'Asia/Shanghai' });
      page.on('pageerror', (err) => errors.push(err.message));
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin === origin && url.pathname === pathname) {
          return route.fulfill({ contentType: 'text/html', body:
            `<script crossorigin="anonymous" integrity="${integrity}" src="https://io011.com/tracker.js"
               data-project="${id}" data-auto="off"></script>` });
        }
        if (url.origin !== 'https://io011.com') return route.abort();
        const response = await route.fetch({ url: base + url.pathname, maxRedirects: 0 });
        return route.fulfill({ response });
      });
      for (const pv of expected) {
        if (pv === 2) await page.reload();
        else await page.goto(origin + pathname);
        const result = await page.evaluate(() => window.Io011Tracker.track({
          path: '/ignore?private=1#hash', referrer: 'https://example.invalid/private',
        }));
        assert.equal(result?.recorded, true);
        assert.equal(result.projectId, id);
        const uv = pv === 3 ? 2 : 1;
        const t = result.stats.totals;
        assert.deepEqual([t.visits, t.uniqueVisitors, t.todayVisits, t.todayUnique], [pv, uv, pv, uv]);
      }
      await page.close();
    }
    const stored = app.store.db.prepare('SELECT path, referrer FROM project_visits WHERE project_id=?').all(id);
    assert.equal(stored.length, 3);
    assert.ok(stored.every((r) => r.path === pathname && r.referrer === null));
    console.log('PASS ', id, 'PV/UV 1/1 → 2/1 → 3/2, canonical path and empty referrer');
  }
  const snapshot = await summary();
  assert.equal(snapshot.projects.filter((p) => p.siteOrigin).length, sites.length);
  assert.equal(app.store.summary().totals.visits, 0);
  assert.equal(app.store.projectSummary('io011').totals.visits, 0);
  for (const [id, origin] of sites) {
    const row = snapshot.projects.find((p) => p.projectId === id);
    assert.equal(row.siteOrigin, origin);
    const single = await (await fetch(base + '/api/v1/projects/' + id + '/stats')).json();
    assert.deepEqual(row.totals, single.totals);
    assert.equal(row.lastVisitAt, single.lastVisitAt);
  }

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  page.on('pageerror', (err) => errors.push(err.message));
  let offline = false;
  const writes = [];
  await page.route('**/*', (route) => {
    const req = route.request();
    if (!req.url().startsWith(base + '/')) return route.abort();
    // Simulate proim's read-only portal. The standalone app has its own beacon.
    if (req.url() === base + '/api/v1/visits') return route.fulfill({ status: 405 });
    if (req.method() !== 'GET') writes.push(req.url());
    if (offline && req.url().endsWith('/stats/projects')) return route.fulfill({ status: 503 });
    return route.continue();
  });
  await page.goto(base);
  await page.waitForSelector('body.is-ready');
  await page.locator('#btn-stats').click();
  await page.waitForSelector('#site-stats[open] tr[data-project]');
  assert.equal(await page.locator('#site-stats tbody tr').count(), 3);
  assert.equal(await page.locator('#stats-today').textContent(), '9');
  assert.equal(await page.locator('#stats-total').textContent(), '9');
  for (const [id] of sites) {
    const cells = await page.locator(`#site-stats tr[data-project="${id}"] td`).allTextContents();
    assert.deepEqual(cells.slice(0, 4), ['3', '2', '3', '2']);
    assert.equal(await page.locator(`.project-sat[data-project="${id}"]`).getAttribute('data-visits'), '3');
  }
  for (const [width, height] of [[1440, 900], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    assert.ok(await page.locator('#site-stats').evaluate((el) => el.scrollWidth <= el.clientWidth));
    if (process.env.STATS_SHOTS) {
      fs.mkdirSync(process.env.STATS_SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(process.env.STATS_SHOTS, `stats-${width}.png`) });
    }
  }
  offline = true;
  const reload = () => page.evaluate(() => window.__atlas.projectsUI.loadVisitStats());
  await reload();
  assert.equal(await page.locator('#stats-total').textContent(), '9');
  assert.match(await page.locator('#stats-message').textContent(), /更新失败/);
  offline = false;
  app.registry.patch('epic', { hidden: true });
  await reload();
  assert.equal(await page.locator('#site-stats tr[data-project="epic"]').count(), 0);
  assert.equal(await page.locator('#stats-total').textContent(), '6');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#site-stats', { state: 'hidden' });
  await page.locator('#btn-stats').click();
  await page.locator('#site-stats button').click();
  await page.locator('#btn-manage').click();
  await page.waitForSelector('#manager:not([hidden])');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#manager', { state: 'hidden' });
  assert.deepEqual(errors, []);
  assert.deepEqual(writes, []);
  await page.close();
  console.log('PASS  desktop/mobile, totals, offline fallback, hidden sites and read-only dialog');

  await app.close();
  app = createAtlasServer({ root, config });
  assert.equal(app.store.projectSummary('sttp').totals.visits, 3);
  assert.equal(app.store.projectSummary('sttp').totals.uniqueVisitors, 2);
  app.store.recordProjectVisit({ projectId: 'sttp', visitorId: 'repeat-test-visitor' });
  const before = app.store.projectSummary('sttp').totals;
  await app.close();
  app = createAtlasServer({ root, config });
  app.store.recordProjectVisit({ projectId: 'sttp', visitorId: 'repeat-test-visitor' });
  const after = app.store.projectSummary('sttp').totals;
  assert.equal(after.visits, before.visits + 1);
  assert.equal(after.uniqueVisitors, before.uniqueVisitors);
  assert.equal(app.store.summary().totals.visits, 0);
  console.log('PASS  persisted counts and isolated portal after restart');
} finally {
  await browser?.close();
  await app.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
