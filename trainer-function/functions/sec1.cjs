// 🚫 Secondary 1 is hidden. The one rule for "is this bank question Sec 1 work?", for everything
// that reads the question banks without going through the Science page (app.js has its own, from
// science-feed-core.js, with the same answer).
//
// Zhi Kai, 2 Jan 2027: "For the /trainer, do not show [Sec 1] questions. And in CER and Tutor,
// whatever app that involves [Sec 1] question, do not show [Sec 1] questions anymore. Hide them."
//
// HIDE, NEVER DELETE. Nothing in a bank, a worksheet, a lesson or a mark is changed by this file.
// To bring Sec 1 back in everything that uses it, set HIDDEN to false.
//
// BYTE FOR BYTE the same file in cer trainer-function/functions and shop-function/functions,
// polymathlc/tutor functions/ and polymathlc/anskey (sec1.js, as a page script): change it here,
// copy it to the others (tools/sec1-tests.mjs checks the two in cer).
(function (root, make) {
  const api = make();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else if (root) root.Sec1 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const HIDDEN = true;
  // The Science page's own Sec 1 topics (topicLevelMap in app.js). Most questions carry no level of
  // their own: the topic is what says it. Topics he adds himself come from users/{owner}/settings/topics.
  const TOPICS = Object.freeze(['The Scientific Endeavour', 'Measurement and Lab Skills', 'Diversity of Matter — Physical Properties',
    'Diversity of Matter — Chemical Composition', 'Separation Techniques', 'Particulate Nature of Matter', 'Atoms and Molecules',
    'Cells — The Basic Unit of Life', 'Ray Model of Light', 'Forces and Their Effects']);
  const key = (v) => String(v == null ? '' : v).normalize('NFKC').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
  const list = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
  const OWN = new Set(TOPICS.map(key));
  // 'S1', 'Sec 1', 'sec1', 'Secondary 1', 'Lower Secondary', 'P6 / Sec 1', and anything above it. Never 'P6'.
  const WORDS = /(?:^|[^a-z0-9])(?:s\s*-?\s*[1-5]|sec(?:ondary)?\.?\s*-?\s*[1-5]?|jc\s*-?\s*[12]?)(?![a-z0-9])/;
  /** Does this level label say secondary school? */
  const levelIsSec1 = (v) => list(v).some((x) => WORDS.test(key(x)));
  /** custom: his own topics, { name: level }. His level for a topic wins over the page's own. */
  function topicIsSec1(topic, custom) {
    const t = key(topic);
    if (!t) return false;
    for (const [name, level] of Object.entries(custom || {})) if (key(name) === t && level) return levelIsSec1(level && typeof level === 'object' ? level.level : level);
    return OWN.has(t);
  }
  /** One question: its label, any of its topics, or a Sec 1 objective. One of them is enough. */
  function isSec1(q, custom) {
    if (!q || typeof q !== 'object') return false;
    return levelIsSec1(q.level) || levelIsSec1(q.levels) || list(q.topic).concat(list(q.topic2), list(q.topics)).some((t) => topicIsSec1(t, custom))
      || list(q.los).some((id) => /^(?:s[1-5]|jc[12])\./i.test(String(id)));
  }
  /** The question everything asks: should this be kept off the screen? */
  const hide = (q, custom) => HIDDEN && isSec1(q, custom);
  return { HIDDEN, TOPICS, levelIsSec1, topicIsSec1, isSec1, hide };
});
