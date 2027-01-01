// 🤖 Submit for marking — Chung GPT goes through a submission before the teacher does.
//
// A submission is sent with ai.state 'queued'. The Firestore trigger (index.js
// onlineSubmissionMark) calls mark(id), which claims it, reads the centre's answer key once
// for the worksheet, marks the pages a few at a time and keeps each page as it is done. So a
// long one that runs out of time, or a run that died, goes on where it stopped.
//   queued → marking → ready | failed
// The submission itself is never touched by a failure: it is in the teacher's list either way.
import Marks from './marks.cjs';
import { AiError, MODEL, BACKUP, costOf, keyWords } from './ai.js';
import Taught from './taught.cjs';

export const MARKING = Object.freeze({
  atOnce: 5,                                 // pages
  stopNewMs: 380 * 1000,                     // no new page is begun after this (the trigger has 540 s)
  endMs: 520 * 1000,
  staleMs: 11 * 60 * 1000,                   // a run that has said nothing for this long has died
  runs: 4,                                   // tries for one marking, before it is called failed
  dayUsd: 25,                                // for everybody together, in one Singapore day
  accountPages: 120,                         // marked by themselves for one account in 24 hours
  keyBytes: 32 * 1024 * 1024,
});
export const day = (at) => new Date(at + 8 * 3600 * 1000).toISOString().slice(0, 10);

export function createMarker({ store, ai, taught = { notes: async () => Taught.NOTHING }, now = Date.now, clock = Date.now, log = () => {} }) {
  async function theKey(d, opts) {
    // The deploy check brings its own made-up key; everybody else's comes from Ans Key.
    const src = d.selfTest ? await store.selfTestKey() : await store.keySource(d.courseId, d.worksheetId).catch((e) => { log('key source', { code: e.message }); return null; });
    if (!src) return { words: '', from: 'none' };
    const kept = await store.getKey(src.id);
    if (kept && Array.isArray(kept.answers)) return { answers: kept.answers, from: src.from, day: src.day };
    const pdf = src.pdf || await store.keyPdf(src.url, MARKING.keyBytes);
    const answers = await ai.readKey({ pdf, name: d.worksheetName, pages: src.pages }, opts);
    if (answers.length) await store.putKey(src.id, { answers, at: now(), ws: src.ws, day: src.day });
    return { answers, from: answers.length ? src.from : 'none', day: src.day };
  }

  /** One run. Answers what became of it: 'skipped' | 'ready' | 'failed' | 'more'. */
  async function mark(id) {
    const begun = clock();
    const d = await store.claimMarking(id, now());
    if (!d) return 'skipped';
    const run = d.ai.run;
    const end = async (state, more = {}) => { await store.endMarking(id, run, { state, endedAt: now(), ...more }); return state; };
    let usd = 0;
    const today = day(now());
    const spent = async (usage) => { const cost = costOf(usage); usd += cost; await store.addSpend(today, cost).catch(() => {}); };
    const opts = { spent, until: begun + MARKING.endMs };
    try {
      if (await store.spend(today) >= MARKING.dayUsd) return await end('failed', { code: 'day-limit' });
      let key = { from: 'none' };
      // A key that cannot be read is no reason to leave the work unmarked: it is said on the screen.
      try { key = await theKey(d, opts); } catch (e) {
        if (e instanceof AiError && (e.code === 'no-credit' || e.code === 'no-key')) throw e;
        key = { from: 'unread' };
        log('key', { code: e.code || e.message });
      }
      const words = key.answers && key.answers.length ? keyWords(key.answers) : '';
      // How he marks, on the topics where that made ChungGPT closer to him; nothing at all otherwise.
      const his = await taught.notes({ app: 'online', use: 'mark', subject: d.subject, text: words || d.worksheetName || '' }, d.selfTest ? { uid: Taught.SELF_TEST_UID, claims: { chungTrainerSelfTest: 'online' } } : {});
      const done = new Map((await store.marking(id)).filter((p) => p.run === run).map((p) => [p.n, p]));
      const left = [];
      for (let n = 1; n <= d.pages; n++) if (!done.has(n)) left.push(n);
      const failed = [];
      let last = null, stop = null;
      const worker = async () => {
        while (left.length && !stop && clock() - begun < MARKING.stopNewMs) {
          const n = left.shift();
          try {
            const [page, before] = await Promise.all([store.page(id, n), n > 1 ? store.page(id, n - 1) : null]);
            const out = await ai.markPage({ level: d.level, subject: d.subject, key: words, taught: his, jpeg: page.jpeg, w: page.w, h: page.h, before: before && before.jpeg, n, total: d.pages }, opts);
            await store.putMarking(id, n, { run, n, marks: out.marks, note: out.note, placed: false, ...(out.backup ? { backup: true } : {}) });
          } catch (e) {
            last = e; failed.push(n);
            log('page', { code: e.code || e.message });
            if (e.code === 'no-credit' || e.code === 'no-key') stop = e;
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(MARKING.atOnce, left.length) }, worker));
      if (stop) throw stop;
      if (left.length) { await store.requeue(id, run, { usd: (d.ai.usd || 0) + usd }); return 'more'; }
      const all = (await store.marking(id)).filter((p) => p.run === run);
      if (!all.length) throw last || new AiError('nothing');
      const s = Marks.score(all.map((p) => p.marks));
      return await end('ready', { code: '', model: all.some((p) => p.backup) ? BACKUP : MODEL, taught: his.lessons + his.examples, backup: all.some((p) => p.backup), usd: (d.ai.usd || 0) + usd, keyFrom: key.from, keyDay: key.day || '', missed: failed.sort((a, b) => a - b), score: s });
    } catch (e) {
      log('failed', { code: e.code || e.message });
      return end('failed', { code: e instanceof AiError ? e.code : 'error', usd: (d.ai.usd || 0) + usd });
    }
  }
  return { mark };
}

/** A new marking, waiting for the trigger. `turn` changes each time, so the trigger knows it is news. */
export function queued(ai, at, { fresh = true } = {}) {
  const was = ai || {};
  return { ...(fresh ? {} : was), state: 'queued', code: '', run: fresh ? (was.run || 0) + 1 : was.run, turn: (was.turn || 0) + 1, runs: fresh ? 0 : was.runs || 0, at };
}
export const isStale = (ai, at) => !!ai && (ai.state === 'queued' || ai.state === 'marking') && at - Math.max(ai.at || 0, ai.startedAt || 0) > MARKING.staleMs;
