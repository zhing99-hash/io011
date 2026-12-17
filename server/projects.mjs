// ProjectRegistry — merges GitHub repository metadata with pushed showcase
// overrides. Overrides live in a JSON file so they are easy to version and audit.

import fs from 'node:fs';
import path from 'node:path';
import {
  HttpError, isHttpsUrl, isLocalAssetPath, atomicWriteJson, truncate, sha256Hex,
} from './util.mjs';
import {
  fetchGithubRepos, readGithubSnapshot, writeGithubSnapshot, runtimeCachePath, seedSnapshotPath,
} from './github.mjs';

const ID_RE = /^[a-z0-9][a-z0-9._-]{1,39}$/;
const PALETTE = ['#6ea8ff', '#7ef7e4', '#ffb86b', '#ff8fb3', '#b49cff', '#ffd166', '#63d8ff', '#ff9a7a'];
const EDITABLE = new Set([
  'name', 'tagline', 'description', 'url', 'repo', 'icon', 'cover',
  'tags', 'accent', 'featured', 'order', 'hidden', 'status', 'language',
]);
const STATUSES = new Set(['active', 'wip', 'archived']);

function fieldError(field, message) {
  return new HttpError(400, 'validation_error', `${field}: ${message}`, [{ field, message }]);
}

function accentFor(seed) {
  const n = parseInt(sha256Hex(seed || 'x').slice(0, 8), 16);
  return PALETTE[n % PALETTE.length];
}

function oneLine(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function cleanText(value, field, max) {
  if (typeof value !== 'string') throw fieldError(field, '必须是字符串。');
  const cleaned = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (cleaned.length > max) throw fieldError(field, `不能超过 ${max} 个字符。`);
  return cleaned;
}

/** Validate only the fields present in a push body. `null` means "clear override". */
function validatePushBody(body) {
  const out = {};
  for (const [key, raw] of Object.entries(body || {})) {
    if (!EDITABLE.has(key)) continue; // read-only / unknown fields are ignored
    if (raw === null) {
      out[key] = null;
      continue;
    }
    switch (key) {
      case 'name': {
        const value = cleanText(raw, key, 56);
        if (!value) throw fieldError(key, '不能为空。');
        out[key] = value;
        break;
      }
      case 'tagline': out[key] = cleanText(raw, key, 80); break;
      case 'description': out[key] = cleanText(raw, key, 400); break;
      case 'url':
      case 'repo': {
        if (!isHttpsUrl(raw, 300)) throw fieldError(key, '必须是 https:// 链接。');
        out[key] = raw.trim();
        break;
      }
      case 'icon': {
        if (!isHttpsUrl(raw, 500) && !isLocalAssetPath(raw)) {
          throw fieldError(key, '必须是 https:// 图片链接或以 / 开头的站内资源路径。');
        }
        out[key] = raw.trim();
        break;
      }
      case 'cover': {
        if (!isHttpsUrl(raw, 500)) throw fieldError(key, '必须是 https:// 图片链接。');
        out[key] = raw.trim();
        break;
      }
      case 'tags': {
        if (!Array.isArray(raw)) throw fieldError(key, '必须是字符串数组。');
        if (raw.length > 6) throw fieldError(key, '最多 6 个标签。');
        const tags = [];
        for (const item of raw) {
          if (typeof item !== 'string') throw fieldError(key, '每个标签必须是字符串。');
          const tag = cleanText(item, key, 20);
          if (!tag) throw fieldError(key, '标签不能为空。');
          if (!tags.includes(tag)) tags.push(tag);
        }
        if (tags.join(' ').length > 120) throw fieldError(key, '标签总长度不能超过 120 个字符。');
        out[key] = tags;
        break;
      }
      case 'accent': {
        if (typeof raw !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
          throw fieldError(key, '必须是 #RRGGBB 格式的颜色。');
        }
        out[key] = raw.trim().toLowerCase();
        break;
      }
      case 'featured':
      case 'hidden': {
        if (typeof raw !== 'boolean') throw fieldError(key, '必须是布尔值。');
        out[key] = raw;
        break;
      }
      case 'order': {
        if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw < -999 || raw > 999) {
          throw fieldError(key, '必须是 -999 到 999 之间的整数。');
        }
        out[key] = raw;
        break;
      }
      case 'status': {
        if (typeof raw !== 'string' || !STATUSES.has(raw)) {
          throw fieldError(key, '只能是 active、wip 或 archived。');
        }
        out[key] = raw;
        break;
      }
      case 'language': out[key] = cleanText(raw, key, 30); break;
      default: break;
    }
  }
  return out;
}

export function normalizeProjectId(raw) {
  const id = String(raw || '').trim().toLowerCase();
  if (!ID_RE.test(id)) {
    throw new HttpError(400, 'validation_error', '项目 id 必须是 2–40 位的小写字母、数字、点、下划线或连字符。', [
      { field: 'id', message: '仅允许 [a-z0-9._-]，以字母或数字开头，长度 2–40。' },
    ]);
  }
  return id;
}

function baseFromRepo(repo) {
  const id = String(repo.name || '').toLowerCase();
  const homepage = typeof repo.homepage === 'string' && isHttpsUrl(repo.homepage, 300) ? repo.homepage.trim() : '';
  return {
    id,
    repoName: repo.name,
    name: repo.name,
    fullName: repo.fullName || repo.name,
    description: oneLine(repo.description),
    htmlUrl: repo.htmlUrl || '',
    homepage,
    url: homepage || repo.htmlUrl || '',
    language: repo.language || '',
    stars: Number(repo.stars) || 0,
    forks: Number(repo.forks) || 0,
    fork: !!repo.fork,
    archived: !!repo.archived,
    pushedAt: repo.pushedAt || '',
    topics: Array.isArray(repo.topics) ? repo.topics : [],
  };
}

function readOverrides(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const list = Array.isArray(data) ? data : data?.projects;
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const item of list) {
      if (!item || typeof item.id !== 'string') continue;
      const id = item.id.trim().toLowerCase();
      if (!ID_RE.test(id)) continue;
      out.push({ ...item, id });
    }
    return out;
  } catch {
    return [];
  }
}

/** Build the effective, public project record from a GitHub base + override. */
function buildEffective(base, override, id) {
  const ov = override || {};
  const remote = base || null;
  const overrideHas = (key) => Object.prototype.hasOwnProperty.call(ov, key) && ov[key] !== undefined && ov[key] !== null;
  const remoteTags = remote ? [
    ...(remote.language ? [remote.language] : []),
    ...(remote.topics || []).slice(0, 3).filter((t) => String(t).toLowerCase() !== String(remote.language || '').toLowerCase()),
  ] : [];
  const name = overrideHas('name') ? ov.name : (remote?.name || id);
  const tagline = overrideHas('tagline') ? ov.tagline : truncate(remote?.description || '', 84);
  const description = overrideHas('description') ? ov.description : (remote?.description || '');
  const url = overrideHas('url') ? ov.url : (remote?.url || '');
  const repo = overrideHas('repo') ? ov.repo : (remote?.htmlUrl || '');
  const tags = overrideHas('tags') ? ov.tags : [...new Set(remoteTags)].slice(0, 6);
  const language = overrideHas('language') ? ov.language : (remote?.language || '');
  const status = overrideHas('status') ? ov.status : (remote?.archived ? 'archived' : 'active');
  const source = remote && override ? 'github+push' : (remote ? 'github' : 'push');

  return {
    id,
    name,
    tagline,
    description,
    url,
    repo: repo || null,
    icon: overrideHas('icon') ? ov.icon : null,
    cover: overrideHas('cover') ? ov.cover : null,
    tags,
    language: language || null,
    stars: remote?.stars ?? 0,
    forks: remote?.forks ?? 0,
    fork: !!remote?.fork,
    status,
    featured: !!ov.featured,
    order: Number.isFinite(ov.order) ? ov.order : 1000,
    accent: overrideHas('accent') ? ov.accent : accentFor(id),
    hidden: !!ov.hidden,
    source,
    updatedAt: ov.updatedAt || remote?.pushedAt || null,
    repoUpdatedAt: remote?.pushedAt || null,
  };
}

function isValidEffective(project) {
  return !!(project && project.name && isHttpsUrl(project.url, 300));
}

function publicMeta(registry) {
  return {
    github: {
      user: registry.githubUser,
      count: registry.githubRepos.length,
      source: registry.githubSource,
      syncedAt: registry.githubSyncedAt,
    },
  };
}

export class ProjectRegistry {
  constructor({ root, dataDir, githubUser, githubToken = '', fetchImpl = fetch, fetchGithub = fetchGithubRepos }) {
    this.root = root;
    this.dataDir = dataDir;
    this.githubUser = githubUser;
    this.githubToken = githubToken;
    this.fetchImpl = fetchImpl;
    this.fetchGithub = fetchGithub;
    this.overridesFile = path.join(dataDir, 'projects.json');
    this.seedFile = path.join(root, 'data', 'projects.json');
    this.overrides = new Map();
    this.githubRepos = [];
    this.githubById = new Map();
    this.githubSource = 'seed';
    this.githubSyncedAt = null;
    this.githubError = null;
  }

  init() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    if (path.resolve(this.overridesFile) !== path.resolve(this.seedFile) && !fs.existsSync(this.overridesFile)) {
      const seed = readOverrides(this.seedFile);
      atomicWriteJson(this.overridesFile, { version: 1, updatedAt: new Date().toISOString(), projects: seed });
    }
    this.loadOverrides();
    this.loadGithubSnapshot();
  }

  loadOverrides() {
    const list = readOverrides(this.overridesFile);
    this.overrides = new Map(list.map((p) => [p.id, p]));
  }

  saveOverrides() {
    atomicWriteJson(this.overridesFile, {
      version: 1,
      updatedAt: new Date().toISOString(),
      projects: [...this.overrides.values()].sort((a, b) => a.id.localeCompare(b.id)),
    });
  }

  readGithubCache() {
    return readGithubSnapshot(runtimeCachePath(this.dataDir));
  }

  loadGithubSnapshot() {
    const cache = this.readGithubCache();
    const seed = cache || readGithubSnapshot(seedSnapshotPath(this.root));
    if (seed) {
      this.applyGithubSnapshot(seed, cache ? 'cache' : 'seed');
    } else {
      this.githubRepos = [];
      this.githubById = new Map();
      this.githubSource = 'empty';
      this.githubSyncedAt = null;
    }
  }

  applyGithubSnapshot(snapshot, source) {
    this.githubRepos = snapshot.repos || [];
    this.githubById = new Map();
    for (const repo of this.githubRepos) {
      const base = baseFromRepo(repo);
      if (base.id) this.githubById.set(base.id, base);
    }
    this.githubSource = source;
    this.githubSyncedAt = snapshot.syncedAt || null;
    this.githubError = null;
  }

  async syncGithub() {
    try {
      const repos = await this.fetchGithub({
        user: this.githubUser,
        token: this.githubToken,
        fetchImpl: this.fetchImpl,
      });
      const snapshot = { syncedAt: new Date().toISOString(), user: this.githubUser, repos };
      writeGithubSnapshot(runtimeCachePath(this.dataDir), snapshot);
      this.applyGithubSnapshot(snapshot, 'network');
      return { synced: true, count: repos.length, syncedAt: snapshot.syncedAt, source: 'network' };
    } catch (err) {
      this.githubError = String(err?.message || err);
      throw new HttpError(502, 'upstream_unavailable', `GitHub 同步失败：${this.githubError}`);
    }
  }

  /** Internal effective record (includes hidden). */
  effective(id, override = undefined) {
    const key = String(id).toLowerCase();
    const base = this.githubById.get(key) || null;
    if (override !== undefined) {
      if (!base && !override) return null;
      return buildEffective(base, override, key);
    }
    const existing = this.overrides.get(key) || null;
    if (!base && !existing) return null;
    return buildEffective(base, existing, key);
  }

  list({ featured = null, limit = null, includeHidden = false } = {}) {
    const projects = [];
    const ids = new Set([...this.githubById.keys(), ...this.overrides.keys()]);
    for (const id of ids) {
      const project = this.effective(id);
      if (!project) continue;
      if (project.hidden && !includeHidden) continue;
      if (featured === true && !project.featured) continue;
      projects.push(project);
    }
    projects.sort((a, b) => {
      if (a.order !== b.order) return a.order - b.order;
      if (a.featured !== b.featured) return a.featured ? -1 : 1;
      if (b.stars !== a.stars) return b.stars - a.stars;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
    const total = projects.length;
    const sliced = limit && limit > 0 ? projects.slice(0, limit) : projects;
    return { projects: sliced, meta: { total, ...publicMeta(this) } };
  }

  get(id) {
    const key = String(id || '').toLowerCase();
    if (!ID_RE.test(key)) return null;
    const project = this.effective(key);
    if (!project || project.hidden) return null;
    return project;
  }

  /** Full list for the admin UI: includes hidden entries + override/base flags. */
  listForManage() {
    const { projects, meta } = this.list({ includeHidden: true });
    return {
      projects: projects.map((p) => ({
        ...p,
        hasOverride: this.overrides.has(p.id),
        fromGithub: this.githubById.has(p.id),
      })),
      meta: {
        total: meta.total,
        overrideCount: this.overrides.size,
        github: this.meta().github,
      },
    };
  }

  put(id, body) {
    const key = normalizeProjectId(id);
    const fields = validatePushBody(body);
    const override = {};
    for (const [k, v] of Object.entries(fields)) {
      if (v !== null) override[k] = v;
    }
    const base = this.githubById.get(key) || null;
    const effective = buildEffective(base, override, key);
    if (!base) {
      if (!override.name) throw fieldError('name', '独立项目必须提供 name。');
      if (!override.url) throw fieldError('url', '独立项目必须提供 https:// 链接。');
    }
    if (!isValidEffective(effective)) {
      throw fieldError('url', '最终项目必须拥有合法的 https:// url。');
    }
    override.id = key;
    override.updatedAt = new Date().toISOString();
    const had = this.overrides.has(key);
    this.overrides.set(key, override);
    this.saveOverrides();
    const saved = this.effective(key);
    return { project: saved, created: !had && !base, replaced: had };
  }

  patch(id, body) {
    const key = normalizeProjectId(id);
    const existing = this.effective(key);
    if (!existing) throw new HttpError(404, 'not_found', `项目 ${key} 不存在。`);
    const fields = validatePushBody(body);
    const base = this.githubById.get(key) || null;
    const merged = { ...(this.overrides.get(key) || {}) };
    for (const [k, v] of Object.entries(fields)) {
      if (v === null) delete merged[k];
      else merged[k] = v;
    }
    const effective = buildEffective(base, merged, key);
    if (!isValidEffective(effective)) {
      throw fieldError('url', '更新后项目必须保留合法的 name 与 https:// url。');
    }
    merged.id = key;
    merged.updatedAt = new Date().toISOString();
    this.overrides.set(key, merged);
    this.saveOverrides();
    return { project: this.effective(key) };
  }

  remove(id) {
    const key = normalizeProjectId(id);
    const base = this.githubById.get(key) || null;
    const existing = this.overrides.get(key) || null;
    if (!base && !existing) throw new HttpError(404, 'not_found', `项目 ${key} 不存在。`);
    if (base) {
      // GitHub-synced projects cannot be removed from GitHub here: keep a hidden tombstone.
      this.overrides.set(key, { id: key, hidden: true, updatedAt: new Date().toISOString() });
    } else {
      this.overrides.delete(key);
    }
    this.saveOverrides();
    return { deleted: true, id: key, hiddenByOverride: !!base };
  }

  meta() {
    return {
      ...publicMeta(this),
      overrideCount: this.overrides.size,
      githubError: this.githubError,
    };
  }
}

export function staticProjects(registry) {
  const list = registry.list();
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    projects: list.projects,
  };
}
