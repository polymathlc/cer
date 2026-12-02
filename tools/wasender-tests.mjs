// Tests for the WhatsApp sender phone rules (wasender-function/functions/core.js).
//   node --test tools/wasender-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../wasender-function/functions/core.js';

const SG = 8 * 3600 * 1000;
const sg = (y, mo, d, h = 0, mi = 0, s = 0) => Date.UTC(y, mo - 1, d, h, mi, s) - SG;
const NOW = sg(2026, 12, 2, 15, 0);   // Wed 2 Dec 2026, 3 PM Singapore
const KEY = 'abcdefghijklmnopqrstuvwxyz012345';
const sender = extra => Object.assign({ keyHash: S.hashKey(KEY) }, extra || {});
const list = (id, created, queue, extra) => S.normalizeQueueList(Object.assign({ kind: 'walist', autoOn: true, createdAt: created, queue }, extra || {}), id);
const q = (phone, text, at, extra) => Object.assign({ phone, text, name: 'P' + phone.slice(-1), at }, extra || {});

test('the key: only the right one, compared safely', () => {
  const h = S.hashKey(KEY);
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.ok(S.keyMatches(KEY, h));
  assert.ok(!S.keyMatches(KEY + 'x', h));
  assert.ok(!S.keyMatches('short', S.hashKey('short')), 'too short to be a real key');
  assert.ok(!S.keyMatches(KEY, ''), 'no key set up: nobody gets in');
  assert.ok(!S.keyMatches('', h));
});

test('Singapore time helpers', () => {
  assert.equal(S.sgDay(sg(2026, 12, 2, 0, 30)), '2026-12-02');
  assert.equal(S.sgDay(sg(2026, 12, 1, 23, 59)), '2026-12-01');
  assert.equal(S.sgHour(NOW), 15);
  assert.equal(S.sgAt('2026-12-02', 9), sg(2026, 12, 2, 9));
  assert.equal(S.addDays('2026-12-31', 1), '2027-01-01');
});

test('settings are kept within sensible bounds', () => {
  const s = S.normalizeSender({ cap: 9999, startHour: 22, endHour: 8, gapMin: 100, gapMax: 20, sentToday: -3 });
  assert.equal(s.cap, 300);
  assert.equal(s.startHour, 22);
  assert.equal(s.endHour, 23, 'an end before the start becomes an hour after it');
  assert.equal(s.gapMax, 100, 'the longest gap is never shorter than the shortest');
  assert.equal(s.sentToday, 0);
  const d = S.normalizeSender({});
  assert.deepEqual([d.cap, d.startHour, d.endHour, d.gapMin, d.gapMax], [60, 9, 21, 30, 90]);
});

test('the queue: oldest list first, then in the order queued; sent, stopped and archived are skipped', () => {
  const a = list('walist-1764600000000', 1764600000000, { b: q('6591110002', 'B', 2), a: q('6591110001', 'A', 1), done: q('6591110009', 'X', 0) }, { sent: { done: { at: 5 } } });
  const b = list('walist-1764500000000', 1764500000000, { c: q('6591110003', 'C', 9) });
  const off = list('walist-1764400000000', 1764400000000, { d: q('6591110004', 'D', 1) }, { autoOn: false });
  const arch = list('walist-1764300000000', 1764300000000, { e: q('6591110005', 'E', 1) }, { archived: true });
  const bad = list('walist-1764200000000', 1764200000000, { f: { phone: '12', text: 'x' }, g: { phone: '6591110006', text: '  ' } });
  assert.deepEqual(S.queueOrder([a, b, off, arch, bad]).map(x => x.key), ['c', 'a', 'b']);
});

test('the next message, and every reason to wait', () => {
  const L = [list('walist-1764600000000', 1, { a: q('6591110001', 'Hi Mrs Tan, no lessons on Monday.', 1) })];
  const d = S.decideNext(sender(), L, NOW);
  assert.equal(d.action, 'send');
  assert.equal(d.key, 'a');
  assert.equal(d.url, 'https://wa.me/6591110001?text=Hi%20Mrs%20Tan%2C%20no%20lessons%20on%20Monday.');
  assert.equal(d.pkg, 'com.whatsapp.w4b');
  assert.equal(d.waiting, 1);
  assert.deepEqual(S.decideNext(sender(), [], NOW), { action: 'wait', seconds: 60, reason: 'empty', waiting: 0, sentToday: 0, cap: 60 });
  assert.equal(S.decideNext(sender({ paused: true }), L, NOW).reason, 'paused');
  const early = S.decideNext(sender(), L, sg(2026, 12, 2, 7, 30));
  assert.deepEqual([early.reason, early.seconds], ['before-hours', 300], 'never more than 5 minutes between check-ins');
  const late = S.decideNext(sender(), L, sg(2026, 12, 2, 21, 0));
  assert.deepEqual([late.reason, late.seconds], ['after-hours', 300]);
  assert.equal(S.decideNext(sender(), L, sg(2026, 12, 3, 8, 58)).seconds, 120, 'just before 9 AM: wakes at 9');
  const cap = S.decideNext(sender({ day: '2026-12-02', sentToday: 60 }), L, NOW);
  assert.deepEqual([cap.reason, cap.seconds], ['daily-cap', 300]);
  assert.equal(S.decideNext(sender({ day: '2026-12-01', sentToday: 60 }), L, NOW).action, 'send', 'yesterday\'s count does not hold today back');
  const pace = S.decideNext(sender({ nextAt: NOW + 42000 }), L, NOW);
  assert.deepEqual([pace.reason, pace.seconds], ['pacing', 42]);
  // Asked again while a message is out: the same one, even during the gap.
  const again = S.decideNext(sender({ inFlight: { list: 'walist-1764600000000', key: 'a', at: NOW - 30000 }, nextAt: NOW + 50000 }), L, NOW);
  assert.equal(again.action, 'send');
  assert.equal(again.again, true);
  assert.deepEqual(S.claimPatch(d, NOW), { inFlight: { list: 'walist-1764600000000', key: 'a', at: NOW }, lastSeenAt: NOW });
});

test('a message that went: ticked on the list, counted, and the next one waits a human gap', () => {
  const l = { kind: 'walist', autoOn: true, queue: { a: q('6591110001', 'A', 1), b: q('6591110002', 'B', 2) }, sent: {} };
  const s = sender({ day: '2026-12-02', sentToday: 4, inFlight: { list: 'walist-1764600000000', key: 'a', at: NOW - 9000 }, failStreak: 2 });
  const r = S.applyReport(s, l, { list: 'walist-1764600000000', key: 'a', ok: true }, NOW, 0.5);
  assert.equal(r.result, 'sent');
  assert.deepEqual(r.listPatch['sent.a'], { at: NOW, firstAt: NOW, n: 1, by: 'sender phone', phone: '6591110001', how: 'auto' });
  assert.equal(r.listPatch['queue.a'], S.DELETE);
  assert.equal(r.listPatch.autoOn, undefined, 'b is still queued');
  assert.equal(r.senderPatch.sentToday, 5);
  assert.equal(r.senderPatch.nextAt, NOW + 60000, 'half way between 30 and 90 seconds');
  assert.equal(r.senderPatch.failStreak, 0);
  assert.equal(r.senderPatch.inFlight, S.DELETE);
  // The last one switches the list's queue off; a new day starts the count again.
  const last = S.applyReport(sender({ day: '2026-12-01', sentToday: 59 }), { autoOn: true, queue: { b: q('6591110002', 'B', 2) }, sent: { b: { at: NOW - 999, n: 1 } } }, { list: 'walist-1764600000000', key: 'b', ok: true }, NOW, 0);
  assert.equal(last.listPatch.autoOn, false);
  assert.equal(last.senderPatch.sentToday, 1);
  assert.equal(last.listPatch['sent.b'].n, 2, 'tapped in the Office before: counted as a second open');
  assert.equal(last.listPatch['sent.b'].firstAt, NOW - 999);
  assert.equal(last.senderPatch.nextAt, NOW + 30000);
  // Stopped in the Office meanwhile: nothing is written to the list.
  const gone = S.applyReport(s, { queue: {} }, { list: 'walist-1764600000000', key: 'a', ok: true }, NOW);
  assert.equal(gone.result, 'not-queued');
  assert.deepEqual(gone.listPatch, {});
});

test('a failure is tried once more, then set aside; three in a row pause the phone', () => {
  const l = { autoOn: true, queue: { a: q('6591110001', 'A', 1), b: q('6591110002', 'B', 2) } };
  const r1 = S.applyReport(sender(), l, { list: 'walist-1764600000000', key: 'a', ok: false, error: 'Send button not found' }, NOW);
  assert.equal(r1.result, 'retry');
  assert.equal(r1.listPatch['queue.a.fails'], 1);
  assert.equal(r1.senderPatch.nextAt, NOW + 60000);
  assert.equal(r1.senderPatch.lastError, 'Send button not found');
  const l2 = { autoOn: true, queue: { a: q('6591110001', 'A', 1, { fails: 1 }) } };
  const r2 = S.applyReport(sender({ failStreak: 1 }), l2, { list: 'walist-1764600000000', key: 'a', ok: false }, NOW);
  assert.equal(r2.result, 'failed');
  assert.equal(r2.listPatch['queue.a'], S.DELETE);
  assert.deepEqual(r2.listPatch['failed.a'], { at: NOW, error: 'The phone could not press Send', phone: '6591110001', name: 'P1' });
  assert.equal(r2.listPatch.autoOn, false);
  assert.equal(r2.senderPatch.paused, undefined);
  const r3 = S.applyReport(sender({ failStreak: 2 }), l, { list: 'walist-1764600000000', key: 'b', ok: false }, NOW);
  assert.equal(r3.senderPatch.paused, true);
  assert.match(r3.senderPatch.pauseReason, /3 messages in a row could not be sent/);
});

test('the request and what the phone sees', () => {
  assert.deepEqual(S.parseRequest({ k: KEY }), { action: 'next', key: KEY });
  assert.deepEqual(S.parseRequest({ k: KEY, a: 'done', list: 'walist-1764600000000', item: 'abcDEF_1', ok: '0', error: 'x' }),
    { action: 'done', key: KEY, list: 'walist-1764600000000', item: 'abcDEF_1', ok: false, error: 'x' });
  assert.equal(S.parseRequest({ a: 'done', list: 'walist-1764600000000', item: 'a' }).ok, true, 'ok by default');
  assert.equal(S.parseRequest({}, { action: 'ping', key: KEY }).action, 'ping', 'a JSON body works too');
  assert.throws(() => S.parseRequest({ a: 'delete' }), /Unknown action/);
  assert.throws(() => S.parseRequest({ a: 'done', list: '../x', item: 'a' }), /Which message/);
  const v = S.phoneView(S.decideNext(sender(), [list('walist-1764600000000', 1, { a: q('6591110001', 'A', 1) })], NOW));
  assert.deepEqual(Object.keys(v), ['ok', 'action', 'list', 'item', 'name', 'phone', 'url', 'pkg', 'again', 'waiting', 'sentToday', 'cap']);
  assert.equal(v.item, 'a');
  assert.deepEqual(S.phoneView({ action: 'wait', seconds: 60, reason: 'empty', waiting: 0, sentToday: 0, cap: 60 }), { ok: true, action: 'wait', seconds: 60, reason: 'empty', waiting: 0, sentToday: 0, cap: 60 });
});
