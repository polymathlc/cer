// Polymath Slides: fonts.
//
// A deck names the fonts it was made with. If the Mac has the font it is used; if
// not, a stand-in with the same letter widths keeps every line breaking where it
// did in PowerPoint (Carlito for Calibri, Caladea for Cambria, Adventor for
// Century Gothic). The name saved in the file never changes.

const SUBSTITUTES = {
  calibri: ['Slides Carlito', 'Carlito'],
  'calibri light': ['Slides Carlito', 'Carlito'],
  cambria: ['Slides Caladea', 'Caladea'],
  'cambria math': ['STIX Two Math', 'Cambria', 'Slides Caladea'],
  'century gothic': ['Slides Adventor', 'URW Gothic', 'Avant Garde'],
  'itc avant garde gothic': ['Slides Adventor'],
  questrial: ['Slides Adventor'],
  aptos: ['Slides Aptos'],
  'aptos display': ['Slides Aptos'],
  'aptos narrow': ['Slides Aptos'],
  'aptos semibold': ['Slides Aptos'],
  arial: ['Helvetica Neue', 'Liberation Sans', 'Helvetica'],
  'arial narrow': ['Liberation Sans Narrow', 'Helvetica Neue Condensed'],
  'arial black': ['Arial Black', 'Helvetica Neue'],
  helvetica: ['Helvetica Neue', 'Arial', 'Liberation Sans'],
  'segoe ui': ['-apple-system', 'BlinkMacSystemFont', 'Helvetica Neue'],
  'segoe ui light': ['-apple-system', 'BlinkMacSystemFont', 'Helvetica Neue'],
  'times new roman': ['Times', 'Liberation Serif'],
  times: ['Times New Roman', 'Liberation Serif'],
  'courier new': ['Courier', 'Liberation Mono'],
  consolas: ['Menlo', 'SF Mono', 'Liberation Mono'],
  'lucida console': ['Menlo', 'Monaco'],
  garamond: ['EB Garamond', 'Baskerville', 'Times New Roman'],
  'gill sans mt': ['Gill Sans', 'Slides Carlito'],
  'franklin gothic book': ['Helvetica Neue', 'Arial'],
  'franklin gothic medium': ['Helvetica Neue', 'Arial'],
  'tw cen mt': ['Futura', 'Slides Adventor'],
  corbel: ['Slides Carlito', 'Optima'],
  candara: ['Optima', 'Slides Carlito'],
  constantia: ['Georgia', 'Slides Caladea'],
  tahoma: ['Verdana', 'Geneva'],
  'trebuchet ms': ['Trebuchet MS', 'Helvetica Neue'],
  'book antiqua': ['Palatino', 'Palatino Linotype'],
  'palatino linotype': ['Palatino', 'Book Antiqua'],
  'bookman old style': ['Bookman', 'Georgia'],
  'century schoolbook': ['Georgia', 'Times New Roman'],
  rockwell: ['Rockwell', 'Georgia'],
  'comic sans ms': ['Comic Sans MS', 'Chalkboard SE', 'Chalkboard'],
  'segoe print': ['Bradley Hand', 'Chalkboard SE'],
  'segoe script': ['Snell Roundhand', 'Bradley Hand'],
  'bahnschrift': ['DIN Alternate', 'Helvetica Neue'],
  impact: ['Impact', 'Haettenschweiler', 'Arial Narrow'],
  '宋体': ['Songti SC', 'STSong', 'Noto Serif CJK SC'],
  simsun: ['Songti SC', 'STSong', 'Noto Serif CJK SC'],
  '黑体': ['Heiti SC', 'STHeiti', 'PingFang SC', 'Noto Sans CJK SC'],
  simhei: ['Heiti SC', 'STHeiti', 'PingFang SC'],
  '微软雅黑': ['PingFang SC', 'Hiragino Sans GB', 'Noto Sans CJK SC'],
  'microsoft yahei': ['PingFang SC', 'Hiragino Sans GB', 'Noto Sans CJK SC'],
  dengxian: ['PingFang SC', 'Noto Sans CJK SC'],
  '等线': ['PingFang SC', 'Noto Sans CJK SC'],
  '楷体': ['Kaiti SC', 'STKaiti'],
  kaiti: ['Kaiti SC', 'STKaiti'],
  fangsong: ['STFangsong', 'FangSong'],
  'microsoft jhenghei': ['PingFang TC', 'Heiti TC'],
  pmingliu: ['Songti TC', 'LiSong Pro'],
  'ms gothic': ['Hiragino Kaku Gothic ProN', 'Osaka'],
  'ms pgothic': ['Hiragino Kaku Gothic ProN', 'IPAPGothic'],
  'ms mincho': ['Hiragino Mincho ProN'],
  meiryo: ['Hiragino Sans', 'Hiragino Kaku Gothic ProN'],
  'yu gothic': ['Hiragino Sans', 'Yu Gothic'],
  'malgun gothic': ['Apple SD Gothic Neo'],
};

const SERIF = /times|serif|roman|georgia|garamond|cambria|caladea|palatino|book antiqua|bookman|century school|constantia|baskerville|didot|bodoni|minion|playfair|merriweather|lora|song|宋|ming|mincho|楷|kai|rockwell|slab|perpetua|goudy|caslon/i;
const MONOSPACE = /courier|consolas|mono|menlo|monaco|lucida console|typewriter|code/i;
const HANDWRITING = /comic|script|hand|chalk|brush|marker|kristen|bradley|ink free|segoe print|caveat|patrick/i;

export function genericFamily(name) {
  if (MONOSPACE.test(name)) return 'monospace';
  if (HANDWRITING.test(name)) return 'cursive';
  if (SERIF.test(name) && !/sans/i.test(name)) return 'serif';
  return 'sans-serif';
}

const quote = name => (/^(-apple-system|BlinkMacSystemFont|serif|sans-serif|monospace|cursive)$/.test(name) ? name : `"${name.replace(/["\\]/g, '')}"`);
const stackCache = new Map();

// The CSS font-family for a font named in a deck.
export function fontStack(latin, eastAsian = '') {
  const key = latin + '\n' + eastAsian;
  if (stackCache.has(key)) return stackCache.get(key);
  const names = [];
  const add = name => { if (name && !names.some(item => item.toLowerCase() === name.toLowerCase())) names.push(name); };
  const addWithSubstitutes = name => { if (!name) return; add(name); for (const substitute of SUBSTITUTES[name.toLowerCase()] || []) add(substitute); };
  addWithSubstitutes(latin);
  // Latin stand-ins go before the East Asian font, which has Latin letters of its
  // own that nobody meant to use.
  const generic = genericFamily(latin || '');
  for (const name of { 'sans-serif': ['Helvetica Neue', 'Arial'], serif: ['Times New Roman'], monospace: ['Menlo', 'Courier New'], cursive: ['Comic Sans MS'] }[generic]) add(name);
  addWithSubstitutes(eastAsian);
  const stack = [...names.map(quote), generic].join(', ');
  stackCache.set(key, stack);
  return stack;
}

// The height of one line of text at "single" spacing, as a multiple of its size.
// Browsers and PowerPoint both take it from the font itself.
const ratioCache = new Map();
export function lineHeightRatio(stack, bold = false, italic = false) {
  if (typeof document === 'undefined') return 1.2;
  const key = stack + (bold ? '|b' : '') + (italic ? '|i' : '');
  if (ratioCache.has(key)) return ratioCache.get(key);
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;line-height:normal;font-size:200px;padding:0;border:0;margin:0';
  probe.style.fontFamily = stack;
  probe.style.fontWeight = bold ? '700' : '400';
  probe.style.fontStyle = italic ? 'italic' : 'normal';
  probe.textContent = 'Hxg';
  document.body.appendChild(probe);
  const ratio = probe.getBoundingClientRect().height / 200 || 1.2;
  probe.remove();
  ratioCache.set(key, ratio);
  return ratio;
}
export function forgetFontMeasurements() { ratioCache.clear(); }

// ---- symbol fonts ---------------------------------------------------------
// Bullets are often a letter in Wingdings. These are the same marks in Unicode.
const WINGDINGS = {
  0x21: '✏', 0x22: '✂', 0x23: '✁', 0x24: '👓', 0x25: '🔔', 0x26: '📖', 0x27: '🕯', 0x28: '☎', 0x29: '✆', 0x2a: '✉', 0x2b: '📨', 0x2c: '📪', 0x2d: '📫', 0x2e: '📬', 0x2f: '📭',
  0x30: '📁', 0x31: '📂', 0x32: '📄', 0x33: '📃', 0x34: '📑', 0x35: '🗄', 0x36: '⌛', 0x37: '⌨', 0x38: '🖰', 0x39: '🖲', 0x3a: '🖥', 0x3b: '🖴', 0x3c: '💾', 0x3d: '💾', 0x3e: '✇', 0x3f: '✍',
  0x40: '✍', 0x41: '✌', 0x42: '👌', 0x43: '👍', 0x44: '👎', 0x45: '☜', 0x46: '☞', 0x47: '☝', 0x48: '☟', 0x49: '✋', 0x4a: '☺', 0x4b: '😐', 0x4c: '☹', 0x4d: '💣', 0x4e: '☠', 0x4f: '⚐',
  0x50: '🏱', 0x51: '✈', 0x52: '☼', 0x53: '💧', 0x54: '❄', 0x55: '✞', 0x56: '✞', 0x57: '✠', 0x58: '✠', 0x59: '✡', 0x5a: '☪', 0x5b: '☯', 0x5c: 'ॐ', 0x5d: '☸', 0x5e: '♈', 0x5f: '♉',
  0x60: '♊', 0x61: '♋', 0x62: '♌', 0x63: '♍', 0x64: '♎', 0x65: '♏', 0x66: '♐', 0x67: '♑', 0x68: '♒', 0x69: '♓', 0x6a: '&', 0x6b: '&', 0x6c: '●', 0x6d: '❍', 0x6e: '■', 0x6f: '□',
  0x70: '❐', 0x71: '❑', 0x72: '❒', 0x73: '⬧', 0x74: '⧫', 0x75: '◆', 0x76: '❖', 0x77: '⬥', 0x78: '⌧', 0x79: '⍓', 0x7a: '⌘', 0x7b: '❀', 0x7c: '✿', 0x7d: '❝', 0x7e: '❞',
  0x80: '⓪', 0x81: '①', 0x82: '②', 0x83: '③', 0x84: '④', 0x85: '⑤', 0x86: '⑥', 0x87: '⑦', 0x88: '⑧', 0x89: '⑨', 0x8a: '⑩', 0x8b: '⓿', 0x8c: '❶', 0x8d: '❷', 0x8e: '❸', 0x8f: '❹',
  0x90: '❺', 0x91: '❻', 0x92: '❼', 0x93: '❽', 0x94: '❾', 0x95: '❿', 0x9e: '·', 0x9f: '•', 0xa0: '▪', 0xa1: '○', 0xa2: '⭘', 0xa3: '⭘', 0xa4: '◉', 0xa5: '◎', 0xa6: '○', 0xa7: '▪', 0xa8: '◻',
  0xa9: '✦', 0xaa: '✦', 0xab: '★', 0xac: '✶', 0xad: '✴', 0xae: '✹', 0xaf: '✵', 0xb1: '⌖', 0xb2: '⟡', 0xb3: '⌑', 0xb4: '⍰', 0xb5: '✪', 0xb6: '✰', 0xb7: '🕐', 0xd5: '⌫', 0xd6: '⌦', 0xd8: '➢', 0xdc: '➲',
  0xdf: '←', 0xe0: '→', 0xe1: '↑', 0xe2: '↓', 0xe3: '↖', 0xe4: '↗', 0xe5: '↙', 0xe6: '↘', 0xe7: '⬅', 0xe8: '➔', 0xe9: '⬆', 0xea: '⬇', 0xeb: '⬉', 0xec: '⬈', 0xed: '⬋', 0xee: '⬊', 0xef: '⇦',
  0xf0: '⇨', 0xf1: '⇧', 0xf2: '⇩', 0xf3: '⬄', 0xf4: '⇳', 0xf5: '⬁', 0xf6: '⬀', 0xf7: '⬃', 0xf8: '⬂', 0xf9: '▭', 0xfa: '▫', 0xfb: '✗', 0xfc: '✓', 0xfd: '☒', 0xfe: '☑', 0xff: '⊞',
};
const WINGDINGS_2 = { 0x4f: '✗', 0x50: '✓', 0x51: '☒', 0x52: '☑', 0x53: '☒', 0x54: '☒', 0x96: '•', 0x97: '●', 0x98: '⬤', 0x99: '◦', 0x9a: '○', 0x9e: '⊙', 0x9f: '▪', 0xa0: '■', 0xa1: '■', 0xa2: '⬛', 0xa3: '□', 0xa4: '◻', 0xa9: '◇', 0xab: '◆', 0xaf: '⬧', 0xd8: '★', 0xf6: '✱' };
const WINGDINGS_3 = { 0x21: '→', 0x22: '←', 0x70: '▲', 0x71: '▼', 0x72: '△', 0x73: '▽', 0x74: '◀', 0x75: '▶', 0x76: '◁', 0x77: '▷', 0x7d: '▶', 0x82: '▸', 0x84: '▶', 0x9a: '▶', 0xa6: '▶' };
const SYMBOL = {
  0x22: '∀', 0x24: '∃', 0x27: '∋', 0x2a: '∗', 0x2d: '−', 0x40: '≅', 0x41: 'Α', 0x42: 'Β', 0x43: 'Χ', 0x44: 'Δ', 0x45: 'Ε', 0x46: 'Φ', 0x47: 'Γ', 0x48: 'Η', 0x49: 'Ι', 0x4a: 'ϑ', 0x4b: 'Κ', 0x4c: 'Λ', 0x4d: 'Μ', 0x4e: 'Ν', 0x4f: 'Ο',
  0x50: 'Π', 0x51: 'Θ', 0x52: 'Ρ', 0x53: 'Σ', 0x54: 'Τ', 0x55: 'Υ', 0x56: 'ς', 0x57: 'Ω', 0x58: 'Ξ', 0x59: 'Ψ', 0x5a: 'Ζ', 0x5c: '∴', 0x5e: '⊥', 0x61: 'α', 0x62: 'β', 0x63: 'χ', 0x64: 'δ', 0x65: 'ε', 0x66: 'φ', 0x67: 'γ', 0x68: 'η', 0x69: 'ι', 0x6a: 'ϕ', 0x6b: 'κ', 0x6c: 'λ', 0x6d: 'μ', 0x6e: 'ν', 0x6f: 'ο',
  0x70: 'π', 0x71: 'θ', 0x72: 'ρ', 0x73: 'σ', 0x74: 'τ', 0x75: 'υ', 0x76: 'ϖ', 0x77: 'ω', 0x78: 'ξ', 0x79: 'ψ', 0x7a: 'ζ', 0x7e: '∼', 0xa1: 'ϒ', 0xa2: '′', 0xa3: '≤', 0xa4: '⁄', 0xa5: '∞', 0xa6: 'ƒ', 0xa7: '♣', 0xa8: '♦', 0xa9: '♥', 0xaa: '♠', 0xab: '↔', 0xac: '←', 0xad: '↑', 0xae: '→', 0xaf: '↓',
  0xb0: '°', 0xb1: '±', 0xb2: '″', 0xb3: '≥', 0xb4: '×', 0xb5: '∝', 0xb6: '∂', 0xb7: '•', 0xb8: '÷', 0xb9: '≠', 0xba: '≡', 0xbb: '≈', 0xbc: '…', 0xc0: 'ℵ', 0xc4: '⊗', 0xc5: '⊕', 0xc6: '∅', 0xc7: '∩', 0xc8: '∪', 0xc9: '⊃', 0xca: '⊇', 0xcb: '⊄', 0xcc: '⊂', 0xcd: '⊆', 0xce: '∈', 0xcf: '∉',
  0xd0: '∠', 0xd1: '∇', 0xd2: '®', 0xd3: '©', 0xd4: '™', 0xd5: '∏', 0xd6: '√', 0xd7: '⋅', 0xd8: '¬', 0xd9: '∧', 0xda: '∨', 0xdb: '⇔', 0xdc: '⇐', 0xdd: '⇑', 0xde: '⇒', 0xdf: '⇓', 0xe0: '◊', 0xe5: '∑', 0xf2: '∫',
};
const WEBDINGS = { 0x34: '▶', 0x61: '✔', 0x67: '■', 0x6c: '●', 0x72: '✖', 0x3c: '■' };
// Zapf Dingbats, which old Mac files call Monotype Sorts, follows Unicode's own dingbat block.
const DINGBATS = { 0x25: '☎', 0x2a: '☛', 0x2b: '☞', 0x48: '★', 0x6c: '●', 0x6e: '■', 0x73: '▲', 0x74: '▼', 0x75: '◆', 0x77: '◗', 0xa8: '♣', 0xa9: '♦', 0xaa: '♥', 0xab: '♠', 0xd5: '→', 0xd6: '↔', 0xd7: '↕' };
for (let code = 0x21; code <= 0xfe; code += 1) {
  if (DINGBATS[code] || (code > 0x7e && code < 0xa1) || code === 0xf0) continue;
  const point = code <= 0x7e ? 0x26e0 + code : code <= 0xa7 ? 0x26c0 + code : code <= 0xb5 ? 0x23b4 + code : 0x26c0 + code;
  DINGBATS[code] = String.fromCodePoint(point);
}
const SYMBOL_FONTS = { wingdings: WINGDINGS, 'wingdings 2': WINGDINGS_2, 'wingdings 3': WINGDINGS_3, symbol: SYMBOL, webdings: WEBDINGS, 'monotype sorts': DINGBATS, 'zapf dingbats': DINGBATS, zapfdingbats: DINGBATS, 'itc zapf dingbats': DINGBATS };
// Windows-1252 letters that arrive as Unicode but mean a byte in a symbol font.
const WINDOWS_1252 = { 0x20ac: 0x80, 0x201a: 0x82, 0x192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x2c6: 0x88, 0x2030: 0x89, 0x160: 0x8a, 0x2039: 0x8b, 0x152: 0x8c, 0x17d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x2dc: 0x98, 0x2122: 0x99, 0x161: 0x9a, 0x203a: 0x9b, 0x153: 0x9c, 0x17e: 0x9e, 0x178: 0x9f };

export const isSymbolFont = name => Object.prototype.hasOwnProperty.call(SYMBOL_FONTS, String(name || '').toLowerCase());
export function symbolText(text, font) {
  const table = SYMBOL_FONTS[String(font || '').toLowerCase()];
  if (!table) return text;
  let output = '';
  for (const character of text) {
    let code = character.codePointAt(0);
    if (code >= 0xf020 && code <= 0xf0ff) code -= 0xf000;
    if (WINDOWS_1252[code]) code = WINDOWS_1252[code];
    output += table[code] || character;
  }
  return output;
}

// The fonts offered in the menu. Everything here ships with macOS or with this
// app; "Fonts on this Mac" adds whatever else is installed.
export const MENU_FONTS = [
  'Aptos', 'Arial', 'Arial Black', 'Arial Narrow', 'Avenir', 'Avenir Next', 'Baskerville', 'Calibri', 'Cambria', 'Century Gothic', 'Chalkboard SE', 'Comic Sans MS', 'Courier New',
  'Didot', 'Futura', 'Georgia', 'Gill Sans', 'Helvetica Neue', 'Impact', 'Marker Felt', 'Menlo', 'Optima', 'Palatino', 'PingFang SC', 'Roboto', 'Rockwell', 'Songti SC', 'Kaiti SC', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana',
];
