// ATLAS HTTP server: static showcase + versioned JSON API (/api/v1).
// Zero external runtime dependencies (Node >= 22.5 for node:sqlite).

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { ProjectRegistry, normalizeProjectId } from './projects.mjs';
import { VisitStore } from './store.mjs';
import { createGeoResolver } from './geo.mjs';
import { validateProjectContent } from './content.mjs';
import {
  HttpError, sendJson, readJsonBody, hmacHex, sha256Hex, safeEqual, getClientIp,
  createRateLimiter, randomToken,
} from './util.mjs';

const API_VERSION = '1.0.0';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};
const BOT_RE = /(bot\b|crawler|spider|slurp|bingpreview|facebookexternalhit|yandex|baiduspider|semrush|ahrefs)/i;
const PUBLIC_TRACK_RE = /^\/api\/v1\/projects\/[^/]+\/(?:visits|stats)$/;
// The portal's three web origins are independent of editable project URLs
// (which may point to GitHub). Only the gateway decides when intake goes live.
const VISIT_SITES = new Map([
  ['sttp', { origin: 'https://sttp.io011.com', path: '/demo/' }],
  ['epic', { origin: 'https://epic.io011.com', path: '/' }],
  ['ashares-pk', { origin: 'https://agu.io011.com', path: '/' }],
]);
const SITE_ORIGINS = new Set([...VISIT_SITES.values()].map((site) => site.origin));
const ICON_MAX_BYTES = Math.floor(1.5 * 1024 * 1024);
const ICON_TYPES = {
  png: { ext: 'png', mime: 'image/png' },
  jpeg: { ext: 'jpg', mime: 'image/jpeg' },
  jpg: { ext: 'jpg', mime: 'image/jpeg' },
  webp: { ext: 'webp', mime: 'image/webp' },
};

function iconLooksValid(kind, buffer) {
  if (kind === 'png') {
    return buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
      && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a;
  }
  if (kind === 'jpeg' || kind === 'jpg') {
    return buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (kind === 'webp') {
    return buffer.length > 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
      && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

/** Decode an image data URL for icon uploads (PNG / JPEG / WebP, max 1.5 MB). */
function decodeIconDataUrl(data) {
  const fail = (message) => new HttpError(400, 'validation_error', message, [{ field: 'data', message }]);
  if (typeof data !== 'string') throw fail('data 必须是图片 Data URL 字符串。');
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(data.trim());
  if (!match) throw fail('仅支持 PNG、JPEG 或 WebP 的 base64 Data URL。');
  const kind = match[1].toLowerCase();
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buffer.length < 32) throw fail('图片内容为空或损坏。');
  if (buffer.length > ICON_MAX_BYTES) throw fail('图标不能超过 1.5 MB。');
  if (!iconLooksValid(kind, buffer)) throw fail('图片内容与声明的类型不匹配，已拒绝。');
  return { buffer, ...ICON_TYPES[kind] };
}

function parseBooleanParam(value) {
  if (value === null) return null;
  return value === '1' || value === 'true' || value === 'yes';
}

function parseLimit(value) {
  if (value === null) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.min(100, Math.floor(n));
}

function isSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const o = new URL(origin);
    const host = String(req.headers.host || '').toLowerCase();
    return o.host.toLowerCase() === host;
  } catch {
    return false;
  }
}

function corsHeaders(req, config, { write = false } = {}) {
  const origin = req.headers.origin;
  if (!origin) return {};
  if (!write) {
    return { 'Access-Control-Allow-Origin': '*', Vary: 'Origin' };
  }
  const allowed = isSameOrigin(req) || config.corsOrigins.includes(origin);
  if (!allowed) return null;
  return {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  };
}

function apiErrorHeaders(req, config, write) {
  const cors = corsHeaders(req, config, { write });
  if (write && cors === null) {
    return { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  }
  return { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(cors || {}) };
}

function projectVisitTarget(req, pathname, registry) {
  if (req.method !== 'POST' && req.method !== 'OPTIONS') return null;
  const match = /^\/api\/v1\/projects\/([^/]+)\/visits$/.exec(pathname);
  if (!match) return null;
  let rawId;
  try { rawId = decodeURIComponent(match[1]); } catch {
    throw new HttpError(400, 'validation_error', '项目 ID 编码有误。');
  }
  const id = normalizeProjectId(rawId);
  if (!registry.get(id)) throw new HttpError(404, 'not_found', '项目不存在或已隐藏。');
  const site = VISIT_SITES.get(id);
  const origin = req.headers.origin;
  // Preserve the generic standalone tracker outside the three reserved pairs.
  if (!site && !SITE_ORIGINS.has(origin)) return { id };
  if (!site || origin !== site.origin || req.url !== `/api/v1/projects/${id}/visits`) {
    throw new HttpError(403, 'forbidden_origin', '上报来源与项目不匹配。');
  }
  if (req.method === 'OPTIONS' && (req.headers['access-control-request-method'] !== 'POST'
    || req.headers['access-control-request-headers']?.trim().toLowerCase() !== 'content-type')) {
    throw new HttpError(403, 'forbidden_origin', '仅支持 JSON 格式的 POST 上报。');
  }
  return { id, site };
}

export function createAtlasServer(options = {}) {
  const root = options.root || process.cwd();
  const config = { ...loadConfig(root), ...(options.config || {}) };
  const registry = options.registry || new ProjectRegistry({
    root: config.root,
    dataDir: config.dataDir,
    githubUser: config.githubUser,
    githubToken: config.githubToken,
  });
  registry.init();

  const store = options.store || new VisitStore({
    dbPath: path.join(config.dataDir, 'atlas.sqlite'),
    salt: config.hashSalt,
    timezone: config.timezone,
  });
  const geo = options.geo || createGeoResolver(config);
  const visitLimiter = createRateLimiter({ windowMs: 3600_000, max: config.visitRateLimitPerHour });
  const pushLimiter = createRateLimiter({ windowMs: 3600_000, max: config.pushRateLimitPerHour });

  const docsFile = path.join(root, 'docs', 'INTEGRATION.md');
  const openapiFile = path.join(root, 'docs', 'openapi.json');

  function requirePush(req) {
    if (!config.pushToken) {
      throw new HttpError(503, 'push_disabled', '推送接口未启用：服务端尚未配置 ATLAS_PUSH_TOKEN。');
    }
    const header = String(req.headers.authorization || '');
    const match = /^Bearer\s+(.+)$/i.exec(header);
    const supplied = match ? match[1].trim() : '';
    if (!supplied || !safeEqual(supplied, config.pushToken)) {
      const err = new HttpError(401, 'unauthorized', '缺少或错误的推送令牌（Authorization: Bearer <token>）。');
      err.wwwAuthenticate = true;
      throw err;
    }
    const limit = pushLimiter.hit(sha256Hex(`push:${supplied}`));
    if (!limit.allowed) {
      const err = new HttpError(429, 'rate_limited', '推送请求过于频繁，请稍后重试。');
      err.retryAfter = limit.retryAfter;
      throw err;
    }
  }

  function metaPayload() {
    return {
      name: 'io011-atlas-api',
      apiVersion: 'v1',
      version: API_VERSION,
      brand: 'io011.com · 第三结点',
      product: '城市光链 · ORBITAL ATLAS',
      capabilities: {
        projects: true,
        projectPush: !!config.pushToken,
        projectManage: true,
        iconUpload: true,
        githubSync: true,
        visits: true,
        projectStats: true,
        projectContent: true,
        edgeGeoHeaders: config.trustGeoHeaders,
      },
      docs: {
        integration: '/docs/INTEGRATION.md',
        openapi: '/api/v1/openapi.json',
      },
      endpoints: {
        projects: '/api/v1/projects',
        manageProjects: '/api/v1/manage/projects',
        uploadIcon: '/api/v1/uploads/icon',
        visits: '/api/v1/visits',
        visitsSummary: '/api/v1/visits/summary',
        projectVisits: '/api/v1/projects/{id}/visits',
        projectStats: '/api/v1/projects/{id}/stats',
        projectStatsAll: '/api/v1/stats/projects',
        projectContent: '/api/v1/projects/{id}/content',
        tracker: '/tracker.js',
      },
      projects: {
        total: registry.list({ includeHidden: true }).meta.total,
        github: registry.meta().github,
      },
      generatedAt: new Date().toISOString(),
    };
  }

  async function handleApi(req, res, url) {
    const pathname = url.pathname.replace(/\/+$/, '') || '/api/v1';
    const method = req.method || 'GET';
    const isWrite = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
    const publicTracking = PUBLIC_TRACK_RE.test(pathname);
    const projectVisitMatch = projectVisitTarget(req, pathname, registry);
    const origin = projectVisitMatch?.site?.origin;
    const siteHeaders = origin && { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };

    // CORS preflight
    if (method === 'OPTIONS') {
      const cors = siteHeaders || corsHeaders(req, config, { write: !publicTracking });
      const headers = cors || {};
      if (publicTracking) {
        headers['Access-Control-Allow-Headers'] = 'Content-Type';
        headers['Access-Control-Allow-Methods'] = siteHeaders ? 'POST, OPTIONS' : 'GET, POST, OPTIONS';
      }
      res.writeHead(204, {
        ...headers,
        'Access-Control-Max-Age': '600',
        'Cache-Control': 'no-store',
      });
      res.end();
      return;
    }

    const baseHeaders = siteHeaders || corsHeaders(req, config, { write: isWrite && !publicTracking });
    if (baseHeaders === null) {
      throw new HttpError(403, 'forbidden_origin', '该 Origin 不在 CORS_ORIGINS 白名单中。');
    }

    // --- meta / discovery ---------------------------------------------------
    if ((pathname === '/api/v1' || pathname === '/api/v1/meta') && (method === 'GET' || method === 'HEAD')) {
      sendJson(res, 200, metaPayload(), baseHeaders);
      return;
    }
    if (pathname === '/api/v1/openapi.json' && (method === 'GET' || method === 'HEAD')) {
      try {
        const spec = JSON.parse(fs.readFileSync(openapiFile, 'utf8'));
        sendJson(res, 200, spec, baseHeaders);
      } catch {
        throw new HttpError(404, 'not_found', 'OpenAPI 文档尚未生成。');
      }
      return;
    }
    if (pathname === '/api/v1/health' && (method === 'GET' || method === 'HEAD')) {
      sendJson(res, 200, {
        ok: true,
        apiVersion: 'v1',
        projects: registry.list({ includeHidden: true }).meta.total,
        time: new Date().toISOString(),
      }, baseHeaders);
      return;
    }

    // --- management ---------------------------------------------------------
    if (pathname === '/api/v1/manage/projects' && (method === 'GET' || method === 'HEAD')) {
      requirePush(req);
      const { projects, meta } = registry.listForManage();
      sendJson(res, 200, {
        projects,
        meta: {
          ...meta,
          pushEnabled: !!config.pushToken,
          generatedAt: new Date().toISOString(),
        },
      }, baseHeaders);
      return;
    }
    if (pathname === '/api/v1/uploads/icon' && method === 'POST') {
      requirePush(req);
      const body = await readJsonBody(req, 3 * 1024 * 1024);
      const image = decodeIconDataUrl(body.data);
      const hash = sha256Hex(image.buffer).slice(0, 24);
      const filename = `${hash}.${image.ext}`;
      const dir = path.join(config.dataDir, 'uploads', 'icons');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, filename);
      if (!fs.existsSync(file)) fs.writeFileSync(file, image.buffer);
      sendJson(res, 201, {
        url: `/uploads/icons/${filename}`,
        bytes: image.buffer.length,
        contentType: image.mime,
      }, baseHeaders);
      return;
    }

    // --- per-project visitor stats (embedded /tracker.js, public) -----------
    if (projectVisitMatch && method === 'POST') {
      const { id, site } = projectVisitMatch;
      const body = await readJsonBody(req, 8 * 1024);
      const ip = getClientIp(req, config.trustProxy);
      const ipKey = hmacHex(store.salt || randomToken(8), `ip:${ip}`);
      const limit = visitLimiter.hit(ipKey);
      if (!limit.allowed) {
        const err = new HttpError(429, 'rate_limited', '访问上报过于频繁，请稍后再试。');
        err.retryAfter = limit.retryAfter;
        throw err;
      }
      const ua = String(req.headers['user-agent'] || '').slice(0, 300);
      if (BOT_RE.test(ua)) {
        sendJson(res, 202, { recorded: false, reason: 'bot', projectId: id, stats: store.projectSummary(id) }, baseHeaders);
        return;
      }
      const visitorId = typeof body.visitorId === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(body.visitorId)
        ? body.visitorId : '';
      const timezone = typeof body.timezone === 'string' ? body.timezone.slice(0, 64) : '';
      const pathName = typeof body.path === 'string' ? body.path.slice(0, 200) : '/';
      const referrer = typeof body.referrer === 'string' ? body.referrer.slice(0, 300) : '';
      const region = await geo.resolve({ headers: req.headers, ip, timezone, locale: body.locale });
      const visit = store.recordProjectVisit({
        projectId: id, visitorId, ip, userAgent: ua, region, timezone,
        pathName: site ? site.path : pathName, referrer: site ? '' : referrer,
      });
      sendJson(res, 201, { recorded: true, projectId: id, visit, stats: store.projectSummary(id) }, baseHeaders);
      return;
    }
    const projectStatsMatch = /^\/api\/v1\/projects\/([^/]+)\/stats$/.exec(pathname);
    if (projectStatsMatch && (method === 'GET' || method === 'HEAD')) {
      const id = normalizeProjectId(decodeURIComponent(projectStatsMatch[1]));
      const project = registry.get(id);
      if (!project) throw new HttpError(404, 'not_found', `项目 ${id} 不存在。`);
      const summary = store.projectSummary(id);
      sendJson(res, 200, {
        projectId: id,
        name: project.name,
        url: project.url,
        ...summary,
      }, baseHeaders);
      return;
    }
    const projectContentMatch = /^\/api\/v1\/projects\/([^/]+)\/content$/.exec(pathname);
    if (projectContentMatch) {
      const id = normalizeProjectId(decodeURIComponent(projectContentMatch[1]));
      const project = registry.get(id);
      if (!project) throw new HttpError(404, 'not_found', `项目 ${id} 不存在。`);
      if (method === 'GET' || method === 'HEAD') {
        const record = store.getProjectContent(id);
        if (!record) {
          sendJson(res, 200, { projectId: id, content: null, revision: 0, updatedAt: null, etag: null }, baseHeaders);
          return;
        }
        const headers = { ...baseHeaders, ETag: record.etag, 'Cache-Control': 'no-cache' };
        if (String(req.headers['if-none-match'] || '') === record.etag) {
          res.writeHead(304, headers);
          res.end();
          return;
        }
        sendJson(res, 200, {
          projectId: id,
          revision: record.revision,
          updatedAt: record.updatedAt,
          etag: record.etag,
          content: record.content,
        }, headers);
        return;
      }
      if (method === 'PUT') {
        requirePush(req);
        const body = await readJsonBody(req, 64 * 1024);
        const content = validateProjectContent(body);
        const record = store.putProjectContent(id, content);
        sendJson(res, 200, { projectId: id, ...record }, { ...baseHeaders, ETag: record.etag });
        return;
      }
      if (method === 'DELETE') {
        requirePush(req);
        const record = store.deleteProjectContent(id);
        sendJson(res, 200, { projectId: id, ...record }, baseHeaders);
        return;
      }
    }
    if (pathname === '/api/v1/stats/projects' && (method === 'GET' || method === 'HEAD')) {
      const { projects } = registry.list();
      const summaries = projects.map((project) => {
        const summary = store.projectSummary(project.id);
        return {
          projectId: project.id,
          name: project.name,
          url: project.url,
          siteOrigin: VISIT_SITES.get(project.id)?.origin ?? null,
          totals: summary.totals,
          topCountries: summary.topCountries,
          lastVisitAt: summary.lastVisitAt,
        };
      });
      sendJson(res, 200, {
        generatedAt: new Date().toISOString(),
        timezone: store.timezone,
        projects: summaries,
      }, baseHeaders);
      return;
    }

    // --- projects -----------------------------------------------------------
    if (pathname === '/api/v1/projects' && method === 'GET') {
      const featured = parseBooleanParam(url.searchParams.get('featured'));
      const limit = parseLimit(url.searchParams.get('limit'));
      const { projects, meta } = registry.list({ featured, limit });
      sendJson(res, 200, {
        projects,
        meta: {
          total: meta.total,
          returned: projects.length,
          pushEnabled: !!config.pushToken,
          github: meta.github,
          generatedAt: new Date().toISOString(),
        },
      }, baseHeaders);
      return;
    }
    if (pathname === '/api/v1/projects/sync' && method === 'POST') {
      requirePush(req);
      const sync = await registry.syncGithub();
      sendJson(res, 200, { sync, meta: registry.meta() }, baseHeaders);
      return;
    }
    const projectMatch = /^\/api\/v1\/projects\/([^/]+)$/.exec(pathname);
    if (projectMatch) {
      const rawId = decodeURIComponent(projectMatch[1]);
      if (method === 'GET' || method === 'HEAD') {
        const id = normalizeProjectId(rawId);
        const project = registry.get(id);
        if (!project) throw new HttpError(404, 'not_found', `项目 ${id} 不存在。`);
        sendJson(res, 200, { project }, baseHeaders);
        return;
      }
      if (method === 'PUT') {
        requirePush(req);
        const body = await readJsonBody(req, 32 * 1024);
        const result = registry.put(rawId, body);
        sendJson(res, result.replaced ? 200 : 201, result, baseHeaders);
        return;
      }
      if (method === 'PATCH') {
        requirePush(req);
        const body = await readJsonBody(req, 32 * 1024);
        const result = registry.patch(rawId, body);
        sendJson(res, 200, result, baseHeaders);
        return;
      }
      if (method === 'DELETE') {
        requirePush(req);
        const result = registry.remove(rawId);
        sendJson(res, 200, result, baseHeaders);
        return;
      }
    }

    // --- visits -------------------------------------------------------------
    if (pathname === '/api/v1/visits' && method === 'POST') {
      const body = await readJsonBody(req, 8 * 1024);
      const ip = getClientIp(req, config.trustProxy);
      const ipKey = hmacHex(store.salt || randomToken(8), `ip:${ip}`);
      const limit = visitLimiter.hit(ipKey);
      if (!limit.allowed) {
        const err = new HttpError(429, 'rate_limited', '访问上报过于频繁，请稍后再试。');
        err.retryAfter = limit.retryAfter;
        throw err;
      }
      const ua = String(req.headers['user-agent'] || '').slice(0, 300);
      if (BOT_RE.test(ua)) {
        // Crawlers and link previews do not count as visitors.
        sendJson(res, 202, { recorded: false, reason: 'bot', stats: store.summary() }, baseHeaders);
        return;
      }
      const visitorId = typeof body.visitorId === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(body.visitorId)
        ? body.visitorId : '';
      const timezone = typeof body.timezone === 'string' ? body.timezone.slice(0, 64) : '';
      const pathName = typeof body.path === 'string' ? body.path.slice(0, 200) : '/';
      const referrer = typeof body.referrer === 'string' ? body.referrer.slice(0, 300) : '';

      const region = await geo.resolve({ headers: req.headers, ip, timezone, locale: body.locale });
      const visit = store.recordVisit({
        visitorId, ip, userAgent: ua, region, timezone, pathName, referrer,
      });
      sendJson(res, 201, { recorded: true, visit, stats: store.summary() }, baseHeaders);
      return;
    }
    if (pathname === '/api/v1/visits/summary' && (method === 'GET' || method === 'HEAD')) {
      sendJson(res, 200, store.summary(), baseHeaders);
      return;
    }

    throw new HttpError(404, 'not_found', `接口不存在：${method} ${url.pathname}`);
  }

  function errorResponse(res, err, req, config, url) {
    const isWrite = req.method !== 'GET' && req.method !== 'HEAD';
    const pathname = (url?.pathname || '').replace(/\/+$/, '');
    const headers = apiErrorHeaders(req, config, isWrite && !PUBLIC_TRACK_RE.test(pathname));
    if (isWrite && PUBLIC_TRACK_RE.test(pathname) && pathname.endsWith('/visits')) {
      if (err.code === 'forbidden_origin') delete headers['Access-Control-Allow-Origin'];
      else if (SITE_ORIGINS.has(req.headers.origin)) headers['Access-Control-Allow-Origin'] = req.headers.origin;
    }
    if (err instanceof HttpError) {
      if (err.wwwAuthenticate) headers['WWW-Authenticate'] = 'Bearer realm="atlas-push"';
      if (err.retryAfter) headers['Retry-After'] = String(err.retryAfter);
      sendJson(res, err.status, {
        error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
      }, headers);
      return;
    }
    console.error('[atlas] unhandled API error', err);
    sendJson(res, 500, { error: { code: 'internal_error', message: '服务器内部错误。' } }, headers);
  }

  function serveStatic(req, res, url) {
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad request');
      return;
    }
    if (pathname === '/' || pathname === '') pathname = '/index.html';
    const abs = path.normalize(path.join(config.distDir, pathname));
    const inside = abs === config.distDir || abs.startsWith(config.distDir + path.sep);
    if (!inside) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    let file = abs;
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (path.extname(pathname)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      file = path.join(config.distDir, 'index.html');
      if (!fs.existsSync(file)) {
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('dist/index.html is missing. Run "pnpm build" first.');
        return;
      }
    }
    const ext = path.extname(file).toLowerCase();
    const stat = fs.statSync(file);
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    };
    // Anonymous cross-origin script loading with subresource integrity.
    if (pathname === '/tracker.js') headers['Access-Control-Allow-Origin'] = '*';
    if (ext === '.html') {
      headers['Cache-Control'] = 'no-cache';
      headers['Content-Security-Policy'] = [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' https: data:",
        "font-src 'self'",
        "connect-src 'self'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
      ].join('; ');
    } else if (file.includes(`${path.sep}assets${path.sep}`)) {
      headers['Cache-Control'] = 'public, max-age=31536000, immutable';
    } else {
      headers['Cache-Control'] = 'no-cache';
    }
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(file).pipe(res);
  }

  function serveUpload(req, res, pathname) {
    const match = /^\/uploads\/icons\/([a-f0-9]{24}\.(?:png|jpg|webp))$/.exec(pathname);
    const notFound = () => {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    };
    if (!match) {
      notFound();
      return;
    }
    const file = path.join(config.dataDir, 'uploads', 'icons', match[1]);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      notFound();
      return;
    }
    const stat = fs.statSync(file);
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
      'Referrer-Policy': 'no-referrer',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(file).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad request');
      return;
    }
    try {
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        await handleApi(req, res, url);
        return;
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname.startsWith('/uploads/')) {
        serveUpload(req, res, url.pathname);
        return;
      }
      if (req.method === 'GET' && url.pathname === '/health') {
        sendJson(res, 200, { ok: true, apiVersion: 'v1', projects: registry.list({ includeHidden: true }).meta.total, time: new Date().toISOString() });
        return;
      }
      if (req.method === 'GET' && (url.pathname === '/docs/INTEGRATION.md' || url.pathname === '/docs/')) {
        try {
          const md = fs.readFileSync(docsFile, 'utf8');
          res.writeHead(200, {
            'Content-Type': 'text/markdown; charset=utf-8',
            'Cache-Control': 'no-cache',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
          });
          res.end(md);
        } catch {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('docs/INTEGRATION.md not found');
        }
        return;
      }
      if (req.method === 'GET' && url.pathname === '/docs/openapi.json') {
        try {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
          res.end(fs.readFileSync(openapiFile));
        } catch {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('docs/openapi.json not found');
        }
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
        res.end('Method not allowed');
        return;
      }
      serveStatic(req, res, url);
    } catch (err) {
      if (url.pathname.startsWith('/api/')) {
        errorResponse(res, err, req, config, url);
      } else {
        console.error('[atlas] request error', err);
        if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Server error');
      }
    }
  });

  // Background GitHub refresh; never blocks startup.
  let timer = null;
  let kickoff = null;
  if (config.githubSyncMinutes > 0) {
    const intervalMs = Math.max(1, config.githubSyncMinutes) * 60_000;
    const last = registry.githubSyncedAt ? Date.parse(registry.githubSyncedAt) : 0;
    if (!Number.isFinite(last) || Date.now() - last > intervalMs) {
      kickoff = setTimeout(() => {
        registry.syncGithub().catch((err) => console.warn(`[atlas] GitHub sync failed: ${err.message}`));
      }, 1200);
      kickoff.unref?.();
    }
    timer = setInterval(() => {
      registry.syncGithub().catch((err) => console.warn(`[atlas] GitHub sync failed: ${err.message}`));
    }, intervalMs);
    timer.unref?.();
  }

  return {
    server,
    config,
    registry,
    store,
    geo,
    async listen() {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, config.host, resolve);
      });
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : config.port;
      return { url: `http://${config.host}:${port}`, port };
    },
    async close() {
      if (kickoff) clearTimeout(kickoff);
      if (timer) clearInterval(timer);
      await new Promise((resolve) => server.close(() => resolve()));
      store.close();
    },
  };
}
