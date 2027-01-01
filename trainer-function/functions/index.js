// Firebase Cloud Function: chungTrainer  (🧠 the ChungGPT trainer, v1.2.0)
//
// polymathlc.com.sg/trainer, for ONE account: chungzhikai@gmail.com. ChungGPT answers
// open-ended questions from the CER bank, he corrects it (typed or spoken), it marks
// made-up answers and is scored against his own marks. Steps: service.js. Rules: core.js.
// What ChungGPT is asked: ai.js. Where it is kept, and why no browser can read it: store.js.
//
//   Authorization: Bearer <Firebase ID token>, checked on every request
//   POST { action, … } → { ok: true, … }
//
// No student work and no student's name ever comes here: the answers he marks are made up.
import { createRequire } from 'node:module';
import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { logger } from 'firebase-functions';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { VERSION, LIMITS, ORIGINS, DEV_ORIGIN, TrainerError, originAllowed, bearerToken, whoIs } from './core.js';
import { createStore } from './store.js';
import { createService } from './service.js';
import { createAi } from './ai.js';
import { SELF_TEST_BANK } from './selftest-bank.js';

const { objectives } = createRequire(import.meta.url)('./science-objectives.json');
initializeApp();
const db = getFirestore();
const openaiKey = defineSecret('OPENAI_API_KEY'), geminiKey = defineSecret('GEMINI_API_KEY');
const makeAi = (more) => createAi({ apiKey: () => openaiKey.value(), geminiKey: () => geminiKey.value(), ...more });
const his = createService({ store: createStore(db), makeAi, objectives });
const check = createService({ store: createStore(db, { root: 'trainer-selftest', bank: SELF_TEST_BANK }), makeAi, objectives });

export const chungTrainer = onRequest(
  { region: 'us-central1', cors: [...ORIGINS, DEV_ORIGIN], secrets: [openaiKey, geminiKey], timeoutSeconds: 300, memory: '1GiB', maxInstances: 3, concurrency: 10, invoker: 'public' },
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
    if (req.method === 'GET') { res.status(200).json({ ok: true, service: 'chungTrainer', version: VERSION }); return; }
    if (req.method !== 'POST') { res.status(405).json({ ok: false, error: 'Use POST.' }); return; }
    const origin = req.get('origin') || '';
    if (origin && !originAllowed(origin)) { res.status(403).json({ ok: false, error: 'This page is not allowed here.' }); return; }
    let action = '';
    try {
      const idToken = bearerToken(req.get('authorization'));
      if (!idToken) throw new TrainerError(401, 'signed-out', 'Please sign in first.');
      let token;
      try { token = await getAuth().verifyIdToken(idToken); } catch (_) { throw new TrainerError(401, 'signed-out', 'Your sign-in has expired. Please reload the page and sign in again.'); }
      const who = whoIs(token);
      if (!who) throw new TrainerError(403, 'not-yours', 'This page is private.');
      if ((req.rawBody ? req.rawBody.length : 0) > LIMITS.bodyBytes) throw new TrainerError(413, 'audio-long', 'That recording is too long. Please keep it under five minutes.');
      action = String((req.body && req.body.action) || '').slice(0, 20);
      const began = Date.now(), out = await (who === 'owner' ? his : check)(req.body);
      logger.info('chungTrainer', { action, seconds: Math.round((Date.now() - began) / 1000) });
      res.status(200).json({ ok: true, ...out });
    } catch (err) {
      const known = err instanceof TrainerError;
      // Never his words, his marks or a question: only what failed.
      if (!known || err.status >= 500) logger.error('chungTrainer failed', { action, message: known ? err.code : err && err.message, detail: err && err.detail });
      res.status(known ? err.status : 500).json({ ok: false, code: known ? err.code : 'error', error: known ? err.message : 'Something went wrong. Please try again.', detail: (known && err.detail) || undefined });
    }
  }
);
