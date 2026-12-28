// Polymath Slides: the bullet and numbering tools. A small window under the ribbon arrows
// has the marks and the space after the bullet; the panel on the right has everything.
// Every control shows on the slide at once. The rules are in lists.mjs.

import { h, button, popover, closePopovers, amount, field, select, segmented, colourPicker, keepFocus, toast } from './ui.mjs';
import { symbolPicker } from './dialogs.mjs';
import { describeColor } from './color.mjs';
import { MENU_FONTS } from './fonts.mjs';
import { numberLabel } from './styles.mjs';
import { shapeId } from './deck.mjs';
import { pictureBlip } from './commands.mjs';
import * as lists from './lists.mjs';

const CM = 360000;
const kindOf = look => (!look || look.lead.kind === 'none' ? 'none' : look.lead.kind === 'number' ? 'number' : 'char');
const markOf = character => ({ character, font: 'Arial' });
const numbersOf = scheme => ({ scheme, font: '+mj-lt' });

// What the tools do, for the small window and the panel alike. scope(): which lines.
class ListTools {
  constructor(app, scope) { this.app = app; this.scope = scope; }
  get editor() { return this.app.editor; }
  look() { return this.editor.listLook(this.scope()); }
  change(label, action, merge = null) { this.editor.editLists(label, action, { scope: this.scope(), merge }); }
  marks(bullet) { this.change(!bullet ? 'No bullets' : bullet.scheme ? 'Numbering' : 'Bullets', ({ lines, chosen, read }) => lists.setMarks(lines, chosen, bullet, read)); }
  // A slider being dragged is one step to undo.
  done() { this.editor.deck.breakMerge(); }
  gallery(kind, onPick = () => {}) {
    const number = kind === 'number';
    const items = number ? lists.NUMBER_STYLES.map(scheme => [scheme, lists.numberSample(scheme)]) : lists.BULLET_MARKS;
    const tiles = items.map(([key, name]) => { const tile = h('button', { type: 'button', className: 'list-tile', title: name, 'aria-label': name, onmousedown: keepFocus, onclick: () => { this.marks(number ? numbersOf(key) : markOf(key)); onPick(); } }, number ? name : key); tile.dataset.mark = key; return tile; });
    const node = h('div', { className: `list-gallery${number ? ' is-numbers' : ''}`, role: 'group', 'aria-label': number ? 'Number styles' : 'Bullets' }, tiles);
    node.set = look => { const bullet = look && look.lead.style.bullet; const now = !bullet ? null : number ? (look.lead.kind === 'number' ? bullet.scheme : null) : look.lead.kind === 'char' ? look.lead.label : null; for (const tile of tiles) tile.setAttribute('aria-pressed', String(tile.dataset.mark === now)); };
    return node;
  }
  gap() {
    const node = amount({ label: 'Space after the bullet', unit: 'cm', min: 0, max: 20, reach: 3, step: 0.05, onInput: value => this.change('Space after the bullet', ({ lines, chosen }) => lists.setGap(lines, chosen, value * CM), 'list-gap'), onDone: () => this.done() });
    return { node, set: look => { node.set(lists.gapOf(look.lines, look.chosen) / CM); node.name(look.lead.kind === 'number' ? 'Space after the number' : 'Space after the bullet'); } };
  }
  size() {
    const node = amount({ label: 'Size', unit: '%', min: 25, max: 400, reach: 200, step: 5, places: 0, onInput: value => this.change('Bullet size', ({ lines, chosen }) => lists.setMarkSize(lines, chosen, value), 'list-size'), onDone: () => this.done() });
    return { node, set: look => node.set(lists.markPercent(look.lead)) };
  }
  colour() {
    const chip = h('i', { className: 'colour-chip' });
    const { editor } = this;
    const own = () => { const look = this.look(); const properties = look && look.lead.paragraph.child('a:pPr'); return properties && describeColor(properties.child('a:buClr')); };
    const node = h('button', { type: 'button', className: 'btn colour-button', title: 'Bullet colour', 'aria-label': 'Bullet colour', 'aria-haspopup': 'true', onmousedown: keepFocus, onclick: () => popover(node, colourPicker({ colors: editor.view.context.colors, current: own(), none: 'Same as the words', onPick: (color, { live }) => this.change('Bullet colour', ({ lines, chosen }) => lists.setMarkColour(lines, chosen, color), live ? 'list-colour' : null) }), { label: 'Bullet colour', nested: Boolean(node.closest('.popover')) }) }, chip);
    node.insertAdjacentHTML('beforeend', '<svg class="caret" width="8" height="8" viewBox="0 0 8 8"><path d="M1 2.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>');
    const set = look => { const { bullet } = look.lead.style; const { fill } = look.lead.leading; const color = bullet.color || (fill && fill.kind === 'solid' ? fill.color : null); chip.style.background = color ? `rgba(${Math.round(color.r)},${Math.round(color.g)},${Math.round(color.b)},${color.a === undefined ? 1 : color.a})` : ''; };
    return { node: field('Colour', node), set };
  }
}

// The window under the arrows beside Bullets and Numbering.
export function listWindow(app, anchor, kind) {
  const { editor } = app;
  // On an upright phone the window would hide the slide; the panel sits under it.
  if (matchMedia('(max-width:680px) and (orientation:portrait)').matches) { closePopovers(); if (app.panel !== 'lists') app.showPanel('lists'); return null; }
  const tools = new ListTools(app, () => editor.listScope);
  const gap = tools.gap();
  const size = tools.size();
  const colour = tools.colour();
  const gallery = tools.gallery(kind);
  const look = h('div', { className: 'list-look' }, gap.node, size.node, colour.node);
  const none = button({ label: 'None', className: 'plain', onClick: () => tools.marks(null) });
  const node = h('div', { className: 'list-window' }, gallery, look, h('div', { className: 'list-foot' }, none, button({ label: 'All list settings', icon: 'adjust', className: 'plain', onClick: () => { closePopovers(); if (app.panel !== 'lists') app.showPanel('lists'); } })));
  const refresh = () => { const now = tools.look(); const on = kindOf(now) !== 'none'; gallery.set(now); look.hidden = !on; none.disabled = !on; if (on) { gap.set(now); size.set(now); colour.set(now); } };
  const shown = popover(anchor, node, { label: kind === 'number' ? 'Numbering' : 'Bullets', className: 'is-lists', nested: Boolean(anchor.closest('.popover')), onClose: () => { app.listWindows.delete(refresh); if (editor.text.active && matchMedia('(pointer:fine)').matches) editor.text.focus(); } });
  if (shown) { app.listWindows.add(refresh); refresh(); }
  return shown;
}

const SCOPES = [['list', 'This list'], ['level', 'All lists at this level'], ['all', 'Every line in the box']];

export class ListPane {
  constructor(app, host) { this.app = app; this.host = host; this.title = 'Bullets and numbering'; this.picked = null; this.tools = new ListTools(app, () => this.scope); }
  // Where the caret is, as far as the choice "Change" goes. A choice holds until another box is used.
  get place() { const { text } = this.app.editor; if (!text.active) return 'box'; const { from, to } = text.ordered; return `${shapeId(text.shape)}|${text.cell ? `${text.cell.row},${text.cell.column}` : ''}|${from.p === to.p ? 'one' : 'many'}`; }
  get scope() { return this.picked && this.picked.place === this.place ? this.picked.scope : this.app.editor.listScope; }
  refresh(force = false) {
    const { editor } = this.app;
    if (!editor.view) return;
    const look = this.tools.look();
    const signature = look ? `${this.place}|${kindOf(look)}|${look.lead.kind}` : 'nothing';
    if (force || signature !== this.signature) {
      this.signature = signature;
      this.updates = [];
      const scroll = this.host.scrollTop;
      this.host.replaceChildren(look ? this.build(look) : h('p', { className: 'panel-note' }, 'Choose a text box, or tap a line inside one, to change its bullets or numbers.'));
      this.host.scrollTop = scroll;
    }
    if (look) for (const update of this.updates) update(look);
  }
  track(tool) { this.updates.push(look => tool.set(look)); return tool.node; }
  build(look) {
    const { app, tools } = this;
    const { editor } = app;
    const kind = kindOf(look);
    const group = (title, ...content) => h('section', { className: 'list-group' }, title ? h('h3', null, title) : null, content);
    const kinds = segmented([['none', 'None'], ['char', 'Bullets'], ['number', 'Numbers']], kind, wanted => this.switchTo(wanted), 'Kind of list');
    kinds.classList.add('list-kinds');
    const top = [kinds];
    if (editor.text.active) {
      const many = this.place.endsWith('many');
      const scope = select([['lines', many ? 'The lines you marked' : 'This line only'], ...SCOPES], this.scope, value => { this.picked = { place: this.place, scope: value }; this.refresh(); }, { label: 'Which lines to change' });
      this.updates.push(() => scope.set(this.scope));
      top.push(field('Change', scope));
    }
    const nodes = [group(null, top)];
    if (kind !== 'none') nodes.push(group('Spacing', this.track(tools.gap()), this.track(this.edgeTool()), this.track(this.betweenTool())));
    if (kind === 'char') nodes.push(group('Bullet', this.track(this.galleryTool('char')), this.ownMark()));
    if (kind === 'number') nodes.push(group('Number style', this.track(this.galleryTool('number')), this.startTools()));
    if (kind !== 'none') {
      nodes.push(group('Look', this.track(tools.size()), this.track(tools.colour()), kind === 'number' ? this.fontTool() : null));
      nodes.push(group('Level', h('div', { className: 'panel-row' }, button({ label: 'Less', icon: 'outdent', title: 'Indent less', className: 'plain', onClick: () => this.level(-1) }), button({ label: 'More', icon: 'indent', title: 'Indent more', className: 'plain', onClick: () => this.level(1) })),
        h('div', { className: 'panel-row' }, button({ label: 'Back to the design’s look', icon: 'undo', className: 'plain', onClick: () => tools.change('Reset list', ({ lines, chosen, styles, read }) => lists.resetLook(lines, chosen, styles, read)) }))));
    } else nodes.push(h('p', { className: 'panel-note' }, 'Pick Bullets or Numbers to start a list.'));
    return h('div', { className: 'list-pane' }, nodes);
  }
  // None and back again brings the marks back to the same lines, not just to the caret's.
  switchTo(wanted) {
    const { tools } = this;
    const { deck } = this.app.editor;
    const look = tools.look();
    if (!look || wanted === kindOf(look)) return;
    const { cleared } = this;
    this.cleared = null;
    if (wanted === 'none') { const lines = look.chosen; tools.marks(null); this.cleared = { place: this.place, lines, version: deck.version }; return; }
    const bullet = wanted === 'char' ? markOf('•') : numbersOf('arabicPeriod');
    if (cleared && cleared.place === this.place && cleared.place !== 'box' && cleared.version === deck.version) this.app.editor.editLists(wanted === 'char' ? 'Bullets' : 'Numbering', ({ lines, chosen, read }) => lists.setMarks(lines, chosen, bullet, read), { scope: cleared.lines });
    else tools.marks(bullet);
  }
  galleryTool(kind) { const node = this.tools.gallery(kind); return { node, set: look => node.set(look) }; }
  level(step) { this.tools.change(step > 0 ? 'Indent more' : 'Indent less', ({ lines, chosen, styles }) => { for (const index of chosen) lists.stepLevel(lists.ownProperties(lines[index].paragraph), lines[index].style, styles, step); }); }
  // Any sign from the keyboard, the symbol window or a picture.
  ownMark() {
    const { tools } = this;
    const input = h('input', { type: 'text', className: 'list-own', 'aria-label': 'Your own bullet', placeholder: 'Type one', autocomplete: 'off', spellcheck: false });
    const use = () => { const [sign] = [...input.value.trim()].reverse().filter(letter => !/[\p{M}\p{C}\ufe0e\ufe0f]/u.test(letter)); if (!sign) return; input.value = sign; tools.marks(markOf(sign)); };
    input.addEventListener('input', event => { if (!event.isComposing) use(); });
    input.addEventListener('compositionend', use);
    input.addEventListener('focus', () => input.select());
    input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); use(); input.select(); } });
    this.updates.push(look => { if (document.activeElement !== input) input.value = look.lead.kind === 'char' && !lists.BULLET_MARKS.some(([mark]) => mark === look.lead.label) ? look.lead.label : ''; });
    const more = button({ label: 'Symbols', icon: 'symbol', className: 'plain', onClick: () => symbolPicker(more, sign => tools.marks(markOf(sign))) });
    const picture = button({ label: 'Picture', icon: 'picture', className: 'plain', onClick: () => this.pickPicture() });
    return h('div', { className: 'panel-row list-more' }, input, more, picture);
  }
  async pickPicture() {
    const { app, tools } = this;
    const { part } = app;
    const picture = await app.choosePicture();
    if (!picture || app.part !== part) return;
    if (!tools.look()) { toast('Choose the list first, then the picture.'); return; }
    let blip = null;
    tools.change('Picture bullet', ({ lines, chosen, read }) => { blip = blip || pictureBlip(app.deck, app.part, picture); lists.setMarks(lines, chosen, { blip }, read); });
  }
  startTools() {
    const { tools } = this;
    const node = amount({ label: 'Start at', min: 1, max: 32767, step: 1, places: 0, slide: false, onInput: value => tools.change('Start at', ({ lines, chosen }) => lists.numberFrom(lines, chosen, value), 'list-start'), onDone: () => tools.done() });
    const shows = h('span', { className: 'list-shows' });
    node.querySelector('.amount-head').insertBefore(shows, node.querySelector('.amount-box'));
    const go = button({ label: 'Continue from the list above', className: 'plain', onClick: () => { const look = tools.look(); const next = look && lists.numberAfterAbove(look.lines, look.chosen); if (next) tools.change('Continue numbering', ({ lines, chosen }) => lists.numberFrom(lines, chosen, next)); } });
    const row = h('div', { className: 'panel-row' }, go);
    this.updates.push(look => {
      const { value, style } = look.lead;
      const now = value === null ? style.bullet.start : value;
      node.set(now);
      shows.textContent = numberLabel(style.bullet.scheme, now);
      const next = lists.numberAfterAbove(look.lines, look.chosen);
      row.hidden = next === null || next === now;
    });
    return [node, row];
  }
  edgeTool() {
    const { tools } = this;
    const node = amount({ label: 'Bullet from the edge', unit: 'cm', min: 0, max: 50, reach: 8, step: 0.1, onInput: value => tools.change('Bullet from the edge', ({ lines, chosen }) => lists.setEdge(lines, chosen, value * CM), 'list-edge'), onDone: () => tools.done() });
    return { node, set: look => { node.set(lists.edgeOf(look.lines, look.chosen) / CM); node.name(look.lead.kind === 'number' ? 'Number from the edge' : 'Bullet from the edge'); } };
  }
  betweenTool() {
    const { tools } = this;
    const node = amount({ label: 'Space between points', unit: 'pt', min: 0, max: 400, reach: 60, step: 1, places: 1, onInput: value => tools.change('Space between points', ({ lines, chosen }) => lists.setPointSpace(lines, chosen, value), 'list-between'), onDone: () => tools.done() });
    return { node, set: look => node.set(lists.pointSpace(look.lead)) };
  }
  fontTool() {
    const { tools } = this;
    const node = select([['', 'Same as the words'], ['+mj-lt', 'Heading font'], ...MENU_FONTS.map(name => [name, name])], '', value => tools.change('Number font', ({ lines, chosen }) => lists.setMarkFont(lines, chosen, value || null)), { label: 'Number font' });
    this.updates.push(look => {
      const properties = look.lead.paragraph.child('a:pPr');
      const own = properties && properties.child('a:buFont');
      const value = own ? own.get('typeface', '') : look.lead.style.bullet.font || '';
      if (value && ![...node.options].some(option => option.value === value)) node.append(h('option', { value }, value));
      node.set(value);
    });
    return field('Font', node);
  }
}
