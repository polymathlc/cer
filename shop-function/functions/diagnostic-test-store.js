'use strict';
// Firestore (Admin SDK) side of the /test diagnostic test site (diagnostic-test.js).
//
//   trialSettings/diagnosticTests/tests/{CODE}            one test: the student, the questions
//                                                          WITH their answer keys, the marks,
//                                                          the report
//   trialSettings/diagnosticTests/tests/{CODE}/answers/{n} the student's answer to question n,
//                                                          with their handwriting
//   trialSettings/diagnosticTests/students/{id}            a 👥 Master Class student account (PIN
//                                                          hash, session hashes, mistake bank state)
//   Storage diagnostic-tests/{CODE}/{id}-{at}.jpg          ✂️ a question's picture cut from a scan
//   trialSettings/diagnosticTests/tests/{CODE}/scans/{p}   page p of the printed worksheet, as
//                                                          scanned by the teacher (base64 JPEG)
//   trialSettings/diagnosticTests/scanJobs/{CODE}          ☁️ the cloud run reading and marking a
//                                                          scan (each write fires diagnosticScanStep)
//
// trialSettings/** is closed to every browser by the /trial rules, so none of this
// needs a Firestore rule of its own.
//
// READ ONLY (never written here):
//   config/mathAdmin                       the /math bank owner's uid
//   users/{owner}/mathQuestions            the /math question bank (no answers)
//   users/{owner}/mathQuestionKeys         its private answers
//   config/admin                           the /cer bank owner's uid
//   users/{admin}/questions                the /cer question bank
//   users/{admin}/settings/topics          the teacher's topic → level list
//   users/{admin}/settings/learningObjectives  the 🎯 science objectives
//   schedule_bookings (kind 'diagnostic')  the /diagnostic bookings a test can belong to
//
// WRITTEN outside trialSettings, only by the teacher's "Fill /diagnostic results":
//   schedule_bookings/{code}.diagnosticReport (the 📝 Results draft /diagnostic/#admin edits)
//   schedule_bookings/{code}.diagnosticTest   { code, at, pct } — which test filled it
const { ShopError } = require('./service');
const { MAIL_COLLECTION } = require('./receipt');
const { TEST_ROOT, TESTS, ANSWERS, SCANS, SCAN_JOBS, STUDENTS } = require('./diagnostic-test');

const LIMIT_COLLECTION = 'shop_checkout_limits';
const BOOKINGS = 'schedule_bookings';
// The CER app's admins (app.js ADMIN_EMAILS): the science bank is theirs.
const CER_ADMIN_EMAILS = Object.freeze(['chungzhikai@gmail.com', 'abigail.yew@stanfordmanpower.com']);
const CODE_ATTEMPTS = 8;
const UID_CACHE_MS = 30 * 60000;

function createDiagnosticTestStore(db, Timestamp, { uidForEmail = async () => null, bucket = null } = {}) {
  const timestamp = ms => Timestamp.fromMillis(ms);
  const root = () => db.collection(TEST_ROOT[0]).doc(TEST_ROOT[1]);
  const tests = () => root().collection(TESTS);
  const answers = code => tests().doc(code).collection(ANSWERS);
  const scans = code => tests().doc(code).collection(SCANS);
  const students = () => root().collection(STUDENTS);
  const jobs = () => root().collection(SCAN_JOBS);
  const limits = () => db.collection(LIMIT_COLLECTION);
  const mail = () => db.collection(MAIL_COLLECTION);
  const countOf = snapshot => (snapshot.exists ? Number(snapshot.data().count) || 0 : 0);
  const stamp = data => {
    const out = {};
    for (const [k, v] of Object.entries(data)) out[k] = typeof v === 'number' && /At$|^deadline$/.test(k) ? timestamp(v) : v;
    return out;
  };

  let owners = null;
  async function cerAdminUids() {
    if (owners && Date.now() - owners.at < UID_CACHE_MS) return owners.list;
    const list = [];
    try {
      const s = await db.collection('config').doc('admin').get();
      const uid = s.exists ? s.data().uid : '';
      if (typeof uid === 'string' && uid) list.push(uid);
    } catch { /* the other admins still count */ }
    for (const email of CER_ADMIN_EMAILS) {
      try { const uid = await uidForEmail(email); if (uid && !list.includes(uid)) list.push(uid); } catch { /* no account */ }
    }
    owners = { at: Date.now(), list };
    return list;
  }

  return {
    async loadMathBank() {
      const cfg = await db.collection('config').doc('mathAdmin').get();
      const owner = cfg.exists ? String((cfg.data() || {}).uid || '') : '';
      if (!owner) return { questions: [], keys: {} };
      const [qs, ks] = await Promise.all([
        db.collection('users').doc(owner).collection('mathQuestions').get(),
        db.collection('users').doc(owner).collection('mathQuestionKeys').get().catch(() => ({ docs: [] }))
      ]);
      const keys = {};
      for (const d of ks.docs) keys[d.id] = d.data() || {};
      return { questions: qs.docs.map(d => Object.assign({}, d.data() || {}, { id: d.id })), keys };
    },
    async loadCerBank() {
      const uids = await cerAdminUids();
      const questions = [], seen = new Set();
      let topicLevels = {}, objectives = null;
      for (const [i, uid] of uids.entries()) {
        const user = db.collection('users').doc(uid);
        if (i === 0) {
          try {
            const t = await user.collection('settings').doc('topics').get();
            const data = t.exists ? t.data() || {} : {};
            if (data.custom && typeof data.custom === 'object') topicLevels = Object.assign({}, data.custom);
          } catch { /* the default topic list */ }
          try {
            const lo = await user.collection('settings').doc('learningObjectives').get();
            if (lo.exists) objectives = lo.data() || null;
          } catch { /* the seed list */ }
        }
        const snap = await user.collection('questions').get();
        snap.forEach(d => {
          if (seen.has(d.id)) return;
          seen.add(d.id);
          questions.push(Object.assign({}, d.data() || {}, { id: d.id }));
        });
      }
      return { questions, topicLevels, objectives };
    },

    // ⚡ Questions that /test handed to Rapid add (cer app.js and math index.html
    // stamp them fromTest: { code, n }), in vetting or already approved into the
    // bank. Each comes back with where it is and, for an approved maths question,
    // its private answers.
    async findFromTest(code) {
      const out = [];
      const grab = async (bank, where, ref, keysRef) => {
        try {
          const snap = await ref.where('fromTest.code', '==', code).limit(200).get();
          for (const d of snap.docs) {
            let key = null;
            if (keysRef) { try { const k = await keysRef.doc(d.id).get(); key = k.exists ? k.data() || null : null; } catch { key = null; } }
            out.push({ bank, where, id: d.id, data: Object.assign({}, d.data() || {}, { id: d.id }), key });
          }
        } catch { /* that list is not there: the others still count */ }
      };
      for (const uid of await cerAdminUids()) {
        const user = db.collection('users').doc(uid);
        await grab('cer', 'vetting', user.collection('vetting'));
        await grab('cer', 'bank', user.collection('questions'));
      }
      try {
        const cfg = await db.collection('config').doc('mathAdmin').get();
        const owner = cfg.exists ? String((cfg.data() || {}).uid || '') : '';
        if (owner) {
          const user = db.collection('users').doc(owner);
          await grab('math', 'vetting', user.collection('mathVetting'));
          await grab('math', 'bank', user.collection('mathQuestions'), user.collection('mathQuestionKeys'));
        }
      } catch { /* no maths bank owner */ }
      return out;
    },
    async getTest(code) { const s = await tests().doc(code).get(); return s.exists ? Object.assign({ code }, s.data()) : null; },
    async updateTest(code, data) { await tests().doc(code).update(stamp(data)); },
    async listTests() {
      const snap = await tests().orderBy('createdAt', 'desc').limit(300).get();
      return snap.docs.map(d => Object.assign({ code: d.id }, d.data()));
    },
    async createTest(generate, build) {
      for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
        const code = generate();
        const record = build(code);
        const made = await db.runTransaction(async transaction => {
          const ref = tests().doc(code);
          if ((await transaction.get(ref)).exists) return false;
          transaction.set(ref, stamp(record));
          return true;
        });
        if (made) return record;
      }
      throw new ShopError(503, 'code-clash');
    },
    async deleteTest(code) {
      const [snap, pages] = await Promise.all([answers(code).get(), scans(code).get()]);
      const batch = db.batch();
      snap.docs.forEach(d => batch.delete(d.ref));
      pages.docs.forEach(d => batch.delete(d.ref));
      batch.delete(tests().doc(code));
      await batch.commit();
    },
    // Only one marking run at a time: the first Finish claims it; a run that died
    // (no word for `staleMs`) can be claimed again.
    async claimMarking(code, at, staleMs) {
      return db.runTransaction(async transaction => {
        const ref = tests().doc(code);
        const s = await transaction.get(ref);
        if (!s.exists) return false;
        const d = s.data();
        const markingAt = d.markingAt && typeof d.markingAt.toMillis === 'function' ? d.markingAt.toMillis() : 0;
        if (d.status === 'marking' && at - markingAt < staleMs) return false;
        if (d.status !== 'started' && d.status !== 'marking') return false;
        transaction.update(ref, { status: 'marking', markingAt: timestamp(at), submittedAt: timestamp(at) });
        return true;
      });
    },
    // ☁️ The cloud run of a scan. Times are plain milliseconds (…Ms), never stamped.
    async getScanJob(code) { const s = await jobs().doc(code).get(); return s.exists ? s.data() : null; },
    async saveScanJob(code, job) { await jobs().doc(code).set(job); },
    // The step `seq` is taken by one run only: queued → running. A running step that has
    // said nothing for staleMs died and is taken again; a fresh one answers busy.
    async claimScanJob(code, seq, at, staleMs) {
      return db.runTransaction(async transaction => {
        const ref = jobs().doc(code);
        const s = await transaction.get(ref);
        if (!s.exists) return null;
        const d = s.data();
        if (d.seq !== seq) return null;
        if (d.state === 'running' && at - (Number(d.atMs) || 0) <= staleMs) return { busy: true };
        if (d.state !== 'queued' && d.state !== 'running') return null;
        const fields = { state: 'running', atMs: at, tries: d.state === 'running' ? (Number(d.tries) || 0) + 1 : Number(d.tries) || 0 };
        transaction.update(ref, fields);
        return Object.assign({}, d, fields);
      });
    },
    // The next step, written only if no newer run replaced this one.
    async advanceScanJob(code, seq, next) {
      return db.runTransaction(async transaction => {
        const ref = jobs().doc(code);
        const s = await transaction.get(ref);
        if (!s.exists || s.data().seq !== seq) return false;
        transaction.set(ref, next);
        return true;
      });
    },
    // 👥 Students.
    async getStudent(id) { const s = await students().doc(id).get(); return s.exists ? Object.assign({ id }, s.data()) : null; },
    async updateStudent(id, data) { await students().doc(id).update(stamp(data)); },
    async listStudents() { const snap = await students().limit(1000).get(); return snap.docs.map(d => Object.assign({ id: d.id }, d.data())); },
    async deleteStudent(id) { await students().doc(id).delete(); },
    async createStudent(generate, build) {
      for (let attempt = 0; attempt < CODE_ATTEMPTS * 3; attempt++) {
        const id = generate();
        const record = build(id);
        const made = await db.runTransaction(async transaction => {
          const ref = students().doc(id);
          if ((await transaction.get(ref)).exists) return false;
          transaction.set(ref, stamp(record));
          return true;
        });
        if (made) return Object.assign({ id }, record);
      }
      throw new ShopError(503, 'code-clash');
    },
    async listTestsByStudent(id) {
      const snap = await tests().where('studentId', '==', id).limit(300).get();
      return snap.docs.map(d => Object.assign({ code: d.id }, d.data()));
    },
    async getAnswers(code) {
      const snap = await answers(code).get();
      const out = {};
      snap.docs.forEach(d => { out[d.id] = d.data(); });
      return out;
    },
    async saveAnswer(code, n, data) { await answers(code).doc(String(n)).set(stamp(data)); },

    // The scanned pages of the printed worksheet.
    // ✂️ A picture cut out of a scanned page: kept in Storage with a download token, so
    // an <img> (and Chung GPT) can open it like any bank picture.
    async saveImage(path, bytes) {
      if (!bucket) throw new ShopError(503, 'storage-unavailable');
      const token = require('crypto').randomUUID();
      await bucket.file(path).save(bytes, { resumable: false, metadata: { contentType: 'image/jpeg', cacheControl: 'public, max-age=31536000', metadata: { firebaseStorageDownloadTokens: token } } });
      return 'https://firebasestorage.googleapis.com/v0/b/' + bucket.name + '/o/' + encodeURIComponent(path) + '?alt=media&token=' + token;
    },
    async saveScan(code, page, data) { await scans(code).doc(String(page)).set({ page, image: data.image, at: timestamp(data.at) }); },
    async getScans(code, only = null) {
      const out = {};
      if (only) {
        const snaps = await Promise.all(only.map(p => scans(code).doc(String(p)).get()));
        snaps.forEach((d, i) => { if (d.exists) out[only[i]] = d.data(); });
        return out;
      }
      const snap = await scans(code).get();
      snap.docs.forEach(d => { out[d.id] = d.data(); });
      return out;
    },
    async scanPages(code) {
      const snap = await scans(code).select('page').get();
      return snap.docs.map(d => Number(d.id)).filter(n => Number.isInteger(n) && n > 0);
    },
    async clearScans(code) {
      const snap = await scans(code).get();
      if (!snap.size) return;
      const batch = db.batch();
      snap.docs.forEach(d => batch.delete(d.ref));
      await batch.commit();
    },

    async sendMail(id, message, code, fields) {
      if (!message) throw new ShopError(400, 'invalid-email');
      const batch = db.batch();
      batch.set(mail().doc(id), message);
      batch.update(tests().doc(code), stamp(fields));
      await batch.commit();
    },

    async listDiagnosticBookings() {
      const snap = await db.collection(BOOKINGS).where('kind', '==', 'diagnostic').limit(400).get();
      return snap.docs.map(d => Object.assign({ code: d.id }, d.data()));
    },
    async getBooking(code) { const s = await db.collection(BOOKINGS).doc(code).get(); return s.exists ? s.data() : null; },
    async saveBookingDraft(code, draft, link) {
      await db.collection(BOOKINGS).doc(code).update({ diagnosticReport: draft, diagnosticTest: { code: link.code, at: timestamp(link.at), pct: link.pct },
        reportUpdatedAt: timestamp(link.at) });
    },

    async countAttempts(quotas, errorCode) {
      const refs = quotas.map(quota => limits().doc(quota.id));
      await db.runTransaction(async transaction => {
        const snapshots = await transaction.getAll(...refs);
        const counts = snapshots.map(countOf);
        if (counts.some((count, index) => count >= quotas[index].maximum)) throw new ShopError(429, errorCode);
        quotas.forEach((quota, index) => transaction.set(refs[index], { count: counts[index] + 1, expiresAt: timestamp(quota.expiresAt) }));
      });
    }
  };
}

module.exports = { createDiagnosticTestStore, CER_ADMIN_EMAILS, LIMIT_COLLECTION };
