/*!
 * Kind PMS — cloud sync (Google Sheets through the Apps Script backend).
 *
 * WHY THIS FILE EXISTS
 *   data.js / commerce.js only ever wrote to localStorage, so catalog, sales,
 *   purchases, customers, suppliers, payments and stock batches never left the
 *   browser. This module mirrors every one of those lists to Google Sheets and
 *   pulls them back, so a second device (or a cleared browser) gets the data.
 *
 * HOW IT WORKS (per list, keyed by each record's `id`)
 *   - It remembers a "snapshot" of what was last in sync (id -> content hash).
 *   - PUSH: records whose hash differs from the snapshot are upserted, ids that
 *     vanished locally are deleted in the sheet. Only the difference is sent.
 *   - PULL: a 3-way merge of local / cloud / snapshot, so that
 *       * a record added elsewhere appears here,
 *       * a record deleted elsewhere disappears here (if not edited here),
 *       * a record edited on one side only takes that edit,
 *       * a record edited on BOTH sides keeps the local version (it is then pushed).
 *   - Failures never lose data: the snapshot only advances after the sheet
 *     confirmed the write, so anything unconfirmed is simply retried.
 *
 * SAFETY NETS
 *   - If the sheet had to be re-created (it went missing), local data is kept and
 *     re-uploaded instead of being treated as "deleted elsewhere".
 *   - If the cloud suddenly "lacks" more than half of the records we had synced
 *     (and more than 20), we treat it as a cloud problem and re-upload instead of
 *     deleting locally.
 *   - A push that would delete more than half of a list in the sheet is held
 *     back until the user confirms (click the sync chip), unless the delete
 *     came from an explicit, confirmed action (PMS.cloud.allowDeletes()).
 */
(function (root) {
  'use strict';
  var PMS = root.PMS, D = PMS && PMS.data, K = root.KPCore;
  if (!D || PMS.cloud) return;

  // Kill switch for troubleshooting: open index.html?nosync=1 (or run
  // localStorage.setItem('kpCloudOff','1')) and Google Sheets sync is skipped.
  var off = false;
  try { off = /[?&]nosync=1/.test(root.location.search) || root.localStorage.getItem('kpCloudOff') === '1'; } catch (e) { /* ignore */ }
  if (off) {
    PMS.cloud = {
      available: function () { return false; }, syncNow: function () { return Promise.resolve(); },
      allowDeletes: function () {}, status: function () { return { syncing: 0, error: '', pending: 0, held: 0, lastOk: null }; },
      getKV: function () { return Promise.reject(new Error('sync is off')); }, setKV: function () { return Promise.reject(new Error('sync is off')); },
      upsertItems: function () { return Promise.resolve(null); },
      flush: function () { return Promise.resolve(); }, refresh: function () { return Promise.resolve(false); }
    };
    var chipOff = root.document && root.document.getElementById('syncChip');
    if (chipOff) chipOff.textContent = 'Sync off';
    return;
  }

  try {

  /* ---------------------------------------------------------------- *
   * What gets synced
   * ---------------------------------------------------------------- */
  var TRACKER_VOLATILE = ['status', 'daysRemaining', 'notificationStatus', 'totalCost']; // recomputed by the tracker pages every day
  var TABLES = [
    { name: 'PMS_Catalog',    key: D.KEYS.catalog,     ensureIds: true },
    { name: 'PMS_Sales',      key: D.KEYS.sales },
    { name: 'PMS_SaleReturns', key: D.KEYS.saleReturns, fallbackId: true },
    { name: 'PMS_Purchases',  key: D.KEYS.purchases },
    { name: 'PMS_Customers',  key: D.KEYS.customers },
    { name: 'PMS_Suppliers',  key: D.KEYS.suppliers },
    { name: 'PMS_Payments',   key: D.KEYS.payments },
    // Same sheet names the expiry pages already use, so both stay compatible.
    { name: 'NewStockTracker', key: 'newStockTrackerData', volatile: TRACKER_VOLATILE, tracker: true },
    { name: 'MedicineTracker', key: 'medicineTrackerData', volatile: TRACKER_VOLATILE, tracker: true }
  ];
  var KVS = [
    { name: 'settings', key: D.KEYS.settings, kv: true },
    { name: 'holds',    key: D.KEYS.holds,    kv: true }
  ];
  var ALL = TABLES.concat(KVS);

  /* ---------------------------------------------------------------- *
   * Small helpers
   * ---------------------------------------------------------------- */
  function base() { return root.KP_CLOUD_URL || ''; }
  function ls(fn, fallback) { try { return fn(); } catch (e) { return fallback; } }

  function stable(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
  }
  function hash(str) { // cyrb53 — 53-bit, plenty to detect edits
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }
  function sig(cfg, item) {
    if (cfg.volatile) {
      var copy = Object.assign({}, item);
      cfg.volatile.forEach(function (k) { delete copy[k]; });
      item = copy;
    }
    return hash(stable(item));
  }
  function idOf(cfg, item) {
    if (!item || typeof item !== 'object') return null;
    if (item.id !== undefined && item.id !== null && item.id !== '') return String(item.id);
    if (cfg.fallbackId) return 'h_' + hash(stable(item));
    return null;
  }
  function chunk(list, n) {
    var out = [];
    for (var i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
    return out;
  }

  function readArr(cfg) {
    var v = D.read(cfg.key, []);
    return Array.isArray(v) ? v : [];
  }
  function saveRaw(key, value) {
    root.localStorage.setItem(key, JSON.stringify(value));
    D.invalidate();
  }
  function snapKey(cfg) { return 'kpCloudSnap_v1:' + cfg.name; }
  function loadSnap(cfg) { return ls(function () { return JSON.parse(root.localStorage.getItem(snapKey(cfg))) || {}; }, {}); }
  function saveSnap(cfg, snap) { ls(function () { root.localStorage.setItem(snapKey(cfg), JSON.stringify(snap)); }); }

  /** Catalog rows from older tools may have no id. Give each a stable one
   *  (derived from the name) so they can be synced and edited reliably. */
  function ensureCatalogIds(arr) {
    var used = {}, changed = false;
    arr.forEach(function (m) { if (m && m.id !== undefined && m.id !== null && m.id !== '') used[String(m.id)] = true; });
    arr.forEach(function (m) {
      if (!m || !m.name || (m.id !== undefined && m.id !== null && m.id !== '')) return;
      var b = 'med_' + hash(K.normKey(m.name)).slice(0, 8), id = b, n = 2;
      while (used[id]) id = b + '_' + (n++);
      used[id] = true; m.id = id; changed = true;
    });
    return changed;
  }

  /* ---------------------------------------------------------------- *
   * Network
   * ---------------------------------------------------------------- */
  function withTimeout(promiseFactory, ms) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, ms) : null;
    return promiseFactory(ctl ? ctl.signal : undefined).then(
      function (v) { if (timer) clearTimeout(timer); return v; },
      function (e) { if (timer) clearTimeout(timer); throw e; }
    );
  }
  function getJSON(action, params) {
    var qs = new URLSearchParams(Object.assign({ action: action }, params || {})).toString();
    return withTimeout(function (signal) {
      return fetch(base() + '?' + qs, { cache: 'no-store', signal: signal }).then(function (r) { return r.json(); });
    }, 60000).then(function (out) {
      if (!out || out.ok === false) throw new Error((out && out.error) || 'cloud read failed');
      return out;
    });
  }
  function postJSON(body) {
    return withTimeout(function (signal) {
      return fetch(base(), {
        method: 'POST', signal: signal,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body)
      }).then(function (r) { return r.json(); });
    }, 90000).then(function (out) {
      if (!out || out.ok === false) throw new Error((out && out.error) || 'cloud write failed');
      return out;
    });
  }

  /* ---------------------------------------------------------------- *
   * Status chip (the "Local-first" pill in the top bar)
   * ---------------------------------------------------------------- */
  var st = { syncing: 0, lastOk: null, error: '', retry: 0, lastPull: 0, bulkOkUntil: 0 };
  function pendingTotal() { return ALL.reduce(function (n, c) { return n + (c.pending || 0); }, 0); }
  function heldTotal() { return ALL.reduce(function (n, c) { return n + (c.held || 0); }, 0); }
  function chip(text, tone, title) {
    var el = root.document && root.document.getElementById('syncChip');
    if (!el) return;
    el.textContent = text;
    el.title = title || '';
    el.style.color = tone === 'bad' ? 'var(--danger, #b91c1c)' : tone === 'warn' ? 'var(--warning, #b45309)' : '';
    el.style.cursor = 'pointer';
  }
  function updateChip() {
    if (!base()) return chip('Local only', 'warn', 'No cloud URL configured — data is saved in this browser only.');
    if (heldTotal()) return chip('⚠ ' + heldTotal() + ' deletions held', 'warn', 'A large delete is waiting for your confirmation. Click to review.');
    if (st.syncing) return chip('Syncing…', '', 'Talking to Google Sheets');
    if (st.error) return chip('⚠ ' + (pendingTotal() || 'Sync') + ' pending', 'bad', 'Last error: ' + st.error + ' — will retry. Click to retry now.');
    if (pendingTotal()) return chip(pendingTotal() + ' to sync', 'warn', 'Waiting to upload');
    var t = st.lastOk ? st.lastOk.toTimeString().slice(0, 5) : '';
    chip(t ? 'Synced ' + t : 'Cloud ready', '', 'Everything is saved to Google Sheets. Click to sync now.');
  }

  /* ---------------------------------------------------------------- *
   * Serial queue — one request at a time (the Apps Script also locks)
   * ---------------------------------------------------------------- */
  var queue = Promise.resolve();
  function enqueue(fn) {
    var run = queue.then(function () {
      st.syncing++; updateChip();
      return fn();
    }).then(function (v) { st.syncing--; return v; }, function (e) { st.syncing--; throw e; });
    queue = run.catch(function () { /* keep the chain alive */ });
    return run;
  }

  /* ---------------------------------------------------------------- *
   * PUSH
   * ---------------------------------------------------------------- */
  function pushTable(cfg) {
    var arr = readArr(cfg);
    if (cfg.ensureIds && ensureCatalogIds(arr)) saveRaw(cfg.key, arr);
    var snap = loadSnap(cfg), cur = {}, ups = [];
    arr.forEach(function (it) {
      var id = idOf(cfg, it);
      if (id === null) return;
      var s = sig(cfg, it);
      cur[id] = s;
      if (snap[id] !== s) ups.push({ item: it, id: id });
    });
    var dels = Object.keys(snap).filter(function (id) { return !(id in cur); });

    // Safety: never mass-delete the sheet on our own initiative.
    var snapCount = Object.keys(snap).length;
    cfg.held = 0;
    if (dels.length > 20 && dels.length >= snapCount * 0.5 && Date.now() > st.bulkOkUntil) {
      cfg.held = dels.length;
      dels = [];
    }
    cfg.pending = ups.length + dels.length;
    if (!ups.length && !dels.length) return Promise.resolve(0);

    var chain = Promise.resolve();
    chunk(ups, 100).forEach(function (part) {
      chain = chain.then(function () {
        return postJSON({ action: 'upsertTableItems', name: cfg.name, items: part.map(function (p) { return p.item; }) });
      }).then(function () {
        part.forEach(function (p) { snap[p.id] = cur[p.id]; });
        saveSnap(cfg, snap);
        cfg.pending -= part.length; updateChip();
      });
    });
    chunk(dels, 200).forEach(function (part) {
      chain = chain.then(function () {
        return postJSON({ action: 'deleteTableItems', name: cfg.name, ids: part });
      }).then(function () {
        part.forEach(function (id) { delete snap[id]; });
        saveSnap(cfg, snap);
        cfg.pending -= part.length; updateChip();
      });
    });
    return chain.then(function () { return ups.length + dels.length; });
  }

  function kvName(cfg) { return 'pms_' + cfg.name; }
  function kvMetaKey(cfg) { return 'kpCloudKv_v1:' + cfg.name; }
  function loadKvMeta(cfg) { return ls(function () { return JSON.parse(root.localStorage.getItem(kvMetaKey(cfg))) || {}; }, {}); }
  function saveKvMeta(cfg, m) { ls(function () { root.localStorage.setItem(kvMetaKey(cfg), JSON.stringify(m)); }); }

  function pushKV(cfg) {
    var raw = ls(function () { return root.localStorage.getItem(cfg.key); }, null);
    if (raw === null) return Promise.resolve(0);
    var s = hash(raw), meta = loadKvMeta(cfg);
    if (meta.sig === s) { cfg.pending = 0; return Promise.resolve(0); }
    cfg.pending = 1;
    var at = new Date().toISOString();
    return postJSON({ action: 'setKV', key: kvName(cfg), value: JSON.stringify({ at: at, v: raw }) }).then(function () {
      saveKvMeta(cfg, { sig: s, at: at });
      cfg.pending = 0; updateChip();
      return 1;
    });
  }

  function pushOne(cfg) { return cfg.kv ? pushKV(cfg) : pushTable(cfg); }

  /* ---------------------------------------------------------------- *
   * PULL (3-way merge)
   * ---------------------------------------------------------------- */
  function mergeTable(cfg, remoteItems, fresh) {
    var local = readArr(cfg);
    if (cfg.ensureIds && ensureCatalogIds(local)) saveRaw(cfg.key, local);
    var snap = loadSnap(cfg), newSnap = Object.assign({}, snap);

    var R = {};
    remoteItems.forEach(function (it) { var id = idOf(cfg, it); if (id !== null) R[id] = it; });
    var L = {};
    local.forEach(function (it) { var id = idOf(cfg, it); if (id !== null) L[id] = { sig: sig(cfg, it) }; });

    var remoteIds = Object.keys(R), snapIds = Object.keys(snap);
    var adds = [], replaces = {}, removes = {};

    remoteIds.forEach(function (id) {
      var rs = sig(cfg, R[id]);
      if (!L[id]) {
        if (snap[id] === undefined) { adds.push(R[id]); newSnap[id] = rs; }   // new on another device
        // else: we deleted it here; the push below deletes it from the sheet
      } else if (L[id].sig === rs) {
        newSnap[id] = rs;                                                       // identical
      } else if (snap[id] === L[id].sig) {
        replaces[id] = R[id]; newSnap[id] = rs;                                 // changed elsewhere only
      }                                                                         // else: changed here (or both) -> local wins, pushed later
    });

    // Records we had synced before that the sheet no longer has.
    var staleLocal = Object.keys(L).filter(function (id) {
      return !(id in R) && snap[id] !== undefined && snap[id] === L[id].sig;
    });
    // An empty answer is normal after the last record was deleted, but NOT when the
    // sheet had to be created from scratch (it was deleted/renamed): then re-upload.
    var wipeGuard = !!fresh && snapIds.length > 0;
    var mass = staleLocal.length > 20 && staleLocal.length >= Object.keys(L).length * 0.5;
    if (wipeGuard) {
      snapIds.forEach(function (id) { delete newSnap[id]; });                  // forget -> everything re-uploads
      console.warn('[cloud] ' + cfg.name + ': the sheet was missing; keeping local data and re-uploading');
    } else if (mass) {
      staleLocal.forEach(function (id) { delete newSnap[id]; });
      console.warn('[cloud] ' + cfg.name + ': sheet is missing ' + staleLocal.length + ' records; keeping local data and re-uploading');
    } else {
      staleLocal.forEach(function (id) { removes[id] = true; delete newSnap[id]; });
    }

    var changed = false;
    if (adds.length || Object.keys(replaces).length || Object.keys(removes).length) {
      var out = [];
      local.forEach(function (it) {
        var id = idOf(cfg, it);
        if (id !== null && removes[id]) return;
        out.push(id !== null && replaces[id] ? replaces[id] : it);
      });
      adds.forEach(function (it) { out.push(it); });
      saveRaw(cfg.key, out);
      D.bus.emit('changed', { key: cfg.key, remote: true });
      changed = true;
    }
    saveSnap(cfg, newSnap);
    return changed;
  }

  function pullTable(cfg) {
    return getJSON('table', { name: cfg.name }).then(function (out) { return mergeTable(cfg, out.items || [], out.fresh); });
  }

  function pullKV(cfg) {
    return getJSON('kv', { key: kvName(cfg) }).then(function (out) {
      if (!out.value) return false;
      var p; try { p = JSON.parse(out.value); } catch (e) { return false; }
      if (!p || typeof p.v !== 'string') return false;
      var meta = loadKvMeta(cfg);
      var localRaw = ls(function () { return root.localStorage.getItem(cfg.key); }, null);
      var localSig = localRaw === null ? null : hash(localRaw);
      if (localSig === hash(p.v)) { saveKvMeta(cfg, { sig: localSig, at: p.at }); return false; }
      var localUntouched = !meta.sig || meta.sig === localSig;                  // never synced, or unchanged since last sync
      if (localUntouched && String(p.at || '') >= String(meta.at || '')) {
        root.localStorage.setItem(cfg.key, p.v);
        D.invalidate();
        saveKvMeta(cfg, { sig: hash(p.v), at: p.at });
        D.bus.emit('changed', { key: cfg.key, remote: true });
        return true;
      }
      return false;                                                             // local edit wins; pushed afterwards
    });
  }

  function pullOne(cfg) { return cfg.kv ? pullKV(cfg) : pullTable(cfg); }

  /* ---------------------------------------------------------------- *
   * Orchestration
   * ---------------------------------------------------------------- */
  var timers = {};
  function fail(err) {
    st.error = (err && err.message) || String(err);
    st.retry = Math.min(120000, (st.retry || 5000) * 2);
    console.warn('[cloud] sync problem:', st.error);
    updateChip();
    clearTimeout(timers.__retry);
    timers.__retry = setTimeout(function () { syncAll(true); }, st.retry);
  }
  function ok() { st.error = ''; st.retry = 0; st.lastOk = new Date(); updateChip(); }

  function schedulePush(cfg, delay) {
    if (!base()) return;
    clearTimeout(timers[cfg.name]);
    cfg.pending = cfg.pending || 1;
    updateChip();
    timers[cfg.name] = setTimeout(function () {
      if (root.navigator && root.navigator.onLine === false) return;
      enqueue(function () { return pushOne(cfg); }).then(ok, fail);
    }, delay === undefined ? 1500 : delay);
  }

  function refreshView() {
    try {
      if (root.document.querySelector('.modal.open')) return;
      var cur = PMS.router && PMS.router.current && PMS.router.current();
      if (!cur || cur === 'billing') return;
      if (cur === 'inventory' && PMS.inventory && PMS.inventory.refresh) PMS.inventory.refresh();
      else if (PMS.router.go) PMS.router.go(cur);
    } catch (e) { /* a refresh problem must never break syncing */ }
  }

  /** Pull then push everything. `quiet` skips the pull (used by retries). */
  function syncAll(quiet) {
    if (!base()) { updateChip(); return Promise.resolve(); }
    if (root.navigator && root.navigator.onLine === false) { updateChip(); return Promise.resolve(); }
    return enqueue(function () {
      var anyChanged = false;
      var chain = Promise.resolve();
      ALL.forEach(function (cfg) {
        chain = chain.then(function () {
          return (quiet ? Promise.resolve(false) : pullOne(cfg)).then(function (changed) {
            if (changed) anyChanged = true;
            return pushOne(cfg);
          });
        });
      });
      return chain.then(function () {
        if (!quiet) st.lastPull = Date.now();
        if (anyChanged) refreshView();
      });
    }).then(ok, fail);
  }

  /**
   * Push everything that is waiting, NOW, and tell the caller whether Google Sheets really
   * accepted it. (Normal saves are pushed automatically ~1.5 s later; this is for screens that
   * want to confirm "saved to Google Sheets".) Rejects if the upload failed.
   */
  function flushAll() {
    if (!base()) return Promise.reject(new Error('The Google Sheets link is not configured'));
    if (root.navigator && root.navigator.onLine === false) return Promise.reject(new Error('You are offline'));
    return enqueue(function () {
      var chain = Promise.resolve();
      ALL.forEach(function (cfg) { chain = chain.then(function () { return pushOne(cfg); }); });
      return chain;
    }).then(function () { ok(); }, function (e) { fail(e); throw e; });
  }

  /**
   * Pull the named lists (e.g. ['PMS_Purchases','NewStockTracker']) from Google Sheets, merge them
   * and push anything we have that the sheet lacks. Resolves true if something changed here.
   * `names` omitted = every list.
   */
  function refreshTables(names) {
    if (!base()) return Promise.reject(new Error('The Google Sheets link is not configured'));
    if (root.navigator && root.navigator.onLine === false) return Promise.reject(new Error('You are offline'));
    var cfgs = ALL.filter(function (c) { return !names || names.indexOf(c.name) !== -1; });
    return enqueue(function () {
      var changed = false, chain = Promise.resolve();
      cfgs.forEach(function (cfg) {
        chain = chain.then(function () { return pullOne(cfg); }).then(function (c) { if (c) changed = true; return pushOne(cfg); });
      });
      return chain.then(function () { return changed; });
    }).then(function (changed) { ok(); if (changed) refreshView(); return changed; }, function (e) { fail(e); throw e; });
  }

  function changedKeyHandler(e) {
    if (!e || e.remote) return;
    if (e.key === 'restore') { ALL.forEach(function (c) { schedulePush(c, 500); }); return; }
    ALL.forEach(function (cfg) { if (cfg.key === e.key) schedulePush(cfg); });
  }

  // cheap check for writers that bypass PMS (legacy tracker pages, KPStore)
  var lastRaw = {};
  function pollDirty() {
    ALL.forEach(function (cfg) {
      var raw = ls(function () { return root.localStorage.getItem(cfg.key); }, null);
      if (lastRaw[cfg.key] === undefined) { lastRaw[cfg.key] = raw; return; }
      if (raw !== lastRaw[cfg.key]) { lastRaw[cfg.key] = raw; schedulePush(cfg, 800); }
    });
  }

  function init() {
    if (!base()) { updateChip(); return; }
    var el = root.document.getElementById('syncChip');
    if (el) el.addEventListener('click', function () {
      if (heldTotal()) {
        var go = function () { st.bulkOkUntil = Date.now() + 60000; syncAll(true); };
        if (root.KPUI && root.KPUI.confirm) {
          root.KPUI.confirm({
            title: 'Delete ' + heldTotal() + ' records from Google Sheets?',
            message: 'Many records are missing locally compared with the last sync. Only continue if you deleted them on purpose.',
            danger: true, confirmLabel: 'Delete from cloud'
          }).then(function (yes) { if (yes) go(); });
        } else if (root.confirm('Delete ' + heldTotal() + ' records from Google Sheets?')) go();
        return;
      }
      syncAll(false);
    });
    D.bus.on('changed', changedKeyHandler);
    root.addEventListener('kp:data-changed', function () { TABLES.forEach(function (c) { if (c.tracker) schedulePush(c, 800); }); });
    root.addEventListener('online', function () { syncAll(false); });
    root.document.addEventListener('visibilitychange', function () {
      if (!root.document.hidden && Date.now() - st.lastPull > 180000) syncAll(false);
    });
    ALL.forEach(function (cfg) { lastRaw[cfg.key] = ls(function () { return root.localStorage.getItem(cfg.key); }, null); });
    setInterval(pollDirty, 20000);
    setTimeout(function () { syncAll(false); }, 600);
    updateChip();
  }

  /* ---------------------------------------------------------------- *
   * Public API
   * ---------------------------------------------------------------- */
  PMS.cloud = {
    available: function () { return !!base(); },
    syncNow: function () { return syncAll(false); },
    flush: flushAll,
    refresh: refreshTables,
    /** Call right after a delete the user has explicitly confirmed. */
    allowDeletes: function () { st.bulkOkUntil = Date.now() + 60000; },
    status: function () { return { syncing: st.syncing, error: st.error, pending: pendingTotal(), held: heldTotal(), lastOk: st.lastOk }; },
    // Raw access used by the supplier directory (shared with the Demand Creator)
    getKV: function (key) { return getJSON('kv', { key: key }).then(function (o) { return o.value; }); },
    setKV: function (key, value) { return postJSON({ action: 'setKV', key: key, value: value }); },
    upsertItems: function (table, items) { return items && items.length ? postJSON({ action: 'upsertTableItems', name: table, items: items }) : Promise.resolve(null); },
    // exposed for tests
    _mergeTable: mergeTable, _pushTable: pushTable, _TABLES: TABLES
  };

  function safeInit() {
    try { init(); } catch (e) { console.error('[cloud] sync disabled — it failed to start:', e); }
  }
  if (root.document && root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', safeInit);
  else safeInit();
  } catch (err) {
    // Whatever goes wrong in here must never take the rest of the app down.
    console.error('[cloud] sync disabled — it failed to start:', err);
  }
})(window);
