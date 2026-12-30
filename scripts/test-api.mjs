// Backend API regression tests (no browser needed).
// Usage: node scripts/test-api.mjs

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAtlasServer } from '../server/app.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const seed = JSON.parse(fs.readFileSync(path.join(root, 'data', 'projects.json'), 'utf8')).projects;
const publicIds = seed.filter((p) => !p.hidden).map((p) => p.id).sort();
const TOKEN = 'test-token-123';
const results = [];
let failed = 0;
function check(name, cond, detail = '') {
  const ok = !!cond;
  if (!ok) failed += 1;
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function startApp(extraConfig = {}) {
  const dataDir = makeTempDir('atlas-api-test-');
  const app = createAtlasServer({
    root,
    config: {
      port: 0,
      dataDir,
      pushToken: TOKEN,
      geoProvider: 'timezone',
      githubSyncMinutes: 0,
      hashSalt: 'test-salt',
      visitRateLimitPerHour: 120,
      pushRateLimitPerHour: 600,
      ...extraConfig,
    },
  });
  const { url } = await app.listen();
  return { app, url, dataDir };
}

async function req(base, method, pathname, { token, body, rawBody, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload;
  if (rawBody !== undefined) {
    payload = rawBody;
    if (!h['Content-Type']) h['Content-Type'] = 'application/json';
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    h['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${base}${pathname}`, { method, headers: h, body: payload });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, headers: res.headers, json, text };
}

// ---------------------------------------------------------------------------
// 1. Projects, auth, validation
// ---------------------------------------------------------------------------
{
  const { app, url, dataDir } = await startApp();
  const anon = await fetch(`${url}/api/v1`).then((r) => r.json());
  check('GET /api/v1 returns meta + capabilities', anon.apiVersion === 'v1' && anon.capabilities.projects && anon.capabilities.visits && anon.capabilities.projectPush === true);
  const openapi = await fetch(`${url}/api/v1/openapi.json`);
  const openapiJson = await openapi.json().catch(() => null);
  check('GET /api/v1/openapi.json serves the contract', openapi.status === 200 && openapiJson?.openapi === '3.0.3' && openapiJson?.paths?.['/api/v1/projects/{id}']?.put && openapiJson?.paths?.['/api/v1/visits']?.post && openapiJson?.paths?.['/api/v1/projects/{id}/content']?.put && openapiJson?.components?.schemas?.ProjectContent && openapiJson?.components?.schemas?.CountryCount);
  const doc = await fetch(`${url}/docs/INTEGRATION.md`);
  const docText = await doc.text();
  check('GET /docs/INTEGRATION.md serves the integration guide', doc.status === 200 && doc.headers.get('content-type')?.includes('text/markdown') && docText.includes('PUT /api/v1/projects/{id}') && docText.includes('ATLAS_PUSH_TOKEN') && docText.includes('/api/v1/projects/{id}/content'));
  const health = await fetch(`${url}/api/v1/health`).then((r) => r.json());
  check('GET /api/v1/health', health.ok === true && health.apiVersion === 'v1' && health.projects === 12);

  // --- management listing + icon uploads -----------------------------------
  const anonManage = await req(url, 'GET', '/api/v1/manage/projects');
  check('GET /api/v1/manage/projects without token → 401', anonManage.status === 401 && anonManage.json.error.code === 'unauthorized');
  const manage = await req(url, 'GET', '/api/v1/manage/projects', { token: TOKEN });
  check('management list includes all projects + override/base flags', manage.status === 200 && manage.json.projects.length === seed.length
    && manage.json.projects.every((p) => typeof p.hasOverride === 'boolean' && typeof p.fromGithub === 'boolean' && typeof p.hidden === 'boolean')
    && seed.every((p) => manage.json.projects.find((item) => item.id === p.id)?.hidden === !!p.hidden));

  const fixturePng = fs.readFileSync(path.join(root, 'scripts', 'fixtures', 'test-icon.png'));
  const pngDataUrl = `data:image/png;base64,${fixturePng.toString('base64')}`;
  const anonUpload = await req(url, 'POST', '/api/v1/uploads/icon', { body: { data: pngDataUrl } });
  check('POST /api/v1/uploads/icon without token → 401', anonUpload.status === 401);
  const uploaded = await req(url, 'POST', '/api/v1/uploads/icon', { token: TOKEN, body: { data: pngDataUrl } });
  check('icon upload accepts PNG and returns a /uploads URL', uploaded.status === 201 && /^\/uploads\/icons\/[a-f0-9]{24}\.png$/.test(uploaded.json.url) && uploaded.json.contentType === 'image/png' && uploaded.json.bytes === fixturePng.length, JSON.stringify(uploaded.json));
  if (uploaded.status === 201) {
    const served = await fetch(`${url}${uploaded.json.url}`);
    const servedBuf = Buffer.from(await served.arrayBuffer());
    check('uploaded icon is served with immutable cache headers', served.status === 200 && served.headers.get('content-type') === 'image/png' && servedBuf.equals(fixturePng) && (served.headers.get('cache-control') || '').includes('immutable'));
    const second = await req(url, 'POST', '/api/v1/uploads/icon', { token: TOKEN, body: { data: pngDataUrl } });
    check('same icon content deduplicates to the same URL', second.status === 201 && second.json.url === uploaded.json.url);
  }
  const notImage = await req(url, 'POST', '/api/v1/uploads/icon', { token: TOKEN, body: { data: `data:image/png;base64,${Buffer.from('this is definitely not a png file at all, just text!').toString('base64')}` } });
  check('upload rejects content whose magic bytes do not match (400)', notImage.status === 400 && notImage.json.error.code === 'validation_error');
  const svgUpload = await req(url, 'POST', '/api/v1/uploads/icon', { token: TOKEN, body: { data: 'data:image/svg+xml;base64,PHN2Zy8+' } });
  check('upload rejects SVG data URLs (400)', svgUpload.status === 400);
  const badUpload = await req(url, 'POST', '/api/v1/uploads/icon', { token: TOKEN, body: { data: 'not-a-data-url' } });
  check('upload rejects non-data URLs (400)', badUpload.status === 400);
  const notFoundUpload = await req(url, 'GET', '/uploads/icons/000000000000000000000000.png');
  check('missing upload file → 404', notFoundUpload.status === 404);
  const traversal = await req(url, 'GET', '/uploads/icons/..%2F..%2Fprojects.json');
  check('upload path traversal is rejected', traversal.status === 404);

  const list = await req(url, 'GET', '/api/v1/projects');
  check('public list matches visible seed entries', list.status === 200 && list.json.meta.total === publicIds.length
    && list.json.projects.map((p) => p.id).sort().join() === publicIds.join());
  check('public order respects curated priority', list.json.projects[0].id === seed.filter((p) => !p.hidden).sort((a, b) => a.order - b.order)[0].id);
  const io = list.json.projects.find((p) => p.id === 'io011');
  check('io011 override merged with GitHub base', io?.source === 'github+push' && io.icon === '/brand/io011-mark-180.png' && io.url === 'https://io011.com' && io.repo.includes('github.com/zhing99-hash/io011'));
  const allHaveFields = list.json.projects.every((p) => p.id && p.name && typeof p.tagline === 'string' && p.url.startsWith('https://') && Array.isArray(p.tags) && /^#[0-9a-f]{6}$/.test(p.accent));
  check('every project has id/name/tagline/https url/tags/accent', allHaveFields);
  check('fork repos are flagged', list.json.projects.some((p) => p.fork === true));
  const epicBefore = list.json.projects.find((p) => p.id === 'epic');
  check('epic merges GitHub metadata (language/stars) with curated override', epicBefore && epicBefore.source === 'github+push' && epicBefore.language === 'Python' && epicBefore.stars === 1);

  const one = await req(url, 'GET', '/api/v1/projects/io011');
  check('GET single project', one.status === 200 && one.json.project.id === 'io011' && one.json.project.name === 'IO011 · 第三结点');
  const missing = await req(url, 'GET', '/api/v1/projects/does-not-exist');
  check('GET missing project → 404 JSON error', missing.status === 404 && missing.json.error.code === 'not_found');

  const featured = await req(url, 'GET', '/api/v1/projects?featured=1&limit=1');
  check('featured + limit filters work', featured.status === 200 && featured.json.projects.length === 1 && featured.json.projects[0].featured === true);

  const noAuth = await req(url, 'PUT', '/api/v1/projects/demo', { body: { name: 'Demo', url: 'https://example.com' } });
  check('PUT without token → 401', noAuth.status === 401 && noAuth.json.error.code === 'unauthorized');
  const badAuth = await req(url, 'PUT', '/api/v1/projects/demo', { token: 'wrong', body: { name: 'Demo', url: 'https://example.com' } });
  check('PUT with wrong token → 401', badAuth.status === 401);

  const created = await req(url, 'PUT', '/api/v1/projects/demo', {
    token: TOKEN,
    body: {
      name: 'Demo Project', tagline: 'A pushed showcase card', description: 'Hello <b>world</b>',
      url: 'https://example.com/demo', repo: 'https://github.com/zhing99-hash/demo',
      icon: 'https://example.com/icon.png', tags: ['AI', 'Demo'], accent: '#4F8CFF', featured: true, order: 0,
    },
  });
  check('PUT creates a standalone project (201)', created.status === 201 && created.json.created === true && created.json.project.source === 'push' && created.json.project.name === 'Demo Project');
  const afterCreate = await req(url, 'GET', '/api/v1/projects');
  check('new project appears first and count increases', afterCreate.json.projects.length === publicIds.length + 1 && afterCreate.json.projects[0].id === 'demo');
  check('description kept as plain text (no HTML transform)', afterCreate.json.projects[0].description === 'Hello <b>world</b>');

  const replaced = await req(url, 'PUT', '/api/v1/projects/demo', { token: TOKEN, body: { name: 'Demo Two', url: 'https://example.com/two' } });
  check('PUT again replaces override (200) and drops old fields', replaced.status === 200 && replaced.json.replaced === true && replaced.json.project.name === 'Demo Two' && replaced.json.project.tagline === '' && replaced.json.project.tags.length === 0);

  const patched = await req(url, 'PATCH', '/api/v1/projects/demo', { token: TOKEN, body: { hidden: true, icon: '/brand/io011-mark-96.png' } });
  check('PATCH hidden + icon', patched.status === 200 && patched.json.project.hidden === true && patched.json.project.icon === '/brand/io011-mark-96.png');
  const afterHide = await req(url, 'GET', '/api/v1/projects');
  check('hidden project is omitted from public list', afterHide.json.projects.length === publicIds.length && !afterHide.json.projects.some((p) => p.id === 'demo'));
  const hiddenSingle = await req(url, 'GET', '/api/v1/projects/demo');
  check('hidden project single → 404', hiddenSingle.status === 404);

  const restored = await req(url, 'PATCH', '/api/v1/projects/demo', { token: TOKEN, body: { hidden: false, icon: null } });
  check('PATCH null clears an override field', restored.status === 200 && restored.json.project.icon === null && restored.json.project.hidden === false);

  // Validation failures
  const badUrl = await req(url, 'PUT', '/api/v1/projects/bad', { token: TOKEN, body: { name: 'Bad', url: 'javascript:alert(1)' } });
  check('javascript: URL rejected → 400 validation_error', badUrl.status === 400 && badUrl.json.error.code === 'validation_error' && badUrl.json.error.details[0].field === 'url');
  const badName = await req(url, 'PUT', '/api/v1/projects/bad', { token: TOKEN, body: { name: 'x'.repeat(80), url: 'https://example.com' } });
  check('name longer than 56 chars rejected', badName.status === 400);
  const tooManyTags = await req(url, 'PUT', '/api/v1/projects/bad', { token: TOKEN, body: { name: 'Bad', url: 'https://example.com', tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] } });
  check('more than 6 tags rejected', tooManyTags.status === 400);
  const badAccent = await req(url, 'PUT', '/api/v1/projects/bad', { token: TOKEN, body: { name: 'Bad', url: 'https://example.com', accent: 'blue' } });
  check('invalid accent rejected', badAccent.status === 400);
  const badId = await req(url, 'PUT', '/api/v1/projects/Bad%20Id', { token: TOKEN, body: { name: 'Bad', url: 'https://example.com' } });
  check('invalid project id rejected', badId.status === 400);
  const badJson = await req(url, 'PUT', '/api/v1/projects/bad', { token: TOKEN, rawBody: '{not json', headers: { 'Content-Type': 'application/json' } });
  check('malformed JSON → 400', badJson.status === 400);
  const wrongType = await req(url, 'PUT', '/api/v1/projects/bad', { token: TOKEN, rawBody: '{}', headers: { 'Content-Type': 'text/plain' } });
  check('non-JSON content type → 415', wrongType.status === 415);
  const tooBig = await req(url, 'PUT', '/api/v1/projects/bad', { token: TOKEN, body: { name: 'Big', url: 'https://example.com', description: 'x'.repeat(40000) } });
  check('oversized body → 413', tooBig.status === 413);
  const unknownFields = await req(url, 'PUT', '/api/v1/projects/readonly-test', { token: TOKEN, body: { name: 'RO', url: 'https://example.com/ro', stars: 99999, id: 'hijack', source: 'evil' } });
  check('unknown/read-only fields are ignored', unknownFields.status === 201 && unknownFields.json.project.id === 'readonly-test' && unknownFields.json.project.stars === 0 && unknownFields.json.project.source === 'push');

  // Override a GitHub-synced repo without a URL (falls back to repo URL), delete → tombstone.
  const putGh = await req(url, 'PUT', '/api/v1/projects/epic', { token: TOKEN, body: { name: 'EPIC · 精选', tagline: '通过推送覆盖的简介' } });
  check('PUT on GitHub repo keeps fallback URL', putGh.status === 200 && putGh.json.project.url.startsWith('https://github.com/zhing99-hash/epic') && putGh.json.project.source === 'github+push');
  const delGh = await req(url, 'DELETE', '/api/v1/projects/epic', { token: TOKEN });
  check('DELETE on GitHub repo writes hidden tombstone', delGh.status === 200 && delGh.json.hiddenByOverride === true);
  const afterDelGh = await req(url, 'GET', '/api/v1/projects');
  check('deleted GitHub repo disappears from public list (count 11 remaining w/o demo)', !afterDelGh.json.projects.some((p) => p.id === 'epic'));
  const restoreGh = await req(url, 'PATCH', '/api/v1/projects/epic', { token: TOKEN, body: { hidden: false } });
  check('PATCH hidden:false restores GitHub repo', restoreGh.status === 200 && restoreGh.json.project.hidden === false);

  const delDemo = await req(url, 'DELETE', '/api/v1/projects/demo', { token: TOKEN });
  check('DELETE standalone project removes it', delDemo.status === 200 && delDemo.json.hiddenByOverride === false);
  const delDemo2 = await req(url, 'DELETE', '/api/v1/projects/demo', { token: TOKEN });
  check('DELETE missing project → 404', delDemo2.status === 404);

  // Persistence: overrides file is used by a fresh registry instance.
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'projects.json'), 'utf8'));
  check('overrides persisted in dataDir/projects.json', Array.isArray(saved.projects) && saved.projects.some((p) => p.id === 'epic'));
  const restart = createAtlasServer({ root, config: { port: 0, dataDir, pushToken: TOKEN, geoProvider: 'timezone', githubSyncMinutes: 0, hashSalt: 'test-salt' } });
  await restart.listen();
  const epicAfter = await req(`http://127.0.0.1:${restart.server.address().port}`, 'GET', '/api/v1/projects/epic');
  check('restart keeps pushed overrides', epicAfter.status === 200 && epicAfter.json.project.hidden === false);
  await restart.close();

  // CORS: no allowlist → cross-origin write is rejected, public GET is wildcard.
  const corsGet = await req(url, 'GET', '/api/v1/projects', { headers: { Origin: 'https://evil.example' } });
  check('public GET sends Access-Control-Allow-Origin: *', corsGet.headers.get('access-control-allow-origin') === '*');
  const corsWrite = await req(url, 'PUT', '/api/v1/projects/cors-test', { token: TOKEN, headers: { Origin: 'https://evil.example' }, body: { name: 'C', url: 'https://example.com' } });
  check('cross-origin write without allowlist → 403 forbidden_origin', corsWrite.status === 403 && corsWrite.json.error.code === 'forbidden_origin');
  const preflight = await fetch(`${url}/api/v1/projects/io011`, { method: 'OPTIONS', headers: { Origin: 'https://allowed.example', 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'authorization,content-type' } });
  check('OPTIONS preflight handled (204)', preflight.status === 204);

  await app.close();
}

// ---------------------------------------------------------------------------
// 1a. Pure GitHub fallback (empty overrides file)
// ---------------------------------------------------------------------------
{
  const dataDir = makeTempDir('atlas-api-github-only-');
  fs.writeFileSync(path.join(dataDir, 'projects.json'), JSON.stringify({ version: 1, projects: [] }), 'utf8');
  const app = createAtlasServer({
    root,
    config: { port: 0, dataDir, pushToken: TOKEN, geoProvider: 'timezone', githubSyncMinutes: 0, hashSalt: 's' },
  });
  const { url } = await app.listen();
  const list = await req(url, 'GET', '/api/v1/projects');
  const epic = list.json.projects.find((p) => p.id === 'epic');
  check('without overrides, repos fall back to raw GitHub metadata', list.json.projects.length === 12 && epic && epic.source === 'github' && epic.name === 'epic' && epic.language === 'Python' && epic.tagline.includes('中国历史人物图谱') && epic.tags.includes('Python'));
  const ashares = list.json.projects.find((p) => p.id === 'ashares-pk');
  check('repo ids are lowercased and keep GitHub display names', ashares && ashares.name === 'Ashares-pk' && ashares.source === 'github');
  await app.close();
}

// ---------------------------------------------------------------------------
// 1b. CORS allowlist + token disabled + rate limits
// ---------------------------------------------------------------------------
{
  const { app, url } = await startApp({ corsOrigins: ['https://allowed.example'], pushToken: '' });
  const disabled = await req(url, 'PUT', '/api/v1/projects/x1', { token: TOKEN, body: { name: 'X', url: 'https://example.com' } });
  check('push endpoints disabled when no token configured → 503', disabled.status === 503 && disabled.json.error.code === 'push_disabled');
  await app.close();
}
{
  const { app, url } = await startApp({ corsOrigins: ['https://allowed.example'], visitRateLimitPerHour: 2 });
  const corsWrite = await req(url, 'PUT', '/api/v1/projects/cors-ok', {
    token: TOKEN, headers: { Origin: 'https://allowed.example' }, body: { name: 'CORS OK', url: 'https://example.com/ok' },
  });
  check('allowlisted cross-origin write succeeds with matching ACAO', corsWrite.status === 201 && corsWrite.headers.get('access-control-allow-origin') === 'https://allowed.example');
  // visit rate limit
  const v1 = await req(url, 'POST', '/api/v1/visits', { body: { visitorId: 'visitor-aaaa', timezone: 'Asia/Shanghai' } });
  const v2 = await req(url, 'POST', '/api/v1/visits', { body: { visitorId: 'visitor-bbbb', timezone: 'Asia/Shanghai' } });
  const v3 = await req(url, 'POST', '/api/v1/visits', { body: { visitorId: 'visitor-cccc', timezone: 'Asia/Shanghai' } });
  check('visit rate limit kicks in after configured max (429 + Retry-After)', v1.status === 201 && v2.status === 201 && v3.status === 429 && v3.json.error.code === 'rate_limited' && Number(v3.headers.get('retry-after')) > 0);
  await app.close();
}

// ---------------------------------------------------------------------------
// 2. Visits
// ---------------------------------------------------------------------------
{
  const { app, url } = await startApp();
  const initial = await req(url, 'GET', '/api/v1/visits/summary');
  check('empty visit summary', initial.status === 200 && initial.json.totals.visits === 0 && initial.json.totals.uniqueVisitors === 0 && initial.json.topRegions.length === 0);

  const first = await req(url, 'POST', '/api/v1/visits', { body: { visitorId: 'visitor-0001', timezone: 'Asia/Shanghai', path: '/', referrer: '' } });
  check('POST /visits records a visit (201)', first.status === 201 && first.json.recorded === true && first.json.visit.region.countryCode === 'CN' && first.json.visit.region.source === 'timezone');
  check('visit stats return totals + top region', first.json.stats.totals.visits === 1 && first.json.stats.totals.uniqueVisitors === 1 && first.json.stats.totals.todayVisits === 1 && first.json.stats.topRegions[0].countryCode === 'CN' && first.json.stats.topRegions[0].city === '上海');

  const second = await req(url, 'POST', '/api/v1/visits', { body: { visitorId: 'visitor-0002', timezone: 'Asia/Tokyo' } });
  check('second visitor increases visits + unique + regions', second.json.stats.totals.visits === 2 && second.json.stats.totals.uniqueVisitors === 2 && second.json.stats.totals.regions === 2 && second.json.visit.region.countryCode === 'JP');
  // Same visitor again: visits +1, unique unchanged; same region for JP.
  const third = await req(url, 'POST', '/api/v1/visits', { body: { visitorId: 'visitor-0002', timezone: 'Asia/Tokyo' } });
  check('repeat visitor counts as visit but not unique', third.json.stats.totals.visits === 3 && third.json.stats.totals.uniqueVisitors === 2 && third.json.stats.topRegions.length === 2);

  const unknown = await req(url, 'POST', '/api/v1/visits', { body: { visitorId: 'visitor-0003', timezone: 'Antarctica/Troll' } });
  check('unknown region still records the visit (region=null)', unknown.status === 201 && unknown.json.recorded === true && unknown.json.visit.region === null && unknown.json.stats.totals.visits === 4 && unknown.json.stats.totals.uniqueVisitors === 3);

  const bot = await req(url, 'POST', '/api/v1/visits', { body: { visitorId: 'visitor-0004', timezone: 'Asia/Shanghai' }, headers: { 'User-Agent': 'ExampleBot/1.0 (+http://bot.example)' } });
  check('bot user agents are not counted (202)', bot.status === 202 && bot.json.recorded === false && bot.json.stats.totals.visits === 4);

  const summary = await req(url, 'GET', '/api/v1/visits/summary');
  check('summary matches recorded visits', summary.status === 200 && summary.json.totals.visits === 4 && summary.json.totals.uniqueVisitors === 3 && summary.json.totals.todayUnique === 3 && summary.json.topRegions[0].visits >= 1);

  await app.close();

  // Persistence across restarts
  const dataDir2 = makeTempDir('atlas-visits-persist-');
  const a = createAtlasServer({ root, config: { port: 0, dataDir: dataDir2, pushToken: TOKEN, geoProvider: 'timezone', githubSyncMinutes: 0, hashSalt: 's' } });
  const aUrl = (await a.listen()).url;
  await req(aUrl, 'POST', '/api/v1/visits', { body: { visitorId: 'visitor-9999', timezone: 'Asia/Shanghai' } });
  await a.close();
  const b = createAtlasServer({ root, config: { port: 0, dataDir: dataDir2, pushToken: TOKEN, geoProvider: 'timezone', githubSyncMinutes: 0, hashSalt: 's' } });
  const bUrl = (await b.listen()).url;
  const persisted = await req(bUrl, 'GET', '/api/v1/visits/summary');
  check('visit counts persist in SQLite across restart', persisted.json.totals.visits === 1 && persisted.json.totals.uniqueVisitors === 1);
  await b.close();
}

// ---------------------------------------------------------------------------
// 3. Per-project visits + stats (the endpoints used by /tracker.js)
// ---------------------------------------------------------------------------
{
  const { app, url } = await startApp();

  const trackerRes = await fetch(`${url}/tracker.js`);
  const trackerText = await trackerRes.text();
  check('GET /tracker.js serves the embeddable tracker script', trackerRes.status === 200
    && (trackerRes.headers.get('content-type') || '').includes('javascript')
    && trackerText.includes('Io011Tracker') && trackerText.includes('data-project'));

  const emptyStats = await req(url, 'GET', '/api/v1/projects/io011/stats');
  check('empty project stats return zero totals and no lastVisitAt', emptyStats.status === 200 && emptyStats.json.projectId === 'io011'
    && emptyStats.json.totals.visits === 0 && emptyStats.json.totals.uniqueVisitors === 0 && emptyStats.json.lastVisitAt === null);

  const p1 = await req(url, 'POST', '/api/v1/projects/io011/visits', {
    body: { visitorId: 'project-visitor-1', timezone: 'Asia/Shanghai', path: '/pricing', referrer: 'https://example.com/' },
  });
  check('POST /projects/{id}/visits records a project pageview', p1.status === 201 && p1.json.recorded === true && p1.json.projectId === 'io011'
    && p1.json.stats.totals.visits === 1 && p1.json.stats.totals.uniqueVisitors === 1 && p1.json.stats.totals.todayVisits === 1
    && p1.json.stats.topRegions[0].countryCode === 'CN' && p1.json.visit.region.source === 'timezone');
  const p2 = await req(url, 'POST', '/api/v1/projects/io011/visits', {
    body: { visitorId: 'project-visitor-2', timezone: 'Asia/Tokyo' },
  });
  check('second project visitor increases visits/unique/regions', p2.status === 201 && p2.json.stats.totals.visits === 2
    && p2.json.stats.totals.uniqueVisitors === 2 && p2.json.stats.totals.regions === 2 && p2.json.visit.region.countryCode === 'JP');
  const p3 = await req(url, 'POST', '/api/v1/projects/io011/visits', {
    body: { visitorId: 'project-visitor-2', timezone: 'Asia/Tokyo' },
  });
  check('repeat project visitor counts as a visit but not unique', p3.json.stats.totals.visits === 3 && p3.json.stats.totals.uniqueVisitors === 2);
  const pBot = await req(url, 'POST', '/api/v1/projects/io011/visits', {
    headers: { 'User-Agent': 'ExampleBot/1.0 (+http://bot.example)' }, body: { visitorId: 'project-visitor-4' },
  });
  check('bots are not counted for project visits (202)', pBot.status === 202 && pBot.json.recorded === false && pBot.json.stats.totals.visits === 3);

  const ioStats = await req(url, 'GET', '/api/v1/projects/io011/stats');
  check('GET /projects/{id}/stats returns totals, regions and lastVisitAt', ioStats.status === 200 && ioStats.json.projectId === 'io011'
    && ioStats.json.name.startsWith('IO011') && ioStats.json.totals.visits === 3 && ioStats.json.totals.uniqueVisitors === 2
    && ioStats.json.topRegions.length === 2 && typeof ioStats.json.lastVisitAt === 'string');
  const epicStats = await req(url, 'GET', '/api/v1/projects/epic/stats');
  check('project stats are isolated per project', epicStats.status === 200 && epicStats.json.totals.visits === 0 && epicStats.json.lastVisitAt === null);

  const siteSummary = await req(url, 'GET', '/api/v1/visits/summary');
  check('project pageviews do not inflate the showcase visit counter', siteSummary.json.totals.visits === 0 && siteSummary.json.totals.uniqueVisitors === 0);

  const unknownVisit = await req(url, 'POST', '/api/v1/projects/no-such-project/visits', { body: { visitorId: 'project-visitor-9' } });
  check('project visits for an unknown project → 404', unknownVisit.status === 404 && unknownVisit.json.error.code === 'not_found');
  const hide = await req(url, 'PATCH', '/api/v1/projects/epic', { token: TOKEN, body: { hidden: true } });
  const hiddenVisit = await req(url, 'POST', '/api/v1/projects/epic/visits', { body: { visitorId: 'project-visitor-8' } });
  const hiddenStats = await req(url, 'GET', '/api/v1/projects/epic/stats');
  check('hidden projects reject tracking and stats with 404', hide.status === 200 && hiddenVisit.status === 404 && hiddenStats.status === 404);

  const bulk = await req(url, 'GET', '/api/v1/stats/projects');
  const bulkIo = Array.isArray(bulk.json?.projects) ? bulk.json.projects.find((p) => p.projectId === 'io011') : null;
  check('GET /stats/projects lists every public project with its own totals', bulk.status === 200
    && bulk.json.projects.map((p) => p.projectId).sort().join() === publicIds.filter((id) => id !== 'epic').join()
    && bulk.json.projects.every((p) => p.totals && typeof p.totals.visits === 'number') && bulkIo?.totals?.visits === 3
    && !bulk.json.projects.some((p) => p.projectId === 'epic'));

  const preflight = await fetch(`${url}/api/v1/projects/io011/visits`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://project-site.example',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  check('tracking preflight allows any origin and JSON POST', preflight.status === 204
    && preflight.headers.get('access-control-allow-origin') === '*'
    && /POST/.test(preflight.headers.get('access-control-allow-methods') || '')
    && /content-type/i.test(preflight.headers.get('access-control-allow-headers') || ''));
  const crossPost = await req(url, 'POST', '/api/v1/projects/io011/visits', {
    headers: { Origin: 'https://project-site.example' }, body: { visitorId: 'cross-origin-1', timezone: 'Asia/Shanghai' },
  });
  check('cross-origin project tracking POST gets ACAO *', crossPost.status === 201 && crossPost.headers.get('access-control-allow-origin') === '*');
  const crossGet = await req(url, 'GET', '/api/v1/projects/io011/stats', { headers: { Origin: 'https://project-site.example' } });
  check('cross-origin project stats GET gets ACAO *', crossGet.status === 200 && crossGet.headers.get('access-control-allow-origin') === '*');

  await app.close();
}

// ===========================================================================
// Project Signal: content push + country-level visitor stats
// ===========================================================================
{
  const { app, url } = await startApp();

  // Country grouping for city→project rays (coarse IP country is enough).
  app.store.recordProjectVisit({ projectId: 'io011', visitorId: 'country-cn-1', region: { countryCode: 'CN', country: 'China', region: '上海市', city: '上海', lat: 31.23, lng: 121.47, source: 'timezone' }, timezone: 'Asia/Shanghai', pathName: '/' });
  app.store.recordProjectVisit({ projectId: 'io011', visitorId: 'country-cn-2', region: { countryCode: 'CN', country: 'China', region: '北京市', city: '北京', lat: 39.9, lng: 116.4, source: 'timezone' }, timezone: 'Asia/Shanghai', pathName: '/' });
  app.store.recordProjectVisit({ projectId: 'io011', visitorId: 'country-us-1', region: { countryCode: 'US', country: 'United States', region: 'New York', city: 'New York', lat: 40.71, lng: -74, source: 'timezone' }, timezone: 'Asia/Shanghai', pathName: '/' });
  const bulk = await req(url, 'GET', '/api/v1/stats/projects');
  const bulkIo = bulk.json?.projects?.find((p) => p.projectId === 'io011');
  check('GET /stats/projects includes country-level visitor totals for rays', bulk.status === 200 && Array.isArray(bulkIo?.topCountries) && bulkIo.topCountries.length === 2
    && bulkIo.topCountries[0].countryCode === 'CN' && bulkIo.topCountries[0].visits === 2 && bulkIo.topCountries[1].countryCode === 'US' && bulkIo.topCountries[1].visits === 1,
  JSON.stringify(bulkIo?.topCountries));

  const initial = await req(url, 'GET', '/api/v1/projects/io011/content', { headers: { Origin: 'https://project-site.example' } });
  check('GET project content starts empty with revision 0', initial.status === 200 && initial.json.content === null && initial.json.revision === 0 && initial.headers.get('access-control-allow-origin') === '*');

  const sample = {
    version: 1,
    title: '测试盘面',
    blocks: [
      { kind: 'stat-grid', items: [{ label: '指数', value: '3,245.67', delta: '+0.86%', direction: 'up' }] },
      { kind: 'chart', chart: 'line', series: [{ name: '走势', points: [['09:30', 3220], ['10:00', 3231.4]] }], xLabel: '分时' },
      { kind: 'markdown', text: '**资金面**：`北向` 净流入。' },
      { kind: 'table', columns: [{ key: 'name', label: '板块' }, { key: 'pct', label: '涨跌幅', align: 'right' }], rows: [{ name: '算力', pct: '+3.2%' }] },
      { kind: 'progress', items: [{ label: '进度', value: 86 }] },
      { kind: 'list', items: [{ label: '状态', value: '运行中' }] },
    ],
  };
  const anonPut = await req(url, 'PUT', '/api/v1/projects/io011/content', { body: sample });
  check('PUT project content without a token → 401', anonPut.status === 401 && anonPut.json.error.code === 'unauthorized');
  const put1 = await req(url, 'PUT', '/api/v1/projects/io011/content', { token: TOKEN, body: sample });
  check('PUT project content requires token and returns revision 1 + ETag', put1.status === 200 && put1.json.revision === 1 && put1.json.etag === '"rev-1"' && put1.json.projectId === 'io011' && put1.headers.get('etag') === '"rev-1"', JSON.stringify({ status: put1.status, json: put1.json && { revision: put1.json.revision, etag: put1.json.etag } }));
  const chartOut = put1.json?.content?.blocks?.find((b) => b.kind === 'chart');
  check('chart points are normalized to { x, y } and blocks keep their declared kind', Array.isArray(chartOut?.series?.[0]?.points) && chartOut.series[0].points[0].x === '09:30' && chartOut.series[0].points[0].y === 3220 && chartOut.series[0].points[1].y === 3231.4 && put1.json.content.blocks.map((b) => b.kind).join(',') === 'stat-grid,chart,markdown,table,progress,list');

  const get1 = await req(url, 'GET', '/api/v1/projects/io011/content');
  check('GET project content returns the pushed payload with revision + updatedAt', get1.status === 200 && get1.json.revision === 1 && get1.json.etag === '"rev-1"' && get1.json.content.title === '测试盘面' && !!get1.json.updatedAt && get1.headers.get('etag') === '"rev-1"');
  const notModified = await req(url, 'GET', '/api/v1/projects/io011/content', { headers: { 'If-None-Match': '"rev-1"' } });
  check('GET project content supports If-None-Match → 304', notModified.status === 304 && notModified.json === null);

  const put2 = await req(url, 'PUT', '/api/v1/projects/io011/content', { token: TOKEN, body: { version: 1, title: '测试盘面 · 更新', blocks: [{ kind: 'stat-grid', items: [{ label: '指数', value: '3,300.00', delta: '+1.2%', direction: 'up' }] }] } });
  check('a second push increments revision and changes ETag', put2.status === 200 && put2.json.revision === 2 && put2.json.etag === '"rev-2"' && put2.json.etag !== put1.json.etag);
  const get2 = await req(url, 'GET', '/api/v1/projects/io011/content', { headers: { 'If-None-Match': '"rev-1"' } });
  check('stale ETag receives the newer revision', get2.status === 200 && get2.json.revision === 2 && get2.json.content.title === '测试盘面 · 更新');

  const unknownKind = await req(url, 'PUT', '/api/v1/projects/io011/content', { token: TOKEN, body: { version: 1, blocks: [{ kind: 'html', html: '<script>alert(1)</script>' }] } });
  check('raw HTML / unknown block kinds are rejected with validation details', unknownKind.status === 400 && unknownKind.json.error.code === 'validation_error' && unknownKind.json.error.details?.[0]?.path === 'blocks[0].kind', JSON.stringify(unknownKind.json));
  const badChart = await req(url, 'PUT', '/api/v1/projects/io011/content', { token: TOKEN, body: { version: 1, blocks: [{ kind: 'chart', chart: 'radar', series: [] }] } });
  check('invalid chart type is rejected', badChart.status === 400 && badChart.json.error.code === 'validation_error' && badChart.json.error.details?.[0]?.path === 'blocks[0].chart');
  const tooMany = await req(url, 'PUT', '/api/v1/projects/io011/content', { token: TOKEN, body: { version: 1, blocks: Array.from({ length: 13 }, () => ({ kind: 'markdown', text: 'x' })) } });
  check('more than 12 blocks is rejected', tooMany.status === 400 && tooMany.json.error.code === 'validation_error');
  const badUrl = await req(url, 'PUT', '/api/v1/projects/io011/content', { token: TOKEN, body: { version: 1, blocks: [{ kind: 'image', src: 'javascript:alert(1)' }] } });
  check('non-https image / javascript URLs are rejected', badUrl.status === 400 && badUrl.json.error.code === 'validation_error');
  const tooBig = await req(url, 'PUT', '/api/v1/projects/io011/content', { token: TOKEN, rawBody: JSON.stringify({ version: 1, blocks: [{ kind: 'markdown', text: 'x'.repeat(70 * 1024) }] }) });
  check('oversized content payload → 413', tooBig.status === 413 && tooBig.json.error.code === 'payload_too_large');
  const unknownProject = await req(url, 'PUT', '/api/v1/projects/not-a-real-project/content', { token: TOKEN, body: { version: 1, blocks: [{ kind: 'markdown', text: 'x' }] } });
  check('pushing content for an unknown project → 404', unknownProject.status === 404);
  const unchanged = await req(url, 'GET', '/api/v1/projects/io011/content');
  check('rejected pushes leave the last valid content untouched', unchanged.status === 200 && unchanged.json.revision === 2);

  const anonDelete = await req(url, 'DELETE', '/api/v1/projects/io011/content');
  check('DELETE project content without a token → 401', anonDelete.status === 401);
  const del = await req(url, 'DELETE', '/api/v1/projects/io011/content', { token: TOKEN });
  check('DELETE project content clears it', del.status === 200 && del.json.deleted === true && (await req(url, 'GET', '/api/v1/projects/io011/content')).json.content === null);
  const delAgain = await req(url, 'DELETE', '/api/v1/projects/io011/content', { token: TOKEN });
  check('DELETE project content is idempotent', delAgain.status === 200 && delAgain.json.deleted === false);

  const meta = await fetch(`${url}/api/v1`).then((r) => r.json());
  check('API meta advertises project content capability + endpoint', meta.capabilities.projectContent === true && meta.endpoints.projectContent === '/api/v1/projects/{id}/content');

  await app.close();
}

console.log(`\nSUMMARY ${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
