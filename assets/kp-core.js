/*!
 * Kind Pharmacy — core domain logic (no DOM, no storage).
 *
 * Everything that decides money or dates lives here so it can be unit
 * tested in isolation: expiry parsing, status classification, return
 * eligibility, import validation/deduplication and report aggregation.
 *
 * Exposed as window.KPCore in the browser and module.exports in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KPCore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MS_DAY = 86400000;

  /* ------------------------------------------------------------------ *
   * Small helpers
   * ------------------------------------------------------------------ */
  function pad2(n) { return String(n).padStart(2, '0'); }
  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
  function num(v, fallback) {
    if (v === null || v === undefined || v === '') return fallback === undefined ? 0 : fallback;
    if (typeof v === 'number') return isFinite(v) ? v : (fallback || 0);
    var cleaned = String(v).replace(/[,\s]/g, '').replace(/[^0-9.\-]/g, '');
    var n = parseFloat(cleaned);
    return isFinite(n) ? n : (fallback === undefined ? 0 : fallback);
  }
  function norm(s) {
    return String(s == null ? '' : s).trim().replace(/\s+/g, ' ').toLowerCase();
  }
  function normKey(s) {
    return norm(s).replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ------------------------------------------------------------------ *
   * Dates — all expiry dates are handled as UTC-midnight "YYYY-MM-DD"
   * strings. That removes DST/timezone drift from day counting.
   * ------------------------------------------------------------------ */
  function isoFromParts(y, m, d) {
    if (!(y >= 1900 && y <= 2200) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return null;
    var dt = new Date(Date.UTC(y, m - 1, d));
    // reject roll-overs such as 31/02
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return y + '-' + pad2(m) + '-' + pad2(d);
  }
  function lastDayOfMonth(y, m) {
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
  function isoFromDate(date) {
    if (!(date instanceof Date) || isNaN(date.getTime())) return null;
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }
  function excelSerialToISO(serial) {
    // Excel's epoch is 1899-12-30 once the 1900 leap-year bug is accounted for.
    var ms = Date.UTC(1899, 11, 30) + Math.floor(serial) * MS_DAY;
    var d = new Date(ms);
    if (isNaN(d.getTime())) return null;
    var y = d.getUTCFullYear();
    if (y < 1970 || y > 2200) return null;
    return y + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function parseYear(y) {
    var n = parseInt(y, 10);
    if (isNaN(n)) return null;
    if (n < 100) n += n < 70 ? 2000 : 1900;
    return n >= 1900 && n <= 2200 ? n : null;
  }
  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  function monthFromName(s) {
    var k = norm(s).replace(/[^a-z]/g, '').slice(0, 4);
    return MONTHS[k] || MONTHS[k.slice(0, 3)] || null;
  }

  /**
   * Parse just about any expiry value a pharmacy spreadsheet throws at us.
   * Day-first (DD/MM/YYYY) is the default; it is auto-detected when one
   * component is unambiguously a month.
   * @returns {string|null} ISO date (YYYY-MM-DD)
   */
  function parseExpiry(value, opts) {
    opts = opts || {};
    if (value === null || value === undefined || value === '') return null;
    if (value instanceof Date) return isoFromDate(value);
    if (typeof value === 'number' && isFinite(value)) {
      if (value > 0 && value < 100000) return excelSerialToISO(value);
      return null;
    }
    var s = String(value).trim();
    if (!s) return null;
    var low = s.toLowerCase();
    if (low === '-' || low === 'n/a' || low === 'na' || low === 'none' || low === 'nil' || low === 'x') return null;

    // ISO timestamps stored by the older pages (local midnight written as UTC).
    if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
      var dt = new Date(s);
      return isNaN(dt.getTime()) ? null : isoFromDate(dt);
    }

    s = s.replace(/^(\d{1,2})(st|nd|rd|th)\b/i, '$1');
    s = s.replace(/\s+/g, ' ').trim();

    var m;
    // YYYY-MM-DD (also YYYY/M/D, YYYY.M.D)
    m = s.match(/^(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})$/);
    if (m) return isoFromParts(+m[1], +m[2], +m[3]);

    // YYYY-MM  (month precision -> valid through end of month)
    m = s.match(/^(\d{4})[\/.\-](\d{1,2})$/);
    if (m) {
      var ym = +m[2];
      if (ym < 1 || ym > 12) return null;
      return isoFromParts(+m[1], ym, lastDayOfMonth(+m[1], ym));
    }

    // D/M/Y or M/D/Y
    m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
    if (m) {
      var a = +m[1], b = +m[2], y = parseYear(m[3]);
      if (y === null) return null;
      var day, mon;
      if (a > 12 && b <= 12) { day = a; mon = b; }
      else if (b > 12 && a <= 12) { day = b; mon = a; }
      else if (opts.dayFirst === false) { day = b; mon = a; }
      else { day = a; mon = b; }
      if (mon < 1 || mon > 12) return null;
      // A bare "3/2027" was handled above; this is a full date.
      return isoFromParts(y, mon, day);
    }

    // M/YYYY or MM-YYYY (month precision)
    m = s.match(/^(\d{1,2})[\/.\-](\d{4})$/);
    if (m) {
      var mm = +m[1], yy = +m[2];
      if (mm < 1 || mm > 12) return null;
      return isoFromParts(yy, mm, lastDayOfMonth(yy, mm));
    }

    // "Mar 2027", "March-27", "Mar'27"
    m = s.match(/^([A-Za-z]{3,9})[\s\-\/'.]+(\d{2,4})$/);
    if (m) {
      var mo = monthFromName(m[1]), yr = parseYear(m[2]);
      if (mo && yr) return isoFromParts(yr, mo, lastDayOfMonth(yr, mo));
    }

    // "31 Mar 2027" / "31-Mar-27"
    m = s.match(/^(\d{1,2})[\s\-\/.']+([A-Za-z]{3,9})[\s\-\/.']+(\d{2,4})$/);
    if (m) {
      var mo2 = monthFromName(m[2]), yr2 = parseYear(m[3]);
      if (mo2 && yr2) return isoFromParts(yr2, mo2, +m[1]);
    }

    // "Mar 31, 2027"
    m = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
    if (m) {
      var mo3 = monthFromName(m[1]);
      if (mo3) return isoFromParts(+m[3], mo3, +m[2]);
    }

    // Last resort: the platform parser, but only for values that look like dates.
    if (/\d{4}/.test(s) && /[a-z\/.\- ]/i.test(s)) {
      var fallback = new Date(s);
      if (!isNaN(fallback.getTime())) {
        var iso = isoFromDate(fallback);
        var fy = +iso.slice(0, 4);
        if (fy >= 1970 && fy <= 2200) return iso;
      }
    }
    return null;
  }

  function todayISO(now) {
    return isoFromDate(now instanceof Date ? now : new Date());
  }
  function daysUntil(expiryISO, fromISO) {
    if (!expiryISO) return null;
    var a = Date.UTC(+expiryISO.slice(0, 4), +expiryISO.slice(5, 7) - 1, +expiryISO.slice(8, 10));
    var f = fromISO || todayISO();
    var b = Date.UTC(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10));
    return Math.round((a - b) / MS_DAY);
  }
  function addDays(iso, n) {
    var d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) + n * MS_DAY);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function addMonths(iso, n) {
    var y = +iso.slice(0, 4), m = +iso.slice(5, 7) - 1, d = +iso.slice(8, 10);
    var target = new Date(Date.UTC(y, m + n, 1));
    var last = lastDayOfMonth(target.getUTCFullYear(), target.getUTCMonth() + 1);
    return target.getUTCFullYear() + '-' + pad2(target.getUTCMonth() + 1) + '-' + pad2(Math.min(d, last));
  }
  function endOfMonthISO(year, month) {
    return year + '-' + pad2(month) + '-' + pad2(lastDayOfMonth(year, month));
  }
  function startOfMonthISO(iso) { return iso.slice(0, 7) + '-01'; }
  function monthKey(iso) { return iso ? iso.slice(0, 7) : ''; }
  var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function monthName(month) { return MONTH_NAMES[month - 1] || ''; }
  function fmtDate(iso, style) {
    if (!iso) return '—';
    var y = iso.slice(0, 4), m = +iso.slice(5, 7), d = +iso.slice(8, 10);
    if (style === 'iso') return iso;
    if (style === 'short') return d + ' ' + monthName(m).slice(0, 3) + ' ' + y;
    return d + ' ' + monthName(m) + ' ' + y;
  }
  function fmtMonth(key) {
    if (!key || !/^\d{4}-\d{2}$/.test(key)) return key || '—';
    return monthName(+key.slice(5, 7)) + ' ' + key.slice(0, 4);
  }

  /* ------------------------------------------------------------------ *
   * Classification
   * ------------------------------------------------------------------ */
  var DEFAULT_OPTIONS = {
    warningDays: 90,       // "expiring soon" window
    horizonDays: 365,      // how far ahead the forecast looks
    dayFirst: true
  };

  function classify(expiryISO, today, options) {
    options = options || {};
    var warningDays = options.warningDays != null ? options.warningDays : DEFAULT_OPTIONS.warningDays;
    var horizonDays = options.horizonDays != null ? options.horizonDays : DEFAULT_OPTIONS.horizonDays;
    if (!expiryISO) {
      return { status: 'unknown', days: null, label: 'No expiry date', tone: 'neutral' };
    }
    var days = daysUntil(expiryISO, today || todayISO());
    if (days < 0) return { status: 'expired', days: days, label: 'Expired', tone: 'danger' };
    if (days <= warningDays) {
      var label = days === 0 ? 'Expires today'
        : (days <= 30 ? 'Expiring in ' + days + ' day' + (days === 1 ? '' : 's')
          : 'Expiring soon');
      return { status: 'expiring', days: days, label: label, tone: days <= 30 ? 'danger' : 'warning' };
    }
    if (days <= horizonDays) return { status: 'upcoming', days: days, label: 'Upcoming expiry', tone: 'info' };
    return { status: 'safe', days: days, label: 'Healthy', tone: 'success' };
  }

  /* ------------------------------------------------------------------ *
   * Return policy engine
   * ------------------------------------------------------------------ */
  var DEFAULT_POLICY = {
    windowDays: 90,
    allowExpired: false,
    expiredGraceDays: 0,
    maxPct: 100,
    creditPct: 100,
    restockFeePct: 0,
    minQty: 1,
    notes: ''
  };

  function normalizePolicy(p) {
    p = p || {};
    var out = {};
    for (var k in DEFAULT_POLICY) out[k] = DEFAULT_POLICY[k];
    ['windowDays', 'expiredGraceDays', 'maxPct', 'creditPct', 'restockFeePct', 'minQty'].forEach(function (k) {
      if (p[k] !== undefined && p[k] !== null && p[k] !== '') {
        var v = num(p[k], out[k]);
        out[k] = v;
      }
    });
    out.windowDays = clamp(Math.round(out.windowDays), 0, 730);
    out.expiredGraceDays = clamp(Math.round(out.expiredGraceDays), 0, 365);
    out.maxPct = clamp(out.maxPct, 0, 100);
    out.creditPct = clamp(out.creditPct, 0, 150);
    out.restockFeePct = clamp(out.restockFeePct, 0, 100);
    out.minQty = Math.max(0, out.minQty);
    out.allowExpired = !!p.allowExpired;
    out.notes = String(p.notes || '');
    return out;
  }

  /**
   * Resolve the policy for a record: default -> supplier -> company.
   * policies is { defaultValue: {...}, companies: {name: {...}}, suppliers: {name: {...}} }
   */
  function resolvePolicy(record, policies) {
    policies = policies || {};
    var base = normalizePolicy(policies.defaultValue || DEFAULT_POLICY);
    var supplierMap = policies.suppliers || {};
    var companyMap = policies.companies || {};
    var supplier = findPolicy(supplierMap, record && record.supplier);
    if (supplier) base = mergePolicy(base, supplier);
    var company = findPolicy(companyMap, record && (record.company || record.manufacturer));
    if (company) base = mergePolicy(base, company);
    return base;
  }
  function findPolicy(map, name) {
    if (!name) return null;
    var target = normKey(name);
    for (var k in map) {
      if (normKey(k) === target) return map[k];
      // tolerate "GETZ PHARMA" vs "Getz Pharma Ltd."
      if (target.indexOf(normKey(k)) === 0 || normKey(k).indexOf(target) === 0) return map[k];
    }
    return null;
  }
  function mergePolicy(base, override) {
    var out = {};
    for (var k in base) out[k] = base[k];
    for (var j in override) {
      if (override[j] !== undefined && override[j] !== null && override[j] !== '') out[j] = override[j];
    }
    return normalizePolicy(out);
  }

  /**
   * Decide how much of a batch can go back to its company and what it is worth.
   * @returns {{eligible:boolean,qty:number,value:number,bucket:string,code:string,reason:string}}
   */
  function returnEligibility(record, policy, today) {
    policy = normalizePolicy(policy);
    var qty = num(record.quantity, 0);
    var unitCost = num(record.unitCost != null ? record.unitCost : record.rate, 0);
    var days = daysUntil(record.expiry, today || todayISO());
    var base = { eligible: false, qty: 0, value: 0, bucket: 'none', code: '', reason: '', days: days, policy: policy };
    if (qty <= 0) { base.code = 'no-stock'; base.reason = 'No stock on hand'; return base; }
    if (days === null) { base.code = 'no-expiry'; base.reason = 'Missing expiry date'; return base; }

    if (days < 0) {
      base.bucket = 'expired';
      if (!policy.allowExpired) {
        base.code = 'expired-not-accepted';
        base.reason = 'Expired — company policy does not accept expired returns';
        return base;
      }
      if (Math.abs(days) > policy.expiredGraceDays) {
        base.code = 'expired-grace-passed';
        base.reason = 'Expired ' + Math.abs(days) + ' days ago — outside the ' + policy.expiredGraceDays + '-day grace period';
        return base;
      }
    } else {
      base.bucket = 'before-expiry';
      if (days > policy.windowDays) {
        base.code = 'outside-window';
        base.reason = 'Not yet returnable — ' + days + ' days to expiry, window opens ' + policy.windowDays + ' days before expiry';
        return base;
      }
    }

    var cap = Math.floor(qty * policy.maxPct / 100);
    var eligibleQty = Math.min(qty, cap);
    if (eligibleQty < policy.minQty) {
      base.code = 'below-min-qty';
      base.reason = 'Only ' + eligibleQty + ' unit(s) returnable — company minimum is ' + policy.minQty;
      return base;
    }
    var gross = eligibleQty * unitCost;
    var credit = gross * (policy.creditPct / 100) * (1 - policy.restockFeePct / 100);
    base.eligible = true;
    base.qty = eligibleQty;
    base.value = Math.round(credit * 100) / 100;
    base.code = 'eligible';
    base.reason = base.bucket === 'expired'
      ? 'Expired — accepted under company policy'
      : 'Returnable now (' + days + ' days to expiry)';
    return base;
  }

  /* ------------------------------------------------------------------ *
   * Currency / number formatting
   * ------------------------------------------------------------------ */
  function money(n, opts) {
    opts = opts || {};
    var v = num(n, 0);
    var decimals = opts.decimals != null ? opts.decimals : (Math.abs(v) >= 1000 ? 0 : (Math.abs(v % 1) > 0.004 ? 2 : 0));
    var s = v.toLocaleString('en-PK', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    return opts.bare ? s : (opts.symbol || 'Rs') + ' ' + s;
  }
  function compactMoney(n) {
    var v = num(n, 0), abs = Math.abs(v);
    if (abs >= 1e7) return (v / 1e7).toFixed(abs >= 1e8 ? 0 : 1) + ' cr';
    if (abs >= 1e5) return (v / 1e5).toFixed(abs >= 1e6 ? 0 : 1) + ' lac';
    if (abs >= 1e3) return (v / 1e3).toFixed(abs >= 1e4 ? 0 : 1) + 'k';
    return String(Math.round(v));
  }
  function fmtQty(n) {
    var v = num(n, 0);
    return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  }

  /* ------------------------------------------------------------------ *
   * Record normalisation
   * ------------------------------------------------------------------ */
  function normalizeRecord(raw, source) {
    var expiry = parseExpiry(raw.expiry != null ? raw.expiry : raw.expiryDate);
    var qty = num(raw.quantity != null ? raw.quantity : raw.qty, 0);
    var unitCost = num(raw.unitCost != null ? raw.unitCost : (raw.rate != null ? raw.rate : raw.cost), 0);
    var rec = {
      id: raw.id != null ? raw.id : null,
      name: String(raw.name || '').trim(),
      brand: String(raw.brand || '').trim(),
      company: String(raw.company || raw.manufacturer || '').trim(),
      supplier: String(raw.supplier || '').trim(),
      batch: String(raw.batch || '').trim(),
      quantity: qty,
      unitCost: unitCost,
      retail: num(raw.retail != null ? raw.retail : raw.mrp, 0),
      packing: raw.packing != null ? String(raw.packing) : '',
      reorderLevel: raw.reorderLevel != null ? num(raw.reorderLevel, 0) : null,
      expiry: expiry,
      source: source || raw.source || 'unknown',
      raw: raw
    };
    rec.key = recordKey(rec);
    return rec;
  }

  /** Natural key used to detect duplicate stock lines. */
  function recordKey(rec) {
    var name = normKey(rec.name);
    var batch = normKey(rec.batch);
    var exp = rec.expiry || '';
    if (batch) return name + '|' + batch + '|' + exp;
    return name + '|' + exp;
  }

  /**
   * Merge the same stock line coming from more than one tracker.
   * Quantities are NOT summed: the two trackers are alternative copies of
   * the same shelf, so summing would inflate stock. The richer record wins
   * and the higher quantity is kept.
   */
  function mergeSources(list) {
    var byKey = {}, out = [];
    list.forEach(function (rec) {
      var existing = byKey[rec.key];
      if (!existing) {
        byKey[rec.key] = rec;
        rec.altSources = [];
        rec.primarySource = rec.source;
        rec.primaryId = rec.id;
        out.push(rec);
        return;
      }
      existing.altSources = existing.altSources || [];
      var qtyDiffers = Math.abs(num(existing.quantity) - num(rec.quantity)) > 0.0001;
      if (!existing.supplier && rec.supplier) existing.supplier = rec.supplier;
      if (!existing.brand && rec.brand) existing.brand = rec.brand;
      if (!existing.company && rec.company) existing.company = rec.company;
      if (!existing.unitCost && rec.unitCost) existing.unitCost = rec.unitCost;
      if (rec.quantity > existing.quantity) {
        // The copy with the larger quantity is the one stock movements must
        // be applied to; keep its identity and demote the previous one.
        existing.altSources.push({ source: existing.source, id: existing.id, quantity: existing.quantity });
        existing.quantity = rec.quantity;
        existing.source = rec.source;
        existing.id = rec.id;
        existing.primarySource = rec.source;
        existing.primaryId = rec.id;
      } else {
        existing.altSources.push({ source: rec.source, id: rec.id, quantity: rec.quantity });
      }
      if (qtyDiffers) existing.hasSourceConflict = true;
    });
    return out;
  }

  /* ------------------------------------------------------------------ *
   * Import: header detection, validation, duplicate handling
   * ------------------------------------------------------------------ */
  var HEADER_FIELDS = [
    { field: 'name', exact: ['medicine name', 'item name', 'product name', 'medicine', 'product', 'item', 'name', 'description'], loose: ['medicine', 'product', 'item'] },
    { field: 'batch', exact: ['batch no', 'batch number', 'batch', 'lot no', 'lot number', 'lot'], loose: ['batch', 'lot'] },
    { field: 'expiry', exact: ['expiry date', 'exp date', 'expiry', 'expiration date', 'exp', 'valid upto', 'valid till', 'expires'], loose: ['expir', 'valid'] },
    { field: 'quantity', exact: ['total qty', 'quantity', 'qty', 'stock qty', 'stock', 'units', 'balance qty', 'balance'], loose: ['qty', 'quantity', 'stock', 'unit'] },
    { field: 'unitCost', exact: ['purchase price', 'purchase rate', 'unit cost', 'purchase cost', 'net cost', 'cost price', 'rate', 'cost', 'tp'], loose: ['purchase', 'cost', 'rate', 'price'] },
    { field: 'company', exact: ['manufacturer', 'company', 'mfg', 'pharma company', 'manufactured by', 'company name', 'brand owner'], loose: ['manufactur', 'company', 'mfg', 'pharma'] },
    { field: 'supplier', exact: ['supplier', 'distributor', 'vendor', 'supplier name', 'party', 'dealer'], loose: ['supplier', 'distributor', 'vendor', 'party'] },
    { field: 'brand', exact: ['brand name', 'brand'], loose: ['brand'] },
    { field: 'retail', exact: ['retail price', 'selling price', 'sale price', 'mrp', 'retail', 'price'], loose: ['retail', 'mrp', 'selling'] },
    { field: 'packing', exact: ['pack size', 'packing', 'pack', 'conversion unit', 'unit size'], loose: ['pack', 'conversion'] },
    { field: 'reorderLevel', exact: ['reorder level', 'reorder', 'minimum level', 'min level'], loose: ['reorder', 'minimum'] }
  ];

  function detectColumns(headerRow) {
    var headers = (headerRow || []).map(function (h) { return { raw: h, key: normKey(h) }; });
    var used = {};
    var map = {};
    function take(field, matcher) {
      for (var i = 0; i < headers.length; i++) {
        if (used[i]) continue;
        var key = headers[i].key;
        if (!key) continue;
        if (matcher(key)) { used[i] = true; map[field] = i; return true; }
      }
      return false;
    }
    HEADER_FIELDS.forEach(function (def) {
      var found = take(def.field, function (k) { return def.exact.indexOf(k) !== -1; });
      if (!found) {
        take(def.field, function (k) {
          return def.loose.some(function (l) { return k === l || k.indexOf(l) === 0 || (' ' + k + ' ').indexOf(' ' + l + ' ') !== -1; });
        });
      }
    });
    return map;
  }

  function findHeaderRow(rows) {
    var best = { index: -1, map: {}, score: 0 };
    var limit = Math.min(rows.length, 25);
    for (var i = 0; i < limit; i++) {
      var map = detectColumns(rows[i]);
      var score = Object.keys(map).length;
      var hasName = map.name !== undefined;
      var hasExpiry = map.expiry !== undefined;
      var weighted = score + (hasName ? 3 : 0) + (hasExpiry ? 2 : 0);
      if (hasName && weighted > best.score) best = { index: i, map: map, score: weighted };
    }
    return best.index === -1 ? null : best;
  }

  /**
   * Validate raw rows (arrays) into records plus a per-row error report.
   * `rows` excludes the header row. `rowOffset` is the 1-based spreadsheet
   * row number of the first data row, used in error messages.
   */
  function normalizeImportRows(rows, map, opts) {
    opts = opts || {};
    var errors = [], warnings = [], records = [];
    var nameIdx = map.name, batchIdx = map.batch, expIdx = map.expiry,
      qtyIdx = map.quantity, costIdx = map.unitCost, compIdx = map.company,
      supIdx = map.supplier, brandIdx = map.brand, retailIdx = map.retail,
      packIdx = map.packing, reorderIdx = map.reorderLevel;

    rows.forEach(function (row, i) {
      var rowNo = (opts.rowOffset || 2) + i;
      if (!row || row.every(function (c) { return c === '' || c === null || c === undefined; })) return;
      var get = function (idx) { return idx === undefined || idx === null || idx < 0 ? '' : row[idx]; };
      var name = String(get(nameIdx) || '').trim();
      if (!name) {
        errors.push({ row: rowNo, field: 'name', message: 'Medicine name is missing' });
        return;
      }
      if (name.length > 160) {
        errors.push({ row: rowNo, field: 'name', message: 'Medicine name is longer than 160 characters' });
        return;
      }
      var rawExpiry = get(expIdx);
      var expiry = parseExpiry(rawExpiry, { dayFirst: opts.dayFirst !== false });
      if (rawExpiry !== '' && rawExpiry !== null && rawExpiry !== undefined && !expiry) {
        errors.push({ row: rowNo, field: 'expiry', message: 'Unreadable expiry date "' + String(rawExpiry).slice(0, 24) + '"' });
        return;
      }
      if (!expiry) {
        warnings.push({ row: rowNo, field: 'expiry', message: 'No expiry date — kept, but it cannot be tracked until a date is added' });
      }
      var qtyRaw = get(qtyIdx);
      var qty = num(qtyRaw, NaN);
      if (qtyRaw !== '' && qtyRaw !== null && qtyRaw !== undefined && !isFinite(qty)) {
        errors.push({ row: rowNo, field: 'quantity', message: 'Quantity "' + String(qtyRaw).slice(0, 16) + '" is not a number' });
        return;
      }
      if (!isFinite(qty)) qty = 0;
      if (qty < 0) {
        errors.push({ row: rowNo, field: 'quantity', message: 'Quantity cannot be negative' });
        return;
      }
      var cost = num(get(costIdx), 0);
      if (cost < 0) {
        errors.push({ row: rowNo, field: 'unitCost', message: 'Purchase price cannot be negative' });
        return;
      }
      var rec = normalizeRecord({
        name: name,
        brand: get(brandIdx),
        company: get(compIdx),
        supplier: get(supIdx),
        batch: get(batchIdx),
        quantity: qty,
        unitCost: cost,
        retail: get(retailIdx),
        packing: get(packIdx),
        reorderLevel: get(reorderIdx),
        expiry: expiry
      }, opts.source || 'import');
      rec.row = rowNo;
      records.push(rec);
    });

    // Merge repeated lines for the same batch inside one file (weighted cost).
    var merged = [], byKey = {};
    records.forEach(function (rec) {
      var existing = byKey[rec.key];
      if (!existing) {
        byKey[rec.key] = rec;
        merged.push(rec);
        return;
      }
      var totalQty = existing.quantity + rec.quantity;
      existing.unitCost = totalQty > 0
        ? ((existing.quantity * existing.unitCost) + (rec.quantity * rec.unitCost)) / totalQty
        : existing.unitCost;
      existing.quantity = totalQty;
      existing.mergedRows = (existing.mergedRows || 1) + 1;
    });
    merged.forEach(function (r) {
      if (r.mergedRows > 1) {
        warnings.push({ row: r.row, field: 'batch', message: 'Repeated batch in file — ' + r.mergedRows + ' lines merged into one with combined quantity' });
      }
    });

    return { records: merged, errors: errors, warnings: warnings, totalRows: rows.length };
  }

  /**
   * Compare incoming records with what is already on hand.
   * mode: 'skip' (add new only) | 'update' (refresh matching) | 'replace'
   */
  function buildImportPlan(records, existing, mode) {
    mode = mode || 'skip';
    var existingByKey = {};
    (existing || []).forEach(function (r) { existingByKey[r.key] = r; });
    var plan = { create: [], update: [], skip: [], conflicts: [], mode: mode };
    records.forEach(function (rec) {
      var match = existingByKey[rec.key];
      if (!match) {
        plan.create.push(rec);
        return;
      }
      var diffQty = Math.abs(num(match.quantity) - num(rec.quantity)) > 0.0001;
      var diffCost = Math.abs(num(match.unitCost) - num(rec.unitCost)) > 0.0001;
      if (mode === 'replace') { plan.create.push(rec); return; }
      if (mode === 'update') {
        rec.existingId = match.id;
        rec.previous = { quantity: match.quantity, unitCost: match.unitCost };
        plan.update.push(rec);
        return;
      }
      plan.skip.push({ record: rec, existing: match, reason: diffQty || diffCost ? 'Already exists with different quantity/price' : 'Already exists with identical data' });
    });
    // Same name+batch but a different expiry is almost always a typo, not a new batch.
    var byNameBatch = {};
    (existing || []).forEach(function (r) { byNameBatch[normKey(r.name) + '|' + normKey(r.batch)] = r; });
    records.forEach(function (rec) {
      if (!rec.batch || !rec.expiry) return;
      var match = byNameBatch[normKey(rec.name) + '|' + normKey(rec.batch)];
      if (match && match.expiry && match.expiry !== rec.expiry && Math.abs(num(match.quantity) - num(rec.quantity)) >= 0) {
        plan.conflicts.push({ record: rec, existing: match, reason: 'Batch ' + rec.batch + ' is already recorded with expiry ' + fmtDate(match.expiry) });
      }
    });
    return plan;
  }

  /* ------------------------------------------------------------------ *
   * Filtering / sorting / aggregation
   * ------------------------------------------------------------------ */
  function matchesSearch(rec, q) {
    if (!q) return true;
    var needle = norm(q);
    var hay = [rec.name, rec.brand, rec.company, rec.supplier, rec.batch, rec.packing].join(' ').toLowerCase();
    return needle.split(/\s+/).every(function (t) { return hay.indexOf(t) !== -1; });
  }

  function filterRecords(records, filters, options) {
    filters = filters || {};
    options = options || {};
    var today = options.today || todayISO();
    return records.filter(function (rec) {
      if (filters.status && filters.status !== 'all') {
        var c = classify(rec.expiry, today, options);
        if (filters.status === 'missing') { if (rec.expiry) return false; }
        else if (c.status !== filters.status) return false;
      }
      if (filters.company && normKey(rec.company) !== normKey(filters.company)) return false;
      if (filters.supplier && normKey(rec.supplier) !== normKey(filters.supplier)) return false;
      if (filters.month) {
        if (!rec.expiry || monthKey(rec.expiry) !== filters.month) return false;
      }
      if (filters.from) { if (!rec.expiry || rec.expiry < filters.from) return false; }
      if (filters.to) { if (!rec.expiry || rec.expiry > filters.to) return false; }
      if (filters.batch) {
        if (norm(rec.batch).indexOf(norm(filters.batch)) === -1) return false;
      }
      if (filters.source && filters.source !== 'all' && rec.source !== filters.source) return false;
      if (filters.onlyReturnable) {
        var policy = resolvePolicy(rec, options.policies);
        if (!returnEligibility(rec, policy, today).eligible) return false;
      }
      if (!filters.includeZero && num(rec.quantity) <= 0) return false;
      if (!matchesSearch(rec, filters.q)) return false;
      return true;
    });
  }

  function sortRecords(records, key, dir) {
    var sign = dir === 'desc' ? -1 : 1;
    var copy = records.slice();
    copy.sort(function (a, b) {
      var av, bv;
      switch (key) {
        case 'name': av = norm(a.name); bv = norm(b.name); break;
        case 'company': av = norm(a.company); bv = norm(b.company); break;
        case 'supplier': av = norm(a.supplier); bv = norm(b.supplier); break;
        case 'batch': av = norm(a.batch); bv = norm(b.batch); break;
        case 'quantity': av = num(a.quantity); bv = num(b.quantity); break;
        case 'value': av = num(a.quantity) * num(a.unitCost); bv = num(b.quantity) * num(b.unitCost); break;
        case 'days': av = a.days == null ? 1e9 : a.days; bv = b.days == null ? 1e9 : b.days; break;
        case 'expiry':
        default:
          av = a.expiry || '9999-99-99'; bv = b.expiry || '9999-99-99';
      }
      if (av < bv) return -1 * sign;
      if (av > bv) return 1 * sign;
      return norm(a.name).localeCompare(norm(b.name)) * sign;
    });
    return copy;
  }

  function summarize(records, options) {
    options = options || {};
    var today = options.today || todayISO();
    var s = {
      batches: records.length, units: 0, value: 0,
      expired: { batches: 0, units: 0, value: 0 },
      expiring: { batches: 0, units: 0, value: 0 },
      upcoming: { batches: 0, units: 0, value: 0 },
      safe: { batches: 0, units: 0, value: 0 },
      missing: { batches: 0, units: 0, value: 0 },
      returnable: { batches: 0, units: 0, value: 0 }
    };
    records.forEach(function (rec) {
      var c = classify(rec.expiry, today, options);
      var value = num(rec.quantity) * num(rec.unitCost);
      s.units += num(rec.quantity);
      s.value += value;
      var bucket = s[c.status] || s.missing;
      bucket.batches++; bucket.units += num(rec.quantity); bucket.value += value;
      if (options.policies) {
        var el = returnEligibility(rec, resolvePolicy(rec, options.policies), today);
        if (el.eligible) { s.returnable.batches++; s.returnable.units += el.qty; s.returnable.value += el.value; }
      }
    });
    return s;
  }

  function groupBy(records, keyFn) {
    var map = new Map();
    records.forEach(function (rec) {
      var k = keyFn(rec) || '';
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(rec);
    });
    return map;
  }

  function companyReport(records, options) {
    options = options || {};
    var today = options.today || todayISO();
    var groups = groupBy(records, function (r) { return r.company || 'Unknown company'; });
    // Policies only vary by company + supplier, so resolve them once per pair.
    var policyCache = {};
    var rows = [];
    groups.forEach(function (list, company) {
      var row = {
        company: company,
        batches: list.length,
        units: 0,
        value: 0,
        expiredBatches: 0, expiredUnits: 0, expiredValue: 0,
        expiringBatches: 0, expiringUnits: 0, expiringValue: 0,
        upcomingBatches: 0, upcomingUnits: 0, upcomingValue: 0,
        returnableBatches: 0, returnableUnits: 0, returnableValue: 0,
        policy: null
      };
      list.forEach(function (rec) {
        var c = classify(rec.expiry, today, options);
        var value = num(rec.quantity) * num(rec.unitCost);
        row.units += num(rec.quantity);
        row.value += value;
        if (c.status === 'expired') { row.expiredBatches++; row.expiredUnits += num(rec.quantity); row.expiredValue += value; }
        if (c.status === 'expiring') { row.expiringBatches++; row.expiringUnits += num(rec.quantity); row.expiringValue += value; }
        if (c.status === 'upcoming') { row.upcomingBatches++; row.upcomingUnits += num(rec.quantity); row.upcomingValue += value; }
        if (options.policies) {
          var pk = normKey(rec.company) + '|' + normKey(rec.supplier);
          if (!policyCache[pk]) policyCache[pk] = resolvePolicy(rec, options.policies);
          var pol = policyCache[pk];
          row.policy = row.policy || pol;
          var el = returnEligibility(rec, pol, today);
          if (el.eligible) { row.returnableBatches++; row.returnableUnits += el.qty; row.returnableValue += el.value; }
        }
      });
      rows.push(row);
    });
    return rows.sort(function (a, b) { return b.returnableValue - a.returnableValue || b.value - a.value; });
  }

  /**
   * Month-by-month forecast for the next `months` months, including the
   * current month, split into eligible-return value and write-off risk.
   */
  function forecastMonths(records, options) {
    options = options || {};
    var today = options.today || todayISO();
    var months = options.months || 6;
    var buckets = [];
    var startKey = monthKey(today);
    var startYear = +startKey.slice(0, 4), startMonth = +startKey.slice(5, 7);
    for (var i = 0; i < months; i++) {
      var y = startYear + Math.floor((startMonth - 1 + i) / 12);
      var m = ((startMonth - 1 + i) % 12) + 1;
      buckets.push({
        key: y + '-' + pad2(m),
        label: monthName(m).slice(0, 3) + ' ' + String(y).slice(2),
        batches: 0, units: 0, value: 0,
        returnableBatches: 0, returnableUnits: 0, returnableValue: 0
      });
    }
    var index = {};
    buckets.forEach(function (b) { index[b.key] = b; });
    records.forEach(function (rec) {
      if (!rec.expiry) return;
      var b = index[monthKey(rec.expiry)];
      if (!b) return;
      var value = num(rec.quantity) * num(rec.unitCost);
      b.batches++; b.units += num(rec.quantity); b.value += value;
      if (options.policies) {
        var el = returnEligibility(rec, resolvePolicy(rec, options.policies), today);
        if (el.eligible) { b.returnableBatches++; b.returnableUnits += el.qty; b.returnableValue += el.value; }
      }
    });
    return buckets;
  }

  /** Upcoming expiry months available in the data (for the month picker). */
  function availableMonths(records) {
    var seen = {};
    records.forEach(function (r) { if (r.expiry) seen[monthKey(r.expiry)] = true; });
    return Object.keys(seen).sort();
  }

  /* ------------------------------------------------------------------ *
   * CSV (import + export)
   * ------------------------------------------------------------------ */
  function parseCSV(text, opts) {
    opts = opts || {};
    var delim = opts.delimiter;
    if (!delim) {
      var counts = { ',': 0, ';': 0, '\t': 0 };
      var sample = String(text).slice(0, 5000);
      var inQ = false;
      for (var i = 0; i < sample.length; i++) {
        var ch = sample[i];
        if (ch === '"') inQ = !inQ;
        else if (!inQ && counts[ch] !== undefined) counts[ch]++;
      }
      delim = counts['\t'] > counts[','] && counts['\t'] > counts[';'] ? '\t'
        : (counts[';'] > counts[','] ? ';' : ',');
    }
    var rows = [], row = [], field = '', inQuotes = false;
    var s = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    for (var p = 0; p < s.length; p++) {
      var c = s[p];
      if (inQuotes) {
        if (c === '"') {
          if (s[p + 1] === '"') { field += '"'; p++; }
          else inQuotes = false;
        } else field += c;
      } else if (c === '"') {
        inQuotes = true;
      } else if (c === delim) {
        row.push(field); field = '';
      } else if (c === '\n') {
        row.push(field); rows.push(row); row = []; field = '';
      } else {
        field += c;
      }
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
  }

  function toCSV(rows, columns) {
    var esc = function (v) {
      var s = v == null ? '' : String(v);
      if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
      return s;
    };
    var out = [];
    if (columns) out.push(columns.map(function (c) { return esc(c.label); }).join(','));
    rows.forEach(function (r) {
      out.push(columns ? columns.map(function (c) { return esc(typeof c.value === 'function' ? c.value(r) : r[c.key]); }).join(',')
        : r.map(esc).join(','));
    });
    return out.join('\r\n');
  }

  return {
    MS_DAY: MS_DAY,
    DEFAULT_OPTIONS: DEFAULT_OPTIONS,
    DEFAULT_POLICY: DEFAULT_POLICY,
    // helpers
    num: num, norm: norm, normKey: normKey, escapeHtml: escapeHtml, clamp: clamp,
    // dates
    parseExpiry: parseExpiry, isoFromParts: isoFromParts, isoFromDate: isoFromDate,
    todayISO: todayISO, daysUntil: daysUntil, addDays: addDays, addMonths: addMonths,
    endOfMonthISO: endOfMonthISO, startOfMonthISO: startOfMonthISO, monthKey: monthKey,
    monthName: monthName, fmtDate: fmtDate, fmtMonth: fmtMonth, lastDayOfMonth: lastDayOfMonth,
    availableMonths: availableMonths,
    // classification
    classify: classify,
    // policy
    normalizePolicy: normalizePolicy, resolvePolicy: resolvePolicy, mergePolicy: mergePolicy,
    returnEligibility: returnEligibility,
    // formatting
    money: money, compactMoney: compactMoney, fmtQty: fmtQty,
    // records
    normalizeRecord: normalizeRecord, recordKey: recordKey, mergeSources: mergeSources,
    // import
    detectColumns: detectColumns, findHeaderRow: findHeaderRow,
    normalizeImportRows: normalizeImportRows, buildImportPlan: buildImportPlan,
    // queries
    filterRecords: filterRecords, sortRecords: sortRecords, summarize: summarize,
    groupBy: groupBy, companyReport: companyReport, forecastMonths: forecastMonths,
    matchesSearch: matchesSearch,
    // csv
    parseCSV: parseCSV, toCSV: toCSV
  };
});
