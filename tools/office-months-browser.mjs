// 🗓 Polymath Office: choosing the months a bank payment covers (v1.23.0), in a real browser.
//
//   PW=/path/to/playwright/index.mjs OFFICE_LIBS=<node_modules with pdfjs-dist@3.11.174, pdf-lib>
//     node tools/office-months-browser.mjs
//
// The case it was built for: a parent pays $410 on 16 Nov with "Oct Nov Dec" in
// the reference. November and December 2026 are ONE month of fees, so that is
// two months at $205. The months had already been marked paid by hand, and the
// review screen could only offer January + February 2027.
//
// Serves the SHIPPED office/ page with Firebase replaced by
// tools/office-fake-firebase.js. Every family and payment here is made up, and
// nothing is emailed or stored anywhere. Then, as the admin, on 31 Dec 2026:
// a PDF statement → the named months are suggested, not ticked → the month
// picker (Nov–Dec once, paid months greyed out) → a choice that is short, and one
// that is over → Apply → the records → the same statement again → Undo → a month
// paid while the page was open → a phone.
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import * as C from '../office/office-core.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LIBS = process.env.OFFICE_LIBS;
const OUT = process.env.OFFICE_SHOTS || join(ROOT, 'artifacts', 'office-months');
if (!process.env.PW || !LIBS) throw new Error('Set PW (playwright index.mjs) and OFFICE_LIBS (node_modules with the page libraries).');
mkdirSync(OUT, { recursive: true });
const { chromium } = await import(process.env.PW);
const { PDFDocument, StandardFonts } = await import(join(LIBS, 'pdf-lib', 'cjs', 'index.js'));
const NOW = new Date('2026-12-31T02:00:00Z');   // Thursday 31 Dec 2026, 10:00 in Singapore

const TYPES = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/json' };
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = join(ROOT, p);
  if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404); res.end('missing'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;
const FAKE_FB = readFileSync(join(ROOT, 'tools', 'office-fake-firebase.js'), 'utf8');
const LIB = {
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js': join(LIBS, 'pdfjs-dist', 'build', 'pdf.min.js'),
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js': join(LIBS, 'pdfjs-dist', 'build', 'pdf.worker.min.js')
};
async function routeOutside(context) {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const url = route.request().url();
    if (url.startsWith('https://www.gstatic.com/firebasejs/')) return route.fulfill({ contentType: 'text/javascript', body: url.includes('app-compat') ? FAKE_FB : '' });
    if (url.startsWith('https://fonts.googleapis.com/')) return route.fulfill({ contentType: 'text/css', body: '' });
    if (LIB[url]) return route.fulfill({ contentType: 'text/javascript', body: readFileSync(LIB[url]) });
    if (url.includes('officeSettings/config')) return route.fulfill({ status: 403, contentType: 'application/json', body: '{}' });
    return route.abort();
  });
}

const kid = (id, name, startDate) => ({ id, name, level: 'P5', status: 'active', startDate: startDate || '2026-09-01', monthlyFee: 205, classes: [] });
const fam = (code, parentName, student, more) => Object.assign({ code, parentName, email: '', whatsapp: '', signUpDate: '2026-09-01', status: 'active', payerNames: [], paidMonths: ['2026-09'], students: [student] }, more || {});
const FAMILIES = {
  // Marked by hand from a screenshot, before the statement was uploaded.
  'officeFamilies/ong': fam('NG2AAB', 'Ong Bee Lian', kid('o1', 'Tessa Ong'), { paidMonths: ['2026-09', { period: '2026-10', date: '2026-10-05', note: 'screenshot', by: 'admin@polymathlc.com.sg' }, { period: '2026-11', date: '2026-11-16' }, { period: '2026-12', date: '2026-11-16' }] }),
  // October already paid from an earlier statement; the reference names no month.
  'officeFamilies/goh': fam('GH3CCD', 'Goh Swee Hock', kid('g1', 'Caleb Goh'), { payerNames: ['goh swee hock'], paidMonths: ['2026-09', { period: '2026-10', date: '2026-10-03', amount: 205, paymentId: 'older-payment' }] }),
  // Nothing marked: October and Nov–Dec are simply owed.
  'officeFamilies/teo': fam('TE4EEF', 'Teo Hui Min', kid('t1', 'Ryan Teo'), { payerNames: ['teo hui min'] })
};
const CREDITS = [
  { date: '2026-11-16', amount: 410, payer: 'ONG BEE LIAN (LIM X)', reference: 'Tessa ONG Oct Nov Dec', description: 'Inward PayNow · Tessa ONG Oct Nov Dec · 00000 · OTHER · SGD 410' },
  { date: '2026-11-18', amount: 410, payer: 'GOH SWEE HOCK', reference: '', description: 'PAYNOW TRANSFER' },
  { date: '2026-11-20', amount: 410, payer: 'TEO HUI MIN', reference: 'Ryan Oct to Dec', description: 'PAYNOW TRANSFER' }
];
const AI_SCRIPT = `
window.__fakeAi = function (prompt) {
  if (/List EVERY money-IN transaction/.test(prompt)) return JSON.stringify({ credits: ${JSON.stringify(CREDITS)}, from: '2026-11-16', to: '2026-11-30', bank: 'DBS' });
  if (/which family each one is from/.test(prompt)) {
    window.__roster = JSON.parse(prompt.split('\\n')[2]);
    const credits = JSON.parse(prompt.split('\\n')[4]);
    const f = window.__roster.find(x => x.parent === 'Ong Bee Lian');
    const c = credits.find(x => /ONG/.test(x.payer));
    return JSON.stringify({ matches: c ? [{ tx: c.id, family: f.id, confidence: 0.95, months: [], why: 'Payer matches the parent and the reference names the student.' }] : [] });
  }
  return '{}';
};`;

const errors = [];
async function shot(page, name) {
  await page.waitForTimeout(250);
  await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.classList.remove('show'); });
  const modal = await page.evaluate(() => !!document.querySelector('#modal.show'));
  await page.screenshot({ path: join(OUT, name + '.png'), fullPage: !modal, animations: 'disabled' });
}
const store = page => page.evaluate(() => Object.fromEntries([...window.__fakeStore.entries()]));
const pays = all => Object.entries(all).filter(([k]) => k.startsWith('officePayments/')).map(([k, v]) => Object.assign({ _id: k.split('/')[1] }, v));
const paid = f => C.normalizePaidMonths(f.paidMonths).map(x => x.period + (x.paymentId ? '*' : ''));
let passed = 0;
const ok = name => { passed++; console.log('ok   ' + name); };

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
try {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2, locale: 'en-SG', timezoneId: 'Asia/Singapore' });
  await routeOutside(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_FAILED|months changed while this page was open/.test(m.text())) errors.push('console: ' + m.text()); });
  const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(seed => { window.__fakeSeed = { docs: seed }; }, Object.assign({ 'schedule_config/main': { monthlyFee: 205, slots: {} }, 'officeSettings/config': { invoiceDay: 1, dueDays: 7 } }, FAMILIES));
  await page.addInitScript(AI_SCRIPT);
  await page.goto(BASE + '/office/#payments');
  await page.waitForSelector('#app:not(.hidden)');
  assert.match(await page.textContent('#version'), /v1\.23\.0/);

  const pdf = await PDFDocument.create();
  const pg = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pg.drawText('Statement of Account 16 Nov 2026 to 30 Nov 2026', { x: 40, y: 790, size: 10, font });
  CREDITS.forEach((c, i) => pg.drawText([c.date, c.payer, c.reference, c.amount.toFixed(2)].join('   '), { x: 40, y: 760 - i * 20, size: 9, font }));
  const pdfPath = join(OUT, 'made-up-statement.pdf');
  writeFileSync(pdfPath, await pdf.save());
  const upload = async () => {
    await page.setInputFiles('#file-statement', pdfPath);
    await page.waitForFunction(() => { const r = window.PolymathOffice.S.review; return r && r.stage === 'review'; }, null, { timeout: 20000 });
    await page.waitForSelector('[data-act="rvApply"]');
  };
  const row = name => page.locator('.rv', { has: page.locator('.desc b', { hasText: name }) });
  const tx = name => page.evaluate(n => { const t = window.PolymathOffice.S.review.txs.find(x => x.payer.includes(n)); return { tick: t.tick, dup: t.dup, how: t.plan && t.plan.how, exact: t.plan && t.plan.exact, text: t.plan && t.plan.text, credit: t.plan && t.plan.credit }; }, name);
  const month = (name, label) => row(name).locator('.rv-mo', { has: page.locator('b', { hasText: new RegExp('^' + label + '$') }) });
  // The page draws on the next frame after a click.
  const act = async done => { await done; await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); };
  await upload();

  /* 1. The months in the reference are what is suggested. */
  assert.deepEqual(await tx('ONG BEE'), { tick: false, dup: false, how: 'named', exact: true, text: 'Oct 2026 (was marked by hand) + Nov–Dec 2026 (was marked by hand)', credit: 0 });
  assert.match(await row('ONG BEE').locator('.plan').innerText(), /Pays 2 months: Oct 2026 .*Nov–Dec 2026.*adds up exactly/);
  assert.deepEqual(await tx('TEO HUI'), { tick: true, dup: false, how: 'named', exact: true, text: 'Oct 2026 + Nov–Dec 2026', credit: 0 });
  const roster = await page.evaluate(() => window.__roster.find(x => x.parent === 'Ong Bee Lian'));
  assert.deepEqual(roster.markedByHand, ['2026-09', '2026-10', '2026-11..2026-12'], 'ChatGPT is told the months marked by hand');
  await shot(page, '01-suggested');
  ok('"Oct Nov Dec" is read as October + Nov–Dec, and waits for a person when they were marked by hand');

  /* 2. The picker: one Nov–Dec, paid months greyed out, the reason under each. */
  await act(row('GOH SWEE').locator('[data-act="rvPickOpen"]').click());
  assert.equal(await month('GOH SWEE', 'Nov–Dec 2026').count(), 1);
  assert.equal(await month('GOH SWEE', 'Nov 2026').count() + await month('GOH SWEE', 'Dec 2026').count(), 0, 'never offered apart');
  assert.ok(await month('GOH SWEE', 'Oct 2026').locator('input').isDisabled());
  assert.match(await month('GOH SWEE', 'Oct 2026').innerText(), /already paid on 3 Oct 2026/);
  assert.match(await month('GOH SWEE', 'Nov–Dec 2026').innerText(), /\$205\.00\s*unpaid, no invoice/);
  // It starts from the suggestion (Nov–Dec + January ahead). Take January off: $205 over.
  assert.ok(await month('GOH SWEE', 'Jan 2027').locator('input').isChecked());
  await act(month('GOH SWEE', 'Jan 2027').locator('input').uncheck());
  await row('GOH SWEE').locator('text=$205.00 extra:').waitFor();
  assert.match(await row('GOH SWEE').locator('.plan').innerText(), /come to \$205\.00, the payment is \$410\.00\.\s*Pays Nov–Dec 2026\. \$205\.00 is kept as credit/);
  assert.equal((await tx('GOH SWEE')).tick, false, 'a choice that does not add up is not ticked by itself');
  await shot(page, '02-picker-extra');
  // Three months: $205 short, and the last one is named.
  await act(month('GOH SWEE', 'Jan 2027').locator('input').check());
  assert.deepEqual([(await tx('GOH SWEE')).tick, (await tx('GOH SWEE')).how], [true, 'chosen']);
  await act(month('GOH SWEE', 'Feb 2027').locator('input').check());
  assert.match(await row('GOH SWEE').locator('.plan').innerText(), /\$205\.00 short:[\s\S]*Not covered: Feb 2027/);
  await act(month('GOH SWEE', 'Feb 2027').locator('input').uncheck());
  await act(month('GOH SWEE', 'Jan 2027').locator('input').uncheck());
  await act(month('GOH SWEE', 'Mar 2027').locator('input').check());
  assert.deepEqual(await tx('GOH SWEE'), { tick: true, dup: false, how: 'chosen', exact: true, text: 'Nov–Dec 2026 + Mar 2027 (ahead)', credit: 0 });
  await act(row('GOH SWEE').locator('[data-act="rvPickClose"]').click());
  assert.match(await row('GOH SWEE').locator('.plan').innerText(), /You chose: Nov–Dec 2026 \+ Mar 2027 \(ahead\) ✓ adds up exactly/);
  await act(row('GOH SWEE').locator('[data-act="rvPickReset"]').click());
  assert.equal((await tx('GOH SWEE')).how, 'oldest', 'back to the suggestion');
  ok('months can be chosen, and a difference is shown in dollars');

  /* 3. Another family's months are never carried over. */
  await act(row('GOH SWEE').locator('[data-act="rvPickOpen"]').click());
  await act(month('GOH SWEE', 'Mar 2027').locator('input').check());
  await act(row('GOH SWEE').locator('select[data-ch="rvFam"]').selectOption('teo'));
  assert.equal(await page.evaluate(() => window.PolymathOffice.S.review.txs.find(x => x.payer.includes('GOH')).pick), undefined);
  await act(row('GOH SWEE').locator('select[data-ch="rvFam"]').selectOption('goh'));
  ok('changing the family starts the months afresh');

  /* 4. Apply the $410 to October and Nov–Dec only. */
  await act(row('GOH SWEE').locator('input[data-ch="rvTick"]').uncheck());
  await act(row('TEO HUI').locator('input[data-ch="rvTick"]').uncheck());
  await act(row('ONG BEE').locator('input[data-ch="rvTick"]').check());
  await shot(page, '03-ready-to-apply');
  await page.click('[data-act="rvApply"]');
  await page.waitForSelector('text=/1 payment recorded/');
  let all = await store(page);
  assert.equal(pays(all).length, 1);
  const pay = pays(all)[0];
  assert.deepEqual([pay.amount, pay.credit, pay.marks.map(m => [m.period, m.amount])], [410, 0, [['2026-10', 205], ['2026-11', 205]]]);
  assert.deepEqual(paid(all['officeFamilies/ong']), ['2026-09', '2026-10*', '2026-11*'], 'no month of 2027 is touched');
  const rec = C.familyPaymentRecord(Object.assign({ id: 'ong' }, all['officeFamilies/ong']), [], pays(all), { today: '2026-12-31', settings: {} });
  assert.equal(rec.months.find(m => m.period === '2026-12').key, 'hand', 'December is paid with November');
  assert.equal(rec.unpaidCount, 0);
  assert.equal(Object.keys(all).filter(k => k.startsWith('mail/')).length, 0, 'nobody is emailed');
  assert.match(await page.locator('table.t tbody tr').first().innerText(), /October 2026 \$205\.00\s*November – December 2026 \$205\.00/);
  await shot(page, '04-recorded');
  ok('$410 is recorded as October + November – December 2026');

  /* 5. The same statement again is recognised. */
  await upload();
  assert.equal((await tx('ONG BEE')).dup, true);
  assert.equal(await row('ONG BEE').locator('[data-act="rvPickOpen"]').count(), 0);
  await page.click('[data-act="cancelReview"]');
  ok('the same payment is not counted twice');

  /* 6. Undo: the marks made by hand come back. */
  await page.click('[data-act="undoPayment"][data-id="' + pay._id + '"]');
  await page.waitForFunction(() => !window.PolymathOffice.S.payments.length);
  assert.match(dialogs.at(-1), /marked by hand before this payment go back to that/);
  all = await store(page);
  assert.deepEqual(C.normalizePaidMonths(all['officeFamilies/ong'].paidMonths), C.normalizePaidMonths(FAMILIES['officeFamilies/ong'].paidMonths));
  ok('Undo puts everything back');

  /* 7. A month paid on another computer while this page was open: nothing is recorded. */
  await upload();
  await page.evaluate(() => { const f = window.__fakeStore.get('officeFamilies/teo'); f.paidMonths = [...f.paidMonths, { period: '2026-10', paymentId: 'elsewhere' }]; });
  await act(row('GOH SWEE').locator('input[data-ch="rvTick"]').uncheck());
  assert.equal((await tx('TEO HUI')).tick, true);
  await page.click('[data-act="rvApply"]');
  await page.waitForSelector('text=Some payments were not recorded');
  assert.match(await page.locator('#modal').innerText(), /Teo Hui Min's months changed while this page was open/);
  assert.equal(pays(await store(page)).length, 0);
  await shot(page, '05-months-changed');
  ok('a payment is never moved to other months behind the screen');

  /* 8. On a phone. */
  await page.keyboard.press('Escape');
  await page.evaluate(() => { document.querySelectorAll('#modal [data-act="closeModal"]').forEach(b => b.click()); });
  await page.setViewportSize({ width: 390, height: 844 });
  await upload();
  await act(row('ONG BEE').locator('[data-act="rvPickOpen"]').click());
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(wide <= 1, 'nothing runs off the side of a phone (' + wide + ')');
  const small = await page.evaluate(() => [...document.querySelectorAll('.rv-mo')].filter(e => e.getBoundingClientRect().height < 44).length);
  assert.equal(small, 0, 'every month is big enough to tap');
  await shot(page, '06-phone');
  ok('the month picker fits a phone');

  assert.deepEqual(errors, [], 'no errors on the page');
  console.log('✓ ' + passed + ' checks. Screenshots in ' + OUT);
} catch (e) {
  console.error(errors.join('\n'));
  for (const p of browser.contexts().flatMap(c => c.pages())) { try { await p.screenshot({ path: join(OUT, 'zz-failure.png'), fullPage: true }); } catch (x) { /* closed */ } }
  throw e;
} finally {
  await browser.close();
  server.close();
}
