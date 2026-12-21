// Shared by CER and Study Buddy. Never trust a URL, stored setting or portal
// role to select a preview. All decisions come from uncached Firestore reads.
// The server-side policy is in cer/tools/interface-release-rules.mjs.
const interfaceRelease = (() => {
  'use strict';
  const owner = 'chungzhikai@gmail.com';
  const id = 'cer-tutor-20261221-2f011fddd7ddf2ea1973d625';
  const root = 'projects/mathgen--app/databases/(default)/documents';
  const api = 'https://firestore.googleapis.com/v1/' + root;
  const collection = '/polymathInterfaceReleases';
  const preview = collection + '/preview';
  const release = collection + '/' + id;
  let privateUid = '', published = false, generation = 0;
  let inFlight = null;

  function candidate(user) {
    return !!user?.uid && !user.isAnonymous && user.emailVerified === true &&
      String(user.email || '').toLowerCase() === owner;
  }
  function pinned(user) { return candidate(user) && privateUid === user.uid; }
  async function request(path, token, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    try {
      const res = await fetch(api + path, {
        method: body ? 'POST' : 'GET', mode: 'cors', cache: 'no-store',
        credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        signal: controller.signal,
        headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      return { status: res.status, result: await res.json() };
    } finally { clearTimeout(timer); }
  }
  async function locked() {
    // A missing release alone cannot prove that the general catch-all is closed.
    const { status, result } = await request(preview);
    return status === 403 && result?.error?.status === 'PERMISSION_DENIED';
  }
  function isPublication({ status, result }) {
    return status === 200 && result?.name === root + release &&
      !!result.createTime && result.updateTime === result.createTime &&
      Object.keys(result.fields || {}).length === 1 && result.fields.published?.booleanValue === true;
  }
  async function publicRelease() {
    const record = await request(release);
    if (isPublication(record) && await locked()) return true;
    if (record.status === 404 && record.result?.error?.status === 'NOT_FOUND') return false;
    throw Error('Release status unavailable.');
  }
  // Start the public lookup while the existing sign-in flow is loading.
  const opening = publicRelease().catch(() => null);
  async function proof(user) {
    let timeout;
    const result = await Promise.race([
      user.getIdTokenResult(true),
      new Promise(resolve => { timeout = setTimeout(() => resolve(null), 6000); })
    ]).finally(() => clearTimeout(timeout));
    if (!result?.token || result.claims?.sub !== user.uid ||
        result.claims.email_verified !== true || String(result.claims.email || '').toLowerCase() !== owner ||
        result.claims.centrePractice || !['google.com', 'password'].includes(result.signInProvider)) return null;
    // batchGet returns a named "missing" result only for authorised readers.
    // No preview document needs to be created. Never accept a generic 404.
    const [secure, access] = await Promise.all([locked(),
      request(':batchGet', result.token, { documents: [root + preview] })]);
    const rows = access.result;
    return secure && access.status === 200 && Array.isArray(rows) && rows.length === 1 &&
      rows[0]?.missing === root + preview && !!rows[0].readTime ? result.token : null;
  }
  function leave() {
    generation++;
    privateUid = '';
    document.documentElement.style.visibility = 'hidden';
    document.documentElement.inert = true;
    location.reload();
  }
  // Never restore an old owner's rendered document from the back/forward cache.
  addEventListener('pagehide', event => {
    if (event.persisted && privateUid) document.documentElement.style.visibility = 'hidden';
  });
  addEventListener('pageshow', event => { if (event.persisted && privateUid) leave(); });

  async function select(user, current, acting = () => false) {
    const ticket = ++generation;
    const valid = () => ticket === generation && current() === user;
    if (privateUid && (!pinned(user) || acting())) { leave(); return null; }
    if (!valid()) return null;
    if (published) return 'public';
    try {
      const status = await opening;
      if (!valid()) return null;
      if (status === true) { published = true; return 'public'; }
      if (status === false && candidate(user) && !acting()) {
        const token = await proof(user);
        if (!valid()) return null;
        if (token && candidate(user) && !acting()) {
          privateUid = user.uid;
          return 'owner';
        }
      }
    } catch { /* A denied, slow or malformed response always keeps the old UI. */ }
    if (!valid()) return null;
    if (privateUid) { leave(); return null; }
    return 'classic';
  }

  async function publish(user, current, acting) {
    const ticket = generation;
    const valid = () => ticket === generation && current() === user && pinned(user) && !acting();
    if (!valid() || inFlight || window.top !== window.self) return false;
    const operation = (async () => {
      // Force fresh claims and repeat the server-only capability check at write time.
      const token = await proof(user);
      if (!token || !valid()) return false;
      const written = await request(collection + '?documentId=' + id, token,
        { fields: { published: { booleanValue: true } } });
      if (!valid() || !(isPublication(written) || written.status === 409)) return false;
      const confirmed = await publicRelease();
      if (!valid() || !confirmed) return false;
      published = true;
      privateUid = '';
      return true;
    })();
    inFlight = operation;
    try { return await operation; }
    catch { return false; }
    finally { inFlight = null; }
  }
  return Object.freeze({ select, publish, enabled: () => published || !!privateUid });
})();
