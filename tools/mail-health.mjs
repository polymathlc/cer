// 📮 How the centre's emails are doing (read-only), run after each deploy of the
// polymath-password-reset service. Added 14 Dec 2026 after a parent on Yahoo got no
// "Confirm your email" message. Prints counts and settings only: this log is public,
// so no address, name or password is ever printed (addresses in errors are masked).
//
//   • the polymathlc.com.sg email records (SPF, DMARC, DKIM, MX) that Yahoo and Gmail check
//   • the Trigger Email extension: which mail server it logs in to (host and domain only)
//   • the last 3 days of mail/ documents: delivered / failed / waiting, by kind of inbox
//
//   GOOGLE_APPLICATION_CREDENTIALS=key.json node tools/mail-health.mjs
import { promises as dns } from 'node:dns';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../password-reset-function/functions/package.json', import.meta.url));
const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');

const DOMAIN = 'polymathlc.com.sg';
const PROJECT = 'mathgen--app';
const mask = text => String(text || '').replace(/[^\s<>()"',;:]+@[^\s<>()"',;:]+/g, '<address>').slice(0, 240);
const group = address => {
  const d = String(address || '').toLowerCase().split('@')[1] || '';
  if (/^(yahoo|ymail|rocketmail)\./.test(d) || d.startsWith('yahoo')) return 'yahoo';
  if (d === 'gmail.com' || d === 'googlemail.com') return 'gmail';
  if (/^(hotmail|outlook|live|msn)\./.test(d)) return 'outlook';
  if (d === DOMAIN) return 'polymath';
  return 'other';
};
const out = [];
const line = text => { out.push(text); console.log(text); };

/* 1. DNS */
async function txt(name) { try { return (await dns.resolveTxt(name)).map(r => r.join('')); } catch (e) { return []; } }
line('## Email records for ' + DOMAIN);
const spf = (await txt(DOMAIN)).filter(t => /^v=spf1/i.test(t));
line('- SPF: ' + (spf.length ? '`' + spf.join(' | ') + '`' : '**missing**'));
const dmarc = (await txt('_dmarc.' + DOMAIN)).filter(t => /^v=DMARC1/i.test(t));
line('- DMARC: ' + (dmarc.length ? '`' + dmarc.join(' | ') + '`' : '**missing**'));
for (const selector of ['google', 'default', 'selector1', 'selector2', 'k1', 'mail', 's1', 'zoho', 'zmail']) {
  const found = (await txt(selector + '._domainkey.' + DOMAIN)).filter(t => /k=rsa|p=/i.test(t));
  if (found.length) line('- DKIM selector `' + selector + '`: present');
}
try { const mx = await dns.resolveMx(DOMAIN); line('- MX: ' + mx.sort((a, b) => a.priority - b.priority).map(m => m.exchange).join(', ')); }
catch { line('- MX: **none**'); }

/* 2. The Trigger Email extension's settings (no secrets) */
initializeApp({ credential: applicationDefault(), projectId: PROJECT });
line('\n## Trigger Email extension');
try {
  const token = (await applicationDefault().getAccessToken()).access_token;
  const response = await fetch(`https://firebaseextensions.googleapis.com/v1beta/projects/${PROJECT}/instances`, { headers: { Authorization: 'Bearer ' + token } });
  const data = await response.json();
  if (!response.ok) line('- could not read the extension settings (HTTP ' + response.status + '): ' + mask(data && data.error && data.error.message));
  for (const instance of (data.instances || [])) {
    const ref = instance.config && instance.config.extensionRef || '';
    if (!/firestore-send-email/.test(ref + instance.name)) continue;
    const p = (instance.config && instance.config.params) || {};
    line('- instance `' + String(instance.name).split('/').pop() + '` (' + ref + ', ' + (instance.state || '?') + ')');
    for (const key of ['MAIL_COLLECTION', 'DEFAULT_FROM', 'DEFAULT_REPLY_TO', 'TTL_EXPIRE_TYPE', 'TTL_EXPIRE_VALUE']) if (p[key]) line('  - ' + key + ': ' + mask(p[key]).replace('<address>', p[key].includes('@') ? '…@' + p[key].split('@').pop().replace(/>.*$/, '') : '<address>'));
    const uri = p.SMTP_CONNECTION_URI || '';
    try {
      const u = new URL(uri);
      line('  - mail server: ' + u.protocol.replace(':', '') + '://' + u.hostname + (u.port ? ':' + u.port : '') + (u.username ? ' (logs in as an address at ' + decodeURIComponent(u.username).split('@').pop() + ')' : ''));
    } catch { line('  - mail server: ' + (uri ? '(set, could not be read)' : '(not shown)')); }
  }
} catch (error) { line('- could not read the extension settings: ' + mask(error && error.message)); }

/* 3. The last 3 days of mail/ */
line('\n## Emails in the last 3 days (mail/)');
const db = getFirestore();
const since = Timestamp.fromMillis(Date.now() - 3 * 86400000);
const snap = await db.collection('mail').where('delivery.startTime', '>=', since).get();
const table = {};
const errors = {};
let fromAdmin = 0;
for (const doc of snap.docs) {
  const d = doc.data();
  const state = (d.delivery && d.delivery.state) || 'PENDING';
  const to = [].concat(d.to || [])[0];
  const key = group(to) + ' · ' + state;
  table[key] = (table[key] || 0) + 1;
  if (/admin@polymathlc\.com\.sg/i.test(String(d.from || ''))) fromAdmin++;
  if (d.delivery && d.delivery.error) { const e = mask(d.delivery.error); errors[e] = (errors[e] || 0) + 1; }
  const rejected = d.delivery && d.delivery.info && d.delivery.info.rejected;
  if (Array.isArray(rejected) && rejected.length) { const e = 'rejected by ' + group(rejected[0]) + ': ' + mask(d.delivery.info.response); errors[e] = (errors[e] || 0) + 1; }
}
line('- ' + snap.size + ' emails, ' + fromAdmin + ' of them sent as admin@polymathlc.com.sg');
for (const key of Object.keys(table).sort()) line('  - ' + key + ': ' + table[key]);
for (const [e, n] of Object.entries(errors)) line('  - error ×' + n + ': ' + e);
