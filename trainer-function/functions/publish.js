// 🧠 ChungGPT trainer — what the apps may use of it, packed into one document (taught.cjs reads it).
//
// Zhi Kai, 2 Jan 2027: "it should be for all apps whether generating answers, marking, live help,
// /tutor, /paper /cer all implement".
//   WRITING (answers and live help)   in force as soon as he accepts a lesson
//   MARKING                           one topic at a time, once it marks closer to him with his
//                                     teaching than without it, on that topic's hidden answers
// HIDDEN QUESTIONS NEVER GO IN: only learning rounds are packed, and a second look at the
// question's id drops one that should not be there.
import Taught from './taught.cjs';
import { modelOf, isHidden, changed } from './core.js';

export const GATE = Object.freeze({ answers: 6 });           // two hidden questions of three answers each
const KEEP = Object.freeze({ lessons: 120, pairs: 150, marks: 400, bytes: 800000 });
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/**
 * Each topic's own exam: [{ topic, n, taught, plain, learnt, on, why }]
 * taught / plain: how far ChungGPT stands from his mark on average, in % of the marks, with and
 * without what he taught. Only marks the model in use gave count, and the newest exam wins.
 */
export function gate({ marks, lessons, tests, model }) {
  const last = tests.filter((t) => t.done && modelOf(t) === model).slice(-1)[0], rows = new Map();
  const at = (topic) => rows.get(topic) || rows.set(topic, { topic, n: 0, a: 0, b: 0, learnt: 0 }).get(topic);
  const general = lessons.some((l) => l.on !== false && l.kind !== 'answer' && !l.topic);
  for (const m of marks) {
    if (!Number.isFinite(m.his) || !m.topic) continue;
    if (m.kind === 'learn') { at(m.topic).learnt++; continue; }
    const again = last && last.got ? last.got[m.id] : undefined, ai = Number.isFinite(again) ? again : modelOf(m) === model ? m.ai : undefined;
    if (!Number.isFinite(ai) || !Number.isFinite(m.plain) || (m.plainModel || modelOf(m)) !== model) continue;
    const r = at(m.topic); r.n++; r.a += Math.abs(ai - m.his) / m.max; r.b += Math.abs(m.plain - m.his) / m.max;
  }
  for (const l of lessons) if (l.on !== false && l.kind !== 'answer' && l.topic) at(l.topic).learnt++;
  return [...rows.values()].map(({ topic, n, a, b, learnt }) => {
    const taught = n ? a / n : 0, plain = n ? b / n : 0, has = learnt > 0 || general;
    const why = !has ? 'nothing' : n < GATE.answers ? 'early' : taught < plain - 1e-9 ? 'closer' : 'same';
    return { topic, n, taught: Math.round(taught * 100), plain: Math.round(plain * 100), learnt, on: why === 'closer', why };
  }).sort((x, y) => x.topic.localeCompare(y.topic));
}

/** The whole document. `rounds` and `marks` may hold anything: only learning ones go in. */
export function pack({ lessons, rounds, marks, tests, model, topics = [], off = {}, at }) {
  const rows = gate({ marks, lessons, tests, model }), markOn = rows.filter((r) => r.on).map((r) => r.topic);
  const learnt = (x, qid) => x.kind === 'learn' && !(qid && isHidden(qid));
  const live = lessons.filter((l) => l.on !== false), say = (l) => ({ text: l.text, topic: l.topic || '' });
  const isOn = (topic) => markOn.some((t) => same(t, topic));
  const science = {
    topics: [...new Set(topics)], off: Object.keys(off.topics || {}).filter((t) => off.topics[t] === true),
    writing: live.filter((l) => l.kind !== 'mark').slice(-KEEP.lessons).map(say),
    pairs: rounds.filter((r) => learnt(r, String(r.partKey || '').replace(/\.\d+$/, '')) && r.stage === 'done' && r.after && changed(r.before, r.after)).sort((a, b) => (a.doneAt || 0) - (b.doneAt || 0)).slice(-KEEP.pairs)
      .map((r) => ({ topic: r.part.topic, ask: r.part.ask, before: r.before, after: r.after, why: r.why || '' })),
    markOn,
    marking: markOn.length ? live.filter((l) => l.kind !== 'answer' && (!l.topic || isOn(l.topic))).slice(-KEEP.lessons).map(say) : [],
    marks: marks.filter((m) => learnt(m, m.qid) && Number.isFinite(m.his) && isOn(m.topic)).slice(-KEEP.marks).map((m) => ({ topic: m.topic, ask: m.ask, text: m.text, his: m.his, max: m.max, why: m.why || '' })),
  };
  const doc = { at, apps: Object.fromEntries(Object.keys(Taught.APPS).map((a) => [a, !(off.apps && off.apps[a] === true)])), subjects: { science } };
  // Firestore keeps at most 1 MiB in a document: the oldest examples go first.
  while (JSON.stringify(doc).length > KEEP.bytes && (science.marks.length || science.pairs.length)) { science.marks.splice(0, 25); science.pairs.splice(0, 10); }
  return doc;
}

/** What his Score page shows about it. */
export const shown = (doc, rows) => ({
  apps: Object.entries(Taught.APPS).map(([id, name]) => ({ id, name, on: doc.apps[id] !== false })),
  writing: doc.subjects.science.writing.length, need: GATE.answers,
  topics: rows.map((r) => ({ ...r, off: doc.subjects.science.off.some((t) => same(t, r.topic)) })),
});
