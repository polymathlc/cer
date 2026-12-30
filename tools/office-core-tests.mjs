// 🏢 Polymath Office — tests for office/office-core.mjs (node --test tools/office-core-tests.mjs)
//
// Two of these tests cut the ORIGINAL functions out of the live pages and hold
// the office's copies against them across every combination, because the whole
// point of the office is that it agrees with those pages:
//   • monthlyFeeFor — schedule/index.html, the page that sets the fees
//   • buildPayNow   — products/index.html, the shop's PayNow encoder
// Everything else is the office's own arithmetic: references, invoices, states,
// statement reading, matching, allocation, imports and the words sent to parents.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import * as C from '../office/office-core.mjs';

const read = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const random = n => Array.from({ length: n }, () => randomBytes(4).readUInt32LE(0));
let seq = 0;
const seqRandom = n => Array.from({ length: n }, () => (seq = (seq * 1103515245 + 12345) >>> 0));

function cutFunction(src, name) {
  const at = src.indexOf('function ' + name + '(');
  assert.ok(at >= 0, name + ' is in the page');
  let depth = 0, i = src.indexOf('{', at);
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    if (src[j] === '}' && --depth === 0) return src.slice(at, j + 1);
  }
  throw new Error('unbalanced ' + name);
}

/* ───────── agreement with the live pages ───────── */
test('monthlyFeeFor gives exactly the schedule page\'s fee for every slot, mode and default', () => {
  const page = read('schedule/index.html');
  const body = ['feeNum', 'isMaster', 'slotMode', 'slotModes', 'monthlyFeeFor'].map(n => cutFunction(page, n)).join('\n');
  // The page reads a global `config`; give it one per case.
  const pageFee = new Function('config', body + '\nreturn monthlyFeeFor;');
  const configs = [
    { monthlyFee: 220, monthlyFeeOnline: '', masterMonthlyFee: '' },
    { monthlyFee: 220, monthlyFeeOnline: 180, masterMonthlyFee: 320 },
    { monthlyFee: '', monthlyFeeOnline: '', masterMonthlyFee: '' },
    { monthlyFee: '0', monthlyFeeOnline: 'abc', masterMonthlyFee: 300.555 }
  ];
  const slots = [
    {}, { mode: 'Physical' }, { mode: 'Online' }, { mode: 'Both' }, { mode: 'Both', fee: 250 }, { mode: 'Both', feeOnline: 199.99 },
    { mode: 'Online', fee: 150, feeOnline: '' }, { type: 'master' }, { type: 'master', fee: 400 }, { type: 'master', mode: 'Online' },
    { mode: 'Both', fee: '', feeOnline: 0 }
  ];
  let checked = 0;
  for (const cfg of configs) for (const s of slots) for (const mode of [undefined, 'Physical', 'Online']) {
    const slot = Object.assign({ level: 'P5', subject: 'Science', mode: 'Both', status: 'open', type: 'regular', fee: '', feeOnline: '' }, s);
    assert.equal(C.monthlyFeeFor(slot, mode, cfg), pageFee(cfg)(slot, mode), JSON.stringify({ cfg, s, mode }));
    checked++;
  }
  assert.ok(checked > 100);
});

test('buildPayNow is byte for byte the products page\'s PayNow encoder', () => {
  const page = read('products/index.html');
  const body = ['tlv', 'crc16', 'cleanRef', 'buildPayNow'].map(n => cutFunction(page, n)).join('\n');
  const shop = new Function('PAYNOW_UEN', 'MERCHANT_NAME', body + '\nreturn buildPayNow;')(C.PAYNOW_UEN, C.MERCHANT_NAME);
  for (const amount of [0.01, 1, 12.5, 128, 256.4, 1000, 1234.56, 99999.99])
    for (const ref of ['PLC K7M2QX NOV26', 'PLC ABC123', 'PLC 2Z9Q3R DEC26', 'POLYMATH']) {
      assert.equal(C.buildPayNow(amount, ref), shop(amount, ref));
    }
});

test('a PayNow payload reads back: UEN, fixed amount, reference, CRC', () => {
  const p = C.buildPayNow(256, 'PLC K7M2QX NOV26');
  const r = C.readPayNow(p);
  assert.equal(r.amount, 256);
  assert.equal(r.uen, 'T16LL2365E');
  assert.equal(r.editable, false, 'the parent cannot change the amount');
  assert.equal(r.reference, 'PLC K7M2QX NOV26');
  assert.equal(r.merchant, 'POLYMATH LEARNING');
  assert.ok(r.crcOk);
  assert.ok(!C.readPayNow(p.slice(0, -1) + (p.endsWith('0') ? '1' : '0')).crcOk, 'a damaged payload fails its CRC');
  assert.equal(C.readPayNow(C.buildPayNow(10, 'x'.repeat(40))).reference.length, 25, 'references are capped at 25 characters');
});

/* ───────── reference codes ───────── */
test('family codes are 6 characters from the unambiguous alphabet, always mixing letters and digits, never reused', () => {
  const taken = new Set();
  for (let i = 0; i < 2000; i++) {
    const code = C.newCode(random, taken);
    assert.ok(C.isCode(code), code);
    assert.match(code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    assert.match(code, /\d/); assert.match(code, /[A-Z]/);
    assert.ok(!taken.has(code));
    taken.add(code);
  }
  assert.ok(!C.isCode('MERRYX'), 'all letters is not a code');
  assert.ok(!C.isCode('234567'), 'all digits is not a code');
  assert.ok(!C.isCode('K7M2Q0'), 'zero is not in the alphabet');
});

test('references, invoice numbers and periods', () => {
  assert.equal(C.invoiceReference('K7M2QX', '2026-11'), 'PLC K7M2QX NOV26');
  assert.equal(C.invoiceNumber('K7M2QX', '2026-11'), 'PLC-2611-K7M2QX');
  assert.equal(C.familyReference('K7M2QX'), 'PLC K7M2QX');
  assert.equal(C.periodLabel('2026-11'), 'November 2026');
  assert.equal(C.periodFromShort('JAN', '27'), '2027-01');
  assert.equal(C.addMonths('2026-12', 1), '2027-01');
  assert.equal(C.addMonths('2026-01', -1), '2025-12');
  assert.equal(C.issueDayKey('2026-11', 31), '2026-11-30');
  assert.equal(C.issueDayKey('2026-02', 5), '2026-02-05');
  assert.ok(C.invoiceReference('ZZZZ22', '2026-12').length <= 25);
});

test('findCodes finds a family\'s code however the bank printed it, and nothing else', () => {
  const known = new Set(['K7M2QX', 'AB3CD4']);
  const cases = [
    ['PAYNOW TRANSFER OTHR PLC K7M2QX NOV26', 'K7M2QX', '2026-11'],
    ['INCOMING PAYNOW REF PLCK7M2QXNOV26 FROM TAN', 'K7M2QX', '2026-11'],
    ['FAST PAYMENT k7m2qx', 'K7M2QX', ''],
    ['OTHR plc-k7m2qx-dec26', 'K7M2QX', '2026-12'],
    ['K7M2QXNOV26 TAN AH KOW', 'K7M2QX', '2026-11'],
    ['PLC AB3CD4', 'AB3CD4', '']
  ];
  for (const [text, code, period] of cases) {
    const hits = C.findCodes(text, known);
    assert.equal(hits.length, 1, text);
    assert.equal(hits[0].code, code, text);
    assert.equal(hits[0].period, period, text);
  }
  assert.deepEqual(C.findCodes('PLC K7M2Q NOV26', known), [], 'a truncated code is not a match');
  assert.deepEqual(C.findCodes('PLC ZZ22ZZ', known), [], 'only codes that belong to a family count');
  assert.deepEqual(C.findCodes('SALARY OCT 2026 GRAB SINGAPORE', known), []);
  assert.equal(C.findCodes('PLC K7M2QX and PLC AB3CD4', known).length, 2);
});

/* ───────── invoices ───────── */
const SCHEDULE = {
  monthlyFee: 220, monthlyFeeOnline: 180, masterMonthlyFee: 320,
  slots: {
    'MON-2': { level: 'P5', subject: 'Science', mode: 'Both', status: 'open', type: 'regular', fee: '', feeOnline: '' },
    'TUE-3': { level: 'P6', subject: 'Math', mode: 'Physical', status: 'open', type: 'regular', fee: 240, feeOnline: '' },
    'SAT-1': { level: 'P6', subject: 'Science', mode: 'Physical', status: 'full', type: 'master', fee: '', feeOnline: '' },
    'WED-1': { level: 'P4', subject: 'Math', mode: 'Online', status: 'closed', type: 'regular', fee: '', feeOnline: '' },
    'FRI-2': { level: 'P5', subject: 'Math', mode: 'Both', status: 'open', type: 'regular', fee: '', feeOnline: '' }
  }
};
const FAMILY = {
  id: 'fam1', code: 'K7M2QX', parentName: 'Tan Mei Ling', email: 'MEI@Example.com', whatsapp: '9123 4567',
  students: [
    { id: 's1', name: 'Tan Jun Wei', level: 'P5', status: 'active', classes: [{ slotId: 'MON-2', mode: 'Physical' }, { slotId: 'FRI-2', mode: 'Online' }] },
    { id: 's2', name: 'Tan Jia Hui', level: 'p6', status: 'active', classes: [{ slotId: 'TUE-3', mode: 'Physical' }, { slotId: 'SAT-1', mode: 'Physical', rate: 300 }] },
    { id: 's3', name: 'Tan Old', level: 'P6', status: 'left', classes: [{ slotId: 'MON-2', mode: 'Physical' }] }
  ]
};

test('an invoice is priced from the schedule: defaults, online fallback, a slot\'s own fee, a per-student rate', () => {
  const inv = C.buildInvoice(FAMILY, '2026-11', { schedule: SCHEDULE, settings: { invoiceDay: 1, dueDays: 7 }, today: '2026-10-30' });
  assert.equal(inv.id, 'fam1_2026-11');
  assert.equal(inv.reference, 'PLC K7M2QX NOV26');
  assert.deepEqual(inv.lines.map(l => [l.studentName, l.amount]), [
    ['Tan Jun Wei', 220], ['Tan Jun Wei', 180], ['Tan Jia Hui', 240], ['Tan Jia Hui', 300]
  ]);
  assert.equal(inv.total, 940);
  assert.equal(inv.issueDate, '2026-11-01', 'prepared early, it is dated on the invoice day');
  assert.equal(inv.dueDate, '2026-11-08');
  assert.deepEqual(inv.emails, ['mei@example.com']);
  assert.equal(inv.whatsapp, '6591234567');
  assert.deepEqual(inv.students, ['Tan Jun Wei', 'Tan Jia Hui'], 'a student who left is not billed');
  assert.deepEqual(inv.issues, []);
  const late = C.buildInvoice(FAMILY, '2026-11', { schedule: SCHEDULE, settings: { invoiceDay: 1, dueDays: 7 }, today: '2026-11-12' });
  assert.equal(late.issueDate, '2026-11-12', 'prepared mid-month, it is dated today');
  assert.equal(late.dueDate, '2026-11-19');
});

test('discounts and credit come off the total, and an unpriced class is explained, never billed silently', () => {
  const fam = Object.assign({}, FAMILY, { discount: { kind: 'percent', value: 10, label: 'Sibling discount' }, credit: 50 });
  const inv = C.buildInvoice(fam, '2026-11', { schedule: SCHEDULE, today: '2026-11-01' });
  assert.equal(inv.lines.find(l => l.kind === 'discount').amount, -94);
  assert.equal(inv.lines.find(l => l.kind === 'credit').amount, -50);
  assert.equal(inv.creditUsed, 50);
  assert.equal(inv.total, 796);
  const big = C.buildInvoice(Object.assign({}, FAMILY, { credit: 5000 }), '2026-11', { schedule: SCHEDULE, today: '2026-11-01' });
  assert.equal(big.total, 0);
  assert.equal(big.creditUsed, 940, 'only what the month needs is used');
  const nofee = C.buildInvoice({ id: 'f2', code: 'AB3CD4', parentName: 'X', students: [{ id: 'a', name: 'Kid One', classes: [{ slotId: 'WED-1', mode: 'Online' }] }] },
    '2026-11', { schedule: { slots: SCHEDULE.slots }, today: '2026-11-01' });
  assert.equal(nofee.total, 0);
  assert.match(nofee.issues.join(' '), /no monthly fee/);
  const noclass = C.buildInvoice({ id: 'f3', code: 'AB3CD5', parentName: 'Y', students: [{ id: 'b', name: 'Kid Two', classes: [] }] }, '2026-11', { schedule: SCHEDULE });
  assert.match(noclass.issues.join(' '), /not in any class/);
  const own = C.buildInvoice({ id: 'f4', code: 'AB3CD6', parentName: 'Z', students: [{ id: 'c', name: 'Kid Three', monthlyFee: 120, classes: [{ slotId: 'MON-2', mode: 'Online' }] }] }, '2026-11', { schedule: SCHEDULE });
  assert.equal(own.total, 120, 'a student\'s own monthly fee replaces the class prices');
});

test('invoice states: draft → waiting → part → overdue → paid, and cancelled', () => {
  const base = { total: 200, paid: 0, dueDate: '2026-11-08', status: 'draft' };
  assert.equal(C.invoiceState(base, '2026-11-02').key, 'draft');
  const sent = Object.assign({}, base, { sentAt: 1, status: 'sent' });
  assert.equal(C.invoiceState(sent, '2026-11-02').key, 'waiting');
  assert.equal(C.invoiceState(sent, '2026-11-08').key, 'waiting', 'the due date itself is not late');
  const late = C.invoiceState(sent, '2026-11-12');
  assert.equal(late.key, 'overdue'); assert.equal(late.daysOverdue, 4); assert.equal(late.tone, 'red');
  assert.equal(C.invoiceState(Object.assign({}, sent, { paid: 50 }), '2026-11-02').key, 'part');
  assert.equal(C.invoiceState(Object.assign({}, sent, { paid: 200 }), '2026-12-25').key, 'paid');
  assert.equal(C.invoiceState(Object.assign({}, sent, { paid: 250 }), '2026-12-25').key, 'paid');
  assert.equal(C.invoiceState(Object.assign({}, sent, { status: 'void' }), '2026-12-25').key, 'void');
  assert.equal(C.invoiceState(Object.assign({}, base, { paid: 20 }), '2026-11-02').key, 'part', 'paid before it was even sent');
  const sum = C.periodSummary([sent, Object.assign({}, sent, { paid: 200 }), Object.assign({}, sent, { status: 'void' }), base], '2026-11-02');
  assert.equal(sum.count, 3); assert.equal(sum.billed, 600); assert.equal(sum.collected, 200); assert.equal(sum.outstanding, 400);
  assert.equal(sum.percent, 33); assert.equal(sum.draft, 1); assert.equal(sum.waiting, 1); assert.equal(sum.paid, 1);
});

test('the parent\'s link holds no email, phone or address', () => {
  const inv = C.buildInvoice(Object.assign({}, FAMILY, { address: '1 Clementi Road' }), '2026-11', { schedule: SCHEDULE });
  const pub = C.publicInvoiceDoc(inv, {});
  const flat = JSON.stringify(pub);
  assert.ok(!flat.includes('example.com'));
  assert.ok(!flat.includes('91234567'));
  assert.ok(!flat.includes('Clementi'));
  assert.equal(pub.reference, 'PLC K7M2QX NOV26');
  assert.equal(pub.outstanding, 940);
  assert.deepEqual(pub.lines.map(l => l.studentName), ['Tan Jun Wei', 'Tan Jun Wei', 'Tan Jia Hui', 'Tan Jia Hui'], 'full names — a first word is often a surname');
  assert.equal(C.payLink('abc', { save: true }), 'https://polymathlc.com.sg/pay/?i=abc&save=1');
});

/* ───────── payments ───────── */
test('a payment goes to the month in the reference first, then the oldest month; the rest is credit', () => {
  const invs = [
    { id: 'a', period: '2026-09', total: 100, paid: 0, sentAt: 1 },
    { id: 'b', period: '2026-10', total: 100, paid: 40, sentAt: 1 },
    { id: 'c', period: '2026-11', total: 100, paid: 0, sentAt: 1 },
    { id: 'd', period: '2026-08', total: 100, paid: 100, sentAt: 1 }
  ];
  assert.deepEqual(C.allocatePayment(100, invs, '2026-11'), { allocations: [{ invoiceId: 'c', period: '2026-11', amount: 100 }], credit: 0 });
  assert.deepEqual(C.allocatePayment(180, invs, ''), { allocations: [{ invoiceId: 'a', period: '2026-09', amount: 100 }, { invoiceId: 'b', period: '2026-10', amount: 60 }, { invoiceId: 'c', period: '2026-11', amount: 20 }], credit: 0 });
  assert.equal(C.allocatePayment(500, invs, '').credit, 240);
  const after = C.invoiceWithPayment(invs[2], 100, { paymentId: 'p1', amount: 100 });
  assert.equal(after.status, 'paid');
  const undone = C.invoiceWithPayment(after, -100, { paymentId: 'p1' });
  assert.equal(undone.paid, 0); assert.equal(undone.payments.length, 0); assert.equal(undone.status, 'sent');
});

test('the same credit read twice gets the same key, and a different one does not', () => {
  const a = { date: '2026-11-03', amount: 256, description: 'PAYNOW TRANSFER · OTHR PLC K7M2QX NOV26', payer: 'TAN MEI LING' };
  const b = Object.assign({}, a, { description: 'PAYNOW  TRANSFER  OTHR PLC K7M2QX NOV26 ' });
  assert.equal(C.txKey(a), C.txKey(b));
  assert.notEqual(C.txKey(a), C.txKey(Object.assign({}, a, { amount: 255 })));
  assert.notEqual(C.txKey(a), C.txKey(Object.assign({}, a, { date: '2026-11-04' })));
});

test('matching: reference code, then a remembered payer name, then names and amounts as suggestions', () => {
  const fams = [
    { id: 'f1', code: 'K7M2QX', parentName: 'Tan Mei Ling', payerNames: [], students: [{ id: 'a', name: 'Tan Jun Wei' }] },
    { id: 'f2', code: 'AB3CD4', parentName: 'Rajesh Kumar', payerNames: ['priya rajesh'], students: [{ id: 'b', name: 'Arjun Kumar' }] },
    { id: 'f3', code: 'ZX9W2Q', parentName: 'Siti Nurhaliza', payerNames: [], students: [{ id: 'c', name: 'Aisyah Rahman' }] },
    { id: 'f4', code: 'QQ7W2Q', parentName: 'Lim Wei', payerNames: [], students: [{ id: 'd', name: 'Lim Kai' }] }
  ];
  const invs = [
    { id: 'f1_2026-11', familyId: 'f1', period: '2026-11', total: 256, paid: 0, sentAt: 1 },
    { id: 'f2_2026-11', familyId: 'f2', period: '2026-11', total: 220, paid: 0, sentAt: 1 },
    { id: 'f3_2026-11', familyId: 'f3', period: '2026-11', total: 199, paid: 0, sentAt: 1 },
    { id: 'f4_2026-11', familyId: 'f4', period: '2026-11', total: 180, paid: 0, sentAt: 1 }
  ];
  const txs = [
    { key: 't1', amount: 256, description: 'PAYNOW TRANSFER OTHR PLC K7M2QX NOV26', payer: 'ONG SOMEBODY' },
    { key: 't2', amount: 220, description: 'FAST PAYMENT', payer: 'PRIYA RAJESH' },
    { key: 't3', amount: 199, description: 'PAYNOW FROM SITI NURHALIZA', payer: '' },
    { key: 't4', amount: 180, description: 'PAYNOW TRANSFER', payer: 'MR X' },
    { key: 't5', amount: 77, description: 'INTEREST CREDIT', payer: '' },
    { key: 't6', amount: 50, description: 'TRANSFER FROM AISYAH RAHMAN', payer: '' }
  ];
  const out = C.matchTransactions(txs, fams, invs);
  const m = k => out.find(t => t.key === k).match;
  assert.deepEqual([m('t1').familyId, m('t1').how, m('t1').confidence, m('t1').period], ['f1', 'reference', 'high', '2026-11']);
  assert.deepEqual([m('t2').familyId, m('t2').how, m('t2').confidence], ['f2', 'alias', 'high']);
  assert.deepEqual([m('t3').familyId, m('t3').how, m('t3').confidence], ['f3', 'name+amount', 'high']);
  assert.deepEqual([m('t4').familyId, m('t4').how, m('t4').confidence], ['f4', 'amount', 'low']);
  assert.equal(m('t5').familyId, '');
  assert.deepEqual([m('t6').familyId, m('t6').how, m('t6').confidence], ['f3', 'name', 'medium'], 'a student\'s name, wrong amount: suggest only');
  assert.ok(C.autoTick(out[0], invs) && C.autoTick(out[1], invs) && C.autoTick(out[2], invs));
  assert.ok(!C.autoTick(out[3], invs) && !C.autoTick(out[5], invs));
  assert.ok(!C.autoTick(Object.assign({}, out[0], { unverified: true }), invs), 'an amount not printed on the statement is never ticked');
});

test('ChatGPT\'s matches only fill gaps, only with ids it was given, and only when sure', () => {
  const txs = [
    { key: 'k1', amount: 180, match: { familyId: '' } },
    { key: 'k2', amount: 90, match: { familyId: 'already', how: 'reference', confidence: 'high' } },
    { key: 'k3', amount: 60, match: { familyId: '' } }
  ];
  const ids = { families: new Map([['F1', 'fa'], ['F2', 'fb']]), transactions: new Map([['T1', 'k1'], ['T2', 'k2'], ['T3', 'k3']]) };
  const res = C.applyAiMatches(txs, { matches: [
    { tx: 'T1', family: 'F2', confidence: 0.9, why: 'same surname' },
    { tx: 'T2', family: 'F1', confidence: 0.99 },
    { tx: 'T3', family: 'F9', confidence: 0.99 },
    { tx: 'T3', family: 'F1', confidence: 0.3 }
  ] }, ids);
  assert.equal(res[0].match.familyId, 'fb'); assert.equal(res[0].match.how, 'ai');
  assert.equal(res[1].match.familyId, 'already', 'a certain match is never overwritten');
  assert.equal(res[2].match.familyId, '', 'invented ids and unsure answers are dropped');
  const inv = [{ familyId: 'fb', total: 180, paid: 0, sentAt: 1 }];
  assert.ok(C.autoTick(res[0], inv), 'a sure ChatGPT match for exactly what is owed is ticked');
  assert.ok(!C.autoTick(res[0], [{ familyId: 'fb', total: 181, paid: 0, sentAt: 1 }]));
  // A guess from the amount alone, confirmed by ChatGPT, becomes a ticked match;
  // one it overrules is kept as a candidate.
  const guesses = [
    { key: 'g1', amount: 180, match: { familyId: 'fb', how: 'amount', confidence: 'low', why: 'Only family that owes exactly $180.00', candidates: [] } },
    { key: 'g2', amount: 90, match: { familyId: 'fa', how: 'name', confidence: 'medium', why: 'Name of student X', candidates: [] } },
    { key: 'g3', amount: 90, match: { familyId: 'fa', how: 'manual', confidence: 'medium', candidates: [] } }
  ];
  const ids2 = { families: ids.families, transactions: new Map([['T1', 'g1'], ['T2', 'g2'], ['T3', 'g3']]) };
  const res2 = C.applyAiMatches(guesses, { matches: [{ tx: 'T1', family: 'F2', confidence: 0.92, why: 'surname Kumar' }, { tx: 'T2', family: 'F2', confidence: 0.7 }, { tx: 'T3', family: 'F2', confidence: 0.99 }] }, ids2);
  assert.deepEqual([res2[0].match.familyId, res2[0].match.how], ['fb', 'ai']);
  assert.match(res2[0].match.why, /^ChatGPT agrees: surname Kumar · Only family/);
  assert.ok(C.autoTick(res2[0], inv));
  assert.deepEqual([res2[1].match.familyId, res2[1].match.candidates], ['fb', ['fa']], 'the overruled guess stays a candidate');
  assert.ok(!C.autoTick(res2[1], inv), 'an unsure overrule is not ticked');
  assert.equal(res2[2].match.how, 'manual', 'the admin\'s own choice is never touched');
});

test('ChatGPT\'s statement reading is checked against the statement text', () => {
  const text = '03 Nov | PAYNOW TRANSFER | 256.00 | 1,256.00\nOTHR PLC K7M2QX NOV26\n05 Nov | FAST | 1,200.50 | 2,456.50';
  const json = C.parseAiJson('```json\n{"credits":[{"date":"2026-11-03","amount":"256.00","payer":"TAN","reference":"PLC K7M2QX NOV26","description":"PAYNOW"},'
    + '{"date":"2026-11-05","amount":1200.5,"payer":"","reference":"","description":"FAST"},{"date":"2026-11-09","amount":999,"description":"made up"},{"amount":-5}]}\n```');
  const out = C.cleanAiTransactions(json, text);
  assert.equal(out.length, 3);
  assert.equal(out[0].unverified, false);
  assert.equal(out[1].unverified, false, 'thousands separators are ignored when checking');
  assert.equal(out[2].unverified, true, 'an amount not printed anywhere is flagged');
  assert.ok(out.every(t => t.key));
  assert.equal(C.parseAiJson('not json'), null);
  assert.deepEqual(C.parseAiJson('Sure! {"a":1} hope this helps'), { a: 1 });
});

/* ───────── statements ───────── */
test('a bank spreadsheet: headings found under a preamble, credits kept, debits dropped, wrapped rows joined', () => {
  const rows = [
    ['Account Details For:', 'POSB eSavings 123'],
    ['Statement as at:', '30 Nov 2026'],
    [],
    ['Transaction Date', 'Reference', 'Debit Amount', 'Credit Amount', 'Transaction Ref1', 'Transaction Ref2', 'Transaction Ref3'],
    ['03 Nov 2026', 'ICT', '', '256.00', 'PAYNOW TRANSFER', 'PLC K7M2QX NOV26', 'TAN MEI LING'],
    ['04 Nov 2026', 'POS', '12.50', '', 'NTUC FAIRPRICE', '', ''],
    ['05 Nov 2026', 'ICT', '', '1,220.00', 'FAST', '', ''],
    ['', '', '', '', 'FROM RAJESH', '', ''],
    [45970, 'ICT', '', 180, 'PAYNOW', '', '']
  ];
  const res = C.parseStatementRows(rows);
  assert.equal(res.headerRow, 3);
  assert.equal(res.transactions.length, 3);
  assert.deepEqual(res.transactions.map(t => [t.date, t.amount]), [['2026-11-03', 256], ['2026-11-05', 1220], ['2025-11-09', 180]]);
  assert.match(res.transactions[0].description, /PLC K7M2QX NOV26/);
  assert.match(res.transactions[1].description, /FROM RAJESH/, 'the wrapped row joins the credit above it');
  const signed = C.parseStatementRows([['Date', 'Description', 'Amount'], ['2026-11-01', 'IN', '100.00'], ['2026-11-02', 'OUT', '-40.00'], ['01/11/2026', 'IN2', '(5.00)']]);
  assert.deepEqual(signed.transactions.map(t => t.amount), [100]);
  assert.equal(C.parseStatementRows([['a', 'b'], ['1', '2']]), null, 'no headings → null, so ChatGPT is asked');
});

test('a PDF statement: columns by position, continuation lines folded in, debits ignored', () => {
  const it = (str, x, w) => ({ str, x, w: w || str.length * 5, y: 0 });
  const line = (y, ...items) => items.map(i => Object.assign(i, { y }));
  const page = [
    ...line(100, it('Date', 40), it('Description', 110), it('Withdrawal', 330, 50), it('Deposit', 410, 40), it('Balance', 500, 40)),
    ...line(120, it('03 Nov', 40), it('PAYNOW TRANSFER', 110), it('256.00', 420, 30), it('1,256.00', 500, 40)),
    ...line(132, it('OTHR PLC K7M2QX NOV26', 110)),
    ...line(144, it('TAN MEI LING', 110)),
    ...line(160, it('04 Nov', 40), it('NETS FAIRPRICE', 110), it('12.50', 350, 30), it('1,243.50', 500, 40)),
    ...line(176, it('05 Nov', 40), it('FAST PAYMENT', 110), it('1,220.00', 410, 40), it('2,463.50', 500, 40)),
    ...line(188, it('FROM RAJESH KUMAR', 110))
  ];
  const lines = C.pdfLines([page]);
  assert.ok(lines.some(l => l.text.includes(' | ')), 'wide gaps become column markers');
  const txs = C.parseStatementLines(lines, { hintYear: 2026 });
  assert.deepEqual(txs.map(t => [t.date, t.amount]), [['2026-11-03', 256], ['2026-11-05', 1220]]);
  assert.match(txs[0].description, /PLC K7M2QX NOV26/);
  assert.match(txs[0].description, /TAN MEI LING/);
  assert.match(txs[1].description, /RAJESH/);
  // No headings at all: the running balance says which way the money went.
  const bare = C.parseStatementLines([
    { text: '01 Nov 2026 Balance B/F 1,000.00', items: [] },
    { text: '02 Nov 2026 PAYNOW IN 200.00 1,200.00', items: [] },
    { text: '03 Nov 2026 CARD 50.00 1,150.00', items: [] }
  ]);
  assert.deepEqual(bare.map(t => t.amount), [200]);
});

test('dates as banks and spreadsheets print them', () => {
  assert.equal(C.parseDateLoose('03 Nov 2026'), '2026-11-03');
  assert.equal(C.parseDateLoose('3-NOV-26'), '2026-11-03');
  assert.equal(C.parseDateLoose('03/11/2026'), '2026-11-03', 'day first, as Singapore writes it');
  assert.equal(C.parseDateLoose('2026-11-03'), '2026-11-03');
  assert.equal(C.parseDateLoose('Nov 3, 2026'), '2026-11-03');
  assert.equal(C.parseDateLoose('03 Nov', 2026), '2026-11-03');
  assert.equal(C.parseDateLoose('31 Dec', 2027, 1), '2026-12-31', 'December on a January statement is last year');
  assert.equal(C.parseDateLoose(45970), '2025-11-09');
  assert.equal(C.parseDateLoose(45658), '2025-01-01', 'Excel serial days count from 30 Dec 1899');
  assert.equal(C.parseDateLoose(new Date(2026, 10, 3)), '2026-11-03');
  assert.equal(C.parseDateLoose('hello'), '');
  assert.equal(C.parseDateLoose('31/02/2026x').length, 10);
});

test('money is read and written the way people write it', () => {
  assert.equal(C.parseMoney('S$1,234.50'), 1234.5);
  assert.equal(C.parseMoney('(12.00)'), -12);
  assert.equal(C.parseMoney('12.00 DR'), -12);
  assert.equal(C.parseMoney('12.00 CR'), 12);
  assert.ok(isNaN(C.parseMoney('')));
  assert.ok(isNaN(C.parseMoney('abc')));
  assert.equal(C.money(1234.5), '$1,234.50');
  assert.equal(C.money(-5), '-$5.00');
});

/* ───────── words ───────── */
test('the invoice email carries the amount, the reference, the QR inline, and a Save QR button', () => {
  const inv = Object.assign(C.buildInvoice(FAMILY, '2026-11', { schedule: SCHEDULE, today: '2026-11-01' }), { sentAt: 1 });
  const mail = C.invoiceEmail(inv, {}, { payUrl: 'https://polymathlc.com.sg/pay/?i=TOKEN', qrCid: 'paynowqr' });
  assert.match(mail.subject, /November – December 2026/, 'November 2026 pays November and December'); assert.match(mail.subject, /\$940\.00/);
  assert.ok(mail.html.includes('cid:paynowqr'));
  assert.ok(mail.html.includes('PLC K7M2QX NOV26'));
  assert.ok(mail.html.includes('https://polymathlc.com.sg/pay/?i=TOKEN&amp;save=1'), 'the Save QR button');
  assert.ok(mail.html.includes('T16LL2365E'));
  assert.ok(mail.text.includes('Reference: PLC K7M2QX NOV26'));
  assert.ok(mail.text.includes('save=1'));
  assert.ok(!/<script/i.test(mail.html));
  const evil = Object.assign({}, inv, { parentName: '<img src=x onerror=alert(1)>' });
  assert.ok(!C.invoiceEmail(evil, {}, {}).html.includes('<img src=x'), 'names are escaped');
  const r1 = C.reminderEmail(inv, {}, { level: 1, payUrl: 'u' }), r3 = C.reminderEmail(inv, {}, { level: 3 });
  assert.match(r1.subject, /^Reminder/); assert.match(r3.subject, /^Final reminder/);
  const part = Object.assign({}, inv, { paid: 400 });
  assert.match(C.reminderEmail(part, {}, {}).subject, /\$540\.00 outstanding/);
  const doc = C.officeMail(['mei@example.com', 'not-an-email'], mail, { invoiceId: inv.id }, { copyAdmin: true });
  assert.deepEqual(doc.to, ['mei@example.com']);
  assert.equal(doc.from, 'Polymath Learning Centre <admin@polymathlc.com.sg>');
  assert.deepEqual(doc.bcc, ['admin@polymathlc.com.sg']);
  assert.match(C.mailDocId('invoice', 'fam1_2026-11', 5), /^polymath-office-invoice-fam1_2026-11-5$/);
  const att = C.qrAttachment('data:image/png;base64,AAAA', inv.reference);
  assert.deepEqual([att.filename, att.content, att.cid], ['PayNow-PLC-K7M2QX-NOV26.png', 'AAAA', 'paynowqr']);
});

test('WhatsApp: the text names the amount and the reference, and the link opens the right chat', () => {
  const inv = C.buildInvoice(FAMILY, '2026-11', { schedule: SCHEDULE, today: '2026-11-01' });
  const text = C.whatsappInvoiceText(inv, {}, 'https://polymathlc.com.sg/pay/?i=T');
  assert.match(text, /\$940\.00/); assert.match(text, /PLC K7M2QX NOV26/); assert.match(text, /save=1/);
  assert.equal(C.whatsappLink('9123 4567', 'hi there', true), 'https://web.whatsapp.com/send?phone=6591234567&text=hi%20there');
  assert.equal(C.whatsappLink('+65 9123 4567', 'x', false), 'https://wa.me/6591234567?text=x');
  assert.equal(C.normalizeWhatsapp('+44 7700 900123'), '447700900123');
  assert.equal(C.normalizeWhatsapp('12'), '');
  assert.equal(C.displayPhone('6591234567'), '+65 9123 4567');
});

/* ───────── importing ───────── */
test('the centre\'s own sheet imports into families, by WhatsApp number, with classes found in the schedule', () => {
  const rows = [
    ['Online/Physical', 'Student Name', 'Parent', 'Contact number', 'Email address', 'Level', 'Math (Day)', 'Science (Day)', 'Fee', 'Expiry/ Remark', 'Category'],
    ['Physical', 'Ali Bin Test', 'Test Parent', '91110000', 'one@example.com', 'P5', 'Friday', 'Monday', '', 'Feb paid', 'Old Batch'],
    ['online', 'Ali Sister', 'Test Parent', '9111 0000', '', 'Primary 6', '', 'saturday', '120.0', '', 'Old Batch'],
    ['Online', 'Lone Kid', '', '', 'two@example.com / three@example.com', 'P4', 'Wednesday', 'Thursday', '', '', ''],
    ['Physical', '', 'Nobody', '9', '', '', '', '', '', '', '']
  ];
  const ids = { n: 0 };
  const plan = C.planImport(rows, { schedule: SCHEDULE, random: seqRandom, newId: () => 'id' + (++ids.n), today: '2026-10-30' });
  assert.equal(plan.report.rows, 3);
  assert.equal(plan.report.students, 3);
  assert.equal(plan.report.newFamilies, 2);
  assert.equal(plan.families.length, 2);
  const tp = plan.families.find(f => f.parentName === 'Test Parent');
  assert.equal(tp.whatsapp, '6591110000');
  assert.equal(tp.students.length, 2, 'two rows with the same number are one family');
  assert.ok(C.isCode(tp.code));
  const ali = tp.students[0];
  assert.deepEqual(ali.classes.map(c => [c.slotId, c.mode]), [['FRI-2', 'Physical'], ['MON-2', 'Physical']]);
  const sister = tp.students[1];
  assert.equal(sister.level, 'P6');
  assert.deepEqual(sister.classes.map(c => c.slotId), ['SAT-1']);
  assert.match(sister.notes, /Sheet fee: \$120\.00/);
  const lone = plan.families.find(f => f.parentName === "Lone Kid's parent");
  assert.deepEqual([lone.email, lone.email2], ['two@example.com', 'three@example.com']);
  assert.deepEqual(lone.students[0].classes.map(c => [c.slotId, c.mode]), [['WED-1', 'Online']], 'the sheet\'s Online/Physical column sets the mode');
  assert.ok(plan.report.needsClass.some(n => /Lone Kid/.test(n)), 'a class the schedule does not have is reported');
  assert.ok(plan.report.skipped.length === 1);
  // Importing again adds nothing; importing into an existing family only adds new children.
  const again = C.planImport(rows, { schedule: SCHEDULE, random: seqRandom, existing: plan.families, newId: () => 'x' });
  assert.equal(again.report.students, 0);
  const more = C.planImport([rows[0], ['Online', 'New Baby', 'Test Parent', '91110000', '', 'P3', '', '', '', '', '']], { schedule: SCHEDULE, existing: plan.families, newId: () => 'nb' });
  assert.equal(more.report.newFamilies, 0); assert.equal(more.report.updatedFamilies, 1);
  assert.equal(more.families[0].students.length, 3);
  assert.equal(more.families[0].code, tp.code, 'an existing family keeps its code');
});

test('header mapping, day cells and pasted sheets', () => {
  const map = C.mapImportHeaders(['Child Name', 'HP', 'Parent Name', 'Maths', 'Science (Day)', 'Date Joined', 'Home Address', 'E-mail']);
  assert.deepEqual(map, { studentName: 0, whatsapp: 1, parentName: 2, mathDay: 3, scienceDay: 4, signUpDate: 5, address: 6, email: 7 });
  assert.deepEqual(C.parseDayCell('Monday (Phy)'), { day: 'MON', mode: 'Physical', startMin: null, raw: 'Monday (Phy)' });
  assert.equal(C.parseDayCell('Sat 9am').startMin, 540);
  assert.equal(C.parseDayCell('-'), null);
  assert.deepEqual(C.parseDelimited('a\tb\n"x, y"\t"he said ""hi"""\n'), [['a', 'b'], ['x, y', 'he said "hi"']]);
  assert.deepEqual(C.parseDelimited('a,b\n1,"2,3"'), [['a', 'b'], ['1', '2,3']]);
  assert.equal(C.toCsv([['a', 'b,c'], ['"q"', '']]), 'a,"b,c"\r\n"""q""",');
});

test('the timetable model and the roster of each slot', () => {
  const rows = C.timetableRows();
  assert.equal(rows.length, 6);
  assert.equal(rows[0].label, '9:00am – 10:45am', 'Saturday mornings come first');
  assert.equal(rows[0].cells.SAT.id, 'SAT-1');
  assert.equal(rows[0].cells.MON, undefined);
  assert.equal(rows[3].cells.MON.id, 'MON-1');
  const roster = C.slotRoster([FAMILY], SCHEDULE);
  assert.equal(roster.get('MON-2').length, 1, 'the student who left is not on the roster');
  assert.equal(roster.get('TUE-3')[0].name, 'Tan Jia Hui');
  const st = C.studentRows([FAMILY], SCHEDULE);
  assert.equal(st.length, 3);
  assert.deepEqual(st[0].subjects.sort(), ['Math', 'Science']);
  assert.equal(st[0].monthly, 400);
});

test('reminders are not repeated inside the gap, and only invoices that were sent are chased', () => {
  const inv = { total: 100, paid: 0, sentAt: 1, dueDate: '2026-11-08', reminders: [{ day: '2026-11-10' }] };
  assert.ok(!C.canRemind(inv, '2026-11-12', 5));
  assert.ok(C.canRemind(inv, '2026-11-15', 5));
  assert.ok(C.canRemind({ reminders: [] }, '2026-11-15', 5));
  const list = [inv, { total: 100, paid: 0, dueDate: '2026-11-08' }, { total: 100, paid: 100, sentAt: 1 }, { total: 100, paid: 0, sentAt: 1, dueDate: '2026-12-08' }];
  assert.equal(C.stillOwing(list, '2026-11-12').length, 2);
  assert.equal(C.stillOwing(list, '2026-11-12', { overdueOnly: true }).length, 1);
});

test('settings are clamped to sensible values', () => {
  const s = C.normalizeSettings({ invoiceDay: 45, dueDays: -3, autopilot: 'yes', replyTo: 'nope', uen: ' t16ll2365e ' });
  assert.equal(s.invoiceDay, 28); assert.equal(s.dueDays, 0); assert.equal(s.autopilot, 'off');
  assert.equal(s.replyTo, 'admin@polymathlc.com.sg'); assert.equal(s.uen, 'T16LL2365E');
});

test('the office admins are the same accounts the rules tool installs', async () => {
  const rules = await import('./office-rules.mjs');
  assert.deepEqual(rules.OFFICE_ADMINS, C.OFFICE_ADMINS);
  assert.deepEqual(rules.OFFICE_COLLECTIONS.slice().sort(), Object.values(C.COLLECTIONS).slice().sort());
  assert.equal(rules.OFFICE_MAIL_PREFIX, C.MAIL_PREFIX);
});

/* ─── Custom invoices and the QR each invoice carries ─── */
const fixedRandom = seq => n => Array.from({ length: n }, (_, i) => seq[i % seq.length]);

test('a generic PayNow QR pays the centre with the reference and lets the parent type the amount', () => {
  const p = C.buildPayNow(0, 'PLC AB3CD', { editable: true });
  const r = C.readPayNow(p);
  assert.deepEqual([r.uen, r.editable, r.amount, r.reference, r.crcOk], ['T16LL2365E', true, 0, 'PLC AB3CD', true]);
  assert.ok(!p.includes('5406') && !/54\d\d\d/.test(p.slice(0, p.indexOf('5802'))), 'no amount tag at all');
  assert.ok(p.startsWith('000201010211'), 'a static QR (01 = 11)');
  // A suggested amount can still ride along on an editable QR.
  assert.equal(C.readPayNow(C.buildPayNow(50, 'X', { editable: true })).amount, 50);
  // The fixed-amount QR is unchanged, byte for byte.
  assert.ok(C.buildPayNow(220, 'PLC K7M2QX NOV26').startsWith('000201010212'));
  assert.equal(C.readPayNow(C.genericPayNow({})).reference, 'POLYMATH');
});

test('every invoice carries the QR it chose: amount filled in, generic, or none', () => {
  const inv = { total: 300, paid: 100, reference: 'PLC K7M2QX NOV26', status: 'sent' };
  assert.equal(C.invoiceQrMode(inv), 'exact', 'an invoice from before the choice keeps the exact QR');
  assert.equal(C.invoiceQrPayload(inv, {}), C.buildPayNow(200, inv.reference), 'what is still owed');
  assert.equal(C.invoiceQrPayload(Object.assign({}, inv, { qrMode: 'generic' }), {}), C.buildPayNow(0, inv.reference, { editable: true }));
  assert.equal(C.invoiceQrPayload(Object.assign({}, inv, { qrMode: 'none' }), {}), '');
  assert.equal(C.invoiceQrPayload(Object.assign({}, inv, { paid: 300 }), {}), '', 'nothing owed, nothing to scan');
  assert.equal(C.invoiceQrPayload(Object.assign({}, inv, { status: 'void' }), {}), '');
  assert.equal(C.invoiceQrMode({ qrMode: 'nonsense' }), 'exact');
});

test('a custom invoice: its own tag, number and reference, and the family code when it has one', () => {
  const tag = C.newCustomTag(fixedRandom([0, 26, 1, 27, 2]));
  assert.equal(tag.length, 5);
  assert.ok(/\d/.test(tag) && /[A-Z]/.test(tag));
  assert.ok(!C.isCode(tag), 'never mistaken for a 6-character family code');
  assert.equal(C.customInvoiceDocId(tag), 'custom_' + tag);
  assert.ok(C.isCustomInvoiceId('custom_' + tag) && !C.isCustomInvoiceId('fam_2026-11'));
  assert.equal(C.customInvoiceNumber('AB3CD', '2026-12-05'), 'PLC-2612-AB3CD');
  assert.equal(C.customInvoiceReference('AB3CD', ''), 'PLC AB3CD');
  assert.equal(C.customInvoiceReference('AB3CD', 'K7M2QX'), 'PLC K7M2QX AB3CD');
  const found = C.findCodes('OTHR PLC K7M2QX AB3CD', ['K7M2QX']);
  assert.deepEqual(found, [{ code: 'K7M2QX', period: '', periods: [] }], 'a payment is matched to the family, not pulled to a month');
  const taken = new Set([tag]);
  let call = 0;
  const stepping = n => Array.from({ length: n }, (_, i) => [0, 26, 1, 27, 2][i % 5] + (call++ >= n ? 3 : 0));
  assert.notEqual(C.newCustomTag(stepping, taken), tag, 'a taken tag is never reused');
});

test('a blank custom invoice is filled from a family, and stays editable', () => {
  const family = { id: 'f1', code: 'K7M2QX', parentName: 'Tan Mei Ling', email: 'tan@example.com', whatsapp: '6591110001', status: 'active', students: [{ id: 's1', name: 'Tan Jun Wei', status: 'active', classes: [] }] };
  const d = C.blankCustomInvoice({ tag: 'AB3CD', today: '2026-11-03', settings: { dueDays: 7 }, family });
  assert.deepEqual([d.id, d.custom, d.familyId, d.parentName, d.emails, d.whatsapp, d.number, d.reference, d.issueDate, d.dueDate, d.period, d.qrMode],
    ['custom_AB3CD', true, 'f1', 'Tan Mei Ling', 'tan@example.com', '+65 9111 0001', 'PLC-2611-AB3CD', 'PLC K7M2QX AB3CD', '2026-11-03', '2026-11-10', '2026-11', 'exact']);
  assert.equal(d.lines[0].studentName, 'Tan Jun Wei', 'an only child is filled in');
  const blank = C.blankCustomInvoice({ tag: 'AB3CD', today: '2026-11-03', settings: {} });
  assert.deepEqual([blank.familyId, blank.parentName, blank.reference], ['', '', 'PLC AB3CD']);
});

test('the invoice editor: every field checked, empty rows dropped, discounts allowed, the total never below zero', () => {
  const ok = C.invoiceFromDraft({
    parentName: '  Mdm   Goh ', emails: 'goh@example.com, GOH2@example.com', whatsapp: '9111 0009', number: 'PLC-HOL-001', reference: 'plc hol-001!',
    issueDate: '2026-11-03', dueDate: '2026-11-20', period: '2026-12', title: ' December camp ', note: 'See you!', qrMode: 'generic',
    lines: [{ studentName: 'Goh Jia En', desc: 'Camp', amount: '150' }, { desc: '', amount: '' }, { desc: 'Workbook', amount: '$25.50' }, { desc: 'Discount', amount: '-10' }]
  });
  assert.ok(ok.ok, ok.errors.join('; '));
  const f = ok.fields;
  assert.deepEqual([f.parentName, f.emails, f.whatsapp, f.reference, f.period, f.title, f.qrMode, f.total, f.subtotal, f.students],
    ['Mdm Goh', ['goh@example.com', 'goh2@example.com'], '6591110009', 'PLC HOL 001', '2026-12', 'December camp', 'generic', 165.5, 175.5, ['Goh Jia En']]);
  assert.equal(f.lines.length, 3, 'the empty row is dropped');
  const bad = C.invoiceFromDraft({ parentName: '', emails: 'not-an-email', whatsapp: '12', number: '', issueDate: '2026-11-10', dueDate: '2026-11-01', qrMode: 'exact', reference: '', lines: [{ desc: '', amount: 'abc' }] });
  assert.ok(!bad.ok);
  const all = bad.errors.join(' | ');
  ['parent', 'email', 'WhatsApp', 'number', 'due date is before', 'reference', 'not a number'].forEach(w => assert.ok(all.includes(w), 'explains: ' + w + ' — ' + all));
  assert.ok(!C.invoiceFromDraft({ parentName: 'A', number: 'N', reference: 'R', issueDate: '2026-11-01', dueDate: '2026-11-02', lines: [{ desc: 'Refund', amount: -5 }] }).ok, 'a total of $0 or less is refused');
  const noQr = C.invoiceFromDraft({ parentName: 'A', number: 'N-1', reference: '', issueDate: '2026-11-01', dueDate: '2026-11-02', qrMode: 'none', lines: [{ desc: 'Cash lesson', amount: 40 }] });
  assert.ok(noQr.ok, 'no QR needs no reference');
  assert.equal(noQr.fields.reference, 'N 1');
});

test('editing an invoice keeps the money received and moves its state with the new total', () => {
  const inv = { id: 'f1_2026-11', total: 300, paid: 300, status: 'paid', sends: [{ via: 'email' }], payments: [{ amount: 300 }] };
  const more = C.applyInvoiceEdit(inv, { total: 350, lines: [{ desc: 'x', amount: 350 }] });
  assert.deepEqual([more.paid, more.status, C.invoiceOutstanding(more)], [300, 'part', 50]);
  const voided = C.applyInvoiceEdit(Object.assign({}, inv, { status: 'void' }), { total: 10 });
  assert.equal(voided.status, 'void');
  const d = C.draftFromInvoice({ id: 'x', parentName: 'P', emails: ['a@b.co', 'c@d.co'], whatsapp: '6591110001', lines: [{ desc: 'L', amount: 1 }], qrMode: 'none' });
  assert.deepEqual([d.emails, d.whatsapp, d.qrMode, d.custom], ['a@b.co, c@d.co', '+65 9111 0001', 'none', false]);
});

test('custom invoices in words: the email, the reminder, WhatsApp, the parent\'s link and the receipt', () => {
  const inv = {
    id: 'custom_AB3CD', custom: true, title: 'December holiday programme', number: 'PLC-2611-AB3CD', reference: 'PLC AB3CD', period: '2026-11',
    parentName: 'Mdm Goh', students: ['Goh Jia En'], lines: [{ studentName: 'Goh Jia En', desc: 'Camp', amount: 150 }], total: 150, paid: 0,
    issueDate: '2026-11-03', dueDate: '2026-11-10', status: 'sent', qrMode: 'generic', note: 'Camp runs 1–5 Dec.'
  };
  const mail = C.invoiceEmail(inv, {}, { payUrl: 'https://polymathlc.com.sg/pay/?i=T', qrCid: 'paynowqr' });
  assert.equal(mail.subject, 'Polymath invoice — December holiday programme ($150.00)');
  assert.ok(mail.html.includes('<b>December holiday programme</b>') && mail.html.includes('type the amount') && mail.html.includes('Camp runs 1–5 Dec.'));
  assert.ok(mail.text.includes('please type the amount yourself') && !mail.text.includes('tuition fees for'));
  const none = C.invoiceEmail(Object.assign({}, inv, { qrMode: 'none' }), {}, { payUrl: 'https://polymathlc.com.sg/pay/?i=T' });
  assert.ok(!none.html.includes('Scan to pay') && none.html.includes('Amount to pay') && none.text.includes('please quote PLC-2611-AB3CD'));
  const rem = C.reminderEmail(inv, {}, { level: 1 });
  assert.match(rem.subject, /^Reminder: December holiday programme \(\$150\.00 outstanding\)$/);
  assert.ok(rem.html.includes('the invoice for <b>December holiday programme</b>'));
  const wa = C.whatsappInvoiceText(inv, {}, 'https://polymathlc.com.sg/pay/?i=T');
  assert.ok(wa.includes('*December holiday programme: $150.00*') && wa.includes('type the amount') && wa.includes('Camp runs'));
  const waNone = C.whatsappInvoiceText(Object.assign({}, inv, { qrMode: 'none' }), {}, 'https://polymathlc.com.sg/pay/?i=T');
  assert.ok(!waNone.includes('Save the QR') && waNone.includes('The invoice online'));
  const link = C.publicInvoiceDoc(inv, {});
  assert.deepEqual([link.title, link.custom, link.qrMode, link.note], ['December holiday programme', true, 'generic', 'Camp runs 1–5 Dec.']);
  const monthly = C.publicInvoiceDoc({ id: 'f_2026-11', period: '2026-11', lines: [], total: 1, paid: 0 }, { payNote: 'Thanks' });
  assert.deepEqual([monthly.title, monthly.custom, monthly.qrMode, monthly.note], ['', false, 'exact', 'Thanks'], 'a monthly link looks as before');
  const receipt = C.receiptEmail({ parentName: 'Mdm Goh' }, { amount: 150, date: '2026-11-04' }, [{ period: '2026-11', amount: 150, left: 0, title: 'December holiday programme' }], {});
  assert.ok(receipt.html.includes('December holiday programme') && !receipt.text.includes('November 2026 fees'));
  // A monthly invoice's words: November 2026 also pays December (a combined month).
  const m = C.invoiceEmail({ number: 'PLC-2611-K7M2QX', reference: 'PLC K7M2QX NOV26', period: '2026-11', parentName: 'Tan', students: ['Jun'], lines: [], total: 220, paid: 0, dueDate: '2026-11-10' }, {}, {});
  assert.equal(m.subject, 'Polymath tuition fees — November – December 2026 ($220.00)');
  assert.ok(m.html.includes('Jun\'s tuition fees for <b>November – December 2026</b>'));
  const plain = C.invoiceEmail({ number: 'PLC-2610-K7M2QX', reference: 'PLC K7M2QX OCT26', period: '2026-10', parentName: 'Tan', students: ['Jun'], lines: [], total: 220, paid: 0, dueDate: '2026-10-10' }, {}, {});
  assert.equal(plain.subject, 'Polymath tuition fees — October 2026 ($220.00)', 'any other month is exactly as before');
});

/* ─────────── 9. Family records ─────────── */
const REC_SCHEDULE = {
  monthlyFee: 220, monthlyFeeOnline: 180, masterMonthlyFee: 320,
  slots: {
    'TUE-3': { level: 'P6', subject: 'Math', mode: 'Physical', status: 'open', type: 'regular' },
    'WED-1': { level: 'P4', subject: 'Math', mode: 'Online', status: 'open', type: 'regular' },
    'FRI-2': { level: 'P5', subject: 'Math', mode: 'Both', status: 'open', type: 'regular' },
    'SAT-1': { level: 'P5', subject: 'Science', mode: 'Both', status: 'open', type: 'regular' },
    'SAT-2': { level: 'P6', subject: 'Science', mode: 'Physical', status: 'full', type: 'master' }
  }
};

test('older records need no migration: new fields default, lesson type is read from the classes', () => {
  const old = C.normalizeFamily({ id: 'f1', parentName: 'Tan', email: ' Tan@Example.com ', students: [
    { id: 's1', name: 'Jun', classes: [{ slotId: 'FRI-2', mode: 'Online' }, { slotId: 'SAT-1', mode: 'Online' }] },
    { id: 's2', name: 'Mei', classes: [{ slotId: 'SAT-2', mode: 'Physical' }, { slotId: 'FRI-2', mode: 'Physical' }] },
    { id: 's3', name: 'Kai', classes: [{ slotId: 'FRI-2', mode: 'Physical' }, { slotId: 'SAT-1', mode: 'Online' }] },
    { id: 's4', name: 'New', classes: [] }
  ] });
  assert.equal(old.email, 'tan@example.com');
  assert.deepEqual(old.paidMonths, []);
  assert.deepEqual(old.screenshots, []);
  assert.ok(old.students.every(s => !('lessonType' in s)), 'no type of lesson is kept on a child (v1.9.0)');
  assert.deepEqual(old.students.map(s => C.studentLessonType(s, REC_SCHEDULE)), ['online', 'master', 'physical', '']);
  const chosen = C.normalizeStudent({ name: 'X', lessonType: 'master', classes: [{ slotId: 'FRI-2', mode: 'Online' }] });
  assert.equal(C.studentLessonType(chosen, REC_SCHEDULE), 'online', 'an older stored choice is dropped: the classes say');
  assert.deepEqual(C.studentLessonTypes(old.students[2], REC_SCHEDULE), ['online', 'physical'], 'a child can mix them');
  assert.equal(C.normalizeStudent({ startDate: '3 Nov 2026' }).startDate, '2026-11-03', 'a typed start date is read');
  assert.deepEqual(C.LESSON_TYPES.map(t => t.label), ['Online regular', 'Physical regular', 'Masterclass']);
  assert.equal(C.familyStatusLabel('inactive'), 'Withdrawn', 'the older "Not active" reads as Withdrawn');
  assert.equal(C.familyStatusLabel('active'), 'Active');
});

test('slots: the picker lists the schedule, marks what suits the child, and ticks more than one', () => {
  const groups = C.slotPickerGroups(REC_SCHEDULE, { selected: ['FRI-2'], level: 'P5', lessonType: 'online', roster: new Map([['FRI-2', [1, 2, 3]]]) });
  assert.deepEqual(groups.map(g => g.code), ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']);
  const opt = id => groups.flatMap(g => g.options).find(o => o.id === id);
  assert.equal(opt('FRI-2').chosen, true);
  assert.equal(opt('FRI-2').count, 3);
  assert.equal(opt('FRI-2').levelMatch, true);
  assert.equal(opt('TUE-3').fits, false, 'physical-only does not suit online');
  assert.equal(opt('WED-1').fits, true);
  assert.equal(opt('SAT-2').fits, false, 'a Master Class does not suit online regular');
  assert.equal(opt('MON-1').has, false);
  assert.equal(opt('MON-1').disabled, true, 'an empty slot cannot be ticked');
  // Ticking Math AND Science: two classes, in the lesson type's mode.
  let kid = C.normalizeStudent({ id: 's', name: 'Jun', level: 'P5', lessonType: 'online', classes: [] });
  kid = C.toggleStudentSlot(kid, 'FRI-2', REC_SCHEDULE);
  kid = C.toggleStudentSlot(kid, 'SAT-1', REC_SCHEDULE);
  assert.deepEqual(kid.classes.map(c => c.slotId + ':' + c.mode), ['FRI-2:Physical', 'SAT-1:Physical'], 'ticked in the first mode the slot runs; changed per class after');
  assert.equal(C.toggleStudentSlot(kid, 'SAT-2', REC_SCHEDULE).classes[2].mode, 'Master', 'a Master Class slot is ticked as a Master class');
  assert.deepEqual(C.studentSlotIds(kid), ['FRI-2', 'SAT-1']);
  kid = C.toggleStudentSlot(kid, 'FRI-2', REC_SCHEDULE);
  assert.deepEqual(C.studentSlotIds(kid), ['SAT-1'], 'ticking again takes it off');
  assert.deepEqual(C.studentSlotIds(C.toggleStudentSlot(kid, 'MON-1', REC_SCHEDULE)), ['SAT-1'], 'a slot with no class is not added');
  // A blank row from "Add a class" is filled rather than left behind.
  const withBlank = C.toggleStudentSlot({ name: 'A', lessonType: 'physical', classes: [{ slotId: '', mode: 'Online', rate: '200' }] }, 'TUE-3', REC_SCHEDULE);
  assert.deepEqual(withBlank.classes, [{ slotId: 'TUE-3', mode: 'Physical', rate: '200', custom: false, label: '' }]);
  // The original is never changed.
  const before = JSON.stringify(kid);
  C.toggleStudentSlot(kid, 'WED-1', REC_SCHEDULE);
  assert.equal(JSON.stringify(kid), before);
  assert.equal(C.slotChoiceLabel(REC_SCHEDULE, 'SAT-2'), 'Sat 11:00am · Master Class · P6 Science');
});

test('each class is physical, online or a Master class; a child can mix them (v1.9.0)', () => {
  const S = REC_SCHEDULE;
  assert.deepEqual(C.CLASS_MODES, ['Physical', 'Online', 'Master']);
  assert.deepEqual(C.slotClassModes(C.scheduleSlot(S, 'FRI-2')), ['Physical', 'Online', 'Master']);
  assert.deepEqual(C.slotClassModes(C.scheduleSlot(S, 'TUE-3')), ['Physical', 'Master']);
  assert.deepEqual(C.slotClassModes(C.scheduleSlot(S, 'SAT-2')), ['Master'], 'a Master Class slot');
  assert.equal(C.classMode({ slotId: 'SAT-2', mode: 'Physical' }, S), 'Master', 'older records: a Master Class slot reads as Master class');
  assert.equal(C.classMode({ slotId: 'FRI-2', mode: 'Online' }, S), 'Online');
  assert.equal(C.classMode({ slotId: 'FRI-2', mode: 'Weird' }, S), 'Physical');
  assert.equal(C.normalizeStudent({ classes: [{ slotId: 'FRI-2', mode: 'Master' }] }).classes[0].mode, 'Master', 'kept');
  // Fees: a regular slot taken as a Master class costs the Master Class fee.
  assert.deepEqual(['Physical', 'Online', 'Master'].map(m => C.monthlyFeeFor(C.scheduleSlot(S, 'FRI-2'), m, S)), [220, 180, 320]);
  const lines = C.buildInvoiceLines({ id: 'f', status: 'active', students: [{ id: 'k', name: 'Kai', status: 'active', classes: [{ slotId: 'FRI-2', mode: 'Online' }, { slotId: 'SAT-1', mode: 'Master' }, { slotId: 'SAT-2', mode: 'Physical' }] }] }, S).lines;
  assert.deepEqual(lines.map(l => l.amount + ' ' + l.detail), ['180 Fri 5:00pm · Online', '320 Sat 9:00am · Master class', '320 Sat 11:00am · Master class']);
  // One child, three kinds of class: counted in each, filtered by each.
  const kid = { id: 'k', name: 'Kai', status: 'active', classes: [{ slotId: 'FRI-2', mode: 'Online' }, { slotId: 'TUE-3', mode: 'Physical' }, { slotId: 'SAT-1', mode: 'Master' }] };
  assert.deepEqual(C.studentLessonTypes(kid, S), ['online', 'physical', 'master']);
  for (const m of ['Online', 'Physical', 'Master']) assert.ok(C.studentMatchesFilters(kid, { mode: m }, S), m);
  assert.ok(C.studentMatchesFilters(kid, { lessonType: 'master' }, S));
  const st = C.familyStats([{ id: 'f', status: 'active', students: [kid] }], { schedule: S, period: '2026-11' });
  assert.deepEqual(['online', 'physical', 'master'].map(k => st.categories[k].students + ':' + st.categories[k].fees), ['1:180', '1:220', '1:320']);
  // All of a child's classes into one option at once, where the slot allows.
  const all = C.applyLessonType({ name: 'J', lessonType: 'online', classes: [{ slotId: 'FRI-2', mode: 'Online' }, { slotId: 'WED-1', mode: 'Online' }, { custom: true, label: '1-to-1', mode: 'Online' }] }, 'master', S);
  assert.deepEqual(all.classes.map(c => c.mode), ['Master', 'Master', 'Master']);
  assert.ok(!('lessonType' in all), 'nothing is stored on the child');
  assert.deepEqual(C.lessonTypeIssues(all, S), []);
  assert.equal(C.modeForLessonType(C.scheduleSlot(S, 'SAT-2'), 'online'), 'Master');
  assert.equal(C.modeForLessonType(C.scheduleSlot(S, 'TUE-3'), 'online'), 'Physical', 'a slot that only runs physical stays physical');
  assert.equal(C.classModeLabel('Master'), '⭐ Master class');
});

test('the email is the account ID: one email, one family', () => {
  const fams = [
    { id: 'a', parentName: 'Tan', email: 'tan@example.com', students: [{ name: 'Jun' }] },
    { id: 'b', parentName: 'Lim', email: 'lim@example.com', email2: 'TAN@example.com', students: [{ name: 'Kai' }] },
    { id: 'c', parentName: 'Wong', email: '', students: [{ name: 'Mei' }] }
  ];
  assert.equal(C.emailOwner(fams, ' TAN@example.com ', 'z').id, 'a');
  assert.equal(C.emailOwner(fams, 'tan@example.com', 'a').id, 'b', 'its own family is skipped, the second email counts');
  assert.equal(C.emailOwner(fams, 'nobody@example.com'), null);
  assert.equal(C.emailOwner(fams, 'not an email'), null);
  const shared = C.sharedEmails(fams);
  assert.deepEqual([...shared.keys()], ['tan@example.com']);
  assert.deepEqual(shared.get('tan@example.com').map(f => f.id), ['a', 'b']);
  const dup = C.familyRecordProblems({ id: '', parentName: 'Tan again', email: 'tan@example.com', students: [{ name: 'Ah Boy' }] }, fams);
  assert.equal(dup[0].level, 'block');
  assert.equal(dup[0].familyId, 'a');
  assert.match(dup[0].text, /already the account email of Tan/);
  const none = C.familyRecordProblems({ parentName: 'X', students: [] }, fams);
  assert.deepEqual(none.map(p => p.level + ':' + p.field), ['warn:email', 'warn:whatsapp', 'warn:students']);
  assert.deepEqual(C.familyRecordProblems({ parentName: '', email: 'bad' }, []).filter(p => p.level === 'block').map(p => p.field), ['parentName', 'email']);
  const twins = C.familyRecordProblems({ parentName: 'P', email: 'p@example.com', whatsapp: '91234567', students: [{ name: 'Ann' }, { name: 'ann ' }] }, []);
  assert.deepEqual(twins.map(p => p.text), ['Two children have the same name.']);
  assert.deepEqual(C.familyRecordProblems({ parentName: 'P', email: 'p@example.com', whatsapp: '91234567', students: [{ name: 'Ann' }] }, fams), [], 'a clean record has no problems');
});

test('payment record: months paid, last payment and last screenshot', () => {
  const fam = { id: 'f', parentName: 'Tan', students: [{ name: 'Jun' }],
    paidMonths: [{ period: '2026-07', date: '2026-07-04', amount: 220 }, '2026-06', { period: 'bad' }, { period: '2026-07', date: '2026-07-05', amount: 220 }],
    screenshots: [{ date: '2026-11-02', period: '2026-11' }, '2026-10-03', { date: 'nope' }, { date: '2026-11-02', period: '2026-11', at: 5, note: 'second' }] };
  const n = C.normalizeFamily(fam);
  assert.deepEqual(n.paidMonths.map(p => p.period + '@' + p.date), ['2026-06@', '2026-07@2026-07-05'], 'one entry per month, last wins');
  assert.deepEqual(n.screenshots.map(x => x.date + (x.note ? ':' + x.note : '')), ['2026-11-02:second', '2026-11-02', '2026-10-03']);
  const invoices = [
    { id: 'f_2026-08', familyId: 'f', period: '2026-08', total: 220, paid: 220, sentAt: 1, payments: [{ paymentId: 'p1', amount: 220, date: '2026-08-06', how: 'reference', at: 1 }] },
    { id: 'f_2026-09', familyId: 'f', period: '2026-09', total: 220, paid: 220, sentAt: 1, payments: [{ paymentId: 'p2', amount: 120, date: '2026-09-20', how: 'reference', at: 2 }] },
    { id: 'f_2026-10', familyId: 'f', period: '2026-10', total: 220, paid: 100, sentAt: 1, dueDate: '2026-10-08', payments: [{ paymentId: 'p2', amount: 100, date: '2026-09-20', how: 'reference', at: 2 }] },
    { id: 'f_2026-11', familyId: 'f', period: '2026-11', total: 220, paid: 0, sentAt: 1, dueDate: '2026-11-20' },
    { id: 'custom_ABCDE', familyId: 'f', period: '2026-11', custom: true, total: 150, paid: 150, payments: [{ paymentId: 'direct-9', amount: 150, date: '2026-11-04', how: 'manual', at: 9 }] },
    { id: 'g_2026-11', familyId: 'g', period: '2026-11', total: 220, paid: 220 },
    { id: 'f_2026-05', familyId: 'f', period: '2026-05', total: 220, paid: 0, status: 'void' }
  ];
  const payments = [{ id: 'p2', familyId: 'f', date: '2026-09-20', amount: 220 }, { id: 'p3', familyId: 'f', date: '2026-09-30', amount: 50, how: 'manual' }, { id: 'p0', familyId: 'f', date: '2026-08-30', amount: 70, how: 'manual' }, { id: 'px', familyId: 'g', date: '2026-11-11', amount: 5 }];
  const rec = C.familyPaymentRecord(fam, invoices, payments, { today: '2026-11-12', months: 6, until: '2026-11' });
  assert.deepEqual(rec.paidPeriods, ['2026-09'], 'nothing before September 2026, and a custom invoice never pays a month');
  assert.equal(rec.paidText, 'Sep 2026');
  assert.equal(rec.thisMonthPaid, false);
  assert.deepEqual(rec.months.map(m => m.label + ':' + m.key), ['Sep:paid', 'Oct:overdue', 'Nov:waiting'], 'the record starts at Sep 2026');
  const full = C.familyPaymentRecord(fam, invoices, payments, { today: '2026-11-12' });
  assert.equal(full.months[0].period, '2026-09');
  assert.equal(full.months.at(-1).period, '2027-12', 'the record runs to December 2027');
  assert.equal(full.months.length, 16);
  assert.deepEqual(C.monthsAround(full.months, '2026-11', 2, 1).map(m => m.period), ['2026-09', '2026-10', '2026-11', '2026-12']);
  assert.equal(C.familyPaymentRecord(fam, [], [], { today: '2028-02-10' }).months.at(-1).period, '2028-02', 'it keeps going past 2027');
  assert.ok(!rec.payments.some(p => p.paymentId === 'p0'), 'a payment before September 2026 is not listed');
  assert.equal(rec.months.at(-1).current, true);
  assert.equal(rec.months.find(m => m.period === '2026-10').outstanding, 120);
  assert.equal(rec.lastPayment.date, '2026-11-04', 'the custom invoice payment is still the last payment');
  assert.equal(rec.lastPayment.amount, 150);
  const p2 = rec.payments.find(p => p.paymentId === 'p2');
  assert.equal(p2.amount, 220, 'one payment over two invoices is one payment');
  assert.deepEqual(p2.periods.sort(), ['2026-09', '2026-10']);
  assert.ok(rec.payments.some(p => p.paymentId === 'p3' && p.source === 'payment'), 'a payment kept as credit still counts');
  assert.ok(!rec.payments.some(p => p.paymentId === 'px'), 'another family\'s payment never counts');
  assert.equal(rec.lastScreenshot.date, '2026-11-02');
  assert.equal(rec.screenshotDaysAgo, 10);
  assert.equal(rec.paymentDaysAgo, 8);
  // Paid ahead: the window stretches to a later month.
  const ahead = C.familyPaymentRecord(Object.assign({}, fam, { paidMonths: ['2027-01'] }), [], [], { today: '2026-11-12', months: 2, until: '2026-11' });
  assert.deepEqual(ahead.months.map(m => m.period), ['2026-10', '2026-11', '2026-12', '2027-01']);
  assert.equal(ahead.paidText, 'Jan 2027');
  // An unpaid invoice month marked by hand counts as paid.
  const handOver = C.familyPaymentRecord(Object.assign({}, fam, { paidMonths: ['2026-11'] }), invoices, [], { today: '2026-11-12', months: 1 });
  assert.equal(handOver.months[0].key, 'hand');
  assert.equal(handOver.thisMonthPaid, true);
  // An empty record.
  const empty = C.familyPaymentRecord({ id: 'z' }, invoices, payments, { today: '2026-11-12', until: '2026-11' });
  assert.deepEqual(empty.months.map(m => m.period), ['2026-09', '2026-10', '2026-11']);
  assert.ok(empty.months.every(m => m.key === 'none'));
  assert.equal(empty.lastPayment, null);
  assert.equal(empty.lastScreenshot, null);
  assert.equal(empty.paidText, '');
});

test('marking months by hand and logging screenshots', () => {
  let f = { id: 'f', paidMonths: [] };
  f = C.togglePaidMonth(f, '2026-10', { date: '2026-11-01', by: 'admin@polymathlc.com.sg' });
  f = C.togglePaidMonth(f, '2026-09');
  assert.deepEqual(f.paidMonths.map(p => p.period), ['2026-09', '2026-10']);
  assert.equal(f.paidMonths[1].date, '2026-11-01');
  f = C.togglePaidMonth(f, '2026-10');
  assert.deepEqual(f.paidMonths.map(p => p.period), ['2026-09'], 'a second tap takes it off');
  assert.deepEqual(C.togglePaidMonth(f, 'bad').paidMonths.map(p => p.period), ['2026-09']);
  const shot = C.newScreenshot({ now: new Date('2026-11-12T20:00:00Z'), by: 'x', at: 7 });
  assert.deepEqual(shot, { date: '2026-11-13', period: '2026-11', note: '', by: 'x', at: 7 }, 'the Singapore day, not the UTC one');
  assert.equal(C.newScreenshot({ date: '2026-10-31', period: '2026-11' }).period, '2026-11');
  const many = C.normalizeScreenshots(Array.from({ length: 200 }, (_, i) => C.addDays('2026-01-01', i)));
  assert.equal(many.length, C.SCREENSHOT_LIMIT);
  assert.equal(many[0].date, C.addDays('2026-01-01', 199), 'newest first');
  assert.equal(C.monthsText(['2027-01', '2026-11', '2026-12', '2026-11', 'x']), 'Nov, Dec 2026 · Jan 2027');
  assert.deepEqual([0, 1, 5, 20].map(d => C.daysAgoText(d, '2026-10-01')), ['today', 'yesterday', '5 days ago', '1 Oct 2026']);
});

test('the records table and its CSV: one row per child, every field Zhi Kai listed', () => {
  const fams = [
    { id: 'a', code: 'K7M2QX', status: 'active', parentName: 'Lim Wei Ming', email: 'lim@example.com', whatsapp: '91110004', signUpDate: '2026-01-05', notes: 'Prefers WhatsApp',
      paidMonths: ['2026-11'], screenshots: ['2026-11-03'],
      students: [
        { id: 's1', name: 'Lim Kai', level: 'P6', school: 'Nanyang Primary', startDate: '2026-02-01', lessonType: 'physical', classes: [{ slotId: 'TUE-3', mode: 'Physical' }, { slotId: 'SAT-2', mode: 'Physical' }], notes: 'Weak in fractions' },
        { id: 's2', name: 'Lim Xin', level: 'P4', school: 'Rosyth', classes: [{ slotId: 'WED-1', mode: 'Online' }] },
        { id: 's3', name: 'Gone', status: 'left', classes: [] }
      ] },
    { id: 'b', code: 'ABCDEF', status: 'inactive', parentName: 'Chen', email: '', students: [] }
  ];
  const rows = C.familyRecordRows(fams, { schedule: REC_SCHEDULE, invoices: [], payments: [], today: '2026-11-12' });
  assert.deepEqual(rows.map(r => r.studentName), ['Lim Kai', 'Lim Xin', ''], 'a child who left is not listed; a family with no child still is');
  const kai = rows[0];
  assert.equal(kai.statusLabel, 'Active');
  assert.equal(kai.since, '2026-02-01');
  assert.equal(rows[1].since, '2026-01-05', 'no start date: the family\'s sign-up date');
  assert.deepEqual(kai.lessonTypes, ['physical', 'master'], 'read from the classes: a regular class and a Master Class');
  assert.deepEqual(kai.slots.map(s => s.modeLabel), ['Physical', 'Master class']);
  assert.deepEqual(rows[1].lessonTypes, ['online']);
  assert.deepEqual(kai.slots.map(s => s.id), ['TUE-3', 'SAT-2']);
  assert.equal(kai.notes, 'Prefers WhatsApp · Weak in fractions');
  assert.equal(kai.paidText, 'Nov 2026');
  assert.equal(rows[2].statusLabel, 'Withdrawn');
  const csv = C.familyRecordCsv(rows);
  const lines = csv.split(/\r?\n/);
  assert.equal(lines[0], C.FAMILY_RECORD_HEADERS.join(','));
  assert.ok(!C.FAMILY_RECORD_HEADERS.includes('Type of lesson'), 'no type of lesson per child any more');
  for (const h of ['Status', 'Email (account ID)', 'Student name', 'Parent name', 'WhatsApp', 'Primary school', 'With us since', 'Slots (physical / online / master class)', 'Months paid', 'Last payment', 'Last screenshot', 'Notes'])
    assert.ok(C.FAMILY_RECORD_HEADERS.includes(h), h);
  assert.ok(lines[1].includes('Nanyang Primary') && lines[1].includes('Tue 7:00pm · P6 Math (Physical); Sat 11:00am · Master Class · P6 Science (Master class)'));
  assert.ok(lines[1].includes('2026-11-03') && lines[1].includes('PLC K7M2QX'));
  const all = C.familyRecordRows(fams, { schedule: REC_SCHEDULE, includeLeft: true, today: '2026-11-12' });
  assert.ok(all.some(r => r.studentName === 'Gone'));
});

test('hardcopy, payment type (monthly / package) and withdrawal', () => {
  const base = { id: 'f', parentName: 'Tan', email: 't@example.com', whatsapp: '91234567', status: 'active', students: [{ id: 's', name: 'Jun', status: 'active', classes: [{ slotId: 'FRI-2', mode: 'Physical' }] }] };
  const n = C.normalizeFamily(base);
  assert.deepEqual([n.hardcopy, n.paymentType, n.packageStart, n.packageEnd, n.withdrawn, n.lastMonth], [false, 'monthly', '', '', false, '']);
  assert.equal(C.normalizeFamily({ paymentType: 'weird' }).paymentType, 'monthly');
  assert.equal(C.normalizeFamily({ withdrawn: 'yes', lastMonth: '2026-12-15' }).lastMonth, '2026-12');
  // Each "yes" needs its detail.
  const texts = f => C.familyRecordProblems(Object.assign({}, base, f), []).filter(p => p.level === 'block').map(p => p.field);
  assert.deepEqual(texts({ hardcopy: true }), ['address']);
  assert.deepEqual(texts({ hardcopy: true, address: '1 Clementi Rd' }), []);
  assert.deepEqual(texts({ paymentType: 'package', packageStart: '2026-09-01' }), ['package']);
  assert.deepEqual(texts({ paymentType: 'package', packageStart: '2026-12-01', packageEnd: '2026-09-01' }), ['package']);
  assert.deepEqual(texts({ paymentType: 'package', packageStart: '2026-09-01', packageEnd: '2026-12-31' }), []);
  assert.deepEqual(texts({ withdrawn: true }), [], 'no last month: a warning, not a block (not billed from now)');
  assert.deepEqual(texts({ withdrawn: true, lastMonth: '2026-12' }), []);
  // Billing: a package's months and the months after withdrawal are not invoiced.
  const pkg = Object.assign({}, base, { paymentType: 'package', packageStart: '2026-09-15', packageEnd: '2026-12-10' });
  assert.deepEqual(['2026-08', '2026-09', '2026-12', '2027-01'].map(p => C.familyIsBillable(pkg, p)), [true, false, false, true]);
  const gone = Object.assign({}, base, { withdrawn: true, lastMonth: '2026-11' });
  assert.deepEqual(['2026-11', '2026-12'].map(p => C.familyIsBillable(gone, p)), [true, false]);
  // Without a month it means this month, so the test must not depend on today's date.
  assert.equal(C.familyIsBillable(Object.assign({}, gone, { lastMonth: '2099-12' })), true, 'without a month: as before');
  assert.equal([base].filter(C.familyIsBillable).length, 1, 'still works as a plain filter');
  // The record shows them.
  const rec = C.familyPaymentRecord(Object.assign({}, pkg, { withdrawn: true, lastMonth: '2026-10' }), [], [], { today: '2026-11-12', until: '2026-11' });
  assert.deepEqual(rec.months.map(m => m.label + ':' + m.key), ['Sep:package', 'Oct:package', 'Nov:package']);
  const rec2 = C.familyPaymentRecord(gone, [], [], { today: '2027-01-05', until: '2027-01' });
  assert.deepEqual(rec2.months.map(m => m.label + ':' + m.key), ['Sep:none', 'Oct:none', 'Nov:none', 'Dec:gone', 'Jan:gone']);
  assert.equal(C.packageText(pkg), 'Package 15 Sep 2026 – 10 Dec 2026');
  assert.equal(C.withdrawalText(gone), 'Withdrawn · last month November 2026');
  // Table and CSV.
  const rows = C.familyRecordRows([Object.assign({}, pkg, { hardcopy: true, address: '1 Clementi Rd', withdrawn: true, lastMonth: '2026-12' })], { schedule: {}, today: '2026-11-12' });
  assert.equal(rows[0].paymentTypeLabel, 'Package');
  const csv = C.familyRecordCsv(rows).split(/\r?\n/);
  for (const h of ['Hardcopy subscription', 'Postal address', 'Payment type', 'Package start', 'Package end', 'Withdrawal', 'Last month with us']) assert.ok(csv[0].includes(h), h);
  assert.ok(csv[1].includes('Package,2026-09-15,2026-12-10') && csv[1].includes('Yes,1 Clementi Rd,Yes,December 2026'));
});

/* ---- Families: sort by level and filters (v1.5.0) ---- */
const SF_FAMS = [
  { id: 'a', parentName: 'Ang', email: 'a@x.com', status: 'active', signUpDate: '2026-03-01', paymentType: 'package', packageStart: '2026-09-01', packageEnd: '2027-08-31',
    students: [{ id: 'a1', name: 'Zoe', level: 'P6', school: 'Nan Hua Primary', status: 'active', classes: [{ slotId: 'TUE-3', mode: 'Physical' }, { slotId: 'SAT-2', mode: 'Physical' }] }] },
  { id: 'b', parentName: 'Bala', email: 'b@x.com', status: 'active', signUpDate: '2026-09-15', hardcopy: true, address: '1 Clementi Rd', paidMonths: ['2026-11'],
    students: [
      { id: 'b1', name: 'Ben', level: 'P4', school: 'Rosyth School', status: 'active', classes: [{ slotId: 'WED-1', mode: 'Online' }] },
      { id: 'b2', name: 'Bea', level: 'P6', school: 'Rosyth School', status: 'active', classes: [{ slotId: 'TUE-3', mode: 'Physical' }] }] },
  { id: 'c', parentName: 'Chua', email: 'c@x.com', status: 'active', signUpDate: '2026-06-01', withdrawn: true, lastMonth: '2026-12',
    students: [{ id: 'c1', name: 'Cal', level: 'P5', school: 'nan hua primary', status: 'active', classes: [{ slotId: 'FRI-2', mode: 'Online' }, { slotId: 'SAT-1', mode: 'Physical' }] },
      { id: 'c2', name: 'Old', level: 'P3', status: 'left', classes: [] }] },
  { id: 'd', parentName: 'Dee', email: 'd@x.com', status: 'active', students: [] }
];
const ids = list => list.map(f => f.id).join('');

test('families sort by level: youngest child first, mixed levels and no level handled', () => {
  assert.equal(C.FAMILY_SORTS[0].key, 'level', 'level is the default sort');
  assert.deepEqual(C.LEVELS.map(C.levelRank), [0, 1, 2, 3, 4]);
  assert.equal(C.levelRank('Primary 5'), 2);
  assert.equal(C.levelRank(''), C.LEVELS.length);
  // Bala has P4 and P6: P4 ascending, P6 descending. A child who left does not count (Chua's P3).
  assert.equal(C.familyLevelRank(SF_FAMS[1]), 1);
  assert.equal(C.familyLevelRank(SF_FAMS[1], true), 3);
  assert.equal(C.familyLevelRank(SF_FAMS[2]), 2);
  assert.deepEqual(C.familyLevels(SF_FAMS[1]), ['P4', 'P6']);
  assert.equal(ids(C.sortFamilies(SF_FAMS, 'level')), 'bcad', 'P4 family, P5, P6, then no level');
  assert.equal(ids(C.sortFamilies(SF_FAMS, 'level-desc')), 'abcd', 'P6 (by the older child, parent A–Z), P5, no level last');
  assert.equal(ids(C.sortFamilies(SF_FAMS, 'parent')), 'abcd');
  assert.equal(ids(C.sortFamilies(SF_FAMS, 'student')), 'bcad', 'Bea, Cal, Zoe, no child last');
  assert.equal(ids(C.sortFamilies(SF_FAMS, 'school')), 'acbd', 'Nan Hua (Ang, Chua), Rosyth, none last');
  assert.equal(ids(C.sortFamilies(SF_FAMS, 'newest')), 'bcad');
  assert.equal(ids(C.sortFamilies(SF_FAMS, 'oldest')), 'acbd');
  assert.equal(ids(C.sortFamilies(SF_FAMS, 'nonsense')), 'bcad', 'unknown sort: by level');
  assert.equal(ids(SF_FAMS), 'abcd', 'the list given is not changed');
  // The table: one row per child, by the child's own level.
  const rows = C.familyRecordRows(SF_FAMS, { schedule: REC_SCHEDULE, today: '2026-11-12' });
  const names = r => r.map(x => x.studentName || '(' + x.parentName + ')').join(',');
  assert.equal(names(C.sortRecordRows(rows, 'level')), 'Ben,Cal,Zoe,Bea,(Dee)');
  assert.equal(names(C.sortRecordRows(rows, 'level-desc')), 'Zoe,Bea,Cal,Ben,(Dee)');
  assert.equal(names(C.sortRecordRows(rows, 'student')).split(',').slice(1).join(','), 'Bea,Ben,Cal,Zoe');
  assert.equal(names(C.sortRecordRows(rows, 'parent')), names(rows), 'parent: kept in the families\' order');
});

test('family filters combine: child filters, family fields and paid / not paid for a month', () => {
  const ctx = { schedule: REC_SCHEDULE, invoices: [], payments: [], today: '2026-11-12' };
  const pick = F => ids(SF_FAMS.filter(f => C.familyMatchesFilters(f, F, ctx)));
  assert.equal(pick({}), 'abcd', 'no filter: everyone');
  assert.deepEqual(C.cleanFamilyFilters({ level: 'P5', junk: 'x' }), Object.assign({}, C.EMPTY_FAMILY_FILTERS, { level: 'P5' }));
  assert.deepEqual(C.activeFamilyFilters({ level: 'P5', month: '2026-11' }), ['level'], 'a month alone filters nothing');
  assert.deepEqual(C.activeFamilyFilters({ paid: 'paid', month: '2026-11' }), ['month', 'paid']);
  // Child filters: any current child matching.
  assert.equal(pick({ level: 'P6' }), 'ab', 'Bala has a P6 child too');
  assert.equal(pick({ level: 'P3' }), '', 'a child who left does not count');
  assert.equal(pick({ school: 'NAN HUA PRIMARY' }), 'ac', 'school ignores case');
  assert.equal(pick({ mode: 'Online' }), 'bc');
  assert.equal(pick({ day: 'SAT' }), 'ac');
  assert.equal(pick({ slot: 'TUE-3' }), 'ab');
  assert.equal(pick({ subject: 'Science' }), 'ac');
  assert.equal(pick({ lessonType: 'master' }), 'a', 'SAT-2 is a Master Class');
  // The same child must match every child filter: Bala's P4 is online, the P6 physical.
  assert.equal(pick({ level: 'P6', mode: 'Online' }), '');
  assert.equal(pick({ level: 'P4', mode: 'Online' }), 'b');
  // Family fields.
  assert.equal(pick({ payment: 'package' }), 'a');
  assert.equal(pick({ payment: 'monthly' }), 'bcd');
  assert.equal(pick({ hardcopy: 'yes' }), 'b');
  assert.equal(pick({ hardcopy: 'no' }), 'acd');
  assert.equal(pick({ withdrawn: 'yes' }), 'c');
  assert.equal(pick({ withdrawn: 'yes', level: 'P6' }), '', 'filters add up');
  // Paid / not paid: this month by default; a package month counts as paid,
  // a month after withdrawal is neither.
  assert.equal(pick({ paid: 'paid' }), 'ab', 'Nov: Ang on package, Bala marked by hand');
  assert.equal(pick({ paid: 'unpaid' }), 'cd');
  assert.equal(pick({ paid: 'paid', month: '2026-10' }), 'a');
  assert.equal(pick({ paid: 'unpaid', month: '2027-01' }), 'bd', 'Chua left after December');
  assert.equal(pick({ paid: 'paid', month: '2027-09' }), '', 'the package ended in Aug 2027');
  assert.ok(C.hasChildFilters({ day: 'MON' }) && !C.hasChildFilters({ paid: 'paid' }));
  assert.equal(C.studentMatchesFilters(SF_FAMS[1].students[0], { level: 'P4' }, REC_SCHEDULE), true);
  assert.equal(C.studentMatchesFilters(SF_FAMS[1].students[1], { level: 'P4' }, REC_SCHEDULE), false);
  // The choices offered.
  const o = C.familyFilterOptions(SF_FAMS, REC_SCHEDULE);
  assert.deepEqual(o.schools, ['Nan Hua Primary', 'Rosyth School'], 'one entry per school whatever the case');
  assert.deepEqual(o.slots.map(x => x.id), ['TUE-3', 'WED-1', 'FRI-2', 'SAT-1', 'SAT-2']);
  assert.ok(o.slots.every(x => x.label));
});

/* ---- Families: key statistics (v1.6.0) ---- */
test('family statistics: students and fees by subject and type of lesson, collected for a month', () => {
  const sched = REC_SCHEDULE;   // fees: physical 220, online 180, master 320
  const fams = [
    // Ang: P6 Math physical (220) + P6 Science master (320) — one child, both subjects.
    SF_FAMS[0],
    // Bala: P4 Math online (180) + P6 Math physical (220), $20 sibling discount.
    Object.assign({}, SF_FAMS[1], { discount: { kind: 'amount', value: 20, label: 'Sibling discount' } }),
    // Chua: P5 Math online (180) + P5 Science physical (220); withdrawn after Dec 2026.
    SF_FAMS[2],
    // Dee: no children. Eng: not active. Fong: own monthly fee, no class; a paused child.
    SF_FAMS[3],
    { id: 'e', parentName: 'Eng', status: 'inactive', students: [{ id: 'e1', name: 'E', level: 'P5', status: 'active', classes: [{ slotId: 'FRI-2', mode: 'Physical' }] }] },
    { id: 'g', parentName: 'Fong', status: 'active', students: [{ id: 'g1', name: 'Gus', level: 'P3', status: 'active', monthlyFee: 150, classes: [] }, { id: 'g2', name: 'Pau', status: 'paused', classes: [{ slotId: 'TUE-3', mode: 'Physical' }] }] }
  ];
  // Seen from March 2027, November 2026 is history: Chua (withdrawn, billed to
  // December 2026) still counts in it. From November 2026 itself, see below.
  const LATER = '2027-03-01';
  const st = C.familyStats(fams, { schedule: sched, period: '2026-11', invoices: [], today: LATER });
  assert.equal(st.families, 4, 'Ang, Bala, Chua, Fong');
  assert.equal(st.students, 5);
  assert.equal(st.paused, 1);
  assert.equal(st.noClass, 1);
  assert.equal(st.both, 2, 'Zoe and Cal take both subjects');
  const k = st.categories;
  assert.deepEqual(['math', 'science', 'online', 'physical', 'master'].map(x => k[x].students), [4, 2, 2, 3, 1]);
  assert.deepEqual(['math', 'science', 'online', 'physical', 'master'].map(x => k[x].families), [3, 2, 2, 3, 1]);
  assert.deepEqual(['math', 'science', 'online', 'physical', 'master'].map(x => k[x].fees), [800, 540, 360, 660, 320]);
  assert.equal(st.fees, 1490, '220+320 + 180+220 + 180+220 + 150');
  assert.equal(st.unsortedFees, 150, 'an own fee with no class is not sorted');
  assert.equal(st.discounts, 20);
  assert.equal(st.net, 1470);
  // Chua has left after December.
  const jan = C.familyStats(fams, { schedule: sched, period: '2027-01', today: LATER });
  assert.equal(jan.families, 3);
  assert.equal(jan.students, 4, 'Zoe, Ben, Bea, Gus');
  // An own monthly fee is shared over the child's classes by the schedule fees.
  const own = C.familyFeeParts({ id: 'h', status: 'active', students: [{ id: 'h1', status: 'active', monthlyFee: 300, classes: [{ slotId: 'WED-1', mode: 'Online' }, { slotId: 'SAT-2', mode: 'Physical' }] }] }, sched);
  assert.deepEqual(own.parts.map(p => p.subject + '/' + p.type + ':' + p.amount), ['math/online:108', 'science/master:192'], '300 split 180 : 320');
  // Collected: that month's invoices, split over their lines.
  const inv = { familyId: 'b', period: '2026-11', status: 'sent', total: 380, paid: 190, lines: [
    { studentId: 'b1', slotId: 'WED-1', mode: 'Online', kind: 'class', amount: 180 },
    { studentId: 'b2', slotId: 'TUE-3', mode: 'Physical', kind: 'class', amount: 220 },
    { amount: -20, kind: 'discount' }] };
  const other = { familyId: 'a', period: '2026-10', status: 'sent', total: 540, paid: 540, lines: [] };
  const voided = { familyId: 'a', period: '2026-11', status: 'void', total: 540, paid: 540, lines: [] };
  const hand = { familyId: 'g', period: '2026-11', status: 'sent', total: 150, paid: 150, lines: [{ studentId: 'g1', desc: 'Monthly tuition fees', detail: '', kind: 'student-fee', amount: 150 }] };
  const c2 = C.familyStats(fams, { schedule: sched, period: '2026-11', invoices: [inv, other, voided, hand], today: LATER });
  assert.equal(c2.invoices, 2);
  assert.equal(c2.billed, 530);
  assert.equal(c2.collected, 340);
  assert.equal(c2.outstanding, 190);
  assert.equal(c2.percent, 64);
  assert.equal(c2.categories.math.collected, 190);
  assert.equal(c2.categories.online.collected, 85.5);
  assert.equal(c2.categories.physical.collected, 104.5);
  assert.equal(c2.unsortedCollected, 150);
  // Filtered to P6 children: only they count, in fees and in money collected.
  const p6 = C.familyStats(fams, { schedule: sched, period: '2026-11', invoices: [inv], kidFilter: s => C.normalizeLevel(s.level) === 'P6', today: LATER });
  assert.equal(p6.students, 2);
  assert.equal(p6.categories.math.fees, 440);
  assert.equal(p6.categories.online.students, 0);
  assert.equal(p6.collected, 104.5, 'only Bea\'s share of the Bala invoice');
  // Categories of a class.
  assert.deepEqual(C.classCategories({ slotId: 'SAT-2', mode: 'Physical' }, sched), { subject: 'science', type: 'master' });
  assert.deepEqual(C.classCategories({ custom: true, label: 'Math holiday class', mode: 'Online' }, sched), { subject: 'math', type: 'online' });
  assert.equal(C.STAT_CATEGORIES.length, 5);
});

/* ---- 📣 Announcements to parents (v1.7.0) ---- */
test('announcements: personalised message, safe HTML and the problems shown before sending', () => {
  const fam = { id: 'b', parentName: 'Mrs Bala', email: 'b@x.com', status: 'active', students: [
    { id: 'b1', name: 'Ben', level: 'P4', status: 'active' }, { id: 'b2', name: 'Bea', level: 'P6', status: 'active' }, { id: 'b3', name: 'Old', status: 'left' }] };
  assert.equal(C.fillAnnouncement('Hi {parent}, {children} — { Parent }', fam), 'Hi Mrs Bala, Ben and Bea — Mrs Bala');
  assert.equal(C.fillAnnouncement('{children}', fam, s => s.level === 'P6'), 'Bea', 'only the children the filter shows');
  assert.equal(C.fillAnnouncement('{children}', fam, s => s.level === 'S1'), 'Ben and Bea', 'nobody shown: every child');
  assert.equal(C.fillAnnouncement('{children}', { parentName: '' }), 'your child');
  assert.deepEqual(C.unknownTokens('Hi {parent} {name} {name} {children}'), ['{name}']);
  const clean = C.cleanAnnouncement({ subject: '  Holiday   notice ', body: 'Line one  \r\nline two\n\n\n', greet: 'no' });
  assert.deepEqual(clean, { subject: 'Holiday notice', body: 'Line one\nline two', greet: false });
  const msg = C.announcementEmail({ subject: 'Term 1 for {children}', body: 'No class on **Mon 9 Nov**.\n\nSee https://polymathlc.com.sg/schedule. Ask admin@polymathlc.com.sg\n<script>alert(1)</script>', greet: true }, fam, {});
  assert.equal(msg.subject, 'Term 1 for Ben and Bea');
  assert.ok(msg.html.includes('Dear Mrs Bala,'));
  assert.ok(msg.html.includes('<b>Mon 9 Nov</b>'));
  assert.ok(msg.html.includes('<a href="https://polymathlc.com.sg/schedule"'), 'the link is clickable, without the full stop');
  assert.ok(msg.html.includes('mailto:admin@polymathlc.com.sg'));
  assert.ok(!msg.html.includes('<script>') && msg.html.includes('&lt;script&gt;'), 'what parents type cannot run');
  assert.equal((msg.html.match(/<p style="font-size:15px;line-height:1.65/g) || []).length, 2, 'a paragraph per blank line');
  assert.ok(msg.text.startsWith('Dear Mrs Bala,\n\nNo class on Mon 9 Nov.'), 'plain text without the stars');
  assert.ok(msg.text.includes('Mr Chung'), 'the signature');
  assert.ok(!C.announcementEmail({ subject: 's', body: 'b', greet: false }, fam, {}).text.startsWith('Dear'));
  // Problems.
  const blocks = raw => C.announcementProblems(raw).filter(p => p.level === 'block').map(p => p.field);
  assert.deepEqual(blocks({}), ['subject', 'body']);
  assert.deepEqual(blocks({ subject: 'x', body: 'y' }), []);
  assert.ok(C.announcementProblems({ subject: 'x', body: 'Dear all, hi', greet: true }).some(p => /own greeting/.test(p.text)));
  assert.ok(!C.announcementProblems({ subject: 'x', body: 'Dear all, hi', greet: false }).some(p => /own greeting/.test(p.text)));
  assert.ok(C.announcementProblems({ subject: 'x', body: '{nme}' }).some(p => p.text.includes('{nme}')));
  assert.ok(C.announcementProblems({ subject: 'x'.repeat(200), body: 'y' }).some(p => p.level === 'warn' && p.field === 'subject'));
});

test('announcements: who gets it — filters, ticks, no email, a shared email sent once, and the log', () => {
  const fams = [
    ...SF_FAMS,
    { id: 'e', parentName: 'Eng', email: 'e@x.com', status: 'inactive', students: [{ id: 'e1', name: 'Eve', level: 'P5', status: 'active', classes: [] }] },
    { id: 'f', parentName: 'Foo', email: 'A@X.com', email2: 'f2@x.com', status: 'active', students: [{ id: 'f1', name: 'Fay', level: 'P5', status: 'active', classes: [{ slotId: 'FRI-2', mode: 'Physical' }] }] },
    { id: 'g', parentName: 'Goh', email: '', status: 'active', students: [{ id: 'g1', name: 'Gus', level: 'P4', status: 'active', classes: [] }] }
  ];
  const ctx = { schedule: REC_SCHEDULE, invoices: [], payments: [], today: '2026-11-12' };
  const aud = C.announceAudience(fams, {}, ctx);
  // Chua has given notice for December, so is still an active family in November.
  assert.deepEqual(aud.rows.map(r => r.familyId), ['a', 'b', 'c', 'd', 'f', 'g'], 'active families, parent A–Z');
  assert.equal(aud.noEmail, 1, 'Goh has no email');
  const foo = aud.rows.find(r => r.familyId === 'f');
  assert.deepEqual(foo.emails, ['a@x.com', 'f2@x.com']);
  assert.deepEqual(foo.to, ['f2@x.com'], 'a@x.com already gets it through Ang');
  assert.deepEqual(foo.dupOf, ['Ang']);
  assert.equal(aud.families, 5);
  assert.equal(aud.addresses, 5);
  // Status, type, filters, search, unticked.
  assert.deepEqual(C.announceAudience(fams, { status: 'inactive' }, ctx).rows.map(r => r.familyId), ['e']);
  assert.equal(C.announceAudience(fams, { status: 'all' }, ctx).rows.length, 7);
  assert.deepEqual(C.announceAudience(fams, { filters: { level: 'P6' } }, ctx).sending.map(r => r.familyId), ['a', 'b']);
  assert.deepEqual(C.announceAudience(fams, { filters: { level: 'P6' } }, ctx).sending.find(r => r.familyId === 'b').children, ['Bea'], 'named children follow the filter');
  assert.deepEqual(C.announceAudience(fams, { type: 'master' }, ctx).sending.map(r => r.familyId), ['a']);
  assert.deepEqual(C.announceAudience(fams, { search: 'rosyth' }, ctx).sending.map(r => r.familyId), ['b']);
  const ex = C.announceAudience(fams, { excluded: ['a', 'g'] }, ctx);
  assert.equal(ex.unticked, 2);
  assert.deepEqual(ex.rows.find(r => r.familyId === 'f').to, ['a@x.com', 'f2@x.com'], 'Ang unticked: Foo gets both addresses');
  assert.equal(ex.shared, 0);
  // Words for the log, and the log itself.
  assert.equal(C.audienceSummary({ type: 'online', filters: { level: 'P5', paid: 'unpaid', month: '2026-12' }, search: 'nan' }, REC_SCHEDULE),
    'Active families · Online regular · P5 · Not paid December 2026 · "nan"');
  aud.sending.forEach((r, i) => { r.mailId = 'polymath-office-announce-' + r.familyId + '-' + i; });
  const log = C.announcementLog({ subject: ' Hi ', body: 'Msg' }, aud, { audience: 'Active families', sentBy: 'admin@polymathlc.com.sg', at: 5, failed: [{ parentName: 'X', error: 'denied' }] });
  assert.equal(log.kind, 'announcement');
  assert.equal(log.subject, 'Hi');
  assert.equal(log.families, 5);
  assert.equal(log.sentAtMs, 5);
  assert.deepEqual(log.recipients[0], { familyId: 'a', parentName: 'Ang', to: ['a@x.com'], mailId: 'polymath-office-announce-a-0' });
  assert.equal(log.failed.length, 1);
  assert.equal(C.announcementLogId(7), 'announcement-7');
  assert.ok(C.mailDocId('announce', 'a', 1).startsWith(C.MAIL_PREFIX), 'mail ids the rules allow');
});

/* ---- Family status: Active / Paused / Withdrawn (v1.8.0) ---- */
test('family status: active, paused for some months, withdrawn; older records read correctly', () => {
  const kid = [{ id: 'k', name: 'Kai', level: 'P5', status: 'active', classes: [{ slotId: 'FRI-2', mode: 'Physical' }] }];
  const fam = x => Object.assign({ id: 'f', parentName: 'P', email: 'p@x.com', students: kid }, x);
  // Older records.
  assert.equal(C.normalizeFamily(fam({ status: 'inactive' })).status, 'withdrawn', '"Not active" is withdrawn');
  assert.equal(C.normalizeFamily(fam({ status: 'active', withdrawn: true, lastMonth: '2026-12' })).status, 'withdrawn', 'Withdrawal = Yes is withdrawn');
  assert.equal(C.normalizeFamily(fam({})).status, 'active');
  assert.equal(C.normalizeFamily(fam({ status: 'weird' })).status, 'active');
  assert.equal(C.normalizeFamily(fam({ status: 'withdrawn' })).withdrawn, true, 'kept in step');
  assert.equal(C.normalizeFamily(fam({ status: 'paused' })).withdrawn, false);
  assert.deepEqual([C.normalizeFamily(fam({ status: 'active', pauseFrom: '2026-12' })).pauseFrom], [''], 'pause months only on a paused family');
  // Month by month.
  const paused = fam({ status: 'paused', pauseFrom: '2026-12', pauseUntil: '2027-01' });
  assert.deepEqual(['2026-11', '2026-12', '2027-01', '2027-02'].map(p => C.familyStateIn(paused, p)), ['active', 'paused', 'paused', 'active']);
  assert.deepEqual(['2026-11', '2026-12', '2027-02'].map(p => C.familyIsBillable(paused, p)), [true, false, true]);
  const open = fam({ status: 'paused', pauseFrom: '2026-12' });
  assert.deepEqual(['2026-11', '2027-06'].map(p => C.familyStateIn(open, p)), ['active', 'paused'], 'no end month: paused until changed');
  const leaving = fam({ status: 'withdrawn', lastMonth: '2026-12' });
  assert.deepEqual(['2026-12', '2027-01'].map(p => C.familyStateIn(leaving, p)), ['active', 'withdrawn']);
  assert.deepEqual(['2026-12', '2027-01'].map(p => C.familyIsBillable(leaving, p)), [true, false]);
  assert.equal(C.familyStateIn(fam({ status: 'inactive' }), '2026-01'), 'withdrawn', 'withdrawn with no last month: never billed');
  assert.equal(C.familyIsCurrent(paused, '2026-12'), true);
  assert.equal(C.familyIsCurrent(leaving, '2027-01'), false);
  // Words.
  assert.equal(C.pauseText(paused), 'Paused Dec 2026 – Jan 2027');
  assert.equal(C.pauseText(open), 'Paused from Dec 2026');
  assert.equal(C.familyStatusText(C.normalizeFamily(leaving)), 'Withdrawn · last month December 2026');
  assert.equal(C.familyStatusText(C.normalizeFamily(fam({}))), 'Active');
  assert.deepEqual(C.FAMILY_STATUS_KEYS, ['active', 'paused', 'withdrawn']);
  assert.equal(C.familyStatusLabel('paused'), 'Paused');
  // Problems.
  const probs = x => C.extraFieldProblems(fam(x)).map(p => p.level + ':' + p.field);
  assert.deepEqual(probs({ status: 'paused' }), ['block:pause']);
  assert.deepEqual(probs({ status: 'paused', pauseFrom: '2027-02', pauseUntil: '2027-01' }), ['block:pause']);
  assert.deepEqual(probs({ status: 'paused', pauseFrom: '2027-01' }), []);
  assert.deepEqual(probs({ status: 'withdrawn' }), ['warn:withdrawal']);
  // The payment record shows paused months; the table, CSV, statistics and announcements follow.
  const rec = C.familyPaymentRecord(paused, [], [], { today: '2026-11-12', until: '2027-02' });
  assert.deepEqual(rec.months.map(m => m.label + ':' + m.key), ['Sep:none', 'Oct:none', 'Nov:none', 'Dec:paused', 'Jan:paused', 'Feb:none']);
  const rows = C.familyRecordRows([paused], { schedule: REC_SCHEDULE, today: '2026-11-12' });
  assert.equal(rows[0].statusLabel, 'Paused');
  assert.equal(rows[0].statusText, 'Paused Dec 2026 – Jan 2027');
  const csv = C.familyRecordCsv(rows).split(/\r?\n/);
  assert.ok(csv[0].includes('Paused from,Paused until') && csv[1].startsWith('Paused,') && csv[1].includes('December 2026,January 2027'));
  const st = C.familyStats([paused, fam({ id: 'g', status: 'active' }), fam({ id: 'h', status: 'withdrawn' })], { schedule: REC_SCHEDULE, period: '2026-12' });
  assert.deepEqual([st.families, st.students, st.paused, st.pausedFamilies], [1, 1, 1, 1], 'paused children counted apart, withdrawn not at all');
  const aud = s => C.announceAudience([paused, fam({ id: 'g', parentName: 'G', email: 'g@x.com', status: 'active' }), fam({ id: 'h', parentName: 'H', email: 'h@x.com', status: 'inactive' })], { status: s }, { schedule: REC_SCHEDULE, today: '2026-12-05' }).rows.map(r => r.familyId).join('');
  assert.deepEqual([aud('active'), aud('paused'), aud('withdrawn'), aud('inactive'), aud('all')], ['g', 'f', 'h', 'h', 'ghf']);
  // Students of a paused family show as paused, of a withdrawn one as left (this month).
  const sr = C.studentRows([fam({ status: 'paused', pauseFrom: '2020-01' }), fam({ id: 'w', status: 'withdrawn' })], REC_SCHEDULE);
  assert.deepEqual(sr.map(r => r.status), ['paused', 'left']);
});

test('clicking a statistics category lists its children, matches the tile, and hands over filters (v1.10.0)', () => {
  const S = REC_SCHEDULE;
  const fams = [
    SF_FAMS[0], SF_FAMS[1], SF_FAMS[2], SF_FAMS[3],
    { id: 'e', parentName: 'Eng', status: 'withdrawn', students: [{ id: 'e1', name: 'E', level: 'P5', status: 'active', classes: [{ slotId: 'FRI-2', mode: 'Physical' }] }] },
    { id: 'k', parentName: 'Kok', email: 'kok@example.com', whatsapp: '91234567', status: 'active', students: [
      { id: 'k1', name: 'Kai', level: 'P5', school: 'Rosyth', status: 'active', classes: [{ slotId: 'FRI-2', mode: 'Online' }, { slotId: 'SAT-1', mode: 'Master' }] },
      { id: 'k2', name: 'Pau', level: 'P3', status: 'paused', classes: [{ slotId: 'SAT-1', mode: 'Master' }] }] }
  ];
  const st = C.familyStats(fams, { schedule: S, period: '2026-11', invoices: [] });
  for (const key of ['math', 'science', 'online', 'physical', 'master']) {
    const rows = C.categoryStudents(fams, key, { schedule: S, period: '2026-11' });
    assert.equal(rows.length, st.categories[key].students, key + ': same count as the tile');
    assert.equal(rows.reduce((n, r) => n + r.fees, 0), st.categories[key].fees, key + ': same fees as the tile');
    assert.ok(rows.every(r => r.classes.length), key + ': every row shows the classes that put it there');
    assert.ok(!rows.some(r => r.familyId === 'e'), 'a withdrawn family is left out');
    assert.ok(!rows.some(r => r.name === 'Pau'), 'a paused child is left out');
  }
  const master = C.categoryStudents(fams, 'master', { schedule: S, period: '2026-11' });
  const kai = master.find(r => r.name === 'Kai');
  assert.ok(kai, 'a regular slot taken as a Master class counts as Master');
  assert.deepEqual(kai.classes.map(x => x.mode), ['Master'], 'only the Master class is shown under Master');
  assert.equal(kai.allClasses.length, 2);
  assert.equal(kai.fees, 320);
  assert.deepEqual(kai.emails, ['kok@example.com']);
  // Sorted youngest level first, then name.
  const all = C.categoryStudents(fams, 'all', { schedule: S, period: '2026-11' });
  const ranks = all.map(r => C.levelRank(r.level));
  assert.deepEqual(ranks, ranks.slice().sort((a, b) => a - b));
  assert.equal(all.length, st.students);
  // A level filter narrows the list the same way it narrows the tiles.
  const p5 = C.categoryStudents(fams, 'all', { schedule: S, period: '2026-11', kidFilter: s => C.normalizeLevel(s.level) === 'P5' });
  assert.ok(p5.length && p5.every(r => C.normalizeLevel(r.level) === 'P5'));
  // Filters for "Show in Families" and the Announce tab.
  assert.equal(C.categoryFilters('master', { level: 'P5' }).mode, 'Master');
  assert.equal(C.categoryFilters('master', { level: 'P5' }).level, 'P5');
  assert.equal(C.categoryFilters('science', {}).subject, 'Science');
  assert.equal(C.categoryFilters('online', {}).mode, 'Online');
  assert.equal(C.statCategoryLabel('all'), 'All students');
  // CSV: one line per child, the classes that matched, the parent's contact.
  const csv = C.categoryCsv(master).split(/\r?\n/).filter(Boolean);
  assert.equal(csv.length, master.length + 1);
  assert.match(csv[0], /^Student,Level,Primary school,Classes,Fees a month,Parent,Email,WhatsApp/);
  assert.ok(csv.some(l => l.startsWith('Kai,') && l.includes('kok@example.com') && l.includes('Master')));
});

test('November and December 2026 are paid with one fee: no December invoice, one label, one month in the record (v1.11.0)', () => {
  const S = REC_SCHEDULE;
  // The setting: November 2026 by default, editable, no chains.
  assert.deepEqual(C.normalizeSettings({}).combinedMonths, ['2026-11']);
  assert.deepEqual(C.normalizeSettings({ combinedMonths: [] }).combinedMonths, [], 'taken off in Settings');
  assert.deepEqual(C.normalizeCombinedMonths(['2027-12', '2026-11', '2026-12', 'junk', '2026-11']), ['2026-11', '2027-12'], 'December 2026 is already covered, so it cannot lead');
  assert.deepEqual(C.jointMonth('2026-12', {}), { lead: '2026-11', covered: '2026-12' });
  assert.deepEqual(C.jointMonth('2026-11', {}), { lead: '2026-11', covered: '2026-12' });
  assert.equal(C.jointMonth('2027-01', {}), null);
  assert.equal(C.billingPeriodOf('2026-12', {}), '2026-11');
  assert.ok(C.isCoveredMonth('2026-12', {}) && !C.isCoveredMonth('2026-11', {}));
  assert.equal(C.billingPeriodLabel('2026-12', {}), 'November – December 2026');
  assert.equal(C.billingPeriodLabel('2027-01', {}), 'January 2027');
  assert.equal(C.periodRangeLabel('2027-12', '2028-01'), 'December 2027 – January 2028');
  assert.equal(C.periodRangeShort('2026-11', '2026-12'), 'Nov–Dec 2026');
  // The November invoice says so; the amount is one month's.
  const inv = C.buildInvoice(SF_FAMS[1], '2026-11', { schedule: S, settings: {}, today: '2026-11-01' });
  assert.equal(inv.periodTo, '2026-12');
  assert.equal(inv.total, 400, 'one month of fees for both months');
  assert.equal(C.invoiceTitle(inv), 'November – December 2026 tuition fees');
  assert.equal(C.publicInvoiceDoc(inv, {}).periodLabel, 'November – December 2026');
  assert.match(C.whatsappInvoiceText(inv, {}, ''), /\*November – December 2026 tuition fees: \$400\.00\*/);
  assert.match(C.reminderEmail(inv, {}, {}).subject || C.reminderEmail(inv, {}, {}).html, /November – December 2026/);
  assert.equal(C.buildInvoice(SF_FAMS[1], '2027-01', { schedule: S, settings: {}, today: '2027-01-01' }).periodTo, '');
  // Without the setting, November is November.
  assert.equal(C.invoiceTitle(C.buildInvoice(SF_FAMS[1], '2026-11', { schedule: S, settings: { combinedMonths: [] } })), 'November 2026 tuition fees');

  // The payment record: December follows November.
  const fam = { id: 'k', parentName: 'Kok', status: 'active', students: [{ id: 'k1', name: 'Kai', status: 'active', classes: [{ slotId: 'FRI-2', mode: 'Physical' }] }] };
  const nov = Object.assign(C.buildInvoice(fam, '2026-11', { schedule: S, settings: {}, today: '2026-11-01' }), { status: 'waiting', sentAt: 1 });
  const rec = (invs, f, settings) => C.familyPaymentRecord(f || fam, invs, [], { today: '2026-11-03', settings: settings || {} });
  const month = (r, p) => r.months.find(m => m.period === p);
  let r = rec([nov]);
  assert.equal(month(r, '2026-12').key, 'waiting', 'December waits with November');
  assert.equal(month(r, '2026-12').invoiceId, nov.id);
  assert.equal(month(r, '2026-12').joint, 'covered');
  assert.equal(month(r, '2026-11').joint, 'lead');
  assert.match(month(r, '2026-12').stateLabel, /Nov–Dec 2026 paid as one/);
  const paidNov = Object.assign({}, nov, { paid: nov.total, status: 'paid' });
  r = rec([paidNov]);
  assert.equal(month(r, '2026-12').key, 'paid');
  assert.ok(r.paidPeriods.includes('2026-11') && r.paidPeriods.includes('2026-12'), 'both months paid');
  assert.match(r.paidText, /Nov, Dec 2026/);
  // Marks already made by hand are kept: a mark on either month counts for both.
  r = rec([], Object.assign({}, fam, { paidMonths: ['2026-12'] }));
  assert.equal(month(r, '2026-11').key, 'hand', 'a December mark pays November too');
  assert.equal(month(r, '2026-12').key, 'hand');
  r = rec([], Object.assign({}, fam, { paidMonths: ['2026-11'] }));
  assert.equal(month(r, '2026-12').key, 'hand', 'a November mark pays December too');
  r = rec([], Object.assign({}, fam, { paidMonths: ['2026-11'] }), { combinedMonths: [] });
  assert.equal(month(r, '2026-12').key, 'none', 'without the setting December is its own month');
  // A family withdrawn after November is not chased for December either way.
  r = rec([paidNov], Object.assign({}, fam, { status: 'withdrawn', lastMonth: '2026-11' }));
  assert.equal(month(r, '2026-12').key, 'gone');

  // The statistics for December are the November invoices'.
  const dec = C.familyStats([fam], { schedule: S, period: '2026-12', invoices: [paidNov], settings: {} });
  assert.equal(dec.billedWith, '2026-11');
  assert.equal(dec.collected, paidNov.total);
  assert.equal(C.familyStats([fam], { schedule: S, period: '2026-12', invoices: [paidNov], settings: { combinedMonths: [] } }).collected, 0);
});

test('hardcopy printing: a Settings fee goes on monthly invoices; none when it is $0 (v1.11.0)', () => {
  const S = REC_SCHEDULE;
  assert.equal(C.normalizeSettings({ hardcopyFee: '12.5' }).hardcopyFee, 12.5);
  assert.equal(C.normalizeSettings({}).hardcopyFee, 0);
  const without = C.buildInvoice(SF_FAMS[1], '2027-01', { schedule: S, settings: {} });
  assert.ok(!without.lines.some(l => l.kind === 'hardcopy'), 'no fee set: monthly invoices are unchanged');
  const withFee = C.buildInvoice(SF_FAMS[1], '2027-01', { schedule: S, settings: { hardcopyFee: 15 } });
  const hc = withFee.lines.find(l => l.kind === 'hardcopy');
  assert.ok(hc && hc.amount === 15 && hc.desc === 'Hardcopy printing');
  assert.equal(withFee.total, without.total + 15);
  assert.ok(!C.buildInvoice(SF_FAMS[2], '2026-11', { schedule: S, settings: { hardcopyFee: 15 } }).lines.some(l => l.kind === 'hardcopy'), 'only families with a hardcopy subscription');
  assert.equal(C.familyMonthlyAmount(SF_FAMS[1], S, { hardcopyFee: 15 }), 415);
});

test('a custom invoice for a family is filled in: each child\'s level, subject and fee, hardcopy, the total; the fees can be taken off (v1.11.0)', () => {
  const S = REC_SCHEDULE;
  const bala = Object.assign({}, SF_FAMS[1], { discount: { kind: 'amount', value: 20, label: 'Sibling discount' } });
  const d = C.blankCustomInvoice({ tag: 'AB2C3', today: '2026-11-14', settings: { hardcopyFee: 10 }, schedule: S, family: bala });
  const kinds = d.lines.map(l => l.kind);
  assert.deepEqual(kinds, ['class', 'class', 'discount', 'hardcopy']);
  assert.deepEqual(d.lines.map(l => l.studentName), ['Ben', 'Bea', '', '']);
  assert.match(d.lines[0].desc, /P4 /); assert.match(d.lines[0].desc, /tuition$/);
  assert.match(d.lines[1].desc, /P6 /);
  assert.ok(d.lines.every(l => l.prefill && l.forPeriod === '2026-11'), 'marked as filled in, for November');
  assert.ok(d.lines[0].detail.includes('Nov–Dec 2026'), 'the months are on each line');
  assert.deepEqual(d.lines.map(l => l.amount), [180, 220, -20, 10]);
  assert.equal(d.periodTo, '2026-12');
  // Saved as it is: the total, and a title for both months.
  let res = C.invoiceFromDraft(Object.assign({}, d, { parentName: 'Bala' }));
  assert.ok(res.ok, res.errors.join('; '));
  assert.equal(res.fields.total, 390);
  assert.equal(res.fields.feesFrom, '2026-11');
  assert.equal(res.fields.periodTo, '2026-12');
  assert.equal(C.invoiceTitle(Object.assign({ custom: true }, res.fields)), 'November – December 2026 tuition fees');
  // Add a line of your own, then take the children's fees off (a materials invoice).
  const typed = d.lines.concat([{ studentName: '', desc: 'Assessment books', detail: '2 books', amount: 36 }]);
  const off = C.withoutPrefillLines(typed);
  assert.deepEqual(off.map(l => l.desc), ['Assessment books']);
  res = C.invoiceFromDraft(Object.assign({}, d, { parentName: 'Bala', lines: off, title: 'Materials' }));
  assert.ok(res.ok);
  assert.equal(res.fields.total, 36);
  assert.equal(res.fields.periodTo, '', 'no fees, so no months');
  assert.equal(C.withoutPrefillLines(d.lines).length, 1, 'an empty row to type in');
  // No hardcopy fee set: the line is there for the amount to be typed.
  const blankFee = C.blankCustomInvoice({ tag: 'AB2C4', today: '2027-01-05', settings: {}, schedule: S, family: SF_FAMS[1] });
  const hc = blankFee.lines.find(l => l.kind === 'hardcopy');
  assert.ok(hc && hc.amount === '');
  assert.equal(blankFee.periodTo, '');
  // Not linked to a family: one empty line, as before. Asked not to fill in: as before.
  assert.equal(C.blankCustomInvoice({ tag: 'AB2C5', today: '2026-11-14' }).lines.length, 1);
  assert.equal(C.blankCustomInvoice({ tag: 'AB2C6', today: '2026-11-14', schedule: S, family: SF_FAMS[1], prefill: false }).lines[0].desc, '');
  // A December custom invoice fills in the November–December fees.
  const decDraft = C.blankCustomInvoice({ tag: 'AB2C7', today: '2026-12-03', schedule: S, family: SF_FAMS[1] });
  assert.ok(decDraft.lines.filter(l => l.prefill).every(l => l.forPeriod === '2026-11'));
  // A paid custom invoice with the fees pays those months in the record (when they have no invoice of their own).
  const paid = Object.assign({ id: 'custom_AB2C3', custom: true, familyId: 'b', paid: 390, status: 'paid' }, C.invoiceFromDraft(Object.assign({}, d, { parentName: 'Bala' })).fields);
  const r = C.familyPaymentRecord(Object.assign({}, SF_FAMS[1], { paidMonths: [] }), [paid], [], { today: '2026-11-20', settings: {} });
  assert.equal(r.months.find(m => m.period === '2026-11').key, 'paid');
  assert.equal(r.months.find(m => m.period === '2026-12').key, 'paid');
});

test('unpaid earlier months (October 2026) can be added to an invoice and are paid with it (v1.11.0)', () => {
  const S = REC_SCHEDULE;
  const fam = { id: 'k', parentName: 'Kok', status: 'active', students: [{ id: 'k1', name: 'Kai', status: 'active', classes: [{ slotId: 'FRI-2', mode: 'Physical' }] }], paidMonths: ['2026-09'] };
  const ctx = { today: '2026-11-14', settings: {}, schedule: S, before: '2026-11' };
  let list = C.arrearsMonths(fam, [], [], ctx);
  assert.deepEqual(list.map(a => a.period), ['2026-10'], 'September is marked paid; October is not');
  assert.equal(list[0].label, 'October 2026');
  assert.equal(list[0].amount, 220, 'one month of the family\'s fees');
  // A December custom invoice still offers October (December is paid with November).
  assert.deepEqual(C.arrearsMonths(fam, [], [], Object.assign({}, ctx, { before: '2026-12', today: '2026-12-02' })).map(a => a.period), ['2026-10']);
  // In January 2027 the unpaid November–December shows as one item.
  const jan = C.arrearsMonths(fam, [], [], Object.assign({}, ctx, { before: '2027-01', today: '2027-01-05' }));
  assert.deepEqual(jan.map(a => a.label), ['October 2026', 'November – December 2026']);
  // Already on the invoice: not offered twice.
  assert.deepEqual(C.arrearsMonths(fam, [], [], Object.assign({}, ctx, { exclude: ['2026-10'] })), []);
  // The line, and the record once the invoice with it is paid.
  const line = C.arrearsLine(fam, list[0]);
  assert.equal(line.kind, 'arrears'); assert.equal(line.period, '2026-10');
  assert.equal(line.desc, 'October 2026 tuition fees (not yet paid)');
  const nov = C.buildInvoice(fam, '2026-11', { schedule: S, settings: {}, today: '2026-11-01' });
  const withOct = C.recomputeInvoice(Object.assign({}, nov, { lines: nov.lines.concat([line]), status: 'waiting', sentAt: 1 }));
  assert.equal(withOct.total, 440, 'November–December plus October, one PayNow');
  let r = C.familyPaymentRecord(fam, [withOct], [], { today: '2026-11-03', settings: {} });
  assert.equal(r.months.find(m => m.period === '2026-10').key, 'waiting', 'October waits with this invoice');
  assert.equal(r.months.find(m => m.period === '2026-10').invoiceId, nov.id);
  assert.deepEqual(C.arrearsMonths(fam, [withOct], [], ctx), [], 'no longer offered');
  r = C.familyPaymentRecord(fam, [Object.assign({}, withOct, { paid: 440, status: 'paid' })], [], { today: '2026-11-20', settings: {} });
  assert.deepEqual(['2026-09', '2026-10', '2026-11', '2026-12'].map(p => r.months.find(m => m.period === p).key), ['hand', 'paid', 'paid', 'paid']);
  // The editor keeps the line's month through saving.
  const saved = C.invoiceFromDraft(Object.assign(C.draftFromInvoice(withOct), {}));
  assert.ok(saved.ok);
  assert.ok(saved.fields.lines.some(l => l.kind === 'arrears' && l.period === '2026-10'));
  assert.equal(saved.fields.periodTo, '2026-12', 'a monthly invoice keeps its months');
  // A paused or withdrawn month is not offered.
  const paused = Object.assign({}, fam, { status: 'paused', pauseFrom: '2026-10', pauseUntil: '2026-10' });
  assert.deepEqual(C.arrearsMonths(paused, [], [], ctx), []);
});

test('months unpaid: due months not paid, from the family\'s start to this month; Nov–Dec 2026 counts once (v1.12.0)', () => {
  const S = REC_SCHEDULE;
  const fam = { id: 'k', parentName: 'Kok', status: 'active', signUpDate: '2026-08-20', paidMonths: ['2026-09'],
    students: [{ id: 'k1', name: 'Kai', status: 'active', startDate: '2026-08-20', classes: [{ slotId: 'FRI-2', mode: 'Physical' }] }] };
  const nov = Object.assign(C.buildInvoice(fam, '2026-11', { schedule: S, settings: {}, today: '2026-11-01' }), { status: 'waiting', sentAt: 1 });
  let r = C.familyPaymentRecord(fam, [nov], [], { today: '2026-11-14', settings: {} });
  assert.deepEqual(r.unpaid.map(u => u.short), ['Oct 2026', 'Nov–Dec 2026'], 'October (no invoice) and November–December (not paid); nothing in the future');
  assert.equal(r.unpaidText, 'Oct, Nov–Dec 2026');
  assert.equal(r.unpaidCount, 2);
  assert.equal(r.unpaidOwed, nov.total, 'what is invoiced and not paid');
  // In December the pair is still one item.
  r = C.familyPaymentRecord(fam, [nov], [], { today: '2026-12-05', settings: {} });
  assert.deepEqual(r.unpaid.map(u => u.period), ['2026-10', '2026-11']);
  // Paid: nothing left.
  r = C.familyPaymentRecord(Object.assign({}, fam, { paidMonths: ['2026-09', '2026-10'] }), [Object.assign({}, nov, { paid: nov.total, status: 'paid' })], [], { today: '2026-12-05', settings: {} });
  assert.deepEqual(r.unpaid, []);
  assert.equal(r.unpaidText, '');
  // A family that started in November owes nothing for October.
  r = C.familyPaymentRecord(Object.assign({}, fam, { signUpDate: '2026-11-02', students: [Object.assign({}, fam.students[0], { startDate: '2026-11-02' })] }), [nov], [], { today: '2026-11-14', settings: {} });
  assert.deepEqual(r.unpaid.map(u => u.period), ['2026-11']);
  assert.equal(C.familyStartMonth({ signUpDate: '2026-11-02', students: [{ startDate: '2026-10-01' }] }), '2026-10', 'the earliest start counts');
  // Paused months, months after withdrawal and package months are not due.
  r = C.familyPaymentRecord(Object.assign({}, fam, { status: 'paused', pauseFrom: '2026-10', pauseUntil: '2026-10' }), [nov], [], { today: '2026-11-14', settings: {} });
  assert.deepEqual(r.unpaid.map(u => u.period), ['2026-11']);
  r = C.familyPaymentRecord(Object.assign({}, fam, { paymentType: 'package', packageStart: '2026-09-01', packageEnd: '2027-08-31' }), [], [], { today: '2026-11-14', settings: {} });
  assert.deepEqual(r.unpaid, []);
  // On the records rows and the CSV.
  const rows = C.familyRecordRows([fam], { schedule: S, invoices: [nov], today: '2026-11-14', settings: {} });
  assert.equal(rows[0].unpaidText, 'Oct, Nov–Dec 2026');
  assert.ok(C.FAMILY_RECORD_HEADERS.includes('Months unpaid'));
  assert.ok(C.familyRecordCsv(rows).includes('"Oct, Nov–Dec 2026"') || C.familyRecordCsv(rows).includes('Oct, Nov–Dec 2026'));
  assert.equal(C.unpaidMonthsText([{ period: '2026-10' }, { period: '2027-01' }]), 'Oct 2026 · Jan 2027');
});

test('the records table sorts by any column, both ways, blanks last, a family kept together (v1.12.0)', () => {
  const rows = [
    { familyId: 'a', parentName: 'Ang', studentName: 'Zoe', level: 'P6', school: 'Nan Hua', status: 'active', unpaidCount: 0, paidCount: 3, since: '2026-03-01', email: 'a@x.com', slots: [], otherClasses: [] },
    { familyId: 'b', parentName: 'Bala', studentName: 'Ben', level: 'P4', school: '', status: 'withdrawn', unpaidCount: 2, paidCount: 1, since: '2026-09-15', email: 'b@x.com', slots: [], otherClasses: [] },
    { familyId: 'b', parentName: 'Bala', studentName: 'Bea', level: 'P6', school: 'Rosyth', status: 'withdrawn', unpaidCount: 2, paidCount: 1, since: '2026-09-15', email: 'b@x.com', slots: [], otherClasses: [] },
    { familyId: 'c', parentName: 'Chua', studentName: 'Cal', level: 'P5', school: 'Ai Tong', status: 'paused', unpaidCount: 1, paidCount: 0, since: '', email: '', slots: [], otherClasses: [] }
  ];
  const names = list => list.map(r => r.studentName).join(',');
  assert.equal(names(C.sortRecordRowsBy(rows, 'unpaid', 'desc')), 'Ben,Bea,Cal,Zoe', 'most months unpaid first; Bala\'s children together');
  assert.equal(names(C.sortRecordRowsBy(rows, 'unpaid', 'asc')), 'Zoe,Cal,Ben,Bea');
  assert.equal(names(C.sortRecordRowsBy(rows, 'school', 'asc')), 'Cal,Zoe,Bea,Ben', 'a blank school goes last');
  assert.equal(names(C.sortRecordRowsBy(rows, 'school', 'desc')), 'Bea,Zoe,Cal,Ben', 'blanks last both ways');
  assert.equal(names(C.sortRecordRowsBy(rows, 'student', 'asc')), 'Bea,Ben,Cal,Zoe');
  assert.equal(names(C.sortRecordRowsBy(rows, 'status', 'asc')), 'Zoe,Cal,Ben,Bea', 'active, paused, withdrawn');
  assert.equal(names(C.sortRecordRowsBy(rows, 'since', 'desc')), 'Ben,Bea,Zoe,Cal');
  assert.equal(names(C.sortRecordRowsBy(rows, 'email', 'asc')), 'Zoe,Ben,Bea,Cal');
  assert.equal(names(C.sortRecordRowsBy(rows, 'nonsense', 'asc')), names(C.sortRecordRows(rows, 'level')), 'an unknown column: the usual order');
  assert.equal(C.RECORD_COLUMNS.length, 14);
  assert.ok(C.RECORD_COLUMN_KEYS.includes('unpaid') && !C.RECORD_COLUMNS.some(c => c.label === 'Last payment'), 'Months unpaid replaces Last payment');
});

test('every office email shows the Polymath logo and goes out from admin@polymathlc.com.sg (v1.13.0)', () => {
  const inv = C.buildInvoice(SF_FAMS[1], '2027-01', { schedule: REC_SCHEDULE, settings: {}, today: '2027-01-01' });
  const mails = [C.invoiceEmail(inv, {}, {}), C.reminderEmail(inv, {}, {})];
  for (const m of mails) {
    assert.ok(m.html.includes('<img src="' + C.EMAIL_LOGO_URL + '"'), 'the logo is in the header');
    assert.ok(m.html.includes('alt="Polymath Learning Centre"'), 'with words for mail apps that block pictures');
  }
  assert.match(C.EMAIL_LOGO_URL, /^https:\/\/polymathlc\.com\.sg\/assets\/branding\/polymath-logo-email\.png$/);
  assert.equal(C.SENDER_EMAIL, 'admin@polymathlc.com.sg');
  const doc = C.officeMail(['p@x.com'], mails[0], { kind: 'invoice' }, {});
  assert.equal(doc.from, 'Polymath Learning Centre <admin@polymathlc.com.sg>');
  assert.equal(doc.replyTo, 'admin@polymathlc.com.sg');
});

/* ───────── one payment for several months (v1.14.0) ───────── */
// Kok paid September by hand; October was never invoiced; the November
// invoice (November–December 2026, paid as one) is open. $220 a month.
const MM_CTX = { today: '2026-11-20', settings: {}, schedule: REC_SCHEDULE };
const MM_FAM = { id: 'k', code: 'K7M2QX', parentName: 'Kok Mei Ling', status: 'active', paidMonths: ['2026-09'], payerNames: [],
  students: [{ id: 'k1', name: 'Kai Kok', status: 'active', classes: [{ slotId: 'FRI-2', mode: 'Physical' }] }] };
const mmNov = () => Object.assign(C.buildInvoice(MM_FAM, '2026-11', { schedule: REC_SCHEDULE, settings: {}, today: '2026-11-01' }), { status: 'sent', sentAt: 1 });

test('months typed after the code are all read: lists, ranges and wrapped years', () => {
  assert.deepEqual(C.periodsAfterCode('OCT26NOV26'), ['2026-10', '2026-11']);
  assert.deepEqual(C.periodsAfterCode('OCTNOV26'), ['2026-10', '2026-11']);
  assert.deepEqual(C.periodsAfterCode('NOVDECJAN27'), ['2026-11', '2026-12', '2027-01']);
  assert.deepEqual(C.periodsAfterCode('OCTTODEC26'), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(C.periodsAfterCode('MAYBANK'), [], 'a month word with no year after it is not trusted');
  assert.deepEqual(C.periodsAfterCode('NOV26TANAHKOW'), ['2026-11']);
  const k = new Set(['K7M2QX']);
  assert.deepEqual(C.findCodes('PLC K7M2QX OCT-DEC26', k)[0].periods, ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(C.findCodes('PAYNOW OTHR PLC K7M2QX OCT26 NOV26 FROM KOK', k)[0].periods, ['2026-10', '2026-11']);
  assert.deepEqual(C.findCodes('PLCK7M2QXNOV26DEC26JAN27', k)[0].periods, ['2026-11', '2026-12', '2027-01']);
  assert.equal(C.findCodes('PLC K7M2QX OCT26 NOV26', k)[0].period, '2026-10', 'the first month is still `period`');
});

test('a payment for several months is split over them: invoices, months with no invoice, months ahead', () => {
  const nov = mmNov();
  assert.equal(nov.total, 220);
  const cand = C.planCandidates(MM_FAM, [nov], MM_CTX);
  assert.equal(cand.fee, 220);
  assert.deepEqual(cand.invoiceItems.map(x => [x.period, x.periodTo]), [['2026-11', '2026-12']]);
  assert.deepEqual(cand.monthItems.map(x => x.period), ['2026-10'], 'October was never invoiced');
  assert.equal(cand.ahead[0].period, '2027-01', 'December is paid with November, so the next month ahead is January');
  // One month: the invoice they were sent, as before.
  let p = C.paymentPlan(220, MM_FAM, [nov], MM_CTX);
  assert.ok(p.exact); assert.equal(p.how, 'oldest');
  assert.deepEqual(p.allocations, [{ invoiceId: nov.id, period: '2026-11', amount: 220 }]);
  assert.deepEqual(p.marks, []); assert.ok(!p.several);
  // Two months: the November invoice AND the unpaid October.
  p = C.paymentPlan(440, MM_FAM, [nov], MM_CTX);
  assert.ok(p.exact && p.owedOnly && p.several);
  assert.deepEqual(p.allocations.map(a => a.period), ['2026-11']);
  assert.deepEqual(p.marks.map(m => [m.period, m.amount, m.ahead]), [['2026-10', 220, false]]);
  assert.equal(p.text, 'Oct 2026 + Nov–Dec 2026');
  assert.equal(p.credit, 0);
  // Three: plus January ahead.
  p = C.paymentPlan(660, MM_FAM, [nov], MM_CTX);
  assert.ok(p.exact && !p.owedOnly);
  assert.deepEqual(p.periods, ['2026-10', '2026-11', '2027-01']);
  assert.equal(p.aheadCount, 1);
  assert.equal(p.text, 'Oct 2026 + Nov–Dec 2026 + Jan 2027 (ahead)');
  // The months the parent named win when they add up.
  p = C.paymentPlan(440, MM_FAM, [nov], Object.assign({ periods: ['2026-11', '2027-01'] }, MM_CTX));
  assert.equal(p.how, 'named');
  assert.deepEqual(p.periods, ['2026-11', '2027-01'], 'November and January, October left unpaid as typed');
  // …and are ignored when they do not.
  p = C.paymentPlan(440, MM_FAM, [nov], Object.assign({ periods: ['2027-01'] }, MM_CTX));
  assert.equal(p.how, 'oldest');
  // No exact fit: the invoice, then whole months, then credit.
  p = C.paymentPlan(500, MM_FAM, [nov], MM_CTX);
  assert.ok(!p.exact);
  assert.deepEqual(p.allocations.map(a => a.amount), [220]);
  assert.deepEqual(p.marks.map(m => m.period), ['2026-10']);
  assert.equal(p.credit, 60);
  // Less than a month: a part payment, as before.
  p = C.paymentPlan(100, MM_FAM, [nov], MM_CTX);
  assert.ok(!p.exact); assert.deepEqual(p.allocations.map(a => a.amount), [100]); assert.equal(p.credit, 0);
});

test('some of the unpaid months can be skipped when only they add up (a custom invoice left for later)', () => {
  const nov = mmNov();
  const books = { id: 'custom_BK2', custom: true, familyId: 'k', title: 'Assessment books', period: '2026-10', issueDate: '2026-10-10', total: 35, paid: 0, status: 'sent', sentAt: 1 };
  const fam = Object.assign({}, MM_FAM, { paidMonths: ['2026-09', '2026-10'] });
  const p = C.paymentPlan(440, fam, [nov, books], MM_CTX);
  assert.ok(p.exact); assert.equal(p.how, 'some');
  assert.deepEqual(p.periods, ['2026-11', '2027-01'], 'November plus January ahead; the $35 books invoice stays open');
  assert.ok(!p.allocations.some(a => a.invoiceId === 'custom_BK2'));
  const q = C.paymentPlan(255, fam, [nov, books], MM_CTX);
  assert.ok(q.exact && q.owedOnly); assert.equal(q.text, 'Assessment books + Nov–Dec 2026');
});

test('matching knows a payment can cover several months; ChatGPT is told and its months are kept', () => {
  const nov = mmNov();
  const other = { id: 'z', code: 'AB3CD4', parentName: 'Zara Lim', status: 'active', paidMonths: ['2026-09', '2026-10'],
    students: [{ id: 'z1', name: 'Zed Lim', status: 'active', classes: [{ slotId: 'FRI-2', mode: 'Physical' }] }] };
  const zNov = Object.assign(C.buildInvoice(other, '2026-11', { schedule: REC_SCHEDULE, settings: {}, today: '2026-11-01' }), { status: 'sent', sentAt: 1 });
  const invs = [nov, zNov];
  const opts = { allInvoices: invs, schedule: REC_SCHEDULE, settings: {}, today: '2026-11-20' };
  const txs = [
    { key: 'r', date: '2026-11-18', amount: 440, description: 'PAYNOW OTHR PLC K7M2QX OCT26 NOV26', payer: 'SOMEONE' },
    { key: 'n', date: '2026-11-18', amount: 440, description: 'PAYNOW TRANSFER', payer: 'KOK MEI LING' },
    { key: 'a', date: '2026-11-18', amount: 660, description: 'PAYNOW TRANSFER', payer: 'KOK MEI LING' },
    { key: 'x', date: '2026-11-18', amount: 440, description: 'PAYNOW TRANSFER', payer: 'MR X' }
  ];
  const out = C.matchTransactions(txs, [MM_FAM, other], invs, opts);
  const m = k => out.find(t => t.key === k).match;
  assert.deepEqual([m('r').how, m('r').periods], ['reference', ['2026-10', '2026-11']]);
  assert.match(m('r').why, /OCT26 NOV26/);
  assert.deepEqual([m('n').familyId, m('n').how, m('n').confidence], ['k', 'name+amount', 'high'], 'name + two owed months is certain');
  assert.match(m('n').why, /pays Oct 2026 \+ Nov–Dec 2026/);
  assert.deepEqual([m('a').how, m('a').confidence], ['name+amount', 'medium'], 'a month ahead is for a person to confirm');
  assert.deepEqual([m('x').familyId, m('x').how], ['k', 'amount'], 'only Kok owes two months adding up to $440 (Zara owes one)');
  assert.deepEqual(m('x').periods, ['2026-10', '2026-11']);
  // Without the extra context nothing changes from before.
  assert.equal(C.matchTransactions([txs[3]], [MM_FAM, other], invs)[0].match.familyId, '');

  // ChatGPT sees one month's fees and the unpaid months, and is asked which months.
  const { roster, ids } = C.rosterForAi([MM_FAM, other], invs, { schedule: REC_SCHEDULE, settings: {}, today: '2026-11-20' });
  assert.equal(roster[0].monthlyFee, 220);
  assert.deepEqual(roster[0].unpaid, [{ month: '2026-11..2026-12', amount: 220, invoiced: true }, { month: '2026-10', amount: 220, invoiced: false }]);
  assert.equal(roster[0].nextMonths[0], '2027-01');
  assert.ok(!('email' in roster[0]) && !('whatsapp' in roster[0]), 'no contact details leave the browser');
  const prompt = C.aiMatchPrompt([], roster);
  assert.match(prompt, /SEVERAL MONTHS/); assert.match(prompt, /"months":\["YYYY-MM"\]/);
  // Without ctx the roster is as before.
  assert.ok(!('monthlyFee' in C.rosterForAi([MM_FAM], invs).roster[0]));

  const loose = [{ key: 'q', date: '2026-11-18', amount: 440, payer: 'K M L', match: { familyId: '' } }];
  const res = C.applyAiMatches(loose, { matches: [{ tx: 'T1', family: 'F1', confidence: 0.9, months: ['2026-10', '2026-11', 'junk', '2026-13'], why: 'initials, two months' }] },
    { families: ids, transactions: new Map([['T1', 'q']]) });
  assert.deepEqual([res[0].match.familyId, res[0].match.periods], ['k', ['2026-10', '2026-11']], 'only real months are kept');
  const t = Object.assign({}, res[0], { familyId: 'k' });
  t.plan = C.paymentPlan(t.amount, MM_FAM, invs.filter(i => i.familyId === 'k'), Object.assign({ periods: t.match.periods }, MM_CTX));
  assert.ok(t.plan.exact && t.plan.how === 'named');
  assert.ok(C.autoTick(t, invs), 'a sure ChatGPT match that pays owed months exactly is ticked');
  const ahead = Object.assign({}, t, { amount: 660 });
  ahead.plan = C.paymentPlan(660, MM_FAM, invs.filter(i => i.familyId === 'k'), MM_CTX);
  assert.ok(!C.autoTick(ahead, invs), 'paying ahead is never ticked by itself');
});

test('a statement with two payments from one family: the earlier one takes the earlier month', () => {
  const nov = mmNov();
  const txs = [
    { key: 'b', date: '2026-11-19', amount: 220, familyId: 'k', tick: true, match: { familyId: 'k', how: 'alias' } },
    { key: 'a', date: '2026-11-05', amount: 220, familyId: 'k', tick: true, match: { familyId: 'k', how: 'alias' } },
    { key: 'c', date: '2026-11-20', amount: 220, familyId: 'k', tick: false, match: { familyId: 'k', how: 'alias' } },
    { key: 'd', date: '2026-11-20', amount: 99, familyId: '', match: { familyId: '' } }
  ];
  const plans = C.planStatement(txs, [MM_FAM], [nov], MM_CTX);
  assert.equal(plans[1].allocations[0].period, '2026-11', '5 Nov pays the invoice');
  assert.deepEqual(plans[0].marks.map(m => m.period), ['2026-10'], '19 Nov then pays October');
  assert.deepEqual(plans[2].marks.map(m => m.period), ['2027-01'], 'an unticked one is planned after the ticked ones, but changes nothing');
  assert.equal(plans[3], null);
  const all = C.planStatement(txs, [MM_FAM], [nov], Object.assign({ all: true }, MM_CTX));
  assert.deepEqual(all[2].marks.map(m => m.period), ['2027-01']);
});

test('months paid by one payment are marked with its id, are not invoiced, and come off again on undo', () => {
  const plan = C.paymentPlan(660, MM_FAM, [mmNov()], MM_CTX);
  const marks = C.planMarks(plan, { date: '2026-11-18', amount: 660, reference: 'PLC K7M2QX', by: 'admin@x', paymentId: 'pay1' });
  assert.deepEqual(marks.map(m => [m.period, m.amount, m.paymentId]), [['2026-10', 220, 'pay1'], ['2027-01', 220, 'pay1']]);
  assert.match(marks[1].note, /^Paid ahead with \$660\.00 on/);
  const paidMonths = C.withPlanMarks(MM_FAM.paidMonths, marks);
  assert.deepEqual(paidMonths.map(p => p.period), ['2026-09', '2026-10', '2027-01']);
  assert.equal(paidMonths[1].paymentId, 'pay1', 'the id survives normalizing');
  const fam = Object.assign({}, MM_FAM, { paidMonths });
  assert.ok(C.monthPrepaid(fam, '2027-01', {}));
  assert.ok(!C.monthPrepaid(fam, '2027-02', {}));
  assert.ok(!C.monthPrepaid(fam, '2026-09', {}), 'a month marked by hand is left as it always was');
  const rec = C.familyPaymentRecord(fam, [], [], { today: '2026-11-20', settings: {} });
  const jan = rec.months.find(m => m.period === '2027-01');
  assert.equal(jan.key, 'hand'); assert.ok(jan.byPayment); assert.match(jan.stateLabel, /one payment for several months/);
  assert.deepEqual(C.withoutPaymentMarks(paidMonths, 'pay1').map(p => p.period), ['2026-09']);
  assert.deepEqual(C.planReceiptLines(plan).map(l => l.title), ['October 2026 fees', 'January 2027 fees (paid ahead)']);
  // A combined pair paid ahead: a mark on November covers December too.
  const pair = Object.assign({}, MM_FAM, { paidMonths: [{ period: '2026-11', paymentId: 'p2' }] });
  assert.ok(C.monthPrepaid(pair, '2026-12', {}));
  // allocatePayment still takes a single month, and now a list.
  const invs = [{ id: 'a', period: '2026-09', total: 100, paid: 0, sentAt: 1 }, { id: 'b', period: '2026-10', total: 100, paid: 0, sentAt: 1 }, { id: 'c', period: '2026-11', total: 100, paid: 0, sentAt: 1 }];
  assert.deepEqual(C.allocatePayment(200, invs, ['2026-11', '2026-10']).allocations.map(a => a.period), ['2026-11', '2026-10']);
});

/* ---- 🗓 The months a payment covers, chosen or named in words (v1.23.0) ---- */
// Zhi Kai: "this parent paid for 2026 oct, nov and dec which is 2 months as nov
// and december is considered one month but i have no option to attribute it that
// way when i upload pdf for tallying." The screen offered Jan + Feb 2027. Every
// family and payment below is made up.
test('months named in words are read; dates and people\'s names are not', () => {
  const w = (text, day, ignore) => C.monthsInWords(text, day || '2026-11-16', ignore);
  assert.deepEqual(w('Tessa ONG Oct Nov Dec'), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(w('Oct, Nov and Dec fees'), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(w('OCT-DEC'), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(w('October to December 2026'), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(w('NOVDEC26'), ['2026-11', '2026-12']);
  assert.deepEqual(w('Sept/Oct tuition'), ['2026-09', '2026-10']);
  // The year is the one nearest the payment, unless it is typed.
  assert.deepEqual(w('Nov Dec', '2027-01-04'), ['2026-11', '2026-12']);
  assert.deepEqual(w('Jan Feb', '2026-12-28'), ['2027-01', '2027-02']);
  assert.deepEqual(w('Jan to Dec', '2026-12-28'), Array.from({ length: 12 }, (_, i) => '2027-' + String(i + 1).padStart(2, '0')));
  assert.deepEqual(w('Nov Dec Jan 27', '2026-11-16'), ['2026-11', '2026-12', '2027-01']);
  assert.deepEqual(w('Dec 26 Jan | Dec 26 Jan', '2026-12-16'), ['2026-12', '2027-01'], 'a reference printed twice is read once');
  assert.deepEqual(w('Oct 26 Nov 26', '2026-11-16'), ['2026-10', '2026-11']);
  // Not months of fees.
  assert.deepEqual(w('Inward PayNow 16 Nov 2026 SGD 410'), []);
  assert.deepEqual(w('16NOV 20261116DBSSSGSG 00000'), []);
  assert.deepEqual(w('VALUE DATE NOV 16 2026'), []);
  assert.deepEqual(w('MAY TAN'), []);
  assert.deepEqual(w('May fee', '2027-05-03'), ['2027-05']);
  assert.deepEqual(w('April Oct', '2026-11-16', ['April Lim']), ['2026-10'], 'a name in the family is not a month');
  assert.deepEqual(w('DECOR MARKET OCTOPUS JANET'), []);
});

const PICK_FAM = { id: 'p', code: 'T6W2QX', parentName: 'Ong Bee Lian', status: 'active', signUpDate: '2026-09-01', payerNames: [], paidMonths: ['2026-09'],
  students: [{ id: 'p1', name: 'Tessa Ong', status: 'active', monthlyFee: 205, startDate: '2026-09-01' }] };
const PICK_CTX = { today: '2026-12-31', settings: {}, schedule: REC_SCHEDULE };
const pickTx = x => Object.assign({ key: 'k1', date: '2026-11-16', amount: 410, payer: 'ONG BEE LIAN (LIM X)', reference: 'Tessa ONG Oct Nov Dec', description: 'Inward PayNow · Tessa ONG Oct Nov Dec · 00000 · OTHER · SGD 410' }, x || {});
const HAND = [{ period: '2026-10', date: '2026-10-05', by: 'admin@x', note: 'screenshot' }, { period: '2026-11', date: '2026-11-16' }, { period: '2026-12', date: '2026-11-16' }];
const reviewOf = (fam, tx, extra) => {
  const [t] = C.matchTransactions([pickTx(tx)], [fam], [], Object.assign({ allInvoices: [] }, PICK_CTX));
  t.familyId = t.match.familyId; Object.assign(t, extra || {});
  t.plan = C.planStatement([t], [fam], [], Object.assign({ all: true }, PICK_CTX))[0];
  return t;
};

test('"Oct Nov Dec" with two months\' money pays October and Nov–Dec, as two months', () => {
  const t = reviewOf(PICK_FAM);
  assert.equal(t.familyId, 'p');
  assert.deepEqual([t.plan.how, t.plan.exact, t.plan.text], ['named', true, 'Oct 2026 + Nov–Dec 2026']);
  assert.equal(t.plan.needsCheck, false, 'both are owed: nothing unusual to look at');
  assert.ok(C.autoTick(t, []));
});

test('the bug: with those months marked by hand the payment went to Jan + Feb; now it is suggested for the months it names', () => {
  const fam = Object.assign({}, PICK_FAM, { paidMonths: ['2026-09', ...HAND] });
  // The amount alone still says Jan + Feb, as before, but it says why to look twice.
  const blind = C.paymentPlan(410, fam, [], Object.assign({ payDay: '2026-11-16' }, PICK_CTX));
  assert.equal(blind.text, 'Jan 2027 (ahead) + Feb 2027 (ahead)');
  assert.ok(blind.needsCheck);
  assert.match(blind.notes[0], /^Oct 2026 and Nov–Dec 2026 are already marked paid by hand\. If this is that money, choose those months instead\.$/);
  const t = reviewOf(fam);
  assert.deepEqual([t.plan.how, t.plan.text], ['named', 'Oct 2026 (was marked by hand) + Nov–Dec 2026 (was marked by hand)']);
  assert.ok(t.plan.needsCheck); assert.ok(!C.autoTick(t, []), 'a person confirms it');
  // Recorded: the hand marks become this payment's, December follows November, and nothing is ahead.
  const marks = C.planMarks(t.plan, { date: t.date, amount: 410, paymentId: 'pay9', by: 'admin@x' });
  assert.deepEqual(marks.map(m => [m.period, m.amount, m.was.map(x => x.period)]), [['2026-10', 205, ['2026-10']], ['2026-11', 205, ['2026-11', '2026-12']]]);
  const after = Object.assign({}, fam, { paidMonths: C.withPlanMarks(fam.paidMonths, marks) });
  assert.deepEqual(after.paidMonths.map(x => [x.period, x.paymentId || '']), [['2026-09', ''], ['2026-10', 'pay9'], ['2026-11', 'pay9']]);
  const rec = C.familyPaymentRecord(after, [], [], { today: '2026-12-31', settings: {} });
  assert.deepEqual(['2026-10', '2026-11', '2026-12', '2027-01'].map(p => rec.months.find(m => m.period === p).key), ['hand', 'hand', 'hand', 'none']);
  assert.equal(rec.unpaidCount, 0);
  ['2026-10', '2026-11', '2026-12'].forEach(p => assert.ok(C.monthPrepaid(after, p, {}), p + ' is never invoiced'));
  assert.ok(!C.monthPrepaid(after, '2027-01', {}), 'January is invoiced as usual');
  // Undo puts the hand marks back exactly.
  assert.deepEqual(C.withoutPaymentMarks(after.paidMonths, 'pay9', marks), C.normalizePaidMonths(fam.paidMonths));
  // …but not one the office has cleared since.
  assert.deepEqual(C.withoutPaymentMarks(after.paidMonths.filter(x => x.period !== '2026-10'), 'pay9', marks).map(x => x.period), ['2026-09', '2026-11', '2026-12']);
});

test('other reasons a month is not on the list: before they joined, paused, a package; still choosable, never pre-ticked', () => {
  const cases = [
    [{ signUpDate: '2027-01-02', students: [Object.assign({}, PICK_FAM.students[0], { startDate: '2027-01-02' })] }, 'before they joined'],
    [{ status: 'paused', pauseFrom: '2026-10', pauseUntil: '2026-12' }, 'paused']
  ];
  cases.forEach(([over, why]) => {
    const t = reviewOf(Object.assign({}, PICK_FAM, over));
    assert.deepEqual([t.plan.how, t.plan.periods], ['named', ['2026-10', '2026-11']], why);
    assert.equal(t.plan.options.find(o => o.key === 'm:2026-10').why, why);
    assert.ok(!C.autoTick(t, []));
  });
});

test('choosing the months: Nov–Dec is one choice, a paid month cannot be chosen, nothing goes elsewhere', () => {
  const fam = Object.assign({}, PICK_FAM, { paidMonths: ['2026-09', { period: '2026-10', date: '2026-10-03', paymentId: 'old' }] });
  const t = reviewOf(fam);
  const opt = k => t.plan.options.find(o => o.key === k);
  assert.deepEqual(t.plan.options.slice(0, 4).map(o => o.short), ['Sep 2026', 'Oct 2026', 'Nov–Dec 2026', 'Jan 2027']);
  assert.ok(!opt('m:2026-12'), 'December is never a choice of its own');
  assert.equal(new Set(t.plan.options.map(o => o.key)).size, t.plan.options.length);
  assert.deepEqual([opt('m:2026-10').pickable, opt('m:2026-10').why], [false, 'already paid on 3 Oct 2026']);
  assert.ok(!C.autoTick(t, []));
  assert.match(t.plan.notes[0], /^The bank line names Oct 2026 \+ Nov–Dec 2026\. Oct 2026: already paid on 3 Oct 2026\.$/);
  const plan = pick => C.paymentPlan(410, fam, [], Object.assign({ pick }, PICK_CTX));
  let p = plan(['m:2026-11', 'm:2027-01']);
  assert.deepEqual([p.how, p.exact, p.text, p.needsCheck], ['chosen', true, 'Nov–Dec 2026 + Jan 2027 (ahead)', false]);
  // Too little chosen: the rest is credit, not another month.
  p = plan(['m:2026-11']);
  assert.deepEqual([p.exact, p.periods, p.diff, p.credit], [false, ['2026-11'], 205, 205]);
  // Too much chosen: the oldest is paid and the shortfall is named.
  p = plan(['m:2027-02', 'm:2026-11', 'm:2027-01']);
  assert.deepEqual([p.exact, p.periods, p.diff, p.credit], [false, ['2026-11', '2027-01'], -205, 0]);
  assert.equal(p.uncovered, 'Feb 2027 (ahead) ($205.00 still to pay)');
  // A paid month asked for anyway is refused, not swapped.
  p = plan(['m:2026-10', 'm:2026-11']);
  assert.deepEqual([p.missing, p.exact, p.periods], [['m:2026-10'], false, ['2026-11']]);
  // Nothing chosen: all credit.
  p = plan([]);
  assert.deepEqual([p.items.length, p.credit], [0, 410]);
});

test('chosen months that have an invoice pay the invoice; a small payment is a part payment on it', () => {
  const nov = Object.assign(C.buildInvoice(PICK_FAM, '2026-11', { schedule: REC_SCHEDULE, settings: {}, today: '2026-11-01' }), { status: 'sent', sentAt: 1 });
  assert.equal(nov.total, 205);
  const plan = (amt, pick) => C.paymentPlan(amt, PICK_FAM, [nov], Object.assign({ pick }, PICK_CTX));
  let p = plan(410, ['m:2026-10', 'm:2026-11']);
  assert.deepEqual([p.exact, p.allocations, p.marks.map(m => m.period)], [true, [{ invoiceId: nov.id, period: '2026-11', amount: 205 }], ['2026-10']]);
  p = plan(300, ['m:2026-10', 'm:2026-11']);
  assert.deepEqual([p.exact, p.allocations[0].amount, p.marks.map(m => m.period), p.credit, p.diff], [false, 95, ['2026-10'], 0, -110]);
  p = plan(100, ['m:2026-10']);
  assert.deepEqual([p.items.length, p.credit, p.diff], [0, 100, -105], 'a month with no invoice is paid or not: the money waits as credit');
  assert.ok(C.samePlan(plan(410, ['m:2026-10', 'm:2026-11']), plan(410, ['m:2026-11', 'm:2026-10'])));
  assert.ok(!C.samePlan(plan(410, ['m:2026-10', 'm:2026-11']), plan(300, ['m:2026-10', 'm:2026-11'])));
});

test('a choice is kept through the statement, and a later payment sees the months it took', () => {
  const mk = (key, date, amount, extra) => Object.assign({ key, date, amount, payer: 'ONG BEE LIAN', reference: '', description: 'PAYNOW', familyId: 'p', tick: true, match: { familyId: 'p', how: 'alias', confidence: 'high' } }, extra || {});
  const txs = [mk('a', '2026-11-16', 410, { pick: ['m:2026-11', 'm:2027-01'] }), mk('b', '2026-12-20', 205)];
  const plans = C.planStatement(txs, [PICK_FAM], [], PICK_CTX);
  assert.equal(plans[0].text, 'Nov–Dec 2026 + Jan 2027 (ahead)');
  assert.equal(plans[1].text, 'Oct 2026', 'October is the month left');
  assert.equal(plans[1].options.find(o => o.key === 'm:2026-11').pickable, false);
  // A month chosen for a LATER payment is not used up by an earlier one's suggestion.
  const later = [mk('a', '2026-11-16', 205), mk('b', '2026-12-20', 205, { pick: ['m:2026-10'] })];
  assert.deepEqual(C.planStatement(later, [PICK_FAM], [], PICK_CTX).map(p => p.text), ['Nov–Dec 2026', 'Oct 2026']);
  assert.deepEqual(later.slice().sort(C.planOrder).map(t => t.key), ['b', 'a'], 'and Apply uses the same order');
  // The same month chosen twice: the second is told it has gone.
  const twice = C.planStatement([mk('a', '2026-11-16', 205, { pick: ['m:2026-10'] }), mk('b', '2026-12-20', 205, { pick: ['m:2026-10'] })], [PICK_FAM], [], PICK_CTX);
  assert.deepEqual([twice[1].missing, twice[1].items.length, twice[1].missingText], [['m:2026-10'], 0, 'Oct 2026 (already paid on 16 Nov 2026)']);
  // A choice wins over a reference code that names another month.
  const coded = mk('c', '2026-11-16', 205, { pick: ['m:2026-10'], match: { familyId: 'p', how: 'reference', confidence: 'high', period: '2026-11', periods: ['2026-11'] } });
  assert.equal(C.planStatement([coded], [PICK_FAM], [], PICK_CTX)[0].text, 'Oct 2026');
});

test('a family that joined in December is offered Nov–Dec once, and years billed separately stay separate', () => {
  const fam = Object.assign({}, PICK_FAM, { signUpDate: '2026-12-02', paidMonths: [], students: [Object.assign({}, PICK_FAM.students[0], { startDate: '2026-12-02' })] });
  const o = C.planStatement([{ key: 'x', date: '2026-12-10', amount: 205, familyId: 'p', tick: true, match: {} }], [fam], [], PICK_CTX)[0];
  assert.deepEqual([o.text, o.options.filter(x => /^m:2026-1[12]/.test(x.key)).length], ['Nov–Dec 2026', 1]);
  const next = C.paymentPlan(410, fam, [], { today: '2027-12-05', settings: {}, schedule: REC_SCHEDULE, options: true });
  assert.ok(next.options.some(x => x.key === 'm:2027-11') && next.options.some(x => x.key === 'm:2027-12'), 'only the years in Settings are joined');
});

/* ---- 👋 Withdrawn students leave every class list at once (v1.15.0) ---- */
// Zhi Kai: "wayne has withdrawn but his name is still in the list. it should be
// placed in the withdrawn list and not be in the timetable or other view."
// Marking a family Withdrawn fills in this month as the last month billed, and
// that month used to keep the child in the timetable until it was over.
test('a withdrawn family leaves the timetable and every class list at once, while its last month is still billed (v1.15.0)', () => {
  const NOW = C.sgMonthKey();
  const NEXT = C.addMonths(NOW, 1);
  const PREV = C.addMonths(NOW, -1);
  const wayne = { id: 'w', parentName: 'Yap', email: 'w@x.com', status: 'withdrawn', withdrawn: true, lastMonth: NOW,
    students: [{ id: 'w1', name: 'Wayne Lee', level: 'P6', status: 'active', classes: [{ slotId: 'TUE-3', mode: 'Online' }] }] };
  const stay = { id: 's', parentName: 'Sim', email: 's@x.com', status: 'active',
    students: [{ id: 's1', name: 'Haashini', level: 'P6', status: 'active', classes: [{ slotId: 'TUE-3', mode: 'Physical' }] }] };
  const fams = [wayne, stay];
  // Billing is unchanged: the last month is still billed, nothing after it.
  assert.equal(C.familyStateIn(wayne, NOW), 'active', 'billed for the last month');
  assert.equal(C.familyIsBillable(wayne, NOW), true);
  assert.equal(C.familyIsBillable(wayne, NEXT), false);
  // Class lists: out from the moment the family is marked withdrawn.
  assert.equal(C.familyRosterState(wayne, NOW), 'withdrawn');
  assert.equal(C.familyRosterState(wayne, NEXT), 'withdrawn');
  assert.equal(C.familyRosterState(wayne, PREV), 'active', 'history: the month before still had him');
  assert.equal(C.familyRosterState(stay, NOW), 'active');
  // Notice given for a later month: still in class until that month begins.
  const LAST = C.addMonths(NOW, 3);
  const notice = Object.assign({}, wayne, { id: 'n', lastMonth: LAST });
  assert.deepEqual([NOW, C.addMonths(NOW, 2), LAST, C.addMonths(NOW, 4)].map(p => C.familyRosterState(notice, p)), ['active', 'active', 'withdrawn', 'withdrawn']);
  assert.equal(C.familyRosterState(notice, LAST, LAST), 'withdrawn', 'gone once the last month has come');
  assert.deepEqual(C.slotRoster([notice], SCHEDULE).get('TUE-3').map(r => r.name), ['Wayne Lee'], 'still in Tuesday 5 pm until then');
  assert.equal(C.withdrawnStudents([notice], SCHEDULE).length, 0, 'not on the withdrawn list yet');
  assert.equal(C.withdrawnStudents([notice], SCHEDULE, LAST).length, 1, '…and on it when the last month comes');
  // No last month at all: gone.
  assert.equal(C.familyRosterState(Object.assign({}, wayne, { lastMonth: '' }), NOW), 'withdrawn');
  assert.equal(C.familyHasWithdrawn(wayne), true);
  assert.equal(C.familyHasWithdrawn({ status: 'inactive' }), true, 'the older "Not active" too');
  assert.equal(C.familyHasWithdrawn(stay), false);
  assert.equal(C.familyHasWithdrawn(null), false);
  // The timetable: Wayne is not in Tuesday 5 pm any more; Haashini is.
  const roster = C.slotRoster(fams, SCHEDULE);
  assert.deepEqual((roster.get('TUE-3') || []).map(r => r.name), ['Haashini']);
  // The Students list: Wayne reads Withdrawn, and says why.
  const rows = C.studentRows(fams, SCHEDULE);
  assert.deepEqual(rows.map(r => r.name + ':' + r.status + ':' + r.withdrawnBy), ['Wayne Lee:left:family', 'Haashini:active:']);
  assert.equal(C.studentStatusLabel('left'), 'Withdrawn');
  assert.equal(C.studentStatusLabel('paused'), 'Paused');
  assert.equal(C.studentStatusLabel('odd'), 'Active');
  // Statistics this month: Wayne is not counted as a student, but the money
  // his family still pays for its last month is still collected.
  const inv = { familyId: 'w', period: NOW, status: 'sent', total: 148, paid: 148, lines: [{ studentId: 'w1', slotId: 'TUE-3', mode: 'Online', kind: 'class', amount: 148 }] };
  const st = C.familyStats(fams, { schedule: REC_SCHEDULE, period: NOW, invoices: [inv] });
  assert.deepEqual([st.families, st.students], [1, 1], 'only Haashini\'s family');
  assert.equal(st.collected, 148, 'the last month\'s fee is still collected');
  // …and seen from a later month, the month he was billed for keeps him.
  const later = C.familyStats(fams, { schedule: REC_SCHEDULE, period: NOW, invoices: [inv], today: NEXT + '-02' });
  assert.equal(later.students, 2);
  // Statistics categories (click a tile) match the tiles.
  assert.deepEqual(C.categoryStudents(fams, 'all', { schedule: REC_SCHEDULE, period: NOW }).map(r => r.name), ['Haashini']);
  // Announcements: not an active family; listed under Withdrawn.
  const today = NOW + '-16';
  const aud = s => C.announceAudience(fams, { status: s }, { schedule: REC_SCHEDULE, invoices: [], payments: [], today }).rows.map(r => r.familyId).join('');
  assert.deepEqual([aud('active'), aud('withdrawn'), aud('all')], ['s', 'w', 'sw']);
});

test('the withdrawn list: whole families and single children, newest first; restore and withdraw say what they change (v1.15.0)', () => {
  const NOW = C.sgMonthKey();
  const wayne = { id: 'w', parentName: 'Yap', code: 'AB12CD', status: 'withdrawn', lastMonth: NOW,
    students: [{ id: 'w1', name: 'Wayne Lee', level: 'P6', status: 'active', classes: [{ slotId: 'TUE-3', mode: 'Online' }] }] };
  const older = { id: 'o', parentName: 'Ong', status: 'withdrawn', lastMonth: '2026-01',
    students: [{ id: 'o1', name: 'Olivia', level: 'P5', status: 'active', classes: [] }] };
  const sibs = { id: 'b', parentName: 'Bala', status: 'active',
    students: [{ id: 'b1', name: 'Ben', level: 'P4', status: 'left', classes: [{ slotId: 'WED-1', mode: 'Online' }] },
      { id: 'b2', name: 'Bea', level: 'P6', status: 'active', classes: [{ slotId: 'TUE-3', mode: 'Physical' }] }] };
  const empty = { id: 'e', parentName: 'Eng', status: 'inactive', students: [] };
  const list = C.withdrawnStudents([wayne, older, sibs, empty], SCHEDULE);
  assert.deepEqual(list.map(r => (r.name || '(' + r.parentName + ')') + ':' + r.by), ['Wayne Lee:family', 'Olivia:family', '(Eng):family', 'Ben:student'],
    'newest last month first; a family with no child still listed');
  assert.equal(list[0].lastMonthLabel, C.periodLabel(NOW));
  assert.equal(list[0].classes.length, 1);
  assert.ok(list[0].classes[0].startsWith('Tue'), list[0].classes[0]);
  assert.equal(list[3].siblingsStaying, 1, 'Bea stays');
  assert.equal(C.withdrawnBy(sibs, sibs.students[0]), 'student');
  assert.equal(C.withdrawnBy(sibs, sibs.students[1]), '');
  assert.equal(C.studentHasWithdrawn(wayne, wayne.students[0]), true);
  assert.equal(C.studentHasWithdrawn(sibs, sibs.students[1]), false);
  // Restore a whole family: active again, no last month; a child who had left
  // on their own stays left unless they are the one restored.
  const r1 = C.restorePlan(wayne, 'w1');
  assert.equal(r1.changed, true);
  assert.deepEqual([r1.family.status, r1.family.withdrawn, r1.family.lastMonth], ['active', false, '']);
  assert.match(r1.text, /Yap's family is active again/);
  assert.equal(C.slotRoster([r1.family], SCHEDULE).get('TUE-3')[0].name, 'Wayne Lee', 'back in the timetable');
  const mixed = { id: 'm', parentName: 'Mak', status: 'withdrawn', lastMonth: NOW,
    students: [{ id: 'm1', name: 'Max', status: 'left', classes: [] }, { id: 'm2', name: 'Mia', status: 'active', classes: [] }] };
  assert.deepEqual(C.restorePlan(mixed, 'm2').family.students.map(s => s.status), ['left', 'active']);
  assert.deepEqual(C.restorePlan(mixed, 'm1').family.students.map(s => s.status), ['active', 'active']);
  // Restore one child: the family is untouched.
  const r2 = C.restorePlan(sibs, 'b1');
  assert.deepEqual(r2.family.students.map(s => s.status), ['active', 'active']);
  assert.equal(r2.family.status, 'active');
  assert.match(r2.text, /Ben is back in 1 class/);
  assert.equal(C.restorePlan(sibs, 'b2').changed, false, 'already active');
  // The input is never changed.
  assert.equal(sibs.students[0].status, 'left');
  assert.equal(wayne.status, 'withdrawn');
  // Withdraw from a class list: the only child → the whole family, billed to this month.
  const solo = { id: 's', parentName: 'Sim', status: 'active', students: [{ id: 's1', name: 'Haashini', status: 'active', classes: [] }] };
  const w1 = C.withdrawPlan(solo, 's1');
  assert.deepEqual([w1.whole, w1.changed, w1.family.status, w1.family.withdrawn, w1.family.lastMonth], [true, true, 'withdrawn', true, NOW]);
  assert.match(w1.text, /whole family is marked Withdrawn/);
  assert.equal(C.withdrawPlan(solo, 's1', '2027-02').family.lastMonth, '2027-02');
  assert.equal(C.withdrawPlan(wayne, 'w1').changed, false, 'already withdrawn');
  // …a child with a sister staying → only that child.
  const two = { id: 't', parentName: 'Tan', status: 'active', students: [{ id: 't1', name: 'Tom', status: 'active', classes: [] }, { id: 't2', name: 'Tia', status: 'active', classes: [] }] };
  const w2 = C.withdrawPlan(two, 't1');
  assert.deepEqual([w2.whole, w2.family.status, w2.family.students.map(s => s.status).join()], [false, 'active', 'left,active']);
  assert.match(w2.text, /Tom is withdrawn; Tia stays in their classes/);
  assert.equal(C.withdrawPlan(two, 'nobody').changed, false);
  // A child withdrawn on their own is not billed; the sister still is.
  assert.deepEqual(C.activeStudents(C.normalizeFamily(w2.family)).map(s => s.name), ['Tia']);
});

/* ───────── v1.18.0: package invoices and the package offer ───────── */
test('package months: one per invoice month, November – December 2026 counts once', () => {
  const pk = (a, b, extra) => Object.assign({}, SF_FAMS[1], { paymentType: 'package', packageStart: a, packageEnd: b }, extra || {});
  assert.deepEqual(C.packageMonths(pk('2027-01-01', '2027-06-30'), {}), ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06']);
  assert.deepEqual(C.packageMonths(pk('2026-11-01', '2027-02-28'), {}), ['2026-11', '2027-01', '2027-02'], 'December is paid with November');
  assert.deepEqual(C.packageMonths(pk('2026-12-01', '2027-01-31'), {}), ['2026-11', '2027-01'], 'a package starting in December is billed under November');
  assert.deepEqual(C.packageMonths(pk('2026-11-01', '2027-02-28'), { combinedMonths: [] }).length, 4, 'without the setting every month counts');
  assert.deepEqual(C.packageMonths(pk('', ''), {}), []);
  assert.deepEqual(C.packageMonths(pk('2027-06-01', '2027-01-01'), {}), [], 'end before start');
  assert.equal(C.packageRangeLabel(pk('2027-01-01', '2027-06-30'), {}), 'January – June 2027 (6 months)');
});

test('the package offer is kept on the family: free printed PSLE papers, 8% off, or nothing', () => {
  assert.equal(C.normalizeFamily({ packagePerk: 'papers' }).packagePerk, 'papers');
  assert.equal(C.normalizeFamily({ packagePerk: 'discount' }).packagePerk, 'discount');
  assert.equal(C.normalizeFamily({ packagePerk: 'gold' }).packagePerk, '', 'unknown offers are dropped');
  assert.equal(C.normalizeFamily({}).packagePerk, '', 'older families have none');
  assert.equal(C.PACKAGE_DISCOUNT_PERCENT, 8);
  assert.equal(C.packagePerkText({ paymentType: 'package', packagePerk: 'discount' }), '🏷 8% off');
  assert.equal(C.packagePerkText({ paymentType: 'package', packagePerk: 'papers' }), '📚 Free PSLE papers');
  assert.equal(C.packagePerkText({ paymentType: 'monthly', packagePerk: 'papers' }), '', 'only on a package');
});

test('a package invoice: every class × months, 8% off the tuition, or a FREE line for the PSLE papers', () => {
  const S = REC_SCHEDULE;
  const base = Object.assign({}, SF_FAMS[1], { paymentType: 'package', packageStart: '2027-01-01', packageEnd: '2027-06-30' });
  // 8% off: Ben $180 + Bea $220 a month, six months = $2,400; 8% = $192.
  let pk = C.packageInvoiceLines(Object.assign({}, base, { packagePerk: 'discount' }), { schedule: S, settings: {} });
  assert.deepEqual(pk.issues, []);
  assert.equal(pk.count, 6);
  assert.deepEqual(pk.lines.map(l => l.kind), ['class', 'class', 'discount']);
  assert.deepEqual(pk.lines.map(l => l.amount), [1080, 1320, -192]);
  assert.match(pk.lines[0].detail, /6 months × \$180\.00/);
  assert.match(pk.lines[0].detail, /Jan–Jun 2027/);
  assert.match(pk.lines[2].detail, /8% off the tuition fees of \$2,?400\.00/);
  assert.ok(pk.lines.every(l => l.prefill && l.pkg && !l.forPeriod), 'package lines never pay a single month');
  assert.equal(pk.total, 2208);
  assert.equal(pk.title, 'Package: January – June 2027 (6 months)');
  assert.match(pk.note, /8% off/);
  // Free printed PSLE papers: full fees, and a FREE line.
  pk = C.packageInvoiceLines(Object.assign({}, base, { packagePerk: 'papers' }), { schedule: S, settings: {} });
  assert.deepEqual(pk.lines.map(l => l.kind), ['class', 'class', 'perk']);
  assert.equal(pk.total, 2400);
  const free = pk.lines[2];
  assert.equal(free.amount, 0);
  assert.equal(C.lineAmountText(free), 'FREE');
  assert.equal(C.lineAmountText(pk.lines[0]), C.money(1080));
  assert.match(pk.note, /printed PSLE papers/);
  // A standing discount comes first, and the 8% is taken off what is left.
  pk = C.packageInvoiceLines(Object.assign({}, base, { packagePerk: 'discount', discount: { kind: 'amount', value: 100, label: 'Sibling discount' } }), { schedule: S, settings: {} });
  assert.deepEqual(pk.lines.map(l => l.amount), [1080, 1320, -100, -184]);
  // Hardcopy printing is charged per month when a fee is set.
  pk = C.packageInvoiceLines(Object.assign({}, base, { packagePerk: 'papers', hardcopy: true, address: '1 Road' }), { schedule: S, settings: { hardcopyFee: 10 } });
  assert.equal(pk.lines.find(l => l.kind === 'hardcopy').amount, 60);
  // No dates: nothing to bill, and the reason.
  pk = C.packageInvoiceLines(Object.assign({}, base, { packageStart: '', packageEnd: '' }), { schedule: S, settings: {} });
  assert.equal(pk.lines.length, 0);
  assert.match(pk.issues[0], /start and end dates/);
});

test('a package invoice draft saves as a custom invoice, keeps the FREE line, and the parent sees FREE', () => {
  const S = REC_SCHEDULE;
  const fam = Object.assign({}, SF_FAMS[1], { paymentType: 'package', packageStart: '2027-01-01', packageEnd: '2027-03-31', packagePerk: 'papers' });
  const { draft, info } = C.packageInvoiceDraft(fam, { tag: 'PK3A9', today: '2026-12-20', schedule: S, settings: {} });
  assert.equal(draft.custom, true);
  assert.equal(draft.title, 'Package: January – March 2027 (3 months)');
  assert.equal(info.count, 3);
  const res = C.invoiceFromDraft(draft);
  assert.ok(res.ok, res.errors.join('; '));
  assert.equal(res.fields.total, 1200);
  assert.equal(res.fields.feesFrom, '', 'it does not stand for one month');
  assert.ok(res.fields.lines.some(l => l.kind === 'perk' && l.amount === 0 && l.desc === 'Printed PSLE papers'), 'the FREE line is kept');
  const inv = Object.assign({ id: draft.id, custom: true, paid: 0, status: 'draft' }, res.fields);
  const pub = C.publicInvoiceDoc(inv, {});
  assert.equal(pub.lines.find(l => l.desc === 'Printed PSLE papers').kind, 'perk');
  assert.ok(pub.lines.every(l => typeof l.kind === 'string'), 'no undefined values go to Firestore');
  const mail = C.invoiceEmail(inv, {}, { payUrl: 'https://polymathlc.com.sg/pay/?i=x' });
  assert.match(mail.html, /Printed PSLE papers[\s\S]*FREE/);
  assert.match(mail.text, /Printed PSLE papers \(Free with the package\): FREE/);
});

/* ─── 🔔 Fees autopilot v2 (core 1.19.0) ─── */
test('autopilot v2 settings start off and stay in range', () => {
  const s = C.normalizeSettings({});
  assert.deepEqual([s.autoRemind, s.remindAfterDays, s.maxReminders, s.statementFreshDays, s.autoWhatsapp], ['off', 3, 3, 7, 'noEmail']);
  const t = C.normalizeSettings({ autoRemind: 'yes', remindAfterDays: 0, maxReminders: 99, statementFreshDays: -4, autoWhatsapp: 'x' });
  assert.deepEqual([t.autoRemind, t.remindAfterDays, t.maxReminders, t.statementFreshDays, t.autoWhatsapp], ['off', 0, 6, 1, 'noEmail']);
  assert.equal(C.normalizeSettings({ remindAfterDays: '' }).remindAfterDays, 3);
});
test('statementCheck: only applied statements count, and only recent ones', () => {
  assert.equal(C.statementCheck([], '2027-03-12').key, 'none');
  assert.equal(C.statementCheck([{ to: '2027-03-11' }], '2027-03-12').key, 'none', 'uploaded but not applied');
  const fresh = C.statementCheck([{ to: '2027-02-20', appliedAt: 1 }, { to: '2027-03-11', appliedAt: 1 }], '2027-03-12');
  assert.deepEqual([fresh.ok, fresh.to, fresh.age], [true, '2027-03-11', 1]);
  assert.match(fresh.text, /yesterday/);
  const stale = C.statementCheck([{ to: '2027-03-01', appliedAt: 1 }], '2027-03-12', { statementFreshDays: 7 });
  assert.deepEqual([stale.ok, stale.key, stale.age], [false, 'stale', 11]);
});
test('autoReminderPlan: overdue past the grace days, channels by setting, holds and the statement rule', () => {
  const fams = [{ id: 'a', email: 'a@x.com', whatsapp: '91234567' }, { id: 'b', email: '', whatsapp: '98765432' }, { id: 'c', email: '', whatsapp: '' }];
  const inv = (id, fam, extra) => Object.assign({ id, familyId: fam, parentName: id, total: 100, paid: 0, sentAt: 1, dueDate: '2027-03-08' }, extra || {});
  const invoices = [inv('A', 'a'), inv('B', 'b'), inv('C', 'c'), inv('late2', 'a', { dueDate: '2027-03-10' }), inv('draft', 'a', { sentAt: 0 }), inv('void', 'a', { status: 'void' }), inv('part', 'a', { paid: 40 })];
  const statements = [{ to: '2027-03-11', appliedAt: 1 }];
  const p = C.autoReminderPlan({ invoices, families: fams, statements, settings: {}, today: '2027-03-12' });
  assert.deepEqual(p.due.map(r => r.inv.id), ['A', 'B', 'part'], 'late2 is only 2 days late; a draft was never sent');
  assert.deepEqual(p.due.find(r => r.inv.id === 'B').phone, '6598765432');
  assert.deepEqual(p.due.find(r => r.inv.id === 'A').phone, '', 'noEmail: a family with email is emailed only');
  assert.equal(p.due.find(r => r.inv.id === 'part').owe, 60);
  assert.deepEqual(p.held.map(h => h.inv.id + ':' + h.why), ['C:contact']);
  assert.equal(p.owed, 260);
  const all = C.autoReminderPlan({ invoices, families: fams, statements, settings: { autoWhatsapp: 'all' }, today: '2027-03-12' });
  assert.equal(all.due.find(r => r.inv.id === 'A').phone, '6591234567');
  const off = C.autoReminderPlan({ invoices, families: fams, statements, settings: { autoWhatsapp: 'off' }, today: '2027-03-12' });
  assert.ok(!off.due.some(r => r.inv.id === 'B'), 'no WhatsApp allowed and no email: held');
  // The statement must reach past the due date.
  const early = C.autoReminderPlan({ invoices, families: fams, statements: [{ to: '2027-03-07', appliedAt: 1 }], settings: {}, today: '2027-03-12' });
  assert.equal(early.due.length, 0);
  assert.equal(early.waiting.length, 3);
  // A custom invoice with its own contacts uses those.
  const custom = C.invoiceContacts({ custom: true, emails: ['own@x.com'], whatsapp: '6581112222' }, fams[0]);
  assert.deepEqual(custom, { emails: ['own@x.com'], phone: '6581112222' });
});
test('nextInvoicePeriod skips a month paid with the one before', () => {
  assert.equal(C.nextInvoicePeriod('2026-11-20', {}), '2027-01', 'December 2026 is paid with November');
  assert.equal(C.nextInvoicePeriod('2027-03-01', {}), '2027-03');
  assert.equal(C.nextInvoicePeriod('2027-03-02', {}), '2027-04');
});
test('the sender phone gets the invoice in words, with the link to the QR', () => {
  const inv = { parentName: 'Mrs Tan', total: 220, paid: 0, reference: 'PLC AB2CD3 MAR27', period: '2027-03', dueDate: '2027-03-08', lines: [{ studentName: 'Jun Wei', desc: 'P5 Science', amount: 220 }] };
  const t = C.whatsappInvoiceText(inv, {}, 'https://polymathlc.com.sg/pay/?i=abc', { textOnly: true });
  assert.doesNotMatch(t, /picture/);
  assert.match(t, /reference \*PLC AB2CD3 MAR27\*/);
  assert.match(t, /pay\/\?i=abc&save=1/);
  assert.match(C.whatsappInvoiceText(inv, {}, 'https://polymathlc.com.sg/pay/?i=abc'), /picture/, 'the office\'s own button still pastes the picture');
});
