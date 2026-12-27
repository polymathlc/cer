// Offline checks for tools/products-rules.mjs: the patch is narrow, idempotent, undoable
// byte for byte, lives beside every other protection in either order, refuses rules it
// does not recognise, and never publishes in read or test mode. What the rules really
// allow is run in the Firestore emulator (products-rules-emulator.mjs) and, before
// anything is published, against the live rules through Google's Rules API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { addShopRules, removeShopRules, isInstalled, SHOP_RULE, SHOP_ADMINS, SHOP_PRIVATE, SHOP_MAIL_PREFIX, ADMIN_UIDS,
  shopRuleTests, shopPreservedTests, publishShopRules, probeStranger } from './products-rules.mjs';
import { baseRules, liveLikeRules } from './products-rules-fixture.mjs';
import { addOfficeRules, officePreservedTests } from './office-rules.mjs';
import { accessPreservedTests } from './student-access-rules.mjs';
import { addPrivateDataRules, removePrivateDataRules, lockPreservedTests } from './private-data-rules.mjs';

const require = createRequire(import.meta.url);
const PREDICATE = ' && !isPolymathShopPath()';

test('the patch adds one block and one predicate, twice is once, and undo is exact', () => {
  for (const source of [baseRules, addOfficeRules(baseRules), liveLikeRules]) {
    const updated = addShopRules(source);
    assert.equal(updated.replace(SHOP_RULE, '').replace(PREDICATE, ''), source);
    assert.ok(updated.includes(SHOP_RULE + '    match /{document=**} {'), 'right above the catch-all');
    assert.equal(addShopRules(updated), updated);
    assert.equal(removeShopRules(updated), source);
    assert.equal(removeShopRules(source), source);
    assert.ok(isInstalled(updated) && !isInstalled(source));
  }
});

test('the other tools still work once it is installed', () => {
  const installed = addShopRules(liveLikeRules);
  assert.equal(addOfficeRules(installed), installed);
  assert.equal(addPrivateDataRules(installed), installed);
  assert.equal(addShopRules(removePrivateDataRules(installed)), removePrivateDataRules(installed));
  const later = installed.replace(PREDICATE + ';', PREDICATE + ' && !isLaterPath();');
  assert.equal(addShopRules(later), later);
  assert.ok(removeShopRules(later).includes('&& !isLaterPath();'));
  // None of them may still expect a stranger to reach an order.
  for (const cases of [officePreservedTests(installed), accessPreservedTests(installed), lockPreservedTests(installed), shopPreservedTests(installed)])
    assert.ok(!cases.some(c => c.expectation === 'ALLOW' && /documents\/(shop_orders|shop_checkouts|shop_checkout_limits|mail\/polymath-shop-[^/]*)(\/|$)/.test(c.request.path)));
});

test('unrecognised, partial and duplicate rules are refused', () => {
  const installed = addShopRules(liveLikeRules);
  for (const value of [null, '', 'service cloud.storage {}', baseRules.replace('!isLiveServerPath()', 'true'),
    baseRules.replace('match /{document=**} {', 'match /shop_orders/{x} { allow read: if true; }\n    match /{document=**} {'),
    installed.replace(SHOP_RULE, () => SHOP_RULE + SHOP_RULE), installed.replace(PREDICATE, ''), installed.replace('allow create: if true;', 'allow read, create: if true;')])
    assert.throws(() => addShopRules(value), String(value).slice(0, 60));
});

test('the admins and the names match the page and the server', () => {
  const page = readFileSync(new URL('../products/index.html', import.meta.url), 'utf8');
  assert.deepEqual(/const ADMIN_EMAILS = \[([^\]]+)\]/.exec(page)[1].match(/[^'\s,]+@[^'\s,]+/g), SHOP_ADMINS);
  const { SHOP_ADMINS: server, ORDER_COLLECTION, CHECKOUT_COLLECTION, LIMIT_COLLECTION } = require('../shop-function/functions/service.js');
  assert.deepEqual([...server], SHOP_ADMINS);
  assert.deepEqual(SHOP_PRIVATE, [ORDER_COLLECTION, CHECKOUT_COLLECTION, LIMIT_COLLECTION]);
  assert.ok(require('../shop-function/functions/receipt.js').MAIL_PREFIX.startsWith(SHOP_MAIL_PREFIX));
  assert.ok(require('../shop-function/functions/order-alert.js').ALERT_PREFIX.startsWith(SHOP_MAIL_PREFIX));
});

test('the cases: a stranger may only place an order, the two admins see them', () => {
  const cases = shopRuleTests();
  const allowed = cases.filter(c => c.expectation === 'ALLOW');
  assert.ok(allowed.filter(c => !ADMIN_UIDS.includes(c.request.auth?.uid)).every(c => c.request.method === 'create' && c.request.path.endsWith('/shop_orders/PROBEA')));
  for (const uid of ADMIN_UIDS) for (const method of ['get', 'list', 'update'])
    assert.ok(allowed.some(c => c.request.auth?.uid === uid && c.request.method === method && c.request.path.includes('/shop_orders')), uid + ' ' + method);
});

function fakeApi({ content = liveLikeRules, fail = false, race = false } = {}) {
  const log = { writes: [], published: null, reads: 0 };
  return { log, request: async (path, options = {}) => {
    if (path.endsWith('releases/cloud.firestore')) {
      if (options.method === 'PATCH') { log.published = options.body.release.rulesetName; return {}; }
      if (log.published) return { rulesetName: log.published };
      return { rulesetName: 'projects/mathgen--app/rulesets/' + (race && log.reads++ ? 'other' : 'current') };
    }
    if (path.endsWith(':test')) return { testResults: options.body.testSuite.testCases.map(() => ({ state: fail ? 'FAILURE' : 'SUCCESS' })) };
    if (options.method === 'POST') { log.writes.push(options.body.source.files[0].content); return { name: 'projects/mathgen--app/rulesets/next' }; }
    return { source: { files: [{ name: 'firestore.rules', content }] } };
  } };
}
test('only apply and undo publish, only when every case passes and nothing changed meanwhile', async () => {
  for (const mode of ['read', 'test']) {
    const api = fakeApi();
    assert.equal((await publishShopRules({ request: api.request, mode })).changeNeeded, true);
    assert.deepEqual([api.log.writes.length, api.log.published], [0, null]);
  }
  const apply = fakeApi();
  assert.equal((await publishShopRules({ request: apply.request, mode: 'apply' })).changed, true);
  assert.equal(apply.log.writes[0], addShopRules(liveLikeRules));
  const undo = fakeApi({ content: addShopRules(liveLikeRules) });
  await publishShopRules({ request: undo.request, mode: 'undo' });
  assert.equal(undo.log.writes[0], liveLikeRules);
  for (const [options, message] of [[{ fail: true }, /Rules tests failed/], [{ race: true }, /changed during validation/]]) {
    const api = fakeApi(options);
    await assert.rejects(publishShopRules({ request: api.request, mode: 'apply' }), message);
    assert.equal(api.log.published, null);
  }
});

test('the outside probe asks only for things that do not exist', async () => {
  const seen = [];
  const run = status => probeStranger({ attempts: 1, fetchImpl: async (url, init) => { seen.push(url + (init?.body || '')); return { status: url.endsWith('shop_settings/config') ? 200 : status }; } });
  assert.equal((await run(403)).refused, true);
  assert.equal((await run(404)).refused, false);
  assert.ok(seen.every(s => /zz-?none/i.test(s) || s.endsWith('shop_settings/config')));
});
