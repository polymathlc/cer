// 📱 The Google window on an iPad (student/google-window.js): opened in the tap, handed to Firebase, never a redirect.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const SOURCE = read('student/google-window.js');
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15';
const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const HANDLER = 'https://mathgen--app.firebaseapp.com/__/auth/handler?apiKey=x';

function lab(ua, { blocked = false } = {}) {
  const opened = [];
  const win = { navigator: { userAgent: ua }, Promise, Error, Date, Object, String };
  const open = win.open = function (url, name) {
    if (blocked) return null;
    const w = { url, name, closed: false, close() { this.closed = true; }, document: { title: '', body: {} }, location: { replace(u) { w.url = u; } } };
    opened.push(w); return w;
  };
  win.window = win;
  vm.runInNewContext(SOURCE, win);
  const auth = { asked: 0, signInWithPopup() { auth.asked++; return new Promise((ok, no) => { auth.ok = ok; auth.no = no; }); }, signInWithRedirect() { throw new Error('never'); } };
  return { win, open, opened, auth, G: win.PolymathGoogleWindow };
}

test('on an iPad the window is open before signIn returns, and Firebase is handed that one', async () => {
  const x = lab(IPAD), p = x.G.signIn(x.auth, {});
  assert.equal(x.opened.length, 1);
  assert.equal(x.opened[0].url, '');
  const given = x.win.open(HANDLER, 'sdk', 'width=500');       // Firebase, seconds later
  assert.equal(given, x.opened[0]);
  assert.equal(given.url, HANDLER);
  assert.equal(x.opened.length, 1, 'no second window');
  x.auth.ok({ user: 1 });
  assert.deepEqual(await p, { user: 1 });
  assert.equal(x.win.open, x.open, 'the browser has its own window.open back');
  assert.equal(given.closed, false, 'Firebase closes its own window');
});

test('any other window the page opens meanwhile is left alone', () => {
  const x = lab(IPAD); x.G.signIn(x.auth, {}).catch(() => {});
  const w = x.win.open('https://example.com/a', 'b');
  assert.equal(w.url, 'https://example.com/a');
  assert.equal(x.opened.length, 2);
});

test('a sign-in that fails before Firebase opens anything takes the empty window away', async () => {
  const x = lab(IPAD), p = x.G.signIn(x.auth, {});
  x.auth.no(Object.assign(new Error('x'), { code: 'auth/network-request-failed' }));
  await assert.rejects(p, { code: 'auth/network-request-failed' });
  assert.equal(x.opened[0].closed, true);
  assert.equal(x.win.open, x.open);
});

test('pressed twice: two windows, each try its own, and window.open comes back', async () => {
  const x = lab(IPAD), a = x.G.signIn(x.auth, {}), failA = x.auth.no, b = x.G.signIn(x.auth, {}), okB = x.auth.ok;
  assert.notEqual(x.opened[0].name, undefined);
  failA(Object.assign(new Error('x'), { code: 'auth/cancelled-popup-request' }));
  await assert.rejects(a);
  const given = x.win.open(HANDLER, 'sdk');
  assert.equal(given, x.opened[1], 'the newer window is the one used');
  okB({}); await b;
  assert.equal(x.win.open, x.open);
});

test('from the Home Screen: Firebase asks for a window too, and the page knows where it is again afterwards', async () => {
  const x = lab(IPAD); class Nav { get standalone() { return true; } } x.win.navigator = Object.assign(new Nav(), { userAgent: IPAD });
  const p = x.G.signIn(x.auth, {});
  assert.equal(x.win.navigator.standalone, false, 'while Firebase decides how to open Google');
  x.win.open(HANDLER, 'sdk');
  assert.equal(x.win.navigator.standalone, true);
  const q = x.G.signIn(x.auth, {}), no = x.auth.no;
  assert.equal(x.win.navigator.standalone, false);
  no(Object.assign(new Error('x'), { code: 'auth/network-request-failed' }));
  await assert.rejects(q);
  assert.equal(x.win.navigator.standalone, true, 'also when it never asked');
  p.catch(() => {});
});

test('windows not allowed at all: refused at once as popup-blocked, and Firebase is not asked', async () => {
  const x = lab(IPAD, { blocked: true });
  await assert.rejects(x.G.signIn(x.auth, {}), { code: 'auth/popup-blocked' });
  assert.equal(x.auth.asked, 0);
  assert.match(x.G.words({ code: 'auth/popup-blocked' }), /allow pop-ups/);
});

test('Chrome on a laptop or an Android phone goes the way it always did', () => {
  const x = lab(CHROME); x.G.signIn(x.auth, {}).catch(() => {});
  assert.equal(x.opened.length, 0);
  assert.equal(x.auth.asked, 1);
  const phone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
  assert.equal(x.G.needsTap(phone), true);
  assert.equal(x.G.needsTap('Mozilla/5.0 (iPad; CPU OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/141.0 Mobile/15E148 Safari/604.1'), true, 'Chrome on an iPad is Safari inside');
});

test('every ending has words but the one a newer press caused', () => {
  const { G } = lab(IPAD);
  for (const code of ['auth/popup-closed-by-user', 'auth/web-storage-unsupported', 'auth/user-disabled', 'auth/internal-error', '']) {
    assert.ok(G.words({ code }).length > 20, code);
    assert.doesNotMatch(G.words({ code }), /auth\/|Firebase/);
  }
  assert.equal(G.words({ code: 'auth/cancelled-popup-request' }), '');
});

test('My Polymath and Polymath Online load it before the script that uses it, and never redirect', () => {
  for (const [page, script, src] of [['student/index.html', 'student-account.js', 'google-window.js'], ['online/index.html', 'portal.js', '../student/google-window.js'], ['online/watch.html', 'watch.js', '../student/google-window.js']]) {
    const html = read(page), at = html.indexOf('<script src="' + src + '?v=1.0.2"></script>');
    assert.ok(at > 0 && at < html.indexOf('<script src="' + script + '?v='), page);
  }
  for (const file of ['student/student-account.js', 'online/portal.js', 'online/watch.js']) {
    assert.doesNotMatch(read(file), /auth\.signInWithRedirect|auth\.signInWithPopup/, file);
    assert.match(read(file), /PolymathGoogleWindow\.signIn\(auth, provider\)/, file);
  }
});
