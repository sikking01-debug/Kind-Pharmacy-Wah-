/** Purchasing: supplier invoices, stock intake and payables. */
(function (root) {
  'use strict';
  var PMS = root.PMS, K = root.KPCore, D = PMS.data, C = PMS.commerce;
  var S = PMS.shell, U = root.KPUI;
  var viewRef = null;
  var filters = { q: '', supplier: '', from: K.startOfMonthISO(D.today()), to: D.today() };
  var draft = null;

  function rows() {
    var q = K.norm(filters.q);
    return C.purchases().filter(function (p) {
      if (filters.from && (p.date || '') < filters.from) return false;
      if (filters.to && (p.date || '') > filters.to) return false;
      if (filters.supplier && p.supplier !== filters.supplier) return false;
      if (q) {
        var hay = K.norm([p.invoiceNo, p.supplier, p.note].join(' '));
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function balance(p) { return D.round2(K.num(p.total, 0) - K.num(p.paidAmount, 0) - K.num(p.credited, 0)); }

  /** Load the newest purchases / payments / stock from Google Sheets (at most every 20 s unless forced). */
  var lastLivePull = 0;
  function pullLive(force) {
    if (!(PMS.cloud && PMS.cloud.available())) return Promise.resolve(false);
    if (!force && Date.now() - lastLivePull < 20000) return Promise.resolve(false);
    lastLivePull = Date.now();
    return PMS.cloud.refresh(['PMS_Purchases', 'PMS_Payments', 'PMS_Suppliers', 'NewStockTracker', 'MedicineTracker']);
  }

  function render(view, params) {
    viewRef = view;
    var list = rows();
    var m = C.metrics();
    var totals = list.reduce(function (a, p) {
      a.total += K.num(p.total, 0);
      a.paid += K.num(p.paidAmount, 0);
      a.due += Math.max(0, balance(p));
      return a;
    }, { total: 0, paid: 0, due: 0 });

    view.innerHTML =
      '<div class="page-head"><div><div class="eyebrow">' + S.icon('truck', 'icon-sm') + ' Stock</div>' +
      '<h2>Purchasing</h2><p class="lede">Receive supplier invoices, create batches and track what you owe.</p></div>' +
      '<div class="head-actions"><button class="btn btn-outline" id="purRefresh" title="Load the latest purchases and stock from Google Sheets">' + S.icon('refresh') + ' Refresh</button>' +
      '<button class="btn btn-outline" id="purExport">' + S.icon('download') + ' Export</button>' +
      '<button class="btn btn-primary" id="purNew">' + S.icon('plus') + ' New purchase</button></div></div>' +

      '<div class="rep-summary">' +
      S.stat('Purchases', String(list.length), 'in the selected period', 'truck', 'info') +
      S.stat('Purchase value', S.money(totals.total), S.money(totals.paid) + ' paid', 'wallet', 'navy') +
      S.stat('Payable', S.money(m.payables), 'across all suppliers', 'building', 'warning') +
      S.stat('Suppliers', String(D.suppliers.all().length), 'active in the system', 'users', 'success') +
      '</div>' +

      '<div class="toolbar"><div class="toolbar-row">' +
      '<div class="field grow"><label for="purSearch">Search</label><div class="search-wrap">' + S.icon('search') +
      '<input class="input" id="purSearch" type="search" placeholder="Invoice, supplier or note…" value="' + S.esc(filters.q) + '"></div></div>' +
      '<div class="field"><label for="purSupplier">Supplier</label><select class="select" id="purSupplier"><option value="">All suppliers</option>' +
      D.suppliers.all().map(function (s) { return '<option' + (filters.supplier === s.name ? ' selected' : '') + '>' + S.esc(s.name) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="purFrom">From</label><input class="input" id="purFrom" type="date" value="' + filters.from + '"></div>' +
      '<div class="field"><label for="purTo">To</label><input class="input" id="purTo" type="date" value="' + filters.to + '"></div>' +
      '<button class="btn btn-ghost" id="purAll">All time</button>' +
      '</div></div>' +

      '<div class="table-card"><div class="table-wrap"><table class="grid">' +
      '<thead><tr><th>Date</th><th>Invoice</th><th>Supplier</th><th class="num">Items</th><th class="num">Total</th><th class="num">Paid</th><th class="num">Balance</th><th>Status</th><th style="width:90px"></th></tr></thead><tbody>' +
      (list.length ? list.map(function (p) {
        var bal = balance(p);
        var status = bal <= 0.01 ? '<span class="badge badge-success">Paid</span>' : (K.num(p.paidAmount, 0) > 0 ? '<span class="badge badge-warning">Part paid</span>' : '<span class="badge badge-danger">Unpaid</span>');
        return '<tr data-pur="' + S.esc(p.id) + '" style="cursor:pointer">' +
          '<td data-label="Date">' + S.date(p.date) + '</td>' +
          '<td data-label="Invoice"><div class="strong">' + S.esc(p.invoiceNo) + '</div><div class="sub">' + S.esc(p.note || '') + '</div></td>' +
          '<td data-label="Supplier">' + S.esc(p.supplier) + '</td>' +
          '<td class="num" data-label="Items">' + (p.lines || []).length + '</td>' +
          '<td class="num" data-label="Total">' + S.money(p.total) + '</td>' +
          '<td class="num" data-label="Paid">' + S.money(p.paidAmount) + '</td>' +
          '<td class="num" data-label="Balance">' + (bal > 0 ? '<span class="text-danger">' + S.money(bal) + '</span>' : '—') + '</td>' +
          '<td data-label="Status">' + status + '</td>' +
          '<td class="cell-actions"><button class="btn btn-sm btn-icon btn-ghost" data-view="' + S.esc(p.id) + '" aria-label="Open">' + S.icon('eye', 'icon-sm') + '</button></td></tr>';
      }).join('') : '<tr><td colspan="9">' + S.empty('truck', 'No purchases in this period', 'Receive a supplier invoice to create stock batches.', '<button class="btn btn-primary btn-sm" id="purEmptyNew" style="margin-top:8px">' + S.icon('plus', 'icon-sm') + ' New purchase</button>') + '</td></tr>') +
      '</tbody></table></div></div>';

    var search = document.getElementById('purSearch');
    search.addEventListener('input', U.debounce(function () { filters.q = search.value; render(view); }, 200));
    document.getElementById('purSupplier').addEventListener('change', function () { filters.supplier = this.value; render(view); });
    document.getElementById('purFrom').addEventListener('change', function () { filters.from = this.value; render(view); });
    document.getElementById('purTo').addEventListener('change', function () { filters.to = this.value; render(view); });
    document.getElementById('purAll').addEventListener('click', function () { filters.from = ''; filters.to = ''; render(view); });
    document.getElementById('purNew').addEventListener('click', openNew);
    document.getElementById('purExport').addEventListener('click', function () { exportPurchases(list); });
    document.getElementById('purRefresh').addEventListener('click', function () {
      var btn = this;
      btn.disabled = true;
      pullLive(true).then(function (changed) {
        U.toast(changed ? 'Updated from Google Sheets' : 'Already up to date', { type: 'success', message: changed ? 'New data was loaded' : 'Nothing new in the sheet' });
      }, function (err) {
        U.toast('Could not reach Google Sheets', { type: 'error', message: err.message });
      }).then(function () { btn.disabled = false; });
    });
    pullLive(false).catch(function (err) { console.warn('[purchases] live refresh failed:', err.message); });
    var emptyNew = document.getElementById('purEmptyNew');
    if (emptyNew) emptyNew.addEventListener('click', openNew);
    view.querySelectorAll('[data-pur]').forEach(function (tr) {
      tr.addEventListener('click', function (e) {
        if (e.target.closest('[data-view]')) return;
        openDetail(tr.dataset.pur, view);
      });
    });
    view.querySelectorAll('[data-view]').forEach(function (btn) {
      btn.addEventListener('click', function (e) { e.stopPropagation(); openDetail(btn.dataset.view, view); });
    });
    if (params && params.action === 'new') { params.action = ''; openNew(); }
  }

  function exportPurchases(list) {
    if (!list.length) { U.toast('Nothing to export', { type: 'warning' }); return; }
    U.exportXLSX({
      filename: 'purchases-' + U.stamp(), sheetName: 'Purchases',
      title: 'Purchase register', subtitle: filters.from + ' to ' + filters.to,
      columns: [
        { key: 'date', label: 'Date', width: 12 },
        { key: 'invoiceNo', label: 'Invoice', width: 20 },
        { key: 'supplier', label: 'Supplier', width: 26 },
        { key: 'subtotal', label: 'Items total', width: 12, type: 'number', value: function (p) { return D.round2(p.subtotal != null ? p.subtotal : p.total); } },
        { key: 'salesTax', label: 'Sales tax', width: 11, type: 'number', value: function (p) { return D.round2(p.taxes && p.taxes.salesTax ? p.taxes.salesTax.amount : 0); } },
        { key: 'advanceTax', label: 'Advance tax', width: 11, type: 'number', value: function (p) { return D.round2(p.taxes && p.taxes.advanceTax ? p.taxes.advanceTax.amount : 0); } },
        { key: 'withholdingTax', label: 'Withholding tax', width: 13, type: 'number', value: function (p) { var w = p.taxes && p.taxes.withholdingTax; return D.round2(w ? (w.direction === 'deduct' ? -w.amount : w.amount) : 0); } },
        { key: 'total', label: 'Invoice total', width: 13, type: 'number', value: function (p) { return D.round2(p.total); } },
        { key: 'paidAmount', label: 'Paid', width: 12, type: 'number', value: function (p) { return D.round2(p.paidAmount); } },
        { key: 'balance', label: 'Balance', width: 12, type: 'number', value: function (p) { return balance(p); } },
        { key: 'lines', label: 'Items', width: 40, value: function (p) { return (p.lines || []).map(function (l) { return l.name + ' ×' + (l.entryMode === 'pack' ? K.fmtQty(l.entryQty) + ' pack' + (l.entryQty === 1 ? '' : 's') + ' (' + K.fmtQty(l.quantity) + ' units)' : K.fmtQty(l.quantity)); }).join(', '); } }
      ],
      rows: list
    });
    U.toast('Purchases exported', { type: 'success' });
  }

  /* ------------------------------------------------------------------ *
   * New purchase
   * ------------------------------------------------------------------ */
  function taxField(id, label, extra) {
    return '<div class="field"><label for="' + id + 'V">' + label + '</label>' +
      '<div class="row" style="gap:6px"><input class="input" id="' + id + 'V" type="number" min="0" step="0.01" placeholder="0" style="flex:1;min-width:0">' +
      '<select class="select" id="' + id + 'M" style="width:72px" aria-label="' + label + ' — percent or fixed amount"><option value="percent">%</option><option value="amount">Rs</option></select></div>' +
      (extra || '') + '<div class="help" id="' + id + 'A"></div></div>';
  }

  function openNew() {
    draft = {
      supplier: '', invoiceNo: '', date: D.today(), company: '', note: '', paidAmount: 0,
      taxes: { salesTax: { mode: 'percent', value: 0 }, advanceTax: { mode: 'percent', value: 0 }, withholdingTax: { mode: 'percent', value: 0, direction: 'add' } },
      lines: [emptyLine()]
    };
    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel xl">' +
      '<div class="modal-head"><div><h3>New purchase</h3><div class="sub">Supplier invoice → stock batches</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body">' +
      '<div class="form-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">' +
      '<div class="field"><label for="pSupplier">Supplier *</label><input class="input" id="pSupplier" list="pSupList" placeholder="Distributor name">' +
      '<datalist id="pSupList">' + D.suppliers.all().map(function (s) { return '<option value="' + S.esc(s.name) + '">'; }).join('') + '</datalist></div>' +
      '<div class="field"><label for="pInvoice">Supplier invoice no. *</label><input class="input" id="pInvoice" placeholder="e.g. INV-8821"></div>' +
      '<div class="field"><label for="pDate">Date</label><input class="input" id="pDate" type="date" value="' + D.today() + '"></div>' +
      '<div class="field"><label for="pCompany">Company (optional)</label><input class="input" id="pCompany" placeholder="Manufacturer for new items"></div>' +
      '<div class="field"><label for="pPaid">Amount paid now</label><input class="input" id="pPaid" type="number" min="0" step="0.01" value="0"></div>' +
      '<div class="field"><label for="pNote">Note</label><input class="input" id="pNote" placeholder="Optional"></div>' +
      '</div>' +
      '<div class="form-section-title" style="margin-top:16px">Lines</div>' +
      '<div class="purchase-line" style="font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:var(--text-soft);font-weight:750;border-bottom:1px solid var(--gray-200)">' +
      '<div>Medicine</div><div>Batch</div><div>Expiry</div><div>Qty</div><div>Buy as</div><div>Pack size</div><div>Cost *</div><div>Retail *</div><div></div></div>' +
      '<div id="pLines"></div>' +
      '<div class="row" style="margin-top:8px"><button class="btn btn-sm btn-outline" id="pAddLine">' + S.icon('plus', 'icon-sm') + ' Add line</button></div>' +
      '<div class="form-section-title" style="margin-top:16px">Taxes <span class="muted" style="font-weight:400">(optional — leave empty if there are none)</span></div>' +
      '<div class="form-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">' +
      taxField('pTaxS', 'Sales tax') + taxField('pTaxA', 'Advance tax') +
      taxField('pTaxW', 'Withholding tax', '<select class="select" id="pTaxWD" style="margin-top:6px" aria-label="Withholding tax direction"><option value="add">Added to the invoice</option><option value="deduct">Deducted from the payment</option></select>') +
      '</div>' +
      '<div class="help">Sales tax is worked out on the items total; advance tax and withholding tax on items total + sales tax. To match a supplier invoice exactly, choose <strong>Rs</strong> and type the amount printed on it.</div>' +
      '<div class="purchase-total" style="flex-direction:column;align-items:flex-end;gap:3px"><div id="pBreakdown" class="muted" style="font-size:12px;text-align:right"></div>' +
      '<div><span>Invoice total</span> <strong id="pTotal">' + S.money(0) + '</strong></div></div>' +
      '<div class="help" style="margin-top:2px">* Cost and Retail are <strong>per unit</strong> or <strong>per pack</strong> depending on “Buy as”. Pick <em>Packs</em> to enter how many packs you received and the price of one pack — the stock is added in units and the price per unit is worked out for you.</div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close>Cancel</button>' +
      '<button class="btn btn-primary" id="pSave">' + S.icon('check') + ' Save purchase</button></div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    var $ = function (id) { return el.querySelector('#' + id); };
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); if (typeof panel !== 'undefined') panel.remove(); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });

    $('pSupplier').addEventListener('input', function () { draft.supplier = this.value; });
    $('pSupplier').addEventListener('change', function () {
      var s = D.suppliers.get(K.normKey(this.value));
      if (s) { $('pCompany').value = $('pCompany').value || ''; }
    });
    $('pInvoice').addEventListener('input', function () { draft.invoiceNo = this.value; });
    $('pDate').addEventListener('change', function () { draft.date = this.value; });
    $('pCompany').addEventListener('input', function () { draft.company = this.value; });
    $('pPaid').addEventListener('input', function () { draft.paidAmount = K.num(this.value, 0); });
    $('pNote').addEventListener('input', function () { draft.note = this.value; });
    $('pAddLine').addEventListener('click', function () { draft.lines.push(emptyLine()); renderLines(); });
    /* ---- medicine search: looks through the WHOLE catalog (name, generic name, company) ---- */
    var medIndex = D.catalog.all().map(function (m) {
      return { m: m, name: String(m.name || '').toLowerCase(), hay: [m.name, m.genericName, m.manufacturer].join(' ').toLowerCase() };
    });
    var panel = document.createElement('div');
    panel.className = 'med-suggest';
    panel.setAttribute('role', 'listbox');
    panel.hidden = true;
    document.body.appendChild(panel);
    var sg = { input: null, items: [], active: -1 };

    function searchMeds(q) {
      var tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
      if (!tokens.length) return [];
      var out = [];
      medIndex.forEach(function (e) {
        for (var i = 0; i < tokens.length; i++) if (e.hay.indexOf(tokens[i]) === -1) return;
        var rank = e.name.indexOf(tokens[0]) === 0 ? 0 : (e.name.indexOf(' ' + tokens[0]) !== -1 ? 1 : (e.name.indexOf(tokens[0]) !== -1 ? 2 : 3));
        out.push({ e: e, rank: rank });
      });
      out.sort(function (a, b) { return a.rank - b.rank || a.e.name.length - b.e.name.length || (a.e.name < b.e.name ? -1 : 1); });
      return out.slice(0, 14).map(function (x) { return x.e.m; });
    }
    function closeSuggest() { panel.hidden = true; sg.input = null; sg.items = []; sg.active = -1; }
    function paintSuggest() {
      panel.innerHTML = sg.items.length ? sg.items.map(function (m, i) {
        var sub = [m.manufacturer, m.packSize > 1 ? 'pack of ' + m.packSize : '', 'stock ' + S.qty(m.stockSellable || 0), m.retail ? S.money(m.retail) : ''].filter(Boolean).join(' · ');
        return '<div class="med-suggest-item' + (i === sg.active ? ' active' : '') + '" role="option" data-i="' + i + '"><div class="n">' + S.esc(m.name) + '</div><div class="s">' + S.esc(sub) + '</div></div>';
      }).join('') : '<div class="med-suggest-empty">No medicine matches “' + S.esc(sg.input ? sg.input.value : '') + '” — it will be added as a <strong>new medicine</strong>.</div>';
      var act = panel.querySelector('.active'); if (act && act.scrollIntoView) act.scrollIntoView({ block: 'nearest' });
    }
    function placeSuggest() {
      var r = sg.input.getBoundingClientRect();
      var h = Math.min(280, panel.scrollHeight || 120);
      panel.style.left = Math.max(8, r.left) + 'px';
      panel.style.width = Math.max(r.width, 340) + 'px';
      panel.style.top = (r.bottom + h + 12 > window.innerHeight && r.top > h + 12 ? r.top - h - 4 : r.bottom + 3) + 'px';
    }
    function openSuggest(inp) {
      var q = inp.value.trim();
      if (!q) { closeSuggest(); return; }
      sg.input = inp; sg.items = searchMeds(q); sg.active = sg.items.length ? 0 : -1;
      panel.hidden = false; paintSuggest(); placeSuggest();
    }
    function pickSuggest(m) {
      var inp = sg.input;
      if (!inp) return;
      inp.value = m.name;
      onField(inp);                                   // fills pack size, cost and retail from the catalog
      closeSuggest();
      var row = inp.closest('.purchase-line'), next = row && row.querySelector('[data-f="batch"]');
      if (next) next.focus();
    }
    panel.addEventListener('mousedown', function (e) {
      e.preventDefault();                             // keep the focus in the input
      var it = e.target.closest('.med-suggest-item');
      if (it) pickSuggest(sg.items[+it.dataset.i]);
    });
    function onSuggestKey(e) {
      if (panel.hidden || !sg.items.length) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); sg.active = (sg.active + 1) % sg.items.length; paintSuggest(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sg.active = (sg.active - 1 + sg.items.length) % sg.items.length; paintSuggest(); }
      else if (e.key === 'Enter' && sg.active >= 0) { e.preventDefault(); pickSuggest(sg.items[sg.active]); }
      else if (e.key === 'Escape') { e.stopPropagation(); closeSuggest(); }
    }
    el.addEventListener('scroll', closeSuggest, true);
    window.addEventListener('resize', closeSuggest);

    function readTaxes() {
      draft.taxes = {
        salesTax: { mode: $('pTaxSM').value, value: K.num($('pTaxSV').value, 0) },
        advanceTax: { mode: $('pTaxAM').value, value: K.num($('pTaxAV').value, 0) },
        withholdingTax: { mode: $('pTaxWM').value, value: K.num($('pTaxWV').value, 0), direction: $('pTaxWD').value }
      };
    }
    ['pTaxSV', 'pTaxSM', 'pTaxAV', 'pTaxAM', 'pTaxWV', 'pTaxWM', 'pTaxWD'].forEach(function (id) {
      $(id).addEventListener(/V$/.test(id) ? 'input' : 'change', function () { readTaxes(); updateTotal(); });
    });


    /* ---- the maths of one line: shown in whatever the user chose to buy in (units or packs) ---- */
    function round4(n) { return Math.round((n + Number.EPSILON) * 10000) / 10000; }
    function packOf(l) { var p = Math.floor(K.num(l.packSize, 1)); return p > 1 ? p : 1; }
    function factorOf(l) { return l.mode === 'pack' ? packOf(l) : 1; }
    function lineTotal(l) { return D.round2(K.num(l.qty, 0) * K.num(l.cost, 0)); }
    function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

    function infoFor(l) {
      if (!l.name && !K.num(l.cost, 0)) return { html: '', warn: false };
      var q = K.num(l.qty, 0), c = K.num(l.cost, 0), ps = packOf(l), html;
      if (l.mode === 'pack') {
        if (ps <= 1) return { html: 'Enter how many units are in one pack (Pack size) so the stock and the price per unit can be worked out.', warn: true };
        html = plural(q, 'pack') + ' × ' + ps + ' = <strong>' + S.qty(q * ps) + ' units</strong> · ' + S.money(c) + ' per pack = <strong>' + S.money(c / ps) + ' per unit</strong>';
      } else {
        html = '<strong>' + plural(q, 'unit') + '</strong> · ' + S.money(c) + ' per unit';
        if (ps > 1) html += ' = <strong>' + S.money(c * ps) + ' per pack</strong> of ' + ps + ' (' + (Math.round(q / ps * 100) / 100) + ' packs)';
      }
      var med = l.name ? D.catalog.byName(l.name) : null;
      if (med && med.packSize > 1 && ps > 1 && med.packSize !== ps) html += ' · ⚠ the catalog says ' + med.packSize + ' per pack';
      return { html: html + ' · line total <strong>' + S.money(lineTotal(l)) + '</strong>', warn: false };
    }
    function lineRow(i) { return $('pLines').querySelector('[data-line="' + i + '"]'); }
    function updateInfo(i) {
      var row = lineRow(i), box = row && row.querySelector('.pl-info');
      if (!box) return;
      var info = infoFor(draft.lines[i]);
      box.innerHTML = info.html;
      box.className = 'pl-info' + (info.warn ? ' warn' : '');
    }
    /** push the line's numbers back into its inputs (after a mode switch / catalog fill) */
    function writeInputs(i) {
      var l = draft.lines[i], row = lineRow(i);
      if (!row) return;
      ['qty', 'cost', 'retail', 'mode'].forEach(function (f) { var inp = row.querySelector('[data-f="' + f + '"]'); if (inp) inp.value = l[f]; });
      var ps = row.querySelector('[data-f="packSize"]'); if (ps) ps.value = l.packSize > 1 ? l.packSize : '';
      var unitWord = l.mode === 'pack' ? 'pack' : 'unit';
      row.querySelector('[data-f="cost"]').title = 'Cost per ' + unitWord;
      row.querySelector('[data-f="retail"]').title = 'Retail price per ' + unitWord;
    }
    /** switching Units <-> Packs keeps the money the same: quantity and prices are converted */
    function setMode(l, mode) {
      if (l.mode === mode) return;
      var ps = packOf(l);
      if (ps > 1) {
        if (mode === 'pack') {
          l.qty = Math.max(1, Math.round(K.num(l.qty, 0) / ps));
          l.cost = round4(K.num(l.cost, 0) * ps);
          l.retail = round4(K.num(l.retail, 0) * ps);
        } else {
          l.qty = K.num(l.qty, 0) * ps;
          l.cost = round4(K.num(l.cost, 0) / ps);
          l.retail = round4(K.num(l.retail, 0) / ps);
        }
      }
      l.mode = mode;
    }
    function applyCatalog(i) {
      var line = draft.lines[i], med = D.catalog.byName(line.name);
      if (!med) return;
      if (packOf(line) <= 1 && med.packSize > 1) line.packSize = med.packSize;
      var f = factorOf(line);
      if (!line.cost) line.cost = round4(med.netCost * f);
      if (!line.retail) line.retail = round4(med.retail * f);
      writeInputs(i);
    }
    function onField(inp) {
      var i = +inp.dataset.i, line = draft.lines[i];
      if (!line) return;
      var f = inp.dataset.f;
      if (f === 'mode') { setMode(line, inp.value); writeInputs(i); }
      else if (f === 'qty' || f === 'cost' || f === 'retail' || f === 'packSize') line[f] = K.num(inp.value, 0);
      else line[f] = inp.value;
      if (f === 'name') applyCatalog(i);
      updateInfo(i);
      updateTotal();
    }

    function renderLines() {
      var host = $('pLines');
      host.innerHTML = draft.lines.map(function (l, i) {
        var unitWord = l.mode === 'pack' ? 'pack' : 'unit';
        return '<div class="purchase-line" data-line="' + i + '">' +
          '<div class="field pl-name"><input class="input" data-f="name" data-i="' + i + '" value="' + S.esc(l.name) + '" placeholder="Search medicine name…" autocomplete="off"></div>' +
          '<div class="field"><input class="input" data-f="batch" data-i="' + i + '" value="' + S.esc(l.batch) + '" placeholder="Batch" maxlength="40"></div>' +
          '<div class="field"><input class="input" type="date" data-f="expiry" data-i="' + i + '" value="' + (l.expiry || '') + '"></div>' +
          '<div class="field"><input class="input" type="number" min="1" step="1" data-f="qty" data-i="' + i + '" value="' + l.qty + '" aria-label="Quantity"></div>' +
          '<div class="field"><select class="select" data-f="mode" data-i="' + i + '" aria-label="Buy as units or packs">' +
          '<option value="unit"' + (l.mode === 'pack' ? '' : ' selected') + '>Units</option><option value="pack"' + (l.mode === 'pack' ? ' selected' : '') + '>Packs</option></select></div>' +
          '<div class="field"><input class="input" type="number" min="1" step="1" data-f="packSize" data-i="' + i + '" value="' + (l.packSize > 1 ? l.packSize : '') + '" placeholder="Units/pack" aria-label="Units per pack"></div>' +
          '<div class="field"><input class="input" type="number" min="0" step="0.01" data-f="cost" data-i="' + i + '" value="' + l.cost + '" aria-label="Cost" title="Cost per ' + unitWord + '"></div>' +
          '<div class="field"><input class="input" type="number" min="0" step="0.01" data-f="retail" data-i="' + i + '" value="' + l.retail + '" aria-label="Retail" title="Retail price per ' + unitWord + '"></div>' +
          '<button class="btn btn-sm btn-icon btn-ghost pl-remove" data-rm="' + i + '" aria-label="Remove line">' + S.icon('x', 'icon-sm') + '</button>' +
          '<div class="pl-info"></div></div>';
      }).join('');
      host.querySelectorAll('[data-f]').forEach(function (inp) {
        inp.addEventListener(inp.tagName === 'SELECT' ? 'change' : 'input', function () { onField(inp); });
      });
      host.querySelectorAll('[data-f="name"]').forEach(function (inp) {
        inp.addEventListener('input', function () { openSuggest(inp); });
        inp.addEventListener('focus', function () { if (inp.value.trim()) openSuggest(inp); });
        inp.addEventListener('keydown', onSuggestKey);
        inp.addEventListener('blur', function () { setTimeout(closeSuggest, 160); });
      });
      host.querySelectorAll('[data-rm]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (draft.lines.length === 1) { draft.lines = [emptyLine()]; }
          else draft.lines.splice(+btn.dataset.rm, 1);
          renderLines();
        });
      });
      draft.lines.forEach(function (l, i) { updateInfo(i); });
      updateTotal();
    }
    function updateTotal() {
      var sub = draft.lines.reduce(function (n, l) { return n + K.num(l.qty, 0) * K.num(l.cost, 0); }, 0);
      var tx = C.purchaseTaxes(sub, draft.taxes);
      $('pTotal').textContent = S.money(tx.total);
      var parts = [];
      if (tx.salesTax || tx.advanceTax || tx.withholdingTax) {
        parts.push('Items ' + S.money(tx.subtotal));
        if (tx.salesTax) parts.push('Sales tax +' + S.money(tx.salesTax));
        if (tx.advanceTax) parts.push('Advance tax +' + S.money(tx.advanceTax));
        if (tx.withholdingTax) parts.push('Withholding tax ' + (tx.withholdingDeducted ? '−' : '+') + S.money(tx.withholdingTax));
      }
      $('pBreakdown').textContent = parts.join('  ·  ');
      $('pTaxSA').textContent = tx.salesTax ? '= ' + S.money(tx.salesTax) : '';
      $('pTaxAA').textContent = tx.advanceTax ? '= ' + S.money(tx.advanceTax) : '';
      $('pTaxWA').textContent = tx.withholdingTax ? '= ' + (tx.withholdingDeducted ? '−' : '') + S.money(tx.withholdingTax) : '';
    }
    renderLines();

    $('pSave').addEventListener('click', function () {
      draft.supplier = $('pSupplier').value.trim();
      draft.invoiceNo = $('pInvoice').value.trim();
      draft.date = $('pDate').value || D.today();
      draft.company = $('pCompany').value.trim();
      draft.note = $('pNote').value.trim();
      draft.paidAmount = K.num($('pPaid').value, 0);
      readTaxes();
      if (!draft.supplier) { U.toast('Supplier is required', { type: 'error' }); return; }
      if (!draft.invoiceNo) { U.toast('Supplier invoice number is required', { type: 'error' }); return; }
      var bad = draft.lines.filter(function (l) { return l.name && l.qty > 0 && !l.expiry; });
      if (bad.length) { U.toast('Every line needs an expiry date', { type: 'error', message: bad[0].name }); return; }
      var valid = draft.lines.filter(function (l) { return l.name && l.qty > 0; });
      if (!valid.length) { U.toast('Add at least one valid line', { type: 'error', message: 'Enter a medicine name and a quantity above zero.' }); return; }
      var noPack = valid.filter(function (l) { return l.mode === 'pack' && packOf(l) <= 1; });
      if (noPack.length) { U.toast('Enter the pack size', { type: 'error', message: noPack[0].name + ' — how many units are in one pack?' }); return; }

      // The purchase is stored in UNITS (stock, catalog and POS all work per unit):
      // packs are converted here, and the entered pack quantity / pack price are kept for the invoice total.
      var lines = valid.map(function (l) {
        var f = factorOf(l);
        return {
          name: l.name.trim(), batch: l.batch, expiry: l.expiry,
          quantity: K.num(l.qty, 0) * f,
          cost: round4(K.num(l.cost, 0) / f),
          retail: K.num(l.retail, 0) > 0 ? round4(K.num(l.retail, 0) / f) : null,   // null = default mark-up for new medicines
          packSize: packOf(l),
          entryMode: l.mode === 'pack' ? 'pack' : 'unit', entryQty: K.num(l.qty, 0), entryCost: K.num(l.cost, 0)
        };
      });
      var res = C.createPurchase({
        supplier: draft.supplier, invoiceNo: draft.invoiceNo, date: draft.date,
        company: draft.company, note: draft.note, paidAmount: draft.paidAmount, taxes: draft.taxes, lines: lines
      });
      if (!res.ok) { U.toast('Purchase failed', { type: 'error', message: res.message }); return; }
      destroy();
      U.toast('Purchase received', { type: 'success', message: res.purchase.invoiceNo + ' · ' + S.money(res.purchase.total) + (res.purchase.taxTotal ? ' (incl. taxes)' : '') });
      if (viewRef) render(viewRef);
      saveToSheets(res.purchase);
    });
  }

  /** Make sure the new purchase and the stock it created really reached Google Sheets, and say so. */
  function saveToSheets(purchase) {
    if (!(PMS.cloud && PMS.cloud.available())) return;
    PMS.cloud.flush().then(function () {
      U.toast('Saved to Google Sheets', { type: 'success', message: purchase.invoiceNo + ' and its stock are in the sheet' });
    }, function (err) {
      U.toast('Saved on this device', { type: 'warning', message: 'Google Sheets could not be reached (' + err.message + '). It will retry automatically.' });
    });
  }

  function emptyLine() { return { name: '', batch: '', expiry: '', mode: 'unit', qty: 1, packSize: 1, cost: 0, retail: 0 }; }

  /* ------------------------------------------------------------------ *
   * Detail + payment
   * ------------------------------------------------------------------ */
  /** items total + each tax + invoice total (only shown when the invoice has taxes) */
  function taxSummary(p) {
    var t = p.taxes || {};
    if (!t.salesTax && !t.advanceTax && !t.withholdingTax) return '';
    var sub = p.subtotal != null ? p.subtotal : (p.lines || []).reduce(function (n, l) { return n + K.num(l.total != null ? l.total : K.num(l.quantity, 0) * K.num(l.cost, 0), 0); }, 0);
    function row(label, tax, sign) {
      if (!tax) return '';
      return '<div>' + label + (tax.mode === 'percent' ? ' (' + S.qty(tax.value) + '%)' : '') + ' <strong>' + sign + S.money(tax.amount) + '</strong></div>';
    }
    var wht = t.withholdingTax;
    return '<div style="margin-top:10px;display:grid;gap:3px;justify-items:end;font-size:13px">' +
      '<div>Items total <strong>' + S.money(sub) + '</strong></div>' +
      row('Sales tax', t.salesTax, '+') + row('Advance tax', t.advanceTax, '+') +
      (wht ? row('Withholding tax' + (wht.direction === 'deduct' ? ' (deducted)' : ''), wht, wht.direction === 'deduct' ? '−' : '+') : '') +
      '<div style="font-size:15px;margin-top:2px">Invoice total <strong>' + S.money(p.total) + '</strong></div></div>';
  }

  function openDetail(id, view) {
    var p = C.purchases().filter(function (x) { return String(x.id) === String(id); })[0];
    if (!p) return;
    var bal = balance(p);
    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel wide">' +
      '<div class="modal-head"><div><h3>' + S.esc(p.invoiceNo) + '</h3><div class="sub">' + S.esc(p.supplier) + ' · ' + S.date(p.date) + '</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body">' +
      '<div class="rep-summary" style="grid-template-columns:repeat(3,minmax(0,1fr))">' +
      S.stat('Total', S.money(p.total), (p.lines || []).length + ' lines', 'truck', 'info') +
      S.stat('Paid', S.money(p.paidAmount), 'recorded', 'wallet', 'success') +
      S.stat('Balance', S.money(bal), bal > 0 ? 'outstanding' : 'settled', 'banknote', bal > 0 ? 'danger' : 'success') +
      '</div>' +
      '<div class="table-wrap" style="border:1px solid var(--gray-200);border-radius:10px"><table class="grid"><thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th class="num">Qty</th><th class="num">Cost</th><th class="num">Total</th></tr></thead><tbody>' +
      (p.lines || []).map(function (l) {
        return '<tr><td data-label="Medicine">' + S.esc(l.name) + '</td><td class="mono" data-label="Batch">' + S.esc(l.batch || '—') + '</td>' +
          '<td data-label="Expiry">' + (l.expiry ? S.date(l.expiry) : '—') + '</td><td class="num" data-label="Qty">' + S.qty(l.quantity) + (l.entryMode === 'pack' ? '<div class="sub">' + S.qty(l.entryQty) + ' pack' + (l.entryQty === 1 ? '' : 's') + ' × ' + S.qty(l.packSize) + '</div>' : '') + '</td>' +
          '<td class="num" data-label="Cost">' + S.money(l.cost) + (l.entryMode === 'pack' ? '<div class="sub">' + S.money(l.entryCost) + ' per pack</div>' : '') + '</td>' +
          '<td class="num" data-label="Total">' + S.money(l.total != null ? l.total : K.num(l.quantity, 0) * K.num(l.cost, 0)) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      taxSummary(p) +
      (p.note ? '<div class="help" style="margin-top:8px">' + S.esc(p.note) + '</div>' : '') +
      '</div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close>Close</button>' +
      (bal > 0 ? '<button class="btn btn-primary" id="purPay">' + S.icon('banknote') + ' Pay ' + S.money(bal) + '</button>' : '') +
      '</div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });
    var pay = el.querySelector('#purPay');
    if (pay) pay.addEventListener('click', function () { destroy(); openPay(p, view); });
  }

  function openPay(purchase, view) {
    var bal = balance(purchase);
    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel">' +
      '<div class="modal-head"><div><h3>Pay supplier</h3><div class="sub">' + S.esc(purchase.supplier) + ' · ' + S.esc(purchase.invoiceNo) + '</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body"><div class="form-grid">' +
      '<div class="field"><label for="payAmount">Amount</label><input class="input" id="payAmount" type="number" min="0" step="0.01" value="' + bal + '"></div>' +
      '<div class="field"><label for="payMethod">Method</label><select class="select" id="payMethod"><option>Cash</option><option>Bank Transfer</option><option>Cheque</option></select></div>' +
      '<div class="field full"><label for="payNote">Note</label><input class="input" id="payNote" placeholder="Optional"></div>' +
      '</div><div class="help">Balance after payment: <strong id="payAfter">' + S.money(0) + '</strong></div></div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close>Cancel</button><button class="btn btn-primary" id="paySave">' + S.icon('check') + ' Record payment</button></div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });
    var amount = el.querySelector('#payAmount');
    function update() { el.querySelector('#payAfter').textContent = S.money(Math.max(0, bal - K.num(amount.value, 0))); }
    amount.addEventListener('input', update);
    update();
    el.querySelector('#paySave').addEventListener('click', function () {
      var val = K.num(amount.value, 0);
      if (!(val > 0)) { U.toast('Enter an amount', { type: 'error' }); return; }
      if (val > bal) { U.toast('Amount is more than the balance', { type: 'error' }); return; }
      var res = C.payPurchase(purchase.id, val, el.querySelector('#payMethod').value, el.querySelector('#payNote').value);
      if (!res.ok) { U.toast('Payment failed', { type: 'error', message: res.message }); return; }
      destroy();
      U.toast('Supplier payment recorded', { type: 'success', message: S.money(val) });
      if (view) render(view);
    });
  }

  PMS.register('purchases', {
    title: 'Purchasing',
    subtitle: 'Supplier invoices, batches and payables',
    icon: 'truck',
    render: render
  });
})(window);
