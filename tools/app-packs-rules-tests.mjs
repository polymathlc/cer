// Offline checks for the worksheet-links rules tool (tools/app-packs-rules.mjs).
// The live permission cases run against Google's Rules API in
// .github/workflows/app-packs-rules.yml before anything is published; these pin
// the patch's shape, its refusals, the publisher's safety, the permission cases
// and that app.js names the same admins.
//
//   node --test tools/app-packs-rules-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  addAppPackRules, APP_PACK_RULE, APP_PACK_RULE_V1, APP_LIBRARY_ID, APP_PACK_ADMINS, PREDICATE, appPackRuleTests, appPackPreservedTests,
  publishAppPackRules, ADMIN_UIDS, LOCK_PROBE_ID, CODE
} from './app-packs-rules.mjs';
import { addOfficeRules } from './office-rules.mjs';
import { addEnquiryRules } from './enquiry-rules.mjs';
import { addOnlineRules } from './online-rules.mjs';
import { addCsRules } from './cs-rules.mjs';
import { addShopGuardRules } from './shopguard-rules.mjs';

const read = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const original = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isLiveServerPath() {
      return request.path[3] in ['cerAinsteinLiveSessions', 'cerAinsteinLiveLimits'];
    }
    // BEGIN permanent-student-question-history-v1
    function isPermanentStudentHistoryPath() { return false; }
    match /{document=**} {
      allow read, write: if !isPermanentStudentHistoryPath() && !isLiveServerPath();
    }
  }
}`;
const live = addCsRules(addOnlineRules(addEnquiryRules(original)));
const liveWithOffice = addOfficeRules(live);
const liveWithShopGuard = addShopGuardRules(liveWithOffice);

test('one block and one predicate, on every shape of the catch-all', () => {
  for (const source of [original, live, liveWithOffice, liveWithShopGuard]) {
    const updated = addAppPackRules(source);
    assert.notEqual(updated, source);
    assert.equal(updated.replace(APP_PACK_RULE, '').replace(PREDICATE + ';', ';'), source);
    assert.equal((updated.match(/BEGIN polymath-app-packs-v\d/g) || []).length, 1);
    assert.ok(updated.includes('BEGIN polymath-app-packs-v2'));
    assert.match(updated, /&& !isAppPackPath\(\);\n    \}/);
    assert.ok(updated.includes(APP_PACK_RULE + '    match /{document=**} {'), 'right above the catch-all');
    assert.equal(addAppPackRules(updated), updated, 'installing twice changes nothing');
  }
  // Other tools still install on top of ours.
  const shopAfter = addShopGuardRules(addAppPackRules(liveWithOffice));
  assert.equal(addShopGuardRules(shopAfter), shopAfter);
  assert.equal(addAppPackRules(shopAfter), shopAfter);
});

test('v1 (live since 2026-12-08) upgrades to v2 in place, nothing else changes', () => {
  for (const source of [original, live, liveWithOffice, liveWithShopGuard]) {
    const withV1 = addAppPackRules(source).replace(APP_PACK_RULE, () => APP_PACK_RULE_V1);
    assert.ok(withV1.includes('BEGIN polymath-app-packs-v1'));
    const upgraded = addAppPackRules(withV1);
    assert.equal(upgraded, addAppPackRules(source), 'same as a fresh v2 install');
    assert.equal(upgraded.replace(APP_PACK_RULE, () => APP_PACK_RULE_V1), withV1);
    assert.equal(addAppPackRules(upgraded), upgraded);
    assert.ok(!upgraded.includes('polymath-app-packs-v1'));
  }
  const withV1 = addAppPackRules(original).replace(APP_PACK_RULE, () => APP_PACK_RULE_V1);
  assert.throws(() => addAppPackRules(withV1.replace(APP_PACK_RULE_V1, () => APP_PACK_RULE_V1 + APP_PACK_RULE_V1)));
  assert.throws(() => addAppPackRules(withV1.replace("allow delete: if isAppPackAdmin();", 'allow delete: if true;')));
});

test('the every-app page document: public read, admin-only writes, never a pack code', () => {
  assert.equal(APP_LIBRARY_ID, 'all-apps');
  assert.ok(!/^[0-9a-z]{10}$/.test(APP_LIBRARY_ID), 'no export can ever file it as a pack');
  assert.match(APP_PACK_RULE, /allow get: if isAppPackCode\(appPackCode\) \|\| isAppLibraryId\(appPackCode\);/);
  assert.match(APP_PACK_RULE, /\|\| isAppLibraryId\(appPackCode\) && isAppPackAdmin\(\);/);
  assert.match(APP_PACK_RULE, /allow update: if \(isAppPackCode\(appPackCode\) \|\| isAppLibraryId\(appPackCode\)\) && isAppPackAdmin\(\);/);
  const qa = read('question-apps.js');
  assert.match(qa, /const LIBRARY_ID = 'all-apps';/);
  const cases = appPackRuleTests();
  const lib = c => c.request.path.endsWith('/questionAppPacks/all-apps');
  assert.ok(cases.some(c => lib(c) && c.request.method === 'get' && !c.request.auth && c.expectation === 'ALLOW'));
  assert.ok(cases.filter(c => lib(c) && c.request.method !== 'get' && !ADMIN_UIDS.includes(c.request.auth?.uid)).every(c => c.expectation === 'DENY'));
  assert.ok(cases.filter(c => lib(c) && ['create', 'update'].includes(c.request.method) && ADMIN_UIDS.includes(c.request.auth?.uid)).length === 6);
});

test('unrecognised, partial and duplicate rules fail closed', () => {
  const installed = addAppPackRules(original);
  for (const value of [null, '', 'service cloud.storage {}',
    original.replace('!isLiveServerPath()', 'true'),
    original.replace("'cerAinsteinLiveSessions', 'cerAinsteinLiveLimits'", "'other'"),
    original.replace('// BEGIN permanent', '// BEGIN polymath-app-packs-v1\n    // BEGIN permanent'),
    original.replace('function isLiveServerPath', 'function isAppPackAdmin() { return true; }\n    function isLiveServerPath'),
    original.replace('// BEGIN permanent', 'match /questionAppPacks/{x} { allow read: if true; }\n    // BEGIN permanent'),
    original.replace('match /{document=**} {', 'match /{document=**} {\n    }\n    match /{other=**} {'),
    installed.replace(APP_PACK_RULE, () => APP_PACK_RULE + APP_PACK_RULE),
    installed.replace(PREDICATE, '')])
    assert.throws(() => addAppPackRules(value), String(value).slice(0, 80));
});

test('the block: public reads of real codes only, additions for verified admins only, balanced', () => {
  for (const email of APP_PACK_ADMINS) assert.ok(APP_PACK_RULE.includes(`'${email}'`));
  assert.ok(APP_PACK_RULE.includes("email_verified', false) == true"));
  assert.ok(APP_PACK_RULE.includes("code.matches('^[0-9a-z]{10}$')"));
  assert.ok(APP_PACK_RULE.includes("!request.resource.data.keys().hasAny(['extras', 'extrasBy', 'extrasUpdatedAt'])"));
  assert.ok(!/if true/.test(APP_PACK_RULE));
  assert.match(APP_PACK_RULE_V1, /allow update: if isAppPackCode\(appPackCode\) && isAppPackAdmin\(\);/);
  const n = s => (APP_PACK_RULE.match(new RegExp('\\' + s, 'g')) || []).length;
  assert.equal(n('{'), n('}'));
  assert.equal(n('('), n(')'));
  assert.equal(n('['), n(']'));
  assert.ok(!/^[0-9a-z]{10}$/.test(LOCK_PROBE_ID), 'the probe can never be a pack');
});

test('permission cases cover every reader and writer', () => {
  const cases = appPackRuleTests();
  const find = (path, method, uid, exp) => cases.some(c => c.request.path.endsWith('/documents/' + path) && c.request.method === method
    && (c.request.auth?.uid || null) === uid && c.expectation === exp);
  const pack = 'questionAppPacks/' + CODE;
  assert.ok(find(pack, 'get', null, 'ALLOW'), 'a student phone reads signed out');
  assert.ok(find('questionAppPacks/' + LOCK_PROBE_ID, 'get', null, 'DENY'), 'the probe answers 403 once installed');
  assert.ok(find(pack, 'create', 'ap-test-stranger', 'ALLOW'), 'a student export files a pack');
  assert.ok(find(pack, 'update', 'ap-test-stranger', 'DENY'));
  assert.ok(find(pack, 'update', null, 'DENY'));
  assert.ok(find(pack, 'update', 'ap-test-unverified', 'DENY'), 'an unverified admin email is a stranger');
  for (const uid of ADMIN_UIDS) assert.ok(find(pack, 'update', uid, 'ALLOW'), uid);
  assert.ok(!find('questionAppPacks', 'list', 'ap-test-admin', 'ALLOW'), 'the Rules API cannot pass a bare collection list');
  assert.match(APP_PACK_RULE, /allow list: if isAppPackAdmin\(\);/);
  assert.ok(find('questionAppPacks', 'list', 'ap-test-stranger', 'DENY'));
  assert.ok(cases.filter(c => c.request.method === 'create' && c.request.resource?.data?.extras && !ADMIN_UIDS.includes(c.request.auth?.uid)).every(c => c.expectation === 'DENY'));
  for (const c of cases) if (c.request.method === 'create') assert.equal(c.resource, undefined);
});

test('preserved cases keep look-alike paths open and carry Shop Guard when installed', () => {
  const plain = appPackPreservedTests(liveWithOffice), withShop = appPackPreservedTests(liveWithShopGuard);
  for (const path of ['questionAppPacksx/probe', 'users/probe/questionAppPacks/item'])
    assert.ok(plain.some(c => c.request.path.endsWith('/documents/' + path) && c.expectation === 'ALLOW'), path);
  assert.ok(!plain.some(c => c.request.path.includes('shopguard/cc-collectibles') && c.expectation === 'DENY'));
  assert.ok(withShop.some(c => c.request.path.includes('shopguard/cc-collectibles') && c.expectation === 'DENY'));
});

function fakeApi({ content = liveWithShopGuard, changeDuringValidation = false, failPermissions = false } = {}) {
  const log = { writes: [], tests: 0, published: null, reads: 0 };
  const request = async (path, options = {}) => {
    if (path.endsWith('releases/cloud.firestore')) {
      if (options.method === 'PATCH') { log.published = options.body.release.rulesetName; return {}; }
      log.reads++;
      if (log.published) return { rulesetName: log.published, updateTime: 'later' };
      const changed = changeDuringValidation && log.reads > 1;
      return { rulesetName: 'projects/mathgen--app/rulesets/' + (changed ? 'changed' : 'current'), updateTime: changed ? '2' : '1' };
    }
    if (path.endsWith(':test')) {
      log.tests += options.body.testSuite.testCases.length;
      return { testResults: options.body.testSuite.testCases.map(() => ({ state: failPermissions ? 'FAILURE' : 'SUCCESS' })) };
    }
    if (options.method === 'POST') { log.writes.push(options.body.source.files[0].content); return { name: 'projects/mathgen--app/rulesets/candidate' }; }
    return { source: { files: [{ name: 'firestore.rules', content }] } };
  };
  return { request, log };
}

test('publisher: read only reads, test publishes nothing, apply publishes once', async () => {
  const r = fakeApi();
  assert.equal((await publishAppPackRules({ request: r.request, readOnly: true })).changeNeeded, true);
  assert.equal(r.log.tests, 0); assert.equal(r.log.writes.length, 0);
  const t = fakeApi();
  const tested = await publishAppPackRules({ request: t.request });
  assert.equal(tested.mode, 'test'); assert.equal(t.log.published, null);
  const a = fakeApi();
  const applied = await publishAppPackRules({ request: a.request, deploy: true });
  assert.equal(applied.changed, true);
  assert.equal(a.log.writes[0], addAppPackRules(liveWithShopGuard));
});

test('publisher: failed cases or concurrent changes publish nothing', async () => {
  const failing = fakeApi({ failPermissions: true });
  await assert.rejects(publishAppPackRules({ request: failing.request, deploy: true }), /Rules tests failed/);
  assert.equal(failing.log.published, null);
  const racing = fakeApi({ changeDuringValidation: true });
  await assert.rejects(publishAppPackRules({ request: racing.request, deploy: true }), /changed during validation/);
  assert.equal(racing.log.published, null);
});

test('app.js names the same admins as the rule', () => {
  const app = read('app.js');
  const m = app.match(/const APP_PACK_ADMINS = (\[[^\]]*\]);/);
  assert.ok(m, 'APP_PACK_ADMINS in app.js');
  assert.deepEqual(JSON.parse(m[1].replace(/'/g, '"')), APP_PACK_ADMINS);
});
