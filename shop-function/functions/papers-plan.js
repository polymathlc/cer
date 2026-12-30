'use strict';

// POLYMATH PAPERS: the monthly plan behind polymathlc.com.sg/papers.
//
// Zhi Kai, 31 December 2026: "I want to monetize it. Use the same Stripe information
// [as the products page] ... Add a pricing column and a 7-day free trial. Let them key in
// their credit card information and let them agree to terms that after 7 days, if you do
// not end the subscription, you'll be charged $19.90 per month. Also, students that are in
// our polymathlc.com.sg/student, if they're under the approved list, they don't have to
// pay for the papers." Then, the same morning: "sorry change it to $39.90 per month", and
// last of all "sorry change to $49.90 / mth". S$49.90 is the price.
//
// WHO OPENS PAPERS (decided here, never by the page):
//   staff     the centre's own accounts (verified email)                        free
//   pass      a child signed in by class PIN, name or personal link             free
//   student   studentAccess/{uid} says approved, and a trial link's days still run  free
//   member    a Stripe subscription made here for this account, trialing or active   paid
//   none      everybody else: sees the prices and can start
//
// ONE endpoint, papersPlan, with an "action" in the JSON body:
//   offer    (no sign-in) the price, the free days and the terms
//   status   who this account is to Papers, and its subscription
//   start    records what was agreed and answers with Stripe's card page
//   cancel / resume   end at the end of the free trial or paid month, or undo that
//   card     Stripe's page for a new card
//
// STRIPE DECIDES. Every record here is a copy of what Stripe said when it was last asked,
// and every event from Stripe only makes this ask again. So a repeated event, or two that
// arrive in the wrong order, cannot leave a wrong answer. The webhook endpoint listens for
// checkout.session.completed; renewals, failed cards and endings are read from Stripe when
// Papers is opened (READ_AGAIN_MS) or the paid time is over (openUntil), so no other event
// has to be switched on. If customer.subscription.* or invoice.* are switched on one day,
// they are answered too (planEvents).
//
// THE CARD NEVER COMES HERE. It is typed on Stripe's own page. No key, card or Stripe
// message is ever answered to a page or logged.
//
// WHERE IT IS KEPT: trialSettings/papersPlan/members/{uid}, its agreements/{n} and
// trialSettings/papersPlan/emails/{hash}. trialSettings/** is closed to every browser by the
// /trial rules, so a record there can be trusted: Study Buddy's servers (polymathlc/tutor
// functions/papers-plan-guard.js) read members/{uid} before they answer Papers.
const { createHash } = require('node:crypto');
const { ShopError, ORIGINS } = require('./service');
const { StripeError } = require('./stripe');

const PAPERS_SOURCE = 'polymath-papers';
const PAPERS_LOOKUP_KEY = 'polymath-papers-monthly';
const PAPERS_NAME = 'Polymath Papers';
const PRICE_CENTS = 4990;
const CURRENCY = 'sgd';
const TRIAL_DAYS = 7;
const MOST_STUDENTS = 5;            // MAX_ON_PAPERS in polymathlc/tutor students.js
// Change the words of the terms, and change this: it is what each customer agreed to.
const TERMS_VERSION = '2026-12-31';
const PLAN_ROOT = Object.freeze(['trialSettings', 'papersPlan']);
const STUDENT_ACCESS_COLLECTION = 'studentAccess';
const WHATSAPP = '+65 9645 0588';
// Keep equal to STAFF in student/access-gate.js (a test holds them equal).
const PAPERS_STAFF = Object.freeze(['chungzhikai@gmail.com', 'admin@polymathlc.com.sg', 'support@polymathlc.com.sg', 'vanessachan@polymathlc.com.sg',
  'elsielcr@gmail.com', 'abigail.yew@stanfordmanpower.com', 'pkeertana21@gmail.com']);
// Keep equal to CENTRE_PASS_RES in student/access-gate.js (the same test).
const CENTRE_PASS = Object.freeze([/^office-[A-Za-z0-9-]{1,121}$/, /^guest-\d{8}-[a-f0-9]{12}$/]);
const RETURN_PATH = /^\/tutor\/papers\.html$/;
const ACTIONS = Object.freeze(['offer', 'status', 'start', 'cancel', 'resume', 'card']);
const OPEN = Object.freeze(['trialing', 'active']);
const OWING = Object.freeze(['past_due', 'unpaid']);
const DAY = 86400000, MINUTE = 60000;
const READ_AGAIN_MS = 10 * MINUTE;
// Stripe charges a renewal about an hour after the month turns; the family is not shut out meanwhile.
const RENEWAL_GRACE_MS = 3 * 60 * MINUTE;
const SESSION_MS = 60 * MINUTE;
const SESSION_REUSE_MS = 10 * MINUTE;       // a card page with less than this left is not handed out again
const OPENING_MS = 20000;
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const SUB_RE = /^sub_[A-Za-z0-9]{6,250}$/;
const SESSION_RE = /^cs_[A-Za-z0-9_]{8,250}$/;

const lower = value => String(value == null ? '' : value).trim().toLowerCase();
const sha = value => createHash('sha256').update(value).digest('hex');
const fail = (code = 'invalid-request') => { throw new ShopError(400, code); };
const idOf = value => typeof value === 'string' ? value : (value && value.id) || '';
const priceWords = cents => 'S$' + (cents / 100).toFixed(2);
const dayWords = ms => new Date(ms).toLocaleDateString('en-GB', { timeZone: 'Asia/Singapore', day: 'numeric', month: 'long', year: 'numeric' });

function returnBase(value) {
  let url;
  try { url = new URL(String(value || '').slice(0, 300)); } catch { fail('return-url-not-allowed'); }
  if (!ORIGINS.includes(url.origin) || !RETURN_PATH.test(url.pathname)) fail('return-url-not-allowed');
  return url.origin + url.pathname;
}

/** The same reading of the record as the sign-in gate: approved, and a trial link's days still running. */
function approvedNow(record, now) {
  if (!record || lower(record.status) !== 'approved') return false;
  if (record.trial !== true) return true;
  const ends = record.trialEndsAt;
  const at = ends && typeof ends.toMillis === 'function' ? ends.toMillis() : typeof ends === 'number' ? ends : Date.parse(ends);
  return record.trialEnded !== true && Number.isFinite(at) && at > now;
}

/** One person's address, however they type it: Gmail reads a.b+c@ and ab@ as the same box. */
function emailKey(email) {
  const text = lower(email), at = text.lastIndexOf('@');
  if (at < 1) return '';
  let name = text.slice(0, at), host = text.slice(at + 1);
  if (host === 'googlemail.com') host = 'gmail.com';
  name = name.split('+')[0];
  if (host === 'gmail.com') name = name.replace(/\./g, '');
  return name ? sha('papers-email:' + name + '@' + host) : '';
}

/* THE TERMS, in the words the customer is shown. A DRAFT for Zhi Kai to read: plain words
   from what he asked for, and not legal advice. Nothing is promised about refunds, because
   he has not said what the centre gives back. `kind` is 'trial' or 'paid' (somebody who has
   had their free days pays today). */
function termsFor(kind, firstChargeAt) {
  const price = priceWords(PRICE_CENTS), date = dayWords(firstChargeAt), trial = kind === 'trial';
  return {
    version: TERMS_VERSION,
    agree: trial
      ? 'I agree that after the ' + TRIAL_DAYS + '-day free trial, if I do not end the subscription, my card is charged ' + price + ' every month, starting on ' + date + '.'
      : 'I agree that my card is charged ' + price + ' today, ' + date + ', and ' + price + ' every month after that, until I end the subscription.',
    lines: [
      trial
        ? 'The first ' + TRIAL_DAYS + ' days are free. You enter a card to start, and it is not charged during the free trial.'
        : 'You have had your free trial, so your card is charged ' + price + ' (Singapore dollars) today.',
      trial
        ? 'If you do not end the subscription before the free trial is over, your card is charged ' + price + ' (Singapore dollars) on ' + date + ', and ' + price + ' every month after that until you cancel.'
        : 'It is then charged ' + price + ' every month until you cancel.',
      'To cancel, open Menu on Polymath Papers, then Plan and billing, then Cancel subscription.' + (trial ? ' If you cancel during the free trial, you are not charged.' : ''),
      'After you cancel, Papers stays open until the end of the ' + (trial ? 'free trial, or of the month you have paid for,' : 'month you have paid for') + ' and then closes. Your saved papers and mistakes are not deleted, and you see them again if you come back.',
      'If a payment does not go through, Papers closes until it does. Your card may be tried again.',
      'One subscription is for one account, with up to ' + MOST_STUDENTS + ' students. Each customer has one free trial.',
      'Students approved at polymathlc.com.sg/student use Papers free and do not need a subscription. If your account is approved while you are subscribed, the subscription is set to end and no more payments are taken.',
      'Cards are handled by Stripe. Polymath Learning Centre does not see your full card number.',
      'Questions about a payment? WhatsApp Polymath Learning Centre on ' + WHATSAPP + '.'
    ]
  };
}
function offerFor(kind, now) {
  const firstChargeAt = kind === 'trial' ? now + TRIAL_DAYS * DAY : now;
  return { kind, cents: PRICE_CENTS, currency: CURRENCY, price: priceWords(PRICE_CENTS), trialDays: kind === 'trial' ? TRIAL_DAYS : 0,
    firstChargeAt, firstCharge: dayWords(firstChargeAt), students: MOST_STUDENTS, terms: termsFor(kind, firstChargeAt) };
}

const subscriptionIsFor = (sub, uid) => !!(sub && SUB_RE.test(sub.id || '') && sub.metadata
  && sub.metadata.source === PAPERS_SOURCE && sub.metadata.uid === uid);

/** What is kept of a subscription: ids, its state and its dates. No name, address or card. */
function factsOf(sub) {
  const item = sub.items && Array.isArray(sub.items.data) ? sub.items.data[0] : null;
  const seconds = value => (Number(value) || 0) * 1000;
  const periodEnd = seconds(sub.current_period_end || (item && item.current_period_end));
  const status = String(sub.status || ''), ending = sub.cancel_at_period_end === true;
  return {
    subscriptionId: sub.id, customerId: idOf(sub.customer), status, ending,
    periodEnd, trialEnd: seconds(sub.trial_end),
    openUntil: !OPEN.includes(status) ? 0 : ending ? periodEnd : periodEnd + RENEWAL_GRACE_MS
  };
}
const memberIsOpen = (member, now) => !!(member && OPEN.includes(member.status) && Number(member.openUntil) > now);

/** The card page Stripe is asked for. Nothing in it is taken from the page but where to come back to. */
function checkoutParams({ who, member, kind, at, offer, base, item }) {
  const metadata = { source: PAPERS_SOURCE, uid: who.uid, terms: TERMS_VERSION, agreed_at: new Date(at).toISOString() };
  const trial = kind === 'trial';
  return Object.assign({
    mode: 'subscription', payment_method_types: ['card'], payment_method_collection: 'always',
    client_reference_id: who.uid, line_items: [item], metadata,
    subscription_data: Object.assign({ metadata, description: PAPERS_NAME + ' (monthly)' },
      trial ? { trial_period_days: TRIAL_DAYS, trial_settings: { end_behavior: { missing_payment_method: 'cancel' } } } : {}),
    custom_text: { submit: { message: (trial
      ? TRIAL_DAYS + ' days free. If you do not end the subscription, your card is charged ' + offer.price + ' every month after that.'
      : 'Your card is charged ' + offer.price + ' today and every month until you cancel.') + ' To cancel: Menu, then Plan and billing.' } },
    success_url: base + '?plan=done', cancel_url: base + '?plan=back',
    expires_at: Math.floor((at + SESSION_MS) / 1000)
  }, member.customerId ? { customer: member.customerId } : { customer_email: who.email });
}

/** What the page may be told of it. */
function publicPlan(member, now) {
  if (!member || !member.subscriptionId) return null;
  return {
    state: memberIsOpen(member, now) ? (member.status === 'trialing' ? 'trial' : 'active') : OWING.includes(member.status) ? 'owing' : 'ended',
    ending: member.ending === true, until: member.periodEnd || 0, untilWords: member.periodEnd ? dayWords(member.periodEnd) : '',
    price: priceWords(PRICE_CENTS), stoppedForStudent: member.stoppedFor === 'approved'
  };
}

function createPapersStore(db) {
  const root = db.collection(PLAN_ROOT[0]).doc(PLAN_ROOT[1]);
  const members = root.collection('members'), emails = root.collection('emails');
  return {
    async studentAccess(uid) {
      const snap = await db.collection(STUDENT_ACCESS_COLLECTION).doc(uid).get();
      return snap.exists ? snap.data() : null;
    },
    async member(uid) {
      const snap = await members.doc(uid).get();
      return snap.exists ? snap.data() : null;
    },
    async emailUsed(key) { return key ? (await emails.doc(key).get()).exists : false; },
    async useEmail(key, uid, now) { if (key) await emails.doc(key).set({ uid, trialUsedAt: now }); },
    /** `change(member)` answers what to add to the record, or null for nothing. Read and written as one step. */
    async change(uid, change) {
      return db.runTransaction(async tx => {
        const ref = members.doc(uid), snap = await tx.get(ref), was = snap.exists ? snap.data() : {};
        const add = change(was);
        if (!add) return was;
        const next = Object.assign({}, was, add);
        tx.set(ref, next);
        return next;
      });
    },
    /** Written once and never changed: what was agreed, and when. */
    async agree(uid, attempt, record) { await members.doc(uid).collection('agreements').doc(String(attempt)).create(record); }
  };
}

function createPapersPlan({ store, stripe, http, verifyIdToken, configured = true, now = Date.now, report = () => {} }) {
  const { cors, answerError } = http;
  let price = null;

  async function whoAsks(req) {
    const match = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(req.get('authorization') || '');
    if (!match) throw new ShopError(401, 'sign-in-required');
    let claims;
    try { claims = await verifyIdToken(match[1]); } catch { throw new ShopError(401, 'sign-in-required'); }
    const provider = claims && claims.firebase && claims.firebase.sign_in_provider;
    if (!claims || !UID_RE.test(String(claims.uid || '')) || provider === 'anonymous') throw new ShopError(401, 'sign-in-required');
    return { uid: claims.uid, email: lower(claims.email), verified: claims.email_verified === true, custom: provider === 'custom' };
  }
  /** staff | pass | student, or '' for somebody who would pay. */
  async function freeAs(who) {
    if (who.verified && PAPERS_STAFF.includes(who.email)) return 'staff';
    if (who.custom && CENTRE_PASS.some(pattern => pattern.test(who.uid))) return 'pass';
    return approvedNow(await store.studentAccess(who.uid), now()) ? 'student' : '';
  }

  /* One price in Stripe, found by its key, made the first time somebody starts. Without it
     (Stripe slow, a changed price) the card page is given the same amount written out. */
  async function lineItem() {
    if (!price) {
      try {
        const list = await stripe.listPrices({ lookup_keys: [PAPERS_LOOKUP_KEY], active: true, limit: 1 });
        const right = item => !!(item && item.id && item.currency === CURRENCY && item.unit_amount === PRICE_CENTS && item.recurring && item.recurring.interval === 'month');
        let found = list && Array.isArray(list.data) ? list.data[0] : null;
        if (!right(found)) found = await stripe.createPrice({ currency: CURRENCY, unit_amount: PRICE_CENTS, recurring: { interval: 'month' },
          lookup_key: PAPERS_LOOKUP_KEY, transfer_lookup_key: true, product_data: { name: PAPERS_NAME } }, PAPERS_LOOKUP_KEY + '-' + PRICE_CENTS);
        if (right(found)) price = found.id;
      } catch (error) {
        if (error instanceof StripeError && error.code === 'stripe-not-configured') throw error;
        report('papers-price-lookup-failed');
      }
    }
    return price ? { price, quantity: 1 } : { quantity: 1, price_data: { currency: CURRENCY, unit_amount: PRICE_CENTS, recurring: { interval: 'month' }, product_data: { name: PAPERS_NAME } } };
  }

  /* What Stripe just said about a subscription, onto the account's record. `askedAt` is when
     Stripe was asked: an answer older than the one already kept is dropped. A second live
     subscription for one account is stopped here, so nobody pays twice. */
  async function keep(uid, sub, askedAt) {
    if (!subscriptionIsFor(sub, uid)) return null;
    let extra = false;
    const facts = factsOf(sub);
    const member = await store.change(uid, was => {
      const other = !!was.subscriptionId && was.subscriptionId !== sub.id;
      extra = other && memberIsOpen(was, now());
      if (extra || (!other && Number(was.readAt) > askedAt)) return null;
      if (other && (Number(sub.created) || 0) * 1000 < (Number(was.startedAt) || 0)) return null;      // news of one from before
      return Object.assign(facts, { uid, readAt: askedAt, trialUsed: was.trialUsed === true || facts.trialEnd > 0 },
        was.subscriptionId === sub.id ? {} : { stoppedFor: '', cardSession: '', startedAt: (Number(sub.created) || 0) * 1000 });
    });
    if (extra) {
      if (OPEN.includes(sub.status)) {
        report('papers-second-subscription-stopped');
        if (sub.status === 'trialing') await stripe.cancelSubscription(sub.id);         // nothing was charged for it
        else await stripe.updateSubscription(sub.id, { cancel_at_period_end: true });   // charged once: his to give back
      }
      return member;
    }
    if (facts.trialEnd > 0 && member.emailKey) await store.useEmail(member.emailKey, uid, now());
    return member;
  }
  async function read(uid, subscriptionId) {
    const askedAt = now();
    return keep(uid, await stripe.retrieveSubscription(subscriptionId), askedAt);
  }

  /* A card page this account was sent to: finished (its subscription is kept, its new card is
     used), still open, or gone. Asked of Stripe itself, so closing the tab after paying loses nothing. */
  async function settle(uid, member) {
    if (member && SESSION_RE.test(member.session || '')) {
      const session = await stripe.retrieveCheckoutSession(member.session);
      if (session.status === 'complete' && idOf(session.subscription)) member = await read(uid, idOf(session.subscription)) || member;
      if (session.status !== 'open') member = await store.change(uid, was => was.session === session.id ? { session: '' } : null);
      else return { member, open: session };
    }
    if (member && SESSION_RE.test(member.cardSession || '')) {
      const session = await stripe.retrieveCheckoutSession(member.cardSession);
      if (session.status === 'complete') member = await useCard(uid, member, session);
      else if (session.status !== 'open') member = await store.change(uid, was => was.cardSession === session.id ? { cardSession: '' } : null);
    }
    return { member, open: null };
  }
  /* The new card becomes the subscription's, and a month that is owed is tried on it at once,
     which the page says before the card is typed. */
  async function useCard(uid, member, session) {
    if (member.subscriptionId && session.metadata && session.metadata.uid === uid && session.metadata.subscription === member.subscriptionId) {
      const intent = await stripe.retrieveSetupIntent(idOf(session.setup_intent)), card = idOf(intent && intent.payment_method);
      if (card) {
        const sub = await stripe.updateSubscription(member.subscriptionId, { default_payment_method: card });
        if (OWING.includes(sub.status) && idOf(sub.latest_invoice)) {
          try { await stripe.payInvoice(idOf(sub.latest_invoice), { payment_method: card }, 'polymath-papers-owed-' + session.id); }
          catch (error) { if (!(error instanceof StripeError)) throw error; report('papers-owed-payment-refused'); }
        }
      }
    }
    await store.change(uid, was => was.cardSession === session.id ? { cardSession: '' } : null);
    return await read(uid, member.subscriptionId) || member;
  }

  /** The account's plan as Stripe has it, asked again when the copy is old, over or wanted fresh. */
  async function current(uid, fresh) {
    let member = await store.member(uid);
    if (!member) return null;
    if (member.session || member.cardSession) member = (await settle(uid, member)).member;
    const live = member.subscriptionId && !['canceled', 'incomplete_expired'].includes(member.status);
    if (live && (fresh || now() - (Number(member.readAt) || 0) > READ_AGAIN_MS || Number(member.openUntil) <= now()))
      member = await read(uid, member.subscriptionId) || member;
    return member;
  }

  /* AN APPROVED STUDENT IS NEVER CHARGED AGAIN. The subscription is set to end when what is
     already paid (or free) runs out, and one that owes is ended now, so its card is not tried. */
  async function stopForStudent(uid) {
    const member = await current(uid, true);
    if (!member || !member.subscriptionId) return null;
    if (!OPEN.includes(member.status) && !OWING.includes(member.status)) return member;
    if (member.ending && member.stoppedFor === 'approved') return member;
    const askedAt = now();
    const sub = OWING.includes(member.status) ? await stripe.cancelSubscription(member.subscriptionId)
      : await stripe.updateSubscription(member.subscriptionId, { cancel_at_period_end: true });
    await keep(uid, sub, askedAt);
    report('papers-plan-stopped-for-approved-student');
    return store.change(uid, () => ({ stoppedFor: 'approved', stoppedAt: now() }));
  }
  /** studentAccess/{uid} was written: the centre may just have approved a family that pays. */
  async function accessChanged(uid, record) {
    if (!configured || !UID_RE.test(String(uid || '')) || !approvedNow(record, now())) return 'not-approved';
    const member = await store.member(uid);
    if (!member || !(member.subscriptionId || member.session)) return 'no-plan';
    if (member.session) {
      const { open } = await settle(uid, member);
      if (open) await stripe.expireCheckoutSession(open.id).catch(() => report('papers-open-checkout-not-closed'));
    }
    await stopForStudent(uid);
    return 'checked';
  }

  const kindFor = async (who, member) => (member && member.trialUsed) || await store.emailUsed(emailKey(who.email)) ? 'paid' : 'trial';

  async function answerStatus(who, fresh) {
    const free = await freeAs(who);
    let member = null, trouble = false;
    try {
      member = !configured ? null : free === 'student' ? await stopForStudentQuietly(who.uid) : free ? null : await current(who.uid, fresh);
    } catch (error) {
      // Stripe cannot be asked. What it said last still stands, for as long as it said.
      if (!(error instanceof StripeError)) throw error;
      report('papers-status-stripe-failed');
      member = await store.member(who.uid);
      trouble = true;
    }
    const access = free || (memberIsOpen(member, now()) ? 'member' : 'none');
    // From here on this account needs a plan: papers-plan-guard.js in polymathlc/tutor holds
    // Papers' servers to it, for an account that has a record here and is not approved.
    if (access === 'none' && !member) await store.change(who.uid, was => was.uid ? null : { uid: who.uid, seenAt: now() });
    return { ok: true, access, ready: configured, trouble, plan: publicPlan(member, now()),
      offer: access === 'none' && !trouble ? offerFor(await kindFor(who, member), now()) : null };
  }
  async function stopForStudentQuietly(uid) {
    const member = await store.member(uid);
    if (!member || !(member.subscriptionId || member.session)) return null;
    return stopForStudent(uid);
  }

  const handlers = {
    async offer() { return { ok: true, ready: configured, offer: offerFor('trial', now()) }; },

    async status(req, body) { return answerStatus(await whoAsks(req), body.fresh === true); },

    async start(req, body) {
      const who = await whoAsks(req), base = returnBase(body.returnUrl);
      if (!configured) throw new ShopError(503, 'card-payments-off');
      if (await freeAs(who)) throw new ShopError(409, 'free-for-you');
      if (!who.email) throw new ShopError(409, 'email-needed');
      if (body.agreed !== true) fail('terms-not-agreed');
      const settled = await settle(who.uid, await store.member(who.uid) || {});
      let member = settled.member;
      if (member.subscriptionId) member = await current(who.uid, true) || member;
      if (memberIsOpen(member, now())) throw new ShopError(409, 'already-subscribed');
      if (OWING.includes(member.status)) throw new ShopError(409, 'payment-owed');
      const kind = await kindFor(who, member);
      // What the customer ticked must be what happens: other words, or no free days left, and they are shown the page again.
      if (body.kind !== kind || body.termsVersion !== TERMS_VERSION) throw new ShopError(409, 'offer-changed');
      if (settled.open) {
        const left = Number(settled.open.expires_at) * 1000 - now();
        if (member.sessionKind === kind && member.sessionTerms === TERMS_VERSION && left > SESSION_REUSE_MS && typeof settled.open.url === 'string')
          return { ok: true, url: settled.open.url };
        await stripe.expireCheckoutSession(settled.open.id);
      }
      const attempt = (Number(member.attempt) || 0) + 1, at = now(), key = emailKey(who.email), offer = offerFor(kind, at);
      let mine = false;
      // Two taps at once: the first is still opening its card page, and there is only ever one.
      await store.change(who.uid, was => {
        mine = (Number(was.attempt) || 0) + 1 === attempt && !(Number(was.openingAt) > at - OPENING_MS);
        return mine ? { uid: who.uid, emailKey: key, attempt, openingAt: at, session: '' } : null;
      });
      if (!mine) throw new ShopError(409, 'already-opening');
      try {
        const words = [offer.terms.agree].concat(offer.terms.lines).join('\n');
        await store.agree(who.uid, attempt, { version: TERMS_VERSION, kind, agreedAt: at, cents: PRICE_CENTS, currency: CURRENCY,
          firstChargeAt: offer.firstChargeAt, words, wordsHash: sha(words) });
        const session = await stripe.createCheckoutSession(checkoutParams({ who, member, kind, at, offer, base, item: await lineItem() }),
          'polymath-papers-' + sha(who.uid + '|' + attempt).slice(0, 32));
        if (!session || typeof session.url !== 'string' || !SESSION_RE.test(session.id || '')) throw new StripeError(502, 'stripe-error', 'no-session-url');
        await store.change(who.uid, () => ({ session: session.id, sessionKind: kind, sessionTerms: TERMS_VERSION, openingAt: 0 }));
        return { ok: true, url: session.url };
      } catch (error) {
        await store.change(who.uid, () => ({ openingAt: 0 })).catch(() => {});
        throw error;
      }
    },

    async cancel(req) {
      const who = await whoAsks(req), member = await current(who.uid, true), at = now();
      if (!member || !member.subscriptionId || !(OPEN.includes(member.status) || OWING.includes(member.status))) throw new ShopError(404, 'no-subscription');
      if (!member.ending) await keep(who.uid, OWING.includes(member.status) ? await stripe.cancelSubscription(member.subscriptionId)
        : await stripe.updateSubscription(member.subscriptionId, { cancel_at_period_end: true }), at);
      return answerStatus(who, false);
    },

    async resume(req) {
      const who = await whoAsks(req);
      if (await freeAs(who)) throw new ShopError(409, 'free-for-you');
      const member = await current(who.uid, true), at = now();
      if (!memberIsOpen(member, at)) throw new ShopError(404, 'no-subscription');
      if (member.ending) {
        await keep(who.uid, await stripe.updateSubscription(member.subscriptionId, { cancel_at_period_end: false }), at);
        await store.change(who.uid, () => ({ stoppedFor: '' }));
      }
      return answerStatus(who, false);
    },

    async card(req, body) {
      const who = await whoAsks(req), base = returnBase(body.returnUrl), member = await current(who.uid, true);
      if (!member || !member.customerId || !(OPEN.includes(member.status) || OWING.includes(member.status))) throw new ShopError(404, 'no-subscription');
      const metadata = { source: PAPERS_SOURCE, uid: who.uid, subscription: member.subscriptionId };
      const cardAttempt = (Number(member.cardAttempt) || 0) + 1;
      const session = await stripe.createCheckoutSession({ mode: 'setup', payment_method_types: ['card'], customer: member.customerId, metadata,
        success_url: base + '?plan=card', cancel_url: base + '?plan=back' }, 'polymath-papers-card-' + sha(who.uid + '|' + member.subscriptionId).slice(0, 24) + '-' + cardAttempt);
      if (!session || typeof session.url !== 'string' || !SESSION_RE.test(session.id || '')) throw new StripeError(502, 'stripe-error', 'no-session-url');
      await store.change(who.uid, () => ({ cardSession: session.id, cardAttempt }));
      return { ok: true, url: session.url };
    }
  };

  async function papersPlan(req, res) {
    if (!cors(req, res)) return;
    try {
      const body = req.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) fail();
      if (typeof body.action !== 'string' || !ACTIONS.includes(body.action)) fail('unknown-action');
      const allowed = ['action', 'returnUrl', 'agreed', 'kind', 'termsVersion', 'fresh', 'pageVersion'];
      if (Object.keys(body).some(key => !allowed.includes(key))) fail();
      return res.status(200).json(await handlers[body.action](req, body));
    } catch (error) {
      return answerError(res, error, 'papers-plan-failed');
    }
  }

  /* STRIPE'S OWN SIGNED EVENTS (the shared webhook has checked the signature). What an event
     says is never used: it names an account, and Stripe is asked how things stand now. */
  const planEvents = {
    owns(event) { return sourceOf(event) === PAPERS_SOURCE; },
    async handle(event) {
      const object = event.data.object, uid = String(metadataOf(event).uid || '');
      if (!UID_RE.test(uid)) return { ignored: 'no-uid' };
      if (object.object === 'checkout.session' || SESSION_RE.test(object.id || '')) {
        if (object.mode === 'setup') { await current(uid, true); return { papers: true }; }
        if (!idOf(object.subscription)) return { ignored: 'no-subscription' };
        const member = await read(uid, idOf(object.subscription));
        if (member) await store.change(uid, was => was.session === object.id ? { session: '' } : null);
      } else {
        const id = SUB_RE.test(object.id || '') ? object.id : idOf(object.subscription) || idOf((detailsOf(object) || {}).subscription);
        if (!SUB_RE.test(id)) return { ignored: 'no-subscription' };
        await read(uid, id);
      }
      // Approved while the card was being typed: the free account wins, and nothing is charged.
      if (approvedNow(await store.studentAccess(uid), now())) await stopForStudent(uid);
      return { papers: true };
    }
  };

  return { papersPlan, planEvents, accessChanged, current };
}

const detailsOf = object => object.subscription_details || (object.parent && object.parent.subscription_details) || null;
function metadataOf(event) {
  const object = event && event.data && event.data.object;
  if (!object || typeof object !== 'object') return {};
  if (object.metadata && object.metadata.source) return object.metadata;
  return (detailsOf(object) || {}).metadata || {};
}
function sourceOf(event) {
  return /^(checkout\.session\.(completed|async_payment_succeeded)|customer\.subscription\.|invoice\.(paid|payment_failed))/.test(String(event && event.type)) ? String(metadataOf(event).source || '') : '';
}

module.exports = {
  PAPERS_SOURCE, PAPERS_LOOKUP_KEY, PRICE_CENTS, CURRENCY, TRIAL_DAYS, TERMS_VERSION, MOST_STUDENTS, PLAN_ROOT, PAPERS_STAFF, CENTRE_PASS, RENEWAL_GRACE_MS, READ_AGAIN_MS,
  approvedNow, emailKey, termsFor, offerFor, factsOf, memberIsOpen, publicPlan, subscriptionIsFor, checkoutParams, createPapersStore, createPapersPlan
};
