// Polymath Slides (/ppt) in a REAL browser, used the way a person uses it:
//   start screen, typing (smart quotes, bullets, levels, Chinese), looks, shapes,
//   glued connectors, a table, a chart with its numbers, an equation, a picture, a diagram,
//   the Photo editor (marquee, fill, magic wand, brush, clone and history stamps, hover
//   helpers, hidden icons, the shortcut bar, own shortcuts, text, crop, back onto the slide),
//   transitions, animations line by line, undo and redo, saving, opening the saved
//   file again, PDF and picture export, the slide show, an old .ppt file, comments, a
//   password, wrong files, and (in Chromium) working with no connection.
// Run: node tools/ppt-browser.mjs            (BROWSERS=chromium,webkit PPT_SCREENSHOTS=dir)
// PLAYWRIGHT_MODULE / PW and CHROMIUM as for the other checks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const shots = process.env.PPT_SCREENSHOTS || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'ppt-'));
const modulePath = process.env.PLAYWRIGHT_MODULE || process.env.PW;
const playwright = await import(modulePath ? pathToFileURL(modulePath).href : 'playwright');
const engines = (process.env.BROWSERS || 'chromium').split(',');

const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.html': 'text/html', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  const file = path.join(root, decodeURIComponent(url.pathname.endsWith('/') ? `${url.pathname}index.html` : url.pathname));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404).end(); return; }
  response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  response.end(fs.readFileSync(file));
});
await new Promise(resolve => server.listen(0, resolve));
const home = `http://localhost:${server.address().port}/ppt/`;
const old = path.join(temporary, 'Old lesson.ppt');
fs.writeFileSync(old, gunzipSync(fs.readFileSync(path.join(root, 'tools/fixtures/ppt-old-format.ppt.gz'))));
const picture = path.join(root, 'ppt/assets/app-icons/icon-192.png');

async function run(engine) {
  const launch = engine === 'chromium' ? { executablePath: process.env.CHROMIUM || undefined, args: ['--no-sandbox'] } : {};
  const browser = await playwright[engine].launch(launch);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  // WebKit reports a download that was dropped because the page was left as an error.
  page.on('pageerror', error => { if (!/due to access control checks/.test(error.message)) errors.push(error.message); });
  let failed = 0;
  const step = async (name, action) => {
    const before = errors.length;
    try { await action(); assert.deepEqual(errors.slice(before), [], 'no errors on the page'); console.log(`ok   ${engine}: ${name}`); } catch (error) { failed += 1; console.log(`FAIL ${engine}: ${name}\n     ${String(error.message).split('\n').slice(0, 6).join('\n     ')}`); if (shots) await page.screenshot({ path: path.join(shots, `${engine}-FAIL-${name.replace(/\W+/g, '-')}.png`) }).catch(() => {}); }
  };
  const shot = name => (shots ? page.screenshot({ path: path.join(shots, `${engine}-${name}.png`) }) : null);
  const run_ = (id, ...given) => page.evaluate(([name, values]) => { window.polymathSlides.run(name, ...values); }, [id, given]);
  const mod = engine === 'webkit' ? 'Control' : 'Control';
  // Where a shape is on the screen, `fx` and `fy` of the way across it.
  const place = (index, fx = 0.5, fy = 0.5) => page.evaluate(([i, x, y]) => { const { editor } = window.polymathSlides; const frame = editor.view.frameOf(window.shapes()[i]); const point = frame.matrix.transformPoint({ x: frame.width * x, y: frame.height * y }); const box = editor.stage.getBoundingClientRect(); return [box.left + point.x * editor.zoom, box.top + point.y * editor.zoom]; }, [index, fx, fy]);
  const words = () => page.evaluate(() => window.shapes().map(shape => (shape.child('p:txBody') ? window.M.bodyText(shape.child('p:txBody')) : shape.name)));
  const helpers = () => page.evaluate(async () => { const modules = await Promise.all(['deck', 'text', 'table', 'chart', 'template', 'animation', 'transition', 'diagrams', 'comments'].map(name => import(new URL(`./js/${name}.mjs`, location.href).href))); window.M = Object.assign({}, ...modules.map(item => ({ ...item }))); window.shapes = () => window.M.shapesIn(window.polymathSlides.deck.tree(window.polymathSlides.part)); });
  const open = async () => { await page.goto(home); await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes'); await helpers(); };
  // Dialogs that pick files are the ordinary ones here, in every browser.
  await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; window.showOpenFilePicker = undefined; window.showSaveFilePicker = undefined; });
  const pickFile = async (action, file) => { const chooser = page.waitForEvent('filechooser'); await action(); await (await chooser).setFiles(file); };
  const saved = path.join(temporary, `${engine}.pptx`);

  await step('the start screen offers designs and starters', async () => {
    await open();
    assert.ok(await page.locator('.start-card').count() >= 12);
    await page.waitForFunction(() => document.querySelectorAll('.start-card .slide').length >= 11);
    await shot('1-start');
    await page.locator('.start-card', { hasText: 'Blank' }).click();
    await page.waitForFunction(() => window.polymathSlides.deck && window.polymathSlides.editor.view);
  });
  await step('typing in the title', async () => {
    await page.mouse.click(...await place(0));
    await page.keyboard.type('Why "plants" need light');
    await page.keyboard.press('Escape');
    assert.equal((await words())[0], 'Why “plants” need light');
  });
  await step('a new slide with bullets and levels', async () => {
    await run_('newSlide');
    await page.mouse.click(...await place(0));
    await page.keyboard.type('Leaves');
    await page.mouse.click(...await place(1, 0.4, 0.3));
    await page.keyboard.type('Make food');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.type('with chlorophyll');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.type('Take in carbon dioxide');
    assert.equal((await words())[1], 'Make food\nwith chlorophyll\nTake in carbon dioxide');
    const levels = await page.evaluate(() => [...window.shapes()[1].child('p:txBody').all('a:p')].map(node => Number(node.child('a:pPr') ? node.child('a:pPr').get('lvl', '0') : 0)));
    assert.deepEqual(levels, [0, 1, 0]);
    await page.keyboard.press('Shift+Home');
    await run_('bold');
    assert.equal(await page.evaluate(() => window.polymathSlides.editor.look().run.bold), true);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  });
  await step('Return lines the new line up with the one above, as in PowerPoint', async () => {
    await run_('newSlide');
    // An empty slide: take away the placeholders, then draw a text box.
    await page.keyboard.press(`${mod}+a`);
    await page.keyboard.press('Delete');
    await page.waitForFunction(() => window.shapes().length === 0);
    await run_('textBox');
    await page.mouse.click(...await page.evaluate(() => { const box = window.polymathSlides.editor.scale.getBoundingClientRect(); return [box.left + box.width * 0.3, box.top + box.height * 0.3]; }));
    const paragraphs = () => page.evaluate(() => [...window.polymathSlides.editor.single.child('p:txBody').all('a:p')].map(node => { const properties = node.child('a:pPr'); return [window.M.paragraphText(node), properties ? properties.get('algn', '') : '']; }));
    const lined = () => page.evaluate(() => [...document.querySelectorAll('.text-editing [contenteditable] > div, [contenteditable="true"] > div')].map(node => [node.textContent, getComputedStyle(node).textAlign]));
    // Centred words stay centred on the next line.
    await page.keyboard.type('Water cycle');
    await page.keyboard.press(`${mod}+e`);
    await page.keyboard.press('Enter');
    await page.keyboard.type('Rain');
    // A line pushed in with a tab: Return starts the next one just as far in.
    await page.keyboard.press('Enter');
    await page.keyboard.press(`${mod}+l`);
    await page.keyboard.press('Tab');
    await page.keyboard.type('x = 3 + 4');
    await page.keyboard.press('Enter');
    await page.keyboard.type('x = 7');
    // Return on a line that is only the indent takes the indent away.
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Done');
    assert.deepEqual(await paragraphs(), [['Water cycle', 'ctr'], ['Rain', 'ctr'], ['\tx = 3 + 4', 'l'], ['\tx = 7', 'l'], ['Done', 'l']]);
    const seen = await lined();
    if (seen.length) assert.deepEqual(seen.map(([, align]) => align), ['center', 'center', 'left', 'left', 'left'], 'the page shows the same');
    await shot('2b-return-lines-up');
    // The typing is one step to undo, as before; redo brings it all back the same.
    const done = await paragraphs();
    await run_('undo');
    assert.notDeepEqual(await paragraphs(), done);
    await run_('redo');
    assert.deepEqual(await paragraphs(), done);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // Leave the slides as the next steps expect them.
    await run_('deleteSlide');
    await page.waitForFunction(() => window.polymathSlides.slideIndex === 1);
  });
  await step('dragging over the slide shows the selection box and selects what it covers', async () => {
    const slide = await page.evaluate(() => { const box = window.polymathSlides.editor.scale.getBoundingClientRect(); return { left: box.left, top: box.top, right: box.right, bottom: box.bottom }; });
    await page.mouse.move(slide.left + 4, slide.top + 4);
    await page.mouse.down();
    await page.mouse.move((slide.left + slide.right) / 2, (slide.top + slide.bottom) / 2, { steps: 6 });
    await page.mouse.move(slide.right - 4, slide.bottom - 4, { steps: 6 });
    // While the button is still down: the box is there, as big as the drag, and can be seen.
    const seen = await page.evaluate(() => { const node = document.querySelector('.stage-overlay .marquee'); if (!node) return null; const box = node.getBoundingClientRect(); const look = getComputedStyle(node); return { width: box.width, height: box.height, border: look.borderTopWidth, display: look.display, visibility: look.visibility }; });
    assert.ok(seen, 'the selection box is on screen while dragging');
    assert.ok(seen.width > (slide.right - slide.left) * 0.9 && seen.height > (slide.bottom - slide.top) * 0.9, `the box follows the drag: ${JSON.stringify(seen)}`);
    assert.equal(seen.border, '1px');
    assert.notEqual(seen.display, 'none');
    assert.equal(seen.visibility, 'visible');
    await shot('2b-selection-box');
    await page.mouse.up();
    assert.equal(await page.locator('.stage-overlay .marquee').count(), 0, 'the box goes when the button is let go');
    assert.equal(await page.evaluate(() => window.polymathSlides.editor.selection.length), 2);
    await page.keyboard.press('Escape');
  });
  await step('shapes, and a connector that stays glued', async () => {
    const drag = async (tool, from, to) => {
      await page.evaluate(given => window.polymathSlides.editor.setTool(given), tool);
      const [left, top, zoom] = await page.evaluate(() => { const { editor } = window.polymathSlides; const box = editor.stage.getBoundingClientRect(); return [box.left, box.top, editor.zoom]; });
      await page.mouse.move(left + from[0] * zoom, top + from[1] * zoom);
      await page.mouse.down();
      await page.mouse.move(left + to[0] * zoom, top + to[1] * zoom, { steps: 6 });
      await page.mouse.up();
    };
    await run_('newSlide');
    await drag({ kind: 'shape', preset: 'ellipse' }, [200, 320], [400, 440]);
    await drag({ kind: 'shape', preset: 'roundRect' }, [800, 520], [1000, 640]);
    await drag({ kind: 'line', route: 'elbow', tail: 'triangle' }, [400, 380], [800, 580]);
    const glued = () => page.evaluate(() => { const line = window.shapes().at(-1); return ['a:stCxn', 'a:endCxn'].map(name => Boolean(line.descendant(name))); });
    assert.deepEqual(await glued(), [true, true]);
    const width = () => page.evaluate(() => window.polymathSlides.editor.view.frameOf(window.shapes().at(-1)).width);
    const before = await width();
    const count = await page.evaluate(() => window.shapes().length);
    const [x, y] = await place(count - 3);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 60, y - 40, { steps: 5 });
    await page.mouse.up();
    assert.ok(await width() > before + 30, 'the line follows its shape');
    await shot('2-shapes');
  });
  await step('a table: typing from cell to cell, new rows, merging', async () => {
    await run_('newSlide');
    await page.evaluate(() => window.polymathSlides.insertTable(3, 3));
    for (const word of ['Part', 'Job', 'Where']) { await page.keyboard.type(word); await page.keyboard.press('Tab'); }
    await run_('rowBelow');
    const grid = () => page.evaluate(() => { const table = new window.M.TableGrid(window.M.tableOf(window.polymathSlides.editor.table)); return [table.rowCount, table.columnCount, [0, 1, 2].map(column => window.M.bodyText(table.cell(0, column).child('a:txBody')))]; });
    assert.deepEqual(await grid(), [4, 3, ['Part', 'Job', 'Where']]);
    await page.evaluate(() => { const { editor } = window.polymathSlides; editor.selectCells(editor.table, { top: 2, left: 0, bottom: 3, right: 1 }); });
    await run_('mergeCells');
    assert.equal(await page.evaluate(() => window.M.tableOf(window.polymathSlides.editor.table).all('a:tr')[2].all('a:tc')[0].get('gridSpan')), '2');
    await shot('3-table');
  });
  await step('a chart with its own numbers', async () => {
    await run_('newSlide');
    await run_('insertChart');
    await page.locator('.dialog .btn.primary').click();
    await page.locator('.dialog .data-grid input').nth(5).fill('9.5');
    await page.keyboard.press('ArrowDown');
    assert.deepEqual(await page.evaluate(() => [document.activeElement.dataset.r, document.activeElement.dataset.c]), ['2', '1'], 'the arrow keys move through the numbers');
    await page.locator('.dialog .btn.primary').click();
    await page.waitForFunction(() => window.polymathSlides.editor.single && window.polymathSlides.editor.kindOf(window.polymathSlides.editor.single) === 'chart');
    assert.ok(await page.evaluate(() => JSON.stringify(new window.M.ChartModel(window.polymathSlides.chartPart, window.polymathSlides.editor.view.context).table).includes('9.5')));
    await shot('4-chart');
  });
  await step('an equation', async () => {
    await run_('newSlide');
    await run_('equation');
    await page.locator('.dialog textarea').fill('E = mc^2');
    await page.locator('.dialog .btn.primary').click();
    await page.waitForFunction(() => window.shapes().some(shape => shape.descendant('m:oMath')));
    assert.ok(await page.locator('.stage math').count() >= 1);
  });
  await step('a picture', async () => {
    await run_('newSlide');
    await pickFile(() => run_('insertPicture'), picture);
    await page.waitForFunction(() => window.polymathSlides.editor.single && window.polymathSlides.editor.kindOf(window.polymathSlides.editor.single) === 'picture');
  });
  // The Photo editor: Photoshop-style tools on a picture of the slide, then back onto it.
  const photo = {
    at: (x, y) => page.evaluate(([fx, fy]) => { const e = window.polymathPhotoEditor; const b = e.ui.screen.getBoundingClientRect(); return [b.left + e.view.x + fx * e.width * e.view.zoom, b.top + e.view.y + fy * e.height * e.view.zoom]; }, [x, y]),
    pixel: (x, y) => page.evaluate(([fx, fy]) => { const e = window.polymathPhotoEditor; return [...e.renderFlat(true).getContext('2d').getImageData(Math.floor(fx * e.width), Math.floor(fy * e.height), 1, 1).data]; }, [x, y]),
    state: name => page.evaluate(key => { const e = window.polymathPhotoEditor; return { tool: e.opts.tool, selected: Boolean(e.selection), layers: e.layers.length, width: e.width, history: e.states.map(state => state.label) }[key]; }, name),
    async drag(from, to, keys = []) { for (const key of keys) await page.keyboard.down(key); await page.mouse.move(...await photo.at(...from)); await page.mouse.down(); await page.mouse.move(...await photo.at(...to), { steps: 10 }); await page.mouse.up(); for (const key of keys) await page.keyboard.up(key); },
    async click(x, y, keys = []) { for (const key of keys) await page.keyboard.down(key); await page.mouse.click(...await photo.at(x, y)); for (const key of keys) await page.keyboard.up(key); },
  };
  const close = (a, b, by = 35) => a.slice(0, 3).every((value, index) => Math.abs(value - b[index]) <= by);
  await step('the Photo editor: marquee, fill, magic wand, brush, clone stamp, history stamp, undo', async () => {
    await page.getByRole('tab', { name: 'Picture' }).click();
    await page.getByRole('button', { name: 'Photo editor' }).click();
    await page.locator('.photo-editor').waitFor();
    await page.waitForFunction(() => window.polymathPhotoEditor && window.polymathPhotoEditor.view.zoom > 0.5);
    const orange = await photo.pixel(0.12, 0.6);
    await page.keyboard.press('m');                                   // tools answer to their shortcuts
    assert.equal(await photo.state('tool'), 'marquee');
    await photo.drag([0.04, 0.04], [0.24, 0.24]);
    assert.ok(await photo.state('selected'));
    await page.keyboard.press('g');
    await page.locator('.pe-chip[aria-label="Use #ff0000"]').click();
    await photo.click(0.12, 0.12);
    assert.deepEqual((await photo.pixel(0.12, 0.12)).slice(0, 3), [255, 0, 0], 'filled inside the selection');
    assert.ok(!close(await photo.pixel(0.4, 0.12), [255, 0, 0]), 'nothing outside it');
    await page.keyboard.press(`${mod}+d`);
    assert.ok(!(await photo.state('selected')));
    await page.keyboard.press('w');
    await photo.click(0.74, 0.6);                                    // the white board
    assert.ok(await photo.state('selected'), 'the wand selected the board');
    await shot('5b-photo-wand');
    await page.keyboard.press(`${mod}+d`);
    await page.locator('.pe-chip[aria-label="Use #0070c0"]').click();
    await page.keyboard.press('b');
    await photo.drag([0.3, 0.88], [0.68, 0.88]);
    assert.ok(close(await photo.pixel(0.49, 0.88), [0, 112, 192]), 'painted blue');
    await page.keyboard.press('s');
    await photo.click(0.74, 0.5, ['Alt']);                           // the clone source
    await photo.drag([0.1, 0.6], [0.13, 0.6]);
    assert.ok(close(await photo.pixel(0.115, 0.6), await photo.pixel(0.755, 0.5), 45), 'cloned');
    await page.keyboard.press('y');
    await page.keyboard.press(']'); await page.keyboard.press(']');
    await photo.drag([0.4, 0.88], [0.58, 0.88]);
    assert.ok(close(await photo.pixel(0.49, 0.88), orange, 30), 'the history stamp painted the picture back');
    await page.keyboard.press(`${mod}+z`);
    assert.ok(close(await photo.pixel(0.49, 0.88), [0, 112, 192]), 'undo');
    await page.keyboard.press(`${mod}+Shift+z`);
    assert.ok(close(await photo.pixel(0.49, 0.88), orange, 30), 'redo');
    assert.deepEqual((await photo.state('history')).slice(-3), ['Brush', 'Clone stamp', 'History stamp']);
    await shot('5c-photo-painted');
  });
  await step('the Photo editor: hover helpers, hiding icons, the shortcut bar, own and suggested shortcuts', async () => {
    await page.mouse.move(2, 2);
    await page.locator('.pe-tools [data-item=wand]').hover();
    const tip = page.locator('.pe-tip');
    await tip.waitFor({ state: 'visible' });
    assert.match(await tip.innerText(), /Magic wand[\s\S]*W[\s\S]*similar colour/);
    await shot('5d-photo-helper');
    await page.locator('.pe-tools [data-item=lasso]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Hide from the toolbox' }).click();
    assert.equal(await page.locator('.pe-tools [data-item=lasso]').count(), 0);
    await page.locator('.pe-tools [data-item=clone]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Add to shortcut bar' }).click();
    assert.equal(await page.locator('.pe-shortcuts [data-item=clone]').count(), 1);
    await page.locator('.pe-tools [data-item=wand]').dragTo(page.locator('.pe-shortcuts .pe-add'));
    assert.equal(await page.locator('.pe-shortcuts [data-item=wand]').count(), 1, 'dragged onto the bar');
    await page.locator('.pe-head').getByRole('button', { name: 'Customise tools and shortcuts…' }).click();
    await page.locator('.pe-custom-row[data-item=newLayer] .pe-key').click();
    await page.keyboard.press('Alt+n');
    await page.locator('.pe-custom-row[data-item=trim] .pe-custom-keys .btn').first().click();
    assert.doesNotMatch(await page.locator('.pe-custom-row[data-item=trim] .pe-key').innerText(), /Add shortcut/);
    await shot('5e-photo-customise');
    await page.locator('.dialog-actions .primary').click();
    const layers = await photo.state('layers');
    await page.locator('.pe-screen').focus();
    await page.keyboard.press('Alt+n');
    assert.equal(await photo.state('layers'), layers + 1, 'my own shortcut works');
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('polymath-slides.photo-editor')));
    assert.ok(kept.hidden.includes('lasso') && kept.bar.includes('clone') && kept.bar.includes('wand') && kept.keys.newLayer === 'alt+n');
  });
  await step('the Photo editor: text, crop, hue, then back onto the slide as one undo step', async () => {
    await page.keyboard.press('t');
    await photo.click(0.3, 0.08);
    await page.keyboard.type('Leaf');
    await page.keyboard.press('Enter');
    assert.ok(await page.evaluate(() => window.polymathPhotoEditor.layers.some(layer => layer.name === 'Text: Leaf')));
    await page.keyboard.press('c');
    await photo.drag([0, 0], [0.8, 0.8]);
    await page.keyboard.press('Enter');
    const width = await photo.state('width');
    const cropped = await page.evaluate(() => Math.round(0.8 * window.polymathPhotoEditor.states[0].width));
    assert.ok(Math.abs(width - cropped) <= 1, `cropped to ${width}`);
    await page.keyboard.press(`${mod}+u`);
    await page.locator('.dialog input[type=range]').first().fill('60');
    await page.locator('.dialog-actions .primary').click();
    const picture = () => page.evaluate(() => { const app = window.polymathSlides; return app.editor.view.context.readPictureFill(app.editor.single.child('p:blipFill'), app.part).image.bytes.length; });
    const before = await picture();
    await page.getByRole('button', { name: 'Save to slide' }).click();
    await page.locator('.photo-editor').waitFor({ state: 'detached' });
    assert.notEqual(await picture(), before, 'the slide shows the edited picture');
    await shot('5f-photo-on-slide');
    await run_('undo');
    assert.equal(await picture(), before, 'one undo puts the old picture back');
    await run_('redo');
  });
  await step('the Photo editor: painting a new picture onto the slide', async () => {
    const count = () => page.evaluate(() => window.shapes().filter(shape => shape.name === 'p:pic').length);
    const before = await count();
    await run_('newPicture');
    await page.getByRole('button', { name: 'Start painting' }).click();
    await page.locator('.photo-editor').waitFor();
    await page.keyboard.press('b');
    await photo.drag([0.2, 0.3], [0.7, 0.6]);
    await page.getByRole('button', { name: 'Save to slide' }).click();
    await page.locator('.photo-editor').waitFor({ state: 'detached' });
    // The picture is read and placed after the editor has gone: wait for it.
    await page.waitForFunction(wanted => window.shapes().filter(shape => shape.name === 'p:pic').length === wanted, before + 1);
  });
  await step('a diagram: points typed, words changed on the slide, another layout', async () => {
    await run_('newSlide');
    await run_('insertDiagram');
    const box = page.locator('.is-diagram textarea');
    await box.waitFor();
    // Typing takes the place of the example; Tab puts a point under the one above.
    for (const [words_, keys] of [['Evaporation', ['Enter', 'Tab']], ['Needs heat', ['Enter', 'Shift+Tab']], ['Condensation', []]]) { await page.keyboard.type(words_); for (const key of keys) await page.keyboard.press(key); }
    assert.equal(await box.inputValue(), 'Evaporation\n\tNeeds heat\nCondensation');
    await page.getByRole('radio', { name: 'Columns' }).click();
    await page.getByRole('radio', { name: 'Many colours' }).click();
    await shot('5-diagram-window');
    await page.locator('.dialog-actions .primary').click();
    await page.waitForFunction(() => window.polymathSlides.diagram);
    const [x, y] = await page.evaluate(() => { const { editor } = window.polymathSlides; const shape = window.M.shapesIn(editor.single).find(item => window.M.shapeName(item) === 'Item 2'); const frame = editor.view.frameOf(shape); const point = frame.matrix.transformPoint({ x: frame.width / 2, y: frame.height / 2 }); const stage = editor.stage.getBoundingClientRect(); return [stage.left + point.x * editor.zoom, stage.top + point.y * editor.zoom]; });
    await page.mouse.dblclick(x, y);
    await page.keyboard.press(`${mod}+a`);
    await page.keyboard.type('Cooling');
    await page.keyboard.press('Escape');
    await run_('editDiagram');
    assert.equal(await box.inputValue(), 'Evaporation\n\tNeeds heat\nCooling', 'words typed on the slide are in the points');
    await page.getByRole('radio', { name: 'Steps' }).click();
    await page.locator('.dialog-actions .primary').click();
    await page.waitForFunction(() => { const { diagram } = window.polymathSlides; return diagram && window.M.readDiagram(diagram).kind === 'steps'; });
    assert.equal(await page.evaluate(() => window.M.shapesIn(window.polymathSlides.diagram).filter(shape => shape.name === 'p:cxnSp').length), 1);
    await shot('5-diagram');
  });
  await step('a transition, and an animation line by line', async () => {
    await page.evaluate(() => { const app = window.polymathSlides; app.setTransition({ type: 'push' }, { all: true, preview: false }); app.chooseSlides([app.deck.slides[1].part], app.deck.slides[1].part); app.editor.select([window.shapes()[1]]); app.byParagraph = true; app.animate(window.M.effectById('fade-in')); });
    assert.equal(await page.evaluate(() => window.M.readEffects(window.polymathSlides.part.root).length), 3);
  });
  await step('undo everything, redo everything', async () => {
    const [undone, whole] = await page.evaluate(() => { const { deck } = window.polymathSlides; const count = deck.slides.length; let steps = 0; while (deck.canUndo) { deck.undo(); steps += 1; } const left = deck.slides.length; while (deck.canRedo) deck.redo(); return [[steps > 10, left], [deck.slides.length, count]]; });
    assert.deepEqual(undone, [true, 1]);
    assert.equal(whole[0], whole[1]);
  });
  await step('saving, and opening the saved file', async () => {
    const download = page.waitForEvent('download');
    await page.keyboard.press(`${mod}+s`);
    await (await download).saveAs(saved);
    assert.equal(fs.readFileSync(saved).subarray(0, 2).toString(), 'PK');
    assert.equal(await page.evaluate(() => window.polymathSlides.deck.dirty), false);
    await open();
    await pickFile(() => page.getByRole('button', { name: 'Open a PowerPoint file' }).click(), saved);
    await page.waitForFunction(() => window.polymathSlides.deck && window.polymathSlides.deck.slides.length === 8);
    assert.equal((await words())[0], 'Why “plants” need light');
    await shot('5-reopened');
  });
  await step('a PDF, and pictures', async () => {
    await run_('export');
    const pdf = page.waitForEvent('download', { timeout: 60000 });
    await page.locator('.dialog .btn.primary').click();
    const file = path.join(temporary, `${engine}.pdf`);
    await (await pdf).saveAs(file);
    const text = fs.readFileSync(file).toString('latin1');
    assert.match(text, /^%PDF-1\./);
    assert.equal((text.match(/\/Type\s*\/Page\b/g) || []).length, 8);
  });
  await step('the slide show', async () => {
    await run_('present');
    await page.waitForTimeout(1500);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1400);
    await shot('6-show');
    for (let click = 0; click < 4; click += 1) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(700); }
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.polymathSlides.slideIndex === 2);
  });
  await step('an old .ppt file', async () => {
    await pickFile(() => run_('open'), old);
    await page.waitForFunction(() => window.polymathSlides.file.name === 'Old lesson');
    assert.equal(await page.evaluate(() => window.polymathSlides.deck.slides.length), 7);
    assert.equal((await words())[0], 'Topic of the lesson');
    await shot('7-old-file');
  });
  await step('comments: written, answered, moved, deleted and brought back', async () => {
    await page.keyboard.press(`${mod}+Alt+m`);
    await page.getByLabel('Your name').fill('Zhi Kai');
    await page.getByRole('textbox', { name: 'New comment' }).fill('Please add a picture.');
    await page.getByRole('button', { name: 'Post', exact: true }).click();
    await page.locator('.thread').getByRole('button', { name: 'Reply' }).click();
    await page.keyboard.type('Done');
    await page.keyboard.press(`${mod}+Enter`);
    await page.waitForFunction(() => document.querySelectorAll('.thread .remark').length === 2);
    assert.equal(await page.locator('.statusbar .count').innerText(), '1');
    // The name is remembered, and a comment about an object sits at that object.
    await page.evaluate(() => { const { editor } = window.polymathSlides; editor.select([window.shapes()[0]]); });
    await run_('newComment');
    assert.equal(await page.getByLabel('Your name').count(), 0);
    await page.keyboard.type('Shorter title?');
    await page.keyboard.press(`${mod}+Enter`);
    await page.waitForFunction(() => document.querySelectorAll('.comment-mark').length === 2);
    await shot('8-comments');
    const read = () => page.evaluate(() => window.M.commentsOf(window.polymathSlides.deck, window.polymathSlides.part).map(thread => [thread.text, Math.round(thread.x / 9525), Math.round(thread.y / 9525), thread.replies.length]));
    const [[, x, y]] = await read();
    const box = await page.locator('.comment-mark').first().boundingBox();
    const zoom = await page.evaluate(() => window.polymathSlides.editor.zoom);
    await page.mouse.move(box.x + 13, box.y + 13);
    await page.mouse.down();
    await page.mouse.move(box.x + 13 + 200 * zoom, box.y + 13 + 100 * zoom, { steps: 5 });
    await page.mouse.up();
    const [moved] = await read();
    assert.ok(Math.abs(moved[1] - x - 200) < 3 && Math.abs(moved[2] - y - 100) < 3, `moved to ${moved}`);
    await page.locator('.thread').nth(1).getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.thread').length === 1);
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.thread').length === 2);
    // Another slide says where the comments are, and leads there.
    await page.evaluate(() => { const app = window.polymathSlides; app.chooseSlides([app.deck.slides[3].part], app.deck.slides[3].part); });
    await page.getByRole('button', { name: 'Go to the 2 on other slides' }).click();
    assert.equal(await page.evaluate(() => window.polymathSlides.slideIndex), 0);
  });
  await step('a password: locked, refused, opened', async () => {
    await run_('password');
    await page.getByLabel('New password').first().fill('Open sesame 5');
    await page.getByLabel('The same password again').fill('Open sesame 5');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.polymathSlides.file.lock);
    const download = page.waitForEvent('download');
    await page.keyboard.press(`${mod}+s`);
    const locked = path.join(temporary, engine, 'Old lesson.pptx');
    await (await download).saveAs(locked);
    assert.equal(fs.readFileSync(locked).subarray(0, 4).toString('hex'), 'd0cf11e0');
    await open();
    await pickFile(() => page.getByRole('button', { name: 'Open a PowerPoint file' }).click(), locked);
    await page.locator('.dialog', { hasText: 'This file is locked' }).waitFor();
    await page.keyboard.type('open sesame');
    await page.keyboard.press('Enter');
    await page.locator('.dialog', { hasText: 'That password is not right' }).waitFor();
    await page.keyboard.type('Open sesame 5');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.polymathSlides.deck && window.polymathSlides.file.name === 'Old lesson');
    assert.equal((await words())[0], 'Topic of the lesson');
    assert.equal(await page.locator('.statusbar .count').innerText(), '2');
  });
  if (engine === 'chromium') await step('a film that starts by itself', async () => {
    await run_('newSlide');
    await pickFile(() => run_('insertVideo'), path.join(root, 'tools/fixtures/lesson-20s.webm'));
    await page.waitForFunction(() => window.polymathSlides.editor.single && window.polymathSlides.editor.kindOf(window.polymathSlides.editor.single) === 'media');
    await page.getByRole('tab', { name: 'Video' }).click();
    await page.getByRole('button', { name: 'How it plays' }).click();
    await page.getByText('Start by itself').click();
    await page.waitForFunction(() => window.M.readEffects(window.polymathSlides.part.root).some(effect => effect.presetClass === 'mediacall' && effect.trigger === 'after'));
    await run_('presentHere');
    await page.waitForFunction(() => { const film = document.querySelector('.show-stage video'); return film && !film.paused && film.currentTime > 0.3; });
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.polymathSlides.deck.settle());
  });
  await step('a file that is not slides', async () => {
    const wrong = path.join(temporary, 'letter.pptx');
    fs.writeFileSync(wrong, 'Dear all');
    await pickFile(() => run_('open'), wrong);
    await page.locator('.dialog', { hasText: 'could not be opened' }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => window.polymathSlides.file.name), 'Old lesson');
  });
  if (engine === 'chromium') await step('no connection', async () => {
    await page.goto(`${home}?offline`);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.waitForFunction(async () => { const [name] = await caches.keys(); return name && (await (await caches.open(name)).keys()).length > 60; });
    await context.setOffline(true);
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
    await context.setOffline(false);
  });
  await browser.close();
  return failed;
}

let failures = 0;
for (const engine of engines) failures += await run(engine);
server.close();
fs.rmSync(temporary, { recursive: true, force: true });
if (failures) { console.error(`${failures} step${failures === 1 ? '' : 's'} failed`); process.exit(1); }
console.log('Polymath Slides works from the start screen to the slide show.');
