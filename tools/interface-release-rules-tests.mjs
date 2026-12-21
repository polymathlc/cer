import test from 'node:test';
import assert from 'node:assert/strict';
import { addInterfaceRules, applyProtection, block, permissionTests } from './interface-release-rules.mjs';
import { addAppPackRules } from './app-packs-rules.mjs';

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

test('the patch affects only the new release collection, in either installation order', () => {
  for (const source of [original, addAppPackRules(original)]) {
    const changed = addInterfaceRules(source);
    assert.equal(addInterfaceRules(changed), changed);
    assert.equal(changed.replace(block, '').replace(' && !isInterfaceReleasePath()', ''), source);
    assert.match(changed, /request.path\[3\] == 'polymathInterfaceReleases'/);
    assert.equal(addAppPackRules(addAppPackRules(changed)), addAppPackRules(changed));
  }
});

test('a partial install, extra catch-all, changed owner or changed shape stops deployment', () => {
  const changed = addInterfaceRules(original);
  for (const invalid of [null, original + original, original + ' match /{other=**} {',
    original.replace('!isLiveServerPath()', 'true'), changed.replace(block, ''),
    changed.replace('chungzhikai', 'unrelated'), changed.replace(' && !isInterfaceReleasePath()', '')])
    assert.throws(() => addInterfaceRules(invalid));
});

test('only direct, verified owner sessions have permission to preview or create the exact release flag', () => {
  const tests = permissionTests();
  for (const c of tests.filter(c => c.expectation === 'ALLOW')) {
    const r = c.request;
    assert.ok(['get', 'create'].includes(r.method));
    if (r.method === 'get' && !r.path.endsWith('/preview')) continue;
    const token = r.auth.token;
    assert.equal(token.email_verified, true);
    assert.equal(token.email.toLowerCase(), 'chungzhikai@gmail.com');
    assert.ok(['password', 'google.com'].includes(token.firebase.sign_in_provider));
    assert.ok(!token.centrePractice);
    if (r.method === 'create') assert.deepEqual(r.resource.data, { published: true });
  }
  for (const who of [null, 'unverified', 'other-admin', 'custom', 'anonymous', 'practice', 'student']) {
    const denied = tests.filter(c => (c.request.auth?.uid ?? null) === who && c.expectation === 'DENY');
    assert.ok(denied.some(c => c.request.method === 'create' && c.request.path.includes('/cer-tutor-')));
    assert.ok(denied.some(c => c.request.method === 'get' && c.request.path.endsWith('/preview')));
  }
});

function fake(mode) {
  const calls = [];
  let reads = 0, active = 'projects/mathgen--app/rulesets/old';
  return {
    calls,
    request: async (path, method = 'GET', body) => {
      calls.push(method + ' ' + path);
      assert.match(path, /^projects\/mathgen--app(?:\/releases\/cloud\.firestore|\/rulesets(?:\/old)?|:test)$/);
      if (path.endsWith(':test')) return { testResults: body.testSuite.testCases.map(() =>
        ({ state: mode === 'fail' ? 'FAILURE' : 'SUCCESS' })) };
      if (method === 'PATCH') { active = body.release.rulesetName; return {}; }
      if (path.endsWith('/rulesets')) return { name: 'projects/mathgen--app/rulesets/new' };
      if (path.endsWith('/old')) return { source: { files: [{ content: mode === 'unchanged' ? addInterfaceRules(original) : original }] } };
      return { rulesetName: active, updateTime: mode === 'race' ? ++reads : 1 };
    }
  };
}

for (const mode of ['apply', 'dry', 'unchanged', 'race', 'fail']) {
  test('Rules API rollout, ' + mode, async () => {
    const { calls, request } = fake(mode);
    const run = applyProtection(request, mode !== 'dry');
    if (['race', 'fail'].includes(mode)) await assert.rejects(run);
    else assert.equal((await run).changed, mode === 'apply');
    assert.equal(calls.filter(c => c.startsWith('PATCH')).length, Number(mode === 'apply'));
    if (['dry', 'fail', 'unchanged'].includes(mode)) assert.equal(calls.filter(c => c.endsWith('/rulesets')).length, 0);
  });
}
