// Polymath Slides: shape outlines.
//
// PowerPoint describes every shape, preset or freeform, as a list of formulas and
// a path. This works those out for a given size, giving SVG paths, the area text
// sits in, the yellow adjustment handles and the points connectors join to.

import { PRESET_SHAPES } from './preset-geometry.mjs';
import { EMU_PER_PIXEL, clamp } from './units.mjs';

const RADIANS = Math.PI / (180 * 60000);
const PIXEL = 1 / EMU_PER_PIXEL;

function builtInGuides(width, height) {
  const short = Math.min(width, height);
  const guides = {
    w: width, h: height, l: 0, t: 0, r: width, b: height, hc: width / 2, vc: height / 2, ss: short, ls: Math.max(width, height),
    cd2: 10800000, cd4: 5400000, cd8: 2700000, '3cd4': 16200000, '3cd8': 8100000, '5cd8': 13500000, '7cd8': 18900000,
  };
  for (const divisor of [2, 3, 4, 5, 6, 8, 10, 12, 16, 32]) {
    guides['wd' + divisor] = width / divisor;
    guides['hd' + divisor] = height / divisor;
    guides['ssd' + divisor] = short / divisor;
  }
  return guides;
}

class GuideTable {
  constructor(width, height) { this.values = builtInGuides(width, height); }
  value(token) {
    if (token === undefined) return 0;
    const known = this.values[token];
    if (known !== undefined) return known;
    const number = Number(token);
    return Number.isFinite(number) ? number : 0;
  }
  evaluate(formula) {
    const tokens = formula.trim().split(/\s+/);
    const x = this.value(tokens[1]);
    const y = this.value(tokens[2]);
    const z = this.value(tokens[3]);
    switch (tokens[0]) {
      case 'val': return x;
      case '*/': return z === 0 ? 0 : (x * y) / z;
      case '+-': return x + y - z;
      case '+/': return z === 0 ? 0 : (x + y) / z;
      case '?:': return x > 0 ? y : z;
      case 'abs': return Math.abs(x);
      case 'at2': return Math.atan2(y, x) / RADIANS;
      case 'cat2': return x * Math.cos(Math.atan2(z, y));
      case 'sat2': return x * Math.sin(Math.atan2(z, y));
      case 'cos': return x * Math.cos(y * RADIANS);
      case 'sin': return x * Math.sin(y * RADIANS);
      case 'tan': return x * Math.tan(y * RADIANS);
      case 'max': return Math.max(x, y);
      case 'min': return Math.min(x, y);
      case 'mod': return Math.sqrt(x * x + y * y + z * z);
      case 'pin': return y < x ? x : y > z ? z : y;
      case 'sqrt': return Math.sqrt(Math.max(0, x));
      default: return this.value(tokens[0]);
    }
  }
}

const number = value => String(Math.round(value * 1000) / 1000);

// Turns one path description into an SVG "d", converting the format's
// "start angle, swing angle" arcs into end-point arcs.
function drawPath(path, guides, width, height) {
  const scaleX = path.w ? width / path.w : 1;
  const scaleY = path.h ? height / path.h : 1;
  const tokens = path.d ? path.d.split(' ') : [];
  const output = [];
  let position = 0;
  let currentX = 0;
  let currentY = 0;
  let startX = 0;
  let startY = 0;
  const next = () => { position += 1; return guides.value(tokens[position - 1]); };
  const x = value => number(value * scaleX * PIXEL);
  const y = value => number(value * scaleY * PIXEL);
  while (position < tokens.length) {
    const command = tokens[position];
    position += 1;
    if (command === 'M') {
      currentX = next(); currentY = next();
      startX = currentX; startY = currentY;
      output.push('M', x(currentX), y(currentY));
    } else if (command === 'L') {
      currentX = next(); currentY = next();
      output.push('L', x(currentX), y(currentY));
    } else if (command === 'C') {
      const points = [next(), next(), next(), next(), next(), next()];
      output.push('C', x(points[0]), y(points[1]), x(points[2]), y(points[3]), x(points[4]), y(points[5]));
      currentX = points[4]; currentY = points[5];
    } else if (command === 'Q') {
      const points = [next(), next(), next(), next()];
      output.push('Q', x(points[0]), y(points[1]), x(points[2]), y(points[3]));
      currentX = points[2]; currentY = points[3];
    } else if (command === 'A') {
      const radiusX = Math.abs(next());
      const radiusY = Math.abs(next());
      const start = next() * RADIANS;
      let swing = next() * RADIANS;
      if (radiusX === 0 || radiusY === 0 || swing === 0) continue;
      swing = clamp(swing, -2 * Math.PI, 2 * Math.PI);
      // The angles are those of the drawn arc; an ellipse's own parameter differs.
      const parameter = angle => {
        const raw = Math.atan2(radiusX * Math.sin(angle), radiusY * Math.cos(angle));
        return raw + 2 * Math.PI * Math.round((angle - raw) / (2 * Math.PI));
      };
      const from = parameter(start);
      const to = Math.abs(swing) >= 2 * Math.PI - 1e-6 ? from + Math.sign(swing) * 2 * Math.PI : parameter(start + swing);
      const centreX = currentX - radiusX * Math.cos(from);
      const centreY = currentY - radiusY * Math.sin(from);
      const pieces = Math.max(1, Math.ceil(Math.abs(to - from) / Math.PI - 1e-6));
      for (let piece = 1; piece <= pieces; piece += 1) {
        const angle = from + ((to - from) * piece) / pieces;
        currentX = centreX + radiusX * Math.cos(angle);
        currentY = centreY + radiusY * Math.sin(angle);
        const large = Math.abs(to - from) / pieces > Math.PI + 1e-6 ? 1 : 0;
        output.push('A', number(radiusX * scaleX * PIXEL), number(radiusY * scaleY * PIXEL), '0', large, swing > 0 ? 1 : 0, x(currentX), y(currentY));
      }
    } else if (command === 'Z') {
      output.push('Z');
      currentX = startX; currentY = startY;
    }
  }
  return output.join(' ');
}

function evaluateDefinition(definition, adjustments, width, height) {
  const guides = new GuideTable(width, height);
  for (const [name, formula] of definition.av || []) {
    guides.values[name] = adjustments && adjustments[name] !== undefined ? adjustments[name] : guides.evaluate(formula);
  }
  if (adjustments) for (const name of Object.keys(adjustments)) if (guides.values[name] === undefined) guides.values[name] = adjustments[name];
  for (const [name, formula] of definition.gd || []) guides.values[name] = guides.evaluate(formula);
  return guides;
}

function resolveGeometry(definition, adjustments, width, height) {
  const guides = evaluateDefinition(definition, adjustments, width, height);
  const box = definition.rect || ['l', 't', 'r', 'b'];
  return {
    paths: definition.p.map(path => ({ d: drawPath(path, guides, width, height), fill: path.f || 'norm', stroke: path.s !== 0 })),
    textBox: {
      left: guides.value(box[0]) * PIXEL, top: guides.value(box[1]) * PIXEL,
      right: guides.value(box[2]) * PIXEL, bottom: guides.value(box[3]) * PIXEL,
    },
    sites: (definition.cx || []).map(([angle, siteX, siteY]) => ({ angle: guides.value(angle) / 60000, x: guides.value(siteX) * PIXEL, y: guides.value(siteY) * PIXEL })),
    handles: (definition.ah || []).map(handle => ({ x: guides.value(handle.x) * PIXEL, y: guides.value(handle.y) * PIXEL, definition: handle })),
    guides,
    definition,
    adjustments: adjustments || {},
    width,
    height,
  };
}

export function hasPreset(name) { return Object.prototype.hasOwnProperty.call(PRESET_SHAPES, name); }

export function presetGeometry(name, adjustments, width, height) {
  return resolveGeometry(PRESET_SHAPES[hasPreset(name) ? name : 'rect'], adjustments, width, height);
}

export function defaultAdjustments(name) {
  const values = {};
  if (!hasPreset(name)) return values;
  for (const [key, formula] of PRESET_SHAPES[name].av || []) values[key] = Number(formula.replace('val ', ''));
  return values;
}

// <a:custGeom>: the same formula language, written out in the slide itself.
export function definitionFromCustom(node) {
  const guideList = name => {
    const holder = node.child(name);
    return holder ? holder.all('a:gd').map(guide => [guide.get('name', ''), guide.get('fmla', 'val 0')]) : [];
  };
  const pointsOf = step => step.all('a:pt').map(point => point.get('x', '0') + ' ' + point.get('y', '0')).join(' ');
  const definition = { av: guideList('a:avLst'), gd: guideList('a:gdLst'), p: [] };
  const handles = node.child('a:ahLst');
  if (handles) {
    definition.ah = handles.elements.map(handle => {
      const position = handle.child('a:pos');
      return { ...handle.attributes, t: handle.name === 'a:ahXY' ? 'xy' : 'polar', x: position ? position.get('x', '0') : '0', y: position ? position.get('y', '0') : '0' };
    });
  }
  const sites = node.child('a:cxnLst');
  if (sites) definition.cx = sites.all('a:cxn').map(site => { const position = site.child('a:pos'); return [site.get('ang', '0'), position ? position.get('x', '0') : '0', position ? position.get('y', '0') : '0']; });
  const box = node.child('a:rect');
  if (box) definition.rect = [box.get('l', 'l'), box.get('t', 't'), box.get('r', 'r'), box.get('b', 'b')];
  const list = node.child('a:pathLst');
  for (const path of list ? list.all('a:path') : []) {
    const commands = [];
    for (const step of path.elements) {
      if (step.name === 'a:moveTo') commands.push('M ' + pointsOf(step));
      else if (step.name === 'a:lnTo') commands.push('L ' + pointsOf(step));
      else if (step.name === 'a:cubicBezTo') commands.push('C ' + pointsOf(step));
      else if (step.name === 'a:quadBezTo') commands.push('Q ' + pointsOf(step));
      else if (step.name === 'a:arcTo') commands.push(`A ${step.get('wR', '0')} ${step.get('hR', '0')} ${step.get('stAng', '0')} ${step.get('swAng', '0')}`);
      else if (step.name === 'a:close') commands.push('Z');
    }
    const entry = { d: commands.join(' '), w: path.number('w', 0), h: path.number('h', 0) };
    if (path.has('fill')) entry.f = path.get('fill');
    if (path.has('stroke') && !path.flag('stroke', true)) entry.s = 0;
    definition.p.push(entry);
  }
  return definition;
}

export function customGeometry(node, width, height) {
  return resolveGeometry(definitionFromCustom(node), null, width, height);
}

// The geometry of a shape's properties element, whichever kind it has.
export function readAdjustments(presetNode) {
  const values = {};
  const list = presetNode ? presetNode.child('a:avLst') : null;
  for (const guide of list ? list.all('a:gd') : []) {
    const formula = guide.get('fmla', '');
    if (formula.startsWith('val ')) values[guide.get('name', '')] = Number(formula.slice(4)) || 0;
  }
  return values;
}

export function shapeGeometry(properties, width, height, fallback = 'rect') {
  const custom = properties ? properties.child('a:custGeom') : null;
  if (custom) return customGeometry(custom, width, height);
  const preset = properties ? properties.child('a:prstGeom') : null;
  return presetGeometry(preset ? preset.get('prst', fallback) : fallback, readAdjustments(preset), width, height);
}

// Dragging a yellow handle: find the adjust values that bring the handle nearest
// to the pointer. The formulas can be anything, so it is solved by search.
export function solveHandle(geometry, handleIndex, pointerX, pointerY) {
  const handle = geometry.definition.ah[handleIndex];
  const values = { ...geometry.adjustments };
  const positionFor = candidate => {
    const guides = evaluateDefinition(geometry.definition, candidate, geometry.width, geometry.height);
    return { x: guides.value(handle.x) * PIXEL, y: guides.value(handle.y) * PIXEL, guides };
  };
  const currentGuides = geometry.guides;
  const search = (reference, low, high, distance) => {
    if (!reference) return;
    let from = currentGuides.value(low);
    let to = currentGuides.value(high);
    if (to < from) [from, to] = [to, from];
    if (from === to) { from = -100000; to = 100000; }
    if (to > 1e8) to = 200000;
    if (from < -1e8) from = -200000;
    let best = currentGuides.value(reference);
    let bestDistance = distance(positionFor({ ...values, [reference]: best }));
    let span = to - from;
    let middle = (from + to) / 2;
    for (let round = 0; round < 6; round += 1) {
      const steps = round === 0 ? 48 : 12;
      for (let step = 0; step <= steps; step += 1) {
        const candidate = clamp(middle - span / 2 + (span * step) / steps, from, to);
        const measured = distance(positionFor({ ...values, [reference]: candidate }));
        if (measured < bestDistance - 1e-9) { best = candidate; bestDistance = measured; }
      }
      middle = best;
      span /= round === 0 ? 16 : 6;
    }
    values[reference] = Math.round(best);
  };
  if (handle.t === 'xy') {
    search(handle.gdRefX, handle.minX, handle.maxX, position => Math.abs(position.x - pointerX));
    search(handle.gdRefY, handle.minY, handle.maxY, position => Math.abs(position.y - pointerY));
  } else {
    const distance = position => Math.hypot(position.x - pointerX, position.y - pointerY);
    search(handle.gdRefAng, handle.minAng, handle.maxAng, distance);
    search(handle.gdRefR, handle.minR, handle.maxR, distance);
  }
  return values;
}
