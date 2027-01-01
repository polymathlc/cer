/* 📤 Submit for marking — the rules, with no page and no network in them (v1.0.0).
   Loaded by online/index.html before submit-work.js (window.PolymathSubmitCore) and by
   tools/submit-work-tests.mjs. The server's own rules are submit-function/functions/core.js;
   LIMITS here is a little tighter, so a page the browser makes is never refused there. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PolymathSubmitCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LIMITS = {
    pages: 40,                 // in one submission
    pageBytes: 560 * 1024,     // one page's JPEG (the server takes 600 KB)
    workSide: 2600,            // a photo is worked on at this size (longer side)
    pageSide: 2000,            // and kept at this one: about 170 dots an inch on A4
    pdfBytes: 60 * 1024 * 1024,
    draftMs: 3 * 24 * 3600 * 1000
  };

  /* ---- Files ---- */
  function fileKind(file) {
    var name = String((file && file.name) || '').toLowerCase(), type = String((file && file.type) || '').toLowerCase();
    if (type === 'application/pdf' || /\.pdf$/.test(name)) return 'pdf';
    if (/^image\//.test(type) || /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/.test(name)) return 'image';
    return '';
  }
  function fitScale(w, h, side) { return Math.min(1, side / Math.max(w, h, 1)); }

  /* ---- Straightening ----
     page-fix.js finds the sheet of paper in a photo. Cutting to it makes a far better page,
     but a wrong cut would lose a child's answer, so it is used only when what was found
     really looks like a whole page: most of the photo, and the shape of A4. The whole
     photo is kept as well, one tap away. */
  function trustSheet(sheet, w, h) {
    if (!sheet || !sheet.quad || sheet.fullFrame) return false;
    if (!(sheet.coverage >= 0.42)) return false;
    var q = sheet.quad;
    var d = function (a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); };
    var top = d(q[0], q[1]), bottom = d(q[3], q[2]), left = d(q[0], q[3]), right = d(q[1], q[2]);
    // A page running out of the picture is not a whole page.
    if (Math.min(top, bottom) / Math.max(top, bottom) < 0.6 || Math.min(left, right) / Math.max(left, right) < 0.6) return false;
    var across = (top + bottom) / 2, down = (left + right) / 2;
    var shape = Math.max(across, down) / Math.max(1, Math.min(across, down));
    return shape >= 1.2 && shape <= 1.7;
  }

  /* ---- The list of pages ---- */
  function move(list, index, delta) {
    var to = index + delta, out = list.slice();
    if (index < 0 || index >= out.length || to < 0 || to >= out.length) return out;
    out.splice(to, 0, out.splice(index, 1)[0]);
    return out;
  }
  function roomFor(have, adding) { return Math.max(0, Math.min(adding, LIMITS.pages - have)); }
  function pagesWord(n) { return n + (n === 1 ? ' page' : ' pages'); }

  var ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  function newId(random) {
    var out = '', bytes = random || (function () { var a = new Uint8Array(24); crypto.getRandomValues(a); return a; })();
    for (var i = 0; i < 24; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
    return out;
  }
  function draftKey(uid, child, courseId) { return [uid || '', child || '', courseId || ''].join('|'); }
  function draftFresh(draft, now) { return !!(draft && draft.pages && draft.pages.length && now - (draft.at || 0) < LIMITS.draftMs && now >= (draft.at || 0) - 60000); }

  /* ---- Sending ---- */
  // Worth another try by itself: no answer at all, or the server had a moment.
  function retryable(err) { return !!err && (!err.status || err.status === 408 || err.status === 429 && err.code !== 'daily-limit' || err.status >= 500); }
  function backoff(attempt) { return Math.min(12000, 1000 * Math.pow(2, attempt)); }

  /* ---- What was sent ---- */
  // The sender's own list for one class and (in a family) one child, newest first.
  function sentFor(items, courseId, childKey) {
    return (items || []).filter(function (x) { return x.courseId === courseId && (!childKey || x.childKey === childKey); })
      .sort(function (a, b) { return b.sentAt - a.sentAt; });
  }

  function newestReturned(items) {
    return (items || []).filter(function (x) { return x.returned; }).sort(function (a, b) { return (b.returnedAt || 0) - (a.returnedAt || 0); })[0] || null;
  }
  function scoreWords(s) { return s && s.of ? s.got + ' / ' + s.of : ''; }

  /* ---- The teacher's list ---- */
  // Where Chung GPT's marking of one submission has got to, in a few words.
  function aiState(x) {
    var a = (x && x.ai) || {}, score = scoreWords(x && x.score);
    if (x && x.returned) return { kind: 'back', text: 'Returned' + (score ? ' · ' + score : '') };
    if (a.state === 'queued' || a.state === 'marking') return { kind: 'wait', text: 'Chung GPT is marking' };
    if (a.state === 'ready') return x.check ? { kind: 'check', text: (score ? score + ' · ' : '') + x.check + ' to check' } : { kind: 'ready', text: (score ? score + ' · ' : '') + (x.edited ? 'Changed by you' : 'Marked by Chung GPT') };
    if (score) return { kind: 'ready', text: score + ' · Marked by you' };
    return a.state === 'failed' ? { kind: 'bad', text: 'Chung GPT could not mark it' } : { kind: '', text: 'Not marked yet' };
  }
  // The one after `id` in the list as it is sorted, else the first: never one still being marked.
  function nextToMark(rows, id) {
    var at = rows.findIndex(function (x) { return x.id === id; }), ready = function (x) { return x.id !== id && !x.marked && !(x.ai && (x.ai.state === 'queued' || x.ai.state === 'marking')); };
    return rows.slice(at + 1).filter(ready)[0] || rows.filter(ready)[0] || null;
  }
  var SHOW = [['todo', 'To mark'], ['done', 'Marked'], ['all', 'All']];
  var SORT = [['new', 'Newest first'], ['old', 'Oldest first'], ['child', 'Child, A to Z'], ['class', 'Class'], ['worksheet', 'Worksheet']];
  var SUBJECT = { math: 'Maths', science: 'Science' };
  function classWord(x) { return ((x.level || '') + ' ' + (SUBJECT[x.subject] || '')).trim(); }
  function cleanView(view) {
    var v = view || {}, has = function (list, value) { return list.some(function (x) { return x[0] === value; }); };
    return { show: has(SHOW, v.show) ? v.show : 'todo', sort: has(SORT, v.sort) ? v.sort : 'new', group: typeof v.group === 'string' ? v.group : '', find: typeof v.find === 'string' ? v.find : '' };
  }
  function toMark(items) { return (items || []).filter(function (x) { return !x.marked; }).length; }
  function groups(items) {
    var seen = {};
    (items || []).forEach(function (x) { var w = classWord(x); if (w) seen[w] = (seen[w] || 0) + (x.marked ? 0 : 1); });
    return Object.keys(seen).sort().map(function (w) { return { value: w, todo: seen[w] }; });
  }
  function compareText(a, b) { return String(a || '').localeCompare(String(b || ''), 'en', { numeric: true, sensitivity: 'base' }); }
  function teacherRows(items, view) {
    var v = cleanView(view), find = v.find.trim().toLowerCase();
    var list = (items || []).filter(function (x) {
      if (v.show === 'todo' && x.marked) return false;
      if (v.show === 'done' && !x.marked) return false;
      if (v.group && classWord(x) !== v.group) return false;
      return !find || [x.childName, x.worksheetName, x.courseTitle, x.email].join(' ').toLowerCase().indexOf(find) >= 0;
    });
    var newest = function (a, b) { return b.sentAt - a.sentAt; };
    return list.sort(function (a, b) {
      if (v.sort === 'old') return a.sentAt - b.sentAt;
      if (v.sort === 'child') return compareText(a.childName, b.childName) || newest(a, b);
      if (v.sort === 'class') return compareText(classWord(a), classWord(b)) || compareText(a.courseTitle, b.courseTitle) || compareText(a.childName, b.childName) || newest(a, b);
      if (v.sort === 'worksheet') return compareText(a.worksheetName, b.worksheetName) || compareText(a.childName, b.childName) || newest(a, b);
      return newest(a, b);
    });
  }
  // "Miya - P5 Science - Water and its 3 States - 1 Jan 2027.pdf"
  function pdfName(x) {
    var d = new Date(x.sentAt || 0);
    var date = x.sentAt ? d.getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ' ' + d.getFullYear() : '';
    return [x.childName, classWord(x), x.worksheetName, date].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) + '.pdf';
  }

  return {
    LIMITS: LIMITS, SHOW: SHOW, SORT: SORT,
    fileKind: fileKind, fitScale: fitScale, trustSheet: trustSheet, move: move, roomFor: roomFor, pagesWord: pagesWord,
    newId: newId, draftKey: draftKey, draftFresh: draftFresh, retryable: retryable, backoff: backoff, sentFor: sentFor, newestReturned: newestReturned, scoreWords: scoreWords, aiState: aiState, nextToMark: nextToMark,
    classWord: classWord, cleanView: cleanView, toMark: toMark, groups: groups, teacherRows: teacherRows, pdfName: pdfName
  };
});
