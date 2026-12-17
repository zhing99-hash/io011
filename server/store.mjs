// SQLite visit store (Node's built-in node:sqlite, zero external dependencies).
// Only coarse region data + salted hashes are stored; raw IPs never hit the DB.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dayString, hmacHex, randomToken } from './util.mjs';

export class VisitStore {
  constructor({ dbPath, salt = '', timezone = 'Asia/Shanghai' }) {
    this.dbPath = dbPath;
    this.timezone = timezone;
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS visits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        day TEXT NOT NULL,
        visitor_hash TEXT NOT NULL,
        country_code TEXT,
        country TEXT,
        region TEXT,
        city TEXT,
        lat REAL,
        lng REAL,
        geo_source TEXT,
        timezone TEXT,
        path TEXT,
        referrer TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_visits_day ON visits(day);
      CREATE INDEX IF NOT EXISTS idx_visits_region ON visits(country_code, region);
      CREATE TABLE IF NOT EXISTS project_visits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        day TEXT NOT NULL,
        visitor_hash TEXT NOT NULL,
        country_code TEXT,
        country TEXT,
        region TEXT,
        city TEXT,
        lat REAL,
        lng REAL,
        geo_source TEXT,
        timezone TEXT,
        path TEXT,
        referrer TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_project_visits_project ON project_visits(project_id, day);
      CREATE INDEX IF NOT EXISTS idx_project_visits_unique ON project_visits(project_id, visitor_hash);
      CREATE TABLE IF NOT EXISTS project_content (
        project_id TEXT PRIMARY KEY,
        revision INTEGER NOT NULL,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        etag TEXT NOT NULL
      );
    `);

    if (salt) {
      this.salt = String(salt);
    } else {
      const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get('hash_salt');
      if (row?.value) {
        this.salt = row.value;
      } else {
        this.salt = randomToken(24);
        this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('hash_salt', this.salt);
      }
    }
  }

  /**
   * Record one page visit. `visitorId` is a random client id from localStorage;
   * when absent, a salted hash of IP + user agent is used for unique counts.
   */
  recordVisit({ visitorId = '', ip = '', userAgent = '', region = null, timezone = '', pathName = '/', referrer = '' }) {
    const now = new Date();
    const day = dayString(this.timezone, now);
    const identity = visitorId ? `visitor:${visitorId}` : `fallback:${ip}|${userAgent}`;
    const visitorHash = hmacHex(this.salt, identity);

    const info = this.db.prepare(`
      INSERT INTO visits
        (created_at, day, visitor_hash, country_code, country, region, city, lat, lng, geo_source, timezone, path, referrer)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      now.toISOString(),
      day,
      visitorHash,
      region?.countryCode || null,
      region?.country || null,
      region?.region || null,
      region?.city || null,
      typeof region?.lat === 'number' ? region.lat : null,
      typeof region?.lng === 'number' ? region.lng : null,
      region?.source || 'unknown',
      String(timezone || '').slice(0, 64) || null,
      String(pathName || '/').slice(0, 200),
      String(referrer || '').slice(0, 300) || null,
    );

    return { id: Number(info.lastInsertRowid), createdAt: now.toISOString(), region: region || null };
  }

  summary() {
    const now = new Date();
    const today = dayString(this.timezone, now);

    const total = this.db.prepare(`
      SELECT COUNT(*) AS visits, COUNT(DISTINCT visitor_hash) AS uniqueVisitors FROM visits
    `).get();
    const day = this.db.prepare(`
      SELECT COUNT(*) AS visits, COUNT(DISTINCT visitor_hash) AS uniqueVisitors
      FROM visits WHERE day = ?
    `).get(today);
    const regionCount = this.db.prepare(`
      SELECT COUNT(*) AS regions FROM (
        SELECT DISTINCT country_code, IFNULL(region, ''), IFNULL(city, '')
        FROM visits WHERE country_code IS NOT NULL AND country_code <> ''
      )
    `).get();
    const regionRows = this.db.prepare(`
      SELECT country_code AS countryCode, country, region, city,
             COUNT(*) AS visits, COUNT(DISTINCT visitor_hash) AS visitors
      FROM visits
      WHERE country_code IS NOT NULL AND country_code <> ''
      GROUP BY country_code, region, city
      ORDER BY visits DESC, visitors DESC
      LIMIT 8
    `).all();

    return {
      generatedAt: now.toISOString(),
      timezone: this.timezone,
      totals: {
        visits: Number(total.visits) || 0,
        uniqueVisitors: Number(total.uniqueVisitors) || 0,
        todayVisits: Number(day.visits) || 0,
        todayUnique: Number(day.uniqueVisitors) || 0,
        regions: Number(regionCount.regions) || 0,
      },
      topRegions: regionRows.map((r) => ({
        key: `${r.countryCode}|${r.region || ''}|${r.city || ''}`,
        countryCode: r.countryCode || null,
        country: r.country || null,
        region: r.region || null,
        city: r.city || null,
        visits: Number(r.visits) || 0,
        visitors: Number(r.visitors) || 0,
      })),
    };
  }

  /**
   * Record a visit on a project's own site (sent by /tracker.js embedded in
   * that project). Kept separate from the showcase's own `visits` table.
   */
  recordProjectVisit({ projectId, visitorId = '', ip = '', userAgent = '', region = null, timezone = '', pathName = '/', referrer = '' }) {
    const id = String(projectId || '').trim().toLowerCase();
    if (!id) throw new Error('projectId is required');
    const now = new Date();
    const day = dayString(this.timezone, now);
    const identity = visitorId ? `visitor:${visitorId}` : `fallback:${ip}|${userAgent}`;
    // Per-project hash keeps unique visitors scoped to the project.
    const visitorHash = hmacHex(this.salt, `project:${id}:${identity}`);

    const info = this.db.prepare(`
      INSERT INTO project_visits
        (project_id, created_at, day, visitor_hash, country_code, country, region, city, lat, lng, geo_source, timezone, path, referrer)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      now.toISOString(),
      day,
      visitorHash,
      region?.countryCode || null,
      region?.country || null,
      region?.region || null,
      region?.city || null,
      typeof region?.lat === 'number' ? region.lat : null,
      typeof region?.lng === 'number' ? region.lng : null,
      region?.source || 'unknown',
      String(timezone || '').slice(0, 64) || null,
      String(pathName || '/').slice(0, 200),
      String(referrer || '').slice(0, 300) || null,
    );

    return { id: Number(info.lastInsertRowid), createdAt: now.toISOString(), region: region || null };
  }

  projectSummary(projectId) {
    const id = String(projectId || '').trim().toLowerCase();
    const now = new Date();
    const today = dayString(this.timezone, now);
    const total = this.db.prepare(`
      SELECT COUNT(*) AS visits, COUNT(DISTINCT visitor_hash) AS uniqueVisitors
      FROM project_visits WHERE project_id = ?
    `).get(id);
    const day = this.db.prepare(`
      SELECT COUNT(*) AS visits, COUNT(DISTINCT visitor_hash) AS uniqueVisitors
      FROM project_visits WHERE project_id = ? AND day = ?
    `).get(id, today);
    const regionCount = this.db.prepare(`
      SELECT COUNT(*) AS regions FROM (
        SELECT DISTINCT country_code, IFNULL(region, ''), IFNULL(city, '')
        FROM project_visits
        WHERE project_id = ? AND country_code IS NOT NULL AND country_code <> ''
      )
    `).get(id);
    const regionRows = this.db.prepare(`
      SELECT country_code AS countryCode, country, region, city,
             COUNT(*) AS visits, COUNT(DISTINCT visitor_hash) AS visitors
      FROM project_visits
      WHERE project_id = ? AND country_code IS NOT NULL AND country_code <> ''
      GROUP BY country_code, region, city
      ORDER BY visits DESC, visitors DESC
      LIMIT 5
    `).all(id);
    const last = this.db.prepare('SELECT MAX(created_at) AS lastVisitAt FROM project_visits WHERE project_id = ?').get(id);
    const countryRows = this.db.prepare(`
      SELECT country_code AS countryCode, country,
             COUNT(*) AS visits, COUNT(DISTINCT visitor_hash) AS visitors
      FROM project_visits
      WHERE project_id = ? AND country_code IS NOT NULL AND country_code <> ''
      GROUP BY country_code, country
      ORDER BY visits DESC, visitors DESC
      LIMIT 5
    `).all(id);

    return {
      generatedAt: now.toISOString(),
      timezone: this.timezone,
      totals: {
        visits: Number(total.visits) || 0,
        uniqueVisitors: Number(total.uniqueVisitors) || 0,
        todayVisits: Number(day.visits) || 0,
        todayUnique: Number(day.uniqueVisitors) || 0,
        regions: Number(regionCount.regions) || 0,
      },
      topRegions: regionRows.map((r) => ({
        key: `${r.countryCode}|${r.region || ''}|${r.city || ''}`,
        countryCode: r.countryCode || null,
        country: r.country || null,
        region: r.region || null,
        city: r.city || null,
        visits: Number(r.visits) || 0,
        visitors: Number(r.visitors) || 0,
      })),
      topCountries: countryRows.map((r) => ({
        countryCode: r.countryCode || null,
        country: r.country || null,
        visits: Number(r.visits) || 0,
        visitors: Number(r.visitors) || 0,
      })),
      lastVisitAt: last?.lastVisitAt || null,
    };
  }

  // --- per-project pushed content (Project Signal) -------------------------
  getProjectContent(projectId) {
    const id = String(projectId || '').trim().toLowerCase();
    const row = this.db.prepare('SELECT revision, payload, updated_at, etag FROM project_content WHERE project_id = ?').get(id);
    if (!row) return null;
    let content = null;
    try { content = JSON.parse(row.payload); } catch { content = null; }
    return {
      revision: Number(row.revision) || 0,
      updatedAt: row.updated_at || null,
      etag: row.etag || null,
      content,
    };
  }

  putProjectContent(projectId, content) {
    const id = String(projectId || '').trim().toLowerCase();
    const now = new Date().toISOString();
    const current = this.db.prepare('SELECT revision FROM project_content WHERE project_id = ?').get(id);
    const revision = (Number(current?.revision) || 0) + 1;
    const etag = `"rev-${revision}"`;
    const payload = JSON.stringify(content);
    this.db.prepare(`
      INSERT INTO project_content (project_id, revision, payload, updated_at, etag)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(project_id) DO UPDATE SET
        revision = excluded.revision,
        payload = excluded.payload,
        updated_at = excluded.updated_at,
        etag = excluded.etag
    `).run(id, revision, payload, now, etag);
    return { revision, updatedAt: now, etag, content };
  }

  deleteProjectContent(projectId) {
    const id = String(projectId || '').trim().toLowerCase();
    const info = this.db.prepare('DELETE FROM project_content WHERE project_id = ?').run(id);
    return { deleted: Number(info.changes) > 0 };
  }

  close() {
    try {
      this.db.close();
    } catch {
      // already closed
    }
  }
}
