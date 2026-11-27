/**
 * End-to-end tests for Expired_Medicines.html.
 *
 * Runs against deterministic fixtures in localStorage, with the Google
 * backend blocked so no live data is read or written.
 *
 *   node tools/test-ui.mjs
 */
import { connectBrowser, openPage, sleep } from './cdp.mjs';
import { createRequire } from 'node:module';
import { mkdirSync, rmSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const K = require('../assets/kp-core.js');
const XLSX = require('../assets/vendor/xlsx.full.min.js');

const ROOT = process.cwd();
const PAGE = 'Expired_Medicines.html';
const URL = 'file:///' + path.join(ROOT, PAGE).replace(/\\/g, '/');
const DOWNLOADS = path.join(ROOT, '.tmp', 'downloads');
rmSync(DOWNLOADS, { recursive: true, force: true });
mkdirSync(DOWNLOADS, { recursive: true });

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '   -> ' + (detail === undefined ? '' : JSON.stringify(detail))}`);
}
function near(a, b, eps = 0.01) { return Math.abs(Number(a) - Number(b)) <= eps; }

const today = K.todayISO();
const d = (n) => K.addDays(today, n);
const monthOf = (iso) => iso.slice(0, 7);

const fixtures = {
  newStockTrackerData: [
    { id: 'n1', name: 'Panadol 500mg', manufacturer: 'GSK', supplier: 'Dist A', batch: 'P1', expiryDate: d(-52), quantity: 10, rate: 5, totalCost: 50 },
    { id: 'n2', name: 'Brufen 400mg', manufacturer: 'Abbott', supplier: 'Dist B', batch: 'B1', expiryDate: d(9), quantity: 20, rate: 12.5, totalCost: 250 },
    { id: 'n3', name: 'Augmentin 625mg', manufacturer: 'GSK', supplier: 'Dist A', batch: 'A1', expiryDate: d(101), quantity: 5, rate: 30, totalCost: 150 },
    { id: 'n4', name: 'Ventolin Inhaler', manufacturer: 'GSK', supplier: '', batch: 'V1', expiryDate: d(84), quantity: 3, rate: 450, totalCost: 1350 },
    { id: 'n5', name: 'Insulin Pen', manufacturer: 'Novo', supplier: 'Dist C', batch: 'I1', expiryDate: d(0), quantity: 2, rate: 900, totalCost: 1800 },
    { id: 'n6', name: 'Bandage Roll', manufacturer: '', supplier: '', batch: 'BR1', expiryDate: null, quantity: 4, rate: 50, totalCost: 200 },
    { id: 'n7', name: 'Old Syrup', manufacturer: 'Sami', supplier: 'Dist B', batch: 'S1', expiryDate: d(-326), quantity: 0, rate: 80, totalCost: 0 }
  ],
  medicineTrackerData: [
    { id: 'e1', name: 'Panadol 500mg', manufacturer: 'GSK', supplier: '', batch: 'P1', expiryDate: d(-52), quantity: 10, rate: 5, totalCost: 50 },
    { id: 'e2', name: 'Brufen 400mg', manufacturer: 'Abbott', supplier: '', batch: 'B1', expiryDate: d(9), quantity: 25, rate: 12.5, totalCost: 312.5 }
  ]
};

const browser = await connectBrowser(9333);
const page = await openPage(browser.port, URL, {
  width: 1440,
  blockUrls: ['*script.google.com*', '*googleusercontent.com*'],
  downloadPath: DOWNLOADS
});

const err = [];
page.cdp.on('Runtime.exceptionThrown', p => err.push(p.exceptionDetails?.text));

async function evaluate(expr) {
  return page.eval(expr);
}
async function reload() {
  await page.cdp.send('Page.reload', { ignoreCache: true });
  await page.cdp.once('Page.loadEventFired', 20000).catch(() => {});
  await sleep(900);
}
const setVal = (id, v) => `(() => { const el = document.getElementById(${JSON.stringify(id)}); el.value = ${JSON.stringify(String(v))}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`;

try {
  /* ---------------------------------------------------------------- *
   * Seed
   * ---------------------------------------------------------------- */
  for (const key of ['newStockTrackerData', 'medicineTrackerData', 'kpReturns_v1', 'kpExpirySettings_v1', 'newStockLedger', 'medicineStockLedger']) {
    await evaluate(`localStorage.removeItem(${JSON.stringify(key)})`);
  }
  for (const [key, value] of Object.entries(fixtures)) {
    await evaluate(`localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(JSON.stringify(value))})`);
  }
  await reload();
  await sleep(400);

  /* ---------------------------------------------------------------- *
   * Data model
   * ---------------------------------------------------------------- */
  let snap = await evaluate(`(() => {
    const s = window.KPExpired.state;
    const byName = {};
    s.records.forEach(r => byName[r.name] = { qty: r.quantity, days: r.days, bucket: r.bucket, code: r.eligibility.code, eq: r.eligibility.qty, ev: r.eligibility.value, conflict: !!r.hasSourceConflict, company: r.company, supplier: r.supplier });
    return { count: s.records.length, view: s.view.length, byName, kpiExpired: document.querySelector('#kpiGrid .kpi-value').textContent };
  })()`);

  check('loads 7 batches from both trackers', snap.count === 7, snap.count);
  check('zero-stock batch hidden from the working list', snap.view === 6, snap.view);
  check('cross-tracker duplicate keeps the larger quantity', snap.byName['Brufen 400mg'].qty === 25, snap.byName['Brufen 400mg']);
  check('quantity conflict is flagged', snap.byName['Brufen 400mg'].conflict === true, snap.byName['Brufen 400mg']);
  check('identical duplicate is not flagged', snap.byName['Panadol 500mg'].conflict === false, snap.byName['Panadol 500mg']);
  check('supplier is back-filled from the other tracker', snap.byName['Brufen 400mg'].supplier === 'Dist B', snap.byName['Brufen 400mg'].supplier);
  check('expired classification + days', snap.byName['Panadol 500mg'].bucket === 'expired' && snap.byName['Panadol 500mg'].days === -52, snap.byName['Panadol 500mg']);
  check('expiring today counts as expiring, not expired', snap.byName['Insulin Pen'].bucket === 'expiring' && snap.byName['Insulin Pen'].days === 0, snap.byName['Insulin Pen']);
  check('90-day boundary: 84 days is expiring', snap.byName['Ventolin Inhaler'].bucket === 'expiring', snap.byName['Ventolin Inhaler']);
  check('90-day boundary: 101 days is upcoming', snap.byName['Augmentin 625mg'].bucket === 'upcoming', snap.byName['Augmentin 625mg']);
  check('missing expiry flagged', snap.byName['Bandage Roll'].bucket === 'unknown', snap.byName['Bandage Roll']);
  check('eligible return uses stock and unit cost', snap.byName['Brufen 400mg'].code === 'eligible' && snap.byName['Brufen 400mg'].eq === 25 && near(snap.byName['Brufen 400mg'].ev, 312.5), snap.byName['Brufen 400mg']);
  check('expired batch blocked by default policy', snap.byName['Panadol 500mg'].code === 'expired-not-accepted', snap.byName['Panadol 500mg']);
  check('too-early batch blocked by window', snap.byName['Augmentin 625mg'].code === 'outside-window', snap.byName['Augmentin 625mg']);
  check('KPI shows 1 expired batch (zero stock excluded)', snap.kpiExpired === '1', snap.kpiExpired);

  /* ---------------------------------------------------------------- *
   * Filters, search, sort
   * ---------------------------------------------------------------- */
  async function rowCount() { return evaluate(`document.querySelectorAll('#expiredBody tr[data-row]').length`); }
  async function resultText() { return evaluate(`document.getElementById('resultLine').textContent`); }

  await evaluate(setVal('searchInput', 'brufen'));
  await sleep(320);
  check('search narrows to one row', (await rowCount()) === 1, await rowCount());
  await evaluate(`document.getElementById('clearSearch').click()`);
  await sleep(250);

  await evaluate(setVal('statusFilter', 'expired'));
  await sleep(180);
  check('status filter (expired) shows Panadol only', (await rowCount()) === 1 && (await resultText()).includes('1 batch'), await resultText());
  await evaluate(setVal('statusFilter', 'all'));
  await sleep(180);

  await evaluate(setVal('companyFilter', 'GSK'));
  await sleep(180);
  check('company filter shows 3 GSK batches', (await rowCount()) === 3, await rowCount());
  await evaluate(`document.getElementById('clearFiltersBtn').click()`);
  await sleep(220);

  await evaluate(`(() => { const s = document.getElementById('monthFilter'); s.value = ${JSON.stringify(monthOf(d(9)))}; s.dispatchEvent(new Event('change', {bubbles:true})); })()`);
  await sleep(200);
  check('expiry-month filter works', (await rowCount()) === 1, await rowCount());
  await evaluate(`document.getElementById('clearFiltersBtn').click()`);
  await sleep(220);

  await evaluate(`document.querySelector('#expiredTable th[data-sort="quantity"]').click()`);
  await sleep(200);
  const firstQty = await evaluate(`document.querySelector('#expiredBody tr[data-row] .num .strong').textContent`);
  check('sort by quantity desc puts the largest first', firstQty === '25', firstQty);
  await evaluate(`document.querySelector('#expiredTable th[data-sort="expiry"]').click()`);
  await sleep(200);

  /* ---------------------------------------------------------------- *
   * Import (CSV via drag & drop)
   * ---------------------------------------------------------------- */
  const csv = [
    'Medicine Name,Company,Supplier,Batch,Qty,Purchase Price,Expiry',
    'New Med 250mg,Company X,Supplier Y,NB1,12,4.5,' + d(190),
    'Brufen 400mg,Abbott,Dist B,B1,25,12.5,' + d(9),
    'Bad Row,Company X,Supplier Y,BB1,1,2,not-a-date'
  ].join('\n');
  await evaluate(`(() => {
    document.getElementById('importBtn').click();
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(csv)}], 'stock.csv', { type: 'text/csv' }));
    document.getElementById('importDrop').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  })()`);
  await sleep(700);

  const importState = await evaluate(`(() => {
    const p = window.KPExpired.state.import;
    return {
      previewVisible: !document.getElementById('importPreview').classList.contains('hidden'),
      records: p.parsed ? p.parsed.records.length : -1,
      errors: p.parsed ? p.parsed.errors.length : -1,
      create: p.plan ? p.plan.create.length : -1,
      skip: p.plan ? p.plan.skip.length : -1,
      disabled: document.getElementById('importConfirm').disabled,
      errorText: (document.querySelector('#importIssues') || {}).textContent || ''
    };
  })()`);
  check('import preview reads 2 valid rows + 1 error', importState.records === 2 && importState.errors === 1, importState);
  check('import detects 1 new and 1 duplicate', importState.create === 1 && importState.skip === 1, importState);
  check('import shows a clear error message', /Unreadable expiry date/.test(importState.errorText), importState.errorText.slice(0, 120));
  check('import button enabled with 1 new row', importState.disabled === false, importState.disabled);

  await evaluate(`document.getElementById('importConfirm').click()`);
  await sleep(600);
  const afterImport = await evaluate(`(() => {
    const s = window.KPExpired.state;
    const rec = s.records.find(r => r.name === 'New Med 250mg');
    return { count: s.records.length, rec: rec ? { qty: rec.quantity, exp: rec.expiry, company: rec.company, code: rec.eligibility.code } : null };
  })()`);
  check('import adds the new batch', afterImport.count === 8 && afterImport.rec && afterImport.rec.qty === 12, afterImport);
  check('imported expiry parsed correctly', afterImport.rec.exp === d(190), afterImport.rec && afterImport.rec.exp);

  // Re-import the same file: must not double stock.
  await evaluate(`(() => {
    document.getElementById('importBtn').click();
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(csv)}], 'stock.csv', { type: 'text/csv' }));
    document.getElementById('importDrop').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  })()`);
  await sleep(600);
  const second = await evaluate(`(() => {
    const p = window.KPExpired.state.import;
    return { create: p.plan.create.length, skip: p.plan.skip.length, disabled: document.getElementById('importConfirm').disabled };
  })()`);
  check('re-importing the same file creates 0 duplicates', second.create === 0 && second.skip === 2, second);
  check('re-import with nothing new disables Import', second.disabled === true, second.disabled);
  await evaluate(`document.querySelector('#importModal [data-close]').click()`);
  await sleep(300);
  const stockAfterReimport = await evaluate(`(() => { const r = window.KPExpired.state.records.find(x => x.name === 'Brufen 400mg'); return r.quantity; })()`);
  check('stock unchanged after duplicate re-import', stockAfterReimport === 25, stockAfterReimport);

  /* ---------------------------------------------------------------- *
   * Excel import
   * ---------------------------------------------------------------- */
  const xlsxOk = await evaluate(`(async () => {
    const aoa = [
      ['Item Name', 'Manufacturer', 'Batch', 'Total Qty', 'Unit Cost', 'Expiry'],
      ['Xlsx Med', 'Company Z', 'X1', 7, 3.25, '2028-04-30'],
      ['Xlsx Med 2', 'Company Z', 'X2', 9, 1.5, '2027-12-01']
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Stock');
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    window.KPExpired.openImport();
    const dt = new DataTransfer();
    dt.items.add(new File([buf], 'stock.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    document.getElementById('importDrop').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 700));
    const p = window.KPExpired.state.import;
    return { records: p.parsed.records.length, create: p.plan.create.length, first: p.parsed.records[0] && p.parsed.records[0].name, expiry: p.parsed.records[0] && p.parsed.records[0].expiry };
  })()`);
  check('XLSX import parses rows', xlsxOk.records === 2 && xlsxOk.create === 2, xlsxOk);
  check('XLSX expiry parsed', xlsxOk.expiry === '2028-04-30', xlsxOk.expiry);
  await evaluate(`document.getElementById('importConfirm').click()`);
  await sleep(600);
  const afterXlsx = await evaluate(`window.KPExpired.state.records.length`);
  check('XLSX import saved both rows', afterXlsx === 10, afterXlsx);

  /* ---------------------------------------------------------------- *
   * Exports
   * ---------------------------------------------------------------- */
  const filesBefore = new Set(readdirSync(DOWNLOADS));
  await evaluate(`(() => {
    document.getElementById('exportBtn').click();
    document.querySelector('#formatPicker button[data-format="xlsx"]').click();
    document.getElementById('exportConfirm').click();
  })()`);
  await sleep(1200);
  let files = readdirSync(DOWNLOADS).filter(f => !filesBefore.has(f) && f.endsWith('.xlsx'));
  check('Excel export downloads a file', files.length === 1, files);
  if (files.length) {
    const wb = XLSX.read(readFileSync(path.join(DOWNLOADS, files[0])), { type: 'buffer' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
    const headerIdx = rows.findIndex(r => r.includes('Medicine'));
    check('Excel has a header row with expected columns', headerIdx > -1 && rows[headerIdx].includes('Est. return value'), rows[headerIdx]);
    const dataRows = rows.length - headerIdx - 1;
    check('Excel contains every filtered record', dataRows >= 8, dataRows);
    check('Excel workbook opens and has one sheet', wb.SheetNames.length === 1, wb.SheetNames);
  }

  const beforeGrouped = new Set(readdirSync(DOWNLOADS));
  const groupedState = await evaluate(`(() => {
    document.querySelector('input[name="exportScope"][value="all"]').click();
    document.getElementById('exportBtn').click();
    document.getElementById('exportByCompany').checked = true;
    document.querySelector('#formatPicker button[data-format="xlsx"]').click();
    const scope = document.querySelector('input[name="exportScope"]:checked').value;
    document.getElementById('exportConfirm').click();
    return { scope, byCompany: document.getElementById('exportByCompany').checked, open: document.getElementById('exportModal').classList.contains('open') };
  })()`);
  await sleep(3000);
  files = readdirSync(DOWNLOADS).filter(f => !beforeGrouped.has(f) && f.endsWith('.xlsx'));
  check('company-grouped Excel downloads', files.length === 1, { files, groupedState });
  if (files.length) {
    const wb = XLSX.read(readFileSync(path.join(DOWNLOADS, files[0])), { type: 'buffer' });
    check('grouped workbook has one sheet per company + summary', wb.SheetNames.length >= 4, wb.SheetNames);
  }

  const beforeCsv = new Set(readdirSync(DOWNLOADS));
  await evaluate(`(() => {
    document.getElementById('exportBtn').click();
    document.querySelector('#formatPicker button[data-format="csv"]').click();
    document.querySelector('input[name="exportScope"][value="filtered"]').click();
    document.getElementById('exportConfirm').click();
  })()`);
  await sleep(900);
  files = readdirSync(DOWNLOADS).filter(f => !beforeCsv.has(f) && f.endsWith('.csv'));
  check('CSV export downloads', files.length === 1, files);
  if (files.length) {
    const text = readFileSync(path.join(DOWNLOADS, files[0]), 'utf8');
    check('CSV starts with medicine header', /Medicine/.test(text.split(/\r?\n/)[0]), text.split(/\r?\n/)[0]);
  }

  const beforeJpg = new Set(readdirSync(DOWNLOADS));
  await evaluate(`(() => {
    document.getElementById('exportBtn').click();
    document.querySelector('#formatPicker button[data-format="jpeg"]').click();
    document.getElementById('exportConfirm').click();
  })()`);
  await sleep(2000);
  files = readdirSync(DOWNLOADS).filter(f => !beforeJpg.has(f) && /\.(jpg|zip)$/.test(f));
  check('JPEG export downloads', files.length === 1, files);
  if (files.length) {
    const buf = readFileSync(path.join(DOWNLOADS, files[0]));
    const ok = files[0].endsWith('.jpg') ? (buf[0] === 0xFF && buf[1] === 0xD8) : (buf[0] === 0x50 && buf[1] === 0x4B);
    check('JPEG/ZIP has a valid signature', ok, files[0]);
  }

  /* ---------------------------------------------------------------- *
   * Print pipeline
   * ---------------------------------------------------------------- */
  const printHtml = await evaluate(`(() => {
    window.__printed = [];
    const orig = KPUI.printDocument;
    KPUI.printDocument = (o) => { window.__printed.push(o.html); };
    document.getElementById('printBtn').click();
    KPUI.printDocument = orig;
    const html = window.__printed[0] || '';
    return { len: html.length, hasTotal: /TOTAL/.test(html), hasCompany: /GSK/.test(html), hasTable: /<table>/.test(html), cards: /Class/.test(html) };
  })()`);
  check('print builds a report with tables and company groups', printHtml.len > 2000 && printHtml.hasTotal && printHtml.hasCompany && printHtml.hasTable, printHtml);

  /* ---------------------------------------------------------------- *
   * Return + write-off
   * ---------------------------------------------------------------- */
  const keyBrufen = await evaluate(`window.KPExpired.state.records.find(r => r.name === 'Brufen 400mg').key`);
  await evaluate(`document.querySelector('[data-act="return"][data-key="' + CSS.escape(${JSON.stringify(keyBrufen)}) + '"]').click()`);
  await sleep(300);
  const returnDefaults = await evaluate(`(() => ({
    qty: document.getElementById('returnQty').value,
    value: document.getElementById('returnValuePreview').textContent,
    open: document.getElementById('returnModal').classList.contains('open')
  }))()`);
  check('return dialog defaults to the eligible quantity', returnDefaults.open && returnDefaults.qty === '25', returnDefaults);
  check('return dialog previews the value', /312/.test(returnDefaults.value), returnDefaults.value);

  await evaluate(setVal('returnQty', '5'));
  await evaluate(setVal('returnStatus', 'pending'));
  await evaluate(`document.getElementById('returnSave').click()`);
  await sleep(700);
  const afterReturn = await evaluate(`(() => {
    const s = window.KPExpired.state;
    const rec = s.records.find(r => r.name === 'Brufen 400mg');
    const ret = s.returns[0];
    return {
      qty: rec.quantity,
      returns: s.returns.length,
      ret: ret && { qty: ret.quantity, value: ret.value, status: ret.status, company: ret.company, batch: ret.batch, date: ret.date, adjusted: ret.stockAdjusted },
      ledger: JSON.parse(localStorage.getItem('newStockLedger') || '[]')[0]
    };
  })()`);
  check('return deducts stock', afterReturn.qty === 20, afterReturn.qty);
  check('return recorded in the register', afterReturn.returns === 1 && afterReturn.ret.qty === 5 && near(afterReturn.ret.value, 62.5), afterReturn.ret);
  check('return keeps batch, company and date', afterReturn.ret.batch === 'B1' && afterReturn.ret.company === 'Abbott' && afterReturn.ret.date === today, afterReturn.ret);
  check('stock ledger receives a movement', afterReturn.ledger && afterReturn.ledger.direction === 'out' && afterReturn.ledger.qty === 5, afterReturn.ledger);
  const bothTrackers = await evaluate(`(() => {
    const ns = JSON.parse(localStorage.getItem('newStockTrackerData')).find(r => r.batch === 'B1');
    const ex = JSON.parse(localStorage.getItem('medicineTrackerData')).find(r => r.batch === 'B1');
    return { ns: ns.quantity, ex: ex.quantity };
  })()`);
  check('both copies of the batch are deducted', bothTrackers.ns === 15 && bothTrackers.ex === 20, bothTrackers);

  const keyPanadol = await evaluate(`window.KPExpired.state.records.find(r => r.name === 'Panadol 500mg').key`);
  await evaluate(`document.querySelector('[data-act="writeoff"][data-key="' + CSS.escape(${JSON.stringify(keyPanadol)}) + '"]').click()`);
  await sleep(300);
  await evaluate(`document.getElementById('writeoffSave').click()`);
  await sleep(700);
  const afterWriteoff = await evaluate(`(() => {
    const s = window.KPExpired.state;
    const rec = s.records.find(r => r.name === 'Panadol 500mg');
    return { qty: rec.quantity, count: s.returns.length, kind: s.returns[0].kind, status: s.returns[0].status, value: s.returns[0].value };
  })()`);
  check('write-off removes the stock', afterWriteoff.qty === 0, afterWriteoff.qty);
  check('write-off stored with its own kind and status', afterWriteoff.kind === 'writeoff' && afterWriteoff.status === 'written-off', afterWriteoff);

  /* ---------------------------------------------------------------- *
   * Returns register UI
   * ---------------------------------------------------------------- */
  await evaluate(`window.KPExpired.switchTab('returns')`);
  await sleep(400);
  const returnsUI = await evaluate(`(() => ({
    rows: document.querySelectorAll('#returnsBody tr').length,
    kpis: document.querySelectorAll('#returnsKpis .kpi').length,
    hasSelect: !!document.querySelector('#returnsBody select[data-status]')
  }))()`);
  check('returns tab lists the records', returnsUI.rows === 2 && returnsUI.kpis === 4, returnsUI);

  await evaluate(`(() => {
    const sels = document.querySelectorAll('#returnsBody select[data-status]');
    const sel = sels[sels.length - 1];
    sel.value = 'credited';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(500);
  const credited = await evaluate(`JSON.parse(localStorage.getItem('kpReturns_v1')).find(r => r.status === 'credited')`);
  check('status change persists', !!credited, credited);

  /* ---------------------------------------------------------------- *
   * Settings / policy
   * ---------------------------------------------------------------- */
  await evaluate(`document.getElementById('settingsBtn').click()`);
  await sleep(250);
  const settingsFields = await evaluate(`(() => ({
    warn: document.getElementById('setWarnDays').value,
    window: document.getElementById('setWindow').value,
    open: document.getElementById('settingsModal').classList.contains('open')
  }))()`);
  check('settings dialog loads current values', settingsFields.open && settingsFields.warn === '90' && settingsFields.window === '90', settingsFields);
  await evaluate(`document.querySelector('#settingsModal [data-close]').click()`);
  await sleep(200);

  await evaluate(`(() => {
    document.getElementById('settingsBtn').click();
    document.getElementById('addPolicyBtn').click();
  })()`);
  await sleep(250);
  await evaluate(`(() => {
    document.getElementById('policyScope').value = 'company';
    document.getElementById('policyName').value = 'Novo';
    document.getElementById('polWindow').value = '30';
    document.getElementById('polAllowExpired').checked = true;
    document.getElementById('policySave').click();
  })()`);
  await sleep(500);
  const policy = await evaluate(`(() => {
    const s = window.KPExpired.state;
    const rec = s.records.find(r => r.name === 'Insulin Pen');
    return { settings: JSON.parse(localStorage.getItem('kpExpirySettings_v1')).companies, code: rec.eligibility.code, eligible: rec.eligibility.eligible };
  })()`);
  check('company policy saves', !!policy.settings.Novo && policy.settings.Novo.windowDays === 30, policy.settings);
  check('policy applies immediately to batches', policy.eligible === true, policy);

  /* ---------------------------------------------------------------- *
   * Responsive layout
   * ---------------------------------------------------------------- */
  await evaluate(`window.KPExpired.switchTab('expired')`);
  await sleep(300);
  for (const [w, h] of [[1440, 1000], [1024, 900], [860, 900], [768, 900], [390, 844]]) {
    await page.setViewport(w, h);
    const m = await evaluate(`(() => {
      const de = document.documentElement;
      const row = document.querySelector('#expiredBody tr[data-row]');
      return {
        overflow: de.scrollWidth - de.clientWidth,
        rowDisplay: row ? getComputedStyle(row).display : 'none',
        kpiCols: getComputedStyle(document.getElementById('kpiGrid')).gridTemplateColumns.split(' ').length
      };
    })()`);
    check(`${w}px: no page-level horizontal scroll`, m.overflow <= 1, m);
    if (w <= 860) check(`${w}px: table rows render as cards`, m.rowDisplay === 'block', m.rowDisplay);
    if (w >= 1024) check(`${w}px: table rows render as table rows`, m.rowDisplay === 'table-row', m.rowDisplay);
  }
  await page.setViewport(1440, 1000);

  /* ---------------------------------------------------------------- *
   * Console errors
   * ---------------------------------------------------------------- */
  const realErrors = [...new Set([...page.pageErrors, ...page.consoleErrors, ...err])]
    .filter(e => !/favicon|net::ERR_BLOCKED|Failed to load resource|ERR_INTERNET_DISCONNECTED/i.test(String(e)));
  check('no uncaught JavaScript errors', realErrors.length === 0, realErrors.slice(0, 3));

} catch (e) {
  console.error('HARNESS ERROR', e);
  results.push({ name: 'harness', ok: false, detail: String(e.message || e) });
} finally {
  await page.close();
}

const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  console.log('\nFAILURES:');
  failed.forEach(f => console.log(' - ' + f.name + ' :: ' + JSON.stringify(f.detail)));
  process.exitCode = 1;
}
