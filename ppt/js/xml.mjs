// Polymath Slides: a small, exact XML tree.
//
// Every PowerPoint part (slide, layout, theme, chart...) is kept as one of these
// trees for as long as the file is open. The tree IS the document: the renderer
// reads it, the editor changes it, and saving writes it back out. Anything the
// app does not understand simply stays in the tree and is saved unchanged, which
// is what makes a round trip through this app lossless.
//
// It runs the same in a browser, a worker and Node, so the file engine can be
// tested without a page.

// The prefixes PowerPoint itself writes. A file made by another program may use
// different prefixes for the same namespaces; they are renamed to these on load
// so the rest of the app can simply ask for 'a:off' or 'p:sp'.
export const NAMESPACES = {
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  c: 'http://schemas.openxmlformats.org/drawingml/2006/chart',
  mc: 'http://schemas.openxmlformats.org/markup-compatibility/2006',
  m: 'http://schemas.openxmlformats.org/officeDocument/2006/math',
  dgm: 'http://schemas.openxmlformats.org/drawingml/2006/diagram',
  dsp: 'http://schemas.microsoft.com/office/drawing/2008/diagram',
  a14: 'http://schemas.microsoft.com/office/drawing/2010/main',
  a16: 'http://schemas.microsoft.com/office/drawing/2014/main',
  p14: 'http://schemas.microsoft.com/office/powerpoint/2010/main',
  p15: 'http://schemas.microsoft.com/office/powerpoint/2012/main',
  p159: 'http://schemas.microsoft.com/office/powerpoint/2015/09/main',
  p188: 'http://schemas.microsoft.com/office/powerpoint/2018/8/main',
  asvg: 'http://schemas.microsoft.com/office/drawing/2016/SVG/main',
  ahyp: 'http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor',
  adec: 'http://schemas.microsoft.com/office/drawing/2017/decorative',
  thm15: 'http://schemas.microsoft.com/office/thememl/2012/main',
  c14: 'http://schemas.microsoft.com/office/drawing/2007/8/2/chart',
  c15: 'http://schemas.microsoft.com/office/drawing/2012/chart',
  c16: 'http://schemas.microsoft.com/office/drawing/2014/chart',
  c16r2: 'http://schemas.microsoft.com/office/drawing/2015/06/chart',
  cx: 'http://schemas.microsoft.com/office/drawing/2014/chartex',
  o: 'urn:schemas-microsoft-com:office:office',
  v: 'urn:schemas-microsoft-com:vml',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  aink: 'http://schemas.microsoft.com/office/drawing/2016/ink',
  am3d: 'http://schemas.microsoft.com/office/drawing/2017/model3d',
  psuz: 'http://schemas.microsoft.com/office/powerpoint/2016/summaryzoom',
  pslz: 'http://schemas.microsoft.com/office/powerpoint/2016/slidezoom',
  psez: 'http://schemas.microsoft.com/office/powerpoint/2016/sectionzoom',
  pc: 'http://schemas.microsoft.com/office/powerpoint/2013/main/command',
  ac: 'http://schemas.microsoft.com/office/drawing/2013/main/command',
};

const PREFIX_BY_URI = new Map(Object.entries(NAMESPACES).map(([prefix, uri]) => [uri, prefix]));

// "Strict Open XML" files use other addresses for the same namespaces.
const STRICT_ROOT = 'http://purl.oclc.org/ooxml/';
const STRICT_TO_TRANSITIONAL = [
  ['presentationml/main', NAMESPACES.p],
  ['drawingml/main', NAMESPACES.a],
  ['drawingml/chart', NAMESPACES.c],
  ['drawingml/diagram', NAMESPACES.dgm],
  ['drawingml/picture', NAMESPACES.pic],
  ['officeDocument/math', NAMESPACES.m],
  ['officeDocument/extendedProperties', 'http://schemas.openxmlformats.org/officeDocument/2006/extended-properties'],
  ['officeDocument/docPropsVTypes', 'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes'],
  ['officeDocument/relationships', NAMESPACES.r],
];

export function transitionalUri(uri) {
  if (!uri || !uri.startsWith(STRICT_ROOT)) return uri;
  const tail = uri.slice(STRICT_ROOT.length);
  for (const [strict, transitional] of STRICT_TO_TRANSITIONAL) {
    if (tail === strict) return transitional;
    if (strict === 'officeDocument/relationships' && tail.startsWith(strict + '/')) {
      return NAMESPACES.r + tail.slice(strict.length);
    }
  }
  return uri;
}

export class XmlText {
  constructor(text) {
    this.text = text;
    this.parent = null;
  }
  clone() { return new XmlText(this.text); }
}

// Comments and processing instructions, kept exactly as they were written.
export class XmlRaw {
  constructor(raw) {
    this.raw = raw;
    this.parent = null;
  }
  clone() { return new XmlRaw(this.raw); }
}

export class XmlElement {
  constructor(name, attributes = null, children = null) {
    this.name = name;
    this.attributes = Object.create(null);
    this.children = [];
    this.parent = null;
    if (attributes) for (const key of Object.keys(attributes)) this.set(key, attributes[key]);
    if (children) for (const child of children) if (child) this.append(child);
  }

  // ---- attributes ----------------------------------------------------------
  get(name, fallback = null) {
    const value = this.attributes[name];
    return value === undefined ? fallback : value;
  }
  has(name) { return this.attributes[name] !== undefined; }
  set(name, value) {
    if (value === null || value === undefined) delete this.attributes[name];
    else if (value === true) this.attributes[name] = '1';
    else if (value === false) this.attributes[name] = '0';
    else this.attributes[name] = typeof value === 'number' ? formatNumber(value) : String(value);
    return this;
  }
  // Numbers in these files are integers in thousandths or EMU; strict files may
  // write a percentage as "50%", which means 50000 here.
  number(name, fallback = 0) {
    const value = this.attributes[name];
    if (value === undefined || value === '') return fallback;
    const parsed = parseFloat(value);
    if (!Number.isFinite(parsed)) return fallback;
    return value.endsWith('%') ? parsed * 1000 : parsed;
  }
  flag(name, fallback = false) {
    const value = this.attributes[name];
    if (value === undefined) return fallback;
    return value === '1' || value === 'true' || value === 'on' || value === 't';
  }

  // ---- finding -------------------------------------------------------------
  get localName() {
    const colon = this.name.indexOf(':');
    return colon < 0 ? this.name : this.name.slice(colon + 1);
  }
  get elements() { return this.children.filter(isElement); }
  child(name) {
    for (const node of this.children) if (node.name === name) return node;
    return null;
  }
  all(name) {
    const found = [];
    for (const node of this.children) if (node.name === name) found.push(node);
    return found;
  }
  firstOf(names) {
    for (const node of this.children) if (node.name && names.includes(node.name)) return node;
    return null;
  }
  // path('p:spPr/a:xfrm/a:off') follows the first child of each name.
  path(path) {
    let node = this;
    for (const step of path.split('/')) {
      node = node.child(step);
      if (!node) return null;
    }
    return node;
  }
  *descendants(name = null) {
    for (const node of this.children) {
      if (!node.name) continue;
      if (name === null || node.name === name) yield node;
      yield* node.descendants(name);
    }
  }
  descendant(name) {
    for (const node of this.descendants(name)) return node;
    return null;
  }
  closest(name) {
    let node = this;
    while (node && node.name !== name) node = node.parent;
    return node;
  }
  contains(node) {
    while (node) {
      if (node === this) return true;
      node = node.parent;
    }
    return false;
  }
  get index() { return this.parent ? this.parent.children.indexOf(this) : -1; }

  // ---- changing ------------------------------------------------------------
  append(...nodes) {
    for (const node of nodes) {
      if (!node) continue;
      if (node.parent) node.parent.removeChild(node);
      node.parent = this;
      this.children.push(node);
    }
    return this;
  }
  insertAt(index, node) {
    if (node.parent) {
      const from = node.parent === this ? this.children.indexOf(node) : -1;
      node.parent.removeChild(node);
      if (from >= 0 && from < index) index -= 1;
    }
    node.parent = this;
    this.children.splice(Math.max(0, Math.min(index, this.children.length)), 0, node);
    return node;
  }
  insertBefore(reference, node) {
    return reference ? this.insertAt(this.children.indexOf(reference), node) : (this.append(node), node);
  }
  insertAfter(reference, node) {
    return this.insertAt(this.children.indexOf(reference) + 1, node);
  }
  removeChild(node) {
    const index = this.children.indexOf(node);
    if (index >= 0) {
      this.children.splice(index, 1);
      node.parent = null;
    }
    return node;
  }
  remove(...names) {
    for (let index = this.children.length - 1; index >= 0; index -= 1) {
      const node = this.children[index];
      if (names.includes(node.name)) {
        this.children.splice(index, 1);
        node.parent = null;
      }
    }
    return this;
  }
  detach() {
    if (this.parent) this.parent.removeChild(this);
    return this;
  }
  replaceWith(...nodes) {
    const parent = this.parent;
    if (!parent) return this;
    let index = parent.children.indexOf(this);
    parent.removeChild(this);
    for (const node of nodes) if (node) { parent.insertAt(index, node); index += 1; }
    return nodes[0] || null;
  }
  clear() {
    for (const node of this.children) node.parent = null;
    this.children = [];
    return this;
  }
  // The schema fixes the order of children almost everywhere and PowerPoint
  // refuses a file that gets it wrong, so new children go in through here with
  // the order for that parent.
  place(node, order) {
    const rank = order.indexOf(node.name);
    if (rank < 0) { this.append(node); return node; }
    for (let index = 0; index < this.children.length; index += 1) {
      const sibling = this.children[index];
      if (sibling.name && sibling !== node && order.indexOf(sibling.name) > rank) return this.insertAt(index, node);
    }
    this.append(node);
    return node;
  }
  ensure(name, order = null) {
    const existing = this.child(name);
    if (existing) return existing;
    const created = new XmlElement(name);
    if (order) return this.place(created, order);
    this.append(created);
    return created;
  }
  // Only one member of a choice group may be present (one fill, one autofit...).
  replaceGroup(group, node, order) {
    this.remove(...group);
    if (node) this.place(node, order || group);
    return node;
  }

  // ---- text ----------------------------------------------------------------
  get textContent() {
    let text = '';
    for (const node of this.children) {
      if (node.name) text += node.textContent;
      else if (node.text !== undefined) text += node.text;
    }
    return text;
  }
  set textContent(value) {
    this.clear();
    if (value !== '' && value !== null && value !== undefined) this.append(new XmlText(cleanText(String(value))));
  }

  clone() {
    const copy = new XmlElement(this.name);
    for (const key of Object.keys(this.attributes)) copy.attributes[key] = this.attributes[key];
    for (const node of this.children) {
      const child = node.clone();
      child.parent = copy;
      copy.children.push(child);
    }
    return copy;
  }
}

export function isElement(node) { return node instanceof XmlElement; }

export function element(name, attributes = null, children = null) {
  return new XmlElement(name, attributes, children);
}

export function textElement(name, text, attributes = null) {
  const node = new XmlElement(name, attributes);
  node.textContent = text;
  return node;
}

function formatNumber(value) {
  if (!Number.isFinite(value)) return '0';
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 1e6) / 1e6);
}

// Control characters are not allowed in XML at all; one pasted from another
// program would make PowerPoint refuse the whole file.
// eslint-disable-next-line no-control-regex
const FORBIDDEN_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
export function cleanText(text) {
  return text.replace(FORBIDDEN_CHARACTERS, '');
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeEntities(text) {
  if (text.indexOf('&') < 0) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return NAMED_ENTITIES[body] === undefined ? whole : NAMED_ENTITIES[body];
  });
}

const isSpace = code => code === 32 || code === 10 || code === 13 || code === 9;

export class XmlDocument {
  constructor(root, prolog = []) {
    this.root = root;
    this.prolog = prolog;
  }
}

export function parseXml(source, { fragmentNamespaces = false } = {}) {
  const length = source.length;
  let position = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  let root = null;
  let current = null;
  const prolog = [];
  // Prefix renaming. `renames` maps a prefix as written to the prefix used in
  // the tree; it stays null for ordinary files, which keeps parsing quick.
  let renames = null;
  const renameStack = [];

  const mapName = (name, isAttribute) => {
    if (!renames) return name;
    const colon = name.indexOf(':');
    if (colon < 0) {
      if (isAttribute) return name;
      const prefix = renames[''];
      return prefix ? prefix + ':' + name : name;
    }
    const prefix = renames[name.slice(0, colon)];
    return prefix ? prefix + name.slice(colon) : name;
  };

  while (position < length) {
    const open = source.indexOf('<', position);
    if (open < 0) break;
    if (open > position && current) {
      const text = new XmlText(decodeEntities(source.slice(position, open)).replace(/\r\n?/g, '\n'));
      text.parent = current;
      current.children.push(text);
    }
    const marker = source.charCodeAt(open + 1);

    if (marker === 47) { // </name>
      const close = source.indexOf('>', open);
      if (close < 0) throw new Error('The XML ends in the middle of a closing tag.');
      if (!current) throw new Error('The XML closes a tag that was never opened.');
      current = current.parent;
      renames = renameStack.pop();
      position = close + 1;
      continue;
    }

    if (marker === 33) { // <!-- -->, <![CDATA[ ]]>, <!DOCTYPE >
      if (source.startsWith('<!--', open)) {
        const close = source.indexOf('-->', open + 4);
        const end = close < 0 ? length : close + 3;
        const raw = new XmlRaw(source.slice(open, end));
        if (current) { raw.parent = current; current.children.push(raw); } else if (!root) prolog.push(raw.raw);
        position = end;
      } else if (source.startsWith('<![CDATA[', open)) {
        const close = source.indexOf(']]>', open + 9);
        const end = close < 0 ? length : close;
        if (current) {
          const text = new XmlText(source.slice(open + 9, end));
          text.parent = current;
          current.children.push(text);
        }
        position = end + 3;
      } else {
        // A document type is never needed here and is never expanded.
        let depth = 0;
        let cursor = open + 2;
        for (; cursor < length; cursor += 1) {
          const code = source.charCodeAt(cursor);
          if (code === 91) depth += 1;
          else if (code === 93) depth -= 1;
          else if (code === 62 && depth <= 0) break;
        }
        position = cursor + 1;
      }
      continue;
    }

    if (marker === 63) { // <?xml ... ?>
      const close = source.indexOf('?>', open + 2);
      const end = close < 0 ? length : close + 2;
      const raw = source.slice(open, end);
      if (current) {
        const node = new XmlRaw(raw);
        node.parent = current;
        current.children.push(node);
      } else if (!root && !/^<\?xml\s/.test(raw)) prolog.push(raw);
      position = end;
      continue;
    }

    // <name attribute="value" ...>
    let cursor = open + 1;
    while (cursor < length) {
      const code = source.charCodeAt(cursor);
      if (isSpace(code) || code === 47 || code === 62) break;
      cursor += 1;
    }
    const node = new XmlElement(source.slice(open + 1, cursor));
    const attributes = node.attributes;
    let selfClosing = false;
    let declares = false;
    for (;;) {
      while (cursor < length && isSpace(source.charCodeAt(cursor))) cursor += 1;
      const code = source.charCodeAt(cursor);
      if (cursor >= length) throw new Error('The XML ends in the middle of a tag.');
      if (code === 62) { cursor += 1; break; }
      if (code === 47) { selfClosing = true; cursor += 1; continue; }
      const nameStart = cursor;
      while (cursor < length) {
        const c = source.charCodeAt(cursor);
        if (c === 61 || isSpace(c) || c === 62 || c === 47) break;
        cursor += 1;
      }
      const attributeName = source.slice(nameStart, cursor);
      while (cursor < length && isSpace(source.charCodeAt(cursor))) cursor += 1;
      if (source.charCodeAt(cursor) !== 61) { attributes[attributeName] = ''; continue; }
      cursor += 1;
      while (cursor < length && isSpace(source.charCodeAt(cursor))) cursor += 1;
      const quote = source[cursor];
      if (quote !== '"' && quote !== "'") throw new Error('An XML attribute has no quotes.');
      const valueEnd = source.indexOf(quote, cursor + 1);
      if (valueEnd < 0) throw new Error('An XML attribute never ends.');
      let value = source.slice(cursor + 1, valueEnd);
      if (value.indexOf('\n') >= 0 || value.indexOf('\t') >= 0 || value.indexOf('\r') >= 0) value = value.replace(/[\r\n\t]/g, ' ');
      attributes[attributeName] = decodeEntities(value);
      if (attributeName.startsWith('xmlns')) declares = true;
      cursor = valueEnd + 1;
    }

    const outerRenames = renames;
    if (declares) {
      let changed = renames;
      for (const key of Object.keys(attributes)) {
        if (key !== 'xmlns' && !key.startsWith('xmlns:')) continue;
        const written = key === 'xmlns' ? '' : key.slice(6);
        const uri = transitionalUri(attributes[key]);
        attributes[key] = uri;
        const canonical = PREFIX_BY_URI.get(uri);
        if (canonical && canonical !== written) {
          if (changed === renames) changed = Object.assign(Object.create(null), renames || {});
          changed[written] = canonical;
          delete attributes[key];
          attributes['xmlns:' + canonical] = uri;
        } else if (changed && changed[written]) {
          if (changed === renames) changed = Object.assign(Object.create(null), renames);
          delete changed[written];
        }
      }
      renames = changed;
    }
    if (renames) {
      node.name = mapName(node.name, false);
      for (const key of Object.keys(attributes)) {
        if (key.startsWith('xmlns')) continue;
        let value = attributes[key];
        if (key === 'Requires' || key.endsWith(':Ignorable')) {
          value = value.split(/\s+/).map(prefix => renames[prefix] || prefix).join(' ');
        }
        const mapped = mapName(key, true);
        if (mapped !== key) delete attributes[key];
        attributes[mapped] = value;
      }
    }

    if (current) {
      node.parent = current;
      current.children.push(node);
    } else if (!root) root = node;
    if (!selfClosing) {
      renameStack.push(outerRenames);
      current = node;
    } else {
      renames = outerRenames;
    }
    position = cursor;
  }
  if (current) throw new Error('The XML ends before every tag is closed.');
  if (!root) throw new Error('The XML has no content.');
  return fragmentNamespaces ? root : new XmlDocument(root, prolog);
}

// Builds a node from text without having to declare the usual namespaces:
//   fragment('<a:solidFill><a:schemeClr val="accent1"/></a:solidFill>')
export function fragment(source) {
  return parseXml(source.trim(), { fragmentNamespaces: true });
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------
function escapeText(text) {
  return text.replace(/[&<>\r]/g, character => (character === '&' ? '&amp;' : character === '<' ? '&lt;' : character === '>' ? '&gt;' : '&#13;'));
}
export function escapeAttribute(text) {
  return String(text).replace(/[&<>"\n\r\t]/g, character => {
    switch (character) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case '\n': return '&#10;';
      case '\r': return '&#13;';
      default: return '&#9;';
    }
  });
}

function writeNode(node, output) {
  if (node instanceof XmlElement) {
    output.push('<', node.name);
    const attributes = node.attributes;
    for (const key in attributes) output.push(' ', key, '="', escapeAttribute(attributes[key]), '"');
    if (!node.children.length) { output.push('/>'); return; }
    output.push('>');
    for (const child of node.children) writeNode(child, output);
    output.push('</', node.name, '>');
  } else if (node instanceof XmlText) output.push(escapeText(node.text));
  else output.push(node.raw);
}

// A node copied in from another part can use a prefix this part never declared.
// Known prefixes are added to the root; unknown ones must carry their own.
export function declareNamespaces(root) {
  const missing = new Set();
  const visit = (node, declared) => {
    let scope = declared;
    for (const key in node.attributes) {
      if (key.startsWith('xmlns:')) {
        if (scope === declared) scope = new Set(declared);
        scope.add(key.slice(6));
      }
    }
    const need = name => {
      const colon = name.indexOf(':');
      if (colon <= 0) return;
      const prefix = name.slice(0, colon);
      if (prefix !== 'xml' && prefix !== 'xmlns' && !scope.has(prefix)) missing.add(prefix);
    };
    need(node.name);
    for (const key in node.attributes) if (!key.startsWith('xmlns')) need(key);
    if (node.name === 'mc:Choice') {
      for (const prefix of node.get('Requires', '').split(/\s+/)) if (prefix) need(prefix + ':x');
    }
    for (const child of node.children) if (child.name) visit(child, scope);
  };
  visit(root, new Set());
  for (const prefix of missing) if (NAMESPACES[prefix]) root.attributes['xmlns:' + prefix] = NAMESPACES[prefix];
  return root;
}

export function serializeXml(documentOrRoot, { declaration = true } = {}) {
  const isDocument = documentOrRoot instanceof XmlDocument;
  const root = isDocument ? documentOrRoot.root : documentOrRoot;
  const output = [];
  if (declaration) output.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n');
  if (isDocument) for (const raw of documentOrRoot.prolog) output.push(raw);
  writeNode(root, output);
  return output.join('');
}

// Namespace declarations in force at a node, so a copy can carry the unusual
// ones with it to another part.
export function cloneWithNamespaces(node) {
  const copy = node.clone();
  const used = new Set();
  const collect = item => {
    const colon = item.name.indexOf(':');
    if (colon > 0) used.add(item.name.slice(0, colon));
    for (const key in item.attributes) {
      const at = key.indexOf(':');
      if (at > 0 && !key.startsWith('xmlns')) used.add(key.slice(0, at));
    }
    for (const child of item.children) if (child.name) collect(child);
  };
  collect(copy);
  for (const prefix of used) {
    if (NAMESPACES[prefix] || copy.has('xmlns:' + prefix)) continue;
    for (let ancestor = node; ancestor; ancestor = ancestor.parent) {
      if (ancestor.has('xmlns:' + prefix)) { copy.set('xmlns:' + prefix, ancestor.get('xmlns:' + prefix)); break; }
    }
  }
  return copy;
}
