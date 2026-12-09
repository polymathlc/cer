/* 🎓 PSLE EXPORT CHOICES — Booklets, Questions and Order (v1.492.0)
 * ---------------------------------------------------------------------------
 * Zhi Kai, 9 Dec 2026: "implement for both /student portal psle app and /cer psle
 * paper segment the ability
 *   • Booklets: tick Question booklet, Answer booklet or both, and each prints with
 *     its own cover.
 *   • Questions: All, MCQ only or Open-ended only.
 *   • Order: MCQ first then open-ended, or year by year with MCQs first inside each
 *     year. The year option shows only when the sheet has more than one year."
 *
 * ONE module, three places, so the three can never disagree about what a choice
 * means:
 *   • CER app.js — the 🎓 PSLE Papers page (ppDoPrint / ppPreview) and the 🎓 Science
 *     PSLE simple view (#psle, the "Science PSLE" tile on polymathlc.com.sg/student).
 *   • export-options.js — the 🖨️ Export options pop-up shows these three rows when the
 *     button pressed is a PSLE export.
 *   • psle/index.html — the buyers' portal at polymathlc.com.sg/psle.
 *
 * THE RULES (pure, tested in tools/psle-export-tests.mjs):
 *   clean(choice, { answerAllowed })  is THE ONE DOOR a choice passes through.
 *       Unknown values fall back to the defaults; with both booklets unticked the
 *       question booklet comes back (an export of nothing is never what was meant);
 *       where the answer booklet is not allowed it is dropped, never silently printed.
 *   plan(entries, choice, { kindOf, yearOf })  filters by Questions and orders by
 *       Order, and returns the per-year groups. It is IDEMPOTENT: planning a planned
 *       list again changes nothing, so a preview that hands its list to the printer
 *       prints exactly what it showed.
 *       • 'kind'  every multiple-choice question first, then every open-ended one,
 *                 each keeping the order the caller gave (its paper order).
 *       • 'year'  year by year (in the order the years first appear in the list the
 *                 caller gave, so CER stays oldest-first and the portal newest-first),
 *                 MCQs first inside each year. With ONE year it is the same as 'kind'.
 *   The Order row is shown only when the sheet has more than one year (showOrder).
 *
 * Remembered per device under "polymath-psle-export-v1". window.PsleExport (browser)
 * and module.exports (Node tests).
 */
(function (root) {
  'use strict';

  var KEY = 'polymath-psle-export-v1';
  var KINDS = ['all', 'mcq', 'oeq'];
  var ORDERS = ['kind', 'year'];
  var DEFAULTS = Object.freeze({ question: true, answer: true, kinds: 'all', order: 'kind' });

  var KIND_LABEL = { all: 'All', mcq: 'MCQ only', oeq: 'Open-ended only' };
  var KIND_HELP = {
    all: 'Every question on the sheet.',
    mcq: 'Only the multiple-choice questions (Booklet A).',
    oeq: 'Only the open-ended questions (Booklet B).'
  };
  var ORDER_LABEL = { kind: 'MCQ first, then open-ended', year: 'Year by year' };
  var ORDER_HELP = {
    kind: 'All the multiple-choice questions, then all the open-ended ones.',
    year: 'One year after another, with the MCQs first inside each year. Each year starts with its own cover page.'
  };

  // The PSLE topics and the level each is taught at, P3 to P6: the same names and
  // levels as CER's own topicLevelMap (app.js). tools/psle-export-tests.mjs fails if
  // the two drift apart. Used by the /psle portal, which has no CER account to read
  // the admin's custom topics from; CER itself uses its own map (psleTopicLevel).
  var TOPIC_LEVEL = Object.freeze({
    'Living and non-living things': 'P3', 'Materials': 'P3', 'Life Cycles': 'P3', 'Magnets': 'P3',
    'Plant Systems': 'P4', 'Human Body Systems': 'P4', 'Matter and its 3 States': 'P4', 'Light': 'P4', 'Heat': 'P4',
    'Water and its 3 States': 'P5', 'Plant Reproduction': 'P5', 'Human Reproduction': 'P5',
    'Human and Plant Respiration': 'P5', 'Human and Plant Transport': 'P5', 'Electrical Systems': 'P5',
    'Forces': 'P6', 'Energy in Food': 'P6', 'Energy Conversion': 'P6',
    'Living Together': 'P6', 'Food Chains and Webs': 'P6', 'Humans and the Environment': 'P6'
  });
  var LEVELS = ['P3', 'P4', 'P5', 'P6'];
  var LEVEL_LABEL = { P3: 'Primary 3', P4: 'Primary 4', P5: 'Primary 5', P6: 'Primary 6' };
  // The colour each level wears in CER (levelColors[level].fg), so a topic button
  // on /psle is the colour of the same button on CER's #psle.
  var LEVEL_COLOR = { P3: '#2f7f7a', P4: '#2d6ca8', P5: '#b7791f', P6: '#6b4fa0' };

  function isBool(v) { return typeof v === 'boolean'; }

  /** THE ONE DOOR. Any input → a choice the printers can trust. */
  function clean(choice, opts) {
    var c = choice && typeof choice === 'object' ? choice : {};
    var o = opts || {};
    var answerAllowed = o.answerAllowed !== false;
    var out = {
      question: isBool(c.question) ? c.question : DEFAULTS.question,
      answer: isBool(c.answer) ? c.answer : DEFAULTS.answer,
      kinds: KINDS.indexOf(c.kinds) >= 0 ? c.kinds : DEFAULTS.kinds,
      order: ORDERS.indexOf(c.order) >= 0 ? c.order : DEFAULTS.order
    };
    if (!answerAllowed) out.answer = false;
    // Both booklets off is an export of nothing: the question booklet comes back.
    if (!out.question && !out.answer) out.question = true;
    return out;
  }

  /** The years a list covers, in the order they first appear. */
  function yearsOf(entries, yearOf) {
    var seen = [];
    (entries || []).forEach(function (e) {
      var y = String((yearOf ? yearOf(e) : e && e.year) || '');
      if (seen.indexOf(y) < 0) seen.push(y);
    });
    return seen;
  }

  /** The Order row is a real choice only when the sheet spans more than one year. */
  function showOrder(entries, yearOf) {
    return yearsOf(entries, yearOf).filter(Boolean).length > 1;
  }

  function normKind(k) { return k === 'mcq' ? 'mcq' : 'oeq'; }

  /**
   * Filter by Questions and order by Order.
   *   entries   anything; kindOf(e) says 'mcq' or anything else (= open-ended),
   *             yearOf(e) its year. Both default to e.kind / e.year.
   * Returns { list, groups: [{ year, list, mcq, oeq }], years, multiYear, order, counts }.
   * `order` is the order ACTUALLY used: 'year' with one year is reported as 'kind'.
   */
  function plan(entries, choice, fns) {
    var c = clean(choice);
    var f = fns || {};
    var kindOf = function (e) { return normKind(f.kindOf ? f.kindOf(e) : e && e.kind); };
    var yearOf = function (e) { return String((f.yearOf ? f.yearOf(e) : e && e.year) || ''); };
    var all = (entries || []).filter(function (e) { return e != null; });
    var picked = all.filter(function (e) { return c.kinds === 'all' || kindOf(e) === c.kinds; });
    var years = yearsOf(picked, yearOf);
    var multiYear = years.filter(Boolean).length > 1;
    var order = c.order === 'year' && multiYear ? 'year' : 'kind';
    var mcqFirst = function (list) {
      return list.filter(function (e) { return kindOf(e) === 'mcq'; })
        .concat(list.filter(function (e) { return kindOf(e) !== 'mcq'; }));
    };
    var groups;
    if (order === 'year') {
      groups = years.map(function (y) {
        var inYear = mcqFirst(picked.filter(function (e) { return yearOf(e) === y; }));
        return { year: y, list: inYear };
      });
    } else {
      groups = [{ year: multiYear ? '' : (years[0] || ''), list: mcqFirst(picked) }];
    }
    groups.forEach(function (g) {
      g.mcq = g.list.filter(function (e) { return kindOf(e) === 'mcq'; }).length;
      g.oeq = g.list.length - g.mcq;
    });
    var list = [];
    groups.forEach(function (g) { list = list.concat(g.list); });
    var counts = { mcq: 0, oeq: 0 };
    all.forEach(function (e) { counts[kindOf(e)]++; });
    return { list: list, groups: groups, years: years, multiYear: multiYear, order: order, counts: counts, choice: c };
  }

  /** " — Multiple choice" / " — Open-ended" / "" for the title of a filtered sheet. */
  function titleSuffix(choice) {
    var c = clean(choice);
    return c.kinds === 'mcq' ? ' — Multiple choice' : c.kinds === 'oeq' ? ' — Open-ended' : '';
  }

  /** "Question booklet and answer booklet · MCQ only · year by year", for a toast or a note. */
  function describe(choice, multiYear) {
    var c = clean(choice);
    var b = c.question && c.answer ? 'Question booklet and answer booklet' : c.question ? 'Question booklet' : 'Answer booklet';
    var bits = [b];
    if (c.kinds !== 'all') bits.push(KIND_LABEL[c.kinds]);
    if (multiYear) bits.push(c.order === 'year' ? 'year by year' : 'MCQ first');
    return bits.join(' · ');
  }

  /** The words each booklet's cover carries under its title. */
  function coverFoot(booklet, audience) {
    if (booklet === 'answer') return 'Answer booklet · ' + (audience === 'parent' ? "Parent's copy" : "Teacher's copy");
    return 'Question booklet';
  }

  // ── Remembered on this device ──
  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function get(opts) {
    var s = store(), saved = null;
    try { saved = s ? JSON.parse(s.getItem(KEY) || 'null') : null; } catch (e) { saved = null; }
    return clean(saved, opts);
  }
  function set(next) {
    var c = clean(Object.assign({}, get(), next || {}));
    var s = store();
    try { if (s) s.setItem(KEY, JSON.stringify(c)); } catch (e) { /* private window: used for this export only */ }
    return c;
  }

  // ── The three rows, as HTML, for any pop-up ──
  // cls: { group, h3, opt, small } — the pop-up's own class names, so the rows look
  // like the rest of the pop-up they sit in (export-options.js, the /psle modal).
  // ctx: { multiYear, answerAllowed, answerNote, counts: {mcq, oeq} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }); }
  function sectionHtml(choice, ctx, cls) {
    var x = ctx || {};
    var k = Object.assign({ group: 'xo-group', h3: '', opt: 'xo-opt', small: 'small' }, cls || {});
    var c = clean(choice, { answerAllowed: x.answerAllowed !== false });
    var small = function (t) { return t ? '<' + k.small + '>' + esc(t) + '</' + k.small + '>' : ''; };
    var input = function (type, name, value, on, title, help, disabled) {
      return '<label class="' + k.opt + '"><input type="' + type + '" name="pe-' + name + '" data-pe="' + name + '"' + (type === 'radio' ? ' value="' + value + '"' : '')
        + (on ? ' checked' : '') + (disabled ? ' disabled' : '') + '><span>' + esc(title) + small(help) + '</span></label>';
    };
    var h = function (t) { return k.h3 ? '<h3 class="' + k.h3 + '">' + t + '</h3>' : '<h3>' + t + '</h3>'; };
    var counts = x.counts || null;
    var n = function (kind) { return counts ? ' (' + (kind === 'all' ? counts.mcq + counts.oeq : counts[kind]) + ')' : ''; };
    var html = '<div class="' + k.group + ' pe-group" data-pe-group="booklets">' + h('📚 Booklets')
      + input('checkbox', 'question', '', c.question, 'Question booklet', 'The questions, with their own cover.')
      + input('checkbox', 'answer', '', c.answer, 'Answer booklet', x.answerAllowed === false
        ? (x.answerNote || 'Only teachers can print the answer booklet.')
        : 'The answers and explanations, with their own cover.', x.answerAllowed === false)
      + '</div>'
      + '<div class="' + k.group + ' pe-group" data-pe-group="kinds">' + h('❓ Questions')
      + KINDS.map(function (kind) {
        var none = counts && kind !== 'all' && !counts[kind];
        return input('radio', 'kinds', kind, c.kinds === kind, KIND_LABEL[kind] + n(kind), none ? 'There are none on this sheet.' : KIND_HELP[kind], none);
      }).join('')
      + '</div>';
    if (x.multiYear) {
      html += '<div class="' + k.group + ' pe-group" data-pe-group="order">' + h('↕️ Order')
        + ORDERS.map(function (o) { return input('radio', 'order', o, c.order === o, ORDER_LABEL[o], ORDER_HELP[o]); }).join('')
        + '</div>';
    }
    return html;
  }

  /** Read the rows back out of a pop-up (anything holding sectionHtml's inputs). */
  function read(rootEl, opts) {
    var pick = function (name) {
      var el = rootEl.querySelector('[data-pe="' + name + '"]:checked');
      return el ? el.value : undefined;
    };
    var box = function (name) {
      var el = rootEl.querySelector('[data-pe="' + name + '"]');
      return el ? !!el.checked : undefined;
    };
    var prev = get(opts);
    return clean({
      question: box('question'),
      answer: box('answer') === undefined ? prev.answer : box('answer'),
      kinds: pick('kinds') || prev.kinds,
      order: pick('order') || prev.order
    }, opts);
  }

  /**
   * Keep the rows honest while the pop-up is open: never both booklets unticked
   * (unticking the last one ticks the other back), and a Questions choice with
   * nothing in it is never left selected.
   */
  function wire(rootEl, opts) {
    if (!rootEl || rootEl.__peWired) return;
    rootEl.__peWired = true;
    rootEl.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.getAttribute) return;
      var name = t.getAttribute('data-pe');
      if (name !== 'question' && name !== 'answer') return;
      var q = rootEl.querySelector('[data-pe="question"]');
      var a = rootEl.querySelector('[data-pe="answer"]');
      if (q && a && !q.checked && (!a.checked || a.disabled)) {
        var other = name === 'question' ? a : q;
        if (other.disabled) t.checked = true; else other.checked = true;
      }
    });
    var allowed = !(opts && opts.answerAllowed === false);
    if (!allowed) { var a = rootEl.querySelector('[data-pe="answer"]'); if (a) a.checked = false; }
  }

  var api = {
    KEY: KEY, DEFAULTS: DEFAULTS, KINDS: KINDS, ORDERS: ORDERS,
    KIND_LABEL: KIND_LABEL, ORDER_LABEL: ORDER_LABEL,
    TOPIC_LEVEL: TOPIC_LEVEL, LEVELS: LEVELS, LEVEL_LABEL: LEVEL_LABEL, LEVEL_COLOR: LEVEL_COLOR,
    clean: clean, plan: plan, yearsOf: yearsOf, showOrder: showOrder,
    titleSuffix: titleSuffix, describe: describe, coverFoot: coverFoot,
    get: get, set: set, sectionHtml: sectionHtml, read: read, wire: wire
  };
  root.PsleExport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
