// Polymath Slides: turns a PowerPoint 97 to 2003 file into a modern
// presentation: masters, layouts, slides, words, shapes, tables, pictures,
// embedded objects, links, notes and slide changes.

import { readPpt, readDrawing, readScheme, readMasterStyle, readFooters, readRemarks, numberingIn, T } from './ppt97-read.mjs';
import { presetOf, warpOf, isLine, startsHollow, adjustmentsOf, outlineXml } from './ppt97-shapes.mjs';
import { inflateByHand } from './zip.mjs';
import { element, fragment } from './xml.mjs';
import { REL, TYPE } from './opc.mjs';
import { emptyDeck, addSettings, themeXml, createNotes, NAMESPACES, TREE_HEAD } from './template.mjs';
import { ORDER } from './schema.mjs';
import { escapeHtml } from './units.mjs';
import { PATTERNS } from './paint.mjs';
import { linkNode } from './links.mjs';
import { TRANSITIONS, writeTransition } from './transition.mjs';
import { shapeId } from './deck.mjs';
import { addComment } from './comments.mjs';

const UNIT = 1587.5; // 576 steps to the inch
const emu = value => Math.round(value * UNIT);
const SCHEME = ['bg1', 'tx1', 'bg2', 'tx2', 'accent1', 'accent2', 'hlink', 'folHlink'];
const hex = rgb => rgb.map(value => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')).join('').toUpperCase();
const mix = (first, second, share) => first.map((value, index) => value + (second[index] - value) * share);
const luminance = rgb => (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000;
const solid = color => `<a:solidFill>${color}</a:solidFill>`;
const fixed = value => (value | 0) / 65536;

const TITLE = new Set([1, 3, 13, 15, 17]);
const SUBTITLE = new Set([4, 16]);
const FOOT = { 7: 'dt', 8: 'sldNum', 9: 'ftr', 10: 'hdr' };
const BODY_KINDS = new Set([1, 5, 7, 8]);
// What the old layouts are called today.
const LAYOUTS = { 0: ['title', 'Title Slide'], 1: ['obj', 'Title and Content'], 2: ['title', 'Title Slide'], 7: ['titleOnly', 'Title Only'], 8: ['twoObj', 'Two Content'], 9: ['objOverTx', 'Content over Text'], 10: ['objAndTwoObj', 'Content and Two Content'], 11: ['twoObjAndObj', 'Two Content and Content'], 13: ['twoObjOverTx', 'Two Content over Text'], 14: ['fourObj', 'Four Content'], 15: ['objOnly', 'Content'], 16: ['blank', 'Blank'], 17: ['vertTitleAndTx', 'Vertical Title and Text'], 18: ['vertTitleAndTxOverChart', 'Vertical Title and Text over Chart'] };

export async function convertPpt(bytes) { return new Converter(readPpt(bytes)).run(); }

class Converter {
  constructor(doc) {
    this.doc = doc;
    this.media = new Map();
    this.masters = new Map();
    this.titleMasters = new Map();
    this.slideParts = new Map();
    this.later = [];
    this.masterShapes = new Map();
  }
  run() {
    const { doc } = this;
    const other = this.fullLevels(doc.otherStyle, null);
    this.deck = emptyDeck({ size: { width: emu(doc.width), height: emu(doc.height) }, notes: { width: Math.max(emu(doc.notesWidth), 914400), height: Math.max(emu(doc.notesHeight), 914400) }, title: this.title() || 'Presentation', defaultStyle: other.map((level, index) => this.levelXml(index + 1, level)).join('') });
    this.other = other;
    if (doc.firstNumber !== 1) this.deck.presentation.set('firstSlideNum', doc.firstNumber);
    if (doc.skipTitle) this.deck.presentation.set('showSpecialPlsOnTitleSld', '0');
    this.numbered = this.outlineNumbers();
    this.nextId = 2147483648;
    const real = doc.masters.filter(item => item.record.type === T.mainMaster);
    for (const item of real) this.attempt(() => this.addMaster(item));
    if (!this.masters.size) this.addPlainMaster();
    for (const item of doc.masters) if (item.record.type === T.slide) this.attempt(() => this.addTitleMaster(item));
    doc.slides.forEach((item, index) => { this.attempt(() => this.addSlide(item, index)); });
    for (const action of this.later) this.attempt(action);
    addSettings(this.deck);
    this.deck.settle();
    return this.deck;
  }
  // One damaged shape must not cost the whole file.
  attempt(action) { try { return action(); } catch (error) { console.warn('Polymath Slides skipped something in the old file:', error.message); return null; } }
  title() {
    try {
      const data = this.doc.files.stream('\u0005SummaryInformation');
      if (!data) return '';
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const start = view.getUint32(44, true);
      for (let index = 0; index < view.getUint32(start + 4, true) && index < 40; index += 1) {
        if (view.getUint32(start + 8 + index * 8, true) !== 2) continue;
        const at = start + view.getUint32(start + 12 + index * 8, true);
        const wide = view.getUint32(at, true) === 31;
        const length = view.getUint32(at + 4, true);
        if (!wide && view.getUint32(at, true) !== 30) return '';
        return new TextDecoder(wide ? 'utf-16le' : 'windows-1252').decode(data.subarray(at + 8, at + 8 + length * (wide ? 2 : 1))).replace(/\0.*$/s, '').trim();
      }
    } catch (error) { /* the title is only a nicety */ }
    return '';
  }
  // Numbered lists in slide outlines are kept away from the words themselves.
  outlineNumbers() {
    const map = new Map();
    const tags = this.doc.root.kids.find(item => item.type === 0x07d0) || this.doc.root;
    const holder = tags.kid(T.progTags);
    for (const tag of holder ? holder.all(T.progBinary) : []) {
      const data = tag.kid(T.binaryData);
      for (const outline of data ? data.all(0x0fae) : []) {
        let key = null;
        for (const kid of outline.kids) { if (kid.type === 0x0faf) key = `${kid.u32(0)}:${kid.u32(4)}`; else if (kid.type === T.textStyle9 && key) { if (!map.has(key)) map.set(key, []); map.get(key).push(kid); key = null; } }
      }
    }
    return map;
  }

  // ---- colours ------------------------------------------------------------------------------
  wordColor(color) { if (!color) return ''; return color.rgb ? `<a:srgbClr val="${hex(color.rgb)}"/>` : `<a:schemeClr val="${SCHEME[color.index]}"/>`; }
  // A colour in a shape may point at the theme, or at another colour of the same shape.
  color(value, shape, alpha = 1, depth = 0) {
    const flags = value >>> 24;
    const clear = alpha < 0.999 ? `<a:alpha val="${Math.round(Math.max(0, alpha) * 100000)}"/>` : '';
    if (flags & 0x08) return `<a:schemeClr val="${SCHEME[value & 7]}">${clear}</a:schemeClr>`;
    if (flags & 0x10 && depth < 4) {
      const source = { 0xf0: 0x181, 0xf1: 0x1c0, 0xf2: 0x1c0, 0xf3: 0x201, 0xf5: 0x183, 0xf6: 0x1c2, 0xf7: 0x181 }[value & 255];
      if (!source) return `<a:srgbClr val="808080">${clear}</a:srgbClr>`;
      const base = this.color(this.prop(shape, source, source === 0x1c0 ? 0 : 0x00ffffff), shape, 1, depth + 1);
      const share = Math.round(((value >> 16) & 255) / 255 * 100000);
      const change = { 1: `<a:gamma/><a:shade val="${share}"/><a:invGamma/>`, 2: `<a:gamma/><a:tint val="${share}"/><a:invGamma/>` }[(value >> 8) & 15] || '';
      const turned = value & 0x2000 ? '<a:inv/>' : '';
      return base.replace(/\/>$/, '></>').replace(/<\/[^<]*>$/, end => `${change}${turned}${clear}${end === '</>' ? `</${/^<([\w:]+)/.exec(base)[1]}>` : end}`);
    }
    return `<a:srgbClr val="${hex([value & 255, (value >> 8) & 255, (value >> 16) & 255])}">${clear}</a:srgbClr>`;
  }
  // Where a shape looks for its settings: itself, then the master shape it follows.
  // (The drawing's own defaults are only for shapes drawn later.)
  sources(shape) {
    const list = [shape.props];
    let next = shape;
    while (next && next.hasMaster && list.length < 6) { next = this.masterShapes.get(next.props.get(0x301)); if (next) list.push(next.props); }
    return list;
  }
  prop(shape, id, start = 0) { for (const source of this.sources(shape)) if (source.has(id)) return source.get(id); return start; }
  // Yes-or-no settings share one number: the low half says what, the high half says whether it was said.
  flag(shape, id, bit, start) { for (const source of this.sources(shape)) { if (!source.has(id)) continue; const value = source.get(id); if (value & (bit << 16)) return Boolean(value & bit); } return start; }
  says(shape, id, bit) { return shape.props.has(id) && Boolean(shape.props.get(id) & (bit << 16)); }

  // ---- the look of words ------------------------------------------------------------------------
  fullLevels(own, base) {
    const levels = [];
    for (let index = 0; index < 5; index += 1) {
      const before = base ? base[index] : levels[index - 1] || { paragraph: { bullet: false, align: 0, lineSpacing: 100, before: 0, after: 0, left: 0, indent: 0 }, character: { size: 18, color: { index: 1 }, font: 0 } };
      const said = own[index] || { paragraph: {}, character: {} };
      levels.push({ paragraph: { ...before.paragraph, ...said.paragraph }, character: { ...before.character, ...said.character } });
    }
    return levels;
  }
  font(index) { const font = this.doc.fonts[index]; return (font && clean(font.name)) || null; }
  fontXml(tag, index) { const name = this.font(index); return name ? `<a:${tag} typeface="${escape(name)}"/>` : ''; }
  spacing(name, value) { return value === undefined ? '' : value >= 0 ? `<a:${name}><a:spcPct val="${Math.min(value, 13200) * 1000}"/></a:${name}>` : `<a:${name}><a:spcPts val="${Math.round(Math.min(-value * 12.5, 158400))}"/></a:${name}>`; }
  // `resolved` holds what the paragraph would look like without its own settings.
  paragraphParts(look, resolved = null, number = null, ruler = null) {
    const own = { ...look, ...(ruler || {}) };
    let attributes = '';
    if (own.left !== undefined || own.indent !== undefined) {
      const left = own.left !== undefined ? own.left : resolved ? resolved.left || 0 : 0;
      const indent = own.indent !== undefined ? own.indent : resolved ? resolved.indent || 0 : left;
      attributes += ` marL="${Math.max(0, Math.min(51206400, emu(left)))}" indent="${Math.max(-51206400, Math.min(51206400, emu(indent - left)))}"`;
    }
    if (own.align !== undefined) attributes += ` algn="${['l', 'ctr', 'r', 'just', 'dist', 'thaiDist', 'justLow'][own.align] || 'l'}"`;
    if (own.tab) attributes += ` defTabSz="${emu(own.tab)}"`;
    if (own.rightToLeft !== undefined) attributes += ` rtl="${own.rightToLeft ? 1 : 0}"`;
    if (own.fontAlign !== undefined) attributes += ` fontAlgn="${['base', 't', 'ctr', 'b'][own.fontAlign] || 'auto'}"`;
    let inside = this.spacing('lnSpc', own.lineSpacing) + this.spacing('spcBef', own.before) + this.spacing('spcAft', own.after);
    const seen = { ...(resolved || {}), ...own };
    const on = seen.bullet;
    if (on) {
      const changed = !resolved || !resolved.bullet;
      if (seen.bulletHasColor && seen.bulletColor && (changed || own.bulletColor || own.bulletHasColor)) inside += `<a:buClr>${this.wordColor(seen.bulletColor)}</a:buClr>`; else if (own.bulletHasColor === false) inside += '<a:buClrTx/>';
      if (seen.bulletHasSize && seen.bulletSize && (changed || own.bulletSize || own.bulletHasSize)) inside += seen.bulletSize > 0 ? `<a:buSzPct val="${Math.max(25, Math.min(400, seen.bulletSize)) * 1000}"/>` : `<a:buSzPts val="${Math.min(-seen.bulletSize, 4000) * 100}"/>`; else if (own.bulletHasSize === false) inside += '<a:buSzTx/>';
      const symbol = seen.bulletHasFont !== false && seen.bulletFont !== undefined ? this.font(seen.bulletFont) : null;
      if (symbol && !number && (changed || own.bulletFont !== undefined || own.bulletChar !== undefined)) inside += `<a:buFont typeface="${escape(symbol)}"/>`; else if (own.bulletHasFont === false && !number) inside += '<a:buFontTx/>';
      if (number) inside += `<a:buFontTx/><a:buAutoNum type="${number.scheme || 'arabicPeriod'}"${number.first > 1 ? ` startAt="${Math.min(number.first, 32767)}"` : ''}/>`;
      else if (changed || own.bulletChar !== undefined || own.bullet) { const code = seen.bulletChar || 0x2022; inside += `<a:buChar char="${escape(String.fromCharCode(code >= 0xf020 && code <= 0xf0ff ? code - 0xf000 : code < 32 ? 0x2022 : code))}"/>`; }
    } else if (own.bullet === false || !resolved) inside += '<a:buNone/>';
    if (own.tabs && own.tabs.length) inside += `<a:tabLst>${own.tabs.slice(0, 32).map(tab => `<a:tab pos="${emu(tab.at)}" algn="${['l', 'ctr', 'r', 'dec'][tab.kind] || 'l'}"/>`).join('')}</a:tabLst>`;
    return { attributes, inside };
  }
  characterParts(look, { fill = null, line = null } = {}) {
    let attributes = '';
    if (look.size) attributes += ` sz="${Math.max(100, Math.min(400000, look.size * 100))}"`;
    if (look.bold !== undefined) attributes += ` b="${look.bold ? 1 : 0}"`;
    if (look.italic !== undefined) attributes += ` i="${look.italic ? 1 : 0}"`;
    if (look.underline !== undefined) attributes += ` u="${look.underline ? 'sng' : 'none'}"`;
    if (look.position) attributes += ` baseline="${Math.max(-100, Math.min(100, look.position)) * 1000}"`;
    let inside = line || '';
    inside += fill || (look.color ? solid(this.wordColor(look.color)) : '');
    if (look.shadow) inside += '<a:effectLst><a:outerShdw blurRad="38100" dist="38100" dir="2700000" algn="tl"><a:srgbClr val="000000"><a:alpha val="43137"/></a:srgbClr></a:outerShdw></a:effectLst>';
    if (look.font !== undefined) inside += this.fontXml('latin', look.font);
    if (look.eastFont !== undefined) inside += this.fontXml('ea', look.eastFont);
    if (look.symbolFont !== undefined) inside += this.fontXml('sym', look.symbolFont);
    return { attributes, inside };
  }
  levelXml(number, level) {
    const paragraph = this.paragraphParts(level.paragraph);
    const character = this.characterParts(level.character);
    return `<a:lvl${number}pPr${paragraph.attributes}>${paragraph.inside}<a:defRPr${character.attributes} kern="1200">${character.inside}</a:defRPr></a:lvl${number}pPr>`;
  }
  // Today's files have nine levels; the last four follow the fifth.
  nineLevels(levels) { return Array.from({ length: 9 }, (_, index) => { const level = levels[Math.min(index, 4)]; const shift = Math.max(0, index - 4) * 288; return this.levelXml(index + 1, { ...level, paragraph: { ...level.paragraph, left: (level.paragraph.left || 0) + shift, indent: (level.paragraph.indent || 0) + shift } }); }).join(''); }
  fiveLevels(levels) { return levels.map((level, index) => this.levelXml(index + 1, level)).join(''); }

  // ---- words ----------------------------------------------------------------------------------------
  wordsXml(shape, block, { levels, part, footers = null, numbering = null, fill = null, line = null, size = null }) {
    if (!block || !block.text) return `<a:p><a:endParaRPr lang="en-GB"${size ? ` sz="${size}"` : ''}/></a:p>`;
    const { text } = block;
    const lookAt = (list, at) => { for (const item of list) if (at < item.to) return item; return list[list.length - 1] || null; };
    const cuts = new Set();
    for (const run of block.characters) cuts.add(run.from);
    for (const link of block.links) { cuts.add(link.from); cuts.add(link.to); }
    for (const field of block.fields) { cuts.add(field.at); cuts.add(field.at + 1); }
    const fields = new Map(block.fields.map(field => [field.at, field]));
    const parts = [];
    let start = 0;
    while (start <= text.length) {
      let end = text.indexOf('\r', start);
      if (end < 0) end = text.length;
      if (start === text.length && start > 0 && text[start - 1] === '\r' && end === text.length && parts.length && !block.keepLast && start !== 0 && text.endsWith('\r') && parts.length >= block.paragraphs.length) break;
      const said = lookAt(block.paragraphs, start) || { level: 0, look: {} };
      const level = levels[said.level] || levels[0];
      const first = lookAt(block.characters, start);
      const own = numbering && first && first.look.extra !== undefined ? numbering[first.look.extra] : null;
      const number = own && own.on && own.scheme ? own : null;
      const ruler = block.ruler ? { ...(block.ruler.levels[said.level] || {}), ...(block.ruler.tabs ? { tabs: block.ruler.tabs } : {}), ...(block.ruler.tab ? { tab: block.ruler.tab } : {}) } : null;
      const paragraph = this.paragraphParts(said.look, level.paragraph, number, ruler);
      let runs = '';
      let at = start;
      while (at < end) {
        let to = at + 1;
        while (to < end && !cuts.has(to)) to += 1;
        const run = lookAt(block.characters, at);
        const look = run ? run.look : {};
        const { attributes, inside } = this.characterParts(look, { fill, line });
        const link = block.links.find(item => at >= item.from && at < item.to);
        const mark = link ? this.linkXml(part, link.action) : '';
        const properties = `<a:rPr lang="en-GB"${attributes}${size && !look.size ? ` sz="${size}"` : ''} dirty="0">${inside}${mark}</a:rPr>`;
        const field = fields.get(at);
        const words = text.slice(at, to);
        if (field) runs += this.fieldXml(field, properties, footers); else for (const piece of words.split(/(\v)/)) { if (piece === '\v') runs += `<a:br>${properties}</a:br>`; else if (piece) runs += `<a:r>${properties}<a:t>${escape(clean(piece))}</a:t></a:r>`; }
        at = to;
      }
      const last = lookAt(block.characters, end);
      const tail = last ? this.characterParts(last.look, { fill, line }) : { attributes: '', inside: '' };
      parts.push(`<a:p><a:pPr${said.level ? ` lvl="${said.level}"` : ''}${paragraph.attributes}>${paragraph.inside}</a:pPr>${runs}<a:endParaRPr lang="en-GB"${tail.attributes}${size && !/ sz=/.test(tail.attributes) ? ` sz="${size}"` : ''} dirty="0">${tail.inside}</a:endParaRPr></a:p>`);
      if (end >= text.length) break;
      start = end + 1;
    }
    return parts.join('');
  }
  fieldXml(field, properties, footers) {
    if (field.kind === 'number') return `<a:fld id="${guid()}" type="slidenum">${properties}<a:t>‹#›</a:t></a:fld>`;
    if (field.kind === 'time') return `<a:fld id="${guid()}" type="datetime${Math.min(field.format + 1, 13)}">${properties}<a:t>${escape(new Date().toLocaleDateString('en-GB'))}</a:t></a:fld>`;
    if (field.kind === 'date' && footers && footers.today) return `<a:fld id="${guid()}" type="datetime${Math.min(footers.format + 1, 13)}">${properties}<a:t>${escape(new Date().toLocaleDateString('en-GB'))}</a:t></a:fld>`;
    const words = footers ? { date: footers.dateText, footer: footers.footerText, header: footers.headerText }[field.kind] : '';
    return words ? `<a:r>${properties}<a:t>${escape(clean(words))}</a:t></a:r>` : '';
  }
  linkOf(action) {
    if (action.kind === 7 || (action.action === 4 && action.link && this.doc.links.get(action.link))) {
      const link = this.doc.links.get(action.link);
      if (!link) return null;
      const slide = /^(\d+),/.exec(link.place);
      if (slide && !link.target) return { kind: 'slide', id: Number(slide[1]) };
      if (link.target) return { kind: 'web', address: link.place && !slide ? `${link.target}#${link.place}` : link.target };
      return slide ? { kind: 'slide', id: Number(slide[1]) } : null;
    }
    if (action.action === 3 || action.kind < 4) { const to = [null, 'next', 'previous', 'first', 'last', 'back', 'end'][action.action === 3 ? action.jump : action.kind + 1]; return to ? { kind: 'jump', to } : null; }
    return null;
  }
  // Links to slides wait until every slide exists.
  linkXml(part, action) {
    const link = this.linkOf(action);
    if (!link) return '';
    if (link.kind === 'slide') { const mark = `polymath-slide-${link.id}`; this.waiting = this.waiting || new Set(); if (!this.waiting.has(part)) { this.waiting.add(part); this.later.push(() => this.joinSlideLinks(part)); } return `<a:hlinkClick r:id="${mark}" action="ppaction://hlinksldjump"/>`; }
    const node = linkNode(part, link);
    if (!node) return '';
    return `<a:hlinkClick r:id="${escape(node.get('r:id', ''))}"${node.get('action') ? ` action="${escape(node.get('action'))}"` : ''}/>`;
  }
  joinSlideLinks(part) {
    for (const node of [...part.root.descendants('a:hlinkClick')]) {
      const found = /^polymath-slide-(\d+)$/.exec(node.get('r:id', ''));
      if (!found) continue;
      const target = this.slideParts.get(Number(found[1]));
      if (target) node.set('r:id', part.relate(target, REL.slide)); else node.detach();
    }
  }

  // ---- fills, lines, shadows ------------------------------------------------------------------------------
  picture(index) {
    if (this.media.has(index)) return this.media.get(index);
    const blip = this.doc.pictures[index - 1];
    const part = blip && blip.bytes.length ? this.deck.package.addMedia(blip.bytes, blip.extension) : null;
    this.media.set(index, part);
    return part;
  }
  embed(part, index) { const media = this.picture(index); return media ? part.relate(media, REL.image) : null; }
  fillXml(shape, part) {
    const kind = this.prop(shape, 0x180);
    const alpha = fixed(this.prop(shape, 0x182, 65536));
    const front = this.color(this.prop(shape, 0x181, 0x00ffffff), shape, alpha);
    const back = this.color(this.prop(shape, 0x183, 0x00ffffff), shape, fixed(this.prop(shape, 0x184, 65536)));
    if (kind === 1) {
      const blip = this.doc.pictures[this.prop(shape, 0x186) - 1];
      const name = blip && blip.bits ? patternName(blip.bits) : null;
      return name ? `<a:pattFill prst="${name}"><a:fgClr>${front}</a:fgClr><a:bgClr>${back}</a:bgClr></a:pattFill>` : solid(front);
    }
    if (kind === 2 || kind === 3) {
      const id = this.embed(part, this.prop(shape, 0x186));
      if (!id) return solid(front);
      return `<a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="${id}">${alpha < 0.999 ? `<a:alphaModFix amt="${Math.round(alpha * 100000)}"/>` : ''}</a:blip><a:srcRect/>${kind === 2 ? '<a:tile tx="0" ty="0" sx="100000" sy="100000" flip="none" algn="tl"/>' : '<a:stretch><a:fillRect/></a:stretch>'}</a:blipFill>`;
    }
    if (kind >= 4 && kind <= 8) {
      const focus = this.prop(shape, 0x18c) | 0;
      const angle = fixed(this.prop(shape, 0x18b));
      let stops = [];
      const list = shape.data.get(0x197);
      if (list && list.length >= 14) {
        const view = new DataView(list.buffer, list.byteOffset, list.byteLength);
        for (let index = 0; index < view.getUint16(0, true) && 6 + index * 8 + 8 <= list.length; index += 1) stops.push([Math.max(0, Math.min(1, view.getInt32(6 + index * 8 + 4, true) / 65536)), this.color(view.getUint32(6 + index * 8, true), shape, alpha)]);
      }
      const centred = kind === 5 || kind === 6;
      if (stops.length < 2) stops = [[0, front], [1, back]];
      const size = Math.abs(focus) / 100;
      const flip = list2 => list2.map(([at, color]) => [1 - at, color]).reverse();
      if (centred) { const inner = focus < 0 ? flip(stops) : stops; stops = size > 0.5 ? inner : flip(inner); } else { const inner = focus < 0 ? flip(stops) : stops; stops = size === 1 ? inner : size === 0 ? flip(inner) : [...inner.map(([at, color]) => [at * size, color]), ...flip(inner).map(([at, color]) => [size + at * (1 - size), color])]; }
      const body = stops.sort((a, b) => a[0] - b[0]).map(([at, color]) => `<a:gs pos="${Math.round(at * 100000)}">${color}</a:gs>`).join('');
      if (centred) { const box = kind === 6 ? [0.5, 0.5, 0.5, 0.5] : [0x18d, 0x18e, 0x18f, 0x190].map(id => fixed(this.prop(shape, id))); const share = value => Math.round(Math.max(0, Math.min(1, value)) * 100000); return `<a:gradFill rotWithShape="1"><a:gsLst>${body}</a:gsLst><a:path path="${kind === 6 ? 'shape' : 'rect'}"><a:fillToRect l="${share(box[0])}" t="${share(box[1])}" r="${share(1 - box[2])}" b="${share(1 - box[3])}"/></a:path></a:gradFill>`; }
      return `<a:gradFill rotWithShape="1"><a:gsLst>${body}</a:gsLst><a:lin ang="${(((90 + angle) % 360) + 360) % 360 * 60000 | 0}" scaled="1"/></a:gradFill>`;
    }
    return solid(front);
  }
  // Pictures and text boxes say so when they are filled or outlined.
  isFilled(shape) { const hollow = startsHollow(shape.kind); return hollow && !this.saysAnywhere(shape, 0x1bf, 0x10) ? false : this.flag(shape, 0x1bf, 0x10, true); }
  isLined(shape) { return [75, 201, 202].includes(shape.kind) && !this.saysAnywhere(shape, 0x1ff, 0x08) ? false : this.flag(shape, 0x1ff, 0x08, true); }
  saysAnywhere(shape, id, bit) { return this.sources(shape).some(source => source.has(id) && source.get(id) & (bit << 16)); }
  lineXml(shape, onlyOwn = false) {
    if (onlyOwn && !this.says(shape, 0x1ff, 0x08) && ![0x1c0, 0x1cb, 0x1ce].some(id => shape.props.has(id))) return '';
    if (!this.isLined(shape)) return '<a:ln><a:noFill/></a:ln>';
    const width = Math.max(0, Math.min(20116800, this.prop(shape, 0x1cb, 9525)));
    const compound = [null, 'dbl', 'thickThin', 'thinThick', 'tri'][this.prop(shape, 0x1cd)] || 'sng';
    const dash = ['solid', 'sysDash', 'sysDot', 'sysDashDot', 'sysDashDotDot', 'sysDot', 'dash', 'lgDash', 'dashDot', 'lgDashDot', 'lgDashDotDot'][this.prop(shape, 0x1ce)] || 'solid';
    const join = ['<a:bevel/>', '<a:miter lim="800000"/>', '<a:round/>'][this.prop(shape, 0x1d6, 2)] || '<a:round/>';
    const cap = ['rnd', 'sq', 'flat'][this.prop(shape, 0x1d7, 2)] || 'flat';
    const end = (name, kind, wide, long) => { const type = [null, 'triangle', 'stealth', 'diamond', 'oval', 'arrow'][this.prop(shape, kind)]; const size = id => ['sm', 'med', 'lg'][this.prop(shape, id, 1)] || 'med'; return type ? `<a:${name} type="${type}" w="${size(wide)}" len="${size(long)}"/>` : ''; };
    return `<a:ln w="${width}" cap="${cap}" cmpd="${compound}">${solid(this.color(this.prop(shape, 0x1c0, 0), shape, fixed(this.prop(shape, 0x1c1, 65536))))}<a:prstDash val="${dash}"/>${join}${end('headEnd', 0x1d0, 0x1d2, 0x1d3)}${end('tailEnd', 0x1d1, 0x1d4, 0x1d5)}</a:ln>`;
  }
  shadowXml(shape) {
    if (!this.flag(shape, 0x23f, 0x02, false)) return '';
    const x = this.prop(shape, 0x205, 25400) | 0;
    const y = this.prop(shape, 0x206, 25400) | 0;
    const angle = ((Math.round(Math.atan2(y, x) * 180 / Math.PI * 60000) % 21600000) + 21600000) % 21600000;
    return `<a:effectLst><a:outerShdw blurRad="${Math.max(0, this.prop(shape, 0x21c, 0) | 0)}" dist="${Math.round(Math.hypot(x, y))}" dir="${angle}" algn="ctr" rotWithShape="0">${this.color(this.prop(shape, 0x201, 0x00808080), shape, fixed(this.prop(shape, 0x204, 65536)))}</a:outerShdw></a:effectLst>`;
  }

  // ---- shapes --------------------------------------------------------------------------------------------------
  frame(shape) {
    const { left, top, right, bottom } = shape.box || { left: 0, top: 0, right: 0, bottom: 0 };
    let x = Math.min(left, right);
    let y = Math.min(top, bottom);
    let width = Math.abs(right - left);
    let height = Math.abs(bottom - top);
    // A flipped shape is turned first and flipped after, so its turn runs the other way.
    const turn = fixed(shape.props.has(4) ? shape.props.get(4) : 0) * (Boolean(shape.flipH) !== Boolean(shape.flipV) ? -1 : 1);
    const angle = ((turn % 360) + 360) % 360;
    // A shape turned on its side is stored by the box it had before the turn, upright.
    if ((angle > 45 && angle <= 135) || (angle > 225 && angle <= 315)) { x += (width - height) / 2; y += (height - width) / 2; [width, height] = [height, width]; }
    return { x: emu(x), y: emu(y), width: emu(width), height: emu(height), angle: Math.round(angle * 60000) % 21600000 };
  }
  transformXml(tag, frame, { flipH, flipV }, inner = '') { return `<${tag}${frame.angle ? ` rot="${frame.angle}"` : ''}${flipH ? ' flipH="1"' : ''}${flipV ? ' flipV="1"' : ''}><a:off x="${frame.x}" y="${frame.y}"/><a:ext cx="${frame.width}" cy="${frame.height}"/>${inner}</${tag}>`; }
  text(shape, id) { const data = shape.data.get(id); return data ? clean(new TextDecoder('utf-16le').decode(data).replace(/\0.*$/s, '')) : ''; }
  headXml(shape, context, tag, name, own = '', placeholder = '') {
    const id = context.nextId;
    context.nextId += 1;
    if (shape.id) context.ids.set(shape.id, id);
    const alt = this.text(shape, 0x381);
    const hidden = this.flag(shape, 0x3bf, 0x02, false);
    const link = shape.action ? this.linkXml(context.part, shape.action) : '';
    return `<p:nv${tag}Pr><p:cNvPr id="${id}" name="${escape(this.text(shape, 0x380) || `${name} ${id - 1}`)}"${alt ? ` descr="${escape(alt)}"` : ''}${hidden ? ' hidden="1"' : ''}>${link}</p:cNvPr>${own}<p:nvPr>${placeholder}</p:nvPr></p:nv${tag}Pr>`;
  }
  shapeXml(shape, context) {
    if (shape.isGroup) return this.isTable(shape) ? this.tableXml(shape, context) || this.groupXml(shape, context) : this.groupXml(shape, context);
    const { part } = context;
    const placeholder = context.placeholderFor(shape);
    if (placeholder === false) return '';
    const media = shape.props.get(0x104);
    if (shape.object && this.doc.objects.has(shape.object)) { const made = this.objectXml(shape, context, placeholder); if (made) return made; }
    if (media && (shape.kind === 75 || shape.kind === 201 || shape.kind === 0 || shape.isObject)) { const made = this.pictureXml(shape, context, placeholder); if (made) return made; }
    const frame = this.frame(shape);
    const block = context.blockOf(shape);
    const kind = block ? block.kind : 4;
    if (shape.isConnector || (isLine(shape.kind) && !(block && block.text))) return this.connectorXml(shape, context, frame);
    const warp = warpOf(shape.kind);
    let { flipV } = shape;
    let turned = 0;
    let geometry = shape.data.has(0x145) && (shape.kind === 0 || shape.kind === 100) ? outlineXml(shape, UNIT) : '';
    if (!geometry) {
      const preset = warp ? 'rect' : presetOf(shape.kind) || 'rect';
      const given = Array.from({ length: 10 }, (_, index) => shape.props.get(0x147 + index));
      const handles = warp || placeholder ? null : adjustmentsOf(shape.kind, given, frame.width, frame.height);
      // The old trapezoid stands on its short side.
      if (shape.kind === 8 || shape.kind === 119) { if (shape.kind === 8) { flipV = !flipV; turned = 10800000; } }
      if (!placeholder || shape.kind !== 1) geometry = `<a:prstGeom prst="${preset}"><a:avLst>${handles ? Object.entries(handles).filter(([, value]) => Number.isFinite(value)).map(([name, value]) => `<a:gd name="${name}" fmla="val ${value}"/>`).join('') : ''}</a:avLst></a:prstGeom>`;
    }
    const inherits = Boolean(placeholder);
    const background = this.prop(shape, 0x180) === 9 && this.isFilled(shape);
    const fill = background ? '' : inherits && !this.says(shape, 0x1bf, 0x10) && !shape.props.has(0x180) && !shape.props.has(0x181) ? '' : this.isFilled(shape) ? this.fillXml(shape, part) : '<a:noFill/>';
    const look = warp ? '<a:noFill/><a:ln><a:noFill/></a:ln>' : `${fill}${this.lineXml(shape, inherits)}${this.shadowXml(shape)}`;
    const own = `<p:cNvSpPr${shape.kind === 202 ? ' txBox="1"' : ''}>${placeholder ? '<a:spLocks noGrp="1"/>' : ''}</p:cNvSpPr>`;
    const name = placeholder ? { title: 'Title', ctrTitle: 'Title', subTitle: 'Subtitle', dt: 'Date Placeholder', ftr: 'Footer Placeholder', sldNum: 'Slide Number Placeholder', hdr: 'Header Placeholder' }[/type="(\w+)"/.exec(placeholder)?.[1]] || 'Content Placeholder' : shape.kind === 202 ? 'TextBox' : shape.kind === 3 ? 'Oval' : shape.kind === 0 ? 'Freeform' : shape.kind === 1 ? 'Rectangle' : 'Shape';
    const levels = context.levelsFor(kind);
    let words = '';
    let list = '';
    let body = this.bodyXml(shape, inherits, turned);
    if (warp) {
      const letters = this.text(shape, 0xc0) || ' ';
      const flags = this.prop(shape, 0xff, 0);
      const size = Math.max(800, Math.min(400000, Math.round(frame.height / 12700 / Math.max(1, letters.split(/\r?\n|\r/).length) * 78) * 1));
      const font = this.text(shape, 0xc5);
      const properties = `<a:rPr lang="en-GB" sz="${size}"${flags & 0x20 ? ' b="1"' : ''}${flags & 0x10 ? ' i="1"' : ''}>${this.isLined(shape) ? this.lineXml(shape) : ''}${this.isFilled(shape) ? this.fillXml(shape, part) : ''}${this.shadowXml(shape)}${font ? `<a:latin typeface="${escape(font)}"/>` : ''}</a:rPr>`;
      words = letters.split(/\r?\n|\r/).map(line => `<a:p><a:pPr algn="ctr"/><a:r>${properties}<a:t>${escape(line)}</a:t></a:r></a:p>`).join('');
      body = `<a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:prstTxWarp prst="${warp}"><a:avLst/></a:prstTxWarp></a:bodyPr>`;
    } else {
      // Words that follow a title or body style without sitting in its place carry the style along.
      if (!placeholder && kind !== 4 && block && block.text) list = this.fiveLevels(levels);
      if (context.keepsLook && /type="(dt|ftr|sldNum)"/.test(placeholder || '') && block) {
        const first = levels[0];
        const said = block.paragraphs[0] || { look: {} };
        const run = block.characters[0] || { look: {} };
        list = this.levelXml(1, { paragraph: { ...first.paragraph, ...said.look }, character: { ...first.character, ...run.look } });
      }
      words = this.wordsXml(shape, block, { levels, part, footers: context.footers, numbering: context.numberingOf(shape, block) });
    }
    return `<p:sp${background ? ' useBgFill="1"' : ''}>${this.headXml(shape, context, 'Sp', name, own, placeholder || '')}<p:spPr>${this.transformXml('a:xfrm', frame, { flipH: shape.flipH, flipV })}${geometry}${look}</p:spPr><p:txBody>${body}<a:lstStyle>${list}</a:lstStyle>${words}</p:txBody></p:sp>`;
  }
  bodyXml(shape, inherits, turned = 0) {
    let attributes = '';
    const has = id => shape.props.has(id);
    [[0x81, 'lIns', 91440], [0x82, 'tIns', 45720], [0x83, 'rIns', 91440], [0x84, 'bIns', 45720]].forEach(([id, name, start]) => { if (has(id)) attributes += ` ${name}="${Math.max(-2147483648, Math.min(2147483647, this.prop(shape, id, start) | 0))}"`; });
    if (has(0x85) || !inherits) attributes += ` wrap="${this.prop(shape, 0x85) === 2 ? 'none' : 'square'}"`;
    if (has(0x87) || !inherits) { const anchor = this.prop(shape, 0x87); attributes += ` anchor="${['t', 'ctr', 'b', 't', 'ctr', 'b', 't', 'b', 't', 'b'][anchor] || 't'}"`; if ([3, 4, 5, 8, 9].includes(anchor)) attributes += ' anchorCtr="1"'; }
    const flow = this.prop(shape, 0x88);
    const facing = this.prop(shape, 0x89);
    if (flow || facing) attributes += ` vert="${flow === 1 ? 'eaVert' : flow === 2 || facing === 3 ? 'vert270' : flow === 3 || facing === 1 ? 'vert' : 'horz'}"`;
    if (turned) attributes += ` rot="${turned}"`;
    const fits = this.flag(shape, 0xbf, 0x02, false);
    return `<a:bodyPr${attributes}>${fits ? '<a:spAutoFit/>' : shape.placeholder && shape.placeholder.type === 2 ? '<a:normAutofit/>' : ''}</a:bodyPr>`;
  }
  groupXml(shape, context) {
    const inner = shape.inner || shape.box || { left: 0, top: 0, right: 1, bottom: 1 };
    const kids = shape.children.map(kid => this.attempt(() => this.shapeXml(kid, context)) || '').join('');
    if (!kids) return '';
    const frame = this.frame({ ...shape, box: shape.box || inner });
    return `<p:grpSp>${this.headXml(shape, context, 'GrpSp', 'Group', '<p:cNvGrpSpPr/>')}<p:grpSpPr>${this.transformXml('a:xfrm', frame, shape, `<a:chOff x="${emu(inner.left)}" y="${emu(inner.top)}"/><a:chExt cx="${emu(Math.max(1, inner.right - inner.left))}" cy="${emu(Math.max(1, inner.bottom - inner.top))}"/>`)}</p:grpSpPr>${kids}</p:grpSp>`;
  }
  connectorXml(shape, context, frame) {
    const given = Array.from({ length: 10 }, (_, index) => shape.props.get(0x147 + index));
    const handles = adjustmentsOf(shape.kind, given, frame.width, frame.height);
    const head = this.headXml(shape, context, 'CxnSp', 'Line', '<p:cNvCxnSpPr/>');
    return `<p:cxnSp>${head}<p:spPr>${this.transformXml('a:xfrm', frame, shape)}<a:prstGeom prst="${presetOf(shape.kind) || 'line'}"><a:avLst>${handles ? Object.entries(handles).map(([name, value]) => `<a:gd name="${name}" fmla="val ${value}"/>`).join('') : ''}</a:avLst></a:prstGeom><a:noFill/>${this.lineXml(shape)}${this.shadowXml(shape)}</p:spPr></p:cxnSp>`;
  }
  pictureLook(shape, id) {
    const crop = [0x102, 0x100, 0x103, 0x101].map(prop => Math.round(fixed(this.prop(shape, prop)) * 100000));
    const dark = fixed(this.prop(shape, 0x108, 65536));
    const contrast = Math.round((dark <= 1 ? dark - 1 : 1 - 1 / dark) * 100000);
    const bright = Math.round((this.prop(shape, 0x109) | 0) / 32768 * 100000);
    let changes = '';
    if (shape.props.has(0x107) && shape.props.get(0x107) !== 0xffffffff) { const color = this.color(shape.props.get(0x107), shape); changes += `<a:clrChange><a:clrFrom>${color}</a:clrFrom><a:clrTo>${color.replace(/><\/a:(\w+)>$/, '><a:alpha val="0"/></a:$1>')}</a:clrTo></a:clrChange>`; }
    if (this.flag(shape, 0x13f, 0x02, false)) changes += '<a:biLevel thresh="50000"/>'; else if (this.flag(shape, 0x13f, 0x04, false)) changes += '<a:grayscl/>';
    if (bright || contrast) changes += `<a:lum${bright ? ` bright="${Math.max(-100000, Math.min(100000, bright))}"` : ''}${contrast ? ` contrast="${Math.max(-100000, Math.min(100000, contrast))}"` : ''}/>`;
    return `<p:blipFill><a:blip r:embed="${id}">${changes}</a:blip><a:srcRect${['l', 't', 'r', 'b'].map((side, index) => (crop[index] ? ` ${side}="${crop[index]}"` : '')).join('')}/><a:stretch><a:fillRect/></a:stretch></p:blipFill>`;
  }
  pictureXml(shape, context, placeholder = '') {
    const id = this.embed(context.part, shape.props.get(0x104));
    if (!id) return null;
    const frame = this.frame(shape);
    const fill = this.says(shape, 0x1bf, 0x10) && this.isFilled(shape) ? this.fillXml(shape, context.part) : '<a:noFill/>';
    return `<p:pic>${this.headXml(shape, context, 'Pic', 'Picture', '<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>', /type="(pic|title|ctrTitle|dt|ftr|sldNum)"/.test(placeholder || '') ? '' : placeholder || '')}${this.pictureLook(shape, id)}<p:spPr>${this.transformXml('a:xfrm', frame, shape)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill}${this.lineXml(shape)}${this.shadowXml(shape)}</p:spPr></p:pic>`;
  }
  // Something from another program, such as an Excel sheet: its picture, with the original kept inside.
  objectXml(shape, context, placeholder) {
    const object = this.doc.objects.get(shape.object);
    const record = object.linked ? null : this.doc.at(object.storage);
    if (!record || record.type !== T.oleStorage) return null;
    const bytes = record.instance === 1 ? inflateByHand(record.bytes(6), record.u32(0)) : record.bytes().slice();
    if (bytes.length < 512 || !shape.props.get(0x104)) return null;
    const { package: pack } = this.deck;
    const media = this.embed(context.part, shape.props.get(0x104));
    if (!media) return null;
    const part = pack.addBytes(pack.nextName('/ppt/embeddings/oleObject', '.bin'), TYPE.oleObject, bytes);
    const frame = this.frame(shape);
    const id = context.part.relate(part, REL.oleObject);
    const head = this.headXml(shape, context, 'GraphicFrame', 'Object', '<p:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></p:cNvGraphicFramePr>', placeholder && /type="/.test(placeholder) ? '' : placeholder || '');
    const inner = context.nextId;
    context.nextId += 1;
    return `<p:graphicFrame>${head}${this.transformXml('p:xfrm', { ...frame, angle: 0 }, {})}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole"><p:oleObj name="${escape(object.clipboard || object.menuName || 'Object')}"${object.icon ? ' showAsIcon="1"' : ''} r:id="${id}" imgW="${frame.width}" imgH="${frame.height}" progId="${escape(object.program || 'Package')}"><p:embed/><p:pic><p:nvPicPr><p:cNvPr id="${inner}" name="Object picture"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>${this.pictureLook(shape, media)}<p:spPr>${this.transformXml('a:xfrm', frame, {})}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${this.says(shape, 0x1bf, 0x10) && this.isFilled(shape) ? this.fillXml(shape, context.part) : '<a:noFill/>'}</p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>`;
  }

  // ---- tables: in the old format, a group of boxes and lines -------------------------------------------------------
  isTable(shape) { return Boolean(shape.props.has(0x39f) && shape.props.get(0x39f) & 1) && shape.children.length > 1; }
  tableXml(shape, context) {
    const cells = shape.children.filter(kid => !kid.isGroup && kid.box && !isLine(kid.kind) && Math.abs(kid.box.right - kid.box.left) > 0);
    const lines = shape.children.filter(kid => !kid.isGroup && kid.box && isLine(kid.kind));
    if (!cells.length) return null;
    const edges = (first, second) => { const all = [...new Set(cells.flatMap(cell => [cell.box[first], cell.box[second]]))].sort((a, b) => a - b); return all.filter((value, index) => !index || value - all[index - 1] > 2); };
    const across = edges('left', 'right');
    const down = edges('top', 'bottom');
    const near = (list, value) => list.reduce((best, item, index) => (Math.abs(item - value) < Math.abs(list[best] - value) ? index : best), 0);
    const columns = across.length - 1;
    const rows = down.length - 1;
    if (columns < 1 || rows < 1 || columns > 100 || rows > 400) return null;
    const grid = Array.from({ length: rows }, () => Array(columns).fill(null));
    for (const cell of cells) { const place = { left: near(across, cell.box.left), right: near(across, cell.box.right), top: near(down, cell.box.top), bottom: near(down, cell.box.bottom), cell }; for (let row = place.top; row < place.bottom; row += 1) for (let column = place.left; column < place.right; column += 1) grid[row][column] = place; }
    const upright = Array.from({ length: rows }, () => Array(columns + 1).fill(null));
    const level = Array.from({ length: rows + 1 }, () => Array(columns).fill(null));
    for (const line of lines) {
      const { left, right, top, bottom } = line.box;
      if (Math.abs(right - left) < Math.abs(bottom - top)) { const column = near(across, left); for (let row = near(down, Math.min(top, bottom)); row < near(down, Math.max(top, bottom)); row += 1) upright[row][column] = line; } else { const row = near(down, top); for (let column = near(across, Math.min(left, right)); column < near(across, Math.max(left, right)); column += 1) level[row][column] = line; }
    }
    const borderXml = (name, line) => (line && this.isLined(line) ? this.lineXml(line).replace(/^<a:ln /, `<a:${name} `).replace(/<\/a:ln>$/, `</a:${name}>`) : `<a:${name}><a:noFill/></a:${name}>`);
    const inner = shape.inner || shape.box;
    const frame = this.frame(shape);
    const scale = [frame.width / Math.max(1, emu(inner.right - inner.left)), frame.height / Math.max(1, emu(inner.bottom - inner.top))];
    const { part } = context;
    const body = grid.map((row, r) => `<a:tr h="${Math.round(emu(down[r + 1] - down[r]) * scale[1])}">${row.map((place, c) => {
      if (!place) return '<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-GB"/></a:p></a:txBody><a:tcPr/></a:tc>';
      const { cell } = place;
      const first = place.left === c && place.top === r;
      const span = place.right - place.left;
      const tall = place.bottom - place.top;
      const attributes = `${place.left === c && span > 1 ? ` gridSpan="${span}"` : ''}${place.top === r && tall > 1 ? ` rowSpan="${tall}"` : ''}${place.left !== c ? ' hMerge="1"' : ''}${place.top !== r ? ' vMerge="1"' : ''}`;
      if (cell.id) context.ids.set(cell.id, null);
      const block = first ? context.blockOf(cell) : null;
      const levels = context.levelsFor(block ? block.kind : 4);
      const anchor = ['t', 'ctr', 'b', 't', 'ctr', 'b'][this.prop(cell, 0x87)] || 't';
      const margin = [[0x81, 'marL', 91440], [0x83, 'marR', 91440], [0x82, 'marT', 45720], [0x84, 'marB', 45720]].map(([id, name, start]) => { const value = this.prop(cell, id, start) | 0; return value === start ? '' : ` ${name}="${Math.max(0, value)}"`; }).join('');
      const fill = this.isFilled(cell) ? this.fillXml(cell, part) : '<a:noFill/>';
      return `<a:tc${attributes}><a:txBody><a:bodyPr/><a:lstStyle/>${this.wordsXml(cell, block, { levels, part, footers: context.footers, numbering: context.numberingOf(cell, block) })}</a:txBody><a:tcPr${margin} anchor="${anchor}">${borderXml('lnL', upright[r][c])}${borderXml('lnR', upright[r][c + 1])}${borderXml('lnT', level[r][c])}${borderXml('lnB', level[r + 1][c])}${fill}</a:tcPr></a:tc>`;
    }).join('')}</a:tr>`).join('');
    const head = this.headXml(shape, context, 'GraphicFrame', 'Table', '<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr>');
    return `<p:graphicFrame>${head}${this.transformXml('p:xfrm', { ...frame, angle: 0 }, {})}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid>${across.slice(1).map((edge, index) => `<a:gridCol w="${Math.round(emu(edge - across[index]) * scale[0])}"/>`).join('')}</a:tblGrid>${body}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
  }

  // ---- filling a slide, layout or master ---------------------------------------------------------------------------------
  context(part, style, { texts = [], slideId = 0, footers = null, placeholderFor = () => '' }) {
    const counts = new Map();
    const context = {
      part, footers, placeholderFor, nextId: 2, ids: new Map(),
      levelsFor: kind => style.levels[kind] || this.other,
      blockOf: shape => (shape.outline !== null && texts[shape.outline] ? texts[shape.outline] : shape.texts[0] || null),
      numberingOf: (shape, block) => {
        if (shape.numbering) return shape.numbering;
        if (!block || shape.outline === null || !this.numbered.size) return null;
        const key = `${slideId}:${block.kind}`;
        const list = this.numbered.get(key);
        if (!list) return null;
        const index = counts.get(key) || 0;
        counts.set(key, index + 1);
        return list[index] ? numberingIn({ kid: () => ({ all: () => [{ kid: type => (type === T.cstring ? { wide: () => '___PPT9' } : { kid: () => list[index] }) }] }) }) : null;
      },
    };
    return context;
  }
  drawInto(part, drawing, context) {
    const tree = part.root.child('p:cSld').child('p:spTree');
    for (const shape of drawing.shapes) {
      const made = this.attempt(() => this.shapeXml(shape, context));
      if (made) tree.append(fragment(made));
    }
    // Lines that were glued to shapes stay glued.
    for (const join of drawing.joins) {
      const line = context.ids.get(join.line);
      const node = line ? [...tree.descendants('p:cxnSp')].find(item => shapeId(item) === line) : null;
      if (!node) continue;
      const holder = node.child('p:nvCxnSpPr').child('p:cNvCxnSpPr');
      for (const [name, target, site] of [['a:stCxn', join.from, join.fromSite], ['a:endCxn', join.to, join.toSite]]) { const id = context.ids.get(target); if (id && site < 64) holder.append(element(name, { id, idx: site })); }
    }
    return tree;
  }
  backgroundXml(shape, part) {
    if (!shape) return '';
    const fill = this.says(shape, 0x1bf, 0x10) && !(shape.props.get(0x1bf) & 0x10) ? '' : this.fillXml(shape, part);
    return fill ? `<p:bg><p:bgPr>${fill}<a:effectLst/></p:bgPr></p:bg>` : '';
  }
  placeBackground(part, shape) { const source = this.backgroundXml(shape, part); if (!source) return; const holder = part.root.child('p:cSld'); const old = holder.child('p:bg'); if (old) old.detach(); holder.insertAt(0, fragment(source)); }
  themeColors(scheme) {
    const [paper, ink, shade, title, first, second, link, visited] = scheme;
    // The old schemes had eight colours; the other accents are made from those.
    const clear = rgb => (Math.abs(luminance(rgb) - luminance(paper)) < 24 ? title : rgb);
    return [ink, paper, title, shade, first, second, clear(link), clear(visited), clear(mix(first, ink, 0.4)), clear(mix(second, ink, 0.4)), link, visited].map(hex);
  }
  addMaster(item) {
    const { record } = item;
    const { package: pack, presentation, presentationPart } = this.deck;
    const styles = {};
    for (const node of record.all(T.masterStyle)) this.attempt(() => { styles[node.instance] = readMasterStyle(node); });
    const levels = {};
    levels[4] = this.other;
    levels[0] = this.fullLevels(styles[0] || [], null);
    levels[1] = this.fullLevels(styles[1] || [], null);
    levels[2] = this.fullLevels(styles[2] || [], null);
    for (const [kind, base] of [[5, 1], [6, 0], [7, 1], [8, 1]]) levels[kind] = this.fullLevels(styles[kind] || [], levels[base]);
    const style = { levels };
    const scheme = readScheme(record) || [[255, 255, 255], [0, 0, 0], [128, 128, 128], [0, 0, 0], [0, 204, 153], [51, 51, 204], [204, 204, 255], [178, 178, 178]];
    const major = this.font(levels[0][0].character.font) || 'Arial';
    const minor = this.font(levels[1][0].character.font) || major;
    const theme = pack.addXml(pack.nextName('/ppt/theme/theme', '.xml'), TYPE.theme, fragment(themeXml({ name: this.masters.size ? `Design ${this.masters.size + 1}` : 'Default Design', colors: this.themeColors(scheme), fonts: [major, minor] })));
    const part = pack.addXml(pack.nextName('/ppt/slideMasters/slideMaster', '.xml'), TYPE.slideMaster, fragment(`<p:sldMaster ${NAMESPACES}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${TREE_HEAD}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst/><p:txStyles><p:titleStyle>${this.nineLevels(levels[0])}</p:titleStyle><p:bodyStyle>${this.nineLevels(levels[1])}</p:bodyStyle><p:otherStyle><a:defPPr><a:defRPr lang="en-GB"/></a:defPPr>${this.nineLevels(this.other)}</p:otherStyle></p:txStyles></p:sldMaster>`));
    const drawing = readDrawing(record);
    this.rememberShapes(drawing.shapes);
    const frames = {};
    const footers = readFooters(record.kid(T.headersFooters)) || this.doc.footers;
    const used = new Set();
    const place = shape => {
      if (!shape.placeholder) return '';
      const { type } = shape.placeholder;
      const name = type === 1 ? 'title' : type === 2 ? 'body' : FOOT[type];
      if (!name || used.has(name)) return '';
      used.add(name);
      frames[name] = shape.box;
      return { title: '<p:ph type="title"/>', body: '<p:ph type="body" idx="1"/>', dt: '<p:ph type="dt" sz="half" idx="2"/>', ftr: '<p:ph type="ftr" sz="quarter" idx="3"/>', sldNum: '<p:ph type="sldNum" sz="quarter" idx="4"/>', hdr: '' }[name];
    };
    // Placeholders on a master take nothing from above, so they say everything themselves.
    const context = this.context(part, style, { footers: { ...(footers || {}), dateText: '', footerText: '' }, placeholderFor: place });
    context.keepsLook = true;
    this.placeBackground(part, drawing.background);
    this.drawInto(part, drawing, context);
    const master = { part, style, frames, layouts: new Map(), scheme, footers };
    const list = presentation.ensure('p:sldMasterIdLst', ORDER.presentation);
    list.append(element('p:sldMasterId', { id: this.nextId, 'r:id': presentationPart.relate(part, REL.slideMaster) }));
    this.nextId += 1;
    this.masters.set(item.id, master);
    for (const geometry of [0, 1, 8, 7, 16]) this.layoutFor(master, geometry);
    part.relate(theme, REL.theme);
    presentationPart.touch();
    return master;
  }
  rememberShapes(shapes) { for (const shape of shapes) { if (shape.id) this.masterShapes.set(shape.id, shape); if (shape.children) this.rememberShapes(shape.children); } }
  addPlainMaster() {
    const empty = { all: () => [], kid: () => null };
    this.addMaster({ id: 0, record: empty });
  }
  addLayoutPart(master, type, name, { hideMaster = false } = {}) {
    const { package: pack } = this.deck;
    const part = pack.addXml(pack.nextName('/ppt/slideLayouts/slideLayout', '.xml'), TYPE.slideLayout, fragment(`<p:sldLayout ${NAMESPACES}${hideMaster ? ' showMasterSp="0"' : ''}${type ? ` type="${type}"` : ''} preserve="1"><p:cSld name="${escape(name)}"><p:spTree>${TREE_HEAD}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`));
    part.relate(master.part, REL.slideMaster);
    master.part.root.child('p:sldLayoutIdLst').append(element('p:sldLayoutId', { id: this.nextId, 'r:id': master.part.relate(part, REL.slideLayout) }));
    this.nextId += 1;
    return part;
  }
  holderXml(id, name, holder, box, list = '', words = 'Click to edit Master text styles') {
    const frame = box ? this.transformXml('a:xfrm', this.frame({ box, props: new Map() }), {}) : '';
    return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${holder}</p:nvPr></p:nvSpPr><p:spPr>${frame}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle>${list}</a:lstStyle><a:p><a:r><a:rPr lang="en-GB"/><a:t>${words}</a:t></a:r></a:p></p:txBody></p:sp>`;
  }
  // Layouts are new since 2007. Each is made when a slide first needs it.
  layoutFor(master, geometry, shapes = null) {
    if (master.layouts.has(geometry)) return master.layouts.get(geometry);
    const [type, name] = LAYOUTS[geometry] || [null, 'Custom Layout'];
    const part = this.addLayoutPart(master, type, name);
    const { width, height } = this.doc;
    const title = master.frames.title || { left: width * 0.05, top: height * 0.04, right: width * 0.95, bottom: height * 0.21 };
    const body = master.frames.body || { left: width * 0.05, top: height * 0.23, right: width * 0.95, bottom: height * 0.89 };
    const { levels } = master.style;
    let id = 2;
    let xml = '';
    const add = (...given) => { xml += this.holderXml(id, ...given); id += 1; };
    const upright = shape => (shape.placeholder.type === 17 || shape.placeholder.type === 18 || shape.placeholder.type === 25 ? ' orient="vert"' : '');
    if (geometry === 0 || geometry === 2) {
      add('Title 1', '<p:ph type="ctrTitle"/>', { left: width * 0.075, top: height * 0.31, right: width * 0.925, bottom: height * 0.525 }, this.fiveLevels(levels[6]), 'Click to edit Master title style');
      add('Subtitle 2', '<p:ph type="subTitle" idx="1"/>', { left: width * 0.15, top: height * 0.567, right: width * 0.85, bottom: height * 0.822 }, this.fiveLevels(levels[5]), 'Click to edit Master subtitle style');
    } else {
      const holders = shapes ? shapes.filter(shape => shape.placeholder && !FOOT[shape.placeholder.type]) : [];
      if (![15, 16].includes(geometry)) { const own = holders.find(shape => TITLE.has(shape.placeholder.type)); add('Title 1', `<p:ph type="title"${own ? upright(own) : ''}/>`, own && geometry >= 17 ? own.box : null, '', 'Click to edit Master title style'); }
      if (geometry === 1) add('Content Placeholder 2', '<p:ph idx="1"/>', null);
      else if (geometry === 8 && !holders.length) { const gap = (body.right - body.left) * 0.02; const half = (body.left + body.right) / 2; add('Content Placeholder 2', '<p:ph sz="half" idx="1"/>', { ...body, right: half - gap }, this.fiveLevels(levels[7])); add('Content Placeholder 3', '<p:ph sz="half" idx="2"/>', { ...body, left: half + gap }, this.fiveLevels(levels[7])); } else if (![7, 16].includes(geometry)) { holders.filter(shape => !TITLE.has(shape.placeholder.type)).forEach((shape, index) => add(`Content Placeholder ${index + 2}`, `<p:ph${upright(shape)}${geometry === 15 ? '' : geometry === 14 ? ' sz="quarter"' : ' sz="half"'} idx="${index + 1}"/>`, shape.box, geometry === 15 ? '' : this.fiveLevels(levels[geometry === 14 ? 8 : 7]))); }
    }
    for (const [kind, index, label] of [['dt', 10, 'Date Placeholder'], ['ftr', 11, 'Footer Placeholder'], ['sldNum', 12, 'Slide Number Placeholder']]) {
      if (!master.frames[kind]) continue;
      const words = kind === 'sldNum' ? `<a:fld id="${guid()}" type="slidenum"><a:rPr lang="en-GB"/><a:t>‹#›</a:t></a:fld>` : '';
      xml += `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${label} ${id - 1}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${kind}" sz="${kind === 'dt' ? 'half' : 'quarter'}" idx="${index}"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${words}<a:endParaRPr lang="en-GB"/></a:p></p:txBody></p:sp>`;
      id += 1;
    }
    const tree = part.root.child('p:cSld').child('p:spTree');
    for (const node of fragment(`<p:spTree ${NAMESPACES}>${xml}</p:spTree>`).elements.slice()) { node.detach(); tree.append(node); }
    const layout = { part, master, geometry };
    master.layouts.set(geometry, layout);
    return layout;
  }
  // A title master draws title slides in its own way. Today that is a layout.
  addTitleMaster(item) {
    const { record } = item;
    const atom = record.kid(T.slideAtom);
    const master = this.masters.get(atom ? atom.u32(12) : 0) || [...this.masters.values()][0];
    const part = this.addLayoutPart(master, 'title', master.titleLayouts ? `Title Slide ${master.titleLayouts + 1}` : 'Title Slide design', { hideMaster: !(atom && atom.u16(20) & 1) });
    master.titleLayouts = (master.titleLayouts || 0) + 1;
    const drawing = readDrawing(record);
    this.rememberShapes(drawing.shapes);
    const used = new Set();
    const place = shape => {
      if (!shape.placeholder) return '';
      const { type } = shape.placeholder;
      const name = TITLE.has(type) ? 'ctrTitle' : SUBTITLE.has(type) || type === 2 ? 'subTitle' : FOOT[type];
      if (!name || used.has(name)) return '';
      used.add(name);
      return { ctrTitle: '<p:ph type="ctrTitle"/>', subTitle: '<p:ph type="subTitle" idx="1"/>', dt: '<p:ph type="dt" sz="half" idx="10"/>', ftr: '<p:ph type="ftr" sz="quarter" idx="11"/>', sldNum: '<p:ph type="sldNum" sz="quarter" idx="12"/>', hdr: '' }[name];
    };
    this.placeBackground(part, atom && atom.u16(20) & 4 ? null : drawing.background);
    const context = this.context(part, master.style, { footers: { dateText: '', footerText: '' }, placeholderFor: place });
    context.keepsLook = true;
    this.drawInto(part, drawing, context);
    for (const shape of part.root.descendants('p:sp')) {
      const holder = shape.descendant('p:ph');
      const kind = holder ? { ctrTitle: 6, subTitle: 5 }[holder.get('type')] : null;
      if (!kind) continue;
      const list = shape.child('p:txBody').child('a:lstStyle');
      if (!list.elements.length) for (const node of fragment(`<a:lstStyle ${NAMESPACES}>${this.fiveLevels(master.style.levels[kind])}</a:lstStyle>`).elements.slice()) { node.detach(); list.append(node); }
    }
    this.titleMasters.set(item.id, { part, master, geometry: 0, scheme: this.ownScheme(record, atom) });
  }
  ownScheme(record, atom) { return atom && !(atom.u16(20) & 2) ? readScheme(record) : null; }
  addSlide(item, index) {
    const { record } = item;
    const { package: pack, presentation, presentationPart } = this.deck;
    const atom = record.kid(T.slideAtom);
    const geometry = atom ? atom.u32(0) : 16;
    const masterId = atom ? atom.u32(12) : 0;
    const flags = atom ? atom.u16(20) : 7;
    const drawing = readDrawing(record);
    const titled = this.titleMasters.get(masterId);
    const master = titled ? titled.master : this.masters.get(masterId) || [...this.masters.values()][0];
    const layout = titled || this.layoutFor(master, LAYOUTS[geometry] ? geometry : 1000 + geometry, drawing.shapes);
    const info = record.kid(T.slideShow);
    const hidden = Boolean(info && info.u16(10) & 4);
    const part = pack.addXml(pack.nextName('/ppt/slides/slide', '.xml'), TYPE.slide, fragment(`<p:sld ${NAMESPACES}${flags & 1 ? '' : ' showMasterSp="0"'}${hidden ? ' show="0"' : ''}><p:cSld><p:spTree>${TREE_HEAD}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`));
    part.relate(layout.part, REL.slideLayout);
    this.slideParts.set(item.id, part);
    const footers = readFooters(record.kid(T.headersFooters)) || this.doc.footers;
    const isTitle = layout.geometry === 0;
    // Content places are numbered in the order the slide keeps them.
    const order = drawing.shapes.filter(shape => shape.placeholder && !TITLE.has(shape.placeholder.type) && !FOOT[shape.placeholder.type] && shape.placeholder.type > 12).sort((a, b) => a.placeholder.place - b.placeholder.place);
    const used = new Set();
    const place = shape => {
      if (!shape.placeholder) return '';
      const { type } = shape.placeholder;
      if (TITLE.has(type)) { if (used.has('title')) return ''; used.add('title'); return `<p:ph type="${isTitle ? 'ctrTitle' : 'title'}"${type === 17 && !isTitle ? ' orient="vert"' : ''}/>`; }
      if (FOOT[type]) return '';
      const at = order.indexOf(shape) + 1;
      if (!at) return '';
      if (isTitle) return at === 1 ? '<p:ph type="subTitle" idx="1"/>' : '';
      return `<p:ph${type === 18 || type === 25 ? ' orient="vert"' : ''}${geometry === 1 || geometry === 15 ? '' : geometry === 14 ? ' sz="quarter"' : ' sz="half"'} idx="${at}"/>`;
    };
    const context = this.context(part, master.style, { texts: item.texts, slideId: item.id, footers, placeholderFor: place });
    if (!(flags & 4)) this.placeBackground(part, drawing.background);
    const scheme = this.ownScheme(record, atom) || (titled && flags & 2 ? titled.scheme : null);
    if (scheme && scheme.join() !== master.scheme.join()) this.overrideColors(part, scheme);
    const tree = this.drawInto(part, drawing, context);
    if (footers && flags & 1 && !(isTitle && this.doc.skipTitle)) this.addFooters(tree, context, master, footers);
    let list = presentation.child('p:sldIdLst');
    if (!list) list = presentation.ensure('p:sldIdLst', ORDER.presentation);
    list.append(element('p:sldId', { id: 256 + index, 'r:id': presentationPart.relate(part, REL.slide) }));
    presentationPart.touch();
    this.attempt(() => this.addTransition(part, info));
    const notes = atom ? this.doc.notes.get(atom.u32(16)) : null;
    if (notes) this.attempt(() => this.addNotes(part, notes));
    this.attempt(() => { for (const { name, initials, x, y, ...remark } of readRemarks(record)) addComment(this.deck, part, { ...remark, date: remark.date || new Date(), author: { name: clean(name), initials: clean(initials) }, x: x * UNIT, y: y * UNIT }); });
  }
  overrideColors(part, scheme) {
    const { package: pack } = this.deck;
    const [dk1, lt1, dk2, lt2, ...rest] = this.themeColors(scheme);
    const names = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
    const override = pack.addXml(pack.nextName('/ppt/theme/themeOverride', '.xml'), TYPE.themeOverride, fragment(`<a:themeOverride xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:clrScheme name="Slide colours">${[dk1, lt1, dk2, lt2, ...rest].map((value, index) => `<a:${names[index]}><a:srgbClr val="${value}"/></a:${names[index]}>`).join('')}</a:clrScheme></a:themeOverride>`));
    part.relate(override, REL.themeOverride);
    part.root.child('p:clrMapOvr').replaceWith(fragment('<p:clrMapOvr><a:overrideClrMapping bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:clrMapOvr>'));
  }
  // Dates, footers and numbers used to be drawn by the master. Now each slide holds its own.
  addFooters(tree, context, master, footers) {
    const { frames } = master;
    const add = (kind, index, label, words) => {
      const id = context.nextId;
      context.nextId += 1;
      tree.append(fragment(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${label} ${id - 1}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${kind}" sz="${kind === 'dt' ? 'half' : 'quarter'}" idx="${index}"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${words}<a:endParaRPr lang="en-GB"/></a:p></p:txBody></p:sp>`));
    };
    const properties = '<a:rPr lang="en-GB"/>';
    if (footers.date && frames.dt && (footers.today || footers.dateText)) add('dt', 10, 'Date Placeholder', this.fieldXml({ kind: 'date' }, properties, footers));
    if (footers.footer && frames.ftr && footers.footerText) add('ftr', 11, 'Footer Placeholder', this.fieldXml({ kind: 'footer' }, properties, footers));
    if (footers.number && frames.sldNum) add('sldNum', 12, 'Slide Number Placeholder', this.fieldXml({ kind: 'number' }, properties, footers));
  }
  addTransition(part, info) {
    if (!info) return;
    const way = info.u8(8);
    const kind = info.u8(9);
    const flags = info.u16(10);
    const type = { 0: way ? 'fade' : null, 1: 'fade', 2: 'blinds', 3: 'checker', 4: 'cover', 5: 'dissolve', 6: 'fade', 7: 'pull', 8: 'randomBar', 9: 'wipe', 10: 'wipe', 11: 'zoom', 13: 'split', 17: 'diamond', 18: 'plus', 19: 'wedge', 20: 'push', 21: 'push', 22: 'dissolve', 23: 'fade', 26: 'wheel', 27: 'circle' }[kind] || null;
    const after = flags & 0x400 ? info.u32(0) : null;
    if (!type && after === null && flags & 1) return;
    const definition = TRANSITIONS.find(item => item.id === type);
    const wanted = { cover: ['l', 'u', 'r', 'd', 'lu', 'ru', 'ld', 'rd'], pull: ['l', 'u', 'r', 'd', 'lu', 'ru', 'ld', 'rd'], wipe: ['l', 'u', 'r', 'd', 'l', 'r', 'l', 'r'], push: ['l', 'u', 'r', 'd'], blinds: ['vert', 'horz'], checker: ['horz', 'vert'], randomBar: ['horz', 'vert'], zoom: ['out', 'in'], split: ['horz-out', 'horz-in', 'vert-out', 'vert-in'], fade: kind === 6 || kind === 0 ? ['black', 'black'] : [''] }[type];
    const option = wanted && definition && definition.options && definition.options.some(item => item[0] === wanted[way]) ? wanted[way] : '';
    writeTransition(part.root, { type: type || 'none', option, duration: [1500, 1000, 600][info.u8(12)] || 800, onClick: Boolean(flags & 1), after });
  }
  addNotes(part, record) {
    const drawing = readDrawing(record);
    const body = drawing.shapes.find(shape => shape.placeholder && (shape.placeholder.type === 12 || shape.placeholder.type === 6)) || drawing.shapes.find(shape => shape.texts[0] && shape.texts[0].kind === 2);
    const block = body && body.texts[0];
    if (block && block.text.trim()) this.deck.setNotes(part, clean(block.text.replace(/\r/g, '\n').replace(/\v/g, '\n')), createNotes);
  }
}

const escape = text => escapeHtml(clean(String(text)));
const guid = () => `{${crypto.randomUUID().toUpperCase()}}`;
// Characters that XML cannot hold are dropped.
const clean = text => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').toWellFormed();
function patternName(bytes) {
  if (bytes.length < 40) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const head = view.getUint32(0, true);
  const depth = head === 12 ? view.getUint16(10, true) : view.getUint16(14, true);
  const flipped = head === 12 ? true : view.getInt32(8, true) > 0;
  if (depth !== 1) return null;
  const start = head + (head === 12 ? 6 : 8);
  if (start + 32 > bytes.length) return null;
  const first = bytes[head] === 0;
  const rows = Array.from({ length: 8 }, (_, index) => bytes[start + (flipped ? 7 - index : index) * 4]).map(row => (first ? row : row ^ 255));
  let best = null;
  let least = 65;
  const count = value => { let bits = 0; for (let left = value; left; left >>= 1) bits += left & 1; return bits; };
  for (const [name, pattern] of Object.entries(PATTERNS)) for (let dy = 0; dy < 8; dy += 1) for (let dx = 0; dx < 8; dx += 1) { let wrong = (dx || dy) ? 1 : 0; for (let row = 0; row < 8 && wrong < least; row += 1) { const own = pattern[(row + dy) % 8]; wrong += count((((own << dx) | (own >> (8 - dx))) & 255) ^ rows[row]); } if (wrong < least) { least = wrong; best = name; } }
  return best;
}

