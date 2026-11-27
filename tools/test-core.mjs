/**
 * Unit tests for assets/kp-core.js (pure domain logic).
 * Run: node --test tools/test-core.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const K = require('../assets/kp-core.js');

const T = '2026-10-23';

test('parseExpiry: ISO, day-first, month names, month precision', () => {
  assert.equal(K.parseExpiry('2027-03-01'), '2027-03-01');
  assert.equal(K.parseExpiry('2027/3/1'), '2027-03-01');
  assert.equal(K.parseExpiry('01/03/2027'), '2027-03-01');       // DD/MM
  assert.equal(K.parseExpiry('1-3-2027'), '2027-03-01');
  assert.equal(K.parseExpiry('25/12/2026'), '2026-12-25');
  assert.equal(K.parseExpiry('12/25/2026'), '2026-12-25');       // month-first auto-detect
  assert.equal(K.parseExpiry('25/12/26'), '2026-12-25');
  assert.equal(K.parseExpiry('Mar 2027'), '2027-03-31');         // month precision -> month end
  assert.equal(K.parseExpiry('March-27'), '2027-03-31');
  assert.equal(K.parseExpiry('03/2027'), '2027-03-31');
  assert.equal(K.parseExpiry('2027-03'), '2027-03-31');
  assert.equal(K.parseExpiry('31 Mar 2027'), '2027-03-31');
  assert.equal(K.parseExpiry('Mar 31, 2027'), '2027-03-31');
  assert.equal(K.parseExpiry('2027-02-30'), null);               // impossible date
  assert.equal(K.parseExpiry('not a date'), null);
  assert.equal(K.parseExpiry('-'), null);
  assert.equal(K.parseExpiry(''), null);
  assert.equal(K.parseExpiry(null), null);
});

test('parseExpiry: Excel serials and stored ISO timestamps', () => {
  // 45992 = 2025-12-01 in Excel's 1900 system
  assert.equal(K.parseExpiry(45992), '2025-12-01');
  assert.equal(K.parseExpiry(45000), '2023-03-15');
  // Serial 1 is 1900-01-01 — junk in a pharmacy file, rejected by the year guard.
  assert.equal(K.parseExpiry(1), null);
  // The old pages store local midnight as a UTC ISO string; the calendar
  // day must survive that round trip.
  const local = new Date(2027, 2, 1);
  const stored = local.toISOString();
  assert.equal(K.parseExpiry(stored), '2027-03-01');
});

test('daysUntil / classify across boundaries', () => {
  assert.equal(K.daysUntil('2026-10-23', T), 0);
  assert.equal(K.daysUntil('2026-10-24', T), 1);
  assert.equal(K.daysUntil('2026-10-22', T), -1);
  assert.equal(K.daysUntil('2027-01-23', T), 92);

  assert.equal(K.classify('2026-10-22', T).status, 'expired');
  assert.equal(K.classify('2026-10-23', T).status, 'expiring');
  assert.equal(K.classify('2026-10-23', T).label, 'Expires today');
  assert.equal(K.classify('2026-11-22', T).status, 'expiring');   // 30 days
  assert.equal(K.classify('2026-11-23', T).status, 'expiring');   // 31 days, still inside 90
  assert.equal(K.classify('2027-01-21', T).status, 'expiring');   // 90 days
  assert.equal(K.classify('2027-01-22', T).status, 'upcoming');   // 91
  assert.equal(K.classify('2027-10-23', T).status, 'upcoming');   // 365
  assert.equal(K.classify('2027-10-24', T).status, 'safe');
  assert.equal(K.classify(null, T).status, 'unknown');
  // custom warning window
  assert.equal(K.classify('2027-01-21', T, { warningDays: 30 }).status, 'upcoming');
});

test('addMonths clamps to month end', () => {
  assert.equal(K.addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(K.addMonths('2026-10-23', 3), '2027-01-23');
  assert.equal(K.addMonths('2026-12-15', 1), '2027-01-15');
});

test('returnEligibility: windows, caps, expired policy, values', () => {
  const base = { name: 'X', batch: 'B1', expiry: '2026-12-01', quantity: 100, unitCost: 10 };

  // 39 days to expiry, default window 90 -> eligible for all, full credit
  let el = K.returnEligibility(base, K.normalizePolicy({}), T);
  assert.equal(el.eligible, true);
  assert.equal(el.qty, 100);
  assert.equal(el.value, 1000);
  assert.equal(el.bucket, 'before-expiry');

  // too early
  el = K.returnEligibility({ ...base, expiry: '2027-06-01' }, K.normalizePolicy({}), T);
  assert.equal(el.eligible, false);
  assert.equal(el.code, 'outside-window');

  // expired and not accepted
  el = K.returnEligibility({ ...base, expiry: '2026-09-01' }, K.normalizePolicy({}), T);
  assert.equal(el.eligible, false);
  assert.equal(el.code, 'expired-not-accepted');
  assert.equal(el.bucket, 'expired');

  // expired + grace period
  el = K.returnEligibility({ ...base, expiry: '2026-10-01' }, K.normalizePolicy({ allowExpired: true, expiredGraceDays: 30 }), T);
  assert.equal(el.eligible, true);
  assert.equal(el.qty, 100);

  // 50% cap and 80% credit with 10% restocking fee
  el = K.returnEligibility(base, K.normalizePolicy({ maxPct: 50, creditPct: 80, restockFeePct: 10 }), T);
  assert.equal(el.qty, 50);
  assert.equal(el.value, 360); // 50 * 10 * 0.8 * 0.9

  // below minimum quantity
  el = K.returnEligibility({ ...base, quantity: 2 }, K.normalizePolicy({ minQty: 5 }), T);
  assert.equal(el.eligible, false);
  assert.equal(el.code, 'below-min-qty');

  // zero stock
  el = K.returnEligibility({ ...base, quantity: 0 }, K.normalizePolicy({}), T);
  assert.equal(el.code, 'no-stock');
});

test('resolvePolicy: company overrides supplier overrides default', () => {
  const policies = {
    defaultValue: { windowDays: 60, creditPct: 100 },
    suppliers: { 'Distributor A': { creditPct: 90 } },
    companies: { 'Getz Pharma': { windowDays: 120, allowExpired: true } }
  };
  const p = K.resolvePolicy({ company: 'GETZ PHARMA', supplier: 'Distributor A' }, policies);
  assert.equal(p.windowDays, 120);
  assert.equal(p.creditPct, 90);
  assert.equal(p.allowExpired, true);

  const d = K.resolvePolicy({ company: 'Other', supplier: '' }, policies);
  assert.equal(d.windowDays, 60);
  assert.equal(d.creditPct, 100);
});

test('detectColumns handles synonyms and avoids double-mapping', () => {
  const map = K.detectColumns(['Item Name', 'Company', 'Supplier', 'Batch No', 'Total Qty', 'Unit Cost', 'Expiry Date']);
  assert.equal(map.name, 0);
  assert.equal(map.company, 1);
  assert.equal(map.supplier, 2);
  assert.equal(map.batch, 3);
  assert.equal(map.quantity, 4);
  assert.equal(map.unitCost, 5);
  assert.equal(map.expiry, 6);

  const map2 = K.detectColumns(['Product', 'Manufacturer Name', 'Batch', 'Qty', 'Purchase Price', 'Exp']);
  assert.equal(map2.name, 0);
  assert.equal(map2.company, 1);
  assert.equal(map2.quantity, 3);
  assert.equal(map2.unitCost, 4);
  assert.equal(map2.expiry, 5);
});

test('findHeaderRow skips report titles above the real header', () => {
  const rows = [
    ['Kind Pharmacy — Expiry Report'],
    ['Generated', '2026-10-23'],
    [],
    ['Medicine Name', 'Batch', 'Qty', 'Rate', 'Expiry'],
    ['Panadol', 'B1', '10', '5', '01/12/2027']
  ];
  const head = K.findHeaderRow(rows);
  assert.equal(head.index, 3);
  assert.equal(head.map.name, 0);
});

test('normalizeImportRows validates, warns and merges repeated batches', () => {
  const rows = [
    ['Panadol 500mg', 'GSK', 'B1', '10', '5', '01/12/2027'],
    ['Panadol 500mg', 'GSK', 'B1', '5', '8', '01/12/2027'],   // same batch -> merge
    ['', 'GSK', 'B2', '1', '5', '01/12/2027'],                // missing name
    ['Bad Date', 'GSK', 'B3', '1', '5', 'not-a-date'],        // bad expiry
    ['No Expiry', 'GSK', 'B4', '2', '5', ''],                 // warn, keep
    ['Bad Qty', 'GSK', 'B5', 'abc', '5', '01/12/2027']        // bad qty
  ];
  const map = K.detectColumns(['Name', 'Company', 'Batch', 'Qty', 'Rate', 'Expiry']);
  const res = K.normalizeImportRows(rows, map, { rowOffset: 2 });

  assert.equal(res.records.length, 2);
  assert.equal(res.errors.length, 3);
  // one missing-expiry warning + one "repeated batch merged" warning
  assert.equal(res.warnings.length, 2);
  assert.ok(res.warnings.some(w => w.field === 'expiry'));
  assert.ok(res.warnings.some(w => /merged/.test(w.message)));

  const panadol = res.records.find(r => r.name === 'Panadol 500mg');
  assert.equal(panadol.quantity, 15);
  // weighted cost (10*5 + 5*8) / 15 = 6
  assert.equal(panadol.unitCost, 6);
  assert.equal(panadol.mergedRows, 2);
  assert.ok(res.errors.some(e => e.row === 4 && e.field === 'name'));
  assert.ok(res.errors.some(e => e.row === 5 && e.field === 'expiry'));
  assert.ok(res.errors.some(e => e.row === 7 && e.field === 'quantity'));
});

test('buildImportPlan: skip / update / conflict detection', () => {
  const existing = [
    K.normalizeRecord({ id: 'a', name: 'Panadol', batch: 'B1', expiry: '2027-12-01', quantity: 10, unitCost: 5, company: 'GSK' }),
    K.normalizeRecord({ id: 'b', name: 'Brufen', batch: 'B2', expiry: '2027-01-01', quantity: 4, unitCost: 9, company: 'Abbott' })
  ];
  const incoming = [
    K.normalizeRecord({ name: 'Panadol', batch: 'B1', expiry: '2027-12-01', quantity: 10, unitCost: 5 }),
    K.normalizeRecord({ name: 'Brufen', batch: 'B2', expiry: '2027-01-01', quantity: 8, unitCost: 9 }),
    K.normalizeRecord({ name: 'NewMed', batch: 'B9', expiry: '2027-05-01', quantity: 2, unitCost: 3 })
  ];

  const skip = K.buildImportPlan(incoming, existing, 'skip');
  assert.equal(skip.create.length, 1);
  assert.equal(skip.skip.length, 2);
  assert.equal(skip.skip[0].reason, 'Already exists with identical data');

  const update = K.buildImportPlan(incoming, existing, 'update');
  assert.equal(update.create.length, 1);
  assert.equal(update.update.length, 2);
  assert.equal(update.update[0].existingId, 'a');

  // same batch, different expiry -> conflict warning
  const conflict = K.buildImportPlan([
    K.normalizeRecord({ name: 'Brufen', batch: 'B2', expiry: '2027-02-01', quantity: 4, unitCost: 9 })
  ], existing, 'skip');
  assert.equal(conflict.conflicts.length, 1);
  assert.match(conflict.conflicts[0].reason, /already recorded with expiry/);
});

test('mergeSources never sums stock across trackers', () => {
  const a = K.normalizeRecord({ id: 'n1', name: 'Panadol', batch: 'B1', expiry: '2027-01-01', quantity: 10, unitCost: 5, source: 'new' });
  const b = K.normalizeRecord({ id: 'e1', name: 'Panadol', batch: 'B1', expiry: '2027-01-01', quantity: 12, unitCost: 5, supplier: 'Dist A', source: 'expiry' });
  const merged = K.mergeSources([a, b]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].quantity, 12);          // max, not 22
  assert.equal(merged[0].supplier, 'Dist A');    // richer record filled in
  assert.equal(merged[0].hasSourceConflict, true);
});

test('filterRecords: status, company, month, range, search, zero stock', () => {
  const recs = [
    K.normalizeRecord({ name: 'Panadol 500mg', company: 'GSK', supplier: 'A', batch: 'B1', expiry: '2026-09-01', quantity: 5, unitCost: 2 }),
    K.normalizeRecord({ name: 'Brufen 400', company: 'Abbott', supplier: 'B', batch: 'B2', expiry: '2026-11-15', quantity: 7, unitCost: 3 }),
    K.normalizeRecord({ name: 'Augmentin', company: 'GSK', supplier: 'A', batch: 'B3', expiry: '2027-06-01', quantity: 0, unitCost: 9 })
  ];
  const o = { today: T };
  assert.equal(K.filterRecords(recs, {}, o).length, 2); // zero stock hidden by default
  assert.equal(K.filterRecords(recs, { includeZero: true }, o).length, 3);
  assert.equal(K.filterRecords(recs, { status: 'expired' }, o).length, 1);
  assert.equal(K.filterRecords(recs, { company: 'gsk', includeZero: true }, o).length, 2);
  assert.equal(K.filterRecords(recs, { month: '2026-11' }, o).length, 1);
  assert.equal(K.filterRecords(recs, { from: '2026-10-01', to: '2026-12-31' }, o).length, 1);
  assert.equal(K.filterRecords(recs, { q: 'brufen abbott' }, o).length, 1);
  assert.equal(K.filterRecords(recs, { batch: 'b3', includeZero: true }, o).length, 1);
});

test('summarize and companyReport reconcile', () => {
  const recs = [
    K.normalizeRecord({ name: 'A', company: 'GSK', batch: '1', expiry: '2026-09-01', quantity: 10, unitCost: 5 }),
    K.normalizeRecord({ name: 'B', company: 'GSK', batch: '2', expiry: '2026-11-01', quantity: 4, unitCost: 10 }),
    K.normalizeRecord({ name: 'C', company: 'Abbott', batch: '3', expiry: '2027-06-01', quantity: 2, unitCost: 7 })
  ];
  const s = K.summarize(recs, { today: T });
  assert.equal(s.batches, 3);
  assert.equal(s.units, 16);
  assert.equal(s.value, 104);
  assert.equal(s.expired.batches, 1);
  assert.equal(s.expired.value, 50);
  assert.equal(s.expiring.batches, 1);
  assert.equal(s.upcoming.batches, 1);   // 221 days out, inside the 365-day horizon

  const rows = K.companyReport(recs, { today: T });
  assert.equal(rows.length, 2);
  const sumBatches = rows.reduce((n, r) => n + r.batches, 0);
  assert.equal(sumBatches, 3);
  const sumValue = rows.reduce((n, r) => n + r.value, 0);
  assert.equal(Math.round(sumValue * 100) / 100, 104);
});

test('forecastMonths buckets by month and marks returnable value', () => {
  const recs = [
    K.normalizeRecord({ name: 'A', company: 'GSK', batch: '1', expiry: '2026-11-10', quantity: 10, unitCost: 5 }),
    K.normalizeRecord({ name: 'B', company: 'GSK', batch: '2', expiry: '2026-11-20', quantity: 10, unitCost: 5 }),
    K.normalizeRecord({ name: 'C', company: 'GSK', batch: '3', expiry: '2027-01-10', quantity: 10, unitCost: 5 })
  ];
  const policies = { defaultValue: { windowDays: 90 } };
  const buckets = K.forecastMonths(recs, { today: T, months: 4, policies });
  assert.equal(buckets.length, 4);
  assert.equal(buckets[0].key, '2026-10');
  assert.equal(buckets[1].key, '2026-11');
  assert.equal(buckets[1].batches, 2);
  assert.equal(buckets[1].value, 100);
  // Nov batches are inside the 90-day window on 23 Oct -> returnable
  assert.equal(buckets[1].returnableValue, 100);
  // Jan bucket is 79 days out -> also inside window
  assert.equal(buckets[3].key, '2027-01');
  assert.equal(buckets[3].returnableValue, 50);
});

test('CSV parse round-trip with quotes, commas and semicolons', () => {
  const csv = 'Name,Note,Qty\r\n"Paracetamol, 500mg","say ""hi""",10\r\nBrufen,plain,2\r\n';
  const rows = K.parseCSV(csv);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1], ['Paracetamol, 500mg', 'say "hi"', '10']);

  const semi = K.parseCSV('Name;Qty\nA;1\nB;2');
  assert.equal(semi[0].length, 2);

  const out = K.toCSV([{ a: 'x,y', b: 1 }], [{ key: 'a', label: 'A' }, { key: 'b', label: 'B', value: r => r.b * 2 }]);
  assert.equal(out, 'A,B\r\n"x,y",2');
});

test('money and quantity formatting', () => {
  assert.equal(K.money(1234.5), 'Rs 1,235');
  assert.equal(K.money(0), 'Rs 0');
  assert.equal(K.money(12.5, { decimals: 2 }), 'Rs 12.50');
  assert.equal(K.money(500, { bare: true }), '500');
  assert.equal(K.fmtQty(5), '5');
  assert.equal(K.fmtQty(5.5), '5.5');
  assert.equal(K.compactMoney(150000), '1.5 lac');
});
