'use strict';
// The Polymath Papers plan (papers-plan.js): 7 days free, then S$49.90 a month, free for
// approved students. The real service, store and Stripe client, against a stand-in Firestore
// and a stand-in Stripe with a clock (papers-fakes.js). No real card, customer or charge.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHttp, createService } = require('../service');
const P = require('../papers-plan');
const { firestore, stripeWithClock, webhookCall, answer, DAY } = require('./papers-fakes');

const ORIGIN = 'https://polymathlc.github.io', PAGE = ORIGIN + '/tutor/papers.html', SECRET = 'whsec_stand_in_secret', HOUR = 3600000;
const PEOPLE = {
  mum: { uid: 'mum1', email: 'mum@example.com', email_verified: true, firebase: { sign_in_provider: 'google.com' } },
  mumAgain: { uid: 'mum2', email: 'Mum+two@example.com', email_verified: true, firebase: { sign_in_provider: 'google.com' } },
  dad: { uid: 'dad1', email: 'dad@example.com', email_verified: false, firebase: { sign_in_provider: 'password' } },
  student: { uid: 'kid1', email: 'kid@example.com', email_verified: true, firebase: { sign_in_provider: 'google.com' } },
  pin: { uid: 'office-fam1-child1', officePass: true, officeId: 'fam1_child1', firebase: { sign_in_provider: 'custom' } },
  faker: { uid: 'office-fam1-child2', email: 'x@example.com', email_verified: true, firebase: { sign_in_provider: 'password' } },
  teacher: { uid: 'boss', email: 'chungzhikai@gmail.com', email_verified: true, firebase: { sign_in_provider: 'google.com' } },
  notTeacher: { uid: 'boss2', email: 'chungzhikai@gmail.com', email_verified: false, firebase: { sign_in_provider: 'password' } },
  guest: { uid: 'g1', firebase: { sign_in_provider: 'anonymous' } }
};
const tokenOf = name => name + '-token-' + 'x'.repeat(24);

function setup({ seed = {}, configured = true } = {}) {
  const db = firestore({ 'studentAccess/kid1': { status: 'approved' }, ...seed }), stripe = stripeWithClock(), reports = [];
  const report = code => reports.push(code);
  const papers = P.createPapersPlan({ store: P.createPapersStore(db), stripe: stripe.client, http: createHttp(report), configured, now: stripe.now, report,
    verifyIdToken: async token => { const name = token.split('-token-')[0]; if (!PEOPLE[name]) throw new Error('bad'); return PEOPLE[name]; } });
  const shop = createService({ repository: {}, stripe: stripe.client, webhookSecret: SECRET, now: stripe.now, report, planEvents: papers.planEvents });
  async function call(who, body, origin = ORIGIN) {
    const headers = { origin, 'content-type': 'application/json', ...(who ? { authorization: 'Bearer ' + tokenOf(who) } : {}) }, res = answer();
    await papers.papersPlan({ method: 'POST', body, get: name => headers[name.toLowerCase()] }, res);
    return { status: res.statusCode, ...res.body };
  }
  const status = (who, fresh = false) => call(who, { action: 'status', fresh });
  const start = async (who, over = {}) => {
    const { offer } = await status(who);
    return call(who, { action: 'start', returnUrl: PAGE, agreed: true, kind: offer && offer.kind, termsVersion: P.TERMS_VERSION, ...over });
  };
  const join = async (who, card) => { const s = await start(who); assert.equal(s.status, 200, JSON.stringify(s)); stripe.finish(s.url.split('/').at(-1), card); return status(who); };
  const send = async event => { const res = answer(); await shop.webhook(webhookCall(event, SECRET, stripe.now()), res); return { status: res.statusCode, ...res.body }; };
  const member = uid => db.rows.get('trialSettings/papersPlan/members/' + uid);
  return { db, stripe, papers, call, status, start, join, send, member, reports };
}

test('the price, the free days and the terms can be read without signing in, and say what he asked for', async () => {
  const { call } = setup();
  const { offer, ready } = await call(null, { action: 'offer' });
  assert.equal(ready, true);
  assert.deepEqual([offer.price, offer.cents, offer.currency, offer.trialDays, offer.firstCharge, offer.kind], ['S$49.90', 4990, 'sgd', 7, '7 January 2027', 'trial']);
  const all = [offer.terms.agree].concat(offer.terms.lines).join(' ');
  for (const words of ['If you do not end the subscription', 'S$49.90 (Singapore dollars) on 7 January 2027', 'every month after that until you cancel', 'Plan and billing', 'you are not charged', 'Students approved at polymathlc.com.sg/student use Papers free'])
    assert.ok(all.includes(words), words);
  assert.ok(!/refund|guarantee|19\.90|39\.90/i.test(all), 'no refund promise, no claim, neither old price');
});

test('who pays nothing: approved students, class PINs, the centre\'s staff; and who cannot pretend', async () => {
  const { status, start, stripe, member } = setup();
  assert.equal((await status('student')).access, 'student');
  assert.equal((await status('pin')).access, 'pass');
  assert.equal((await status('teacher')).access, 'staff');
  for (const who of ['student', 'pin', 'teacher']) { const s = await start(who, { kind: 'trial' }); assert.deepEqual([s.status, s.error], [409, 'free-for-you'], who); }
  assert.equal(stripe.sessions.size, 0, 'nobody free is ever sent to a card page');
  assert.equal((await status('faker')).access, 'none');
  assert.equal((await status('notTeacher')).access, 'none', 'an unconfirmed address is not the teacher');
  assert.equal((await status('guest')).status, 401);
  for (const uid of ['kid1', 'office-fam1-child1', 'boss']) assert.equal(member(uid), undefined, 'nothing is kept about somebody free');
});

test('waiting, paused and a trial link that is over are not free; a trial link still running is', async () => {
  const at = stripeWithClock().now();
  const seed = record => ({ 'studentAccess/mum1': record });
  for (const [record, access] of [[{ status: 'pending' }, 'none'], [{ status: 'revoked' }, 'none'], [{ status: ' Approved ' }, 'student'],
    [{ status: 'approved', trial: true, trialEndsAt: at + DAY }, 'student'], [{ status: 'approved', trial: true, trialEndsAt: at - 1 }, 'none'],
    [{ status: 'approved', trial: true, trialEndsAt: { toMillis: () => at + DAY } }, 'student'], [{ status: 'approved', trial: true }, 'none']])
    if (typeof (record.trialEndsAt || {}).toMillis === 'function') assert.equal(P.approvedNow(record, at), true);
    else assert.equal((await setup({ seed: seed(record) }).status('mum')).access, access, JSON.stringify(record));
});

test('starting needs the box ticked, the words that were shown, and a page of ours to come back to', async () => {
  const { start, stripe, member } = setup();
  assert.equal((await start('mum', { agreed: false })).error, 'terms-not-agreed');
  assert.equal((await start('mum', { agreed: 'true' })).error, 'terms-not-agreed');
  assert.equal((await start('mum', { termsVersion: 'older' })).error, 'offer-changed');
  assert.equal((await start('mum', { kind: 'paid' })).error, 'offer-changed');
  for (const returnUrl of ['https://evil.example/tutor/papers.html', ORIGIN + '/tutor/index.html', ORIGIN + '/tutor/papers.html/../x', 'javascript:1', '']) assert.equal((await start('mum', { returnUrl })).error, 'return-url-not-allowed', returnUrl);
  assert.equal(stripe.sessions.size, 0);
  assert.deepEqual(Object.keys(member('mum1')).sort(), ['seenAt', 'uid'], 'only that this account needs a plan');
});

test('the card page: Stripe\'s own, S$49.90 a month in Singapore dollars, 7 days free, a card always asked for', async () => {
  const { start, stripe, db } = setup();
  const s = await start('mum');
  assert.match(s.url, /^https:\/\/checkout\.stripe\.com\//);
  const { body, key } = stripe.calls.find(c => c.path === '/checkout/sessions'), price = [...stripe.prices.values()][0];
  assert.deepEqual([body.mode, body.payment_method_collection, body.subscription_data.trial_period_days, body.customer_email], ['subscription', 'always', '7', 'mum@example.com']);
  assert.deepEqual([price.unit_amount, price.currency, price.recurring.interval, price.lookup_key], [4990, 'sgd', 'month', 'polymath-papers-monthly']);
  assert.equal(body.line_items[0].price, price.id);
  assert.match(body.custom_text.submit.message, /7 days free.*charged S\$49\.90 every month/);
  assert.deepEqual([body.success_url, body.cancel_url], [PAGE + '?plan=done', PAGE + '?plan=back']);
  assert.ok(key);
  const agreed = db.rows.get('trialSettings/papersPlan/members/mum1/agreements/1');
  assert.deepEqual([agreed.version, agreed.kind, agreed.cents, agreed.agreedAt, agreed.firstChargeAt], [P.TERMS_VERSION, 'trial', 4990, stripe.now(), stripe.now() + 7 * DAY]);
  assert.match(agreed.words, /charged S\$49\.90 every month, starting on 7 January 2027/);
  assert.equal(body.metadata.terms, P.TERMS_VERSION);
});

test('nothing in the record, the logs or the answers holds a card, a key or an address', async () => {
  const { join, member, reports, stripe } = setup();
  const said = await join('mum');
  const all = JSON.stringify([member('mum1'), said, reports]);
  assert.ok(!/sk_|pm_|mum@|whsec|words that must not/.test(all), all);
  assert.ok(stripe.calls.every(c => !/card\[|number|cvc/i.test(JSON.stringify(c.body))));
});

test('7 free days, then S$49.90 on day 7 and every month: open all the way, whichever way the news comes', async () => {
  const { join, status, stripe, member } = setup();
  const s = await join('mum');
  assert.deepEqual([s.access, s.plan.state, s.plan.untilWords, s.plan.ending], ['member', 'trial', '7 January 2027', false]);
  assert.equal(stripe.charges.length, 0);
  stripe.pass(7 * DAY - HOUR);
  assert.equal((await status('mum')).plan.state, 'trial');
  assert.equal(stripe.charges.length, 0, 'not a cent before the 7 days are over');
  stripe.pass(2 * HOUR);
  assert.deepEqual(stripe.charges.map(c => c.cents), [4990]);
  const paid = await status('mum');
  assert.deepEqual([paid.access, paid.plan.state, paid.plan.untilWords], ['member', 'active', '7 February 2027']);
  stripe.pass(31 * DAY);
  assert.equal((await status('mum')).access, 'member');
  assert.equal(stripe.charges.length, 2);
  assert.ok(member('mum1').openUntil > stripe.now());
});

test('cancelled in the free trial: never charged, open to the last free day, then closed', async () => {
  const { join, call, status, stripe } = setup();
  await join('mum'); stripe.pass(2 * DAY);
  const gone = await call('mum', { action: 'cancel' });
  assert.deepEqual([gone.access, gone.plan.ending, gone.plan.untilWords], ['member', true, '7 January 2027']);
  assert.equal((await call('mum', { action: 'cancel' })).status, 200, 'twice is once');
  stripe.pass(4 * DAY); assert.equal((await status('mum')).access, 'member');
  stripe.pass(2 * DAY);
  const after = await status('mum');
  assert.deepEqual([after.access, after.plan.state, after.offer.kind], ['none', 'ended', 'paid']);
  stripe.pass(90 * DAY);
  assert.equal(stripe.charges.length, 0);
});

test('changed their mind before the end: the plan goes on, and is charged once', async () => {
  const { join, call, stripe } = setup();
  await join('mum'); await call('mum', { action: 'cancel' });
  assert.equal((await call('mum', { action: 'resume' })).plan.ending, false);
  stripe.pass(8 * DAY);
  assert.equal(stripe.charges.length, 1);
});

test('cancelled after paying: no more charges, open to the end of the month paid for', async () => {
  const { join, call, status, stripe } = setup();
  await join('mum'); stripe.pass(10 * DAY);
  assert.equal((await call('mum', { action: 'cancel' })).plan.untilWords, '7 February 2027');
  stripe.pass(27 * DAY); assert.equal((await status('mum')).access, 'member');
  stripe.pass(2 * DAY); assert.equal((await status('mum')).access, 'none');
  stripe.pass(60 * DAY); assert.equal(stripe.charges.length, 1);
});

test('one free trial for each customer: coming back is paid at once and says so; another account with the same address too', async () => {
  const { join, call, start, status, stripe } = setup();
  await join('mum'); await call('mum', { action: 'cancel' }); stripe.pass(8 * DAY);
  const back = await status('mum');
  assert.equal(back.offer.kind, 'paid');
  assert.match(back.offer.terms.agree, /charged S\$49\.90 today/);
  assert.equal((await start('mum', { kind: 'trial' })).error, 'offer-changed', 'a page still offering free days is sent the new words');
  const again = await join('mum');
  assert.deepEqual([again.access, again.plan.state], ['member', 'active']);
  assert.equal(stripe.charges.length, 1);
  assert.ok(stripe.lastSession().params.customer, 'the same customer in Stripe, not a second one');
  assert.ok(!stripe.lastSession().params.subscription_data.trial_period_days);
  assert.equal((await status('mumAgain')).offer.kind, 'paid');
  assert.equal((await status('dad')).offer.kind, 'trial');
  assert.equal(P.emailKey('a.b+x@googlemail.com'), P.emailKey('AB@gmail.com'));
  assert.notEqual(P.emailKey('a.b@example.com'), P.emailKey('ab@example.com'));
});

test('pressed twice, two tabs, a refresh: one card page, one subscription', async () => {
  const { start, status, stripe, member } = setup();
  await status('mum');
  const both = await Promise.all([start('mum'), start('mum')]);
  assert.deepEqual(both.map(x => x.status).sort(), [200, 409]);
  assert.equal(both.find(x => x.status === 409).error, 'already-opening');
  const again = await start('mum');
  assert.equal(again.url, both.find(x => x.url).url, 'the open page is handed out again');
  assert.equal([...stripe.sessions.values()].filter(s => s.status === 'open').length, 1);
  stripe.finish(stripe.lastSession().id);
  assert.equal((await start('mum', { kind: 'trial' })).error, 'already-subscribed');
  assert.equal(stripe.subs.size, 1);
  assert.equal(member('mum1').session, '');
});

test('a card page left for an hour is closed, and a new one opens', async () => {
  const { start, stripe } = setup();
  const one = await start('mum'); stripe.pass(55 * 60000);
  const two = await start('mum');
  assert.notEqual(two.url, one.url);
  assert.equal([...stripe.sessions.values()].filter(s => s.status === 'open').length, 1);
  stripe.pass(2 * HOUR); assert.equal((await start('mum')).status, 200);
});

test('a second subscription that slipped through is ended before it costs anything', async () => {
  const { join, stripe, send, member, reports } = setup();
  await join('mum');
  const first = member('mum1').subscriptionId, params = stripe.lastSession().params;
  const other = { ...stripe.lastSession(), id: 'cs_live_other00001', status: 'open', params }; stripe.sessions.set(other.id, other);
  stripe.finish(other.id);
  assert.equal((await send(stripe.events.at(-1))).status, 200);
  assert.equal(member('mum1').subscriptionId, first);
  assert.equal(stripe.subs.get(other.subscription).status, 'canceled');
  assert.ok(reports.includes('papers-second-subscription-stopped'));
  stripe.pass(8 * DAY); assert.equal(stripe.charges.length, 1);
});

test('the tab is closed after the card: Stripe\'s signed event is enough, once or five times', async () => {
  const { start, stripe, send, member, status } = setup();
  await start('mum'); stripe.finish(stripe.lastSession().id);
  const event = stripe.events.at(-1);
  assert.equal(event.data.object.payment_status, 'no_payment_required', 'a free trial pays nothing, and still counts');
  for (let i = 0; i < 5; i++) assert.deepEqual(await send(event), { status: 200, received: true, papers: true });
  assert.equal(member('mum1').status, 'trialing');
  assert.equal((await status('mum')).access, 'member');
  assert.equal(stripe.subs.size, 1);
});

test('events in the wrong order, late or repeated change nothing: Stripe is asked how it stands', async () => {
  const { join, call, stripe, send, member, status } = setup();
  await join('mum'); stripe.pass(8 * DAY); await call('mum', { action: 'cancel' }); stripe.pass(40 * DAY);
  const late = stripe.events.slice().reverse();
  assert.ok(late.length >= 5);
  for (const event of late.concat(late)) assert.equal((await send(event)).status, 200);
  assert.equal(member('mum1').status, 'canceled');
  assert.equal((await status('mum')).access, 'none');
  const back = await join('mum');
  for (const event of late) await send(event);
  assert.equal((await status('mum')).access, 'member', 'news of the old subscription does not close the new one');
  assert.equal(back.plan.state, 'active');
});

test('an event nobody signed, or for another shop, opens nothing', async () => {
  const { start, stripe, papers, db } = setup();
  await start('mum'); const s = stripe.finish(stripe.lastSession().id), event = stripe.events.at(-1);
  const shop = createService({ repository: {}, stripe: stripe.client, webhookSecret: 'whsec_another', now: stripe.now, planEvents: papers.planEvents }), res = answer();
  await shop.webhook(webhookCall(event, SECRET, stripe.now()), res);
  assert.equal(res.statusCode, 400);
  assert.ok(!db.rows.get('trialSettings/papersPlan/members/mum1').status);
  for (const metadata of [{ source: 'polymath-maps', uid: 'mum1' }, {}, undefined]) assert.equal(papers.planEvents.owns({ type: 'checkout.session.completed', data: { object: { ...s, metadata } } }), false);
  await papers.planEvents.handle({ type: 'checkout.session.completed', data: { object: { ...s, metadata: { ...s.metadata, uid: 'dad1' } } } });
  assert.equal(db.rows.get('trialSettings/papersPlan/members/dad1'), undefined, 'a subscription is only ever its own account\'s');
});

test('the card is refused on day 7: closed, nothing lost, open again on a new card, charged once', async () => {
  const { join, call, status, start, stripe } = setup();
  await join('mum', 'pm_bad'); stripe.pass(7 * DAY + HOUR);
  const owing = await status('mum');
  assert.deepEqual([owing.access, owing.plan.state], ['none', 'owing']);
  assert.equal((await start('mum')).error, 'payment-owed', 'not a second subscription');
  assert.equal(stripe.charges.length, 0);
  const page = await call('mum', { action: 'card', returnUrl: PAGE });
  assert.equal(stripe.lastSession().mode, 'setup');
  stripe.finish(page.url.split('/').at(-1), 'pm_bad_too');
  assert.equal((await status('mum')).plan.state, 'owing', 'the second card is refused as well');
  const third = await call('mum', { action: 'card', returnUrl: PAGE });
  assert.notEqual(third.url, page.url);
  stripe.finish(third.url.split('/').at(-1), 'pm_good');
  const back = await status('mum');
  assert.deepEqual([back.access, back.plan.state], ['member', 'active']);
  await status('mum', true); await status('mum', true);
  assert.equal(stripe.charges.length, 1);
});

test('cancelled while a payment is owed: ended at once, and the card is not tried again', async () => {
  const { join, call, stripe } = setup();
  await join('mum', 'pm_bad'); stripe.pass(8 * DAY);
  const gone = await call('mum', { action: 'cancel' });
  assert.deepEqual([gone.access, gone.plan.state], ['none', 'ended']);
  assert.equal([...stripe.subs.values()][0].status, 'canceled');
});

test('a new card in the free trial: nothing is charged, and it is the one used on day 7', async () => {
  const { join, call, status, stripe } = setup();
  await join('mum', 'pm_bad'); const page = await call('mum', { action: 'card', returnUrl: PAGE });
  stripe.finish(page.url.split('/').at(-1), 'pm_good');
  assert.equal((await status('mum')).plan.state, 'trial'); assert.equal(stripe.charges.length, 0);
  stripe.pass(8 * DAY); assert.equal((await status('mum')).plan.state, 'active');
});

test('approved in the free trial: the centre\'s approval alone ends it, and nothing is ever charged', async () => {
  const { join, stripe, db, papers, status, call, member } = setup();
  await join('mum'); db.rows.set('studentAccess/mum1', { status: 'approved' });
  assert.equal(await papers.accessChanged('mum1', { status: 'approved' }), 'checked');
  assert.equal(await papers.accessChanged('mum1', { status: 'approved' }), 'checked');
  stripe.pass(60 * DAY);
  assert.equal(stripe.charges.length, 0);
  const now = await status('mum');
  assert.deepEqual([now.access, now.plan.stoppedForStudent], ['student', true]);
  assert.equal(member('mum1').stoppedFor, 'approved');
  assert.equal((await call('mum', { action: 'resume' })).error, 'free-for-you');
});

test('approved after paying: not charged again; the trigger missed, opening the page does it; owing, ended at once', async () => {
  const a = setup(); await a.join('mum'); a.stripe.pass(10 * DAY); a.db.rows.set('studentAccess/mum1', { status: 'approved' });
  const s = await a.status('mum');
  assert.deepEqual([s.access, s.plan.ending, s.plan.stoppedForStudent], ['student', true, true]);
  a.stripe.pass(90 * DAY); assert.equal(a.stripe.charges.length, 1);
  const b = setup(); await b.join('mum', 'pm_bad'); b.stripe.pass(8 * DAY); await b.papers.accessChanged('mum1', { status: 'approved' });
  assert.equal([...b.stripe.subs.values()][0].status, 'canceled');
});

test('approved with the card page still open: the page is closed; approved in the seconds of paying: it ends free', async () => {
  const a = setup(); await a.start('mum'); await a.papers.accessChanged('mum1', { status: 'approved' });
  assert.equal(a.stripe.lastSession().status, 'expired');
  const b = setup(); await b.start('mum'); b.stripe.finish(b.stripe.lastSession().id); b.db.rows.set('studentAccess/mum1', { status: 'approved' });
  await b.send(b.stripe.events.at(-1)); b.stripe.pass(60 * DAY);
  assert.equal(b.stripe.charges.length, 0);
});

test('Stripe cannot be reached when an approval lands: it fails loudly, so Firestore sends it again', async () => {
  const { join, stripe, papers, status } = setup();
  await join('mum'); stripe.down(true);
  await assert.rejects(papers.accessChanged('mum1', { status: 'approved' }));
  stripe.pass(HOUR);
  const s = await status('mum');
  assert.deepEqual([s.access, s.trouble], ['member', true], 'and a family that has paid is not shut out meanwhile');
  stripe.pass(30 * DAY);
  const later = await status('mum');
  assert.deepEqual([later.access, later.trouble, later.offer], ['none', true, null], 'nor offered a second subscription');
  stripe.down(false); await papers.accessChanged('mum1', { status: 'approved' });
});

test('a waiting or paused record never stops a plan', async () => {
  const { join, papers, stripe } = setup();
  await join('mum');
  for (const record of [{ status: 'pending' }, { status: 'revoked' }, null]) assert.equal(await papers.accessChanged('mum1', record), 'not-approved');
  assert.equal([...stripe.subs.values()][0].cancel_at_period_end, false);
  assert.equal(await papers.accessChanged('kid1', { status: 'approved' }), 'no-plan');
});

test('two families on one iPad stay two plans; brothers and sisters on one account are one', async () => {
  const { join, status, stripe } = setup();
  await join('mum');
  assert.equal((await status('dad')).access, 'none');
  await join('dad');
  assert.equal(stripe.subs.size, 2);
  assert.equal((await status('mum')).offer, null);
});

test('no Stripe key on the server: it says so, offers nothing to press, and free students are still free', async () => {
  const { call, status, start } = setup({ configured: false });
  assert.equal((await call(null, { action: 'offer' })).ready, false);
  assert.equal((await status('student')).access, 'student');
  const s = await status('mum'); assert.deepEqual([s.access, s.ready], ['none', false]);
  assert.equal((await start('mum')).error, 'card-payments-off');
});

test('if Stripe will not make the price, the card page is given the same amount written out', async () => {
  const { start, stripe } = setup(), real = stripe.client.listPrices;
  stripe.client.listPrices = async () => { throw new Error('no'); };
  await start('mum'); stripe.client.listPrices = real;
  const { price_data } = stripe.lastSession().params.line_items[0];
  assert.deepEqual([price_data.unit_amount, price_data.currency, price_data.recurring.interval], ['4990', 'sgd', 'month']);
});

test('only our pages may ask, and only what is asked for here', async () => {
  const { call } = setup();
  assert.equal((await call(null, { action: 'offer' }, 'https://evil.example')).status, 403);
  assert.equal((await call('mum', { action: 'give-me-access' })).status, 400);
  assert.equal((await call('mum', { action: 'status', uid: 'kid1' })).status, 400);
  assert.equal((await call(null, { action: 'status' })).status, 401);
});

test('staff and class PINs are the sign-in gate\'s own lists, and the plan sits under rules closed to browsers', () => {
  const root = path.join(__dirname, '..', '..', '..'), sandbox = { setTimeout() {}, clearTimeout() {} };
  sandbox.window = sandbox;
  require('node:vm').runInNewContext(fs.readFileSync(path.join(root, 'student', 'access-gate.js'), 'utf8'), sandbox);
  assert.deepEqual([...P.PAPERS_STAFF].sort(), [...sandbox.PolymathAccess.core.STAFF].sort());
  for (const uid of ['office-a-b', 'guest-20261231-0123456789ab', 'mum1', 'guest-1']) assert.equal(P.CENTRE_PASS.some(r => r.test(uid)), sandbox.PolymathAccess.core.isCentrePassUid(uid), uid);
  assert.match(fs.readFileSync(path.join(root, 'tools', 'trial-rules.mjs'), 'utf8'), /TRIAL_COLLECTIONS = Object\.freeze\(\['trialSettings'/);
  assert.equal(P.PLAN_ROOT[0], 'trialSettings');
});
