// Division drills (/division): the rules, without a browser.
//   • the chain is 5 x ? = 30, then ? x 5 = 30, then 6 x ? = 30, and every sum is true;
//   • the picture always matches the sum: groups first, how many in each second;
//   • sharing, making groups, the helper, undo and "not equal yet";
//   • every sum of every table fits on a small phone, a phone on its side, an iPad and a laptop,
//     with nothing on top of anything else.
// Run: node --test tools/division-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const html = readFileSync(new URL('../division/index.html', import.meta.url), 'utf8');
const script = id => html.match(new RegExp(`<script id="${id}">([\\s\\S]*?)</script>`))[1];
const Core = (() => { const home = {}; new Function('window', script('division-core'))(home); return home.DivisionCore; })();
const { Board, TRAY } = Core;

const seeded = seed => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const family = (first, second) => ({ key: `${Math.min(first, second)}x${Math.max(first, second)}`, first, second, total: first * second });
const allFamilies = Core.familiesFor(Core.TABLES);
const allSteps = allFamilies.flatMap(one => [one, family(one.second, one.first)]).flatMap(Core.stepsFor);

test('5, 6 and 30 are asked the way Zhi Kai wrote them', () => {
  assert.deepEqual(Core.stepsFor(family(5, 6)).map(step => Core.sumText(step)), ['5 × ___ = 30', '___ × 5 = 30', '6 × ___ = 30']);
  assert.deepEqual(Core.stepsFor(family(5, 6)).map(step => step.answer), [6, 6, 5]);
});

test('every sum is true, and the picture is the same sum', () => {
  for (const step of allSteps) {
    assert.equal(step.groups * step.each, step.total);
    const [left, right] = Core.sumText(step, String(step.answer)).split(' = ');
    const [groups, each] = left.split(' × ').map(Number);
    assert.equal(groups * each, Number(right));
    assert.deepEqual([groups, each], [step.groups, step.each], 'first number = groups, second = in each group');
  }
});

test('a number with itself has two sums, not the same one twice', () => {
  assert.deepEqual(Core.stepsFor(family(5, 5)).map(step => Core.sumText(step)), ['5 × ___ = 25', '___ × 5 = 25']);
});

test('the levels follow the 2021 syllabus', () => {
  assert.deepEqual(Core.levelById('p1').tables, [2, 3, 4, 5, 10]);
  assert.equal(Core.levelById('p1').most, 40);
  assert.equal(Core.levelById('p1').divisionSign, false);
  assert.deepEqual(Core.levelById('p2').tables, [2, 3, 4, 5, 10]);
  assert.deepEqual(Core.levelById('p3').tables, [6, 7, 8, 9]);
});

test('a round has no family twice, gives every table a turn and starts small', () => {
  for (let seed = 1; seed < 60; seed += 1) {
    const round = Core.makeRound([2, 3, 4, 5, 10], 5, { random: seeded(seed) });
    assert.equal(round.length, 5);
    assert.equal(new Set(round.map(one => one.key)).size, 5);
    assert.deepEqual(round.map(one => one.first).sort((a, b) => a - b), [2, 3, 4, 5, 10]);
    round.forEach((one, index) => assert.ok(index === 0 || one.total >= round[index - 1].total));
    for (const one of Core.makeRound([2, 3, 4, 5, 10], 10, { random: seeded(seed), most: 40 })) assert.ok(one.total <= 40);
  }
  assert.equal(Core.makeRound([7], 10).length, 9, 'one table has nine families, and the round stops there');
  assert.equal(Core.makeRound([10], 10, { most: 40 }).length, 3);
});

test('tapping shares one at a time, always equally', () => {
  const [step] = Core.stepsFor(family(5, 6));
  const board = new Board(step);
  assert.equal(board.shown, 5, 'five plates from the start');
  for (let turn = 1; turn <= 30; turn += 1) {
    assert.ok(board.move(board.trayObjects()[0], board.nextGroup()));
    assert.ok(Math.max(...board.counts) - Math.min(...board.counts) <= 1);
  }
  assert.equal(board.status, 'complete');
  assert.deepEqual(board.counts, [6, 6, 6, 6, 6]);
});

test('an unequal share is seen, and can be put right', () => {
  const [step] = Core.stepsFor(family(2, 3));
  const board = new Board(step);
  [0, 0, 0, 0, 1, 1].forEach(group => board.move(board.trayObjects()[0], group));
  assert.deepEqual(board.counts, [4, 2]);
  assert.equal(board.status, 'uneven');
  assert.ok(board.move(board.groups[0][3], 1));
  assert.equal(board.status, 'complete');
});

test('making groups: a full group takes no more, and the next one appears', () => {
  const step = Core.stepsFor(family(5, 6))[1];
  const board = new Board(step);
  assert.equal(board.shown, 1, 'one plate, so the answer is not given away');
  for (let count = 0; count < 5; count += 1) assert.ok(board.move(board.trayObjects()[0], 0));
  assert.equal(board.shown, 2);
  assert.equal(board.move(board.trayObjects()[0], 0), false, 'a plate of 5 is full at 5');
  assert.equal(board.move(board.trayObjects()[0], 3), false, 'a plate that is not there takes nothing');
  while (board.left) board.act(board.helperMoves());
  assert.equal(board.status, 'complete');
  assert.equal(board.counts.length, 6);
  assert.ok(board.counts.every(count => count === 5));
});

test('the helper gives one to each group, or fills one, and evens out a lopsided share', () => {
  const sharing = new Board(Core.stepsFor(family(4, 3))[0]);
  assert.equal(sharing.act(sharing.helperMoves()).length, 4);
  assert.deepEqual(sharing.counts, [1, 1, 1, 1]);
  sharing.move(sharing.trayObjects()[0], 2);
  sharing.act(sharing.helperMoves());
  assert.deepEqual(sharing.counts, [2, 2, 2, 2]);
  const grouping = new Board(Core.stepsFor(family(4, 3))[1]);
  grouping.move(grouping.trayObjects()[0], 0);
  assert.equal(grouping.act(grouping.helperMoves()).length, 3, 'only the three that are missing');
  assert.deepEqual(grouping.counts, [4, 0, 0]);
});

test('undo takes back the last thing whole, to the same places', () => {
  const random = seeded(11);
  for (const step of Core.stepsFor(family(4, 6))) {
    const board = new Board(step);
    const photos = [JSON.stringify([board.places, board.counts])];
    for (let turn = 0; turn < 60; turn += 1) {
      const object = Math.floor(random() * step.total);
      const to = Math.floor(random() * (board.shown + 1)) - 1;
      const moved = random() < 0.2 ? board.act(board.helperMoves()).length : board.move(object, to);
      if (moved) photos.push(JSON.stringify([board.places, board.counts]));
      assert.equal(board.left + board.counts.reduce((a, b) => a + b, 0), step.total, 'nothing is lost or doubled');
      if (step.kind === 'group') assert.ok(board.counts.every(count => count <= step.each));
    }
    while (photos.length > 1) { photos.pop(); board.undo(); assert.equal(JSON.stringify([board.places, board.counts]), photos.at(-1)); }
    assert.deepEqual(board.undo(), []);
    assert.ok(board.places.every(place => place === TRAY));
  }
});

// The mat on each screen, in CSS pixels, with the browser's own bars taken off.
const MATS = [
  ['very small phone', 296, 170], ['small iPhone', 351, 230], ['iPhone', 366, 300], ['tall phone', 388, 400], ['phone on its side', 480, 215],
  ['iPad upright', 790, 640], ['iPad on its side', 690, 640], ['laptop', 760, 560], ['big screen', 790, 860],
];

test('every sum fits every screen: nothing outside the mat, nothing on top of anything', () => {
  const smallest = {};
  for (const [name, width, height] of MATS) {
    for (const step of allSteps) {
      const where = `${name}, ${Core.sumText(step)}`;
      const layout = Core.layoutBoard({ width, height, total: step.total, groups: step.groups, each: step.each });
      assert.ok(layout, `${where} has a layout`);
      smallest[name] = Math.min(smallest[name] ?? 99, layout.size);
      assert.equal(layout.boxes.length, step.groups);
      const frames = [layout.tray, ...layout.boxes];
      frames.forEach((box, index) => {
        assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 0.1 && box.y + box.height <= height + 0.1, `${where}: box ${index} is on the mat`);
        frames.slice(index + 1).forEach(other => assert.ok(box.x + box.width <= other.x + 0.1 || other.x + other.width <= box.x + 0.1 || box.y + box.height <= other.y + 0.1 || other.y + other.height <= box.y + 0.1, `${where}: boxes stand apart`));
      });
      const inside = (spot, box) => spot.x - spot.size / 2 >= box.x && spot.x + spot.size / 2 <= box.x + box.width && spot.y - spot.size / 2 >= box.y && spot.y + spot.size / 2 <= box.y + box.height;
      const apart = list => list.every((one, index) => list.slice(index + 1).every(other => Math.hypot(one.x - other.x, one.y - other.y) >= one.size * 0.99));
      const tray = Core.traySpots(layout, step.total);
      assert.equal(tray.length, step.total);
      assert.ok(tray.every(spot => inside(spot, layout.tray)) && apart(tray), `${where}: the tray holds them all`);
      for (const box of layout.boxes.slice(0, 2)) {
        const spots = Core.groupSpots(layout, box, step.each, step.kind === 'share' ? 0 : step.each);
        assert.equal(spots.length, step.each);
        assert.ok(spots.every(spot => inside(spot, box)) && apart(spots), `${where}: a group holds its ${step.each}`);
        assert.ok(spots.every(spot => spot.size === layout.size), `${where}: objects keep their size when the sum is right`);
      }
      if (step.kind === 'share') {
        // Everything piled onto one plate still stays on that plate.
        const pile = Core.groupSpots(layout, layout.boxes[0], step.total);
        assert.ok(pile.every(spot => inside(spot, layout.boxes[0])), `${where}: a heap stays on its plate`);
      }
    }
  }
  console.log('smallest object, in pixels:', JSON.stringify(smallest));
  assert.ok(smallest.iPhone >= 11, 'even 10 x 10 can be seen on a phone');
});

test('the sums he named have big objects on a phone', () => {
  for (const step of Core.stepsFor(family(5, 6))) {
    const layout = Core.layoutBoard({ width: 366, height: 300, total: 30, groups: step.groups, each: step.each });
    assert.ok(layout.size >= 20, `${Core.sumText(step)}: ${layout.size}px`);
  }
});

test('a finger finds the group it is over, and a near miss counts', () => {
  const step = Core.stepsFor(family(5, 6))[0];
  const layout = Core.layoutBoard({ width: 366, height: 300, total: 30, groups: 5, each: 6 });
  layout.boxes.forEach((box, index) => {
    assert.equal(Core.groupAt(layout, box.x + box.width / 2, box.y + box.height / 2, 5), index);
    assert.equal(Core.groupAt(layout, box.x + 3, box.y - 5, 5), index);
  });
  assert.equal(Core.groupAt(layout, layout.tray.x + 20, layout.tray.y + 10, step.groups), -1);
  const last = layout.boxes[4];
  assert.equal(Core.groupAt(layout, last.x + last.width / 2, last.y + last.height / 2, 1, 0), -1, 'a group that is not there yet takes nothing');
});

test('the words fit the things, and are short', () => {
  for (const thing of Core.THINGS) {
    assert.ok(html.includes(`<symbol id="art-${thing.id}"`), `${thing.many} are drawn`);
    assert.ok(html.includes(`.group[data-kind="${thing.box.kind}"]`), `${thing.box.many} have a look`);
    for (const step of Core.stepsFor(family(10, 9))) for (const text of [Core.askText(step, thing), Core.doneText(step, thing), Core.rightText(step, thing)]) assert.ok(text.length <= 62, text);
  }
  const [share, group] = Core.stepsFor(family(5, 6));
  const strawberry = Core.thingById('strawberry');
  assert.equal(Core.askText(share, strawberry), 'Share 30 strawberries equally. Use 5 plates.');
  assert.equal(Core.askText(group, strawberry), 'Put 5 strawberries on each plate.');
  assert.equal(Core.rightText(share, strawberry), 'Yes! 5 plates of 6 make 30.');
});

test('the page is one file that asks nobody for anything', () => {
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.doesNotMatch(html, /firebase|<script[^>]+src=|<link rel="stylesheet"|XMLHttpRequest|sendBeacon/i);
  assert.equal((html.match(/fetch\(/g) || []).length, 1, 'only the https check every Polymath page has');
  for (const [, file] of html.matchAll(/(?:src|href)="\.\.\/([^"]+)"/g)) assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), `${file} exists`);
  for (const [, id] of html.matchAll(/byId\('([^']+)'\)/g)) assert.ok(html.includes(`id="${id}"`), `#${id} is on the page`);
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes(`<symbol id="${id}"`), `${id} is drawn`);
  for (const [, name] of html.matchAll(/icon\('([a-z]+)'\)/g)) assert.ok(html.includes(`<symbol id="icon-${name}"`), `icon ${name} is drawn`);
  new Function('window', 'document', script('division-app'));
});
