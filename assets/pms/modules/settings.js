/** Settings: store profile, operational rules, data health and backup. */
(function (root) {
  'use strict';
  var PMS = root.PMS, K = root.KPCore, D = PMS.data, C = PMS.commerce;
  var S = PMS.shell, U = root.KPUI;
  var state = { tab: 'store' };
  var viewRef = null;

  function render(view, params) {
    viewRef = view;
    if (params && params.tab) state.tab = params.tab;
    var cfg = D.settings.get();
    var tabs = [['store', 'Store profile'], ['operations', 'Operations'], ['data', 'Data & backup'], ['legacy', 'Legacy tools']];

    view.innerHTML =
      '<div class="page-head"><div><div class="eyebrow">' + S.icon('settings', 'icon-sm') + ' System</div>' +
      '<h2>Settings</h2><p class="lede">Store details, sales rules and a complete backup of the pharmacy data.</p></div>' +
      '<div class="head-actions"><button class="btn btn-outline" id="setBackup">' + S.icon('save') + ' Backup now</button>' +
      (state.tab === 'data' || state.tab === 'legacy' ? '' : '<button class="btn btn-primary" id="setSave">' + S.icon('check') + ' Save settings</button>') +
      '</div></div>' +
      '<div class="tabs" role="tablist">' + tabs.map(function (t) {
        return '<button class="tab" role="tab" data-set-tab="' + t[0] + '" aria-selected="' + (state.tab === t[0]) + '">' + t[1] + '</button>';
      }).join('') + '</div>' +
      '<div id="setBody"></div>';

    view.querySelectorAll('[data-set-tab]').forEach(function (b) {
      b.addEventListener('click', function () { state.tab = b.dataset.setTab; render(view); });
    });
    document.getElementById('setBackup').addEventListener('click', function () {
      U.exportJSON(D.backup.export(), 'kind-pms-backup-' + U.stamp());
      U.toast('Backup downloaded', { type: 'success', message: 'Store it somewhere safe.' });
    });

    var body = document.getElementById('setBody');
    if (state.tab === 'store') body.innerHTML = storeForm(cfg);
    else if (state.tab === 'operations') body.innerHTML = operationsForm(cfg);
    else if (state.tab === 'data') { body.innerHTML = dataPanel(); bindData(); return; }
    else { body.innerHTML = legacyPanel(); return; }
    bindForm(view);
  }

  function storeForm(cfg) {
    return '<div class="settings-grid"><div class="card"><div class="card-head"><div><h3>Store profile</h3><div class="hint">Printed on every receipt and report</div></div></div>' +
      '<div class="card-pad"><div class="form-grid">' +
      field('setStoreName', 'Pharmacy name', cfg.store.name, 'full') +
      field('setTagline', 'Tagline', cfg.store.tagline, 'full') +
      field('setAddress', 'Address', cfg.store.address, 'full') +
      field('setPhone', 'Phone', cfg.store.phone) +
      field('setLicense', 'Drug license no.', cfg.store.license) +
      field('setTaxId', 'Tax / NTN', cfg.store.taxId) +
      '</div></div></div>' +
      '<div class="card"><div class="card-head"><div><h3>Receipt</h3><div class="hint">Shown at the bottom of printed receipts</div></div></div>' +
      '<div class="card-pad"><div class="field"><label for="setFooter">Receipt footer</label><input class="input" id="setFooter" value="' + S.esc(cfg.receiptFooter) + '"></div>' +
      '<div class="callout callout-info" style="margin-top:12px">' + S.icon('info') + '<div>The receipt header uses the store name, address, phone and license above. Changes apply to the next printed receipt.</div></div></div></div></div>';
  }

  function operationsForm(cfg) {
    return '<div class="settings-grid"><div class="card"><div class="card-head"><div><h3>Sales &amp; stock rules</h3><div class="hint">How the counter behaves</div></div></div>' +
      '<div class="card-pad"><div class="form-grid">' +
      '<div class="field"><label for="setCurrency">Currency symbol</label><input class="input" id="setCurrency" value="' + S.esc(cfg.currencySymbol) + '"></div>' +
      '<div class="field"><label for="setInvoicePrefix">Invoice prefix</label><input class="input" id="setInvoicePrefix" value="' + S.esc(cfg.invoicePrefix) + '"></div>' +
      '<div class="field"><label for="setLowStock">Low stock threshold (units)</label><input class="input" id="setLowStock" type="number" min="0" value="' + cfg.lowStockThreshold + '"></div>' +
      '<div class="field"><label for="setExpiry">Expiry warning (days)</label><input class="input" id="setExpiry" type="number" min="1" max="730" value="' + cfg.expiryWarningDays + '"></div>' +
      '<div class="field"><label for="setCreditLimit">Default credit limit (0 = none)</label><input class="input" id="setCreditLimit" type="number" min="0" value="' + cfg.creditLimit + '"></div>' +
      '<div class="field"><label for="setPolicy">When stock is short</label><select class="select" id="setPolicy">' +
      [['warn', 'Warn but allow the sale'], ['strict', 'Block the sale'], ['off', 'Ignore stock checks']].map(function (o) {
        return '<option value="' + o[0] + '"' + (cfg.stockPolicy === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><label for="setTaxEnabled">Tax</label><select class="select" id="setTaxEnabled"><option value="no"' + (!cfg.taxEnabled ? ' selected' : '') + '>Not applicable</option><option value="yes"' + (cfg.taxEnabled ? ' selected' : '') + '>Apply sales tax</option></select></div>' +
      '<div class="field"><label for="setTaxRate">Tax rate (%)</label><input class="input" id="setTaxRate" type="number" min="0" max="100" step="0.01" value="' + cfg.taxRate + '"></div>' +
      '</div>' +
      '<label class="check" style="margin-top:12px"><input type="checkbox" id="setPriceEdit"' + (cfg.allowPriceEdit ? ' checked' : '') + '> Allow the cashier to edit a line price</label>' +
      '<div class="callout callout-info" style="margin-top:12px">' + S.icon('info') + '<div><strong>Stock policy.</strong> “Warn” keeps billing usable while batch data is incomplete; every untracked unit is flagged on the sale. “Block” is strictest. Expired batches are never sold in any mode.</div></div>' +
      '</div></div>' +
      '<div class="card"><div class="card-head"><div><h3>Current rules</h3><div class="hint">Summary</div></div></div><div class="card-pad">' +
      '<div class="data-row"><span>Invoice format</span><strong>' + S.esc(cfg.invoicePrefix) + '-YYYYMM-0001</strong></div>' +
      '<div class="data-row"><span>Low stock alert</span><strong>' + cfg.lowStockThreshold + ' units</strong></div>' +
      '<div class="data-row"><span>Expiry warning</span><strong>' + cfg.expiryWarningDays + ' days</strong></div>' +
      '<div class="data-row"><span>Credit limit</span><strong>' + (cfg.creditLimit ? S.money(cfg.creditLimit) : 'No limit') + '</strong></div>' +
      '<div class="data-row"><span>Sales tax</span><strong>' + (cfg.taxEnabled ? cfg.taxRate + '%' : 'Off') + '</strong></div>' +
      '</div></div></div>';
  }

  function dataPanel() {
    var counts = {
      catalog: D.catalog.count(),
      batches: D.stock.all().length,
      sales: C.sales().length,
      purchases: C.purchases().length,
      customers: D.customers.all().length,
      suppliers: D.suppliers.all().length,
      returns: D.read(D.KEYS.companyReturns, []).length,
      payments: D.payments.all().length
    };
    var batches = D.stock.all();
    var missingExpiry = batches.filter(function (b) { return !b.expiry && K.num(b.quantity, 0) > 0; }).length;
    var duplicates = {};
    batches.forEach(function (b) { var k = K.normKey(b.name) + '|' + K.normKey(b.batch); duplicates[k] = (duplicates[k] || 0) + 1; });
    var dupCount = Object.keys(duplicates).filter(function (k) { return duplicates[k] > 1; }).length;
    var virtuals = D.catalog.all().filter(function (m) { return m.virtual; }).length;
    var audit = D.audit.list(30);
    return '<div class="settings-grid"><div class="card"><div class="card-head"><div><h3>Data health</h3><div class="hint">What is stored on this device</div></div></div><div class="card-pad">' +
      '<div class="data-row"><span>Catalog medicines</span><strong>' + counts.catalog + '</strong></div>' +
      '<div class="data-row"><span>Stock batches</span><strong>' + counts.batches + '</strong></div>' +
      '<div class="data-row"><span>Sales invoices</span><strong>' + counts.sales + '</strong></div>' +
      '<div class="data-row"><span>Purchase invoices</span><strong>' + counts.purchases + '</strong></div>' +
      '<div class="data-row"><span>Customers</span><strong>' + counts.customers + '</strong></div>' +
      '<div class="data-row"><span>Suppliers</span><strong>' + counts.suppliers + '</strong></div>' +
      '<div class="data-row"><span>Company returns</span><strong>' + counts.returns + '</strong></div>' +
      '<div class="data-row"><span>Payments</span><strong>' + counts.payments + '</strong></div>' +
      '<div class="data-row"><span>Batches missing expiry</span><strong class="' + (missingExpiry ? 'text-warning' : 'text-success') + '">' + missingExpiry + '</strong></div>' +
      '<div class="data-row"><span>Possible duplicate batches</span><strong class="' + (dupCount ? 'text-warning' : 'text-success') + '">' + dupCount + '</strong></div>' +
      '<div class="data-row"><span>Uncatalogued stock items</span><strong>' + virtuals + '</strong></div>' +
      '<div class="data-row"><span>Storage used</span><strong>' + storageSize() + '</strong></div>' +
      '</div></div>' +
      '<div class="card"><div class="card-head"><div><h3>Backup &amp; restore</h3><div class="hint">Full backup (JSON) · or load medicines / stock from your own Excel sheet</div></div></div><div class="card-pad">' +
      '<div class="callout callout-warning">' + S.icon('alert') + '<div>Restoring replaces the data on this device. Export a backup first — the file contains catalog, stock, sales, purchases, parties, returns and settings.</div></div>' +
      '<div class="row" style="margin-top:12px"><button class="btn btn-primary" id="dataBackup">' + S.icon('download') + ' Download backup</button>' +
      '<button class="btn btn-outline" id="dataRestore">' + S.icon('upload') + ' Restore from file</button>' +
      '<input type="file" id="dataFile" accept=".json,.xlsx,.xls,.xlsm,.csv" hidden></div>' +
      '<div class="help" style="margin-top:8px"><strong>JSON</strong> = a full backup made by this app (replaces everything on this device). <strong>Excel / CSV</strong> = your own medicine list or stock sheet: the columns are matched for you, you see a preview, and it is <em>added</em> to your data.</div>' +
      '<div class="divider" style="margin:14px 0"></div>' +
      '<div class="form-section-title">Audit trail</div>' +
      '<div class="table-wrap" style="max-height:260px;border:1px solid var(--gray-200);border-radius:10px"><table class="grid"><thead><tr><th>When</th><th>Action</th><th>Details</th></tr></thead><tbody>' +
      (audit.length ? audit.map(function (a) {
        return '<tr><td>' + S.dateTime(a.at) + '</td><td class="mono">' + S.esc(a.action) + '</td><td>' + S.esc(JSON.stringify(a.meta || {}).slice(0, 90)) + '</td></tr>';
      }).join('') : '<tr><td colspan="3" class="muted" style="padding:12px">No activity recorded yet.</td></tr>') +
      '</tbody></table></div></div></div></div>';
  }

  function storageSize() {
    var bytes = 0;
    Object.keys(D.KEYS).forEach(function (k) {
      var v = root.localStorage.getItem(D.KEYS[k]);
      if (v) bytes += v.length * 2;
    });
    return bytes > 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
  }

  function legacyPanel() {
    return '<div class="settings-grid"><div class="card"><div class="card-head"><div><h3>Legacy tools</h3><div class="hint">The original pages, still working against the same data</div></div></div><div class="card-pad">' +
      '<div class="legacy-list">' +
      legacy('Classic_Dashboard.html', 'grid', 'Classic dashboard', 'Original overview page') +
      legacy('POS.html', 'cart', 'Classic POS', 'Original billing screen') +
      legacy('Expired_Medicines.html', 'recycle', 'Expiry &amp; returns', 'Company return workspace') +
      legacy('Expiry_Check.html', 'hourglass', 'Expiry tracker', 'Batch expiry list') +
      legacy('New_Stock_Expiry_Check.html', 'package', 'New stock check', 'Intake and stock ledger') +
      legacy('Kind_Pharmacy_Demand_Creator.html', 'clipboard', 'Demand creator', 'Supplier order lists') +
      legacy('Reports.html', 'chart', 'Classic reports', 'Sales and stock reports') +
      '</div>' +
      '<div class="callout callout-info" style="margin-top:14px">' + S.icon('info') + '<div>These pages read and write the same browser storage as Kind PMS. They are kept for continuity while the new application covers the same workflows.</div></div>' +
      '</div></div>' +
      '<div class="card"><div class="card-head"><div><h3>About</h3><div class="hint">Version information</div></div></div><div class="card-pad">' +
      '<div class="data-row"><span>Application</span><strong>Kind PMS</strong></div>' +
      '<div class="data-row"><span>Version</span><strong>2.0</strong></div>' +
      '<div class="data-row"><span>Storage</span><strong>Local-first (browser)</strong></div>' +
      '<div class="data-row"><span>Cloud sync</span><strong>' + (root.KP_CLOUD_URL ? 'Configured' : 'Offline only') + '</strong></div>' +
      '<div class="data-row"><span>Backend</span><strong>Google Apps Script</strong></div>' +
      '</div></div></div>';
  }

  function legacy(href, icon, title, sub) {
    return '<a href="' + href + '">' + S.icon(icon, 'icon-sm') + '<span><strong style="display:block;font-size:12px">' + title + '</strong><span style="font-weight:400;color:var(--text-soft);font-size:10.5px">' + sub + '</span></span></a>';
  }

  function field(id, label, value, cls) {
    return '<div class="field ' + (cls || '') + '"><label for="' + id + '">' + S.esc(label) + '</label><input class="input" id="' + id + '" value="' + S.esc(value || '') + '"></div>';
  }

  function bindForm(view) {
    var save = document.getElementById('setSave');
    if (!save) return;
    save.addEventListener('click', function () {
      var cfg = D.settings.get();
      if (state.tab === 'store') {
        D.settings.save({
          store: {
            name: document.getElementById('setStoreName').value.trim() || 'Kind Pharmacy',
            tagline: document.getElementById('setTagline').value.trim(),
            address: document.getElementById('setAddress').value.trim(),
            phone: document.getElementById('setPhone').value.trim(),
            license: document.getElementById('setLicense').value.trim(),
            taxId: document.getElementById('setTaxId').value.trim()
          },
          receiptFooter: document.getElementById('setFooter').value.trim()
        });
      } else {
        D.settings.save({
          currencySymbol: document.getElementById('setCurrency').value.trim() || 'Rs',
          invoicePrefix: document.getElementById('setInvoicePrefix').value.trim() || 'INV',
          lowStockThreshold: K.num(document.getElementById('setLowStock').value, 10),
          expiryWarningDays: K.num(document.getElementById('setExpiry').value, 90),
          creditLimit: K.num(document.getElementById('setCreditLimit').value, 0),
          stockPolicy: document.getElementById('setPolicy').value,
          taxEnabled: document.getElementById('setTaxEnabled').value === 'yes',
          taxRate: K.num(document.getElementById('setTaxRate').value, 0),
          allowPriceEdit: document.getElementById('setPriceEdit').checked
        });
      }
      var cfg2 = D.settings.get();
      document.getElementById('sideStoreName').textContent = cfg2.store.name;
      U.toast('Settings saved', { type: 'success' });
      render(view);
    });
  }

  function bindData() {
    document.getElementById('dataBackup').addEventListener('click', function () {
      U.exportJSON(D.backup.export(), 'kind-pms-backup-' + U.stamp());
      U.toast('Backup downloaded', { type: 'success' });
    });
    var file = document.getElementById('dataFile');
    document.getElementById('dataRestore').addEventListener('click', function () { file.click(); });
    file.addEventListener('change', function () {
      if (!file.files || !file.files[0]) return;
      var picked = file.files[0];
      if (/\.(xlsx|xlsm|xls|csv)$/i.test(picked.name)) {      // a spreadsheet: import (merge), with preview
        file.value = '';
        openImport(picked);
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var payload = JSON.parse(reader.result);
          U.confirm({
            title: 'Restore this backup?',
            message: 'All current data on this device will be replaced by the backup contents. This cannot be undone.',
            danger: true, confirmLabel: 'Restore backup'
          }).then(function (ok) {
            if (!ok) return;
            try {
              D.backup.import(payload);
              U.toast('Backup restored', { type: 'success', message: 'Reloading…' });
              setTimeout(function () { location.reload(); }, 600);
            } catch (e) {
              U.toast('Restore failed', { type: 'error', message: e.message });
            }
          });
        } catch (e) {
          U.toast('Not a valid backup file', { type: 'error', message: e.message });
        }
      };
      reader.readAsText(picked);
      file.value = '';
    });
  }

  /* ------------------------------------------------------------------ *
   * Import medicines / stock from the user's own Excel or CSV sheet
   * ------------------------------------------------------------------ */
  function colLetter(i) {
    var s = '';
    for (i = i + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
    return s;
  }

  function openImport(file) {
    var I = PMS.importer;
    if (!I) { U.toast('Import is not available', { type: 'error', message: 'importer.js did not load — refresh the page and try again.' }); return; }
    var reader = new FileReader();
    reader.onerror = function () { U.toast('Could not read the file', { type: 'error' }); };
    reader.onload = function () {
      var models;
      try { models = I.parseWorkbook(new Uint8Array(reader.result)); }
      catch (e) { U.toast('Could not read this file', { type: 'error', message: e.message }); return; }
      models = models.filter(function (m) { return m.rowCount > 0; });
      if (!models.length) { U.toast('The file has no rows', { type: 'warning' }); return; }
      showImportDialog(file, models);
    };
    reader.readAsArrayBuffer(file);
  }

  function showImportDialog(file, models) {
    var I = PMS.importer;
    var st = { mi: 0, mapping: {}, opts: {} };
    // start on the sheet that looks most like a medicine / stock list
    var best = -1;
    models.forEach(function (m, i) { if (m.hasName && (best === -1 || m.rowCount > models[best].rowCount)) best = i; });
    st.mi = best === -1 ? 0 : best;

    function chooseModel(i) {
      st.mi = i;
      var m = models[i];
      st.mapping = Object.assign({}, m.mapping);
      var hasQty = m.mapping.quantity !== -1;
      st.opts = {
        priceBasis: m.guess.priceBasis, qtyBasis: m.guess.qtyBasis,
        loadMedicines: true, loadStock: hasQty,
        addNew: true, updateExisting: !hasQty || m.mapping.invoiceDate !== -1,   // a plain list, or a sheet with invoice dates, is meant to update prices
        existing: 'set',
        skipIfHasStock: hasQty && m.mapping.batch === -1 && m.mapping.expiry === -1,
        backup: true
      };
    }
    chooseModel(st.mi);

    var el = document.createElement('div');
    el.className = 'modal open';
    el.innerHTML = '<div class="modal-backdrop" data-close></div><div class="modal-panel wide">' +
      '<div class="modal-head"><div><h3>Import from Excel</h3><div class="sub">' + S.esc(file.name) + '</div></div>' +
      '<button class="modal-close" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="modal-body" id="impBody"></div>' +
      '<div class="modal-foot"><label class="check" style="margin-right:auto"><input type="checkbox" id="impBackup" checked> Download a backup copy first</label>' +
      '<button class="btn btn-outline" data-close>Cancel</button>' +
      '<button class="btn btn-primary" id="impGo">' + S.icon('upload') + ' Import</button></div></div>';
    document.body.appendChild(el);
    U.openModal(el);
    function destroy() { U.closeModal(el); setTimeout(function () { el.remove(); }, 50); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', destroy); });

    var plan = null, prev = null;

    function body() {
      var m = models[st.mi], o = st.opts, hasQty = st.mapping.quantity !== -1;
      var colOptions = function (sel) {
        return '<option value="-1"' + (sel === -1 ? ' selected' : '') + '>— not in my file —</option>' + m.headers.map(function (h, i) {
          return '<option value="' + i + '"' + (sel === i ? ' selected' : '') + '>' + colLetter(i) + ' · ' + S.esc(h || '(no heading)') + '</option>';
        }).join('');
      };
      return '' +
        (models.length > 1 ? '<div class="field" style="margin-bottom:12px"><label for="impSheet">Sheet</label><select class="select" id="impSheet">' +
          models.map(function (x, i) { return '<option value="' + i + '"' + (i === st.mi ? ' selected' : '') + '>' + S.esc(x.sheet) + ' (' + x.rowCount + ' rows)</option>'; }).join('') + '</select></div>' : '') +
        '<div class="form-section-title">1 · Match your columns <span class="muted" style="font-weight:400">(found automatically — change any that look wrong)</span></div>' +
        '<div class="form-grid">' + I.FIELDS.map(function (f) {
          return '<div class="field"><label for="impMap_' + f.key + '">' + f.label + (f.required ? ' *' : '') + '</label><select class="select" id="impMap_' + f.key + '" data-map="' + f.key + '">' + colOptions(st.mapping[f.key]) + '</select></div>';
        }).join('') + '</div>' +
        '<div class="form-section-title" style="margin-top:16px">2 · How are the numbers written in your file?</div>' +
        '<div class="form-grid">' +
        '<div class="field"><label for="impPrice">Cost and retail prices are</label><select class="select" id="impPrice"><option value="unit"' + (o.priceBasis === 'unit' ? ' selected' : '') + '>per unit (one tablet / piece)</option><option value="pack"' + (o.priceBasis === 'pack' ? ' selected' : '') + '>per pack</option></select></div>' +
        '<div class="field"><label for="impQtyBasis">Quantity / stock is counted in</label><select class="select" id="impQtyBasis"' + (hasQty ? '' : ' disabled') + '><option value="unit"' + (o.qtyBasis === 'unit' ? ' selected' : '') + '>units</option><option value="pack"' + (o.qtyBasis === 'pack' ? ' selected' : '') + '>packs</option></select></div>' +
        '</div>' +
        '<div class="help">Everything is stored per unit. “Per pack” needs a pack size (from your sheet, or from the medicine if it is already in your catalog).</div>' +
        '<div class="form-section-title" style="margin-top:16px">3 · What should be loaded?</div>' +
        '<div style="display:grid;gap:6px">' +
        '<label class="check"><input type="checkbox" id="impLoadMeds"' + (o.loadMedicines ? ' checked' : '') + '> Medicines (catalog)</label>' +
        '<div style="margin-left:24px;display:grid;gap:4px' + (o.loadMedicines ? '' : ';opacity:.5') + '">' +
        '<label class="check"><input type="checkbox" id="impAddNew"' + (o.addNew ? ' checked' : '') + (o.loadMedicines ? '' : ' disabled') + '> Add medicines that are not in the catalog yet</label>' +
        '<label class="check"><input type="checkbox" id="impUpdate"' + (o.updateExisting ? ' checked' : '') + (o.loadMedicines ? '' : ' disabled') + '> Update the details of medicines already in the catalog (only the columns you matched).' + (st.mapping.invoiceDate !== -1 ? ' <span class="muted">A price changes only if the invoice date in your file is not older than the date of the price already in the system.</span>' : '') + '</label></div>' +
        '<label class="check"><input type="checkbox" id="impLoadStock"' + (o.loadStock ? ' checked' : '') + (hasQty ? '' : ' disabled') + '> Stock (batches with quantity)' + (hasQty ? '' : ' <span class="muted">— match a Quantity column to enable</span>') + '</label>' +
        (hasQty && o.loadStock ? '<div style="margin-left:24px;display:grid;gap:6px">' +
          '<div class="field" style="max-width:420px"><label for="impExisting">If the same medicine + batch + expiry is already in stock</label><select class="select" id="impExisting">' +
          '<option value="set"' + (o.existing === 'set' ? ' selected' : '') + '>Set the quantity to the file’s value (safe to import twice)</option>' +
          '<option value="add"' + (o.existing === 'add' ? ' selected' : '') + '>Add the file’s quantity on top</option>' +
          '<option value="skip"' + (o.existing === 'skip' ? ' selected' : '') + '>Leave it alone</option></select></div>' +
          (st.mapping.batch === -1 && st.mapping.expiry === -1 ? '<label class="check"><input type="checkbox" id="impSkipHas"' + (o.skipIfHasStock ? ' checked' : '') + '> Skip medicines that already have stock <span class="muted">(your file has no batch / expiry, so it is treated as opening stock)</span></label>' : '') +
          '</div>' : '') +
        '</div>' +
        '<div class="form-section-title" style="margin-top:16px">4 · Preview <span class="muted" style="font-weight:400">— nothing is changed until you press Import</span></div>' +
        '<div id="impPreview"></div>';
    }

    function readControls() {
      var q = function (id) { return el.querySelector('#' + id); };
      el.querySelectorAll('[data-map]').forEach(function (sel) { st.mapping[sel.dataset.map] = +sel.value; });
      var o = st.opts;
      if (q('impPrice')) o.priceBasis = q('impPrice').value;
      if (q('impQtyBasis')) o.qtyBasis = q('impQtyBasis').value;
      if (q('impLoadMeds')) o.loadMedicines = q('impLoadMeds').checked;
      if (q('impAddNew')) o.addNew = q('impAddNew').checked;
      if (q('impUpdate')) o.updateExisting = q('impUpdate').checked;
      if (q('impLoadStock')) o.loadStock = q('impLoadStock').checked && st.mapping.quantity !== -1;
      if (q('impExisting')) o.existing = q('impExisting').value;
      if (q('impSkipHas')) o.skipIfHasStock = q('impSkipHas').checked;
    }

    function num(n) { return Number(n || 0).toLocaleString(); }
    function renderPreview() {
      var box = el.querySelector('#impPreview'), go = el.querySelector('#impGo');
      var m = models[st.mi], o = st.opts;
      if (st.mapping.name === -1) {
        box.innerHTML = '<div class="callout callout-warning">' + S.icon('alert') + '<div>Choose which column holds the <strong>medicine name</strong> (step 1).</div></div>';
        go.disabled = true; plan = null; return;
      }
      plan = I.buildPlan(m, st.mapping, o);
      prev = I.preview(plan, o);
      var lines = [], changes = 0;
      if (prev.catalog) {
        var c = prev.catalog; changes += c.added + c.updated;
        lines.push('<li><strong>Medicines:</strong> ' + num(c.added) + ' new · ' + num(c.updated) + ' updated · ' + num(c.unchanged) + ' already up to date' + (c.skipped ? ' · ' + num(c.skipped) + ' left as they are' : '') + '</li>');
        if (c.olderIgnored) lines.push('<li>' + num(c.olderIgnored) + ' medicine(s): the price in your file is from an <strong>older invoice</strong> than the price already in the system, so their prices are left as they are.</li>');
      }
      if (prev.stock) {
        var s = prev.stock; changes += s.created + s.updated;
        lines.push('<li><strong>Stock:</strong> ' + num(s.created) + ' new batches · ' + num(s.updated) + ' changed · ' + num(s.unchanged) + ' unchanged' + (s.skipped ? ' · ' + num(s.skipped) + ' skipped' : '') +
          ' → <strong>' + (s.unitsDelta >= 0 ? '+' : '') + num(Math.round(s.unitsDelta * 100) / 100) + ' units</strong></li>');
      }
      if (plan.stats.hasStockSkipped) lines.push('<li>' + num(plan.stats.hasStockSkipped) + ' medicine(s) already have stock and were skipped.</li>');
      var notes = '';
      if (plan.hasStock && (plan.stats.noBatch || plan.stats.noExpiry)) {
        notes += '<div class="callout callout-warning" style="margin-top:8px">' + S.icon('alert') + '<div>' + num(Math.max(plan.stats.noBatch, plan.stats.noExpiry)) +
          ' stock line(s) have no batch number or no expiry date. They are still loaded, but they will not show up in expiry reports until a date is added.</div></div>';
      }
      var warn = plan.warnings.filter(function (w) { return w.row > 0 || true; });
      var warnHtml = warn.length ? '<details style="margin-top:8px"><summary>' + num(warn.length) + ' note' + (warn.length === 1 ? '' : 's') + ' about your file</summary>' +
        '<div style="max-height:150px;overflow:auto;font-size:12px;margin-top:6px">' + warn.slice(0, 60).map(function (w) { return '<div>' + (w.row ? 'Row ' + w.row + ': ' : '') + S.esc(w.msg) + '</div>'; }).join('') +
        (warn.length > 60 ? '<div class="muted">… and ' + (warn.length - 60) + ' more</div>' : '') + '</div></details>' : '';
      // price changes: what will go from old to new (the newest invoice date wins)
      var priceHtml = '';
      if (prev.catalog && prev.catalog.changes && prev.catalog.changes.length) {
        var ch = prev.catalog.changes;
        priceHtml = '<details open style="margin-top:8px"><summary><strong>' + num(ch.length) + ' price change' + (ch.length === 1 ? '' : 's') + '</strong>' +
          (ch.length >= 50 ? ' (first 50 shown)' : '') + ' — batches already on your shelf keep their old selling price</summary>' +
          '<div style="max-height:150px;overflow:auto;font-size:12px;margin-top:6px">' + ch.map(function (x) {
            return '<div>' + S.esc(x.name) + ' · ' + (x.field === 'retail' ? 'retail' : 'cost') + ' ' + S.money(x.from) + ' → <strong>' + S.money(x.to) + '</strong></div>';
          }).join('') + '</div></details>';
      }
      if (st.mapping.invoiceDate !== -1 && plan.stats.rows > plan.stats.dated) {
        notes += '<div class="callout callout-warning" style="margin-top:8px">' + S.icon('alert') + '<div>' + num(plan.stats.rows - plan.stats.dated) + ' row(s) have no readable invoice date. Dated rows always win over undated ones when deciding the current price.</div></div>';
      }
      var sample = plan.hasStock && o.loadStock !== false ? plan.stock : plan.medicines;
      var sampleHtml = sample.length ? '<div class="table-wrap" style="margin-top:10px;border:1px solid var(--gray-200);border-radius:10px"><table class="grid"><thead><tr><th>Medicine</th>' +
        (plan.hasStock && o.loadStock !== false ? '<th>Batch</th><th>Expiry</th><th class="num">Qty (units)</th><th class="num">Cost / unit</th>' : '<th>Company</th><th class="num">Pack</th><th class="num">Cost / unit</th><th class="num">Retail / unit</th>') +
        '</tr></thead><tbody>' + sample.slice(0, 6).map(function (r) {
          return '<tr><td>' + S.esc(r.name) + '</td>' + (plan.hasStock && o.loadStock !== false
            ? '<td>' + S.esc(r.batch || '—') + '</td><td>' + (r.expiry ? S.date(r.expiry) : '—') + '</td><td class="num">' + S.qty(r.quantity) + '</td><td class="num">' + (r.cost == null ? '—' : S.money(r.cost)) + '</td>'
            : '<td>' + S.esc(r.manufacturer || '—') + '</td><td class="num">' + (r.packSize || '—') + '</td><td class="num">' + (r.netCost == null ? '—' : S.money(r.netCost)) + '</td><td class="num">' + (r.retail == null ? '—' : S.money(r.retail)) + '</td>') + '</tr>';
        }).join('') + '</tbody></table></div><div class="help">First ' + Math.min(6, sample.length) + ' of ' + num(sample.length) + ' rows, as they will be stored.</div>' : '';
      box.innerHTML = '<div class="callout callout-info">' + S.icon('info') + '<div>' + num(plan.stats.rows) + ' row(s) read from sheet “' + S.esc(m.sheet) + '”.<ul style="margin:6px 0 0 16px;padding:0">' + (lines.join('') || '<li>Nothing selected to load.</li>') + '</ul></div></div>' + notes + priceHtml + warnHtml + sampleHtml;
      go.disabled = changes === 0;
      go.innerHTML = S.icon('upload') + (changes === 0 ? ' Nothing to import' : ' Import');
    }

    function redraw(full) {
      if (full) { el.querySelector('#impBody').innerHTML = body(); bindBody(); }
      renderPreview();
    }
    function bindBody() {
      var sheet = el.querySelector('#impSheet');
      if (sheet) sheet.addEventListener('change', function () { chooseModel(+sheet.value); redraw(true); });
      el.querySelectorAll('#impBody select, #impBody input').forEach(function (inp) {
        if (inp.id === 'impSheet') return;
        inp.addEventListener('change', function () {
          readControls();
          // the layout depends on the chosen columns / checkboxes, so rebuild the form, then the preview
          redraw(true);
        });
      });
    }
    redraw(true);

    el.querySelector('#impGo').addEventListener('click', function () {
      if (!plan) return;
      var go = this, o = st.opts;
      go.disabled = true; go.textContent = 'Importing…';
      setTimeout(function () {
        try {
          if (el.querySelector('#impBackup').checked) U.exportJSON(D.backup.export(), 'kind-pms-backup-before-import-' + U.stamp());
          var res = I.apply(plan, o);
          destroy();
          var parts = [];
          if (res.catalog) parts.push(res.catalog.added + ' medicines added, ' + res.catalog.updated + ' updated');
          if (res.stock) parts.push(res.stock.created + ' stock batches added, ' + res.stock.updated + ' changed');
          U.toast('Import complete', { type: 'success', message: parts.join(' · ') });
          if (viewRef) render(viewRef);
          if (PMS.cloud && PMS.cloud.available()) {
            PMS.cloud.flush().then(function () { U.toast('Saved to Google Sheets', { type: 'success' }); },
              function (err) { U.toast('Saved on this device', { type: 'warning', message: 'Google Sheets could not be reached (' + err.message + '). It will retry automatically.' }); });
          }
        } catch (e) {
          go.disabled = false; go.innerHTML = S.icon('upload') + ' Import';
          U.toast('Import failed', { type: 'error', message: e.message });
        }
      }, 30);
    });
  }


  PMS.register('settings', {
    title: 'Settings',
    subtitle: 'Store profile, rules, data and backup',
    icon: 'settings',
    render: render
  });
})(window);
