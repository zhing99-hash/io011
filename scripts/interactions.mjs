// Full browser regression for io011.com · 城市光链.
// Starts its own Node API server (temp data dir, timezone-based geo) and drives
// the built app with Playwright + local Chrome.
// Usage: node scripts/interactions.mjs

import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAtlasServer } from '../server/app.mjs';
import { seedProjectVisits } from './fixtures.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const TOKEN = 'test-token-123';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-ui-test-'));
fs.mkdirSync(path.join(root, 'shots'), { recursive: true });

const app = createAtlasServer({
  root,
  config: {
    port: 0,
    dataDir,
    pushToken: TOKEN,
    geoProvider: 'timezone',
    githubSyncMinutes: 0,
    hashSalt: 'test-salt',
    visitRateLimitPerHour: 300,
    pushRateLimitPerHour: 600,
  },
});
const { url: BASE } = await app.listen();

// Seed per-project pageviews (varied by visitor country for the city→project
// rays) so the satellite water bubbles have deterministic levels: 250, 700,
// 1000 (full), 1200 (full / capped), 480 and 90.
seedProjectVisits(app, { batch: 'ui-seed' });

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--hide-scrollbars'],
});

const results = [];
let failed = 0;
function check(name, cond, detail = '') {
  const ok = !!cond;
  if (!ok) failed += 1;
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const pageErrors = [];
const consoleErrors = [];

async function openContext(viewport, extra = {}) {
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 1, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', ...extra,
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  return { context, page };
}

async function loadApp(page, { waitVisits = true } = {}) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready'), null, { timeout: 35000 });
  await page.waitForFunction(() => (window.__atlas?.projectsUI?.projects?.length ?? 0) > 0, null, { timeout: 15000 });
  if (waitVisits) {
    await page.waitForFunction(() => window.__atlas?.visitsUI?.available === true, null, { timeout: 12000 }).catch(() => {});
  }
  await page.waitForTimeout(500);
}

async function api(method, pathname, { token = TOKEN, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${pathname}`, {
    method, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
}

/** Find a point on the canvas that is inside the globe circle and not covered by DOM UI. */
async function freeGlobePoint(page) {
  return page.evaluate(() => {
    const g = window.__orbitalGlobe;
    const c = g.getGlobeCircle();
    const factors = [
      [0.52, 0.3], [0.52, -0.3], [-0.35, 0.5], [0.45, 0.55], [0.0, 0.58], [0.62, 0.05],
      [-0.45, 0.42], [-0.42, -0.38], [0.05, -0.58], [0.38, -0.55], [-0.1, 0.4], [0.25, 0.15],
    ];
    for (const [fx, fy] of factors) {
      const x = c.x + fx * c.r;
      const y = c.y + fy * c.r;
      if (x < 4 || y < 70 || x > innerWidth - 4 || y > innerHeight - 70) continue;
      const el = document.elementFromPoint(x, y);
      if (el && el.id === 'globe-canvas') return { x: Math.round(x), y: Math.round(y) };
    }
    return null;
  });
}

async function hoverSatellite(page, ids) {
  for (const id of ids) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const box = await page.locator(`.project-sat[data-project="${id}"]`).boundingBox();
      if (!box) break;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(450);
      const hovered = await page.evaluate(() => window.__atlas.projectsUI.hoveredId);
      if (hovered === id) return id;
    }
  }
  return null;
}

// ===========================================================================
// 1. Desktop (1440x900): branding, layout, globe interactions, visits, carousel
// ===========================================================================
{
  const { context, page } = await openContext({ width: 1440, height: 900 });
  await loadApp(page);
  await page.waitForFunction(() => {
    const sat = document.querySelector('.project-sat[data-project="oss-workbench"]');
    return sat && sat.style.getPropertyValue('--water') === '70.0%';
  }, null, { timeout: 8000 }).catch(() => {});
  await page.waitForFunction(() => {
    const svg = document.querySelector('#project-rays');
    return svg && getComputedStyle(svg).display !== 'none'
      && (window.__atlas.projectRays?.routes?.length || 0) >= 8;
  }, null, { timeout: 9000 }).catch(() => {});

  const boot = await page.evaluate(() => ({
    title: document.title,
    brand: document.querySelector('.brand')?.getAttribute('aria-label'),
    brandImg: document.querySelector('.brand-mark img')?.getAttribute('src'),
    favicon: document.querySelector('link[rel="icon"]')?.getAttribute('href'),
    projects: window.__atlas.projectsUI.projects.length,
    source: window.__atlas.projectsUI.source,
    cards: document.querySelectorAll('.project-card').length,
    dots: document.querySelectorAll('.project-dot').length,
    sats: document.querySelectorAll('.project-sat').length,
    orbitOn: !document.body.classList.contains('no-orbit'),
    active: window.__atlas.projectsUI.activeProject?.id,
    total: document.querySelector('#visit-total')?.textContent,
    regionCount: document.querySelector('#visit-regions')?.textContent,
    origin: document.querySelector('#visitor-origin-text')?.textContent,
    panel: (() => { const el = document.querySelector('#project-panel'); const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, display: getComputedStyle(el).display }; })(),
    globe: (() => { const c = window.__orbitalGlobe.getGlobeCircle(); return { x: c.x, y: c.y, r: c.r }; })(),
    visitor: (() => { const el = document.querySelector('#visitor-panel'); const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, display: getComputedStyle(el).display }; })(),
    hero: (() => { const r = document.querySelector('#hero-dock').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom }; })(),
    heroTitle: (() => {
      const el = document.querySelector('#hero-title'); const r = el.getBoundingClientRect();
      return { text: el.textContent.replace(/\s+/g, ''), h: r.height, y: r.y, whiteSpace: getComputedStyle(el).whiteSpace, fontSize: parseFloat(getComputedStyle(el).fontSize) };
    })(),
    showcase: (() => { const r = document.querySelector('#project-showcase').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom }; })(),
    activeCard: (() => { const r = document.querySelector('.project-card.is-active').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom }; })(),
    bottomTop: Math.round(document.querySelector('.bottombar').getBoundingClientRect().top),
    state: (() => { const r = document.querySelector('#rotation-state').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right }; })(),
    controls: (() => { const r = document.querySelector('.bar-controls').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right }; })(),
    eyebrowCount: document.querySelectorAll('.hero-dock .eyebrow').length,
    showcaseHeadCount: document.querySelectorAll('.showcase-head').length,
    panelIndex: document.querySelector('.project-panel-index')?.textContent.replace(/\s+/g, ''),
    water: (() => {
      const pick = (id) => {
        const sat = document.querySelector(`.project-sat[data-project="${id}"]`);
        if (!sat) return null;
        return {
          water: sat.style.getPropertyValue('--water'),
          full: sat.classList.contains('is-full'),
          empty: sat.classList.contains('is-empty'),
          views: sat.querySelector('.sat-views')?.textContent || '',
        };
      };
      return { io011: pick('io011'), oss: pick('oss-workbench'), awesome: pick('awesome-dsh-plugin'), epic: pick('epic'), sttp: pick('sttp'), probak: pick('probak'), game: pick('gamedev-resources') };
    })(),
    activeSat: (() => {
      const ui = window.__atlas.projectsUI; const c = window.__orbitalGlobe.getGlobeCircle();
      const pos = ui.satPositions?.get(ui.activeProject?.id);
      if (!pos) return null;
      return { dx: pos.x - c.x, dy: pos.y - c.y, x: pos.x, y: pos.y, classProject: document.querySelector('.project-sat.is-active')?.dataset.project || null };
    })(),
    rays: (() => {
      const svg = document.querySelector('#project-rays');
      const paths = svg ? [...svg.querySelectorAll('.project-ray')] : [];
      const routes = window.__atlas.projectRays?.routes || [];
      return {
        count: paths.length,
        width: paths[0] ? parseFloat(getComputedStyle(paths[0]).strokeWidth) : 0,
        display: svg ? getComputedStyle(svg).display : 'none',
        hubs: [...new Set(routes.map((r) => r.hub))],
        projects: [...new Set(routes.map((r) => r.projectId))],
        pulses: svg ? svg.querySelectorAll('.project-ray-pulse').length : 0,
      };
    })(),
    scrollW: document.documentElement.scrollWidth,
    innerW: innerWidth,
    innerH: innerHeight,
  }));
  check('page title + brand switched to io011.com / 第三结点', boot.title.includes('第三结点') && boot.title.includes('io011.com') && boot.brand.includes('io011.com') && boot.brandImg === '/brand/io011-mark-180.png' && boot.favicon.includes('/brand/favicon-'));
  check('12 projects loaded from API (cards, dots, satellites)', boot.source === 'api' && boot.projects === 12 && boot.cards === 12 && boot.dots === 12 && boot.sats === 12);
  check('carousel starts on OSS Workbench with satellite orbit enabled', boot.active === 'oss-workbench' && boot.orbitOn);
  check('visitor HUD online after POST /visits', Number(boot.total) >= 1 && boot.regionCount === '1' && boot.origin.includes('上海'), `${boot.origin} · total=${boot.total}`);
  check('slogan module sits lower, clear of the globe and clear of the side controls', Math.abs((boot.hero.x + boot.hero.w / 2) - boot.innerW / 2) <= 2 && boot.hero.y >= boot.globe.y + boot.globe.r + 20 && boot.innerH - boot.hero.bottom <= 24 && boot.hero.x >= boot.state.right + 8 && boot.hero.x + boot.hero.w <= boot.controls.x - 8 && boot.state.x < boot.innerW * 0.2, `heroY=${boot.hero.y.toFixed(0)} globeBottom=${(boot.globe.y + boot.globe.r).toFixed(0)} heroGap=${(boot.innerH - boot.hero.bottom).toFixed(0)} stateRight=${boot.state.right.toFixed(0)} heroX=${boot.hero.x.toFixed(0)} controlsX=${boot.controls.x.toFixed(0)}`);
  check('slogan title is a single strong line at the bottom', boot.heroTitle.text.includes('把世界，连成一束光。') && boot.heroTitle.whiteSpace === 'nowrap' && boot.heroTitle.h <= boot.heroTitle.fontSize * 1.35 && boot.heroTitle.fontSize >= 40, JSON.stringify(boot.heroTitle));
  check('B1 slogan eyebrow and B2 project heading are removed', boot.eyebrowCount === 0 && boot.showcaseHeadCount === 0 && boot.panelIndex === '01/12', JSON.stringify({ eyebrow: boot.eyebrowCount, showcaseHead: boot.showcaseHeadCount, index: boot.panelIndex }));
  check('project card panel is back on the left, vertically centred, with the enlarged active card', Math.abs((boot.panel.y + boot.panel.h / 2) - boot.innerH / 2) <= 2 && boot.panel.x <= boot.innerW * 0.2 && boot.panel.display !== 'none' && boot.globe.x - boot.globe.r >= boot.panel.x + boot.panel.w + 8 && boot.activeCard.w >= 330 && boot.activeCard.h >= 155, JSON.stringify({ panel: boot.panel, card: boot.activeCard, globeLeft: boot.globe.x - boot.globe.r }));
  check('visitor HUD stays on the right and clear of the globe', boot.globe.x + boot.globe.r + 8 <= boot.visitor.x && boot.visitor.display !== 'none', `globeRight=${(boot.globe.x + boot.globe.r).toFixed(0)} visitorX=${boot.visitor.x.toFixed(0)}`);
  check('active satellite and card match, with the orbit focus in the lower half', boot.activeSat && boot.activeSat.dy > 0 && boot.activeSat.classProject === boot.active, JSON.stringify({ activeSat: boot.activeSat, globe: boot.globe }));
  check('city→project rays are thin and carry multiple visitor countries', boot.rays.count >= 8 && boot.rays.width > 0 && boot.rays.width <= 1.7 && boot.rays.display !== 'none' && boot.rays.pulses >= boot.rays.count * 2 && boot.rays.hubs.includes('shanghai') && boot.rays.hubs.includes('newyork') && boot.rays.hubs.length >= 6 && boot.rays.projects.includes('oss-workbench') && boot.rays.projects.includes('epic'), JSON.stringify(boot.rays));
  check('satellite water bubbles reflect project pageviews, capped at 1000', boot.water.io011?.water === '25.0%' && boot.water.oss?.water === '70.0%' && boot.water.awesome?.water === '100.0%' && boot.water.awesome?.full === true && boot.water.epic?.water === '100.0%' && boot.water.epic?.full === true && boot.water.sttp?.water === '48.0%' && boot.water.probak?.water === '9.0%' && boot.water.game?.water === '0.0%' && boot.water.game?.empty === true, JSON.stringify(boot.water));
  check('satellite tooltips carry the project view counts', boot.water.epic?.views.includes('浏览') && boot.water.epic?.views.includes('满') && boot.water.io011?.views.includes('250'), JSON.stringify({ epic: boot.water.epic?.views, io: boot.water.io011?.views }));
  check('no horizontal overflow at 1440×900', boot.scrollW <= boot.innerW);
  await page.screenshot({ path: path.join(root, 'shots', 'desktop-home.png') });

  // Visitor light beam + chip
  const visitInfo = await page.evaluate(() => ({
    beam: !!window.__orbitalGlobe.visitorBeam,
    region: window.__atlas.visitsUI.region,
    totals: window.__atlas.visitsUI.stats?.totals,
    uiTotal: document.querySelector('#visit-total')?.textContent,
  }));
  check('incoming visitor beam spawned at the region', visitInfo.beam && visitInfo.region?.city === '上海' && visitInfo.region?.source === 'timezone');
  const chipVisible = await page.waitForFunction(() => document.querySelector('#visit-chip')?.classList.contains('is-visible'), null, { timeout: 8000 }).then(() => true).catch(() => false);
  check('visit chip follows the beam and names the region', chipVisible && (await page.locator('#visit-chip-place').textContent()).includes('上海'));
  await page.screenshot({ path: path.join(root, 'shots', 'desktop-visit-beam.png') });

  // --- Globe hover / drag / zoom / toggle (same behaviour as v1) ------------
  const yawA = await page.evaluate(() => window.__orbitalGlobe.yaw);
  await page.waitForTimeout(1100);
  const yawB = await page.evaluate(() => window.__orbitalGlobe.yaw);
  check('auto rotation advances yaw', yawB > yawA + 0.004, `Δ=${(yawB - yawA).toFixed(4)}`);

  const pt = await freeGlobePoint(page);
  check('found free canvas point inside globe', !!pt, JSON.stringify(pt));
  await page.mouse.move(pt.x, pt.y);
  await page.waitForTimeout(500);
  const hover = await page.evaluate(() => ({
    hoverGlobe: window.__orbitalGlobe.hoverGlobe,
    state: document.querySelector('#rotation-state').dataset.state,
    cursor: getComputedStyle(document.querySelector('#globe-canvas')).cursor,
  }));
  check('hover pauses the globe immediately', hover.hoverGlobe && hover.state === 'paused' && hover.cursor === 'grab', JSON.stringify(hover));
  const yawC = await page.evaluate(() => window.__orbitalGlobe.yaw);
  await page.waitForTimeout(1100);
  const yawD = await page.evaluate(() => window.__orbitalGlobe.yaw);
  check('yaw fully frozen while hovered', Math.abs(yawD - yawC) < 1e-9);

  await page.mouse.move(8, 500);
  await page.waitForTimeout(500);
  const yawE = await page.evaluate(() => window.__orbitalGlobe.yaw);
  await page.waitForTimeout(1000);
  const yawF = await page.evaluate(() => window.__orbitalGlobe.yaw);
  check('leaving the globe resumes auto rotation', yawF > yawE + 0.004 && await page.evaluate(() => document.querySelector('#rotation-state').dataset.state === 'running'));

  // drag
  await page.mouse.move(pt.x, pt.y);
  await page.waitForTimeout(250);
  const beforeDrag = await page.evaluate(() => ({ yaw: window.__orbitalGlobe.yaw, pitch: window.__orbitalGlobe.pitch }));
  await page.mouse.down();
  await page.mouse.move(pt.x + 96, pt.y + 32, { steps: 6 });
  await page.waitForTimeout(180);
  const during = await page.evaluate(() => ({ dragging: window.__orbitalGlobe.dragging, state: document.querySelector('#rotation-state').dataset.state, cls: document.body.classList.contains('is-dragging') }));
  check('dragging state + cursor class active', during.dragging && during.cls && during.state === 'dragging');
  const rotated = await page.evaluate(() => ({ yaw: window.__orbitalGlobe.yaw, pitch: window.__orbitalGlobe.pitch }));
  check('drag rotates yaw & pitch', rotated.yaw - beforeDrag.yaw > 0.25 && rotated.pitch - beforeDrag.pitch > 0.08, `Δyaw=${(rotated.yaw - beforeDrag.yaw).toFixed(2)} Δpitch=${(rotated.pitch - beforeDrag.pitch).toFixed(2)}`);
  // Return over a free canvas point before releasing so the release lands on
  // the globe itself even when the larger drag orbit sweeps over a satellite.
  await page.mouse.move(pt.x, pt.y, { steps: 4 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(300);
  const afterDrag = await page.evaluate(() => ({ state: document.querySelector('#rotation-state').dataset.state, hover: window.__orbitalGlobe.hoverGlobe }));
  check('release over globe keeps it stopped (no inertia)', afterDrag.state === 'paused' && afterDrag.hover);
  const yawG = await page.evaluate(() => window.__orbitalGlobe.yaw);
  await page.waitForTimeout(800);
  check('no drift after release while still hovered', Math.abs((await page.evaluate(() => window.__orbitalGlobe.yaw)) - yawG) < 1e-9);
  await page.mouse.move(8, 500);
  await page.waitForTimeout(400);

  // wheel zoom
  await page.mouse.move(pt.x, pt.y);
  await page.waitForTimeout(250);
  const distA = await page.evaluate(() => window.__orbitalGlobe.view.tdist);
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(500);
  const distB = await page.evaluate(() => window.__orbitalGlobe.view.tdist);
  check('wheel up zooms in', distB < distA - 0.1, `${distA.toFixed(2)} → ${distB.toFixed(2)}`);
  await page.mouse.move(8, 500);
  await page.waitForTimeout(300);

  // rotation toggle
  await page.locator('#btn-rotate').click();
  await page.waitForTimeout(400);
  const pausedUi = await page.evaluate(() => ({ autoOn: window.__orbitalGlobe.autoOn, state: document.querySelector('#rotation-state').dataset.state, cls: document.querySelector('.bar-controls').classList.contains('is-paused') }));
  check('pause button pauses & updates UI', !pausedUi.autoOn && pausedUi.state === 'manual' && pausedUi.cls);
  await page.locator('#btn-rotate').click();
  await page.waitForTimeout(300);
  await page.locator('#btn-reset').click();
  await page.waitForTimeout(1500);
  const resetState = await page.evaluate(() => ({ autoOn: window.__orbitalGlobe.autoOn, zoom: window.__orbitalGlobe.zoomTarget, active: window.__orbitalGlobe.activeId }));
  check('reset restores auto + zoom + no layer', resetState.autoOn && resetState.zoom === 1 && resetState.active === null);

  // --- Carousel -------------------------------------------------------------
  // Auto-advance may have moved the carousel during the globe tests; reset it
  // (and keep the pointer away from the stage so hover doesn't pause it).
  await page.evaluate(() => window.__atlas.projectsUI.setActive(0, true));
  await page.waitForTimeout(300);
  const car = async () => page.evaluate(() => ({
    index: window.__atlas.projectsUI.activeIndex,
    project: window.__atlas.projectsUI.activeProject?.id,
    current: document.querySelector('#project-current').textContent,
    activeCard: document.querySelector('.project-card.is-active')?.dataset.project,
    prevCard: document.querySelector('.project-card.is-prev')?.dataset.project,
    nextCard: document.querySelector('.project-card.is-next')?.dataset.project,
    activeSat: document.querySelector('.project-sat.is-active')?.dataset.project,
  }));
  await page.locator('#project-next').click();
  await page.waitForTimeout(700);
  const c1 = await car();
  check('next arrow advances carousel (OSS Workbench → IO011)', c1.index === 1 && c1.project === 'io011' && c1.current === '02' && c1.activeCard === 'io011' && c1.prevCard === 'oss-workbench' && c1.nextCard === 'awesome-dsh-plugin' && c1.activeSat === 'io011', JSON.stringify(c1));
  await page.locator('#project-stage').focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(500);
  const c2 = await car();
  check('ArrowRight on carousel advances to Awesome DSH Plugin', c2.index === 2 && c2.project === 'awesome-dsh-plugin' && c2.current === '03');
  await page.locator('#project-prev').click();
  await page.waitForTimeout(500);
  check('prev arrow goes back to IO011', (await car()).project === 'io011');
  await page.locator('.project-dot').nth(5).click();
  await page.waitForTimeout(500);
  const c3 = await car();
  check('dot jump selects 6th project (EPIC)', c3.index === 5 && c3.project === 'epic' && c3.current === '06' && c3.activeCard === 'epic');
  // Simulated orbit rotation: one slot (~7s) moves the next satellite to the
  // bottom-centre focus, enlarges it and holds it there for one second.
  await page.mouse.move(8, 500);
  await page.waitForTimeout(350);
  const slotProbe = await page.evaluate(() => {
    document.activeElement?.blur();
    const ui = window.__atlas.projectsUI;
    ui._stageFocus = false;
    ui._stageHover = false;
    ui._updatePaused();
    ui.setActive(0, true);
    ui._manualActive = null;
    ui._orbitPause = 0;
    const circle = window.__orbitalGlobe.getGlobeCircle();
    ui.tick(7.2, { circle, orbitEnabled: true, externallyPaused: false });
    const pos = ui.satPositions.get(ui.activeProject?.id) || {};
    const after = {
      index: ui.activeIndex,
      project: ui.activeProject?.id,
      current: document.querySelector('#project-current').textContent,
      activeCard: document.querySelector('.project-card.is-active')?.dataset.project,
      activeSat: document.querySelector('.project-sat.is-active')?.dataset.project,
      slot: ui._orbitSlot,
      pause: ui._orbitPause,
      angle: ui.orbitAngle,
      pos: { x: pos.x, y: pos.y },
      circleX: circle.x,
      circleY: circle.y,
      ry: circle.r + 38,
    };
    ui.tick(0.4, { circle, orbitEnabled: true, externallyPaused: false });
    const held = {
      index: ui.activeIndex, project: ui.activeProject?.id, slot: ui._orbitSlot,
      pause: ui._orbitPause, angle: ui.orbitAngle,
      pos: { ...(ui.satPositions.get(ui.activeProject?.id) || {}) },
    };
    return { after, held };
  });
  await page.waitForTimeout(450);
  const c4 = await car();
  check('one orbit slot advances the designated project and the card after ~7s', c4.index === 1 && c4.project === 'io011' && c4.current === '02' && slotProbe.after.slot === 1 && slotProbe.after.activeCard === 'io011', JSON.stringify({ c4, after: slotProbe.after }));
  check('the designated satellite arrives at the bottom centre below the globe', Math.abs(slotProbe.after.pos.x - slotProbe.after.circleX) <= 2 && Math.abs(slotProbe.after.pos.y - (slotProbe.after.circleY + slotProbe.after.ry)) <= 2 && slotProbe.after.activeSat === 'io011', JSON.stringify(slotProbe.after));
  check('the orbit holds the bottom-centre project for one second before moving on', Math.abs(slotProbe.after.pause - 1) < 1e-6 && Math.abs(slotProbe.held.pause - 0.6) < 1e-6 && slotProbe.held.index === 1 && slotProbe.held.project === 'io011' && Math.abs(slotProbe.held.angle - slotProbe.after.angle) < 1e-9 && Math.abs(slotProbe.held.pos.x - slotProbe.after.pos.x) < 1e-9 && Math.abs(slotProbe.held.pos.y - slotProbe.after.pos.y) < 1e-9, JSON.stringify({ after: slotProbe.after, held: slotProbe.held }));
  const badgeScale = await page.evaluate(() => {
    const active = document.querySelector('.project-sat.is-active .sat-badge')?.getBoundingClientRect();
    const normal = document.querySelector('.project-sat:not(.is-active) .sat-badge')?.getBoundingClientRect();
    return active && normal ? { active: active.width, normal: normal.width } : null;
  });
  check('the focused satellite is enlarged while it pauses', !!badgeScale && badgeScale.active > badgeScale.normal * 1.15, JSON.stringify(badgeScale));

  // --- Satellite hover -------------------------------------------------------
  const hoveredId = await hoverSatellite(page, ['epic', 'io011', 'oss-workbench', 'jr-skills', 'probak', 'sttp']);
  check('a project satellite can be hovered', !!hoveredId, String(hoveredId));
  if (hoveredId) {
    const satState = await page.evaluate((id) => ({
      state: document.querySelector('#rotation-state').dataset.state,
      title: document.querySelector('#state-title').textContent,
      projectHover: window.__orbitalGlobe.projectHover,
      cardHover: document.querySelector(`.project-card[data-project="${id}"]`)?.classList.contains('is-orbit-hover'),
      activeNow: window.__atlas.projectsUI.activeProject?.id,
    }), hoveredId);
    check('satellite hover pauses the globe and shows its label', satState.state === 'project' && satState.projectHover && satState.title.includes('已锁定项目'), JSON.stringify(satState));
    check('hovering a satellite switches the project card to that project', satState.activeNow === hoveredId && satState.cardHover, JSON.stringify({ hoveredId, activeNow: satState.activeNow, cardHover: satState.cardHover }));
    const labelVis = await page.waitForFunction((id) => {
      const label = document.querySelector(`.project-sat[data-project="${id}"] .sat-label`);
      return Number(getComputedStyle(label).opacity) > 0.9;
    }, hoveredId, { timeout: 5000 }).then(() => true).catch(() => false);
    check('satellite tooltip fades in', labelVis);
    const yawH = await page.evaluate(() => window.__orbitalGlobe.yaw);
    await page.waitForTimeout(900);
    check('rotation stays frozen while a satellite is hovered', Math.abs((await page.evaluate(() => window.__orbitalGlobe.yaw)) - yawH) < 1e-9);
    await page.mouse.move(8, 500);
    await page.waitForFunction(() => {
      const ui = window.__atlas.projectsUI;
      return ui.hoveredId === null && ui.activeIndex === ui._orbitSlot && document.querySelector('#rotation-state').dataset.state !== 'project';
    }, null, { timeout: 8000 }).catch(() => {});
    const afterSat = await page.evaluate(() => {
      const ui = window.__atlas.projectsUI;
      const designated = ui._orbitSlot;
      return {
        state: document.querySelector('#rotation-state').dataset.state,
        projectHover: window.__orbitalGlobe.projectHover,
        hoveredId: ui.hoveredId,
        activeIndex: ui.activeIndex,
        designated,
        activeProject: ui.activeProject?.id,
        cardProject: document.querySelector('.project-card.is-active')?.dataset.project,
      };
    });
    check('leaving the satellite resumes rotation and restores the designated card', afterSat.state !== 'project' && !afterSat.projectHover && afterSat.hoveredId === null && afterSat.activeIndex === afterSat.designated && afterSat.cardProject === afterSat.activeProject, JSON.stringify(afterSat));
  }

  // --- City layer over the new home UI ---------------------------------------
  await page.locator('.marker[data-city="beijing"] .marker-label').click({ force: true });
  const focusOk = await page.waitForFunction(() => {
    const g = window.__orbitalGlobe;
    if (g.activeId !== 'beijing') return false;
    const p = g.projectCities().find((c) => c.id === 'beijing');
    const c = g.getGlobeCircle();
    return Math.abs(p.x - c.x) < 45 && Math.abs(p.y - c.y) < 70;
  }, null, { timeout: 16000 }).then(() => true).catch(() => false);
  await page.mouse.move(1150, 460);
  await page.waitForTimeout(800);
  const layer = await page.evaluate(() => {
    const g = window.__orbitalGlobe;
    const c = g.getGlobeCircle();
    const p = g.projectCities().find((x) => x.id === 'beijing');
    const el = document.querySelector('#city-layer');
    const s = el.querySelector('.layer-scroll');
    const cs = (sel) => getComputedStyle(document.querySelector(sel));
    return {
      open: el.classList.contains('is-open'), active: g.activeId,
      title: document.querySelector('#layer-city-name')?.textContent.replace(/\s+/g, ' ').trim(),
      city: { x: p.x, y: p.y }, center: { x: c.x, y: c.y },
      scroll: [s.scrollHeight, s.clientHeight],
      panelOpacity: cs('#project-panel').opacity, heroOpacity: cs('.hero').opacity,
      orbitOpacity: cs('#project-orbit').opacity, visitorOpacity: cs('#visitor-panel').opacity,
      satPointer: getComputedStyle(document.querySelector('.project-sat')).pointerEvents,
      noLabel: document.querySelector('.marker[data-city="beijing"]').classList.contains('no-label'),
    };
  });
  check('clicking Beijing opens LAYER 02 and centres the city', layer.open && layer.active === 'beijing' && focusOk && Math.abs(layer.city.x - layer.center.x) < 45 && Math.abs(layer.city.y - layer.center.y) < 70, `city=(${layer.city.x.toFixed(0)},${layer.city.y.toFixed(0)}) centre=(${layer.center.x.toFixed(0)},${layer.center.y.toFixed(0)})`);
  check('layer panel shows Beijing and fits 1440×900', layer.title === '北京 Beijing' && layer.scroll[0] <= layer.scroll[1] + 1, JSON.stringify(layer.scroll));
  check('project panel, slogan, satellites and visitor HUD yield to the city layer', Number(layer.panelOpacity) < 0.05 && Number(layer.heroOpacity) < 0.05 && Number(layer.orbitOpacity) < 0.05 && Number(layer.visitorOpacity) < 0.05 && layer.satPointer === 'none', JSON.stringify({ panel: layer.panelOpacity, hero: layer.heroOpacity, orbit: layer.orbitOpacity, visitor: layer.visitorOpacity }));
  await page.screenshot({ path: path.join(root, 'shots', 'desktop-layer.png') });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => {
    if (document.body.classList.contains('has-layer')) return false;
    const orbit = document.querySelector('#project-orbit');
    return Number(getComputedStyle(orbit).opacity) > 0.99;
  }, null, { timeout: 10000 }).catch(() => {});
  const afterClose = await page.evaluate(() => ({
    active: window.__orbitalGlobe.activeId, open: document.querySelector('#city-layer').classList.contains('is-open'),
    state: document.querySelector('#rotation-state').dataset.state, orbitOpacity: getComputedStyle(document.querySelector('#project-orbit')).opacity,
    satPointer: getComputedStyle(document.querySelector('.project-sat')).pointerEvents,
    hasLayer: document.body.classList.contains('has-layer'),
  }));
  check('Escape closes the layer and restores the project orbit', afterClose.active === null && !afterClose.open && !afterClose.hasLayer && afterClose.orbitOpacity === '1' && afterClose.satPointer === 'auto', JSON.stringify(afterClose));
  await page.mouse.move(8, 500);
  await page.waitForTimeout(400);

  // Link wiring checks. Real popup events are flaky in headless Chromium, so
  // we verify the anchors and that our handlers never cancel an active link.
  await page.evaluate(() => {
    const ui = window.__atlas.projectsUI;
    ui.reducedMotion = true; // freeze orbit rotation while probing links
    ui.setActive(0, true);
  });
  await page.waitForTimeout(400);
  const wiring = await page.evaluate(async () => {
    const probeClick = (action) => new Promise((resolve) => {
      const onDoc = (e) => {
        document.removeEventListener('click', onDoc);
        const preventedByApp = e.defaultPrevented;
        e.preventDefault(); // block the actual navigation / popup for this probe
        resolve(preventedByApp);
      };
      document.addEventListener('click', onDoc);
      action();
    });
    const card = document.querySelector('.project-card.is-active');
    const cardPrevented = await probeClick(() => card.click());
    await new Promise((r) => setTimeout(r, 60));
    const sat = document.querySelector('.project-sat[data-project="io011"]');
    const satPrevented = await probeClick(() => sat.click());
    return {
      cardPrevented, satPrevented,
      cardHref: card.href, cardTarget: card.target, cardRel: card.rel,
      satHref: sat.href, satTarget: sat.target, satRel: sat.rel,
    };
  });
  check('active card is a direct target=_blank link, not blocked by the app', !wiring.cardPrevented && wiring.cardHref === 'https://github.com/zhing99-hash/oss-workbench' && wiring.cardTarget === '_blank' && wiring.cardRel.includes('noopener'), JSON.stringify(wiring));
  check('satellite is a direct target=_blank link, not blocked by the app', !wiring.satPrevented && wiring.satHref.startsWith('https://io011.com') && wiring.satTarget === '_blank' && wiring.satRel.includes('noopener'), JSON.stringify(wiring));
  await context.close();
}

// ===========================================================================
// 2. Project push API reflected in the UI (fresh context, same test server)
// ===========================================================================
{
  const { context, page } = await openContext({ width: 1440, height: 900 });
  const created = await api('PUT', '/api/v1/projects/test-card', {
    body: {
      name: 'Test Card · 演示项目', tagline: '通过推送接口写入的临时项目', url: 'https://example.com/test-card',
      tags: ['API', 'Demo'], accent: '#ff5fa2', order: -5,
    },
  });
  check('push API creates a project (201)', created.status === 201 && created.json.project.id === 'test-card');
  await loadApp(page, { waitVisits: false });
  const pushed = await page.evaluate(() => ({
    count: window.__atlas.projectsUI.projects.length,
    active: window.__atlas.projectsUI.activeProject?.id,
    name: document.querySelector('.project-card.is-active .project-name')?.textContent,
    tagline: document.querySelector('.project-card.is-active .project-tagline')?.textContent,
    href: document.querySelector('.project-card.is-active')?.href,
    hasIconImage: document.querySelector('.project-card.is-active .project-icon')?.classList.contains('has-image'),
    cardCount: document.querySelectorAll('.project-card').length,
  }));
  check('pushed project appears first on reload with pushed fields', pushed.count === 13 && pushed.active === 'test-card' && pushed.name === 'Test Card · 演示项目' && pushed.href === 'https://example.com/test-card' && !pushed.hasIconImage, JSON.stringify(pushed));
  await page.screenshot({ path: path.join(root, 'shots', 'desktop-project-pushed.png') });

  const patched = await api('PATCH', '/api/v1/projects/test-card', { body: { hidden: true } });
  check('PATCH hidden hides the pushed project', patched.status === 200);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready'), null, { timeout: 35000 });
  const hidden = await page.evaluate(() => ({ count: window.__atlas.projectsUI.projects.length, hasTest: window.__atlas.projectsUI.projects.some((p) => p.id === 'test-card') }));
  check('hidden project no longer reaches the page', hidden.count === 12 && !hidden.hasTest, JSON.stringify(hidden));
  const deleted = await api('DELETE', '/api/v1/projects/test-card');
  check('DELETE removes the standalone test project', deleted.status === 200 && deleted.json.deleted === true);
  await context.close();
}

// ===========================================================================
// 3. Static fallback when the API is unreachable (e.g. GitHub Pages)
// ===========================================================================
{
  const { context, page } = await openContext({ width: 1440, height: 900 });
  await page.route('**/api/v1/**', (route) => route.abort());
  const errsBefore = pageErrors.length;
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready'), null, { timeout: 35000 });
  await page.waitForTimeout(1200);
  const offline = await page.evaluate(() => ({
    projects: window.__atlas.projectsUI.projects.length,
    source: window.__atlas.projectsUI.source,
    cards: document.querySelectorAll('.project-card').length,
    orbit: !document.body.classList.contains('no-orbit'),
    visitsOffline: document.body.classList.contains('visits-offline'),
    panelVisibility: getComputedStyle(document.querySelector('#visitor-panel')).visibility,
    miniHidden: document.querySelector('#visitor-mini').hidden,
    total: document.querySelector('#visit-total')?.textContent,
    showcaseVisible: getComputedStyle(document.querySelector('#project-showcase')).display !== 'none',
  }));
  check('API down → static project snapshot fallback still shows 12 projects', offline.projects === 12 && offline.source === 'static' && offline.cards === 12 && offline.orbit && offline.showcaseVisible, JSON.stringify(offline));
  check('visitor HUD hides gracefully when visits API is unreachable', offline.visitsOffline && offline.panelVisibility === 'hidden' && offline.miniHidden === true);
  check('static fallback produces no page errors', pageErrors.length === errsBefore, JSON.stringify(pageErrors.slice(errsBefore)));
  await context.close();
}

// ===========================================================================
// 4. Mobile 390x844 (touch): stacked layout, swipe, bottom sheet
// ===========================================================================
{
  const { context, page } = await openContext({ width: 390, height: 844 }, { hasTouch: true, isMobile: true });
  await loadApp(page);
  const m = await page.evaluate(() => {
    const r = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom) }; };
    const g = window.__orbitalGlobe; const c = g.getGlobeCircle();
    return {
      projects: window.__atlas.projectsUI.projects.length,
      rail: r('#project-panel'), showcase: r('#project-showcase'), stage: r('#project-stage'),
      globe: { x: Math.round(c.x), y: Math.round(c.y), r: Math.round(c.r) },
      noOrbit: document.body.classList.contains('no-orbit'),
      orbitOpacity: getComputedStyle(document.querySelector('#project-orbit')).opacity,
      mini: { hidden: document.querySelector('#visitor-mini').hidden, text: document.querySelector('#visitor-mini').textContent.replace(/\s+/g, ' ').trim() },
      panelDisplay: getComputedStyle(document.querySelector('#visitor-panel')).display,
      copyDisplay: getComputedStyle(document.querySelector('.hero-copy')).display,
      statsDisplay: getComputedStyle(document.querySelector('.hero-stats')).display,
      hero: r('#hero-dock'),
      heroTitle: { whiteSpace: getComputedStyle(document.querySelector('#hero-title')).whiteSpace, fontSize: parseFloat(getComputedStyle(document.querySelector('#hero-title')).fontSize) },
      scrollW: document.documentElement.scrollWidth, innerW: innerWidth, innerH: innerHeight,
      bottomTop: Math.round(document.querySelector('.bottombar').getBoundingClientRect().top),
    };
  });
  check('mobile: 12 projects, orbit satellites off, visitor mini visible', m.projects === 12 && m.noOrbit && Number(m.orbitOpacity) === 0 && !m.mini.hidden && m.mini.text.includes('累计') && m.panelDisplay === 'none');
  check('mobile: hero compact, project panel sits above the globe', m.copyDisplay === 'none' && m.statsDisplay === 'none' && m.rail.bottom + 4 <= m.globe.y - m.globe.r && m.rail.bottom < m.bottomTop, `panelBottom=${m.rail.bottom} globeTop=${m.globe.y - m.globe.r}`);
  check('mobile: slogan is docked bottom-center below the globe, above the bottom bar', Math.abs((m.hero.x + m.hero.w / 2) - m.innerW / 2) <= 2 && m.heroTitle.whiteSpace === 'nowrap' && m.globe.y + m.globe.r <= m.hero.y + 1 && m.hero.bottom <= m.bottomTop - 4, JSON.stringify({ hero: m.hero, globeBottom: m.globe.y + m.globe.r, barTop: m.bottomTop }));
  check('mobile: no horizontal overflow', m.scrollW <= m.innerW);
  await page.waitForTimeout(6500);
  await page.screenshot({ path: path.join(root, 'shots', 'mobile-home.png') });

  // Swipe the active card to the left → next project, without opening a link.
  await page.evaluate(() => {
    const ui = window.__atlas.projectsUI;
    ui._autoTimer = 0;
    ui.setActive(0, true);
  });
  const beforeSwipe = await page.evaluate(() => window.__atlas.projectsUI.activeProject?.id);
  const stage = await page.locator('#project-stage').boundingBox();
  await page.mouse.move(stage.x + stage.width / 2 + 70, stage.y + stage.height / 2);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width / 2 - 80, stage.y + stage.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  const afterSwipe = await page.evaluate(() => window.__atlas.projectsUI.activeProject?.id);
  check('mobile: horizontal swipe on cards advances the carousel', beforeSwipe === 'oss-workbench' && afterSwipe === 'io011', `${beforeSwipe} → ${afterSwipe}`);

  // Open city sheet
  await page.locator('.marker[data-city="beijing"] .marker-label').click({ force: true });
  const focusOk = await page.waitForFunction(() => {
    const g = window.__orbitalGlobe;
    if (g.activeId !== 'beijing') return false;
    const p = g.projectCities().find((c) => c.id === 'beijing');
    const sheetTop = document.querySelector('#city-layer').getBoundingClientRect().top;
    return Number.isFinite(sheetTop) && sheetTop - p.y > 30;
  }, null, { timeout: 16000 }).then(() => true).catch(() => false);
  await page.waitForTimeout(700);
  const sheet = await page.evaluate(() => {
    const el = document.querySelector('#city-layer'); const r = el.getBoundingClientRect(); const s = el.querySelector('.layer-scroll');
    const g = window.__orbitalGlobe; const p = g.projectCities().find((c) => c.id === 'beijing');
    return {
      open: el.classList.contains('is-open'), rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      title: document.querySelector('#layer-city-name')?.textContent.replace(/\s+/g, ' ').trim(),
      scroll: [s.scrollHeight, s.clientHeight], city: { x: Math.round(p.x), y: Math.round(p.y) },
      footerOpacity: getComputedStyle(document.querySelector('.bottombar')).opacity,
      panelOpacity: getComputedStyle(document.querySelector('#project-panel')).opacity,
      heroOpacity: getComputedStyle(document.querySelector('#hero-dock')).opacity,
    };
  });
  check('mobile: city sheet opens with Beijing and fits 390×844', sheet.open && sheet.title === '北京 Beijing' && sheet.rect.x === 10 && sheet.rect.w === 370 && sheet.scroll[1] > 300, JSON.stringify(sheet.rect));
  check('mobile: focused city stays above the sheet', focusOk && sheet.city.y < sheet.rect.y - 25, `cityY=${sheet.city.y} sheetTop=${sheet.rect.y}`);
  check('mobile: bottom bar, project panel and slogan hide behind the sheet', Number(sheet.footerOpacity) < 0.05 && Number(sheet.panelOpacity) < 0.05 && Number(sheet.heroOpacity) < 0.05);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(root, 'shots', 'mobile-layer.png') });
  await page.evaluate(() => { const s = document.querySelector('.layer-scroll'); s.scrollTop = s.scrollHeight; });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(root, 'shots', 'mobile-layer-links.png') });
  await page.locator('#layer-close').click({ force: true });
  await page.waitForTimeout(700);
  const closed = await page.evaluate(() => ({ active: window.__orbitalGlobe.activeId, open: document.querySelector('#city-layer').classList.contains('is-open') }));
  check('mobile: close button dismisses the sheet', closed.active === null && !closed.open);
  await context.close();
}

// ===========================================================================
// 5. Small phone 375x667 + tablet 768x1024
// ===========================================================================
{
  const { context, page } = await openContext({ width: 375, height: 667 }, { hasTouch: true, isMobile: true });
  await loadApp(page, { waitVisits: true });
  await page.waitForTimeout(6500);
  const small = await page.evaluate(() => {
    const r = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom) }; };
    const c = window.__orbitalGlobe.getGlobeCircle();
    return {
      rail: r('#project-panel'), globe: { x: Math.round(c.x), y: Math.round(c.y), r: Math.round(c.r) }, bottomTop: Math.round(document.querySelector('.bottombar').getBoundingClientRect().top),
      hero: r('#hero-dock'),
      scrollW: document.documentElement.scrollWidth, innerW: innerWidth,
      mini: !document.querySelector('#visitor-mini').hidden,
    };
  });
  check('small phone: layout fits (project panel above globe, globe above bottom bar)', small.rail.bottom + 4 <= small.globe.y - small.globe.r && small.globe.y + small.globe.r <= small.bottomTop + 6 && small.scrollW <= small.innerW && small.mini, JSON.stringify(small));
  check('small phone: slogan fits between the globe and the bottom bar', Math.abs((small.hero.x + small.hero.w / 2) - small.innerW / 2) <= 2 && small.globe.y + small.globe.r <= small.hero.y + 1 && small.hero.bottom <= small.bottomTop - 4, JSON.stringify({ hero: small.hero, globeBottom: small.globe.y + small.globe.r, barTop: small.bottomTop }));
  await page.screenshot({ path: path.join(root, 'shots', 'mobile-small-home.png') });
  await page.locator('.marker[data-city="beijing"] .marker-label').click({ force: true });
  await page.waitForTimeout(5500);
  const smallSheet = await page.evaluate(() => {
    const el = document.querySelector('#city-layer'); const r = el.getBoundingClientRect();
    const p = window.__orbitalGlobe.projectCities().find((c) => c.id === 'beijing');
    return { open: el.classList.contains('is-open'), top: Math.round(r.top), w: Math.round(r.width), cityY: Math.round(p.y) };
  });
  check('small phone: focused city remains visible above the sheet', smallSheet.open && smallSheet.w === 355 && smallSheet.cityY < smallSheet.top - 15, JSON.stringify(smallSheet));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(root, 'shots', 'mobile-small-layer.png') });
  await context.close();
}
{
  const { context, page } = await openContext({ width: 768, height: 1024 }, { hasTouch: true, isMobile: true });
  await loadApp(page);
  await page.waitForTimeout(6500);
  const tablet = await page.evaluate(() => {
    const r = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom) }; };
    const c = window.__orbitalGlobe.getGlobeCircle();
    return {
      rail: r('#project-panel'), stage: r('#project-stage'), activeCard: r('.project-card.is-active'),
      globe: { x: Math.round(c.x), y: Math.round(c.y), r: Math.round(c.r) },
      noOrbit: document.body.classList.contains('no-orbit'), mini: !document.querySelector('#visitor-mini').hidden,
      statsDisplay: getComputedStyle(document.querySelector('.hero-stats')).display,
      hero: r('#hero-dock'), bottomTop: Math.round(document.querySelector('.bottombar').getBoundingClientRect().top),
      scrollW: document.documentElement.scrollWidth, innerW: innerWidth,
    };
  });
  check('tablet: stacked project panel with stats, wide card and mini visitor bar', tablet.noOrbit && tablet.mini && tablet.statsDisplay === 'flex' && tablet.scrollW <= tablet.innerW && tablet.activeCard.w >= 440 && tablet.activeCard.w <= 500, JSON.stringify(tablet));
  check('tablet: project panel and globe do not overlap', tablet.rail.bottom + 4 <= tablet.globe.y - tablet.globe.r + 10 && tablet.globe.y + tablet.globe.r < 1000, `panelBottom=${tablet.rail.bottom} globeTop=${tablet.globe.y - tablet.globe.r}`);
  check('tablet: slogan with stats sits bottom-center between the globe and controls', Math.abs((tablet.hero.x + tablet.hero.w / 2) - tablet.innerW / 2) <= 2 && tablet.globe.y + tablet.globe.r <= tablet.hero.y + 1 && tablet.hero.bottom <= tablet.bottomTop - 4, JSON.stringify({ hero: tablet.hero, globeBottom: tablet.globe.y + tablet.globe.r, barTop: tablet.bottomTop }));
  await page.screenshot({ path: path.join(root, 'shots', 'tablet-home.png') });
  await page.locator('.marker[data-city="beijing"] .marker-label').click({ force: true });
  await page.waitForTimeout(5500);
  const tabletSheet = await page.evaluate(() => {
    const el = document.querySelector('#city-layer'); const r = el.getBoundingClientRect();
    const p = window.__orbitalGlobe.projectCities().find((c) => c.id === 'beijing');
    return { open: el.classList.contains('is-open'), x: Math.round(r.x), w: Math.round(r.width), top: Math.round(r.top), cityY: Math.round(p.y) };
  });
  check('tablet: sheet is centred (560px) and leaves the focused city visible', tabletSheet.open && tabletSheet.w === 560 && tabletSheet.x === 104 && tabletSheet.cityY < tabletSheet.top - 20, JSON.stringify(tabletSheet));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(root, 'shots', 'tablet-layer.png') });
  await context.close();
}

// ===========================================================================
// 6. Desktop responsiveness: other viewports
// ===========================================================================
for (const [w, h] of [[1920, 1080], [1280, 720], [1366, 768], [1024, 768]]) {
  const { context, page } = await openContext({ width: w, height: h });
  await loadApp(page, { waitVisits: true });
  await page.waitForTimeout(6500);
  const vp = await page.evaluate(() => {
    const r = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom), display: getComputedStyle(document.querySelector(sel)).display }; };
    const c = window.__orbitalGlobe.getGlobeCircle();
    const panel = r('#visitor-panel');
    const project = r('#project-panel');
    const hero = r('#hero-dock');
    const state = r('#rotation-state');
    const controls = r('.bar-controls');
    return {
      project, hero, state, controls, globe: { x: Math.round(c.x), y: Math.round(c.y), r: Math.round(c.r) }, panel,
      bottomTop: Math.round(document.querySelector('.bottombar').getBoundingClientRect().top),
      orbit: !document.body.classList.contains('no-orbit'),
      scrollW: document.documentElement.scrollWidth, innerW: innerWidth, innerH: innerHeight,
      cards: document.querySelectorAll('.project-card').length,
    };
  });
  const panelShown = vp.panel.display !== 'none';
  check(`${w}×${h}: project panel is centred on the left, clear of the globe`, vp.scrollW <= vp.innerW && vp.cards === 12 && Math.abs((vp.project.y + vp.project.h / 2) - vp.innerH / 2) <= 2 && vp.project.x >= 0 && vp.globe.x - vp.globe.r >= vp.project.x + vp.project.w + 4, JSON.stringify({ project: vp.project, globeLeft: vp.globe.x - vp.globe.r, orbit: vp.orbit }));
  check(`${w}×${h}: visitor HUD stays on the right side when it is shown`, !panelShown || vp.globe.x + vp.globe.r + 6 <= vp.panel.x, JSON.stringify({ globeRight: vp.globe.x + vp.globe.r, visitorX: vp.panel.x, panelShown }));
  check(`${w}×${h}: slogan sits low, below the globe, clear of the side controls`, Math.abs((vp.hero.x + vp.hero.w / 2) - vp.innerW / 2) <= 2 && vp.hero.y >= vp.globe.y + vp.globe.r + 12 && vp.innerH - vp.hero.bottom <= 24 && vp.hero.x >= vp.state.x + vp.state.w + 8 && vp.hero.x + vp.hero.w <= vp.controls.x - 8, JSON.stringify({ heroTop: vp.hero.y, heroGap: vp.innerH - vp.hero.bottom, globeBottom: vp.globe.y + vp.globe.r, stateRight: vp.state.x + vp.state.w, heroX: vp.hero.x, controlsX: vp.controls.x }));
  await page.screenshot({ path: path.join(root, 'shots', `desktop-${w}x${h}.png`) });
  await context.close();
}

console.log('\nCONSOLE_ERRORS', JSON.stringify(consoleErrors.slice(0, 8)));
console.log('PAGE_ERRORS', JSON.stringify(pageErrors));
console.log(`\nSUMMARY ${results.length - failed}/${results.length} passed`);

await browser.close();
await app.close();
try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
process.exit(failed ? 1 : 0);
