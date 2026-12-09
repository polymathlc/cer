'use strict';
// Firestore (Admin SDK) side of the PSLE papers buyers' portal (psle.js).
//
//   trialSettings/pslePortal              { videos, links, intro }  the admin's content
//   trialSettings/pslePortal/codes/{CODE} one access code: label, status, the buyer's
//                                          email and name, session hashes (never keys)
//   trialSettings/pslePortal/sheets/{id}  one exported PDF sent to Study Buddy: its code,
//                                          title, question ids, pages, answer-key pages
//   Storage psle-sheets/{id}.pdf           that PDF (read and written only by these functions)
//
// trialSettings/** is closed to every browser by the /trial rules, so none of this
// needs a Firestore rule of its own.
//
// READ ONLY from the CER app (never written here):
//   config/admin                           the bank owner's uid
//   users/{owner}/settings/paperData       the PSLE Papers list (questions, answers)
//   users/{admin}/settings/paperMap        paper question → bank question
//   users/{admin}/questions/{id}           ONE bank question, when a buyer opens it
const { ShopError } = require('./service');
const { MAIL_COLLECTION } = require('./receipt');
const { PSLE_ROOT, CODES, SHEETS } = require('./psle');

const LIMIT_COLLECTION = 'shop_checkout_limits';
// The CER app's admins (app.js ADMIN_EMAILS): their paper maps and banks.
const CER_ADMIN_EMAILS = Object.freeze(['chungzhikai@gmail.com', 'abigail.yew@stanfordmanpower.com']);
const CODE_ATTEMPTS = 8;
const UID_CACHE_MS = 30 * 60000;

function createPsleStore(db, Timestamp, { uidForEmail = async () => null, bucket = null } = {}) {
  const timestamp = ms => Timestamp.fromMillis(ms);
  const root = () => db.collection(PSLE_ROOT[0]).doc(PSLE_ROOT[1]);
  const codes = () => root().collection(CODES);
  const sheets = () => root().collection(SHEETS);
  const limits = () => db.collection(LIMIT_COLLECTION);
  const mail = () => db.collection(MAIL_COLLECTION);
  const countOf = snapshot => (snapshot.exists ? Number(snapshot.data().count) || 0 : 0);
  const stamp = data => {
    const out = {};
    for (const [k, v] of Object.entries(data)) out[k] = typeof v === 'number' && /At$/.test(k) ? timestamp(v) : v;
    return out;
  };

  let owners = null;
  // The bank owner first (config/admin), then the other CER admins.
  async function adminUids() {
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
    // ─── Study Buddy sheets ───
    async createSheet(sheet) { await sheets().doc(sheet.id).create(stamp(sheet)); },
    async getSheet(id) { const snap = await sheets().doc(id).get(); return snap.exists ? Object.assign({ id: snap.id }, snap.data()) : null; },
    async updateSheet(id, data) { await sheets().doc(id).update(stamp(data)); },
    // Newest first. One equality filter only, so no composite index is needed.
    async listSheets(code, max) {
      const snap = await sheets().where('code', '==', code).limit(200).get();
      const ms = v => (v && typeof v.toMillis === 'function' ? v.toMillis() : Number(v) || 0);
      return snap.docs.map(d => Object.assign({ id: d.id }, d.data())).sort((a, b) => ms(b.createdAt) - ms(a.createdAt)).slice(0, max);
    },
    async saveSheetPdf(path, bytes) {
      if (!bucket) throw new ShopError(503, 'storage-unavailable');
      await bucket.file(path).save(bytes, { contentType: 'application/pdf', resumable: false, metadata: { cacheControl: 'private, max-age=0' } });
    },
    async readSheetPdf(path) {
      if (!bucket) return null;
      try { const [data] = await bucket.file(path).download(); return data; } catch (error) { if (error && error.code === 404) return null; throw error; }
    },
    async loadPapers() {
      const uids = await adminUids();
      let saved = null, recurring = null;
      const map = {};
      if (uids[0]) {
        const s = await db.collection('users').doc(uids[0]).collection('settings').doc('paperData').get();
        const d = s.exists ? s.data() || {} : {};
        if (Array.isArray(d.questions) && d.questions.length) saved = d.questions;
        // The 🔁 recurring concepts the CER page's "print by concept" uses.
        if (Array.isArray(d.recurring) && d.recurring.length) recurring = d.recurring;
      }
      // Every admin's links, the bank owner's winning (as on the CER page for students).
      for (const uid of uids) {
        try {
          const s = await db.collection('users').doc(uid).collection('settings').doc('paperMap').get();
          const m = s.exists && s.data() && s.data().map && typeof s.data().map === 'object' ? s.data().map : {};
          for (const [k, v] of Object.entries(m)) {
            const key = /^\d{4}-\d+$/.test(k) ? 's_' + k.replace('-', '_') : k;
            if (!(key in map) && typeof v === 'string' && v) map[key] = v;
          }
        } catch { /* one admin's map */ }
      }
      return { saved, map, recurring };
    },
    // Many bank questions at once (the paper list's 🎬 / 🧩 marks): id → data, the bank
    // owner's copy winning, read with getAll in chunks so a few hundred links cost a
    // handful of round trips per cache period.
    async loadBankMany(ids) {
      const want = [...new Set((ids || []).filter(id => /^[A-Za-z0-9_-]{1,128}$/.test(String(id))))];
      const found = new Map();
      for (const uid of await adminUids()) {
        const left = want.filter(id => !found.has(id));
        for (let i = 0; i < left.length; i += 100) {
          const refs = left.slice(i, i + 100).map(id => db.collection('users').doc(uid).collection('questions').doc(id));
          if (!refs.length) continue;
          const snaps = await db.getAll(...refs, { fieldMask: ['blocks', 'topic'] });
          for (const s of snaps) if (s.exists && !found.has(s.id)) found.set(s.id, s.data());
        }
      }
      return found;
    },
    async loadBankQuestion(id) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return null;
      for (const uid of await adminUids()) {
        const s = await db.collection('users').doc(uid).collection('questions').doc(id).get();
        if (s.exists) return s.data();
      }
      return null;
    },

    async getCode(code) { const s = await codes().doc(code).get(); return s.exists ? Object.assign({ code }, s.data()) : null; },
    async updateCode(code, data) { await codes().doc(code).update(stamp(data)); },
    async deleteCode(code) { await codes().doc(code).delete(); },
    async listCodes() { return (await codes().get()).docs.map(d => Object.assign({ code: d.id }, d.data())); },
    async countCodes() { const s = await codes().count().get(); return s.data().count || 0; },
    async createCode(generate, build, buildMail) {
      for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
        const code = generate();
        const record = build(code);
        const made = await db.runTransaction(async transaction => {
          const ref = codes().doc(code);
          if ((await transaction.get(ref)).exists) return false;
          transaction.set(ref, stamp(record));
          if (buildMail) {
            const [id, message] = buildMail(record);
            if (message) transaction.set(mail().doc(id), message);
          }
          return true;
        });
        if (made) return record;
      }
      throw new ShopError(503, 'code-clash');
    },
    async sendCodeMail(code, id, message, fields) {
      if (!message) throw new ShopError(400, 'invalid-email');
      const batch = db.batch();
      batch.set(mail().doc(id), message);
      batch.update(codes().doc(code), stamp(fields));
      await batch.commit();
    },
    // Sign up (the code's first email) or sign in (the same email again), as one transaction.
    async enter(code, { email, name, hash, at, devices, welcome, mailId }) {
      return db.runTransaction(async transaction => {
        const ref = codes().doc(code);
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists) return { error: 'code-not-found' };
        const record = Object.assign({ code }, snapshot.data());
        if (record.status === 'revoked') return { error: 'code-revoked' };
        const firstTime = !record.email;
        if (!firstTime && record.email !== email) return { error: 'email-mismatch' };
        const sessions = (Array.isArray(record.sessions) ? record.sessions : []).concat([{ h: hash, at }]).slice(-devices);
        const update = { sessions, lastSeenAt: timestamp(at) };
        if (firstTime) Object.assign(update, { email, name: name || '', status: 'active', registeredAt: timestamp(at) });
        else if (name && !record.name) update.name = name;
        transaction.update(ref, update);
        const saved = Object.assign({}, record, update);
        if (firstTime) {
          const message = welcome(saved);
          if (message) transaction.set(mail().doc(mailId(code)), message);
        }
        return { record: saved, firstTime };
      });
    },
    async dropSession(code, hash) {
      await db.runTransaction(async transaction => {
        const ref = codes().doc(code);
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists) return;
        const sessions = (snapshot.data().sessions || []).filter(s => s && s.h !== hash);
        transaction.update(ref, { sessions });
      });
    },

    async getContent() { const s = await root().get(); return s.exists ? s.data() : null; },
    async saveContent(data) { await root().set(stamp(data), { merge: true }); },

    async countAttempts(quotas, errorCode) {
      const refs = quotas.map(quota => limits().doc(quota.id));
      await db.runTransaction(async transaction => {
        const snapshots = await transaction.getAll(...refs);
        const counts = snapshots.map(countOf);
        if (counts.some((count, index) => count >= quotas[index].maximum)) throw new ShopError(429, errorCode);
        quotas.forEach((quota, index) => transaction.set(refs[index], { count: counts[index] + 1, expiresAt: timestamp(quota.expiresAt) }));
      });
    },
    // Today's AI use for one code (the counters countAttempts keeps).
    async usage(code, day) {
      const [m, b] = await db.getAll(limits().doc('psle-mark-' + code + '-' + day), limits().doc('psle-buddy-' + code + '-' + day));
      return { mark: countOf(m), buddy: countOf(b) };
    }
  };
}

module.exports = { createPsleStore, CER_ADMIN_EMAILS, LIMIT_COLLECTION };
