// VISITOR SIGNAL — records one visit per page load, renders the visitor HUD
// and tells the 3D scene where to fire the incoming light beam.

const STORAGE_KEY = 'io011-atlas-visitor';
const fmt = new Intl.NumberFormat('zh-CN');

function makeVisitorId() {
  try {
    if (crypto?.randomUUID) return crypto.randomUUID();
  } catch { /* ignore */ }
  const bytes = new Uint8Array(16);
  try { crypto.getRandomValues(bytes); } catch { /* ignore */ }
  return `v-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function getVisitorId() {
  try {
    const existing = localStorage.getItem(STORAGE_KEY);
    if (existing && /^[A-Za-z0-9_-]{8,80}$/.test(existing)) return existing;
    const id = makeVisitorId();
    localStorage.setItem(STORAGE_KEY, id);
    return id;
  } catch {
    return makeVisitorId();
  }
}

export function formatRegion(region) {
  if (!region) return '';
  const place = String(region.city || region.region || region.country || '').trim();
  const cc = String(region.countryCode || '').toUpperCase();
  if (!place) return cc || '未知地区';
  if (cc && place.toUpperCase() !== cc) return `${place} · ${cc}`;
  return place;
}

function sourceNote(region) {
  return region?.source === 'timezone' ? '（按浏览器时区估算）' : '';
}

export class VisitSignalUI {
  constructor({
    totalEl, todayEl, uniqueEl, regionCountEl, regionsEl, originEl, originTextEl, miniEl,
    miniTodayEl, miniTotalEl, miniOriginEl, reducedMotion = false, onVisit = () => {},
  }) {
    this.totalEl = totalEl;
    this.todayEl = todayEl;
    this.uniqueEl = uniqueEl;
    this.regionCountEl = regionCountEl;
    this.regionsEl = regionsEl;
    this.originEl = originEl;
    this.originTextEl = originTextEl;
    this.miniEl = miniEl;
    this.miniTodayEl = miniTodayEl;
    this.miniTotalEl = miniTotalEl;
    this.miniOriginEl = miniOriginEl;
    this.reducedMotion = reducedMotion;
    this.onVisit = onVisit;

    this.available = false;
    this.region = null;
    this.stats = null;
    this._numbers = new Map();
    this._poll = null;
  }

  async start() {
    const visitorId = getVisitorId();
    const payload = {
      visitorId,
      timezone: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } })(),
      locale: navigator.language || '',
      path: location.pathname || '/',
      referrer: document.referrer || '',
    };
    try {
      const res = await fetch('/api/v1/visits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(9000),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || `HTTP ${res.status}`);
      this.setAvailable(true);
      this.applyStats(json.stats, true);
      if (json.recorded && json.visit) {
        this.setOrigin(json.visit.region, json.stats);
        this.onVisit({ visit: json.visit, stats: json.stats });
      } else {
        this.setOrigin(null, json.stats, '本次访问未计入统计');
      }
    } catch {
      this.setAvailable(false);
    }
    if (this.available) {
      this._poll = setInterval(() => {
        if (document.visibilityState === 'visible') this.refresh();
      }, 30_000);
    }
  }

  setAvailable(available) {
    this.available = available;
    document.body.classList.toggle('visits-offline', !available);
    if (this.miniEl) this.miniEl.hidden = !available;
  }

  async refresh() {
    if (!this.available) return;
    try {
      const res = await fetch('/api/v1/visits/summary', { signal: AbortSignal.timeout(6000) });
      if (!res.ok) return;
      const stats = await res.json();
      this.applyStats(stats, true);
    } catch {
      // Keep the last known numbers; the next poll may succeed.
    }
  }

  setOrigin(region, stats, overrideText) {
    this.region = region || null;
    const label = formatRegion(region);
    let text;
    if (overrideText) {
      text = overrideText;
    } else if (region) {
      text = `你的光束来自 ${label}${sourceNote(region)}`;
    } else {
      text = '已记录本次访问 · 未能识别所在地区';
    }
    if (this.originTextEl) this.originTextEl.textContent = text;
    if (this.originEl) {
      this.originEl.classList.remove('is-pending');
      this.originEl.classList.toggle('is-unknown', !region);
    }
    if (this.miniOriginEl) {
      this.miniOriginEl.textContent = region ? `· 来自 ${label}` : '';
    }
    this.renderRegions(stats?.topRegions || []);
  }

  applyStats(stats, animate = false) {
    if (!stats || !stats.totals) return;
    this.stats = stats;
    const totals = stats.totals;
    this.setNumber(this.totalEl, totals.visits, animate);
    this.setNumber(this.todayEl, totals.todayVisits, animate);
    this.setNumber(this.uniqueEl, totals.uniqueVisitors, animate);
    this.setNumber(this.regionCountEl, totals.regions, animate);
    if (this.miniTodayEl) this.setNumber(this.miniTodayEl, totals.todayVisits, false);
    if (this.miniTotalEl) this.setNumber(this.miniTotalEl, totals.visits, false);
    this.renderRegions(stats.topRegions || []);
  }

  renderRegions(regions) {
    if (!this.regionsEl) return;
    this.regionsEl.replaceChildren();
    if (!regions.length) {
      const empty = document.createElement('p');
      empty.className = 'vregions-empty';
      empty.textContent = '还没有地区信号 · 你可能是第一位访客';
      this.regionsEl.appendChild(empty);
      return;
    }
    const max = Math.max(...regions.map((r) => r.visits || 0), 1);
    regions.slice(0, 4).forEach((region) => {
      const row = document.createElement('div');
      row.className = 'vregion';
      const me = this.region && region.countryCode === this.region.countryCode
        && (region.city || '') === (this.region.city || '')
        && (region.region || '') === (this.region.region || '');
      if (me) row.classList.add('is-me');
      row.style.setProperty('--w', `${Math.round(((region.visits || 0) / max) * 100)}%`);
      const main = document.createElement('div');
      main.className = 'vregion-main';
      const dot = document.createElement('i');
      dot.className = 'vregion-dot';
      const name = document.createElement('span');
      name.className = 'vregion-name';
      name.textContent = formatRegion(region) || '未知地区';
      main.append(dot, name);
      const count = document.createElement('span');
      count.className = 'vregion-count';
      count.textContent = fmt.format(region.visits || 0);
      const bar = document.createElement('div');
      bar.className = 'vregion-bar';
      const fill = document.createElement('i');
      bar.appendChild(fill);
      row.append(main, count, bar);
      this.regionsEl.appendChild(row);
    });
  }

  setNumber(el, value, animate) {
    if (!el) return;
    const to = Math.max(0, Math.floor(Number(value) || 0));
    const from = this._numbers.has(el) ? this._numbers.get(el) : to;
    this._numbers.set(el, to);
    if (!animate || this.reducedMotion || from === to) {
      el.textContent = fmt.format(to);
      return;
    }
    if (el._numberRaf) cancelAnimationFrame(el._numberRaf);
    const started = performance.now();
    const duration = 700;
    const tick = (now) => {
      const t = Math.min(1, (now - started) / duration);
      const eased = 1 - (1 - t) ** 3;
      el.textContent = fmt.format(Math.round(from + (to - from) * eased));
      if (t < 1) el._numberRaf = requestAnimationFrame(tick);
      else el._numberRaf = null;
    };
    el._numberRaf = requestAnimationFrame(tick);
  }
}
