/** Sales history, invoice detail and customer returns. */
(function (root) {
  'use strict';
  var PMS = root.PMS, K = root.KPCore, D = PMS.data, C = PMS.commerce;
  var S = PMS.shell, U = root.KPUI;

  var filters = {
    q: '', status: '', payment: '',
    from: K.startOfMonthISO(D.today()), to: D.today()
  };
  var viewRef = null;

  function rows() {
    var q = K.norm(filters.q);
    return C.sales().filter(function (s) {
      var d = s.dateISO || '';
      if (filters.from && d < filters.from) return false;
      if (filters.to && d > filters.to) return false;
      if (filters.status && (s.status || 'completed') !== filters.status) return false;
      if (filters.payment && s.paymentMode !== filters.payment) return false;
      if (q) {
        var hay = K.norm([s.invoiceNo, s.patient, s.phone, s.id].join(' '));
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function statusBadge(s) {
    var status = s.status || 'completed';
    var label = status === 'partially-returned' ? 'Partly returned' : status === 'returned' ? 'Returned' : 'Completed';
    return '<span class="sale-status ' + status + '">' + label + '</span>';
  }

  function render(view) {
    viewRef = view;
    var list = rows();
    var totals = list.reduce(function (acc, s) {
      acc.gross += K.num(s.grand, 0);
      acc.net += C.net(s);
      acc.refunds += K.num(s.refundedAmount, 0);
      acc.profit += C.netProfit(s);
      if (String(s.paymentMode).toLowerCase() === 'credit') acc.credit += D.saleDue(s);
      return acc;
    }, { gross: 0, net: 0, refunds: 0, profit: 0, credit: 0 });

    view.innerHTML =
      '<div class="page-head"><div><div class="eyebrow">' + S.icon('receipt', 'icon-sm') + ' Counter</div>' +
      '<h2>Sales</h2><p class="lede">Invoices, returns and credit settlement.</p></div>' +
      '<div class="head-actions"><button class="btn btn-outline" id="salesExport">' + S.icon('download') + ' Export</button>' +
      '<button class="btn btn-primary" id="salesNew">' + S.icon('plus') + ' New sale</button></div></div>' +

      '<div class="rep-summary">' +
      S.stat('Invoices', String(list.length), 'in the selected period', 'receipt', 'info') +
      S.stat('Net sales', S.money(totals.net), S.money(totals.refunds) + ' refunded', 'wallet', 'success') +
      S.stat('Gross profit', S.money(totals.profit), 'net of returns', 'trend-up', 'navy') +
      S.stat('Credit outstanding', S.money(totals.credit), 'from these invoices', 'users', 'warning') +
      '</div>' +

      '<div class="toolbar"><div class="toolbar-row">' +
      '<div class="field grow"><label for="saleSearch">Search</label><div class="search-wrap">' + S.icon('search') +
      '<input class="input" id="saleSearch" type="search" placeholder="Invoice, customer or phone…" value="' + S.esc(filters.q) + '"></div></div>' +
      '<div class="field"><label for="saleFrom">From</label><input class="input" id="saleFrom" type="date" value="' + filters.from + '"></div>' +
      '<div class="field"><label for="saleTo">To</label><input class="input" id="saleTo" type="date" value="' + filters.to + '"></div>' +
      '<div class="field"><label for="saleStatus">Status</label><select class="select" id="saleStatus">' +
      [['', 'All statuses'], ['completed', 'Completed'], ['partially-returned', 'Partly returned'], ['returned', 'Returned']].map(function (o) {
        return '<option value="' + o[0] + '"' + (filters.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><label for="salePayment">Payment</label><select class="select" id="salePayment">' +
      ['', 'Cash', 'Card', 'Bank Transfer', 'Credit'].map(function (p) {
        return '<option value="' + p + '"' + (filters.payment === p ? ' selected' : '') + '>' + (p || 'All payments') + '</option>';
      }).join('') + '</select></div>' +
      '<button class="btn btn-outline" id="saleToday">Today</button>' +
      '<button class="btn btn-ghost" id="saleAll">All time</button>' +
      '</div></div>' +

      '<div class="table-card"><div class="table-wrap"><table class="grid">' +
      '<thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th class="num">Items</th><th>Payment</th><th class="num">Total</th><th>Status</th><th style="width:70px"></th></tr></thead><tbody>' +
      (list.length ? list.map(function (s) {
        var count = (s.items || []).reduce(function (n, it) { return n + K.num(it.quantity, 0); }, 0);
        return '<tr data-sale="' + S.esc(s.id) + '" style="cursor:pointer">' +
          '<td data-label="Invoice"><div class="strong">' + S.esc(s.invoiceNo || s.id) + '</div><div class="sub">' + S.esc(s.servedBy || '') + '</div></td>' +
          '<td data-label="Date">' + S.dateTime(s.datetime) + '</td>' +
          '<td data-label="Customer">' + S.esc(s.patient || 'Walk-in') + '<div class="sub">' + S.esc(s.phone || '') + '</div></td>' +
          '<td class="num" data-label="Items">' + S.qty(count) + '</td>' +
          '<td data-label="Payment">' + S.esc(s.paymentMode) + (String(s.paymentMode).toLowerCase() === 'credit' && D.saleDue(s) > 0 ? ' <span class="badge badge-warning">due</span>' : '') + '</td>' +
          '<td class="num" data-label="Total"><div class="strong">' + S.money(C.net(s)) + '</div>' + (K.num(s.refundedAmount, 0) ? '<div class="sub">−' + S.money(s.refundedAmount) + '</div>' : '') + '</td>' +
          '<td data-label="Status">' + statusBadge(s) + '</td>' +
          '<td class="cell-actions"><button class="btn btn-sm btn-icon btn-ghost" data-open="' + S.esc(s.id) + '" aria-label="Open">' + S.icon('eye', 'icon-sm') + '</button></td>' +
          '</tr>';
      }).join('') : '<tr><td colspan="8">' + S.empty('receipt', 'No invoices in this period', 'Change the dates or complete a sale.') + '</td></tr>') +
      '</tbody></table></div></div>';

    var search = document.getElementById('saleSearch');
    search.addEventListener('input', U.debounce(function () { filters.q = search.value; render(view); }, 200));
    document.getElementById('saleFrom').addEventListener('change', function () { filters.from = this.value; render(view); });
    document.getElementById('saleTo').addEventListener('change', function () { filters.to = this.value; render(view); });
    document.getElementById('saleStatus').addEventListener('change', function () { filters.status = this.value; render(view); });
    document.getElementById('salePayment').addEventListener('change', function () { filters.payment = this.value; render(view); });
    document.getElementById('saleToday').addEventListener('click', function () { filters.from = D.today(); filters.to = D.today(); render(view); });
    document.getElementById('saleAll').addEventListener('click', function () { filters.from = ''; filters.to = ''; render(view); });
    document.getElementById('salesNew').addEventListener('click', function () { PMS.router.go('billing'); });
    document.getElementById('salesExport').addEventListener('click', function () { exportSales(list); });
    view.querySelectorAll('[data-sale]').forEach(function (tr) {
      tr.addEventListener('click', function (e) {
        if (e.target.closest('[data-open]')) return;
        openDetail(tr.dataset.sale, view);
      });
    });
    view.querySelectorAll('[data-open]').forEach(function (btn) {
      btn.addEventListener('click', function (e) { e.stopPropagation(); openDetail(btn.dataset.open, view); });
    });
  }

  function exportSales(list) {
    if (!list.length) { U.toast('Nothing to export', { type: 'warning' }); return; }
    var columns = [
      { key: 'invoiceNo', label: 'Invoice', width: 18 },
      { key: 'dateISO', label: 'Date', width: 12 },
      { key: 'patient', label: 'Customer', width: 22 },
      { key: 'phone', label: 'Phone', width: 16 },
      { key: 'paymentMode', label: 'Payment', width: 14 },
      { key: 'subtotal', label: 'Subtotal', width: 12, type: 'number', value: function (s) { return D.round2(s.subtotal); } },
      { key: 'discountAmount', label: 'Discount', width: 12, type: 'number', value: function (s) { return D.round2(s.discountAmount); } },
      { key: 'grand', label: 'Total', width: 12, type: 'number', value: function (s) { return D.round2(s.grand); } },
      { key: 'refundedAmount', label: 'Refunded', width: 12, type: 'number', value: function (s) { return D.round2(s.refundedAmount); } },
      { key: 'net', label: 'Net', width: 12, type: 'number', value: function (s) { return C.net(s); } },
      { key: 'status', label: 'Status', width: 16 },
      { key: 'items', label: 'Items', width: 30, value: function (s) { return (s.items || []).map(function (i) { return i.name + ' ×' + K.fmtQty(i.quantity); }).join(', '); } }
    ];
    U.exportXLSX({
      filename: 'sales-' + U.stamp(), sheetName: 'Sales',
      title: 'Sales register', subtitle: filters.from + ' to ' + filters.to,
      columns: columns, rows: list,
      totals: { subtotal: D.round2(list.reduce(function (n, s) { return n + K.num(s.subtotal, 0); }, 0)), grand: D.round2(list.reduce(function (n, s) { return n + K.num(s.grand, 0); }, 0)) }
    });
    U.toast('Sales exported', { type: 'success', message: list.length + ' invoices' });
  }

  function openDetail(saleId, view) {
    var sale = C.sales().filter(function (s) { return String(s.id) === String(saleId); })[0];
    if (!sale) { U.toast('Invoice not found', { type: 'error' }); return; }
    var due = D.saleDue(sale);
    var returnedByIndex = {};
    (sale.returns || []).forEach(function (r) {
      (r.items || []).forEach(function (it) { returnedByIndex[it.index] = (returnedByIndex[it.index] || 0) + K.num(it.qty, 0); });
    });
    var canReturn = (sale.items || []).some(function (it, i) { return K.num(it.quantity, 0) - K.num(returnedByIndex[i], 0) > 0; });
    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel xl">' +
      '<div class="modal-head"><div><h3>' + S.esc(sale.invoiceNo || sale.id) + '</h3>' +
      '<div class="sub">' + S.dateTime(sale.datetime) + ' · ' + S.esc(sale.patient) + ' · ' + statusBadge(sale) + '</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body">' +
      '<div class="two-col" style="margin-bottom:14px">' +
      '<div class="card card-pad"><div class="form-section-title">Customer</div>' +
      '<div class="stat-row"><span class="lbl">Name</span><span class="val">' + S.esc(sale.patient || 'Walk-in') + '</span></div>' +
      '<div class="stat-row"><span class="lbl">Phone</span><span class="val">' + S.esc(sale.phone || '—') + '</span></div>' +
      '<div class="stat-row"><span class="lbl">Payment</span><span class="val">' + S.esc(sale.paymentMode) + '</span></div>' +
      (String(sale.paymentMode).toLowerCase() === 'credit' ? '<div class="stat-row"><span class="lbl">Credit due</span><span class="val ' + (due > 0 ? 'text-danger' : 'text-success') + '">' + S.money(due) + '</span></div>' : '') +
      '</div>' +
      '<div class="card card-pad"><div class="form-section-title">Money</div>' +
      '<div class="stat-row"><span class="lbl">Subtotal</span><span class="val">' + S.money(sale.subtotal) + '</span></div>' +
      (sale.discountAmount ? '<div class="stat-row"><span class="lbl">Discount</span><span class="val">− ' + S.money(sale.discountAmount) + '</span></div>' : '') +
      (sale.taxAmount ? '<div class="stat-row"><span class="lbl">Tax</span><span class="val">' + S.money(sale.taxAmount) + '</span></div>' : '') +
      '<div class="stat-row"><span class="lbl">Total</span><span class="val">' + S.money(sale.grand) + '</span></div>' +
      (sale.refundedAmount ? '<div class="stat-row"><span class="lbl">Refunded</span><span class="val text-danger">− ' + S.money(sale.refundedAmount) + '</span></div>' : '') +
      '<div class="stat-row"><span class="lbl">Net</span><span class="val">' + S.money(C.net(sale)) + '</span></div>' +
      '</div></div>' +
      '<div class="table-wrap" style="border:1px solid var(--gray-200);border-radius:10px"><table class="grid">' +
      '<thead><tr><th>Item</th><th>Batch</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Total</th><th class="num">Returned</th></tr></thead><tbody>' +
      (sale.items || []).map(function (it, i) {
        return '<tr><td class="cell-name" data-label="Item"><div class="cell-main"><span class="name">' + S.esc(it.name) + '</span><div class="sub">' + S.esc(it.manufacturer || '') + '</div></div></td>' +
          '<td class="mono" data-label="Batch">' + S.esc(it.batch || '—') + (it.expiry ? '<div class="sub">exp ' + S.date(it.expiry) + '</div>' : '') + '</td>' +
          '<td class="num" data-label="Qty">' + S.qty(it.quantity) + (it.saleMode === 'pack' ? ' pack' : '') + '</td>' +
          '<td class="num" data-label="Price">' + S.money(it.unitPriceUsed) + '</td>' +
          '<td class="num" data-label="Total">' + S.money(it.lineTotal) + '</td>' +
          '<td class="num" data-label="Returned">' + (returnedByIndex[i] ? S.qty(returnedByIndex[i]) : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      ((sale.returns || []).length ? '<div class="form-section-title" style="margin-top:16px">Returns</div><div class="table-wrap" style="border:1px solid var(--gray-200);border-radius:10px"><table class="grid"><thead><tr><th>Date</th><th class="num">Amount</th><th>Method</th><th>Items</th></tr></thead><tbody>' +
        sale.returns.map(function (r) {
          return '<tr><td>' + S.date(r.date) + '</td><td class="num">' + S.money(r.amount) + '</td><td>' + S.esc(r.method) + '</td><td>' + S.esc((r.items || []).map(function (i) { return i.name + ' ×' + K.fmtQty(i.qty); }).join(', ')) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '') +
      '</div>' +
      '<div class="modal-foot"><span class="spacer muted" style="font-size:12px">Profit ' + S.money(C.netProfit(sale)) + '</span>' +
      '<button class="btn btn-outline" data-close>Close</button>' +
      (due > 0 ? '<button class="btn btn-outline" id="saleSettle">' + S.icon('banknote') + ' Settle ' + S.money(due) + '</button>' : '') +
      '<button class="btn btn-outline" id="salePrint">' + S.icon('printer') + ' Print</button>' +
      (canReturn ? '<button class="btn btn-primary" id="saleReturn">' + S.icon('rotate-ccw') + ' Return items</button>' : '') +
      '</div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });
    el.querySelector('#salePrint').addEventListener('click', function () { PMS.billing.printReceipt(sale, true); });
    var ret = el.querySelector('#saleReturn');
    if (ret) ret.addEventListener('click', function () { destroy(); openReturn(sale, view); });
    var settle = el.querySelector('#saleSettle');
    if (settle) settle.addEventListener('click', function () {
      var customer = D.customerKey({ name: sale.patient, phone: sale.phone });
      U.confirm({ title: 'Settle ' + S.money(due) + '?', message: 'This records a cash payment against the oldest outstanding invoices for ' + sale.patient + '.', confirmLabel: 'Record payment' })
        .then(function (ok) {
          if (!ok) return;
          var res = D.customers.pay(customer, due, 'Cash', 'Settlement for ' + (sale.invoiceNo || sale.id));
          if (!res.ok) { U.toast('Could not settle', { type: 'error', message: res.message }); return; }
          U.toast('Payment recorded', { type: 'success', message: S.money(due) });
          destroy();
          if (view) render(view);
        });
    });
  }

  function openReturn(sale, view) {
    var returnedByIndex = {};
    (sale.returns || []).forEach(function (r) {
      (r.items || []).forEach(function (it) { returnedByIndex[it.index] = (returnedByIndex[it.index] || 0) + K.num(it.qty, 0); });
    });
    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel wide">' +
      '<div class="modal-head"><div><h3>Return items</h3><div class="sub">' + S.esc(sale.invoiceNo || sale.id) + ' · ' + S.esc(sale.patient) + '</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body">' +
      '<div class="callout callout-info" style="margin-bottom:12px">' + S.icon('info') + '<div>Returned units are added back to their original batch. A credit sale that was already paid becomes customer store credit.</div></div>' +
      (sale.items || []).map(function (it, i) {
        var remaining = K.num(it.quantity, 0) - K.num(returnedByIndex[i], 0);
        if (remaining <= 0) return '';
        return '<div class="return-line"><div><div class="rl-name">' + S.esc(it.name) + '</div>' +
          '<div class="rl-sub">' + S.esc(it.batch || 'no batch') + ' · ' + S.money(it.unitPriceUsed) + ' · ' + S.qty(remaining) + ' returnable</div></div>' +
          '<input class="input" type="number" min="0" max="' + remaining + '" step="1" value="0" data-ret="' + i + '" data-max="' + remaining + '" data-price="' + K.num(it.unitPriceUsed) + '" data-qty="' + K.num(it.quantity, 0) + '" data-disc="' + K.num(it.lineDiscount, 0) + '">' +
          '<div class="num" data-ret-amount="' + i + '">' + S.money(0) + '</div></div>';
      }).join('') +
      '<div class="row" style="margin-top:14px"><div class="field" style="max-width:180px"><label for="refundMethod">Refund method</label>' +
      '<select class="select" id="refundMethod"><option>Cash</option><option>Card</option><option>Store credit</option></select></div>' +
      '<div class="field grow"><label for="refundNote">Note</label><input class="input" id="refundNote" type="text" placeholder="Optional"></div>' +
      '<div class="right" style="text-align:right"><div class="muted" style="font-size:11px">Refund total</div><div id="refundTotal" style="font-size:20px;font-weight:800;color:var(--navy)">' + S.money(0) + '</div></div></div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close>Cancel</button>' +
      '<button class="btn btn-primary" id="refundConfirm">' + S.icon('rotate-ccw') + ' Record return</button></div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });
    function recalc() {
      var total = 0;
      el.querySelectorAll('[data-ret]').forEach(function (inp) {
        var max = K.num(inp.dataset.max, 0);
        var qty = Math.min(max, Math.max(0, K.num(inp.value, 0)));
        var unit = K.num(inp.dataset.price, 0) - (K.num(inp.dataset.disc, 0) / Math.max(1, K.num(inp.dataset.qty, 1)));
        var amount = D.round2(qty * unit);
        total += amount;
        var cell = el.querySelector('[data-ret-amount="' + inp.dataset.ret + '"]');
        if (cell) cell.textContent = S.money(amount);
      });
      el.querySelector('#refundTotal').textContent = S.money(total);
      return D.round2(total);
    }
    el.querySelectorAll('[data-ret]').forEach(function (inp) {
      inp.addEventListener('input', recalc);
      inp.addEventListener('blur', function () {
        var max = K.num(inp.dataset.max, 0);
        inp.value = Math.min(max, Math.max(0, K.num(inp.value, 0)));
        recalc();
      });
    });
    el.querySelector('#refundConfirm').addEventListener('click', function () {
      var lines = [];
      el.querySelectorAll('[data-ret]').forEach(function (inp) {
        var qty = Math.min(K.num(inp.dataset.max, 0), Math.max(0, K.num(inp.value, 0)));
        if (qty > 0) lines.push({ index: +inp.dataset.ret, qty: qty });
      });
      if (!lines.length) { U.toast('Choose at least one unit to return', { type: 'warning' }); return; }
      var method = el.querySelector('#refundMethod').value;
      var note = el.querySelector('#refundNote').value;
      var res = C.refundSale(sale.id, lines, { method: method, note: note });
      if (!res.ok) { U.toast('Return failed', { type: 'error', message: res.message }); return; }
      destroy();
      U.toast('Return recorded', { type: 'success', message: S.money(res.amount) + (res.fully ? ' · invoice fully returned' : ' · restocked') });
      if (view) render(view);
    });
    recalc();
  }

  function renderFromRoute(view, params) {
    if (!filters.from && !filters.to) { filters.from = ''; filters.to = ''; }
    render(view);
    if (params && params.sale) openDetail(params.sale, view);
  }

  PMS.register('sales', {
    title: 'Sales',
    subtitle: 'Invoices, returns and credit',
    icon: 'receipt',
    render: renderFromRoute
  });
})(window);
