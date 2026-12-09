// The /psle buyers' portal (shop-function/functions/psle.js) serves the real PSLE
// Science papers that the CER app's 🎓 PSLE Papers page shows. The teacher's saved
// copy (users/{bankOwner}/settings/paperData) wins; the papers shipped in app.js as
// PP_SEED_Q fill in any year the saved copy does not have yet, exactly as the CER
// page's ppMergeSeedContent does. The function cannot read app.js, so this script
// copies PP_SEED_Q into shop-function/functions/psle-seed.json, and PP_SEED_R (the 🔁
// recurring concepts, for "print by concept") into psle-seed-concepts.json.
//
//   node tools/psle-portal-seed.mjs           write psle-seed.json from app.js
//   node tools/psle-portal-seed.mjs --check   fail if psle-seed.json is out of date
//
// Run it after adding a new year's paper to PP_SEED_Q in app.js, then commit the JSON
// (a change under shop-function/functions/ redeploys the portal).
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ROOT = new URL('../', import.meta.url);
export const APP_JS = new URL('app.js', ROOT);
export const SEED_JSON = new URL('shop-function/functions/psle-seed.json', ROOT);
export const CONCEPTS_JSON = new URL('shop-function/functions/psle-seed-concepts.json', ROOT);
export const CONCEPT_FIELDS = ['id', 'concept', 'topic', 'note', 'hits'];
// Only the fields the portal uses (and the CER page's paper editor keeps).
export const SEED_FIELDS = ['id', 'year', 'n', 'bk', 'marks', 'topic', 'type', 'title', 'ans', 'detail'];

function extractArray(source, name, minimum) {
  const start = source.indexOf('const ' + name + ' = [');
  if (start < 0) throw new Error(name + ' was not found in app.js');
  const open = source.indexOf('[', start);
  const close = source.indexOf('\n];', open);
  if (close < 0) throw new Error('The end of ' + name + ' was not found in app.js');
  const body = source.slice(open, close + 2).replace(/,\s*\]$/, ']');
  const list = JSON.parse(body);
  if (!Array.isArray(list) || list.length < minimum) throw new Error(name + ' looks wrong (' + (list && list.length) + ' entries)');
  return list;
}
const pick = (fields, item) => { const out = {}; for (const key of fields) if (item[key] !== undefined) out[key] = item[key]; return out; };

export function extractSeed(source) {
  return extractArray(source, 'PP_SEED_Q', 40).map(q => pick(SEED_FIELDS, q));
}
export function extractConcepts(source) {
  return extractArray(source, 'PP_SEED_R', 5).map(c => pick(CONCEPT_FIELDS, c));
}

export function seedText(list) {
  // One question per line keeps a diff readable when a year is added.
  return '[\n' + list.map(q => '  ' + JSON.stringify(q)).join(',\n') + '\n]\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const source = readFileSync(APP_JS, 'utf8');
  const files = [[SEED_JSON, seedText(extractSeed(source)), 'psle-seed.json', 'PP_SEED_Q', 'questions'],
    [CONCEPTS_JSON, seedText(extractConcepts(source)), 'psle-seed-concepts.json', 'PP_SEED_R', 'concepts']];
  let stale = false;
  for (const [file, want, name, from, what] of files) {
    if (process.argv.includes('--check')) {
      let have = '';
      try { have = readFileSync(file, 'utf8'); } catch { /* missing */ }
      if (have !== want) {
        console.log('::error::shop-function/functions/' + name + ' is out of date with ' + from + ' in app.js. Run: node tools/psle-portal-seed.mjs');
        stale = true;
      } else console.log(name + ' matches ' + from + ' (' + JSON.parse(want).length + ' ' + what + ').');
    } else {
      writeFileSync(file, want);
      console.log('Wrote ' + name + ' (' + JSON.parse(want).length + ' ' + what + ').');
    }
  }
  if (stale) process.exit(1);
}
