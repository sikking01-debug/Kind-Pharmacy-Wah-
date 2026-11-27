/**
 * Downloads the CDN libraries the suite uses into assets/vendor so the PWA
 * works offline and does not depend on third-party availability.
 */
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const V = path.join(ROOT, 'assets', 'vendor');
mkdirSync(path.join(V, 'fa', 'css'), { recursive: true });
mkdirSync(path.join(V, 'fa', 'webfonts'), { recursive: true });

const files = [
  ['https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', 'xlsx.full.min.js'],
  ['https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js', 'chart.umd.min.js'],
  ['https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', 'jspdf.umd.min.js'],
  ['https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.31/jspdf.plugin.autotable.min.js', 'jspdf.plugin.autotable.min.js'],
  ['https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css', 'fa/css/all.min.css']
];

for (const [url, out] of files) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(path.join(V, out), buf);
  console.log(`${out.padEnd(36)} ${(buf.length / 1024).toFixed(0)} KB`);
}

// Font Awesome: keep only the woff2 sources and download those, so icons work offline.
const cssPath = path.join(V, 'fa', 'css', 'all.min.css');
let css = readFileSync(cssPath, 'utf8');
const woff2 = [...css.matchAll(/url\((\.\.\/webfonts\/[^)]+?\.woff2)\)/g)].map(m => m[1]);
console.log(`woff2 fonts referenced: ${woff2.length}`);
for (const rel of [...new Set(woff2)]) {
  const base = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/';
  const res = await fetch(new URL(rel, base));
  if (!res.ok) { console.warn(`skip ${rel} (${res.status})`); continue; }
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(path.join(V, 'fa', 'webfonts', path.basename(rel)), buf);
  console.log(`  ${path.basename(rel).padEnd(32)} ${(buf.length / 1024).toFixed(0)} KB`);
}

// Drop non-woff2 sources so the browser never requests missing files.
css = css.replace(/src:url\([^)]*\.woff2\) format\("woff2"\),url\([^)]*\)/g, (m) => {
  const first = m.match(/src:url\((\.\.\/webfonts\/[^)]+?\.woff2)\)/);
  return first ? `src:url(${first[1]}) format("woff2")` : m;
});
writeFileSync(cssPath, css);
console.log('Font Awesome CSS rewritten to woff2 only');
