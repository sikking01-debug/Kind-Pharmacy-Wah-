/*!
 * Kind PMS — data layer.
 *
 * One source of truth for the redesigned application. It reads the keys the
 * legacy tools already use (catalog, sales, both stock trackers, company
 * returns) and adds the records a full pharmacy system needs: purchases,
 * customers, suppliers, payments and an audit trail.
 *
 * Everything stays in localStorage so the suite keeps working offline and no
 * existing data is migrated into a format the older pages cannot read.
 */
(function (root) {
  'use strict';
  var K = root.KPCore, S = root.KPStore;
  var PMS = root.PMS = root.PMS || {};
  if (PMS.data) return;

  var KEYS = {
    catalog: 'kindPharmacy_master_pack',
    sales: 'kindPharmacy_sales_log',
    newStock: 'newStockTrackerData',
    expiry: 'medicineTrackerData',
    companyReturns: 'kpReturns_v1',
    purchases: 'kpPmsPurchases_v1',
    customers: 'kpPmsCustomers_v1',
    suppliers: 'kpPmsSuppliers_v1',
    payments: 'kpPmsPayments_v1',
    saleReturns: 'kpPmsSaleReturns_v1',
    settings: 'kpPmsSettings_v1',
    holds: 'kpPmsHolds_v1',
    audit: 'kpPmsAudit_v1'
  };

  var DEFAULT_SETTINGS = {
    store: {
      name: 'Kind Pharmacy',
      tagline: 'Community pharmacy',
      address: '',
      phone: '',
      license: '',
      taxId: ''
    },
    currencySymbol: 'Rs',
    taxEnabled: false,
    taxRate: 0,
    lowStockThreshold: 10,
    expiryWarningDays: 90,
    stockPolicy: 'warn',          // warn | strict | off
    allowPriceEdit: true,
    invoicePrefix: 'INV',
    receiptFooter: 'Thank you for choosing Kind Pharmacy',
    creditLimit: 0,
    creditWarningPct: 90
  };

  var listeners = {};
  var bus = {
    on: function (evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); },
    emit: function (evt, data) { (listeners[evt] || []).forEach(function (fn) { try { fn(data); } catch (e) { console.error(e); } }); }
  };

  var cache = { snap: null };

  function read(key, fallback) {
    try {
      var raw = root.localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (e) {
      console.warn('[PMS] unreadable', key, e);
      return fallback;
    }
  }
  function readArray(key) {
    var v = read(key, []);
    return Array.isArray(v) ? v : [];
  }
  function write(key, value) {
    try {
      root.localStorage.setItem(key, JSON.stringify(value));
      invalidate();
      bus.emit('changed', { key: key });
      return true;
    } catch (e) {
      console.error('[PMS] write failed', key, e);
      bus.emit('error', { key: key, error: e });
      return false;
    }
  }
  function invalidate() { cache.snap = null; }
  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function round2(n) { return Math.round((K.num(n, 0) + Number.EPSILON) * 100) / 100; }
  function today() { return K.todayISO(); }
  function money(v, opts) {
    opts = Object.assign({}, opts || {});
    if (!opts.symbol) opts.symbol = settings.get().currencySymbol;
    return K.money(v, opts);
  }

  /* ------------------------------------------------------------------ *
   * Settings
   * ------------------------------------------------------------------ */
  var settings = {
    get: function () {
      var stored = read(KEYS.settings, {}) || {};
      var out = Object.assign({}, DEFAULT_SETTINGS);
      Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
        if (stored[k] === undefined) return;
        if (k === 'store') out.store = Object.assign({}, DEFAULT_SETTINGS.store, stored.store || {});
        else out[k] = stored[k];
      });
      out.taxRate = K.clamp(K.num(out.taxRate, 0), 0, 100);
      out.lowStockThreshold = Math.max(0, K.num(out.lowStockThreshold, 10));
      out.expiryWarningDays = K.clamp(K.num(out.expiryWarningDays, 90), 1, 730);
      out.creditLimit = Math.max(0, K.num(out.creditLimit, 0));
      return out;
    },
    save: function (patch) {
      var cur = settings.get();
      var next = Object.assign({}, cur, patch || {});
      if (patch && patch.store) next.store = Object.assign({}, cur.store, patch.store);
      write(KEYS.settings, next);
      invalidate();
      return next;
    }
  };

  /* ------------------------------------------------------------------ *
   * Catalog + stock snapshot
   * ------------------------------------------------------------------ */
  function normalizeMedicine(raw, index) {
    var pack = K.num(raw.conversionUnit != null ? raw.conversionUnit : raw.packSize, 1);
    if (!(pack > 0)) pack = 1;
    var id = raw.id != null && raw.id !== '' ? String(raw.id) : 'med_' + index;
    return {
      id: id,
      name: String(raw.name || '').trim(),
      genericName: String(raw.genericName || raw.generic || '').trim(),
      manufacturer: String(raw.manufacturer || raw.company || '').trim(),
      packSize: pack,
      netCost: K.num(raw.netCost, 0),
      retail: K.num(raw.retail, 0),
      barcode: String(raw.barcode || ''),
      priceDate: String(raw.priceDate || ''),
      reorderLevel: raw.reorderLevel != null && raw.reorderLevel !== '' ? K.num(raw.reorderLevel, NaN) : NaN,
      active: raw.active !== false,
      virtual: !!raw.virtual
    };
  }

  /* ---- batch dates & ordering ("newest stock") ---- */
  function round4(n) { return Math.round((n + Number.EPSILON) * 10000) / 10000; }
  /** any date-like value -> 'YYYY-MM-DD' ('' if unreadable) */
  function isoDay(v) {
    if (!v) return '';
    if (v instanceof Date) return K.isoFromDate(v);
    var str = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
    return K.parseExpiry(str) || '';
  }
  /** most generated ids contain the moment they were created (bat_<time>…, <time>-…, millisecond numbers) */
  function idTime(id) {
    var str = String(id == null ? '' : id), t = 0, m;
    if ((m = /^[a-z]+_([0-9a-z]{8})(?:_|[0-9a-z]{5}$)/i.exec(str))) t = parseInt(m[1], 36);
    else if ((m = /^(\d{13})(?:-|$|\.)/.exec(str)) || (m = /^(\d{13})\d{0,6}$/.exec(str))) t = +m[1];
    return t > 1420070400000 && t < 4102444800000 ? t : 0;
  }
  /** a number that sorts batches by invoice date first, then by when they were entered */
  function batchTime(b) {
    var added = b.addedAt ? Date.parse(b.addedAt) : 0;
    if (!isFinite(added)) added = 0;
    var ms = added || idTime(b.sourceId) || idTime(b.id) || 0;
    var day = b.invoiceDate ? isoDay(b.invoiceDate) : (ms ? new Date(ms).toISOString().slice(0, 10) : '');
    var dayMs = day ? Date.parse(day + 'T00:00:00Z') : 0;
    return dayMs ? dayMs + (ms % 86400000) : ms;
  }
  function batchKeyOf(b) { return String(b.primarySource || b.source) + '|' + String(b.primaryId || b.id); }

  function D_today() { return K.todayISO(); }

  function legacyMedicine(m) {
    var out = {
      id: m.id,
      name: m.name,
      conversionUnit: String(m.packSize || 1),
      genericName: m.genericName || '',
      manufacturer: m.manufacturer || '',
      netCost: m.netCost,
      retail: m.retail
    };
    if (m.barcode) out.barcode = m.barcode;
    if (m.priceDate) out.priceDate = m.priceDate;
    if (isFinite(m.reorderLevel)) out.reorderLevel = m.reorderLevel;
    if (m.active === false) out.active = false;
    return out;
  }

  function loadCatalog() {
    return readArray(KEYS.catalog).filter(function (m) { return m && m.name; });
  }

  function buildSnapshot() {
    if (cache.snap) return cache.snap;
    var batches = [];
    try {
      batches = (S.loadRecords({ source: 'all' }).records || []).filter(function (b) { return b && b.name; });
    } catch (e) { console.warn('[PMS] batches unavailable', e); }
    var map = {};
    var t = today();
    batches.forEach(function (b) {
      var key = K.normKey(b.name);
      if (!key) return;
      var s = map[key];
      if (!s) {
        s = map[key] = {
          key: key, name: b.name, company: b.company || '', supplier: b.supplier || '',
          qty: 0, sellable: 0, expiredQty: 0, value: 0,
          batches: [], nearestExpiry: null, nearestDays: null
        };
      }
      var qty = K.num(b.quantity, 0);
      var cost = K.num(b.unitCost, 0);
      s.qty += qty;
      s.value += qty * cost;
      var days = b.expiry ? K.daysUntil(b.expiry, t) : null;
      if (b.expiry && days < 0) s.expiredQty += qty; else s.sellable += qty;
      if (b.expiry && (s.nearestExpiry === null || b.expiry < s.nearestExpiry)) {
        s.nearestExpiry = b.expiry;
        s.nearestDays = days;
      }
      if (!s.company && b.company) s.company = b.company;
      if (!s.supplier && b.supplier) s.supplier = b.supplier;
      s.batches.push(b);
    });

    var cfg = settings.get();
    function enrich(m, stock) {
      m.stockQty = stock ? stock.qty : 0;
      m.stockSellable = stock ? stock.sellable : 0;
      m.expiredQty = stock ? stock.expiredQty : 0;
      m.stockValue = stock ? round2(stock.value) : 0;
      m.nearestExpiry = stock ? stock.nearestExpiry : null;
      m.nearestDays = stock ? stock.nearestDays : null;
      m.batchCount = stock ? stock.batches.length : 0;
      m.stockKey = stock ? stock.key : K.normKey(m.name);
      m.marginPct = m.retail > 0 ? ((m.retail - m.netCost) / m.retail) * 100 : 0;
      var threshold = isFinite(m.reorderLevel) ? m.reorderLevel : cfg.lowStockThreshold;
      m.lowStock = m.stockSellable > 0 && m.stockSellable <= threshold;
      m.outOfStock = m.stockSellable <= 0;
      return m;
    }

    var catalog = loadCatalog().map(normalizeMedicine).filter(function (m) { return m.name && m.active !== false; });
    var catNames = {};
    catalog.forEach(function (m) { catNames[K.normKey(m.name)] = true; });
    var meds = catalog.map(function (m) { return enrich(m, map[K.normKey(m.name)]); });

    // Stock that is not in the catalog is still sellable; expose it as a
    // virtual item until someone edits it (which creates a catalog entry).
    Object.keys(map).forEach(function (k) {
      if (catNames[k]) return;
      var s = map[k];
      if (s.qty <= 0 && s.expiredQty <= 0) return;
      var avgCost = s.qty > 0 ? s.value / s.qty : 0;
      meds.push(enrich({
        id: 'v_' + k, name: s.name, genericName: '', manufacturer: s.company || '',
        packSize: 1, netCost: round2(avgCost), retail: round2(avgCost * 1.2),
        barcode: '', reorderLevel: NaN, active: true, virtual: true
      }, s));
    });
    meds.sort(function (a, b) { return K.norm(a.name).localeCompare(K.norm(b.name)); });

    cache.snap = { meds: meds, batches: batches, map: map };
    return cache.snap;
  }

  var catalog = {
    all: function () { return buildSnapshot().meds; },
    byId: function (id) {
      if (!id) return null;
      var meds = catalog.all();
      for (var i = 0; i < meds.length; i++) if (meds[i].id === String(id)) return meds[i];
      return null;
    },
    byKey: function (key) {
      var meds = catalog.all();
      for (var i = 0; i < meds.length; i++) if (meds[i].stockKey === key || K.normKey(meds[i].name) === key) return meds[i];
      return null;
    },
    byName: function (name) {
      var key = K.normKey(name);
      if (!key) return null;
      return catalog.byKey(key);
    },
    /** Create or update a catalog entry. Works for virtual stock items too. */
    upsert: function (med) {
      var raw = loadCatalog();
      var key = K.normKey(med.name);
      var idx = -1;
      for (var i = 0; i < raw.length; i++) {
        if (med.id && String(raw[i].id) === String(med.id)) { idx = i; break; }
        if (!med.id && K.normKey(raw[i].name) === key) { idx = i; break; }
      }
      var next = normalizeMedicine(med, raw.length);
      if (idx > -1) {
        next.id = raw[idx].id;
        raw[idx] = legacyMedicine(next);
      } else {
        if (!next.id || next.id.indexOf('v_') === 0) next.id = uid('med');
        raw.push(legacyMedicine(next));
      }
      write(KEYS.catalog, raw);
      audit.log('medicine.saved', { name: next.name, id: next.id });
      return next;
    },
    remove: function (id) { return catalog.removeMany([id]); },
    /** What deleting these medicines would remove — used for the confirmation text. */
    deletePreview: function (ids) {
      var idSet = {};
      (ids || []).forEach(function (id) { idSet[String(id)] = true; });
      var meds = catalog.all().filter(function (m) { return idSet[m.id]; });
      var names = {};
      meds.forEach(function (m) { names[K.normKey(m.name)] = true; });
      var batches = 0, units = 0;
      stock.all().forEach(function (b) {
        if (names[K.normKey(b.name)]) { batches++; units += K.num(b.quantity, 0); }
      });
      return { count: meds.length, names: meds.map(function (m) { return m.name; }), batches: batches, units: units };
    },
    /**
     * Delete one or many medicines (ids exactly as the Inventory list shows them).
     * Their stock batches go too: a medicine with batches left behind would
     * simply reappear as "not in catalog". Sales history is never touched.
     */
    removeMany: function (ids) {
      var idSet = {};
      (ids || []).forEach(function (id) { idSet[String(id)] = true; });
      var names = {}, count = 0;
      catalog.all().forEach(function (m) {
        if (idSet[m.id]) { names[K.normKey(m.name)] = m.name; count++; }
      });
      if (!count) return { ok: false, removed: 0, batches: 0, units: 0 };
      var pv = catalog.deletePreview(ids);   // merged view: the same batch kept in both trackers counts once

      // Catalog entries: match by the id the list displayed, or by name (duplicates / id-less rows).
      var rawCat = loadCatalog();
      var keepCat = rawCat.filter(function (m, i) {
        var id = m.id != null && m.id !== '' ? String(m.id) : 'med_' + i;
        return !(idSet[id] || names[K.normKey(m.name)]);
      });
      if (keepCat.length !== rawCat.length) write(KEYS.catalog, keepCat);

      // Stock batches in both trackers.
      [S.KEYS.newStock, S.KEYS.expiry].forEach(function (key) {
        var arr = readArray(key);
        var next = arr.filter(function (r) { return !(r && names[K.normKey(r.name)]); });
        if (next.length !== arr.length) write(key, next);
      });
      invalidate();
      audit.log('medicine.deleted', {
        count: count, batches: pv.batches,
        names: Object.keys(names).map(function (k) { return names[k]; }).slice(0, 25)
      });
      // The user already confirmed this in the UI — let the cloud sync delete the sheet rows too.
      if (PMS.cloud && PMS.cloud.allowDeletes) PMS.cloud.allowDeletes();
      return { ok: true, removed: count, batches: pv.batches, units: pv.units };
    },
    count: function () { return loadCatalog().length; },
    /**
     * A new purchase / invoice tells us what the medicine costs and sells for NOW.
     *   p: { cost, retail (both per unit), date (invoice date) }
     * The catalog price changes only if this invoice is not older than the date the current price comes from.
     * Batches already on the shelf keep the OLD selling price (they are stamped with it first).
     */
    applyPrice: function (name, p, opts) {
      opts = opts || {};
      var raw = loadCatalog(), key = K.normKey(name), i = -1;
      raw.forEach(function (m, idx) { if (i === -1 && K.normKey(m.name) === key) i = idx; });
      if (i === -1) return { changed: false, reason: 'not in catalog' };
      var cur = normalizeMedicine(raw[i], i), date = isoDay(p.date);
      if (date && cur.priceDate && date < cur.priceDate) return { changed: false, reason: 'older than the current price' };
      var cost = p.cost !== null && p.cost !== undefined && isFinite(p.cost) && p.cost >= 0 ? round4(p.cost) : null;
      var retail = p.retail !== null && p.retail !== undefined && isFinite(p.retail) && p.retail > 0 ? round4(p.retail) : null;
      var next = Object.assign({}, cur), changes = [];
      if (cost !== null && Math.abs(cost - cur.netCost) > 1e-6) { changes.push({ field: 'cost', from: cur.netCost, to: cost }); next.netCost = cost; }
      if (retail !== null && Math.abs(retail - cur.retail) > 1e-6) { changes.push({ field: 'retail', from: cur.retail, to: retail }); next.retail = retail; }
      if (date && date !== cur.priceDate) next.priceDate = date;
      if (!changes.length && next.priceDate === cur.priceDate) return { changed: false, reason: 'same price' };
      if (!opts.dryRun) {
        if (changes.some(function (c) { return c.field === 'retail'; }) && cur.retail > 0) stock.freezeRetail(cur.name, cur.retail);
        next.id = raw[i].id || uid('med');
        raw[i] = legacyMedicine(next);
        write(KEYS.catalog, raw);
        invalidate();
      }
      return { changed: true, changes: changes };
    },
    /**
     * Add / update MANY medicines in one go (used by the Excel import): one read, one write.
     *   items: [{name, manufacturer, genericName, packSize, netCost (per unit), retail (per unit), barcode, reorderLevel}]
     *   opts.addNew (default true) · opts.updateExisting (default false) · opts.dryRun (count only, change nothing)
     * Matching is by name. When updating, only the fields present in the item are changed.
     */
    bulkUpsert: function (items, opts) {
      opts = opts || {};
      var addNew = opts.addNew !== false, update = !!opts.updateExisting;
      var raw = loadCatalog(), byKey = {}, seenNew = {};
      raw.forEach(function (m, i) { byKey[K.normKey(m.name)] = i; });
      var res = { added: 0, updated: 0, unchanged: 0, skipped: 0, olderIgnored: 0, changes: [] };
      (items || []).forEach(function (it) {
        var name = String(it.name || '').trim();
        if (!name) { res.skipped++; return; }
        var key = K.normKey(name), i = byKey[key];
        if (i === undefined) {
          if (seenNew[key]) { res.skipped++; return; }
          if (!addNew) { res.skipped++; return; }
          seenNew[key] = true; res.added++;
          if (!opts.dryRun) {
            var n = normalizeMedicine({ name: name, genericName: it.genericName, manufacturer: it.manufacturer, packSize: it.packSize,
              netCost: it.netCost, retail: it.retail, barcode: it.barcode, reorderLevel: it.reorderLevel, priceDate: it.priceDate }, raw.length);
            n.id = uid('med');
            raw.push(legacyMedicine(n));
            byKey[key] = raw.length - 1;
          }
          return;
        }
        if (!update) { res.skipped++; return; }
        var cur = normalizeMedicine(raw[i], i), next = Object.assign({}, cur), changed = false;
        function setIf(field, val, numeric) {
          if (val === null || val === undefined || val === '' || (numeric && !isFinite(val))) return;
          if (next[field] !== val) { next[field] = val; changed = true; }
        }
        setIf('genericName', it.genericName); setIf('manufacturer', it.manufacturer);
        if (it.packSize > 0) setIf('packSize', it.packSize, true);
        setIf('barcode', it.barcode);
        if (it.reorderLevel !== null && it.reorderLevel !== undefined && isFinite(it.reorderLevel)) setIf('reorderLevel', it.reorderLevel, true);
        // Prices: the NEWEST invoice wins. A row dated before the date the catalog price comes from never overwrites it.
        var priceDay = it.priceDate ? isoDay(it.priceDate) : '';
        var oldRetail = cur.retail, retailChanged = false;
        if (priceDay && cur.priceDate && priceDay < cur.priceDate) {
          if (it.netCost !== null && it.netCost !== undefined || it.retail !== null && it.retail !== undefined) res.olderIgnored++;
        } else {
          var beforeCost = next.netCost, beforeRetail = next.retail;
          setIf('netCost', it.netCost !== null && it.netCost !== undefined ? round4(it.netCost) : null, true);
          setIf('retail', it.retail !== null && it.retail !== undefined && it.retail > 0 ? round4(it.retail) : null, true);
          if (next.netCost !== beforeCost && res.changes.length < 50) res.changes.push({ name: cur.name, field: 'cost', from: beforeCost, to: next.netCost });
          if (next.retail !== beforeRetail) {
            retailChanged = true;
            if (res.changes.length < 50) res.changes.push({ name: cur.name, field: 'retail', from: beforeRetail, to: next.retail });
          }
          if (priceDay && priceDay !== cur.priceDate) { next.priceDate = priceDay; changed = true; }
        }
        if (!changed) { res.unchanged++; return; }
        res.updated++;
        if (!opts.dryRun) {
          if (retailChanged && oldRetail > 0) stock.freezeRetail(cur.name, oldRetail);   // batches already on the shelf keep the old price
          next.id = raw[i].id || uid('med');
          raw[i] = legacyMedicine(next);
        }
      });
      if (!opts.dryRun && (res.added || res.updated)) {
        write(KEYS.catalog, raw);
        invalidate();
        audit.log('medicine.imported', res);
      }
      return res;
    }
  };

  var stock = {
    all: function () { return buildSnapshot().batches; },
    byName: function (name) {
      var key = K.normKey(name);
      return buildSnapshot().batches.filter(function (b) { return K.normKey(b.name) === key; });
    },
    summaryFor: function (name) { return buildSnapshot().map[K.normKey(name)] || null; },
    value: function () {
      var meds = catalog.all(), total = 0;
      meds.forEach(function (m) { total += m.stockValue || 0; });
      return round2(total);
    },
    /** Add stock as a new/merged batch (used by purchases and receipts). */
    add: function (data) {
      var name = String(data.name || '').trim();
      if (!name) throw new Error('Medicine name is required');
      var expiry = data.expiry ? K.parseExpiry(data.expiry) : null;
      var qty = Math.max(0, K.num(data.quantity, 0));
      var cost = Math.max(0, K.num(data.cost, 0));
      var arr = S.readSource('newStock');
      if (!Array.isArray(arr)) arr = [];
      var batch = String(data.batch || '').trim();
      var invoiceDate = data.invoiceDate ? isoDay(data.invoiceDate) : '';
      var unitRetail = K.num(data.retail, 0) > 0 ? round4(K.num(data.retail, 0)) : 0;
      var idx = -1;
      for (var i = 0; i < arr.length; i++) {
        if (K.normKey(arr[i].name) === K.normKey(name) &&
          K.normKey(arr[i].batch) === K.normKey(batch) &&
          (K.parseExpiry(arr[i].expiryDate || arr[i].expiry) || '') === (expiry || '')) { idx = i; break; }
      }
      var row;
      if (idx > -1) {
        row = arr[idx];
        var beforeQty = K.num(row.quantity, 0);
        var beforeCost = K.num(row.rate, 0);
        var totalQty = beforeQty + qty;
        row.quantity = totalQty;
        row.rate = totalQty > 0 ? ((beforeQty * beforeCost) + (qty * cost)) / totalQty : cost;
        row.totalCost = round2(row.quantity * row.rate);
        row.lastAddedAt = new Date().toISOString();     // stock was added to this batch just now
        if (!invoiceDate || !row.invoiceDate || invoiceDate >= row.invoiceDate) {   // the newest invoice decides this batch's date and price
          if (invoiceDate) row.invoiceDate = invoiceDate;
          if (unitRetail > 0) row.unitRetail = unitRetail;
        }
        if (data.supplier && !row.supplier) row.supplier = data.supplier;
        if (data.company && !row.manufacturer) row.manufacturer = data.company;
        if (expiry) row.expiryDate = expiry;
      } else {
        row = {
          id: uid('bat'),
          name: name,
          manufacturer: data.company || '',
          supplier: data.supplier || '',
          batch: batch,
          quantity: qty,
          expiryDate: expiry,
          rate: cost,
          reorderLevel: K.num(data.reorderLevel, settings.get().lowStockThreshold),
          totalCost: round2(qty * cost),
          createdAt: new Date().toISOString(),          // when this batch entered the inventory (used to show recent stock first)
          lastAddedAt: new Date().toISOString(),
          status: '',
          daysRemaining: 0,
          notificationStatus: ''
        };
        if (invoiceDate) row.invoiceDate = invoiceDate;
        if (unitRetail > 0) row.unitRetail = unitRetail;
        arr.push(row);
      }
      write(S.KEYS.newStock, arr);
      invalidate();
      audit.log('stock.added', { name: name, batch: batch, qty: qty, cost: cost });
      return row;
    },
    /** sort key: invoice date first, then entry time (bigger = newer) */
    batchTime: batchTime,
    /**
     * Batches that can be sold right now, NEWEST FIRST (by invoice date, then entry time), each with the
     * price it sells at: its own price if it has one, otherwise the catalog price.
     */
    batchesForSale: function (name) {
      var med = catalog.byName(name), base = med ? K.num(med.retail, 0) : 0;
      var list = stock.byName(name).filter(function (b) {
        return K.num(b.quantity, 0) > 0 && (!b.expiry || K.daysUntil(b.expiry, D_today()) >= 0);
      });
      list.sort(function (a, b) { return batchTime(b) - batchTime(a) || String(b.expiry || '').localeCompare(String(a.expiry || '')); });
      return list.map(function (b) {
        var own = K.num(b.ownRetail, 0) > 0;
        return {
          key: batchKeyOf(b), batch: b.batch || '', expiry: b.expiry || null, quantity: K.num(b.quantity, 0),
          unitCost: K.num(b.unitCost, 0), retail: own ? K.num(b.ownRetail, 0) : base, ownRetail: own,
          invoiceDate: b.invoiceDate || '', time: batchTime(b), record: b
        };
      });
    },
    /**
     * Give every batch of this medicine that has no price of its own the CURRENT selling price, so a later
     * catalog price change does not silently re-price stock that was bought at the old price.
     */
    freezeRetail: function (name, retail) {
      retail = K.num(retail, 0);
      if (!(retail > 0)) return 0;
      var key = K.normKey(name), n = 0;
      [['newStock', S.KEYS.newStock], ['expiry', S.KEYS.expiry]].forEach(function (pair) {
        var arr = S.readSource(pair[0]);
        if (!Array.isArray(arr)) return;
        var changed = false;
        arr.forEach(function (r) {
          if (K.normKey(r.name) === key && K.num(r.quantity, 0) > 0 && !(K.num(r.unitRetail, 0) > 0)) { r.unitRetail = round4(retail); changed = true; n++; }
        });
        if (changed) write(pair[1], arr);
      });
      if (n) invalidate();
      return n;
    },
    /** Remove the batches' own selling prices so they follow the catalog price again (used after a manual price edit). */
    clearOwnRetail: function (name) {
      var key = K.normKey(name), n = 0;
      [['newStock', S.KEYS.newStock], ['expiry', S.KEYS.expiry]].forEach(function (pair) {
        var arr = S.readSource(pair[0]);
        if (!Array.isArray(arr)) return;
        var changed = false;
        arr.forEach(function (r) { if (K.normKey(r.name) === key && K.num(r.unitRetail, 0) > 0) { delete r.unitRetail; changed = true; n++; } });
        if (changed) write(pair[1], arr);
      });
      if (n) invalidate();
      return n;
    },
    /**
     * Load MANY batches in one go (used by the Excel import): one read and one write per tracker.
     *   rows: [{name, batch, expiry, quantity (units), cost (per unit), supplier, company, reorderLevel}]
     *   opts.existing  what to do when the same medicine + batch + expiry is already in stock:
     *       'set'  (default) make the quantity equal to the sheet — importing the same sheet twice is harmless
     *       'add'  add the sheet quantity on top      'skip'  leave it alone
     *   opts.dryRun  only count what would happen
     * A batch kept in both trackers (they are copies of one shelf) is changed in both.
     */
    bulkApply: function (rows, opts) {
      opts = opts || {};
      var mode = opts.existing || 'set', now = new Date().toISOString();
      function arrOf(name) { var a = S.readSource(name); return Array.isArray(a) ? a : []; }
      var src = { newStock: arrOf('newStock'), expiry: arrOf('expiry') };
      var touched = { newStock: false, expiry: false };
      function keyOf(name, batch, expiry) { return K.normKey(name) + '|' + K.normKey(batch) + '|' + (expiry || ''); }
      var idx = {};
      ['newStock', 'expiry'].forEach(function (which) {
        src[which].forEach(function (row) {
          var k = keyOf(row.name, row.batch, K.parseExpiry(row.expiryDate || row.expiry));
          (idx[k] = idx[k] || []).push({ row: row, src: which });
        });
      });
      var res = { created: 0, updated: 0, unchanged: 0, skipped: 0, unitsDelta: 0 };

      (rows || []).forEach(function (r) {
        var name = String(r.name || '').trim();
        if (!name) { res.skipped++; return; }
        var expiry = r.expiry ? K.parseExpiry(r.expiry) : null;
        var batch = String(r.batch || '').trim();
        var qty = Math.max(0, K.num(r.quantity, 0));
        var cost = r.cost === null || r.cost === undefined || r.cost === '' ? null : Math.max(0, K.num(r.cost, 0));
        var key = keyOf(name, batch, expiry);
        var found = idx[key];

        var invDate = r.invoiceDate ? isoDay(r.invoiceDate) : '';
        var unitRetail = K.num(r.retail, 0) > 0 ? round4(K.num(r.retail, 0)) : 0;
        if (found) {
          if (mode === 'skip') { res.skipped++; return; }
          var changed = false, delta = 0;
          found.forEach(function (m) {
            var row = m.row, before = K.num(row.quantity, 0), oldRate = K.num(row.rate, 0);
            var after = mode === 'add' ? before + qty : qty;
            var rate = cost === null ? oldRate : (mode === 'add' && after > 0 ? ((before * oldRate) + (qty * cost)) / after : cost);
            var rowNewer = !invDate || !row.invoiceDate || invDate >= row.invoiceDate;
            if (after !== before || Math.abs(rate - oldRate) > 1e-9) changed = true;
            if (rowNewer && ((invDate && invDate !== row.invoiceDate) || (unitRetail > 0 && K.num(row.unitRetail, 0) !== unitRetail))) changed = true;
            delta = after - before;
            if (!opts.dryRun) {
              row.quantity = after; row.rate = rate; row.totalCost = round2(after * rate);
              if (r.supplier && !row.supplier) row.supplier = r.supplier;
              if (r.company && !row.manufacturer) row.manufacturer = r.company;
              if (after > before) row.lastAddedAt = now;
              if (rowNewer) {                                  // the newest invoice decides this batch's date and price
                if (invDate) row.invoiceDate = invDate;
                if (unitRetail > 0) row.unitRetail = unitRetail;
              }
              delete row.status;
              touched[m.src] = true;
            }
          });
          if (changed) { res.updated++; res.unitsDelta += delta; } else res.unchanged++;
          return;
        }

        if (qty <= 0) { res.skipped++; return; }       // nothing to put on the shelf
        var row = {
          id: uid('bat'), name: name, manufacturer: r.company || '', supplier: r.supplier || '', batch: batch,
          quantity: qty, expiryDate: expiry, rate: cost === null ? 0 : cost,
          reorderLevel: K.num(r.reorderLevel, settings.get().lowStockThreshold),
          totalCost: round2(qty * (cost === null ? 0 : cost)),
          createdAt: now, lastAddedAt: now, status: '', daysRemaining: 0, notificationStatus: ''
        };
        if (invDate) row.invoiceDate = invDate;
        if (unitRetail > 0) row.unitRetail = unitRetail;
        res.created++; res.unitsDelta += qty;
        idx[key] = [{ row: row, src: 'newStock' }];
        if (!opts.dryRun) { src.newStock.push(row); touched.newStock = true; }
      });

      if (!opts.dryRun) {
        if (touched.newStock) write(S.KEYS.newStock, src.newStock);
        if (touched.expiry) write(S.KEYS.expiry, src.expiry);
        invalidate();
        audit.log('stock.imported', { created: res.created, updated: res.updated, mode: mode });
      }
      return res;
    },
    /** Adjust an existing batch (record must come from stock.all()). */
    adjust: function (record, delta, reason, note) {
      var res = S.adjustStock(record, delta, reason, note);
      invalidate();
      if (res.ok) audit.log('stock.adjusted', { name: record.name, batch: record.batch, delta: delta, reason: reason });
      return res;
    },
    ledger: function (limit) {
      var rows = [];
      [S.KEYS.newStockLedger, S.KEYS.expiryLedger].forEach(function (key) {
        var arr = readArray(key);
        arr.forEach(function (r) { rows.push(r); });
      });
      rows.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
      return rows.slice(0, limit || 200);
    }
  };

  /* ------------------------------------------------------------------ *
   * Parties — customers and suppliers
   * ------------------------------------------------------------------ */
  function customerKey(c) {
    if (c.phone) return 'p:' + String(c.phone).replace(/\D/g, '');
    return 'n:' + K.normKey(c.name);
  }

  function loadSales() {
    return readArray(KEYS.sales).map(function (s) {
      s.refundedAmount = K.num(s.refundedAmount, 0);
      s.refundedProfit = K.num(s.refundedProfit, 0);
      s.creditPaid = K.num(s.creditPaid, 0);
      s.returns = Array.isArray(s.returns) ? s.returns : [];
      return s;
    });
  }

  function saleDue(sale) {
    if (sale.status === 'returned') return 0;
    if (String(sale.paymentMode || '').toLowerCase() !== 'credit') return 0;
    return Math.max(0, round2(K.num(sale.grand, 0) - K.num(sale.refundedAmount, 0) - K.num(sale.creditPaid, 0)));
  }

  var customers = {
    all: function () {
      var stored = readArray(KEYS.customers);
      var byKey = {};
      stored.forEach(function (c) {
        if (!c || !c.name) return;
        c.key = c.key || customerKey(c);
        byKey[c.key] = c;
      });
      var sales = loadSales();
      var stats = {};
      sales.forEach(function (s) {
        var key = customerKey({ name: s.patient || 'Guest', phone: s.phone || '' });
        if (!byKey[key]) {
          byKey[key] = { id: uid('cus'), key: key, name: s.patient || 'Guest', phone: s.phone || '', createdAt: s.datetime || new Date().toISOString() };
          stored.push(byKey[key]);
        }
        var st = stats[key] || (stats[key] = { count: 0, spend: 0, due: 0, last: '' });
        st.count++;
        st.spend += K.num(s.grand, 0) - K.num(s.refundedAmount, 0);
        st.due += saleDue(s);
        if (!st.last || String(s.datetime || '') > st.last) st.last = s.datetime || '';
      });
      var out = Object.keys(byKey).map(function (k) {
        var c = byKey[k];
        var st = stats[k] || { count: 0, spend: 0, due: 0, last: '' };
        return Object.assign({}, c, {
          key: k,
          salesCount: st.count,
          spend: round2(st.spend),
          balance: round2(st.due - K.num(c.advance, 0)),
          advance: K.num(c.advance, 0),
          lastPurchase: st.last
        });
      });
      out.sort(function (a, b) { return (b.balance || 0) - (a.balance || 0) || K.norm(a.name).localeCompare(K.norm(b.name)); });
      return out;
    },
    get: function (key) {
      return customers.all().filter(function (c) { return c.key === key || c.id === key; })[0] || null;
    },
    ensure: function (name, phone) {
      name = String(name || '').trim() || 'Walk-in Customer';
      phone = String(phone || '').trim();
      var key = customerKey({ name: name, phone: phone });
      var stored = readArray(KEYS.customers);
      for (var i = 0; i < stored.length; i++) {
        if ((stored[i].key || customerKey(stored[i])) === key) return stored[i];
      }
      var c = { id: uid('cus'), key: key, name: name, phone: phone, createdAt: new Date().toISOString(), advance: 0 };
      stored.push(c);
      write(KEYS.customers, stored);
      return c;
    },
    save: function (c) {
      var stored = readArray(KEYS.customers);
      var key = c.key || customerKey(c);
      var idx = -1;
      for (var i = 0; i < stored.length; i++) {
        if (stored[i].id === c.id || (stored[i].key || customerKey(stored[i])) === key) { idx = i; break; }
      }
      var next = Object.assign({}, c, { key: key, id: c.id || uid('cus') });
      if (idx > -1) stored[idx] = Object.assign({}, stored[idx], next);
      else stored.push(next);
      write(KEYS.customers, stored);
      audit.log('customer.saved', { name: next.name });
      return next;
    },
    pay: function (key, amount, method, note) {
      amount = round2(amount);
      if (!(amount > 0)) return { ok: false, message: 'Enter an amount greater than zero' };
      var list = loadSales();
      var target = customers.get(key);
      if (!target) return { ok: false, message: 'Customer not found' };
      var due = list.filter(function (s) {
        return customerKey({ name: s.patient || 'Guest', phone: s.phone || '' }) === target.key && saleDue(s) > 0;
      }).sort(function (a, b) { return String(a.datetime || '').localeCompare(String(b.datetime || '')); });
      var remaining = amount, allocations = [];
      due.forEach(function (s) {
        if (remaining <= 0) return;
        var d = saleDue(s);
        var take = Math.min(d, remaining);
        s.creditPaid = round2(K.num(s.creditPaid, 0) + take);
        if (s.creditPaid >= K.num(s.grand, 0) - K.num(s.refundedAmount, 0) - 0.01) s.creditSettled = true;
        allocations.push({ saleId: s.id, amount: take, invoiceNo: s.invoiceNo || '' });
        remaining = round2(remaining - take);
      });
      write(KEYS.sales, list);
      var payment = {
        id: uid('pay'), date: today(), createdAt: new Date().toISOString(),
        partyType: 'customer', partyId: target.id, partyKey: target.key, partyName: target.name,
        amount: amount, allocated: round2(amount - remaining), method: method || 'Cash', note: note || '', allocations: allocations
      };
      payments.add(payment);
      if (remaining > 0) {
        var stored = readArray(KEYS.customers);
        for (var i = 0; i < stored.length; i++) {
          if ((stored[i].key || customerKey(stored[i])) === target.key) {
            stored[i].advance = round2(K.num(stored[i].advance, 0) + remaining);
            break;
          }
        }
        write(KEYS.customers, stored);
      }
      audit.log('customer.payment', { name: target.name, amount: amount, method: method });
      invalidate();
      return { ok: true, allocated: payment.allocated, advance: remaining, payment: payment };
    }
  };

  var suppliers = {
    all: function () {
      var stored = readArray(KEYS.suppliers);
      var byKey = {};
      stored.forEach(function (s) {
        if (!s || !s.name) return;
        s.key = s.key || K.normKey(s.name);
        byKey[s.key] = s;
      });
      function ensureRaw(name) {
        var key = K.normKey(name);
        if (!key) return null;
        if (!byKey[key]) {
          byKey[key] = { id: uid('sup'), key: key, name: name, phone: '', contact: '', terms: '', createdAt: new Date().toISOString() };
          stored.push(byKey[key]);
        }
        return byKey[key];
      }
      stock.all().forEach(function (b) { if (b.supplier) ensureRaw(b.supplier); });
      readArray(KEYS.purchases).forEach(function (p) { if (p.supplier) ensureRaw(p.supplier); });
      directory.all().forEach(function (d) {
        var r = ensureRaw(d.name);
        if (r && !r.phone && d.contact) r.phone = d.contact;
      });
      var purchases = readArray(KEYS.purchases);
      var stats = {};
      purchases.forEach(function (p) {
        var key = K.normKey(p.supplier);
        var st = stats[key] || (stats[key] = { total: 0, paid: 0, last: '', count: 0, due: 0 });
        st.total += K.num(p.total, 0);
        st.paid += K.num(p.paidAmount, 0);
        st.count++;
        if (!st.last || String(p.date || '') > st.last) st.last = p.date || '';
        st.due += Math.max(0, K.num(p.total, 0) - K.num(p.paidAmount, 0) - K.num(p.credited, 0));
      });
      var out = Object.keys(byKey).map(function (k) {
        var s = byKey[k];
        var st = stats[k] || { total: 0, paid: 0, last: '', count: 0, due: 0 };
        return Object.assign({}, s, {
          key: k, purchaseTotal: round2(st.total), purchasePaid: round2(st.paid),
          purchases: st.count, lastPurchase: st.last, balance: round2(st.due)
        });
      });
      out.sort(function (a, b) { return (b.balance || 0) - (a.balance || 0) || K.norm(a.name).localeCompare(K.norm(b.name)); });
      return out;
    },
    get: function (key) { return suppliers.all().filter(function (s) { return s.key === key || s.id === key; })[0] || null; },
    ensure: function (name) {
      name = String(name || '').trim();
      if (!name) return null;
      var found = suppliers.get(K.normKey(name));
      if (found) return found;
      var stored = readArray(KEYS.suppliers);
      var s = { id: uid('sup'), key: K.normKey(name), name: name, phone: '', contact: '', terms: '', createdAt: new Date().toISOString() };
      stored.push(s);
      write(KEYS.suppliers, stored);
      return s;
    },
    save: function (s) {
      var stored = readArray(KEYS.suppliers);
      var key = s.key || K.normKey(s.name);
      var idx = -1;
      for (var i = 0; i < stored.length; i++) {
        if (stored[i].id === s.id || (stored[i].key || K.normKey(stored[i].name)) === key) { idx = i; break; }
      }
      var next = Object.assign({}, s, { key: key, id: s.id || uid('sup') });
      if (idx > -1) stored[idx] = Object.assign({}, stored[idx], next);
      else stored.push(next);
      write(KEYS.suppliers, stored);
      audit.log('supplier.saved', { name: next.name });
      return next;
    },
    pay: function (key, amount, method, note) {
      amount = round2(amount);
      if (!(amount > 0)) return { ok: false, message: 'Enter an amount greater than zero' };
      var target = suppliers.get(key);
      if (!target) return { ok: false, message: 'Supplier not found' };
      var list = readArray(KEYS.purchases);
      var due = list.filter(function (p) { return K.normKey(p.supplier) === target.key && (K.num(p.total, 0) - K.num(p.paidAmount, 0) - K.num(p.credited, 0)) > 0; })
        .sort(function (a, b) { return String(a.date || '').localeCompare(String(b.date || '')); });
      var remaining = amount, allocations = [];
      due.forEach(function (p) {
        if (remaining <= 0) return;
        var d = Math.max(0, K.num(p.total, 0) - K.num(p.paidAmount, 0) - K.num(p.credited, 0));
        var take = Math.min(d, remaining);
        p.paidAmount = round2(K.num(p.paidAmount, 0) + take);
        allocations.push({ purchaseId: p.id, amount: take, invoiceNo: p.invoiceNo || '' });
        remaining = round2(remaining - take);
      });
      write(KEYS.purchases, list);
      payments.add({
        id: uid('pay'), date: today(), createdAt: new Date().toISOString(),
        partyType: 'supplier', partyId: target.id, partyKey: target.key, partyName: target.name,
        amount: amount, allocated: round2(amount - remaining), method: method || 'Cash', note: note || '', allocations: allocations
      });
      audit.log('supplier.payment', { name: target.name, amount: amount });
      invalidate();
      return { ok: true, allocated: round2(amount - remaining), payment: null };
    }
  };

  /* ------------------------------------------------------------------ *
   * Supplier directory — owned by the Demand Creator.
   *
   * The Demand Creator keeps its supplier/manufacturer directory inside its
   * autosave payload (same-origin localStorage key + a copy in the Google
   * Sheet). The Suppliers page reads and edits THAT, using the same rules
   * as the Demand Creator, so both always show the same suppliers.
   * A supplier exists through the manufacturers it distributes (one directory
   * row per manufacturer), exactly like in the Demand Creator.
   * ------------------------------------------------------------------ */
  var DEMAND_KEY = 'kp_demand_autosave_v1';
  var directory = {
    payload: function () {
      var p = read(DEMAND_KEY, null);
      return p && typeof p === 'object' && Array.isArray(p.directory) ? p : null;
    },
    available: function () { return !!directory.payload(); },
    all: function () {
      var p = directory.payload();
      if (!p) return [];
      var by = {};
      p.directory.forEach(function (r) {
        var name = String(r.distributor || '').trim();
        if (!name) return;
        var sup = by[name];
        if (!sup) {
          sup = by[name] = { name: name, key: K.normKey(name), contact: r.contact || '', email: r.email || '', booking: r.booking || '', supply: r.supply || '', manufacturers: [] };
        }
        if (r.manufacturer && sup.manufacturers.indexOf(r.manufacturer) === -1) sup.manufacturers.push(r.manufacturer);
      });
      return Object.keys(by).map(function (k) { by[k].manufacturers.sort(); return by[k]; })
        .sort(function (a, b) { return K.norm(a.name).localeCompare(K.norm(b.name)); });
    },
    manufacturers: function () {
      var p = directory.payload(), set = {};
      if (!p) return [];
      p.directory.forEach(function (r) { if (r.manufacturer) set[r.manufacturer] = true; });
      (p.medicines || []).forEach(function (m) { if (m && m.m) set[m.m] = true; });
      return Object.keys(set).sort(function (a, b) { return a.localeCompare(b); });
    },
    /** Fetch the newest directory from Google Sheets (resolves true if it changed). */
    refresh: function () {
      if (!(PMS.cloud && PMS.cloud.available())) return Promise.resolve(false);
      return PMS.cloud.getKV(DEMAND_KEY).then(function (raw) {
        if (!raw) return false;
        var remote; try { remote = JSON.parse(raw); } catch (e) { return false; }
        if (!remote || !Array.isArray(remote.directory)) return false;
        var local = directory.payload();
        if (local && String(local.exportedAt || '') >= String(remote.exportedAt || '')) return false;
        root.localStorage.setItem(DEMAND_KEY, raw);
        invalidate();
        return true;
      }).catch(function (e) { console.warn('[PMS] supplier directory refresh failed', e); return false; });
    },
    _commit: function (p, touchedDemand) {
      p.exportedAt = new Date().toISOString();
      write(DEMAND_KEY, p);
      if (PMS.cloud && PMS.cloud.available()) {
        // whole payload (what the Demand Creator loads) + the demand rows it syncs one by one
        PMS.cloud.setKV(DEMAND_KEY, JSON.stringify(p)).catch(function (e) { console.warn('[PMS] supplier cloud save failed', e); });
        if (touchedDemand && touchedDemand.length) PMS.cloud.upsertItems('demand', touchedDemand).catch(function (e) { console.warn('[PMS] demand cloud save failed', e); });
      }
    },
    /** Add (original = null) or edit/rename a supplier. Mirrors the Demand Creator's own save. */
    save: function (original, f) {
      var p = directory.payload();
      if (!p) return { ok: false, message: 'Open the Demand Creator once so its supplier directory is saved, then try again.' };
      var name = String(f.name || '').trim();
      if (!name) return { ok: false, message: 'Supplier name is required' };
      var seen = {}, manus = [];
      (f.manufacturers || []).forEach(function (m) { if (m && !seen[m]) { seen[m] = true; manus.push(m); } });
      if (!manus.length) return { ok: false, message: 'Choose at least one manufacturer — a supplier is stored through the manufacturers it distributes.' };
      if (name !== original) {
        var clash = p.directory.some(function (r) { return K.normKey(r.distributor) === K.normKey(name); });
        if (clash) return { ok: false, message: 'A supplier with this name already exists' };
      }
      var removeName = original || name;
      if (original && original !== name) {
        Object.keys(p.supplierDefaults || {}).forEach(function (k) { if (p.supplierDefaults[k] === original) p.supplierDefaults[k] = name; });
        (p.demand || []).forEach(function (d) { if (d.supplier === original) d.supplier = name; });
      }
      var maxId = 0;
      p.directory.forEach(function (r) { if (K.num(r.id, 0) > maxId) maxId = K.num(r.id, 0); });
      p.directory = p.directory.filter(function (r) { return r.distributor !== removeName; });
      manus.forEach(function (m) {
        p.directory.push({ id: ++maxId, manufacturer: m, distributor: name, contact: f.contact || '', booking: f.booking || '', supply: f.supply || '', email: f.email || '' });
      });
      var touched = [];
      (p.demand || []).forEach(function (d) {
        if (d.supplier === name) { d.contact = f.contact || ''; d.booking = f.booking || ''; d.supply = f.supply || ''; touched.push(d); }
      });
      directory._commit(p, touched);
      audit.log('supplier.saved', { name: name, renamedFrom: original && original !== name ? original : undefined });
      return { ok: true, name: name, demandUpdated: touched.length };
    },
    remove: function (name) {
      var p = directory.payload();
      if (!p) return { ok: false, message: 'Supplier directory not found' };
      var before = p.directory.length;
      p.directory = p.directory.filter(function (r) { return r.distributor !== name; });
      if (p.directory.length === before) return { ok: false, message: 'Supplier not found' };
      Object.keys(p.supplierDefaults || {}).forEach(function (k) { if (p.supplierDefaults[k] === name) delete p.supplierDefaults[k]; });
      directory._commit(p, []);
      audit.log('supplier.deleted', { name: name });
      return { ok: true };
    }
  };

  var payments = {
    all: function () { return readArray(KEYS.payments); },
    add: function (p) {
      var list = readArray(KEYS.payments);
      list.unshift(p);
      write(KEYS.payments, list);
      return p;
    },
    forParty: function (type, key) {
      return payments.all().filter(function (p) { return p.partyType === type && (p.partyKey === key || p.partyId === key); });
    }
  };

  /* ------------------------------------------------------------------ *
   * Audit trail
   * ------------------------------------------------------------------ */
  var audit = {
    log: function (action, meta) {
      var list = readArray(KEYS.audit);
      list.unshift({ id: uid('aud'), at: new Date().toISOString(), action: action, meta: meta || {} });
      write(KEYS.audit, list.slice(0, 600));
    },
    list: function (limit) { return readArray(KEYS.audit).slice(0, limit || 200); }
  };

  /* ------------------------------------------------------------------ *
   * Holds (parked bills)
   * ------------------------------------------------------------------ */
  var holds = {
    all: function () { return readArray(KEYS.holds); },
    save: function (hold) {
      var list = readArray(KEYS.holds).filter(function (h) { return h.id !== hold.id; });
      list.unshift(hold);
      write(KEYS.holds, list);
      return hold;
    },
    remove: function (id) {
      write(KEYS.holds, readArray(KEYS.holds).filter(function (h) { return h.id !== id; }));
    }
  };

  /* ------------------------------------------------------------------ *
   * Seeding + migrations
   * ------------------------------------------------------------------ */
  function seed() {
    var cfg = settings.get();
    if (!read(KEYS.settings, null)) write(KEYS.settings, cfg);
    // Suppliers that already appear on stock batches.
    var stored = readArray(KEYS.suppliers);
    var have = {};
    stored.forEach(function (s) { have[K.normKey(s.name)] = true; });
    stock.all().forEach(function (b) {
      if (b.supplier && !have[K.normKey(b.supplier)]) {
        stored.push({ id: uid('sup'), key: K.normKey(b.supplier), name: b.supplier, phone: '', contact: '', terms: '', createdAt: new Date().toISOString() });
        have[K.normKey(b.supplier)] = true;
      }
    });
    if (stored.length !== readArray(KEYS.suppliers).length) write(KEYS.suppliers, stored);
  }

  function backupExport() {
    var data = { app: 'Kind PMS', version: 2, exportedAt: new Date().toISOString(), keys: {} };
    Object.keys(KEYS).forEach(function (name) {
      var key = KEYS[name];
      data.keys[key] = read(key, null);
    });
    return data;
  }
  function backupRestore(payload) {
    if (!payload || !payload.keys) throw new Error('Not a Kind PMS backup');
    Object.keys(payload.keys).forEach(function (key) {
      if (Object.keys(KEYS).some(function (n) { return KEYS[n] === key; })) {
        if (payload.keys[key] === null) root.localStorage.removeItem(key);
        else root.localStorage.setItem(key, JSON.stringify(payload.keys[key]));
      }
    });
    invalidate();
    bus.emit('changed', { key: 'restore' });
  }

  PMS.data = {
    KEYS: KEYS,
    SETTINGS: DEFAULT_SETTINGS,
    bus: bus,
    read: read,
    write: write,
    uid: uid,
    round2: round2,
    money: money,
    today: today,
    invalidate: invalidate,
    seed: seed,
    settings: settings,
    catalog: catalog,
    stock: stock,
    customers: customers,
    idTime: idTime,
    isoDay: isoDay,
    suppliers: suppliers,
    directory: directory,
    payments: payments,
    holds: holds,
    audit: audit,
    loadSales: loadSales,
    saleDue: saleDue,
    customerKey: customerKey,
    backup: { export: backupExport, import: backupRestore }
  };
  PMS.bus = bus;

  try { seed(); } catch (e) { console.warn('[PMS] seed failed', e); }

  root.addEventListener('storage', function (e) {
    if (!e.key) return;
    if (Object.keys(KEYS).some(function (n) { return KEYS[n] === e.key; })) {
      invalidate();
      bus.emit('changed', { key: e.key });
    }
  });
})(window);
