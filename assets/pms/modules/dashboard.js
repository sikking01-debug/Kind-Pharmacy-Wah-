/** Dashboard module. */
(function (root) {
  'use strict';
  var PMS = root.PMS, K = root.KPCore, D = PMS.data, C = PMS.commerce;
  var S = PMS.shell;
  var charts = [];

  function trend(days) {
    var out = [];
    var t = D.today();
    var sales = C.sales();
    for (var i = days - 1; i >= 0; i--) {
      var iso = K.addDays(t, -i);
      out.push({ iso: iso, label: K.fmtDate(iso, 'short'), sales: 0, profit: 0 });
    }
    var index = {};
    out.forEach(function (d) { index[d.iso] = d; });
    sales.forEach(function (s) {
      var d = index[s.dateISO];
      if (!d) return;
      d.sales += C.net(s);
      d.profit += C.netProfit(s);
    });
    out.forEach(function (d) { d.sales = D.round2(d.sales); d.profit = D.round2(d.profit); });
    return out;
  }

  function yesterday(metrics) {
    var t = D.today(), y = K.addDays(t, -1);
    var sales = C.sales().filter(function (s) { return s.dateISO === y; });
    var total = sales.reduce(function (n, s) { return n + C.net(s); }, 0);
    var profit = sales.reduce(function (n, s) { return n + C.netProfit(s); }, 0);
    return { sales: D.round2(total), profit: D.round2(profit), invoices: sales.length };
  }

  function delta(curr, prev) {
    if (!prev && !curr) return '<span class="badge badge-neutral">no change</span>';
    if (!prev) return '<span class="badge badge-success">new</span>';
    var pct = ((curr - prev) / prev) * 100;
    if (Math.abs(pct) < 1) return '<span class="badge badge-neutral">flat</span>';
    return '<span class="badge badge-' + (pct >= 0 ? 'success' : 'danger') + '">' + (pct >= 0 ? '+' : '') + pct.toFixed(0) + '%</span>';
  }

  function render(view) {
    charts.forEach(function (c) { try { c.destroy(); } catch (e) {} });
    charts = [];
    var m = C.metrics();
    var y = yesterday(m);
    var t = D.today();
    var cfg = D.settings.get();
    var days = trend(14);
    var maxSale = Math.max.apply(null, days.map(function (d) { return d.sales; }).concat([1]));

    var alerts = [];
    m.lowStock.slice(0, 4).forEach(function (med) {
      alerts.push({ tone: 'warning', name: med.name, sub: 'Low stock', val: S.qty(med.stockSellable) + ' left', go: ['inventory', { q: med.name }] });
    });
    m.expiring.slice(0, 4).forEach(function (b) {
      alerts.push({ tone: 'info', name: b.name, sub: 'Batch ' + (b.batch || 'â€”') + ' Â· ' + K.fmtDate(b.expiry, 'short'), val: Math.max(0, K.daysUntil(b.expiry, t)) + ' d', go: ['inventory', { q: b.name }] });
    });
    if (!alerts.length) {
      alerts.push({ tone: 'success', name: 'No stock alerts', sub: 'Stock levels and expiry dates look healthy', val: '', go: null });
    }

    var recent = m.recent.slice(0, 7);

    view.innerHTML =
      '<div class="page-head"><div>' +
      '<div class="eyebrow">' + S.icon('activity', 'icon-sm') + ' Live overview</div>' +
      '<h2>Today at a glance</h2>' +
      '<p class="lede">' + K.fmtDate(t) + ' Â· ' + cfg.store.name + '</p>' +
      '</div><div class="head-actions">' +
      '<button class="btn btn-outline" id="dashPurchase">' + S.icon('truck') + ' Receive stock</button>' +
      '<button class="btn btn-primary" id="dashSale">' + S.icon('cart') + ' New sale</button>' +
      '</div></div>' +

      '<div class="dash-kpis">' +
      S.stat("Today's sales", S.money(m.today.sales), delta(m.today.sales, y.sales), 'wallet', 'info') +
      S.stat("Today's profit", S.money(m.today.profit), delta(m.today.profit, y.profit), 'trend-up', 'success') +
      S.stat('Invoices today', String(m.today.invoices), S.qty(m.today.items) + ' items sold', 'receipt', 'navy') +
      S.stat('Average basket', S.money(m.today.invoices ? m.today.sales / m.today.invoices : 0), 'per invoice', 'calculator', 'muted') +
      S.stat('Receivables', S.money(m.receivables), 'outstanding customer credit', 'users', 'warning') +
      S.stat('Payables', S.money(m.payables), 'supplier balances', 'truck', 'danger') +
      S.stat('Stock value', S.money(m.stockValue), S.qty(m.stockUnits) + ' units on hand', 'package', 'success') +
      S.stat('Expired stock', S.money(m.expiredValue), m.expired.length + ' batches to clear', 'alert', 'danger') +
      '</div>' +

      '<div class="dash-grid">' +
      '<div class="card"><div class="card-head"><div><h3>Sales &amp; profit</h3><div class="hint">Last 14 days Â· net of returns</div></div>' +
      '<div class="legend"><span><i style="background:#0ea5e9"></i> Sales</span><span><i style="background:#16a34a"></i> Profit</span></div></div>' +
      '<div class="card-pad"><div class="dash-chart"><canvas id="dashTrend"></canvas></div>' +
      (maxSale <= 0 ? '<div class="callout callout-info" style="margin-top:10px">' + S.icon('info') + '<div>No sales recorded in the last 14 days. Complete a sale in Billing to see the trend.</div></div>' : '') +
      '</div></div>' +

      '<div class="card"><div class="card-head"><div><h3>Quick actions</h3><div class="hint">The daily jobs</div></div></div>' +
      '<div class="card-pad"><div class="quick-grid">' +
      quick('cart', 'i-info', 'New sale', 'Open the counter', 'billing') +
      quick('truck', 'i-success', 'Receive stock', 'Record a purchase', 'purchases') +
      quick('plus', 'i-navy', 'Add medicine', 'Extend the catalog', 'inventory') +
      quick('recycle', 'i-warning', 'Expiry & returns', 'Plan company returns', null, 'Expired_Medicines.html') +
      '</div>' +
      '<div class="divider" style="margin:14px 0"></div>' +
      '<div class="row" style="justify-content:space-between;margin-bottom:4px"><strong style="font-size:12px">Needs attention</strong><button class="btn btn-sm btn-ghost" id="dashAllAlerts">View inventory</button></div>' +
      '<div class="alert-list">' + alerts.map(function (a) {
        return '<div class="alert-row" data-alert="' + (a.go ? a.go[0] + '|' + (a.go[1] ? a.go[1].q || '' : '') : '') + '">' +
          '<span class="dot" style="background:' + (a.tone === 'warning' ? 'var(--warning)' : a.tone === 'info' ? 'var(--sky)' : a.tone === 'success' ? 'var(--success)' : 'var(--danger)') + '"></span>' +
          '<div style="min-width:0"><div class="a-name">' + S.esc(a.name) + '</div><div class="a-sub">' + S.esc(a.sub) + '</div></div>' +
          (a.val ? '<span class="a-val">' + S.esc(a.val) + '</span>' : '') + '</div>';
      }).join('') + '</div></div></div>' +
      '</div>' +

      '<div class="dash-grid">' +
      '<div class="table-card"><div class="card-head"><div><h3>Recent sales</h3><div class="hint">Latest invoices</div></div>' +
      '<button class="btn btn-sm btn-outline" id="dashAllSales">All sales ' + S.icon('arrow-right', 'icon-sm') + '</button></div>' +
      '<div class="table-wrap"><table class="grid"><thead><tr><th>Invoice</th><th>Customer</th><th>Payment</th><th class="num">Total</th><th>Status</th></tr></thead><tbody>' +
      (recent.length ? recent.map(function (s) {
        return '<tr>' +
          '<td data-label="Invoice"><div class="strong">' + S.esc(s.invoiceNo || s.id) + '</div><div class="sub">' + S.dateTime(s.datetime) + '</div></td>' +
          '<td data-label="Customer">' + S.esc(s.patient || 'Walk-in') + '<div class="sub">' + S.esc(s.phone || '') + '</div></td>' +
          '<td data-label="Payment">' + S.esc(s.paymentMode || 'Cash') + '</td>' +
          '<td class="num" data-label="Total">' + S.money(C.net(s)) + '</td>' +
          '<td data-label="Status">' + statusBadge(s) + '</td></tr>';
      }).join('') : '<tr><td colspan="5">' + S.empty('receipt', 'No sales yet', 'Complete the first sale from Billing.') + '</td></tr>') +
      '</tbody></table></div></div>' +

      '<div class="stack">' +
      '<div class="card"><div class="card-head"><div><h3>Top medicines</h3><div class="hint">This month by revenue</div></div></div>' +
      '<div class="card-pad"><div class="stat-list">' +
      (m.topItems.length ? m.topItems.slice(0, 5).map(function (it, i) {
        return '<div class="stat-row"><span class="dot" style="background:' + ['#0ea5e9', '#16a34a', '#f59e0b', '#7c3aed', '#64748b'][i % 5] + '"></span>' +
          '<span class="lbl" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + S.esc(it.name) + '</span>' +
          '<span class="val">' + S.money(it.revenue) + '</span></div>';
      }).join('') : '<div class="muted" style="font-size:12.5px">No sales this month yet.</div>') +
      '</div></div></div>' +
      '<div class="card"><div class="card-head"><div><h3>Stock health</h3><div class="hint">Catalog coverage</div></div></div>' +
      '<div class="card-pad"><div class="stat-list">' +
      '<div class="stat-row"><span class="dot" style="background:var(--success)"></span><span class="lbl">Medicines tracked</span><span class="val">' + m.medicines + '</span></div>' +
      '<div class="stat-row"><span class="dot" style="background:var(--warning)"></span><span class="lbl">Low stock</span><span class="val">' + m.lowStock.length + '</span></div>' +
      '<div class="stat-row"><span class="dot" style="background:var(--danger)"></span><span class="lbl">Out of stock</span><span class="val">' + m.outOfStock.length + '</span></div>' +
      '<div class="stat-row"><span class="dot" style="background:var(--sky)"></span><span class="lbl">Expiring in ' + cfg.expiryWarningDays + ' days</span><span class="val">' + m.expiring.length + '</span></div>' +
      '</div></div></div>' +
      '</div></div>';

    if (typeof Chart !== 'undefined') {
      var ctx = document.getElementById('dashTrend');
      if (ctx) {
        charts.push(new Chart(ctx, {
          type: 'line',
          data: {
            labels: days.map(function (d) { return d.label; }),
            datasets: [
              { label: 'Sales', data: days.map(function (d) { return d.sales; }), borderColor: '#0ea5e9', backgroundColor: 'rgba(14,165,233,.12)', fill: true, tension: .35, pointRadius: 2 },
              { label: 'Profit', data: days.map(function (d) { return d.profit; }), borderColor: '#16a34a', backgroundColor: 'rgba(22,163,74,.08)', fill: true, tension: .35, pointRadius: 2 }
            ]
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { y: { beginAtZero: true, grid: { color: '#eef1f5' }, ticks: { callback: function (v) { return Math.abs(v) >= 1000 ? K.compactMoney(v) : (Math.abs(v % 1) > 0.001 ? v.toFixed(1) : String(Math.round(v))); } } }, x: { grid: { display: false } } }
          }
        }));
      }
    }

    document.getElementById('dashSale').addEventListener('click', function () { PMS.router.go('billing'); });
    document.getElementById('dashPurchase').addEventListener('click', function () { PMS.router.go('purchases', { action: 'new' }); });
    document.getElementById('dashAllSales').addEventListener('click', function () { PMS.router.go('sales'); });
    document.getElementById('dashAllAlerts').addEventListener('click', function () { PMS.router.go('inventory'); });
    view.querySelectorAll('[data-alert]').forEach(function (row) {
      row.addEventListener('click', function () {
        var parts = row.dataset.alert.split('|');
        if (parts[0]) PMS.router.go(parts[0], parts[1] ? { q: parts[1] } : {});
      });
    });
    view.querySelectorAll('[data-go]').forEach(function (btn) {
      btn.addEventListener('click', function () { PMS.router.go(btn.dataset.go); });
    });
  }

  function quick(icon, tone, title, sub, route, href) {
    var inner = '<span class="q-ico kpi-ico ' + tone + '">' + S.icon(icon, 'icon-sm') + '</span><span><span class="q-t">' + S.esc(title) + '</span><br><span class="q-s">' + S.esc(sub) + '</span></span>';
    if (href) return '<a class="quick-btn" href="' + href + '">' + inner + '</a>';
    return '<button class="quick-btn" data-go="' + route + '" type="button">' + inner + '</button>';
  }

  function statusBadge(s) {
    var status = s.status || 'completed';
    var label = status === 'partially-returned' ? 'Partly returned' : status === 'returned' ? 'Returned' : 'Completed';
    return '<span class="sale-status ' + status + '">' + label + '</span>';
  }

  PMS.register('dashboard', {
    title: 'Dashboard',
    subtitle: 'Live overview of sales, stock and cash',
    icon: 'grid',
    render: render
  });
})(window);
