// Project manager — token-gated editor for showcase projects.
// Reads/writes the same /api/v1 endpoints that projects use; the token lives in
// sessionStorage for the current tab only and is never embedded in the page.

import { monogramFor } from './projects.js';

const TOKEN_KEY = 'io011-atlas-admin-token';
const ID_RE = /^[a-z0-9][a-z0-9._-]{1,39}$/;
const ACCENT_RE = /^#[0-9a-fA-F]{6}$/;
const HTTPS_RE = /^https:\/\//i;
const STATUSES = new Set(['active', 'wip', 'archived']);
const ACCENTS = ['#7ef7e4', '#4f8cff', '#ffb86b', '#ff8fb3', '#b49cff', '#ffd166', '#63d8ff', '#ff9a7a'];
const MAX_ICON_BYTES = Math.floor(1.5 * 1024 * 1024);
const ICON_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);

function isHttps(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !!url.hostname;
  } catch {
    return false;
  }
}

function isIconPath(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  if (isHttps(value)) return true;
  return /^\/[A-Za-z0-9._/-]+$/.test(value) && !value.includes('..') && !value.startsWith('//');
}

function parseTagsInput(text) {
  const out = [];
  const seen = new Set();
  for (const raw of String(text || '').split(/[,，\n]+/)) {
    const tag = raw.trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

function isIconUrl(icon) {
  if (!isIconPath(icon)) return false;
  return true;
}

export class ProjectManager {
  constructor({ onChanged = async () => {}, basePath = '' } = {}) {
    this.basePath = basePath;
    this.onChanged = onChanged;

    const byId = (id) => document.getElementById(id);
    this.el = {
      trigger: byId('btn-manage'),
      root: byId('manager'),
      panel: byId('manager-panel'),
      close: byId('manager-close'),
      auth: byId('manager-auth'),
      authForm: byId('manager-auth-form'),
      tokenInput: byId('manager-token-input'),
      authSubmit: byId('manager-auth-submit'),
      authMsg: byId('manager-auth-msg'),
      body: byId('manager-body'),
      tokenState: byId('manager-token-state'),
      logout: byId('manager-logout'),
      loading: byId('manager-loading'),
      list: byId('manager-list'),
      count: byId('manager-count'),
      add: byId('manager-add'),
      refresh: byId('manager-refresh'),
      form: byId('manager-form'),
      formMode: byId('manager-form-mode'),
      formTitle: byId('manager-form-title'),
      sourceBadge: byId('manager-source-badge'),
      sourceNote: byId('manager-source-note'),
      idField: byId('manager-id-field'),
      id: byId('manager-id'),
      name: byId('manager-name'),
      tagline: byId('manager-tagline'),
      url: byId('manager-url'),
      repo: byId('manager-repo'),
      icon: byId('manager-icon'),
      iconFile: byId('manager-icon-file'),
      iconClear: byId('manager-icon-clear'),
      iconPreview: byId('manager-icon-preview'),
      uploadMsg: byId('manager-upload-msg'),
      description: byId('manager-description'),
      accent: byId('manager-accent'),
      accentPicker: byId('manager-accent-picker'),
      order: byId('manager-order'),
      tags: byId('manager-tags'),
      tagPreview: byId('manager-tag-preview'),
      status: byId('manager-status'),
      language: byId('manager-language'),
      featured: byId('manager-featured'),
      hidden: byId('manager-hidden'),
      deleteBtn: byId('manager-delete'),
      deleteLabel: byId('manager-delete-label'),
      cancel: byId('manager-cancel'),
      save: byId('manager-save'),
      formMsg: byId('manager-form-msg'),
    };

    this.token = '';
    this.projects = [];
    this.selectedId = null;
    this.mode = 'edit';
    this.busy = false;
    this.deleteArmed = false;
    this._deleteTimer = null;

    this.bindEvents();
  }

  isOpen() {
    return !this.el.root.hidden;
  }

  // -------------------------------------------------------------------------
  // Modal lifecycle
  // -------------------------------------------------------------------------
  async open() {
    if (this.isOpen()) return;
    this.token = this.readToken();
    this.el.root.hidden = false;
    this.el.trigger?.setAttribute('aria-expanded', 'true');
    document.body.classList.add('manager-open');
    this.clearMessages();
    this.deleteArmed = false;
    if (this.token) {
      await this.loadAll();
    } else {
      this.showAuth('');
    }
    requestAnimationFrame(() => {
      if (this.el.auth.hidden) this.el.panel.querySelector('.manager-item.is-selected')?.focus({ preventScroll: true });
      else this.el.tokenInput.focus({ preventScroll: true });
    });
  }

  close() {
    if (!this.isOpen()) return;
    this.el.root.hidden = true;
    this.el.trigger?.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('manager-open');
    this.busy = false;
    this.el.loading.hidden = true;
    this.el.trigger?.focus({ preventScroll: true });
  }

  readToken() {
    try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch { return this.token || ''; }
  }

  saveToken(token) {
    this.token = token;
    try { sessionStorage.setItem(TOKEN_KEY, token); } catch { /* private mode */ }
  }

  clearToken() {
    this.token = '';
    try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
  }

  clearMessages() {
    this.el.authMsg.textContent = '';
    this.el.authMsg.className = 'manager-msg';
    this.el.formMsg.textContent = '';
    this.el.formMsg.className = 'manager-msg manager-form-msg';
    this.el.uploadMsg.textContent = '';
    this.el.uploadMsg.className = 'manager-msg';
  }

  showAuth(message = '') {
    this.el.auth.hidden = false;
    this.el.body.hidden = true;
    this.el.loading.hidden = true;
    this.el.tokenState.hidden = true;
    this.el.logout.hidden = true;
    this.el.authMsg.textContent = message;
    this.el.authMsg.className = `manager-msg${message ? ' is-error' : ''}`;
    this.setAuthBusy(false);
    requestAnimationFrame(() => this.el.tokenInput.focus({ preventScroll: true }));
  }

  showEditor() {
    this.el.auth.hidden = true;
    this.el.body.hidden = false;
    this.el.tokenState.hidden = false;
    this.el.logout.hidden = false;
  }

  setAuthBusy(busy) {
    this.el.authSubmit.disabled = busy;
    this.el.authSubmit.textContent = busy ? '正在验证…' : '进入管理模式';
    this.el.tokenInput.disabled = busy;
  }

  setLoading(loading) {
    this.el.loading.hidden = !loading;
  }

  handleAuthError(err) {
    if (err?.status === 401) {
      this.clearToken();
      this.showAuth('Token 无效或已失效，请检查根目录 .env 中的 ATLAS_PUSH_TOKEN。');
      return true;
    }
    if (err?.status === 503) {
      this.clearToken();
      this.showAuth('服务端未启用管理接口：请在 .env 中配置 ATLAS_PUSH_TOKEN 并重启服务。');
      return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // API
  // -------------------------------------------------------------------------
  async api(pathname, { method = 'GET', body, token = this.token } = {}) {
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(`${this.basePath}${pathname}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      const err = new Error('无法连接服务端，请确认本地服务仍在运行后重试。');
      err.status = 0;
      throw err;
    }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
    if (!res.ok) {
      const err = new Error(json?.error?.message || `请求失败（HTTP ${res.status}）`);
      err.status = res.status;
      err.code = json?.error?.code;
      err.details = json?.error?.details;
      throw err;
    }
    return json;
  }

  async loadAll(preferredId = null) {
    this.setLoading(true);
    this.setAuthBusy(true);
    try {
      const data = await this.api('/api/v1/manage/projects');
      this.projects = Array.isArray(data.projects) ? data.projects : [];
      this.saveToken(this.token);
      this.showEditor();
      this.setLoading(false);
      this.renderList();
      const target = (preferredId && this.projects.find((p) => p.id === preferredId))
        || (this.selectedId && this.projects.find((p) => p.id === this.selectedId))
        || this.projects[0]
        || null;
      if (target) this.selectProject(target.id, { silent: true });
      else this.startNew();
    } catch (err) {
      this.setLoading(false);
      this.setAuthBusy(false);
      if (this.handleAuthError(err)) return;
      if (this.isOpen()) {
        if (this.el.body.hidden) {
          this.el.authMsg.textContent = err.message;
          this.el.authMsg.className = 'manager-msg is-error';
          this.setAuthBusy(false);
        } else {
          this.showFormMsg(err.message, 'error');
        }
      }
    } finally {
      this.setAuthBusy(false);
    }
  }

  async refreshList() {
    if (this.busy) return;
    if (!this.el.body.hidden) this.setLoading(true);
    try {
      const data = await this.api('/api/v1/manage/projects');
      this.projects = Array.isArray(data.projects) ? data.projects : [];
      this.renderList();
      if (this.mode === 'edit' && this.selectedId) {
        const current = this.projects.find((p) => p.id === this.selectedId);
        if (current) this.selectProject(current.id, { silent: true });
        else if (this.projects[0]) this.selectProject(this.projects[0].id, { silent: true });
        else this.startNew();
      }
    } catch (err) {
      if (!this.handleAuthError(err)) this.showFormMsg(err.message, 'error');
    } finally {
      this.setLoading(false);
    }
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------
  bindEvents() {
    this.el.trigger?.addEventListener('click', () => this.open());
    this.el.close?.addEventListener('click', () => this.close());
    this.el.root?.querySelectorAll('[data-manager-close]').forEach((el) => el.addEventListener('click', () => this.close()));

    this.el.authForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const candidate = this.el.tokenInput.value.trim();
      if (!candidate) {
        this.el.authMsg.textContent = '请输入 ATLAS_PUSH_TOKEN。';
        this.el.authMsg.className = 'manager-msg is-error';
        return;
      }
      this.token = candidate;
      this.el.authMsg.textContent = '正在验证 Token…';
      this.el.authMsg.className = 'manager-msg';
      this.setAuthBusy(true);
      await this.loadAll();
    });

    this.el.logout.addEventListener('click', () => {
      this.clearToken();
      this.selectedId = null;
      this.projects = [];
      this.el.list.replaceChildren();
      this.showAuth('已退出管理模式。Token 已从当前标签页清除。');
    });

    this.el.add.addEventListener('click', () => this.startNew());
    this.el.refresh.addEventListener('click', () => this.refreshList());
    this.el.form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.save();
    });
    this.el.cancel.addEventListener('click', () => {
      if (this.mode === 'new') {
        this.startNew();
      } else if (this.selectedId) {
        this.selectProject(this.selectedId, { silent: true });
      }
    });
    this.el.deleteBtn.addEventListener('click', () => this.handleDelete());
    this.el.iconClear.addEventListener('click', () => {
      this.el.icon.value = '';
      this.clearUploadMsg();
      this.previewIcon();
      this.el.icon.focus();
    });
    this.el.iconFile.addEventListener('change', () => this.handleIconFile());
    this.el.icon.addEventListener('input', () => { this.clearUploadMsg(); this.previewIcon(); });
    this.el.name.addEventListener('input', () => this.previewIcon());
    this.el.id.addEventListener('input', () => this.previewIcon());
    this.el.accent.addEventListener('input', () => {
      if (ACCENT_RE.test(this.el.accent.value.trim())) {
        this.el.accentPicker.value = this.el.accent.value.trim().toLowerCase();
      }
      this.previewIcon();
    });
    this.el.accentPicker.addEventListener('input', () => {
      this.el.accent.value = this.el.accentPicker.value;
      this.previewIcon();
    });
    this.el.tags.addEventListener('input', () => this.renderTagPreview());

    document.addEventListener('keydown', (e) => {
      if (!this.isOpen() || e.key !== 'Tab') return;
      const focusables = [...this.el.panel.querySelectorAll(
        'button:not([disabled]):not([hidden]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])',
      )].filter((el) => el.offsetParent !== null && !el.closest('[hidden]'));
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        last.focus();
        e.preventDefault();
      } else if (!e.shiftKey && document.activeElement === last) {
        first.focus();
        e.preventDefault();
      }
    });
  }

  // -------------------------------------------------------------------------
  // List rendering
  // -------------------------------------------------------------------------
  renderIcon(container, project, baseClass) {
    container.className = baseClass;
    container.replaceChildren();
    container.style.setProperty('--accent', ACCENT_RE.test(project.accent || '') ? project.accent : '#7ef7e4');
    const icon = typeof project.icon === 'string' ? project.icon.trim() : '';
    if (icon && isIconUrl(icon)) {
      container.classList.add('has-image');
      const img = document.createElement('img');
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.draggable = false;
      img.addEventListener('error', () => {
        container.classList.remove('has-image');
        container.textContent = monogramFor(project);
      }, { once: true });
      img.src = icon;
      container.appendChild(img);
    } else {
      container.classList.remove('has-image');
      container.textContent = monogramFor(project);
    }
  }

  renderList() {
    const list = this.el.list;
    list.replaceChildren();
    const hiddenCount = this.projects.filter((p) => p.hidden).length;
    this.el.count.textContent = `${this.projects.length} 个项目${hiddenCount ? ` · 已隐藏 ${hiddenCount}` : ''}`;

    for (const project of this.projects) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'manager-item';
      item.dataset.id = project.id;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(this.mode === 'edit' && project.id === this.selectedId));
      if (this.mode === 'edit' && project.id === this.selectedId) item.classList.add('is-selected');
      if (project.hidden) item.classList.add('is-hidden-item');

      const icon = document.createElement('span');
      this.renderIcon(icon, project, 'manager-item-icon');
      item.appendChild(icon);

      const text = document.createElement('span');
      text.className = 'manager-item-text';
      const name = document.createElement('strong');
      name.textContent = project.name || project.id;
      const sub = document.createElement('small');
      sub.textContent = project.id;
      text.append(name, sub);
      item.appendChild(text);

      const badges = document.createElement('span');
      badges.className = 'manager-item-badges';
      if (project.hidden) {
        const b = document.createElement('em');
        b.className = 'manager-badge is-hidden';
        b.textContent = '已隐藏';
        badges.appendChild(b);
      }
      const b2 = document.createElement('em');
      b2.className = `manager-badge${project.hasOverride ? ' is-custom' : ''}`;
      b2.textContent = project.fromGithub ? (project.hasOverride ? '自定义' : 'GitHub') : '独立';
      badges.appendChild(b2);
      item.appendChild(badges);

      item.addEventListener('click', () => this.selectProject(project.id));
      list.appendChild(item);
    }
  }

  // -------------------------------------------------------------------------
  // Form
  // -------------------------------------------------------------------------
  selectProject(id, { silent = false } = {}) {
    const project = this.projects.find((p) => p.id === id);
    if (!project) return;
    this.disarmDelete();
    this.mode = 'edit';
    this.selectedId = id;
    this.current = project;
    if (!silent) this.clearMessages();

    this.el.formMode.textContent = '编辑项目';
    this.el.formTitle.textContent = project.name || project.id;
    this.el.sourceBadge.textContent = project.fromGithub ? (project.hasOverride ? 'GitHub + 自定义' : 'GitHub 自动同步') : '独立项目';
    this.el.sourceBadge.className = `manager-source-badge${project.fromGithub ? '' : ' is-standalone'}`;
    this.el.sourceNote.textContent = [
      project.fromGithub
        ? (project.hasOverride
          ? '来自 GitHub 自动同步；保存后会把以下字段写入 data/projects.json，覆盖在 GitHub 数据之上。'
          : '来自 GitHub 自动同步（尚无自定义覆盖）；保存后会创建覆盖记录，不改动 GitHub 仓库。')
        : '独立项目（不在自动同步的 GitHub 仓库列表中），保存在 data/projects.json 中。',
      project.hidden ? '当前为隐藏状态：取消「隐藏」并保存即可恢复显示。' : '',
    ].filter(Boolean).join(' ');

    this.el.id.value = project.id;
    this.el.id.disabled = true;
    this.el.idField.classList.add('is-locked');
    this.el.name.value = project.name || '';
    this.el.tagline.value = project.tagline || '';
    this.el.url.value = project.url || '';
    this.el.repo.value = project.repo || '';
    this.el.icon.value = project.icon || '';
    this.el.description.value = project.description || '';
    this.el.accent.value = project.accent || '#7ef7e4';
    this.el.accentPicker.value = ACCENT_RE.test(project.accent || '') ? (project.accent || '#7ef7e4').toLowerCase() : '#7ef7e4';
    this.el.order.value = Number.isFinite(Number(project.order)) ? String(project.order) : '1000';
    this.el.tags.value = Array.isArray(project.tags) ? project.tags.join(', ') : '';
    this.el.status.value = STATUSES.has(project.status) ? project.status : 'active';
    this.el.language.value = project.language || '';
    this.el.featured.checked = !!project.featured;
    this.el.hidden.checked = !!project.hidden;
    this.el.save.textContent = '保存修改';
    this.el.cancel.textContent = '重置修改';
    this.el.deleteBtn.hidden = false;
    this.el.deleteBtn.classList.remove('is-armed');
    this.el.deleteLabel.textContent = project.fromGithub ? '隐藏项目' : '删除项目';
    this.el.deleteBtn.title = project.fromGithub
      ? '从页面隐藏（会写一条隐藏记录；可在左侧再次选中并取消隐藏）'
      : '永久删除这个独立项目';
    this.clearUploadMsg();
    this.previewIcon();
    this.renderTagPreview();
    this.renderList();
  }

  startNew() {
    this.disarmDelete();
    this.mode = 'new';
    this.selectedId = null;
    this.current = null;
    this.clearMessages();
    this.el.formMode.textContent = '添加新项目';
    this.el.formTitle.textContent = '新项目';
    this.el.sourceBadge.textContent = '新增';
    this.el.sourceBadge.className = 'manager-source-badge is-standalone';
    this.el.sourceNote.textContent = '新项目会作为独立项目写入 data/projects.json；填写名称、https 项目链接与唯一 ID 即可创建。';
    this.el.id.value = '';
    this.el.id.disabled = false;
    this.el.idField.classList.remove('is-locked');
    this.el.name.value = '';
    this.el.tagline.value = '';
    this.el.url.value = '';
    this.el.repo.value = '';
    this.el.icon.value = '';
    this.el.description.value = '';
    const nextAccent = ACCENTS[this.projects.length % ACCENTS.length];
    this.el.accent.value = nextAccent;
    this.el.accentPicker.value = nextAccent;
    this.el.order.value = '20';
    this.el.tags.value = '';
    this.el.status.value = 'active';
    this.el.language.value = '';
    this.el.featured.checked = false;
    this.el.hidden.checked = false;
    this.el.save.textContent = '添加项目';
    this.el.cancel.textContent = '清空表单';
    this.el.deleteBtn.hidden = true;
    this.clearUploadMsg();
    this.previewIcon();
    this.renderTagPreview();
    this.renderList();
    if (!this.el.body.hidden) {
      this.el.name.focus({ preventScroll: true });
    }
  }

  readForm() {
    return {
      id: this.el.id.value.trim().toLowerCase(),
      name: this.el.name.value.trim(),
      tagline: this.el.tagline.value.trim(),
      description: this.el.description.value.trim(),
      url: this.el.url.value.trim(),
      repo: this.el.repo.value.trim(),
      icon: this.el.icon.value.trim(),
      accent: this.el.accent.value.trim().toLowerCase(),
      order: this.el.order.value.trim() === '' ? NaN : Number(this.el.order.value),
      tags: parseTagsInput(this.el.tags.value),
      status: this.el.status.value,
      language: this.el.language.value.trim(),
      featured: this.el.featured.checked,
      hidden: this.el.hidden.checked,
    };
  }

  validate(data) {
    const errors = [];
    const add = (field, message) => errors.push({ field, message });
    if (this.mode === 'new') {
      if (!ID_RE.test(data.id)) add('id', '项目 ID 需为 2–40 位小写字母、数字、点、下划线或连字符，且以字母或数字开头。');
      else if (this.projects.some((p) => p.id === data.id)) add('id', '该 ID 已存在，请换一个 ID，或在左侧列表中选择它进行编辑。');
    }
    if (!data.name) add('name', '名称不能为空。');
    else if (data.name.length > 56) add('name', '名称不能超过 56 个字符。');
    if (data.tagline.length > 80) add('tagline', '一句话标语不能超过 80 个字符。');
    if (data.description.length > 400) add('description', '项目描述不能超过 400 个字符。');
    if (!data.url) add('url', '项目链接不能为空。');
    else if (!isHttps(data.url) || data.url.length > 300) add('url', '项目链接必须是 https:// 开头的合法网址（≤300 字符）。');
    if (data.repo && (!isHttps(data.repo) || data.repo.length > 300)) add('repo', '仓库地址必须是 https:// 链接（≤300 字符），或留空。');
    if (data.icon && (!isIconUrl(data.icon) || data.icon.length > 500)) add('icon', '图标必须是 https:// 图片链接或以 / 开头的站内路径，或留空使用自动徽标。');
    if (!ACCENT_RE.test(data.accent)) add('accent', '强调色必须是 #RRGGBB 格式。');
    if (!Number.isInteger(data.order) || data.order < -999 || data.order > 999) add('order', '排序权重必须是 -999 到 999 之间的整数。');
    if (data.tags.length > 6) add('tags', '标签最多 6 个。');
    else if (data.tags.some((t) => t.length > 20)) add('tags', '每个标签不能超过 20 个字符。');
    else if (data.tags.join(' ').length > 120) add('tags', '标签总长度不能超过 120 个字符。');
    if (!STATUSES.has(data.status)) add('status', '状态不合法。');
    if (data.language.length > 30) add('language', '语言不能超过 30 个字符。');
    return errors;
  }

  focusField(field) {
    const map = {
      id: this.el.id, name: this.el.name, tagline: this.el.tagline, description: this.el.description,
      url: this.el.url, repo: this.el.repo, icon: this.el.icon, accent: this.el.accent,
      order: this.el.order, tags: this.el.tags, status: this.el.status, language: this.el.language,
    };
    const el = map[field];
    if (el) {
      el.focus({ preventScroll: false });
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  showFormMsg(message, kind = '') {
    this.el.formMsg.textContent = message;
    this.el.formMsg.className = `manager-msg manager-form-msg${kind ? ` is-${kind}` : ''}`;
  }

  clearUploadMsg() {
    this.el.uploadMsg.textContent = '';
    this.el.uploadMsg.className = 'manager-msg';
  }

  previewIcon() {
    const name = this.el.name.value.trim() || this.el.id.value.trim() || '?';
    const id = this.el.id.value.trim() || 'new';
    const accent = ACCENT_RE.test(this.el.accent.value.trim()) ? this.el.accent.value.trim() : '#7ef7e4';
    const icon = this.el.icon.value.trim();
    this.renderIcon(this.el.iconPreview, { name, id, accent, icon }, 'manager-icon-preview');
  }

  renderTagPreview() {
    const tags = parseTagsInput(this.el.tags.value);
    this.el.tagPreview.replaceChildren();
    tags.slice(0, 8).forEach((tag) => {
      const chip = document.createElement('span');
      chip.className = `manager-tag-chip${tags.length > 6 ? ' is-over' : ''}`;
      chip.textContent = tag;
      this.el.tagPreview.appendChild(chip);
    });
    if (tags.length > 6) {
      const warn = document.createElement('span');
      warn.className = 'manager-tag-chip is-over';
      warn.textContent = `最多 6 个（当前 ${tags.length}）`;
      this.el.tagPreview.appendChild(warn);
    }
  }

  // -------------------------------------------------------------------------
  // Icon upload (center-cropped to a 512px WebP/PNG, then POST as data URL)
  // -------------------------------------------------------------------------
  async handleIconFile() {
    const file = this.el.iconFile.files?.[0];
    this.el.iconFile.value = '';
    if (!file) return;
    this.clearUploadMsg();
    if (!ICON_MIME.has(file.type)) {
      this.el.uploadMsg.textContent = '仅支持 PNG、JPG 或 WebP 图片。';
      this.el.uploadMsg.className = 'manager-msg is-error';
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      this.el.uploadMsg.textContent = '图片过大（原始文件需 ≤ 8 MB），请先压缩后再上传。';
      this.el.uploadMsg.className = 'manager-msg is-error';
      return;
    }
    this.el.uploadMsg.textContent = '正在处理并上传图标…';
    this.el.uploadMsg.className = 'manager-msg';
    try {
      const dataUrl = await this.processIconFile(file);
      const result = await this.api('/api/v1/uploads/icon', { method: 'POST', body: { data: dataUrl } });
      this.el.icon.value = result.url;
      this.el.uploadMsg.textContent = '图标已上传，点击「保存修改」后生效。';
      this.el.uploadMsg.className = 'manager-msg is-ok';
      this.previewIcon();
    } catch (err) {
      if (this.handleAuthError(err)) return;
      this.el.uploadMsg.textContent = err.message || '图标上传失败，请重试。';
      this.el.uploadMsg.className = 'manager-msg is-error';
    }
  }

  async processIconFile(file) {
    const bitmap = await this.decodeImage(file);
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('当前浏览器无法处理图片。');
    ctx.clearRect(0, 0, size, size);
    const w = bitmap.width || bitmap.naturalWidth;
    const h = bitmap.height || bitmap.naturalHeight;
    const side = Math.min(w, h);
    const sx = (w - side) / 2;
    const sy = (h - side) / 2;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
    bitmap.close?.();
    let dataUrl = canvas.toDataURL('image/webp', 0.9);
    if (!dataUrl.startsWith('data:image/webp')) dataUrl = canvas.toDataURL('image/png');
    const approxBytes = Math.floor((dataUrl.length - dataUrl.indexOf(',') - 1) * 0.75);
    if (approxBytes > MAX_ICON_BYTES) throw new Error('处理后的图标仍超过 1.5 MB，请换一张更简单的图片。');
    return dataUrl;
  }

  decodeImage(file) {
    if (typeof createImageBitmap === 'function') {
      return createImageBitmap(file).catch(() => this.decodeWithImageElement(file));
    }
    return this.decodeWithImageElement(file);
  }

  decodeWithImageElement(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('无法读取该图片，请换一张有效的 PNG / JPG / WebP。')); };
      img.src = url;
    });
  }

  // -------------------------------------------------------------------------
  // Save / delete
  // -------------------------------------------------------------------------
  async save() {
    if (this.busy) return;
    const data = this.readForm();
    const errors = this.validate(data);
    if (errors.length) {
      const first = errors[0];
      this.showFormMsg(first.message, 'error');
      this.focusField(first.field);
      return;
    }
    this.busy = true;
    this.el.save.disabled = true;
    this.el.cancel.disabled = true;
    this.showFormMsg('正在保存…', '');

    const payload = {
      name: data.name,
      tagline: data.tagline,
      description: data.description,
      url: data.url,
      repo: data.repo || null,
      icon: data.icon || null,
      tags: data.tags,
      accent: data.accent,
      order: data.order,
      status: data.status,
      language: data.language || null,
      featured: data.featured,
      hidden: data.hidden,
    };

    try {
      const isNew = this.mode === 'new';
      const result = isNew
        ? await this.api(`/api/v1/projects/${encodeURIComponent(data.id)}`, { method: 'PUT', body: payload })
        : await this.api(`/api/v1/projects/${encodeURIComponent(this.selectedId)}`, { method: 'PATCH', body: payload });
      const savedId = result.project?.id || data.id;
      await this.reloadAfterChange(savedId);
      this.showFormMsg(isNew ? '已添加 ✓ 页面已更新。' : '已保存 ✓ 页面已更新。', 'ok');
      try { await this.onChanged(savedId); } catch { /* page refresh is best-effort */ }
    } catch (err) {
      if (this.handleAuthError(err)) return;
      const detail = Array.isArray(err.details) && err.details[0]?.message ? ` ${err.details[0].message}` : '';
      this.showFormMsg(`${err.message}${detail}`, 'error');
      if (Array.isArray(err.details) && err.details[0]?.field) this.focusField(err.details[0].field);
    } finally {
      this.busy = false;
      this.el.save.disabled = false;
      this.el.cancel.disabled = false;
    }
  }

  async reloadAfterChange(preferredId) {
    const data = await this.api('/api/v1/manage/projects');
    this.projects = Array.isArray(data.projects) ? data.projects : [];
    this.mode = 'edit';
    this.renderList();
    const target = this.projects.find((p) => p.id === preferredId) || this.projects[0] || null;
    if (target) {
      this.selectProject(target.id, { silent: true });
      // selectProject resets messages; restore success message by caller.
    } else {
      this.startNew();
    }
  }

  disarmDelete() {
    this.deleteArmed = false;
    if (this._deleteTimer) clearTimeout(this._deleteTimer);
    this._deleteTimer = null;
    this.el.deleteBtn?.classList.remove('is-armed');
    if (this.mode === 'edit' && this.current) {
      this.el.deleteLabel.textContent = this.current.fromGithub ? '隐藏项目' : '删除项目';
    }
  }

  async handleDelete() {
    if (this.busy || this.mode !== 'edit' || !this.selectedId) return;
    const project = this.projects.find((p) => p.id === this.selectedId);
    if (!project) return;
    const fromGithub = !!project.fromGithub;
    if (!this.deleteArmed) {
      this.deleteArmed = true;
      this.el.deleteBtn.classList.add('is-armed');
      this.el.deleteLabel.textContent = fromGithub ? '再次点击确认隐藏' : '再次点击确认删除';
      this._deleteTimer = setTimeout(() => this.disarmDelete(), 4000);
      return;
    }
    if (this._deleteTimer) clearTimeout(this._deleteTimer);
    this.busy = true;
    this.el.deleteBtn.disabled = true;
    this.el.save.disabled = true;
    this.showFormMsg(fromGithub ? '正在隐藏…' : '正在删除…', '');
    try {
      const id = this.selectedId;
      await this.api(`/api/v1/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const stillExists = fromGithub;
      const data = await this.api('/api/v1/manage/projects');
      this.projects = Array.isArray(data.projects) ? data.projects : [];
      this.mode = 'edit';
      this.busy = false;
      this.disarmDelete();
      this.renderList();
      if (stillExists) {
        this.selectedId = id;
        this.selectProject(id, { silent: true });
        this.showFormMsg('已隐藏 ✓ 取消「隐藏」并保存即可恢复。', 'ok');
        try { await this.onChanged(null); } catch { /* ignore */ }
      } else {
        const fallback = this.projects[0] || null;
        if (fallback) {
          this.selectProject(fallback.id, { silent: true });
          this.showFormMsg('已删除 ✓', 'ok');
        } else {
          this.startNew();
        }
        try { await this.onChanged(null); } catch { /* ignore */ }
      }
    } catch (err) {
      this.disarmDelete();
      if (this.handleAuthError(err)) return;
      this.showFormMsg(err.message, 'error');
    } finally {
      this.busy = false;
      this.el.deleteBtn.disabled = false;
      this.el.save.disabled = false;
    }
  }
}
