// 🤖 Polymath Online — the AI's question timestamps for every lesson video.
// ---------------------------------------------------------------------------
// Zhi Kai, 2026-12-10: "AI should go through each uploaded video and in the
// timeline place time stamps that allow students to click to access the page
// of the question. If the AI recognises which question of the worksheet, it
// also labels it as the question for students to easily revise the recording."
//
// tools/online-video-marks.mjs is the hourly run (GitHub Actions, workflow
// "Polymath Online video timestamps"). For each lesson video on a worksheet in
// an /online class list it:
//   1. reads the worksheet PDF and asks Chung GPT which questions are on which
//      page, with a few words on each (the worksheet's "question index"),
//   2. takes a picture of the video every few seconds, keeping the ones where
//      the screen changed (a page turn, a scroll) and at least one a minute,
//   3. writes down what the teacher says (OpenAI speech to text, with times),
//   4. shows Chung GPT ten minutes at a time — pictures, words, the page the
//      teacher's own recording says was on screen — and asks when each
//      question starts and which page is showing,
//   5. saves the result in Firestore onlineVideoMarks/{recording id}, which the
//      video page (online/watch.html) and the Videos tab read.
//
// This file holds the rules and no I/O, so tools/online-video-marks-tests.mjs
// pins every one of them in Node.

// v2 (2026-12-10): every video also gets a lesson summary (summaryPrompt).
export const VERSION = 2;
export const COLLECTION = 'onlineVideoMarks';
export const BUCKETS = ['mathgen--app.firebasestorage.app', 'mathgen--app.appspot.com'];
export const STORAGE_DIR = 'pdf-annotator/';
export const REC_RE = /^[A-Za-z0-9_-]{1,120}$/;
export const WS_RE = /^[A-Za-z0-9_-]{1,128}$/;
export const LIVE_MARK_RE = /^lc:[A-Za-z0-9_-]{1,80}$/;
export const MS_MAX = 8 * 60 * 60 * 1000;

// How the pictures are taken.
export const SAMPLE_EVERY_S = 5;        // a small picture every 5 seconds, to see changes
export const KEEP_MIN_GAP_S = 10;       // a kept picture at most every 10 seconds…
export const KEEP_MAX_GAP_S = 45;       // …and at least every 45 seconds
export const CHANGED_PIXEL = 24;        // a tiny-picture pixel that moved this much changed
export const CHANGED_SHARE = 0.18;      // this share of the picture changed: a new view
export const FRAMES_MAX = 300;          // per video
export const WINDOW_MS = 10 * 60 * 1000;
export const WINDOW_FRAMES_MAX = 28;
export const THUMB_W = 32, THUMB_H = 18;

// What the run does per hour.
export const LESSONS_PER_RUN = 12;     // the run's 42-minute budget stops it sooner when videos are long
export const ATTEMPTS_MAX = 3;
export const RETRY_AFTER_MS = 5 * 60 * 60 * 1000;    // a failed video is tried again after 5 hours
export const WORKING_STALE_MS = 2 * 60 * 60 * 1000;  // a "working" left by a run that died
export const INDEX_PAGES_MAX = 24;
export const TOPIC_MAX = 60;

const PART_RE = /^[a-h]$|^(?:i{1,3}|iv|v|vi)$/;

function str(v) { return v == null ? '' : String(v); }
function num(v, d) { const n = Number(v); return Number.isFinite(n) ? n : d; }
function clip(v, max) {
  const s = str(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1).trim() + '…' : s;
}
export function millisOf(v) {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  if (typeof v._seconds === 'number') return v._seconds * 1000;
  return 0;
}

// "4:05" or "1:02:09", from seconds.
export function clock(seconds) {
  seconds = Math.max(0, Math.floor(num(seconds, 0)));
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds / 60) % 60, s = seconds % 60;
  const two = n => (n < 10 ? '0' : '') + n;
  return h ? h + ':' + two(m) + ':' + two(s) : m + ':' + two(s);
}
// Seconds from "12:34", "1:02:09", 754 or "754".
export function secondsOf(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : -1;
  const s = str(v).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const m = /^(?:(\d{1,2}):)?(\d{1,3}):(\d{2})(?:\.\d+)?$/.exec(s);
  if (!m) return -1;
  return (m[1] ? Number(m[1]) * 3600 : 0) + Number(m[2]) * 60 + Number(m[3]);
}

/* ═════════ Where a lesson's files are ═════════
   Only our own bucket, under pdf-annotator/ — the same rule as watch-core's
   storageUrlOk. Returns the object's path, or ''. */
export function storagePathOf(url) {
  let p;
  try { p = new URL(str(url)); } catch { return ''; }
  if (p.protocol !== 'https:' || p.hostname !== 'firebasestorage.googleapis.com' || p.username || p.password) return '';
  const m = /^\/v0\/b\/([^/]+)\/o\/(.+)$/.exec(p.pathname);
  if (!m || !BUCKETS.includes(m[1])) return '';
  let name;
  try { name = decodeURIComponent(m[2]); } catch { return ''; }
  return name.startsWith(STORAGE_DIR) && !name.includes('..') ? name : '';
}
export function bucketOf(url) {
  try { const m = /^\/v0\/b\/([^/]+)\/o\//.exec(new URL(str(url)).pathname); return m && BUCKETS.includes(m[1]) ? m[1] : ''; } catch { return ''; }
}

/* ═════════ The lessons on a worksheet ═════════ */
export function parseAnnotations(json) {
  if (Array.isArray(json)) return json;
  if (typeof json !== 'string' || !json) return [];
  try { const list = JSON.parse(json); return Array.isArray(list) ? list : []; } catch { return []; }
}
/* Every lesson video in a worksheet's annotations:
   [{ id, url, path, bucket, manifestPath, kind: 'live'|'screen'|'camera'|'voice',
      at, durationMs, page }] — an Ans Key recording (`lessonRecording`) or a
   live class's whole video (`liveClassVideo` 'lc:<job>'). */
export function lessonsIn(annotations) {
  const out = [], seen = new Set();
  for (const a of parseAnnotations(annotations)) {
    if (!a || a.type !== 'video') continue;
    const id = str(a.id);
    if (!REC_RE.test(id) || seen.has(id)) continue;
    const path = storagePathOf(a.url);
    if (!path) continue;
    const rec = a.lessonRecording && typeof a.lessonRecording === 'object' ? a.lessonRecording : null;
    const live = !rec && typeof a.liveClassVideo === 'string' && LIVE_MARK_RE.test(a.liveClassVideo);
    if (!rec && !live) continue;
    seen.add(id);
    const video = live || rec.video === true;
    const screen = live || (video && rec.screen === true);
    out.push({
      id, url: str(a.url), path, bucket: bucketOf(a.url),
      manifestPath: rec ? storagePathOf(rec.manifestUrl) : '',
      kind: live ? 'live' : screen ? 'screen' : video ? 'camera' : 'voice',
      at: Math.max(0, num(a.ts, 0)),
      durationMs: Math.max(0, Math.min(MS_MAX, num(live ? a.durationMs : rec.duration, 0))),
      page: Math.max(1, Math.floor(num(a.page, 1)))
    });
  }
  return out;
}
// Does the video's picture show the worksheet? (A camera lesson shows the
// teacher; a voice lesson has no picture at all.)
export function picturesHelp(kind) { return kind === 'live' || kind === 'screen'; }

/* ═════════ Which videos this run reads ═════════
   `lessons`: [{ id, at, ws, … }] from every /online worksheet (one entry per
   recording id; a copied worksheet shares its recordings' ids and files).
   `docs`: { recId: onlineVideoMarks data }.
   Order: the ones an admin asked for, then never read (newest lesson first,
   so tonight's class is ready first), then failed ones due for another try. */
export function pickTodo(lessons, docs, nowMs, opts = {}) {
  const max = Math.max(0, Math.floor(num(opts.max, LESSONS_PER_RUN)));
  const only = opts.only ? String(opts.only) : '';
  const asked = [], fresh = [], retry = [];
  for (const l of lessons || []) {
    if (!l || !REC_RE.test(str(l.id))) continue;
    if (only && l.id !== only) continue;
    const d = docs && docs[l.id];
    if (only) { asked.push(l); continue; }
    if (!d) { fresh.push(l); continue; }
    const startedAt = millisOf(d.startedAt);
    const working = d.status === 'working' && nowMs - startedAt < WORKING_STALE_MS;
    if (working) continue;
    if (d.redo === true) { asked.push(Object.assign({ redoAt: millisOf(d.redoAt) }, l)); continue; }
    if (d.status === 'done' && num(d.v, 0) >= VERSION) continue;
    if (d.status === 'skipped') continue;
    // Read by v1 (question marks only): only the summary is still to write.
    if (d.status === 'done') { fresh.push(Array.isArray(d.marks) && !d.summary ? Object.assign({ mode: 'summary' }, l) : l); continue; }
    const attempts = num(d.attempts, 0);
    if (attempts >= ATTEMPTS_MAX) continue;
    if (d.status === 'working' || d.status === 'queued' || nowMs - millisOf(d.triedAt) >= RETRY_AFTER_MS) retry.push(l);
  }
  asked.sort((a, b) => num(a.redoAt, 0) - num(b.redoAt, 0));
  fresh.sort((a, b) => b.at - a.at);
  retry.sort((a, b) => b.at - a.at);
  return asked.concat(fresh, retry).slice(0, max);
}
// How many are waiting, for the log (counts only: this repository is public).
export function backlog(lessons, docs, nowMs) {
  return pickTodo(lessons, docs, nowMs, { max: 1e9 }).length;
}

/* ═════════ Which pictures are kept ═════════
   `thumbs`: tiny grey pictures (THUMB_W × THUMB_H bytes each), one every
   `everyS` seconds. A picture is kept when enough of the screen changed since
   the last kept one (a page turn, a scroll) and KEEP_MIN_GAP_S has passed, or
   when KEEP_MAX_GAP_S passed with no change (the teacher moved on to the next
   question on the same page). Returns the kept indices. */
export function changedShare(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return 1;
  let n = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) >= CHANGED_PIXEL) n++;
  return n / a.length;
}
export function keepFrames(thumbs, everyS = SAMPLE_EVERY_S, opts = {}) {
  const minGap = num(opts.minGapS, KEEP_MIN_GAP_S), maxGap = num(opts.maxGapS, KEEP_MAX_GAP_S);
  const share = num(opts.share, CHANGED_SHARE), cap = num(opts.max, FRAMES_MAX);
  const kept = [];
  let last = -1;
  for (let i = 0; i < (thumbs || []).length; i++) {
    if (last < 0) { kept.push(i); last = i; continue; }
    const gap = (i - last) * everyS;
    if ((gap >= minGap && changedShare(thumbs[last], thumbs[i]) >= share) || gap >= maxGap) { kept.push(i); last = i; }
  }
  if (kept.length <= cap) return kept;
  // Too many: keep every n-th, always the first.
  const step = kept.length / cap, out = [];
  for (let k = 0; k < cap; k++) out.push(kept[Math.floor(k * step)]);
  return out;
}
// The tiny pictures out of one raw grey stream.
export function splitThumbs(buf, w = THUMB_W, h = THUMB_H) {
  const size = w * h, out = [];
  for (let at = 0; at + size <= buf.length; at += size) out.push(buf.subarray(at, at + size));
  return out;
}

/* ═════════ The teacher's own record (a recording's manifest) ═════════
   An Ans Key recording knows which page was on screen (view events) and,
   since ⏱ Lesson steps, when the teacher started each question (steps). The
   AI is told both, so it only has to fill the gaps. */
export function manifestHints(manifest) {
  const pages = [], steps = [];
  const tl = manifest && manifest.timeline;
  const p0 = tl && tl.initial && tl.initial.view ? Math.floor(num(tl.initial.view.page, 0)) : 0;
  if (p0 >= 1) pages.push({ t: 0, page: p0 });
  for (const e of (tl && Array.isArray(tl.events) ? tl.events : [])) {
    if (!e || e.type !== 'view' || !e.view) continue;
    const p = Math.floor(num(e.view.page, 0)), t = num(e.t, -1);
    if (p < 1 || t < 0) continue;
    if (pages.length && pages[pages.length - 1].page === p) continue;
    pages.push({ t, page: p });
  }
  // Pages shown for under 4 seconds were scrolled past.
  const kept = pages.filter((p, i) => i + 1 >= pages.length || pages[i + 1].t - p.t >= 4000)
    .filter((p, i, all) => i === 0 || all[i - 1].page !== p.page);
  for (const s of (manifest && Array.isArray(manifest.steps) ? manifest.steps : [])) {
    if (!s || typeof s.label !== 'string' || !(num(s.t, -1) >= 0)) continue;
    const m = /^Q(?:uestion)?\s*(\d{1,3})\b/i.exec(s.label.trim());
    if (m) steps.push({ t: num(s.t, 0), q: Number(m[1]), page: Math.max(0, Math.floor(num(s.page, 0))) });
  }
  return { pages: kept, steps };
}

/* ═════════ The worksheet's question index ═════════ */
export function indexPrompt(name, pageFrom, pageTo, pageCount) {
  return [
    'These pictures are pages ' + pageFrom + ' to ' + pageTo + ' (of ' + pageCount + ') of a Singapore primary school worksheet' + (name ? ' called "' + clip(name, 80) + '"' : '') + ', in order.',
    'List every numbered question on these pages: the page it is on, its number, its parts if it has (a), (b)…, and a short topic of 2 to 6 words that tells a student what the question is about (for example "Ratio of marbles", "Area of shaded part", "Food chain in a pond").',
    'Use the question numbers printed on the page. Skip headings, instructions and answer lines that are not questions.',
    'Reply with JSON only: {"questions":[{"page":1,"q":1,"parts":["a","b"],"topic":"…"}]}'
  ].join('\n');
}
export function cleanIndex(reply, pageFrom, pageTo) {
  const list = reply && Array.isArray(reply.questions) ? reply.questions : [];
  const out = [];
  for (const r of list) {
    if (!r || typeof r !== 'object') continue;
    const page = Math.floor(num(r.page, 0)), q = Math.floor(num(r.q, 0));
    if (page < pageFrom || page > pageTo || q < 1 || q > 999) continue;
    const parts = (Array.isArray(r.parts) ? r.parts : []).map(p => str(p).trim().toLowerCase().replace(/[()\s]/g, '')).filter(p => PART_RE.test(p)).slice(0, 10);
    out.push({ page, q, parts, topic: clip(r.topic, TOPIC_MAX) });
  }
  return out;
}
export function mergeIndex(lists) {
  const by = new Map();
  for (const list of lists || []) for (const r of list || []) {
    const k = r.q;
    if (!by.has(k)) by.set(k, r);                 // a number printed twice: the first page wins
  }
  return [...by.values()].sort((a, b) => a.page - b.page || a.q - b.q);
}
export function indexText(index) {
  if (!index || !index.length) return '(The worksheet could not be read: use the question numbers you can see or hear.)';
  return index.map(r => 'Page ' + r.page + ': Q' + r.q + (r.parts.length ? ' (' + r.parts.join(', ') + ')' : '') + (r.topic ? ' — ' + r.topic : '')).join('\n');
}

/* ═════════ Ten minutes at a time ═════════ */
// frames: [{ t: seconds }]; transcript: [{ start, end, text }] (seconds).
export function windowsOf(durationS, frames, transcript, windowMs = WINDOW_MS) {
  const len = windowMs / 1000;
  const end = Math.max(num(durationS, 0), ...(frames || []).map(f => f.t + 1), ...(transcript || []).map(s => s.end || s.start || 0));
  const out = [];
  for (let from = 0; from < end || (!out.length && from === 0); from += len) {
    const to = Math.min(end, from + len);
    let fs = (frames || []).filter(f => f.t >= from && f.t < to);
    if (fs.length > WINDOW_FRAMES_MAX) {
      const step = fs.length / WINDOW_FRAMES_MAX, picked = [];
      for (let k = 0; k < WINDOW_FRAMES_MAX; k++) picked.push(fs[Math.floor(k * step)]);
      fs = picked;
    }
    const words = (transcript || []).filter(s => s.start >= from && s.start < to);
    out.push({ from, to, frames: fs, words });
    if (to >= end) break;
  }
  return out;
}
export function chunkPrompt({ name, index, kind, win, prev, hints, durationS }) {
  const lines = [];
  lines.push('You are marking a recorded maths or science lesson from Polymath Learning Centre (Singapore) so that students can jump straight to the part of the video where each worksheet question is explained.');
  lines.push('Worksheet' + (name ? ' "' + clip(name, 80) + '"' : '') + '. Its questions, page by page:');
  lines.push(indexText(index));
  lines.push('');
  lines.push('This part of the video runs from ' + clock(win.from) + ' to ' + clock(win.to) + (durationS ? ' (the whole video is ' + clock(durationS) + ')' : '') + '.');
  if (kind === 'live' || kind === 'screen') {
    lines.push(win.frames.length
      ? 'The pictures are screenshots of the video, in order, taken at: ' + win.frames.map(f => clock(f.t)).join(', ') + '. They show the worksheet page the teacher is on and the teacher\'s writing.'
      : 'There are no pictures for this part.');
  } else {
    lines.push(kind === 'camera' ? 'The video shows the teacher\'s camera, not the worksheet, so no pictures are sent: use the words and the teacher\'s page record.' : 'This is a voice lesson: use the words and the teacher\'s page record.');
  }
  if (hints && hints.pages && hints.pages.length) {
    const ps = hints.pages.filter((p, i, all) => p.t / 1000 < win.to && (i + 1 >= all.length || all[i + 1].t / 1000 >= win.from));
    if (ps.length) lines.push('The teacher\'s recording says this page was on screen from: ' + ps.map(p => clock(p.t / 1000) + ' page ' + p.page).join(', ') + '.');
  }
  if (hints && hints.steps && hints.steps.length) {
    const ss = hints.steps.filter(s => s.t / 1000 >= win.from && s.t / 1000 < win.to);
    if (ss.length) lines.push('The teacher marked these questions in the recording (exact): ' + ss.map(s => clock(s.t / 1000) + ' Q' + s.q).join(', ') + '.');
  }
  if (prev && (prev.q || prev.page)) lines.push('Just before this part the teacher was on ' + (prev.q ? 'Q' + prev.q + (prev.part ? '(' + prev.part + ')' : '') + ' ' : '') + (prev.page ? 'page ' + prev.page : '') + '.');
  if (win.words.length) {
    lines.push('What the teacher says (time: words):');
    for (const w of win.words) lines.push(clock(w.start) + ': ' + clip(w.text, 300));
  } else lines.push('(No words were caught for this part.)');
  lines.push('');
  lines.push('Write down every moment in this part when the teacher STARTS explaining a worksheet question (or moves to another part of it), and every moment a different worksheet page comes on screen.');
  lines.push('Rules: times are seconds from the start of the whole video, between ' + Math.floor(win.from) + ' and ' + Math.ceil(win.to) + '. Use only question numbers from the worksheet list above (or clearly printed on the page). A question the teacher only glances at for a few seconds is not a start. If you cannot tell which question it is, leave it out. Small talk, attendance and breaks are not questions.');
  lines.push('Reply with JSON only: {"questions":[{"t":754,"q":3,"part":"b","page":2,"sure":0.9}],"pages":[{"t":700,"page":2}]}');
  return lines.join('\n');
}
// The AI's reply for one part, checked: inside the part, real questions only.
export function cleanChunk(reply, win, index, pageCount) {
  const known = new Map((index || []).map(r => [r.q, r]));
  const qs = [], ps = [];
  const inWin = t => t >= win.from - 2 && t <= win.to + 2;
  for (const r of (reply && Array.isArray(reply.questions) ? reply.questions : [])) {
    if (!r || typeof r !== 'object') continue;
    const t = secondsOf(r.t), q = Math.floor(num(r.q, 0));
    if (t < 0 || !inWin(t) || q < 1 || q > 999) continue;
    if (known.size && !known.has(q)) continue;
    if (num(r.sure, 1) < 0.5) continue;
    let part = str(r.part).trim().toLowerCase().replace(/[()\s]/g, '');
    if (!PART_RE.test(part)) part = '';
    let page = Math.floor(num(r.page, 0));
    const k = known.get(q);
    if (k) page = k.page;                         // the worksheet knows where its questions are
    if (page < 1 || (pageCount && page > pageCount)) page = 0;
    qs.push({ t: Math.max(win.from, Math.min(win.to, t)), q, part, page });
  }
  for (const r of (reply && Array.isArray(reply.pages) ? reply.pages : [])) {
    if (!r || typeof r !== 'object') continue;
    const t = secondsOf(r.t), page = Math.floor(num(r.page, 0));
    if (t < 0 || !inWin(t) || page < 1 || (pageCount && page > pageCount)) continue;
    ps.push({ t: Math.max(win.from, Math.min(win.to, t)), page });
  }
  return { questions: qs, pages: ps };
}
/* Every part's marks as one list, in milliseconds, for Firestore:
   { marks: [{ t, q, part, page, topic }], pages: [{ t, page }] }.
   The same question again straight after is the same mark; two marks within
   2.5 seconds: the later one stands (the reading of watch-core aiMarksOf). */
export function mergeMarks(chunks, index, durationMs) {
  const topics = new Map((index || []).map(r => [r.q, r.topic]));
  const max = durationMs > 0 ? durationMs : MS_MAX;
  const qs = [].concat(...(chunks || []).map(c => c.questions || []))
    .map(m => ({ t: Math.round(m.t * 1000), q: m.q, part: m.part || '', page: m.page || 0, topic: topics.get(m.q) || '' }))
    .filter(m => m.t >= 0 && m.t <= max).sort((a, b) => a.t - b.t);
  const marks = [];
  for (const m of qs) {
    const prev = marks[marks.length - 1];
    if (prev && prev.q === m.q && prev.part === m.part) continue;
    if (prev && m.t - prev.t < 2500) marks.pop();
    marks.push(m);
  }
  const ps = [].concat(...(chunks || []).map(c => c.pages || []))
    .map(p => ({ t: Math.round(p.t * 1000), page: p.page })).filter(p => p.t >= 0 && p.t <= max).sort((a, b) => a.t - b.t);
  // A question's page counts as a page on screen too, when nothing else says so.
  for (const m of marks) if (m.page && !ps.some(p => Math.abs(p.t - m.t) < 15000)) ps.push({ t: m.t, page: m.page });
  ps.sort((a, b) => a.t - b.t);
  const pages = [];
  for (const p of ps) if (!pages.length || pages[pages.length - 1].page !== p.page) pages.push(p);
  return { marks: marks.slice(0, 400), pages: pages.slice(0, 400) };
}
// Where the teacher was at the end of a part, for the next one.
export function lastPlace(chunk, prev) {
  const q = chunk && chunk.questions && chunk.questions.length ? chunk.questions[chunk.questions.length - 1] : null;
  const p = chunk && chunk.pages && chunk.pages.length ? chunk.pages[chunk.pages.length - 1] : null;
  return { q: q ? q.q : prev && prev.q || 0, part: q ? q.part : prev && prev.part || '', page: p ? p.page : q && q.page ? q.page : prev && prev.page || 0 };
}

/* ═════════ The words ═════════
   OpenAI speech to text, one piece of audio at a time (each under the 25 MB
   limit), shifted to the whole video's clock. */
export const AUDIO_PIECE_S = 20 * 60;
export function audioPieces(durationS) {
  const out = [];
  const d = Math.max(0, num(durationS, 0));
  for (let from = 0; from < d || !out.length; from += AUDIO_PIECE_S) { out.push({ from, length: Math.min(AUDIO_PIECE_S, Math.max(1, d - from)) }); if (from + AUDIO_PIECE_S >= d) break; }
  return out;
}
export function cleanTranscript(reply, offsetS) {
  const segs = reply && Array.isArray(reply.segments) ? reply.segments : [];
  const out = [];
  for (const s of segs) {
    const start = num(s && s.start, -1), end = num(s && s.end, start);
    const text = clip(s && s.text, 400);
    if (start < 0 || !text) continue;
    out.push({ start: start + offsetS, end: end + offsetS, text });
  }
  if (!out.length && reply && typeof reply.text === 'string' && reply.text.trim()) out.push({ start: offsetS, end: offsetS, text: clip(reply.text, 2000) });
  return out;
}

/* ═════════ What is saved ═════════ */
export function doneDoc({ lesson, wss, marks, pages, model, durationMs, frames, words, indexSize, summary }) {
  return {
    summary: summary || null,
    status: 'done', v: VERSION, kind: lesson.kind, wss: [...new Set(wss)].filter(id => WS_RE.test(id)).slice(0, 50),
    durationMs: Math.max(0, Math.round(num(durationMs, 0))), marks, pages, model: str(model).slice(0, 60),
    frames: Math.max(0, frames | 0), words: Math.max(0, words | 0), indexSize: Math.max(0, indexSize | 0),
    redo: false, error: ''
  };
}
// A short reason for the log and the admin, never the AI's or anyone's words.
export function errorCode(err) {
  const c = str(err && (err.code || err.name)).replace(/[^A-Za-z0-9_+:-]/g, '').slice(0, 40);
  return c || 'failed';
}

/* ═════════ 📝 The lesson summary (v2) ═════════
   Zhi Kai, 2026-12-10: "Also automatically summarise the lesson … The summary
   has timestamps; when clicked, they play the video of whatever I said at
   that time stamp, and they can easily go back to the summary."
   One Chung GPT call per video, on everything the teacher said (with times),
   the question marks already found and the worksheet's question index. Saved
   beside the marks as `summary: { overview, points: [{ t: ms, q, text }],
   takeaways: [text] }`. */
export const SUMMARY_POINTS_MAX = 24;
export const SUMMARY_TEXT_MAX = 320;
export const SUMMARY_CHARS_MAX = 140000;
// Speech in blocks of about 30 seconds: "[12:30] words…".
export function speechBlocks(words, blockS = 30) {
  const out = [];
  let cur = null;
  for (const w of words || []) {
    if (!cur || w.start - cur.start >= blockS) { cur = { start: w.start, text: [] }; out.push(cur); }
    cur.text.push(w.text);
  }
  let lines = out.map(b => '[' + clock(b.start) + '] ' + b.text.join(' ').replace(/\s+/g, ' ').trim());
  // A very long lesson: every block keeps its start, the words are cut evenly.
  let total = lines.reduce((n, l) => n + l.length + 1, 0);
  if (total > SUMMARY_CHARS_MAX) {
    const each = Math.max(60, Math.floor(SUMMARY_CHARS_MAX / Math.max(1, lines.length)) - 1);
    lines = lines.map(l => (l.length > each ? l.slice(0, each - 1) + '…' : l));
  }
  return lines;
}
export function summaryPrompt({ name, index, words, marks, durationS }) {
  const lines = [];
  lines.push('You are writing a revision summary of a recorded lesson from Polymath Learning Centre (Singapore), for the primary school students who were in it.');
  lines.push('Worksheet' + (name ? ' "' + clip(name, 80) + '"' : '') + '. Its questions, page by page:');
  lines.push(indexText(index));
  if (marks && marks.length) lines.push('When each worksheet question starts in the video: ' + marks.map(m => clock(m.t / 1000) + ' Q' + m.q + (m.part ? '(' + m.part + ')' : '')).join(', ') + '.');
  lines.push('');
  lines.push('Everything the teacher said' + (durationS ? ' (the video is ' + clock(durationS) + ' long)' : '') + ', as [time] words:');
  for (const l of speechBlocks(words)) lines.push(l);
  lines.push('');
  lines.push('Write the summary a student would use to revise:');
  lines.push('- "overview": 2 to 4 sentences on what the lesson covered.');
  lines.push('- "points": 6 to ' + SUMMARY_POINTS_MAX + ' points in the order they were taught. Each is one or two short sentences on a method, a key step, a rule, a common mistake or an answer the teacher explained, with "t" = the second in the video where the teacher starts saying it (take it from the [time] marks), and "q" = the worksheet question number it belongs to, or 0.');
  lines.push('- "takeaways": 2 to 5 short things to remember.');
  lines.push('Write in simple English for a 10 to 12 year old, in the teacher\'s own methods and words where you can. Only what was really said; leave out small talk, attendance and anything about a particular student.');
  lines.push('Reply with JSON only: {"overview":"…","points":[{"t":95,"q":1,"text":"…"}],"takeaways":["…"]}');
  return lines.join('\n');
}
export function cleanSummary(reply, durationS, index) {
  if (!reply || typeof reply !== 'object') return null;
  const known = new Set((index || []).map(r => r.q));
  const max = durationS > 0 ? durationS : MS_MAX / 1000;
  const points = [];
  for (const p of Array.isArray(reply.points) ? reply.points : []) {
    if (!p || typeof p !== 'object') continue;
    const t = secondsOf(p.t), text = clip(p.text, SUMMARY_TEXT_MAX);
    if (t < 0 || t > max || !text) continue;
    let q = Math.floor(num(p.q, 0));
    if (q < 1 || q > 999 || (known.size && !known.has(q))) q = 0;
    points.push({ t: Math.round(t * 1000), q, text });
  }
  points.sort((a, b) => a.t - b.t);
  const overview = clip(reply.overview, 700);
  const takeaways = (Array.isArray(reply.takeaways) ? reply.takeaways : []).map(x => clip(x, 200)).filter(Boolean).slice(0, 6);
  if (!points.length && !overview) return null;
  return { overview, points: points.slice(0, SUMMARY_POINTS_MAX), takeaways };
}
