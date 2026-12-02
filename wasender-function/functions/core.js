// 📱 Polymath WhatsApp sender phone — the rules (core.js v1.0.0)
//
// The Office 📲 WhatsApp tab (cer office/whatsapp-list.mjs) can put the parents
// still to send on a list into a QUEUE. A spare Android phone, linked to the
// centre's WhatsApp Business number and running a small Automate flow, asks the
// waSender function (index.js) for the next message, opens WhatsApp with it
// typed in, presses Send, and reports back. The list then shows
// "✓ Sent by the sender phone 3:42 PM", exactly like a tap in the Office.
//
// Everything that decides WHAT and WHEN is here, pure (no Firestore), so it is
// tested offline by tools/wasender-tests.mjs:
//   • a human pace: a random 30–90 s between messages (settable)
//   • a daily cap (60 by default) and sending hours (9 AM–9 PM Singapore)
//   • one message in flight at a time; the phone asking again within
//     IN_FLIGHT_MS gets the same message back (it may have crashed mid-send)
//   • a failed send is tried once more, then set aside as failed; three failures
//     in a row pause the phone (WhatsApp may be warning us) until the Office resumes it
//
// Data (Firestore, Admin SDK only — the Office's own rules already lock officeSettings):
//   officeSettings/waSender      the phone's settings and state
//     keyHash                    sha256 hex of the phone's private key (the key is shown once in the Office)
//     paused, pauseReason        stopped by the Office or after failures
//     cap, startHour, endHour, gapMin, gapMax
//     day, sentToday             Singapore day and how many went that day
//     nextAt, lastSentAt, lastSeenAt, lastError, failStreak
//     inFlight {list, key, at}   the message handed out and not yet reported
//   officeSettings/walist-<ms>   a list (see office/whatsapp-list-core.mjs), plus
//     autoOn                     true while it has a queue
//     queue  { key: { phone, text, name, at, by, fails? } }
//     failed { key: { at, error, phone, name } }
//     sent   { key: { at, firstAt, n, by, phone, how: 'auto' } }
import { createHash } from 'node:crypto';

export const VERSION = '1.0.0';
export const SENDER_DOC = 'waSender';
export const LIST_KIND = 'walist';
export const SENDER_BY = 'sender phone';
export const IN_FLIGHT_MS = 3 * 60 * 1000;
export const FAIL_RETRY_MS = 60 * 1000;
export const MAX_FAILS = 2;            // tries per message before it is set aside
export const PAUSE_AFTER = 3;          // failures in a row before the phone is paused
export const IDLE_WAIT = 60;           // seconds to wait when there is nothing to send
export const PAUSED_WAIT = 300;
export const MAX_WAIT = 300;          // the phone checks in at least every 5 minutes, so the Office knows it is alive
export const WA_PACKAGE = 'com.whatsapp.w4b';   // WhatsApp Business on Android
export const DEFAULTS = Object.freeze({ cap: 60, startHour: 9, endHour: 21, gapMin: 30, gapMax: 90 });
export const LIMITS = Object.freeze({ cap: [1, 300], startHour: [0, 23], endHour: [1, 24], gapMin: [10, 3600], gapMax: [10, 7200] });
const SG = 8 * 3600 * 1000;
const DAY = 24 * 3600 * 1000;

export class SenderError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

/* ─── Time in Singapore ─── */
export function sgDay(ms) { return new Date(Number(ms) + SG).toISOString().slice(0, 10); }
export function sgHour(ms) { return new Date(Number(ms) + SG).getUTCHours(); }
// The moment a Singapore day reaches an hour (hour 24 = the next midnight).
export function sgAt(day, hour) { return Date.parse(day + 'T00:00:00Z') - SG + hour * 3600 * 1000; }
export function addDays(day, n) { return new Date(Date.parse(day + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10); }

/* ─── The key ─── */
export function hashKey(key) { return createHash('sha256').update(String(key || ''), 'utf8').digest('hex'); }
export function keyMatches(key, keyHash) {
  const k = String(key || '');
  if (!/^[A-Za-z0-9_-]{24,128}$/.test(k) || !/^[0-9a-f]{64}$/.test(String(keyHash || ''))) return false;
  const a = Buffer.from(hashKey(k), 'hex'), b = Buffer.from(String(keyHash), 'hex');
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/* ─── Cleaning what is stored ─── */
const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const clamp = (v, [lo, hi], d) => Math.min(hi, Math.max(lo, Math.round(num(v, d))));
const msOf = v => {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  return num(v, 0);
};
export function normalizeSender(raw) {
  const r = raw || {};
  const s = {
    keyHash: /^[0-9a-f]{64}$/.test(String(r.keyHash || '')) ? String(r.keyHash) : '',
    paused: !!r.paused, pauseReason: String(r.pauseReason || ''),
    cap: clamp(r.cap, LIMITS.cap, DEFAULTS.cap),
    startHour: clamp(r.startHour, LIMITS.startHour, DEFAULTS.startHour),
    endHour: clamp(r.endHour, LIMITS.endHour, DEFAULTS.endHour),
    gapMin: clamp(r.gapMin, LIMITS.gapMin, DEFAULTS.gapMin),
    gapMax: clamp(r.gapMax, LIMITS.gapMax, DEFAULTS.gapMax),
    day: /^\d{4}-\d{2}-\d{2}$/.test(String(r.day || '')) ? String(r.day) : '',
    sentToday: Math.max(0, Math.floor(num(r.sentToday, 0))),
    nextAt: msOf(r.nextAt), lastSentAt: msOf(r.lastSentAt), lastSeenAt: msOf(r.lastSeenAt),
    lastError: String(r.lastError || ''), failStreak: Math.max(0, Math.floor(num(r.failStreak, 0))),
    inFlight: r.inFlight && r.inFlight.list && r.inFlight.key ? { list: String(r.inFlight.list), key: String(r.inFlight.key), at: msOf(r.inFlight.at) } : null
  };
  if (s.endHour <= s.startHour) s.endHour = Math.min(24, s.startHour + 1);
  if (s.gapMax < s.gapMin) s.gapMax = s.gapMin;
  return s;
}
export function normalizeQueueList(raw, id) {
  const r = raw || {};
  const queue = {};
  Object.entries(r.queue || {}).forEach(([k, v]) => {
    if (!v || typeof v !== 'object') return;
    const phone = String(v.phone || '').replace(/\D/g, '');
    const text = String(v.text || '');
    if (phone.length < 8 || !text.trim()) return;
    queue[k] = { phone, text, name: String(v.name || ''), at: msOf(v.at), by: String(v.by || ''), fails: Math.max(0, Math.floor(num(v.fails, 0))) };
  });
  return {
    id: id || String(r.id || ''), autoOn: !!r.autoOn, archived: !!r.archived,
    createdAt: msOf(r.createdAt) || num(String(id || '').replace(/^walist-/, ''), 0),
    queue, sent: r.sent && typeof r.sent === 'object' ? r.sent : {}
  };
}
// Sent today counts only today's messages.
export function sentTodayOf(sender, now) {
  const s = sender;
  return s.day === sgDay(now) ? s.sentToday : 0;
}

/* ─── What the phone does next ─── */
export function chatUrl(phone, text) { return 'https://wa.me/' + String(phone).replace(/\D/g, '') + '?text=' + encodeURIComponent(String(text || '')); }
function wait(seconds, reason, extra) { return Object.assign({ action: 'wait', seconds: Math.min(MAX_WAIT, Math.max(5, Math.ceil(seconds))), reason }, extra || {}); }
// The queue, oldest list first, each list's messages in the order they were queued.
export function queueOrder(lists) {
  const out = [];
  (lists || []).filter(l => l && l.autoOn && !l.archived).slice()
    .sort((a, b) => a.createdAt - b.createdAt || String(a.id).localeCompare(String(b.id)))
    .forEach(l => {
      Object.entries(l.queue).filter(([k]) => !(l.sent && l.sent[k]))
        .sort(([ka, a], [kb, b]) => a.at - b.at || ka.localeCompare(kb))
        .forEach(([key, q]) => out.push({ list: l.id, key, phone: q.phone, text: q.text, name: q.name, fails: q.fails }));
    });
  return out;
}
export function decideNext(senderRaw, lists, now) {
  const s = normalizeSender(senderRaw);
  const day = sgDay(now);
  const hour = sgHour(now);
  const queue = queueOrder(lists);
  const info = { waiting: queue.length, sentToday: sentTodayOf(s, now), cap: s.cap };
  if (s.paused) return wait(PAUSED_WAIT, 'paused', info);
  if (!queue.length) return wait(IDLE_WAIT, 'empty', info);
  if (hour < s.startHour) return wait((sgAt(day, s.startHour) - now) / 1000, 'before-hours', info);
  if (hour >= s.endHour) return wait((sgAt(addDays(day, 1), s.startHour) - now) / 1000, 'after-hours', info);
  if (info.sentToday >= s.cap) return wait((sgAt(addDays(day, 1), s.startHour) - now) / 1000, 'daily-cap', info);
  // A message handed out and not reported: the same one again, never a second one.
  if (s.inFlight && now - s.inFlight.at < IN_FLIGHT_MS) {
    const same = queue.find(q => q.list === s.inFlight.list && q.key === s.inFlight.key);
    if (same) return Object.assign({ action: 'send', again: true, url: chatUrl(same.phone, same.text), pkg: WA_PACKAGE }, same, info);
  }
  if (s.nextAt > now) return wait((s.nextAt - now) / 1000, 'pacing', info);
  const item = queue[0];
  return Object.assign({ action: 'send', url: chatUrl(item.phone, item.text), pkg: WA_PACKAGE }, item, info);
}
// What to store when a message is handed out.
export function claimPatch(item, now) {
  return { inFlight: { list: item.list, key: item.key, at: now }, lastSeenAt: now };
}

/* ─── The phone reports back ─── */
export function gapMs(senderRaw, rand) {
  const s = normalizeSender(senderRaw);
  const r = typeof rand === 'number' ? rand : Math.random();
  return Math.round((s.gapMin + (s.gapMax - s.gapMin) * Math.min(1, Math.max(0, r))) * 1000);
}
// report: { list, key, ok, error }. Returns the two patches to write, as plain
// objects of dotted paths → values (DELETE marks a field to remove).
export const DELETE = Symbol('delete');
export function applyReport(senderRaw, listRaw, report, now, rand) {
  const s = normalizeSender(senderRaw);
  const l = normalizeQueueList(listRaw, report.list);
  const key = String(report.key || '');
  const q = l.queue[key];
  const day = sgDay(now);
  const senderPatch = { lastSeenAt: now };
  const listPatch = {};
  const inFlightHere = s.inFlight && s.inFlight.list === l.id && s.inFlight.key === key;
  if (inFlightHere) senderPatch.inFlight = DELETE;
  if (!q) {
    // Stopped in the Office, or reported twice: nothing more to do.
    return { senderPatch, listPatch, result: 'not-queued' };
  }
  if (report.ok) {
    const prev = l.sent[key] && l.sent[key].at ? l.sent[key] : null;
    listPatch['sent.' + key] = {
      at: now, firstAt: prev ? (msOf(prev.firstAt) || msOf(prev.at)) : now, n: prev ? (num(prev.n, 1) + 1) : 1,
      by: SENDER_BY, phone: q.phone, how: 'auto'
    };
    listPatch['queue.' + key] = DELETE;
    listPatch['failed.' + key] = DELETE;
    if (Object.keys(l.queue).length === 1) listPatch.autoOn = false;
    Object.assign(senderPatch, {
      day, sentToday: (s.day === day ? s.sentToday : 0) + 1, lastSentAt: now,
      nextAt: now + gapMs(s, rand), failStreak: 0, lastError: ''
    });
    return { senderPatch, listPatch, result: 'sent' };
  }
  const error = String(report.error || 'The phone could not press Send').slice(0, 300);
  const fails = q.fails + 1;
  if (fails >= MAX_FAILS) {
    listPatch['queue.' + key] = DELETE;
    listPatch['failed.' + key] = { at: now, error, phone: q.phone, name: q.name };
    if (Object.keys(l.queue).length === 1) listPatch.autoOn = false;
  } else {
    listPatch['queue.' + key + '.fails'] = fails;
  }
  const streak = s.failStreak + 1;
  Object.assign(senderPatch, { failStreak: streak, lastError: error, nextAt: now + FAIL_RETRY_MS });
  if (streak >= PAUSE_AFTER) {
    senderPatch.paused = true;
    senderPatch.pauseReason = streak + ' messages in a row could not be sent. Check the sender phone, then press Resume in the Office.';
  }
  return { senderPatch, listPatch, result: fails >= MAX_FAILS ? 'failed' : 'retry' };
}

/* ─── The request ─── */
export function parseRequest(query, body) {
  const q = Object.assign({}, query || {}, body && typeof body === 'object' ? body : {});
  const action = String(q.a || q.action || 'next');
  if (!['next', 'done', 'ping'].includes(action)) throw new SenderError(400, 'bad-action', 'Unknown action.');
  const out = { action, key: String(q.k || q.key || '') };
  if (action === 'done') {
    out.list = String(q.list || '');
    out.item = String(q.item || '');
    if (!/^walist-\d{10,}$/.test(out.list) || !/^[A-Za-z0-9_-]{1,128}$/.test(out.item)) throw new SenderError(400, 'bad-report', 'Which message is this about?');
    const ok = String(q.ok == null ? '1' : q.ok).toLowerCase();
    out.ok = ['1', 'true', 'yes', 'ok'].includes(ok);
    out.error = String(q.error || '').slice(0, 300);
  }
  return out;
}
// What the phone sees: short, flat, easy to read in an Automate flow.
export function phoneView(decision) {
  if (decision.action !== 'send') {
    return { ok: true, action: 'wait', seconds: decision.seconds, reason: decision.reason, waiting: decision.waiting, sentToday: decision.sentToday, cap: decision.cap };
  }
  return {
    ok: true, action: 'send', list: decision.list, item: decision.key, name: decision.name, phone: decision.phone,
    url: decision.url, pkg: decision.pkg, again: !!decision.again, waiting: decision.waiting, sentToday: decision.sentToday, cap: decision.cap
  };
}
