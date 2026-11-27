/**
 * Smoke test: loads a page, blocks the Google backend (so tests never touch
 * live data), reports console errors and an optional screenshot.
 * Usage: node tools/smoke.mjs <page> [width] [--shot name]
 */
import { connectBrowser, openPage, sleep } from './cdp.mjs';
import path from 'node:path';
import { mkdirSync } from 'node:fs';

const ROOT = process.cwd();
const file = process.argv[2] || 'Expired_Medicines.html';
const width = +(process.argv[3] || 1440);
const shotIdx = process.argv.indexOf('--shot');
const shot = shotIdx > -1 ? process.argv[shotIdx + 1] : null;
const url = 'file:///' + path.join(ROOT, file).replace(/\\/g, '/');

const browser = await connectBrowser(9333);
const page = await openPage(browser.port, url, { width, height: width < 600 ? 900 : 1000 });
await page.cdp.send('Network.enable');
await page.cdp.send('Network.setBlockedURLs', { urls: ['*script.google.com*', '*googleusercontent.com*'] });

await sleep(1600);
const info = await page.eval(`(() => {
  const de = document.documentElement;
  return {
    title: document.title,
    ready: document.readyState,
    scrollWidth: de.scrollWidth,
    clientWidth: de.clientWidth,
    overflow: de.scrollWidth - de.clientWidth,
    bodyRows: document.querySelectorAll('tbody tr').length,
    kpis: document.querySelectorAll('.kpi').length,
    hasApp: typeof window.KPExpired !== 'undefined',
    records: window.KPExpired ? window.KPExpired.state.records.length : -1,
    expired: window.KPExpired ? window.KPExpired.state.records.filter(r => r.bucket === 'expired').length : -1,
    resultLine: (document.getElementById('resultLine') || {}).textContent
  };
})()`);

console.log(JSON.stringify(info, null, 2));
const errs = [...new Set([...page.pageErrors, ...page.consoleErrors])].filter(e => !/favicon|net::ERR_BLOCKED|Failed to load resource/i.test(String(e)));
if (errs.length) {
  console.log('\nERRORS:');
  for (const e of errs) console.log(' - ' + String(e).slice(0, 500));
}
if (shot) {
  const dir = path.join(ROOT, '.tmp', 'screens');
  mkdirSync(dir, { recursive: true });
  await page.screenshot(path.join(dir, shot + '.png'));
  console.log('\nshot: .tmp/screens/' + shot + '.png');
}
await page.close();
