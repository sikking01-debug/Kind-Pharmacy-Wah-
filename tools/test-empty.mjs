import { connectBrowser, openPage, sleep } from './cdp.mjs';
import path from 'node:path';

const b = await connectBrowser(9333);
const url = 'file:///' + path.join(process.cwd(), 'Expired_Medicines.html').replace(/\\/g, '/');
const p = await openPage(b.port, url, { width: 1440 });
await sleep(1200);

const backup = await p.eval(`(() => {
  const keys = ['newStockTrackerData','medicineTrackerData','kpReturns_v1'];
  const out = {};
  keys.forEach(k => out[k] = localStorage.getItem(k));
  keys.forEach(k => localStorage.removeItem(k));
  return out;
})()`);
await p.eval('location.reload(); true;');
await sleep(1600);

const empty = await p.eval(`(() => ({
  records: window.KPExpired.state.records.length,
  kpi: [...document.querySelectorAll('#kpiGrid .kpi-value')].map(n => n.textContent),
  tab: [...document.querySelectorAll('.tab .count')].map(n => n.textContent),
  emptyTitle: (document.querySelector('#expiredBody .empty h4') || {}).textContent || '',
  importCta: !!document.querySelector('[data-act="import-empty"]'),
  result: document.getElementById('resultLine').textContent
}))()`);
console.log('EMPTY:', JSON.stringify(empty, null, 1));

await p.eval("window.KPExpired.switchTab('forecast')");
await sleep(300);
const fc = await p.eval(`(() => ({
  chartBars: document.querySelectorAll('#forecastChart .bar-col').length,
  planRows: document.querySelectorAll('#planBody tr').length,
  title: (document.querySelector('#planBody .empty h4') || {}).textContent || ''
}))()`);
console.log('FORECAST EMPTY:', JSON.stringify(fc));

await p.eval("window.KPExpired.switchTab('companies')");
await sleep(250);
console.log('COMPANIES EMPTY:', await p.eval(`document.querySelectorAll('#companiesBody tr').length`));

// restore
await p.eval(`(() => { const data = ${JSON.stringify(backup)}; Object.keys(data).forEach(k => { if (data[k] != null) localStorage.setItem(k, data[k]); }); location.reload(); return true; })()`);
await sleep(1500);
console.log('restored records:', await p.eval('window.KPExpired.state.records.length'));
await p.close();
