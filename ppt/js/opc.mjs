// Polymath Slides: the "package" inside a .pptx. A PowerPoint file is a ZIP of
// parts (one per slide, layout, picture, chart...) joined up by relationships.

import { parseXml, serializeXml, declareNamespaces, transitionalUri, element, XmlDocument } from './xml.mjs';
import { readZipDirectory, expandEntry, writeZip } from './zip.mjs';

const textDecoder = new TextDecoder('utf-8');
const textEncoder = new TextEncoder();

const RELATIONSHIP_ROOT = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const MICROSOFT_2007 = 'http://schemas.microsoft.com/office/2007/relationships/';
export const REL = {
  officeDocument: RELATIONSHIP_ROOT + 'officeDocument',
  slide: RELATIONSHIP_ROOT + 'slide',
  slideLayout: RELATIONSHIP_ROOT + 'slideLayout',
  slideMaster: RELATIONSHIP_ROOT + 'slideMaster',
  notesSlide: RELATIONSHIP_ROOT + 'notesSlide',
  notesMaster: RELATIONSHIP_ROOT + 'notesMaster',
  handoutMaster: RELATIONSHIP_ROOT + 'handoutMaster',
  theme: RELATIONSHIP_ROOT + 'theme',
  themeOverride: RELATIONSHIP_ROOT + 'themeOverride',
  image: RELATIONSHIP_ROOT + 'image',
  video: RELATIONSHIP_ROOT + 'video',
  audio: RELATIONSHIP_ROOT + 'audio',
  media: MICROSOFT_2007 + 'media',
  hyperlink: RELATIONSHIP_ROOT + 'hyperlink',
  chart: RELATIONSHIP_ROOT + 'chart',
  package: RELATIONSHIP_ROOT + 'package',
  oleObject: RELATIONSHIP_ROOT + 'oleObject',
  tableStyles: RELATIONSHIP_ROOT + 'tableStyles',
  presProps: RELATIONSHIP_ROOT + 'presProps',
  viewProps: RELATIONSHIP_ROOT + 'viewProps',
  comments: RELATIONSHIP_ROOT + 'comments',
  commentAuthors: RELATIONSHIP_ROOT + 'commentAuthors',
  diagramData: RELATIONSHIP_ROOT + 'diagramData',
  diagramDrawing: MICROSOFT_2007 + 'diagramDrawing',
  chartStyle: 'http://schemas.microsoft.com/office/2011/relationships/chartStyle',
  chartColors: 'http://schemas.microsoft.com/office/2011/relationships/chartColorStyle',
  modernComments: 'http://schemas.microsoft.com/office/2018/10/relationships/comments',
  modernAuthors: 'http://schemas.microsoft.com/office/2018/10/relationships/authors',
  coreProperties: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
  extendedProperties: RELATIONSHIP_ROOT + 'extended-properties',
  thumbnail: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail',
};

const PRESENTATIONML = 'application/vnd.openxmlformats-officedocument.presentationml.';
export const TYPE = {
  presentation: PRESENTATIONML + 'presentation.main+xml',
  template: PRESENTATIONML + 'template.main+xml',
  slideshow: PRESENTATIONML + 'slideshow.main+xml',
  macroPresentation: 'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml',
  slide: PRESENTATIONML + 'slide+xml',
  slideLayout: PRESENTATIONML + 'slideLayout+xml',
  slideMaster: PRESENTATIONML + 'slideMaster+xml',
  notesSlide: PRESENTATIONML + 'notesSlide+xml',
  notesMaster: PRESENTATIONML + 'notesMaster+xml',
  presProps: PRESENTATIONML + 'presProps+xml',
  viewProps: PRESENTATIONML + 'viewProps+xml',
  tableStyles: PRESENTATIONML + 'tableStyles+xml',
  comments: PRESENTATIONML + 'comments+xml',
  commentAuthors: PRESENTATIONML + 'commentAuthors+xml',
  modernComments: 'application/vnd.ms-powerpoint.comments+xml',
  modernAuthors: 'application/vnd.ms-powerpoint.authors+xml',
  theme: 'application/vnd.openxmlformats-officedocument.theme+xml',
  themeOverride: 'application/vnd.openxmlformats-officedocument.themeOverride+xml',
  oleObject: 'application/vnd.openxmlformats-officedocument.oleObject',
  chart: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml',
  workbook: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  coreProperties: 'application/vnd.openxmlformats-package.core-properties+xml',
  extendedProperties: 'application/vnd.openxmlformats-officedocument.extended-properties+xml',
  relationships: 'application/vnd.openxmlformats-package.relationships+xml',
};

export const MEDIA_TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp',
  svg: 'image/svg+xml', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff', emf: 'image/x-emf', wmf: 'image/x-wmf',
  pct: 'image/x-pict', pict: 'image/x-pict', heic: 'image/heic', avif: 'image/avif', ico: 'image/x-icon', wdp: 'image/vnd.ms-photo', emz: 'image/x-emz', wmz: 'image/x-wmz',
  mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', webm: 'video/webm', avi: 'video/x-msvideo', wmv: 'video/x-ms-wmv',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', aac: 'audio/aac', ogg: 'audio/ogg', wma: 'audio/x-ms-wma',
  xlsx: TYPE.workbook, vml: 'application/vnd.openxmlformats-officedocument.vmlDrawing',
};

export function extensionOf(name) {
  const match = /\.([A-Za-z0-9]+)$/.exec(name || '');
  return match ? match[1].toLowerCase() : '';
}

const directoryOf = name => name.slice(0, name.lastIndexOf('/') + 1);

export function resolveTarget(sourceName, target) {
  let path = String(target).replace(/\\/g, '/');
  try { path = decodeURI(path); } catch (error) { /* keep what was written */ }
  path = path.split('#')[0].split('?')[0];
  const segments = (path.startsWith('/') ? path : directoryOf(sourceName) + path).split('/');
  const output = [];
  for (const segment of segments) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') output.pop();
    else output.push(segment);
  }
  return '/' + output.join('/');
}

export function relativeTarget(sourceName, targetName) {
  const from = directoryOf(sourceName).split('/').filter(Boolean);
  const to = targetName.split('/').filter(Boolean);
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared += 1;
  return '../'.repeat(from.length - shared) + to.slice(shared).join('/');
}

const relationshipsNameFor = name => (name === '/' ? '/_rels/.rels' : directoryOf(name) + '_rels/' + name.slice(name.lastIndexOf('/') + 1) + '.rels');

export class Part {
  constructor(owner, name, contentType) {
    this.owner = owner;
    this.name = name;
    this.contentType = contentType;
    this.bytes = null;           // the content as loaded, or as set for a picture or video
    this.original = null;        // the untouched ZIP entry, copied back on save when nothing changed
    this.relationships = [];     // { id, type, target (part name or address), external }
    this.originalRelationships = null;
    this.document = null;        // the XML tree, once something has asked for it
    this.saved = null;           // the state at the last commit: { xml, bytes, relationships }
    this.changed = false;
  }

  get isXml() {
    return /[+/]xml$/.test(this.contentType) || this.name.endsWith('.xml') || this.name.endsWith('.rels') || this.name.endsWith('.vml');
  }

  get root() {
    if (!this.document) {
      this.document = parseXml(textDecoder.decode(this.bytes));
      if (!this.saved) this.saved = this.snapshotFromBytes();
    }
    return this.document.root;
  }
  set root(node) {
    this.document = new XmlDocument(node, this.document ? this.document.prolog : []);
    this.touch();
  }

  snapshotFromBytes() {
    return { bytes: this.bytes, xml: null, relationships: this.relationships.map(copyRelationship), contentType: this.contentType };
  }

  touch() {
    if (this.document && !this.saved) this.saved = this.snapshotFromBytes();
    this.changed = true;
    if (this.owner) this.owner.noteChange(this);
  }

  relation(id) {
    if (!id) return null;
    return this.relationships.find(item => item.id === id) || null;
  }
  relationsOf(type) { return this.relationships.filter(item => item.type === type); }
  // The part at the other end of a relationship id.
  related(id) {
    const relation = this.relation(id);
    return relation && !relation.external ? this.owner.part(relation.target) : null;
  }
  relatedByType(type) {
    const relation = this.relationships.find(item => item.type === type && !item.external);
    return relation ? this.owner.part(relation.target) : null;
  }
  nextRelationshipId() {
    let highest = 0;
    for (const item of this.relationships) {
      const match = /^rId(\d+)$/.exec(item.id);
      if (match) highest = Math.max(highest, Number(match[1]));
    }
    return 'rId' + (highest + 1);
  }
  // Join this part to another (or to a web address) and return the id.
  relate(target, type, { external = false, reuse = true } = {}) {
    const address = target instanceof Part ? target.name : target;
    if (reuse) {
      const existing = this.relationships.find(item => item.type === type && item.target === address && item.external === external);
      if (existing) return existing.id;
    }
    const id = this.nextRelationshipId();
    this.touch();
    this.relationships.push({ id, type, target: address, external });
    return id;
  }
  unrelate(id) {
    const index = this.relationships.findIndex(item => item.id === id);
    if (index >= 0) {
      this.touch();
      this.relationships.splice(index, 1);
    }
  }

  // What undo needs in order to put this part back.
  capture() {
    let xml = null;
    if (this.document) xml = serializeXml(new XmlDocument(declareNamespaces(this.document.root), this.document.prolog));
    return { xml, bytes: xml === null ? this.bytes : null, relationships: this.relationships.map(copyRelationship), contentType: this.contentType };
  }
  restore(state) {
    this.contentType = state.contentType;
    this.relationships = state.relationships.map(copyRelationship);
    if (state.xml !== null) this.document = parseXml(state.xml);
    else {
      this.document = null;
      this.bytes = state.bytes;
    }
    this.saved = state;
    this.changed = true;
  }

  contentBytes() {
    if (this.document && this.changed) {
      return textEncoder.encode(serializeXml(new XmlDocument(declareNamespaces(this.document.root), this.document.prolog)));
    }
    return this.bytes;
  }
}

const copyRelationship = item => ({ id: item.id, type: item.type, target: item.target, external: item.external });

export function sameState(first, second) {
  if (!first || !second) return first === second;
  if (first.contentType !== second.contentType) return false;
  if (first.xml !== second.xml) return false;
  if (first.xml === null && first.bytes !== second.bytes) return false;
  if (first.relationships.length !== second.relationships.length) return false;
  return first.relationships.every((item, index) => {
    const other = second.relationships[index];
    return item.id === other.id && item.type === other.type && item.target === other.target && item.external === other.external;
  });
}

export class Package {
  constructor() {
    this.parts = new Map();
    this.defaults = new Map([['rels', TYPE.relationships], ['xml', 'application/xml']]);
    this.root = new Part(this, '/', TYPE.relationships);
    this.lowerNames = new Map();
    this.onChange = null;
  }

  static async open(bytes) {
    const pack = new Package();
    const entries = new Map();
    for (const entry of readZipDirectory(bytes)) entries.set('/' + entry.name.replace(/\\/g, '/').replace(/^\/+/, ''), entry);
    const find = name => {
      if (entries.has(name)) return entries.get(name);
      const lower = name.toLowerCase();
      for (const [key, entry] of entries) if (key.toLowerCase() === lower) return entry;
      return null;
    };
    const typesEntry = find('/[Content_Types].xml');
    if (!typesEntry) throw new Error('This file is not a PowerPoint presentation.');
    const typesRoot = parseXml(textDecoder.decode(await expandEntry(typesEntry))).root;
    const overrides = new Map();
    for (const node of typesRoot.elements) {
      if (node.localName === 'Default') pack.defaults.set(node.get('Extension', '').toLowerCase(), node.get('ContentType', ''));
      else if (node.localName === 'Override') overrides.set(node.get('PartName', '').toLowerCase(), node.get('ContentType', ''));
    }
    const relationshipParts = [];
    for (const [name, entry] of entries) {
      if (entry === typesEntry) continue;
      if (/(^|\/)_rels\/[^/]*\.rels$/i.test(name)) { relationshipParts.push([name, entry]); continue; }
      const contentType = overrides.get(name.toLowerCase()) || pack.defaults.get(extensionOf(name)) || MEDIA_TYPES[extensionOf(name)] || 'application/octet-stream';
      const part = new Part(pack, name, contentType);
      part.original = entry;
      pack.register(part);
    }
    await Promise.all([...pack.parts.values()].map(async part => { part.bytes = await expandEntry(part.original); }));
    for (const [name, entry] of relationshipParts) {
      const match = /^(.*\/)_rels\/([^/]*)\.rels$/i.exec(name);
      const ownerName = match[1] + match[2];
      const owner = ownerName === '/' ? pack.root : pack.part(ownerName);
      if (!owner) continue;
      let root;
      try { root = parseXml(textDecoder.decode(await expandEntry(entry))).root; } catch (error) { continue; }
      owner.relationships = root.elements.filter(node => node.localName === 'Relationship').map(node => {
        const external = node.get('TargetMode', '').toLowerCase() === 'external';
        const type = transitionalUri(node.get('Type', ''));
        const target = node.get('Target', '');
        return { id: node.get('Id', ''), type, target: external || target.startsWith('#') ? target : resolveTarget(owner.name, target), external: external || target.startsWith('#') };
      });
      owner.originalRelationships = { entry, snapshot: JSON.stringify(owner.relationships) };
    }
    // Point relationships at the exact name of the part they mean, whatever the case written.
    for (const part of [pack.root, ...pack.parts.values()]) {
      for (const relation of part.relationships) {
        if (relation.external) continue;
        const target = pack.part(relation.target);
        if (target) relation.target = target.name;
      }
      if (part.originalRelationships) part.originalRelationships.snapshot = JSON.stringify(part.relationships);
    }
    pack.originalOverrides = overrides;
    return pack;
  }

  register(part) {
    this.parts.set(part.name, part);
    this.lowerNames.set(part.name.toLowerCase(), part.name);
  }
  part(name) {
    if (!name) return null;
    return this.parts.get(name) || this.parts.get(this.lowerNames.get(String(name).toLowerCase())) || null;
  }
  noteChange(part) { if (this.onChange) this.onChange(part); }

  // nextName('/ppt/slides/slide', '.xml') is the first free number.
  nextName(stem, suffix) {
    let number = 1;
    for (const name of this.parts.keys()) {
      if (name.toLowerCase().startsWith(stem.toLowerCase())) {
        const match = /^(\d+)/.exec(name.slice(stem.length));
        if (match) number = Math.max(number, Number(match[1]) + 1);
      }
    }
    return stem + number + suffix;
  }
  addXml(name, contentType, root) {
    const part = new Part(this, name, contentType);
    part.document = new XmlDocument(root);
    part.changed = true;
    this.register(part);
    this.noteChange(part);
    return part;
  }
  addBytes(name, contentType, bytes) {
    const part = new Part(this, name, contentType);
    part.bytes = bytes;
    part.changed = true;
    this.register(part);
    this.noteChange(part);
    return part;
  }
  // The same picture used twice is stored once.
  addMedia(bytes, extension, contentType = null) {
    const type = contentType || MEDIA_TYPES[extension] || 'application/octet-stream';
    for (const part of this.parts.values()) {
      if (part.name.startsWith('/ppt/media/') && part.bytes && part.bytes.length === bytes.length && extensionOf(part.name) === extension && sameBytes(part.bytes, bytes)) return part;
    }
    const stem = type.startsWith('image/') ? '/ppt/media/image' : '/ppt/media/media';
    return this.addBytes(this.nextName(stem, '.' + extension), type, bytes);
  }
  removePart(part) {
    this.noteChange(part);
    this.parts.delete(part.name);
    this.lowerNames.delete(part.name.toLowerCase());
  }

  reachable() {
    const seen = new Set();
    const queue = [this.root];
    while (queue.length) {
      const part = queue.pop();
      for (const relation of part.relationships) {
        if (relation.external) continue;
        const target = this.part(relation.target);
        if (target && !seen.has(target)) { seen.add(target); queue.push(target); }
      }
    }
    return seen;
  }

  async save(onProgress = null) {
    const live = this.reachable();
    const entries = [];
    const overrides = [];
    const extensions = new Map();
    for (const part of this.parts.values()) {
      if (!live.has(part)) continue;
      const extension = extensionOf(part.name);
      const standard = this.defaults.get(extension);
      if (standard === part.contentType && extension !== 'xml') extensions.set(extension, standard);
      else if (part.contentType.startsWith('image/') || part.contentType.startsWith('video/') || part.contentType.startsWith('audio/')) {
        if (!extensions.has(extension) && !standard) extensions.set(extension, part.contentType);
        else if ((extensions.get(extension) || standard) !== part.contentType) overrides.push([part.name, part.contentType]);
        else extensions.set(extension, part.contentType);
      } else overrides.push([part.name, part.contentType]);
    }
    extensions.set('rels', TYPE.relationships);
    extensions.set('xml', 'application/xml');
    const types = element('Types', { xmlns: 'http://schemas.openxmlformats.org/package/2006/content-types' });
    for (const [extension, type] of [...extensions].sort()) types.append(element('Default', { Extension: extension, ContentType: type }));
    for (const [name, type] of overrides) types.append(element('Override', { PartName: encodePartName(name), ContentType: type }));
    entries.push({ name: '[Content_Types].xml', bytes: textEncoder.encode(serializeXml(types)) });

    const pushRelationships = part => {
      if (!part.relationships.length) return;
      const name = relationshipsNameFor(part.name).slice(1);
      if (part.originalRelationships && part.originalRelationships.snapshot === JSON.stringify(part.relationships)) {
        entries.push({ name, original: part.originalRelationships.entry });
        return;
      }
      const root = element('Relationships', { xmlns: 'http://schemas.openxmlformats.org/package/2006/relationships' });
      for (const relation of part.relationships) {
        const node = element('Relationship', { Id: relation.id, Type: relation.type, Target: relation.external ? relation.target : encodePartName(relativeTarget(part.name, relation.target)) });
        if (relation.external) node.set('TargetMode', 'External');
        root.append(node);
      }
      entries.push({ name, bytes: textEncoder.encode(serializeXml(root)) });
    };
    pushRelationships(this.root);
    for (const part of this.parts.values()) {
      if (!live.has(part)) continue;
      const name = part.name.slice(1);
      if (part.original && !part.changed) entries.push({ name, original: part.original });
      else entries.push({ name, bytes: part.contentBytes() });
      pushRelationships(part);
    }
    return writeZip(entries, onProgress);
  }
}

function encodePartName(name) {
  return name.replace(/[^A-Za-z0-9/._\-()~!$&'*+,;=:@%]/g, character => encodeURIComponent(character));
}

export function sameBytes(first, second) {
  if (first === second) return true;
  if (first.length !== second.length) return false;
  for (let index = 0; index < first.length; index += 1) if (first[index] !== second[index]) return false;
  return true;
}
