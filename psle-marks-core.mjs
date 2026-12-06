// 📏 PSLE MARKS READER — the pure rules (v1.475.0)
//
// The owner uploads one year's PSLE Science paper (one PDF or several: Booklet
// A and Booklet B apart, or one combined file). Every page is read by the AI
// for the marks PRINTED on it — "[2]" at the end of each part, sometimes a
// total in the margin — and the numbers are matched to the open-ended
// questions already on the system, part by part, sub-part by sub-part:
// 44(b)(i) [1] and 44(b)(ii) [2] each land on their own sub-question.
//
// This file holds everything that can be decided without a browser, so the
// tests can hold every rule:
//   • the prompt for a batch of pages and the reading of its reply;
//   • the merge of every batch into one list per question (a question that
//     runs over a page break has rows on two batches);
//   • `slotsFor` — WHERE on a bank question each part's marks are written (the
//     app hands in its own part map, so (b)(i) typed into the wording is read
//     exactly as the answer key reads it);
//   • `planQuestion` — what was read against what is stored, with the flags
//     the review screen shows before anything is saved;
//   • `applyMarks` — the edit itself, on a copy.
//
// Nothing here touches Firestore, the DOM or the AI. app.js (search
// `📏 PSLE MARKS READER`) is only the screen and the plumbing.

export const PMR_VERSION = 2;
export const PMR_MAX_MARKS = 20;          // a paper record caps at 20 (pkcSave)
export const PMR_PART_MAX = 10;           // no single PSLE part is worth more
const LETTERS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const ROMANS = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii'];

// ── part keys ────────────────────────────────────────────────────────────
// The same key the app compares parts by (qPartKey in app.js): 'b', 'b.i',
// '.i' (a roman with no letter), '' (the whole question).
export function letterOf(v) {
  const s = String(v == null ? '' : v).trim().toLowerCase().replace(/[()\s.]/g, '');
  return LETTERS.includes(s) ? s : '';
}
export function romanOf(v) {
  const s = String(v == null ? '' : v).trim().toLowerCase().replace(/[()\s.]/g, '');
  return ROMANS.includes(s) ? s : '';
}
export function partKey(letter, sub) {
  const L = letterOf(letter), S = romanOf(sub);
  if (L && S) return L + '.' + S;
  if (L) return L;
  return S ? '.' + S : '';
}
export function keyLetter(key) { const s = String(key || ''); const i = s.indexOf('.'); return i < 0 ? s : s.slice(0, i); }
export function keySub(key) { const s = String(key || ''); const i = s.indexOf('.'); return i < 0 ? '' : s.slice(i + 1); }
export function keyLabel(key) {
  const L = keyLetter(key), S = keySub(key);
  if (!L && !S) return 'Whole question';
  return (L ? '(' + L + ')' : '') + (S ? '(' + S + ')' : '');
}
// Paper order: (a) before (b), (b) before (b)(i), (b)(i) before (b)(ii).
export function keyRank(key) {
  const L = keyLetter(key), S = keySub(key);
  const li = L ? LETTERS.indexOf(L) + 1 : 0;
  const si = S ? ROMANS.indexOf(S) + 1 : 0;
  return li * 100 + si;
}

// "44(b)(ii)" / "Q44 b ii" / "44bii" → { q: 44, key: 'b.ii' } — for a label
// the model wrote in one string instead of the fields it was asked for.
export function parseLabel(text) {
  const s = String(text == null ? '' : text).toLowerCase().replace(/\s+/g, '');
  const m = s.match(/^q?(\d{1,2})?\(?([a-h])?\)?\(?(viii|vii|vi|iv|v|iii|ii|i)?\)?$/);
  if (!m) return null;
  return { q: m[1] ? Number(m[1]) : 0, key: partKey(m[2] || '', m[3] || '') };
}

function marksNum(v, max) {
  const n = typeof v === 'number' ? v : parseInt(String(v == null ? '' : v).replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) && n > 0 && n <= (max || PMR_MAX_MARKS) ? Math.round(n) : 0;
}
function qNum(v) {
  const n = typeof v === 'number' ? v : parseInt(String(v == null ? '' : v).replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) && n >= 0 && n <= 80 ? Math.round(n) : -1;
}

// ── the prompt ───────────────────────────────────────────────────────────
// `first`/`count`/`total` are 1-based page numbers of THIS batch in the whole
// upload, so the model knows where it is and the reply can say per page.
export function buildPagePrompt({ year, first = 1, count = 1, total = 1 } = {}) {
  const pages = count > 1 ? `pages ${first}–${first + count - 1}` : `page ${first}`;
  return [
    `You are reading ${pages} of ${total} of a Singapore PSLE Science examination paper${year ? ' (' + year + ')' : ''}. The pictures are the pages in order.`,
    '',
    'TASK: list the MARKS that are PRINTED for every question and every part of a question on these pages.',
    '',
    'How PSLE papers print marks:',
    '- Each part ends with its marks in square brackets at the right-hand side, e.g. "[1]" or "[2]".',
    '- Parts are lettered (a), (b), (c); a part may split into roman sub-parts (i), (ii), (iii). Report each sub-part on its own: 35(b)(i) [1] and 35(b)(ii) [2] are two rows.',
    '- A question with no parts has one bracket at the end: report it with an empty part.',
    '- Some papers also print the question total in a box or margin, e.g. "4" or "(4 marks)". Report that under "totals".',
    '- Booklet A (multiple choice, questions 1–28) usually prints no per-question marks. Do NOT invent marks for those: only report a number you can actually see printed.',
    '',
    'Rules:',
    '- "q" is the printed question number. If the first lines of the first page CONTINUE a question whose number is printed on an earlier page you cannot see, use "q": 0 for those rows.',
    '- "part" is the letter only (a–h) or "" ; "sub" is the roman only (i–viii) or "".',
    '- "marks" is the whole number inside the brackets. Never add up parts yourself into a part row.',
    '- Ignore page numbers, "Go on to the next page", totals for the whole booklet, and the marks column of any table that is part of the question.',
    '- "booklet" is "A" or "B" when the page shows which booklet it is, else "".',
    '- If a bracket is unreadable, still give the row with "marks": null and "unsure": true.',
    '',
    'Reply with JSON only, exactly this shape:',
    '{"pages":[{"page":1,"booklet":"B","questions":[29,30]}],',
    ' "rows":[{"page":1,"q":29,"part":"a","sub":"","marks":1,"booklet":"B","unsure":false}],',
    ' "totals":[{"q":29,"total":4}]}',
    'The "page" numbers in your reply count from 1 within these pictures.',
  ].join('\n');
}

// ── reading one reply ────────────────────────────────────────────────────
// `firstPage` is the 1-based page number of the batch's first picture in the
// whole upload, so every row can say which page it came from.
export function parseReply(obj, firstPage = 1) {
  const out = { rows: [], totals: [], booklets: {} };
  if (!obj || typeof obj !== 'object') return out;
  const pageNo = p => { const n = qNum(p); return n > 0 ? firstPage + n - 1 : firstPage; };
  (Array.isArray(obj.pages) ? obj.pages : []).forEach(p => {
    const bk = String(p && p.booklet || '').trim().toUpperCase();
    if (bk === 'A' || bk === 'B') out.booklets[pageNo(p.page)] = bk;
  });
  (Array.isArray(obj.rows) ? obj.rows : []).forEach(r => {
    if (!r || typeof r !== 'object') return;
    let q = qNum(r.q != null ? r.q : r.question);
    let key = partKey(r.part, r.sub);
    // A label in one string ("35(b)(ii)") where the fields were left empty.
    if ((q < 0 || (!key && (r.label || r.number))) && (r.label || r.number)) {
      const lab = parseLabel(r.label || r.number);
      if (lab) { if (q < 0) q = lab.q; if (!key) key = lab.key; }
    }
    if (q < 0) return;
    const marks = marksNum(r.marks, PMR_PART_MAX);
    const bk = String(r.booklet || '').trim().toUpperCase();
    out.rows.push({
      page: pageNo(r.page), q, key, marks,
      booklet: bk === 'A' || bk === 'B' ? bk : (out.booklets[pageNo(r.page)] || ''),
      unsure: !!r.unsure || !marks,
    });
  });
  (Array.isArray(obj.totals) ? obj.totals : []).forEach(t => {
    if (!t || typeof t !== 'object') return;
    const q = qNum(t.q != null ? t.q : t.question);
    const total = marksNum(t.total, PMR_MAX_MARKS);
    if (q > 0 && total) out.totals.push({ q, total });
  });
  return out;
}

// ── every batch into one list per question ───────────────────────────────
// `batches` in PAGE ORDER, each the result of parseReply. A row with q = 0
// continues the last question seen on an earlier page. The same part read
// twice with the same number is one row; with two different numbers it is a
// conflict the review screen shows (the first reading is kept).
export function mergeReads(batches) {
  const byQ = new Map();
  let last = 0;
  const get = q => {
    if (!byQ.has(q)) byQ.set(q, { q, booklet: '', parts: new Map(), total: 0, totals: [], pages: new Set(), conflicts: [], unsure: [] });
    return byQ.get(q);
  };
  const orphans = [];
  (batches || []).forEach(b => {
    const rows = (b && b.rows) || [];
    rows.slice().sort((x, y) => x.page - y.page).forEach(r => {
      let q = r.q;
      if (!q) { if (!last) { orphans.push(r); return; } q = last; }
      last = q;
      const rec = get(q);
      rec.pages.add(r.page);
      if (r.booklet && !rec.booklet) rec.booklet = r.booklet;
      if (!r.marks) { rec.unsure.push(r.key); return; }
      if (rec.parts.has(r.key)) {
        const had = rec.parts.get(r.key);
        if (had !== r.marks) rec.conflicts.push({ key: r.key, a: had, b: r.marks });
        return;
      }
      rec.parts.set(r.key, r.marks);
    });
    ((b && b.totals) || []).forEach(t => {
      const rec = get(t.q);
      if (!rec.totals.includes(t.total)) rec.totals.push(t.total);
      if (!rec.total) rec.total = t.total;
    });
  });
  // A part read as "unsure" that a later page did read is not unsure.
  byQ.forEach(rec => { rec.unsure = [...new Set(rec.unsure)].filter(k => !rec.parts.has(k)); });
  const list = [...byQ.values()].sort((a, b) => a.q - b.q).map(rec => ({
    q: rec.q, booklet: rec.booklet, total: rec.total, totals: rec.totals,
    parts: [...rec.parts.entries()].map(([key, marks]) => ({ key, marks })).sort((a, b) => keyRank(a.key) - keyRank(b.key)),
    pages: [...rec.pages].sort((a, b) => a - b), conflicts: rec.conflicts, unsure: rec.unsure,
  }));
  return { questions: list, orphans };
}

// ── where each part's marks live on a bank question ──────────────────────
// The app's own vocabulary is handed in, so this is the SAME reading of
// parts the answer key prints by (typed romans included):
//   h.map         the question's part map (qPartMap)
//   h.partOf      (map, block) → key
//   h.isText      a block that may carry marks (a text block, not unfiled)
//   h.isAnswer    a block that answers something (answer box, MCQ, pad…)
//   h.marksOf     block → its marks (0 when none)
// Returns [{ key, target (index or -1), current, why }] in paper order.
//
// The marks print at the END of the wording of the part they belong to, so a
// part's marks go on the LAST text block before that part's first answer —
// which for "(b) A phone was dropped…<br>(i) Explain why…" is the (b) block
// itself, exactly where "[1]" sits on the paper. Only LEAF parts get marks: a
// (b) that splits into (b)(i) and (b)(ii) is a stem, not a question.
export function slotsFor(blocks, h) {
  const bs = Array.isArray(blocks) ? blocks : [];
  const keyAt = bs.map(b => (b ? (h.partOf(h.map, b) || '') : ''));
  const isText = i => !!bs[i] && !!h.isText(bs[i]);
  const isAnswer = i => !!bs[i] && !!h.isAnswer(bs[i]);
  const hasParts = keyAt.some(k => !!k);
  const seen = [];
  bs.forEach((b, i) => {
    if (!(isText(i) || isAnswer(i))) return;
    const k = keyAt[i];
    if (hasParts && !k) return;
    if (!seen.includes(k)) seen.push(k);
  });
  const leaves = seen.filter(k => !(k && !keySub(k) && seen.some(o => o !== k && keySub(o) && keyLetter(o) === k)));
  const taken = new Map();
  const slots = leaves.map(k => {
    let target = -1;
    const a = keyAt.findIndex((kk, i) => kk === k && isAnswer(i));
    if (a >= 0) {
      for (let i = a - 1; i >= 0; i--) {
        if (isAnswer(i) && keyAt[i] !== k) break;          // walked back into the previous part
        if (!isText(i)) continue;
        const kk = keyAt[i];
        if (kk === k || (keySub(k) && kk === keyLetter(k)) || (!hasParts && !kk)) { target = i; break; }
        if (kk && kk !== k) break;
      }
    }
    if (target < 0) {
      for (let i = bs.length - 1; i >= 0; i--) if (isText(i) && keyAt[i] === k) { target = i; break; }
    }
    let why = '';
    if (target < 0) why = 'no-text';
    else if (taken.has(target)) { why = 'shared'; target = -1; }
    else taken.set(target, k);
    return { key: k, target, current: target >= 0 ? (Number(h.marksOf(bs[target])) || 0) : 0, why };
  });
  return slots;
}

// Marks stored on blocks that are NOT where the slots say they belong — they
// still count towards the question's total, so applying clears them.
export function strayMarks(blocks, slots, marksOf) {
  const keep = new Set((slots || []).filter(s => s.target >= 0).map(s => s.target));
  let n = 0;
  (blocks || []).forEach((b, i) => { if (b && !keep.has(i) && Number(marksOf(b)) > 0) n++; });
  return n;
}

// ── read against stored ──────────────────────────────────────────────────
// read:   one entry of mergeReads().questions (or null: not found in the PDF)
// paper:  { marks } — the paper record
// slots:  slotsFor(...) of the attached bank question, or null (none attached)
// edits:  { key: marks } typed on the review screen (win over the reading)
// Returns { rows, readSum, total, newTotal, flags, writable, defaultOn }.
//
// Flag codes (and how bad they are):
//   not-read       nothing read for this question            — stop
//   no-bank        no bank question attached (paper only)    — note
//   unmatched      a part read that the bank question lacks  — stop
//   unread         a part on the bank question with no marks read — stop
//   no-place       a part with nowhere to print its marks    — stop
//   folded         (b)(i)+(b)(ii) read, the bank has one (b) — note, summed
//   whole          the paper gives one total, bank has one slot — note
//   sum-total      parts do not add up to the printed total  — stop
//   conflict       the same part read twice with two numbers — stop
//   unsure         a bracket the AI could not read           — stop
//   paper-change   the paper record's marks will change      — note
export function planQuestion({ read, paper, slots, edits } = {}) {
  const flags = [];
  const flag = (code, text, stop) => flags.push({ code, text, stop: !!stop });
  const ed = edits || {};
  if (!read) {
    flag('not-read', 'No marks for this question were found in the PDF.', true);
    return { rows: [], readSum: 0, total: 0, newTotal: 0, flags, writable: false, defaultOn: false };
  }
  let parts = read.parts.map(p => ({ key: p.key, marks: p.marks }));
  // Only a total was read (no brackets): it is the whole question's marks.
  if (!parts.length && read.total) parts = [{ key: '', marks: read.total, fromTotal: true }];
  const readSumRaw = parts.reduce((s, p) => s + p.marks, 0);
  const rows = [];
  if (slots && slots.length) {
    const slotKeys = slots.map(s => s.key);
    const used = new Set();
    // The paper gives the whole question one number and the bank has exactly
    // one place for it.
    if (slots.length === 1 && parts.length === 1 && parts[0].key !== slots[0].key && (!parts[0].key || !slots[0].key)) {
      flag('whole', `The paper gives ${parts[0].key ? keyLabel(parts[0].key) : 'the question'} its marks; the bank question has ${slots[0].key ? 'one part, ' + keyLabel(slots[0].key) : 'no parts'}, so it goes there.`, false);
      parts = [{ key: slots[0].key, marks: parts[0].marks }];
    }
    // (b)(i) + (b)(ii) read where the bank only knows (b): sum them onto (b).
    const folded = {};
    parts.forEach(p => {
      if (slotKeys.includes(p.key)) return;
      const L = keyLetter(p.key);
      if (keySub(p.key) && L && slotKeys.includes(L)) {
        (folded[L] = folded[L] || []).push(p);
      }
    });
    Object.keys(folded).forEach(L => {
      const subs = folded[L];
      if (parts.some(p => p.key === L)) return;      // (b) itself was read too: leave as unmatched
      flag('folded', `The paper splits ${keyLabel(L)} into ${subs.map(s => keyLabel(s.key)).join(' and ')}; the bank question keeps ${keyLabel(L)} as one part, so it gets ${subs.reduce((s, x) => s + x.marks, 0)} (their sum).`, false);
      parts = parts.filter(p => !subs.includes(p)).concat([{ key: L, marks: subs.reduce((s, x) => s + x.marks, 0), folded: true }]);
    });
    slots.forEach(s => {
      const p = parts.find(x => x.key === s.key);
      if (p) used.add(p);
      const val = Object.prototype.hasOwnProperty.call(ed, s.key) ? marksNum(ed[s.key], PMR_PART_MAX) : (p ? p.marks : 0);
      rows.push({ key: s.key, label: keyLabel(s.key), read: p ? p.marks : 0, value: val, stored: s.current,
        target: s.target, why: s.why, edited: Object.prototype.hasOwnProperty.call(ed, s.key), folded: !!(p && p.folded) });
    });
    parts.filter(p => !used.has(p)).forEach(p => {
      rows.push({ key: p.key, label: keyLabel(p.key), read: p.marks, value: p.marks, stored: null, target: -1, why: 'unmatched', edited: false });
    });
    rows.sort((a, b) => keyRank(a.key) - keyRank(b.key));
    const unmatched = rows.filter(r => r.why === 'unmatched');
    if (unmatched.length) flag('unmatched', `Read on the paper but not on the bank question: ${unmatched.map(r => r.label).join(', ')}.`, true);
    const unread = rows.filter(r => r.why !== 'unmatched' && !r.value);
    if (unread.length) flag('unread', `No marks for ${unread.map(r => r.label).join(', ')} — type them in.`, true);
    const noPlace = rows.filter(r => r.why === 'no-text' || r.why === 'shared');
    if (noPlace.length) flag('no-place', `${noPlace.map(r => r.label).join(', ')} ${noPlace.length === 1 ? 'has' : 'have'} no wording of ${noPlace.length === 1 ? 'its' : 'their'} own to print the marks after — fix the parts in the question editor first.`, true);
  } else {
    flag('no-bank', 'No bank question is attached, so only the paper record\'s total is updated.', false);
    parts.forEach(p => {
      const val = Object.prototype.hasOwnProperty.call(ed, p.key) ? marksNum(ed[p.key], PMR_PART_MAX) : p.marks;
      rows.push({ key: p.key, label: keyLabel(p.key), read: p.marks, value: val, stored: null, target: -1, why: '', edited: Object.prototype.hasOwnProperty.call(ed, p.key) });
    });
  }
  const valueSum = rows.filter(r => r.why !== 'unmatched').reduce((s, r) => s + (r.value || 0), 0);
  if (read.total && readSumRaw && !parts.some(p => p.fromTotal) && read.total !== valueSum) {
    flag('sum-total', `The parts add up to ${valueSum}, but the paper prints a total of ${read.total}.`, true);
  }
  // A number typed on the review screen settles a doubt about that part.
  const settled = k => Object.prototype.hasOwnProperty.call(ed, k) || (keySub(k) && Object.prototype.hasOwnProperty.call(ed, keyLetter(k)));
  const conflicts = (read.conflicts || []).filter(c => !settled(c.key));
  if (conflicts.length) {
    flag('conflict', `Read twice with different numbers: ${conflicts.map(c => `${keyLabel(c.key)} ${c.a} or ${c.b}`).join('; ')} — check and type the right one.`, true);
  }
  const unsure = (read.unsure || []).filter(k => !settled(k) && !rows.some(r => r.key === k && r.value));
  if (unsure.length) {
    flag('unsure', `The AI could not read the marks for ${unsure.map(keyLabel).join(', ')}.`, true);
  }
  const newTotal = Math.min(PMR_MAX_MARKS, valueSum);
  const oldTotal = Number(paper && paper.marks) || 0;
  if (newTotal && newTotal !== oldTotal) flag('paper-change', `The paper record says ${oldTotal || 'nothing'}; it becomes ${newTotal}.`, false);
  const stops = flags.filter(f => f.stop);
  const writable = !!newTotal && !flags.some(f => f.code === 'not-read') && !rows.some(r => r.why === 'no-text' || r.why === 'shared');
  const changes = rows.some(r => r.why !== 'unmatched' && r.target >= 0 && r.value !== r.stored) || (newTotal && newTotal !== oldTotal);
  return { rows, readSum: readSumRaw, total: read.total || 0, newTotal, flags, writable, changes: !!changes, defaultOn: writable && !stops.length && !!changes };
}

// ── the edit ─────────────────────────────────────────────────────────────
// Writes each row's value onto its target block and takes `marks` off every
// other block (a stray number would still add into the question's total).
// `blocks` is changed in place — hand in a copy. Returns what changed.
export function applyMarks(blocks, rows) {
  const bs = Array.isArray(blocks) ? blocks : [];
  const set = new Map();
  const keep = new Set();        // a part left without a number keeps what it had
  (rows || []).forEach(r => {
    if (!r || r.target < 0 || r.why === 'unmatched') return;
    if (r.value > 0) set.set(r.target, r.value); else keep.add(r.target);
  });
  let changed = 0, cleared = 0;
  bs.forEach((b, i) => {
    if (!b) return;
    if (set.has(i)) {
      if (Number(b.marks) !== set.get(i)) changed++;
      b.marks = set.get(i);
    } else if (!keep.has(i) && b.marks != null && b.marks !== '') {
      if (Number(b.marks) > 0) cleared++;
      delete b.marks;
    }
  });
  return { changed, cleared };
}

// ── the checker's per-part marks boxes (v1.480.0) ────────────────────────
// Zhi Kai asked (2026-12-06) to see, and set or change, the marks each part is
// worth right beside its model answer in the 🔍 answer key checker. It is the
// SAME place Read marks writes to (the slots above), so the two always agree.

// A typed box → a part's marks: whole numbers 1..PMR_PART_MAX, blank or 0 =
// not set. Anything else (letters, 2.5, 11) is refused, never rounded.
export function cleanPartMarks(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s || s === '0') return { ok: true, value: 0 };
  if (!/^\d{1,2}$/.test(s)) return { ok: false, value: 0, why: 'whole' };
  const n = Number(s);
  if (n < 1 || n > PMR_PART_MAX) return { ok: false, value: 0, why: 'range' };
  return { ok: true, value: n };
}

// What the checker shows for a question's parts.
//   slots       slotsFor(...) of the DRAFT bank question
//   paperMarks  the paper record's marks (the draft's)
//   blockMarks  every block's marks added up (cpbQuestionMarks) — what the
//               question is worth to the app today, strays included
// Returns { parts, sum, unset, noPlace, stray, paper, state } where state is
//   'none'     no parts to mark (nothing to show)
//   'unset'    no part has marks yet
//   'partial'  some parts have marks, some do not
//   'mismatch' every part is set but they do not add up to the paper's marks
//   'ok'       every part is set and they add up (or the paper has none)
export function partMarksView(slots, paperMarks, blockMarks) {
  const parts = (slots || []).map(s => ({
    key: s.key, label: keyLabel(s.key),
    value: s.target >= 0 ? (Number(s.current) || 0) : 0,
    place: s.target >= 0 ? 'ok' : (s.why || 'no-text'),
  }));
  const placed = parts.filter(p => p.place === 'ok');
  const sum = placed.reduce((a, p) => a + p.value, 0);
  const unset = placed.filter(p => !p.value).length;
  const noPlace = parts.length - placed.length;
  const stray = Math.max(0, (Number(blockMarks) || 0) - sum);
  const paper = Number(paperMarks) > 0 ? Number(paperMarks) : 0;
  let state = 'ok';
  if (!parts.length) state = 'none';
  else if (placed.length && unset === placed.length) state = 'unset';
  else if (unset || noPlace) state = 'partial';
  else if (paper && sum !== paper) state = 'mismatch';
  return { parts, sum, unset, noPlace, stray, paper, state };
}

// Sets ONE part's marks on the blocks (changed in place — the checker's
// draft). Every other part keeps its number; a stray number on a block that
// is no part's place is taken off, exactly as Read marks does, because it
// would still add into the question's total. value 0 clears the part.
export function setPartMarks(blocks, slots, key, raw) {
  const c = cleanPartMarks(raw);
  if (!c.ok) return { ok: false, why: c.why };
  const slot = (slots || []).find(s => s.key === key);
  if (!slot) return { ok: false, why: 'no-part' };
  if (slot.target < 0) return { ok: false, why: slot.why || 'no-text' };
  const bs = Array.isArray(blocks) ? blocks : [];
  const rows = (slots || []).filter(s => s.target >= 0).map(s => ({
    key: s.key, target: s.target, why: '', value: s.key === key ? c.value : (Number(s.current) || 0),
  }));
  const res = applyMarks(bs, rows);
  const b = bs[slot.target];
  if (!c.value && b && b.marks != null) { delete b.marks; res.changed++; }
  return { ok: true, value: c.value, changed: res.changed, cleared: res.cleared };
}

// The paper record's marks after the parts changed from oldSum to newSum.
// It FOLLOWS the parts when it agreed with them before (or had no marks);
// a total typed by hand that already disagreed is left alone (the checker
// flags it instead). null = leave the paper's marks as they are.
export function paperTotalAfter(oldSum, newSum, paperMarks) {
  const p = Number(paperMarks) > 0 ? Number(paperMarks) : 0;
  const n = Number(newSum) || 0;
  if (n <= 0) return null;
  if (p && p !== (Number(oldSum) || 0)) return null;
  const v = Math.min(PMR_MAX_MARKS, n);
  return v === p ? null : v;
}

// Which paper record a read question belongs to. `records` are that year's
// paper records ({ id, n, bk }). The number decides; the booklet breaks a tie.
export function matchRecord(read, records) {
  const same = (records || []).filter(r => Number(r.n) === Number(read.q));
  if (same.length <= 1) return same[0] || null;
  const bk = read.booklet || (read.q > 28 ? 'B' : 'A');
  return same.find(r => String(r.bk || 'A') === bk) || same[0];
}

// A batch size and an estimate the screen can show before anything is spent.
export const PMR_PAGES_PER_CALL = 2;
export function callsFor(pages) { return Math.ceil(Math.max(0, Number(pages) || 0) / PMR_PAGES_PER_CALL); }
