// 🧠 ChungGPT trainer: a copy of everything Zhi Kai taught it, made before each deploy (deploy-trainer.yml).
// His rules, edits and marks cannot be made again. Read from onlineSettings/trainer, written once a day to
// onlineSettings/trainer-backup-YYYY-MM-DD, which no browser can reach either. Nothing of his is ever changed
// or removed, and a day's copy is never written over. Only counts are printed: these logs are public.
//   TRAINER_DEPS=<dir with firebase-admin> node tools/trainer-backup.mjs
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const KEEP = ['private', 'rounds', 'lessons', 'marks', 'tests', 'spend'];          // not the question list: the bank has it
/** from, to: Firestore documents. Returns how many documents were copied, or null when that copy is there already. */
export async function backup(db, { from = 'onlineSettings/trainer', to }) {
  if (!to.startsWith('onlineSettings/trainer-backup-')) throw new Error('only ever to a backup');
  const home = db.doc(to);
  if ((await home.get()).exists) return null;
  const counts = {};
  for (const name of KEEP) {
    const snap = await db.doc(from).collection(name).get();
    counts[name] = snap.size;
    for (let i = 0; i < snap.docs.length; i += 200) { const batch = db.batch(); for (const d of snap.docs.slice(i, i + 200)) batch.set(home.collection(name).doc(d.id), d.data()); await batch.commit(); }
    const back = await home.collection(name).count().get();
    if (back.data().count !== snap.size) throw new Error(name + ': ' + back.data().count + ' of ' + snap.size + ' copied');
  }
  await home.set({ at: Date.now(), counts });                                       // last: a copy without this is not whole
  return counts;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const require = createRequire(path.join(path.resolve(process.env.TRAINER_DEPS), 'package.json'));
  const { initializeApp, applicationDefault } = require('firebase-admin/app'), { getFirestore } = require('firebase-admin/firestore');
  initializeApp({ credential: applicationDefault(), projectId: 'mathgen--app' });
  const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10), got = await backup(getFirestore(), { to: 'onlineSettings/trainer-backup-' + day });
  console.log(got ? 'Copied: ' + Object.entries(got).map(([k, n]) => n + ' ' + k).join(', ') : 'Today\'s copy is there already.');
  process.exit(0);
}
