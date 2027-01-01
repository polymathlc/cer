/* ✅ Marks on a submitted worksheet (v1.0.0): what a mark is, where it goes on the page, and
   how it is drawn. No page and no network in here.

   ONE FILE, TWO COPIES. The teacher's marking screen (online/submit-mark.js) loads this one;
   the server that makes the PDF has submit-function/functions/marks.cjs, the same bytes
   (tools/submit-mark-tests.mjs compares them). So a tick or a comment stands on the same spot,
   at the same size and broken into the same lines, on the screen and in the student's PDF.

   UNITS. The SHORTER side of a page is 1000 units, whatever the picture's size. On A4 a unit
   is about a fifth of a millimetre: a tick of 72 is 15 mm wide.

   A MARK:
     id     letters and digits, one of a kind on its page
     k      'q' an answer that was marked, 'note' a comment on its own
     q      the question's number, "3(b)"
     v      'right' | 'part' | 'wrong' | 'blank' (nothing written)
     got,of marks given and the most there are (of 0: not counted)
     text   the comment on the page: why marks were lost
     said   what the student wrote, as it was read     key  the right answer      (teacher only)
     doubt  why the teacher should look at this one first, or ''                  (teacher only)
     by     'ai' | 'me'        keyed  true when the centre's own answer key was used
     b      { x, y, w, h } where the answer is
     t      { x, y, s } the tick or cross: its middle and its size
     n      { x, y, w } the comment's box: top left and width (its height follows the words) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PolymathSubmitMarks = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.0';
  var TICK = 72, FONT = 19, LINE = 24, PAD = 9, MARGIN = 8;
  var NOTE_W = [380, 300, 480, 240, 600];
  var GOOD = '#12783c', BAD = '#cf1b1b';
  var VERDICTS = ['right', 'part', 'wrong', 'blank'];
  var MAX = { marks: 90, text: 400, q: 16, side: 600, of: 20 };

  function num(v, lo, hi, other) { var n = Number(v); return isFinite(n) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, n)) : other; }
  function half(v) { return Math.round(v * 2) / 2; }
  function tidy(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max); }
  function round(v) { return Math.round(v * 10) / 10; }

  /* The page in units. */
  function sizeOf(w, h) { var u = Math.min(w, h) / 1000 || 1; return { W: w / u, H: h / u, u: u }; }

  /* ---- Words ----
     The PDF's built-in font knows Western letters only. What it cannot write is swapped for
     something it can, on the screen too, so nobody is surprised by the PDF. */
  var SWAP = { '\u2018': "'", '\u2019': "'", '\u201c': '"', '\u201d': '"', '\u2013': '-', '\u2014': '-', '\u2212': '-', '\u2026': '...', '\u2192': '->', '\u2190': '<-', '\u21d2': '=>',
    '\u2264': '<=', '\u2265': '>=', '\u2260': 'not =', '\u2248': 'about', '\u2234': 'so', '\u03c0': 'pi', '\u2220': 'angle ', '\u221a': 'sqrt ', '\u2022': '-', '\u2713': 'right', '\u2714': 'right', '\u2717': 'wrong', '\u2718': 'wrong',
    '\u2153': '1/3', '\u2154': '2/3', '\u215b': '1/8', '\u03a9': 'ohm', '\u00a0': ' ' };
  function printable(text) {
    return String(text == null ? '' : text).replace(/[\u2080-\u2089]/g, function (c) { return String(c.charCodeAt(0) - 0x2080); })
      .replace(/[^\n\u0020-\u007e\u00a1-\u00ff]/g, function (c) { return Object.prototype.hasOwnProperty.call(SWAP, c) ? SWAP[c] : ''; });
  }
  // Helvetica's own letter widths (thousandths of its size), space to tilde. Arial's are the same.
  var WIDTHS = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015,
    667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333,
    556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
  var WIDER = { '\u00bd': 834, '\u00bc': 834, '\u00be': 834, '\u00b2': 333, '\u00b3': 333, '\u00b9': 333, '\u00b0': 400, '\u00d7': 584, '\u00f7': 584, '\u00b1': 584, '\u00b7': 278 };
  function textWidth(text, size) {
    var t = 0;
    for (var i = 0; i < text.length; i++) { var c = text.charCodeAt(i); t += c >= 32 && c < 127 ? WIDTHS[c - 32] : WIDER[text[i]] || 600; }
    return t * size / 1000;
  }
  function wrap(text, size, room) {
    var out = [];
    printable(text).split('\n').forEach(function (para) {
      var line = '';
      para.split(/ +/).forEach(function (word) {
        while (textWidth(word, size) > room) {              // one long word: cut it
          var n = word.length - 1;
          while (n > 1 && textWidth(word.slice(0, n), size) > room) n--;
          if (line) { out.push(line); line = ''; }
          out.push(word.slice(0, n)); word = word.slice(n);
        }
        var next = line ? line + ' ' + word : word;
        if (line && textWidth(next, size) > room) { out.push(line); line = word; } else line = next;
      });
      out.push(line);
    });
    while (out.length && !out[out.length - 1]) out.pop();
    return out;
  }
  /* The comment's box: as narrow as its words allow. */
  function noteBox(m, width) {
    var w = width || (m.n && m.n.w) || NOTE_W[0], lines = wrap(m.text, FONT, w - PAD * 2), widest = 0;
    lines.forEach(function (l) { widest = Math.max(widest, textWidth(l, FONT)); });
    return { x: m.n ? m.n.x : 0, y: m.n ? m.n.y : 0, w: Math.min(w, Math.ceil(widest) + PAD * 2 + 2), h: lines.length * LINE + PAD * 2 - 4, lines: lines };
  }

  /* ---- A mark that came from somewhere else, made safe ---- */
  function cleanMark(m, W, H, i) {
    if (!m || typeof m !== 'object') return null;
    var k = m.k === 'note' ? 'note' : 'q', v = k === 'note' ? '' : VERDICTS.indexOf(m.v) >= 0 ? m.v : 'wrong';
    var of = k === 'note' ? 0 : half(num(m.of, 0, MAX.of, 1)), got = k === 'note' ? 0 : half(num(m.got, 0, of, 0));
    var b = m.b && typeof m.b === 'object' ? m.b : null, t = m.t && typeof m.t === 'object' ? m.t : null, n = m.n && typeof m.n === 'object' ? m.n : null;
    var out = { id: /^[A-Za-z0-9]{1,24}$/.test(String(m.id || '')) ? String(m.id) : 'm' + (i || 0), k: k, q: tidy(m.q, MAX.q).replace(/\n/g, ' '), v: v, got: got, of: of,
      text: tidy(m.text, MAX.text), said: tidy(m.said, MAX.side), key: tidy(m.key, MAX.side), doubt: tidy(m.doubt, 300), by: m.by === 'ai' ? 'ai' : 'me', keyed: m.keyed === true };
    if (b) {
      var x = num(b.x, 0, W - 10, 0), y = num(b.y, 0, H - 10, 0);
      out.b = { x: round(x), y: round(y), w: round(num(b.w, 10, W - x, 10)), h: round(num(b.h, 10, H - y, 10)) };
    }
    if (t && k === 'q') out.t = { x: round(num(t.x, 0, W, W / 2)), y: round(num(t.y, 0, H, H / 2)), s: round(num(t.s, 30, 200, TICK)) };
    if (n) out.n = { x: round(num(n.x, 0, W - 40, 0)), y: round(num(n.y, 0, H - 20, 0)), w: round(num(n.w, 120, Math.max(120, W - 2 * MARGIN), NOTE_W[0])) };
    return out;
  }
  function cleanMarks(list, W, H) {
    var seen = {}, out = [];
    (Array.isArray(list) ? list : []).slice(0, MAX.marks).forEach(function (m, i) {
      var c = cleanMark(m, W, H, i);
      if (!c) return;
      while (seen[c.id]) c.id = ('m' + i + 'x' + Object.keys(seen).length).slice(0, 24);
      seen[c.id] = true; out.push(c);
    });
    return out;
  }

  /* ---- Right, partly, wrong and the marks given always agree ---- */
  function setVerdict(m, v) {
    var out = Object.assign({}, m, { v: v });
    if (v === 'right') out.got = out.of;
    else if (v === 'part') out.got = out.got > 0 && out.got < out.of ? out.got : half(out.of / 2) || 0.5;
    else out.got = 0;
    if (v === 'part' && !(out.of > out.got)) out.of = Math.max(1, out.got + 0.5);
    return out;
  }
  function setMarks(m, got, of) {
    var o = half(num(of, 0, MAX.of, m.of)), g = half(num(got, 0, o, 0));
    return Object.assign({}, m, { got: g, of: o, v: o === 0 ? m.v : g >= o ? 'right' : g > 0 ? 'part' : m.v === 'blank' ? 'blank' : 'wrong' });
  }
  /* pages: [[marks], [marks]…]. What was left blank is counted apart, never as nought out of. */
  function score(pages) {
    var s = { got: 0, of: 0, blank: 0, check: 0 };
    (pages || []).forEach(function (marks) {
      (marks || []).forEach(function (m) {
        if (m.doubt) s.check++;
        if (m.k !== 'q') return;
        if (m.v === 'blank') { s.blank++; return; }
        s.got += m.got; s.of += m.of;
      });
    });
    return s;
  }
  function scoreWords(s) { return s && s.of ? s.got + '/' + s.of : ''; }

  /* ---- Where there is ink ----
     `gray(x, y)` gives a pixel's brightness, 0 to 255, of a picture `cols` x `rows` of the page.
     A cell is ink when it is darker than the paper round it, so a shadow is not ink. */
  function makeInk(gray, cols, rows, W) {
    var B = 16, bw = Math.ceil(cols / B), bh = Math.ceil(rows / B), paper = new Float64Array(bw * bh), x, y;
    for (y = 0; y < bh; y++) for (x = 0; x < bw; x++) {
      var v = [];
      for (var j = y * B; j < Math.min(rows, (y + 1) * B); j++) for (var i = x * B; i < Math.min(cols, (x + 1) * B); i++) v.push(gray(i, j));
      v.sort(function (p, q) { return p - q; });
      paper[y * bw + x] = v[Math.floor(v.length * 0.85)];
    }
    var sum = new Float64Array((cols + 1) * (rows + 1));
    for (y = 0; y < rows; y++) for (x = 0; x < cols; x++) {
      var dark = gray(x, y) < paper[Math.floor(y / B) * bw + Math.floor(x / B)] - 12 ? 1 : 0;
      sum[(y + 1) * (cols + 1) + x + 1] = dark + sum[y * (cols + 1) + x + 1] + sum[(y + 1) * (cols + 1) + x] - sum[y * (cols + 1) + x];
    }
    return { cols: cols, rows: rows, cell: W / cols, sum: sum };
  }
  function inkIn(ink, r) {
    if (!ink) return 0;
    var c = function (v, max) { return Math.max(0, Math.min(max, v)); };
    var x0 = c(Math.floor(r.x / ink.cell), ink.cols), x1 = c(Math.ceil((r.x + r.w) / ink.cell), ink.cols), y0 = c(Math.floor(r.y / ink.cell), ink.rows), y1 = c(Math.ceil((r.y + r.h) / ink.cell), ink.rows);
    if (x1 <= x0 || y1 <= y0) return 0;
    var S = ink.sum, n = ink.cols + 1;
    return (S[y1 * n + x1] - S[y0 * n + x1] - S[y1 * n + x0] + S[y0 * n + x0]) / ((x1 - x0) * (y1 - y0));
  }
  function overlap(a, b) {
    var w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? w * h / Math.max(1, Math.min(a.w * a.h, b.w * b.h)) : 0;
  }
  function tickRect(t, labelled) { return { x: t.x - t.s / 2, y: t.y - t.s / 2, w: t.s, h: t.s + (labelled ? 26 : 0) }; }
  function labelOf(m) { return m.k === 'q' && m.v !== 'blank' && m.of > 0 && (m.of > 1 || m.v === 'part') ? m.got + '/' + m.of : ''; }

  /* Finds a place for every tick and comment that has none: beside its answer, off the
     writing, and off one another. What the teacher has moved already stays where it is. */
  function place(marks, W, H, ink) {
    var out = marks.map(function (m) { return Object.assign({}, m); }), taken = [], answers = [];
    out.forEach(function (m) {
      if (m.b) answers.push({ id: m.id, r: m.b });
      if (m.t) taken.push(tickRect(m.t, labelOf(m)));
      if (m.n && m.text) { var nb = noteBox(m); taken.push(nb); }
    });
    var clash = function (r, mine) {
      var c = 0;
      taken.forEach(function (q) { c += overlap(r, q) * 900; });
      answers.forEach(function (a) { if (a.id !== mine) c += overlap(r, a.r) * 260; });
      return c;
    };
    out.forEach(function (m) {
      if (m.k !== 'q' || m.v === 'blank' || m.t || !m.b) return;
      var s = TICK, b = m.b, best = null, lab = labelOf(m), mid = b.y + b.h / 2, spots = [];
      [0, -0.5, 0.5, -1, 1].forEach(function (dy) {
        spots.push([b.x + b.w + s * 0.62, mid + dy * s, 0], [b.x + b.w + s * 1.5, mid + dy * s, 70], [b.x - s * 0.62, mid + dy * s, 60]);
      });
      [0.9, 0.5].forEach(function (f) { spots.push([b.x + b.w * f, b.y - s * 0.55, 70], [b.x + b.w * f, b.y + b.h + s * 0.55, 80], [b.x + b.w * f, mid, 150]); });
      spots.forEach(function (p) {
        var t = { x: Math.max(s / 2 + MARGIN, Math.min(W - s / 2 - MARGIN, p[0])), y: Math.max(s / 2 + MARGIN, Math.min(H - s / 2 - MARGIN - (lab ? 26 : 0), p[1])), s: s }, r = tickRect(t, lab);
        var cost = p[2] + inkIn(ink, r) * 260 + clash(r, m.id) + overlap(r, b) * 110 + Math.abs(t.y - mid) * 0.5 + Math.abs(t.x - p[0]) * 0.8;
        if (!best || cost < best.cost) best = { cost: cost, t: t };
      });
      m.t = { x: round(best.t.x), y: round(best.t.y), s: s };
      taken.push(tickRect(m.t, lab));
    });
    out.forEach(function (m) {
      if (!m.text || m.n) return;
      var a = m.b || (m.t ? tickRect(m.t) : { x: W / 2, y: H / 2, w: 1, h: 1 }), best = null;
      NOTE_W.forEach(function (width, wi) {
        if (width > W - 2 * MARGIN) return;
        var box = noteBox(m, width);
        for (var y = Math.max(MARGIN, a.y - box.h - 240); y <= Math.min(H - box.h - MARGIN, a.y + a.h + 260); y += 12) {
          for (var x = MARGIN; x <= W - box.w - MARGIN; x += 18) {
            var r = { x: x, y: y, w: box.w, h: box.h };
            var far = Math.max(0, a.y - (y + box.h), y - (a.y + a.h)) * 1.5 + Math.max(0, a.x - (x + box.w), x - (a.x + a.w)) * 0.7;
            var above = y + box.h / 2 < a.y ? 24 : 0;       // a comment reads best beside or below
            var cost = far + above + wi * 10;
            if (best && cost >= best.cost) continue;
            cost += inkIn(ink, r) * 1300 + overlap(r, a) * 700;
            if (best && cost >= best.cost) continue;
            cost += clash(r, m.id);
            if (!best || cost < best.cost) best = { cost: cost, x: x, y: y, w: width };
          }
        }
      });
      m.n = best ? { x: round(best.x), y: round(best.y), w: best.w } : { x: MARGIN, y: MARGIN, w: NOTE_W[0] };
      taken.push(noteBox(m));
    });
    return out;
  }
  function placed(marks) { return (marks || []).every(function (m) { return (m.k !== 'q' || m.v === 'blank' || !!m.t) && (!m.text || !!m.n); }); }

  /* ---- Drawing ----
     A list of plain shapes for one mark, in units: the screen turns them into SVG, the server
     into PDF. part 't' is the tick or cross, 'n' the comment, 'b' the frame round a blank. */
  function shapes(m) {
    var out = [], t = m.t, colour = m.v === 'right' ? GOOD : BAD;
    var line = function (part, pts, width, c, extra) { out.push(Object.assign({ part: part, type: 'line', pts: pts, width: width, colour: c }, extra || {})); };
    if (m.k === 'q' && m.v === 'blank' && m.b) {
      out.push({ part: 'b', type: 'rect', x: m.b.x, y: m.b.y, w: m.b.w, h: m.b.h, stroke: BAD, width: 2, dash: true });
      out.push({ part: 'b', type: 'text', x: m.b.x + 6, y: m.b.y - 6 > 20 ? m.b.y - 6 : m.b.y + m.b.h + 20, size: 18, bold: true, colour: BAD, text: 'Not done', w: 82 });
    }
    if (m.k === 'q' && m.v !== 'blank' && t) {
      var at = function (x, y) { return [t.x + x * t.s, t.y + y * t.s]; }, thick = t.s * 0.125;
      if (m.v === 'wrong') { line('t', [at(-0.36, -0.36), at(0.36, 0.36)], thick, BAD); line('t', [at(0.36, -0.36), at(-0.36, 0.36)], thick, BAD); }
      else {
        line('t', [at(-0.44, 0.04), at(-0.14, 0.38), at(0.46, -0.42)], thick, colour);
        if (m.v === 'part') line('t', [at(-0.02, -0.26), at(0.44, 0.12)], thick * 0.8, colour);
      }
      var lab = labelOf(m);
      if (lab) { var lw = textWidth(lab, 23) * 1.06; out.push({ part: 't', type: 'text', x: t.x - lw / 2, y: t.y + t.s / 2 + 21, size: 23, bold: true, colour: colour, text: lab, w: lw }); }
    }
    if (m.text && m.n) {
      var box = noteBox(m);
      if (!box.lines.length) return out;
      if (t) {                                              // a thin line back to its tick when the comment stands away from it
        var px = Math.max(box.x, Math.min(box.x + box.w, t.x)), py = Math.max(box.y, Math.min(box.y + box.h, t.y)), d = Math.hypot(px - t.x, py - t.y), gap = t.s * 0.62;
        if (d > gap + 24) line('n', [[px, py], [t.x + (px - t.x) * gap / d, t.y + (py - t.y) * gap / d]], 1.6, BAD, { thin: true });
      }
      out.push({ part: 'n', type: 'rect', x: box.x, y: box.y, w: box.w, h: box.h, fill: '#ffffff', stroke: BAD, width: 1.4, soft: true });
      box.lines.forEach(function (l, i) { if (l) out.push({ part: 'n', type: 'text', x: box.x + PAD, y: box.y + PAD + 14 + i * LINE, size: FONT, colour: BAD, text: l, w: textWidth(l, FONT) }); });
    }
    return out;
  }

  return { VERSION: VERSION, TICK: TICK, FONT: FONT, NOTE_W: NOTE_W, MAX: MAX, GOOD: GOOD, BAD: BAD, sizeOf: sizeOf, tidy: tidy, printable: printable, textWidth: textWidth, wrap: wrap, noteBox: noteBox,
    cleanMark: cleanMark, cleanMarks: cleanMarks, setVerdict: setVerdict, setMarks: setMarks, score: score, scoreWords: scoreWords, makeInk: makeInk, inkIn: inkIn, overlap: overlap,
    tickRect: tickRect, labelOf: labelOf, place: place, placed: placed, shapes: shapes };
});
