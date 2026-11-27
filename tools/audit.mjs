/**
 * Baseline audit: loads every suite page at four widths, records
 *   - horizontal overflow (page level and per-element)
 *   - uncaught JS errors / console errors
 *   - basic feature smoke checks (nav links, buttons, table rows)
 * Usage: node tools/audit.mjs [--screenshots]
 */
import { connectBrowser, openPage, sleep } from './cdp.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const PAGES = [
  'index.html',
  'POS.html',
  'Kind_Pharmacy_Demand_Creator.html',
  'Expiry_Check.html',
  'New_Stock_Expiry_Check.html',
  'Reports.html',
  'Expired_Medicines.html'
];
const WIDTHS = [1440, 1024, 768, 390];
const withShots = process.argv.includes('--screenshots');
const shotDir = path.join(ROOT, '.tmp', 'screens');
mkdirSync(shotDir, { recursive: true });

const MEASURE = `(() => {
  const de = document.documentElement;
  const body = document.body;
  const vw = de.clientWidth;
  const offenders = [];
  const all = document.querySelectorAll('body *');
  for (const el of all) {
    const cs = getComputedStyle(el);
    if (cs.position === 'fixed' || cs.display === 'none') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.right > vw + 1.5) {
      offenders.push({
        tag: el.tagName.toLowerCase(),
        id: el.id || '',
        cls: (el.className && String(el.className).slice(0, 60)) || '',
        right: Math.round(r.right),
        width: Math.round(r.width),
        text: (el.textContent || '').trim().slice(0, 40)
      });
    }
    if (offenders.length >= 6) break;
  }
  const tables = [...document.querySelectorAll('table')].map(t => {
    const wrap = t.parentElement;
    return {
      rows: t.querySelectorAll('tbody tr').length,
      width: Math.round(t.getBoundingClientRect().width),
      wrapOverflowX: wrap ? getComputedStyle(wrap).overflowX : null
    };
  });
  return {
    vw,
    scrollWidth: de.scrollWidth,
    bodyScrollWidth: body.scrollWidth,
    overflow: de.scrollWidth - vw,
    offenders,
    tables,
    navLinks: document.querySelectorAll('aside a').length,
    buttons: document.querySelectorAll('button').length,
    modals: document.querySelectorAll('.modal, .confirmation-dialog').length,
    title: document.title
  };
})()`;

const browser = await connectBrowser(9333);
const report = { generatedAt: new Date().toISOString(), pages: [] };

try {
  for (const file of PAGES) {
    const url = 'file:///' + path.join(ROOT, file).replace(/\\/g, '/');
    const pageReport = { file, viewports: [], errors: [] };
    for (const width of WIDTHS) {
      const page = await openPage(browser.port, url, {
        width, height: width < 600 ? 860 : 950
      });
      try {
        const metrics = await page.eval(MEASURE);
        pageReport.viewports.push({ width, ...metrics });
        if (withShots) {
          await page.screenshot(path.join(shotDir, `${path.basename(file, '.html')}-${width}.png`));
        }
        if (page.pageErrors.length) {
          pageReport.errors.push(...page.pageErrors.map(e => ({ width, type: 'page', message: String(e).slice(0, 400) })));
        }
        if (page.consoleErrors.length) {
          pageReport.errors.push(...[...new Set(page.consoleErrors)].map(e => ({ width, type: 'console', message: String(e).slice(0, 400) })));
        }
      } catch (err) {
        pageReport.errors.push({ width, type: 'harness', message: String(err.message).slice(0, 400) });
      } finally {
        await page.close();
        await sleep(120);
      }
    }
    report.pages.push(pageReport);
    const overflows = pageReport.viewports.filter(v => v.overflow > 1).map(v => `${v.width}px:+${v.overflow}`);
    console.log(`${file.padEnd(36)} overflow=${overflows.length ? overflows.join(',') : 'none'}` +
      `  errors=${pageReport.errors.length}` +
      `  rows=${pageReport.viewports[0]?.tables?.[0]?.rows ?? '-'}`);
  }
} finally {
  browser.close();
}

writeFileSync(path.join(ROOT, '.tmp', 'audit-baseline.json'), JSON.stringify(report, null, 2));
console.log('\nWrote .tmp/audit-baseline.json');
for (const p of report.pages) {
  for (const v of p.viewports) {
    if (v.offenders.length) {
      console.log(`\n${p.file} @${v.width}: ${v.offenders.map(o => `${o.tag}${o.id ? '#' + o.id : ''}.${o.cls.split(' ')[0]}(right=${o.right})`).join(' | ')}`);
    }
  }
}
