// Polymath Slides: the shapes of old PowerPoint files, in today's terms.
//
// The old format numbers its shapes and measures their yellow handles on a
// 21600 grid. Today's format names them and measures most handles against the
// shorter side.

const NAMES = {
  1: 'rect', 2: 'roundRect', 3: 'ellipse', 4: 'diamond', 5: 'triangle', 6: 'rtTriangle', 7: 'parallelogram', 8: 'trapezoid', 9: 'hexagon', 10: 'octagon', 11: 'plus', 12: 'star5', 13: 'rightArrow', 14: 'rightArrow', 15: 'homePlate', 16: 'cube', 17: 'wedgeRoundRectCallout', 18: 'star16', 19: 'arc', 20: 'line', 21: 'plaque', 22: 'can', 23: 'donut',
  32: 'straightConnector1', 33: 'bentConnector2', 34: 'bentConnector3', 35: 'bentConnector4', 36: 'bentConnector5', 37: 'curvedConnector2', 38: 'curvedConnector3', 39: 'curvedConnector4', 40: 'curvedConnector5',
  41: 'callout1', 42: 'callout2', 43: 'callout3', 44: 'accentCallout1', 45: 'accentCallout2', 46: 'accentCallout3', 47: 'borderCallout1', 48: 'borderCallout2', 49: 'borderCallout3', 50: 'accentBorderCallout1', 51: 'accentBorderCallout2', 52: 'accentBorderCallout3', 53: 'ribbon', 54: 'ribbon2', 55: 'chevron', 56: 'pentagon', 57: 'noSmoking', 58: 'star8', 59: 'star16', 60: 'star32', 61: 'wedgeRectCallout', 62: 'wedgeRoundRectCallout', 63: 'wedgeEllipseCallout', 64: 'wave', 65: 'foldedCorner', 66: 'leftArrow', 67: 'downArrow', 68: 'upArrow', 69: 'leftRightArrow', 70: 'upDownArrow', 71: 'irregularSeal1', 72: 'irregularSeal2', 73: 'lightningBolt', 74: 'heart', 75: 'rect', 76: 'quadArrow', 77: 'leftArrowCallout', 78: 'rightArrowCallout', 79: 'upArrowCallout', 80: 'downArrowCallout', 81: 'leftRightArrowCallout', 82: 'upDownArrowCallout', 83: 'quadArrowCallout', 84: 'bevel', 85: 'leftBracket', 86: 'rightBracket', 87: 'leftBrace', 88: 'rightBrace', 89: 'leftUpArrow', 90: 'bentUpArrow', 91: 'bentArrow', 92: 'star24', 93: 'stripedRightArrow', 94: 'notchedRightArrow', 95: 'blockArc', 96: 'smileyFace', 97: 'verticalScroll', 98: 'horizontalScroll', 99: 'circularArrow', 101: 'uturnArrow', 102: 'curvedRightArrow', 103: 'curvedLeftArrow', 104: 'curvedUpArrow', 105: 'curvedDownArrow', 106: 'cloudCallout', 107: 'ellipseRibbon', 108: 'ellipseRibbon2',
  109: 'flowChartProcess', 110: 'flowChartDecision', 111: 'flowChartInputOutput', 112: 'flowChartPredefinedProcess', 113: 'flowChartInternalStorage', 114: 'flowChartDocument', 115: 'flowChartMultidocument', 116: 'flowChartTerminator', 117: 'flowChartPreparation', 118: 'flowChartManualInput', 119: 'flowChartManualOperation', 120: 'flowChartConnector', 121: 'flowChartPunchedCard', 122: 'flowChartPunchedTape', 123: 'flowChartSummingJunction', 124: 'flowChartOr', 125: 'flowChartCollate', 126: 'flowChartSort', 127: 'flowChartExtract', 128: 'flowChartMerge', 129: 'flowChartOfflineStorage', 130: 'flowChartOnlineStorage', 131: 'flowChartMagneticTape', 132: 'flowChartMagneticDisk', 133: 'flowChartMagneticDrum', 134: 'flowChartDisplay', 135: 'flowChartDelay',
  176: 'flowChartAlternateProcess', 177: 'flowChartOffpageConnector', 178: 'callout1', 179: 'accentCallout1', 180: 'borderCallout1', 181: 'accentBorderCallout1', 182: 'leftRightUpArrow', 183: 'sun', 184: 'moon', 185: 'bracketPair', 186: 'bracePair', 187: 'star4', 188: 'doubleWave', 189: 'actionButtonBlank', 190: 'actionButtonHome', 191: 'actionButtonHelp', 192: 'actionButtonInformation', 193: 'actionButtonForwardNext', 194: 'actionButtonBackPrevious', 195: 'actionButtonEnd', 196: 'actionButtonBeginning', 197: 'actionButtonReturn', 198: 'actionButtonDocument', 199: 'actionButtonSound', 200: 'actionButtonMovie', 201: 'rect', 202: 'rect',
};
const WARPS = ['textPlain', 'textStop', 'textTriangle', 'textTriangleInverted', 'textChevron', 'textChevronInverted', 'textRingInside', 'textRingOutside', 'textArchUp', 'textArchDown', 'textCircle', 'textButton', 'textArchUpPour', 'textArchDownPour', 'textCirclePour', 'textButtonPour', 'textCurveUp', 'textCurveDown', 'textCascadeUp', 'textCascadeDown', 'textWave1', 'textWave2', 'textDoubleWave1', 'textWave4', 'textInflate', 'textDeflate', 'textInflateBottom', 'textDeflateBottom', 'textInflateTop', 'textDeflateTop', 'textDeflateInflate', 'textDeflateInflateDeflate', 'textFadeRight', 'textFadeLeft', 'textFadeUp', 'textFadeDown', 'textSlantUp', 'textSlantDown', 'textCanUp', 'textCanDown'];

export const presetOf = kind => NAMES[kind] || null;
export const warpOf = kind => (kind >= 136 && kind <= 175 ? WARPS[kind - 136] : kind >= 24 && kind <= 31 ? 'textPlain' : null);
export const isLine = kind => kind === 20 || (kind >= 32 && kind <= 40);
// Lines, brackets and pictures are hollow unless the file says otherwise.
export const startsHollow = kind => kind === 19 || isLine(kind) || kind === 75 || (kind >= 85 && kind <= 88) || kind === 201 || kind === 202;

const CALLOUT_START = { 41: [-8280, 24300, -1800, 4050], 42: [-10080, 24300, -3600, 4050, -1800, 4050], 43: [23400, 24400, 25200, 21600, 25200, 4050, 23400, 4050], 178: [-1800, 24300, -1800, 4050] };
const degrees = value => ((Math.round((value | 0) / 65536 * 60000) % 21600000) + 21600000) % 21600000;

// The handles of a shape: { adj1: 25000, … }, or null when today's own start fits.
export function adjustmentsOf(kind, given, width, height) {
  const short = Math.max(1, Math.min(width, height));
  const has = index => given[index] !== undefined;
  const at = (index, start) => (has(index) ? given[index] | 0 : start) / 21600;
  const part = value => Math.round(value * 100000);
  const wide = value => part(value * width / short);
  const tall = value => part(value * height / short);
  switch (kind) {
    case 2: return { adj: part(at(0, 3600)) };
    case 5: return { adj: part(at(0, 10800)) };
    case 7: case 8: case 9: return { adj: wide(at(0, 5400)) };
    case 10: return { adj: part(at(0, 6326)) };
    case 11: case 16: case 23: return { adj: part(at(0, 5400)) };
    case 13: case 93: case 94: return { adj1: part(1 - 2 * at(1, 5400)), adj2: wide(1 - at(0, 16200)) };
    case 66: return { adj1: part(1 - 2 * at(1, 5400)), adj2: wide(at(0, 5400)) };
    case 67: return { adj1: part(1 - 2 * at(1, 5400)), adj2: tall(1 - at(0, 16200)) };
    case 68: return { adj1: part(1 - 2 * at(1, 5400)), adj2: tall(at(0, 5400)) };
    case 69: return { adj1: part(1 - 2 * at(1, 5400)), adj2: wide(at(0, 4320)) };
    case 70: return { adj1: part(1 - 2 * at(0, 5400)), adj2: tall(at(1, 4320)) };
    case 15: case 55: return { adj: wide(1 - at(0, 16200)) };
    case 19: return { adj1: degrees(has(0) ? given[0] : -5898240), adj2: degrees(has(1) ? given[1] : 0) };
    case 21: return { adj: part(at(0, 3600)) };
    case 22: return { adj: tall(at(0, 5400)) };
    case 57: return { adj: part(at(0, 2700)) };
    case 53: return { adj1: part(at(1, 2700)), adj2: part(1 - 2 * at(0, 5400)) };
    case 54: return { adj1: part(1 - at(1, 18900)), adj2: part(1 - 2 * at(0, 5400)) };
    case 58: return { adj: part(0.5 - at(0, 2538)) };
    case 18: case 59: case 60: case 92: return { adj: part(0.5 - at(0, 2700)) };
    case 187: return { adj: part(0.5 - at(0, 8100)) };
    case 61: case 63: case 106: return { adj1: part(at(0, 1400) - 0.5), adj2: part(at(1, 25920) - 0.5) };
    case 17: case 62: return { adj1: part(at(0, 1400) - 0.5), adj2: part(at(1, 25920) - 0.5), adj3: 16667 };
    case 64: return { adj1: part(at(0, 2809)), adj2: part(at(1, 10800) - 0.5) };
    case 188: return { adj1: part(at(0, 1404)), adj2: part(at(1, 10800) - 0.5) };
    case 65: return { adj: part(1 - at(0, 18900)) };
    case 76: return { adj1: part(1 - 2 * at(1, 8640)), adj2: part(0.5 - at(0, 6480)), adj3: part(at(2, 4320)) };
    case 84: case 97: case 98: return { adj: part(at(0, 2700)) };
    case 85: case 86: return { adj: tall(at(0, 1800)) };
    case 87: case 88: return { adj1: tall(at(0, 1800)), adj2: part(at(1, 10800)) };
    case 95: { const start = degrees(has(0) ? given[0] : 11796480); return { adj1: start, adj2: (32400000 - start) % 21600000, adj3: part(0.5 - at(1, 5400)) }; }
    case 96: return { adj: Math.round(((has(0) ? given[0] | 0 : 17520) - 16515) / 1005 * 4653) };
    case 183: return { adj: part(at(0, 5400)) };
    case 184: return { adj: part(at(0, 10800)) };
    case 185: return { adj: part(at(0, 3700)) };
    case 186: return { adj: part(at(0, 1800)) };
    case 34: case 38: return { adj1: part(at(0, 10800)) };
    case 35: case 39: return { adj1: part(at(0, 10800)), adj2: part(at(1, 10800)) };
    case 36: case 40: return { adj1: part(at(0, 10800)), adj2: part(at(1, 10800)), adj3: part(at(2, 10800)) };
    default: {
      const family = kind >= 178 && kind <= 181 ? 178 : kind >= 41 && kind <= 52 ? 41 + (kind - 41) % 3 : 0;
      if (!family) return null;
      const list = CALLOUT_START[family].map((start, index) => part(at(index, start))).reverse();
      return Object.fromEntries(list.map((value, index) => [`adj${index + 1}`, value]));
    }
  }
}

// A hand-drawn outline: points, and a list that says how to join them.
export function outlineXml(shape, scale) {
  const points = pointsOf(shape.data.get(0x145), guidesOf(shape));
  if (!points.length) return '';
  const number = (id, start) => (shape.props.has(id) ? shape.props.get(id) | 0 : start);
  const left = number(0x140, 0);
  const top = number(0x141, 0);
  const width = Math.max(1, number(0x142, 21600) - left);
  const height = Math.max(1, number(0x143, 21600) - top);
  const place = ([x, y]) => `<a:pt x="${Math.round((x - left) * scale)}" y="${Math.round((y - top) * scale)}"/>`;
  const steps = shape.data.has(0x146) ? stepsOf(shape.data.get(0x146)) : simpleSteps(number(0x144, 1), points.length);
  let next = 0;
  let at = points[0];
  let path = '';
  let noFill = false;
  let noLine = false;
  let open = false;
  const paths = [];
  const finish = () => { if (path) paths.push(`<a:path w="${Math.round(width * scale)}" h="${Math.round(height * scale)}"${noFill ? ' fill="none"' : ''}${noLine ? ' stroke="0"' : ''}>${path}</a:path>`); path = ''; noFill = false; noLine = false; open = false; };
  const take = () => { const point = points[next] || at; next += 1; return point; };
  const begin = () => { if (!open) { path += `<a:moveTo>${place(at)}</a:moveTo>`; open = true; } };
  const curve = (first, second, end) => { begin(); path += `<a:cubicBezTo>${place(first)}${place(second)}${place(end)}</a:cubicBezTo>`; at = end; };
  for (const { kind, count, escape } of steps) {
    if (next > points.length + 4) break;
    if (kind === 'move') for (let index = 0; index < Math.max(1, count); index += 1) { at = take(); path += `<a:moveTo>${place(at)}</a:moveTo>`; open = true; }
    else if (kind === 'line') for (let index = 0; index < Math.max(1, count) && next < points.length; index += 1) { begin(); at = take(); path += `<a:lnTo>${place(at)}</a:lnTo>`; }
    else if (kind === 'curve') for (let index = 0; index < Math.max(1, count) && next + 2 < points.length + 1; index += 1) curve(take(), take(), take());
    else if (kind === 'close') { if (open) path += '<a:close/>'; open = false; } else if (kind === 'end') finish();
    else if (escape === 10) noFill = true;
    else if (escape === 11) noLine = true;
    else if (escape === 7 || escape === 8) {
      // Quarters of an ellipse that leave along x, then along y, by turns.
      let alongX = escape === 7;
      for (let index = 0; index < Math.max(1, count); index += 1, alongX = !alongX) { const end = take(); const k = 0.5523; const [x0, y0] = at; const [x1, y1] = end; curve(alongX ? [x0 + (x1 - x0) * k, y0] : [x0, y0 + (y1 - y0) * k], alongX ? [x1, y1 - (y1 - y0) * k] : [x1 - (x1 - x0) * k, y1], end); }
    } else if (escape === 9) { for (let index = 0; index < Math.max(1, count); index += 2) { const control = take(); const end = take(); begin(); path += `<a:quadBezTo>${place(control)}${place(end)}</a:quadBezTo>`; at = end; } } else if (escape === 1 || escape === 2) {
      for (let index = 0; index < Math.max(1, Math.floor(count / 3)); index += 1) { const centre = take(); const radius = take(); const [from, sweep] = take(); const start = from / 65536 * Math.PI / 180; const first = [centre[0] + radius[0] * Math.cos(start), centre[1] + radius[1] * Math.sin(start)]; path += escape === 1 && open ? `<a:lnTo>${place(first)}</a:lnTo>` : `<a:moveTo>${place(first)}</a:moveTo>`; open = true; path += `<a:arcTo wR="${Math.round(radius[0] * scale)}" hR="${Math.round(radius[1] * scale)}" stAng="${degrees(from)}" swAng="${Math.max(-21600000, Math.min(21600000, Math.round(sweep / 65536 * 60000)))}"/>`; }
    } else if (escape >= 3 && escape <= 6) {
      for (let index = 0; index < Math.max(1, Math.floor(count / 4)); index += 1) {
        const [l, t] = take(); const [r, b] = take(); const from = take(); const to = take();
        const cx = (l + r) / 2; const cy = (t + b) / 2; const rx = Math.max(Math.abs(r - l) / 2, 1); const ry = Math.max(Math.abs(b - t) / 2, 1);
        const angle = ([x, y]) => Math.atan2((y - cy) / ry, (x - cx) / rx) * 180 / Math.PI;
        const start = angle(from); let sweep = angle(to) - start; const clockwise = escape >= 5;
        if (clockwise && sweep <= 0) sweep += 360; if (!clockwise && sweep >= 0) sweep -= 360;
        const first = [cx + rx * Math.cos(start * Math.PI / 180), cy + ry * Math.sin(start * Math.PI / 180)]; const last = [cx + rx * Math.cos((start + sweep) * Math.PI / 180), cy + ry * Math.sin((start + sweep) * Math.PI / 180)];
        path += (escape === 3 || escape === 5) && open ? `<a:lnTo>${place(first)}</a:lnTo>` : `<a:moveTo>${place(first)}</a:moveTo>`;
        open = true;
        path += `<a:arcTo wR="${Math.round(rx * scale)}" hR="${Math.round(ry * scale)}" stAng="${((Math.round(start * 60000) % 21600000) + 21600000) % 21600000}" swAng="${Math.round(sweep * 60000)}"/>`;
        at = last;
      }
    }
  }
  finish();
  return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>${paths.join('')}</a:pathLst></a:custGeom>`;
}
// Points may be worked out from the shape's handles by a short list of sums.
const TURN = Math.PI / 180 / 65536;
function guidesOf(shape) {
  const bytes = shape.data.get(0x156);
  if (!bytes || bytes.length < 14) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = Math.min(view.getUint16(0, true), Math.floor((bytes.length - 6) / 8));
  const values = new Map();
  const value = index => {
    if (index < 0 || index >= count) return 0;
    if (values.has(index)) return values.get(index);
    values.set(index, 0);
    const at = 6 + index * 8;
    const word = view.getUint16(at, true);
    const part = place => {
      const own = view.getInt16(at + 2 + place * 2, true);
      if (!(word & (0x2000 << place))) return own;
      const id = own & 0xffff;
      if (id >= 0x400) return value(id - 0x400);
      const start = { 0x142: 21600, 0x143: 21600 }[id] || 0;
      return shape.props.has(id) ? shape.props.get(id) | 0 : start;
    };
    const [a, b, c] = [part(0), part(1), part(2)];
    const sums = [() => a + b - c, () => a * b / (c || 1), () => (a + b) / 2, () => Math.abs(a), () => Math.min(a, b), () => Math.max(a, b), () => (a > 0 ? b : c), () => Math.hypot(a, b, c), () => Math.atan2(b, a) / TURN, () => a * Math.sin(b * TURN), () => a * Math.cos(b * TURN), () => a * Math.cos(Math.atan2(c, b)), () => a * Math.sin(Math.atan2(c, b)), () => Math.sqrt(Math.max(0, a)), () => a + (b - c) * 65536, () => c * Math.sqrt(Math.max(0, 1 - (a / (b || 1)) ** 2)), () => a * Math.tan(b * TURN)];
    const result = (sums[word & 0x1fff] || (() => 0))();
    values.set(index, Number.isFinite(result) ? result : 0);
    return values.get(index);
  };
  return value;
}
function pointsOf(bytes, guide) {
  if (!bytes || bytes.length < 6) return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(0, true);
  const short = view.getUint16(4, true) === 0xfff0 || view.getUint16(4, true) === 4 || bytes.length - 6 < count * 8;
  const points = [];
  const clean = value => { if (value < -0x7fff0000) return guide ? guide(value & 0xffff) : 0; return value >= -0x7fffff && value <= 0x7fffff ? value : 0; };
  const small = value => (guide && value >= -32768 && value < -32768 + 128 ? guide(value + 32768) : value);
  for (let index = 0; index < count; index += 1) {
    const at = 6 + index * (short ? 4 : 8);
    if (at + (short ? 4 : 8) > bytes.length) break;
    points.push(short ? [small(view.getInt16(at, true)), small(view.getInt16(at + 2, true))] : [clean(view.getInt32(at, true)), clean(view.getInt32(at + 4, true))]);
  }
  return points;
}
function stepsOf(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const steps = [];
  for (let at = 6; at + 2 <= bytes.length; at += 2) {
    const word = view.getUint16(at, true);
    const kind = ['line', 'curve', 'move', 'close', 'end', 'escape', 'escape', 'end'][word >> 13];
    if (kind === 'escape') steps.push({ kind, escape: (word >> 8) & 31, count: word & 255 }); else steps.push({ kind, count: word & 0x1fff });
  }
  return steps;
}
function simpleSteps(kind, count) {
  const curved = kind === 2 || kind === 3;
  const steps = [{ kind: 'move', count: 1 }, { kind: curved ? 'curve' : 'line', count: curved ? Math.floor((count - 1) / 3) : count - 1 }];
  if (kind === 1 || kind === 3) steps.push({ kind: 'close', count: 0 });
  return [...steps, { kind: 'end', count: 0 }];
}
