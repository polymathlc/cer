// Polymath Slides: ready-made diagrams. You type the points, one to a line, and get
// ordinary PowerPoint shapes in the colours of the slides, so every box can be moved,
// retyped and recoloured, here and in PowerPoint. The recipe (the layout, the colours
// and the points) stays with the group, so the diagram can be changed as a whole later.
// SmartArt from other files can be turned into shapes, or read back as points.

import { fragment, serializeXml, element } from './xml.mjs';
import { shapesIn, drawingProperties, shapeName } from './deck.mjs';
import { paragraphsOf, paragraphText } from './text.mjs';
import { colorNode, contrastRatio } from './color.mjs';
import { propertiesOf, readTransform, transformNode } from './styles.mjs';
import { shapeGeometry, presetGeometry } from './geometry.mjs';
import { diagramShapes } from './render.mjs';
import { connectorFrame, adjustmentsXml } from './commands.mjs';
import { escapeHtml, EMU_PER_PIXEL, EMU_PER_POINT, clamp } from './units.mjs';

const RECIPE = '{6B1C5C1E-3C0B-4E0B-9C55-2A7D0F5C5E01}';
const RECIPE_SPACE = 'https://polymathlc.com.sg/ppt/diagram';
const whole = Math.round;
const BULLET_ROOM = 171450;
// Nothing of the theme's own look but its font for body text.
const PLAIN_STYLE = `<p:style>${['lnRef', 'fillRef', 'effectRef'].map(name => `<a:${name} idx="0"><a:schemeClr val="accent1"/></a:${name}>`).join('')}<a:fontRef idx="minor"><a:schemeClr val="tx1"/></a:fontRef></p:style>`;

// most: how many points a layout has room for.
export const DIAGRAMS = [
  { id: 'steps', name: 'Steps', most: 12, sample: 'Observe\nPredict\nTest\nConclude' },
  { id: 'arrows', name: 'Arrows', most: 7, sample: 'Plan\nTeach\nPractise\nReview' },
  { id: 'cycle', name: 'Cycle', most: 8, sample: 'Evaporation\nCondensation\nPrecipitation\nCollection' },
  { id: 'timeline', name: 'Timeline', most: 8, sample: 'January\n  First test\nMarch\n  Practical\nJune\n  Mid-year review\nSeptember\n  Prelims' },
  { id: 'list', name: 'Numbered list', most: 8, sample: 'Read the question twice\nUnderline the key words\nWrite the reason\nCheck the marks' },
  { id: 'columns', name: 'Columns', most: 5, sample: 'Solid\n  Fixed shape\n  Fixed volume\nLiquid\n  No fixed shape\n  Fixed volume\nGas\n  No fixed shape\n  No fixed volume' },
  { id: 'tree', name: 'Tree', most: 40, deep: true, sample: 'Living things\n  Plants\n    Flowering\n    Non-flowering\n  Animals\n    Mammals\n    Birds' },
  { id: 'hub', name: 'Centre and links', most: 9, deep: true, sample: 'Photosynthesis\n  Light\n  Water\n  Carbon dioxide\n  Chlorophyll' },
  { id: 'pyramid', name: 'Pyramid', most: 6, sample: 'Create\nApply\nUnderstand\nRemember' },
  { id: 'stairs', name: 'Stairs', most: 7, sample: 'Primary 3\nPrimary 4\nPrimary 5\nPrimary 6' },
  { id: 'venn', name: 'Overlapping circles', most: 4, sample: 'Knowledge\nSkill\nPractice' },
  { id: 'matrix', name: 'Four boxes', most: 4, sample: 'Strengths\nWeaknesses\nOpportunities\nThreats' },
];
export const diagramKind = id => DIAGRAMS.find(item => item.id === id) || DIAGRAMS[0];

// ---------------------------------------------------------------------------
// Points: one to a line, two spaces in for a point that belongs to the one above
// ---------------------------------------------------------------------------
export function readPoints(text) {
  const roots = [];
  const path = [];
  for (const line of String(text || '').split('\n')) {
    const words = line.trim().replace(/^[-•*–]\s+/, '');
    if (!words) continue;
    const lead = /^[\t ]*/.exec(line)[0].replace(/\t/g, '  ').length;
    const level = Math.min(Math.floor(lead / 2), path.length);
    const point = { text: words, children: [] };
    path.length = level;
    (level ? path[level - 1].children : roots).push(point);
    path.push(point);
  }
  return roots;
}
export const writePoints = (points, level = 0) => points.map(point => [`${'  '.repeat(level)}${point.text}`, ...(point.children.length ? [writePoints(point.children, level + 1)] : [])].join('\n')).join('\n');
const flat = points => points.flatMap(point => [point, ...flat(point.children)]);
const under = point => flat(point.children).map(child => child.text);
// The points a layout draws as boxes of their own, in order.
const boxesOf = (kind, points) => (diagramKind(kind).deep ? flat(points) : points);
export const leftOut = (kind, text) => Math.max(0, boxesOf(kind, readPoints(text)).length - diagramKind(kind).most);

// ---------------------------------------------------------------------------
// The pen: shapes, lines and words that fit
// ---------------------------------------------------------------------------
const soft = color => ({ ...color, lumMod: 20000, lumOff: 80000 });
const GREY = { scheme: 'tx1', lumMod: 50000, lumOff: 50000 };
const DARK = { scheme: 'tx1' };
const smaller = size => Math.max(9, whole(size * 0.78));
const WIDE_LETTER = /[ᄀ-ᇿ⺀-鿿ꥠ-꥿가-힣豈-﫿︰-﹏＀-｠￠-￦]/;
// Where a line may end: after a space, after a hyphen, or beside a Chinese, Japanese or Korean letter.
const PIECES = new RegExp(`${WIDE_LETTER.source}|\\s+|(?:(?!${WIDE_LETTER.source})[^\\s-])*-+|(?:(?!${WIDE_LETTER.source})[^\\s-])+`, 'g');
let ruler = null;
// Where a shape keeps its words, in EMU from its own corner.
const textArea = ({ textBox }) => Object.fromEntries(['left', 'top', 'right', 'bottom'].map(side => [side, textBox[side] * EMU_PER_PIXEL]));

class Pen {
  // colors: the slide's ColorContext. family: the CSS name of the font for body text.
  constructor({ colors, look = 'accent1', tone = 'solid', family = 'sans-serif', nextId = 2 }) {
    Object.assign(this, { colors, look, tone, family, nextId });
    this.shapes = [];
    this.widths = new Map();
  }
  takeId() { this.nextId += 1; return this.nextId - 1; }

  // ---- colours ----
  colour(index) { return { scheme: this.look === 'many' ? `accent${index % 6 + 1}` : this.look }; }
  // Lines and arrows go with the boxes, or stay grey among boxes of many colours.
  get lineColour() { return this.look === 'many' ? GREY : this.colour(0); }
  // How the nth box is painted.
  style(index) { const strong = this.colour(index); return this.tone === 'light' ? { fill: soft(strong), line: { color: strong, width: 1.5 } } : { fill: strong }; }
  // The slide's light or dark, whichever can be read on this colour.
  inkOn(color, size = 18) {
    const back = this.colors.resolve(colorNode(color));
    const against = name => contrastRatio(back, this.colors.resolve(colorNode({ scheme: name })));
    const [paper, ink] = [against('bg1'), against('tx1')];
    return { scheme: paper >= (size >= 18 ? 3 : 4.5) || paper > ink ? 'bg1' : 'tx1' };
  }

  // ---- words ----
  // The width of some words in ems.
  widthOf(words, bold) {
    const key = (bold ? 'b' : 'r') + words;
    if (this.widths.has(key)) return this.widths.get(key);
    let width = 0;
    if (typeof document !== 'undefined') {
      ruler = ruler || document.createElement('canvas').getContext('2d');
      ruler.font = `${bold ? 700 : 400} 100px ${this.family}`;
      width = ruler.measureText(words).width / 100;
    } else for (const letter of words) width += WIDE_LETTER.test(letter) ? 1 : letter === ' ' ? 0.28 : /[A-Z0-9mwMW]/.test(letter) ? 0.62 : bold ? 0.54 : 0.5;
    this.widths.set(key, width);
    return width;
  }
  // How many lines the words take in this much room (in ems). A word that is too long
  // is cut, or gives null when that is not allowed.
  linesOf(words, room, bold, cut = false) {
    let lines = 1;
    let used = 0;
    for (const piece of words.match(PIECES) || []) {
      const width = this.widthOf(piece, bold);
      if (/^\s/.test(piece)) { if (used) used += width; continue; }
      if (width > room && !cut) return null;
      if (used + width > room) { lines += used ? Math.ceil(width / room) : Math.ceil(width / room) - 1; used = width % room; } else used += width;
    }
    return lines;
  }
  fits({ title = '', more = [], bold = false, bullets = true }, width, height, size, cut = false) {
    let used = 0;
    const add = (words, points, heavy, room) => {
      // A little to spare: the real font can be a touch wider than the one measured.
      const lines = this.linesOf(words, room * 0.97 / (points * EMU_PER_POINT), heavy, cut);
      if (lines === null) return false;
      used += lines * points * 1.2 * EMU_PER_POINT;
      return used <= height;
    };
    return (!title || add(title, size, bold, width)) && more.every(words => { used += 3 * EMU_PER_POINT; return add(words, smaller(size), false, width - (bullets ? BULLET_ROOM : 0)); });
  }
  // The height the words take at a size.
  heightOf(text, width, size) {
    let [low, high] = [0, 2 ** 26];
    while (high - low > 5000) { const middle = (low + high) / 2; if (this.fits(text, width, middle, size, true)) high = middle; else low = middle; }
    return high;
  }
  // The biggest size, in points, at which the words fit.
  fit(text, width, height, { most = 24, least = 9 } = {}) {
    for (let size = most; size > least; size -= 1) if (this.fits(text, width, height, size)) return size;
    return least;
  }
  fitAll(texts, width, height, limits) { return Math.min(...texts.map(text => this.fit(text, width, height, limits))); }

  // ---- shapes ----
  xml(color) { return serializeXml(colorNode(color), { declaration: false }); }
  outline(line) {
    if (!line) return '<a:ln><a:noFill/></a:ln>';
    return `<a:ln w="${whole((line.width || 1.5) * EMU_PER_POINT)}"><a:solidFill>${this.xml(line.color)}</a:solidFill>${line.tail ? '<a:tailEnd type="triangle" w="lg" len="med"/>' : ''}</a:ln>`;
  }
  paragraphs({ title = '', more = [], size = 18, bold = false, bullets = true, align = 'ctr', quiet = false }, ink) {
    const run = (words, points, heavy, color) => `<a:r><a:rPr lang="en-GB" sz="${points * 100}"${heavy ? ' b="1"' : ''}><a:solidFill>${this.xml(color)}</a:solidFill></a:rPr><a:t>${escapeHtml(words)}</a:t></a:r>`;
    const gap = title ? '<a:spcBef><a:spcPts val="300"/></a:spcBef>' : '<a:spcBef><a:spcPts val="400"/></a:spcBef>';
    const list = [];
    if (title) list.push(`<a:p><a:pPr algn="${align}"/>${run(title, size, bold, ink)}</a:p>`);
    for (const words of more) list.push(`<a:p><a:pPr${bullets ? ` marL="${BULLET_ROOM}" indent="-${BULLET_ROOM}" algn="l"` : ` algn="${align}"`}>${gap}${bullets ? '<a:buFont typeface="Arial"/><a:buChar char="&#8226;"/>' : ''}</a:pPr>${run(words, smaller(size), false, quiet ? { ...ink, lumMod: 75000, lumOff: 25000 } : ink)}</a:p>`);
    return list.join('') || '<a:p><a:endParaRPr lang="en-GB"/></a:p>';
  }
  shape(name, { x, y, width, height }, { preset = 'roundRect', adjust = null, fill = null, line = null, text = {}, ink = null, anchor = 'ctr', inset = 91440, insets = null }) {
    const id = this.takeId();
    const color = ink || (fill ? this.inkOn(fill, text.title ? text.size : smaller(text.size || 18)) : DARK);
    let [left, top, right, bottom] = insets || [inset, Math.min(inset, 45720), inset, Math.min(inset, 45720)];
    // Round corners push the words in by themselves; the margins here count from the edge.
    if (/^round/.test(preset)) { const area = textArea(presetGeometry(preset, adjust, width, height)); left -= area.left; top -= area.top; right -= width - area.right; bottom -= height - area.bottom; }
    [left, top, right, bottom] = [left, top, right, bottom].map(value => Math.max(0, whole(value)));
    this.shapes.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${escapeHtml(name)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${whole(x)}" y="${whole(y)}"/><a:ext cx="${whole(width)}" cy="${whole(height)}"/></a:xfrm><a:prstGeom prst="${preset}">${adjustmentsXml(adjust)}</a:prstGeom>${fill ? `<a:solidFill>${this.xml(fill)}</a:solidFill>` : '<a:noFill/>'}${this.outline(line)}</p:spPr>${PLAIN_STYLE}<p:txBody><a:bodyPr wrap="square" lIns="${left}" tIns="${top}" rIns="${right}" bIns="${bottom}" rtlCol="0" anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${this.paragraphs(text, color)}</p:txBody></p:sp>`);
    return { id, x, y, width, height };
  }
  // A line glued to two shapes, so it follows when one of them is moved.
  // Each end: { box, site, x, y, direction }.
  connect(start, end, { kind = 'straight', tail = true, width = 2, color = this.lineColour } = {}) {
    const id = this.takeId();
    const bounds = ({ box }) => ({ left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height });
    const frame = connectorFrame(kind, { ...start, box: bounds(start) }, { ...end, box: bounds(end) });
    const turns = `${frame.rotation ? ` rot="${whole(frame.rotation * 60000)}"` : ''}${frame.flipH ? ' flipH="1"' : ''}${frame.flipV ? ' flipV="1"' : ''}`;
    this.shapes.push(`<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="Line ${id}"/><p:cNvCxnSpPr><a:stCxn id="${start.box.id}" idx="${start.site}"/><a:endCxn id="${end.box.id}" idx="${end.site}"/></p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm${turns}><a:off x="${whole(frame.x)}" y="${whole(frame.y)}"/><a:ext cx="${whole(frame.width)}" cy="${whole(frame.height)}"/></a:xfrm><a:prstGeom prst="${frame.preset}">${adjustmentsXml(frame.adjustments)}</a:prstGeom>${this.outline({ color, width, tail })}</p:spPr>${PLAIN_STYLE}</p:cxnSp>`);
  }
}
// The four places on a box that a line can hold on to.
const SIDES = { up: [0, 0.5, 0], left: [1, 0, 0.5], down: [2, 0.5, 1], right: [3, 1, 0.5] };
const sideOf = (box, direction) => { const [site, across, down] = SIDES[direction]; return { box, site, direction, x: box.x + box.width * across, y: box.y + box.height * down }; };

// ---------------------------------------------------------------------------
// The layouts. Each fills the frame it is given.
// ---------------------------------------------------------------------------
const LAYOUTS = {
  // Boxes in a row; long lists turn the corner and come back, like a path.
  steps(pen, points, { x, y, width, height }) {
    const detail = points.some(point => point.children.length);
    const texts = points.map(point => ({ title: point.text, more: under(point), bold: detail, align: detail ? 'l' : 'ctr' }));
    // Every way of breaking the row, each with boxes as flat as their words allow.
    const plans = [];
    for (let rows = 1; rows <= points.length; rows += 1) {
      const across = Math.ceil(points.length / rows);
      if (rows > 1 && across === plans[plans.length - 1].across) continue;
      const gap = Math.max(across > 1 ? Math.min(width * 0.05, 520000) : 0, rows > 1 ? Math.min(height * 0.1, 420000) : 0);
      const wide = Math.min((width - gap * (across - 1)) / across, points.length === 1 ? width * 0.5 : Infinity);
      const most = (height - gap * (rows - 1)) / rows;
      for (const shape of detail ? [Infinity] : [0.62, 0.85, 1.1]) {
        const tall = Math.min(most, Math.max(wide * shape, height * 0.16));
        const own = pen.fitAll(texts, wide - 210000, tall - 150000, { most: 26 });
        plans.push({ rows, across, gap, wide, tall, size: own, good: own - rows * 1.5 - (shape > 1 ? 1.5 : shape > 0.7 ? 0.5 : 0) });
        if (tall === most) break;
      }
    }
    const plan = plans.reduce((best, item) => (item.good > best.good ? item : best));
    const { rows, across, gap, wide, size } = plan;
    const tall = detail ? clamp(Math.max(...texts.map(text => pen.heightOf(text, wide - 210000, size))) + 420000, Math.min(plan.tall, height * 0.34), plan.tall) : plan.tall;
    const left = x + (width - wide * across - gap * (across - 1)) / 2;
    const top = y + (height - tall * rows - gap * (rows - 1)) / 2;
    const boxes = points.map((point, index) => {
      const row = Math.floor(index / across);
      const column = row % 2 ? across - 1 - index % across : index % across;
      return { row, box: pen.shape(`Item ${index + 1}`, { x: left + column * (wide + gap), y: top + row * (tall + gap), width: wide, height: tall }, { ...pen.style(index), adjust: { adj: 9000 }, text: { ...texts[index], size }, anchor: detail ? 't' : 'ctr', insets: detail ? [118872, 100584, 91440, 45720] : null }) };
    });
    boxes.slice(1).forEach(({ row, box }, index) => {
      const before = boxes[index];
      const [out, into] = before.row !== row ? ['down', 'up'] : row % 2 ? ['left', 'right'] : ['right', 'left'];
      pen.connect(sideOf(before.box, out), sideOf(box, into));
    });
  },

  arrows(pen, points, { x, y, width, height }) {
    const detail = points.some(point => point.children.length);
    const count = points.length;
    const tall = Math.min(height * (detail ? 0.34 : 0.6), width / count * 0.6);
    const bite = tall * 0.32;
    const overlap = bite * 0.8;
    const wide = (width + overlap * (count - 1)) / count;
    const size = pen.fitAll(points.map(point => ({ title: point.text })), wide - bite * 2 - 40000, tall - 60000, { most: 24 });
    const room = { width: wide - bite - 60000, height: height * 0.96 - tall };
    const lists = points.map(point => ({ more: under(point) })).filter(text => text.more.length);
    const small = lists.length ? pen.fitAll(lists, room.width - 91440, room.height - 60000, { most: 26 }) : 18;
    room.height = lists.length ? Math.min(room.height, Math.max(...lists.map(list => pen.heightOf(list, room.width - 91440, small))) + 200000) : 0;
    const top = y + (height - tall - (lists.length ? height * 0.04 + room.height : 0)) / 2;
    points.forEach((point, index) => {
      const left = x + index * (wide - overlap);
      pen.shape(`Item ${index + 1}`, { x: left, y: top, width: wide, height: tall }, { ...pen.style(index), preset: index ? 'chevron' : 'homePlate', adjust: { adj: 32000 }, text: { title: point.text, size }, inset: 18288 });
      if (point.children.length) pen.shape(`Points ${index + 1}`, { x: left + (index ? bite * 0.55 : 0), y: top + tall + height * 0.04, ...room }, { preset: 'rect', text: { more: under(point), size: small }, anchor: 't', inset: 45720 });
    });
  },

  // Boxes on a ring, with an arrow along the ring from each one to the next.
  cycle(pen, points, { x, y, width, height }) {
    const count = points.length;
    const centre = [x + width / 2, y + height / 2];
    const angleAt = index => -90 + 360 / count * index;
    let wide = Math.min(width * 0.3, height * 0.56);
    let tall = 0;
    let ring = null;
    const at = angle => [centre[0] + ring[0] * Math.cos(angle * Math.PI / 180), centre[1] + ring[1] * Math.sin(angle * Math.PI / 180)];
    const crowded = () => points.some((_, index) => { const [ax, ay] = at(angleAt(index)); const [bx, by] = at(angleAt(index + 1)); return count > 1 && Math.abs(ax - bx) < wide * 1.12 && Math.abs(ay - by) < tall * 1.5; });
    do {
      tall = Math.min(height * 0.24, wide * 0.52);
      ring = [Math.min((width - wide) / 2, (height - tall) / 2 * 1.5), (height - tall) / 2];
      wide *= 0.96;
    } while (crowded() && wide > width * 0.1);
    const texts = points.map(point => ({ title: point.text, more: under(point), bullets: false }));
    const size = pen.fitAll(texts, wide - 170000, tall - 90000, { most: 22 });
    const margin = Math.min(width, height) * 0.022;
    const clear = angle => { const [px, py] = at(angle); return points.every((_, index) => { const [bx, by] = at(angleAt(index)); return Math.abs(px - bx) > wide / 2 + margin || Math.abs(py - by) > tall / 2 + margin; }); };
    // Angles of an arc are written as seen from the middle of its ellipse.
    const seen = angle => { const turn = Math.atan2(ring[1] * Math.sin(angle * Math.PI / 180), ring[0] * Math.cos(angle * Math.PI / 180)) * 180 / Math.PI; return (turn + 360) % 360 * 60000; };
    if (count > 1) points.forEach((_, index) => {
      let from = angleAt(index);
      let to = angleAt(index + 1);
      while (from < to && !clear(from)) from += 0.5;
      while (to > from && !clear(to)) to -= 0.5;
      if (to - from > 3) pen.shape(`Arrow ${index + 1}`, { x: centre[0] - ring[0], y: centre[1] - ring[1], width: ring[0] * 2, height: ring[1] * 2 }, { preset: 'arc', adjust: { adj1: seen(from), adj2: seen(to) }, line: { color: pen.colour(index), width: 2.5, tail: true } });
    });
    points.forEach((_, index) => { const [px, py] = at(angleAt(index)); pen.shape(`Item ${index + 1}`, { x: px - wide / 2, y: py - tall / 2, width: wide, height: tall }, { ...pen.style(index), adjust: { adj: 18000 }, text: { ...texts[index], size } }); });
  },

  // A line with a dot for each date; the words take turns below and above it.
  timeline(pen, points, { x, y, width, height }) {
    const count = points.length;
    const turns = count > 4;
    const each = width / count;
    const dot = Math.min(height * 0.07, each * 0.22, 260000);
    const middle = y + (turns ? height / 2 : height * 0.34);
    const wide = Math.min(each * (turns ? 1.7 : 0.94), width * 0.4);
    const tall = turns ? height / 2 - dot : height * 0.66 - dot;
    const texts = points.map(point => ({ title: point.text, more: under(point), bold: true, bullets: false, quiet: true }));
    const size = pen.fitAll(texts, wide - 91440, tall - 60000, { most: 24 });
    pen.shape('Line', { x, y: middle - 19050, width, height: 38100 }, { preset: 'rect', fill: pen.lineColour });
    points.forEach((_, index) => {
      const centre = x + each * (index + 0.5);
      const above = turns && index % 2 === 1;
      pen.shape(`Dot ${index + 1}`, { x: centre - dot / 2, y: middle - dot / 2, width: dot, height: dot }, { preset: 'ellipse', fill: pen.colour(index), line: { color: { scheme: 'bg1' }, width: 2.25 } });
      const left = turns ? clamp(centre - wide / 2, x, x + width - wide) : centre - wide / 2;
      pen.shape(`Item ${index + 1}`, { x: left, y: above ? middle - dot - tall : middle + dot, width: wide, height: tall }, { preset: 'rect', text: { ...texts[index], size, align: turns && left === x && index === 0 && centre - wide / 2 < x ? 'l' : turns && index === count - 1 && centre + wide / 2 > x + width ? 'r' : 'ctr' }, anchor: above ? 'b' : 't', inset: 45720 });
    });
  },

  list(pen, points, { x, y, width, height }) {
    const count = points.length;
    const gap = height * 0.035;
    const tall = Math.min((height - gap * (count - 1)) / count, height * 0.26);
    const top = y + (height - tall * count - gap * (count - 1)) / 2;
    const badge = Math.min(tall * 0.92, Math.max(tall * 0.74, 400000));
    const texts = points.map(point => ({ title: point.text, more: under(point), bold: point.children.length > 0, bullets: false, align: 'l' }));
    const lead = badge / 2 + 120000;
    const size = pen.fitAll(texts, width - badge / 2 - lead - 100000, tall - 50000, { most: 26 });
    points.forEach((_, index) => {
      const above = top + index * (tall + gap);
      const strong = pen.colour(index);
      pen.shape(`Item ${index + 1}`, { x: x + badge / 2, y: above, width: width - badge / 2, height: tall }, { adjust: { adj: 14000 }, fill: pen.tone === 'light' ? null : soft(strong), line: pen.tone === 'light' ? { color: strong, width: 1.5 } : null, text: { ...texts[index], size }, insets: [lead, 22860, 91440, 22860] });
      pen.shape(`Number ${index + 1}`, { x, y: above + (tall - badge) / 2, width: badge, height: badge }, { preset: 'ellipse', fill: strong, line: { color: { scheme: 'bg1' }, width: 2.25 }, text: { title: String(index + 1), size: clamp(whole(badge / EMU_PER_POINT * 0.46), 10, 32), bold: true }, inset: 0 });
    });
  },

  columns(pen, points, { x, y, width, height }) {
    const count = points.length;
    const gap = Math.min(width * 0.025, 300000);
    const wide = (width - gap * (count - 1)) / count;
    const head = clamp(height * 0.18, 420000, 900000);
    const size = pen.fitAll(points.map(point => ({ title: point.text, bold: true })), wide - 200000, head - 60000, { most: 24 });
    const lists = points.map(point => ({ more: under(point) }));
    const small = pen.fitAll(lists, wide - 290000, height - head - 200000, { most: 26 });
    const needed = Math.max(...lists.map(list => pen.heightOf(list, wide - 290000, small)));
    const body = clamp(needed * 1.15 + 420000, height * 0.4, height - head);
    const top = y + (height - head - body) / 2;
    points.forEach((point, index) => {
      const strong = pen.colour(index);
      const left = x + index * (wide + gap);
      const light = pen.tone === 'light';
      pen.shape(`Points ${index + 1}`, { x: left, y: top + head, width: wide, height: body }, { preset: 'rect', fill: light ? null : soft(strong), line: light ? { color: strong, width: 1.5 } : null, text: { ...lists[index], size: small }, anchor: 't', insets: [146304, 100584, 118872, 91440] });
      pen.shape(`Item ${index + 1}`, { x: left, y: top, width: wide, height: head }, { ...pen.style(index), preset: 'round2SameRect', adjust: { adj1: 14000, adj2: 0 }, text: { title: point.text, size, bold: true } });
    });
  },

  // From the top down, or from left to right when there are many boxes at the ends.
  tree(pen, points, { x, y, width, height }) {
    const roots = points.length > 1 ? [{ text: '', children: points, hidden: true }] : points;
    const [root] = roots;
    const depthOf = point => 1 + Math.max(0, ...point.children.map(depthOf));
    const endsOf = point => (point.children.length ? point.children.reduce((sum, child) => sum + endsOf(child), 0) : 1);
    const levels = depthOf(root) - (root.hidden ? 1 : 0);
    const ends = endsOf(root);
    const all = flat(roots).filter(point => !point.hidden);
    const texts = all.map(point => ({ title: point.text }));
    const plan = sideways => {
      const [along, deep] = sideways ? [height, width] : [width, height];
      const slot = along / ends;
      const between = levels > 1 ? Math.min(deep * 0.1, sideways ? 620000 : 460000) : 0;
      const wide = sideways ? Math.min((deep - between * (levels - 1)) / levels, 2900000) : Math.min(slot * 0.9, width * 0.26);
      const tall = sideways ? Math.min(slot * 0.82, wide * 0.5, 900000) : Math.min((deep - between * (levels - 1)) / levels, Math.max(wide * 0.55, 320000), height * 0.24);
      return { sideways, slot, between, wide, tall, size: pen.fitAll(texts, wide - 130000, tall - 60000, { most: 22 }) };
    };
    const [down, across] = [plan(false), plan(true)];
    const best = down.size >= 14 || down.size >= across.size ? down : across;
    const step = (best.sideways ? best.wide : best.tall) + best.between;
    const used = step * levels - best.between;
    const start = best.sideways ? x + (width - used) / 2 : y + (height - used) / 2;
    let taken = 0;
    const place = (point, level) => {
      const own = point.children.map(child => place(child, level + (point.hidden ? 0 : 1)));
      let middle = 0;
      if (own.length) middle = (own[0].middle + own[own.length - 1].middle) / 2; else { middle = (best.sideways ? y : x) + best.slot * (taken + 0.5); taken += 1; }
      return { point, level, middle, own };
    };
    let index = 0;
    const paint = level => {
      if (pen.look === 'many') return pen.style(level);
      const strong = pen.colour(0);
      if (pen.tone === 'light') return level ? { fill: soft(strong), line: { color: strong, width: 1.5 } } : { fill: strong };
      return { fill: level === 0 ? strong : level === 1 ? { ...strong, lumMod: 60000, lumOff: 40000 } : soft(strong) };
    };
    const draw = spot => {
      if (spot.point.hidden) { spot.own.forEach(draw); return null; }
      index += 1;
      const frame = best.sideways ? { x: start + spot.level * step, y: spot.middle - best.tall / 2 } : { x: spot.middle - best.wide / 2, y: start + spot.level * step };
      const box = pen.shape(`Item ${index}`, { ...frame, width: best.wide, height: best.tall }, { ...paint(spot.level), adjust: { adj: 14000 }, text: { title: spot.point.text, size: best.size }, inset: 54864 });
      for (const child of spot.own) {
        const next = draw(child);
        const [out, into] = best.sideways ? ['right', 'left'] : ['down', 'up'];
        pen.connect(sideOf(box, out), sideOf(next, into), { kind: Math.abs(child.middle - spot.middle) > 2000 ? 'elbow' : 'straight', tail: false });
      }
      return box;
    };
    draw(place(root, 0));
  },

  hub(pen, points, { x, y, width, height }) {
    const [centre, ...around] = flat(points);
    const [cx, cy] = [x + width / 2, y + height / 2];
    const count = around.length;
    // The middle is a circle, or an oval when its words are long.
    const text = { title: centre.text, bold: true };
    const middle = { height: Math.min(height, width) * 0.4 };
    for (const ratio of [1, 1.2, 1.4, 1.6, 1.8]) {
      middle.width = Math.min(middle.height * ratio, width * 0.4);
      middle.size = pen.fit(text, middle.width * 0.74, middle.height * 0.6, { most: 26 });
      if (middle.size >= 20) break;
    }
    const offset = count === 2 ? 90 : count % 2 || count === 8 ? 0 : 180 / count;
    const angleAt = index => (-90 + offset + 360 / Math.max(1, count) * index) * Math.PI / 180;
    let wide = Math.min(width * 0.28, height * 0.56);
    let tall = 0;
    let ring = null;
    const at = index => [cx + ring[0] * Math.cos(angleAt(index)), cy + ring[1] * Math.sin(angleAt(index))];
    const crowded = () => around.some((_, index) => {
      const [ax, ay] = at(index);
      const [bx, by] = at(index + 1);
      return (count > 1 && Math.abs(ax - bx) < wide * 1.08 && Math.abs(ay - by) < tall * 1.25) || (Math.abs(ax - cx) < (wide + middle.width) / 2 && Math.abs(ay - cy) < (tall + middle.height) / 2 + height * 0.045);
    });
    do {
      tall = Math.min(height * 0.22, wide * 0.5);
      ring = [Math.min((width - wide) / 2, middle.width / 2 + wide / 2 + height * 0.42), (height - tall) / 2];
      wide *= 0.97;
      for (const side of ['width', 'height']) middle[side] *= 0.988;
    } while (crowded() && wide > width * 0.1);
    const size = count ? pen.fitAll(around.map(point => ({ title: point.text })), wide - 150000, tall - 70000, { most: 22 }) : 18;
    const strong = pen.look === 'many' ? { scheme: 'tx2' } : pen.colour(0);
    const hub = pen.shape('Item 1', { x: cx - middle.width / 2, y: cy - middle.height / 2, width: middle.width, height: middle.height }, { preset: 'ellipse', fill: strong, text: { ...text, size: pen.fit(text, middle.width * 0.74, middle.height * 0.6, { most: 26 }) }, inset: 0 });
    // The eight places on an oval that a line can hold on to, going round from the top to the left.
    const eighths = Array.from({ length: 8 }, (_, site) => { const angle = (-90 - 45 * site) * Math.PI / 180; return { site, x: cx + middle.width / 2 * Math.cos(angle), y: cy + middle.height / 2 * Math.sin(angle) }; });
    around.forEach((point, index) => {
      const [px, py] = at(index);
      const style = pen.look === 'many' || pen.tone === 'light' ? pen.style(index) : { fill: soft(strong) };
      const box = pen.shape(`Item ${index + 2}`, { x: px - wide / 2, y: py - tall / 2, width: wide, height: tall }, { ...style, adjust: { adj: 22000 }, text: { title: point.text, size }, inset: 64008 });
      const level = Math.abs(px - cx) / (wide + middle.width) > Math.abs(py - cy) / (tall + middle.height);
      const end = sideOf(box, level ? (px > cx ? 'left' : 'right') : py > cy ? 'up' : 'down');
      const from = eighths.reduce((near, item) => (Math.hypot(item.x - end.x, item.y - end.y) < Math.hypot(near.x - end.x, near.y - end.y) ? item : near));
      pen.connect({ box: hub, ...from }, end, { tail: false, color: pen.colour(index) });
    });
  },

  pyramid(pen, points, { x, y, width, height }) {
    const count = points.length;
    const gap = height * 0.012;
    const texts = points.map(point => ({ title: point.text, more: under(point), bullets: false }));
    // Wider, and with more room at the top, when the top has long words.
    const plans = [];
    for (const slope of [1.5, 1.75, 2]) for (const extra of [1, 1.3, 1.6, 1.9]) {
      const base = Math.min(width, height * slope);
      const each = (height - gap * (count - 1)) / (count - 1 + extra);
      let above = 0;
      const layers = texts.map((text, index) => {
        const tall = index ? each : each * extra;
        const [inner, outer] = [base * above / height, base * (above + tall) / height];
        // The words keep clear of the slanting sides.
        const size = pen.fit(text, index ? inner + (outer - inner) * 0.34 : outer * 0.5, tall * (index ? 0.86 : 0.5), { most: 24 });
        above += tall + gap;
        return { top: above - tall - gap, tall, inner, outer, size };
      });
      const own = Math.min(...layers.slice(count > 1 ? 1 : 0).map(layer => layer.size));
      plans.push({ layers, size: own, good: Math.min(own, 16) * 2 + Math.min(layers[0].size, 14) * 3 });
    }
    const { layers, size } = plans.reduce((best, plan) => (plan.good > best.good ? plan : best));
    layers.forEach(({ top, tall, inner, outer, size: own }, index) => pen.shape(`Item ${index + 1}`, { x: x + (width - outer) / 2, y: y + top, width: outer, height: tall }, { ...pen.style(index), preset: index ? 'trapezoid' : 'triangle', adjust: index ? { adj: (outer - inner) / 2 / Math.min(outer, tall) * 100000 } : null, text: { ...texts[index], size: Math.min(size, own) }, anchor: index ? 'ctr' : 'b', insets: [0, 0, 0, index ? 0 : tall * 0.04] }));
  },

  // Blocks that climb from left to right.
  stairs(pen, points, { x, y, width, height }) {
    const count = points.length;
    const gap = Math.min(width * 0.012, 110000);
    const wide = (width - gap * (count - 1)) / count;
    const low = Math.max(0.3, 0.62 - count * 0.06);
    const detail = points.some(point => point.children.length);
    const texts = points.map(point => ({ title: point.text, more: under(point), bold: detail, align: detail ? 'l' : 'ctr' }));
    const tallAt = index => height * (count > 1 ? low + (1 - low) * index / (count - 1) : 0.7);
    const size = Math.min(...texts.map((text, index) => pen.fit(text, wide - 190000, tallAt(index) - 200000, { most: 24 })));
    points.forEach((_, index) => { const tall = tallAt(index); pen.shape(`Item ${index + 1}`, { x: x + index * (wide + gap), y: y + height - tall, width: wide, height: tall }, { ...pen.style(index), preset: 'round2SameRect', adjust: { adj1: 6000, adj2: 0 }, text: { ...texts[index], size }, anchor: 't', insets: [100584, 128016, 82296, 45720] }); });
  },

  venn(pen, points, { x, y, width, height }) {
    const count = points.length;
    const [cx, cy] = [x + width / 2, y + height / 2];
    const across = count === 1 ? Math.min(width, height) : count === 2 ? Math.min(height, width * 0.6) : count === 3 ? Math.min(height * 0.64, width * 0.55) : Math.min(height * 0.57, width * 0.5);
    // How far each circle sits from the middle, and which way.
    const reach = count === 1 ? 0 : count === 2 ? across * 0.31 : count === 3 ? across * 0.32 : (Math.min(height, width) - across) / 2;
    const drop = count === 3 ? across * 0.08 : 0;
    const ways = points.map((_, index) => (count === 2 ? 180 + index * 180 : -90 + 360 / count * index) * Math.PI / 180);
    const spots = ways.map(way => [cx + reach * (count === 4 ? Math.min(1.35, (width - across) / 2 / reach) : 1) * Math.cos(way), cy + drop + reach * Math.sin(way)]);
    spots.forEach(([px, py], index) => pen.shape(`Circle ${index + 1}`, { x: px - across / 2, y: py - across / 2, width: across, height: across }, { preset: 'ellipse', fill: { scheme: pen.look === 'many' ? `accent${index + 1}` : pen.look, alpha: pen.tone === 'light' ? 22000 : 45000 }, line: { color: pen.look === 'many' ? pen.colour(index) : pen.colour(0), width: 1.5 } }));
    // The words go in the part of each circle that nothing overlaps.
    const texts = points.map(point => ({ title: point.text, more: under(point), bold: true, bullets: false }));
    const room = count === 1 ? { width: across * 0.7, height: across * 0.6 } : { width: across * (count === 3 ? 0.56 : 0.48), height: across * (count === 2 ? 0.6 : 0.34) };
    const size = pen.fitAll(texts, room.width, room.height, { most: 26 });
    spots.forEach(([px, py], index) => { const away = count === 1 ? 0 : across * (count === 4 ? 0.22 : 0.2); const at = [px + Math.cos(ways[index]) * away, py + Math.sin(ways[index]) * away]; pen.shape(`Item ${index + 1}`, { x: at[0] - room.width / 2, y: at[1] - room.height / 2, ...room }, { preset: 'rect', text: { ...texts[index], size }, inset: 0 }); });
  },

  matrix(pen, points, { x, y, width, height }) {
    const count = points.length;
    const gap = Math.min(width, height) * 0.03;
    const rows = Math.ceil(count / 2);
    const tall = (height - gap * (rows - 1)) / rows;
    const texts = points.map(point => ({ title: point.text, more: under(point), bold: true, align: point.children.length ? 'l' : 'ctr' }));
    const wideAt = index => (count % 2 && index === count - 1 ? width : (width - gap) / 2);
    const size = Math.min(...texts.map((text, index) => pen.fit(text, wideAt(index) - 320000, tall - 220000, { most: 28 })));
    points.forEach((point, index) => pen.shape(`Item ${index + 1}`, { x: x + (index % 2) * ((width - gap) / 2 + gap), y: y + Math.floor(index / 2) * (tall + gap), width: wideAt(index), height: tall }, { ...pen.style(index), adjust: { adj: 6000 }, text: { ...texts[index], size }, anchor: point.children.length ? 't' : 'ctr', insets: [146304, 109728, 146304, 91440] }));
  },
};

// ---------------------------------------------------------------------------
// Making one, and reading it back
// ---------------------------------------------------------------------------
export const describeDiagram = (kind, text) => `${diagramKind(kind).name}: ${flat(readPoints(text)).map(point => point.text).join(', ')}`.slice(0, 900);
// recipe: { kind, look: 'accent1' … 'accent6' or 'many', tone: 'solid' or 'light', text }
// Returns one group of shapes, ready to go on a slide.
export function buildDiagram(recipe, { frame, colors, family, id = 2, nextId = id + 1, name = '' }) {
  const { kind = 'steps', look = 'accent1', tone = 'solid', text = '' } = recipe;
  const definition = diagramKind(kind);
  let points = readPoints(text);
  if (!points.length) return null;
  if (!definition.deep) points = points.slice(0, definition.most);
  else if (flat(points).length > definition.most) { const kept = new Set(flat(points).slice(0, definition.most)); const trim = list => list.filter(point => kept.has(point)).map(point => ({ ...point, children: trim(point.children) })); points = trim(points); }
  const pen = new Pen({ colors, look, tone, family, nextId });
  LAYOUTS[definition.id](pen, points, frame);
  const { x, y, width, height } = Object.fromEntries(['x', 'y', 'width', 'height'].map(key => [key, whole(frame[key])]));
  return fragment(`<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="${escapeHtml(name || `Diagram ${id - 1}`)}" descr="${escapeHtml(describeDiagram(kind, text))}"><a:extLst><a:ext uri="${RECIPE}"><pd:diagram xmlns:pd="${RECIPE_SPACE}" kind="${definition.id}" look="${escapeHtml(look)}" tone="${escapeHtml(tone)}">${escapeHtml(text)}</pd:diagram></a:ext></a:extLst></p:cNvPr><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${width}" cy="${height}"/><a:chOff x="${x}" y="${y}"/><a:chExt cx="${width}" cy="${height}"/></a:xfrm></p:grpSpPr>${pen.shapes.join('')}</p:grpSp>`);
}
const recipeNode = group => { const own = group && group.name === 'p:grpSp' ? drawingProperties(group) : null; const list = own ? own.child('a:extLst') : null; const holder = list ? list.all('a:ext').find(node => node.get('uri') === RECIPE) : null; return holder ? holder.elements[0] || null : null; };
export const isDiagram = shape => Boolean(recipeNode(shape));
const wordsIn = shape => { const body = shape ? shape.child('p:txBody') : null; return body ? paragraphsOf(body).map(paragraph => paragraphText(paragraph).replace(/\v/g, ' ').trim()).filter(Boolean) : null; };
// The recipe of a diagram, with any words that were retyped on the slide since.
export function readDiagram(group) {
  const node = recipeNode(group);
  if (!node) return null;
  const { id: kind, deep } = diagramKind(node.get('kind'));
  const points = readPoints(node.textContent);
  const named = new Map();
  for (const shape of shapesIn(group)) if (!named.has(shapeName(shape))) named.set(shapeName(shape), shape);
  const lost = new Set();
  boxesOf(kind, points).forEach((point, index) => {
    const own = wordsIn(named.get(`Item ${index + 1}`));
    if (!own) { if (index < diagramKind(kind).most) lost.add(point); return; }
    const list = wordsIn(named.get(`Points ${index + 1}`)) || own.slice(1);
    if (own.length) [point.text] = own;
    if (deep) { if (own.length > 1) point.text = own.join(' '); return; }
    const old = flat(point.children);
    if (list.length === old.length) old.forEach((child, at) => { child.text = list[at]; }); else point.children = list.map(text => ({ text, children: [] }));
  });
  // A box that was taken off the slide stays off; what was under it moves up.
  const keep = list => list.flatMap(point => (lost.has(point) ? keep(point.children) : [{ ...point, children: keep(point.children) }]));
  return { kind, look: node.get('look', 'accent1'), tone: node.get('tone', 'solid'), text: writePoints(keep(points)) };
}

// ---------------------------------------------------------------------------
// SmartArt from PowerPoint
// ---------------------------------------------------------------------------
export const smartArtOf = shape => (shape && shape.name === 'p:graphicFrame' ? shape.descendant('dgm:relIds') : null);
const FAMILIES = [
  [/gear|cycle(?!.*matrix)/i, 'cycle'], [/radial|cluster|hub/i, 'hub'], [/hierarchy|orgchart|nameandtitle|halfcircle/i, 'tree'], [/pyramid|triangle/i, 'pyramid'],
  [/venn|target/i, 'venn'], [/matrix/i, 'matrix'], [/timeline/i, 'timeline'], [/chevron|arrow/i, 'arrows'], [/stepup|stepdown|stairs/i, 'stairs'], [/hlist|lprocess|column/i, 'columns'], [/process/i, 'steps'],
];
// The points of a SmartArt drawing, and the layout here that is most like its own.
export function readSmartArt(frame, part) {
  const relations = smartArtOf(frame);
  const data = relations ? part.related(relations.get('r:dm')) : null;
  if (!data) return null;
  const points = new Map();
  let top = null;
  let layout = '';
  for (const node of data.root.descendants('dgm:pt')) {
    const type = node.get('type', 'node');
    if (type === 'doc') { top = node.get('modelId'); const set = node.child('dgm:prSet'); layout = set ? set.get('loTypeId', '').split('/').pop() : ''; }
    const body = node.child('dgm:t');
    if (['node', 'asst', 'doc'].includes(type)) points.set(node.get('modelId'), body ? paragraphsOf(body).map(paragraphText).join(' ').replace(/\s+/g, ' ').trim() : '');
  }
  const children = new Map();
  for (const link of data.root.descendants('dgm:cxn')) {
    if (link.get('type', 'parOf') !== 'parOf' || !points.has(link.get('destId'))) continue;
    const from = link.get('srcId');
    if (!children.has(from)) children.set(from, []);
    children.get(from).push({ id: link.get('destId'), order: link.number('srcOrd', 0) });
  }
  const seen = new Set();
  const read = id => (children.get(id) || []).sort((a, b) => a.order - b.order).flatMap(({ id: child }) => {
    if (seen.has(child)) return [];
    seen.add(child);
    const under_ = read(child);
    return points.get(child) ? [{ text: points.get(child), children: under_ }] : under_;
  });
  const roots = read(top);
  if (!roots.length) return null;
  const known = FAMILIES.find(([test]) => test.test(layout));
  const nested = roots.some(point => point.children.length);
  let kind = known ? known[1] : roots.length === 1 && nested ? 'tree' : nested && roots.length <= 5 ? 'columns' : 'list';
  if (boxesOf(kind, roots).length > diagramKind(kind).most) kind = nested ? 'tree' : roots.length > 8 ? 'steps' : 'list';
  return { kind, look: 'accent1', tone: 'solid', text: writePoints(roots) };
}

// The drawing PowerPoint keeps of its SmartArt, as shapes of the slide's own.
// size: how big it really is on the slide, which the drawing was made for.
// Returns the new group, not yet on the slide, or null when the file holds no drawing.
export function smartArtShapes(frame, part, { id, nextId = id + 1, size = null }) {
  const relations = smartArtOf(frame);
  const drawing = relations ? diagramShapes(relations, part) : null;
  const place = transformNode(frame);
  if (!drawing || !place || !shapesIn(drawing.root).length) return null;
  const own = drawingProperties(frame);
  const { x, y, width, height } = readTransform(place);
  const real = size ? { width: whole(size.width), height: whole(size.height) } : { width, height };
  const group = fragment(`<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="${escapeHtml(own.get('name', 'Diagram'))}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${width}" cy="${height}"/><a:chOff x="0" y="0"/><a:chExt cx="${real.width}" cy="${real.height}"/></a:xfrm></p:grpSpPr></p:grpSp>`);
  for (const name of ['descr', 'title']) if (own.get(name)) drawingProperties(group).set(name, own.get(name));
  let next = nextId;
  const linked = new Map();
  const convert = shape => {
    const copy = shape.clone();
    const holder = copy.elements.find(node => /^p:nv\w*Pr$/.test(node.name));
    if (!holder) return [];
    copy.set('modelId', null);
    const label = holder.child('p:cNvPr');
    label.set('id', next);
    if (!label.get('name')) label.set('name', `Shape ${next - 1}`);
    next += 1;
    if (!holder.child('p:nvPr')) holder.append(element('p:nvPr'));
    // Pictures and links belong to the drawing; the slide needs links of its own to them.
    for (const node of [copy, ...copy.descendants()]) for (const [name, value] of Object.entries(node.attributes || {})) {
      if (!/^r:/.test(name) || !value) continue;
      if (!linked.has(value)) { const relation = drawing.part.relation(value); const target = relation ? (relation.external ? relation.target : drawing.part.owner.part(relation.target)) : null; linked.set(value, target ? part.relate(target, relation.type, relation.external ? { external: true } : undefined) : null); }
      node.set(name, linked.get(value));
    }
    if (copy.name === 'p:grpSp') {
      for (const inner of shapesIn(copy)) inner.replaceWith(...convert(inner));
      return [copy];
    }
    const words = copy.child('p:txXfrm');
    const body = copy.child('p:txBody');
    const settings = body ? body.child('a:bodyPr') : null;
    if (words) words.detach();
    if (!words || !settings) return [copy];
    if (!body.child('a:lstStyle')) body.insertBefore(body.child('a:p'), element('a:lstStyle'));
    const fixed = settings.child('a:noAutofit');
    if (fixed) fixed.replaceWith(element('a:normAutofit'));
    // SmartArt keeps the place of its words apart from the shape. Here it becomes the margins ...
    const outer = readTransform(transformNode(copy));
    const inner = readTransform(words);
    const area = textArea(shapeGeometry(propertiesOf(copy), outer.width, outer.height));
    const edges = [inner.x - outer.x - area.left, inner.y - outer.y - area.top, area.right - (inner.x - outer.x + inner.width), area.bottom - (inner.y - outer.y + inner.height)];
    const turned = ((inner.rotation % 360) + 360) % 360;
    if (turned === 180) edges.push(...edges.splice(0, 2));
    const margins = [['lIns', 91440], ['tIns', 45720], ['rIns', 91440], ['bIns', 45720]].map(([name, usual], side) => [name, settings.number(name, usual) + edges[side]]);
    if (turned % 180 === 0 && margins.every(([, value], side) => value > -0.03 * (side % 2 ? inner.height : inner.width))) {
      for (const [name, value] of margins) settings.set(name, Math.max(0, whole(value)));
      if (turned) settings.set('rot', whole((settings.number('rot', 0) + turned * 60000) % 21600000));
      return [copy];
    }
    // ... or, when they sit partly outside it or at an angle of their own, a box of words on top.
    if (!wordsIn(copy).length) return [copy];
    const caption = copy.clone();
    drawingProperties(caption).set('id', next);
    drawingProperties(caption).set('name', `Text ${next - 1}`);
    next += 1;
    const turn = outer.rotation * Math.PI / 180;
    const across = (inner.x + inner.width / 2 - outer.x - outer.width / 2) * (outer.flipH ? -1 : 1);
    const down = (inner.y + inner.height / 2 - outer.y - outer.height / 2) * (outer.flipV ? -1 : 1);
    const middle = [outer.x + outer.width / 2 + across * Math.cos(turn) - down * Math.sin(turn), outer.y + outer.height / 2 + across * Math.sin(turn) + down * Math.cos(turn)];
    const angle = whole((outer.rotation + turned) % 360 * 60000);
    propertiesOf(caption).replaceWith(fragment(`<p:spPr><a:xfrm${angle ? ` rot="${angle}"` : ''}><a:off x="${whole(middle[0] - inner.width / 2)}" y="${whole(middle[1] - inner.height / 2)}"/><a:ext cx="${inner.width}" cy="${inner.height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln><a:effectLst/></p:spPr>`));
    for (const paragraph of paragraphsOf(body).slice(1)) paragraph.detach();
    paragraphsOf(body)[0].replaceWith(element('a:p'));
    return [copy, caption];
  };
  for (const shape of shapesIn(drawing.root)) group.append(...convert(shape));
  return group;
}
