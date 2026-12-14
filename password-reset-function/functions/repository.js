'use strict';
// Firestore and Firebase Auth behind the small interfaces service.js asks for.
// Everything is written with the Admin SDK, under paths the live Polymath Online
// rules already close to every browser:
//   onlineSettings/passwordReset/tokens/{sha256}     one row per emailed link
//   onlineSettings/passwordReset/limits/{quota}      hourly / daily counters
//   onlineSettings/passwordReset/smokeMail/{id}      the deploy check's "emails"
//   mail/polymath-online-password-reset-{id}         the real email (Trigger Email)
const { ResetError } = require('./service');

function createRepository(db, Timestamp) {
  const root = db.collection('onlineSettings').doc('passwordReset');
  const tokens = root.collection('tokens');
  const limits = root.collection('limits');
  const smokeMail = root.collection('smokeMail');
  const ts = ms => Timestamp.fromMillis(ms);

  return {
    async consume(quotas) {
      const refs = quotas.map(q => limits.doc(q.id));
      await db.runTransaction(async tx => {
        const rows = await tx.getAll(...refs);
        const counts = rows.map(r => (r.exists ? Number(r.data().count) || 0 : 0));
        if (counts.some((c, i) => c >= quotas[i].maximum)) throw new ResetError(429, 'too-many-requests');
        quotas.forEach((q, i) => tx.set(refs[i], { count: counts[i] + 1, expiresAt: ts(q.expiresAt) }));
      });
    },
    async studentAccessFor(uid) {
      const snap = await db.collection('studentAccess').doc(uid).get();
      return snap.exists ? snap.data() : null;
    },
    async uidsWithParentEmail(email, max) {
      const snap = await db.collection('studentAccess').where('parentEmail', '==', email).limit(max).get();
      return snap.docs.map(d => d.id);
    },
    async hasPendingInvite(email) {
      const snap = await db.collection('onlineInvites').where('emailLower', '==', email).limit(10).get();
      return snap.docs.some(d => !['joined', 'revoked'].includes(String(d.data().status || 'pending')));
    },
    async saveRequest({ tokens: rows, mailId, mail, smoke }) {
      const batch = db.batch();
      rows.forEach(row => batch.create(tokens.doc(row.hash), row.data));
      batch.create(smoke ? smokeMail.doc(mailId) : db.collection('mail').doc(mailId), mail);
      await batch.commit();
    },
    async readToken(hash) {
      const snap = await tokens.doc(hash).get();
      return snap.exists ? snap.data() : null;
    },
    async useToken(hash, now, kind) {
      const ref = tokens.doc(hash);
      return db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        if (!snap.exists) return { ok: false, error: 'link-invalid' };
        const row = snap.data();
        if ((row.kind || 'reset') !== kind) return { ok: false, error: 'link-invalid' };
        if (row.usedAt) return { ok: false, error: 'link-used' };
        if (Number(row.expiresAt) <= now) return { ok: false, error: 'link-expired' };
        tx.update(ref, { usedAt: now });
        return { ok: true, row };
      });
    },
    async cleanup(now) {
      let removed = 0;
      const old = await tokens.where('removeAt', '<=', now).limit(50).get();
      if (!old.empty) {
        const batch = db.batch();
        old.docs.forEach(d => {
          batch.delete(d.ref);
          const id = d.data().mailId;
          if (id) { batch.delete(db.collection('mail').doc(id)); batch.delete(smokeMail.doc(id)); }
          removed++;
        });
        await batch.commit();
      }
      const stale = await limits.where('expiresAt', '<=', ts(now)).limit(50).get();
      if (!stale.empty) {
        const batch = db.batch();
        stale.docs.forEach(d => { batch.delete(d.ref); removed++; });
        await batch.commit();
      }
      return removed;
    }
  };
}

function toUser(record) {
  if (!record) return null;
  return {
    uid: record.uid, email: record.email || '', disabled: !!record.disabled, displayName: record.displayName || '', emailVerified: !!record.emailVerified,
    providers: (record.providerData || []).map(p => p.providerId)
  };
}

function createAuthAdapter(auth) {
  const missing = error => error && (error.code === 'auth/user-not-found');
  return {
    async userByEmail(email) {
      try { return toUser(await auth.getUserByEmail(email)); } catch (error) { if (missing(error)) return null; throw error; }
    },
    async userByUid(uid) {
      try { return toUser(await auth.getUser(uid)); } catch (error) { if (missing(error)) return null; throw error; }
    },
    async createUser(email) {
      try { return toUser(await auth.createUser({ email, emailVerified: false })); }
      catch (error) { if (error && error.code === 'auth/email-already-exists') return toUser(await auth.getUserByEmail(email)); throw error; }
    },
    async verifyIdToken(idToken) {
      const decoded = await auth.verifyIdToken(idToken, true);
      return { uid: decoded.uid, email: decoded.email || '' };
    },
    async setVerified(uid) {
      await auth.updateUser(uid, { emailVerified: true });
    },
    async setPassword(uid, password, verify) {
      await auth.updateUser(uid, verify ? { password, emailVerified: true } : { password });
    }
  };
}

module.exports = { createRepository, createAuthAdapter, toUser };
