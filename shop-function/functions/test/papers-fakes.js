'use strict';
// A stand-in Firestore and a stand-in Stripe with a clock, for the Polymath Papers plan
// (papers-plan.test.js, and the browser walk-through in polymathlc/tutor). The Stripe half
// answers the REST calls stripe.js really makes, form bodies and all, and bills like Stripe
// does: a trial ends, a month turns, a card is refused. No network and no real money.
const { createStripe, signWebhook } = require('../stripe');

const DAY = 86400000;

function firestore(seed = {}) {
  const rows = new Map(Object.entries(seed).map(([path, data]) => [path, structuredClone(data)]));
  const snap = path => ({ exists: rows.has(path), id: path.split('/').at(-1), data: () => structuredClone(rows.get(path)) });
  const doc = path => ({
    path, collection: name => collection(path + '/' + name),
    async get() { return snap(path); },
    async set(data, options) { rows.set(path, structuredClone(options && options.merge ? { ...rows.get(path), ...data } : data)); },
    async create(data) { if (rows.has(path)) throw new Error('Already exists: ' + path); rows.set(path, structuredClone(data)); }
  });
  const collection = path => ({ doc: id => doc(path + '/' + id) });
  let line = Promise.resolve();
  return {
    rows, collection,
    runTransaction(work) {
      const run = line.then(async () => {
        const writes = [], result = await work({ get: ref => ref.get(), set: (ref, data) => { writes.push([ref, data]); } });
        for (const [ref, data] of writes) await ref.set(data);
        return result;
      });
      line = run.catch(() => {});
      return run;
    }
  };
}

function decodeForm(text) {
  const out = {};
  for (const [key, value] of new URLSearchParams(text || '')) {
    const steps = key.replace(/\]/g, '').split('[');
    let at = out;
    steps.forEach((step, i) => { if (i === steps.length - 1) at[step] = value; else at = at[step] = at[step] || {}; });
  }
  return out;
}

function stripeWithClock({ start = Date.UTC(2026, 11, 31, 1, 0, 0) } = {}) {
  let time = start, n = 0, down = false;
  const sessions = new Map(), subs = new Map(), intents = new Map(), invoices = new Map(), prices = new Map(), replies = new Map();
  const charges = [], calls = [], events = [];
  const id = kind => kind + '_' + String(++n).padStart(12, '0');
  const seconds = ms => Math.floor(ms / 1000);
  const month = ms => { const d = new Date(ms); d.setUTCMonth(d.getUTCMonth() + 1); return d.getTime(); };
  const error = (status, type, code) => ({ status, body: { error: { type, code, message: 'words that must not travel' } } });
  const ok = body => ({ status: 200, body: structuredClone(body) });
  const tell = (type, object) => { events.push({ id: id('evt'), type, data: { object: structuredClone(object) } }); };

  function charge(sub, why) {
    const invoice = { id: id('in'), object: 'invoice', subscription: sub.id, customer: sub.customer, amount_due: sub.items.data[0].price.unit_amount, status: 'open', why };
    invoices.set(invoice.id, invoice);
    sub.latest_invoice = invoice.id;
    return pay(sub, invoice, sub.default_payment_method);
  }
  function pay(sub, invoice, card) {
    const good = !/bad/.test(card);
    if (good) { invoice.status = 'paid'; charges.push({ at: time, sub: sub.id, uid: sub.metadata.uid, cents: invoice.amount_due }); sub.status = 'active'; }
    else sub.status = 'past_due';
    tell(good ? 'invoice.paid' : 'invoice.payment_failed', { ...invoice, subscription_details: { metadata: sub.metadata } });
    return good;
  }
  const priceOf = item => item.price ? prices.get(item.price) : { id: id('price'), currency: item.price_data.currency, unit_amount: Number(item.price_data.unit_amount), recurring: item.price_data.recurring };

  function route(method, path, body) {
    const [, what, key, act] = path.split('?')[0].split('/');
    if (what === 'prices' && method === 'GET') return ok({ data: [...prices.values()].filter(p => p.active && p.lookup_key === decodeForm(path.split('?')[1]).lookup_keys[0]) });
    if (what === 'prices') { const p = { id: id('price'), active: true, currency: body.currency, unit_amount: Number(body.unit_amount), recurring: body.recurring, lookup_key: body.lookup_key }; prices.set(p.id, p); return ok(p); }
    if (what === 'checkout' && !act) {
      const s = { id: id('cs_live'), object: 'checkout.session', mode: body.mode, status: 'open', payment_status: 'unpaid', metadata: body.metadata, customer: body.customer || null, subscription: null, setup_intent: null,
        expires_at: Number(body.expires_at) || seconds(time + DAY), params: body, success_url: body.success_url };
      s.url = 'https://checkout.stripe.com/c/pay/' + s.id;
      sessions.set(s.id, s);
      return ok(s);
    }
    if (what === 'checkout') {
      const [, , , sid, expire] = path.split('/'), s = sessions.get(sid);
      if (!s) return error(404, 'invalid_request_error', 'resource_missing');
      if (expire) { if (s.status !== 'open') return error(400, 'invalid_request_error', 'not_open'); s.status = 'expired'; s.url = null; }
      return ok(s);
    }
    if (what === 'setup_intents') return intents.has(key) ? ok(intents.get(key)) : error(404, 'invalid_request_error', 'resource_missing');
    if (what === 'subscriptions') {
      const sub = subs.get(key);
      if (!sub) return error(404, 'invalid_request_error', 'resource_missing');
      if (method === 'DELETE') { if (sub.status === 'canceled') return error(404, 'invalid_request_error', 'resource_missing'); sub.status = 'canceled'; tell('customer.subscription.deleted', sub); }
      if (method === 'POST') {
        if (sub.status === 'canceled') return error(400, 'invalid_request_error', 'subscription_canceled');
        if (body.cancel_at_period_end) sub.cancel_at_period_end = body.cancel_at_period_end === 'true';
        if (body.default_payment_method) sub.default_payment_method = body.default_payment_method;
        tell('customer.subscription.updated', sub);
      }
      return ok(sub);
    }
    if (what === 'invoices' && act === 'pay') {
      const invoice = invoices.get(key), sub = subs.get(invoice.subscription);
      return pay(sub, invoice, body.payment_method) ? ok(invoice) : error(402, 'card_error', 'card_declined');
    }
    return error(404, 'invalid_request_error', 'unknown_path');
  }

  async function fetchImpl(url, { method, headers, body }) {
    const path = String(url).replace('https://api.stripe.com/v1', ''), sent = decodeForm(body);
    calls.push({ method, path, body: sent, key: headers['Idempotency-Key'] || '' });
    if (down) throw new Error('unreachable');
    if (!/^Bearer sk_/.test(headers.Authorization)) return new Response('{}', { status: 401 });
    const again = headers['Idempotency-Key'], had = again && replies.get(again);
    if (had && had.body !== body) return Response.json({ error: { type: 'idempotency_error' } }, { status: 400 });
    const answer = had ? had.answer : route(method, path, sent);
    if (again && !had) replies.set(again, { body, answer });
    return Response.json(answer.body, { status: answer.status });
  }

  return {
    client: createStripe({ secretKey: 'sk_test_stand_in', fetchImpl }), fetchImpl,
    sessions, subs, charges, calls, events, prices,
    now: () => time, down(value) { down = value; },
    lastSession: () => [...sessions.values()].at(-1),
    /** The customer types a card on Stripe's page. */
    finish(sessionId, card = 'pm_good') {
      const s = sessions.get(sessionId);
      if (!s || s.status !== 'open') throw new Error('This card page is closed.');
      if (s.expires_at * 1000 <= time) { s.status = 'expired'; throw new Error('This card page has run out.'); }
      s.customer = s.customer || id('cus');
      if (s.mode === 'setup') { const intent = { id: id('seti'), payment_method: card, status: 'succeeded' }; intents.set(intent.id, intent); s.setup_intent = intent.id; s.payment_status = 'no_payment_required'; }
      else {
        const d = s.params.subscription_data, days = Number(d.trial_period_days) || 0, price = priceOf(s.params.line_items[0]);
        const sub = { id: id('sub'), object: 'subscription', status: days ? 'trialing' : 'active', customer: s.customer, created: seconds(time), metadata: d.metadata, cancel_at_period_end: false, default_payment_method: card,
          trial_end: days ? seconds(time + days * DAY) : null, current_period_start: seconds(time), current_period_end: seconds(days ? time + days * DAY : month(time)), latest_invoice: null, items: { data: [{ price }] } };
        if (!days && !charge(sub, 'first')) throw new Error('Your card was declined.');
        subs.set(sub.id, sub);
        s.subscription = sub.id;
        s.payment_status = days ? 'no_payment_required' : 'paid';
      }
      s.status = 'complete';
      tell('checkout.session.completed', s);
      return s;
    },
    /** Lets time pass, and bills what falls due on the way. */
    pass(ms) {
      const until = time + ms;
      for (;;) {
        const due = [...subs.values()].filter(s => ['trialing', 'active'].includes(s.status) && s.current_period_end * 1000 <= until).sort((a, b) => a.current_period_end - b.current_period_end)[0];
        if (!due) break;
        time = due.current_period_end * 1000;
        if (due.cancel_at_period_end) { due.status = 'canceled'; tell('customer.subscription.deleted', due); continue; }
        due.current_period_start = due.current_period_end;
        due.current_period_end = seconds(month(time));
        charge(due, 'renewal');
        tell('customer.subscription.updated', due);
      }
      time = until;
      for (const s of sessions.values()) if (s.status === 'open' && s.expires_at * 1000 <= time) { s.status = 'expired'; s.url = null; }
    }
  };
}

/** A signed webhook call, as Stripe sends it. */
function webhookCall(event, secret, now) {
  const raw = JSON.stringify(event), headers = { 'stripe-signature': signWebhook(raw, secret, Math.floor(now / 1000)) };
  return { method: 'POST', rawBody: Buffer.from(raw), get: name => headers[name.toLowerCase()] };
}
function answer() {
  return { statusCode: 200, headers: {}, body: null, set(k, v) { this.headers[k] = v; return this; }, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; }, send() { return this; } };
}

module.exports = { firestore, stripeWithClock, webhookCall, answer, DAY };
