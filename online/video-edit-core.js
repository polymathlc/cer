/* ✂️ Polymath Online — the lesson video editor's rules (v1.34.0).
 *
 * Zhi Kai, 19 Dec 2026: "In the Polymath Online interface at
 * https://polymathlc.com.sg/online, add a built-in editor under Video
 * Recording so I can edit recordings. Give the editor useful video-editing
 * functions. Once I click Save, automatically update the edited recording for
 * all students."
 *
 * An edit is a PLAN on the original recording's clock (ms):
 *   cuts   [[start, end], …]   taken out of the video
 *   mutes  [[start, end], …]   sound silenced
 *   blanks [[start, end], …]   picture hidden (black)
 *   volume 0.25 – 3            the whole lesson louder or softer
 *   fadeIn / fadeOut  ms       0 – 3000
 *   splits [t, …]              where the teacher split the timeline into
 *                              pieces (editor only; never sent)
 * Save sends the plan to Ans Key's ansKeyLessonEdit, which renders it from
 * the untouched original and writes it over the lesson file itself (the same
 * download link), so students everywhere get the edit. The plan is always on
 * the ORIGINAL clock, so opening the editor again shows what was cut and can
 * put it back.
 *
 * Pure: no DOM, no Firebase. video-editor.js is the screen;
 * tools/video-editor-tests.mjs tests this file.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PolymathVideoEditCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.0';
  var BUCKET = 'mathgen--app.firebasestorage.app';
  var STORAGE_HOST = 'firebasestorage.googleapis.com';
  var LESSON_NAME_RE = /^pdf-annotator\/(lesson-[A-Za-z0-9_-]{3,140})\.(webm|mp4|m4a|ogg)$/;
  var ENDPOINT = 'https://us-central1-mathgen--app.cloudfunctions.net/ansKeyLessonEdit';
  var MIN_KEEP_MS = 1000;
  var MIN_PIECE_MS = 200;
  var MAX_RANGES = 300;
  var VOLUME_MIN = 0.25;
  var VOLUME_MAX = 3;
  var FADE_MAX = 3000;
  var HISTORY_MAX = 120;
  var TOOLS = ['cut', 'keep', 'mute', 'blank', 'restore', 'unmute', 'unblank', 'uncut'];

  function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function str(v) { return v == null ? '' : String(v); }

  /* ================= Which videos can be edited ================= */
  /* A Firebase download link to a lesson video Ans Key saved → { name, key,
     ext }, or null for anything else (a YouTube link, a Dropbox file, a
     worksheet PDF). `key` names the edit (onlineVideoEdits/{key}) the same
     way the server does. */
  function lessonFile(url) {
    var u;
    try { u = new URL(str(url)); } catch (e) { return null; }
    if (u.protocol !== 'https:' || u.hostname !== STORAGE_HOST) return null;
    var m = /^\/v0\/b\/([^/]+)\/o\/([^/]+)$/.exec(u.pathname);
    if (!m) return null;
    var bucket, name;
    try { bucket = decodeURIComponent(m[1]); name = decodeURIComponent(m[2]); } catch (e) { return null; }
    if (bucket !== BUCKET) return null;
    var n = LESSON_NAME_RE.exec(name);
    if (!n || /\.part-\d+$/.test(name)) return null;
    return { name: name, key: n[1], ext: n[2], audioOnly: n[2] === 'm4a' || n[2] === 'ogg' };
  }
  // The same file whatever token a copy of its link carries.
  function sameFile(a, b) {
    var x = lessonFile(a), y = lessonFile(b);
    return !!(x && y && x.name === y.name);
  }

  /* ================= Ranges ================= */
  // In order, inside [0, total], touching or overlapping ones joined.
  function cleanRanges(list, total) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (r) {
      var s, e;
      if (Array.isArray(r)) { s = num(r[0], NaN); e = num(r[1], NaN); }
      else if (r && typeof r === 'object') { s = num(r.s, NaN); e = num(r.e, NaN); }
      if (!isFinite(s) || !isFinite(e)) return;
      var lo = Math.min(s, e), hi = Math.max(s, e);
      s = Math.round(Math.max(0, lo));
      e = Math.round(Math.max(0, hi));
      if (total > 0) { s = Math.min(s, total); e = Math.min(e, total); }
      if (e - s >= 1) out.push([s, e]);
    });
    out.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var merged = [];
    out.forEach(function (r) {
      var last = merged[merged.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else merged.push([r[0], r[1]]);
    });
    return merged.slice(0, MAX_RANGES);
  }
  function addRange(list, s, e, total) { return cleanRanges((list || []).concat([[s, e]]), total); }
  function subtractRange(list, s, e) {
    var out = [];
    (list || []).forEach(function (r) {
      if (r[1] <= s || r[0] >= e) { out.push([r[0], r[1]]); return; }
      if (r[0] < s) out.push([r[0], s]);
      if (r[1] > e) out.push([e, r[1]]);
    });
    return out.filter(function (r) { return r[1] - r[0] >= 1; });
  }
  function inRanges(list, t) {
    for (var i = 0; i < (list || []).length; i++) if (t >= list[i][0] && t < list[i][1]) return list[i];
    return null;
  }
  function totalOf(list) { return (list || []).reduce(function (n, r) { return n + (r[1] - r[0]); }, 0); }

  /* ================= The plan ================= */
  function emptyPlan() { return { cuts: [], mutes: [], blanks: [], volume: 1, fadeIn: 0, fadeOut: 0, splits: [] }; }
  function clonePlan(p) {
    p = p || emptyPlan();
    return {
      cuts: (p.cuts || []).map(function (r) { return [r[0], r[1]]; }),
      mutes: (p.mutes || []).map(function (r) { return [r[0], r[1]]; }),
      blanks: (p.blanks || []).map(function (r) { return [r[0], r[1]]; }),
      volume: num(p.volume, 1), fadeIn: num(p.fadeIn, 0), fadeOut: num(p.fadeOut, 0),
      splits: (p.splits || []).slice()
    };
  }
  /* Any plan (stored {s, e} ranges, a draft, a request) made tidy for this
     video. Splits are kept inside the video and away from its ends. */
  function normalizePlan(p, total) {
    p = p || {};
    var vol = Math.round(clamp(num(p.volume, 1), VOLUME_MIN, VOLUME_MAX) * 100) / 100;
    var splits = (Array.isArray(p.splits) ? p.splits : []).map(function (t) { return Math.round(num(t, -1)); })
      .filter(function (t) { return t > 0 && (!(total > 0) || t < total); });
    splits = splits.filter(function (t, i) { return splits.indexOf(t) === i; }).sort(function (a, b) { return a - b; });
    return {
      cuts: cleanRanges(p.cuts, total),
      mutes: cleanRanges(p.mutes, total),
      blanks: cleanRanges(p.blanks, total),
      volume: vol,
      fadeIn: Math.round(clamp(num(p.fadeIn, 0), 0, FADE_MAX)),
      fadeOut: Math.round(clamp(num(p.fadeOut, 0), 0, FADE_MAX)),
      splits: splits.slice(0, MAX_RANGES)
    };
  }
  function isEmptyPlan(p) {
    p = p || {};
    return !(p.cuts || []).length && !(p.mutes || []).length && !(p.blanks || []).length &&
      num(p.volume, 1) === 1 && !num(p.fadeIn, 0) && !num(p.fadeOut, 0);
  }
  // Two plans that would make the same video (splits do not count).
  function samePlan(a, b) {
    var x = normalizePlan(a, 0), y = normalizePlan(b, 0);
    return JSON.stringify([x.cuts, x.mutes, x.blanks, x.volume, x.fadeIn, x.fadeOut]) ===
      JSON.stringify([y.cuts, y.mutes, y.blanks, y.volume, y.fadeIn, y.fadeOut]);
  }
  // What Save sends: plain arrays, no splits.
  function planForRequest(p, total) {
    var n = normalizePlan(p, total);
    return { cuts: n.cuts, mutes: n.mutes, blanks: n.blanks, volume: n.volume, fadeIn: n.fadeIn, fadeOut: n.fadeOut };
  }

  /* ================= What stays, and the two clocks ================= */
  function keepRanges(p, total) {
    var cuts = cleanRanges(p && p.cuts, total);
    var keep = [], at = 0;
    cuts.forEach(function (c) { if (c[0] > at) keep.push([at, c[0]]); at = Math.max(at, c[1]); });
    if (total > at) keep.push([at, total]);
    return keep.filter(function (k) { return k[1] - k[0] >= MIN_PIECE_MS; });
  }
  function editedLength(p, total) { return totalOf(keepRanges(p, total)); }
  // Original clock → edited clock (-1 when the moment was cut).
  function toEdited(p, total, t) {
    var keep = keepRanges(p, total), off = 0;
    for (var i = 0; i < keep.length; i++) {
      if (t < keep[i][0]) return -1;
      if (t <= keep[i][1]) return off + (t - keep[i][0]);
      off += keep[i][1] - keep[i][0];
    }
    return -1;
  }
  // Edited clock → original clock.
  function toOriginal(p, total, t) {
    var keep = keepRanges(p, total), off = 0;
    for (var i = 0; i < keep.length; i++) {
      var len = keep[i][1] - keep[i][0];
      if (t <= off + len) return keep[i][0] + Math.max(0, t - off);
      off += len;
    }
    return keep.length ? keep[keep.length - 1][1] : 0;
  }
  /* While previewing the edit: where to play from when the playhead is at
     `t`. In a cut, the end of the cut (or null at the very end). */
  function playFrom(p, total, t) {
    var c = inRanges(cleanRanges(p && p.cuts, total), t);
    if (!c) return t;
    return c[1] >= total - 50 ? null : c[1];
  }
  /* The pieces the timeline shows: every split and every cut edge is a
     border; each piece is kept or cut. */
  function pieces(p, total) {
    if (!(total > 0)) return [];
    var cuts = cleanRanges(p && p.cuts, total);
    var edges = [0, total];
    cuts.forEach(function (c) { edges.push(c[0], c[1]); });
    (p && p.splits || []).forEach(function (t) { if (t > 0 && t < total) edges.push(t); });
    edges = edges.map(Math.round).sort(function (a, b) { return a - b; }).filter(function (t, i, all) { return i === 0 || t !== all[i - 1]; });
    var out = [];
    for (var i = 0; i < edges.length - 1; i++) {
      var s = edges[i], e = edges[i + 1];
      if (e - s < 1) continue;
      out.push({ s: s, e: e, cut: !!inRanges(cuts, (s + e) / 2) });
    }
    return out;
  }
  function pieceAt(p, total, t) {
    var list = pieces(p, total);
    for (var i = 0; i < list.length; i++) if (t >= list[i].s && t < list[i].e) return list[i];
    return list.length ? list[list.length - 1] : null;
  }

  /* ================= The tools ================= */
  /* One tool on the range [s, e] of the original clock. Returns a NEW plan.
       cut      take it out          keep    keep only it (cut the rest)
       mute     silence it           blank   hide its picture
       uncut / unmute / unblank      put that back
       restore  put everything back in it (cuts, mutes and blanks) */
  function applyTool(p, tool, s, e, total) {
    var plan = clonePlan(p);
    if (TOOLS.indexOf(tool) < 0) return plan;
    s = Math.max(0, Math.round(Math.min(s, e))); e = Math.round(Math.max(s, e));
    if (total > 0) { s = Math.min(s, total); e = Math.min(e, total); }
    if (e - s < 1 && tool !== 'keep') return plan;
    if (tool === 'cut') plan.cuts = addRange(plan.cuts, s, e, total);
    else if (tool === 'keep') {
      if (e - s < 1) return plan;
      var cuts = plan.cuts.slice();
      if (s > 0) cuts.push([0, s]);
      if (total > e) cuts.push([e, total]);
      plan.cuts = cleanRanges(cuts, total);
    }
    else if (tool === 'mute') plan.mutes = addRange(plan.mutes, s, e, total);
    else if (tool === 'blank') plan.blanks = addRange(plan.blanks, s, e, total);
    else if (tool === 'uncut') plan.cuts = subtractRange(plan.cuts, s, e);
    else if (tool === 'unmute') plan.mutes = subtractRange(plan.mutes, s, e);
    else if (tool === 'unblank') plan.blanks = subtractRange(plan.blanks, s, e);
    else if (tool === 'restore') {
      plan.cuts = subtractRange(plan.cuts, s, e);
      plan.mutes = subtractRange(plan.mutes, s, e);
      plan.blanks = subtractRange(plan.blanks, s, e);
    }
    return plan;
  }
  function split(p, t, total) {
    var plan = clonePlan(p);
    t = Math.round(t);
    if (!(t > 0) || (total > 0 && t >= total)) return plan;
    if (plan.splits.indexOf(t) < 0) plan.splits.push(t);
    plan.splits.sort(function (a, b) { return a - b; });
    return plan;
  }
  function unsplit(p, t) {
    var plan = clonePlan(p);
    plan.splits = plan.splits.filter(function (x) { return Math.abs(x - t) > 5; });
    return plan;
  }
  // Trim: everything before / after the playhead goes.
  function trimStart(p, t, total) { return t > 0 ? applyTool(p, 'cut', 0, t, total) : clonePlan(p); }
  function trimEnd(p, t, total) { return total > t ? applyTool(p, 'cut', t, total, total) : clonePlan(p); }
  function setValue(p, field, value) {
    var plan = clonePlan(p);
    if (field === 'volume') plan.volume = Math.round(clamp(num(value, 1), VOLUME_MIN, VOLUME_MAX) * 100) / 100;
    else if (field === 'fadeIn' || field === 'fadeOut') plan[field] = Math.round(clamp(num(value, 0), 0, FADE_MAX));
    return plan;
  }
  // Takes one change out of the list (the ✕ beside it).
  function removeChange(p, kind, index) {
    var plan = clonePlan(p);
    var key = kind === 'cut' ? 'cuts' : kind === 'mute' ? 'mutes' : kind === 'blank' ? 'blanks' : '';
    if (key && plan[key][index]) plan[key].splice(index, 1);
    return plan;
  }

  /* Is the plan one Save can make? Returns '' or the reason it cannot. */
  function problem(p, total, opts) {
    opts = opts || {};
    var plan = normalizePlan(p, total);
    if (!(total > 0)) return 'The length of this video is still being read.';
    if (editedLength(plan, total) < MIN_KEEP_MS) return 'The edit cuts the whole video. Keep at least one second.';
    if (opts.timed && (plan.cuts.length || plan.fadeIn || plan.fadeOut)) {
      return 'This recording replays your writing in time with the sound, so it cannot be shortened or faded. You can still change the sound and hide the picture.';
    }
    if (opts.audioOnly && plan.blanks.length) return 'This recording has no picture to hide.';
    return '';
  }

  /* ================= What the screen says ================= */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  // 0:07, 12:04, 1:02:09 — with tenths when asked (12:04.3).
  function formatTime(ms, tenths) {
    ms = Math.max(0, Math.round(num(ms, 0)));
    var whole = Math.floor(ms / 1000), h = Math.floor(whole / 3600), m = Math.floor((whole % 3600) / 60), s = whole % 60;
    var out = (h ? h + ':' + pad(m) : String(m)) + ':' + pad(s);
    if (tenths) out += '.' + Math.floor((ms % 1000) / 100);
    return out;
  }
  // '1:02:09', '12:04.5', '75', '75.5' → ms, or NaN.
  function parseTime(text) {
    var s = str(text).trim();
    if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(s)) return NaN;
    var parts = s.split(':'), secs = 0;
    for (var i = 0; i < parts.length; i++) {
      var v = Number(parts[i]);
      if (i > 0 && v >= 60) return NaN;
      secs = secs * 60 + v;
    }
    return Math.round(secs * 1000);
  }
  // "Cut 3 parts (4:12) · Muted 1 · Picture hidden 2 · Louder (150%)"
  function summary(p, total) {
    var plan = normalizePlan(p, total);
    var bits = [];
    if (plan.cuts.length) bits.push('Cut ' + plan.cuts.length + (plan.cuts.length === 1 ? ' part' : ' parts') + ' (' + formatTime(totalOf(plan.cuts)) + ')');
    if (plan.mutes.length) bits.push('Muted ' + plan.mutes.length);
    if (plan.blanks.length) bits.push('Picture hidden ' + plan.blanks.length);
    if (plan.volume !== 1) bits.push((plan.volume > 1 ? 'Louder' : 'Softer') + ' (' + Math.round(plan.volume * 100) + '%)');
    if (plan.fadeIn) bits.push('Fade in ' + (plan.fadeIn / 1000) + ' s');
    if (plan.fadeOut) bits.push('Fade out ' + (plan.fadeOut / 1000) + ' s');
    return {
      originalMs: total, editedMs: editedLength(plan, total), changed: !isEmptyPlan(plan),
      words: bits.length ? bits.join(' · ') : 'No changes yet'
    };
  }
  /* The changes as rows for the list beside the timeline, in time order:
     { kind, index, s, e, label }. */
  function changeRows(p, total) {
    var plan = normalizePlan(p, total), rows = [];
    plan.cuts.forEach(function (r, i) { rows.push({ kind: 'cut', index: i, s: r[0], e: r[1], label: 'Cut' }); });
    plan.mutes.forEach(function (r, i) { rows.push({ kind: 'mute', index: i, s: r[0], e: r[1], label: 'Muted' }); });
    plan.blanks.forEach(function (r, i) { rows.push({ kind: 'blank', index: i, s: r[0], e: r[1], label: 'Picture hidden' }); });
    return rows.sort(function (a, b) { return a.s - b.s || a.e - b.e; });
  }
  /* Ruler ticks for a view of [from, to] ms drawn `width` px wide: a step
     that leaves at least ~70 px between labels. */
  var STEPS = [100, 250, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 600000, 900000, 1800000, 3600000];
  function ticks(from, to, width) {
    var span = Math.max(1, to - from), px = Math.max(1, width);
    var step = STEPS[STEPS.length - 1];
    for (var i = 0; i < STEPS.length; i++) if ((STEPS[i] / span) * px >= 70) { step = STEPS[i]; break; }
    var out = [];
    for (var t = Math.ceil(from / step) * step; t <= to && out.length < 400; t += step) {
      out.push({ t: t, x: ((t - from) / span) * px, label: formatTime(t, step < 1000) });
    }
    return { step: step, list: out };
  }
  /* The AI's question timestamps on the ORIGINAL clock: the copy the server
     kept before the first edit when there is one, the live ones otherwise. */
  function marksForTimeline(marksDoc, editDoc, recIds, total) {
    var out = [], seen = {};
    (recIds || []).forEach(function (rec) {
      var orig = editDoc && editDoc.marksOriginal && editDoc.marksOriginal[rec];
      var src = orig && Array.isArray(orig.marks) ? orig.marks : (marksDoc && marksDoc[rec] && Array.isArray(marksDoc[rec].marks) ? marksDoc[rec].marks : []);
      src.forEach(function (m) {
        var t = Math.round(num(m && m.t, -1)), q = Math.floor(num(m && m.q, 0));
        if (!(t >= 0) || q < 1 || (total > 0 && t > total)) return;
        var part = str(m.part).replace(/[()\s]/g, '').toLowerCase();
        var label = 'Q' + q + (/^[a-h]$|^(?:i{1,3}|iv|v|vi)$/.test(part) ? '(' + part + ')' : '');
        if (seen[label]) return;
        seen[label] = true;
        out.push({ t: t, label: label, topic: str(m.topic).slice(0, 60) });
      });
    });
    return out.sort(function (a, b) { return a.t - b.t; }).slice(0, 300);
  }
  /* Roughly how long Save takes, in minutes, for the words under the
     button: sound-only saves copy the picture; anything else is re-made at
     about three times playing speed, plus the copy each way. */
  function estimateMinutes(p, total, bytes) {
    var plan = normalizePlan(p, total);
    var mb = Math.max(1, num(bytes, 0) / (1024 * 1024));
    var transfer = mb / 60 / 60 * 2;   // ~60 MB/s each way
    var soundOnly = !plan.cuts.length && !plan.blanks.length && !plan.fadeIn && !plan.fadeOut;
    var render = soundOnly ? (total / 1000) / 600 / 60 : editedLength(plan, total) / 1000 / 3 / 60;
    return Math.max(1, Math.ceil(transfer + render + 0.3));
  }
  /* The editor's state of a save, from onlineVideoEdits/{key}:
     { state: 'idle'|'working'|'done'|'restored'|'failed', pct, words }. */
  function saveStatus(doc, now) {
    var d = doc && typeof doc === 'object' ? doc : null;
    if (!d || !d.state) return { state: 'idle', pct: 0, words: '' };
    var t = num(now, Date.now());
    if (d.state === 'working') {
      if (t - num(d.startedAt, 0) > 65 * 60 * 1000) return { state: 'failed', pct: 0, words: 'The last save stopped part-way. The lesson is unchanged; save again.' };
      var stage = d.stage === 'download' ? 'Getting the original' : d.stage === 'upload' ? 'Sending it to students' : d.stage === 'restore' ? 'Putting the original back' : 'Making the edited video';
      var pct = Math.max(0, Math.min(100, Math.round(num(d.pct, 0))));
      return { state: 'working', pct: pct, words: stage + (d.stage === 'render' || !d.stage ? ' · ' + pct + '%' : '') };
    }
    if (d.state === 'done') return { state: 'done', pct: 100, words: 'Saved ' + (d.at ? new Date(num(d.at, 0)).toLocaleString() : '') + '. Students see the edited video.' };
    if (d.state === 'restored') return { state: 'restored', pct: 100, words: 'The original video is back for students.' };
    if (d.state === 'failed') return { state: 'failed', pct: 0, words: str(d.error) || 'The last save did not go through. The lesson is unchanged.' };
    return { state: 'idle', pct: 0, words: '' };
  }
  // A plan stored by the server ({s, e} ranges) as the editor's plan.
  function planFromStored(stored, total) {
    if (!stored || typeof stored !== 'object') return emptyPlan();
    return normalizePlan({ cuts: stored.cuts, mutes: stored.mutes, blanks: stored.blanks, volume: stored.volume, fadeIn: stored.fadeIn, fadeOut: stored.fadeOut }, total);
  }

  /* ================= Undo and redo ================= */
  function createHistory(plan) {
    var past = [], future = [], present = clonePlan(plan);
    return {
      get: function () { return clonePlan(present); },
      push: function (next) {
        if (JSON.stringify(next) === JSON.stringify(present)) return false;
        past.push(present);
        if (past.length > HISTORY_MAX) past.shift();
        present = clonePlan(next);
        future = [];
        return true;
      },
      undo: function () { if (!past.length) return false; future.push(present); present = past.pop(); return true; },
      redo: function () { if (!future.length) return false; past.push(present); present = future.pop(); return true; },
      canUndo: function () { return past.length > 0; },
      canRedo: function () { return future.length > 0; },
      reset: function (plan2) { past = []; future = []; present = clonePlan(plan2); }
    };
  }

  /* The draft kept on this device while editing, so a closed tab loses
     nothing: localStorage key and its checked contents. */
  function draftKey(key) { return 'polymathOnline.videoEdit.' + str(key); }
  function readDraft(text, total) {
    try {
      var d = JSON.parse(text);
      if (!d || typeof d !== 'object' || !d.plan) return null;
      return { plan: normalizePlan(d.plan, total), at: num(d.at, 0), base: d.base && typeof d.base === 'object' ? normalizePlan(d.base, total) : emptyPlan() };
    } catch (e) { return null; }
  }

  return {
    VERSION: VERSION, ENDPOINT: ENDPOINT, MIN_KEEP_MS: MIN_KEEP_MS, VOLUME_MIN: VOLUME_MIN, VOLUME_MAX: VOLUME_MAX, FADE_MAX: FADE_MAX, TOOLS: TOOLS,
    lessonFile: lessonFile, sameFile: sameFile,
    cleanRanges: cleanRanges, addRange: addRange, subtractRange: subtractRange, inRanges: inRanges, totalOf: totalOf,
    emptyPlan: emptyPlan, clonePlan: clonePlan, normalizePlan: normalizePlan, isEmptyPlan: isEmptyPlan, samePlan: samePlan, planForRequest: planForRequest,
    keepRanges: keepRanges, editedLength: editedLength, toEdited: toEdited, toOriginal: toOriginal, playFrom: playFrom,
    pieces: pieces, pieceAt: pieceAt,
    applyTool: applyTool, split: split, unsplit: unsplit, trimStart: trimStart, trimEnd: trimEnd, setValue: setValue, removeChange: removeChange,
    problem: problem, formatTime: formatTime, parseTime: parseTime, summary: summary, changeRows: changeRows, ticks: ticks,
    marksForTimeline: marksForTimeline, estimateMinutes: estimateMinutes, saveStatus: saveStatus, planFromStored: planFromStored,
    createHistory: createHistory, draftKey: draftKey, readDraft: readDraft
  };
});
