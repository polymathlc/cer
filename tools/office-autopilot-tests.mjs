// Tests for tools/office-autopilot.mjs against an in-memory Firestore that speaks
// the Admin SDK's shape. node --test tools/office-autopilot-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { autopilotPlan, runAutopilot, reminderAction, feesReport, AUTOPILOT_WINDOW_DAYS, NUDGE_GAP_DAYS } from './office-autopilot.mjs';
import * as WL from '../office/whatsapp-list-core.mjs';
import * as C from '../office/office-core.mjs';

function fakeDb(seed) {
  const store = new Map(Object.entries(JSON.parse(JSON.stringify(seed || {}))));
  const SENT = Symbol('fv');
  const FieldValue = { serverTimestamp: () => ({ [SENT]: 'ts' }), arrayUnion: (...items) => ({ [SENT]: 'union', items }) };
  const resolve = (v, prev) => v && v[SENT] === 'ts' ? 'TS' : v && v[SENT] === 'union' ? [...(prev || []), ...v.items] : JSON.parse(JSON.stringify(v));
  const write = (path, data, merge) => {
    const base = merge ? Object.assign({}, store.get(path) || {}) : {};
    Object.keys(data).forEach(k => { base[k] = resolve(data[k], base[k]); });
    store.set(path, base);
  };
  const snap = path => ({ id: path.split('/')[1], exists: store.has(path), data: () => JSON.parse(JSON.stringify(store.get(path))) });
  const doc = (col, id) => ({
    path: col + '/' + id, id,
    get: async () => snap(col + '/' + id),
    set: async (d, o) => write(col + '/' + id, d, o && o.merge),
    update: async d => { if (!store.has(col + '/' + id)) throw new Error('missing'); write(col + '/' + id, d, true); }
  });
  const db = {
    collection: col => ({
      doc: id => doc(col, id),
      get: async () => ({ docs: [...store.keys()].filter(k => k.startsWith(col + '/')).map(snap) })
    }),
    runTransaction: async fn => {
      const ops = [];
      const t = { get: async ref => snap(ref.path), set: (ref, d) => ops.push(() => write(ref.path, d, false)), update: (ref, d) => ops.push(() => write(ref.path, d, true)) };
      const r = await fn(t); ops.forEach(o => o()); return r;
    }
  };
  return { db, FieldValue, store };
}
const SCHEDULE = { monthlyFee: 220, monthlyFeeOnline: 180, slots: { 'MON-2': { level: 'P5', subject: 'Science', mode: 'Both' }, 'TUE-3': { level: 'P6', subject: 'Math', mode: 'Physical', fee: 240 } } };
const fam = (id, code, name, email, kids, extra) => Object.assign({ code, parentName: name, email, whatsapp: '9111000' + id.slice(-1), status: 'active', students: kids }, extra || {});
const SEED = {
  'schedule_config/main': SCHEDULE,
  'officeFamilies/f1': fam('f1', 'AB2CD3', 'Tan Mei Ling', 'tan@example.com', [{ id: 'a', name: 'Tan Jun Wei', status: 'active', classes: [{ slotId: 'MON-2', mode: 'Physical' }] }], { credit: 20 }),
  'officeFamilies/f2': fam('f2', 'EF4GH5', 'Siti Rahman', '', [{ id: 'b', name: 'Aisyah', status: 'active', classes: [{ slotId: 'TUE-3', mode: 'Physical' }] }]),
  'officeFamilies/f3': fam('f3', 'JK6MN7', 'Paused Family', 'p@example.com', [{ id: 'c', name: 'Kid', status: 'paused', classes: [{ slotId: 'MON-2', mode: 'Physical' }] }]),
  'officeFamilies/f4': fam('f4', 'PQ8RS9', 'No Class', 'n@example.com', [{ id: 'd', name: 'Kiddo', status: 'active', classes: [] }])
};
const at = day => Date.UTC(2027, 2, day, 1, 7);   // 09:07 SGT in March 2027 (December 2026 is paid with November)
const qrPng = async payload => Buffer.from('PNG:' + payload).toString('base64');
const quiet = () => {};

test('the plan: off, before the day, the window, after it, and once a month', () => {
  assert.equal(autopilotPlan({ autopilot: 'off' }, {}, '2027-03-01').act, false);
  // December 2026 is paid with the November invoice: nothing is prepared that month.
  const dec = autopilotPlan({ autopilot: 'send', invoiceDay: 1 }, {}, '2026-12-01');
  assert.equal(dec.act, false);
  assert.match(dec.why, /paid with the November 2026 invoice \(November – December 2026\)/);
  assert.equal(autopilotPlan({ autopilot: 'send', invoiceDay: 1, combinedMonths: [] }, {}, '2026-12-01').act, true, 'unless the setting is taken off');
  assert.match(autopilotPlan({ autopilot: 'send', invoiceDay: 5 }, {}, '2027-03-04').why, /Waiting for day 5/);
  assert.equal(autopilotPlan({ autopilot: 'send', invoiceDay: 5 }, {}, '2027-03-05').act, true);
  assert.equal(autopilotPlan({ autopilot: 'review', invoiceDay: 5 }, {}, '2027-03-0' + (5 + AUTOPILOT_WINDOW_DAYS)).act, true, 'a missed morning is caught up');
  assert.match(autopilotPlan({ autopilot: 'send', invoiceDay: 5 }, {}, '2027-03-20').why, /Past the invoice-day window/, 'never bills mid-month');
  assert.match(autopilotPlan({ autopilot: 'send', invoiceDay: 1 }, { lastPeriod: '2027-03' }, '2027-03-02').why, /already prepared/);
  assert.equal(autopilotPlan({ autopilot: 'send', invoiceDay: 1 }, { lastPeriod: '2027-02' }, '2027-03-01').mode, 'send');
});

test('off: a heartbeat and nothing else', async () => {
  const { db, FieldValue, store } = fakeDb(Object.assign({ 'officeSettings/config': { autopilot: 'off' } }, SEED));
  const res = await runAutopilot({ db, FieldValue, now: at(1), qrPng, log: quiet });
  assert.equal(res.created.length, 0);
  assert.equal([...store.keys()].filter(k => k.startsWith('officeInvoices/')).length, 0);
  assert.match(store.get('officeSettings/autopilot').result, /^Invoices off\. Reminders: Automatic reminders are off\.$/);
  assert.equal([...store.keys()].filter(k => k.startsWith('mail/')).length, 0, 'no email to anybody');
});

test('review: prepares every billable family, uses credit, and tells the office — parents get nothing', async () => {
  const { db, FieldValue, store } = fakeDb(Object.assign({ 'officeSettings/config': { autopilot: 'review', invoiceDay: 1 } }, SEED));
  const res = await runAutopilot({ db, FieldValue, now: at(1), qrPng, log: quiet });
  const invs = [...store.entries()].filter(([k]) => k.startsWith('officeInvoices/')).map(([k, v]) => Object.assign({ id: k }, v));
  assert.deepEqual(invs.map(i => i.parentName).sort(), ['Siti Rahman', 'Tan Mei Ling']);
  const tan = invs.find(i => i.parentName === 'Tan Mei Ling');
  assert.equal(tan.total, 200, '$220 less the $20 credit');
  assert.equal(tan.status, 'draft');
  assert.equal(tan.createdBy, 'autopilot');
  assert.equal(tan.reference, 'PLC AB2CD3 MAR27');
  assert.equal(store.get('officeFamilies/f1').credit, 0, 'the credit is used up');
  assert.ok(store.has('officeLinks/' + tan.linkToken), 'the parent\'s link exists');
  const mails = [...store.entries()].filter(([k]) => k.startsWith('mail/'));
  assert.equal(mails.length, 1, 'only the summary to the office');
  const [id, summary] = mails[0];
  assert.match(id, /^mail\/polymath-office-autopilot-2027-03-/);
  assert.deepEqual(summary.to, ['chungzhikai@gmail.com', 'admin@polymathlc.com.sg']);
  assert.match(summary.message.subject, /March 2027 invoices are ready/);
  assert.match(summary.message.text, /Not billed: No Class/);
  assert.match(summary.message.text, /without an email.*Siti Rahman/);
  assert.equal(store.get('officeSettings/autopilot').lastPeriod, '2027-03');
  assert.equal(res.sent.length, 0);
  // The next morning does nothing.
  const again = await runAutopilot({ db, FieldValue, now: at(2), qrPng, log: quiet });
  assert.equal(again.plan.act, false);
  assert.equal([...store.keys()].filter(k => k.startsWith('mail/')).length, 1);
});

test('send: emails every family with an address, QR attached, and never makes a second invoice', async () => {
  const seed = Object.assign({ 'officeSettings/config': { autopilot: 'send', invoiceDay: 1 } }, SEED);
  // The admin had already prepared Tan's invoice by hand that morning.
  seed['officeInvoices/f1_2027-03'] = { familyId: 'f1', period: '2027-03', total: 220, status: 'draft', parentName: 'Tan Mei Ling' };
  const { db, FieldValue, store } = fakeDb(seed);
  const res = await runAutopilot({ db, FieldValue, now: at(1), qrPng, log: quiet });
  assert.deepEqual(res.created.map(i => i.parentName), ['Siti Rahman']);
  assert.deepEqual(res.noEmail, ['Siti Rahman']);
  assert.equal(res.sent.length, 0, 'the hand-made draft is left for the admin; Siti has no email');
  // A clean month: Tan is prepared and emailed.
  const fresh = fakeDb(Object.assign({ 'officeSettings/config': { autopilot: 'send', invoiceDay: 1 } }, SEED));
  const r2 = await runAutopilot({ db: fresh.db, FieldValue: fresh.FieldValue, now: at(1), qrPng, log: quiet });
  assert.deepEqual(r2.sent, ['Tan Mei Ling']);
  const mail = [...fresh.store.entries()].find(([k]) => k.startsWith('mail/polymath-office-invoice-'))[1];
  assert.deepEqual(mail.to, ['tan@example.com']);
  assert.equal(mail.message.attachments[0].cid, 'paynowqr');
  assert.equal(Buffer.from(mail.message.attachments[0].content, 'base64').toString(), 'PNG:' + C.buildPayNow(200, 'PLC AB2CD3 MAR27'));
  const tan = fresh.store.get('officeInvoices/f1_2027-03');
  assert.equal(tan.status, 'sent');
  assert.equal(tan.sends[0].by, 'autopilot');
});

test('dry run writes nothing at all', async () => {
  const { db, FieldValue, store } = fakeDb(Object.assign({ 'officeSettings/config': { autopilot: 'send', invoiceDay: 1 } }, SEED));
  const before = JSON.stringify([...store.entries()]);
  const res = await runAutopilot({ db, FieldValue, now: at(1), qrPng, dryRun: true, log: quiet });
  assert.equal(res.created.length, 2);
  assert.equal(JSON.stringify([...store.entries()]), before);
});


/* ─────────── v2: WhatsApp through the sender phone, and reminders ─────────── */
const PHONE = { 'officeSettings/waSender': { keyHash: 'a'.repeat(64), lastSeenAt: 1 } };
const lists = store => [...store.entries()].filter(([k]) => /^officeSettings\/walist-\d+$/.test(k)).map(([k, v]) => Object.assign({ id: k.split('/')[1] }, v));
const mailsOf = (store, kind) => [...store.entries()].filter(([k]) => k.startsWith('mail/polymath-office-' + kind + '-')).map(([, v]) => v);

test('send: a family without email goes to the sender phone, on a list of its own, words only', async () => {
  const { db, FieldValue, store } = fakeDb(Object.assign({ 'officeSettings/config': { autopilot: 'send', invoiceDay: 1 } }, PHONE, SEED));
  const res = await runAutopilot({ db, FieldValue, now: at(1), qrPng, log: quiet });
  assert.deepEqual(res.sent, ['Tan Mei Ling']);
  assert.deepEqual(res.queued, ['Siti Rahman']);
  const [l] = lists(store);
  assert.ok(l, 'a WhatsApp list was made');
  assert.equal(l.autoOn, true);
  assert.equal(l.title, '🤖 March 2027 invoices');
  assert.deepEqual(l.who.ids, ['f2']);
  assert.equal(l.queue.f2.phone, '6591110002');
  assert.match(l.queue.f2.text, /Hi Siti Rahman/);
  assert.doesNotMatch(l.queue.f2.text, /picture/, 'the phone sends no picture, so the words never mention one');
  assert.match(l.queue.f2.text, /\/pay\/\?i=[A-Za-z0-9]{24}&save=1/);
  const siti = store.get('officeInvoices/f2_2027-03');
  assert.equal(siti.status, 'sent');
  assert.equal(siti.sends[0].via, 'whatsapp');
  assert.equal(siti.sends[0].list, l.id);
  // The 📲 tab shows exactly that family, with its own words.
  const rows = WL.listRows(WL.normalizeList(l, l.id), [C.normalizeFamily(Object.assign({ id: 'f1' }, SEED['officeFamilies/f1'])), C.normalizeFamily(Object.assign({ id: 'f2' }, SEED['officeFamilies/f2']))], { schedule: SCHEDULE, invoices: [], payments: [], today: '2027-03-01' });
  assert.deepEqual(rows.map(r => r.key), ['f2']);
  assert.equal(WL.rowState(rows[0]), 'queued');
  // 'all' sends Tan a WhatsApp as well as the email.
  const all = fakeDb(Object.assign({ 'officeSettings/config': { autopilot: 'send', invoiceDay: 1, autoWhatsapp: 'all' } }, PHONE, SEED));
  const r2 = await runAutopilot({ db: all.db, FieldValue: all.FieldValue, now: at(1), qrPng, log: quiet });
  assert.deepEqual(r2.queued.sort(), ['Siti Rahman', 'Tan Mei Ling']);
  // 'off', or no phone set up: nothing queued, and the office is told who is left.
  const off = fakeDb(Object.assign({ 'officeSettings/config': { autopilot: 'send', invoiceDay: 1, autoWhatsapp: 'off' } }, PHONE, SEED));
  const r3 = await runAutopilot({ db: off.db, FieldValue: off.FieldValue, now: at(1), qrPng, log: quiet });
  assert.equal(r3.queued.length, 0);
  assert.equal(lists(off.store).length, 0);
  assert.match(mailsOf(off.store, 'autopilot')[0].message.text, /still to send yourself.*Siti Rahman/);
});

// March 2027: invoices dated the 1st, due the 8th.
const inv = (id, fam, name, extra) => Object.assign({ familyId: fam, period: '2027-03', parentName: name, total: 220, paid: 0, status: 'sent', sentAt: 1, issueDate: '2027-03-01', dueDate: '2027-03-08', reference: 'PLC ' + id.toUpperCase() + ' MAR27', number: 'INV-' + id, lines: [{ desc: 'Science', amount: 220 }], linkToken: 'tok' + id.padEnd(21, 'x') }, extra || {});
const statement = (to, applied) => Object.assign({ fileName: 'dbs.pdf', from: '2027-03-01', to }, applied === false ? {} : { appliedAt: 1 });
const REMIND = Object.assign({}, SEED, PHONE, {
  'officeInvoices/f1_2027-03': inv('f1', 'f1', 'Tan Mei Ling'),
  'officeInvoices/f2_2027-03': inv('f2', 'f2', 'Siti Rahman'),
  'officeInvoices/f3_2027-03': inv('f3', 'f3', 'Paid Family', { paid: 220, status: 'paid' }),
  'officeInvoices/f4_2027-03': inv('f4', 'f4', 'On Hold', { holdReminders: true })
});

test('reminders: nothing until a recent statement is applied, and ONE nudge to upload it', async () => {
  const seed = Object.assign({ 'officeSettings/config': { autoRemind: 'send' } }, REMIND, { 'officeStatements/s1': statement('2027-03-05') });
  const { db, FieldValue, store } = fakeDb(seed);
  // The 12th: 4 days late, but the statement only reaches the 5th (before the due date).
  const r1 = await runAutopilot({ db, FieldValue, now: at(12), qrPng, log: quiet });
  assert.equal(r1.reminded.length + r1.remindQueued.length, 0, 'nobody is chased');
  assert.deepEqual(r1.reminders.waiting.map(r => r.inv.parentName), ['Siti Rahman', 'Tan Mei Ling']);
  const nudge = mailsOf(store, 'autopilot');
  assert.equal(nudge.length, 1);
  assert.match(nudge[0].message.subject, /bank statement needed/);
  assert.match(nudge[0].message.text, /nobody is reminded until a statement/);
  assert.equal(store.get('officeSettings/autopilot').lastNudgeDay, '2027-03-12');
  assert.equal(mailsOf(store, 'reminder').length, 0);
  // The next day: no second nudge.
  await runAutopilot({ db, FieldValue, now: at(13), qrPng, log: quiet });
  assert.equal(mailsOf(store, 'autopilot').length, 1);
  // A statement uploaded but never applied does not count.
  store.set('officeStatements/s2', statement('2027-03-13', false));
  const r3 = await runAutopilot({ db, FieldValue, now: at(14), qrPng, log: quiet });
  assert.equal(r3.reminders.check.key, 'stale');
  assert.equal(r3.reminded.length, 0);
});

test('reminders: a fresh statement → email, the sender phone, recorded once, never inside the gap', async () => {
  const seed = Object.assign({ 'officeSettings/config': { autoRemind: 'send', reminderGapDays: 5 } }, REMIND, { 'officeStatements/s1': statement('2027-03-11') });
  const { db, FieldValue, store } = fakeDb(seed);
  const r = await runAutopilot({ db, FieldValue, now: at(12), qrPng, log: quiet });
  assert.deepEqual(r.reminded, ['Tan Mei Ling']);
  assert.deepEqual(r.remindQueued, ['Siti Rahman']);
  const mail = mailsOf(store, 'reminder');
  assert.equal(mail.length, 1);
  assert.deepEqual(mail[0].to, ['tan@example.com']);
  assert.match(mail[0].message.subject, /^Reminder: March 2027/);
  assert.equal(mail[0].message.attachments[0].cid, 'paynowqr');
  const tan = store.get('officeInvoices/f1_2027-03');
  assert.equal(tan.reminders.length, 1);
  assert.deepEqual([tan.reminders[0].via, tan.reminders[0].level, tan.reminders[0].by, tan.reminders[0].day], ['email', 1, 'autopilot', '2027-03-12']);
  assert.ok(store.has('officeLinks/' + tan.linkToken), 'the parent\'s link is refreshed');
  const [l] = lists(store);
  assert.equal(l.title, '🤖 Reminders 12 Mar 2027'.replace('12 Mar 2027', C.prettyDate('2027-03-12')));
  assert.deepEqual(l.who.ids, ['f2']);
  assert.match(l.queue.f2.text, /gentle reminder/);
  assert.equal(store.get('officeInvoices/f2_2027-03').reminders[0].via, 'whatsapp');
  // Paid, cancelled and on-hold invoices are left alone; the hold is listed, not chased.
  assert.equal(store.get('officeInvoices/f3_2027-03').reminders, undefined);
  assert.equal(store.get('officeInvoices/f4_2027-03').reminders, undefined);
  const summary = mailsOf(store, 'autopilot')[0].message.text;
  assert.match(summary, /2 families reminded/);
  assert.match(summary, /By email: Tan Mei Ling/);
  // Inside the gap: nothing more.
  const r2 = await runAutopilot({ db, FieldValue, now: at(14), qrPng, log: quiet });
  assert.equal(r2.reminded.length + r2.remindQueued.length, 0);
  assert.equal(mailsOf(store, 'reminder').length, 1);
  // After the gap (with a newer statement): the second reminder, worded as one.
  store.set('officeStatements/s3', statement('2027-03-16'));
  const r3 = await runAutopilot({ db, FieldValue, now: at(17), qrPng, log: quiet });
  assert.deepEqual(r3.reminded, ['Tan Mei Ling']);
  assert.equal(store.get('officeInvoices/f1_2027-03').reminders[1].level, 2);
  assert.match(mailsOf(store, 'reminder').map(m => m.message.html).join(''), /Second reminder/);
});

test('reminders: paid in the meantime, or reminded by hand, means no reminder', async () => {
  const seed = Object.assign({ 'officeSettings/config': { autoRemind: 'send' } }, REMIND, { 'officeStatements/s1': statement('2027-03-11') });
  const { db, FieldValue, store } = fakeDb(seed);
  // Between the plan and the write, the office records Tan's payment and reminds Siti by hand.
  const realTx = db.runTransaction;
  let first = true;
  db.runTransaction = async fn => {
    if (first) {
      first = false;
      store.set('officeInvoices/f1_2027-03', Object.assign({}, store.get('officeInvoices/f1_2027-03'), { paid: 220, status: 'paid' }));
      store.set('officeInvoices/f2_2027-03', Object.assign({}, store.get('officeInvoices/f2_2027-03'), { reminders: [{ day: '2027-03-12', via: 'whatsapp', level: 1 }] }));
    }
    return realTx(fn);
  };
  const r = await runAutopilot({ db, FieldValue, now: at(12), qrPng, log: quiet });
  assert.equal(r.reminded.length + r.remindQueued.length, 0);
  assert.equal(mailsOf(store, 'reminder').length, 0);
  assert.equal(lists(store).length, 0);
});

test('reminders: the last one, then the office follows up; very old invoices are left to the office', async () => {
  const seed = Object.assign({ 'officeSettings/config': { autoRemind: 'send', maxReminders: 2 } }, REMIND, { 'officeStatements/s1': statement('2027-03-11') });
  seed['officeInvoices/f1_2027-03'] = inv('f1', 'f1', 'Tan Mei Ling', { reminders: [{ day: '2027-03-01', level: 1 }, { day: '2027-03-05', level: 2 }] });
  seed['officeInvoices/f2_2026-12'] = inv('f2old', 'f2', 'Siti Rahman', { period: '2027-01', dueDate: '2027-01-08' });
  const { db, FieldValue, store } = fakeDb(seed);
  const r = await runAutopilot({ db, FieldValue, now: at(12), qrPng, log: quiet });
  assert.deepEqual(r.reminders.held.map(h => h.inv.parentName + ':' + h.why).sort(), ['On Hold:hold', 'Siti Rahman:old', 'Tan Mei Ling:max']);
  assert.deepEqual(r.remindQueued, ['Siti Rahman'], 'only her March invoice');
  const text = mailsOf(store, 'autopilot')[0].message.text;
  assert.match(text, /Follow up yourself: Tan Mei Ling/);
  assert.match(text, /Follow up yourself: Siti Rahman .*too old/);
  assert.doesNotMatch(text, /On Hold/, 'an invoice on hold is the office\'s own choice: not listed');
});

test('reminders, review: the office is told who is due, once per gap — parents get nothing', async () => {
  const seed = Object.assign({ 'officeSettings/config': { autoRemind: 'review', reminderGapDays: 5 } }, REMIND, { 'officeStatements/s1': statement('2027-03-11') });
  const { db, FieldValue, store } = fakeDb(seed);
  await runAutopilot({ db, FieldValue, now: at(12), qrPng, log: quiet });
  assert.equal(mailsOf(store, 'reminder').length, 0);
  assert.equal(lists(store).length, 0);
  const m = mailsOf(store, 'autopilot');
  assert.equal(m.length, 1);
  assert.match(m[0].message.text, /2 families are due a reminder/);
  assert.match(m[0].message.text, /Reminder 1: Siti Rahman/);
  assert.equal(store.get('officeInvoices/f1_2027-03').reminders, undefined);
  await runAutopilot({ db, FieldValue, now: at(13), qrPng, log: quiet });
  assert.equal(mailsOf(store, 'autopilot').length, 1, 'not every morning');
  await runAutopilot({ db, FieldValue, now: at(17), qrPng, log: quiet });
  assert.equal(mailsOf(store, 'autopilot').length, 2, 'again after the gap');
});

test('reminderAction: off, nudge gap, review gap, send', () => {
  const plan = (due, waiting) => ({ due: Array(due).fill({}), waiting: Array(waiting).fill({}), held: [] });
  assert.equal(reminderAction({ autoRemind: 'off' }, {}, '2027-03-12', plan(3, 0)).act, 'none');
  assert.equal(reminderAction({ autoRemind: 'send' }, {}, '2027-03-12', plan(0, 2)).act, 'nudge');
  assert.equal(reminderAction({ autoRemind: 'send' }, { lastNudgeDay: '2027-03-11' }, '2027-03-12', plan(0, 2)).act, 'none');
  assert.equal(reminderAction({ autoRemind: 'send' }, { lastNudgeDay: '2027-03-0' + (12 - NUDGE_GAP_DAYS) }, '2027-03-12', plan(0, 2)).act, 'nudge');
  assert.equal(reminderAction({ autoRemind: 'send' }, {}, '2027-03-12', plan(0, 0)).act, 'none');
  assert.equal(reminderAction({ autoRemind: 'review' }, { lastRemindReviewDay: '2027-03-10' }, '2027-03-12', plan(2, 0)).act, 'none');
  assert.equal(reminderAction({ autoRemind: 'review' }, {}, '2027-03-12', plan(2, 0)).act, 'review');
  assert.equal(reminderAction({ autoRemind: 'send' }, {}, '2027-03-12', plan(2, 1)).act, 'send', 'the due ones go; the waiting ones wait');
});

test('the public log carries counts, never a name; a dry run still writes nothing', async () => {
  const seed = Object.assign({ 'officeSettings/config': { autopilot: 'send', autoRemind: 'send', invoiceDay: 12 } }, REMIND, { 'officeStatements/s1': statement('2027-03-11') });
  const { db, FieldValue, store } = fakeDb(seed);
  const before = JSON.stringify([...store.entries()]);
  const out = [];
  const dry = await runAutopilot({ db, FieldValue, now: at(12), qrPng, dryRun: true, log: l => out.push(l) });
  await feesReport({ db, now: at(12), log: l => out.push(l) });
  assert.equal(JSON.stringify([...store.entries()]), before, 'nothing written');
  assert.ok(dry.reminders.due.length > 0);
  const real = fakeDb(seed);
  await runAutopilot({ db: real.db, FieldValue: real.FieldValue, now: at(12), qrPng, log: l => out.push(l) });
  const log = out.join('\n');
  ['Tan', 'Siti', 'Paid Family', 'On Hold', 'example.com', '9111'].forEach(n => assert.ok(!log.includes(n), 'the log names ' + n + ':\n' + log));
  assert.match(log, /Due now 2/);
  assert.match(log, /Families: 4 in all; 4 with an email|Families: 4 in all/);
});

test('a dry run with reminders off still says what they would do', async () => {
  const seed = Object.assign({ 'officeSettings/config': {} }, REMIND, { 'officeStatements/s1': statement('2027-03-11') });
  const { db, FieldValue } = fakeDb(seed);
  const res = await runAutopilot({ db, FieldValue, now: at(12), qrPng, dryRun: true, log: quiet });
  assert.match(res.result, /Reminders: Off \(if they were on: 2 families are due a reminder\.\)/);
  assert.deepEqual(res.reminded, ['Tan Mei Ling']);
});
