/**
 * Rebuilds the vendored Font Awesome CSS so every @font-face points at the
 * single woff2 file that was downloaded (the earlier rewrite left a dangling
 * format("truetype") token, which made the whole src invalid).
 */
import fs from 'node:fs';

const file = 'assets/vendor/fa/css/all.min.css';
let css = fs.readFileSync(file, 'utf8');

let fixed = 0;
css = css.replace(/@font-face\{[^}]*\}/g, (block) => {
  const urlMatch = block.match(/url\((\.\.\/webfonts\/[^)]+?\.woff2)\)/);
  if (!urlMatch) return block;
  const family = (block.match(/font-family:"([^"]+)"/) || [])[1];
  const weight = (block.match(/font-weight:(\d+)/) || [])[1] || '400';
  const style = (block.match(/font-style:(\w+)/) || [])[1] || 'normal';
  fixed++;
  return `@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};font-display:block;src:url(${urlMatch[1]}) format("woff2")}`;
});
fs.writeFileSync(file, css, 'utf8');
console.log(`rewrote ${fixed} @font-face blocks`);
const i = css.indexOf('@font-face');
console.log(css.slice(i, i + 260));
