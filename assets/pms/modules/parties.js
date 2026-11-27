/** Parties: customers and suppliers with ledgers and payments. */
(function (root) {
  'use strict';
  var PMS = root.PMS, K = root.KPCore, D = PMS.data, C = PMS.commerce;
  var S = PMS.shell, U = root.KPUI;
  var state = { q: '', onlyDue: false };
  var viewRef = null;

  function isCustomers() { return PMS.router.current() !== 'suppliers'; }

  function customerRows() {
    var q = K.norm(state.q);
    return D.customers.all().filter(function (c) {
      if (state.onlyDue && !(c.balance > 0)) return false;
      if (q && K.norm(c.name + ' ' + c.phone).indexOf(q) === -1) return false;
      return true;
    });
  }
  function supplierRows() {
    var q = K.norm(state.q);
    return D.suppliers.all().filter(function (s) {
      if (state.onlyDue && !(s.balance > 0)) return false;
      if (q && K.norm(s.name + ' ' + (s.phone || '') + ' ' + (s.contact || '')).indexOf(q) === -1) return false;
      return true;
    });
  }

  function render(view) {
    viewRef = view;
    var customers = isCustomers();
    var list = customers ? customerRows() : supplierRows();
    var allC = D.customers.all();
    var receivables = allC.reduce(function (n, c) { return n + Math.max(0, c.balance); }, 0);

    view.innerHTML =
      '<div class="page-head"><div><div class="eyebrow">' + S.icon(customers ? 'users' : 'building', 'icon-sm') + ' Relations</div>' +
      '<h2>' + (customers ? 'Customers' : 'Suppliers') + '</h2>' +
      '<p class="lede">' + (customers ? 'Purchase history, credit balances and settlements.' : 'Purchase history, payables and payment terms.') + '</p></div>' +
      '<div class="head-actions"><button class="btn btn-outline" id="partyExport">' + S.icon('download') + ' Export</button>' +
      '<button class="btn btn-primary" id="partyNew">' + S.icon('plus') + ' Add ' + (customers ? 'customer' : 'supplier') + '</button></div></div>' +

      '<div class="rep-summary">' +
      S.stat('Customers', String(allC.length), allC.filter(function (c) { return c.balance > 0; }).length + ' with a balance', 'users', 'info') +
      S.stat('Receivables', S.money(receivables), 'outstanding credit', 'wallet', 'warning') +
      '</div>' +


      '<div class="toolbar"><div class="toolbar-row">' +
      '<div class="field grow"><label for="partySearch">Search</label><div class="search-wrap">' + S.icon('search') +
      '<input class="input" id="partySearch" type="search" placeholder="Name or phone…" value="' + S.esc(state.q) + '"></div></div>' +
      '<label class="check" style="margin-bottom:9px"><input type="checkbox" id="partyDue" ' + (state.onlyDue ? 'checked' : '') + '> With a balance only</label>' +
      '</div></div>' +

      '<div class="table-card"><div class="table-wrap"><table class="grid">' +
      (customers ?
        '<thead><tr><th>Customer</th><th class="num">Invoices</th><th class="num">Spend</th><th class="num">Balance</th><th>Last purchase</th><th style="width:100px"></th></tr></thead><tbody>' +
        (list.length ? list.map(function (c) {
          return '<tr data-cust="' + encodeURIComponent(c.key) + '" style="cursor:pointer">' +
            '<td class="cell-name" data-label="Customer"><div class="cell-main"><span class="name">' + S.esc(c.name) + '</span><div class="sub">' + S.esc(c.phone || 'No phone') + '</div></div></td>' +
            '<td class="num" data-label="Invoices">' + c.salesCount + '</td>' +
            '<td class="num" data-label="Spend">' + S.money(c.spend) + '</td>' +
            '<td class="num" data-label="Balance">' + (c.balance > 0 ? '<span class="text-danger">' + S.money(c.balance) + '</span>' : (c.advance > 0 ? '<span class="text-success">advance ' + S.money(c.advance) + '</span>' : '—')) + '</td>' +
            '<td data-label="Last purchase">' + (c.lastPurchase ? S.dateTime(c.lastPurchase) : '—') + '</td>' +
            '<td class="cell-actions"><button class="btn btn-sm btn-icon btn-ghost" data-cust-view="' + encodeURIComponent(c.key) + '" aria-label="Open">' + S.icon('eye', 'icon-sm') + '</button>' +
            '<button class="btn btn-sm btn-icon btn-ghost" data-cust-pay="' + encodeURIComponent(c.key) + '" aria-label="Receive payment">' + S.icon('banknote', 'icon-sm') + '</button></td></tr>';
        }).join('') : '<tr><td colspan="6">' + S.empty('users', 'No customers found', 'Customers appear here after their first sale, or add one manually.') + '</td></tr>') + '</tbody>'
        :
        '<thead><tr><th>Supplier</th><th class="num">Purchases</th><th class="num">Purchased</th><th class="num">Balance</th><th>Last purchase</th><th style="width:100px"></th></tr></thead><tbody>' +
        (list.length ? list.map(function (s) {
          return '<tr data-sup="' + encodeURIComponent(s.key) + '" style="cursor:pointer">' +
            '<td class="cell-name" data-label="Supplier"><div class="cell-main"><span class="name">' + S.esc(s.name) + '</span><div class="sub">' + S.esc([s.contact, s.phone].filter(Boolean).join(' · ') || 'No contact') + '</div></div></td>' +
            '<td class="num" data-label="Purchases">' + s.purchases + '</td>' +
            '<td class="num" data-label="Purchased">' + S.money(s.purchaseTotal) + '</td>' +
            '<td class="num" data-label="Balance">' + (s.balance > 0 ? '<span class="text-danger">' + S.money(s.balance) + '</span>' : '—') + '</td>' +
            '<td data-label="Last purchase">' + (s.lastPurchase ? S.date(s.lastPurchase) : '—') + '</td>' +
            '<td class="cell-actions"><button class="btn btn-sm btn-icon btn-ghost" data-sup-view="' + encodeURIComponent(s.key) + '" aria-label="Open">' + S.icon('eye', 'icon-sm') + '</button>' +
            '<button class="btn btn-sm btn-icon btn-ghost" data-sup-pay="' + encodeURIComponent(s.key) + '" aria-label="Pay">' + S.icon('banknote', 'icon-sm') + '</button></td></tr>';
        }).join('') : '<tr><td colspan="6">' + S.empty('building', 'No suppliers found', 'Suppliers appear after a purchase or stock batch.') + '</td></tr>') + '</tbody>') +
      '</table></div></div>';

    view.querySelectorAll('[data-party-tab]').forEach(function (b) {
      b.addEventListener('click', function () { PMS.router.go(b.dataset.partyTab); });
    });
    var search = document.getElementById('partySearch');
    search.addEventListener('input', U.debounce(function () { state.q = search.value; render(view); }, 180));
    document.getElementById('partyDue').addEventListener('change', function () { state.onlyDue = this.checked; render(view); });
    document.getElementById('partyNew').addEventListener('click', function () { openForm(null, customers); });
    document.getElementById('partyExport').addEventListener('click', function () { exportParties(customers, list); });

    view.querySelectorAll('[data-cust],[data-sup]').forEach(function (tr) {
      tr.addEventListener('click', function (e) {
        if (e.target.closest('button')) return;
        if (tr.dataset.cust) openCustomer(decodeURIComponent(tr.dataset.cust), view);
        else openSupplier(decodeURIComponent(tr.dataset.sup), view);
      });
    });
    view.querySelectorAll('[data-cust-view]').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); openCustomer(decodeURIComponent(b.dataset.custView), view); });
    });
    view.querySelectorAll('[data-cust-pay]').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); openPay('customer', decodeURIComponent(b.dataset.custPay), view); });
    });
    view.querySelectorAll('[data-sup-view]').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); openSupplier(decodeURIComponent(b.dataset.supView), view); });
    });
    view.querySelectorAll('[data-sup-pay]').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); openPay('supplier', decodeURIComponent(b.dataset.supPay), view); });
    });
  }

  function exportParties(customers, list) {
    if (!list.length) { U.toast('Nothing to export', { type: 'warning' }); return; }
    if (customers) {
      U.exportXLSX({
        filename: 'customers-' + U.stamp(), sheetName: 'Customers', title: 'Customer balances',
        columns: [
          { key: 'name', label: 'Customer', width: 28 }, { key: 'phone', label: 'Phone', width: 16 },
          { key: 'salesCount', label: 'Invoices', width: 10, type: 'number' },
          { key: 'spend', label: 'Spend', width: 14, type: 'number' }, { key: 'balance', label: 'Balance', width: 14, type: 'number' },
          { key: 'advance', label: 'Advance', width: 12, type: 'number' }, { key: 'lastPurchase', label: 'Last purchase', width: 18 }
        ], rows: list
      });
    } else {
      U.exportXLSX({
        filename: 'suppliers-' + U.stamp(), sheetName: 'Suppliers', title: 'Supplier balances',
        columns: [
          { key: 'name', label: 'Supplier', width: 28 }, { key: 'contact', label: 'Contact', width: 20 },
          { key: 'phone', label: 'Phone', width: 16 }, { key: 'purchases', label: 'Purchases', width: 10, type: 'number' },
          { key: 'purchaseTotal', label: 'Purchased', width: 14, type: 'number' },
          { key: 'balance', label: 'Balance', width: 14, type: 'number' }, { key: 'lastPurchase', label: 'Last purchase', width: 18 }
        ], rows: list
      });
    }
    U.toast('Export ready', { type: 'success' });
  }

  /* ------------------------------------------------------------------ *
   * Detail
   * ------------------------------------------------------------------ */
  function openCustomer(key, view) {
    var c = D.customers.get(key);
    if (!c) return;
    var ledger = C.customerLedger(c.key);
    var running = 0;
    var body = ledger.map(function (r) {
      running += K.num(r.debit, 0) - K.num(r.credit, 0);
      return '<tr><td>' + S.date(r.date) + '</td><td>' + S.esc(r.type) + '</td><td class="mono">' + S.esc(r.ref || '—') + '</td>' +
        '<td class="num">' + (r.debit ? S.money(r.debit) : '—') + '</td><td class="num">' + (r.credit ? S.money(r.credit) : '—') + '</td>' +
        '<td class="num"><strong>' + S.money(running) + '</strong></td></tr>';
    }).join('');
    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel wide">' +
      '<div class="party-head"><div class="party-avatar">' + S.esc((c.name || '?').slice(0, 2).toUpperCase()) + '</div>' +
      '<div><h3 style="font-size:17px">' + S.esc(c.name) + '</h3><div class="sub muted">' + S.esc(c.phone || 'No phone') + ' · ' + c.salesCount + ' invoices</div></div>' +
      '<div class="party-balance"><div class="pb-label">Balance</div><div class="pb-value" style="color:' + (c.balance > 0 ? 'var(--danger)' : 'var(--success)') + '">' + S.money(Math.max(0, c.balance)) + '</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body">' +
      (c.advance > 0 ? '<div class="callout callout-success" style="margin-bottom:12px">' + S.icon('info') + '<div>Store credit available: <strong>' + S.money(c.advance) + '</strong></div></div>' : '') +
      (ledger.length ? '<div class="table-wrap" style="border:1px solid var(--gray-200);border-radius:10px"><table class="ledger"><thead><tr><th>Date</th><th>Type</th><th>Reference</th><th class="num">Debit</th><th class="num">Credit</th><th class="num">Balance</th></tr></thead><tbody>' +
        body + '<tr class="total"><td colspan="3">Closing balance</td><td class="num"></td><td class="num"></td><td class="num">' + S.money(running) + '</td></tr></tbody></table></div>'
        : S.empty('receipt', 'No transactions yet', 'Sales and payments will appear here.')) +
      '</div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close>Close</button>' +
      '<button class="btn btn-outline" id="custEdit">' + S.icon('edit') + ' Edit</button>' +
      '<button class="btn btn-outline" id="custSell">' + S.icon('cart') + ' New sale</button>' +
      (c.balance > 0 ? '<button class="btn btn-primary" id="custPay">' + S.icon('banknote') + ' Receive ' + S.money(c.balance) + '</button>' : '') +
      '</div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });
    el.querySelector('#custEdit').addEventListener('click', function () { destroy(); openForm(c, true); });
    el.querySelector('#custSell').addEventListener('click', function () {
      PMS.billing.state.patient = c.name;
      PMS.billing.state.phone = c.phone || '';
      destroy();
      PMS.router.go('billing');
    });
    var pay = el.querySelector('#custPay');
    if (pay) pay.addEventListener('click', function () { destroy(); openPay('customer', c.key, view); });
  }

  function openSupplier(key, view) {
    var s = D.suppliers.get(key);
    if (!s) return;
    var ledger = C.supplierLedger(s.key);
    var running = 0;
    var body = ledger.map(function (r) {
      running += K.num(r.credit, 0) - K.num(r.debit, 0);
      return '<tr><td>' + S.date(r.date) + '</td><td>' + S.esc(r.type) + '</td><td class="mono">' + S.esc(r.ref || '—') + '</td>' +
        '<td class="num">' + (r.credit ? S.money(r.credit) : '—') + '</td><td class="num">' + (r.debit ? S.money(r.debit) : '—') + '</td>' +
        '<td class="num"><strong>' + S.money(running) + '</strong></td></tr>';
    }).join('');
    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel wide">' +
      '<div class="party-head"><div class="party-avatar">' + S.esc((s.name || '?').slice(0, 2).toUpperCase()) + '</div>' +
      '<div><h3 style="font-size:17px">' + S.esc(s.name) + '</h3><div class="sub muted">' + S.esc([s.contact, s.phone, s.terms].filter(Boolean).join(' · ') || 'No contact details') + '</div></div>' +
      '<div class="party-balance"><div class="pb-label">Payable</div><div class="pb-value" style="color:' + (s.balance > 0 ? 'var(--danger)' : 'var(--success)') + '">' + S.money(Math.max(0, s.balance)) + '</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body">' +
      (ledger.length ? '<div class="table-wrap" style="border:1px solid var(--gray-200);border-radius:10px"><table class="ledger"><thead><tr><th>Date</th><th>Type</th><th>Reference</th><th class="num">Purchase</th><th class="num">Payment</th><th class="num">Balance</th></tr></thead><tbody>' +
        body + '<tr class="total"><td colspan="3">Closing balance</td><td class="num"></td><td class="num"></td><td class="num">' + S.money(running) + '</td></tr></tbody></table></div>'
        : S.empty('truck', 'No purchases yet', 'Supplier invoices appear here.')) +
      '</div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close>Close</button>' +
      '<button class="btn btn-outline" id="supEdit">' + S.icon('edit') + ' Edit</button>' +
      '<button class="btn btn-outline" id="supReceive">' + S.icon('truck') + ' Receive stock</button>' +
      (s.balance > 0 ? '<button class="btn btn-primary" id="supPay">' + S.icon('banknote') + ' Pay ' + S.money(s.balance) + '</button>' : '') +
      '</div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });
    el.querySelector('#supEdit').addEventListener('click', function () { destroy(); openForm(s, false); });
    el.querySelector('#supReceive').addEventListener('click', function () { destroy(); PMS.router.go('purchases', { action: 'new' }); });
    var pay = el.querySelector('#supPay');
    if (pay) pay.addEventListener('click', function () { destroy(); openPay('supplier', s.key, view); });
  }

  /* ------------------------------------------------------------------ *
   * Payment
   * ------------------------------------------------------------------ */
  function openPay(type, key, view) {
    var party = type === 'customer' ? D.customers.get(key) : D.suppliers.get(key);
    if (!party) return;
    var due = Math.max(0, K.num(party.balance, 0));
    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel">' +
      '<div class="modal-head"><div><h3>' + (type === 'customer' ? 'Receive payment' : 'Pay supplier') + '</h3>' +
      '<div class="sub">' + S.esc(party.name) + ' · balance ' + S.money(due) + '</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body"><div class="form-grid">' +
      '<div class="field"><label for="payAmt">Amount *</label><input class="input" id="payAmt" type="number" min="0.01" step="0.01" value="' + due + '"></div>' +
      '<div class="field"><label for="payMethod">Method</label><select class="select" id="payMethod"><option>Cash</option><option>Card</option><option>Bank Transfer</option><option>Cheque</option></select></div>' +
      '<div class="field full"><label for="payNote">Note</label><input class="input" id="payNote" placeholder="Optional reference"></div>' +
      '</div><div class="help">Payments are allocated to the oldest outstanding invoices first.' + (type === 'customer' ? ' Any excess becomes store credit.' : '') + '</div></div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close>Cancel</button>' +
      '<button class="btn btn-primary" id="payGo">' + S.icon('check') + ' Record payment</button></div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });
    el.querySelector('#payGo').addEventListener('click', function () {
      var amount = K.num(el.querySelector('#payAmt').value, 0);
      if (!(amount > 0)) { U.toast('Enter an amount', { type: 'error' }); return; }
      if (amount > due + 0.01) { U.toast('Amount is more than the balance', { type: 'error' }); return; }
      var res = type === 'customer'
        ? D.customers.pay(party.key, amount, el.querySelector('#payMethod').value, el.querySelector('#payNote').value)
        : D.suppliers.pay(party.key, amount, el.querySelector('#payMethod').value, el.querySelector('#payNote').value);
      if (!res.ok) { U.toast('Payment failed', { type: 'error', message: res.message }); return; }
      destroy();
      U.toast('Payment recorded', { type: 'success', message: S.money(amount) + ' · ' + party.name });
      if (view) render(view);
    });
  }

  /* ------------------------------------------------------------------ *
   * Add / edit party
   * ------------------------------------------------------------------ */
  function openForm(party, customer) {
    var isEdit = !!party;
    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel">' +
      '<div class="modal-head"><div><h3>' + (isEdit ? 'Edit ' : 'Add ') + (customer ? 'customer' : 'supplier') + '</h3>' +
      '<div class="sub">Contact details and terms</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body"><div class="form-grid">' +
      '<div class="field full"><label for="partyName">Name *</label><input class="input" id="partyName" value="' + S.esc(party ? party.name : '') + '"></div>' +
      '<div class="field"><label for="partyPhone">Phone</label><input class="input" id="partyPhone" value="' + S.esc(party ? party.phone || '' : '') + '"></div>' +
      '<div class="field"><label for="partyContact">Contact person</label><input class="input" id="partyContact" value="' + S.esc(party ? party.contact || '' : '') + '"></div>' +
      (customer ? '' : '<div class="field full"><label for="partyTerms">Payment terms</label><input class="input" id="partyTerms" placeholder="e.g. 30 days" value="' + S.esc(party ? party.terms || '' : '') + '"></div>') +
      '<div class="field full"><label for="partyNote">Note</label><input class="input" id="partyNote" placeholder="Optional" value="' + S.esc(party ? party.note || '' : '') + '"></div>' +
      '</div></div>' +
      '<div class="modal-foot"><button class="btn btn-outline" data-close>Cancel</button>' +
      '<button class="btn btn-primary" id="partySave">' + S.icon('save') + ' Save</button></div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });
    el.querySelector('#partySave').addEventListener('click', function () {
      var name = el.querySelector('#partyName').value.trim();
      if (!name) { U.toast('Name is required', { type: 'error' }); return; }
      var payload = {
        id: party ? party.id : undefined,
        key: party ? party.key : undefined,
        name: name,
        phone: el.querySelector('#partyPhone').value.trim(),
        contact: el.querySelector('#partyContact').value.trim(),
        note: el.querySelector('#partyNote').value.trim()
      };
      if (!customer) payload.terms = el.querySelector('#partyTerms').value.trim();
      if (customer) D.customers.save(payload); else D.suppliers.save(payload);
      destroy();
      U.toast((customer ? 'Customer' : 'Supplier') + ' saved', { type: 'success', message: name });
      if (viewRef) render(viewRef);
    });
  }

  /* ------------------------------------------------------------------ *
   * Suppliers — the directory kept by the Demand Creator.
   * Only add / edit / delete. Same data, same rules as the Demand Creator.
   * ------------------------------------------------------------------ */
  var WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  var sup = { q: '' };
  var supViewRef = null;

  function trashIcon() {
    return '<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M3 6h18"></path><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>';
  }
  function supplierList() {
    var q = K.norm(sup.q);
    return D.directory.all().filter(function (x) {
      return !q || K.norm([x.name, x.contact, x.email, x.manufacturers.join(' ')].join(' ')).indexOf(q) !== -1;
    });
  }

  function drawSuppliers(view, keepFocus) {
    supViewRef = view;
    var all = D.directory.all(), list = supplierList();
    var available = D.directory.available();
    var mset = {};
    all.forEach(function (x) { x.manufacturers.forEach(function (m) { mset[m] = true; }); });
    var noContact = all.filter(function (x) { return !x.contact; }).length;

    var body;
    if (!available) {
      body = '<tr><td colspan="6">' + S.empty('building', 'Supplier directory not found',
        'Suppliers come from the Demand Creator. Open it once so its directory is saved, then come back here.') +
        '<div style="text-align:center;padding-bottom:18px"><a class="btn btn-primary" href="Kind_Pharmacy_Demand_Creator.html">Open Demand Creator</a></div></td></tr>';
    } else if (!list.length) {
      body = '<tr><td colspan="6">' + S.empty('building', 'No suppliers found', sup.q ? 'Try a different search.' : 'Add your first supplier.') + '</td></tr>';
    } else {
      body = list.map(function (x) {
        var manus = x.manufacturers.length > 3
          ? x.manufacturers.slice(0, 3).join(', ') + ' <span class="sub">+' + (x.manufacturers.length - 3) + ' more</span>'
          : x.manufacturers.join(', ');
        return '<tr data-sup="' + encodeURIComponent(x.name) + '" style="cursor:pointer">' +
          '<td class="cell-name" data-label="Supplier"><div class="cell-main"><span class="name">' + S.esc(x.name) + '</span><div class="sub">' + S.esc(x.email || 'No email') + '</div></div></td>' +
          '<td data-label="Contact">' + (x.contact ? S.esc(x.contact) : '<span class="text-danger">—</span>') + '</td>' +
          '<td data-label="Booking">' + S.esc(x.booking || '—') + '</td>' +
          '<td data-label="Supply">' + S.esc(x.supply || '—') + '</td>' +
          '<td data-label="Manufacturers">' + (manus ? manus : '—') + '</td>' +
          '<td class="cell-actions"><button class="btn btn-sm btn-icon btn-ghost" data-sup-edit="' + encodeURIComponent(x.name) + '" title="Edit" aria-label="Edit ' + S.esc(x.name) + '">' + S.icon('edit', 'icon-sm') + '</button>' +
          '<button class="btn btn-sm btn-icon btn-ghost" data-sup-del="' + encodeURIComponent(x.name) + '" title="Delete" aria-label="Delete ' + S.esc(x.name) + '" style="color:var(--danger)">' + trashIcon() + '</button></td></tr>';
      }).join('');
    }

    view.innerHTML =
      '<div class="page-head"><div><div class="eyebrow">' + S.icon('building', 'icon-sm') + ' Relations</div>' +
      '<h2>Suppliers</h2>' +
      '<p class="lede">Your supplier directory — shared with the Demand Creator.</p></div>' +
      '<div class="head-actions"><button class="btn btn-outline" id="supExport">' + S.icon('download') + ' Export</button>' +
      '<button class="btn btn-primary" id="supNew"' + (available ? '' : ' disabled') + '>' + S.icon('plus') + ' Add supplier</button></div></div>' +

      '<div class="rep-summary">' +
      S.stat('Suppliers', String(all.length), list.length + ' shown', 'building', 'navy') +
      S.stat('Manufacturers', String(Object.keys(mset).length), 'covered by suppliers', 'package', 'info') +
      S.stat('Missing contact', String(noContact), noContact ? 'add a phone number' : 'all have a contact', 'alert', noContact ? 'warning' : 'success') +
      '</div>' +

      '<div class="toolbar"><div class="toolbar-row">' +
      '<div class="field grow"><label for="supSearch">Search</label><div class="search-wrap">' + S.icon('search') +
      '<input class="input" id="supSearch" type="search" placeholder="Supplier, phone, email or manufacturer…" value="' + S.esc(sup.q) + '"></div></div>' +
      '</div></div>' +

      '<div class="table-card"><div class="table-wrap"><table class="grid">' +
      '<thead><tr><th>Supplier</th><th>Contact</th><th>Booking days</th><th>Supply days</th><th>Manufacturers</th><th style="width:100px"></th></tr></thead>' +
      '<tbody>' + body + '</tbody></table></div></div>';

    var search = view.querySelector('#supSearch');
    search.addEventListener('input', U.debounce(function () { sup.q = search.value; drawSuppliers(view, true); }, 180));
    if (keepFocus) { search.focus(); try { search.setSelectionRange(search.value.length, search.value.length); } catch (e) { /* not supported for this input type */ } }

    view.querySelector('#supNew').addEventListener('click', function () { openSupplierForm(null); });
    view.querySelector('#supExport').addEventListener('click', function () {
      var rows = supplierList().map(function (x) {
        return { name: x.name, contact: x.contact, email: x.email, booking: x.booking, supply: x.supply, manufacturers: x.manufacturers.join('; ') };
      });
      if (!rows.length) { U.toast('Nothing to export', { type: 'warning' }); return; }
      U.exportXLSX({
        filename: 'suppliers-' + U.stamp(), sheetName: 'Suppliers', title: 'Supplier directory',
        columns: [
          { key: 'name', label: 'Supplier', width: 30 }, { key: 'contact', label: 'Contact', width: 22 },
          { key: 'email', label: 'Email', width: 26 }, { key: 'booking', label: 'Booking days', width: 20 },
          { key: 'supply', label: 'Supply days', width: 20 }, { key: 'manufacturers', label: 'Manufacturers', width: 60 }
        ], rows: rows
      });
      U.toast('Export ready', { type: 'success' });
    });
    view.querySelectorAll('[data-sup]').forEach(function (tr) {
      tr.addEventListener('click', function (e) {
        if (e.target.closest('[data-sup-edit],[data-sup-del]')) return;
        openSupplierForm(decodeURIComponent(tr.dataset.sup));
      });
    });
    view.querySelectorAll('[data-sup-edit]').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); openSupplierForm(decodeURIComponent(b.dataset.supEdit)); });
    });
    view.querySelectorAll('[data-sup-del]').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); confirmDeleteSupplier(decodeURIComponent(b.dataset.supDel)); });
    });
  }

  function renderSuppliers(view) {
    drawSuppliers(view);
    // Pull the newest directory from Google Sheets (e.g. edited on another device or in the Demand Creator).
    D.directory.refresh().then(function (changed) {
      if (changed && supViewRef === view && PMS.router.current() === 'suppliers' && !document.querySelector('.modal.open')) drawSuppliers(view);
    });
  }

  function confirmDeleteSupplier(name, after) {
    U.confirm({
      title: 'Delete supplier?',
      message: '"' + name + '" will be removed from the supplier directory, here and in the Demand Creator. Demand list items that already use it keep their saved details.',
      danger: true, confirmLabel: 'Delete supplier'
    }).then(function (ok) {
      if (!ok) return;
      var res = D.directory.remove(name);
      if (!res.ok) { U.toast('Could not delete', { type: 'error', message: res.message }); return; }
      U.toast('Supplier deleted', { type: 'success', message: name });
      if (after) after();
      if (supViewRef) drawSuppliers(supViewRef);
    });
  }

  function openSupplierForm(original) {
    var edit = !!original;
    var cur = edit ? (D.directory.all().filter(function (x) { return x.name === original; })[0] || null) : null;
    if (edit && !cur) { U.toast('Supplier not found', { type: 'error' }); return; }
    cur = cur || { name: '', contact: '', email: '', booking: '', supply: '', manufacturers: [] };
    var picked = {};
    cur.manufacturers.forEach(function (m) { picked[m] = true; });
    var allManus = D.directory.manufacturers();
    var bookingSet = {}, supplySet = {};
    String(cur.booking || '').split(',').forEach(function (d) { if (d.trim()) bookingSet[d.trim()] = true; });
    String(cur.supply || '').split(',').forEach(function (d) { if (d.trim()) supplySet[d.trim()] = true; });
    function days(group, set) {
      return WEEKDAYS.map(function (d) {
        return '<label class="check" style="margin:0 12px 6px 0"><input type="checkbox" data-' + group + '="' + d + '"' + (set[d] ? ' checked' : '') + '> ' + d.slice(0, 3) + '</label>';
      }).join('');
    }

    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel wide">' +
      '<div class="modal-head"><div><h3>' + (edit ? 'Edit supplier' : 'Add supplier') + '</h3>' +
      '<div class="sub">Saved to the Demand Creator\'s supplier directory</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body"><div class="form-grid">' +
      '<div class="field full"><label for="supName">Supplier / distributor name *</label><input class="input" id="supName" value="' + S.esc(cur.name) + '" placeholder="e.g. Premier Sales (Pvt.) Ltd."></div>' +
      '<div class="field"><label for="supContact">Contact number(s)</label><input class="input" id="supContact" value="' + S.esc(cur.contact) + '" placeholder="e.g. 0300-1234567"></div>' +
      '<div class="field"><label for="supEmail">Email</label><input class="input" id="supEmail" value="' + S.esc(cur.email) + '" placeholder="optional"></div>' +
      '<div class="field full"><label>Booking day(s)</label><div id="supBooking">' + days('book', bookingSet) + '</div></div>' +
      '<div class="field full"><label>Supply day(s)</label><div id="supSupply">' + days('supp', supplySet) + '</div></div>' +
      '<div class="field full"><label for="supManuSearch">Manufacturers this supplier distributes * <span class="sub" id="supManuCount"></span></label>' +
      '<input class="input" id="supManuSearch" type="search" placeholder="Search manufacturers…" autocomplete="off" style="margin-bottom:8px">' +
      '<div id="supManuList" style="max-height:220px;overflow-y:auto;border:1px solid var(--border, #e2e8f0);border-radius:10px;padding:8px 10px"></div></div>' +
      '</div></div>' +
      '<div class="modal-foot">' +
      (edit ? '<button class="btn btn-outline" id="supDelete" style="color:var(--danger);margin-right:auto">' + trashIcon() + ' Delete</button>' : '') +
      '<button class="btn btn-outline" data-close>Cancel</button>' +
      '<button class="btn btn-primary" id="supSave">' + S.icon('check') + ' Save supplier</button></div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });

    function drawManus() {
      var q = K.norm(el.querySelector('#supManuSearch').value);
      var matches = allManus.filter(function (m) { return !q || K.norm(m).indexOf(q) !== -1; });
      // ticked ones first, then A→Z (like the Demand Creator)
      matches.sort(function (a, b) { return (picked[b] ? 1 : 0) - (picked[a] ? 1 : 0) || a.localeCompare(b); });
      matches = matches.slice(0, 400);
      el.querySelector('#supManuList').innerHTML = matches.length ? matches.map(function (m) {
        return '<label class="check" style="display:flex;margin:2px 0"><input type="checkbox" data-manu="' + S.esc(m) + '"' + (picked[m] ? ' checked' : '') + '> ' + S.esc(m) + '</label>';
      }).join('') : '<div class="sub">No manufacturers match.</div>';
      el.querySelectorAll('#supManuList [data-manu]').forEach(function (cb) {
        cb.addEventListener('change', function () {
          if (cb.checked) picked[cb.dataset.manu] = true; else delete picked[cb.dataset.manu];
          drawManus();
        });
      });
      el.querySelector('#supManuCount').textContent = '(' + Object.keys(picked).length + ' selected)';
    }
    drawManus();
    el.querySelector('#supManuSearch').addEventListener('input', U.debounce(drawManus, 120));

    function chosen(group) {
      var on = {};
      el.querySelectorAll('[data-' + group + ']:checked').forEach(function (c) { on[c.dataset[group]] = true; });
      return WEEKDAYS.filter(function (d) { return on[d]; }).join(', ');
    }
    el.querySelector('#supSave').addEventListener('click', function () {
      var res = D.directory.save(original, {
        name: el.querySelector('#supName').value,
        contact: el.querySelector('#supContact').value.trim(),
        email: el.querySelector('#supEmail').value.trim(),
        booking: chosen('book'), supply: chosen('supp'),
        manufacturers: Object.keys(picked)
      });
      if (!res.ok) { U.toast('Not saved', { type: 'error', message: res.message }); return; }
      destroy();
      U.toast('Supplier saved', { type: 'success', message: res.name + (res.demandUpdated ? ' · ' + res.demandUpdated + ' demand item(s) updated' : '') });
      if (supViewRef) drawSuppliers(supViewRef);
    });
    var del = el.querySelector('#supDelete');
    if (del) del.addEventListener('click', function () { destroy(); confirmDeleteSupplier(original); });
    setTimeout(function () { var n = el.querySelector('#supName'); if (n) n.focus(); }, 60);
  }

  PMS.register('customers', {
    title: 'Customers',
    subtitle: 'Customer ledger and credit',
    icon: 'users',
    render: render
  });
  PMS.register('suppliers', {
    title: 'Suppliers',
    subtitle: 'Supplier directory (shared with the Demand Creator)',
    icon: 'building',
    render: renderSuppliers
  });
})(window);
