// The /psle buyers' portal (shop-function/functions/psle.js) serves the real PSLE
// Science papers that the CER app's 🎓 PSLE Papers page shows. The teacher's saved
// copy (users/{bankOwner}/settings/paperData) wins; the papers shipped in app.js as
// PP_SEED_Q fill in any year the saved copy does not have yet, exactly as the CER
// page's ppMergeSeedContent does. The function cannot read app.js, so this script
// copies PP_SEED_Q into shop-function/functions/psle-seed.json.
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
// Only the fields the portal uses (and the CER page's paper editor keeps).
export const SEED_FIELDS = ['id', 'year', 'n', 'bk', 'marks', 'topic', 'type', 'title', 'ans', 'detail'];

export function extractSeed(source) {
  const start = source.indexOf('const PP_SEED_Q = [');
  if (start < 0) throw new Error('PP_SEED_Q was not found in app.js');
  const open = source.indexOf('[', start);
  const close = source.indexOf('\n];', open);
  if (close < 0) throw new Error('The end of PP_SEED_Q was not found in app.js');
  const body = source.slice(open, close + 2).replace(/,\s*\]$/, ']');
  const list = JSON.parse(body);
  if (!Array.isArray(list) || list.length < 40) throw new Error('PP_SEED_Q looks wrong (' + (list && list.length) + ' questions)');
  return list.map(q => {
    const out = {};
    for (const key of SEED_FIELDS) if (q[key] !== undefined) out[key] = q[key];
    return out;
  });
}

export function seedText(list) {
  // One question per line keeps a diff readable when a year is added.
  return '[\n' + list.map(q => '  ' + JSON.stringify(q)).join(',\n') + '\n]\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const want = seedText(extractSeed(readFileSync(APP_JS, 'utf8')));
  if (process.argv.includes('--check')) {
    let have = '';
    try { have = readFileSync(SEED_JSON, 'utf8'); } catch { /* missing */ }
    if (have !== want) {
      console.log('::error::shop-function/functions/psle-seed.json is out of date with PP_SEED_Q in app.js. Run: node tools/psle-portal-seed.mjs');
      process.exit(1);
    }
    console.log('psle-seed.json matches PP_SEED_Q (' + JSON.parse(want).length + ' questions).');
  } else {
    writeFileSync(SEED_JSON, want);
    console.log('Wrote psle-seed.json (' + JSON.parse(want).length + ' questions).');
  }
}
