// Independent of the portal's editable admin settings. The only data created by
// this feature is one boolean when the verified owner explicitly publishes.
// The owner check is a GET of a virtual (always absent) document.
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { appPackPreservedTests } from './app-packs-rules.mjs';

const project = 'projects/mathgen--app';
const releasePath = project + '/releases/cloud.firestore';
const root = 'polymathInterfaceReleases';
const owner = 'chungzhikai@gmail.com';
const predicate = ' && !isInterfaceReleasePath()';
const blanket = /allow read, write: if !isPermanentStudentHistoryPath\(\) && !isLiveServerPath\(\)(?: && !\w+\(\))*;/g;
const match = /^[ \t]*match\s+\/\{\w+=\*\*\}\s*\{/gm;
export const block = `    // BEGIN polymath-interface-release-v1
    function isInterfaceReleasePath() {
      return request.path[3] == '${root}';
    }
    function isInterfacePublisher() {
      return request.auth != null
        && request.auth.token.get('email_verified', false) == true
        && request.auth.token.get('email', '').lower() == '${owner}'
        && request.auth.token.get('firebase', {}).get('sign_in_provider', '') in ['google.com', 'password']
        && request.auth.token.get('centrePractice', false) == false;
    }
    match /${root}/{releaseId} {
      allow get: if releaseId.matches('^cer-tutor-20261221-[a-f0-9]{24}$')
        || (releaseId == 'preview' && isInterfacePublisher());
      allow create: if releaseId.matches('^cer-tutor-20261221-[a-f0-9]{24}$')
        && isInterfacePublisher()
        && request.resource.data.keys().hasOnly(['published'])
        && request.resource.data.published == true;
    }
    // END polymath-interface-release-v1

`;

export function addInterfaceRules(before) {
  if (typeof before !== 'string' || !before.includes('service cloud.firestore {')
      || before.match(/match\s+\/databases\/\{\w+\}\/documents\s*\{/g)?.length !== 1
      || before.match(/match\s+\/\{\w+=\*\*\}/g)?.length !== 1
      || before.match(blanket)?.length !== 1 || before.match(match)?.length !== 1
      || !before.includes("'cerAinsteinLiveSessions', 'cerAinsteinLiveLimits'"))
    throw new Error('Unrecognised shared rules. Nothing changed.');
  const clean = s => s.replace(block, '').replace(predicate, '');
  if (/isInterfacePublisher|isInterfaceReleasePath|polymath-interface-release|polymathInterfaceReleases/.test(before)) {
    if (!before.includes(block) || !before.match(blanket)[0].includes(predicate)
        || /isInterfacePublisher|isInterfaceReleasePath|polymath-interface-release|polymathInterfaceReleases/.test(clean(before)))
      throw new Error('Partial or different interface protection. Nothing changed.');
    return before;
  }
  const after = before.replace(match, all => block + all)
    .replace(blanket, line => line.slice(0, -1) + predicate + ';');
  if (clean(after) !== before) throw new Error('Unrelated permissions would change.');
  return after;
}

export function permissionTests() {
  const tests = [];
  const id = 'cer-tutor-20261221-' + 'a'.repeat(24);
  const verified = { email: owner, email_verified: true, firebase: { sign_in_provider: 'google.com' } };
  const identities = [
    ['owner', verified, true],
    ['mixed-case', { ...verified, email: owner.toUpperCase() }, true],
    ['verified-password', { ...verified, firebase: { sign_in_provider: 'password' } }, true],
    ['other-admin', { ...verified, admin: true, email: 'admin@polymathlc.com.sg' }],
    ['student', { ...verified, email: 'student@example.org' }],
    ['unverified', { ...verified, email_verified: false }],
    ['practice', { ...verified, centrePractice: true }],
    ['custom', { ...verified, firebase: { sign_in_provider: 'custom' } }],
    ['anonymous', {}],
    [null, null]
  ];
  for (const [uid, claims, permitted] of identities) {
    function check(key, method, allow, data = { published: true }) {
      const test = {
        expectation: allow ? 'ALLOW' : 'DENY',
        request: { method, path: '/databases/(default)/documents/' + root + (key ? '/' + key : ''),
          auth: uid ? { uid, token: { sub: uid, ...claims } } : null }
      };
      if (method === 'update' || method === 'create') test.request.resource = { data };
      if (method !== 'create') test.resource = { data };
      tests.push(test);
    }
    check(id, 'get', true);
    check(id, 'create', permitted);
    check(id, 'update', false);
    check(id, 'delete', false);
    check('preview', 'get', permitted);
    check('preview', 'create', false);
    check(id + '/other/test', 'get', false);
    check(id + '/other/test', 'create', false);
    check('', 'list', false);
    check('cer-tutor-20261221-x', 'create', false);
    check('test', 'get', false);
    if (permitted) {
      check(id, 'create', false, { published: false });
      check(id, 'create', false, { published: true, author: 'someone' });
      check(id, 'create', false, { published: 'true' });
    }
  }
  return tests;
}

async function validate(request, source, tests) {
  for (let i = 0; i < tests.length; i += 90) {
    const testCases = tests.slice(i, i + 90);
    const out = await request(project + ':test', 'POST', { source, testSuite: { testCases } });
    const failed = testCases.flatMap((item, j) => out.testResults?.[j]?.state === 'SUCCESS' ? [] : [i + j]);
    const errors = out.issues?.filter(issue => issue.severity === 'ERROR').map(x => x.description);
    if (failed.length || out.testResults?.length !== testCases.length || errors?.length)
      throw new Error('Rules simulation refused. ' + JSON.stringify({ failures: failed.slice(0, 10), errors }));
  }
}

// Use only the Rules API. No document reads, writes, or credential output.
export async function applyProtection(request, apply = false) {
  const previous = await request(releasePath);
  const valid = name => /^projects\/mathgen--app\/rulesets\/[a-zA-Z0-9_-]+$/.test(name);
  if (!valid(previous.rulesetName) || !previous.updateTime) throw new Error('Unexpected active rules.');
  const { source } = await request(previous.rulesetName);
  if (source?.files?.length !== 1) throw new Error('Expected one active source file.');
  const file = source.files[0];
  const updated = addInterfaceRules(file.content);
  const patch = { files: [{ ...file, content: updated }] };
  const preserved = appPackPreservedTests(file.content);
  const tests = permissionTests();
  if (updated !== file.content) await validate(request, source, preserved);
  await validate(request, patch, [...tests, ...preserved]);
  const checked = { accessChecks: tests.length, preservedChecks: preserved.length };
  if (!apply || updated === file.content) return { ...checked, changed: false };
  const candidate = await request(project + '/rulesets', 'POST', { source: patch });
  if (!valid(candidate.name)) throw new Error('Invalid ruleset name.');
  const latest = await request(releasePath);
  if (latest.rulesetName !== previous.rulesetName || latest.updateTime !== previous.updateTime)
    throw new Error('The shared rules changed during validation. Nothing activated.');
  await request(releasePath, 'PATCH', {
    release: { name: releasePath, rulesetName: candidate.name }, updateMask: 'rulesetName'
  });
  if ((await request(releasePath)).rulesetName !== candidate.name) throw new Error('Protection unconfirmed.');
  return { ...checked, changed: true, previous: previous.rulesetName, active: candidate.name };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.length === 1 && args[0] !== '--apply') throw new Error('Use --apply or no flag.');
  const cred = spawnSync('gcloud', ['auth', 'application-default', 'print-access-token'], { encoding: 'utf8' });
  if (cred.status || !cred.stdout?.trim()) throw new Error('Google credentials unavailable.');
  const request = async (path, method = 'GET', body) => {
    const res = await fetch('https://firebaserules.googleapis.com/v1/' + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(45000),
      headers: { Authorization: 'Bearer ' + cred.stdout.trim(), 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    if (!res.ok) throw new Error('Rules API ' + method + ' failed, HTTP ' + res.status);
    return res.json();
  };
  console.log(await applyProtection(request, args[0] === '--apply'));
}
