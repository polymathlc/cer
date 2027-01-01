/* ChungGPT trainer: the sign-in (the shared mathgen--app project) and the one call to the
   chungTrainer function. No key and no data live here: the server checks the account on
   every request. tools/trainer-browser.mjs swaps this file for a stand-in. */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut as leave } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';

const app = initializeApp({
  apiKey: 'AIzaSyAUSI3Uh28IeqASEp0JhH4QPaVt-O3meBo', authDomain: 'mathgen--app.firebaseapp.com', projectId: 'mathgen--app',
  storageBucket: 'mathgen--app.firebasestorage.app', messagingSenderId: '165654161198', appId: '1:165654161198:web:16c8bd60eb3a2aa7edbcbf'
});
const auth = getAuth(app);
const URL_ = 'https://us-central1-mathgen--app.cloudfunctions.net/chungTrainer';
getRedirectResult(auth).catch((e) => console.warn('[trainer] sign-in', e));

export const watchUser = (fn) => onAuthStateChanged(auth, fn);
export const signOut = () => leave(auth);
export async function signIn() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try { return await signInWithPopup(auth, provider); } catch (e) {
    if (e && /popup-blocked|operation-not-supported/.test(e.code || '')) return signInWithRedirect(auth, provider);
    if (e && /popup-closed|cancelled-popup/.test(e.code || '')) return null;
    throw e;
  }
}
export async function call(action, more = {}) {
  const user = auth.currentUser;
  if (!user) throw Object.assign(new Error('Please sign in first.'), { status: 401 });
  let res, data = null;
  try {
    res = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await user.getIdToken() }, body: JSON.stringify({ action, ...more }), signal: AbortSignal.timeout(300000) });
    data = await res.json();
  } catch (_) { if (!res || res.ok) throw new Error('The connection dropped. Please try again.'); }
  if (!res.ok || !data || data.ok !== true) throw Object.assign(new Error((data && data.error) || 'Something went wrong. Please try again.'), { status: res.status, code: data && data.code });
  return data;
}
