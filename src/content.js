// Project Signal — renders declarative content blocks pushed by a project
// beneath its card. No remote HTML is injected: every text value goes through
// textContent, URLs are limited to https / site paths, and charts are drawn
// with a small dependency-free SVG renderer.

const SVG_NS = 'http://www.w3.org/2000/svg';
const TONES = new Set(['mint', 'amber', 'blue', 'pink', 'violet', 'red', 'green', 'muted']);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function safeHttps(value) {
  if (typeof value !== 'string') return null;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

function safeImageSrc(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (/^\/[A-Za-z0-9._/-]+$/.test(v) && !v.includes('..') && !v.startsWith('//')) return v;
  return safeHttps(v);
}

function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  } catch {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

function pointX(point) {
  if (Array.isArray(point)) return point[0];
  if (point && typeof point === 'object') {
    if (point.x !== undefined) return point.x;
    if (point.t !== undefined) return point.t;
    if (point.label !== undefined) return point.label;
  }
  return '';
}

function pointY(point) {
  if (Array.isArray(point)) return Number(point[1]);
  if (point && typeof point === 'object') {
    const v = point.y !== undefined ? point.y : (point.value !== undefined ? point.value : point.v);
    return Number(v);
  }
  return NaN;
}

// ---- limited, safe inline Markdown ----------------------------------------
function appendInline(parent, text) {
  const re = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\(https:\/\/[^)\s]+\)|\*[^*\n]+\*)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) parent.append(document.createTextNode(text.slice(last, m.index)));
    const tok = m[0];
    if (tok.startsWith('**')) {
      parent.append(el('strong', '', tok.slice(2, -2)));
    } else if (tok.startsWith('`')) {
      parent.append(el('code', '', tok.slice(1, -1)));
    } else if (tok.startsWith('[')) {
      const link = /^\[([^\]]+)\]\((https:\/\/[^)\s]+)\)$/.exec(tok);
      const href = link ? safeHttps(link[2]) : null;
      if (href) {
        const a = el('a', '', link[1]);
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        parent.append(a);
      } else {
        parent.append(document.createTextNode(tok));
      }
    } else if (tok.startsWith('*')) {
      parent.append(el('em', '', tok.slice(1, -1)));
    }
    last = re.lastIndex;
  }
  if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
}

function renderMarkdown(text) {
  const wrap = el('div', 'pc-md');
  let paragraph = null;
  let list = null;
  const flushParagraph = () => { paragraph = null; };
  const flushList = () => { list = null; };
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine;
    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      flushParagraph();
      if (!list) {
        list = el('ul');
        wrap.append(list);
      }
      const li = el('li');
      appendInline(li, bullet[1]);
      list.append(li);
      continue;
    }
    flushList();
    if (!paragraph) {
      paragraph = el('p');
      wrap.append(paragraph);
    } else {
      paragraph.append(document.createTextNode(' '));
    }
    appendInline(paragraph, line.trim());
  }
  return wrap;
}

// ---- blocks ---------------------------------------------------------------
function renderStatGrid(block) {
  const grid = el('div', 'pc-stats');
  for (const item of block.items || []) {
    const card = el('div', 'pc-stat');
    if (TONES.has(item.tone)) card.classList.add(`tone-${item.tone}`);
    card.append(el('span', 'pc-stat-label', item.label));
    const valueRow = el('div', 'pc-stat-value');
    valueRow.append(el('span', '', item.value));
    if (item.unit) valueRow.append(el('small', '', item.unit));
    if (item.delta) {
      const dir = item.direction || 'flat';
      valueRow.append(el('span', `pc-stat-delta ${dir}`, item.delta));
    }
    card.append(valueRow);
    grid.append(card);
  }
  return grid;
}

function renderChart(block) {
  const wrap = el('div', 'pc-chart');
  const width = 320;
  const height = Math.max(60, Math.min(260, Number(block.height) || 120));
  const m = { top: 6, right: 7, bottom: 12, left: 7 };
  const innerW = width - m.left - m.right;
  const innerH = height - m.top - m.bottom;
  const series = Array.isArray(block.series) ? block.series : [];
  const isCandle = block.chart === 'candlestick';

  const legend = el('div', 'pc-chart-legend');
  let legendCount = 0;
  for (let si = 0; si < series.length; si += 1) {
    const s = series[si];
    if (!s.name) continue;
    const item = el('span', `pc-legend-item s${si % 4}`);
    item.append(el('i', 'pc-legend-dot'));
    const last = s.points?.[s.points.length - 1];
    const lastValue = last ? (isCandle ? Number(last.c) : pointY(last)) : null;
    item.append(document.createTextNode(s.name + (lastValue !== null && Number.isFinite(lastValue) ? ` ${lastValue}` : '')));
    legend.append(item);
    legendCount += 1;
  }
  if (legendCount) wrap.append(legend);

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': block.chart === 'candlestick' ? 'K 线走势图' : '走势图',
    preserveAspectRatio: 'none',
  });
  const vals = [];
  if (isCandle) {
    for (const s of series) for (const p of s.points || []) { vals.push(Number(p.l), Number(p.h)); }
  } else {
    for (const s of series) for (const p of s.points || []) vals.push(pointY(p));
  }
  const finite = vals.filter(Number.isFinite);
  let lo = finite.length ? Math.min(...finite) : 0;
  let hi = finite.length ? Math.max(...finite) : 1;
  if (lo === hi) {
    const pad = Math.abs(lo) * 0.02 || 1;
    lo -= pad; hi += pad;
  } else {
    const pad = (hi - lo) * 0.08;
    lo -= pad; hi += pad;
  }
  const yPos = (v) => m.top + ((hi - v) / (hi - lo)) * innerH;

  for (const frac of [0, 0.5, 1]) {
    const y = m.top + frac * innerH;
    svg.append(svgEl('line', { class: 'pc-grid', x1: m.left, y1: y.toFixed(1), x2: width - m.right, y2: y.toFixed(1) }));
  }

  const maxPoints = Math.max(1, ...series.map((s) => (s.points ? s.points.length : 0)));

  if (isCandle) {
    const slot = innerW / Math.max(1, maxPoints);
    const bodyW = Math.max(2, Math.min(11, slot * 0.58));
    for (let si = 0; si < series.length; si += 1) {
      const s = series[si];
      const pts = s.points || [];
      for (let i = 0; i < pts.length; i += 1) {
        const p = pts[i];
        const x = m.left + (i + 0.5) * slot;
        const up = Number(p.c) >= Number(p.o);
        const cls = up ? 'up' : 'down';
        svg.append(svgEl('line', {
          class: `pc-candle-wick ${cls}`, x1: x.toFixed(1), y1: yPos(Number(p.h)).toFixed(1),
          x2: x.toFixed(1), y2: yPos(Number(p.l)).toFixed(1), 'stroke-width': 0.9,
        }));
        const top = yPos(Math.max(Number(p.o), Number(p.c)));
        const bottom = yPos(Math.min(Number(p.o), Number(p.c)));
        svg.append(svgEl('rect', {
          class: `pc-candle-body ${cls}`, x: (x - bodyW / 2).toFixed(1), y: top.toFixed(1),
          width: bodyW.toFixed(1), height: Math.max(1, bottom - top).toFixed(1), rx: 0.6,
        }));
      }
    }
  } else if (block.chart === 'bar') {
    const slot = innerW / Math.max(1, maxPoints);
    const groupW = Math.min(slot * 0.72, slot - 2);
    const barW = Math.max(1, groupW / Math.max(1, series.length));
    const base = m.top + innerH;
    for (let si = 0; si < series.length; si += 1) {
      const pts = series[si].points || [];
      for (let i = 0; i < pts.length; i += 1) {
        const y = yPos(pointY(pts[i]));
        const x = m.left + (i + 0.5) * slot - groupW / 2 + si * barW;
        svg.append(svgEl('rect', {
          class: `pc-bar s${si % 4}`, x: x.toFixed(1), y: Math.min(y, base).toFixed(1),
          width: Math.max(1, barW - 1).toFixed(1), height: Math.max(1, Math.abs(base - y)).toFixed(1), rx: 0.8,
        }));
      }
    }
  } else {
    for (let si = 0; si < series.length; si += 1) {
      const pts = series[si].points || [];
      const coords = pts.map((p, i) => {
        const x = m.left + (pts.length <= 1 ? innerW / 2 : (i / (pts.length - 1)) * innerW);
        return [x, yPos(pointY(p))];
      });
      if (!coords.length) continue;
      if (block.chart === 'area') {
        const base = m.top + innerH;
        let d = `M ${coords[0][0].toFixed(1)} ${base.toFixed(1)}`;
        for (const [x, y] of coords) d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
        d += ` L ${coords[coords.length - 1][0].toFixed(1)} ${base.toFixed(1)} Z`;
        svg.append(svgEl('path', { class: `pc-area s${si % 4}`, d }));
      }
      if (coords.length === 1) {
        svg.append(svgEl('circle', { class: `pc-line s${si % 4}`, cx: coords[0][0].toFixed(1), cy: coords[0][1].toFixed(1), r: 2.4, fill: 'currentColor' }));
      } else {
        svg.append(svgEl('polyline', {
          class: `pc-line s${si % 4}`, points: coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '),
        }));
      }
    }
  }

  // First / last x labels along the bottom.
  const first = series[0]?.points?.[0];
  const last = series[0]?.points?.[series[0]?.points?.length - 1];
  const firstX = first ? (isCandle ? first.t : pointX(first)) : '';
  const lastX = last ? (isCandle ? last.t : pointX(last)) : '';
  if (firstX !== '' && firstX !== undefined) {
    const t = svgEl('text', { class: 'pc-axis-text', x: m.left, y: height - 1, 'text-anchor': 'start' });
    t.textContent = String(firstX);
    svg.append(t);
  }
  if (lastX !== '' && lastX !== undefined && String(lastX) !== String(firstX)) {
    const t = svgEl('text', { class: 'pc-axis-text', x: width - m.right, y: height - 1, 'text-anchor': 'end' });
    t.textContent = String(lastX);
    svg.append(t);
  }

  wrap.append(svg);
  if (block.xLabel || block.yLabel) {
    const foot = el('div', 'pc-chart-foot');
    foot.append(el('span', '', block.xLabel || ''));
    foot.append(el('span', '', block.yLabel || ''));
    wrap.append(foot);
  }
  return wrap;
}

function renderList(block) {
  const list = el('div', 'pc-list');
  for (const item of block.items || []) {
    const href = safeHttps(item.href);
    const row = href ? el('a', 'pc-list-row') : el('div', 'pc-list-row');
    if (href) {
      row.href = href;
      row.target = '_blank';
      row.rel = 'noopener noreferrer';
    }
    row.append(el('span', 'pc-list-label', item.label));
    if (item.delta) row.append(el('span', `pc-list-delta ${item.direction || (String(item.delta).startsWith('-') ? 'down' : 'up')}`, item.delta));
    if (item.value !== undefined) row.append(el('span', 'pc-list-value', item.value));
    list.append(row);
  }
  return list;
}

function renderTable(block) {
  const wrap = el('div', 'pc-table-wrap');
  const table = el('table', 'pc-table');
  const thead = el('thead');
  const tr = el('tr');
  for (const col of block.columns || []) {
    const th = el('th', col.align ? `align-${col.align}` : '', col.label);
    th.scope = 'col';
    tr.append(th);
  }
  thead.append(tr);
  table.append(thead);
  const tbody = el('tbody');
  for (const row of block.rows || []) {
    const tr = el('tr');
    for (const col of block.columns || []) {
      const td = el('td', col.align ? `align-${col.align}` : '', row[col.key] === undefined ? '' : row[col.key]);
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(tbody);
  wrap.append(table);
  return wrap;
}

function renderProgress(block) {
  const list = el('div', 'pc-progress');
  for (const item of block.items || []) {
    const row = el('div', 'pc-progress-row');
    const line = el('div', 'pc-progress-line');
    line.append(el('span', '', item.label));
    line.append(el('span', '', item.display || `${item.value}%`));
    const bar = el('div', 'pc-progress-bar');
    const fill = el('div', 'pc-progress-fill');
    fill.style.width = `${Math.max(0, Math.min(100, Number(item.value) || 0))}%`;
    bar.append(fill);
    row.append(line, bar);
    list.append(row);
  }
  return list;
}

function renderImage(block) {
  const src = safeImageSrc(block.src);
  if (!src) return null;
  const figure = el('figure', 'pc-image');
  const img = el('img');
  img.src = src;
  img.alt = block.alt || '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';
  if (block.height) img.style.height = `${Math.max(40, Math.min(260, Number(block.height)))}px`;
  const href = safeHttps(block.href);
  if (href) {
    const a = el('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.append(img);
    figure.append(a);
  } else {
    figure.append(img);
  }
  return figure;
}

function renderBlock(block) {
  if (!block || typeof block !== 'object') return null;
  const wrap = el('div', 'pc-block');
  if (block.title) wrap.append(el('div', 'pc-block-title', block.title));
  let body = null;
  switch (block.kind) {
    case 'stat-grid': body = renderStatGrid(block); break;
    case 'chart': body = renderChart(block); break;
    case 'markdown': body = renderMarkdown(block.text || ''); break;
    case 'list': body = renderList(block); break;
    case 'table': body = renderTable(block); break;
    case 'progress': body = renderProgress(block); break;
    case 'image': body = renderImage(block); break;
    default: break;
  }
  if (!body) return null;
  wrap.append(body);
  return wrap;
}

/** Render a pushed content payload into container. Returns true if visible. */
export function renderProjectContent(container, payload, meta = {}) {
  container.replaceChildren();
  const blocks = Array.isArray(payload?.blocks) ? payload.blocks : [];
  if (!blocks.length) {
    container.hidden = true;
    return false;
  }
  const head = el('div', 'pc-head');
  head.append(el('span', 'pc-live', 'LIVE'));
  if (payload.title) head.append(el('span', 'pc-title', payload.title));
  const time = fmtTime(meta.updatedAt);
  if (time) head.append(el('span', 'pc-time', `更新 ${time}`));
  container.append(head);

  const list = el('div', 'pc-blocks');
  let count = 0;
  for (const block of blocks) {
    const node = renderBlock(block);
    if (node) { list.append(node); count += 1; }
  }
  if (!count) {
    container.replaceChildren();
    container.hidden = true;
    return false;
  }
  container.append(list);
  container.hidden = false;
  return true;
}

/**
 * Fetches + caches content for the active project and polls it for updates.
 * Switching the project aborts the previous request and renders cached content
 * instantly when available. 304 responses keep the current DOM untouched.
 */
export class ProjectContentUI {
  constructor({ container, pollMs = 5000 }) {
    this.container = container;
    this.pollMs = pollMs;
    this.current = null;
    this.cache = new Map();
    this.seq = 0;
    this.abort = null;
    this.lastRun = 0;
    this.timer = window.setInterval(() => this.refresh(), pollMs);
  }

  setProject(project) {
    const next = project && typeof project.id === 'string' ? project : null;
    const prevId = this.current?.id || null;
    const nextId = next?.id || null;
    if (prevId === nextId) return;
    this.current = next;
    this.seq += 1;
    if (this.abort) {
      try { this.abort.abort(); } catch { /* ignore */ }
      this.abort = null;
    }
    if (!next) {
      this.hide();
      return;
    }
    const cached = this.cache.get(next.id);
    if (cached) {
      renderProjectContent(this.container, cached.content, cached);
    } else {
      this.hide();
    }
    this.refresh({ force: true });
  }

  hide() {
    this.container.hidden = true;
    this.container.replaceChildren();
  }

  async refresh({ force = false } = {}) {
    const project = this.current;
    if (!project) return;
    const cached = this.cache.get(project.id);
    const now = Date.now();
    if (!force && cached && now - (cached.fetchedAt || 0) < 1200) return;
    if (now - this.lastRun < 300 && !force) return;
    this.lastRun = now;
    const seq = this.seq;
    const controller = new AbortController();
    if (this.abort) {
      try { this.abort.abort(); } catch { /* ignore */ }
    }
    this.abort = controller;
    const timeout = window.setTimeout(() => controller.abort(), 4500);
    try {
      const headers = {};
      if (cached?.etag) headers['If-None-Match'] = cached.etag;
      const res = await fetch(`/api/v1/projects/${encodeURIComponent(project.id)}/content`, {
        headers, signal: controller.signal, cache: 'no-store',
      });
      if (res.status === 304) {
        if (cached) cached.fetchedAt = Date.now();
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      if (this.seq !== seq || this.current?.id !== project.id) return;
      const item = {
        content: data.content, revision: data.revision, updatedAt: data.updatedAt,
        etag: data.etag, fetchedAt: Date.now(),
      };
      this.cache.set(project.id, item);
      renderProjectContent(this.container, item.content, item);
    } catch {
      // Keep the previous content (if any) on network errors/timeouts.
    } finally {
      window.clearTimeout(timeout);
      if (this.abort === controller) this.abort = null;
    }
  }
}
