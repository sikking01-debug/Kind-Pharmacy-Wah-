/**
 * Visual sweep: screenshots of each tab, modal and mobile card layout.
 * Usage: node tools/shots.mjs
 */
import { connectBrowser, openPage, sleep } from './cdp.mjs';
import path from 'node:path';
import { mkdirSync } from 'node:fs';

const ROOT = process.cwd();
const OUT = path.join(ROOT, '.tmp', 'screens');
mkdirSync(OUT, { recursive: true });
const url = 'file:///' + path.join(ROOT, 'Expired_Medicines.html').replace(/\\/g, '/');
const browser = await connectBrowser(9333);

async function shot(width, name, steps) {
  const page = await openPage(browser.port, url, { width, height: width < 600 ? 860 : 1000 });
  try {
    await page.eval(`window.scrollTo(0,0)`);
    if (steps) { await page.eval(steps); await sleep(500); }
    await page.screenshot(path.join(OUT, name + '.png'));
    const overflow = await page.eval(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
    console.log(`${name.padEnd(28)} width=${width} overflow=${overflow}`);
  } finally { await page.close(); }
}

await shot(1440, 'tab-forecast', `window.KPExpired.switchTab('forecast')`);
await shot(1440, 'tab-companies', `window.KPExpired.switchTab('companies')`);
await shot(1440, 'tab-returns', `window.KPExpired.switchTab('returns')`);
await shot(1440, 'modal-import', `window.KPExpired.openImport()`);
await shot(1440, 'modal-export', `document.getElementById('exportBtn').click()`);
await shot(1440, 'modal-settings', `document.getElementById('settingsBtn').click()`);
await shot(1440, 'modal-return', `(() => {
  const r = window.KPExpired.state.records.find(x => x.eligibility.eligible) || window.KPExpired.state.records[0];
  const btn = document.querySelector('[data-act="return"][data-key="' + CSS.escape(r.key) + '"]');
  if (btn) btn.click(); else { const s = window.KPExpired.state; s.tab='expired'; window.KPExpired.render(); document.querySelector('[data-act="return"]').click(); }
})()`);
await shot(390, 'mobile-cards', `window.scrollTo(0, 1900)`);
await shot(768, 'tablet', ``);
await shot(1440, 'modal-details', `(() => {
  const r = window.KPExpired.state.records[0];
  document.querySelector('[data-act="details"][data-key="' + CSS.escape(r.key) + '"]').click();
})()`);
