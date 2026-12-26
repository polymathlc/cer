// Polymath Slides: the Photo editor. Photoshop-style picture editing inside the app.
//
//   openPhotoEditor({ image, width, height, background }) → Promise<{ blob, width, height } | null>
//
// It opens over the whole window and gives back a PNG (or null when the person
// cancels). The slide is changed by the caller, through deck.edit, so a picture
// edit is one undo step on the slide.
//
// Inside: layers (blend modes, opacity, hide, order, merge), a History panel where
// every change is a state (click one to go back; the stamp beside it is what the
// History stamp paints back), selections (rectangle, ellipse, lasso, polygon, magic
// wand; add, take away, intersect, feather, invert), painting (brush, pencil,
// eraser, fill, gradient, clone stamp, history stamp, blur, sharpen, smudge, dodge,
// burn), text, shapes, crop, image and canvas size, turns, flips, adjustments
// and filters.
//
// The person's own choices are kept on this computer (`setting('photo-editor')`):
// icons they hide, what is on the shortcut bar (any tool or action, in their
// order) and their own keyboard shortcuts; "Suggest" finds a free one. Every icon
// shows a helper when hovered: its name, its shortcut and what it does.
// The rules (tools, shortcuts, flood fill, pixel changes) are in photo-core.mjs.

import { h, button, menu, dialog, toast, setting, isMac, closePopovers, hasPopover, chooseFiles, slider, checkbox, select, segmented, numberField, field, confirmDialog } from './ui.mjs';
import { icon, hasIcon } from './icons.mjs';
import * as core from './photo-core.mjs';

const PREFS = 'photo-editor';
const OPTIONS = 'photo-editor-options';
const HISTORY_LIMIT = 40;
const BLENDS = [['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['color-dodge', 'Colour dodge'], ['color-burn', 'Colour burn'], ['hard-light', 'Hard light'], ['soft-light', 'Soft light'], ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Colour'], ['luminosity', 'Luminosity']];
const FONTS = [['Arial, Helvetica, sans-serif', 'Arial'], ['Carlito, Calibri, sans-serif', 'Calibri'], ['Caladea, Cambria, Georgia, serif', 'Cambria'], ['Georgia, serif', 'Georgia'], ['"Times New Roman", Times, serif', 'Times'], ['"Trebuchet MS", sans-serif', 'Trebuchet'], ['Verdana, sans-serif', 'Verdana'], ['"Comic Sans MS", "Comic Sans", cursive', 'Comic Sans'], ['"Courier New", monospace', 'Courier'], ['Impact, sans-serif', 'Impact']];
const PAINTING = new Set(['brush', 'pencil', 'eraser', 'clone', 'history', 'blur', 'sharpen', 'smudge', 'dodge', 'burn']);
const SELECTING = new Set(['marquee', 'ellipse-marquee', 'lasso', 'polygon-lasso', 'wand']);
const SWATCHES = ['#000000', '#ffffff', '#7f7f7f', '#c00000', '#ff0000', '#ffc000', '#ffff00', '#92d050', '#00b050', '#00b0f0', '#0070c0', '#002060', '#7030a0', '#b8401f'];
const DEFAULT_OPTIONS = { size: 24, hardness: 80, opacity: 100, strength: 50, exposure: 40, tolerance: 32, contiguous: true, allLayers: false, feather: 0, mode: 'new', gradient: 'linear', gradientTo: 'background', fillShape: true, strokeShape: false, strokeWidth: 4, font: FONTS[0][0], fontSize: 48, bold: false, italic: false, aligned: true, cloneAll: false, grid: true, fg: '#000000', bg: '#ffffff', tool: 'brush' };

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const canvasOf = (width, height) => { const node = document.createElement('canvas'); node.width = Math.max(1, Math.round(width)); node.height = Math.max(1, Math.round(height)); return node; };
const context = node => node.getContext('2d', { willReadFrequently: false });
const copyOf = (source, width = source.width, height = source.height) => { const node = canvasOf(width, height); context(node).drawImage(source, 0, 0); return node; };
const pixelsOf = node => context(node).getImageData(0, 0, node.width, node.height);
const clampBox = (box, width, height) => { const x = Math.max(0, Math.floor(box.x)); const y = Math.max(0, Math.floor(box.y)); const right = Math.min(width, Math.ceil(box.x + box.width)); const bottom = Math.min(height, Math.ceil(box.y + box.height)); return right <= x || bottom <= y ? null : { x, y, width: right - x, height: bottom - y }; };
const unite = (a, b) => (!a ? b : !b ? a : { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.max(a.x + a.width, b.x + b.width) - Math.min(a.x, b.x), height: Math.max(a.y + a.height, b.y + b.height) - Math.min(a.y, b.y) });
const hasCanvasFilter = (() => { try { return typeof CanvasRenderingContext2D !== 'undefined' && 'filter' in CanvasRenderingContext2D.prototype; } catch (error) { return false; } })();
// A mask (0 to 255 per pixel) as a canvas: white where chosen, clear elsewhere.
function maskCanvas(mask, width, height) {
  const node = canvasOf(width, height);
  const image = new ImageData(width, height);
  for (let index = 0; index < mask.length; index += 1) { const at = index * 4; image.data[at] = 255; image.data[at + 1] = 255; image.data[at + 2] = 255; image.data[at + 3] = mask[index]; }
  context(node).putImageData(image, 0, 0);
  return node;
}
function alphaOf(node) {
  const { data } = pixelsOf(node);
  const mask = new Uint8Array(node.width * node.height);
  for (let index = 0; index < mask.length; index += 1) mask[index] = data[index * 4 + 3];
  return mask;
}
const download = (blob, name) => { const link = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 4000); };
const blobOf = (node, type = 'image/png', quality = 0.92) => new Promise(resolve => { node.toBlob(resolve, type, quality); });
async function imageFromFile(file) {
  const address = URL.createObjectURL(file);
  try { const image = new Image(); image.src = address; await image.decode(); return image; } finally { setTimeout(() => URL.revokeObjectURL(address), 1000); }
}
const firstSentence = text => (/^[^.!?]*[.!?]/.exec(text) || [text])[0];

// ---------------------------------------------------------------------------
// The window
// ---------------------------------------------------------------------------
export function openPhotoEditor(options = {}) {
  return new Promise(resolve => { const editor = new PhotoEditor(options, resolve); editor.open(); });
}

export class PhotoEditor {
  constructor({ image = null, width = 0, height = 0, background = 'transparent', title = 'Photo editor', name = 'Picture' }, resolve) {
    this.resolve = resolve;
    this.title = title;
    this.name = name;
    this.prefs = core.readPrefs(setting(PREFS));
    this.opts = { ...DEFAULT_OPTIONS, ...(setting(OPTIONS) || {}) };
    if (!core.ITEM[this.opts.tool] || core.ITEM[this.opts.tool].kind !== 'tool') this.opts.tool = 'brush';
    this.layers = [];
    this.nextId = 1;
    this.active = 0;
    this.selection = null;          // a canvas, never changed once set (history shares it)
    this.lastSelection = null;
    this.edges = null;              // the dashed line round the selection, as a Path2D
    this.states = [];
    this.at = -1;
    this.snapshots = [];
    this.source = null;             // the state the History stamp paints back
    this.view = { zoom: 1, x: 0, y: 0 };
    this.phase = 0;
    this.pointer = null;
    this.gesture = null;
    this.cropBox = null;
    this.polygon = null;
    this.cloneFrom = null;
    this.cloneOffset = null;
    this.clipboard = null;
    this.spaceHand = false;
    this.frame = 0;
    this.flatDirty = true;
    const sourceWidth = image ? (image.naturalWidth || image.videoWidth || image.width) : width;
    const sourceHeight = image ? (image.naturalHeight || image.videoHeight || image.height) : height;
    const size = core.workingSize(sourceWidth || 800, sourceHeight || 600);
    this.shrunk = size.scale < 1;
    this.width = size.width;
    this.height = size.height;
    const first = this.makeLayer(image ? 'Picture' : 'Background');
    if (!image && background && background !== 'transparent') { const ctx = context(first.canvas); ctx.fillStyle = background; ctx.fillRect(0, 0, this.width, this.height); }
    if (image) { const ctx = context(first.canvas); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(image, 0, 0, this.width, this.height); }
    this.layers.push(first);
    this.flat = canvasOf(this.width, this.height);
    this.scratch = canvasOf(this.width, this.height);
  }

  // ---- building the screen ---------------------------------------------------------
  open() {
    const ui = {};
    this.ui = ui;
    ui.tip = h('div', { className: 'pe-tip', role: 'tooltip', hidden: true });
    ui.bar = h('div', { className: 'pe-shortcuts', role: 'toolbar', 'aria-label': 'Shortcut bar' });
    ui.options = h('div', { className: 'pe-options', role: 'toolbar', 'aria-label': 'Tool options' });
    ui.tools = h('div', { className: 'pe-tools', role: 'toolbar', 'aria-label': 'Tools', 'aria-orientation': 'vertical' });
    ui.screen = h('canvas', { className: 'pe-screen', 'aria-label': 'Picture', tabIndex: 0 });
    ui.stage = h('div', { className: 'pe-stage' }, ui.screen);
    ui.colours = h('section', { className: 'pe-panel pe-colours', 'aria-label': 'Colours' });
    ui.layers = h('section', { className: 'pe-panel pe-layers', 'aria-label': 'Layers' });
    ui.history = h('section', { className: 'pe-panel pe-history', 'aria-label': 'History' });
    ui.side = h('aside', { className: 'pe-side' }, ui.colours, ui.layers, ui.history);
    ui.zoom = h('span', { className: 'pe-zoom' });
    ui.size = h('span', { className: 'pe-size' });
    ui.where = h('span', { className: 'pe-where' });
    ui.hint = h('span', { className: 'pe-hint' });
    ui.foot = h('footer', { className: 'pe-foot' }, ui.zoom, ui.size, ui.where, ui.hint);
    ui.menus = h('nav', { className: 'pe-menus', 'aria-label': 'Photo editor menus' });
    ui.apply = button({ label: 'Save to slide', icon: 'check', className: 'primary', onClick: () => this.apply() });
    this.helper(ui.apply, 'apply');
    ui.cancel = button({ label: 'Cancel', className: 'plain', onClick: () => this.cancel() });
    this.helper(ui.cancel, { name: 'Cancel', help: 'Close the Photo editor and leave the picture on the slide as it was.', combo: 'escape' });
    ui.customise = button({ icon: 'keyboard', label: 'Customise', className: 'quiet', onClick: () => this.customise() });
    this.helper(ui.customise, 'customise');
    ui.head = h('header', { className: 'pe-head' }, h('div', { className: 'pe-title' }, h('span', { html: icon('paint-brush', 20) }), h('strong', null, this.title)), ui.menus, h('span', { className: 'pe-spacer' }), ui.customise, ui.cancel, ui.apply);
    ui.root = h('div', { className: 'photo-editor', role: 'dialog', 'aria-modal': 'true', 'aria-label': this.title }, ui.head, ui.bar, ui.options, h('div', { className: 'pe-body' }, ui.tools, ui.stage, ui.side), ui.foot);
    document.body.append(ui.root, ui.tip);
    this.listeners = [
      [window, 'keydown', event => this.keyDown(event), true], [window, 'keyup', event => this.keyUp(event), true],
      [window, 'copy', event => this.clipboardEvent(event, 'copy'), true], [window, 'cut', event => this.clipboardEvent(event, 'cut'), true], [window, 'paste', event => this.clipboardEvent(event, 'paste'), true],
      [window, 'resize', () => this.queue(), false],
    ];
    for (const [target, name, handler, capture] of this.listeners) target.addEventListener(name, handler, capture);
    ui.root.addEventListener('dragover', event => { event.preventDefault(); event.stopPropagation(); if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'; });
    ui.root.addEventListener('drop', event => this.drop(event));
    ui.root.addEventListener('pointerdown', () => { this.byKeyboard = false; this.hideTip(); }, true);
    ui.root.addEventListener('keydown', event => { if (event.key === 'Tab') this.byKeyboard = true; }, true);
    window.polymathPhotoEditor = this;
    const { screen } = ui;
    screen.addEventListener('pointerdown', event => this.pointerDown(event));
    screen.addEventListener('pointermove', event => this.pointerMove(event));
    screen.addEventListener('pointerup', event => this.pointerUp(event));
    screen.addEventListener('pointercancel', event => this.pointerUp(event));
    screen.addEventListener('pointerleave', () => { this.pointer = null; ui.where.textContent = ''; this.queue(); });
    screen.addEventListener('dblclick', event => this.doubleClick(event));
    screen.addEventListener('wheel', event => this.wheel(event), { passive: false });
    screen.addEventListener('contextmenu', event => this.screenMenu(event));
    this.resizeWatch = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.queue()) : null;
    if (this.resizeWatch) this.resizeWatch.observe(ui.stage);
    this.ants = setInterval(() => { if (this.edges || this.polygon) { this.phase = (this.phase + 1) % 8; this.queue(); } }, 140);
    this.buildMenus();
    this.renderTools();
    this.renderBar();
    this.renderColours();
    this.pushState('Open', 'picture');
    this.source = this.states[0];
    this.setTool(this.opts.tool);
    requestAnimationFrame(() => { this.fit(4); screen.focus({ preventScroll: true }); });
    if (this.shrunk) toast(`This picture is very large, so it is edited at ${this.width} × ${this.height} pixels.`);
  }
  close(result) {
    if (!this.ui) return;
    clearInterval(this.ants);
    if (this.resizeWatch) this.resizeWatch.disconnect();
    for (const [target, name, handler, capture] of this.listeners) target.removeEventListener(name, handler, capture);
    closePopovers();
    this.ui.root.remove();
    this.ui.tip.remove();
    this.ui = null;
    if (window.polymathPhotoEditor === this) delete window.polymathPhotoEditor;
    this.resolve(result);
  }
  get dirty() { return this.at > 0 || this.states.length > 1; }
  async cancel() {
    if (this.textBox) { this.endText(false); return; }
    if (this.dirty && !(await confirmDialog('Close without saving?', 'Your changes to this picture will be lost.', { yes: 'Close without saving', no: 'Keep editing', danger: true }))) return;
    this.close(null);
  }
  async apply() {
    this.finishPending();
    this.renderFlat(true);
    const blob = await blobOf(this.flat, 'image/png');
    this.close({ blob, width: this.width, height: this.height });
  }
  // Ends whatever was half done (words being typed, a crop, a polygon), keeping it.
  finishPending() {
    if (this.textBox) this.endText(true);
    if (this.cropBox) this.applyCrop();
    if (this.polygon) this.closePolygon();
  }

  // ---- the person's own choices ------------------------------------------------------
  savePrefs(prefs) {
    this.prefs = prefs;
    setting(PREFS, prefs);
    this.shortcuts = core.shortcutsOf(prefs);
    this.keyed = core.keyMap(prefs);
    if (this.ui) { this.renderTools(); this.renderBar(); this.buildMenus(); this.renderOptions(); }
  }
  get keys() { if (!this.keyed) { this.shortcuts = core.shortcutsOf(this.prefs); this.keyed = core.keyMap(this.prefs); } return this.keyed; }
  comboFor(id) { void this.keys; return this.shortcuts[id] || ''; }
  saveOptions() { setting(OPTIONS, this.opts); }

  // The helper shown when the pointer rests on an icon: name, shortcut, what it does.
  helper(node, what) {
    node.removeAttribute('title');
    const read = () => { if (typeof what === 'string') { const item = core.ITEM[what]; return { name: item.name, help: item.help, combo: this.comboFor(what), id: what }; } return what; };
    const about = read();
    node.setAttribute('aria-label', about.name);
    if (about.combo) node.setAttribute('aria-keyshortcuts', core.comboLabel(about.combo, false).replace(/Ctrl/g, isMac ? 'Meta' : 'Control'));
    let timer = 0;
    node.addEventListener('pointerenter', () => { clearTimeout(timer); timer = setTimeout(() => this.showTip(node, read()), this.ui && this.ui.tip.hidden ? 380 : 60); });
    node.addEventListener('pointerleave', () => { clearTimeout(timer); this.hideTip(); });
    node.addEventListener('focus', () => { if (this.byKeyboard) this.showTip(node, read()); });
    node.addEventListener('blur', () => this.hideTip());
    return node;
  }
  showTip(node, about) {
    if (!this.ui || !node.isConnected) return;
    const { tip } = this.ui;
    const combo = about.combo ? h('kbd', null, core.comboLabel(about.combo, isMac)) : about.id ? h('kbd', { className: 'is-none' }, 'No shortcut') : null;
    tip.replaceChildren(h('div', { className: 'pe-tip-head' }, h('strong', null, about.name), combo), h('p', null, about.help), about.id ? h('small', null, 'Right-click to pin it to the shortcut bar, hide it or change its shortcut.') : null);
    tip.hidden = false;
    const box = node.getBoundingClientRect();
    const own = tip.getBoundingClientRect();
    const inTools = Boolean(node.closest('.pe-tools'));
    let left = inTools ? box.right + 10 : box.left + box.width / 2 - own.width / 2;
    let top = inTools ? box.top + box.height / 2 - own.height / 2 : box.bottom + 8;
    if (top + own.height > innerHeight - 8) top = box.top - own.height - 8;
    left = Math.max(8, Math.min(innerWidth - own.width - 8, left));
    top = Math.max(8, Math.min(innerHeight - own.height - 8, top));
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }
  hideTip() { if (this.ui) this.ui.tip.hidden = true; }

  // ---- the toolbox and the shortcut bar ---------------------------------------------
  itemButton(id, { where = 'tools' } = {}) {
    const item = core.ITEM[id];
    // Not ui.button(): that one stops the mouse press, and these must be draggable.
    const node = h('button', { type: 'button', className: `btn pe-item quiet${where === 'bar' ? ' is-bar' : ''}`, onclick: () => this.runItem(id), html: icon(item.icon) });
    node.dataset.item = id;
    if (item.kind === 'tool') node.setAttribute('aria-pressed', String(this.opts.tool === id));
    node.draggable = true;
    node.addEventListener('dragstart', event => { event.dataTransfer.setData('text/x-photo-item', id); event.dataTransfer.effectAllowed = 'copyMove'; this.hideTip(); });
    node.addEventListener('contextmenu', event => { event.preventDefault(); event.stopPropagation(); this.itemMenu(node, id); });
    return this.helper(node, id);
  }
  runItem(id) { const item = core.ITEM[id]; if (!item) return; if (item.kind === 'tool') this.setTool(id); else this.run(id); }
  renderTools() {
    const { tools } = this.ui;
    const groups = ['select', 'paint', 'retouch', 'draw', 'view'];
    const shown = core.TOOLS.filter(tool => !this.prefs.hidden.includes(tool.id));
    const nodes = [];
    for (const group of groups) {
      const members = shown.filter(tool => tool.group === group);
      if (!members.length) continue;
      if (nodes.length) nodes.push(h('i', { className: 'pe-rule' }));
      nodes.push(h('div', { className: 'pe-tool-group' }, members.map(tool => this.itemButton(tool.id))));
    }
    const hiddenTools = core.TOOLS.filter(tool => this.prefs.hidden.includes(tool.id));
    const more = button({ icon: 'more', className: 'quiet pe-more', onClick: () => menu(more, [
      hiddenTools.length ? { heading: `Hidden tools (${hiddenTools.length})` } : null,
      ...hiddenTools.map(tool => ({ label: tool.name, icon: tool.icon, shortcut: this.comboFor(tool.id), items: [{ label: 'Use it now', onClick: () => this.setTool(tool.id) }, { label: 'Show it again', icon: 'eye', onClick: () => this.savePrefs(core.toggleHidden(this.prefs, tool.id, false)) }] })),
      hiddenTools.length ? '-' : null,
      { label: 'Customise tools and shortcuts…', icon: 'keyboard', onClick: () => this.customise() },
    ], { side: 'right' }) });
    this.helper(more, { name: hiddenTools.length ? `${hiddenTools.length} hidden tool${hiddenTools.length === 1 ? '' : 's'}` : 'More', help: 'Shows the tools you have hidden, and opens Customise to choose which icons show and what their shortcuts are.' });
    nodes.push(h('i', { className: 'pe-rule' }), more);
    tools.replaceChildren(...nodes);
  }
  renderBar() {
    const { bar } = this.ui;
    const items = this.prefs.bar.map(id => this.itemButton(id, { where: 'bar' }));
    const add = button({ icon: 'plus', className: 'quiet pe-add', onClick: () => this.addToBarMenu(add) });
    this.helper(add, { name: 'Add to the shortcut bar', help: 'Choose any tool or action to put here. You can also drag an icon from the toolbox onto this bar, drag icons along it to change the order, and right-click one to take it off.' });
    const label = h('span', { className: 'pe-bar-label', html: `${icon('star', 16)}<span>Shortcuts</span>` });
    const empty = items.length ? null : h('span', { className: 'pe-bar-empty' }, 'Drag icons here, or press + to add your favourite tools and actions.');
    bar.replaceChildren(...[label, ...items, empty, add].filter(Boolean));
    bar.ondragover = event => { if (![...event.dataTransfer.types].includes('text/x-photo-item')) return; event.preventDefault(); event.stopPropagation(); bar.classList.add('is-over'); this.dropMark(event); };
    bar.ondragleave = event => { if (!bar.contains(event.relatedTarget)) { bar.classList.remove('is-over'); this.dropMark(null); } };
    bar.ondrop = event => {
      const id = event.dataTransfer.getData('text/x-photo-item');
      bar.classList.remove('is-over');
      this.dropMark(null);
      if (!id || !core.ITEM[id]) return;
      event.preventDefault(); event.stopPropagation();
      const at = this.dropIndex(event, id);
      this.savePrefs(this.prefs.bar.includes(id) ? core.moveOnBar(this.prefs, id, at) : core.toggleBar(this.prefs, id, true, at));
    };
    this.markPressed();
  }
  dropIndex(event, moving = null) {
    const items = [...this.ui.bar.querySelectorAll('.pe-item')].filter(node => node.dataset.item !== moving);
    let index = items.length;
    for (let at = 0; at < items.length; at += 1) { const box = items[at].getBoundingClientRect(); if (event.clientX < box.left + box.width / 2) { index = at; break; } }
    return index;
  }
  dropMark(event) {
    const { bar } = this.ui;
    let mark = bar.querySelector('.pe-drop');
    if (!event) { if (mark) mark.remove(); return; }
    if (!mark) mark = h('i', { className: 'pe-drop' });
    const items = [...bar.querySelectorAll('.pe-item')];
    const index = this.dropIndex(event);
    if (items[index]) bar.insertBefore(mark, items[index]); else bar.insertBefore(mark, bar.querySelector('.pe-add'));
  }
  addToBarMenu(anchor) {
    const groups = new Map([['Tools', core.TOOLS]]);
    for (const action of core.ACTIONS) { if (!groups.has(action.group)) groups.set(action.group, []); groups.get(action.group).push(action); }
    menu(anchor, [...groups].map(([group, list]) => ({ label: group, icon: group === 'Tools' ? 'paint-brush' : core.ITEM[list[0].id].icon, items: () => list.map(item => ({ label: item.name, icon: item.icon, checked: this.prefs.bar.includes(item.id), shortcut: this.comboFor(item.id), onClick: () => this.savePrefs(core.toggleBar(this.prefs, item.id)) })) })), { align: 'end' });
  }
  itemMenu(anchor, id) {
    const item = core.ITEM[id];
    const onBar = this.prefs.bar.includes(id);
    const hidden = this.prefs.hidden.includes(id);
    const combo = this.comboFor(id);
    menu(anchor, [
      { heading: `${item.name}${combo ? `  ·  ${core.comboLabel(combo, isMac)}` : ''}` },
      { label: onBar ? 'Remove from shortcut bar' : 'Add to shortcut bar', icon: onBar ? 'pin-off' : 'pin', onClick: () => this.savePrefs(core.toggleBar(this.prefs, id, !onBar)) },
      item.kind === 'tool' ? { label: hidden ? 'Show in the toolbox' : 'Hide from the toolbox', icon: hidden ? 'eye' : 'hide', onClick: () => { this.savePrefs(core.toggleHidden(this.prefs, id, !hidden)); if (!hidden) toast(`${item.name} is hidden. Find it again under ⋯ at the bottom of the toolbox.`); } } : { label: hidden ? 'Show in the menus' : 'Hide from the menus', icon: hidden ? 'eye' : 'hide', onClick: () => this.savePrefs(core.toggleHidden(this.prefs, id, !hidden)) },
      '-',
      { label: 'Set a shortcut…', icon: 'keyboard', onClick: () => this.askShortcut(id) },
      { label: 'Suggest a shortcut', icon: 'magic-wand', onClick: () => this.suggestOne(id) },
      combo ? { label: 'Remove its shortcut', icon: 'close', onClick: () => this.setShortcut(id, '') } : null,
      '-',
      { label: 'Customise everything…', icon: 'settings', onClick: () => this.customise() },
    ], { side: anchor.closest && anchor.closest('.pe-tools') ? 'right' : 'below' });
  }
  setShortcut(id, combo, { quiet = false } = {}) {
    const { prefs, bumped } = core.assignShortcut(this.prefs, id, combo);
    this.savePrefs(prefs);
    if (!quiet) toast(combo ? `${core.ITEM[id].name}: ${core.comboLabel(combo, isMac)}${bumped ? `. It was on ${core.ITEM[bumped].name}, which now has none.` : ''}` : `${core.ITEM[id].name} has no shortcut now.`);
    return bumped;
  }
  suggestOne(id) {
    const now = core.shortcutsOf(this.prefs);
    const taken = new Set(Object.entries(now).filter(([other, combo]) => other !== id && combo).map(([, combo]) => combo));
    const combo = core.suggestShortcut(id, taken);
    if (!combo) { toast('No free shortcut was found. Choose one yourself.'); return ''; }
    this.setShortcut(id, combo);
    return combo;
  }
  // A small window that waits for the keys to press.
  async askShortcut(id) {
    const item = core.ITEM[id];
    let chosen = this.comboFor(id);
    const shown = h('kbd', { className: 'pe-record-keys' }, chosen ? core.comboLabel(chosen, isMac) : 'None');
    const note = h('p', { className: 'pe-record-note' });
    const explain = combo => { const owner = combo ? Object.entries(core.shortcutsOf(this.prefs)).find(([other, owned]) => other !== id && owned === combo) : null; note.textContent = !combo ? 'This tool will have no shortcut.' : core.RESERVED.has(combo) ? 'The browser or the editor uses this key itself, so it may not work. Try another.' : owner ? `This is now the shortcut of ${core.ITEM[owner[0]].name}. Saving moves it here.` : 'This key is free.'; };
    const recorder = this.recorder(combo => { chosen = combo; shown.textContent = core.comboLabel(combo, isMac); explain(combo); });
    const suggest = button({ label: 'Suggest one', icon: 'magic-wand', className: 'plain', onClick: () => { const now = core.shortcutsOf(this.prefs); const taken = new Set(Object.entries(now).filter(([other, combo]) => other !== id && combo).map(([, combo]) => combo)); chosen = core.suggestShortcut(id, taken); shown.textContent = chosen ? core.comboLabel(chosen, isMac) : 'None'; explain(chosen); } });
    const none = button({ label: 'No shortcut', className: 'plain', onClick: () => { chosen = ''; shown.textContent = 'None'; explain(''); } });
    explain(chosen);
    const answer = await dialog({ title: `Shortcut for ${item.name}`, content: h('div', { className: 'pe-record' }, h('p', { className: 'dialog-text' }, 'Press the keys you want to use, for example B, Shift+B or ', h('kbd', null, core.comboLabel('mod+alt+b', isMac)), '.'), recorder, shown, note, h('div', { className: 'pe-row' }, suggest, none)), actions: [{ label: 'Cancel', value: false }, { label: 'Save', value: true, primary: true }], onClose: () => recorder.stop() }).done;
    if (answer) this.setShortcut(id, chosen);
  }
  // A box that, while focused, turns the next key press into a shortcut.
  recorder(onCombo) {
    const node = h('button', { type: 'button', className: 'pe-recorder', 'data-keep-enter': 'yes' }, 'Click here, then press the keys');
    const listen = event => {
      if (document.activeElement !== node) return;
      if (event.key === 'Tab') return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (event.key === 'Escape') { node.blur(); return; }
      const combo = core.comboOf(event, isMac);
      if (!combo) return;
      onCombo(combo);
      node.textContent = `${core.comboLabel(combo, isMac)}  ·  press again to change`;
    };
    window.addEventListener('keydown', listen, true);
    node.addEventListener('focus', () => node.classList.add('is-listening'));
    node.addEventListener('blur', () => node.classList.remove('is-listening'));
    node.stop = () => window.removeEventListener('keydown', listen, true);
    setTimeout(() => node.focus(), 30);
    return node;
  }
  // In the Customise list: the shortcut button itself waits for the keys.
  recordInline(node, id, done) {
    if (this.recording) this.recording();
    const before = node.textContent;
    node.textContent = 'Press the keys…';
    node.classList.add('is-listening');
    const stop = () => { window.removeEventListener('keydown', listen, true); node.removeEventListener('blur', stop); node.classList.remove('is-listening'); this.recording = null; };
    const listen = event => {
      if (event.key === 'Tab') { stop(); node.textContent = before; return; }
      event.preventDefault(); event.stopImmediatePropagation();
      if (event.key === 'Escape') { stop(); node.textContent = before; return; }
      const combo = core.comboOf(event, isMac);
      if (!combo) return;
      stop();
      this.setShortcut(id, combo);
      done();
    };
    window.addEventListener('keydown', listen, true);
    node.addEventListener('blur', () => { if (this.recording === stop) { stop(); node.textContent = before; } });
    this.recording = stop;
    node.focus();
  }
  // Every tool and action: show or hide, pin to the shortcut bar, set or suggest keys.
  customise() {
    closePopovers();
    const list = h('div', { className: 'pe-custom-list' });
    const search = h('input', { type: 'search', placeholder: 'Find a tool or action', 'aria-label': 'Find a tool or action', oninput: () => paint() });
    const paint = () => {
      const words = search.value.trim().toLowerCase();
      const shortcuts = core.shortcutsOf(this.prefs);
      const groups = new Map([['Tools', core.TOOLS.map(item => core.ITEM[item.id])]]);
      for (const action of core.ACTIONS) { if (!groups.has(action.group)) groups.set(action.group, []); groups.get(action.group).push(core.ITEM[action.id]); }
      const rows = [];
      for (const [group, items] of groups) {
        const matching = items.filter(item => !words || `${item.name} ${item.help}`.toLowerCase().includes(words));
        if (!matching.length) continue;
        rows.push(h('h3', null, group === 'Tools' ? 'Tools (the toolbox on the left)' : `${group} actions`));
        for (const item of matching) {
          const combo = shortcuts[item.id];
          const keyButton = h('button', { type: 'button', className: `pe-key${combo ? '' : ' is-none'}`, onclick: () => this.recordInline(keyButton, item.id, paint) }, combo ? core.comboLabel(combo, isMac) : 'Add shortcut');
          keyButton.setAttribute('aria-label', `Shortcut for ${item.name}: ${combo ? core.comboLabel(combo, isMac) : 'none'}`);
          const suggest = button({ icon: 'magic-wand', className: 'quiet small', onClick: () => { this.suggestOne(item.id); paint(); } });
          this.helper(suggest, { name: 'Suggest a shortcut', help: `Let the editor choose a free shortcut for ${item.name}.` });
          const clear = button({ icon: 'close', className: 'quiet small', disabled: !combo, onClick: () => { this.setShortcut(item.id, '', { quiet: true }); paint(); } });
          this.helper(clear, { name: 'Remove the shortcut', help: `${item.name} will have no shortcut.` });
          const show = h('input', { type: 'checkbox', checked: !this.prefs.hidden.includes(item.id), 'aria-label': `Show ${item.name}`, onchange: () => { this.savePrefs(core.toggleHidden(this.prefs, item.id, !show.checked)); } });
          const pin = h('input', { type: 'checkbox', checked: this.prefs.bar.includes(item.id), 'aria-label': `${item.name} on the shortcut bar`, onchange: () => { this.savePrefs(core.toggleBar(this.prefs, item.id, pin.checked)); } });
          rows.push(h('div', { className: 'pe-custom-row', dataset: { item: item.id } },
            h('span', { className: 'pe-custom-icon', html: icon(item.icon, 20) }),
            h('span', { className: 'pe-custom-name' }, h('strong', null, item.name), h('small', null, firstSentence(item.help))),
            h('label', { className: 'check pe-custom-show', title: item.kind === 'tool' ? 'Show in the toolbox' : 'Show in the menus' }, show, h('span', null, 'Show')),
            h('label', { className: 'check pe-custom-pin', title: 'On the shortcut bar' }, pin, h('span', null, 'On bar')),
            h('span', { className: 'pe-custom-keys' }, keyButton, suggest, clear)));
        }
      }
      if (!rows.length) rows.push(h('p', { className: 'dialog-text' }, 'Nothing matches those words.'));
      list.replaceChildren(...rows);
    };
    const suggestMissing = button({ label: 'Suggest shortcuts for everything without one', icon: 'magic-wand', className: 'plain', onClick: () => { const { prefs, given } = core.suggestAll(this.prefs); this.savePrefs(prefs); toast(given.length ? `${given.length} shortcuts suggested, for example ${core.ITEM[given[0].id].name}: ${core.comboLabel(given[0].combo, isMac)}.` : 'Everything already has a shortcut.'); paint(); } });
    const showAll = button({ label: 'Show every icon', icon: 'eye', className: 'plain', onClick: () => { this.savePrefs({ ...this.prefs, hidden: [] }); paint(); } });
    const reset = button({ label: 'Reset to the usual', icon: 'reset', className: 'plain', onClick: async () => { if (await confirmDialog('Reset tools and shortcuts?', 'Every icon shows again, the shortcut bar goes back to its first set, and every shortcut goes back to the usual one.', { yes: 'Reset' })) { this.savePrefs(core.readPrefs(null)); this.customise(); } } });
    paint();
    const shown = dialog({ title: 'Customise tools and shortcuts', wide: true, className: 'is-photo-customise', content: h('div', { className: 'pe-custom' }, h('p', { className: 'dialog-text' }, 'Untick Show to hide an icon you do not need. Tick On bar to put it on the shortcut bar at the top. Click a shortcut to press your own keys, or use the wand to let the editor suggest a good free one.'), h('div', { className: 'pe-row' }, search, suggestMissing, showAll, reset), list), actions: [{ label: 'Done', value: true, primary: true }] });
    return shown.done;
  }

  // ---- menus ------------------------------------------------------------------------------
  entry(id, extra = {}) {
    const item = core.ITEM[id];
    if (this.prefs.hidden.includes(id)) return null;
    return { label: item.name, icon: item.icon, shortcut: this.comboFor(id), onClick: () => this.runItem(id), disabled: !this.can(id), ...extra };
  }
  can(id) {
    const hasSelection = Boolean(this.selection);
    switch (id) {
      case 'undo': return this.at > 0;
      case 'redo': return this.at < this.states.length - 1;
      case 'deselect': case 'invertSelection': case 'featherSelection': case 'cropToSelection': case 'growSelection': case 'strokeSelection': return hasSelection;
      case 'reselect': return Boolean(this.lastSelection) && !hasSelection;
      case 'mergeDown': return this.active > 0;
      case 'deleteLayer': return this.layers.length > 1;
      case 'flatten': return this.layers.length > 1;
      case 'layerUp': return this.active < this.layers.length - 1;
      case 'layerDown': return this.active > 0;
      default: return true;
    }
  }
  buildMenus() {
    const make = (label, ids) => { const node = button({ label, className: 'quiet pe-menu', menu: true, onClick: () => menu(node, ids.map(id => (id === '-' ? '-' : this.entry(id))).filter(Boolean)) }); return node; };
    this.ui.menus.replaceChildren(
      make('File', ['placePicture', '-', 'downloadPng', 'downloadJpeg', '-', 'apply']),
      make('Edit', ['undo', 'redo', '-', 'cut', 'copy', 'paste', 'clear', '-', 'fillSelection', 'fillBackground', 'strokeSelection', '-', 'swapColours', 'defaultColours', 'brushSmaller', 'brushBigger', '-', 'snapshot', 'customise']),
      make('Image', ['imageSize', 'canvasSize', 'cropToSelection', 'trim', '-', 'rotateRight', 'rotateLeft', 'flipAcross', 'flipDown']),
      make('Layer', ['newLayer', 'duplicateLayer', 'deleteLayer', '-', 'layerUp', 'layerDown', 'flipLayer', '-', 'mergeDown', 'flatten']),
      make('Select', ['selectAll', 'deselect', 'reselect', 'invertSelection', '-', 'featherSelection', 'growSelection', 'selectLayer']),
      make('Adjust', ['brightness', 'hue', 'levels', 'autoContrast', '-', 'greys', 'invertColours', 'threshold', 'posterise']),
      make('Filter', ['blurFilter', 'sharpenFilter', 'noise']),
      make('View', ['zoomIn', 'zoomOut', 'zoomFit', 'zoomActual', '-', 'toggleGrid']),
    );
  }
  screenMenu(event) {
    event.preventDefault();
    if (this.gesture) return;
    const at = { x: event.clientX, y: event.clientY };
    const ids = this.selection ? ['deselect', 'invertSelection', 'featherSelection', '-', 'cut', 'copy', 'paste', 'duplicateLayer', '-', 'fillSelection', 'clear', 'strokeSelection', '-', 'cropToSelection'] : ['selectAll', 'reselect', '-', 'paste', 'newLayer', 'duplicateLayer', '-', 'fillSelection', 'undo', 'redo'];
    menu(at, ids.map(id => (id === '-' ? '-' : this.entry(id))).filter(Boolean));
  }

  // ---- tools -----------------------------------------------------------------------------
  setTool(id) {
    if (this.opts.tool !== id) { if (this.cropBox) this.cancelCrop(); if (this.polygon) this.cancelPolygon(); if (this.textBox) this.endText(true); }
    this.opts.tool = id;
    this.saveOptions();
    this.markPressed();
    this.renderOptions();
    this.ui.hint.textContent = firstSentence(core.ITEM[id].help);
    this.cursor();
    this.queue();
  }
  markPressed() { if (!this.ui) return; for (const node of this.ui.root.querySelectorAll('.pe-item')) { const item = core.ITEM[node.dataset.item]; if (item.kind === 'tool') node.setAttribute('aria-pressed', String(item.id === this.opts.tool)); } }
  cursor() {
    const tool = this.spaceHand ? 'hand' : this.opts.tool;
    const kinds = { hand: this.gesture && this.gesture.pan ? 'grabbing' : 'grab', zoom: 'zoom-in', move: 'move', text: 'text', eyedropper: 'copy' };
    this.ui.screen.style.cursor = kinds[tool] || (PAINTING.has(tool) ? 'none' : 'crosshair');
  }
  option(key, value) { this.opts[key] = value; this.saveOptions(); this.queue(); }
  renderOptions() {
    if (!this.ui) return;
    const tool = this.opts.tool;
    const item = core.ITEM[tool];
    const nodes = [h('span', { className: 'pe-options-name', html: `${icon(item.icon, 18)}<span>${item.name}</span>` })];
    const percent = (label, key, min = 1) => slider({ label, value: this.opts[key], min, max: 100, onInput: value => this.option(key, value) });
    const size = () => slider({ label: 'Size', value: this.opts.size, min: 1, max: 500, unit: ' px', onInput: value => this.option('size', value) });
    const mode = () => segmented([['new', 'New selection'], ['add', 'Add'], ['subtract', 'Take away'], ['intersect', 'Overlap']], this.opts.mode, value => this.option('mode', value), 'Selection mode');
    const tolerance = () => slider({ label: 'Tolerance', value: this.opts.tolerance, min: 0, max: 255, unit: '', onInput: value => this.option('tolerance', value) });
    const flag = (label, key) => checkbox(label, this.opts[key], value => this.option(key, value));
    if (PAINTING.has(tool)) {
      nodes.push(size());
      if (tool !== 'pencil') nodes.push(percent('Hardness', 'hardness', 0));
      if (['blur', 'sharpen', 'smudge'].includes(tool)) nodes.push(percent('Strength', 'strength'));
      else if (['dodge', 'burn'].includes(tool)) nodes.push(percent('Exposure', 'exposure'));
      else nodes.push(percent('Opacity', 'opacity'));
      if (tool === 'clone') {
        nodes.push(flag('Aligned', 'aligned'), flag('Sample all layers', 'cloneAll'));
        nodes.push(h('span', { className: 'pe-note' }, this.cloneFrom ? `Source: ${Math.round(this.cloneFrom.x)}, ${Math.round(this.cloneFrom.y)}` : `${isMac ? 'Option' : 'Alt'}-click to choose the source`));
      }
      if (tool === 'history') nodes.push(h('span', { className: 'pe-note' }, `Paints back: ${this.source ? this.source.label : 'Open'}`), button({ label: 'Choose state', icon: 'clock', className: 'plain small', onClick: () => this.ui.history.scrollIntoView({ block: 'nearest' }) }));
    } else if (['marquee', 'ellipse-marquee', 'lasso', 'polygon-lasso'].includes(tool)) {
      nodes.push(mode(), h('label', { className: 'pe-field' }, h('span', null, 'Feather'), numberField({ label: 'Feather', unit: 'px', value: this.opts.feather, min: 0, max: 250, places: 0, onChange: value => this.option('feather', value) })));
    } else if (tool === 'wand') {
      nodes.push(mode(), tolerance(), flag('Contiguous', 'contiguous'), flag('Sample all layers', 'allLayers'));
    } else if (tool === 'bucket') {
      nodes.push(tolerance(), percent('Opacity', 'opacity'), flag('Contiguous', 'contiguous'), flag('Sample all layers', 'allLayers'));
    } else if (tool === 'gradient') {
      nodes.push(segmented([['linear', 'Straight'], ['radial', 'Round']], this.opts.gradient, value => this.option('gradient', value), 'Gradient shape'), select([['background', 'Foreground to background'], ['clear', 'Foreground to clear']], this.opts.gradientTo, value => this.option('gradientTo', value), { label: 'Gradient colours' }), percent('Opacity', 'opacity'));
    } else if (tool === 'text') {
      nodes.push(select(FONTS, this.opts.font, value => this.option('font', value), { label: 'Font' }), h('label', { className: 'pe-field' }, h('span', null, 'Size'), numberField({ label: 'Font size', unit: 'px', value: this.opts.fontSize, min: 4, max: 1000, places: 0, onChange: value => this.option('fontSize', value) })), flag('Bold', 'bold'), flag('Italic', 'italic'));
    } else if (['rectangle', 'ellipse', 'line'].includes(tool)) {
      if (tool !== 'line') nodes.push(flag('Fill (foreground)', 'fillShape'), flag('Outline (background)', 'strokeShape'));
      nodes.push(h('label', { className: 'pe-field' }, h('span', null, tool === 'line' ? 'Width' : 'Outline'), numberField({ label: 'Line width', unit: 'px', value: this.opts.strokeWidth, min: 1, max: 200, places: 0, onChange: value => this.option('strokeWidth', value) })));
    } else if (tool === 'crop') {
      nodes.push(h('span', { className: 'pe-note' }, this.cropBox ? `${Math.round(this.cropBox.width)} × ${Math.round(this.cropBox.height)} px` : 'Drag over the part to keep'), button({ label: 'Apply crop', icon: 'check', className: 'primary small', disabled: !this.cropBox, onClick: () => this.applyCrop() }), button({ label: 'Cancel', className: 'plain small', disabled: !this.cropBox, onClick: () => this.cancelCrop() }));
    } else if (tool === 'eyedropper') {
      nodes.push(h('span', { className: 'pe-note' }, `Click: foreground colour. ${isMac ? 'Option' : 'Alt'}-click: background colour. Takes the colour you see, from every layer.`));
    } else if (tool === 'zoom' || tool === 'hand') {
      nodes.push(...['zoomIn', 'zoomOut', 'zoomFit', 'zoomActual'].map(id => button({ label: core.ITEM[id].name, className: 'plain small', onClick: () => this.run(id) })));
    } else if (tool === 'move') {
      nodes.push(h('span', { className: 'pe-note' }, this.selection ? 'Drag to move the selected pixels' : `Drag to move the layer “${this.layer.name}”`));
    }
    this.ui.options.replaceChildren(...nodes);
  }

  // ---- colours ---------------------------------------------------------------------------
  renderColours() {
    const { colours } = this.ui;
    const picker = key => { const input = h('input', { type: 'color', value: this.opts[key], 'aria-label': key === 'fg' ? 'Foreground colour' : 'Background colour', oninput: () => { this.opts[key] = input.value; this.saveOptions(); paintSwatches(); } }); return input; };
    const fgInput = picker('fg'); const bgInput = picker('bg');
    const fg = h('label', { className: 'pe-swatch is-fg' }, fgInput);
    const bg = h('label', { className: 'pe-swatch is-bg' }, bgInput);
    this.helper(fg, { name: 'Foreground colour', help: 'The colour the brush, pencil, fill, text and shapes use. Click to choose another; the Eyedropper takes one from the picture.' });
    this.helper(bg, { name: 'Background colour', help: 'Used by gradients, shape outlines and Fill with background colour.' });
    const swap = button({ icon: 'swap-colours', className: 'quiet small', onClick: () => this.run('swapColours') });
    this.helper(swap, 'swapColours');
    const reset = button({ icon: 'default-colours', className: 'quiet small', onClick: () => this.run('defaultColours') });
    this.helper(reset, 'defaultColours');
    const chips = h('div', { className: 'pe-chips' }, SWATCHES.map(hex => { const chip = h('button', { type: 'button', className: 'pe-chip', style: { background: hex }, 'aria-label': `Use ${hex}`, onclick: event => { this.opts[event.altKey ? 'bg' : 'fg'] = hex; this.saveOptions(); paintSwatches(); } }); return chip; }));
    const paintSwatches = () => { fg.style.background = this.opts.fg; bg.style.background = this.opts.bg; fgInput.value = this.opts.fg; bgInput.value = this.opts.bg; };
    this.paintSwatches = paintSwatches;
    paintSwatches();
    colours.replaceChildren(h('h3', null, 'Colours'), h('div', { className: 'pe-colour-row' }, h('div', { className: 'pe-swatches' }, bg, fg), h('div', { className: 'pe-colour-buttons' }, swap, reset), chips));
  }
  setColour(key, hex) { this.opts[key] = hex; this.saveOptions(); if (this.paintSwatches) this.paintSwatches(); }

  // ---- layers ------------------------------------------------------------------------------
  makeLayer(name) { const id = this.nextId; this.nextId += 1; return { id, name, canvas: canvasOf(this.width, this.height), visible: true, opacity: 1, blend: 'source-over', rev: 0, kept: null }; }
  get layer() { return this.layers[this.active]; }
  touch(layer = this.layer) { layer.rev += 1; this.flatDirty = true; this.queue(); }
  addLayer(name, at = this.active + 1) { const layer = this.makeLayer(name); this.layers.splice(at, 0, layer); this.active = at; return layer; }
  layerName(kind) { let number = 1; while (this.layers.some(layer => layer.name === `${kind} ${number}`)) number += 1; return `${kind} ${number}`; }
  renderLayers() {
    if (!this.ui) return;
    const { layers } = this.ui;
    const layer = this.layer;
    const rows = [...this.layers].map((item, index) => ({ item, index })).reverse().map(({ item, index }) => {
      const thumb = canvasOf(44, 32);
      const tctx = context(thumb);
      const scale = Math.min(44 / this.width, 32 / this.height);
      const w = this.width * scale; const hh = this.height * scale;
      tctx.fillStyle = '#fff'; tctx.fillRect(0, 0, 44, 32);
      tctx.drawImage(item.canvas, (44 - w) / 2, (32 - hh) / 2, w, hh);
      const eye = button({ icon: item.visible ? 'eye' : 'hide', className: 'quiet small', onClick: event => { event.stopPropagation(); item.visible = !item.visible; this.touch(item); this.pushState(item.visible ? 'Show layer' : 'Hide layer', item.visible ? 'eye' : 'hide'); } });
      this.helper(eye, { name: item.visible ? 'Hide this layer' : 'Show this layer', help: 'Hidden layers are not drawn, and are left out when the picture goes back to the slide.' });
      const name = h('span', { className: 'pe-layer-name' }, item.name);
      const row = h('div', { className: `pe-layer${index === this.active ? ' is-active' : ''}${item.visible ? '' : ' is-hidden'}`, role: 'option', 'aria-selected': String(index === this.active), tabIndex: 0, dataset: { layer: String(item.id) }, onclick: () => { this.active = index; this.renderLayers(); this.renderOptions(); }, ondblclick: () => this.renameLayer(item), onkeydown: event => { if (event.key === 'Enter') this.renameLayer(item); } }, eye, thumb, name, item.opacity < 1 ? h('small', null, `${Math.round(item.opacity * 100)}%`) : null);
      return row;
    });
    const blend = select(BLENDS, layer.blend, value => { layer.blend = value; this.touch(layer); this.pushState('Blend mode', 'layers'); }, { label: 'Blend mode', className: 'pe-blend' });
    const opacity = slider({ label: 'Opacity', value: Math.round(layer.opacity * 100), min: 0, max: 100, onInput: value => { layer.opacity = value / 100; this.flatDirty = true; this.queue(); }, onChange: () => { this.touch(layer); this.pushState('Layer opacity', 'layers'); } });
    const tools = ['newLayer', 'duplicateLayer', 'layerUp', 'layerDown', 'mergeDown', 'deleteLayer'].map(id => { const node = button({ icon: core.ITEM[id].icon, className: 'quiet small', disabled: !this.can(id), onClick: () => this.run(id) }); return this.helper(node, id); });
    layers.replaceChildren(h('h3', null, 'Layers'), h('div', { className: 'pe-layer-look' }, blend, opacity), h('div', { className: 'pe-layer-list', role: 'listbox', 'aria-label': 'Layers' }, rows), h('div', { className: 'pe-panel-tools' }, tools));
  }
  async renameLayer(layer) {
    const input = h('input', { type: 'text', value: layer.name, 'aria-label': 'Layer name' });
    const answer = await dialog({ title: 'Rename layer', content: field('Name', input), actions: [{ label: 'Cancel', value: false }, { label: 'Rename', value: true, primary: true }] }).done;
    if (answer && input.value.trim()) { layer.name = input.value.trim(); this.pushState('Rename layer', 'layers'); }
  }

  // ---- history ------------------------------------------------------------------------------
  capture(label, glyph) {
    return {
      label, icon: glyph, width: this.width, height: this.height, active: this.layer ? this.layer.id : 0, selection: this.selection,
      layers: this.layers.map(layer => {
        if (!layer.kept || layer.kept.rev !== layer.rev) layer.kept = { rev: layer.rev, canvas: copyOf(layer.canvas) };
        return { id: layer.id, name: layer.name, visible: layer.visible, opacity: layer.opacity, blend: layer.blend, canvas: layer.kept.canvas };
      }),
    };
  }
  pushState(label, glyph = 'clock') {
    if (this.at < this.states.length - 1) this.states.length = this.at + 1;
    this.states.push(this.capture(label, glyph));
    if (this.states.length > HISTORY_LIMIT) this.states.splice(1, this.states.length - HISTORY_LIMIT);
    this.at = this.states.length - 1;
    if (this.source && !this.states.includes(this.source) && !this.snapshots.includes(this.source)) this.source = this.states[0];
    this.renderHistory();
    this.renderLayers();
    if (this.ui && ['move', 'history', 'crop'].includes(this.opts.tool)) this.renderOptions();
  }
  restore(state) {
    this.cancelGesture();
    const sizeChanged = state.width !== this.width || state.height !== this.height;
    this.width = state.width; this.height = state.height;
    this.layers = state.layers.map(saved => ({ id: saved.id, name: saved.name, visible: saved.visible, opacity: saved.opacity, blend: saved.blend, canvas: copyOf(saved.canvas), rev: 0, kept: { rev: 0, canvas: saved.canvas } }));
    this.active = Math.max(0, this.layers.findIndex(layer => layer.id === state.active));
    this.setSelection(state.selection, { remember: false });
    if (sizeChanged) { this.flat = canvasOf(this.width, this.height); this.scratch = canvasOf(this.width, this.height); this.fit(4); }
    this.flatDirty = true;
    this.renderLayers();
    this.renderHistory();
    this.renderOptions();
    this.queue();
  }
  goTo(index) { if (index < 0 || index >= this.states.length || index === this.at) return; this.at = index; this.restore(this.states[index]); }
  renderHistory() {
    if (!this.ui) return;
    const { history } = this.ui;
    const row = (state, index, kind) => {
      const isSource = this.source === state;
      const stamp = h('button', { type: 'button', className: `pe-source${isSource ? ' is-source' : ''}`, 'aria-pressed': String(isSource), html: icon('history-brush', 16), onclick: event => { event.stopPropagation(); this.source = state; this.renderHistory(); if (this.opts.tool === 'history') this.renderOptions(); toast(`The History stamp now paints back “${state.label}”.`); } });
      this.helper(stamp, { name: 'History stamp source', help: `Choose “${state.label}” as what the History stamp paints back.` });
      const after = kind === 'state' && index > this.at;
      return h('div', { className: `pe-state${kind === 'state' && index === this.at ? ' is-now' : ''}${after ? ' is-after' : ''}${kind === 'snap' ? ' is-snapshot' : ''}`, role: 'option', tabIndex: 0, 'aria-selected': String(kind === 'state' && index === this.at), onclick: () => { if (kind === 'snap') { this.restoreSnapshot(state); } else this.goTo(index); }, onkeydown: event => { if (event.key === 'Enter') event.currentTarget.click(); } }, stamp, h('span', { className: 'pe-state-icon', html: icon(hasIcon(state.icon) ? state.icon : 'clock', 16) }), h('span', null, state.label));
    };
    const list = h('div', { className: 'pe-history-list', role: 'listbox', 'aria-label': 'History' }, this.snapshots.map(state => row(state, -1, 'snap')), this.snapshots.length ? h('i', { className: 'pe-rule is-across' }) : null, this.states.map((state, index) => row(state, index, 'state')));
    const tools = ['undo', 'redo', 'snapshot'].map(id => this.helper(button({ icon: core.ITEM[id].icon, className: 'quiet small', disabled: !this.can(id), onClick: () => this.run(id) }), id));
    history.replaceChildren(h('h3', null, 'History'), list, h('div', { className: 'pe-panel-tools' }, tools));
    const now = list.querySelector('.is-now');
    if (now) now.scrollIntoView({ block: 'nearest' });
    this.buildMenus();
    this.renderBarState();
  }
  renderBarState() { if (!this.ui) return; for (const node of this.ui.bar.querySelectorAll('.pe-item')) { const id = node.dataset.item; if (core.ITEM[id].kind === 'action') node.disabled = !this.can(id); } }
  restoreSnapshot(state) { this.restore(state); this.pushState(`Back to ${state.label}`, 'camera'); }

  // ---- selection -------------------------------------------------------------------------------
  setSelection(node, { remember = true } = {}) {
    if (remember && this.selection) this.lastSelection = this.selection;
    this.selection = node || null;
    this.edges = null;
    if (this.selection) {
      const mask = alphaOf(this.selection);
      if (core.maskIsEmpty(mask)) { this.selection = null; } else {
        const path = new Path2D();
        for (const [x1, y1, x2, y2] of core.maskEdges(mask, this.width, this.height)) { path.moveTo(x1, y1); path.lineTo(x2, y2); }
        this.edges = path;
      }
    }
    this.queue();
  }
  // Joins a shape drawn on a mask canvas to the selection, the way `mode` says.
  combineSelection(shape, mode, label, glyph = 'marquee') {
    let next;
    if (mode === 'new') next = shape;
    else if (!this.selection) next = mode === 'add' ? shape : null;
    else {
      next = copyOf(this.selection);
      const ctx = context(next);
      ctx.globalCompositeOperation = mode === 'add' ? 'source-over' : mode === 'subtract' ? 'destination-out' : 'destination-in';
      ctx.drawImage(shape, 0, 0);
    }
    this.setSelection(next);
    this.pushState(label, glyph);
    this.renderOptions();
  }
  modeFor(event) { if (event.shiftKey && event.altKey) return 'intersect'; if (event.shiftKey) return 'add'; if (event.altKey) return 'subtract'; return this.opts.mode; }
  shapeMask(draw) {
    const node = canvasOf(this.width, this.height);
    const ctx = context(node);
    if (this.opts.feather > 0 && hasCanvasFilter) ctx.filter = `blur(${this.opts.feather / 2}px)`;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    draw(ctx);
    ctx.fill();
    if (this.opts.feather > 0 && !hasCanvasFilter) { const image = pixelsOf(node); core.boxBlur(image.data, this.width, this.height, Math.max(1, Math.round(this.opts.feather / 3)), 3); ctx.putImageData(image, 0, 0); }
    return node;
  }
  // Keeps only what is inside the selection on a canvas (used by every change).
  clip(node, box = null) {
    if (!this.selection) return node;
    const ctx = context(node);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    if (box) ctx.drawImage(this.selection, box.x, box.y, box.width, box.height, box.x, box.y, box.width, box.height); else ctx.drawImage(this.selection, 0, 0);
    ctx.restore();
    return node;
  }
  // The pixels of the chosen layer under the selection (or all of them) as a new canvas.
  selectedPixels(layer = this.layer) {
    const node = copyOf(layer.canvas);
    this.clip(node);
    return node;
  }

  // ---- the screen -------------------------------------------------------------------------------
  queue() { if (!this.frame && this.ui) this.frame = requestAnimationFrame(() => this.draw()); }
  renderFlat(force = false) {
    if (!this.flatDirty && !force) return this.flat;
    if (this.flat.width !== this.width || this.flat.height !== this.height) this.flat = canvasOf(this.width, this.height);
    const ctx = context(this.flat);
    ctx.clearRect(0, 0, this.width, this.height);
    for (const layer of this.layers) {
      if (!layer.visible || layer.opacity <= 0) continue;
      ctx.globalAlpha = layer.opacity;
      ctx.globalCompositeOperation = layer.blend;
      ctx.drawImage(layer.canvas, 0, 0);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    this.flatDirty = false;
    return this.flat;
  }
  flattenState(state) {
    const node = canvasOf(state.width, state.height);
    const ctx = context(node);
    for (const layer of state.layers) { if (!layer.visible) continue; ctx.globalAlpha = layer.opacity; ctx.globalCompositeOperation = layer.blend; ctx.drawImage(layer.canvas, 0, 0); }
    return node;
  }
  checker(ctx) {
    if (!this.pattern) { const tile = canvasOf(16, 16); const t = context(tile); t.fillStyle = '#fff'; t.fillRect(0, 0, 16, 16); t.fillStyle = '#e3e6ea'; t.fillRect(0, 0, 8, 8); t.fillRect(8, 8, 8, 8); this.pattern = ctx.createPattern(tile, 'repeat'); }
    return this.pattern;
  }
  draw() {
    this.frame = 0;
    if (!this.ui) return;
    const { screen, stage } = this.ui;
    const ratio = window.devicePixelRatio || 1;
    const width = stage.clientWidth; const height = stage.clientHeight;
    if (screen.width !== Math.round(width * ratio) || screen.height !== Math.round(height * ratio)) { screen.width = Math.round(width * ratio); screen.height = Math.round(height * ratio); screen.style.width = `${width}px`; screen.style.height = `${height}px`; }
    const ctx = context(screen);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#dfe3e8';
    ctx.fillRect(0, 0, width, height);
    const { zoom, x, y } = this.view;
    const w = this.width * zoom; const hh = this.height * zoom;
    ctx.save(); ctx.shadowColor = 'rgba(22,33,47,.22)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 3; ctx.fillStyle = '#fff'; ctx.fillRect(x, y, w, hh); ctx.restore();
    ctx.fillStyle = this.checker(ctx); ctx.fillRect(x, y, w, hh);
    ctx.imageSmoothingEnabled = zoom < 2;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.renderFlat(), x, y, w, hh);
    if (this.opts.grid && zoom >= 8) {
      ctx.save(); ctx.beginPath(); ctx.strokeStyle = 'rgba(80,90,100,.28)'; ctx.lineWidth = 1;
      const left = Math.max(0, Math.floor(-x / zoom)); const right = Math.min(this.width, Math.ceil((width - x) / zoom)); const top = Math.max(0, Math.floor(-y / zoom)); const bottom = Math.min(this.height, Math.ceil((height - y) / zoom));
      for (let col = left; col <= right; col += 1) { const sx = Math.round(x + col * zoom) + 0.5; ctx.moveTo(sx, y + top * zoom); ctx.lineTo(sx, y + bottom * zoom); }
      for (let row = top; row <= bottom; row += 1) { const sy = Math.round(y + row * zoom) + 0.5; ctx.moveTo(x + left * zoom, sy); ctx.lineTo(x + right * zoom, sy); }
      ctx.stroke(); ctx.restore();
    }
    // Dashed lines are drawn in picture units, so they follow the zoom.
    const inPicture = action => { ctx.save(); ctx.translate(x, y); ctx.scale(zoom, zoom); action(); ctx.restore(); };
    const dashed = (path, offset = { x: 0, y: 0 }) => inPicture(() => { ctx.translate(offset.x, offset.y); ctx.lineWidth = 1 / zoom; ctx.setLineDash([4 / zoom, 4 / zoom]); ctx.strokeStyle = '#fff'; ctx.lineDashOffset = -this.phase / zoom; ctx.stroke(path); ctx.strokeStyle = '#111'; ctx.lineDashOffset = -(this.phase + 4) / zoom; ctx.stroke(path); });
    if (this.cropBox) {
      const b = this.cropBox;
      ctx.save(); ctx.fillStyle = 'rgba(15,20,28,.55)'; ctx.beginPath(); ctx.rect(x, y, w, hh); ctx.rect(x + b.x * zoom, y + b.y * zoom, b.width * zoom, b.height * zoom); ctx.fill('evenodd');
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.strokeRect(x + b.x * zoom, y + b.y * zoom, b.width * zoom, b.height * zoom);
      ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 1; ctx.beginPath();
      for (const part of [1 / 3, 2 / 3]) { ctx.moveTo(x + (b.x + b.width * part) * zoom, y + b.y * zoom); ctx.lineTo(x + (b.x + b.width * part) * zoom, y + (b.y + b.height) * zoom); ctx.moveTo(x + b.x * zoom, y + (b.y + b.height * part) * zoom); ctx.lineTo(x + (b.x + b.width) * zoom, y + (b.y + b.height * part) * zoom); }
      ctx.stroke(); ctx.restore();
    }
    if (this.edges) dashed(this.edges, this.gesture && this.gesture.selectionShift ? this.gesture.selectionShift : { x: 0, y: 0 });
    const g = this.gesture;
    if (g && g.preview) {
      const path = new Path2D();
      const p = g.preview;
      if (p.kind === 'box') path.rect(p.box.x, p.box.y, p.box.width, p.box.height);
      if (p.kind === 'oval') path.ellipse(p.box.x + p.box.width / 2, p.box.y + p.box.height / 2, p.box.width / 2, p.box.height / 2, 0, 0, Math.PI * 2);
      if (p.kind === 'path') { p.points.forEach((point, index) => (index ? path.lineTo(point.x, point.y) : path.moveTo(point.x, point.y))); }
      if (p.kind === 'line') { path.moveTo(p.from.x, p.from.y); path.lineTo(p.to.x, p.to.y); }
      if (p.shape) inPicture(() => this.paintShape(ctx, p.shape));
      else dashed(path);
    }
    if (this.polygon) {
      const path = new Path2D();
      this.polygon.points.forEach((point, index) => (index ? path.lineTo(point.x, point.y) : path.moveTo(point.x, point.y)));
      if (this.pointer) path.lineTo(this.pointer.x, this.pointer.y);
      dashed(path);
      const first = this.polygon.points[0];
      ctx.save(); ctx.strokeStyle = '#111'; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x + first.x * zoom, y + first.y * zoom, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
    }
    const tool = this.spaceHand ? 'hand' : this.opts.tool;
    if (this.pointer && PAINTING.has(tool)) {
      const radius = Math.max(1, this.opts.size * zoom / 2);
      const sx = x + this.pointer.x * zoom; const sy = y + this.pointer.y * zoom;
      ctx.save(); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.beginPath(); ctx.arc(sx, sy, radius + 0.5, 0, Math.PI * 2); ctx.stroke(); ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.beginPath(); ctx.arc(sx, sy, radius - 0.5 > 0.5 ? radius - 0.5 : radius, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(sx - 3, sy); ctx.lineTo(sx + 3, sy); ctx.moveTo(sx, sy - 3); ctx.lineTo(sx, sy + 3); ctx.stroke(); ctx.restore();
      if (tool === 'clone' && this.cloneFrom) {
        const offset = g && g.offset ? g.offset : this.opts.aligned && this.cloneOffset ? this.cloneOffset : null;
        const at = offset ? { x: this.pointer.x + offset.x, y: this.pointer.y + offset.y } : this.cloneFrom;
        const cx = x + at.x * zoom; const cy = y + at.y * zoom;
        ctx.save(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(cx - 8, cy); ctx.lineTo(cx + 8, cy); ctx.moveTo(cx, cy - 8); ctx.lineTo(cx, cy + 8); ctx.stroke(); ctx.strokeStyle = '#b8401f'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.setLineDash([3, 3]); ctx.stroke(); ctx.restore();
      }
    }
    this.ui.zoom.textContent = `${Math.round(zoom * 100)}%`;
    this.ui.size.textContent = `${this.width} × ${this.height} px`;
  }
  paintShape(ctx, shape) {
    ctx.save();
    ctx.beginPath();
    const { box } = shape;
    if (shape.kind === 'rectangle') ctx.rect(box.x, box.y, box.width, box.height);
    if (shape.kind === 'ellipse') ctx.ellipse(box.x + box.width / 2, box.y + box.height / 2, Math.max(0.5, box.width / 2), Math.max(0.5, box.height / 2), 0, 0, Math.PI * 2);
    if (shape.kind === 'line') { ctx.moveTo(shape.from.x, shape.from.y); ctx.lineTo(shape.to.x, shape.to.y); }
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (shape.kind === 'line') { ctx.strokeStyle = this.opts.fg; ctx.lineWidth = this.opts.strokeWidth; ctx.stroke(); } else {
      if (this.opts.fillShape) { ctx.fillStyle = this.opts.fg; ctx.fill(); }
      if (this.opts.strokeShape || !this.opts.fillShape) { ctx.strokeStyle = this.opts.fillShape ? this.opts.bg : this.opts.fg; ctx.lineWidth = this.opts.strokeWidth; ctx.stroke(); }
    }
    ctx.restore();
  }
  fit(limit = 16) {
    if (!this.ui) return;
    const { stage } = this.ui;
    const width = stage.clientWidth || 800; const height = stage.clientHeight || 600;
    const zoom = Math.max(0.02, Math.min(limit, (width - 48) / this.width, (height - 48) / this.height));
    this.view = { zoom, x: Math.round((width - this.width * zoom) / 2), y: Math.round((height - this.height * zoom) / 2) };
    this.queue();
  }
  zoomTo(zoom, at = null) {
    const { stage } = this.ui;
    const point = at || { x: stage.clientWidth / 2, y: stage.clientHeight / 2 };
    const next = Math.max(0.02, Math.min(64, zoom));
    const docX = (point.x - this.view.x) / this.view.zoom; const docY = (point.y - this.view.y) / this.view.zoom;
    this.view = { zoom: next, x: point.x - docX * next, y: point.y - docY * next };
    this.queue();
  }
  zoomStep(direction, at = null) {
    const steps = [0.02, 0.05, 0.0833, 0.125, 0.167, 0.25, 0.333, 0.5, 0.667, 1, 1.5, 2, 3, 4, 5, 6, 8, 12, 16, 24, 32, 48, 64];
    const now = this.view.zoom;
    const next = direction > 0 ? steps.find(step => step > now * 1.01) || 64 : [...steps].reverse().find(step => step < now * 0.99) || 0.02;
    this.zoomTo(next, at);
  }
  screenPoint(event) { const box = this.ui.screen.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top }; }
  pictureAt(event) { const s = this.screenPoint(event); return { x: (s.x - this.view.x) / this.view.zoom, y: (s.y - this.view.y) / this.view.zoom }; }
  wheel(event) {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) { this.zoomTo(this.view.zoom * Math.exp(-event.deltaY * 0.0025), this.screenPoint(event)); return; }
    this.view = { ...this.view, x: this.view.x - (event.shiftKey ? event.deltaY : event.deltaX), y: this.view.y - (event.shiftKey ? 0 : event.deltaY) };
    this.queue();
  }

  // ---- pointer ------------------------------------------------------------------------------------
  pointerDown(event) {
    if (event.button === 2) return;
    this.hideTip();
    closePopovers();
    if (this.textBox && event.target !== this.textBox) { this.endText(true); if (this.opts.tool === 'text') return; }
    // The press must not move the focus, or the words box of the Text tool would lose it.
    event.preventDefault();
    this.ui.screen.focus({ preventScroll: true });
    const point = this.pictureAt(event);
    const tool = this.spaceHand || event.button === 1 ? 'hand' : this.opts.tool;
    this.ui.screen.setPointerCapture(event.pointerId);
    this.gesture = { tool, start: point, last: point, startScreen: this.screenPoint(event), view: { ...this.view }, mode: this.modeFor(event), alt: event.altKey, moved: false };
    this.begin(this.gesture, point, event);
    this.cursor();
  }
  pointerMove(event) {
    const point = this.pictureAt(event);
    this.pointer = point;
    const inside = point.x >= 0 && point.y >= 0 && point.x < this.width && point.y < this.height;
    this.ui.where.textContent = inside ? `${Math.floor(point.x)}, ${Math.floor(point.y)}` : '';
    const g = this.gesture;
    if (!g) { this.queue(); return; }
    const events = typeof event.getCoalescedEvents === 'function' && PAINTING.has(g.tool) ? event.getCoalescedEvents() : [];
    if (events.length > 1) for (const one of events) this.moveTo(g, this.pictureAt(one), one); else this.moveTo(g, point, event);
    this.queue();
  }
  moveTo(g, point, event) {
    if (Math.hypot(point.x - g.start.x, point.y - g.start.y) * this.view.zoom > 2) g.moved = true;
    this.drag(g, point, event);
    g.last = point;
  }
  pointerUp(event) {
    const g = this.gesture;
    if (!g) return;
    this.gesture = null;
    try { this.ui.screen.releasePointerCapture(event.pointerId); } catch (error) { /* already let go */ }
    if (event.type === 'pointercancel') { this.abandon(g); this.cursor(); this.queue(); return; }
    this.end(g, this.pictureAt(event), event);
    this.cursor();
    this.queue();
  }
  cancelGesture() { if (this.gesture) { this.abandon(this.gesture); this.gesture = null; } }
  // Takes back a gesture half done (Escape, or the system took the pointer).
  abandon(g) {
    if (g.stroke) { const ctx = context(g.stroke.layer.canvas); ctx.clearRect(0, 0, this.width, this.height); ctx.drawImage(g.stroke.base, 0, 0); this.touch(g.stroke.layer); }
    if (g.base && g.layer) { const ctx = context(g.layer.canvas); ctx.clearRect(0, 0, this.width, this.height); ctx.drawImage(g.base, 0, 0); this.touch(g.layer); }
    this.flatDirty = true;
  }
  doubleClick(event) { if (this.polygon) { event.preventDefault(); this.closePolygon(); } else if (this.opts.tool === 'hand') this.fit(); else if (this.opts.tool === 'zoom') this.run('zoomActual'); }

  begin(g, p, event) {
    const { tool } = g;
    if (tool === 'hand') return;
    if (tool === 'zoom') { this.zoomStep(event.altKey ? -1 : 1, g.startScreen); return; }
    if (tool === 'eyedropper') { this.pick(p, event.altKey ? 'bg' : 'fg'); return; }
    if (['marquee', 'ellipse-marquee', 'lasso'].includes(tool)) { g.points = [p]; return; }
    if (tool === 'polygon-lasso') { this.polygonClick(p, g.mode); return; }
    if (tool === 'wand') { this.wand(p, g.mode); return; }
    if (tool === 'bucket') { this.bucket(p); return; }
    if (tool === 'crop') { g.preview = null; return; }
    if (tool === 'text') { this.startText(p); return; }
    if (tool === 'move') { this.startMove(g); return; }
    if (tool === 'gradient') { this.mustBeVisible(); g.layer = this.layer; g.base = copyOf(this.layer.canvas); return; }
    if (['rectangle', 'ellipse', 'line'].includes(tool)) return;
    if (PAINTING.has(tool)) {
      if (tool === 'clone' && event.altKey) { this.cloneFrom = p; this.cloneOffset = null; this.gesture = null; this.renderOptions(); toast('Clone source chosen. Now paint where the copy should go.'); return; }
      this.startStroke(g, p);
    }
  }
  drag(g, p, event) {
    const { tool } = g;
    if (tool === 'hand') { const s = this.screenPoint(event); this.view = { ...this.view, x: g.view.x + s.x - g.startScreen.x, y: g.view.y + s.y - g.startScreen.y }; return; }
    if (tool === 'marquee' || tool === 'ellipse-marquee' || tool === 'crop') {
      const box = core.boxFrom(g.start, p, event.shiftKey, event.altKey && tool !== 'crop');
      if (tool === 'crop') { this.cropBox = clampBox(box, this.width, this.height); this.renderOptions(); return; }
      g.preview = { kind: tool === 'marquee' ? 'box' : 'oval', box };
      return;
    }
    if (tool === 'lasso') { g.points.push(p); g.preview = { kind: 'path', points: g.points }; return; }
    if (tool === 'move') { this.dragMove(g, p, event); return; }
    if (tool === 'gradient') { const to = event.shiftKey ? core.snapAngle(g.start, p) : p; g.to = to; this.paintGradient(g, g.start, to); g.preview = { kind: 'line', from: g.start, to }; return; }
    if (tool === 'rectangle' || tool === 'ellipse') { g.preview = { shape: { kind: tool, box: core.boxFrom(g.start, p, event.shiftKey, event.altKey) } }; return; }
    if (tool === 'line') { g.preview = { shape: { kind: 'line', from: g.start, to: event.shiftKey ? core.snapAngle(g.start, p) : p } }; return; }
    if (g.stroke) this.continueStroke(g, p);
  }
  end(g, p, event) {
    const { tool } = g;
    if (tool === 'marquee' || tool === 'ellipse-marquee') {
      if (!g.moved || !g.preview) { if (g.mode === 'new' && this.selection) { this.setSelection(null); this.pushState('Deselect', 'deselect'); this.renderOptions(); } return; }
      const { box } = g.preview;
      const mask = this.shapeMask(ctx => (tool === 'marquee' ? ctx.rect(box.x, box.y, box.width, box.height) : ctx.ellipse(box.x + box.width / 2, box.y + box.height / 2, Math.max(0.5, box.width / 2), Math.max(0.5, box.height / 2), 0, 0, Math.PI * 2)));
      this.combineSelection(mask, g.mode, core.ITEM[tool].name, core.ITEM[tool].icon);
      return;
    }
    if (tool === 'lasso') {
      if (g.points.length < 3 || !g.moved) { if (g.mode === 'new' && this.selection) { this.setSelection(null); this.pushState('Deselect', 'deselect'); } return; }
      const mask = this.shapeMask(ctx => { g.points.forEach((point, index) => (index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y))); ctx.closePath(); });
      this.combineSelection(mask, g.mode, 'Lasso', 'lasso');
      return;
    }
    if (tool === 'crop') { if (!g.moved) { this.cropBox = null; this.renderOptions(); } return; }
    if (tool === 'move') { this.endMove(g); return; }
    if (tool === 'gradient') { if (!g.moved) { this.abandon(g); return; } this.touch(g.layer); this.pushState('Gradient', 'gradient'); return; }
    if (['rectangle', 'ellipse', 'line'].includes(tool)) {
      if (!g.moved || !g.preview) return;
      const layer = this.addLayer(this.layerName(core.ITEM[tool].name));
      this.paintShape(context(layer.canvas), g.preview.shape);
      if (this.selection) this.clip(layer.canvas);
      this.touch(layer);
      this.pushState(core.ITEM[tool].name, core.ITEM[tool].icon);
      return;
    }
    if (g.stroke) this.endStroke(g);
  }

  // ---- painting ------------------------------------------------------------------------------------
  mustBeVisible() { if (!this.layer.visible) toast(`The layer “${this.layer.name}” is hidden, so changes to it will not show.`); }
  startStroke(g, p) {
    this.mustBeVisible();
    const layer = this.layer;
    const stroke = { layer, base: copyOf(layer.canvas), mask: canvasOf(this.width, this.height), box: null, left: 0, last: p, tool: g.tool };
    g.stroke = stroke;
    if (g.tool === 'clone') {
      if (!this.cloneFrom) { toast(`${isMac ? 'Option' : 'Alt'}-click first to choose where to copy from.`); g.stroke = null; return; }
      if (!this.opts.aligned || !this.cloneOffset) this.cloneOffset = { x: this.cloneFrom.x - p.x, y: this.cloneFrom.y - p.y };
      g.offset = this.cloneOffset;
      stroke.offset = this.cloneOffset;
      stroke.source = this.opts.cloneAll ? copyOf(this.renderFlat(true)) : copyOf(layer.canvas);
    }
    if (g.tool === 'history') {
      const state = this.source || this.states[0];
      if (state.width !== this.width || state.height !== this.height) { toast(`“${state.label}” was a different size, so it cannot be painted back. Choose a later state in History.`, { tone: 'bad' }); g.stroke = null; return; }
      const same = state.layers.find(saved => saved.id === layer.id);
      stroke.source = same ? same.canvas : this.flattenState(state);
    }
    if (['blur', 'sharpen', 'dodge', 'burn'].includes(g.tool)) stroke.effect = this.effectOf(g.tool, stroke.base);
    if (g.tool === 'smudge') { stroke.work = copyOf(stroke.base); const size = Math.max(2, Math.round(this.opts.size)); stroke.carry = canvasOf(size, size); context(stroke.carry).drawImage(stroke.work, p.x - size / 2, p.y - size / 2, size, size, 0, 0, size, size); stroke.dab = canvasOf(size, size); }
    this.dab(stroke, p);
    this.renderStroke(stroke);
  }
  continueStroke(g, p) {
    const { stroke } = g;
    const spacing = g.tool === 'pencil' ? Math.max(0.5, this.opts.size * 0.25) : Math.max(0.5, this.opts.size * (g.tool === 'smudge' ? 0.08 : 0.15));
    const { points, left } = core.dabsBetween(stroke.last, p, spacing, stroke.left);
    for (const point of points) this.dab(stroke, point);
    stroke.left = left;
    stroke.last = p;
    if (!stroke.pending) { stroke.pending = true; requestAnimationFrame(() => { stroke.pending = false; if (this.gesture && this.gesture.stroke === stroke) this.renderStroke(stroke); }); }
  }
  endStroke(g) {
    const { stroke } = g;
    this.renderStroke(stroke);
    this.touch(stroke.layer);
    const item = core.ITEM[g.tool];
    this.pushState(item.name, item.icon);
  }
  // One print of the brush on the stroke's mask (or, for Smudge, on its copy).
  dab(stroke, p) {
    const size = Math.max(1, this.opts.size);
    const radius = size / 2;
    const box = clampBox({ x: p.x - radius - 2, y: p.y - radius - 2, width: size + 4, height: size + 4 }, this.width, this.height);
    if (box) stroke.box = unite(stroke.box, box);
    if (stroke.tool === 'smudge') { this.smudgeDab(stroke, p); return; }
    const ctx = context(stroke.mask);
    if (stroke.tool === 'pencil') {
      ctx.fillStyle = '#fff';
      if (size <= 1.5) { ctx.fillRect(Math.floor(p.x), Math.floor(p.y), 1, 1); return; }
      for (let y = Math.ceil(p.y - radius); y <= Math.floor(p.y + radius); y += 1) {
        const dy = y + 0.5 - p.y; const half = Math.sqrt(Math.max(0, radius * radius - dy * dy));
        const from = Math.round(p.x - half); const to = Math.round(p.x + half);
        if (to > from) ctx.fillRect(from, y, to - from, 1);
      }
      return;
    }
    const hardness = Math.max(0, Math.min(1, this.opts.hardness / 100));
    if (hardness >= 0.99) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2); ctx.fill(); return; }
    const gradient = ctx.createRadialGradient(p.x, p.y, radius * hardness, p.x, p.y, radius);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(p.x - radius, p.y - radius, size, size);
  }
  smudgeDab(stroke, p) {
    const { carry, dab, work } = stroke;
    const size = carry.width; const radius = size / 2;
    const strength = Math.max(0.05, Math.min(1, this.opts.strength / 100));
    const d = context(dab);
    d.globalCompositeOperation = 'copy';
    d.drawImage(carry, 0, 0);
    d.globalCompositeOperation = 'destination-in';
    const hardness = Math.max(0, Math.min(0.95, this.opts.hardness / 100));
    const gradient = d.createRadialGradient(radius, radius, radius * hardness, radius, radius, radius);
    gradient.addColorStop(0, 'rgba(0,0,0,1)'); gradient.addColorStop(1, 'rgba(0,0,0,0)');
    d.fillStyle = gradient; d.fillRect(0, 0, size, size);
    d.globalCompositeOperation = 'source-over';
    const w = context(work);
    w.globalAlpha = strength;
    w.drawImage(dab, p.x - radius, p.y - radius);
    w.globalAlpha = 1;
    // The finger picks up a little of what it passes over.
    const c = context(carry);
    c.globalAlpha = 1 - strength * 0.85;
    c.drawImage(work, p.x - radius, p.y - radius, size, size, 0, 0, size, size);
    c.globalAlpha = 1;
  }
  // What a retouching brush paints with: the layer blurred, sharpened, lighter or darker.
  effectOf(tool, base) {
    const node = canvasOf(this.width, this.height);
    const ctx = context(node);
    if (tool === 'blur' && hasCanvasFilter) { ctx.filter = 'blur(3px)'; ctx.drawImage(base, 0, 0); ctx.filter = 'none'; return node; }
    const image = pixelsOf(base);
    const { data } = image;
    if (tool === 'blur') core.boxBlur(data, this.width, this.height, 2, 2);
    if (tool === 'sharpen') core.sharpen(data, this.width, this.height, 1.2, 1);
    if (tool === 'dodge') for (let index = 0; index < data.length; index += 4) for (let c = 0; c < 3; c += 1) data[index + c] = data[index + c] + (255 - data[index + c]) * 0.55;
    if (tool === 'burn') for (let index = 0; index < data.length; index += 4) for (let c = 0; c < 3; c += 1) data[index + c] = data[index + c] * 0.5;
    ctx.putImageData(image, 0, 0);
    return node;
  }
  // Redraws the layer: as it was when the stroke began, plus the stroke so far.
  renderStroke(stroke) {
    const box = stroke.box;
    if (!box) return;
    const { x, y, width, height } = box;
    const layer = context(stroke.layer.canvas);
    layer.save();
    layer.clearRect(x, y, width, height);
    layer.drawImage(stroke.base, x, y, width, height, x, y, width, height);
    const tool = stroke.tool;
    if (tool === 'smudge') {
      if (this.selection) {
        layer.globalCompositeOperation = 'destination-out'; layer.drawImage(this.selection, x, y, width, height, x, y, width, height);
        const e = context(this.scratch); e.clearRect(x, y, width, height); e.drawImage(stroke.work, x, y, width, height, x, y, width, height); this.clip(this.scratch, box);
        layer.globalCompositeOperation = 'source-over'; layer.drawImage(this.scratch, x, y, width, height, x, y, width, height);
      } else { layer.clearRect(x, y, width, height); layer.drawImage(stroke.work, x, y, width, height, x, y, width, height); }
      layer.restore();
      this.flatDirty = true; this.queue();
      return;
    }
    const e = context(this.scratch);
    e.save();
    e.clearRect(x, y, width, height);
    if (tool === 'brush' || tool === 'pencil' || tool === 'eraser') { e.fillStyle = tool === 'eraser' ? '#000' : this.opts.fg; e.fillRect(x, y, width, height); }
    if (tool === 'clone') { const o = stroke.offset || { x: 0, y: 0 }; e.drawImage(stroke.source, -o.x, -o.y); }
    if (tool === 'history') e.drawImage(stroke.source, x, y, width, height, x, y, width, height);
    if (stroke.effect) e.drawImage(stroke.effect, x, y, width, height, x, y, width, height);
    e.globalCompositeOperation = 'destination-in';
    e.drawImage(stroke.mask, x, y, width, height, x, y, width, height);
    e.restore();
    this.clip(this.scratch, box);
    const amount = ['blur', 'sharpen'].includes(tool) ? this.opts.strength : ['dodge', 'burn'].includes(tool) ? this.opts.exposure : this.opts.opacity;
    layer.globalAlpha = Math.max(0.01, Math.min(1, amount / 100));
    layer.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    layer.drawImage(this.scratch, x, y, width, height, x, y, width, height);
    layer.restore();
    this.flatDirty = true;
    this.queue();
  }
  paintGradient(g, from, to) {
    const ctx = context(g.layer.canvas);
    ctx.save();
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.drawImage(g.base, 0, 0);
    const e = context(this.scratch);
    e.save();
    e.clearRect(0, 0, this.width, this.height);
    const fill = this.opts.gradient === 'radial' ? e.createRadialGradient(from.x, from.y, 0, from.x, from.y, Math.max(1, Math.hypot(to.x - from.x, to.y - from.y))) : e.createLinearGradient(from.x, from.y, to.x, to.y);
    const fg = core.rgbOf(this.opts.fg);
    fill.addColorStop(0, this.opts.fg);
    fill.addColorStop(1, this.opts.gradientTo === 'clear' ? `rgba(${fg.r},${fg.g},${fg.b},0)` : this.opts.bg);
    e.fillStyle = fill;
    e.fillRect(0, 0, this.width, this.height);
    e.restore();
    this.clip(this.scratch);
    ctx.globalAlpha = this.opts.opacity / 100;
    ctx.drawImage(this.scratch, 0, 0);
    ctx.restore();
    this.flatDirty = true;
  }

  // ---- picking, filling ---------------------------------------------------------------------------
  sampleCanvas(all) { return all ? this.renderFlat(true) : this.layer.canvas; }
  pick(p, key) {
    const x = Math.floor(p.x); const y = Math.floor(p.y);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const [r, g, b, a] = context(this.renderFlat(true)).getImageData(x, y, 1, 1).data;
    if (a === 0) { toast('That spot is clear, so there is no colour to take.'); return; }
    this.setColour(key, core.hexOf(r, g, b));
  }
  floodAt(p) {
    const source = this.sampleCanvas(this.opts.allLayers);
    const { data } = pixelsOf(source);
    return core.floodMask(data, this.width, this.height, p.x, p.y, { tolerance: this.opts.tolerance, contiguous: this.opts.contiguous });
  }
  wand(p, mode) {
    if (p.x < 0 || p.y < 0 || p.x >= this.width || p.y >= this.height) { if (mode === 'new') { this.setSelection(null); this.pushState('Deselect', 'deselect'); } return; }
    const mask = this.floodAt(p);
    this.combineSelection(maskCanvas(mask, this.width, this.height), mode, 'Magic wand', 'magic-wand');
  }
  bucket(p) {
    if (p.x < 0 || p.y < 0 || p.x >= this.width || p.y >= this.height) return;
    this.mustBeVisible();
    const mask = maskCanvas(this.floodAt(p), this.width, this.height);
    const e = context(this.scratch);
    e.save(); e.clearRect(0, 0, this.width, this.height);
    e.fillStyle = this.opts.fg; e.fillRect(0, 0, this.width, this.height);
    e.globalCompositeOperation = 'destination-in'; e.drawImage(mask, 0, 0); e.restore();
    this.clip(this.scratch);
    const ctx = context(this.layer.canvas);
    ctx.save(); ctx.globalAlpha = this.opts.opacity / 100; ctx.drawImage(this.scratch, 0, 0); ctx.restore();
    this.touch();
    this.pushState('Fill', 'fill');
  }
  fillWith(colour, label) {
    this.mustBeVisible();
    const e = context(this.scratch);
    e.save(); e.clearRect(0, 0, this.width, this.height); e.fillStyle = colour; e.fillRect(0, 0, this.width, this.height); e.restore();
    this.clip(this.scratch);
    context(this.layer.canvas).drawImage(this.scratch, 0, 0);
    this.touch();
    this.pushState(label, 'fill');
  }

  // ---- moving -----------------------------------------------------------------------------------------
  startMove(g) {
    const layer = this.layer;
    g.layer = layer;
    g.base = copyOf(layer.canvas);
    if (this.selection) {
      g.float = this.selectedPixels(layer);
      g.hole = copyOf(layer.canvas);
      const ctx = context(g.hole); ctx.globalCompositeOperation = 'destination-out'; ctx.drawImage(this.selection, 0, 0);
      g.selectionBase = this.selection;
    }
  }
  dragMove(g, p, event) {
    let dx = p.x - g.start.x; let dy = p.y - g.start.y;
    if (event.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    dx = Math.round(dx); dy = Math.round(dy);
    g.offset = { x: dx, y: dy };
    const ctx = context(g.layer.canvas);
    ctx.clearRect(0, 0, this.width, this.height);
    if (g.float) { ctx.drawImage(g.hole, 0, 0); ctx.drawImage(g.float, dx, dy); g.selectionShift = { x: dx, y: dy }; } else ctx.drawImage(g.base, dx, dy);
    this.flatDirty = true;
  }
  endMove(g) {
    if (!g.offset || (!g.offset.x && !g.offset.y)) { g.selectionShift = null; return; }
    if (g.float) { const moved = canvasOf(this.width, this.height); context(moved).drawImage(g.selectionBase, g.offset.x, g.offset.y); this.setSelection(moved, { remember: false }); }
    this.touch(g.layer);
    this.pushState('Move', 'move-tool');
  }
  nudge(dx, dy) {
    const g = { start: { x: 0, y: 0 } };
    this.startMove(g);
    this.dragMove(g, { x: dx, y: dy }, { shiftKey: false });
    this.endMove(g);
  }

  // ---- polygon lasso ----------------------------------------------------------------------------------
  polygonClick(p, mode) {
    this.gesture = null;
    if (!this.polygon) { this.polygon = { points: [p], mode }; this.queue(); return; }
    const first = this.polygon.points[0];
    if (this.polygon.points.length > 2 && Math.hypot(first.x - p.x, first.y - p.y) * this.view.zoom < 8) { this.closePolygon(); return; }
    this.polygon.points.push(p);
    this.queue();
  }
  closePolygon() {
    const polygon = this.polygon;
    this.polygon = null;
    if (!polygon || polygon.points.length < 3) { this.queue(); return; }
    const mask = this.shapeMask(ctx => { polygon.points.forEach((point, index) => (index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y))); ctx.closePath(); });
    this.combineSelection(mask, polygon.mode, 'Polygonal lasso', 'poly-lasso');
  }
  cancelPolygon() { this.polygon = null; this.queue(); }

  // ---- text -----------------------------------------------------------------------------------------------
  startText(p) {
    this.gesture = null;
    const { zoom } = this.view;
    const box = h('textarea', { className: 'pe-text-input', rows: 1, spellcheck: false, 'aria-label': 'Words to place' });
    Object.assign(box.style, { left: `${this.view.x + p.x * zoom}px`, top: `${this.view.y + p.y * zoom}px`, font: `${this.opts.italic ? 'italic ' : ''}${this.opts.bold ? 'bold ' : ''}${this.opts.fontSize * zoom}px ${this.opts.font}`, color: this.opts.fg, lineHeight: '1.2' });
    const grow = () => { box.style.height = 'auto'; box.style.height = `${box.scrollHeight}px`; box.style.width = 'auto'; box.style.width = `${Math.max(40, box.scrollWidth + 8)}px`; };
    box.addEventListener('input', grow);
    box.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); this.endText(true); } if (event.key === 'Escape') { event.preventDefault(); this.endText(false); } event.stopPropagation(); });
    box.addEventListener('blur', () => setTimeout(() => { if (this.textBox === box) this.endText(true); }, 0));
    this.textBox = box;
    this.textAt = p;
    this.ui.stage.append(box);
    grow();
    box.focus({ preventScroll: true });
  }
  endText(keep) {
    const box = this.textBox;
    if (!box) return;
    this.textBox = null;
    const words = box.value.replace(/\s+$/, '');
    box.remove();
    if (!keep || !words.trim()) return;
    const layer = this.addLayer(`Text: ${words.split('\n')[0].slice(0, 24)}`);
    const ctx = context(layer.canvas);
    ctx.font = `${this.opts.italic ? 'italic ' : ''}${this.opts.bold ? 'bold ' : ''}${this.opts.fontSize}px ${this.opts.font}`;
    ctx.fillStyle = this.opts.fg;
    ctx.textBaseline = 'top';
    words.split('\n').forEach((line, index) => ctx.fillText(line, this.textAt.x + 2, this.textAt.y + 2 + index * this.opts.fontSize * 1.2));
    if (this.selection) this.clip(layer.canvas);
    this.touch(layer);
    this.pushState('Text', 'type-tool');
    this.ui.screen.focus({ preventScroll: true });
  }

  // ---- size and shape of the whole picture -------------------------------------------------------------
  reshape(width, height, paint, label, glyph, { selection = 'paint' } = {}) {
    width = Math.max(1, Math.round(width)); height = Math.max(1, Math.round(height));
    for (const layer of this.layers) { const next = canvasOf(width, height); const ctx = context(next); ctx.imageSmoothingQuality = 'high'; paint(ctx, layer.canvas); layer.canvas = next; layer.rev += 1; }
    let selected = null;
    if (this.selection && selection === 'paint') { selected = canvasOf(width, height); paint(context(selected), this.selection); }
    this.width = width; this.height = height;
    this.flat = canvasOf(width, height); this.scratch = canvasOf(width, height);
    this.cloneFrom = null; this.cloneOffset = null; this.cropBox = null;
    this.setSelection(selected, { remember: false });
    this.flatDirty = true;
    this.pushState(label, glyph);
    this.fit(4);
  }
  cropTo(box, label = 'Crop') { const b = clampBox(box, this.width, this.height); if (!b) return; this.reshape(b.width, b.height, (ctx, source) => ctx.drawImage(source, -b.x, -b.y), label, 'crop'); }
  applyCrop() { const box = this.cropBox; this.cropBox = null; if (box && box.width >= 1 && box.height >= 1) this.cropTo(box); this.renderOptions(); this.queue(); }
  cancelCrop() { this.cropBox = null; this.renderOptions(); this.queue(); }
  rotate(clockwise) { const w = this.width; const hh = this.height; this.reshape(hh, w, (ctx, source) => { ctx.translate(clockwise ? hh : 0, clockwise ? 0 : w); ctx.rotate((clockwise ? 1 : -1) * Math.PI / 2); ctx.drawImage(source, 0, 0); }, clockwise ? 'Rotate right' : 'Rotate left', clockwise ? 'rotate-right' : 'rotate-left'); }
  flip(across) { const w = this.width; const hh = this.height; this.reshape(w, hh, (ctx, source) => { ctx.translate(across ? w : 0, across ? 0 : hh); ctx.scale(across ? -1 : 1, across ? 1 : -1); ctx.drawImage(source, 0, 0); }, across ? 'Flip horizontal' : 'Flip vertical', across ? 'flip-across' : 'flip-down'); }
  async askImageSize() {
    let width = this.width; let height = this.height; let locked = true;
    const ratio = this.width / this.height;
    const wField = numberField({ label: 'Width', unit: 'px', value: width, min: 1, max: 8192, places: 0, onChange: value => { width = value; if (locked) { height = Math.max(1, Math.round(value / ratio)); hField.set(height); } } });
    const hField = numberField({ label: 'Height', unit: 'px', value: height, min: 1, max: 8192, places: 0, onChange: value => { height = value; if (locked) { width = Math.max(1, Math.round(value * ratio)); wField.set(width); } } });
    const answer = await dialog({ title: 'Image size', content: h('div', { className: 'pe-form' }, field('Width', wField), field('Height', hField), checkbox('Keep the shape (proportions)', true, value => { locked = value; }), h('p', { className: 'dialog-text' }, `Now ${this.width} × ${this.height} pixels. Making a picture bigger cannot add detail.`)), actions: [{ label: 'Cancel', value: false }, { label: 'Resize', value: true, primary: true }] }).done;
    if (!answer || (width === this.width && height === this.height)) return;
    const w = this.width; const hh = this.height;
    this.reshape(width, height, (ctx, source) => ctx.drawImage(source, 0, 0, w, hh, 0, 0, width, height), 'Image size', 'image-size');
  }
  async askCanvasSize() {
    let width = this.width; let height = this.height; let anchor = 'cc';
    const anchors = [['tl', 'Top left'], ['tc', 'Top'], ['tr', 'Top right'], ['cl', 'Left'], ['cc', 'Centre'], ['cr', 'Right'], ['bl', 'Bottom left'], ['bc', 'Bottom'], ['br', 'Bottom right']];
    const answer = await dialog({ title: 'Canvas size', content: h('div', { className: 'pe-form' }, field('Width', numberField({ label: 'Width', unit: 'px', value: width, min: 1, max: 8192, places: 0, onChange: value => { width = value; } })), field('Height', numberField({ label: 'Height', unit: 'px', value: height, min: 1, max: 8192, places: 0, onChange: value => { height = value; } })), field('Keep the picture at', select(anchors, anchor, value => { anchor = value; }, { label: 'Anchor' })), h('p', { className: 'dialog-text' }, 'New space is clear. A smaller canvas trims the edges.')), actions: [{ label: 'Cancel', value: false }, { label: 'Change', value: true, primary: true }] }).done;
    if (!answer || (width === this.width && height === this.height)) return;
    const fx = { l: 0, c: 0.5, r: 1 }[anchor[1]]; const fy = { t: 0, c: 0.5, b: 1 }[anchor[0]];
    const ox = Math.round((width - this.width) * fx); const oy = Math.round((height - this.height) * fy);
    this.reshape(width, height, (ctx, source) => ctx.drawImage(source, ox, oy), 'Canvas size', 'slide-size');
  }

  // ---- adjustments with a live preview --------------------------------------------------------------------
  // `controls` are [key, label, min, max, value, unit]. `change(data, width, height, values)`
  // works on the pixels. Only the selection changes, when there is one.
  async adjust(title, controls, change, glyph = 'adjust') {
    this.mustBeVisible();
    const layer = this.layer;
    const base = copyOf(layer.canvas);
    const values = Object.fromEntries(controls.map(([key, , , , value]) => [key, value]));
    let waiting = false;
    const preview = () => {
      if (waiting) return;
      waiting = true;
      requestAnimationFrame(() => { waiting = false; this.paintAdjusted(layer, base, data => change(data, this.width, this.height, values)); });
    };
    const content = h('div', { className: 'pe-form' }, controls.map(([key, label, min, max, value, unit = '']) => slider({ label, value, min, max, unit, onInput: next => { values[key] = next; preview(); } })), h('p', { className: 'dialog-text' }, this.selection ? 'Only the selected part changes.' : `Changes the layer “${layer.name}”.`));
    preview();
    const answer = await dialog({ title, content, actions: [{ label: 'Cancel', value: false }, { label: 'OK', value: true, primary: true }] }).done;
    if (!answer) { const ctx = context(layer.canvas); ctx.clearRect(0, 0, this.width, this.height); ctx.drawImage(base, 0, 0); this.touch(layer); return; }
    this.paintAdjusted(layer, base, data => change(data, this.width, this.height, values));
    this.touch(layer);
    this.pushState(title.replace(/…$/, ''), glyph);
  }
  // The layer = what it was, with the changed pixels inside the selection.
  paintAdjusted(layer, base, change) {
    const image = pixelsOf(base);
    change(image.data);
    const changed = canvasOf(this.width, this.height);
    context(changed).putImageData(image, 0, 0);
    const ctx = context(layer.canvas);
    ctx.save();
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.drawImage(base, 0, 0);
    if (this.selection) { ctx.globalCompositeOperation = 'destination-out'; ctx.drawImage(this.selection, 0, 0); ctx.globalCompositeOperation = 'source-over'; this.clip(changed); }
    else ctx.clearRect(0, 0, this.width, this.height);
    ctx.drawImage(changed, 0, 0);
    ctx.restore();
    this.flatDirty = true;
    this.queue();
  }
  instant(label, glyph, change) { this.mustBeVisible(); const base = copyOf(this.layer.canvas); this.paintAdjusted(this.layer, base, data => change(data, this.width, this.height)); this.touch(); this.pushState(label, glyph); }

  // ---- the clipboard ----------------------------------------------------------------------------------------
  copySelection() {
    const node = this.selectedPixels();
    const box = this.selection ? core.maskBounds(alphaOf(this.selection), this.width, this.height) : { x: 0, y: 0, width: this.width, height: this.height };
    if (!box) return null;
    const piece = canvasOf(box.width, box.height);
    context(piece).drawImage(node, -box.x, -box.y);
    this.clipboard = { canvas: piece, x: box.x, y: box.y };
    return piece;
  }
  async copyToSystem(piece) {
    try { if (typeof ClipboardItem !== 'undefined' && navigator.clipboard && navigator.clipboard.write) { const blob = await blobOf(piece); await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); } } catch (error) { /* the editor keeps its own copy */ }
  }
  pasteCanvas(source, x = null, y = null, name = 'Pasted') {
    const layer = this.addLayer(this.layerName(name));
    const w = source.naturalWidth || source.width; const hh = source.naturalHeight || source.height;
    const scale = Math.min(1, this.width / w, this.height / hh);
    const left = x === null ? (this.width - w * scale) / 2 : x; const top = y === null ? (this.height - hh * scale) / 2 : y;
    context(layer.canvas).drawImage(source, left, top, w * scale, hh * scale);
    this.touch(layer);
    this.pushState(name === 'Pasted' ? 'Paste' : name, name === 'Pasted' ? 'paste' : 'picture');
    if (scale < 1) toast('The picture was bigger than the canvas, so it was made smaller to fit.');
  }
  pasteInternal() { if (!this.clipboard) { toast('There is nothing copied yet.'); return; } this.pasteCanvas(this.clipboard.canvas, this.clipboard.x, this.clipboard.y); }
  async pasteFromSystem() {
    try {
      if (navigator.clipboard && navigator.clipboard.read) {
        for (const item of await navigator.clipboard.read()) {
          const type = item.types.find(kind => kind.startsWith('image/'));
          if (type) { const image = await imageFromFile(await item.getType(type)); this.pasteCanvas(image); return; }
        }
      }
    } catch (error) { /* not allowed: fall back to the editor's own copy */ }
    this.pasteInternal();
  }
  clipboardEvent(event, kind) {
    if (!this.ui) return;
    if (event.target && event.target.closest && event.target.closest('input,textarea') ) { event.stopImmediatePropagation(); return; }
    if (document.querySelector('.dialog-cover')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (kind === 'copy' || kind === 'cut') {
      const piece = this.copySelection();
      if (piece && event.clipboardData) { /* a picture cannot be put in a copy event in every browser: written below */ }
      if (piece) this.copyToSystem(piece);
      if (kind === 'cut') this.clearSelected('Cut');
      return;
    }
    const files = [...((event.clipboardData && event.clipboardData.files) || [])].filter(file => file.type.startsWith('image/'));
    if (files.length) { imageFromFile(files[0]).then(image => this.pasteCanvas(image)).catch(() => this.pasteInternal()); return; }
    this.pasteInternal();
  }
  clearSelected(label = 'Delete') {
    const ctx = context(this.layer.canvas);
    if (this.selection) { ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.drawImage(this.selection, 0, 0); ctx.restore(); } else ctx.clearRect(0, 0, this.width, this.height);
    this.touch();
    this.pushState(label, 'trash');
  }
  async drop(event) {
    event.preventDefault();
    event.stopPropagation();
    const files = [...((event.dataTransfer && event.dataTransfer.files) || [])].filter(file => file.type.startsWith('image/'));
    for (const file of files) { try { this.pasteCanvas(await imageFromFile(file), null, null, file.name.replace(/\.[^.]+$/, '') || 'Picture'); } catch (error) { toast(`${file.name} could not be read.`, { tone: 'bad' }); } }
  }

  // ---- keys ------------------------------------------------------------------------------------------------------
  keyDown(event) {
    if (!this.ui) return;
    if (document.querySelector('.dialog-cover') || hasPopover()) return;
    const field = event.target && event.target.closest && event.target.closest('input,textarea,select,[contenteditable]');
    // Typing in a field of the editor (the words of the Text tool, a size): the field has it.
    if (field && this.ui.root.contains(field)) { if (event.key === 'Escape' && field.matches('input,select')) { field.blur(); this.ui.screen.focus(); event.preventDefault(); } return; }
    event.stopPropagation();
    if (event.key === ' ' || event.code === 'Space') { event.preventDefault(); if (!this.spaceHand) { this.spaceHand = true; this.cursor(); this.queue(); } return; }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (this.gesture) { this.cancelGesture(); this.queue(); return; }
      if (this.polygon) { this.cancelPolygon(); return; }
      if (this.cropBox) { this.cancelCrop(); return; }
      if (this.selection) { this.run('deselect'); return; }
      this.cancel();
      return;
    }
    if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) {
      if (this.cropBox) { event.preventDefault(); this.applyCrop(); return; }
      if (this.polygon) { event.preventDefault(); this.closePolygon(); return; }
    }
    if (this.opts.tool === 'move' && /^Arrow/.test(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      this.nudge(event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0, event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0);
      return;
    }
    const combo = core.comboOf(event, isMac);
    if (!combo) return;
    const id = this.keys.get(combo);
    if (!id) { if (combo.startsWith('mod+') && !['mod+r', 'mod+shift+r', 'mod+w', 'mod+q'].includes(combo)) event.preventDefault(); return; }
    // The browser raises the clipboard events itself, with what was copied elsewhere.
    if (['copy', 'cut', 'paste'].includes(id) && ['mod+c', 'mod+x', 'mod+v'].includes(combo)) return;
    event.preventDefault();
    if (this.gesture) return;
    this.runItem(id);
  }
  keyUp(event) { if (!this.ui) return; if ((event.key === ' ' || event.code === 'Space') && this.spaceHand) { this.spaceHand = false; this.cursor(); this.queue(); } }

  // ---- actions ------------------------------------------------------------------------------------------------------
  run(id) {
    if (!this.can(id)) return;
    closePopovers();
    const selection = this.selection;
    switch (id) {
      case 'undo': this.goTo(this.at - 1); break;
      case 'redo': this.goTo(this.at + 1); break;
      case 'cut': { const piece = this.copySelection(); if (piece) { this.copyToSystem(piece); this.clearSelected('Cut'); } break; }
      case 'copy': { const piece = this.copySelection(); if (piece) { this.copyToSystem(piece); toast('Copied.'); } break; }
      case 'paste': this.pasteFromSystem(); break;
      case 'clear': this.clearSelected(); break;
      case 'fillSelection': this.fillWith(this.opts.fg, 'Fill with foreground'); break;
      case 'fillBackground': this.fillWith(this.opts.bg, 'Fill with background'); break;
      case 'strokeSelection': {
        const ctx = context(this.layer.canvas);
        ctx.save(); ctx.strokeStyle = this.opts.fg; ctx.lineWidth = Math.max(1, Math.min(50, this.opts.size / 4)); ctx.lineJoin = 'round'; ctx.stroke(this.edges); ctx.restore();
        this.touch(); this.pushState('Outline', 'outline'); break;
      }
      case 'swapColours': { const { fg, bg } = this.opts; this.opts.fg = bg; this.opts.bg = fg; this.saveOptions(); if (this.paintSwatches) this.paintSwatches(); break; }
      case 'defaultColours': this.opts.fg = '#000000'; this.opts.bg = '#ffffff'; this.saveOptions(); if (this.paintSwatches) this.paintSwatches(); break;
      case 'brushSmaller': case 'brushBigger': { const size = this.opts.size; const step = size < 10 ? 1 : size < 50 ? 5 : size < 100 ? 10 : 25; this.option('size', Math.max(1, Math.min(500, size + (id === 'brushBigger' ? step : -step)))); this.renderOptions(); break; }
      case 'selectAll': { const all = canvasOf(this.width, this.height); const ctx = context(all); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, this.width, this.height); this.setSelection(all); this.pushState('Select all', 'marquee'); break; }
      case 'deselect': this.setSelection(null); this.pushState('Deselect', 'deselect'); break;
      case 'reselect': this.setSelection(this.lastSelection, { remember: false }); this.pushState('Reselect', 'marquee'); break;
      case 'invertSelection': { const next = canvasOf(this.width, this.height); const ctx = context(next); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, this.width, this.height); ctx.globalCompositeOperation = 'destination-out'; ctx.drawImage(selection, 0, 0); this.setSelection(next); this.pushState('Invert selection', 'invert-selection'); break; }
      case 'featherSelection': this.askFeather(); break;
      case 'growSelection': { const mask = core.growMask(alphaOf(selection), this.width, this.height, 1); this.setSelection(maskCanvas(mask, this.width, this.height)); this.pushState('Expand selection', 'marquee'); break; }
      case 'selectLayer': { const mask = alphaOf(this.layer.canvas); this.setSelection(maskCanvas(mask, this.width, this.height)); if (!this.selection) toast('That layer is completely clear.'); this.pushState('Select layer pixels', 'layers'); break; }
      case 'newLayer': this.addLayer(this.layerName('Layer')); this.flatDirty = true; this.pushState('New layer', 'new-layer'); break;
      case 'duplicateLayer': {
        const source = this.layer;
        const copy = this.addLayer(selection ? this.layerName('Layer via copy') : `${source.name} copy`);
        context(copy.canvas).drawImage(selection ? this.selectedPixels(source) : source.canvas, 0, 0);
        copy.opacity = selection ? 1 : source.opacity; copy.blend = selection ? 'source-over' : source.blend;
        this.touch(copy); this.pushState(selection ? 'Layer via copy' : 'Duplicate layer', 'duplicate'); break;
      }
      case 'deleteLayer': this.layers.splice(this.active, 1); this.active = Math.max(0, Math.min(this.active, this.layers.length - 1)); this.flatDirty = true; this.pushState('Delete layer', 'trash'); this.queue(); break;
      case 'mergeDown': {
        const top = this.layer; const below = this.layers[this.active - 1];
        const ctx = context(below.canvas);
        // The layer below takes in the one above as it looks now, then keeps its own opacity at full.
        const merged = canvasOf(this.width, this.height); const m = context(merged);
        m.globalAlpha = below.opacity; m.drawImage(below.canvas, 0, 0); m.globalAlpha = top.visible ? top.opacity : 0; m.globalCompositeOperation = top.blend; m.drawImage(top.canvas, 0, 0);
        ctx.clearRect(0, 0, this.width, this.height); ctx.drawImage(merged, 0, 0);
        below.opacity = 1; below.blend = 'source-over';
        this.layers.splice(this.active, 1); this.active -= 1;
        this.touch(below); this.pushState('Merge down', 'merge'); break;
      }
      case 'flatten': {
        const flat = copyOf(this.renderFlat(true));
        const layer = this.makeLayer('Background'); context(layer.canvas).drawImage(flat, 0, 0);
        this.layers = [layer]; this.active = 0; this.touch(layer); this.pushState('Flatten', 'flatten'); break;
      }
      case 'layerUp': case 'layerDown': {
        const to = this.active + (id === 'layerUp' ? 1 : -1);
        const [layer] = this.layers.splice(this.active, 1); this.layers.splice(to, 0, layer); this.active = to;
        this.flatDirty = true; this.pushState(id === 'layerUp' ? 'Bring forward' : 'Send backward', 'layers'); this.queue(); break;
      }
      case 'flipLayer': { const layer = this.layer; const next = canvasOf(this.width, this.height); const ctx = context(next); ctx.translate(this.width, 0); ctx.scale(-1, 1); ctx.drawImage(layer.canvas, 0, 0); layer.canvas = next; this.touch(layer); this.pushState('Flip layer', 'flip-across'); break; }
      case 'imageSize': this.askImageSize(); break;
      case 'canvasSize': this.askCanvasSize(); break;
      case 'cropToSelection': { const box = core.maskBounds(alphaOf(selection), this.width, this.height, 128); if (box) this.cropTo(box, 'Crop to selection'); break; }
      case 'trim': { const box = core.opaqueBounds(pixelsOf(this.renderFlat(true)).data, this.width, this.height); if (!box) toast('The picture is completely clear.'); else if (box.width === this.width && box.height === this.height) toast('There are no clear edges to trim.'); else this.cropTo(box, 'Trim'); break; }
      case 'rotateRight': this.rotate(true); break;
      case 'rotateLeft': this.rotate(false); break;
      case 'flipAcross': this.flip(true); break;
      case 'flipDown': this.flip(false); break;
      case 'brightness': this.adjust('Brightness and contrast…', [['brightness', 'Brightness', -100, 100, 0, ''], ['contrast', 'Contrast', -100, 100, 0, '']], (data, w, hh, v) => core.brightnessContrast(data, v.brightness, v.contrast), 'sun'); break;
      case 'hue': this.adjust('Hue and saturation…', [['hue', 'Hue', -180, 180, 0, '°'], ['saturation', 'Saturation', -100, 100, 0, ''], ['lightness', 'Lightness', -100, 100, 0, '']], (data, w, hh, v) => core.hueSaturation(data, v.hue, v.saturation, v.lightness), 'palette'); break;
      case 'levels': this.adjust('Levels…', [['black', 'Black point', 0, 254, 0, ''], ['white', 'White point', 1, 255, 255, ''], ['gamma', 'Midtones', 10, 300, 100, '%']], (data, w, hh, v) => core.levels(data, v.black, Math.max(v.black + 1, v.white), v.gamma / 100), 'adjust'); break;
      case 'threshold': this.adjust('Threshold…', [['level', 'Level', 1, 255, 128, '']], (data, w, hh, v) => core.threshold(data, v.level), 'adjust'); break;
      case 'posterise': this.adjust('Posterise…', [['levels', 'Shades', 2, 32, 4, '']], (data, w, hh, v) => core.posterise(data, v.levels), 'palette'); break;
      case 'blurFilter': this.adjust('Blur…', [['radius', 'Radius', 0, 40, 4, ' px']], (data, w, hh, v) => core.boxBlur(data, w, hh, v.radius / 2, 3), 'blur-tool'); break;
      case 'sharpenFilter': this.adjust('Sharpen…', [['amount', 'Amount', 0, 300, 80, '%'], ['radius', 'Radius', 1, 6, 1, ' px']], (data, w, hh, v) => core.sharpen(data, w, hh, v.amount / 100, v.radius), 'sharpen-tool'); break;
      case 'noise': this.adjust('Add noise…', [['amount', 'Amount', 0, 100, 20, '']], (data, w, hh, v) => core.addNoise(data, v.amount, 7), 'grid'); break;
      case 'autoContrast': this.instant('Auto contrast', 'adjust', data => core.autoContrast(data)); break;
      case 'greys': this.instant('Black and white', 'greyscale', data => core.greys(data)); break;
      case 'invertColours': this.instant('Invert colours', 'invert-colours', data => core.invert(data)); break;
      case 'placePicture': chooseFiles('image/*').then(async ([file]) => { if (!file) return; try { this.pasteCanvas(await imageFromFile(file), null, null, file.name.replace(/\.[^.]+$/, '') || 'Picture'); } catch (error) { toast('That picture could not be read.', { tone: 'bad' }); } }); break;
      case 'downloadPng': blobOf(this.renderFlat(true)).then(blob => download(blob, `${this.name}.png`)); break;
      case 'downloadJpeg': { const node = canvasOf(this.width, this.height); const ctx = context(node); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, this.width, this.height); ctx.drawImage(this.renderFlat(true), 0, 0); blobOf(node, 'image/jpeg', 0.9).then(blob => download(blob, `${this.name}.jpg`)); break; }
      case 'snapshot': { const state = this.capture(`Snapshot ${this.snapshots.length + 1}`, 'camera'); this.snapshots.push(state); this.renderHistory(); toast(`${state.label} kept. Click it in History to come back to it.`); break; }
      case 'zoomIn': this.zoomStep(1); break;
      case 'zoomOut': this.zoomStep(-1); break;
      case 'zoomFit': this.fit(); break;
      case 'zoomActual': this.zoomTo(1); break;
      case 'toggleGrid': this.option('grid', !this.opts.grid); toast(this.opts.grid ? 'The pixel grid shows from 800% zoom.' : 'Pixel grid off.'); break;
      case 'customise': this.customise(); break;
      case 'apply': this.apply(); break;
      default: break;
    }
  }
  async askFeather() {
    let radius = 4;
    const answer = await dialog({ title: 'Feather selection', content: h('div', { className: 'pe-form' }, field('Radius', numberField({ label: 'Feather radius', unit: 'px', value: radius, min: 0.5, max: 250, places: 1, onChange: value => { radius = value; } }))), actions: [{ label: 'Cancel', value: false }, { label: 'Feather', value: true, primary: true }] }).done;
    if (!answer || !this.selection) return;
    const next = canvasOf(this.width, this.height);
    const ctx = context(next);
    if (hasCanvasFilter) { ctx.filter = `blur(${radius / 2}px)`; ctx.drawImage(this.selection, 0, 0); } else { ctx.drawImage(this.selection, 0, 0); const image = pixelsOf(next); core.boxBlur(image.data, this.width, this.height, Math.max(1, Math.round(radius / 3)), 3); ctx.putImageData(image, 0, 0); }
    this.setSelection(next);
    this.pushState('Feather', 'feather');
  }
}

// For checks: a picture's pixels, flattened, as RGBA.
export function picturePixels(editor) { return pixelsOf(editor.renderFlat(true)); }
