// Final screenshot capture for io011.com · 城市光链.
// Each viewport gets a fresh temp server + data dir (deterministic visit count
// of 1, timezone-based region) so screenshots are reproducible.
// Usage: node scripts/capture.mjs

import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAtlasServer } from '../server/app.mjs';
import { seedProjectVisits, seedSampleContents } from './fixtures.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const shots = path.join(root, 'shots');
fs.mkdirSync(shots, { recursive: true });
const out = (name) => path.join(shots, name);

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--hide-scrollbars'],
});

const pageErrors = [];

async function withFreshApp(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-capture-'));
  const app = createAtlasServer({
    root,
    config: {
      port: 0, dataDir, pushToken: '', geoProvider: 'timezone', githubSyncMinutes: 0, hashSalt: 'capture-salt',
    },
  });
  const { url } = await app.listen();
  // Deterministic pageviews (varied visitor countries for city→project rays)
  // plus example pushed content for the screenshots.
  seedProjectVisits(app, { batch: 'capture' });
  seedSampleContents(app);
  try {
    return await fn(url);
  } finally {
    await app.close();
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

async function openPage(base, viewport, extra = {}) {
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 1, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', ...extra,
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready'), null, { timeout: 35000 });
  await page.waitForFunction(() => (window.__atlas?.projectsUI?.projects?.length ?? 0) > 0, null, { timeout: 15000 });
  await page.waitForFunction(() => window.__atlas?.visitsUI?.available === true, null, { timeout: 12000 }).catch(() => {});
  await page.waitForFunction(() => {
    const sat = document.querySelector('.project-sat[data-project="oss-workbench"]');
    return sat && sat.style.getPropertyValue('--water') === '70.0%';
  }, null, { timeout: 9000 }).catch(() => {});
  await page.waitForFunction(() => {
    const c = document.querySelector('#project-content');
    return c && !c.hidden && c.querySelector('.pc-chart svg, .pc-stat');
  }, null, { timeout: 9000 }).catch(() => {});
  await page.waitForFunction(() => {
    const svg = document.querySelector('#project-rays');
    return svg && getComputedStyle(svg).display !== 'none' && (window.__atlas?.projectRays?.routes?.length || 0) >= 8;
  }, null, { timeout: 9000 }).catch(() => {});
  await page.waitForTimeout(700);
  // Freeze carousel auto-advance / satellite orbit for deterministic shots.
  await page.evaluate(() => {
    if (window.__atlas?.projectsUI) window.__atlas.projectsUI.reducedMotion = true;
    window.__atlas?.projectsUI?.setActive(0, true);
  });
  await page.waitForTimeout(250);
  return { context, page };
}

/** Remove the transient visitor beam/chip for clean secondary screenshots. */
async function settle(page) {
  await page.evaluate(() => {
    document.querySelector('#visit-chip')?.classList.remove('is-visible');
    window.__orbitalGlobe?.clearVisitorBeam();
  });
  await page.waitForTimeout(350);
}

async function clickBeijing(page) {
  await page.locator('.marker[data-city="beijing"] .marker-label').click({ force: true });
  await page.waitForFunction(() => {
    const g = window.__orbitalGlobe;
    if (g.activeId !== 'beijing') return false;
    const p = g.projectCities().find((c) => c.id === 'beijing');
    const c = g.getGlobeCircle();
    return Math.abs(p.x - c.x) < 30 && Math.abs(p.y - c.y) < 45;
  }, null, { timeout: 16000 }).catch(() => {});
  await page.waitForTimeout(500);
}

// ---------------------------------------------------------------------------
// 1440x900 hero flow: visit beam → home → satellite hover → city layer → NY
// ---------------------------------------------------------------------------
await withFreshApp(async (base) => {
  const { context, page } = await openPage(base, { width: 1440, height: 900 });
  const chipShown = await page.waitForFunction(() => document.querySelector('#visit-chip')?.classList.contains('is-visible'), null, { timeout: 9000 }).then(() => true).catch(() => false);
  if (chipShown) {
    await page.waitForTimeout(700);
    await page.screenshot({ path: out('desktop-visit-beam.png') });
  }
  // Wait for the natural end of the beam animation (slow under SwiftShader).
  await page.waitForFunction(() => {
    const chip = document.querySelector('#visit-chip');
    return window.__orbitalGlobe?.visitorBeam === null && !chip?.classList.contains('is-visible');
  }, null, { timeout: 35000 }).catch(() => settle(page));
  await page.waitForTimeout(500);
  await page.screenshot({ path: out('desktop-home.png') });

  // Satellite hover (pick a satellite and hover at its current position).
  for (const id of ['io011', 'epic', 'oss-workbench', 'jr-skills']) {
    const box = await page.locator(`.project-sat[data-project="${id}"]`).boundingBox();
    if (!box) continue;
    await page.mouse.move(box.x + 18, box.y + 18);
    await page.waitForTimeout(800);
    if (await page.evaluate(() => window.__atlas.projectsUI.hoveredId)) {
      await page.waitForFunction((satId) => Number(getComputedStyle(document.querySelector(`.project-sat[data-project="${satId}"] .sat-label`)).opacity) > 0.9, id, { timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(650);
      await page.screenshot({ path: out('desktop-satellite-hover.png') });
      break;
    }
  }
  await page.mouse.move(8, 500);
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__atlas.projectsUI.setActive(0, true));
  await page.waitForTimeout(500);

  // Carousel: move to IO011 and capture the project card state.
  await page.evaluate(() => window.__atlas.projectsUI.setActive(1, true));
  await page.waitForFunction(() => document.querySelector('#project-content .pc-title')?.textContent.includes('城市光链 · 运行状态'), null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(900);
  await page.screenshot({ path: out('desktop-project-io011.png') });
  await page.evaluate(() => window.__atlas.projectsUI.setActive(0, true));
  await page.waitForTimeout(600);

  await clickBeijing(page);
  await page.mouse.move(1150, 460);
  await page.waitForTimeout(500);
  await page.screenshot({ path: out('desktop-layer.png') });
  await page.locator('.link-row[data-goto="newyork"]').click();
  await page.waitForFunction(() => {
    const g = window.__orbitalGlobe;
    if (g.activeId !== 'newyork') return false;
    const p = g.projectCities().find((c) => c.id === 'newyork');
    const c = g.getGlobeCircle();
    return Math.abs(p.x - c.x) < 30 && Math.abs(p.y - c.y) < 45;
  }, null, { timeout: 16000 }).catch(() => {});
  await page.waitForTimeout(700);
  await page.screenshot({ path: out('desktop-layer-ny.png') });
  await context.close();
});

// ---------------------------------------------------------------------------
// Other desktop sizes: home + layer
// ---------------------------------------------------------------------------
for (const [w, h] of [[1920, 1080], [1366, 768], [1280, 720], [1024, 768]]) {
  await withFreshApp(async (base) => {
    const { context, page } = await openPage(base, { width: w, height: h });
    await settle(page);
    await page.screenshot({ path: out(`desktop-${w}x${h}.png`) });
    await page.locator('.marker[data-city="beijing"] .marker-label').click({ force: true });
    await page.waitForFunction(() => {
      const g = window.__orbitalGlobe;
      if (g.activeId !== 'beijing') return false;
      const p = g.projectCities().find((c) => c.id === 'beijing');
      const c = g.getGlobeCircle();
      return Math.abs(p.x - c.x) < 30 && Math.abs(p.y - c.y) < 45;
    }, null, { timeout: 16000 }).catch(() => {});
    await page.waitForTimeout(600);
    await page.screenshot({ path: out(`desktop-${w}x${h}-layer.png`) });
    await context.close();
  });
  console.log(`captured desktop ${w}x${h}`);
}

// ---------------------------------------------------------------------------
// Mobile 390x844
// ---------------------------------------------------------------------------
await withFreshApp(async (base) => {
  const { context, page } = await openPage(base, { width: 390, height: 844 }, { hasTouch: true, isMobile: true });
  await settle(page);
  await page.screenshot({ path: out('mobile-home.png') });
  await page.locator('.marker[data-city="beijing"] .marker-label').click({ force: true });
  await page.waitForFunction(() => {
    const g = window.__orbitalGlobe;
    if (g.activeId !== 'beijing') return false;
    const p = g.projectCities().find((c) => c.id === 'beijing');
    const top = document.querySelector('#city-layer').getBoundingClientRect().top;
    return top - p.y > 30;
  }, null, { timeout: 16000 }).catch(() => {});
  await page.waitForTimeout(600);
  await page.screenshot({ path: out('mobile-layer.png') });
  await page.evaluate(() => { const s = document.querySelector('.layer-scroll'); s.scrollTop = s.scrollHeight; });
  await page.waitForTimeout(400);
  await page.screenshot({ path: out('mobile-layer-links.png') });
  await context.close();
});
console.log('captured mobile 390x844');

// ---------------------------------------------------------------------------
// Small phone 375x667 + tablet 768x1024
// ---------------------------------------------------------------------------
await withFreshApp(async (base) => {
  const { context, page } = await openPage(base, { width: 375, height: 667 }, { hasTouch: true, isMobile: true });
  await settle(page);
  await page.screenshot({ path: out('mobile-small-home.png') });
  await page.locator('.marker[data-city="beijing"] .marker-label').click({ force: true });
  await page.waitForFunction(() => {
    const g = window.__orbitalGlobe;
    if (g.activeId !== 'beijing') return false;
    const p = g.projectCities().find((c) => c.id === 'beijing');
    const top = document.querySelector('#city-layer').getBoundingClientRect().top;
    return top - p.y > 30;
  }, null, { timeout: 16000 }).catch(() => {});
  await page.waitForTimeout(600);
  await page.screenshot({ path: out('mobile-small-layer.png') });
  await context.close();
});
console.log('captured small phone 375x667');

await withFreshApp(async (base) => {
  const { context, page } = await openPage(base, { width: 768, height: 1024 }, { hasTouch: true, isMobile: true });
  await settle(page);
  await page.screenshot({ path: out('tablet-home.png') });
  await page.locator('.marker[data-city="beijing"] .marker-label').click({ force: true });
  await page.waitForFunction(() => {
    const g = window.__orbitalGlobe;
    if (g.activeId !== 'beijing') return false;
    const p = g.projectCities().find((c) => c.id === 'beijing');
    const top = document.querySelector('#city-layer').getBoundingClientRect().top;
    return top - p.y > 30;
  }, null, { timeout: 16000 }).catch(() => {});
  await page.waitForTimeout(600);
  await page.screenshot({ path: out('tablet-layer.png') });
  await context.close();
});
console.log('captured tablet 768x1024');

console.log('PAGE_ERRORS', JSON.stringify(pageErrors));
await browser.close();
