// Validation for project-pushed content shown below the project card.
// Declarative blocks only — no raw HTML / scripts. See docs/CONTENT_PUSH_PLAN.md.

import { HttpError } from './util.mjs';

export const CONTENT_KINDS = ['stat-grid', 'chart', 'markdown', 'list', 'table', 'progress', 'image'];
const CHART_TYPES = new Set(['line', 'area', 'bar', 'candlestick']);
const TONES = new Set(['mint', 'amber', 'blue', 'pink', 'violet', 'red', 'green', 'muted']);
const DIRECTIONS = new Set(['up', 'down', 'flat']);
const MAX_BLOCKS = 12;

function bad(path, message) {
  throw new HttpError(400, 'validation_error', `${path}: ${message}`, [{ path, message }]);
}

function isObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function optText(value, path, max) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') bad(path, '必须是字符串。');
  if (value.length > max) bad(path, `不能超过 ${max} 个字符。`);
  return value;
}

function reqText(value, path, max) {
  if (typeof value !== 'string') bad(path, '必须是字符串。');
  if (!value.trim()) bad(path, '不能为空。');
  if (value.length > max) bad(path, `不能超过 ${max} 个字符。`);
  return value;
}

function scalarText(value, path, max) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string') {
    if (value.length > max) bad(path, `不能超过 ${max} 个字符。`);
    return value;
  }
  bad(path, '必须是字符串或数字。');
  return '';
}

function httpsUrl(value, path, max = 500) {
  if (typeof value !== 'string' || !value.trim()) bad(path, '必须是 https 链接。');
  const v = value.trim();
  if (v.length > max) bad(path, `链接不能超过 ${max} 个字符。`);
  try {
    const url = new URL(v);
    if (url.protocol !== 'https:' || !url.hostname) bad(path, '只允许 https:// 链接。');
  } catch {
    bad(path, '只允许合法的 https:// 链接。');
  }
  return v;
}

function imageSrc(value, path) {
  if (typeof value !== 'string' || !value.trim()) bad(path, '必须是 https 图片或站内路径。');
  const v = value.trim();
  if (v.length > 500) bad(path, '图片地址不能超过 500 个字符。');
  if (/^\/[A-Za-z0-9._/-]+$/.test(v) && !v.includes('..') && !v.startsWith('//')) return v;
  return httpsUrl(v, path, 500);
}

function tone(value, path) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !TONES.has(value)) bad(path, `tone 只能是 ${[...TONES].join(' / ')}。`);
  return value;
}

function commonBlock(block, path) {
  const out = {};
  if (block.id !== undefined) {
    if (typeof block.id !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(block.id)) bad(`${path}.id`, 'id 需为 1–32 位字母、数字、下划线或连字符。');
    out.id = block.id;
  }
  const title = optText(block.title, `${path}.title`, 80);
  if (title !== undefined) out.title = title;
  const blockTone = tone(block.tone, `${path}.tone`);
  if (blockTone) out.tone = blockTone;
  if (block.span !== undefined) {
    if (block.span !== 'full' && block.span !== 'half') bad(`${path}.span`, 'span 只能是 full 或 half。');
    out.span = block.span;
  }
  return out;
}

function validateStatGrid(block, path) {
  if (!Array.isArray(block.items) || block.items.length < 1 || block.items.length > 8) bad(`${path}.items`, '需要 1–8 个指标。');
  return {
    items: block.items.map((item, i) => {
      const p = `${path}.items[${i}]`;
      if (!isObject(item)) bad(p, '必须是对象。');
      const out = {
        label: reqText(item.label, `${p}.label`, 40),
        value: scalarText(item.value, `${p}.value`, 40),
      };
      if (item.unit !== undefined) out.unit = optText(item.unit, `${p}.unit`, 16);
      if (item.delta !== undefined) out.delta = optText(item.delta, `${p}.delta`, 24);
      if (item.direction !== undefined) {
        if (!DIRECTIONS.has(item.direction)) bad(`${p}.direction`, 'direction 只能是 up / down / flat。');
        out.direction = item.direction;
      }
      const itemTone = tone(item.tone, `${p}.tone`);
      if (itemTone) out.tone = itemTone;
      return out;
    }),
  };
}

function validateChart(block, path) {
  if (!CHART_TYPES.has(block.chart)) bad(`${path}.chart`, `chart 只能是 ${[...CHART_TYPES].join(' / ')}。`);
  if (!Array.isArray(block.series) || block.series.length < 1 || block.series.length > 4) bad(`${path}.series`, '需要 1–4 条数据序列。');
  const out = {
    chart: block.chart,
    series: block.series.map((series, si) => {
      const sp = `${path}.series[${si}]`;
      if (!isObject(series)) bad(sp, '必须是对象。');
      const name = optText(series.name, `${sp}.name`, 40);
      const st = tone(series.tone, `${sp}.tone`);
      if (!Array.isArray(series.points) || series.points.length < 1 || series.points.length > 240) bad(`${sp}.points`, '需要 1–240 个数据点。');
      let points;
      if (block.chart === 'candlestick') {
        points = series.points.map((point, pi) => {
          const pp = `${sp}.points[${pi}]`;
          if (!isObject(point)) bad(pp, 'K 线数据点必须是对象 { t, o, h, l, c }。');
          const o = Number(point.o);
          const h = Number(point.h);
          const l = Number(point.l);
          const c = Number(point.c);
          if (![o, h, l, c].every(Number.isFinite)) bad(pp, 'o/h/l/c 必须是数字。');
          return { t: point.t === undefined ? String(pi + 1) : scalarText(point.t, `${pp}.t`, 24), o, h, l, c };
        });
      } else {
        points = series.points.map((point, pi) => {
          const pp = `${sp}.points[${pi}]`;
          let x;
          let y;
          if (Array.isArray(point) && point.length >= 2) {
            x = point[0];
            y = point[1];
          } else if (isObject(point)) {
            x = point.x !== undefined ? point.x : (point.t !== undefined ? point.t : (point.label !== undefined ? point.label : pi + 1));
            y = point.y !== undefined ? point.y : (point.value !== undefined ? point.value : point.v);
          } else {
            bad(pp, '数据点格式应为 [x, y] 或 { x, y }。');
          }
          const yy = Number(y);
          if (!Number.isFinite(yy)) bad(pp, 'y 必须是数字。');
          if (typeof x === 'number' && !Number.isFinite(x)) bad(pp, 'x 必须是字符串或数字。');
          if (typeof x !== 'string' && typeof x !== 'number') bad(pp, 'x 必须是字符串或数字。');
          return { x: typeof x === 'number' ? String(x) : x, y: yy };
        });
      }
      const outSeries = { points };
      if (name !== undefined) outSeries.name = name;
      if (st) outSeries.tone = st;
      return outSeries;
    }),
  };
  if (block.xLabel !== undefined) out.xLabel = optText(block.xLabel, `${path}.xLabel`, 40);
  if (block.yLabel !== undefined) out.yLabel = optText(block.yLabel, `${path}.yLabel`, 40);
  if (block.height !== undefined) {
    const h = Number(block.height);
    if (!Number.isFinite(h) || h < 60 || h > 260) bad(`${path}.height`, 'height 需为 60–260 之间的数字。');
    out.height = Math.round(h);
  }
  if (block.legend !== undefined) out.legend = !!block.legend;
  return out;
}

function validateMarkdown(block, path) {
  return { text: reqText(block.text, `${path}.text`, 2000) };
}

function validateList(block, path) {
  if (!Array.isArray(block.items) || block.items.length < 1 || block.items.length > 12) bad(`${path}.items`, '需要 1–12 行。');
  return {
    items: block.items.map((item, i) => {
      const p = `${path}.items[${i}]`;
      if (!isObject(item)) bad(p, '必须是对象。');
      const out = { label: reqText(item.label, `${p}.label`, 60) };
      if (item.value !== undefined) out.value = scalarText(item.value, `${p}.value`, 80);
      if (item.delta !== undefined) out.delta = optText(item.delta, `${p}.delta`, 24);
      if (item.href !== undefined) out.href = httpsUrl(item.href, `${p}.href`, 500);
      const itemTone = tone(item.tone, `${p}.tone`);
      if (itemTone) out.tone = itemTone;
      return out;
    }),
  };
}

function validateTable(block, path) {
  if (!Array.isArray(block.columns) || block.columns.length < 1 || block.columns.length > 6) bad(`${path}.columns`, '需要 1–6 列。');
  const columns = block.columns.map((col, i) => {
    const p = `${path}.columns[${i}]`;
    if (!isObject(col)) bad(p, '必须是对象。');
    const key = reqText(col.key, `${p}.key`, 24);
    const label = reqText(col.label, `${p}.label`, 30);
    const align = col.align;
    if (align !== undefined && !['left', 'right', 'center'].includes(align)) bad(`${p}.align`, 'align 只能是 left / right / center。');
    return { key, label, ...(align ? { align } : {}) };
  });
  if (!Array.isArray(block.rows) || block.rows.length < 1 || block.rows.length > 30) bad(`${path}.rows`, '需要 1–30 行。');
  const rows = block.rows.map((row, ri) => {
    const p = `${path}.rows[${ri}]`;
    if (!isObject(row)) bad(p, '必须是对象。');
    const out = {};
    for (const col of columns) {
      const v = row[col.key];
      if (v === undefined || v === null) out[col.key] = '';
      else if (typeof v === 'number' && Number.isFinite(v)) out[col.key] = String(v);
      else if (typeof v === 'string') {
        if (v.length > 120) bad(`${p}.${col.key}`, '单元格不能超过 120 个字符。');
        out[col.key] = v;
      } else {
        bad(`${p}.${col.key}`, '单元格只能是字符串或数字。');
      }
    }
    return out;
  });
  return { columns, rows };
}

function validateProgress(block, path) {
  if (!Array.isArray(block.items) || block.items.length < 1 || block.items.length > 8) bad(`${path}.items`, '需要 1–8 项。');
  return {
    items: block.items.map((item, i) => {
      const p = `${path}.items[${i}]`;
      if (!isObject(item)) bad(p, '必须是对象。');
      const value = Number(item.value);
      if (!Number.isFinite(value) || value < 0 || value > 100) bad(`${p}.value`, 'value 需为 0–100 的数字。');
      const out = { label: reqText(item.label, `${p}.label`, 60), value: Math.round(value * 10) / 10 };
      if (item.display !== undefined) out.display = optText(item.display, `${p}.display`, 24);
      const itemTone = tone(item.tone, `${p}.tone`);
      if (itemTone) out.tone = itemTone;
      return out;
    }),
  };
}

function validateImage(block, path) {
  const out = { src: imageSrc(block.src, `${path}.src`) };
  if (block.alt !== undefined) out.alt = optText(block.alt, `${path}.alt`, 120);
  if (block.href !== undefined) out.href = httpsUrl(block.href, `${path}.href`, 500);
  if (block.height !== undefined) {
    const h = Number(block.height);
    if (!Number.isFinite(h) || h < 40 || h > 260) bad(`${path}.height`, 'height 需为 40–260 之间的数字。');
    out.height = Math.round(h);
  }
  return out;
}

/** Validate + normalize a pushed content payload. Throws HttpError(400). */
export function validateProjectContent(body) {
  if (!isObject(body)) bad('content', '必须是 JSON 对象。');
  const version = body.version === undefined ? 1 : body.version;
  if (version !== 1) bad('version', '目前只支持 version: 1。');
  if (!Array.isArray(body.blocks)) bad('blocks', '必须是数组。');
  if (body.blocks.length > MAX_BLOCKS) bad('blocks', `最多 ${MAX_BLOCKS} 个内容块。`);
  const out = { version: 1, blocks: [] };
  const title = optText(body.title, 'title', 80);
  if (title !== undefined) out.title = title;

  body.blocks.forEach((block, index) => {
    const path = `blocks[${index}]`;
    if (!isObject(block)) bad(path, '必须是对象。');
    if (!CONTENT_KINDS.includes(block.kind)) bad(`${path}.kind`, `不支持的内容类型，可用：${CONTENT_KINDS.join(' / ')}。`);
    const base = commonBlock(block, path);
    let specific;
    switch (block.kind) {
      case 'stat-grid': specific = validateStatGrid(block, path); break;
      case 'chart': specific = validateChart(block, path); break;
      case 'markdown': specific = validateMarkdown(block, path); break;
      case 'list': specific = validateList(block, path); break;
      case 'table': specific = validateTable(block, path); break;
      case 'progress': specific = validateProgress(block, path); break;
      case 'image': specific = validateImage(block, path); break;
      default: bad(`${path}.kind`, '不支持的内容类型。');
    }
    out.blocks.push({ ...base, kind: block.kind, ...specific });
  });

  return out;
}
