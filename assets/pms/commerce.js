/*!
 * Kind PMS — commerce layer.
 *
 * Sales with first-expiry-first-out batch allocation, partial customer
 * returns, supplier purchases that create stock batches, payments and the
 * metrics/report queries used by the interface.
 *
 * Sale objects keep the shape the legacy POS and Reports pages already read,
 * with extra fields (invoiceNo, allocations, refunds) that older code ignores.
 */
(function (root) {
  'use strict';
  var K = root.KPCore, PMS = root.PMS, D = PMS && PMS.data;
  if (!D || PMS.commerce) return;
  var round2 = D.round2;

  function rawSales() {
    var list = D.read(D.KEYS.sales, []);
    return Array.isArray(list) ? list : [];
  }
  function normalizeSale(s) {
    s.refundedAmount = K.num(s.refundedAmount, 0);
    s.refundedProfit = K.num(s.refundedProfit, 0);
    s.creditPaid = K.num(s.creditPaid, 0);
    s.returns = Array.isArray(s.returns) ? s.returns : [];
    return s;
  }
  function sales() {
    return rawSales().map(normalizeSale).sort(function (a, b) {
      return String(b.datetime || b.dateISO || '').localeCompare(String(a.datetime || a.dateISO || ''));
    });
  }
  function net(sale) { return Math.max(0, round2(K.num(sale.grand, 0) - K.num(sale.refundedAmount, 0))); }
  function netProfit(sale) { return round2(K.num(sale.profit, 0) - K.num(sale.refundedProfit, 0)); }

  function invoiceNo() {
    var cfg = D.settings.get();
    var month = D.today().slice(0, 7).replace('-', '');
    var count = rawSales().filter(function (s) { return String(s.dateISO || '').slice(0, 7) === D.today().slice(0, 7); }).length + 1;
    return (cfg.invoicePrefix || 'INV') + '-' + month + '-' + String(count).padStart(4, '0');
  }

  /**
   * FEFO allocation against sellable batches. `consumed` keeps a running
   * tally so two cart lines of the same medicine never take the same units.
   */
  function allocate(name, baseQty, consumed, preferKey) {
    consumed = consumed || {};
    var batchList = D.stock.byName(name).filter(function (b) {
      return K.num(b.quantity, 0) > 0 && (!b.expiry || K.daysUntil(b.expiry, D.today()) >= 0);
    });
    batchList.sort(function (a, b) {
      if (!a.expiry) return 1;
      if (!b.expiry) return -1;
      return a.expiry.localeCompare(b.expiry);
    });
    if (preferKey) {          // the cashier picked a batch: sell from it first, the rest (if any) falls back to earliest-expiry
      var pi = -1;
      batchList.forEach(function (b, i) { if (pi === -1 && (String(b.primarySource || b.source) + '|' + String(b.primaryId || b.id)) === preferKey) pi = i; });
      if (pi > 0) batchList.unshift(batchList.splice(pi, 1)[0]);
    }
    var remaining = baseQty, allocations = [];
    batchList.forEach(function (b) {
      if (remaining <= 0) return;
      var key = String(b.primarySource || b.source) + '|' + String(b.primaryId || b.id);
      var available = K.num(b.quantity, 0) - K.num(consumed[key], 0);
      if (available <= 0) return;
      var take = Math.min(available, remaining);
      if (take <= 0) return;
      consumed[key] = K.num(consumed[key], 0) + take;
      allocations.push({
        batch: b.batch || '', expiry: b.expiry || null, qty: take,
        cost: K.num(b.unitCost, 0), record: b, batchKey: key
      });
      remaining = round2(remaining - take);
    });
    return { allocations: allocations, shortfall: Math.max(0, remaining) };
  }

  /**
   * Complete a sale.
   * payload: { items:[{medicineId, quantity, mode, unitPrice, discount, batchKey}],
   *            patient, phone, paymentMode, cashReceived, discountType,
   *            discountValue, note }
   */
  function completeSale(payload) {
    var cfg = D.settings.get();
    var input = (payload && payload.items) || [];
    if (!input.length) return { ok: false, message: 'Add at least one medicine to the cart' };
    var consumed = {};
    var lines = [], warnings = [];

    for (var i = 0; i < input.length; i++) {
      var line = input[i];
      var med = D.catalog.byId(line.medicineId) || D.catalog.byName(line.name);
      if (!med) return { ok: false, message: 'Medicine not found: ' + (line.name || '') };
      var pack = med.packSize || 1;
      var mode = line.mode === 'pack' ? 'pack' : 'unit';
      var qty = K.num(line.quantity, 0);
      if (!(qty > 0)) return { ok: false, message: 'Quantity must be greater than zero for ' + med.name };
      // A chosen batch sets the selling price (its own price, else the catalog price) and is sold from first.
      var chosen = null;
      if (line.batchKey) {
        chosen = D.stock.batchesForSale(med.name).filter(function (b) { return b.key === line.batchKey; })[0] || null;
        if (!chosen) warnings.push(med.name + ': the selected batch is no longer available — the next batch was used');
      }
      var perUnitRetail = chosen ? chosen.retail : med.retail;
      var unitPrice = line.unitPrice != null ? round2(line.unitPrice)
        : (mode === 'pack' ? round2(perUnitRetail * pack) : round2(perUnitRetail));
      var unitCost = mode === 'pack' ? med.netCost * pack : med.netCost;
      var baseQty = round2(qty * (mode === 'pack' ? pack : 1));
      var alloc = allocate(med.name, baseQty, consumed, chosen ? chosen.key : null);
      if (chosen) {
        var fromChosen = alloc.allocations.filter(function (a) { return a.batchKey === chosen.key; }).reduce(function (n, a) { return n + a.qty; }, 0);
        if (fromChosen + 0.0001 < baseQty - alloc.shortfall) {
          warnings.push(med.name + ': batch ' + (chosen.batch || '—') + ' had only ' + K.fmtQty(fromChosen) + ' — the rest came from other batches');
        }
      }
      if (alloc.shortfall > 0 && cfg.stockPolicy === 'strict') {
        var summary = D.stock.summaryFor(med.name);
        return {
          ok: false,
          message: 'Not enough sellable stock for ' + med.name + ' (need ' + K.fmtQty(baseQty) +
            ', available ' + K.fmtQty(summary ? summary.sellable : 0) + ')'
        };
      }
      var lineTotal = round2(unitPrice * qty);
      var lineDiscount = round2(line.discount || 0);
      var costBasis = alloc.allocations.reduce(function (n, a) { return n + a.qty * a.cost; }, 0) + alloc.shortfall * unitCost;
      if (alloc.shortfall > 0) {
        warnings.push(med.name + ': ' + K.fmtQty(alloc.shortfall) + ' unit(s) sold without tracked stock');
      }
      if (!alloc.allocations.length) {
        var sum = D.stock.summaryFor(med.name);
        if (sum && sum.expiredQty > 0) warnings.push(med.name + ': only expired stock is on hand — it was not allocated');
      }
      lines.push({
        name: med.name,
        genericName: med.genericName || '',
        manufacturer: med.manufacturer || '',
        conversionUnit: String(pack),
        netCost: med.netCost,
        retail: round2(perUnitRetail),
        quantity: qty,
        saleMode: mode,
        unitPriceUsed: unitPrice,
        unitCostUsed: round2(baseQty > 0 ? costBasis / baseQty : unitCost),
        lineTotal: lineTotal,
        lineDiscount: lineDiscount,
        baseQty: baseQty,
        medicineId: med.id,
        batch: alloc.allocations[0] ? alloc.allocations[0].batch : '',
        expiry: alloc.allocations[0] ? alloc.allocations[0].expiry : null,
        allocations: alloc.allocations.map(function (a) { return { batch: a.batch, expiry: a.expiry, qty: a.qty, cost: a.cost }; }),
        unstockedQty: alloc.shortfall,
        _allocs: alloc.allocations
      });
    }

    var subtotal = round2(lines.reduce(function (n, l) { return n + l.lineTotal; }, 0));
    var lineDiscounts = round2(lines.reduce(function (n, l) { return n + l.lineDiscount; }, 0));
    var discountType = payload.discountType === 'fixed' ? 'fixed' : 'percent';
    var discountValue = Math.max(0, K.num(payload.discountValue, 0));
    var discountAmount = discountType === 'percent'
      ? round2((subtotal - lineDiscounts) * Math.min(100, discountValue) / 100)
      : Math.min(discountValue, subtotal - lineDiscounts);
    var taxable = round2(subtotal - lineDiscounts - discountAmount);
    var taxAmount = cfg.taxEnabled ? round2(taxable * cfg.taxRate / 100) : 0;
    var grand = round2(taxable + taxAmount);
    var profit = round2(lines.reduce(function (n, l) {
      var cost = l._allocs.reduce(function (m, a) { return m + a.qty * a.cost; }, 0) + l.unstockedQty * l.unitCostUsed;
      return n + l.lineTotal - l.lineDiscount - cost;
    }, 0) - discountAmount);

    var paymentMode = payload.paymentMode || 'Cash';
    var isCredit = String(paymentMode).toLowerCase() === 'credit';
    var cashReceived = isCredit ? 0 : K.num(payload.cashReceived, grand);
    if (!isCredit && cashReceived + 0.001 < grand) {
      return { ok: false, message: 'Cash received is less than the total due' };
    }
    var patient = String(payload.patient || '').trim() || 'Walk-in Customer';
    var phone = String(payload.phone || '').trim();
    if (isCredit && patient === 'Walk-in Customer' && !phone) {
      return { ok: false, message: 'Select or enter a customer for a credit sale' };
    }
    var customer = D.customers.ensure(patient, phone);
    if (isCredit && cfg.creditLimit > 0) {
      var existing = D.customers.get(customer.key);
      var projected = K.num(existing && existing.balance, 0) + grand;
      if (projected > cfg.creditLimit) {
        return { ok: false, message: 'Credit limit exceeded (limit ' + D.money(cfg.creditLimit) + ', projected ' + D.money(projected) + ')' };
      }
    }

    var now = new Date();
    var sale = {
      id: 'S' + now.getTime() + '-' + Math.floor(Math.random() * 1000),
      invoiceNo: invoiceNo(),
      dateISO: D.today(),
      datetime: now.toISOString(),
      patient: patient,
      phone: phone,
      customerId: customer.id,
      paymentMode: paymentMode,
      items: lines.map(function (l) { var copy = Object.assign({}, l); delete copy._allocs; return copy; }),
      subtotal: subtotal,
      lineDiscounts: lineDiscounts,
      discountType: discountType,
      discountValue: discountValue,
      discountAmount: discountAmount,
      taxAmount: taxAmount,
      grand: grand,
      profit: profit,
      cashReceived: isCredit ? 0 : round2(cashReceived),
      changeDue: isCredit ? 0 : round2(Math.max(0, cashReceived - grand)),
      status: 'completed',
      returnedAt: null,
      creditSettled: !isCredit,
      creditPaid: isCredit ? 0 : grand,
      refundedAmount: 0,
      refundedProfit: 0,
      returns: [],
      note: String(payload.note || ''),
      servedBy: String(payload.servedBy || '')
    };

    var list = rawSales();
    list.push(sale);
    D.write(D.KEYS.sales, list);

    // Apply the stock movement after the sale is safely stored.
    lines.forEach(function (l) {
      (l._allocs || []).forEach(function (a) {
        var res = D.stock.adjust(a.record, -a.qty, 'Sale ' + sale.invoiceNo, sale.patient);
        if (!res.ok) warnings.push('Stock update failed for ' + l.name + ' / ' + a.batch);
      });
    });

    D.audit.log('sale.completed', { invoiceNo: sale.invoiceNo, grand: grand, items: lines.length, patient: patient, credit: isCredit });
    D.invalidate();
    return { ok: true, sale: sale, warnings: warnings };
  }

  /**
   * Refund whole or part of a sale and put the units back into stock.
   * lines: [{ index, qty }] where qty is in the sale's selling unit.
   */
  function refundSale(saleId, lines, opts) {
    opts = opts || {};
    var list = rawSales();
    var sale = null;
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(saleId)) { sale = list[i]; break; }
    if (!sale) return { ok: false, message: 'Sale not found' };
    normalizeSale(sale);
    var already = {};
    sale.returns.forEach(function (r) {
      (r.items || []).forEach(function (it) { already[it.index] = (already[it.index] || 0) + K.num(it.qty, 0); });
    });
    var refundItems = [], amount = 0, cost = 0;
    (lines || []).forEach(function (l) {
      var idx = K.num(l.index, -1);
      var item = sale.items[idx];
      if (!item) return;
      var remaining = K.num(item.quantity, 0) - K.num(already[idx], 0);
      var qty = Math.min(K.num(l.qty, 0), remaining);
      if (!(qty > 0)) return;
      var pack = K.num(item.conversionUnit, 1) || 1;
      var factor = item.saleMode === 'pack' ? pack : 1;
      var unitNet = round2(item.unitPriceUsed - (K.num(item.lineDiscount, 0) / Math.max(1, K.num(item.quantity, 1))));
      var lineAmount = round2(unitNet * qty);
      var lineCost = round2(K.num(item.unitCostUsed, 0) * qty);
      refundItems.push({
        index: idx, name: item.name, batch: item.batch || '', qty: qty,
        baseQty: round2(qty * factor), amount: lineAmount, cost: lineCost
      });
      amount = round2(amount + lineAmount);
      cost = round2(cost + lineCost);
      // Restock the exact batch when it still exists.
      var batchList = D.stock.byName(item.name);
      var target = null;
      for (var b = 0; b < batchList.length; b++) {
        if (K.normKey(batchList[b].batch) === K.normKey(item.batch || '') &&
          (batchList[b].expiry || '') === (item.expiry || '')) { target = batchList[b]; break; }
      }
      if (target) {
        D.stock.adjust(target, round2(qty * factor), 'Customer return ' + sale.invoiceNo, sale.patient);
      } else {
        try {
          D.stock.add({
            name: item.name, batch: item.batch || 'RET', expiry: item.expiry || null,
            quantity: round2(qty * factor), cost: round2(K.num(item.unitCostUsed, 0) / factor),
            supplier: '', company: item.manufacturer || ''
          });
        } catch (e) { console.warn(e); }
      }
    });
    if (!refundItems.length) return { ok: false, message: 'Select at least one unit to return' };

    var refund = {
      id: D.uid('sret'), date: D.today(), createdAt: new Date().toISOString(),
      amount: amount, cost: cost, method: opts.method || 'Cash', note: opts.note || '', items: refundItems
    };
    sale.returns.push(refund);
    sale.refundedAmount = round2(K.num(sale.refundedAmount, 0) + amount);
    sale.refundedProfit = round2(K.num(sale.refundedProfit, 0) + (amount - cost));
    var fully = sale.items.every(function (it, idx) {
      var returned = sale.returns.reduce(function (n, r) {
        return n + (r.items || []).filter(function (x) { return x.index === idx; }).reduce(function (m, x) { return m + K.num(x.qty, 0); }, 0);
      }, 0);
      return returned >= K.num(it.quantity, 0) - 0.001;
    });
    sale.status = fully ? 'returned' : 'partially-returned';
    if (fully) sale.returnedAt = new Date().toISOString();
    D.write(D.KEYS.sales, list);

    var returns = D.read(D.KEYS.saleReturns, []);
    if (!Array.isArray(returns)) returns = [];
    returns.unshift(Object.assign({ saleId: sale.id, invoiceNo: sale.invoiceNo, patient: sale.patient, paymentMode: sale.paymentMode }, refund));
    D.write(D.KEYS.saleReturns, returns);

    // A settled credit sale leaves the customer with store credit.
    if (String(sale.paymentMode).toLowerCase() === 'credit' && K.num(sale.creditPaid, 0) > 0) {
      var stored = D.read(D.KEYS.customers, []);
      for (var c = 0; c < stored.length; c++) {
        if ((stored[c].key || D.customerKey(stored[c])) === D.customerKey({ name: sale.patient, phone: sale.phone })) {
          stored[c].advance = round2(K.num(stored[c].advance, 0) + amount);
          break;
        }
      }
      D.write(D.KEYS.customers, stored);
    }
    D.audit.log('sale.refunded', { invoiceNo: sale.invoiceNo, amount: amount, items: refundItems.length });
    D.invalidate();
    return { ok: true, amount: amount, items: refundItems, fully: fully };
  }

  /* ------------------------------------------------------------------ *
   * Purchases
   * ------------------------------------------------------------------ */
  function purchases() {
    return (D.read(D.KEYS.purchases, []) || []).slice().sort(function (a, b) {
      return String(b.date || b.createdAt || '').localeCompare(String(a.date || a.createdAt || ''));
    });
  }

  /**
   * Receive a supplier invoice.
   * Each line is stored in UNITS (quantity = units, cost / retail = per unit), exactly like
   * the catalog and the stock trackers. A line may also say how it was entered:
   *   entryMode 'pack' + entryQty (packs) + entryCost (price per pack) + packSize (units per pack)
   * in which case the invoice total uses packs x pack price (so it matches the paper invoice
   * to the paisa, even when the per-unit price has more decimals).
   */
  function round4(n) { return Math.round((n + Number.EPSILON) * 10000) / 10000; }
  function lineQty(l) { return K.num(l.quantity != null ? l.quantity : l.qty, 0); }   // accept either field name

  /**
   * Taxes on a supplier invoice (all optional):
   *   taxes = { salesTax:{mode,value}, advanceTax:{mode,value}, withholdingTax:{mode,value,direction} }
   *   mode: 'percent' (default) or 'amount' (a fixed Rs figure copied from the invoice)
   * Sales tax is worked out on the items total. Advance tax and withholding tax are worked out on the
   * items total PLUS sales tax (the usual gross-value basis) — type a fixed amount if an invoice differs.
   * Sales tax and advance tax are added to the invoice. Withholding tax is added by default, or taken off
   * the payment when direction is 'deduct'.
   * Returns every amount plus the net effect on the invoice and the final invoice total.
   */
  function purchaseTaxes(subtotal, taxes) {
    taxes = taxes || {};
    subtotal = round2(K.num(subtotal, 0));
    function amountOf(t, base) {
      if (!t) return 0;
      var v = K.num(t.value, 0);
      if (!(v > 0)) return 0;
      return round2(t.mode === 'amount' ? v : base * v / 100);
    }
    var sales = amountOf(taxes.salesTax, subtotal);
    var advance = amountOf(taxes.advanceTax, subtotal + sales);
    var wht = amountOf(taxes.withholdingTax, subtotal + sales);
    var deducted = !!(taxes.withholdingTax && taxes.withholdingTax.direction === 'deduct');
    var net = round2(sales + advance + (deducted ? -wht : wht));
    return {
      subtotal: subtotal, salesTax: sales, advanceTax: advance, withholdingTax: wht, withholdingDeducted: deducted,
      net: net, total: round2(Math.max(0, subtotal + net))
    };
  }

  function createPurchase(payload) {
    var supplier = String(payload.supplier || '').trim();
    if (!supplier) return { ok: false, message: 'Choose a supplier' };
    var lines = (payload.lines || []).filter(function (l) { return l && l.name && lineQty(l) > 0; });
    if (!lines.length) return { ok: false, message: 'Add at least one purchase line' };
    var total = 0;
    var prepared = lines.map(function (l) {
      var qty = lineQty(l);
      var cost = round4(K.num(l.cost, 0));
      var expiry = l.expiry ? K.parseExpiry(l.expiry) : null;
      var packSize = K.num(l.packSize, 1) || 1;
      var byPack = l.entryMode === 'pack' && K.num(l.entryQty, 0) > 0;
      var lineTotal = byPack ? round2(K.num(l.entryQty, 0) * K.num(l.entryCost, 0)) : round2(qty * cost);
      total = round2(total + lineTotal);
      var retailGiven = l.retail != null && K.num(l.retail, 0) > 0;
      var out = {
        name: String(l.name).trim(), batch: String(l.batch || '').trim(), expiry: expiry,
        quantity: qty, cost: cost, packSize: packSize, total: lineTotal,
        retail: retailGiven ? round4(K.num(l.retail, 0)) : round4(cost * 1.2),
        retailGiven: retailGiven
      };
      if (byPack) { out.entryMode = 'pack'; out.entryQty = K.num(l.entryQty, 0); out.entryCost = round2(K.num(l.entryCost, 0)); }
      return out;
    });
    // taxes (optional): the invoice total is the items total plus/minus the taxes
    var subtotal = total;
    var tx = purchaseTaxes(subtotal, payload.taxes);
    total = tx.total;
    var taxRecord = {};
    ['salesTax', 'advanceTax', 'withholdingTax'].forEach(function (k) {
      var t = (payload.taxes || {})[k];
      if (t && tx[k] > 0) {
        taxRecord[k] = { mode: t.mode === 'amount' ? 'amount' : 'percent', value: K.num(t.value, 0), amount: tx[k] };
        if (k === 'withholdingTax') taxRecord[k].direction = tx.withholdingDeducted ? 'deduct' : 'add';
      }
    });
    var paid = Math.min(total, Math.max(0, K.num(payload.paidAmount, 0)));
    var purchase = {
      id: D.uid('pur'),
      invoiceNo: String(payload.invoiceNo || '').trim() || ('PUR-' + Date.now().toString(36).toUpperCase()),
      date: payload.date || D.today(),
      supplier: supplier,
      company: String(payload.company || '').trim(),
      lines: prepared,
      subtotal: subtotal,
      taxes: taxRecord,
      taxTotal: tx.net,
      total: total,
      paidAmount: paid,
      credited: 0,
      note: String(payload.note || ''),
      createdAt: new Date().toISOString()
    };
    prepared.forEach(function (l) {
      var existing = D.catalog.byName(l.name);
      // 1) a medicine already in the catalog: this invoice may set its new current price. Batches already on the
      //    shelf are stamped with the old selling price first, so they keep selling at it.
      if (existing && !existing.virtual) {
        D.catalog.applyPrice(l.name, { cost: l.cost, retail: l.retailGiven ? l.retail : null, date: purchase.date });
      }
      // 2) the new batch carries this invoice's date and (if entered) its own selling price
      D.stock.add({
        name: l.name, batch: l.batch, expiry: l.expiry, quantity: l.quantity,
        cost: l.cost, supplier: supplier, company: purchase.company || '',
        reorderLevel: D.settings.get().lowStockThreshold,
        invoiceDate: purchase.date, retail: l.retailGiven ? l.retail : 0
      });
      // 3) medicines that were not in the catalog yet are added to it (with the date the price comes from)
      existing = D.catalog.byName(l.name);
      if (!existing) {
        D.catalog.upsert({
          name: l.name, manufacturer: purchase.company || '', packSize: l.packSize,
          netCost: l.cost, retail: l.retail, priceDate: purchase.date
        });
      } else if (existing.virtual) {
        D.catalog.upsert({
          id: existing.id, name: l.name, manufacturer: purchase.company || existing.manufacturer,
          packSize: l.packSize || existing.packSize, netCost: l.cost,
          retail: l.retail,   // the price entered on the invoice (a stock-only medicine only has an automatic cost+20% price)
          priceDate: purchase.date
        });
      } else if (K.num(existing.packSize, 1) <= 1 && l.packSize > 1) {
        // the medicine had no pack size yet: learn it from this invoice (keep everything else as is)
        D.catalog.upsert(Object.assign({}, existing, { packSize: l.packSize }));
      }
    });
    var list = D.read(D.KEYS.purchases, []);
    if (!Array.isArray(list)) list = [];
    list.unshift(purchase);
    D.write(D.KEYS.purchases, list);
    D.suppliers.ensure(supplier);
    D.audit.log('purchase.created', { invoiceNo: purchase.invoiceNo, supplier: supplier, total: total, lines: prepared.length });
    D.invalidate();
    return { ok: true, purchase: purchase };
  }

  function payPurchase(purchaseId, amount, method, note) {
    amount = round2(amount);
    if (!(amount > 0)) return { ok: false, message: 'Enter an amount' };
    var list = D.read(D.KEYS.purchases, []);
    var purchase = null;
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(purchaseId)) { purchase = list[i]; break; }
    if (!purchase) return { ok: false, message: 'Purchase not found' };
    purchase.paidAmount = round2(K.num(purchase.paidAmount, 0) + amount);
    D.write(D.KEYS.purchases, list);
    D.payments.add({
      id: D.uid('pay'), date: D.today(), createdAt: new Date().toISOString(),
      partyType: 'supplier', partyName: purchase.supplier, partyKey: K.normKey(purchase.supplier),
      amount: amount, allocated: amount, method: method || 'Cash', note: note || '',
      allocations: [{ purchaseId: purchase.id, amount: amount, invoiceNo: purchase.invoiceNo }]
    });
    D.audit.log('purchase.paid', { invoiceNo: purchase.invoiceNo, amount: amount });
    D.invalidate();
    return { ok: true, purchase: purchase };
  }

  /* ------------------------------------------------------------------ *
   * Metrics + reports
   * ------------------------------------------------------------------ */
  function metrics() {
    var cfg = D.settings.get();
    var all = sales();
    var t = D.today(), month = t.slice(0, 7);
    var todayStats = { sales: 0, profit: 0, invoices: 0, items: 0 };
    var monthStats = { sales: 0, profit: 0, invoices: 0, items: 0 };
    var paymentMix = {};
    var itemAgg = {}, companyAgg = {};
    all.forEach(function (s) {
      var value = net(s), profit = netProfit(s);
      var isToday = s.dateISO === t;
      var isMonth = String(s.dateISO || '').slice(0, 7) === month;
      var units = (s.items || []).reduce(function (n, it) { return n + K.num(it.quantity, 0); }, 0);
      var active = s.status !== 'returned' && value > 0;
      if (isToday && active) {
        todayStats.sales += value; todayStats.profit += profit; todayStats.invoices++; todayStats.items += units;
      }
      if (isMonth && active) {
        monthStats.sales += value; monthStats.profit += profit; monthStats.invoices++; monthStats.items += units;
        paymentMix[s.paymentMode || 'Cash'] = (paymentMix[s.paymentMode || 'Cash'] || 0) + value;
        (s.items || []).forEach(function (it) {
          var rev = K.num(it.lineTotal, 0) - K.num(it.lineDiscount, 0);
          var key = it.name;
          itemAgg[key] = itemAgg[key] || { name: it.name, qty: 0, revenue: 0 };
          itemAgg[key].qty += K.num(it.quantity, 0);
          itemAgg[key].revenue += rev;
          var comp = it.manufacturer || 'Unspecified';
          companyAgg[comp] = companyAgg[comp] || { name: comp, revenue: 0, qty: 0 };
          companyAgg[comp].revenue += rev;
          companyAgg[comp].qty += K.num(it.quantity, 0);
        });
      }
    });
    var meds = D.catalog.all();
    var lowStock = meds.filter(function (m) { return m.lowStock; });
    var outOfStock = meds.filter(function (m) { return m.outOfStock && m.active !== false; });
    var batches = D.stock.all();
    var expiring = batches.filter(function (b) {
      if (!b.expiry) return false;
      var d = K.daysUntil(b.expiry, t);
      return d >= 0 && d <= cfg.expiryWarningDays && K.num(b.quantity, 0) > 0;
    });
    var expired = batches.filter(function (b) {
      return b.expiry && K.daysUntil(b.expiry, t) < 0 && K.num(b.quantity, 0) > 0;
    });
    var stockValue = meds.reduce(function (n, m) { return n + K.num(m.stockValue, 0); }, 0);
    var receivables = D.customers.all().reduce(function (n, c) { return n + Math.max(0, K.num(c.balance, 0)); }, 0);
    var payables = D.suppliers.all().reduce(function (n, s) { return n + Math.max(0, K.num(s.balance, 0)); }, 0);

    todayStats.sales = round2(todayStats.sales);
    todayStats.profit = round2(todayStats.profit);
    monthStats.sales = round2(monthStats.sales);
    monthStats.profit = round2(monthStats.profit);

    return {
      today: todayStats,
      month: monthStats,
      receivables: round2(receivables),
      payables: round2(payables),
      stockValue: round2(stockValue),
      stockUnits: round2(meds.reduce(function (n, m) { return n + K.num(m.stockQty, 0); }, 0)),
      medicines: meds.length,
      lowStock: lowStock,
      outOfStock: outOfStock,
      expiring: expiring,
      expired: expired,
      expiredValue: round2(expired.reduce(function (n, b) { return n + K.num(b.quantity, 0) * K.num(b.unitCost, 0); }, 0)),
      topItems: Object.values(itemAgg).sort(function (a, b) { return b.revenue - a.revenue; }).slice(0, 6),
      topCompanies: Object.values(companyAgg).sort(function (a, b) { return b.revenue - a.revenue; }).slice(0, 6),
      paymentMix: paymentMix,
      recent: all.slice(0, 8),
      salesCount: all.length
    };
  }

  function salesInRange(from, to) {
    return sales().filter(function (s) {
      var d = s.dateISO || '';
      return (!from || d >= from) && (!to || d <= to);
    });
  }

  function salesReport(from, to) {
    var rows = salesInRange(from, to);
    var totals = { invoices: 0, gross: 0, returns: 0, net: 0, profit: 0, items: 0, credit: 0 };
    rows.forEach(function (s) {
      totals.invoices++;
      totals.gross += K.num(s.grand, 0);
      totals.returns += K.num(s.refundedAmount, 0);
      totals.net += net(s);
      totals.profit += netProfit(s);
      totals.items += (s.items || []).reduce(function (n, it) { return n + K.num(it.quantity, 0); }, 0);
      if (String(s.paymentMode).toLowerCase() === 'credit' && !s.creditSettled) totals.credit += D.saleDue(s);
    });
    Object.keys(totals).forEach(function (k) { if (k !== 'invoices' && k !== 'items') totals[k] = round2(totals[k]); });
    return { rows: rows, totals: totals };
  }

  function stockReport() {
    return D.catalog.all().map(function (m) {
      return {
        name: m.name, generic: m.genericName, company: m.manufacturer,
        pack: m.packSize, cost: m.netCost, retail: m.retail, margin: round2(m.marginPct),
        qty: m.stockSellable, expiredQty: m.expiredQty, value: m.stockValue,
        nearestExpiry: m.nearestExpiry, batches: m.batchCount, virtual: m.virtual
      };
    });
  }

  function expiryReport() {
    var t = D.today();
    return D.stock.all().filter(function (b) { return K.num(b.quantity, 0) > 0 && b.expiry; })
      .map(function (b) {
        var days = K.daysUntil(b.expiry, t);
        return {
          name: b.name, company: b.company, supplier: b.supplier, batch: b.batch,
          expiry: b.expiry, days: days, qty: K.num(b.quantity, 0), cost: K.num(b.unitCost, 0),
          value: round2(K.num(b.quantity, 0) * K.num(b.unitCost, 0)),
          status: days < 0 ? 'expired' : (days <= D.settings.get().expiryWarningDays ? 'expiring' : 'ok')
        };
      })
      .sort(function (a, b) { return a.days - b.days; });
  }

  function customerLedger(key) {
    var rows = [];
    sales().forEach(function (s) {
      if (D.customerKey({ name: s.patient, phone: s.phone }) !== key) return;
      rows.push({ date: s.datetime || s.dateISO, type: 'Invoice', ref: s.invoiceNo || s.id, debit: net(s), credit: 0, note: s.paymentMode });
      if (K.num(s.refundedAmount, 0) > 0) {
        rows.push({ date: (s.returns[s.returns.length - 1] || {}).date || s.dateISO, type: 'Return', ref: s.invoiceNo || s.id, debit: 0, credit: K.num(s.refundedAmount, 0), note: '' });
      }
    });
    D.payments.forParty('customer', key).forEach(function (p) {
      rows.push({ date: p.createdAt || p.date, type: 'Payment', ref: p.method || 'Payment', debit: 0, credit: K.num(p.amount, 0), note: p.note || '' });
    });
    rows.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    return rows;
  }

  function supplierLedger(key) {
    var rows = [];
    purchases().forEach(function (p) {
      if (K.normKey(p.supplier) !== key) return;
      rows.push({ date: p.date || p.createdAt, type: 'Purchase', ref: p.invoiceNo, debit: 0, credit: K.num(p.total, 0), note: p.note || '' });
    });
    D.payments.forParty('supplier', key).forEach(function (p) {
      rows.push({ date: p.createdAt || p.date, type: 'Payment', ref: p.method || 'Payment', debit: K.num(p.amount, 0), credit: 0, note: p.note || '' });
    });
    rows.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    return rows;
  }

  PMS.commerce = {
    sales: sales,
    net: net,
    netProfit: netProfit,
    invoiceNo: invoiceNo,
    completeSale: completeSale,
    refundSale: refundSale,
    purchases: purchases,
    createPurchase: createPurchase,
    purchaseTaxes: purchaseTaxes,
    payPurchase: payPurchase,
    metrics: metrics,
    salesInRange: salesInRange,
    salesReport: salesReport,
    stockReport: stockReport,
    expiryReport: expiryReport,
    customerLedger: customerLedger,
    supplierLedger: supplierLedger,
    allocate: allocate
  };
})(window);
