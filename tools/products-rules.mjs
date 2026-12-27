// 🔒 Buyers' details on /products: only the shop's admins may read them. A narrow
// migration of the CURRENT shared Firestore rules of mathgen--app.
//
// WHY. The shared catch-all is open, so on 2026-12-22 anybody could read and list
// `shop_orders` and `shop_checkouts` (names, WhatsApp numbers, emails, addresses)
// with no sign-in at all, and could change or delete an order.
//
// WHAT IT DOES. Like the Office, Online and /cs tools it never replaces the shared
// rules: it inserts one block and adds one predicate to the existing catch-all.
//   shop_orders            anyone may CREATE one (a PayNow order from the page, signed
//                          out); only SHOP_ADMINS read, list, change or delete them
//   shop_checkouts,        server only (card checkouts and their limits; the functions
//   shop_checkout_limits   use the Admin SDK, which rules never apply to)
//   mail/polymath-shop-*   the shop's receipts and new-order emails: SHOP_ADMINS may
//                          open one, nobody writes one from a browser
// shop_products and shop_settings are untouched: the page reads them signed out.
//
//   node tools/products-rules.mjs --firebase-tools <dir> --read   is it installed?
//   node tools/products-rules.mjs --firebase-tools <dir>          test only, change nothing
//   node tools/products-rules.mjs --firebase-tools <dir> --apply  test, then publish
//   node tools/products-rules.mjs --firebase-tools <dir> --undo   test, then take it out again
//   node tools/products-rules.mjs --setup                         write the CI key file
//   node tools/products-rules.mjs --probe                         is a stranger refused? (no key needed)
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describeRules, setupCredentials } from './online-rules.mjs';
import { officeRuleTests } from './office-rules.mjs';
import { lockPreservedTests, lockRuleTests, uniqueCases } from './private-data-rules.mjs';
import { signedOutLockVersion } from './signed-out-lock-core.mjs';

export const PROJECT = 'mathgen--app';
export { setupCredentials };
// Keep equal to ADMIN_EMAILS in products/index.html and SHOP_ADMINS in
// shop-function/functions/service.js (a test checks).
export const SHOP_ADMINS = ['chungzhikai@gmail.com', 'admin@polymathlc.com.sg'];
export const SHOP_SERVER_ONLY = ['shop_checkouts', 'shop_checkout_limits'];
export const SHOP_PRIVATE = ['shop_orders', ...SHOP_SERVER_ONLY];
export const SHOP_MAIL_PREFIX = 'polymath-shop-';
const list = a => JSON.stringify(a).replace(/"/g, "'").replace(/,/g, ', ');

export const SHOP_RULE = `    // BEGIN polymath-shop-private-v1
    // Polymath shop (polymathlc.com.sg/products): orders, card checkouts and the
    // shop's emails. The catch-all below skips these paths. Card checkouts are
    // server-only, so nothing here opens them.
    function isPolymathShopPath() {
      return request.path[3] in ${list(SHOP_PRIVATE)}
        || (request.path[3] == 'mail'
          && request.path != /databases/$(request.path[1])/documents/mail
          && request.path[4].matches('^${SHOP_MAIL_PREFIX}.*$'));
    }
    function isShopAdmin() {
      return request.auth != null
        && request.auth.token.get('email_verified', false) == true
        && request.auth.token.get('email', '').lower() in ${list(SHOP_ADMINS)};
    }
    // A buyer places a PayNow order without signing in, and can never read it back.
    match /shop_orders/{orderCode} {
      allow create: if true;
      allow read, update, delete: if isShopAdmin();
    }
    match /mail/{mailId} {
      allow get: if mailId.matches('^${SHOP_MAIL_PREFIX}.*$') && isShopAdmin();
    }
    // END polymath-shop-private-v1

`;

// The same catch-all shape every other narrow patch recognises. Only
// " && !isPolymathShopPath()" is added to its end, so their tools keep working.
const CATCH_ALL = /allow read, write: if !isPermanentStudentHistoryPath\(\) && !isLiveServerPath\(\)((?: && !\w+\(\))*);/g;
const CATCH_ALL_MATCH = /^([ \t]*)match\s+\/\{\w+=\*\*\}\s*\{/m;
const PREDICATE = ' && !isPolymathShopPath()';
const count = (source, pattern) => (source.match(pattern) || []).length;
const anyTrace = source => /polymath-shop-private-v1|isPolymathShopPath|function\s+isShopAdmin\b|match\s+\/shop_(orders|checkouts|checkout_limits)\//.test(source);

function recognise(source) {
  if (typeof source !== 'string' || !source.includes('service cloud.firestore {')
      || count(source, /match\s+\/databases\/\{\w+\}\/documents\s*\{/g) !== 1
      || count(source, /match\s+\/\{\w+=\*\*\}/g) !== 1)
    throw new Error('Unrecognized current shared rules; no rules changed.');
  const lines = source.match(CATCH_ALL) || [];
  if (lines.length !== 1) throw new Error('Expected one shared catch-all line; review changed rules first.');
  return lines[0];
}
export function isInstalled(source) {
  const line = recognise(source);
  if (!anyTrace(source)) return false;
  if (!(line.includes(PREDICATE + ';') || line.includes(PREDICATE + ' &&')) || !source.includes(SHOP_RULE)
      || count(source, /BEGIN polymath-shop-private-v1/g) !== 1 || count(source, /function isPolymathShopPath/g) !== 1
      || count(source, /function isShopAdmin/g) !== 1 || count(source, /isPolymathShopPath\(\)/g) !== 2)
    throw new Error('Partial or changed shop protection is already there; review the rules first.');
  return true;
}
/** Add the protection. Idempotent; refuses anything it does not recognise. */
export function addShopRules(source) {
  if (isInstalled(source)) return source;
  const updated = source.replace(CATCH_ALL_MATCH, whole => SHOP_RULE + whole)
    .replace(CATCH_ALL, line => line.slice(0, -1) + PREDICATE + ';');
  if (updated.replace(SHOP_RULE, '').replace(PREDICATE, '') !== source || !isInstalled(updated))
    throw new Error('Unrelated rules would change.');
  return updated;
}
/** Take it out again, exactly. */
export function removeShopRules(source) {
  if (!isInstalled(source)) return source;
  const updated = source.replace(SHOP_RULE, '').replace(CATCH_ALL, line => line.replace(PREDICATE, ''));
  if (anyTrace(updated) || source.length - updated.length !== SHOP_RULE.length + PREDICATE.length)
    throw new Error('Unrelated rules would change.');
  return updated;
}

/* ================= Permission tests (run by the Rules API) ================= */
const TOKENS = {
  'shop-test-admin': { email: 'chungzhikai@gmail.com', email_verified: true },
  'shop-test-centre': { email: 'Admin@PolymathLC.com.sg', email_verified: true },
  'shop-test-parent': { email: 'parent@example.com', email_verified: true },
  'shop-test-unverified': { email: 'admin@polymathlc.com.sg', email_verified: false },
  'shop-test-anonymous': {}
};
export const ADMIN_UIDS = ['shop-test-admin', 'shop-test-centre'];
export const OTHER_UIDS = [null, 'shop-test-parent', 'shop-test-unverified', 'shop-test-anonymous'];
export function shopCase(path, method, expectation, uid = null) {
  const data = { code: 'PROBEA', status: 'pending', total: 1, customer: { name: 'Probe' } };
  const test = { expectation, request: { path: '/databases/(default)/documents/' + path, method,
    auth: uid ? { uid, token: { sub: uid, ...TOKENS[uid] } } : null,
    ...(['create', 'update'].includes(method) ? { resource: { data } } : {}) } };
  if (method !== 'create') test.resource = { data };
  return test;
}
export function shopRuleTests() {
  const cases = [], all = ['get', 'list', 'create', 'update', 'delete'], docs = all.filter(m => m !== 'list');
  const everyone = [...OTHER_UIDS, ...ADMIN_UIDS];
  for (const uid of everyone) {
    const admin = ADMIN_UIDS.includes(uid);
    for (const method of docs) cases.push(shopCase('shop_orders/PROBEA', method, admin || method === 'create' ? 'ALLOW' : 'DENY', uid));
    // The Rules API matches a list against a document path, so an admin's ALLOW is asked
    // that way (as in office-rules.mjs); a real list query runs in the emulator check.
    cases.push(shopCase('shop_orders/PROBEA', 'list', admin ? 'ALLOW' : 'DENY', uid));
    if (!admin) cases.push(shopCase('shop_orders', 'list', 'DENY', uid));
    for (const method of all) cases.push(shopCase('shop_orders/PROBEA/nested/child', method, 'DENY', uid));
    for (const root of SHOP_SERVER_ONLY) {
      for (const method of docs) cases.push(shopCase(root + '/PROBEA', method, 'DENY', uid));
      cases.push(shopCase(root, 'list', 'DENY', uid));
    }
    for (const id of ['polymath-shop-order-PROBEA-admin', 'polymath-shop-receipt-PROBEA-1'])
      for (const method of docs) cases.push(shopCase('mail/' + id, method, admin && method === 'get' ? 'ALLOW' : 'DENY', uid));
  }
  return cases;
}
/** What must keep answering exactly as it does today: the shop's public side and every other app. */
export function shopPreservedTests(source) {
  const cases = [...lockPreservedTests(source)];
  if (signedOutLockVersion(source)) cases.push(...lockRuleTests(signedOutLockVersion(source)));
  if (source.includes('polymath-office-v1')) cases.push(...officeRuleTests());
  for (const path of ['shop_products/probe', 'shop_settings/config', 'shop_ordersX/probe', 'shop/probe', 'mail/not-polymath-shop-x', 'mail/unrelated-existing-mail'])
    for (const uid of [null, 'shop-test-parent', 'shop-test-admin'])
      for (const method of ['get', 'create', 'update', 'delete']) cases.push(shopCase(path, method, 'ALLOW', uid));
  for (const uid of [null, 'shop-test-admin']) cases.push(shopCase('shop_products', 'list', 'ALLOW', uid));
  return uniqueCases(cases);
}

async function validate(request, source, tests) {
  for (let offset = 0; offset < tests.length; offset += 100) {
    const batch = tests.slice(offset, offset + 100);
    const result = await request(`projects/${PROJECT}:test`, { method: 'POST', body: { source, testSuite: { testCases: batch } } });
    const failed = (result.testResults || []).flatMap((test, index) => test.state === 'SUCCESS' ? [] : [offset + index]);
    const errors = (result.issues || []).filter(issue => issue.severity === 'ERROR');
    if (result.testResults?.length !== batch.length || failed.length || errors.length)
      throw new Error('Rules tests failed; active rules unchanged: ' + JSON.stringify({ failed: failed.length, expected: batch.length, received: result.testResults?.length || 0,
        cases: failed.slice(0, 10).map(index => ({ path: tests[index].request.path, method: tests[index].request.method, expected: tests[index].expectation, uid: tests[index].request.auth?.uid || null })),
        issues: errors.map(issue => ({ description: issue.description, sourcePosition: issue.sourcePosition })) }));
  }
}
/** mode: 'read' | 'test' | 'apply' | 'undo'. Nothing is published unless every case passes. */
export async function publishShopRules({ request, mode = 'test' }) {
  if (!['read', 'test', 'apply', 'undo'].includes(mode)) throw new Error('Unknown mode ' + mode);
  const releasePath = `projects/${PROJECT}/releases/cloud.firestore`, prefix = `projects/${PROJECT}/rulesets/`;
  const valid = name => typeof name === 'string' && name.startsWith(prefix) && !name.slice(prefix.length).includes('/');
  const previous = await request(releasePath);
  if (!valid(previous.rulesetName)) throw new Error('Unexpected current ruleset.');
  const production = await request(previous.rulesetName), files = production.source?.files;
  if (!Array.isArray(files) || files.length !== 1) throw new Error('Unexpected current rules files.');
  const original = files[0].content;
  let content, installed;
  try { installed = isInstalled(original); content = mode === 'undo' ? removeShopRules(original) : addShopRules(original); }
  catch (error) { error.message += ' Current rules outline: ' + JSON.stringify(describeRules(original)); throw error; }
  const changed = original !== content, sourceSha256 = createHash('sha256').update(content).digest('hex');
  if (mode === 'read') return { mode, installed, changeNeeded: changed, ruleset: previous.rulesetName, sourceSha256 };
  const source = { files: [{ ...files[0], content }] }, preserved = shopPreservedTests(original);
  // They must already hold on today's rules, so a surprise stops here.
  if (changed) await validate(request, production.source, preserved);
  const after = mode === 'undo' ? preserved : [...preserved, ...shopRuleTests()];
  await validate(request, source, after);
  if (!['apply', 'undo'].includes(mode) || !changed)
    return { mode, installed, changed: false, changeNeeded: changed, validated: after.length, ruleset: previous.rulesetName, sourceSha256 };
  const candidate = await request(`projects/${PROJECT}/rulesets`, { method: 'POST', body: { source } });
  if (!valid(candidate.name)) throw new Error('Unexpected candidate ruleset.');
  const latest = await request(releasePath);
  if (latest.rulesetName !== previous.rulesetName || latest.updateTime !== previous.updateTime)
    throw new Error('Active rules changed during validation; retry against current rules.');
  await request(releasePath, { method: 'PATCH', body: { release: { name: releasePath, rulesetName: candidate.name }, updateMask: 'rulesetName' } });
  if ((await request(releasePath)).rulesetName !== candidate.name) throw new Error('Cannot verify the published rules.');
  return { mode, installed: mode === 'apply', changed: true, validated: after.length, previousRuleset: previous.rulesetName, ruleset: candidate.name, sourceSha256 };
}

/* ================= The outside view ================= */
// Asks as anybody could, with no sign-in, but only for made-up documents and a query
// that matches nothing, so no buyer's details are ever fetched. 403 = refused.
export async function probeStranger({ fetchImpl = fetch, attempts = 12, waitMs = 10000, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
  const nothing = name => ({ structuredQuery: { from: [{ collectionId: name }], limit: 1,
    where: { fieldFilter: { field: { fieldPath: 'zzNone' }, op: 'EQUAL', value: { stringValue: 'zz-none' } } } } });
  let last = {};
  for (let i = 0; i < attempts; i++) {
    last = {};
    for (const doc of ['shop_orders/zz-none', 'shop_checkouts/zz-none', 'mail/polymath-shop-order-ZZNONE-admin', 'mail/polymath-shop-receipt-ZZNONE-1'])
      last[doc] = (await fetchImpl(base + '/' + doc)).status;
    for (const name of ['shop_orders', 'shop_checkouts'])
      last[name + ' (list)'] = (await fetchImpl(base + ':runQuery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(nothing(name)) })).status;
    const shop = (await fetchImpl(base + '/shop_settings/config')).status;
    if (Object.values(last).every(status => status === 403)) return { refused: true, shopStillOpens: shop === 200, statuses: last, attempts: i + 1 };
    if (i < attempts - 1) await sleep(waitMs);
  }
  return { refused: false, statuses: last, attempts };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const flags = process.argv.slice(2);
  if (flags.length === 1 && flags[0] === '--setup') {
    setupCredentials();
    console.log('Service-account key ready (not shown).');
  } else if (flags.length === 1 && flags[0] === '--probe') {
    console.log(JSON.stringify(await probeStranger(process.env.PROBE_ONCE ? { attempts: 1 } : {}), null, 2));
  } else {
    const index = flags.indexOf('--firebase-tools'), cliRoot = index >= 0 ? flags.splice(index, 2)[1] : null;
    const modes = { '--read': 'read', '--apply': 'apply', '--undo': 'undo' };
    if (!cliRoot || cliRoot.startsWith('--') || flags.length > 1 || flags.some(flag => !modes[flag]))
      throw new Error('Use --firebase-tools <installed-package-directory>, optionally --read, --apply or --undo; or --setup; or --probe.');
    const mode = flags.length ? modes[flags[0]] : 'test';
    const require = createRequire(import.meta.url), cli = name => require(resolve(cliRoot, 'lib', name));
    const { Command } = cli('command'), { requireAuth } = cli('requireAuth'), { logger } = cli('logger'), { Client } = cli('apiv2');
    logger.silent = true;
    const command = new Command('products:rules').before(requireAuth).action(async () => {
      const client = new Client({ urlPrefix: 'https://firebaserules.googleapis.com', apiVersion: 'v1' });
      const request = async (path, options = {}) => {
        try { return (await client.request({ method: options.method || 'GET', path, ...(options.body ? { body: options.body } : {}),
          skipLog: { reqHeaders: true, reqBody: true, resHeaders: true, resBody: true } })).body; }
        catch (error) { throw new Error('Rules API failed (HTTP ' + (error.status || error.statusCode || 'unknown') + ') on ' + (options.method || 'GET') + ' ' + path.replace(/rulesets\/[\w-]+/, 'rulesets/…') + ': ' + String(error.context?.body?.error?.message || error.message || '').slice(0, 400)); }
      };
      console.log(JSON.stringify(await publishShopRules({ request, mode }), null, 2));
    });
    await command.runner()({ project: PROJECT, projectId: PROJECT, projectNumber: '165654161198', nonInteractive: true, cwd: process.cwd() });
  }
}
