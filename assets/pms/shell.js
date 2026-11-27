/*!
 * Kind PMS — application shell.
 * Routing, navigation, command palette and shared UI helpers for modules.
 */
(function (root) {
  'use strict';
  var K = root.KPCore, KUI = root.KPUI, D = root.PMS && root.PMS.data, C = root.PMS && root.PMS.commerce;
  if (!D || !C) return;
  var PMS = root.PMS;
  var $ = function (id) { return document.getElementById(id); };

  PMS.modules = PMS.modules || {};
  PMS.register = function (key, mod) { PMS.modules[key] = mod; };

  /* Icons used by the new app that the shared toolkit does not define. */
  Object.assign(KUI.icons, {
    cart: '<circle cx="9" cy="21" r="1.5"/><circle cx="20" cy="21" r="1.5"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>',
    'shopping-bag': '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    'file-text': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    'credit-card': '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
    banknote: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>',
    tag: '<path d="M20.6 13.4 12 22l-9-9V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
    barcode: '<path d="M3 5v14M7 5v14M11 5v9M15 5v14M19 5v9M23 5v14"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8 10a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c1 .3 2 .6 3 .7a2 2 0 0 1 1.6 2z"/>',
    percent: '<path d="M19 5 5 19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
    receipt: '<path d="M4 2v20l2-1.5L8 22l2-1.5L12 22l2-1.5L16 22l2-1.5L20 22V2l-2 1.5L16 2l-2 1.5L12 2l-2 1.5L8 2 6 3.5z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    package: '<path d="m16.5 9.4-9-5.2M21 16V8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.3 7 12 12l8.7-5M12 22V12"/>',
    database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.7-4 3-9 3s-9-1.3-9-3M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5"/>',
    activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    layers: '<path d="m12 2 9 5-9 5-9-5 9-5z"/><path d="m3 12 9 5 9-5M3 17l9 5 9-5"/>',
    home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
    'arrow-left': '<path d="M19 12H5M12 19l-7-7 7-7"/>',
    calculator: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
    coins: '<circle cx="8" cy="8" r="6"/><path d="M18.1 10.4A6 6 0 0 1 10.4 18M22 14a6 6 0 0 1-8 6"/>',
    'rotate-ccw': '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    'corner-up-left': '<path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
    'trending-up': '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
    pie: '<path d="M21.2 15.9A10 10 0 1 1 8 2.8"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>',
    'user-plus': '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
    'check-square': '<path d="m9 11 3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
    minus: '<path d="M5 12h14"/>',
    'more-horizontal': '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'
  });

  function icon(name, cls) { return KUI.icon(name, cls); }
  function esc(s) { return K.escapeHtml(s); }
  function money(v, opts) {
    opts = Object.assign({}, opts || {});
    if (!opts.symbol) opts.symbol = D.settings.get().currencySymbol;
    return K.money(v, opts);
  }
  function qty(n) { return K.fmtQty(n); }
  function date(iso) { return iso ? K.fmtDate(iso, 'short') : '—'; }
  function dateTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d)) return date(iso);
    return d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  function badge(text, tone, title) {
    return '<span class="badge badge-' + (tone || 'neutral') + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>' + esc(text) + '</span>';
  }
  function empty(iconName, title, text, actionHtml) {
    return '<div class="empty"><div class="empty-ico">' + icon(iconName, 'icon-lg') + '</div>' +
      '<h4>' + esc(title) + '</h4><p>' + esc(text || '') + '</p>' + (actionHtml || '') + '</div>';
  }
  function stat(label, value, foot, iconName, tone) {
    return '<div class="kpi' + (tone ? ' tint-' + tone : '') + '">' +
      '<div class="kpi-top"><span class="kpi-ico i-' + (tone || 'navy') + '">' + icon(iconName || 'activity', 'icon-sm') + '</span>' +
      '<span class="kpi-label">' + esc(label) + '</span></div>' +
      '<div class="kpi-value">' + value + '</div>' +
      (foot ? '<div class="kpi-foot">' + foot + '</div>' : '') + '</div>';
  }
  function pageHead(title, sub, actions) {
    return '<div class="page-head"><div><h2>' + esc(title) + '</h2>' +
      (sub ? '<p class="lede">' + esc(sub) + '</p>' : '') + '</div>' +
      (actions ? '<div class="head-actions">' + actions + '</div>' : '') + '</div>';
  }

  /* ------------------------------------------------------------------ *
   * Router
   * ------------------------------------------------------------------ */
  var ROUTES = ['dashboard', 'billing', 'sales', 'inventory', 'purchases', 'customers', 'suppliers', 'reports', 'settings'];
  var ALIASES = { parties: 'customers', home: 'dashboard', pos: 'billing', purchase: 'purchases', stock: 'inventory', customer: 'customers', supplier: 'suppliers' };
  var current = 'dashboard';

  function parseHash() {
    var raw = String(location.hash || '').replace(/^#\/?/, '');
    var parts = raw.split('?');
    var route = parts[0] || 'dashboard';
    route = ALIASES[route] || route;
    var params = {};
    if (parts[1]) {
      parts[1].split('&').forEach(function (pair) {
        var kv = pair.split('=');
        params[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || '');
      });
    }
    return { route: ROUTES.indexOf(route) === -1 ? 'dashboard' : route, params: params };
  }

  function go(route, params) {
    var q = params ? '?' + Object.keys(params).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&') : '';
    location.hash = '#/' + route + q;
  }

  function renderRoute() {
    var parsed = parseHash();
    current = parsed.route;
    var mod = PMS.modules[current];
    document.querySelectorAll('.nav-link[data-route]').forEach(function (a) {
      a.classList.toggle('active', a.dataset.route === current);
      if (a.dataset.route === current) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    var title = $('pageTitle'), sub = $('pageSub');
    if (mod) {
      title.textContent = mod.title || current;
      sub.textContent = mod.subtitle || '';
      document.title = (mod.title || 'Kind PMS') + ' — Kind Pharmacy';
      var view = $('view');
      view.innerHTML = '';
      try {
        mod.render(view, parsed.params);
      } catch (e) {
        console.error(e);
        view.innerHTML = '<div class="card card-pad">' + empty('alert', 'This page could not load', String(e.message || e)) + '</div>';
      }
    }
    closeDrawer();
    try { window.scrollTo(0, 0); } catch (e) {}
    PMS.bus.emit('route', { route: current, params: parsed.params });
  }

  PMS.router = { go: go, current: function () { return current; }, render: renderRoute };

  /* ------------------------------------------------------------------ *
   * Shell chrome
   * ------------------------------------------------------------------ */
  function openDrawer() {
    $('sidebar').classList.add('mobile-open');
    $('scrim').classList.add('show');
    $('menuBtn').setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
  }
  function closeDrawer() {
    $('sidebar').classList.remove('mobile-open');
    $('scrim').classList.remove('show');
    $('menuBtn').setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
  }

  function clock() {
    var d = new Date();
    var el = $('clock');
    if (el) el.textContent = d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' +
      d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function syncChip() {
    var chip = $('syncChip');
    if (!chip) return;
    var online = navigator.onLine;
    var cloud = !!root.KP_CLOUD_URL;
    chip.className = 'sync-chip ' + (online ? 'is-online' : 'is-offline');
    chip.innerHTML = icon(online ? 'check-circle' : 'info', 'icon-sm') +
      '<span>' + (online ? (cloud ? 'Local-first · synced' : 'Local-first') : 'Offline mode') + '</span>';
    chip.title = online
      ? 'Changes are saved on this device immediately and mirrored to the cloud when available.'
      : 'Working offline. Changes are saved on this device.';
  }

  /* ------------------------------------------------------------------ *
   * Command palette
   * ------------------------------------------------------------------ */
  var paletteIndex = 0, paletteItems = [];
  function openPalette() {
    var el = $('palette');
    el.hidden = false;
    el.classList.add('open');
    $('paletteInput').value = '';
    renderPalette('');
    setTimeout(function () { $('paletteInput').focus(); }, 30);
    document.body.style.overflow = 'hidden';
  }
  function closePalette() {
    var el = $('palette');
    el.hidden = true;
    el.classList.remove('open');
    if (!document.querySelector('.modal.open')) document.body.style.overflow = '';
  }
  function renderPalette(query) {
    var q = K.norm(query);
    var items = [];
    ROUTES.forEach(function (r) {
      var m = PMS.modules[r];
      if (!m) return;
      if (!q || K.norm(m.title + ' ' + (m.subtitle || '')).indexOf(q) !== -1) {
        items.push({ type: 'Page', label: m.title, sub: m.subtitle || '', icon: m.icon || 'grid', run: function () { go(r); } });
      }
    });
    var meds = D.catalog.all();
    var matches = meds.filter(function (m) {
      if (!q) return false;
      return K.norm(m.name + ' ' + m.genericName + ' ' + m.manufacturer + ' ' + m.barcode).indexOf(q) !== -1;
    }).slice(0, 8);
    matches.forEach(function (m) {
      items.push({
        type: 'Medicine', label: m.name, icon: 'pill',
        sub: [m.manufacturer, 'Stock ' + qty(m.stockSellable), money(m.retail)].filter(Boolean).join(' · '),
        run: function () {
          if (current === 'billing' && PMS.billing && PMS.billing.addMedicine) PMS.billing.addMedicine(m.id);
          else go('inventory', { q: m.name });
        }
      });
    });
    if (!q) {
      items.push({ type: 'Action', label: 'New sale', sub: 'Open the billing counter', icon: 'cart', run: function () { go('billing'); } });
      items.push({ type: 'Action', label: 'New purchase', sub: 'Receive supplier stock', icon: 'truck', run: function () { go('purchases', { action: 'new' }); } });
      items.push({ type: 'Action', label: 'Add medicine', sub: 'Create a catalog item', icon: 'plus', run: function () { go('inventory', { action: 'new' }); } });
      items.push({ type: 'Action', label: 'Backup data', sub: 'Download a full JSON backup', icon: 'save', run: function () { go('settings', { tab: 'data' }); } });
    }
    if (!items.length) items.push({ type: 'Empty', label: 'No matches', sub: 'Try a medicine name, company or page', icon: 'search', run: function () {} });
    paletteItems = items;
    paletteIndex = 0;
    var host = $('paletteResults');
    host.innerHTML = items.map(function (it, i) {
      return '<button class="pal-item' + (i === 0 ? ' active' : '') + '" data-i="' + i + '">' +
        '<span class="pal-ico">' + icon(it.icon, 'icon-sm') + '</span>' +
        '<span class="pal-text"><span class="pal-label">' + esc(it.label) + '</span>' +
        (it.sub ? '<span class="pal-sub">' + esc(it.sub) + '</span>' : '') + '</span>' +
        '<span class="pal-type">' + esc(it.type) + '</span></button>';
    }).join('');
    host.querySelectorAll('.pal-item').forEach(function (btn) {
      btn.addEventListener('click', function () { runPalette(parseInt(btn.dataset.i, 10)); });
    });
  }
  function runPalette(i) {
    var it = paletteItems[i];
    if (!it) return;
    closePalette();
    it.run();
  }
  function paletteMove(delta) {
    if (!paletteItems.length) return;
    paletteIndex = (paletteIndex + delta + paletteItems.length) % paletteItems.length;
    document.querySelectorAll('#paletteResults .pal-item').forEach(function (b, i) {
      b.classList.toggle('active', i === paletteIndex);
      if (i === paletteIndex) b.scrollIntoView({ block: 'nearest' });
    });
  }

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */
  function boot() {
    clock();
    setInterval(clock, 30000);
    syncChip();
    window.addEventListener('online', syncChip);
    window.addEventListener('offline', syncChip);

    $('menuBtn').addEventListener('click', function () {
      if ($('sidebar').classList.contains('mobile-open')) closeDrawer(); else openDrawer();
    });
    $('scrim').addEventListener('click', closeDrawer);
    $('sidebar').addEventListener('click', function (e) { if (e.target.closest('a') && window.innerWidth <= 1024) closeDrawer(); });
    var lastWide = window.innerWidth > 1024;
    window.addEventListener('resize', function () {
      var wide = window.innerWidth > 1024;
      if (wide !== lastWide) { closeDrawer(); lastWide = wide; }
    });

    $('sidebarToggle').addEventListener('click', function () {
      $('sidebar').classList.toggle('collapsed');
      root.localStorage.setItem('pms_sidebar', $('sidebar').classList.contains('collapsed') ? 'collapsed' : 'open');
    });
    if (root.localStorage.getItem('pms_sidebar') === 'collapsed' && window.innerWidth > 1024) $('sidebar').classList.add('collapsed');

    $('newSaleBtn').addEventListener('click', function () { go('billing'); });
    $('globalSearchBtn').addEventListener('click', openPalette);
    $('paletteInput').addEventListener('input', function () { renderPalette(this.value); });
    $('paletteInput').addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); paletteMove(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); paletteMove(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); runPalette(paletteIndex); }
      else if (e.key === 'Escape') { closePalette(); }
    });
    $('palette').addEventListener('click', function (e) {
      if (e.target === $('palette') || e.target.closest('[data-close]')) closePalette();
    });
    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
      if (e.key === 'Escape') { if (!$('palette').hidden) closePalette(); }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && current === 'billing' && PMS.billing && PMS.billing.complete) {
        e.preventDefault(); PMS.billing.complete();
      }
    });

    window.addEventListener('hashchange', renderRoute);
    if (!location.hash) location.hash = '#/dashboard';
    renderRoute();

    PMS.data.bus.on('changed', function () { syncChip(); });
  }

  PMS.shell = {
    boot: boot,
    go: go,
    render: renderRoute,
    current: function () { return current; },
    icon: icon,
    esc: esc,
    money: money,
    qty: qty,
    date: date,
    dateTime: dateTime,
    badge: badge,
    empty: empty,
    stat: stat,
    pageHead: pageHead,
    openPalette: openPalette,
    closePalette: closePalette,
    syncChip: syncChip
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
