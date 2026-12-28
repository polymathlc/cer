// Polymath Slides: the slide being worked on.
//
// Draws the slide, keeps track of what is selected, and turns clicks, drags and
// keys into changes to the file.

import { element } from './xml.mjs';
import { ORDER } from './schema.mjs';
import { shapesIn, shapeId, shapeHolder, shapeName, allShapes, placeholderOf, isEmptyPlaceholder, emptyPlaceholder, drawingProperties, isHidden } from './deck.mjs';
import { readTransform, transformNode, propertiesOf } from './styles.mjs';
import { finishLayout } from './render.mjs';
import { shapeGeometry } from './geometry.mjs';
import { paragraphsOf, runsOf, startOfBody, endOfBody, formatRuns, formatParagraphs, runPropertiesAt, bodyText, deleteRange, setRunFill, setRunFont } from './text.mjs';
import { TextEditor, fitText } from './text-editor.mjs';
import { readLines, chooseLines, setMarks, stepLevel, ownProperties, dropEmptyProperties } from './lists.mjs';
import { TableGrid, TableLook, tableOf, cellTextStyles, expandRange, insertRow, insertColumn, syncTableFrame } from './table.mjs';
import * as commands from './commands.mjs';
import * as gestures from './gestures.mjs';
import { colorNode } from './color.mjs';
import { icon } from './icons.mjs';
import { boundsOf, clamp, toEmu, normaliseDegrees } from './units.mjs';

const EMU = 9525;
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'];
const SVG = 'http://www.w3.org/2000/svg';
const div = (className, styles = null) => { const node = document.createElement('div'); node.className = className; if (styles) Object.assign(node.style, styles); return node; };
const svg = (name, attributes) => { const node = document.createElementNS(SVG, name); for (const key of Object.keys(attributes)) node.setAttribute(key, attributes[key]); return node; };

export class Editor {
  constructor({ host, renderer, media, onSelection = () => {}, onAction = () => {}, onMenu = () => {}, onZoom = () => {} }) {
    Object.assign(this, { host, renderer, media, onSelection, onAction, onMenu, onZoom });
    this.deck = null;
    this.part = null;
    this.view = null;
    this.zoom = 1;
    this.fitting = true;
    this.selection = [];
    this.cells = null;
    this.tool = null;
    this.crop = null;
    this.gesture = null;
    this.gridStep = 0;
    this.corrects = true;
    this.spelling = true;
    this.build();
    this.text = new TextEditor(this);
  }

  build() {
    this.scroller = div('stage-scroll');
    this.scroller.tabIndex = 0;
    this.scroller.setAttribute('aria-label', 'Slide');
    this.space = div('stage-space');
    this.stage = div('stage-page');
    this.scale = div('stage-scale');
    this.overlay = div('stage-overlay');
    this.stage.append(this.scale, this.overlay);
    this.space.append(this.stage);
    this.scroller.append(this.space);
    this.hint = div('stage-hint');
    this.host.append(this.scroller, this.hint);
    this.scroller.addEventListener('pointerdown', event => this.pointerDown(event));
    this.scroller.addEventListener('mousedown', event => { if (this.blockMouse) event.preventDefault(); });
    this.scroller.addEventListener('dblclick', event => this.doubleClick(event));
    this.scroller.addEventListener('contextmenu', event => this.contextMenu(event));
    this.scroller.addEventListener('pointermove', event => this.hover(event));
    this.scroller.addEventListener('wheel', event => this.wheel(event), { passive: false });
    let pinch = 1;
    this.scroller.addEventListener('gesturestart', event => { event.preventDefault(); pinch = this.zoom; });
    this.scroller.addEventListener('gesturechange', event => { event.preventDefault(); this.setZoom(pinch * event.scale, event); });
    new ResizeObserver(() => { if (this.view) this.layoutStage(); }).observe(this.host);
  }

  // ---- showing a slide ------------------------------------------------------------
  open(deck) {
    this.text.end();
    this.deck = deck;
    this.selection = [];
    this.cells = null;
    deck.captureView = () => this.captureView();
    deck.restoreView = state => this.restoreView(state);
  }
  show(part, { keepSelection = false } = {}) {
    if (this.text.active) this.text.end();
    if (this.crop) gestures.finishCropping(this);
    if (part !== this.part && !keepSelection) { this.selection = []; this.cells = null; }
    this.part = part;
    this.refresh();
    this.notifySelection();
  }
  refresh() {
    if (!this.part) { this.scale.replaceChildren(); this.overlay.replaceChildren(); this.view = null; return; }
    const ids = this.selection.map(shapeId);
    const editing = this.text.active ? { id: shapeId(this.text.shape), cell: this.text.cell } : null;
    this.view = this.renderer.render(this.part, 'edit');
    this.scale.replaceChildren(this.view.element);
    finishLayout(this.view.element);
    const shapes = [...allShapes(this.deck.tree(this.part))];
    this.selection = this.selection.map((shape, index) => (this.view.frameOf(shape) ? shape : shapes.find(item => shapeId(item) === ids[index]))).filter(shape => shape && this.view.frameOf(shape));
    if (this.cells && !this.selection.includes(this.cells.shape)) { const same = this.selection.find(shape => tableOf(shape)); if (same) this.cells.shape = same; else this.cells = null; }
    this.layoutStage();
    if (editing) {
      const shape = shapes.find(item => shapeId(item) === editing.id);
      if (shape && this.view.frameOf(shape)) this.text.reattach(shape); else { this.text.host = null; this.text.shape = null; this.text.cell = null; }
    }
    this.drawOverlay();
  }
  layoutStage() {
    const { width, height } = this.view;
    if (this.fitting) this.zoom = this.fitZoom();
    const { zoom } = this;
    const box = this.scroller.getBoundingClientRect();
    const roomX = Math.max(40, Math.min(box.width * 0.5, 400));
    const roomY = Math.max(32, Math.min(box.height * 0.5, 320));
    const extraX = this.fitting ? Math.max(20, (box.width - width * zoom) / 2) : Math.max(roomX, (box.width - width * zoom) / 2);
    const extraY = this.fitting ? Math.max(16, (box.height - height * zoom) / 2) : Math.max(roomY, (box.height - height * zoom) / 2);
    Object.assign(this.space.style, { width: `${width * zoom + extraX * 2}px`, height: `${height * zoom + extraY * 2}px` });
    Object.assign(this.stage.style, { left: `${extraX}px`, top: `${extraY}px`, width: `${width * zoom}px`, height: `${height * zoom}px` });
    Object.assign(this.scale.style, { width: `${width}px`, height: `${height}px`, transform: `scale(${zoom})` });
    this.drawOverlay();
    this.onZoom(zoom, this.fitting);
  }
  fitZoom() {
    const box = this.scroller.getBoundingClientRect();
    return clamp(Math.min((box.width - 48) / this.view.width, (box.height - 40) / this.view.height), 0.05, 4);
  }
  setZoom(zoom, event = null) {
    if (!this.view) return;
    if (zoom === 'fit') { this.fitting = true; this.layoutStage(); return; }
    const before = event ? { x: event.clientX, y: event.clientY } : (() => { const box = this.scroller.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })();
    const point = this.slidePoint({ clientX: before.x, clientY: before.y });
    this.fitting = false;
    this.zoom = clamp(zoom, 0.1, 8);
    this.layoutStage();
    const box = this.stage.getBoundingClientRect();
    this.scroller.scrollLeft += box.left + point.x * this.zoom - before.x;
    this.scroller.scrollTop += box.top + point.y * this.zoom - before.y;
  }
  wheel(event) {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    this.setZoom(this.zoom * Math.exp(-event.deltaY * (event.deltaMode ? 0.05 : 0.01)), event);
  }
  slidePoint(event) { const box = this.stage.getBoundingClientRect(); return { x: (event.clientX - box.left) / this.zoom, y: (event.clientY - box.top) / this.zoom }; }

  // ---- history ------------------------------------------------------------------------
  captureView() { return { part: this.part ? this.part.name : null, ids: this.selection.map(shapeId), text: this.text.active ? { id: shapeId(this.text.shape), cell: this.text.cell, range: this.text.range } : null }; }
  restoreView(state) {
    const part = state.part ? this.deck.package.part(state.part) : null;
    if (part && part !== this.part) this.onAction('show', part);
    if (!this.view) return;
    const shapes = [...allShapes(this.deck.tree(this.part))];
    const byId = id => shapes.find(shape => shapeId(shape) === id && this.view.frameOf(shape));
    this.selection = state.ids.map(byId).filter(Boolean);
    this.cells = null;
    if (state.text) { const shape = byId(state.text.id); if (shape) { this.text.begin(shape, { cell: state.text.cell, where: 'end' }); if (this.text.active) this.text.setRange(state.text.range.anchor, state.text.range.focus); } } else if (this.text.active) this.text.end();
    this.drawOverlay();
    this.notifySelection();
  }
  // Runs a change whose drawing has been taken care of already.
  quietly(action) { const before = this.quiet; this.quiet = true; try { return action(); } finally { this.quiet = before; } }
  deckChanged({ parts, source }) {
    if (!this.part) return;
    const mine = parts.has(this.part) || [this.deck.layoutOf(this.part), this.deck.masterOf(this.part), this.deck.themePartOf(this.part), this.deck.presentationPart].some(part => part && parts.has(part)) || [...parts].some(part => /chart|diagram|media|tableStyles/i.test(part.name));
    if (!mine) return;
    if (this.quiet && source === 'edit') { this.drawOverlay(); return; }
    if (source !== 'edit' && this.text.active) { const state = this.captureView(); this.text.detach(); this.text.shape = null; this.refresh(); if (source === 'rollback') this.restoreView(state); return; }
    this.refresh();
    this.notifySelection();
  }
  // Something was already changed live on the page: make it one step in the history.
  record(label, finish = () => {}) { this.quietly(() => this.deck.edit(label, () => { finish(); this.part.touch(); })); this.refresh(); this.notifySelection(); }
  change(label, action, options) { const result = this.deck.edit(label, () => { const made = action(); this.part.touch(); return made; }, options); return result; }
  // Changes some shapes and redraws just those, keeping words fitted to their boxes.
  editShapes(label, action, { shapes = this.selection, merge = null, fit = true } = {}) {
    if (!shapes.length) return;
    this.quietly(() => this.deck.edit(label, () => {
      for (const shape of shapes) action(shape);
      this.part.touch();
      for (const shape of shapes) { this.renderer.refresh(this.view, shape); if (fit) this.fitWords(shape); }
    }, { merge }));
    if (this.text.active) this.refresh();
    this.drawOverlay();
    this.notifySelection();
  }
  fitWords(shape) {
    const redraw = () => this.renderer.refresh(this.view, shape);
    if (shape.name === 'p:grpSp') { for (const child of shapesIn(shape)) this.fitWords(child); return; }
    if (shape.child('p:txBody') || tableOf(shape)) fitText(this, shape, null, redraw);
  }

  // ---- selection --------------------------------------------------------------------------
  select(shapes, { quiet = false } = {}) {
    if (this.text.active && !(shapes.length === 1 && shapes[0] === this.text.shape)) this.text.end();
    if (this.crop && !shapes.includes(this.crop.shape)) gestures.finishCropping(this);
    this.cells = null;
    this.selection = shapes.filter(shape => shape && this.view.frameOf(shape));
    this.drawOverlay();
    if (!quiet) this.notifySelection();
  }
  clear() { this.select([]); }
  selectAll() {
    if (this.text.active) { this.text.selectAll(); return; }
    this.select(shapesIn(this.deck.tree(this.part)).filter(shape => !isHidden(shape)));
  }
  selectCells(shape, range) {
    const grid = new TableGrid(tableOf(shape));
    this.selection = [shape];
    this.cells = { shape, ...expandRange(grid, range) };
    this.drawOverlay();
    this.notifySelection();
  }
  notifySelection() { if (this.pendingNotice) return; this.pendingNotice = requestAnimationFrame(() => { this.pendingNotice = 0; this.onSelection(); }); }
  get single() { return this.selection.length === 1 ? this.selection[0] : null; }
  get table() { const shape = this.single; return shape && tableOf(shape) ? shape : null; }
  // The cells an action applies to: a dragged range, the cell being typed in, or all of them.
  get cellRange() {
    const { table } = this;
    if (!table) return null;
    if (this.cells) return this.cells;
    const grid = new TableGrid(tableOf(table));
    if (this.text.active && this.text.cell) { const { row, column } = this.text.cell; const span = grid.span(row, column); return { shape: table, top: row, left: column, bottom: row + span.rows - 1, right: column + span.columns - 1 }; }
    return { shape: table, top: 0, left: 0, bottom: grid.rowCount - 1, right: grid.columnCount - 1, whole: true };
  }
  kindOf(shape) {
    if (shape.name === 'p:pic') return this.view.elementOf(shape) && this.view.elementOf(shape).classList.contains('is-media') ? 'media' : 'picture';
    if (shape.name === 'p:grpSp') return 'group';
    if (gestures.isLineShape(shape)) return 'line';
    if (shape.name === 'p:graphicFrame') return tableOf(shape) ? 'table' : shape.descendant('c:chart') ? 'chart' : 'object';
    return 'shape';
  }
  isLocked(shape) { const holder = shape.elements[0]; const locks = holder ? [...holder.descendants('a:spLocks'), ...holder.descendants('a:picLocks'), ...holder.descendants('a:grpSpLocks'), ...holder.descendants('a:graphicFrameLocks'), ...holder.descendants('a:cxnSpLocks')][0] : null; return Boolean(locks && locks.flag('noMove')); }
  otherBounds(except) {
    const skip = new Set(except);
    return shapesIn(this.deck.tree(this.part)).filter(shape => !skip.has(shape) && !except.some(item => shape.contains(item)) && shape.name !== 'p:cxnSp').map(shape => this.view.frameOf(shape)).filter(Boolean).map(gestures.boundsOfFrame).filter(box => box.width < this.view.width * 0.98 || box.height < this.view.height * 0.98);
  }
  siteAt({ id, site }) { const shape = [...allShapes(this.deck.tree(this.part))].find(item => shapeId(item) === id); return shape ? gestures.sitesOf(this, shape)[site] || null : null; }

  // The selectable shape under a page element: a whole group first, then what is inside it.
  shapeFrom(target) { return this.outerOf(this.view.shapeAt(target)); }
  // The empty part of a text box is see-through: it only counts when nothing else is there.
  boxUnder(event) {
    const point = this.slidePoint(event);
    for (const shape of [...allShapes(this.deck.tree(this.part))].reverse()) {
      if (shape.name !== 'p:sp' || !shape.child('p:txBody') || this.isLocked(shape)) continue;
      const frame = this.view.frameOf(shape);
      if (!frame || !(placeholderOf(shape) || shape.path('p:nvSpPr/p:cNvSpPr').flag('txBox') || bodyText(shape.child('p:txBody')).trim())) continue;
      const inside = frame.matrix.inverse().transformPoint(point);
      if (inside.x >= 0 && inside.y >= 0 && inside.x <= frame.width && inside.y <= frame.height) return shape;
    }
    return null;
  }
  outerOf(shape) {
    if (!shape) return null;
    const line = [shape];
    let node = shape.parent;
    while (node && node.name !== 'p:spTree') { if (node.name === 'p:grpSp') line.unshift(node); node = node.parent; }
    // Inside a group that is already open, go one level further.
    for (let index = line.length - 1; index > 0; index -= 1) {
      const group = line[index - 1];
      if (this.selection.some(item => item === group || (group.contains(item) && item !== group && item.parent === group))) return line[index];
    }
    return line[0];
  }

  // ---- pointer --------------------------------------------------------------------------------
  pointerDown(event) {
    this.blockMouse = true;
    if (!this.view || event.button === 2) return;
    if (event.button === 1) { this.pan(event); return; }
    const { target } = event;
    if (target.closest('[data-action]')) return;
    if (this.text.active && this.text.host && this.text.host.contains(target)) {
      this.blockMouse = false;
      if (this.text.cell) this.begin(gestures.cellsGesture(this, this.text.shape, this.text.cell), event);
      return;
    }
    if (this.tool) {
      if (this.text.active) this.text.end();
      const { tool } = this;
      this.begin(tool.kind === 'ink' ? gestures.inkGesture(this, event, tool) : gestures.createGesture(this, event, tool), event);
      return;
    }
    const handle = target.closest('[data-handle]');
    if (handle) { this.handleDown(event, handle); return; }
    if (this.crop) { if (target.closest('.crop-image')) { this.begin(gestures.cropGesture(this, event, 'image'), event); return; } gestures.finishCropping(this); return; }
    const frameEdge = target.closest('.sel-edge');
    if (frameEdge) { const shape = this.selection[Number(frameEdge.parentNode.dataset.index)]; if (this.text.active && this.text.shape === shape) this.text.end(); this.select(this.selection.includes(shape) ? this.selection : [shape]); this.begin(gestures.moveGesture(this, event, this.selection), event); this.scroller.focus({ preventScroll: true }); return; }
    const inner = this.view.shapeAt(target);
    const shape = inner ? this.shapeFrom(target) : null;
    if (!shape) {
      if (this.text.active) this.text.end();
      const gesture = gestures.marqueeGesture(this, event);
      const { up } = gesture;
      gesture.up = now => { const moved = up(now); const box = moved || event.shiftKey || event.metaKey || event.ctrlKey ? null : this.boxUnder(event); if (box) this.enterBox(box, event); return moved; };
      this.begin(gesture, event);
      this.scroller.focus({ preventScroll: true });
      return;
    }
    const adding = event.shiftKey || event.metaKey || event.ctrlKey;
    if (this.text.active && this.text.shape !== shape) this.text.end();
    if (adding) {
      this.select(this.selection.includes(shape) ? this.selection.filter(item => item !== shape) : [...this.selection.filter(item => item.parent === shape.parent || shapeHolder(item).parent === shapeHolder(shape).parent), shape]);
      this.begin(gestures.moveGesture(this, event, this.selection), event);
      this.scroller.focus({ preventScroll: true });
      return;
    }
    // A press on words starts typing there.
    const inTable = tableOf(shape) && inner === shape;
    const onWords = target.closest('.text-body') && inner.name === 'p:sp' && (inner === shape || this.selection.includes(inner));
    if (inTable && !this.isLocked(shape)) {
      const cell = gestures.cellAt(this, shape, event);
      const border = this.tableBorderNear(shape, event);
      if (border === 'edge' || !cell) { this.select([shape]); this.begin(gestures.moveGesture(this, event, [shape]), event); this.scroller.focus({ preventScroll: true }); return; }
      if (!(this.selection.length === 1 && this.selection[0] === shape)) this.select([shape]);
      this.cells = null;
      if (event.shiftKey && this.text.active) return;
      this.blockMouse = false;
      this.text.begin(shape, { cell, where: 'keep' });
      if (!target.closest('.text-body')) { this.blockMouse = true; this.text.placeCaret(this.pointToCaret(event)); this.text.focus(); }
      this.begin(gestures.cellsGesture(this, shape, cell), event);
      this.drawOverlay();
      return;
    }
    if (onWords && !this.isLocked(shape)) {
      this.select([inner]);
      const prompt = target.closest('.is-prompt');
      this.blockMouse = Boolean(prompt);
      this.text.begin(inner, { where: prompt ? 'end' : 'keep' });
      this.drawOverlay();
      return;
    }
    const already = this.selection.includes(shape);
    if (!already) this.select([shape]);
    const press = { shape, already };
    const gesture = gestures.moveGesture(this, event, this.selection);
    if (gesture) { const { up } = gesture; gesture.up = now => { const moved = up(now); if (!moved) this.click(press, now); return moved; }; }
    this.begin(gesture, event);
    this.scroller.focus({ preventScroll: true });
  }
  // Typing starts at the words nearest to where the empty part of a box was pressed.
  enterBox(shape, event) {
    const outer = this.outerOf(shape);
    this.select([outer]);
    if (outer !== shape) return;
    this.text.begin(shape, { where: 'end' });
    const words = this.text.host ? [...this.text.host.querySelectorAll('.para')].map(node => node.getBoundingClientRect()).filter(box => box.height) : [];
    if (words.length && !isEmptyPlaceholder(shape)) {
      const near = words.reduce((best, box) => { const gap = Math.max(box.top - event.clientY, event.clientY - box.bottom, 0); return gap < best.gap ? { box, gap } : best; }, { box: words[0], gap: Infinity }).box;
      const place = this.pointToCaret({ clientX: Math.min(Math.max(event.clientX, near.left + 1), near.right - 1), clientY: Math.min(Math.max(event.clientY, near.top + 2), near.bottom - 2) });
      if (place) this.text.placeCaret(place);
    }
    this.text.focus();
    this.drawOverlay();
  }
  // A press that did not turn into a drag.
  click({ shape, already }) {
    if (isEmptyPlaceholder(shape) && !placeholderHoldsObject(shape)) { this.select([shape]); this.text.begin(shape, { where: 'end' }); this.drawOverlay(); return; }
    if (already && this.selection.length > 1) this.select([shape]);
  }
  pointToCaret(event) {
    const at = document.caretPositionFromPoint ? document.caretPositionFromPoint(event.clientX, event.clientY) : null;
    const range = !at && document.caretRangeFromPoint ? document.caretRangeFromPoint(event.clientX, event.clientY) : null;
    const node = at ? at.offsetNode : range ? range.startContainer : null;
    const offset = at ? at.offset : range ? range.startOffset : 0;
    return node && this.text.host && this.text.host.contains(node) ? this.text.toModel(node, offset) || 'end' : 'end';
  }
  begin(gesture, event) {
    if (!gesture) return;
    this.gesture = gesture;
    const id = event.pointerId;
    const move = now => { if (now.pointerId === id) { this.lastPointer = now; gesture.move(now); } };
    const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); this.gesture = null; this.stopGesture = null; this.showHint(null); };
    const up = now => { if (now.pointerId !== id) return; stop(); gesture.up(now); };
    const cancel = () => { stop(); gesture.cancel(); };
    this.stopGesture = cancel;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  }
  pan(event) {
    event.preventDefault();
    const start = { x: event.clientX, y: event.clientY, left: this.scroller.scrollLeft, top: this.scroller.scrollTop };
    this.begin({ move: now => { this.scroller.scrollLeft = start.left - now.clientX + start.x; this.scroller.scrollTop = start.top - now.clientY + start.y; }, up: () => true, cancel() {} }, event);
  }
  handleDown(event, node) {
    const { handle } = node.dataset;
    const holder = node.closest('[data-index]');
    const shape = holder ? this.selection[Number(holder.dataset.index)] : null;
    if (this.crop) { this.begin(gestures.cropGesture(this, event, handle), event); return; }
    if (this.text.active) this.text.end();
    this.scroller.focus({ preventScroll: true });
    if (handle === 'rotate') this.begin(gestures.rotateGesture(this, event, shape), event);
    else if (handle === 'start' || handle === 'end') this.begin(gestures.endGesture(this, event, shape, handle), event);
    else if (handle.startsWith('adjust')) this.begin(gestures.adjustGesture(this, event, shape, Number(handle.slice(6))), event);
    else if (handle.startsWith('column')) this.begin(gestures.tableBorderGesture(this, event, this.table, 'column', Number(handle.slice(6))), event);
    else if (handle.startsWith('row')) this.begin(gestures.tableBorderGesture(this, event, this.table, 'row', Number(handle.slice(3))), event);
    else this.begin(gestures.resizeGesture(this, event, handle, shape), event);
  }
  tableBorderNear(shape, event) {
    const box = this.view.elementOf(shape).getBoundingClientRect();
    const near = 4;
    return event.clientX < box.left + near || event.clientX > box.right - near || event.clientY < box.top + near || event.clientY > box.bottom - near ? 'edge' : null;
  }
  hover(event) {
    if (this.gesture || !this.view) return;
    const words = !this.tool && !this.crop && !event.target.closest('[data-handle], .sel-edge, [data-action]') && !this.view.shapeAt(event.target) && this.boxUnder(event);
    this.scale.classList.toggle('over-words', Boolean(words));
    if (this.tool && this.tool.kind === 'line') { const point = this.slidePoint(event); this.showSites(point, gestures.nearestSite(this, point), null); }
  }
  doubleClick(event) {
    if (!this.view || this.tool) return;
    if (this.text.active && this.text.host && this.text.host.contains(event.target)) return;
    const inner = this.view.shapeAt(event.target) || this.boxUnder(event);
    if (!inner) return;
    if (inner.name === 'p:sp' && !gestures.isLineShape(inner) && !this.isLocked(inner)) { this.select([inner]); this.text.begin(inner, { where: 'all' }); this.drawOverlay(); return; }
    this.select([inner]);
    if (this.kindOf(inner) === 'chart') this.onAction('chartData');
    else if (this.kindOf(inner) === 'media') this.onAction('playMedia');
    else if (inner.descendant('dgm:relIds')) this.onAction('smartArt');
    else if (inner.name === 'p:pic') this.startCrop();
  }
  contextMenu(event) {
    event.preventDefault();
    if (!this.view) return;
    if (!(this.text.active && this.text.host && this.text.host.contains(event.target))) {
      const shape = this.outerOf(this.view.shapeAt(event.target) || this.boxUnder(event));
      const cell = shape && tableOf(shape) ? gestures.cellAt(this, shape, event) : null;
      const kept = shape && (this.selection.includes(shape) || this.selection.some(item => item.contains(shape)));
      if (!kept) this.select(shape ? [shape] : []);
      if (cell && !(this.cells && cell.row >= this.cells.top && cell.row <= this.cells.bottom && cell.column >= this.cells.left && cell.column <= this.cells.right)) { this.text.begin(shape, { cell, where: 'end' }); this.drawOverlay(); }
    }
    this.onMenu(event);
  }

  // ---- what is drawn over the slide ----------------------------------------------------------------
  drawOverlay() {
    if (!this.view) return;
    const { zoom } = this;
    const nodes = [];
    if (this.crop) { this.overlay.replaceChildren(...this.cropNodes()); return; }
    this.selection.forEach((shape, index) => {
      const frame = this.view.frameOf(shape);
      if (!frame) return;
      const middle = frame.matrix.transformPoint({ x: frame.width / 2, y: frame.height / 2 });
      const editing = this.text.active && this.text.shape === shape && !this.text.cell;
      const locked = this.isLocked(shape);
      const box = div(`sel${editing ? ' is-text' : ''}${locked ? ' is-locked' : ''}`, { left: `${middle.x * zoom}px`, top: `${middle.y * zoom}px` });
      box.dataset.index = index;
      if (gestures.isLineShape(shape)) {
        const ends = gestures.lineEnds(frame);
        box.classList.add('is-line');
        if (!locked) for (const which of ['start', 'end']) { const dot = div('sel-handle', { left: `${(ends[which].x - middle.x) * zoom}px`, top: `${(ends[which].y - middle.y) * zoom}px`, cursor: 'crosshair' }); dot.dataset.handle = which; box.append(dot); }
        nodes.push(box);
        return;
      }
      const width = frame.width * zoom;
      const height = frame.height * zoom;
      const turned = div('sel-box', { left: `${-width / 2}px`, top: `${-height / 2}px`, width: `${width}px`, height: `${height}px`, transform: `rotate(${frame.rotationTotal}deg)` });
      turned.dataset.index = index;
      for (const side of ['top', 'right', 'bottom', 'left']) turned.append(div(`sel-edge is-${side}`));
      if (locked) { const mark = div('sel-lock'); mark.innerHTML = icon('lock', 14); turned.append(mark); } else {
        const table = tableOf(shape);
        for (const name of HANDLES) {
          if ((name === 'n' || name === 's') && width < 34) continue;
          if ((name === 'e' || name === 'w') && height < 34) continue;
          const place = { n: ['50%', '0'], s: ['50%', '100%'], e: ['100%', '50%'], w: ['0', '50%'], ne: ['100%', '0'], nw: ['0', '0'], se: ['100%', '100%'], sw: ['0', '100%'] }[name];
          const turn = { n: 0, ne: 1, e: 2, se: 3, s: 0, sw: 1, w: 2, nw: 3 }[name];
          const handle = div('sel-handle', { left: place[0], top: place[1], cursor: CURSORS[(turn + Math.round(normaliseDegrees(frame.rotationTotal) / 45)) % 4] });
          handle.dataset.handle = name;
          turned.append(handle);
        }
        if (shape.name !== 'p:graphicFrame') { const turnHandle = div('sel-turn'); turnHandle.dataset.handle = 'rotate'; turnHandle.innerHTML = icon('rotate-right', 14); turned.append(turnHandle); }
        if (this.selection.length === 1 && !editing) for (const node of this.adjustNodes(shape, frame)) turned.append(node);
        if (table && this.selection.length === 1) for (const node of this.tableNodes(shape, frame)) turned.append(node);
      }
      box.append(turned);
      nodes.push(box);
    });
    nodes.push(...this.placeholderNodes());
    if (this.guideNode) nodes.push(this.guideNode);
    if (this.extraNodes) nodes.push(...this.extraNodes());
    // The box being dragged to select stays while the selection under it changes.
    const marquee = this.overlay.querySelector('[data-extra="marquee"]');
    this.overlay.replaceChildren(...nodes, ...(marquee ? [marquee] : []));
  }
  adjustNodes(shape, frame) {
    const own = propertiesOf(shape);
    if (!own || !own.child('a:prstGeom')) return [];
    const { handles } = shapeGeometry(own, frame.width * EMU, frame.height * EMU);
    return handles.map((handle, index) => {
      const node = div('sel-adjust', { left: `${(frame.flipH ? frame.width - handle.x : handle.x) * this.zoom}px`, top: `${(frame.flipV ? frame.height - handle.y : handle.y) * this.zoom}px` });
      node.dataset.handle = `adjust${index}`;
      return node;
    });
  }
  tableNodes(shape, frame) {
    const grid = new TableGrid(tableOf(shape));
    const nodes = [];
    const { zoom } = this;
    const holder = this.view.elementOf(shape);
    let x = 0;
    grid.widths.forEach((width, index) => { x += width * frame.parent.scaleX * zoom; const line = div('table-line is-column', { left: `${x}px` }); line.dataset.handle = `column${index}`; nodes.push(line); });
    const rows = [...holder.querySelectorAll(':scope > table > tbody > tr')];
    let y = 0;
    rows.forEach((row, index) => { y += row.offsetHeight * zoom; const line = div('table-line is-row', { top: `${y}px` }); line.dataset.handle = `row${index}`; nodes.push(line); });
    if (this.cells && this.cells.shape === shape) {
      const { top, left, bottom, right } = this.cells;
      const columns = grid.widths.map(width => width * frame.parent.scaleX * zoom);
      const heights = rows.map(row => row.offsetHeight * zoom);
      const sum = (list, from, to) => list.slice(from, to).reduce((total, value) => total + value, 0);
      nodes.push(div('table-cells', { left: `${sum(columns, 0, left)}px`, top: `${sum(heights, 0, top)}px`, width: `${sum(columns, left, right + 1)}px`, height: `${sum(heights, top, bottom + 1)}px` }));
    }
    return nodes;
  }
  placeholderNodes() {
    const nodes = [];
    for (const [shape, frame] of this.view.frames) {
      const actions = frame.element.dataset.actions;
      if (!actions || (this.text.active && this.text.shape === shape)) continue;
      const middle = frame.matrix.transformPoint({ x: frame.width / 2, y: frame.height / 2 });
      const bar = div('holder-actions', { left: `${middle.x * this.zoom}px`, top: `${middle.y * this.zoom}px` });
      for (const name of actions.split(' ')) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.action = name;
        button.title = { table: 'Insert table', chart: 'Insert chart', diagram: 'Insert diagram', picture: 'Insert picture', video: 'Insert video' }[name];
        button.setAttribute('aria-label', button.title);
        button.innerHTML = icon(name, 26);
        button.addEventListener('click', () => { this.select([shape]); this.onAction('fillPlaceholder', { shape, name }); });
        bar.append(button);
      }
      nodes.push(bar);
    }
    return nodes;
  }
  nudgeOverlay(dx, dy) { for (const node of this.overlay.querySelectorAll('.sel')) node.style.translate = `${dx * this.zoom}px ${dy * this.zoom}px`; }
  showGuides(marks) {
    if (this.guideNode) this.guideNode.remove();
    this.guideNode = null;
    if (!marks || !(marks.lines.length || marks.gaps.length)) return;
    const { zoom } = this;
    const layer = svg('svg', { class: 'guides' });
    for (const line of marks.lines) layer.append(svg('line', line.axis === 'x' ? { x1: line.at * zoom, x2: line.at * zoom, y1: line.from * zoom, y2: line.to * zoom } : { y1: line.at * zoom, y2: line.at * zoom, x1: line.from * zoom, x2: line.to * zoom }));
    for (const gap of marks.gaps) {
      const [from, to, across] = [gap.from * zoom, gap.to * zoom, gap.across * zoom];
      layer.append(svg('path', { class: 'gap', d: gap.axis === 'x' ? `M${from} ${across}H${to}M${from} ${across - 4}v8M${to} ${across - 4}v8` : `M${across} ${from}V${to}M${across - 4} ${from}h8M${across - 4} ${to}h8` }));
    }
    this.guideNode = layer;
    this.overlay.append(layer);
  }
  showHint(event, text = '') {
    this.hint.style.display = event ? 'block' : 'none';
    if (!event) return;
    const box = this.host.getBoundingClientRect();
    this.hint.textContent = text;
    Object.assign(this.hint.style, { left: `${event.clientX - box.left + 16}px`, top: `${event.clientY - box.top + 18}px` });
  }
  extra(name, node) { const old = this.overlay.querySelector(`[data-extra="${name}"]`); if (old) old.remove(); if (node) { node.dataset ? (node.dataset.extra = name) : node.setAttribute('data-extra', name); this.overlay.append(node); } }
  showMarquee(box) { this.extra('marquee', box ? div('marquee', { left: `${box.left * this.zoom}px`, top: `${box.top * this.zoom}px`, width: `${(box.right - box.left) * this.zoom}px`, height: `${(box.bottom - box.top) * this.zoom}px` }) : null); }
  showDraft(frame) {
    if (!frame) { this.extra('draft', null); return; }
    const { zoom } = this;
    const layer = svg('svg', { class: 'draft' });
    const values = { ...(frame.adjustments || {}) };
    const geometry = shapeGeometry(draftProperties(frame.preset, values), Math.max(frame.width, 1), Math.max(frame.height, 1));
    const turn = `translate(${frame.x / EMU * zoom} ${frame.y / EMU * zoom}) scale(${zoom}) translate(${frame.width / EMU / 2} ${frame.height / EMU / 2}) rotate(${frame.rotation || 0}) scale(${frame.line && frame.flipH ? -1 : 1} ${frame.line && frame.flipV ? -1 : 1}) translate(${-frame.width / EMU / 2} ${-frame.height / EMU / 2})`;
    const group = svg('g', { transform: turn });
    for (const path of geometry.paths) if (path.d) group.append(svg('path', { d: path.d, 'vector-effect': 'non-scaling-stroke' }));
    if (frame.line) layer.classList.add('is-line');
    layer.append(group);
    this.extra('draft', layer);
  }
  showInk(points, tool = null) {
    if (!points) { this.extra('ink', null); return; }
    const layer = svg('svg', { class: 'draft-ink' });
    const { zoom } = this;
    layer.append(svg('polyline', { points: points.map(([x, y]) => `${x * zoom},${y * zoom}`).join(' '), fill: 'none', stroke: tool.css || '#16212f', 'stroke-width': tool.width * zoom, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-opacity': tool.marker ? 0.5 : 1 }));
    this.extra('ink', layer);
  }
  showSites(point, chosen = null, except = null) {
    if (!point) { this.extra('sites', null); return; }
    const layer = div('sites');
    for (const shape of shapesIn(this.deck.tree(this.part))) {
      if (shape === except) continue;
      const frame = this.view.frameOf(shape);
      if (!frame) continue;
      const box = gestures.boundsOfFrame(frame);
      const near = 16 / this.zoom;
      if (point.x < box.left - near || point.x > box.right + near || point.y < box.top - near || point.y > box.bottom + near) continue;
      for (const site of gestures.sitesOf(this, shape)) layer.append(div(`site${chosen && chosen.id === site.id && chosen.site === site.site ? ' is-chosen' : ''}`, { left: `${site.x * this.zoom}px`, top: `${site.y * this.zoom}px` }));
    }
    this.extra('sites', layer);
  }

  // ---- cropping ------------------------------------------------------------------------------------------
  startCrop(ratio = null) {
    const shape = this.single;
    if (!shape || shape.name !== 'p:pic') return;
    if (this.text.active) this.text.end();
    const frame = this.view.frameOf(shape);
    const fill = this.view.context.readPictureFill(shape.child('p:blipFill'), this.part);
    let crop = fill.crop || { l: 0, t: 0, r: 0, b: 0 };
    if (frame.flipH) crop = { ...crop, l: crop.r, r: crop.l };
    if (frame.flipV) crop = { ...crop, t: crop.b, b: crop.t };
    const width = frame.width / Math.max(0.0001, 1 - crop.l - crop.r);
    const height = frame.height / Math.max(0.0001, 1 - crop.t - crop.b);
    const image = { x: -crop.l * width, y: -crop.t * height, width, height };
    this.crop = { shape, box: { left: 0, top: 0, right: frame.width, bottom: frame.height }, image, first: { x: image.x, y: image.y }, ratio, address: fill.image ? this.media.url(fill.image) : fill.address, flip: [frame.flipH ? -1 : 1, frame.flipV ? -1 : 1] };
    if (ratio) {
      const { box } = this.crop;
      const wide = frame.width / frame.height > ratio;
      if (wide) { const cut = (frame.width - frame.height * ratio) / 2; box.left += cut; box.right -= cut; } else { const cut = (frame.height - frame.width / ratio) / 2; box.top += cut; box.bottom -= cut; }
    }
    this.view.elementOf(shape).style.visibility = 'hidden';
    this.drawOverlay();
    this.notifySelection();
  }
  finishCrop() { gestures.finishCropping(this); }
  cropNodes() {
    const { shape, box, image, address, flip } = this.crop;
    const frame = this.view.frameOf(shape);
    const { zoom } = this;
    const middle = frame.matrix.transformPoint({ x: frame.width / 2, y: frame.height / 2 });
    const holder = div('crop', { left: `${(middle.x - frame.width / 2) * zoom}px`, top: `${(middle.y - frame.height / 2) * zoom}px`, width: `${frame.width * zoom}px`, height: `${frame.height * zoom}px`, transform: `rotate(${frame.rotationTotal}deg)` });
    const picture = (className, clip) => { const wrap = div(className); const node = document.createElement('img'); node.src = address; node.draggable = false; node.alt = ''; Object.assign(node.style, { left: `${(image.x - clip.left) * zoom}px`, top: `${(image.y - clip.top) * zoom}px`, width: `${image.width * zoom}px`, height: `${image.height * zoom}px`, transform: `scale(${flip[0]},${flip[1]})` }); wrap.append(node); return wrap; };
    const faded = picture('crop-image is-faded', { left: 0, top: 0 });
    const clear = picture('crop-image is-clear', box);
    Object.assign(clear.style, { left: `${box.left * zoom}px`, top: `${box.top * zoom}px`, width: `${(box.right - box.left) * zoom}px`, height: `${(box.bottom - box.top) * zoom}px` });
    const frameNode = div('crop-frame', { left: `${box.left * zoom}px`, top: `${box.top * zoom}px`, width: `${(box.right - box.left) * zoom}px`, height: `${(box.bottom - box.top) * zoom}px` });
    for (const name of HANDLES) { const node = div(`crop-handle is-${name}`); node.dataset.handle = name; frameNode.append(node); }
    holder.append(faded, clear, frameNode);
    return [holder];
  }

  // ---- tools ------------------------------------------------------------------------------------------------
  setTool(tool) { if (this.text.active) this.text.end(); this.tool = tool; this.scroller.classList.toggle('is-drawing', Boolean(tool)); this.scroller.dataset.tool = tool ? tool.kind : ''; if (!tool) this.showSites(null); this.notifySelection(); }
  finishTool() { if (this.tool && !this.tool.keep) this.setTool(null); }

  // ---- changing shapes ------------------------------------------------------------------------------------------
  transformOf(shape) { return shape.name === 'p:grpSp' ? readTransform(transformNode(shape)) : this.view.context.transform(shape); }
  moveBy(shapes, dx, dy, { merge = null, label = 'Move' } = {}) {
    this.change(label, () => {
      for (const shape of shapes) {
        if (this.isLocked(shape)) continue;
        const own = this.transformOf(shape);
        const by = gestures.toContainer(this.view.frameOf(shape), dx, dy);
        commands.writeTransform(shape, { ...own, x: own.x + by.x, y: own.y + by.y });
        this.dropLooseEnds(shape, shapes);
      }
      for (const shape of shapes) commands.refitGroups(shape, this.view.context);
      this.followConnectors(shapes);
    }, { merge });
  }
  // A connector that is dragged away lets go of the shapes it held.
  dropLooseEnds(shape, moving) {
    if (shape.name !== 'p:cxnSp') return;
    for (const which of ['start', 'end']) { const joined = commands.getConnection(shape, which); if (joined && !moving.some(item => [...allShapes({ children: [item] })].some(inner => shapeId(inner) === joined.id))) commands.setConnection(shape, which, null); }
  }
  // Lines stay joined to the shapes they connect.
  followConnectors(shapes) {
    const ids = new Set(shapes.flatMap(shape => [...allShapes({ children: [shape] })].map(shapeId)));
    const lines = shapesIn(this.deck.tree(this.part)).filter(shape => shape.name === 'p:cxnSp' && !shapes.includes(shape)).filter(shape => ['start', 'end'].some(which => { const joined = commands.getConnection(shape, which); return joined && ids.has(joined.id); }));
    if (!lines.length) return;
    this.view = this.renderer.render(this.part, 'edit');
    for (const line of lines) {
      const ends = gestures.lineEnds(this.view.frameOf(line));
      const point = which => { const joined = commands.getConnection(line, which); const site = joined ? this.siteAt(joined) : null; return gestures.inEmu(site || ends[which]); };
      commands.routeConnector(this.part, line, point('start'), point('end'));
    }
  }
  setTransform(changes, { label = 'Size and position', merge = null } = {}) {
    const { selection } = this;
    this.change(label, () => {
      for (const shape of selection) {
        const own = this.transformOf(shape);
        const next = { ...own, ...(typeof changes === 'function' ? changes(own, shape) : changes) };
        if (tableOf(shape) && (next.width !== own.width || next.height !== own.height)) commands.scaleTable(shape, next.width / own.width, next.height / own.height);
        commands.writeTransform(shape, next);
        commands.refitGroups(shape, this.view.context);
      }
      this.followConnectors(selection);
    }, { merge });
  }
  rotateBy(degrees) { this.setTransform((own, shape) => (shape.name === 'p:graphicFrame' ? {} : { rotation: own.rotation + degrees }), { label: 'Rotate' }); }
  flip(axis) { this.setTransform((own, shape) => (shape.name === 'p:graphicFrame' ? {} : axis === 'across' ? { flipH: !own.flipH } : { flipV: !own.flipV }), { label: 'Flip' }); }
  align(edge, toSlide = this.selection.length < 2) { this.change('Align', () => { commands.alignShapes(this.selection.map(shape => ({ shape, transform: this.transformOf(shape) })), edge, toSlide ? this.slideArea() : null); this.followConnectors(this.selection); }); }
  distribute(axis, toSlide = this.selection.length < 3) { if (this.selection.length < 2) return; this.change('Distribute', () => { commands.distributeShapes(this.selection.map(shape => ({ shape, transform: this.transformOf(shape) })), axis, toSlide ? this.slideArea() : null); this.followConnectors(this.selection); }); }
  slideArea() { const { width, height } = this.deck.slideSize; return { left: 0, top: 0, right: width, bottom: height, width, height }; }
  order(direction) { if (this.selection.length) this.change({ front: 'Bring to front', back: 'Send to back', forward: 'Bring forward', backward: 'Send backward' }[direction], () => commands.reorder(this.selection, direction)); }
  group() {
    const shapes = this.selection.filter(shape => shape.name !== 'p:graphicFrame' || !tableOf(shape));
    if (shapes.length < 2) return;
    const made = this.change('Group', () => commands.groupShapes(this.deck, this.part, shapes));
    this.select([made]);
  }
  ungroup() {
    const groups = this.selection.filter(shape => shape.name === 'p:grpSp');
    if (!groups.length) return;
    const freed = this.change('Ungroup', () => groups.flatMap(group => commands.ungroupShape(this.part, group)));
    this.select(freed);
  }
  lock(on) { this.change(on ? 'Lock' : 'Unlock', () => { for (const shape of this.selection) setLock(shape, on); }); }
  remove(label = 'Delete') {
    if (this.cells) { this.clearCells(); return; }
    const shapes = this.selection.filter(shape => !this.isLocked(shape));
    if (!shapes.length) return;
    this.selection = [];
    this.change(label, () => {
      const goodbye = [];
      for (const shape of shapes) {
        const placeholder = placeholderOf(shape);
        const kind = this.deck.kindOf(this.part);
        // Emptying a filled placeholder leaves the empty one behind.
        if (kind === 'slide' && placeholder && !isEmptyPlaceholder(shape) && !['dt', 'ftr', 'sldNum'].includes(placeholder.get('type', 'obj'))) {
          const layout = this.deck.layoutOf(this.part);
          const source = layout ? shapesIn(this.deck.tree(layout)).find(item => { const other = placeholderOf(item); return other && other.get('idx', '0') === placeholder.get('idx', '0') && other.get('type', 'obj') === placeholder.get('type', 'obj'); }) : null;
          if (source) { const fresh = emptyPlaceholder(placeholder, source, shapeId(shape)); shapeHolder(shape).parent.insertAfter(shapeHolder(shape), fresh); }
        }
        goodbye.push(shape);
      }
      commands.removeShapes(this.deck, this.part, goodbye);
    });
    this.select([]);
  }
  duplicate({ dx = null, dy = null, shapes = this.selection } = {}) {
    if (!shapes.length) return;
    const repeat = this.lastCopy && this.lastCopy.made.length === shapes.length && this.lastCopy.made.every(id => shapes.some(shape => shapeId(shape) === id)) ? this.lastCopy : null;
    let byX = dx;
    let byY = dy;
    if (dx === null) {
      byX = 228600;
      byY = 228600;
      if (repeat) { const now = this.transformOf(shapes[0]); byX = now.x - repeat.from.x; byY = now.y - repeat.from.y; }
    }
    const from = this.transformOf(shapes[0]);
    const packed = commands.packShapes(this.deck, this.part, shapes);
    const made = this.change('Duplicate', () => {
      const copies = commands.unpackShapes(this.deck, this.part, packed, { dx: byX, dy: byY });
      const parent = shapeHolder(shapes[0]).parent;
      if (parent.name === 'p:grpSp') { for (const copy of copies) parent.append(shapeHolder(copy)); for (const copy of copies) commands.refitGroups(copy, this.view.context); }
      return copies;
    });
    this.select(made);
    this.lastCopy = dx === null ? { made: made.map(shapeId), from: { x: from.x, y: from.y } } : null;
  }

  // ---- words, wherever they are -----------------------------------------------------------------------------------
  // [{ shape, cell, body }] for everything selected.
  textTargets() {
    const list = [];
    const visit = shape => {
      if (shape.name === 'p:grpSp') { for (const child of shapesIn(shape)) visit(child); return; }
      const table = tableOf(shape);
      if (table) {
        const grid = new TableGrid(table);
        const range = this.cells && this.cells.shape === shape ? this.cells : { top: 0, left: 0, bottom: grid.rowCount - 1, right: grid.columnCount - 1 };
        for (let row = range.top; row <= range.bottom; row += 1) for (let column = range.left; column <= range.right; column += 1) { const cell = grid.cell(row, column); if (cell && !cell.flag('hMerge') && !cell.flag('vMerge') && cell.child('a:txBody')) list.push({ shape, cell: { row, column }, body: cell.child('a:txBody') }); }
        return;
      }
      if (shape.child('p:txBody')) list.push({ shape, cell: null, body: shape.child('p:txBody') });
    };
    if (this.text.active) return [{ shape: this.text.shape, cell: this.text.cell, body: this.text.body }];
    for (const shape of this.selection) visit(shape);
    return list;
  }
  textStylesFor(shape, cell) {
    const { context } = this.view;
    if (!cell) return context.textStyles(shape, shape.child('p:txBody'));
    const grid = new TableGrid(tableOf(shape));
    return cellTextStyles(grid.cell(cell.row, cell.column), context, new TableLook(grid, context).text(cell.row, cell.column));
  }
  // How the selected words look now, for the toolbar.
  look() {
    const [target] = this.textTargets();
    if (!target || !target.body) return null;
    const { shape, cell, body } = target;
    const styles = this.textStylesFor(shape, cell);
    const active = this.text.active;
    const from = active ? this.text.ordered.from : startOfBody();
    const paragraph = paragraphsOf(body)[from.p] || null;
    const style = styles.paragraph(paragraph);
    const at = active && !this.text.collapsed ? { p: from.p, o: from.o + 1 } : active ? from : { p: 0, o: 1 };
    const node = (active && this.text.pending) || (paragraph ? runPropertiesAt(body, at) : null);
    return { run: styles.run(style, node), paragraph: style, body: cell ? null : this.view.context.bodyProperties(shape, body), shape, cell, node };
  }
  formatText(label, change, { merge = null } = {}) {
    if (this.text.active) { this.text.format(label, change); return; }
    const targets = this.textTargets();
    if (!targets.length) return;
    this.editShapes(label, shape => { for (const target of targets) if (target.shape === shape) formatRuns(target.body, startOfBody(), endOfBody(target.body), change); }, { shapes: [...new Set(targets.map(target => target.shape))], merge });
  }
  formatParagraphs(label, change, { merge = null } = {}) {
    const wrap = target => { const styles = this.textStylesFor(target.shape, target.cell); return (properties, paragraph, index) => change(properties, styles.paragraph(paragraph), index); };
    if (this.text.active) { this.text.formatParagraphs(label, wrap({ shape: this.text.shape, cell: this.text.cell })); return; }
    const targets = this.textTargets();
    if (!targets.length) return;
    this.editShapes(label, shape => { for (const target of targets) if (target.shape === shape) formatParagraphs(target.body, startOfBody(), endOfBody(target.body), wrap(target)); }, { shapes: [...new Set(targets.map(target => target.shape))], merge });
  }
  toggleText(what) {
    const look = this.look();
    if (!look) return;
    const { run } = look;
    const change = {
      bold: node => node.set('b', run.bold ? '0' : '1'), italic: node => node.set('i', run.italic ? '0' : '1'), underline: node => node.set('u', run.underline !== 'none' ? 'none' : 'sng'),
      strike: node => node.set('strike', run.strike !== 'noStrike' ? 'noStrike' : 'sngStrike'), super: node => node.set('baseline', run.baseline > 0 ? '0' : '30000'), sub: node => node.set('baseline', run.baseline < 0 ? '0' : '-25000'),
    }[what];
    this.formatText({ bold: 'Bold', italic: 'Italic', underline: 'Underline', strike: 'Strikethrough', super: 'Superscript', sub: 'Subscript' }[what], change);
  }
  setFont(name) { this.formatText('Font', node => setRunFont(node, name)); }
  setFontSize(points) { this.formatText('Font size', node => node.set('sz', Math.round(clamp(points, 1, 4000) * 100)), { merge: 'size' }); }
  stepFontSize(direction) {
    const steps = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96, 115, 138, 166, 199, 239, 287, 344, 413];
    const look = this.look();
    if (!look) return;
    const base = look.run.size;
    this.formatText(direction > 0 ? 'Larger' : 'Smaller', node => { const size = node.has('sz') ? node.number('sz') / 100 : base; const next = direction > 0 ? steps.find(step => step > size + 0.01) || size + 10 : [...steps].reverse().find(step => step < size - 0.01) || Math.max(1, size - 1); node.set('sz', Math.round(next * 100)); }, { merge: 'size' });
  }
  setFontColour(color) { this.formatText('Font colour', node => setRunFill(node, element('a:solidFill', null, [colorNode(color)]))); }
  setHighlight(color) { this.formatText('Highlight', node => { node.remove('a:highlight'); if (color) node.place(element('a:highlight', null, [colorNode(color)]), ORDER.run); }); }
  setAlign(align) { this.formatParagraphs('Align text', node => node.set('algn', align)); }
  toggleList(bullet) {
    const look = this.look();
    if (!look) return;
    const same = bullet && ((bullet.scheme && look.paragraph.bullet.kind === 'number' && look.paragraph.bullet.scheme === bullet.scheme) || (bullet.character && look.paragraph.bullet.kind === 'char' && (!bullet.exact || look.paragraph.bullet.character === bullet.character)));
    this.editLists(bullet && bullet.scheme ? 'Numbering' : 'Bullets', ({ lines, chosen, read }) => setMarks(lines, chosen, same ? null : bullet, read), { scope: 'lines' });
    if (this.text.active) this.text.focus();
  }
  textScale(shape, cell) { return cell ? 1 : this.view.context.bodyProperties(shape, shape.child('p:txBody')).fontScale || 1; }
  // Which lines a list tool changes unless told otherwise: all of a chosen box, the marked
  // lines, or the whole list the caret is in.
  get listScope() {
    if (!this.text.active) return 'all';
    const { from, to } = this.text.ordered;
    if (from.p !== to.p) return 'lines';
    const line = this.listLines(this.textTargets()[0])[from.p];
    return line && line.kind !== 'none' ? 'list' : 'lines';
  }
  listLines({ shape, cell, body }) { return body ? readLines(body, this.textStylesFor(shape, cell), this.textScale(shape, cell)) : []; }
  // scope: a name (see chooseLines), or the numbers of the lines themselves.
  chosenLines(lines, scope) { if (Array.isArray(scope)) return scope.filter(index => lines[index]); if (!this.text.active) return chooseLines(lines, {}, 'all'); const { from, to } = this.text.ordered; return chooseLines(lines, { from: from.p, to: to.p }, scope); }
  // How the chosen list looks now: { lines, chosen, lead, styles }, or null without words.
  listLook(scope = this.listScope) {
    let first = null;
    for (const target of this.textTargets()) {
      const lines = this.listLines(target);
      const chosen = this.chosenLines(lines, scope);
      if (!chosen.length) continue;
      const lead = lines[chosen.find(index => lines[index].kind !== 'none') ?? chosen[0]];
      const look = { lines, chosen, lead, shape: target.shape, cell: target.cell };
      if (lead.kind !== 'none') return look;
      first = first || look;
    }
    return first;
  }
  // change({ lines, chosen, styles, read }) works on the chosen lines of every chosen box.
  // The caret and the keyboard stay where they are.
  editLists(label, change, { scope = this.listScope, merge = null } = {}) {
    const act = target => {
      const read = () => this.listLines(target);
      const lines = read();
      const chosen = this.chosenLines(lines, scope);
      if (!chosen.length) return;
      change({ lines, chosen, styles: this.textStylesFor(target.shape, target.cell), read });
      for (const index of chosen) dropEmptyProperties(lines[index].paragraph);
    };
    const targets = this.textTargets();
    if (!targets.length) return;
    if (this.text.active) { const { range } = this.text; this.text.apply(label, () => { act(targets[0]); return range; }, { merge, still: true }); return; }
    this.editShapes(label, shape => { for (const target of targets) if (target.shape === shape) act(target); }, { shapes: [...new Set(targets.map(target => target.shape))], merge });
  }
  changeLevel(step) { if (this.text.active) this.text.changeLevel(step); else this.editLists(step > 0 ? 'Indent more' : 'Indent less', ({ lines, chosen, styles }) => { for (const index of chosen) { const { paragraph, style } = lines[index]; stepLevel(ownProperties(paragraph), style, styles, step); } }, { scope: 'all' }); }
  // Body properties: margins, anchoring, autofit, columns, direction.
  setBody(label, change) {
    const shapes = [];
    const visit = shape => { if (shape.name === 'p:grpSp') shapesIn(shape).forEach(visit); else if (shape.name === 'p:sp') shapes.push(shape); };
    this.selection.forEach(visit);
    this.editShapes(label, shape => { const body = shape.child('p:txBody'); if (body) change(body.ensure('a:bodyPr', ORDER.textBody), shape); }, { shapes });
  }
  setAnchor(anchor) {
    if (this.table) { this.eachCell('Align in cell', cell => cell.ensure('a:tcPr').set('anchor', anchor)); return; }
    this.setBody('Align text', node => node.set('anchor', anchor));
  }
  eachCell(label, action) {
    const range = this.cellRange;
    if (!range) return;
    this.change(label, () => { const grid = new TableGrid(tableOf(range.shape)); for (let row = range.top; row <= range.bottom; row += 1) for (let column = range.left; column <= range.right; column += 1) { const cell = grid.cell(row, column); if (cell) action(cell, row, column, grid); } });
  }
  clearCells() { this.eachCell('Clear cells', cell => { const body = cell.child('a:txBody'); if (body && bodyText(body)) deleteRange(body, startOfBody(), endOfBody(body)); }); }

  // ---- around a table ---------------------------------------------------------------------------------------------------
  nextCell(step) {
    const { shape, cell } = this.text;
    const grid = new TableGrid(tableOf(shape));
    let position = cell.row * grid.columnCount + cell.column;
    let next = null;
    while (!next) {
      position += step;
      if (position < 0) return;
      if (position >= grid.rowCount * grid.columnCount) { this.text.end(); this.change('Insert row', () => { insertRow(tableOf(shape), grid.rowCount, grid.rowCount - 1); syncTableFrame(shape); }); const again = this.selection[0] || shape; this.text.begin(again, { cell: { row: grid.rowCount, column: 0 }, where: 'end' }); this.drawOverlay(); return; }
      const row = Math.floor(position / grid.columnCount);
      const column = position % grid.columnCount;
      const found = grid.cell(row, column);
      if (found && !found.flag('hMerge') && !found.flag('vMerge')) next = { row, column };
    }
    this.text.begin(shape, { cell: next, where: 'all' });
    this.drawOverlay();
  }
  moveCell(step) {
    const { shape, cell } = this.text;
    const grid = new TableGrid(tableOf(shape));
    const row = step > 0 ? cell.row + grid.span(cell.row, cell.column).rows : cell.row - 1;
    if (row < 0 || row >= grid.rowCount) return;
    const owner = grid.owner(row, cell.column);
    this.text.begin(shape, { cell: { row: owner.row, column: owner.column }, where: step > 0 ? 'start' : 'end' });
    this.drawOverlay();
  }

  // ---- after typing --------------------------------------------------------------------------------------------------------
  afterTextChange() { this.drawOverlay(); this.notifySelection(); this.keepCaretVisible(); }
  afterTextEditing(shape) {
    this.drawOverlay();
    const locks = shape.path('p:nvSpPr/p:cNvSpPr');
    const empty = shape.parent && locks && locks.flag('txBox') && shape.child('p:txBody') && !bodyText(shape.child('p:txBody'));
    if (empty && this.view.context.fill(shape).kind === 'none' && this.view.context.line(shape).fill.kind === 'none') { this.selection = []; this.change('Remove empty text box', () => commands.removeShapes(this.deck, this.part, [shape])); } else if (isEmptyPlaceholder(shape)) this.renderer.refresh(this.view, shape);
    this.drawOverlay();
    this.notifySelection();
  }
  keepCaretVisible() {
    const selection = document.getSelection();
    if (!selection.rangeCount || this.fitting) return;
    const caret = selection.getRangeAt(0).getBoundingClientRect();
    const box = this.scroller.getBoundingClientRect();
    if (!caret.height) return;
    if (caret.bottom > box.bottom - 20) this.scroller.scrollTop += caret.bottom - box.bottom + 60;
    if (caret.top < box.top + 20) this.scroller.scrollTop -= box.top - caret.top + 60;
  }
  // The next box to type in, or a new slide after the last one.
  nextTextBox() {
    const list = shapesIn(this.deck.tree(this.part)).filter(shape => shape.name === 'p:sp' && placeholderOf(shape) && !['dt', 'ftr', 'sldNum'].includes(placeholderOf(shape).get('type', 'obj')));
    const current = this.text.shape || this.single;
    const next = list[list.indexOf(current) + 1];
    if (!next || (current && !list.includes(current))) { this.onAction('newSlide'); return; }
    this.select([next]);
    this.text.begin(next, { where: 'all' });
    this.drawOverlay();
  }

  // ---- keys -----------------------------------------------------------------------------------------------------------------------
  // Returns true when the key was used. Shortcuts with ⌘ live in the app.
  key(event) {
    if (!this.view) return false;
    if (this.gesture && event.key === 'Escape') { this.stopGesture(); event.preventDefault(); return true; }
    if (this.text.active) {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); this.nextTextBox(); return true; }
      return this.text.key(event);
    }
    if (this.crop && (event.key === 'Enter' || event.key === 'Escape')) { event.preventDefault(); this.finishCrop(); return true; }
    const command = event.metaKey || event.ctrlKey;
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[event.key] && this.selection.length) {
      event.preventDefault();
      const step = command || event.altKey ? 1 : 8;
      const [x, y] = arrows[event.key];
      if (event.shiftKey) { this.setTransform((own, shape) => { const grow = 4 * EMU * step / 4; return { width: Math.max(EMU, own.width + x * grow), height: Math.max(EMU, own.height - y * grow), x: own.x - x * grow / 2, y: own.y + y * grow / 2 }; }, { label: 'Resize', merge: 'keys' }); return true; }
      this.moveBy(this.selection, x * step, y * step, { merge: 'nudge' });
      return true;
    }
    if (event.key === 'Escape') { if (this.tool) { this.setTool(null); return true; } if (this.selection.length) { const group = this.selection[0].parent && this.selection[0].parent.name === 'p:grpSp' ? this.selection[0].parent : null; this.select(group ? [group] : []); event.preventDefault(); return true; } return false; }
    if ((event.key === 'Delete' || event.key === 'Backspace') && this.selection.length) { event.preventDefault(); this.remove(); return true; }
    if (event.key === 'Tab' && !command) {
      const shapes = shapesIn(this.deck.tree(this.part)).filter(shape => this.view.frameOf(shape));
      if (!shapes.length) return false;
      event.preventDefault();
      const at = this.selection.length ? shapes.indexOf(this.selection[event.shiftKey ? 0 : this.selection.length - 1]) : event.shiftKey ? 0 : -1;
      this.select([shapes[(at + (event.shiftKey ? -1 : 1) + shapes.length) % shapes.length]]);
      return true;
    }
    const shape = this.single;
    if (!shape || command || event.isComposing) return false;
    const canType = (shape.name === 'p:sp' && !gestures.isLineShape(shape)) || tableOf(shape);
    if (!canType || this.isLocked(shape)) return false;
    if (event.key === 'Enter' || event.key === 'F2') { event.preventDefault(); this.text.begin(shape, { cell: tableOf(shape) ? { row: this.cells ? this.cells.top : 0, column: this.cells ? this.cells.left : 0 } : null, where: 'all' }); this.drawOverlay(); return true; }
    if (event.key.length === 1 && !event.altKey) {
      const cell = tableOf(shape) ? { row: this.cells ? this.cells.top : 0, column: this.cells ? this.cells.left : 0 } : null;
      this.cells = null;
      // The key itself is typed by the browser once the words have the keyboard.
      this.text.begin(shape, { cell, where: 'all' });
      this.drawOverlay();
      return true;
    }
    return false;
  }
}

function placeholderHoldsObject(shape) { return ['pic', 'chart', 'tbl', 'media', 'clipArt'].includes(placeholderOf(shape).get('type', 'obj')); }
const LOCK_NAMES = { 'p:sp': ['p:nvSpPr/p:cNvSpPr', 'a:spLocks'], 'p:pic': ['p:nvPicPr/p:cNvPicPr', 'a:picLocks'], 'p:grpSp': ['p:nvGrpSpPr/p:cNvGrpSpPr', 'a:grpSpLocks'], 'p:graphicFrame': ['p:nvGraphicFramePr/p:cNvGraphicFramePr', 'a:graphicFrameLocks'], 'p:cxnSp': ['p:nvCxnSpPr/p:cNvCxnSpPr', 'a:cxnSpLocks'] };
function setLock(shape, on) {
  const [path, name] = LOCK_NAMES[shape.name] || [];
  const holder = path ? shape.path(path) : null;
  if (!holder) return;
  const node = holder.child(name) || holder.insertAt(0, element(name));
  for (const flag of ['noMove', 'noResize', 'noRot']) node.set(flag, on && !(flag === 'noRot' && name === 'a:graphicFrameLocks') ? '1' : null);
  if (!Object.keys(node.attributes).length && !node.elements.length) node.detach();
}
function draftProperties(preset, adjustments) {
  const list = element('a:avLst', null, Object.entries(adjustments).map(([name, value]) => element('a:gd', { name, fmla: `val ${Math.round(value)}` })));
  return element('p:spPr', null, [element('a:prstGeom', { prst: preset }, [list])]);
}
export { runsOf, boundsOf, toEmu, shapeName, drawingProperties, insertColumn };

export const EDITOR_CSS = `
.over-words,.over-words *{cursor:text}
.stage-scroll{position:absolute;inset:0;overflow:auto;outline:none;overscroll-behavior:contain;touch-action:pan-x pan-y}
.stage-space{position:relative;min-width:100%;min-height:100%}
.stage-page{position:absolute;box-shadow:0 0 0 1px rgba(22,33,47,.1),0 10px 30px rgba(22,33,47,.1)}
.stage-scale{position:absolute;left:0;top:0;transform-origin:0 0}
.stage-overlay{position:absolute;inset:0;pointer-events:none}
.slide[data-mode=edit]{overflow:visible}
.slide[data-mode=edit] .slide-behind{overflow:hidden}
.slide[data-mode=edit] .shape{pointer-events:none}
.slide[data-mode=edit] .text-frame{pointer-events:none}
.slide[data-mode=edit] .run{pointer-events:auto;cursor:text}
.slide[data-mode=edit] .is-open>.text-frame>.text-body{pointer-events:auto;cursor:text}
.slide[data-mode=edit] .is-editing>.text-frame,.slide[data-mode=edit] .is-editing .text-body{pointer-events:auto;cursor:text}
.slide[data-mode=edit] .hit-area,.slide[data-mode=edit] .hit-box{cursor:move}
.slide[data-mode=edit] td{pointer-events:auto;cursor:text}
.slide[data-mode=edit] .is-placeholder::after{content:"";position:absolute;inset:0;border:1px dashed #9aa6b2;pointer-events:auto;cursor:text}
.slide[data-mode=edit] .is-placeholder>.text-frame{z-index:1}
.slide[data-mode=edit] .is-editing.is-placeholder::after{display:none}
.slide[data-mode=edit] .is-editing .para.is-empty[data-bullet]::before{visibility:visible;opacity:.4}
.is-prompt .run{opacity:.62}
.text-body[contenteditable]{caret-color:auto}
::highlight(slides-selection){background:#c9dcf5}
.sel{position:absolute;z-index:3;width:0;height:0}
.sel-box{position:absolute;border:1px solid var(--accent,#b8401f)}
.sel.is-text .sel-box{border-style:dashed}
.sel-edge{position:absolute;pointer-events:auto;cursor:move}
.sel-edge.is-top,.sel-edge.is-bottom{left:0;right:0;height:8px}.sel-edge.is-left,.sel-edge.is-right{top:0;bottom:0;width:8px}
.sel-edge.is-top{top:-5px}.sel-edge.is-bottom{bottom:-5px}.sel-edge.is-left{left:-5px}.sel-edge.is-right{right:-5px}
.sel-handle{position:absolute;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:#fff;border:1.5px solid var(--accent,#b8401f);pointer-events:auto;box-shadow:0 1px 2px rgba(22,33,47,.2)}
.sel-handle::after,.sel-adjust::after{content:"";position:absolute;inset:-7px}
.sel-adjust{position:absolute;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:#ffc83d;border:1.5px solid #8a6200;pointer-events:auto;cursor:default}
.sel-turn{position:absolute;left:50%;top:-34px;width:22px;height:22px;margin-left:-11px;display:flex;align-items:center;justify-content:center;border-radius:50%;background:#fff;color:#4a5768;box-shadow:0 0 0 1px rgba(22,33,47,.18);pointer-events:auto;cursor:grab}
.sel-lock{position:absolute;left:-10px;top:-10px;width:22px;height:22px;display:flex;align-items:center;justify-content:center;border-radius:50%;background:#fff;color:#4a5768;box-shadow:0 0 0 1px rgba(22,33,47,.18)}
.sel.is-locked .sel-box{border-color:#7b8794}
.is-copying{cursor:copy}
.table-line{position:absolute;pointer-events:auto;z-index:1}
.table-line.is-column{top:0;bottom:0;width:7px;margin-left:-3px;cursor:col-resize}.table-line.is-row{left:0;right:0;height:7px;margin-top:-3px;cursor:row-resize}
.table-line:hover{background:rgba(184,64,31,.28)}
.table-cells{position:absolute;background:rgba(56,120,210,.2);box-shadow:inset 0 0 0 1.5px #3878d2}
.guides,.draft,.draft-ink{position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible}
.guides line{stroke:#d6336c;stroke-width:1;stroke-dasharray:4 3}.guides .gap{stroke:#d6336c;stroke-width:1.2;fill:none}
.draft path{fill:rgba(184,64,31,.08);stroke:var(--accent,#b8401f);stroke-width:1.2}.draft.is-line path{fill:none;stroke-width:1.6}
.marquee{position:absolute;z-index:5;border:1px solid #3878d2;background:rgba(56,120,210,.12);pointer-events:none;box-sizing:border-box}
.site{position:absolute;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;border-radius:50%;background:#fff;border:1.5px solid #4a5768}.site.is-chosen{background:#2b8a3e;border-color:#2b8a3e;transform:scale(1.4)}
.holder-actions{position:absolute;display:flex;gap:6px;transform:translate(-50%,-50%);pointer-events:auto}
.holder-actions button{width:44px;height:44px;display:flex;align-items:center;justify-content:center;border:1px solid #e0e5eb;border-radius:12px;background:#fff;color:#4a5768;cursor:pointer}
.holder-actions button:hover{color:var(--accent,#b8401f);border-color:currentColor}
.stage-hint{position:absolute;display:none;padding:4px 9px;border-radius:8px;background:#16212f;color:#fff;font-size:12px;font-variant-numeric:tabular-nums;pointer-events:none;white-space:nowrap;z-index:3}
.stage-scroll.is-drawing,.stage-scroll.is-drawing *{cursor:crosshair!important}
.crop{position:absolute;pointer-events:none}
.crop-image{position:absolute;pointer-events:auto;cursor:move}.crop-image img{position:absolute;max-width:none;display:block}
.crop-image.is-faded{inset:0}.crop-image.is-faded img{opacity:.35}.crop-image.is-clear{overflow:hidden}
.crop-frame{position:absolute;box-shadow:0 0 0 1px #16212f}
.crop-handle{position:absolute;width:22px;height:22px;pointer-events:auto}
.crop-handle.is-nw{left:-3px;top:-3px;border-left:4px solid #16212f;border-top:4px solid #16212f;cursor:nwse-resize}.crop-handle.is-ne{right:-3px;top:-3px;border-right:4px solid #16212f;border-top:4px solid #16212f;cursor:nesw-resize}
.crop-handle.is-sw{left:-3px;bottom:-3px;border-left:4px solid #16212f;border-bottom:4px solid #16212f;cursor:nesw-resize}.crop-handle.is-se{right:-3px;bottom:-3px;border-right:4px solid #16212f;border-bottom:4px solid #16212f;cursor:nwse-resize}
.crop-handle.is-n,.crop-handle.is-s{left:50%;margin-left:-11px;height:8px;cursor:ns-resize}.crop-handle.is-n{top:-3px;border-top:4px solid #16212f}.crop-handle.is-s{bottom:-3px;border-bottom:4px solid #16212f}
.crop-handle.is-e,.crop-handle.is-w{top:50%;margin-top:-11px;width:8px;cursor:ew-resize}.crop-handle.is-e{right:-3px;border-right:4px solid #16212f}.crop-handle.is-w{left:-3px;border-left:4px solid #16212f}
`;
