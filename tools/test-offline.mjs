/**
 * Offline check: blocks every http(s) request and verifies each page still
 * renders with local assets only.
 */
import { connectBrowser, openPage, sleep } from './cdp.mjs';
import path from 'node:path';

const ROOT = process.cwd();
const browser = await connectBrowser(9333);
const pages = ['index.html', 'POS.html', 'Kind_Pharmacy_Demand_Creator.html', 'Expiry_Check.html', 'New_Stock_Expiry_Check.html', 'Reports.html', 'Expired_Medicines.html'];

for (const file of pages) {
  const url = 'file:///' + path.join(ROOT, file).replace(/\\/g, '/');
  const page = await openPage(browser.port, url, {
    width: 1440,
    blockUrls: ['http://*', 'https://*']
  });
  const failed = [];
  page.cdp.on('Network.loadingFailed', (p) => failed.push(p.errorText));
  await sleep(1800);
  try {
    const info = await page.eval(`(async () => {
      await document.fonts.ready;
      return {
        icons: document.fonts.check('900 16px "Font Awesome 6 Free"'),
        kpis: document.querySelectorAll('.kpi, .kpi-card').length,
        svgIcons: document.querySelectorAll('svg use').length,
        tables: document.querySelectorAll('table').length,
        title: document.title
      };
    })()`);
    const errs = [...new Set([...page.pageErrors, ...page.consoleErrors])]
      .filter(e => !/net::ERR_BLOCKED|Failed to load resource|ERR_INTERNET/i.test(String(e)));
    console.log(`${file.padEnd(36)} icons=${info.icons} svg=${info.svgIcons} errs=${errs.length} failed=${failed.length}`);
    if (errs.length) console.log('   ', errs.slice(0, 3));
  } catch (e) {
    console.log(file.padEnd(36), 'PROBE ERROR', e.message);
  }
  await page.close();
}
