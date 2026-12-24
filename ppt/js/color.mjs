// Polymath Slides: colours and themes.
//
// A colour in a PowerPoint file is usually not a colour but a recipe: "accent 2,
// 40% lighter". The recipe is worked out here through the slide's colour map and
// theme, so changing the theme recolours everything exactly as PowerPoint would.

import { element, fragment } from './xml.mjs';
import { ANGLE_UNIT, clamp } from './units.mjs';

export const COLOR_ELEMENTS = ['a:scrgbClr', 'a:srgbClr', 'a:hslClr', 'a:sysClr', 'a:schemeClr', 'a:prstClr'];
export const FILL_ELEMENTS = ['a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill', 'a:grpFill'];

const NAMED_COLORS = Object.fromEntries((
  'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff '
  + 'blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c '
  + 'cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 '
  + 'darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 '
  + 'deepskyblue 00bfff dimgray 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 '
  + 'goldenrod daa520 gray 808080 green 008000 greenyellow adff2f honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa '
  + 'lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 '
  + 'lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 '
  + 'magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a '
  + 'mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 '
  + 'olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 '
  + 'peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 '
  + 'seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 '
  + 'tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32').split(' ').reduce((pairs, word, index, words) => (index % 2 ? pairs : [...pairs, [word, words[index + 1]]]), []));

const SYSTEM_COLORS = {
  windowText: '000000', window: 'FFFFFF', btnFace: 'F0F0F0', btnText: '000000', highlight: '0078D7', highlightText: 'FFFFFF',
  grayText: '6D6D6D', menu: 'F0F0F0', menuText: '000000', infoBk: 'FFFFE1', infoText: '000000', captionText: '000000', background: '000000',
};

const linearOf = channel => {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
const gammaOf = value => {
  const limited = clamp(value, 0, 1);
  return 255 * (limited <= 0.0031308 ? limited * 12.92 : 1.055 * limited ** (1 / 2.4) - 0.055);
};

export function hexToRgb(hex) {
  const clean = String(hex || '000000').replace('#', '').padStart(6, '0').slice(0, 6);
  const value = parseInt(clean, 16);
  if (Number.isNaN(value)) return { r: 0, g: 0, b: 0, a: 1 };
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255, a: 1 };
}
export function rgbToHex(color) {
  const part = value => Math.round(clamp(value, 0, 255)).toString(16).padStart(2, '0');
  return (part(color.r) + part(color.g) + part(color.b)).toUpperCase();
}
export function rgbToCss(color) {
  if (!color) return 'none';
  if (color.a >= 0.999) return '#' + rgbToHex(color).toLowerCase();
  const part = value => Math.round(clamp(value, 0, 255));
  return `rgba(${part(color.r)}, ${part(color.g)}, ${part(color.b)}, ${Math.round(color.a * 1000) / 1000})`;
}
export function rgbToHsl({ r, g, b }) {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const high = Math.max(red, green, blue);
  const low = Math.min(red, green, blue);
  const lightness = (high + low) / 2;
  if (high === low) return { h: 0, s: 0, l: lightness };
  const range = high - low;
  const saturation = lightness > 0.5 ? range / (2 - high - low) : range / (high + low);
  let hue;
  if (high === red) hue = (green - blue) / range + (green < blue ? 6 : 0);
  else if (high === green) hue = (blue - red) / range + 2;
  else hue = (red - green) / range + 4;
  return { h: hue * 60, s: saturation, l: lightness };
}
export function hslToRgb({ h, s, l }) {
  const saturation = clamp(s, 0, 1);
  const lightness = clamp(l, 0, 1);
  if (saturation === 0) return { r: lightness * 255, g: lightness * 255, b: lightness * 255 };
  const upper = lightness < 0.5 ? lightness * (1 + saturation) : lightness + saturation - lightness * saturation;
  const lower = 2 * lightness - upper;
  const channel = offset => {
    let turn = ((h / 360 + offset) % 1 + 1) % 1;
    if (turn < 1 / 6) return lower + (upper - lower) * 6 * turn;
    if (turn < 1 / 2) return upper;
    if (turn < 2 / 3) return lower + (upper - lower) * (2 / 3 - turn) * 6;
    return lower;
  };
  return { r: channel(1 / 3) * 255, g: channel(0) * 255, b: channel(-1 / 3) * 255 };
}
export function luminance(color) {
  return 0.2126 * linearOf(color.r) + 0.7152 * linearOf(color.g) + 0.0722 * linearOf(color.b);
}
export function contrastRatio(first, second) {
  const a = luminance(first) + 0.05;
  const b = luminance(second) + 0.05;
  return a > b ? a / b : b / a;
}
export function mixColors(first, second, amount) {
  const between = (from, to) => from + (to - from) * amount;
  return { r: between(first.r, second.r), g: between(first.g, second.g), b: between(first.b, second.b), a: between(first.a, second.a) };
}

// The adjustments inside a colour element, applied in the order written.
function applyTransforms(color, node) {
  let { r, g, b, a } = color;
  const viaHsl = change => {
    const hsl = rgbToHsl({ r, g, b });
    change(hsl);
    ({ r, g, b } = hslToRgb(hsl));
  };
  for (const transform of node.children) {
    if (!transform.name) continue;
    const amount = transform.number('val', 0) / 100000;
    switch (transform.localName) {
      case 'alpha': a = amount; break;
      case 'alphaMod': a *= amount; break;
      case 'alphaOff': a += amount; break;
      case 'lumMod': viaHsl(hsl => { hsl.l *= amount; }); break;
      case 'lumOff': viaHsl(hsl => { hsl.l += amount; }); break;
      case 'lum': viaHsl(hsl => { hsl.l = amount; }); break;
      case 'satMod': viaHsl(hsl => { hsl.s *= amount; }); break;
      case 'satOff': viaHsl(hsl => { hsl.s += amount; }); break;
      case 'sat': viaHsl(hsl => { hsl.s = amount; }); break;
      case 'hueMod': viaHsl(hsl => { hsl.h *= amount; }); break;
      case 'hueOff': viaHsl(hsl => { hsl.h += transform.number('val', 0) / ANGLE_UNIT; }); break;
      case 'hue': viaHsl(hsl => { hsl.h = transform.number('val', 0) / ANGLE_UNIT; }); break;
      case 'shade': { const f = value => gammaOf(linearOf(value) * amount); r = f(r); g = f(g); b = f(b); break; }
      case 'tint': { const f = value => gammaOf(linearOf(value) * amount + (1 - amount)); r = f(r); g = f(g); b = f(b); break; }
      case 'comp': viaHsl(hsl => { hsl.h = (hsl.h + 180) % 360; }); break;
      case 'inv': { const f = value => gammaOf(1 - linearOf(value)); r = f(r); g = f(g); b = f(b); break; }
      case 'gray': { const level = 0.3 * r + 0.59 * g + 0.11 * b; r = level; g = level; b = level; break; }
      case 'gamma': { r = gammaOf(r / 255); g = gammaOf(g / 255); b = gammaOf(b / 255); break; }
      case 'invGamma': { r = linearOf(r) * 255; g = linearOf(g) * 255; b = linearOf(b) * 255; break; }
      case 'redMod': r = gammaOf(linearOf(r) * amount); break;
      case 'greenMod': g = gammaOf(linearOf(g) * amount); break;
      case 'blueMod': b = gammaOf(linearOf(b) * amount); break;
      case 'redOff': r = gammaOf(linearOf(r) + amount); break;
      case 'greenOff': g = gammaOf(linearOf(g) + amount); break;
      case 'blueOff': b = gammaOf(linearOf(b) + amount); break;
      case 'red': r = gammaOf(amount); break;
      case 'green': g = gammaOf(amount); break;
      case 'blue': b = gammaOf(amount); break;
      default: break;
    }
  }
  return { r: clamp(r, 0, 255), g: clamp(g, 0, 255), b: clamp(b, 0, 255), a: clamp(a, 0, 1) };
}

export const STANDARD_COLOR_MAP = {
  bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2', accent1: 'accent1', accent2: 'accent2', accent3: 'accent3', accent4: 'accent4', accent5: 'accent5', accent6: 'accent6', hlink: 'hlink', folHlink: 'folHlink',
};
export const THEME_COLOR_NAMES = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
export const FALLBACK_THEME_COLORS = {
  dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6', accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47', hlink: '0563C1', folHlink: '954F72',
};

// The theme part, read once and re-read whenever that part changes.
export class Theme {
  // One slide may replace part of its theme (a:themeOverride).
  constructor(root, override = null) {
    this.root = root;
    const elements = root ? root.child('a:themeElements') : null;
    const pick = name => (override && override.child(name)) || (elements ? elements.child(name) : null);
    this.colorScheme = pick('a:clrScheme');
    this.fontScheme = pick('a:fontScheme');
    this.formatScheme = pick('a:fmtScheme');
    this.colors = {};
    for (const name of THEME_COLOR_NAMES) {
      const holder = this.colorScheme ? this.colorScheme.child('a:' + name) : null;
      const node = holder ? holder.firstOf(COLOR_ELEMENTS) : null;
      this.colors[name] = node ? resolveBaseColor(node, null) : hexToRgb(FALLBACK_THEME_COLORS[name]);
    }
    this.majorFont = readFontCollection(this.fontScheme ? this.fontScheme.child('a:majorFont') : null, 'Calibri Light');
    this.minorFont = readFontCollection(this.fontScheme ? this.fontScheme.child('a:minorFont') : null, 'Calibri');
  }
  get name() { return this.root ? this.root.get('name', '') : ''; }
  formatStyle(list, index) {
    const holder = this.formatScheme ? this.formatScheme.child(list) : null;
    const styles = holder ? holder.elements : [];
    return styles[index] || null;
  }
  // fillRef: 1–999 the theme's fills, 1001 up the background fills, 0 and 1000 none.
  fill(index) {
    if (!index || index === 1000) return null;
    return index > 1000 ? this.formatStyle('a:bgFillStyleLst', index - 1001) : this.formatStyle('a:fillStyleLst', index - 1);
  }
  line(index) { return index ? this.formatStyle('a:lnStyleLst', index - 1) : null; }
  effects(index) {
    const style = index ? this.formatStyle('a:effectStyleLst', index - 1) : null;
    return style ? style.child('a:effectLst') : null;
  }
  // '+mj-lt', '+mn-ea' and so on name a theme font rather than a real one.
  font(typeface) {
    const match = /^\+(mj|mn)-(lt|ea|cs)$/.exec(typeface || '');
    if (!match) return typeface;
    const collection = match[1] === 'mj' ? this.majorFont : this.minorFont;
    return collection[match[2]] || '';
  }
}

function readFontCollection(node, fallback) {
  const face = name => {
    const item = node ? node.child(name) : null;
    return item ? item.get('typeface', '') : '';
  };
  const scripts = {};
  if (node) for (const font of node.all('a:font')) scripts[font.get('script', '')] = font.get('typeface', '');
  return { lt: face('a:latin') || fallback, ea: face('a:ea') || scripts.Hans || '', cs: face('a:cs') || '', scripts };
}

function resolveBaseColor(node, context) {
  switch (node.name) {
    case 'a:srgbClr': return hexToRgb(node.get('val', '000000'));
    case 'a:sysClr': return hexToRgb(node.get('lastClr') || SYSTEM_COLORS[node.get('val')] || '000000');
    case 'a:prstClr': {
      const name = node.get('val', 'black').replace(/^dk/, 'dark').replace(/^lt/, 'light').replace(/^med(?!ium)/, 'medium').replace('Grey', 'Gray').toLowerCase();
      return hexToRgb(NAMED_COLORS[name] || '000000');
    }
    case 'a:hslClr': {
      const color = hslToRgb({ h: node.number('hue') / ANGLE_UNIT, s: node.number('sat') / 100000, l: node.number('lum') / 100000 });
      return { ...color, a: 1 };
    }
    case 'a:scrgbClr': return { r: gammaOf(node.number('r') / 100000), g: gammaOf(node.number('g') / 100000), b: gammaOf(node.number('b') / 100000), a: 1 };
    case 'a:schemeClr': return context ? context.schemeColor(node.get('val', 'tx1')) : { r: 0, g: 0, b: 0, a: 1 };
    default: return { r: 0, g: 0, b: 0, a: 1 };
  }
}

// Everything needed to turn a recipe into a colour: the theme, the slide's colour
// map, and (inside a theme style) the colour the style was applied with.
export class ColorContext {
  constructor(theme, map = STANDARD_COLOR_MAP, placeholder = null) {
    this.theme = theme;
    this.map = map;
    this.placeholder = placeholder;
  }
  withPlaceholder(color) { return new ColorContext(this.theme, this.map, color); }
  schemeColor(name) {
    if (name === 'phClr') return this.placeholder ? { ...this.placeholder } : { r: 0, g: 0, b: 0, a: 1 };
    const mapped = this.map[name] || name;
    const color = this.theme.colors[mapped];
    return color ? { ...color } : { r: 0, g: 0, b: 0, a: 1 };
  }
  resolve(node) {
    if (!node) return null;
    const colorNode = COLOR_ELEMENTS.includes(node.name) ? node : node.firstOf(COLOR_ELEMENTS);
    if (!colorNode) return null;
    return applyTransforms(resolveBaseColor(colorNode, this), colorNode);
  }
}

export function readColorMap(node) {
  if (!node) return STANDARD_COLOR_MAP;
  const map = { ...STANDARD_COLOR_MAP };
  for (const key of Object.keys(STANDARD_COLOR_MAP)) if (node.has(key)) map[key] = node.get(key);
  return map;
}

// ---- making colours -------------------------------------------------------
// The app passes colours around as a small description that keeps theme links:
//   { scheme: 'accent1', lumMod: 60000, lumOff: 40000, alpha: 100000 } or { hex: 'FF0000' }
export function colorNode(description) {
  if (!description) return null;
  const node = description.scheme
    ? element('a:schemeClr', { val: description.scheme })
    : element('a:srgbClr', { val: String(description.hex || '000000').replace('#', '').toUpperCase() });
  for (const name of ['lumMod', 'lumOff', 'tint', 'shade', 'satMod']) if (description[name] !== undefined) node.append(element('a:' + name, { val: Math.round(description[name]) }));
  if (description.alpha !== undefined && description.alpha < 100000) node.append(element('a:alpha', { val: Math.round(description.alpha) }));
  return node;
}
export function solidFill(description) {
  return element('a:solidFill', null, [colorNode(description)]);
}
export function describeColor(node) {
  const color = node ? (COLOR_ELEMENTS.includes(node.name) ? node : node.firstOf(COLOR_ELEMENTS)) : null;
  if (!color) return null;
  const description = {};
  if (color.name === 'a:schemeClr') description.scheme = color.get('val');
  else description.hex = rgbToHex(resolveBaseColor(color, null));
  for (const transform of color.elements) description[transform.localName] = transform.number('val', 0);
  return description;
}
export function sameColor(first, second) {
  if (!first || !second) return !first && !second;
  const keys = ['scheme', 'hex', 'lumMod', 'lumOff', 'tint', 'shade'];
  return keys.every(key => String(first[key] === undefined ? '' : first[key]).toUpperCase() === String(second[key] === undefined ? '' : second[key]).toUpperCase());
}

// The five lighter and darker steps PowerPoint offers under each theme colour.
export function themeVariations(rgb) {
  const { l } = rgbToHsl(rgb);
  if (l > 0.98) return [{ lumMod: 95000 }, { lumMod: 85000 }, { lumMod: 75000 }, { lumMod: 65000 }, { lumMod: 50000 }];
  if (l < 0.02) return [{ lumMod: 50000, lumOff: 50000 }, { lumMod: 65000, lumOff: 35000 }, { lumMod: 75000, lumOff: 25000 }, { lumMod: 85000, lumOff: 15000 }, { lumMod: 95000, lumOff: 5000 }];
  if (l < 0.2) return [{ lumMod: 10000, lumOff: 90000 }, { lumMod: 25000, lumOff: 75000 }, { lumMod: 50000, lumOff: 50000 }, { lumMod: 75000, lumOff: 25000 }, { lumMod: 90000, lumOff: 10000 }];
  if (l > 0.8) return [{ lumMod: 90000 }, { lumMod: 75000 }, { lumMod: 50000 }, { lumMod: 25000 }, { lumMod: 10000 }];
  return [{ lumMod: 20000, lumOff: 80000 }, { lumMod: 40000, lumOff: 60000 }, { lumMod: 60000, lumOff: 40000 }, { lumMod: 75000 }, { lumMod: 50000 }];
}

export function effectListFragment(source) { return fragment(source); }
