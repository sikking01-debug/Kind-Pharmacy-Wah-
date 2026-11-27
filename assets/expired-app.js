/*!
 * Expired Medicines & Returns — page controller.
 * Depends on kp-core.js, kp-store.js, kp-ui.js (all loaded before this file).
 */
(function () {
  'use strict';
  var K = window.KPCore, S = window.KPStore, UI = window.KPUI;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return K.escapeHtml(s); };
  var today = function () { return K.todayISO(); };

  var state = {
    tab: 'expired',
    source: 'all',
    settings: null,
    policies: null,
    records: [],
    byKey: {},
    base: [],
    view: [],
    filters: {
      q: '', status: 'all', company: '', supplier: '', month: '',
      from: '', to: '', batch: '', onlyReturnable: false, includeZero: false
    },
    sort: { key: 'expiry', dir: 'asc' },
    page: 1, pageSize: 50,
    selected: new Set(),
    forecast: {
      warn: null, horizon: 365, month: '', from: '', to: '',
      bucket: 'all', onlyReturnable: false, page: 1, pageSize: 50
    },
    companies: { q: '', onlyReturnable: false, sort: { key: 'returnable', dir: 'desc' } },
    returnsQuery: { q: '', kind: '', status: '', company: '', from: '', to: '', page: 1, pageSize: 50 },
    exportFormat: 'xlsx',
    exportCtx: null,                 // null = the main list; otherwise {rows,title,slug} (e.g. the forecast plan)
    exportSuppliersOff: new Set(),   // suppliers un-ticked in the per-supplier export
    import: { file: null, parsed: null, plan: null },
    currentRecord: null,
    lastLoaded: null
  };

  /* ================================================================ *
   * Boot
   * ================================================================ */
  function init() {
    $('spriteHost').innerHTML = UI.sprite();
    startClock();
    bindShell();
    bindTabs();
    bindFilters();
    bindTable();
    bindForecast();
    bindCompanies();
    bindReturns();
    bindImport();
    bindExport();
    bindReturnDialogs();
    bindEditDialog();
    bindSettings();
    loadAll(true);
    window.addEventListener('storage', function (e) {
      if (!e.key) return;
      if ([S.KEYS.newStock, S.KEYS.expiry, S.KEYS.returns, S.KEYS.settings].indexOf(e.key) !== -1) loadAll(false);
    });
    window.addEventListener('kp:data-changed', function () { /* handled by explicit reloads */ });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.lastLoaded && Date.now() - state.lastLoaded > 60000) loadAll(false);
    });
    // Service worker (same registration pattern as the rest of the suite).
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
  }

  function loadAll(first) {
    state.settings = S.getSettings();
    state.policies = S.policyBundle(state.settings);
    var data = S.loadRecords({ source: state.source });
    state.records = decorate(data.records, state.settings, state.policies);
    state.byKey = {};
    state.records.forEach(function (r) { state.byKey[r.key] = r; });
    state.returns = S.loadReturns();
    state.lastLoaded = Date.now();
    fillFilterOptions();
    render();
    if (first) pullRemoteReturns();
  }

  function pullRemoteReturns() {
    if (!navigator.onLine || !window.KPSync || !window.KP_CLOUD_URL) return;
    S.pullReturnsFromCloud().then(function (list) {
      if (Array.isArray(list) && list.length !== state.returns.length) {
        state.returns = list;
        if (state.tab === 'returns') renderReturns();
        renderTabs();
      }
    }).catch(function () {});
  }

  function decorate(records, settings, policies) {
    var t = today();
    var opts = { warningDays: settings.warningDays, horizonDays: settings.horizonDays };
    var cache = {};
    return records.map(function (r) {
      var ck = K.normKey(r.company || '') + '|' + K.normKey(r.supplier || '');
      var policy = cache[ck];
      if (!policy) { policy = K.resolvePolicy(r, policies); cache[ck] = policy; }
      var c = K.classify(r.expiry, t, opts);
      var el = K.returnEligibility(r, policy, t);
      var out = Object.assign({}, r, {
        days: c.days, bucket: c.status, statusLabel: c.label, tone: c.tone,
        policy: policy, eligibility: el
      });
      out.stockValue = K.num(out.quantity, 0) * K.num(out.unitCost, 0);
      return out;
    });
  }

  /* ================================================================ *
   * Shell: clock, sidebar, tabs
   * ================================================================ */
  function startClock() {
    function tick() {
      var d = new Date();
      var time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      var date = d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
      var clock = $('liveClock');
      if (clock) clock.textContent = date + ' · ' + time;
      var side = $('sidebarClock');
      if (side) side.textContent = 'Kind Pharmacy · ' + time;
    }
    tick();
    setInterval(tick, 30000);
  }

  function bindShell() {
    var sidebar = $('sidebar'), scrim = $('scrim'), menuBtn = $('menuBtn');
    var collapsed = localStorage.getItem('kp_expiry_sidebar') === 'collapsed';
    if (collapsed && window.innerWidth > 1024) sidebar.classList.add('collapsed');
    $('sidebarToggle').addEventListener('click', function () {
      sidebar.classList.toggle('collapsed');
      localStorage.setItem('kp_expiry_sidebar', sidebar.classList.contains('collapsed') ? 'collapsed' : 'open');
    });
    function openDrawer() {
      sidebar.classList.add('mobile-open');
      scrim.classList.add('show');
      menuBtn.setAttribute('aria-expanded', 'true');
      document.body.style.overflow = 'hidden';
    }
    function closeDrawer() {
      sidebar.classList.remove('mobile-open');
      scrim.classList.remove('show');
      menuBtn.setAttribute('aria-expanded', 'false');
      document.body.style.overflow = '';
    }
    menuBtn.addEventListener('click', function () {
      if (sidebar.classList.contains('mobile-open')) closeDrawer(); else openDrawer();
    });
    scrim.addEventListener('click', closeDrawer);
    sidebar.addEventListener('click', function (e) {
      if (e.target.closest('a') && window.innerWidth <= 1024) closeDrawer();
    });
    var lastWide = window.innerWidth > 1024;
    window.addEventListener('resize', function () {
      var wide = window.innerWidth > 1024;
      if (wide !== lastWide) {
        closeDrawer();
        lastWide = wide;
      }
    });
    $('refreshBtn').addEventListener('click', function () {
      var btn = this;
      UI.buttonLoading(btn, true);
      loadAll(false);
      setTimeout(function () { UI.buttonLoading(btn, false); UI.toast('Data reloaded', { type: 'success' }); }, 250);
    });
  }

  function bindTabs() {
    var tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () { switchTab(tab.dataset.tab); });
      tab.addEventListener('keydown', function (e) {
        var i = tabs.indexOf(tab);
        if (e.key === 'ArrowRight') { e.preventDefault(); tabs[(i + 1) % tabs.length].focus(); switchTab(tabs[(i + 1) % tabs.length].dataset.tab); }
        if (e.key === 'ArrowLeft') { e.preventDefault(); tabs[(i - 1 + tabs.length) % tabs.length].focus(); switchTab(tabs[(i - 1 + tabs.length) % tabs.length].dataset.tab); }
      });
    });
  }

  function switchTab(name) {
    state.tab = name;
    document.querySelectorAll('.tab').forEach(function (t) {
      var on = t.dataset.tab === name;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
    });
    ['expired', 'forecast', 'companies', 'returns'].forEach(function (key) {
      var panel = $('panel-' + key);
      if (panel) panel.hidden = key !== name;
    });
    render();
    // Scroll after the new panel has painted, so the layout work stays off
    // the critical path of the tab switch.
    setTimeout(function () {
      try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); }
    }, 0);
  }

  /* ================================================================ *
   * Filtering
   * ================================================================ */
  function baseFiltered(records, opts) {
    opts = opts || {};
    var f = state.filters;
    var ignoreStatus = opts.ignoreStatus;
    return records.filter(function (r) {
      if (!ignoreStatus && f.status && f.status !== 'all') {
        if (f.status === 'missing') { if (r.expiry) return false; }
        else if (r.bucket !== f.status) return false;
      }
      if (f.company && K.normKey(r.company) !== K.normKey(f.company)) return false;
      if (f.supplier && K.normKey(r.supplier) !== K.normKey(f.supplier)) return false;
      if (f.month && (!r.expiry || K.monthKey(r.expiry) !== f.month)) return false;
      if (f.from && (!r.expiry || r.expiry < f.from)) return false;
      if (f.to && (!r.expiry || r.expiry > f.to)) return false;
      if (f.batch && K.norm(r.batch).indexOf(K.norm(f.batch)) === -1) return false;
      if (f.onlyReturnable && !r.eligibility.eligible) return false;
      if (!f.includeZero && K.num(r.quantity) <= 0) return false;
      if (!K.matchesSearch(r, f.q)) return false;
      return true;
    });
  }

  function render() {
    state.base = baseFiltered(state.records, { ignoreStatus: true });
    state.view = baseFiltered(state.records, {});
    renderKpis();
    renderTabs();
    if (state.tab === 'expired') renderExpired();
    else if (state.tab === 'forecast') renderForecast();
    else if (state.tab === 'companies') renderCompanies();
    else renderReturns();
    updateStamp();
  }

  /* ================================================================ *
   * KPI + tab counters
   * ================================================================ */
  function renderKpis() {
    var t = today();
    var expiredBatches = 0, expiredUnits = 0, expiredValue = 0;
    var expiringBatches = 0, expiringUnits = 0;
    var returnableValue = 0, returnableBatches = 0, returnableUnits = 0;
    var missing = 0, totalValue = 0, units = 0;
    state.base.forEach(function (r) {
      totalValue += r.stockValue;
      units += K.num(r.quantity);
      if (r.bucket === 'expired') { expiredBatches++; expiredUnits += K.num(r.quantity); expiredValue += r.stockValue; }
      if (r.bucket === 'expiring') { expiringBatches++; expiringUnits += K.num(r.quantity); }
      if (r.bucket === 'unknown') missing++;
      if (r.eligibility.eligible) { returnableBatches++; returnableUnits += r.eligibility.qty; returnableValue += r.eligibility.value; }
    });
    var rs = S.returnsSummary(state.returns);
    var pendingValue = rs.pendingValue;

    function card(cls, icon, label, value, foot, tint) {
      return '<div class="kpi ' + (tint || '') + '">' +
        '<div class="kpi-top"><span class="kpi-ico ' + cls + '">' + UI.icon(icon, 'icon-sm') + '</span>' +
        '<span class="kpi-label">' + esc(label) + '</span></div>' +
        '<div class="kpi-value">' + value + '</div>' +
        '<div class="kpi-foot">' + (foot || '') + '</div></div>';
    }

    $('kpiGrid').innerHTML = [
      card('i-danger', 'alert', 'Expired batches', expiredBatches,
        K.fmtQty(expiredUnits) + ' units · ' + K.money(expiredValue, { decimals: 0 }), 'tint-danger'),
      card('i-danger', 'wallet', 'Expired stock value', K.money(expiredValue, { decimals: 0 }),
        'at purchase cost', 'tint-danger'),
      card('i-warning', 'clock', 'Expiring in ' + state.settings.warningDays + ' days', expiringBatches,
        K.fmtQty(expiringUnits) + ' units', 'tint-warning'),
      card('i-success', 'recycle', 'Returnable now', K.money(returnableValue, { decimals: 0 }),
        returnableBatches + ' batches · ' + K.fmtQty(returnableUnits) + ' units'),
      card('i-navy', 'undo', 'Pending returns', K.money(pendingValue, { decimals: 0 }),
        rs.pending + ' awaiting company'),
      card('i-muted', 'info', 'Missing expiry', missing,
        'batches need a date')
    ].join('');

    var lede = $('pageLede');
    var active = [];
    if (state.filters.company) active.push(state.filters.company);
    if (state.filters.supplier) active.push('supplier ' + state.filters.supplier);
    if (state.filters.month) active.push(K.fmtMonth(state.filters.month));
    if (state.filters.status !== 'all') active.push(state.filters.status);
    if (state.filters.q) active.push('“' + state.filters.q + '”');
    lede.textContent = active.length
      ? 'Filtered view — ' + active.join(' · ') + '. ' + K.fmtQty(units) + ' units worth ' + K.money(totalValue, { decimals: 0 }) + '.'
      : 'Every batch on hand, its expiry window and what can go back to the company — built from your existing stock trackers.';
  }

  function renderTabs() {
    var counts = { expired: 0, forecast: 0 };
    var t = today();
    state.base.forEach(function (r) {
      if (r.bucket === 'expired') counts.expired++;
      if (r.expiry && r.days != null && r.days <= state.settings.horizonDays) counts.forecast++;
    });
    var companyNames = {};
    state.base.forEach(function (r) { companyNames[K.normKey(r.company || 'Unknown company')] = true; });
    $('tabCountExpired').textContent = counts.expired;
    $('tabCountForecast').textContent = counts.forecast;
    $('tabCountCompanies').textContent = Object.keys(companyNames).length;
    $('tabCountReturns').textContent = state.returns.length;
  }

  /* ================================================================ *
   * Expired table
   * ================================================================ */
  function statusChip(r) {
    var tone = r.tone || 'neutral';
    var label = r.statusLabel;
    if (r.bucket === 'expired') label = 'Expired';
    else if (r.bucket === 'expiring') label = r.days === 0 ? 'Expires today' : r.days + 'd left';
    else if (r.bucket === 'upcoming') label = 'Upcoming';
    else if (r.bucket === 'safe') label = 'Healthy';
    else label = 'No date';
    return '<span class="badge badge-' + (tone === 'warning' ? 'warning' : tone) + '" title="' + esc(r.statusLabel) + '">' +
      (r.bucket === 'expired' ? '<span class="dot"></span>' : '') + esc(label) + '</span>';
  }

  function expiryCell(r) {
    if (!r.expiry) return '<div class="muted">—</div><div class="sub">no date</div>';
    var sub;
    if (r.days < 0) sub = '<span class="text-danger">' + Math.abs(r.days) + ' d ago</span>';
    else if (r.days === 0) sub = '<span class="text-danger">today</span>';
    else if (r.days <= state.settings.warningDays) sub = '<span class="text-warning">in ' + r.days + ' d</span>';
    else sub = 'in ' + r.days + ' d';
    return '<div class="strong nowrap">' + K.fmtDate(r.expiry, 'short') + '</div><div class="sub">' + sub + '</div>';
  }

  var SHORT_REASON = {
    'outside-window': 'Too early',
    'expired-not-accepted': 'Not accepted',
    'expired-grace-passed': 'Grace passed',
    'below-min-qty': 'Below min',
    'no-stock': 'No stock',
    'no-expiry': 'No date'
  };

  function returnableCell(r) {
    var el = r.eligibility;
    if (el.eligible) {
      return '<div class="strong">' + K.fmtQty(el.qty) + ' units</div><div class="sub">' + K.money(el.value) + '</div>';
    }
    return '<span class="badge badge-neutral" title="' + esc(el.reason) + '">' + esc(SHORT_REASON[el.code] || '—') + '</span>';
  }

  function renderExpired() {
    var list = K.sortRecords(state.view, state.sort.key, state.sort.dir);
    var total = list.length;
    var pages = Math.max(1, Math.ceil(total / state.pageSize));
    if (state.page > pages) state.page = pages;
    var start = (state.page - 1) * state.pageSize;
    var pageRows = list.slice(start, start + state.pageSize);

    var units = 0, value = 0;
    list.forEach(function (r) { units += K.num(r.quantity); value += r.stockValue; });
    $('resultLine').innerHTML = '<strong>' + total + '</strong> batch' + (total === 1 ? '' : 'es') +
      ' · ' + K.fmtQty(units) + ' units · ' + K.money(value, { decimals: 0 }) +
      (!total || state.filters.includeZero ? '' : ' · zero-stock hidden');

    document.querySelectorAll('#expiredTable th.sortable').forEach(function (th) {
      var on = th.dataset.sort === state.sort.key;
      th.classList.toggle('sorted', on);
      th.querySelector('.sort-ind').textContent = on ? (state.sort.dir === 'asc' ? '↑' : '↓') : '↕';
    });

    var body = $('expiredBody');
    if (!pageRows.length) {
      body.innerHTML = '<tr><td colspan="10">' + emptyState(total) + '</td></tr>';
      $('expiredPager').innerHTML = '';
      $('selectAll').checked = false;
      $('selectAll').indeterminate = false;
      renderBulkBar();
      return;
    }

    body.innerHTML = pageRows.map(function (r) {
      var checked = state.selected.has(r.key) ? ' checked' : '';
      var refundable = r.eligibility.eligible;
      var subBits = [];
      if (r.brand) subBits.push(r.brand);
      if (r.packing) subBits.push('Pack ' + r.packing);
      if (r.hasSourceConflict) subBits.push('<span class="text-info" title="This batch exists in both trackers with different quantities; the larger figure is shown">qty differs across trackers</span>');
      return '<tr class="' + (r.bucket === 'expired' ? 'is-expired' : '') + '" data-row="' + esc(r.key) + '">' +
        '<td class="cell-check"><input type="checkbox" class="row-check" data-select="' + esc(r.key) + '"' + checked + ' aria-label="Select ' + esc(r.name) + '"></td>' +
        '<td class="cell-name" data-label="Medicine">' +
        '<div class="cell-main"><button class="name" data-act="details" data-key="' + esc(r.key) + '" style="border:0;background:none;padding:0;text-align:left;cursor:pointer;color:inherit;font:inherit">' + esc(r.name) + '</button>' +
        (subBits.length ? '<div class="sub">' + subBits.join(' · ') + '</div>' : '') + '</div></td>' +
        '<td data-label="Company"><div class="strong" style="font-weight:600">' + esc(r.company || '—') + '</div><div class="sub">' + esc(r.supplier || 'no supplier') + '</div></td>' +
        '<td class="mono" data-label="Batch">' + esc(r.batch || '—') + '</td>' +
        '<td data-label="Expiry">' + expiryCell(r) + '</td>' +
        '<td class="num" data-label="Qty"><span class="strong">' + K.fmtQty(r.quantity) + '</span></td>' +
        '<td class="num" data-label="Value"><div class="strong">' + K.money(r.stockValue, { decimals: 0 }) + '</div><div class="sub">@ ' + K.money(r.unitCost) + '</div></td>' +
        '<td data-label="Returnable">' + returnableCell(r) + '</td>' +
        '<td data-label="Status">' + statusChip(r) + '</td>' +
        '<td class="cell-actions">' +
        '<button class="btn btn-sm btn-icon btn-outline" data-act="return" data-key="' + esc(r.key) + '" title="Record return"' + (refundable ? '' : ' aria-disabled="true"') + '>' + UI.icon('recycle', 'icon-sm') + '</button>' +
        '<button class="btn btn-sm btn-icon btn-outline" data-act="writeoff" data-key="' + esc(r.key) + '" title="Write off stock">' + UI.icon('trash', 'icon-sm') + '</button>' +
        '<button class="btn btn-sm btn-icon btn-outline" data-act="edit" data-key="' + esc(r.key) + '" title="Edit medicine" aria-label="Edit ' + esc(r.name) + '">' + UI.icon('edit', 'icon-sm') + '</button>' +
        '<button class="btn btn-sm btn-icon btn-ghost" data-act="details" data-key="' + esc(r.key) + '" title="Details">' + UI.icon('eye', 'icon-sm') + '</button>' +
        '</td></tr>';
    }).join('');

    $('expiredPager').innerHTML = pagerHTML(state.page, pages, total, state.pageSize, 'expired');
    bindPager($('expiredPager'), 'expired');

    var visibleKeys = pageRows.map(function (r) { return r.key; });
    var selectedVisible = visibleKeys.filter(function (k) { return state.selected.has(k); }).length;
    var all = $('selectAll');
    all.checked = selectedVisible === visibleKeys.length && visibleKeys.length > 0;
    all.indeterminate = selectedVisible > 0 && selectedVisible < visibleKeys.length;
    renderBulkBar();
  }

  function emptyState(total) {
    if (!state.records.length) {
      return '<div class="empty"><div class="empty-ico">' + UI.icon('boxes', 'icon-lg') + '</div>' +
        '<h4>No stock data yet</h4><p>Import a supplier list or add stock in the New Stock tracker. Everything you import here is validated and de-duplicated.</p>' +
        '<div class="row" style="justify-content:center;margin-top:6px"><button class="btn btn-primary" data-act="import-empty">' + UI.icon('upload') + ' Import medicines</button></div></div>';
    }
    if (total === 0) {
      return '<div class="empty"><div class="empty-ico">' + UI.icon('search', 'icon-lg') + '</div>' +
        '<h4>No batches match these filters</h4><p>Try clearing the search or widening the date range.</p>' +
        '<button class="btn btn-outline" data-act="clear-empty" style="margin-top:6px">Clear filters</button></div>';
    }
    return '';
  }

  function pagerHTML(page, pages, total, size, ns) {
    if (!total) return '';
    var from = (page - 1) * size + 1;
    var to = Math.min(total, page * size);
    var nums = [];
    var windowSize = 5;
    var start = Math.max(1, Math.min(page - 2, pages - windowSize + 1));
    var end = Math.min(pages, start + windowSize - 1);
    if (end - start < windowSize - 1) start = Math.max(1, end - windowSize + 1);
    for (var i = start; i <= end; i++) nums.push(i);
    return '<div class="info">Showing <strong>' + from + '–' + to + '</strong> of <strong>' + total + '</strong></div>' +
      '<div class="pages">' +
      '<button data-page="1" data-ns="' + ns + '"' + (page === 1 ? ' disabled' : '') + ' aria-label="First page">«</button>' +
      '<button data-page="' + (page - 1) + '" data-ns="' + ns + '"' + (page === 1 ? ' disabled' : '') + ' aria-label="Previous page">' + UI.icon('chevron-left', 'icon-sm') + '</button>' +
      nums.map(function (n) {
        return '<button data-page="' + n + '" data-ns="' + ns + '"' + (n === page ? ' aria-current="page"' : '') + '>' + n + '</button>';
      }).join('') +
      '<button data-page="' + (page + 1) + '" data-ns="' + ns + '"' + (page === pages ? ' disabled' : '') + ' aria-label="Next page">' + UI.icon('chevron-right', 'icon-sm') + '</button>' +
      '<button data-page="' + pages + '" data-ns="' + ns + '"' + (page === pages ? ' disabled' : '') + ' aria-label="Last page">»</button>' +
      '</div>';
  }

  function bindPager(container, ns) {
    container.querySelectorAll('button[data-page]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var p = parseInt(btn.dataset.page, 10);
        if (ns === 'expired') { state.page = p; renderExpired(); }
        else if (ns === 'forecast') { state.forecast.page = p; renderForecastList(); }
        else if (ns === 'returns') { state.returnsQuery.page = p; renderReturns(); }
      });
    });
  }

  function renderBulkBar() {
    var n = state.selected.size;
    var bar = $('bulkBar');
    bar.style.display = n ? 'flex' : 'none';
    if (n) $('bulkText').textContent = n + ' batch' + (n === 1 ? '' : 'es') + ' selected';
  }

  function bindTable() {
    var body = $('expiredBody');
    body.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-act]');
      if (btn) {
        if (btn.dataset.act === 'import-empty') { openImport(); return; }
        if (btn.dataset.act === 'clear-empty') { clearFilters(); return; }
        var rec = state.byKey[btn.dataset.key];
        if (!rec) return;
        if (btn.dataset.act === 'return') openReturn(rec);
        else if (btn.dataset.act === 'writeoff') openWriteoff(rec);
        else if (btn.dataset.act === 'edit') openEdit(rec);
        else if (btn.dataset.act === 'details') openDetails(rec);
        return;
      }
      var nameBtn = e.target.closest('button.name');
      if (nameBtn) {
        var r = state.byKey[nameBtn.dataset.key];
        if (r) openDetails(r);
      }
    });
    body.addEventListener('change', function (e) {
      var cb = e.target.closest('input[data-select]');
      if (!cb) return;
      if (cb.checked) state.selected.add(cb.dataset.select);
      else state.selected.delete(cb.dataset.select);
      var visible = Array.prototype.slice.call(body.querySelectorAll('input[data-select]'));
      var selectedVisible = visible.filter(function (v) { return v.checked; }).length;
      $('selectAll').checked = visible.length > 0 && selectedVisible === visible.length;
      $('selectAll').indeterminate = selectedVisible > 0 && selectedVisible < visible.length;
      renderBulkBar();
    });
    $('selectAll').addEventListener('change', function () {
      var on = this.checked;
      body.querySelectorAll('input[data-select]').forEach(function (cb) {
        cb.checked = on;
        if (on) state.selected.add(cb.dataset.select); else state.selected.delete(cb.dataset.select);
      });
      renderBulkBar();
    });
    $('bulkClearBtn').addEventListener('click', function () {
      state.selected.clear();
      renderExpired();
    });
    $('bulkExportBtn').addEventListener('click', function () {
      if (!state.selected.size) return;
      if (state.selected.size) document.querySelector('input[name="exportScope"][value="selected"]').checked = true;
      openExport();
    });
    $('bulkReturnBtn').addEventListener('click', bulkReturn);
    document.querySelectorAll('#expiredTable th.sortable').forEach(function (th) {
      th.addEventListener('click', function () {
        var key = th.dataset.sort;
        if (state.sort.key === key) state.sort.dir = state.sort.dir === 'asc' ? 'desc' : 'asc';
        else { state.sort.key = key; state.sort.dir = key === 'expiry' ? 'asc' : (key === 'name' ? 'asc' : 'desc'); }
        renderExpired();
      });
    });
  }

  function bindFilters() {
    var search = $('searchInput');
    var debounced = UI.debounce(function () {
      state.filters.q = search.value.trim();
      state.page = 1;
      render();
    }, 180);
    search.addEventListener('input', function () {
      $('searchWrap').classList.toggle('has-value', !!search.value);
      debounced();
    });
    $('clearSearch').addEventListener('click', function () {
      search.value = '';
      state.filters.q = '';
      $('searchWrap').classList.remove('has-value');
      state.page = 1;
      render();
      search.focus();
    });
    function bindSelect(id, key) {
      $(id).addEventListener('change', function () {
        state.filters[key] = this.value;
        state.page = 1;
        render();
      });
    }
    bindSelect('statusFilter', 'status');
    bindSelect('companyFilter', 'company');
    bindSelect('supplierFilter', 'supplier');
    bindSelect('monthFilter', 'month');
    $('fromFilter').addEventListener('change', function () { state.filters.from = this.value; state.page = 1; render(); });
    $('toFilter').addEventListener('change', function () { state.filters.to = this.value; state.page = 1; render(); });
    $('batchFilter').addEventListener('input', UI.debounce(function () {
      state.filters.batch = $('batchFilter').value.trim(); state.page = 1; render();
    }, 200));
    $('onlyReturnable').addEventListener('change', function () { state.filters.onlyReturnable = this.checked; state.page = 1; render(); });
    $('includeZero').addEventListener('change', function () { state.filters.includeZero = this.checked; state.page = 1; render(); });
    $('moreFiltersBtn').addEventListener('click', function () {
      var open = $('moreFilters').classList.toggle('show');
      $('moreFiltersBtn').setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    $('clearFiltersBtn').addEventListener('click', clearFilters);
    $('sourceFilter').addEventListener('change', function () {
      state.source = this.value;
      state.selected.clear();
      loadAll(false);
      UI.toast('Source changed', { type: 'info', message: this.options[this.selectedIndex].text });
    });
    $('pageSize').addEventListener('change', function () {
      state.pageSize = parseInt(this.value, 10);
      state.page = 1;
      renderExpired();
    });
  }

  function clearFilters() {
    state.filters = { q: '', status: 'all', company: '', supplier: '', month: '', from: '', to: '', batch: '', onlyReturnable: false, includeZero: false };
    state.page = 1;
    $('searchInput').value = '';
    $('searchWrap').classList.remove('has-value');
    $('statusFilter').value = 'all';
    $('companyFilter').value = '';
    $('supplierFilter').value = '';
    $('monthFilter').value = '';
    $('fromFilter').value = '';
    $('toFilter').value = '';
    $('batchFilter').value = '';
    $('onlyReturnable').checked = false;
    $('includeZero').checked = false;
    render();
  }

  function fillFilterOptions() {
    var companies = {}, suppliers = {}, months = {};
    state.records.forEach(function (r) {
      if (r.company) companies[r.company] = (companies[r.company] || 0) + 1;
      if (r.supplier) suppliers[r.supplier] = (suppliers[r.supplier] || 0) + 1;
      if (r.expiry) months[K.monthKey(r.expiry)] = (months[K.monthKey(r.expiry)] || 0) + 1;
    });
    fillSelect($('companyFilter'), Object.keys(companies).sort(), 'All companies', state.filters.company);
    fillSelect($('supplierFilter'), Object.keys(suppliers).sort(), 'All suppliers', state.filters.supplier);
    var monthList = Object.keys(months).sort();
    var monthSelect = $('monthFilter');
    monthSelect.innerHTML = '<option value="">All months</option>' + monthList.map(function (m) {
      return '<option value="' + m + '"' + (m === state.filters.month ? ' selected' : '') + '>' + K.fmtMonth(m) + ' (' + months[m] + ')</option>';
    }).join('');
    var fMonth = $('forecastMonth');
    fMonth.innerHTML = '<option value="">Any month in horizon</option>' + monthList.map(function (m) {
      return '<option value="' + m + '">' + K.fmtMonth(m) + ' (' + months[m] + ')</option>';
    }).join('');
    fMonth.value = state.forecast.month || '';
    var rc = $('returnsCompany');
    var rset = {};
    state.returns.forEach(function (r) { if (r.company) rset[r.company] = true; });
    fillSelect(rc, Object.keys(rset).sort(), 'All companies', state.returnsQuery.company);
  }

  function fillSelect(el, items, placeholder, current) {
    if (!el) return;
    el.innerHTML = '<option value="">' + esc(placeholder) + '</option>' + items.map(function (v) {
      return '<option value="' + esc(v) + '"' + (v === current ? ' selected' : '') + '>' + esc(v) + '</option>';
    }).join('');
  }

  /* ================================================================ *
   * Forecast & return planning
   * ================================================================ */
  function forecastOptions() {
    return {
      warn: state.forecast.warn || state.settings.warningDays,
      horizon: state.forecast.horizon || state.settings.horizonDays
    };
  }

  function forecastRecords() {
    var t = today();
    var o = forecastOptions();
    var list = [];
    // When the warning window matches the saved setting (the common case),
    // the decorated records are already classified — reuse them.
    var canReuse = o.warn === state.settings.warningDays;
    state.records.forEach(function (r) {
      if (!r.expiry) return;
      if (canReuse && r.days != null && r.bucket !== 'safe' && r.days <= o.horizon) {
        list.push(r);
        return;
      }
      var c = K.classify(r.expiry, t, { warningDays: o.warn, horizonDays: o.horizon });
      if (c.days == null || c.days > o.horizon) return;
      list.push(Object.assign({}, r, {
        days: c.days, bucket: c.status, statusLabel: c.label, tone: c.tone
      }));
    });
    return list;
  }

  function forecastFiltered(list) {
    var f = state.forecast;
    return list.filter(function (r) {
      if (f.month && (!r.expiry || K.monthKey(r.expiry) !== f.month)) return false;
      if (f.from && (!r.expiry || r.expiry < f.from)) return false;
      if (f.to && (!r.expiry || r.expiry > f.to)) return false;
      if (f.bucket && f.bucket !== 'all' && r.bucket !== f.bucket) return false;
      if (f.onlyReturnable && !r.eligibility.eligible) return false;
      if (K.num(r.quantity) <= 0) return false;
      return true;
    });
  }

  function renderForecast() {
    var t = today();
    var o = forecastOptions();
    var all = forecastRecords();
    var filtered = forecastFiltered(all);

    document.querySelectorAll('#warnSeg button').forEach(function (b) {
      var pressed = (b.dataset.days === 'custom' && state.forecast.warn != null) ||
        (b.dataset.days !== 'custom' && state.forecast.warn == null && +b.dataset.days === state.settings.warningDays);
      b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
    });
    $('horizonSelect').value = String(state.forecast.horizon);
    $('customWarnField').style.display = state.forecast.warn != null ? '' : 'none';

    // Monthly chart (uses month/date filters, ignores the bucket chips).
    var chartSource = all.filter(function (r) {
      var f = state.forecast;
      if (f.month && (!r.expiry || K.monthKey(r.expiry) !== f.month)) return false;
      if (f.from && (!r.expiry || r.expiry < f.from)) return false;
      if (f.to && (!r.expiry || r.expiry > f.to)) return false;
      if (K.num(r.quantity) <= 0) return false;
      return true;
    });
    var monthCount = Math.min(12, Math.max(3, Math.ceil(o.horizon / 30.44)));
    // Include recent past months that still hold expired stock so the chart
    // shows the loss that has already happened, not just the future.
    var earliest = null;
    chartSource.forEach(function (r) {
      if (r.days >= 0 || !r.expiry) return;
      var k = K.monthKey(r.expiry);
      if (!earliest || k < earliest) earliest = k;
    });
    var currentKey = t.slice(0, 7);
    var floorKey = K.monthKey(K.addMonths(currentKey + '-01', -3));
    var startKey = earliest && earliest < currentKey ? (earliest > floorKey ? earliest : floorKey) : currentKey;
    var totalMonths = monthCount;
    if (startKey < currentKey) {
      var probe = startKey, back = 0;
      while (probe < currentKey && back < 4) { back++; probe = K.monthKey(K.addMonths(probe + '-01', 1)); }
      totalMonths = monthCount + back;
    }
    var months = buildMonthBuckets(chartSource, startKey, totalMonths);
    var max = Math.max.apply(null, months.map(function (m) { return m.value; }).concat([1]));
    var cutoffKey = K.monthKey(K.addDays(t, o.warn));
    $('forecastChart').innerHTML = months.map(function (m) {
      var pct = Math.max(2, Math.round(m.value / max * 100));
      var color = m.key < currentKey ? '#dc2626' : (m.key <= cutoffKey ? '#f59e0b' : '#0ea5e9');
      return '<div class="bar-col" title="' + esc(K.fmtMonth(m.key) + ' · ' + K.money(m.value, { decimals: 0 }) + ' · ' + m.batches + ' batches') + '">' +
        '<div class="bar-val">' + (m.value ? K.compactMoney(m.value) : '') + '</div>' +
        '<div class="bar-track"><div class="bar-fill" style="height:' + pct + '%;background:linear-gradient(180deg,' + color + 'bb,' + color + ')"></div></div>' +
        '<div class="bar-lbl">' + esc(m.label) + '</div></div>';
    }).join('');
    $('forecastChartHint').textContent = 'Stock value expiring per month · ' + months.length + ' months';

    // Summary
    var expired = { n: 0, v: 0 }, inside = { n: 0, v: 0 }, later = { n: 0, v: 0 }, risk = { n: 0, v: 0 };
    var retQty = 0, retValue = 0, retBatches = 0;
    filtered.forEach(function (r) {
      var v = r.stockValue;
      if (r.days < 0) {
        expired.n++; expired.v += v;
        if (!r.eligibility.eligible) { risk.n++; risk.v += v; }
      } else if (r.days <= o.warn) { inside.n++; inside.v += v; }
      else { later.n++; later.v += v; }
      if (r.eligibility.eligible) { retBatches++; retQty += r.eligibility.qty; retValue += r.eligibility.value; }
    });
    $('forecastSummary').innerHTML = [
      statRow('#dc2626', 'Already expired', expired.n + ' batches', K.money(expired.v, { decimals: 0 })),
      statRow('#f59e0b', 'Expiring within ' + o.warn + ' days', inside.n + ' batches', K.money(inside.v, { decimals: 0 })),
      statRow('#0ea5e9', 'Upcoming (to ' + o.horizon + ' days)', later.n + ' batches', K.money(later.v, { decimals: 0 })),
      statRow('#15803d', 'Eligible for return now', retBatches + ' batches · ' + K.fmtQty(retQty) + ' units', K.money(retValue, { decimals: 0 })),
      statRow('#94a3b8', 'Of which no return route', risk.n + ' batches', K.money(risk.v, { decimals: 0 }))
    ].join('');
    $('forecastListTitle').textContent = state.forecast.bucket === 'all' ? 'Batches due' :
      (state.forecast.bucket === 'expired' ? 'Expired batches' : state.forecast.bucket === 'expiring' ? 'Expiring soon' : 'Upcoming expiry');
    $('forecastListHint').textContent = 'Expiry from ' + K.fmtDate(t) + ' to ' + K.fmtDate(K.addDays(t, o.horizon));
    $('forecastResultLine').innerHTML = '<strong>' + filtered.length + '</strong> batches · ' + K.fmtQty(retQty) + ' returnable units · ' + K.money(retValue, { decimals: 0 });

    // Company plan
    var plan = K.companyReport(filtered, {
      today: t, policies: state.policies, warningDays: o.warn, horizonDays: o.horizon
    }).filter(function (row) { return row.returnableBatches > 0 || row.expiredBatches > 0; });
    var planQty = plan.reduce(function (n, r) { return n + r.returnableUnits; }, 0);
    var planValue = plan.reduce(function (n, r) { return n + r.returnableValue; }, 0);
    $('planTotals').innerHTML = plan.length + ' companies · ' + K.fmtQty(planQty) + ' units · ' + K.money(planValue, { decimals: 0 });
    $('planBody').innerHTML = plan.length ? plan.map(function (row) {
      var policy = row.policy || state.settings.defaultPolicy;
      return '<tr>' +
        '<td data-label="Company"><div class="strong">' + esc(row.company) + '</div><div class="sub">' + row.batches + ' batches</div></td>' +
        '<td class="num" data-label="Batches">' + row.returnableBatches + ' / ' + row.batches + '</td>' +
        '<td class="num" data-label="Units">' + K.fmtQty(row.units) + '</td>' +
        '<td class="num" data-label="Returnable"><span class="strong">' + K.fmtQty(row.returnableUnits) + '</span></td>' +
        '<td class="num" data-label="Value"><span class="strong">' + K.money(row.returnableValue, { decimals: 0 }) + '</span></td>' +
        '<td class="num" data-label="Expired">' + K.money(row.expiredValue, { decimals: 0 }) + '</td>' +
        '<td data-label="Policy"><span class="badge badge-outline">' + policy.windowDays + ' d</span></td>' +
        '<td class="cell-actions"><button class="btn btn-sm btn-outline" data-plan="' + esc(row.company) + '">' + UI.icon('printer', 'icon-sm') + ' List</button></td>' +
        '</tr>';
    }).join('') : '<tr><td colspan="8">' + emptyMini('Nothing to return in this window', 'Adjust the warning period or horizon.') + '</td></tr>';
    $('planBody').querySelectorAll('[data-plan]').forEach(function (btn) {
      btn.addEventListener('click', function () { printCompanyList(btn.dataset.plan); });
    });

    state.forecastList = filtered;
    renderForecastList();
  }

  function renderForecastList() {
    var list = (state.forecastList || []).slice();
    list.sort(function (a, b) { return (a.days - b.days) || a.expiry.localeCompare(b.expiry); });
    var total = list.length;
    var pages = Math.max(1, Math.ceil(total / state.forecast.pageSize));
    if (state.forecast.page > pages) state.forecast.page = pages;
    var start = (state.forecast.page - 1) * state.forecast.pageSize;
    var rows = list.slice(start, start + state.forecast.pageSize);
    var o = forecastOptions();
    $('forecastBody').innerHTML = rows.length ? rows.map(function (r) {
      var window = r.days < 0
        ? '<span class="badge badge-danger">Expired</span>'
        : (r.eligibility.eligible ? '<span class="badge badge-success">Open</span>'
          : '<span class="badge badge-neutral" title="' + esc(r.eligibility.reason) + '">' + esc(SHORT_REASON[r.eligibility.code] || 'Later') + '</span>');
      return '<tr class="' + (r.bucket === 'expired' ? 'is-expired' : '') + '">' +
        '<td class="cell-name" data-label="Medicine"><div class="cell-main"><span class="name">' + esc(r.name) + '</span><div class="sub">' + esc(r.brand || '—') + '</div></div></td>' +
        '<td data-label="Company"><div style="font-weight:600">' + esc(r.company || '—') + '</div><div class="sub">' + esc(r.supplier || '—') + '</div></td>' +
        '<td class="mono" data-label="Batch">' + esc(r.batch || '—') + '</td>' +
        '<td data-label="Expiry">' + expiryCell(r) + '</td>' +
        '<td class="num" data-label="Qty">' + K.fmtQty(r.quantity) + '</td>' +
        '<td class="num" data-label="Returnable">' + (r.eligibility.eligible ? K.fmtQty(r.eligibility.qty) : '—') + '</td>' +
        '<td class="num" data-label="Value">' + (r.eligibility.eligible ? K.money(r.eligibility.value, { decimals: 0 }) : '—') + '</td>' +
        '<td data-label="Window">' + window + '<div class="sub">' + r.policy.windowDays + ' d window</div></td>' +
        '<td class="cell-actions"><button class="btn btn-sm btn-icon btn-outline" data-freturn="' + esc(r.key) + '" title="Record return">' + UI.icon('recycle', 'icon-sm') + '</button></td>' +
        '</tr>';
    }).join('') : '<tr><td colspan="9">' + emptyMini('No batches due in this window', 'Try a longer horizon or a different month.') + '</td></tr>';
    $('forecastBody').querySelectorAll('[data-freturn]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var rec = state.byKey[btn.dataset.freturn];
        if (rec) openReturn(rec);
      });
    });
    $('forecastPager').innerHTML = pagerHTML(state.forecast.page, pages, total, state.forecast.pageSize, 'forecast');
    bindPager($('forecastPager'), 'forecast');
  }

  function statRow(color, label, sub, value) {
    return '<div class="stat-row"><span class="dot" style="background:' + color + '"></span>' +
      '<span class="lbl">' + esc(label) + (sub ? ' <span style="opacity:.7">· ' + esc(sub) + '</span>' : '') + '</span>' +
      '<span class="val">' + value + '</span></div>';
  }

  /** Month buckets from an explicit start key, for the forecast chart. */
  function buildMonthBuckets(rows, startKey, count) {
    var buckets = [], index = {};
    var cursor = startKey;
    for (var i = 0; i < count; i++) {
      var b = {
        key: cursor, label: K.monthName(+cursor.slice(5, 7)).slice(0, 3) + ' ' + cursor.slice(2, 4),
        batches: 0, units: 0, value: 0
      };
      buckets.push(b);
      index[cursor] = b;
      cursor = K.monthKey(K.addMonths(cursor + '-01', 1));
    }
    rows.forEach(function (r) {
      if (!r.expiry) return;
      var b = index[K.monthKey(r.expiry)];
      if (!b) return;
      b.batches++;
      b.units += K.num(r.quantity);
      b.value += r.stockValue;
    });
    return buckets;
  }

  function emptyMini(title, sub) {
    return '<div class="empty" style="padding:34px 16px"><div class="empty-ico">' + UI.icon('calendar', 'icon-lg') + '</div>' +
      '<h4>' + esc(title) + '</h4><p>' + esc(sub) + '</p></div>';
  }

  function bindForecast() {
    document.querySelectorAll('#warnSeg button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.dataset.days === 'custom') {
          state.forecast.warn = state.forecast.warn || state.settings.warningDays;
          $('customWarn').value = state.forecast.warn;
          $('customWarnField').style.display = '';
          $('customWarn').focus();
          renderForecast();
        } else {
          state.forecast.warn = null;
          state.settings.warningDays = +btn.dataset.days;
          S.saveSettings({ warningDays: +btn.dataset.days });
          $('customWarnField').style.display = 'none';
          loadAll(false);
        }
      });
    });
    $('customWarn').addEventListener('change', function () {
      var v = K.clamp(K.num(this.value, state.settings.warningDays), 1, 730);
      this.value = v;
      state.forecast.warn = v;
      renderForecast();
    });
    $('horizonSelect').addEventListener('change', function () {
      state.forecast.horizon = +this.value;
      state.forecast.page = 1;
      renderForecast();
    });
    $('forecastMonth').addEventListener('change', function () {
      state.forecast.month = this.value;
      state.forecast.page = 1;
      renderForecast();
    });
    $('forecastFrom').addEventListener('change', function () { state.forecast.from = this.value; state.forecast.page = 1; renderForecast(); });
    $('forecastTo').addEventListener('change', function () { state.forecast.to = this.value; state.forecast.page = 1; renderForecast(); });
    $('forecastOnlyReturnable').addEventListener('change', function () { state.forecast.onlyReturnable = this.checked; state.forecast.page = 1; renderForecast(); });
    $('forecastClearBtn').addEventListener('click', function () {
      state.forecast.month = ''; state.forecast.from = ''; state.forecast.to = '';
      state.forecast.bucket = 'all'; state.forecast.onlyReturnable = false;
      state.forecast.warn = null; state.forecast.horizon = 365;
      $('forecastFrom').value = ''; $('forecastTo').value = ''; $('forecastMonth').value = '';
      $('forecastOnlyReturnable').checked = false;
      state.forecast.page = 1;
      renderForecast();
    });
    document.querySelectorAll('[data-bucket]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.forecast.bucket = btn.dataset.bucket;
        state.forecast.page = 1;
        document.querySelectorAll('[data-bucket]').forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
        renderForecast();
      });
    });
    $('forecastExportBtn').addEventListener('click', function () {
      if (!(state.forecastList || []).length) { UI.toast('Nothing to export', { type: 'warning' }); return; }
      openExport({ rows: state.forecastList, title: 'Expiry forecast & return plan', slug: 'expiry-forecast', prefix: 'Expiry Forecast', format: 'xlsx' });
    });
    $('forecastPrintBtn').addEventListener('click', function () {
      if (!(state.forecastList || []).length) { UI.toast('Nothing to print', { type: 'warning' }); return; }
      openExport({ rows: state.forecastList, title: 'Expiry forecast & return plan', slug: 'expiry-forecast', prefix: 'Expiry Forecast', format: 'print' });
    });
  }

  /* ================================================================ *
   * Companies
   * ================================================================ */
  function companyRows() {
    var rows = K.companyReport(state.records, {
      today: today(), policies: state.policies,
      warningDays: state.settings.warningDays, horizonDays: state.settings.horizonDays
    });
    var q = K.norm(state.companies.q);
    if (q) rows = rows.filter(function (r) { return K.norm(r.company).indexOf(q) !== -1; });
    if (state.companies.onlyReturnable) rows = rows.filter(function (r) { return r.returnableBatches > 0; });
    var sortKey = state.companies.sort.key, dir = state.companies.sort.dir;
    rows.sort(function (a, b) {
      var av = sortKey === 'company' ? K.norm(a.company) : K.num(a[sortKey]);
      var bv = sortKey === 'company' ? K.norm(b.company) : K.num(b[sortKey]);
      if (av < bv) return dir === 'asc' ? -1 : 1;
      if (av > bv) return dir === 'asc' ? 1 : -1;
      return 0;
    });
    return rows;
  }

  function renderCompanies() {
    var rows = companyRows();
    $('companiesBody').innerHTML = rows.length ? rows.map(function (r) {
      var policy = r.policy || state.settings.defaultPolicy;
      return '<tr>' +
        '<td data-label="Company"><div class="strong">' + esc(r.company) + '</div><div class="sub">' + K.fmtQty(r.units) + ' units</div></td>' +
        '<td class="num" data-label="Batches">' + r.batches + '</td>' +
        '<td class="num" data-label="Units">' + K.fmtQty(r.units) + '</td>' +
        '<td class="num" data-label="Stock value">' + K.money(r.value, { decimals: 0 }) + '</td>' +
        '<td class="num" data-label="Expired">' + (r.expiredBatches ? '<span class="text-danger">' + K.money(r.expiredValue, { decimals: 0 }) + '</span><div class="sub">' + r.expiredBatches + ' batch' + (r.expiredBatches === 1 ? '' : 'es') + '</div>' : '—') + '</td>' +
        '<td class="num" data-label="Expiring">' + (r.expiringBatches ? K.money(r.expiringValue, { decimals: 0 }) + '<div class="sub">' + r.expiringBatches + ' batch' + (r.expiringBatches === 1 ? '' : 'es') + '</div>' : '—') + '</td>' +
        '<td class="num" data-label="Returnable"><span class="strong">' + K.money(r.returnableValue, { decimals: 0 }) + '</span><div class="sub">' + K.fmtQty(r.returnableUnits) + ' units</div></td>' +
        '<td data-label="Policy"><span class="badge badge-outline">' + policy.windowDays + ' d</span>' + (policy.allowExpired ? ' <span class="badge badge-info">expired OK</span>' : '') + '</td>' +
        '<td class="cell-actions">' +
        '<button class="btn btn-sm btn-outline" data-filter-company="' + esc(r.company) + '">Batches</button>' +
        '<button class="btn btn-sm btn-icon btn-ghost" data-print-company="' + esc(r.company) + '" title="Print return list">' + UI.icon('printer', 'icon-sm') + '</button>' +
        '</td></tr>';
    }).join('') : '<tr><td colspan="9">' + emptyMini('No companies found', 'Import stock or clear the search.') + '</td></tr>';

    $('companiesBody').querySelectorAll('[data-filter-company]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.filters.company = btn.dataset.filterCompany;
        state.filters.status = 'all';
        $('companyFilter').value = btn.dataset.filterCompany;
        $('statusFilter').value = 'all';
        state.page = 1;
        switchTab('expired');
      });
    });
    $('companiesBody').querySelectorAll('[data-print-company]').forEach(function (btn) {
      btn.addEventListener('click', function () { printCompanyList(btn.dataset.printCompany); });
    });
    document.querySelectorAll('#companiesTable th.sortable').forEach(function (th) {
      th.addEventListener('click', function () {
        var key = th.dataset.sort;
        if (state.companies.sort.key === key) state.companies.sort.dir = state.companies.sort.dir === 'asc' ? 'desc' : 'asc';
        else state.companies.sort = { key: key, dir: key === 'company' ? 'asc' : 'desc' };
        renderCompanies();
      });
    });
  }

  function bindCompanies() {
    $('companySearch').addEventListener('input', UI.debounce(function () {
      state.companies.q = $('companySearch').value.trim();
      renderCompanies();
    }, 160));
    $('companiesReturnableOnly').addEventListener('change', function () {
      state.companies.onlyReturnable = this.checked;
      renderCompanies();
    });
    $('companiesExportBtn').addEventListener('click', function () {
      var rows = companyRows();
      if (!rows.length) { UI.toast('Nothing to export', { type: 'warning' }); return; }
      var columns = companyColumns();
      UI.exportXLSX({
        filename: 'company-expiry-summary-' + UI.stamp(),
        sheetName: 'Companies',
        title: 'Company-wise expiry & return summary',
        subtitle: rows.length + ' companies',
        columns: columns,
        rows: rows,
        totals: {
          batches: rows.reduce(function (n, r) { return n + r.batches; }, 0),
          units: rows.reduce(function (n, r) { return n + r.units; }, 0),
          value: rows.reduce(function (n, r) { return n + r.value; }, 0),
          expiredValue: rows.reduce(function (n, r) { return n + r.expiredValue; }, 0),
          returnableUnits: rows.reduce(function (n, r) { return n + r.returnableUnits; }, 0),
          returnableValue: rows.reduce(function (n, r) { return n + r.returnableValue; }, 0)
        }
      });
      UI.toast('Company report exported', { type: 'success', message: rows.length + ' companies' });
    });
  }

  function companyColumns() {
    return [
      { key: 'company', label: 'Company', width: 32 },
      { key: 'batches', label: 'Batches', width: 10, type: 'number', align: 'right' },
      { key: 'units', label: 'Units', width: 10, type: 'number', align: 'right' },
      { key: 'value', label: 'Stock value', width: 14, type: 'number', align: 'right', value: function (r) { return round2(r.value); } },
      { key: 'expiredBatches', label: 'Expired batches', width: 12, type: 'number', align: 'right' },
      { key: 'expiredValue', label: 'Expired value', width: 14, type: 'number', align: 'right', value: function (r) { return round2(r.expiredValue); } },
      { key: 'expiringBatches', label: 'Expiring batches', width: 12, type: 'number', align: 'right' },
      { key: 'expiringValue', label: 'Expiring value', width: 14, type: 'number', align: 'right', value: function (r) { return round2(r.expiringValue); } },
      { key: 'returnableBatches', label: 'Returnable batches', width: 12, type: 'number', align: 'right' },
      { key: 'returnableUnits', label: 'Returnable qty', width: 12, type: 'number', align: 'right' },
      { key: 'returnableValue', label: 'Est. return value', width: 14, type: 'number', align: 'right', value: function (r) { return round2(r.returnableValue); } },
      { key: 'policyWindow', label: 'Policy window (days)', width: 12, type: 'number', align: 'right', value: function (r) { return (r.policy || state.settings.defaultPolicy).windowDays; } }
    ];
  }

  /* ================================================================ *
   * Returns register
   * ================================================================ */
  function returnsFiltered() {
    var f = state.returnsQuery;
    var q = K.norm(f.q);
    return state.returns.filter(function (r) {
      if (f.kind && r.kind !== f.kind) return false;
      if (f.status && r.status !== f.status) return false;
      if (f.company && K.normKey(r.company) !== K.normKey(f.company)) return false;
      if (f.from && (r.date || '') < f.from) return false;
      if (f.to && (r.date || '') > f.to) return false;
      if (q) {
        var hay = K.norm([r.name, r.batch, r.company, r.reference, r.note, r.supplier].join(' '));
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function renderReturns() {
    var rs = S.returnsSummary(state.returns);
    $('returnsKpis').innerHTML = [
      kpiMini('undo', 'Return records', String(rs.count), rs.thisMonth + ' this month'),
      kpiMini('clock', 'Pending value', K.money(rs.pendingValue, { decimals: 0 }), rs.pending + ' awaiting'),
      kpiMini('check-circle', 'Accepted / credited', K.money(rs.acceptedValue, { decimals: 0 }), rs.accepted + ' records'),
      kpiMini('trash', 'Written off', K.money(rs.writtenOffValue, { decimals: 0 }), rs.writtenOff + ' records')
    ].join('');

    var list = returnsFiltered();
    list.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')); });
    var total = list.length;
    var pages = Math.max(1, Math.ceil(total / state.returnsQuery.pageSize));
    if (state.returnsQuery.page > pages) state.returnsQuery.page = pages;
    var start = (state.returnsQuery.page - 1) * state.returnsQuery.pageSize;
    var rows = list.slice(start, start + state.returnsQuery.pageSize);

    $('returnsBody').innerHTML = rows.length ? rows.map(function (r) {
      var kind = r.kind === 'writeoff' ? '<span class="badge badge-neutral">Write-off</span>' : '<span class="badge badge-info">Return</span>';
      var statuses = ['pending', 'sent', 'accepted', 'credited', 'rejected', 'written-off'];
      return '<tr>' +
        '<td data-label="Date" class="mono">' + esc(r.date || '—') + '</td>' +
        '<td data-label="Company"><div style="font-weight:600">' + esc(r.company || '—') + '</div><div class="sub">' + kind + '</div></td>' +
        '<td class="cell-name" data-label="Medicine"><div class="cell-main"><span class="name">' + esc(r.name) + '</span><div class="sub">' + esc(r.reference || '—') + '</div></div></td>' +
        '<td class="mono" data-label="Batch">' + esc(r.batch || '—') + '</td>' +
        '<td data-label="Expiry">' + esc(r.expiry ? K.fmtDate(r.expiry, 'short') : '—') + '</td>' +
        '<td class="num" data-label="Qty">' + K.fmtQty(r.quantity) + '</td>' +
        '<td class="num" data-label="Value">' + K.money(r.value) + '</td>' +
        '<td data-label="Status"><select class="select" data-status="' + esc(r.id) + '" style="min-height:30px;padding:4px 26px 4px 8px;font-size:12px;width:auto">' +
        statuses.map(function (s) { return '<option value="' + s + '"' + (r.status === s ? ' selected' : '') + '>' + labelStatus(s) + '</option>'; }).join('') +
        '</select></td>' +
        '<td data-label="Reference">' + esc(r.reference || '—') + '</td>' +
        '<td class="cell-actions"><button class="btn btn-sm btn-icon btn-ghost" data-del-return="' + esc(r.id) + '" title="Delete record">' + UI.icon('trash', 'icon-sm') + '</button></td>' +
        '</tr>';
    }).join('') : '<tr><td colspan="10">' + emptyMini('No returns recorded yet', 'Record a return from the Expired stock tab and it will appear here.') + '</td></tr>';

    $('returnsBody').querySelectorAll('[data-status]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        S.updateReturn(sel.dataset.status, { status: sel.value });
        state.returns = S.loadReturns();
        renderReturns();
        UI.toast('Status updated', { type: 'success', message: labelStatus(sel.value) });
      });
    });
    $('returnsBody').querySelectorAll('[data-del-return]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.dataset.delReturn;
        UI.confirm({
          title: 'Delete this return record?', danger: true, confirmLabel: 'Delete',
          message: 'The register entry will be removed. Stock already deducted is not restored automatically.'
        }).then(function (ok) {
          if (!ok) return;
          S.deleteReturn(id);
          state.returns = S.loadReturns();
          renderReturns();
          renderTabs();
          UI.toast('Record deleted', { type: 'success' });
        });
      });
    });
    $('returnsPager').innerHTML = pagerHTML(state.returnsQuery.page, pages, total, state.returnsQuery.pageSize, 'returns');
    bindPager($('returnsPager'), 'returns');
  }

  function kpiMini(icon, label, value, foot) {
    return '<div class="kpi"><div class="kpi-top"><span class="kpi-ico i-info">' + UI.icon(icon, 'icon-sm') + '</span>' +
      '<span class="kpi-label">' + esc(label) + '</span></div><div class="kpi-value" style="font-size:1.2rem">' + value + '</div>' +
      '<div class="kpi-foot">' + esc(foot) + '</div></div>';
  }

  function labelStatus(s) {
    return { pending: 'Pending', sent: 'Sent', accepted: 'Accepted', credited: 'Credited', rejected: 'Rejected', 'written-off': 'Written off' }[s] || s;
  }

  function bindReturns() {
    ['returnsSearch', 'returnsKind', 'returnsStatus', 'returnsCompany', 'returnsFrom', 'returnsTo'].forEach(function (id) {
      var el = $(id);
      var key = id === 'returnsSearch' ? 'q' : id.replace('returns', '').toLowerCase();
      var handler = function () {
        state.returnsQuery[key] = el.value;
        state.returnsQuery.page = 1;
        renderReturns();
      };
      if (id === 'returnsSearch') el.addEventListener('input', UI.debounce(handler, 180));
      else el.addEventListener('change', handler);
    });
    $('returnsExportBtn').addEventListener('click', function () {
      var rows = returnsFiltered();
      if (!rows.length) { UI.toast('Nothing to export', { type: 'warning' }); return; }
      UI.exportXLSX({
        filename: 'returns-register-' + UI.stamp(), sheetName: 'Returns',
        title: 'Returns register', subtitle: rows.length + ' records',
        columns: returnsColumns(), rows: rows,
        totals: { quantity: rows.reduce(function (n, r) { return n + K.num(r.quantity); }, 0), value: rows.reduce(function (n, r) { return n + K.num(r.value); }, 0) }
      });
      UI.toast('Returns register exported', { type: 'success' });
    });
    $('returnsPrintBtn').addEventListener('click', function () {
      printReturns(returnsFiltered());
    });
  }

  function returnsColumns() {
    return [
      { key: 'date', label: 'Date', width: 12 },
      { key: 'kind', label: 'Type', width: 10, value: function (r) { return r.kind === 'writeoff' ? 'Write-off' : 'Return'; } },
      { key: 'company', label: 'Company', width: 24 },
      { key: 'supplier', label: 'Supplier', width: 20 },
      { key: 'name', label: 'Medicine', width: 26 },
      { key: 'batch', label: 'Batch', width: 12 },
      { key: 'expiry', label: 'Expiry', width: 12, value: function (r) { return K.fmtDate(r.expiry, 'short'); } },
      { key: 'quantity', label: 'Qty', width: 8, type: 'number', align: 'right' },
      { key: 'unitCost', label: 'Unit cost', width: 10, type: 'number', align: 'right', value: function (r) { return round2(r.unitCost); } },
      { key: 'value', label: 'Value', width: 12, type: 'number', align: 'right', value: function (r) { return round2(r.value); } },
      { key: 'status', label: 'Status', width: 12, value: function (r) { return labelStatus(r.status); } },
      { key: 'reference', label: 'Reference', width: 18 },
      { key: 'note', label: 'Note', width: 24 }
    ];
  }

  /* ================================================================ *
   * Return / write-off dialogs
   * ================================================================ */
  function openReturn(record, opts) {
    opts = opts || {};
    state.currentRecord = record;
    var el = record.eligibility;
    var policy = record.policy;
    $('returnTitle').textContent = opts.bulk ? 'Record bulk return' : 'Record company return';
    $('returnSubtitle').textContent = record.name + (record.batch ? ' · batch ' + record.batch : '') + (record.expiry ? ' · exp ' + K.fmtDate(record.expiry, 'short') : '');
    $('returnSummary').innerHTML =
      '<div class="row" style="justify-content:space-between;align-items:flex-start">' +
      '<div><div style="font-weight:750;color:var(--navy)">' + esc(record.name) + '</div>' +
      '<div class="muted" style="font-size:12.5px">' + esc(record.company || 'No company') + (record.supplier ? ' · ' + esc(record.supplier) : '') + '</div></div>' +
      '<div style="text-align:right"><div class="muted" style="font-size:11px">Stock on hand</div><div style="font-weight:800;font-size:18px;color:var(--navy)">' + K.fmtQty(record.quantity) + '</div></div></div>' +
      '<div class="divider" style="margin:10px 0"></div>' +
      '<div class="row" style="gap:18px;font-size:12.5px">' +
      '<span class="muted">Expiry <strong style="color:var(--navy)">' + (record.expiry ? K.fmtDate(record.expiry) : '—') + '</strong></span>' +
      '<span class="muted">Policy window <strong style="color:var(--navy)">' + policy.windowDays + ' d</strong></span>' +
      '<span class="muted">Returnable <strong style="color:' + (el.eligible ? 'var(--success)' : 'var(--warning)') + '">' + (el.eligible ? K.fmtQty(el.qty) + ' units' : 'Not yet') + '</strong></span>' +
      '</div>' +
      (el.eligible ? '' : '<div class="callout ' + (el.code === 'expired-not-accepted' ? 'callout-danger' : 'callout-warning') + '" style="margin-top:10px"><svg class="icon"><use href="#i-info"></use></svg><div>' + esc(el.reason) + '</div></div>');
    $('returnQty').max = record.quantity;
    $('returnQty').value = el.eligible && el.qty > 0 ? el.qty : K.num(record.quantity);
    $('returnDate').value = today();
    $('returnStatus').value = 'pending';
    $('returnRef').value = '';
    $('returnNote').value = '';
    $('returnDeduct').checked = true;
    $('returnWarning').classList.add('hidden');
    updateReturnValue();
    UI.openModal($('returnModal'));
  }

  function returnValueFor(record, qty) {
    var p = record.policy;
    return round2(K.num(qty) * K.num(record.unitCost) * (p.creditPct / 100) * (1 - p.restockFeePct / 100));
  }

  function updateReturnValue() {
    var rec = state.currentRecord;
    if (!rec) return;
    var qty = K.num($('returnQty').value, 0);
    var value = returnValueFor(rec, qty);
    $('returnValuePreview').innerHTML = '<span class="muted">Estimated value</span> <strong style="color:var(--navy);font-size:15px">' + K.money(value) + '</strong>';
    var warn = $('returnWarning');
    if (qty > K.num(rec.quantity)) {
      warn.classList.remove('hidden');
      warn.querySelector('div').textContent = 'Quantity exceeds stock on hand (' + K.fmtQty(rec.quantity) + '). Reduce it to continue.';
    } else if (rec.eligibility.eligible && qty > rec.eligibility.qty) {
      warn.classList.remove('hidden');
      warn.querySelector('div').textContent = 'This is more than the company policy allows (' + K.fmtQty(rec.eligibility.qty) + ' units). You will be asked to confirm.';
    } else {
      warn.classList.add('hidden');
    }
  }

  function bindReturnDialogs() {
    $('returnQty').addEventListener('input', updateReturnValue);
    $('returnSave').addEventListener('click', function () {
      var rec = state.currentRecord;
      if (!rec) return;
      var qty = K.num($('returnQty').value, 0);
      if (!(qty > 0)) { UI.toast('Enter a quantity greater than zero', { type: 'error' }); $('returnQty').focus(); return; }
      if (qty > K.num(rec.quantity) + 0.0001) { UI.toast('Quantity exceeds stock on hand', { type: 'error' }); return; }
      var proceed = function () {
        var deduct = $('returnDeduct').checked;
        var value = returnValueFor(rec, qty);
        var row = S.addReturn({
          kind: 'return', date: $('returnDate').value || today(),
          company: rec.company, supplier: rec.supplier, name: rec.name,
          batch: rec.batch, expiry: rec.expiry, quantity: qty,
          unitCost: rec.unitCost, value: value, status: $('returnStatus').value,
          reference: $('returnRef').value.trim(), note: $('returnNote').value.trim(),
          sourceTracker: rec.primarySource || rec.source, sourceId: rec.primaryId != null ? rec.primaryId : rec.sourceId,
          stockAdjusted: deduct, policy: rec.policy
        });
        var warn = '';
        if (deduct) {
          var res = S.adjustStock(rec, -qty, 'Return to company', row.reference || row.id);
          if (!res.ok) warn = res.message;
        }
        UI.closeModal($('returnModal'));
        loadAll(false);
        if (warn) UI.toast('Return saved, but stock was not changed', { type: 'warning', message: warn });
        else UI.toast('Return recorded', { type: 'success', message: K.fmtQty(qty) + ' units · ' + K.money(value) + (deduct ? ' · stock updated' : '') });
      };
      if (qty > rec.eligibility.qty + 0.0001 && rec.eligibility.eligible) {
        UI.confirm({
          title: 'Above the company return limit',
          message: 'The policy for ' + (rec.company || 'this company') + ' allows ' + K.fmtQty(rec.eligibility.qty) + ' units. Record ' + K.fmtQty(qty) + ' anyway?',
          confirmLabel: 'Record anyway'
        }).then(function (ok) { if (ok) proceed(); });
      } else {
        proceed();
      }
    });

    $('writeoffQty').addEventListener('input', updateWriteoffValue);
    $('writeoffSave').addEventListener('click', function () {
      var rec = state.currentRecord;
      if (!rec) return;
      var qty = K.num($('writeoffQty').value, 0);
      if (!(qty > 0)) { UI.toast('Enter a quantity greater than zero', { type: 'error' }); return; }
      if (qty > K.num(rec.quantity) + 0.0001) { UI.toast('Quantity exceeds stock on hand', { type: 'error' }); return; }
      var deduct = $('writeoffDeduct').checked;
      var value = round2(qty * K.num(rec.unitCost));
      var row = S.addReturn({
        kind: 'writeoff', date: $('writeoffDate').value || today(),
        company: rec.company, supplier: rec.supplier, name: rec.name,
        batch: rec.batch, expiry: rec.expiry, quantity: qty,
        unitCost: rec.unitCost, value: value, status: 'written-off',
        reference: '', note: $('writeoffReason').value + ($('writeoffNote').value ? ' — ' + $('writeoffNote').value : ''),
        sourceTracker: rec.primarySource || rec.source, sourceId: rec.primaryId != null ? rec.primaryId : rec.sourceId,
        stockAdjusted: deduct, policy: rec.policy
      });
      var warn = '';
      if (deduct) {
        var res = S.adjustStock(rec, -qty, 'Write-off: ' + $('writeoffReason').value, row.note);
        if (!res.ok) warn = res.message;
      }
      UI.closeModal($('writeoffModal'));
      loadAll(false);
      if (warn) UI.toast('Write-off saved, but stock was not changed', { type: 'warning', message: warn });
      else UI.toast('Stock written off', { type: 'success', message: K.fmtQty(qty) + ' units · ' + K.money(value) });
    });

    $('detailsReturnBtn').addEventListener('click', function () {
      var rec = state.currentRecord;
      UI.closeModal($('detailsModal'));
      if (rec) openReturn(rec);
    });
  }

  function openWriteoff(record) {
    state.currentRecord = record;
    $('writeoffSubtitle').textContent = record.name + (record.batch ? ' · batch ' + record.batch : '');
    $('writeoffSummary').innerHTML =
      '<div class="row" style="justify-content:space-between">' +
      '<div><div style="font-weight:750;color:var(--navy)">' + esc(record.name) + '</div>' +
      '<div class="muted" style="font-size:12.5px">' + esc(record.company || '') + (record.expiry ? ' · exp ' + K.fmtDate(record.expiry, 'short') : '') + '</div></div>' +
      '<div style="text-align:right"><div class="muted" style="font-size:11px">In stock</div><div style="font-weight:800;font-size:18px">' + K.fmtQty(record.quantity) + '</div></div></div>';
    $('writeoffQty').value = K.num(record.quantity);
    $('writeoffQty').max = record.quantity;
    $('writeoffDate').value = today();
    $('writeoffReason').selectedIndex = record.bucket === 'expired' ? 0 : 1;
    $('writeoffNote').value = '';
    $('writeoffDeduct').checked = true;
    updateWriteoffValue();
    UI.openModal($('writeoffModal'));
  }

  function updateWriteoffValue() {
    var rec = state.currentRecord;
    if (!rec) return;
    var qty = K.num($('writeoffQty').value, 0);
    $('writeoffValuePreview').innerHTML = '<span class="muted">Loss value</span> <strong style="color:var(--danger);font-size:15px">' + K.money(round2(qty * K.num(rec.unitCost))) + '</strong>';
  }

  function openDetails(record) {
    state.currentRecord = record;
    var el = record.eligibility;
    var p = record.policy;
    var history = state.returns.filter(function (r) {
      return K.norm(r.name) === K.norm(record.name) && K.norm(r.batch) === K.norm(record.batch);
    });
    $('detailsTitle').textContent = record.name;
    $('detailsSubtitle').textContent = [record.brand, record.company, record.supplier].filter(Boolean).join(' · ') || 'Batch details';
    var rows = [
      ['Batch', record.batch || '—'],
      ['Expiry', record.expiry ? K.fmtDate(record.expiry) + ' (' + (record.days < 0 ? Math.abs(record.days) + ' days ago' : record.days + ' days left') + ')' : 'No expiry date'],
      ['Quantity', K.fmtQty(record.quantity)],
      ['Purchase price', K.money(record.unitCost, { decimals: 2 })],
      ['Stock value', K.money(record.stockValue)],
      ['Retail price', record.retail ? K.money(record.retail) : '—'],
      ['Packing', record.packing || '—'],
      ['Reorder level', record.reorderLevel != null ? record.reorderLevel : '—'],
      ['Source', record.tracker ? record.tracker.label : record.source],
      ['Status', record.statusLabel]
    ];
    $('detailsBody').innerHTML =
      '<div class="split" style="grid-template-columns:1fr 1fr">' +
      '<div><h4 style="font-size:12px;color:var(--text-soft);text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px">Batch</h4>' +
      rows.map(function (r) {
        return '<div class="stat-row"><span class="lbl">' + esc(r[0]) + '</span><span class="val">' + esc(r[1]) + '</span></div>';
      }).join('') + '</div>' +
      '<div><h4 style="font-size:12px;color:var(--text-soft);text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px">Return policy</h4>' +
      '<div class="stat-row"><span class="lbl">Company window</span><span class="val">' + p.windowDays + ' days</span></div>' +
      '<div class="stat-row"><span class="lbl">Credit</span><span class="val">' + p.creditPct + '%</span></div>' +
      '<div class="stat-row"><span class="lbl">Max returnable</span><span class="val">' + p.maxPct + '%</span></div>' +
      '<div class="stat-row"><span class="lbl">Accepts expired</span><span class="val">' + (p.allowExpired ? 'Yes' : 'No') + '</span></div>' +
      '<div class="callout ' + (el.eligible ? 'callout-success' : 'callout-warning') + '" style="margin-top:10px"><svg class="icon"><use href="#i-info"></use></svg><div>' +
      (el.eligible ? '<strong>Returnable now:</strong> ' + K.fmtQty(el.qty) + ' units · ' + K.money(el.value) : esc(el.reason)) + '</div></div>' +
      '</div></div>' +
      '<div class="divider" style="margin:16px 0"></div>' +
      '<h4 style="font-size:12px;color:var(--text-soft);text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px">Return history</h4>' +
      (history.length ? '<div class="table-wrap"><table class="grid"><thead><tr><th>Date</th><th class="num">Qty</th><th class="num">Value</th><th>Status</th><th>Reference</th></tr></thead><tbody>' +
        history.map(function (h) {
          return '<tr><td>' + esc(h.date) + '</td><td class="num">' + K.fmtQty(h.quantity) + '</td><td class="num">' + K.money(h.value) + '</td><td>' + esc(labelStatus(h.status)) + '</td><td>' + esc(h.reference || '—') + '</td></tr>';
        }).join('') + '</tbody></table></div>'
        : '<div class="muted" style="font-size:12.5px">No returns recorded for this batch yet.</div>');
    $('detailsReturnBtn').style.display = el.eligible || record.bucket === 'expired' ? '' : 'none';
    UI.openModal($('detailsModal'));
  }

  function bulkReturn() {
    var selected = Array.from(state.selected).map(function (k) { return state.byKey[k]; }).filter(Boolean);
    if (!selected.length) return;
    var eligible = selected.filter(function (r) { return r.eligibility.eligible && r.eligibility.qty > 0; });
    if (!eligible.length) {
      UI.toast('None of the selected batches are returnable yet', { type: 'warning', message: 'Check the company return window or record a write-off instead.' });
      return;
    }
    var totalQty = eligible.reduce(function (n, r) { return n + r.eligibility.qty; }, 0);
    var totalValue = eligible.reduce(function (n, r) { return n + r.eligibility.value; }, 0);
    var companies = Array.from(new Set(eligible.map(function (r) { return r.company || 'Unknown'; })));
    var skipped = selected.length - eligible.length;
    UI.confirm({
      title: 'Record ' + eligible.length + ' return' + (eligible.length === 1 ? '' : 's') + '?',
      confirmLabel: 'Record returns',
      html: '<div style="text-align:left">' +
        '<div class="stat-row"><span class="lbl">Batches</span><span class="val">' + eligible.length + '</span></div>' +
        '<div class="stat-row"><span class="lbl">Units</span><span class="val">' + K.fmtQty(totalQty) + '</span></div>' +
        '<div class="stat-row"><span class="lbl">Estimated value</span><span class="val">' + K.money(totalValue) + '</span></div>' +
        '<div class="stat-row"><span class="lbl">Companies</span><span class="val">' + esc(companies.slice(0, 3).join(', ')) + (companies.length > 3 ? ' +' + (companies.length - 3) : '') + '</span></div>' +
        (skipped ? '<div class="callout callout-warning" style="margin-top:10px"><svg class="icon"><use href="#i-alert"></use></svg><div>' + skipped + ' selected batch(es) are outside their return window and will be skipped.</div></div>' : '') +
        '<p class="muted" style="margin-top:8px;font-size:12.5px">Each batch is recorded separately in the register and deducted from stock. Date: ' + K.fmtDate(today()) + '.</p>' +
        '</div>'
    }).then(function (ok) {
      if (!ok) return;
      var done = 0, failed = 0;
      eligible.forEach(function (r) {
        var value = r.eligibility.value;
        var row = S.addReturn({
          kind: 'return', date: today(), company: r.company, supplier: r.supplier,
          name: r.name, batch: r.batch, expiry: r.expiry,
          quantity: r.eligibility.qty, unitCost: r.unitCost, value: value,
          status: 'pending', reference: '', note: 'Bulk return',
          sourceTracker: r.primarySource || r.source, sourceId: r.primaryId != null ? r.primaryId : r.sourceId,
          stockAdjusted: true, policy: r.policy
        });
        var res = S.adjustStock(r, -r.eligibility.qty, 'Return to company', row.id);
        if (res.ok) done++; else failed++;
      });
      state.selected.clear();
      loadAll(false);
      UI.toast('Bulk return recorded', { type: failed ? 'warning' : 'success', message: done + ' batches updated' + (failed ? ' · ' + failed + ' stock update(s) failed' : '') });
    });
  }

  /* ================================================================ *
   * Import
   * ================================================================ */
  function bindImport() {
    $('importBtn').addEventListener('click', openImport);
    $('importDrop').addEventListener('click', function () { $('importFile').click(); });
    $('importChangeFile').addEventListener('click', function () { $('importFile').click(); });
    $('importFile').addEventListener('change', function () {
      if (this.files && this.files[0]) handleImportFile(this.files[0]);
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      $('importDrop').addEventListener(ev, function (e) { e.preventDefault(); this.style.borderColor = 'var(--sky)'; this.style.background = '#f0f9ff'; });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      $('importDrop').addEventListener(ev, function (e) { e.preventDefault(); this.style.borderColor = ''; this.style.background = ''; });
    });
    $('importDrop').addEventListener('drop', function (e) {
      var file = e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleImportFile(file);
    });
    $('importTarget').addEventListener('change', refreshImportPlan);
    $('importMode').addEventListener('change', refreshImportPlan);
    $('importConfirm').addEventListener('click', doImport);
  }

  function openImport() {
    state.import = { file: null, parsed: null, plan: null };
    $('importPreview').classList.add('hidden');
    $('importEmptyNote').classList.remove('hidden');
    $('importDrop').classList.remove('hidden');
    $('importFileBadge').textContent = '';
    $('importConfirm').disabled = true;
    $('importHint').textContent = '';
    $('importFile').value = '';
    UI.openModal($('importModal'));
  }

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Could not read the file')); };
      var ext = (file.name.split('.').pop() || '').toLowerCase();
      if (ext === 'json' || ext === 'csv' || ext === 'txt') {
        reader.onload = function () { resolve({ text: reader.result, ext: ext }); };
        reader.readAsText(file);
      } else {
        reader.onload = function () { resolve({ buffer: reader.result, ext: ext }); };
        reader.readAsArrayBuffer(file);
      }
    });
  }

  function handleImportFile(file) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { UI.toast('File is too large', { type: 'error', message: 'Maximum size is 20 MB.' }); return; }
    var ext = (file.name.split('.').pop() || '').toLowerCase();
    if (['xlsx', 'xls', 'csv', 'json'].indexOf(ext) === -1) {
      UI.toast('Unsupported file type', { type: 'error', message: 'Use .xlsx, .xls, .csv or .json' });
      return;
    }
    state.import = { file: file, parsed: null, plan: null };
    var sizeLabel = file.size < 1024 ? file.size + ' B' : (file.size / 1024).toFixed(file.size < 10240 ? 1 : 0) + ' KB';
    $('importFileBadge').textContent = file.name + ' · ' + sizeLabel;
    readFile(file).then(function (res) {
      var parsed = parseImportFile(res, file.name);
      state.import.parsed = parsed;
      $('importPreview').classList.remove('hidden');
      $('importEmptyNote').classList.add('hidden');
      $('importDrop').classList.add('hidden');
      renderImportPreview();
      refreshImportPlan();
    }).catch(function (err) {
      console.error(err);
      UI.toast('Could not read this file', { type: 'error', message: err.message || 'Check that the file is not corrupted.' });
    });
  }

  function parseImportFile(res, fileName) {
    var rows = [], sourceLabel = '';
    if (res.ext === 'json') {
      var data = JSON.parse(res.text);
      var items = Array.isArray(data) ? data : (data.medicines || data.items || data.records || data.rows);
      if (!Array.isArray(items) || !items.length) throw new Error('No records found in the JSON file');
      var keys = [];
      items.forEach(function (it) {
        if (!it || typeof it !== 'object') return;
        Object.keys(it).forEach(function (k) { if (keys.indexOf(k) === -1) keys.push(k); });
      });
      var nameKey = keys.find(function (k) { return /^(name|medicine|item|product)/i.test(k); });
      if (!nameKey) throw new Error('No medicine name field found in the JSON records');
      rows = [keys];
      items.forEach(function (it) {
        rows.push(keys.map(function (k) {
          var v = it[k];
          if (v && typeof v === 'object') return v instanceof Date ? v : JSON.stringify(v);
          return v;
        }));
      });
      sourceLabel = 'JSON';
    } else if (res.ext === 'csv' || res.ext === 'txt') {
      rows = K.parseCSV(res.text);
      sourceLabel = 'CSV';
    } else {
      if (typeof XLSX === 'undefined') throw new Error('The spreadsheet reader is unavailable. Refresh the page and try again.');
      var wb = XLSX.read(new Uint8Array(res.buffer), { type: 'array', cellDates: false, dense: false });
      if (!wb.SheetNames.length) throw new Error('The workbook has no sheets');
      var sheet = wb.Sheets[wb.SheetNames[0]];
      rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '', blankrows: false });
      sourceLabel = wb.SheetNames[0];
    }
    if (!rows.length) throw new Error('The file is empty');
    var head = K.findHeaderRow(rows);
    if (!head) throw new Error('Could not find a header row with a medicine name and expiry column');
    var body = rows.slice(head.index + 1);
    var parsed = K.normalizeImportRows(body, head.map, {
      rowOffset: head.index + 2,
      dayFirst: state.settings.dayFirst !== false,
      source: 'import'
    });
    parsed.headerLabels = head.map;
    parsed.sheet = sourceLabel;
    parsed.fileName = fileName;
    parsed.rowCount = body.length;
    return parsed;
  }

  function renderImportPreview() {
    var p = state.import.parsed;
    if (!p) return;
    var existing = S.loadRecords({ source: $('importTarget').value }).records;
    var mode = $('importMode').value;
    var plan = K.buildImportPlan(p.records, existing, mode);
    state.import.plan = plan;

    var dupCount = plan.skip.length;
    $('importStats').innerHTML = [
      kpiMini('file-spreadsheet', 'Rows read', String(p.rowCount), p.sheet),
      kpiMini('check-circle', 'Valid records', String(p.records.length), plural(p.warnings.length, 'warning')),
      kpiMini('plus', 'New batches', String(plan.create.length), 'will be added'),
      kpiMini('alert', 'Duplicates / errors', String(dupCount + p.errors.length), plural(p.errors.length, 'invalid row'))
    ].join('');

    var issues = [];
    if (p.errors.length) {
      issues.push('<div class="callout callout-danger"><svg class="icon"><use href="#i-alert"></use></svg><div><strong>' + plural(p.errors.length, 'row') + ' could not be imported</strong>' +
        '<ul style="margin:6px 0 0 16px;padding:0">' + p.errors.slice(0, 6).map(function (e) {
          return '<li>Row ' + e.row + ' · ' + esc(e.message) + '</li>';
        }).join('') + '</ul>' +
        (p.errors.length > 6 ? '<div class="muted" style="margin-top:4px">…and ' + (p.errors.length - 6) + ' more. Download the error report below.</div>' : '') +
        '<button class="btn btn-sm btn-outline" id="downloadErrors" style="margin-top:8px">' + UI.icon('download', 'icon-sm') + ' Error report (CSV)</button></div></div>');
    }
    if (p.warnings.length) {
      issues.push('<div class="callout callout-warning" style="margin-top:8px"><svg class="icon"><use href="#i-info"></use></svg><div><strong>' + plural(p.warnings.length, 'warning') + '</strong><div class="muted" style="margin-top:3px">' + esc(p.warnings.slice(0, 3).map(function (w) { return 'Row ' + w.row + ': ' + w.message; }).join(' · ')) + (p.warnings.length > 3 ? ' …' : '') + '</div></div></div>');
    }
    if (dupCount) {
      issues.push('<div class="callout callout-info" style="margin-top:8px"><svg class="icon"><use href="#i-check-circle"></use></svg><div><strong>' + plural(dupCount, 'duplicate') + ' detected</strong> — ' +
        (mode === 'skip' ? 'they will be skipped, so stock is not doubled.' : 'matching records will be updated with the imported quantity.') + '</div></div>');
    }
    if (plan.conflicts.length) {
      issues.push('<div class="callout callout-warning" style="margin-top:8px"><svg class="icon"><use href="#i-alert"></use></svg><div><strong>' + plan.conflicts.length + ' batch number(s) already exist with a different expiry</strong><div class="muted" style="margin-top:3px">' + esc(plan.conflicts.slice(0, 2).map(function (c) { return c.record.name + ' / ' + c.record.batch; }).join(', ')) + '. Check the file before importing.</div></div></div>');
    }
    $('importIssues').innerHTML = issues.join('');
    var dl = $('downloadErrors');
    if (dl) {
      dl.addEventListener('click', function () {
        var text = K.toCSV(p.errors, [{ key: 'row', label: 'Row' }, { key: 'field', label: 'Field' }, { key: 'message', label: 'Problem' }]);
        UI.download(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }), 'import-errors-' + UI.stamp() + '.csv');
      });
    }

    var resultByKey = {};
    plan.create.forEach(function (r) { resultByKey[r.key] = { label: 'New', cls: 'success' }; });
    plan.update.forEach(function (r) { resultByKey[r.key] = { label: 'Update', cls: 'info' }; });
    plan.skip.forEach(function (s) { resultByKey[s.record.key] = { label: 'Skipped', cls: 'neutral' }; });
    var preview = p.records.slice(0, 60).map(function (r) {
      var res = resultByKey[r.key] || { label: 'New', cls: 'success' };
      return '<tr>' +
        '<td class="mono">' + r.row + '</td>' +
        '<td><div class="strong">' + esc(r.name) + '</div><div class="sub">' + esc(r.brand || '') + '</div></td>' +
        '<td>' + esc(r.company || '—') + '</td>' +
        '<td>' + esc(r.supplier || '—') + '</td>' +
        '<td class="mono">' + esc(r.batch || '—') + '</td>' +
        '<td>' + (r.expiry ? K.fmtDate(r.expiry, 'short') : '<span class="text-warning">missing</span>') + '</td>' +
        '<td class="num">' + K.fmtQty(r.quantity) + '</td>' +
        '<td class="num">' + K.money(r.unitCost, { decimals: 2 }) + '</td>' +
        '<td><span class="badge badge-' + res.cls + '">' + res.label + '</span></td>' +
        '</tr>';
    }).join('');
    $('importPreviewBody').innerHTML = preview || '<tr><td colspan="9"><div class="empty" style="padding:24px">No valid rows to preview</div></td></tr>';

    var actionable = plan.create.length + plan.update.length;
    $('importConfirm').disabled = actionable === 0;
    $('importHint').textContent = actionable ? plural(actionable, 'record') + ' ready to import' : 'No new or updated records to import';
  }

  function refreshImportPlan() {
    if (!state.import.parsed) return;
    renderImportPreview();
  }

  function doImport() {
    var plan = state.import.plan;
    var file = state.import.file;
    if (!plan || !file) return;
    var target = $('importTarget').value;
    var btn = $('importConfirm');
    UI.buttonLoading(btn, true, 'Importing…');
    // Let the spinner paint before the synchronous storage work.
    setTimeout(function () {
      try {
        var res = S.importRecords(plan, { target: target, fileName: file.name });
        UI.closeModal($('importModal'));
        loadAll(false);
        UI.toast('Import complete', {
          type: 'success',
          message: res.created + ' added · ' + res.updated + ' updated · ' + (plan.skip.length) + ' duplicates skipped'
        });
      } catch (e) {
        console.error(e);
        UI.toast('Import failed', { type: 'error', message: String(e.message || e) });
      } finally {
        UI.buttonLoading(btn, false);
      }
    }, 40);
  }

  /* ================================================================ *
   * Export / print
   * ================================================================ */
  function round2(n) { return Math.round(K.num(n) * 100) / 100; }

  function plural(n, word) {
    if (n === 1) return n + ' ' + word;
    var w = word;
    if (/[^aeiou]y$/.test(w)) w = w.slice(0, -1) + 'ies';
    else if (/(s|x|z|ch|sh)$/.test(w)) w += 'es';
    else w += 's';
    return n + ' ' + w;
  }

  function reportColumns() {
    return [
      { key: 'name', label: 'Medicine', width: 30 },
      { key: 'brand', label: 'Brand', width: 14 },
      { key: 'company', label: 'Company', width: 24 },
      { key: 'supplier', label: 'Supplier', width: 20 },
      { key: 'batch', label: 'Batch', width: 12 },
      { key: 'expiry', label: 'Expiry', width: 12, value: function (r) { return r.expiry ? K.fmtDate(r.expiry, 'short') : '—'; } },
      { key: 'status', label: 'Status', width: 14, value: function (r) { return r.statusLabel; } },
      { key: 'quantity', label: 'Qty', width: 8, type: 'number', align: 'right' },
      { key: 'unitCost', label: 'Purchase price', width: 12, type: 'number', align: 'right', value: function (r) { return round2(r.unitCost); } },
      { key: 'value', label: 'Stock value', width: 12, type: 'number', align: 'right', value: function (r) { return round2(r.stockValue); } },
      { key: 'returnableQty', label: 'Returnable qty', width: 10, type: 'number', align: 'right', value: function (r) { return r.eligibility.eligible ? r.eligibility.qty : 0; } },
      { key: 'returnValue', label: 'Est. return value', width: 12, type: 'number', align: 'right', value: function (r) { return r.eligibility.eligible ? round2(r.eligibility.value) : 0; } }
    ];
  }

  function totalsFor(rows) {
    var t = { quantity: 0, value: 0, returnableQty: 0, returnValue: 0 };
    rows.forEach(function (r) {
      t.quantity += K.num(r.quantity);
      t.value += K.num(r.stockValue);
      if (r.eligibility.eligible) { t.returnableQty += r.eligibility.qty; t.returnValue += r.eligibility.value; }
    });
    t.value = round2(t.value);
    t.returnValue = round2(t.returnValue);
    return t;
  }

  function exportRows(rows, slug, title, forcedFormat) {
    if (!rows.length) { UI.toast('Nothing to export', { type: 'warning' }); return; }
    var fmt = forcedFormat || state.exportFormat;
    var cols = reportColumns();
    var totals = totalsFor(rows);
    var summary = heroSummary(rows);
    var byCompany = rows.some(function (r) { return r.company; }) && rows.length > 1;

    if (fmt === 'csv') {
      UI.exportCSV({ filename: intimationName(exportPrefix(), rows), title: title, columns: cols, rows: rows });
    } else if (fmt === 'jpeg') {
      if (rows.length > 500 && !arguments[4]) {
        var pages = Math.ceil(rows.length / 29);
        UI.confirm({
          title: 'Create a ' + pages + '-page JPEG?',
          confirmLabel: 'Create JPEG',
          message: 'This list needs about ' + pages + ' images (roughly ' + Math.ceil(pages * 0.9) + ' MB, zipped). For long lists Excel is faster to share. Filter by company or expiry month first for a smaller file.'
        }).then(function (ok) { if (ok) exportRows(rows, slug, title, 'jpeg', true); });
        return;
      }
      // A dedicated compact layout: nine columns that fit the page width, with
      // company and supplier merged so nothing is clipped.
      var jpegCols = imageColumns();
      UI.exportJPEG({
        exactName: intimationName(exportPrefix(), rows), title: title,
        subtitle: summary.line,
        summary: 'Total ' + rows.length + ' batches · ' + K.money(totals.value, { decimals: 0 }) + ' stock value · ' + K.money(totals.returnValue, { decimals: 0 }) + ' returnable',
        columns: jpegCols,
        rows: rows,
        footer: 'Kind Pharmacy — Expired Medicines & Returns'
      });
    } else if (fmt === 'pdf') {
      var pdfPages = UI.renderJPEGPages({
        title: title, subtitle: summary.line,
        summary: 'Total ' + rows.length + ' batches · ' + K.money(totals.value, { decimals: 0 }) + ' stock value · ' + K.money(totals.returnValue, { decimals: 0 }) + ' returnable',
        columns: imageColumns(), rows: rows, a4: true,
        footer: 'Kind Pharmacy — Expired Medicines & Returns'
      });
      UI.download(new Blob([UI.makePDF(pdfPages, { title: title })], { type: 'application/pdf' }), intimationName(exportPrefix(), rows) + '.pdf');
    } else if (fmt === 'print') {
      printRows(rows, { title: title, docTitle: intimationName(exportPrefix(), rows), grouped: byCompany });
    } else {
      if (byCompany && $('exportByCompany').checked) {
        var groups = K.groupBy(rows, function (r) { return r.company || 'Unknown company'; });
        var sheets = [];
        groups.forEach(function (list, company) {
          sheets.push({ name: company, title: title + ' — ' + company, subtitle: list.length + ' batches', columns: cols, rows: list, totals: totalsFor(list) });
        });
        sheets.push({ name: 'Summary', title: title + ' — all companies', subtitle: rows.length + ' batches', columns: companyColumns(), rows: K.companyReport(rows, { today: today(), policies: state.policies, warningDays: state.settings.warningDays, horizonDays: state.settings.horizonDays }) });
        UI.exportXLSXSheets({ filename: intimationName(exportPrefix() + ' by Company', rows), sheets: sheets });
      } else {
        UI.exportXLSX({
          filename: intimationName(exportPrefix(), rows), sheetName: 'Medicines',
          title: title, subtitle: summary.line,
          columns: cols, rows: rows, totals: totals
        });
      }
    }
    UI.toast('Export ready', { type: 'success', message: rows.length + ' records · ' + fmt.toUpperCase() });
  }

  /** Column layout shared by the JPEG and PDF pages (nine columns that fit the page width). */
  function imageColumns() {
    return [
        { label: 'Medicine', width: 310, value: function (r) { return r.name + (r.brand ? ' (' + r.brand + ')' : ''); } },
        { label: 'Company / supplier', width: 280, value: function (r) { return [r.company, r.supplier].filter(Boolean).join(' / ') || '—'; } },
        { label: 'Batch', width: 100, value: function (r) { return r.batch || '—'; } },
        { label: 'Expiry', width: 120, value: function (r) { return r.expiry ? K.fmtDate(r.expiry, 'short') : '—'; } },
        { label: 'Qty', width: 60, align: 'right', value: function (r) { return K.fmtQty(r.quantity); } },
        { label: 'Purchase', width: 100, align: 'right', value: function (r) { return K.money(r.unitCost, { decimals: 2 }); } },
        { label: 'Stock value', width: 110, align: 'right', value: function (r) { return K.money(r.stockValue, { decimals: 0 }); } },
        { label: 'Returnable', width: 100, align: 'right', value: function (r) { return r.eligibility.eligible ? K.fmtQty(r.eligibility.qty) : '—'; } },
        { label: 'Est. return', width: 120, align: 'right', value: function (r) { return r.eligibility.eligible ? K.money(r.eligibility.value, { decimals: 0 }) : '—'; } }
    ];
  }

  function heroSummary(rows) {
    var t = totalsFor(rows);
    return {
      line: rows.length + ' batches · ' + K.fmtQty(t.quantity) + ' units · ' + K.money(t.value, { decimals: 0 })
    };
  }

  function bindExport() {
    $('exportBtn').addEventListener('click', function () { openExport(); });
    $('printBtn').addEventListener('click', function () {
      if (!state.records.length) { UI.toast('Nothing to print', { type: 'warning' }); return; }
      // Opens the same window as Export (in Print mode) so the per-supplier option is available.
      openExport({ format: 'print' });
    });
    document.querySelectorAll('#formatPicker button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.exportFormat = btn.dataset.format;
        document.querySelectorAll('#formatPicker button').forEach(function (b) {
          b.classList.toggle('btn-primary', b === btn);
          b.classList.toggle('btn-outline', b !== btn);
        });
        $('exportConfirm').innerHTML = UI.icon(btn.dataset.format === 'print' ? 'printer' : 'download') + ' ' + (btn.dataset.format === 'print' ? 'Print' : 'Export');
        refreshSupplierSplit();
      });
    });
    bindSupplierSplit();
    document.querySelectorAll('input[name="exportScope"]').forEach(function (r) {
      r.addEventListener('change', updateExportCounts);
    });
    $('exportConfirm').addEventListener('click', function () {
      var rows = exportSelection();
      if (!rows.length) { UI.toast('Nothing selected', { type: 'warning' }); return; }
      var ctx = state.exportCtx;
      var title = ctx ? ctx.title : 'Expired medicines — return list';
      var slug = ctx ? ctx.slug : 'expired-medicines';
      if ($('exportBySupplier').checked) {
        if (!chosenSupplierGroups(rows).length) { UI.toast('Choose at least one supplier', { type: 'warning' }); return; }
        UI.closeModal($('exportModal'));
        exportBySupplier(rows, state.exportFormat, { title: title, slug: slug });
        return;
      }
      UI.closeModal($('exportModal'));
      exportRows(rows, slug, title);
    });
  }

  /**
   * Open the Export / Print window.
   * ctx (optional): {rows, title, slug, format} to export a specific list (e.g. the
   * forecast plan) instead of the main list; ctx.format preselects the format.
   */
  function openExport(ctx) {
    state.exportCtx = ctx && ctx.rows ? ctx : null;
    if (ctx && ctx.format) state.exportFormat = ctx.format;
    var scopeField = document.querySelector('input[name="exportScope"]').closest('.field');
    if (state.exportCtx) {
      scopeField.style.display = 'none';
    } else {
      scopeField.style.display = '';
      var filtered = state.view.length ? state.view : state.records;
      $('exportFilteredCount').textContent = '(' + filtered.length + ')';
      $('exportAllCount').textContent = '(' + state.records.length + ')';
      $('exportSelectedCount').textContent = '(' + state.selected.size + ')';
      $('exportSelectionWrap').style.display = state.selected.size ? '' : 'none';
      if (!state.selected.size) {
        var selRadio = document.querySelector('input[name="exportScope"][value="selected"]');
        if (selRadio && selRadio.checked) document.querySelector('input[name="exportScope"][value="filtered"]').checked = true;
      }
    }
    // Per-supplier options start fresh each time.
    state.exportSuppliersOff = new Set();
    $('exportBySupplier').checked = false;
    // Reset format highlight to the last used one.
    document.querySelectorAll('#formatPicker button').forEach(function (b) {
      var on = b.dataset.format === state.exportFormat;
      b.classList.toggle('btn-primary', on);
      b.classList.toggle('btn-outline', !on);
    });
    $('exportConfirm').innerHTML = UI.icon(state.exportFormat === 'print' ? 'printer' : 'download') + ' ' + (state.exportFormat === 'print' ? 'Print' : 'Export');
    updateExportCounts();
    UI.openModal($('exportModal'));
  }

  function updateExportCounts() {
    var rows = exportSelection();
    var t = totalsFor(rows);
    $('exportPreviewCount').innerHTML = rows.length + ' records · ' + K.money(t.value, { decimals: 0 });
    refreshSupplierSplit();
  }

  function exportSelection() {
    if (state.exportCtx) return (state.exportCtx.rows || []).slice();
    var scope = (document.querySelector('input[name="exportScope"]:checked') || {}).value || 'filtered';
    if (scope === 'all') return K.sortRecords(state.records, 'expiry', 'asc');
    if (scope === 'selected') return K.sortRecords(Array.from(state.selected).map(function (k) { return state.byKey[k]; }).filter(Boolean), state.sort.key, state.sort.dir);
    return K.sortRecords(state.view, state.sort.key, state.sort.dir);
  }

  /* ================================================================ *
   * One file (or one printed page) per supplier
   * ================================================================ */
  var NO_SUPPLIER = 'No supplier';

  /** Group rows by supplier (case-insensitive), A→Z with "No supplier" last. */
  function supplierGroups(rows) {
    var map = {}, list = [];
    rows.forEach(function (r) {
      var raw = String(r.supplier || '').trim();
      var key = raw ? (K.normKey(raw) || raw.toLowerCase()) : '';
      var g = map[key];
      if (!g) { g = map[key] = { key: key, name: raw || NO_SUPPLIER, rows: [] }; list.push(g); }
      g.rows.push(r);
    });
    list.sort(function (a, b) {
      if (!a.key) return 1;
      if (!b.key) return -1;
      return a.name.localeCompare(b.name);
    });
    list.forEach(function (g) {
      g.rows.sort(function (a, b) { return (a.expiry || '').localeCompare(b.expiry || '') || a.name.localeCompare(b.name); });
      g.totals = totalsFor(g.rows);
    });
    return list;
  }

  function chosenSupplierGroups(rows) {
    return supplierGroups(rows).filter(function (g) { return !state.exportSuppliersOff.has(g.key); });
  }

  /** Show/hide the supplier panel and keep its list + summary in step with the chosen rows. */
  function refreshSupplierSplit() {
    var box = $('supplierSplitBox');
    if (!box) return;
    var on = $('exportBySupplier').checked;
    box.hidden = !on;
    $('exportZipWrap').style.display = state.exportFormat === 'print' ? 'none' : '';
    if (!on) return;
    var groups = supplierGroups(exportSelection());
    $('supplierPick').innerHTML = groups.map(function (g) {
      return '<label class="check" style="margin:2px 0"><input type="checkbox" data-sup="' + esc(g.key) + '"' + (state.exportSuppliersOff.has(g.key) ? '' : ' checked') + '> ' +
        esc(g.name) + ' <span class="muted">(' + g.rows.length + ')</span></label>';
    }).join('');
    var chosen = groups.filter(function (g) { return !state.exportSuppliersOff.has(g.key); });
    $('supplierSplitSummary').textContent = chosen.length + ' of ' + groups.length + ' supplier' + (groups.length === 1 ? '' : 's') + ' · ' +
      (state.exportFormat === 'print' ? 'one page each' : chosen.length + ' file' + (chosen.length === 1 ? '' : 's'));
  }

  function bindSupplierSplit() {
    $('exportBySupplier').addEventListener('change', function () {
      if (this.checked) $('exportByCompany').checked = false;
      refreshSupplierSplit();
    });
    $('exportByCompany').addEventListener('change', function () {
      if (this.checked) { $('exportBySupplier').checked = false; refreshSupplierSplit(); }
    });
    $('supplierPick').addEventListener('change', function (e) {
      var cb = e.target.closest('input[data-sup]');
      if (!cb) return;
      if (cb.checked) state.exportSuppliersOff.delete(cb.dataset.sup); else state.exportSuppliersOff.add(cb.dataset.sup);
      refreshSupplierSplit();
    });
    $('supplierPickAll').addEventListener('click', function () { state.exportSuppliersOff = new Set(); refreshSupplierSplit(); });
    $('supplierPickNone').addEventListener('click', function () {
      state.exportSuppliersOff = new Set(supplierGroups(exportSelection()).map(function (g) { return g.key; }));
      refreshSupplierSplit();
    });
  }

  /**
   * File-name text: keeps spaces and normal characters, removes only what Windows/Android/
   * macOS do not allow in a file name.
   */
  function fileSafe(name) {
    var n = String(name == null ? '' : name)
      .replace(/[\\/:*?"<>|\x00-\x1F]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s.]+|[\s.]+$/g, '')
      .slice(0, 160)
      .replace(/[\s.]+$/g, '');
    return n || 'Supplier';
  }

  /**
   * The "intimation month" is the expiry month the list is about, e.g. "Intimation Month May 2027".
   * If the rows span several months it becomes a range ("... May to Jul 2027").
   */
  function intimationLabel(rows) {
    var keys = rows.map(function (r) { return r.expiry ? K.monthKey(r.expiry) : ''; }).filter(Boolean).sort();
    if (!keys.length) return 'Intimation Month Not Set';
    var lo = keys[0], hi = keys[keys.length - 1];
    if (lo === hi) return 'Intimation Month ' + K.fmtMonth(lo);
    var sameYear = lo.slice(0, 4) === hi.slice(0, 4);
    var from = sameYear ? K.fmtMonth(lo).split(' ')[0] : K.fmtMonth(lo);
    return 'Intimation Month ' + from + ' to ' + K.fmtMonth(hi);
  }
  /** "<Supplier name> Intimation Month May 2027" — used for file names and print titles. */
  function intimationName(prefix, rows) {
    // a very long supplier name is shortened so the month part is never cut off
    return fileSafe(fileSafe(prefix).slice(0, 80).replace(/[\s.]+$/g, '') + ' ' + intimationLabel(rows));
  }
  /** Prefix for exports that are not for one supplier. */
  function exportPrefix() {
    return state.exportCtx && state.exportCtx.prefix ? state.exportCtx.prefix : 'Expired Medicines';
  }
  function uniqueName(base, used) {
    var n = base, i = 2;
    while (used[n.toLowerCase()]) n = base + ' (' + (i++) + ')';
    used[n.toLowerCase()] = true;
    return n;
  }
  function mimeFor(name) {
    if (/\.pdf$/i.test(name)) return 'application/pdf';
    if (/\.jpe?g$/i.test(name)) return 'image/jpeg';
    if (/\.xlsx$/i.test(name)) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (/\.csv$/i.test(name)) return 'text/csv;charset=utf-8';
    return 'application/octet-stream';
  }

  /** Build the file(s) for ONE supplier. Returns [{name, data:Uint8Array}] */
  function buildSupplierFiles(group, fmt, dateStr, used) {
    var t = group.totals;
    var label = intimationLabel(group.rows);
    var title = group.name + ' — ' + label;
    var base = uniqueName(intimationName(group.name, group.rows), used);
    var summaryLine = group.rows.length + ' batch' + (group.rows.length === 1 ? '' : 'es') + ' · ' + K.fmtQty(t.quantity) + ' units · ' +
      K.money(t.value, { decimals: 0 }) + ' stock value · ' + K.money(t.returnValue, { decimals: 0 }) + ' returnable';

    if (fmt === 'pdf' || fmt === 'jpeg') {
      var pages = UI.renderJPEGPages({
        title: title,
        subtitle: 'Kind Pharmacy · expiry list for ' + group.name,
        summary: summaryLine,
        columns: supplierImageColumns(),
        rows: group.rows,
        a4: fmt === 'pdf',
        footer: 'Kind Pharmacy — expiry & return list for ' + group.name
      });
      if (fmt === 'pdf') return [{ name: base + '.pdf', data: UI.makePDF(pages, { title: group.name + ' - ' + label }) }];
      if (pages.length === 1) return [{ name: base + '.jpg', data: pages[0] }];
      return pages.map(function (data, i) { return { name: base + ' Page ' + (i + 1) + '.jpg', data: data }; });
    }
    if (fmt === 'xlsx') {
      var bytes = UI.xlsxBytes({
        sheetName: group.name.replace(/[\\/?*\[\]:]/g, ' ').slice(0, 31) || 'Medicines',
        title: title, subtitle: summaryLine,
        columns: reportColumns(), rows: group.rows, totals: t
      });
      if (!bytes) throw new Error('The Excel engine did not load. Refresh the page and try again.');
      return [{ name: base + '.xlsx', data: bytes }];
    }
    return [{ name: base + '.csv', data: UI.csvBytes({ columns: reportColumns(), rows: group.rows }) }];
  }

  /** Same nine columns as the normal image export, minus the supplier (it is the title) and with the expiry status. */
  function supplierImageColumns() {
    return [
      { label: 'Medicine', width: 330, value: function (r) { return r.name + (r.brand ? ' (' + r.brand + ')' : ''); } },
      { label: 'Company', width: 250, value: function (r) { return r.company || '—'; } },
      { label: 'Batch', width: 110, value: function (r) { return r.batch || '—'; } },
      { label: 'Expiry', width: 115, value: function (r) { return r.expiry ? K.fmtDate(r.expiry, 'short') : '—'; } },
      { label: 'Status', width: 150, value: function (r) { return r.statusLabel; } },
      { label: 'Qty', width: 65, align: 'right', value: function (r) { return K.fmtQty(r.quantity); } },
      { label: 'Purchase', width: 100, align: 'right', value: function (r) { return K.money(r.unitCost, { decimals: 2 }); } },
      { label: 'Stock value', width: 115, align: 'right', value: function (r) { return K.money(r.stockValue, { decimals: 0 }); } },
      { label: 'Returnable', width: 100, align: 'right', value: function (r) { return r.eligibility.eligible ? K.fmtQty(r.eligibility.qty) : '—'; } },
      { label: 'Est. return', width: 115, align: 'right', value: function (r) { return r.eligibility.eligible ? K.money(r.eligibility.value, { decimals: 0 }) : '—'; } }
    ];
  }

  /** One file -> download directly; several -> one ZIP (or one by one if the user unticked ZIP). */
  function deliverFiles(files, zipBase, asZip) {
    if (files.length === 1) {
      UI.download(new Blob([files[0].data], { type: mimeFor(files[0].name) }), files[0].name);
      return 'file';
    }
    if (asZip) {
      UI.download(UI.makeZip(files), zipBase + '.zip');
      return 'zip';
    }
    files.forEach(function (f, i) {
      setTimeout(function () { UI.download(new Blob([f.data], { type: mimeFor(f.name) }), f.name); }, i * 700);
    });
    return 'separate';
  }

  function exportBySupplier(rows, fmt, opts) {
    var groups = chosenSupplierGroups(rows);
    if (!groups.length) { UI.toast('Choose at least one supplier', { type: 'warning' }); return; }
    if (fmt === 'print') {
      printRows(groups.reduce(function (all, g) { return all.concat(g.rows); }, []), {
        title: (opts && opts.title) || 'Expired medicines — return list', docTitle: intimationName('Supplier Lists', groups.reduce(function (a, g) { return a.concat(g.rows); }, [])), grouped: true, groups: groups, pageBreak: true
      });
      UI.toast('Opening the print dialog', { type: 'success', message: groups.length + ' supplier' + (groups.length === 1 ? '' : 's') + ' · one page each' });
      return;
    }
    UI.toast('Preparing ' + groups.length + ' supplier file' + (groups.length === 1 ? '' : 's') + '…', { message: fmt.toUpperCase() });
    var files = [], used = {}, date = today();
    var chain = Promise.resolve();
    groups.forEach(function (g) {
      // yield to the browser between suppliers so the page stays responsive
      chain = chain.then(function () { return new Promise(function (res) { setTimeout(res, 0); }); })
        .then(function () { files = files.concat(buildSupplierFiles(g, fmt, date, used)); });
    });
    chain.then(function () {
      var allRows = groups.reduce(function (a, g) { return a.concat(g.rows); }, []);
      var how = deliverFiles(files, fileSafe('Supplier Lists ' + intimationLabel(allRows) + ' ' + fmt.toUpperCase()), $('exportZip').checked);
      UI.toast('Export ready', {
        type: 'success',
        message: groups.length + ' supplier' + (groups.length === 1 ? '' : 's') + ' · ' + files.length + ' file' + (files.length === 1 ? '' : 's') +
          (how === 'zip' ? ' · in one ZIP' : how === 'separate' ? ' · downloading one by one' : '')
      });
    }).catch(function (err) {
      console.error(err);
      UI.toast('Export failed', { type: 'error', message: String(err && err.message || err) });
    });
  }

  /* ================================================================ *
   * Edit a medicine / batch
   * ================================================================ */
  function openEdit(record) {
    state.currentRecord = record;
    $('editTitle').textContent = 'Edit ' + record.name;
    $('editSubtitle').textContent = [record.company, record.supplier].filter(Boolean).join(' · ') || ('Batch ' + (record.batch || '—'));
    $('editName').value = record.name || '';
    $('editBrand').value = record.brand || '';
    $('editCompany').value = record.company || '';
    $('editSupplier').value = record.supplier || '';
    $('editBatch').value = record.batch || '';
    $('editExpiry').value = record.expiry || '';
    $('editQty').value = record.quantity != null ? record.quantity : '';
    $('editCost').value = record.unitCost != null ? record.unitCost : '';
    $('editRetail').value = record.retail ? record.retail : '';
    $('editPacking').value = record.packing || '';
    $('editReorder').value = record.reorderLevel != null ? record.reorderLevel : '';
    var companies = {}, suppliers = {};
    state.records.forEach(function (r) { if (r.company) companies[r.company] = true; if (r.supplier) suppliers[r.supplier] = true; });
    var opt = function (v) { return '<option value="' + esc(v) + '"></option>'; };
    $('editCompanyList').innerHTML = Object.keys(companies).sort().map(opt).join('');
    $('editSupplierList').innerHTML = Object.keys(suppliers).sort().map(opt).join('');
    updateEditNote();
    UI.openModal($('editModal'));
  }

  function updateEditNote() {
    var rec = state.currentRecord;
    var note = $('editChangeNote');
    if (!rec) { note.textContent = ''; return; }
    var q = K.num($('editQty').value, NaN);
    if (isFinite(q) && Math.abs(q - K.num(rec.quantity)) > 0.0001) note.textContent = 'Quantity ' + K.fmtQty(rec.quantity) + ' → ' + K.fmtQty(q) + ' (logged in the stock ledger)';
    else if (rec.hasSourceConflict) note.textContent = 'The two trackers disagree on quantity; saving sets both to the value shown.';
    else note.textContent = '';
  }

  function bindEditDialog() {
    $('editQty').addEventListener('input', updateEditNote);
    $('editSave').addEventListener('click', function () {
      var rec = state.currentRecord;
      if (!rec) return;
      if (!$('editName').value.trim()) { UI.toast('Medicine name is required', { type: 'error' }); $('editName').focus(); return; }
      var patch = {
        name: $('editName').value, brand: $('editBrand').value, company: $('editCompany').value,
        supplier: $('editSupplier').value, batch: $('editBatch').value, expiry: $('editExpiry').value,
        quantity: $('editQty').value === '' ? NaN : K.num($('editQty').value, NaN),
        unitCost: $('editCost').value === '' ? 0 : K.num($('editCost').value, NaN),
        retail: $('editRetail').value, packing: $('editPacking').value, reorderLevel: $('editReorder').value
      };
      var res = S.updateRecord(rec, patch);
      if (!res.ok) { UI.toast('Could not save the changes', { type: 'error', message: res.message }); return; }
      state.selected.delete(rec.key);
      UI.closeModal($('editModal'));
      loadAll(false);
      UI.toast('Medicine updated', { type: 'success', message: patch.name.trim() + (res.copies > 1 ? ' · updated in ' + res.copies + ' trackers' : '') });
    });
    $('detailsEditBtn').addEventListener('click', function () {
      var rec = state.currentRecord;
      UI.closeModal($('detailsModal'));
      if (rec) openEdit(rec);
    });
  }

  /* ----------------------------- print ----------------------------- */
  function printRows(rows, opts) {
    if (!rows.length) { UI.toast('Nothing to print', { type: 'warning' }); return; }
    opts = opts || {};
    var cols = [
      { label: 'Medicine', value: function (r) { return r.name + (r.brand ? ' (' + r.brand + ')' : ''); } },
      { label: 'Company', value: function (r) { return r.company || '—'; } },
      { label: 'Supplier', value: function (r) { return r.supplier || '—'; } },
      { label: 'Batch', value: function (r) { return r.batch || '—'; } },
      { label: 'Expiry', value: function (r) { return r.expiry ? K.fmtDate(r.expiry, 'short') : '—'; } },
      { label: 'Status', value: function (r) { return r.statusLabel; } },
      { label: 'Qty', align: 'right', value: function (r) { return K.fmtQty(r.quantity); } },
      { label: 'Purchase', align: 'right', value: function (r) { return K.money(r.unitCost, { decimals: 2 }); } },
      { label: 'Stock value', align: 'right', value: function (r) { return K.money(r.stockValue, { decimals: 0 }); } },
      { label: 'Returnable', align: 'right', value: function (r) { return r.eligibility.eligible ? K.fmtQty(r.eligibility.qty) : '—'; } },
      { label: 'Est. return', align: 'right', value: function (r) { return r.eligibility.eligible ? K.money(r.eligibility.value, { decimals: 0 }) : '—'; } }
    ];
    var grouped = opts.grouped !== false;
    var body = '';
    var t = totalsFor(rows);
    if (grouped) {
      var sections;
      if (opts.groups) {
        sections = opts.groups.map(function (g) { return { name: g.name, list: g.rows }; });
      } else {
        var groups = K.groupBy(rows, function (r) { return r.company || 'Unknown company'; });
        var keys = Array.from(groups.keys()).sort(function (a, b) { return a.localeCompare(b); });
        sections = keys.map(function (c) {
          return { name: c, list: groups.get(c).sort(function (a, b) { return (a.expiry || '').localeCompare(b.expiry || ''); }) };
        });
      }
      sections.forEach(function (sec, si) {
        var company = sec.name, list = sec.list;
        var gt = totalsFor(list);
        body += '<h2' + (opts.pageBreak && si > 0 ? ' class="pb"' : '') + '>' + esc(company) + ' — ' + list.length + ' batch' + (list.length === 1 ? '' : 'es') + ' · ' + K.money(gt.value, { decimals: 0 }) + ' stock · ' + K.money(gt.returnValue, { decimals: 0 }) + ' returnable</h2>' +
          '<table><thead><tr>' + cols.map(function (c) { return '<th class="' + (c.align === 'right' ? 'r' : '') + '">' + esc(c.label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          list.map(function (r) { return rowHTML(r, cols); }).join('') +
          '<tr class="tot"><td>TOTAL</td><td colspan="5"></td><td class="r">' + K.fmtQty(gt.quantity) + '</td><td></td><td class="r">' + K.money(gt.value, { decimals: 0 }) + '</td><td class="r">' + K.fmtQty(gt.returnableQty) + '</td><td class="r">' + K.money(gt.returnValue, { decimals: 0 }) + '</td></tr>' +
          '</tbody></table>';
      });
    } else {
      body = '<table><thead><tr>' + cols.map(function (c) { return '<th class="' + (c.align === 'right' ? 'r' : '') + '">' + esc(c.label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        rows.map(function (r) { return rowHTML(r, cols); }).join('') +
        '<tr class="tot"><td>TOTAL</td><td colspan="5"></td><td class="r">' + K.fmtQty(t.quantity) + '</td><td></td><td class="r">' + K.money(t.value, { decimals: 0 }) + '</td><td class="r">' + K.fmtQty(t.returnableQty) + '</td><td class="r">' + K.money(t.returnValue, { decimals: 0 }) + '</td></tr>' +
        '</tbody></table>';
    }
    var html = UI.reportHTML({
      title: opts.docTitle || opts.title || 'Expired medicines',
      heading: opts.heading || 'Kind Pharmacy',
      subtitle: opts.title || 'Expired medicines & return list',
      metaLeft: 'Kind Pharmacy · Expiry control',
      metaRight: 'Generated ' + new Date().toLocaleString(),
      cards: [
        { label: 'Batches', value: String(rows.length) },
        { label: 'Units', value: K.fmtQty(t.quantity) },
        { label: 'Stock value', value: K.money(t.value, { decimals: 0 }) },
        { label: 'Returnable', value: K.money(t.returnValue, { decimals: 0 }) }
      ],
      body: body,
      footerLeft: 'Kind Pharmacy — Expired Medicines & Returns',
      footerRight: state.settings.warningDays + '-day warning · ' + rows.length + ' records'
    });
    UI.printDocument({ html: html });
  }

  function rowHTML(r, cols) {
    return '<tr>' + cols.map(function (c) {
      return '<td class="' + (c.align === 'right' ? 'r' : '') + '">' + esc(c.value(r)) + '</td>';
    }).join('') + '</tr>';
  }

  function printCompanyList(company) {
    var rows = state.records.filter(function (r) {
      return K.normKey(r.company) === K.normKey(company) &&
        r.expiry && r.days != null && r.days <= state.settings.horizonDays && K.num(r.quantity) > 0;
    }).sort(function (a, b) { return (a.expiry || '').localeCompare(b.expiry || ''); });
    if (!rows.length) { UI.toast('No batches for ' + company, { type: 'warning' }); return; }
    var policy = rows[0].policy || state.settings.defaultPolicy;
    var eligible = rows.filter(function (r) { return r.eligibility.eligible; });
    var html = UI.reportHTML({
      title: company + ' — return list',
      heading: company,
      subtitle: 'Expiry return list — ' + (policy.windowDays) + '-day company window',
      metaLeft: 'Kind Pharmacy',
      metaRight: 'Generated ' + new Date().toLocaleString(),
      cards: [
        { label: 'Batches due', value: String(rows.length) },
        { label: 'Returnable now', value: String(eligible.length) },
        { label: 'Returnable qty', value: K.fmtQty(rows.reduce(function (n, r) { return n + (r.eligibility.eligible ? r.eligibility.qty : 0); }, 0)) },
        { label: 'Est. credit', value: K.money(rows.reduce(function (n, r) { return n + (r.eligibility.eligible ? r.eligibility.value : 0); }, 0), { decimals: 0 }) }
      ],
      body: '<table><thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th class="r">Qty</th><th class="r">Purchase</th><th class="r">Stock value</th><th class="r">Return qty</th><th class="r">Est. credit</th><th>Status</th></tr></thead><tbody>' +
        rows.map(function (r) {
          return '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.batch || '—') + '</td><td>' + (r.expiry ? K.fmtDate(r.expiry, 'short') : '—') + '</td>' +
            '<td class="r">' + K.fmtQty(r.quantity) + '</td><td class="r">' + K.money(r.unitCost, { decimals: 2 }) + '</td><td class="r">' + K.money(r.stockValue, { decimals: 0 }) + '</td>' +
            '<td class="r">' + (r.eligibility.eligible ? K.fmtQty(r.eligibility.qty) : '—') + '</td><td class="r">' + (r.eligibility.eligible ? K.money(r.eligibility.value, { decimals: 0 }) : '—') + '</td>' +
            '<td>' + esc(r.statusLabel) + '</td></tr>';
        }).join('') + '</tbody></table>' +
        (policy.notes ? '<p style="font-size:10px;margin-top:8px">Policy note: ' + esc(policy.notes) + '</p>' : ''),
      footerLeft: 'Kind Pharmacy — ' + company,
      footerRight: 'Page 1'
    });
    UI.printDocument({ html: html });
  }

  function printReturns(rows) {
    if (!rows.length) { UI.toast('Nothing to print', { type: 'warning' }); return; }
    var cols = returnsColumns();
    var totalQty = rows.reduce(function (n, r) { return n + K.num(r.quantity); }, 0);
    var totalValue = rows.reduce(function (n, r) { return n + K.num(r.value); }, 0);
    var html = UI.reportHTML({
      title: 'Returns register', heading: 'Kind Pharmacy', subtitle: 'Company returns & write-offs',
      cards: [
        { label: 'Records', value: String(rows.length) },
        { label: 'Units', value: K.fmtQty(totalQty) },
        { label: 'Value', value: K.money(totalValue, { decimals: 0 }) }
      ],
      body: '<table><thead><tr>' + cols.map(function (c) { return '<th class="' + (c.align === 'right' ? 'r' : '') + '">' + esc(c.label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        rows.map(function (r) {
          return '<tr>' + cols.map(function (c) { return '<td class="' + (c.align === 'right' ? 'r' : '') + '">' + esc(c.value ? c.value(r) : r[c.key] || '') + '</td>'; }).join('') + '</tr>';
        }).join('') + '</tbody></table>',
      footerLeft: 'Kind Pharmacy — Returns register',
      footerRight: rows.length + ' records'
    });
    UI.printDocument({ html: html });
  }

  /* ================================================================ *
   * Settings & policies
   * ================================================================ */
  function bindSettings() {
    $('settingsBtn').addEventListener('click', openSettings);
    $('settingsSave').addEventListener('click', saveSettingsFromForm);
    $('addPolicyBtn').addEventListener('click', function () { openPolicy(null); });
    $('backupBtn').addEventListener('click', function () {
      UI.exportJSON(S.exportBackup(), 'kind-pharmacy-expiry-backup-' + UI.stamp());
      UI.toast('Backup downloaded', { type: 'success' });
    });
    $('resetSettingsBtn').addEventListener('click', function () {
      UI.confirm({ title: 'Reset settings?', message: 'Warning periods and all company return policies return to defaults. Stock and returns are untouched.', danger: true, confirmLabel: 'Reset' })
        .then(function (ok) {
          if (!ok) return;
          localStorage.removeItem(S.KEYS.settings);
          state.settings = S.getSettings();
          loadAll(false);
          openSettings();
          UI.toast('Settings reset', { type: 'success' });
        });
    });
    $('policyScope').addEventListener('change', fillPolicyNames);
    $('policySave').addEventListener('click', savePolicy);
  }

  function openSettings() {
    var s = state.settings;
    $('setWarnDays').value = s.warningDays;
    $('setHorizon').value = s.horizonDays;
    $('setDayFirst').checked = s.dayFirst !== false;
    var p = s.defaultPolicy;
    $('setWindow').value = p.windowDays;
    $('setCredit').value = p.creditPct;
    $('setMaxPct').value = p.maxPct;
    $('setFee').value = p.restockFeePct;
    $('setMinQty').value = p.minQty;
    $('setGrace').value = p.expiredGraceDays;
    $('setAllowExpired').checked = !!p.allowExpired;
    renderPolicyList();
    var counts = { newStock: 0, expiry: 0 };
    try {
      counts.newStock = (JSON.parse(localStorage.getItem(S.KEYS.newStock) || '[]') || []).length;
      counts.expiry = (JSON.parse(localStorage.getItem(S.KEYS.expiry) || '[]') || []).length;
    } catch (e) {}
    $('settingsDataInfo').innerHTML =
      'New Stock tracker: <strong>' + counts.newStock + '</strong> batches<br>' +
      'Expiry tracker: <strong>' + counts.expiry + '</strong> batches<br>' +
      'Returns register: <strong>' + state.returns.length + '</strong> records<br>' +
      'Cloud sync: <strong>' + (window.KP_CLOUD_URL ? 'configured' : 'offline only') + '</strong> · <span class="text-success">local-first</span>';
    UI.openModal($('settingsModal'));
  }

  function renderPolicyList() {
    var s = state.settings;
    var entries = [];
    Object.keys(s.companies || {}).forEach(function (name) {
      entries.push({ scope: 'company', name: name, policy: S.getSettings().companies[name] });
    });
    Object.keys(s.suppliers || {}).forEach(function (name) {
      entries.push({ scope: 'supplier', name: name, policy: S.getSettings().suppliers[name] });
    });
    if (!entries.length) {
      $('policyList').innerHTML = '<div class="muted" style="font-size:12.5px;padding:10px 0">No company-specific policies yet — the default applies to everyone.</div>';
      return;
    }
    $('policyList').innerHTML = entries.map(function (e) {
      var p = K.normalizePolicy(e.policy);
      return '<div class="card" style="padding:9px 11px;box-shadow:none">' +
        '<div class="row" style="gap:6px"><strong style="font-size:12.5px">' + esc(e.name) + '</strong>' +
        '<span class="badge badge-outline">' + e.scope + '</span>' +
        '<span class="right"></span>' +
        '<button class="btn btn-sm btn-icon btn-ghost" data-edit-policy="' + esc(e.scope + '|' + e.name) + '" title="Edit">' + UI.icon('edit', 'icon-sm') + '</button>' +
        '<button class="btn btn-sm btn-icon btn-ghost" data-del-policy="' + esc(e.scope + '|' + e.name) + '" title="Delete">' + UI.icon('trash', 'icon-sm') + '</button></div>' +
        '<div class="muted" style="font-size:11.5px;margin-top:2px">' + p.windowDays + ' d window · ' + p.creditPct + '% credit · max ' + p.maxPct + '%' + (p.allowExpired ? ' · expired OK' : '') + '</div>' +
        '</div>';
    }).join('');
    $('policyList').querySelectorAll('[data-edit-policy]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var parts = btn.dataset.editPolicy.split('|');
        openPolicy(parts[0], parts[1]);
      });
    });
    $('policyList').querySelectorAll('[data-del-policy]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var parts = btn.dataset.delPolicy.split('|');
        UI.confirm({ title: 'Delete policy for ' + parts[1] + '?', message: 'The default policy will apply again.', danger: true, confirmLabel: 'Delete' })
          .then(function (ok) {
            if (!ok) return;
            S.removePolicy(parts[0], parts[1]);
            state.settings = S.getSettings();
            state.policies = S.policyBundle(state.settings);
            renderPolicyList();
            loadAll(false);
          });
      });
    });
  }

  function fillPolicyNames() {
    var scope = $('policyScope').value;
    var names = {};
    state.records.forEach(function (r) {
      var v = scope === 'company' ? r.company : r.supplier;
      if (v) names[v] = true;
    });
    $('policyNameList').innerHTML = Object.keys(names).sort().map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');
  }

  function openPolicy(scope, name) {
    $('policyScope').value = scope || 'company';
    fillPolicyNames();
    $('policyName').value = name || '';
    var p = scope && name ? K.normalizePolicy((scope === 'company' ? state.settings.companies : state.settings.suppliers)[name]) : state.settings.defaultPolicy;
    $('polWindow').value = p.windowDays;
    $('polCredit').value = p.creditPct;
    $('polMax').value = p.maxPct;
    $('polFee').value = p.restockFeePct;
    $('polMin').value = p.minQty;
    $('polGrace').value = p.expiredGraceDays;
    $('polAllowExpired').checked = !!p.allowExpired;
    $('polNotes').value = p.notes || '';
    $('policyTitle').textContent = name ? 'Edit policy — ' + name : 'Add return policy';
    UI.openModal($('policyModal'));
  }

  function savePolicy() {
    var scope = $('policyScope').value;
    var name = $('policyName').value.trim();
    if (!name) { UI.toast('Enter a company or supplier name', { type: 'error' }); $('policyName').focus(); return; }
    var policy = {
      windowDays: K.num($('polWindow').value, 90),
      creditPct: K.num($('polCredit').value, 100),
      maxPct: K.num($('polMax').value, 100),
      restockFeePct: K.num($('polFee').value, 0),
      minQty: K.num($('polMin').value, 1),
      expiredGraceDays: K.num($('polGrace').value, 0),
      allowExpired: $('polAllowExpired').checked,
      notes: $('polNotes').value.trim()
    };
    S.savePolicy(scope, name, policy);
    state.settings = S.getSettings();
    state.policies = S.policyBundle(state.settings);
    renderPolicyList();
    loadAll(false);
    UI.closeModal($('policyModal'));
    UI.toast('Policy saved', { type: 'success', message: name + ' · ' + K.normalizePolicy(policy).windowDays + '-day window' });
  }

  function saveSettingsFromForm() {
    var s = S.saveSettings({
      warningDays: K.num($('setWarnDays').value, 90),
      horizonDays: K.num($('setHorizon').value, 365),
      dayFirst: $('setDayFirst').checked,
      defaultPolicy: {
        windowDays: K.num($('setWindow').value, 90),
        creditPct: K.num($('setCredit').value, 100),
        maxPct: K.num($('setMaxPct').value, 100),
        restockFeePct: K.num($('setFee').value, 0),
        minQty: K.num($('setMinQty').value, 1),
        expiredGraceDays: K.num($('setGrace').value, 0),
        allowExpired: $('setAllowExpired').checked
      }
    });
    state.settings = s;
    state.policies = S.policyBundle(s);
    UI.closeModal($('settingsModal'));
    loadAll(false);
    UI.toast('Settings saved', { type: 'success', message: s.warningDays + '-day warning · ' + s.horizonDays + '-day horizon' });
  }

  /* ================================================================ *
   * Misc
   * ================================================================ */
  function updateStamp() {
    var d = new Date();
    $('dataStamp').textContent = 'Data updated ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) +
      ' · ' + state.records.length + ' batches · local-first';
  }

  // Expose a tiny surface for automated tests.
  window.KPExpired = {
    state: state,
    reload: function () { loadAll(false); },
    switchTab: switchTab,
    openImport: openImport,
    parseFile: parseImportFile,
    render: render
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
