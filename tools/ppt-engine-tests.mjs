// Polymath Slides (/ppt): the file engine, without a browser.
//   • a file that is opened and saved keeps everything, also what the app does not know;
//   • designs, starters, tables, charts, equations, links, transitions and animations
//     are written the way PowerPoint reads them, and undo puts back every letter;
//   • diagrams are ordinary shapes that stay in their frame, and are read back with the
//     words typed on the slide; SmartArt becomes shapes, or points for a diagram;
//   • a PowerPoint 97 to 2003 file (.ppt) becomes a modern presentation;
//   • the version stamps, the import map and the offline list are in step.
// Run: node --test tools/ppt-engine-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...names) => path.join(root, 'ppt', ...names);
const read = (...names) => fs.readFileSync(at(...names), 'utf8');
const load = name => import(`../ppt/js/${name}.mjs`);
const [Decks, Template, Text, Table, Chart, Xml, Zip, Opc, Commands, Transition, Animation, Links, Math_, Color, Tmp97, Shapes97, Diagrams] = await Promise.all(['deck', 'template', 'text', 'table', 'chart', 'xml', 'zip', 'opc', 'commands', 'transition', 'animation', 'links', 'math', 'color', 'ppt97', 'ppt97-shapes', 'diagrams'].map(load));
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
