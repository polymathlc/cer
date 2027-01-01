import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// The deploy runs `firebase deploy --non-interactive`, which refuses any
// defineString that has no value in the project's dotenv file, even when the
// code gives it a default. Rapid add Plus (v1.497.0) shipped a new one and the
// deploy stopped on it, so every string param must be listed here.
test('every defineString has a value in .env.mathgen--app', () => {
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  const env = readFileSync(new URL('../.env.mathgen--app', import.meta.url), 'utf8');
  const names = [...src.matchAll(/defineString\('([A-Z0-9_]+)'/g)].map(m => m[1]);
  assert.ok(names.includes('RAPID_IMPORT_PLUS_OPENAI_MODEL'), 'the census found no Plus model param');
  const have = new Map(env.split('\n').filter(l => /^[A-Z0-9_]+=/.test(l)).map(l => [l.split('=')[0], l.slice(l.indexOf('=') + 1).trim()]));
  for (const n of names) assert.ok(have.get(n), n + ' has no value in .env.mathgen--app, so the non-interactive deploy will stop');
  assert.equal(have.get('RAPID_IMPORT_OPENAI_MODEL'), 'gpt-6.3-astra', 'normal Rapid add reads on the centre\'s main model');
  assert.equal(have.get('RAPID_IMPORT_PLUS_OPENAI_MODEL'), 'gpt-6.3-astra');
});
