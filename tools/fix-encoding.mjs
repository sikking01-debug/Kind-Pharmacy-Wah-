/**
 * Repairs UTF-8 text that PowerShell double-encoded (mojibake).
 * Each mangled run is interpreted as CP1252 bytes and decoded as UTF-8,
 * repeatedly, until it stops changing.
 * Usage: node tools/fix-encoding.mjs [--apply]
 */
import fs from 'node:fs';

// Windows-1252 bytes 0x80-0x9F that differ from Latin-1.
const CP1252 = {
  0x80: '\u20AC', 0x82: '\u201A', 0x83: '\u0192', 0x84: '\u201E',
  0x85: '\u2026', 0x86: '\u2020', 0x87: '\u2021', 0x88: '\u02C6',
  0x89: '\u2030', 0x8A: '\u0160', 0x8B: '\u2039', 0x8C: '\u0152',
  0x8E: '\u017D', 0x91: '\u2018', 0x92: '\u2019', 0x93: '\u201C',
  0x94: '\u201D', 0x95: '\u2022', 0x96: '\u2013', 0x97: '\u2014',
  0x98: '\u02DC', 0x99: '\u2122', 0x9A: '\u0161', 0x9B: '\u203A',
  0x9C: '\u0153', 0x9E: '\u017E', 0x9F: '\u0178'
};
const rev = new Map(Object.entries(CP1252).map(([byte, ch]) => [ch, Number(byte)]));

function toByte(ch) {
  const c = ch.codePointAt(0);
  if (c < 256) return c;
  if (rev.has(ch)) return rev.get(ch);
  return null;
}
function decodeOnce(run) {
  const bytes = [];
  for (const ch of run) {
    const b = toByte(ch);
    if (b === null) return null;
    bytes.push(b);
  }
  const out = Buffer.from(bytes).toString('utf8');
  return out.includes('\uFFFD') ? null : out;
}
function repair(run) {
  let cur = run;
  for (let i = 0; i < 4; i++) {
    const next = decodeOnce(cur);
    if (!next || next === cur) break;
    cur = next;
    if (!/[\u00c2\u00c3\u00e2\u20ac]/.test(cur)) break;
  }
  return cur;
}

const apply = process.argv.includes('--apply');
const files = ['assets/kp-ui.js', 'assets/expired-app.js'];
let total = 0;
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  let out = src;
  const runs = [...new Set(src.match(/[^\x00-\x7F]+/g) || [])];
  console.log(`\n${file}`);
  for (const run of runs) {
    if (run === '\uFEFF') continue;
    const fixed = repair(run);
    if (fixed && fixed !== run) {
      console.log(`  ${JSON.stringify(run)} -> ${JSON.stringify(fixed)}`);
      out = out.split(run).join(fixed);
      total++;
    }
  }
  const left = [...new Set(out.match(/[^\x00-\x7F]+/g) || [])].filter((x) => x !== '\uFEFF');
  console.log('  remaining:', left.length ? JSON.stringify(left) : 'ASCII only');
  if (apply && out !== src) {
    fs.writeFileSync(file, out, 'utf8');
    console.log('  written');
  }
}
console.log(`\n${total} run(s) repaired${apply ? '' : ' (dry run)'}`);
