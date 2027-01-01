/* =====================================================================
   CHUNGGPT TRAINER: the screen (v1.0.0). See index.html for what it is.
   Train:    one question at a time. ChungGPT answers, he edits, lessons are
             agreed; three made-up answers are marked before its marks show.
   Lessons:  everything it has learnt, to reword, switch off or remove.
   Score:    how often it gives his mark, on questions it never learnt from.
   ===================================================================== */
import { watchUser, signIn, signOut, call } from './trainer-services.js';

const $ = (sel, root = document) => root.querySelector(sel), view = $('#view');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => (Number.isInteger(v) ? String(v) : (Math.floor(v) || '') + '½');
const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>';
let me = null, round = null, old = null, draft = {}, making = null, thinking = null, turn = 0;

/* ---------------- small things ---------------- */
let sayTimer = 0;
function say(text, ms = 5000) { const el = $('#say'); el.textContent = text; el.hidden = !text; clearTimeout(sayTimer); if (text) sayTimer = setTimeout(() => { el.hidden = true; }, ms); }
const wait = (title) => { view.innerHTML = '<div class="card" aria-busy="true"><p class="soft">' + esc(title) + '</p><div class="waiting"><i></i><i></i><i></i></div></div>'; };
// What he has typed but not sent is kept on this device, for the step it belongs to.
const draftKey = () => 'chungTrainer.draft.' + round.id + '.' + round.stage;
function keep() { try { localStorage.setItem(draftKey(), JSON.stringify(draft)); } catch (_) { /* private window */ } }
function recall() { try { return JSON.parse(localStorage.getItem(draftKey()) || '{}') || {}; } catch (_) { return {}; } }
function forget() { try { Object.keys(localStorage).filter((k) => k.startsWith('chungTrainer.draft.')).forEach((k) => localStorage.removeItem(k)); } catch (_) { /* private window */ } }
/** Runs one step with its button busy; the screen stays as it was if it fails. */
async function step(button, busy, go) {
  stopMic(true);
  const all = [...view.querySelectorAll('button')].filter((b) => !b.disabled), was = button && button.innerHTML;
  all.forEach((b) => { b.disabled = true; });
  if (button) button.textContent = busy;
  try { await go(); } catch (e) {
    if (e.status === 401 || e.status === 403) { door(e.message); return; }
    say(e.message || 'Something went wrong. Please try again.', 9000);
    if (button && button.isConnected) button.innerHTML = was;
    all.forEach((b) => { b.disabled = false; });
    if (e.code === 'moved-on' || e.code === 'no-round') load();
  }
}

/* ---------------- the door ---------------- */
function door(message) {
  $('#top').hidden = true;
  view.innerHTML = `<div class="card door"><h1>ChungGPT trainer</h1><p class="soft">${esc(message || 'This page is private. Sign in with your own Google account.')}</p>
    <button class="btn main" type="button" id="google">${me ? 'Use another account' : 'Sign in with Google'}</button></div>`;
  $('#google').onclick = async () => { try { if (me) await signOut(); await signIn(); } catch (_) { say('The sign-in did not finish. Please try again.'); } };
}

/* ---------------- the microphone ---------------- */
const LONGEST = 180;
let rec = null;
const micButton = (field, label) => `<button class="btn mic" type="button" data-mic="${field}" aria-label="Speak: ${esc(label)}">${MIC}<span>Speak</span></button>`;
function stopMic(drop) { if (!rec) return; rec.drop = drop; clearInterval(rec.tick); try { rec.recorder.stop(); } catch (_) { /* already stopped */ } }
async function startMic(button) {
  if (rec) { if (rec.button === button) stopMic(false); return; }
  const field = $('#' + button.dataset.mic);
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch (_) { say('The microphone is not allowed here. Please allow it for this site in your browser.', 8000); return; }
  const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 96000 } : undefined), chunks = [], began = Date.now();
  const mine = rec = { recorder, button, drop: false };
  recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  recorder.onstop = async () => {
    const seconds = (Date.now() - began) / 1000;
    stream.getTracks().forEach((t) => t.stop()); rec = null;
    button.classList.remove('on'); $('span', button).textContent = mine.drop ? 'Speak' : 'Writing it down…';
    if (mine.drop || !button.isConnected) return;
    button.disabled = true;
    try {
      if (!chunks.length || seconds < 0.6) throw new Error('That was too short. Tap Speak, say it, then tap Stop.');
      const blob = new Blob(chunks, { type: recorder.mimeType || mime || 'audio/webm' });
      const audio = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(blob); });
      const out = await call('transcribe', { audio, mime: blob.type, seconds, topic: round ? round.part.topic : '' });
      replay(button, blob);
      if (out.choices.length) choose(field, out.choices); else if (out.text) put(field, out.text); else say('I did not catch any words. Please try again.');
    } catch (e) { say(e.message || 'That did not come through. Please try again.', 7000); }
    button.disabled = false; $('span', button).textContent = 'Speak';
  };
  recorder.start(1000);
  button.classList.add('on');
  const paint = () => { const left = LONGEST - Math.floor((Date.now() - began) / 1000); if (left <= 0) stopMic(false); else $('span', button).textContent = 'Stop (' + left + ' s left)'; };
  paint(); rec.tick = setInterval(paint, 500);
}
/** His words go in where the cursor stands, and nothing already there is lost. */
function put(field, text) {
  const v = field.value, i = Math.min(field.selectionEnd ?? v.length, v.length), a = v.slice(0, i), b = v.slice(i);
  const head = a + (a && !/\s$/.test(a) ? ' ' : '') + text;
  field.value = head + (b && !/^\s/.test(b) ? ' ' : '') + b;
  field.dispatchEvent(new Event('input', { bubbles: true })); field.focus(); field.setSelectionRange(head.length, head.length);
  if (round) { draft.heard = [...(draft.heard || []), text].slice(-20); keep(); }
  say('Written down. Please check the words before you save.', 4000);
}
/** The recording stays in this page only, until he leaves the step. */
function replay(button, blob) {
  const old = button.parentElement.querySelector('[data-replay]'), b = old || document.createElement('button');
  b.type = 'button'; b.className = 'btn quiet'; b.dataset.replay = '1'; b.textContent = 'Play it back';
  b.onclick = () => { const url = URL.createObjectURL(blob), a = new Audio(url); a.onended = () => URL.revokeObjectURL(url); a.play().catch(() => say('The recording could not be played here.')); };
  if (!old) button.after(b);
}
function choose(field, choices) {
  const box = document.createElement('div'); box.className = 'heard';
  box.innerHTML = '<p class="small soft">I heard two versions. Tap the closer one.</p>' + choices.map((c, i) => `<button class="btn" type="button" data-i="${i}">${esc(c.text)}</button>`).join('');
  const before = $('.heard', field.parentElement); if (before) before.remove();
  field.after(box);
  box.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const c = choices[b.dataset.i]; box.remove(); put(field, c.text); call('heard', { which: c.which }).catch(() => {}); };
}

/* ---------------- the question ---------------- */
function questionCard(part, extra = '') {
  const ask = part.shown.map((b) => b.t === 'text' && b.v === part.ask).lastIndexOf(true);
  return `<section class="card"><div class="row"><span class="chip">${esc(part.topic)}</span><span class="small soft">${count(part.marks, 'mark')}</span>${extra}</div><div class="question">` + part.shown.map((b, i) => {
    const lab = b.label ? '<b>' + esc(b.label) + '</b> ' : '';
    if (b.t === 'image') return `<figure>${lab}<img src="${esc(b.url)}" alt="${esc(b.caption || 'Picture for the question')}">${b.caption ? '<figcaption>' + esc(b.caption) + '</figcaption>' : ''}</figure>`;
    if (b.t === 'table') return `<div class="scroll">${lab}<table>${b.rows.map((r, y) => '<tr>' + r.c.map((c) => (y ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join('') + '</tr>').join('')}</table></div>`;
    return `<p class="pre${i === ask ? ' ask' : ''}">${lab}${esc(b.v)}</p>`;
  }).join('') + '</div></section>';
}
const keyBox = (text) => (text ? `<div class="key"><span class="small soft">Answer</span><p class="pre">${esc(text)}</p></div>` : '');
const SKIP = '<button class="btn quiet push" type="button" id="skip">Skip this question</button>';
const wireSkip = () => { const b = $('#skip'); b.onclick = () => step(b, 'Skipping…', async () => { await call('skip', { id: round.id }); forget(); round = null; await nextRound(); }); };
const marksRow = (max, label, chosen, i = 0) => `<div class="marks" role="group" aria-label="${esc(label)}">${Array.from({ length: max * 2 + 1 }, (_, n) => `<button type="button" data-s="${i}" data-v="${n / 2}" aria-pressed="${chosen === n / 2}">${num(n / 2)}</button>`).join('')}</div>`;
const both = (s, i, more = '') => `<div class="student"><p class="pre">${esc(s.text)}</p><div class="both" aria-label="Marks for answer ${i + 1}"><span>You <b>${num(s.his)}</b></span><span>ChungGPT <b>${num(s.ai)}</b></span>${s.sure ? '' : '<span class="chip warn">It was not sure</span>'}</div>${s.reason ? `<p class="small soft">ChungGPT's reason: ${esc(s.reason)}</p>` : ''}${more}</div>`;

const stages = {
  answer() {
    draft.text = draft.text ?? round.before; draft.why = draft.why ?? '';
    view.innerHTML = questionCard(round.part) + `<section class="card"><div><h2>ChungGPT's answer</h2><p class="soft">Change it to how you would write it. Type, or tap Speak.</p></div>
      <div class="field"><textarea id="text" rows="5" aria-label="The answer">${esc(draft.text)}</textarea><div class="row">${micButton('text', 'the answer')}<button class="btn quiet" type="button" id="clear">Clear and start mine</button><button class="btn quiet" type="button" id="reset" hidden>Bring back ChungGPT's answer</button></div></div>
      <div class="field"><label for="why">Why did you change it?</label><textarea id="why" rows="2" placeholder="It learns most from this. A few words are enough.">${esc(draft.why)}</textarea><div class="row">${micButton('why', 'why you changed it')}</div></div>
      <div class="row stack"><button class="btn main" type="button" id="save"></button>${SKIP}</div></section>`;
    const text = $('#text'), why = $('#why'), save = $('#save');
    const paint = () => { draft.text = text.value; draft.why = why.value; keep(); const same = text.value.trim() === round.before.trim(); save.textContent = same ? 'This answer is right' : 'Save my answer'; $('#reset').hidden = same; save.disabled = !text.value.trim(); };
    text.oninput = why.oninput = paint; paint();
    $('#reset').onclick = () => { text.value = round.before; paint(); };
    $('#clear').onclick = () => { text.value = ''; paint(); text.focus(); };
    save.onclick = () => step(save, 'ChungGPT is learning…', async () => show((await call('answer', { id: round.id, text: text.value, why: why.value, heard: draft.heard || [] })).round));
    wireSkip();
  },
  lesson: agree, lesson2: agree,
  mark() {
    const n = round.students.length, test = round.kind === 'test', id = round.id;
    if (!draft.marks || draft.marks.length !== n) draft.marks = round.students.map(() => null);
    view.innerHTML = questionCard(round.part, test ? '<span class="chip warn">Test question</span>' : '') + `<section class="card"><div><h2>Mark these three answers</h2><p class="soft">They are made up. ${test ? 'ChungGPT learns nothing from this question, so it shows how close it really is to you.' : 'ChungGPT marks them too, and you see its marks after yours.'}</p></div>${keyBox(round.key)}` +
      round.students.map((s, i) => `<div class="student"><p class="pre">${esc(s.text)}</p>${marksRow(round.part.marks, 'Your mark for answer ' + (i + 1), draft.marks[i], i)}</div>`).join('') +
      `<div class="row stack"><button class="btn main" type="button" id="send">Show ChungGPT's marks</button>${SKIP}</div></section>`;
    const send = $('#send'), paint = () => { send.disabled = draft.marks.some((m) => m === null); };
    paint();
    view.querySelectorAll('.marks button').forEach((b) => { b.onclick = () => { draft.marks[b.dataset.s] = Number(b.dataset.v); keep(); b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); paint(); }; });
    // It marks while he reads, so he rarely waits. The page is told only that it has finished.
    if (!thinking || thinking.id !== id) thinking = { id, done: call('think', { id }).catch(() => {}) };
    send.onclick = () => step(send, 'One moment…', async () => { await thinking.done; show((await call('marks', { id, marks: draft.marks })).round); });
    wireSkip();
  },
  compare() {
    const n = round.students.length, off = round.students.filter((s) => s.his !== s.ai).length;
    if (!draft.whys) draft.whys = round.students.map(() => '');
    view.innerHTML = questionCard(round.part) + `<section class="card"><div><h2>${off ? 'You differ on ' + off + ' of ' + n : 'The same marks on all ' + n}</h2><p class="soft">${off ? 'Say why for the ones that differ. Your mark is always the right one.' : 'Nothing to correct here.'}</p></div>${keyBox(round.key)}` +
      round.students.map((s, i) => both(s, i, s.his === s.ai ? '' : `<div class="field"><textarea id="why${i}" rows="2" aria-label="Why you gave answer ${i + 1} that mark" placeholder="Why ${num(s.his)}, and not ${num(s.ai)}?">${esc(draft.whys[i])}</textarea><div class="row">${micButton('why' + i, 'why you gave that mark')}</div></div>`)).join('') +
      `<div class="row stack"><button class="btn main" type="button" id="teach">${off ? 'Teach ChungGPT' : 'Finish'}</button></div></section>`;
    round.students.forEach((_, i) => { const t = $('#why' + i); if (t) t.oninput = () => { draft.whys[i] = t.value; keep(); }; });
    const b = $('#teach');
    b.onclick = () => step(b, off ? 'ChungGPT is learning…' : 'One moment…', async () => show((await call('why', { id: round.id, whys: draft.whys })).round));
  },
  done() {
    const same = round.students.filter((s) => s.his === s.ai).length, n = round.students.length, test = round.kind === 'test';
    forget();
    if (!making) making = call('prepare').catch(() => {}).finally(() => { making = null; });
    view.innerHTML = `<section class="card"><div><h1>${same === n ? 'The same marks as you' : 'The same mark on ' + same + ' of ' + n}</h1><p class="soft">${test ? 'That was a test question, so it counts towards the score and teaches nothing.' : 'Saved. The next answer uses what you taught it.'}</p></div>
      <div class="row stack"><button class="btn main" type="button" id="more">Next question</button><button class="btn quiet" type="button" id="stop">Stop for now</button></div></section>` +
      (test ? `<section class="card"><h2>How it marked them</h2>${keyBox(round.key)}${round.students.map((s, i) => both(s, i)).join('')}</section>` : '');
    $('#more').onclick = nextRound; $('#stop').onclick = () => { round = null; load(); };
  },
};
const kindRow = (kind) => `<div class="seg" role="group" aria-label="What it is for">${[['answer', 'Writing answers'], ['mark', 'Marking'], ['both', 'Both']].map(([k, name]) => `<button type="button" data-kind="${k}" aria-pressed="${k === kind}">${name}</button>`).join('')}</div>`;
/** What ChungGPT thinks it learnt: he keeps, rewords or drops each lesson. */
function agree() {
  const p = round.proposed, topic = round.part.topic;
  if (!draft.lessons || draft.lessons.length !== p.lessons.length) draft.lessons = p.lessons.map((l) => ({ i: l.i, keep: true, text: l.text, here: l.here, kind: l.kind }));
  view.innerHTML = `<section class="card"><div><h2>What ChungGPT learnt</h2><p class="soft">${esc(p.understood)}</p></div>` + p.lessons.map((l, i) => `<div class="lesson" data-l="${i}"><textarea rows="2" aria-label="Lesson ${i + 1}">${esc(draft.lessons[i].text)}</textarea>${l.old ? `<p class="small soft">Replaces: ${esc(l.old)}</p>` : ''}
      <div class="row"><div class="seg" role="group" aria-label="Keep or drop"><button type="button" data-keep="1">Keep</button><button type="button" data-keep="">Drop</button></div><div class="seg" role="group" aria-label="Where it applies"><button type="button" data-here="">Every topic</button><button type="button" data-here="1">Only ${esc(topic)}</button></div>${kindRow(draft.lessons[i].kind || l.kind)}</div></div>`).join('') +
    '<div class="row stack"><button class="btn main" type="button" id="agree">Continue</button></div></section>';
  const paint = () => { keep(); view.querySelectorAll('[data-l]').forEach((el) => {
    const d = draft.lessons[el.dataset.l]; el.classList.toggle('off', !d.keep);
    el.querySelectorAll('[data-keep]').forEach((b) => b.setAttribute('aria-pressed', String(!!b.dataset.keep === d.keep)));
    el.querySelectorAll('[data-here]').forEach((b) => b.setAttribute('aria-pressed', String(!!b.dataset.here === d.here)));
    el.querySelectorAll('[data-kind]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === d.kind)));
  }); };
  view.querySelectorAll('[data-l]').forEach((el) => {
    const d = draft.lessons[el.dataset.l];
    $('textarea', el).oninput = (e) => { d.text = e.target.value; keep(); };
    el.querySelectorAll('.seg button').forEach((b) => { b.onclick = () => { if ('keep' in b.dataset) d.keep = !!b.dataset.keep; else if ('kind' in b.dataset) d.kind = b.dataset.kind; else d.here = !!b.dataset.here; paint(); }; });
  });
  paint();
  const b = $('#agree'); b.onclick = () => step(b, 'Saving…', async () => show((await call('lesson', { id: round.id, lessons: draft.lessons })).round));
}
function show(r) {
  stopMic(true); say('');
  round = r; draft = recall();
  stages[r.stage] ? stages[r.stage]() : load();
  window.scrollTo(0, 0);
}
async function nextRound() {
  const mine = ++turn;
  wait(making ? 'ChungGPT is finishing the next question…' : 'ChungGPT is answering a question from CER…');
  try { if (making) await making; const r = await call('next'); if (mine === turn) show(r.round); } catch (e) {
    if (mine !== turn) return;
    if (e.status === 401 || e.status === 403) { door(e.message); return; }
    await load(); say(e.message, 9000);
  }
}

/* ---------------- Train: the front page ---------------- */
function broken(e, again) {
  if (e.status === 401 || e.status === 403) { door(e.message); return; }
  view.innerHTML = `<div class="card"><p>${esc(e.message)}</p><div><button class="btn" type="button" id="again">Try again</button></div></div>`; $('#again').onclick = again;
}
async function load() {
  const mine = ++turn;
  let s;
  wait('Opening…');
  try { s = await call('state'); } catch (e) { if (mine === turn) broken(e, load); return; }
  if (mine !== turn) return;
  $('#top').hidden = false;
  view.innerHTML = `<section class="card"><div><h1>${s.marked ? 'Train ChungGPT' : 'Teach ChungGPT to mark like you'}</h1><p class="soft">${s.open ? 'You have a question half done.' : 'It answers a CER question. You correct it, then you both mark three made-up answers.'}</p></div>
      <div class="row stack"><button class="btn main" type="button" id="go">${s.open ? 'Carry on' : s.marked ? 'Next question' : 'Start'}</button>${s.due ? `<button class="btn" type="button" id="old">Mark ${count(s.due, 'older answer')} again</button>` : ''}</div></section>
    <section class="tiles"><div class="tile"><b>${s.score.n ? s.score.same + '%' : 'None yet'}</b><span>${s.score.n ? 'same mark as you, last ' + s.score.n + ' answers' : 'marks to compare'}</span></div><div class="tile"><b>${s.marked}</b><span>answers marked</span></div><div class="tile"><b>${s.lessons}</b><span>lessons learnt</span></div><div class="tile"><b>US$${s.spend.month.toFixed(2)}</b><span>used this month, limit US$${s.spend.limit}</span></div></section>`;
  $('#go').onclick = () => { if (s.open) show(s.open); else nextRound(); };
  if (s.due) $('#old').onclick = (e) => step(e.currentTarget, 'Opening…', async () => { old = await call('old'); showOld(); });
}
function showOld() {
  if (!old.old) { load().then(() => say('All done. The Score page now compares ChungGPT with you.')); return; }
  const o = old.old;
  view.innerHTML = questionCard(o.part) + `<section class="card"><div><h2>Mark this one again</h2><p class="soft">You marked it over two weeks ago. ${old.left > 1 ? count(old.left, 'answer') + ' left.' : 'The last one.'}</p></div>${keyBox(o.key)}<div class="student"><p class="pre">${esc(o.text)}</p>${marksRow(o.part.marks, 'Your mark')}</div><div class="row"><button class="btn quiet" type="button" id="enough">Stop for now</button></div></section>`;
  view.querySelectorAll('.marks button').forEach((b) => { b.onclick = () => step(null, '', async () => { old = await call('again', { id: o.id, mark: Number(b.dataset.v) }); showOld(); }); });
  $('#enough').onclick = load;
  window.scrollTo(0, 0);
}

/* ---------------- Lessons ---------------- */
let newKind = 'both';
async function lessonsTab() {
  const mine = ++turn; wait('Opening the lessons…');
  let list, words;
  try { const [a, b] = await Promise.all([call('lessons'), call('state')]); list = a.lessons; words = b.words; } catch (e) { if (mine === turn) broken(e, lessonsTab); return; }
  if (mine !== turn) return;
  const paint = () => {
    view.innerHTML = `<section class="card"><div><h1>What it has learnt</h1><p class="soft">${list.length ? 'ChungGPT follows these, here and in your apps.' : 'Nothing yet. Lessons appear here as you correct it.'}</p></div>
        <div class="field"><textarea id="newLesson" rows="2" aria-label="A rule of your own" placeholder="Add a rule of your own"></textarea><div id="newKind">${kindRow(newKind)}</div><div class="row">${micButton('newLesson', 'a rule of your own')}<button class="btn" type="button" id="add">Add it</button></div></div></section>` +
      (list.length ? '<section class="card">' + list.map((l) => `<div class="lesson${l.on ? '' : ' off'}" data-id="${esc(l.id)}"><div class="row"><span class="small soft">${esc(l.topic || 'Every topic')}</span></div><textarea rows="2" aria-label="Lesson">${esc(l.text)}</textarea><div class="row">${kindRow(l.kind)}<div class="seg" role="group" aria-label="On or off"><button type="button" data-on="1" aria-pressed="${l.on}">On</button><button type="button" data-on="" aria-pressed="${!l.on}">Off</button></div><button class="btn" type="button" data-save hidden>Save</button><button class="btn quiet push" type="button" data-remove>Remove</button></div></div>`).join('') + '</section>' : '') +
      `<section class="card"><div><h2>Words for the microphone</h2><p class="soft">Names and science words it should listen for, one on each line.</p></div><div class="field"><textarea id="words" rows="4" aria-label="Words for the microphone" placeholder="photosynthesis">${esc(words.join('\n'))}</textarea><div><button class="btn" type="button" id="saveWords">Save words</button></div></div></section>
      <section class="card"><div><h2>Your own copy</h2><p class="soft">All your lessons and marks in one file. The nightly backup email leaves them out, because it also goes to the centre's shared inbox.</p></div><div><button class="btn" type="button" id="copy">Download a copy</button></div></section>`;
    view.querySelectorAll('#newKind button').forEach((b) => { b.onclick = () => { newKind = b.dataset.kind; view.querySelectorAll('#newKind button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }; });
    $('#add').onclick = (e) => { const t = $('#newLesson').value.trim(); if (t) step(e.currentTarget, 'Adding…', async () => { list = (await call('addLesson', { text: t, kind: newKind })).lessons; paint(); }); };
    $('#saveWords').onclick = (e) => step(e.currentTarget, 'Saving…', async () => { words = (await call('words', { words: $('#words').value.split('\n') })).words; paint(); say('Saved.'); });
    $('#copy').onclick = (e) => step(e.currentTarget, 'Preparing…', async () => {
      const { copy } = await call('copy'), a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(copy, null, 1)], { type: 'application/json' })); a.download = 'chunggpt-trainer.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000); paint();
    });
    view.querySelectorAll('[data-id]').forEach((el) => {
      const id = el.dataset.id, t = $('textarea', el), was = t.value, save = $('[data-save]', el), gone = $('[data-remove]', el);
      const send = (b, busy, more) => step(b, busy, async () => { list = (await call('setLesson', { id, ...more })).lessons; paint(); });
      t.oninput = () => { save.hidden = t.value.trim() === was || !t.value.trim(); }; save.onclick = () => send(save, 'Saving…', { text: t.value });
      el.querySelectorAll('[data-kind]').forEach((b) => { b.onclick = () => send(null, '', { kind: b.dataset.kind }); });
      el.querySelectorAll('[data-on]').forEach((b) => { b.onclick = () => send(null, '', { on: !!b.dataset.on }); });
      gone.onclick = () => {
        if (gone.dataset.sure) { send(gone, 'Removing…', { remove: true }); return; }
        gone.dataset.sure = '1'; gone.textContent = 'Tap again to remove';
        setTimeout(() => { if (gone.isConnected && !gone.disabled) { delete gone.dataset.sure; gone.textContent = 'Remove'; } }, 4000);
      };
    });
  };
  paint();
}

/* ---------------- Score ---------------- */
const meter = (label, t, calm) => `<div class="meter${calm ? ' calm' : ''}"><span>${esc(label)}</span><div class="track"><i style="width:${t.n ? t.same : 0}%"></i></div><b>${t.n ? t.same + '%' : 'None'}</b></div>`;
/** Where his apps use what he taught: one switch an app, one a topic. */
function appsCard(a) {
  const two = (on, data, label) => `<div class="seg" role="group" aria-label="${esc(label)}"><button type="button" ${data} data-to="1" aria-pressed="${on}">On</button><button type="button" ${data} data-to="" aria-pressed="${!on}">Off</button></div>`;
  const state = (t) => (t.off ? 'You switched it off' : t.why === 'closer' ? 'Used for marking: ' + t.taught + '% away from your marks, ' + t.plain + '% without your teaching' : t.why === 'early' ? 'Marking not yet: ' + t.n + ' of ' + a.need + ' test answers' : t.why === 'same' ? 'Marking not yet: no closer to you than before' : 'Nothing taught yet');
  const used = a.topics.filter((t) => t.why !== 'nothing' || t.off);
  return `<section class="card" id="apps"><div><h2>In your apps</h2><p class="soft">Model answers and live help use ${a.writing ? 'your ' + count(a.writing, 'writing lesson') : 'a writing lesson as soon as you keep it'}. Marking uses what you taught one topic at a time, once the test shows it marks closer to you.</p></div>
      ${a.apps.map((x) => `<div class="row"><span>${esc(x.name)}</span><span class="push">${two(x.on, 'data-app="' + esc(x.id) + '"', x.name)}</span></div>`).join('')}
      ${used.length ? `<h3>Topics</h3>${used.map((t) => `<div class="row"><span><b>${esc(t.topic)}</b><br><span class="small soft">${state(t)}</span></span><span class="push">${two(!t.off, 'data-topic="' + esc(t.topic) + '"', t.topic)}</span></div>`).join('')}` : ''}</section>`;
}
function wireApps() {
  view.querySelectorAll('#apps [data-to]').forEach((b) => { b.onclick = () => { const off = $('#test').disabled; return step(null, '', async () => {
    const out = await call('setUse', { ...(b.dataset.app ? { app: b.dataset.app } : { topic: b.dataset.topic }), on: !!b.dataset.to });
    $('#apps').outerHTML = appsCard(out.apps); wireApps(); view.querySelectorAll('button').forEach((x) => { x.disabled = x.id === 'test' && off; });
    say('Saved. The apps follow within a minute or two.');
  }); }; });
}
async function scoreTab() {
  const mine = ++turn; wait('Adding up the marks…');
  let s, apps;
  try { const [x, y] = await Promise.all([call('scores'), call('apps').catch(() => ({ apps: null }))]); s = x.scores; apps = y.apps; } catch (e) { if (mine === turn) broken(e, scoreTab); return; }
  if (mine !== turn) return;
  const n = s.exam, last = s.tests[s.tests.length - 1];
  view.innerHTML = `<section class="card"><div><h1>${s.ready.ok ? 'It marks as steadily as you do' : 'Can it mark for you yet?'}</h1><p class="soft">${esc(s.ready.why)}</p></div>
      <h3>How often it gives your exact mark on test questions</h3>
      ${meter('ChungGPT, nothing taught', s.plain, true)}${meter('ChungGPT, taught by you', s.now)}${meter('You, marking twice', s.you, true)}
      <p class="small soft">${n ? count(n, 'test answer') + ' so far.' + (s.now.n ? ' It gives more than you on ' + s.now.kind + '% and less on ' + s.now.strict + '%.' : '') : 'One question in four is a test question. ChungGPT never learns from those.'}${last ? ' Last tested with ' + count(last.lessons, 'lesson') + '.' : ''}</p>
      ${s.other ? `<p class="small soft">ChungGPT changed to another AI model after ${count(s.other, 'answer')}. It still learns from your marks on those, but they are not counted here.${s.now.n ? '' : ' Test it again to see the score of the new one.'}</p>` : ''}
      <div class="row"><button class="btn" type="button" id="test"${n ? '' : ' disabled'}>Test it again with all it knows now</button></div></section>` +
    (s.line.length ? `<section class="card"><div><h2>In the order you marked them</h2><p class="soft">How often it gave your exact mark, in groups of answers.</p></div><div class="cols">${s.line.map((p) => `<div tabindex="0" role="img" aria-label="Up to answer ${p.to}: ${p.same}%"><span>Up to answer ${p.to}: ${p.same}%</span><i style="height:${p.same}%"></i></div>`).join('')}</div>
      <details><summary>See the numbers</summary><div class="scroll"><table><tr><th>Up to answer</th><th>Same mark</th><th>It gave more</th><th>It gave less</th></tr>${s.line.map((p) => `<tr><td>${p.to}</td><td>${p.same}%</td><td>${p.kind}%</td><td>${p.strict}%</td></tr>`).join('')}</table></div></details></section>` : '') +
    (s.topics.length ? `<section class="card"><h2>By topic</h2><div class="scroll"><table><tr><th>Topic</th><th>Answers</th><th>Same mark</th></tr>${s.topics.map((t) => `<tr><td>${esc(t.topic)}</td><td>${t.n}</td><td>${t.same}%</td></tr>`).join('')}</table></div></section>` : '') + (apps ? appsCard(apps) : '');
  wireApps();
  const b = $('#test');
  b.onclick = () => step(b, 'Testing…', async () => {
    let t = (await call('test')).test;
    while (!t.done && mine === turn) { b.textContent = 'Testing: ' + t.marked + ' of ' + t.of; t = (await call('test', { id: t.id })).test; }
    if (mine === turn) scoreTab();
  });
}

/* ---------------- start ---------------- */
function go(name) {
  stopMic(true); say('');
  document.querySelectorAll('nav button').forEach((b) => { if (b.dataset.tab === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  if (name === 'lessons') lessonsTab(); else if (name === 'score') scoreTab(); else { round = null; load(); }
}
document.querySelectorAll('nav button').forEach((b) => { b.onclick = () => go(b.dataset.tab); });
view.addEventListener('click', (e) => { const b = e.target.closest('[data-mic]'); if (b) startMic(b); });
watchUser((user) => { me = user; if (user) go('train'); else door(); });
