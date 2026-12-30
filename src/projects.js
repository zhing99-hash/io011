// PROJECT ORBIT — data loading, card carousel and orbiting project satellites.
// All remote text is rendered with textContent (never innerHTML) to keep pushed
// project metadata inert.

import { SiteStats, parseStats } from './site-stats.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ACCENT_RE = /^#[0-9a-fA-F]{6}$/;
const ID_RE = /^[a-z0-9][a-z0-9._-]{1,39}$/;
const AUTO_ADVANCE_SECONDS = 6.8;
const MAX_SATELLITES = 18;
const ORBIT_SLOT_SECONDS = 7; // one satellite passes the designated point per slot
const ORBIT_PAUSE_SECONDS = 1; // hold the designated satellite at the bottom centre
const ORBIT_ROTATE_SECONDS = ORBIT_SLOT_SECONDS - ORBIT_PAUSE_SECONDS;
const PROJECT_STATS_POLL_MS = 10_000;
const VISIT_FILL_MAX = 1000; // 1000+ visits fills the water bubble completely

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const pad2 = (n) => String(n).padStart(2, '0');

function safeText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function safeHttpsUrl(value, max = 500) {
  if (typeof value !== 'string') return '';
  const v = value.trim();
  if (!v || v.length > max) return '';
  try {
    const url = new URL(v);
    return url.protocol === 'https:' && url.hostname ? v : '';
  } catch {
    return '';
  }
}

function safeIcon(value) {
  if (typeof value !== 'string') return '';
  const v = value.trim();
  if (!v || v.length > 500) return '';
  if (/^\/[A-Za-z0-9._/-]+$/.test(v) && !v.includes('..') && !v.startsWith('//')) return v;
  return safeHttpsUrl(v, 500);
}

/** Keep only well-formed fields from the API / static fallback. */
function normalizeProject(raw, index) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').toLowerCase();
  if (!ID_RE.test(id)) return null;
  const url = safeHttpsUrl(raw.url, 300);
  const name = safeText(raw.name, 56);
  if (!url || !name) return null;
  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((t) => typeof t === 'string' && t.trim()).slice(0, 6).map((t) => t.trim().slice(0, 20))
    : [];
  return {
    id,
    name,
    tagline: safeText(raw.tagline, 84) || safeText(raw.description, 84),
    description: safeText(raw.description, 400),
    url,
    repo: safeHttpsUrl(raw.repo, 300),
    icon: safeIcon(raw.icon),
    tags,
    language: safeText(raw.language, 30),
    stars: Number.isFinite(Number(raw.stars)) ? Number(raw.stars) : 0,
    fork: !!raw.fork,
    featured: !!raw.featured,
    accent: ACCENT_RE.test(String(raw.accent || '')) ? raw.accent : '#7ef7e4',
    order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : 1000,
    index,
  };
}

export function monogramFor(project) {
  const name = String(project.name || project.id || '?');
  const latin = name.match(/[A-Za-z0-9]+/g);
  if (latin && latin.length >= 2) return (latin[0][0] + latin[1][0]).toUpperCase();
  if (latin && latin.length === 1) return latin[0].slice(0, 2).toUpperCase();
  const chars = Array.from(name.replace(/[\s·.,/\\-]+/g, ''));
  return chars.slice(0, 1).join('') || '?';
}

function svgUse(id, className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  if (className) svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#${id}`);
  svg.appendChild(use);
  return svg;
}

function makeIcon(project, baseClass) {
  const icon = document.createElement('span');
  icon.className = baseClass;
  icon.style.setProperty('--accent', project.accent);
  const fallback = () => {
    icon.classList.remove('has-image');
    icon.textContent = monogramFor(project);
  };
  if (project.icon) {
    icon.classList.add('has-image');
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.draggable = false;
    img.addEventListener('error', fallback, { once: true });
    img.src = project.icon;
    icon.appendChild(img);
  } else {
    icon.textContent = monogramFor(project);
  }
  return icon;
}

export class ProjectsUI {
  constructor({
    stage, track, dots, prevBtn, nextBtn, currentEl, totalEl, orbitEl, emptyEl, showcaseEl,
    reducedMotion = false, onHoverChange = () => {}, onActiveChange = () => {},
  }) {
    this.stage = stage;
    this.track = track;
    this.dots = dots;
    this.prevBtn = prevBtn;
    this.nextBtn = nextBtn;
    this.currentEl = currentEl;
    this.totalEl = totalEl;
    this.orbitEl = orbitEl;
    this.emptyEl = emptyEl;
    this.showcaseEl = showcaseEl;
    this.reducedMotion = reducedMotion;
    this.onHoverChange = onHoverChange;
    this.onActiveChange = onActiveChange;

    this.projects = [];
    this.source = 'none';
    this.activeIndex = 0;
    this.cards = [];
    this.dotEls = [];
    this.satellites = new Map();
    this.orbitRing = null;
    this.orbitAngle = 0;
    this.orbitEnabled = false;
    this.hoveredId = null;
    this.userPaused = false;
    this._stageHover = false;
    this._stageFocus = false;
    this._autoTimer = 0;
    this._orbitSlot = 0;
    this._orbitPause = 0;
    this._orbitAligned = false;
    this._manualActive = null;
    this.satPositions = new Map();
    this._drag = null;
    this._suppressClickUntil = 0;
    this.visitStats = new Map();
    this.siteStats = new SiteStats();
    this.statsRequest = 0;

    this.bindEvents();
    this._statsTimer = window.setInterval(() => {
      if (!document.hidden) this.loadVisitStats();
    }, PROJECT_STATS_POLL_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.loadVisitStats();
    });
  }

  bindEvents() {
    this.prevBtn.addEventListener('click', () => this.step(-1, true));
    this.nextBtn.addEventListener('click', () => this.step(1, true));
    this.stage.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.step(-1, true);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.step(1, true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        this.setActive(0, true);
      } else if (e.key === 'End') {
        e.preventDefault();
        this.setActive(this.projects.length - 1, true);
      }
    });
    this.stage.addEventListener('pointerenter', () => {
      this._stageHover = true;
      this._updatePaused();
    });
    this.stage.addEventListener('pointerleave', () => {
      this._stageHover = false;
      this._updatePaused();
    });
    this.stage.addEventListener('focusin', () => {
      this._stageFocus = true;
      this._updatePaused();
    });
    this.stage.addEventListener('focusout', (e) => {
      if (!this.stage.contains(e.relatedTarget)) {
        this._stageFocus = false;
        this._updatePaused();
      }
    });
    this.track.addEventListener('click', (e) => {
      // A horizontal swipe should not open the project.
      if (Date.now() < this._suppressClickUntil) {
        e.preventDefault();
        return;
      }
      const card = e.target.closest('.project-card');
      if (!card) return;
      const idx = Number(card.dataset.index);
      if (idx !== this.activeIndex) {
        e.preventDefault();
        this.setActive(idx, true);
      }
    });
    this.stage.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this._drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    this.stage.addEventListener('pointercancel', () => { this._drag = null; });
    window.addEventListener('pointerup', (e) => {
      const drag = this._drag;
      this._drag = null;
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        this._suppressClickUntil = Date.now() + 280;
        this.step(dx < 0 ? 1 : -1, true);
      }
    });
  }

  _updatePaused() {
    this.userPaused = this._stageHover || this._stageFocus;
    if (this.userPaused) this._autoTimer = 0;
  }

  get activeProject() {
    return this.projects[this.activeIndex] || null;
  }

  get visible() {
    return this.projects.length > 0;
  }

  async load() {
    let payload = null;
    let source = 'api';
    try {
      const res = await fetch('/api/v1/projects', {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      payload = await res.json();
    } catch {
      payload = null;
    }
    if (!payload || !Array.isArray(payload.projects)) {
      source = 'static';
      try {
        const res = await fetch('/data/projects.json', { signal: AbortSignal.timeout(4500) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        payload = await res.json();
      } catch {
        payload = null;
      }
    }
    const raw = Array.isArray(payload?.projects) ? payload.projects : [];
    const seen = new Set();
    const list = [];
    for (const item of raw) {
      const project = normalizeProject(item, list.length);
      if (!project || seen.has(project.id)) continue;
      seen.add(project.id);
      list.push(project);
    }
    if (source === 'static' && list.length === 0 && !payload) source = 'none';
    this.projects = list;
    this.source = source;
    // Never carry a hidden/deleted project's old counters across a catalog refresh.
    this.visitStats.clear();
    this.statsGeneratedAt = null;
    this.statsFailed = false;
    this.render();
    this.loadVisitStats();
    return { count: list.length, source };
  }

  /**
   * Load per-project pageview totals (reported by /tracker.js on each
   * project's own site) and use them to fill the satellites' water bubbles.
   */
  async loadVisitStats() {
    const request = ++this.statsRequest;
    try {
      const res = await fetch('/api/v1/stats/projects', {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (request !== this.statsRequest) return;
      this.visitStats = parseStats(data);
      this.statsGeneratedAt = data.generatedAt;
      this.statsFailed = false;
    } catch {
      if (request !== this.statsRequest) return;
      this.statsFailed = true;
    }
    this.applyVisitStats();
  }

  applyVisitStats() {
    this.siteStats.update(this.visitStats, this.statsGeneratedAt, this.statsFailed);
    this.siteStats.select(this.visitStats.get(this.activeProject?.id));
    const names = new Map(this.projects.map((p) => [p.id, p.name]));
    for (const [id, sat] of this.satellites) {
      const totals = this.visitStats.get(id)?.totals || {};
      const visits = Math.max(0, Number(totals.visits) || 0);
      const ratio = clamp(visits / VISIT_FILL_MAX, 0, 1);
      sat.style.setProperty('--water', `${(ratio * 100).toFixed(1)}%`);
      sat.classList.toggle('is-full', ratio >= 1);
      sat.classList.toggle('is-empty', visits <= 0);
      sat.dataset.visits = String(visits);
      const views = sat.querySelector('.sat-views');
      if (views) {
        if (!this.visitStats.has(id)) {
          views.textContent = this.statsFailed ? '统计暂不可用' : '暂无统计';
        } else {
          views.textContent = visits > 0
            ? `浏览 ${visits.toLocaleString('zh-CN')}${ratio >= 1 ? ' · 满' : ''}`
            : '暂无浏览';
        }
      }
      const name = names.get(id);
      if (name) sat.setAttribute('aria-label', `打开项目：${name}${visits > 0 ? `（浏览 ${visits} 次）` : ''}`);
    }
  }

  render() {
    // Cards
    this.track.replaceChildren();
    this.cards = [];
    this.projects.forEach((project, index) => {
      const card = document.createElement('a');
      card.className = 'project-card';
      card.href = project.url;
      card.target = '_blank';
      card.rel = 'noopener noreferrer';
      card.draggable = false;
      card.dataset.project = project.id;
      card.dataset.index = String(index);
      card.style.setProperty('--accent', project.accent);
      card.setAttribute('aria-label', `${project.name}：${project.tagline || '打开项目'}（在新窗口打开）`);

      const head = document.createElement('div');
      head.className = 'project-card-head';
      head.appendChild(makeIcon(project, 'project-icon'));

      const meta = document.createElement('div');
      meta.className = 'project-meta';
      if (project.featured) {
        const badge = document.createElement('span');
        badge.className = 'project-flag is-featured';
        badge.textContent = '精选';
        meta.appendChild(badge);
      }
      if (project.fork) {
        const badge = document.createElement('span');
        badge.className = 'project-flag';
        badge.textContent = 'FORK';
        meta.appendChild(badge);
      }
      if (project.language) {
        const lang = document.createElement('span');
        lang.textContent = project.language;
        meta.appendChild(lang);
      }
      if (project.stars > 0) {
        const stars = document.createElement('span');
        stars.className = 'project-stars';
        stars.textContent = `★ ${project.stars}`;
        meta.appendChild(stars);
      }
      head.appendChild(meta);
      card.appendChild(head);

      const title = document.createElement('h3');
      title.className = 'project-name';
      title.textContent = project.name;
      card.appendChild(title);

      const tagline = document.createElement('p');
      tagline.className = 'project-tagline';
      tagline.textContent = project.tagline || '开源项目 · 点击进入';
      card.appendChild(tagline);

      const foot = document.createElement('div');
      foot.className = 'project-card-foot';
      const tags = document.createElement('div');
      tags.className = 'project-tags';
      project.tags.slice(0, 3).forEach((tag) => {
        const t = document.createElement('span');
        t.className = 'project-tag';
        t.textContent = tag;
        tags.appendChild(t);
      });
      foot.appendChild(tags);
      const go = document.createElement('span');
      go.className = 'project-go';
      go.append(document.createTextNode('进入项目'));
      go.appendChild(svgUse('i-arrow'));
      foot.appendChild(go);
      card.appendChild(foot);

      this.track.appendChild(card);
      this.cards.push(card);
    });

    // Dots
    this.dots.replaceChildren();
    this.dotEls = [];
    this.projects.forEach((project, index) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'project-dot';
      dot.setAttribute('role', 'tab');
      dot.setAttribute('aria-label', `切换到 ${project.name}`);
      dot.addEventListener('click', () => this.setActive(index, true));
      this.dots.appendChild(dot);
      this.dotEls.push(dot);
    });

    // Satellites
    this.orbitEl.replaceChildren();
    this.satellites = new Map();
    this.orbitRing = document.createElement('div');
    this.orbitRing.className = 'orbit-ring';
    this.orbitEl.appendChild(this.orbitRing);

    const satCount = Math.min(this.projects.length, MAX_SATELLITES);
    for (let i = 0; i < satCount; i += 1) {
      const project = this.projects[i];
      const sat = document.createElement('a');
      sat.className = 'project-sat';
      sat.href = project.url;
      sat.target = '_blank';
      sat.rel = 'noopener noreferrer';
      sat.dataset.project = project.id;
      sat.style.setProperty('--accent', project.accent);
      sat.setAttribute('aria-label', `打开项目：${project.name}`);
      const badge = makeIcon(project, 'sat-badge');
      const bubble = document.createElement('span');
      bubble.className = 'sat-bubble';
      bubble.setAttribute('aria-hidden', 'true');
      const water = document.createElement('span');
      water.className = 'sat-water';
      bubble.appendChild(water);
      const label = document.createElement('span');
      label.className = 'sat-label';
      label.textContent = project.name;
      const views = document.createElement('span');
      views.className = 'sat-views';
      views.textContent = '暂无浏览';
      label.appendChild(views);
      sat.append(badge, bubble, label);

      const enter = () => {
        this.hoveredId = project.id;
        // Pointing at a satellite switches the right-hand project card to it.
        this.setActive(i, false);
        this.cards.forEach((c) => c.classList.toggle('is-orbit-hover', c.dataset.project === project.id));
        this.onHoverChange(project);
      };
      const leave = () => {
        if (this.hoveredId !== project.id) return;
        this.hoveredId = null;
        this.cards.forEach((c) => c.classList.remove('is-orbit-hover'));
        this.onHoverChange(null);
      };
      sat.addEventListener('pointerenter', enter);
      sat.addEventListener('pointerleave', leave);
      sat.addEventListener('focus', enter);
      sat.addEventListener('blur', leave);
      this.orbitEl.appendChild(sat);
      this.satellites.set(project.id, sat);
    }
    this.applyVisitStats();

    if (this.projects.length === 0) {
      const message = this.source === 'static' ? '项目轨道暂时为空' : '项目轨道暂时不可用';
      this.emptyEl.textContent = message;
      this.emptyEl.hidden = false;
      this.showcaseEl.classList.add('is-empty');
    } else {
      this.emptyEl.hidden = true;
      this.showcaseEl.classList.remove('is-empty');
    }
    this.activeIndex = this.projects.length ? clamp(this.activeIndex, 0, this.projects.length - 1) : 0;
    this._autoTimer = 0;
    this._orbitSlot = 0;
    this._orbitPause = 0;
    this._orbitAligned = false;
    this._manualActive = null;
    this.satPositions = new Map();
    this.applyState();
    this.onActiveChange(this.activeProject);
  }

  applyState() {
    const count = this.projects.length;
    this.cards.forEach((card, i) => {
      const diff = i - this.activeIndex;
      card.classList.toggle('is-active', diff === 0);
      card.classList.toggle('is-prev', diff === -1);
      card.classList.toggle('is-next', diff === 1);
      const current = diff === 0;
      card.tabIndex = current ? 0 : -1;
      card.setAttribute('aria-hidden', current ? 'false' : 'true');
      if (current) card.setAttribute('aria-current', 'true');
      else card.removeAttribute('aria-current');
    });
    this.dotEls.forEach((dot, i) => {
      const active = i === this.activeIndex;
      dot.classList.toggle('is-active', active);
      dot.setAttribute('aria-selected', active ? 'true' : 'false');
      dot.tabIndex = active ? 0 : -1;
    });
    this.currentEl.textContent = pad2(count ? this.activeIndex + 1 : 0);
    this.totalEl.textContent = pad2(count);
    const activeId = this.activeProject?.id;
    this.siteStats.select(this.visitStats.get(activeId));
    for (const [id, sat] of this.satellites) {
      sat.classList.toggle('is-active', id === activeId);
    }
    this.prevBtn.disabled = count < 2;
    this.nextBtn.disabled = count < 2;
  }

  setActive(index, userInitiated = false) {
    const count = this.projects.length;
    if (!count) return;
    const next = ((index % count) + count) % count;
    if (next === this.activeIndex && !userInitiated) return;
    const hadFocusInside = this.track.contains(document.activeElement);
    this.activeIndex = next;
    this._autoTimer = 0;
    if (userInitiated && this.orbitEnabled && count > 1 && this.satellites.size >= 3 && next < this.satellites.size) {
      // Jump the ring so the chosen project's satellite becomes the designated
      // one at the bottom centre — card and highlighted satellite stay in sync.
      const n = this.satellites.size;
      const step = (Math.PI * 2) / n;
      this._orbitSlot = next;
      this.orbitAngle = (next * step) % (Math.PI * 2);
      this._orbitPause = 0;
      this._orbitAligned = true;
      this._manualActive = null;
    } else {
      this._manualActive = userInitiated ? next : null;
    }
    this.applyState();
    this.onActiveChange(this.activeProject);
    if (hadFocusInside) {
      this.cards[next]?.focus({ preventScroll: true });
    }
  }

  step(delta, userInitiated = true) {
    this.setActive(this.activeIndex + delta, userInitiated);
  }

  /** Called every frame: handles auto-advance + orbit geometry. */
  tick(dt, { circle = null, orbitEnabled = false, externallyPaused = false } = {}) {
    this.orbitEnabled = orbitEnabled;
    const count = this.projects.length;
    const n = Math.max(1, this.satellites.size);
    const orbitSelecting = orbitEnabled && count > 1 && n >= 3;
    const canAuto = !this.reducedMotion && !this.userPaused && !externallyPaused;
    if (!orbitSelecting && count > 1 && canAuto) {
      this._autoTimer += dt;
      if (this._autoTimer >= AUTO_ADVANCE_SECONDS) {
        this._autoTimer = 0;
        this.setActive(this.activeIndex + 1, false);
      }
    }
    if (!circle) return;
    const gapX = 30;
    const gapY = 38;
    const rx = circle.r + gapX;
    const ry = circle.r + gapY;
    this.center = { x: circle.x, y: circle.y, r: circle.r };

    if (this.orbitRing) {
      this.orbitRing.style.width = `${(rx * 2).toFixed(1)}px`;
      this.orbitRing.style.height = `${(ry * 2).toFixed(1)}px`;
      this.orbitRing.style.transform = `translate3d(${(circle.x - rx).toFixed(1)}px, ${(circle.y - ry).toFixed(1)}px, 0)`;
      this.orbitRing.classList.toggle('is-visible', orbitEnabled && count >= 3);
    }

    const paused = this.reducedMotion || this.hoveredId !== null || externallyPaused || this.userPaused;

    // The designated satellite is the one at the bottom centre of the orbit,
    // directly below the globe. Each rotation stops exactly there for one
    // second (the satellite is enlarged by CSS), then the ring moves on.
    // Manual arrows/dots align the ring to that project; hovering a satellite
    // previews its card while the ring is paused.
    if (!orbitSelecting) {
      this._orbitAligned = false;
      this._orbitPause = 0;
    } else {
      const step = (Math.PI * 2) / n;
      if (!this._orbitAligned) {
        const idx = this.activeIndex < n ? this.activeIndex : 0;
        this._orbitSlot = idx;
        this.orbitAngle = ((idx * step) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        this._orbitPause = 0;
        this._orbitAligned = true;
      }
      if (!paused) {
        if (this._orbitPause > 0) {
          this._orbitPause = Math.max(0, this._orbitPause - dt);
        } else {
          const base = this._orbitSlot * step;
          let angle = this.orbitAngle;
          const target = base + step;
          angle += dt * (step / ORBIT_ROTATE_SECONDS);
          if (angle >= target - 1e-9) {
            angle = target;
            this._orbitSlot = (this._orbitSlot + 1) % n;
            this._orbitPause = ORBIT_PAUSE_SECONDS;
            if (this.hoveredId === null) this.setActive(this._orbitSlot, false);
          }
          this.orbitAngle = angle >= Math.PI * 2 - 1e-9 ? 0 : angle;
        }
      }
      if (this.hoveredId === null && this._manualActive === null && this.activeIndex !== this._orbitSlot) {
        this.setActive(this._orbitSlot, false);
      }
    }

    this.satPositions = new Map();
    let i = 0;
    for (const [id, sat] of this.satellites) {
      const angle = Math.PI / 2 - (i / n) * Math.PI * 2 + this.orbitAngle;
      const x = circle.x + Math.cos(angle) * rx;
      const y = circle.y + Math.sin(angle) * ry;
      sat.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      sat.classList.toggle('label-top', y > circle.y + ry * 0.3);
      sat.classList.toggle('label-left', x < circle.x - rx * 0.55);
      sat.classList.toggle('label-right', x > circle.x + rx * 0.55);
      this.satPositions.set(id, { x, y });
      i += 1;
    }
  }
}
