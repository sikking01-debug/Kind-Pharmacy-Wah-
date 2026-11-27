import { connectBrowser, openPage, sleep } from './cdp.mjs';
import path from 'node:path';
const b = await connectBrowser(9333);
for (const f of ['Expiry_Check.html', 'New_Stock_Expiry_Check.html']) {
  const url = 'file:///' + path.join(process.cwd(), f).replace(/\\/g, '/');
  const p = await openPage(b.port, url, { width: 1200 });
  await sleep(1200);
  const out = await p.eval(`(() => {
    const fmt = d => d && !isNaN(d) ? [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-') : null;
    return {
      iso: fmt(parseDate('2027-03-01')),
      dmy: fmt(parseDate('01/03/2027')),
      dmyDash: fmt(parseDate('25-12-2026')),
      bad: parseDate('not-a-date') ? 'parsed' : 'null'
    };
  })()`);
  console.log(f, out);
  await p.close();
}
