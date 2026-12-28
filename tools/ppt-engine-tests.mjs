// Polymath Slides (/ppt): the file engine, without a browser.
//   • a file that is opened and saved keeps everything, also what the app does not know;
//   • designs, starters, tables, charts, equations, links, transitions and animations
//     are written the way PowerPoint reads them, and undo puts back every letter;
//   • diagrams are ordinary shapes that stay in their frame, and are read back with the
//     words typed on the slide; SmartArt becomes shapes, or points for a diagram;
//   • comments of both kinds are read, answered, moved, resolved, copied and deleted, and a
//     file never gets the two kinds mixed;
//   • a file locked with a password opens with that password only, also when another
//     program locked it, and is locked again the way Office does it;
//   • a PowerPoint 97 to 2003 file (.ppt) becomes a modern presentation;
//   • the version stamps, the import map and the offline list are in step.
// Run: node --test tools/ppt-engine-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import nodeCrypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...names) => path.join(root, 'ppt', ...names);
const read = (...names) => fs.readFileSync(at(...names), 'utf8');
const load = name => import(`../ppt/js/${name}.mjs`);
const [Decks, Template, Text, Table, Chart, Xml, Zip, Opc, Commands, Transition, Animation, Links, Math_, Color, Tmp97, Shapes97, Diagrams, Comments, Crypt, Hash, Read97] = await Promise.all(['deck', 'template', 'text', 'table', 'chart', 'xml', 'zip', 'opc', 'commands', 'transition', 'animation', 'links', 'math', 'color', 'ppt97', 'ppt97-shapes', 'diagrams', 'comments', 'crypt', 'hash', 'ppt97-read'].map(load));
const { Deck, shapesIn, allShapes, placeholderOf, shapeId } = Decks;

const reopen = async deck => Deck.open(await deck.package.save());
const wordsOf = (deck, part) => [...allShapes(deck.tree(part))].map(shape => (shape.child('p:txBody') ? Text.bodyText(shape.child('p:txBody')) : '')).filter(Boolean);
const slideWords = deck => deck.slides.map(({ part }) => wordsOf(deck, part));
const everyXml = deck => new Map([...deck.package.parts.values()].filter(part => part.isXml).map(part => [part.name, Xml.serializeXml(part.root)]));
// Every link inside the package leads somewhere, and every id an element uses exists.
function sound(deck) {
  for (const part of deck.package.parts.values()) {
    const ids = new Set(part.relationships.map(item => item.id));
    for (const relation of part.relationships) if (!relation.external) assert.ok(deck.package.part(relation.target), `${part.name} points at ${relation.target}`);
    if (!part.isXml || /customXml|docProps/.test(part.name)) continue;
    for (const node of [part.root, ...part.root.descendants()]) for (const [name, value] of Object.entries(node.attributes)) if (/^r:(id|embed|link|pict|dm|lo|qs|cs)$/.test(name) && value) assert.ok(ids.has(value), `${part.name}: ${node.name} uses ${name}="${value}"`);
  }
  for (const { part } of deck.slides) { const seen = [...allShapes(deck.tree(part))].map(shapeId); assert.equal(new Set(seen).size, seen.length, `${part.name} has the same shape number twice`); }
}

test('the page is private to search engines and every file carries the version', () => {
  assert.match(read('index.html'), /<meta name="robots" content="noindex">/);
  const result = spawnSync(process.execPath, [path.join(root, 'tools/ppt-release.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  for (const file of /const FILES = \[([\s\S]*?)\];/.exec(read('sw.js'))[1].match(/'[^']+'/g)) assert.ok(fs.existsSync(at(file.slice(1, -1).split('?')[0])), `${file} exists`);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8'), /\/ppt/);
});
test('every import leads to a module, and nothing is sent anywhere', () => {
  for (const name of fs.readdirSync(at('js'))) {
    const source = read('js', name);
    for (const [, file] of source.matchAll(/(?:from|import)\s*\(?\s*'(\.[^']+)'/g)) assert.ok(fs.existsSync(at('js', file)), `${name} imports ${file}`);
    for (const [, address] of source.matchAll(/fetch\(([^)]*)/g)) assert.match(address, /assets\/pictograms|fonts|address|href|source/, `${name} fetches ${address}`);
    assert.doesNotMatch(source, /navigator\.sendBeacon|XMLHttpRequest|new WebSocket/, name);
  }
});
test('the offline worker only touches its own caches', () => {
  const worker = read('sw.js');
  assert.match(worker, /CACHE_PREFIX = 'polymath-slides-'/);
  assert.match(worker, /name\.startsWith\(CACHE_PREFIX\) && name !== CACHE/);
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.scope, './');
  assert.ok(Object.values(manifest.file_handlers[0].accept).flat().includes('.pptx'));
  for (const item of manifest.icons) assert.ok(fs.existsSync(at(item.src)));
});
test('fonts come with their licences', () => { const names = fs.readdirSync(at('fonts')); assert.ok(names.some(name => /licen|OFL/i.test(name))); assert.ok(fs.existsSync(at('assets/LICENSE-phosphor-icons.txt'))); });

test('a design or a starter opens again as it was', async () => {
  for (const design of Template.DESIGNS) { const deck = Template.newDeck({ design }); deck.addSlide(Template.layoutByType(deck, 'title')); deck.addSlide(Template.layoutByType(deck, 'obj')); sound(deck); const again = await reopen(deck); assert.equal(again.slides.length, 2, design.id); sound(again); }
  for (const starter of Template.STARTERS) { const deck = Template.newFromStarter(starter); sound(deck); const again = await reopen(deck); assert.deepEqual(slideWords(again), slideWords(deck), starter.id); assert.ok(again.slides.length > 3); }
});
test('what the app does not know is kept, letter for letter', async () => {
  const deck = Template.newFromStarter(Template.STARTERS[0]);
  const strange = deck.package.addBytes('/ppt/strange/thing.bin', 'application/x-strange', new Uint8Array([1, 2, 3, 250]));
  const note = deck.package.addXml('/customXml/item1.xml', 'application/xml', Xml.fragment('<notes xmlns="urn:example:x" kept="yes"><line/> two  spaces </notes>'));
  deck.slides[0].part.relate(strange, 'urn:example:strange');
  deck.presentationPart.relate(note, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml');
  const first = await Deck.open(await deck.package.save());
  const before = first.package.part('/ppt/slides/slide2.xml').contentBytes();
  first.edit('Move', () => { const shape = shapesIn(first.tree(first.slides[0].part))[0]; Commands.writeTransform(shape, { x: 1, y: 2, width: 300, height: 400, rotation: 0, flipH: false, flipV: false }); first.slides[0].part.touch(); });
  const second = await reopen(first);
  assert.deepEqual([...second.package.part('/ppt/strange/thing.bin').bytes], [1, 2, 3, 250]);
  assert.match(Xml.serializeXml(second.package.part('/customXml/item1.xml').root), / two {2}spaces /);
  assert.deepEqual(second.package.part('/ppt/slides/slide2.xml').contentBytes(), before, 'an untouched slide is written back byte for byte');
  sound(second);
});
test('undo puts back every letter, redo does it all again', () => {
  const deck = Template.newFromStarter(Template.STARTERS[0]);
  const start = everyXml(deck);
  const slide = deck.slides[1].part;
  deck.duplicateSlides([slide]);
  deck.moveSlides([deck.slides[0].part], 3);
  deck.deleteSlides([deck.slides[2].part]);
  deck.setHidden([slide], true);
  deck.addSection('Part two', 2);
  deck.setNotes(slide, 'Say hello', Template.createNotes);
  Template.applyDesign(deck, Template.designById('studio'));
  const end = everyXml(deck);
  let steps = 0;
  while (deck.canUndo && steps < 50) { deck.undo(); steps += 1; }
  assert.deepEqual(everyXml(deck), start);
  while (deck.canRedo) deck.redo();
  assert.deepEqual(everyXml(deck), end);
  sound(deck);
});
test('words: typing, looks, finding', () => {
  const deck = Template.newDeck();
  const part = deck.addSlide(Template.layoutByType(deck, 'obj'));
  const body = shapesIn(deck.tree(part)).find(shape => placeholderOf(shape).get('type') !== 'title').child('p:txBody');
  Text.setBodyText(body, 'Plants make food\nRoots take in water');
  Text.formatRuns(body, { p: 0, o: 0 }, { p: 0, o: 6 }, node => node.set('b', '1'));
  assert.equal(Text.bodyText(body), 'Plants make food\nRoots take in water');
  assert.equal(body.all('a:p')[0].all('a:r').length, 2);
  assert.deepEqual(Text.findInBody(body, 'water').map(item => [item.from, item.words]), [[{ p: 1, o: 14 }, 'water']]);
  assert.equal(Text.findInBody(body, 'plant', { wholeWord: true }).length, 0);
  Text.replaceRange(body, { p: 1, o: 14 }, { p: 1, o: 19 }, 'minerals');
  assert.equal(Text.bodyText(body), 'Plants make food\nRoots take in minerals');
});
test('words: Return lines the new line up with the one above, as PowerPoint does', () => {
  const deck = Template.newDeck();
  const part = deck.addSlide(Template.layoutByType(deck, 'obj'));
  const body = shapesIn(deck.tree(part)).find(shape => placeholderOf(shape).get('type') !== 'title').child('p:txBody');
  const lines = () => Text.bodyText(body).split('\n');
  // Alignment, level and bullet go with the new paragraph.
  Text.setBodyText(body, 'Centred words');
  Text.formatParagraphs(body, { p: 0, o: 0 }, { p: 0, o: 0 }, properties => { properties.set('algn', 'ctr'); properties.set('lvl', 2); });
  assert.deepEqual(Text.splitParagraphAligned(body, { p: 0, o: 13 }), { p: 1, o: 0 });
  const second = body.all('a:p')[1].child('a:pPr');
  assert.equal(second.get('algn'), 'ctr');
  assert.equal(second.get('lvl'), '2');
  // A line pushed in with a tab: the next line starts just as far in, under the first word.
  Text.setBodyText(body, '\tx = 3 + 4');
  assert.deepEqual(Text.splitParagraphAligned(body, { p: 0, o: 10 }), { p: 1, o: 1 });
  assert.deepEqual(lines(), ['\tx = 3 + 4', '\t']);
  // Spaces, no-break spaces and full-width spaces count too, and words after the caret come along.
  Text.setBodyText(body, '  \u00a0\u3000Step one then two');
  const at = Text.splitParagraphAligned(body, { p: 0, o: 12 });
  assert.deepEqual(at, { p: 1, o: 4 });
  assert.deepEqual(lines(), ['  \u00a0\u3000Step one', '  \u00a0\u3000 then two']);
  // The caret still inside the indent: a plain split, so the line just moves down.
  Text.setBodyText(body, '    Indented');
  assert.deepEqual(Text.splitParagraphAligned(body, { p: 0, o: 2 }), { p: 1, o: 0 });
  assert.deepEqual(lines(), ['  ', '  Indented']);
  // The carried indent keeps the look of the words before the caret.
  Text.setBodyText(body, '\tBold words');
  Text.formatRuns(body, { p: 0, o: 0 }, { p: 0, o: 11 }, node => node.set('b', '1'));
  Text.splitParagraphAligned(body, { p: 0, o: 11 });
  assert.equal(body.all('a:p')[1].child('a:r').path('a:rPr').get('b'), '1');
  // No indent, nothing added.
  Text.setBodyText(body, 'Plain');
  assert.deepEqual(Text.splitParagraphAligned(body, { p: 0, o: 5 }), { p: 1, o: 0 });
  assert.deepEqual(lines(), ['Plain', '']);
  // What counts as only an indent.
  const paragraph = words => { Text.setBodyText(body, words); return body.all('a:p')[0]; };
  assert.equal(Text.onlyIndent(paragraph('\t  ')), true);
  assert.equal(Text.onlyIndent(paragraph('\t a')), false);
  assert.equal(Text.onlyIndent(paragraph('')), false);
  assert.equal(Text.leadingIndent(paragraph('\t\tTwo tabs')), '\t\t');
  assert.equal(Text.leadingIndent(null), '');
});
test('tables: rows, columns, merging and splitting keep the grid whole', () => {
  const deck = Template.newDeck();
  deck.addSlide(Template.layoutByType(deck, 'blank'));
  const table = Table.createTable(3, 4, 9144000, { rowHeight: 370840 });
  const size = () => { const grid = new Table.TableGrid(table); for (const row of table.all('a:tr')) assert.equal(row.all('a:tc').length, grid.columnCount); return [grid.rowCount, grid.columnCount]; };
  Table.insertRow(table, 1, 1);
  Table.insertColumn(table, 2, 2);
  assert.deepEqual(size(), [4, 5]);
  Table.mergeCells(table, { top: 1, left: 1, bottom: 2, right: 2 });
  const corner = table.all('a:tr')[1].all('a:tc')[1];
  assert.equal(corner.get('gridSpan'), '2');
  assert.equal(corner.get('rowSpan'), '2');
  Table.insertRow(table, 2, 1);
  assert.equal(corner.get('rowSpan'), '3', 'a row put through a merged cell makes it taller');
  Table.deleteColumns(table, 2, 2);
  assert.equal(corner.get('gridSpan'), null);
  Table.splitMerged(table, 1, 1);
  assert.deepEqual(size(), [5, 4]);
  assert.equal([...table.descendants('a:tc')].filter(cell => cell.has('vMerge') || cell.has('hMerge')).length, 0);
});
test('charts carry a real Excel sheet with the same numbers', async () => {
  const deck = Template.newDeck();
  const part = deck.addSlide(Template.layoutByType(deck, 'blank'));
  const rows = [['', 'Class A', 'Class B'], ['Term 1', 61, 58.5], ['Term 2', 70, 64]];
  for (const { id } of Chart.CHART_KINDS) { const relation = Chart.addChartPart(deck, part, id, id.startsWith('scatter') ? [['X', 'Y'], [1, 2], [2, 4]] : rows, { title: 'Marks' }); assert.ok(part.related(relation), id); }
  const column = part.relationships.map(item => deck.package.part(item.target)).find(item => item && item.contentType === Opc.TYPE.chart);
  const book = column.relationships.map(item => deck.package.part(item.target)).find(item => item && item.contentType === Opc.TYPE.workbook);
  const entries = Zip.readZipDirectory(book.bytes);
  const sheet = new TextDecoder().decode(await Zip.expandEntry([...(entries.values ? entries.values() : entries)].find(entry => /sheet1\.xml$/.test(entry.name))));
  for (const value of ['61', '58.5', '70', '64']) assert.ok(sheet.includes(`<v>${value}</v>`), value);
  sound(await reopen(deck));
});
test('equations are PowerPoint equations and can be edited again', () => {
  for (const source of ['\\frac{a}{b}+\\sqrt{x^2}', 'x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}', '\\sum_{i=1}^{n} i', '\\alpha \\leq \\beta']) {
    const node = Math_.equationRun(source, {}, { display: true });
    const holder = Math_.mathHolder(node) || node;
    assert.match(Xml.serializeXml(holder), /<m:oMath/);
    const back = Math_.mathToSource(holder.descendant('m:oMath') || holder);
    assert.equal(Math_.mathToSource(Math_.mathHolder(Math_.equationRun(back, {}, { display: true })).descendant('m:oMath')), back, source);
  }
});
test('links refuse addresses that could run something', () => {
  assert.equal(Links.safeAddress('javascript:alert(1)'), null);
  assert.equal(Links.safeAddress('file:///etc/passwd'), null);
  assert.equal(Links.safeAddress('polymathlc.com.sg'), 'https://polymathlc.com.sg');
  assert.equal(Links.safeAddress('admin@polymathlc.com.sg'), 'mailto:admin@polymathlc.com.sg');
});
test('transitions and animations are read back as they were set', async () => {
  const deck = Template.newFromStarter(Template.STARTERS[0]);
  const { part } = deck.slides[1];
  for (const { id } of Transition.TRANSITIONS) { Transition.writeTransition(part.root, { type: id, option: '', duration: 900, onClick: true, after: 4000 }); const now = Transition.readTransition(part.root); assert.equal(now.type, id); assert.equal(now.after, 4000); }
  const shape = shapesIn(deck.tree(part))[1];
  deck.edit('Animate', () => { Animation.addEffect(part, shape, Animation.effectById('fade-in'), { byParagraph: true, trigger: 'click' }); part.touch(); });
  const effects = Animation.readEffects((await reopen(deck)).slides[1].part.root);
  assert.equal(effects.length, 3);
  assert.deepEqual(effects.map(effect => [effect.first, effect.trigger]), [[0, 'click'], [1, 'click'], [2, 'click']]);
});
test('a copied placeholder brings the picture its bullets use', () => {
  const deck = Template.newDeck();
  const part = deck.addSlide(Template.layoutByType(deck, 'obj'));
  const master = deck.masterOf(part);
  const picture = deck.package.addMedia(new Uint8Array([137, 80, 78, 71, 1]), 'png');
  const level = master.root.path('p:txStyles/p:bodyStyle/a:lvl1pPr');
  level.replaceGroup(['a:buNone', 'a:buChar', 'a:buAutoNum', 'a:buBlip'], Xml.fragment(`<a:buBlip xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><a:blip r:embed="${master.relate(picture, Opc.REL.image)}"/></a:buBlip>`), ['a:lnSpc', 'a:spcBef', 'a:spcAft', 'a:buClrTx', 'a:buClr', 'a:buSzTx', 'a:buSzPct', 'a:buSzPts', 'a:buFontTx', 'a:buFont', 'a:buNone', 'a:buAutoNum', 'a:buChar', 'a:buBlip', 'a:tabLst', 'a:defRPr']);
  const shape = shapesIn(deck.tree(part))[1];
  Text.setBodyText(shape.child('p:txBody'), 'With a picture for a bullet');
  const packed = Commands.packShapes(deck, part, [shape]);
  deck.edit('Paste', () => { Commands.unpackShapes(deck, part, packed, { dx: 10, dy: 10 }); part.touch(); });
  const [, , copy] = shapesIn(deck.tree(part));
  assert.equal(placeholderOf(copy), null);
  assert.ok(part.related(copy.descendant('a:blip').get('r:embed')));
  sound(deck);
});
test('one slide may have its own theme colours', () => {
  const deck = Template.newDeck();
  const part = deck.addSlide(Template.layoutByType(deck, 'blank'));
  const override = deck.package.addXml('/ppt/theme/themeOverride1.xml', Opc.TYPE.themeOverride, Xml.fragment(`<a:themeOverride xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${Template.colorSchemeXml('Own', Array(12).fill('C00000'))}</a:themeOverride>`));
  part.relate(override, Opc.REL.themeOverride);
  assert.equal(Color.rgbToHex(deck.themeOf(part).colors.accent1), 'C00000');
  assert.notEqual(Color.rgbToHex(deck.themeOf(deck.masters[0]).colors.accent1), 'C00000');
});

// ---- diagrams ----
const room = { x: 800000, y: 1700000, width: 10500000, height: 4400000 };
const boxOf = shape => { const node = shape.descendant('a:xfrm'); const [offset, extent] = [node.child('a:off'), node.child('a:ext')]; const [x, y, width, height] = [offset.number('x'), offset.number('y'), extent.number('cx'), extent.number('cy')]; const upright = [5400000, 16200000].includes(node.number('rot')); return upright ? { left: x + (width - height) / 2, top: y + (height - width) / 2, right: x + (width + height) / 2, bottom: y + (height + width) / 2 } : { left: x, top: y, right: x + width, bottom: y + height }; };
test('diagrams: every layout is made of shapes in its frame and is read back the same', async () => {
  const deck = Template.newDeck();
  const long = 'Photosynthesis in a leaf\n  Light is taken in by the chlorophyll\nRespiration\n  Happens all the time\n  Uses oxygen\nTransport\nA fourth, rather longer point with many words in it\n第五点：水循环';
  for (const { id, sample, most } of Diagrams.DIAGRAMS) for (const text of [sample, long, 'One', Array.from({ length: 45 }, (_, index) => `Point ${index + 1}`).join('\n')]) for (const frame of [room, { ...room, width: 4200000 }]) {
    const part = deck.addSlide(Template.layoutByType(deck, 'titleOnly'));
    const group = Diagrams.buildDiagram({ kind: id, look: 'many', tone: 'light', text }, { frame, colors: deck.colorsOf(part), id: deck.nextShapeId(part) });
    Commands.addToSlide(deck, part, group);
    const inside = shapesIn(group);
    assert.ok(inside.length, `${id} draws something`);
    for (const shape of inside) { const box = boxOf(shape); const slack = 20000; assert.ok(box.left >= frame.x - slack && box.top >= frame.y - slack && box.right <= frame.x + frame.width + slack && box.bottom <= frame.y + frame.height + slack, `${id}: ${Decks.shapeName(shape)} leaves the frame with ${JSON.stringify(text.slice(0, 20))}`); }
    // Every line holds on to two shapes of the same diagram.
    const ids = new Set(inside.map(shapeId));
    for (const name of ['a:stCxn', 'a:endCxn']) for (const node of group.descendants(name)) assert.ok(ids.has(node.number('id')), `${id}: a line is glued to nothing`);
    const back = Diagrams.readDiagram(group);
    assert.deepEqual(back, { kind: id, look: 'many', tone: 'light', text }, id);
    if (text.startsWith('Point 1')) assert.equal(Diagrams.leftOut(id, text), 45 - most);
  }
  sound(deck);
  const again = await reopen(deck);
  const kept = [...allShapes(again.tree(again.slides[0].part))].find(Diagrams.isDiagram);
  assert.equal(Diagrams.readDiagram(kept).text, Diagrams.DIAGRAMS[0].sample);
});
test('diagrams: words typed on the slide and boxes taken away are remembered', () => {
  const deck = Template.newDeck();
  const part = deck.addSlide(Template.layoutByType(deck, 'blank'));
  const make = (kind, text) => Diagrams.buildDiagram({ kind, text }, { frame: room, colors: deck.colorsOf(part), id: 20 });
  const named = (group, name) => shapesIn(group).find(shape => Decks.shapeName(shape) === name);
  const type = (group, name, words) => Text.setBodyText(named(group, name).child('p:txBody'), words);
  const columns = make('columns', 'Solid\n  Fixed shape\nLiquid\n  Flows\nGas');
  type(columns, 'Item 1', 'Solids');
  type(columns, 'Points 2', 'Flows\nTakes the shape of its container');
  assert.equal(Diagrams.readDiagram(columns).text, 'Solids\n  Fixed shape\nLiquid\n  Flows\n  Takes the shape of its container\nGas');
  const tree = make('tree', 'Animals\n  Birds\n    Sparrow\n  Fish');
  type(tree, 'Item 3', 'Eagle');
  named(tree, 'Item 2').detach();
  assert.equal(Diagrams.readDiagram(tree).text, 'Animals\n  Eagle\n  Fish');
  assert.equal(Diagrams.readDiagram(shapesIn(tree)[0]), null);
  // Points are read with tabs, spaces or bullets in front of them.
  assert.equal(Diagrams.writePoints(Diagrams.readPoints('• One\n\t- Two\n\n      Three\nFour')), 'One\n  Two\n    Three\nFour');
});
const smartArtDeck = () => {
  const deck = Template.newDeck();
  const part = deck.addSlide(Template.layoutByType(deck, 'blank'));
  const space = 'xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram"';
  const point = (id, words, type = 'node') => `<dgm:pt modelId="${id}"${type === 'node' ? '' : ` type="${type}"`}>${type === 'doc' ? '<dgm:prSet loTypeId="urn:microsoft.com/office/officeart/2005/8/layout/cycle2"/>' : '<dgm:prSet/>'}<dgm:spPr/><dgm:t><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-GB"/><a:t>${words}</a:t></a:r></a:p></dgm:t></dgm:pt>`;
  const link = (id, from, to, order) => `<dgm:cxn modelId="${id}" srcId="${from}" destId="${to}" srcOrd="${order}" destOrd="0"/>`;
  const shape = (x, turn, words, textFrame) => `<dsp:sp modelId="{${x}}"><dsp:nvSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvSpPr/></dsp:nvSpPr><dsp:spPr><a:xfrm${turn ? ` rot="${turn}"` : ''}><a:off x="${x}" y="0"/><a:ext cx="1000000" cy="500000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent2"/></a:solidFill></dsp:spPr><dsp:style><a:lnRef idx="2"><a:schemeClr val="lt1"/></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></dsp:style><dsp:txBody><a:bodyPr lIns="10000" tIns="10000" rIns="10000" bIns="10000"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="en-GB"/><a:t>${words}</a:t></a:r></a:p></dsp:txBody><dsp:txXfrm${textFrame}</dsp:txXfrm></dsp:sp>`;
  const drawing = deck.package.addXml('/ppt/diagrams/drawing1.xml', 'application/vnd.ms-office.drawingml.diagramDrawing+xml', Xml.fragment(`<dsp:drawing ${space}><dsp:spTree><dsp:nvGrpSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvGrpSpPr/></dsp:nvGrpSpPr><dsp:grpSpPr/>${shape(0, 0, 'Egg', '><a:off x="50000" y="20000"/><a:ext cx="900000" cy="400000"/>')}${shape(1500000, 5400000, 'Frog', ' rot="-5400000"><a:off x="1750000" y="-250000"/><a:ext cx="500000" cy="1000000"/>')}</dsp:spTree></dsp:drawing>`));
  const relation = part.relate(drawing, Opc.REL.diagramDrawing);
  const data = deck.package.addXml('/ppt/diagrams/data1.xml', 'application/vnd.openxmlformats-officedocument.drawingml.diagramData+xml', Xml.fragment(`<dgm:dataModel ${space}><dgm:ptLst>${point('{0}', '', 'doc')}${point('{2}', 'Frog')}${point('{1}', 'Egg')}${point('{3}', 'Hatches in water')}${point('{4}', 'left out', 'pres')}</dgm:ptLst><dgm:cxnLst>${link('{a}', '{0}', '{2}', 1)}${link('{b}', '{0}', '{1}', 0)}${link('{c}', '{1}', '{3}', 0)}</dgm:cxnLst><dgm:bg/><dgm:whole/><dgm:extLst><a:ext uri="http://schemas.microsoft.com/office/drawing/2008/diagram"><dsp:dataModelExt relId="${relation}" minVer="http://schemas.openxmlformats.org/drawingml/2006/diagram"/></a:ext></dgm:extLst></dgm:dataModel>`));
  const frame = Xml.fragment(`<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="Life cycle" descr="Egg to frog"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="300000" y="400000"/><a:ext cx="3000000" cy="500000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram"><dgm:relIds xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" r:dm="${part.relate(data, Opc.REL.diagramData)}"/></a:graphicData></a:graphic></p:graphicFrame>`);
  Commands.addToSlide(deck, part, frame);
  return { deck, part, frame };
};
test('SmartArt: its words are read as points, its drawing becomes shapes', async () => {
  const { deck, part, frame } = smartArtDeck();
  assert.deepEqual(Diagrams.readSmartArt(frame, part), { kind: 'cycle', look: 'accent1', tone: 'solid', text: 'Egg\n  Hatches in water\nFrog' });
  const group = Diagrams.smartArtShapes(frame, part, { id: deck.nextShapeId(part) });
  deck.edit('Turn into shapes', () => { frame.parent.insertBefore(frame, group); Commands.removeShapes(deck, part, [frame]); });
  const [first, second, words] = shapesIn(group);
  assert.equal(Decks.shapeName(group), 'Life cycle');
  assert.equal(Decks.drawingProperties(group).get('descr'), 'Egg to frog');
  // The words of the first box sit inside it: they become its margins.
  const margins = first.path('p:txBody/a:bodyPr');
  assert.deepEqual(['lIns', 'tIns', 'rIns', 'bIns'].map(name => margins.number(name)), [60000, 30000, 60000, 90000]);
  assert.ok(margins.child('a:normAutofit'), 'typing more makes the words smaller, not longer than the box');
  // The second is turned and its words are not: they get a box of their own, upright.
  assert.equal(Text.bodyText(second.child('p:txBody')), '');
  assert.equal(Text.bodyText(words.child('p:txBody')), 'Frog');
  assert.deepEqual(boxOf(words), { left: 1750000, top: -250000, right: 2250000, bottom: 750000 });
  assert.ok(![...group.descendants()].some(node => /^dsp:/.test(node.name) || (node.attributes && node.attributes.modelId)));
  sound(deck);
  const again = await reopen(deck);
  assert.ok(![...again.package.parts.keys()].some(name => name.includes('diagrams')), 'nothing is left of the SmartArt');
});

const oldFile = new Uint8Array(gunzipSync(fs.readFileSync(path.join(root, 'tools/fixtures/ppt-old-format.ppt.gz'))));
// ---- comments --------------------------------------------------------------------------
const said = (deck, part) => Comments.commentsOf(deck, part).map(thread => [thread.author.name, thread.text, ...thread.replies.map(reply => `${reply.author.name}: ${reply.text}`)]);
test('comments: a presentation without any gets the kind every PowerPoint can read', async () => {
  const deck = Template.newFromStarter(Template.STARTERS[0]);
  const part = deck.slides[1].part;
  const before = everyXml(deck);
  const date = new Date('2026-12-25T06:30:15.250Z');
  const id = Comments.addComment(deck, part, { text: '  Add a picture & a label.\r\nBig one <here>  ', author: { name: 'Zhi Kai' }, x: 914400, y: 457200, date });
  Comments.replyTo(deck, part, id, { text: '好的', author: { name: 'Vanessa Chan' }, date });
  const other = Comments.addComment(deck, part, { text: 'Second', author: { name: 'Zhi Kai' }, date });
  Comments.moveComment(deck, part, id, 1828800, 914400);
  sound(deck);
  const list = part.relatedByType(Opc.REL.comments);
  const authors = deck.presentationPart.relatedByType(Opc.REL.commentAuthors);
  assert.deepEqual([list.contentType, authors.contentType], [Opc.TYPE.comments, Opc.TYPE.commentAuthors]);
  assert.deepEqual(authors.root.all('p:cmAuthor').map(node => ['id', 'name', 'initials', 'lastIdx', 'clrIdx'].map(name => node.get(name))), [['1', 'Zhi Kai', 'ZK', '2', '0'], ['2', 'Vanessa Chan', 'VC', '1', '1']]);
  // 576 steps to the inch; an answer sits a little further down and names what it answers.
  assert.deepEqual(list.root.all('p:cm').map(node => ['p:pos', 'p:text', 'p:extLst'].map(name => Boolean(node.child(name))).concat(node.child('p:pos').get('x'), node.child('p:pos').get('y'))), [[true, true, true, '1152', '576'], [true, true, true, '1152', '672'], [true, true, true, '0', '0']]);
  assert.deepEqual({ ...list.root.all('p:cm')[1].descendant('p15:parentCm').attributes }, { authorId: '1', idx: '1' });
  const node = list.root.child('p:cm');
  const written = Date.parse(`${node.get('dt')}Z`) + node.descendant('p15:threadingInfo').number('timeZoneBias') * 60000;
  assert.equal(written, date.getTime(), 'universal time is the time written down plus the bias');
  const again = await reopen(deck);
  assert.deepEqual(said(again, again.slides[1].part), [['Zhi Kai', 'Add a picture & a label.\nBig one <here>', 'Vanessa Chan: 好的'], ['Zhi Kai', 'Second']]);
  assert.equal(Comments.commentsOf(again, again.slides[1].part)[0].date.getTime(), date.getTime());
  // Taking the last one away takes the list away too, and undo goes back to the first letter.
  Comments.rewriteComment(deck, part, other, 'Third');
  Comments.removeComment(deck, part, id);
  assert.deepEqual(said(deck, part), [['Zhi Kai', 'Third']]);
  Comments.removeComment(deck, part, other);
  assert.equal(part.relatedByType(Opc.REL.comments), null);
  sound(deck);
  while (deck.canUndo) deck.undo();
  assert.deepEqual(everyXml(deck), before);
});
// As PowerPoint for Microsoft 365 writes them.
function withModernComments() {
  const deck = Template.newFromStarter(Template.STARTERS[0]);
  const { part, id } = deck.slides[1];
  const creation = part.root.descendant('p14:creationId').get('val');
  const p188 = 'xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main"';
  const authors = deck.package.addXml('/ppt/authors.xml', Opc.TYPE.modernAuthors, Xml.fragment(`<p188:authorLst ${p188}><p188:author id="{E8A64ABA-B822-D93A-1829-32C11809D46F}" name="Ada" initials="AL" userId="ada@example.com" providerId="Windows Live"/></p188:authorLst>`));
  deck.presentationPart.relate(authors, Opc.REL.modernAuthors);
  const list = deck.package.addXml('/ppt/comments/modernComment_101_1.xml', Opc.TYPE.modernComments, Xml.fragment(`<p188:cmLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ${p188}><p188:cm id="{0B4BE8B0-B578-4C2F-B9E5-A882080696D3}" authorId="{E8A64ABA-B822-D93A-1829-32C11809D46F}" created="2026-07-24T08:10:07.838"><pc:sldMkLst xmlns:pc="http://schemas.microsoft.com/office/powerpoint/2013/main/command"><pc:docMk/><pc:sldMk cId="${creation}" sldId="${id}"/></pc:sldMkLst><p188:pos x="1524000" y="1016000"/><p188:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Tighten </a:t></a:r><a:r><a:rPr b="1"/><a:t>this</a:t></a:r></a:p><a:p><a:r><a:t>headline</a:t></a:r></a:p></p188:txBody></p188:cm></p188:cmLst>`));
  const relationId = part.relate(list, Opc.REL.modernComments);
  part.root.append(Xml.fragment(`<p:extLst><p:ext uri="{6950BFC3-D8DA-4A85-94F7-54DA5524770B}"><p188:commentRel ${p188} r:id="${relationId}"/></p:ext></p:extLst>`));
  part.touch();
  deck.settle();
  return { deck, part, first: '{0B4BE8B0-B578-4C2F-B9E5-A882080696D3}' };
}
test('comments: the newer kind keeps its threads, its state and what it is about', async () => {
  const { deck, part, first } = withModernComments();
  assert.deepEqual(said(deck, part), [['Ada', 'Tighten this\nheadline']]);
  assert.equal(Comments.commentsOf(deck, part)[0].date.toISOString(), '2026-07-24T08:10:07.838Z');
  assert.equal(Comments.commentKind(deck), 'modern');
  Comments.replyTo(deck, part, first, { text: 'Done', author: { name: 'Zhi Kai' } });
  const shape = shapesIn(deck.tree(part))[0];
  const about = Comments.addComment(deck, part, { text: 'Shorter?', author: { name: 'Zhi Kai' }, shape: shapeId(shape) });
  Comments.resolveComment(deck, part, first);
  const list = part.relatedByType(Opc.REL.modernComments);
  const [one, two] = list.root.all('p188:cm');
  assert.deepEqual(one.elements.map(node => node.name), ['pc:sldMkLst', 'p188:pos', 'p188:replyLst', 'p188:txBody'], 'the order the format asks for');
  assert.equal(one.get('status'), 'resolved');
  assert.deepEqual(two.child('ac:deMkLst').elements.map(node => node.name), ['pc:docMk', 'pc:sldMk', 'ac:spMk']);
  assert.equal(two.descendant('ac:spMk').get('id'), String(shapeId(shape)));
  const authors = deck.presentationPart.relatedByType(Opc.REL.modernAuthors).root.all('p188:author');
  assert.deepEqual(authors.map(node => [node.get('name'), node.get('providerId')]), [['Ada', 'Windows Live'], ['Zhi Kai', 'None']]);
  assert.equal(part.relatedByType(Opc.REL.comments), null, 'the two kinds are never mixed');
  sound(deck);
  const again = await reopen(deck);
  const threads = Comments.commentsOf(again, again.slides[1].part);
  assert.deepEqual(threads.map(thread => [thread.resolved, thread.shape, thread.replies.length]), [[true, null, 1], [false, String(shapeId(shape)), 0]]);
  // An answer opens a resolved thread again.
  Comments.replyTo(deck, part, first, { text: 'One more thing', author: { name: 'Ada' } });
  assert.equal(Comments.commentsOf(deck, part)[0].resolved, false);
  Comments.removeComment(deck, part, first);
  Comments.removeComment(deck, part, about);
  assert.equal(part.root.child('p:extLst'), null, 'the slide no longer names a list');
  sound(deck);
});
test('comments travel with their slide, also to a presentation with the other kind', async () => {
  const { deck, part, first } = withModernComments();
  Comments.replyTo(deck, part, first, { text: 'Done', author: { name: 'Zhi Kai' } });
  const [copy] = deck.duplicateSlides([part]);
  assert.deepEqual(said(deck, copy), said(deck, part));
  const ids = [part, copy].flatMap(slide => Comments.commentsOf(deck, slide).flatMap(thread => [thread.id, ...thread.replies.map(reply => reply.id)]));
  assert.equal(new Set(ids).size, 4, 'every copy has a number of its own');
  const mark = copy.relatedByType(Opc.REL.modernComments).root.descendant('pc:sldMk');
  assert.equal(mark.get('sldId'), String(deck.slides.find(slide => slide.part === copy).id));
  assert.equal(mark.get('cId'), copy.root.descendant('p14:creationId').get('val'));
  sound(deck);
  const other = Template.newDeck({ design: Template.DESIGNS[1] });
  other.addSlide(Template.layoutByType(other, 'title'));
  Comments.addComment(other, other.slides[0].part, { text: 'Classic', author: { name: 'Vanessa' } });
  const { importSlides } = await load('files');
  const [brought] = importSlides(other, deck, [part], 1);
  assert.equal(brought.relatedByType(Opc.REL.modernComments), null);
  assert.deepEqual(said(other, brought), said(deck, part));
  assert.equal(Comments.commentsOf(other, brought)[0].date.toISOString(), '2026-07-24T08:10:07.838Z');
  sound(other);
  sound(await reopen(other));
  Comments.removeAllComments(other, other.slides.map(slide => slide.part));
  assert.equal(Comments.hasComments(other), false);
  assert.equal(other.presentationPart.relatedByType(Opc.REL.commentAuthors), null, 'no names are left behind');
  sound(other);
});
test('comments: damaged answers never hide anything', () => {
  const deck = Template.newFromStarter(Template.STARTERS[0]);
  const { part } = deck.slides[0];
  const answer = (id, above) => `<p:cm authorId="7" idx="${id}"><p:text>${id}</p:text><p:extLst><p:ext uri="{C676402C-5697-4E1C-873F-D02D1690AC5C}"><p15:threadingInfo timeZoneBias="0"><p15:parentCm authorId="7" idx="${above}"/></p15:threadingInfo></p:ext></p:extLst></p:cm>`;
  part.relate(deck.package.addXml('/ppt/comments/comment1.xml', Opc.TYPE.comments, Xml.fragment(`<p:cmLst>${answer(1, 2)}${answer(2, 1)}${answer(3, 3)}${answer(4, 99)}${answer(5, 4)}<p:cm authorId="7" idx="4"/></p:cmLst>`)), Opc.REL.comments);
  const threads = Comments.commentsOf(deck, part);
  assert.deepEqual(threads.map(thread => [thread.text, thread.replies.map(reply => reply.text)]), [['1', []], ['2', []], ['3', []], ['4', ['5']], ['', []]]);
  assert.equal(threads[0].author.name, 'Someone');
  assert.equal(threads[0].date, null);
});

// ---- passwords -----------------------------------------------------------------------------
test('the hashes agree with the ones built into Node', () => {
  for (const [name, own] of [['sha1', 'SHA1'], ['sha256', 'SHA256'], ['sha384', 'SHA384'], ['sha512', 'SHA512']]) {
    for (const size of [0, 1, 55, 56, 63, 64, 111, 112, 127, 128, 1000]) { const bytes = new Uint8Array(size).map((_, index) => (index * 31 + size) & 255); assert.equal(Buffer.from(Hash.HASHES[own].of(bytes)).toString('hex'), nodeCrypto.createHash(name).update(bytes).digest('hex'), `${name} of ${size}`); }
    let slow = nodeCrypto.createHash(name).update('start').digest();
    const first = new Uint8Array(slow);
    for (let turn = 0; turn < 300; turn += 1) { const count = Buffer.alloc(4); count.writeUInt32LE(turn); slow = nodeCrypto.createHash(name).update(count).update(slow).digest(); }
    assert.equal(Buffer.from(Hash.HASHES[own].spin(first, 300)).toString('hex'), slow.toString('hex'), `${name} over and over`);
  }
});
test('a file locked by another program opens with its password only', async () => {
  const bytes = new Uint8Array(fs.readFileSync(path.join(root, 'tools/fixtures/ppt-locked.pptx')));
  assert.ok(Crypt.isLocked(bytes));
  assert.equal(Crypt.isLocked(oldFile), false, 'an old .ppt is the same kind of container, but not locked');
  const { openBytes } = await load('files');
  const asked = [];
  const tries = ['open sesame 5', 'Open sesame 5'];
  const { deck, lock } = await openBytes(bytes, { askPassword: again => { asked.push(again); return tries.shift(); } });
  assert.deepEqual(asked, [false, true], 'the second time it says that the first was wrong');
  assert.deepEqual(slideWords(deck)[0][0], 'A locked lesson');
  assert.ok(lock, 'it will be locked again when it is saved');
  assert.equal(await openBytes(bytes, { askPassword: () => null }), null, 'no password, no file');
});
test('locking writes what Office writes', async () => {
  const deck = Template.newFromStarter(Template.STARTERS[0]);
  const plain = await deck.package.save();
  const lock = await Crypt.Lock.make('pässwörd 密码');
  const bytes = await lock.close(plain);
  assert.ok(Crypt.isLocked(bytes));
  assert.ok(!Buffer.from(bytes).includes('ppt/slides'), 'nothing of the file can be read');
  assert.deepEqual(await Crypt.unlock(bytes, 'pässwörd 密码'), plain);
  await assert.rejects(Crypt.unlock(bytes, 'pässwörd'), { name: 'WrongPassword' });
  // Read with nothing but Node's own functions, step by step as Microsoft describes it.
  const { CompoundFile } = await load('cfb');
  const box = new CompoundFile(bytes);
  const info = Buffer.from(box.stream('EncryptionInfo')).subarray(8).toString('utf8');
  const secret = Buffer.from(box.stream('EncryptedPackage'));
  const get = (tag, name) => new RegExp(`<${tag}[^>]*\\b${name}="([^"]*)"`).exec(info)[1];
  const b64 = (tag, name) => Buffer.from(get(tag, name), 'base64');
  const sha = (...pieces) => nodeCrypto.createHash('sha512').update(Buffer.concat(pieces)).digest();
  const count = value => { const four = Buffer.alloc(4); four.writeUInt32LE(value); return four; };
  const open = (key, iv, data) => { const cipher = nodeCrypto.createDecipheriv('aes-256-cbc', key, iv).setAutoPadding(false); return Buffer.concat([cipher.update(data), cipher.final()]); };
  let strong = sha(b64('p:encryptedKey', 'saltValue'), Buffer.from('pässwörd 密码', 'utf16le'));
  for (let turn = 0; turn < Number(get('p:encryptedKey', 'spinCount')); turn += 1) strong = sha(count(turn), strong);
  const key = open(sha(strong, Buffer.from('146e0be7abacd0d6', 'hex')).subarray(0, 32), b64('p:encryptedKey', 'saltValue'), b64('p:encryptedKey', 'encryptedKeyValue'));
  const salt = b64('keyData', 'saltValue');
  const pieces = [];
  for (let at = 8, piece = 0; at < secret.length; at += 4096, piece += 1) pieces.push(open(key, sha(salt, count(piece)).subarray(0, 16), secret.subarray(at, at + 4096)));
  assert.deepEqual(new Uint8Array(Buffer.concat(pieces).subarray(0, secret.readUInt32LE(0))), plain);
  const sealKey = open(key, sha(salt, Buffer.from('5fb2ad010cb9e1f6', 'hex')).subarray(0, 16), b64('dataIntegrity', 'encryptedHmacKey'));
  const seal = open(key, sha(salt, Buffer.from('a0677f02b22c8433', 'hex')).subarray(0, 16), b64('dataIntegrity', 'encryptedHmacValue'));
  assert.deepEqual(nodeCrypto.createHmac('sha512', sealKey).update(secret).digest(), seal, 'the seal over the whole file is right');
});
test('the way Office 2007 locked files is read too', async () => {
  // Locked here with Node's own functions, step by step as Microsoft describes it.
  const plain = await Template.newFromStarter(Template.STARTERS[0]).package.save();
  const sha = (...pieces) => nodeCrypto.createHash('sha1').update(Buffer.concat(pieces)).digest();
  const count = value => { const four = Buffer.alloc(4); four.writeUInt32LE(value); return four; };
  const salt = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
  let strong = sha(salt, Buffer.from('Secret', 'utf16le'));
  for (let turn = 0; turn < 50000; turn += 1) strong = sha(count(turn), strong);
  strong = sha(strong, count(0));
  const block = value => { const bytes = Buffer.alloc(64, value); strong.forEach((byte, index) => { bytes[index] ^= byte; }); return sha(bytes); };
  const key = Buffer.concat([block(0x36), block(0x5c)]).subarray(0, 16);
  const lock = data => { const cipher = nodeCrypto.createCipheriv('aes-128-ecb', key, null).setAutoPadding(false); return Buffer.concat([cipher.update(Buffer.concat([data, Buffer.alloc((16 - data.length % 16) % 16)])), cipher.final()]); };
  const check = Buffer.from('0f0e0d0c0b0a09080706050403020100', 'hex');
  const name = Buffer.from('Microsoft Enhanced RSA and AES Cryptographic Provider\0', 'utf16le');
  const header = Buffer.concat([count(0x24), count(0), count(0x660e), count(0x8004), count(128), count(0x18), count(0), count(0), name]);
  const info = Buffer.concat([Buffer.from([4, 0, 2, 0]), count(0x24), count(header.length), header, count(16), salt, lock(check), count(20), lock(sha(check))]);
  const { writeCompoundFile } = await load('cfb');
  const size = Buffer.alloc(8);
  size.writeUInt32LE(plain.length);
  const bytes = writeCompoundFile({ EncryptionInfo: new Uint8Array(info), EncryptedPackage: new Uint8Array(Buffer.concat([size, lock(Buffer.from(plain))])) });
  assert.deepEqual(await Crypt.unlock(bytes, 'Secret'), plain);
  await assert.rejects(Crypt.unlock(bytes, 'secret'), { name: 'WrongPassword' });
});

test('a PowerPoint 97 to 2003 file becomes a modern presentation', async () => {
  const deck = await Tmp97.convertPpt(oldFile);
  sound(deck);
  const words = slideWords(deck);
  assert.equal(words.length, 7);
  assert.equal(words[0][0], 'Topic of the lesson');
  assert.match(words[1][1], /^Explain the main idea in your own words\nUse the key words correctly/);
  assert.equal(deck.notesText(deck.slides[1].part), 'Ask who has seen a root.');
  const table = [...allShapes(deck.tree(deck.slides[3].part))].map(shape => Table.tableOf(shape)).find(Boolean);
  assert.ok(table, 'a table drawn from boxes and lines is a table again');
  assert.equal(new Table.TableGrid(table).columnCount, 3);
  assert.equal(placeholderOf(shapesIn(deck.tree(deck.slides[1].part))[0]).get('type'), 'title');
  const again = await reopen(deck);
  assert.deepEqual(slideWords(again), words);
});
test('damaged and locked old files say what is wrong', async () => {
  await assert.rejects(Tmp97.convertPpt(oldFile.slice(0, 700)), /could not be found|no slides|not an Office file/);
  await assert.rejects(Tmp97.convertPpt(new Uint8Array(2000)), /not an Office file/);
  // Any damage ends in a message or in a presentation, never in an endless loop.
  for (let seed = 1; seed < 25; seed += 1) { const bad = oldFile.slice(); for (let index = 0; index < 60; index += 1) bad[(seed * 7919 + index * 104729) % bad.length] = (seed * index) & 255; const warn = console.warn; console.warn = () => {}; try { sound(await Tmp97.convertPpt(bad)); } catch (error) { assert.ok(error.message); } finally { console.warn = warn; } }
});
test('old shape handles turn into the new ones', () => {
  assert.equal(Shapes97.presetOf(66), 'leftArrow');
  assert.deepEqual(Shapes97.adjustmentsOf(13, [16200, 5400], 200, 100), { adj1: 50000, adj2: 50000 });
  assert.deepEqual(Shapes97.adjustmentsOf(2, [3600], 200, 100), { adj: 16667 });
  assert.deepEqual(Shapes97.adjustmentsOf(61, [1400, 25920], 100, 100), { adj1: -43519, adj2: 70000 });
});
test('comments in a file of 2002 or 2003 come across', () => {
  const record = (type, instance, body, version = 0) => { const bytes = Buffer.alloc(8 + body.length); bytes.writeUInt16LE((instance << 4) | version, 0); bytes.writeUInt16LE(type, 2); bytes.writeUInt32LE(body.length, 4); body.copy(bytes, 8); return bytes; };
  const wide = text => Buffer.from(text, 'utf16le');
  const facts = Buffer.alloc(28);
  [1, 0, 2008, 8, 1, 4, 15, 27, 14, 875].forEach((value, index) => facts.writeUInt16LE(value, index * 2));
  facts.writeInt32LE(576, 20);
  facts.writeInt32LE(288, 24);
  const comment = record(0x2ee0, 0, Buffer.concat([record(0x0fba, 0, wide('Zhi Kai')), record(0x0fba, 1, wide('Hello')), record(0x0fba, 2, wide('ZK')), record(0x2ee1, 0, facts)]), 15);
  const slide = record(0x03ee, 0, record(0x1388, 0, record(0x138a, 0, Buffer.concat([record(0x0fba, 0, wide('___PPT10')), record(0x138b, 0, comment)]), 15), 15), 15);
  const bytes = new Uint8Array(slide);
  const [remark, ...rest] = Read97.readRemarks(new Read97.Rec({ bytes, view: new DataView(bytes.buffer) }, 0, bytes.length));
  assert.equal(rest.length, 0);
  assert.deepEqual({ ...remark, date: null }, { name: 'Zhi Kai', text: 'Hello', initials: 'ZK', date: null, x: 576, y: 288 });
  assert.equal(remark.date.getTime(), new Date(2008, 7, 4, 15, 27, 14, 875).getTime());
});

// ---- the Photo editor's rules (photo-core.mjs) -----------------------------------------------
const Photo = await load('photo-core');
const Icons = await load('icons');

test('photo editor: every tool and action has a name, a helper text, an icon, and the asked-for tools are there', () => {
  for (const id of ['marquee', 'ellipse-marquee', 'lasso', 'polygon-lasso', 'wand', 'bucket', 'clone', 'history', 'brush', 'eraser', 'crop', 'gradient', 'text']) assert.ok(Photo.ITEM[id], `${id} is a tool`);
  for (const item of Photo.ITEMS) {
    assert.ok(item.name && item.help.length > 20, `${item.id} explains itself`);
    assert.ok(Icons.hasIcon(item.icon), `${item.id} has the icon ${item.icon}`);
  }
  assert.equal(new Set(Photo.ITEMS.map(item => item.id)).size, Photo.ITEMS.length, 'ids are unique');
});
test('photo editor: the usual shortcuts never clash, and a key given to one item leaves the other', () => {
  const prefs = Photo.readPrefs(null);
  const shortcuts = Photo.shortcutsOf(prefs);
  const used = Object.values(shortcuts).filter(Boolean);
  assert.equal(new Set(used).size, used.length);
  assert.equal(shortcuts.wand, 'w');
  assert.equal(shortcuts.clone, 's');
  assert.equal(shortcuts.history, 'y');
  assert.equal(shortcuts.bucket, 'g');
  const { prefs: next, bumped } = Photo.assignShortcut(prefs, 'flatten', 'B');
  assert.equal(bumped, 'brush');
  assert.equal(Photo.shortcutsOf(next).flatten, 'b');
  assert.equal(Photo.shortcutsOf(next).brush, '');
  assert.equal(Photo.keyMap(next).get('b'), 'flatten');
  // Ctrl+Y still redoes, as an extra key, while nothing else has it.
  assert.equal(Photo.keyMap(prefs).get('mod+y'), 'redo');
});
test('photo editor: suggested shortcuts are free, and never a key the browser keeps', () => {
  const prefs = Photo.readPrefs(null);
  const { prefs: all, given } = Photo.suggestAll(prefs);
  assert.ok(given.length > 5);
  const shortcuts = Photo.shortcutsOf(all);
  assert.ok(Object.values(shortcuts).every(Boolean), 'everything has one now');
  const used = Object.values(shortcuts);
  assert.equal(new Set(used).size, used.length, 'no two items share one');
  for (const combo of used) assert.ok(!Photo.RESERVED.has(combo), combo);
  // An item keeps the key it suggests itself when that is free; else the first letter of its name.
  assert.equal(Photo.suggestShortcut('wand', new Set()), 'w');
  assert.equal(Photo.suggestShortcut('wand', new Set(['w'])), 'm', 'the first letter of Magic');
  assert.equal(Photo.suggestShortcut('wand', new Set(['w', 'm'])), 'a');
  assert.ok(Photo.suggestShortcut('trim', new Set()).startsWith('mod+'));
});
test('photo editor: hidden icons and the shortcut bar are kept, in order, and old or unknown ids are dropped', () => {
  let prefs = Photo.readPrefs({ hidden: ['lasso', 'nothing'], bar: ['undo', 'clone', 'nothing', 'undo'], keys: { brush: 'Shift+Ctrl+B', ghost: 'q' } });
  assert.deepEqual(prefs.hidden, ['lasso']);
  assert.deepEqual(prefs.bar, ['undo', 'clone']);
  assert.deepEqual(prefs.keys, { brush: 'mod+shift+b' });
  prefs = Photo.toggleBar(prefs, 'wand', true, 1);
  assert.deepEqual(prefs.bar, ['undo', 'wand', 'clone']);
  prefs = Photo.moveOnBar(prefs, 'undo', 2);
  assert.deepEqual(prefs.bar, ['wand', 'clone', 'undo']);
  prefs = Photo.toggleHidden(prefs, 'lasso');
  assert.deepEqual(prefs.hidden, []);
  assert.deepEqual(Photo.readPrefs(null).bar, Photo.DEFAULT_BAR);
});
test('photo editor: key presses read the same on every keyboard layout', () => {
  assert.equal(Photo.comboOf({ key: 'W', code: 'KeyW', shiftKey: true }), 'shift+w');
  assert.equal(Photo.comboOf({ key: 'z', code: 'KeyZ', ctrlKey: true }), 'mod+z');
  assert.equal(Photo.comboOf({ key: 'z', code: 'KeyZ', metaKey: true }, true), 'mod+z');
  assert.equal(Photo.comboOf({ key: '{', code: 'BracketLeft', shiftKey: true }), 'shift+[');
  assert.equal(Photo.comboOf({ key: 'Shift', code: 'ShiftLeft', shiftKey: true }), null);
  assert.equal(Photo.comboLabel('mod+shift+i', false), 'Ctrl+Shift+I');
  assert.equal(Photo.comboLabel('mod+shift+i', true), '⇧⌘I');
});
test('photo editor: the magic wand and the fill find touching pixels of a like colour', () => {
  // 5 × 3: red on the left two columns, a blue wall, red again on the right.
  const width = 5; const height = 3;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) { const at = (y * width + x) * 4; const blue = x === 2; data.set(blue ? [0, 0, 255, 255] : [250 - x, 0, 0, 255], at); }
  const touching = Photo.floodMask(data, width, height, 0, 1, { tolerance: 10 });
  assert.deepEqual([...touching].map(v => (v ? 1 : 0)).join(''), '110001100011000');
  const everywhere = Photo.floodMask(data, width, height, 0, 1, { tolerance: 10, contiguous: false });
  assert.deepEqual([...everywhere].map(v => (v ? 1 : 0)).join(''), '110111101111011');
  const strict = Photo.floodMask(data, width, height, 0, 0, { tolerance: 0 });
  assert.deepEqual([...strict].map(v => (v ? 1 : 0)).join(''), '100001000010000');
  assert.deepEqual(Photo.maskBounds(touching, width, height), { x: 0, y: 0, width: 2, height: 3 });
  assert.equal(Photo.maskEdges(touching, width, height).length, 4, 'one box: four joined edges');
  const both = Photo.combineMasks(touching, everywhere, 'intersect');
  assert.deepEqual([...both], [...touching]);
  assert.deepEqual([...Photo.combineMasks(everywhere, touching, 'subtract')].map(v => (v ? 1 : 0)).join(''), '000110001100011');
  assert.deepEqual([...Photo.growMask(new Uint8Array([0, 0, 0, 0, 255, 0, 0, 0, 0]), 3, 3)].map(v => (v ? 1 : 0)).join(''), '010111010');
});
test('photo editor: adjustments change colours and leave clear pixels clear', () => {
  const pixel = () => new Uint8ClampedArray([200, 100, 50, 255, 10, 20, 30, 0]);
  assert.deepEqual([...Photo.invert(pixel())].slice(0, 4), [55, 155, 205, 255]);
  const grey = Photo.greys(pixel());
  assert.equal(grey[0], grey[1]); assert.equal(grey[1], grey[2]);
  assert.deepEqual([...Photo.threshold(pixel(), 128)].slice(0, 3), [0, 0, 0]);
  assert.deepEqual([...Photo.hueSaturation(pixel(), 0, -100, 0)].slice(0, 3).every((v, i, all) => v === all[0]), true);
  const turned = Photo.hueSaturation(pixel(), 120, 0, 0);
  assert.ok(turned[1] > turned[0], 'red-orange turns green');
  assert.deepEqual([...Photo.levels(new Uint8ClampedArray([50, 100, 200, 255]), 50, 200, 1)], [0, 85, 255, 255]);
  const blurred = Photo.boxBlur(new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 0, 255, 0, 0, 255]), 3, 1, 1, 1);
  assert.equal(blurred[0], 255, 'a clear neighbour does not darken the colour');
  const turnedRound = Photo.rotatePixels(new Uint8ClampedArray([1, 0, 0, 255, 2, 0, 0, 255]), 2, 1, true);
  assert.deepEqual([turnedRound.width, turnedRound.height, turnedRound.data[0], turnedRound.data[4]], [1, 2, 1, 2]);
  assert.deepEqual(Photo.workingSize(8000, 4000), { width: 4096, height: 2048, scale: 0.512 });
});
