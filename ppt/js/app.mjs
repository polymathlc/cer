// Polymath Slides: the application. Opens files, holds the commands, and keeps
// the ribbon, the slide list, the canvas and the panels in step.

import { Deck, shapesIn, allShapes, shapeId, shapeName, shapeHolder, placeholderOf, drawingProperties, isEmptyPlaceholder } from './deck.mjs';
import { SlideRenderer, SLIDE_CSS, isTitleShape, diagramShapes, mediaOf } from './render.mjs';
import { MediaStore, sniffMedia, imageSize } from './media.mjs';
import { Editor, EDITOR_CSS } from './editor.mjs';
import { SlideList, FormatPane, AnimationPane, SelectionPane } from './panes.mjs';
import { ListPane } from './list-pane.mjs';
import { CommentPane } from './comment-pane.mjs';
import { Ribbon } from './ribbon.mjs';
import { h, button, menu, dialog, confirmDialog, toast, busy, chooseFiles, closePopovers, hasPopover, isMac, keepFocus, popover, shortcutLabel, pause, setting, select as choiceList, field as labelled } from './ui.mjs';
import { icon } from './icons.mjs';
import * as files from './files.mjs';
import * as commands from './commands.mjs';
import * as dialogs from './dialogs.mjs';
import { buildDiagram, readDiagram, isDiagram, describeDiagram, smartArtOf, readSmartArt, smartArtShapes } from './diagrams.mjs';
import { askDiagram, askSmartArt, diagramSetting } from './diagram-window.mjs';
import { openPhotoEditor } from './photo-editor.mjs';
import { workingSize } from './photo-core.mjs';
import { newDeck, newFromStarter, STARTERS, DESIGNS, designById, createNotes, applyDesign, layoutByType, setThemeColors, setThemeFonts, addDesign, removeMaster } from './template.mjs';
import { SlideShow, SHOW_CSS } from './slideshow.mjs';
import { copyShapes, pasteOnto, makeTable } from './clipboard.mjs';
import { addChartPart, sampleData } from './chart.mjs';
import { tableOf, TableGrid, insertRow, insertColumn, deleteRows, deleteColumns, mergeCells, splitMerged, setCellBorders, setCellFill, syncTableFrame, registerTableStyle } from './table.mjs';
import { bodyText, insertRun, setBodyText, startOfBody, endOfBody, runsOf, paragraphsOf, paragraphText, clearRunFormatting, changeCase, formatRuns } from './text.mjs';
import { equationRun, mathToSource, mathHolder, isMathRun, mathToText } from './math.mjs';
import { setShapeLink, shapeLinkNode, runLinkNode, linkNode } from './links.mjs';
import { drawingPath } from './svgpath.mjs';
import { inkPath } from './slideshow.mjs';
import { addEffect, EFFECT_LIBRARY, readEffects, writeEffects, startsAlone, setStartsAlone } from './animation.mjs';
import { readTransition, writeTransition, TRANSITIONS, playTransition } from './transition.mjs';
import { element, fragment } from './xml.mjs';
import { ORDER } from './schema.mjs';
import { REL } from './opc.mjs';
import { simplify } from './gestures.mjs';
import { readTransform, transformNode, propertiesOf } from './styles.mjs';
import { round } from './units.mjs';

export const VERSION = '1.4.0';
const EMU = 9525;
const CHART_URI = 'http://schemas.openxmlformats.org/drawingml/2006/chart';

export class App {
  constructor(root) {
    this.root = root;
    this.deck = null;
    this.file = null;
    this.part = null;
    this.view = 'normal';
    this.slideSelection = [];
    this.commands = this.makeCommands();
    this.byShortcut = new Map();
    for (const [id, command] of Object.entries(this.commands)) for (const keys of [command.shortcut, ...(command.also || [])].filter(Boolean)) this.byShortcut.set(keys, id);
    document.head.append(h('style', null, SLIDE_CSS, EDITOR_CSS, SHOW_CSS));
    this.build();
    this.listen();
  }

  // ---- the frame round everything -----------------------------------------------------
  build() {
    const shell = {};
    this.shell = shell;
    shell.name = h('input', { type: 'text', className: 'file-name', value: '', 'aria-label': 'File name', spellcheck: false, onchange: () => this.rename(shell.name.value), onkeydown: event => { event.stopPropagation(); if (event.key === 'Enter') shell.name.blur(); if (event.key === 'Escape') { shell.name.value = this.file.name; shell.name.blur(); } } });
    shell.status = h('span', { className: 'save-state', 'aria-live': 'polite' });
    shell.undo = button({ icon: 'undo', title: 'Undo', shortcut: 'mod+z', className: 'quiet', onClick: () => this.run('undo') });
    shell.redo = button({ icon: 'redo', title: 'Redo', shortcut: 'mod+shift+z', className: 'quiet', onClick: () => this.run('redo') });
    shell.fileMenu = button({ label: 'File', className: 'quiet file-button', menu: true, onClick: () => menu(shell.fileMenu, this.fileMenu()) });
    shell.tabs = h('nav', { className: 'tabs', role: 'tablist', 'aria-label': 'Tools' });
    shell.search = button({ icon: 'search', title: 'Search every tool', shortcut: 'mod+/', className: 'quiet', onClick: () => this.searchTools() });
    shell.present = h('div', { className: 'split present' }, button({ label: 'Present', icon: 'play', className: 'primary', title: 'Present', onClick: () => this.run(this.deck && this.slideIndex > 0 ? 'presentHere' : 'present') }), button({ icon: 'chevron-down', title: 'Ways to present', className: 'primary split-arrow', onClick: event => menu(event.currentTarget, ['present', 'presentHere', 'presenter', 'rehearse'].map(id => this.menuItem(id)), { align: 'end' }) }));
    shell.top = h('header', { className: 'topbar' }, h('button', { type: 'button', className: 'mark', title: 'Start screen', 'aria-label': 'Start screen', onclick: () => this.goHome(), html: '<img src="./assets/app-icons/mark.svg" width="26" height="26" alt="">' }), shell.fileMenu, shell.undo, shell.redo, h('div', { className: 'file-id' }, shell.name, shell.status), shell.tabs, shell.search, shell.present);
    shell.bar = h('div', { className: 'ribbon', role: 'toolbar', 'aria-label': 'Ribbon', onmousedown: keepFocus });
    shell.list = h('aside', { className: 'slide-list' });
    shell.stage = h('main', { className: 'stage' });
    shell.notes = h('textarea', { className: 'notes', placeholder: 'Notes for you while presenting', 'aria-label': 'Speaker notes', oninput: () => this.writeNotes(), onkeydown: event => { if (!(event.metaKey || event.ctrlKey) || ['a', 'c', 'x', 'v'].includes(event.key.toLowerCase())) event.stopPropagation(); } });
    shell.notesGrip = h('div', { className: 'notes-grip', role: 'separator', 'aria-orientation': 'horizontal', title: 'Drag to resize the notes', onpointerdown: event => this.dragSize(event, 'notes') });
    shell.centre = h('div', { className: 'centre' }, shell.stage, shell.notesGrip, shell.notes);
    shell.sorter = h('div', { className: 'sorter', hidden: true });
    shell.panelTitle = h('h2');
    shell.panelBody = h('div', { className: 'panel-content' });
    shell.panel = h('aside', { className: 'panel', hidden: true }, h('div', { className: 'panel-head' }, shell.panelTitle, button({ icon: 'close', title: 'Close panel', className: 'quiet', onClick: () => this.showPanel(null) })), shell.panelBody);
    shell.place = h('button', { type: 'button', className: 'status-text', onclick: () => this.setView(this.view === 'sorter' ? 'normal' : 'sorter') });
    shell.zoomLabel = button({ label: '100%', title: 'Fit the slide to the window', className: 'quiet zoom-label', onClick: () => this.run('zoomFit') });
    shell.zoom = h('input', { type: 'range', min: 10, max: 400, value: 100, className: 'zoom', 'aria-label': 'Zoom', oninput: () => this.editor.setZoom(Number(shell.zoom.value) / 100) });
    shell.views = h('div', { className: 'view-buttons' }, ...[['normal', 'normal', 'Normal'], ['sorter', 'sorter', 'Slide sorter']].map(([id, glyph, title]) => { const node = button({ icon: glyph, title, className: 'quiet', onClick: () => this.setView(id) }); node.dataset.view = id; return node; }));
    shell.notesButton = button({ label: 'Notes', icon: 'notes', className: 'quiet', onClick: () => this.toggleNotes() });
    shell.commentsButton = button({ label: 'Comments', icon: 'comment', className: 'quiet', pressed: false, onClick: () => this.showPanel('comments') });
    shell.foot = h('footer', { className: 'statusbar' }, h('span', { className: 'version', title: 'Polymath Slides' }, `v${VERSION}`), shell.place, h('span', { className: 'spacer' }), shell.commentsButton, shell.notesButton, shell.views, button({ icon: 'zoom-out', title: 'Zoom out', className: 'quiet', onClick: () => this.run('zoomOut') }), shell.zoom, button({ icon: 'zoom-in', title: 'Zoom in', className: 'quiet', onClick: () => this.run('zoomIn') }), shell.zoomLabel);
    shell.middle = h('div', { className: 'middle' }, shell.list, shell.sorter, shell.centre, shell.panel);
    shell.editor = h('div', { className: 'editor', hidden: true }, shell.top, shell.bar, shell.middle, shell.foot);
    shell.start = h('div', { className: 'start' });
    this.root.replaceChildren(shell.start, shell.editor);
    const notesHeight = setting('notes-height');
    if (notesHeight) shell.notes.style.height = `${notesHeight}px`;
    this.setNotesShown(setting('notes-shown') !== false);
    this.ribbon = new Ribbon(this, shell.tabs, shell.bar);
    this.find = new dialogs.FindBar(this);
  }
  listen() {
    document.addEventListener('keydown', event => this.key(event));
    document.addEventListener('copy', event => this.onCopy(event));
    document.addEventListener('cut', event => { if (this.onCopy(event)) { if (this.listFocused) this.run('deleteSlide'); else this.editor.remove('Cut'); } });
    document.addEventListener('paste', event => this.onPaste(event));
    window.addEventListener('beforeunload', event => { if (this.deck && this.deck.dirty) { event.preventDefault(); event.returnValue = ''; } });
    window.addEventListener('dragover', event => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; document.body.classList.add('is-dropping'); });
    window.addEventListener('dragleave', event => { if (!event.relatedTarget) document.body.classList.remove('is-dropping'); });
    window.addEventListener('drop', event => { event.preventDefault(); document.body.classList.remove('is-dropping'); this.onDrop(event); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && this.deck && this.deck.dirty) this.keepDraft(); });
    if ('launchQueue' in window) launchQueue.setConsumer(async launch => { if (launch.files && launch.files.length) { const handle = launch.files[0]; await this.openFile(await files.readHandle(handle)); } });
  }

  // ---- the start screen ------------------------------------------------------------------
  async showStart() {
    this.shell.editor.hidden = true;
    this.shell.start.hidden = false;
    document.title = 'Polymath Slides';
    const { renderStart } = await import('./start.mjs');
    await renderStart(this, this.shell.start);
  }
  async goHome() { if (this.deck && this.deck.dirty) await this.keepDraft(); if (this.editor && this.editor.text.active) this.editor.text.end(); await this.showStart(); }
  resume() { this.shell.start.hidden = true; this.shell.editor.hidden = false; this.titleBar(); this.editor.layoutStage(); }

  async mayLeave() {
    if (!this.deck || !this.deck.dirty) return true;
    const answer = await dialog({ title: `Save changes to ${this.file.name}?`, content: h('p', { className: 'dialog-text' }, 'If you do not save, the changes since the last save will be lost.'), actions: [{ label: 'Do not save', value: 'drop', danger: true }, { label: 'Cancel', value: null }, { label: 'Save', value: 'save', primary: true }] }).done;
    if (answer === 'save') return this.save();
    if (answer === 'drop') { await files.dropDraft(this.file.id); return true; }
    return false;
  }
  async openFile(file, { draft = null } = {}) {
    if (!file) return;
    if (!(await this.mayLeave())) return;
    let wait = busy(`Opening ${file.name}`);
    await pause();
    try {
      const opened = await files.openBytes(file.bytes, { onStep: words => wait.say(words), askPassword: async again => { wait.end(); const password = await dialogs.askPassword(files.withoutExtension(file.name), again); wait = busy(`Opening ${file.name}`); await pause(); return password; } });
      if (!opened) return;
      const { deck, converted, lock } = opened;
      const changed = files.asPresentation(deck);
      const template = /\.(potx|potm|pot)$/i.test(file.name);
      const keepsMacros = /\.(pptm|ppsm|potm)$/i.test(file.name);
      this.use(deck, { id: draft ? draft.id : crypto.randomUUID(), name: files.withoutExtension(file.name) + (template ? ' copy' : ''), handle: converted || template || changed ? null : file.handle, extension: keepsMacros ? 'pptm' : 'pptx', lock });
      if (draft) { deck.version += 1; this.titleBar(); }
      if (converted) toast('Converted from the old .ppt format. It will be saved as .pptx.');
      this.rememberFile();
    } catch (error) {
      console.error(error);
      dialog({ title: 'That file could not be opened', content: h('p', { className: 'dialog-text' }, error.message || 'The file may be damaged.'), actions: [{ label: 'OK', primary: true }] });
    } finally { wait.end(); }
  }
  async startNew(starter = null, design = null) {
    if (!(await this.mayLeave())) return;
    const deck = starter ? newFromStarter(starter) : newDeck({ design: design || DESIGNS[0] });
    if (!starter) { deck.addSlide(layoutByType(deck, 'title'), 0); deck.settle(); }
    this.use(deck, { id: crypto.randomUUID(), name: starter ? starter.name : 'Presentation', handle: null, extension: 'pptx' });
  }
  use(deck, file) {
    if (this.media) this.media.release();
    this.deck = deck;
    this.file = file;
    this.media = new MediaStore();
    this.renderer = new SlideRenderer(deck, this.media);
    if (!this.editor) {
      this.editor = new Editor({ host: this.shell.stage, renderer: this.renderer, media: this.media, onSelection: () => this.selectionChanged(), onAction: (name, detail) => this.canvasAction(name, detail), onMenu: event => this.canvasMenu(event), onZoom: (zoom, fitting) => { this.shell.zoom.value = Math.round(zoom * 100); this.shell.zoomLabel.querySelector('span').textContent = `${Math.round(zoom * 100)}%`; this.shell.zoomLabel.setAttribute('aria-pressed', String(fitting)); } });
      this.editor.pasteIntoText = data => this.pasteIntoText(data);
      this.list = new SlideList(this, this.shell.list, { size: 164 });
      this.sorter = new SlideList(this, this.shell.sorter, { size: 236, sorter: true });
      this.formatPane = new FormatPane(this, this.shell.panelBody);
      this.animationPane = new AnimationPane(this, this.shell.panelBody);
      this.selectionPane = new SelectionPane(this, this.shell.panelBody);
      this.commentPane = new CommentPane(this, this.shell.panelBody);
      this.listPane = new ListPane(this, this.shell.panelBody);
      this.listWindows = new Set();
      this.editor.extraNodes = () => this.commentPane.marks();
    } else { this.editor.renderer = this.renderer; this.editor.media = this.media; }
    this.editor.open(deck);
    this.editor.corrects = setting('autocorrect') !== false;
    this.editor.spelling = setting('spelling') !== false;
    this.editor.gridStep = setting('grid') ? 8 : 0;
    deck.on('change', detail => this.changed(detail));
    deck.on('saved', () => this.titleBar());
    this.shell.start.hidden = true;
    this.shell.editor.hidden = false;
    this.view = 'normal';
    this.shell.sorter.hidden = true;
    this.shell.centre.hidden = false;
    this.shell.list.hidden = false;
    this.editor.fitting = true;
    this.part = null;
    const first = deck.slides[0];
    this.chooseSlides(first ? [first.part] : [], first ? first.part : null);
    this.list.rebuild();
    this.countComments();
    this.titleBar();
    this.ribbon.setTab('home');
    files.askToKeepStorage();
  }

  // ---- where we are --------------------------------------------------------------------------
  get slideIndex() { return this.deck ? this.deck.indexOf(this.part) : -1; }
  get listFocused() { return Boolean(document.activeElement && (this.shell.list.contains(document.activeElement) || this.shell.sorter.contains(document.activeElement))); }
  chooseSlides(parts, current) {
    this.slideSelection = parts;
    if (current !== this.part) { this.part = current; this.editor.show(current); this.readNotes(); }
    for (const list of [this.list, this.sorter]) if (list) list.showSelection({ scroll: true });
    this.placeText();
    this.ribbon.refresh();
    this.refreshPanel();
  }
  placeText() {
    const { deck } = this;
    const index = this.slideIndex;
    this.shell.place.textContent = this.view === 'master' ? 'Slide master' : deck.slides.length ? `Slide ${index + 1} of ${deck.slides.length}` : 'No slides';
    for (const node of this.shell.views.children) node.setAttribute('aria-pressed', String(node.dataset.view === this.view));
  }
  changed({ parts, source }) {
    const { deck } = this;
    // The slide on show may be gone, or back again.
    const present = deck.package.parts.get(this.part ? this.part.name : '') === this.part && (this.view === 'master' || deck.slides.some(slide => slide.part === this.part));
    const structure = parts.has(deck.presentationPart) || [...parts].some(part => /slideMaster|slideLayout/.test(part.contentType));
    this.slideSelection = this.slideSelection.filter(part => (this.view === 'master' ? deck.package.parts.get(part.name) === part : deck.slides.some(slide => slide.part === part)));
    if (!present) { const pool = this.view === 'master' ? [...deck.masters, ...deck.layouts] : deck.slides.map(slide => slide.part); const next = pool[Math.min(Math.max(0, this.lastIndex || 0), pool.length - 1)] || null; this.part = null; this.chooseSlides(next ? [next] : [], next); } else this.editor.deckChanged({ parts, source });
    this.lastIndex = Math.max(0, this.slideIndex);
    if (structure) { this.list.rebuild(); if (this.view === 'sorter') this.sorter.rebuild(); }
    this.list.update(parts);
    if (this.view === 'sorter') this.sorter.update(parts);
    if ([...parts].some(part => /notes/i.test(part.name)) && document.activeElement !== this.shell.notes) this.readNotes();
    if (structure || [...parts].some(part => /comment/i.test(part.name))) { this.countComments(); this.editor.drawOverlay(); }
    this.titleBar();
    this.placeText();
    this.ribbon.refresh();
    this.refreshPanel();
    // A safety copy a few seconds after each change, and at least every 15 seconds while typing.
    clearTimeout(this.draftTimer);
    this.draftDue = this.draftDue || Date.now() + 15000;
    this.draftTimer = setTimeout(() => { this.draftDue = 0; this.keepDraft(); }, Math.max(0, Math.min(4000, this.draftDue - Date.now())));
  }
  selectionChanged() { this.ribbon.refresh(); this.refreshPanel(); for (const refresh of this.listWindows) refresh(); }
  titleBar() {
    if (!this.file) return;
    const { shell } = this;
    if (document.activeElement !== shell.name) shell.name.value = this.file.name;
    shell.name.style.width = `calc(${Math.min(34, Math.max(8, this.file.name.length + 1))}ch + 26px)`;
    shell.status.textContent = this.saving ? 'Saving…' : this.deck.dirty ? 'Not saved' : this.file.handle || this.file.saved ? (this.file.lock ? 'Saved, locked' : 'Saved') : '';
    shell.undo.disabled = !this.deck.canUndo;
    shell.redo.disabled = !this.deck.canRedo;
    const undo = this.deck.undoStack[this.deck.undoStack.length - 1];
    shell.undo.title = undo ? `Undo ${undo.label.toLowerCase()}  ${shortcutLabel('mod+z')}` : 'Undo';
    document.title = `${this.deck.dirty ? '• ' : ''}${this.file.name} – Polymath Slides`;
  }
  setView(view) {
    if (view === this.view) return;
    const { shell } = this;
    if (this.editor.text.active) this.editor.text.end();
    const before = this.view;
    this.view = view;
    shell.sorter.hidden = view !== 'sorter';
    shell.list.hidden = view === 'sorter';
    shell.centre.hidden = view === 'sorter';
    shell.foot.classList.toggle('is-sorter', view === 'sorter');
    if (view === 'master') { this.beforeMaster = this.part; const layout = this.deck.layoutOf(this.part) || this.deck.masters[0]; this.part = null; this.chooseSlides([layout], layout); this.list.rebuild(); this.list.showSelection({ scroll: true }); this.ribbon.setTab('master'); } else if (before === 'master') { const back = this.deck.slides.some(slide => slide.part === this.beforeMaster) ? this.beforeMaster : (this.deck.slides[0] || {}).part; this.part = null; this.chooseSlides(back ? [back] : [], back || null); this.list.rebuild(); if (this.ribbon.tab === 'master') this.ribbon.setTab('home'); }
    if (view === 'sorter') { this.sorter.rebuild(); this.sorter.showSelection({ scroll: true }); shell.sorter.focus(); }
    if (view === 'normal') { this.editor.layoutStage(); this.list.showSelection({ scroll: true }); }
    this.showNotesBox();
    this.placeText();
    this.ribbon.refresh();
  }

  // ---- notes --------------------------------------------------------------------------------------
  readNotes() { const isSlide = this.part && this.deck.kindOf(this.part) === 'slide'; this.shell.notes.disabled = !isSlide; this.shell.notes.value = isSlide ? this.deck.notesText(this.part) : ''; }
  writeNotes() { const { part } = this; const text = this.shell.notes.value; this.deck.edit('Notes', () => this.deck.setNotes(part, text, createNotes), { merge: `notes${part.name}` }); }
  toggleNotes() { this.setNotesShown(!this.notesShown); setting('notes-shown', this.notesShown); if (this.notesShown) this.shell.notes.focus(); if (this.editor) this.editor.layoutStage(); }
  setNotesShown(shown) { this.notesShown = shown; this.showNotesBox(); }
  showNotesBox() { const shown = this.notesShown && this.view !== 'master'; this.shell.notes.hidden = !shown; this.shell.notesGrip.hidden = !shown; this.shell.notesButton.setAttribute('aria-pressed', String(shown)); }
  dragSize(event) {
    const { notes } = this.shell;
    const start = { y: event.clientY, height: notes.offsetHeight };
    const move = now => { notes.style.height = `${Math.max(36, Math.min(innerHeight * 0.6, start.height + start.y - now.clientY))}px`; };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); setting('notes-height', notes.offsetHeight); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  // ---- the panel on the right ---------------------------------------------------------------------------
  showPanel(name) {
    this.panel = name && this.panel === name ? null : name;
    const pane = { format: this.formatPane, animation: this.animationPane, selection: this.selectionPane, comments: this.commentPane, lists: this.listPane }[this.panel] || null;
    this.pane = pane;
    this.shell.panel.hidden = !pane;
    this.shell.middle.dataset.panel = this.panel || '';
    this.shell.panelBody.replaceChildren();
    if (pane) { pane.signature = null; pane.refresh(true); this.shell.panelTitle.textContent = pane.title; }
    this.shell.commentsButton.setAttribute('aria-pressed', String(this.panel === 'comments'));
    this.editor.layoutStage();
    this.editor.drawOverlay();
    this.ribbon.refresh();
  }
  // How many comments still wait for an answer, beside the button at the foot of the window.
  countComments() { const count = this.commentPane.everywhere().length; const { commentsButton } = this.shell; const old = commentsButton.querySelector('.count'); if (old) old.remove(); if (count) commentsButton.append(h('b', { className: 'count' }, String(count))); commentsButton.title = count ? `Comments: ${count} open in this presentation` : 'Comments'; commentsButton.setAttribute('aria-label', commentsButton.title); }
  refreshPanel() { if (!this.pane || !this.part) return; this.pane.refresh(); this.shell.panelTitle.textContent = this.pane.title; }

  // ---- saving -----------------------------------------------------------------------------------------------
  async bytes() {
    if (this.editor.text.active) this.editor.deck.breakMerge();
    this.touchProperties();
    const bytes = await this.deck.package.save();
    return this.file.lock ? this.file.lock.close(bytes) : bytes;
  }
  async setPassword() {
    const { file, deck } = this;
    const answer = await dialogs.choosePassword(Boolean(file.lock));
    if (!answer || this.file !== file) return;
    const wait = busy(answer.password ? 'Locking' : 'Unlocking');
    await pause();
    try { file.lock = answer.password ? await (await import('./crypt.mjs')).Lock.make(answer.password) : null; } finally { wait.end(); }
    deck.version += 1;
    this.titleBar();
    this.keepDraft();       // the safety copy is locked, or not, like the file
    toast(file.lock ? 'Save the file to lock it.' : 'Save the file to take the password off.', { action: { label: 'Save', onClick: () => this.save() } });
  }
  touchProperties() {
    const core = this.deck.package.root.relatedByType(REL.coreProperties);
    if (!core || !core.isXml) return;
    const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const stamp = core.root.child('dcterms:modified');
    if (stamp) { stamp.textContent = now; core.changed = true; }
  }
  async save() {
    if (!this.deck) return false;
    if (!this.file.handle && files.canSaveInPlace()) return this.saveAs();
    this.saving = true;
    this.titleBar();
    try {
      const bytes = await this.bytes();
      if (this.file.handle) {
        if (!(await files.mayUse(this.file.handle, 'readwrite'))) { toast('The browser needs your permission to save to that file.'); return false; }
        await files.writeHandle(this.file.handle, bytes);
      } else { files.download(bytes, `${files.tidyName(this.file.name)}.${this.file.extension}`); toast('Saved to your Downloads folder.'); }
      this.deck.markSaved();
      this.file.saved = true;
      await files.dropDraft(this.file.id);
      this.rememberFile();
      return true;
    } catch (error) {
      console.error(error);
      await this.keepDraft();
      dialog({ title: 'The file could not be saved', content: h('p', { className: 'dialog-text' }, `${error.message || 'Something went wrong.'} A working copy is safe in this browser. Try Save As to another place.`), actions: [{ label: 'OK', primary: true }] });
      return false;
    } finally { this.saving = false; this.titleBar(); }
  }
  async saveAs() {
    const name = `${files.tidyName(this.file.name)}.${this.file.extension}`;
    if (!files.canSaveInPlace()) { this.file.handle = null; return this.save(); }
    const handle = await files.pickSaveHandle(name);
    if (!handle) return false;
    this.file.handle = handle;
    this.file.name = files.withoutExtension(handle.name);
    return this.save();
  }
  rename(name) { const tidy = files.tidyName(name); if (tidy === this.file.name) return; this.file.name = tidy; if (this.file.handle && this.file.handle.move) this.file.handle.move(`${tidy}.${this.file.extension}`).catch(() => {}); this.titleBar(); }
  async keepDraft() { if (!this.deck || !this.deck.dirty) return; const { file, deck } = this; const { version } = deck; try { const open = await deck.package.save(); const bytes = file.lock ? await file.lock.close(open) : open; if (this.deck !== deck || !deck.dirty) return; await files.keepDraft({ id: file.id, name: file.name, bytes, handle: file.handle, version, locked: Boolean(file.lock), thumb: file.lock ? null : await this.smallPicture() }); } catch (error) { console.warn('Polymath Slides could not keep a safety copy:', error.message); } }
  async rememberFile() { try { await files.rememberRecent({ id: this.file.id, name: this.file.name, handle: this.file.handle, locked: Boolean(this.file.lock), thumb: this.file.lock ? null : await this.smallPicture() }); } catch (error) { /* the list is a convenience */ } }
  async smallPicture() {
    try { const { Exporter } = await import('./export.mjs'); const exporter = new Exporter(this.deck); try { const { canvas } = await exporter.canvas(this.deck.slides[0].part, 400); return canvas.toDataURL('image/jpeg', 0.8); } finally { exporter.dispose(); } } catch (error) { return null; }
  }
  async exportAs() {
    const choice = await dialogs.askExport(this);
    if (!choice || !choice.parts.length) return;
    const { Exporter } = await import('./export.mjs');
    const exporter = new Exporter(this.deck);
    const wait = busy('Preparing slides');
    const progress = (index, total) => wait.say(`Slide ${index + 1} of ${total}`, index / total);
    const name = files.tidyName(this.file.name);
    try {
      if (choice.format === 'pdf') files.download(await exporter.pdf(choice.parts, { title: this.file.name }, progress), `${name}.pdf`, 'application/pdf');
      else { const result = await exporter.pictures(choice.parts, { width: choice.width, type: `image/${choice.format}` }, progress); files.download(result.bytes, choice.parts.length === 1 ? `${name} ${this.deck.indexOf(choice.parts[0]) + 1}.${result.extension}` : `${name}.${result.extension}`, result.type); }
      toast('Exported to your Downloads folder.');
    } catch (error) { console.error(error); toast('That did not work. Try Print, then Save as PDF.', { tone: 'bad' }); } finally { exporter.dispose(); wait.end(); }
  }
  async printOut() {
    const choice = await dialogs.askPrint(this);
    if (!choice) return;
    const { printDeck } = await import('./export.mjs');
    const outline = choice.what === 'outline' ? h('div', null, choice.parts.map(part => h('section', { style: { marginBottom: '18px' } }, h('strong', null, `${this.deck.indexOf(part) + 1}  ${dialogs.slideTitle(this.deck, part)}`), shapesIn(this.deck.tree(part)).filter(shape => shape.child('p:txBody') && placeholderOf(shape) && !/itle/.test(placeholderOf(shape).get('type', ''))).map(shape => h('div', { style: { whiteSpace: 'pre-wrap', marginLeft: '22px' } }, bodyText(shape.child('p:txBody'))))))) : null;
    await printDeck(this.deck, this.media, choice.parts, choice.what, { paper: choice.paper, title: this.file.name, outline });
  }

  // ---- presenting ------------------------------------------------------------------------------------------------
  async present({ from = 0, presenter = false, rehearse = false } = {}) {
    if (!this.deck.slides.length) return;
    if (this.editor.text.active) this.editor.text.end();
    closePopovers();
    this.showing = new SlideShow({ deck: this.deck, media: this.media, renderer: this.renderer, notify: words => toast(words, { time: 8000 }), onEnd: result => this.afterShow(result) });
    await this.showing.start({ from, presenter, rehearse });
  }
  async afterShow({ part, ink, timings }) {
    this.showing = null;
    if (part && this.deck.slides.some(slide => slide.part === part) && this.view !== 'master') this.chooseSlides([part], part);
    this.editor.scroller.focus({ preventScroll: true });
    if (timings && timings.size) { const total = [...timings.values()].reduce((sum, time) => sum + time, 0); if (await confirmDialog('Keep these timings?', `The show took ${Math.floor(total / 60000)} min ${Math.round(total / 1000) % 60} s. Keep them, and slides will move on by themselves.`, { yes: 'Keep', no: 'Do not keep' })) this.deck.edit('Slide timings', () => { for (const [slide, time] of timings) { writeTransition(slide.root, { ...readTransition(slide.root), after: Math.round(time / 100) * 100 }); slide.touch(); } }); }
    if (ink.length && await confirmDialog('Keep your drawings?', 'What you drew on the slides during the show can stay there as shapes.', { yes: 'Keep', no: 'Remove' })) {
      this.deck.edit('Keep drawings', () => { for (const [slide, strokes] of ink) for (const stroke of strokes) { const shape = commands.createFreeform(this.deck, slide, simplify(stroke.points, 0.6).map(([x, y]) => [x * EMU, y * EMU]), { name: 'Ink' }); commands.setLine(slide, shape, { fill: { kind: 'solid', color: { hex: stroke.color.slice(1), alpha: stroke.marker ? 50000 : undefined } }, width: stroke.width, cap: 'rnd', join: 'round' }); } });
    }
  }
  previewTransition() {
    const { editor, renderer, deck } = this;
    const index = this.slideIndex;
    if (index < 0 || this.previewing) return;
    const transition = readTransition(this.part.root);
    if (transition.type === 'none') return;
    this.previewing = true;
    const stage = h('div', { className: 'transition-preview' });
    const from = deck.slides[index - 1] ? renderer.render(deck.slides[index - 1].part, 'show') : null;
    const to = renderer.render(this.part, 'show');
    for (const view of [from, to]) if (view) { Object.assign(view.element.style, { position: 'absolute', left: 0, top: 0 }); stage.append(view.element); }
    Object.assign(stage.style, { width: `${to.width}px`, height: `${to.height}px` });
    editor.scale.append(stage);
    editor.overlay.style.visibility = 'hidden';
    playTransition(stage, from, to, transition).finally(() => { stage.remove(); editor.overlay.style.visibility = ''; this.previewing = false; });
  }

  // ---- pictures, films, sound ------------------------------------------------------------------------------------------
  // Whatever a person picks becomes something PowerPoint can show.
  async readPicture(file) {
    let bytes = new Uint8Array(await file.arrayBuffer());
    let { type, extension } = sniffMedia(bytes) || { type: file.type, extension: (file.name.split('.').pop() || 'png').toLowerCase() };
    const draw = async (source, width = null, height = null) => {
      const image = new Image();
      image.src = URL.createObjectURL(source);
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = width || image.naturalWidth || 800;
      canvas.height = height || image.naturalHeight || 600;
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(image.src);
      const blob = await new Promise(resolve => { canvas.toBlob(resolve, 'image/png'); });
      return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
    };
    if (type === 'image/svg+xml' || /\.svg$/i.test(file.name)) {
      const size = imageSize(bytes, 'image/svg+xml') || { width: 300, height: 300 };
      const scale = Math.min(4, 2400 / Math.max(size.width, size.height));
      const raster = await draw(new Blob([bytes], { type: 'image/svg+xml' }), Math.round(size.width * scale), Math.round(size.height * scale));
      return { bytes: raster.bytes, extension: 'png', type: 'image/png', svg: bytes, width: size.width, height: size.height, name: file.name };
    }
    if (!['image/png', 'image/jpeg', 'image/gif', 'image/bmp', 'image/tiff', 'image/x-emf', 'image/x-wmf'].includes(type)) { const raster = await draw(file); ({ bytes } = raster); type = 'image/png'; extension = 'png'; }
    let size = imageSize(bytes, type);
    if (!size) { const image = new Image(); image.src = URL.createObjectURL(new Blob([bytes], { type })); await image.decode().catch(() => {}); size = { width: image.naturalWidth || 400, height: image.naturalHeight || 300 }; }
    return { bytes, extension, type, width: size.width, height: size.height, name: file.name };
  }
  async choosePicture() { const [file] = await chooseFiles('image/*,.svg,.emf,.wmf,.heic'); if (!file) return null; try { return await this.readPicture(file); } catch (error) { toast('That picture could not be read.', { tone: 'bad' }); return null; } }
  // The empty placeholder to fill, or the middle of the slide.
  placeFor(width, height, { fill = false, types = ['pic', 'obj', 'clipArt'] } = {}) {
    const { editor, deck } = this;
    const waiting = [editor.single, ...shapesIn(deck.tree(this.part))].find(shape => shape && placeholderOf(shape) && isEmptyPlaceholder(shape) && types.includes(placeholderOf(shape).get('type', 'obj')));
    const slide = deck.slideSize;
    if (waiting && deck.kindOf(this.part) === 'slide') {
      const box = editor.transformOf(waiting);
      if (fill) return { frame: { x: box.x, y: box.y, width: box.width, height: box.height }, waiting, crop: null };
      const picture = placeholderOf(waiting).get('type') === 'pic';
      const ratio = width / height;
      if (picture) { const wide = ratio > box.width / box.height; const cut = wide ? (1 - (box.width / box.height) / ratio) / 2 : (1 - ratio / (box.width / box.height)) / 2; return { frame: { x: box.x, y: box.y, width: box.width, height: box.height }, waiting, crop: wide ? { l: cut, r: cut, t: 0, b: 0 } : { l: 0, r: 0, t: cut, b: cut } }; }
      const scale = Math.min(box.width / width, box.height / height);
      return { frame: { x: box.x + (box.width - width * scale) / 2, y: box.y + (box.height - height * scale) / 2, width: width * scale, height: height * scale }, waiting, crop: null };
    }
    const scale = Math.min(1, slide.width * 0.8 / (width * EMU), slide.height * 0.8 / (height * EMU)) * EMU;
    return { frame: { x: (slide.width - width * scale) / 2, y: (slide.height - height * scale) / 2, width: width * scale, height: height * scale }, waiting: null, crop: null };
  }
  // The new object takes over the placeholder it fills, so a change of layout still moves it.
  takePlace(shape, waiting) {
    if (!waiting) return;
    const holder = placeholderOf(waiting);
    const list = shape.elements[0].child('p:nvPr');
    if (list) list.insertAt(0, holder.clone());
    commands.removeShapes(this.deck, this.part, [waiting]);
  }
  async insertPicture(file, point = null) {
    let picture;
    try { picture = await this.readPicture(file); } catch (error) { toast('That picture could not be read.', { tone: 'bad' }); return; }
    const { frame, waiting, crop } = this.placeFor(picture.width, picture.height);
    if (point && !waiting) { frame.x = point.x * EMU - frame.width / 2; frame.y = point.y * EMU - frame.height / 2; }
    const made = this.editor.change('Insert picture', () => { const shape = commands.createPicture(this.deck, this.part, picture, frame, { description: '', crop }); this.takePlace(shape, waiting); return shape; });
    this.editor.select([made]);
  }
  async insertFilm(file, kind) {
    const wait = busy(kind === 'audio' ? 'Adding the sound' : 'Adding the video');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const found = sniffMedia(bytes);
      const extension = (file.name.split('.').pop() || (kind === 'audio' ? 'mp3' : 'mp4')).toLowerCase();
      const film = { bytes, extension, type: (found && /^(video|audio)\//.test(found.type) ? found.type : file.type) || (kind === 'audio' ? 'audio/mpeg' : 'video/mp4') };
      const poster = kind === 'audio' ? await this.soundPicture() : await this.firstFrame(file);
      const { frame, waiting } = kind === 'audio' ? this.placeFor(64, 64, { types: [] }) : this.placeFor(poster.width, poster.height, { types: ['obj', 'media'] });
      const made = this.editor.change(kind === 'audio' ? 'Insert audio' : 'Insert video', () => { const shape = commands.createFilm(this.deck, this.part, film, poster, frame, { kind, name: kind === 'audio' ? 'Audio' : 'Video' }); this.takePlace(shape, waiting); return shape; });
      this.editor.select([made]);
    } catch (error) { console.error(error); toast(`That ${kind} could not be added.`, { tone: 'bad' }); } finally { wait.end(); }
  }
  async firstFrame(file) {
    const video = h('video', { muted: true, playsInline: true, preload: 'auto' });
    video.src = URL.createObjectURL(file);
    const ready = new Promise((resolve, reject) => { video.onseeked = resolve; video.onerror = reject; video.onloadeddata = () => { video.currentTime = Math.min(0.5, (video.duration || 1) / 4); }; setTimeout(resolve, 6000); });
    await ready.catch(() => {});
    const width = video.videoWidth || 960;
    const height = video.videoHeight || 540;
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width, height });
    const context = canvas.getContext('2d');
    context.fillStyle = '#16212f';
    context.fillRect(0, 0, width, height);
    try { context.drawImage(video, 0, 0, width, height); } catch (error) { /* a plain card instead */ }
    URL.revokeObjectURL(video.src);
    return { bytes: await canvasBytes(canvas, 'image/jpeg'), extension: 'jpg', type: 'image/jpeg', width, height };
  }
  async soundPicture() {
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width: 256, height: 256 });
    const context = canvas.getContext('2d');
    context.fillStyle = '#e9edf1';
    context.beginPath(); context.arc(128, 128, 124, 0, Math.PI * 2); context.fill();
    context.fillStyle = '#4a5768';
    context.fill(new Path2D('M72 104v48h32l44 38V66l-44 38z'));
    context.strokeStyle = '#4a5768'; context.lineWidth = 10; context.lineCap = 'round';
    context.stroke(new Path2D('M168 100a40 40 0 0 1 0 56M188 82a64 64 0 0 1 0 92'));
    return { bytes: await canvasBytes(canvas, 'image/png'), extension: 'png', type: 'image/png', width: 256, height: 256 };
  }

  // ---- things to insert ----------------------------------------------------------------------------------------------------
  insertTable(rows, columns) {
    const place = this.placeFor(1, 1, { fill: true, types: ['obj', 'tbl'] });
    const { waiting } = place;
    const area = waiting ? place.frame : null;
    const data = Array.from({ length: rows }, () => Array.from({ length: columns }, () => ''));
    if (waiting) this.deck.edit('Insert table', () => { const made = makeTable(this.editor, data, { shape: area }); this.takePlace(made, waiting); }); else makeTable(this.editor, data);
    const shape = [...shapesIn(this.deck.tree(this.part))].reverse().find(item => tableOf(item));
    this.editor.select([shape]);
    this.editor.text.begin(this.editor.single, { cell: { row: 0, column: 0 }, where: 'start' });
    this.editor.drawOverlay();
  }
  async insertChart() {
    const kind = await dialogs.chooseChart();
    if (!kind) return;
    const grid = dialogs.dataGrid(sampleData(kind));
    const go = await dialog({ title: 'Chart data', content: grid.node, wide: true, actions: [{ label: 'Cancel', value: false }, { label: 'Insert chart', primary: true, value: true }] }).done;
    if (!go) return;
    const { width, height } = this.deck.slideSize;
    const place = this.placeFor(1, 1, { fill: true, types: ['obj', 'chart'] });
    const frame = place.waiting ? place.frame : { x: width * 0.14, y: height * 0.2, width: width * 0.72, height: height * 0.66 };
    const made = this.editor.change('Insert chart', () => {
      const part = addChartPart(this.deck, this.part, kind, grid.rows);
      const id = typeof part === 'string' ? part : this.part.relate(part, REL.chart);
      const shape = commands.createGraphicFrame(this.deck, this.part, frame, 'Chart', CHART_URI, element('c:chart', { 'xmlns:c': 'http://schemas.openxmlformats.org/drawingml/2006/chart', 'r:id': id }));
      this.takePlace(shape, place.waiting);
      return shape;
    });
    this.editor.select([made]);
  }
  // ---- diagrams ----
  // The diagram that is chosen, or that the chosen shape is part of.
  get diagram() { let node = this.editor && this.editor.view ? this.editor.single : null; while (node && !isDiagram(node)) node = node.parent; return node || null; }
  // The points of a text box, when it holds more than one.
  pointsOf(shape) {
    const body = shape && shape.name === 'p:sp' && !isTitleShape(shape) && shape.parent === this.deck.tree(this.part) ? shape.child('p:txBody') : null;
    const lines = body ? paragraphsOf(body).map(paragraph => { const settings = paragraph.child('a:pPr'); return { text: paragraphText(paragraph).replace(/\s+/g, ' ').trim(), level: settings ? settings.number('lvl', 0) : 0 }; }).filter(line => line.text) : [];
    return lines.length > 1 ? lines.map(({ text, level }) => '  '.repeat(level) + text).join('\n') : '';
  }
  // The size something really has on the slide: a group round it may draw it larger or smaller.
  realSize(shape) { const { width, height } = this.editor.view.frameOf(shape); return { width: width * EMU, height: height * EMU }; }
  // The part of the slide below its title.
  roomForDiagram() {
    const { width, height } = this.deck.slideSize;
    const title = shapesIn(this.deck.tree(this.part)).find(shape => isTitleShape(shape) && this.editor.transformOf(shape));
    const own = title ? this.editor.transformOf(title) : null;
    const top = own && own.y + own.height < height * 0.45 ? own.y + own.height + height * 0.02 : height * 0.1;
    return { x: width * 0.07, y: top, width: width * 0.86, height: height * 0.93 - top };
  }
  // Text that is already a list of points can be turned into a diagram.
  async insertDiagram() {
    const { editor, deck, part } = this;
    const source = editor.text.active ? editor.text.shape : editor.single;
    const text = this.pointsOf(source);
    editor.text.end();
    const waiting = text ? null : this.placeFor(1, 1, { fill: true, types: ['obj', 'dgm'] }).waiting;
    let frame = this.roomForDiagram();
    if (text || waiting) { const own = editor.transformOf(text ? source : waiting); if (own.height > deck.slideSize.height * 0.25) frame = { x: own.x, y: own.y, width: own.width, height: own.height }; }
    const recipe = await askDiagram(this, { recipe: text ? { text } : null, frame });
    if (!recipe || this.part !== part) return;
    const made = editor.change('Insert diagram', () => {
      const group = commands.addToSlide(deck, part, buildDiagram(recipe, { frame, ...diagramSetting(this), id: deck.nextShapeId(part) }));
      if (text || waiting) commands.removeShapes(deck, part, [text ? source : waiting]);
      return group;
    });
    editor.select([made]);
  }
  async editDiagram() {
    const { editor, deck, part, diagram: old } = this;
    if (!old) return;
    editor.text.end();
    const recipe = readDiagram(old);
    const { x, y, width, height, rotation, flipH, flipV } = readTransform(transformNode(old));
    const frame = { x, y, ...this.realSize(old) };
    const next = await askDiagram(this, { recipe, frame, editing: true });
    if (!next || this.part !== part || !old.parent || ['kind', 'look', 'tone', 'text'].every(key => next[key] === recipe[key])) return;
    const made = editor.change('Edit diagram', () => {
      const group = buildDiagram(next, { frame, ...diagramSetting(this), id: shapeId(old), nextId: deck.nextShapeId(part), name: shapeName(old) });
      commands.writeTransform(group, { x, y, width, height, rotation, flipH, flipV });
      // A description written by hand stays; ours follows the words.
      const said = drawingProperties(old).get('descr', '');
      if (said && !said.startsWith(describeDiagram(recipe.kind, '').split(':')[0])) drawingProperties(group).set('descr', said);
      const link = shapeLinkNode(old);
      if (link) drawingProperties(group).insertAt(0, link.clone());
      old.replaceWith(group);
      return group;
    });
    editor.select([made]);
  }
  // SmartArt from PowerPoint: its drawing as shapes, or its words as a diagram.
  async changeSmartArt() {
    const { editor, deck, part } = this;
    const old = editor.single;
    if (!smartArtOf(old)) return;
    const points = readSmartArt(old, part);
    const drawn = diagramShapes(smartArtOf(old), part);
    const shapes = Boolean(drawn && shapesIn(drawn.root).length);
    if (!points && !shapes) { toast('There is nothing in this SmartArt to change.'); return; }
    const answer = await askSmartArt({ shapes, points: Boolean(points) });
    if (!answer || !old.parent) return;
    const { x, y, width, height } = editor.transformOf(old);
    const frame = { x, y, ...this.realSize(old) };
    const recipe = answer === 'diagram' ? await askDiagram(this, { recipe: points, frame, title: 'Make it a diagram', action: 'Replace' }) : null;
    if ((answer === 'diagram' && !recipe) || this.part !== part || !old.parent) return;
    const made = editor.change(recipe ? 'Make a diagram' : 'Turn into shapes', () => {
      const id = deck.nextShapeId(part);
      const group = recipe ? buildDiagram(recipe, { frame, ...diagramSetting(this), id }) : smartArtShapes(old, part, { id, size: frame });
      if (recipe) commands.writeTransform(group, { x, y, width, height, rotation: 0 });
      const holder = shapeHolder(old);
      holder.parent.insertBefore(holder, group);
      commands.removeShapes(deck, part, [old]);
      return group;
    });
    editor.select([made]);
    if (!recipe) toast('Double-click any box to type in it.');
  }
  get chartPart() { const shape = this.editor.single; const node = shape ? shape.descendant('c:chart') : null; return node ? this.part.related(node.get('r:id')) : null; }
  async insertEquation() {
    const { editor } = this;
    const { text } = editor;
    // An equation at the caret, or the chosen box, can be edited again.
    let old = null;
    const [target] = editor.textTargets();
    if (text.active) { const { from, to } = text.ordered; const paragraph = paragraphsOf(text.body)[from.p]; old = runsOf(paragraph).find(run => isMathRun(run.node) && run.start <= to.o && run.start + 1 >= from.o); if (old) old = { ...old, p: from.p }; } else if (target && target.body) paragraphsOf(target.body).forEach((paragraph, p) => { const run = runsOf(paragraph).find(item => isMathRun(item.node)); if (run && !old) old = { ...run, p }; });
    const was = text.active ? { shape: text.shape, cell: text.cell, range: text.range } : null;
    const source = await dialogs.askEquation(old ? mathToSource(mathHolder(old.node)) : '');
    if (!source) return;
    const look = editor.look();
    const style = look ? { size: look.run.size } : { size: 28 };
    if (was && !text.active) { editor.select([was.shape]); text.begin(was.shape, { cell: was.cell, where: 'end' }); text.setRange(was.range.anchor, was.range.focus); }
    if (old && target) { const run = equationRun(source, style); this.editor.change('Edit equation', () => old.node.replaceWith(run)); this.wrapEquations(); return; }
    if (text.active) { text.insertField(equationRun(source, style), 'Insert equation'); this.wrapEquations(); return; }
    const { width, height } = this.deck.slideSize;
    const made = editor.change('Insert equation', () => { const shape = commands.createTextBox(this.deck, this.part, { x: width * 0.3, y: height * 0.42, width: width * 0.4, height: 646331 }, { wrap: false }); insertRun(shape.child('p:txBody'), startOfBody(), equationRun(source, { size: 28 })); return shape; });
    editor.select([made]);
    editor.editShapes('Insert equation', () => {}, { merge: null });
    const own = editor.transformOf(editor.single);
    editor.setTransform({ x: (width - own.width) / 2, y: (height - own.height) / 2 }, { label: 'Insert equation' });
    this.wrapEquations();
  }
  // Older versions of PowerPoint are given the equation as plain words.
  wrapEquations() {
    const { deck, part } = this;
    const loose = shapesIn(deck.tree(part)).filter(shape => shape.name === 'p:sp' && shape.descendant('a14:m') && !(shape.parent.name === 'mc:Choice'));
    const wrapped = shapesIn(deck.tree(part)).filter(shape => shape.name === 'p:sp' && shape.parent.name === 'mc:Choice' && shape.descendant('a14:m'));
    if (!loose.length && !wrapped.length) return;
    this.editor.quietly(() => deck.edit('Insert equation', () => {
      const plain = shape => { const copy = shape.clone(); for (const node of [...copy.descendants('a14:m')]) { const words = mathToText(node); const holder = element('a:t'); holder.textContent = words; node.replaceWith(element('a:r', null, [element('a:rPr', { lang: 'en-GB' }), holder])); } return copy; };
      for (const shape of loose) { const at = shape.parent; const holder = element('mc:AlternateContent', { 'xmlns:mc': 'http://schemas.openxmlformats.org/markup-compatibility/2006' }); at.insertBefore(shape, holder); const fallback = plain(shape); holder.append(element('mc:Choice', { 'xmlns:a14': 'http://schemas.microsoft.com/office/drawing/2010/main', Requires: 'a14' }, [shape]), element('mc:Fallback', null, [fallback])); }
      for (const shape of wrapped) { const fallback = shape.parent.parent.child('mc:Fallback'); if (fallback) { fallback.clear(); fallback.append(plain(shape)); } }
      part.touch();
    }, { merge: null }));
    this.editor.refresh();
  }
  insertWords(words) {
    const { editor } = this;
    if (editor.text.active) { editor.text.insertWords(words); return; }
    const { width, height } = this.deck.slideSize;
    const made = editor.change('Insert symbol', () => commands.createTextBox(this.deck, this.part, { x: width * 0.45, y: height * 0.45, width: 914400, height: 369332 }, { text: words, wrap: false }));
    editor.select([made]);
    editor.editShapes('Insert symbol', () => {}, { merge: null });
  }
  insertField(type) {
    const { editor } = this;
    const make = () => { const words = element('a:t'); words.textContent = type === 'slidenum' ? String(this.slideIndex + 1) : new Date().toLocaleDateString('en-GB'); return element('a:fld', { id: `{${crypto.randomUUID().toUpperCase()}}`, type }, [element('a:rPr', { lang: 'en-GB' }), words]); };
    if (!editor.text.active) { const { width, height } = this.deck.slideSize; const made = editor.change('Insert text box', () => { const shape = commands.createTextBox(this.deck, this.part, { x: width * 0.42, y: height * 0.45, width: width * 0.16, height: 369332 }, { wrap: true }); insertRun(shape.child('p:txBody'), startOfBody(), make()); return shape; }); editor.select([made]); return; }
    editor.text.insertField(make());
  }
  async insertPictograms() {
    const list = await dialogs.choosePictograms();
    if (!list.length) return;
    const { width, height } = this.deck.slideSize;
    const size = 1143000;
    const total = list.length * size + (list.length - 1) * 228600;
    const made = this.editor.change(list.length > 1 ? 'Insert icons' : 'Insert icon', () => list.map(([name, d], index) => {
      const { box, xml } = drawingPath(d);
      const scale = size / Math.max(box.width, box.height);
      const shape = commands.createCustom(this.deck, this.part, { x: (width - total) / 2 + index * (size + 228600) + (size - box.width * scale) / 2, y: (height - box.height * scale) / 2, width: box.width * scale, height: box.height * scale }, xml, { name: name.replace(/-/g, ' ').replace(/^./, letter => letter.toUpperCase()), fill: { kind: 'solid', color: { scheme: 'accent1' } }, line: { fill: { kind: 'none' } } });
      drawingProperties(shape).set('descr', name.replace(/-/g, ' '));
      return shape;
    }));
    this.editor.select(made);
  }
  async insertLink() {
    const { editor } = this;
    const { text } = editor;
    if (text.active) {
      const { from, to } = text.ordered;
      const { shape, cell, range } = text;
      const paragraph = paragraphsOf(text.body)[from.p];
      const here = runsOf(paragraph).find(run => run.start <= from.o && run.start + run.length >= from.o && runLinkNode(run.node));
      const words = text.collapsed ? '' : document.getSelection().toString();
      const answer = await dialogs.askLink(this, here ? runLinkNode(here.node) : null, { text: text.collapsed && !here ? '' : null });
      if (!answer) return;
      if (!text.active) { editor.select([shape]); text.begin(shape, { cell, where: 'end' }); text.setRange(range.anchor, range.focus); }
      const start = here ? { p: from.p, o: here.start } : from;
      const end = here ? { p: from.p, o: here.start + here.length } : to;
      if (answer.remove) { text.apply('Remove link', body => { formatRuns(body, start, end, node => node.remove('a:hlinkClick')); return text.range; }); return; }
      const apply = (body, first, last) => formatRuns(body, first, last, node => { node.remove('a:hlinkClick'); node.place(linkNode(this.part, answer.link), ORDER.run); });
      if (!here && !words) { const shown = answer.text || (answer.link.address || 'Link').replace(/^(mailto:|https?:\/\/)/, '').replace(/\/$/, ''); text.insertWords(shown, 'Link'); const after = text.range.focus; text.apply('Link', body => { apply(body, { p: after.p, o: after.o - shown.length }, after); return after; }); return; }
      text.apply('Link', body => { apply(body, start, end); return text.range; });
      return;
    }
    const shapes = editor.selection.slice();
    if (!shapes.length) { toast('Choose some words or a shape first.'); return; }
    const answer = await dialogs.askLink(this, shapeLinkNode(shapes[0]));
    if (answer) editor.change(answer.remove ? 'Remove link' : 'Link', () => { for (const shape of shapes) setShapeLink(this.part, shape, answer.remove ? null : answer.link); });
  }
  async footers() {
    const shapes = shapesIn(this.deck.tree(this.part));
    const find = type => shapes.find(shape => placeholderOf(shape) && placeholderOf(shape).get('type') === type);
    const date = find('dt');
    const footer = find('ftr');
    const answer = await dialogs.askFooters({ date: Boolean(date), dateText: date && !date.descendant('a:fld') ? bodyText(date.child('p:txBody')) : '', footer: footer ? bodyText(footer.child('p:txBody')) : null, number: Boolean(find('sldNum')), skipTitle: true });
    if (!answer) return;
    this.deck.edit('Header and footer', () => commands.setFooters(this.deck, answer.all ? this.deck.slides.map(slide => slide.part) : this.slideSelection, answer));
  }
  async reuseSlides() {
    const file = await files.pickFile();
    if (!file) return;
    let wait = busy(`Reading ${file.name}`);
    let source;
    try { const opened = await files.openBytes(file.bytes, { askPassword: async again => { wait.end(); const password = await dialogs.askPassword(files.withoutExtension(file.name), again); wait = busy(`Reading ${file.name}`); await pause(); return password; } }); if (!opened) return; source = opened.deck; } catch (error) { toast(error.message, { tone: 'bad' }); return; } finally { wait.end(); }
    const choice = await dialogs.chooseSlidesFrom(source, file.name);
    if (!choice) return;
    const made = files.importSlides(this.deck, source, choice.parts, this.slideIndex + 1, choice);
    this.chooseSlides(made, made[0]);
  }

  // ---- slides ---------------------------------------------------------------------------------------------------------------------
  newSlide(layout = null) {
    const { deck } = this;
    const current = this.part && deck.kindOf(this.part) === 'slide' ? deck.layoutOf(this.part) : null;
    let target = layout;
    if (!target && current) { const type = current.root.get('type'); target = type === 'title' ? deck.layoutsOf(deck.masterOf(this.part)).find(item => item.root.get('type') === 'obj') || current : current; }
    if (!target) target = deck.layouts.find(item => item.root.get('type') === 'title') || deck.layouts[0];
    if (this.editor.text.active) this.editor.text.end();
    const part = deck.addSlide(target, this.slideIndex < 0 ? deck.slides.length : this.slideIndex + 1);
    this.chooseSlides([part], part);
    return part;
  }
  moveSlide(step) { const index = this.slideIndex; const to = step < 0 ? Math.max(0, index + step) : Math.min(this.deck.slides.length, index + this.slideSelection.length + step); this.deck.moveSlides(this.slideSelection, to); this.list.showSelection({ scroll: true }); }
  resetSlide() {
    const { deck } = this;
    deck.edit('Reset slide', () => { for (const part of this.slideSelection) { for (const shape of shapesIn(deck.tree(part))) { if (!placeholderOf(shape)) continue; const properties = propertiesOf(shape); if (properties && shape.name === 'p:sp') properties.clear(); else if (transformNode(shape) && shape.name === 'p:pic') { /* a picture keeps its place */ } const body = shape.child('p:txBody'); if (!body) continue; const own = body.child('a:bodyPr'); if (own) { for (const name of Object.keys(own.attributes)) own.set(name, null); own.clear(); } for (const paragraph of paragraphsOf(body)) { const node = paragraph.child('a:pPr'); if (node) { const level = node.get('lvl'); node.clear(); for (const name of Object.keys(node.attributes)) node.set(name, null); node.set('lvl', level); } for (const run of runsOf(paragraph)) { const look = run.node.child('a:rPr'); if (look) clearRunFormatting(look); } } } deck.addPlaceholders(part, deck.layoutOf(part), []); part.touch(); } });
  }
  async renameSection(section) { const name = h('input', { type: 'text', value: section.name, 'aria-label': 'Section name' }); if (await dialog({ title: 'Rename section', content: name, actions: [{ label: 'Cancel', value: false }, { label: 'Rename', primary: true, value: true }] }).done && name.value.trim()) this.deck.renameSection(section.node, name.value.trim()); }
  sectionMenu(event, section) { menu({ x: event.clientX, y: event.clientY }, [{ label: 'Rename section', onClick: () => this.renameSection(section) }, { label: 'Remove section', onClick: () => this.deck.removeSection(section.node) }, { label: 'Remove section and its slides', icon: 'trash', onClick: () => this.deck.removeSection(section.node, { withSlides: true }) }]); }
  slideMenu(event, item) {
    const at = { x: event.clientX, y: event.clientY };
    if (this.view === 'master') { menu(at, [this.menuItem('addLayout'), this.menuItem('renameLayout'), this.menuItem('deleteLayout'), '-', { label: 'Format background', icon: 'background', onClick: () => { this.editor.clear(); if (this.panel !== 'format') this.showPanel('format'); } }]); return; }
    if (!item) { menu(at, [this.menuItem('newSlide'), this.menuItem('paste')]); return; }
    menu(at, [this.menuItem('cut'), this.menuItem('copy'), this.menuItem('paste'), '-', this.menuItem('newSlide'), this.menuItem('duplicateSlide'), this.menuItem('deleteSlide'), '-', { label: 'Layout', icon: 'layout', items: () => this.layoutItems(layout => this.deck.applyLayout(this.slideSelection, layout)) }, this.menuItem('resetSlide'), this.menuItem('hideSlide'), this.menuItem('addSection'), '-', { label: 'Format background', icon: 'background', onClick: () => { this.editor.clear(); if (this.panel !== 'format') this.showPanel('format'); } }]);
  }
  layoutItems(onPick) { const { deck } = this; const current = this.part ? deck.layoutOf(this.part) : null; return deck.masters.flatMap((master, index) => [...(deck.masters.length > 1 ? [{ heading: deck.themeOf(master).name || `Design ${index + 1}` }] : []), ...deck.layoutsOf(master).map(layout => ({ label: deck.layoutName(layout), checked: layout === current, onClick: () => onPick(layout) }))]); }
  backgroundToAll() {
    const { deck } = this;
    const source = this.part.root.path('p:cSld/p:bg');
    deck.edit('Background on all slides', () => { for (const { part } of deck.slides) { if (part === this.part) continue; const data = part.root.child('p:cSld'); data.remove('p:bg'); if (source) { const copy = source.clone(); for (const node of [copy, ...copy.descendants()]) for (const name of ['r:embed', 'r:link']) if (node.has(name)) { const target = this.part.related(node.get(name)); if (target) node.set(name, part.relate(target, REL.image)); } data.place(copy, ORDER.slideData); } part.touch(); } });
    toast('Used on every slide.');
  }

  // ---- animations and transitions -----------------------------------------------------------------------------------------------------
  animate(definition, option) {
    const { editor } = this;
    const targets = editor.selection.slice();
    if (!targets.length) { toast('Choose something on the slide first.'); return; }
    if (editor.text.active) { editor.text.end(); editor.select(targets); }
    editor.change(`Animate: ${definition.name}`, () => { targets.forEach((shape, index) => addEffect(this.part, shape, definition, { option, trigger: index ? 'with' : 'click', byParagraph: this.byParagraph && Boolean(shape.child('p:txBody')) })); });
    if (this.panel !== 'animation') this.showPanel('animation'); else this.animationPane.refresh();
    this.animationPane.play();
  }
  clearAnimations() { const { editor } = this; const ids = new Set(editor.selection.map(shapeId)); editor.change('Remove animations', () => { const effects = readEffects(this.part.root); writeEffects(this.part.root, ids.size ? effects.filter(effect => !ids.has(effect.shapeId)) : []); }); }
  setTransition(change, { all = false, preview = true } = {}) {
    const parts = all ? this.deck.slides.map(slide => slide.part) : this.slideSelection.filter(part => this.deck.kindOf(part) === 'slide');
    const now = readTransition(this.part.root);
    this.deck.edit('Transition', () => { for (const part of parts) { const own = readTransition(part.root); const base = all ? now : own; const next = { ...base, ...change }; if (change.type && change.type !== base.type) { const definition = TRANSITIONS.find(item => item.id === change.type); next.option = change.option !== undefined ? change.option : definition && definition.options ? definition.options[0][0] : ''; next.duration = change.duration || (definition && definition.duration) || base.duration; } writeTransition(part.root, next); part.touch(); } });
    if (preview && !all) this.previewTransition();
  }

  // ---- tables ----------------------------------------------------------------------------------------------------------------------------------
  tableEdit(label, action) {
    const { editor } = this;
    const range = editor.cellRange;
    if (!range) return;
    if (editor.text.active) editor.text.end();
    const { shape } = range;
    let next = null;
    const own = editor.transformOf(shape);
    const roomy = own.x + own.width <= this.deck.slideSize.width + 1;
    editor.change(label, () => {
      next = action(tableOf(shape), range, shape);
      const table = tableOf(shape);
      if (next === 'gone' || !table) return;
      // A new column takes its room from the others when the table would run off the slide.
      const columns = table.child('a:tblGrid').all('a:gridCol');
      const width = columns.reduce((sum, column) => sum + column.number('w'), 0);
      if (roomy && own.x + width > this.deck.slideSize.width + 1) for (const column of columns) column.set('w', Math.round(column.number('w') * own.width / width));
      syncTableFrame(shape);
    });
    if (next === 'gone') return;
    const again = editor.selection.find(item => tableOf(item)) || shape;
    editor.select([again]);
    if (next) editor.selectCells(again, next);
    editor.editShapes(label, () => {}, { merge: null });
  }

  // ---- what the canvas asks for -------------------------------------------------------------------------------------------------------------------
  canvasAction(name, detail) {
    if (name === 'show') this.chooseSlides([detail], detail);
    if (name === 'newSlide') { this.newSlide(); const first = shapesIn(this.deck.tree(this.part)).find(shape => placeholderOf(shape)); if (first) { this.editor.select([first]); this.editor.text.begin(first, { where: 'end' }); this.editor.drawOverlay(); } }
    if (name === 'chartData') this.run('chartData');
    if (name === 'playMedia') this.run('playMedia');
    if (name === 'smartArt') this.run('smartArt');
    if (name === 'fillPlaceholder') { const { name: kind } = detail; if (kind === 'picture') this.run('insertPicture'); if (kind === 'chart') this.run('insertChart'); if (kind === 'diagram') this.run('insertDiagram'); if (kind === 'video') this.run('insertVideo'); if (kind === 'table') { const node = this.editor.overlay.querySelector('.holder-actions [data-action=table]') || this.shell.bar; this.ribbon.tablePicker(node); } }
  }
  canvasMenu(event) {
    const { editor } = this;
    const at = { x: event.clientX, y: event.clientY };
    const { single, selection, text } = editor;
    const kind = single ? editor.kindOf(single) : selection.length ? 'many' : null;
    const items = [this.menuItem('cut'), this.menuItem('copy'), this.menuItem('paste'), text.active ? this.menuItem('pastePlain') : null, '-'];
    if (!kind) items.push(this.menuItem('newSlide'), { label: 'Layout', icon: 'layout', items: () => this.layoutItems(layout => this.deck.applyLayout([this.part], layout)) }, this.menuItem('resetSlide'), '-', { label: 'New comment here', icon: 'comment-add', onClick: () => this.commentPane.start(editor.slidePoint(event)) }, { label: 'Format background', icon: 'background', onClick: () => { if (this.panel !== 'format') this.showPanel('format'); } }, { label: editor.gridStep ? 'Turn grid off' : 'Snap to a grid', icon: 'grid', onClick: () => this.run('grid') });
    if (kind === 'table') items.push(...['rowAbove', 'rowBelow', 'columnLeft', 'columnRight'].map(id => this.menuItem(id)), '-', this.menuItem('deleteRow'), this.menuItem('deleteColumn'), this.menuItem('mergeCells'), this.menuItem('splitCell'), '-');
    if (kind === 'picture') items.push(this.menuItem('editPicture'), this.menuItem('crop'), this.menuItem('changePicture'), { label: 'Save as picture', icon: 'download', onClick: () => this.savePicture() }, '-');
    if (kind === 'chart') items.push(this.menuItem('chartData'), '-');
    if (this.diagram && !text.active) items.push(this.menuItem('editDiagram'), '-');
    if (smartArtOf(single)) items.push(this.menuItem('smartArt'), '-');
    if (text.active) items.push(this.menuItem('link'), this.menuItem('listPanel'), '-');
    if (kind) items.push(this.menuItem('duplicate'), this.menuItem('delete'), '-', { label: 'Order', icon: 'forward', items: ['front', 'forward', 'backward', 'back'].map(id => this.menuItem(id)) }, selection.length > 1 ? this.menuItem('group') : null, selection.some(shape => shape.name === 'p:grpSp') ? this.menuItem('ungroup') : null, this.menuItem('lock'), text.active ? null : this.menuItem('link'), '-', this.menuItem('newComment'), this.menuItem('formatPanel'));
    menu(at, items.filter(Boolean));
  }
  // ---- the Photo editor (photo-editor.mjs) ---------------------------------------------------------------
  // The picture as it shows on the slide (its crop applied) goes in; the edited PNG comes
  // back and takes its place in ONE undo step. The frame keeps its width and place.
  async editPicture() {
    const { editor } = this;
    const shape = editor.single;
    if (!shape || editor.kindOf(shape) !== 'picture') return;
    if (editor.crop) editor.finishCrop();
    const id = shapeId(shape);
    const fill = editor.view.context.readPictureFill(shape.child('p:blipFill'), this.part);
    if (!fill || !fill.image) { toast('This picture cannot be edited here.', { tone: 'bad' }); return; }
    let image;
    try { image = new Image(); image.src = this.media.url(fill.image); await image.decode(); } catch (error) { toast('This picture could not be opened for editing.', { tone: 'bad' }); return; }
    const crop = fill.crop || { l: 0, t: 0, r: 0, b: 0 };
    const natural = { width: image.naturalWidth || 400, height: image.naturalHeight || 300 };
    const shown = { width: Math.max(1, Math.round(natural.width * (1 - crop.l - crop.r))), height: Math.max(1, Math.round(natural.height * (1 - crop.t - crop.b))) };
    const size = workingSize(shown.width, shown.height);
    const start = document.createElement('canvas');
    start.width = size.width; start.height = size.height;
    const ctx = start.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, -crop.l * natural.width * size.scale, -crop.t * natural.height * size.scale, natural.width * size.scale, natural.height * size.scale);
    const result = await this.photoEditor({ image: start, title: 'Photo editor', name: shapeName(shape) || 'Picture' });
    if (!result) return;
    const picture = await this.readPicture(new File([result.blob], 'Picture.png', { type: 'image/png' }));
    const target = shapesIn(this.deck.tree(this.part)).find(item => shapeId(item) === id) || allShapes(this.deck.tree(this.part)).find(item => shapeId(item) === id);
    if (!target) return;
    const own = this.editor.transformOf(target);
    this.editor.change('Edit picture', () => {
      commands.replacePicture(this.deck, this.part, target, picture);
      const before = shown.width / shown.height; const after = picture.width / picture.height;
      if (Math.abs(before - after) > 0.002) { const height = own.width / after; commands.writeTransform(target, { ...own, height, y: own.y + (own.height - height) / 2 }); }
    });
    toast('The edited picture is on the slide. Undo puts the old one back.');
  }
  // A blank canvas to paint on; the result goes onto the slide as a picture.
  async newPicture() {
    if (!this.part) return;
    let width = 1280; let height = 720; let background = '#ffffff';
    const sizes = [['1280x720', 'Wide 16:9 (1280 × 720)'], ['1024x768', 'Standard 4:3 (1024 × 768)'], ['1080x1080', 'Square (1080 × 1080)'], ['800x600', 'Small (800 × 600)'], ['1920x1080', 'Full HD (1920 × 1080)']];
    const answer = await dialog({ title: 'New picture', content: h('div', { className: 'pe-form' }, labelled('Size', choiceList(sizes, '1280x720', value => { [width, height] = value.split('x').map(Number); })), labelled('Background', choiceList([['#ffffff', 'White'], ['transparent', 'Clear'], ['#000000', 'Black']], background, value => { background = value; }))), actions: [{ label: 'Cancel', value: false }, { label: 'Start painting', value: true, primary: true }] }).done;
    if (!answer) return;
    const result = await this.photoEditor({ width, height, background, title: 'Photo editor: new picture', name: 'Picture' });
    if (!result) return;
    await this.insertPicture(new File([result.blob], 'Picture.png', { type: 'image/png' }));
  }
  async photoEditor(options) {
    this.photoEditing = true;
    closePopovers();
    try { return await openPhotoEditor(options); } finally { this.photoEditing = false; }
  }
  savePicture() { const fill = this.editor.view.context.readPictureFill(this.editor.single.child('p:blipFill'), this.part); if (fill.image) files.download(fill.image.bytes, `Picture.${fill.image.name.split('.').pop()}`, fill.image.contentType); }

  // ---- clipboard ------------------------------------------------------------------------------------------------------------------------------------------
  inField(node = document.activeElement) { return Boolean(node && (node.matches('input,textarea,select') || (node.isContentEditable && !(this.editor && this.editor.text.host === node)))); }
  onCopy(event) {
    if (this.photoEditing || !this.deck || this.shell.editor.hidden || this.inField() || this.showing || document.querySelector('.dialog-cover')) return false;
    if (this.editor.text.active) return false;
    if (this.listFocused || (!this.editor.selection.length && this.view === 'sorter')) {
      if (this.view === 'master') return false;
      this.heldSlides = { deck: this.deck, parts: this.slideSelection.slice(), stamp: crypto.randomUUID() };
      event.clipboardData.setData('application/x-polymath-slides-held', this.heldSlides.stamp);
      event.clipboardData.setData('text/plain', this.slideSelection.map(part => dialogs.slideTitle(this.deck, part)).join('\n'));
      event.preventDefault();
      return true;
    }
    if (!this.editor.selection.length) return false;
    copyShapes(this.editor, event.clipboardData);
    event.preventDefault();
    return true;
  }
  async onPaste(event) {
    if (this.photoEditing || !this.deck || this.shell.editor.hidden || event.defaultPrevented || this.inField() || this.showing || document.querySelector('.dialog-cover')) return;
    if (this.editor.text.active) return;
    event.preventDefault();
    const stamp = event.clipboardData.getData('application/x-polymath-slides-held');
    if (stamp && this.heldSlides && stamp === this.heldSlides.stamp) {
      const alive = this.heldSlides.parts.filter(part => this.heldSlides.deck.package.parts.get(part.name) === part);
      const at = this.slideIndex + 1;
      const made = this.heldSlides.deck === this.deck && alive.length ? this.deck.edit('Paste slides', () => { const copies = this.deck.duplicateSlides(alive); this.deck.moveSlides(copies, at); return copies; }) : files.importSlides(this.deck, this.heldSlides.deck, alive, at);
      if (made && made.length) this.chooseSlides(made, made[0]);
      return;
    }
    if (!this.part) return;
    await pasteOnto(this.editor, event.clipboardData, { addPicture: file => this.insertPicture(file) });
  }
  // A picture or shapes pasted while typing go onto the slide, not into the words.
  pasteIntoText(data) {
    const pictures = [...(data.files || [])].filter(file => file.type.startsWith('image/'));
    const shapes = data.getData('application/x-polymath-slides-shapes');
    if (!shapes && (!pictures.length || data.getData('text/plain').trim())) return false;
    this.editor.text.end();
    pasteOnto(this.editor, data, { addPicture: file => this.insertPicture(file) });
    return true;
  }
  async onDrop(event) {
    if (this.photoEditing) return;
    const list = [...event.dataTransfer.files];
    const items = [...event.dataTransfer.items || []].filter(item => item.kind === 'file');
    const deckFile = list.find(file => files.isSlidesName(file.name));
    if (deckFile) {
      const item = items[list.indexOf(deckFile)];
      const handle = item && item.getAsFileSystemHandle ? await item.getAsFileSystemHandle().catch(() => null) : null;
      await this.openFile(await files.readFile(deckFile, handle && handle.kind === 'file' ? handle : null));
      return;
    }
    if (!this.deck || this.shell.editor.hidden || !this.part) return;
    const point = this.shell.stage.contains(event.target) ? this.editor.slidePoint(event) : null;
    for (const file of list) { if (file.type.startsWith('image/') || /\.(svg|emf|wmf|heic)$/i.test(file.name)) await this.insertPicture(file, point); else if (file.type.startsWith('video/')) await this.insertFilm(file, 'video'); else if (file.type.startsWith('audio/')) await this.insertFilm(file, 'audio'); }
    if (!list.length) { const text = event.dataTransfer.getData('text/plain'); if (text) this.insertWords(text); }
  }

  // ---- keys --------------------------------------------------------------------------------------------------------------------------------------------------
  key(event) {
    if (this.showing || event.defaultPrevented || this.photoEditing) return;
    const command = isMac ? event.metaKey : event.ctrlKey;
    if (this.shell.editor.hidden) { if (command && event.key.toLowerCase() === 'o') { event.preventDefault(); this.run('open'); } return; }
    if (document.querySelector('.dialog-cover')) return;
    const field = this.inField();
    if (command || event.altKey) {
      const shifted = { '>': '.', '<': ',', '?': '/', '+': '=', '}': ']', '{': '[' };
      const code = /^Key([A-Z])$/.exec(event.code || '');
      const key = code ? code[1].toLowerCase() : shifted[event.key] || event.key.toLowerCase();
      const keys = [command ? 'mod' : '', event.altKey ? 'alt' : '', event.shiftKey ? 'shift' : '', key].filter(Boolean).join('+');
      const id = this.byShortcut.get(keys);
      if (id && !(field && !this.commands[id].anywhere) && !(this.listFocused && ['duplicate', 'selectAll'].includes(id))) {
        if (['cut', 'copy', 'paste'].includes(id)) return;       // the browser raises its own events for these
        event.preventDefault();
        this.run(id);
        return;
      }
      if (id && this.listFocused && id === 'duplicate') { event.preventDefault(); this.run('duplicateSlide'); return; }
    }
    if (field || (this.listFocused && !this.editor.text.active)) return;
    if (event.key === 'F5') { event.preventDefault(); this.run('present'); return; }
    if (hasPopover() && event.key === 'Escape') return;
    const used = this.editor.key(event);
    if (!used && (event.key === 'PageDown' || event.key === 'PageUp') && !this.editor.text.active) { event.preventDefault(); const next = this.deck.slides[this.slideIndex + (event.key === 'PageDown' ? 1 : -1)]; if (next) this.chooseSlides([next.part], next.part); }
  }
  run(id, ...rest) {
    const command = this.commands[id];
    if (!command || (command.enabled && !command.enabled())) return undefined;
    closePopovers();
    const result = command.run(...rest);
    if (result && result.catch) result.catch(error => { console.error(error); toast('That did not work.', { tone: 'bad' }); });
    return result;
  }
  menuItem(id) { const command = this.commands[id]; return { label: typeof command.label === 'function' ? command.label() : command.label, icon: command.icon, shortcut: command.shortcut, disabled: command.enabled ? !command.enabled() : false, checked: command.pressed ? command.pressed() || undefined : undefined, onClick: () => this.run(id) }; }
  fileMenu() {
    return [this.menuItem('new'), this.menuItem('open'), '-', this.menuItem('save'), this.menuItem('saveAs'), this.menuItem('password'), '-', this.menuItem('export'), this.menuItem('print'), '-', this.menuItem('reuse'), this.menuItem('size'), '-', { label: 'Correct as I type', checked: this.editor.corrects, onClick: () => { this.editor.corrects = !this.editor.corrects; setting('autocorrect', this.editor.corrects); } }, { label: 'Check spelling', checked: this.editor.spelling, onClick: () => { this.editor.spelling = !this.editor.spelling; setting('spelling', this.editor.spelling); } }, this.menuItem('shortcuts'), { label: 'About Polymath Slides', icon: 'info', onClick: () => this.about() }];
  }
  about() { dialog({ title: 'Polymath Slides', content: h('div', { className: 'dialog-text' }, h('p', null, `Version ${VERSION}. Made for Polymath Learning Centre.`), h('p', null, 'Your files stay on this computer. Nothing is uploaded.'), h('p', null, 'Icons by Phosphor (MIT). Fonts: Carlito, Caladea and TeX Gyre Adventor, used when Calibri, Cambria or Century Gothic are not installed. Their licences are kept with the app.')), actions: [{ label: 'Done', primary: true }] }); }
  // Type what you want to do.
  searchTools() {
    if (!this.deck || this.shell.editor.hidden) return;
    const list = h('div', { className: 'menu' });
    const all = Object.entries(this.commands).filter(([, command]) => !command.quiet).map(([id, command]) => ({ id, command, label: typeof command.label === 'function' ? command.label() : command.label }));
    const paint = words => {
      const wanted = words.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const found = all.filter(({ command, label }) => wanted.every(word => `${label} ${command.words || ''}`.toLowerCase().includes(word))).slice(0, 12);
      list.replaceChildren(...found.map(({ id, command, label }, index) => { const off = command.enabled && !command.enabled(); const node = h('button', { type: 'button', className: `menu-item${index === 0 ? ' is-first' : ''}`, disabled: off, onclick: () => this.run(id) }, h('i', { className: 'menu-icon', html: command.icon ? icon(command.icon, 18) : '' }), h('span', { className: 'menu-label' }, label), command.shortcut ? h('kbd', null, shortcutLabel(command.shortcut)) : null); return node; }), ...(found.length ? [] : [h('p', { className: 'hint' }, 'No tool by that name.')]));
    };
    const input = h('input', { type: 'search', placeholder: 'What would you like to do?', 'aria-label': 'Search tools', oninput: () => paint(input.value), onkeydown: event => { event.stopPropagation(); const rows = [...list.querySelectorAll('.menu-item:not(:disabled)')]; if (event.key === 'Enter' && rows[0]) { event.preventDefault(); rows[0].click(); } if (event.key === 'ArrowDown' && rows[0]) { event.preventDefault(); rows[0].focus(); } if (event.key === 'Escape') closePopovers(); } });
    list.addEventListener('keydown', event => { const rows = [...list.querySelectorAll('.menu-item:not(:disabled)')]; const at = rows.indexOf(document.activeElement); if (event.key === 'ArrowDown') { event.preventDefault(); (rows[at + 1] || rows[0]).focus(); } if (event.key === 'ArrowUp') { event.preventDefault(); if (at <= 0) input.focus(); else rows[at - 1].focus(); } });
    paint('');
    popover(this.shell.search, h('div', { className: 'tool-search' }, input, list), { align: 'end', label: 'Search tools' });
    input.focus();
  }

  // ---- every command ----------------------------------------------------------------------------------------------------------------------------------------------
  makeCommands() {
    const app = this;
    const editor = () => app.editor;
    const has = () => editor() && editor().selection.length > 0;
    const words = () => Boolean(editor() && editor().view && editor().textTargets().length);
    const look = () => app.ribbon.look;
    const isKind = kind => () => Boolean(editor() && editor().single && editor().kindOf(editor().single) === kind);
    const inTable = isKind('table');
    const slide = () => app.part && app.deck.kindOf(app.part) === 'slide';
    const toggle = (what, label, glyph, shortcut, test, also) => ({ label, icon: glyph, shortcut, also, run: () => editor().toggleText(what), enabled: words, pressed: () => Boolean(look() && test(look().run)) });
    const order = (id, label, glyph, shortcut) => ({ label, icon: glyph, shortcut, run: () => editor().order(id), enabled: has });
    const align = (id, label, glyph) => ({ label, icon: glyph, run: () => editor().align(id), enabled: has, words: 'line up objects' });
    const paragraph = (id, label, glyph, shortcut) => ({ label, icon: glyph, shortcut, run: () => editor().setAlign(id), enabled: words, pressed: () => Boolean(look() && (look().paragraph.align === id)) });
    const clip = name => () => { if (!document.execCommand(name)) toast(`Press ${shortcutLabel(`mod+${{ copy: 'c', cut: 'x', paste: 'v' }[name]}`)}.`); };
    const lined = (id, label, glyph, action) => ({ label, icon: glyph, enabled: inTable, run: () => app.tableEdit(label, action), words: 'table' });
    return {
      new: { label: 'New presentation', icon: 'file', run: () => app.goHome(), words: 'create blank' },
      open: { label: 'Open…', icon: 'folder', shortcut: 'mod+o', anywhere: true, run: async () => { let file; try { file = await files.pickFile(); } catch (error) { toast('That file could not be read.'); return; } if (file) await app.openFile(file); } },
      save: { label: 'Save', icon: 'save', shortcut: 'mod+s', anywhere: true, run: () => app.save() },
      saveAs: { label: 'Save as…', icon: 'download', shortcut: 'mod+shift+s', anywhere: true, run: () => app.saveAs(), words: 'copy download' }, password: { label: () => (app.file && app.file.lock ? 'Change the password…' : 'Lock with a password…'), icon: 'lock', run: () => app.setPassword(), words: 'protect encrypt secret' },
      export: { label: 'Export as PDF or pictures…', icon: 'share', shortcut: 'mod+shift+e', run: () => app.exportAs(), words: 'png jpeg image' },
      print: { label: 'Print…', icon: 'print', shortcut: 'mod+p', anywhere: true, run: () => app.printOut(), words: 'handout pdf notes outline' },
      undo: { label: 'Undo', icon: 'undo', shortcut: 'mod+z', run: () => app.deck.undo(), enabled: () => app.deck.canUndo },
      redo: { label: 'Redo', icon: 'redo', shortcut: 'mod+shift+z', also: ['mod+y'], run: () => app.deck.redo(), enabled: () => app.deck.canRedo },
      cut: { label: 'Cut', icon: 'cut', shortcut: 'mod+x', run: clip('cut') }, copy: { label: 'Copy', icon: 'copy', shortcut: 'mod+c', run: clip('copy') },
      paste: { label: 'Paste', icon: 'paste', shortcut: 'mod+v', run: () => app.pasteFromSystem() },
      pastePlain: { label: 'Paste words only', icon: 'paste', shortcut: 'mod+shift+v', run: () => app.pasteFromSystem(true), words: 'plain text without formatting' },
      duplicate: { label: 'Duplicate', icon: 'duplicate', shortcut: 'mod+d', run: () => (has() ? editor().duplicate() : app.run('duplicateSlide')) },
      delete: { label: 'Delete', icon: 'trash', run: () => editor().remove(), enabled: has },
      selectAll: { label: 'Select all', icon: 'selection', shortcut: 'mod+a', run: () => editor().selectAll() },
      painter: { label: 'Copy look', icon: 'brush', run: () => app.startPainter(), enabled: has, pressed: () => Boolean(app.painting), words: 'format painter' },
      copyLook: { label: 'Copy the look', shortcut: 'mod+alt+c', quiet: true, run: () => { if (editor().single) { app.heldLook = commands.copyLook(editor().single); toast('Look copied.'); } } },
      pasteLook: { label: 'Paste the look', shortcut: 'mod+alt+v', quiet: true, run: () => { if (app.heldLook && has()) editor().editShapes('Paste look', shape => commands.pasteLook(app.part, shape, app.heldLook)); } },
      find: { label: 'Find', icon: 'search', shortcut: 'mod+f', anywhere: true, run: () => app.find.open(false) }, replace: { label: 'Replace', icon: 'replace', shortcut: 'mod+alt+f', run: () => app.find.open(true) },
      tools: { label: 'Search every tool', shortcut: 'mod+/', quiet: true, anywhere: true, run: () => app.searchTools() }, shortcuts: { label: 'Keyboard shortcuts', icon: 'help', run: () => dialogs.showShortcuts() },
      // slides
      newSlide: { label: 'New slide', icon: 'new-slide', shortcut: 'mod+shift+n', run: layout => app.newSlide(layout || null), enabled: () => app.view !== 'master' },
      duplicateSlide: { label: 'Duplicate slide', icon: 'duplicate', shortcut: 'mod+shift+d', run: () => { const made = app.deck.duplicateSlides(app.slideSelection); app.chooseSlides(made, made[0]); }, enabled: slide },
      deleteSlide: { label: 'Delete slide', icon: 'trash', run: () => { if (app.view === 'master') { app.run('deleteLayout'); return; } app.lastIndex = Math.max(0, app.deck.slides.findIndex(item => app.slideSelection.includes(item.part))); app.deck.deleteSlides(app.slideSelection); }, enabled: () => Boolean(app.part) },
      hideSlide: { label: () => (slide() && app.deck.isHiddenSlide(app.part) ? 'Show slide' : 'Hide slide'), icon: 'hide', run: () => app.deck.setHidden(app.slideSelection, !app.deck.isHiddenSlide(app.part)), enabled: slide, pressed: () => Boolean(slide() && app.deck.isHiddenSlide(app.part)) },
      resetSlide: { label: 'Reset slide', icon: 'reset', run: () => app.resetSlide(), enabled: slide },
      addSection: { label: 'Add section here', icon: 'section', run: async () => { const name = h('input', { type: 'text', value: 'New section', 'aria-label': 'Section name' }); if (await dialog({ title: 'Add section', content: name, actions: [{ label: 'Cancel', value: false }, { label: 'Add', primary: true, value: true }] }).done) app.deck.addSection(name.value.trim() || 'Section', app.slideIndex); }, enabled: slide },
      slideUp: { label: 'Move slide up', shortcut: 'mod+arrowup', quiet: true, run: () => { if (!editor().text.active) app.moveSlide(-1); }, enabled: slide }, slideDown: { label: 'Move slide down', shortcut: 'mod+arrowdown', quiet: true, run: () => { if (!editor().text.active) app.moveSlide(1); }, enabled: slide },
      reuse: { label: 'Slides from another file…', icon: 'cards', run: () => app.reuseSlides(), words: 'reuse import merge' }, size: { label: 'Slide size…', icon: 'slide-size', run: async () => { const answer = await dialogs.askSize(app.deck); if (answer) { app.deck.edit('Slide size', () => commands.resizeSlides(app.deck, answer.width, answer.height, answer.mode)); app.list.items.clear(); app.list.rebuild(); app.editor.fitting = true; app.editor.refresh(); } }, words: '4:3 16:9 widescreen' },
      // words
      bold: toggle('bold', 'Bold', 'bold', 'mod+b', run => run.bold), italic: toggle('italic', 'Italic', 'italic', 'mod+i', run => run.italic), underline: toggle('underline', 'Underline', 'underline', 'mod+u', run => run.underline !== 'none'), strike: toggle('strike', 'Strikethrough', 'strike', null, run => run.strike !== 'noStrike'),
      super: toggle('super', 'Superscript', 'super', 'mod+shift+=', run => run.baseline > 0), sub: toggle('sub', 'Subscript', 'sub', 'mod+=', run => run.baseline < 0),
      larger: { label: 'Larger', icon: 'font-up', shortcut: 'mod+shift+.', run: () => editor().stepFontSize(1), enabled: words, words: 'font size bigger' }, smaller: { label: 'Smaller', icon: 'font-down', shortcut: 'mod+shift+,', run: () => editor().stepFontSize(-1), enabled: words, words: 'font size' },
      clearFormat: { label: 'Clear formatting', icon: 'clear-format', shortcut: 'mod+shift+ ', run: () => editor().formatText('Clear formatting', clearRunFormatting), enabled: words },
      left: paragraph('l', 'Align left', 'align-left', 'mod+l'), centre: paragraph('ctr', 'Centre', 'align-centre', 'mod+e'), right: paragraph('r', 'Align right', 'align-right', 'mod+r'), justify: paragraph('just', 'Justify', 'justify', 'mod+j'),
      bullets: { label: 'Bullets', icon: 'bullets', run: () => editor().toggleList({ character: '•', font: 'Arial' }), enabled: words, pressed: () => Boolean(look() && look().paragraph.bullet.kind === 'char') }, numbers: { label: 'Numbering', icon: 'numbers', run: () => editor().toggleList({ scheme: 'arabicPeriod', font: '+mj-lt' }), enabled: words, pressed: () => Boolean(look() && look().paragraph.bullet.kind === 'number') },
      listPanel: { label: 'Bullets and numbering…', icon: 'bullets', run: () => app.showPanel('lists'), pressed: () => app.panel === 'lists', words: 'list spacing gap space after bullet indent symbol start number size colour' },
      indent: { label: 'Indent more', icon: 'indent', shortcut: 'mod+]', run: () => editor().changeLevel(1), enabled: words }, outdent: { label: 'Indent less', icon: 'outdent', shortcut: 'mod+[', run: () => editor().changeLevel(-1), enabled: words },
      ...Object.fromEntries([['sentence', 'Sentence case'], ['lower', 'lowercase'], ['upper', 'UPPERCASE'], ['title', 'Capitalise Each Word'], ['toggle', 'tOGGLE cASE']].map(([mode, label]) => [`case-${mode}`, { label, icon: 'case', enabled: words, words: 'change case capitals', run: () => app.changeCase(mode) }])),
      // objects
      front: order('front', 'Bring to front', 'front', 'mod+shift+f'), back: order('back', 'Send to back', 'back', 'mod+shift+b'), forward: order('forward', 'Bring forward', 'forward', 'mod+alt+shift+f'), backward: order('backward', 'Send backward', 'backward', 'mod+alt+shift+b'),
      group: { label: 'Group', icon: 'group', shortcut: 'mod+g', also: ['mod+alt+g'], run: () => editor().group(), enabled: () => editor().selection.length > 1 }, ungroup: { label: 'Ungroup', icon: 'ungroup', shortcut: 'mod+shift+g', also: ['mod+alt+shift+g'], run: () => editor().ungroup(), enabled: () => editor().selection.some(shape => shape.name === 'p:grpSp') },
      lock: { label: () => (has() && editor().isLocked(editor().selection[0]) ? 'Unlock' : 'Lock in place'), icon: 'lock', run: () => editor().lock(!editor().isLocked(editor().selection[0])), enabled: has },
      objectsLeft: align('left', 'Align left edges', 'objects-left'), objectsCentre: align('centre', 'Align centres', 'objects-centre'), objectsRight: align('right', 'Align right edges', 'objects-right'), objectsTop: align('top', 'Align tops', 'objects-top'), objectsMiddle: align('middle', 'Align middles', 'objects-middle'), objectsBottom: align('bottom', 'Align bottoms', 'objects-bottom'),
      spreadAcross: { label: 'Space out across', icon: 'spread-across', run: () => editor().distribute('across'), enabled: () => editor().selection.length > 1, words: 'distribute horizontally' }, spreadDown: { label: 'Space out down', icon: 'spread-down', run: () => editor().distribute('down'), enabled: () => editor().selection.length > 1, words: 'distribute vertically' },
      turnRight: { label: 'Turn right 90°', icon: 'rotate-right', run: () => editor().rotateBy(90), enabled: has }, turnLeft: { label: 'Turn left 90°', icon: 'rotate-left', run: () => editor().rotateBy(-90), enabled: has }, flipAcross: { label: 'Flip left to right', icon: 'flip-across', run: () => editor().flip('across'), enabled: has }, flipDown: { label: 'Flip top to bottom', icon: 'flip-down', run: () => editor().flip('down'), enabled: has },
      formatPanel: { label: 'Format…', icon: 'adjust', shortcut: 'mod+shift+1', run: () => app.showPanel('format'), pressed: () => app.panel === 'format', words: 'fill outline shadow size panel' }, objectsPanel: { label: 'Objects', icon: 'selection', run: () => app.showPanel('selection'), pressed: () => app.panel === 'selection', words: 'selection pane layers order' }, comments: { label: 'Comments', icon: 'comment', run: () => app.showPanel('comments'), pressed: () => app.panel === 'comments', words: 'review notes feedback remarks' }, newComment: { label: 'New comment', icon: 'comment-add', shortcut: 'mod+alt+m', run: () => app.commentPane.start(), enabled: slide, words: 'review remark feedback reply' }, motionPanel: { label: 'Animation order', icon: 'timeline', run: () => app.showPanel('animation'), pressed: () => app.panel === 'animation' },
      // insert
      textBox: { label: 'Text box', icon: 'text-box', run: () => editor().setTool({ kind: 'text' }), pressed: () => Boolean(editor() && editor().tool && editor().tool.kind === 'text') },
      insertPicture: { label: 'Picture', icon: 'picture', run: async () => { for (const file of await chooseFiles('image/*,.svg,.emf,.wmf,.heic', true)) await app.insertPicture(file); }, words: 'image photo' }, insertVideo: { label: 'Video', icon: 'video', run: async () => { const [file] = await chooseFiles('video/*'); if (file) await app.insertFilm(file, 'video'); }, words: 'film movie' }, insertAudio: { label: 'Audio', icon: 'audio', run: async () => { const [file] = await chooseFiles('audio/*'); if (file) await app.insertFilm(file, 'audio'); }, words: 'sound music' },
      insertChart: { label: 'Chart', icon: 'chart', run: () => app.insertChart(), words: 'graph pie bar column line' }, insertDiagram: { label: 'Diagram', icon: 'diagram', run: () => app.insertDiagram(), words: 'smartart steps process flow cycle timeline tree pyramid venn organisation numbered list columns' }, editDiagram: { label: 'Edit diagram…', icon: 'diagram', run: () => app.editDiagram(), enabled: () => Boolean(app.diagram), words: 'smartart' }, smartArt: { label: 'Change SmartArt…', icon: 'diagram', run: () => app.changeSmartArt(), enabled: () => Boolean(editor() && editor().view && smartArtOf(editor().single)), words: 'convert shapes diagram' }, insertIcons: { label: 'Icons', icon: 'icons', run: () => app.insertPictograms(), words: 'pictogram clip art' }, equation: { label: 'Equation', icon: 'equation', run: () => app.insertEquation(), words: 'maths formula fraction' }, link: { label: 'Link', icon: 'link', shortcut: 'mod+k', run: () => app.insertLink(), words: 'hyperlink url web', enabled: has },
      footers: { label: 'Header and footer', icon: 'header-footer', run: () => app.footers(), enabled: slide, words: 'page number date' }, slideNumber: { label: 'Slide number', icon: 'slide-number', run: () => app.insertField('slidenum') }, date: { label: 'Date', icon: 'date', run: () => app.insertField('datetime1') },
      crop: { label: 'Crop', icon: 'crop', run: () => (editor().crop ? editor().finishCrop() : editor().startCrop()), enabled: isKind('picture'), pressed: () => Boolean(editor() && editor().crop) }, editPicture: { label: 'Photo editor', icon: 'paint-brush', enabled: isKind('picture'), shortcut: 'mod+alt+shift+p', run: () => app.editPicture(), words: 'photoshop edit image paint brush layers marquee lasso magic wand fill bucket clone stamp history stamp retouch blur sharpen' }, newPicture: { label: 'Paint a picture', icon: 'paint-brush', enabled: slide, run: () => app.newPicture(), words: 'photoshop draw paint canvas new image blank' }, changePicture: { label: 'Change picture', icon: 'picture', enabled: isKind('picture'), run: async () => { const picture = await app.choosePicture(); if (!picture) return; const shape = editor().single; const own = editor().transformOf(shape); editor().change('Change picture', () => { commands.replacePicture(app.deck, app.part, shape, picture); const height = own.width * picture.height / picture.width; commands.writeTransform(shape, { ...own, height, y: own.y + (own.height - height) / 2 }); }); } },
      originalSize: { label: 'Original size', icon: 'size', enabled: isKind('picture'), run: () => { const shape = editor().single; const fill = editor().view.context.readPictureFill(shape.child('p:blipFill'), app.part); const size = fill.image ? app.media.size(fill.image) : null; if (!size) return; const crop = fill.crop || { l: 0, t: 0, r: 0, b: 0 }; editor().setTransform({ width: size.width * (1 - crop.l - crop.r) * EMU, height: size.height * (1 - crop.t - crop.b) * EMU }, { label: 'Original size' }); } },
      playMedia: { label: 'Play', icon: 'play', enabled: isKind('media'), run: () => app.playHere() },
      chartData: { label: 'Edit chart data', icon: 'table', enabled: isKind('chart'), run: () => dialogs.editChartData(app, app.chartPart) },
      // tables
      rowAbove: lined('rowAbove', 'Insert row above', 'row-above', (table, range) => { const count = range.whole ? 1 : range.bottom - range.top + 1; for (let n = 0; n < count; n += 1) insertRow(table, range.top, range.top); return { ...range, bottom: range.top + count - 1 }; }),
      rowBelow: lined('rowBelow', 'Insert row below', 'row-below', (table, range) => { const count = range.whole ? 1 : range.bottom - range.top + 1; for (let n = 0; n < count; n += 1) insertRow(table, range.bottom + 1, range.bottom); return { ...range, top: range.bottom + 1, bottom: range.bottom + count }; }),
      columnLeft: lined('columnLeft', 'Insert column left', 'column-left', (table, range) => { const count = range.whole ? 1 : range.right - range.left + 1; for (let n = 0; n < count; n += 1) insertColumn(table, range.left, range.left); return { ...range, right: range.left + count - 1 }; }),
      columnRight: lined('columnRight', 'Insert column right', 'column-right', (table, range) => { const count = range.whole ? 1 : range.right - range.left + 1; for (let n = 0; n < count; n += 1) insertColumn(table, range.right + 1, range.right); return { ...range, left: range.right + 1, right: range.right + count }; }),
      deleteRow: lined('deleteRow', 'Delete rows', 'delete-row', (table, range, shape) => { const rows = table.all('a:tr').length; const count = range.bottom - range.top + 1; if (range.whole || count >= rows) { commands.removeShapes(app.deck, app.part, [shape]); return 'gone'; } deleteRows(table, range.top, range.bottom); const row = Math.min(range.top, rows - count - 1); return { top: row, bottom: row, left: range.left, right: range.right }; }),
      deleteColumn: lined('deleteColumn', 'Delete columns', 'delete-column', (table, range, shape) => { const columns = table.child('a:tblGrid').all('a:gridCol').length; const count = range.right - range.left + 1; if (range.whole || count >= columns) { commands.removeShapes(app.deck, app.part, [shape]); return 'gone'; } deleteColumns(table, range.left, range.right); const column = Math.min(range.left, columns - count - 1); return { top: range.top, bottom: range.bottom, left: column, right: column }; }),
      mergeCells: { ...lined('mergeCells', 'Merge cells', 'merge', (table, range) => { mergeCells(table, range); return { ...range }; }), enabled: () => Boolean(inTable() && editor().cells && (editor().cells.top !== editor().cells.bottom || editor().cells.left !== editor().cells.right)) }, splitCell: lined('splitCell', 'Split merged cell', 'split', (table, range) => { const grid = new TableGrid(table); for (let row = range.top; row <= range.bottom; row += 1) for (let column = range.left; column <= range.right; column += 1) { const cell = grid.cell(row, column); if (cell && (cell.has('gridSpan') || cell.has('rowSpan'))) splitMerged(table, row, column); } return null; }),
      evenRows: lined('evenRows', 'Even rows', 'spread-down', (table, range) => { const rows = table.all('a:tr').slice(range.top, range.bottom + 1); const each = Math.round(rows.reduce((sum, row) => sum + row.number('h'), 0) / rows.length); for (const row of rows) row.set('h', each); return range.whole ? null : { ...range }; }), evenColumns: lined('evenColumns', 'Even columns', 'spread-across', (table, range) => { const list = table.child('a:tblGrid').all('a:gridCol').slice(range.left, range.right + 1); const each = Math.round(list.reduce((sum, column) => sum + column.number('w'), 0) / list.length); for (const column of list) column.set('w', each); return range.whole ? null : { ...range }; }),
      // showing
      present: { label: 'Present from the start', icon: 'play', shortcut: 'mod+shift+enter', run: () => app.present({ from: 0 }), words: 'slide show play' }, presentHere: { label: 'Present from this slide', icon: 'play-current', shortcut: 'mod+alt+enter', run: () => app.present({ from: Math.max(0, app.slideIndex) }) }, presenter: { label: 'Presenter view', icon: 'presenter', shortcut: 'mod+alt+p', run: () => app.present({ from: Math.max(0, app.slideIndex), presenter: true }), words: 'second screen notes timer' }, rehearse: { label: 'Rehearse with a timer', icon: 'stopwatch', run: () => app.present({ from: 0, rehearse: true }), words: 'timings practise' },
      previewTransition: { label: 'Preview', icon: 'play', run: () => app.previewTransition(), words: 'transition' }, playAnimations: { label: 'Preview animations', icon: 'play', run: () => app.animationPane.play() }, clearAnimations: { label: 'Remove animations', icon: 'trash', run: () => app.clearAnimations() },
      // views
      normal: { label: 'Normal view', icon: 'normal', run: () => app.setView('normal'), pressed: () => app.view === 'normal' }, sorterView: { label: 'Slide sorter', icon: 'sorter', run: () => app.setView('sorter'), pressed: () => app.view === 'sorter' }, master: { label: 'Slide master', icon: 'master', run: () => app.setView('master'), pressed: () => app.view === 'master', words: 'template layouts logo every slide' }, closeMaster: { label: 'Close master view', icon: 'check', run: () => app.setView('normal'), quiet: true },
      notes: { label: 'Notes', icon: 'notes', run: () => app.toggleNotes(), pressed: () => app.notesShown }, grid: { label: 'Snap to grid', icon: 'grid', run: () => { editor().gridStep = editor().gridStep ? 0 : 8; setting('grid', Boolean(editor().gridStep)); app.ribbon.refresh(); }, pressed: () => Boolean(editor() && editor().gridStep) },
      zoomIn: { label: 'Zoom in', icon: 'zoom-in', shortcut: 'mod+alt+=', run: () => (app.view === 'sorter' ? app.sorter.resize(1.25) : editor().setZoom(editor().zoom * 1.2)) }, zoomOut: { label: 'Zoom out', icon: 'zoom-out', shortcut: 'mod+alt+-', run: () => (app.view === 'sorter' ? app.sorter.resize(0.8) : editor().setZoom(editor().zoom / 1.2)) }, zoomFit: { label: 'Fit to window', icon: 'fit', shortcut: 'mod+alt+0', run: () => editor().setZoom('fit') }, zoomFull: { label: 'Zoom to 100%', icon: 'search', run: () => editor().setZoom(1) },
      // master view
      addLayout: { label: 'Add layout', icon: 'plus', enabled: () => app.view === 'master', run: () => app.addLayout() }, renameLayout: { label: 'Rename layout', icon: 'pen', enabled: () => app.view === 'master' && app.deck.kindOf(app.part) === 'layout', run: () => app.renameLayout() }, deleteLayout: { label: 'Delete layout', icon: 'trash', enabled: () => app.view === 'master', run: () => app.deleteLayout() },
    };
  }
  addColumns(table, index, copyFrom, count, shape) {
    // The table keeps its width: the other columns make room.
    const before = new TableGrid(table).widths.reduce((sum, width) => sum + width, 0);
    for (let n = 0; n < count; n += 1) insertColumn(table, index, copyFrom + (index <= copyFrom ? n : 0));
    const columns = table.child('a:tblGrid').all('a:gridCol');
    const now = columns.reduce((sum, column) => sum + column.number('w'), 0);
    for (const column of columns) column.set('w', Math.round(column.number('w') * before / now));
    void shape;
  }
  changeCase(mode) {
    const { editor } = this;
    if (editor.text.active) { const keep = editor.text.range; let { from, to } = editor.text.ordered; if (editor.text.collapsed) { from = { p: from.p, o: 0 }; to = { p: from.p, o: 1e9 }; } editor.text.apply('Change case', body => { changeCase(body, from, to, mode); return keep; }); return; }
    const targets = editor.textTargets();
    editor.editShapes('Change case', shape => { for (const target of targets) if (target.shape === shape) changeCase(target.body, startOfBody(), endOfBody(target.body), mode); }, { shapes: [...new Set(targets.map(target => target.shape))] });
  }
  // Copies the look of what is chosen onto the next thing clicked.
  startPainter() {
    const { editor } = this;
    if (this.painting) { this.stopPainter(); return; }
    const source = editor.single || editor.selection[0];
    const look = commands.copyLook(source);
    this.painting = event => {
      const shape = editor.view.shapeAt(event.target) ? editor.shapeFrom(event.target) : null;
      event.preventDefault();
      event.stopImmediatePropagation();
      this.stopPainter();
      if (shape && shape !== source) { editor.select([shape]); editor.editShapes('Copy look', item => commands.pasteLook(this.part, item, look)); }
    };
    editor.scroller.addEventListener('pointerdown', this.painting, true);
    editor.scroller.classList.add('is-painting');
    toast('Click the shape that should look the same.');
    this.ribbon.refresh();
  }
  stopPainter() { this.editor.scroller.removeEventListener('pointerdown', this.painting, true); this.editor.scroller.classList.remove('is-painting'); this.painting = null; this.ribbon.refresh(); }
  async pasteFromSystem(plain = false) {
    // A menu cannot raise a real paste event, so the clipboard is read directly.
    const { editor } = this;
    if (!navigator.clipboard || !navigator.clipboard.read) { toast(`Press ${shortcutLabel(plain ? 'mod+shift+v' : 'mod+v')} to paste.`); return; }
    try {
      if (plain) { const text = await navigator.clipboard.readText(); if (text) this.insertWords(text); return; }
      const data = new DataTransfer();
      for (const item of await navigator.clipboard.read()) for (const type of item.types) { const blob = await item.getType(type); if (type.startsWith('image/')) data.items.add(new File([blob], `Picture.${type.split('/')[1].split('+')[0]}`, { type })); else if (type.startsWith('text/')) data.setData(type, await blob.text()); }
      if (this.heldShapes && data.getData('text/plain') === this.heldShapes.words) { /* the richer copy is used below */ }
      if (editor.text.active) { const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: false, cancelable: true }); editor.text.host.dispatchEvent(event); return; }
      await pasteOnto(editor, data, { addPicture: file => this.insertPicture(file) });
    } catch (error) { toast(`Press ${shortcutLabel('mod+v')} to paste.`); }
  }
  // How long a film or a sound lasts, in milliseconds.
  filmLength(shape) {
    const media = mediaOf(shape, this.part);
    const source = media && (media.part ? this.media.url(media.part) : media.address);
    if (!source) return Promise.resolve(1000);
    const player = document.createElement(media.kind === 'audio' ? 'audio' : 'video');
    return new Promise(resolve => { const end = () => resolve(Number.isFinite(player.duration) && player.duration > 0 ? Math.round(player.duration * 1000) : 1000); Object.assign(player, { preload: 'metadata', onloadedmetadata: end, onerror: end, src: source }); setTimeout(end, 3000); });
  }
  async toggleFilmStart() {
    const { editor, part } = this;
    const shape = editor.single;
    const length = await this.filmLength(shape);
    if (this.part !== part || !shape.parent) return;
    const id = shapeId(shape);
    editor.change('Playback', () => setStartsAlone(part, id, !startsAlone(part.root, id), length));
  }
  playHere() {
    const { editor } = this;
    const shape = editor.single;
    const node = editor.view.elementOf(shape);
    const old = node.querySelector('video,audio');
    if (old) { if (old.paused) old.play(); else old.pause(); return; }
    const media = mediaOf(shape, this.part);
    const source = media && media.part ? this.media.url(media.part) : media && media.address;
    if (!source) { toast('This file is not inside the presentation.'); return; }
    const player = document.createElement(media.kind === 'audio' ? 'audio' : 'video');
    player.src = source;
    player.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    player.addEventListener('ended', () => player.remove());
    node.append(player);
    player.play().catch(() => toast('This browser cannot play that kind of file. It is still kept in the presentation.'));
  }

  // ---- the master ------------------------------------------------------------------------------------------------------------------------------------------------------
  addLayout() {
    const { deck } = this;
    const master = deck.masterOf(this.part);
    const layout = deck.edit('Add layout', () => {
      const source = layoutByType(deck, 'titleOnly', master);
      const copy = deck.clonePart(source);
      copy.root.child('p:cSld').set('name', 'New layout');
      copy.root.set('type', null);
      copy.root.set('userDrawn', '1');
      let nextId = 2147483648;
      for (const node of deck.presentation.child('p:sldMasterIdLst').all('p:sldMasterId')) nextId = Math.max(nextId, node.number('id') + 1);
      for (const other of deck.masters) for (const node of other.root.descendants('p:sldLayoutId')) nextId = Math.max(nextId, node.number('id') + 1);
      master.root.child('p:sldLayoutIdLst').append(element('p:sldLayoutId', { id: nextId, 'r:id': master.relate(copy, REL.slideLayout) }));
      master.touch();
      return copy;
    });
    this.list.rebuild();
    this.chooseSlides([layout], layout);
  }
  async renameLayout() { const { deck, part } = this; const name = h('input', { type: 'text', value: deck.layoutName(part), 'aria-label': 'Layout name' }); if (await dialog({ title: 'Rename layout', content: name, actions: [{ label: 'Cancel', value: false }, { label: 'Rename', primary: true, value: true }] }).done && name.value.trim()) { deck.edit('Rename layout', () => { part.root.child('p:cSld').set('name', name.value.trim()); part.touch(); }); this.list.rebuild(); } }
  deleteLayout() {
    const { deck, part } = this;
    if (deck.kindOf(part) === 'master') { if (!deck.edit('Delete design', () => removeMaster(deck, part))) toast('Slides still use this design, or it is the only one.'); this.list.rebuild(); return; }
    if (deck.slidesUsing(part).length) { toast('Slides still use this layout.'); return; }
    const master = deck.masterOf(part);
    if (deck.layoutsOf(master).length < 2) { toast('A design needs at least one layout.'); return; }
    deck.edit('Delete layout', () => { for (const node of [...master.root.child('p:sldLayoutIdLst').all('p:sldLayoutId')]) if (master.related(node.get('r:id')) === part) { master.unrelate(node.get('r:id')); node.detach(); } deck.package.removePart(part); master.touch(); });
    this.chooseSlides([master], master);
    this.list.rebuild();
  }
  insertPlaceholder(type) {
    const { deck, part, editor } = this;
    const { width, height } = deck.slideSize;
    const made = editor.change('Insert placeholder', () => {
      const id = deck.nextShapeId(part);
      let idx = 13;
      for (const shape of shapesIn(deck.tree(part))) { const node = placeholderOf(shape); if (node) idx = Math.max(idx, node.number('idx', 0) + 1); }
      const names = { body: 'Text Placeholder', obj: 'Content Placeholder', pic: 'Picture Placeholder', chart: 'Chart Placeholder', tbl: 'Table Placeholder', media: 'Media Placeholder', title: 'Title' };
      const shape = fragment(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${names[type]} ${id - 1}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${type === 'obj' ? '' : ` type="${type}"`} sz="quarter" idx="${idx}"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${Math.round(width * 0.3)}" y="${Math.round(height * 0.35)}"/><a:ext cx="${Math.round(width * 0.4)}" cy="${Math.round(height * 0.35)}"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${['body', 'obj'].includes(type) ? '<a:p><a:pPr lvl="0"/><a:r><a:rPr lang="en-GB"/><a:t>Click to edit Master text styles</a:t></a:r></a:p>' : '<a:p><a:endParaRPr lang="en-GB"/></a:p>'}</p:txBody></p:sp>`);
      return commands.addToSlide(deck, part, shape);
    });
    editor.select([made]);
  }
  // ---- design -----------------------------------------------------------------------------------------------------------------------------------------------------------------
  useDesign(design) { const keep = this.slideIndex; applyDesign(this.deck, design); this.list.items.clear(); this.list.rebuild(); const slide = this.deck.slides[Math.max(0, keep)]; if (slide) { this.part = null; this.chooseSlides([slide.part], slide.part); } }
  useColours(name, colours) { const { deck } = this; deck.edit('Theme colours', () => { for (const master of deck.masters) setThemeColors(deck, master, name, colours); }); }
  useFonts(name, fonts) { const { deck } = this; deck.edit('Theme fonts', () => { for (const master of deck.masters) setThemeFonts(deck, master, name, fonts); }); }
}
async function canvasBytes(canvas, type) { const blob = await new Promise(resolve => { canvas.toBlob(resolve, type, 0.9); }); return new Uint8Array(await blob.arrayBuffer()); }
export { STARTERS, DESIGNS, designById, addDesign, Deck, files, setCellBorders, setCellFill, registerTableStyle, allShapes, EFFECT_LIBRARY, inkPath, readTransform, round, setBodyText };
