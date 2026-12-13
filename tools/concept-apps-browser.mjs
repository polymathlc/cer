// Science concept apps (concepts/<level>/<slug>/): every app loads with no outside request, no console error and no
// failed widget, keeps its sections, has both worksheet screenshot cards, and fits a 360px phone; its notes.json is
// well formed for the printed worksheet; and the concepts/ list links every app folder.
//
//   PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs CHROMIUM=/path/to/chrome node tools/concept-apps-browser.mjs
// (both optional: without them `playwright` is imported and its own Chromium is used)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONCEPTS = path.join(ROOT, 'concepts');
const pwModule = process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright';
const { chromium } = await import(pwModule);

let failures = 0;
const fail = (msg) => { failures++; console.error('✗ ' + msg); };
const ok = (msg) => console.log('✓ ' + msg);

// ── every app folder ────────────────────────────────────────────────────────
const apps = [];
for (const level of fs.readdirSync(CONCEPTS)) {
  const ld = path.join(CONCEPTS, level);
  if (!fs.statSync(ld).isDirectory()) continue;
  for (const slug of fs.readdirSync(ld)) {
    if (fs.existsSync(path.join(ld, slug, 'index.html'))) apps.push({ level, slug });
  }
}
if (!apps.length) fail('no concept apps found');

// ── notes.json (static) ─────────────────────────────────────────────────────
for (const { level, slug } of apps) {
  const file = path.join(CONCEPTS, level, slug, 'notes.json');
  let n;
  try { n = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { fail(`${slug}: notes.json does not parse (${e.message})`); continue; }
  const terms = new Set((n.keywords || []).map(k => String(k.term).toLowerCase()));
  if (n.slug !== slug) fail(`${slug}: notes.json slug is ${n.slug}`);
  if (String(n.level).toLowerCase() !== level) fail(`${slug}: notes.json level is ${n.level}`);
  if (!n.title || !n.cerTopic) fail(`${slug}: notes.json needs title and cerTopic`);
  if (!Array.isArray(n.notes) || n.notes.length < 4) fail(`${slug}: notes.json needs at least 4 note headings`);
  if (terms.size < 10) fail(`${slug}: notes.json needs at least 10 keywords`);
  const used = new Set();
  for (const r of n.recall || []) {
    const blanks = (String(r.sentence).match(/____/g) || []).length;
    if (blanks !== 1) fail(`${slug}: recall "${r.sentence}" has ${blanks} blanks`);
    const a = String(r.answer).toLowerCase();
    if (!terms.has(a)) fail(`${slug}: recall answer "${r.answer}" is not a keyword`);
    if (used.has(a)) fail(`${slug}: recall answer "${r.answer}" used twice`);
    used.add(a);
  }
  if ((n.recall || []).length < 10) fail(`${slug}: notes.json needs at least 10 recall sentences`);
  if (!n.shots || !n.shots['1'] || !n.shots['2']) fail(`${slug}: notes.json needs both shot captions`);
}

// ── the list page links every app ───────────────────────────────────────────
const listHtml = fs.readFileSync(path.join(CONCEPTS, 'index.html'), 'utf8');
for (const { slug } of apps) if (!listHtml.includes(`slug: '${slug}'`)) fail(`concepts/index.html does not list ${slug}`);

// ── a tiny static server over the repo ──────────────────────────────────────
const TYPES = { '.html': 'text/html', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('no'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const shotsDir = process.env.CONCEPT_SCREENSHOTS || '';
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

async function openPage(url, viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [], outside = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.route('**/*', route => {
    const u = route.request().url();
    if (u.startsWith(base) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
    outside.push(u); return route.abort();
  });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(400);
  return { ctx, page, errors, outside };
}

// list page
{
  const { ctx, page, errors, outside } = await openPage(`${base}/concepts/`, { width: 360, height: 800 });
  const cards = await page.locator('a.card').count();
  if (cards !== apps.length) fail(`concepts list shows ${cards} cards, expected ${apps.length}`);
  for (const href of await page.locator('a.card').evaluateAll(as => as.map(a => a.getAttribute('href')))) {
    if (!fs.existsSync(path.join(CONCEPTS, href, 'index.html'))) fail(`concepts list links missing ${href}`);
  }
  if (errors.length) fail('concepts list console errors: ' + errors.join(' | '));
  if (outside.length) fail('concepts list asked for ' + outside.join(', '));
  const sx = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (sx > 0) fail(`concepts list scrolls sideways by ${sx}px at 360px`);
  await ctx.close();
  ok(`concepts list: ${cards} apps`);
}

for (const { level, slug } of apps) {
  const url = `${base}/concepts/${level}/${slug}/`;
  for (const viewport of [{ width: 900, height: 900 }, { width: 360, height: 780 }]) {
    const { ctx, page, errors, outside } = await openPage(url, viewport);
    const info = await page.evaluate(() => {
      const A = window.ConceptApp || null;
      return {
        has: !!A, slug: A && A.slug, sections: A ? A.sections : [], startErrors: A ? A.startErrors : ['no ConceptApp'],
        found: A ? A.sections.filter(id => document.getElementById(id)).length : 0,
        shot1: !!document.querySelector('[data-shot="1"]'), shot2: !!document.querySelector('[data-shot="2"]'),
        sx: document.documentElement.scrollWidth - window.innerWidth
      };
    });
    const tag = `${slug} @${viewport.width}`;
    if (!info.has) fail(`${tag}: window.ConceptApp missing`);
    if (info.slug !== slug) fail(`${tag}: ConceptApp.slug is ${info.slug}`);
    if (info.sections.length < 6 || info.found !== info.sections.length) fail(`${tag}: sections ${info.found}/${info.sections.length}`);
    if (info.startErrors.length) fail(`${tag}: start errors ${JSON.stringify(info.startErrors)}`);
    if (!info.shot1 || !info.shot2) fail(`${tag}: missing a data-shot card`);
    if (viewport.width === 360 && info.sx > 0) fail(`${tag}: scrolls sideways by ${info.sx}px`);
    if (errors.length) fail(`${tag}: console errors ${errors.join(' | ')}`);
    if (outside.length) fail(`${tag}: outside requests ${outside.join(', ')}`);
    if (shotsDir && viewport.width === 900) {
      for (const n of ['1', '2']) {
        const card = page.locator(`[data-shot="${n}"]`).first();
        if (await card.count()) await card.screenshot({ path: path.join(shotsDir, `${slug}-shot${n}.png`) });
      }
    }
    await ctx.close();
    if (!failures) ok(tag);
  }
}

await browser.close();
server.close();
if (failures) { console.error(`\n${failures} problem(s)`); process.exit(1); }
console.log(`\nAll ${apps.length} concept apps pass.`);
