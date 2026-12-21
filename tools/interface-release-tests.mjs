// Offline only. The real controller sees a simulated Auth user and Firestore
// API. The one create in the publish test only changes fixture memory.
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const source = readFileSync(new URL('../interface-release.js', import.meta.url), 'utf8');
const project = 'projects/mathgen--app/databases/(default)/documents';
const root = project + '/polymathInterfaceReleases';
const release = root + '/' + /const id = '([^']+)'/.exec(source)[1];
const owner = 'chungzhikai@gmail.com';
const fake = (changes = {}, tokenChanges = {}) => ({
  uid: 'owner-uid', email: owner, emailVerified: true, isAnonymous: false,
  getIdTokenResult: async force => {
    assert.equal(force, true);
    return { token: 'test-token', signInProvider: 'google.com',
      claims: { email: owner, sub: 'owner-uid', email_verified: true }, ...tokenChanges };
  }, ...changes
});

function setup(opts = {}) {
  let created = 0, reloads = 0;
  const events = {}, calls = [];
  const win = {}; win.top = opts.embedded ? {} : win; win.self = win;
  const state = { user: fake(), acting: false, ...opts };
  const document = { documentElement: { style: {} } };
  const record = { name: release, fields: { published: { booleanValue: true } }, createTime: 'now', updateTime: 'now' };
  const response = (status, data) => ({ status, json: async () => data });
  const denied = () => response(403, { error: { status: 'PERMISSION_DENIED' } });
  const missing = () => response(404, { error: { status: 'NOT_FOUND' } });
  async function fetch(url, init) {
    const target = url.slice('https://firestore.googleapis.com/v1/'.length);
    assert.equal(url, 'https://firestore.googleapis.com/v1/' + target);
    assert.equal(init.cache, 'no-store');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    calls.push([target, init.method]);
    if (state.offline) throw Error('offline');
    if (init.method === 'GET') {
      assert.equal(init.headers.Authorization, undefined);
      if (target === root + '/preview') return state.open ? missing() : denied();
      assert.equal(target, release);
      if (state.unavailable) return response(503, {});
      if (state.forged) return response(200, { ...record, name: 'some-other-release' });
      return state.published ? response(200, record) : missing();
    }
    assert.equal(init.headers.Authorization, 'Bearer test-token');
    if (target === project + ':batchGet') {
      assert.deepEqual(JSON.parse(init.body), { documents: [root + '/preview'] });
      if (state.delay) await state.delay;
      if (state.denied) return denied();
      if (state.generic) return missing();
      return response(200, [{ missing: root + '/preview', readTime: 'time' }]);
    }
    assert.equal(target, root + '?documentId=' + release.split('/').at(-1));
    assert.deepEqual(JSON.parse(init.body), { fields: record.fields });
    if (state.rejectWrite) return denied();
    created++;
    if (state.published) return response(409, {});
    if (!state.noConfirmation) state.published = true;
    return response(200, record);
  }
  const ctrl = vm.runInNewContext(source + '\ninterfaceRelease;', {
    setTimeout, clearTimeout, AbortController, fetch, window: win, document,
    location: { reload() { reloads++; } },
    addEventListener(name, fn) { events[name] = fn; }
  });
  const current = () => state.user;
  const acting = () => state.acting;
  return { state, document, calls, ctrl, events, writes: () => created, reloads: () => reloads,
    select: () => ctrl.select(state.user, current, acting),
    publish: () => ctrl.publish(state.user, current, acting) };
}

for (const [name, opts] of Object.entries({
  guest: { user: null }, anonymous: { user: fake({ isAnonymous: true }) },
  student: { user: fake({ email: 'learner@example.com' }) },
  anotherAdmin: { user: fake({ email: 'admin@polymathlc.com.sg', admin: true }) },
  unverified: { user: fake({ emailVerified: false }) },
  practice: { acting: true }, custom: { user: fake({}, { signInProvider: 'custom' }) },
  practiceClaim: { user: fake({}, { claims: { email: owner, email_verified: true, sub: 'owner-uid', centrePractice: true } }) },
  stale: { user: fake({ uid: 'another' }) }, unauthorised: { denied: true },
  catchAllOpen: { open: true }, forged: { forged: true }, generic404: { generic: true },
  offline: { offline: true }, unavailable: { unavailable: true }, unlockedMarker: { published: true, open: true }
})) {
  test('keeps the classic version and cannot publish, ' + name, async () => {
    const ui = setup(opts);
    assert.equal(await ui.select(), 'classic');
    assert.equal(ui.ctrl.enabled(), false);
    assert.equal(await ui.publish(), false);
    assert.equal(ui.writes(), 0);
  });
}

test('preview only reads, rechecks at publish, prevents duplicate requests and verifies the published result', async () => {
  const ui = setup();
  assert.equal(await ui.select(), 'owner');
  assert.equal(ui.ctrl.enabled(), true);
  assert.equal(ui.writes(), 0);
  assert.deepEqual(await Promise.all([ui.publish(),ui.publish()]), [true, false]);
  assert.equal(ui.writes(), 1);
  assert.equal(ui.calls.filter(([path]) => path.endsWith(':batchGet')).length, 2);
  ui.state.user = null;
  assert.equal(await ui.select(), 'public');
  assert.equal(await ui.publish(), false);
});

test('a second app reads the same marker and never needs a signed-in identity for a released interface', async () => {
  const ui = setup({ published: true, user: null });
  assert.equal(await ui.select(), 'public');
  assert.equal(ui.ctrl.enabled(), true);
  assert.equal(await ui.publish(), false);
  assert.equal(ui.writes(), 0);
});

test('signing out or switching accounts hides the old document before reloading', async () => {
  for (const user of [null, fake({ uid: 'other' }), fake({ emailVerified: false })]) {
    const ui = setup();
    await ui.select();
    ui.state.user = user;
    assert.equal(await ui.select(), null);
    assert.equal(ui.document.documentElement.inert, true);
    assert.equal(ui.reloads(), 1);
    assert.equal(ui.writes(), 0);
  }
});

for (const phase of ['preview', 'publish']) test('a slow ' + phase + ' cannot cross an account change', async () => {
  const ui = setup();
  if (phase === 'publish') await ui.select();
  let finish;
  ui.state.delay = new Promise(resolve => { finish = resolve; });
  const pending = phase === 'preview' ? ui.select() : ui.publish();
  await new Promise(resolve => setImmediate(resolve));
  ui.state.user = fake({ email: 'someone@example.com' });
  await ui.select();
  finish();
  assert.ok(!await pending);
  assert.equal(ui.writes(), 0);
  assert.equal(ui.ctrl.enabled(), false);
});

test('a restored private tab revalidates before display', async () => {
  const ui = setup();
  await ui.select();
  ui.events.pagehide({ persisted: true });
  assert.equal(ui.document.documentElement.style.visibility, 'hidden');
  ui.events.pageshow({ persisted: true });
  assert.equal(ui.reloads(), 1);
});

for (const mode of ['embedded','denied','acting','rejectWrite','noConfirmation']) {
  test('a failed publish is never presented as success, ' + mode, async () => {
    const ui = setup({ embedded: mode === 'embedded' });
    assert.equal(await ui.select(), 'owner');
    ui.state[mode] = true;
    assert.equal(await ui.publish(), false);
    assert.equal(ui.writes(), Number(mode === 'noConfirmation'));
  });
}
