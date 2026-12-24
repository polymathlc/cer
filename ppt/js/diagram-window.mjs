// Polymath Slides: the window that makes and changes diagrams. Points on the left,
// one to a line; the diagram on the right as it will look on this slide.

import { h, button, dialog, segmented, keepFocus, cssOf } from './ui.mjs';
import { DIAGRAMS, diagramKind, buildDiagram, leftOut } from './diagrams.mjs';
import { emptyDeck, addDesign, layoutByType, DESIGNS } from './template.mjs';
import { SlideRenderer, finishLayout } from './render.mjs';
import { MediaStore } from './media.mjs';
import { shapesIn } from './deck.mjs';
import { fontStack } from './fonts.mjs';

const ACCENTS = ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'];
// The colours and the font a diagram on this slide is made with.
export function diagramSetting(app) {
  const { theme, colors } = app.editor.view.context;
  return { colors, family: fontStack(theme.font('+mn-lt'), theme.font('+mn-ea')) };
}

// A sheet of its own to draw on, with the theme of the slide being edited.
class Board {
  constructor(app, frame) {
    this.setting = diagramSetting(app);
    const size = { width: Math.round(frame.width / 0.94), height: Math.round(frame.height / 0.94) };
    this.deck = emptyDeck({ size });
    const master = addDesign(this.deck, DESIGNS[0]);
    this.page = this.deck.addSlide(layoutByType(this.deck, 'blank'));
    const theme = app.deck.themePartOf(app.part);
    const own = this.deck.themePartOf(master);
    if (theme) own.root.child('a:themeElements').replaceWith(theme.root.child('a:themeElements').clone());
    const map = master.root.child('p:clrMap');
    for (const [name, value] of Object.entries(this.setting.colors.map)) if (map.has(name)) map.set(name, value);
    this.deck.caches.themes.clear();
    this.deck.caches.contexts.clear();
    this.renderer = new SlideRenderer(this.deck, new MediaStore());
    this.frame = { x: size.width * 0.03, y: size.height * 0.03, width: frame.width, height: frame.height };
    this.shape = size.width / size.height;
  }
  // The diagram as a picture no bigger than this, in CSS pixels.
  draw(recipe, most) {
    const tree = this.deck.tree(this.page);
    for (const shape of shapesIn(tree)) shape.detach();
    const group = buildDiagram(recipe, { frame: this.frame, ...this.setting });
    if (group) tree.append(group);
    const { element, width, height } = this.renderer.render(this.page, 'thumb');
    const scale = Math.min(most.width / width, most.height / height);
    Object.assign(element.style, { transform: `scale(${scale})`, transformOrigin: '0 0' });
    requestAnimationFrame(() => finishLayout(element));
    return h('div', { className: 'thumb', style: { width: `${Math.round(width * scale)}px`, height: `${Math.round(height * scale)}px` } }, element);
  }
}

// In the box a point that belongs to another is set in with a tab.
const toBox = text => text.replace(/^(?: {2})+/gm, lead => '\t'.repeat(lead.length / 2));
const fromBox = text => text.replace(/\t/g, '  ').replace(/\s+$/, '');

function pointsBox(value, onChange) {
  const area = h('textarea', { spellcheck: true, autofocus: true, 'aria-label': 'Points, one to a line', value: toBox(value) });
  const lines = () => { const from = area.value.lastIndexOf('\n', area.selectionStart - 1) + 1; const after = area.value.indexOf('\n', Math.max(area.selectionEnd - (area.selectionEnd > area.selectionStart ? 1 : 0), from)); return [from, after < 0 ? area.value.length : after]; };
  // Moves the lines the caret or the selection touches in or out. False when nothing moved.
  const shift = inward => {
    const [from, to] = lines();
    const old = area.value.slice(from, to);
    const next = old.split('\n').map(line => (inward ? `\t${line}` : line.replace(/^\t| {1,2}/, ''))).join('\n');
    if (next === old) return false;
    const [start, end] = [area.selectionStart, area.selectionEnd];
    const single = start === end;
    area.setRangeText(next, from, to, 'preserve');
    if (single) { const caret = Math.max(from, start + next.length - old.length); area.setSelectionRange(caret, caret); } else area.setSelectionRange(from, from + next.length);
    onChange();
    return true;
  };
  area.addEventListener('input', onChange);
  area.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Tab') { if (shift(!event.shiftKey) || !event.shiftKey) event.preventDefault(); return; }
    if (event.key !== 'Enter') return;
    if (event.metaKey || event.ctrlKey) { event.preventDefault(); area.closest('.dialog').querySelector('.dialog-actions .primary').click(); return; }
    // A new line starts where the last one did; an empty one steps back out.
    const [from] = lines();
    const [lead] = /^[\t ]*/.exec(area.value.slice(from, area.selectionStart));
    if (!lead || area.selectionStart !== area.selectionEnd) return;
    event.preventDefault();
    const end = area.value.indexOf('\n', from);
    if (!area.value.slice(from, end < 0 ? undefined : end).trim()) { shift(false); return; }
    area.setRangeText(`\n${lead}`, area.selectionStart, area.selectionEnd, 'end');
    onChange();
  });
  const press = inward => () => { shift(inward); area.focus(); };
  const tools = h('div', { className: 'points-tools' }, button({ icon: 'indent', title: 'Put under the point above', className: 'quiet', onClick: press(true) }), button({ icon: 'outdent', title: 'Move back out', className: 'quiet', onClick: press(false) }));
  return { area, tools };
}

// old: a recipe to change, or the points to start with. frame: the room on the slide, in EMU.
export function askDiagram(app, { recipe = null, frame, editing = false, title = editing ? 'Edit diagram' : 'Insert diagram', action = editing ? 'Update' : 'Insert' }) {
  const board = new Board(app, frame);
  let { kind, look, tone } = { kind: 'steps', look: 'accent1', tone: 'solid', ...recipe };
  // Until something is typed, every layout shows an example of its own.
  let typed = Boolean(recipe && recipe.text);
  const words = () => fromBox(box.area.value) || diagramKind(kind).sample;
  const preview = h('div', { className: 'diagram-preview' });
  const kinds = h('div', { className: 'diagram-kinds', role: 'radiogroup', 'aria-label': 'Layout' });
  const note = h('p', { className: 'hint', role: 'status' });
  const paintPreview = () => {
    preview.replaceChildren(board.draw({ kind, look, tone, text: words() }, { width: Math.min(598, window.innerWidth - 90), height: 296 }));
    const extra = leftOut(kind, words());
    const { name, most } = diagramKind(kind);
    note.textContent = extra ? `${name} has room for ${most} points. The last ${extra === 1 ? 'one is' : `${extra} are`} left out.` : editing ? 'This draws the diagram again: words stay, colours changed by hand go back.' : 'One point to a line. Press Tab to put a point under the one above.';
    note.classList.toggle('is-warning', Boolean(extra));
  };
  const cards = DIAGRAMS.map(item => h('button', { type: 'button', role: 'radio', onmousedown: keepFocus, onclick: () => choose(item.id) }, h('i'), h('span', null, item.name)));
  const thumb = window.innerWidth > 680 ? { width: 124, height: 70 } : { width: 88, height: 50 };
  const paintKinds = () => cards.forEach((card, index) => { const item = DIAGRAMS[index]; card.firstChild.replaceChildren(board.draw({ kind: item.id, look, tone, text: typed ? words() : item.sample }, thumb)); });
  const mark = () => cards.forEach((card, index) => { const chosen = DIAGRAMS[index].id === kind; card.setAttribute('aria-checked', String(chosen)); card.tabIndex = chosen ? 0 : -1; });
  const choose = id => { kind = id; if (!typed) box.area.value = toBox(diagramKind(kind).sample); mark(); paintPreview(); };
  kinds.append(...cards);
  kinds.addEventListener('keydown', event => {
    const across = cards.filter(card => card.offsetTop === cards[0].offsetTop).length;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across, ArrowUp: -across }[event.key];
    if (!step) return;
    event.preventDefault();
    const at = DIAGRAMS.findIndex(item => item.id === kind);
    const next = (at + step + DIAGRAMS.length) % DIAGRAMS.length;
    choose(DIAGRAMS[next].id);
    cards[next].focus();
  });
  let soon = 0;
  let later = 0;
  const box = pointsBox(typed ? recipe.text : diagramKind(kind).sample, () => {
    typed = Boolean(box.area.value.trim());
    clearTimeout(soon);
    clearTimeout(later);
    soon = setTimeout(paintPreview, 60);
    later = setTimeout(paintKinds, 450);
  });
  const css = scheme => cssOf(board.setting.colors, { scheme });
  const dots = [...ACCENTS, 'many'].map(name => h('button', { type: 'button', role: 'radio', className: 'dot', dataset: { look: name }, title: name === 'many' ? 'Many colours' : `Colour ${name.slice(-1)}`, 'aria-label': name === 'many' ? 'Many colours' : `Colour ${name.slice(-1)}`, style: { background: name === 'many' ? `conic-gradient(${ACCENTS.map((accent, index) => `${css(accent)} ${index * 60}deg ${index * 60 + 60}deg`).join(',')})` : css(name) }, onmousedown: keepFocus, onclick: () => { look = name; paintDots(); paintPreview(); paintKinds(); } }));
  const paintDots = () => { for (const dot of dots) dot.setAttribute('aria-checked', String(dot.dataset.look === look)); };
  const tones = segmented([['solid', 'Solid'], ['light', 'Light']], tone, value => { tone = value; paintPreview(); paintKinds(); }, 'Strength');
  paintDots();
  mark();
  paintKinds();
  paintPreview();
  const shown = dialog({
    title, className: 'is-diagram',
    content: [kinds, h('div', { className: 'diagram-body' }, h('div', { className: 'diagram-words' }, box.area, h('div', { className: 'points-foot' }, note, box.tools)), h('div', { className: 'diagram-look' }, preview, h('div', { className: 'diagram-colours' }, h('div', { className: 'dots', role: 'radiogroup', 'aria-label': 'Colour' }, dots), tones)))],
    actions: [{ label: 'Cancel', value: null }, { label: action, primary: true, onClick: () => ({ kind, look, tone, text: words() }) }],
    onClose: () => { clearTimeout(soon); clearTimeout(later); },
  });
  // Typing takes the place of the example.
  if (!typed) box.area.select();
  return shown.done;
}

// What to do with SmartArt, which PowerPoint alone can lay out again.
export function askSmartArt({ shapes = true, points = true } = {}) {
  const choice = (value, title, text, first) => h('button', { type: 'button', className: 'choice', autofocus: Boolean(first), onclick: () => shown.close(value) }, h('strong', null, title), h('span', null, text));
  const shown = dialog({ title: 'Change this SmartArt', content: h('div', { className: 'choices' }, shapes ? choice('shapes', 'Turn it into shapes', 'It looks the same. Every box can then be typed in, moved and coloured.', true) : null, points ? choice('diagram', 'Make it a diagram', 'Keeps the words. You choose the layout and can add points.', !shapes) : null), actions: [{ label: 'Cancel', value: null }] });
  return shown.done;
}
