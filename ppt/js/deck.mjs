// Polymath Slides: the open presentation.
//
// A Deck wraps the package with the things people think in: slides, layouts,
// masters, notes, sections. Every change goes through deck.edit(), which records
// what each touched part looked like before and after. That record is the undo
// history, so undo works for everything the app can do without any feature
// having to write its own reverse.

import { element, fragment, textElement, parseXml, serializeXml, cloneWithNamespaces } from './xml.mjs';
import { Package, Part, REL, TYPE, sameState, extensionOf } from './opc.mjs';
import { Theme, ColorContext, readColorMap } from './color.mjs';
import { ORDER } from './schema.mjs';

const textDecoder = new TextDecoder('utf-8');
const HISTORY_LIMIT = 300;
const MERGE_WINDOW_MS = 1500;
const SECTION_EXTENSION = '{521415D9-36F7-43E2-AB2F-B90AF26B5E84}';
const CREATION_EXTENSION = '{BB962C8B-B14F-4D97-AF65-F5344CB8AC3E}';

export const newGuid = () => {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `{${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}}`;
};
const randomId = () => String(globalThis.crypto.getRandomValues(new Uint32Array(1))[0] >>> 1 || 1);

// Shape elements that can sit in a slide's shape tree.
export const SHAPE_NAMES = ['p:sp', 'p:pic', 'p:graphicFrame', 'p:grpSp', 'p:cxnSp', 'p:contentPart'];

// AlternateContent holds the same thing in a newer and an older form.
const UNDERSTOOD = new Set(['a14', 'p14', 'p15', 'a16', 'asvg', 'adec', 'ahyp', 'p159', 'c14', 'c16r2']);
export function chosenAlternative(node) {
  for (const choice of node.all('mc:Choice')) {
    // Ink is kept as its own part; the picture beside it is what can be shown.
    if (choice.child('p:contentPart') && node.child('mc:Fallback')) continue;
    const needs = choice.get('Requires', '').split(/\s+/).filter(Boolean);
    if (needs.every(prefix => UNDERSTOOD.has(prefix))) return choice;
  }
  return node.child('mc:Fallback') || node.child('mc:Choice');
}

// The drawable shapes of a tree or group, looking inside AlternateContent.
export function shapesIn(container) {
  const shapes = [];
  if (!container) return shapes;
  for (const node of container.children) {
    if (!node.name) continue;
    if (SHAPE_NAMES.includes(node.name)) shapes.push(node);
    else if (node.name === 'mc:AlternateContent') {
      const chosen = chosenAlternative(node);
      if (chosen) for (const inner of chosen.children) if (SHAPE_NAMES.includes(inner.name)) shapes.push(inner);
    }
  }
  return shapes;
}
// What must be moved or removed when a shape is: its AlternateContent wrapper, if it has one.
export function shapeHolder(shape) {
  const parent = shape.parent;
  return parent && (parent.name === 'mc:Choice' || parent.name === 'mc:Fallback') ? parent.parent : shape;
}
export function* allShapes(container) {
  for (const shape of shapesIn(container)) {
    yield shape;
    if (shape.name === 'p:grpSp') yield* allShapes(shape);
  }
}

export const nonVisual = shape => shape.children.find(node => node.name && /^p:nv\w+Pr$/.test(node.name)) || null;
export const drawingProperties = shape => { const holder = nonVisual(shape); return holder ? holder.child('p:cNvPr') : null; };
export const applicationProperties = shape => { const holder = nonVisual(shape); return holder ? holder.child('p:nvPr') : null; };
export const shapeId = shape => { const node = drawingProperties(shape); return node ? node.number('id', 0) : 0; };
export const shapeName = shape => { const node = drawingProperties(shape); return node ? node.get('name', '') : ''; };
export const placeholderOf = shape => { const node = applicationProperties(shape); return node ? node.child('p:ph') : null; };
export const isHidden = shape => { const node = drawingProperties(shape); return Boolean(node && node.flag('hidden')); };

export class Deck {
  constructor(pack) {
    this.package = pack;
    this.undoStack = [];
    this.redoStack = [];
    this.transaction = null;
    this.listeners = new Map();
    this.caches = { slides: null, themes: new Map(), contexts: new Map() };
    this.version = 0;
    this.savedVersion = 0;
    this.captureView = null;   // the editor supplies these, so undo also brings back the selection
    this.restoreView = null;
    this.presentationPart = pack.root.relatedByType(REL.officeDocument);
    if (!this.presentationPart) {
      this.presentationPart = [...pack.parts.values()].find(part => /presentation.*main\+xml$/.test(part.contentType)) || null;
    }
    if (!this.presentationPart || !/presentationml|ms-powerpoint/.test(this.presentationPart.contentType)) {
      throw new Error('This file is not a PowerPoint presentation.');
    }
    pack.onChange = part => this.noteChange(part);
  }

  static async open(bytes) {
    return new Deck(await Package.open(bytes));
  }

  get presentation() { return this.presentationPart.root; }

  // ---- events --------------------------------------------------------------
  on(event, listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(listener);
    return () => this.listeners.get(event).delete(listener);
  }
  emit(event, detail) {
    for (const listener of this.listeners.get(event) || []) listener(detail);
  }

  // ---- changes and undo ----------------------------------------------------
  noteChange(part) {
    this.dropCaches(part);
    if (!this.transaction || this.transaction.has(part)) return;
    const present = this.package.parts.get(part.name) === part && (part.saved || part.original);
    this.transaction.set(part, present ? part.saved || part.snapshotFromBytes() : null);
  }
  // Makes the deck as it stands now the starting point: nothing to undo or save.
  settle() {
    for (const part of [this.package.root, ...this.package.parts.values()]) if (!part.original || part.changed) part.saved = part.capture();
    this.undoStack = [];
    this.redoStack = [];
    this.version = 0;
    this.savedVersion = 0;
  }
  dropCaches(part) {
    this.caches.slides = null;
    this.caches.themes.delete(part);
    this.caches.contexts.clear();
  }
  get dirty() { return this.version !== this.savedVersion; }
  markSaved() { this.savedVersion = this.version; this.emit('saved'); }

  edit(label, action, { merge = null } = {}) {
    if (this.transaction) return action();
    this.transaction = new Map();
    const viewBefore = this.captureView ? this.captureView() : null;
    let result;
    try {
      result = action();
    } catch (error) {
      const partial = this.transaction;
      this.transaction = null;
      for (const [part, before] of partial) this.applyState(part, before);
      this.emit('change', { parts: new Set(partial.keys()), label, source: 'rollback' });
      throw error;
    }
    this.commit(label, merge, viewBefore);
    return result;
  }

  commit(label, merge, viewBefore) {
    const touched = this.transaction;
    this.transaction = null;
    const changes = [];
    for (const [part, recorded] of touched) {
      let before = recorded;
      const present = this.package.parts.get(part.name) === part || part === this.package.root;
      const after = present ? part.capture() : null;
      if (before && before.xml === null && after && after.xml !== null && before.bytes) {
        try { before = { ...before, xml: serializeXml(parseXml(textDecoder.decode(before.bytes))), bytes: null }; } catch (error) { /* keep the bytes */ }
      }
      part.saved = after;
      if (!before && !after) continue;
      if (sameState(before, after)) continue;
      changes.push({ part, before, after });
    }
    if (!changes.length) return;
    this.version += 1;
    const now = Date.now();
    const last = this.undoStack[this.undoStack.length - 1];
    if (merge && last && last.merge === merge && now - last.time < MERGE_WINDOW_MS && !this.redoStack.length) {
      for (const change of changes) {
        const earlier = last.changes.find(item => item.part === change.part);
        if (earlier) earlier.after = change.after;
        else last.changes.push(change);
      }
      last.time = now;
    } else {
      this.undoStack.push({ label, merge, time: now, changes, viewBefore, viewAfter: null });
      if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    }
    this.redoStack = [];
    this.emit('change', { parts: new Set(changes.map(change => change.part)), label, source: 'edit' });
  }

  // Later typing should start a new undo step (after moving the caret, say).
  breakMerge() {
    const last = this.undoStack[this.undoStack.length - 1];
    if (last) last.merge = null;
  }

  applyState(part, state) {
    if (state === null) {
      this.package.parts.delete(part.name);
      this.package.lowerNames.delete(part.name.toLowerCase());
    } else {
      if (part !== this.package.root) this.package.register(part);
      part.restore(state);
    }
    this.dropCaches(part);
  }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  undo() {
    const step = this.undoStack.pop();
    if (!step) return null;
    step.viewAfter = this.captureView ? this.captureView() : null;
    for (const change of step.changes) this.applyState(change.part, change.before);
    this.redoStack.push(step);
    this.version += 1;
    this.emit('change', { parts: new Set(step.changes.map(change => change.part)), label: step.label, source: 'undo' });
    if (this.restoreView && step.viewBefore) this.restoreView(step.viewBefore);
    return step;
  }
  redo() {
    const step = this.redoStack.pop();
    if (!step) return null;
    for (const change of step.changes) this.applyState(change.part, change.after);
    this.undoStack.push(step);
    step.merge = null;
    this.version += 1;
    this.emit('change', { parts: new Set(step.changes.map(change => change.part)), label: step.label, source: 'redo' });
    if (this.restoreView && step.viewAfter) this.restoreView(step.viewAfter);
    return step;
  }

  // ---- size ------------------------------------------------------------------
  get slideSize() {
    const node = this.presentation.child('p:sldSz');
    return { width: node ? node.number('cx', 12192000) : 12192000, height: node ? node.number('cy', 6858000) : 6858000 };
  }
  get notesSize() {
    const node = this.presentation.child('p:notesSz');
    return { width: node ? node.number('cx', 6858000) : 6858000, height: node ? node.number('cy', 9144000) : 9144000 };
  }

  // ---- slides ----------------------------------------------------------------
  // [{ id, part, node }] in order.
  get slides() {
    if (this.caches.slides) return this.caches.slides;
    const list = this.presentation.child('p:sldIdLst');
    const slides = [];
    for (const node of list ? list.all('p:sldId') : []) {
      const part = this.presentationPart.related(node.get('r:id'));
      if (part && part.isXml) slides.push({ id: node.number('id'), part, node });
    }
    this.caches.slides = slides;
    return slides;
  }
  indexOf(part) { return this.slides.findIndex(slide => slide.part === part); }
  slideNumber(part) {
    const index = this.indexOf(part);
    return index < 0 ? null : index + this.presentation.number('firstSlideNum', 1);
  }
  isHiddenSlide(part) { return part.root.has('show') && !part.root.flag('show', true); }

  kindOf(part) {
    if (part.contentType === TYPE.slide) return 'slide';
    if (part.contentType === TYPE.slideLayout) return 'layout';
    if (part.contentType === TYPE.slideMaster) return 'master';
    if (part.contentType === TYPE.notesSlide) return 'notes';
    if (part.contentType === TYPE.notesMaster) return 'notesMaster';
    // Anything else that changes with a slide: a picture, a chart, a list of comments.
    if (!part.isXml) return 'other';
    return { 'p:sldLayout': 'layout', 'p:sldMaster': 'master', 'p:sld': 'slide' }[part.root.name] || 'other';
  }
  layoutOf(part) { return this.kindOf(part) === 'slide' ? part.relatedByType(REL.slideLayout) : null; }
  masterOf(part) {
    const kind = this.kindOf(part);
    if (kind === 'master' || kind === 'notesMaster') return part;
    if (kind === 'layout') return part.relatedByType(REL.slideMaster);
    if (kind === 'notes') return part.relatedByType(REL.notesMaster);
    const layout = this.layoutOf(part);
    return layout ? layout.relatedByType(REL.slideMaster) : null;
  }
  themePartOf(part) {
    const master = this.masterOf(part);
    return master ? master.relatedByType(REL.theme) : this.presentationPart.relatedByType(REL.theme);
  }
  themeOf(part) {
    const themePart = this.themePartOf(part);
    if (!themePart) return new Theme(null);
    const override = part.relatedByType(REL.themeOverride);
    const key = override || themePart;
    if (!this.caches.themes.has(key)) this.caches.themes.set(key, new Theme(themePart.root, override ? override.root : null));
    return this.caches.themes.get(key);
  }
  colorsOf(part) {
    const master = this.masterOf(part);
    let map = readColorMap(master ? master.root.child('p:clrMap') : null);
    for (const source of [this.layoutOf(part), part]) {
      if (!source || source === master) continue;
      const override = source.root.path('p:clrMapOvr/a:overrideClrMapping');
      if (override) map = readColorMap(override);
    }
    return new ColorContext(this.themeOf(part), map);
  }

  get masters() {
    const list = this.presentation.child('p:sldMasterIdLst');
    return (list ? list.all('p:sldMasterId') : []).map(node => this.presentationPart.related(node.get('r:id'))).filter(Boolean);
  }
  layoutsOf(master) {
    const list = master.root.child('p:sldLayoutIdLst');
    return (list ? list.all('p:sldLayoutId') : []).map(node => master.related(node.get('r:id'))).filter(Boolean);
  }
  get layouts() { return this.masters.flatMap(master => this.layoutsOf(master)); }
  layoutName(layout) { return layout.root.child('p:cSld').get('name') || 'Layout'; }
  slidesUsing(layout) { return this.slides.filter(slide => this.layoutOf(slide.part) === layout); }

  tree(part) { return part.root.child('p:cSld').ensure('p:spTree', ORDER.slideData); }
  nextShapeId(part) {
    let highest = 1;
    for (const node of part.root.descendants('p:cNvPr')) highest = Math.max(highest, node.number('id', 0));
    return highest + 1;
  }

  // ---- adding, copying, removing, moving slides -------------------------------
  nextSlideId() {
    const list = this.presentation.child('p:sldIdLst');
    let highest = 255;
    for (const node of list ? list.all('p:sldId') : []) highest = Math.max(highest, node.number('id'));
    return highest + 1;
  }
  insertSlidePart(part, index) {
    const list = this.presentation.ensure('p:sldIdLst', ORDER.presentation);
    const relationId = this.presentationPart.relate(part, REL.slide, { reuse: false });
    const id = this.nextSlideId();
    const node = element('p:sldId', { id, 'r:id': relationId });
    const existing = list.all('p:sldId');
    if (index >= existing.length) {
      const last = existing[existing.length - 1];
      if (last) list.insertAfter(last, node); else list.insertAt(0, node);
    } else list.insertBefore(existing[index], node);
    this.presentationPart.touch();
    this.placeInSection(id, index);
    this.caches.slides = null;
    return part;
  }
  addSlide(layout, index = this.slides.length) {
    return this.edit('New slide', () => {
      const root = fragment(`<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`);
      const part = this.package.addXml(this.package.nextName('/ppt/slides/slide', '.xml'), TYPE.slide, root);
      part.relate(layout, REL.slideLayout);
      this.stampCreation(part);
      const neighbour = this.slides[Math.max(0, Math.min(index, this.slides.length) - 1)];
      const footers = neighbour ? shapesIn(this.tree(neighbour.part)).map(shape => placeholderOf(shape)).filter(Boolean).map(node => node.get('type')).filter(type => ['dt', 'ftr', 'sldNum'].includes(type)) : [];
      this.addPlaceholders(part, layout, footers);
      this.insertSlidePart(part, index);
      return part;
    });
  }
  // Gives a slide the empty placeholders its layout asks for.
  addPlaceholders(part, layout, footers = []) {
    const tree = this.tree(part);
    const present = shapesIn(tree).map(placeholderOf).filter(Boolean);
    for (const source of shapesIn(this.tree(layout))) {
      const placeholder = placeholderOf(source);
      if (!placeholder) continue;
      const type = placeholder.get('type', 'obj');
      if (['dt', 'ftr', 'sldNum', 'hdr'].includes(type) && !footers.includes(type)) continue;
      if (present.some(other => samePlaceholder(other, placeholder))) continue;
      tree.append(emptyPlaceholder(placeholder, source, this.nextShapeId(part)));
    }
    part.touch();
  }
  stampCreation(part) {
    const data = part.root.child('p:cSld');
    const list = data.ensure('p:extLst', ORDER.slideData);
    let extension = list.all('p:ext').find(node => node.get('uri') === CREATION_EXTENSION);
    if (!extension) {
      extension = element('p:ext', { uri: CREATION_EXTENSION });
      list.append(extension);
    }
    extension.clear();
    extension.append(element('p14:creationId', { 'xmlns:p14': 'http://schemas.microsoft.com/office/powerpoint/2010/main', val: randomId() }));
  }

  // A copy of a part and of everything that belongs to it alone (charts, their
  // workbooks, diagrams, notes). Pictures, layouts and links are shared.
  clonePart(part, target = this, { keepLayout = true } = {}) {
    const stem = part.name.replace(/\d*\.[^./]+$/, '');
    const suffix = part.name.slice(part.name.lastIndexOf('.'));
    const name = target.package.nextName(stem, suffix);
    const copy = part.isXml && isReadableXml(part)
      ? target.package.addXml(name, part.contentType, cloneRoot(part))
      : target.package.addBytes(name, part.contentType, part.contentBytes());
    for (const relation of part.relationships) {
      if (relation.external) { copy.relationships.push({ ...relation }); continue; }
      const other = this.package.part(relation.target);
      if (!other) continue;
      if (relation.type === REL.slideLayout && !keepLayout) continue;
      if (relation.type === REL.comments || relation.type === REL.modernComments) continue;
      if (OWNED_RELATIONSHIPS.has(relation.type)) {
        const child = this.clonePart(other, target);
        if (relation.type === REL.notesSlide) {
          for (const back of child.relationships) if (back.type === REL.slide) back.target = copy.name;
        }
        copy.relationships.push({ ...relation, target: child.name });
      } else if (target === this) copy.relationships.push({ ...relation });
      else if (/^(image|video|audio)\//.test(other.contentType) || other.name.startsWith('/ppt/media/')) {
        copy.relationships.push({ ...relation, target: target.package.addMedia(other.bytes, extensionOf(other.name), other.contentType).name });
      } else if (relation.type !== REL.slide && relation.type !== REL.notesMaster) {
        copy.relationships.push({ ...relation, target: this.clonePart(other, target).name });
      }
    }
    return copy;
  }

  duplicateSlides(parts) {
    return this.edit(parts.length > 1 ? 'Duplicate slides' : 'Duplicate slide', () => {
      const last = Math.max(...parts.map(part => this.indexOf(part)));
      const copies = [];
      parts.slice().sort((a, b) => this.indexOf(a) - this.indexOf(b)).forEach((part, offset) => {
        const copy = this.clonePart(part);
        this.stampCreation(copy);
        this.insertSlidePart(copy, last + 1 + offset);
        copies.push(copy);
      });
      return copies;
    });
  }

  deleteSlides(parts) {
    return this.edit(parts.length > 1 ? 'Delete slides' : 'Delete slide', () => {
      const removed = this.slides.filter(slide => parts.includes(slide.part));
      const removedIds = new Set(removed.map(slide => slide.id));
      for (const slide of removed) {
        const relationId = slide.node.get('r:id');
        slide.node.detach();
        this.dropFromCustomShows(relationId);
        this.presentationPart.unrelate(relationId);
      }
      this.presentationPart.touch();
      this.forgetSections(removedIds);
      this.caches.slides = null;
      // A link on another slide that jumped to a deleted slide has nowhere to go.
      for (const slide of this.slides) {
        for (const relation of [...slide.part.relationships]) {
          if (relation.type !== REL.slide || !parts.some(part => part.name === relation.target)) continue;
          for (const name of ['a:hlinkClick', 'a:hlinkHover', 'a:hlinkMouseOver']) {
            for (const link of [...slide.part.root.descendants(name)]) if (link.get('r:id') === relation.id) link.detach();
          }
          slide.part.unrelate(relation.id);
        }
      }
      for (const part of parts) {
        const notes = part.relatedByType(REL.notesSlide);
        if (notes) this.package.removePart(notes);
        this.package.removePart(part);
      }
    });
  }
  dropFromCustomShows(relationId) {
    const list = this.presentation.child('p:custShowLst');
    if (!list) return;
    for (const node of [...list.descendants('p:sld')]) if (node.get('r:id') === relationId) node.detach();
  }

  // Moves slides so that they sit before the slide now at `index`.
  moveSlides(parts, index) {
    const slides = this.slides;
    const moving = slides.filter(slide => parts.includes(slide.part));
    if (!moving.length) return;
    const anchor = slides.slice(index).find(slide => !moving.includes(slide)) || null;
    this.edit(moving.length > 1 ? 'Move slides' : 'Move slide', () => {
      const list = this.presentation.child('p:sldIdLst');
      for (const slide of moving) slide.node.detach();
      for (const slide of moving) {
        if (anchor) list.insertBefore(anchor.node, slide.node);
        else list.insertAt(list.all('p:sldId').length, slide.node);
      }
      this.presentationPart.touch();
      this.caches.slides = null;
      const position = this.slides.findIndex(slide => slide.id === moving[0].id);
      const before = this.slides[position - 1];
      this.rebuildSections(new Map(moving.map(slide => [slide.id, before ? before.id : anchor ? anchor.id : null])));
    });
  }

  setHidden(parts, hidden) {
    this.edit(hidden ? 'Hide slide' : 'Show slide', () => {
      for (const part of parts) { part.root.set('show', hidden ? '0' : null); part.touch(); }
    });
  }

  // ---- sections --------------------------------------------------------------
  sectionList(create = false) {
    let holder = this.presentation.child('p:extLst');
    if (!holder && !create) return null;
    if (!holder) holder = this.presentation.ensure('p:extLst', ORDER.presentation);
    let extension = holder.all('p:ext').find(node => node.get('uri') === SECTION_EXTENSION);
    if (!extension && !create) return null;
    if (!extension) {
      extension = element('p:ext', { uri: SECTION_EXTENSION });
      holder.insertAt(0, extension);
    }
    return extension.child('p14:sectionLst') || (create ? extension.ensure('p14:sectionLst') : null);
  }
  get sections() {
    const list = this.sectionList();
    if (!list) return [];
    return list.all('p14:section').map(node => ({
      node, name: node.get('name', 'Untitled section'), id: node.get('id', ''),
      slideIds: (node.child('p14:sldIdLst') ? node.child('p14:sldIdLst').all('p14:sldId') : []).map(item => item.number('id')),
    }));
  }
  writeSection(node, ids) {
    const list = node.ensure('p14:sldIdLst', ['p14:sldIdLst', 'p14:extLst']);
    list.clear();
    for (const id of ids) list.append(element('p14:sldId', { id }));
  }
  placeInSection(id, index) {
    const sections = this.sections;
    if (!sections.length) return;
    const order = this.presentation.child('p:sldIdLst').all('p:sldId').map(node => node.number('id'));
    const neighbour = order[index - 1] !== undefined ? order[index - 1] : order[index + 1];
    const home = sections.find(section => section.slideIds.includes(neighbour)) || sections[0];
    const members = new Set([...home.slideIds, id]);
    this.writeSection(home.node, order.filter(item => members.has(item)));
  }
  forgetSections(ids) {
    for (const section of this.sections) {
      const kept = section.slideIds.filter(id => !ids.has(id));
      if (kept.length !== section.slideIds.length) this.writeSection(section.node, kept);
    }
  }
  rebuildSections(movedNextTo) {
    const sections = this.sections;
    if (!sections.length) return;
    const home = new Map();
    sections.forEach((section, index) => section.slideIds.forEach(id => home.set(id, index)));
    for (const [id, neighbour] of movedNextTo) if (home.has(neighbour)) home.set(id, home.get(neighbour));
    const order = this.slides.map(slide => slide.id);
    sections.forEach((section, index) => this.writeSection(section.node, order.filter(id => (home.has(id) ? home.get(id) : 0) === index)));
  }
  addSection(name, firstSlideIndex) {
    return this.edit('Add section', () => {
      const list = this.sectionList(true);
      const order = this.slides.map(slide => slide.id);
      if (!this.sections.length && firstSlideIndex > 0) {
        const node = element('p14:section', { name: 'Default Section', id: newGuid() });
        list.append(node);
        this.writeSection(node, order);
      }
      const startId = order[firstSlideIndex];
      const sections = this.sections;
      const current = sections.find(section => section.slideIds.includes(startId));
      const node = element('p14:section', { name, id: newGuid() });
      if (current) {
        const at = current.slideIds.indexOf(startId);
        list.insertAfter(current.node, node);
        this.writeSection(node, current.slideIds.slice(at));
        this.writeSection(current.node, current.slideIds.slice(0, at));
        if (at === 0) current.node.detach();
      } else {
        list.append(node);
        this.writeSection(node, order.slice(firstSlideIndex));
      }
      this.presentationPart.touch();
    });
  }
  renameSection(node, name) { this.edit('Rename section', () => { node.set('name', name); this.presentationPart.touch(); }); }
  removeSection(node, { withSlides = false } = {}) {
    this.edit('Remove section', () => {
      const sections = this.sections;
      const index = sections.findIndex(section => section.node === node);
      if (index < 0) return;
      const ids = sections[index].slideIds;
      if (withSlides) this.deleteSlides(this.slides.filter(slide => ids.includes(slide.id)).map(slide => slide.part));
      else {
        const receiver = sections[index - 1] || sections[index + 1];
        if (receiver) this.writeSection(receiver.node, index > 0 ? [...receiver.slideIds, ...ids] : [...ids, ...receiver.slideIds]);
      }
      node.detach();
      const list = this.sectionList();
      if (list && !list.all('p14:section').length) list.parent.detach();
      const holder = this.presentation.child('p:extLst');
      if (holder && !holder.elements.length) holder.detach();
      this.presentationPart.touch();
    });
  }

  // ---- layouts ---------------------------------------------------------------
  // Puts a slide on another layout, matching up what is already on it.
  applyLayout(parts, layout) {
    this.edit('Change layout', () => {
      for (const part of parts) {
        const old = part.relationships.find(item => item.type === REL.slideLayout);
        part.touch();
        if (old) old.target = layout.name;
        else part.relate(layout, REL.slideLayout);
        const wanted = shapesIn(this.tree(layout)).map(shape => ({ shape, placeholder: placeholderOf(shape) })).filter(item => item.placeholder && !['dt', 'ftr', 'sldNum', 'hdr'].includes(item.placeholder.get('type', 'obj')));
        const taken = new Set();
        const mine = shapesIn(this.tree(part)).map(shape => ({ shape, placeholder: placeholderOf(shape) })).filter(item => item.placeholder && !['dt', 'ftr', 'sldNum', 'hdr'].includes(item.placeholder.get('type', 'obj')));
        const claim = (item, test) => {
          const match = wanted.find(candidate => !taken.has(candidate) && test(candidate.placeholder));
          if (!match) return false;
          taken.add(match);
          item.matched = true;
          for (const key of ['type', 'idx', 'orient', 'sz']) item.placeholder.set(key, match.placeholder.get(key));
          return true;
        };
        for (const item of mine) claim(item, other => family(other) === 'title' && family(item.placeholder) === 'title');
        for (const item of mine) if (!item.matched) claim(item, other => family(other) !== 'title' && other.get('idx', '0') === item.placeholder.get('idx', '0') && other.get('type', 'obj') === item.placeholder.get('type', 'obj'));
        for (const item of mine) if (!item.matched) claim(item, other => family(other) === family(item.placeholder));
        for (const item of mine) {
          if (item.matched) continue;
          // Nothing on the new layout holds it: drop it if empty, keep it where it was if not.
          if (isEmptyPlaceholder(item.shape)) shapeHolder(item.shape).detach();
        }
        this.addPlaceholders(part, layout, []);
      }
    });
  }

  // ---- speaker notes ---------------------------------------------------------
  notesPart(slidePart) { return slidePart.relatedByType(REL.notesSlide); }
  notesBody(slidePart) {
    const notes = this.notesPart(slidePart);
    if (!notes) return null;
    const shapes = shapesIn(this.tree(notes));
    const body = shapes.find(shape => { const node = placeholderOf(shape); return node && node.get('type') === 'body'; });
    return body ? body.child('p:txBody') : null;
  }
  notesText(slidePart) {
    const body = this.notesBody(slidePart);
    if (!body) return '';
    return body.all('a:p').map(paragraph => paragraph.elements.map(node => (node.name === 'a:br' ? '\n' : node.name === 'a:r' || node.name === 'a:fld' ? (node.child('a:t') ? node.child('a:t').textContent : '') : '')).join('')).join('\n');
  }
  setNotes(slidePart, text, createNotes) {
    if (text === this.notesText(slidePart)) return;
    this.edit('Edit notes', () => {
      if (!this.notesPart(slidePart)) createNotes(this, slidePart);
      const notes = this.notesPart(slidePart);
      const body = this.notesBody(slidePart);
      if (!body) return;
      const old = body.all('a:p');
      const properties = old[0] ? old[0].child('a:pPr') : null;
      const run = old[0] && old[0].child('a:r') ? old[0].child('a:r').child('a:rPr') : null;
      body.remove('a:p');
      for (const line of text.split('\n')) {
        const paragraph = element('a:p');
        if (properties) paragraph.append(properties.clone());
        if (line) paragraph.append(element('a:r', null, [run ? run.clone() : element('a:rPr', { lang: 'en-GB' }), textElement('a:t', line)]));
        else paragraph.append(element('a:endParaRPr', { lang: 'en-GB' }));
        body.append(paragraph);
      }
      notes.touch();
    }, { merge: 'notes:' + slidePart.name });
  }

  // ---- saving ----------------------------------------------------------------
  async save(onProgress = null) {
    this.refreshDocumentProperties();
    return this.package.save(onProgress);
  }
  refreshDocumentProperties() {
    const core = this.package.root.relatedByType(REL.coreProperties);
    if (core) {
      try {
        const modified = core.root.elements.find(node => node.localName === 'modified');
        if (modified) { modified.textContent = new Date().toISOString().replace(/\.\d+Z$/, 'Z'); core.changed = true; }
      } catch (error) { /* a damaged properties part is left alone */ }
    }
    const extended = this.package.root.relatedByType(REL.extendedProperties);
    if (extended) {
      try {
        const slides = extended.root.elements.find(node => node.localName === 'Slides');
        if (slides && slides.textContent !== String(this.slides.length)) {
          slides.textContent = String(this.slides.length);
          // These list every slide title; a stale list is worse than none.
          extended.root.remove('TitlesOfParts', 'HeadingPairs');
          extended.changed = true;
        }
      } catch (error) { /* as above */ }
    }
  }
}

const OWNED_RELATIONSHIPS = new Set([
  REL.chart, REL.notesSlide, REL.package, REL.oleObject, REL.diagramData, REL.diagramDrawing, REL.chartStyle, REL.chartColors,
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagramLayout',
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagramQuickStyle',
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagramColors',
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing',
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/control',
  'http://schemas.microsoft.com/office/2014/relationships/chartEx',
]);
const isReadableXml = part => { try { return Boolean(part.root); } catch (error) { return false; } };
const cloneRoot = part => cloneWithNamespaces(part.root);

const TITLE_TYPES = ['title', 'ctrTitle'];
// Placeholders that can stand in for one another when a layout changes.
export function family(placeholder) {
  const type = placeholder.get('type', 'obj');
  if (TITLE_TYPES.includes(type)) return 'title';
  if (['body', 'subTitle', 'obj'].includes(type)) return 'body';
  return type;
}
export function samePlaceholder(first, second) {
  const typeA = first.get('type', 'obj');
  const typeB = second.get('type', 'obj');
  if (TITLE_TYPES.includes(typeA) && TITLE_TYPES.includes(typeB)) return true;
  return typeA === typeB && first.get('idx', '0') === second.get('idx', '0');
}
export function isEmptyPlaceholder(shape) {
  if (shape.name !== 'p:sp' || !placeholderOf(shape)) return false;
  const body = shape.child('p:txBody');
  if (!body) return true;
  for (const paragraph of body.all('a:p')) {
    if (paragraph.elements.some(node => node.name === 'a:br' || node.name === 'a:fld' || node.name === 'a14:m' || node.name === 'mc:AlternateContent' || (node.name === 'a:r' && node.child('a:t') && node.child('a:t').textContent !== ''))) return false;
  }
  return true;
}

const PLACEHOLDER_NAMES = { title: 'Title', ctrTitle: 'Title', subTitle: 'Subtitle', body: 'Text Placeholder', obj: 'Content Placeholder', pic: 'Picture Placeholder', chart: 'Chart Placeholder', tbl: 'Table Placeholder', dgm: 'SmartArt Placeholder', media: 'Media Placeholder', clipArt: 'Online Image Placeholder', dt: 'Date Placeholder', ftr: 'Footer Placeholder', sldNum: 'Slide Number Placeholder' };
export function emptyPlaceholder(placeholder, source, id) {
  const type = placeholder.get('type', 'obj');
  const copy = placeholder.clone();
  copy.set('hasCustomPrompt', null);
  const body = element('p:txBody', null, [element('a:bodyPr'), element('a:lstStyle')]);
  if (['dt', 'ftr', 'sldNum'].includes(type) && source.child('p:txBody')) {
    for (const paragraph of source.child('p:txBody').all('a:p')) body.append(paragraph.clone());
  } else body.append(element('a:p', null, [element('a:endParaRPr', { lang: 'en-GB' })]));
  return element('p:sp', null, [
    element('p:nvSpPr', null, [
      element('p:cNvPr', { id, name: `${PLACEHOLDER_NAMES[type] || 'Placeholder'} ${id - 1}` }),
      element('p:cNvSpPr', null, [element('a:spLocks', { noGrp: '1' })]),
      element('p:nvPr', null, [copy]),
    ]),
    element('p:spPr'),
    body,
  ]);
}
