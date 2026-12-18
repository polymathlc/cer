// Science topic worksheets: notes (with the concept app's QR code and two screenshots), keyword recall and open-ended
// questions from the CER bank, then an answer key. One A4 PDF (and its HTML) per topic.
//
//   node tools/science-worksheet-build.mjs --level p5 --out /path/to/out [--oeq /path/to/oeq-dir] [--only slug,slug]
//     [--font-css poppins.css] [--topic-order slug,slug,...]
//
// Inputs, per topic (concepts/<level>/<slug>/):
//   notes.json   notes, keywords, recall sentences, shot captions (written with the app, so they agree with it)
//   the app      screenshotted live: the cards marked data-shot="1" and "2", at 900px, scale 2
// and, if --oeq is given, <oeq>/<slug>.json: the open-ended questions chosen from the CER bank:
//   { "questions": [ { "id", "qno", "source", "marks", "blocks": [ CER bank blocks… ] } ] }
// Bank questions are NEVER committed to this repository (the bank is private, PSLE papers are sold): keep the
// oeq folder and the PDFs outside the repo.
//
// Needs Playwright (PLAYWRIGHT_MODULE=…/index.mjs, CHROMIUM=…/chrome optional) and the `qrcode` package
// (QRCODE_MODULE=…/qrcode/lib/index.js optional).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
const LEVEL = String(args.level || 'p5').toLowerCase();
const OUT = path.resolve(String(args.out || 'worksheets-out'));
const OEQ_DIR = args.oeq ? path.resolve(String(args.oeq)) : '';
const ONLY = args.only ? String(args.only).split(',') : null;
const SITE = 'https://polymathlc.com.sg';

const pw = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const require = createRequire(import.meta.url);
const QRCode = require(process.env.QRCODE_MODULE || 'qrcode');

// Teaching order comes from the concepts list page (CONCEPT_APPS), so the worksheet numbers match it.
function topicOrder() {
  if (args['topic-order']) return String(args['topic-order']).split(',');
  const list = fs.readFileSync(path.join(ROOT, 'concepts', 'index.html'), 'utf8');
  const block = list.split(`${LEVEL.toUpperCase()}: [`)[1] || '';
  return [...block.split(']')[0].matchAll(/slug: '([^']+)'/g)].map(m => m[1]);
}
const ORDER = topicOrder();
const LOGO = 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, 'assets/branding/polymath-learning-centre.png')).toString('base64');
const FONT_CSS = args['font-css'] ? fs.readFileSync(String(args['font-css']), 'utf8') : '';

// ── small helpers ───────────────────────────────────────────────────────────
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const LEVEL_NAME = { p4: 'Primary 4', p5: 'Primary 5', p6: 'Primary 6' }[LEVEL] || LEVEL.toUpperCase();
// A stable shuffle (same sheet every build).
function seeded(seed) { let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; }
function shuffle(list, seed) { const r = seeded(seed); const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ── bank question → printed question + its key ──────────────────────────────
// Only what prints on a P5 open-ended question: text, pictures, tables, MCQ statements, and answer space. Model
// answers / explanations go to the key, never onto the question page.
const ANSWER_TYPES = new Set(['plainanswer', 'answer', 'answerLine', 'workingSpace', 'openLines', 'answerKey']);
// Plain bank text can carry typed entities ("&nbsp;" pasted from the editor);
// read them as characters before escaping, or the sheet prints "&nbsp;".
function decodeEntities(t) {
  return String(t).replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
}
function cleanHtml(html) {
  let s = String(html || '');
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
  s = s.replace(/\son\w+="[^"]*"/gi, '').replace(/\son\w+='[^']*'/gi, '');
  s = s.replace(/\[\[(.+?)\]\]/g, '$1');
  // Plain text with newlines → paragraphs.
  if (!/<[a-z][\s\S]*>/i.test(s)) s = decodeEntities(s).split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  return s;
}
// Plain words of a block (tags and entities out), for reading typed labels/marks.
function plainOf(html) { return decodeEntities(String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').trim(); }
// A label typed at the START of a block's wording: "(a)", "(b)(ii)", "(i)", "b)".
function typedLabelOf(html) {
  const t = plainOf(html).replace(/^\[\s*\d+\s*\]\s*/, '');
  let m = /^\(?([a-h])\)\s*(?:\(([ivx]{1,4})\))?/.exec(t);
  if (m && (t[0] === '(' || /^[a-h]\)\s/.test(t))) return { letter: m[1], roman: m[2] || '' };
  m = /^\(([ivx]{1,4})\)/.exec(t);
  if (m) return { letter: '', roman: m[1] };
  return { letter: '', roman: '' };
}
// "b) Explain …" typed without its opening bracket prints as "(b) Explain …".
function fixTypedLabel(html) { return String(html).replace(/^(\s*(?:<p>)?\s*)([a-h])\)(\s)/, '$1($2)$3'); }
// Marks of a question: the record's own, else the parts' block.marks, else a
// "[n]" typed into the wording. 0 = not known (no marks printed).
function questionMarks(q) {
  if (Number(q.marks) > 0) return Number(q.marks);
  let sum = 0;
  for (const b of (q.blocks || [])) {
    if (!b || !['text', 'part', 'fillblank'].includes(b.type)) continue;
    if (Number(b.marks) > 0) { sum += Number(b.marks); continue; }
    // A fill-in answer "[[1]]" is not a typed mark.
    const m = /\[\s*(\d{1,2})\s*\]/.exec(plainOf(b.content || b.text || '').replace(/\[\[[\s\S]*?\]\]/g, ''));
    if (m) sum += Number(m[1]);
  }
  return sum;
}
function partOf(b) {
  const p = String(b.part || '').trim();
  const sp = String(b.subPart || '').trim();
  if (!p || p === '-' ) return '';
  return `(${p.replace(/[()]/g, '')})${sp ? `(${sp.replace(/[()]/g, '')})` : ''}`;
}
function linesHtml(n) { return `<div class="lines">${'<div class="line"></div>'.repeat(Math.max(1, Math.min(12, n)))}</div>`; }
function linesFor(text) {
  const words = String(text || '').replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2, Math.min(5, Math.ceil(words / 13) + 1));
}
function tableHtml(b) {
  const data = Array.isArray(b.data) ? b.data : [];
  const merges = Array.isArray(b.merges) ? b.merges : [];
  const covered = new Set(); const spans = {};
  for (const m of merges) {
    const r = m.r ?? m.row ?? m.r1, c = m.c ?? m.col ?? m.c1;
    const rs = m.rs ?? m.rowspan ?? ((m.r2 ?? r) - r + 1), cs = m.cs ?? m.colspan ?? ((m.c2 ?? c) - c + 1);
    if (r == null || c == null) continue;
    spans[`${r},${c}`] = { rs: Math.max(1, rs || 1), cs: Math.max(1, cs || 1) };
    for (let i = r; i < r + (rs || 1); i++) for (let j = c; j < c + (cs || 1); j++) if (i !== r || j !== c) covered.add(`${i},${j}`);
  }
  const rows = data.map((row, r) => '<tr>' + (row || []).map((cell, c) => {
    if (covered.has(`${r},${c}`)) return '';
    const sp = spans[`${r},${c}`];
    const attr = sp ? `${sp.rs > 1 ? ` rowspan="${sp.rs}"` : ''}${sp.cs > 1 ? ` colspan="${sp.cs}"` : ''}` : '';
    const v = typeof cell === 'object' && cell ? (cell.html ?? cell.text ?? '') : cell;
    return `<td${attr}>${cleanHtml(v)}</td>`;
  }).join('') + '</tr>').join('');
  return `<table class="qtable">${rows}</table>`;
}
function renderQuestion(q, n) {
  const blocks = Array.isArray(q.blocks) ? q.blocks : [];
  const out = []; const key = [];
  let lastPart = '';
  const label = (b) => { const p = partOf(b); if (p && p !== lastPart) { lastPart = p; return p; } return ''; };
  // The part the answer key files the next answer under. It follows the
  // block's part / subPart FIELDS first and, where the bank only TYPED the
  // label into the wording ("(a) …", "(b)(i) …", "(ii) …", "b) …"), the typed
  // label — the same idea as app.js `_qTypedSubParts` / `_qImpliedFirstPart`,
  // so (c)(i) and (c)(ii) never print as two "(c)" rows.
  let keyLetter = '', keyRoman = '';
  const noteLabel = (b) => {
    const fl = String(b.part || '').replace(/[()]/g, '').trim();
    const fr = String(b.subPart || '').replace(/[()]/g, '').trim();
    const typed = typedLabelOf(b.content || b.text || '');
    if (fl && fl !== '-') {
      if (fl !== keyLetter) { keyLetter = fl; keyRoman = ''; }
      keyRoman = fr || (typed.letter && typed.letter !== fl ? '' : typed.roman) || keyRoman;
    } else if (typed.letter || typed.roman) {
      if (typed.letter && typed.letter !== keyLetter) { keyLetter = typed.letter; keyRoman = ''; }
      if (typed.roman) keyRoman = typed.roman;
    }
  };
  const keyPart = () => keyLetter ? `(${keyLetter})${keyRoman ? `(${keyRoman})` : ''}` : (keyRoman ? `(${keyRoman})` : '');
  for (const b of blocks) {
    if (!b || !b.type) continue;
    const t = b.type;
    if (t === 'widget' || t === 'video' || t === 'pageBreak' || t === 'objectivesBox' || t === 'commonMistake' || t === 'studentAnswer') continue;
    if (t === 'explanation') { if (b.content) key.push({ part: keyPart(), kind: 'expl', html: cleanHtml(b.content) }); continue; }
    if (ANSWER_TYPES.has(t)) {
      if (b.part || b.subPart) noteLabel(b);
      const p = keyPart();
      let ans = '';
      if (t === 'plainanswer') ans = b.content;
      else if (t === 'answer') ans = [b.claim, b.evidence, b.reasoning].filter(Boolean).join(' ');
      else if (t === 'answerLine') ans = b.answer;
      else if (t === 'workingSpace') ans = b.answerKey;
      else if (t === 'answerKey') ans = b.text;
      // A drawing box keyed by its answer screenshot (annotation answers) shows the picture in the key.
      const ansImg = t === 'workingSpace' ? String(b.answerImg || '').trim() : '';
      if (ans || ansImg) key.push({ part: p, kind: 'ans', html: (ans ? cleanHtml(ans) : '') + (ansImg ? `<div class="keyimg"><img src="${esc(ansImg)}" alt="model answer"></div>` : '') });
      if (t === 'answerLine') out.push(`<div class="ansline">${esc(b.label || 'Ans:')} <span></span></div>`);
      else if (t === 'workingSpace') out.push(`<div class="workbox" style="height:${Math.max(3, Math.min(14, b.lines || 6)) * 9}mm"></div>`);
      else if (t === 'openLines') out.push(linesHtml(b.lines || 4));
      else if (t !== 'answerKey') out.push(linesHtml(linesFor(ans)));
      continue;
    }
    if (t === 'text' || t === 'part' || t === 'fillblank' || t === 'image' || t === 'table' || t === 'mcq') noteLabel(b);
    const lab = label(b);
    const pre = lab ? `<span class="plabel">${esc(lab)}</span>` : '';
    const subCls = lab && lab.length > 3 ? ' sublabel' : '';
    // A part's marks live on its text block (block.marks, as 📏 Read marks
    // writes them); they print at the right, like "[2]" on a CER paper.
    const typedMarks = /\[\s*\d{1,2}\s*\]/.test(plainOf(b.content || b.text || ''));
    const bm = Number(b.marks) > 0 && !typedMarks ? `<span class="bmarks">[${Number(b.marks)}]</span>` : '';
    if (t === 'text' || t === 'part') out.push(`<div class="qtext${lab ? ' haslabel' + subCls : ''}">${pre}${fixTypedLabel(cleanHtml(b.content || b.text || ''))}${bm}</div>`);
    else if (t === 'fillblank' && /\[\[/.test(String(b.text || b.content || ''))) {
      // "[[Carbon]] [[Dioxide]]" is one answer: one blank, not two.
      const fb = String(b.text || b.content || '').replace(/\]\]\s*\[\[/g, ' ');
      const filled = fb.replace(/\[\[(.+?)\]\]/g, '<b>$1</b>');
      key.push({ part: keyPart(), kind: 'ans', html: cleanHtml(filled) });
      out.push(`<div class="qtext${lab ? ' haslabel' : ''}">${pre}${cleanHtml(fb.replace(/\[\[(.+?)\]\]/g, '__________'))}</div>`);
    }
    else if (t === 'fillblank') out.push(`<div class="qtext${lab ? ' haslabel' : ''}">${pre}${cleanHtml(String(b.text || '').replace(/\[\[(.+?)\]\]/g, '________'))}</div>`);
    else if (t === 'image' && b.url) {
      // Same sizing rule as the CER print (app.js imgSizeStyle): a chosen
      // `scale` is a share of the column (20–100%); Auto is capped at 70% and
      // never stretched. `printImg` picks the height cap like the app's classes.
      const sc = Number(b.scale);
      const style = sc > 0
        ? `width:${Math.round(Math.max(0.2, Math.min(1, sc)) * 100)}%;height:auto;max-width:100%`
        : 'height:auto;max-width:70%';
      const cap = { sm: ' img-sm', lg: ' img-lg', full: ' img-full' }[String(b.printImg || 'auto')] || '';
      const cap2 = b.caption ? `<figcaption>${cleanHtml(b.caption)}</figcaption>` : '';
      out.push(`<figure class="qimg${cap}">${pre}<img src="${esc(b.url)}" style="${style}" alt="">${cap2}</figure>`);
      // A picture students draw / tick / label on carries its own key: the
      // answer screenshot (answerImg) and/or the words (answerKey). Both go to
      // the answer key page, never onto the question page.
      const aImg = String(b.answerImg || '').trim();
      const aTxt = String(b.answerKey || '').trim();
      if (aImg || aTxt) key.push({ part: partOf(b) || lastPart, kind: 'ans', html: (aTxt ? cleanHtml(aTxt) : '') + (aImg ? `<div class="keyimg"><img src="${esc(aImg)}" alt="model answer"></div>` : '') });
    } else if (t === 'table') out.push(`<div class="qtablewrap">${pre}${tableHtml(b)}</div>`);
    else if (t === 'mcq' && Array.isArray(b.options)) {
      out.push(`<ol class="mcq">${b.options.map(o => `<li>${cleanHtml(o.text)}</li>`).join('')}</ol>`);
      const right = b.options.findIndex(o => o.id === b.correctId);
      if (right >= 0) key.push({ part: partOf(b) || lastPart, kind: 'ans', html: `(${right + 1})` });
    }
  }
  const marks = questionMarks(q);
  return {
    html: `<article class="oeq" data-qid="${esc(q.id || '')}">
      <div class="oeq-head"><span class="qnum">${n}</span>${q.source ? `<span class="qsrc">${esc(q.source)}</span>` : ''}${marks ? `<span class="qmarks">[${marks} mark${marks === 1 ? '' : 's'}]</span>` : ''}</div>
      <div class="oeq-body">${out.join('\n')}</div></article>`,
    key
  };
}

// ── one worksheet ───────────────────────────────────────────────────────────
const CSS = `
@page { size: A4; margin: 14mm 14mm 18mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: 'Poppins', 'Century Gothic', CenturyGothic, AppleGothic, sans-serif; color: #1f2a37; font-size: 10.6pt; line-height: 1.5; }
b { font-weight: 600; color: #0f2f6b; }
.top { display: flex; align-items: center; gap: 14px; padding: 0 0 10px; border-bottom: 2px solid #e3e8ef; }
.top img { height: 44px; }
.top .who { flex: 1; }
.top .who .kicker { font-size: 8.5pt; letter-spacing: .12em; text-transform: uppercase; color: #5b6777; font-weight: 600; }
.top .who h1 { margin: 2px 0 0; font-size: 19pt; line-height: 1.2; font-weight: 700; color: #12233f; }
.top .badge { text-align: right; font-size: 8.5pt; color: #5b6777; }
.top .badge strong { display: block; font-size: 12pt; color: #2563eb; }
.tagline { margin: 10px 0 0; color: #45526a; font-style: italic; }
.idrow { display: flex; gap: 16px; margin: 12px 0 4px; font-size: 9.5pt; color: #45526a; }
.idrow span { flex: 1; border-bottom: 1px solid #9aa6b8; padding-bottom: 2px; }
.idrow span.short { flex: 0 0 26%; }
h2.sec { display: flex; align-items: center; gap: 10px; margin: 18px 0 10px; font-size: 13.5pt; color: #12233f; break-after: avoid; }
h2.sec .tag { background: #2563eb; color: #fff; border-radius: 6px; padding: 1px 9px; font-size: 10pt; }
h2.sec small { font-weight: 400; color: #5b6777; font-size: 9pt; margin-left: auto; }
.applink { display: flex; gap: 14px; align-items: center; border: 1.5px solid #c9d8f5; background: #f3f7ff; border-radius: 12px; padding: 10px 14px; break-inside: avoid; margin: 0 0 12px; }
.applink img { width: 30mm; height: 30mm; flex: none; }
.applink .t { font-weight: 700; font-size: 11.5pt; color: #12233f; }
.applink .u { font-family: 'Poppins', monospace; font-size: 9pt; color: #2563eb; word-break: break-all; margin-top: 2px; }
.applink ul { margin: 6px 0 0; padding-left: 16px; font-size: 9pt; color: #45526a; }
.notes-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 0 9px; align-items: start; }
.note { break-inside: avoid; border: 1px solid #e3e8ef; border-radius: 10px; padding: 8px 12px 6px; margin: 0 0 9px; }
.note h3 { margin: 0 0 4px; font-size: 11pt; color: #12233f; }
.note h3 .n { color: #2563eb; margin-right: 6px; }
.note ul { margin: 0; padding-left: 17px; }
.note li { margin: 0 0 3px; }
.note .try { margin-top: 4px; font-size: 8.6pt; color: #5b6777; }
.note .try::before { content: '▶ In the app: '; color: #2563eb; font-weight: 600; }
figure.shot { break-inside: avoid; margin: 4px 0 12px; text-align: center; }
figure.shot img { max-width: 100%; max-height: 74mm; object-fit: contain; border: 1px solid #e3e8ef; border-radius: 10px; }
figure.shot figcaption { font-size: 8.6pt; color: #5b6777; margin-top: 4px; }
.wordbank { border: 1.5px dashed #9fb6e6; border-radius: 10px; padding: 8px 12px; margin: 0 0 10px; break-inside: avoid; background: #fbfcff; }
.wordbank .h { font-size: 8.6pt; color: #5b6777; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; margin-bottom: 4px; }
.wordbank .w { display: inline-block; border: 1px solid #c9d8f5; background: #fff; border-radius: 999px; padding: 1px 10px; margin: 3px 4px 3px 0; font-size: 9.5pt; }
ol.recall { margin: 0; padding-left: 22px; }
ol.recall li { margin: 0 0 5px; break-inside: avoid; line-height: 1.65; }
ol.recall .blank { display: inline-block; min-width: 34mm; border-bottom: 1px solid #1f2a37; }
.match { display: grid; grid-template-columns: 1fr 18mm 2.2fr; gap: 5px 0; align-items: center; break-inside: avoid; }
.match .t { border: 1px solid #c9d8f5; border-radius: 8px; padding: 4px 10px; font-weight: 600; background: #f8faff; }
.match .m { border: 1px solid #e3e8ef; border-radius: 8px; padding: 4px 10px; font-size: 9.5pt; }
.match .dot { text-align: center; color: #9aa6b8; }
.oeq { break-inside: avoid; border-top: 1px solid #e3e8ef; padding: 10px 0 8px; }
.oeq.tall { break-inside: auto; }
.oeq-head { display: flex; align-items: baseline; gap: 10px; margin-bottom: 4px; }
.qnum { font-weight: 700; font-size: 12pt; color: #2563eb; }
.qsrc { font-size: 8.5pt; color: #5b6777; }
.bmarks { float: right; margin-left: 10px; font-weight: 600; color: #45526a; font-size: 9.5pt; }
.qmarks { margin-left: auto; font-size: 9pt; color: #45526a; font-weight: 600; }
.oeq-body p { margin: 0 0 5px; }
/* A part's wording never sits at the foot of a page with its picture or
   answer lines overleaf, and a question number never sits alone. */
.oeq-head, .oeq-body .qtext, .oeq-body figure.qimg, .oeq-body .qtablewrap { break-after: avoid; }
.oeq-body .lines, .oeq-body .workbox, .oeq-body .ansline, .oeq-body .mcq { break-inside: avoid; }
.qtext { margin: 0 0 5px; position: relative; break-inside: avoid; }
.qtext.haslabel { padding-left: 32px; }
.qtext.haslabel.sublabel { padding-left: 50px; }
.plabel { position: absolute; left: 0; top: 0; font-weight: 600; }
figure.qimg { margin: 6px 0 8px; text-align: center; position: relative; break-inside: avoid; }
figure.qimg img { max-height: 85mm; object-fit: contain; }
figure.qimg.img-sm img { max-height: 45mm; }
figure.qimg.img-lg img { max-height: 130mm; }
figure.qimg.img-full img { max-height: 220mm; }
figure.qimg figcaption { font-size: 8.5pt; color: #5b6777; margin-top: 2px; }
.keyimg { margin: 4px 0; }
.keyimg img { max-width: 70%; max-height: 70mm; border: 1px solid #e3e8ef; border-radius: 6px; }
.qtablewrap { margin: 6px 0 8px; break-inside: avoid; }
table.qtable { border-collapse: collapse; margin: 0 auto; font-size: 9.6pt; }
table.qtable td { border: 1px solid #45526a; padding: 4px 8px; vertical-align: middle; text-align: center; }
table.qtable td p { margin: 0; }
ol.mcq { margin: 4px 0 6px; padding-left: 26px; list-style: none; counter-reset: o; }
ol.mcq li { counter-increment: o; position: relative; margin: 0 0 3px; }
ol.mcq li::before { content: '(' counter(o) ')'; position: absolute; left: -26px; }
.lines { margin: 2px 0 8px 32px; break-inside: avoid; break-before: avoid; }
.line { height: 8.2mm; border-bottom: 1px solid #9aa6b8; }
.workbox { border: 1px solid #9aa6b8; border-radius: 6px; margin: 4px 0 8px 32px; break-inside: avoid; }
.ansline { margin: 4px 0 8px 32px; }
.ansline span { display: inline-block; width: 60mm; border-bottom: 1px solid #1f2a37; }
.key { break-before: page; }
.key h2.sec .tag { background: #0d9488; }
.key .kq { break-inside: avoid; margin: 0 0 10px; border: 1px solid #e3e8ef; border-radius: 10px; padding: 8px 12px; }
.key .kq h4 { margin: 0 0 4px; font-size: 10.5pt; color: #12233f; }
.key .kp { margin: 0 0 4px; display: flex; gap: 8px; }
.key .kp .pl { font-weight: 600; min-width: 46px; flex: none; white-space: nowrap; }
.key .kp .ex { color: #45526a; font-size: 9.4pt; }
.key .kp p { margin: 0; }
.key ol.kr { columns: 2; column-gap: 24px; margin: 0 0 8px; padding-left: 22px; }
.key ol.kr li { break-inside: avoid; }
.empty-oeq { border: 1px dashed #e0a100; background: #fffaf0; border-radius: 10px; padding: 10px 14px; color: #7a5a00; }
`;

function worksheetHtml({ notes, index, total, qr, url, shots, oeqs }) {
  const title = notes.title;
  const noteCards = notes.notes.map((n, i) => `<section class="note"><h3><span class="n">${i + 1}</span>${esc(n.heading)}</h3>
    <ul>${n.points.map(p => `<li>${md(p)}</li>`).join('')}</ul>${n.inApp ? `<div class="try">${esc(n.inApp)}</div>` : ''}</section>`);
  // Screenshot 1 after the 2nd note card, screenshot 2 after the 2nd-last.
  const s1 = `<figure class="shot"><img src="${shots[1]}" alt=""><figcaption>${esc(notes.shots['1'])}</figcaption></figure>`;
  const s2 = `<figure class="shot"><img src="${shots[2]}" alt=""><figcaption>${esc(notes.shots['2'])}</figcaption></figure>`;
  const cut2 = Math.max(3, noteCards.length - 2);
  const cols = list => list.length ? `<div class="notes-cols">${list.join('\n')}</div>` : '';
  const notesHtml = [cols(noteCards.slice(0, 2)), s1, cols(noteCards.slice(2, cut2)), s2, cols(noteCards.slice(cut2))].join('\n');

  const recall = notes.recall;
  const bank = shuffle(recall.map(r => r.answer), notes.slug + ':bank');
  // Matching: the keywords NOT used as recall answers if there are enough, else the first ones; 6 rows.
  const used = new Set(recall.map(r => r.answer.toLowerCase()));
  let pool = notes.keywords.filter(k => !used.has(k.term.toLowerCase()));
  if (pool.length < 6) pool = pool.concat(notes.keywords.filter(k => used.has(k.term.toLowerCase())));
  const matchTerms = pool.slice(0, 6);
  const meanings = shuffle(matchTerms.map((k, i) => ({ ...k, i })), notes.slug + ':match');
  const letters = 'ABCDEF';
  const matchRows = matchTerms.map((k, i) => `<div class="t">${i + 1}. ${esc(k.term)}</div><div class="dot">•&nbsp;&nbsp;&nbsp;•</div><div class="m">${letters[i]}. ${esc(meanings[i].meaning)}</div>`).join('');
  const matchKey = matchTerms.map((k, i) => `${i + 1}–${letters[meanings.findIndex(m => m.i === i)]}`).join(', ');

  const rendered = oeqs.map((q, i) => renderQuestion(q, i + 1));
  const oeqHtml = rendered.length ? rendered.map(r => r.html).join('\n')
    : `<div class="empty-oeq">Open-ended questions from the CER bank go here.</div>`;
  const totalMarks = oeqs.every(q => questionMarks(q) > 0) ? oeqs.reduce((s, q) => s + questionMarks(q), 0) : 0;

  const keyOeq = rendered.map((r, i) => {
    const q = oeqs[i];
    const rows = r.key.map(k => `<div class="kp"><span class="pl">${k.kind === 'expl' ? '' : esc(k.part || '')}</span><div class="${k.kind === 'expl' ? 'ex' : ''}">${k.kind === 'expl' ? '<em>Explanation: </em>' : ''}${k.html}</div></div>`).join('');
    return `<div class="kq"><h4>Question ${i + 1}${q.source ? ` <span class="qsrc">· ${esc(q.source)}</span>` : ''}</h4>${rows || '<em>No model answer in the bank yet.</em>'}</div>`;
  }).join('');

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(LEVEL_NAME)} Science · ${esc(title)}</title>
<style>${FONT_CSS}\n${CSS}</style></head><body>
<header class="top"><img src="${LOGO}" alt="Polymath Learning Centre">
  <div class="who"><div class="kicker">${esc(LEVEL_NAME)} Science · Topic ${index} of ${total}</div><h1>${esc(title)}</h1></div>
  <div class="badge"><strong>${esc(LEVEL.toUpperCase())}</strong>Science worksheet</div></header>
<p class="tagline">${esc(notes.tagline)}</p>
<div class="idrow"><span>Name:</span><span class="short">Class:</span><span class="short">Date:</span></div>

<h2 class="sec"><span class="tag">A</span>Concept notes</h2>
<div class="applink"><img src="${qr}" alt="QR code">
  <div><div class="t">Scan to explore the interactive app</div><div class="u">${esc(url.replace('https://', ''))}</div>
  <ul><li>Try every widget, then answer the quick check in each section.</li><li>Finish with "Check yourself" before you start Section B.</li></ul></div></div>
${notesHtml}

<h2 class="sec"><span class="tag">B</span>Keyword recall<small>Use the word bank. Each word is used once.</small></h2>
<div class="wordbank"><div class="h">Word bank</div>${bank.map(w => `<span class="w">${esc(w)}</span>`).join('')}</div>
<ol class="recall">${recall.map(r => `<li>${esc(r.sentence).replace('____', '<span class="blank"></span>')}</li>`).join('')}</ol>
<h3 class="matchh" style="margin:14px 0 8px;font-size:11pt;break-after:avoid">Match each keyword to its meaning. Draw a line.</h3>
<div class="match">${matchRows}</div>

<h2 class="sec" style="margin-top:22px"><span class="tag">C</span>Open-ended questions<small>${totalMarks ? `Total: ${totalMarks} marks` : ''}</small></h2>
${oeqHtml}

<section class="key"><h2 class="sec"><span class="tag">Key</span>Answer key · ${esc(title)}</h2>
<h3 style="font-size:11pt;margin:0 0 6px">B. Keyword recall</h3>
<ol class="kr">${recall.map(r => `<li>${esc(r.answer)}</li>`).join('')}</ol>
<p style="margin:0 0 12px"><b>Matching:</b> ${esc(matchKey)}</p>
<h3 style="font-size:11pt;margin:0 0 6px">C. Open-ended questions</h3>
${keyOeq || '<p><em>No questions yet.</em></p>'}
</section>
</body></html>`;
}

// ── build ───────────────────────────────────────────────────────────────────
fs.mkdirSync(OUT, { recursive: true });
const browser = await pw.chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const shotCtx = await browser.newContext({ viewport: { width: 900, height: 1000 }, deviceScaleFactor: 2 });
const total = ORDER.length;
for (const [i, slug] of ORDER.entries()) {
  if (ONLY && !ONLY.includes(slug)) continue;
  const dir = path.join(ROOT, 'concepts', LEVEL, slug);
  const notes = JSON.parse(fs.readFileSync(path.join(dir, 'notes.json'), 'utf8'));
  const url = `${SITE}/concepts/${LEVEL}/${slug}/`;
  const qr = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 2, width: 600, color: { dark: '#12233fff', light: '#ffffffff' } });
  const page = await shotCtx.newPage();
  await page.goto(pathToFileURL(path.join(dir, 'index.html')).href);
  await page.waitForTimeout(700);
  const shots = {};
  for (const n of [1, 2]) {
    const card = page.locator(`[data-shot="${n}"]`).first();
    await card.scrollIntoViewIfNeeded(); await page.waitForTimeout(400);
    shots[n] = 'data:image/png;base64,' + (await card.screenshot()).toString('base64');
  }
  await page.close();
  let oeqs = [];
  if (OEQ_DIR && fs.existsSync(path.join(OEQ_DIR, `${slug}.json`))) oeqs = JSON.parse(fs.readFileSync(path.join(OEQ_DIR, `${slug}.json`), 'utf8')).questions || [];
  const html = worksheetHtml({ notes, index: i + 1, total, qr, url, shots, oeqs });
  const base = `${LEVEL.toUpperCase()} Science ${String(i + 1).padStart(2, '0')} - ${notes.title}`
    .replace(/\s*:\s*/g, ' - ').replace(/[\\/*?"<>|]/g, ''); // safe on Windows and phones
  fs.writeFileSync(path.join(OUT, base + '.html'), html);
  const pdfPage = await browser.newPage();
  await pdfPage.setContent(html, { waitUntil: 'load' });
  await pdfPage.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(img => img.complete ? 0 : new Promise(r => { img.onload = img.onerror = r; }))); });
  // A question taller than the room on a page may flow instead of leaving a gap.
  await pdfPage.evaluate(() => { const room = 1000; document.querySelectorAll('.oeq').forEach(el => { if (el.getBoundingClientRect().height > room) el.classList.add('tall'); }); });
  await pdfPage.pdf({
    path: path.join(OUT, base + '.pdf'), format: 'A4', printBackground: true, displayHeaderFooter: true,
    margin: { top: '14mm', bottom: '18mm', left: '14mm', right: '14mm' },
    headerTemplate: '<div></div>',
    footerTemplate: `<div style="width:100%;font-size:7.5pt;color:#7a8698;padding:0 14mm;display:flex;justify-content:space-between;font-family:sans-serif">
      <span>Polymath Learning Centre · ${esc(LEVEL_NAME)} Science · ${esc(notes.title)}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`
  });
  await pdfPage.close();
  console.log('built', base, `(${oeqs.length} OEQs)`);
}
await browser.close();
