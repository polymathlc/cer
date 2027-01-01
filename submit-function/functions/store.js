// 📤 Submit for marking — where the work is kept.
//
// onlineSettings/submissions/items/{id}            whose, which worksheet, when, marked
// onlineSettings/submissions/items/{id}/pages/{n}  one page picture (JPEG bytes)
//
// WHY THERE. This is children's schoolwork, and the shared project's Storage folders and
// most Firestore collections can be read by other accounts. Anything NESTED under
// onlineSettings is closed to every browser, signed in or not, admin or not: the live
// polymath-online-v1 rules take the path out of the shared catch-all and allow only the
// top-level settings documents (tools/online-rules.mjs). So this function is the only way
// in, it checks who is asking every time, and no rules had to change.
const PAGES_AT_ONCE = 8;

export function createStore(db) {
  const items = db.collection('onlineSettings').doc('submissions').collection('items');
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
  };
}
