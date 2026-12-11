/* ═══════════════════════════════════════════════════════════════════════════
   📲 POLYMATH OFFICE — WhatsApp lists, the rules (whatsapp-list-core.mjs v1.0.0)

   The 📲 WhatsApp tab (whatsapp-list.mjs) sends ANY message to a list of
   parents from the centre's own WhatsApp, one tap each, and keeps a record of
   who was sent and when, so nobody is sent twice and nobody is missed.

   A "list" is one message to one group of people:
     officeSettings/walist-<ms>  (kind 'walist')
       title        a short name ("Chinese New Year closure"), shown in the lists
       message      the text; {parent} and {children} are filled in per family
       who          { status, search, filters }  the same family filters as the
                    Families and Announce tabs (level, subject, mode, day, slot…)
       extra        [{ id, name, phone }]  people who are not a family (a trial
                    parent, a teacher) added by hand
       removed      { key: true }  taken off this list
       edits        { key: text }  this family's own wording
       sent         { key: { at, firstAt, n, by, phone, how } }
                      at       when the chat was last opened (ms)
                      firstAt  the first time
                      n        how many times it was opened
                      by       the admin's email
                      how      'open' (the 💬 button) or 'mark' (marked by hand)
       createdAt, createdBy, archived, updatedAt, updatedBy

   A row's key is the family id, or 'x_<id>' for an extra person. A family
   sent and then filtered out stays on the list (under Sent), so the record of
   who got the message never disappears.

   Everything here is pure: no Firestore, no DOM. Tested by
   tools/office-walist-tests.mjs, driven in a browser by
   tools/office-walist-browser.mjs.
   ═══════════════════════════════════════════════════════════════════════════ */
import {
  announceAudience, fillAnnouncement, normalizeWhatsapp, displayPhone, whatsappLink,
  cleanFamilyFilters, activeFamilyFilters, audienceSummary, normText, plural, listJoin,
  ANNOUNCE_STATUSES
} from './office-core.mjs?v=1.17.0';

export const WL_VERSION = '1.2.0';
export const LIST_KIND = 'walist';
export const LIST_PREFIX = 'walist-';
export const TITLE_MAX = 80;
export const MESSAGE_MAX = 4000;
export const NAME_MAX = 80;
export const EXTRA_MAX = 200;
export const TOKENS = Object.freeze([
  Object.freeze({ token: '{parent}', label: 'Parent\'s name', example: 'Mrs Tan' }),
  Object.freeze({ token: '{children}', label: 'Children\'s names', example: 'Jun Wei and Mei' })
]);
export const STATUSES = ANNOUNCE_STATUSES;
export const SHOW = Object.freeze([
  Object.freeze({ key: 'all', label: 'Everyone' }),
  Object.freeze({ key: 'todo', label: 'Still to send' }),
  Object.freeze({ key: 'sent', label: 'Sent' })
]);
const SG = 8 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/* ─── 1. A list document ─── */
export function listDocId(ms) { return LIST_PREFIX + Math.floor(Number(ms) || Date.now()); }
export function isListId(id) { return /^walist-\d{10,}$/.test(String(id || '')); }
const str = (v, max) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').slice(0, max || 10000);
const msOf = v => {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  const n = Number(v); return Number.isFinite(n) ? n : 0;
};
export function cleanWho(raw) {
  const w = raw || {};
  const status = STATUSES.some(s => s.key === w.status) ? w.status : 'active';
  const out = { status, search: str(w.search, 120).trim(), filters: cleanFamilyFilters(w.filters) };
  // 🤖 v1.2.0: a list made by the autopilot names its families one by one.
  const ids = cleanIds(w.ids);
  if (ids.length) out.ids = ids;
  return out;
}
export const IDS_MAX = 600;
export function cleanIds(raw) {
  return [...new Set((Array.isArray(raw) ? raw : []).map(x => String(x || '').trim()).filter(x => /^[A-Za-z0-9_-]{1,64}$/.test(x)))].slice(0, IDS_MAX);
}
export function cleanSent(raw) {
  const out = {};
  Object.entries(raw || {}).forEach(([k, v]) => {
    if (!v || typeof v !== 'object') return;
    const at = msOf(v.at);
    if (!at) return;
    out[k] = {
      at, firstAt: msOf(v.firstAt) || at, n: Math.max(1, Math.floor(Number(v.n) || 1)),
      by: String(v.by || ''), phone: String(v.phone || ''), how: ['mark', 'auto'].includes(v.how) ? v.how : 'open'
    };
  });
  return out;
}
// 🤖 v1.1.0: messages waiting for the sender phone, and those it could not send.
export function cleanQueue(raw) {
  const out = {};
  Object.entries(raw || {}).forEach(([k, v]) => {
    if (!v || typeof v !== 'object') return;
    const phone = normalizeWhatsapp(v.phone);
    const text = str(v.text, MESSAGE_MAX);
    if (!phone || !text.trim()) return;
    out[k] = { phone, text, name: str(v.name, NAME_MAX), at: msOf(v.at), by: String(v.by || ''), fails: Math.max(0, Math.floor(Number(v.fails) || 0)) };
  });
  return out;
}
export function cleanFailed(raw) {
  const out = {};
  Object.entries(raw || {}).forEach(([k, v]) => {
    if (!v || typeof v !== 'object' || !msOf(v.at)) return;
    out[k] = { at: msOf(v.at), error: str(v.error, 300), phone: String(v.phone || ''), name: str(v.name, NAME_MAX) };
  });
  return out;
}
export function cleanExtra(raw) {
  const out = [];
  const seen = new Set();
  (Array.isArray(raw) ? raw : []).forEach(x => {
    if (!x) return;
    const phone = normalizeWhatsapp(x.phone);
    const id = String(x.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 20);
    if (!phone || !id || seen.has(id)) return;
    seen.add(id);
    out.push({ id, name: str(x.name, NAME_MAX).trim(), phone });
  });
  return out.slice(0, EXTRA_MAX);
}
export function normalizeList(raw, id) {
  const r = raw || {};
  const edits = {};
  Object.entries(r.edits || {}).forEach(([k, v]) => { const t = str(v, MESSAGE_MAX).trim(); if (t) edits[k] = t; });
  const removed = {};
  Object.entries(r.removed || {}).forEach(([k, v]) => { if (v) removed[k] = true; });
  return {
    id: id || r.id || '',
    kind: LIST_KIND,
    title: str(r.title, TITLE_MAX).replace(/\s+/g, ' ').trim(),
    message: str(r.message, MESSAGE_MAX),
    who: cleanWho(r.who),
    extra: cleanExtra(r.extra),
    removed, edits,
    sent: cleanSent(r.sent),
    queue: cleanQueue(r.queue), failed: cleanFailed(r.failed), autoOn: !!r.autoOn,
    createdAt: msOf(r.createdAt) || (isListId(id) ? Number(String(id).slice(LIST_PREFIX.length)) : 0),
    createdBy: String(r.createdBy || ''),
    archived: !!r.archived,
    updatedAt: msOf(r.updatedAt)
  };
}
// The first words of the message, when no title was given.
export function autoTitle(message) {
  const line = String(message || '').replace(/\{\s*(parent|children)\s*\}/gi, (m, w) => w.toLowerCase()).split('\n')
    .map(s => s.replace(/^\s*(hi|hello|dear)\b[^,!.\n]{0,40}[,!.]?\s*/i, '').trim()).find(Boolean) || '';
  if (!line) return '';
  const words = line.replace(/\*+/g, '').split(/\s+/);
  let t = '';
  for (const w of words) { if ((t + ' ' + w).trim().length > 48) break; t = (t + ' ' + w).trim(); }
  return (t || line.slice(0, 48)) + (t.length < line.length ? '…' : '');
}
export function listTitle(list) {
  const l = list || {};
  return l.title || autoTitle(l.message) || 'Untitled message';
}
export function newList(opts) {
  const o = opts || {};
  const at = o.at || Date.now();
  return {
    kind: LIST_KIND, title: str(o.title, TITLE_MAX).trim(), message: str(o.message, MESSAGE_MAX),
    who: cleanWho(o.who), extra: [], removed: {}, edits: {}, sent: {},
    createdAt: at, createdBy: String(o.by || ''), archived: false
  };
}
// A copy of a list to send again: same message and people, nobody sent yet.
export function copyOfList(list, opts) {
  const l = normalizeList(list);
  const o = opts || {};
  const t = listTitle(l);
  return Object.assign(newList({ title: (/\(again\)$/.test(t) ? t : t + ' (again)').slice(0, TITLE_MAX), message: l.message, who: l.who, by: o.by, at: o.at }),
    { extra: l.extra, removed: Object.assign({}, l.removed), edits: Object.assign({}, l.edits) });
}

/* ─── 2. The message ─── */
// {anything} we do not fill in.
export function unknownTokens(text) {
  const known = TOKENS.map(t => t.token.slice(1, -1));
  return [...new Set((String(text || '').match(/\{[^{}\n]{1,30}\}/g) || [])
    .filter(t => !known.includes(t.slice(1, -1).trim().toLowerCase())))];
}
export function messageProblems(text) {
  const t = String(text || '');
  const out = [];
  if (!t.trim()) out.push({ level: 'block', text: 'Write the message first.' });
  if (t.length > MESSAGE_MAX) out.push({ level: 'warn', text: 'The message is cut to ' + MESSAGE_MAX + ' characters.' });
  const unk = unknownTokens(t);
  if (unk.length) out.push({ level: 'warn', text: unk.join(', ') + (unk.length === 1 ? ' is' : ' are') + ' not filled in — use {parent} or {children}, or it is sent as typed.' });
  // WhatsApp links get long: a computer's browser copes with ~2,000 encoded characters best.
  if (encodeURIComponent(t).length > 6000) out.push({ level: 'warn', text: 'A very long message: if WhatsApp opens empty, shorten it or paste it in yourself (📋 Copy).' });
  return out;
}
// The text one family (or one extra person) gets.
export function fillMessage(text, row) {
  const r = row || {};
  if (r.extra) {
    const name = String(r.parentName || '').trim() || 'there';
    return String(text || '').replace(/\{\s*parent\s*\}/gi, name).replace(/\{\s*children\s*\}/gi, 'your child').trim();
  }
  return fillAnnouncement(text, r.family || { parentName: r.parentName, students: [] }, r.childOk || null).trim();
}
export function chatLink(phone, text, web) { return whatsappLink(phone, text, web); }

/* ─── 3. Who is on the list ─── */
// ctx: the same as announceAudience's (schedule, invoices, payments, today, record),
// plus families (all of them, for those sent and filtered out since).
export function listRows(list, families, ctx) {
  const l = normalizeList(list, (list || {}).id);
  const c = ctx || {};
  const fams = families || [];
  const byId = new Map(fams.map(f => [f.id, f]));
  // A list of chosen families (the autopilot's) is exactly those, whatever their status.
  const ids = l.who.ids && l.who.ids.length ? new Set(l.who.ids) : null;
  const aud0 = ids ? announceAudience(fams.filter(f => ids.has(f.id)), { status: 'all', search: '', filters: {}, excluded: [] }, c)
    : announceAudience(fams, { status: l.who.status, search: l.who.search, filters: l.who.filters, excluded: [] }, c);
  const aud = ids ? Object.assign({}, aud0, { rows: aud0.rows.filter(r => ids.has(r.familyId)) }) : aud0;
  const rows = [];
  const seen = new Set();
  const make = (fam, childOk, inFilter) => {
    const key = fam.id;
    const phone = normalizeWhatsapp(fam.whatsapp);
    const row = {
      key, familyId: fam.id, extra: false, family: fam, childOk,
      parentName: String(fam.parentName || '').trim(), children: (aud.rows.find(r => r.familyId === fam.id) || {}).children
        || (fam.students || []).filter(s => s.status !== 'left' && s.name).map(s => s.name),
      phone, noPhone: !phone, inFilter,
      removed: !!l.removed[key], edited: Object.prototype.hasOwnProperty.call(l.edits, key),
      sent: l.sent[key] || null, queued: l.queue[key] || null, failed: l.failed[key] || null
    };
    row.text = row.edited ? l.edits[key] : fillMessage(l.message, row);
    return row;
  };
  aud.rows.forEach(r => {
    const fam = byId.get(r.familyId);
    if (!fam) return;
    seen.add(fam.id);
    rows.push(make(fam, r.childOk, true));
  });
  // Sent (or edited) earlier, but no longer matching the filters: kept, so the record stays.
  Object.keys(l.sent).forEach(k => {
    if (seen.has(k) || k.startsWith('x_')) return;
    const fam = byId.get(k);
    if (!fam) return;
    seen.add(k);
    rows.push(make(fam, null, false));
  });
  l.extra.forEach(x => {
    const key = 'x_' + x.id;
    const row = {
      key, familyId: '', extraId: x.id, extra: true, family: null, childOk: null,
      parentName: x.name, children: [], phone: x.phone, noPhone: !x.phone, inFilter: true,
      removed: !!l.removed[key], edited: Object.prototype.hasOwnProperty.call(l.edits, key),
      sent: l.sent[key] || null, queued: l.queue[key] || null, failed: l.failed[key] || null
    };
    row.text = row.edited ? l.edits[key] : fillMessage(l.message, row);
    rows.push(row);
  });
  // A sent row that was deleted from Families: still on record by its phone.
  Object.entries(l.sent).forEach(([k, s]) => {
    if (seen.has(k) || k.startsWith('x_')) return;
    if (byId.has(k)) return;
    rows.push({
      key: k, familyId: k, extra: false, family: null, childOk: null, gone: true,
      parentName: '(no longer in Families)', children: [], phone: normalizeWhatsapp(s.phone), noPhone: !s.phone, inFilter: false,
      removed: false, edited: false, sent: s, text: ''
    });
  });
  // The same number twice (two families on one phone): the second is flagged.
  const phones = new Map();
  rows.forEach(r => {
    if (!r.phone || r.removed) return;
    if (phones.has(r.phone)) r.dupOf = phones.get(r.phone); else phones.set(r.phone, r.parentName || 'another family');
  });
  return rows;
}
export function rowState(r) {
  if (r.sent) return 'sent';
  if (r.removed) return 'removed';
  if (r.noPhone) return 'nophone';
  if (r.queued) return 'queued';
  return 'todo';
}
export function listCounts(rows) {
  const c = { total: 0, sent: 0, todo: 0, noPhone: 0, removed: 0, notInFilter: 0, marked: 0, twice: 0, queued: 0, auto: 0, failed: 0 };
  (rows || []).forEach(r => {
    const s = rowState(r);
    if (s === 'removed') { c.removed++; return; }
    c.total++;
    if (s === 'sent') { c.sent++; if (r.sent.how === 'mark') c.marked++; if (r.sent.how === 'auto') c.auto++; if (r.sent.n > 1) c.twice++; if (!r.inFilter) c.notInFilter++; }
    else if (s === 'nophone') c.noPhone++;
    else if (s === 'queued') c.queued++;
    else { c.todo++; if (r.failed) c.failed++; }
  });
  c.pct = c.total ? Math.round(c.sent / c.total * 100) : 0;
  c.done = c.total > 0 && c.todo === 0 && c.queued === 0;
  return c;
}
// To send first, A–Z; then the sent, the latest at the top.
export function sortRows(rows) {
  const name = r => normText(r.parentName);
  const order = { todo: 0, queued: 1, nophone: 2, sent: 3, removed: 4 };
  return (rows || []).slice().sort((a, b) => {
    const sa = rowState(a), sb = rowState(b);
    if (sa !== sb) return order[sa] - order[sb];
    if (sa === 'sent') return b.sent.at - a.sent.at || name(a).localeCompare(name(b));
    return name(a).localeCompare(name(b));
  });
}
// 'all' keeps everyone in one steady A–Z order (a tick never moves a row);
// 'todo' is only those still to send; 'sent' is the latest sent first.
export function sortSteady(rows) {
  const name = r => normText(r.parentName);
  return (rows || []).slice().sort((a, b) => (rowState(a) === 'removed') - (rowState(b) === 'removed') || name(a).localeCompare(name(b)));
}
export function showRows(rows, show, search) {
  const words = normText(search).split(' ').filter(Boolean);
  return (show === 'all' ? sortSteady(rows) : sortRows(rows)).filter(r => {
    const s = rowState(r);
    if (show === 'todo' && s !== 'todo' && s !== 'nophone' && s !== 'queued') return false;
    if (show === 'sent' && s !== 'sent') return false;
    if (show !== 'all' && s === 'removed') return false;
    if (!words.length) return true;
    const hay = normText([r.parentName, r.phone, displayPhone(r.phone), ...(r.children || [])].join(' '));
    return words.every(w => hay.includes(w));
  });
}
// The next person to message: the first unsent row with a number.
export function nextRow(rows, afterKey) {
  const todo = sortRows(rows).filter(r => rowState(r) === 'todo');
  if (!todo.length) return null;
  if (afterKey) {
    const all = sortSteady(rows);   // the order the admin sees under Everyone
    const i = all.findIndex(r => r.key === afterKey);
    const later = all.slice(i + 1).find(r => rowState(r) === 'todo');
    if (later) return later;
  }
  return todo[0];
}

/* ─── 4. Marking ─── */
export function sentEntry(prev, opts) {
  const o = opts || {};
  const at = o.at || Date.now();
  const p = prev && prev.at ? prev : null;
  return {
    at, firstAt: p ? (p.firstAt || p.at) : at, n: p ? (p.n || 1) + 1 : 1,
    by: String(o.by || ''), phone: String(o.phone || (p && p.phone) || ''), how: o.how === 'mark' ? 'mark' : 'open'
  };
}
// A sent row clicked again: is it worth a warning?
export function sendAgainWarning(row, now) {
  if (!row || !row.sent) return '';
  return 'Already sent to ' + (row.parentName || 'this person') + ' ' + whenText(row.sent.at, now) + (row.sent.by ? ' by ' + whoText(row.sent.by) : '') + '.';
}

/* ─── 5. Words ─── */
const sgParts = ms => {
  const d = new Date(Number(ms) + SG);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), wd: d.getUTCDay(), h: d.getUTCHours(), mi: d.getUTCMinutes() };
};
const sgDayNo = ms => Math.floor((Number(ms) + SG) / DAY_MS);
export function timeText(ms) {
  const p = sgParts(ms);
  const h12 = p.h % 12 || 12;
  return h12 + ':' + String(p.mi).padStart(2, '0') + ' ' + (p.h < 12 ? 'AM' : 'PM');
}
// "today 3:42 PM", "yesterday 9:05 AM", "Tue 1 Dec, 3:42 PM", "Tue 1 Dec 2025, 3:42 PM"
export function whenText(ms, now) {
  if (!ms) return '';
  const n = now || Date.now();
  const diff = sgDayNo(n) - sgDayNo(ms);
  const t = timeText(ms);
  if (diff === 0) {
    const mins = Math.floor((n - ms) / 60000);
    if (mins >= 0 && mins < 1) return 'just now (' + t + ')';
    if (mins >= 1 && mins < 60) return mins + ' min ago (' + t + ')';
    return 'today ' + t;
  }
  if (diff === 1) return 'yesterday ' + t;
  const p = sgParts(ms), q = sgParts(n);
  return WEEKDAYS[p.wd] + ' ' + p.d + ' ' + MONTHS[p.mo] + (p.y !== q.y ? ' ' + p.y : '') + ', ' + t;
}
// A short time for "first sent": just the time when it is the same day.
export function shortWhen(ms, now) {
  if (!ms) return '';
  const n = now || Date.now();
  return sgDayNo(n) === sgDayNo(ms) ? timeText(ms) : whenText(ms, n);
}
// For a record that is read later: always the full date.
export function absText(ms) {
  if (!ms) return '';
  const p = sgParts(ms);
  return WEEKDAYS[p.wd] + ' ' + p.d + ' ' + MONTHS[p.mo] + ' ' + p.y + ', ' + timeText(ms);
}
export function dateText(ms, now) {
  if (!ms) return '';
  const p = sgParts(ms), q = sgParts(now || Date.now());
  return WEEKDAYS[p.wd] + ' ' + p.d + ' ' + MONTHS[p.mo] + (p.y !== q.y ? ' ' + p.y : '');
}
// "chungzhikai@gmail.com" → "chungzhikai"; the admins' own names where known.
const NAMES = { 'chungzhikai@gmail.com': 'Zhi Kai', 'admin@polymathlc.com.sg': 'admin@', 'support@polymathlc.com.sg': 'support@' };
export function whoText(email) {
  const e = String(email || '').toLowerCase();
  return NAMES[e] || e.split('@')[0] || '';
}
export function whoSummary(who, schedule) {
  const w = cleanWho(who);
  if (w.ids) return plural(w.ids.length, 'family', 'families') + ' chosen by the autopilot';
  return audienceSummary({ status: w.status, search: w.search, filters: w.filters }, schedule);
}
export function filterCount(who) { return activeFamilyFilters(cleanWho(who).filters).filter(k => k !== 'month').length; }
export function progressText(c) {
  if (!c.total) return 'Nobody on this list yet';
  if (c.done && !c.noPhone) return '✓ All ' + c.total + ' sent';
  return c.sent + ' of ' + c.total + ' sent' + (c.todo ? ' · ' + c.todo + ' to go' : '') + (c.queued ? ' · ' + c.queued + ' queued for the phone' : '') + (c.noPhone ? ' · ' + c.noPhone + ' without a number' : '');
}
// A list in the side list.
export function listSummary(list, rows, now) {
  const l = normalizeList(list, (list || {}).id);
  const c = listCounts(rows);
  const last = Object.values(l.sent).reduce((m, s) => Math.max(m, s.at), 0);
  return {
    id: l.id, title: listTitle(l), counts: c, created: dateText(l.createdAt, now),
    lastSent: last ? whenText(last, now) : '', archived: l.archived
  };
}

/* ─── 6. A record to keep ─── */
export function listCsv(list, rows, now) {
  const l = normalizeList(list, (list || {}).id);
  const esc = v => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [['Parent', 'Children', 'WhatsApp', 'Status', 'Sent at', 'First sent', 'Times opened', 'By', 'How']];
  sortRows(rows).forEach(r => {
    const s = rowState(r);
    lines.push([r.parentName, listJoin(r.children || []), displayPhone(r.phone),
      s === 'sent' ? 'Sent' : s === 'removed' ? 'Taken off' : s === 'nophone' ? 'No WhatsApp number' : s === 'queued' ? 'Queued for the sender phone' : 'Not sent',
      r.sent ? absText(r.sent.at) : '', r.sent && r.sent.n > 1 ? absText(r.sent.firstAt) : '',
      r.sent ? r.sent.n : '', r.sent ? whoText(r.sent.by) : '', r.sent ? (r.sent.how === 'mark' ? 'Marked by hand' : r.sent.how === 'auto' ? 'Sender phone' : 'Opened WhatsApp') : '']);
  });
  return '﻿' + '# ' + listTitle(l) + '\n' + lines.map(row => row.map(esc).join(',')).join('\n') + '\n';
}
// Plain text for pasting somewhere: "✓ Mrs Tan — today 3:42 PM".
export function listReport(list, rows, now) {
  const l = normalizeList(list, (list || {}).id);
  const c = listCounts(rows);
  const out = ['📲 ' + listTitle(l), progressText(c), ''];
  sortRows(rows).forEach(r => {
    const s = rowState(r);
    if (s === 'removed') return;
    out.push((s === 'sent' ? '✓ ' : s === 'nophone' ? '⚠ ' : '○ ') + (r.parentName || 'Unnamed')
      + (s === 'sent' ? ' — ' + whenText(r.sent.at, now) : s === 'nophone' ? ' — no WhatsApp number' : ' — not sent'));
  });
  return out.join('\n');
}
export { plural, displayPhone, normalizeWhatsapp };

/* ─── 7. 🤖 The sender phone (v1.1.0) ───
   officeSettings/waSender, shared with the waSender function
   (wasender-function/functions/core.js, which owns the rules about pace). */
export const SENDER_DOC = 'waSender';
export const SENDER_URL = 'https://us-central1-mathgen--app.cloudfunctions.net/waSender';
export const SENDER_DEFAULTS = Object.freeze({ cap: 60, startHour: 9, endHour: 21, gapMin: 30, gapMax: 90 });
export const SENDER_LIMITS = Object.freeze({ cap: [1, 300], startHour: [0, 23], endHour: [1, 24], gapMin: [10, 3600], gapMax: [10, 7200] });
export const ONLINE_MS = 7 * 60 * 1000;   // the phone checks in at least every 5 minutes
const clampN = (v, [lo, hi], d) => { const n = Number(v); return Math.min(hi, Math.max(lo, Math.round(Number.isFinite(n) ? n : d))); };
export function normalizeSender(raw) {
  const r = raw || {};
  const s = {
    keyHash: /^[0-9a-f]{64}$/.test(String(r.keyHash || '')) ? String(r.keyHash) : '',
    keyMadeAt: msOf(r.keyMadeAt), keyMadeBy: String(r.keyMadeBy || ''),
    paused: !!r.paused, pauseReason: String(r.pauseReason || ''),
    day: String(r.day || ''), sentToday: Math.max(0, Math.floor(Number(r.sentToday) || 0)),
    nextAt: msOf(r.nextAt), lastSentAt: msOf(r.lastSentAt), lastSeenAt: msOf(r.lastSeenAt),
    lastError: String(r.lastError || ''), failStreak: Math.max(0, Math.floor(Number(r.failStreak) || 0))
  };
  Object.keys(SENDER_DEFAULTS).forEach(k => { s[k] = clampN(r[k], SENDER_LIMITS[k], SENDER_DEFAULTS[k]); });
  if (s.endHour <= s.startHour) s.endHour = Math.min(24, s.startHour + 1);
  if (s.gapMax < s.gapMin) s.gapMax = s.gapMin;
  return s;
}
export function cleanSenderSettings(d) {
  const s = normalizeSender(d);
  return { cap: s.cap, startHour: s.startHour, endHour: s.endHour, gapMin: s.gapMin, gapMax: s.gapMax };
}
const sgDayOf = ms => new Date(Number(ms) + SG).toISOString().slice(0, 10);
export function hourText(h) {
  const n = Number(h) % 24;
  if (Number(h) === 24) return 'midnight';
  return (n % 12 || 12) + ' ' + (n < 12 ? 'AM' : 'PM');
}
// The phone at a glance: { state: 'none'|'never'|'online'|'offline'|'paused', text, sentToday }
export function senderStatus(raw, now) {
  const s = normalizeSender(raw);
  const n = now || Date.now();
  const sentToday = s.day === sgDayOf(n) ? s.sentToday : 0;
  const base = { sentToday, cap: s.cap, hours: hourText(s.startHour) + '–' + hourText(s.endHour) };
  if (!s.keyHash) return Object.assign(base, { state: 'none', text: 'Not set up yet' });
  if (s.paused) return Object.assign(base, { state: 'paused', text: 'Paused' + (s.pauseReason ? ': ' + s.pauseReason : '') });
  if (!s.lastSeenAt) return Object.assign(base, { state: 'never', text: 'Waiting for the phone to check in for the first time' });
  if (n - s.lastSeenAt <= ONLINE_MS) return Object.assign(base, { state: 'online', text: 'Phone online (checked in ' + whenText(s.lastSeenAt, n) + ')' });
  return Object.assign(base, { state: 'offline', text: 'Phone not seen since ' + whenText(s.lastSeenAt, n) + ' — is it on, unlocked and on Wi-Fi?' });
}
// When the next queued message should go, in words.
export function nextSendText(raw, now) {
  const s = normalizeSender(raw);
  const n = now || Date.now();
  const st = senderStatus(raw, n);
  if (st.state === 'paused' || st.state === 'none') return '';
  const hour = new Date(n + SG).getUTCHours();
  if (st.sentToday >= s.cap) return 'Today\'s ' + s.cap + ' are done: the rest go from ' + hourText(s.startHour) + ' tomorrow';
  if (hour < s.startHour) return 'Sending starts at ' + hourText(s.startHour);
  if (hour >= s.endHour) return 'Sending hours are over: the rest go from ' + hourText(s.startHour) + ' tomorrow';
  if (s.nextAt > n) return 'Next one at about ' + timeText(s.nextAt);
  return 'Next one as soon as the phone checks in';
}
// What to put in a list's queue: everyone still to send who has a number and a message.
export function queueEntries(rows, opts) {
  const o = opts || {};
  const out = {};
  (rows || []).forEach(r => {
    if (rowState(r) !== 'todo' || !r.phone || !String(r.text || '').trim()) return;
    out[r.key] = { phone: r.phone, text: r.text, name: r.parentName || '', at: (o.at || Date.now()), by: String(o.by || '') };
  });
  return out;
}
// How long the queue takes, at the middle of the gap, within the day's hours and cap.
export function queueEstimate(n, raw) {
  const s = normalizeSender(raw);
  if (!n) return '';
  const perDay = Math.min(s.cap, Math.floor((s.endHour - s.startHour) * 3600 / ((s.gapMin + s.gapMax) / 2)) + 1);
  if (n > perDay) return 'about ' + Math.ceil(n / perDay) + ' days (' + perDay + ' a day)';
  const mins = Math.max(1, Math.round(n * (s.gapMin + s.gapMax) / 2 / 60));
  return mins < 60 ? 'about ' + mins + ' min' : 'about ' + (Math.round(mins / 6) / 10) + ' hours';
}
export function makeKey(randomBytes) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return Array.from(randomBytes || []).slice(0, 32).map(b => abc[b % abc.length]).join('');
}
export function senderLink(key) { return SENDER_URL + '?k=' + encodeURIComponent(key); }


/* ─── 8. 🤖 Lists the autopilot makes (v1.2.0) ───
   The fees autopilot (tools/office-autopilot.mjs) puts invoices and reminders
   for the sender phone on a list of their own, one message per family, so the
   📲 WhatsApp tab shows exactly who was sent what and when, like any other list.
   items: [{ familyId, phone, text, name }] — a family appears once. */
export function autoList(opts) {
  const o = opts || {};
  const at = Number(o.at) || Date.now();
  const by = String(o.by || 'autopilot');
  const edits = {}, queue = {};
  const ids = [];
  (o.items || []).forEach(it => {
    const key = String(it && it.familyId || '');
    const phone = normalizeWhatsapp(it && it.phone);
    const text = str(it && it.text, MESSAGE_MAX);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(key) || !phone || !text.trim() || edits[key]) return;
    ids.push(key);
    edits[key] = text;
    queue[key] = { phone, text, name: str(it.name, NAME_MAX), at, by, fails: 0 };
  });
  return Object.assign(newList({ title: o.title, message: o.message || '(Each family has its own message, written by the autopilot.)', who: { status: 'all', ids }, by, at }),
    { who: { status: 'all', search: '', filters: cleanFamilyFilters({}), ids: ids.slice(0, IDS_MAX) }, edits, queue, autoOn: ids.length > 0, auto: true });
}
