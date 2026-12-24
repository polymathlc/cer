// Stamps a version on every file of Polymath Slides (/ppt).
//
//   node tools/ppt-release.mjs 1.2.0     write that version everywhere
//   node tools/ppt-release.mjs           refresh the lists, same version
//   node tools/ppt-release.mjs --check   say what is out of step, change nothing
//
// The app has no build step. Browsers may keep a file for ten minutes, so each
// file is asked for as name?v=VERSION: modules through the import map in
// index.html, the rest directly. The offline worker keeps the same list.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'ppt');
const check = process.argv.includes('--check');
const wanted = process.argv.slice(2).find(word => /^\d+\.\d+\.\d+$/.test(word));
const read = name => readFileSync(join(root, name), 'utf8');
const walk = folder => readdirSync(join(root, folder)).flatMap(name => { const path = join(folder, name); return statSync(join(root, path)).isDirectory() ? walk(path) : [path]; });

const version = wanted || /export const VERSION = '([^']+)'/.exec(read('js/app.mjs'))[1];
const modules = walk('js').filter(name => name.endsWith('.mjs')).sort();
const stamped = [...modules, 'ppt.css', 'fonts/fonts.css', 'assets/pictograms.json'];
const plain = [...walk('fonts').filter(name => name.endsWith('.woff2')), ...walk('assets/app-icons'), 'manifest.webmanifest'].sort();
const files = [...stamped.map(name => `${name}?v=${version}`), ...plain];

const changes = {
  'js/app.mjs': text => text.replace(/export const VERSION = '[^']*'/, `export const VERSION = '${version}'`),
  'sw.js': text => text.replace(/const VERSION = '[^']*';/, `const VERSION = '${version}';`).replace(/const FILES = \[[\s\S]*?\];/, `const FILES = [\n${files.map(name => `  '${name}',`).join('\n')}\n];`),
  'index.html': text => text
    .replace(/<script type="importmap">[\s\S]*?<\/script>/, `<script type="importmap">\n${JSON.stringify({ imports: Object.fromEntries(modules.map(name => [`./${name}`, `./${name}?v=${version}`])) }, null, 1)}\n</script>`)
    .replace(/(href|src)="(\.\/(?:ppt\.css|fonts\/fonts\.css|js\/main\.mjs))(?:\?v=[^"]*)?"/g, (whole, attribute, path) => `${attribute}="${path}?v=${version}"`),
};
let wrong = 0;
for (const [name, change] of Object.entries(changes)) {
  const before = read(name);
  const after = change(before);
  if (before === after) continue;
  wrong += 1;
  if (check) console.error(`ppt/${name} is out of step. Run: node tools/ppt-release.mjs`); else { writeFileSync(join(root, name), after); console.log(`ppt/${name} stamped ${version}`); }
}
if (check && wrong) process.exit(1);
console.log(`Polymath Slides ${version}: ${modules.length} modules, ${files.length} files kept for offline use.`);
