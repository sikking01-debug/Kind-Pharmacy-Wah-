/*!
 * Kind Pharmacy — UI toolkit for the Expired Medicines workspace.
 * Icons (inline SVG), toast, confirm, modal, drawer, and the export
 * pipeline: styled XLSX, CSV, JSON, multi-page JPEG (zipped) and printing.
 */
(function (root) {
  'use strict';
  if (root.KPUI) return;

  /* ------------------------------------------------------------------ *
   * Icons — inline SVG sprite, no network dependency
   * ------------------------------------------------------------------ */
  var ICONS = {
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>',
    clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M8 11h8M8 15h5"/>',
    hourglass: '<path d="M6 2h12M6 22h12M6 2c0 5 4 6 6 8 2-2 6-3 6-8M6 22c0-5 4-6 6-8 2 2 6 3 6 8"/>',
    boxes: '<path d="M3 7l9-4 9 4v10l-9 4-9-4V7z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
    chart: '<path d="M3 3v18h18"/><path d="M7 15v3M12 9v9M17 5v13"/>',
    alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    recycle: '<path d="M7 19H4.6a2 2 0 0 1-1.7-3l2.2-3.7"/><path d="M11 5.1 12.3 3a2 2 0 0 1 3.4 0l2.3 3.9"/><path d="M17 19h2.4a2 2 0 0 0 1.7-3l-1.2-2"/><path d="m8.5 15.5-2.3-2.3M15.5 8.5l2.3 2.3M9 19l3 2 3-2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
    printer: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
    filter: '<path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    'check-circle': '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>',
    'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    'chevron-left': '<path d="m15 18-6-6 6-6"/>',
    'chevron-right': '<path d="m9 18 6-6-6-6"/>',
    calendar: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/>',
    building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2M10 22v-3h4v3"/>',
    truck: '<path d="M1 4h13v12H1z"/><path d="M14 8h4l3 3v5h-7z"/><circle cx="5.5" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/>',
    trash: '<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
    'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
    menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
    box: '<path d="M21 8v8l-9 5-9-5V8l9-5 9 5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
    pill: '<path d="m10.5 20.5-7-7a4.95 4.95 0 0 1 7-7l7 7a4.95 4.95 0 0 1-7 7z"/><path d="m8.5 8.5 7 7"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    'file-spreadsheet': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h8M11 13v4"/>',
    'file-text': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    eye: '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>',
    sort: '<path d="M11 5h10M11 9h7M11 13h4M3 17l3 3 3-3M6 18V4"/>',
    wallet: '<path d="M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z"/><path d="M16 14h.01M2 7V5a2 2 0 0 1 2-2h13"/>',
    'trend-down': '<path d="m22 17-8.5-8.5-5 5L2 7"/><path d="M16 17h6v-6"/>',
    'trend-up': '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>'
  };

  function sprite() {
    var parts = ['<svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true">'];
    Object.keys(ICONS).forEach(function (name) {
      parts.push('<symbol id="i-' + name + '" viewBox="0 0 24 24">' + ICONS[name] + '</symbol>');
    });
    parts.push('</svg>');
    return parts.join('');
  }
  function icon(name, cls) {
    return '<svg class="icon' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  }

  /* ------------------------------------------------------------------ *
   * Toasts
   * ------------------------------------------------------------------ */
  var toastHost;
  function ensureToastHost() {
    if (!toastHost) {
      toastHost = document.createElement('div');
      toastHost.className = 'toasts';
      toastHost.setAttribute('role', 'status');
      toastHost.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastHost);
    }
    return toastHost;
  }
  function toast(title, opts) {
    opts = opts || {};
    var type = opts.type || 'info';
    var iconName = type === 'success' ? 'check-circle' : type === 'error' ? 'alert' : type === 'warning' ? 'alert' : 'info';
    var el = document.createElement('div');
    el.className = 'toast toast-' + type;
    el.innerHTML = icon(iconName) +
      '<div class="toast-body"><div class="toast-title">' + escape(title) + '</div>' +
      (opts.message ? '<div class="toast-msg">' + escape(opts.message) + '</div>' : '') +
      '</div><button class="toast-close" aria-label="Dismiss">' + icon('x', 'icon-sm') + '</button>';
    ensureToastHost().appendChild(el);
    var timer = setTimeout(remove, opts.duration || (type === 'error' ? 7000 : 4200));
    function remove() {
      clearTimeout(timer);
      el.classList.add('leaving');
      setTimeout(function () { el.remove(); }, 200);
    }
    el.querySelector('.toast-close').addEventListener('click', remove);
    return remove;
  }
  function escape(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ------------------------------------------------------------------ *
   * Modals + confirm
   * ------------------------------------------------------------------ */
  var openModals = [];
  function openModal(el, opts) {
    opts = opts || {};
    if (!el) return;
    el.classList.add('open');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.hidden = false;
    openModals.push(el);
    document.body.style.overflow = 'hidden';
    var focusTarget = el.querySelector('[autofocus]') || el.querySelector('input, select, textarea, button');
    if (focusTarget && opts.focus !== false) setTimeout(function () { try { focusTarget.focus(); } catch (e) {} }, 30);
    function onKey(e) {
      if (e.key === 'Escape' && !opts.static) { e.preventDefault(); closeModal(el); }
      if (e.key === 'Tab') trapFocus(e, el);
    }
    el._keyHandler = onKey;
    document.addEventListener('keydown', onKey);
    el.addEventListener('click', function (e) {
      if (e.target.matches('[data-close]') || e.target.classList.contains('modal-backdrop')) closeModal(el);
    });
  }
  function closeModal(el) {
    if (!el) return;
    el.classList.remove('open');
    el.hidden = true;
    var idx = openModals.indexOf(el);
    if (idx !== -1) openModals.splice(idx, 1);
    if (el._keyHandler) document.removeEventListener('keydown', el._keyHandler);
    if (!openModals.length) document.body.style.overflow = '';
    var ret = el._returnFocus;
    if (ret && ret.focus) { try { ret.focus(); } catch (e) {} }
  }
  function trapFocus(e, el) {
    var nodes = el.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
    if (!nodes.length) return;
    var first = nodes[0], last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function confirm(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var el = document.createElement('div');
      el.className = 'modal open';
      el.innerHTML =
        '<div class="modal-backdrop" data-close></div>' +
        '<div class="modal-panel" style="max-width:440px" role="document">' +
        '<div class="modal-head"><div><h3>' + escape(opts.title || 'Please confirm') + '</h3>' +
        (opts.subtitle ? '<div class="sub">' + escape(opts.subtitle) + '</div>' : '') + '</div>' +
        '<button class="modal-close" data-close aria-label="Close">' + icon('x') + '</button></div>' +
        '<div class="modal-body"><p style="font-size:13.5px;line-height:1.55;color:var(--text-soft)">' + (opts.html || escape(opts.message || '')) + '</p></div>' +
        '<div class="modal-foot">' +
        '<button class="btn btn-outline" data-act="cancel">' + escape(opts.cancelLabel || 'Cancel') + '</button>' +
        '<button class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + '" data-act="ok">' + escape(opts.confirmLabel || 'Confirm') + '</button>' +
        '</div></div>';
      document.body.appendChild(el);
      openModal(el, { focus: false });
      setTimeout(function () { el.querySelector('[data-act="ok"]').focus(); }, 40);
      function done(val) {
        closeModal(el);
        setTimeout(function () { el.remove(); }, 50);
        resolve(val);
      }
      el.querySelector('[data-act="ok"]').addEventListener('click', function () { done(true); });
      el.querySelector('[data-act="cancel"]').addEventListener('click', function () { done(false); });
      el.querySelectorAll('[data-close]').forEach(function (n) { n.addEventListener('click', function () { done(false); }); });
      el._resolve = done;
    });
  }

  /* ------------------------------------------------------------------ *
   * Files
   * ------------------------------------------------------------------ */
  function download(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1200);
  }
  function stamp() {
    var d = new Date();
    return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') +
      '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + String(d.getSeconds()).padStart(2, '0');
  }
  function safeName(s) {
    return String(s || 'export').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-').slice(0, 80);
  }

  /* ------------------------------ XLSX ------------------------------ */
  /**
   * Build a real .xlsx workbook (not a CSV in disguise).
   * columns: [{label, key, value?(row), width?, type?:'number'|'text'}]
   */
  function buildXLSX(opts, asBytes) {
    if (typeof XLSX === 'undefined') {
      toast('Excel engine unavailable', { type: 'error', message: 'The spreadsheet library did not load. Refresh the page and try again.' });
      return false;
    }
    var columns = opts.columns || [];
    var rows = opts.rows || [];
    var aoa = [];
    if (opts.title) aoa.push([opts.title]);
    var metaBits = [];
    if (opts.subtitle) metaBits.push(opts.subtitle);
    metaBits.push('Generated ' + new Date().toLocaleString());
    if (opts.meta) metaBits.push(opts.meta);
    aoa.push([metaBits.join('  ·  ')]);
    aoa.push([]);
    aoa.push(columns.map(function (c) { return c.label; }));
    var headerRowIndex = aoa.length; // 1-based index of the header row
    var numericCols = {};
    rows.forEach(function (r) {
      aoa.push(columns.map(function (c, i) {
        var v = c.value ? c.value(r) : r[c.key];
        if (c.type === 'number') {
          numericCols[i] = true;
          return v == null || v === '' ? null : Number(v);
        }
        return v == null ? '' : String(v);
      }));
    });
    if (opts.totals) {
      aoa.push(columns.map(function (c, i) {
        if (i === 0) return 'TOTAL';
        if (c.total === false) return '';
        var v = opts.totals[c.key];
        return v == null ? '' : (c.type === 'number' ? Number(v) : String(v));
      }));
    }
    var ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = columns.map(function (c, i) {
      if (c.width) return { wch: c.width };
      var max = String(c.label).length;
      rows.slice(0, 300).forEach(function (r) {
        var v = c.value ? c.value(r) : r[c.key];
        max = Math.max(max, String(v == null ? '' : v).length);
      });
      return { wch: Math.min(44, Math.max(9, max + 2)) };
    });
    var range = { s: { r: headerRowIndex - 1, c: 0 }, e: { r: aoa.length - 1, c: columns.length - 1 } };
    ws['!autofilter'] = { ref: XLSX.utils.encode_range(range) };
    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, (opts.sheetName || 'Report').slice(0, 31));
    var out = XLSX.write(wb, { bookType: 'xlsx', type: 'array', compression: true });
    if (asBytes) return new Uint8Array(out);
    download(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      (opts.filename || 'report') + '.xlsx');
    return true;
  }
  function exportXLSX(opts) { return buildXLSX(opts, false); }
  /** Same workbook, returned as bytes (used to put several files into one ZIP). Returns false if the Excel engine is missing. */
  function xlsxBytes(opts) { return buildXLSX(opts, true); }

  /** One workbook, many sheets — used for company-wise return lists. */
  function exportXLSXSheets(opts) {
    if (typeof XLSX === 'undefined') {
      toast('Excel engine unavailable', { type: 'error', message: 'The spreadsheet library did not load. Refresh the page and try again.' });
      return false;
    }
    var wb = XLSX.utils.book_new();
    var used = {};
    (opts.sheets || []).forEach(function (sheet, idx) {
      var name = String(sheet.name || ('Sheet ' + (idx + 1))).replace(/[\\/?*\[\]:]/g, ' ').slice(0, 31) || ('Sheet ' + (idx + 1));
      if (used[name]) name = (name.slice(0, 26) + ' ' + (idx + 1)).slice(0, 31);
      used[name] = true;
      var aoa = [];
      if (sheet.title) aoa.push([sheet.title]);
      var bits = [];
      if (sheet.subtitle) bits.push(sheet.subtitle);
      bits.push('Generated ' + new Date().toLocaleString());
      aoa.push([bits.join('  ·  ')]);
      aoa.push([]);
      var columns = sheet.columns || [];
      aoa.push(columns.map(function (c) { return c.label; }));
      (sheet.rows || []).forEach(function (r) {
        aoa.push(columns.map(function (c) {
          var v = c.value ? c.value(r) : r[c.key];
          if (c.type === 'number') return v == null || v === '' ? null : Number(v);
          return v == null ? '' : String(v);
        }));
      });
      if (sheet.totals) {
        aoa.push(columns.map(function (c, i) {
          if (i === 0) return 'TOTAL';
          var v = sheet.totals[c.key];
          return v == null ? '' : (c.type === 'number' ? Number(v) : String(v));
        }));
      }
      var ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = columns.map(function (c) { return { wch: c.width || 18 }; });
      ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 3, c: 0 }, e: { r: Math.max(3, aoa.length - 1), c: Math.max(0, columns.length - 1) } }) };
      XLSX.utils.book_append_sheet(wb, ws, name);
    });
    var out = XLSX.write(wb, { bookType: 'xlsx', type: 'array', compression: true });
    download(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      (opts.filename || 'report') + '.xlsx');
    return true;
  }

  function csvText(opts) {
    var columns = opts.columns || [];
    var rows = opts.rows || [];
    return '\uFEFF' + root.KPCore.toCSV(rows, columns.map(function (c) {
        return { label: c.label, key: c.key, value: c.value };
      }));
  }
  function exportCSV(opts) {
    download(new Blob([csvText(opts)], { type: 'text/csv;charset=utf-8' }), (opts.filename || 'report') + '.csv');
  }
  function csvBytes(opts) { return new TextEncoder().encode(csvText(opts)); }

  function exportJSON(data, filename) {
    download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), (filename || 'export') + '.json');
  }

  /* ------------------------------ JPEG ------------------------------ */
  function crc32(buf) {
    var table = crc32.table || (crc32.table = (function () {
      var t = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
      }
      return t;
    })());
    var crc = 0 ^ (-1);
    for (var i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xFF];
    return (crc ^ (-1)) >>> 0;
  }

  /** Minimal ZIP writer (stored entries) so multi-page JPEG exports stay one file. */
  function makeZip(files) {
    var enc = new TextEncoder();
    var chunks = [], central = [], offset = 0;
    files.forEach(function (f) {
      var nameBytes = enc.encode(f.name);
      var data = f.data;
      var crc = crc32(data);
      var local = new Uint8Array(30 + nameBytes.length);
      var dv = new DataView(local.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true);         // bit 11: file name is UTF-8
      dv.setUint16(8, 0, true);              // stored
      dv.setUint16(10, 0, true);
      dv.setUint16(12, 0, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, nameBytes.length, true);
      dv.setUint16(28, 0, true);
      local.set(nameBytes, 30);
      chunks.push(local, data);

      var cd = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);         // bit 11: file name is UTF-8
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      central.push(cd);
      offset += local.length + data.length;
    });
    var centralSize = central.reduce(function (n, c) { return n + c.length; }, 0);
    var end = new Uint8Array(22);
    var ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    return new Blob(chunks.concat(central, [end]), { type: 'application/zip' });
  }

  /**
   * Render report pages to JPEG. Each page is a self-contained A4-landscape
   * style sheet with its own header/footer, so a long list stays readable.
   */
  function renderJPEGPages(opts) {
    var columns = opts.columns || [];
    var rows = opts.rows || [];
    var rowH = 28, headH = 46, top = 160, bottom = 92, footerH = 48;
    var pageW = 1600;
    // Short lists (the usual company return list) become ONE tall image
    // instead of a zip of pages; long lists stay paginated A4-landscape.
    // opts.a4 forces fixed A4-landscape pages (needed for PDF).
    var pageH = !opts.a4 && rows.length > 0 && rows.length <= 60
      ? Math.max(1131, top + rows.length * rowH + bottom + footerH)
      : 1131;
    var maxRows = Math.max(1, Math.floor((pageH - top - bottom - footerH) / rowH));
    var pages = Math.max(1, Math.ceil(rows.length / maxRows));
    var out = [];
    // HD output: the page is laid out in a 1600-px-wide space and drawn at `scale`x
    // (default 2 => 3200 px wide), so text and lines stay sharp when zoomed or printed.
    var scalePx = opts.scale || 2;
    var jpegQuality = opts.quality || 0.95;
    var totalWidth = columns.reduce(function (n, c) { return n + (c.width || 140); }, 0);
    for (var p = 0; p < pages; p++) {
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(pageW * scalePx);
      canvas.height = Math.round(pageH * scalePx);
      var ctx = canvas.getContext('2d');
      ctx.scale(scalePx, scalePx);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, pageW, pageH);

      var fit = function (text, maxW) {
        text = String(text == null ? '' : text);
        if (ctx.measureText(text).width <= maxW) return text;
        while (text.length > 2 && ctx.measureText(text + '…').width > maxW) text = text.slice(0, -1);
        return text + '…';
      };

      // Header band
      ctx.fillStyle = '#0a2540';
      ctx.fillRect(0, 0, pageW, 104);
      ctx.fillStyle = '#0ea5e9';
      ctx.fillRect(0, 104, pageW, 5);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 34px Inter, Segoe UI, Arial, sans-serif';
      ctx.fillText(fit(opts.title || 'Expiry report', pageW - 96), 48, 52);
      ctx.font = '500 17px Inter, Segoe UI, Arial, sans-serif';
      ctx.fillStyle = '#a9c1db';
      ctx.fillText(fit((opts.subtitle || 'Kind Pharmacy') + '  ·  Generated ' + new Date().toLocaleString(), pageW - 96), 48, 80);

      // Summary line
      ctx.fillStyle = '#0f1e33';
      ctx.font = '600 17px Inter, Segoe UI, Arial, sans-serif';
      ctx.fillText(fit(opts.summary || '', pageW - 340), 48, 140);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#526073';
      ctx.fillText('Page ' + (p + 1) + ' of ' + pages, pageW - 48, 140);
      ctx.textAlign = 'left';

      var scale = Math.min(1.15, (pageW - 96) / totalWidth);
      var x = 48, y = top;
      var widths = columns.map(function (c) { return (c.width || 140) * scale; });
      var HEAD_FONT = '700 12px Inter, Segoe UI, Arial, sans-serif';
      var BODY_FONT = '400 14px Inter, Segoe UI, Arial, sans-serif';

      // Table header
      ctx.fillStyle = '#eef1f5';
      ctx.fillRect(48, y, pageW - 96, headH);
      ctx.fillStyle = '#334155';
      ctx.font = HEAD_FONT;
      columns.forEach(function (c, i) {
        var align = c.align === 'right' ? 'right' : 'left';
        ctx.textAlign = align;
        var tx = align === 'right' ? x + widths[i] - 8 : x + 8;
        ctx.fillText(fit(c.label.toUpperCase(), widths[i] - 16), tx, y + 30);
        x += widths[i];
      });
      y += headH;

      // Rows
      var slice = rows.slice(p * maxRows, (p + 1) * maxRows);
      ctx.font = BODY_FONT;
      slice.forEach(function (r, ri) {
        if (ri % 2 === 1) { ctx.fillStyle = '#f8fafc'; ctx.fillRect(48, y, pageW - 96, rowH); }
        ctx.strokeStyle = '#e8edf4';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(48, y + rowH);
        ctx.lineTo(pageW - 48, y + rowH);
        ctx.stroke();
        var xx = 48;
        columns.forEach(function (c, i) {
          var v = c.value ? c.value(r) : r[c.key];
          var align = c.align === 'right' ? 'right' : 'left';
          ctx.textAlign = align;
          ctx.fillStyle = c.color ? (c.color(r) || '#0f1e33') : '#0f1e33';
          var tx = align === 'right' ? xx + widths[i] - 8 : xx + 8;
          ctx.fillText(fit(v, widths[i] - 16), tx, y + 21);
          xx += widths[i];
        });
        y += rowH;
      });

      // Footer
      ctx.fillStyle = '#eef1f5';
      ctx.fillRect(0, pageH - 52, pageW, 52);
      ctx.fillStyle = '#526073';
      ctx.font = '500 15px Inter, Segoe UI, Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(fit(opts.footer || 'Kind Pharmacy — Expired Medicines & Returns', pageW - 280), 48, pageH - 21);
      ctx.textAlign = 'right';
      ctx.fillText(rows.length + ' record' + (rows.length === 1 ? '' : 's'), pageW - 48, pageH - 21);
      ctx.textAlign = 'left';

      out.push(canvas.toDataURL('image/jpeg', jpegQuality).split(',')[1]);
    }
    var result = out.map(function (b64) {
      var bin = atob(b64);
      var arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return arr;
    });
    result.pageW = pageW;                              // layout size
    result.pageH = pageH;
    result.pxW = Math.round(pageW * scalePx);          // real pixel size of each image
    result.pxH = Math.round(pageH * scalePx);
    return result;
  }

  /* ------------------------------ PDF ------------------------------- */
  /**
   * Build a PDF (A4 landscape width) from rendered JPEG pages — no external
   * library needed. `pages` is the array returned by renderJPEGPages (it
   * carries pageW / pageH). Returns the PDF as a Uint8Array.
   * Note: the pages are images, so text in the PDF is not selectable.
   */
  function makePDF(pages, info) {
    info = info || {};
    var enc = new TextEncoder();
    var pxW = pages.pxW || pages.pageW || 1600, pxH = pages.pxH || pages.pageH || 1131;
    var PW = 841.89;                                   // A4 landscape width in points
    var PH = Math.round(PW * pxH / pxW * 100) / 100;
    var parts = [], offsets = [], size = 0;
    function push(x) { var b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; }
    function pdfText(t) { return String(t || '').replace(/[^\x20-\x7E]/g, '').replace(/[\\()]/g, '\\$&'); }
    var n = pages.length;
    var infoNo = 3 + n * 3;
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    offsets[1] = size; push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    var kids = [];
    for (var i = 0; i < n; i++) kids.push((5 + i * 3) + ' 0 R');
    offsets[2] = size; push('2 0 obj\n<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>\nendobj\n');
    pages.forEach(function (data, i) {
      var img = 3 + i * 3, content = 4 + i * 3, page = 5 + i * 3;
      offsets[img] = size;
      push(img + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + pxW + ' /Height ' + pxH +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + data.length + ' >>\nstream\n');
      push(data);
      push('\nendstream\nendobj\n');
      var draw = 'q ' + PW + ' 0 0 ' + PH + ' 0 0 cm /Im0 Do Q';
      offsets[content] = size;
      push(content + ' 0 obj\n<< /Length ' + draw.length + ' >>\nstream\n' + draw + '\nendstream\nendobj\n');
      offsets[page] = size;
      push(page + ' 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PW + ' ' + PH + '] /Resources << /XObject << /Im0 ' + img + ' 0 R >> >> /Contents ' + content + ' 0 R >>\nendobj\n');
    });
    offsets[infoNo] = size;
    push(infoNo + ' 0 obj\n<< /Title (' + pdfText(info.title) + ') /Producer (Kind Pharmacy) /CreationDate (D:' +
      new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z) >>\nendobj\n');
    var xref = size;
    push('xref\n0 ' + (infoNo + 1) + '\n0000000000 65535 f \n');
    for (var k = 1; k <= infoNo; k++) push(String(offsets[k]).padStart(10, '0') + ' 00000 n \n');
    push('trailer\n<< /Size ' + (infoNo + 1) + ' /Root 1 0 R /Info ' + infoNo + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    var out = new Uint8Array(size), pos = 0;
    parts.forEach(function (b) { out.set(b, pos); pos += b.length; });
    return out;
  }

  function exportJPEG(opts) {
    // opts.exactName = use this file name as given (spaces allowed, no timestamp)
    var base = opts.exactName ? String(opts.exactName) : safeName(opts.filename || 'expiry-report') + '-' + stamp();
    var pageSep = opts.exactName ? ' Page ' : '-page-';
    try {
      var pages = renderJPEGPages(opts);
      if (pages.length === 1) {
        download(new Blob([pages[0]], { type: 'image/jpeg' }), base + '.jpg');
      } else {
        var files = pages.map(function (data, i) {
          return { name: base + pageSep + (i + 1) + '.jpg', data: data };
        });
        download(makeZip(files), base + (opts.exactName ? '' : '-jpeg') + '.zip');
      }
      return true;
    } catch (e) {
      console.error(e);
      toast('JPEG export failed', { type: 'error', message: String(e.message || e) });
      return false;
    }
  }

  /* ------------------------------ Print ----------------------------- */
  function printDocument(opts) {
    var html = opts.html;
    var frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
    document.body.appendChild(frame);
    var doc = frame.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();
    var cleanup = function () { setTimeout(function () { frame.remove(); }, 1500); };
    frame.onload = function () {
      setTimeout(function () {
        try {
          frame.contentWindow.focus();
          frame.contentWindow.print();
        } catch (e) {
          console.error(e);
          toast('Could not open the print dialog', { type: 'error', message: String(e.message || e) });
        }
        cleanup();
      }, 350);
    };
    // If the document is already complete (about:blank), trigger manually.
    setTimeout(function () {
      if (frame.contentWindow.document.readyState === 'complete' && !frame._printed) {
        frame._printed = true;
        try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) {}
        cleanup();
      }
    }, 900);
  }

  function reportHTML(opts) {
    var css = '@page{size:' + (opts.orientation || 'landscape') + ';margin:10mm}' +
      'body{font-family:Inter,Segoe UI,Arial,sans-serif;color:#0f1e33;margin:0;padding:0}' +
      'h1{font-size:19px;margin:0 0 2px;color:#0a2540}' +
      '.sub{font-size:11px;color:#526073;margin-bottom:10px}' +
      '.meta{display:flex;justify-content:space-between;font-size:10.5px;color:#526073;border-bottom:2px solid #0ea5e9;padding-bottom:6px;margin-bottom:10px}' +
      '.cards{display:flex;gap:8px;margin:0 0 10px;flex-wrap:wrap}' +
      '.c{border:1px solid #e2e8f0;border-radius:8px;padding:6px 10px;min-width:110px}' +
      '.c .l{font-size:9px;text-transform:uppercase;letter-spacing:.05em;color:#64748b;font-weight:700}' +
      '.c .v{font-size:14px;font-weight:800;color:#0a2540}' +
      'table{width:100%;border-collapse:collapse;font-size:9.5px}' +
      'thead th{background:#0a2540;color:#fff;text-align:left;padding:5px 6px;font-size:8.5px;text-transform:uppercase;letter-spacing:.04em}' +
      'tbody td{padding:4px 6px;border-bottom:1px solid #e8edf4;vertical-align:top}' +
      'tbody tr:nth-child(even){background:#f8fafc}' +
      'tr{break-inside:avoid}' +
      '.r{text-align:right}' +
      '.tot td{font-weight:800;border-top:2px solid #0a2540;background:#eef1f5}' +
      'h2{font-size:12px;margin:12px 0 4px;color:#0a2540;border-left:3px solid #0ea5e9;padding-left:6px}' +
      '.pb{break-before:page;page-break-before:always}' +
      '.foot{margin-top:10px;font-size:9px;color:#64748b;display:flex;justify-content:space-between;border-top:1px solid #e2e8f0;padding-top:5px}' +
      '@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}';
    var head = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + escape(opts.title || 'Report') + '</title><style>' + css + '</style></head><body>';
    var header = '<h1>' + escape(opts.heading || opts.title || 'Kind Pharmacy') + '</h1>' +
      '<div class="sub">' + escape(opts.subtitle || '') + '</div>' +
      '<div class="meta"><span>' + escape(opts.metaLeft || 'Kind Pharmacy') + '</span><span>' +
      escape(opts.metaRight || ('Generated ' + new Date().toLocaleString())) + '</span></div>';
    var cards = '';
    if (opts.cards && opts.cards.length) {
      cards = '<div class="cards">' + opts.cards.map(function (c) {
        return '<div class="c"><div class="l">' + escape(c.label) + '</div><div class="v">' + escape(c.value) + '</div></div>';
      }).join('') + '</div>';
    }
    var body = opts.body || '';
    var foot = '<div class="foot"><span>' + escape(opts.footerLeft || 'Kind Pharmacy — Expiry & Returns') + '</span><span>' + escape(opts.footerRight || '') + '</span></div>';
    return head + header + cards + body + foot + '</body></html>';
  }

  /* ------------------------------------------------------------------ *
   * Small DOM helpers
   * ------------------------------------------------------------------ */
  function el(tag, attrs, html) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'class') n.className = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else if (k.indexOf('on') === 0) n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    if (html != null) n.innerHTML = html;
    return n;
  }
  function debounce(fn, wait) {
    var t;
    return function () {
      var args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, wait);
    };
  }
  function buttonLoading(btn, loading, label) {
    if (!btn) return;
    if (loading) {
      btn._label = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner" style="width:14px;height:14px;border:2px solid rgba(255,255,255,.4);border-top-color:#fff;border-radius:50%;display:inline-block;animation:spin .7s linear infinite"></span>' + (label ? ' ' + escape(label) : '');
    } else {
      btn.disabled = false;
      if (btn._label) btn.innerHTML = btn._label;
    }
  }

  root.KPUI = {
    icons: ICONS,
    sprite: sprite,
    icon: icon,
    escape: escape,
    toast: toast,
    confirm: confirm,
    openModal: openModal,
    closeModal: closeModal,
    download: download,
    stamp: stamp,
    safeName: safeName,
    exportXLSX: exportXLSX,
    exportXLSXSheets: exportXLSXSheets,
    xlsxBytes: xlsxBytes,
    csvBytes: csvBytes,
    exportCSV: exportCSV,
    exportJSON: exportJSON,
    exportJPEG: exportJPEG,
    renderJPEGPages: renderJPEGPages,
    makeZip: makeZip,
    makePDF: makePDF,
    printDocument: printDocument,
    reportHTML: reportHTML,
    el: el,
    debounce: debounce,
    buttonLoading: buttonLoading
  };
})(typeof window !== 'undefined' ? window : globalThis);
