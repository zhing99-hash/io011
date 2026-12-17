// ---------------------------------------------------------------------------
// io011.com · 第三结点 — application shell
// City markers, city detail layer, project orbit, visitor signal, controls.
// ---------------------------------------------------------------------------

import './style.css';
import './atlas-ui.css';
import './manager.css';
import {
  CITIES,
  LINKS,
  cityById,
  connectionsOf,
  avgLatencyOf,
  networkAvgLatency,
  trafficSeries,
  formatCoords,
  localTimeParts,
  localDateLabel,
  tzOffsetLabel,
  hashString,
} from './data.js';
import { GlobeScene, clamp } from './globe.js';
import { ProjectsUI } from './projects.js';
import { ProjectContentUI } from './content.js';
import { ProjectRays } from './rays.js';
import { VisitSignalUI, formatRegion } from './visits.js';
import { ProjectManager } from './manager.js';

const $ = (sel, root = document) => root.querySelector(sel);

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------------------
// DOM references
// ---------------------------------------------------------------------------
const body = document.body;
const canvas = $('#globe-canvas');
const markerLayer = $('#marker-layer');
const layerEl = $('#city-layer');
const projectPanel = $('#project-panel');
const heroDock = $('#hero-dock');
const visitorPanel = $('#visitor-panel');
const statusEl = $('#rotation-state');
const stateTitle = $('#state-title');
const stateSub = $('#state-sub');
const controlsEl = $('.bar-controls');
const btnRotate = $('#btn-rotate');
const btnZoomIn = $('#btn-zoom-in');
const btnZoomOut = $('#btn-zoom-out');
const btnReset = $('#btn-reset');
const topClock = $('#top-clock');
const topNetCount = $('#topnet-count');
const loaderEl = $('#loader');
const visitChipEl = $('#visit-chip');
const visitChipPlaceEl = $('#visit-chip-place');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let globe = null;
let activeId = null;
let contentUI = null;
let hoverId = null;
let hoveredProject = null;
let lastStatusKey = '';
let lastOrbitOn = null;
let pendingBeamRegion = null;
let safeFrameRaf = 0;
const markers = new Map();
const labelPositions = ['r', 'l', 'tr', 'tl', 'br', 'bl', 't', 'b'];

// ---------------------------------------------------------------------------
// Static copy / metrics
// ---------------------------------------------------------------------------
function initStaticUI() {
  $('#stat-cities').textContent = String(CITIES.length);
  $('#stat-links').textContent = String(LINKS.length);
  $('#stat-latency').textContent = String(networkAvgLatency());
  topNetCount.textContent = `${CITIES.length} NODES · ${LINKS.length} LINKS`;
}

// ---------------------------------------------------------------------------
// City markers
// ---------------------------------------------------------------------------
function createMarkers() {
  CITIES.forEach((city) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'marker is-hidden no-label';
    btn.dataset.city = city.id;
    btn.dataset.pos = 'r';
    btn.setAttribute('aria-label', `${city.name} ${city.en}，打开城市图层`);
    const delay = -((hashString(city.id) % 32) / 10);
    btn.innerHTML = `
      <span class="marker-pin" aria-hidden="true">
        <i class="marker-ping" style="--delay:${delay}s"></i>
        <i class="marker-halo"></i>
        <i class="marker-core"></i>
      </span>
      <span class="marker-label">
        <span class="marker-name">${city.name}</span>
        <span class="marker-code">${city.code}</span>
      </span>`;

    btn.addEventListener('pointerenter', () => onMarkerEnter(city.id));
    btn.addEventListener('pointerleave', () => onMarkerLeave(city.id));
    btn.addEventListener('focus', () => {
      if (btn.matches(':focus-visible')) onMarkerEnter(city.id);
    });
    btn.addEventListener('blur', () => onMarkerLeave(city.id));
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      selectCity(city.id);
    });

    markerLayer.appendChild(btn);
    markers.set(city.id, {
      city,
      btn,
      label: btn.querySelector('.marker-label'),
      w: 66,
      h: 25,
    });
  });
}

function measureLabels() {
  for (const m of markers.values()) {
    const rect = m.label.getBoundingClientRect();
    m.w = Math.ceil(rect.width) || 66;
    m.h = Math.ceil(rect.height) || 25;
  }
}

function onMarkerEnter(id) {
  if (activeId === id) return;
  hoverId = id;
  if (globe) globe.setHoveredCity(id);
  updateStatus();
}

function onMarkerLeave(id) {
  if (hoverId !== id) return;
  hoverId = null;
  if (globe) globe.setHoveredCity(null);
  updateStatus();
}

function rectsOverlap(a, b, pad = 0) {
  return a.left < b.right + pad
    && a.right > b.left - pad
    && a.top < b.bottom + pad
    && a.bottom > b.top - pad;
}

function candidateRect(x, y, w, h, pos) {
  switch (pos) {
    case 'r': return { left: x + 15, top: y - 13, right: x + 15 + w, bottom: y - 13 + h };
    case 'l': return { left: x - 15 - w, top: y - 13, right: x - 15, bottom: y - 13 + h };
    case 'tr': return { left: x + 10, top: y - 10 - h, right: x + 10 + w, bottom: y - 10 };
    case 'tl': return { left: x - 10 - w, top: y - 10 - h, right: x - 10, bottom: y - 10 };
    case 'br': return { left: x + 10, top: y + 10, right: x + 10 + w, bottom: y + 10 + h };
    case 'bl': return { left: x - 10 - w, top: y + 10, right: x - 10, bottom: y + 10 + h };
    case 't': return { left: x - w / 2, top: y - 15 - h, right: x + w / 2, bottom: y - 15 };
    case 'b': return { left: x - w / 2, top: y + 15, right: x + w / 2, bottom: y + 15 + h };
    default: return { left: x + 15, top: y - 13, right: x + 15 + w, bottom: y - 13 + h };
  }
}

function updateMarkers() {
  if (!globe || !globe.ready) return;

  const states = globe.projectCities();
  const W = globe.width;
  const H = globe.height;
  const mobile = W <= 980;
  const topSafe = mobile ? 62 : 74;
  const bottomSafe = mobile ? 58 : 66;

  // Regions labels should never cover: project panel, open city layer, slogan
  // dock, or the visitor HUD (now on the left).
  const avoid = [];
  if (activeId) {
    const r = layerEl.getBoundingClientRect();
    if (r.width > 0) avoid.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  } else {
    const panel = projectPanel.getBoundingClientRect();
    if (panel.width > 0 && panel.height > 0) {
      avoid.push({ left: panel.left, top: panel.top, right: panel.right, bottom: panel.bottom });
    }
    const hero = heroDock.getBoundingClientRect();
    if (hero.width > 0 && hero.height > 0) {
      avoid.push({ left: hero.left, top: hero.top, right: hero.right, bottom: hero.bottom });
    }
    if (!body.classList.contains('visits-offline')) {
      const vr = visitorPanel.getBoundingClientRect();
      if (vr.width > 0 && vr.height > 0) {
        avoid.push({ left: vr.left, top: vr.top, right: vr.right, bottom: vr.bottom });
      }
    }
  }

  const linked = new Set();
  if (activeId) connectionsOf(activeId).forEach((c) => linked.add(c.city.id));

  const items = states.map((s) => {
    const m = markers.get(s.id);
    return { ...s, m, btn: m.btn };
  });

  for (const it of items) {
    const isActive = it.id === activeId;
    const isLinked = !!activeId && linked.has(it.id);
    it.btn.classList.toggle('is-active', isActive);
    it.btn.classList.toggle('is-linked', isLinked);
    it.btn.classList.toggle('is-dimmed', !!activeId && !isActive && !isLinked);
    it.btn.classList.toggle('is-hover', it.id === hoverId);
    it.btn.classList.toggle('is-hidden', !it.visible);
    it.btn.style.transform = `translate3d(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px, 0)`;
  }

  const priority = (it) => {
    if (it.id === activeId) return 0;
    if (it.id === hoverId) return 1;
    if (linked.has(it.id)) return 2;
    return 3;
  };
  const ordered = items.filter((it) => it.visible).sort((a, b) => {
    const pa = priority(a);
    const pb = priority(b);
    if (pa !== pb) return pa - pb;
    return b.facing - a.facing;
  });

  const placed = [];
  const pins = items.filter((it) => it.visible);
  const hitsPin = (rect, x, y, r = 12) => {
    const nx = clamp(x, rect.left, rect.right);
    const ny = clamp(y, rect.top, rect.bottom);
    const dx = nx - x;
    const dy = ny - y;
    return dx * dx + dy * dy < r * r;
  };

  for (const it of ordered) {
    const m = it.m;
    const isImportant = it.id === activeId || it.id === hoverId;
    const w = m.w + (isImportant ? 5 : 0);
    const h = m.h;
    const candidates = isImportant
      ? ['r', 'l', 'tr', 'br', 'tl', 'bl', 't', 'b']
      : labelPositions;

    let chosen = null;
    let chosenRect = null;
    for (const pos of candidates) {
      const rect = candidateRect(it.x, it.y, w, h, pos);
      if (rect.left < 8 || rect.right > W - 8) continue;
      if (rect.top < topSafe || rect.bottom > H - bottomSafe) continue;
      // Never let a label sit on top of another city's glowing pin.
      if (pins.some((p) => p.id !== it.id && hitsPin(rect, p.x, p.y, 12))) continue;
      if (avoid.some((a) => rectsOverlap(rect, a, 10))) continue;
      if (placed.some((p) => rectsOverlap(rect, p, 5))) continue;
      chosen = pos;
      chosenRect = rect;
      break;
    }

    if (!chosen && isImportant) {
      chosen = it.x > W * 0.55 ? 'l' : 'r';
      chosenRect = candidateRect(it.x, it.y, w, h, chosen);
    }

    if (chosen) {
      if (it.btn.dataset.pos !== chosen) it.btn.dataset.pos = chosen;
      it.btn.classList.remove('no-label');
      placed.push(chosenRect);
    } else {
      it.btn.classList.add('no-label');
    }
  }
}

// ---------------------------------------------------------------------------
// City layer
// ---------------------------------------------------------------------------
function smoothPath(points) {
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

function chartMarkup(city, series) {
  const W = 340;
  const H = 104;
  const left = 3;
  const right = W - 3;
  const top = 11;
  const bottom = H - 11;
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = Math.max(0.0001, max - min);
  const pts = series.map((value, i) => ({
    x: left + (i / (series.length - 1)) * (right - left),
    y: bottom - ((value - min) / span) * (bottom - top),
  }));
  const line = smoothPath(pts);
  const area = `${line} L ${pts[pts.length - 1].x.toFixed(2)} ${H} L ${pts[0].x.toFixed(2)} ${H} Z`;
  const last = pts[pts.length - 1];

  return `
    <svg class="chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${city.name}过去 24 小时网络流量趋势">
      <defs>
        <linearGradient id="layer-area-gradient" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#7ef7e4" stop-opacity="0.34" />
          <stop offset="65%" stop-color="#7ef7e4" stop-opacity="0.07" />
          <stop offset="100%" stop-color="#7ef7e4" stop-opacity="0" />
        </linearGradient>
      </defs>
      <line class="chart-grid" x1="2" y1="27" x2="${W - 2}" y2="27" />
      <line class="chart-grid" x1="2" y1="53" x2="${W - 2}" y2="53" />
      <line class="chart-grid" x1="2" y1="79" x2="${W - 2}" y2="79" />
      <path class="chart-area" d="${area}" />
      <path class="chart-glow" d="${line}" />
      <path class="chart-line" d="${line}" />
      <circle class="chart-dot" cx="${last.x.toFixed(2)}" cy="${last.y.toFixed(2)}" r="2.7" />
    </svg>`;
}

function layerMarkup(city) {
  const now = new Date();
  const connections = connectionsOf(city.id);
  const avg = avgLatencyOf(city.id);
  const series = trafficSeries(city);
  const peak = Math.max(...series);
  const clock = localTimeParts(city.tz, now);
  const date = localDateLabel(city.tz, now);
  const tz = tzOffsetLabel(city.tz, now);
  const popMatch = city.population.match(/^([\d.]+)(.*)$/);
  const popNum = popMatch ? popMatch[1] : city.population;
  const popUnit = popMatch ? popMatch[2] : '';

  const latMin = Math.min(...connections.map((c) => c.latency));
  const latMax = Math.max(...connections.map((c) => c.latency));

  const rows = connections.map((c, i) => {
    const ratio = latMax === latMin ? 1 : (c.latency - latMin) / (latMax - latMin);
    const width = Math.round(94 - ratio * 58);
    return `
      <button class="link-row" type="button" data-goto="${c.city.id}" aria-label="切换到${c.city.name} ${c.city.en}图层">
        <span class="link-idx">${String(i + 1).padStart(2, '0')}</span>
        <span class="link-dot" aria-hidden="true"></span>
        <span class="link-name">${c.city.name}<em>${c.city.en}</em></span>
        <span class="link-bar" aria-hidden="true"><i style="--w:${width}%"></i></span>
        <span class="link-ms">${c.latency}<small>ms</small></span>
        <span class="link-arrow" aria-hidden="true"><svg><use href="#i-arrow"></use></svg></span>
      </button>`;
  }).join('');

  return `
    <div class="layer-top">
      <div class="layer-tag">
        <span class="layer-index">LAYER 02</span>
        <span class="layer-tagline"></span>
        <span>CITY PROFILE</span>
      </div>
      <button class="layer-close" id="layer-close" type="button" aria-label="关闭城市图层">
        <svg aria-hidden="true"><use href="#i-close"></use></svg>
      </button>
    </div>
    <div class="layer-scroll" id="layer-scroll">
      <div class="layer-content">
        <div class="layer-identity layer-rise" style="--i:0">
          <p class="layer-geo">
            <span class="geo-code">${city.countryCode}</span>
            <span>${city.country}</span>
            <span class="geo-sep">/</span>
            <span class="geo-coords">${formatCoords(city.lat, city.lng)}</span>
          </p>
          <h2 class="layer-city" id="layer-city-name">
            <span>${city.name}</span>
            <span class="layer-city-en">${city.en}</span>
          </h2>
          <p class="layer-localtime">
            <span class="lt-label"><i></i>LOCAL TIME</span>
            <span class="lt-clock" id="layer-clock">${clock.h}:${clock.m}:${clock.s}</span>
            <span class="lt-date" id="layer-date">${date}</span>
            <span class="lt-tz" id="layer-tz">${tz}</span>
          </p>
        </div>
        <p class="layer-desc layer-rise" style="--i:1">${city.desc}</p>
        <div class="layer-tags layer-rise" style="--i:2">
          ${city.tags.map((tag) => `<span class="layer-tag-chip">${tag}</span>`).join('')}
        </div>
        <div class="layer-stats layer-rise" style="--i:3">
          <div class="stat">
            <span class="stat-label">都会区人口</span>
            <span class="stat-value">${popNum}<small>${popUnit}</small></span>
          </div>
          <div class="stat">
            <span class="stat-label">直连节点</span>
            <span class="stat-value">${connections.length}<span class="stat-unit">条</span></span>
          </div>
          <div class="stat">
            <span class="stat-label">平均延迟</span>
            <span class="stat-value">${avg}<small>ms</small></span>
          </div>
        </div>
        <section class="layer-chart layer-rise" style="--i:4" aria-label="网络流量">
          <div class="layer-section-head">
            <h3 class="section-title"><i></i>NETWORK FLOW · 24H</h3>
            <span class="section-meta">峰值 ${peak.toFixed(1)} Tbps</span>
          </div>
          <div class="chart-frame">${chartMarkup(city, series)}</div>
          <div class="chart-axis" aria-hidden="true">
            <span>-24H</span><span>-18H</span><span>-12H</span><span>-6H</span><span>NOW</span>
          </div>
        </section>
        <section class="layer-links layer-rise" style="--i:5" aria-label="直连城市">
          <div class="layer-section-head">
            <h3 class="section-title"><i></i>DIRECT LINKS · 直连城市</h3>
            <span class="section-meta">${connections.length} 条光链</span>
          </div>
          <div class="link-list">${rows}</div>
        </section>
        <p class="layer-footnote layer-rise" style="--i:6"><i></i>点击直连城市，继续展开下一层</p>
      </div>
    </div>`;
}

function renderLayer(city) {
  layerEl.innerHTML = layerMarkup(city);
  layerEl.setAttribute('aria-hidden', 'false');
}

function selectCity(id) {
  const city = cityById[id];
  if (!city || !globe) return;

  activeId = id;
  hoverId = null;
  globe.setHoveredCity(null);
  globe.setActiveCity(id);
  globe.setLayerOpen(true);

  renderLayer(city);
  layerEl.classList.add('is-open');
  body.classList.add('has-layer');

  globe.focusOnCity(city);
  updateStatus();
  measureLabels();

  const closeBtn = $('#layer-close');
  if (closeBtn) closeBtn.focus({ preventScroll: true });
}

function closeLayer() {
  if (!activeId) return;
  activeId = null;
  layerEl.classList.remove('is-open');
  if (layerEl.contains(document.activeElement)) document.activeElement.blur();
  layerEl.setAttribute('aria-hidden', 'true');
  body.classList.remove('has-layer');

  if (globe) {
    globe.setActiveCity(null);
    globe.setLayerOpen(false);
  }
  updateStatus();
  scheduleSafeFrame();
  syncOrbitAvailability();
  // The rail/panel/slogan slide back with CSS transitions; re-measure after
  // they settle so the globe's stage frame doesn't lock in a mid-transition
  // (transformed) position.
  setTimeout(scheduleSafeFrame, 800);
}

// ---------------------------------------------------------------------------
// Status / controls
// ---------------------------------------------------------------------------
function updateStatus() {
  if (!globe) return;

  let state = 'running';
  let title = '自动旋转中';
  let sub = '悬停地球即暂停';

  if (activeId) {
    state = 'layer';
    title = `${cityById[activeId].name}图层已展开`;
    sub = '关闭图层后恢复自动旋转';
  } else if (globe.dragging) {
    state = 'dragging';
    title = '正在转动地球';
    sub = '松开后停在当前视角';
  } else if (globe.hoverGlobe) {
    state = 'paused';
    title = '已为你停驻';
    sub = '指针移开后续转';
  } else if (hoverId) {
    state = 'paused';
    title = `已选中 ${cityById[hoverId]?.name ?? '城市'} 节点`;
    sub = '点击展开城市图层';
  } else if (hoveredProject) {
    state = 'project';
    title = `已锁定项目 · ${hoveredProject.name}`;
    sub = '点击打开项目';
  } else if (!globe.autoOn) {
    state = 'manual';
    title = '自动旋转已暂停';
    sub = '点击右侧播放键继续';
  }

  const key = `${state}|${title}|${sub}`;
  if (key !== lastStatusKey) {
    lastStatusKey = key;
    statusEl.dataset.state = state;
    stateTitle.textContent = title;
    stateSub.textContent = sub;
  }

  body.classList.toggle('is-hovering-globe', globe.hoverGlobe && !globe.dragging);
  body.classList.toggle('is-dragging', globe.dragging);

  const paused = !globe.autoOn;
  controlsEl.classList.toggle('is-paused', paused);
  btnRotate.setAttribute('aria-label', paused ? '继续自动旋转' : '暂停自动旋转');
  btnRotate.title = paused ? '继续自动旋转' : '暂停自动旋转';
}

function resetAll() {
  if (activeId) closeLayer();
  if (!globe) return;
  globe.setAutoOn(true);
  globe.resetView();
  updateStatus();
}

// ---------------------------------------------------------------------------
// Project orbit UI
// ---------------------------------------------------------------------------
const projectsUI = new ProjectsUI({
  stage: $('#project-stage'),
  track: $('#project-track'),
  dots: $('#project-dots'),
  prevBtn: $('#project-prev'),
  nextBtn: $('#project-next'),
  currentEl: $('#project-current'),
  totalEl: $('#project-total'),
  orbitEl: $('#project-orbit'),
  emptyEl: $('#showcase-empty'),
  showcaseEl: $('#project-showcase'),
  reducedMotion,
  onHoverChange: (project) => {
    hoveredProject = project;
    if (globe) globe.setProjectHover(!!project);
    updateStatus();
  },
  onActiveChange: (project) => {
    contentUI?.setProject(project);
  },
});

contentUI = new ProjectContentUI({
  container: $('#project-content'),
  pollMs: 5000,
  reducedMotion,
});
contentUI.setProject(projectsUI.activeProject);

const projectRays = new ProjectRays({
  svg: $('#project-rays'),
  projectsUI,
  getCities: () => (globe && globe.ready ? globe.projectCities() : []),
});

function syncOrbitAvailability() {
  const W = window.innerWidth;
  const H = window.innerHeight;
  let on = false;
  if (W > 980 && projectsUI.projects.length >= 3 && globe && globe.ready) {
    // The satellite orbit is an elliptical ring around the globe. Enable it
    // only when every icon stays clear of the project panel (left), the
    // visitor HUD (right), the slogan dock and the top bar.
    const c = globe.getGlobeCircle();
    const panel = projectPanel.getBoundingClientRect();
    const hero = heroDock.getBoundingClientRect();
    const bottomLimit = hero.height > 0 ? hero.top - 10 : H - 42;
    const leftLimit = panel.width > 0 && panel.height > 0 ? panel.right : 0;
    let rightLimit = W - 10;
    const vp = visitorPanel.getBoundingClientRect();
    if (vp.width > 0 && vp.height > 0) rightLimit = vp.left + 6;
    const padX = 30 + 18;
    const padY = 38 + 18;
    on = c.x - c.r - padX >= leftLimit - 12
      && c.x + c.r + padX <= rightLimit
      && c.y - c.r - padY >= 70
      && c.y + c.r + padY + 6 <= bottomLimit;
  }
  if (on !== lastOrbitOn) {
    lastOrbitOn = on;
    body.classList.toggle('no-orbit', !on);
  }
  return on;
}

/** Re-read /api/v1/projects after the manager changes something. */
async function refreshSiteProjects(preferredId = null) {
  const previous = preferredId || projectsUI.activeProject?.id || null;
  try {
    const result = await projectsUI.load();
    body.classList.toggle('projects-offline', result.count === 0);
    if (previous) {
      const idx = projectsUI.projects.findIndex((p) => p.id === previous);
      if (idx >= 0) projectsUI.setActive(idx, true);
    }
    measureLabels();
    syncOrbitAvailability();
    scheduleSafeFrame();
  } catch (err) {
    console.warn('[atlas] project refresh failed', err);
  }
}

const manager = new ProjectManager({
  onChanged: (changedId) => refreshSiteProjects(changedId),
});

// ---------------------------------------------------------------------------
// Visitor signal
// ---------------------------------------------------------------------------
const visitsUI = new VisitSignalUI({
  totalEl: $('#visit-total'),
  todayEl: $('#visit-today'),
  uniqueEl: $('#visit-unique'),
  regionCountEl: $('#visit-regions'),
  regionsEl: $('#visitor-regions'),
  originEl: $('#visitor-origin'),
  originTextEl: $('#visitor-origin-text'),
  miniEl: $('#visitor-mini'),
  miniTodayEl: $('#vm-today'),
  miniTotalEl: $('#vm-total'),
  miniOriginEl: $('#vm-origin'),
  reducedMotion,
  onVisit: ({ visit }) => {
    if (visit?.region) queueVisitorBeam(visit.region);
  },
});

function queueVisitorBeam(region) {
  if (!region) return;
  if (!globe || !globe.ready) {
    pendingBeamRegion = region;
    return;
  }
  if (globe.triggerVisitorBeam(region)) {
    const place = formatRegion(region).split(' · ')[0] || '未知地区';
    visitChipPlaceEl.textContent = place;
    scheduleSafeFrame();
  }
}

function updateVisitChip() {
  if (!globe || !visitChipEl) return;
  const beacon = globe.getVisitorBeacon();
  if (!beacon || beacon.age < 0.15 || beacon.age > 4.8 || beacon.x < 30 || beacon.x > globe.width - 30
    || beacon.y < 80 || beacon.y > globe.height - 76) {
    visitChipEl.classList.remove('is-visible');
    return;
  }
  visitChipEl.style.setProperty('--vx', `${beacon.x.toFixed(1)}px`);
  visitChipEl.style.setProperty('--vy', `${beacon.y.toFixed(1)}px`);
  visitChipEl.classList.add('is-visible');
}

// ---------------------------------------------------------------------------
// Layout coupling: fit the globe between the project panel (left), the
// visitor HUD / city layer (right), the top bar and the bottom slogan dock.
// ---------------------------------------------------------------------------
function isUiTransitioning(el) {
  return !!el && typeof el.getAnimations === 'function'
    && el.getAnimations().some((anim) => anim.playState === 'running');
}

function computeSafeFrame() {
  if (!globe) return;
  if (activeId) return;
  // The slogan dock, visitor panel and project panel slide in/out with the
  // city layer. Do not capture their mid-transition rects (they carry a
  // translate), otherwise the globe would lock itself into a too-small frame.
  if (isUiTransitioning(heroDock) || isUiTransitioning(visitorPanel) || isUiTransitioning(projectPanel)) {
    scheduleSafeFrame();
    return;
  }
  const W = window.innerWidth;
  const H = window.innerHeight;
  const panel = projectPanel.getBoundingClientRect();
  const hero = heroDock.getBoundingClientRect();
  if (W <= 980) {
    const top = Math.min(Math.max(panel.bottom + 6, 140), H - 130);
    let bottom = hero.height > 0 ? hero.top - 8 : H - 62;
    bottom = Math.min(bottom, H - 44);
    bottom = Math.max(bottom, top + 110);
    globe.setStageFrame({ top, bottom, left: 0, right: W, centerX: W / 2 });
    return;
  }
  const top = 76;
  let bottom = hero.height > 0 ? hero.top - 18 : H - 72;
  bottom = Math.max(bottom, top + 240);
  let left = panel.width > 0 ? panel.right : 0;
  let right = W;
  const vp = visitorPanel.getBoundingClientRect();
  if (vp.width > 0 && vp.height > 0) right = vp.left;
  globe.setStageFrame({ top, bottom, left, right, centerX: (left + right) / 2 });
}

function scheduleSafeFrame() {
  if (safeFrameRaf) return;
  safeFrameRaf = requestAnimationFrame(() => {
    safeFrameRaf = 0;
    computeSafeFrame();
    syncOrbitAvailability();
  });
}

// ---------------------------------------------------------------------------
// Clock
// ---------------------------------------------------------------------------
function tickClock() {
  const now = new Date();
  const t = localTimeParts('Asia/Shanghai', now);
  if (topClock) topClock.textContent = `${t.h}:${t.m}:${t.s}`;

  if (activeId) {
    const city = cityById[activeId];
    const lt = localTimeParts(city.tz, now);
    const clockEl = $('#layer-clock');
    const dateEl = $('#layer-date');
    const tzEl = $('#layer-tz');
    if (clockEl) clockEl.textContent = `${lt.h}:${lt.m}:${lt.s}`;
    if (dateEl) dateEl.textContent = localDateLabel(city.tz, now);
    if (tzEl) tzEl.textContent = tzOffsetLabel(city.tz, now);
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
function showFatal(message) {
  body.classList.remove('is-ready');
  loaderEl.style.display = 'flex';
  $('.loader-title').textContent = '无法接入地球';
  $('.loader-sub').textContent = message;
}

function bindUI() {
  btnRotate.addEventListener('click', () => {
    if (!globe) return;
    globe.setAutoOn(!globe.autoOn);
    updateStatus();
  });
  btnZoomIn.addEventListener('click', () => globe?.zoomBy(0.9));
  btnZoomOut.addEventListener('click', () => globe?.zoomBy(1.1));
  btnReset.addEventListener('click', resetAll);

  layerEl.addEventListener('click', (e) => {
    if (e.target.closest('#layer-close')) {
      closeLayer();
      return;
    }
    const row = e.target.closest('[data-goto]');
    if (row) selectCity(row.dataset.goto);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (manager.isOpen()) {
      manager.close();
      return;
    }
    if (activeId) closeLayer();
  });

  window.addEventListener('blur', () => {
    hoverId = null;
    globe?.setHoveredCity(null);
    updateStatus();
  });

  window.addEventListener('resize', scheduleSafeFrame);

  if (document.fonts?.ready) {
    document.fonts.ready.then(() => {
      measureLabels();
      scheduleSafeFrame();
    });
  }
}

function startLoop() {
  let last = performance.now();
  const frame = (now) => {
    requestAnimationFrame(frame);
    const dt = clamp((now - last) / 1000, 0.001, 0.1);
    last = now;
    if (!globe) return;
    globe.update(dt);
    if (globe.ready) {
      globe.render();
      updateMarkers();
    }
    const circle = globe.ready ? globe.getGlobeCircle() : null;
    const orbitOn = syncOrbitAvailability();
    projectsUI.tick(dt, {
      circle,
      orbitEnabled: orbitOn,
      externallyPaused: !!activeId,
    });
    projectRays.update(dt, { orbitEnabled: orbitOn });
    updateVisitChip();
  };
  requestAnimationFrame(frame);
}

function boot() {
  initStaticUI();
  createMarkers();
  bindUI();
  tickClock();
  setInterval(tickClock, 1000);

  try {
    globe = new GlobeScene(canvas, { reducedMotion });
  } catch (err) {
    console.error(err);
    showFatal('当前浏览器无法创建 WebGL 上下文，请开启硬件加速或换用 Chrome / Edge。');
    return;
  }

  globe.onStateChange = updateStatus;
  window.__orbitalGlobe = globe;
  window.__atlas = { projectsUI, visitsUI, contentUI, projectRays };
  updateStatus();
  startLoop();

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => scheduleSafeFrame());
    ro.observe(projectPanel);
    ro.observe(heroDock);
    ro.observe(visitorPanel);
  }

  const projectsPromise = projectsUI.load().catch((err) => {
    console.warn('[atlas] project load failed', err);
    return { count: 0, source: 'none' };
  });

  Promise.all([globe.readyPromise, projectsPromise]).then(([, projectResult]) => {
    if (projectResult.count === 0) body.classList.add('projects-offline');
    syncOrbitAvailability();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        computeSafeFrame();
        body.classList.remove('is-loading');
        body.classList.add('is-ready');
        measureLabels();
        scheduleSafeFrame();
        if (pendingBeamRegion) {
          const region = pendingBeamRegion;
          pendingBeamRegion = null;
          queueVisitorBeam(region);
        }
        // Visitor signal is recorded after the reveal so its beam is visible.
        visitsUI.start();
      });
    });
  }).catch((err) => {
    console.error(err);
    showFatal('地球贴图加载失败，请刷新页面重试。');
  });
}

boot();
