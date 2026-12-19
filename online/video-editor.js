/* ✂️ Polymath Online — the lesson video editor screen (v1.34.0).
 *
 * Zhi Kai, 19 Dec 2026: "add a built-in editor under Video Recording so I can
 * edit recordings. Give the editor useful video-editing functions. Once I
 * click Save, automatically update the edited recording for all students."
 *
 * What it can do (all on the ORIGINAL recording's clock, rules in
 * video-edit-core.js):
 *   - play, scrub, jump ±1 s / ±10 s, frame-by-frame-ish (0.1 s), speed;
 *   - a zoomable timeline with a ruler, picture strip, the AI's question
 *     marks (Q3, Q4(a)…) and an overview bar;
 *   - split at the playhead, select a piece or drag a range, type exact
 *     start / end times;
 *   - cut a part out, keep only a part, trim the start or the end at the
 *     playhead, mute a part, hide the picture of a part, put a part back;
 *   - louder / softer for the whole lesson, fade in and fade out;
 *   - "Preview edit": plays as students will see it (skips cuts, silences
 *     mutes, blacks out hidden parts);
 *   - undo / redo, keyboard shortcuts (?), a draft kept on this device;
 *   - Save for students: the cloud makes the edited video and puts it in
 *     place of the lesson file itself, so every place students watch it
 *     (Polymath Online, the video page, Ans Key, the answer key's QR code)
 *     plays the edit; Restore original puts the untouched recording back.
 *
 * window.PolymathVideoEditor.open({ url, title, subtitle, durationMs, timed,
 *   recIds, docIds, db, user, canSave, marks, onSaved, onClose })
 */
(function () {
  'use strict';
  var Core = window.PolymathVideoEditCore;
  if (!Core) return;
  var EDITS = 'onlineVideoEdits';
  var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
  var FADES = [0, 500, 1000, 2000, 3000];
  var THUMB_W = 86;
  var THUMB_MAX = 14;
  var DRAG_PX = 4;

  function h(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function el(tag, cls, html) { var n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
  var fmt = Core.formatTime;
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  function open(opts) {
    opts = opts || {};
    var file = Core.lessonFile(opts.url);
    var S = {
      url: String(opts.url || ''),
      file: file,
      key: file ? file.key : '',
      total: Math.max(0, Number(opts.durationMs) || 0),
      totalSure: false,
      timed: !!opts.timed,
      audioOnly: !!(file && file.audioOnly),
      history: Core.createHistory(Core.emptyPlan()),
      saved: Core.emptyPlan(),          // what students see now (the server's plan)
      editDoc: null,                    // onlineVideoEdits/{key}
      edited: false,                    // the lesson file holds an edit now
      src: '',                          // what the editor plays (the ORIGINAL)
      sel: null,                        // { s, e } on the original clock
      view: { from: 0, to: 0 },         // the part of the timeline shown
      preview: false,
      speed: 1,
      layer: '',                        // '' | 'confirm' | 'help' | 'restore' | 'close'
      saving: false,
      error: '',
      notice: '',
      thumbs: {},
      draftOffer: null,
      marks: [],
      dirtySinceDraft: false
    };
    var unsub = null, rafId = 0, closed = false, thumbBusy = false, thumbVideo = null;

    /* ---------- The frame ---------- */
    var back = el('div', 've-back');
    back.setAttribute('role', 'dialog');
    back.setAttribute('aria-modal', 'true');
    back.setAttribute('aria-label', 'Edit video: ' + (opts.title || 'lesson recording'));
    var box = el('div', 've');
    back.appendChild(box);
    box.innerHTML =
      '<div class="ve-head">' +
        '<div class="ve-icon" aria-hidden="true">✂️</div>' +
        '<div class="ve-titles"><div class="ve-title">' + h(opts.title || 'Lesson recording') + '</div>' +
          '<div class="ve-sub">' + h(opts.subtitle || '') + '</div></div>' +
        '<div class="ve-lengths" id="veLengths"></div>' +
        '<button class="ve-x" type="button" data-ve="close" aria-label="Close the editor" title="Close (Esc)">✕</button>' +
      '</div>' +
      '<div class="ve-wrap">' +
        '<div class="ve-body">' +
          '<div class="ve-main">' +
            '<div id="veDraft"></div>' +
            '<div class="ve-stage' + (S.audioOnly ? ' is-audio' : '') + '" id="veStage">' +
              '<video id="veVideo" preload="metadata" playsinline crossorigin="anonymous"></video>' +
              '<div class="ve-blank" id="veBlank">Picture hidden for students</div>' +
              '<div class="ve-badges" id="veBadges"></div>' +
              '<div class="ve-loading" id="veLoading">Loading the recording…</div>' +
            '</div>' +
            '<div class="ve-transport">' +
              '<button class="ve-btn is-icon" type="button" data-ve="home" aria-label="Go to the start" title="Start (Home)">⏮</button>' +
              '<button class="ve-btn" type="button" data-ve="back10" title="Back 10 s (Shift+←)">−10s</button>' +
              '<button class="ve-btn" type="button" data-ve="back1" title="Back 1 s (←)">−1s</button>' +
              '<button class="ve-play" type="button" data-ve="play" id="vePlay" aria-label="Play" title="Play / pause (Space)">▶</button>' +
              '<button class="ve-btn" type="button" data-ve="fwd1" title="Forward 1 s (→)">+1s</button>' +
              '<button class="ve-btn" type="button" data-ve="fwd10" title="Forward 10 s (Shift+→)">+10s</button>' +
              '<button class="ve-btn is-icon" type="button" data-ve="end" aria-label="Go to the end" title="End (End)">⏭</button>' +
              '<div class="ve-clock" id="veClock" aria-live="off">0:00</div>' +
              '<div class="ve-spacer"></div>' +
              '<select class="ve-select" id="veSpeed" aria-label="Playing speed">' + SPEEDS.map(function (s) { return '<option value="' + s + '"' + (s === 1 ? ' selected' : '') + '>' + s + '×</option>'; }).join('') + '</select>' +
              '<button class="ve-btn" type="button" data-ve="preview" id="vePreviewBtn" aria-pressed="false" title="Play as students will see it (P)">👁 Preview edit</button>' +
            '</div>' +
            '<div class="ve-tools" role="toolbar" aria-label="Editing tools" id="veTools"></div>' +
            '<div class="ve-nav" id="veNav" aria-hidden="true"></div>' +
            '<div class="ve-tl" id="veTl">' +
              '<div class="ve-ruler" id="veRuler"></div>' +
              '<div class="ve-marks" id="veMarks"></div>' +
              (S.audioOnly ? '' : '<div class="ve-thumbs" id="veThumbs"></div>') +
              '<div class="ve-track" id="veTrack" role="slider" tabindex="0" aria-label="Timeline. Click to move the playhead, drag to choose a part." aria-valuemin="0"></div>' +
              '<div class="ve-band" id="veMuteBand"><span class="ve-band-label">🔇 muted</span></div>' +
              (S.audioOnly ? '' : '<div class="ve-band" id="veBlankBand"><span class="ve-band-label">⬛ picture hidden</span></div>') +
              '<div id="veOverlay" style="position:absolute;inset:0;pointer-events:none"></div>' +
            '</div>' +
            '<div class="ve-transport">' +
              '<div class="ve-zoom"><button class="ve-btn is-icon" type="button" data-ve="zoomout" aria-label="Zoom out" title="Zoom out (−)">−</button>' +
                '<input type="range" id="veZoom" min="0" max="100" value="0" aria-label="Zoom the timeline">' +
                '<button class="ve-btn is-icon" type="button" data-ve="zoomin" aria-label="Zoom in" title="Zoom in (+)">+</button>' +
                '<button class="ve-btn" type="button" data-ve="fit" title="Whole video (0)">Fit</button></div>' +
              '<div class="ve-spacer"></div>' +
              '<button class="ve-btn" type="button" data-ve="help" title="Keyboard shortcuts (?)">⌨ Shortcuts</button>' +
            '</div>' +
          '</div>' +
          '<aside class="ve-side" id="veSide"></aside>' +
        '</div>' +
        '<div class="ve-foot" id="veFoot"></div>' +
        '<div id="veLayer"></div>' +
      '</div>';
    document.body.appendChild(back);
    document.body.style.overflow = 'hidden';
    var $ = function (id) { return box.querySelector('#' + id); };
    var video = $('veVideo');

    function plan() { return S.history.get(); }
    function push(next, words) {
      if (S.saving) return;
      next = Core.normalizePlan(next, S.total);
      if (S.history.push(next)) {
        if (words) S.notice = words;
        saveDraft();
        paint();
      }
    }

    /* ---------- The data ---------- */
    function listen() {
      if (!opts.db || !S.key) { chooseSource(); return; }
      unsub = opts.db.collection(EDITS).doc(S.key).onSnapshot(function (snap) {
        var first = S.editDoc === null;
        S.editDoc = snap.exists ? snap.data() : {};
        var d = S.editDoc;
        if (d.originalMs > 0) { S.total = Number(d.originalMs); S.totalSure = true; }
        S.edited = d.state === 'done' || (d.state === 'working' && !!d.plan) || (d.state === 'failed' && !!d.plan);
        var stored = Core.planFromStored(d.plan, S.total);
        if (first) {
          S.marks = Core.marksForTimeline(opts.marks || {}, S.editDoc, opts.recIds || [], S.total);
          if (!S.view.to && S.total) S.view = { from: 0, to: S.total };
          S.saved = stored;
          S.history.reset(stored);
          offerDraft();
          chooseSource();
        } else if (!S.saving && d.state !== 'working' && !Core.samePlan(stored, S.saved)) {
          // Saved from another device: follow it, keeping this device's
          // unsaved work as the draft it was.
          S.saved = stored;
        }
        if (S.saving && (d.state === 'done' || d.state === 'restored' || d.state === 'failed')) finishSave(d);
        paint();
      }, function () { S.editDoc = {}; chooseSource(); paint(); });
    }
    // The editor always plays the ORIGINAL: the copy kept before the first
    // edit when the lesson file holds an edit, the lesson file otherwise.
    function chooseSource() {
      var d = S.editDoc || {};
      var src = d.backupUrl && d.state !== 'restored' && (d.plan || d.state === 'working') ? d.backupUrl : S.url;
      if (src === S.src) return;
      var at = video.currentTime || 0;
      S.src = src;
      video.src = src;
      if (at) video.currentTime = at;
      thumbVideo = null; S.thumbs = {};
    }

    /* ---------- The length ---------- */
    // MediaRecorder files often have no length in their head (Infinity):
    // asking for a far-off time makes the browser find the end.
    video.addEventListener('loadedmetadata', function () {
      $('veLoading').style.display = 'none';
      if (isFinite(video.duration) && video.duration > 0) setTotal(video.duration * 1000, true);
      else {
        var restore = video.currentTime;
        var onChange = function () {
          if (isFinite(video.duration) && video.duration > 0) {
            video.removeEventListener('durationchange', onChange);
            setTotal(video.duration * 1000, true);
            video.currentTime = restore || 0;
          }
        };
        video.addEventListener('durationchange', onChange);
        try { video.currentTime = 1e7; } catch (e) {}
      }
    });
    video.addEventListener('error', function () {
      $('veLoading').textContent = 'The recording could not be loaded here. Check the connection and open the editor again.';
      $('veLoading').style.display = '';
    });
    video.addEventListener('play', paintPlay);
    video.addEventListener('pause', paintPlay);
    video.addEventListener('ratechange', paintPlay);
    function setTotal(ms, sure) {
      ms = Math.round(ms);
      if (!(ms > 0)) return;
      if (S.totalSure && !sure) return;
      // The server's reading of the original wins when they differ a little.
      if (S.totalSure && S.editDoc && S.editDoc.originalMs > 0) ms = Number(S.editDoc.originalMs);
      var was = S.total;
      S.total = ms; S.totalSure = S.totalSure || !!sure;
      if (!S.view.to || S.view.to === was || S.view.to > ms) S.view = { from: 0, to: ms };
      // Tidy the plan for the real length, keeping undo when edits were made.
      if (!S.history.canUndo()) S.history.reset(Core.normalizePlan(plan(), ms));
      S.marks = Core.marksForTimeline(opts.marks || {}, S.editDoc, opts.recIds || [], ms);
      paint();
    }
    if (S.total) S.view = { from: 0, to: S.total };
    S.marks = Core.marksForTimeline(opts.marks || {}, null, opts.recIds || [], S.total);

    /* ---------- Playing ---------- */
    function now() { return Math.round((video.currentTime || 0) * 1000); }
    function seek(ms) {
      ms = Math.max(0, Math.min(S.total || Infinity, ms));
      try { video.currentTime = ms / 1000; } catch (e) {}
      paintHead();
    }
    function togglePlay() {
      if (video.paused) {
        if (S.preview) { var from = Core.playFrom(plan(), S.total, now()); if (from === null) seek(0); else if (from !== now()) seek(from); }
        var p = video.play(); if (p && p.catch) p.catch(function () {});
      } else video.pause();
    }
    function tick() {
      rafId = requestAnimationFrame(tick);
      if (closed) return;
      var t = now();
      var p = plan();
      if (S.preview && !video.paused) {
        var next = Core.playFrom(p, S.total, t);
        if (next === null) { video.pause(); seek(S.total); }
        else if (next !== t && next - t > 30) seek(next);
      }
      var muted = S.preview && !!Core.inRanges(p.mutes, t);
      video.muted = muted;
      var vol = S.preview ? Math.min(1, p.volume) : 1;
      // Fades, as students will hear and see them.
      var fade = 1;
      if (S.preview && (p.fadeIn || p.fadeOut)) {
        var e = Core.toEdited(p, S.total, t), len = Core.editedLength(p, S.total);
        if (e >= 0 && p.fadeIn && e < p.fadeIn) fade = e / p.fadeIn;
        if (e >= 0 && p.fadeOut && len - e < p.fadeOut) fade = Math.min(fade, Math.max(0, (len - e) / p.fadeOut));
      }
      video.volume = Math.max(0, Math.min(1, vol * fade));
      var blank = $('veBlank');
      var hidden = S.preview && !!Core.inRanges(p.blanks, t);
      blank.classList.toggle('is-on', hidden || (S.preview && fade < 1));
      blank.style.opacity = hidden ? '1' : S.preview && fade < 1 ? String(1 - fade) : '';
      blank.textContent = hidden ? 'Picture hidden for students' : '';
      paintHead();
    }

    /* ---------- The view (zoom and scroll) ---------- */
    function span() { return Math.max(1, S.view.to - S.view.from); }
    function minSpan() { return Math.min(S.total || 1, 5000); }
    function zoomTo(newSpan, around) {
      if (!S.total) return;
      newSpan = Math.max(minSpan(), Math.min(S.total, newSpan));
      var c = around == null ? (S.view.from + S.view.to) / 2 : around;
      var ratio = around == null ? 0.5 : (around - S.view.from) / span();
      var from = c - newSpan * ratio;
      from = Math.max(0, Math.min(S.total - newSpan, from));
      S.view = { from: from, to: from + newSpan };
      paintTimeline();
    }
    function scrollBy(ms) {
      var sp = span();
      var from = Math.max(0, Math.min(S.total - sp, S.view.from + ms));
      S.view = { from: from, to: from + sp };
      paintTimeline();
    }
    function keepHeadInView() {
      var t = now();
      if (!S.total || span() >= S.total) return;
      if (t < S.view.from || t > S.view.to) { var sp = span(); var from = Math.max(0, Math.min(S.total - sp, t - sp * 0.1)); S.view = { from: from, to: from + sp }; paintTimeline(); }
    }
    function zoomValue() {
      if (!S.total) return 0;
      var max = Math.log(S.total / minSpan());
      return max > 0 ? Math.round((Math.log(S.total / span()) / max) * 100) : 0;
    }
    function trackWidth() { return Math.max(1, $('veTrack').clientWidth); }
    function xOf(t) { return ((t - S.view.from) / span()) * trackWidth(); }
    function tOf(clientX) {
      var r = $('veTrack').getBoundingClientRect();
      var t = S.view.from + ((clientX - r.left) / Math.max(1, r.width)) * span();
      return Math.round(Math.max(0, Math.min(S.total, t)));
    }

    /* ---------- The selection ---------- */
    // What a tool acts on: the chosen part, or the piece under the playhead.
    function target() {
      if (S.sel && S.sel.e - S.sel.s >= 1) return S.sel;
      var piece = Core.pieceAt(plan(), S.total, now());
      return piece ? { s: piece.s, e: piece.e, piece: true } : null;
    }
    function setSel(s, e) {
      if (s == null) { S.sel = null; paint(); return; }
      var a = Math.max(0, Math.min(s, e)), b = Math.min(S.total, Math.max(s, e));
      S.sel = b - a >= 1 ? { s: a, e: b } : null;
      paint();
    }

    /* ---------- Tools ---------- */
    function needSave() { return !!S.file && opts.canSave; }
    function tool(name) {
      if (S.saving || !S.total) return;
      var t = target(), p = plan();
      if (name === 'split') { push(Core.split(p, now(), S.total), 'Split at ' + fmt(now(), true) + '. Click a piece to choose it.'); return; }
      if (name === 'trimstart') { push(Core.trimStart(p, now(), S.total), 'Everything before ' + fmt(now()) + ' is cut.'); return; }
      if (name === 'trimend') { push(Core.trimEnd(p, now(), S.total), 'Everything after ' + fmt(now()) + ' is cut.'); return; }
      if (!t) { S.notice = 'Choose a part first: drag on the timeline, or split and click a piece.'; paint(); return; }
      var words = {
        cut: 'Cut ' + fmt(t.s) + ' – ' + fmt(t.e) + '.', keep: 'Kept only ' + fmt(t.s) + ' – ' + fmt(t.e) + '.',
        mute: 'Muted ' + fmt(t.s) + ' – ' + fmt(t.e) + '.', blank: 'Picture hidden ' + fmt(t.s) + ' – ' + fmt(t.e) + '.',
        restore: 'Put back ' + fmt(t.s) + ' – ' + fmt(t.e) + '.'
      }[name];
      var next = Core.applyTool(p, name, t.s, t.e, S.total);
      var why = Core.problem(next, S.total, { timed: S.timed, audioOnly: S.audioOnly });
      if (why && !Core.problem(p, S.total, { timed: S.timed, audioOnly: S.audioOnly })) { S.notice = ''; S.error = why; paint(); return; }
      S.error = '';
      push(next, words);
      if (name === 'cut' || name === 'keep') S.sel = null;
    }
    function undo() { if (S.saving) return; if (S.history.undo()) { S.notice = 'Undone.'; saveDraft(); paint(); } }
    function redo() { if (S.saving) return; if (S.history.redo()) { S.notice = 'Redone.'; saveDraft(); paint(); } }

    /* ---------- The draft on this device ---------- */
    function storage() { try { return window.localStorage; } catch (e) { return null; } }
    function saveDraft() {
      var ls = storage(); if (!ls || !S.key) return;
      try {
        if (Core.samePlan(plan(), S.saved) && !plan().splits.length) ls.removeItem(Core.draftKey(S.key));
        else ls.setItem(Core.draftKey(S.key), JSON.stringify({ plan: plan(), base: S.saved, at: Date.now() }));
      } catch (e) {}
    }
    function dropDraft() { var ls = storage(); if (ls && S.key) try { ls.removeItem(Core.draftKey(S.key)); } catch (e) {} }
    function offerDraft() {
      var ls = storage(); if (!ls || !S.key) return;
      var d = null;
      try { d = Core.readDraft(ls.getItem(Core.draftKey(S.key)), S.total); } catch (e) {}
      if (d && !Core.samePlan(d.plan, S.saved)) S.draftOffer = d;
    }

    /* ---------- Saving ---------- */
    function request(body) {
      if (!opts.user || typeof opts.user.getIdToken !== 'function') return Promise.reject(new Error('Sign in again to save.'));
      return opts.user.getIdToken().then(function (token) {
        return fetch(Core.ENDPOINT, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify(body)
        });
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) { var e = new Error((data && data.error && data.error.message) || 'The video could not be saved (' + res.status + ').'); e.code = data && data.error && data.error.code; throw e; }
          return data;
        });
      });
    }
    function startSave() {
      var p = plan();
      var why = Core.problem(p, S.total, { timed: S.timed, audioOnly: S.audioOnly });
      if (why) { S.error = why; S.layer = ''; paint(); return; }
      var empty = Core.isEmptyPlan(p);
      S.layer = ''; S.saving = true; S.error = ''; S.notice = '';
      video.pause();
      paint();
      var body = empty
        ? { type: 'restore', url: S.url, docs: opts.docIds || [], recs: opts.recIds || [] }
        : { type: 'edit', url: S.url, plan: Core.planForRequest(p, S.total), docs: opts.docIds || [], recs: opts.recIds || [] };
      if (empty && !S.edited) { S.saving = false; S.notice = 'Nothing to save: the video is as it was recorded.'; paint(); return; }
      request(body).then(function (res) {
        finishSave({ state: res.op === 'restore' ? 'restored' : 'done', durationMs: res.durationMs, plan: res.plan }, res);
      }).catch(function (err) {
        // The cloud may still be working (a dropped connection on a long
        // save): the live record says how it ends.
        var d = S.editDoc || {};
        if (d.state === 'working' && (!err.code || err.code === 'edit_unavailable')) { S.notice = 'The connection dropped, but the save carries on in the cloud. This window shows when it is done.'; paint(); return; }
        S.saving = false;
        S.error = (err && err.message) || 'The video could not be saved. The lesson is unchanged.';
        paint();
      });
    }
    function startRestore() {
      S.layer = ''; S.saving = true; S.error = ''; video.pause(); paint();
      request({ type: 'restore', url: S.url, docs: opts.docIds || [], recs: opts.recIds || [] }).then(function (res) {
        finishSave({ state: 'restored', durationMs: res.durationMs }, res);
      }).catch(function (err) {
        S.saving = false; S.error = (err && err.message) || 'The original could not be put back.'; paint();
      });
    }
    function finishSave(d, res) {
      if (!S.saving) return;
      S.saving = false;
      if (d.state === 'failed') { S.error = d.error || 'The video could not be saved. The lesson is unchanged.'; paint(); return; }
      var restored = d.state === 'restored';
      S.saved = restored ? Core.emptyPlan() : Core.normalizePlan(plan(), S.total);
      S.edited = !restored;
      S.history.reset(Core.normalizePlan(restored ? Core.emptyPlan() : plan(), S.total));
      dropDraft();
      S.notice = '';
      S.done = restored
        ? 'The original recording is back. Students see it everywhere now.'
        : 'Saved. Students now see the edited video (' + fmt(d.durationMs || Core.editedLength(plan(), S.total)) + ') on Polymath Online, the video page and in Ans Key.';
      if (opts.onSaved) try { opts.onSaved({ restored: restored, durationMs: d.durationMs || 0, result: res || null }); } catch (e) {}
      chooseSource();
      paint();
    }

    /* ---------- Painting ---------- */
    function paintPlay() {
      var b = $('vePlay');
      b.textContent = video.paused ? '▶' : '❚❚';
      b.setAttribute('aria-label', video.paused ? 'Play' : 'Pause');
      video.playbackRate = S.speed;
    }
    function paintHead() {
      var t = now(), p = plan();
      var e = Core.toEdited(p, S.total, t);
      $('veClock').innerHTML = h(fmt(t, true)) + ' <small>/ ' + h(fmt(S.total)) + '</small>' +
        (!Core.isEmptyPlan(p) ? ' <small>· students: ' + (e >= 0 ? h(fmt(e)) : 'cut') + '</small>' : '');
      var x = xOf(t), w = trackWidth();
      var line = box.querySelector('.ve-head-line'), knob = box.querySelector('.ve-head-knob');
      if (line) { line.style.left = x + 'px'; line.style.display = x < -1 || x > w + 1 ? 'none' : ''; }
      if (knob) { knob.style.left = x + 'px'; knob.style.display = line ? line.style.display : ''; }
      var nh = box.querySelector('.ve-nav-head');
      if (nh && S.total) nh.style.left = (t / S.total * 100) + '%';
      $('veTrack').setAttribute('aria-valuemax', String(Math.round(S.total / 1000)));
      $('veTrack').setAttribute('aria-valuenow', String(Math.round(t / 1000)));
      $('veTrack').setAttribute('aria-valuetext', fmt(t));
      if (!video.paused) keepHeadInView();
    }
    function paintLengths() {
      var p = plan(), sum = Core.summary(p, S.total);
      $('veLengths').innerHTML =
        '<span class="ve-len"><b>' + h(fmt(S.total)) + '</b><span>Recorded</span></span>' +
        '<span class="ve-arrow" aria-hidden="true">→</span>' +
        '<span class="ve-len' + (sum.changed ? ' is-new' : '') + '"><b>' + h(fmt(sum.editedMs)) + '</b><span>Students see</span></span>';
    }
    function toolBtn(id, label, icon, key, title, disabled) {
      return '<button class="ve-btn" type="button" data-ve="tool" data-tool="' + id + '"' + (disabled ? ' disabled' : '') +
        ' title="' + h(title + (key ? ' (' + key + ')' : '')) + '"><span aria-hidden="true">' + icon + '</span><span class="ve-label">' + h(label) + '</span>' + (key ? ' <kbd>' + h(key) + '</kbd>' : '') + '</button>';
    }
    function paintTools() {
      var t = target(), off = S.saving || !S.total;
      var timedOff = S.timed;
      var sel = S.sel;
      var html =
        toolBtn('split', 'Split', '⎮', 'S', 'Split the timeline at the playhead', off) +
        '<span class="ve-sep"></span>' +
        toolBtn('cut', 'Cut', '✂', 'X', 'Take the chosen part out of the video', off || !t || timedOff) +
        toolBtn('keep', 'Keep only', '⬚', 'K', 'Keep only the chosen part and cut the rest', off || !t || timedOff) +
        toolBtn('trimstart', 'Trim start', '⇤', 'Q', 'Cut everything before the playhead', off || timedOff || now() <= 0) +
        toolBtn('trimend', 'Trim end', '⇥', 'W', 'Cut everything after the playhead', off || timedOff || now() >= S.total) +
        '<span class="ve-sep"></span>' +
        toolBtn('mute', 'Mute', '🔇', 'M', 'Silence the chosen part', off || !t) +
        (S.audioOnly ? '' : toolBtn('blank', 'Hide picture', '⬛', 'B', 'Show a black screen for the chosen part (the sound stays)', off || !t)) +
        toolBtn('restore', 'Put back', '↺', 'R', 'Undo every cut, mute and hidden picture in the chosen part', off || !t) +
        '<span class="ve-sep"></span>' +
        '<button class="ve-btn is-icon" type="button" data-ve="undo" title="Undo (Ctrl+Z)" aria-label="Undo"' + (S.history.canUndo() && !S.saving ? '' : ' disabled') + '>↶</button>' +
        '<button class="ve-btn is-icon" type="button" data-ve="redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo"' + (S.history.canRedo() && !S.saving ? '' : ' disabled') + '>↷</button>' +
        '<span class="ve-spacer"></span>' +
        '<div class="ve-selinfo">' + (sel
          ? '<span>Chosen</span><input id="veSelS" value="' + h(fmt(sel.s, true)) + '" aria-label="Start of the chosen part">' +
            '<span>to</span><input id="veSelE" value="' + h(fmt(sel.e, true)) + '" aria-label="End of the chosen part">' +
            '<span>(' + h(fmt(sel.e - sel.s, true)) + ')</span>' +
            '<button class="ve-btn" type="button" data-ve="playsel" title="Play the chosen part">▶ Play it</button>' +
            '<button class="ve-btn is-icon" type="button" data-ve="clearsel" aria-label="Clear the choice" title="Clear (Esc)">✕</button>'
          : (t ? '<span>Tools act on the piece under the playhead (' + h(fmt(t.s)) + ' – ' + h(fmt(t.e)) + '). Drag on the timeline to choose a part, or press <kbd>I</kbd> and <kbd>O</kbd>.</span>' : '<span>Loading…</span>')) +
        '</div>';
      $('veTools').innerHTML = html;
    }
    function paintNav() {
      var nav = $('veNav'), p = plan();
      if (!S.total) { nav.innerHTML = ''; return; }
      var html = Core.pieces(p, S.total).map(function (pc) {
        return '<span class="ve-nav-piece' + (pc.cut ? ' is-cut' : '') + '" style="left:' + (pc.s / S.total * 100) + '%;width:' + ((pc.e - pc.s) / S.total * 100) + '%"></span>';
      }).join('');
      html += '<span class="ve-nav-view" id="veNavView" style="left:' + (S.view.from / S.total * 100) + '%;width:' + (span() / S.total * 100) + '%"></span>';
      html += '<span class="ve-nav-head"></span>';
      nav.innerHTML = html;
      nav.style.display = span() >= S.total ? 'none' : '';
    }
    function paintTimeline() {
      if (closed) return;
      var p = plan(), w = trackWidth();
      $('veZoom').value = String(zoomValue());
      // The ruler.
      var tk = Core.ticks(S.view.from, S.view.to, w);
      $('veRuler').innerHTML = tk.list.map(function (k) { return '<span class="ve-tick" style="left:' + k.x.toFixed(1) + 'px">' + h(k.label) + '</span>'; }).join('');
      // The AI's question marks.
      var lastX = -999;
      $('veMarks').innerHTML = S.marks.filter(function (m) { return m.t >= S.view.from && m.t <= S.view.to; }).map(function (m) {
        var x = xOf(m.t);
        if (x - lastX < 34) return '';
        lastX = x;
        return '<span class="ve-mark" data-ve="mark" data-t="' + m.t + '" style="left:' + x.toFixed(1) + 'px" title="' + h(m.label + (m.topic ? ': ' + m.topic : '') + ' · ' + fmt(m.t)) + '">' + h(m.label) + '</span>';
      }).join('') || (S.marks.length ? '' : '<span class="ve-band-label" style="line-height:22px">The AI\u2019s question marks appear here once the video has been read.</span>');
      // The pieces.
      var picked = S.sel;
      var pcs = Core.pieces(p, S.total).filter(function (pc) { return pc.e > S.view.from && pc.s < S.view.to; });
      $('veTrack').innerHTML = pcs.map(function (pc) {
        var x1 = Math.max(0, xOf(pc.s)), x2 = Math.min(w, xOf(pc.e));
        var isPicked = picked && picked.s === pc.s && picked.e === pc.e;
        var label = x2 - x1 > 70 ? (pc.cut ? '✂ cut · ' + fmt(pc.e - pc.s) : fmt(pc.e - pc.s)) : x2 - x1 > 22 && pc.cut ? '✂' : '';
        return '<div class="ve-piece' + (pc.cut ? ' is-cut' : '') + (isPicked ? ' is-picked' : '') + '" style="left:' + (x1 + 1).toFixed(1) + 'px;width:' + Math.max(2, x2 - x1 - 2).toFixed(1) + 'px">' + h(label) + '</div>';
      }).join('');
      // Mutes and hidden pictures.
      function band(id, list, cls, word) {
        var node = $(id); if (!node) return;
        node.innerHTML = '<span class="ve-band-label">' + (cls === 'is-mute' ? '🔇 muted' : '⬛ picture hidden') + '</span>' + list.filter(function (r) { return r[1] > S.view.from && r[0] < S.view.to; }).map(function (r) {
          var x1 = Math.max(0, xOf(r[0])), x2 = Math.min(w, xOf(r[1]));
          return '<span class="ve-range ' + cls + '" data-ve="range" data-s="' + r[0] + '" data-e="' + r[1] + '" style="left:' + x1.toFixed(1) + 'px;width:' + Math.max(3, x2 - x1).toFixed(1) + 'px" title="' + h(word + ' ' + fmt(r[0]) + ' – ' + fmt(r[1])) + '">' + (x2 - x1 > 60 ? h(fmt(r[1] - r[0])) : '') + '</span>';
        }).join('');
      }
      band('veMuteBand', p.mutes, 'is-mute', 'Muted');
      band('veBlankBand', p.blanks, 'is-blank', 'Picture hidden');
      // The choice and the playhead.
      var ov = $('veOverlay'), html = '';
      if (S.sel) {
        var a = xOf(S.sel.s), b = xOf(S.sel.e);
        html += '<div class="ve-sel" style="left:' + a.toFixed(1) + 'px;width:' + Math.max(2, b - a).toFixed(1) + 'px">' +
          '<span class="ve-sel-handle" data-handle="s" style="left:0"></span><span class="ve-sel-handle" data-handle="e" style="left:100%"></span></div>';
      }
      html += '<div class="ve-head-line"></div><div class="ve-head-knob" data-handle="head" title="Drag to move the playhead"></div>';
      ov.innerHTML = html;
      paintNav();
      paintHead();
      queueThumbs();
    }
    function paintSide() {
      var p = plan(), rows = Core.changeRows(p, S.total);
      var html = '';
      if (!S.file) {
        html += '<div class="ve-error">This video is not one of Ans Key\u2019s lesson recordings (it may be a YouTube or Dropbox link), so it cannot be edited here.</div>';
      } else if (!opts.canSave) {
        html += '<div class="ve-warn">You can try edits here, but only the teacher account (chungzhikai@gmail.com) can save them for students.</div>';
      }
      if (S.timed) html += '<div class="ve-warn">This recording replays your writing in time with the sound, so it cannot be cut or faded. You can mute parts, change the volume and hide the picture.</div>';
      html += '<div class="ve-card"><h3>Changes <span class="count">' + rows.length + '</span></h3>' +
        (rows.length ? '<ul class="ve-changes">' + rows.map(function (r) {
          var icon = r.kind === 'cut' ? '✂' : r.kind === 'mute' ? '🔇' : '⬛';
          return '<li class="ve-change" data-ve="change" data-s="' + r.s + '" data-e="' + r.e + '" title="Choose this part">' +
            '<span aria-hidden="true">' + icon + '</span><span><b>' + h(fmt(r.s)) + ' – ' + h(fmt(r.e)) + '</b><small>' + h(r.label) + ' · ' + h(fmt(r.e - r.s)) + '</small></span>' +
            '<button class="ve-btn" type="button" data-ve="jump" data-t="' + r.s + '" aria-label="Play from ' + h(fmt(r.s)) + '" title="Play from here">▶</button>' +
            '<button class="ve-btn" type="button" data-ve="drop" data-kind="' + r.kind + '" data-index="' + r.index + '" aria-label="Remove this change" title="Remove this change"' + (S.saving ? ' disabled' : '') + '>✕</button></li>';
        }).join('') + '</ul>'
          : '<p class="ve-note">Nothing changed yet. Drag across the timeline to choose a part, then press ✂ Cut, 🔇 Mute or ⬛ Hide picture. ⎮ Split makes pieces you can click.</p>') +
        '</div>';
      html += '<div class="ve-card"><h3>Sound</h3>' +
        '<div class="ve-slider-row"><input type="range" id="veVolume" min="25" max="300" step="5" value="' + Math.round(p.volume * 100) + '" aria-label="Volume of the whole lesson"' + (S.saving ? ' disabled' : '') + '>' +
        '<output id="veVolumeOut">' + Math.round(p.volume * 100) + '%</output></div>' +
        '<p class="ve-note" style="margin:6px 0 0">' + (p.volume > 1 ? 'Louder in the saved video (the preview here can only play up to 100%).' : p.volume < 1 ? 'Softer in the saved video.' : 'The whole lesson\u2019s volume.') + '</p>' +
        '<div class="ve-fades">' +
          '<label>Fade in<select class="ve-select" id="veFadeIn"' + (S.saving || S.timed ? ' disabled' : '') + '>' + FADES.map(function (f) { return '<option value="' + f + '"' + (f === p.fadeIn ? ' selected' : '') + '>' + (f ? f / 1000 + ' s' : 'Off') + '</option>'; }).join('') + '</select></label>' +
          '<label>Fade out<select class="ve-select" id="veFadeOut"' + (S.saving || S.timed ? ' disabled' : '') + '>' + FADES.map(function (f) { return '<option value="' + f + '"' + (f === p.fadeOut ? ' selected' : '') + '>' + (f ? f / 1000 + ' s' : 'Off') + '</option>'; }).join('') + '</select></label>' +
        '</div></div>';
      if (S.marks.length) {
        html += '<div class="ve-card"><h3>Questions in this lesson <span class="count">' + S.marks.length + '</span></h3><p class="ve-note" style="margin:0 0 6px">From the AI\u2019s reading. Click one to go there; <kbd>[</kbd> and <kbd>]</kbd> step between them. They move with your cuts when you save.</p>' +
          '<div style="display:flex;flex-wrap:wrap;gap:4px">' + S.marks.slice(0, 120).map(function (m) {
            var gone = !!Core.inRanges(p.cuts, m.t);
            return '<button class="ve-btn" type="button" data-ve="mark" data-t="' + m.t + '" style="min-height:28px;padding:0 8px;font-size:.74rem' + (gone ? ';opacity:.45;text-decoration:line-through' : '') + '" title="' + h((m.topic ? m.topic + ' · ' : '') + fmt(m.t) + (gone ? ' (cut)' : '')) + '">' + h(m.label) + '</button>';
          }).join('') + '</div></div>';
      }
      html += '<div class="ve-card"><h3>How Save works</h3><p class="ve-note" style="margin:0">Save makes the edited video in the cloud and puts it in place of this recording, so students see it everywhere: Polymath Online, the video page, Ans Key and the answer key\u2019s QR code. The original is kept safely, and <b>Restore original</b> brings it back at any time.</p></div>';
      $('veSide').innerHTML = html;
    }
    function paintFoot() {
      var p = plan(), sum = Core.summary(p, S.total);
      var status = Core.saveStatus(S.editDoc, Date.now());
      var unsaved = !Core.samePlan(p, S.saved);
      var html = '';
      if (S.saving || status.state === 'working') {
        var wait = status.state !== 'working' || !status.pct;
        html += '<div class="ve-progress"><div class="ve-summary"><b>Saving for students…</b> ' + h(status.state === 'working' ? status.words : 'Sending the edit') +
          '. You can close this window; the save carries on in the cloud.</div><div class="ve-bar' + (wait ? ' is-wait' : '') + '"><i style="width:' + (status.pct || 0) + '%"></i></div></div>';
      } else {
        html += '<div class="ve-summary">' + (S.error ? '<div class="ve-error">' + h(S.error) + '</div>'
          : S.done ? '<div class="ve-ok">' + h(S.done) + '</div>'
          : S.notice ? h(S.notice) + ' · ' + h(sum.words)
          : (unsaved ? '<b>Not saved yet.</b> ' : S.edited ? '<b>Students see this edit.</b> ' : '') + h(sum.words)) + '</div>';
      }
      var blocked = !S.file || !opts.canSave || S.saving || !S.total || status.state === 'working';
      if (S.edited && !S.saving) html += '<button class="ve-btn is-danger" type="button" data-ve="restore"' + (blocked ? ' disabled' : '') + ' title="Put the untouched recording back for students">↺ Restore original</button>';
      if (unsaved && !S.saving) html += '<button class="ve-btn" type="button" data-ve="discard" title="Go back to what students see now">Discard changes</button>';
      html += '<button class="ve-btn is-primary" type="button" data-ve="save"' + (blocked || !unsaved ? ' disabled' : '') + '>💾 Save for students</button>';
      $('veFoot').innerHTML = html;
    }
    function paintDraft() {
      var node = $('veDraft');
      if (!S.draftOffer) { node.innerHTML = ''; return; }
      node.innerHTML = '<div class="ve-draft"><span>You have unsaved edits to this video from ' + h(new Date(S.draftOffer.at).toLocaleString()) + '.</span>' +
        '<span class="ve-spacer"></span><button class="ve-btn is-primary" type="button" data-ve="draft-use">Carry on with them</button>' +
        '<button class="ve-btn" type="button" data-ve="draft-drop">Start from the saved video</button></div>';
    }
    function paintBadges() {
      var p = plan(), b = [];
      if (S.preview) b.push('<span class="ve-badge is-preview">👁 Preview: as students will see it</span>');
      else if (!Core.isEmptyPlan(p)) b.push('<span class="ve-badge">Original recording</span>');
      if (S.speed !== 1) b.push('<span class="ve-badge">' + S.speed + '×</span>');
      $('veBadges').innerHTML = b.join('');
      var pb = $('vePreviewBtn');
      pb.classList.toggle('is-on', S.preview);
      pb.setAttribute('aria-pressed', String(S.preview));
    }
    function paintLayer() {
      var node = $('veLayer');
      if (!S.layer) { node.innerHTML = ''; return; }
      var p = plan(), sum = Core.summary(p, S.total);
      var html = '<div class="ve-layer" data-ve="layer-back"><div class="ve-dialog" role="alertdialog" aria-modal="true">';
      if (S.layer === 'confirm') {
        var mins = Core.estimateMinutes(p, S.total, (S.editDoc && S.editDoc.bytes) || 0);
        html += '<h2>Save this edit for students?</h2>' +
          '<ul><li>' + h(sum.words) + '.</li>' +
          '<li>The video students watch becomes <b>' + h(fmt(sum.editedMs)) + '</b> long (recorded: ' + h(fmt(S.total)) + ').</li>' +
          '<li>It changes everywhere they watch it: Polymath Online, the video page, Ans Key and the answer key\u2019s QR code.</li>' +
          '<li>The AI\u2019s question timestamps move with the cuts.</li>' +
          '<li>The original stays safe. <b>Restore original</b> puts it back at any time.</li></ul>' +
          '<p class="ve-note">This takes about ' + plural(mins, 'minute', 'minutes') + '. You can close the editor while it works.</p>' +
          '<div class="ve-row"><button class="ve-btn" type="button" data-ve="layer-close">Keep editing</button>' +
          '<button class="ve-btn is-primary" type="button" data-ve="save-go">💾 Save for students</button></div>';
      } else if (S.layer === 'restore') {
        html += '<h2>Put the original recording back?</h2><p class="ve-note">Students will see the full recording again, as it was recorded (' + h(fmt(S.total)) + '). Your edit is forgotten, but you can make it again.</p>' +
          '<div class="ve-row"><button class="ve-btn" type="button" data-ve="layer-close">Cancel</button><button class="ve-btn is-primary" type="button" data-ve="restore-go">↺ Restore original</button></div>';
      } else if (S.layer === 'close') {
        html += '<h2>Close without saving?</h2><p class="ve-note">Your changes are not saved for students yet. They are kept on this device, and the editor offers them again next time.</p>' +
          '<div class="ve-row"><button class="ve-btn" type="button" data-ve="layer-close">Keep editing</button><button class="ve-btn is-primary" type="button" data-ve="close-go">Close</button></div>';
      } else if (S.layer === 'help') {
        var keys = [['Space', 'Play / pause'], ['← / →', 'Back / forward 1 s (Shift: 10 s)'], [', / .', 'Back / forward 0.1 s'], ['Home / End', 'Start / end'],
          ['S', 'Split at the playhead'], ['I / O', 'Choose from / to the playhead'], ['X or Delete', 'Cut the chosen part'], ['K', 'Keep only the chosen part'],
          ['Q / W', 'Trim the start / end at the playhead'], ['M', 'Mute the chosen part'], ['B', 'Hide the picture of the chosen part'], ['R', 'Put the chosen part back'],
          ['[ / ]', 'Previous / next question'], ['P', 'Preview the edit'], ['+ / − / 0', 'Zoom in / out / whole video'], ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'], ['Esc', 'Clear the choice, then close']];
        html += '<h2>Keyboard shortcuts</h2><div class="ve-help">' + keys.map(function (k) { return '<kbd>' + h(k[0]) + '</kbd><span>' + h(k[1]) + '</span>'; }).join('') + '</div>' +
          '<p class="ve-note" style="margin-top:12px">On the timeline: click to move the playhead and choose that piece, drag to choose a part, drag the blue handles to adjust it, Ctrl + scroll to zoom.</p>' +
          '<div class="ve-row"><button class="ve-btn is-primary" type="button" data-ve="layer-close">Got it</button></div>';
      }
      html += '</div></div>';
      node.innerHTML = html;
      var btn = node.querySelector('.ve-row .is-primary') || node.querySelector('.ve-row .ve-btn');
      if (btn) btn.focus();
    }
    function paint() {
      if (closed) return;
      paintLengths(); paintTools(); paintTimeline(); paintSide(); paintFoot(); paintDraft(); paintBadges(); paintLayer(); paintPlay();
    }

    /* ---------- Picture strip (best effort) ---------- */
    var thumbTimer = 0;
    function queueThumbs() {
      if (S.audioOnly || !$('veThumbs')) return;
      paintThumbs();
      clearTimeout(thumbTimer);
      thumbTimer = setTimeout(makeThumbs, 400);
    }
    function thumbTimes() {
      var w = trackWidth(), n = Math.max(1, Math.min(THUMB_MAX, Math.ceil(w / THUMB_W)));
      var step = span() / n, out = [];
      for (var i = 0; i < n; i++) out.push({ t: Math.round(S.view.from + step * (i + 0.5)), x: (i * w) / n, w: w / n });
      return out;
    }
    function thumbKey(t) { var q = Math.max(250, span() / 40); return Math.round(t / q) * q; }
    function paintThumbs() {
      var node = $('veThumbs'); if (!node) return;
      node.innerHTML = thumbTimes().map(function (k) {
        var url = S.thumbs[thumbKey(k.t)];
        return '<span class="ve-thumb" style="left:' + k.x.toFixed(1) + 'px;width:' + k.w.toFixed(1) + 'px' + (url ? ';background-image:url(' + url + ')' : '') + '"></span>';
      }).join('');
    }
    function makeThumbs() {
      if (thumbBusy || closed || !S.src || !S.total || S.thumbsFailed) return;
      var todo = thumbTimes().filter(function (k) { return !S.thumbs[thumbKey(k.t)]; });
      if (!todo.length) return;
      thumbBusy = true;
      if (!thumbVideo) {
        thumbVideo = document.createElement('video');
        thumbVideo.crossOrigin = 'anonymous'; thumbVideo.muted = true; thumbVideo.preload = 'auto'; thumbVideo.src = S.src;
      }
      var canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 90;
      var ctx = canvas.getContext('2d');
      var i = 0;
      function next() {
        if (closed || i >= todo.length) { thumbBusy = false; return; }
        var k = todo[i++], done = false;
        var timer = setTimeout(function () { if (!done) { done = true; thumbBusy = false; } }, 8000);
        var onSeek = function () {
          if (done) return; done = true; clearTimeout(timer);
          thumbVideo.removeEventListener('seeked', onSeek);
          try {
            ctx.drawImage(thumbVideo, 0, 0, 160, 90);
            S.thumbs[thumbKey(k.t)] = canvas.toDataURL('image/jpeg', 0.6);
            paintThumbs();
          } catch (e) { S.thumbsFailed = true; thumbBusy = false; return; }
          setTimeout(next, 30);
        };
        thumbVideo.addEventListener('seeked', onSeek);
        try { thumbVideo.currentTime = k.t / 1000; } catch (e) { done = true; thumbBusy = false; }
      }
      if (thumbVideo.readyState >= 1) next();
      else thumbVideo.addEventListener('loadedmetadata', next, { once: true });
    }

    /* ---------- The timeline's pointer ---------- */
    var drag = null;
    function onDown(e) {
      if (!S.total || e.button > 0) return;
      var handle = e.target.closest && e.target.closest('[data-handle]');
      var range = e.target.closest && e.target.closest('[data-ve="range"]');
      var mark = e.target.closest && e.target.closest('[data-ve="mark"]');
      if (mark) return;
      var t = tOf(e.clientX);
      if (range) { drag = { kind: 'range', x: e.clientX, s: Number(range.dataset.s), e: Number(range.dataset.e) }; }
      else if (handle) drag = { kind: handle.dataset.handle, x: e.clientX, moved: false };
      else drag = { kind: 'track', x: e.clientX, t: t, moved: false, shift: e.shiftKey };
      try { $('veTl').setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    }
    function onMove(e) {
      if (!drag) return;
      var t = tOf(e.clientX);
      if (Math.abs(e.clientX - drag.x) >= DRAG_PX) drag.moved = true;
      if (drag.kind === 'head') { seek(t); return; }
      if (drag.kind === 's' && S.sel) { S.sel = { s: Math.min(t, S.sel.e - 100), e: S.sel.e }; paintTimeline(); paintTools(); return; }
      if (drag.kind === 'e' && S.sel) { S.sel = { s: S.sel.s, e: Math.max(t, S.sel.s + 100) }; paintTimeline(); paintTools(); return; }
      if (drag.kind === 'track' && drag.moved) {
        var a = drag.shift && S.sel ? (Math.abs(drag.t - S.sel.s) < Math.abs(drag.t - S.sel.e) ? S.sel.e : S.sel.s) : drag.t;
        S.sel = { s: Math.min(a, t), e: Math.max(a, t) };
        paintTimeline(); paintTools();
        // Pull the view along at its edges.
        var r = $('veTrack').getBoundingClientRect();
        if (e.clientX > r.right - 12) scrollBy(span() * 0.03);
        else if (e.clientX < r.left + 12) scrollBy(-span() * 0.03);
      }
    }
    function onUp(e) {
      if (!drag) return;
      var d = drag; drag = null;
      var t = tOf(e.clientX);
      if (d.kind === 'range' && !d.moved) { setSel(d.s, d.e); seek(d.s); return; }
      if (d.kind === 'track' && !d.moved) {
        seek(t);
        if (d.shift && S.sel) { setSel(Math.min(S.sel.s, t), Math.max(S.sel.e, t)); return; }
        var pc = Core.pieceAt(plan(), S.total, t);
        // A click picks the piece when the timeline has been split or cut;
        // on a whole, untouched video it only moves the playhead.
        if (pc && (pc.e - pc.s) < S.total) setSel(pc.s, pc.e); else setSel(null);
        return;
      }
      paint();
    }
    var tl = $('veTl');
    tl.addEventListener('pointerdown', onDown);
    tl.addEventListener('pointermove', onMove);
    tl.addEventListener('pointerup', onUp);
    tl.addEventListener('pointercancel', function () { drag = null; });
    tl.addEventListener('wheel', function (e) {
      if (!S.total) return;
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomTo(span() * (e.deltaY > 0 ? 1.25 : 0.8), tOf(e.clientX)); }
      else if (span() < S.total && (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey)) { e.preventDefault(); scrollBy(((e.deltaX || e.deltaY) / trackWidth()) * span()); }
    }, { passive: false });
    $('veRuler').addEventListener('click', function (e) { seek(tOf(e.clientX)); });
    // The overview bar: click or drag the view window.
    var navDrag = null;
    $('veNav').addEventListener('pointerdown', function (e) {
      var r = $('veNav').getBoundingClientRect();
      var t = ((e.clientX - r.left) / r.width) * S.total;
      navDrag = { x: e.clientX, from: S.view.from };
      if (!(e.target && e.target.id === 'veNavView')) { var sp = span(); var from = Math.max(0, Math.min(S.total - sp, t - sp / 2)); S.view = { from: from, to: from + sp }; navDrag.from = from; paintTimeline(); }
      try { $('veNav').setPointerCapture(e.pointerId); } catch (err) {}
    });
    $('veNav').addEventListener('pointermove', function (e) {
      if (!navDrag) return;
      var r = $('veNav').getBoundingClientRect(), sp = span();
      var from = Math.max(0, Math.min(S.total - sp, navDrag.from + ((e.clientX - navDrag.x) / r.width) * S.total));
      S.view = { from: from, to: from + sp };
      paintTimeline();
    });
    $('veNav').addEventListener('pointerup', function () { navDrag = null; });

    /* ---------- Buttons and fields ---------- */
    function close(force) {
      if (!force && !S.saving && !Core.samePlan(plan(), S.saved)) { S.layer = 'close'; paintLayer(); return; }
      closed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(thumbTimer);
      if (unsub) try { unsub(); } catch (e) {}
      try { video.pause(); video.removeAttribute('src'); video.load(); } catch (e) {}
      if (thumbVideo) try { thumbVideo.removeAttribute('src'); thumbVideo.load(); } catch (e) {}
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
      back.remove();
      document.body.style.overflow = '';
      if (opts.onClose) try { opts.onClose({ saving: S.saving }); } catch (e) {}
    }
    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ve]');
      if (!b) return;
      var a = b.dataset.ve;
      if (a === 'layer-back' && e.target !== b) return;
      S.done = '';
      switch (a) {
        case 'close': close(false); break;
        case 'close-go': close(true); break;
        case 'play': togglePlay(); break;
        case 'home': seek(0); break;
        case 'end': seek(S.total); break;
        case 'back1': seek(now() - 1000); break;
        case 'back10': seek(now() - 10000); break;
        case 'fwd1': seek(now() + 1000); break;
        case 'fwd10': seek(now() + 10000); break;
        case 'preview': S.preview = !S.preview; if (!S.preview) { video.muted = false; video.volume = 1; } paint(); break;
        case 'tool': tool(b.dataset.tool); break;
        case 'undo': undo(); break;
        case 'redo': redo(); break;
        case 'clearsel': setSel(null); break;
        case 'playsel': if (S.sel) { seek(S.sel.s); var stopAt = S.sel.e; var pp = video.play(); if (pp && pp.catch) pp.catch(function () {}); var watch = function () { if (now() >= stopAt) { video.pause(); video.removeEventListener('timeupdate', watch); } }; video.addEventListener('timeupdate', watch); } break;
        case 'zoomin': zoomTo(span() / 2, now()); break;
        case 'zoomout': zoomTo(span() * 2, now()); break;
        case 'fit': S.view = { from: 0, to: S.total }; paintTimeline(); break;
        case 'help': S.layer = 'help'; paintLayer(); break;
        case 'mark': case 'jump': seek(Number(b.dataset.t)); keepHeadInView(); break;
        case 'change': setSel(Number(b.dataset.s), Number(b.dataset.e)); seek(Number(b.dataset.s)); keepHeadInView(); break;
        case 'drop': e.stopPropagation(); push(Core.removeChange(plan(), b.dataset.kind, Number(b.dataset.index)), 'Change removed.'); break;
        case 'save': S.layer = Core.isEmptyPlan(plan()) && S.edited ? 'restore' : 'confirm'; paintLayer(); break;
        case 'save-go': startSave(); break;
        case 'restore': S.layer = 'restore'; paintLayer(); break;
        case 'restore-go': startRestore(); break;
        case 'discard': S.history.push(Core.clonePlan(S.saved)); dropDraft(); S.notice = 'Back to what students see now.'; paint(); break;
        case 'draft-use': S.history.push(S.draftOffer.plan); S.draftOffer = null; S.notice = 'Your unsaved edits are back.'; paint(); break;
        case 'draft-drop': S.draftOffer = null; dropDraft(); paint(); break;
        case 'layer-close': case 'layer-back': S.layer = ''; paintLayer(); break;
      }
    });
    box.addEventListener('input', function (e) {
      if (e.target.id === 'veVolume') { $('veVolumeOut').textContent = e.target.value + '%'; }
      if (e.target.id === 'veZoom' && S.total) {
        var max = Math.log(S.total / minSpan());
        zoomTo(S.total / Math.exp((Number(e.target.value) / 100) * max), now());
      }
    });
    box.addEventListener('change', function (e) {
      var id = e.target.id;
      if (id === 'veVolume') push(Core.setValue(plan(), 'volume', Number(e.target.value) / 100), 'Volume ' + e.target.value + '%.');
      else if (id === 'veFadeIn') push(Core.setValue(plan(), 'fadeIn', Number(e.target.value)), Number(e.target.value) ? 'Fades in.' : 'No fade in.');
      else if (id === 'veFadeOut') push(Core.setValue(plan(), 'fadeOut', Number(e.target.value)), Number(e.target.value) ? 'Fades out.' : 'No fade out.');
      else if (id === 'veSpeed') { S.speed = Number(e.target.value) || 1; paintPlay(); paintBadges(); }
      else if ((id === 'veSelS' || id === 'veSelE') && S.sel) {
        var v = Core.parseTime(e.target.value);
        if (!isFinite(v)) { S.error = 'Type a time like 12:04 or 1:02:09.5.'; paintFoot(); paintTools(); return; }
        S.error = '';
        // A start typed past the end (or an end before the start) moves the
        // whole choice, keeping its length.
        var len = S.sel.e - S.sel.s;
        if (id === 'veSelS') { if (v < S.sel.e - 100) setSel(v, S.sel.e); else setSel(v, v + len); }
        else { if (v > S.sel.s + 100) setSel(S.sel.s, v); else setSel(Math.max(0, v - len), v); }
        seek(S.sel ? S.sel.s : v);
      }
    });

    /* ---------- Keys ---------- */
    function onKey(e) {
      if (closed) return;
      var typing = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA');
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        if (typing) { e.target.blur(); return; }
        if (S.layer) { S.layer = ''; paintLayer(); }
        else if (S.sel) setSel(null);
        else close(false);
        return;
      }
      if (S.layer || typing) return;
      var k = e.key, mod = e.ctrlKey || e.metaKey;
      var handled = true;
      if (mod && (k === 'z' || k === 'Z')) { if (e.shiftKey) redo(); else undo(); }
      else if (mod && (k === 'y' || k === 'Y')) redo();
      else if (mod) handled = false;
      else if (k === ' ' || k === 'Spacebar') togglePlay();
      else if (k === 'ArrowLeft') seek(now() - (e.shiftKey ? 10000 : 1000));
      else if (k === 'ArrowRight') seek(now() + (e.shiftKey ? 10000 : 1000));
      else if (k === ',') seek(now() - 100);
      else if (k === '.') seek(now() + 100);
      else if (k === 'Home') seek(0);
      else if (k === 'End') seek(S.total);
      else if (k === 's' || k === 'S') tool('split');
      else if (k === 'i' || k === 'I') setSel(now(), S.sel ? Math.max(S.sel.e, now() + 100) : Math.min(S.total, now() + 5000));
      else if (k === 'o' || k === 'O') setSel(S.sel ? Math.min(S.sel.s, now() - 100) : Math.max(0, now() - 5000), now());
      else if (k === 'x' || k === 'X' || k === 'Delete' || k === 'Backspace') { if (!S.timed) tool('cut'); }
      else if (k === 'k' || k === 'K') { if (!S.timed) tool('keep'); }
      else if (k === 'q' || k === 'Q') { if (!S.timed) tool('trimstart'); }
      else if (k === 'w' || k === 'W') { if (!S.timed) tool('trimend'); }
      else if (k === 'm' || k === 'M') tool('mute');
      else if ((k === 'b' || k === 'B') && !S.audioOnly) tool('blank');
      else if (k === 'r' || k === 'R') tool('restore');
      else if (k === 'p' || k === 'P') { S.preview = !S.preview; if (!S.preview) { video.muted = false; video.volume = 1; } paint(); }
      else if (k === '+' || k === '=') zoomTo(span() / 2, now());
      else if (k === '-' || k === '_') zoomTo(span() * 2, now());
      else if (k === '0') { S.view = { from: 0, to: S.total }; paintTimeline(); }
      else if (k === '?') { S.layer = 'help'; paintLayer(); }
      else if (k === ']' || k === '[') {
        var t = now(), list = S.marks.map(function (m) { return m.t; });
        var to = k === ']' ? list.filter(function (x) { return x > t + 300; })[0] : list.filter(function (x) { return x < t - 300; }).pop();
        if (to != null) { seek(to); keepHeadInView(); }
      }
      else handled = false;
      if (handled) { e.preventDefault(); e.stopPropagation(); }
    }
    document.addEventListener('keydown', onKey, true);
    var resizeTimer = 0;
    function onResize() { clearTimeout(resizeTimer); resizeTimer = setTimeout(paintTimeline, 120); }
    window.addEventListener('resize', onResize);

    /* ---------- Start ---------- */
    if (!S.file) { $('veLoading').textContent = 'This video cannot be edited here.'; S.src = S.url; video.src = S.url; }
    listen();
    paint();
    rafId = requestAnimationFrame(tick);
    setTimeout(function () { var b = $('vePlay'); if (b) b.focus(); }, 50);

    // For tests and the console.
    var api = {
      state: S, plan: plan, close: close, tool: tool, seek: seek, setSel: setSel, undo: undo, redo: redo,
      setTotal: setTotal, save: startSave, restore: startRestore, paint: paint, el: back
    };
    window.__polymathVideoEditor = api;
    return api;
  }

  window.PolymathVideoEditor = { open: open, version: Core.VERSION };
})();
