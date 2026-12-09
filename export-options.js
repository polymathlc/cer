/* 🖨️ EXPORT OPTIONS — one pop-up before every worksheet print or PDF (v1.490.0)
 * ---------------------------------------------------------------------------
 * Zhi Kai, 9 Dec 2026: "Once export pdf or print or whatever is pressed, a pop-up
 * with options to include app QR code and overall qr at front page and other
 * relevant options are given before exporting. The system remembers the users
 * last used settings. For example parents can disable QR for app for individual
 * question and have one qr at front page for all questions or have both or none."
 *
 * HOW IT WORKS
 * • A click on any worksheet export button (the list in EXPORT_BUTTONS, matched
 *   on the button's own onclick) is held back in the CAPTURE phase, before the
 *   button's handler runs, and this pop-up opens instead. "Export" saves the
 *   choices and clicks the very same button again, so every export path keeps
 *   its own code, its own preview and its own print dialog.
 * • The choices live in localStorage ("polymath-export-options-v1") on this
 *   device, and are read while the sheet is built:
 *     appEach     question-apps.js printBlock: the app QR under each question
 *     appFront    app.js _qaPackStrip: ONE QR on page 1 for every app on the sheet
 *     tutorEach   app.js _tqrKeyParts: 🧠 The Polymath QR beside each answer
 *     tutorPaper  app.js _tqrKeyParts: 🧠 The Polymath QR for the whole paper
 *   (The Polymath codes are still also switched on by each page's own tick box.)
 * • Nothing here prints by itself: with no choice ever made, the defaults are
 *   exactly what the app printed before (app QR under each question, the apps
 *   strip on page 1, no Polymath codes), so an old bookmark prints the same sheet.
 * • window.PolymathExportOptions = { get, set, open, DEFAULTS }.
 * • 🎓 PSLE exports (v1.492.0): when the app's ppPsleExportContext(onclick) says the
 *   button is a PSLE export, the pop-up opens with psle-export.js's three rows on
 *   top — 📚 Booklets (Question / Answer), ❓ Questions (All / MCQ only / Open-ended
 *   only) and ↕️ Order (only when the sheet spans more than one year) — remembered
 *   by PsleExport under its own key. With "Ask me every time" off the last choices
 *   are used.
 */
(function (root) {
  'use strict';
  var KEY = 'polymath-export-options-v1';
  var DEFAULTS = Object.freeze({ appEach: true, appFront: true, tutorEach: false, tutorPaper: false, ask: true });
  // The worksheet exports. psleDo('pdf') is the 🎓 Science PSLE sheet's "Export PDF".
  var EXPORT_BUTTONS = /\b(printWorksheet|printStudentWorksheet|previewEditorPrint|ppPrintYear|ppPrintSelected|ppPrintConcept|ppTopicPrint|reprintWorksheet|qbulkPreviewPrint|previewOneQuestionPrint|loPrint|cpbPrint|ainsteinWsPdf)\s*\(|psleDo\(\s*['"]pdf['"]\s*\)/;
  var bypass = false;

  function read() {
    var saved = null;
    try { saved = JSON.parse(root.localStorage.getItem(KEY) || 'null'); } catch (e) { saved = null; }
    var out = {};
    Object.keys(DEFAULTS).forEach(function (k) { out[k] = saved && typeof saved[k] === 'boolean' ? saved[k] : DEFAULTS[k]; });
    return out;
  }
  function write(next) {
    var cur = read();
    Object.keys(DEFAULTS).forEach(function (k) { if (next && typeof next[k] === 'boolean') cur[k] = next[k]; });
    try { root.localStorage.setItem(KEY, JSON.stringify(cur)); } catch (e) { /* private window: used for this print only */ }
    memo = cur;
    return cur;
  }
  var memo = null;
  function get() { return memo || (memo = read()); }

  var CSS = '.xo-bg{position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;padding:16px;animation:xoFade .2s ease}'
    + '@keyframes xoFade{from{opacity:0}to{opacity:1}}@keyframes xoIn{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}}'
    + '.xo-card{background:#fff;color:#1a1a1a;border-radius:18px;box-shadow:0 10px 40px rgba(0,0,0,.2);max-width:520px;width:100%;max-height:calc(100vh - 32px);overflow:auto;padding:22px 22px 18px;animation:xoIn .25s ease;font-family:inherit}'
    + '.xo-card h2{font-size:19px;margin:0 0 4px}.xo-card .xo-sub{font-size:13.5px;color:#64748b;margin:0 0 14px}'
    + '.xo-group{border:1px solid #e2e8f0;border-radius:14px;padding:10px 12px;margin:0 0 10px}'
    + '.xo-group h3{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#64748b;margin:0 0 6px}'
    + '.xo-opt{display:flex;gap:10px;align-items:flex-start;padding:7px 4px;border-radius:10px;cursor:pointer;font-size:14.5px;line-height:1.35}'
    + '.xo-opt:hover{background:#f8fafc}.xo-opt input{width:18px;height:18px;margin-top:1px;flex:none;accent-color:#0f766e}'
    + '.xo-opt small{display:block;color:#64748b;font-size:12.5px;margin-top:2px}'
    + '.xo-quick{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}'
    + '.xo-quick button{border:1px solid #cbd5e1;background:#fff;border-radius:999px;padding:6px 12px;font-size:13px;cursor:pointer;font-family:inherit}'
    + '.xo-quick button:hover{background:#f1f5f9}.xo-quick button.on{background:#0f766e;color:#fff;border-color:#0f766e}'
    + '.xo-foot{display:flex;gap:8px;justify-content:flex-end;align-items:center;flex-wrap:wrap;margin-top:12px}'
    + '.xo-foot .xo-note{margin-right:auto;font-size:12px;color:#64748b}'
    + '.xo-btn{border:none;border-radius:12px;padding:11px 18px;font-weight:700;font-size:14.5px;cursor:pointer;font-family:inherit;min-height:44px}'
    + '.xo-btn.go{background:#0f766e;color:#fff}.xo-btn.go:hover{background:#0b5f58}.xo-btn.ghost{background:#f1f5f9;color:#1a1a1a}';

  // "Quick choices" set the two app QR boxes in one tap: the example Zhi Kai gave.
  var QUICK = [
    { id: 'both', label: 'Both', appEach: true, appFront: true },
    { id: 'front', label: 'Front page only', appEach: false, appFront: true },
    { id: 'each', label: 'Each question only', appEach: true, appFront: false },
    { id: 'none', label: 'No app QR codes', appEach: false, appFront: false }
  ];

  function open(onGo, opts) {
    opts = opts || {};
    var old = document.querySelector('.xo-bg'); if (old) old.remove();
    if (!document.getElementById('xo-style')) {
      var st = document.createElement('style'); st.id = 'xo-style'; st.textContent = CSS; document.head.appendChild(st);
    }
    var p = get();
    var bg = document.createElement('div');
    bg.className = 'xo-bg';
    bg.setAttribute('role', 'dialog'); bg.setAttribute('aria-modal', 'true'); bg.setAttribute('aria-labelledby', 'xo-title');
    var box = function (k, title, help) {
      return '<label class="xo-opt"><input type="checkbox" data-xo="' + k + '"' + (p[k] ? ' checked' : '') + '><span>' + title + '<small>' + help + '</small></span></label>';
    };
    // 🎓 A PSLE export (v1.492.0): Booklets / Questions / Order first, from the
    // shared rules in psle-export.js. opts.psle is the app's ppPsleExportContext.
    var PE = root.PsleExport;
    var psle = opts.psle && PE ? opts.psle : null;
    var psleOpts = psle ? { answerAllowed: psle.answerAllowed !== false } : null;
    var psleHtml = '';
    if (psle) {
      psleHtml = PE.sectionHtml(PE.get(psleOpts), { multiYear: !!psle.multiYear, answerAllowed: psle.answerAllowed !== false, counts: psle.counts || null }, { group: 'xo-group', opt: 'xo-opt' });
      // A button that already chose its half (▶ the MCQ / ✍️ the open-ended) keeps it.
      if (psle.hideKinds) psleHtml = psleHtml.replace(/<div class="xo-group pe-group" data-pe-group="kinds">[\s\S]*?<\/div>/, '');
    }
    bg.innerHTML = '<div class="xo-card">'
      + '<h2 id="xo-title">🖨️ Export options</h2><p class="xo-sub">Choose what goes on this ' + (opts.what || (psle ? 'PSLE paper' : 'worksheet')) + '. Your choices are remembered on this device for next time.</p>'
      + psleHtml
      + '<div class="xo-group"><h3>🧩 App QR codes</h3><div class="xo-quick">' + QUICK.map(function (q) { return '<button type="button" data-quick="' + q.id + '">' + q.label + '</button>'; }).join('') + '</div>'
      + box('appFront', 'One QR code on the front page', 'Opens the apps of every question on one page.')
      + box('appEach', 'A QR code under each question', 'Each question that has an app gets its own code.')
      + '</div>'
      + '<div class="xo-group"><h3>🧠 The Polymath (AI practice) QR codes</h3>'
      + box('tutorPaper', 'One QR code for the whole paper', 'At the top of the answer key: practise every question on a phone (on sheets that carry an answer key).')
      + box('tutorEach', 'A QR code beside each answer', 'Try one question at a time with marking and hints.')
      + '</div>'
      + '<label class="xo-opt" style="padding-left:4px"><input type="checkbox" data-xo="ask"' + (p.ask ? ' checked' : '') + '><span>Ask me every time<small>Untick to export straight away with these choices (change them later with the 🖨️ Export options link at the bottom-left of the screen).</small></span></label>'
      + '<div class="xo-foot"><span class="xo-note">Saved on this device</span><button type="button" class="xo-btn ghost" data-xo-cancel>Cancel</button><button type="button" class="xo-btn go" data-xo-go>' + (opts.go || 'Export') + '</button></div>'
      + '</div>';
    document.body.appendChild(bg);
    if (psle) PE.wire(bg, psleOpts);
    var inputs = function () { return Array.prototype.slice.call(bg.querySelectorAll('[data-xo]')); };
    var sync = function () {
      var v = {}; inputs().forEach(function (i) { v[i.getAttribute('data-xo')] = i.checked; });
      Array.prototype.forEach.call(bg.querySelectorAll('[data-quick]'), function (b) {
        var q = QUICK.filter(function (x) { return x.id === b.getAttribute('data-quick'); })[0];
        b.classList.toggle('on', q.appEach === v.appEach && q.appFront === v.appFront);
      });
      return v;
    };
    bg.addEventListener('change', sync);
    bg.addEventListener('click', function (e) {
      var quick = e.target.closest('[data-quick]');
      if (quick) {
        var q = QUICK.filter(function (x) { return x.id === quick.getAttribute('data-quick'); })[0];
        inputs().forEach(function (i) { var k = i.getAttribute('data-xo'); if (k === 'appEach' || k === 'appFront') i.checked = q[k]; });
        sync(); return;
      }
      if (e.target === bg || e.target.closest('[data-xo-cancel]')) { close(); return; }
      if (e.target.closest('[data-xo-go]')) {
        if (psle) PE.set(PE.read(bg, psleOpts));
        write(sync()); close(); if (onGo) onGo(get());
      }
    });
    var key = function (e) { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', key);
    function close() { document.removeEventListener('keydown', key); bg.remove(); }
    sync();
    var go = bg.querySelector('[data-xo-go]'); if (go) go.focus();
  }

  // Hold back an export click, ask, then click the same button again.
  function onClick(e) {
    if (bypass) return;
    var el = e.target && e.target.closest ? e.target.closest('button,a,[onclick]') : null;
    if (!el || el.disabled) return;
    var handler = el.getAttribute('onclick') || '';
    if (!EXPORT_BUTTONS.test(handler)) return;
    if (!get().ask) return;
    e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
    // 🎓 A PSLE export also gets the Booklets / Questions / Order rows.
    var psle = null;
    try { psle = typeof root.ppPsleExportContext === 'function' ? root.ppPsleExportContext(handler) : null; } catch (err) { psle = null; }
    open(function () {
      bypass = true;
      try { el.click(); } finally { bypass = false; }
    }, psle ? { psle: psle } : null);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('click', onClick, true);
    // A way back to the pop-up once "Ask me every time" is off.
    var addLink = function () {
      if (document.getElementById('xo-link') || !document.body) return;
      var a = document.createElement('button');
      a.id = 'xo-link'; a.type = 'button'; a.textContent = '🖨️ Export options';
      a.title = 'Choose the QR codes that go on printed worksheets and PDFs';
      a.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:9000;border:1px solid #cbd5e1;background:rgba(255,255,255,.92);border-radius:999px;padding:5px 11px;font-size:12px;cursor:pointer;color:#334155;display:none';
      a.onclick = function () { open(null, { go: 'Save' }); };
      document.body.appendChild(a);
      var refresh = function () { a.style.display = get().ask ? 'none' : 'block'; };
      refresh();
      root.addEventListener('storage', function () { memo = null; refresh(); });
      var origWrite = write;
      write = function (v) { var r = origWrite(v); refresh(); return r; };
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addLink); else addLink();
  }

  root.PolymathExportOptions = { get: get, set: function (v) { return write(v); }, open: open, DEFAULTS: DEFAULTS, KEY: KEY, EXPORT_BUTTONS: EXPORT_BUTTONS };
})(typeof window !== 'undefined' ? window : globalThis);
