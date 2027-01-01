// 🧠 ChungGPT trainer: writes what the apps may use (onlineSettings/trainer/private/taught) once after each deploy,
// so that what he has already taught is in force without waiting for his next step. The same code his Score page
// runs; it changes nothing else of his, asks no AI, and prints counts only: these logs are public.
//   TRAINER_DEPS=<dir with firebase-admin> node tools/trainer-publish.mjs
import path from 'node:path';
import { createRequire } from 'node:module';
import { createStore } from '../trainer-function/functions/store.js';
import { createService } from '../trainer-function/functions/service.js';

const require = createRequire(path.join(path.resolve(process.env.TRAINER_DEPS), 'package.json'));
const { initializeApp, applicationDefault } = require('firebase-admin/app'), { getFirestore } = require('firebase-admin/firestore');
initializeApp({ credential: applicationDefault(), projectId: 'mathgen--app' });
const run = createService({ store: createStore(getFirestore()), makeAi: () => ({}) }), { apps } = await run({ action: 'apps' });
const why = (w) => apps.topics.filter((t) => t.why === w).length;
console.log('In force: ' + apps.writing + ' writing lessons; marking on for ' + why('closer') + ' topics, waiting for more test answers on ' + why('early') + ', no closer yet on ' + why('same') + '; apps on: ' + apps.apps.filter((a) => a.on).length + ' of ' + apps.apps.length + '.');
process.exit(0);
