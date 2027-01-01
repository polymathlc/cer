// Division drills (/division) in a REAL browser, used the way a child uses them,
// on phones (upright and on the side), an iPad (both ways up) and a laptop.
//   • strawberries are dragged onto plates with a finger, and the page never scrolls;
//   • tapping, the helper, undo, a full plate, an unequal share;
//   • 5 x ? = 30, then ? x 5 = 30, then 6 x ? = 30, right and wrong, to the stars at the end;
//   • every button stays on the screen and is big enough for a small finger;
//   • nothing is asked of any other site, and only the choices are kept on the device;
//   • the printed sheet is two A4 pages.
// Run: node tools/division-browser.mjs        (BROWSERS=chromium,webkit DIVISION_SCREENSHOTS=dir)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const shots = process.env.DIVISION_SCREENSHOTS || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const modulePath = process.env.PLAYWRIGHT_MODULE || process.env.PW;
const playwright = await import(modulePath ? pathToFileURL(modulePath).href : 'playwright');
const types = { '.html': 'text/html', '.png': 'image/png', '.js': 'text/javascript' };
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  const file = path.join(root, decodeURIComponent(url.pathname.endsWith('/') ? `${url.pathname}index.html` : url.pathname));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404).end(); return; }
  response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  response.end(fs.readFileSync(file));
});
await new Promise(resolve => server.listen(0, resolve));
const origin = `http://localhost:${server.address().port}`;

// Heights are what is left once the browser's own bars are taken off.
const SCREENS = [
  { name: 'small-iPhone', width: 375, height: 553, touch: true },
  { name: 'iPhone', width: 390, height: 664, touch: true },
  { name: 'Android-phone', width: 412, height: 780, touch: true },
  { name: 'phone-on-its-side', width: 750, height: 340, touch: true },
  { name: 'iPad-upright', width: 820, height: 1106, touch: true },
  { name: 'iPad-on-its-side', width: 1180, height: 746, touch: true },
  { name: 'laptop', width: 1366, height: 660 },
];
const only = (process.env.SCREENS || '').split(',').filter(Boolean);
const family = (first, second) => ({ key: `${Math.min(first, second)}x${Math.max(first, second)}`, first, second, total: first * second });
let failures = 0;

async function run(engine, screen, browser) {
  const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height }, hasTouch: Boolean(screen.touch), deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  const outside = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (!request.url().startsWith(origin) && !request.url().startsWith('data:')) outside.push(request.url()); });
  const shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, `${engine}-${screen.name}-${name}.png`) }); };
  const step = async (name, action) => {
    const before = errors.length;
    try { await action(); assert.deepEqual(errors.slice(before), [], 'no errors on the page'); console.log(`ok   ${engine}, ${screen.name}: ${name}`); } catch (error) {
      failures += 1;
      console.log(`FAIL ${engine}, ${screen.name}: ${name}\n     ${String(error.stack).split('\n').slice(0, 12).join('\n     ')}`);
      await shot(`FAIL-${name.replace(/\W+/g, '-')}`).catch(() => {});
    }
  };
  const press = locator => (screen.touch ? locator.tap() : locator.click());
  const say = () => page.locator('#message-text').textContent();
  const counts = () => page.evaluate(() => window.DivisionApp.play.board.counts);
  const still = () => page.waitForTimeout(340);
  const type = async number => { for (const digit of String(number)) await press(page.locator(`[data-digit="${digit}"]`)); };
  const next = async () => { await page.waitForTimeout(500); await press(page.locator('#check')); };
  const start = (...families) => page.evaluate(list => window.DivisionApp.startRound(list), families);

  // Real fingers in Chromium (so scrolling would really happen); a mouse elsewhere.
  const fingers = screen.touch && engine === 'chromium' ? await context.newCDPSession(page) : null;
  const touch = (kind, points) => fingers.send('Input.dispatchTouchEvent', { type: kind, touchPoints: points.map(([x, y]) => ({ x: Math.round(x), y: Math.round(y) })) });
  async function drag(from, to, { hold = null } = {}) {
    const path_ = Array.from({ length: 9 }, (_, index) => [from[0] + (to[0] - from[0]) * (index + 1) / 9, from[1] + (to[1] - from[1]) * (index + 1) / 9]);
    if (fingers) {
      await touch('touchStart', [from]);
      for (const point of path_) await touch('touchMove', [point]);
      if (hold) await hold();
      await touch('touchEnd', []);
    } else {
      await page.mouse.move(...from);
      await page.mouse.down();
      for (const point of path_) await page.mouse.move(...point);
      if (hold) await hold();
      await page.mouse.up();
    }
    await still();
  }
  // Where an object stands, and the middle of a group, on the page.
  const spotOf = object => page.evaluate(which => { const mat = document.getElementById('mat').getBoundingClientRect(); const spot = window.DivisionApp.spots[which]; return [mat.left + 1 + spot.x, mat.top + 1 + spot.y]; }, object);
  const groupAt = index => page.evaluate(which => { const box = document.querySelectorAll('.group')[which].getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2]; }, index);
  const firstInTray = () => page.evaluate(() => window.DivisionApp.play.board.trayObjects()[0]);
  const tapAt = async ([x, y]) => { if (fingers) { await touch('touchStart', [[x, y]]); await touch('touchEnd', []); } else await page.mouse.click(x, y); await still(); };

  // Every control on the screen, nothing cut off, nothing scrolls, nothing on top of anything else.
  async function fits(where) {
    const report = await page.evaluate(() => {
      const shown = node => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';
      const box = node => { const at = node.getBoundingClientRect(); return { name: node.id || node.className || node.tagName, left: at.left, top: at.top, right: at.right, bottom: at.bottom, width: at.width, height: at.height }; };
      const main = [...document.querySelectorAll('main')].find(shown);
      return {
        scrollX: document.documentElement.scrollWidth - document.documentElement.clientWidth, scrollY: window.scrollY,
        width: window.innerWidth, height: window.innerHeight,
        buttons: [...main.querySelectorAll('button:not(.group)')].filter(shown).map(box),
        blocks: ['equation', 'message', 'mat', 'tools', 'pad'].map(id => document.getElementById(id)).filter(shown).map(box),
        cut: [...main.querySelectorAll('button:not(.group), p, small, h1, h2')].filter(shown).filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.id || node.textContent),
      };
    });
    assert.ok(report.scrollX <= 0, `${where}: nothing sideways`);
    assert.deepEqual(report.cut, [], `${where}: no words are cut off`);
    for (const button of report.buttons) {
      assert.ok(button.left >= -0.5 && button.right <= report.width + 0.5, `${where}: ${button.name} is not off the side`);
      assert.ok(button.height >= 43.5 && button.width >= 43.5, `${where}: ${button.name} is big enough (${Math.round(button.width)} x ${Math.round(button.height)})`);
      if (await page.evaluate(() => window.DivisionApp.screen === 'play')) assert.ok(button.top >= 0 && button.bottom <= report.height + 0.5, `${where}: ${button.name} is on the screen`);
    }
    report.blocks.forEach((one, index) => report.blocks.slice(index + 1).forEach(other => assert.ok(one.right <= other.left + 1 || other.right <= one.left + 1 || one.bottom <= other.top + 1 || other.bottom <= one.top + 1, `${where}: ${one.name} and ${other.name} do not overlap`)));
  }

  await step('home: choose, and everything fits', async () => {
    await page.goto(`${origin}/division/`);
    await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
    await page.waitForFunction(() => document.getElementById('logo').naturalWidth > 0);
    await shot('01-home');
    assert.ok(await page.evaluate(() => new Set([...document.querySelectorAll('.chain span')].map(node => Math.round(node.getBoundingClientRect().top))).size === 1), 'the three sums stand in one line');
    await fits('home');
    await press(page.getByRole('radio', { name: 'Primary 3' }));
    assert.deepEqual(await page.locator('#tables [aria-pressed=true]').allTextContents(), ['6', '7', '8', '9']);
    await press(page.getByRole('radio', { name: 'Primary 2' }));
    await press(page.getByRole('radio', { name: 'Strawberries' }));
    await press(page.getByRole('radio', { name: '3', exact: true }));
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
    assert.equal(await page.getByRole('radio', { name: 'Strawberries' }).getAttribute('aria-checked'), 'true', 'the choices are still there');
    const kept = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
    assert.deepEqual(Object.keys(kept), ['polymath_division_choices']);
    assert.deepEqual(Object.keys(JSON.parse(kept.polymath_division_choices)).sort(), ['level', 'pictures', 'sets', 'sound', 'tables', 'thing']);
    await press(page.locator('#start'));
    await page.waitForFunction(() => window.DivisionApp.screen === 'play');
    assert.equal(await page.evaluate(() => window.DivisionApp.play.round.length), 3);
    await press(page.locator('#close'));
    await press(page.locator('#leave'));
    assert.equal(await page.evaluate(() => window.DivisionApp.screen), 'home');
  });

  await step('5 x ? = 30: strawberries are dragged onto plates, and the page stays still', async () => {
    await start(family(5, 6), family(3, 3));
    await still();
    assert.equal((await page.locator('#equation').innerText()).replace(/\s+/g, ' ').trim(), '5 plates × on each = 30 strawberries');
    assert.equal(await say(), 'Share 30 strawberries equally. Use 5 plates.');
    await fits('5 x ? = 30');
    await shot('02-share-start');
    const object = await firstInTray();
    await drag(await spotOf(object), await groupAt(2), { hold: async () => { await shot('03-dragging'); assert.equal(await page.locator('.group.is-over').count(), 1, 'the plate under it lights up'); } });
    assert.deepEqual(await counts(), [0, 0, 1, 0, 0]);
    assert.deepEqual(await page.evaluate(() => [window.scrollX, window.scrollY, document.getElementById('play').getBoundingClientRect().top]), [0, 0, 0]);
    // From one plate to another, then back to the tray.
    await drag(await spotOf(object), await groupAt(4));
    assert.deepEqual(await counts(), [0, 0, 0, 0, 1]);
    const tray = await page.locator('.tray').boundingBox();
    await drag(await spotOf(object), [tray.x + tray.width / 2, tray.y + Math.min(tray.height - 4, tray.height / 2 + 20)]);
    assert.deepEqual(await counts(), [0, 0, 0, 0, 0]);
    // Dropped on nothing, it goes back.
    const box = await page.locator('#pad').boundingBox();
    await drag(await spotOf(object), [box.x + box.width / 2, box.y + box.height / 2]);
    assert.deepEqual(await counts(), [0, 0, 0, 0, 0]);
  });

  await step('tapping shares in turn; undo; an unequal share is noticed and put right', async () => {
    for (let time = 0; time < 3; time += 1) await tapAt(await spotOf(await firstInTray()));
    assert.deepEqual(await counts(), [1, 1, 1, 0, 0]);
    await tapAt(await groupAt(4));
    assert.deepEqual(await counts(), [1, 1, 1, 0, 1]);
    await press(page.locator('#undo'));
    assert.deepEqual(await counts(), [1, 1, 1, 0, 0]);
    await press(page.locator('#again'));
    assert.deepEqual(await counts(), [0, 0, 0, 0, 0]);
    while (await page.evaluate(() => window.DivisionApp.play.board.left) > 5) await press(page.locator('#helper'));
    await shot('04-half-shared');
    while (await page.evaluate(() => window.DivisionApp.play.board.left) > 0) await tapAt(await groupAt(0));
    assert.match(await say(), /^Not equal yet/);
    await shot('05-not-equal');
    for (let time = 0; time < 30 && await page.evaluate(() => window.DivisionApp.play.board.status) !== 'complete'; time += 1) {
      const now = await counts();
      const most = now.indexOf(Math.max(...now));
      const least = now.indexOf(Math.min(...now));
      const which = await page.evaluate(group => window.DivisionApp.play.board.groups[group].at(-1), most);
      await drag(await spotOf(which), await groupAt(least));
    }
    assert.deepEqual(await counts(), [6, 6, 6, 6, 6]);
    assert.equal(await say(), 'All shared! How many on each plate?');
    await fits('all shared');
    await shot('06-shared');
  });

  await step('a wrong answer, then the right one', async () => {
    await type(7);
    await press(page.locator('#check'));
    assert.match(await say(), /^Not yet/);
    await shot('07-wrong');
    await type(6);
    await press(page.locator('#check'));
    assert.equal(await say(), 'Yes! 5 plates of 6 make 30.');
    assert.ok(await page.locator('#undo').isDisabled() && await page.locator('#again').isDisabled(), 'an answered picture stays as it is');
    await still();
    await fits('answered');
    await shot('08-right');
    await next();
  });

  await step('? x 5 = 30: plates of 5, a full plate takes no more, and the next one appears', async () => {
    await still();
    assert.equal((await page.locator('#equation').innerText()).replace(/\s+/g, ' ').trim(), 'plates × 5 on each = 30 strawberries');
    assert.equal(await say(), 'Put 5 strawberries on each plate.');
    assert.equal(await page.locator('.group:not(.is-waiting)').count(), 1);
    await shot('09-group-start');
    for (let time = 0; time < 5; time += 1) await drag(await spotOf(await firstInTray()), await groupAt(0));
    assert.equal(await page.locator('.group:not(.is-waiting)').count(), 2);
    await drag(await spotOf(await firstInTray()), await groupAt(0));
    assert.equal(await say(), 'That plate is full.');
    assert.equal((await counts())[0], 5);
    for (let time = 0; time < 3; time += 1) await press(page.locator('#helper'));
    await still();
    await shot('10-groups-of-5');
    for (let time = 0; time < 2; time += 1) await press(page.locator('#helper'));
    assert.equal(await say(), 'All used up! How many plates?');
    await still();
    await shot('11-groups-done');
    await type(6);
    await press(page.locator('#check'));
    assert.equal(await say(), 'Yes! 6 plates of 5 make 30.');
    await next();
  });

  await step('6 x ? = 30: two wrong answers show how, a third gives the answer', async () => {
    assert.equal((await page.locator('#equation').innerText()).replace(/\s+/g, ' ').trim(), '6 plates × on each = 30 strawberries');
    for (const answer of [9, 8]) { await type(answer); await press(page.locator('#check')); }
    assert.equal(await say(), 'Not yet. Watch this.');
    await page.waitForFunction(() => window.DivisionApp.play.board.status === 'complete');
    await page.waitForFunction(() => /^All shared/.test(document.getElementById('message-text').textContent));
    await type(4);
    await press(page.locator('#check'));
    assert.equal(await say(), 'It is 5. 6 plates of 5 make 30.');
    await next();
  });

  await step('the family, a number with itself, and the stars', async () => {
    assert.deepEqual(await page.locator('#facts p').allTextContents(), ['5 × 6 = 30', '6 × 5 = 30', '30 ÷ 5 = 6', '30 ÷ 6 = 5']);
    await still();
    await fits('family');
    await shot('12-family');
    await press(page.locator('#family-next'));
    for (const answer of [3, 3]) { await type(answer); await press(page.locator('#check')); await next(); }
    assert.deepEqual(await page.locator('#facts p').allTextContents(), ['3 × 3 = 9', '9 ÷ 3 = 3']);
    await press(page.locator('#family-next'));
    assert.equal(await page.locator('#finish-title').textContent(), 'You did 5 sums!');
    assert.equal(await page.locator('#finish-words').textContent(), '3 right the first time.');
    assert.deepEqual(await page.locator('#tricky-list li').allTextContents(), ['5 × 6 = 30']);
    await fits('the end');
    await shot('13-stars');
    await press(page.locator('#practise'));
    assert.equal(await page.evaluate(() => window.DivisionApp.play.round.length), 1);
  });

  await step('the biggest sums still fit, with other things', async () => {
    for (const [thing, ...pair] of [['button', 10, 10], ['bead', 9, 8], ['ladybird', 2, 10], ['fish', 4, 8], ['cookie', 3, 7], ['star', 5, 4], ['flower', 4, 6], ['apple', 6, 3]]) {
      await page.evaluate(([list, id]) => window.DivisionApp.startRound(list, id), [[family(...pair)], thing]);
      for (let time = 0; time < 2; time += 1) await press(page.locator('#helper'));
      await still();
      await fits(pair.join(' x '));
      await shot(`14-${thing}-${pair.join('x')}`);
    }
  });

  await step('numbers first: the picture waits until it is wanted', async () => {
    await press(page.locator('#close'));
    await press(page.locator('#leave'));
    await press(page.getByRole('radio', { name: 'Only if stuck' }));
    await press(page.getByRole('radio', { name: 'Mix' }));
    await start(family(4, 7));
    assert.equal(await page.locator('#mat').isVisible(), false);
    await still();
    await fits('numbers first');
    await shot('15-numbers-first');
    await type(3);
    await press(page.locator('#check'));
    assert.equal(await page.locator('#mat').isVisible(), true, 'a wrong answer brings the picture');
    await type(7);
    await press(page.locator('#check'));
    await next();
    await press(page.locator('#show-me'));
    assert.equal(await page.locator('#mat').isVisible(), true);
  });

  if (!screen.touch) {
    await step('a keyboard alone is enough', async () => {
      await page.evaluate(() => document.activeElement.blur());
      await start(family(2, 4));
      await page.locator('#show-me').focus();
      await page.keyboard.press('Enter');
      await page.locator('.group').first().focus();
      await page.keyboard.press('Enter');
      assert.deepEqual(await counts(), [1, 0]);
      await page.evaluate(() => document.activeElement.blur());
      await page.keyboard.type('4');
      await page.keyboard.press('Enter');
      assert.match(await say(), /^Yes!/);
      await next();
      assert.equal(await page.evaluate(() => window.DivisionApp.play.stepIndex), 1);
    });
    if (engine === 'chromium') {
      await step('the sheet prints on two A4 pages', async () => {
        await page.evaluate(() => { window.print = () => {}; });
        await press(page.locator('#close'));
        await press(page.locator('#leave'));
        await page.evaluate(() => { document.getElementById('print').click(); });
        await page.emulateMedia({ media: 'print' });
        assert.equal(await page.locator('.sheet-set').count(), 24);
        const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
        assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length, 2);
        if (shots) fs.writeFileSync(path.join(shots, 'printed-sheet.pdf'), pdf);
        await page.setViewportSize({ width: 794, height: 1123 });
        if (shots) await page.screenshot({ path: path.join(shots, 'printed-sheet.png'), fullPage: true });
      });
    }
  }
  await step('nothing was asked of any other site', async () => { assert.deepEqual(outside, []); });
  await context.close();
}

for (const engine of (process.env.BROWSERS || 'chromium').split(',')) {
  const browser = await playwright[engine].launch();
  await Promise.all(SCREENS.filter(screen => !only.length || only.includes(screen.name)).map(screen => run(engine, screen, browser)));
  await browser.close();
}
server.close();
console.log(failures ? `\n${failures} failed` : '\nAll good.');
process.exit(failures ? 1 : 0);
