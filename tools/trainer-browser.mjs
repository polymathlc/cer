// 🧠 ChungGPT trainer: the real page in a real browser, with the real steps (service.js) behind it
// on an in-memory store and a made-up ChungGPT. No account, no network, nothing kept.
//   npm install --no-save playwright && npx playwright install chromium && node tools/trainer-browser.mjs
// TRAINER_SCREENSHOTS=<dir> saves pictures (computer and phone).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';
import { createService } from '../trainer-function/functions/service.js';
import { SELF_TEST_BANK } from '../trainer-function/functions/selftest-bank.js';
import { memoryStore, madeUpAi } from './trainer-memory-store.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.env.TRAINER_SCREENSHOTS || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const clock = { off: 0 }, now = () => Date.now() + clock.off, ai = madeUpAi();
const store = memoryStore(SELF_TEST_BANK);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const run = createService({ store, makeAi: ai, now, random: () => 0.3, fetchImpl: async () => new Response(PNG, { headers: { 'content-type': 'image/png' } }) });
const SERVICES = `
const fire = (u) => setTimeout(() => window.__watch(u), 0);
export const watchUser = (fn) => { window.__watch = fn; fire(window.__who ? { email: window.__who } : null); };
export const signIn = async () => { window.__who = 'chungzhikai@gmail.com'; fire({ email: window.__who }); };
export const signOut = async () => { window.__who = ''; fire(null); };
export async function call(action, more = {}) {
  const r = await fetch('/call', { method: 'POST', body: JSON.stringify({ action, who: window.__who, ...more }) }), d = await r.json();
  if (!r.ok) throw Object.assign(new Error(d.error), { status: r.status, code: d.code });
  return d;
}`;
const calls = []; let failNext = null;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/call') {
    let text = ''; for await (const c of req) text += c;
    const body = JSON.parse(text); calls.push(body);
    const send = (status, d) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (body.who !== 'chungzhikai@gmail.com') return send(403, { error: 'This page is private.' });
    if (failNext === body.action) { failNext = null; return send(503, { error: 'ChatGPT is busy. Please try again in a minute.' }); }
    try { return send(200, { ok: true, ...await run(body) }); } catch (e) { if (!e.status) console.error(e); return send(e.status || 500, { error: e.message, code: e.code }); }
  }
  if (url.pathname.endsWith('/trainer-services.js')) { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(SERVICES); }
  let file = path.join(root, decodeURIComponent(url.pathname)); if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;
let checks = 0;
const ok = (cond, what) => { assert.ok(cond, what); checks++; };

const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
async function open(who, device = { viewport: { width: 1180, height: 900 } }) {
  const ctx = await browser.newContext({ ...device, permissions: ['microphone'] }), page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => { errors.push('a dialog'); d.dismiss(); });
  await page.route(/^https:\/\//, (r) => r.fulfill({ status: 404, body: '' }));
  await page.addInitScript((w) => { window.__who = w; }, who);
  await page.goto(base + '/trainer/');
  return { page, errors, ctx };
}
const pic = async (page, name) => {
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), name + ': nothing runs off the side');
  ok(await page.evaluate(() => [...document.querySelectorAll('button, textarea')].filter((b) => b.offsetParent).every((b) => b.getBoundingClientRect().height >= 43.5)), name + ': everything is big enough to tap');
  // A preview for people to look at, not a check: the browser sometimes cannot draw a very tall page.
  if (shots) await page.screenshot({ path: path.join(shots, name + '.png'), fullPage: true }).catch((e) => console.log('no preview of ' + name + ': ' + e.message.split('\n')[0]));
};
const heading = (page, text) => page.getByRole('heading', { name: text }).waitFor({ timeout: 15000 });
const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
async function mark(page, marks) { for (const [i, m] of marks.entries()) await page.locator(`.marks button[data-s="${i}"][data-v="${m}"]`).click(); await press(page, "Show ChungGPT's marks"); }

try {
  { // The door.
    const { page, errors, ctx } = await open('');
    await heading(page, 'ChungGPT trainer'); ok(!(await page.isVisible('#top')), 'signed out: nothing but the door'); await pic(page, 'door');
    await press(page, 'Sign in with Google'); await heading(page, 'Teach ChungGPT to mark like you'); ok(!errors.length, errors.join()); await ctx.close();
    const other = await open('admin@polymathlc.com.sg'); await other.page.getByText('This page is private.').waitFor(); ok(!(await other.page.isVisible('#top')), 'another admin is turned away'); await other.ctx.close();
  }
  for (const [name, device] of [['computer', undefined], ['phone', { ...devices['iPhone 13'] }]]) {
    const { page, errors, ctx } = await open('chungzhikai@gmail.com', device), first = name === 'computer';
    await page.locator('#go').waitFor(); await pic(page, name + '-start');
    await page.click('#go'); await heading(page, "ChungGPT's answer");
    ok(await page.inputValue('#text') === 'The water evaporated.', 'its answer is there to edit'); ok(await page.textContent('#save') === 'This answer is right', 'unchanged');
    await page.fill('#text', 'The water in the towel gained heat'); ok(await page.textContent('#save') === 'Save my answer', 'changed');
    // His voice: two versions are offered while it is being settled which hears him better.
    await page.locator('[data-mic="text"]').click(); await page.locator('.mic.on').waitFor(); await page.waitForTimeout(1300); await page.locator('.mic.on').click();
    await page.locator('.heard button').first().waitFor(); await pic(page, name + '-voice');
    await page.locator('.heard button', { hasText: 'towel' }).click();
    ok((await page.inputValue('#text')).startsWith('The water in the towel gained heat The water in the towel gained heat from the sun.'), 'his words go in at the cursor');
    ok(calls.some((c) => c.action === 'transcribe' && c.audio.length > 500) && calls.some((c) => c.action === 'heard' && c.which === 'a'), 'the recording was sent and his pick kept');
    ok(await page.getByRole('button', { name: 'Play it back' }).count() === 1, 'he can hear it again');
    await page.fill('#text', 'The water in the towel gained heat from the sun and evaporated.'); await page.fill('#why', 'Say what gained the heat');
    // What he typed is still there after a reload.
    await page.reload(); await page.locator('#go').waitFor(); ok(await page.textContent('#go') === 'Carry on', 'a question half done'); await page.click('#go');
    await heading(page, "ChungGPT's answer"); ok((await page.inputValue('#text')).includes('from the sun') && await page.inputValue('#why') === 'Say what gained the heat', 'nothing typed is lost');
    await pic(page, name + '-answer');
    failNext = 'answer'; await press(page, 'Save my answer'); await page.getByText('ChatGPT is busy').waitFor(); ok(await page.isEnabled('#save') && (await page.inputValue('#text')).includes('from the sun'), 'a failure loses nothing');
    await press(page, 'Save my answer'); await heading(page, 'What ChungGPT learnt');
    await page.fill('[data-l="0"] textarea', 'Name what gains heat, then say it evaporates.'); await page.locator('[data-l="1"] [data-keep=""]').click();
    ok(await page.locator('[data-l="0"] [data-kind][aria-pressed="true"]').count() === 1, 'what the rule is for is already picked'); await page.locator('[data-l="0"] [data-kind="both"]').click(); await pic(page, name + '-lessons');
    await press(page, 'Continue'); await heading(page, 'Mark these three answers');
    ok(await page.isDisabled('#send'), 'all three first'); ok(!/ChungGPT's reason|You \d/.test(await page.textContent('main')), 'its marks are not shown'); await pic(page, name + '-mark');
    await mark(page, [0, 0, 0]); await heading(page, /You differ on|The same marks/); await pic(page, name + '-compare');
    const why = page.locator('textarea').first(); if (await why.count()) await why.fill('No gain of heat, no mark');
    await page.click('#teach'); await page.getByRole('heading', { name: /What ChungGPT learnt|same mark/ }).waitFor();
    if (await page.locator('#agree').count()) await press(page, 'Continue');
    await heading(page, /same mark/); await pic(page, name + '-done');
    if (first) { // Two more, and the fourth is a hidden one.
      for (let i = 0; i < 2; i++) {
        await press(page, 'Next question'); await heading(page, "ChungGPT's answer"); await page.click('#save'); await heading(page, 'Mark these three answers'); await mark(page, [2, 1, 0]);
        await page.locator('#teach').click(); await page.locator('#agree, #more').first().waitFor(); if (await page.locator('#agree').count()) await press(page, 'Continue'); await page.locator('#more').waitFor();
      }
      await press(page, 'Next question'); await page.getByText('Test question', { exact: true }).waitFor(); await pic(page, 'computer-test-question'); await mark(page, [2, 1, 0]); await page.getByText('teaches nothing').waitFor();
      ok(!(await page.locator('#teach').count()), 'nothing to teach on a test question');
    }
    await press(page, 'Lessons'); await heading(page, 'What it has learnt'); ok(await page.getByText('Name what gains heat, then say it evaporates.').count() > 0, 'his wording is kept');
    ok([...store.box.lessons.values()].some((l) => l.kind === 'both' && l.text.startsWith('Name what gains heat')), 'and his pick is kept');
    await page.fill('#newLesson', 'Half a mark for the right idea without the key word.'); await page.locator('#newKind [data-kind="mark"]').click(); await press(page, 'Add it'); await page.locator('[data-id] textarea', { hasText: 'Half a mark' }).first().waitFor();
    await page.fill('#words', 'xylem\nphloem'); await press(page, 'Save words'); await page.getByText('Saved.').waitFor(); ok((await store.state()).words.join() === 'xylem,phloem', 'his words are kept');
    await pic(page, name + '-lessons-tab');
    const n = await page.locator('[data-id]').count(); await page.locator('[data-remove]').first().click(); ok(await page.locator('[data-id]').count() === n, 'one tap does not remove'); await page.getByRole('button', { name: 'Tap again to remove' }).click(); await page.waitForFunction((x) => document.querySelectorAll('[data-id]').length === x - 1, n); checks++;
    const [file] = await Promise.all([page.waitForEvent('download'), press(page, 'Download a copy')]); ok(JSON.parse(fs.readFileSync(await file.path(), 'utf8')).marks.length >= 3, 'his own copy');
    await press(page, 'Score'); await heading(page, 'Can it mark for you yet?'); await pic(page, name + '-score');
    // Where his apps use it: a switch for each app and topic.
    ok(await page.locator('#apps [data-app]').count() === 8 && await page.getByText('In your apps').count() === 1, 'four apps, on and off'); await page.locator('#apps [data-app="papers"][data-to=""]').click(); await page.getByText('The apps follow within').waitFor();
    ok(store.box.taught.apps.papers === false && await page.locator('#apps [data-app="papers"][data-to=""]').getAttribute('aria-pressed') === 'true', 'off is off'); await page.locator('#apps [data-app="papers"][data-to="1"]').click(); await page.waitForFunction(() => document.querySelector('#apps [data-app="papers"][data-to="1"]').getAttribute('aria-pressed') === 'true'); ok(store.box.taught.apps.papers === true, 'and on again'); await pic(page, name + '-apps');
    if (first) { await press(page, 'Test it again with all it knows now'); await page.getByText(/Last tested with/).waitFor(); ok(store.box.tests.size === 1, 'the hidden answers were marked again'); }
    clock.off += 15 * 86400000; await press(page, 'Train'); await page.locator('#old').click(); await heading(page, 'Mark this one again'); ok(!/You gave|ChungGPT/.test(await page.textContent('main')), 'he is not reminded of his mark'); await pic(page, name + '-again');
    await page.locator('.marks button').first().click(); await page.waitForTimeout(400); ok([...store.box.marks.values()].some((m) => m.again === 0), 'his second mark is kept');
    ok(!errors.length, errors.join()); await ctx.close();
  }
  console.log('All ' + checks + ' page checks passed.');
} finally { await browser.close(); server.close(); }
