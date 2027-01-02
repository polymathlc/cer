// 🧠 ChungGPT trainer — where it is kept.
//
// onlineSettings/trainer                     only that it exists: this one document can be read by the online admins
// onlineSettings/trainer/private/state       counters, his word list, the round that is open and the one made ready
// onlineSettings/trainer/private/taught      what the apps' own servers may use of it (taught.cjs, publish.js)
// onlineSettings/trainer/rounds/{id}         one question part: what ChungGPT wrote, his edit, the made-up answers, his marks
// onlineSettings/trainer/lessons/{id}        what it has learnt, each rule accepted by him
// onlineSettings/trainer/marks/{id}          every answer he has marked, beside ChungGPT's mark (the memory and the exam)
// onlineSettings/trainer/tests/{id}          each run over the hidden questions
// onlineSettings/trainer/spend/{day|month}   what it cost
//
// WHY THERE. Anything NESTED under onlineSettings is closed to every browser, signed in or
// not, admin or not (the live polymath-online-v1 rules; submit-function store.js). So the
// function is the only way in, and it lets one account in. No rules were changed.
// The nightly backup leaves this folder out, because its emails also go to the centre's
// shared admin inbox (tools/firebase-backup-core.mjs PRIVATE_PATHS).
//
// The CER bank (users/{owner}/questions) is only ever read.
import { FieldValue } from 'firebase-admin/firestore';
import { partsOf } from './bank.js';
import Sec1 from './sec1.cjs';

const CHUNK = 250000;                      // characters of the question list kept in one document
// Which questions the kept list leaves out. A list made under another rule is read again at once, not tomorrow.
const RULE = Sec1.HIDDEN ? 'no-sec1' : 'all';
// Everything on a question that can say what level it is.
const LEVELS = ['level', 'levels', 'topic', 'topic2', 'topics', 'los'];

export function createStore(db, { root = 'trainer', bank = null } = {}) {
  const home = db.collection('onlineSettings').doc(root);
  const col = (name) => home.collection(name);
  const state = col('private').doc('state');
  const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return {
    async state() { const s = await state.get(); return s.exists ? s.data() : {}; },
    setState(more) { return state.set(more, { merge: true }); },
    setTaught(doc) { return col('private').doc('taught').set({ at: doc.at, v: JSON.stringify(doc) }); },
    async taught() { const s = await col('private').doc('taught').get(); return s.exists ? JSON.parse(s.data().v) : null; },
    /** One maker at a time: two taps, or a tap while the next one is being made, must not make two. */
    claim(now, forMs) {
      return db.runTransaction(async (t) => {
        const s = await t.get(state), d = s.exists ? s.data() : {};
        if (d.making && now - d.making < forMs) return false;
        t.set(state, { making: now }, { merge: true });
        return true;
      });
    },

    async round(id) { const s = await col('rounds').doc(id).get(); return s.exists ? { id, ...s.data() } : null; },
    async addRound(data) { const ref = col('rounds').doc(); await ref.set(data); return ref.id; },
    setRound(id, more) { return col('rounds').doc(id).update(more); },
    /** His marks are kept before he is shown ChungGPT's, once: a second send changes nothing. */
    firstMarks(id, his, at) {
      const ref = col('rounds').doc(id);
      return db.runTransaction(async (t) => {
        const d = (await t.get(ref)).data();
        if (!d || d.his) return false;
        t.update(ref, { his, markedAt: at });
        return true;
      });
    },
    async doneRounds() { return rows(await col('rounds').where('stage', 'in', ['done', 'skipped']).select('stage', 'kind', 'partKey', 'part.topic', 'part.ask', 'before', 'after', 'why', 'doneAt').get()); },

    async lessons() { return rows(await col('lessons').get()).sort((a, b) => a.at - b.at); },
    async addLesson(data) { const ref = col('lessons').doc(); await ref.set(data); return ref.id; },
    setLesson(id, more) { return col('lessons').doc(id).update(more); },
    removeLesson(id) { return col('lessons').doc(id).delete(); },

    async marks() { return rows(await col('marks').get()).sort((a, b) => a.at - b.at); },
    async mark(id) { const s = await col('marks').doc(id).get(); return s.exists ? { id, ...s.data() } : null; },
    putMark(id, data) { return col('marks').doc(id).set(data); },
    setMark(id, more) { return col('marks').doc(id).update(more); },

    async tests() { return rows(await col('tests').get()).sort((a, b) => a.at - b.at); },
    async test(id) { const s = await col('tests').doc(id).get(); return s.exists ? { id, ...s.data() } : null; },
    async addTest(data) { const ref = col('tests').doc(); await ref.set(data); return ref.id; },
    setTest(id, more) { return col('tests').doc(id).update(more); },

    async spend(keys) { const got = await Promise.all(keys.map((k) => col('spend').doc(k).get())); return got.map((s) => (s.exists ? Number(s.data().usd) || 0 : 0)); },
    async addSpend(keys, usd) { await Promise.all(keys.map((k) => col('spend').doc(k).set({ usd: FieldValue.increment(usd), calls: FieldValue.increment(1) }, { merge: true }))); },

    /* ---- the question list: read from the bank once a day, kept as text here ---- */
    async bankList() {
      const s = await col('bank').doc('list').get();
      if (!s.exists) return null;
      const { at, chunks, questions, rule } = s.data();
      const got = await Promise.all(Array.from({ length: chunks }, (_, i) => col('bank').doc('part-' + i).get()));
      if (got.some((x) => !x.exists || x.data().at !== at)) return null;
      return { at: (rule || 'all') === RULE ? at : 0, questions, parts: JSON.parse(got.map((x) => x.data().v).join('')) };
    },
    async readBank(at) {
      let questions = 0, custom = {};
      const parts = [];
      const take = (id, q) => { questions++; parts.push(...partsOf(id, q, custom).map((p) => ({ key: p.key, qid: p.qid, topic: p.topic, marks: p.marks }))); };
      if (bank) for (const [id, q] of Object.entries(bank)) take(id, q);
      else {
        const own = await this.ownerUid();
        if (!own) return null;
        custom = await this.customTopics(own);
        const src = db.collection('users').doc(own).collection('questions').select('blocks', 'notInSyllabus', ...LEVELS);
        // One at a time as they arrive: some questions are large.
        for await (const d of src.stream()) take(d.id, d.data());
      }
      const text = JSON.stringify(parts), chunks = Math.max(1, Math.ceil(text.length / CHUNK));
      for (let i = 0; i < chunks; i++) await col('bank').doc('part-' + i).set({ at, v: text.slice(i * CHUNK, (i + 1) * CHUNK) });
      await col('bank').doc('list').set({ at, chunks, questions, parts: parts.length, rule: RULE });
      return { at, questions, parts };
    },
    async ownerUid() { const s = await db.collection('config').doc('admin').get(); return s.exists ? String(s.data().uid || '') : ''; },
    /** The topics he added himself, and the level he put each one at: { name: 'P5' }. */
    async customTopics(own) { const s = bank || !own ? null : await db.collection('users').doc(own).collection('settings').doc('topics').get(); return (s && s.exists && s.data().custom) || {}; },
    async question(qid) {
      if (bank) return { q: bank[qid] || null, custom: {} };
      const own = await this.ownerUid();
      if (!own || !qid) return { q: null, custom: {} };
      const [s, custom] = await Promise.all([db.collection('users').doc(own).collection('questions').doc(qid).get(), this.customTopics(own)]);
      return { q: s.exists ? s.data() : null, custom };
    },
    /** One part, fresh from the bank. */
    async part(qid, key) { const { q, custom } = await this.question(qid); return partsOf(qid, q, custom).find((p) => p.key === key) || null; },
    /** Is this question hidden now (Secondary 1)? One that has left the bank is not: his work on it stays as it is. */
    async hides(qid) { const { q, custom } = await this.question(qid); return Sec1.hide(q, custom); },
    /** The live check clears its own folder. Never used on his. */
    async clear() { if (root === 'trainer') throw new Error('never'); await db.recursiveDelete(home); },
  };
}
