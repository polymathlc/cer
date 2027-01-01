// Firebase Cloud Function: onlineSubmissions  (📤 Submit for marking, v1.4.1)
//
// Students of Polymath Online (polymathlc.com.sg/online) photograph or upload a finished
// worksheet; the pages are kept privately and the teacher opens each submission as one PDF.
//
//   Authorization: Bearer <Firebase ID token>   (always; guests are refused)
//   POST { action: 'start',  id, courseId, worksheetId, child, pages }  → { id, state, have: [page numbers] }
//   POST { action: 'page',   id, n, jpeg (base64) }                     → { n }
//   POST { action: 'finish', id, pages }                                → { submission }
//   POST { action: 'mine' }                                             → { items }          the sender's own
//   POST { action: 'pdf',    id }                                       → application/pdf     sender or admin
//   POST { action: 'list',   before? }                                  → { items, more }     admins
//   POST { action: 'mark',   id, marked }                               → { submission }      admins
//   Chung GPT's marking and the teacher's changes (admins only):
//   POST { action: 'marking', id }                                      → { submission, rev, pages: [{ n, w, h, marks }] }
//   POST { action: 'picture', id, n }                                   → image/jpeg
//   POST { action: 'save',    id, rev, pages: [{ n, marks }] }          → { rev, submission }
//   POST { action: 'remark',  id }                                      → { submission }      Chung GPT marks it afresh
//   POST { action: 'release', id, released }                            → { submission }      the family sees the marks, or no longer does
//
// onlineSubmissionMark is the other half: writing ai.state 'queued' on a submission starts
// it, and Chung GPT marks the pages in the background (marker.js, ai.js).
//
// `id` is made by the page, so a send that broke off is simply sent again: pages that
// already arrived are skipped, and a second Finish changes nothing.
// Rules: core.js. Steps: service.js. Where it is kept, and why no browser can read it: store.js.
import { onRequest } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { defineSecret } from 'firebase-functions/params';
import { logger } from 'firebase-functions';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { VERSION, LIMITS, ORIGINS, DEV_ORIGIN, SubmitError, REFUSALS, originAllowed, bearerToken } from './core.js';
import { createService } from './service.js';
import { createStore } from './store.js';
import { createAi } from './ai.js';
import { createMarker } from './marker.js';
import Taught from './taught.cjs';

initializeApp();
const store = createStore(getFirestore());
// What Zhi Kai taught ChungGPT on /trainer, read on the server only (taught.cjs).
// Nobody is waiting on this marking, so a slow first read is waited for, not skipped.
const taught = Taught.createTaught({ waitMs: 5000, read: async (path) => { const s = await getFirestore().doc(path).get(); return s.exists ? s.data() : null; } });
const run = createService({ store });
// Chung GPT's two keys, the ones /test and Homework Helper already use. Only the marking trigger can read them.
const openaiKey = defineSecret('OPENAI_API_KEY'), geminiKey = defineSecret('GEMINI_API_KEY');
// Never the child, the worksheet or the answers: only what failed.
const marker = createMarker({ store, taught, ai: createAi({ apiKey: () => openaiKey.value(), backupKey: () => geminiKey.value() }), log: (what, more) => logger.warn('onlineSubmissionMark ' + what, more) });

export const onlineSubmissionMark = onDocumentWritten(
  { document: 'onlineSettings/submissions/items/{id}', region: 'us-central1', secrets: [openaiKey, geminiKey], timeoutSeconds: 540, memory: '1GiB', maxInstances: 5, concurrency: 1, retry: false },
  async (event) => {
    const ai = (snap) => (snap && snap.exists && snap.data().ai) || {};
    const before = ai(event.data && event.data.before), after = ai(event.data && event.data.after);
    if (after.state !== 'queued' || (before.state === 'queued' && before.turn === after.turn)) return;
    const began = Date.now(), end = await marker.mark(event.params.id);
    logger.info('onlineSubmissionMark', { end, seconds: Math.round((Date.now() - began) / 1000) });
  }
);

export const onlineSubmissions = onRequest(
  { region: 'us-central1', cors: [...ORIGINS, DEV_ORIGIN], timeoutSeconds: 120, memory: '1GiB', maxInstances: 5, concurrency: 10, invoker: 'public' },
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
    if (req.method === 'GET') { res.status(200).json({ ok: true, service: 'onlineSubmissions', version: VERSION }); return; }
    if (req.method !== 'POST') { res.status(405).json({ ok: false, error: 'Use POST.' }); return; }
    const origin = req.get('origin') || '';
    if (origin && !originAllowed(origin)) { res.status(403).json({ ok: false, error: 'This page is not allowed to send worksheets.' }); return; }
    let action = '';
    try {
      if ((req.rawBody ? req.rawBody.length : 0) > LIMITS.bodyBytes) throw new SubmitError(413, 'page-too-big', 'That page is too large. Please take it again.');
      const idToken = bearerToken(req.get('authorization'));
      if (!idToken) throw new SubmitError(401, 'signed-out', REFUSALS['signed-out']);
      let token;
      try { token = await getAuth().verifyIdToken(idToken); } catch (_) {
        throw new SubmitError(401, 'signed-out', 'Your sign-in has expired. Please reload the page and sign in again.');
      }
      action = String((req.body && req.body.action) || '').slice(0, 20);
      const out = await run(token, req.body);
      if (out.pdf) { res.status(200).set('Content-Type', 'application/pdf').set('X-Content-Type-Options', 'nosniff').send(out.pdf); return; }
      if (out.jpeg) { res.status(200).set('Content-Type', 'image/jpeg').set('X-Content-Type-Options', 'nosniff').send(out.jpeg); return; }
      res.status(200).json({ ok: true, ...out });
    } catch (err) {
      const known = err instanceof SubmitError;
      // Never the child's name, the account or the pictures: only what failed.
      if (!known || err.status >= 500) logger.error('onlineSubmissions failed', { action, message: known ? err.code : err && err.message });
      res.status(known ? err.status : 500).json({ ok: false, code: known ? err.code : 'error', missing: known ? err.missing : undefined,
        error: known ? err.message : 'Something went wrong. Please try again.' });
    }
  }
);
