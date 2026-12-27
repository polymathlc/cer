// Polymath Slides: turning fills, outlines and effects into SVG and CSS.

import { rgbToCss, rgbToHex, mixColors } from './color.mjs';
import { round, clamp, pointsToPixels } from './units.mjs';

const SVG = 'http://www.w3.org/2000/svg';
let counter = 0;
export const uniqueId = prefix => { counter += 1; return `${prefix}-${counter}`; };

export function svgElement(name, attributes = {}, children = []) {
  const node = document.createElementNS(SVG, name);
  for (const key of Object.keys(attributes)) if (attributes[key] !== null && attributes[key] !== undefined) node.setAttribute(key, attributes[key]);
  for (const child of children) if (child) node.appendChild(child);
  return node;
}

// The 8 × 8 dot patterns behind PowerPoint's pattern fills, one byte per row.
export const PATTERNS = {
  pct5: [0x80, 0, 0, 0, 0x08, 0, 0, 0], pct10: [0x80, 0, 0x08, 0, 0x80, 0, 0x08, 0], pct20: [0x88, 0, 0x22, 0, 0x88, 0, 0x22, 0], pct25: [0x88, 0x22, 0x88, 0x22, 0x88, 0x22, 0x88, 0x22],
  pct30: [0xaa, 0x44, 0xaa, 0x11, 0xaa, 0x44, 0xaa, 0x11], pct40: [0xaa, 0x51, 0xaa, 0x55, 0xaa, 0x15, 0xaa, 0x55], pct50: [0xaa, 0x55, 0xaa, 0x55, 0xaa, 0x55, 0xaa, 0x55],
  pct60: [0x77, 0xaa, 0xdd, 0xaa, 0x77, 0xaa, 0xdd, 0xaa], pct70: [0x77, 0xdd, 0x77, 0xdd, 0x77, 0xdd, 0x77, 0xdd], pct75: [0x77, 0xff, 0xdd, 0xff, 0x77, 0xff, 0xdd, 0xff],
  pct80: [0xef, 0xff, 0x7e, 0xff, 0xf7, 0xff, 0xe7, 0xff], pct90: [0xff, 0xff, 0xff, 0xf7, 0xff, 0xff, 0xff, 0x7f],
  horz: [0xff, 0, 0, 0, 0, 0, 0, 0], vert: [0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80],
  ltHorz: [0xff, 0, 0, 0, 0xff, 0, 0, 0], ltVert: [0x88, 0x88, 0x88, 0x88, 0x88, 0x88, 0x88, 0x88], dkHorz: [0xff, 0xff, 0, 0, 0xff, 0xff, 0, 0], dkVert: [0xcc, 0xcc, 0xcc, 0xcc, 0xcc, 0xcc, 0xcc, 0xcc],
  narHorz: [0xff, 0, 0xff, 0, 0xff, 0, 0xff, 0], narVert: [0xaa, 0xaa, 0xaa, 0xaa, 0xaa, 0xaa, 0xaa, 0xaa], dashHorz: [0xf0, 0, 0, 0, 0x0f, 0, 0, 0], dashVert: [0x80, 0x80, 0x80, 0x80, 0x08, 0x08, 0x08, 0x08],
  cross: [0xff, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80], diagCross: [0x81, 0x42, 0x24, 0x18, 0x18, 0x24, 0x42, 0x81],
  dnDiag: [0x80, 0x40, 0x20, 0x10, 0x08, 0x04, 0x02, 0x01], upDiag: [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80],
  ltDnDiag: [0x88, 0x44, 0x22, 0x11, 0x88, 0x44, 0x22, 0x11], ltUpDiag: [0x11, 0x22, 0x44, 0x88, 0x11, 0x22, 0x44, 0x88], dkDnDiag: [0xcc, 0x66, 0x33, 0x99, 0xcc, 0x66, 0x33, 0x99], dkUpDiag: [0x33, 0x66, 0xcc, 0x99, 0x33, 0x66, 0xcc, 0x99],
  wdDnDiag: [0xc1, 0xe0, 0x70, 0x38, 0x1c, 0x0e, 0x07, 0x83], wdUpDiag: [0x83, 0x07, 0x0e, 0x1c, 0x38, 0x70, 0xe0, 0xc1], dashDnDiag: [0, 0, 0x88, 0x44, 0x22, 0x11, 0, 0], dashUpDiag: [0, 0, 0x11, 0x22, 0x44, 0x88, 0, 0],
  smCheck: [0x99, 0x66, 0x66, 0x99, 0x99, 0x66, 0x66, 0x99], lgCheck: [0xf0, 0xf0, 0xf0, 0xf0, 0x0f, 0x0f, 0x0f, 0x0f], smGrid: [0xff, 0x88, 0x88, 0x88, 0xff, 0x88, 0x88, 0x88], lgGrid: [0xff, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80],
  dotGrid: [0xaa, 0, 0x80, 0, 0x80, 0, 0x80, 0], dotDmnd: [0x80, 0, 0x22, 0, 0x08, 0, 0x22, 0], openDmnd: [0x82, 0x44, 0x28, 0x10, 0x28, 0x44, 0x82, 0x01], solidDmnd: [0x10, 0x38, 0x7c, 0xfe, 0x7c, 0x38, 0x10, 0],
  horzBrick: [0xff, 0x80, 0x80, 0x80, 0xff, 0x08, 0x08, 0x08], diagBrick: [0x01, 0x02, 0x04, 0x08, 0x18, 0x24, 0x42, 0x81], trellis: [0xff, 0x66, 0xff, 0x99, 0xff, 0x66, 0xff, 0x99], sphere: [0x77, 0x89, 0x8f, 0x8f, 0x77, 0x98, 0xf8, 0xf8],
  weave: [0x88, 0x54, 0x22, 0x45, 0x88, 0x14, 0x22, 0x51], plaid: [0xaa, 0x55, 0xaa, 0x55, 0xf0, 0xf0, 0xf0, 0xf0], divot: [0, 0x10, 0x08, 0x10, 0, 0x01, 0x80, 0x01], shingle: [0x03, 0x84, 0x48, 0x30, 0x0c, 0x02, 0x01, 0x01],
  wave: [0, 0x18, 0x25, 0xc0, 0, 0x18, 0x25, 0xc0], zigZag: [0x81, 0x42, 0x24, 0x18, 0x81, 0x42, 0x24, 0x18], smConfetti: [0x80, 0x10, 0x02, 0x40, 0x08, 0x01, 0x20, 0x04], lgConfetti: [0x8d, 0x0c, 0xc0, 0xd8, 0x1b, 0x03, 0x30, 0xb1],
};
export const PATTERN_NAMES = Object.keys(PATTERNS);

function patternPath(preset) {
  const rows = PATTERNS[preset] || PATTERNS.pct50;
  let path = '';
  rows.forEach((row, y) => {
    for (let x = 0; x < 8; x += 1) if (row & (0x80 >> x)) path += `M${x} ${y}h1v1h-1z`;
  });
  return path;
}

// ---------------------------------------------------------------------------
// Fills inside an SVG
// ---------------------------------------------------------------------------
export class SvgPainter {
  // media.url(part) gives an address for a picture in the file.
  constructor(media) {
    this.media = media;
    this.defs = svgElement('defs');
  }
  hasDefinitions() { return this.defs.childNodes.length > 0; }

  // Returns { paint, opacity } for use as fill or stroke.
  paint(fill, width, height, rotation = 0) {
    if (!fill || fill.kind === 'none') return { paint: 'none', opacity: 1 };
    if (fill.kind === 'solid') return { paint: '#' + rgbToHex(fill.color), opacity: fill.color.a };
    if (fill.kind === 'gradient') return { paint: `url(#${this.gradient(fill, width, height, rotation)})`, opacity: 1 };
    if (fill.kind === 'pattern') return { paint: `url(#${this.pattern(fill)})`, opacity: 1 };
    if (fill.kind === 'picture') return { paint: `url(#${this.picture(fill, width, height)})`, opacity: fill.opacity };
    return { paint: 'none', opacity: 1 };
  }

  gradient(fill, width, height, rotation) {
    const id = uniqueId('gradient');
    const stops = fill.stops.map(stop => svgElement('stop', { offset: `${round(stop.position * 100, 3)}%`, 'stop-color': '#' + rgbToHex(stop.color), 'stop-opacity': stop.color.a < 1 ? round(stop.color.a, 3) : null }));
    const safeWidth = Math.max(width, 0.01);
    const safeHeight = Math.max(height, 0.01);
    if (!fill.path) {
      const line = gradientLine(fill, safeWidth, safeHeight, rotation);
      this.defs.appendChild(svgElement('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: round(line.x1, 3), y1: round(line.y1, 3), x2: round(line.x2, 3), y2: round(line.y2, 3) }, stops));
      return id;
    }
    const centreX = safeWidth * (fill.focus.l + (1 - fill.focus.l - fill.focus.r) / 2);
    const centreY = safeHeight * (fill.focus.t + (1 - fill.focus.t - fill.focus.b) / 2);
    const reachX = Math.max(centreX, safeWidth - centreX);
    const reachY = Math.max(centreY, safeHeight - centreY);
    // The colour runs from the focus out to the corners.
    const stretch = fill.path === 'circle' ? Math.SQRT2 : 1.1;
    this.defs.appendChild(svgElement('radialGradient', {
      id, gradientUnits: 'userSpaceOnUse', cx: 0, cy: 0, r: 1, gradientTransform: `translate(${round(centreX, 3)} ${round(centreY, 3)}) scale(${round(reachX * stretch, 3)} ${round(reachY * stretch, 3)})`,
    }, stops));
    return id;
  }

  pattern(fill) {
    const id = uniqueId('pattern');
    this.defs.appendChild(svgElement('pattern', { id, patternUnits: 'userSpaceOnUse', width: 8, height: 8 }, [
      svgElement('rect', { width: 8, height: 8, fill: '#' + rgbToHex(fill.background), 'fill-opacity': fill.background.a }),
      svgElement('path', { d: patternPath(fill.preset), fill: '#' + rgbToHex(fill.foreground), 'fill-opacity': fill.foreground.a, 'shape-rendering': 'crispEdges' }),
    ]));
    return id;
  }

  picture(fill, width, height) {
    const id = uniqueId('picture');
    const href = fill.image ? this.media.url(fill.image) : fill.address;
    if (fill.tile) {
      const size = fill.image ? this.media.size(fill.image) : null;
      const tileWidth = Math.max(1, (size ? size.width : 96) * fill.tile.scaleX);
      const tileHeight = Math.max(1, (size ? size.height : 96) * fill.tile.scaleY);
      const alignX = /r$/.test(fill.tile.align) ? width - tileWidth : /^(t|ctr|b)$/.test(fill.tile.align) ? (width - tileWidth) / 2 : 0;
      const alignY = /^b/.test(fill.tile.align) ? height - tileHeight : /^(l|ctr|r)$/.test(fill.tile.align) ? (height - tileHeight) / 2 : 0;
      this.defs.appendChild(svgElement('pattern', { id, patternUnits: 'userSpaceOnUse', x: round(alignX + fill.tile.x), y: round(alignY + fill.tile.y), width: round(tileWidth), height: round(tileHeight) }, [
        svgElement('image', { href, width: round(tileWidth), height: round(tileHeight), preserveAspectRatio: 'none' }),
      ]));
      return id;
    }
    const box = pictureBox(fill, width, height);
    const filter = this.pictureFilter(fill);
    this.defs.appendChild(svgElement('pattern', { id, patternUnits: 'userSpaceOnUse', x: 0, y: 0, width: Math.max(1, round(width)), height: Math.max(1, round(height)) }, [
      svgElement('image', { href, x: round(box.x), y: round(box.y), width: round(box.width), height: round(box.height), preserveAspectRatio: 'none', filter: filter ? `url(#${filter})` : null }),
    ]));
    return id;
  }

  // Recolouring, brightness and contrast of a picture, as an SVG filter.
  pictureFilter(fill) {
    const steps = pictureFilterSteps(fill);
    if (!steps.length) return null;
    const id = uniqueId('recolour');
    this.defs.appendChild(svgElement('filter', { id, x: 0, y: 0, width: 1, height: 1, 'color-interpolation-filters': 'sRGB' }, steps));
    return id;
  }

  arrow(end, line, atStart) {
    const id = uniqueId('arrow');
    const paint = line.fill.kind === 'solid' ? line.fill.color : line.fill.kind === 'gradient' ? line.fill.stops[line.fill.stops.length - 1].color : { r: 0, g: 0, b: 0, a: 1 };
    const { width, length } = arrowSize(end, line.width);
    const color = '#' + rgbToHex(paint);
    let shape;
    if (end.type === 'oval') shape = svgElement('ellipse', { cx: length / 2, cy: width / 2, rx: length / 2, ry: width / 2, fill: color });
    else if (end.type === 'diamond') shape = svgElement('path', { d: `M0 ${width / 2}L${length / 2} 0L${length} ${width / 2}L${length / 2} ${width}Z`, fill: color });
    else if (end.type === 'stealth') shape = svgElement('path', { d: `M0 0L${length} ${width / 2}L0 ${width}L${length * 0.35} ${width / 2}Z`, fill: color });
    else if (end.type === 'arrow') {
      const inset = line.width / 2;
      shape = svgElement('path', { d: `M${inset} ${inset}L${length - inset} ${width / 2}L${inset} ${width - inset}`, fill: 'none', stroke: color, 'stroke-width': line.width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    } else shape = svgElement('path', { d: `M0 0L${length} ${width / 2}L0 ${width}Z`, fill: color });
    const centred = end.type === 'oval' || end.type === 'diamond';
    this.defs.appendChild(svgElement('marker', {
      id, markerUnits: 'userSpaceOnUse', markerWidth: length, markerHeight: width, refX: centred ? length / 2 : length, refY: width / 2, orient: atStart ? 'auto-start-reverse' : 'auto', overflow: 'visible', 'fill-opacity': paint.a < 1 ? paint.a : null,
    }, [shape]));
    return id;
  }
}

const ARROW_SCALE = { sm: 2, med: 3, lg: 5 };
export function arrowSize(end, lineWidth) {
  const base = Math.max(lineWidth, pointsToPixels(1.5));
  return { width: round(base * (ARROW_SCALE[end.width] || 3), 3), length: round(base * (ARROW_SCALE[end.length] || 3), 3) };
}
// How far to pull the line back so its square end does not poke past the tip.
export function arrowInset(end, lineWidth) {
  if (!end || end.type === 'oval' || end.type === 'diamond' || end.type === 'arrow') return end && end.type === 'arrow' ? lineWidth * 0.5 : 0;
  const { length } = arrowSize(end, lineWidth);
  return end.type === 'stealth' ? length * 0.6 : length * 0.85;
}

function gradientLine(fill, width, height, rotation) {
  let angle = fill.angle;
  if (!fill.withShape) angle -= rotation;
  let radians = angle * Math.PI / 180;
  if (fill.scaled) radians = Math.atan2(Math.sin(radians) * height, Math.cos(radians) * width);
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const reach = (Math.abs(width * cosine) + Math.abs(height * sine)) / 2;
  return { x1: width / 2 - cosine * reach, y1: height / 2 - sine * reach, x2: width / 2 + cosine * reach, y2: height / 2 + sine * reach };
}

// Where the whole picture goes so that the uncropped part fills the frame.
export function pictureBox(fill, width, height) {
  const inset = fill.inset || { l: 0, t: 0, r: 0, b: 0 };
  const crop = fill.crop || { l: 0, t: 0, r: 0, b: 0 };
  const left = width * inset.l;
  const top = height * inset.t;
  const visibleWidth = width * (1 - inset.l - inset.r);
  const visibleHeight = height * (1 - inset.t - inset.b);
  const fullWidth = visibleWidth / Math.max(0.0001, 1 - crop.l - crop.r);
  const fullHeight = visibleHeight / Math.max(0.0001, 1 - crop.t - crop.b);
  return { x: left - fullWidth * crop.l, y: top - fullHeight * crop.t, width: fullWidth, height: fullHeight };
}

export function pictureFilterSteps(fill) {
  const steps = [];
  if (fill.grayscale || fill.duotone || fill.blackAndWhite !== null && fill.blackAndWhite !== undefined) {
    steps.push(svgElement('feColorMatrix', { type: 'matrix', values: '.299 .587 .114 0 0 .299 .587 .114 0 0 .299 .587 .114 0 0 0 0 0 1 0' }));
  }
  if (fill.blackAndWhite !== null && fill.blackAndWhite !== undefined) {
    const slope = 255;
    const transfer = ['R', 'G', 'B'].map(channel => svgElement('feFunc' + channel, { type: 'linear', slope, intercept: round(0.5 - slope * fill.blackAndWhite, 3) }));
    steps.push(svgElement('feComponentTransfer', {}, transfer));
  }
  if (fill.duotone && fill.duotone.length >= 2) {
    const [dark, light] = fill.duotone;
    const table = key => `${round(dark[key] / 255, 4)} ${round(light[key] / 255, 4)}`;
    steps.push(svgElement('feComponentTransfer', {}, [
      svgElement('feFuncR', { type: 'table', tableValues: table('r') }), svgElement('feFuncG', { type: 'table', tableValues: table('g') }), svgElement('feFuncB', { type: 'table', tableValues: table('b') }),
    ]));
  }
  if (fill.saturation !== undefined && fill.saturation !== 1) steps.push(svgElement('feColorMatrix', { type: 'saturate', values: round(Math.max(0, fill.saturation), 3) }));
  if (fill.brightness || fill.contrast) {
    const contrast = clamp(fill.contrast || 0, -1, 0.99);
    const slope = contrast >= 0 ? 1 / (1 - contrast) : 1 + contrast;
    const intercept = 0.5 - 0.5 * slope + (fill.brightness || 0);
    steps.push(svgElement('feComponentTransfer', {}, ['R', 'G', 'B'].map(channel => svgElement('feFunc' + channel, { type: 'linear', slope: round(slope, 4), intercept: round(intercept, 4) }))));
  }
  return steps;
}

// ---------------------------------------------------------------------------
// Outlines
// ---------------------------------------------------------------------------
export const DASHES = {
  solid: null, dot: [1, 3], sysDot: [1, 1], dash: [4, 3], sysDash: [3, 1], lgDash: [8, 3], dashDot: [4, 3, 1, 3], sysDashDot: [3, 1, 1, 1], lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDashDotDot: [3, 1, 1, 1, 1, 1],
};
export function dashArray(line) {
  const pattern = Array.isArray(line.dash) ? line.dash : DASHES[line.dash];
  if (!pattern || !pattern.length) return null;
  const width = Math.max(line.width, 0.5);
  // Round and square caps add half a line width at each end of every dash.
  const extra = line.cap === 'flat' ? 0 : 1;
  return pattern.map((length, index) => round(Math.max(index % 2 ? 0.1 : 0.01, index % 2 ? length + extra : length - extra) * width, 3)).join(' ');
}
export function strokeAttributes(painter, line, width, height, rotation = 0) {
  if (!line || line.fill.kind === 'none' || line.width < 0) return { stroke: 'none' };
  const paint = painter.paint(line.fill, width, height, rotation);
  // A zero-width line is still drawn, as thin as the screen allows.
  const thickness = line.width === 0 ? 0.75 : line.width;
  return {
    stroke: paint.paint, 'stroke-opacity': paint.opacity < 1 ? round(paint.opacity, 3) : null, 'stroke-width': round(thickness, 3),
    'stroke-dasharray': dashArray(line), 'stroke-linecap': line.cap === 'rnd' ? 'round' : line.cap === 'sq' ? 'square' : 'butt', 'stroke-linejoin': line.join, 'stroke-miterlimit': 8,
  };
}

// Shortens the first or last segment of a path by some pixels.
export function trimPath(d, startInset, endInset) {
  const tokens = d.trim().split(/[\s,]+/);
  const segments = [];
  const sizes = { M: 2, L: 2, C: 6, Q: 4, A: 7, Z: 0 };
  for (let index = 0; index < tokens.length;) {
    const command = tokens[index];
    const count = sizes[command];
    if (count === undefined) return d;
    segments.push({ command, values: tokens.slice(index + 1, index + 1 + count).map(Number) });
    index += count + 1;
  }
  const pointOf = segment => segment.values.slice(-2);
  const pull = (from, to, amount) => {
    const distance = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (distance < 0.001) return to;
    const kept = Math.max(0.05, (distance - amount) / distance);
    return [from[0] + (to[0] - from[0]) * kept, from[1] + (to[1] - from[1]) * kept];
  };
  if (endInset > 0 && segments.length > 1) {
    const last = segments[segments.length - 1];
    if (last.command === 'L' || last.command === 'C' || last.command === 'Q') {
      const before = last.command === 'L' ? pointOf(segments[segments.length - 2]) : last.values.slice(-4, -2);
      const moved = pull(before, pointOf(last), endInset);
      last.values.splice(-2, 2, ...moved);
    }
  }
  if (startInset > 0 && segments.length > 1 && segments[0].command === 'M') {
    const second = segments[1];
    if (['L', 'C', 'Q'].includes(second.command)) segments[0].values = pull(second.values.slice(0, 2), segments[0].values, startInset);
  }
  return segments.map(segment => [segment.command, ...segment.values.map(value => round(value, 3))].join(' ')).join(' ');
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------
export function effectFilters(effects, rotation = 0) {
  const filters = [];
  if (effects.blur && effects.blur.radius) filters.push(`blur(${round(effects.blur.radius / 2)}px)`);
  if (effects.glow && effects.glow.radius) {
    const color = rgbToCss(effects.glow.color);
    filters.push(`drop-shadow(0 0 ${round(effects.glow.radius / 2.6)}px ${color})`, `drop-shadow(0 0 ${round(effects.glow.radius / 2.6)}px ${color})`);
  }
  if (effects.shadow && effects.shadow.color.a > 0) {
    const { shadow } = effects;
    const angle = (shadow.direction - (shadow.withShape ? 0 : rotation)) * Math.PI / 180;
    filters.push(`drop-shadow(${round(Math.cos(angle) * shadow.distance)}px ${round(Math.sin(angle) * shadow.distance)}px ${round(shadow.blur / 2)}px ${rgbToCss(shadow.color)})`);
  }
  return filters.join(' ');
}
export function reflectionStyle(effects) {
  const { reflection } = effects;
  if (!reflection) return '';
  const solid = rgbToCss({ r: 0, g: 0, b: 0, a: reflection.startOpacity });
  const start = Math.round((1 - clamp(reflection.endPosition, 0, 1)) * 100);
  return `below ${round(reflection.distance)}px linear-gradient(transparent ${start}%, ${solid})`;
}
// Soft edges and inner shadows have no CSS shorthand.
export function innerEffectFilter(painter, effects) {
  const parts = [];
  if (effects.innerShadow) {
    const { innerShadow } = effects;
    const angle = innerShadow.direction * Math.PI / 180;
    parts.push(
      svgElement('feComponentTransfer', { in: 'SourceAlpha', result: 'outside' }, [svgElement('feFuncA', { type: 'table', tableValues: '1 0' })]),
      svgElement('feGaussianBlur', { in: 'outside', stdDeviation: round(innerShadow.blur / 2), result: 'soft' }),
      svgElement('feOffset', { in: 'soft', dx: round(Math.cos(angle) * innerShadow.distance), dy: round(Math.sin(angle) * innerShadow.distance), result: 'moved' }),
      svgElement('feFlood', { 'flood-color': '#' + rgbToHex(innerShadow.color), 'flood-opacity': round(innerShadow.color.a, 3), result: 'tint' }),
      svgElement('feComposite', { in: 'tint', in2: 'moved', operator: 'in', result: 'shade' }),
      svgElement('feComposite', { in: 'shade', in2: 'SourceAlpha', operator: 'in', result: 'inside' }),
      svgElement('feMerge', { result: 'withShadow' }, [svgElement('feMergeNode', { in: 'SourceGraphic' }), svgElement('feMergeNode', { in: 'inside' })]),
    );
  }
  if (effects.softEdge && effects.softEdge.radius) {
    const radius = effects.softEdge.radius;
    parts.push(
      svgElement('feMorphology', { in: 'SourceAlpha', operator: 'erode', radius: round(radius / 2), result: 'core' }),
      svgElement('feGaussianBlur', { in: 'core', stdDeviation: round(radius / 3), result: 'feather' }),
      svgElement('feComposite', { in: effects.innerShadow ? 'withShadow' : 'SourceGraphic', in2: 'feather', operator: 'in' }),
    );
  }
  if (!parts.length) return null;
  const id = uniqueId('effect');
  painter.defs.appendChild(svgElement('filter', { id, x: '-20%', y: '-20%', width: '140%', height: '140%', 'color-interpolation-filters': 'sRGB' }, parts));
  return id;
}

// ---------------------------------------------------------------------------
// CSS versions, for backgrounds, swatches and text
// ---------------------------------------------------------------------------
export function cssGradient(fill, width = 100, height = 100) {
  const stops = fill.stops.map(stop => `${rgbToCss(stop.color)} ${round(stop.position * 100, 2)}%`).join(', ');
  if (fill.path) {
    const x = round((fill.focus.l + (1 - fill.focus.l - fill.focus.r) / 2) * 100, 1);
    const y = round((fill.focus.t + (1 - fill.focus.t - fill.focus.b) / 2) * 100, 1);
    return `radial-gradient(farthest-corner at ${x}% ${y}%, ${stops})`;
  }
  const line = gradientLine(fill, width, height, 0);
  const angle = Math.atan2(line.y2 - line.y1, line.x2 - line.x1) * 180 / Math.PI + 90;
  return `linear-gradient(${round(angle, 2)}deg, ${stops})`;
}
export function fillPreviewCss(fill) {
  if (!fill || fill.kind === 'none') return 'transparent';
  if (fill.kind === 'solid') return rgbToCss(fill.color);
  if (fill.kind === 'gradient') return cssGradient(fill);
  if (fill.kind === 'pattern') return rgbToCss(mixColors(fill.background, fill.foreground, 0.4));
  return '#cfd6de';
}
export function patternPreview(preset, foreground = '#16212f', background = '#ffffff') {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="${background}"/><path d="${patternPath(preset)}" fill="${foreground}" shape-rendering="crispEdges"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
