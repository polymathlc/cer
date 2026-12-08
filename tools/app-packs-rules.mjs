// Narrow migration of the CURRENT shared Firestore rules for the worksheet
// apps links (polymathlc.com.sg/apps#<code>, cer v1.488.0). Like the Office and
// Shop Guard tools it never replaces the shared rules: it inserts one block for
// questionAppPacks/{code} and adds one predicate to the existing catch-all, so
// every other app keeps exactly the permissions it has today.
//
// WHY. A printed worksheet's short link must stay the same for ever, so the
// page it opens has to be able to GROW: the teacher adds videos, more apps and
// links after the sheet is handed out (`extras` on the pack). The printed apps
// are protected by their hash; the additions are not, so only the centre's
// admins may write them. The shared catch-all is OPEN, so without this block
// anyone holding the public web config could put a video on a student's page.
// apps/index.html therefore shows additions ONLY once this is live: a
// signed-out GET of questionAppPacks/_lock_probe must come back 403 (the id is
// not a pack code, so the block refuses it; the open catch-all would say 404).
//
// What it allows (everything else on other paths is untouched):
//   get     anyone, any real pack code          (students' phones, signed out)
//   create  any signed-in account, but no additions (every worksheet export)
//           an admin, with additions
//   update / delete / list   admins only (verified email in APP_PACK_ADMINS)
//
//   node tools/app-packs-rules.mjs --firebase-tools <dir> --read   is it installed?
//   node tools/app-packs-rules.mjs --firebase-tools <dir>          test only, change nothing
//   node tools/app-packs-rules.mjs --firebase-tools <dir> --apply  test, then publish
//   node tools/app-packs-rules.mjs --setup                         write the CI key file
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { shopGuardPreservedTests, shopGuardRuleTests } from './shopguard-rules.mjs';
import { describeRules, setupCredentials } from './online-rules.mjs';
import { withSignedOutLock } from './signed-out-lock-core.mjs';

export const PROJECT = 'mathgen--app';
// Keep equal to APP_PACK_ADMINS in app.js (a test checks).
export const APP_PACK_ADMINS = ['chungzhikai@gmail.com', 'admin@polymathlc.com.sg'];
export const APP_PACK_ROOT = 'questionAppPacks';
export const APP_PACK_EXTRA_FIELDS = ['extras', 'extrasBy', 'extrasUpdatedAt'];
export const LOCK_PROBE_ID = '_lock_probe';
// The every-app page's one document (QuestionApps.LIBRARY_ID; a test holds it).
export const APP_LIBRARY_ID = 'all-apps';
const list = a => JSON.stringify(a).replace(/"/g, "'").replace(/,/g, ', ');

// v1 (published 2026-12-08), kept byte for byte so it can be upgraded in place.
export const APP_PACK_RULE_V1 = `    // BEGIN polymath-app-packs-v1
    // Worksheet apps links (polymathlc.com.sg/apps#<code>): anyone reads a
    // pack, any signed-in export files a new one, and only the centre's admins
    // add videos / apps / links to it or change it later. The catch-all below
    // skips this path. A non-code id (the page's _lock_probe) is refused.
    function isAppPackPath() {
      return request.path[3] == '${APP_PACK_ROOT}';
    }
    function isAppPackAdmin() {
      return request.auth != null
        && request.auth.token.get('email_verified', false) == true
        && request.auth.token.get('email', '').lower() in ${list(APP_PACK_ADMINS)};
    }
    function isAppPackCode(code) {
      return code.matches('^[0-9a-z]{10}$');
    }
    match /${APP_PACK_ROOT}/{appPackCode} {
      allow get: if isAppPackCode(appPackCode);
      allow list: if isAppPackAdmin();
      allow create: if isAppPackCode(appPackCode) && request.auth != null
        && (isAppPackAdmin() || !request.resource.data.keys().hasAny(${list(APP_PACK_EXTRA_FIELDS)}));
      allow update: if isAppPackCode(appPackCode) && isAppPackAdmin();
      allow delete: if isAppPackAdmin();
    }
    // END polymath-app-packs-v1

`;

export const APP_PACK_RULE = `    // BEGIN polymath-app-packs-v2
    // Worksheet apps links (polymathlc.com.sg/apps#<code>): anyone reads a
    // pack, any signed-in export files a new one, and only the centre's admins
    // add videos / apps / links to it or change it later. The catch-all below
    // skips this path. A non-code id (the page's _lock_probe) is refused.
    // v2: one more document, ${APP_LIBRARY_ID}, the "every app, every topic"
    // page (polymathlc.com.sg/apps): anyone reads it, admins alone write it.
    function isAppPackPath() {
      return request.path[3] == '${APP_PACK_ROOT}';
    }
    function isAppPackAdmin() {
      return request.auth != null
        && request.auth.token.get('email_verified', false) == true
        && request.auth.token.get('email', '').lower() in ${list(APP_PACK_ADMINS)};
    }
    function isAppPackCode(code) {
      return code.matches('^[0-9a-z]{10}$');
    }
    function isAppLibraryId(code) {
      return code == '${APP_LIBRARY_ID}';
    }
    match /${APP_PACK_ROOT}/{appPackCode} {
      allow get: if isAppPackCode(appPackCode) || isAppLibraryId(appPackCode);
      allow list: if isAppPackAdmin();
      allow create: if isAppPackCode(appPackCode) && request.auth != null
        && (isAppPackAdmin() || !request.resource.data.keys().hasAny(${list(APP_PACK_EXTRA_FIELDS)}))
        || isAppLibraryId(appPackCode) && isAppPackAdmin();
      allow update: if (isAppPackCode(appPackCode) || isAppLibraryId(appPackCode)) && isAppPackAdmin();
      allow delete: if isAppPackAdmin();
    }
    // END polymath-app-packs-v2

`;

const CATCH_ALL = /allow read, write: if !isPermanentStudentHistoryPath\(\) && !isLiveServerPath\(\)((?: && !\w+\(\))*);/g;
const CATCH_ALL_MATCH = /^([ \t]*)match\s+\/\{\w+=\*\*\}\s*\{/m;
export const PREDICATE = ' && !isAppPackPath()';

function count(source, pattern) { return (source.match(pattern) || []).length; }

export function addAppPackRules(source) {
  if (typeof source !== 'string' || !source.includes('service cloud.firestore {')
      || count(source, /match\s+\/databases\/\{\w+\}\/documents\s*\{/g) !== 1
      || count(source, /match\s+\/\{\w+=\*\*\}/g) !== 1
      || !source.includes("'cerAinsteinLiveSessions', 'cerAinsteinLiveLimits'"))
    throw new Error('Unrecognized current shared rules; no rules changed.');
  const lines = source.match(CATCH_ALL) || [];
  if (lines.length !== 1)
    throw new Error('Expected one shared catch-all line; review changed rules first.');
  const installed = lines[0].includes(PREDICATE + ';') || lines[0].includes(PREDICATE + ' &&');
  if (installed) {
    // v1 → v2 in place: the same predicate, the block swapped byte for byte.
    const v1 = source.includes(APP_PACK_RULE_V1) && !source.includes(APP_PACK_RULE);
    const block = v1 ? APP_PACK_RULE_V1 : APP_PACK_RULE;
    if (!source.includes(block) || count(source, /BEGIN polymath-app-packs-v\d/g) !== 1
        || count(source, /function isAppPackPath/g) !== 1 || count(source, /isAppPackPath\(\)/g) !== 2)
      throw new Error('Ambiguous existing worksheet-link protection.');
    if (!v1) return source;
    const upgraded = source.replace(APP_PACK_RULE_V1, () => APP_PACK_RULE);
    if (upgraded.replace(APP_PACK_RULE, () => APP_PACK_RULE_V1) !== source) throw new Error('Unrelated rules would change.');
    return upgraded;
  }
  if (source.includes('polymath-app-packs-v') || source.includes('isAppPackPath')
      || /function\s+isAppPackAdmin\b/.test(source) || /function\s+isAppLibraryId\b/.test(source) || new RegExp(`match\\s+/${APP_PACK_ROOT}/`).test(source))
    throw new Error('A partial worksheet-link protection is already there; review changed rules first.');
  const updated = source.replace(CATCH_ALL_MATCH, whole => APP_PACK_RULE + whole)
    .replace(CATCH_ALL, line => line.slice(0, -1) + PREDICATE + ';');
  if (updated.replace(APP_PACK_RULE, '').replace(PREDICATE + ';', ';') !== source)
    throw new Error('Unrelated rules would change.');
  return updated;
}

/* ================= Permission tests (run by the Rules API) ================= */
const ADMIN = 'ap-test-admin', STRANGER = 'ap-test-stranger';
const TOKENS = {
  [ADMIN]: { email: 'chungzhikai@gmail.com', email_verified: true },
  'ap-test-admin-caps': { email: 'ChungZhiKai@Gmail.com', email_verified: true },
  'ap-test-centre': { email: 'admin@polymathlc.com.sg', email_verified: true },
  [STRANGER]: { email: 'student@example.com', email_verified: true },
  'ap-test-unverified': { email: 'chungzhikai@gmail.com', email_verified: false },
  'ap-test-anonymous': {}
};
export const ADMIN_UIDS = [ADMIN, 'ap-test-admin-caps', 'ap-test-centre'];
export const SIGNED_IN_UIDS = [STRANGER, 'ap-test-unverified', 'ap-test-anonymous'];
export const CODE = '1n6044k0d9';

export function appPackCase(path, method, expectation, uid = null, { data = { v: 1, items: [] } } = {}) {
  const test = { expectation, request: {
    path: '/databases/(default)/documents/' + path, method,
    auth: uid ? { uid, token: { sub: uid, ...(TOKENS[uid] || {}) } } : null,
    ...(['create', 'update'].includes(method) ? { resource: { data } } : {})
  } };
  if (method !== 'create') test.resource = { data };
  return test;
}

export function appPackRuleTests() {
  const cases = [];
  const plain = { v: 1, code: CODE, title: 'Heat', items: [{ n: '3', id: 'a', token: 'b' }] };
  const withExtras = { ...plain, extras: [{ kind: 'video', url: 'https://www.youtube.com/watch?v=probe' }] };
  const path = APP_PACK_ROOT + '/' + CODE;
  // Anyone reads a real pack; nobody reads the probe or a non-code id.
  for (const uid of [null, ...SIGNED_IN_UIDS, ...ADMIN_UIDS]) {
    cases.push(appPackCase(path, 'get', 'ALLOW', uid, { data: withExtras }));
    for (const id of [LOCK_PROBE_ID, 'NOT-A-CODE', '1n6044k0d', '1n6044k0d9x'])
      cases.push(appPackCase(APP_PACK_ROOT + '/' + id, 'get', 'DENY', uid));
  }
  // Signed out: nothing but reading.
  for (const method of ['create', 'update', 'delete', 'list'])
    cases.push(appPackCase(method === 'list' ? APP_PACK_ROOT : path, method, 'DENY', null, { data: plain }));
  // Any signed-in export files a new pack, but never with additions.
  for (const uid of SIGNED_IN_UIDS) {
    cases.push(appPackCase(path, 'create', 'ALLOW', uid, { data: plain }));
    cases.push(appPackCase(path, 'create', 'DENY', uid, { data: withExtras }));
    for (const field of APP_PACK_EXTRA_FIELDS)
      cases.push(appPackCase(path, 'create', 'DENY', uid, { data: { ...plain, [field]: 'x' } }));
    cases.push(appPackCase(APP_PACK_ROOT + '/' + LOCK_PROBE_ID, 'create', 'DENY', uid, { data: plain }));
    for (const method of ['update', 'delete']) cases.push(appPackCase(path, method, 'DENY', uid, { data: withExtras }));
    cases.push(appPackCase(APP_PACK_ROOT, 'list', 'DENY', uid));
  }
  // Admins do everything on real codes. Their LIST is not pinned here: the
  // Rules API matches a bare collection path against nothing under
  // /questionAppPacks/{code} and answers DENY even for an admin (as Shop Guard
  // found for its top-level collection), while a real query is matched with the
  // {code} wildcard and is allowed by `allow list: if isAppPackAdmin()`.
  for (const uid of ADMIN_UIDS) {
    for (const method of ['create', 'update']) cases.push(appPackCase(path, method, 'ALLOW', uid, { data: withExtras }));
    cases.push(appPackCase(path, 'delete', 'ALLOW', uid, { data: withExtras }));
    cases.push(appPackCase(APP_PACK_ROOT + '/' + LOCK_PROBE_ID, 'create', 'DENY', uid, { data: plain }));
  }
  // v2: the every-app page. Anyone reads it; only admins write it, even signed in.
  const lib = APP_PACK_ROOT + '/' + APP_LIBRARY_ID;
  const library = { v: 1, kind: 'library', title: 'Every app', topics: [] };
  for (const uid of [null, ...SIGNED_IN_UIDS, ...ADMIN_UIDS]) {
    cases.push(appPackCase(lib, 'get', 'ALLOW', uid, { data: library }));
    for (const id of [APP_LIBRARY_ID + 'x', 'All-apps', 'all_apps'])
      cases.push(appPackCase(APP_PACK_ROOT + '/' + id, 'get', 'DENY', uid));
  }
  for (const uid of [null, ...SIGNED_IN_UIDS])
    for (const method of ['create', 'update', 'delete']) cases.push(appPackCase(lib, method, 'DENY', uid, { data: library }));
  for (const uid of ADMIN_UIDS)
    for (const method of ['create', 'update', 'delete']) cases.push(appPackCase(lib, method, 'ALLOW', uid, { data: library }));
  return cases;
}

// Everything around the packs keeps its current permissions: Shop Guard's
// preserved set (which carries Office and the other installed protections),
// Shop Guard's own cases when it is installed, and look-alike paths.
export function appPackPreservedTests(source) {
  const cases = [...shopGuardPreservedTests(source)];
  if (source.includes('polymath-shopguard-v1')) cases.push(...shopGuardRuleTests());
  const extra = [];
  for (const path of ['questionAppPacksx/probe', 'questionAppPack/probe', 'users/probe/questionAppPacks/item', 'polymathTutorPapers/p1234567890'])
    for (const method of ['get', 'create', 'update', 'delete']) extra.push(appPackCase(path, method, 'ALLOW'));
  return [...cases, ...withSignedOutLock(source, extra)];
}

async function validate(request, project, source, tests) {
  for (let offset = 0; offset < tests.length; offset += 100) {
    const batch = tests.slice(offset, offset + 100);
    const result = await request(`projects/${project}:test`, { method: 'POST', body: { source, testSuite: { testCases: batch } } });
    const failed = (result.testResults || []).flatMap((test, index) => test.state === 'SUCCESS' ? [] : [offset + index]);
    if (result.testResults?.length !== batch.length || failed.length || (result.issues || []).some(issue => issue.severity === 'ERROR'))
      throw new Error('Rules tests failed; active rules unchanged: ' + JSON.stringify({ failed: failed.length, expected: batch.length, received: result.testResults?.length || 0,
        cases: failed.slice(0, 10).map(index => ({ path: tests[index].request.path, method: tests[index].request.method,
          expected: tests[index].expectation, uid: tests[index].request.auth?.uid || null })),
        issues: (result.issues || []).filter(issue => issue.severity === 'ERROR').map(issue => ({ description: issue.description, sourcePosition: issue.sourcePosition })) }));
  }
}

export async function publishAppPackRules({ request, deploy = false, readOnly = false }) {
  if (deploy && readOnly) throw new Error('Read and apply modes are exclusive.');
  const releasePath = `projects/${PROJECT}/releases/cloud.firestore`;
  const previous = await request(releasePath);
  const valid = name => typeof name === 'string' && name.startsWith(`projects/${PROJECT}/rulesets/`) && !name.slice(`projects/${PROJECT}/rulesets/`.length).includes('/');
  if (!valid(previous.rulesetName)) throw new Error('Unexpected current ruleset.');
  const production = await request(previous.rulesetName), files = production.source?.files;
  if (!Array.isArray(files) || files.length !== 1) throw new Error('Unexpected current rules files.');
  const original = files[0].content;
  let content;
  try { content = addAppPackRules(original); }
  catch (error) { error.message += ' Current rules outline: ' + JSON.stringify(describeRules(original)); throw error; }
  const changed = original !== content;
  const sourceSha256 = createHash('sha256').update(content).digest('hex');
  if (readOnly) return { mode: 'read', changeNeeded: changed, ruleset: previous.rulesetName, sourceSha256 };
  const source = { files: [{ ...files[0], content }] }, preserved = appPackPreservedTests(original);
  // The preserved expectations must already hold on today's rules, so a surprise
  // in the live rules stops here instead of being "fixed" by us.
  if (changed) await validate(request, PROJECT, production.source, preserved);
  const tests = [...preserved, ...appPackRuleTests()];
  await validate(request, PROJECT, source, tests);
  if (!deploy || !changed) return { mode: deploy ? 'apply' : 'test', changed: false, changeNeeded: changed, validated: tests.length, ruleset: previous.rulesetName, sourceSha256 };
  const candidate = await request(`projects/${PROJECT}/rulesets`, { method: 'POST', body: { source } });
  if (!valid(candidate.name)) throw new Error('Unexpected candidate ruleset.');
  const latest = await request(releasePath);
  if (latest.rulesetName !== previous.rulesetName || latest.updateTime !== previous.updateTime)
    throw new Error('Active rules changed during validation; retry against current rules.');
  await request(releasePath, { method: 'PATCH', body: { release: { name: releasePath, rulesetName: candidate.name }, updateMask: 'rulesetName' } });
  if ((await request(releasePath)).rulesetName !== candidate.name) throw new Error('Cannot verify published worksheet-link protection.');
  return { mode: 'apply', changed: true, validated: tests.length, previousRuleset: previous.rulesetName, ruleset: candidate.name, sourceSha256 };
}

export { setupCredentials };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const flags = process.argv.slice(2);
  if (flags.length === 1 && flags[0] === '--setup') {
    setupCredentials();
    console.log('Service-account key ready (not shown).');
  } else {
    const index = flags.indexOf('--firebase-tools');
    const cliRoot = index >= 0 ? flags.splice(index, 2)[1] : null;
    if (!cliRoot || cliRoot.startsWith('--') || flags.length > 1 || flags.some(flag => !['--read', '--apply'].includes(flag)))
      throw new Error('Use --firebase-tools <installed-package-directory>, optionally --read or --apply; or --setup.');
    const require = createRequire(import.meta.url), cli = name => require(resolve(cliRoot, 'lib', name));
    const { Command } = cli('command'), { requireAuth } = cli('requireAuth'), { logger } = cli('logger'), { Client } = cli('apiv2');
    logger.silent = true;
    const command = new Command('app-packs:rules').before(requireAuth).action(async () => {
      const client = new Client({ urlPrefix: 'https://firebaserules.googleapis.com', apiVersion: 'v1' });
      const request = async (path, options = {}) => {
        try { return (await client.request({ method: options.method || 'GET', path, ...(options.body ? { body: options.body } : {}),
          skipLog: { reqHeaders: true, reqBody: true, resHeaders: true, resBody: true } })).body; }
        catch (error) { throw new Error('Rules API failed (HTTP ' + (error.status || error.statusCode || 'unknown') + ') on ' + (options.method || 'GET') + ' ' + path.replace(/rulesets\/[\w-]+/, 'rulesets/…') + ': ' + String(error.context?.body?.error?.message || error.message || '').slice(0, 400)); }
      };
      console.log(JSON.stringify(await publishAppPackRules({ request, deploy: flags.includes('--apply'), readOnly: flags.includes('--read') }), null, 2));
    });
    await command.runner()({ project: PROJECT, projectId: PROJECT, projectNumber: '165654161198', nonInteractive: true, cwd: process.cwd() });
  }
}
