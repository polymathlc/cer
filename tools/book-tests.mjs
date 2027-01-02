// The interactive book (/book): the rules of the turning page, the binding, and the science in the water chapter.
// Run: node --test tools/book-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { layoutFor, foldAt, landing, edgeForFinger, goesOver, pagesAt, placeOf } from '../book/flip.js';
import * as apps from '../book/topics/water/apps.js';
import { water } from '../book/topics/water/water.js';
import { TOPICS } from '../book/topics.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const W = 400;
const H = 600;
const near = (a, b, by = 0.01) => Math.abs(a - b) <= by;

/* ---------- The paper ---------- */

test('one page on a phone and an upright iPad, two on an iPad on its side and a laptop', () => {
  for (const [w, h] of [[375, 501], [390, 612], [412, 728], [820, 1054], [750, 288]]) assert.equal(layoutFor(w, h).mode, 'single', `${w}x${h}`);
  for (const [w, h] of [[1180, 694], [1024, 640], [1366, 608], [1920, 900]]) {
    const layout = layoutFor(w, h);
    assert.equal(layout.mode, 'spread', `${w}x${h}`);
    assert.ok(layout.pageWidth * 2 <= w - 100, 'both pages fit across');
    assert.ok(layout.pageHeight <= h, 'and down');
  }
  assert.equal(layoutFor(750, 288).scrolls, true, 'a phone on its side scrolls down the page');
  assert.equal(layoutFor(390, 612).scrolls, false);
});

test('a sheet lies flat at both ends, whatever the finger was doing', () => {
  for (const tilt of [-0.6, -0.2, 0, 0.3, 0.6]) {
    const start = foldAt(W, H, W, tilt);
    assert.ok(near(start.angle, 0) && near(start.fold, W) && near(start.progress, 0));
    const end = foldAt(W, H, -W, tilt);
    assert.ok(near(end.angle, 0) && near(end.fold, 0) && near(end.progress, 1));
    assert.ok(near(end.flapX, -W) && near(end.flapY, 0), 'the back lies exactly on the left-hand side');
  }
});

test('the fold never crosses the spine, so the paper never tears', () => {
  for (let edge = -W; edge <= W; edge += 10) for (const tilt of [-0.6, -0.3, 0.3, 0.6]) {
    const f = foldAt(W, H, edge, tilt);
    for (const y of [0, H]) assert.ok(f.fold - Math.tan(f.angle) * (y - f.middle) >= -0.01, `edge ${edge}, tilt ${tilt}`);
    for (const y of [0, H]) { const p = landing(W, H, edge, tilt, 0, y); assert.ok(near(p.x, 0) && near(p.y, y), 'the spine stays sewn in'); }
  }
});

test('the back of the sheet is drawn where the folded paper lands', () => {
  for (const edge of [300, 120, 0, -200]) for (const tilt of [-0.4, 0, 0.4]) {
    const f = foldAt(W, H, edge, tilt);
    // A point of the back page, (x, y) from its own top-left corner, is the point (W - x, y) of the sheet.
    for (const [x, y] of [[0, 0], [0, H], [20, 300]]) {
      const drawn = { x: f.flapX + x * Math.cos(f.flapAngle) - y * Math.sin(f.flapAngle), y: f.flapY + x * Math.sin(f.flapAngle) + y * Math.cos(f.flapAngle) };
      const cos = Math.cos(f.angle); const sin = Math.sin(f.angle);
      const past = (W - x) * cos + y * sin - (f.fold * cos + f.middle * sin);
      assert.ok(near(drawn.x, W - x - 2 * past * cos, 0.05) && near(drawn.y, y - 2 * past * sin, 0.05), `edge ${edge}, tilt ${tilt}, point ${x},${y}`);
    }
  }
});

test('the paper follows the finger and never runs backwards', () => {
  for (const mode of ['single', 'spread']) {
    let before = W;
    for (let x = W * 0.95; x >= 0; x -= 4) {
      const edge = edgeForFinger({ mode, pageWidth: W, from: W, fingerX: x, moved: x - W * 0.95 });
      assert.ok(edge <= before + 0.01, `${mode}: on at ${x}`);
      before = edge;
    }
    before = -W;
    for (let x = W * 0.1; x <= W; x += 4) {
      const edge = edgeForFinger({ mode, pageWidth: W, from: -W, fingerX: x, moved: x - W * 0.1 });
      assert.ok(edge >= before - 0.01, `${mode}: back at ${x}`);
      before = edge;
    }
  }
  assert.ok(near(edgeForFinger({ mode: 'spread', pageWidth: W, from: W, fingerX: 100, moved: -250 }), 100), 'on a spread the edge is right under the finger');
});

test('let go: a flick turns the page, a change of mind does not', () => {
  assert.equal(goesOver({ forward: true, progress: 0.1, speed: -0.8 }), true, 'a quick flick');
  assert.equal(goesOver({ forward: true, progress: 0.1, speed: 0 }), false, 'hardly moved');
  assert.equal(goesOver({ forward: true, progress: 0.6, speed: 0 }), true, 'most of the way');
  assert.equal(goesOver({ forward: true, progress: 0.7, speed: 0.6 }), false, 'pushed back');
  assert.equal(goesOver({ forward: false, progress: 0.9, speed: 0.8 }), true, 'a flick backwards');
  assert.equal(goesOver({ forward: false, progress: 0.9, speed: 0 }), false);
});

test('every page can be reached in both ways of reading, and the place is kept when the screen turns', () => {
  const pages = [{ hard: true }, { spreadOnly: true }, {}, {}, {}, {}, { spreadOnly: true }, { spreadOnly: true }, { hard: true }, {}].slice(0, 9);
  pages.push({ hard: true });
  for (const mode of ['single', 'spread']) {
    const { last } = pagesAt(pages, mode, 0);
    const seen = new Set();
    for (let place = 0; place <= last; place += 1) { const { left, right } = pagesAt(pages, mode, place); [left, right].forEach(index => { if (index !== null && index < pages.length) seen.add(index); }); }
    pages.forEach((page, index) => { if (mode === 'spread' || !page.spreadOnly) assert.ok(seen.has(index), `${mode}: page ${index}`); });
    pages.forEach((page, index) => { if (page.spreadOnly) return; const { left, right } = pagesAt(pages, mode, placeOf(pages, mode, index)); assert.ok([left, right].includes(index), `${mode}: finds ${index}`); });
  }
});

/* ---------- The binding ---------- */

test('every topic has an even number of pages, each with its own name', () => {
  for (const topic of TOPICS) {
    assert.equal(topic.pages.length % 2, 0, `${topic.id} must end on a right-hand page`);
    assert.equal(new Set(topic.pages.map(page => page.id)).size, topic.pages.length);
    for (const page of topic.pages) { assert.ok(page.title, `${page.id} has a name`); assert.ok(['notes', 'app', 'video'].includes(page.kind)); }
  }
});

test('the whole book carries one version', () => {
  const version = /VERSION = '([^']+)'/.exec(read('book/reader.js'))[1];
  const files = ['book/index.html', 'book/reader.js', 'book/topics.js', 'book/film.js', ...TOPICS.map(topic => `book/topics/${topic.id}/${topic.id}.js`)];
  for (const file of files) for (const [, found] of read(file).matchAll(/\?v=([\d.]+)/g)) assert.equal(found, version, file);
  for (const file of files.slice(1)) for (const [, from] of read(file).matchAll(/^import .* from '([^']+)'/gm)) assert.match(from, /\?v=/, `${file} imports ${from} with a version`);
});

test('the turning page knows nothing about the topic', () => {
  assert.doesNotMatch(read('book/flip.js'), /water|steam|import /i);
});

test('the book asks nobody who they are and sends nothing', () => {
  for (const file of ['book/index.html', 'book/reader.js', 'book/flip.js', 'book/film.js', 'book/topics/water/water.js', 'book/topics/water/apps.js']) {
    assert.doesNotMatch(read(file), /firebase|XMLHttpRequest|sendBeacon|gtag|analytics/i, file);
  }
  assert.match(read('book/index.html'), /<meta name="robots" content="noindex">/);
});

test('the film is a web copy: small, 720p, with its index at the front', () => {
  const file = path.join(root, 'book/topics/water/media/water-and-its-three-states.mp4');
  const data = fs.readFileSync(file);
  assert.ok(data.length < 20e6, 'under 20 MB');
  const head = data.subarray(0, 400000);
  assert.ok(head.includes('moov'), 'starts before the whole file has arrived');
});

test('pictures on the pages are there and light enough for a phone', () => {
  for (const [, name] of read('book/topics/water/water.js').matchAll(/media\('([^']+\.jpg)'\)/g)) assert.ok(fs.statSync(path.join(root, 'book/topics/water/media', name)).size < 200000, name);
});

/* ---------- The words ---------- */

const words = water.pages.map(page => page.html).join(' ') + read('book/topics/water/apps.js');

test('the chapter keeps to the words he chose for his video', () => {
  assert.match(words, /[Ss]team, or water vapour/);
  assert.match(words, /<b>Definite<\/b>/);
  assert.match(words, /<b>Indefinite\.<\/b>/);
  assert.match(words, /stays constant/);
  assert.doesNotMatch(words, /fixed (shape|volume)|no fixed|take heat away|takes? away heat|add heat|give heat/i);
  assert.doesNotMatch(words, /ChatGPT|Gemini/);
});

test('nothing is lifted from the published textbook in this repo', () => {
  const strip = html => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ');
  const textbook = strip(read('interactive-textbook/water-states/index.html'));
  const runs = new Set();
  for (let i = 0; i + 9 <= textbook.length; i += 1) runs.add(textbook.slice(i, i + 9).join(' '));
  const own = strip(water.pages.map(page => page.html).join(' '));
  const shared = [];
  for (let i = 0; i + 9 <= own.length; i += 1) { const run = own.slice(i, i + 9).join(' '); if (runs.has(run)) shared.push(run); }
  assert.deepEqual(shared, [], 'no nine words in a row');
});

/* ---------- The science ---------- */

test('the jar: ice below 0, both at 0, water between, steam from 100', () => {
  assert.equal(apps.temperatureAt(0), -20);
  assert.equal(apps.temperatureAt(25), 0, 'there is room to stop at 0');
  assert.equal(apps.temperatureAt(75), 100, 'and at 100');
  assert.equal(apps.temperatureAt(100), 120);
  for (let i = 1; i <= 100; i += 1) assert.ok(apps.temperatureAt(i) >= apps.temperatureAt(i - 1));
  assert.deepEqual([-5, 0, 50, 100, 110].map(t => apps.stateAt(t).name), ['Solid', 'Solid and liquid', 'Liquid', 'Liquid and gas', 'Gas']);
});

test('the heating graph is flat at 0 and at 100 and never falls', () => {
  assert.equal(apps.heatingAt(0).temperature, -20);
  for (const share of [0.15, 0.25, 0.38]) assert.equal(apps.heatingAt(share).temperature, 0);
  for (const share of [0.67, 0.8, 1]) assert.equal(apps.heatingAt(share).temperature, 100);
  for (let i = 1; i <= 100; i += 1) assert.ok(apps.heatingAt(i / 100).temperature >= apps.heatingAt((i - 1) / 100).temperature - 1e-9);
});

test('the same water is drawn the same size in every container', () => {
  assert.ok(near((170 - apps.waterTop('tall')) * 66, 4200, 1));
  assert.ok(near((170 - apps.waterTop('wide')) * 210, 4200, 1));
  const r = 60; const d = (apps.waterTop('round') - 111) / r;
  assert.ok(near(r * r * (Math.acos(d) - d * Math.sqrt(1 - d * d)), 4200, 1));
});

test('towels: one change is a fair test, more than one is not', () => {
  assert.equal(apps.dryingSpeed([]), 1);
  for (const factor of apps.FACTORS) { assert.ok(apps.dryingSpeed([factor.id]) > 1); assert.match(apps.towelVerdict([factor.id]), /fair test/); }
  assert.match(apps.towelVerdict(['hot', 'wind']), /which change did it\?/);
  assert.match(apps.towelVerdict([]), /same time/);
});

test('the glass: droplets outside when cold, inside when hot, none between', () => {
  assert.deepEqual([apps.dropletsAt(5).outside > 0, apps.dropletsAt(5).inside], [true, 0]);
  assert.deepEqual([apps.dropletsAt(75).outside, apps.dropletsAt(75).inside > 0], [0, true]);
  assert.deepEqual(apps.dropletsAt(30), { outside: 0, inside: 0 });
  assert.match(apps.dropletWords(5), /surrounding air/);
  assert.match(apps.dropletWords(75), /hot drink/);
});

test('one drop goes sea, evaporation, condensation, rain, sea', () => {
  assert.deepEqual([0, 0.2, 0.5, 0.64, 0.85, 1].map(share => apps.tripAt(share).name), ['In the sea', 'Evaporation', 'Condensation', 'Rain', 'Back to the sea', 'In the sea']);
});

test('the whole path of the drop is in the picture, whatever its shape', () => {
  for (const [width, height] of [[381, 282], [403, 400], [620, 240], [440, 240], [764, 540], [300, 345]]) {
    const [x, y, wide, tall] = apps.tripView(width, height);
    assert.ok(near(wide / tall, width / height), 'the same shape as its frame');
    assert.ok(x <= 142 && x + wide >= 958 && y <= 76 && y + tall >= 506, `${width}x${height}: ${[x, y, wide, tall].map(Math.round)}`);
  }
});
