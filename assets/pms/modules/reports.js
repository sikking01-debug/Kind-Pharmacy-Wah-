/** Reports: sales, profit, stock, expiry, parties and purchases. */
(function (root) {
  'use strict';
  var PMS = root.PMS, K = root.KPCore, D = PMS.data, C = PMS.commerce;
  var S = PMS.shell, U = root.KPUI;
  var viewRef = null;
  var charts = [];
  /* Each report keeps its OWN date range (a range that suits Sales makes no sense for Expiry). */
  var state = { type: 'sales', ranges: {} };

  function defaultRange(type) {
    var t = D.today();
    // whole-business views start with "all dates" so nothing is hidden by default
    if (type === 'expiry' || type === 'receivables' || type === 'payables') return { from: '', to: '', quick: 'all' };
    return { from: K.startOfMonthISO(t), to: t, quick: 'month' };
  }
  function rangeFor(type) {
    if (!state.ranges[type]) state.ranges[type] = defaultRange(type);
    return state.ranges[type];
  }
  Object.defineProperty(state, 'from', { get: function () { return rangeFor(state.type).from; }, set: function (v) { rangeFor(state.type).from = v; } });
  Object.defineProperty(state, 'to', { get: function () { return rangeFor(state.type).to; }, set: function (v) { rangeFor(state.type).to = v; } });

  var QUICK_PERIOD = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7', '7 days'], ['30', '30 days'], ['month', 'This month'], ['last', 'Last month'], ['year', 'This year'], ['all', 'All time']];
  var QUICK_EXPIRY = [['expired', 'Expired'], ['month', 'This month'], ['next', 'Next month'], ['30', 'Next 30 days'], ['90', 'Next 90 days'], ['180', 'Next 6 months'], ['all', 'All']];
  var NOTES = {
    sales: 'Invoices dated in the period.', profit: 'Invoices dated in the period.', items: 'Medicines sold on invoices dated in the period.',
    companies: 'Medicines sold on invoices dated in the period.', payments: 'Invoices dated in the period.',
    stock: 'Received = purchases dated in the period · Sold = units sold in the period · Stock = what is on the shelf now.',
    expiry: 'Batches whose expiry date falls in the period.', purchases: 'Supplier invoices dated in the period.',
    receivables: 'Unpaid credit invoices dated in the period.', payables: 'Unpaid supplier invoices dated in the period.'
  };

  function inRange(iso) { return (!state.from || (iso || '') >= state.from) && (!state.to || (iso || '') <= state.to); }
  function rangeLabel() {
    if (state.from && state.to) return state.from + ' to ' + state.to;
    if (state.from) return 'from ' + state.from;
    if (state.to) return 'up to ' + state.to;
    return 'All dates';
  }
  function monthSpan(iso, offset) {
    var d = new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1 + offset, 1);
    return { from: K.isoFromDate(d), to: K.isoFromDate(new Date(d.getFullYear(), d.getMonth() + 1, 0)) };
  }
  function applyQuick(mode) {
    var t = D.today(), r = rangeFor(state.type), m;
    r.quick = mode;
    if (mode === 'all') { r.from = ''; r.to = ''; }
    else if (mode === 'today') { r.from = t; r.to = t; }
    else if (mode === 'yesterday') { r.from = K.addDays(t, -1); r.to = r.from; }
    else if (mode === '7' && state.type !== 'expiry') { r.from = K.addDays(t, -6); r.to = t; }
    else if (mode === '30' && state.type !== 'expiry') { r.from = K.addDays(t, -29); r.to = t; }
    else if (mode === 'year') { r.from = t.slice(0, 4) + '-01-01'; r.to = t; }
    else if (mode === 'last') { m = monthSpan(t, -1); r.from = m.from; r.to = m.to; }
    else if (mode === 'month') {
      if (state.type === 'expiry') { m = monthSpan(t, 0); r.from = m.from; r.to = m.to; }   // the whole month, not just up to today
      else { r.from = K.startOfMonthISO(t); r.to = t; }
    }
    // ---- expiry looks forward ----
    else if (mode === 'expired') { r.from = ''; r.to = K.addDays(t, -1); }
    else if (mode === 'next') { m = monthSpan(t, 1); r.from = m.from; r.to = m.to; }
    else if (mode === '30' || mode === '90' || mode === '180') { r.from = t; r.to = K.addDays(t, +mode); }
  }

  var TYPES = [
    ['sales', 'Sales'], ['profit', 'Profit'], ['items', 'Medicines'], ['companies', 'Companies'],
    ['payments', 'Payments'], ['stock', 'Stock'], ['expiry', 'Expiry'], ['purchases', 'Purchases'],
    ['receivables', 'Receivables'], ['payables', 'Payables']
  ];

  function money(v) { return S.money(v); }
  function r2(v) { return D.round2(v); }

  function salesRows() {
    return C.salesInRange(state.from, state.to);
  }

  function aggregate(rows, keyFn) {
    var map = {};
    rows.forEach(function (r) {
      var key = keyFn(r) || 'Unknown';
      if (!map[key]) map[key] = { key: key, count: 0, qty: 0, revenue: 0, profit: 0 };
      map[key].count++;
      map[key].qty += K.num(r.quantity, 0);
      map[key].revenue += K.num(r.revenue, 0);
      map[key].profit += K.num(r.profit, 0);
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.revenue - a.revenue; });
  }

  function build() {
    var t = D.today();
    if (state.type === 'sales') {
      var rows = salesRows();
      var cards = [
        card('Invoices', String(rows.length), 'in period', 'receipt', 'info'),
        card('Net sales', money(rows.reduce(function (n, s) { return n + C.net(s); }, 0)), 'after returns', 'wallet', 'success'),
        card('Gross profit', money(rows.reduce(function (n, s) { return n + C.netProfit(s); }, 0)), 'net of returns', 'trend-up', 'navy'),
        card('Refunds', money(rows.reduce(function (n, s) { return n + K.num(s.refundedAmount, 0); }, 0)), 'customer returns', 'rotate-ccw', 'warning')
      ];
      return {
        cards: cards,
        columns: [
          { key: 'invoiceNo', label: 'Invoice', width: 18 },
          { key: 'dateISO', label: 'Date', width: 12 },
          { key: 'patient', label: 'Customer', width: 22 },
          { key: 'paymentMode', label: 'Payment', width: 14 },
          { key: 'subtotal', label: 'Subtotal', width: 12, type: 'number', value: function (s) { return r2(s.subtotal); }, format: function (s) { return money(s.subtotal); } },
          { key: 'discountAmount', label: 'Discount', width: 12, type: 'number', value: function (s) { return r2(s.discountAmount); }, format: function (s) { return money(s.discountAmount); } },
          { key: 'grand', label: 'Total', width: 12, type: 'number', value: function (s) { return r2(s.grand); }, format: function (s) { return money(s.grand); } },
          { key: 'refundedAmount', label: 'Refunded', width: 12, type: 'number', value: function (s) { return r2(s.refundedAmount); }, format: function (s) { return money(s.refundedAmount); } },
          { key: 'net', label: 'Net', width: 12, type: 'number', value: C.net, format: function (s) { return money(C.net(s)); } },
          { key: 'status', label: 'Status', width: 16 }
        ],
        rows: rows,
        totals: { grand: rows.reduce(function (n, s) { return n + K.num(s.grand, 0); }, 0), net: rows.reduce(function (n, s) { return n + C.net(s); }, 0) },
        chart: { type: 'trend', rows: rows }
      };
    }

    if (state.type === 'profit') {
      var byDay = {};
      salesRows().forEach(function (s) {
        var d = s.dateISO;
        if (!byDay[d]) byDay[d] = { date: d, invoices: 0, revenue: 0, profit: 0 };
        byDay[d].invoices++;
        byDay[d].revenue += C.net(s);
        byDay[d].profit += C.netProfit(s);
      });
      var rows = Object.keys(byDay).sort().map(function (d) {
        var r = byDay[d];
        r.margin = r.revenue ? (r.profit / r.revenue) * 100 : 0;
        return r;
      });
      var rev = rows.reduce(function (n, r) { return n + r.revenue; }, 0);
      var prof = rows.reduce(function (n, r) { return n + r.profit; }, 0);
      return {
        cards: [
          card('Revenue', money(rev), 'net sales', 'wallet', 'info'),
          card('Profit', money(prof), 'gross profit', 'trend-up', 'success'),
          card('Margin', (rev ? (prof / rev) * 100 : 0).toFixed(1) + '%', 'profit / revenue', 'percent', 'navy'),
          card('Days', String(rows.length), 'with sales', 'calendar', 'muted')
        ],
        columns: [
          { key: 'date', label: 'Date', width: 14 },
          { key: 'invoices', label: 'Invoices', width: 10, type: 'number' },
          { key: 'revenue', label: 'Revenue', width: 14, type: 'number', value: function (r) { return r2(r.revenue); }, format: function (r) { return money(r.revenue); } },
          { key: 'profit', label: 'Profit', width: 14, type: 'number', value: function (r) { return r2(r.profit); }, format: function (r) { return money(r.profit); } },
          { key: 'margin', label: 'Margin %', width: 10, type: 'number', value: function (r) { return r2(r.margin); }, format: function (r) { return r.margin.toFixed(1) + '%'; } }
        ],
        rows: rows,
        totals: { revenue: rev, profit: prof },
        chart: { type: 'profit', rows: rows }
      };
    }

    if (state.type === 'items' || state.type === 'companies') {
      var isItems = state.type === 'items';
      var flat = [];
      salesRows().forEach(function (s) {
        (s.items || []).forEach(function (it) {
          flat.push({
            name: it.name, company: it.manufacturer || 'Unspecified',
            quantity: K.num(it.quantity, 0),
            revenue: K.num(it.lineTotal, 0) - K.num(it.lineDiscount, 0),
            profit: (K.num(it.unitPriceUsed, 0) - K.num(it.unitCostUsed, 0)) * K.num(it.quantity, 0) - K.num(it.lineDiscount, 0)
          });
        });
      });
      var agg = aggregate(flat, function (f) { return isItems ? f.name : f.company; });
      var top = agg[0];
      return {
        cards: [
          card(isItems ? 'Medicines sold' : 'Companies', String(agg.length), 'distinct in period', isItems ? 'pill' : 'building', 'info'),
          card('Revenue', money(agg.reduce(function (n, a) { return n + a.revenue; }, 0)), 'gross of returns', 'wallet', 'success'),
          card('Profit', money(agg.reduce(function (n, a) { return n + a.profit; }, 0)), 'estimated', 'trend-up', 'navy'),
          card('Top ' + (isItems ? 'medicine' : 'company'), top ? top.key : '—', top ? money(top.revenue) : '', 'crown', 'warning')
        ],
        columns: [
          { key: 'key', label: isItems ? 'Medicine' : 'Company', width: 34 },
          { key: 'qty', label: 'Units', width: 10, type: 'number', value: function (a) { return r2(a.qty); }, format: function (a) { return S.qty(a.qty); } },
          { key: 'revenue', label: 'Revenue', width: 14, type: 'number', value: function (a) { return r2(a.revenue); }, format: function (a) { return money(a.revenue); } },
          { key: 'profit', label: 'Profit', width: 14, type: 'number', value: function (a) { return r2(a.profit); }, format: function (a) { return money(a.profit); } },
          { key: 'count', label: 'Lines', width: 8, type: 'number' }
        ],
        rows: agg,
        totals: { revenue: agg.reduce(function (n, a) { return n + a.revenue; }, 0), profit: agg.reduce(function (n, a) { return n + a.profit; }, 0) }
      };
    }

    if (state.type === 'payments') {
      var byMode = {};
      salesRows().forEach(function (s) {
        var mode = s.paymentMode || 'Cash';
        if (!byMode[mode]) byMode[mode] = { mode: mode, count: 0, amount: 0, credit: 0 };
        byMode[mode].count++;
        byMode[mode].amount += C.net(s);
        if (String(mode).toLowerCase() === 'credit') byMode[mode].credit += D.saleDue(s);
      });
      var modes = Object.keys(byMode).map(function (k) { return byMode[k]; }).sort(function (a, b) { return b.amount - a.amount; });
      return {
        cards: [
          card('Cash', money((byMode.Cash || {}).amount || 0), 'counter receipts', 'banknote', 'success'),
          card('Card', money((byMode.Card || {}).amount || 0), 'card payments', 'credit-card', 'info'),
          card('Bank', money((byMode['Bank Transfer'] || {}).amount || 0), 'transfers', 'building', 'navy'),
          card('Credit', money((byMode.Credit || {}).amount || 0), money((byMode.Credit || {}).credit || 0) + ' outstanding', 'users', 'warning')
        ],
        columns: [
          { key: 'mode', label: 'Payment mode', width: 20 },
          { key: 'count', label: 'Invoices', width: 10, type: 'number' },
          { key: 'amount', label: 'Collected', width: 16, type: 'number', value: function (m) { return r2(m.amount); }, format: function (m) { return money(m.amount); } },
          { key: 'credit', label: 'Still due', width: 16, type: 'number', value: function (m) { return r2(m.credit); }, format: function (m) { return money(m.credit); } }
        ],
        rows: modes,
        totals: { amount: modes.reduce(function (n, m) { return n + m.amount; }, 0) },
        chart: { type: 'payments', rows: modes }
      };
    }

    if (state.type === 'stock') {
      var meds = D.catalog.all();
      var received = {}, sold = {};
      C.purchases().forEach(function (p) {
        if (!inRange(p.date)) return;
        (p.lines || []).forEach(function (l) { var k = K.normKey(l.name); received[k] = (received[k] || 0) + K.num(l.quantity, 0); });
      });
      salesRows().forEach(function (s) {
        (s.items || []).forEach(function (it) { var k = K.normKey(it.name); sold[k] = (sold[k] || 0) + K.num(it.quantity, 0); });
      });
      var rows = meds.map(function (m) {
        var k = K.normKey(m.name);
        return {
          name: m.name, company: m.manufacturer, received: received[k] || 0, sold: sold[k] || 0,
          qty: m.stockSellable, expired: m.expiredQty,
          cost: m.netCost, retail: m.retail, value: m.stockValue, expiry: m.nearestExpiry
        };
      }).sort(function (a, b) { return b.value - a.value; });
      return {
        cards: [
          card('Stock value', money(meds.reduce(function (n, m) { return n + m.stockValue; }, 0)), meds.length + ' medicines · at cost', 'wallet', 'success'),
          card('Received', S.qty(rows.reduce(function (n, r) { return n + r.received; }, 0)) + ' units', 'purchased in period', 'truck', 'info'),
          card('Sold', S.qty(rows.reduce(function (n, r) { return n + r.sold; }, 0)) + ' units', 'sold in period', 'cart', 'navy'),
          card('Low stock', String(meds.filter(function (m) { return m.lowStock; }).length), 'reorder soon', 'alert', 'warning')
        ],
        columns: [
          { key: 'name', label: 'Medicine', width: 34 },
          { key: 'company', label: 'Company', width: 24 },
          { key: 'received', label: 'Received', width: 10, type: 'number', value: function (r) { return r2(r.received); }, format: function (r) { return S.qty(r.received); } },
          { key: 'sold', label: 'Sold', width: 10, type: 'number', value: function (r) { return r2(r.sold); }, format: function (r) { return S.qty(r.sold); } },
          { key: 'qty', label: 'Stock now', width: 10, type: 'number', value: function (r) { return r2(r.qty); }, format: function (r) { return S.qty(r.qty); } },
          { key: 'expired', label: 'Expired qty', width: 10, type: 'number' },
          { key: 'cost', label: 'Cost', width: 10, type: 'number', value: function (r) { return r2(r.cost); }, format: function (r) { return money(r.cost); } },
          { key: 'retail', label: 'Retail', width: 10, type: 'number', value: function (r) { return r2(r.retail); }, format: function (r) { return money(r.retail); } },
          { key: 'value', label: 'Value', width: 12, type: 'number', value: function (r) { return r2(r.value); }, format: function (r) { return money(r.value); } },
          { key: 'expiry', label: 'Nearest expiry', width: 12, format: function (r) { return r.expiry ? S.date(r.expiry) : '—'; } }
        ],
        rows: rows,
        totals: { value: rows.reduce(function (n, r) { return n + r.value; }, 0) }
      };
    }

    if (state.type === 'expiry') {
      var allBatches = C.expiryReport();
      var rows = allBatches.filter(function (r) { return inRange(r.expiry); });
      var cfg = D.settings.get();
      return {
        cards: [
          card('Expired', String(rows.filter(function (r) { return r.days < 0; }).length), money(rows.filter(function (r) { return r.days < 0; }).reduce(function (n, r) { return n + r.value; }, 0)), 'alert', 'danger'),
          card('Expiring soon', String(rows.filter(function (r) { return r.days >= 0 && r.days <= cfg.expiryWarningDays; }).length), 'within ' + cfg.expiryWarningDays + ' days', 'hourglass', 'warning'),
          card('Batches in period', String(rows.length), 'of ' + allBatches.length + ' tracked', 'layers', 'info'),
          card('Value at risk', money(rows.filter(function (r) { return r.days <= cfg.expiryWarningDays; }).reduce(function (n, r) { return n + r.value; }, 0)), 'expired + expiring', 'wallet', 'navy')
        ],
        columns: [
          { key: 'name', label: 'Medicine', width: 30 },
          { key: 'company', label: 'Company', width: 22 },
          { key: 'batch', label: 'Batch', width: 12 },
          { key: 'expiry', label: 'Expiry', width: 12, format: function (r) { return S.date(r.expiry); } },
          { key: 'days', label: 'Days', width: 8, type: 'number' },
          { key: 'qty', label: 'Qty', width: 8, type: 'number', value: function (r) { return r2(r.qty); }, format: function (r) { return S.qty(r.qty); } },
          { key: 'cost', label: 'Cost', width: 10, type: 'number', value: function (r) { return r2(r.cost); }, format: function (r) { return money(r.cost); } },
          { key: 'value', label: 'Value', width: 12, type: 'number', value: function (r) { return r2(r.value); }, format: function (r) { return money(r.value); } },
          { key: 'status', label: 'Status', width: 10 }
        ],
        rows: rows,
        totals: { value: rows.reduce(function (n, r) { return n + r.value; }, 0) }
      };
    }

    if (state.type === 'purchases') {
      var rows = C.purchases().filter(function (p) { return (!state.from || (p.date || '') >= state.from) && (!state.to || (p.date || '') <= state.to); });
      return {
        cards: [
          card('Invoices', String(rows.length), 'supplier bills', 'truck', 'info'),
          card('Purchased', money(rows.reduce(function (n, p) { return n + K.num(p.total, 0); }, 0)), 'at cost', 'wallet', 'navy'),
          card('Paid', money(rows.reduce(function (n, p) { return n + K.num(p.paidAmount, 0); }, 0)), 'settled', 'banknote', 'success'),
          card('Outstanding', money(rows.reduce(function (n, p) { return n + Math.max(0, K.num(p.total, 0) - K.num(p.paidAmount, 0) - K.num(p.credited, 0)); }, 0)), 'payable', 'alert', 'danger')
        ],
        columns: [
          { key: 'date', label: 'Date', width: 12 },
          { key: 'invoiceNo', label: 'Invoice', width: 18 },
          { key: 'supplier', label: 'Supplier', width: 26 },
          { key: 'total', label: 'Total', width: 12, type: 'number', value: function (p) { return r2(p.total); }, format: function (p) { return money(p.total); } },
          { key: 'paidAmount', label: 'Paid', width: 12, type: 'number', value: function (p) { return r2(p.paidAmount); }, format: function (p) { return money(p.paidAmount); } },
          { key: 'balance', label: 'Balance', width: 12, type: 'number', value: function (p) { return r2(K.num(p.total, 0) - K.num(p.paidAmount, 0) - K.num(p.credited, 0)); }, format: function (p) { return money(Math.max(0, K.num(p.total, 0) - K.num(p.paidAmount, 0) - K.num(p.credited, 0))); } }
        ],
        rows: rows,
        totals: { total: rows.reduce(function (n, p) { return n + K.num(p.total, 0); }, 0) }
      };
    }

    if (state.type === 'receivables') {
      // unpaid credit invoices dated in the period, grouped by customer
      var byCust = {};
      salesRows().forEach(function (s) {
        var due = D.saleDue(s);
        if (due <= 0) return;
        var key = D.customerKey({ name: s.patient || 'Guest', phone: s.phone || '' });
        var c = byCust[key] || (byCust[key] = { name: s.patient || 'Guest', phone: s.phone || '', invoices: 0, billed: 0, balance: 0, oldest: s.dateISO });
        c.invoices++; c.billed += K.num(s.grand, 0); c.balance += due;
        if (s.dateISO && s.dateISO < c.oldest) c.oldest = s.dateISO;
      });
      var rows = Object.keys(byCust).map(function (k) { return byCust[k]; }).sort(function (a, b) { return b.balance - a.balance; });
      var allTime = D.customers.all().filter(function (c) { return c.balance > 0; });
      var allTotal = allTime.reduce(function (n, c) { return n + c.balance; }, 0);
      var totalDue = rows.reduce(function (n, c) { return n + c.balance; }, 0);
      return {
        cards: [
          card('Customers with credit', String(rows.length), 'in this period', 'users', 'warning'),
          card('Outstanding', money(totalDue), 'all dates: ' + money(allTotal) + ' · ' + allTime.length + ' customers', 'wallet', 'danger'),
          card('Largest', rows.length ? rows[0].name : '—', rows.length ? money(rows[0].balance) : '', 'crown', 'navy'),
          card('Average', money(rows.length ? totalDue / rows.length : 0), 'per customer', 'calculator', 'muted')
        ],
        columns: [
          { key: 'name', label: 'Customer', width: 30 },
          { key: 'phone', label: 'Phone', width: 16 },
          { key: 'invoices', label: 'Unpaid invoices', width: 14, type: 'number' },
          { key: 'oldest', label: 'Oldest invoice', width: 14, format: function (c) { return c.oldest ? S.date(c.oldest) : '—'; } },
          { key: 'billed', label: 'Billed on credit', width: 14, type: 'number', value: function (c) { return r2(c.billed); }, format: function (c) { return money(c.billed); } },
          { key: 'balance', label: 'Outstanding', width: 14, type: 'number', value: function (c) { return r2(c.balance); }, format: function (c) { return money(c.balance); } }
        ],
        rows: rows,
        totals: { balance: totalDue }
      };
    }

    // payables: unpaid supplier invoices dated in the period, grouped by supplier
    var bySup = {};
    C.purchases().forEach(function (p) {
      if (!inRange(p.date)) return;
      var due = K.num(p.total, 0) - K.num(p.paidAmount, 0) - K.num(p.credited, 0);
      if (due <= 0.005) return;
      var key = K.normKey(p.supplier) || 'unknown';
      var s = bySup[key] || (bySup[key] = { name: p.supplier || 'Unknown', invoices: 0, purchased: 0, balance: 0, oldest: p.date });
      s.invoices++; s.purchased += K.num(p.total, 0); s.balance += due;
      if (p.date && p.date < s.oldest) s.oldest = p.date;
    });
    var rows = Object.keys(bySup).map(function (k) { return bySup[k]; }).sort(function (a, b) { return b.balance - a.balance; });
    var allSup = D.suppliers.all().filter(function (s) { return s.balance > 0; });
    var allOwed = allSup.reduce(function (n, s) { return n + s.balance; }, 0);
    var owed = rows.reduce(function (n, s) { return n + s.balance; }, 0);
    return {
      cards: [
        card('Suppliers with balance', String(rows.length), 'in this period', 'building', 'warning'),
        card('Outstanding', money(owed), 'all dates: ' + money(allOwed) + ' · ' + allSup.length + ' suppliers', 'banknote', 'danger'),
        card('Largest', rows.length ? rows[0].name : '—', rows.length ? money(rows[0].balance) : '', 'crown', 'navy'),
        card('Average', money(rows.length ? owed / rows.length : 0), 'per supplier', 'calculator', 'muted')
      ],
      columns: [
        { key: 'name', label: 'Supplier', width: 30 },
        { key: 'invoices', label: 'Unpaid invoices', width: 14, type: 'number' },
        { key: 'oldest', label: 'Oldest invoice', width: 14, format: function (s) { return s.oldest ? S.date(s.oldest) : '—'; } },
        { key: 'purchased', label: 'Invoiced', width: 14, type: 'number', value: function (s) { return r2(s.purchased); }, format: function (s) { return money(s.purchased); } },
        { key: 'balance', label: 'Outstanding', width: 14, type: 'number', value: function (s) { return r2(s.balance); }, format: function (s) { return money(s.balance); } }
      ],
      rows: rows,
      totals: { balance: owed }
    };
  }

  function card(label, value, foot, icon, tone) {
    return { label: label, value: value, foot: foot, icon: icon, tone: tone };
  }

  function render(view) {
    viewRef = view;
    charts.forEach(function (c) { try { c.destroy(); } catch (e) {} });
    charts = [];
    var rep = build();
    var title = (TYPES.filter(function (t) { return t[0] === state.type; })[0] || ['', 'Report'])[1];

    view.innerHTML =
      '<div class="page-head"><div><div class="eyebrow">' + S.icon('chart', 'icon-sm') + ' Insight</div>' +
      '<h2>Reports</h2><p class="lede">Operational numbers with export and print.</p></div>' +
      '<div class="head-actions"><button class="btn btn-outline" id="repCsv">' + S.icon('download') + ' CSV</button>' +
      '<button class="btn btn-outline" id="repExcel">' + S.icon('file-spreadsheet') + ' Excel</button>' +
      '<button class="btn btn-outline" id="repPrint">' + S.icon('printer') + ' Print</button></div></div>' +

      '<div class="tabs" role="tablist">' + TYPES.map(function (t) {
        return '<button class="tab" role="tab" data-rep="' + t[0] + '" aria-selected="' + (state.type === t[0]) + '">' + t[1] + '</button>';
      }).join('') + '</div>' +

      '<div class="toolbar"><div class="toolbar-row">' +
      '<div class="field"><label for="repFrom">From</label><input class="input" id="repFrom" type="date" value="' + state.from + '"></div>' +
      '<div class="field"><label for="repTo">To</label><input class="input" id="repTo" type="date" value="' + state.to + '"></div>' +
      '<div class="field" style="flex:0 0 auto"><label>Quick range</label><div class="row" style="gap:6px;flex-wrap:wrap">' +
      (state.type === 'expiry' ? QUICK_EXPIRY : QUICK_PERIOD).map(function (q) {
        return '<button class="btn btn-sm ' + (rangeFor(state.type).quick === q[0] ? 'btn-primary' : 'btn-outline') + '" data-range="' + q[0] + '">' + q[1] + '</button>';
      }).join('') +
      '</div></div></div>' +
      '<div class="hint" id="repScope" style="margin-top:8px;font-size:12px">' + S.esc(NOTES[state.type] || '') + ' <strong>' + S.esc(rangeLabel()) + '</strong></div></div>' +

      '<div class="rep-summary">' + rep.cards.map(function (c) {
        return S.stat(c.label, c.value, c.foot, c.icon, c.tone);
      }).join('') + '</div>' +

      (rep.chart ? '<div class="card" style="margin-bottom:16px"><div class="card-head"><div><h3>' + S.esc(title) + ' trend</h3><div class="hint">' + rangeLabel() + '</div></div></div><div class="card-pad"><div style="height:230px"><canvas id="repChart"></canvas></div></div></div>' : '') +

      '<div class="table-card"><div class="table-head card-head"><div><h3>' + S.esc(title) + '</h3><div class="hint">' + rep.rows.length + ' rows</div></div>' +
      '<span class="right"></span></div><div class="table-wrap"><table class="grid"><thead><tr>' +
      rep.columns.map(function (c) { return '<th class="' + (c.type === 'number' ? 'num' : '') + '">' + S.esc(c.label) + '</th>'; }).join('') +
      '</tr></thead><tbody>' +
      (rep.rows.length ? rep.rows.slice(0, 300).map(function (r) {
        return '<tr>' + rep.columns.map(function (c, i) {
          var val = c.format ? c.format(r) : (c.value ? c.value(r) : r[c.key]);
          return '<td class="' + (c.type === 'number' ? 'num' : '') + '" data-label="' + S.esc(c.label) + '">' + (i === 0 ? '<strong>' + S.esc(val == null || val === '' ? '—' : val) + '</strong>' : S.esc(val == null || val === '' ? '—' : val)) + '</td>';
        }).join('') + '</tr>';
      }).join('') : '<tr><td colspan="' + rep.columns.length + '">' + S.empty('chart', 'No data for this report', 'Change the period or complete a transaction.') + '</td></tr>') +
      '</tbody></table></div>' + (rep.rows.length > 300 ? '<div class="pager"><div class="info">Showing the first 300 rows · export for the full list</div></div>' : '') + '</div>';

    view.querySelectorAll('[data-rep]').forEach(function (b) {
      b.addEventListener('click', function () { state.type = b.dataset.rep; render(view); });
    });
    function onDate(which, value) {
      var r = rangeFor(state.type);
      r[which] = value;
      r.quick = '';
      if (r.from && r.to && r.from > r.to) {               // "From" later than "To": put them the right way round
        var tmp = r.from; r.from = r.to; r.to = tmp;
        U.toast('Dates swapped', { type: 'warning', message: 'The From date was after the To date.' });
      }
      render(view);
    }
    document.getElementById('repFrom').addEventListener('change', function () { onDate('from', this.value); });
    document.getElementById('repTo').addEventListener('change', function () { onDate('to', this.value); });
    view.querySelectorAll('[data-range]').forEach(function (b) {
      b.addEventListener('click', function () { applyQuick(b.dataset.range); render(view); });
    });
    document.getElementById('repExcel').addEventListener('click', function () { exportReport(rep, title, 'xlsx'); });
    document.getElementById('repCsv').addEventListener('click', function () { exportReport(rep, title, 'csv'); });
    document.getElementById('repPrint').addEventListener('click', function () { printReport(rep, title); });

    if (rep.chart && typeof Chart !== 'undefined') drawChart(rep.chart);
  }

  function drawChart(chart) {
    var canvas = document.getElementById('repChart');
    if (!canvas) return;
    if (chart.type === 'payments') {
      charts.push(new Chart(canvas, {
        type: 'doughnut',
        data: {
          labels: chart.rows.map(function (r) { return r.mode; }),
          datasets: [{ data: chart.rows.map(function (r) { return D.round2(r.amount); }), backgroundColor: ['#0ea5e9', '#16a34a', '#f59e0b', '#7c3aed', '#64748b'] }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } } }
      }));
      return;
    }
    var rows = chart.rows;
    if (chart.type === 'profit') rows = rows.slice(-30);
    var labels = rows.map(function (r) { return chart.type === 'profit' ? S.date(r.date) : S.date(r.dateISO); });
    var sales = rows.map(function (r) { return chart.type === 'profit' ? D.round2(r.revenue) : C.net(r); });
    var profit = rows.map(function (r) { return chart.type === 'profit' ? D.round2(r.profit) : C.netProfit(r); });
    charts.push(new Chart(canvas, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [
          { label: 'Revenue', data: sales, borderColor: '#0ea5e9', backgroundColor: 'rgba(14,165,233,.12)', fill: true, tension: .3, pointRadius: 2 },
          { label: 'Profit', data: profit, borderColor: '#16a34a', backgroundColor: 'rgba(22,163,74,.08)', fill: true, tension: .3, pointRadius: 2 }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'top' } }, scales: { y: { beginAtZero: true, grid: { color: '#eef1f5' } }, x: { grid: { display: false } } } }
    }));
  }

  function exportReport(rep, title, format) {
    var cols = rep.columns;
    var rows = rep.rows;
    if (format === 'csv') {
      U.exportCSV({
        filename: state.type + '-' + U.stamp(), title: title, rows: rows,
        columns: cols.map(function (c) {
          return { key: c.key, label: c.label, value: c.format ? c.format : c.value };
        })
      });
    } else {
      U.exportXLSX({
        filename: state.type + '-' + U.stamp(), sheetName: title.slice(0, 31),
        title: title, subtitle: rangeLabel(),
        columns: cols, rows: rows, totals: rep.totals
      });
    }
    U.toast('Export ready', { type: 'success', message: rows.length + ' rows' });
  }

  function printReport(rep, title) {
    var cols = rep.columns;
    var body = '<table><thead><tr>' + cols.map(function (c) { return '<th class="' + (c.type === 'number' ? 'r' : '') + '">' + S.esc(c.label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rep.rows.map(function (r) {
        return '<tr>' + cols.map(function (c) {
          var val = c.format ? c.format(r) : (c.value ? c.value(r) : r[c.key]);
          return '<td class="' + (c.type === 'number' ? 'r' : '') + '">' + S.esc(val == null || val === '' ? '—' : val) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table>';
    var html = U.reportHTML({
      title: title + ' report', heading: D.settings.get().store.name,
      subtitle: title + ' · ' + rangeLabel(),
      cards: rep.cards.map(function (c) { return { label: c.label, value: String(c.value) }; }),
      body: body,
      footerLeft: D.settings.get().store.name,
      footerRight: rep.rows.length + ' rows'
    });
    U.printDocument({ html: html });
  }

  PMS.register('reports', {
    title: 'Reports',
    subtitle: 'Sales, stock, expiry and ledger reports',
    icon: 'chart',
    render: render
  });
})(window);
