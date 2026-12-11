/* ═══════════════════════════════════════════════════════════════════════════
   📲 POLYMATH OFFICE — the WhatsApp tab (whatsapp-list.mjs v1.0.0)

   polymathlc.com.sg/office/#whatsapp. Send ANY message to a list of parents
   from the centre's own WhatsApp, one tap each, and see at a glance who has
   been sent and when — so nobody is sent twice and nobody is missed:

     • ＋ New message: write it once; {parent} and {children} are filled in
       for each family. Give it a title or one is made from the first words.
     • Choose who: Active / Paused / Withdrawn / Everyone, then the same
       filters as Families (level, subject, mode, day, slot, school…), plus
       anyone not in Families added by hand (a trial parent, a teacher).
     • The list: everyone still to send at the top, A–Z; each has a green
       💬 WhatsApp button that opens WhatsApp (phone) or WhatsApp Web
       (computer) with the message typed in. Pressing it marks the row
       ✓ Sent with the time and who pressed it, at once, on every computer
       and phone the office is open on (the record is in Firestore).
     • ▶ Next: one big button that always opens the next person still to send.
     • Sent by hand already? ✓ Mark sent. Pressed by mistake? Undo.
       Not for this family? Take off. Their own wording? ✎ Edit.
     • Every list is kept under "Your lists", with how many were sent, so an
       old message can be checked ("did Mrs Tan get the CNY one?"), sent
       again as a new list, archived or deleted; ⬇ a spreadsheet of who got
       it and when, or 📋 the same as text.

   No WhatsApp API and no robot: the message goes from your own WhatsApp and
   you press send there (see the plan in the thread for automatic sending).

   A module of its own, loaded after office-app.mjs; it plugs into the office
   through window.PolymathOffice (VIEWS, S, C, render, ACT), like the Lessons
   tab. Its controls carry data-wl and are wired here. The rules are in
   whatsapp-list-core.mjs.

   Reads and writes officeSettings/walist-<ms> (kind 'walist'), so the office's
   Firestore rules already cover it (admins only) and need no change.
   ═══════════════════════════════════════════════════════════════════════════ */
import * as WL from './whatsapp-list-core.mjs?v=1.2.0';

const WL_UI_VERSION = '1.1.0';
const O = window.PolymathOffice;
const C = O.C;
const db = firebase.firestore();
const FV = firebase.firestore.FieldValue;
const FP = firebase.firestore.FieldPath;
const COL = 'officeSettings';
const TOUCH = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
const SAVE_DELAY = 700;
const LS_CUR = 'polymath-office-walist';
const LS_SHOW = 'polymath-office-walist-show';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lsGet = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
const lsSet = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* private window */ } };

const R = {
  lists: [], loaded: false, error: '',
  cur: lsGet(LS_CUR),
  show: ['todo', 'sent', 'all'].includes(lsGet(LS_SHOW)) ? lsGet(LS_SHOW) : 'all',
  search: '',
  msgDraft: {},       // listId → text being typed (saved after a pause)
  titleDraft: {},     // listId → title being typed
  saveTimers: {},
  panel: false,       // the filters are open
  addOpen: false, addName: '', addPhone: '', addError: '',
  open: {},           // row key → its message is shown
  editing: {},        // row key → own wording being typed
  lastOpened: '',     // the row whose chat was opened last (for ▶ Next)
  showArchived: false,
  confirmDelete: '',  // listId waiting for "Yes, delete"
  creating: false,
  unsub: null, started: false,
  local: {},          // listId → { sent:{}, removed:{}, edits:{}, queue:{} } shown before Firestore answers
  // 🤖 v1.1.0: the sender phone
  sender: WL.normalizeSender({}), senderRaw: {}, senderLoaded: false, senderUnsub: null,
  senderOpen: false, senderDraft: null, newKey: '', confirmQueue: '', tick: 0
};

/* ─── Data ─── */
function rerender() { if (O && typeof O.render === 'function') O.render(); }
function who() { return (O.S.user && O.S.user.email) || ''; }
function toast(msg, kind) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.className = 'toast show' + (kind === 'err' ? ' err' : kind === 'ok' ? ' ok' : '');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), kind === 'err' ? 7000 : 3800);
}
function failed(what, e) { console.error(what, e); toast(what + ': ' + ((e && e.message) || e), 'err'); }
function listRef(id) { return db.collection(COL).doc(id); }
function start() {
  if (R.started) return;
  R.started = true;
  R.unsub = db.collection(COL).where('kind', '==', WL.LIST_KIND).onSnapshot(snap => {
    R.lists = snap.docs.map(d => WL.normalizeList(d.data(), d.id)).sort((a, b) => b.createdAt - a.createdAt);
    // What Firestore now has replaces what was shown early.
    R.lists.forEach(l => { delete R.local[l.id]; });
    R.loaded = true; R.error = '';
    if (R.cur && !R.lists.some(l => l.id === R.cur) && !R.creating) R.cur = '';
    rerender();
  }, err => { R.error = (err && err.message) || 'could not be read'; R.loaded = true; rerender(); });
  R.senderUnsub = listRef(WL.SENDER_DOC).onSnapshot(d => {
    R.senderRaw = d.exists ? d.data() : {}; R.sender = WL.normalizeSender(R.senderRaw); R.senderLoaded = true; rerender();
  }, err => { console.warn('sender phone', err); R.senderLoaded = true; rerender(); });
  // "Checked in 2 min ago" and "next at" move with the clock.
  clearInterval(R.tick);
  R.tick = setInterval(() => { if (!document.hidden && O.S.view === 'whatsapp') rerender(); }, 30000);
}
function stop() {
  if (R.unsub) { try { R.unsub(); } catch (e) { /* gone */ } R.unsub = null; }
  if (R.senderUnsub) { try { R.senderUnsub(); } catch (e) { /* gone */ } R.senderUnsub = null; }
  clearInterval(R.tick);
  R.started = false;
}
firebase.auth().onAuthStateChanged(user => {
  setTimeout(function wait(tries) {
    if (!user) { stop(); return; }
    if (O.S.admin) { start(); return; }
    if ((tries || 0) < 40) setTimeout(() => wait((tries || 0) + 1), 250);
  }, 0);
});

// The list as shown: Firestore's copy with any taps not yet echoed back.
function curList() {
  const l = R.lists.find(x => x.id === R.cur) || (!R.cur ? null : null);
  if (!l) return null;
  const loc = R.local[l.id];
  if (!loc) return l;
  const out = Object.assign({}, l, { sent: Object.assign({}, l.sent), removed: Object.assign({}, l.removed), edits: Object.assign({}, l.edits), queue: Object.assign({}, l.queue) });
  Object.entries(loc.queue || {}).forEach(([k, v]) => { if (v) out.queue[k] = v; else delete out.queue[k]; });
  Object.entries(loc.sent || {}).forEach(([k, v]) => { if (v) out.sent[k] = v; else delete out.sent[k]; });
  Object.entries(loc.removed || {}).forEach(([k, v]) => { if (v) out.removed[k] = true; else delete out.removed[k]; });
  Object.entries(loc.edits || {}).forEach(([k, v]) => { if (v) out.edits[k] = v; else delete out.edits[k]; });
  return out;
}
function local(id) { return R.local[id] || (R.local[id] = { sent: {}, removed: {}, edits: {}, queue: {} }); }
function ctx() {
  return {
    schedule: O.S.schedule || { slots: {} }, invoices: O.S.invoices || [], payments: O.S.payments || [],
    today: C.sgDayKey()
  };
}
function messageOf(l) { return Object.prototype.hasOwnProperty.call(R.msgDraft, l.id) ? R.msgDraft[l.id] : l.message; }
function rowsOf(l) {
  if (!l) return [];
  return WL.listRows(Object.assign({}, l, { message: messageOf(l) }), O.S.families || [], ctx());
}
function findRow(key) { return rowsOf(curList()).find(r => r.key === key) || null; }
function setCur(id) {
  R.cur = id || ''; lsSet(LS_CUR, R.cur);
  R.open = {}; R.editing = {}; R.lastOpened = ''; R.search = ''; R.addOpen = false; R.confirmDelete = ''; R.panel = false;
  window.scrollTo({ top: 0 });
  rerender();
}
async function write(id, patch, okMsg) {
  try {
    await listRef(id).set(Object.assign({}, patch, { updatedAt: FV.serverTimestamp(), updatedBy: who() }), { merge: true });
    if (okMsg) toast(okMsg, 'ok');
  } catch (e) { failed('Could not save', e); }
}
async function clearField(id, ...path) {
  try { await listRef(id).update(new FP(...path), FV.delete(), 'updatedAt', FV.serverTimestamp()); }
  catch (e) { failed('Could not save', e); }
}
function saveMessageSoon(id) {
  clearTimeout(R.saveTimers[id]);
  R.saveTimers[id] = setTimeout(() => saveMessageNow(id), SAVE_DELAY);
}
async function saveMessageNow(id) {
  clearTimeout(R.saveTimers[id]);
  if (!Object.prototype.hasOwnProperty.call(R.msgDraft, id)) return;
  const text = String(R.msgDraft[id] || '').replace(/\r/g, '').slice(0, WL.MESSAGE_MAX);
  await write(id, { message: text });
  const l = R.lists.find(x => x.id === id);
  if (l && l.message === text && R.msgDraft[id] === text) delete R.msgDraft[id];
  updateSavedNote(id);
}
function updateSavedNote(id) {
  const el = document.getElementById('wl-saved');
  if (!el || id !== R.cur) return;
  el.textContent = Object.prototype.hasOwnProperty.call(R.msgDraft, id) ? 'Saving…' : 'Saved';
}
function markSent(key, how, phone) {
  const l = curList(); if (!l) return null;
  const row = findRow(key);
  const prev = l.sent[key] || null;
  const entry = WL.sentEntry(prev, { at: Date.now(), by: who(), phone: phone || (row && row.phone) || '', how });
  local(l.id).sent[key] = entry;
  if (l.queue[key]) {
    // Sent by hand while it waited for the phone: the phone must not send it too.
    local(l.id).queue[key] = null;
    const rest = Object.keys(l.queue).filter(k => k !== key).length;
    write(l.id, Object.assign({ sent: { [key]: entry }, queue: { [key]: FV.delete() } }, rest ? {} : { autoOn: false }));
  } else write(l.id, { sent: { [key]: entry } });
  return { prev, entry, row };
}

/* ─── The view ─── */
const STATE_PILL = { sent: 'green', todo: 'amber', nophone: 'red', removed: 'grey', queued: 'blue' };
function rowHtml(l, r) {
  const st = WL.rowState(r);
  const open = !!R.open[r.key];
  const editing = Object.prototype.hasOwnProperty.call(R.editing, r.key);
  const link = r.phone && r.text ? WL.chatLink(r.phone, r.text, !TOUCH) : '';
  const who1 = '<b>' + esc(r.parentName || 'Unnamed') + '</b>'
    + (r.extra ? ' <span class="pill grey" style="padding:1px 7px;">added by hand</span>' : '')
    + (r.children && r.children.length ? ' <span class="muted">· ' + esc(C.listJoin(r.children)) + '</span>' : '');
  const sub = [
    r.phone ? '💬 ' + esc(C.displayPhone(r.phone)) : '<span class="warn-t">No WhatsApp number</span>',
    r.dupOf ? '<span class="warn-t">same number as ' + esc(r.dupOf) + '</span>' : '',
    !r.inFilter && !r.extra ? '<span class="muted">no longer matches the filters</span>' : '',
    r.edited ? '<span class="muted">✎ own wording</span>' : ''
  ].filter(Boolean).join(' · ');
  let state = '';
  if (st === 'sent') {
    const s = r.sent;
    state = '<div class="wl-sentline">✓ ' + (s.how === 'mark' ? 'Marked sent ' : s.how === 'auto' ? '🤖 Sent by the sender phone ' : 'Sent ') + esc(WL.whenText(s.at)) + (s.by && s.how !== 'auto' ? ' · ' + esc(WL.whoText(s.by)) : '')
      + (s.n > 1 ? ' <span class="muted">· opened ' + s.n + '×, first ' + esc(WL.shortWhen(s.firstAt)) + '</span>' : '') + '</div>';
  } else if (st === 'removed') state = '<div class="small muted">Taken off this list</div>';
  else if (st === 'queued') state = '<div class="wl-queueline">⏳ Waiting for the sender phone' + (r.queued.fails ? ' <span class="warn-t">(1 try failed, trying again)</span>' : '') + '</div>';
  else if (r.failed) state = '<div class="wl-failline">⚠ The sender phone could not send this ' + esc(WL.whenText(r.failed.at)) + (r.failed.error ? ': ' + esc(r.failed.error) : '') + '. Send it yourself, or queue it again.</div>';
  let acts = '';
  if (st === 'todo') {
    acts += '<a class="btn wa small" href="' + esc(link) + '" target="polymath_whatsapp" rel="noopener" data-wl="send" data-k="' + esc(r.key) + '">💬 WhatsApp</a>';
    acts += '<button class="btn ghost small" data-wl="mark" data-k="' + esc(r.key) + '" title="Already sent it another way">✓ Mark sent</button>';
  } else if (st === 'sent') {
    if (link) acts += '<a class="btn ghost small" href="' + esc(link) + '" target="polymath_whatsapp" rel="noopener" data-wl="send" data-k="' + esc(r.key) + '" title="Opens the chat again">💬 Again</a>';
    acts += '<button class="btn ghost small" data-wl="unsend" data-k="' + esc(r.key) + '" title="Not sent after all">↶ Undo</button>';
  } else if (st === 'queued') {
    acts += '<a class="btn ghost small" href="' + esc(link) + '" target="polymath_whatsapp" rel="noopener" data-wl="send" data-k="' + esc(r.key) + '" title="Send it yourself now; the phone then skips it">💬 Myself</a>';
    acts += '<button class="btn ghost small" data-wl="unqueue" data-k="' + esc(r.key) + '" title="The phone will not send it">✕ Unqueue</button>';
  } else if (st === 'nophone') {
    if (r.familyId && !r.gone) acts += '<button class="btn ghost small" data-act="openFamily" data-id="' + esc(r.familyId) + '">＋ Add number</button>';
  } else if (st === 'removed') {
    acts += '<button class="btn ghost small" data-wl="restore" data-k="' + esc(r.key) + '">Put back</button>';
  }
  if (st !== 'removed' && !r.gone) acts += '<button class="iconbtn" data-wl="toggle" data-k="' + esc(r.key) + '" title="' + (open ? 'Hide' : 'Show') + ' the message" aria-expanded="' + open + '">' + (open ? '▴' : '▾') + '</button>';
  let msg = '';
  if (open && !r.gone) {
    msg = '<div class="wl-msg">'
      + (editing
        ? '<textarea rows="6" maxlength="' + WL.MESSAGE_MAX + '" data-wl-in="edit" data-k="' + esc(r.key) + '" data-keep="wl-edit-' + esc(r.key) + '">' + esc(R.editing[r.key]) + '</textarea>'
          + '<div class="actions" style="margin-top:6px;"><button class="btn small" data-wl="saveEdit" data-k="' + esc(r.key) + '">Save for ' + esc(r.parentName || 'them') + '</button><button class="btn ghost small" data-wl="cancelEdit" data-k="' + esc(r.key) + '">Cancel</button></div>'
        : '<pre class="lu-pre">' + esc(r.text || '(no message yet)') + '</pre>'
          + '<div class="actions"><button class="btn ghost small" data-wl="copy" data-k="' + esc(r.key) + '">📋 Copy</button>'
          + '<button class="btn ghost small" data-wl="edit" data-k="' + esc(r.key) + '">✎ Change for ' + esc(r.parentName || 'them') + '</button>'
          + (r.edited ? '<button class="btn ghost small" data-wl="resetEdit" data-k="' + esc(r.key) + '">Use the usual message</button>' : '')
          + (st !== 'sent' ? '<button class="btn ghost small" data-wl="remove" data-k="' + esc(r.key) + '">Take off this list</button>' : '')
          + (r.extra && st !== 'sent' ? '<button class="btn ghost small" data-wl="dropExtra" data-x="' + esc(r.extraId) + '">Delete this person</button>' : '')
          + '</div>')
      + '</div>';
  }
  return '<div class="wl-row ' + st + (r.key === R.lastOpened ? ' last' : '') + '" data-row="' + esc(r.key) + '">'
    + '<div class="wl-main"><span class="wl-dot ' + STATE_PILL[st] + '" aria-hidden="true"></span>'
    + '<div class="wl-who"><div>' + who1 + '</div><div class="small muted">' + sub + '</div>' + state + '</div>'
    + '<div class="wl-acts">' + acts + '</div></div>' + msg + '</div>';
}
function sideHtml(rowsById) {
  const all = R.lists.filter(l => R.showArchived || !l.archived || l.id === R.cur);
  const archivedN = R.lists.filter(l => l.archived).length;
  const items = all.map(l => {
    const s = WL.listSummary(l, rowsById[l.id] || [], Date.now());
    const c = s.counts;
    return '<button class="wl-li' + (l.id === R.cur ? ' on' : '') + (l.archived ? ' arch' : '') + '" data-wl="pick" data-id="' + esc(l.id) + '">'
      + '<span class="wl-li-t">' + esc(s.title) + (l.archived ? ' <span class="pill grey" style="padding:0 6px;">archived</span>' : '') + '</span>'
      + '<span class="wl-li-m small">' + esc(s.created) + ' · ' + (c.total ? (c.done ? '✓ all ' + c.sent + ' sent' : c.sent + '/' + c.total + ' sent') : 'nobody yet') + '</span>'
      + '<span class="meter wl-li-bar"><span style="width:' + c.pct + '%"></span></span></button>';
  }).join('');
  return '<div class="card wl-side"><div class="wl-side-h"><h2>Your lists</h2><button class="btn small" data-wl="new">＋ New message</button></div>'
    + (items || '<p class="small muted">No lists yet.</p>')
    + (archivedN ? '<button class="linkbtn small" data-wl="toggleArchived" style="margin-top:8px;">' + (R.showArchived ? 'Hide' : 'Show') + ' ' + C.plural(archivedN, 'archived list') + '</button>' : '')
    + '</div>';
}
function filtersHtml(l) {
  const F = l.who.filters;
  const opts = C.familyFilterOptions(O.S.families || [], O.S.schedule || { slots: {} });
  const sel = (k, label, choices) => '<div class="ff"><label for="wf-' + k + '">' + label + '</label><select id="wf-' + k + '" class="plain' + (F[k] ? ' on' : '') + '" data-wl="filter" data-k="' + k + '">'
    + '<option value="">Any</option>' + choices.map(([v, t]) => '<option value="' + esc(v) + '" ' + (F[k] === v ? 'selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></div>';
  return '<div class="ffgrid" style="margin-top:10px;">'
    + sel('level', 'Level', C.LEVELS.map(x => [x, C.levelLabel(x)]))
    + sel('subject', 'Subject', C.SUBJECTS.map(x => [x, x]))
    + sel('mode', 'Physical, online or master class', C.CLASS_MODES.map(m => [m, C.classModeLabel ? C.classModeLabel(m) : m]))
    + sel('day', 'Day', C.DAYS.map(d => [d.code, d.name]))
    + sel('slot', 'Slot', opts.slots.map(o => [o.id, o.label]))
    + sel('school', 'Primary school', opts.schools.map(x => [x, x]))
    + sel('payment', 'Payment type', (C.PAYMENT_TYPES || []).map(t => [t.key, t.label]))
    + sel('paid', 'This month', [['paid', '✅ Paid'], ['unpaid', '⏳ Not paid']])
    + '</div>';
}
function composeHtml(l, rows) {
  const text = messageOf(l);
  const title = Object.prototype.hasOwnProperty.call(R.titleDraft, l.id) ? R.titleDraft[l.id] : l.title;
  const probs = WL.messageProblems(text);
  const c = WL.listCounts(rows);
  const sample = rows.find(r => WL.rowState(r) === 'todo') || rows.find(r => !r.removed && !r.gone);
  return '<div class="card"><h2 class="ann-h">1 · The message</h2>'
    + '<div class="form"><div class="field full"><label for="wl-title">Title <span class="opt">(only you see it)</span></label>'
    + '<input id="wl-title" type="text" maxlength="' + WL.TITLE_MAX + '" value="' + esc(title) + '" placeholder="' + esc(WL.autoTitle(text) || 'e.g. No lessons on Deepavali') + '" data-wl-in="title" data-keep="wl-title"></div>'
    + '<div class="field full"><label for="wl-msg">Message <span class="opt" id="wl-saved">Saved</span></label>'
    + '<textarea id="wl-msg" rows="8" maxlength="' + WL.MESSAGE_MAX + '" data-wl-in="msg" data-keep="wl-msg" placeholder="Hi {parent}, a reminder that there are no lessons on Monday 9 Nov for Deepavali. Lessons resume on Wednesday. Thank you!">' + esc(text) + '</textarea>'
    + '<div class="ann-tokens"><span class="small muted">Fill in for each family:</span>' + WL.TOKENS.map(t => '<button type="button" class="chip" data-wl="token" data-t="' + esc(t.token) + '" title="' + esc(t.label + ', e.g. ' + t.example) + '">' + esc(t.token) + '</button>').join('')
    + '<span class="small muted">WhatsApp: *bold*, _italic_</span></div></div></div>'
    + probs.map(p => '<div class="ann-prob ' + p.level + '">' + (p.level === 'block' ? '✋ ' : '⚠ ') + esc(p.text) + '</div>').join('')
    + (c.sent && text !== l.message ? '<div class="small muted" style="margin-top:6px;">' + C.plural(c.sent, 'person has', 'people have') + ' already been sent the earlier wording; the change is for those still to send.</div>' : '')
    + (sample && sample.text && text.trim() ? '<div class="small muted" style="margin:10px 0 4px;">How ' + esc(sample.parentName || 'they') + ' sees it:</div><pre class="lu-pre">' + esc(sample.text) + '</pre>' : '')
    + '</div>';
}
function whoHtml(l, rows) {
  // 🤖 A list the fees autopilot made names its families one by one: no filters to change.
  if (l.who.ids && l.who.ids.length) {
    return '<div class="card"><h2 class="ann-h">2 · Who gets it</h2>'
      + '<div class="small muted">🤖 ' + esc(WL.whoSummary(l.who, O.S.schedule)) + ', each with their own invoice or reminder. The sender phone sends them at its own pace; you can still send any of them yourself below.</div></div>';
  }
  const n = WL.filterCount(l.who);
  const seg = WL.STATUSES.map(t => '<button class="seg ' + (l.who.status === t.key ? 'on' : '') + '" data-wl="status" data-k="' + t.key + '" aria-pressed="' + (l.who.status === t.key) + '">' + esc(t.label) + '</button>').join('');
  const extraN = l.extra.length;
  return '<div class="card"><h2 class="ann-h">2 · Who gets it</h2>'
    + '<div class="segs ann-status" role="group" aria-label="Which families">' + seg + '</div>'
    + '<div class="ann-search" style="margin-top:10px;"><button class="btn ghost fftoggle' + (R.panel ? ' open' : '') + '" data-wl="panel" aria-expanded="' + R.panel + '">⚲ Filters' + (n ? ' <span class="n">' + n + '</span>' : '') + '</button>'
    + (n ? '<button class="linkbtn" data-wl="filterReset">Clear filters</button>' : '')
    + '<button class="btn ghost" data-wl="addOpen">＋ Someone not in Families</button></div>'
    + (R.panel ? filtersHtml(l) : '')
    + '<div class="small muted" style="margin-top:8px;">' + esc(WL.whoSummary(l.who, O.S.schedule)) + (extraN ? ' + ' + C.plural(extraN, 'person', 'people') + ' added by hand' : '') + '</div>'
    + (R.addOpen ? '<div class="wl-add"><div class="form"><div class="field"><label for="wl-add-name">Name</label><input id="wl-add-name" type="text" maxlength="' + WL.NAME_MAX + '" value="' + esc(R.addName) + '" data-wl-in="addName" data-keep="wl-add-name" placeholder="e.g. Mrs Lee (trial)"></div>'
      + '<div class="field"><label for="wl-add-phone">WhatsApp number</label><input id="wl-add-phone" type="tel" value="' + esc(R.addPhone) + '" data-wl-in="addPhone" data-keep="wl-add-phone" placeholder="9123 4567"></div></div>'
      + (R.addError ? '<div class="ann-prob block">✋ ' + esc(R.addError) + '</div>' : '')
      + '<div class="actions" style="margin-top:8px;"><button class="btn small" data-wl="addSave">Add to this list</button><button class="btn ghost small" data-wl="addClose">Cancel</button></div></div>' : '')
    + '</div>';
}
function sendHtml(l, rows) {
  const c = WL.listCounts(rows);
  const next = WL.nextRow(rows, R.lastOpened);
  const shown = WL.showRows(rows, R.show, R.search);
  const seg = WL.SHOW.map(t => {
    const n = t.key === 'todo' ? c.todo + c.queued + c.noPhone : t.key === 'sent' ? c.sent : c.total + c.removed;
    return '<button class="seg ' + (R.show === t.key ? 'on' : '') + '" data-wl="show" data-k="' + t.key + '" aria-pressed="' + (R.show === t.key) + '">' + esc(t.label) + ' <span class="n">' + n + '</span></button>';
  }).join('');
  const blocked = WL.messageProblems(messageOf(l)).some(p => p.level === 'block');
  let nextBtn = '';
  if (blocked) nextBtn = '<div class="small warn-t">Write the message first.</div>';
  else if (next) nextBtn = '<a class="btn wa big wl-next" href="' + esc(WL.chatLink(next.phone, next.text, !TOUCH)) + '" target="polymath_whatsapp" rel="noopener" data-wl="send" data-k="' + esc(next.key) + '">▶ Next: ' + esc(next.parentName || 'Unnamed') + '</a>';
  else if (c.total) nextBtn = '<span class="pill green" style="font-size:14px;padding:6px 12px;">✓ Everyone with a number has been sent</span>';
  const just = R.lastOpened && rows.find(r => r.key === R.lastOpened && r.sent);
  return '<div class="card wl-send"><div class="wl-send-h"><div><h2 class="ann-h" style="margin-bottom:4px;">3 · Send</h2>'
    + '<div class="wl-progress"><b>' + esc(WL.progressText(c)) + '</b></div>'
    + '<div class="meter" style="margin-top:6px;max-width:420px;"><span style="width:' + c.pct + '%"></span></div></div>'
    + '<div class="wl-next-wrap">' + nextBtn + '</div></div>'
    + (blocked ? '' : autoHtml(l, rows, c))
    + (just ? '<div class="banner green" style="margin:12px 0 0;"><div class="big">✅</div><div><b>' + esc(just.parentName) + ': WhatsApp opened ' + esc(WL.whenText(just.sent.at)) + '.</b>Press send in WhatsApp, then come back here for the next one. If it did not go, press ↶ Undo on their row.</div></div>' : '')
    + '<div class="wl-tools"><div class="segs" role="group" aria-label="Show">' + seg + '</div>'
    + '<div class="search"><input type="search" placeholder="Search name, child or number" value="' + esc(R.search) + '" data-wl-in="search" data-keep="wl-search" aria-label="Search this list"></div></div>'
    + (blocked ? '' : '<div class="wl-rows">' + (shown.length ? shown.map(r => rowHtml(l, r)).join('')
      : '<div class="muted small" style="padding:16px 4px;">' + (R.search ? 'Nobody matches the search.' : R.show === 'todo' ? (c.total ? '🎉 Nobody left to send.' : 'Nobody matches the filters. Change “Who gets it”.') : R.show === 'sent' ? 'Nobody sent yet.' : 'Nobody on this list.') + '</div>') + '</div>')
    + '</div>';
}
// 🤖 Send automatically: queue everyone still to send for the sender phone.
function autoHtml(l, rows, c) {
  const st = WL.senderStatus(R.senderRaw, Date.now());
  const dot = { online: 'green', paused: 'red', offline: 'red', never: 'amber', none: 'grey' }[st.state];
  if (st.state === 'none') {
    if (!c.todo) return '';
    return '<div class="wl-auto"><div><b>🤖 Let a phone send these for you</b><div class="small muted">A spare Android phone linked to the centre\'s WhatsApp can send the whole list by itself, at a human pace.</div></div>'
      + '<button class="btn ghost small" data-wl="senderOpen">Set up the sender phone</button></div>';
  }
  const status = '<div class="small wl-auto-st"><span class="wl-dot ' + dot + '" style="display:inline-block;margin:0 6px 0 0;vertical-align:middle;"></span>' + esc(st.text)
    + ' · ' + st.sentToday + ' of ' + st.cap + ' sent today · ' + esc(st.hours) + '</div>';
  if (c.queued) {
    const nx = WL.nextSendText(R.senderRaw, Date.now());
    return '<div class="wl-auto on"><div><b>🤖 ' + C.plural(c.queued, 'message') + ' queued for the sender phone</b>'
      + '<div class="small">' + esc([nx, 'all done in ' + WL.queueEstimate(c.queued, R.senderRaw)].filter(Boolean).join(' · ')) + '</div>' + status + '</div>'
      + '<div class="actions">' + (st.state === 'paused' ? '<button class="btn small" data-wl="senderResume">▶ Resume</button>' : '<button class="btn ghost small" data-wl="senderPause">⏸ Pause the phone</button>')
      + '<button class="btn ghost small" data-wl="stopQueue">⏹ Stop: send none of them</button></div></div>';
  }
  if (!c.todo) return st.state === 'paused' || st.state === 'offline' ? '<div class="wl-auto">' + status + '</div>' : '';
  if (R.confirmQueue === l.id) {
    return '<div class="wl-auto on"><div><b>Queue ' + C.plural(c.todo, 'message') + ' for the sender phone?</b>'
      + '<div class="small">It sends one every ' + R.sender.gapMin + '–' + R.sender.gapMax + ' seconds, at most ' + R.sender.cap + ' a day, between ' + esc(st.hours) + ' Singapore time: ' + esc(WL.queueEstimate(c.todo, R.senderRaw)) + '. Each one is ticked here as it goes. You can stop it at any time.</div>' + status + '</div>'
      + '<div class="actions"><button class="btn small" data-wl="queueAll">🤖 Yes, queue them</button><button class="btn ghost small" data-wl="queueNo">Cancel</button></div></div>';
  }
  return '<div class="wl-auto"><div><b>🤖 Send automatically</b><div class="small muted">The sender phone sends the ' + C.plural(c.todo, 'message') + ' still to send, one by one.</div>' + status + '</div>'
    + '<button class="btn small" data-wl="queueAsk">🤖 Send the ' + c.todo + ' automatically</button></div>';
}
// 📱 The sender phone: its key, its pace and how it is doing.
function senderHtml() {
  const st = WL.senderStatus(R.senderRaw, Date.now());
  const s = R.senderDraft || R.sender;
  if (!R.senderOpen) {
    return '<div class="actions" style="margin:14px 0 4px;"><button class="btn ghost small" data-wl="senderOpen">📱 Sender phone · ' + esc(st.state === 'none' ? 'not set up' : st.state === 'online' ? 'online' : st.state) + '</button></div>';
  }
  const num = (k, label, unit) => '<div class="field"><label for="ws-' + k + '">' + label + '</label><input id="ws-' + k + '" type="number" inputmode="numeric" min="' + WL.SENDER_LIMITS[k][0] + '" max="' + WL.SENDER_LIMITS[k][1] + '" value="' + esc(s[k]) + '" data-wl-in="sender" data-k="' + k + '" data-keep="ws-' + k + '">' + (unit ? '<div class="small muted">' + unit + '</div>' : '') + '</div>';
  const link = R.newKey ? WL.senderLink(R.newKey) : '';
  return '<div class="card wl-sender" id="wl-sender"><div class="wl-side-h"><h2 class="ann-h" style="margin:0;">📱 Sender phone</h2><button class="btn ghost small" data-wl="senderClose">Close</button></div>'
    + '<p class="small muted" style="margin:6px 0 12px;">A spare Android phone, linked to the centre\'s WhatsApp Business, with the free <b>Automate</b> app. It asks this office for the next queued message, opens WhatsApp with it typed in, presses Send and ticks the parent off here. Keep it plugged in, on Wi-Fi and unlocked.</p>'
    + '<div class="wl-auto-st small" style="margin-bottom:12px;"><b>' + esc(st.text) + '</b> · ' + st.sentToday + ' of ' + st.cap + ' sent today'
    + (R.sender.lastSentAt ? ' · last sent ' + esc(WL.whenText(R.sender.lastSentAt)) : '') + (R.sender.lastError ? ' · <span class="warn-t">last problem: ' + esc(R.sender.lastError) + '</span>' : '')
    + (st.state === 'paused' ? ' <button class="btn small" data-wl="senderResume">▶ Resume</button>' : st.state !== 'none' ? ' <button class="linkbtn" data-wl="senderPause">⏸ Pause</button>' : '') + '</div>'
    + '<h3 class="wl-h3">1 · The phone\'s private link</h3>'
    + (link
      ? '<div class="banner amber" style="margin:0 0 8px;"><div class="big">🔑</div><div><b>Copy this link into the Automate flow now.</b>It is shown only once; it is the phone\'s password, so do not share it.<div class="wl-key"><code id="wl-keylink">' + esc(link) + '</code></div><div class="actions" style="margin-top:6px;"><button class="btn small" data-wl="copyKey">📋 Copy the link</button><button class="btn ghost small" data-wl="hideKey">Done</button></div></div></div>'
      : '<div class="small" style="margin-bottom:8px;">' + (R.sender.keyHash ? 'Made ' + esc(WL.dateText(R.sender.keyMadeAt)) + (R.sender.keyMadeBy ? ' by ' + esc(WL.whoText(R.sender.keyMadeBy)) : '') + '. A new link stops the old one at once.' : 'No link yet: make one, then put it in the phone.') + '</div>'
        + '<button class="btn ' + (R.sender.keyHash ? 'ghost ' : '') + 'small" data-wl="makeKey">🔑 ' + (R.sender.keyHash ? 'Make a new link' : 'Make the phone\'s link') + '</button>')
    + '<h3 class="wl-h3">2 · Pace</h3>'
    + '<div class="form wl-sender-form">' + num('cap', 'At most a day') + num('startHour', 'From (hour, 0–23)', hourWords(s.startHour)) + num('endHour', 'Until (hour, 1–24)', hourWords(s.endHour))
    + num('gapMin', 'Shortest gap', 'seconds') + num('gapMax', 'Longest gap', 'seconds') + '</div>'
    + '<div class="actions" style="margin-top:8px;"><button class="btn small" data-wl="senderSave"' + (R.senderDraft ? '' : ' disabled') + '>Save the pace</button></div>'
    + '<h3 class="wl-h3">3 · Set up the phone (once)</h3>'
    + '<ol class="small wl-steps">'
    + '<li>On the spare Android phone install <b>WhatsApp Business</b>. Instead of a phone number, choose <b>Link as companion device</b> (⋮ menu on the first screen) and scan the QR code from the centre\'s phone (WhatsApp Business → ⋮ → Linked devices → Link a device).</li>'
    + '<li>Install <b>Automate</b> by LlamaLab from the Play Store and give it the Accessibility permission when it asks.</li>'
    + '<li>Make the flow from the <a href="https://claude.ai/artifact/Lsv9wGUqSNUh5sGMPTDcZQ" target="_blank" rel="noopener">sender phone setup guide</a>: ask the link for the next message → open it in WhatsApp Business → press Send → report back → repeat.</li>'
    + '<li>Settings: no screen lock, screen stays on while charging (Developer options → Stay awake), battery optimisation off for Automate.</li>'
    + '<li>Test: queue a list with only your own number on it (＋ Someone not in Families).</li></ol>'
    + '</div>';
}
function hourWords(h) { return WL.hourText(h); }
function footHtml(l) {
  const del = R.confirmDelete === l.id;
  return '<div class="actions wl-foot">'
    + '<button class="btn ghost small" data-wl="csv">⬇ Spreadsheet of who got it</button>'
    + '<button class="btn ghost small" data-wl="copyReport">📋 Copy who was sent</button>'
    + '<button class="btn ghost small" data-wl="again">⧉ Send again as a new list</button>'
    + (l.archived ? '<button class="btn ghost small" data-wl="unarchive">Unarchive</button>' : '<button class="btn ghost small" data-wl="archive">🗄 Archive</button>')
    + (del ? '<span class="wl-del"><b>Delete this list and its record?</b> <button class="btn small" style="background:var(--red);border-color:var(--red);" data-wl="deleteYes">Yes, delete</button><button class="btn ghost small" data-wl="deleteNo">Keep it</button></span>'
      : '<button class="btn ghost small" data-wl="delete">🗑 Delete</button>')
    + '</div>'
    + '<div class="small muted" style="margin:6px 0 0;">Started ' + esc(WL.dateText(l.createdAt)) + (l.createdBy ? ' by ' + esc(WL.whoText(l.createdBy)) : '') + '.</div>';
}
function updateCount(rowsById) {
  const el = document.querySelector('[data-count="whatsapp"]');
  if (!el) return;
  const l = curList();
  const n = l && !l.archived && rowsById[l.id] ? WL.listCounts(rowsById[l.id]).todo : 0;
  el.textContent = n; el.classList.toggle('hidden', !n);
}
function view() {
  start();
  const head = '<div class="page-head"><div><h1>📲 WhatsApp</h1><p>Send any message to a list of parents from your own WhatsApp, one tap each. Every tap is recorded with the time, so you can always see who has been sent and who has not — on any computer or phone.</p></div></div>';
  if (!R.loaded || !O.S.familiesLoaded) return head + '<p class="muted">Loading…</p>';
  if (R.error) return head + '<div class="banner amber"><div class="big">⚠️</div><div><b>The WhatsApp lists could not be read.</b>' + esc(R.error) + '</div></div>';
  if (R.cur && !R.lists.some(l => l.id === R.cur)) R.cur = '';
  if (!R.cur && R.lists.length) { const first = R.lists.find(l => !l.archived) || R.lists[0]; R.cur = first.id; }
  const rowsById = {};
  R.lists.forEach(l => { rowsById[l.id] = l.id === R.cur ? rowsOf(curList()) : WL.listRows(l, O.S.families || [], ctx()); });
  updateCount(rowsById);
  const side = sideHtml(rowsById);
  const l = curList();
  if (!l) {
    return head + '<div class="wl-grid">' + side + '<div class="card"><div class="empty"><div class="big">📲</div><b>Send a message to many parents, without losing track</b>'
      + '<p>Write the message once, choose who gets it, then tap 💬 for each parent. Each tap opens WhatsApp with the message typed in and ticks them off with the time.</p>'
      + '<div class="actions" style="justify-content:center;margin-top:16px;"><button class="btn big" data-wl="new">＋ New message</button></div></div>' + senderHtml() + '</div></div>'
      + '<div class="small muted" style="margin:14px 0 30px;text-align:right;">WhatsApp lists ' + WL_UI_VERSION + ' · rules ' + WL.WL_VERSION + '</div>';
  }
  const rows = rowsById[l.id];
  // On a phone, once the message is written, the list to send comes first.
  const ready = String(messageOf(l)).replace(/^\s*hi\s*\{parent\}\s*,?\s*/i, '').trim().length > 0;
  return head + '<div class="wl-grid">' + side + '<div class="wl-body' + (ready ? ' ready' : '') + '">'
    + '<div class="wl-cards">' + composeHtml(l, rows) + whoHtml(l, rows) + '</div>'
    + sendHtml(l, rows) + footHtml(l) + senderHtml() + '</div></div>'
    + '<div class="small muted" style="margin:14px 0 30px;text-align:right;">WhatsApp lists ' + WL_UI_VERSION + ' · rules ' + WL.WL_VERSION + '</div>';
}
O.VIEWS.whatsapp = view;

/* ─── Actions ─── */
const ACT = {
  async new() {
    const at = Date.now();
    const id = WL.listDocId(at);
    R.creating = true;
    try {
      await listRef(id).set(Object.assign(WL.newList({ at, by: who(), message: 'Hi {parent}, ' }), { updatedAt: FV.serverTimestamp(), updatedBy: who() }));
      setCur(id);
      setTimeout(() => { const t = document.getElementById('wl-msg'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, 60);
    } catch (e) { failed('Could not start a list', e); } finally { R.creating = false; }
  },
  pick(el) { saveMessageNow(R.cur); setCur(el.dataset.id); },
  toggleArchived() { R.showArchived = !R.showArchived; rerender(); },
  token(el) {
    const l = curList(); if (!l) return;
    const t = document.getElementById('wl-msg');
    const cur = messageOf(l);
    const a = t ? t.selectionStart : cur.length, b = t ? t.selectionEnd : cur.length;
    const next = cur.slice(0, a) + el.dataset.t + cur.slice(b);
    R.msgDraft[l.id] = next;
    // Typed into the box itself, so the cursor lands after the word and stays there.
    if (t) { t.value = next; t.focus(); const p = a + el.dataset.t.length; t.setSelectionRange(p, p); }
    saveMessageSoon(l.id); updateSavedNote(l.id);
    rerender();
  },
  status(el) {
    const l = curList(); if (!l) return;
    const w = WL.cleanWho(Object.assign({}, l.who, { status: el.dataset.k }));
    l.who = w; const src = R.lists.find(x => x.id === l.id); if (src) src.who = w;
    write(l.id, { who: w }); rerender();
  },
  filter(el) {
    const l = curList(); if (!l) return;
    const F = Object.assign({}, l.who.filters, { [el.dataset.k]: el.value });
    const w = WL.cleanWho(Object.assign({}, l.who, { filters: F }));
    const src = R.lists.find(x => x.id === l.id); if (src) src.who = w;
    // Firestore merges maps: the whole filters map is replaced, so a cleared one goes.
    listRef(l.id).update({ who: w, updatedAt: FV.serverTimestamp(), updatedBy: who() }).catch(e => failed('Could not save', e));
    rerender();
  },
  filterReset() {
    const l = curList(); if (!l) return;
    const w = WL.cleanWho({ status: l.who.status });
    const src = R.lists.find(x => x.id === l.id); if (src) src.who = w;
    listRef(l.id).update({ who: w, updatedAt: FV.serverTimestamp(), updatedBy: who() }).catch(e => failed('Could not save', e));
    rerender();
  },
  panel() { R.panel = !R.panel; rerender(); },
  show(el) { R.show = el.dataset.k; lsSet(LS_SHOW, R.show); rerender(); },
  send(el) {
    // The link itself opens WhatsApp (never blocked as a pop-up); this records it.
    const l = curList(); if (!l) return;
    const k = el.dataset.k;
    if (R.msgDraft[l.id] != null) saveMessageNow(l.id);
    const res = markSent(k, 'open');
    if (!res) return;
    R.lastOpened = k;
    if (res.prev) toast('Opened again — first sent ' + WL.whenText(res.prev.firstAt || res.prev.at) + '.', 'ok');
    else toast('WhatsApp opened for ' + ((res.row && res.row.parentName) || 'them') + ' — press send there.', 'ok');
    rerender();
  },
  mark(el) {
    const res = markSent(el.dataset.k, 'mark');
    if (res) { R.lastOpened = ''; toast('Marked as sent.', 'ok'); }
    rerender();
  },
  unsend(el) {
    const l = curList(); if (!l) return;
    const k = el.dataset.k;
    local(l.id).sent[k] = null;
    if (R.lastOpened === k) R.lastOpened = '';
    clearField(l.id, 'sent', k).then(() => toast('Back on the list to send.', 'ok'));
    rerender();
  },
  remove(el) {
    const l = curList(); if (!l) return;
    local(l.id).removed[el.dataset.k] = true; delete R.open[el.dataset.k];
    write(l.id, { removed: { [el.dataset.k]: true } }, 'Taken off this list.');
    rerender();
  },
  restore(el) {
    const l = curList(); if (!l) return;
    local(l.id).removed[el.dataset.k] = false;
    clearField(l.id, 'removed', el.dataset.k);
    rerender();
  },
  toggle(el) { const k = el.dataset.k; if (R.open[k]) delete R.open[k]; else R.open[k] = true; rerender(); },
  edit(el) { const r = findRow(el.dataset.k); if (!r) return; R.editing[r.key] = r.text; R.open[r.key] = true; rerender(); },
  cancelEdit(el) { delete R.editing[el.dataset.k]; rerender(); },
  saveEdit(el) {
    const l = curList(); if (!l) return;
    const k = el.dataset.k;
    const v = String(R.editing[k] || '').replace(/\r/g, '').trim().slice(0, WL.MESSAGE_MAX);
    delete R.editing[k];
    if (!v) { local(l.id).edits[k] = null; clearField(l.id, 'edits', k); rerender(); return; }
    local(l.id).edits[k] = v;
    write(l.id, { edits: { [k]: v } }, 'Saved: their own wording.');
    rerender();
  },
  resetEdit(el) {
    const l = curList(); if (!l) return;
    local(l.id).edits[el.dataset.k] = null;
    clearField(l.id, 'edits', el.dataset.k).then(() => toast('Back to the usual message.', 'ok'));
    rerender();
  },
  async copy(el) {
    const r = findRow(el.dataset.k); if (!r) return;
    try { await navigator.clipboard.writeText(r.text); toast('Message copied.', 'ok'); } catch (e) { toast('Could not copy: select the text and copy it.', 'err'); }
  },
  addOpen() { R.addOpen = true; R.addError = ''; rerender(); setTimeout(() => { const x = document.getElementById('wl-add-name'); if (x) x.focus(); }, 30); },
  addClose() { R.addOpen = false; R.addName = ''; R.addPhone = ''; R.addError = ''; rerender(); },
  addSave() {
    const l = curList(); if (!l) return;
    const phone = C.normalizeWhatsapp(R.addPhone);
    if (!phone) { R.addError = 'Type a WhatsApp number (8 digits for Singapore, or with the country code).'; rerender(); return; }
    const fam = (O.S.families || []).find(f => C.normalizeWhatsapp(f.whatsapp) === phone);
    if (fam && !R.addError.startsWith('This number')) {
      R.addError = 'This number belongs to ' + (fam.parentName || 'a family') + ' in Families. Press Add again to add it anyway.';
      rerender(); return;
    }
    const x = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: String(R.addName || '').trim().slice(0, WL.NAME_MAX), phone };
    const extra = WL.cleanExtra([...l.extra, x]);
    const src = R.lists.find(y => y.id === l.id); if (src) src.extra = extra;
    listRef(l.id).update({ extra, updatedAt: FV.serverTimestamp(), updatedBy: who() }).then(() => toast('Added ' + (x.name || C.displayPhone(phone)) + '.', 'ok')).catch(e => failed('Could not save', e));
    R.addOpen = false; R.addName = ''; R.addPhone = ''; R.addError = '';
    rerender();
  },
  dropExtra(el) {
    const l = curList(); if (!l) return;
    const extra = l.extra.filter(x => x.id !== el.dataset.x);
    const src = R.lists.find(y => y.id === l.id); if (src) src.extra = extra;
    listRef(l.id).update({ extra, updatedAt: FV.serverTimestamp(), updatedBy: who() }).catch(e => failed('Could not save', e));
    rerender();
  },
  csv() {
    const l = curList(); if (!l) return;
    const blob = new Blob([WL.listCsv(l, rowsOf(l), Date.now())], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'whatsapp-' + WL.listTitle(l).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '-' + C.sgDayKey() + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  async copyReport() {
    const l = curList(); if (!l) return;
    try { await navigator.clipboard.writeText(WL.listReport(l, rowsOf(l), Date.now())); toast('Copied: who was sent and when.', 'ok'); }
    catch (e) { toast('Could not copy.', 'err'); }
  },
  async again() {
    const l = curList(); if (!l) return;
    const at = Date.now();
    const id = WL.listDocId(at);
    R.creating = true;
    try {
      await listRef(id).set(Object.assign(WL.copyOfList(Object.assign({}, l, { message: messageOf(l) }), { at, by: who() }), { updatedAt: FV.serverTimestamp(), updatedBy: who() }));
      setCur(id); toast('A new list with the same message: nobody sent yet.', 'ok');
    } catch (e) { failed('Could not copy the list', e); } finally { R.creating = false; }
  },
  archive() { const l = curList(); if (!l) return; write(l.id, { archived: true }, 'Archived. It is under "Show archived lists".'); },
  unarchive() { const l = curList(); if (!l) return; write(l.id, { archived: false }, 'Back in your lists.'); },
  delete() { R.confirmDelete = R.cur; rerender(); },
  deleteNo() { R.confirmDelete = ''; rerender(); },
  /* 🤖 The sender phone */
  senderOpen() { R.senderOpen = true; rerender(); setTimeout(() => { const el = document.getElementById('wl-sender'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60); },
  senderClose() { R.senderOpen = false; R.senderDraft = null; R.newKey = ''; rerender(); },
  async makeKey() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const key = WL.makeKey(bytes);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
    const keyHash = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
    try {
      await listRef(WL.SENDER_DOC).set(Object.assign({ keyHash, keyMadeAt: Date.now(), keyMadeBy: who(), updatedAt: FV.serverTimestamp(), updatedBy: who() },
        R.sender.keyHash ? {} : WL.cleanSenderSettings({})), { merge: true });
      R.newKey = key;
      toast('A new link for the phone. Copy it now.', 'ok');
    } catch (e) { failed('Could not make the link', e); }
    rerender();
  },
  async copyKey() {
    try { await navigator.clipboard.writeText(WL.senderLink(R.newKey)); toast('Link copied. Paste it into the Automate flow.', 'ok'); }
    catch (e) { toast('Could not copy: select the link and copy it.', 'err'); }
  },
  hideKey() { R.newKey = ''; rerender(); },
  async senderSave() {
    const d = WL.cleanSenderSettings(Object.assign({}, R.sender, R.senderDraft || {}));
    try { await listRef(WL.SENDER_DOC).set(Object.assign(d, { updatedAt: FV.serverTimestamp(), updatedBy: who() }), { merge: true }); R.senderDraft = null; toast('Saved: at most ' + d.cap + ' a day, ' + WL.hourText(d.startHour) + '–' + WL.hourText(d.endHour) + ', ' + d.gapMin + '–' + d.gapMax + ' s apart.', 'ok'); }
    catch (e) { failed('Could not save', e); }
    rerender();
  },
  senderPause() { listRef(WL.SENDER_DOC).set({ paused: true, pauseReason: 'Paused in the Office by ' + WL.whoText(who()), updatedAt: FV.serverTimestamp(), updatedBy: who() }, { merge: true }).then(() => toast('The phone is paused: nothing more goes until you resume.', 'ok')).catch(e => failed('Could not pause', e)); },
  senderResume() { listRef(WL.SENDER_DOC).set({ paused: false, pauseReason: '', failStreak: 0, updatedAt: FV.serverTimestamp(), updatedBy: who() }, { merge: true }).then(() => toast('Resumed.', 'ok')).catch(e => failed('Could not resume', e)); },
  queueAsk() { R.confirmQueue = R.cur; rerender(); },
  queueNo() { R.confirmQueue = ''; rerender(); },
  async queueAll() {
    const l = curList(); if (!l) return;
    R.confirmQueue = '';
    if (R.msgDraft[l.id] != null) await saveMessageNow(l.id);
    const entries = WL.queueEntries(rowsOf(curList()), { at: Date.now(), by: who() });
    const n = Object.keys(entries).length;
    if (!n) { toast('Nobody left to queue.', 'err'); rerender(); return; }
    Object.entries(entries).forEach(([k, v]) => { local(l.id).queue[k] = v; });
    const failedClear = {};
    Object.keys(entries).forEach(k => { if (l.failed && l.failed[k]) failedClear[k] = FV.delete(); });
    await write(l.id, Object.assign({ queue: entries, autoOn: true }, Object.keys(failedClear).length ? { failed: failedClear } : {}),
      C.plural(n, 'message') + ' queued for the sender phone.');
    rerender();
  },
  async stopQueue() {
    const l = curList(); if (!l) return;
    Object.keys(l.queue).forEach(k => { local(l.id).queue[k] = null; });
    try { await listRef(l.id).update({ queue: FV.delete(), autoOn: false, updatedAt: FV.serverTimestamp(), updatedBy: who() }); toast('Stopped: the phone sends none of the rest.', 'ok'); }
    catch (e) { failed('Could not stop', e); }
    rerender();
  },
  unqueue(el) {
    const l = curList(); if (!l) return;
    const k = el.dataset.k;
    local(l.id).queue[k] = null;
    const rest = Object.keys(l.queue).filter(x => x !== k).length;
    write(l.id, Object.assign({ queue: { [k]: FV.delete() } }, rest ? {} : { autoOn: false }), 'Taken out of the queue.');
    rerender();
  },
  async deleteYes() {
    const id = R.cur; if (!id) return;
    R.confirmDelete = '';
    try { await listRef(id).delete(); toast('List deleted.', 'ok'); setCur(''); } catch (e) { failed('Could not delete', e); }
  }
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-wl]');
  if (!el || el.tagName === 'SELECT' || !ACT[el.dataset.wl]) return;
  if (el.tagName !== 'A') e.preventDefault();
  try { const r = ACT[el.dataset.wl](el, e); if (r && r.catch) r.catch(err => failed('Something went wrong', err)); } catch (err) { console.error(err); }
});
// The {parent} / {children} buttons never take the cursor away from the message.
document.addEventListener('mousedown', e => { if (e.target.closest('[data-wl="token"]')) e.preventDefault(); });
document.addEventListener('change', e => {
  const el = e.target.closest('select[data-wl]');
  if (el && ACT[el.dataset.wl]) ACT[el.dataset.wl](el, e);
  const t = e.target.closest('[data-wl-in="title"]');
  if (t) {
    const l = curList(); if (!l) return;
    const v = String(R.titleDraft[l.id] != null ? R.titleDraft[l.id] : t.value).replace(/\s+/g, ' ').trim().slice(0, WL.TITLE_MAX);
    const src = R.lists.find(x => x.id === l.id); if (src) src.title = v;
    write(l.id, { title: v }).then(() => { delete R.titleDraft[l.id]; rerender(); });
  }
});
document.addEventListener('input', e => {
  const el = e.target.closest('[data-wl-in]');
  if (!el) return;
  const k = el.dataset.wlIn;
  const l = curList();
  if (k === 'msg' && l) {
    R.msgDraft[l.id] = el.value; saveMessageSoon(l.id); updateSavedNote(l.id);
    // The preview and the buttons follow the words, without moving the cursor.
    clearTimeout(R._msgRender); R._msgRender = setTimeout(rerender, 250);
  } else if (k === 'title' && l) R.titleDraft[l.id] = el.value;
  else if (k === 'search') { R.search = el.value; rerender(); }
  else if (k === 'edit') R.editing[el.dataset.k] = el.value;
  else if (k === 'addName') R.addName = el.value;
  else if (k === 'sender') {
    const had = !!R.senderDraft;
    R.senderDraft = Object.assign({}, R.senderDraft || {}, { [el.dataset.k]: el.value });
    if (!had) rerender();   // the Save button wakes up
  }
  else if (k === 'addPhone') { R.addPhone = el.value; if (R.addError) { R.addError = ''; } }
});
// Leaving the page while a message is still being saved.
window.addEventListener('beforeunload', () => { Object.keys(R.msgDraft).forEach(id => saveMessageNow(id)); });

// Opened straight at #whatsapp before this module was ready: show it now.
if ((location.hash || '').replace('#', '') === 'whatsapp' && O.S.admin && O.S.view !== 'whatsapp') { O.S.view = 'whatsapp'; rerender(); }
window.PolymathWhatsAppLists = { R, ACT, view, rowsOf, curList, version: WL_UI_VERSION };
