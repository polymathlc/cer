// 🔒 The shop's new rules in a real Firestore (the emulator): a buyer can still order by
// PayNow and by card, both admins see Orders, and nobody else reads an order, a card
// checkout or a shop email. Nothing here touches mathgen--app.
//
//   npm ci --prefix shop-function/functions
//   firebase emulators:exec --only firestore --project demo-polymath-shop --config <json> "node tools/products-rules-emulator.mjs"
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { addShopRules, shopRuleTests } from './products-rules.mjs';
import { liveLikeRules } from './products-rules-fixture.mjs';

const HOST = process.env.FIRESTORE_EMULATOR_HOST, PROJECT = process.env.GCLOUD_PROJECT || 'demo-polymath-shop';
if (!HOST || !PROJECT.startsWith('demo-')) throw new Error('Run this inside the emulator, with a demo- project.');
const require = createRequire(new URL('../shop-function/functions/index.js', import.meta.url));
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { createService, SOURCE } = require('./service');
const { createRepository } = require('./repository');

const ROOT = `projects/${PROJECT}/databases/(default)`, API = `http://${HOST}/v1/${ROOT}/documents`;
let passed = 0;
const ok = name => { passed++; console.log('ok - ' + name); };
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
// The emulator accepts unsigned sign-in tokens.
const token = (uid, claims = {}) => b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({ iss: 'https://securetoken.google.com/' + PROJECT, aud: PROJECT,
  sub: uid, user_id: uid, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, auth_time: 1, firebase: { sign_in_provider: 'google.com' }, ...claims }) + '.';
const WHO = {
  visitor: null,
  'anonymous sign-in': token('anon', { firebase: { sign_in_provider: 'anonymous' } }),
  'another account': token('parent', { email: 'parent@example.com', email_verified: true }),
  'an unconfirmed admin address': token('fake', { email: 'admin@polymathlc.com.sg', email_verified: false }),
  'chungzhikai@gmail.com': token('zk', { email: 'chungzhikai@gmail.com', email_verified: true }),
  'admin@polymathlc.com.sg': token('centre', { email: 'admin@polymathlc.com.sg', email_verified: true })
};
const ADMINS = ['chungzhikai@gmail.com', 'admin@polymathlc.com.sg'], OTHERS = Object.keys(WHO).filter(who => !ADMINS.includes(who));
async function call(who, method, path, body) {
  const response = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', ...(WHO[who] ? { Authorization: 'Bearer ' + WHO[who] } : {}) }, body: body && JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
}
const get = (who, path) => call(who, 'GET', '/' + path).then(r => r.status);
const string = value => ({ stringValue: value });
// What the page's ORDERS.doc(code).set({... createdAt: serverTimestamp()}) sends.
const place = (who, code) => call(who, 'POST', ':commit', { writes: [{ update: { name: `${ROOT}/documents/shop_orders/${code}`, fields: { code: string(code), status: string('pending'), total: { integerValue: '37' },
  items: { arrayValue: { values: [{ mapValue: { fields: { name: string('Sample book'), qty: { integerValue: '1' }, lineTotal: { integerValue: '37' } } } }] } },
  customer: { mapValue: { fields: { name: string('Sample Parent'), phone: string('80000000'), email: string('parent@example.com') } } } } },
  updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }] }] });
const change = (who, code, status) => call(who, 'PATCH', `/shop_orders/${code}?updateMask.fieldPaths=status&currentDocument.exists=true`, { fields: { status: string(status) } }).then(r => r.status);
// What the Orders tab asks for.
const listOrders = (who, name = 'shop_orders', all = false) => call(who, 'POST', ':runQuery', { structuredQuery: { from: [{ collectionId: name, allDescendants: all }], ...(all ? {} : { orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }] }), limit: 200 } });
async function useRules(content) {
  const response = await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}:securityRules`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content }] } }) });
  const answer = await response.text();
  assert.ok(response.ok && !/ERROR/.test(answer), 'the rules compile: ' + answer);
}

initializeApp({ projectId: PROJECT });
const db = getFirestore();
await db.doc('shop_products/book').set({ name: 'Sample book', price: 18.5, quantity: 5, active: true });
await db.doc('shop_settings/config').set({ deliveryFee: 0 });

/* The control: with today's rules a visitor really can read an order. */
await useRules(liveLikeRules);
assert.equal((await place('visitor', 'BEFORE')).status, 200);
assert.equal(await get('visitor', 'shop_orders/BEFORE'), 200);
assert.equal((await listOrders('visitor')).status, 200);
ok('today\'s rules: a visitor can read and list orders (the problem)');

await useRules(addShopRules(liveLikeRules));

/* PayNow */
for (const [i, who] of OTHERS.entries()) assert.equal((await place(who, 'PAYNW' + i)).status, 200, who);
ok('a buyer still places a PayNow order, signed in or not');

/* Card: the real server code, with a stand-in for Stripe. */
const paid = {};
const stripe = {
  createCheckoutSession: async params => { Object.assign(paid, { id: 'cs_test_0000000001', url: 'https://checkout.stripe.com/x', status: 'complete', payment_status: 'paid', payment_intent: 'pi_1', currency: 'sgd',
    client_reference_id: params.client_reference_id, metadata: params.metadata, amount_total: params.line_items.reduce((s, l) => s + l.price_data.unit_amount * l.quantity, 0) }); return paid; },
  retrieveCheckoutSession: async () => paid
};
const service = createService({ repository: createRepository(db, Timestamp), stripe });
async function post(handler, body) {
  const headers = { origin: 'https://polymathlc.com.sg', 'content-type': 'application/json' }, res = { set() { return this; }, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ method: 'POST', body, ip: '192.0.2.1', get: name => headers[name.toLowerCase()] }, res);
  return res;
}
const started = await post(service.createCheckout, { items: [{ productId: 'book', qty: 2 }], customer: { name: 'Card Parent', phone: '80000001', email: 'card@example.com' }, fulfilment: 'collect', address: '', note: '', returnUrl: 'https://polymathlc.com.sg/products/', pageVersion: 'test' });
assert.equal(started.code, 201, JSON.stringify(started.body));
assert.equal(paid.metadata.source, SOURCE);
const card = started.body.code;
const back = await post(service.checkoutStatus, { code: card, sessionId: paid.id });
assert.equal(back.body.paid, true);
assert.equal((await db.doc('shop_products/book').get()).data().quantity, 3);
ok('a buyer still pays by card: the order is recorded and the stock taken');
for (const code of ['PAYNW0', card]) assert.equal(await service.orderPlaced(code, (await db.doc('shop_orders/' + code).get()).data()), 'sent');
ok('the new-order emails are still written, for both kinds of order');

/* Nobody else reads anything. */
const mails = [`mail/polymath-shop-order-${card}-admin`, 'mail/polymath-shop-order-PAYNW0-admin', `mail/polymath-shop-receipt-${card}-1`];
for (const path of mails) assert.ok((await db.doc(path).get()).exists, path);
for (const who of OTHERS) {
  for (const path of ['shop_orders/PAYNW0', 'shop_orders/' + card, 'shop_checkouts/' + card, ...mails]) assert.equal(await get(who, path), 403, who + ' ' + path);
  for (const name of ['shop_orders', 'shop_checkouts', 'shop_checkout_limits', 'mail']) for (const all of [false, true]) assert.equal((await listOrders(who, name, all)).status, 403, who + ' lists ' + name);
  assert.equal(await change(who, 'PAYNW0', 'paid'), 403, who);
  assert.equal((await place(who, 'PAYNW0')).status, 403, who + ' overwrites an order');
  assert.equal((await call(who, 'DELETE', '/shop_orders/PAYNW0')).status, 403, who);
  ok(who + ': cannot read, list, change or delete orders, card checkouts or their emails');
}

/* The two admins work as before. */
for (const who of ADMINS) {
  const list = await listOrders(who);
  assert.equal(list.status, 200);
  const codes = list.json.filter(row => row.document).map(row => row.document.name.split('/').at(-1));
  assert.ok(codes.includes(card) && codes.includes('PAYNW0') && codes.includes('BEFORE'), codes.join());
  assert.equal(await change(who, 'PAYNW0', who.startsWith('admin') ? 'collected' : 'paid'), 200);
  assert.equal(await get(who, mails[0]), 200);
  assert.equal(await get(who, 'shop_checkouts/' + card), 403);
  ok(who + ': sees every order, new and old, and can mark one paid');
}
assert.equal(await get('visitor', 'shop_products/book'), 200);
assert.equal(await get('visitor', 'shop_settings/config'), 200);
assert.equal(await get('visitor', 'mail/unrelated-existing-mail'), 404);
ok('the shop itself still opens for visitors');
assert.ok(shopRuleTests().length > 100);
console.log('# pass ' + passed);
process.exit(0);
