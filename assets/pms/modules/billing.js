/** Billing / POS module. */
(function (root) {
  'use strict';
  var PMS = root.PMS, K = root.KPCore, D = PMS.data, C = PMS.commerce;
  var S = PMS.shell, U = root.KPUI;
  var $ = function (id) { return document.getElementById(id); };

  var state = {
    cart: [],
    patient: 'Walk-in Customer',
    phone: '',
    note: '',
    paymentMode: 'Cash',
    cashReceived: '',
    discountType: 'percent',
    discountValue: 0,
    search: '',
    filter: 'all',
    highlight: 0,
    results: []
  };

  function medOf(line) {
    return D.catalog.byId(line.medicineId) || D.catalog.byName(line.name);
  }
  /** The batch a cart line sells from: the one picked in the drop-down, otherwise the NEWEST one. */
  function batchChoice(line, med) {
    var list = D.stock.batchesForSale(med.name);
    if (!list.length) return { list: list, sel: null };
    var sel = line.batchKey ? list.filter(function (b) { return b.key === line.batchKey; })[0] : null;
    return { list: list, sel: sel || list[0] };
  }
  function lineMath(line) {
    var med = medOf(line);
    if (!med) return null;
    var pack = med.packSize || 1;
    var factor = line.mode === 'pack' ? pack : 1;
    var bc = batchChoice(line, med);
    var perUnit = bc.sel ? bc.sel.retail : med.retail;        // the batch's own price, else the catalog price
    var price = line.unitPrice != null ? K.num(line.unitPrice) : perUnit * factor;
    var qty = K.num(line.quantity, 1);
    return {
      med: med, pack: pack, factor: factor, price: D.round2(price), qty: qty,
      lineTotal: D.round2(price * qty), baseQty: D.round2(qty * factor),
      discount: D.round2(line.discount || 0), batches: bc.list, batch: bc.sel
    };
  }

  function totals() {
    var cfg = D.settings.get();
    var subtotal = 0, lineDiscounts = 0;
    state.cart.forEach(function (l) {
      var m = lineMath(l);
      if (!m) return;
      subtotal += m.lineTotal;
      lineDiscounts += m.discount;
    });
    subtotal = D.round2(subtotal);
    var discountValue = Math.max(0, K.num(state.discountValue, 0));
    var discountAmount = state.discountType === 'percent'
      ? D.round2((subtotal - lineDiscounts) * Math.min(100, discountValue) / 100)
      : Math.min(discountValue, subtotal - lineDiscounts);
    var taxable = D.round2(subtotal - lineDiscounts - discountAmount);
    var tax = cfg.taxEnabled ? D.round2(taxable * cfg.taxRate / 100) : 0;
    var grand = D.round2(taxable + tax);
    var cash = state.paymentMode === 'Credit' ? 0 : (state.cashReceived === '' ? grand : K.num(state.cashReceived));
    return {
      subtotal: subtotal, lineDiscounts: D.round2(lineDiscounts), discountAmount: discountAmount,
      taxable: taxable, tax: tax, grand: grand,
      cash: cash, change: state.paymentMode === 'Credit' ? 0 : D.round2(Math.max(0, cash - grand))
    };
  }

  /* ------------------------------------------------------------------ *
   * Search
   * ------------------------------------------------------------------ */
  function score(med, q) {
    var name = K.norm(med.name), generic = K.norm(med.genericName), company = K.norm(med.manufacturer);
    if (med.barcode && med.barcode === q) return 200;
    if (name === q) return 150;
    if (name.indexOf(q) === 0) return 120;
    if (name.indexOf(q) !== -1) return 100;
    if (generic.indexOf(q) === 0) return 80;
    if (generic.indexOf(q) !== -1) return 60;
    if (company.indexOf(q) !== -1) return 40;
    var tokens = q.split(/\s+/).filter(Boolean);
    if (tokens.length > 1 && tokens.every(function (t) { return (name + ' ' + generic + ' ' + company).indexOf(t) !== -1; })) return 35;
    return -1;
  }

  function searchResults() {
    var q = K.norm(state.search);
    var meds = D.catalog.all();
    var list = meds.map(function (m) { return { m: m, s: q ? score(m, q) : 0 }; })
      .filter(function (x) { return q ? x.s >= 0 : true; })
      .filter(function (x) {
        if (state.filter === 'stock') return x.m.stockSellable > 0;
        if (state.filter === 'low') return x.m.lowStock || x.m.outOfStock;
        if (state.filter === 'expiring') return x.m.nearestDays != null && x.m.nearestDays >= 0 && x.m.nearestDays <= D.settings.get().expiryWarningDays;
        return true;
      });
    if (q) {
      list.sort(function (a, b) { return b.s - a.s || K.norm(a.m.name).localeCompare(K.norm(b.m.name)); });
    } else {
      var freq = frequentNames();
      list.sort(function (a, b) {
        var fa = freq[K.normKey(a.m.name)] || 0, fb = freq[K.normKey(b.m.name)] || 0;
        return fb - fa || a.m.name.localeCompare(b.m.name);
      });
    }
    return list.slice(0, 40).map(function (x) { return x.m; });
  }

  function frequentNames() {
    var out = {};
    C.sales().slice(0, 40).forEach(function (s) {
      (s.items || []).forEach(function (it) { out[K.normKey(it.name)] = (out[K.normKey(it.name)] || 0) + K.num(it.quantity, 1); });
    });
    return out;
  }

  function renderResults() {
    state.results = searchResults();
    if (state.highlight >= state.results.length) state.highlight = 0;
    var host = $('billResults');
    if (!host) return;
    var q = K.norm(state.search);
    if (!state.results.length) {
      host.innerHTML = S.empty('search', q ? 'No medicine matches “' + state.search + '”' : 'No medicines yet',
        q ? 'Check the spelling or clear the filters.' : 'Add a medicine or receive stock to start billing.',
        '<button class="btn btn-outline btn-sm" id="billAddNew" style="margin-top:8px">' + S.icon('plus', 'icon-sm') + ' Add medicine</button>');
      var addBtn = $('billAddNew');
      if (addBtn) addBtn.addEventListener('click', function () { PMS.router.go('inventory', { action: 'new' }); });
      return;
    }
    host.innerHTML = '<div class="med-list-head"><span>' + (q ? state.results.length + ' matches' : 'Frequently sold & catalog') + '</span><span>Stock · price</span></div>' +
      state.results.map(function (m, i) {
        var initial = (m.name || '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
        var stockTone = m.stockSellable <= 0 ? 'out' : (m.lowStock ? 'low' : 'ok');
        var stockText = m.stockSellable <= 0 ? 'Out of stock' : S.qty(m.stockSellable) + ' in stock';
        return '<button class="med-row' + (i === state.highlight ? ' highlight' : '') + '" data-med="' + S.esc(m.id) + '" type="button">' +
          '<span class="med-initial">' + S.esc(initial) + '</span>' +
          '<span class="med-body"><span class="med-name">' + S.esc(m.name) + '</span>' +
          '<span class="med-meta">' + S.esc([m.genericName, m.manufacturer].filter(Boolean).join(' · ') || '—') +
          (m.packSize > 1 ? ' · pack of ' + S.qty(m.packSize) : '') + '</span></span>' +
          '<span class="stock-pill ' + stockTone + '">' + S.esc(stockText) + '</span>' +
          '<span class="med-price"><strong>' + S.money(m.retail) + '</strong><span>' + (m.packSize > 1 ? 'per unit' : '') + '</span></span>' +
          '</button>';
      }).join('');
    host.querySelectorAll('[data-med]').forEach(function (btn) {
      btn.addEventListener('click', function () { addMedicine(btn.dataset.med); });
    });
    var active = host.querySelector('.med-row.highlight');
    if (active) active.scrollIntoView({ block: 'nearest' });
  }

  /* ------------------------------------------------------------------ *
   * Cart
   * ------------------------------------------------------------------ */
  function addMedicine(id, mode) {
    var med = D.catalog.byId(id);
    if (!med) return;
    mode = mode === 'pack' ? 'pack' : 'unit';
    var avail = D.stock.batchesForSale(med.name);
    var newest = avail[0] ? avail[0].key : null;                      // default batch = the newest one
    var existing = state.cart.filter(function (l) { return l.medicineId === med.id && l.mode === mode && (l.batchKey || newest) === newest; })[0];
    if (existing) existing.quantity = K.num(existing.quantity, 0) + 1;
    else state.cart.push({ medicineId: med.id, name: med.name, mode: mode, quantity: 1, unitPrice: null, discount: 0, batchKey: newest });
    state.search = '';
    state.highlight = 0;
    var input = $('billSearch');
    if (input) { input.value = ''; input.focus(); }
    renderResults();
    renderCart();
    var lines = $('cartLines');
    if (lines) lines.scrollTop = lines.scrollHeight;
  }

  function renderCart() {
    var cfg = D.settings.get();
    var host = $('cartLines');
    if (!host) return;
    var prevScroll = host.scrollTop;
    if (!state.cart.length) {
      host.innerHTML = '<div class="cart-empty">' + S.icon('cart', 'icon-lg') +
        '<div>Cart is empty</div><div style="margin-top:2px">Search a medicine or scan a barcode to begin.</div></div>';
    } else {
      host.innerHTML = state.cart.map(function (l, i) {
        var m = lineMath(l);
        if (!m) return '';
        var totalLow = m.med.stockSellable < m.baseQty;
        var batchLow = !totalLow && m.batch && m.batch.quantity < m.baseQty;
        var meta = [];
        if (m.med.stockSellable > 0) meta.push('Stock ' + S.qty(m.med.stockSellable));
        if (m.pack > 1) meta.push(m.mode === 'pack' ? 'Pack of ' + S.qty(m.pack) : 'Unit');
        var batchRow = '';
        if (m.batches.length) {
          batchRow = '<div class="cl-batchrow"><select class="cl-batch" data-batch="' + i + '" aria-label="Batch" title="Choose which batch to sell from. The price follows the batch.">' +
            m.batches.map(function (b, bi) {
              var label = (b.batch || 'No batch no.') + ' · ' + (b.expiry ? 'exp ' + S.date(b.expiry) : 'no expiry') + ' · ' + S.qty(b.quantity) + ' left · ' +
                S.money(b.retail * m.factor) + (m.mode === 'pack' ? '/pack' : '') + (bi === 0 ? ' · newest' : '');
              return '<option value="' + S.esc(b.key) + '"' + (b.key === m.batch.key ? ' selected' : '') + '>' + S.esc(label) + '</option>';
            }).join('') + '</select></div>';
        }
        return '<div class="cart-line" data-line="' + i + '">' +
          '<div class="cl-top"><span class="cl-name">' + S.esc(l.name) + '</span>' +
          '<span class="cl-price">' + S.money(m.lineTotal) + '</span></div>' +
          '<div class="cl-meta">' + meta.map(S.esc).join(' · ') +
          (totalLow ? ' <span class="text-danger" title="Stock on hand is lower than this quantity">· short on stock</span>' : '') +
          (batchLow ? ' <span class="text-danger" title="This batch has fewer units than the quantity; the rest is taken from other batches">· only ' + S.qty(m.batch.quantity) + ' in this batch</span>' : '') + '</div>' +
          batchRow +
          '<div class="cl-controls">' +
          '<div class="qty-box"><button type="button" data-qty="-1" data-i="' + i + '" aria-label="Decrease">−</button>' +
          '<input type="number" min="0.01" step="1" value="' + m.qty + '" data-qty-input="' + i + '" aria-label="Quantity">' +
          '<button type="button" data-qty="1" data-i="' + i + '" aria-label="Increase">+</button></div>' +
          (m.pack > 1 ? '<div class="seg" role="group" aria-label="Sell as"><button type="button" data-mode="unit" data-i="' + i + '" aria-pressed="' + (l.mode !== 'pack') + '">Unit</button><button type="button" data-mode="pack" data-i="' + i + '" aria-pressed="' + (l.mode === 'pack') + '">Pack</button></div>' : '') +
          (cfg.allowPriceEdit ? '<input class="cl-discount" type="number" step="0.01" min="0" value="' + m.price + '" data-price="' + i + '" aria-label="Unit price" title="Unit price">' : '') +
          '<button class="cl-remove" type="button" data-remove="' + i + '" aria-label="Remove">' + S.icon('trash', 'icon-sm') + '</button>' +
          '</div></div>';
      }).join('');
    }
    host.scrollTop = prevScroll;

    var t = totals();
    var count = state.cart.reduce(function (n, l) { return n + K.num(l.quantity, 0); }, 0);
    $('cartCount').textContent = count + (count === 1 ? ' item' : ' items');

    var paymentModes = [['Cash', 'banknote'], ['Card', 'credit-card'], ['Bank Transfer', 'building'], ['Credit', 'users']];
    $('cartTotals').innerHTML =
      '<div class="discount-row">' +
      '<div class="seg" role="group" aria-label="Discount type">' +
      '<button type="button" data-disc="percent" aria-pressed="' + (state.discountType === 'percent') + '">%</button>' +
      '<button type="button" data-disc="fixed" aria-pressed="' + (state.discountType === 'fixed') + '">Rs</button></div>' +
      '<input class="input" id="discountValue" type="number" min="0" step="0.01" value="' + (state.discountValue || '') + '" placeholder="Discount" style="max-width:110px" aria-label="Discount value">' +
      '<span class="right muted" style="font-size:11px">' + S.money(t.discountAmount) + '</span></div>' +
      '<div class="tot-row"><span>Subtotal</span><span class="val">' + S.money(t.subtotal) + '</span></div>' +
      (t.lineDiscounts ? '<div class="tot-row"><span>Line discounts</span><span class="val">− ' + S.money(t.lineDiscounts) + '</span></div>' : '') +
      (t.discountAmount ? '<div class="tot-row"><span>Discount</span><span class="val">− ' + S.money(t.discountAmount) + '</span></div>' : '') +
      (cfg.taxEnabled ? '<div class="tot-row"><span>Tax (' + cfg.taxRate + '%)</span><span class="val">' + S.money(t.tax) + '</span></div>' : '') +
      '<div class="tot-row grand"><span>Total</span><span class="val">' + S.money(t.grand) + '</span></div>' +
      '<div class="pay-modes">' + paymentModes.map(function (p) {
        return '<button type="button" class="pay-btn" data-pay="' + p[0] + '" aria-pressed="' + (state.paymentMode === p[0]) + '">' + S.icon(p[1], 'icon-sm') + p[0].replace('Bank Transfer', 'Bank') + '</button>';
      }).join('') + '</div>' +
      (state.paymentMode === 'Credit'
        ? '<div class="callout callout-warning" style="margin:6px 0">' + S.icon('info') + '<div style="font-size:11.5px">Credit sale — add the customer name and phone so it reaches their ledger.</div></div>'
        : '<div class="cash-row"><input class="input" id="cashReceived" type="number" min="0" step="0.01" placeholder="Cash received" value="' + (state.cashReceived === '' ? '' : state.cashReceived) + '" aria-label="Cash received">' +
        '<button class="btn btn-sm btn-outline" id="cashExact" type="button">Exact</button></div>' +
        '<div class="quick-cash">' + [500, 1000, 2000, 5000].map(function (v) {
          return '<button type="button" data-cash="' + v + '">+' + v + '</button>';
        }).join('') + '</div>' +
        '<div class="change-row"><span>Change due</span><strong>' + S.money(t.change) + '</strong></div>') +
      '<div class="field" style="margin-top:8px"><label for="billNote" style="font-size:10.5px">Note</label>' +
      '<input class="input" id="billNote" type="text" placeholder="Optional note" value="' + S.esc(state.note) + '" style="min-height:30px;font-size:12px"></div>';

    bindCartControls();
  }

  function bindCartControls() {
    var host = $('cartLines');
    host.querySelectorAll('[data-qty]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var i = +btn.dataset.i, delta = +btn.dataset.qty;
        var line = state.cart[i];
        if (!line) return;
        line.quantity = Math.max(0.01, D.round2(K.num(line.quantity, 0) + delta));
        renderCart();
      });
    });
    host.querySelectorAll('[data-qty-input]').forEach(function (inp) {
      inp.addEventListener('input', function () {
        var line = state.cart[+inp.dataset.qtyInput];
        if (!line) return;
        line.quantity = Math.max(0.01, K.num(inp.value, 1));
        updateTotalsOnly();
      });
      inp.addEventListener('blur', function () { renderCart(); });
    });
    host.querySelectorAll('[data-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var line = state.cart[+btn.dataset.i];
        if (!line) return;
        line.mode = btn.dataset.mode;
        line.unitPrice = null;
        renderCart();
      });
    });
    host.querySelectorAll('[data-batch]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        var line = state.cart[+sel.dataset.batch];
        if (!line) return;
        line.batchKey = sel.value;
        line.unitPrice = null;                 // the price follows the batch again
        renderCart();
      });
    });
    host.querySelectorAll('[data-price]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var line = state.cart[+inp.dataset.price];
        if (!line) return;
        line.unitPrice = Math.max(0, K.num(inp.value, 0));
        renderCart();
      });
    });
    host.querySelectorAll('[data-remove]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.cart.splice(+btn.dataset.remove, 1);
        renderCart();
      });
    });

    document.querySelectorAll('[data-disc]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.discountType = btn.dataset.disc; renderCart(); });
    });
    var disc = $('discountValue');
    if (disc) {
      disc.addEventListener('input', function () { state.discountValue = Math.max(0, K.num(disc.value, 0)); updateTotalsOnly(); });
      disc.addEventListener('blur', function () { renderCart(); });
    }
    document.querySelectorAll('[data-pay]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.paymentMode = btn.dataset.pay;
        state.cashReceived = '';
        renderCart();
      });
    });
    var cash = $('cashReceived');
    if (cash) {
      cash.addEventListener('input', function () { state.cashReceived = cash.value; updateTotalsOnly(); });
      cash.addEventListener('blur', function () { renderCart(); });
    }
    var exact = $('cashExact');
    if (exact) exact.addEventListener('click', function () { state.cashReceived = totals().grand; renderCart(); });
    document.querySelectorAll('[data-cash]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var add = +btn.dataset.cash;
        state.cashReceived = D.round2(K.num(state.cashReceived, 0) + add);
        renderCart();
      });
    });
    var note = $('billNote');
    if (note) note.addEventListener('input', function () { state.note = note.value; });
  }

  function updateTotalsOnly() {
    // Refresh the money block without touching focused inputs.
    var t = totals();
    var rows = document.querySelectorAll('#cartTotals .tot-row');
    var cfg = D.settings.get();
    var expected = ['Subtotal'].concat(t.lineDiscounts ? ['Line discounts'] : []).concat(t.discountAmount ? ['Discount'] : []).concat(cfg.taxEnabled ? ['Tax (' + cfg.taxRate + '%)'] : []).concat(['Total']);
    var values = [t.subtotal].concat(t.lineDiscounts ? [t.lineDiscounts] : []).concat(t.discountAmount ? [t.discountAmount] : []).concat(cfg.taxEnabled ? [t.tax] : []).concat([t.grand]);
    rows.forEach(function (row, i) {
      var val = row.querySelector('.val');
      if (!val) return;
      var v = values[i];
      if (v == null) return;
      val.textContent = (i > 0 && i < values.length - 1 && v ? '− ' : '') + S.money(v);
    });
    var change = document.querySelector('.change-row strong');
    if (change) change.textContent = S.money(t.change);
  }

  /* ------------------------------------------------------------------ *
   * Complete sale
   * ------------------------------------------------------------------ */
  function complete() {
    if (!state.cart.length) { U.toast('Cart is empty', { type: 'warning' }); return; }
    var t = totals();
    var payload = {
      items: state.cart.map(function (l) {
        var m = lineMath(l);
        return { medicineId: l.medicineId, quantity: l.quantity, mode: l.mode, unitPrice: l.unitPrice, discount: l.discount, batchKey: m && m.batch ? m.batch.key : null };
      }),
      patient: state.patient,
      phone: state.phone,
      paymentMode: state.paymentMode,
      cashReceived: state.paymentMode === 'Credit' ? 0 : (state.cashReceived === '' ? t.grand : K.num(state.cashReceived)),
      discountType: state.discountType,
      discountValue: state.discountValue,
      note: state.note
    };
    var btn = $('completeSaleBtn');
    if (btn) U.buttonLoading(btn, true, 'Saving…');
    setTimeout(function () {
      var res;
      try { res = C.completeSale(payload); }
      catch (e) { console.error(e); res = { ok: false, message: String(e.message || e) }; }
      if (btn) U.buttonLoading(btn, false);
      if (!res.ok) {
        U.toast('Could not complete the sale', { type: 'error', message: res.message || '' });
        return;
      }
      state.cart = [];
      state.patient = 'Walk-in Customer';
      state.phone = '';
      state.note = '';
      state.cashReceived = '';
      state.discountValue = 0;
      state.discountType = 'percent';
      state.paymentMode = 'Cash';
      var patientInput = $('custName'); if (patientInput) patientInput.value = state.patient;
      var phoneInput = $('custPhone'); if (phoneInput) phoneInput.value = '';
      renderResults();
      renderCart();
      if (res.warnings && res.warnings.length) {
        U.toast('Sale saved with stock warnings', { type: 'warning', message: res.warnings.slice(0, 2).join(' · ') });
      } else {
        U.toast('Sale completed', { type: 'success', message: res.sale.invoiceNo + ' · ' + S.money(res.sale.grand) });
      }
      showReceipt(res.sale);
    }, 30);
  }

  function receiptHtml(sale) {
    var cfg = D.settings.get();
    var items = (sale.items || []).map(function (it) {
      return '<tr><td colspan="3">' + S.esc(it.name) + (it.batch ? ' <span class="muted">[' + S.esc(it.batch) + ']</span>' : '') + '</td></tr>' +
        '<tr><td>' + S.qty(it.quantity) + ' × ' + S.money(it.unitPriceUsed) + '</td><td></td><td style="text-align:right">' + S.money(it.lineTotal) + '</td></tr>';
    }).join('');
    return '<div class="receipt-preview">' +
      '<div class="r-head"><h4>' + S.esc(cfg.store.name) + '</h4>' +
      (cfg.store.address ? '<div>' + S.esc(cfg.store.address) + '</div>' : '') +
      (cfg.store.phone ? '<div>' + S.esc(cfg.store.phone) + '</div>' : '') +
      (cfg.store.license ? '<div>License ' + S.esc(cfg.store.license) + '</div>' : '') + '</div>' +
      '<div class="r-line"><span>' + S.esc(sale.invoiceNo) + '</span><span>' + S.dateTime(sale.datetime) + '</span></div>' +
      '<div class="r-line"><span>' + S.esc(sale.patient) + '</span><span>' + S.esc(sale.phone || '') + '</span></div>' +
      '<table>' + items + '</table>' +
      '<div class="r-tot">' +
      '<div class="r-line"><span>Subtotal</span><span>' + S.money(sale.subtotal) + '</span></div>' +
      (sale.lineDiscounts ? '<div class="r-line"><span>Line discounts</span><span>−' + S.money(sale.lineDiscounts) + '</span></div>' : '') +
      (sale.discountAmount ? '<div class="r-line"><span>Discount</span><span>−' + S.money(sale.discountAmount) + '</span></div>' : '') +
      (sale.taxAmount ? '<div class="r-line"><span>Tax</span><span>' + S.money(sale.taxAmount) + '</span></div>' : '') +
      '<div class="r-line" style="font-weight:700;font-size:13px"><span>TOTAL</span><span>' + S.money(sale.grand) + '</span></div>' +
      '<div class="r-line"><span>' + S.esc(sale.paymentMode) + '</span><span>' + (sale.paymentMode === 'Credit' ? 'On credit' : S.money(sale.cashReceived)) + '</span></div>' +
      (sale.paymentMode !== 'Credit' && sale.changeDue > 0 ? '<div class="r-line"><span>Change</span><span>' + S.money(sale.changeDue) + '</span></div>' : '') +
      (sale.paymentMode === 'Credit' ? '<div class="r-line"><span>Balance</span><span>' + S.money(C.net(sale)) + '</span></div>' : '') +
      '</div>' +
      '<div class="r-head" style="margin:10px 0 0;font-size:10px">' + S.esc(cfg.receiptFooter) + '</div>' +
      '</div>';
  }

  function showReceipt(sale) {
    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel" style="max-width:440px">' +
      '<div class="modal-head"><div><h3>Sale completed</h3><div class="sub">' + S.esc(sale.invoiceNo) + ' · ' + S.money(sale.grand) + '</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body">' + receiptHtml(sale) + '</div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close>Close</button>' +
      '<button class="btn btn-outline" id="receiptPrint">' + S.icon('printer') + ' Print</button>' +
      '<button class="btn btn-primary" id="receiptNext">' + S.icon('plus') + ' New sale</button></div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });
    el.querySelector('#receiptPrint').addEventListener('click', function () { printReceipt(sale); });
    el.querySelector('#receiptNext').addEventListener('click', function () { destroy(); var i = $('billSearch'); if (i) i.focus(); });
  }

  /**
   * Thermal receipt for an 80 x 297 mm roll/page.
   *  - the page is exactly 80 x 297 mm with NO browser margin; the content sits in a centred 68 mm column,
   *    so there is a 6 mm safe margin on each side (most 80 mm printers cannot print the outer ~4 mm);
   *  - everything is bold and slightly larger so it stays readable on thermal paper;
   *  - long medicine names wrap instead of running off the paper.
   */
  function printReceipt(sale) {
    var cfg = D.settings.get();
    var rows = (sale.items || []).map(function (it) {
      return '<tr><td colspan="2" class="n">' + S.esc(it.name) + (it.batch ? ' [' + S.esc(it.batch) + ']' : '') + '</td></tr>' +
        '<tr><td>' + S.qty(it.quantity) + ' x ' + S.money(it.unitPriceUsed) + '</td><td class="r">' + S.money(it.lineTotal) + '</td></tr>';
    }).join('');
    var css =
      '@page{size:80mm 297mm;margin:0}' +
      'html,body{margin:0;padding:0;width:80mm;background:#fff}' +
      'body{font-family:"Courier New",Courier,monospace;font-size:12px;font-weight:700;line-height:1.35;color:#000;' +
      '-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
      '.p{width:68mm;margin:0 auto;padding:4mm 0 8mm;box-sizing:border-box}' +
      '.h{text-align:center;margin-bottom:6px}.h h1{font-size:17px;font-weight:900;margin:0 0 2px;letter-spacing:.3px}' +
      '.m{font-size:11px;font-weight:700}' +
      '.row{display:flex;justify-content:space-between;gap:8px}.row span:first-child{min-width:0;overflow-wrap:anywhere}' +
      '.row span:last-child{text-align:right;white-space:nowrap}' +
      'table{width:100%;border-collapse:collapse;margin:6px 0;table-layout:fixed}' +
      'col.a{width:60%}col.b{width:40%}' +
      'td{vertical-align:top;padding:0;overflow-wrap:anywhere}.r{text-align:right;white-space:nowrap}' +
      '.n{font-weight:900;font-size:12.5px;padding-top:4px}' +
      '.sep{border-top:2px dashed #000;margin:5px 0}' +
      '.tot{border-top:2px dashed #000;margin-top:4px;padding-top:4px}' +
      '.tot .g{font-size:15px;font-weight:900;margin:2px 0}' +
      '.f{text-align:center;margin-top:10px;font-size:11px;font-weight:700}';
    var html = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + S.esc(sale.invoiceNo) + '</title><style>' + css + '</style></head><body><div class="p">' +
      '<div class="h"><h1>' + S.esc(cfg.store.name) + '</h1>' +
      (cfg.store.address ? '<div class="m">' + S.esc(cfg.store.address) + '</div>' : '') +
      (cfg.store.phone ? '<div class="m">' + S.esc(cfg.store.phone) + '</div>' : '') +
      (cfg.store.license ? '<div class="m">License ' + S.esc(cfg.store.license) + '</div>' : '') + '</div>' +
      '<div class="sep"></div>' +
      '<div>Invoice: ' + S.esc(sale.invoiceNo) + '</div>' +
      '<div>Date: ' + S.dateTime(sale.datetime) + '</div>' +
      '<div>Customer: ' + S.esc(sale.patient) + '</div>' +
      (sale.phone ? '<div>Phone: ' + S.esc(sale.phone) + '</div>' : '') +
      '<div class="sep"></div>' +
      '<table><colgroup><col class="a"><col class="b"></colgroup>' + rows + '</table>' +
      '<div class="tot">' +
      '<div class="row"><span>Subtotal</span><span>' + S.money(sale.subtotal) + '</span></div>' +
      (sale.lineDiscounts ? '<div class="row"><span>Line discounts</span><span>-' + S.money(sale.lineDiscounts) + '</span></div>' : '') +
      (sale.discountAmount ? '<div class="row"><span>Discount</span><span>-' + S.money(sale.discountAmount) + '</span></div>' : '') +
      (sale.taxAmount ? '<div class="row"><span>Tax</span><span>' + S.money(sale.taxAmount) + '</span></div>' : '') +
      '<div class="row g"><span>TOTAL</span><span>' + S.money(sale.grand) + '</span></div>' +
      '<div class="row"><span>' + S.esc(sale.paymentMode) + '</span><span>' + (sale.paymentMode === 'Credit' ? 'On credit' : S.money(sale.cashReceived)) + '</span></div>' +
      (sale.paymentMode !== 'Credit' && sale.changeDue > 0 ? '<div class="row"><span>Change</span><span>' + S.money(sale.changeDue) + '</span></div>' : '') +
      (sale.paymentMode === 'Credit' ? '<div class="row"><span>Balance</span><span>' + S.money(C.net(sale)) + '</span></div>' : '') +
      '</div><div class="f">' + S.esc(cfg.receiptFooter) + '</div></div></body></html>';
    U.printDocument({ html: html });
  }

  /* ------------------------------------------------------------------ *
   * Holds
   * ------------------------------------------------------------------ */
  function hold() {
    if (!state.cart.length) { U.toast('Nothing to hold', { type: 'warning' }); return; }
    var item = {
      id: D.uid('hold'), at: new Date().toISOString(),
      patient: state.patient, phone: state.phone, note: state.note,
      paymentMode: state.paymentMode, discountType: state.discountType, discountValue: state.discountValue,
      items: state.cart.slice()
    };
    D.holds.save(item);
    state.cart = [];
    state.discountValue = 0;
    state.note = '';
    renderCart();
    U.toast('Bill held', { type: 'success', message: 'Resume it from the Holds button.' });
  }

  function openHolds() {
    var list = D.holds.all();
    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel">' +
      '<div class="modal-head"><div><h3>Held bills</h3><div class="sub">Parked sales on this device</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body">' + (list.length ? list.map(function (h) {
        return '<div class="alert-row" style="padding:10px 0">' +
          '<div style="min-width:0"><div class="a-name">' + S.esc(h.patient || 'Walk-in') + ' · ' + h.items.length + ' lines</div>' +
          '<div class="a-sub">' + S.dateTime(h.at) + ' · ' + S.money(h.items.reduce(function (n, l) { return n + K.num(l.quantity, 0) * (l.unitPrice || 0); }, 0)) + '</div></div>' +
          '<span class="right"></span>' +
          '<button class="btn btn-sm btn-primary" data-resume="' + h.id + '">Resume</button>' +
          '<button class="btn btn-sm btn-icon btn-ghost" data-del="' + h.id + '" aria-label="Delete">' + S.icon('trash', 'icon-sm') + '</button></div>';
      }).join('') : S.empty('clock', 'No held bills', 'Use Hold to park the current cart.')) + '</div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close>Close</button></div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });
    el.querySelectorAll('[data-resume]').forEach(function (b) {
      b.addEventListener('click', function () {
        var h = D.holds.all().filter(function (x) { return x.id === b.dataset.resume; })[0];
        if (!h) return;
        state.cart = h.items;
        state.patient = h.patient || 'Walk-in Customer';
        state.phone = h.phone || '';
        state.note = h.note || '';
        state.paymentMode = h.paymentMode || 'Cash';
        state.discountType = h.discountType || 'percent';
        state.discountValue = h.discountValue || 0;
        D.holds.remove(h.id);
        destroy();
        render(viewRef);
        U.toast('Bill resumed', { type: 'success' });
      });
    });
    el.querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () { D.holds.remove(b.dataset.del); destroy(); openHolds(); });
    });
  }

  /* ------------------------------------------------------------------ *
   * Render
   * ------------------------------------------------------------------ */
  var viewRef = null;
  function render(view) {
    viewRef = view;
    var cfg = D.settings.get();
    var cust = null;
    if (state.phone || (state.patient && state.patient !== 'Walk-in Customer')) {
      cust = D.customers.all().filter(function (c) {
        return (state.phone && c.phone === state.phone) || (!state.phone && K.norm(c.name) === K.norm(state.patient));
      })[0] || null;
    }
    view.innerHTML =
      '<div class="page-head"><div><div class="eyebrow">' + S.icon('cart', 'icon-sm') + ' Counter</div>' +
      '<h2>Billing</h2><p class="lede">Search or scan, check the batch, take payment. Stock is deducted first-expiry-first-out.</p></div>' +
      '<div class="head-actions"><button class="btn btn-outline" id="billHolds">' + S.icon('clock') + ' Holds</button>' +
      '<button class="btn btn-outline" id="billHistory">' + S.icon('receipt') + ' Sales</button></div></div>' +
      '<div class="billing">' +
      '<section class="bill-left">' +
      '<div class="card bill-search-card"><div class="bill-search-row">' +
      '<div class="bill-search-wrap">' + S.icon('search') +
      '<input class="bill-search-input" id="billSearch" type="text" autocomplete="off" placeholder="Scan barcode or search name, generic, company…" value="' + S.esc(state.search) + '">' +
      '</div><button class="btn btn-icon btn-outline" id="billClear" aria-label="Clear search">' + S.icon('x') + '</button></div>' +
      '<div class="bill-filter-row">' +
      ['all:All', 'stock:In stock', 'low:Low stock', 'expiring:Expiring'].map(function (f) {
        var parts = f.split(':');
        return '<button class="chip" data-filter="' + parts[0] + '" aria-pressed="' + (state.filter === parts[0]) + '">' + parts[1] + '</button>';
      }).join('') +
      '<span class="right table-note" id="billResultCount"></span></div></div>' +
      '<div class="med-list" id="billResults"></div>' +
      '</section>' +
      '<aside class="bill-right"><div class="card cart-card">' +
      '<div class="cart-head">' + S.icon('shopping-bag') + '<h3>Current sale</h3><span class="cart-badge" id="cartCount">0 items</span>' +
      '<button class="btn btn-sm btn-ghost right" id="holdBtn" title="Park this bill">' + S.icon('clock', 'icon-sm') + ' Hold</button></div>' +
      '<div class="cart-customer">' +
      '<div class="field"><label for="custName">Customer</label><input class="input" id="custName" list="custList" value="' + S.esc(state.patient) + '" autocomplete="off"></div>' +
      '<div class="field"><label for="custPhone">Phone</label><input class="input" id="custPhone" list="custList" value="' + S.esc(state.phone) + '" autocomplete="off"></div>' +
      '<datalist id="custList">' + D.customers.all().slice(0, 60).map(function (c) { return '<option value="' + S.esc(c.name) + '">' + S.esc(c.phone || '') + '</option>'; }).join('') + '</datalist>' +
      '<div class="cust-note" id="custNote">' + (cust ? 'Credit due ' + S.money(Math.max(0, cust.balance)) + (cust.salesCount ? ' · ' + cust.salesCount + ' invoices' : '') : 'Walk-in sale') + '</div>' +
      '</div>' +
      '<div class="cart-lines" id="cartLines"></div>' +
      '<div class="cart-totals" id="cartTotals"></div>' +
      '<div class="cart-actions"><button class="btn btn-primary" id="completeSaleBtn">' + S.icon('check') + ' Complete sale</button>' +
      '<div class="secondary-row"><button class="btn btn-outline" id="clearCartBtn">' + S.icon('trash', 'icon-sm') + ' Clear</button>' +
      '<button class="btn btn-outline" id="holdBtn2">' + S.icon('clock', 'icon-sm') + ' Hold</button></div></div>' +
      '</div></aside></div>';

    renderResults();
    renderCart();
    $('billResultCount').textContent = state.results.length + ' medicines';

    var input = $('billSearch');
    input.addEventListener('input', function () {
      state.search = input.value;
      state.highlight = 0;
      renderResults();
      $('billResultCount').textContent = state.results.length + ' medicines';
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); state.highlight = Math.min(state.highlight + 1, state.results.length - 1); renderResults(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); state.highlight = Math.max(0, state.highlight - 1); renderResults(); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        if (state.results[state.highlight]) { addMedicine(state.results[state.highlight].id); }
        else if (state.search && state.results.length === 1) { addMedicine(state.results[0].id); }
        else { U.toast('No medicine selected', { type: 'warning' }); }
      } else if (e.key === 'Escape') {
        state.search = '';
        input.value = '';
        renderResults();
      }
    });
    $('billClear').addEventListener('click', function () {
      state.search = ''; input.value = ''; input.focus(); renderResults();
    });
    view.querySelectorAll('[data-filter]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.filter = btn.dataset.filter;
        view.querySelectorAll('[data-filter]').forEach(function (b) { b.setAttribute('aria-pressed', b === btn); });
        state.highlight = 0;
        renderResults();
        $('billResultCount').textContent = state.results.length + ' medicines';
      });
    });

    var nameInput = $('custName'), phoneInput = $('custPhone');
    function customerChanged() {
      state.patient = nameInput.value.trim() || 'Walk-in Customer';
      state.phone = phoneInput.value.trim();
      var match = D.customers.all().filter(function (c) {
        return (state.phone && c.phone === state.phone) || K.norm(c.name) === K.norm(state.patient);
      })[0];
      $('custNote').textContent = match
        ? 'Credit due ' + S.money(Math.max(0, match.balance)) + (match.salesCount ? ' · ' + match.salesCount + ' invoices' : '')
        : (state.patient === 'Walk-in Customer' ? 'Walk-in sale' : 'New customer');
    }
    nameInput.addEventListener('input', customerChanged);
    phoneInput.addEventListener('input', customerChanged);
    nameInput.addEventListener('change', function () {
      var match = D.customers.all().filter(function (c) { return K.norm(c.name) === K.norm(state.patient); })[0];
      if (match && match.phone && !phoneInput.value) { phoneInput.value = match.phone; state.phone = match.phone; customerChanged(); }
    });

    $('completeSaleBtn').addEventListener('click', complete);
    $('clearCartBtn').addEventListener('click', function () {
      if (!state.cart.length) return;
      U.confirm({ title: 'Clear the cart?', message: 'Every line will be removed.', danger: true, confirmLabel: 'Clear cart' })
        .then(function (ok) { if (ok) { state.cart = []; renderCart(); } });
    });
    ['holdBtn', 'holdBtn2'].forEach(function (id) {
      var b = $(id); if (b) b.addEventListener('click', hold);
    });
    $('billHolds').addEventListener('click', openHolds);
    $('billHistory').addEventListener('click', function () { PMS.router.go('sales'); });

    setTimeout(function () { input.focus(); }, 40);
    PMS.billing.state = state;
  }

  PMS.billing = {
    state: state,
    addMedicine: addMedicine,
    complete: complete,
    openHolds: openHolds,
    printReceipt: printReceipt
  };

  PMS.register('billing', {
    title: 'Billing',
    subtitle: 'Counter sales, payments and receipts',
    icon: 'cart',
    render: render
  });
})(window);
