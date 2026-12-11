// Tests for the Office 📲 WhatsApp lists (office/whatsapp-list-core.mjs).
//   node --test tools/office-walist-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as WL from '../office/whatsapp-list-core.mjs';

const SG = 8 * 3600 * 1000;
const sg = (y, mo, d, h = 0, mi = 0) => Date.UTC(y, mo - 1, d, h, mi) - SG;
const NOW = sg(2026, 12, 2, 15, 50);   // Wed 2 Dec 2026, 3:50 PM in Singapore
const schedule = { slots: {
  'SAT-1': { level: 'P5', subject: 'Science', mode: 'Both', status: 'open' },
  'WED-2': { level: 'P5', subject: 'Math', mode: 'Both', status: 'open' },
  'TUE-3': { level: 'P3', subject: 'Science', mode: 'Both', status: 'open' }
} };
const kid = (id, name, level, slots) => ({ id, name, level, status: 'active', startDate: '2026-09-01', classes: slots.map(s => ({ slotId: s, mode: 'Physical' })) });
const families = [
  { id: 'tan', parentName: 'Mrs Tan', whatsapp: '91110001', status: 'active', students: [kid('k1', 'Ethan', 'P5', ['SAT-1']), kid('k2', 'Chloe', 'P3', ['TUE-3'])] },
  { id: 'lim', parentName: 'Mr Lim', whatsapp: '91110002', status: 'active', students: [kid('k3', 'Ryan', 'P5', ['WED-2'])] },
  { id: 'goh', parentName: 'Ms Goh', whatsapp: '', status: 'active', students: [kid('k4', 'Zoe', 'P5', ['SAT-1'])] },
  { id: 'ong', parentName: 'Mr Ong', whatsapp: '+65 9111 0001', status: 'active', students: [kid('k5', 'Ivan', 'P3', ['TUE-3'])] },
  { id: 'left', parentName: 'Mr Left', whatsapp: '91110009', status: 'withdrawn', lastMonth: '2026-09', students: [kid('k8', 'Gone', 'P5', ['SAT-1'])] }
];
const ctx = { schedule, invoices: [], payments: [], today: '2026-12-02' };
const list = extra => WL.normalizeList(Object.assign({ message: 'Hi {parent}, a note about {children}.' }, extra || {}), WL.listDocId(NOW - 3600000));

test('a list document is cleaned on the way in', () => {
  const l = WL.normalizeList({ title: '  CNY   closure ', who: { status: 'nonsense', filters: { level: 'P5', bogus: 1 } },
    sent: { tan: { at: 5, by: 'a@b.c' }, bad: { at: 0 }, worse: 'x' }, extra: [{ id: 'a1', name: 'Trial', phone: '9123 4567' }, { id: 'a1', phone: '91234567' }, { id: 'b', phone: '12' }],
    removed: { lim: true, goh: false }, edits: { tan: '  own words ', lim: '   ' } }, 'walist-1764661800000');
  assert.equal(l.title, 'CNY closure');
  assert.equal(l.who.status, 'active');
  assert.equal(l.who.filters.level, 'P5');
  assert.equal(l.who.filters.bogus, undefined);
  assert.deepEqual(Object.keys(l.sent), ['tan']);
  assert.deepEqual(l.sent.tan, { at: 5, firstAt: 5, n: 1, by: 'a@b.c', phone: '', how: 'open' });
  assert.deepEqual(l.extra, [{ id: 'a1', name: 'Trial', phone: '6591234567' }], 'a duplicate id and a bad number are dropped');
  assert.deepEqual(l.removed, { lim: true });
  assert.deepEqual(l.edits, { tan: 'own words' });
  assert.equal(l.createdAt, 1764661800000, 'the time is read from the id when missing');
  assert.ok(WL.isListId('walist-1764661800000'));
  assert.ok(!WL.isListId('walist-x'));
  assert.equal(WL.listDocId(1764661800000.7), 'walist-1764661800000');
});

test('a title is made from the message when none is given', () => {
  assert.equal(WL.autoTitle('Hi {parent},\nNo lessons on Mon 9 Nov for Deepavali. See you on Wed!'), 'No lessons on Mon 9 Nov for Deepavali. See you…');
  assert.equal(WL.autoTitle('Dear {parent}, short one'), 'short one');
  assert.equal(WL.autoTitle(''), '');
  assert.equal(WL.listTitle({ title: 'Mine', message: 'x' }), 'Mine');
  assert.equal(WL.listTitle({ title: '', message: '' }), 'Untitled message');
});

test('the message is filled in per family and per extra person', () => {
  const rows = WL.listRows(list(), families, ctx);
  const tan = rows.find(r => r.key === 'tan');
  assert.equal(tan.text, 'Hi Mrs Tan, a note about Ethan and Chloe.');
  const l = list({ who: { filters: { level: 'P5' } } });
  const tan5 = WL.listRows(l, families, ctx).find(r => r.key === 'tan');
  assert.equal(tan5.text, 'Hi Mrs Tan, a note about Ethan.', 'with a level filter, only that child is named');
  assert.equal(WL.fillMessage('Hi {parent}, about {children}', { extra: true, parentName: 'Uncle Bob' }), 'Hi Uncle Bob, about your child');
  assert.equal(WL.fillMessage('Hi {parent}', { extra: true, parentName: '' }), 'Hi there');
  assert.deepEqual(WL.unknownTokens('Hi {Parent} {name} {children} {name}'), ['{name}']);
  assert.equal(WL.messageProblems('').length, 1);
  assert.equal(WL.messageProblems('').at(0).level, 'block');
  assert.equal(WL.messageProblems('Hi {parent}').length, 0);
  assert.match(WL.messageProblems('Hi {nme}')[0].text, /\{nme\} is not filled in/);
});

test('who is on the list: the filters, then anyone sent before, then the extras', () => {
  let rows = WL.listRows(list(), families, ctx);
  assert.deepEqual(rows.map(r => r.key).sort(), ['goh', 'lim', 'ong', 'tan'], 'active families only');
  assert.equal(rows.find(r => r.key === 'goh').noPhone, true);
  assert.equal(rows.find(r => r.key === 'tan').dupOf, 'Mr Ong', 'two families on one phone: the second (A–Z) is flagged');
  // Mr Lim was sent, then the filter changed to P3: he stays, marked as outside the filter.
  const l = list({ who: { filters: { level: 'P3' } }, sent: { lim: { at: NOW - 60000, by: 'chungzhikai@gmail.com' } }, extra: [{ id: 'trial1', name: 'Mrs Lee (trial)', phone: '98887777' }] });
  rows = WL.listRows(l, families, ctx);
  assert.deepEqual(rows.map(r => r.key), ['ong', 'tan', 'lim', 'x_trial1']);
  assert.equal(rows.find(r => r.key === 'lim').inFilter, false);
  assert.equal(rows.find(r => r.key === 'x_trial1').text, 'Hi Mrs Lee (trial), a note about your child.');
  // A sent family deleted from Families stays on record.
  const gone = WL.listRows(list({ sent: { deleted: { at: NOW - 1000, phone: '6590000000' } } }), families, ctx).find(r => r.key === 'deleted');
  assert.equal(gone.gone, true);
  assert.equal(WL.rowState(gone), 'sent');
});

test('counts, order and the next person', () => {
  const l = list({ sent: { lim: { at: NOW - 3600000, by: 'x' }, tan: { at: NOW - 60000, by: 'x', how: 'mark' } }, removed: { ong: true } });
  const rows = WL.listRows(l, families, ctx);
  const c = WL.listCounts(rows);
  assert.deepEqual([c.total, c.sent, c.todo, c.noPhone, c.removed, c.marked], [3, 2, 0, 1, 1, 1]);
  assert.equal(c.done, true);
  assert.equal(WL.progressText(c), '2 of 3 sent · 1 without a number');
  assert.deepEqual(WL.sortRows(rows).map(r => r.key), ['goh', 'tan', 'lim', 'ong'], 'no number, then the latest sent first, then taken off');
  assert.deepEqual(WL.showRows(rows, 'todo').map(r => r.key), ['goh']);
  assert.deepEqual(WL.showRows(rows, 'sent').map(r => r.key), ['tan', 'lim']);
  assert.deepEqual(WL.showRows(rows, 'all').map(r => r.key), ['lim', 'tan', 'goh', 'ong'], 'Everyone: one steady A–Z order, taken off at the end');
  assert.deepEqual(WL.showRows(rows, 'all', 'ryan').map(r => r.key), ['lim'], 'search finds a child');
  assert.equal(WL.nextRow(rows), null);
  const fresh = WL.listRows(list(), families, ctx);
  assert.equal(WL.nextRow(fresh).key, 'lim', 'A–Z: Lim before Ong before Tan');
  assert.equal(WL.nextRow(fresh, 'lim').key, 'ong');
  assert.equal(WL.nextRow(fresh, 'tan').key, 'lim', 'wraps round to the first still to send');
  assert.equal(WL.progressText(WL.listCounts(fresh)), '0 of 4 sent · 3 to go · 1 without a number');
});

test('sending again keeps the first time and counts the opens', () => {
  const a = WL.sentEntry(null, { at: 100, by: 'me', phone: '659', how: 'open' });
  assert.deepEqual(a, { at: 100, firstAt: 100, n: 1, by: 'me', phone: '659', how: 'open' });
  const b = WL.sentEntry(a, { at: 200, by: 'you' });
  assert.deepEqual(b, { at: 200, firstAt: 100, n: 2, by: 'you', phone: '659', how: 'open' });
  const row = { parentName: 'Mrs Tan', sent: { at: NOW - 5 * 60000, by: 'chungzhikai@gmail.com' } };
  assert.equal(WL.sendAgainWarning(row, NOW), 'Already sent to Mrs Tan 5 min ago (3:45 PM) by Zhi Kai.');
  assert.equal(WL.sendAgainWarning({ parentName: 'x' }, NOW), '');
});

test('times read in Singapore', () => {
  assert.equal(WL.timeText(sg(2026, 12, 2, 0, 5)), '12:05 AM');
  assert.equal(WL.timeText(sg(2026, 12, 2, 12, 0)), '12:00 PM');
  assert.equal(WL.whenText(NOW - 20000, NOW), 'just now (3:49 PM)');
  assert.equal(WL.whenText(sg(2026, 12, 2, 9, 7), NOW), 'today 9:07 AM');
  assert.equal(WL.whenText(sg(2026, 12, 1, 23, 59), NOW), 'yesterday 11:59 PM');
  assert.equal(WL.whenText(sg(2026, 11, 28, 10, 0), NOW), 'Sat 28 Nov, 10:00 AM');
  assert.equal(WL.whenText(sg(2025, 12, 31, 10, 0), NOW), 'Wed 31 Dec 2025, 10:00 AM');
  assert.equal(WL.whenText(0, NOW), '');
  assert.equal(WL.shortWhen(sg(2026, 12, 2, 9, 7), NOW), '9:07 AM');
  assert.equal(WL.shortWhen(sg(2026, 12, 1, 9, 7), NOW), 'yesterday 9:07 AM');
  assert.equal(WL.whoText('chungzhikai@gmail.com'), 'Zhi Kai');
  assert.equal(WL.whoText('elsielcr@gmail.com'), 'elsielcr');
});

test('a copy starts again with nobody sent', () => {
  const l = list({ title: 'Holiday', sent: { tan: { at: 5 } }, removed: { lim: true }, extra: [{ id: 'z', phone: '91234567' }] });
  const c = WL.copyOfList(l, { at: 9, by: 'me' });
  assert.equal(c.title, 'Holiday (again)');
  assert.deepEqual(c.sent, {});
  assert.deepEqual(c.removed, { lim: true });
  assert.equal(c.extra.length, 1);
  assert.equal(WL.copyOfList(Object.assign({}, l, { title: 'Holiday (again)' })).title, 'Holiday (again)');
});

test('the record as a spreadsheet and as text', () => {
  const l = list({ title: 'Fees', sent: { tan: { at: sg(2026, 12, 2, 15, 42), firstAt: sg(2026, 12, 2, 15, 0), n: 2, by: 'chungzhikai@gmail.com' } } });
  const rows = WL.listRows(l, families, ctx);
  const csv = WL.listCsv(l, rows, NOW);
  assert.match(csv, /^\ufeff# Fees\nParent,Children,WhatsApp/);
  assert.ok(csv.includes('Mrs Tan,Ethan and Chloe,+65 9111 0001,Sent,"Wed 2 Dec 2026, 3:42 PM","Wed 2 Dec 2026, 3:00 PM",2,Zhi Kai,Opened WhatsApp'), csv);
  assert.match(csv, /Ms Goh,Zoe,,No WhatsApp number/);
  const txt = WL.listReport(l, rows, NOW);
  assert.match(txt, /^📲 Fees\n1 of 4 sent · 2 to go · 1 without a number\n/);
  assert.match(txt, /✓ Mrs Tan — 8 min ago \(3:42 PM\)/);
  assert.match(txt, /○ Mr Lim — not sent/);
  assert.match(txt, /⚠ Ms Goh — no WhatsApp number/);
});

test('the side list summary', () => {
  const l = list({ sent: { tan: { at: NOW - 120000 } } });
  const s = WL.listSummary(l, WL.listRows(l, families, ctx), NOW);
  assert.equal(s.title, 'a note about children.');
  assert.equal(s.counts.sent, 1);
  assert.equal(s.lastSent, '2 min ago (3:48 PM)');
  assert.equal(s.created, 'Wed 2 Dec');
});

/* ─── 🤖 v1.1.0: the sender phone ─── */
test('queued and failed rows, and what goes in a queue', () => {
  const l = list({ queue: { lim: { phone: '6591110002', text: 'Hi Mr Lim', at: 5, by: 'me' }, bad: { phone: '1', text: 'x' } }, failed: { tan: { at: NOW - 60000, error: 'Send button not found' } }, sent: { ong: { at: NOW - 1000, how: 'auto', by: 'sender phone' } }, autoOn: true });
  assert.deepEqual(Object.keys(l.queue), ['lim'], 'a queue entry without a real number is dropped');
  assert.equal(l.autoOn, true);
  assert.equal(l.sent.ong.how, 'auto');
  const rows = WL.listRows(l, families, ctx);
  assert.equal(WL.rowState(rows.find(r => r.key === 'lim')), 'queued');
  assert.equal(WL.rowState(rows.find(r => r.key === 'tan')), 'todo', 'failed on the phone: back to the admin');
  assert.equal(rows.find(r => r.key === 'tan').failed.error, 'Send button not found');
  const c = WL.listCounts(rows);
  assert.deepEqual([c.sent, c.auto, c.queued, c.todo, c.failed, c.noPhone], [1, 1, 1, 1, 1, 1]);
  assert.equal(c.done, false);
  assert.equal(WL.progressText(c), '1 of 4 sent · 1 to go · 1 queued for the phone · 1 without a number');
  assert.deepEqual(WL.showRows(rows, 'todo').map(r => r.key), ['tan', 'lim', 'goh'], 'still to send, then queued, then no number');
  assert.equal(WL.nextRow(rows).key, 'tan', '▶ Next never offers one the phone is about to send');
  const q = WL.queueEntries(rows, { at: 9, by: 'me' });
  assert.deepEqual(q, { tan: { phone: '6591110001', text: 'Hi Mrs Tan, a note about Ethan and Chloe.', name: 'Mrs Tan', at: 9, by: 'me' } }, 'only those still to send, not the queued or sent');
  assert.match(WL.listCsv(l, rows, NOW), /Mr Lim,Ryan,\+65 9111 0002,Queued for the sender phone/);
  assert.match(WL.listCsv(l, rows, NOW), /Mr Ong,Ivan,\+65 9111 0001,Sent,[^\n]*,Sender phone/);
});

test('the sender phone at a glance', () => {
  assert.equal(WL.senderStatus({}, NOW).state, 'none');
  const key = { keyHash: 'a'.repeat(64) };
  assert.equal(WL.senderStatus(key, NOW).state, 'never');
  const on = WL.senderStatus(Object.assign({ lastSeenAt: NOW - 2 * 60000, day: '2026-12-02', sentToday: 12 }, key), NOW);
  assert.deepEqual([on.state, on.text, on.sentToday, on.cap, on.hours], ['online', 'Phone online (checked in 2 min ago (3:48 PM))', 12, 60, '9 AM–9 PM']);
  assert.equal(WL.senderStatus(Object.assign({ lastSeenAt: NOW - 3600000, day: '2026-12-01', sentToday: 12 }, key), NOW).sentToday, 0, 'yesterday\'s count');
  assert.match(WL.senderStatus(Object.assign({ lastSeenAt: NOW - 3600000 }, key), NOW).text, /^Phone not seen since 1 min ago|^Phone not seen since today 2:50 PM/);
  assert.match(WL.senderStatus(Object.assign({ paused: true, pauseReason: '3 failed' }, key), NOW).text, /^Paused: 3 failed/);
  assert.equal(WL.nextSendText(Object.assign({ lastSeenAt: NOW, nextAt: NOW + 40000 }, key), NOW), 'Next one at about 3:50 PM');
  assert.equal(WL.nextSendText(Object.assign({ lastSeenAt: NOW, day: '2026-12-02', sentToday: 60 }, key), NOW), 'Today\'s 60 are done: the rest go from 9 AM tomorrow');
  assert.equal(WL.nextSendText(Object.assign({ lastSeenAt: NOW }, key), sg(2026, 12, 2, 22, 0)), 'Sending hours are over: the rest go from 9 AM tomorrow');
  assert.equal(WL.nextSendText(Object.assign({ lastSeenAt: NOW, startHour: 10 }, key), sg(2026, 12, 2, 8, 0)), 'Sending starts at 10 AM');
  assert.equal(WL.queueEstimate(10, {}), 'about 10 min');
  assert.equal(WL.queueEstimate(150, {}), 'about 3 days (60 a day)');
  assert.equal(WL.queueEstimate(0, {}), '');
  const s = WL.normalizeSender({ cap: 0, startHour: 20, endHour: 3, gapMin: 90, gapMax: 30 });
  assert.deepEqual([s.cap, s.startHour, s.endHour, s.gapMin, s.gapMax], [1, 20, 21, 90, 90]);
  assert.deepEqual(WL.cleanSenderSettings({ cap: '45', startHour: '8', endHour: '20', gapMin: '40', gapMax: '120' }), { cap: 45, startHour: 8, endHour: 20, gapMin: 40, gapMax: 120 });
  const k = WL.makeKey(new Uint8Array(32).map((_, i) => i * 7));
  assert.match(k, /^[A-Za-z0-9]{32}$/);
  assert.equal(WL.senderLink(k), 'https://us-central1-mathgen--app.cloudfunctions.net/waSender?k=' + k);
  assert.equal(WL.hourText(0), '12 AM');
  assert.equal(WL.hourText(24), 'midnight');
});

test('🤖 lists the autopilot makes: chosen families, each with their own words, queued', () => {
  const l = WL.autoList({ title: '🤖 March 2027 invoices', at: NOW, items: [
    { familyId: 'f1', phone: '91234567', text: 'Hi A', name: 'A' },
    { familyId: 'f1', phone: '91234567', text: 'twice', name: 'A' },
    { familyId: 'bad id!', phone: '91234567', text: 'x' },
    { familyId: 'f2', phone: '', text: 'no phone' },
    { familyId: 'f3', phone: '98765432', text: 'Hi C', name: 'C' }] });
  assert.deepEqual(l.who.ids, ['f1', 'f3']);
  assert.equal(l.autoOn, true);
  assert.deepEqual(Object.keys(l.queue), ['f1', 'f3']);
  assert.equal(l.queue.f1.phone, '6591234567');
  assert.equal(l.edits.f1, 'Hi A');
  const n = WL.normalizeList(l, WL.listDocId(NOW));
  assert.deepEqual(n.who.ids, ['f1', 'f3']);
  const fams = [{ id: 'f1', parentName: 'A', whatsapp: '91234567', status: 'active', students: [] }, { id: 'f2', parentName: 'B', whatsapp: '90000000', status: 'active', students: [] }, { id: 'f3', parentName: 'C', whatsapp: '98765432', status: 'withdrawn', students: [] }];
  const rows = WL.listRows(n, fams, { schedule, today: '2026-12-02' });
  assert.deepEqual(rows.map(r => r.key + ':' + WL.rowState(r) + ':' + r.text), ['f1:queued:Hi A', 'f3:queued:Hi C'], 'a withdrawn family who still owes is on it');
  assert.match(WL.whoSummary(n.who, schedule), /^2 families chosen by the autopilot$/);
  assert.equal(WL.autoList({ items: [] }).autoOn, false);
  assert.equal(WL.cleanWho({ status: 'active' }).ids, undefined, 'an ordinary list has no ids');
});
