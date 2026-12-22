// 🛒 Who can open Orders on /products, and that a buyer's PayNow order is saved the way
// shopOrderAlert expects, in a real browser. Nothing leaves the machine: Firebase is the
// in-memory stand-in and every other address is refused.
//
//   node tools/products-admin-browser.mjs      (PW=<playwright index.mjs>)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const runtime = process.env.PW || '/opt/node22/lib/node_modules/playwright/index.mjs';
const { chromium, devices } = await import(runtime.startsWith('file:') ? runtime : pathToFileURL(runtime).href);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { orderAlertMail } = createRequire(import.meta.url)('../shop-function/functions/order-alert.js');
const SHOTS = process.env.PRODUCTS_SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const fakeFirebase = fs.readFileSync(path.join(root, 'tools/online-portal-fake-firebase.js'), 'utf8');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let file = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (file.startsWith(root) && fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch();
let passed = 0;
const ok = name => { passed += 1; console.log('ok - ' + name); };

const docs = {
  'shop_products/p1': { name: 'P5 Science Revision Pack', price: 25, quantity: 10, active: true, images: [], createdAt: 2 },
  'shop_settings/config': { deliveryFee: 0 },
  'shop_orders/TESTAB': { code: 'TESTAB', reference: 'PLC TESTAB', status: 'pending', total: 25, subtotal: 25, deliveryFee: 0,
    items: [{ productId: 'p1', name: 'P5 Science Revision Pack', sku: '', price: 25, qty: 1, lineTotal: 25 }],
    customer: { name: 'Sample Parent', phone: '80000000', email: 'parent@example.com' }, fulfilment: 'collect', address: '', note: '', createdAt: 1000 }
};
async function open(user, options = { viewport: { width: 1280, height: 900 } }, hash = '') {
  const context = await browser.newContext(Object.assign({ serviceWorkers: 'block' }, options));
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.fulfill({ status: 404, body: '' }));
  await context.route(/gstatic\.com\/firebasejs\/.*\.js/, r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await context.route(/gstatic\.com\/firebasejs\/.*firebase-app-compat\.js/, r => r.fulfill({ contentType: 'text/javascript', body: fakeFirebase }));
  await context.addInitScript(([u, d]) => { window.__initialUser = u; window.__initialDocs = d; }, [user, docs]);
  const page = await context.newPage();
  const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  await page.goto(BASE + '/products/' + hash);
  await page.waitForSelector('#grid .card', { timeout: 10000 });
  await page.waitForTimeout(300);
  return { context, page, dialogs };
}
const account = (email, emailVerified = true) => ({ uid: 'u-' + email, email, emailVerified, displayName: 'Test' });

for (const email of ['chungzhikai@gmail.com', 'admin@polymathlc.com.sg']) {
  const { context, page } = await open(account(email));
  await page.waitForSelector('#admin-tabs:not(.hidden)', { timeout: 5000 });
  await page.click('#admin-tabs .tab[data-view="orders"]');
  const text = await page.locator('#orders-list').innerText();
  assert.match(text, /TESTAB/);
  assert.match(text, /Sample Parent/);
  assert.match(await page.locator('#admin-chip').innerText(), new RegExp(email.replace(/\./g, '\\.')));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'orders-' + email.split('@')[0] + '.png') });
  await context.close();
  ok(email + ' opens Orders and sees the order');
}
for (const [name, user] of [['another account', account('someone@example.com')], ['an unconfirmed admin address', account('admin@polymathlc.com.sg', false)], ['a visitor', null]]) {
  const { context, page } = await open(user);
  assert.ok(await page.locator('#admin-tabs').evaluate(el => el.classList.contains('hidden')), name + ' has no admin tabs');
  assert.ok(!(await page.locator('body').innerText()).includes('TESTAB'), name + ' sees no order');
  await context.close();
  ok(name + ' cannot open Orders');
}
{
  const { context, page, dialogs } = await open(account('someone@example.com'), undefined, '#admin');
  assert.match(dialogs.join(' '), /someone@example\.com is not an admin account/);
  await context.close();
  ok('signing in at #admin with another account is refused by name');
}
{
  const { context, page } = await open(null, devices['iPhone 13']);
  const saved = await page.evaluate(async () => {
    const code = newOrderCode();
    checkout = { code, reference: buildRef('PLC', code), total: 50, subtotal: 50, deliveryFee: 0, ful: 'collect',
      items: [{ productId: 'p1', sku: '', name: 'P5 Science Revision Pack', price: 25, qty: 2, lineTotal: 50 }] };
    document.getElementById('co-name').value = 'Phone Parent';
    document.getElementById('co-phone').value = '80000001';
    document.getElementById('co-email').value = 'phone@example.com';
    document.getElementById('co-paid').click();
    await new Promise(r => setTimeout(r, 300));
    return { code, row: window.__fake.db['shop_orders/' + code] };
  });
  assert.ok(saved.row, 'the PayNow order is saved');
  const mail = orderAlertMail(saved.code, saved.row, { now: Date.now() });
  assert.ok(mail, 'and the server can write its email from it');
  assert.match(mail.message.subject, /\$50\.00 \(PayNow: check payment\) from Phone Parent/);
  await context.close();
  ok('a PayNow order placed on a phone is saved as shopOrderAlert expects');
}
await browser.close(); server.close();
console.log('# pass ' + passed);
