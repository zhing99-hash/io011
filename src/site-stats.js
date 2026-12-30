// Public, read-only subsite statistics. Reuse the orbit's aggregate request.
import './site-stats.css';

const number = new Intl.NumberFormat('zh-CN');
const clock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const dateTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const metrics = ['todayVisits', 'todayUnique', 'visits', 'uniqueVisitors'];

export function parseStats(data) {
  if (!Array.isArray(data?.projects) || !Number.isFinite(Date.parse(data.generatedAt))) {
    throw new Error('Invalid project statistics');
  }
  const next = new Map();
  for (const row of data.projects) {
    if (typeof row?.projectId !== 'string' || !row.projectId || next.has(row.projectId)
      || (row.siteOrigin != null && typeof row.siteOrigin !== 'string')
      || !metrics.every((key) => Number.isSafeInteger(row.totals?.[key]) && row.totals[key] >= 0)) {
      throw new Error('Invalid project totals');
    }
    next.set(row.projectId, row);
  }
  return next;
}

export class SiteStats {
  constructor() {
    this.dialog = document.querySelector('#site-stats');
    this.table = this.dialog.querySelector('table');
    this.message = this.dialog.querySelector('#stats-message');
    this.preview = document.querySelector('#project-views');
    document.querySelector('#btn-stats').addEventListener('click', () => this.dialog.showModal());
    this.dialog.querySelector('button').addEventListener('click', () => this.dialog.close());
    this.dialog.addEventListener('click', (event) => {
      if (event.target === this.dialog) this.dialog.close();
    });
  }

  select(row) {
    const show = row && row.projectId !== 'io011' && (row.siteOrigin || row.totals.visits);
    this.preview.textContent = show ? `今日浏览 ${number.format(row.totals.todayVisits)}` : '';
  }

  update(stats, generatedAt, failed) {
    // A configured site with zero views is distinct from an unrelated project.
    const rows = [...stats.values()].filter((row) =>
      row.projectId !== 'io011' && (row.siteOrigin || row.totals.visits > 0));
    const hasData = rows.length > 0;
    const overview = this.dialog.querySelector('.stats-overview');
    overview.hidden = this.table.hidden = !hasData;
    const sum = (key) => number.format(rows.reduce((n, row) => n + row.totals[key], 0));
    this.dialog.querySelector('#stats-today').textContent = sum('todayVisits');
    this.dialog.querySelector('#stats-total').textContent = sum('visits');
    this.dialog.querySelector('#stats-time').textContent = generatedAt
      ? `更新于 ${clock.format(new Date(generatedAt))}` : '';
    this.table.tBodies[0].replaceChildren(...rows.map((row) => this.makeRow(row)));
    let message = '';
    if (failed) message = hasData ? '更新失败，暂时显示上次的统计。' : '统计暂时不可用，稍后自动重试。';
    else if (!generatedAt) message = '正在读取统计…';
    else if (!hasData) message = '暂无可展示的子站。';
    else if (rows.every((row) => !row.totals.visits)) message = '暂未收到子站访问记录。';
    this.message.textContent = message;
    this.message.hidden = !message;
    this.dialog.classList.toggle('is-stale', failed);
  }

  makeRow(row) {
    const tr = document.createElement('tr');
    tr.dataset.project = row.projectId;
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = row.name;
    const domain = document.createElement('small');
    domain.textContent = row.siteOrigin?.replace(/^https:\/\//, '') || row.projectId;
    name.appendChild(domain);
    tr.appendChild(name);
    const last = Date.parse(row.lastVisitAt);
    const values = metrics.map((key) => number.format(row.totals[key]));
    values.push(Number.isFinite(last) ? dateTime.format(last) : '暂无上报');
    values.forEach((text, index) => {
      const cell = tr.insertCell();
      cell.dataset.label = this.table.tHead.rows[0].cells[index + 1].textContent;
      cell.textContent = text;
    });
    return tr;
  }
}
