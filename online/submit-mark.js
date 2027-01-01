/* ✅ The teacher's marking screen (online v1.40.0).

   Zhi Kai, 1 Jan 2027: "When submitting, AI will mark through using ChatGPT, and then after
   that I will go through. I can edit the comments if needed, and whether it's correct or wrong,
   put a larger tick rather than a very small tick ... if I have any issue, I can edit any of the
   annotation and marking. Also annotate on the screen like why they lost marks."

   open(item) covers the page with the student's work, every page one under the other, Chung GPT's
   ticks, crosses and comments drawn on it. Tap one to change it; drag it to move it; add one
   with the buttons at the bottom. Everything saves by itself, can be undone, and is what the PDF
   shows. The family sees none of it until Return to student.

   What a mark is, where it goes and how it is drawn: submit-marks.js. Who may do what: the
   onlineSubmissions function. */
(function () {
  'use strict';

  var M = window.PolymathSubmitMarks;
  var ZOOMS = [1, 1.3, 1.7, 2.2, 3];
  var NS = 'http://www.w3.org/2000/svg';

  function create(env) {
    // env: { h, toast, fail, call, formatDay, formatClock, changed(submission), next(id) }
    var h = env.h;
    var icon = function (name) { return '<span class="pl-icon pl-' + name + '" aria-hidden="true"></span>'; };
    var open = null;
    // The tick, the cross and the half tick as small pictures for buttons: the very shapes on the page.
    function glyph(v) {
      var m = { k: 'q', v: v, got: 0, of: 0, text: '', t: { x: 50, y: 50, s: 84 } };
      return '<svg class="mk-glyph" viewBox="0 0 100 100" aria-hidden="true">' + (v === 'blank' ? '<rect x="12" y="26" width="76" height="48" fill="none" stroke="' + M.BAD + '" stroke-width="7" stroke-dasharray="14 9"/>' : M.shapes(m).map(svgOf).join('')) + '</svg>';
    }
    function svgOf(s) {
      if (s.type === 'line') return '<polyline points="' + s.pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '" fill="none" stroke="' + s.colour + '" stroke-width="' + s.width.toFixed(1) + '" stroke-linecap="round" stroke-linejoin="round"/>';
      if (s.type === 'rect') return '<rect x="' + s.x + '" y="' + s.y + '" width="' + s.w + '" height="' + s.h + '" fill="' + (s.fill || 'none') + '"' + (s.fill ? ' fill-opacity=".9"' : '') + ' stroke="' + s.stroke + '" stroke-width="' + s.width + '"' + (s.dash ? ' stroke-dasharray="7 6"' : '') + '/>';
      return '<text x="' + s.x.toFixed(1) + '" y="' + s.y.toFixed(1) + '" font-size="' + s.size + '"' + (s.bold ? ' font-weight="700"' : '') + ' fill="' + s.colour + '"' + (s.text.length > 6 ? ' textLength="' + s.w.toFixed(1) + '" lengthAdjust="spacingAndGlyphs"' : '') + '>' + h(s.text) + '</text>';
    }
    var WORD = { right: 'Correct', part: 'Partly', wrong: 'Wrong', blank: 'Not done' };
    var WHY = {
      'no-credit': 'The OpenAI account is out of credit, and the backup did not answer. Top it up, then tap Try again. You can also mark it yourself here.',
      'no-key': 'Chung GPT’s key on the server is not working. You can still mark it yourself here.',
      'day-limit': 'Today\u2019s Chung GPT limit has been reached. Try again tomorrow, or mark it yourself here.',
      'account-limit': 'This account has sent a lot of pages today, so this one waited for you.',
      busy: 'Chung GPT is very busy. Try again in a few minutes, or mark it yourself here.'
    };
    function dayWords(key) { var p = String(key || '').split('-').map(Number); return p.length === 3 ? env.formatDay(new Date(p[0], p[1] - 1, p[2], 12).getTime()) : ''; }

    function openMarking(item) {
      if (open) return;
      var s = { id: item.id, sub: item, rev: 0, pages: [], sel: null, tool: '', zoom: 0, list: false, undo: [], dirty: {}, edited: false, saving: null, state: '', closed: false, timer: 0, poll: 0, typing: null, loaded: false };
      open = s;
      var root = document.createElement('div'), opener = document.activeElement;
      root.className = 'mk';
      root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'mkTitle');
      root.innerHTML = '<header class="mk-head"><button type="button" class="mk-x" data-mk="close" aria-label="Close">\u00d7</button>' +
        '<div class="mk-who"><h2 id="mkTitle">' + h(item.childName) + '</h2><p>' + h(item.worksheetName) + '</p></div>' +
        '<div class="mk-score" id="mkScore" aria-live="polite"></div><div class="mk-save" id="mkSave" role="status"></div>' +
        '<button type="button" class="btn btn-primary mk-return" id="mkReturn" data-mk="return"></button></header>' +
        '<div class="mk-banner" id="mkBanner"></div>' +
        '<div class="mk-main"><div class="mk-pages" id="mkPages" tabindex="-1"><div class="loader"><div class="spinner" aria-hidden="true"></div><div>Opening the worksheet…</div></div></div>' +
        '<aside class="mk-side" id="mkSide" aria-label="Marks"></aside></div>' +
        '<footer class="mk-tools" id="mkTools"></footer>';
      var $ = function (sel) { return root.querySelector(sel); };
      document.body.appendChild(root);
      document.documentElement.classList.add('sw-open');

      var busyAi = function () { var a = s.sub.ai || {}; return a.state === 'queued' || a.state === 'marking'; };
      var pageOf = function (n) { return s.pages[n - 1]; };
      function find(id, n) { var p = pageOf(n); return p && p.marks.filter(function (m) { return m.id === id; })[0]; }
      function chosen() { return s.sel && find(s.sel.id, s.sel.n); }
      function total() { return M.score(s.pages.map(function (p) { return p.marks; })); }

      /* ---- Loading ---- */
      function take(r) {
        s.sub = r.submission; s.rev = r.rev;
        s.pages = r.pages.map(function (p, i) {
          var size = M.sizeOf(p.w, p.h), was = s.pages[i] || {};
          return { n: p.n, W: size.W, H: size.H, note: p.note, done: p.done, marks: p.marks, url: was.url || '', ink: was.ink || null, seen: was.seen || false };
        });
        env.changed(s.sub);
      }
      function load() {
        return env.call({ action: 'marking', id: s.id }, { tries: 4 }).then(function (r) {
          if (s.closed) return;
          var first = !s.loaded;
          take(r); s.loaded = true; s.dirty = {}; s.edited = false; s.undo = [];
          if (!chosen()) s.sel = null;
          if (first) drawFrame();
          s.pages.forEach(settle);
          drawAll();
          if (first) fetchPictures();
          watch();
        }).catch(function (e) {
          if (s.closed) return;
          if (!s.loaded) $('#mkPages').innerHTML = '<div class="empty"><p>' + h(e.message) + '</p><button type="button" class="btn" data-mk="reload">Try again</button></div>';
          else { clearTimeout(s.poll); s.poll = setTimeout(load, 8000); }
        });
      }
      // While Chung GPT is at it, each finished page appears by itself.
      function watch() {
        clearTimeout(s.poll);
        if (!s.closed && busyAi()) s.poll = setTimeout(load, window.POLYMATH_SUBMIT_FAST ? 300 : 4000);
      }
      function fetchPictures() {
        var next = 0;
        var worker = function () {
          var p = s.pages[next++];
          if (!p || s.closed) return Promise.resolve();
          return env.call({ action: 'picture', id: s.id, n: p.n }, { tries: 5, blob: 'image/jpeg' }).then(function (blob) {
            if (s.closed) return;
            var img = new Image(), url = URL.createObjectURL(blob);
            return new Promise(function (done) {
              img.onload = function () { pictureReady(pageOf(p.n), img, url); done(); };
              img.onerror = function () { URL.revokeObjectURL(url); pictureFailed(p.n); done(); };
              img.src = url;
            });
          }).catch(function () { pictureFailed(p.n); }).then(worker);
        };
        worker(); worker(); worker();
      }
      function pictureFailed(n) {
        var f = $('.mk-page[data-n="' + n + '"] .mk-loading');
        if (f) f.innerHTML = 'This page could not be shown. <button type="button" class="btn btn-sm" data-mk="reload">Try again</button>';
      }
      function pictureReady(p, img, url) {
        if (p.url) URL.revokeObjectURL(p.url);
        p.url = url;
        var el = $('.mk-page[data-n="' + p.n + '"] .mk-sheet'), old = el && el.querySelector('img');
        if (!el) return;
        if (old) old.remove();
        img.alt = 'Page ' + p.n + ' of the student\u2019s work'; img.draggable = false;
        el.insertBefore(img, el.firstChild);
        var w = el.querySelector('.mk-loading'); if (w) w.remove();
        try {
          var cols = 220, rows = Math.max(1, Math.round(cols * img.naturalHeight / img.naturalWidth)), c = document.createElement('canvas');
          c.width = cols; c.height = rows;
          var x = c.getContext('2d', { willReadFrequently: true });
          x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, cols, rows);
          var d = x.getImageData(0, 0, cols, rows).data;
          p.ink = M.makeInk(function (i, j) { var k = (j * cols + i) * 4; return 0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2]; }, cols, rows, p.W);
        } catch (e) { p.ink = null; }
        p.seen = true;
        settle(p); drawPage(p);
      }
      // Chung GPT says where each answer is. Room for its tick and comment is found here, once the
      // page can be seen, so that nothing covers the child's writing. Then it is kept.
      function settle(p) {
        if (busyAi() || !p.seen || M.placed(p.marks)) return;
        p.marks = M.place(p.marks, p.W, p.H, p.ink);
        touch(p.n, true);
      }

      /* ---- Keeping ---- */
      function touch(n, quiet) {
        s.dirty[n] = true;
        if (!quiet) { s.edited = true; if (!s.sub.edited) s.sub = Object.assign({}, s.sub, { edited: true }); }
        says('Saving…');
        clearTimeout(s.timer);
        s.timer = setTimeout(save, window.POLYMATH_SUBMIT_FAST ? 60 : 900);
      }
      function says(text, bad) { var el = $('#mkSave'); if (el) { el.textContent = text; el.classList.toggle('is-bad', !!bad); } }
      function save() {
        clearTimeout(s.timer);
        if (s.saving) return s.saving.then(function () { return Object.keys(s.dirty).length ? save() : undefined; });
        var list = Object.keys(s.dirty).map(Number);
        if (!list.length) return Promise.resolve();
        var quiet = !s.edited;
        s.dirty = {}; s.edited = false;
        var body = { action: 'save', id: s.id, rev: s.rev, quiet: quiet, pages: list.map(function (n) { return { n: n, marks: pageOf(n).marks.map(bare) }; }) };
        s.saving = env.call(body, { tries: 6 }).then(function (r) {
          s.saving = null; s.rev = r.rev; s.sub = Object.assign({}, r.submission, s.edited ? { edited: true } : {});
          env.changed(s.sub);
          if (!Object.keys(s.dirty).length) says('Saved');
        }, function (e) {
          s.saving = null;
          list.forEach(function (n) { s.dirty[n] = true; });
          if (!quiet) s.edited = true;
          if (e.code === 'changed' || e.code === 'still-marking') {
            s.dirty = {}; s.edited = false;
            says('');
            if (!s.closed) { env.toast(e.code === 'changed' ? 'This worksheet was changed on another screen. Here is the newest.' : e.message, { error: true }); return load(); }
            return;
          }
          says('Not saved yet. Trying again.', true);
          if (!s.closed) { clearTimeout(s.timer); s.timer = setTimeout(save, 6000); }
          throw e;
        });
        s.saving.catch(function () {});
        return s.saving;
      }
      function bare(m) { var o = Object.assign({}, m); delete o.was; return o; }

      /* ---- Changing ---- */
      // `what` names a run of small changes (typing, nudging) that one Undo takes back together.
      function change(n, marks, what) {
        var p = pageOf(n), now = Date.now();
        if (!(what && s.typing && s.typing.what === what && now - s.typing.at < 2500)) {
          s.undo.push({ n: n, marks: p.marks, sel: s.sel });
          if (s.undo.length > 60) s.undo.shift();
        }
        s.typing = what ? { what: what, at: now } : null;
        p.marks = marks;
        touch(n); drawPage(p); drawHead(); drawTools();
      }
      function put(m, what) {
        if (busyAi()) return;
        var n = s.sel.n, p = pageOf(n);
        if (!m.text) delete m.n;
        var marks = p.marks.map(function (x) { return x.id === m.id ? m : x; });
        if (!M.placed(marks)) marks = M.place(marks, p.W, p.H, p.ink);
        change(n, marks, what);
      }
      function verdict(v) {
        var m = chosen(); if (!m || m.k !== 'q') return;
        var next = M.setVerdict(m, v); next.doubt = '';
        // A reason for lost marks has no place on a right answer. It comes back if this was a slip.
        if (v === 'right' && m.text) { next.was = m.text; next.text = ''; }
        else if (v !== 'right' && !m.text && m.was) { next.text = m.was; }
        if (v === 'blank' && !next.b) next.v = 'wrong';
        put(next); drawSide();
        if (v !== 'right' && v !== 'blank' && !next.text && !narrow()) { var t = $('#mkText'); if (t) t.focus(); }
      }
      function step(which, by) {
        var m = chosen(); if (!m) return;
        var next = which === 'got' ? M.setMarks(m, m.got + by, m.of) : M.setMarks(m, m.v === 'right' ? m.of + by : m.got, m.of + by);
        next.doubt = '';
        if (next.v === 'right' && m.v !== 'right' && m.text) { next.was = m.text; next.text = ''; }
        if (next.v !== 'right' && m.v === 'right' && m.was) next.text = m.was;
        put(next); drawSide();
      }
      function removeMark() {
        var m = chosen(); if (!m) return;
        var n = s.sel.n;
        s.sel = null;
        change(n, pageOf(n).marks.filter(function (x) { return x.id !== m.id; }));
        drawSide(); $('#mkPages').focus({ preventScroll: true });
      }
      function add(n, x, y) {
        var p = pageOf(n), tool = s.tool, ids = {}, i = 1;
        p.marks.forEach(function (m) { ids[m.id] = true; });
        while (ids['t' + i]) i++;
        var m = { id: 't' + i, k: tool === 'note' ? 'note' : 'q', q: '', v: tool === 'note' ? '' : tool, got: tool === 'right' ? 1 : 0, of: tool === 'note' ? 0 : 1, text: '', said: '', key: '', doubt: '', by: 'me', keyed: false };
        if (tool === 'note') { m.text = 'Write here'; m.fresh = true; m.n = { x: Math.max(8, Math.min(p.W - 200, x)), y: Math.max(8, Math.min(p.H - 60, y)), w: Math.min(380, Math.max(200, p.W - x - 12)) }; }
        else m.t = { x: Math.max(44, Math.min(p.W - 44, x)), y: Math.max(44, Math.min(p.H - 44, y)), s: M.TICK };
        s.tool = ''; s.sel = { id: m.id, n: n }; s.list = false;
        change(n, p.marks.concat([m]));
        drawSide(); drawTools();
        if (tool === 'note') { var t = $('#mkText'); if (t) { t.focus(); t.select(); } }
      }
      function undo() {
        var u = s.undo.pop(); if (!u || busyAi()) return;
        s.typing = null;
        pageOf(u.n).marks = u.marks; s.sel = u.sel && find(u.sel.id, u.sel.n) ? u.sel : null;
        touch(u.n); drawPage(pageOf(u.n)); drawHead(); drawBanner(); drawTools(); drawSide();
      }

      /* ---- Drawing ---- */
      function narrow() { return root.clientWidth < 900; }
      function sheetWidth() { var room = $('#mkPages').clientWidth - (narrow() ? 16 : 48); return Math.round(Math.max(260, Math.min(room, 920)) * ZOOMS[s.zoom]); }
      function drawFrame() {
        $('#mkPages').innerHTML = s.pages.map(function (p) {
          return '<section class="mk-page" data-n="' + p.n + '" aria-label="Page ' + p.n + '"><div class="mk-cap"><b>Page ' + p.n + ' of ' + s.pages.length + '</b><span class="mk-pnote"></span></div>' +
            '<div class="mk-sheet" style="aspect-ratio:' + p.W.toFixed(1) + '/' + p.H.toFixed(1) + '"><div class="mk-loading"><div class="spinner" aria-hidden="true"></div></div></div></section>';
        }).join('');
        s.pages.forEach(function (p) {
          var el = $('.mk-page[data-n="' + p.n + '"] .mk-sheet'), svg = document.createElementNS(NS, 'svg'), hits = document.createElement('div');
          svg.setAttribute('viewBox', '0 0 ' + p.W.toFixed(1) + ' ' + p.H.toFixed(1)); svg.setAttribute('aria-hidden', 'true');
          hits.className = 'mk-hits';
          el.appendChild(svg); el.appendChild(hits);
        });
        size();
      }
      function size() {
        var w = sheetWidth();
        root.querySelectorAll('.mk-sheet').forEach(function (el) { el.style.width = w + 'px'; });
      }
      function label(m) { return (m.q ? 'Question ' + m.q + ', ' : '') + (m.k === 'note' ? 'comment' : WORD[m.v] + (m.of && m.v !== 'blank' ? ', ' + m.got + ' out of ' + m.of : '')) + (m.doubt ? ', to check' : ''); }
      function rectOf(m, part) {
        if (part === 'n') return M.noteBox(m);
        if (part === 't') return M.tickRect(m.t, M.labelOf(m));
        return m.b;
      }
      function partsOf(m) { var out = []; if (m.k === 'q' && m.v === 'blank' && m.b) out.push('b'); else if (m.k === 'q' && m.t) out.push('t'); if (m.text && m.n) out.push('n'); return out; }
      function drawPage(p) {
        var box = $('.mk-page[data-n="' + p.n + '"]'); if (!box) return;
        box.querySelector('.mk-pnote').textContent = p.note || (busyAi() && !p.done ? 'Being marked' : '');
        var svg = box.querySelector('svg'), hits = box.querySelector('.mk-hits'), out = '', buttons = '', k = sheetWidth() / p.W;
        var focus = document.activeElement, was = focus && hits.contains(focus) ? focus.dataset.id + '|' + focus.dataset.part : '';
        if (p.seen && !(busyAi() && !p.done)) (M.placed(p.marks) ? p.marks : M.place(p.marks, p.W, p.H, p.ink)).forEach(function (m) {
          var on = s.sel && s.sel.n === p.n && s.sel.id === m.id;
          if (on && m.b && m.v !== 'blank') out += '<rect class="mk-ans" x="' + (m.b.x - 5) + '" y="' + (m.b.y - 5) + '" width="' + (m.b.w + 10) + '" height="' + (m.b.h + 10) + '" rx="6"/>';
          if (m.doubt && m.t) out += '<circle class="mk-doubt" cx="' + m.t.x + '" cy="' + m.t.y + '" r="' + (m.t.s * 0.68) + '"/>';
          out += M.shapes(m).map(svgOf).join('');
          partsOf(m).forEach(function (part) {
            var r = rectOf(m, part), pad = Math.max(4, (44 / k - r.w) / 2), pv = Math.max(4, (44 / k - r.h) / 2);
            if (on) out += '<rect class="mk-sel" x="' + (r.x - 6) + '" y="' + (r.y - 6) + '" width="' + (r.w + 12) + '" height="' + (r.h + 12) + '" rx="8"/>';
            buttons += '<button type="button" class="mk-hit' + (on ? ' is-on' : '') + (part === 'b' ? ' is-fixed' : '') + '" data-id="' + m.id + '" data-part="' + part + '" style="left:' + ((r.x - pad) / p.W * 100).toFixed(3) + '%;top:' + ((r.y - pv) / p.H * 100).toFixed(3) + '%;width:' + ((r.w + pad * 2) / p.W * 100).toFixed(3) + '%;height:' + ((r.h + pv * 2) / p.H * 100).toFixed(3) + '%" aria-label="' + h(label(m) + (part === 'n' ? ', comment: ' + m.text : '')) + '"' + (on ? ' aria-pressed="true"' : '') + '></button>';
          });
        });
        svg.innerHTML = out; hits.innerHTML = buttons;
        if (was) { var b = hits.querySelector('[data-id="' + was.split('|')[0] + '"][data-part="' + was.split('|')[1] + '"]') || hits.querySelector('[data-id="' + was.split('|')[0] + '"]'); if (b) b.focus({ preventScroll: true }); }
      }
      function drawHead() {
        var t = total(), ret = $('#mkReturn'), back = s.sub.returned;
        $('#mkScore').innerHTML = s.loaded ? '<b>' + (t.of ? t.got + '<i>/' + t.of + '</i>' : '–') + '</b>' + (t.blank ? '<small>' + t.blank + ' not done</small>' : '') : '';
        ret.innerHTML = back ? 'Take back' : narrow() ? 'Return' : 'Return to student';
        ret.setAttribute('aria-label', back ? 'Take back from the student' : 'Return to student');
        ret.classList.toggle('btn-primary', !back);
        ret.disabled = !s.loaded || busyAi();
      }
      function drawBanner() {
        var a = s.sub.ai || {}, el = $('#mkBanner'), text = '', acts = '', kind = '';
        var done = s.pages.filter(function (p) { return p.done; }).length, t = total();
        if (!s.loaded) { el.innerHTML = ''; return; }
        if (busyAi()) { kind = 'wait'; text = '<span class="sw-spin" aria-hidden="true"></span> Chung GPT is marking: ' + done + ' of ' + s.pages.length + ' pages done. You can change anything once it has finished.'; }
        else if (s.sub.returned) { kind = 'good'; text = icon('check') + ' Returned to the student on ' + h(env.formatDay(s.sub.returnedAt)) + '. Changes you make here show for them straight away.'; var nx = env.next(s.id); if (nx) acts = '<button type="button" class="sw-link" data-mk="next">Next worksheet</button>'; }
        else if (a.state === 'failed') { kind = 'bad'; text = 'Chung GPT could not mark this. ' + h(WHY[a.code] || 'You can try again, or mark it yourself here.'); acts = '<button type="button" class="sw-link" data-mk="remark">Try again</button>'; }
        else if (a.state === 'none') { text = 'Chung GPT has not marked this one.'; acts = '<button type="button" class="sw-link" data-mk="remark">Mark with Chung GPT</button>'; }
        else {
          var day = dayWords(a.keyDay);
          text = a.keyFrom === 'own' ? 'Marked against your answer key' + (day ? ' of ' + h(day) : '') + '.' : a.keyFrom === 'shared' || a.keyFrom === 'copy' ? 'Marked against your answer key from another class' + (day ? ', ' + h(day) : '') + '.'
            : a.keyFrom === 'unread' ? 'Your answer key could not be read, so Chung GPT worked out the answers itself.' : 'No answer key for this worksheet yet, so Chung GPT worked out the answers itself.';
          if (a.backup) text += ' ChatGPT could not be reached, so the Gemini backup marked it: look a little closer.';
          if (a.missed && a.missed.length) { kind = 'bad'; text += ' Page ' + a.missed.join(', ') + ' could not be marked.'; }
          if (t.check) acts = '<button type="button" class="mk-check" data-mk="check">' + icon('alert') + ' ' + t.check + ' to check</button>';
          acts += '<button type="button" class="sw-link" data-mk="remark">Mark again</button>';
        }
        el.className = 'mk-banner' + (kind ? ' is-' + kind : '');
        el.innerHTML = '<span>' + text + '</span>' + (acts ? '<span class="mk-acts">' + acts + '</span>' : '');
      }
      function drawTools() {
        var off = busyAi() || !s.loaded, tool = function (v, word, pic) { return '<button type="button" class="mk-tool" data-mk="tool" data-v="' + v + '" aria-pressed="' + (s.tool === v) + '"' + (off ? ' disabled' : '') + '>' + pic + '<span>' + word + '</span></button>'; };
        $('#mkTools').innerHTML = (s.tool ? '<p class="mk-hint">Tap the page where it should go. <button type="button" class="sw-link" data-mk="tool" data-v="">Cancel</button></p>' : '') +
          '<div class="mk-row">' + tool('right', 'Tick', glyph('right')) + tool('wrong', 'Cross', glyph('wrong')) + tool('note', 'Comment', icon('note')) +
          '<button type="button" class="mk-tool" data-mk="undo"' + (s.undo.length && !off ? '' : ' disabled') + '>' + icon('undo') + '<span>Undo</span></button>' +
          '<button type="button" class="mk-tool mk-only-narrow" data-mk="list" aria-expanded="' + s.list + '"' + (s.loaded ? '' : ' disabled') + '>' + icon('summary') + '<span>List</span></button>' +
          '<span class="mk-zoom"><button type="button" class="mk-tool" data-mk="out" aria-label="Smaller"' + (s.zoom ? '' : ' disabled') + '>\u2212</button><button type="button" class="mk-tool" data-mk="in" aria-label="Larger"' + (s.zoom < ZOOMS.length - 1 ? '' : ' disabled') + '>+</button></span></div>';
        root.classList.toggle('is-adding', !!s.tool);
      }
      function editorHtml(m) {
        var off = busyAi() ? ' disabled' : '', q = m.k === 'q';
        var stepper = function (which, value, word) {
          return '<span class="mk-step" role="group" aria-label="' + word + '"><button type="button" data-mk="step" data-v="' + which + '" data-by="-0.5" aria-label="Half a mark less"' + off + '>\u2212</button><b>' + value + '</b><button type="button" data-mk="step" data-v="' + which + '" data-by="0.5" aria-label="Half a mark more"' + off + '>+</button></span>';
        };
        return '<div class="mk-edit"><div class="mk-edit-head"><h3>' + (q ? (m.q ? 'Question ' + h(m.q) : 'Your mark') : 'Comment') + '</h3><button type="button" class="mk-del" data-mk="remove"' + off + '>' + icon('trash') + ' Remove</button><button type="button" class="mk-x" data-mk="unselect" aria-label="Done with this mark">\u00d7</button></div>' +
          (m.doubt ? '<div class="mk-look"><p><b>Please check.</b> ' + h(m.doubt) + '</p><button type="button" class="btn btn-sm" data-mk="fine">It is fine</button></div>' : '') +
          (q ? '<div class="mk-verdict" role="group" aria-label="Right or wrong">' + ['right', 'part', 'wrong'].concat(m.b ? ['blank'] : []).map(function (v) { return '<button type="button" data-mk="verdict" data-v="' + v + '" aria-pressed="' + (m.v === v) + '"' + off + '>' + glyph(v) + '<span>' + WORD[v] + '</span></button>'; }).join('') + '</div>' +
            (m.v === 'blank' ? '' : '<div class="mk-marks"><span>Marks</span>' + stepper('got', m.got, 'Marks given') + '<span>out of</span>' + stepper('of', m.of, 'Marks for the question') + '</div>') : '') +
          (m.v === 'blank' ? '' : '<label class="mk-label" for="mkText">' + (q ? 'Why marks were lost, written on the page' : 'Written on the page') + '</label><textarea id="mkText" rows="3" maxlength="' + M.MAX.text + '" placeholder="' + (q ? 'No comment on the page' : 'Your comment') + '"' + off + '>' + h(m.text) + '</textarea>') +
          (q && (m.said || m.key) ? '<dl class="mk-facts">' + (m.said ? '<dt>Student wrote</dt><dd>' + h(m.said) + '</dd>' : '') + (m.key ? '<dt>' + (m.keyed ? 'Your answer key' : 'Answer by Chung GPT') + '</dt><dd>' + h(m.key) + '</dd>' : '') + '</dl>' : '') +
          '<p class="mk-tip">Drag the ' + (q ? 'tick, cross or comment' : 'comment') + ' on the page to move it.</p></div>';
      }
      function listHtml() {
        var rows = s.pages.map(function (p) {
          var marks = p.marks.filter(function (m) { return m.k === 'q' || m.text; });
          if (!marks.length) return '';
          return '<li class="mk-lp">Page ' + p.n + '</li>' + marks.map(function (m) {
            var on = s.sel && s.sel.n === p.n && s.sel.id === m.id;
            return '<li><button type="button" class="mk-li' + (on ? ' is-on' : '') + '" data-mk="go" data-n="' + p.n + '" data-id="' + m.id + '">' + (m.k === 'q' ? glyph(m.v) : icon('note')) + '<b>' + h(m.k === 'note' ? 'Comment' : m.q || 'Mark') + '</b><span>' + h(m.text || (m.v === 'blank' ? 'Not done' : m.said)) + '</span>' + (m.doubt ? '<em>Check</em>' : '') + (m.k === 'q' && m.of && m.v !== 'blank' ? '<i>' + m.got + '/' + m.of + '</i>' : '') + '</button></li>';
          }).join('');
        }).join('');
        return rows ? '<ol class="mk-list">' + rows + '</ol>' : '<p class="mk-none">' + (busyAi() ? 'The marks appear here as each page is done.' : 'No marks yet. Tap Tick, Cross or Comment below, then the page.') + '</p>';
      }
      function drawSide() {
        var m = chosen(), side = $('#mkSide'), top = (side.querySelector('.mk-scroll') || {}).scrollTop || 0;
        root.classList.toggle('has-edit', !!m); root.classList.toggle('has-list', !!s.list && !m);
        side.innerHTML = (m ? editorHtml(m) : '') + '<div class="mk-scroll"><div class="mk-list-head"><h3>All marks</h3><button type="button" class="mk-x mk-only-narrow" data-mk="list" aria-label="Close the list">\u00d7</button></div>' + listHtml() + '</div>';
        side.querySelector('.mk-scroll').scrollTop = top;
      }
      function drawAll() { s.pages.forEach(drawPage); drawHead(); drawBanner(); drawTools(); if (!(document.activeElement && document.activeElement.id === 'mkText')) drawSide(); }
      function select(n, id, scroll) {
        var old = s.sel;
        s.sel = id ? { id: id, n: n } : null; s.list = false; s.typing = null;
        if (old && old.n !== n) drawPage(pageOf(old.n));
        if (id) drawPage(pageOf(n)); else if (old) drawPage(pageOf(old.n));
        drawSide(); drawTools(); drawBanner();
        if (id && scroll !== false) show(n, id);
      }
      // Brings a mark into the part of the page that the panel does not cover.
      function show(n, id) {
        var m = find(id, n), box = $('#mkPages'), sheet = $('.mk-page[data-n="' + n + '"] .mk-sheet');
        if (!m || !sheet) return;
        var part = partsOf(m)[0], r = part ? rectOf(m, part) : m.b; if (!r) return;
        if (m.b) { var y1 = Math.max(r.y + r.h, m.b.y + m.b.h), y0 = Math.min(r.y, m.b.y); r = { x: r.x, y: y0, w: r.w, h: y1 - y0 }; }
        var k = sheet.clientWidth / pageOf(n).W, a = sheet.getBoundingClientRect(), b = box.getBoundingClientRect();
        var top = a.top - b.top + r.y * k, bottom = top + r.h * k, left = a.left - b.left + r.x * k, right = left + r.w * k;
        var move = { top: box.scrollTop, left: box.scrollLeft };
        if (top < 12 || bottom > b.height - 12) move.top += top - Math.max(12, (b.height - (bottom - top)) / 2);
        if (left < 8 || right > b.width - 8) move.left += left - Math.max(8, (b.width - (right - left)) / 2);
        box.scrollTo(move);
      }
      function zoom(by) {
        var box = $('#mkPages'), fy = (box.scrollTop + box.clientHeight / 2) / box.scrollHeight, fx = (box.scrollLeft + box.clientWidth / 2) / box.scrollWidth;
        s.zoom = Math.max(0, Math.min(ZOOMS.length - 1, s.zoom + by));
        size(); s.pages.forEach(drawPage); drawTools();
        box.scrollTo({ top: fy * box.scrollHeight - box.clientHeight / 2, left: fx * box.scrollWidth - box.clientWidth / 2 });
        if (chosen()) show(s.sel.n, s.sel.id);
      }
      function checkNext() {
        var list = [], at = -1;
        s.pages.forEach(function (p) { p.marks.forEach(function (m) { if (s.sel && s.sel.n === p.n && s.sel.id === m.id) at = list.length; if (m.doubt || (s.sel && s.sel.n === p.n && s.sel.id === m.id)) list.push({ n: p.n, m: m }); }); });
        for (var i = 1; i <= list.length; i++) { var x = list[(at + i + list.length) % list.length]; if (x.m.doubt) { select(x.n, x.m.id); return; } }
      }

      /* ---- Returning, marking again, closing ---- */
      function giveBack() {
        var back = s.sub.returned, t = total();
        if (!back && !t.of && !t.blank && !s.pages.some(function (p) { return p.marks.length; })) { env.toast('There are no marks on this worksheet yet.', { error: true }); return; }
        if (!back && t.check && !window.confirm(t.check + (t.check === 1 ? ' mark still says' : ' marks still say') + ' Check. Return it to the student anyway?')) return;
        if (!back && s.pages.some(function (p) { return !p.seen; })) { env.toast('The pages are still opening. Please wait a moment.'); return; }
        var b = $('#mkReturn'); b.disabled = true;
        save().then(function () { return env.call({ action: 'release', id: s.id, released: !back }, { tries: 4 }); }).then(function (r) {
          s.sub = r.submission; env.changed(s.sub);
          env.toast(back ? 'Taken back. The student no longer sees the marks.' : 'Returned. ' + s.sub.childName + ' can open the marked worksheet now.');
          if (!s.closed) { drawHead(); drawBanner(); }
        }).catch(function (e) { env.fail('Could not do that', e); if (!s.closed) drawHead(); });
      }
      function remark() {
        if (s.sub.returned) { env.toast('Take it back from the student first, then mark it again.', { error: true }); return; }
        if (s.pages.some(function (p) { return p.marks.length; }) && !window.confirm('Chung GPT will mark this worksheet again from the start. The marks on it now, with your changes, will be replaced.')) return;
        clearTimeout(s.timer); s.dirty = {}; s.edited = false;
        (s.saving || Promise.resolve()).catch(function () {}).then(function () { return env.call({ action: 'remark', id: s.id }, { tries: 4 }); }).then(function (r) { s.sub = r.submission; s.sel = null; s.undo = []; env.changed(s.sub); says(''); return load(); })
          .catch(function (e) { env.fail('Could not start the marking', e); });
      }
      function finish() {
        if (s.closed) return;
        s.closed = true; open = null;
        clearTimeout(s.poll); clearTimeout(s.timer);
        document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('resize', onSize); window.removeEventListener('beforeunload', leaving);
        if (window.visualViewport) window.visualViewport.removeEventListener('resize', onView);
        root.remove(); document.documentElement.classList.remove('sw-open');
        s.pages.forEach(function (p) { if (p.url) URL.revokeObjectURL(p.url); });
        if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
        else { var b = document.querySelector('[data-action="sub-check"][data-id="' + s.id + '"]'); if (b) b.focus({ preventScroll: true }); }
      }
      function close() {
        if (!s.saving && !Object.keys(s.dirty).length) { finish(); return Promise.resolve(); }
        says('Saving…');
        return save().then(finish, function () { if (window.confirm('The last changes have not been saved. Close anyway?')) finish(); });
      }
      s.close = finish;
      function leaving(e) { if (s.saving || Object.keys(s.dirty).length) { save(); e.preventDefault(); e.returnValue = ''; } }
      function onSize() { if (s.loaded) { size(); drawAll(); } }
      // A phone's keyboard covers the bottom of the page: the panel stays above it.
      function onView() { var v = window.visualViewport; root.style.height = v.scale < 1.05 && v.height < innerHeight - 80 ? v.height + 'px' : ''; }

      /* ---- Hands ---- */
      // Choosing a mark moves the page and opens the panel before the same tap's click arrives.
      // That click would land on whatever is now under the finger, so it is let go.
      var chose = 0;
      root.addEventListener('click', function (e) { if (Date.now() - chose < 500 && e.detail) { e.preventDefault(); e.stopPropagation(); } chose = 0; }, true);
      root.addEventListener('click', function (e) {
        var b = e.target.closest('[data-mk]');
        if (!b) {
          var sheet = e.target.closest('.mk-sheet');
          if (sheet && !e.target.closest('.mk-hit')) {
            var n = Number(sheet.parentNode.dataset.n), r = sheet.getBoundingClientRect(), p = pageOf(n);
            if (s.tool && !busyAi()) add(n, (e.clientX - r.left) / r.width * p.W, (e.clientY - r.top) / r.height * p.H);
            else if (s.sel) select(0, null);
          }
          return;
        }
        if (b.disabled) return;
        switch (b.dataset.mk) {
          case 'close': close(); break;
          case 'reload': if (s.loaded) fetchPictures(); else load(); break;
          case 'return': giveBack(); break;
          case 'remark': remark(); break;
          case 'next': var nx = env.next(s.id); close().then(function () { if (s.closed && nx) openMarking(nx); }); break;
          case 'check': checkNext(); break;
          case 'tool': s.tool = s.tool === b.dataset.v ? '' : b.dataset.v; if (s.tool && narrow()) { s.sel = null; s.list = false; s.pages.forEach(drawPage); drawSide(); } drawTools(); break;
          case 'undo': undo(); break;
          case 'list': s.list = !s.list; if (s.list) { var o = s.sel; s.sel = null; if (o) drawPage(pageOf(o.n)); } drawSide(); drawTools(); break;
          case 'in': zoom(1); break;
          case 'out': zoom(-1); break;
          case 'go': select(Number(b.dataset.n), b.dataset.id); break;
          case 'unselect': select(0, null); break;
          case 'remove': removeMark(); break;
          case 'fine': put(Object.assign({}, chosen(), { doubt: '' })); drawSide(); drawBanner(); break;
          case 'verdict': verdict(b.dataset.v); drawBanner(); again(b); break;
          case 'step': step(b.dataset.v, Number(b.dataset.by)); drawBanner(); again(b); break;
        }
      });
      // The panel was drawn afresh: the button that was pressed keeps the focus.
      function again(b) {
        if (document.activeElement && document.activeElement.id === 'mkText') return;
        var sel = '[data-mk="' + b.dataset.mk + '"][data-v="' + b.dataset.v + '"]' + (b.dataset.by ? '[data-by="' + b.dataset.by + '"]' : ''), n = $('#mkSide ' + sel);
        if (n) n.focus({ preventScroll: true });
      }
      root.addEventListener('input', function (e) {
        if (e.target.id !== 'mkText') return;
        var m = chosen(); if (!m) return;
        var next = Object.assign({}, m, { text: e.target.value, doubt: '' }); delete next.fresh;
        if (!next.text.trim()) { next.text = ''; if (m.n) s.spot = m.n; } else if (!m.n && s.spot) next.n = s.spot;
        put(next, 'text' + m.id); drawBanner();
      });
      root.addEventListener('focusout', function (e) {
        if (e.target.id !== 'mkText') return;
        s.spot = null;
        // A comment with no words left is no comment.
        var m = chosen(); if (m && m.k === 'note' && !m.text && !(e.relatedTarget && root.contains(e.relatedTarget) && e.relatedTarget.dataset.mk === 'undo')) setTimeout(function () { var c = chosen(); if (c && c.id === m.id && !c.text && document.activeElement.id !== 'mkText') removeMark(); }, 0);
      });

      // Mouse: press and drag at once. Finger or pencil: tap to choose, then drag, so that
      // scrolling over a comment never moves it (the chosen one alone has touch-action: none).
      var drag = null;
      root.addEventListener('pointerdown', function (e) {
        chose = 0;
        var b = e.target.closest('.mk-hit'); if (!b || e.button > 0) return;
        var n = Number(b.closest('.mk-page').dataset.n), m = find(b.dataset.id, n); if (!m) return;
        var can = !busyAi() && b.dataset.part !== 'b' && (e.pointerType === 'mouse' || b.classList.contains('is-on'));
        drag = { n: n, id: m.id, part: b.dataset.part, x: e.clientX, y: e.clientY, can: can, moved: false, from: Object.assign({}, m[b.dataset.part]), before: pageOf(n).marks, k: pageOf(n).W / b.closest('.mk-sheet').clientWidth, pointer: e.pointerId };
      });
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      function moved(m, part, dx, dy, from, p) {
        var o = Object.assign({}, m), box = part === 'n' ? M.noteBox(m) : null;
        if (part === 't') o.t = { x: Math.max(from.s / 2, Math.min(p.W - from.s / 2, from.x + dx)), y: Math.max(from.s / 2, Math.min(p.H - from.s / 2, from.y + dy)), s: from.s };
        else o.n = { x: Math.max(2, Math.min(p.W - box.w - 2, from.x + dx)), y: Math.max(2, Math.min(p.H - box.h - 2, from.y + dy)), w: from.w };
        return o;
      }
      function onMove(e) {
        if (s.closed) { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onCancel); return; }
        if (!drag || e.pointerId !== drag.pointer || !drag.can) return;
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 5) return;
        e.preventDefault();
        var p = pageOf(drag.n);
        if (!drag.moved) { drag.moved = true; if (!s.sel || s.sel.id !== drag.id || s.sel.n !== drag.n) select(drag.n, drag.id, false); root.classList.add('is-dragging'); }
        p.marks = drag.before.map(function (m) { return m.id === drag.id ? moved(m, drag.part, dx * drag.k, dy * drag.k, drag.from, p) : m; });
        drawPage(p);
      }
      function onUp(e) {
        if (!drag || e.pointerId !== drag.pointer) return;
        var d = drag; drag = null; root.classList.remove('is-dragging');
        if (d.moved) { var now = pageOf(d.n).marks; pageOf(d.n).marks = d.before; change(d.n, now); }
        else if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 12) { chose = Date.now(); select(d.n, d.id); }
      }
      function onCancel() { if (drag && drag.moved) { pageOf(drag.n).marks = drag.before; drawPage(pageOf(drag.n)); } drag = null; root.classList.remove('is-dragging'); }

      function onKey(e) {
        var typing = e.target && /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName);
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (s.tool) { s.tool = ''; drawTools(); } else if (s.sel) select(0, null); else if (s.list) { s.list = false; drawSide(); drawTools(); } else close(); return; }
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undo(); return; }
        var hit = e.target && e.target.closest ? e.target.closest('.mk-hit') : null;
        if (hit && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(Number(hit.closest('.mk-page').dataset.n), hit.dataset.id); return; }
        if (!typing && chosen() && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); removeMark(); return; }
        var way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (way && hit && hit.classList.contains('is-on') && hit.dataset.part !== 'b') {
          e.preventDefault();
          var m = chosen(), by = e.shiftKey ? 30 : 8;
          if (m) put(moved(m, hit.dataset.part, way[0] * by, way[1] * by, m[hit.dataset.part], pageOf(s.sel.n)), 'nudge' + m.id);
          return;
        }
        if (e.key !== 'Tab') return;
        var stops = Array.prototype.filter.call(root.querySelectorAll('button, textarea'), function (x) { return !x.disabled && x.offsetParent !== null; }), at = stops.indexOf(document.activeElement);
        if (stops.length && (e.shiftKey ? at <= 0 : at === stops.length - 1 || at < 0)) { e.preventDefault(); stops[e.shiftKey ? stops.length - 1 : 0].focus(); }
      }
      document.addEventListener('keydown', onKey, true);
      window.addEventListener('resize', onSize); window.addEventListener('beforeunload', leaving);
      if (window.visualViewport) window.visualViewport.addEventListener('resize', onView);
      drawHead(); drawTools(); drawSide();
      $('.mk-x').focus({ preventScroll: true });
      load();
    }
    return { open: openMarking, close: function () { if (open) open.close(); }, glyph: glyph };
  }
  window.PolymathSubmitMark = { create: create };
})();
