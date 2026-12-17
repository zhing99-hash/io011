// Shared helpers for the ATLAS API server: errors, HTTP I/O, hashing, rates.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function sendJson(res, status, payload, headers = {}) {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    ...headers,
  });
  if (res.req?.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

export async function readJsonBody(req, limitBytes = 32 * 1024) {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') {
    throw new HttpError(415, 'unsupported_media_type', 'Content-Type 必须是 application/json。');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > limitBytes) {
      throw new HttpError(413, 'payload_too_large', `请求体不能超过 ${limitBytes} 字节。`);
    }
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not an object');
    }
    return parsed;
  } catch {
    throw new HttpError(400, 'validation_error', '请求体不是合法的 JSON 对象。');
  }
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function hmacHex(secret, value) {
  return crypto.createHmac('sha256', String(secret)).update(String(value)).digest('hex');
}

export function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('base64url');
}

/** YYYY-MM-DD in a given IANA timezone (default Asia/Shanghai). */
export function dayString(timeZone = 'Asia/Shanghai', date = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(date);
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function isPrivateIp(ip) {
  if (!ip) return true;
  let value = String(ip).trim().toLowerCase();
  if (value.startsWith('::ffff:')) value = value.slice(7);
  if (value === '::1' || value === '127.0.0.1' || value === 'localhost') return true;
  if (value.startsWith('10.') || value.startsWith('127.')) return true;
  if (value.startsWith('192.168.')) return true;
  if (value.startsWith('169.254.')) return true;
  const m = value.match(/^172\.(\d+)\./);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  if (value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80:')) return true;
  if (!/^[0-9a-f:.]+$/.test(value)) return true;
  return false;
}

export function getClientIp(req, trustProxy = false) {
  const raw = trustProxy
    ? String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.socket.remoteAddress || '')
    : String(req.socket.remoteAddress || '');
  const first = raw.split(',')[0].trim();
  return first.replace(/^::ffff:/i, '') || 'unknown';
}

export function atomicWriteJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
}

/** Tiny in-memory sliding-window limiter. Buckets are keyed by hashed IP/token. */
export function createRateLimiter({ windowMs = 3600_000, max = 60 } = {}) {
  const buckets = new Map();
  return {
    hit(key, now = Date.now()) {
      const cutoff = now - windowMs;
      let times = buckets.get(key);
      if (!times) {
        times = [];
        buckets.set(key, times);
      }
      while (times.length && times[0] <= cutoff) times.shift();
      if (times.length >= max) {
        const retryAfter = Math.max(1, Math.ceil((times[0] + windowMs - now) / 1000));
        return { allowed: false, remaining: 0, retryAfter };
      }
      times.push(now);
      if (buckets.size > 5000) {
        for (const [k, v] of buckets) {
          if (!v.length || v[v.length - 1] <= cutoff) buckets.delete(k);
        }
      }
      return { allowed: true, remaining: max - times.length, retryAfter: 0 };
    },
    reset() { buckets.clear(); },
  };
}

export function isHttpsUrl(value, maxLength = 500) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return false;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' && !!url.hostname;
  } catch {
    return false;
  }
}

export function isLocalAssetPath(value) {
  return typeof value === 'string'
    && value.length <= 200
    && /^\/[A-Za-z0-9._/-]+$/.test(value)
    && !value.includes('..')
    && !value.startsWith('//');
}

export function truncate(value, max) {
  const text = typeof value === 'string' ? value : '';
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
