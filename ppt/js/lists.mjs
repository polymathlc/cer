// Polymath Slides: the rules for bullets and numbered lists.
//
// Everything here ends up as PowerPoint's own paragraph settings, so a list looks the
// same there: marL (where the words start), indent (how far the bullet hangs back from
// them), buChar / buAutoNum / buBlip (the mark), buClr, buSzPct and buFont (its look).
//
// A person thinks of two distances instead: how far the bullet is from the edge, and the
// clear space between the bullet and the sentence. The second depends on how wide the
// mark is drawn, so it is measured; the widest mark of a list decides, which keeps the
// sentences of "9." and "10." in one line.

import { element } from './xml.mjs';
import { ORDER, BULLET_GROUP } from './schema.mjs';
import { numberLabel } from './styles.mjs';
import { colorNode } from './color.mjs';
import { paragraphsOf, runsOf, setBullet, setSpacing } from './text.mjs';
import { fontStack, isSymbolFont, symbolText } from './fonts.mjs';
import { clamp, pointsToPixels, EMU_PER_PIXEL } from './units.mjs';

export const BULLET_MARKS = [
  ['•', 'Dot'], ['●', 'Large dot'], ['○', 'Circle'], ['■', 'Square'], ['▪', 'Small square'], ['□', 'Open square'], ['◆', 'Diamond'],
  ['–', 'Dash'], ['→', 'Arrow'], ['➢', 'Arrowhead'], ['▶', 'Triangle'], ['☞', 'Pointing hand'], ['✎', 'Pencil'], ['❖', 'Four diamonds'],
  ['✓', 'Tick'], ['✗', 'Cross'], ['☐', 'Empty box'], ['☑', 'Ticked box'], ['★', 'Star'], ['☆', 'Open star'], ['◇', 'Open diamond'],
];
export const NUMBER_STYLES = [
  'arabicPeriod', 'arabicParenR', 'arabicParenBoth',
  'alphaLcPeriod', 'alphaLcParenR', 'alphaLcParenBoth',
  'alphaUcPeriod', 'alphaUcParenR', 'alphaUcParenBoth',
  'romanLcPeriod', 'romanLcParenR', 'romanLcParenBoth',
  'romanUcPeriod', 'romanUcParenR', 'romanUcParenBoth',
  'circleNumDbPlain', 'circleNumWdBlackPlain', 'ea1ChsPeriod',
];
export const numberSample = scheme => [1, 2, 3].map(value => numberLabel(scheme, value)).join('  ');

const WIDEST = 51206400; // the most the file format allows
const BULLET_HANG = 285750;
const NUMBER_HANG = 342900;
const SIZE_GROUP = ['a:buSzTx', 'a:buSzPct', 'a:buSzPts'];
const COLOUR_GROUP = ['a:buClrTx', 'a:buClr'];
const FONT_GROUP = ['a:buFontTx', 'a:buFont'];

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------
// Counts "1. 2. 3." down a text body, level by level. Give it every paragraph in turn;
// the answer is the paragraph's own label, or null when nothing is drawn.
export class ListCounter {
  constructor() { this.counters = []; }
  next(style, filled) {
    const { counters } = this;
    const { bullet, level } = style;
    counters.length = Math.min(counters.length, level + 1);
    this.value = null;
    let label = null;
    if (bullet.kind === 'char') label = symbolText(bullet.character, bullet.font);
    else if (bullet.kind === 'number' && filled) {
      const current = counters[level];
      const continues = current && current.scheme === bullet.scheme && current.start === bullet.start;
      this.value = continues ? current.value + 1 : bullet.start;
      counters[level] = { scheme: bullet.scheme, start: bullet.start, value: this.value };
      label = numberLabel(bullet.scheme, this.value);
    } else if (bullet.kind === 'picture') label = '\u00a0';
    if (bullet.kind !== 'number' && filled) counters[level] = null;
    return label;
  }
}
// How the mark is drawn: its size in pixels, font and weight. leading: the look of the first words.
export function markLook(style, leading, scale = 1) {
  const { bullet } = style;
  const words = pointsToPixels(leading.size);
  const size = !bullet.size ? words : bullet.size.points !== undefined ? pointsToPixels(bullet.size.points) : words * bullet.size.percent;
  const family = bullet.font && !isSymbolFont(bullet.font) ? fontStack(bullet.font, leading.eastAsian) : fontStack(isSymbolFont(leading.latin) ? '' : leading.latin, leading.eastAsian);
  return { size: size * scale, family, weight: bullet.kind === 'number' && leading.bold ? 700 : 400 };
}
export function leadingLook(paragraph, style, styles) {
  const runs = paragraph ? runsOf(paragraph) : [];
  return styles.run(style, runs.length ? runs[0].node.child('a:rPr') : paragraph ? paragraph.child('a:endParaRPr') : null);
}

// Every paragraph of a text body, with what the list tools need to know about it.
export function readLines(body, styles, scale = 1) {
  const counter = new ListCounter();
  return paragraphsOf(body).map((paragraph, index) => {
    const style = styles.paragraph(paragraph);
    const leading = leadingLook(paragraph, style, styles);
    const filled = runsOf(paragraph).length > 0;
    const label = counter.next(style, filled);
    const { bullet } = style;
    const hangs = style.indent < 0;
    return {
      index, paragraph, style, leading, filled, level: style.level, kind: bullet.kind, value: counter.value,
      label: label === null && bullet.kind === 'number' ? numberLabel(bullet.scheme, bullet.start) : label,
      look: markLook(style, leading, scale),
      edge: Math.max(0, style.marginLeft + style.indent), hang: hangs ? -style.indent : 0,
    };
  });
}

const widths = new Map();
if (typeof document !== 'undefined' && document.fonts) document.fonts.addEventListener('loadingdone', () => widths.clear());
// A font that is still on its way would be remembered with the wrong width.
const isReady = (look, label) => { try { return !document.fonts || document.fonts.check(`${look.weight} 16px ${look.family}`, label); } catch (error) { return false; } };
// The width of a mark as the browser draws it, in pixels.
export function measureMark(line) {
  const { label, look, kind } = line;
  if (label === null) return 0;
  if (kind === 'picture') return look.size;
  if (typeof document === 'undefined') return [...label].length * look.size * 0.5;
  const key = `${label}|${look.size.toFixed(2)}|${look.weight}|${look.family}`;
  if (widths.has(key)) return widths.get(key);
  const probe = document.createElement('span');
  probe.style.cssText = `position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre;font-kerning:normal;font-variant-emoji:text;font-size:${look.size}px;font-weight:${look.weight}`;
  probe.style.fontFamily = look.family;
  probe.textContent = label;
  document.body.append(probe);
  const { width } = probe.getBoundingClientRect();
  probe.remove();
  if (widths.size > 800) widths.clear();
  if (isReady(look, label)) widths.set(key, width);
  return width;
}

const listed = line => line.kind !== 'none';
const sameList = (one, other) => listed(one) && listed(other) && one.level === other.level && (one.kind === 'number') === (other.kind === 'number') && (one.kind !== 'number' || one.style.bullet.scheme === other.style.bullet.scheme);

// The unbroken list a line belongs to: its neighbours of the same level and sort. What is
// nested under them is stepped over; an ordinary line or a higher level ends the list.
export function listAround(lines, at) {
  const own = lines[at];
  if (!own || !listed(own)) return own ? [at] : [];
  const found = [at];
  for (const step of [-1, 1]) {
    for (let index = at + step; index >= 0 && index < lines.length; index += step) {
      const line = lines[index];
      if (line.level > own.level) continue;
      if (!line.filled && !listed(line)) continue;
      if (line.level < own.level || !sameList(own, line)) break;
      found.push(index);
    }
  }
  return found.sort((a, b) => a - b);
}
// scope: 'lines' (the chosen ones) | 'list' | 'level' | 'all'
export function chooseLines(lines, { from = 0, to = lines.length - 1 } = {}, scope = 'lines') {
  const every = lines.map(line => line.index);
  if (scope === 'all') return every;
  if (scope === 'list') return listAround(lines, from);
  if (scope === 'level') { const own = lines[from]; return own ? every.filter(index => index === from || (lines[index].level === own.level && listed(lines[index]))) : []; }
  return every.slice(from, to + 1);
}

// The widest mark among the chosen lines of one level, in EMU.
function widestMark(lines, chosen, level, measure) {
  return chosen.reduce((most, index) => (lines[index].level === level && listed(lines[index]) ? Math.max(most, measure(lines[index]) * EMU_PER_PIXEL) : most), 0);
}
// The clear space between bullet and sentence, in EMU, as the first chosen list line has it.
export function gapOf(lines, chosen, measure = measureMark) {
  const index = chosen.find(item => listed(lines[item]));
  if (index === undefined) return 0;
  const lead = lines[index];
  return lead.hang ? Math.max(0, lead.hang - widestMark(lines, chosen, lead.level, measure)) : 0;
}
export function edgeOf(lines, chosen) {
  const index = chosen.find(item => listed(lines[item]));
  return index === undefined ? 0 : lines[index].edge;
}

// ---------------------------------------------------------------------------
// Changing
// ---------------------------------------------------------------------------
// The paragraph's own settings, made when they are missing.
export function ownProperties(paragraph) {
  const found = paragraph.child('a:pPr');
  if (found) return found;
  const made = element('a:pPr');
  paragraph.insertAt(0, made);
  return made;
}
export function dropEmptyProperties(paragraph) {
  const properties = paragraph.child('a:pPr');
  if (properties && !Object.keys(properties.attributes).length && !properties.children.length) properties.detach();
}
const eachListed = (lines, chosen, change) => { for (const index of chosen) if (listed(lines[index])) change(ownProperties(lines[index].paragraph), lines[index]); };

function placeLine(line, edge, hang) {
  const properties = ownProperties(line.paragraph);
  const safeHang = Math.round(clamp(hang, 0, WIDEST));
  properties.set('marL', Math.round(clamp(edge + safeHang, 0, WIDEST)));
  properties.set('indent', safeHang ? -safeHang : 0);
}

// Makes the clear space after the bullet this wide (EMU). The bullet stays where it is and
// the words move. When several levels change at once, a nested list goes along with the
// words it hangs under.
export function setGap(lines, chosen, gap, measure = measureMark) {
  const levels = [...new Set(chosen.filter(index => listed(lines[index])).map(index => lines[index].level))].sort((a, b) => a - b);
  let shift = 0;
  for (const level of levels) {
    const own = chosen.filter(index => lines[index].level === level && listed(lines[index]));
    const hang = Math.round(widestMark(lines, own, level, measure) + Math.max(0, gap));
    const before = lines[own[0]].hang;
    for (const index of own) placeLine(lines[index], Math.max(0, lines[index].edge + shift), hang);
    shift += hang - before;
  }
}
// Moves the bullet to this distance from the edge (EMU), words and all; the other chosen
// lines keep their distance from the first one.
export function setEdge(lines, chosen, edge) {
  const own = chosen.filter(index => listed(lines[index]));
  if (!own.length) return;
  const by = Math.max(edge - lines[own[0]].edge, -Math.min(...own.map(index => lines[index].edge)));
  for (const index of own) placeLine(lines[index], lines[index].edge + by, lines[index].hang);
}

// Lists hang by the width their level already has, or a sensible quarter inch.
export function applyBullet(properties, bullet, style) {
  setBullet(properties, bullet);
  if (bullet) {
    if (style.indent >= 0) { const hang = bullet.scheme ? NUMBER_HANG : BULLET_HANG; properties.set('marL', Math.round(style.marginLeft + hang)); properties.set('indent', -hang); }
  } else if (style.indent < 0) { properties.set('marL', Math.round(Math.max(0, style.marginLeft + style.indent))); properties.set('indent', 0); }
}
// A mark that does not fit in front of its words ("(iii)" in a large size) pushes the first
// line out of step with the rest of the sentence. Such lines get the room they need.
export function makeRoom(lines, chosen, measure = measureMark) {
  const tight = index => { const line = lines[index]; return listed(line) && line.hang > 0 && measure(line) * EMU_PER_PIXEL + line.look.size * 0.12 * EMU_PER_PIXEL > line.hang; };
  for (const level of new Set(chosen.filter(tight).map(index => lines[index].level))) {
    const own = chosen.filter(index => lines[index].level === level && listed(lines[index]));
    const [lead] = own.map(index => lines[index]);
    // Room for two figures from the start, so that the tenth point does not stick out.
    const two = lead.kind === 'number' && /^arabic/.test(lead.style.bullet.scheme) ? measure({ ...lead, label: numberLabel(lead.style.bullet.scheme, 10) }) * EMU_PER_PIXEL : 0;
    const hang = Math.max(widestMark(lines, own, level, measure), two) + lead.look.size * 0.35 * EMU_PER_PIXEL;
    for (const index of own) placeLine(lines[index], lines[index].edge, Math.max(hang, lines[index].hang));
  }
}
// bullet: null, { character, font }, { scheme, font, start } or { blip }
// read(): the same lines again, after a change.
export function setMarks(lines, chosen, bullet, read, measure = measureMark) {
  for (const index of chosen) {
    const { paragraph, style, kind } = lines[index];
    const properties = ownProperties(paragraph);
    let wanted = bullet;
    // Another number style keeps the number it starts at, and a font chosen for the numbers.
    if (bullet && bullet.scheme && kind === 'number') { const font = properties.child('a:buFont'); wanted = { ...bullet, start: bullet.start || style.bullet.start, font: font ? font.get('typeface') : bullet.font }; }
    const follows = Boolean(properties.child('a:buFontTx'));
    applyBullet(properties, wanted, style);
    if (follows && bullet && bullet.scheme && kind === 'number') properties.replaceGroup(FONT_GROUP, element('a:buFontTx'), ORDER.paragraph);
  }
  if (bullet) makeRoom(read(), chosen, measure);
}

export function setMarkSize(lines, chosen, percent) {
  eachListed(lines, chosen, properties => properties.replaceGroup(SIZE_GROUP, percent === null ? element('a:buSzTx') : element('a:buSzPct', { val: Math.round(clamp(percent, 25, 400) * 1000) }), ORDER.paragraph));
}
export function setMarkColour(lines, chosen, color) {
  eachListed(lines, chosen, properties => properties.replaceGroup(COLOUR_GROUP, color ? element('a:buClr', null, [colorNode(color)]) : element('a:buClrTx'), ORDER.paragraph));
}
export function setMarkFont(lines, chosen, typeface) {
  eachListed(lines, chosen, (properties, line) => { if (line.kind === 'number') properties.replaceGroup(FONT_GROUP, typeface ? element('a:buFont', { typeface }) : element('a:buFontTx'), ORDER.paragraph); });
}
export const markPercent = line => { const { size } = line.style.bullet; return !size ? 100 : size.percent !== undefined ? size.percent * 100 : size.points / line.leading.size * 100; };

// The room between one point and the next, in points of type.
const inPoints = (spacing, size) => (spacing.points !== undefined ? spacing.points : spacing.percent * size * 1.2);
export const pointSpace = line => inPoints(line.style.before, line.leading.size) + inPoints(line.style.after, line.leading.size);
export function setPointSpace(lines, chosen, points) {
  for (const index of chosen) { const properties = ownProperties(lines[index].paragraph); setSpacing(properties, 'a:spcBef', { points }); setSpacing(properties, 'a:spcAft', { points: 0 }); }
}

// Numbers from the first chosen line to the end of its list, counting from `start`.
export function numberFrom(lines, chosen, start) {
  const first = chosen.find(index => lines[index].kind === 'number');
  if (first === undefined) return;
  for (const index of listAround(lines, first)) {
    if (index < first) continue;
    const { paragraph, style } = lines[index];
    ownProperties(paragraph).replaceGroup(BULLET_GROUP, element('a:buAutoNum', { type: style.bullet.scheme, startAt: start === 1 ? null : start }), ORDER.paragraph);
  }
}
// What the number would be if it went on from the numbered list above, or null.
export function numberAfterAbove(lines, chosen) {
  const first = chosen.find(index => lines[index].kind === 'number');
  if (first === undefined) return null;
  for (let index = first - 1; index >= 0; index -= 1) { const line = lines[index]; if (line.level < lines[first].level) return null; if (line.level === lines[first].level && line.kind === 'number' && line.value !== null) return line.value + 1; }
  return null;
}

// Takes away what was set by hand, so the list looks the way the design draws it.
export function resetLook(lines, chosen, styles, read, measure = measureMark) {
  eachListed(lines, chosen, (properties, line) => {
    properties.remove(...SIZE_GROUP, ...COLOUR_GROUP, 'a:spcBef', 'a:spcAft');
    if (line.kind === 'number') properties.replaceGroup(FONT_GROUP, element('a:buFont', { typeface: '+mj-lt' }), ORDER.paragraph);
    properties.set('marL', null);
    properties.set('indent', null);
    const base = styles.base(line.level);
    if (base.indent >= 0) { const hang = line.kind === 'number' ? NUMBER_HANG : BULLET_HANG; properties.set('marL', Math.round(base.marginLeft + hang)); properties.set('indent', -hang); }
  });
  makeRoom(read(), chosen, measure);
}

// One level in or out. A list with distances of its own keeps them: it moves by as much as
// the design moves from the one level to the other.
export function stepLevel(properties, style, styles, step) {
  const level = clamp(style.level + step, 0, 8);
  if (level === style.level) return;
  properties.set('lvl', level || null);
  if (!properties.has('marL') && !properties.has('indent')) return;
  const [from, to] = [styles.base(style.level), styles.base(level)];
  const left = Math.max(0, Math.round(style.marginLeft + to.marginLeft - from.marginLeft));
  const indent = Math.max(-left, Math.round(style.indent));
  properties.set('marL', left === to.marginLeft && indent === to.indent ? null : left);
  properties.set('indent', left === to.marginLeft && indent === to.indent ? null : indent);
}
