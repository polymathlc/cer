// 📤 Submit for marking — where the work is kept.
//
// onlineSettings/submissions/items/{id}            whose, which worksheet, when, marked
// onlineSettings/submissions/items/{id}/pages/{n}  one page picture (JPEG bytes)
// onlineSettings/submissions/items/{id}/marking/{n} the marks on that page (marks.cjs), and whose run made them
// onlineSettings/submissions/items/{id}/first/{run-n}  what Chung GPT gave that page FIRST, never written over
// onlineSettings/submissions/items/{id}/final/{run-n}  the teacher's own marks on a page that is being marked afresh
// onlineSettings/submissions/keys/{worksheet_day}  an answer key as words, read once for a whole class
// onlineSettings/submissions/spend/{day}           what Chung GPT cost that day, all together
//
// WHY THERE. This is children's schoolwork, and the shared project's Storage folders and
// most Firestore collections can be read by other accounts. Anything NESTED under
// onlineSettings is closed to every browser, signed in or not, admin or not: the live
// polymath-online-v1 rules take the path out of the shared catch-all and allow only the
// top-level settings documents (tools/online-rules.mjs). So this function is the only way
// in, it checks who is asking every time, and no rules had to change.
import { FieldValue } from 'firebase-admin/firestore';
import { newestKey, sameSheet } from './core.js';
import { MARKING } from './marker.js';

const PAGES_AT_ONCE = 8;

export function createStore(db, { fetchImpl = fetch } = {}) {
  const home = db.collection('onlineSettings').doc('submissions');
  const items = db.collection('onlineSettings').doc('submissions').collection('items');
  const markingOf = (id) => items.doc(id).collection('marking');
  // 🧠 BEFORE AND AFTER (Zhi Kai, 2 Jan 2027). The teacher's save replaces marking/{n}, so what
  // Chung GPT gave first was gone with the first tap. `first` keeps it beside the teacher's marks:
  // written once by the run that made it, never by a save. Nobody is shown it, families least of all.
  const firstOf = (id, run, n) => items.doc(id).collection('first').doc(run + '-' + n);
  const rows = (snap) => snap.docs.map((x) => ({ id: x.id, data: x.data() }));
  return {
    async sender(token) {
      const [record, member] = await Promise.all([db.collection('studentAccess').doc(token.uid).get(), db.collection('onlineMembers').doc(token.uid).get()]);
      return { record: record.exists ? record.data() : null, member: member.exists ? member.data() : null };
    },
    async course(id) { const s = await db.collection('onlineCourses').doc(id).get(); return s.exists ? s.data() : null; },
    async worksheetName(id) { const s = await db.collection('pdfAnnotator').doc(id).get(); return s.exists ? String(s.data().name || '').slice(0, 200) : ''; },
    async get(id) { const s = await items.doc(id).get(); return s.exists ? s.data() : null; },
    create(id, data) { return items.doc(id).create(data); },
    update(id, data) { return items.doc(id).update(data); },
    async remove(id) { await db.recursiveDelete(items.doc(id)); },
    async byUid(uid) { return rows(await items.where('uid', '==', uid).get()); },
    async unmarked() { return rows(await items.where('marked', '==', false).limit(1000).get()); },
    async recent(before, limit) {
      let q = items.where('sentAt', '>', 0).orderBy('sentAt', 'desc');
      if (before) q = q.startAfter(before);
      return rows(await q.limit(limit).get());
    },
    putPage(id, n, page) { return items.doc(id).collection('pages').doc(String(n)).set({ n, ...page }); },
    async pageNumbers(id) { return (await items.doc(id).collection('pages').select('n').get()).docs.map((x) => x.data().n).sort((a, b) => a - b); },
    async pages(id) {
      const numbers = await this.pageNumbers(id), out = [];
      for (let i = 0; i < numbers.length; i += PAGES_AT_ONCE) {
        const part = await Promise.all(numbers.slice(i, i + PAGES_AT_ONCE).map((n) => items.doc(id).collection('pages').doc(String(n)).get()));
        for (const s of part) { const d = s.data(); out.push({ jpeg: Buffer.from(d.jpeg), w: d.w, h: d.h, channels: d.channels }); }
      }
      return out;
    },
    async page(id, n) {
      const s = await items.doc(id).collection('pages').doc(String(n)).get();
      if (!s.exists) return null;
      const d = s.data();
      return { jpeg: Buffer.from(d.jpeg), w: d.w, h: d.h, channels: d.channels };
    },
    async pageSizes(id) { return (await items.doc(id).collection('pages').select('n', 'w', 'h').get()).docs.map((x) => x.data()).sort((a, b) => a.n - b.n); },

    /* ---- Marks ---- */
    async marking(id) { return (await markingOf(id).get()).docs.map((x) => x.data()).sort((a, b) => a.n - b.n); },
    putMarking(id, n, data) {
      const batch = db.batch();
      batch.set(markingOf(id).doc(String(n)), data);
      batch.set(firstOf(id, data.run, n), data);
      return batch.commit();
    },
    /** Chung GPT's first marks, every run of them: [{ run, n, marks, note }]. */
    async firstMarking(id) { return (await items.doc(id).collection('first').get()).docs.map((x) => x.data()).sort((a, b) => a.run - b.run || a.n - b.n); },
    /** The teacher's marks are put by before a fresh marking takes their place. */
    async keepFinal(id, pages) {
      const batch = db.batch();
      for (const p of pages) batch.set(items.doc(id).collection('final').doc((p.run || 0) + '-' + p.n), p);
      await batch.commit();
    },
    /** The teacher's save: whole pages of marks, and only on top of the version that was on screen.
        `firsts`: pages marked before the first marks were kept. They are kept now, if nothing is there. */
    async saveMarking(id, rev, pages, change, firsts = []) {
      return db.runTransaction(async (tx) => {
        const s = await tx.get(items.doc(id));
        if (!s.exists || (s.data().rev || 0) !== rev) return false;
        const there = await Promise.all(firsts.map((p) => tx.get(firstOf(id, p.run, p.n))));
        firsts.forEach((p, i) => { if (!there[i].exists) tx.set(firstOf(id, p.run, p.n), p); });
        for (const p of pages) tx.set(markingOf(id).doc(String(p.n)), p);
        tx.update(items.doc(id), { ...change, rev: rev + 1 });
        return true;
      });
    },
    /** One run takes the work, so two events for the same send mark it once. */
    async claimMarking(id, at) {
      return db.runTransaction(async (tx) => {
        const s = await tx.get(items.doc(id)), d = s.exists ? s.data() : null;
        if (!d || d.state !== 'sent' || !d.ai || d.ai.state !== 'queued') return null;
        const runs = (d.ai.runs || 0) + 1;
        if (runs > MARKING.runs) { tx.update(items.doc(id), { 'ai.state': 'failed', 'ai.code': 'stopped' }); return null; }
        tx.update(items.doc(id), { 'ai.state': 'marking', 'ai.startedAt': at, 'ai.runs': runs });
        return { ...d, ai: { ...d.ai, state: 'marking', startedAt: at, runs } };
      });
    },
    async endMarking(id, run, { state, score, ...more }) {
      return db.runTransaction(async (tx) => {
        const s = await tx.get(items.doc(id)), d = s.exists ? s.data() : null;
        if (!d || !d.ai || d.ai.run !== run) return;
        tx.update(items.doc(id), { ai: { ...d.ai, ...more, state }, ...(score ? { score, edited: false, rev: (d.rev || 0) + 1 } : {}) });
      });
    },
    async requeue(id, run, more = {}) {
      return db.runTransaction(async (tx) => {
        const s = await tx.get(items.doc(id)), d = s.exists ? s.data() : null;
        if (!d || !d.ai || d.ai.run !== run) return;
        tx.update(items.doc(id), { ai: { ...d.ai, ...more, state: 'queued', turn: (d.ai.turn || 0) + 1, at: Date.now() } });
      });
    },

    /* ---- The answer key ----
       The worksheet's own newest key; else the one its class takes from another class (Shared
       answer keys); else any other class's copy of the same worksheet. The student never sees
       from here which there is. */
    async keySource(courseId, ws) {
      const sheets = db.collection('pdfAnnotator'), courses = db.collection('onlineCourses');
      const get = async (ref) => { const s = await ref.get(); return s.exists ? s.data() : null; };
      const [course, mine] = await Promise.all([get(courses.doc(courseId)), get(sheets.doc(ws))]);
      const as = (doc, id, from) => { const k = newestKey(doc); return k ? { id: id + '_' + k.day + '_' + k.at, ws: id, day: k.day, url: k.url, pages: k.pages, from } : null; };
      const entry = (course && course.sharedKeys && course.sharedKeys[ws]) || null, own = as(mine, ws, 'own');
      let shared = null;
      if (entry && entry.ws && !entry.own) shared = as(await get(sheets.doc(String(entry.ws))), String(entry.ws), 'shared');
      else if (!(entry && entry.own) && course && course.shareFrom) {
        const other = await get(courses.doc(String(course.shareFrom))), ids = other && Array.isArray(other.worksheetIds) ? other.worksheetIds.slice(0, 200).map(String) : [];
        if (ids.length) {
          const docs = {};
          for (const s of await db.getAll(...ids.map((id) => sheets.doc(id)), { fieldMask: ['name', 'onlineCopiedFrom', 'answerKeys'] })) if (s.exists) docs[s.id] = s.data();
          const same = sameSheet(ws, mine, ids, docs);
          if (same) shared = as(docs[same], same, 'shared');
        }
      }
      if (shared && (!own || (entry && entry.ws) || course.shareMode === 'replace')) return shared;
      if (own) return own;
      const root = (mine && mine.onlineCopiedFrom) || ws, found = [];
      if (root !== ws) found.push(as(await get(sheets.doc(String(root))), String(root), 'copy'));
      for (const s of (await sheets.where('onlineCopiedFrom', '==', root).select('answerKeys').limit(20).get()).docs) found.push(as(s.data(), s.id, 'copy'));
      return found.filter(Boolean).sort((a, b) => (a.day < b.day ? 1 : -1))[0] || null;
    },
    async selfTestKey() { const s = await home.collection('keys').doc('selftest').get(); return s.exists ? { id: 'selftest-read', ws: 'selftest', day: '', pdf: Buffer.from(s.data().pdf), pages: s.data().pages, from: 'own' } : null; },
    async removeSelfTestKey() { for (const id of ['selftest', 'selftest-read']) await home.collection('keys').doc(id).delete(); },
    async getKey(id) { const s = await home.collection('keys').doc(id).get(); return s.exists ? s.data() : null; },
    putKey(id, data) { return home.collection('keys').doc(id).set(data); },
    async keyPdf(url, max) {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error('key-' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > max || buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('key-size');
      return buf;
    },

    /* ---- What it cost ---- */
    async spend(day) { const s = await home.collection('spend').doc(day).get(); return s.exists ? Number(s.data().usd) || 0 : 0; },
    addSpend(day, usd) { return home.collection('spend').doc(day).set({ usd: FieldValue.increment(usd), calls: FieldValue.increment(1) }, { merge: true }); },
  };
}
