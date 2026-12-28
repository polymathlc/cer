// Polymath Slides (/ppt): bullets and numbered lists in a REAL browser, the way a teacher
// uses them, on a laptop, an iPad (both ways up) and a phone.
//   • the space after the bullet moves the words while the slider moves, is exactly what the
//     number says, and is one step to undo; the caret stays in the sentence;
//   • Enter, Tab and Backspace keep or leave the list as they should;
//   • marks, own signs, pictures, colour, size, start number, and which lines change;
//   • two boxes at once, a table cell, undo and redo, saving and opening again;
//   • on a touch screen the slide stays in view and the buttons are big enough.
// Run: node tools/ppt-lists-browser.mjs       (BROWSERS=chromium,webkit PPT_SCREENSHOTS=dir)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const shots = process.env.PPT_SCREENSHOTS || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'ppt-lists-'));
const modulePath = process.env.PLAYWRIGHT_MODULE || process.env.PW;
const playwright = await import(modulePath ? pathToFileURL(modulePath).href : 'playwright');
const engines = (process.env.BROWSERS || 'chromium').split(',');
const types = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.html': 'text/html', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  const file = path.join(root, decodeURIComponent(url.pathname.endsWith('/') ? `${url.pathname}index.html` : url.pathname));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404).end(); return; }
  response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  response.end(fs.readFileSync(file));
});
await new Promise(resolve => server.listen(0, resolve));
const home = `http://localhost:${server.address().port}/ppt/`;
const SCREENS = [
  { name: 'laptop', width: 1440, height: 900 },
  { name: 'iPad', width: 1180, height: 820, touch: true },
  { name: 'iPad upright', width: 820, height: 1180, touch: true },
  { name: 'phone', width: 390, height: 844, touch: true },
];
let failures = 0;

async function run(engine, screen, browser) {
  const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height }, hasTouch: Boolean(screen.touch), acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => { if (!/due to access control checks/.test(error.message)) errors.push(error.message); });
  const step = async (name, action) => {
    const before = errors.length;
    try { await action(); assert.deepEqual(errors.slice(before), [], 'no errors on the page'); console.log(`ok   ${engine}, ${screen.name}: ${name}`); } catch (error) { failures += 1; console.log(`FAIL ${engine}, ${screen.name}: ${name}\n     ${String(error.stack).split('\n').slice(0, 14).join('\n     ')}`); if (shots) await page.screenshot({ path: path.join(shots, `lists-${engine}-${screen.name}-FAIL-${name.replace(/\W+/g, '-')}.png`.replace(/ /g, '-')) }).catch(() => {}); await picture(`FAIL-${name.replace(/\W+/g, '-').slice(0, 30)}`); }
  };
  const picture = async name => { if (process.env.PPT_PRINT && engine === 'webkit') console.log(`PICTURE ${screen.name.replace(/ /g, '-')}-${name} ${(await page.screenshot({ type: 'jpeg', quality: 55, scale: 'css' })).toString('base64')}`); };
  const shot = async name => { if (!shots) return; await page.screenshot({ path: path.join(shots, `lists-${engine}-${screen.name}-${name}.png`.replace(/ /g, '-')) }); await picture(name); };
  const run_ = id => page.evaluate(name => { window.polymathSlides.run(name); }, id);
  const settle = () => page.evaluate(() => new Promise(resolve => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
  await page.addInitScript(() => { window.showOpenFilePicker = undefined; window.showSaveFilePicker = undefined; });
  const open = async () => {
    await page.goto(home);
    await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
    await page.evaluate(async () => { const names = ['deck', 'text', 'lists', 'table']; const modules = await Promise.all(names.map(name => import(new URL(`./js/${name}.mjs`, location.href).href))); window.M = Object.assign({}, ...modules.map(item => ({ ...item }))); window.shapes = () => window.M.shapesIn(window.polymathSlides.deck.tree(window.polymathSlides.part)); });
  };
  // The list as the file has it and as the page draws it, sizes in slide pixels.
  const list = (index = -1) => page.evaluate(which => {
    const { editor } = window.polymathSlides;
    const shape = window.shapes().at(which);
    const target = { shape, cell: null, body: shape.child('p:txBody') };
    const drawn = [...editor.view.elementOf(shape).querySelectorAll('.para')];
    return editor.listLines(target).map((line, index) => {
      const block = drawn[index];
      const own = line.paragraph.child('a:pPr');
      const range = document.createRange();
      const text = block.querySelector('.run:not(.filler)');
      let lefts = [];
      if (text) { range.selectNodeContents(text); const rows = new Map(); for (const box of range.getClientRects()) { if (box.width < 1) continue; const row = Math.round(box.top); rows.set(row, Math.min(rows.get(row) ?? Infinity, box.left)); } lefts = [...rows.values()].map(left => (left - block.getBoundingClientRect().left) / editor.zoom); }
      return { label: block.dataset.bullet || '', level: line.level, kind: line.kind, text: window.M.paragraphText(line.paragraph), mark: window.M.measureMark(line), edge: line.edge / 9525, lefts, marL: own ? own.get('marL', '') : '', indent: own ? own.get('indent', '') : '', colour: getComputedStyle(block, '::before').color, size: parseFloat(getComputedStyle(block, '::before').fontSize) };
    });
  }, index);
  const undoSteps = () => page.evaluate(() => window.polymathSlides.deck.undoStack.length);
  const labels = async index => (await list(index)).map(line => line.label);
  // The clear space on the page between the mark and the first word, in centimetres.
  const space = line => (line.lefts[0] - line.edge - line.mark) / 96 * 2.54;
  const near = (value, wanted, by, message) => assert.ok(Math.abs(value - wanted) <= by, `${message}: ${value}, wanted ${wanted}`);
  const press = locator => (screen.touch ? locator.tap() : locator.click());
  const amount = name => page.getByRole('group', { name, exact: true });
  const sentence = 'Water is lost from the leaves of the plant, so it takes in more water through its roots until the soil is dry';

  await step('typing a) starts a lettered list', async () => {
    await open();
    await press(page.locator('.start-card', { hasText: 'Blank' }));
    await page.waitForFunction(() => window.polymathSlides.deck && window.polymathSlides.editor.view);
    await run_('newSlide');
    await page.evaluate(() => { const { editor } = window.polymathSlides; editor.select(window.shapes()); editor.remove(); });
    await page.waitForFunction(() => window.shapes().length === 0);
    // A box of a known width, with the caret in it.
    await page.evaluate(async () => { const { deck, part, editor } = window.polymathSlides; const commands = await import(new URL('./js/commands.mjs', location.href).href); const made = editor.change('Text box', () => commands.createTextBox(deck, part, { x: 700000, y: 700000, width: 6400000, height: 400000 }, { text: '' })); editor.select([made]); editor.text.begin(made, { where: 'end' }); });
    await page.keyboard.type(`a) ${sentence}`);
    await page.keyboard.press('Enter');
    await page.keyboard.type('Light');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Air');
    assert.deepEqual(await labels(), ['a)', 'b)', 'c)']);
    const [line] = await list();
    assert.ok(line.lefts.length > 1, 'the sentence is longer than a line');
    near(line.lefts[1], line.lefts[0], 0.6, 'the second line starts under the first');
  });

  if (!screen.touch) {
    await step('the arrow beside Numbering: the space follows the slider', async () => {
      await page.getByRole('button', { name: 'Numbering: choose' }).click();
      const window_ = page.locator('.popover.is-lists');
      await window_.waitFor();
      assert.equal(await window_.locator('.list-tile[aria-pressed=true]').getAttribute('data-mark'), 'alphaLcParenR');
      const steps = await undoSteps();
      const before = await list();
      const slider = page.getByRole('slider', { name: 'Space after the number, slider' });
      const box = await slider.boundingBox();
      await page.mouse.move(box.x + 8 + (box.width - 16) * (space(before[0]) / 3), box.y + box.height / 2);
      await page.mouse.down();
      const seen = [];
      for (const part of [0.3, 0.4, 0.5]) { await page.mouse.move(box.x + 8 + (box.width - 16) * part, box.y + box.height / 2, { steps: 4 }); await settle(); seen.push(space((await list())[0])); }
      assert.ok(seen[0] < seen[1] && seen[1] < seen[2] && seen[2] > 1.2, `the words move while the slider does: ${seen}`);
      await shot('1-window');
      await page.mouse.up();
      const after = await list();
      const shown = parseFloat(await amount('Space after the number').getByRole('textbox').inputValue());
      near(Math.min(...after.map(space)), shown, 0.03, 'the space on the slide, after the widest letter, is the number shown');
      for (const line of after) { near(line.lefts[0], after[0].lefts[0], 0.2, 'the sentences start in one line'); near(line.edge, before[0].edge, 0.2, 'the letter stays where it was'); }
      near(after[0].lefts[1], after[0].lefts[0], 0.6, 'the second line still starts under the first');
      assert.equal(await undoSteps(), steps + 1, 'one drag, one step to undo');
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => window.polymathSlides.editor.text.active), true);
      await page.keyboard.type(' too');
      assert.equal((await list())[2].text, 'Air too', 'the caret is where it was');
    });
    await step('Enter, Tab, Shift+Tab and Backspace', async () => {
      const [first] = await list();
      await page.keyboard.press('Enter');
      await page.keyboard.type('Oxygen');
      await page.keyboard.press('Home');
      await page.keyboard.press('Tab');
      let lines = await list();
      assert.deepEqual([lines[3].level, lines[3].label], [1, 'a)']);
      near(space(lines[3]), space(first), 0.05, 'a nested line keeps the space');
      assert.ok(lines[3].edge > first.edge + 30, 'and moves in');
      await page.keyboard.press('Shift+Tab');
      lines = await list();
      assert.deepEqual([lines[3].level, lines[3].label, lines[3].marL], [0, 'd)', lines[2].marL]);
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Not a point');
      lines = await list();
      assert.deepEqual([lines[4].kind, lines[4].label], ['none', ''], 'Enter on an empty point leaves the list');
      await page.keyboard.press('Enter');
      await page.keyboard.type('1. Again');
      await page.keyboard.press('Home');
      await page.keyboard.press('Backspace');
      lines = await list();
      assert.deepEqual([lines[5].kind, lines[5].text], ['none', 'Again'], 'Backspace at the start takes the number away');
    });
    await step('the panel: marks, own sign, size, colour, which lines', async () => {
      await page.keyboard.press('Control+Home');
      await run_('listPanel');
      const panel = page.locator('.list-pane');
      await panel.waitFor();
      assert.equal(await page.getByLabel('Which lines to change').inputValue(), 'list');
      await panel.getByRole('radio', { name: 'Bullets' }).click();
      assert.deepEqual(await labels(), ['•', '•', '•', '•', '', ''], 'the whole list, and nothing else');
      await panel.getByRole('button', { name: 'Tick', exact: true }).click();
      await panel.getByRole('radio', { name: 'None' }).click();
      assert.deepEqual(await labels(), ['', '', '', '', '', '']);
      await panel.getByRole('radio', { name: 'Bullets' }).click();
      assert.deepEqual(await labels(), ['•', '•', '•', '•', '', ''], 'None and back again finds the same lines');
      await page.getByLabel('Your own bullet').fill('♣');
      assert.deepEqual(await labels(), ['♣', '♣', '♣', '♣', '', '']);
      const plain = (await list())[0].size;
      await amount('Size').getByRole('textbox').fill('150');
      await page.keyboard.press('Enter');
      near((await list())[0].size, plain * 1.5, 0.1, 'half as large again');
      await page.getByLabel('Which lines to change').selectOption('lines');
      await page.getByRole('button', { name: 'Bullet colour' }).click();
      await page.getByRole('button', { name: 'Dark red' }).click();
      const lines = await list();
      assert.equal(lines[0].colour, 'rgb(192, 0, 0)');
      assert.notEqual(lines[1].colour, 'rgb(192, 0, 0)', 'only the chosen line');
      await amount('Bullet from the edge').getByRole('textbox').fill('15 mm');
      await page.keyboard.press('Enter');
      near((await list())[0].edge, 1.5 / 2.54 * 96, 0.3, '15 mm in');
      near((await list())[1].edge, 0, 0.3, 'the others stay');
      await shot('2-panel-bullets');
    });
    await step('numbers: a start, and going on from the list above', async () => {
      const panel = page.locator('.list-pane');
      await page.getByLabel('Which lines to change').selectOption('list');
      await panel.getByRole('radio', { name: 'Numbers' }).click();
      await panel.getByRole('button', { name: '(a)  (b)  (c)', exact: true }).click();
      await amount('Start at').getByRole('button', { name: 'Start at: more' }).click();
      assert.deepEqual(await labels(), ['(b)', '(c)', '(d)', '(e)', '', '']);
      assert.equal(await panel.locator('.list-shows').innerText(), '(b)');
      await page.evaluate(() => { const { text } = window.polymathSlides.editor; text.setRange({ p: 5, o: 0 }); window.polymathSlides.editor.notifySelection(); });
      await page.waitForFunction(() => document.querySelector('.list-kinds [aria-checked=true]').dataset.key === 'none');
      await panel.getByRole('radio', { name: 'Numbers' }).click();
      await panel.getByRole('button', { name: '(a)  (b)  (c)', exact: true }).click();
      await panel.getByRole('button', { name: 'Continue from the list above' }).click();
      assert.deepEqual((await labels()).slice(3), ['(e)', '', '(f)']);
      await shot('3-panel-numbers');
    });
    await step('a picture for a bullet', async () => {
      await page.locator('.list-pane').getByRole('radio', { name: 'Bullets' }).click();
      const chooser = page.waitForEvent('filechooser');
      await page.locator('.list-pane').getByRole('button', { name: 'Picture', exact: true }).click();
      await (await chooser).setFiles(path.join(root, 'ppt/assets/app-icons/icon-192.png'));
      await page.waitForFunction(() => document.querySelector('.stage .has-picture-bullet'));
      const line = (await list())[5];
      assert.equal(line.kind, 'picture');
      assert.ok(line.lefts[0] >= line.edge + line.mark, 'the words keep clear of the picture');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      assert.equal((await list())[5].kind, 'char');
    });
    await step('two boxes at once, undo and redo', async () => {
      await page.keyboard.press('Escape');
      await page.evaluate(() => { const { editor } = window.polymathSlides; editor.text.end(); editor.select([window.shapes()[0]]); editor.duplicate({ dx: 300000, dy: 2600000 }); editor.select(window.shapes()); });
      await settle();
      assert.equal(await page.getByLabel('Which lines to change').count(), 0, 'whole boxes: no choice of lines');
      const before = [await list(0), await list(1)];
      await amount('Space after the number').getByRole('textbox').fill('2');
      await page.keyboard.press('Enter');
      await settle();
      const after = [await list(0), await list(1)];
      for (const lines of after) for (const line of lines) if (line.kind === 'number') assert.ok(space(line) > 1.97, `${line.label}: ${space(line)}`);
      near(Math.min(...after[0].filter(line => line.kind === 'number' && line.level === 0).map(space)), 2, 0.03, 'the widest letter has exactly this much');
      await shot('4-two-boxes');
      await run_('undo');
      const read = async index => (await list(index)).map(line => [line.marL, line.indent]);
      assert.deepEqual([await read(0), await read(1)], before.map(lines => lines.map(line => [line.marL, line.indent])));
      await run_('redo');
      assert.deepEqual([await read(0), await read(1)], after.map(lines => lines.map(line => [line.marL, line.indent])));
    });
    await step('a list in a table cell', async () => {
      await run_('newSlide');
      await page.evaluate(() => window.polymathSlides.insertTable(2, 2));
      await page.keyboard.type('a) Roots');
      await settle();
      await amount('Space after the number').getByRole('button', { name: 'Space after the number: more' }).click();
      const cell = await page.evaluate(() => { const { text } = window.polymathSlides.editor; const properties = text.body.descendant('a:pPr'); return [text.active, window.M.bodyText(text.body), Boolean(properties.child('a:buAutoNum')), Number(properties.get('indent')) < 0]; });
      assert.deepEqual(cell, [true, 'Roots', true, true]);
      await page.evaluate(() => window.polymathSlides.editor.text.end());
      await page.evaluate(() => { const app = window.polymathSlides; app.chooseSlides([app.deck.slides[1].part], app.deck.slides[1].part); });
    });
    await step('saving, and opening the saved file', async () => {
      const before = [await list(0), await list(1)];
      const download = page.waitForEvent('download');
      await page.keyboard.press('Control+s');
      const saved = path.join(temporary, `${engine}.pptx`);
      await (await download).saveAs(saved);
      if (shots) fs.copyFileSync(saved, path.join(shots, `lists-${engine}.pptx`));
      await open();
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Open a PowerPoint file' }).click();
      await (await chooser).setFiles(saved);
      await page.waitForFunction(() => window.polymathSlides.deck && window.polymathSlides.deck.slides.length === 3);
      await page.evaluate(() => { const app = window.polymathSlides; app.chooseSlides([app.deck.slides[1].part], app.deck.slides[1].part); });
      await page.waitForFunction(() => window.shapes().length === 2);
      const plain = lines => lines.map(({ label, level, text, marL, indent, colour, size }) => ({ label, level, text, marL, indent, colour, size }));
      assert.deepEqual([plain(await list(0)), plain(await list(1))], before.map(plain));
    });
  } else {
    if (screen.name === 'phone') await step('on a phone the arrow opens the panel under the slide', async () => {
      await page.getByRole('button', { name: 'More tools' }).tap();
      await page.getByRole('button', { name: 'Numbering: choose' }).tap();
      await page.locator('.list-pane').waitFor();
      assert.equal(await page.locator('.popover').count(), 0);
    });
    else await step('the window under the arrow, with a finger', async () => {
      await settle();
      if (await page.getByRole('button', { name: 'Numbering: choose' }).count() === 0) await page.getByRole('button', { name: 'More tools' }).tap();
      await page.getByRole('button', { name: 'Numbering: choose' }).tap();
      const window_ = page.locator('.popover.is-lists');
      await window_.waitFor();
      const box = await window_.boundingBox();
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= screen.width && box.y + box.height <= screen.height + 1, `inside the screen: ${JSON.stringify(box)}`);
      const [before] = await list();
      await amount('Space after the number').getByRole('button', { name: 'Space after the number: more' }).tap();
      const [after] = await list();
      assert.ok(space(after) > space(before) && space(after) - space(before) <= 0.06, `${space(before)} to ${space(after)}`);
      await shot('1-window');
      await window_.getByRole('button', { name: 'All list settings' }).tap();
      await page.locator('.list-pane').waitFor();
      assert.equal(await page.locator('.popover').count(), 0);
    });
    await step('the panel leaves the slide in view, and its buttons are big enough', async () => {
      await settle();
      const [panel, slide] = await page.evaluate(() => [document.querySelector('.panel'), window.polymathSlides.editor.scale].map(node => { const box = node.getBoundingClientRect(); return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, wide: node.scrollWidth > node.clientWidth + 1 }; }));
      const covered = Math.max(0, Math.min(panel.right, slide.right) - Math.max(panel.left, slide.left)) * Math.max(0, Math.min(panel.bottom, slide.bottom) - Math.max(panel.top, slide.top));
      assert.equal(Math.round(covered), 0, `the panel covers the slide: ${JSON.stringify([panel, slide])}`);
      assert.equal(await page.evaluate(() => { const node = document.querySelector('.panel-content'); return node.scrollWidth <= node.clientWidth + 1; }), true, 'nothing runs off the side');
      const small = await page.evaluate(() => [...document.querySelectorAll('.list-pane button')].filter(node => node.offsetParent).map(node => [node.innerText || node.getAttribute('aria-label'), node.getBoundingClientRect().height]).filter(([, height]) => height < 34));
      assert.deepEqual(small, []);
      const [before] = await list();
      await amount('Space after the number').getByRole('button', { name: 'Space after the number: more' }).tap();
      await amount('Space after the number').getByRole('button', { name: 'Space after the number: more' }).tap();
      const [after] = await list();
      assert.ok(space(after) > space(before), `${space(before)} to ${space(after)}: ${JSON.stringify([before, after, await amount('Space after the number').getByRole('textbox').inputValue()])}`);
      await shot('2-panel');
      const size = amount('Size');
      await size.scrollIntoViewIfNeeded();
      await size.getByRole('button', { name: 'Size: more' }).tap();
      await shot('3-panel-lower');
      assert.ok((await list())[0].size > before.size);
      assert.equal(await page.evaluate(() => window.polymathSlides.editor.text.active), true);
    });
  }
  await context.close();
}

for (const engine of engines) {
  const browser = await playwright[engine].launch(engine === 'chromium' ? { executablePath: process.env.CHROMIUM || undefined, args: ['--no-sandbox'] } : {});
  for (const screen of SCREENS) await run(engine, screen, browser);
  await browser.close();
}
server.close();
fs.rmSync(temporary, { recursive: true, force: true });
if (failures) { console.error(`${failures} step${failures === 1 ? '' : 's'} failed`); process.exit(1); }
console.log('Bullets and numbered lists work with a mouse and with fingers.');
