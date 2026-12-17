/*
 * io011.com · 城市光链 — 项目访问统计接入脚本（一行接入）
 *
 * 在项目页面的 <head> 或 <body> 末尾加入：
 *   <script defer src="http://127.0.0.1:4173/tracker.js" data-project="my-project"></script>
 *
 * 可选属性：
 *   data-endpoint="https://io011.com"   统计 API 的地址（默认取 tracker.js 自身的来源）
 *   data-auto="off"                     不自动上报页面浏览（SPA 自行调用 Io011Tracker.track()）
 *   data-path="/custom/path"            自定义上报的 path（默认 location.pathname + search）
 *
 * 脚本会暴露 window.Io011Tracker：
 *   Io011Tracker.track({ path, referrer })  -> Promise<response|null>   （SPA 路由切换时可再次调用）
 *   Io011Tracker.stats()                    -> Promise<projectStats>      （读取该项目的统计）
 *
 * 隐私：只上报随机的本地 visitorId、时区、语言、path、referrer；服务端不存原始 IP，
 *       只保存加盐哈希与地区；爬虫 / 链接预览不会计入。重复调用 track() 会分别计数。
 */
(function () {
  'use strict';

  var script = document.currentScript;
  if (!script) return;

  var project = String(script.getAttribute('data-project') || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{1,39}$/.test(project)) {
    if (window.console && console.warn) console.warn('[Io011Tracker] 缺少合法的 data-project 属性，已跳过。');
    return;
  }

  var explicit = script.getAttribute('data-endpoint');
  var base = '';
  if (explicit) {
    base = String(explicit).replace(/\/+$/, '');
  } else {
    try { base = new URL(script.src, window.location.href).origin; } catch (e) { base = ''; }
  }
  if (!base) {
    if (window.console && console.warn) console.warn('[Io011Tracker] 无法确定统计 API 地址，请设置 data-endpoint。');
    return;
  }

  var STORAGE_KEY = 'io011-visitor-id';
  var endpoint = base + '/api/v1/projects/' + encodeURIComponent(project) + '/visits';
  var statsEndpoint = base + '/api/v1/projects/' + encodeURIComponent(project) + '/stats';

  function makeId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        return window.crypto.randomUUID();
      }
    } catch (e) { /* fall through */ }
    var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    var out = '';
    for (var i = 0; i < 24; i += 1) out += chars.charAt(Math.floor(Math.random() * chars.length));
    return out;
  }

  function getVisitorId() {
    try {
      var id = window.localStorage.getItem(STORAGE_KEY);
      if (id && /^[A-Za-z0-9_-]{8,80}$/.test(id)) return id;
      id = makeId();
      window.localStorage.setItem(STORAGE_KEY, id);
      return id;
    } catch (e) {
      return '';
    }
  }

  function currentPath() {
    return String(window.location.pathname + window.location.search).slice(0, 200);
  }

  function track(options) {
    options = options || {};
    var path = typeof options.path === 'string' && options.path
      ? options.path.slice(0, 200)
      : (script.getAttribute('data-path') || currentPath());
    var referrer = typeof options.referrer === 'string'
      ? options.referrer.slice(0, 300)
      : String(document.referrer || '').slice(0, 300);
    var payload = {
      visitorId: getVisitorId(),
      timezone: (function () {
        try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; }
      })(),
      locale: String(navigator.language || ''),
      path: path,
      referrer: referrer
    };
    var body = JSON.stringify(payload);
    if (typeof window.fetch !== 'function') return Promise.resolve(null);
    return window.fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body,
      mode: 'cors',
      credentials: 'omit',
      keepalive: true
    }).then(function (res) {
      if (!res.ok) return null;
      return res.json().catch(function () { return null; });
    }).catch(function () { return null; });
  }

  function stats() {
    if (typeof window.fetch !== 'function') return Promise.reject(new Error('fetch unavailable'));
    return window.fetch(statsEndpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      mode: 'cors',
      credentials: 'omit'
    }).then(function (res) {
      if (!res.ok) throw new Error('stats request failed: HTTP ' + res.status);
      return res.json();
    });
  }

  window.Io011Tracker = {
    projectId: project,
    base: base,
    endpoint: endpoint,
    statsEndpoint: statsEndpoint,
    track: track,
    stats: stats
  };

  if (script.getAttribute('data-auto') !== 'off') track();
})();
