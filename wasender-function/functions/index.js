// Firebase Cloud Function: waSender  (Polymath WhatsApp sender phone v1.0.0)
//
// The spare Android phone that sends the Office's queued WhatsApp messages
// talks to this one address, with its private key (made in the Office, kept
// only as a sha256 hash in officeSettings/waSender):
//
//   GET ?k=<key>&a=next
//       → { ok, action:'send', list, item, name, phone, url, pkg, … }  open url in pkg, press Send, then report
//       → { ok, action:'wait', seconds, reason, … }                    wait that long, then ask again
//   GET ?k=<key>&a=done&list=<list>&item=<item>&ok=1                   it went
//   GET ?k=<key>&a=done&list=<list>&item=<item>&ok=0&error=<words>     it did not
//   GET ?k=<key>&a=ping                                                 → { ok, version, waiting, sentToday, cap, paused }
//
// POST with the same fields (form or JSON) works too. Every rule about pace,
// hours, the daily cap and failures is in core.js. Uses the Admin SDK, so no
// Firestore rule changes are needed; no scheduled functions (the deploy account
// cannot create Cloud Scheduler jobs).
import { onRequest } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue, FieldPath } from 'firebase-admin/firestore';
import {
  VERSION, SENDER_DOC, LIST_KIND, IN_FLIGHT_MS, SenderError, DELETE,
  keyMatches, normalizeSender, normalizeQueueList, decideNext, claimPatch, applyReport, parseRequest, phoneView, queueOrder, sentTodayOf
} from './core.js';

initializeApp();
const db = getFirestore();
const COL = 'officeSettings';

// A patch of dotted paths → the arguments of update(ref, path, value, …), with
// every path as a FieldPath so a list key is never read as anything but a name.
function toUpdate(patch) {
  const args = [];
  Object.entries(patch).forEach(([k, v]) => { args.push(new FieldPath(...k.split('.')), v === DELETE ? FieldValue.delete() : v); });
  return args;
}
function update(t, ref, patch) {
  const args = toUpdate(patch);
  if (args.length) t.update(ref, ...args);
}
async function loadQueue(t) {
  const snap = await t.get(db.collection(COL).where('autoOn', '==', true));
  return snap.docs.filter(d => (d.data() || {}).kind === LIST_KIND).map(d => normalizeQueueList(d.data(), d.id));
}
async function authorised(t, key) {
  const ref = db.collection(COL).doc(SENDER_DOC);
  const snap = await t.get(ref);
  const raw = snap.exists ? snap.data() : null;
  if (!raw || !keyMatches(key, raw.keyHash)) throw new SenderError(403, 'bad-key', 'This phone is not set up. Make a new key in the Office (📲 WhatsApp → Sender phone).');
  return { ref, raw };
}

async function next(key) {
  return db.runTransaction(async t => {
    const { ref, raw } = await authorised(t, key);
    const now = Date.now();
    const lists = await loadQueue(t);
    let sender = normalizeSender(raw);
    const writes = [];
    // A message handed out and never reported: counted as a failure, so a phone
    // that cannot send never loops on it for ever.
    if (sender.inFlight && now - sender.inFlight.at >= IN_FLIGHT_MS) {
      const l = lists.find(x => x.id === sender.inFlight.list);
      if (l && l.queue[sender.inFlight.key]) {
        const listRef = db.collection(COL).doc(l.id);
        const { senderPatch, listPatch } = applyReport(sender, l, { list: l.id, key: sender.inFlight.key, ok: false, error: 'The phone did not say whether it was sent.' }, now);
        writes.push([listRef, listPatch]);
        Object.assign(raw, senderPatch); delete raw.inFlight;
        Object.keys(listPatch).forEach(p => {
          const m = p.match(/^queue\.([^.]+)(?:\.fails)?$/);
          if (m && listPatch[p] === DELETE) delete l.queue[m[1]];
          else if (m) l.queue[m[1]].fails = listPatch[p];
        });
        writes.push([ref, Object.assign({}, senderPatch, { inFlight: DELETE })]);
      } else {
        writes.push([ref, { inFlight: DELETE }]);
        delete raw.inFlight;
      }
      sender = normalizeSender(raw);
    }
    const d = decideNext(sender, lists, now);
    const sPatch = d.action === 'send' && !d.again ? claimPatch(d, now) : { lastSeenAt: now };
    writes.push([ref, sPatch]);
    // Several patches to one document: merged in order.
    const byPath = new Map();
    writes.forEach(([r, p]) => { const cur = byPath.get(r.path) || { r, p: {} }; Object.assign(cur.p, p); byPath.set(r.path, cur); });
    byPath.forEach(({ r, p }) => update(t, r, p));
    return phoneView(d);
  });
}

async function done(req) {
  return db.runTransaction(async t => {
    const { ref, raw } = await authorised(t, req.key);
    const now = Date.now();
    const listRef = db.collection(COL).doc(req.list);
    const lsnap = await t.get(listRef);
    if (!lsnap.exists || (lsnap.data() || {}).kind !== LIST_KIND) {
      update(t, ref, { lastSeenAt: now });
      return { ok: true, result: 'not-queued' };
    }
    const { senderPatch, listPatch, result } = applyReport(raw, normalizeQueueList(lsnap.data(), lsnap.id), { list: req.list, key: req.item, ok: req.ok, error: req.error }, now);
    update(t, ref, senderPatch);
    if (Object.keys(listPatch).length) update(t, listRef, Object.assign(listPatch, { updatedAt: FieldValue.serverTimestamp(), updatedBy: 'sender-phone' }));
    return { ok: true, result };
  });
}

async function ping(key) {
  return db.runTransaction(async t => {
    const { ref, raw } = await authorised(t, key);
    const now = Date.now();
    const s = normalizeSender(raw);
    const lists = await loadQueue(t);
    t.update(ref, { lastSeenAt: now });
    return { ok: true, version: VERSION, waiting: queueOrder(lists).length, sentToday: sentTodayOf(s, now), cap: s.cap, paused: s.paused };
  });
}

export const waSender = onRequest({ region: 'us-central1', cors: false, maxInstances: 2, memory: '256MiB', timeoutSeconds: 30 }, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    if (!['GET', 'POST'].includes(req.method)) throw new SenderError(405, 'method', 'Use GET or POST.');
    const r = parseRequest(req.query, req.body);
    const out = r.action === 'next' ? await next(r.key) : r.action === 'done' ? await done(r) : await ping(r.key);
    res.status(200).json(out);
  } catch (err) {
    const status = err instanceof SenderError ? err.status : 500;
    if (status >= 500) logger.error('waSender', err);
    res.status(status).json({ ok: false, code: (err && err.code) || 'error', error: status >= 500 ? 'Something went wrong. The phone will try again.' : err.message, action: 'wait', seconds: 120 });
  }
});
