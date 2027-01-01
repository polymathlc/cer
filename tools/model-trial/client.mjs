// The model trial's way in: signs the trial account in, waits for the throwaway function's door
// to open, and asks one question of one model. Shared by run.mjs and value.mjs.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const here = new URL('.', import.meta.url).pathname;
const deps = createRequire(join(here, 'functions/index.js'));
const URL_ = process.env.TRIAL_URL;

async function token() {
  const { initializeApp } = deps('firebase-admin/app'), { getAuth } = deps('firebase-admin/auth');
  initializeApp();
  const custom = await getAuth().createCustomToken('model-trial-runner', { modelTrial: true });
  const html = await (await fetch('https://polymathlc.com.sg/online/')).text();
  const key = process.env.FIREBASE_WEB_KEY || /AIza[0-9A-Za-z_-]{35}/.exec(html)?.[0] || /AIza[0-9A-Za-z_-]{35}/.exec(readFileSync(join(here, '../../app.js'), 'utf8'))?.[0];
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=' + key, { method: 'POST', headers: { 'Content-Type': 'application/json', Referer: 'https://polymathlc.com.sg/' }, body: JSON.stringify({ token: custom, returnSecureToken: true }) });
  const data = await r.json();
  if (!data.idToken) throw new Error('The trial account could not sign in (' + r.status + ').');
  return data.idToken;
}
let idToken = '';
export async function open() {
  idToken = process.env.TRIAL_TOKEN || await token();   // TRIAL_TOKEN: a stand-in server on this machine
  // A function published a moment ago refuses everybody until its public door opens.
  for (let i = 1; ; i++) {
    const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + idToken }, body: '{}' }).catch(() => null);
    if (r && r.status === 400) { console.log('The trial function is ready.'); break; }
    if (i === 30) { console.error('The trial function never let the trial account in (' + (r ? r.status : 'no answer') + ').'); process.exit(1); }
    await new Promise((done) => setTimeout(done, 10000));
  }
}
// { kind, model, request } -> { status, firstMs, totalMs, text, finish, usage, error }
export async function send({ kind, model, request }) {
  try {
    const reply = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + idToken }, body: JSON.stringify({ kind, model, request }), signal: AbortSignal.timeout(295000) });
    return reply.ok ? await reply.json() : { status: reply.status, error: 'the trial function answered ' + reply.status };
  } catch (e) { return { status: 0, error: e.name }; }
}
