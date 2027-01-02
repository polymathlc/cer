// The interactive book (/book) in a REAL browser, read the way a child reads it.
//   • a page follows the finger, goes over, falls back, and a flick is enough;
//   • dragging a slider, a graph or the drop inside an app never turns the page;
//   • every page fits its screen, in every state its app can be in;
//   • the place is kept, the contents and the keys work, the screen can be turned round;
//   • the video is fetched only when play is pressed, plays inside the page, and stops when the page is turned;
//   • nothing is asked of any other site.
// Run: node tools/book-browser.mjs        (BROWSERS=chromium,webkit SCREENS=iPhone,laptop BOOK_SCREENSHOTS=dir)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const shots = process.env.BOOK_SCREENSHOTS || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const modulePath = process.env.PLAYWRIGHT_MODULE || process.env.PW;
const playwright = await import(modulePath ? pathToFileURL(modulePath).href : 'playwright');
const types = { '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.js': 'text/javascript', '.css': 'text/css', '.mp4': 'video/mp4', '.woff2': 'font/woff2' };
let filmAsked = 0;
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  const file = path.join(root, decodeURIComponent(url.pathname.endsWith('/') ? `${url.pathname}index.html` : url.pathname));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404).end(); return; }
  if (file.endsWith('.mp4')) filmAsked += 1;
  const size = fs.statSync(file).size;
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range || '');                // Safari will not play a film without this
  response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  response.setHeader('Accept-Ranges', 'bytes');
  if (range) {
    const from = Number(range[1]);
    const to = range[2] ? Number(range[2]) : size - 1;
    response.writeHead(206, { 'Content-Range': `bytes ${from}-${to}/${size}`, 'Content-Length': to - from + 1 });
    fs.createReadStream(file, { start: from, end: to }).pipe(response);
  } else { response.setHeader('Content-Length', size); fs.createReadStream(file).pipe(response); }
});
await new Promise(resolve => server.listen(0, resolve));
const origin = `http://localhost:${server.address().port}`;

// Heights are what is left once the browser's own bars are taken off.
const SCREENS = [
  { name: 'small-iPhone', width: 375, height: 553, touch: true },
  { name: 'iPhone', width: 390, height: 664, touch: true },
  { name: 'Android-phone', width: 412, height: 780, touch: true },
  { name: 'phone-on-its-side', width: 750, height: 340, touch: true, scrolls: true },
  { name: 'iPad-upright', width: 820, height: 1106, touch: true },
  { name: 'iPad-on-its-side', width: 1180, height: 746, touch: true },
  { name: 'laptop', width: 1366, height: 660 }
];
/** From a picture's own units to the screen (not getScreenCTM, which Safari gets wrong inside something scrolled). */
const toScreen = (svg, points) => {
  const box = svg.getBoundingClientRect();
  const view = svg.viewBox.baseVal;
  const scale = Math.min(box.width / view.width, box.height / view.height);
  return points.map(([x, y]) => [box.left + box.width / 2 + (x - view.x - view.width / 2) * scale, box.top + box.height / 2 + (y - view.y - view.height / 2) * scale]);
};
const only = (process.env.SCREENS || '').split(',').filter(Boolean);
let failures = 0;

async function run(engine, screen, browser) {
  const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height }, hasTouch: Boolean(screen.touch), deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  const outside = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (!request.url().startsWith(origin) && !/^(data|blob):/.test(request.url())) outside.push(request.url()); });
  const shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, `${engine}-${screen.name}-${name}.png`) }); };
  const step = async (name, action) => {
    const before = errors.length;
    try { await action(); assert.deepEqual(errors.slice(before), [], 'no errors on the page'); console.log(`ok   ${engine}, ${screen.name}: ${name}`); } catch (error) {
      failures += 1;
      console.log(`FAIL ${engine}, ${screen.name}: ${name}\n     ${String(error.stack).split('\n').slice(0, 9).join('\n     ')}`);
      await shot(`FAIL-${name.replace(/\W+/g, '-')}`).catch(() => {});
    }
  };

  /* A real finger where the browser lets us have one (Chromium), the mouse elsewhere. */
  const touch = screen.touch && engine === 'chromium' ? await context.newCDPSession(page) : null;
  const finger = {
    down: (x, y) => (touch ? touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }) : page.mouse.move(x, y).then(() => page.mouse.down())),
    move: (x, y) => (touch ? touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }) : page.mouse.move(x, y)),
    up: () => (touch ? touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) : page.mouse.up())
  };
  const drag = async (from, to, { steps = 12, pause = 14, hold = 160, release = true } = {}) => {
    await finger.down(...from);
    for (let i = 1; i <= steps; i += 1) { await finger.move(from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps); await page.waitForTimeout(pause); }
    await page.waitForTimeout(hold);
    if (release) await finger.up();
  };
  const state = () => page.evaluate(() => { const { flip, book } = window.PolymathBook; return { place: flip.place, mode: flip.layout.mode, edge: flip.turn ? flip.turn.edge : null, W: flip.layout.pageWidth, left: flip.layout.left, reading: book[flip.reading].key, turning: Boolean(flip.turn) }; });
  const still = () => page.waitForFunction(() => !window.PolymathBook.flip.turn);
  const open = async key => { await page.evaluate(key => { const { flip, book } = window.PolymathBook; flip.goToPage(book.findIndex(page => page.key === key)); }, key); await still(); await page.waitForTimeout(90); };
  const on = selector => page.locator(`.flip-clip.is-seen ${selector}`).first();
  /* Only a phone on its side scrolls, and only inside the page. */
  const show = selector => on(selector).evaluate(node => { const sheet = node.closest('.flip-content'); const box = node.getBoundingClientRect(); const frame = sheet.getBoundingClientRect(); sheet.scrollTop += box.top + box.height / 2 - frame.top - frame.height / 2; });
  const boxOf = async selector => { await show(selector); return on(selector).boundingBox(); };

  await page.goto(`${origin}/book/`);
  await page.waitForFunction(() => window.PolymathBook);
  await page.evaluate(() => document.fonts.ready);
  const { mode, W, left } = await state();
  const right = left + W;
  const middle = screen.height * 0.5;

  await step('it opens on the cover', async () => {
    assert.equal((await state()).reading, 'cover');
    assert.ok(await on('h1').isVisible());
    await page.waitForTimeout(1700);
    assert.ok(await page.getByText('Drag the page to turn it').isVisible());
    await shot('00-cover');
    await still();
  });

  await step('the cover opens under the finger', async () => {
    const from = mode === 'spread' ? left + W * 0.4 : right - 30;
    await drag([from, middle], [from - W * 0.45, middle], { release: false });
    assert.ok((await state()).turning, 'it is held open');
    await shot('01-cover-opening');
    await finger.move(from - W * 0.8, middle);
    await page.waitForTimeout(160);
    await finger.up();
    await still();
    assert.equal((await state()).reading, 'contents');
    assert.equal(await page.getByText('Drag the page to turn it').count(), 0, 'the tip has gone');
  });

  await step('the contents page goes to a page, and the address says where', async () => {
    await on('.contents-list button:has-text("Definite or indefinite?")').click();
    await still();
    assert.equal((await state()).reading, 'water/shape-and-volume');
    assert.match(page.url(), /#p4$/);
  });

  await step('a page follows the finger, and falls back when let go too soon', async () => {
    const before = await state();
    const y = screen.scrolls ? 90 : screen.height * 0.72;
    const from = right - (mode === 'spread' ? 12 : 26);
    await finger.down(from, y);
    const edges = [];
    for (let i = 1; i <= 10; i += 1) { await finger.move(from - i * W * 0.03, y - i * 2); await page.waitForTimeout(40); edges.push((await state()).edge); }
    assert.ok(edges.every(edge => edge !== null), 'the page is in the hand');
    for (let i = 1; i < edges.length; i += 1) assert.ok(edges[i] <= edges[i - 1] + 0.5, `it keeps coming: ${edges.map(Math.round)}`);
    await page.waitForFunction(edge => window.PolymathBook.flip.turn?.edge < edge, W * 0.9);
    if (mode === 'spread') {
      const fingerX = from - W * 0.3 - left;
      let { edge } = await state();
      for (let i = 0; i < 15 && Math.abs(edge - fingerX) >= 6; i += 1) { await page.waitForTimeout(60); ({ edge } = await state()); }      // a busy test machine draws few frames
      assert.ok(Math.abs(edge - fingerX) < 6, `the edge (${Math.round(edge)}) is under the finger (${Math.round(fingerX)})`);
    }
    await shot('02-page-turning');
    for (let i = 1; i <= 6; i += 1) { await finger.move(from - W * 0.3 + i * W * 0.045, y); await page.waitForTimeout(25); }
    await page.waitForTimeout(140);
    await finger.up();
    await still();
    assert.equal((await state()).place, before.place, 'back where it was');
  });

  await step('a slow drag turns on, a flick turns back', async () => {
    const before = await state();
    const y = screen.scrolls ? 60 : screen.height * 0.16;
    await drag([right - 20, y], [right - W * 0.9, y + 30]);
    await still();
    assert.equal((await state()).place, before.place + 1);
    await drag([left + W * 0.3, y], [left + W * 0.62, y], { steps: 5, pause: 8, hold: 0 });
    await still();
    assert.equal((await state()).place, before.place);
  });

  await step('moving up or down never turns the page', async () => {
    const before = await state();
    await drag([left + W * 0.5, middle], [left + W * 0.53, middle - 130], { hold: 30 });
    await page.waitForTimeout(80);
    assert.equal((await state()).place, before.place);
    assert.equal((await state()).turning, false);
  });

  await step('fast tapping on the arrow loses no page', async () => {
    const before = await state();
    for (let i = 0; i < 3; i += 1) { await page.locator('#goOn').click(); await page.waitForTimeout(60); }
    await still();
    assert.equal((await state()).place, before.place + 3);
    for (let i = 0; i < 3; i += 1) await page.locator('#goBack').click();
    await still();
    assert.equal((await state()).place, before.place);
  });

  await step('the keys turn pages, but not while they move a slider', async () => {
    await page.evaluate(() => document.activeElement?.blur());
    const before = await state();
    await page.keyboard.press('ArrowRight'); await still();
    assert.equal((await state()).place, before.place + 1);
    await page.keyboard.press('ArrowLeft'); await still();
    await open('water/three-states');
    const here = (await state()).place;
    await on('input[type="range"]').focus();
    const value = await on('input[type="range"]').inputValue();
    await page.keyboard.press('ArrowRight');
    assert.equal(Number(await on('input[type="range"]').inputValue()), Number(value) + 1);
    assert.equal((await state()).place, here);
  });

  await step('dragging inside an app works the app and never turns the page', async () => {
    await open('water/three-states');
    const here = (await state()).place;
    let box = await boxOf('#jar input');
    await drag([box.x + box.width * 0.5, box.y + box.height / 2], [box.x + 16, box.y + box.height / 2]);
    assert.match(await on('#jar .says').innerText(), /Ice is water as a solid/);
    await drag([box.x + 16, box.y + box.height / 2], [box.x + box.width * 0.99, box.y + box.height / 2]);
    assert.match(await on('#jar .says').innerText(), /is a gas/);
    box = await boxOf('#jar .scene');
    await drag([box.x + box.width * 0.9, box.y + box.height / 2], [box.x + 10, box.y + box.height / 2], { hold: 20 });
    assert.equal((await state()).place, here, 'nor does the picture in the panel');

    await open('water/graph');
    const graphAt = (await state()).place;
    box = await boxOf('#graph .scene');
    const ends = await on('#graph .scene').evaluate(toScreen, [[118, 80], [308, 80]]);
    await drag(ends[0], [ends[0][0] + (ends[1][0] - ends[0][0]) * 0.27, ends[0][1]]);
    assert.match(await on('#graph .says').innerText(), /stays constant at 0°C/);
    await shot('03-graph');
    await drag([ends[0][0] + 30, ends[0][1]], [ends[1][0] + 4, ends[1][1]]);
    assert.match(await on('#graph .says').innerText(), /stays constant at 100°C/);
    assert.equal((await state()).place, graphAt);

    await open('water/round-trip');
    const tripPlace = (await state()).place;
    await show('#trip .scene');
    const path = await on('#trip .done').evaluate(path => Array.from({ length: 41 }, (_, i) => { const p = path.getPointAtLength(path.getTotalLength() * i / 40); return [p.x, p.y]; }));
    const route = await on('#trip .scene').evaluate(toScreen, path);
    const scene = await on('#trip .scene').boundingBox();
    for (const [x, y] of route) assert.ok(x > scene.x + 4 && x < scene.x + scene.width - 4 && y > scene.y + 4 && y < scene.y + scene.height - 4, 'the whole path can be seen');
    await finger.down(...route[0]);
    const names = new Set();
    for (const spot of route) { await finger.move(...spot); await page.waitForTimeout(18); names.add(await on('#trip .name').innerText()); }
    await finger.up();
    if (names.size < 5) console.log('     ', JSON.stringify({ scene, first: route[0], last: route.at(-1), now: await on('#trip .scene').boundingBox() }));
    assert.deepEqual([...names], ['In the sea', 'Evaporation', 'Condensation', 'Rain', 'Back to the sea'], 'once round, in order');
    assert.equal((await state()).place, tripPlace);
    await shot('04-round-trip');
  });

  await step('the rest of the small apps answer', async () => {
    await open('water/containers');
    await on('#containers button:has-text("Water vapour")').click();
    await on('#containers button:has-text("Wide")').click();
    assert.match(await on('#containers .volume-now').innerText(), /450 cm³/);
    await open('water/changes');
    for (const [way, word] of [['+', 'Melting'], ['+', 'evaporation'], ['-', 'Condensation'], ['-', 'Freezing']]) { await on(`#changes [data-way="${way}"]`).click(); assert.match(await on('#changes .says').innerText(), new RegExp(word)); await page.waitForTimeout(480); }
    await open('water/mist');
    await on('#kettle button:has-text("B")').click();
    assert.match(await on('#kettle .answer').innerText(), /a gas/);
    await shot('05-kettle');
    await open('water/faster');
    await on('[data-factor="spread"]').click();
    await on('#towels .button.main').click();
    await page.waitForFunction(() => /fair test/.test(document.querySelector('.is-seen #towels .says')?.textContent || ''), null, { timeout: 7000 });
    await shot('06-towels');
    await open('water/explain');
    for (let i = 0; i < 3; i += 1) await on('#explain .button.main').click();
    assert.match(await on('#explain .parts').innerText(), /surrounding air[\s\S]*cooler outer surface[\s\S]*condenses/);
    await open('water/words');
    await on('[data-word="8"]').click();
    assert.match(await on('.meaning').innerText(), /The amount of water vapour in the air/);
  });

  await step('the video waits for play, plays inside the page, and stops when the page is turned', async () => {
    const before = filmAsked;
    await open('water/film');
    await page.waitForTimeout(300);
    assert.equal(filmAsked, before, 'nothing fetched yet');
    await on('#film .start').click();
    const canPlay = await page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.64001f"'));
    assert.equal(await on('#film video').evaluate(video => video.playsInline), true);
    if (canPlay) {
      await page.waitForFunction(() => document.querySelector('.is-seen #film video')?.currentTime > 0.3, null, { timeout: 15000 });
      assert.ok(filmAsked > before);
      await on('#moments button:has-text("Water boils")').click();
      await page.waitForFunction(() => document.querySelector('.is-seen #film video')?.currentTime > 68.9, null, { timeout: 15000 });
      await shot('07-video');
      await page.locator('#goOn').click(); await still();
      assert.equal(await page.evaluate(() => document.querySelector('#film video').paused), true);
    }
  });

  await step('every page fits, in every state of its app', async () => {
    const keys = await page.evaluate(() => { const { book, flip } = window.PolymathBook; return book.filter(page => flip.layout.mode === 'spread' || !page.spreadOnly).map(page => page.key); });
    const wrong = [];
    for (const key of keys) {
      await page.evaluate(key => { const { flip, book } = window.PolymathBook; flip.fade(0); const index = book.findIndex(page => page.key === key); flip.fade(flip.layout.mode === 'spread' ? Math.ceil(index / 2) : book.filter((page, i) => i < index && !page.spreadOnly).length, index); }, key);
      await page.waitForTimeout(40);
      const check = state => page.evaluate(([state, scrolls]) => {
        const found = [];
        for (const leaf of document.querySelectorAll('.flip-clip.is-seen .flip-leaf')) {
          const frame = leaf.getBoundingClientRect();
          const name = leaf.querySelector('h2')?.textContent || 'cover';
          const body = leaf.querySelector('.page-body');
          if (body && !scrolls && body.scrollHeight > body.clientHeight + 1) found.push(`${name} (${state}): ${body.scrollHeight - body.clientHeight}px too tall`);
          const play = leaf.querySelector('.play');
          if (play && !scrolls && play.scrollHeight > play.clientHeight + 1) found.push(`${name} (${state}): the panel is ${play.scrollHeight - play.clientHeight}px too tall`);
          const scene = leaf.querySelector('.play .scene, .trip .scene');
          if (scene && scene.getBoundingClientRect().height < 84) found.push(`${name} (${state}): the picture is only ${Math.round(scene.getBoundingClientRect().height)}px`);
          for (const node of leaf.querySelectorAll('button, a, input, p, h2, td, dd')) { const box = node.getBoundingClientRect(); if (box.width && (box.left < frame.left - 1 || box.right > frame.right + 1)) found.push(`${name} (${state}): ${node.tagName} sticks out`); }
          for (const button of leaf.querySelectorAll('.play button, .trip button, .explain button, .kettle button')) if (button.getBoundingClientRect().height < 43) found.push(`${name}: a button is too small`);
        }
        return found;
      }, [state, Boolean(screen.scrolls)]);
      wrong.push(...await check('as it opens'));
      const count = await page.locator('.flip-clip.is-seen :is(.choices button, .factor-rows button, [data-way], [data-spot], [data-word], .explain .button.main, #towels .button.main)').count();
      for (let i = 0; i < count; i += 1) {
        const button = page.locator('.flip-clip.is-seen :is(.choices button, .factor-rows button, [data-way], [data-spot], [data-word], .explain .button.main, #towels .button.main)').nth(i);
        if (await button.isEnabled()) { const label = await button.innerText(); await button.evaluate(node => node.click()); await page.waitForTimeout(12); wrong.push(...await check(`after ${label}`)); }
      }
      const sliders = await page.locator('.flip-clip.is-seen input[type="range"]').count();
      for (let i = 0; i < sliders; i += 1) for (const share of [0, 0.25, 0.5, 0.75, 1]) {
        await page.locator('.flip-clip.is-seen input[type="range"]').nth(i).evaluate((input, share) => { input.value = Number(input.min) + (input.max - input.min) * share; input.dispatchEvent(new Event('input')); }, share);
        wrong.push(...await check(`slider at ${share}`));
      }
    }
    await shot('08-back');
    assert.deepEqual([...new Set(wrong)], []);
  });

  await step('a picture that did not arrive is asked for again', async () => {
    const fresh = await browser.newContext({ viewport: { width: screen.width, height: screen.height } });        // with nothing kept from before
    const other = await fresh.newPage();
    let refused = 0;
    await other.route(/droplets\.jpg/, route => { if (refused < 2) { refused += 1; return route.abort(); } return route.continue(); });
    await other.goto(`${origin}/book/#p14`);
    await other.waitForFunction(() => { const image = document.querySelector('.is-seen img[src*="droplets"]'); return image?.naturalWidth > 0 && getComputedStyle(image).visibility === 'visible'; }, null, { timeout: 15000 });
    assert.equal(refused, 2);
    await fresh.close();
  });

  await step('no page, and no bar, scrolls the window', async () => {
    assert.deepEqual(await page.evaluate(() => [document.scrollingElement.scrollHeight <= innerHeight, document.scrollingElement.scrollWidth <= innerWidth, scrollX, scrollY]), [true, true, 0, 0]);
  });

  await step('it opens again at the page you were on, and keeps it when the screen is turned round', async () => {
    await open('water/condensation');
    await page.goto(`${origin}/book/`);
    await page.waitForFunction(() => window.PolymathBook);
    assert.equal((await state()).reading, 'water/condensation');
    await page.setViewportSize({ width: screen.height + 60, height: screen.width });
    await page.waitForTimeout(250);
    assert.equal((await state()).reading, 'water/condensation');
    assert.ok(await on('h2:has-text("Condensation")').isVisible());
    await page.setViewportSize({ width: screen.width, height: screen.height });
    await page.waitForTimeout(250);
    assert.equal((await state()).reading, 'water/condensation');
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), ['polymath_book_page'], 'nothing else is kept');
  });

  await step('the contents sheet lists every page and opens one', async () => {
    await page.locator('#openContents').click();
    assert.equal(await page.locator('#contentsSheet .contents-list button').count(), 21);
    await shot('09-contents');
    await page.locator('#contentsSheet button:has-text("Follow one drop")').click();
    await still();
    const { flipShows } = await page.evaluate(() => ({ flipShows: [...document.querySelectorAll('.is-seen h2')].map(node => node.textContent) }));
    assert.ok(flipShows.includes('Follow one drop'));
  });

  await step('the last page is the back cover, and the book stops there', async () => {
    await open('back');
    assert.equal(await page.locator('#goOn').isDisabled(), true);
    const before = await state();
    await drag([screen.width * 0.6, middle], [screen.width * 0.2, middle]);
    await still();
    assert.equal((await state()).place, before.place);
  });

  if (screen.name === 'iPhone' || screen.name === 'laptop') {
    await step('with less motion asked for, a drag still turns the page, without the curl', async () => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await open('water/heat');
      const before = await state();
      await drag([right - 20, 120], [right - W * 0.6, 120]);
      assert.equal((await state()).place, before.place + 1);
      await page.emulateMedia({ reducedMotion: 'no-preference' });
    });
    await step('on paper: one page of the book to a sheet', async () => {
      await page.evaluate(() => { window.print = () => { window.printed = [...document.querySelectorAll('.print-leaf')].map(leaf => leaf.querySelector('h2')?.textContent); }; });
      await page.locator('#openContents').click();
      await page.locator('#printBook').click();
      await page.waitForFunction(() => window.printed);
      assert.equal((await page.evaluate(() => window.printed)).length, 20);
      if (engine === 'chromium' && shots) { await page.pdf({ path: path.join(shots, 'print.pdf'), preferCSSPageSize: true }); }
    });
  }

  await step('nothing was asked of any other site', async () => assert.deepEqual(outside, []));
  await context.close();
}

/** How smooth is a turn? Counted on a slowed-down processor, to stand for an ordinary phone. */
async function smoothness(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 664 }, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.goto(`${origin}/book/#p4`);
  await page.waitForFunction(() => window.PolymathBook);
  await page.waitForTimeout(600);
  const session = await context.newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const work = await page.evaluate(async () => {
    const { flip } = window.PolymathBook;
    const spent = [];
    const draw = flip.draw.bind(flip);
    flip.draw = () => { const from = performance.now(); draw(); spent.push(performance.now() - from); };
    flip.next();
    await new Promise(done => { const wait = () => (flip.turn ? requestAnimationFrame(wait) : done()); requestAnimationFrame(wait); });
    return { frames: spent.length, slowest: Math.max(...spent), middle: spent.sort((a, b) => a - b)[Math.floor(spent.length / 2)] };
  });
  console.log(`     a turn on a processor four times slower: ${work.frames} frames, ${work.middle.toFixed(2)} ms of work in a frame, ${work.slowest.toFixed(2)} ms in the slowest`);
  assert.ok(work.middle < 4, 'a frame has 16 ms');
  await context.close();
}

const engines = (process.env.BROWSERS || 'chromium').split(',');
for (const engine of engines) {
  const browser = await playwright[engine].launch(process.env.CHROMIUM && engine === 'chromium' ? { executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] } : {});
  for (const screen of SCREENS) if (!only.length || only.includes(screen.name)) await run(engine, screen, browser);
  if (engine === 'chromium') { try { await smoothness(browser); console.log('ok   chromium: a turn leaves the phone time to breathe'); } catch (error) { failures += 1; console.log(`FAIL chromium: smoothness\n     ${error.message}`); } }
  await browser.close();
}
server.close();
console.log(failures ? `${failures} failed` : 'All passed');
process.exit(failures ? 1 : 0);
