// Polymath Slides (/ppt): bullets and numbered lists, without a browser.
//   • the space after the bullet is the clear space, measured from the widest mark, and the
//     bullet itself stays put; nested lists go along;
//   • levels, numbers to start at, colour, size, font and pictures are written the way and in
//     the order PowerPoint reads them;
//   • a real file with a list of its own keeps every other letter when the list changes,
//     through saving and opening again, and undo puts everything back.
// Run: node --test tools/ppt-lists-tests.mjs      (PPT_LISTS_SAMPLE=file.pptx keeps a sample)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const load = name => import(`../ppt/js/${name}.mjs`);
const [Decks, Template, Text, Xml, Commands, Lists, Styles, Schema] = await Promise.all(['deck', 'template', 'text', 'xml', 'commands', 'lists', 'styles', 'schema'].map(load));
const { Deck, shapesIn } = Decks;
const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const PIXEL = 9525;
const CM = 360000;
// Every sign is half as wide as it is tall, so the sums can be done by hand.
const measure = line => (line.label === null ? 0 : line.kind === 'picture' ? line.look.size : [...line.label].length * line.look.size * 0.5);

function box(paragraphs, { size = 18 } = {}) {
  const deck = Template.newFromStarter ? Template.newDeck ? Template.newDeck() : Template.newFromStarter(Template.STARTERS[0]) : null;
  const part = deck.addSlide(Template.layoutByType(deck, 'blank'));
  const shape = Commands.createTextBox(deck, part, { x: 914400, y: 914400, width: 6096000, height: 3000000 }, { text: 'x' });
  const body = shape.child('p:txBody');
  body.remove('a:p');
  for (const [text, properties = ''] of paragraphs) body.append(Xml.fragment(`<a:p ${A}>${properties}${text ? `<a:r><a:rPr lang="en-GB" sz="${size * 100}"/><a:t>${text}</a:t></a:r>` : `<a:endParaRPr lang="en-GB" sz="${size * 100}"/>`}</a:p>`));
  return tools(deck, part, shape);
}
function tools(deck, part, shape) {
  const body = () => shape.child('p:txBody');
  const styles = () => new Styles.SlideContext(deck, part).textStyles(shape, body());
  const read = () => Lists.readLines(body(), styles());
  const own = () => body().all('a:p').map(node => { const properties = node.child('a:pPr'); return properties ? [Number(properties.get('marL', 'NaN')), Number(properties.get('indent', 'NaN'))] : null; });
  const change = action => deck.edit('List', () => { action(read(), read); part.touch(); });
  return { deck, part, shape, body, styles, read, own, change, labels: () => read().map(line => (line.kind === 'none' ? '' : line.label)) };
}
const inOrder = node => { const ranks = node.elements.map(child => Schema.ORDER.paragraph.indexOf(child.name)); assert.ok(ranks.every((rank, index) => rank >= 0 && (!index || rank > ranks[index - 1])), `order: ${node.elements.map(child => child.name)}`); };
const everyOrder = given => { for (const paragraph of given.body().all('a:p')) if (paragraph.child('a:pPr')) inOrder(paragraph.child('a:pPr')); };
const all = lines => lines.map(line => line.index);

test('letters in a plain text box: a), b), c) with room before the words', () => {
  const given = box([['Water'], ['Light'], ['Air']]);
  given.change((lines, read) => Lists.setMarks(lines, all(lines), { scheme: 'alphaLcParenR', font: '+mj-lt' }, read, measure));
  assert.deepEqual(given.labels(), ['a)', 'b)', 'c)']);
  assert.deepEqual(given.own(), [[342900, -342900], [342900, -342900], [342900, -342900]]);
  everyOrder(given);
});
test('the space after the bullet is the clear space, and the bullet stays where it is', () => {
  const given = box([['Water'], ['Light']]);
  given.change((lines, read) => Lists.setMarks(lines, all(lines), { scheme: 'alphaLcParenR' }, read, measure));
  given.change(lines => Lists.setEdge(lines, all(lines), CM));
  given.change(lines => Lists.setGap(lines, all(lines), 2 * CM, measure));
  // 18 pt = 24 px; "a)" is two signs of 12 px.
  const hang = 24 * PIXEL + 2 * CM;
  assert.deepEqual(given.own(), [[CM + hang, -hang], [CM + hang, -hang]]);
  assert.equal(Lists.gapOf(given.read(), [0, 1], measure), 2 * CM);
  assert.equal(Lists.edgeOf(given.read(), [0, 1]), CM);
  given.change(lines => Lists.setGap(lines, all(lines), 0, measure));
  assert.deepEqual(given.own()[0], [CM + 24 * PIXEL, -24 * PIXEL], 'no space at all still keeps the lines of a sentence in step');
});
test('the widest number decides, so the sentences of 9. and 10. start in one line', () => {
  const given = box(Array.from({ length: 11 }, (_, index) => [`Point ${index + 1}`]));
  given.change((lines, read) => Lists.setMarks(lines, all(lines), { scheme: 'arabicPeriod' }, read, measure));
  given.change(lines => Lists.setGap(lines, all(lines), CM, measure));
  assert.equal(new Set(given.own().map(String)).size, 1);
  assert.equal(given.own()[0][0], 36 * PIXEL + CM);
});
test('a nested list goes along with the words above it', () => {
  const nested = '<a:pPr marL="742950" lvl="1" indent="-285750"><a:buFont typeface="Arial"/><a:buChar char="–"/></a:pPr>';
  const top = '<a:pPr marL="285750" indent="-285750"><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>';
  const given = box([['One', top], ['Under one', nested], ['Two', top]]);
  given.change(lines => Lists.setGap(lines, all(lines), CM, measure));
  const hang = 12 * PIXEL + CM;
  assert.deepEqual(given.own(), [[hang, -hang], [742950 - 285750 + (hang - 285750) + hang, -hang], [hang, -hang]]);
  // Moved together, they keep their distances.
  const before = given.read().map(line => line.edge);
  given.change(lines => Lists.setEdge(lines, all(lines), 2 * CM));
  assert.deepEqual(given.read().map(line => line.edge), before.map(edge => edge + 2 * CM));
  given.change(lines => Lists.setEdge(lines, [1], 0));
  assert.deepEqual(given.read().map(line => line.edge), [2 * CM, 0, 2 * CM]);
});
test('which lines belong to one list', () => {
  const at = (level, bullet) => `<a:pPr lvl="${level}">${bullet}</a:pPr>`;
  const number = '<a:buAutoNum type="arabicPeriod"/>';
  const dot = '<a:buChar char="•"/>';
  const none = '<a:buNone/>';
  const given = box([['Title', at(0, none)], ['1', at(0, number)], ['1a', at(1, dot)], ['', at(0, none)], ['2', at(0, number)], ['2a', at(1, dot)], ['Words between', at(0, none)], ['1 again', at(0, number)]]);
  const lines = given.read();
  assert.deepEqual(Lists.listAround(lines, 1), [1, 4]);
  assert.deepEqual(Lists.listAround(lines, 2), [2]);
  assert.deepEqual(Lists.listAround(lines, 7), [7]);
  assert.deepEqual(Lists.chooseLines(lines, { from: 2, to: 2 }, 'level'), [2, 5]);
  assert.deepEqual(Lists.chooseLines(lines, { from: 2, to: 4 }, 'lines'), [2, 3, 4]);
  assert.equal(Lists.chooseLines(lines, { from: 2, to: 4 }, 'all').length, 8);
  assert.deepEqual(given.labels(), ['', '1.', '•', '', '2.', '•', '', '1.']);
  const dots = box([['Title'], ['One', at(0, dot)], ['Two', at(0, dot)], ['Plain'], ['Three', at(0, dot)]]).read();
  assert.deepEqual(Lists.listAround(dots, 1), [1, 2], 'ordinary lines are no part of a list of bullets');
  // Going on from the list above, past the words between.
  assert.equal(Lists.numberAfterAbove(lines, [7]), 3);
  given.change(now => Lists.numberFrom(now, [7], 3));
  assert.equal(given.labels()[7], '3.');
  assert.equal(Lists.numberAfterAbove(lines, [1]), null);
});
test('starting at another number renumbers the rest of the list too', () => {
  const given = box([['A'], ['B'], ['C'], ['D']]);
  given.change((lines, read) => Lists.setMarks(lines, all(lines), { scheme: 'alphaLcParenR' }, read, measure));
  given.change(lines => Lists.numberFrom(lines, all(lines), 5));
  assert.deepEqual(given.labels(), ['e)', 'f)', 'g)', 'h)']);
  // Another style keeps the start.
  given.change((lines, read) => Lists.setMarks(lines, all(lines), { scheme: 'romanLcParenBoth' }, read, measure));
  assert.deepEqual(given.labels(), ['(v)', '(vi)', '(vii)', '(viii)']);
  given.change(lines => Lists.numberFrom(lines, [2], 1));
  assert.deepEqual(given.labels(), ['(v)', '(vi)', '(i)', '(ii)']);
  given.change(lines => Lists.numberFrom(lines, [0], 1));
  assert.equal(given.body().descendant('a:buAutoNum').has('startAt'), false, 'starting at 1 is not written');
});
test('a mark too wide for its room gets more, and never less than it had', () => {
  const given = box([['A'], ['B'], ['C']], { size: 40 });
  given.change((lines, read) => Lists.setMarks(lines, all(lines), { scheme: 'romanLcParenBoth' }, read, measure));
  const [line] = given.read();
  assert.ok(line.hang > measure(given.read()[2]) * PIXEL, 'the widest, (iii), fits');
  assert.equal(new Set(given.own().map(String)).size, 1);
  const wide = given.own();
  given.change((lines, read) => Lists.setMarks(lines, all(lines), { character: '•', font: 'Arial' }, read, measure));
  assert.deepEqual(given.own(), wide);
});
test('in and out a level: a list keeps the space it was given, and comes back the same', () => {
  const given = box([['One'], ['Two']]);
  given.change((lines, read) => Lists.setMarks(lines, all(lines), { character: '✓', font: 'Arial' }, read, measure));
  given.change(lines => Lists.setGap(lines, all(lines), CM, measure));
  const before = given.own();
  const step = by => given.change(lines => { const styles = given.styles(); Lists.stepLevel(Lists.ownProperties(lines[1].paragraph), lines[1].style, styles, by); });
  step(1);
  assert.equal(given.read()[1].level, 1);
  assert.deepEqual(given.own()[1], [before[1][0] + 457200, before[1][1]], 'the bullet still hangs in front of its words');
  step(-1);
  assert.deepEqual(given.own(), before);
  step(-1);
  assert.deepEqual(given.own(), before, 'there is nothing further out');
});
test('a list of the design moves by the design and keeps nothing of its own', () => {
  const deck = Template.newFromStarter(Template.STARTERS[0]);
  const part = deck.addSlide(Template.layoutByType(deck, 'obj'));
  const shape = shapesIn(deck.tree(part)).find(item => new Styles.SlideContext(deck, part).textStyles(item, item.child('p:txBody')).base(0).bullet.kind === 'char');
  assert.ok(shape, 'a box with bullets of its own');
  Text.setBodyText(shape.child('p:txBody'), 'One\nTwo');
  const given = tools(deck, part, shape);
  const step = by => given.change(lines => { Lists.stepLevel(Lists.ownProperties(lines[1].paragraph), lines[1].style, given.styles(), by); });
  step(1);
  assert.deepEqual([...Object.entries(given.body().all('a:p')[1].child('a:pPr').attributes)], [['lvl', '1']]);
  step(-1);
  // With a gap of its own the gap travels.
  given.change(lines => Lists.setGap(lines, all(lines), CM, measure));
  const { hang, edge } = given.read()[1];
  step(1);
  assert.equal(given.read()[1].hang, hang);
  assert.equal(given.read()[1].edge - edge, given.styles().base(1).marginLeft - given.styles().base(0).marginLeft);
  given.change((lines, read) => Lists.resetLook(lines, all(lines), given.styles(), read, measure));
  assert.ok(given.body().all('a:p').every(node => !node.child('a:pPr') || (!node.child('a:pPr').has('marL') && !node.child('a:pPr').has('indent'))));
});
test('colour, size, font and the space between points', () => {
  const given = box([['One', '<a:pPr marL="285750" indent="-285750"><a:spcBef><a:spcPct val="20000"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/><a:tabLst><a:tab pos="914400" algn="l"/></a:tabLst></a:pPr>'], ['Plain']]);
  assert.equal(Lists.pointSpace(given.read()[0]), 18 * 0.2 * 1.2);
  given.change(lines => { Lists.setMarkColour(lines, all(lines), { scheme: 'accent2' }); Lists.setMarkSize(lines, all(lines), 150); Lists.setPointSpace(lines, all(lines), 12); });
  const [first, second] = given.body().all('a:p');
  assert.equal(first.path('a:pPr/a:buClr/a:schemeClr').get('val'), 'accent2');
  assert.equal(first.path('a:pPr/a:buSzPct').get('val'), '150000');
  assert.equal(Lists.markPercent(given.read()[0]), 150);
  assert.equal(given.read()[0].look.size, 36);
  assert.equal(Lists.pointSpace(given.read()[0]), 12);
  assert.ok(first.path('a:pPr/a:tabLst'), 'tab stops are kept');
  assert.deepEqual(second.child('a:pPr').elements.map(node => node.name), ['a:spcBef', 'a:spcAft'], 'a line without a bullet only gets the spacing');
  everyOrder(given);
  given.change(lines => { Lists.setMarkColour(lines, all(lines), null); Lists.setMarkSize(lines, all(lines), null); });
  assert.ok(first.path('a:pPr/a:buClrTx') && first.path('a:pPr/a:buSzTx'));
  given.change((lines, read) => Lists.setMarks(lines, [0], { scheme: 'arabicPeriod', font: '+mj-lt' }, read, measure));
  given.change(lines => Lists.setMarkFont(lines, [0], null));
  given.change((lines, read) => Lists.setMarks(lines, [0], { scheme: 'alphaLcParenR', font: '+mj-lt' }, read, measure));
  assert.ok(first.path('a:pPr/a:buFontTx') && !first.path('a:pPr/a:buFont'), 'another number style keeps the font of the words');
  everyOrder(given);
});
test('a picture for a bullet is a real picture in the file', async () => {
  const given = box([['One'], ['Two']]);
  const bytes = fs.readFileSync(new URL('../ppt/assets/app-icons/icon-192.png', import.meta.url));
  given.change((lines, read) => { const blip = Commands.pictureBlip(given.deck, given.part, { bytes: new Uint8Array(bytes), extension: 'png', type: 'image/png' }); Lists.setMarks(lines, all(lines), { blip }, read, measure); });
  const again = await Deck.open(await given.deck.package.save());
  const part = again.slides.at(-1).part;
  const blips = [...part.root.descendants('a:buBlip')];
  assert.equal(blips.length, 2);
  assert.deepEqual(part.related(blips[1].child('a:blip').get('r:embed')).bytes, new Uint8Array(bytes));
});
test('a list made in PowerPoint: only what was asked for changes, through saving and undo', async () => {
  const made = '<a:pPr marL="514350" marR="0" lvl="0" indent="-514350" algn="just" fontAlgn="base"><a:lnSpc><a:spcPct val="110000"/></a:lnSpc><a:spcBef><a:spcPts val="600"/></a:spcBef><a:buClr><a:srgbClr val="C00000"><a:lumMod val="75000"/></a:srgbClr></a:buClr><a:buSzPts val="2400"/><a:buFont typeface="Wingdings" panose="05000000000000000000" pitchFamily="2" charset="2"/><a:buChar char="&#167;"/><a:tabLst><a:tab pos="1828800" algn="dec"/></a:tabLst><a:defRPr/><a:extLst><a:ext uri="{5A1B}"><x:own xmlns:x="urn:own" keep="me"/></a:ext></a:extLst></a:pPr>';
  const first = box([['Evaporation', made], ['Condensation', made]]);
  const file = await first.deck.package.save();
  const open = async source => { const deck = await Deck.open(source); const { part } = deck.slides.at(-1); return tools(deck, part, shapesIn(deck.tree(part)).at(-1)); };
  const texts = given => new Map([...given.deck.package.parts.values()].map(part => [part.name, part.isXml ? Xml.serializeXml(part.root) : Buffer.from(part.bytes).toString('base64')]));
  const given = await open(file);
  const before = texts(given);
  assert.deepEqual(given.labels(), ['▪', '▪'], 'the Wingdings square is known');
  given.change(lines => Lists.setGap(lines, all(lines), CM, measure));
  const now = given.own()[0];
  const again = await open(await given.deck.package.save());
  const after = texts(again);
  assert.deepEqual(given.own(), again.own());
  for (const [name, text] of before) {
    if (name === given.part.name) assert.equal(after.get(name), text.replaceAll('marL="514350"', `marL="${now[0]}"`).replaceAll('indent="-514350"', `indent="${now[1]}"`), 'the slide differs in those two numbers alone');
    else if (!/docProps/.test(name)) assert.equal(after.get(name), text, `${name} is untouched`);
  }
  given.deck.undo();
  assert.deepEqual(texts(given), before);
});
test('a sample for other programs to read', async () => {
  const samples = [['alphaLcParenR', 0.2], ['alphaLcParenR', 1.5], ['romanLcParenBoth', 0.5]];
  const given = box(samples.flatMap(([scheme, gap]) => [[`${scheme} ${gap} cm: Water is lost from the leaves, so the plant takes in more through its roots until the soil is dry.`], ['Second']]));
  given.change((lines, read) => {
    samples.forEach(([scheme, gap], index) => { const own = [index * 2, index * 2 + 1]; Lists.setMarks(read(), own, { scheme, font: '+mj-lt' }, read, measure); Lists.setGap(read(), own, gap * CM, measure); Lists.setEdge(read(), own, index * CM); Lists.setMarkColour(read(), own, { hex: 'C00000' }); Lists.setMarkSize(read(), own, 100 + index * 25); Lists.setPointSpace(read(), own, 10); });
    Lists.numberFrom(read(), [2, 3], 5);
  });
  assert.deepEqual(given.labels(), ['a)', 'b)', 'e)', 'f)', '(i)', '(ii)']);
  everyOrder(given);
  if (process.env.PPT_LISTS_SAMPLE) { const file = await given.deck.package.save(); fs.writeFileSync(process.env.PPT_LISTS_SAMPLE, Buffer.from(file instanceof Uint8Array ? file : await file.arrayBuffer())); }
});
