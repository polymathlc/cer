// 🧠 ChungGPT trainer — the CER question bank, read as open-ended question parts.
//
// A bank question is a list of blocks (app.js). This walks them in order, as the CER app
// shows them, and cuts out each part that wants a written answer and has one in the bank:
// everything that stands before it (words, pictures, tables), what is asked, the marks and
// the bank's own answer. Left out: multiple choice, blanks, one-word answers, anything
// drawn or labelled (a typed answer cannot show a drawing), and questions ticked as not in
// the syllabus, and every Secondary 1 question (sec1.cjs). Nothing is ever written to the bank.
import { line, clean } from './core.js';
import Sec1 from './sec1.cjs';

const PARTS = 8, SHOWN = 24, PICTURES = 6;
// The bank's rich text (HTML, markdown stars, simple LaTeX) as plain words: shop-function psle.js plain().
export function plain(value, max = 4000) {
  let s = String(value == null ? '' : value);
  s = s.replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr)>/gi, '\n').replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&amp;/g, '&');
  s = s.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1').replace(/^#+\s*/gm, '').replace(/`/g, '');
  s = s.replace(/\\\(|\\\)|\\\[|\\\]|\$\$?/g, '').replace(/\\times|\\cdot/g, '×').replace(/\\div/g, '÷').replace(/\\degree|\^\\circ|\\circ/g, '°')
    .replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '$1/$2').replace(/\\text\s*\{([^{}]*)\}/g, '$1').replace(/\\%/g, '%');
  return clean(s, max);
}
/** A Dropbox share link opens a page about the picture; its other address is the picture (app.js does the same). */
export function pictureUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol !== 'https:') return '';
    if (/(^|\.)dropbox\.com$/.test(u.hostname)) { u.hostname = 'dl.dropboxusercontent.com'; u.searchParams.delete('dl'); u.searchParams.delete('raw'); }
    return /["<>\s]/.test(u.href) ? '' : u.href;
  } catch (_) { return ''; }
}
const label = (b) => {
  const L = /^\(?([a-h])\)?$/i.exec(String(b.part || (b.type === 'part' ? b.label : '') || '').trim());
  const S = /^\(?(i{1,3}|iv|v|vi{0,3})\)?$/i.exec(String(b.subPart || '').trim());
  return (L ? '(' + L[1].toLowerCase() + ')' : '') + (S ? '(' + S[1].toLowerCase() + ')' : '');
};
// The bank keeps a table as rows [{c:[…]}], rows of cells, or data keyed by number (psle.js tableRows).
function tableRows(b) {
  const byNumber = (o) => Object.keys(o || {}).filter((k) => /^\d+$/.test(k)).sort((x, y) => x - y).map((k) => o[k]);
  const list = (r) => (Array.isArray(r) ? r : Array.isArray(r && r.c) ? r.c : byNumber(r));
  const rows = Array.isArray(b.rows) ? b.rows : Array.isArray(b.data) ? b.data : byNumber(b.data);
  const cell = (c) => line(plain(c && typeof c === 'object' ? c.text ?? c.v ?? '' : c, 200), 200);
  return rows.map((r) => list(r).map(cell)).filter((r) => r.some(Boolean)).slice(0, 30).map((r) => r.slice(0, 10));
}
function answerOf(b) {
  if (b.type === 'answer') {
    return ['claim', 'evidence', 'reasoning'].map((k) => plain(b[k], 1200)).filter(Boolean).join('\n');
  }
  if (b.type === 'answerLine') return plain(b.answer || b.content, 1200);
  if (b.type === 'plainanswer') return plain(b.content || b.text, 2400);
  return '';
}
const ANSWERS = new Set(['answer', 'plainanswer', 'answerLine']);
const SPACES = new Set(['openLines', 'workingSpace', 'objectivesBox', 'explanation', 'video', 'widget', 'mcq', 'fillblank', 'pageBreak', 'answerKey', 'studentAnswer', 'commonMistake']);
// Asked to put something on paper that words alone cannot show.
const DRAWN = /\b(draw|sketch|shade|label|circle|tick|underline|plot|join|match|complete the (?:table|diagram|graph|food|flow|circuit|concept|classification|chart)|fill in|put a|mark (?:an?|the) [“"']?x|in the (?:box|blank|boxes|blanks)|arrange|number the)\b/i;
const marksIn = (b, text) => {
  const n = parseInt(b && b.marks, 10);
  if (n > 0) return n;
  const m = /[[(]\s*(\d{1,2})\s*(?:m|marks?)?\s*[\])]\s*$/i.exec(text || '');
  return m ? Number(m[1]) : 0;
};

/** One bank question → its open-ended parts. custom: his own topics and their levels. */
export function partsOf(id, q, custom = {}) {
  if (!q || !Array.isArray(q.blocks) || q.notInSyllabus || Sec1.hide(q, custom)) return [];
  const shown = [], out = [];
  let ask = null, pictures = 0, unusable = false;
  const flush = () => {
    if (ask && ask.key.length) {
      const key = ask.key.join('\n');
      const long = key.split(/\s+/).length >= 6;
      if (long && ask.text.length >= 12 && !DRAWN.test(ask.text) && !unusable) {
        const max = Math.min(6, ask.marks || (key.split(/\s+/).length > 14 ? 2 : 1));
        out.push({ key: id + '.' + out.length, qid: id, label: ask.label, topic: line(plain(q.topic, 90), 90) || 'Other', level: line(q.level, 12), marks: max,
          shown: shown.slice(0, ask.upTo).slice(-SHOWN), ask: ask.text, answer: clean(key, 3000) });
      }
    }
  };
  for (const b of q.blocks) {
    if (!b || typeof b !== 'object') continue;
    if (ANSWERS.has(b.type)) { const a = answerOf(b); if (ask && a) { ask.key.push(a); if (b.marks && !ask.marks) ask.marks = marksIn(b); } continue; }
    if (SPACES.has(b.type)) { if (b.type === 'workingSpace' && b.annotate && ask) ask.text += ' draw'; continue; }
    const lab = label(b);
    if (b.type === 'text' || b.type === 'part') {
      const raw = plain(b.content || b.text || (b.type === 'part' ? '' : b.label), 3000);
      if (!raw) continue;
      if (ask && ask.key.length) { flush(); ask = null; }
      const marks = marksIn(b, raw), text = raw.replace(/\s*[[(]\s*\d{1,2}\s*(?:m|marks?)?\s*[\])]\s*$/i, '');
      shown.push({ t: 'text', label: lab, v: text });
      ask = { label: lab || (ask ? ask.label : ''), text, marks: marks || (ask && !ask.key.length ? ask.marks : 0), key: [], upTo: shown.length };
    } else if (b.type === 'image') {
      if (!String(b.url || '').trim()) continue;
      const url = pictureUrl(b.url);
      if (ask && ask.key.length) { flush(); ask = null; }
      if (!url || ++pictures > PICTURES) { unusable = true; continue; }
      shown.push({ t: 'image', label: lab, url, caption: line(plain(b.caption, 200), 200) });
      if (ask) ask.upTo = shown.length;
    } else if (b.type === 'table') {
      if (ask && ask.key.length) { flush(); ask = null; }
      const rows = tableRows(b);
      if (rows.length) shown.push({ t: 'table', label: lab, rows: rows.map((r) => ({ c: r })) });
      if (ask) ask.upTo = shown.length;
    }
  }
  flush();
  return out.slice(0, PARTS);
}
/** What a picture really is, by its first bytes: old uploads often carry the wrong label. '' = not one ChatGPT reads. */
export function pictureType(bytes) {
  const hex = Buffer.from(bytes.subarray(0, 12)).toString('hex');
  if (hex.startsWith('89504e47')) return 'image/png';
  if (hex.startsWith('ffd8ff')) return 'image/jpeg';
  if (hex.startsWith('47494638')) return 'image/gif';
  return hex.startsWith('52494646') && hex.slice(16, 24) === '57454250' ? 'image/webp' : '';
}
/** A part as words for the AI; its pictures go beside it, in order. */
export function partWords(part) {
  let n = 0;
  const rows = part.shown.map((b) => {
    const head = b.label ? b.label + ' ' : '';
    if (b.t === 'image') return head + '[picture ' + (++n) + (b.caption ? ': ' + b.caption : '') + ']';
    if (b.t === 'table') return head + '[table]\n' + b.rows.map((r) => r.c.join(' | ')).join('\n');
    return head + b.v;
  });
  return rows.join('\n') + '\n\nTHE PART TO ANSWER' + (part.label ? ' ' + part.label : '') + ': ' + part.ask + ' [' + part.marks + ']';
}
export const picturesOf = (part) => part.shown.filter((b) => b.t === 'image').map((b) => b.url);
