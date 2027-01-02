// An in-memory stand-in for trainer-function/functions/store.js, and a made-up ChungGPT, for
// the tests and the browser check: the same calls, nothing kept, nothing sent.
import { partsOf } from '../trainer-function/functions/bank.js';
import Sec1 from '../trainer-function/functions/sec1.cjs';

/** What Firestore refuses: undefined anywhere, and a list straight inside a list. */
export function firestoreSafe(v, inList = false) {
  if (v === undefined) throw new Error('Firestore refuses undefined');
  if (Array.isArray(v)) { if (inList) throw new Error('Firestore refuses a list in a list'); v.forEach((x) => firestoreSafe(x, true)); } else if (v && typeof v === 'object') Object.values(v).forEach((x) => firestoreSafe(x));
}
export function memoryStore(bank, custom = {}) {
  const box = { state: {}, rounds: new Map(), lessons: new Map(), marks: new Map(), tests: new Map(), spend: new Map(), list: null };
  let n = 0;
  const copy = (v) => structuredClone(v), rows = (m) => [...m].map(([id, d]) => ({ id, ...copy(d) })), one = (m, id) => (m.has(id) ? { id, ...copy(m.get(id)) } : null);
  const add = (m, d) => { const { id: _id, ...rest } = d; firestoreSafe(rest); const id = 'madeup' + String(++n).padStart(8, '0'); m.set(id, copy(rest)); return id; };
  const set = (m, id, more) => { firestoreSafe(more); if (!m.has(id)) throw new Error('not found'); m.set(id, { ...m.get(id), ...copy(more) }); };
  const byAt = (a, b) => a.at - b.at;
  return {
    box,
    async state() { return copy(box.state); },
    async setState(more) { firestoreSafe(more); Object.assign(box.state, copy(more)); },
    async setTaught(doc) { box.taught = copy(doc); }, async taught() { return copy(box.taught || null); },
    async claim(now, forMs) { if (box.state.making && now - box.state.making < forMs) return false; box.state.making = now; return true; },
    async round(id) { return one(box.rounds, id); }, async addRound(d) { return add(box.rounds, d); }, async setRound(id, more) { set(box.rounds, id, more); },
    async firstMarks(id, his, at) { const d = box.rounds.get(id); if (!d || d.his) return false; set(box.rounds, id, { his, markedAt: at }); return true; },
    async doneRounds() { return rows(box.rounds).filter((r) => r.stage === 'done' || r.stage === 'skipped'); },
    async lessons() { return rows(box.lessons).sort(byAt); }, async addLesson(d) { return add(box.lessons, d); }, async setLesson(id, more) { set(box.lessons, id, more); }, async removeLesson(id) { box.lessons.delete(id); },
    async marks() { return rows(box.marks).sort(byAt); }, async mark(id) { return one(box.marks, id); }, async putMark(id, d) { firestoreSafe(d); box.marks.set(id, copy(d)); }, async setMark(id, more) { set(box.marks, id, more); },
    async tests() { return rows(box.tests).sort(byAt); }, async test(id) { return one(box.tests, id); }, async addTest(d) { return add(box.tests, d); }, async setTest(id, more) { set(box.tests, id, more); },
    async spend(keys) { return keys.map((k) => box.spend.get(k) || 0); }, async addSpend(keys, usd) { keys.forEach((k) => box.spend.set(k, (box.spend.get(k) || 0) + usd)); },
    async bankList() { return box.list; },
    async readBank(at) { const parts = Object.entries(bank).flatMap(([id, q]) => partsOf(id, q, custom)).map((p) => ({ key: p.key, qid: p.qid, topic: p.topic, marks: p.marks })); box.list = { at, questions: Object.keys(bank).length, parts }; return box.list; },
    async part(qid, key) { return partsOf(qid, bank[qid], custom).find((p) => p.key === key) || null; },
    async hides(qid) { return Sec1.hide(bank[qid], custom); },
  };
}
/** Remembers what it was asked. Marks by a silly rule that his lessons can change. */
export function madeUpAi(log = []) {
  const ai = ({ allowed = async () => {}, spent = async () => {} } = {}) => {
    const call = async (what, input) => { await allowed(); await spent(0.01); log.push({ what, input: structuredClone(input) }); };
    return {
      async answer(i) { await call('answer', i); return { text: 'The water evaporated.', drawing: false }; },
      async students(i) { await call('students', i); return i.wants.map((w, n) => 'Student ' + (n + 1) + ' says the water ' + (w === i.part.marks ? 'gained heat and evaporated' : w ? 'evaporated' : 'went away') + '.'); },
      async mark(i) { await call('mark', i); const full = /gained heat/.test(i.text); const strict = i.lessons.some((l) => /gain/i.test(l.text)); return { mark: full ? i.part.marks : strict ? 0 : i.part.marks / 2, reason: full ? '' : 'Say what gained heat.', sure: true, reads: [1, 1] }; },
      async editLessons(i) { await call('editLessons', i); return { understood: 'You want the gain of heat named first.', lessons: [{ text: 'Say what gained heat before saying it evaporates.', here: true }, { text: 'Use the words of the question.', here: false }] }; },
      async markLessons(i) { await call('markLessons', i); return { understood: 'You give nothing without the gain of heat.', lessons: [{ text: 'No gain of heat, no mark for evaporation.', here: false }] }; },
      async transcribe(i) { await call('transcribe', i); return 'The water in the towel gained heat from the sun.'; },
      async transcribeTwo(i) { await call('transcribeTwo', i); return 'The water in the tower gained heat from the sun.'; },
    };
  };
  ai.log = log;
  return ai;
}
