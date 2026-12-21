/*
  FAMILY CHILD SWITCHER — one parent login, several children  (v1.0.0)
  ======================================================================
  Zhi Kai, 21 Dec 2026: a parent (Wen Qi) wrote "In the polymath app, under my
  account, I can only see Louis's class… how can she see both Louis and Miya's
  student portal together using her account?"

  An approved account's record (studentAccess/{uid}, written by the enrolment
  pop-up and the /student admin) already lists every child:
      children: [{ name, level: 'P1'…'S5' | 'Other', subjects: 'math' | 'science' | 'both' }]
  but each app picked ONE child for the account (Ans Key: one level and one
  name in studentProfiles/{uid}; the live class joins under that name).

  This file is the ONE shared rule for "which child is this device looking at":
  • familyChildren(record): the approved record's named children, each with a
    stable `key` (from the name) and its level and subjects.
  • A family is 2 or more of them. A one-child account never sees a switcher,
    and every app behaves exactly as before for it.
  • The pick is remembered on this device per account (localStorage
    'polymath.child.v1.<uid>'), and can arrive in the address as ?child=<key>
    (My Polymath adds it to the Ans Key and Worksheets tiles, because Ans Key is
    on another origin and cannot read this origin's storage).
  • switcherHtml / ensureStyle draw the same "Viewing: Louis · Miya" control
    in every app: big name buttons with an initial and the child's level, the
    chosen one filled in. bind() wires the taps.

  The same file, byte for byte, is in polymathlc/anskey (family-child.js);
  tools/family-child-tests.mjs in both repos compares them when both are
  checked out side by side. Change both together.
  Pure functions work under node (module.exports); the DOM helpers only run in
  a browser.
*/
(function (root) {
  'use strict';

  var VERSION = '1.0.0';
  var STORE_PREFIX = 'polymath.child.v1.';
  var PARAM = 'child';
  var LEVEL_WORDS = {
    P1: 'P1', P2: 'P2', P3: 'P3', P4: 'P4', P5: 'P5', P6: 'P6',
    S1: 'Sec 1', S2: 'Sec 2', S3: 'Sec 3', S4: 'Sec 4', S5: 'Sec 5'
  };
  // Soft, readable avatar colours (background, ink); a child keeps theirs in every app.
  var TONES = [
    ['#E0F2F1', '#00695C'], ['#E3F2FD', '#1565C0'], ['#FCE4EC', '#AD1457'],
    ['#FFF3E0', '#E65100'], ['#EDE7F6', '#5E35B1'], ['#F1F8E9', '#33691E']
  ];

  function str(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }

  /** "Miya Tan" → "miya-tan"; letters and digits of any script are kept. */
  function childKey(name) {
    var s = str(name).toLowerCase();
    try { s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* old browser: keep accents */ }
    s = s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
    return s.slice(0, 40);
  }
  function firstName(name) { return str(name).split(' ')[0] || ''; }

  function isApproved(record) {
    return !!record && str(record.status).toLowerCase() === 'approved';
  }

  function subjectChoice(v) {
    var s = str(v).toLowerCase();
    if (s === 'maths' || s === 'mathematics') s = 'math';
    return s === 'math' || s === 'science' || s === 'both' ? s : '';
  }
  /** 'both' → ['math', 'science']; 'math' → ['math']; anything else → []. */
  function subjectsOf(child) {
    var s = subjectChoice(child && child.subjects);
    return s === 'both' ? ['math', 'science'] : s ? [s] : [];
  }
  function levelOf(child) {
    var l = str(child && child.level).toUpperCase().replace(/\s+/g, '');
    return l;
  }

  /**
   * The approved record's named children, in the record's order:
   * [{ key, name, first, level, subjects, index }]. Empty for a record that is
   * not approved. Two children with the same name get "-2", "-3" keys.
   */
  function familyChildren(record) {
    if (!isApproved(record)) return [];
    var list = Array.isArray(record.children) ? record.children : [];
    var out = [];
    var seen = {};
    list.forEach(function (child, index) {
      if (!child) return;
      var name = str(child.name);
      var key = childKey(name);
      if (!key) return;
      var k = key, n = 1;
      while (seen[k]) { n += 1; k = key + '-' + n; }
      seen[k] = true;
      out.push({ key: k, name: name, first: firstName(name), level: levelOf(child), subjects: subjectChoice(child.subjects), index: index });
    });
    labelChildren(out);
    return out;
  }
  /**
   * Each child's `label` (what the button says) and `mark` (the letter in its
   * circle). The first name when it tells the children apart ("Louis", "Miya");
   * the full name when it does not ("Tan Wei Ming", "Tan Wei Ling": Chinese
   * names start with the family name). The mark is the first letter of the
   * first word that differs from a sibling (M and L there).
   */
  function labelChildren(list) {
    var firsts = {};
    list.forEach(function (c) { var f = c.first.toLowerCase(); firsts[f] = (firsts[f] || 0) + 1; });
    list.forEach(function (c) {
      c.label = firsts[c.first.toLowerCase()] > 1 ? c.name : c.first;
      var words = c.name.split(' ');
      var mark = '';
      for (var i = 0; i < words.length && !mark; i++) {
        var w = words[i].toLowerCase();
        var differs = list.some(function (o) { return o !== c && (o.name.split(' ')[i] || '').toLowerCase() !== w; });
        if (differs) mark = words[i].charAt(0);
      }
      c.mark = (mark || c.name.charAt(0)).toUpperCase();
    });
    return list;
  }
  function isFamily(children) { return Array.isArray(children) && children.length >= 2; }
  function byKey(children, key) {
    var k = str(key).toLowerCase();
    if (!k || !Array.isArray(children)) return null;
    for (var i = 0; i < children.length; i++) if (children[i].key === k) return children[i];
    return null;
  }

  /**
   * Which child a name (an Ans Key profile name, a typed name) belongs to:
   * the same key, the same first name, or a name that starts with the child's
   * first name ("Louis Tan Jun Wei" → Louis). null when none, or two, fit.
   */
  function childForName(children, name) {
    var k = childKey(name);
    if (!k || !Array.isArray(children)) return null;
    var exact = byKey(children, k);
    if (exact) return exact;
    var first = childKey(firstName(name));
    var hits = children.filter(function (c) {
      var cf = childKey(c.first);
      return cf && (cf === first || k.indexOf(cf + '-') === 0 || k === cf);
    });
    return hits.length === 1 ? hits[0] : null;
  }

  /**
   * The child a device is looking at: the wanted key when it is one of them,
   * else `fallback` (a key or a child), else the first child. null for no children.
   */
  function choose(children, wanted, fallback) {
    if (!Array.isArray(children) || !children.length) return null;
    var hit = byKey(children, wanted);
    if (hit) return hit;
    if (fallback && typeof fallback === 'object' && byKey(children, fallback.key)) return byKey(children, fallback.key);
    hit = byKey(children, fallback);
    return hit || children[0];
  }

  /* ---- remembering the pick (per account, per device) ---- */
  function storageKey(uid) { return STORE_PREFIX + str(uid); }
  function storeOf(store) {
    if (store) return store;
    try { return root.localStorage || null; } catch (e) { return null; }
  }
  function recall(uid, store) {
    if (!str(uid)) return '';
    var s = storeOf(store);
    try { return s ? str(s.getItem(storageKey(uid))) : ''; } catch (e) { return ''; }
  }
  function remember(uid, key, store) {
    if (!str(uid)) return;
    var s = storeOf(store);
    try {
      if (!s) return;
      if (key) s.setItem(storageKey(uid), str(key));
      else s.removeItem(storageKey(uid));
    } catch (e) { /* private mode: the pick lasts this visit only */ }
  }
  /** "?child=miya&x=1" → "miya" (only a key-shaped value). */
  function fromSearch(search) {
    var m = /[?&]child=([^&#]*)/.exec(String(search || ''));
    if (!m) return '';
    var v = '';
    try { v = decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (e) { return ''; }
    v = str(v).toLowerCase();
    return /^[\p{L}\p{N}-]{1,40}$/u.test(v) ? v : '';
  }
  /** An address with ?child=<key> set (or removed when key is empty); the #hash is kept. */
  function withChild(url, key) {
    var s = String(url || '');
    var hash = '';
    var h = s.indexOf('#');
    if (h >= 0) { hash = s.slice(h); s = s.slice(0, h); }
    s = s.replace(/([?&])child=[^&]*(&|$)/, function (all, pre, post) { return post ? pre : ''; }).replace(/[?&]$/, '');
    if (key) s += (s.indexOf('?') >= 0 ? '&' : '?') + PARAM + '=' + encodeURIComponent(key);
    return s + hash;
  }

  /* ---- words ---- */
  function levelWords(level) { return LEVEL_WORDS[level] || ''; }
  function subjectWords(choice) {
    return choice === 'both' ? 'Math and Science' : choice === 'math' ? 'Math' : choice === 'science' ? 'Science' : '';
  }
  function childLine(child) {
    if (!child) return '';
    return [levelWords(child.level), subjectWords(child.subjects)].filter(Boolean).join(' · ');
  }
  function toneOf(child) {
    var key = (child && child.key) || '';
    var h = 0;
    for (var i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
    return TONES[h % TONES.length];
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /**
   * The switcher: "Viewing" then one button per child (initial, first name,
   * level), the active one filled in. opts: { label, compact, note }.
   * '' when there is no family (0 or 1 child).
   */
  function switcherHtml(children, activeKey, opts) {
    opts = opts || {};
    if (!isFamily(children)) return '';
    var active = choose(children, activeKey);
    var label = opts.label == null ? 'Viewing' : String(opts.label);
    var html = '<div class="pfc' + (opts.compact ? ' pfc-compact' : '') + '" role="radiogroup" aria-label="Choose which child to show">' +
      (label ? '<span class="pfc-label">' + esc(label) + '</span>' : '') + '<span class="pfc-kids">';
    children.forEach(function (c) {
      var on = !!active && c.key === active.key;
      var tone = toneOf(c);
      var line = opts.compact ? levelWords(c.level) : childLine(c);
      html += '<button type="button" class="pfc-kid' + (on ? ' is-on' : '') + '" role="radio" aria-checked="' + on + '" data-pfc-child="' + esc(c.key) + '"' +
        ' title="Show ' + esc(c.name) + (line ? ' (' + esc(line) + ')' : '') + '">' +
        '<span class="pfc-avatar" aria-hidden="true" style="background:' + tone[0] + ';color:' + tone[1] + '">' + esc(c.mark || c.name.charAt(0).toUpperCase()) + '</span>' +
        '<span class="pfc-words"><span class="pfc-name">' + esc(c.label || c.name) + '</span>' +
        (line ? '<span class="pfc-line">' + esc(line) + '</span>' : '') + '</span>' +
        '<span class="pfc-tick" aria-hidden="true">' + (on ? '✓' : '') + '</span>' +
        '</button>';
    });
    html += '</span></div>';
    if (opts.note && active) html += '<p class="pfc-note">' + esc(String(opts.note).replace('{name}', active.label || active.name)) + '</p>';
    return html;
  }

  var CSS =
    '.pfc{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;margin:0}' +
    '.pfc-label{font-size:.78rem;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#5f6b76}' +
    '.pfc-kids{display:flex;flex-wrap:wrap;gap:8px}' +
    '.pfc-kid{display:inline-flex;align-items:center;gap:10px;min-height:48px;padding:6px 14px 6px 6px;border-radius:999px;' +
      'border:2px solid #d5dde3;background:#fff;color:#1f2a33;font:inherit;cursor:pointer;text-align:left;' +
      'transition:border-color .15s,background .15s,box-shadow .15s,transform .1s}' +
    '.pfc-kid:hover{border-color:#8fb7ae;background:#f6fbfa}' +
    '.pfc-kid:active{transform:scale(.98)}' +
    '.pfc-kid:focus-visible{outline:3px solid #0B6B4F;outline-offset:2px}' +
    '.pfc-kid.is-on{border-color:#0B6B4F;background:#E8F5F0;box-shadow:0 2px 8px rgba(11,107,79,.18)}' +
    '.pfc-avatar{flex:none;display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:50%;font-weight:800;font-size:1.05rem}' +
    '.pfc-kid.is-on .pfc-avatar{box-shadow:0 0 0 2px #0B6B4F}' +
    '.pfc-words{display:flex;flex-direction:column;line-height:1.15}' +
    '.pfc-name{font-weight:800;font-size:1rem;max-width:12em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.pfc-line{font-size:.78rem;color:#5f6b76;font-weight:600}' +
    '.pfc-tick{width:14px;color:#0B6B4F;font-weight:900}' +
    '.pfc-note{margin:8px 0 0;font-size:.9rem;color:#3d4a55}' +
    '.pfc-compact .pfc-kid{min-height:36px;padding:3px 10px 3px 3px;gap:6px;border-width:1.5px}' +
    '.pfc-compact .pfc-avatar{width:28px;height:28px;font-size:.9rem}' +
    '.pfc-compact .pfc-name{font-size:.88rem}' +
    '.pfc-compact .pfc-line{font-size:.7rem}' +
    '.pfc-compact .pfc-label{font-size:.7rem}' +
    '@media (prefers-reduced-motion:reduce){.pfc-kid{transition:none}}' +
    '@media print{.pfc{display:none}}';
  function ensureStyle(doc) {
    doc = doc || root.document;
    if (!doc || doc.getElementById('pfc-css')) return;
    var s = doc.createElement('style');
    s.id = 'pfc-css';
    s.textContent = CSS;
    (doc.head || doc.documentElement).appendChild(s);
  }
  /** Taps (and arrow keys) on any switcher inside `container` → onPick(key). */
  function bind(container, onPick) {
    if (!container || container.__pfcBound) return;
    container.__pfcBound = true;
    container.addEventListener('click', function (event) {
      var b = event.target && event.target.closest ? event.target.closest('[data-pfc-child]') : null;
      if (!b || !container.contains(b)) return;
      event.preventDefault();
      onPick(b.getAttribute('data-pfc-child'));
    });
    container.addEventListener('keydown', function (event) {
      var b = event.target && event.target.closest ? event.target.closest('[data-pfc-child]') : null;
      if (!b) return;
      var dir = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
      if (!dir) return;
      var all = Array.prototype.slice.call(b.parentNode.querySelectorAll('[data-pfc-child]'));
      var next = all[(all.indexOf(b) + dir + all.length) % all.length];
      if (!next) return;
      event.preventDefault();
      onPick(next.getAttribute('data-pfc-child'));
      setTimeout(function () {
        var again = container.querySelector('[data-pfc-child="' + next.getAttribute('data-pfc-child') + '"]');
        if (again) again.focus();
      }, 0);
    });
  }

  var api = {
    VERSION: VERSION, STORE_PREFIX: STORE_PREFIX, PARAM: PARAM,
    childKey: childKey, firstName: firstName, isApproved: isApproved, subjectsOf: subjectsOf,
    familyChildren: familyChildren, labelChildren: labelChildren, isFamily: isFamily, byKey: byKey, childForName: childForName, choose: choose,
    storageKey: storageKey, recall: recall, remember: remember, fromSearch: fromSearch, withChild: withChild,
    levelWords: levelWords, subjectWords: subjectWords, childLine: childLine,
    switcherHtml: switcherHtml, ensureStyle: ensureStyle, bind: bind, CSS: CSS
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.PolymathFamilyChild = api;
})(typeof window !== 'undefined' ? window : globalThis);
