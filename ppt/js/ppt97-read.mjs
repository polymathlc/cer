// Polymath Slides: reading PowerPoint 97 to 2003 files (.ppt).
//
// A .ppt is a stream of nested records. This file turns them into plain
// objects: a document with its fonts, colours and pictures, and for every
// slide and master its shapes and words. ppt97.mjs then builds a modern
// presentation from them.

import { CompoundFile } from './cfb.mjs';
import { inflateByHand } from './zip.mjs';

// ---- records ------------------------------------------------------------------
export class Rec {
  constructor(data, at, limit) {
    const view = data.view;
    const first = view.getUint16(at, true);
    this.data = data;
    this.version = first & 15;
    this.instance = first >> 4;
    this.type = view.getUint16(at + 2, true);
    this.start = at + 8;
    this.end = Math.min(this.start + view.getUint32(at + 4, true), limit);
  }
  get size() { return this.end - this.start; }
  get kids() {
    if (this.list) return this.list;
    this.list = [];
    let at = this.start;
    while (at + 8 <= this.end && this.list.length < 200000) { const record = new Rec(this.data, at, this.end); this.list.push(record); at = record.end; }
    return this.list;
  }
  kid(type, instance = null) { return this.kids.find(item => item.type === type && (instance === null || item.instance === instance)) || null; }
  all(type) { return this.kids.filter(item => item.type === type); }
  u8(at) { return this.start + at < this.end ? this.data.bytes[this.start + at] : 0; }
  u16(at) { return this.start + at + 2 <= this.end ? this.data.view.getUint16(this.start + at, true) : 0; }
  i16(at) { return this.start + at + 2 <= this.end ? this.data.view.getInt16(this.start + at, true) : 0; }
  u32(at) { return this.start + at + 4 <= this.end ? this.data.view.getUint32(this.start + at, true) : 0; }
  i32(at) { return this.start + at + 4 <= this.end ? this.data.view.getInt32(this.start + at, true) : 0; }
  bytes(from = 0, to = this.size) { return this.data.bytes.subarray(this.start + from, Math.min(this.start + to, this.end)); }
  wide(from = 0, to = this.size) { let text = ''; for (let at = from; at + 2 <= to && at + 2 <= this.size; at += 2) text += String.fromCharCode(this.u16(at)); return text; }
}
const wrap = bytes => ({ bytes, view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) });
const cut = text => { const end = text.indexOf('\0'); return end < 0 ? text : text.slice(0, end); };

export const T = {
  document: 0x03e8, documentAtom: 0x03e9, slide: 0x03ee, slideAtom: 0x03ef, notes: 0x03f0, notesAtom: 0x03f1, environment: 0x03f2, slidePersist: 0x03f3, mainMaster: 0x03f8, slideShow: 0x03f9,
  exObjList: 0x0409, drawingGroup: 0x040b, drawing: 0x040c, colorScheme: 0x07f0, fonts: 0x07d5, fontEntity: 0x0fb7,
  oleRef: 0x0bc1, placeholder: 0x0bc3, outlineRef: 0x0f9e, textHeader: 0x0f9f, textChars: 0x0fa0, textStyle: 0x0fa1, masterStyle: 0x0fa3, textRuler: 0x0fa6, textBytes: 0x0fa8, textStyle9: 0x0fac, masterStyle9: 0x0fad, cstring: 0x0fba,
  slideNumber: 0x0fd8, headersFooters: 0x0fd9, headersFootersAtom: 0x0fda, textLink: 0x0fdf, slideList: 0x0ff0, interactive: 0x0ff2, interactiveAtom: 0x0ff3, userEdit: 0x0ff5, dateTime: 0x0ff7, genericDate: 0x0ff8, header: 0x0ff9, footer: 0x0ffa, rtfDate: 0x1015,
  hyperlink: 0x0fd7, hyperlinkAtom: 0x0fd3, oleEmbed: 0x0fcc, oleLink: 0x0fce, oleAtom: 0x0fc3, oleStorage: 0x1011, persistDirectory: 0x1772, progTags: 0x1388, progBinary: 0x138a, binaryData: 0x138b, comment: 0x2ee0, commentAtom: 0x2ee1,
  dgg: 0xf000, bstore: 0xf001, dg: 0xf002, spgr: 0xf003, sp: 0xf004, solver: 0xf005, bse: 0xf007, fspgr: 0xf009, fsp: 0xf00a, opt: 0xf00b, textbox: 0xf00d, childAnchor: 0xf00f, clientAnchor: 0xf010, clientData: 0xf011, connectorRule: 0xf012, opt2: 0xf121, opt3: 0xf122,
};

// ---- the document ----------------------------------------------------------------
const LOCKED = 'This file is locked with a password. Open it in PowerPoint, remove the password and save it again.';
export function readPpt(bytes) {
  const files = new CompoundFile(bytes);
  if (files.stream('EncryptedSummary') || files.entries.some(entry => entry.name === 'EncryptedPackage')) throw new Error(LOCKED);
  const main = files.stream('PowerPoint Document');
  if (!main) throw new Error(files.stream('WordDocument') ? 'This is a Word file, not slides.' : files.stream('Workbook') ? 'This is an Excel file, not slides.' : 'This file has no slides in it.');
  const data = wrap(main);
  const { places, documentRef } = readPlaces(data, files.stream('Current User'));
  const at = id => { const offset = places.get(id); if (offset === undefined || offset + 8 > main.length) return null; return new Rec(data, offset, main.length); };
  let root = at(documentRef);
  if (!root || root.type !== T.document) root = scan(data).find(record => record.type === T.document) || null;
  if (!root) throw new Error('The slides in this file could not be found.');
  const atom = root.kid(T.documentAtom);
  const doc = { at, root, files, width: atom ? atom.i32(0) : 5760, height: atom ? atom.i32(4) : 4320, notesWidth: atom ? atom.i32(8) : 4320, notesHeight: atom ? atom.i32(12) : 5760, firstNumber: atom ? atom.u16(32) : 1, skipTitle: Boolean(atom && atom.u8(37)), rightToLeft: Boolean(atom && atom.u8(38)) };
  if (!(doc.width > 100 && doc.width < 40000 && doc.height > 100 && doc.height < 40000)) { doc.width = 5760; doc.height = 4320; }
  const environment = root.kid(T.environment);
  doc.environment = environment;
  const fonts = environment && environment.kid(T.fonts);
  doc.fonts = fonts ? fonts.all(T.fontEntity).map(record => ({ name: cut(record.wide(0, 64)).replace(/^@/, ''), symbol: record.u8(64) === 2 })) : [];
  doc.otherStyle = environment && environment.kid(T.masterStyle) ? readMasterStyle(environment.kid(T.masterStyle)) : [];
  const group = root.kid(T.drawingGroup);
  const dgg = group && group.kid(T.dgg);
  doc.defaults = dgg && dgg.kid(T.opt) ? readProperties([dgg.kid(T.opt)]) : { get: new Map(), data: new Map() };
  doc.pictures = readPictures(dgg && dgg.kid(T.bstore), files.stream('Pictures'));
  doc.links = new Map();
  doc.objects = new Map();
  const list = root.kid(T.exObjList);
  for (const record of list ? list.kids : []) {
    if (record.type === T.hyperlink) { const own = record.kid(T.hyperlinkAtom); const words = instance => { const node = record.kid(T.cstring, instance); return node ? cut(node.wide()) : ''; }; if (own) doc.links.set(own.u32(0), { target: words(1), place: words(3), name: words(0) }); }
    if (record.type === T.oleEmbed || record.type === T.oleLink) { const own = record.kid(T.oleAtom); const words = instance => { const node = record.kid(T.cstring, instance); return node ? cut(node.wide()) : ''; }; if (own) doc.objects.set(own.u32(8), { linked: record.type === T.oleLink, icon: own.u32(0) === 4, storage: own.u32(16), menuName: words(1), program: words(2), clipboard: words(3) }); }
  }
  const lists = instance => { const record = root.all(T.slideList).find(item => item.instance === instance); return record ? readSlideList(record) : []; };
  doc.masters = lists(1).map(item => ({ ...item, record: at(item.ref) })).filter(item => item.record);
  doc.slides = lists(0).map(item => ({ ...item, record: at(item.ref) })).filter(item => item.record && item.record.type === T.slide);
  doc.notes = new Map(lists(2).map(item => [item.id, at(item.ref)]).filter(item => item[1]));
  doc.footers = readFooters(root.all(T.headersFooters).find(item => item.instance === 3) || null);
  return doc;
}
function scan(data) { const list = []; let at = 0; while (at + 8 <= data.bytes.length && list.length < 100000) { const record = new Rec(data, at, data.bytes.length); list.push(record); if (record.end <= at) break; at = record.end; } return list; }
// Every save adds a table of where things now are. The newest one wins.
function readPlaces(data, user) {
  const places = new Map();
  let at = -1;
  if (user && user.length >= 20) { const view = new DataView(user.buffer, user.byteOffset, user.byteLength); if (view.getUint32(12, true) === 0xf3d1c4df) throw new Error(LOCKED); at = view.getUint32(16, true); }
  const isEdit = offset => offset >= 0 && offset + 36 <= data.bytes.length && data.view.getUint16(offset + 2, true) === T.userEdit;
  if (!isEdit(at)) { const edits = scan(data).filter(record => record.type === T.userEdit); at = edits.length ? edits[edits.length - 1].start - 8 : -1; }
  let documentRef = null;
  const seen = new Set();
  while (isEdit(at) && !seen.has(at)) {
    seen.add(at);
    const edit = new Rec(data, at, data.bytes.length);
    if (documentRef === null) documentRef = edit.u32(16);
    const directory = edit.u32(12);
    if (directory + 8 <= data.bytes.length) {
      const record = new Rec(data, directory, data.bytes.length);
      let offset = 0;
      while (record.type === T.persistDirectory && offset + 4 <= record.size) {
        const head = record.u32(offset);
        offset += 4;
        const count = head >>> 20;
        for (let index = 0; index < count && offset + 4 <= record.size; index += 1, offset += 4) { const id = (head & 0xfffff) + index; if (!places.has(id)) places.set(id, record.u32(offset)); }
      }
    }
    at = edit.u32(8) || -1;
  }
  return { places, documentRef: documentRef === null ? 1 : documentRef };
}
function readSlideList(record) {
  const list = [];
  let item = null;
  for (const kid of record.kids) {
    if (kid.type === T.slidePersist) { item = { ref: kid.u32(0), id: kid.u32(12), records: [] }; list.push(item); } else if (item) item.records.push(kid);
  }
  return list.map(({ records, ...rest }) => ({ ...rest, texts: readTexts(records) }));
}
export function readFooters(record) {
  if (!record) return null;
  const atom = record.kid(T.headersFootersAtom);
  const words = instance => { const node = record.kid(T.cstring, instance); return node ? cut(node.wide()) : ''; };
  const flags = atom ? atom.u16(2) : 0;
  return { format: atom ? atom.u16(0) : 0, date: Boolean(flags & 1), today: Boolean(flags & 2), number: Boolean(flags & 8), footer: Boolean(flags & 32), dateText: words(0), footerText: words(2), headerText: words(1) };
}

// ---- pictures ---------------------------------------------------------------------------
function readPictures(store, stream) {
  if (!store) return [];
  const data = stream ? wrap(stream) : null;
  return store.kids.map(entry => {
    try {
      if (entry.type !== T.bse) return readBlip(entry);
      const inside = entry.size > 44 ? new Rec(entry.data, entry.start + 36 + entry.u8(33), entry.end) : null;
      if (inside && inside.type >= 0xf018 && inside.type <= 0xf117) return readBlip(inside);
      const offset = entry.u32(28);
      if (!data || offset === 0xffffffff || offset + 8 > stream.length) return null;
      return readBlip(new Rec(data, offset, stream.length));
    } catch (error) { return null; }
  });
}
const BITMAPS = { 0xf01d: 'jpeg', 0xf02a: 'jpeg', 0xf01e: 'png', 0xf01f: 'dib', 0xf029: 'tiff' };
function readBlip(record) {
  const two = record.instance & 1 ? 16 : 0;
  if (BITMAPS[record.type]) {
    let bytes = record.bytes(17 + two);
    const kind = BITMAPS[record.type];
    if (kind === 'dib') { bytes = withBitmapHead(bytes); return bytes ? { extension: 'bmp', bytes, bits: record.bytes(17 + two) } : null; }
    return { extension: kind, bytes: bytes.slice() };
  }
  if (record.type >= 0xf01a && record.type <= 0xf01c) {
    const head = 16 + two;
    const size = record.u32(head);
    const packed = record.bytes(head + 34);
    const bytes = record.u8(head + 32) === 0 ? inflateByHand(packed.subarray(2), size, true) : packed.slice();
    if (record.type === 0xf01a) return { extension: 'emf', bytes };
    if (record.type === 0xf01c) { const whole = new Uint8Array(512 + bytes.length); whole.set(bytes, 512); return { extension: 'pct', bytes: whole }; }
    return { extension: 'wmf', bytes: placeable(bytes, record.i32(head + 4), record.i32(head + 8), record.i32(head + 12), record.i32(head + 16), record.i32(head + 20), record.i32(head + 24)) };
  }
  return null;
}
// A bitmap file is the same data with fourteen bytes in front.
function withBitmapHead(bytes) {
  if (bytes.length < 40) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const head = view.getUint32(0, true);
  const depth = head === 12 ? view.getUint16(10, true) : view.getUint16(14, true);
  const listed = head >= 40 ? view.getUint32(32, true) : 0;
  const packing = head >= 40 ? view.getUint32(16, true) : 0;
  const colors = (depth <= 8 ? (listed || 1 << depth) : listed) * (head === 12 ? 3 : 4) + (packing === 3 && head === 40 ? 12 : 0);
  const whole = new Uint8Array(14 + bytes.length);
  const out = new DataView(whole.buffer);
  whole[0] = 0x42;
  whole[1] = 0x4d;
  out.setUint32(2, whole.length, true);
  out.setUint32(10, 14 + head + colors, true);
  whole.set(bytes, 14);
  return whole;
}
// Old metafiles need a small header that says how big the drawing is.
function placeable(bytes, left, top, right, bottom, wide, tall) {
  if (bytes.length > 4 && bytes[0] === 0xd7 && bytes[1] === 0xcd && bytes[2] === 0xc6 && bytes[3] === 0x9a) return bytes;
  const whole = new Uint8Array(22 + bytes.length);
  const view = new DataView(whole.buffer);
  const fits = value => value >= -32768 && value <= 32767;
  const good = right > left && bottom > top && [left, top, right, bottom].every(fits);
  const box = good ? [left, top, right, bottom] : [0, 0, Math.min(Math.max(1, Math.round(wide / 635)), 32767), Math.min(Math.max(1, Math.round(tall / 635)), 32767)];
  const inch = good && wide > 0 ? Math.max(1, Math.min(65535, Math.round((right - left) * 914400 / wide))) : 1440;
  view.setUint32(0, 0x9ac6cdd7, true);
  box.forEach((value, index) => view.setInt16(6 + index * 2, value, true));
  view.setUint16(14, inch, true);
  let sum = 0;
  for (let at = 0; at < 20; at += 2) sum ^= view.getUint16(at, true);
  view.setUint16(20, sum, true);
  whole.set(bytes, 22);
  return whole;
}

// ---- words -------------------------------------------------------------------------------------
class Cursor {
  constructor(record, at = 0) { this.record = record; this.at = at; }
  get left() { return this.record.size - this.at; }
  u16() { const value = this.record.u16(this.at); this.at += 2; return value; }
  i16() { const value = this.record.i16(this.at); this.at += 2; return value; }
  u32() { const value = this.record.u32(this.at); this.at += 4; return value; }
}
const readColor = cursor => { const value = cursor.u32(); const index = value >>> 24; return index < 8 ? { index } : index === 0xfe ? { rgb: [value & 255, (value >> 8) & 255, (value >> 16) & 255] } : null; };

function readParagraphLook(cursor) {
  const mask = cursor.u32();
  const look = {};
  if (mask & 0x0f) { const flags = cursor.u16(); if (mask & 1) look.bullet = Boolean(flags & 1); if (mask & 2) look.bulletHasFont = Boolean(flags & 2); if (mask & 4) look.bulletHasColor = Boolean(flags & 4); if (mask & 8) look.bulletHasSize = Boolean(flags & 8); }
  if (mask & 0x80) look.bulletChar = cursor.u16();
  if (mask & 0x10) look.bulletFont = cursor.u16();
  if (mask & 0x40) look.bulletSize = cursor.i16();
  if (mask & 0x20) look.bulletColor = readColor(cursor);
  if (mask & 0x800) look.align = cursor.u16();
  if (mask & 0x1000) look.lineSpacing = cursor.i16();
  if (mask & 0x2000) look.before = cursor.i16();
  if (mask & 0x4000) look.after = cursor.i16();
  if (mask & 0x100) look.left = cursor.i16();
  if (mask & 0x400) look.indent = cursor.i16();
  if (mask & 0x8000) look.tab = cursor.u16();
  if (mask & 0x100000) { const count = cursor.u16(); look.tabs = []; for (let index = 0; index < count && cursor.left >= 4; index += 1) look.tabs.push({ at: cursor.i16(), kind: cursor.u16() }); }
  if (mask & 0x10000) look.fontAlign = cursor.u16();
  if (mask & 0xe0000) cursor.u16();
  if (mask & 0x200000) look.rightToLeft = cursor.u16() === 1;
  return look;
}
function readCharacterLook(cursor) {
  const mask = cursor.u32();
  const look = {};
  if (mask & 0xffff) {
    const style = cursor.u16();
    if (mask & 1) look.bold = Boolean(style & 1);
    if (mask & 2) look.italic = Boolean(style & 2);
    if (mask & 4) look.underline = Boolean(style & 4);
    if (mask & 0x10) look.shadow = Boolean(style & 0x10);
    if (mask & 0x200) look.emboss = Boolean(style & 0x200);
    look.extra = (style >> 10) & 15;
  }
  if (mask & 0x10000) look.font = cursor.u16();
  if (mask & 0x200000) look.eastFont = cursor.u16();
  if (mask & 0x400000) look.ansiFont = cursor.u16();
  if (mask & 0x800000) look.symbolFont = cursor.u16();
  if (mask & 0x20000) look.size = cursor.u16();
  if (mask & 0x40000) look.color = readColor(cursor);
  if (mask & 0x80000) look.position = cursor.i16();
  return look;
}
// The look of each of five levels.
export function readMasterStyle(record) {
  const cursor = new Cursor(record);
  const count = Math.min(cursor.u16(), 5);
  const levels = [];
  for (let level = 0; level < count && cursor.left > 0; level += 1) {
    if (record.instance >= 5) cursor.u16();
    levels.push({ paragraph: readParagraphLook(cursor), character: readCharacterLook(cursor) });
  }
  return levels;
}
function readRuler(record) {
  const cursor = new Cursor(record);
  const mask = cursor.u32();
  const ruler = { levels: [] };
  if (mask & 2) cursor.u16();
  if (mask & 1) ruler.tab = cursor.u16();
  if (mask & 4) { const count = cursor.u16(); ruler.tabs = []; for (let index = 0; index < count && cursor.left >= 4; index += 1) ruler.tabs.push({ at: cursor.i16(), kind: cursor.u16() }); }
  for (let level = 0; level < 5; level += 1) { const own = {}; if (mask & (8 << level)) own.left = cursor.i16(); if (mask & (0x100 << level)) own.indent = cursor.i16(); ruler.levels.push(own); }
  return ruler;
}
// Automatic numbers came with PowerPoint 2000 and live in their own record.
const NUMBERS = ['alphaLcPeriod', 'alphaUcPeriod', 'arabicParenR', 'arabicPeriod', 'romanLcParenBoth', 'romanLcParenR', 'romanLcPeriod', 'romanUcPeriod', 'alphaLcParenBoth', 'alphaLcParenR', 'alphaUcParenBoth', 'alphaUcParenR', 'arabicParenBoth', 'arabicPlain', 'romanUcParenBoth', 'romanUcParenR', 'ea1ChsPlain', 'ea1ChsPeriod', 'circleNumDbPlain', 'circleNumWdWhitePlain', 'circleNumWdBlackPlain', 'ea1ChtPlain', 'ea1ChtPeriod', 'arabic1Minus', 'arabic2Minus', 'hebrew2Minus', 'ea1JpnKorPlain', 'ea1JpnKorPeriod', 'arabicDbPlain', 'arabicDbPeriod', 'thaiAlphaPeriod', 'thaiAlphaParenR', 'thaiAlphaParenBoth', 'thaiNumPeriod', 'thaiNumParenR', 'thaiNumParenBoth', 'hindiAlphaPeriod', 'hindiNumPeriod', 'ea1JpnChsDbPeriod', 'hindiNumParenR', 'hindiAlpha1Period'];
function readNumbering(record, isMaster) {
  const cursor = new Cursor(record);
  const count = isMaster ? Math.min(cursor.u16(), 5) : 64;
  const list = [];
  for (let index = 0; index < count && cursor.left >= 8; index += 1) {
    const paragraph = cursor.u32();
    const own = {};
    if (paragraph & 0x800000) cursor.u16();
    if (paragraph & 0x2000000) own.on = cursor.u16() !== 0;
    if (paragraph & 0x1000000) { own.scheme = NUMBERS[cursor.u16()] || 'arabicPeriod'; own.first = cursor.u16(); }
    const character = cursor.u32();
    if (character & 0x100000) cursor.u32();
    if (!isMaster) { const special = cursor.u32(); if (special & 1) cursor.u16(); if (special & 2) cursor.u16(); if (special & 4) cursor.u16(); if (special & 0x40) cursor.u16(); if (special & 0x20) cursor.u32(); if (special & 0x200) { const tags = cursor.u32(); cursor.at += tags * 4; } }
    list.push(own);
  }
  return list;
}
export function numberingIn(container, type = T.textStyle9) {
  const tags = container && container.kid(T.progTags);
  for (const tag of tags ? tags.all(T.progBinary) : []) {
    const name = tag.kid(T.cstring);
    const data = tag.kid(T.binaryData);
    if (!name || !data || name.wide() !== '___PPT9') continue;
    if (type === T.masterStyle9) return new Map(data.all(type).map(record => [record.instance, readNumbering(record, true)]));
    const record = data.kid(type);
    if (record) return readNumbering(record, false);
  }
  return type === T.masterStyle9 ? new Map() : null;
}
// Comments sit in the tags that PowerPoint 2002 and 2003 added to a slide.
export function readRemarks(slide) {
  const tags = slide.kid(T.progTags);
  const remarks = [];
  for (const tag of tags ? tags.all(T.progBinary) : []) {
    const name = tag.kid(T.cstring);
    const data = tag.kid(T.binaryData);
    if (!name || !data || name.wide() !== '___PPT10') continue;
    for (const record of data.all(T.comment)) {
      const said = instance => { const node = record.kid(T.cstring, instance); return node ? cut(node.wide()) : ''; };
      const facts = record.kid(T.commentAtom);
      const time = facts && facts.size >= 28 ? new Date(facts.u16(4), facts.u16(6) - 1, facts.u16(10), facts.u16(12), facts.u16(14), facts.u16(16), facts.u16(18)) : null;
      remarks.push({ name: said(0), text: said(1), initials: said(2), date: time && !Number.isNaN(time.getTime()) ? time : null, x: facts ? facts.i32(20) : 0, y: facts ? facts.i32(24) : 0 });
    }
  }
  return remarks;
}
const FIELDS = { [T.slideNumber]: 'number', [T.dateTime]: 'time', [T.genericDate]: 'date', [T.header]: 'header', [T.footer]: 'footer', [T.rtfDate]: 'time' };
export function readTexts(records) {
  const blocks = [];
  let block = null;
  let action = null;
  const start = kind => { block = { kind, text: '', paragraphs: [], characters: [], ruler: null, fields: [], links: [], style: null }; blocks.push(block); };
  for (const record of records) {
    const { type } = record;
    if (type === T.textHeader) { start(record.u32(0)); action = null; continue; }
    if (!block && (type === T.textChars || type === T.textBytes)) start(4);
    if (!block) continue;
    if (type === T.textChars) block.text = record.wide();
    else if (type === T.textBytes) { let text = ''; for (const value of record.bytes()) text += String.fromCharCode(value); block.text = text; } else if (type === T.textStyle) block.style = record;
    else if (type === T.textRuler) block.ruler = readRuler(record);
    else if (FIELDS[type]) block.fields.push({ at: record.u32(0), kind: FIELDS[type], format: type === T.dateTime ? record.u8(4) : 0 });
    else if (type === T.interactive) { const atom = record.kid(T.interactiveAtom); action = record.instance === 0 && atom ? readAction(atom) : null; } else if (type === T.textLink && action) { block.links.push({ from: record.u32(0), to: record.u32(4), action }); action = null; }
  }
  for (const item of blocks) if (item.style) readRunLooks(item);
  return blocks;
}
function readRunLooks(block) {
  const cursor = new Cursor(block.style);
  const length = block.text.length + 1;
  let done = 0;
  while (done < length && cursor.left >= 10) { const count = cursor.u32(); const level = cursor.u16(); block.paragraphs.push({ from: done, to: done + count, level: Math.min(level, 4), look: readParagraphLook(cursor) }); done += count; if (!count) break; }
  done = 0;
  while (done < length && cursor.left >= 8) { const count = cursor.u32(); block.characters.push({ from: done, to: done + count, look: readCharacterLook(cursor) }); done += count; if (!count) break; }
  block.style = null;
}
export function readAction(atom) { return { link: atom.u32(4), action: atom.u8(8), jump: atom.u8(10), kind: atom.u8(12) }; }

// ---- shapes ------------------------------------------------------------------------------------------
const ARRAYS = new Set([0x145, 0x146, 0x151, 0x152, 0x155, 0x156, 0x157, 0x197, 0x1cf, 0x383, 0x3a0]);
export function readProperties(records) {
  const get = new Map();
  const data = new Map();
  for (const record of records) {
    const count = record.instance;
    let extra = count * 6;
    for (let index = 0; index < count && index * 6 + 6 <= record.size; index += 1) {
      const head = record.u16(index * 6);
      const id = head & 0x3fff;
      let value = record.u32(index * 6 + 2);
      // Yes-or-no settings share a number, and each table may answer only some of them.
      if ((id & 63) === 63 && get.has(id)) { const said = value >>> 16; const old = get.get(id); value = (((old | value) & 0xffff0000) | (old & 0xffff & ~said) | (value & said)) >>> 0; }
      get.set(id, value);
      if (head & 0x8000) {
        // Some files leave an array's own six-byte heading out of its length.
        const width = record.u16(extra + 4) === 0xfff0 ? 4 : record.u16(extra + 4);
        const size = ARRAYS.has(id) && value && record.u16(extra) * width === value ? value + 6 : value;
        data.set(id, record.bytes(extra, extra + size));
        extra += size;
      }
    }
  }
  return { get, data };
}
function readShape(record, isGroup = false) {
  const atom = record.kid(T.fsp);
  const flags = atom ? atom.u32(4) : 0;
  const { get, data } = readProperties([T.opt, T.opt2, T.opt3].flatMap(type => record.all(type)));
  const shape = { kind: atom ? atom.instance : 0, id: atom ? atom.u32(0) : 0, flags, props: get, data, isGroup, flipH: Boolean(flags & 0x40), flipV: Boolean(flags & 0x80), isConnector: Boolean(flags & 0x100), isBackground: Boolean(flags & 0x400), isDeleted: Boolean(flags & 8), isObject: Boolean(flags & 0x10), hasMaster: Boolean(flags & 0x20), box: null, inner: null, placeholder: null, texts: [], outline: null, action: null, object: null, numbering: null };
  const child = record.kid(T.childAnchor);
  const client = record.kid(T.clientAnchor);
  if (child) shape.box = { left: child.i32(0), top: child.i32(4), right: child.i32(8), bottom: child.i32(12) };
  else if (client) shape.box = client.size >= 16 ? { top: client.i32(0), left: client.i32(4), right: client.i32(8), bottom: client.i32(12) } : { top: client.i16(0), left: client.i16(2), right: client.i16(4), bottom: client.i16(6) };
  const inner = record.kid(T.fspgr);
  if (inner) shape.inner = { left: inner.i32(0), top: inner.i32(4), right: inner.i32(8), bottom: inner.i32(12) };
  const own = record.kid(T.clientData);
  if (own) {
    const holder = own.kid(T.placeholder);
    if (holder) shape.placeholder = { place: holder.i32(0), type: holder.u8(4), size: holder.u8(5) };
    const object = own.kid(T.oleRef);
    if (object) shape.object = object.u32(0);
    const click = own.all(T.interactive).find(item => item.instance === 0);
    if (click && click.kid(T.interactiveAtom)) shape.action = readAction(click.kid(T.interactiveAtom));
    shape.numbering = numberingIn(own);
  }
  const box = record.kid(T.textbox);
  if (box) { shape.texts = readTexts(box.kids); const outline = box.kid(T.outlineRef); if (outline) shape.outline = outline.u32(0); if (shape.texts[0] && !shape.texts[0].links.length) { const loose = readTexts(box.kids)[0]; if (loose) shape.texts[0] = loose; } }
  return shape;
}
function readGroup(record) {
  const kids = record.kids.filter(item => item.type === T.sp || item.type === T.spgr);
  const head = kids.length && kids[0].type === T.sp ? readShape(kids[0], true) : null;
  return { ...(head || { props: new Map(), data: new Map(), kind: 0 }), isGroup: true, children: kids.slice(head ? 1 : 0).map(item => (item.type === T.spgr ? readGroup(item) : readShape(item))).filter(item => !item.isDeleted) };
}
// The shapes of a slide or a master, its background, and which connectors are glued to what.
export function readDrawing(container) {
  const drawing = container.kid(T.drawing);
  const dg = drawing && drawing.kid(T.dg);
  if (!dg) return { shapes: [], background: null, joins: [] };
  const root = dg.kid(T.spgr);
  const loose = dg.all(T.sp).map(item => readShape(item));
  const solver = dg.kid(T.solver);
  return { shapes: root ? readGroup(root).children : [], background: loose.find(item => item.isBackground) || null, joins: solver ? solver.all(T.connectorRule).map(rule => ({ line: rule.u32(12), from: rule.u32(4), to: rule.u32(8), fromSite: rule.u32(16), toSite: rule.u32(20) })) : [] };
}
export function readScheme(container) {
  const record = container.all(T.colorScheme).find(item => item.instance === 1) || container.kid(T.colorScheme);
  if (!record) return null;
  return Array.from({ length: 8 }, (_, index) => [record.u8(index * 4), record.u8(index * 4 + 1), record.u8(index * 4 + 2)]);
}
