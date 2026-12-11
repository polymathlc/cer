// 🤖 Polymath Office — the fees autopilot (v2, Office v1.22.0).
//
// Runs every morning from GitHub Actions (.github/workflows/office-autopilot.yml)
// with the repository's FIREBASE_SERVICE_ACCOUNT. Everything it does is switched
// on in Settings at polymathlc.com.sg/office, and all of it starts OFF:
//
//   Invoices (settings.autopilot)
//     off     nothing
//     review  on the invoice day: prepares every billable family's invoice for the
//             month (exactly what "Prepare invoices" does) and emails the office a
//             summary to check and send
//     send    on the invoice day: prepares them AND sends them: email to every
//             family with an address, and the sender phone's WhatsApp queue for
//             the others (settings.autoWhatsapp; 'all' WhatsApps everybody)
//
//   Reminders (settings.autoRemind) — every morning
//     off     nothing
//     review  emails the office the families due a reminder (at most once per
//             reminder gap), to press 🔔 Send reminders
//     send    reminds them: email with the QR, and/or the sender phone's queue;
//             friendly → second → final, never twice inside the reminder gap,
//             never more than maxReminders, never an invoice on hold
//
//   The bank-statement rule: reminders only go out when the latest APPLIED bank
//   statement is recent (statementFreshDays) and reaches past the invoice's due
//   date, so a family who paid on time is never chased because the statement was
//   not uploaded. Otherwise they wait, and the office gets ONE nudge (at most
//   every NUDGE_GAP_DAYS) to upload the statement.
//
// Safety rails, all of them deliberate:
//   • It prepares a month ONCE (officeSettings/autopilot.lastPeriod), and only
//     within AUTOPILOT_WINDOW_DAYS of the invoice day — a family added on the 20th
//     is never billed by a machine for a month they may already have paid at
//     enrolment.
//   • Invoice ids are family_month, created in a transaction, so a run racing the
//     admin can never make a second invoice; it only ever SENDS invoices still in
//     draft that it created itself on this run.
//   • A reminder is recorded on the invoice in a transaction that re-reads it
//     first: paid in the meantime, or reminded by hand a minute ago, means no.
//   • It never touches payments, never deletes, never changes an amount.
//   • The GitHub log is public (cer is a public repository): it prints COUNTS
//     only. Names go to the office's own inbox, never into the log.
//   • --dry-run reads everything, prints what it would do (as if the switches
//     were on), and writes nothing.
//
// Invoices come from office/office-core.mjs — the same buildInvoice the page uses.
//
//   node tools/office-autopilot.mjs [--dry-run]       (needs GOOGLE_APPLICATION_CREDENTIALS)
//   OFFICE_DEPS=<dir with node_modules/firebase-admin and qrcode>
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as C from '../office/office-core.mjs';
import * as WL from '../office/whatsapp-list-core.mjs';

export const AUTOPILOT_VERSION = '2.0.0';
export const AUTOPILOT_WINDOW_DAYS = 3;
export const NUDGE_GAP_DAYS = 3;          // "please upload a bank statement" at most this often
const random = n => Array.from({ length: n }, () => randomBytes(4).readUInt32LE(0));

// What today's run should do about INVOICES, decided from the settings and the calendar alone.
export function autopilotPlan(settings, state, todayKey) {
  const s = C.normalizeSettings(settings);
  const period = todayKey.slice(0, 7);
  const day = Number(todayKey.slice(8, 10));
  if (s.autopilot === 'off') return { act: false, period, why: 'Autopilot is off.' };
  // A covered month (December 2026) is paid with the month before: no invoice of its own.
  if (C.isCoveredMonth(period, s)) return { act: false, period, why: C.periodLabel(period) + ' is paid with the ' + C.periodLabel(C.billingPeriodOf(period, s)) + ' invoice (' + C.billingPeriodLabel(period, s) + '), so nothing is prepared.' };
  if (state && state.lastPeriod === period) return { act: false, period, why: C.periodLabel(period) + ' was already prepared.' };
  if (day < s.invoiceDay) return { act: false, period, why: 'Waiting for day ' + s.invoiceDay + '.' };
  if (day > s.invoiceDay + AUTOPILOT_WINDOW_DAYS) return { act: false, period, why: 'Past the invoice-day window for ' + C.periodLabel(period) + ' — prepare it from the office if it is still needed.' };
  return { act: true, period, mode: s.autopilot, why: 'Invoice day for ' + C.periodLabel(period) + '.' };
}

// What today's run should do about REMINDERS, given the reminder plan from office-core.
//   act: 'none' | 'send' | 'review' | 'nudge'
export function reminderAction(settings, state, todayKey, plan) {
  const s = C.normalizeSettings(settings);
  const st = state || {};
  const p = plan || { due: [], waiting: [], held: [] };
  if (s.autoRemind === 'off') return { act: 'none', why: 'Automatic reminders are off.' };
  const gapOk = (last, gap) => !C.isDayKey(last) || C.daysBetween(last, todayKey) >= gap;
  if (p.waiting.length && !p.due.length) {
    if (!gapOk(st.lastNudgeDay, NUDGE_GAP_DAYS)) return { act: 'none', why: C.plural(p.waiting.length, 'reminder waits', 'reminders wait') + ' for a newer bank statement (the office was told).' };
    return { act: 'nudge', why: C.plural(p.waiting.length, 'reminder waits', 'reminders wait') + ' for a newer bank statement.' };
  }
  if (!p.due.length) return { act: 'none', why: 'Nobody is due a reminder today.' };
  if (s.autoRemind === 'review') {
    if (!gapOk(st.lastRemindReviewDay, s.reminderGapDays)) return { act: 'none', why: C.plural(p.due.length, 'family is', 'families are') + ' due a reminder (the office was told).' };
    return { act: 'review', why: C.plural(p.due.length, 'family is', 'families are') + ' due a reminder.' };
  }
  return { act: 'send', why: C.plural(p.due.length, 'family is', 'families are') + ' due a reminder.' };
}

const docs = snap => snap.docs.map(d => Object.assign({}, d.data(), { id: d.id }));
const sgTime = now => new Date(Number(now) + C.SG_UTC_OFFSET_MS).toISOString().slice(11, 16);

// One run. `db` is a Firestore (Admin SDK) instance; `FieldValue` its FieldValue;
// `qrPng(payload)` returns base64 PNG. Returns a summary and writes a heartbeat.
export async function runAutopilot({ db, FieldValue, now = Date.now(), dryRun = false, qrPng, log = console.log }) {
  const COL = C.COLLECTIONS;
  const todayKey = C.sgDayKey(now);
  const ts = () => FieldValue.serverTimestamp();
  const [setSnap, apSnap, schedSnap, senderSnap] = await Promise.all([
    db.collection(COL.settings).doc('config').get(),
    db.collection(COL.settings).doc('autopilot').get(),
    db.collection('schedule_config').doc('main').get(),
    db.collection(COL.settings).doc(WL.SENDER_DOC).get()
  ]);
  const settings = C.normalizeSettings(setSnap.exists ? setSnap.data() : {});
  const state = apSnap.exists ? apSnap.data() : {};
  const schedule = Object.assign({ slots: {} }, schedSnap.exists ? schedSnap.data() : {});
  const sender = WL.senderStatus(senderSnap.exists ? senderSnap.data() : null, now);
  // The sender phone only gets work once it has been set up (a key was made).
  const phoneReady = sender.state !== 'none';
  const plan = autopilotPlan(settings, state, todayKey);
  const out = { plan, created: [], sent: [], noEmail: [], queued: [], failed: [], skipped: [], issues: [], reminders: null, reminded: [], remindQueued: [], dryRun };
  const mailLines = [];      // the office's summary email — names are fine there
  let invoiceTitle = '';

  log('Autopilot ' + AUTOPILOT_VERSION + ' · ' + todayKey + (dryRun ? ' · DRY RUN, nothing is written' : ''));
  log('Invoices: ' + plan.why);

  const famSnap = await db.collection(COL.families).get();
  const families = docs(famSnap).map(f => C.normalizeFamily(f));
  const famById = new Map(families.map(f => [f.id, f]));

  /* ── 1. The invoice day ── */
  if (plan.act) {
    const period = plan.period;
    // A month already paid by one payment for several months (v1.14.0) is not invoiced.
    const billable = families.filter(f => C.familyIsBillable(f, period) && !C.monthPrepaid(f, period, settings));
    for (const fam of billable) {
      const ref = db.collection(COL.invoices).doc(C.invoiceDocId(fam.id, period));
      const preview = C.buildInvoice(fam, period, { schedule, settings, today: todayKey });
      if (!(preview.total > 0)) { out.skipped.push(fam.parentName + ': nothing to bill' + (preview.issues.length ? ' (' + preview.issues.join('; ') + ')' : '')); continue; }
      if (preview.issues.length) out.issues.push(fam.parentName + ': ' + preview.issues.join('; '));
      if (dryRun) { const exists = (await ref.get()).exists; if (!exists) out.created.push(preview); continue; }
      const token = C.newToken(random);
      const made = await db.runTransaction(async t => {
        const [iSnap, fSnap] = await Promise.all([t.get(ref), t.get(db.collection(COL.families).doc(fam.id))]);
        if (iSnap.exists || !fSnap.exists) return null;
        const inv = C.buildInvoice(Object.assign({}, fSnap.data(), { id: fSnap.id }), period, { schedule, settings, today: todayKey });
        if (!(inv.total > 0)) return null;
        t.set(ref, Object.assign({}, inv, { linkToken: token, createdAt: ts(), updatedAt: ts(), createdBy: 'autopilot' }));
        t.set(db.collection(COL.links).doc(token), Object.assign(C.publicInvoiceDoc(inv, settings), { updatedAt: ts() }));
        // Credit from an overpayment and referral rewards (v1.16.0) are used in the same write.
        const fu = C.familyUpdateForInvoice(fSnap.data(), inv);
        if (Object.keys(fu).length) t.update(db.collection(COL.families).doc(fam.id), Object.assign(fu, { updatedAt: ts() }));
        return Object.assign({}, inv, { linkToken: token });
      });
      if (made) out.created.push(made);
    }
    log('  Prepared ' + out.created.length + ' invoice(s); ' + out.skipped.length + ' not billed; ' + out.issues.length + ' to check.');

    const waItems = [];
    for (const inv of out.created) {
      const fam = famById.get(inv.familyId);
      const contacts = C.invoiceContacts(inv, fam);
      const ch = C.autoChannels(contacts, settings);
      if (!contacts.emails.length) out.noEmail.push(inv.parentName);
      if (plan.mode !== 'send') continue;
      const payUrl = inv.linkToken ? C.payLink(inv.linkToken) : '';
      if (ch.whatsapp && phoneReady) waItems.push({ inv, familyId: inv.familyId, phone: contacts.phone, name: inv.parentName, text: C.whatsappInvoiceText(inv, settings, payUrl, { textOnly: true }) });
      if (!ch.email) continue;
      if (dryRun) { out.sent.push(inv.parentName); continue; }
      try {
        const id = await emailOne(db, inv, 'invoice', settings, { now, qrPng, to: contacts.emails, payUrl });
        await db.collection(COL.invoices).doc(inv.id).update({ sends: FieldValue.arrayUnion({ via: 'email', at: now, mailId: id, to: contacts.emails, by: 'autopilot' }), sentAt: ts(), status: 'sent', updatedAt: ts() });
        out.sent.push(inv.parentName);
      } catch (e) { out.failed.push(inv.parentName + ': ' + (e.message || e)); }
    }
    if (plan.mode === 'send' && waItems.length) {
      out.queued = waItems.map(w => w.name);
      if (!dryRun) {
        const listId = await queueWhatsapp(db, { title: '🤖 ' + C.periodLabel(period) + ' invoices', items: waItems, now });
        for (const w of waItems) {
          await db.collection(COL.invoices).doc(w.inv.id).update({ sends: FieldValue.arrayUnion({ via: 'whatsapp', at: now, queued: true, list: listId, by: 'autopilot' }), sentAt: ts(), status: 'sent', updatedAt: ts() });
        }
      }
    }
    const notReached = out.created.filter(inv => {
      const ch = C.autoChannels(C.invoiceContacts(inv, famById.get(inv.familyId)), settings);
      return !ch.email && !(ch.whatsapp && phoneReady);
    }).map(i => i.parentName);
    if (plan.mode === 'send') log('  Emailed ' + out.sent.length + '; queued ' + out.queued.length + ' for the sender phone; ' + notReached.length + ' left for the office; ' + out.failed.length + ' failed.');

    const total = C.round2(out.created.reduce((s, i) => s + i.total, 0));
    invoiceTitle = plan.mode === 'send'
      ? C.periodLabel(period) + ' invoices sent — ' + out.sent.length + ' emailed' + (out.queued.length ? ', ' + out.queued.length + ' on WhatsApp' : '')
      : C.periodLabel(period) + ' invoices are ready for you to check';
    mailLines.push(
      '🧾 ' + out.created.length + ' invoice(s) prepared, ' + C.money(total) + ' in all.',
      plan.mode === 'send' ? out.sent.length + ' emailed to parents.' : 'Nothing has been sent to parents yet — open the office, check them, then press Email.',
      out.queued.length ? out.queued.length + ' queued for the sender phone on WhatsApp: ' + out.queued.join(', ') : '',
      plan.mode === 'send' && notReached.length ? notReached.length + ' still to send yourself (no email' + (phoneReady ? '' : '; the sender phone is not set up') + '): ' + notReached.join(', ')
        : plan.mode !== 'send' && out.noEmail.length ? out.noEmail.length + ' without an email (send them from WhatsApp): ' + out.noEmail.join(', ') : '',
      ...out.issues.map(i => 'Check: ' + i),
      ...out.skipped.map(i => 'Not billed: ' + i),
      ...out.failed.map(i => 'Failed: ' + i)
    );
  }

  /* ── 2. Reminders, every morning ── */
  // Even when they are off, a dry run works out what they WOULD do, for the report.
  let remindWhy = 'Automatic reminders are off.';
  const statePatch = {};
  if (settings.autoRemind !== 'off' || dryRun) {
    const [invSnap, stSnap] = await Promise.all([db.collection(COL.invoices).get(), db.collection(COL.statements).get()]);
    const invoices = docs(invSnap);
    const statements = docs(stSnap);
    const rp = C.autoReminderPlan({ invoices, families, statements, settings, today: todayKey });
    out.reminders = rp;
    const asIf = dryRun && settings.autoRemind === 'off' ? Object.assign({}, settings, { autoRemind: 'send' }) : settings;
    const action = reminderAction(asIf, state, todayKey, rp);
    remindWhy = (settings.autoRemind === 'off' ? 'Off (if they were on: ' + action.why + ')' : action.why);
    log('Reminders: ' + remindWhy);
    log('  ' + rp.check.text.replace(/ up to .*$/, '') + ' — ' + (rp.check.ok ? 'recent enough' : 'too old for automatic reminders') + (rp.check.age != null ? ' (' + rp.check.age + ' days old)' : '') + '.');
    log('  Due now ' + rp.due.length + ' (' + rp.byEmail + ' by email, ' + rp.byWhatsapp + ' by WhatsApp); waiting for a statement ' + rp.waiting.length + '; held ' + rp.held.length + ' (' + Object.keys(C.HOLD_REASONS).map(k => k + ' ' + rp.held.filter(h => h.why === k).length).join(', ') + '); ' + C.money(rp.owed) + ' overdue in all.');
    const nameLine = r => r.inv.parentName + ' — ' + C.money(r.owe) + ', ' + C.plural(r.daysOverdue, 'day') + ' overdue';
    const heldLines = rp.held.filter(h => h.why !== 'hold').map(h => 'Follow up yourself: ' + nameLine(h) + ' (' + C.HOLD_REASONS[h.why] + ')');

    if (action.act === 'nudge') {
      statePatch.lastNudgeDay = todayKey;
      mailLines.push('🏦 ' + rp.check.text + ' ' + C.plural(rp.waiting.length, 'family is', 'families are') + ' overdue (' + C.money(rp.owed) + '), but nobody is reminded until a statement from the last ' + settings.statementFreshDays + ' days is uploaded and applied — so a family who has paid is never chased.',
        'Upload it on the Payments tab; tomorrow morning the reminders go by themselves.',
        ...rp.waiting.map(r => 'Waiting: ' + nameLine(r)), ...heldLines);
    } else if (action.act === 'review') {
      statePatch.lastRemindReviewDay = todayKey;
      mailLines.push('🔔 ' + C.plural(rp.due.length, 'family is', 'families are') + ' due a reminder. ' + rp.check.text + ' Open the office and press 🔔 Send reminders.',
        ...rp.due.map(r => 'Reminder ' + r.level + ': ' + nameLine(r)), ...heldLines);
    } else if (action.act === 'send') {
      const waItems = [];
      for (const r of rp.due) {
        if (dryRun) { if (r.emails.length) out.reminded.push(r.inv.parentName); if (r.phone && phoneReady) out.remindQueued.push(r.inv.parentName); continue; }
        try {
          const res = await remindOne(db, FieldValue, r, settings, { now, todayKey, qrPng, phoneReady });
          if (!res) continue;
          if (res.emailed) out.reminded.push(r.inv.parentName);
          if (res.wa) { waItems.push(res.wa); out.remindQueued.push(r.inv.parentName); }
        } catch (e) { out.failed.push(r.inv.parentName + ' (reminder): ' + (e.message || e)); }
      }
      if (waItems.length && !dryRun) {
        const listId = await queueWhatsapp(db, { title: '🤖 Reminders ' + C.prettyDate(todayKey), items: waItems, now });
        for (const w of waItems) await db.collection(COL.invoices).doc(w.invoiceId).update({ remindListId: listId, updatedAt: ts() });
      }
      const notReached = rp.due.filter(r => !r.emails.length && !(r.phone && phoneReady)).map(r => r.inv.parentName);
      mailLines.push('🔔 ' + C.plural(new Set(out.reminded.concat(out.remindQueued)).size, 'family', 'families') + ' reminded. ' + rp.check.text,
        out.reminded.length ? 'By email: ' + out.reminded.join(', ') : '',
        out.remindQueued.length ? 'Queued for the sender phone: ' + out.remindQueued.join(', ') : '',
        notReached.length ? 'Not reminded (the sender phone is not set up): ' + notReached.join(', ') : '',
        ...heldLines);
      log('  Reminded ' + out.reminded.length + ' by email; queued ' + out.remindQueued.length + ' for the sender phone.');
    }
  }

  /* ── 3. Tell the office, once, in its own inbox ── */
  const parts = [invoiceTitle, out.reminded.length || out.remindQueued.length ? 'reminders sent' : '', statePatch.lastNudgeDay ? 'bank statement needed' : '', statePatch.lastRemindReviewDay ? 'reminders to send' : ''].filter(Boolean);
  if (!dryRun && mailLines.filter(Boolean).length) {
    const title = '🤖 ' + (parts.join(' · ') || 'Fees autopilot');
    const to = [...new Set([C.OFFICE_ADMINS[0], settings.replyTo])];
    const summary = C.adminSummaryEmail({ title, intro: 'The fees autopilot ran on ' + C.prettyDate(todayKey) + ' at ' + sgTime(now) + '.', lines: mailLines.filter(Boolean) }, settings);
    await db.collection('mail').doc(C.mailDocId('autopilot', todayKey, now)).set(C.officeMail(to, summary, { kind: 'autopilot', period: plan.period, sentBy: 'autopilot' }, Object.assign({}, settings, { copyAdmin: false })));
  }
  const result = (plan.act ? invoiceTitle + '. ' : (settings.autopilot === 'off' ? 'Invoices off. ' : plan.why + ' ')) + 'Reminders: ' + remindWhy;
  if (!dryRun) {
    const beat = Object.assign({ lastRunAt: ts(), lastRunDay: todayKey, version: AUTOPILOT_VERSION, result: result.slice(0, 400),
      reminded: out.reminded.length, remindQueued: out.remindQueued.length,
      statement: out.reminders ? { ok: out.reminders.check.ok, to: out.reminders.check.to || '', age: out.reminders.check.age } : null }, statePatch);
    if (plan.act) Object.assign(beat, { lastPeriod: plan.period, created: out.created.length, sent: out.sent.length, queued: out.queued.length, noEmail: out.noEmail.length, failed: out.failed.length });
    await db.collection(COL.settings).doc('autopilot').set(beat, { merge: true });
  }
  out.result = result;
  return out;
}

// Email one invoice or reminder (QR inline and attached), the way the office's buttons do.
async function emailOne(db, inv, kind, settings, o) {
  const payload = C.invoiceQrPayload(inv, settings);
  const qrCid = payload ? 'paynowqr' : '';
  const msg = kind === 'reminder' ? C.reminderEmail(inv, settings, { payUrl: o.payUrl, qrCid, level: o.level }) : C.invoiceEmail(inv, settings, { payUrl: o.payUrl, qrCid });
  if (payload) msg.attachments = [C.qrAttachment(await o.qrPng(payload), inv.reference, qrCid)];
  const id = C.mailDocId(kind, inv.id, o.now);
  await db.collection('mail').doc(id).set(C.officeMail(o.to, msg, { kind, invoiceId: inv.id, familyId: inv.familyId, period: inv.period, sentBy: 'autopilot' }, settings));
  return id;
}

// One reminder: re-read the invoice in a transaction (paid or reminded meanwhile → nothing),
// refresh the parent's link, record the reminder, then email it. Returns what went out.
async function remindOne(db, FieldValue, r, settings, o) {
  const COL = C.COLLECTIONS;
  const ref = db.collection(COL.invoices).doc(r.inv.id);
  const ts = () => FieldValue.serverTimestamp();
  const fresh = await db.runTransaction(async t => {
    const snap = await t.get(ref);
    if (!snap.exists) return null;
    const inv = Object.assign({}, snap.data(), { id: snap.id });
    const st = C.invoiceState(inv, o.todayKey);
    if (st.key !== 'overdue' || inv.holdReminders) return null;
    if ((inv.reminders || []).length !== r.level - 1 || !C.canRemind(inv, o.todayKey, settings.reminderGapDays)) return null;
    let token = inv.linkToken;
    const upd = { updatedAt: ts() };
    if (!token) { token = C.newToken(random); upd.linkToken = token; }
    t.set(db.collection(COL.links).doc(token), Object.assign(C.publicInvoiceDoc(inv, settings), { updatedAt: ts() }));
    const via = r.emails.length && r.phone && o.phoneReady ? 'both' : r.emails.length ? 'email' : 'whatsapp';
    if (via === 'whatsapp' && !o.phoneReady) return null;
    const mailId = r.emails.length ? C.mailDocId('reminder', inv.id, o.now) : '';
    upd.reminders = FieldValue.arrayUnion(Object.assign({ day: o.todayKey, at: o.now, via, level: r.level, by: 'autopilot' }, mailId ? { mailId } : {}));
    t.update(ref, upd);
    return Object.assign(inv, { linkToken: token, _mailId: mailId, _via: via });
  });
  if (!fresh) return null;
  const payUrl = C.payLink(fresh.linkToken);
  const res = { emailed: false, wa: null };
  if (fresh._mailId) {
    const payload = C.invoiceQrPayload(fresh, settings);
    const qrCid = payload ? 'paynowqr' : '';
    const msg = C.reminderEmail(fresh, settings, { payUrl, qrCid, level: r.level });
    if (payload) msg.attachments = [C.qrAttachment(await o.qrPng(payload), fresh.reference, qrCid)];
    await db.collection('mail').doc(fresh._mailId).set(C.officeMail(r.emails, msg, { kind: 'reminder', invoiceId: fresh.id, familyId: fresh.familyId, period: fresh.period, level: r.level, sentBy: 'autopilot' }, settings));
    res.emailed = true;
  }
  if (fresh._via !== 'email') res.wa = { invoiceId: fresh.id, familyId: fresh.familyId, phone: r.phone, name: fresh.parentName, text: C.whatsappReminderText(fresh, settings, payUrl) };
  return res;
}

// A list of its own on the 📲 WhatsApp tab, queued for the sender phone.
async function queueWhatsapp(db, { title, items, now }) {
  const id = WL.listDocId(now);
  const list = WL.autoList({ title, at: now, by: 'autopilot', items });
  await db.collection(C.COLLECTIONS.settings).doc(id).set(Object.assign(list, { updatedAt: now, updatedBy: 'autopilot' }));
  return id;
}

/* ─── The dry-run report: what the fees look like, in counts only (the log is public) ─── */
export async function feesReport({ db, now = Date.now(), log = console.log }) {
  const COL = C.COLLECTIONS;
  const todayKey = C.sgDayKey(now);
  const [setSnap, schedSnap, senderSnap, famSnap, invSnap, stSnap, apSnap] = await Promise.all([
    db.collection(COL.settings).doc('config').get(), db.collection('schedule_config').doc('main').get(),
    db.collection(COL.settings).doc(WL.SENDER_DOC).get(), db.collection(COL.families).get(),
    db.collection(COL.invoices).get(), db.collection(COL.statements).get(), db.collection(COL.settings).doc('autopilot').get()
  ]);
  const settings = C.normalizeSettings(setSnap.exists ? setSnap.data() : {});
  const schedule = Object.assign({ slots: {} }, schedSnap.exists ? schedSnap.data() : {});
  const families = docs(famSnap).map(f => C.normalizeFamily(f));
  const invoices = docs(invSnap);
  const statements = docs(stSnap);
  const sender = WL.senderStatus(senderSnap.exists ? senderSnap.data() : null, now);
  const next = C.nextInvoicePeriod(todayKey, settings);
  const billable = families.filter(f => C.familyIsBillable(f, next) && !C.monthPrepaid(f, next, settings));
  let total = 0, withIssues = 0, nothing = 0, email = 0, waOnly = 0, neither = 0;
  billable.forEach(f => {
    const inv = C.buildInvoice(f, next, { schedule, settings, today: todayKey });
    if (!(inv.total > 0)) { nothing++; return; }
    total += inv.total;
    if (inv.issues.length) withIssues++;
    const c = C.invoiceContacts(inv, f);
    if (c.emails.length) email++; else if (c.phone) waOnly++; else neither++;
  });
  const byState = {};
  let outstanding = 0;
  invoices.forEach(inv => { const k = C.invoiceState(inv, todayKey).key; byState[k] = (byState[k] || 0) + 1; outstanding += C.invoiceOutstanding(inv); });
  const autoMade = invoices.filter(i => i.createdBy === 'autopilot').length;
  const reminded = invoices.filter(i => (i.reminders || []).length).length;
  const check = C.statementCheck(statements, todayKey, settings);
  const lines = [
    'Settings: invoices ' + settings.autopilot + ', reminders ' + settings.autoRemind + ', WhatsApp ' + settings.autoWhatsapp + '; invoice day ' + settings.invoiceDay + ', ' + settings.dueDays + ' days to pay, first reminder ' + settings.remindAfterDays + ' days late, every ' + settings.reminderGapDays + ' days, at most ' + settings.maxReminders + '.',
    'Families: ' + families.length + ' in all; ' + families.filter(f => C.familyEmails(f).length).length + ' with an email, ' + families.filter(f => C.normalizeWhatsapp(f.whatsapp)).length + ' with WhatsApp.',
    'Next invoices (' + C.periodLabel(next) + '): ' + billable.length + ' billable, ' + C.money(C.round2(total)) + ' in all; ' + email + ' can be emailed, ' + waOnly + ' WhatsApp only, ' + neither + ' with neither; ' + withIssues + ' to check; ' + nothing + ' with nothing to bill.',
    'Invoices on record: ' + invoices.length + ' (' + Object.entries(byState).map(([k, n]) => k + ' ' + n).join(', ') + '); ' + C.money(C.round2(outstanding)) + ' outstanding; ' + autoMade + ' made by the autopilot; ' + reminded + ' ever reminded.',
    'Bank statements: ' + statements.length + ' uploaded, ' + statements.filter(s => s.appliedAt).length + ' applied. ' + check.text,
    'Sender phone: ' + sender.text + '.'
  ];
  lines.forEach(l => log('  ' + l));
  return { lines, settings, check, sender, families: families.length, billable: billable.length };
}

/* ─── Command line (GitHub Actions) ─── */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dryRun = process.argv.includes('--dry-run');
  const require = createRequire(process.env.OFFICE_DEPS ? join(process.env.OFFICE_DEPS, 'noop.js') : import.meta.url);
  const admin = require('firebase-admin');
  const QR = require('qrcode');
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.applicationDefault(), projectId: 'mathgen--app' });
  const db = admin.firestore();
  const qrPng = async payload => (await QR.toBuffer(payload, { errorCorrectionLevel: 'M', margin: 4, width: 480, color: { dark: '#000000', light: '#ffffff' } })).toString('base64');
  const { appendFileSync } = await import('node:fs');
  const summaryOut = s => { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, s + '\n'); };
  try {
    if (dryRun) {
      log('Fees report (counts only):');
      const rep = await feesReport({ db });
      summaryOut('**Fees report** (dry run, counts only)\n\n' + rep.lines.map(l => '- ' + l).join('\n') + '\n');
    }
    const res = await runAutopilot({ db, FieldValue: admin.firestore.FieldValue, dryRun, qrPng });
    const summary = (dryRun ? '**Dry run — nothing written.** ' : '') + res.result + ' Prepared ' + res.created.length + ', emailed ' + res.sent.length + ', WhatsApp queued ' + res.queued.length + '; reminders emailed ' + res.reminded.length + ', queued ' + res.remindQueued.length + '.';
    summaryOut(summary);
    console.log(summary);
  } catch (e) {
    console.error('Autopilot failed: ' + (e && e.message || e));
    try { await db.collection(C.COLLECTIONS.settings).doc('autopilot').set({ lastRunAt: admin.firestore.FieldValue.serverTimestamp(), result: 'Failed: ' + String(e && e.message || e).slice(0, 200) }, { merge: true }); } catch (x) { /* nothing more to do */ }
    process.exitCode = 1;
  }
}
function log(s) { console.log(s); }
