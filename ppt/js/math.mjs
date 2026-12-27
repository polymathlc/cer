// Polymath Slides: equations.
//
// PowerPoint keeps equations as "Office Math" inside the text. Browsers draw
// MathML. This turns one into the other for display, and turns what a person
// types (3/4, x^2, \sqrt{2}, or ordinary LaTeX) into Office Math, so the
// equation stays a real, editable equation when the file is opened in PowerPoint.

import { element, textElement } from './xml.mjs';

const MATHML = 'http://www.w3.org/1998/Math/MathML';

// ---------------------------------------------------------------------------
// Letters. Office Math stores variables as mathematical italics (𝑥, not x).
// ---------------------------------------------------------------------------
const GREEK = 'αβγδεζηθικλμνξοπρςστυφχψω';
const ITALIC_TO_PLAIN = new Map();
const PLAIN_TO_ITALIC = new Map();
for (let index = 0; index < 26; index += 1) {
  const lower = String.fromCharCode(97 + index);
  const upper = String.fromCharCode(65 + index);
  const italicLower = lower === 'h' ? 'ℎ' : String.fromCodePoint(0x1d44e + index);
  PLAIN_TO_ITALIC.set(lower, italicLower);
  PLAIN_TO_ITALIC.set(upper, String.fromCodePoint(0x1d434 + index));
}
[...GREEK].forEach((letter, index) => PLAIN_TO_ITALIC.set(letter, String.fromCodePoint(0x1d6fc + index)));
for (const [plain, italic] of PLAIN_TO_ITALIC) ITALIC_TO_PLAIN.set(italic, plain);
export const toMathItalic = text => [...text].map(character => PLAIN_TO_ITALIC.get(character) || character).join('');
const toPlain = text => [...text].map(character => ITALIC_TO_PLAIN.get(character) || character).join('');

// ---------------------------------------------------------------------------
// Office Math → MathML
// ---------------------------------------------------------------------------
function math(name, children = [], attributes = {}) {
  const node = document.createElementNS(MATHML, name);
  for (const key of Object.keys(attributes)) node.setAttribute(key, attributes[key]);
  for (const child of children) if (child) node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  return node;
}
const row = children => (children.length === 1 ? children[0] : math('mrow', children));
const property = (node, holder, name, fallback) => {
  const properties = node.child(holder);
  const item = properties ? properties.child(name) : null;
  return item ? item.get('m:val', item.get('val', fallback === undefined ? '1' : fallback)) : null;
};
const isOn = value => value !== null && value !== '0' && value !== 'off' && value !== 'false';
const OPERATORS = /[+\-−–=<>≤≥≠≈≡±∓×÷·∙⋅∗*/,;:!|→←↔⇒⇐⇔↑↓∈∉⊂⊃⊆⊇∪∩∧∨¬∀∃∴∵∝∼≅∥⊥∠°%′″…⋯⋮⋱()[\]{}⟨⟩]/;

function runTokens(node) {
  const holder = node.child('m:t');
  const text = holder ? holder.textContent : '';
  const properties = node.child('m:rPr');
  const upright = Boolean(properties && (properties.child('m:nor') || (properties.child('m:sty') && ['p', 'b'].includes(properties.child('m:sty').get('m:val')))));
  const drawing = node.child('a:rPr');
  const bold = Boolean((drawing && drawing.flag('b')) || (properties && properties.child('m:sty') && ['b', 'bi'].includes(properties.child('m:sty').get('m:val'))));
  const italicOff = drawing && drawing.has('i') && !drawing.flag('i');
  const tokens = [];
  const wordLike = upright || italicOff;
  const pattern = /[0-9]+(?:[.,][0-9]+)*|\s+|./gsu;
  if (wordLike && /^[\p{L}\s]+$/u.test(text)) return [math('mtext', [text.replace(/ /g, '\u00a0')], bold ? { style: 'font-weight:700' } : {})];
  for (const [piece] of text.matchAll(pattern)) {
    if (/^\s+$/.test(piece)) tokens.push(math('mspace', [], { width: '0.28em' }));
    else if (/^[0-9]/.test(piece)) tokens.push(math('mn', [piece], bold ? { style: 'font-weight:700' } : {}));
    else if (OPERATORS.test(piece)) tokens.push(math('mo', [piece === '-' ? '−' : piece], /[()[\]{}|⟨⟩]/.test(piece) ? { stretchy: 'false' } : {}));
    else tokens.push(math('mi', [piece], { ...(wordLike ? { mathvariant: 'normal' } : {}), ...(bold ? { style: 'font-weight:700' } : {}) }));
  }
  return tokens;
}

const argument = (node, name) => {
  const holder = node.child(name);
  const children = holder ? convertChildren(holder) : [];
  return children.length ? row(children) : math('mspace', [], { width: '0.4em' });
};

function convertNode(node) {
  switch (node.name) {
    case 'm:r': return runTokens(node);
    case 'm:oMath': case 'm:box': case 'm:e': case 'm:num': case 'm:den': case 'm:sub': case 'm:sup': case 'm:deg': case 'm:fName': case 'm:lim':
      return node.name === 'm:box' && node.child('m:e') ? convertChildren(node.child('m:e')) : convertChildren(node);
    case 'm:f': {
      const type = property(node, 'm:fPr', 'm:type', 'bar');
      if (type === 'lin') return [argument(node, 'm:num'), math('mo', ['/']), argument(node, 'm:den')];
      if (type === 'skw') return [math('mrow', [math('msup', [math('mrow'), argument(node, 'm:num')]), math('mo', ['⁄']), math('msub', [math('mrow'), argument(node, 'm:den')])])];
      return [math('mfrac', [argument(node, 'm:num'), argument(node, 'm:den')], type === 'noBar' ? { linethickness: '0' } : {})];
    }
    case 'm:rad': {
      const hidden = isOn(property(node, 'm:radPr', 'm:degHide'));
      const degree = node.child('m:deg');
      if (hidden || !degree || !degree.elements.some(item => item.name !== 'm:ctrlPr')) return [math('msqrt', [argument(node, 'm:e')])];
      return [math('mroot', [argument(node, 'm:e'), argument(node, 'm:deg')])];
    }
    case 'm:sSup': return [math('msup', [argument(node, 'm:e'), argument(node, 'm:sup')])];
    case 'm:sSub': return [math('msub', [argument(node, 'm:e'), argument(node, 'm:sub')])];
    case 'm:sSubSup': return [math('msubsup', [argument(node, 'm:e'), argument(node, 'm:sub'), argument(node, 'm:sup')])];
    case 'm:sPre': return [math('mmultiscripts', [argument(node, 'm:e'), math('mprescripts'), argument(node, 'm:sub'), argument(node, 'm:sup')])];
    case 'm:nary': {
      const sign = property(node, 'm:naryPr', 'm:chr', '∫') || '∫';
      const stacked = property(node, 'm:naryPr', 'm:limLoc', 'subSup') === 'undOvr';
      const operator = math('mo', [sign], { largeop: 'true', movablelimits: 'false', stretchy: 'false' });
      const lower = !isOn(property(node, 'm:naryPr', 'm:subHide')) && node.child('m:sub') && node.child('m:sub').elements.some(item => item.name !== 'm:ctrlPr') ? argument(node, 'm:sub') : null;
      const upper = !isOn(property(node, 'm:naryPr', 'm:supHide')) && node.child('m:sup') && node.child('m:sup').elements.some(item => item.name !== 'm:ctrlPr') ? argument(node, 'm:sup') : null;
      let head = operator;
      if (lower && upper) head = math(stacked ? 'munderover' : 'msubsup', [operator, lower, upper]);
      else if (lower) head = math(stacked ? 'munder' : 'msub', [operator, lower]);
      else if (upper) head = math(stacked ? 'mover' : 'msup', [operator, upper]);
      return [head, argument(node, 'm:e')];
    }
    case 'm:d': {
      const open = property(node, 'm:dPr', 'm:begChr', '(');
      const close = property(node, 'm:dPr', 'm:endChr', ')');
      const separator = property(node, 'm:dPr', 'm:sepChr', '|');
      const items = [];
      node.all('m:e').forEach((item, index) => {
        if (index) items.push(math('mo', [separator === null ? '|' : separator], { separator: 'true' }));
        items.push(row(convertChildren(item)));
      });
      const fence = (character, form) => (character === '' ? null : math('mo', [character], { fence: 'true', stretchy: 'true', form }));
      return [math('mrow', [fence(open === null ? '(' : open, 'prefix'), ...items, fence(close === null ? ')' : close, 'postfix')])];
    }
    case 'm:func': return [argument(node, 'm:fName'), math('mspace', [], { width: '0.17em' }), argument(node, 'm:e')];
    case 'm:limLow': return [math('munder', [argument(node, 'm:e'), argument(node, 'm:lim')])];
    case 'm:limUpp': return [math('mover', [argument(node, 'm:e'), argument(node, 'm:lim')])];
    case 'm:acc': {
      const mark = property(node, 'm:accPr', 'm:chr', '\u0302') || '\u0302';
      const spacing = { '\u0302': '^', '\u0303': '~', '\u0304': '¯', '\u0305': '¯', '\u0307': '˙', '\u0308': '¨', '\u20d7': '→', '\u0301': '´', '\u0300': '`', '\u20d6': '←', '\u20e1': '↔' }[mark] || mark;
      return [math('mover', [argument(node, 'm:e'), math('mo', [spacing], { stretchy: /[→←↔¯]/.test(spacing) ? 'true' : 'false' })], { accent: 'true' })];
    }
    case 'm:bar': return [math(property(node, 'm:barPr', 'm:pos', 'bot') === 'top' ? 'mover' : 'munder', [argument(node, 'm:e'), math('mo', ['¯'], { stretchy: 'true' })], { accent: 'true' })];
    case 'm:groupChr': {
      const sign = property(node, 'm:groupChrPr', 'm:chr', '⏟') || '⏟';
      return [math(property(node, 'm:groupChrPr', 'm:pos', 'bot') === 'top' ? 'mover' : 'munder', [argument(node, 'm:e'), math('mo', [sign], { stretchy: 'true' })])];
    }
    case 'm:borderBox': return [math('mrow', [argument(node, 'm:e')], { style: 'border:1px solid currentColor;padding:0.12em 0.25em' })];
    case 'm:phant': return [math('mphantom', [argument(node, 'm:e')])];
    case 'm:eqArr': return [math('mtable', node.all('m:e').map(item => math('mtr', [math('mtd', convertChildren(item))])), { columnalign: 'left' })];
    case 'm:m': return [math('mtable', node.all('m:mr').map(line => math('mtr', line.all('m:e').map(cell => math('mtd', convertChildren(cell))))))];
    default: return /Pr$/.test(node.name) || node.name === 'a:rPr' ? [] : convertChildren(node);
  }
}
function convertChildren(node) {
  const output = [];
  for (const child of node.children) if (child.name) output.push(...convertNode(child));
  return output;
}

// node: <a14:m>, <m:oMathPara> or <m:oMath>
export function renderMath(node) {
  const paragraph = node.name === 'm:oMathPara' ? node : node.child('m:oMathPara');
  const lines = (paragraph || node).name === 'm:oMath' ? [node] : (paragraph || node).all('m:oMath');
  const content = lines.length > 1 ? [math('mtable', lines.map(line => math('mtr', [math('mtd', convertChildren(line))])))] : lines.flatMap(convertChildren);
  return math('math', [math('mrow', content)], { display: 'inline', displaystyle: paragraph ? 'true' : 'false' });
}

export function isMathRun(node) {
  return node.name === 'a14:m' || (node.name === 'mc:AlternateContent' && Boolean(node.descendant('a14:m')));
}
export function mathHolder(node) { return node.name === 'a14:m' ? node : node.descendant('a14:m'); }

// ---------------------------------------------------------------------------
// Typed equations → Office Math
// ---------------------------------------------------------------------------
const SYMBOLS = {
  times: '×', div: '÷', pm: '±', mp: '∓', cdot: '⋅', ast: '∗', star: '⋆', circ: '∘', bullet: '•', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', lt: '<', gt: '>', approx: '≈', equiv: '≡', sim: '∼', cong: '≅', propto: '∝',
  infty: '∞', degree: '°', deg: '°', angle: '∠', perp: '⊥', parallel: '∥', triangle: '△', therefore: '∴', because: '∵', to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', implies: '⇒', iff: '⇔', uparrow: '↑', downarrow: '↓', rightleftharpoons: '⇌',
  in: '∈', notin: '∉', subset: '⊂', supset: '⊃', subseteq: '⊆', supseteq: '⊇', cup: '∪', cap: '∩', emptyset: '∅', forall: '∀', exists: '∃', neg: '¬', land: '∧', lor: '∨', partial: '∂', nabla: '∇', prime: '′', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱', percent: '%', '%': '%', '$': '$', '&': '&', '#': '#', '_': '_', '{': '{', '}': '}',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  quad: '\u2003', qquad: '\u2003\u2003', ',': '\u2009', ':': '\u2005', ';': '\u2004', '!': '', ' ': ' ',
};
const GREEK_NAMES = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', varsigma: 'ς', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω' };
const FUNCTIONS = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'log', 'ln', 'exp', 'max', 'min', 'gcd', 'lcm', 'det']);
const BIG_OPERATORS = { sum: ['∑', 'undOvr'], prod: ['∏', 'undOvr'], int: ['∫', 'subSup'], iint: ['∬', 'subSup'], oint: ['∮', 'subSup'], bigcup: ['⋃', 'undOvr'], bigcap: ['⋂', 'undOvr'] };
const ACCENTS = { hat: '\u0302', tilde: '\u0303', bar: '\u0305', overline: '\u0305', vec: '\u20d7', dot: '\u0307', ddot: '\u0308' };

function tokenize(source) {
  const tokens = [];
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (character === '\\') {
      const match = /^\\([A-Za-z]+|.)/s.exec(source.slice(index));
      if (!match) { index += 1; continue; }
      tokens.push({ type: 'command', value: match[1] });
      index += match[0].length;
      if (/^[A-Za-z]/.test(match[1])) while (source[index] === ' ') index += 1;
      continue;
    }
    if (/\s/.test(character)) {
      while (/\s/.test(source[index] || '')) index += 1;
      tokens.push({ type: 'space', value: ' ' });
      continue;
    }
    const number = /^\d+(?:[.,]\d+)*/.exec(source.slice(index));
    if (number) { tokens.push({ type: 'number', value: number[0] }); index += number[0].length; continue; }
    const symbol = String.fromCodePoint(source.codePointAt(index));
    if ('{}^_/&'.includes(symbol)) tokens.push({ type: symbol, value: symbol });
    else tokens.push({ type: /\p{L}/u.test(symbol) ? 'letter' : 'operator', value: symbol });
    index += symbol.length;
  }
  return tokens;
}

class EquationParser {
  constructor(source, style) {
    this.tokens = tokenize(source);
    this.position = 0;
    this.style = style;
  }
  peek(offset = 0) { return this.tokens[this.position + offset] || { type: 'end', value: '' }; }
  take() { this.position += 1; return this.tokens[this.position - 1] || { type: 'end', value: '' }; }

  runProperties(italic) {
    const node = element('a:rPr', { lang: 'en-GB' });
    if (this.style.size) node.set('sz', Math.round(this.style.size * 100));
    node.set('i', italic ? '1' : '0');
    if (this.style.fill) node.append(this.style.fill.clone());
    node.append(element('a:latin', { typeface: 'Cambria Math', panose: '02040503050406030204', pitchFamily: '18', charset: '0' }));
    return node;
  }
  control() { return element('m:ctrlPr', null, [this.runProperties(true)]); }
  run(text, { plain = false } = {}) {
    const node = element('m:r');
    if (plain) node.append(element('m:rPr', null, [element('m:nor')]));
    const italic = !plain && /[\p{L}]/u.test(text);
    node.append(this.runProperties(italic), textElement('m:t', plain ? text : toMathItalic(text)));
    return node;
  }
  holder(name, nodes) { return element(name, null, nodes); }

  parse(stop = () => false) {
    const output = [];
    while (this.peek().type !== 'end' && !stop(this.peek())) {
      const item = this.scripted(output);
      if (item) output.push(...item);
    }
    return joinRuns(output);
  }

  group({ singleDigit = false } = {}) {
    while (this.peek().type === 'space') this.take();
    // In LaTeX \frac12 means one half, not twelve over something.
    if (singleDigit && this.peek().type === 'number' && this.peek().value.length > 1) {
      const token = this.peek();
      const digit = token.value[0];
      token.value = token.value.slice(1);
      return [this.run(digit)];
    }
    if (this.peek().type === '{') {
      this.take();
      const inside = this.parse(token => token.type === '}');
      this.take();
      return inside;
    }
    return this.atom() || [];
  }

  // One item with whatever is raised, lowered or divided after it.
  scripted(before) {
    if (this.peek().type === 'space') {
      this.take();
      const previous = before[before.length - 1];
      const next = this.peek();
      // "2 1/3" is a mixed number, not twenty-one thirds.
      if (previous && next.type === 'number') return [this.run('\u2009')];
      return [];
    }
    let base = this.atom();
    if (!base) return null;
    let sub = null;
    let sup = null;
    while (this.peek().type === '^' || this.peek().type === '_') {
      const mark = this.take().type;
      if (mark === '^') sup = this.group(); else sub = this.group();
    }
    if (base.operator) {
      const [sign, location] = base.operator;
      while (this.peek().type === 'space') this.take();
      const body = this.peek().type === 'end' || this.peek().type === '}' ? [] : this.scripted([]) || [];
      const properties = element('m:naryPr', null, [element('m:chr', { 'm:val': sign }), element('m:limLoc', { 'm:val': location })]);
      if (!sub) properties.append(element('m:subHide', { 'm:val': '1' }));
      if (!sup) properties.append(element('m:supHide', { 'm:val': '1' }));
      properties.append(this.control());
      return [element('m:nary', null, [properties, this.holder('m:sub', sub || []), this.holder('m:sup', sup || []), this.holder('m:e', body)])];
    }
    if (sub && sup) base = [element('m:sSubSup', null, [element('m:sSubSupPr', null, [this.control()]), this.holder('m:e', base), this.holder('m:sub', sub), this.holder('m:sup', sup)])];
    else if (sup) base = [element('m:sSup', null, [element('m:sSupPr', null, [this.control()]), this.holder('m:e', base), this.holder('m:sup', sup)])];
    else if (sub) base = [element('m:sSub', null, [element('m:sSubPr', null, [this.control()]), this.holder('m:e', base), this.holder('m:sub', sub)])];
    if (this.peek().type === '/') {
      this.take();
      const below = this.scripted([]) || [];
      return [this.fraction(stripBrackets(base), stripBrackets(below))];
    }
    return base;
  }

  fraction(top, bottom, type = null) {
    const properties = element('m:fPr');
    if (type) properties.append(element('m:type', { 'm:val': type }));
    properties.append(this.control());
    return element('m:f', null, [properties, this.holder('m:num', top), this.holder('m:den', bottom)]);
  }
  delimited(open, close, inside) {
    const properties = element('m:dPr', null, [element('m:begChr', { 'm:val': open }), element('m:endChr', { 'm:val': close }), this.control()]);
    return element('m:d', null, [properties, this.holder('m:e', inside)]);
  }

  atom() {
    const token = this.take();
    switch (token.type) {
      case 'end': return null;
      case 'number': return [this.run(token.value)];
      case 'letter': {
        // Runs of letters after a number read as a unit or a word: "5 cm", "area".
        return [this.run(token.value)];
      }
      case '{': { const inside = this.parse(item => item.type === '}'); this.take(); return inside; }
      case '}': case '&': return [];
      case '^': case '_': return [this.run(token.value)];
      case '/': return [this.run('/')];
      case 'operator': {
        const pairs = { '(': ')', '[': ']' };
        if (pairs[token.value]) {
          const inside = this.parse(item => item.type === 'operator' && item.value === pairs[token.value]);
          if (this.peek().value === pairs[token.value]) { this.take(); return [this.delimited(token.value, pairs[token.value], inside)]; }
          return [this.run(token.value), ...inside];
        }
        return [this.run(token.value === '-' ? '−' : token.value === '*' ? '×' : token.value)];
      }
      case 'command': return this.command(token.value);
      default: return [];
    }
  }

  command(name) {
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac') { const top = this.group({ singleDigit: true }); return [this.fraction(top, this.group({ singleDigit: true }))]; }
    if (name === 'binom') { const top = this.group(); return [this.delimited('(', ')', [this.fraction(top, this.group(), 'noBar')])]; }
    if (name === 'sqrt') {
      let degree = null;
      if (this.peek().value === '[') { this.take(); degree = this.parse(token => token.value === ']'); this.take(); }
      const inside = this.group();
      const properties = element('m:radPr');
      if (!degree) properties.append(element('m:degHide', { 'm:val': '1' }));
      properties.append(this.control());
      return [element('m:rad', null, [properties, this.holder('m:deg', degree || []), this.holder('m:e', inside)])];
    }
    if (name === 'text' || name === 'mathrm' || name === 'textrm' || name === 'operatorname') return [this.run(this.rawGroup(), { plain: true })];
    if (ACCENTS[name]) return [element('m:acc', null, [element('m:accPr', null, [element('m:chr', { 'm:val': ACCENTS[name] }), this.control()]), this.holder('m:e', this.group())])];
    if (name === 'underline') return [element('m:bar', null, [element('m:barPr', null, [element('m:pos', { 'm:val': 'bot' }), this.control()]), this.holder('m:e', this.group())])];
    if (name === 'boxed') return [element('m:borderBox', null, [element('m:borderBoxPr', null, [this.control()]), this.holder('m:e', this.group())])];
    if (BIG_OPERATORS[name]) { const marker = []; marker.operator = BIG_OPERATORS[name]; return marker; }
    if (name === 'lim') return this.limit('lim');
    if (FUNCTIONS.has(name)) return [this.run(name, { plain: true })];
    if (name === 'left') {
      const open = this.delimiter();
      const inside = this.parse(token => token.type === 'command' && token.value === 'right');
      this.take();
      return [this.delimited(open, this.delimiter(), inside)];
    }
    if (name === 'right') return [this.run(this.delimiter())];
    if (name === 'begin') return this.environment(this.rawGroup());
    if (name === 'end') { this.rawGroup(); return []; }
    if (name === '\\') return [];
    if (GREEK_NAMES[name]) return [this.run(GREEK_NAMES[name])];
    if (SYMBOLS[name] !== undefined) return SYMBOLS[name] ? [this.run(SYMBOLS[name], { plain: /^\p{Lu}$/u.test(SYMBOLS[name]) })] : [];
    return [this.run(name, { plain: true })];
  }
  delimiter() {
    const token = this.take();
    if (token.value === '.') return '';
    if (token.type === 'command') return { '{': '{', '}': '}', '|': '‖', langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉' }[token.value] || '';
    return token.value;
  }
  limit(label) {
    let below = [];
    if (this.peek().type === '_') { this.take(); below = this.group(); }
    const name = element('m:limLow', null, [element('m:limLowPr', null, [this.control()]), this.holder('m:e', [this.run(label, { plain: true })]), this.holder('m:lim', below)]);
    const body = this.scripted([]) || [];
    return [element('m:func', null, [element('m:funcPr', null, [this.control()]), this.holder('m:fName', [name]), this.holder('m:e', body)])];
  }
  rawGroup() {
    while (this.peek().type === 'space') this.take();
    if (this.peek().type !== '{') return this.take().value;
    this.take();
    let text = '';
    let depth = 1;
    while (this.peek().type !== 'end') {
      const token = this.take();
      if (token.type === '{') depth += 1;
      if (token.type === '}') { depth -= 1; if (!depth) break; }
      text += token.type === 'command' ? SYMBOLS[token.value] || GREEK_NAMES[token.value] || token.value : token.value;
    }
    return text;
  }
  environment(name) {
    const rows = [[]];
    const atEnd = token => token.type === 'command' && token.value === 'end';
    const atBreak = token => atEnd(token) || token.type === '&' || (token.type === 'command' && token.value === '\\');
    for (;;) {
      rows[rows.length - 1].push(this.parse(atBreak));
      const token = this.take();
      if (token.type === 'end' || atEnd(token)) break;
      if (token.type === 'command') rows.push([]);
    }
    this.rawGroup();
    const filled = rows.filter(cells => cells.some(cell => cell.length));
    if (name === 'cases') {
      const list = element('m:eqArr', null, [element('m:eqArrPr', null, [this.control()]), ...filled.map(cells => this.holder('m:e', cells.flatMap((cell, index) => (index ? [this.run('\u2003'), ...cell] : cell))))]);
      return [this.delimited('{', '', [list])];
    }
    if (name === 'aligned' || name === 'align' || name === 'align*' || name === 'gathered') return [element('m:eqArr', null, [element('m:eqArrPr', null, [this.control()]), ...filled.map(cells => this.holder('m:e', cells.flat()))])];
    const columns = Math.max(1, ...filled.map(cells => cells.length));
    const properties = element('m:mPr', null, [element('m:mcs', null, [element('m:mc', null, [element('m:mcPr', null, [element('m:count', { 'm:val': columns }), element('m:mcJc', { 'm:val': 'center' })])])]), this.control()]);
    const matrix = element('m:m', null, [properties, ...filled.map(cells => element('m:mr', null, Array.from({ length: columns }, (_, index) => this.holder('m:e', cells[index] || []))))]);
    const fence = { pmatrix: ['(', ')'], bmatrix: ['[', ']'], vmatrix: ['|', '|'], Bmatrix: ['{', '}'] }[name];
    return fence ? [this.delimited(fence[0], fence[1], [matrix])] : [matrix];
  }
}

// (a+b)/(c+d) becomes a fraction without its brackets.
function stripBrackets(nodes) {
  if (nodes.length === 1 && nodes[0].name === 'm:d') {
    const properties = nodes[0].child('m:dPr');
    if (properties.child('m:begChr').get('m:val') === '(') return nodes[0].child('m:e').children.slice();
  }
  return nodes;
}
function joinRuns(nodes) {
  const output = [];
  for (const node of nodes) {
    const last = output[output.length - 1];
    if (last && last.name === 'm:r' && node.name === 'm:r' && !last.child('m:rPr') && !node.child('m:rPr') && last.child('a:rPr').get('i') === node.child('a:rPr').get('i')) {
      last.child('m:t').textContent += node.child('m:t').textContent;
    } else output.push(node);
  }
  return output;
}

// style: { size (points), fill (a fill element) }
export function parseEquation(source, style = {}) {
  const parser = new EquationParser(source, style);
  const nodes = [];
  while (parser.peek().type !== 'end') { nodes.push(...parser.parse()); if (parser.peek().type !== 'end') parser.take(); }
  return element('m:oMath', { 'xmlns:m': 'http://schemas.openxmlformats.org/officeDocument/2006/math' }, joinRuns(nodes));
}
export function equationRun(source, style = {}, { display = false } = {}) {
  const equation = parseEquation(source, style);
  const wrapper = element('a14:m', { 'xmlns:a14': 'http://schemas.microsoft.com/office/drawing/2010/main' });
  if (display) {
    equation.set('xmlns:m', null);
    wrapper.append(element('m:oMathPara', { 'xmlns:m': 'http://schemas.openxmlformats.org/officeDocument/2006/math' }, [element('m:oMathParaPr', null, [element('m:jc', { 'm:val': 'centerGroup' })]), equation]));
  } else wrapper.append(equation);
  return wrapper;
}

// ---------------------------------------------------------------------------
// Office Math → what a person would type, for editing an equation again
// ---------------------------------------------------------------------------
const COMMAND_FOR = new Map([...Object.entries(GREEK_NAMES).map(([name, sign]) => [sign, '\\' + name + ' ']), ...['times', 'div', 'pm', 'le', 'ge', 'ne', 'approx', 'infty', 'degree', 'angle', 'to', 'cdot'].map(name => [SYMBOLS[name], '\\' + name + ' '])]);
export function mathToSource(node) {
  const inner = item => (item ? item.children.filter(child => child.name).map(mathToSource).join('') : '');
  const group = (parent, name) => `{${inner(parent.child(name))}}`;
  switch (node.name) {
    case 'm:r': {
      const holder = node.child('m:t');
      const text = toPlain(holder ? holder.textContent : '');
      if (node.path('m:rPr/m:nor')) return FUNCTIONS.has(text) ? `\\${text} ` : `\\text{${text}}`;
      return [...text].map(character => COMMAND_FOR.get(character) || (character === '−' ? '-' : character === '\u2009' ? ' ' : character)).join('');
    }
    case 'm:f': return `\\frac${group(node, 'm:num')}${group(node, 'm:den')}`;
    case 'm:rad': { const degree = inner(node.child('m:deg')); return `\\sqrt${degree ? `[${degree}]` : ''}${group(node, 'm:e')}`; }
    case 'm:sSup': return `${wrapBase(inner(node.child('m:e')))}^${group(node, 'm:sup')}`;
    case 'm:sSub': return `${wrapBase(inner(node.child('m:e')))}_${group(node, 'm:sub')}`;
    case 'm:sSubSup': return `${wrapBase(inner(node.child('m:e')))}_${group(node, 'm:sub')}^${group(node, 'm:sup')}`;
    case 'm:nary': {
      const sign = property(node, 'm:naryPr', 'm:chr', '∫') || '∫';
      const name = Object.keys(BIG_OPERATORS).find(key => BIG_OPERATORS[key][0] === sign) || 'int';
      const low = inner(node.child('m:sub'));
      const high = inner(node.child('m:sup'));
      return `\\${name}${low ? `_{${low}}` : ''}${high ? `^{${high}}` : ''} ${group(node, 'm:e')}`;
    }
    case 'm:d': {
      const open = property(node, 'm:dPr', 'm:begChr', '(');
      const close = property(node, 'm:dPr', 'm:endChr', ')');
      const show = sign => (sign === '' ? '.' : sign === '{' || sign === '}' ? '\\' + sign : sign === null ? '' : sign);
      return `\\left${show(open === null ? '(' : open)} ${node.all('m:e').map(inner).join(',')} \\right${show(close === null ? ')' : close)}`;
    }
    case 'm:acc': { const mark = property(node, 'm:accPr', 'm:chr', '\u0302') || '\u0302'; const name = Object.keys(ACCENTS).find(key => ACCENTS[key] === mark) || 'hat'; return `\\${name}${group(node, 'm:e')}`; }
    case 'm:bar': return `\\underline${group(node, 'm:e')}`;
    case 'm:borderBox': return `\\boxed${group(node, 'm:e')}`;
    case 'm:func': return `${inner(node.child('m:fName'))}${group(node, 'm:e')}`;
    case 'm:limLow': return `${inner(node.child('m:e')).trim()}_${group(node, 'm:lim')}`;
    case 'm:m': return `\\begin{matrix}${node.all('m:mr').map(line => line.all('m:e').map(inner).join(' & ')).join(' \\\\ ')}\\end{matrix}`;
    case 'm:eqArr': return `\\begin{aligned}${node.all('m:e').map(inner).join(' \\\\ ')}\\end{aligned}`;
    default: return /Pr$/.test(node.name) || node.name === 'a:rPr' ? '' : node.children.filter(child => child.name).map(mathToSource).join('');
  }
}
const wrapBase = text => ([...text.trim()].length > 1 && !/^\\\w+\s?$/.test(text.trim()) ? `{${text}}` : text.trim());

// Plain words for a fallback in programs that cannot show equations.
export function mathToText(node) { return toPlain([...node.descendants('m:t')].map(item => item.textContent).join('')); }
