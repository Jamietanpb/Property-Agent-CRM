// Keeps APP_SHELL in app/sw.js in sync with the files in app/.
//   node scripts/sw-shell.mjs --check   exit 1 if the list is missing files or lists missing files
//   node scripts/sw-shell.mjs --write   regenerate the list between the APP_SHELL markers
import fs from 'node:fs';
import path from 'node:path';

const APP = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'app');
const SW = path.join(APP, 'sw.js');
const EXT = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg', '.png', '.ico']);
const EXCLUDE = new Set(['sw.js']);

function walk(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name.startsWith('.')) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(full));
    else if (EXT.has(path.extname(ent.name))) out.push(full);
  }
  return out;
}

const files = walk(APP)
  .map((f) => path.relative(APP, f).split(path.sep).join('/'))
  .filter((f) => !EXCLUDE.has(f))
  .map((f) => './' + f);
const wanted = ['./', ...files.sort()];

const src = fs.readFileSync(SW, 'utf8');
const re = /(\/\/ APP_SHELL:BEGIN\n)([\s\S]*?)(\/\/ APP_SHELL:END)/;
const m = src.match(re);
if (!m) {
  console.error('APP_SHELL markers not found in app/sw.js');
  process.exit(2);
}
const listed = [...m[2].matchAll(/'([^']+)'/g)].map((x) => x[1]);

if (process.argv.includes('--write')) {
  const block = `const APP_SHELL = [\n${wanted.map((f) => `  '${f}',`).join('\n')}\n];\n`;
  fs.writeFileSync(SW, src.replace(re, `$1${block}$3`));
  console.log(`APP_SHELL updated: ${wanted.length} entries`);
} else {
  const missing = wanted.filter((f) => !listed.includes(f));
  const stale = listed.filter((f) => !wanted.includes(f));
  if (missing.length) console.error('Not precached:', missing.join(', '));
  if (stale.length) console.error('Listed but missing on disk:', stale.join(', '));
  if (missing.length || stale.length) process.exit(1);
  console.log(`APP_SHELL OK (${listed.length} entries)`);
}
