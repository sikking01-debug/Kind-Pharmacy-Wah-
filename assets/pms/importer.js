/*!
 * Kind PMS — import medicines and stock from your own Excel / CSV sheet.
 *
 *   parseWorkbook(buffer)          -> one "model" per sheet (header row found, columns recognised)
 *   buildPlan(model, mapping, o)   -> normalised medicines + stock rows, and a list of warnings
 *   preview(plan, o) / apply(plan, o)
 *
 * Nothing here touches the data until apply() is called; the Settings screen always shows a
 * preview first. Prices and quantities are converted to PER UNIT, which is how the catalog,
 * the stock trackers and the POS store them.
 */
(function (root) {
  'use strict';
  var PMS = root.PMS, K = root.KPCore;
  if (!PMS || !PMS.data || PMS.importer) return;
  var D = PMS.data;

  /* -------------------------------------------------------------- *
   * Fields and the header names that mean them
   * -------------------------------------------------------------- */
  var FIELDS = [
    { key: 'name', label: 'Medicine name', required: true },
    { key: 'company', label: 'Company / manufacturer' },
    { key: 'generic', label: 'Generic name' },
    { key: 'packSize', label: 'Pack size (units per pack)' },
    { key: 'cost', label: 'Cost price' },
    { key: 'retail', label: 'Retail price' },
    { key: 'barcode', label: 'Barcode' },
    { key: 'reorder', label: 'Reorder level' },
    { key: 'batch', label: 'Batch no.' },
    { key: 'expiry', label: 'Expiry date' },
    { key: 'invoiceDate', label: 'Invoice / purchase date' },
    { key: 'quantity', label: 'Quantity / stock' },
    { key: 'supplier', label: 'Supplier' }
  ];
  var SYN = {
    name: ['name', 'medicine', 'medicinename', 'item', 'itemname', 'product', 'productname', 'drug', 'drugname', 'description', 'particulars', 'article', 'brand', 'brandname', 'medname', 'itemdescription'],
    company: ['company', 'companyname', 'manufacturer', 'manufacturername', 'mfg', 'mfr', 'maker', 'principal', 'mfgcompany'],
    generic: ['generic', 'genericname', 'salt', 'composition', 'formula', 'molecule', 'ingredient'],
    packSize: ['pack', 'packsize', 'packing', 'unitsperpack', 'unitperpack', 'conversion', 'conversionunit', 'qtyperpack', 'pcsperpack', 'perpack', 'packqty', 'boxsize', 'packof', 'unitpack'],
    cost: ['cost', 'netcost', 'purchaseprice', 'purchaserate', 'costprice', 'buyprice', 'buyingprice', 'tp', 'tradeprice', 'rate', 'unitcost', 'costperunit', 'netrate', 'purchase', 'costrate', 'dp'],
    retail: ['retail', 'retailprice', 'mrp', 'saleprice', 'sellingprice', 'price', 'sellprice', 'salerate', 'retailrate', 'srp', 'unitprice', 'sale'],
    barcode: ['barcode', 'code', 'sku', 'itemcode', 'ean', 'upc', 'productcode'],
    reorder: ['reorder', 'reorderlevel', 'minstock', 'minimumstock', 'minqty', 'lowstock', 'threshold', 'reorderqty', 'minlevel'],
    batch: ['batch', 'batchno', 'batchnumber', 'lot', 'lotno', 'batchnum', 'bno'],
    expiry: ['expiry', 'expirydate', 'expdate', 'exp', 'expire', 'expiredate', 'expirydt', 'bestbefore', 'expirymonth', 'expdt'],
    quantity: ['quantity', 'qty', 'stock', 'onhand', 'balance', 'closingstock', 'currentstock', 'available', 'units', 'pcs', 'quantityonhand', 'stockqty', 'instock', 'qtyonhand', 'openingstock', 'physicalstock',
               'packs', 'boxes', 'cartons', 'strips', 'nopacks', 'noofpacks', 'numberofpacks', 'qtypacks', 'packsqty', 'quantitypacks'],
    invoiceDate: ['invoicedate', 'purchasedate', 'date', 'billdate', 'invdate', 'dateofpurchase', 'purchaseddate', 'receiveddate', 'grndate', 'dated', 'invoicedt', 'purdate', 'entrydate', 'dateadded', 'datepurchased', 'invdt', 'billdt', 'purchasedon', 'invoicedon'],
    supplier: ['supplier', 'suppliername', 'distributor', 'vendor', 'vendorname', 'party', 'purchasedfrom', 'distributorname']
  };
  var NOISE = ['value', 'amount', 'margin', 'percent', 'status', 'days', 'worth', 'total', 'sno', 'serial'];   // "Stock Value" is not "Stock"

  function norm(h) { return String(h == null ? '' : h).toLowerCase().replace(/[^a-z0-9]/g, ''); }

  function score(h, field) {
    if (!h) return 0;
    var syn = SYN[field], best = 0;
    for (var i = 0; i < syn.length; i++) {
      if (h === syn[i]) return 3;
      if (field === 'invoiceDate' && (syn[i] === 'date' || syn[i] === 'dated')) continue;      // plain "date" only counts as an exact heading ("Expiry Date" / "Last Updated" are not invoice dates)
      if (syn[i].length >= 4 && h.indexOf(syn[i]) !== -1) best = Math.max(best, 1);
    }
    if (best && NOISE.some(function (n) { return h.indexOf(n) !== -1; })) return 0;
    return best;
  }

  /** Greedy best-match: every field gets at most one column and every column at most one field. */
  function guessMapping(labels) {
    var pairs = [];
    labels.forEach(function (label, ci) {
      var h = norm(label);
      FIELDS.forEach(function (f) { var sc = score(h, f.key); if (sc > 0) pairs.push({ ci: ci, field: f.key, sc: sc }); });
    });
    pairs.sort(function (a, b) { return b.sc - a.sc || a.ci - b.ci; });
    var mapping = {}, usedCol = {};
    FIELDS.forEach(function (f) { mapping[f.key] = -1; });
    pairs.forEach(function (p) {
      if (mapping[p.field] !== -1 || usedCol[p.ci]) return;
      mapping[p.field] = p.ci; usedCol[p.ci] = true;
    });
    return mapping;
  }

  function recognised(labels) {
    var n = 0, hasName = false;
    var m = guessMapping(labels);
    Object.keys(m).forEach(function (k) { if (m[k] !== -1) { n++; if (k === 'name') hasName = true; } });
    return { count: n, hasName: hasName, mapping: m };
  }

  /* -------------------------------------------------------------- *
   * Reading the file
   * -------------------------------------------------------------- */
  function parseWorkbook(buffer) {
    var X = root.XLSX;
    if (!X) throw new Error('The Excel reader did not load. Refresh the page and try again.');
    var wb = X.read(buffer, { type: 'array', cellDates: false });
    var models = [];
    wb.SheetNames.forEach(function (name) {
      var ws = wb.Sheets[name];
      var rows = X.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });
      if (!rows.length) return;
      var rowOffset = ws['!ref'] ? X.utils.decode_range(ws['!ref']).s.r : 0;     // first used Excel row (0-based)
      // the header is the row (within the first 15) that matches the most known column names
      var best = { at: 0, count: -1, hasName: false };
      for (var r = 0; r < Math.min(15, rows.length); r++) {
        var labels = rows[r].map(function (c) { return String(c == null ? '' : c); });
        var rec = recognised(labels);
        var better = (rec.hasName && !best.hasName) || (rec.hasName === best.hasName && rec.count > best.count);
        if (better) best = { at: r, count: rec.count, hasName: rec.hasName };
      }
      var headerLabels = rows[best.at].map(function (c) { return String(c == null ? '' : c).trim(); });
      var width = headerLabels.length;
      rows.forEach(function (row) { if (row.length > width) width = row.length; });
      for (var i = headerLabels.length; i < width; i++) headerLabels.push('');
      var dataRows = rows.slice(best.at + 1);
      var mapping = guessMapping(headerLabels);
      models.push({
        sheet: name, headerRow: best.at, rowOffset: rowOffset, headers: headerLabels, dataRows: dataRows, mapping: mapping,
        rowCount: dataRows.length, hasName: mapping.name !== -1, guess: guessBases(headerLabels, mapping)
      });
    });
    return models;
  }

  /** Are prices / quantities probably per pack? (look at the wording of the headers) */
  function guessBases(labels, mapping) {
    function text(f) { return mapping[f] === -1 ? '' : String(labels[mapping[f]] || '').toLowerCase(); }
    var packish = /pack|box|carton|strip|mrp|trade|\btp\b/;
    var price = packish.test(text('cost')) || packish.test(text('retail')) ? 'pack' : 'unit';
    var qty = /pack|box|carton|strip/.test(text('quantity')) ? 'pack' : 'unit';
    return { priceBasis: price, qtyBasis: qty };
  }

  /* -------------------------------------------------------------- *
   * Cell parsing
   * -------------------------------------------------------------- */
  function str(v) { return v == null ? '' : String(v).trim(); }
  function parseNum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var s = str(v);
    if (!s || /^(-|—|n\/a|na|nil|none)$/i.test(s)) return null;
    var neg = /^\(.*\)$/.test(s);
    s = s.replace(/[a-z]+\.?/gi, '');                  // "Rs. 1,200" / "PKR 1200" — drop the currency word and its dot
    s = s.replace(/[^0-9.\-]/g, '');
    if (!s || s === '-' || s === '.') return null;
    var n = parseFloat(s);
    return isFinite(n) ? (neg ? -Math.abs(n) : n) : null;
  }
  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function validDay(y, m, d) { return y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? y + '-' + pad2(m) + '-' + pad2(d) : null; }
  /** an invoice / purchase date -> 'YYYY-MM-DD' (Excel date cells, 15/11/2026, 15-Nov-2026, 2026-11-15) or null */
  function parseDay(v) {
    if (v === '' || v === null || v === undefined) return null;
    if (typeof v === 'number') {
      if (v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000).toISOString().slice(0, 10);   // Excel date serial
      return null;
    }
    var t = String(v).trim(), m;
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t))) return validDay(+m[1], +m[2], +m[3]);
    if ((m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(t))) {
      var a = +m[1], b = +m[2], y = +m[3]; if (y < 100) y += 2000;
      return b > 12 ? validDay(y, a, b) : validDay(y, b, a);                   // day first (Pakistan), unless the second number can only be a day
    }
    if ((m = /^(\d{1,2})[\s\-]+([A-Za-z]{3,9})[\s\-,]+(\d{2,4})$/.exec(t))) {
      var mo = MONTHS[m[2].toLowerCase().slice(0, 4)] || MONTHS[m[2].toLowerCase().slice(0, 3)], yy = +m[3]; if (yy < 100) yy += 2000;
      return mo ? validDay(yy, mo, +m[1]) : null;
    }
    if (/^\d{5}$/.test(t)) return parseDay(+t);
    return K.parseExpiry(t) || null;
  }

  /** "10" -> 10, "10x10" -> 100, "30's" -> 30 */
  function parsePack(v) {
    if (typeof v === 'number') return v > 0 && v <= 100000 ? Math.floor(v) : null;
    var s = str(v).toLowerCase();
    var m = s.match(/(\d+)\s*[x×*]\s*(\d+)/);
    if (m) { var p = +m[1] * +m[2]; return p > 0 && p <= 100000 ? p : null; }
    m = s.match(/(\d+)/);
    if (m) { var q = +m[1]; return q > 0 && q <= 100000 ? q : null; }
    return null;
  }

  /* -------------------------------------------------------------- *
   * Building the plan
   * -------------------------------------------------------------- */
  /**
   * o: { priceBasis:'unit'|'pack', qtyBasis:'unit'|'pack', loadMedicines, loadStock, skipIfHasStock }
   * Returns { medicines:[…], stock:[…], warnings:[{row,msg}], stats:{…} } with PER-UNIT prices and UNIT quantities.
   */
  function buildPlan(model, mapping, o) {
    o = o || {};
    var warnings = [], meds = {}, medOrder = [], stock = {}, stockOrder = [];
    var stats = { rows: 0, skipped: 0, merged: 0, noExpiry: 0, noBatch: 0, hasStockSkipped: 0, packUnknown: 0, dated: 0 };
    var hasStockCol = mapping.quantity !== -1;
    var wantStock = o.loadStock !== false && hasStockCol;
    var wantMeds = o.loadMedicines !== false;
    var cat = {};
    function lookup(name) {
      var k = K.normKey(name);
      if (!(k in cat)) cat[k] = D.catalog.byName(name) || null;
      return cat[k];
    }
    function warn(row, msg) { if (warnings.length < 500) warnings.push({ row: row, msg: msg }); }

    model.dataRows.forEach(function (cells, i) {
      var rowNo = (model.rowOffset || 0) + model.headerRow + 2 + i;           // the number shown in Excel
      function cell(f) { var ix = mapping[f]; return ix === -1 || ix == null ? '' : cells[ix]; }
      if (cells.every(function (c) { return c === '' || c == null; })) return;
      stats.rows++;
      var name = str(cell('name'));
      if (!name) { stats.skipped++; warn(rowNo, 'No medicine name — row skipped'); return; }
      if (/^(grand\s*)?(sub\s*)?total(s)?$/i.test(name)) { stats.skipped++; return; }   // a totals line

      var existing = lookup(name);
      var rowPack = mapping.packSize === -1 ? null : parsePack(cell('packSize'));
      var pack = rowPack || (existing && existing.packSize > 1 ? existing.packSize : 1);

      function perUnit(raw, label) {
        var n = parseNum(raw);
        if (n === null) { if (str(raw) !== '') warn(rowNo, label + ' "' + str(raw) + '" is not a number — ignored'); return null; }
        if (n < 0) { warn(rowNo, label + ' is negative — ignored'); return null; }
        if (o.priceBasis === 'pack') {
          if (pack > 1) return n / pack;
          if (!rowPack) { stats.packUnknown++; warn(rowNo, label + ' is per pack but the pack size is unknown — taken as per unit'); }
        }
        return n;
      }
      var cost = mapping.cost === -1 ? null : perUnit(cell('cost'), 'Cost');
      var retail = mapping.retail === -1 ? null : perUnit(cell('retail'), 'Retail price');
      var company = str(cell('company')), generic = str(cell('generic')), barcode = str(cell('barcode'));
      var reorder = mapping.reorder === -1 ? null : parseNum(cell('reorder'));
      var supplier = str(cell('supplier'));
      var invDate = null;
      if (mapping.invoiceDate !== -1) {
        invDate = parseDay(cell('invoiceDate'));
        if (invDate) stats.dated++;
        else if (str(cell('invoiceDate')) !== '') warn(rowNo, 'Invoice date "' + str(cell('invoiceDate')) + '" was not understood — treated as undated');
      }

      if (wantMeds) {
        var mk = K.normKey(name), m = meds[mk];
        if (!m) { m = meds[mk] = { name: name, row: rowNo }; medOrder.push(mk); }
        if (company) m.manufacturer = company;
        if (generic) m.genericName = generic;
        if (rowPack) m.packSize = rowPack;
        if (barcode) m.barcode = barcode;
        if (reorder !== null) m.reorderLevel = reorder;
        // The price comes from the row with the NEWEST invoice date (a dated row always beats an undated one;
        // with no dates at all, the last row wins as before).
        var rowDay = invDate || '', bestDay = m._day === undefined ? '' : m._day;
        if (rowDay >= bestDay) {
          if (cost !== null) m.netCost = cost;
          if (retail !== null) m.retail = retail;
          m._day = rowDay;
          if (rowDay) m.priceDate = rowDay;
        }
      }

      if (wantStock) {
        var qraw = parseNum(cell('quantity'));
        if (qraw === null) { if (str(cell('quantity')) !== '') warn(rowNo, 'Quantity "' + str(cell('quantity')) + '" is not a number — row skipped'); stats.skipped++; return; }
        if (qraw < 0) { warn(rowNo, 'Quantity is negative — row skipped'); stats.skipped++; return; }
        var qty = qraw;
        if (o.qtyBasis === 'pack') {
          if (pack > 1) qty = qraw * pack;
          else { stats.packUnknown++; warn(rowNo, 'Quantity is in packs but the pack size is unknown — taken as units'); }
        }
        if (o.skipIfHasStock && existing && (K.num(existing.stockSellable, 0) + K.num(existing.expiredQty, 0)) > 0) { stats.hasStockSkipped++; return; }
        var batch = str(cell('batch'));
        var rawExp = cell('expiry');
        var expiry = null;
        if (str(rawExp) !== '') {
          expiry = K.parseExpiry(rawExp);
          if (!expiry) warn(rowNo, 'Expiry "' + str(rawExp) + '" was not understood — left blank');
        }
        if (!expiry) stats.noExpiry++;
        if (!batch) stats.noBatch++;
        var sk = K.normKey(name) + '|' + K.normKey(batch) + '|' + (expiry || '');
        var s = stock[sk];
        if (s) {                                                               // the same batch listed twice: add them up
          s.quantity += qty; stats.merged++;
          if ((invDate || '') >= (s.invoiceDate || '')) {                      // the newer invoice decides this batch's date and price
            if (cost !== null) s.cost = cost;
            if (retail !== null) s.retail = retail;
            if (invDate) s.invoiceDate = invDate;
          }
        } else {
          stock[sk] = { name: name, batch: batch, expiry: expiry, quantity: qty, cost: cost, retail: retail, invoiceDate: invDate, supplier: supplier, company: company, reorderLevel: reorder, row: rowNo };
          stockOrder.push(sk);
        }
      }
    });
    if (stats.merged) warn(0, stats.merged + ' repeated batch line(s) were added together');
    return {
      medicines: medOrder.map(function (k) { var m = meds[k]; delete m._day; return m; }),
      stock: stockOrder.map(function (k) { return stock[k]; }),
      warnings: warnings, stats: stats, hasStock: wantStock
    };
  }

  /* -------------------------------------------------------------- *
   * Preview / apply
   * -------------------------------------------------------------- */
  function medOpts(o, dry) { return { addNew: o.addNew !== false, updateExisting: !!o.updateExisting, dryRun: dry }; }
  function preview(plan, o) {
    o = o || {};
    return {
      catalog: o.loadMedicines === false ? null : D.catalog.bulkUpsert(plan.medicines, medOpts(o, true)),
      stock: plan.hasStock ? D.stock.bulkApply(plan.stock, { existing: o.existing || 'set', dryRun: true }) : null
    };
  }
  function apply(plan, o) {
    o = o || {};
    var out = { catalog: null, stock: null };
    if (o.loadMedicines !== false) out.catalog = D.catalog.bulkUpsert(plan.medicines, medOpts(o, false));
    if (plan.hasStock) out.stock = D.stock.bulkApply(plan.stock, { existing: o.existing || 'set', dryRun: false });
    D.invalidate();
    return out;
  }

  PMS.importer = {
    FIELDS: FIELDS, parseWorkbook: parseWorkbook, guessMapping: guessMapping, buildPlan: buildPlan,
    preview: preview, apply: apply, _parsePack: parsePack, _parseNum: parseNum, parseDay: parseDay
  };
})(window);
