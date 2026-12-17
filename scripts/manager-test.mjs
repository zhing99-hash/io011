// Browser regression for the token-gated Project Manager (add / edit / upload icon /
// hide / restore / delete) plus its mobile layout.
// Usage: node scripts/manager-test.mjs

import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAtlasServer } from '../server/app.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const TOKEN = 'manager-test-token-123';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-manager-test-'));
fs.mkdirSync(path.join(root, 'shots'), { recursive: true });

const app = createAtlasServer({
  root,
  config: {
    port: 0,
    dataDir,
    pushToken: TOKEN,
    geoProvider: 'timezone',
    githubSyncMinutes: 0,
    hashSalt: 'manager-test-salt',
    visitRateLimitPerHour: 300,
    pushRateLimitPerHour: 600,
  },
});
const { url: BASE } = await app.listen();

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
async function openPage(viewport, extra = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', ...extra });
  const page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/401 \(Unauthorized\)/.test(m.text())) pageErrors.push(`console: ${m.text()}`);
  });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.classList.contains('is-ready'), null, { timeout: 35000 });
  await page.waitForFunction(() => (window.__atlas?.projectsUI?.projects?.length ?? 0) > 0, null, { timeout: 15000 });
  await page.waitForTimeout(600);
  return { context, page };
}

async function api(pathname, options = {}) {
  const res = await fetch(`${BASE}${pathname}`, {
    method: options.method || 'GET',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.status, json };
}

async function login(page) {
  await page.locator('#btn-manage').click();
  await page.waitForFunction(() => !document.getElementById('manager').hidden, null, { timeout: 5000 });
  await page.locator('#manager-token-input').fill(TOKEN);
  await page.locator('#manager-auth-submit').click();
  await page.waitForFunction(() => !document.getElementById('manager-body').hidden && document.querySelectorAll('.manager-item').length > 0, null, { timeout: 10000 });
  await page.waitForTimeout(300);
}

const formObj = (page) => page.evaluate(() => {
  const v = (id) => document.getElementById(id).value;
  return {
    mode: document.getElementById('manager-form-mode').textContent,
    title: document.getElementById('manager-form-title').textContent,
    id: v('manager-id'), name: v('manager-name'), tagline: v('manager-tagline'), url: v('manager-url'),
    icon: v('manager-icon'), description: v('manager-description'), accent: v('manager-accent'),
    order: v('manager-order'), tags: v('manager-tags'), featured: document.getElementById('manager-featured').checked,
    hidden: document.getElementById('manager-hidden').checked,
    idDisabled: document.getElementById('manager-id').disabled,
    deleteHidden: document.getElementById('manager-delete').hidden,
    iconPreview: { cls: document.getElementById('manager-icon-preview').className, img: document.getElementById('manager-icon-preview').querySelector('img')?.getAttribute('src') || null, text: document.getElementById('manager-icon-preview').textContent },
    msg: document.getElementById('manager-form-msg').textContent,
    count: document.querySelectorAll('.manager-item').length,
  };
});

// ===========================================================================
// Desktop manager flow
// ===========================================================================
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await page.waitForTimeout(1200);

  // Entry + auth gate
  await page.locator('#btn-manage').click();
  await page.waitForFunction(() => !document.getElementById('manager').hidden, null, { timeout: 5000 });
  await page.waitForTimeout(650); // let the panel entrance animation settle
  const authStart = await page.evaluate(() => ({
    authVisible: !document.getElementById('manager-auth').hidden,
    bodyHidden: document.getElementById('manager-body').hidden,
    tokenStateHidden: document.getElementById('manager-token-state').hidden,
    size: (() => { const r = document.getElementById('manager-panel').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) }; })(),
  }));
  check('manager button opens the modal at the token gate', authStart.authVisible && authStart.bodyHidden && authStart.tokenStateHidden && Math.abs(authStart.size.w - 1060) <= 24 && Math.abs(authStart.size.h - 780) <= 24, JSON.stringify(authStart.size));
  await page.screenshot({ path: path.join(root, 'shots', 'manager-auth.png') });

  await page.locator('#manager-token-input').fill('definitely-wrong');
  await page.locator('#manager-auth-submit').click();
  await page.waitForFunction(() => /Token/.test(document.getElementById('manager-auth-msg').textContent), null, { timeout: 8000 }).catch(() => {});
  const badAuth = await page.evaluate(() => ({
    msg: document.getElementById('manager-auth-msg').textContent,
    authVisible: !document.getElementById('manager-auth').hidden,
    sessionToken: sessionStorage.getItem('io011-atlas-admin-token'),
  }));
  check('wrong token is rejected with a readable message', badAuth.authVisible && /无效|Token/.test(badAuth.msg) && !badAuth.sessionToken, badAuth.msg);

  await page.locator('#manager-token-input').fill(TOKEN);
  await page.locator('#manager-auth-submit').click();
  await page.waitForFunction(() => !document.getElementById('manager-body').hidden && document.querySelectorAll('.manager-item').length === 12, null, { timeout: 10000 });
  await page.waitForTimeout(400);
  const logged = await page.evaluate(() => ({
    count: document.querySelectorAll('.manager-item').length,
    countLabel: document.getElementById('manager-count').textContent,
    tokenStateHidden: document.getElementById('manager-token-state').hidden,
    sessionToken: sessionStorage.getItem('io011-atlas-admin-token') === 'manager-test-token-123',
    localToken: Object.keys(localStorage).filter((k) => k.includes('admin') || k.includes('token')).length,
    selected: document.querySelector('.manager-item.is-selected')?.dataset.id,
    firstBadge: document.querySelector('.manager-item.is-selected .manager-badge')?.textContent,
  }));
  check('token unlocks the 12-project manager list', logged.count === 12 && logged.countLabel.includes('12') && !logged.tokenStateHidden && logged.sessionToken && logged.localToken === 0 && logged.selected === 'oss-workbench', JSON.stringify(logged));
  const firstForm = await formObj(page);
  check('existing GitHub project is loaded for editing', firstForm.mode === '编辑项目' && firstForm.name === 'OSS Workbench' && firstForm.id === 'oss-workbench' && firstForm.idDisabled && firstForm.url === 'https://github.com/zhing99-hash/oss-workbench' && firstForm.iconPreview.text === 'OW' && firstForm.iconPreview.img === null, JSON.stringify({ name: firstForm.name, preview: firstForm.iconPreview }));
  await page.waitForTimeout(900);
  const pinnedFooter = await page.evaluate(() => {
    const p = document.getElementById('manager-panel').getBoundingClientRect();
    const save = document.getElementById('manager-save').getBoundingClientRect();
    const del = document.getElementById('manager-delete').getBoundingClientRect();
    return { saveVisible: save.top >= p.top && save.bottom <= p.bottom + 1, deleteVisible: del.top >= p.top && del.bottom <= p.bottom + 1, saveBottom: Math.round(save.bottom), panelBottom: Math.round(p.bottom) };
  });
  check('save and delete actions stay pinned in view without scrolling', pinnedFooter.saveVisible && pinnedFooter.deleteVisible, JSON.stringify(pinnedFooter));
  await page.screenshot({ path: path.join(root, 'shots', 'manager-desktop.png') });

  await page.locator('.manager-item[data-id="io011"]').click();
  await page.waitForTimeout(250);
  const ioForm = await formObj(page);
  check('IO011 shows its custom brand icon path and resolves it in the preview', ioForm.id === 'io011' && ioForm.url === 'https://io011.com' && ioForm.icon === '/brand/io011-mark-180.png' && ioForm.iconPreview.img?.endsWith('/brand/io011-mark-180.png') === true, JSON.stringify(ioForm.iconPreview));

  // ---- Add a new project with an uploaded icon ------------------------------
  await page.locator('#manager-add').click();
  await page.waitForTimeout(250);
  const newForm = await formObj(page);
  check('Add button opens an empty "new project" form', newForm.mode === '添加新项目' && newForm.id === '' && newForm.name === '' && !newForm.idDisabled && newForm.deleteHidden, JSON.stringify({ mode: newForm.mode, idDisabled: newForm.idDisabled, deleteHidden: newForm.deleteHidden }));

  await page.locator('#manager-save').click();
  await page.waitForTimeout(250);
  const emptySave = await formObj(page);
  check('client-side validation blocks an empty new project', /ID|名称/.test(emptySave.msg) && emptySave.msg.length > 0, emptySave.msg);

  await page.locator('#manager-id').fill('demo-added');
  await page.locator('#manager-name').fill('Demo Added');
  await page.locator('#manager-tagline').fill('通过可视化管理添加的项目');
  await page.locator('#manager-url').fill('https://example.com/demo-added');
  await page.locator('#manager-description').fill('A project added from the manager.');
  await page.locator('#manager-tags').fill('API, Demo, 可视化');
  await page.locator('#manager-accent').fill('#ff5fa2');
  await page.locator('#manager-accent').dispatchEvent('input');
  await page.locator('#manager-order').fill('-2');
  await page.locator('#manager-icon-file').setInputFiles(path.join(root, 'scripts', 'fixtures', 'test-icon.png'));
  await page.waitForFunction(() => /^\/uploads\/icons\/[a-f0-9]{24}\.(webp|png)$/.test(document.getElementById('manager-icon').value), null, { timeout: 10000 });
  await page.waitForFunction(() => document.getElementById('manager-icon-preview').classList.contains('has-image') && document.getElementById('manager-icon-preview').querySelector('img'), null, { timeout: 5000 }).catch(() => {});
  const uploadedForm = await formObj(page);
  const uploadMsg = await page.locator('#manager-upload-msg').textContent();
  check('icon upload crops/compresses the file and fills the icon field with preview', /^\/uploads\/icons\/[a-f0-9]{24}\.(webp|png)$/.test(uploadedForm.icon) && uploadedForm.iconPreview.img === uploadedForm.icon && /已上传/.test(uploadMsg || ''), `${uploadedForm.icon} · ${uploadMsg}`);
  await page.screenshot({ path: path.join(root, 'shots', 'manager-add.png') });

  await page.locator('#manager-save').click();
  await page.waitForFunction(() => document.querySelectorAll('.manager-item').length === 13 && /已添加/.test(document.getElementById('manager-form-msg').textContent), null, { timeout: 10000 });
  const afterAdd = await formObj(page);
  const addApi = await api('/api/v1/projects/demo-added');
  check('saving creates the project and updates the manager list/form', afterAdd.count === 13 && afterAdd.mode === '编辑项目' && afterAdd.id === 'demo-added' && afterAdd.idDisabled && /已添加/.test(afterAdd.msg) && addApi.status === 200, JSON.stringify({ count: afterAdd.count, msg: afterAdd.msg }));
  check('pushed project fields (icon/tags/accent/order) persist via API', addApi.json?.project?.icon === uploadedForm.icon && addApi.json?.project?.tags?.join('|') === 'API|Demo|可视化' && addApi.json?.project?.accent === '#ff5fa2' && addApi.json?.project?.order === -2, JSON.stringify({ icon: addApi.json?.project?.icon, tags: addApi.json?.project?.tags }));

  await page.locator('#manager-close').click();
  await page.waitForTimeout(1200);
  const pageAfterAdd = await page.evaluate(() => ({
    managerHidden: document.getElementById('manager').hidden,
    count: window.__atlas.projectsUI.projects.length,
    active: window.__atlas.projectsUI.activeProject?.id,
    cardName: document.querySelector('.project-card.is-active .project-name')?.textContent,
    cardHref: document.querySelector('.project-card.is-active')?.href,
    iconImg: document.querySelector('.project-card.is-active .project-icon img')?.getAttribute('src') || null,
    sats: document.querySelectorAll('.project-sat').length,
  }));
  check('closing the manager shows the new project right away as the active card', pageAfterAdd.managerHidden && pageAfterAdd.count === 13 && pageAfterAdd.active === 'demo-added' && pageAfterAdd.cardName === 'Demo Added' && pageAfterAdd.cardHref === 'https://example.com/demo-added' && pageAfterAdd.iconImg === uploadedForm.icon && pageAfterAdd.sats === 13, JSON.stringify(pageAfterAdd));
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(root, 'shots', 'manager-added-home.png') });

  // ---- Edit an existing GitHub-synced project --------------------------------
  await page.locator('#btn-manage').click();
  await page.waitForFunction(() => !document.getElementById('manager-body').hidden && document.querySelectorAll('.manager-item').length === 13, null, { timeout: 8000 });
  await page.locator('.manager-item[data-id="dsh-dafeiyu-stockpanel"]').click();
  await page.waitForTimeout(250);
  const beforeEdit = await formObj(page);
  check('stockpanel currently inherits the other repo link (the problem the editor fixes)', beforeEdit.url === 'https://github.com/zhing99-hash/dsh-dafeiyu-jinrong' && beforeEdit.name === '大肥鱼 · 行情侧栏', beforeEdit.url);
  await page.locator('#manager-url').fill('https://github.com/zhing99-hash/dsh-dafeiyu-stockpanel');
  await page.locator('#manager-tagline').fill('DSH 自选股面板（已修正链接）');
  await page.locator('#manager-featured').check({ force: true });
  await page.locator('#manager-save').click();
  await page.waitForFunction(() => /已保存/.test(document.getElementById('manager-form-msg').textContent), null, { timeout: 8000 });
  const editApi = await api('/api/v1/projects/dsh-dafeiyu-stockpanel');
  check('editing a GitHub-synced project writes an override without renaming GitHub data', editApi.status === 200 && editApi.json.project.url === 'https://github.com/zhing99-hash/dsh-dafeiyu-stockpanel' && editApi.json.project.featured === true && editApi.json.project.tagline === 'DSH 自选股面板（已修正链接）' && editApi.json.project.source === 'github+push', JSON.stringify({ url: editApi.json?.project?.url, source: editApi.json?.project?.source, featured: editApi.json?.project?.featured }));
  await page.locator('#manager-close').click();
  await page.waitForTimeout(1000);
  const pageAfterEdit = await page.evaluate(() => ({
    active: window.__atlas.projectsUI.activeProject?.id,
    href: document.querySelector('.project-card.is-active')?.href,
    tagline: document.querySelector('.project-card.is-active .project-tagline')?.textContent,
  }));
  check('the edited link/tagline appear on the page card immediately', pageAfterEdit.active === 'dsh-dafeiyu-stockpanel' && pageAfterEdit.href === 'https://github.com/zhing99-hash/dsh-dafeiyu-stockpanel' && pageAfterEdit.tagline === 'DSH 自选股面板（已修正链接）', JSON.stringify(pageAfterEdit));

  // ---- Hide → restore demo-added ---------------------------------------------
  await page.locator('#btn-manage').click();
  await page.waitForFunction(() => !document.getElementById('manager-body').hidden && document.querySelectorAll('.manager-item').length === 13, null, { timeout: 8000 });
  await page.locator('.manager-item[data-id="demo-added"]').click();
  await page.waitForTimeout(200);
  await page.locator('#manager-hidden').check({ force: true });
  await page.locator('#manager-save').click();
  await page.waitForFunction(() => /已保存/.test(document.getElementById('manager-form-msg').textContent), null, { timeout: 8000 });
  await page.waitForTimeout(300);
  const hiddenManage = await page.evaluate(() => ({
    itemHiddenBadge: document.querySelector('.manager-item[data-id="demo-added"] .manager-badge.is-hidden')?.textContent,
    formHidden: document.getElementById('manager-hidden').checked,
  }));
  const publicAfterHide = (await api('/api/v1/projects')).json;
  check('hiding keeps the project in the manager list with an 已隐藏 badge but removes it publicly', hiddenManage.itemHiddenBadge === '已隐藏' && hiddenManage.formHidden === true && publicAfterHide.projects.length === 12 && !publicAfterHide.projects.some((p) => p.id === 'demo-added'), JSON.stringify(hiddenManage));
  await page.locator('#manager-close').click();
  await page.waitForTimeout(900);
  const pageAfterHide = await page.evaluate(() => ({ count: window.__atlas.projectsUI.projects.length, has: window.__atlas.projectsUI.projects.some((p) => p.id === 'demo-added') }));
  check('hidden project disappears from cards and satellites', pageAfterHide.count === 12 && !pageAfterHide.has, JSON.stringify(pageAfterHide));

  await page.locator('#btn-manage').click();
  await page.waitForFunction(() => !document.getElementById('manager-body').hidden && document.querySelectorAll('.manager-item').length === 13, null, { timeout: 8000 });
  await page.locator('.manager-item[data-id="demo-added"]').click();
  await page.waitForTimeout(200);
  await page.locator('#manager-hidden').uncheck({ force: true });
  await page.locator('#manager-save').click();
  await page.waitForFunction(() => /已保存/.test(document.getElementById('manager-form-msg').textContent), null, { timeout: 8000 });
  await page.locator('#manager-close').click();
  await page.waitForTimeout(900);
  const pageAfterUnhide = await page.evaluate(() => ({ count: window.__atlas.projectsUI.projects.length, has: window.__atlas.projectsUI.projects.some((p) => p.id === 'demo-added'), active: window.__atlas.projectsUI.activeProject?.id }));
  check('unhiding + saving restores the project on the page', pageAfterUnhide.count === 13 && pageAfterUnhide.has && pageAfterUnhide.active === 'demo-added', JSON.stringify(pageAfterUnhide));

  // ---- Delete the standalone project (two-step confirm) -----------------------
  await page.locator('#btn-manage').click();
  await page.waitForFunction(() => !document.getElementById('manager-body').hidden && document.querySelectorAll('.manager-item').length === 13, null, { timeout: 8000 });
  await page.locator('.manager-item[data-id="demo-added"]').click();
  await page.waitForTimeout(200);
  await page.locator('#manager-delete').click();
  await page.waitForTimeout(250);
  const armed = await page.evaluate(() => ({ armed: document.getElementById('manager-delete').classList.contains('is-armed'), label: document.getElementById('manager-delete-label').textContent }));
  check('first delete click arms a confirmation instead of deleting', armed.armed && armed.label.includes('再次点击确认删除'), JSON.stringify(armed));
  await page.locator('#manager-delete').click();
  await page.waitForFunction(() => document.querySelectorAll('.manager-item').length === 12, null, { timeout: 8000 });
  await page.waitForTimeout(400);
  const afterDelete = await page.evaluate(() => ({ count: document.querySelectorAll('.manager-item').length, msg: document.getElementById('manager-form-msg').textContent, id: document.getElementById('manager-id').value, deleteHidden: document.getElementById('manager-delete').hidden }));
  const deletedApi = await api('/api/v1/projects/demo-added');
  check('second delete click removes the standalone project and resets the form', afterDelete.count === 12 && deletedApi.status === 404 && afterDelete.id !== 'demo-added' && !afterDelete.deleteHidden, JSON.stringify({ count: afterDelete.count, msg: afterDelete.msg, nextId: afterDelete.id }));
  await page.locator('#manager-close').click();
  await page.waitForTimeout(900);
  const pageAfterDelete = await page.evaluate(() => ({ count: window.__atlas.projectsUI.projects.length, has: window.__atlas.projectsUI.projects.some((p) => p.id === 'demo-added') }));
  check('deleted project is gone from the page too', pageAfterDelete.count === 12 && !pageAfterDelete.has, JSON.stringify(pageAfterDelete));

  // ---- Escape closes the modal, logout clears the session token --------------
  await page.locator('#btn-manage').click();
  await page.waitForFunction(() => !document.getElementById('manager').hidden, null, { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const escClosed = await page.evaluate(() => ({ hidden: document.getElementById('manager').hidden, token: sessionStorage.getItem('io011-atlas-admin-token') }));
  check('Escape closes the manager and keeps the token for this tab', escClosed.hidden === true && escClosed.token === TOKEN);
  await page.locator('#btn-manage').click();
  await page.waitForFunction(() => !document.getElementById('manager-body').hidden, null, { timeout: 8000 });
  await page.locator('#manager-logout').click();
  await page.waitForTimeout(300);
  const loggedOut = await page.evaluate(() => ({ auth: !document.getElementById('manager-auth').hidden, bodyHidden: document.getElementById('manager-body').hidden, token: sessionStorage.getItem('io011-atlas-admin-token'), msg: document.getElementById('manager-auth-msg').textContent }));
  check('logout returns to the token gate and clears sessionStorage', loggedOut.auth && loggedOut.bodyHidden && !loggedOut.token && /退出/.test(loggedOut.msg), JSON.stringify(loggedOut));
  await page.locator('#manager-close').click();
  await context.close();
}

// ===========================================================================
// Mobile manager layout
// ===========================================================================
{
  const { context, page } = await openPage({ width: 390, height: 844 }, { hasTouch: true, isMobile: true });
  await page.waitForTimeout(1200);
  const topbar = await page.evaluate(() => {
    const b = document.getElementById('btn-manage').getBoundingClientRect();
    const c = document.getElementById('top-clock').getBoundingClientRect();
    return { visible: b.width > 0 && b.height > 0, overlapsClock: b.right > c.left + 1, right: Math.round(b.right), vw: innerWidth };
  });
  check('mobile top bar keeps the manager button clear of the clock', topbar.visible && !topbar.overlapsClock, JSON.stringify(topbar));
  await login(page);
  const mobile = await page.evaluate(() => {
    const r = (id) => { const el = document.getElementById(id); const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), display: getComputedStyle(el).display }; };
    return {
      panel: r('manager-panel'), side: r('manager-side'), main: r('manager-main'), list: r('manager-list'),
      items: document.querySelectorAll('.manager-item').length, scrollW: document.documentElement.scrollWidth, innerW: innerWidth,
      mainScrollH: document.getElementById('manager-main').scrollHeight, mainClientH: document.getElementById('manager-main').clientHeight,
    };
  });
  check('mobile manager panel fills the viewport without horizontal overflow', mobile.panel.w === 390 && mobile.panel.h === 844 && mobile.scrollW <= mobile.innerW && mobile.items === 12, JSON.stringify({ panel: mobile.panel, scrollW: mobile.scrollW }));
  check('mobile manager stacks the project list above the scrollable form', mobile.side.y < mobile.main.y && mobile.side.w >= 380 && mobile.main.h > 400 && mobile.mainScrollH > mobile.mainClientH, JSON.stringify({ side: mobile.side, main: mobile.main }));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(root, 'shots', 'manager-mobile.png') });
  await page.locator('.manager-item[data-id="io011"]').click();
  await page.waitForTimeout(300);
  const io = await formObj(page);
  check('mobile list selection updates the form and icon preview', io.id === 'io011' && io.name.startsWith('IO011') && io.iconPreview.img?.endsWith('/brand/io011-mark-180.png') === true, JSON.stringify({ id: io.id, preview: io.iconPreview.img }));
  await context.close();
}

console.log('\nPAGE_ERRORS', JSON.stringify(pageErrors.slice(0, 8)));
console.log(`\nSUMMARY ${results.length - failed}/${results.length} passed`);

await browser.close();
await app.close();
try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
process.exit(failed ? 1 : 0);
