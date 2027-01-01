// 👨‍👩‍👧 One parent login, several children (My Polymath v1.20.0, Polymath Online v1.35.0):
// student/family-child.js (shared byte for byte with polymathlc/anskey family-child.js; compared
// when that repo is checked out beside this one), the dashboard's familyView / tileSubjects and
// Polymath Online's memberForChild.
//   node --test tools/family-child-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FC = require('../student/family-child.js');
const plain = v => JSON.parse(JSON.stringify(v));
function loadAccount() {
  const sandbox = { setTimeout() {}, clearTimeout() {}, Date };
  sandbox.window = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'student', 'student-account.js'), 'utf8'), sandbox);
  return sandbox.MyPolymathAccount.helpers;
}

// The shared rules of family-child.js (the same in polymathlc/cer student/ and polymathlc/anskey).
test('familyChildren: only an approved record, named children, stable keys, the record order', () => {
  assert.deepEqual(plain(FC.familyChildren(null)), []);
  assert.deepEqual(plain(FC.familyChildren({ status: 'pending', children: [{ name: 'A' }, { name: 'B' }] })), []);
  const kids = FC.familyChildren({ status: 'approved', children: [
    { name: '  Louis   Tan ', level: 'p5', subjects: 'math' }, null, { name: '' }, { name: 'Miya Tan', level: 'P4', subjects: 'Science' }] });
  assert.deepEqual(plain(kids.map(k => [k.key, k.name, k.first, k.level, k.subjects, k.label, k.mark, k.index])),
    [['louis-tan', 'Louis Tan', 'Louis', 'P5', 'math', 'Louis', 'L', 0], ['miya-tan', 'Miya Tan', 'Miya', 'P4', 'science', 'Miya', 'M', 3]]);
  assert.equal(FC.isFamily(kids), true);
  assert.equal(FC.isFamily(kids.slice(0, 1)), false);
});
test('names that start with the family name are shown in full, marked by the word that differs', () => {
  const kids = FC.familyChildren({ status: 'approved', children: [{ name: 'Tan Wei Ming', level: 'P5', subjects: 'both' }, { name: 'Tan Wei Ling', level: 'P3', subjects: 'math' }] });
  assert.deepEqual(plain(kids.map(k => k.label + '/' + k.mark)), ['Tan Wei Ming/M', 'Tan Wei Ling/L']);
});
test('two children with the same name get different keys', () => {
  const kids = FC.familyChildren({ status: 'approved', children: [{ name: 'Ann Lee' }, { name: 'ann  lee' }] });
  assert.deepEqual(plain(kids.map(k => k.key)), ['ann-lee', 'ann-lee-2']);
});
test('childForName finds the child a profile name belongs to, never guessing between two', () => {
  const kids = FC.familyChildren({ status: 'approved', children: [{ name: 'Louis Tan' }, { name: 'Miya Tan' }] });
  assert.equal(FC.childForName(kids, 'Louis Tan').key, 'louis-tan');
  assert.equal(FC.childForName(kids, 'louis').key, 'louis-tan');
  assert.equal(FC.childForName(kids, 'Louis Tan Jun Wei').key, 'louis-tan');
  assert.equal(FC.childForName(kids, 'Bob'), null);
  const twins = FC.familyChildren({ status: 'approved', children: [{ name: 'Tan Wei Ming' }, { name: 'Tan Wei Ling' }] });
  assert.equal(FC.childForName(twins, 'Tan'), null, 'a shared family name is no answer');
  assert.equal(FC.childForName(twins, 'Tan Wei Ling').key, 'tan-wei-ling');
});
test('choose: the wanted child, else the fallback, else the first', () => {
  const kids = FC.familyChildren({ status: 'approved', children: [{ name: 'Louis' }, { name: 'Miya' }] });
  assert.equal(FC.choose(kids, 'miya').key, 'miya');
  assert.equal(FC.choose(kids, 'gone').key, 'louis');
  assert.equal(FC.choose(kids, 'gone', 'miya').key, 'miya');
  assert.equal(FC.choose([], 'miya'), null);
});
test('the pick is kept per account in the given storage', () => {
  const data = {};
  const store = { getItem: k => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, removeItem: k => { delete data[k]; } };
  FC.remember('u1', 'miya', store);
  assert.equal(data['polymath.child.v1.u1'], 'miya');
  assert.equal(FC.recall('u1', store), 'miya');
  assert.equal(FC.recall('u2', store), '');
  FC.remember('u1', '', store);
  assert.equal(FC.recall('u1', store), '');
  const broken = { getItem() { throw new Error('private'); }, setItem() { throw new Error('private'); } };
  assert.equal(FC.recall('u1', broken), '');
  FC.remember('u1', 'x', broken);
});
test('?child= in and out of an address', () => {
  assert.equal(FC.fromSearch('?live&child=miya-tan'), 'miya-tan');
  assert.equal(FC.fromSearch('?child=Miya%20Tan'), '', 'only key-shaped values');
  assert.equal(FC.fromSearch('?child=%3Cscript%3E'), '');
  assert.equal(FC.fromSearch(''), '');
  assert.equal(FC.withChild('https://polymathlc.github.io/anskey/', 'miya-tan'), 'https://polymathlc.github.io/anskey/?child=miya-tan');
  assert.equal(FC.withChild('https://x/anskey/?live#top', 'miya-tan'), 'https://x/anskey/?live&child=miya-tan#top');
  assert.equal(FC.withChild('https://x/?child=old&b=2', 'new'), 'https://x/?b=2&child=new');
  assert.equal(FC.withChild('/anskey/?live&child=miya', ''), '/anskey/?live');
  assert.equal(FC.withChild('/anskey/?child=miya', ''), '/anskey/');
});
test('switcherHtml: nothing for one child; a radio per child, the active one checked, names escaped', () => {
  const one = FC.familyChildren({ status: 'approved', children: [{ name: 'Louis' }] });
  assert.equal(FC.switcherHtml(one, 'louis'), '');
  const kids = FC.familyChildren({ status: 'approved', children: [{ name: 'Louis <b>', level: 'P5', subjects: 'math' }, { name: 'Miya', level: 'P4', subjects: 'both' }] });
  const html = FC.switcherHtml(kids, 'miya', { note: 'Showing {name}.' });
  assert.match(html, /role="radiogroup"/);
  assert.equal((html.match(/role="radio"/g) || []).length, 2);
  assert.match(html, /data-pfc-child="miya"[^>]*>|aria-checked="true" data-pfc-child="miya"/);
  assert.ok(html.indexOf('aria-checked="true" data-pfc-child="miya"') >= 0);
  assert.ok(html.indexOf('<b>') < 0 && html.indexOf('&lt;b&gt;') >= 0);
  assert.match(html, /P4 · Math and Science/);
  assert.match(html, /Showing Miya\./);
  assert.match(FC.switcherHtml(kids, 'miya', { compact: true }), /pfc-compact/);
});

/* ---------- this repo ---------- */
test('the copy is polymathlc/anskey family-child.js, byte for byte (when checked out beside)', (t) => {
  const other = path.join(root, '..', 'anskey', 'family-child.js');
  if (!fs.existsSync(other)) { t.skip('polymathlc/anskey is not checked out beside this repo'); return; }
  assert.equal(fs.readFileSync(path.join(root, 'student', 'family-child.js'), 'utf8'), fs.readFileSync(other, 'utf8'));
});

const wenQi = { status: 'approved', children: [{ name: 'Louis Tan', level: 'P5', subjects: 'both' }, { name: 'Miya Tan', level: 'P3', subjects: 'science' }] };
test('My Polymath: familyView only for an approved non-admin family of two or more', () => {
  const H = loadAccount();
  const parent = { uid: 'wq', email: 'wenqi@example.com' };
  const gate = { phase: 'approved', record: wenQi, subjects: ['math', 'science'] };
  const view = H.familyView(parent, gate, FC, 'miya-tan');
  assert.deepEqual(plain([view.children.length, view.active.key]), [2, 'miya-tan']);
  assert.equal(H.familyView(parent, gate, FC, '').active.key, 'louis-tan', 'the first child before any pick');
  assert.equal(H.familyView(parent, { phase: 'pending', record: wenQi }, FC, ''), null);
  assert.equal(H.familyView({ uid: 'a', email: 'chungzhikai@gmail.com', emailVerified: true }, gate, FC, ''), null, 'never for an admin');
  assert.equal(H.familyView(parent, { phase: 'approved', record: { status: 'approved', children: [wenQi.children[0]] } }, FC, ''), null, 'never for one child');
  assert.equal(H.familyView(null, gate, FC, ''), null);
});
test('My Polymath: a sign-in named after a child is that child\'s, until a name is tapped', () => {
  const H = loadAccount();
  const gate = { phase: 'approved', record: wenQi, subjects: ['math', 'science'] };
  const miya = { uid: 'm', email: 'm@example.com', displayName: 'Miya' }, parent = { uid: 'wq', email: 'wenqi@example.com', displayName: 'Wen Qi' };
  const see = (who, remembered, tapped) => { const v = H.familyView(who, gate, FC, remembered, tapped); return plain([v.active.key, v.sure]); };
  assert.deepEqual(see(miya, '', ''), ['miya-tan', true]);
  assert.deepEqual(see(miya, 'louis-tan', ''), ['miya-tan', true], 'the first child remembered without a tap does not count');
  assert.deepEqual(see(miya, 'louis-tan', 'louis-tan'), ['louis-tan', true], 'a tap does');
  assert.deepEqual(see(parent, '', ''), ['louis-tan', false], 'a parent: the first child, and Study Buddy is not told');
  assert.deepEqual(see(parent, 'miya-tan', ''), ['miya-tan', false]);
  assert.deepEqual(see(parent, 'miya-tan', 'gone'), ['miya-tan', false], 'a child no longer on the record');
});
test('Worksheets: a way back to the dashboard on every screen, and out of the print', () => {
  const page = fs.readFileSync(path.join(root, 'online', 'index.html'), 'utf8');
  const bar = page.slice(page.indexOf('<nav class="home-bar"'), page.indexOf('<main id="app"'));
  assert.match(bar, /<a class="home-link" id="homeLink" href="https:\/\/polymathlc\.com\.sg\/student\/"[\s\S]*Back to Dashboard/);
  assert.ok(!/hidden/.test(bar.replace(/aria-hidden/g, '')), 'never hidden: signed out is where the parent was stuck');
  assert.match(page, /@media print \{[\s\S]*?\.home-bar, \.header-actions/);
});
test('My Polymath: the tiles follow the picked child\'s subjects, within the family\'s', () => {
  const H = loadAccount();
  const parent = { uid: 'wq', email: 'wenqi@example.com' };
  const gate = { phase: 'approved', record: wenQi, subjects: ['math', 'science'] };
  assert.deepEqual(plain(H.tileSubjects(parent, gate)), ['math', 'science'], 'no child: the family, as before');
  assert.deepEqual(plain(H.tileSubjects(parent, gate, { subjects: 'science' })), ['science']);
  assert.deepEqual(plain(H.tileSubjects(parent, gate, { subjects: 'both' })), ['math', 'science']);
  assert.deepEqual(plain(H.tileSubjects(parent, { phase: 'approved', subjects: ['science'] }, { subjects: 'both' })), ['science'], 'never more than the family');
});
test('Polymath Online: memberForChild narrows the member to one child, named after them', () => {
  const src = fs.readFileSync(path.join(root, 'online', 'portal-core.js'), 'utf8');
  assert.match(src, /memberForChild: memberForChild/);
  const sandbox = { setTimeout() {}, clearTimeout() {}, Date, console };
  sandbox.window = sandbox; sandbox.self = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'online', 'lesson-clock.js'), 'utf8'), sandbox);
  vm.runInNewContext(src, sandbox);
  const Core = Object.values(sandbox).find(v => v && typeof v === 'object' && typeof v.memberForChild === 'function');
  assert.ok(Core, 'portal-core.js exposes memberForChild');
  const member = Core.memberFromStudentAccess(wenQi, null, { uid: 'wq', email: 'wq@example.com' });
  assert.equal(Core.accessPairs(member).length, 2, 'the family sees both levels');
  const miya = Core.memberForChild(member, FC.byKey(FC.familyChildren(wenQi), 'miya-tan'));
  assert.deepEqual(plain(Core.accessPairs(miya)), [{ level: 'P3', subjects: ['science'] }]);
  assert.equal(miya.name, 'Miya Tan');
  assert.equal(Core.memberSees(miya, { level: 'P5', subject: 'math' }), false, 'none of Louis\'s classes');
  assert.equal(Core.memberSees(miya, { level: 'P3', subject: 'science' }), true);
  const louis = Core.memberForChild(member, FC.byKey(FC.familyChildren(wenQi), 'louis-tan'));
  assert.deepEqual(plain(Core.accessPairs(louis)), [{ level: 'P5', subjects: ['math', 'science'] }]);
  assert.equal(Core.memberForChild(member, null), member);
  assert.equal(member.name, 'Louis Tan & Miya Tan', 'the member itself is never changed');
});
test('the pages load the shared file first, and the dashboard tiles stay plain links', () => {
  const dash = fs.readFileSync(path.join(root, 'student', 'index.html'), 'utf8');
  assert.ok(dash.indexOf('<script src="family-child.js?v=1.0.0"></script>') < dash.indexOf('<script src="student-account.js?v=1.15.0"></script>'));
  assert.match(dash, /<a class="app-tile" data-app="anskey" href="https:\/\/polymathlc\.github\.io\/anskey\/"/);
  const online = fs.readFileSync(path.join(root, 'online', 'index.html'), 'utf8');
  assert.ok(online.indexOf('<script src="../student/family-child.js?v=1.0.0"></script>') < online.indexOf('<script src="portal.js?v=1.39.0"></script>'));
  const portal = fs.readFileSync(path.join(root, 'online', 'portal.js'), 'utf8');
  assert.match(portal, /studentHtml\(shown, false\)/);
  assert.match(portal, /\(preview \? '' : familySwitchHtml\(\)\)/, 'the admin preview never shows a family');
});

test('the admin side\'s Ans Key sync keeps a picked child\'s own subject (and changes nothing else)', () => {
  const H = loadAccount();
  const twins = { status: 'approved', children: [{ name: 'Louis Tan', level: 'P5', subjects: 'math' }, { name: 'Miya Tan', level: 'P5', subjects: 'science' }] };
  // No pick: the family's merge, as before.
  assert.deepEqual(plain(H.ansKeyProfilePatch(twins, { name: 'Miya Tan', level: 'P5', subject: 'science' })).subject, 'both');
  // Picked in Ans Key: Miya stays Science.
  assert.equal(H.ansKeyProfilePatch(twins, { name: 'Miya Tan', level: 'P5', subject: 'science', familyChildAt: 1 }), null);
  assert.equal(H.ansKeyProfilePatch(twins, { name: 'Louis', level: 'P5', subject: 'both', familyChildAt: 1 }).subject, 'math');
});
