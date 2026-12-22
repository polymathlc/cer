'use strict';

// The centre's own "new order" email: every order placed on /products tells the
// two inboxes below, so a sale is never only found by opening the Orders tab.
//
// It is sent by shopOrderAlert (index.js), which Firestore starts whenever a new
// document appears in shop_orders. That is the one place every order goes through:
//   Card     finalize() writes it once Stripe says it is paid (webhook or page).
//   PayNow   the buyer's page writes it when they tap "I've paid — place order".
// So nothing depends on the buyer's page staying open after the order is saved, and
// orders placed before this existed are never emailed about.
//
// One email per order code: the mail document's id is fixed, so a repeated event, or
// a retry after a failure, finds it there and sends nothing more.
//
// Anyone can write to shop_orders (that is how PayNow orders arrive), so nothing in
// the document is trusted: the recipients are fixed here, text is clipped and
// escaped, and the screenshot link is only shown when it is a file in our own bucket.
const { SENDER_EMAIL, SENDER_NAME, validEmail, escapeHtml } = require('./receipt');

const ALERT_EMAILS = Object.freeze(['chungzhikai@gmail.com', 'admin@polymathlc.com.sg']);
const ALERT_PREFIX = 'polymath-shop-order-';
const ORDERS_URL = 'https://polymathlc.com.sg/products/#admin';
const SCREENSHOT_PREFIX = 'https://firebasestorage.googleapis.com/v0/b/mathgen--app.firebasestorage.app/o/shop-orders%2F';
const MAX_LINES = 50;
// The page's own codes are 6 characters; the same shape sendShopReceipt accepts.
const ORDER_CODE = /^[A-Z0-9]{4,12}$/;

const alertMailId = code => ALERT_PREFIX + code + '-admin';
const money = value => '$' + (Math.round((Number(value) || 0) * 100) / 100).toFixed(2);
const clip = (value, max) => {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
};
const oneLine = (value, max) => clip(value, max * 4).replace(/\s+/g, ' ').slice(0, max);
function toMillis(value, fallback) {
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}
const placedOn = ms => new Intl.DateTimeFormat('en-SG', {
  timeZone: 'Asia/Singapore', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit'
}).format(new Date(ms));

// What the centre has to do next. A card order is only called paid when it has the
// Stripe session finalize() records with it; anything else is checked by hand.
function nextStep(order, reference) {
  if (order.payment === 'card' && order.status === 'paid' && order.stripeSessionId)
    return { paid: true, tag: 'Paid by card', line: 'Paid by card through Stripe. The stock has been taken out and the buyer has been emailed a receipt.' };
  return { paid: false, tag: 'PayNow: check payment',
    line: 'The buyer says they have paid by PayNow. Check the bank for "' + reference + '", then tap Mark paid in Orders. That emails their receipt.' };
}

// The `mail` document for one new order, or null when it is not an order at all.
function orderAlertMail(code, order, { now = Date.now() } = {}) {
  if (!ORDER_CODE.test(String(code || '')) || !order || typeof order !== 'object') return null;
  if (!Array.isArray(order.items) || !order.items.length || order.status === 'cancelled') return null;
  const customer = order.customer && typeof order.customer === 'object' ? order.customer : {};
  const name = oneLine(customer.name, 80), phone = oneLine(customer.phone, 30), email = oneLine(customer.email, 254);
  const reference = oneLine(order.reference, 40) || 'PLC ' + code;
  const lines = order.items.slice(0, MAX_LINES).map(item => ({
    name: oneLine(item && item.name, 200) || 'Polymath product', sku: oneLine(item && item.sku, 60),
    qty: Math.max(0, Math.floor(Number(item && item.qty) || 0)), lineTotal: Number(item && item.lineTotal) || 0
  }));
  const more = order.items.length - lines.length;
  const fee = Number(order.deliveryFee) || 0, total = Number(order.total) || 0;
  const step = nextStep(order, reference);
  const delivery = order.fulfilment === 'delivery';
  const address = clip(order.address, 300), note = clip(order.note, 300);
  const placed = placedOn(toMillis(order.createdAt, now));
  const screenshot = typeof order.receiptUrl === 'string' && order.receiptUrl.length <= 1000
    && order.receiptUrl.startsWith(SCREENSHOT_PREFIX) && !/[\s"'<>]/.test(order.receiptUrl) ? order.receiptUrl : '';
  const warnings = [];
  if (Array.isArray(order.stockShort) && order.stockShort.length) warnings.push('There was not enough stock for ' + order.stockShort.length + (order.stockShort.length === 1 ? ' product' : ' products') + ' in this order.');
  if (Array.isArray(order.paymentChecks) && order.paymentChecks.length) warnings.push('The payment did not match the order. Compare the amount in Stripe.');

  const facts = [
    ['Order code', code], ['Reference', reference], ['Placed', placed],
    ['Name', name || '(not given)'], ['WhatsApp', phone || '(not given)'], ['Email', email || '(not given)'],
    delivery ? ['Deliver to', address || '(address not given)'] : ['Collection', 'At the centre'],
    ...(note ? [['Note', note]] : [])
  ];
  const subject = 'New order ' + code + ': ' + money(total) + ' (' + step.tag + ')' + (name ? ' from ' + name : '');
  const text = [
    'There is a new order on polymathlc.com.sg/products.', '', step.line, ...warnings.map(w => 'Please check: ' + w), '',
    ...facts.map(([label, value]) => label + ': ' + value), '',
    ...lines.map(line => line.qty + ' x ' + line.name + (line.sku ? ' (' + line.sku + ')' : '') + '  ' + money(line.lineTotal)),
    ...(more > 0 ? ['and ' + more + ' more'] : []),
    ...(fee > 0 ? ['Delivery fee  ' + money(fee)] : []), 'Total  ' + money(total), '',
    ...(screenshot ? ['Payment screenshot: ' + screenshot, ''] : []),
    'See it in Orders: ' + ORDERS_URL
  ].join('\n');

  const cell = 'padding:10px 0;border-bottom:1px solid #E5E9EE;font-size:15px;line-height:1.5;vertical-align:top';
  const box = (background, border, body) => '<div style="background:' + background + ';border:1px solid ' + border
    + ';border-radius:12px;padding:14px 18px;margin:0 0 16px;font-size:15px;line-height:1.6">' + body + '</div>';
  const html =
    '<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px 22px;color:#1A1A1A">'
    + '<p style="font-size:14px;color:#5C5C5C;margin:0 0 6px">New order on polymathlc.com.sg/products</p>'
    + '<p style="font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px">' + money(total) + ' &middot; ' + escapeHtml(code) + '</p>'
    + box(step.paid ? '#EAF7EE' : '#FFF4E0', step.paid ? '#BFE5C8' : '#FFD28A', '<b>' + escapeHtml(step.tag) + '</b><br>' + escapeHtml(step.line))
    + warnings.map(w => box('#FDECEC', '#F5B5B5', escapeHtml(w))).join('')
    + '<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 20px">'
    + facts.map(([label, value]) => '<tr><td style="padding:3px 16px 3px 0;font-size:14px;color:#6B6B6B;white-space:nowrap;vertical-align:top">' + label
      + '</td><td style="padding:3px 0;font-size:14px;font-weight:600">' + escapeHtml(value) + '</td></tr>').join('') + '</table>'
    + '<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse">'
    + lines.map(line => '<tr><td style="' + cell + '">' + line.qty + ' &times; ' + escapeHtml(line.name)
      + (line.sku ? '<br><span style="font-size:12px;color:#6B6B6B">' + escapeHtml(line.sku) + '</span>' : '')
      + '</td><td style="' + cell + ';text-align:right;white-space:nowrap">' + money(line.lineTotal) + '</td></tr>').join('')
    + (more > 0 ? '<tr><td colspan="2" style="' + cell + '">and ' + more + ' more</td></tr>' : '')
    + (fee > 0 ? '<tr><td style="' + cell + '">Delivery fee</td><td style="' + cell + ';text-align:right">' + money(fee) + '</td></tr>' : '')
    + '<tr><td style="padding:10px 0;font-size:16px;font-weight:700">Total</td><td style="padding:10px 0;text-align:right;font-size:16px;font-weight:700">' + money(total) + '</td></tr></table>'
    + (screenshot ? '<p style="font-size:14px;margin:12px 0 0"><a href="' + escapeHtml(screenshot) + '" style="color:#135E53">See the payment screenshot</a></p>' : '')
    + '<p style="margin:24px 0 0"><a href="' + ORDERS_URL + '" style="display:inline-block;background:#135E53;color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:700;padding:12px 22px;border-radius:10px">Open Orders</a></p>'
    + '</div>';

  return {
    to: [...ALERT_EMAILS],
    from: SENDER_NAME + ' <' + SENDER_EMAIL + '>',
    // Replying writes to the buyer.
    replyTo: validEmail(email) ? email : SENDER_EMAIL,
    message: { subject, text, html },
    polymathShop: { code, kind: 'order-alert' }
  };
}

module.exports = { ALERT_EMAILS, ALERT_PREFIX, alertMailId, orderAlertMail };
