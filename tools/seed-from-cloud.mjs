import { connectBrowser, openPage, sleep } from './cdp.mjs';
import path from 'node:path';

const ROOT = process.cwd();
const b = await connectBrowser(9333);

// Legacy dashboard pulls sales + both stock trackers from the Apps Script backend.
const dash = await openPage(b.port, 'file:///' + path.join(ROOT, 'Classic_Dashboard.html').replace(/\\/g, '/'), { width: 1200 });
await sleep(7000);
console.log('after classic dashboard:', await dash.eval(`({
  sales: (JSON.parse(localStorage.getItem('kindPharmacy_sales_log')||'[]')).length,
  expiry: (JSON.parse(localStorage.getItem('medicineTrackerData')||'[]')).length,
  newStock: (JSON.parse(localStorage.getItem('newStockTrackerData')||'[]')).length,
  demand: !!localStorage.getItem('kp_demand_autosave_v1')
})`));
await dash.close();

// Legacy POS pulls the full catalog from the backend.
const pos = await openPage(b.port, 'file:///' + path.join(ROOT, 'POS.html').replace(/\\/g, '/'), { width: 1200 });
await sleep(7000);
console.log('after POS:', await pos.eval(`({
  catalog: (JSON.parse(localStorage.getItem('kindPharmacy_master_pack')||'[]')).length
})`));
await pos.close();
