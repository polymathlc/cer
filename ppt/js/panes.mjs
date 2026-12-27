// Polymath Slides: the lists and panels round the slide.

import { h, button, menu, popover, numberField, field, select, checkbox, slider, segmented, colourPicker, cssOf, keepFocus, closePopovers } from './ui.mjs';
import { icon } from './icons.mjs';
import { finishLayout } from './render.mjs';
import { shapesIn, shapeId, shapeName, drawingProperties, isHidden, placeholderOf, allShapes } from './deck.mjs';
import { readEffects, writeEffects, setEffectTiming, effectName, EFFECT_LIBRARY, addEffect, AnimationPlayer } from './animation.mjs';
import { readTransition } from './transition.mjs';
import { isCommented } from './comments.mjs';
import * as commands from './commands.mjs';
import { describeColor, rgbToHex } from './color.mjs';
import { propertiesOf } from './styles.mjs';
import { PATTERN_NAMES, patternPreview } from './paint.mjs';
import { AUTOFIT_GROUP, ORDER, FILL_GROUP } from './schema.mjs';
import { element } from './xml.mjs';
import { tableOf } from './table.mjs';
import { ChartModel, setChartTitle, setChartLegend, setChartLabels, chartHasLabels } from './chart.mjs';
import { round, toEmu } from './units.mjs';

const CM = 360000;

// ---------------------------------------------------------------------------
// The slide list, and the sorter, which is the same list spread out
// ---------------------------------------------------------------------------
export class SlideList {
  constructor(app, host, { size = 164, sorter = false } = {}) {
    Object.assign(this, { app, host, size, sorter });
    this.items = new Map();
    this.folded = new Set();
    this.stale = new Set();
    this.watcher = new IntersectionObserver(entries => { for (const entry of entries) { const item = entry.target.item; item.near = entry.isIntersecting; if (item.near) this.draw(item); else this.clear(item); } }, { root: host, rootMargin: '600px 0px' });
    host.tabIndex = 0;
    host.setAttribute('role', 'listbox');
    host.setAttribute('aria-multiselectable', 'true');
    host.setAttribute('aria-label', 'Slides');
    host.addEventListener('pointerdown', event => this.press(event));
    host.addEventListener('dblclick', event => { const item = this.itemAt(event.target); if (item && sorter) app.setView('normal'); });
    host.addEventListener('contextmenu', event => { event.preventDefault(); const item = this.itemAt(event.target); if (item && !app.slideSelection.includes(item.part)) app.chooseSlides([item.part], item.part); app.slideMenu(event, item); });
    host.addEventListener('keydown', event => this.key(event));
  }
  resize(times) { this.size = Math.max(110, Math.min(520, this.size * times)); this.items.clear(); this.rebuild(); this.showSelection({ scroll: true }); }
  // What is listed: the slides, or in master view the masters with their layouts.
  get entries() {
    const { deck } = this.app;
    if (this.app.view === 'master') return deck.masters.flatMap(master => [{ part: master, label: '', master: true }, ...deck.layoutsOf(master).map(layout => ({ part: layout, label: deck.layoutName(layout), layout: true }))]);
    return deck.slides.map((slide, index) => ({ part: slide.part, id: slide.id, label: String(index + 1), index }));
  }
  rebuild() {
    const { app } = this;
    const { deck } = app;
    const ratio = deck.slideSize.height / deck.slideSize.width;
    const nodes = [];
    const kept = new Set();
    const entries = this.entries;
    const sections = app.view === 'master' ? [] : deck.sections;
    const make = entry => {
      let item = this.items.get(entry.part);
      if (!item) {
        const thumb = h('div', { className: 'thumb' });
        const node = h('div', { className: 'slide-item', role: 'option' }, h('div', { className: 'slide-side' }, h('span', { className: 'slide-number' }), h('span', { className: 'slide-marks' })), thumb);
        item = { part: entry.part, node, thumb, near: false, scale: 0 };
        node.item = item;
        this.items.set(entry.part, item);
        this.watcher.observe(node);
      }
      kept.add(entry.part);
      const width = entry.layout ? this.size - 22 : this.size;
      item.scale = width / (deck.slideSize.width / 9525);
      item.node.classList.toggle('is-layout', Boolean(entry.layout));
      item.node.title = entry.layout || entry.master ? entry.label || 'Slide master' : '';
      Object.assign(item.thumb.style, { width: `${width}px`, height: `${Math.round(width * ratio)}px` });
      item.node.querySelector('.slide-number').textContent = entry.layout || entry.master ? '' : entry.label;
      this.mark(item);
      return item.node;
    };
    if (!sections.length) nodes.push(...entries.map(make));
    else {
      const byId = new Map(entries.map(entry => [entry.id, entry]));
      const placed = new Set();
      sections.forEach((section, index) => {
        const folded = this.folded.has(section.id);
        const head = h('div', { className: 'section-head', dataset: { section: index } }, button({ icon: folded ? 'chevron-right' : 'chevron-down', title: folded ? 'Open section' : 'Fold section', className: 'quiet small', onClick: () => { if (folded) this.folded.delete(section.id); else this.folded.add(section.id); this.rebuild(); } }), h('span', null, section.name), h('small', null, String(section.slideIds.length)));
        head.addEventListener('contextmenu', event => { event.preventDefault(); event.stopPropagation(); app.sectionMenu(event, section); });
        head.addEventListener('dblclick', () => app.renameSection(section));
        nodes.push(head);
        for (const id of section.slideIds) { const entry = byId.get(id); if (entry) { placed.add(id); if (!folded) nodes.push(make(entry)); else kept.add(entry.part); } }
      });
      for (const entry of entries) if (!placed.has(entry.id)) nodes.push(make(entry));
    }
    for (const [part, item] of this.items) if (!kept.has(part)) { this.watcher.unobserve(item.node); this.items.delete(part); }
    this.host.replaceChildren(...nodes);
    if (!entries.length) this.host.append(h('div', { className: 'empty-list' }, h('p', null, 'No slides yet'), button({ label: 'New slide', icon: 'plus', className: 'plain', onClick: () => app.run('newSlide') })));
    this.showSelection();
  }
  mark(item) {
    const { deck } = this.app;
    const isSlide = deck.kindOf(item.part) === 'slide';
    const hidden = isSlide && deck.isHiddenSlide(item.part);
    item.node.classList.toggle('is-hidden', hidden);
    const marks = [];
    if (isSlide) { if (readTransition(item.part.root).type !== 'none' || readEffects(item.part.root).length) marks.push(`<i title="Has motion">${icon('star', 13)}</i>`); if (hidden) marks.push(`<i title="Hidden slide">${icon('hide', 13)}</i>`); if (isCommented(item.part)) marks.push(`<i title="Has comments">${icon('comment', 13)}</i>`); }
    item.node.querySelector('.slide-marks').innerHTML = marks.join('');
  }
  draw(item) {
    if (item.drawn && !this.stale.has(item.part)) return;
    this.stale.delete(item.part);
    const view = this.app.renderer.render(item.part, this.app.view === 'master' ? 'edit' : 'thumb');
    view.element.dataset.mode = 'thumb';
    view.element.style.transform = `scale(${item.scale})`;
    view.element.style.transformOrigin = '0 0';
    item.thumb.replaceChildren(view.element);
    finishLayout(view.element);
    item.drawn = true;
  }
  clear(item) { item.thumb.replaceChildren(); item.drawn = false; }
  update(parts) {
    const { deck } = this.app;
    const shared = [...parts].some(part => deck.kindOf(part) !== 'slide' && !/notes|comment|\/authors/i.test(part.name));
    for (const item of this.items.values()) if (shared || parts.has(item.part)) { this.stale.add(item.part); this.mark(item); }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { for (const item of this.items.values()) if (item.near && this.stale.has(item.part)) this.draw(item); }, 160);
  }
  showSelection({ scroll = false } = {}) {
    for (const item of this.items.values()) { const chosen = this.app.slideSelection.includes(item.part); item.node.setAttribute('aria-selected', String(chosen)); item.node.classList.toggle('is-current', item.part === this.app.part); }
    const current = this.items.get(this.app.part);
    if (scroll && current && current.node.isConnected) current.node.scrollIntoView({ block: 'nearest' });
  }
  itemAt(target) { const node = target.closest('.slide-item'); return node ? node.item : null; }
  press(event) {
    if (event.button !== 0 || event.target.closest('button,.section-head')) return;
    const { app } = this;
    const item = this.itemAt(event.target);
    this.host.focus({ preventScroll: true });
    if (!item) return;
    const parts = this.entries.map(entry => entry.part);
    if (event.shiftKey) { const from = parts.indexOf(app.part); const to = parts.indexOf(item.part); app.chooseSlides(parts.slice(Math.min(from, to), Math.max(from, to) + 1), app.part); return; }
    if (event.metaKey || event.ctrlKey) { const next = app.slideSelection.includes(item.part) ? app.slideSelection.filter(part => part !== item.part) : [...app.slideSelection, item.part]; app.chooseSlides(next.length ? next : [item.part], next.length ? next[next.length - 1] : item.part); return; }
    const already = app.slideSelection.includes(item.part);
    if (!already) app.chooseSlides([item.part], item.part);
    if (app.view === 'master') { if (already) app.chooseSlides([item.part], item.part); return; }
    // Dragging puts the chosen slides somewhere else.
    const start = { x: event.clientX, y: event.clientY };
    let line = null;
    let index = null;
    const move = now => {
      if (!line && Math.hypot(now.clientX - start.x, now.clientY - start.y) < 6) return;
      if (!line) { line = h('div', { className: 'drop-line' }); this.host.append(line); this.host.classList.add('is-dragging'); }
      const bounds = this.host.getBoundingClientRect();
      if (now.clientY < bounds.top + 40) this.host.scrollTop -= 12;
      if (now.clientY > bounds.bottom - 40) this.host.scrollTop += 12;
      const nodes = [...this.host.querySelectorAll('.slide-item')];
      let best = null;
      for (const node of nodes) {
        const box = node.getBoundingClientRect();
        const after = this.sorter ? now.clientX > box.left + box.width / 2 : now.clientY > box.top + box.height / 2;
        const distance = this.sorter ? Math.hypot(now.clientX - box.left - box.width / 2, now.clientY - box.top - box.height / 2) : Math.abs(now.clientY - box.top - box.height / 2);
        if (!best || distance < best.distance) best = { node, box, after, distance };
      }
      if (!best) return;
      index = parts.indexOf(best.node.item.part) + (best.after ? 1 : 0);
      Object.assign(line.style, this.sorter ? { left: `${(best.after ? best.box.right + 6 : best.box.left - 8) - bounds.left + this.host.scrollLeft}px`, top: `${best.box.top - bounds.top + this.host.scrollTop}px`, width: '3px', height: `${best.box.height}px` } : { left: '34px', right: '12px', top: `${(best.after ? best.box.bottom + 2 : best.box.top - 3) - bounds.top + this.host.scrollTop}px`, height: '3px', width: '' });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      this.host.classList.remove('is-dragging');
      if (line) { line.remove(); if (index !== null) app.deck.moveSlides(app.slideSelection, index); } else if (already) app.chooseSlides([item.part], item.part);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }
  key(event) {
    const { app } = this;
    const command = event.metaKey || event.ctrlKey;
    const parts = this.entries.map(entry => entry.part);
    const at = parts.indexOf(app.part);
    const columns = this.sorter ? Math.max(1, Math.floor((this.host.clientWidth - 20) / (this.size + 40))) : 1;
    const step = { ArrowDown: columns, ArrowUp: -columns, ArrowRight: this.sorter ? 1 : columns, ArrowLeft: this.sorter ? -1 : -columns, PageDown: 5, PageUp: -5 }[event.key];
    const go = index => { event.preventDefault(); const next = parts[Math.max(0, Math.min(parts.length - 1, index))]; if (next) { app.chooseSlides(event.shiftKey ? [...new Set([...app.slideSelection, next])] : [next], next); this.showSelection({ scroll: true }); } };
    if (step && command && event.key.startsWith('Arrow') && app.view !== 'master') { event.preventDefault(); app.moveSlide(step); return; }
    if (step) go(at + step);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(parts.length - 1);
    else if (event.key === 'Enter') { event.preventDefault(); if (this.sorter) app.setView('normal'); else app.run('newSlide'); } else if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); app.run('deleteSlide'); } else if (command && event.key.toLowerCase() === 'a') { event.preventDefault(); event.stopPropagation(); app.chooseSlides(parts, app.part || parts[0]); }
  }
}

// ---------------------------------------------------------------------------
// The panel on the right
// ---------------------------------------------------------------------------
const section = (title, content, { open = true, key = title } = {}) => {
  const state = section.state || (section.state = new Map());
  const shown = state.has(key) ? state.get(key) : open;
  const body = h('div', { className: 'panel-body' }, content);
  const node = h('details', { className: 'panel-section', open: shown }, h('summary', null, title, h('i', { html: icon('chevron-down', 16) })), body);
  node.addEventListener('toggle', () => state.set(key, node.open));
  return node;
};
const row = (...children) => h('div', { className: 'panel-row' }, children);

export class FormatPane {
  constructor(app, host) { this.app = app; this.host = host; }
  get title() { const kind = this.app.editor.single ? this.app.editor.kindOf(this.app.editor.single) : null; return { picture: 'Format picture', table: 'Format table', chart: 'Format chart', line: 'Format line', group: 'Format group', media: 'Format video' }[kind] || (this.app.editor.selection.length ? 'Format shape' : 'Slide background'); }
  // Rebuilt when something else is chosen; otherwise only the values are brought up to date.
  refresh(force = false) {
    const { editor } = this.app;
    if (!editor.view) return;
    const { selection } = editor;
    const signature = `${editor.part.name}|${selection.map(shape => `${shape.name}${shapeId(shape)}`).join()}|${this.look()}`;
    if (!force && this.host.contains(document.activeElement) && document.activeElement.matches('input,select') && this.signatureBase === signature.split('|').slice(0, 2).join('|')) { for (const update of this.updates) update(); return; }
    if (!force && signature === this.signature) { for (const update of this.updates) update(); return; }
    this.signature = signature;
    this.signatureBase = signature.split('|').slice(0, 2).join('|');
    this.updates = [];
    const scroll = this.host.scrollTop;
    this.host.replaceChildren(...(selection.length ? this.forShapes(selection) : this.forSlide()));
    this.host.scrollTop = scroll;
  }
  // The parts of the look that decide which controls are shown.
  look() {
    const { editor } = this.app;
    const { selection } = editor;
    if (!selection.length) { const { fill } = editor.view.context.background(); return fill.kind; }
    const [shape] = selection;
    if (shape.name === 'p:grpSp' || shape.name === 'p:graphicFrame') return shape.name;
    const { context } = editor.view;
    const effects = context.effects(shape);
    return [context.fill(shape).kind, context.fill(shape).path || '', (context.fill(shape).stops || []).length, context.line(shape).fill.kind, ...Object.keys(effects)].join();
  }
  colourButton(title, read, apply, options = {}) {
    const { editor } = this.app;
    const colors = () => editor.view.context.colors;
    const chip = h('i', { className: 'colour-chip' });
    const node = h('button', { type: 'button', className: 'btn colour-button', title, 'aria-label': title, 'aria-haspopup': 'true', onmousedown: keepFocus, onclick: () => popover(node, colourPicker({ colors: colors(), current: read.description ? read.description() : null, onPick: (description, { live }) => { apply(description, live); show(); }, ...options }), { label: title }) }, chip);
    node.insertAdjacentHTML('beforeend', '<svg class="caret" width="8" height="8" viewBox="0 0 8 8"><path d="M1 2.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>');
    const show = () => { const color = read(); chip.style.background = color ? `rgba(${Math.round(color.r)},${Math.round(color.g)},${Math.round(color.b)},${color.a === undefined ? 1 : color.a})` : ''; chip.classList.toggle('is-none', !color); };
    show();
    this.updates.push(show);
    return node;
  }
  fillControls({ read, apply, node, allowPicture = true }) {
    const { app } = this;
    const { editor } = app;
    const fill = read();
    const kinds = [['none', 'No fill'], ['solid', 'Solid colour'], ['gradient', 'Gradient'], ['pattern', 'Pattern'], ...(allowPicture ? [['picture', 'Picture']] : [])];
    const { context } = editor.view;
    const plain = fill.kind === 'solid' ? describeColor(node() && node().child('a:solidFill')) || asHex(fill.color) : { scheme: 'accent1' };
    const change = async kind => {
      if (kind === 'none') apply({ kind: 'none' });
      if (kind === 'solid') apply({ kind: 'solid', color: plain });
      if (kind === 'gradient') apply({ kind: 'gradient', type: 'linear', angle: 90, stops: [{ position: 0, color: { ...plain, lumMod: 60000, lumOff: 40000 } }, { position: 1, color: plain }] });
      if (kind === 'pattern') apply({ kind: 'pattern', preset: 'ltUpDiag', foreground: plain, background: { scheme: 'bg1' } });
      if (kind === 'picture') { const picture = await app.choosePicture(); if (picture) apply({ kind: 'picture', picture }); }
      this.refresh(true);
    };
    const items = [field('Fill', select(kinds, fill.kind, change, { label: 'Fill' }))];
    if (fill.kind === 'solid') {
      const current = () => read().color;
      current.description = () => describeColor(node() && node().child('a:solidFill')) || asHex(read().color);
      items.push(field('Colour', this.colourButton('Fill colour', current, (color, live) => apply({ kind: 'solid', color: { ...color, alpha: alphaOf(read()) } }, live ? 'fill' : null))));
      items.push(this.track(slider({ label: 'Transparency', value: 100 - (fill.color.a === undefined ? 1 : fill.color.a) * 100, onInput: value => apply({ kind: 'solid', color: { ...current.description(), alpha: Math.round((100 - value) * 1000) } }, 'fill-alpha') }), () => 100 - (read().color ? (read().color.a === undefined ? 1 : read().color.a) * 100 : 0)));
    }
    if (fill.kind === 'gradient') items.push(...this.gradientControls({ read, apply, node }));
    if (fill.kind === 'pattern') {
      const parts = () => { const source = node() && node().child('a:pattFill'); return { kind: 'pattern', preset: read().preset, foreground: describeColor(source && source.child('a:fgClr')) || asHex(read().foreground), background: describeColor(source && source.child('a:bgClr')) || asHex(read().background) }; };
      items.push(h('div', { className: 'patterns' }, PATTERN_NAMES.map(name => h('button', { type: 'button', title: name, 'aria-label': name, 'aria-pressed': String(name === fill.preset), onmousedown: keepFocus, style: { backgroundImage: patternPreview(name, `#${rgbToHex(fill.foreground)}`, `#${rgbToHex(fill.background)}`) }, onclick: () => { apply({ ...parts(), preset: name }); this.refresh(true); } }))));
      items.push(field('Lines', this.colourButton('Pattern lines', () => read().foreground, color => { apply({ ...parts(), foreground: color }); this.refresh(true); })), field('Behind', this.colourButton('Pattern background', () => read().background, color => { apply({ ...parts(), background: color }); this.refresh(true); })));
    }
    if (fill.kind === 'picture') items.push(row(button({ label: 'Change picture', icon: 'picture', className: 'plain', onClick: () => change('picture') })));
    void context;
    return items;
  }
  gradientControls({ read, apply, node }) {
    const source = () => node() && node().child('a:gradFill');
    const now = () => {
      const fill = read();
      const list = source() && source().child('a:gsLst') ? source().child('a:gsLst').all('a:gs').slice().sort((a, b) => a.number('pos') - b.number('pos')) : [];
      return { kind: 'gradient', type: fill.path || 'linear', angle: fill.angle, focus: fill.path ? fill.focus : undefined, stops: fill.stops.map((stop, index) => ({ position: stop.position, color: (list[index] && describeColor(list[index])) || asHex(stop.color) })) };
    };
    const fill = read();
    this.stop = Math.min(this.stop || 0, fill.stops.length - 1);
    const css = stops => `linear-gradient(90deg,${stops.map(stop => `rgba(${Math.round(stop.color.r)},${Math.round(stop.color.g)},${Math.round(stop.color.b)},${stop.color.a === undefined ? 1 : stop.color.a}) ${stop.position * 100}%`).join(',')})`;
    const bar = h('div', { className: 'stops', title: 'Click to add a colour' });
    const paint = () => { bar.style.background = css(read().stops); };
    const stops = fill.stops.map((stop, index) => { const mark = h('button', { type: 'button', className: `stop${index === this.stop ? ' is-chosen' : ''}`, 'aria-label': `Colour ${index + 1}`, style: { left: `${stop.position * 100}%`, background: `#${rgbToHex(stop.color)}` }, onmousedown: keepFocus }); mark.addEventListener('pointerdown', event => { event.stopPropagation(); this.stop = index; const box = bar.getBoundingClientRect(); const base = now(); let moved = false; const move = next => { moved = true; base.stops[index].position = Math.max(0, Math.min(1, (next.clientX - box.left) / box.width)); mark.style.left = `${base.stops[index].position * 100}%`; apply(base, 'stop'); paint(); }; const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); if (!moved) this.refresh(true); else { const position = base.stops[index].position; this.stop = base.stops.map(item => item.position).sort((a, b) => a - b).indexOf(position); this.refresh(true); } }; window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); }); return mark; });
    paint();
    bar.append(...stops);
    bar.addEventListener('pointerdown', event => { const box = bar.getBoundingClientRect(); const position = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)); const base = now(); const nearest = base.stops.reduce((best, stop) => (Math.abs(stop.position - position) < Math.abs(best.position - position) ? stop : best)); base.stops.push({ position, color: { ...nearest.color } }); base.stops.sort((a, b) => a.position - b.position); this.stop = base.stops.findIndex(stop => stop.position === position); apply(base); this.refresh(true); });
    const chosen = () => read().stops[this.stop] || read().stops[0];
    const colour = () => chosen().color;
    colour.description = () => now().stops[this.stop].color;
    const items = [
      field('Style', select([['linear', 'Straight'], ['circle', 'Round'], ['rect', 'Square'], ['shape', 'Follows the shape']], fill.path || 'linear', type => { apply({ ...now(), type, focus: undefined }); this.refresh(true); }, { label: 'Gradient style' })), bar,
      field('Colour', this.colourButton('Gradient colour', colour, color => { const base = now(); base.stops[this.stop].color = color; apply(base); this.refresh(true); })),
      this.track(slider({ label: 'Transparency', value: 100 - (chosen().color.a === undefined ? 1 : chosen().color.a) * 100, onInput: value => { const base = now(); base.stops[this.stop].color = { ...base.stops[this.stop].color, alpha: Math.round((100 - value) * 1000) }; apply(base, 'stop-alpha'); paint(); } }), () => 100 - (chosen().color.a === undefined ? 1 : chosen().color.a) * 100),
    ];
    if (fill.stops.length > 2) items.push(row(button({ label: 'Remove this colour', icon: 'trash', className: 'plain', onClick: () => { const base = now(); base.stops.splice(this.stop, 1); this.stop = 0; apply(base); this.refresh(true); } })));
    if (!fill.path) items.push(field('Angle', this.track(numberField({ label: 'Gradient angle', unit: '°', value: fill.angle, min: 0, max: 360, step: 15, places: 0, onChange: angle => apply({ ...now(), angle }) }), () => read().angle)));
    return items;
  }
  track(control, read) { this.updates.push(() => control.set(read())); return control; }

  forSlide() {
    const { app } = this;
    const { editor } = app;
    const { deck } = app;
    const node = () => { const holder = editor.part.root.path('p:cSld/p:bg/p:bgPr'); return holder; };
    const read = () => editor.view.context.background().fill;
    const apply = (fill, merge = null) => deck.edit('Background', () => commands.setBackground(deck, editor.part, fill), { merge });
    const own = Boolean(editor.part.root.path('p:cSld/p:bg'));
    return [section('Background', [
      ...this.fillControls({ read, apply, node }),
      row(button({ label: 'Use on all slides', className: 'plain', onClick: () => app.backgroundToAll() }), own && deck.kindOf(editor.part) !== 'master' ? button({ label: 'Reset', className: 'plain', onClick: () => { deck.edit('Reset background', () => commands.setBackground(deck, editor.part, null)); this.refresh(true); } }) : null),
      deck.kindOf(editor.part) === 'slide' ? checkbox('Hide shapes from the layout', !editor.part.root.flag('showMasterSp', true), on => editor.change('Background shapes', () => editor.part.root.set('showMasterSp', on ? '0' : null))) : null,
    ])];
  }
  forShapes(selection) {
    const { editor } = this.app;
    const [shape] = selection;
    const kind = editor.kindOf(shape);
    const nodes = [];
    const { context } = editor.view;
    const styled = shape.name === 'p:sp' || shape.name === 'p:cxnSp' || shape.name === 'p:pic';
    const same = selection.filter(item => ['p:sp', 'p:cxnSp', 'p:pic', 'p:grpSp'].includes(item.name));
    if (kind === 'picture' || kind === 'media') nodes.push(this.pictureSection(shape));
    if (kind === 'chart') nodes.push(this.chartSection(shape));
    if (styled || shape.name === 'p:grpSp') {
      const lead = shape.name === 'p:grpSp' ? [...allShapes(shape)].find(item => item.name === 'p:sp') : shape;
      if (lead && shape.name !== 'p:cxnSp' && kind !== 'picture') nodes.push(section('Fill', this.fillControls({ read: () => context.fill(lead), node: () => propertiesOf(lead), apply: (fill, merge = null) => editor.editShapes('Fill', item => commands.setFill(editor.part, item, fill, editor.deck), { shapes: same, merge }) })));
      if (lead) nodes.push(section('Outline', this.lineControls(lead, same)));
      if (lead) nodes.push(section('Shadow and effects', this.effectControls(lead, same), { open: false }));
    }
    nodes.push(section('Size and position', this.sizeControls(shape), { open: kind !== 'shape' || selection.length > 1 }));
    if (shape.name === 'p:sp' && shape.child('p:txBody')) nodes.push(section('Text box', this.textControls(shape), { open: false }));
    nodes.push(section('Description', this.describeControls(shape), { open: false }));
    return nodes;
  }
  lineControls(lead, shapes) {
    const { editor } = this.app;
    const { context } = editor.view;
    const read = () => context.line(lead);
    const apply = (line, merge = null) => editor.editShapes('Outline', item => commands.setLine(editor.part, item, line), { shapes, merge });
    const line = read();
    const colour = () => (read().fill.kind === 'solid' ? read().fill.color : null);
    colour.description = () => { const own = propertiesOf(lead).child('a:ln'); return describeColor(own && own.child('a:solidFill')) || (read().fill.color ? asHex(read().fill.color) : null); };
    const items = [field('Line', select([['none', 'No line'], ['solid', 'Solid line']], line.fill.kind === 'none' ? 'none' : 'solid', kind => { apply({ fill: kind === 'none' ? { kind: 'none' } : { kind: 'solid', color: { scheme: 'tx1' } }, ...(kind === 'none' ? {} : { width: Math.max(read().width, 1) }) }); this.refresh(true); }, { label: 'Line' }))];
    if (line.fill.kind === 'none') return items;
    items.push(field('Colour', this.colourButton('Line colour', colour, (color, live) => apply({ fill: { kind: 'solid', color } }, live ? 'line' : null))));
    items.push(field('Width', this.track(numberField({ label: 'Line width', unit: 'pt', value: line.width * 0.75, min: 0, max: 200, step: 0.25, onChange: value => apply({ width: value / 0.75 }) }), () => read().width * 0.75)));
    items.push(field('Dash', select([['solid', 'Solid'], ['sysDot', 'Dots'], ['sysDash', 'Short dashes'], ['dash', 'Dashes'], ['dashDot', 'Dash dot'], ['lgDash', 'Long dashes'], ['lgDashDot', 'Long dash dot']], Array.isArray(line.dash) ? 'dash' : line.dash, dash => apply({ dash }), { label: 'Dash' })));
    items.push(field('Style', select([['sng', 'Single'], ['dbl', 'Double'], ['thickThin', 'Thick and thin'], ['thinThick', 'Thin and thick'], ['tri', 'Triple']], line.compound, compound => apply({ compound }), { label: 'Line style' })));
    const isLine = editor.kindOf(lead) === 'line' || Boolean(propertiesOf(lead).child('a:custGeom'));
    if (isLine) {
      const ends = [['none', 'None'], ['triangle', 'Arrow'], ['arrow', 'Open arrow'], ['stealth', 'Sharp arrow'], ['diamond', 'Diamond'], ['oval', 'Dot']];
      const sizes = [['sm', 'Small'], ['med', 'Medium'], ['lg', 'Large']];
      for (const [key, name] of [['head', 'Start'], ['tail', 'End']]) { const end = line[key]; items.push(field(name, select(ends, end ? end.type : 'none', type => { apply({ [key]: type === 'none' ? null : { type, width: end ? end.width : 'med', length: end ? end.length : 'med' } }); this.refresh(true); }, { label: `${name} of line` }))); if (end) items.push(field(`${name} size`, select(sizes, end.width, size => apply({ [key]: { ...end, width: size, length: size } }), { label: `${name} size` }))); }
    } else items.push(field('Corners', select([['round', 'Round'], ['bevel', 'Cut'], ['miter', 'Sharp']], line.join, join => apply({ join }), { label: 'Corners' })));
    return items;
  }
  effectControls(lead, shapes) {
    const { editor } = this.app;
    const { context } = editor.view;
    const read = () => context.effects(lead);
    const apply = (effects, merge = null) => editor.editShapes('Effects', item => commands.setEffects(editor.part, item, effects, context.effects(item)), { shapes, merge });
    const items = [];
    const effects = read();
    const toggle = (label, key, value) => checkbox(label, Boolean(effects[key]), on => { apply({ [key]: on ? value : null }); this.refresh(true); });
    const black = { hex: '000000', alpha: 40000 };
    items.push(toggle('Shadow', 'shadow', { blur: 8, distance: 4, direction: 45, color: black, align: 'tl' }));
    if (effects.shadow) {
      const change = (more, merge) => apply({ shadow: { ...read().shadow, ...more } }, merge);
      const colour = () => read().shadow && read().shadow.color;
      items.push(h('div', { className: 'panel-nested' }, field('Colour', this.colourButton('Shadow colour', colour, color => change({ color: { ...color, alpha: Math.round((read().shadow.color.a === undefined ? 0.4 : read().shadow.color.a) * 100000) } }))),
        slider({ label: 'Strength', value: (effects.shadow.color.a === undefined ? 1 : effects.shadow.color.a) * 100, onInput: value => change({ color: { ...asHex(read().shadow.color), alpha: value * 1000 } }, 'shadow') }), slider({ label: 'Blur', value: effects.shadow.blur * 0.75, max: 50, unit: ' pt', onInput: value => change({ blur: value / 0.75 }, 'shadow') }), slider({ label: 'Distance', value: effects.shadow.distance * 0.75, max: 50, unit: ' pt', onInput: value => change({ distance: value / 0.75 }, 'shadow') }), slider({ label: 'Angle', value: effects.shadow.direction, max: 359, unit: '°', onInput: value => change({ direction: value }, 'shadow') })));
    }
    items.push(toggle('Glow', 'glow', { radius: 10, color: { scheme: 'accent2', alpha: 40000 } }));
    if (effects.glow) { const change = (more, merge) => apply({ glow: { ...read().glow, ...more } }, merge); items.push(h('div', { className: 'panel-nested' }, field('Colour', this.colourButton('Glow colour', () => read().glow && read().glow.color, color => change({ color: { ...color, alpha: 40000 } }))), slider({ label: 'Size', value: effects.glow.radius * 0.75, max: 60, unit: ' pt', onInput: value => change({ radius: value / 0.75 }, 'glow') }))); }
    items.push(toggle('Soft edges', 'softEdge', { radius: 8 }));
    if (effects.softEdge) items.push(h('div', { className: 'panel-nested' }, slider({ label: 'Size', value: effects.softEdge.radius * 0.75, max: 60, unit: ' pt', onInput: value => apply({ softEdge: { radius: value / 0.75 } }, 'soft') })));
    items.push(toggle('Reflection', 'reflection', { blur: 1, startOpacity: 0.45, endOpacity: 0, endPosition: 0.45, distance: 2 }));
    if (effects.reflection) items.push(h('div', { className: 'panel-nested' }, slider({ label: 'Size', value: effects.reflection.endPosition * 100, onInput: value => apply({ reflection: { ...read().reflection, endPosition: value / 100 } }, 'reflect') }), slider({ label: 'Strength', value: effects.reflection.startOpacity * 100, onInput: value => apply({ reflection: { ...read().reflection, startOpacity: value / 100 } }, 'reflect') }), slider({ label: 'Gap', value: effects.reflection.distance * 0.75, max: 50, unit: ' pt', onInput: value => apply({ reflection: { ...read().reflection, distance: value / 0.75 } }, 'reflect') })));
    items.push(toggle('Inner shadow', 'innerShadow', { blur: 8, distance: 4, direction: 45, color: { hex: '000000', alpha: 50000 } }));
    return items;
  }
  sizeControls(shape) {
    const { editor } = this.app;
    const read = () => editor.transformOf(shape) || { x: 0, y: 0, width: 0, height: 0, rotation: 0 };
    const locks = shape.elements[0] ? [...shape.elements[0].descendants('a:picLocks'), ...shape.elements[0].descendants('a:spLocks'), ...shape.elements[0].descendants('a:graphicFrameLocks'), ...shape.elements[0].descendants('a:grpSpLocks')][0] : null;
    const kept = () => this.ratio === undefined ? Boolean(locks && locks.flag('noChangeAspect')) : this.ratio;
    const size = (key, value) => editor.setTransform(own => { const next = { [key]: value * CM }; if (kept()) { const other = key === 'width' ? 'height' : 'width'; next[other] = own[other] * (value * CM) / Math.max(own[key], 1); } return next; }, { label: 'Size' });
    const number = (label, key, apply, options = {}) => field(label, this.track(numberField({ label, unit: 'cm', value: read()[key] / CM, step: 0.1, onChange: apply, ...options }), () => read()[key] / CM));
    const items = [number('Width', 'width', value => size('width', value), { min: 0 }), number('Height', 'height', value => size('height', value), { min: 0 }), checkbox('Keep proportions', kept(), on => { this.ratio = on; })];
    if (shape.name !== 'p:graphicFrame') items.push(field('Turn', this.track(numberField({ label: 'Turn', unit: '°', value: read().rotation, step: 1, places: 1, onChange: rotation => editor.setTransform({ rotation }, { label: 'Rotate' }) }), () => read().rotation)));
    items.push(number('From left', 'x', x => editor.setTransform({ x: x * CM }, { label: 'Position' })), number('From top', 'y', y => editor.setTransform({ y: y * CM }, { label: 'Position' })));
    items.push(checkbox('Lock in place', editor.isLocked(shape), on => editor.lock(on)));
    if (shape.name === 'p:pic') items.push(row(button({ label: 'Original size', className: 'plain', onClick: () => this.app.run('originalSize') })));
    return items;
  }
  textControls(shape) {
    const { editor } = this.app;
    const body = () => editor.view.context.bodyProperties(shape, shape.child('p:txBody'));
    const now = body();
    const margin = (label, key, attribute) => field(label, this.track(numberField({ label, unit: 'cm', value: now[key] / CM, min: 0, step: 0.05, onChange: value => editor.setBody('Text margins', node => node.set(attribute, Math.round(value * CM))) }), () => body()[key] / CM));
    return [
      field('Fit', select([['none', 'Leave as it is'], ['shrink', 'Shrink words that do not fit'], ['grow', 'Grow the shape to fit']], now.autofit, fit => editor.setBody('Autofit', node => node.replaceGroup(AUTOFIT_GROUP, element({ none: 'a:noAutofit', shrink: 'a:normAutofit', grow: 'a:spAutoFit' }[fit]), ORDER.body)), { label: 'Fit' })),
      checkbox('Wrap words inside the shape', now.wrap, on => editor.setBody('Wrap', node => node.set('wrap', on ? 'square' : 'none'))),
      field('Position', select([['t', 'Top'], ['ctr', 'Middle'], ['b', 'Bottom']], now.anchor, anchor => editor.setAnchor(anchor), { label: 'Position of words' })),
      checkbox('Centre the block', now.anchorCenter, on => editor.setBody('Centre', node => node.set('anchorCtr', on ? '1' : '0'))),
      field('Direction', select([['horz', 'Across'], ['vert', 'Turned right'], ['vert270', 'Turned left'], ['eaVert', 'Down, right to left'], ['wordArtVert', 'Stacked letters']], now.vertical, vert => editor.setBody('Text direction', node => node.set('vert', vert)), { label: 'Direction' })),
      field('Columns', this.track(numberField({ label: 'Columns', value: now.columns, min: 1, max: 16, places: 0, onChange: value => editor.setBody('Columns', node => { node.set('numCol', value > 1 ? value : null); if (value > 1 && !node.has('spcCol')) node.set('spcCol', 360000); }) }), () => body().columns)),
      margin('Left margin', 'left', 'lIns'), margin('Right margin', 'right', 'rIns'), margin('Top margin', 'top', 'tIns'), margin('Bottom margin', 'bottom', 'bIns'),
    ];
  }
  describeControls(shape) {
    const { editor } = this.app;
    const properties = drawingProperties(shape);
    const area = h('textarea', { rows: 3, value: properties.get('descr', ''), placeholder: 'What the picture shows, for someone who cannot see it', 'aria-label': 'Description', onchange: () => editor.change('Description', () => drawingProperties(shape).set('descr', area.value || null)), onkeydown: event => event.stopPropagation() });
    const name = h('input', { type: 'text', value: shapeName(shape), 'aria-label': 'Name', onchange: () => editor.change('Rename', () => drawingProperties(shape).set('name', name.value)), onkeydown: event => event.stopPropagation() });
    return [field('Name', name), field('Alt text', area, { inline: false })];
  }
  pictureSection(shape) {
    const { editor } = this.app;
    const read = () => editor.view.context.readPictureFill(shape.child('p:blipFill'), editor.part);
    const apply = (changes, merge = null) => editor.editShapes('Picture', item => { if (item.name === 'p:pic') commands.setPictureLook(editor.part, item, changes); }, { merge, fit: false });
    const fill = read();
    const tint = fill.grayscale ? 'grayscale' : fill.blackAndWhite !== null ? 'blackwhite' : fill.duotone ? 'keep' : '';
    return section('Picture', [
      row(button({ label: 'Crop', icon: 'crop', className: 'plain', onClick: () => editor.startCrop() }), button({ label: 'Change', icon: 'picture', className: 'plain', onClick: () => this.app.run('changePicture') })),
      this.track(slider({ label: 'Transparency', value: 100 - fill.opacity * 100, onInput: value => apply({ opacity: 1 - value / 100 }, 'picture') }), () => 100 - read().opacity * 100), this.track(slider({ label: 'Brightness', value: fill.brightness * 100, min: -100, onInput: value => apply({ brightness: value / 100 }, 'picture') }), () => read().brightness * 100), this.track(slider({ label: 'Contrast', value: fill.contrast * 100, min: -100, onInput: value => apply({ contrast: value / 100 }, 'picture') }), () => read().contrast * 100),
      field('Colour', select([['', 'As it is'], ['grayscale', 'Greys'], ['blackwhite', 'Black and white'], ['sepia', 'Sepia'], ['accent1', 'Accent 1'], ['accent2', 'Accent 2'], ['accent3', 'Accent 3'], ['accent4', 'Accent 4'], ['accent5', 'Accent 5'], ['accent6', 'Accent 6'], ...(tint === 'keep' ? [['keep', 'Tinted']] : [])], tint, value => { if (value !== 'keep') apply({ recolour: value || null }); }, { label: 'Colour' })),
      row(button({ label: 'Reset picture', className: 'plain', onClick: () => { apply({ reset: true }); this.refresh(true); } })),
    ]);
  }
  chartSection(shape) {
    const { app } = this;
    const { editor } = app;
    const part = () => editor.part.related(shape.descendant('c:chart').get('r:id'));
    const model = new ChartModel(part(), editor.view.context);
    const change = (label, action) => { editor.deck.edit(label, () => { action(part()); part().touch(); }); this.refresh(true); };
    const title = h('input', { type: 'text', value: model.title ? model.title.text : '', placeholder: 'No title', 'aria-label': 'Chart title', onchange: () => change('Chart title', target => setChartTitle(target.root, title.value)), onkeydown: event => event.stopPropagation() });
    return section('Chart', [
      row(button({ label: 'Edit data', icon: 'table', className: 'plain', onClick: () => app.run('chartData') })), field('Title', title),
      field('Legend', select([['', 'None'], ['r', 'Right'], ['b', 'Bottom'], ['t', 'Top'], ['l', 'Left']], model.legend ? model.legend.position : '', position => change('Legend', target => setChartLegend(target.root, position || null)), { label: 'Legend' })),
      checkbox('Show numbers on the chart', chartHasLabels(part().root), on => change('Chart labels', target => setChartLabels(target.root, on))),
    ]);
  }
}
const asHex = color => ({ hex: rgbToHex(color), ...(color.a !== undefined && color.a < 1 ? { alpha: Math.round(color.a * 100000) } : {}) });
const alphaOf = fill => (fill.color && fill.color.a !== undefined && fill.color.a < 1 ? Math.round(fill.color.a * 100000) : undefined);

// ---------------------------------------------------------------------------
// Animations
// ---------------------------------------------------------------------------
export class AnimationPane {
  constructor(app, host) { this.app = app; this.host = host; this.title = 'Animations'; this.chosen = -1; }
  refresh() {
    const { editor, deck } = this.app;
    if (!editor.part || deck.kindOf(editor.part) !== 'slide') { this.host.replaceChildren(h('p', { className: 'panel-note' }, 'Open a slide to animate what is on it.')); return; }
    const effects = readEffects(editor.part.root);
    const shapes = new Map([...allShapes(deck.tree(editor.part))].map(shape => [shapeId(shape), shape]));
    const picked = editor.selection.map(shapeId);
    if (this.chosen >= effects.length) this.chosen = -1;
    if (this.chosen >= 0 && picked.length && !picked.includes(effects[this.chosen].shapeId)) this.chosen = -1;
    if (this.chosen < 0 && picked.length) this.chosen = effects.findIndex(effect => picked.includes(effect.shapeId));
    let click = 0;
    const list = h('div', { className: 'effect-list', role: 'listbox', 'aria-label': 'Animations in order' }, effects.map((effect, index) => {
      if (effect.trigger === 'click') click += 1;
      const shape = shapes.get(effect.shapeId);
      const glyph = { entr: 'effect-in', exit: 'effect-out', emph: 'effect-emphasis', path: 'effect-path' }[effect.presetClass] || 'play';
      const node = h('div', { className: `effect is-${effect.presetClass}${index === this.chosen ? ' is-chosen' : ''}`, role: 'option', tabIndex: 0, 'aria-selected': String(index === this.chosen), onclick: () => { this.chosen = index; if (shape) editor.select([shape]); this.refresh(); }, onkeydown: event => { if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); event.stopPropagation(); this.remove(index); } if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && (event.metaKey || event.ctrlKey)) { event.preventDefault(); event.stopPropagation(); this.move(index, event.key === 'ArrowUp' ? -1 : 1); } } },
        h('span', { className: 'effect-step' }, effect.trigger === 'click' ? String(click) : ''), h('i', { html: icon(glyph, 18) }), h('span', { className: 'effect-name' }, shape ? shapeName(shape) : 'Missing shape', h('small', null, `${effectName(effect)}${effect.first !== null ? `, paragraph ${effect.first + 1}` : ''}`)), h('small', { className: 'effect-start' }, { click: 'Click', with: 'With', after: 'After' }[effect.trigger]));
      return node;
    }));
    const current = effects[this.chosen];
    const nodes = [h('div', { className: 'panel-tools' }, button({ label: 'Play', icon: 'play', className: 'plain', disabled: !effects.length, onClick: () => this.play() }), button({ icon: 'chevron-up', title: 'Earlier', className: 'quiet', disabled: this.chosen < 1, onClick: () => this.move(this.chosen, -1) }), button({ icon: 'chevron-down', title: 'Later', className: 'quiet', disabled: this.chosen < 0 || this.chosen >= effects.length - 1, onClick: () => this.move(this.chosen, 1) }), button({ icon: 'trash', title: 'Remove', className: 'quiet', disabled: this.chosen < 0, onClick: () => this.remove(this.chosen) }))];
    nodes.push(effects.length ? list : h('p', { className: 'panel-note' }, 'Choose something on the slide, then pick an effect in the Animations tab.'));
    if (current) {
      const definition = EFFECT_LIBRARY.find(item => item.presetClass === current.presetClass && item.presetId === current.presetId && (current.presetClass !== 'path' || true));
      const change = (label, action) => { const fresh = readEffects(editor.part.root); action(fresh[this.chosen], fresh); this.write(label, fresh); };
      nodes.push(section('Timing', [
        field('Start', select([['click', 'On click'], ['with', 'With the one before'], ['after', 'After the one before']], current.trigger, trigger => change('Animation start', effect => { effect.trigger = trigger; }), { label: 'Start' })),
        current.duration > 0 ? field('Lasts', numberField({ label: 'Lasts', unit: 's', value: current.duration / 1000, min: 0.05, max: 60, step: 0.25, onChange: value => change('Animation length', effect => setEffectTiming(effect, { duration: value * 1000 })) })) : null,
        field('Wait', numberField({ label: 'Wait', unit: 's', value: current.delay / 1000, min: 0, max: 300, step: 0.25, onChange: value => change('Animation delay', effect => setEffectTiming(effect, { delay: value * 1000 })) })),
        definition && definition.options && current.presetClass !== 'path' ? field('Direction', select([['', 'Choose…'], ...definition.options], '', option => { if (option) this.replace(definition, option); }, { label: 'Direction' })) : null,
      ]));
    }
    this.host.replaceChildren(...nodes);
  }
  write(label, effects) { const { editor } = this.app; editor.change(label, () => writeEffects(editor.part.root, effects)); this.refresh(); }
  remove(index) { const { editor } = this.app; const effects = readEffects(editor.part.root); const [gone] = effects.splice(index, 1); if (gone && gone.trigger === 'click' && effects[index] && effects[index].trigger !== 'click') effects[index].trigger = 'click'; this.chosen = Math.min(index, effects.length - 1); this.write('Remove animation', effects); }
  move(index, step) { const effects = readEffects(this.app.editor.part.root); const target = index + step; if (target < 0 || target >= effects.length) return; const [item] = effects.splice(index, 1); effects.splice(target, 0, item); this.chosen = target; this.write('Reorder animations', effects); }
  replace(definition, option) {
    const { editor } = this.app;
    const effects = readEffects(editor.part.root);
    const old = effects[this.chosen];
    const shape = [...allShapes(editor.deck.tree(editor.part))].find(item => shapeId(item) === old.shapeId);
    editor.change('Animation direction', () => {
      addEffect(editor.part, shape, definition, { option, duration: old.duration || definition.duration, trigger: old.trigger, byParagraph: false });
      const fresh = readEffects(editor.part.root);
      const made = fresh.pop();
      if (old.first !== null) for (const target of made.node.descendants('p:spTgt')) { target.clear(); target.append(element('p:txEl', null, [element('p:pRg', { st: old.first, end: old.last })])); }
      const at = readEffects(editor.part.root).slice(0, -1).findIndex((effect, index) => index === this.chosen);
      fresh.splice(at, 1, made);
      made.trigger = old.trigger;
      if (old.delay) setEffectTiming(made, { delay: old.delay });
      writeEffects(editor.part.root, fresh);
    });
    this.refresh();
    this.play([this.chosen]);
  }
  // Plays the slide's animations on the canvas, then puts everything back.
  async play() {
    const { editor, renderer } = this.app;
    if (this.player) return;
    if (editor.text.active) editor.text.end();
    const view = renderer.render(editor.part, 'show');
    view.element.classList.add('is-preview');
    editor.scale.append(view.element);
    finishLayout(view.element);
    editor.overlay.style.visibility = 'hidden';
    editor.view.element.style.visibility = 'hidden';
    const player = new AnimationPlayer(view);
    this.player = player;
    const wait = time => new Promise(resolve => { setTimeout(resolve, time); });
    await wait(250);
    while (player.hasNext && view.element.isConnected) { if (!player.running) player.next(); while (player.running) await wait(40); await wait(180); }
    await wait(250);
    player.dispose();
    view.element.remove();
    editor.overlay.style.visibility = '';
    if (editor.view) editor.view.element.style.visibility = '';
    this.player = null;
  }
}

// ---------------------------------------------------------------------------
// Everything on the slide, front to back
// ---------------------------------------------------------------------------
export class SelectionPane {
  constructor(app, host) { this.app = app; this.host = host; this.title = 'Objects'; }
  refresh() {
    const { editor, deck } = this.app;
    if (!editor.view || this.host.querySelector('input:focus')) return;
    const line = (shape, depth) => {
      const hidden = isHidden(shape);
      const label = h('span', { className: 'object-name' }, shapeName(shape) || 'Shape');
      const node = h('div', { className: `object${editor.selection.includes(shape) ? ' is-chosen' : ''}${hidden ? ' is-hidden' : ''}`, style: { paddingLeft: `${10 + depth * 18}px` }, role: 'option', tabIndex: 0, 'aria-selected': String(editor.selection.includes(shape)), onclick: event => { if (event.target.closest('button,input')) return; editor.select(event.shiftKey || event.metaKey ? [...new Set([...editor.selection, shape])] : [shape]); }, ondblclick: () => this.rename(shape, label) },
        h('i', { html: icon({ picture: 'picture', table: 'table', chart: 'chart', line: 'outline', group: 'group', media: 'video', object: 'object' }[editor.view.frameOf(shape) ? editor.kindOf(shape) : 'shape'] || (placeholderOf(shape) || (shape.path('p:nvSpPr/p:cNvSpPr') && shape.path('p:nvSpPr/p:cNvSpPr').flag('txBox')) ? 'text-box' : 'shapes'), 17) }), label,
        button({ icon: editor.isLocked(shape) ? 'lock' : 'unlock', title: editor.isLocked(shape) ? 'Unlock' : 'Lock', className: `quiet small${editor.isLocked(shape) ? '' : ' on-hover'}`, onClick: () => { editor.select([shape]); editor.lock(!editor.isLocked(shape)); } }), button({ icon: hidden ? 'hide' : 'eye', title: hidden ? 'Show' : 'Hide', className: 'quiet small', onClick: () => editor.change(hidden ? 'Show object' : 'Hide object', () => drawingProperties(shape).set('hidden', hidden ? null : '1')) }));
      return [node, ...(shape.name === 'p:grpSp' ? shapesIn(shape).slice().reverse().flatMap(child => line(child, depth + 1)) : [])];
    };
    const shapes = shapesIn(deck.tree(editor.part)).slice().reverse();
    this.host.replaceChildren(h('div', { className: 'panel-tools' }, button({ icon: 'forward', title: 'Bring forward', className: 'quiet', onClick: () => editor.order('forward') }), button({ icon: 'backward', title: 'Send backward', className: 'quiet', onClick: () => editor.order('backward') }), h('span', { className: 'panel-hint' }, 'Front of the slide first')), shapes.length ? h('div', { className: 'object-list', role: 'listbox', 'aria-label': 'Objects on the slide' }, shapes.flatMap(shape => line(shape, 0))) : h('p', { className: 'panel-note' }, 'Nothing on this slide yet.'));
  }
  rename(shape, label) {
    const { editor } = this.app;
    const input = h('input', { type: 'text', value: shapeName(shape), 'aria-label': 'Name' });
    const finish = save => { input.onblur = null; const name = input.value.trim(); input.replaceWith(label); if (save && name && name !== shapeName(shape)) editor.change('Rename', () => drawingProperties(shape).set('name', name)); else this.refresh(); };
    input.onblur = () => finish(true);
    input.onkeydown = event => { event.stopPropagation(); if (event.key === 'Enter') finish(true); if (event.key === 'Escape') finish(false); };
    label.replaceWith(input);
    input.focus();
    input.select();
  }
}
export { menu, closePopovers, cssOf, tableOf, toEmu, round, segmented, FILL_GROUP };
