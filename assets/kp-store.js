/*!
 * Kind Pharmacy — persistence + sync layer for the expiry workflow.
 *
 * Reads the SAME localStorage keys the existing trackers write, so the
 * Expired Medicines page always reflects real inventory. All writes go
 * through the original record shape (extra fields are harmless) and mirror
 * to the Apps Script backend on a best-effort basis.
 */
(function (root) {
  'use strict';
  if (root.KPStore) return;

  var K = root.KPCore;

  var KEYS = {
    newStock: 'newStockTrackerData',
    expiry: 'medicineTrackerData',
    newStockLedger: 'newStockLedger',
    expiryLedger: 'medicineStockLedger',
    settings: 'kpExpirySettings_v1',
    returns: 'kpReturns_v1',
    audit: 'kpExpiryAudit_v1'
  };

  var SOURCE_META = {
    newStock: { label: 'New Stock tracker', tracker: KEYS.newStock, ledger: KEYS.newStockLedger, cloudTable: 'NewStockTracker' },
    expiry: { label: 'Expiry tracker', tracker: KEYS.expiry, ledger: KEYS.expiryLedger, cloudTable: 'MedicineTracker' }
  };

  var DEFAULT_SETTINGS = {
    warningDays: 90,
    horizonDays: 365,
    dayFirst: true,
    defaultPolicy: {
      windowDays: 90,
      allowExpired: false,
      expiredGraceDays: 0,
      maxPct: 100,
      creditPct: 100,
      restockFeePct: 0,
      minQty: 1,
      notes: ''
    },
    companies: {},
    suppliers: {}
  };

  /* ---------------------------------------------------------------- *
   * Storage primitives
   * ---------------------------------------------------------------- */
  function readJSON(key, fallback) {
    try {
      var raw = root.localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (e) {
      console.warn('[KPStore] could not read', key, e);
      return fallback;
    }
  }
  function writeJSON(key, value) {
    try {
      root.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      console.error('[KPStore] could not write', key, e);
      return false;
    }
  }
  function uid(prefix) {
    return (prefix || 'r') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  /* ---------------------------------------------------------------- *
   * Settings
   * ---------------------------------------------------------------- */
  function mergeDeep(base, patch) {
    var out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    if (!patch || typeof patch !== 'object') return out;
    Object.keys(patch).forEach(function (k) {
      var v = patch[k];
      if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = mergeDeep(base && base[k] ? base[k] : {}, v);
      else if (v !== undefined) out[k] = v;
    });
    return out;
  }
  function getSettings() {
    var stored = readJSON(KEYS.settings, null) || {};
    var s = mergeDeep(DEFAULT_SETTINGS, stored);
    s.warningDays = K.clamp(K.num(s.warningDays, 90), 1, 730);
    s.horizonDays = K.clamp(K.num(s.horizonDays, 365), s.warningDays, 1095);
    s.dayFirst = s.dayFirst !== false;
    s.defaultPolicy = K.normalizePolicy(s.defaultPolicy);
    return s;
  }
  function saveSettings(patch) {
    var s = mergeDeep(getSettings(), patch || {});
    s.defaultPolicy = K.normalizePolicy(s.defaultPolicy);
    writeJSON(KEYS.settings, s);
    notify('settings');
    return s;
  }
  function policyBundle(settings) {
    var s = settings || getSettings();
    return { defaultValue: s.defaultPolicy, companies: s.companies || {}, suppliers: s.suppliers || {} };
  }
  function savePolicy(scope, name, policy) {
    var s = getSettings();
    if (scope === 'default') s.defaultPolicy = K.normalizePolicy(policy);
    else if (scope === 'company') {
      s.companies = s.companies || {};
      if (name) s.companies[name] = K.normalizePolicy(policy); else delete s.companies[name];
    } else if (scope === 'supplier') {
      s.suppliers = s.suppliers || {};
      if (name) s.suppliers[name] = K.normalizePolicy(policy); else delete s.suppliers[name];
    }
    return saveSettings(s);
  }
  function removePolicy(scope, name) {
    var s = getSettings();
    if (scope === 'company' && name) { delete s.companies[name]; s.companies = s.companies || {}; }
    if (scope === 'supplier' && name) { delete s.suppliers[name]; s.suppliers = s.suppliers || {}; }
    return saveSettings(s);
  }

  /* ---------------------------------------------------------------- *
   * Inventory sources
   * ---------------------------------------------------------------- */
  function readSource(sourceId) {
    var meta = SOURCE_META[sourceId];
    if (!meta) return [];
    var arr = readJSON(meta.tracker, []);
    if (!Array.isArray(arr)) return [];
    return arr;
  }

  function normalizeAll(sourceId, arr) {
    var out = [];
    arr.forEach(function (raw) {
      if (!raw || typeof raw !== 'object') return;
      var rec = K.normalizeRecord({
        id: raw.id,
        name: raw.name,
        brand: raw.brand,
        company: raw.company || raw.manufacturer,
        supplier: raw.supplier,
        batch: raw.batch,
        quantity: raw.quantity,
        unitCost: raw.rate != null ? raw.rate : raw.unitCost,
        retail: raw.retail,
        packing: raw.packing || raw.conversionUnit,
        reorderLevel: raw.reorderLevel,
        expiry: raw.expiryDate || raw.expiry
      }, sourceId);
      if (!rec.name) return;
      rec.sourceId = raw.id;
      rec.addedAt = raw.lastAddedAt || raw.createdAt || '';   // when stock was last added (may be empty for old rows)
      rec.invoiceDate = raw.invoiceDate || '';                  // supplier invoice / purchase date of this batch
      rec.ownRetail = K.num(raw.unitRetail, 0);                  // this batch's own selling price per unit (0 = use the catalog price)
      rec.tracker = metaOf(sourceId);
      out.push(rec);
    });
    return out;
  }
  function metaOf(sourceId) { return SOURCE_META[sourceId] || null; }

  /**
   * Load records from one tracker or from both, de-duplicated.
   * @param {{source?:'all'|'newStock'|'expiry'}} opts
   */
  function loadRecords(opts) {
    opts = opts || {};
    var source = opts.source || 'all';
    var records = [];
    var counts = { newStock: 0, expiry: 0 };
    var rawArrays = {};
    Object.keys(SOURCE_META).forEach(function (id) {
      if (source !== 'all' && source !== id) return;
      var raw = readSource(id);
      rawArrays[id] = raw;
      var norm = normalizeAll(id, raw);
      counts[id] = norm.length;
      records = records.concat(norm);
    });
    if (source === 'all') records = K.mergeSources(records);
    return { records: records, counts: counts, raw: rawArrays };
  }

  /* ---------------------------------------------------------------- *
   * Returns register
   * ---------------------------------------------------------------- */
  function loadReturns() {
    var arr = readJSON(KEYS.returns, []);
    return Array.isArray(arr) ? arr : [];
  }
  function saveReturns(list) {
    writeJSON(KEYS.returns, list);
    notify('returns');
    return list;
  }
  function addReturn(entry) {
    var list = loadReturns();
    var now = new Date().toISOString();
    var row = {
      id: entry.id || uid('ret'),
      kind: entry.kind || 'return',
      date: entry.date || K.todayISO(),
      company: entry.company || '',
      supplier: entry.supplier || '',
      name: entry.name || '',
      batch: entry.batch || '',
      expiry: entry.expiry || '',
      quantity: K.num(entry.quantity, 0),
      unitCost: K.num(entry.unitCost, 0),
      value: K.num(entry.value, 0),
      status: entry.status || 'pending',
      reference: entry.reference || '',
      note: entry.note || '',
      createdAt: now,
      updatedAt: now,
      sourceTracker: entry.sourceTracker || '',
      sourceId: entry.sourceId != null ? entry.sourceId : '',
      stockAdjusted: !!entry.stockAdjusted,
      policy: entry.policy || null
    };
    list.unshift(row);
    saveReturns(list);
    logAudit(row.kind === 'writeoff' ? 'writeoff' : 'return', {
      name: row.name, batch: row.batch, qty: row.quantity, value: row.value, company: row.company
    });
    pushReturnToCloud(row);
    return row;
  }
  function updateReturn(id, patch) {
    var list = loadReturns();
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) { idx = i; break; }
    if (idx === -1) return null;
    var row = list[idx];
    Object.keys(patch || {}).forEach(function (k) { if (k !== 'id' && k !== 'createdAt') row[k] = patch[k]; });
    row.updatedAt = new Date().toISOString();
    saveReturns(list);
    pushReturnToCloud(row);
    return row;
  }
  function deleteReturn(id) {
    var list = loadReturns();
    var next = list.filter(function (r) { return String(r.id) !== String(id); });
    if (next.length === list.length) return false;
    saveReturns(next);
    logAudit('return-deleted', { id: id });
    if (root.KPSync) root.KPSync.deleteTableItem('ExpiryReturns', id).catch(function () {});
    return true;
  }
  function returnsSummary(list) {
    list = list || loadReturns();
    var s = {
      count: list.length, pending: 0, pendingValue: 0, accepted: 0, acceptedValue: 0,
      creditedValue: 0, writtenOff: 0, writtenOffValue: 0, thisMonth: 0, thisMonthValue: 0
    };
    var month = K.todayISO().slice(0, 7);
    list.forEach(function (r) {
      var v = K.num(r.value, 0);
      if (r.kind === 'writeoff' || r.status === 'written-off') { s.writtenOff++; s.writtenOffValue += v; }
      else {
        if (r.status === 'pending' || r.status === 'sent') { s.pending++; s.pendingValue += v; }
        if (r.status === 'accepted' || r.status === 'credited') { s.accepted++; s.acceptedValue += v; }
        if (r.status === 'credited') s.creditedValue += v;
      }
      if (String(r.date || '').slice(0, 7) === month) { s.thisMonth++; s.thisMonthValue += v; }
    });
    return s;
  }

  /* ---------------------------------------------------------------- *
   * Stock adjustments.
   *
   * A batch is often present in BOTH trackers (the same shelf recorded
   * twice). Applying a movement to only one copy would leave the merged
   * view unchanged, so the delta is applied to every copy of the batch and
   * both ledgers receive the movement. Negative stock is clamped to zero.
   * ---------------------------------------------------------------- */
  function adjustStock(record, deltaQty, reason, note) {
    var copies = [];
    var primarySource = record.primarySource || record.source;
    var primaryId = record.primaryId != null ? record.primaryId : record.sourceId;
    copies.push({ source: primarySource, id: primaryId });
    (record.altSources || []).forEach(function (alt) {
      if (alt && alt.source) copies.push({ source: alt.source, id: alt.id });
    });
    // de-duplicate source/id pairs
    var seen = {};
    copies = copies.filter(function (c) {
      var k = c.source + '|' + c.id;
      if (seen[k]) return false;
      seen[k] = true;
      return true;
    });

    var updated = [], missed = [];
    copies.forEach(function (copy) {
      var meta = metaOf(copy.source);
      if (!meta) return;
      var arr = readSource(copy.source);
      var idx = -1;
      for (var i = 0; i < arr.length; i++) {
        if (String(arr[i].id) === String(copy.id)) { idx = i; break; }
      }
      if (idx === -1) {
        for (var j = 0; j < arr.length; j++) {
          if (K.norm(arr[j].name) === K.norm(record.name) &&
            K.norm(arr[j].batch) === K.norm(record.batch) &&
            K.norm(arr[j].expiryDate || arr[j].expiry) === K.norm(record.expiry || '')) { idx = j; break; }
        }
      }
      if (idx === -1) { missed.push(meta.label); return; }

      var raw = arr[idx];
      var before = K.num(raw.quantity, 0);
      var after = Math.max(0, before + deltaQty); // never write negative stock
      raw.quantity = after;
      if (raw.rate != null) raw.totalCost = after * K.num(raw.rate, 0);
      else if (raw.unitCost != null) raw.totalCost = after * K.num(raw.unitCost, 0);
      delete raw.status; // let the tracker recompute its label
      writeJSON(meta.tracker, arr);
      appendLedger(meta, raw, deltaQty >= 0 ? 'in' : 'out', Math.abs(deltaQty), reason, note, after);
      syncRow(meta.cloudTable, raw);
      updated.push({ source: copy.source, label: meta.label, before: before, after: after });
    });

    if (!updated.length) {
      return { ok: false, message: 'This batch is no longer in the stock trackers. Refresh and try again.' };
    }
    notify('inventory');
    return {
      ok: true,
      updated: updated,
      message: updated.map(function (u) { return u.label + ': ' + u.before + ' → ' + u.after; }).join(' · ')
    };
  }


  /**
   * Edit the details of a stock line: name, brand, company, supplier, batch,
   * expiry, quantity, purchase price, retail price, packing, reorder level.
   *  - every tracker copy of the batch is updated (they are alternative copies
   *    of the same shelf, so they must stay identical),
   *  - a quantity change is written to the stock ledger as "Manual edit",
   *  - the changed rows are pushed to Google Sheets.
   * `patch` only needs the fields that changed; anything omitted is kept.
   */
  function updateRecord(record, patch) {
    patch = patch || {};
    function has(k) { return Object.prototype.hasOwnProperty.call(patch, k); }

    var name = String(has('name') ? patch.name : record.name).trim();
    if (!name) return { ok: false, message: 'Medicine name is required.' };
    var expiry = has('expiry') ? (patch.expiry ? K.parseExpiry(patch.expiry) : null) : (record.expiry || null);
    if (has('expiry') && patch.expiry && !expiry) return { ok: false, message: 'The expiry date is not valid.' };
    var qty = has('quantity') ? K.num(patch.quantity, NaN) : K.num(record.quantity, 0);
    if (!isFinite(qty) || qty < 0) return { ok: false, message: 'Quantity must be zero or more.' };
    var cost = has('unitCost') ? K.num(patch.unitCost, NaN) : K.num(record.unitCost, 0);
    if (!isFinite(cost) || cost < 0) return { ok: false, message: 'Purchase price must be zero or more.' };
    var batch = String(has('batch') ? patch.batch : record.batch).trim();

    // Refuse to silently merge two different stock lines into one.
    var newKey = K.recordKey({ name: name, batch: batch, expiry: expiry || '' });
    if (newKey !== record.key) {
      var clash = loadRecords({ source: 'all' }).records.filter(function (r) { return r.key === newKey; })[0];
      if (clash) return { ok: false, message: 'A batch with this medicine name, batch number and expiry date already exists. Change one of them, or edit that batch instead.' };
    }

    var copies = [];
    copies.push({ source: record.primarySource || record.source, id: record.primaryId != null ? record.primaryId : record.sourceId });
    (record.altSources || []).forEach(function (alt) { if (alt && alt.source) copies.push({ source: alt.source, id: alt.id }); });
    var seen = {};
    copies = copies.filter(function (c) { var k = c.source + '|' + c.id; if (seen[k]) return false; seen[k] = true; return true; });

    // set the field under whichever name this tracker row already uses
    function put(raw, keys, value) {
      for (var i = 0; i < keys.length; i++) { if (Object.prototype.hasOwnProperty.call(raw, keys[i])) { raw[keys[i]] = value; return; } }
      raw[keys[0]] = value;
    }

    var updated = [];
    copies.forEach(function (copy) {
      var meta = metaOf(copy.source);
      if (!meta) return;
      var arr = readSource(copy.source);
      var idx = -1;
      for (var i = 0; i < arr.length; i++) { if (String(arr[i].id) === String(copy.id)) { idx = i; break; } }
      if (idx === -1) {
        for (var j = 0; j < arr.length; j++) {
          if (K.norm(arr[j].name) === K.norm(record.name) && K.norm(arr[j].batch) === K.norm(record.batch) &&
            K.norm(K.parseExpiry(arr[j].expiryDate || arr[j].expiry) || '') === K.norm(record.expiry || '')) { idx = j; break; }
        }
      }
      if (idx === -1) return;

      var raw = arr[idx];
      var before = K.num(raw.quantity, 0);
      raw.name = name;
      raw.batch = batch;
      put(raw, ['expiryDate', 'expiry'], expiry);
      if (has('brand')) { if (patch.brand || 'brand' in raw) raw.brand = String(patch.brand || '').trim(); }
      if (has('company')) put(raw, ['manufacturer', 'company'], String(patch.company || '').trim());
      if (has('supplier')) raw.supplier = String(patch.supplier || '').trim();
      if (has('retail')) put(raw, ['retail'], K.num(patch.retail, 0));
      if (has('packing')) put(raw, ['packing', 'conversionUnit'], String(patch.packing || '').trim());
      if (has('reorderLevel')) raw.reorderLevel = patch.reorderLevel === '' || patch.reorderLevel == null ? raw.reorderLevel : K.num(patch.reorderLevel, 0);
      raw.quantity = qty;
      put(raw, ['rate', 'unitCost'], cost);
      raw.totalCost = qty * cost;
      if ('daysRemaining' in raw && expiry) raw.daysRemaining = K.classify(expiry, K.todayISO(), {}).days;
      delete raw.status; // the tracker pages recompute their label
      writeJSON(meta.tracker, arr);
      var delta = qty - before;
      if (delta !== 0) appendLedger(meta, raw, delta > 0 ? 'in' : 'out', Math.abs(delta), 'Manual edit', 'Edited on the Expired Medicines page', qty);
      syncRow(meta.cloudTable, raw);
      updated.push({ source: copy.source, label: meta.label, before: before, after: qty });
    });

    if (!updated.length) return { ok: false, message: 'This batch is no longer in the stock trackers. Refresh and try again.' };
    logAudit('stock.edited', { name: name, batch: batch, from: { name: record.name, batch: record.batch, expiry: record.expiry }, copies: updated.length });
    notify('inventory');
    return { ok: true, updated: updated, copies: updated.length };
  }

  function appendLedger(meta, raw, direction, qty, reason, note, newBalance) {
    var ledger = readJSON(meta.ledger, []);
    if (!Array.isArray(ledger)) ledger = [];
    ledger.unshift({
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      date: new Date().toISOString(),
      medicineId: raw.id,
      medicineName: raw.name,
      direction: direction,
      qty: qty,
      reason: reason || 'Expiry return',
      note: note || '',
      newBalance: newBalance
    });
    writeJSON(meta.ledger, ledger.slice(0, 5000));
    if (root.KPSync) root.KPSync.upsertTableItems(meta.ledger === KEYS.newStockLedger ? 'NewStockLedger' : 'MedicineStockLedger', ledger.slice(0, 50)).catch(function () {});
  }

  /* ---------------------------------------------------------------- *
   * Import — writes new/updated rows into the chosen tracker.
   * ---------------------------------------------------------------- */
  function importRecords(plan, opts) {
    opts = opts || {};
    var target = opts.target || 'newStock';
    var meta = metaOf(target);
    if (!meta) return { ok: false, message: 'Unknown import target' };
    var arr = readSource(target);
    var created = 0, updated = 0;

    function makeRow(rec) {
      var row = {
        id: Date.now() + Math.floor(Math.random() * 100000),
        name: rec.name,
        manufacturer: rec.company || '',
        supplier: rec.supplier || '',
        batch: rec.batch || '',
        quantity: K.num(rec.quantity, 0),
        expiryDate: rec.expiry || null,
        rate: K.num(rec.unitCost, 0),
        reorderLevel: rec.reorderLevel != null ? K.num(rec.reorderLevel, 10) : 10,
        totalCost: K.num(rec.quantity, 0) * K.num(rec.unitCost, 0),
        status: '',
        daysRemaining: 0,
        notificationStatus: ''
      };
      if (rec.brand) row.brand = rec.brand;
      if (rec.packing) row.packing = rec.packing;
      return row;
    }

    (plan.create || []).forEach(function (rec) {
      var row = makeRow(rec);
      arr.push(row);
      created++;
      appendLedger(meta, row, 'in', row.quantity, 'Import (' + (opts.fileName || 'file') + ')', '', row.quantity);
    });

    (plan.update || []).forEach(function (rec) {
      var idx = -1;
      for (var i = 0; i < arr.length; i++) if (String(arr[i].id) === String(rec.existingId)) { idx = i; break; }
      if (idx === -1) return;
      var before = K.num(arr[idx].quantity, 0);
      var row = arr[idx];
      row.quantity = K.num(rec.quantity, 0);
      row.rate = K.num(rec.unitCost, 0);
      row.totalCost = row.quantity * row.rate;
      if (rec.expiry) row.expiryDate = rec.expiry;
      if (rec.supplier) row.supplier = rec.supplier;
      if (rec.company) row.manufacturer = rec.company;
      if (rec.brand) row.brand = rec.brand;
      updated++;
      var delta = row.quantity - before;
      if (delta !== 0) appendLedger(meta, row, delta > 0 ? 'in' : 'out', Math.abs(delta), 'Import update (' + (opts.fileName || 'file') + ')', '', row.quantity);
    });

    writeJSON(meta.tracker, arr);

    // Keep the parallel copy of the same batch in step, otherwise the merged
    // view would keep showing the other tracker's older quantity.
    function syncCopy(rec, quantity, cost) {
      var otherId = target === 'newStock' ? 'expiry' : 'newStock';
      var otherMeta = metaOf(otherId);
      if (!otherMeta) return;
      var otherArr = readSource(otherId);
      var expiry = rec.expiry || '';
      var idx = -1;
      for (var i = 0; i < otherArr.length; i++) {
        var row = otherArr[i];
        if (K.norm(row.name) === K.norm(rec.name) && K.norm(row.batch) === K.norm(rec.batch) &&
          K.norm(K.parseExpiry(row.expiryDate || row.expiry) || '') === K.norm(expiry)) { idx = i; break; }
      }
      if (idx === -1) return;
      otherArr[idx].quantity = quantity;
      otherArr[idx].rate = cost;
      otherArr[idx].totalCost = quantity * cost;
      writeJSON(otherMeta.tracker, otherArr);
      syncRow(otherMeta.cloudTable, otherArr[idx]);
    }

    (plan.create || []).forEach(function (rec) {
      syncCopy(rec, K.num(rec.quantity, 0), K.num(rec.unitCost, 0));
    });
    (plan.update || []).forEach(function (rec) {
      syncCopy(rec, K.num(rec.quantity, 0), K.num(rec.unitCost, 0));
    });

    if (root.KPSync) {
      var changedRows = (plan.create || []).map(function (c) {
        return arr.filter(function (r) { return K.norm(r.name) === K.norm(c.name) && K.norm(r.batch) === K.norm(c.batch); })[0];
      }).filter(Boolean).concat((plan.update || []).map(function (c) {
        return arr.filter(function (r) { return String(r.id) === String(c.existingId); })[0];
      }).filter(Boolean));
      root.KPSync.upsertTableItems(meta.cloudTable, changedRows).catch(function () {});
    }
    logAudit('import', { file: opts.fileName || '', created: created, updated: updated, target: target });
    notify('inventory');
    return { ok: true, created: created, updated: updated, total: arr.length };
  }

  /* ---------------------------------------------------------------- *
   * Audit log
   * ---------------------------------------------------------------- */
  function logAudit(action, meta) {
    var list = readJSON(KEYS.audit, []);
    if (!Array.isArray(list)) list = [];
    list.unshift({ id: uid('aud'), at: new Date().toISOString(), action: action, meta: meta || {} });
    writeJSON(KEYS.audit, list.slice(0, 400));
  }
  function loadAudit() {
    var list = readJSON(KEYS.audit, []);
    return Array.isArray(list) ? list : [];
  }

  /* ---------------------------------------------------------------- *
   * Cloud sync (best effort, never blocks the UI)
   * ---------------------------------------------------------------- */
  var KPCloudURL = function () {
    try {
      if (typeof KP_CLOUD_URL !== 'undefined' && KP_CLOUD_URL) return KP_CLOUD_URL;
    } catch (e) { /* not defined */ }
    return root.KP_CLOUD_URL || '';
  };

  function cloudGet(action, params) {
    var base = KPCloudURL();
    if (!base) return Promise.resolve(null);
    var qs = new URLSearchParams(Object.assign({ action: action }, params || {})).toString();
    return fetch(base + '?' + qs, { cache: 'no-store' }).then(function (r) { return r.json(); });
  }
  function cloudPost(body) {
    var base = KPCloudURL();
    if (!base) return Promise.resolve(null);
    return fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); });
  }
  var KPSync = {
    available: function () { return !!KPCloudURL(); },
    getTable: function (name) { return cloudGet('table', { name: name }).then(function (r) { return r && r.ok ? r.items : null; }); },
    upsertTableItems: function (name, items) {
      if (!items || !items.length) return Promise.resolve(null);
      return cloudPost({ action: 'upsertTableItems', name: name, items: items });
    },
    deleteTableItem: function (name, id) {
      return cloudPost({ action: 'deleteTableItem', name: name, id: id });
    },
    saveTable: function (name, items) { return cloudPost({ action: 'saveTable', name: name, items: items }); }
  };

  function pushReturnToCloud(row) {
    KPSync.upsertTableItems('ExpiryReturns', [row]).catch(function () { /* offline is fine */ });
  }
  function syncRow(table, row) {
    KPSync.upsertTableItems(table, [row]).catch(function () {});
  }
  /** Merge returns recorded on other devices (last-writer-wins by updatedAt). */
  function pullReturnsFromCloud() {
    if (!KPSync.available()) return Promise.resolve(loadReturns());
    return KPSync.getTable('ExpiryReturns').then(function (remote) {
      if (!remote || !remote.length) return loadReturns();
      var local = loadReturns();
      var byId = {};
      local.forEach(function (r) { byId[r.id] = r; });
      var changed = false;
      remote.forEach(function (r) {
        if (!r || !r.id) return;
        var cur = byId[r.id];
        if (!cur || String(r.updatedAt || '') > String(cur.updatedAt || '')) { byId[r.id] = r; changed = true; }
      });
      if (!changed) return local;
      var merged = Object.keys(byId).map(function (k) { return byId[k]; })
        .sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')); });
      writeJSON(KEYS.returns, merged);
      return merged;
    }).catch(function () { return loadReturns(); });
  }

  /* ---------------------------------------------------------------- *
   * Change notifications
   * ---------------------------------------------------------------- */
  function notify(scope) {
    try {
      root.dispatchEvent(new CustomEvent('kp:data-changed', { detail: { scope: scope } }));
    } catch (e) { /* very old browser */ }
  }

  /* ---------------------------------------------------------------- *
   * Backup
   * ---------------------------------------------------------------- */
  function exportBackup() {
    return {
      app: 'Kind Pharmacy',
      kind: 'expiry-workspace',
      exportedAt: new Date().toISOString(),
      settings: getSettings(),
      returns: loadReturns(),
      trackers: {
        newStock: readSource('newStock'),
        expiry: readSource('expiry')
      },
      audit: loadAudit().slice(0, 100)
    };
  }

  root.KPStore = {
    KEYS: KEYS,
    SOURCE_META: SOURCE_META,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    readJSON: readJSON,
    writeJSON: writeJSON,
    uid: uid,
    getSettings: getSettings,
    saveSettings: saveSettings,
    savePolicy: savePolicy,
    removePolicy: removePolicy,
    policyBundle: policyBundle,
    loadRecords: loadRecords,
    readSource: readSource,
    loadReturns: loadReturns,
    saveReturns: saveReturns,
    addReturn: addReturn,
    updateReturn: updateReturn,
    deleteReturn: deleteReturn,
    returnsSummary: returnsSummary,
    adjustStock: adjustStock,
    updateRecord: updateRecord,
    importRecords: importRecords,
    logAudit: logAudit,
    loadAudit: loadAudit,
    pullReturnsFromCloud: pullReturnsFromCloud,
    exportBackup: exportBackup,
    notify: notify
  };
  root.KPSync = KPSync;
})(typeof window !== 'undefined' ? window : globalThis);
