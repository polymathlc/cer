'use strict';
// The centre's "new order" email (order-alert.js) and who may use the shop's admin side.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { createService, SHOP_ADMINS, LIMITS } = require('../service');
const { createRepository } = require('../repository');
const { ALERT_EMAILS, alertMailId, orderAlertMail } = require('../order-alert');

const NOW = Date.UTC(2026, 11, 22, 9);
const SHOT = 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/shop-orders%2FPAYNWA%2Freceipt-1.jpg?alt=media&token=abc';
const order = (overrides = {}) => ({
  code: 'PAYNWA', reference: 'PLC PAYNWA', status: 'pending',
  items: [{ productId: 'book', sku: 'SCI-P5', name: 'P5 Science Notes', price: 18.5, qty: 2, lineTotal: 37 }],
  subtotal: 37, deliveryFee: 0, total: 37,
  customer: { name: 'Pay Now Parent', phone: '8123 4567', email: 'paynow@example.test' },
  fulfilment: 'collect', address: '', note: '', receiptUrl: '', createdAt: NOW, ...overrides
});

function database(seed = {}) {
  const rows = new Map(Object.entries(seed));
  let failures = 0;
  const snapshot = ref => ({ exists: rows.has(ref.path), data: () => structuredClone(rows.get(ref.path)) });
  const tx = {
    getAll: async (...refs) => refs.map(snapshot),
    set: (ref, data) => rows.set(ref.path, data),
    create: (ref, data) => { if (rows.has(ref.path)) throw new Error('Already exists'); rows.set(ref.path, data); }
  };
  return { rows, failOnce: () => { failures = 1; },
    collection: name => ({ doc: id => ({ path: name + '/' + id, id }) }),
    runTransaction: async action => { if (failures) { failures--; throw new Error('unavailable'); } return action(tx); } };
}
function harness(seed) {
  const db = database(seed), logs = [];
  const service = createService({ repository: createRepository(db, { fromMillis: value => value }), stripe: {}, now: () => NOW, report: code => logs.push(code) });
  return { db, logs, placed: service.orderPlaced, mails: () => [...db.rows.keys()].filter(key => key.startsWith('mail/')) };
}

test('a PayNow order emails both inboxes once and says to check the payment', async () => {
  const h = harness();
  assert.equal(await h.placed('PAYNWA', order({ receiptUrl: SHOT })), 'sent');
  assert.equal(await h.placed('PAYNWA', order({ receiptUrl: SHOT })), 'already');
  assert.deepEqual(h.mails(), ['mail/polymath-shop-order-PAYNWA-admin']);
  const mail = h.db.rows.get('mail/' + alertMailId('PAYNWA'));
  assert.deepEqual(mail.to, ['chungzhikai@gmail.com', 'admin@polymathlc.com.sg']);
  assert.equal(mail.from, 'Polymath Learning Centre <admin@polymathlc.com.sg>');
  assert.equal(mail.replyTo, 'paynow@example.test');
  assert.equal(mail.message.subject, 'New order PAYNWA: $37.00 (PayNow: check payment) from Pay Now Parent');
  assert.match(mail.message.text, /Check the bank for "PLC PAYNWA", then tap Mark paid/);
  assert.match(mail.message.text, /Placed: 22 Dec 2026.*5:00/);
  assert.match(mail.message.text, /2 x P5 Science Notes \(SCI-P5\) {2}\$37\.00/);
  assert.ok(mail.message.text.includes('Payment screenshot: ' + SHOT));
  assert.match(mail.message.text, /products\/#admin/);
});

test('a card order says it is paid, with the delivery address and any stock problem', () => {
  const mail = orderAlertMail('CARDAB', order({ code: 'CARDAB', reference: 'PLC CARDAB', status: 'paid', payment: 'card', stripeSessionId: 'cs_test_1',
    fulfilment: 'delivery', address: '1 Road', deliveryFee: 4.5, total: 41.5, stockShort: [{ productId: 'book' }], paymentChecks: ['amount-mismatch'] }), { now: NOW });
  assert.match(mail.message.subject, /^New order CARDAB: \$41\.50 \(Paid by card\)/);
  assert.match(mail.message.text, /Deliver to: 1 Road/);
  assert.match(mail.message.text, /Delivery fee {2}\$4\.50/);
  assert.match(mail.message.text, /not enough stock for 1 product /);
  assert.match(mail.message.text, /payment did not match/);
});

test('an order that only claims to be paid is still sent to be checked', () => {
  for (const claim of [{ status: 'paid' }, { payment: 'card' }, { status: 'paid', payment: 'card' }])
    assert.match(orderAlertMail('PAYNWA', order(claim), { now: NOW }).message.subject, /PayNow: check payment/);
});

test('nothing the buyer typed can add a recipient, markup, a header line or a strange link', () => {
  const mail = orderAlertMail('PAYNWA', order({ to: ['x@example.test'], customer: { name: '<b>Eve</b>\r\nBcc: x@example.test', phone: { a: 1 }, email: 'nope' },
    note: 'a & <script>' + 'z'.repeat(5000), receiptUrl: 'https://evil.example/login' }), { now: NOW });
  assert.deepEqual(mail.to, [...ALERT_EMAILS]);
  assert.equal(mail.cc, undefined);
  assert.equal(mail.replyTo, 'admin@polymathlc.com.sg');
  assert.ok(!/[\r\n]/.test(mail.message.subject));
  assert.ok(!mail.message.html.includes('<script>') && !mail.message.html.includes('<b>Eve</b>'));
  assert.ok(!(mail.message.html + mail.message.text).includes('evil.example'));
  assert.ok(mail.message.text.length < 2500);
});

test('things that are not orders send nothing, and the daily limit holds', async () => {
  const h = harness({ ['shop_checkout_limits/order-alert-' + Math.floor(NOW / 86400000)]: { count: LIMITS.alertDay - 1 } });
  for (const [code, row] of [['bad/code', order()], ['PAYNWA', null], ['PAYNWA', {}], ['PAYNWA', order({ items: 'x' })], ['PAYNWA', order({ status: 'cancelled' })]])
    assert.equal(await h.placed(code, row), 'not-an-order');
  assert.equal(await h.placed('PAYNWA', order()), 'sent');
  assert.equal(await h.placed('PAYNWB', order()), 'daily-limit');
  assert.equal(h.mails().length, 1);
  assert.ok(h.logs.includes('shop-order-alert-daily-limit'));
});

test('a storage failure is thrown so the event comes back, and then sends one email', async () => {
  const h = harness();
  h.db.failOnce();
  await assert.rejects(h.placed('PAYNWA', order()), /unavailable/);
  assert.equal(await h.placed('PAYNWA', order()), 'sent');
  assert.equal(h.mails().length, 1);
});

test('Firestore starts the alert for new orders only, and tries a failed one again', () => {
  const source = readFileSync(path.join(__dirname, '../index.js'), 'utf8');
  const block = source.slice(source.indexOf('exports.shopOrderAlert'), source.indexOf('exports.createScheduleCheckout'));
  assert.match(block, /onDocumentCreated\(\{ document: 'shop_orders\/\{code\}'/);
  assert.match(block, /retry: true/);
});

test('the page and the server let in the same shop admins', () => {
  const page = readFileSync(path.join(__dirname, '../../../products/index.html'), 'utf8');
  const list = /const ADMIN_EMAILS = \[([^\]]+)\]/.exec(page)[1].match(/[^'\s,]+@[^'\s,]+/g);
  assert.deepEqual(list, [...SHOP_ADMINS]);
  assert.deepEqual([...SHOP_ADMINS], ['chungzhikai@gmail.com', 'admin@polymathlc.com.sg']);
});
