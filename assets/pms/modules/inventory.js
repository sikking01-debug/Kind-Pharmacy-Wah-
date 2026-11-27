/** Inventory: medicines, batches and stock movements. */
(function (root) {
  'use strict';
  var PMS = root.PMS, K = root.KPCore, D = PMS.data, C = PMS.commerce;
  var S = PMS.shell, U = root.KPUI;

  var state = { tab: 'medicines', q: '', company: '', status: 'all', page: 1, size: 50, sort: 'recent', dir: 'desc', sel: {} };
  var viewRef = null;
  var curList = [];      // medicines matching the current filters
  var curPageIds = [];   // ids visible on the current page

  function trashIcon() {
    return '<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M3 6h18"></path><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>';
  }
  /* ---- sorting: the dropdown, and "recently added stock first" ---- */
  var SORTS = [
    ['recent:desc', 'Latest purchase / invoice first'], ['recent:asc', 'Oldest invoice first'],
    ['name:asc', 'Name A → Z'], ['name:desc', 'Name Z → A'],
    ['stock:desc', 'Stock: most first'], ['stock:asc', 'Stock: least first'],
    ['expiry:asc', 'Nearest expiry first'], ['expiry:desc', 'Latest expiry first'],
    ['value:desc', 'Stock value: highest first'], ['value:asc', 'Stock value: lowest first'],
    ['retail:desc', 'Retail price: high → low'], ['retail:asc', 'Retail price: low → high'],
    ['company:asc', 'Company A → Z'], ['company:desc', 'Company Z → A']
  ];
  var curTimes = {};   // normalised medicine name -> time (ms) its stock was last added

  function msOf(v) { if (!v) return 0; var t = Date.parse(v); return isFinite(t) ? t : 0; }
  /** Most ids contain the moment they were created (bat_<time>…, <time>-…, plain millisecond numbers). */
  function idTime(id) {
    var str = String(id == null ? '' : id), t = 0, m;
    if ((m = /^[a-z]+_([0-9a-z]{8})(?:_|[0-9a-z]{5}$)/i.exec(str))) t = parseInt(m[1], 36);
    else if ((m = /^(\d{13})(?:-|$|\.)/.exec(str)) || (m = /^(\d{13})\d{0,6}$/.exec(str))) t = +m[1];
    return t > 1420070400000 && t < 4102444800000 ? t : 0;      // between 2015 and 2100, otherwise ignore
  }
  /**
   * When did each medicine last receive stock? Uses the INVOICE (purchase) date of its batches and purchases;
   * stock that has no invoice date falls back to the day it was entered.
   */
  function recentTimes() {
    var map = {};
    function bump(name, t) { if (!t) return; var k = K.normKey(name); if (k && (!map[k] || t > map[k])) map[k] = t; }
    D.stock.all().forEach(function (b) { bump(b.name, D.stock.batchTime(b)); });
    (C.purchases() || []).forEach(function (p) {
      var t = p.date ? Date.parse(p.date + 'T00:00:00Z') : msOf(p.createdAt);
      (p.lines || []).forEach(function (l) { bump(l.name, t); });
    });
    return map;
  }
  function sortInd(key) { return state.sort === key ? (state.dir === 'asc' ? '▲' : '▼') : '↕'; }

  function selIds() { return Object.keys(state.sel).filter(function (id) { return state.sel[id]; }); }

  function companies() {
    var set = {};
    D.catalog.all().forEach(function (m) { if (m.manufacturer) set[m.manufacturer] = true; });
    return Object.keys(set).sort();
  }

  function medicineRows() {
    var q = K.norm(state.q);
    var list = D.catalog.all().filter(function (m) {
      if (state.company && m.manufacturer !== state.company) return false;
      if (state.status === 'in' && m.stockSellable <= 0) return false;
      if (state.status === 'low' && !m.lowStock) return false;
      if (state.status === 'out' && !m.outOfStock) return false;
      if (state.status === 'expired' && m.expiredQty <= 0) return false;
      if (q) {
        var hay = K.norm([m.name, m.genericName, m.manufacturer, m.barcode].join(' '));
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    var times = curTimes = recentTimes();
    var dir = state.dir === 'asc' ? 1 : -1;
    list.sort(function (a, b) {
      var av, bv;
      switch (state.sort) {
        case 'recent':
          av = times[K.normKey(a.name)] || 0; bv = times[K.normKey(b.name)] || 0;
          if (!av !== !bv) return av ? -1 : 1;              // medicines with no known stock date always go last
          break;
        case 'stock': av = a.stockSellable; bv = b.stockSellable; break;
        case 'value': av = a.stockValue; bv = b.stockValue; break;
        case 'retail': av = a.retail; bv = b.retail; break;
        case 'expiry': av = a.nearestExpiry || '9999'; bv = b.nearestExpiry || '9999'; break;
        case 'company': av = K.norm(a.manufacturer); bv = K.norm(b.manufacturer); break;
        default: av = K.norm(a.name); bv = K.norm(b.name);
      }
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      var an = K.norm(a.name), bn = K.norm(b.name);          // tie-break: name A → Z
      return an < bn ? -1 : an > bn ? 1 : 0;
    });
    return list;
  }

  function batchRows() {
    var q = K.norm(state.q);
    var t = D.today();
    return D.stock.all().filter(function (b) {
      if (state.status === 'expired' && !(b.expiry && K.daysUntil(b.expiry, t) < 0)) return false;
      if (state.status === 'expiring' && !(b.expiry && K.daysUntil(b.expiry, t) >= 0 && K.daysUntil(b.expiry, t) <= D.settings.get().expiryWarningDays)) return false;
      if (state.company && b.company !== state.company) return false;
      if (q) {
        var hay = K.norm([b.name, b.batch, b.company, b.supplier].join(' '));
        if (hay.indexOf(q) === -1) return false;
      }
      return K.num(b.quantity, 0) > 0 || state.status === 'all';
    }).sort(function (a, b) {
      if (!a.expiry) return 1;
      if (!b.expiry) return -1;
      return a.expiry.localeCompare(b.expiry);
    });
  }

  function render(view, params) {
    viewRef = view;
    if (params && params.q) { state.q = params.q; state.page = 1; state.tab = 'medicines'; }
    var m = C.metrics();
    var meds = medicineRows();
    curList = meds;
    var batches = batchRows();
    var ledger = D.stock.ledger(100);
    var tabCount = { medicines: D.catalog.all().length, batches: D.stock.all().length, ledger: ledger.length };

    view.innerHTML =
      '<div class="page-head"><div><div class="eyebrow">' + S.icon('package', 'icon-sm') + ' Stock</div>' +
      '<h2>Inventory</h2><p class="lede">Medicines, batches and every stock movement in one place.</p></div>' +
      '<div class="head-actions"><button class="btn btn-outline" id="invExport">' + S.icon('download') + ' Export</button>' +
      '<button class="btn btn-outline" id="invBatch">' + S.icon('plus') + ' Add batch</button>' +
      '<button class="btn btn-primary" id="invNew">' + S.icon('plus') + ' Add medicine</button></div></div>' +

      '<div class="rep-summary">' +
      S.stat('Medicines', String(m.medicines), D.catalog.count() + ' catalog entries', 'pill', 'info') +
      S.stat('Stock value', S.money(m.stockValue), S.qty(m.stockUnits) + ' units', 'wallet', 'success') +
      S.stat('Low / out of stock', m.lowStock.length + ' / ' + m.outOfStock.length, 'reorder attention', 'alert', 'warning') +
      S.stat('Expiring soon', String(m.expiring.length), m.expired.length + ' already expired', 'hourglass', 'danger') +
      '</div>' +

      '<div class="tabs" role="tablist">' +
      tab('medicines', 'Medicines', tabCount.medicines) + tab('batches', 'Batches', tabCount.batches) + tab('ledger', 'Stock movements', tabCount.ledger) +
      '</div>' +

      '<div class="toolbar"><div class="toolbar-row">' +
      '<div class="field grow"><label for="invSearch">Search</label><div class="search-wrap">' + S.icon('search') +
      '<input class="input" id="invSearch" type="search" placeholder="Medicine, generic, company, batch…" value="' + S.esc(state.q) + '"></div></div>' +
      '<div class="field"><label for="invCompany">Company</label><select class="select" id="invCompany"><option value="">All companies</option>' +
      companies().map(function (c) { return '<option' + (state.company === c ? ' selected' : '') + '>' + S.esc(c) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="invStatus">Status</label><select class="select" id="invStatus">' +
      [['all', 'All stock'], ['in', 'In stock'], ['low', 'Low stock'], ['out', 'Out of stock'], ['expired', 'Expired batches'], ['expiring', 'Expiring soon']].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      (state.tab === 'medicines' ? '<div class="field"><label for="invSort">Sort by</label><select class="select" id="invSort">' + sortOptions() + '</select></div>' : '') +
      '<button class="btn btn-ghost" id="invClear">Clear</button>' +
      '</div></div>' +

      (state.tab === 'medicines' ? selectionBar(meds) + medicinesTable(meds) : state.tab === 'batches' ? batchesTable(batches) : ledgerTable(ledger));

    view.querySelectorAll('[data-tab]').forEach(function (b) {
      b.addEventListener('click', function () { state.tab = b.dataset.tab; state.page = 1; render(view); });
    });
    var search = document.getElementById('invSearch');
    search.addEventListener('input', U.debounce(function () { state.q = search.value; state.page = 1; render(view); }, 200));
    document.getElementById('invCompany').addEventListener('change', function () { state.company = this.value; state.page = 1; render(view); });
    document.getElementById('invStatus').addEventListener('change', function () { state.status = this.value; state.page = 1; render(view); });
    var sortSel = document.getElementById('invSort');
    if (sortSel) sortSel.addEventListener('change', function () {
      var parts = this.value.split(':');
      state.sort = parts[0]; state.dir = parts[1] || 'asc'; state.page = 1; render(view);
    });
    document.getElementById('invClear').addEventListener('click', function () {
      state.q = ''; state.company = ''; state.status = 'all'; state.page = 1; render(view);
    });
    document.getElementById('invNew').addEventListener('click', function () { openMedicineForm(null); });
    document.getElementById('invBatch').addEventListener('click', function () { openBatchForm(null); });
    document.getElementById('invExport').addEventListener('click', exportInventory);
    if (params && params.action === 'new') { params.action = ''; openMedicineForm(null); }

    bindRows(view);
  }

  function sortOptions() {
    var cur = state.sort + ':' + state.dir;
    var found = SORTS.some(function (o) { return o[0] === cur; });
    return (found ? '' : '<option value="' + cur + '" selected>Custom order</option>') + SORTS.map(function (o) {
      return '<option value="' + o[0] + '"' + (o[0] === cur ? ' selected' : '') + '>' + o[1] + '</option>';
    }).join('');
  }

  function tab(key, label, count) {
    return '<button class="tab" role="tab" data-tab="' + key + '" aria-selected="' + (state.tab === key) + '">' +
      S.esc(label) + ' <span class="count">' + count + '</span></button>';
  }

  function medicinesTable(list) {
    var total = list.length;
    var pages = Math.max(1, Math.ceil(total / state.size));
    if (state.page > pages) state.page = pages;
    var start = (state.page - 1) * state.size;
    var page = list.slice(start, start + state.size);
    curPageIds = page.map(function (m) { return m.id; });
    return '<div class="table-card"><div class="table-wrap"><table class="grid">' +
      '<thead><tr><th style="width:34px"><input type="checkbox" id="invSelAll" aria-label="Select all on this page"></th><th class="sortable" data-sort="name">Medicine <span class="sort-ind">' + sortInd('name') + '</span></th>' +
      '<th class="sortable" data-sort="company">Company <span class="sort-ind">' + sortInd('company') + '</span></th>' +
      '<th class="num">Pack</th><th class="num">Cost</th><th class="num sortable" data-sort="retail">Retail <span class="sort-ind">' + sortInd('retail') + '</span></th><th class="num">Margin</th>' +
      '<th class="num sortable" data-sort="stock">Stock <span class="sort-ind">' + sortInd('stock') + '</span></th>' +
      '<th class="sortable" data-sort="expiry">Nearest expiry <span class="sort-ind">' + sortInd('expiry') + '</span></th>' +
      '<th style="width:150px"></th></tr></thead><tbody>' +
      (page.length ? page.map(function (m) {
        var tone = m.outOfStock ? 'danger' : (m.lowStock ? 'warn' : 'good');
        var exp = m.nearestExpiry ? (m.nearestDays < 0 ? 'expired' : m.nearestDays <= D.settings.get().expiryWarningDays ? 'soon' : 'ok') : 'none';
        return '<tr data-med="' + S.esc(m.id) + '"' + (state.sel[m.id] ? ' style="background:var(--sky-light)"' : '') + '>' +
          '<td class="sel-cell" data-label="Select" style="width:34px"><input type="checkbox" data-sel="' + S.esc(m.id) + '"' + (state.sel[m.id] ? ' checked' : '') + ' aria-label="Select ' + S.esc(m.name) + '"></td>' +
          '<td class="cell-name" data-label="Medicine"><div class="cell-main"><span class="name">' + S.esc(m.name) + '</span>' +
          '<div class="sub">' + S.esc([m.genericName, m.virtual ? 'not in catalog' : '', state.sort === 'recent' && curTimes[K.normKey(m.name)] ? 'latest stock ' + S.date(new Date(curTimes[K.normKey(m.name)]).toISOString().slice(0, 10)) : ''].filter(Boolean).join(' · ') || '—') + '</div></div></td>' +
          '<td data-label="Company">' + S.esc(m.manufacturer || '—') + '</td>' +
          '<td class="num" data-label="Pack">' + (m.packSize > 1 ? S.qty(m.packSize) : '—') + '</td>' +
          '<td class="num" data-label="Cost">' + S.money(m.netCost) + '</td>' +
          '<td class="num" data-label="Retail">' + S.money(m.retail) + '</td>' +
          '<td class="num" data-label="Margin"><span class="' + (m.marginPct < 0 ? 'text-danger' : '') + '">' + (m.retail > 0 ? m.marginPct.toFixed(1) : '0') + '%</span></td>' +
          '<td class="num" data-label="Stock"><span class="' + (tone === 'danger' ? 'stock-danger' : tone === 'warn' ? 'stock-warn' : 'stock-good') + '" style="font-weight:700">' + S.qty(m.stockSellable) + '</span>' +
          (m.expiredQty ? '<div class="sub text-danger">' + S.qty(m.expiredQty) + ' expired</div>' : '') + '</td>' +
          '<td data-label="Expiry">' + (m.nearestExpiry ? '<span class="expiry-chip ' + exp + '">' + S.date(m.nearestExpiry) + '</span>' + (m.nearestDays != null ? '<div class="sub">' + (m.nearestDays < 0 ? Math.abs(m.nearestDays) + ' d ago' : m.nearestDays + ' d left') + '</div>' : '') : '<span class="expiry-chip none">No date</span>') + '</td>' +
          '<td class="cell-actions"><button class="btn btn-sm btn-icon btn-ghost" data-edit="' + S.esc(m.id) + '" title="Edit">' + S.icon('edit', 'icon-sm') + '</button>' +
          '<button class="btn btn-sm btn-icon btn-ghost" data-addbatch="' + S.esc(m.name) + '" title="Add batch">' + S.icon('plus', 'icon-sm') + '</button>' +
          '<button class="btn btn-sm btn-icon btn-ghost" data-sell="' + S.esc(m.id) + '" title="Sell">' + S.icon('cart', 'icon-sm') + '</button>' +
          '<button class="btn btn-sm btn-icon btn-ghost" data-del="' + S.esc(m.id) + '" title="Delete" aria-label="Delete ' + S.esc(m.name) + '" style="color:var(--danger)">' + trashIcon() + '</button></td></tr>';
      }).join('') : '<tr><td colspan="10">' + S.empty('package', 'No medicines match', 'Adjust the search or add a medicine.') + '</td></tr>') +
      '</tbody></table></div>' + pager(total, state.page, pages, 'inventory') + '</div>';
  }

  function batchesTable(list) {
    var total = list.length;
    var pages = Math.max(1, Math.ceil(total / state.size));
    if (state.page > pages) state.page = pages;
    var start = (state.page - 1) * state.size;
    var page = list.slice(start, start + state.size);
    var t = D.today();
    return '<div class="table-card"><div class="table-wrap"><table class="grid">' +
      '<thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th class="num">Qty</th><th class="num">Cost</th><th class="num">Value</th><th>Supplier</th><th style="width:70px"></th></tr></thead><tbody>' +
      (page.length ? page.map(function (b) {
        var days = b.expiry ? K.daysUntil(b.expiry, t) : null;
        var tone = days == null ? 'none' : days < 0 ? 'expired' : days <= D.settings.get().expiryWarningDays ? 'soon' : 'ok';
        var key = S.esc(b.name) + '|' + S.esc(b.batch || '') + '|' + S.esc(b.expiry || '');
        return '<tr>' +
          '<td class="cell-name" data-label="Medicine"><div class="cell-main"><span class="name">' + S.esc(b.name) + '</span><div class="sub">' + S.esc(b.company || '') + '</div></div></td>' +
          '<td class="mono" data-label="Batch">' + S.esc(b.batch || '—') + '</td>' +
          '<td data-label="Expiry">' + (b.expiry ? '<span class="expiry-chip ' + tone + '">' + S.date(b.expiry) + '</span>' + (days != null ? '<div class="sub">' + (days < 0 ? Math.abs(days) + ' d ago' : days + ' d left') + '</div>' : '') : '<span class="expiry-chip none">No date</span>') + '</td>' +
          '<td class="num" data-label="Qty">' + S.qty(b.quantity) + '</td>' +
          '<td class="num" data-label="Cost">' + S.money(b.unitCost) + '</td>' +
          '<td class="num" data-label="Value">' + S.money(K.num(b.quantity, 0) * K.num(b.unitCost, 0)) + '</td>' +
          '<td data-label="Supplier">' + S.esc(b.supplier || '—') + '</td>' +
          '<td class="cell-actions"><button class="btn btn-sm btn-icon btn-ghost" data-adjust="' + key + '" title="Adjust stock">' + S.icon('sliders', 'icon-sm') + '</button></td></tr>';
      }).join('') : '<tr><td colspan="8">' + S.empty('layers', 'No batches found', 'Receive stock or adjust the filters.') + '</td></tr>') +
      '</tbody></table></div>' + pager(total, state.page, pages, 'inventory') + '</div>';
  }

  function ledgerTable(list) {
    return '<div class="table-card"><div class="table-wrap"><table class="grid">' +
      '<thead><tr><th>Date</th><th>Medicine</th><th>Type</th><th class="num">Qty</th><th class="num">Balance</th><th>Reason</th><th>Note</th></tr></thead><tbody>' +
      (list.length ? list.map(function (l) {
        return '<tr><td data-label="Date">' + S.dateTime(l.date) + '</td>' +
          '<td data-label="Medicine">' + S.esc(l.medicineName) + '</td>' +
          '<td data-label="Type">' + (l.direction === 'in' ? '<span class="badge badge-success">In</span>' : '<span class="badge badge-danger">Out</span>') + '</td>' +
          '<td class="num" data-label="Qty">' + S.qty(l.qty) + '</td>' +
          '<td class="num" data-label="Balance">' + S.qty(l.newBalance) + '</td>' +
          '<td data-label="Reason">' + S.esc(l.reason || '—') + '</td>' +
          '<td data-label="Note">' + S.esc(l.note || '—') + '</td></tr>';
      }).join('') : '<tr><td colspan="7">' + S.empty('activity', 'No stock movements yet', 'Purchases, sales and adjustments appear here.') + '</td></tr>') +
      '</tbody></table></div></div>';
  }

  function selectionBar(list) {
    var n = selIds().length;
    if (!n) return '';
    var allMatching = list.length > 0 && list.every(function (m) { return state.sel[m.id]; });
    return '<div class="sel-bar" role="region" aria-label="Selected medicines" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 14px;margin-bottom:10px;background:var(--sky-light);border:1px solid var(--sky);border-radius:10px">' +
      '<strong>' + n + ' selected</strong>' +
      (!allMatching && list.length > n ? '<button class="btn btn-sm btn-ghost" id="invSelAllMatch">Select all ' + list.length + ' matching</button>' : '') +
      '<button class="btn btn-sm btn-ghost" id="invSelClear">Clear selection</button>' +
      '<span style="flex:1"></span>' +
      '<button class="btn btn-sm" id="invDelSel" style="background:var(--danger);color:#fff;border-color:var(--danger)">' + trashIcon() + ' Delete selected</button></div>';
  }

  /** Confirm, then delete one or many medicines (and their stock) everywhere. */
  function confirmDelete(ids) {
    var pv = D.catalog.deletePreview(ids);
    if (!pv.count) { U.toast('Nothing to delete', { type: 'warning' }); return; }
    var shown = pv.names.slice(0, 5).join(', ') + (pv.names.length > 5 ? ' and ' + (pv.names.length - 5) + ' more' : '');
    var message = (pv.count === 1 ? shown : pv.count + ' medicines (' + shown + ')') + ' will be removed from the catalog' +
      (pv.batches ? ', together with ' + pv.batches + ' stock batch' + (pv.batches === 1 ? '' : 'es') + ' (' + S.qty(pv.units) + ' units)' : '') +
      '. Past sales are kept. This cannot be undone.';
    U.confirm({
      title: pv.count === 1 ? 'Delete this medicine?' : 'Delete ' + pv.count + ' medicines?',
      message: message, danger: true, confirmLabel: pv.count === 1 ? 'Delete medicine' : 'Delete ' + pv.count
    }).then(function (ok) {
      if (!ok) return;
      var res = D.catalog.removeMany(ids);
      if (!res.ok) { U.toast('Nothing was deleted', { type: 'warning' }); return; }
      ids.forEach(function (id) { delete state.sel[id]; });
      U.toast(res.removed === 1 ? 'Medicine deleted' : res.removed + ' medicines deleted', {
        type: 'success', message: res.batches ? res.batches + ' stock batch' + (res.batches === 1 ? '' : 'es') + ' removed too' : ''
      });
      if (viewRef) render(viewRef);
    });
  }

  function bindSelection(view) {
    view.querySelectorAll('[data-sel]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        if (cb.checked) state.sel[cb.dataset.sel] = true; else delete state.sel[cb.dataset.sel];
        render(view);
      });
    });
    var all = document.getElementById('invSelAll');
    if (all) {
      var n = curPageIds.filter(function (id) { return state.sel[id]; }).length;
      all.checked = n > 0 && n === curPageIds.length;
      all.indeterminate = n > 0 && n < curPageIds.length;
      all.addEventListener('change', function () {
        curPageIds.forEach(function (id) { if (all.checked) state.sel[id] = true; else delete state.sel[id]; });
        render(view);
      });
    }
    var more = document.getElementById('invSelAllMatch');
    if (more) more.addEventListener('click', function () { curList.forEach(function (m) { state.sel[m.id] = true; }); render(view); });
    var clear = document.getElementById('invSelClear');
    if (clear) clear.addEventListener('click', function () { state.sel = {}; render(view); });
    var delSel = document.getElementById('invDelSel');
    if (delSel) delSel.addEventListener('click', function () { confirmDelete(selIds()); });
    view.querySelectorAll('[data-del]').forEach(function (btn) {
      btn.addEventListener('click', function (e) { e.stopPropagation(); confirmDelete([btn.dataset.del]); });
    });
  }

  function pager(total, page, pages, ns) {
    if (!total) return '';
    var from = (page - 1) * state.size + 1, to = Math.min(total, page * state.size);
    return '<div class="pager"><div class="info">Showing <strong>' + from + '–' + to + '</strong> of <strong>' + total + '</strong></div>' +
      '<div class="pages"><button data-page="' + (page - 1) + '"' + (page === 1 ? ' disabled' : '') + '>‹</button>' +
      '<button aria-current="page">' + page + '</button>' +
      '<button data-page="' + (page + 1) + '"' + (page === pages ? ' disabled' : '') + '>›</button></div></div>';
  }

  function bindRows(view) {
    view.querySelectorAll('[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () {
        var key = th.dataset.sort;
        if (state.sort === key) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
        else { state.sort = key; state.dir = key === 'name' || key === 'company' || key === 'expiry' ? 'asc' : 'desc'; }
        state.tab = 'medicines';
        render(view);
      });
    });
    view.querySelectorAll('[data-page]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.page = +btn.dataset.page; render(view); });
    });
    view.querySelectorAll('[data-med]').forEach(function (tr) {
      tr.addEventListener('click', function (e) {
        if (e.target.closest('[data-edit],[data-addbatch],[data-sell],[data-del],[data-sel],.sel-cell')) return;
        openMedicineDetail(tr.dataset.med);
      });
    });
    view.querySelectorAll('[data-edit]').forEach(function (btn) {
      btn.addEventListener('click', function (e) { e.stopPropagation(); openMedicineForm(btn.dataset.edit); });
    });
    view.querySelectorAll('[data-addbatch]').forEach(function (btn) {
      btn.addEventListener('click', function (e) { e.stopPropagation(); openBatchForm(btn.dataset.addbatch); });
    });
    view.querySelectorAll('[data-sell]').forEach(function (btn) {
      btn.addEventListener('click', function (e) { e.stopPropagation(); PMS.billing.addMedicine(btn.dataset.sell); PMS.router.go('billing'); });
    });
    view.querySelectorAll('[data-adjust]').forEach(function (btn) {
      btn.addEventListener('click', function () { openAdjust(btn.dataset.adjust); });
    });
    bindSelection(view);
  }

  /* ------------------------------------------------------------------ *
   * Medicine form
   * ------------------------------------------------------------------ */
  function openMedicineForm(id) {
    var med = id ? D.catalog.byId(id) : null;
    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel">' +
      '<div class="modal-head"><div><h3>' + (med ? 'Edit medicine' : 'Add medicine') + '</h3><div class="sub">Catalog details and pricing</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body"><form id="medForm"><div class="form-grid">' +
      '<div class="field full"><label for="medName">Medicine name *</label><input class="input" id="medName" required value="' + S.esc(med ? med.name : '') + '"></div>' +
      '<div class="field"><label for="medGeneric">Generic name</label><input class="input" id="medGeneric" value="' + S.esc(med ? med.genericName : '') + '"></div>' +
      '<div class="field"><label for="medCompany">Manufacturer / company</label><input class="input" id="medCompany" value="' + S.esc(med ? med.manufacturer : '') + '"></div>' +
      '<div class="field"><label for="medPack">Pack size (units per pack)</label><input class="input" id="medPack" type="number" min="1" step="1" value="' + (med ? med.packSize : 1) + '"></div>' +
      '<div class="field"><label for="medBarcode">Barcode</label><input class="input" id="medBarcode" value="' + S.esc(med ? med.barcode : '') + '"></div>' +
      '<div class="field"><label for="medCost">Purchase cost (per unit)</label><input class="input" id="medCost" type="number" min="0" step="0.01" value="' + (med ? med.netCost : 0) + '"></div>' +
      '<div class="field"><label for="medRetail">Retail price (per unit)</label><input class="input" id="medRetail" type="number" min="0" step="0.01" value="' + (med ? med.retail : 0) + '"></div>' +
      '<div class="field"><label for="medReorder">Reorder level</label><input class="input" id="medReorder" type="number" min="0" step="1" value="' + (med && isFinite(med.reorderLevel) ? med.reorderLevel : '') + '" placeholder="' + D.settings.get().lowStockThreshold + '"></div>' +
      '</div>' +
      '<div class="help">Pack size is used when selling a whole pack (price = unit retail × pack size). Leave reorder level blank to use the global threshold.</div>' +
      '</form></div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close>Cancel</button><button class="btn btn-primary" id="medSave">' + S.icon('save') + ' Save medicine</button></div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });
    el.querySelector('#medSave').addEventListener('click', function () {
      var name = el.querySelector('#medName').value.trim();
      if (!name) { U.toast('Medicine name is required', { type: 'error' }); return; }
      var newCost = K.num(el.querySelector('#medCost').value, 0), newRetail = K.num(el.querySelector('#medRetail').value, 0);
      var priceEdited = !!med && !med.virtual && (Math.abs(newRetail - K.num(med.retail, 0)) > 1e-9 || Math.abs(newCost - K.num(med.netCost, 0)) > 1e-9);
      D.catalog.upsert({
        id: med && !med.virtual ? med.id : undefined,
        name: name,
        genericName: el.querySelector('#medGeneric').value.trim(),
        manufacturer: el.querySelector('#medCompany').value.trim(),
        packSize: Math.max(1, K.num(el.querySelector('#medPack').value, 1)),
        barcode: el.querySelector('#medBarcode').value.trim(),
        netCost: newCost,
        retail: newRetail,
        reorderLevel: el.querySelector('#medReorder').value === '' ? NaN : K.num(el.querySelector('#medReorder').value, NaN),
        // a hand-typed price is "the price as of today": an older price list imported later must not overwrite it
        priceDate: priceEdited ? D.today() : (med && med.priceDate) || ''
      });
      // a manual retail change applies to everything on the shelf (batches stop using their old own price)
      if (priceEdited && Math.abs(newRetail - K.num(med.retail, 0)) > 1e-9) D.stock.clearOwnRetail(name);
      destroy();
      U.toast(med ? 'Medicine updated' : 'Medicine added', { type: 'success', message: name });
      if (viewRef) render(viewRef);
    });
  }

  /* ------------------------------------------------------------------ *
   * Batch form
   * ------------------------------------------------------------------ */
  function openBatchForm(name) {
    var meds = D.catalog.all();
    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel">' +
      '<div class="modal-head"><div><h3>Add stock batch</h3><div class="sub">New batch received into the shelf</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body"><div class="form-grid">' +
      '<div class="field full"><label for="batName">Medicine *</label><input class="input" id="batName" list="batMedList" value="' + S.esc(name || '') + '" placeholder="Start typing…">' +
      '<datalist id="batMedList">' + meds.slice(0, 500).map(function (m) { return '<option value="' + S.esc(m.name) + '">'; }).join('') + '</datalist></div>' +
      '<div class="field"><label for="batBatch">Batch number</label><input class="input" id="batBatch" placeholder="e.g. A123"></div>' +
      '<div class="field"><label for="batExpiry">Expiry date *</label><input class="input" id="batExpiry" type="date"></div>' +
      '<div class="field"><label for="batQty">Quantity *</label><input class="input" id="batQty" type="number" min="1" step="1" value="1"></div>' +
      '<div class="field"><label for="batCost">Unit cost</label><input class="input" id="batCost" type="number" min="0" step="0.01" value="0"></div>' +
      '<div class="field"><label for="batInvoice">Invoice / purchase date</label><input class="input" id="batInvoice" type="date" value="' + D.today() + '"></div>' +
      '<div class="field"><label for="batSupplier">Supplier</label><input class="input" id="batSupplier" list="batSupList"><datalist id="batSupList">' +
      D.suppliers.all().map(function (s) { return '<option value="' + S.esc(s.name) + '">'; }).join('') + '</datalist></div>' +
      '<div class="field"><label for="batCompany">Company</label><input class="input" id="batCompany"></div>' +
      '</div><div class="help">Adding a batch never overwrites an existing one — matching medicine + batch + expiry is merged with a weighted cost.</div></div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close>Cancel</button><button class="btn btn-primary" id="batSave">' + S.icon('save') + ' Add batch</button></div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });
    var nameInput = el.querySelector('#batName');
    nameInput.addEventListener('change', function () {
      var med = D.catalog.byName(nameInput.value);
      if (!med) return;
      el.querySelector('#batCost').value = med.netCost;
      el.querySelector('#batCompany').value = med.manufacturer || '';
    });
    el.querySelector('#batSave').addEventListener('click', function () {
      var nm = nameInput.value.trim();
      var expiry = el.querySelector('#batExpiry').value;
      var qty = K.num(el.querySelector('#batQty').value, 0);
      if (!nm) { U.toast('Choose a medicine', { type: 'error' }); return; }
      if (!expiry) { U.toast('Expiry date is required', { type: 'error' }); return; }
      if (!(qty > 0)) { U.toast('Quantity must be greater than zero', { type: 'error' }); return; }
      try {
        D.stock.add({
          name: nm, batch: el.querySelector('#batBatch').value.trim(), expiry: expiry,
          quantity: qty, cost: K.num(el.querySelector('#batCost').value, 0),
          supplier: el.querySelector('#batSupplier').value.trim(), company: el.querySelector('#batCompany').value.trim(),
          invoiceDate: el.querySelector('#batInvoice').value || D.today()
        });
        destroy();
        U.toast('Batch added', { type: 'success', message: nm + ' · ' + S.qty(qty) + ' units' });
        if (viewRef) render(viewRef);
      } catch (e) {
        U.toast('Could not add batch', { type: 'error', message: e.message });
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Stock adjustment
   * ------------------------------------------------------------------ */
  function openAdjust(key) {
    var parts = key.split('|');
    var record = D.stock.all().filter(function (b) {
      return b.name === parts[0] && (b.batch || '') === parts[1] && (b.expiry || '') === parts[2];
    })[0];
    if (!record) { U.toast('Batch not found', { type: 'error' }); return; }
    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel">' +
      '<div class="modal-head"><div><h3>Adjust stock</h3><div class="sub">' + S.esc(record.name) + ' · batch ' + S.esc(record.batch || '—') + '</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body">' +
      '<div class="card card-pad" style="background:var(--surface-2);margin-bottom:12px"><div class="row" style="justify-content:space-between">' +
      '<span class="muted">On hand</span><strong style="font-size:18px">' + S.qty(record.quantity) + ' units</strong></div>' +
      '<div class="row" style="justify-content:space-between;margin-top:4px"><span class="muted">Expiry</span><strong>' + (record.expiry ? S.date(record.expiry) : '—') + '</strong></div></div>' +
      '<div class="form-grid">' +
      '<div class="field"><label for="adjDir">Movement</label><select class="select" id="adjDir"><option value="in">Stock in (+)</option><option value="out">Stock out (−)</option></select></div>' +
      '<div class="field"><label for="adjQty">Quantity *</label><input class="input" id="adjQty" type="number" min="0.01" step="1" value="1"></div>' +
      '<div class="field full"><label for="adjReason">Reason</label><select class="select" id="adjReason">' +
      ['Physical count adjustment', 'Purchase received', 'Damaged / expired write-off', 'Return to supplier', 'Customer return', 'Other'].map(function (r) { return '<option>' + r + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field full"><label for="adjNote">Note</label><input class="input" id="adjNote" placeholder="Optional"></div>' +
      '</div></div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close>Cancel</button><button class="btn btn-primary" id="adjSave">' + S.icon('check') + ' Save adjustment</button></div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });
    el.querySelector('#adjSave').addEventListener('click', function () {
      var dir = el.querySelector('#adjDir').value;
      var qty = K.num(el.querySelector('#adjQty').value, 0);
      if (!(qty > 0)) { U.toast('Enter a quantity', { type: 'error' }); return; }
      var delta = dir === 'in' ? qty : -qty;
      U.confirm({
        title: (dir === 'in' ? 'Add ' : 'Remove ') + S.qty(qty) + ' units?',
        message: record.name + ' · batch ' + (record.batch || '—') + '. This writes a stock movement to the ledger.',
        danger: dir === 'out', confirmLabel: dir === 'in' ? 'Add stock' : 'Remove stock'
      }).then(function (ok) {
        if (!ok) return;
        var res = D.stock.adjust(record, delta, el.querySelector('#adjReason').value, el.querySelector('#adjNote').value.trim());
        if (!res.ok) { U.toast('Adjustment failed', { type: 'error', message: res.message }); return; }
        destroy();
        U.toast('Stock adjusted', { type: 'success', message: record.name + ' · ' + (delta > 0 ? '+' : '') + S.qty(delta) });
        if (viewRef) render(viewRef);
      });
    });
  }

  /* ------------------------------------------------------------------ *
   * Medicine detail
   * ------------------------------------------------------------------ */
  function openMedicineDetail(id) {
    var med = D.catalog.byId(id);
    if (!med) return;
    var batches = D.stock.byName(med.name);
    var sales = [];
    C.sales().forEach(function (s) {
      (s.items || []).forEach(function (it) {
        if (K.normKey(it.name) === K.normKey(med.name)) sales.push({ sale: s, item: it });
      });
    });
    sales = sales.slice(0, 8);
    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel wide">' +
      '<div class="modal-head"><div><h3>' + S.esc(med.name) + '</h3><div class="sub">' + S.esc([med.genericName, med.manufacturer].filter(Boolean).join(' · ') || 'No generic or company') + '</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body">' +
      '<div class="two-col">' +
      '<div class="card card-pad"><div class="form-section-title">Stock</div>' +
      '<div class="stat-row"><span class="lbl">Sellable</span><span class="val">' + S.qty(med.stockSellable) + '</span></div>' +
      '<div class="stat-row"><span class="lbl">Expired</span><span class="val">' + S.qty(med.expiredQty) + '</span></div>' +
      '<div class="stat-row"><span class="lbl">Stock value</span><span class="val">' + S.money(med.stockValue) + '</span></div>' +
      '<div class="stat-row"><span class="lbl">Nearest expiry</span><span class="val">' + (med.nearestExpiry ? S.date(med.nearestExpiry) : '—') + '</span></div>' +
      '</div>' +
      '<div class="card card-pad"><div class="form-section-title">Pricing</div>' +
      '<div class="stat-row"><span class="lbl">Purchase cost</span><span class="val">' + S.money(med.netCost) + '</span></div>' +
      '<div class="stat-row"><span class="lbl">Retail</span><span class="val">' + S.money(med.retail) + '</span></div>' +
      '<div class="stat-row"><span class="lbl">Margin</span><span class="val">' + (med.retail > 0 ? med.marginPct.toFixed(1) : '0') + '%</span></div>' +
      '<div class="stat-row"><span class="lbl">Pack size</span><span class="val">' + (med.packSize > 1 ? S.qty(med.packSize) : '—') + '</span></div>' +
      '</div></div>' +
      '<div class="form-section-title" style="margin-top:14px">Batches</div>' +
      '<div class="table-wrap" style="border:1px solid var(--gray-200);border-radius:10px"><table class="grid"><thead><tr><th>Batch</th><th>Expiry</th><th class="num">Qty</th><th class="num">Cost</th><th>Supplier</th></tr></thead><tbody>' +
      (batches.length ? batches.map(function (b) {
        var days = b.expiry ? K.daysUntil(b.expiry, D.today()) : null;
        return '<tr><td class="mono">' + S.esc(b.batch || '—') + '</td><td>' + (b.expiry ? S.date(b.expiry) : '—') + (days != null ? ' <span class="sub">(' + (days < 0 ? 'expired' : days + ' d') + ')</span>' : '') + '</td><td class="num">' + S.qty(b.quantity) + '</td><td class="num">' + S.money(b.unitCost) + '</td><td>' + S.esc(b.supplier || '—') + '</td></tr>';
      }).join('') : '<tr><td colspan="5" class="muted" style="padding:14px">No batches on hand.</td></tr>') +
      '</tbody></table></div>' +
      (sales.length ? '<div class="form-section-title" style="margin-top:14px">Recent sales</div><div class="table-wrap" style="border:1px solid var(--gray-200);border-radius:10px"><table class="grid"><thead><tr><th>Date</th><th>Invoice</th><th class="num">Qty</th><th class="num">Price</th></tr></thead><tbody>' +
        sales.map(function (x) { return '<tr><td>' + S.dateTime(x.sale.datetime) + '</td><td>' + S.esc(x.sale.invoiceNo || '') + '</td><td class="num">' + S.qty(x.item.quantity) + '</td><td class="num">' + S.money(x.item.unitPriceUsed) + '</td></tr>'; }).join('') +
        '</tbody></table></div>' : '') +
      '</div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close>Close</button>' +
      '<button class="btn btn-outline" id="detailDel" style="color:var(--danger);margin-right:auto">' + trashIcon() + ' Delete</button>' +
      '<button class="btn btn-outline" id="detailBatch">' + S.icon('plus') + ' Add batch</button>' +
      '<button class="btn btn-outline" id="detailEdit">' + S.icon('edit') + ' Edit</button>' +
      '<button class="btn btn-primary" id="detailSell">' + S.icon('cart') + ' Sell</button></div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });
    el.querySelector('#detailEdit').addEventListener('click', function () { destroy(); openMedicineForm(med.id); });
    el.querySelector('#detailDel').addEventListener('click', function () { destroy(); confirmDelete([med.id]); });
    el.querySelector('#detailBatch').addEventListener('click', function () { destroy(); openBatchForm(med.name); });
    el.querySelector('#detailSell').addEventListener('click', function () {
      destroy();
      PMS.billing.addMedicine(med.id);
      PMS.router.go('billing');
    });
  }

  function exportInventory() {
    var columns = [
      { key: 'name', label: 'Medicine', width: 32 },
      { key: 'genericName', label: 'Generic', width: 24 },
      { key: 'manufacturer', label: 'Company', width: 24 },
      { key: 'packSize', label: 'Pack', width: 8, type: 'number' },
      { key: 'netCost', label: 'Cost', width: 10, type: 'number', value: function (m) { return D.round2(m.netCost); } },
      { key: 'retail', label: 'Retail', width: 10, type: 'number', value: function (m) { return D.round2(m.retail); } },
      { key: 'stockSellable', label: 'Stock', width: 8, type: 'number' },
      { key: 'expiredQty', label: 'Expired qty', width: 10, type: 'number' },
      { key: 'stockValue', label: 'Stock value', width: 12, type: 'number', value: function (m) { return D.round2(m.stockValue); } },
      { key: 'nearestExpiry', label: 'Nearest expiry', width: 12 },
      { key: 'barcode', label: 'Barcode', width: 16 }
    ];
    U.exportXLSX({
      filename: 'inventory-' + U.stamp(), sheetName: 'Inventory',
      title: 'Inventory valuation', subtitle: D.catalog.all().length + ' medicines',
      columns: columns, rows: D.catalog.all()
    });
    U.toast('Inventory exported', { type: 'success' });
  }

  PMS.register('inventory', {
    title: 'Inventory',
    subtitle: 'Medicines, batches and stock control',
    icon: 'package',
    render: render
  });
  PMS.inventory = { refresh: function () { if (viewRef) render(viewRef); } };
})(window);
