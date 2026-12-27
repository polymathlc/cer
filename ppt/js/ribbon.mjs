// Polymath Slides: the ribbon. One row of tools for each tab. Tabs for shapes,
// pictures, tables and charts appear when one is chosen.

import { h, button, menu, popover, closePopovers, colourPicker, numberField, select, checkbox, segmented, keepFocus, cssOf } from './ui.mjs';
import { icon } from './icons.mjs';
import { describeColor } from './color.mjs';
import { MENU_FONTS, fontStack } from './fonts.mjs';
import { shapeGallery, symbolPicker, chartKindGrid, changeChartKind } from './dialogs.mjs';
import { DESIGNS, FONT_PAIRS } from './template.mjs';
import { TRANSITIONS, readTransition } from './transition.mjs';
import { EFFECT_LIBRARY, startsAlone } from './animation.mjs';
import { TABLE_STYLES, tableOf, TableGrid, tableStylePreview, registerTableStyle, setCellFill, setCellBorders } from './table.mjs';
import * as commands from './commands.mjs';
import { fillNode } from './commands.mjs';
import { ChartModel, setChartLegend, setChartLabels, chartHasLabels, setChartTitle } from './chart.mjs';
import { element, fragment } from './xml.mjs';
import { ORDER } from './schema.mjs';
import { propertiesOf } from './styles.mjs';
import { setSpacing, startOfBody, endOfBody, formatRuns } from './text.mjs';
import { shapeId } from './deck.mjs';
import { round, clamp } from './units.mjs';

const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96];
const INK_WIDTHS = [2, 4, 7, 12];
const PENS = [['16212F', 'Black pen'], ['E0312E', 'Red pen'], ['1D5B9E', 'Blue pen'], ['1B7F4B', 'Green pen']];

export class Ribbon {
  constructor(app, tabs, bar) {
    this.app = app;
    this.tabHost = tabs;
    this.bar = bar;
    this.tab = 'home';
    this.controls = [];
    this.ink = { color: { hex: 'E0312E' }, css: '#E0312E', width: 4, marker: false };
    this.memory = { fontColour: { hex: 'C00000' }, highlight: { hex: 'FFFF00' }, fill: { scheme: 'accent1' }, line: { scheme: 'tx1' } };
    this.names = { home: 'Home', insert: 'Insert', draw: 'Draw', design: 'Design', transitions: 'Transitions', animations: 'Animations', show: 'Slide show', view: 'View', master: 'Slide master', shape: 'Shape', picture: 'Picture', table: 'Table', chart: 'Chart', media: 'Video' };
    new ResizeObserver(() => this.fold()).observe(bar);
  }
  get visibleTabs() {
    const { editor, view } = this.app;
    const base = view === 'master' ? ['home', 'insert', 'draw', 'design', 'view', 'master'] : ['home', 'insert', 'draw', 'design', 'transitions', 'animations', 'show', 'view'];
    const kind = editor && editor.view && editor.single ? editor.kindOf(editor.single) : null;
    if (kind === 'picture' || kind === 'media') base.push(kind);
    else if (kind === 'table') base.push('table');
    else if (kind === 'chart') base.push('chart', 'shape');
    else if (editor && editor.selection.length) base.push('shape');
    return base;
  }
  setTab(id) { this.tab = id; this.build(); }
  build() {
    if (!this.app.deck) return;
    this.paintTabs();
    this.controls = [];
    this.bar.replaceChildren(...this[`${this.tab}Tab`]().filter(Boolean).map(group => h('div', { className: 'group' }, group.filter(Boolean).flat())));
    this.more = button({ icon: 'more', title: 'More tools', className: 'quiet ribbon-more', onClick: () => popover(this.more, h('div', { className: 'ribbon-overflow' }, this.folded), { align: 'end', className: 'is-overflow', onClose: () => this.fold(), label: 'More tools' }) });
    this.bar.append(this.more);
    this.folded = [];
    this.refresh();
    this.fold();
  }
  // Groups that do not fit wait behind the "more" button.
  fold() {
    if (!this.more || !this.more.isConnected || this.more.getAttribute('aria-expanded')) return;
    for (const group of this.folded || []) this.bar.insertBefore(group, this.more);
    this.folded = [];
    this.more.hidden = true;
    const groups = [...this.bar.querySelectorAll(':scope > .group')];
    const room = this.bar.clientWidth - 16;
    const widths = groups.map(group => group.offsetWidth + 5);
    let total = widths.reduce((sum, width) => sum + width, 0);
    if (total <= room) return;
    this.more.hidden = false;
    for (let index = groups.length - 1; index > 0 && total > room - 44; index -= 1) { total -= widths[index]; this.folded.unshift(groups[index]); groups[index].remove(); }
  }
  paintTabs() {
    const tabs = this.visibleTabs;
    // An object that is drawn again is gone for a moment; its tab comes back with it.
    if (!tabs.includes(this.tab)) { this.left = { tab: this.tab, at: performance.now() }; this.tab = 'home'; } else if (this.left && tabs.includes(this.left.tab)) { if (this.tab === 'home' && performance.now() - this.left.at < 400) this.tab = this.left.tab; this.left = null; }
    this.names.media = tabs.includes('media') && this.app.editor.single.descendant('a:audioFile') ? 'Sound' : 'Video';
    const signature = `${tabs.join()}|${this.tab}|${this.names.media}`;
    if (signature === this.tabSignature) return;
    this.tabSignature = signature;
    this.tabHost.replaceChildren(...tabs.map(id => h('button', { type: 'button', className: `ribbon-tab${['shape', 'picture', 'media', 'table', 'chart', 'master'].includes(id) ? ' is-context' : ''}`, role: 'tab', 'aria-selected': String(id === this.tab), onmousedown: keepFocus, onclick: () => this.setTab(id) }, this.names[id])));
  }
  refresh() {
    const { app } = this;
    if (!app.deck || !app.editor || !app.editor.view) return;
    const before = this.tab;
    const known = this.tabSignature;
    this.look = app.editor.look();
    this.paintTabs();
    if (this.tab !== before) { this.build(); return; }
    if (known !== this.tabSignature && !this.bar.children.length) { this.build(); return; }
    for (const update of this.controls) update();
    if (this.widthsChanged) { this.widthsChanged = false; this.fold(); }
  }

  // ---- pieces -------------------------------------------------------------------------------
  // passing: only there while it can be used.
  cmd(id, { label = false, title = null, passing = false } = {}) {
    const command = this.app.commands[id];
    const read = () => (typeof command.label === 'function' ? command.label() : command.label);
    const node = button({ icon: command.icon, label: label ? (label === true ? read().replace(/…$/, '') : label) : '', title: title || read(), shortcut: command.shortcut, onClick: () => this.app.run(id) });
    this.controls.push(() => { node.disabled = command.enabled ? !command.enabled() : false; if (command.pressed) node.setAttribute('aria-pressed', String(Boolean(command.pressed()))); if (passing && node.hidden !== node.disabled) { node.hidden = node.disabled; this.widthsChanged = true; } });
    return node;
  }
  menuOf({ label = '', icon: glyph, title }, items, enabled = null) {
    const node = button({ label, icon: glyph, title: title || label, menu: true, onClick: event => { const content = items(node); if (Array.isArray(content)) menu(node, content, { focus: event.detail === 0 }); } });
    if (enabled) this.controls.push(() => { node.disabled = !enabled(); });
    return node;
  }
  commandMenu(options, ids, enabled = null) { return this.menuOf(options, () => ids.map(id => (id === '-' ? '-' : this.app.menuItem(id))), enabled); }
  colourSplit(options, key, apply, extra = {}) {
    const { app } = this;
    const bar = h('i', { className: 'under-colour' });
    const paint = () => { if (app.editor.view) bar.style.background = this.memory[key] ? cssOf(app.editor.view.context.colors, this.memory[key]) : 'transparent'; };
    const main = button({ icon: options.icon, title: options.title, onClick: () => apply(this.memory[key]) });
    main.append(bar);
    const arrow = button({ title: `${options.title}: choose`, className: 'split-arrow', menu: true, onClick: () => popover(arrow, colourPicker({ colors: app.editor.view.context.colors, current: this.memory[key], onPick: (color, state) => { if (color) this.memory[key] = color; apply(color, state); paint(); }, ...extra }), { label: options.title }) });
    this.controls.push(() => { paint(); const off = options.enabled ? !options.enabled() : false; main.disabled = off; arrow.disabled = off; });
    return h('div', { className: 'split' }, main, arrow);
  }

  // ---- Home ----------------------------------------------------------------------------------
  homeTab() {
    const { app } = this;
    const { editor } = app;
    const words = () => editor.textTargets().length > 0;
    const layouts = this.menuOf({ icon: 'layout', title: 'Layout' }, () => app.layoutItems(layout => app.deck.applyLayout(app.slideSelection, layout)), () => app.view !== 'master' && Boolean(app.part));
    const fresh = this.cmd('newSlide', { label: true });
    const arrow = button({ title: 'New slide with a layout', className: 'split-arrow', menu: true, onClick: () => menu(arrow, [...app.layoutItems(layout => app.newSlide(layout)).map(item => ({ ...item, checked: undefined })), '-', app.menuItem('duplicateSlide'), app.menuItem('reuse')]) });
    const listMenu = (node, kind) => menu(node, kind === 'char' ? [['•', 'Dots'], ['○', 'Circles'], ['▪', 'Squares'], ['–', 'Dashes'], ['➢', 'Arrows'], ['✓', 'Ticks'], ['★', 'Stars'], ['◆', 'Diamonds']].map(([character, label]) => ({ label: `${character}   ${label}`, onClick: () => editor.toggleList({ character, font: 'Arial', exact: true }) })) : [['arabicPeriod', '1.  2.  3.'], ['arabicParenR', '1)  2)  3)'], ['arabicParenBoth', '(1)  (2)  (3)'], ['alphaLcPeriod', 'a.  b.  c.'], ['alphaLcParenR', 'a)  b)  c)'], ['alphaLcParenBoth', '(a)  (b)  (c)'], ['alphaUcPeriod', 'A.  B.  C.'], ['romanLcPeriod', 'i.  ii.  iii.'], ['romanLcParenBoth', '(i)  (ii)  (iii)'], ['romanUcPeriod', 'I.  II.  III.'], ['circleNumDbPlain', '①  ②  ③']].map(([scheme, label]) => ({ label, onClick: () => editor.toggleList({ scheme, font: '+mj-lt' }) })).concat(['-', { node: this.startAt() }]));
    const splitList = (id, kind) => { const more = button({ title: `${app.commands[id].label}: choose`, className: 'split-arrow', menu: true, onClick: () => listMenu(more, kind) }); this.controls.push(() => { more.disabled = !words(); }); return h('div', { className: 'split' }, this.cmd(id), more); };
    return [
      [this.cmd('paste'), this.cmd('painter')],
      [h('div', { className: 'split' }, fresh, arrow), layouts],
      [this.fontField(), this.sizeField(), this.cmd('larger'), this.cmd('smaller')],
      [this.cmd('bold'), this.cmd('italic'), this.cmd('underline'), this.colourSplit({ icon: 'text-colour', title: 'Font colour', enabled: words }, 'fontColour', color => editor.setFontColour(color || { scheme: 'tx1' }), { automatic: { label: 'Automatic', color: { scheme: 'tx1' } } }), this.colourSplit({ icon: 'highlight', title: 'Highlight', enabled: words }, 'highlight', color => editor.setHighlight(color), { none: 'No highlight' }),
        this.menuOf({ icon: 'more', title: 'More for words' }, () => [app.menuItem('strike'), app.menuItem('super'), app.menuItem('sub'), '-', { label: 'Letter spacing', icon: 'spacing', items: () => [[-1.5, 'Very tight'], [-0.75, 'Tight'], [0, 'Normal'], [1.5, 'Loose'], [3, 'Very loose']].map(([points, label]) => ({ label, checked: Boolean(this.look && Math.abs(this.look.run.spacing - points) < 0.01), onClick: () => editor.formatText('Letter spacing', node => node.set('spc', Math.round(points * 100))) })) }, { label: 'Change case', icon: 'case', items: () => ['sentence', 'lower', 'upper', 'title', 'toggle'].map(mode => ({ ...app.menuItem(`case-${mode}`), icon: null })) }, '-', app.menuItem('clearFormat')], words)],
      [splitList('bullets', 'char'), splitList('numbers', 'number'), this.cmd('outdent'), this.cmd('indent')],
      [this.cmd('left'), this.cmd('centre'), this.cmd('right'), this.menuOf({ icon: 'text-middle', title: 'Place words up or down' }, () => [['t', 'Top', 'text-top'], ['ctr', 'Middle', 'text-middle'], ['b', 'Bottom', 'text-bottom']].map(([anchor, label, glyph]) => ({ label, icon: glyph, onClick: () => editor.setAnchor(anchor) })).concat(['-', app.menuItem('justify')]), words), this.menuOf({ icon: 'line-spacing', title: 'Line spacing' }, node => this.spacingMenu(node), words), this.menuOf({ icon: 'columns', title: 'Columns and direction' }, () => [[1, 'One column'], [2, 'Two columns'], [3, 'Three columns']].map(([count, label]) => ({ label, checked: Boolean(this.look && this.look.body && this.look.body.columns === count), onClick: () => editor.setBody('Columns', node => { node.set('numCol', count > 1 ? count : null); if (count > 1 && !node.has('spcCol')) node.set('spcCol', 360000); }) })).concat(['-'], [['horz', 'Words across'], ['vert', 'Turned right'], ['vert270', 'Turned left'], ['wordArtVert', 'Stacked letters']].map(([direction, label]) => ({ label, icon: direction === 'horz' ? null : 'text-direction', onClick: () => (editor.table ? editor.eachCell('Text direction', cell => cell.ensure('a:tcPr').set('vert', direction)) : editor.setBody('Text direction', node => node.set('vert', direction))) }))), words)],
      [this.shapesButton(), this.arrangeButton(), this.fillButton(), this.outlineButton()],
    ];
  }
  startAt() { const { editor } = this.app; const now = this.look && this.look.paragraph.bullet.kind === 'number' ? this.look.paragraph.bullet : { scheme: 'arabicPeriod', start: 1 }; return h('label', { className: 'field menu-field' }, h('span', null, 'Start at'), numberField({ label: 'Start at', value: now.start || 1, min: 1, max: 32767, places: 0, onChange: start => editor.formatParagraphs('Numbering', (node, style) => { const scheme = style.bullet.kind === 'number' ? style.bullet.scheme : 'arabicPeriod'; node.replaceGroup(['a:buNone', 'a:buAutoNum', 'a:buChar', 'a:buBlip'], element('a:buAutoNum', { type: scheme, startAt: start === 1 ? null : start }), ORDER.paragraph); }) })); }
  spacingMenu(node) {
    const { editor } = this.app;
    const now = this.look ? this.look.paragraph : null;
    const same = percent => Boolean(now && now.lineSpacing.percent !== undefined && Math.abs(now.lineSpacing.percent - percent) < 0.005);
    const gap = (label, name, read) => h('label', { className: 'field menu-field' }, h('span', null, label), numberField({ label, unit: 'pt', value: now && read(now).points !== undefined ? read(now).points : 0, min: 0, max: 400, step: 2, onChange: points => editor.formatParagraphs('Paragraph spacing', properties => setSpacing(properties, name, { points })) }));
    menu(node, [...[1, 1.15, 1.5, 2, 2.5, 3].map(percent => ({ label: String(percent), checked: same(percent), onClick: () => editor.formatParagraphs('Line spacing', properties => setSpacing(properties, 'a:lnSpc', { percent })) })), '-', { node: gap('Before', 'a:spcBef', style => style.before) }, { node: gap('After', 'a:spcAft', style => style.after) }]);
    return null;
  }
  fontField() {
    const { app } = this;
    const input = h('input', { type: 'text', 'aria-label': 'Font', className: 'font-name', spellcheck: false, autocomplete: 'off' });
    const node = h('div', { className: 'combo' }, input, button({ title: 'Choose a font', className: 'split-arrow', menu: true, onClick: () => this.fontMenu(node, '') }));
    input.addEventListener('focus', () => input.select());
    input.addEventListener('input', () => { const shown = this.fontMenu(node, input.value); if (shown) input.focus(); });
    input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); const first = document.querySelector('.font-menu .menu-item'); const typed = input.value.trim(); closePopovers(); if (typed) app.editor.setFont(first && first.dataset.font.toLowerCase().startsWith(typed.toLowerCase()) ? first.dataset.font : typed); app.editor.text.active ? app.editor.text.focus() : app.editor.scroller.focus(); } if (event.key === 'Escape') { closePopovers(); this.refresh(); app.editor.scroller.focus(); } });
    this.controls.push(() => { if (document.activeElement === input) return; input.value = this.look ? this.look.run.latin || '' : ''; input.disabled = !this.look; });
    return node;
  }
  fontMenu(node, typed) {
    const { app } = this;
    const theme = app.deck.themeOf(app.part);
    const wanted = typed.trim().toLowerCase();
    const fonts = [...new Set([...(this.localFonts || []), ...MENU_FONTS])].sort((a, b) => a.localeCompare(b)).filter(name => !wanted || name.toLowerCase().includes(wanted)).slice(0, 400);
    const pick = name => { closePopovers(); app.editor.setFont(name); };
    const row = (label, value, family, note = '') => { const item = h('button', { type: 'button', className: 'menu-item', dataset: { font: value }, onmousedown: keepFocus, onclick: () => pick(value) }, h('span', { className: 'menu-label', style: { fontFamily: fontStack(family) } }, label, note ? h('small', null, note) : null)); return item; };
    const list = h('div', { className: 'menu font-menu' }, wanted ? null : [h('div', { className: 'menu-heading' }, 'Theme fonts'), row(theme.majorFont.lt, '+mj-lt', theme.majorFont.lt, 'Headings'), row(theme.minorFont.lt, '+mn-lt', theme.minorFont.lt, 'Body'), h('div', { className: 'menu-heading' }, 'All fonts')], fonts.map(name => row(name, name, name)), 'queryLocalFonts' in window && !this.localFonts && !wanted ? h('button', { type: 'button', className: 'menu-item', onmousedown: keepFocus, onclick: async () => { closePopovers(); try { this.localFonts = [...new Set((await queryLocalFonts()).map(font => font.family))]; this.fontMenu(node, ''); } catch (error) { /* not allowed */ } } }, h('span', { className: 'menu-label' }, 'Show every font on this computer')) : null);
    return popover(node, list, { className: 'is-menu is-fonts', label: 'Fonts' });
  }
  sizeField() {
    const { app } = this;
    const input = h('input', { type: 'text', inputMode: 'decimal', 'aria-label': 'Font size', className: 'font-size', autocomplete: 'off' });
    const apply = () => { const size = Number.parseFloat(input.value.replace(',', '.')); if (Number.isFinite(size)) app.editor.setFontSize(clamp(size, 1, 4000)); };
    const node = h('div', { className: 'combo' }, input, button({ title: 'Choose a size', className: 'split-arrow', menu: true, onClick: () => menu(node, SIZES.map(size => ({ label: String(size), checked: Boolean(this.look && Math.abs(this.look.run.size - size) < 0.01), onClick: () => app.editor.setFontSize(size) })), { className: 'is-short' }) }));
    input.addEventListener('focus', () => input.select());
    input.addEventListener('change', apply);
    input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); input.blur(); app.editor.text.active ? app.editor.text.focus() : app.editor.scroller.focus(); } if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); app.editor.stepFontSize(event.key === 'ArrowUp' ? 1 : -1); } });
    this.controls.push(() => { if (document.activeElement === input) return; input.value = this.look ? String(round(this.look.run.size * (this.look.body ? this.look.body.fontScale || 1 : 1), 1)) : ''; input.disabled = !this.look; });
    return node;
  }
  shapesButton(label = '') { const { app } = this; return this.menuOf({ icon: 'shapes', label, title: 'Shapes' }, node => { popover(node, shapeGallery(tool => app.editor.setTool(tool)), { label: 'Shapes', className: 'is-shapes' }); }); }
  arrangeButton(label = '') { return this.commandMenu({ icon: 'arrange', label, title: 'Arrange' }, ['front', 'forward', 'backward', 'back', '-', 'group', 'ungroup', 'lock', '-', 'objectsLeft', 'objectsCentre', 'objectsRight', 'objectsTop', 'objectsMiddle', 'objectsBottom', '-', 'spreadAcross', 'spreadDown', '-', 'turnRight', 'turnLeft', 'flipAcross', 'flipDown'], () => this.app.editor.selection.length > 0); }
  fillButton() {
    const { app } = this;
    const { editor } = app;
    return this.colourSplit({ icon: 'fill', title: 'Fill', enabled: () => editor.selection.length > 0 }, 'fill', (color, state = {}) => {
      if (editor.table) { editor.eachCell('Shading', cell => setCellFill(cell, color ? fillNode({ kind: 'solid', color }) : element('a:noFill'))); return; }
      editor.editShapes('Fill', shape => commands.setFill(app.part, shape, color ? { kind: 'solid', color } : { kind: 'none' }), { merge: state.live ? 'fill' : null });
    }, { none: 'No fill' });
  }
  outlineButton() {
    const { app } = this;
    const { editor } = app;
    return this.colourSplit({ icon: 'outline', title: 'Outline', enabled: () => editor.selection.length > 0 }, 'line', (color, state = {}) => {
      if (editor.table) { this.borders(color ? { color } : { none: true }, ['left', 'right', 'top', 'bottom'], true); return; }
      editor.editShapes('Outline', shape => commands.setLine(app.part, shape, { fill: color ? { kind: 'solid', color } : { kind: 'none' } }), { merge: state.live ? 'line' : null });
    }, { none: 'No outline' });
  }

  // ---- Insert ------------------------------------------------------------------------------------
  insertTab() {
    const { app } = this;
    const symbols = this.menuOf({ icon: 'symbol', label: 'Symbol', title: 'Symbol' }, node => { symbolPicker(node, sign => app.insertWords(sign)); });
    return [
      [this.cmd('newSlide', { label: true }), this.cmd('reuse', { title: 'Slides from another file' })],
      [this.menuOf({ icon: 'table', label: 'Table', title: 'Table' }, node => { this.tablePicker(node); }), this.cmd('insertPicture', { label: true }), this.cmd('newPicture', { label: 'Paint' }), this.shapesButton('Shapes'), this.cmd('insertIcons', { label: true }), this.cmd('insertChart', { label: true }), this.cmd('insertDiagram', { label: true })],
      [this.cmd('textBox', { label: true }), this.wordArtButton(), this.cmd('equation', { label: true }), symbols],
      [this.cmd('link', { label: true }), this.cmd('newComment', { title: 'New comment' }), this.cmd('footers'), this.cmd('slideNumber'), this.cmd('date')],
      [this.commandMenu({ icon: 'video', label: 'Media', title: 'Video and sound' }, ['insertVideo', 'insertAudio'])],
    ];
  }
  tablePicker(node) {
    const { app } = this;
    const words = h('p', { className: 'hint' }, 'Choose a size');
    const cells = [];
    const grid = h('div', { className: 'table-picker' });
    const light = (rows, columns) => { cells.forEach((cell, index) => cell.classList.toggle('is-lit', Math.floor(index / 10) < rows && index % 10 < columns)); words.textContent = rows ? `${columns} across, ${rows} down` : 'Choose a size'; };
    for (let index = 0; index < 80; index += 1) { const rows = Math.floor(index / 10) + 1; const columns = (index % 10) + 1; const cell = h('button', { type: 'button', 'aria-label': `${columns} by ${rows}`, onmousedown: keepFocus, onpointerenter: () => light(rows, columns), onfocus: () => light(rows, columns), onclick: () => { closePopovers(); app.insertTable(rows, columns); } }); cells.push(cell); grid.append(cell); }
    grid.addEventListener('pointerleave', () => light(0, 0));
    let rows = 4;
    let columns = 4;
    popover(node, h('div', { className: 'table-chooser' }, words, grid, h('div', { className: 'table-size' }, numberField({ label: 'Columns', value: columns, min: 1, max: 75, places: 0, onChange: value => { columns = value; } }), h('span', null, 'by'), numberField({ label: 'Rows', value: rows, min: 1, max: 75, places: 0, onChange: value => { rows = value; } }), button({ label: 'Insert', className: 'plain', onClick: () => { closePopovers(); app.insertTable(rows, columns); } }))), { label: 'Insert table' });
  }
  wordArtButton() {
    const { app } = this;
    const colors = () => app.editor.view.context.colors;
    const looks = [
      { fill: { scheme: 'accent1' } }, { fill: { scheme: 'accent2' }, shadow: true }, { fill: { scheme: 'bg1' }, line: { scheme: 'accent1' } }, { fill: { scheme: 'accent4' }, line: { scheme: 'accent4', lumMod: 50000 } }, { fill: { scheme: 'tx1' }, shadow: true }, { gradient: ['accent1', 'accent2'] }, { gradient: ['accent5', 'accent1'] }, { gradient: ['accent4', 'accent2'], shadow: true },
    ];
    const apply = (node, look) => {
      const fill = look.gradient ? { kind: 'gradient', type: 'linear', angle: 90, stops: look.gradient.map((scheme, index) => ({ position: index, color: { scheme } })) } : { kind: 'solid', color: look.fill };
      node.replaceGroup(['a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill', 'a:grpFill'], fillNode(fill), ORDER.run);
      node.remove('a:ln', 'a:effectLst');
      if (look.line) node.place(element('a:ln', { w: 15875 }, [fillNode({ kind: 'solid', color: look.line })]), ORDER.run);
      if (look.shadow) node.place(fragment('<a:effectLst><a:outerShdw blurRad="38100" dist="25400" dir="2700000" algn="tl" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="40000"/></a:srgbClr></a:outerShdw></a:effectLst>'), ORDER.run);
      node.set('b', '1');
    };
    const preview = look => { const css = { fontWeight: 700, fontSize: '26px', lineHeight: '34px' }; if (look.gradient) Object.assign(css, { backgroundImage: `linear-gradient(180deg,${look.gradient.map(scheme => cssOf(colors(), { scheme })).join(',')})`, webkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }); else css.color = cssOf(colors(), look.fill); if (look.line) css.webkitTextStroke = `1px ${cssOf(colors(), look.line)}`; if (look.shadow) css.textShadow = '1px 2px 3px rgba(0,0,0,.4)'; return css; };
    return this.menuOf({ icon: 'wordart', label: 'Word art', title: 'Word art' }, node => {
      popover(node, h('div', { className: 'wordart' }, looks.map((look, index) => h('button', { type: 'button', 'aria-label': `Word art ${index + 1}`, onmousedown: keepFocus, onclick: () => {
        closePopovers();
        const { editor, deck, part } = app;
        if (editor.textTargets().length) { editor.formatText('Word art', properties => apply(properties, look)); return; }
        const { width, height } = deck.slideSize;
        const made = editor.change('Insert word art', () => { const shape = commands.createTextBox(deck, part, { x: width * 0.2, y: height * 0.38, width: width * 0.6, height: 923330 }, { text: 'Your words here', wrap: false }); const body = shape.child('p:txBody'); formatRuns(body, startOfBody(), endOfBody(body), properties => { apply(properties, look); properties.set('sz', 5400); }); return shape; });
        editor.select([made]);
        editor.editShapes('Insert word art', () => {}, { merge: null });
        const own = editor.transformOf(editor.single);
        editor.setTransform({ x: (width - own.width) / 2 }, { label: 'Insert word art' });
        editor.text.begin(editor.single, { where: 'all' });
        editor.drawOverlay();
      } }, h('span', { style: preview(look) }, 'Aa')))), { label: 'Word art' });
    });
  }

  // ---- Draw ------------------------------------------------------------------------------------------
  drawTab() {
    const { app } = this;
    const { editor } = app;
    const use = (ink, name) => { this.ink = { ...this.ink, ...ink }; editor.setTool({ kind: 'ink', keep: true, name, ...this.ink }); this.refresh(); };
    const isTool = name => Boolean(editor.tool && editor.tool.kind === 'ink' && editor.tool.name === name);
    const tool = (glyph, title, name, run) => { const node = button({ icon: glyph, label: title, onClick: () => { if (isTool(name)) editor.setTool(null); else run(); this.refresh(); } }); this.controls.push(() => node.setAttribute('aria-pressed', String(isTool(name)))); return node; };
    const select_ = button({ icon: 'cursor', label: 'Select', onClick: () => { editor.setTool(null); this.refresh(); } });
    this.controls.push(() => select_.setAttribute('aria-pressed', String(!editor.tool)));
    const pens = PENS.map(([hex, title]) => { const name = `pen-${hex}`; const node = button({ title, className: 'pen-button', swatch: `#${hex}`, onClick: () => { if (isTool(name)) editor.setTool(null); else use({ color: { hex }, css: `#${hex}`, marker: false }, name); this.refresh(); } }); node.insertAdjacentHTML('afterbegin', icon('pen')); this.controls.push(() => node.setAttribute('aria-pressed', String(isTool(name)))); return node; });
    const widths = segmented(INK_WIDTHS.map(width => [String(width), `${width} px`]), String(this.ink.width), width => { this.ink.width = Number(width); if (editor.tool && editor.tool.kind === 'ink') Object.assign(editor.tool, { width: Number(width) }); }, 'Pen width');
    widths.classList.add('ink-widths');
    [...widths.children].forEach((node, index) => { node.replaceChildren(h('i', { style: { width: `${5 + INK_WIDTHS[index]}px`, height: `${5 + INK_WIDTHS[index]}px` } })); });
    const colour = this.menuOf({ icon: 'palette', label: 'Colour', title: 'Pen colour' }, node => { popover(node, colourPicker({ colors: editor.view.context.colors, current: this.ink.color, onPick: color => { if (color) use({ color, css: cssOf(editor.view.context.colors, color), marker: false }, 'pen-own'); } }), { label: 'Pen colour' }); });
    return [[select_], [...pens, tool('marker', 'Highlighter', 'marker', () => use({ color: { hex: 'FFD400' }, css: '#FFD400', marker: true, width: Math.max(12, this.ink.width) }, 'marker')), tool('eraser', 'Eraser', 'eraser', () => { editor.setTool({ kind: 'ink', keep: true, name: 'eraser' }); })], [widths, colour], [h('span', { className: 'hint' }, 'What you draw becomes a shape you can move and recolour.')]];
  }

  // ---- Design --------------------------------------------------------------------------------------------
  designTab() {
    const { app } = this;
    const strip = h('div', { className: 'design-strip' }, DESIGNS.map(design => { const [dk1, lt1, dk2, lt2, ...accents] = design.colors; const opening = design.opening && design.opening.background; const back = design.dark ? dk1 : lt1; const first = opening ? { tx2: dk2, bg2: lt2, accent1: accents[0], accent3: accents[2] }[(opening.color || {}).scheme] || accents[0] : back; const light = design.dark || ['tx2', 'accent1'].includes(((opening || {}).color || {}).scheme) || (opening && opening.kind === 'gradient'); return h('button', { type: 'button', className: 'design', title: design.name, 'aria-label': `${design.name} design`, onmousedown: keepFocus, onclick: () => app.useDesign(design), style: { background: `#${opening && opening.kind === 'gradient' ? accents[0] : first}` } }, h('b', { style: { fontFamily: fontStack(design.fonts[0]), color: light ? '#fff' : `#${dk1}` } }, 'Aa'), h('i', null, accents.slice(0, 5).map(hex => h('em', { style: { background: `#${hex}` } })))); }));
    const colours = this.menuOf({ icon: 'palette', label: 'Colours', title: 'Theme colours' }, node => { popover(node, h('div', { className: 'theme-colours' }, h('h3', null, 'Theme colours'), DESIGNS.map(design => h('button', { type: 'button', onmousedown: keepFocus, onclick: () => { closePopovers(); app.useColours(design.name, design.colors); } }, h('i', null, design.colors.slice(2, 10).map(hex => h('em', { style: { background: `#${hex}` } }))), h('span', null, design.name))), button({ label: 'Choose my own…', className: 'plain', onClick: () => { closePopovers(); this.ownColours(); } })), { label: 'Theme colours' }); });
    const fonts = this.menuOf({ icon: 'fonts', label: 'Fonts', title: 'Theme fonts' }, () => FONT_PAIRS.map(([major, minor]) => ({ label: major === minor ? major : `${major} and ${minor}`, font: fontStack(major), onClick: () => app.useFonts(major, [major, minor]) })));
    const background = button({ icon: 'background', label: 'Background', onClick: () => { app.editor.clear(); if (app.panel !== 'format') app.showPanel('format'); } });
    return [[strip], [colours, fonts, background], [this.cmd('size', { label: 'Slide size' }), app.view === 'master' ? null : this.cmd('master', { label: true })]];
  }
  async ownColours() {
    const { app } = this;
    const { dialog } = await import('./ui.mjs');
    const theme = app.deck.themeOf(app.part);
    const names = [['dk1', 'Text, dark'], ['lt1', 'Background, light'], ['dk2', 'Text 2'], ['lt2', 'Background 2'], ['accent1', 'Accent 1'], ['accent2', 'Accent 2'], ['accent3', 'Accent 3'], ['accent4', 'Accent 4'], ['accent5', 'Accent 5'], ['accent6', 'Accent 6'], ['hlink', 'Link'], ['folHlink', 'Visited link']];
    const { rgbToHex } = await import('./color.mjs');
    const inputs = names.map(([key, label]) => h('label', { className: 'field' }, h('span', null, label), h('input', { type: 'color', value: `#${rgbToHex(theme.colors[key]).toLowerCase()}`, 'aria-label': label })));
    const answer = await dialog({ title: 'My theme colours', content: h('div', { className: 'form two-up' }, inputs), actions: [{ label: 'Cancel', value: null }, { label: 'Use these', primary: true, onClick: () => inputs.map(node => node.querySelector('input').value.slice(1).toUpperCase()) }] }).done;
    if (answer) app.useColours('My colours', answer);
  }

  // ---- Transitions -------------------------------------------------------------------------------------------
  gallery(items, isChosen, onPick) {
    const nodes = items.map(item => { const node = h('button', { type: 'button', className: 'effect-card', title: item.name, onmousedown: keepFocus, onclick: () => onPick(item) }, h('i', { html: icon(item.icon, 20) }), h('span', null, item.name)); node.item = item; return node; });
    const strip = h('div', { className: 'effect-strip' }, nodes);
    this.controls.push(() => { for (const node of nodes) node.setAttribute('aria-pressed', String(isChosen(node.item))); });
    return strip;
  }
  transitionsTab() {
    const { app } = this;
    const now = () => (app.part && app.deck.kindOf(app.part) === 'slide' ? readTransition(app.part.root) : { type: 'none', option: '', duration: 700, onClick: true, after: null });
    const glyphs = { none: 'close', morph: 'change-shape', fade: 'transparency', push: 'upload', wipe: 'flip-across', split: 'split', cut: 'cut', cover: 'front', pull: 'back', randomBar: 'align-centre', circle: 'loop', diamond: 'effects', plus: 'plus', wheel: 'clock', wedge: 'pie', zoom: 'zoom-in', blinds: 'justify', checker: 'grid', dissolve: 'more', flip: 'flip-across', prism: 'object', gallery: 'cards', doors: 'merge', reveal: 'eye' };
    const list = TRANSITIONS.map(item => ({ ...item, icon: glyphs[item.id] || 'star' }));
    const shown = this.gallery(list.filter(item => ['none', 'morph', 'fade', 'push', 'wipe', 'zoom'].includes(item.id)), item => now().type === item.id, item => { app.setTransition({ type: item.id }); this.refresh(); });
    const more = this.menuOf({ label: 'More', title: 'More transitions' }, () => [{ heading: 'Quiet' }, ...list.filter(item => item.group === 'Subtle'), { heading: 'Lively' }, ...list.filter(item => item.group === 'Exciting')].map(item => (item.heading ? item : { label: item.name, icon: item.icon, checked: now().type === item.id || undefined, onClick: () => { app.setTransition({ type: item.id }); this.refresh(); } })));
    const direction = this.menuOf({ label: 'Direction', icon: 'arrange', title: 'Direction' }, () => { const definition = TRANSITIONS.find(item => item.id === now().type); return (definition && definition.options ? definition.options : []).map(([option, label]) => ({ label, checked: now().option === option || undefined, onClick: () => app.setTransition({ option }) })); }, () => { const definition = TRANSITIONS.find(item => item.id === now().type); return Boolean(definition && definition.options); });
    const duration = numberField({ label: 'Transition length', unit: 's', value: now().duration / 1000, min: 0.1, max: 20, step: 0.25, onChange: value => app.setTransition({ duration: value * 1000 }, { preview: false }) });
    const click = checkbox('On click', now().onClick, on => app.setTransition({ onClick: on }, { preview: false }));
    const after = checkbox('After', now().after !== null, on => { app.setTransition({ after: on ? 5000 : null }, { preview: false }); this.refresh(); });
    const wait = numberField({ label: 'Move on after', unit: 's', value: (now().after || 5000) / 1000, min: 0, max: 3600, step: 1, onChange: value => { app.setTransition({ after: value * 1000 }, { preview: false }); this.refresh(); } });
    this.controls.push(() => { const state = now(); duration.set(state.duration / 1000); click.set(state.onClick); after.set(state.after !== null); wait.set((state.after === null ? 5000 : state.after) / 1000); wait.input.disabled = state.after === null; });
    return [[this.cmd('previewTransition', { label: true })], [shown, more], [direction, h('label', { className: 'field' }, h('span', null, 'Lasts'), duration)], [h('span', { className: 'group-name' }, 'Next slide'), click, after, wait], [button({ label: 'All slides', title: 'Use on all slides', icon: 'cards', onClick: () => { app.setTransition({}, { all: true, preview: false }); } })]];
  }

  // ---- Animations ---------------------------------------------------------------------------------------------------
  animationsTab() {
    const { app } = this;
    const { editor } = app;
    const enabled = () => editor.selection.length > 0 && app.deck.kindOf(app.part) === 'slide';
    const glyph = { entr: 'effect-in', emph: 'effect-emphasis', exit: 'effect-out', path: 'effect-path' };
    const cards = this.gallery(EFFECT_LIBRARY.filter(item => ['appear', 'fade-in', 'fly-in', 'wipe-in', 'zoom-in', 'pulse', 'fade-out'].includes(item.id)).map(item => ({ ...item, icon: glyph[item.presetClass] })), () => false, item => app.animate(item));
    this.controls.push(() => { for (const node of cards.children) node.disabled = !enabled(); });
    const kinds = [['entr', 'Coming in'], ['emph', 'Standing out'], ['exit', 'Going out'], ['path', 'Moving along']];
    const menus = kinds.map(([kind, label]) => this.menuOf({ icon: glyph[kind], label, title: label }, () => EFFECT_LIBRARY.filter(item => item.presetClass === kind).map(item => (item.options && item.options.length > 1 ? { label: item.name, items: item.options.map(([option, name]) => ({ label: name, onClick: () => app.animate(item, option) })) } : { label: item.name, onClick: () => app.animate(item) })), enabled));
    const lines = checkbox('Line by line', Boolean(app.byParagraph), on => { app.byParagraph = on; });
    return [[this.cmd('playAnimations', { label: 'Preview' })], [cards], menus, [lines], [this.cmd('motionPanel', { label: 'Order and timing' }), this.cmd('clearAnimations')]];
  }

  // ---- Slide show and View -----------------------------------------------------------------------------------------------
  showTab() {
    const { app } = this;
    const settings = () => { const part = app.deck.presentationPart.relationships.map(item => app.deck.package.part(item.target)).find(item => item && /presProps/.test(item.contentType)); return part || null; };
    const node = () => { const part = settings(); return part ? part.root.child('p:showPr') : null; };
    const change = (name, value) => app.deck.edit('Slide show', () => { const part = settings(); if (!part) return; const holder = part.root.ensure('p:showPr', ['p:htmlPubPr', 'p:webPr', 'p:prnPr', 'p:showPr', 'p:clrMru', 'p:extLst']); if (!holder.elements.length) holder.append(element('p:present')); holder.set(name, value); part.touch(); });
    const loop = checkbox('Repeat until I stop it', Boolean(node() && node().flag('loop')), on => change('loop', on ? '1' : null));
    const timings = checkbox('Use slide timings', !node() || node().flag('useTimings', true), on => change('useTimings', on ? null : '0'));
    return [[this.cmd('present', { label: 'From the start' }), this.cmd('presentHere', { label: 'From this slide' }), this.cmd('presenter', { label: true })], [this.cmd('rehearse', { label: 'Rehearse' }), this.cmd('hideSlide', { label: true })], [loop, timings]];
  }
  viewTab() { return [[this.cmd('normal', { label: 'Normal' }), this.cmd('sorterView', { label: true }), this.cmd('master', { label: true })], [this.cmd('notes', { label: true }), this.cmd('objectsPanel', { label: true }), this.cmd('formatPanel', { label: 'Format' })], [this.cmd('grid', { label: true })], [this.cmd('zoomOut'), this.cmd('zoomIn'), this.cmd('zoomFit', { label: true }), this.cmd('zoomFull', { label: '100%' })]]; }
  masterTab() {
    const { app } = this;
    return [[this.cmd('addLayout', { label: true }), this.cmd('renameLayout'), this.cmd('deleteLayout')], [this.menuOf({ icon: 'plus', label: 'Placeholder', title: 'Insert placeholder' }, () => [['obj', 'Content', 'layout'], ['body', 'Text', 'text-box'], ['pic', 'Picture', 'picture'], ['chart', 'Chart', 'chart'], ['tbl', 'Table', 'table'], ['media', 'Video', 'video']].map(([type, label, glyph]) => ({ label, icon: glyph, onClick: () => app.insertPlaceholder(type) })), () => app.deck.kindOf(app.part) === 'layout')], [button({ icon: 'check', label: 'Close master view', className: 'primary', onClick: () => app.setView('normal') })], [h('span', { className: 'hint' }, 'What you put here shows on every slide that uses it.')]];
  }

  // ---- when something is chosen --------------------------------------------------------------------------------------------------
  sizeGroup() {
    const { editor } = this.app;
    const CM = 360000;
    const make = (label, key) => { const node = numberField({ label, unit: 'cm', value: 0, min: 0, step: 0.1, onChange: value => editor.setTransform(own => { const next = { [key]: value * CM }; const picture = editor.single && editor.single.name === 'p:pic'; if (picture) { const other = key === 'width' ? 'height' : 'width'; next[other] = own[other] * value * CM / Math.max(own[key], 1); } return next; }, { label: 'Size' }) }); this.controls.push(() => { const shape = editor.selection[0]; const own = shape && editor.view.frameOf(shape) ? editor.transformOf(shape) : null; if (own) node.set(own[key] / CM); }); return h('label', { className: 'field' }, h('span', null, label), node); };
    return [make('W', 'width'), make('H', 'height')];
  }
  shapeTab() {
    const { app } = this;
    const { editor } = app;
    const change = this.menuOf({ icon: 'change-shape', title: 'Change shape' }, node => { popover(node, shapeGallery(tool => { if (tool.preset) editor.editShapes('Change shape', shape => { if (shape.name === 'p:sp' || shape.name === 'p:pic') commands.changeGeometry(app.part, shape, tool.preset); }); }, { lines: false }), { label: 'Change shape', className: 'is-shapes' }); }, () => editor.selection.some(shape => shape.name === 'p:sp' || shape.name === 'p:pic'));
    const weight = this.menuOf({ icon: 'line-spacing', title: 'Line width and dashes' }, () => [...[0.25, 0.5, 1, 1.5, 2.25, 3, 4.5, 6].map(points => ({ label: `${points} pt`, onClick: () => editor.editShapes('Line width', shape => commands.setLine(app.part, shape, { width: points / 0.75 })) })), '-', ...[['solid', 'Solid'], ['sysDot', 'Dots'], ['dash', 'Dashes'], ['lgDashDot', 'Long dash dot']].map(([dash, label]) => ({ label, onClick: () => editor.editShapes('Dashes', shape => commands.setLine(app.part, shape, { dash })) })), '-', { label: 'Arrow at the end', onClick: () => editor.editShapes('Arrow', shape => commands.setLine(app.part, shape, { tail: { type: 'triangle' } })) }, { label: 'Arrow at the start', onClick: () => editor.editShapes('Arrow', shape => commands.setLine(app.part, shape, { head: { type: 'triangle' } })) }, { label: 'No arrows', onClick: () => editor.editShapes('Arrow', shape => commands.setLine(app.part, shape, { head: null, tail: null })) }]);
    return [[this.cmd('editDiagram', { label: true, passing: true }), this.cmd('smartArt', { label: true, passing: true }), this.stylesButton(), this.fillButton(), this.outlineButton(), weight, this.effectsButton()], [change, this.shapesButton('Insert')], [this.cmd('front'), this.cmd('back'), this.arrangeButton('Arrange')], this.sizeGroup(), [this.cmd('formatPanel', { label: 'Format' }), this.cmd('objectsPanel')]];
  }
  // The theme's own ready-made looks: six strengths of each colour.
  stylesButton() {
    const { app } = this;
    const { editor } = app;
    const accents = ['dk1', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'];
    const rows = [
      { name: 'Outline', line: 2, fill: 1, effect: 0, font: 'dk1', fillColor: () => 'lt1' }, { name: 'Filled', line: 2, fill: 1, effect: 0, font: 'lt1', shade: true }, { name: 'Filled, light line', line: 3, fill: 1, effect: 1, font: 'lt1', lineColor: 'lt1' }, { name: 'Soft', line: 1, fill: 2, effect: 1, font: 'dk1' }, { name: 'Shaded', line: 0, fill: 3, effect: 3, font: 'lt1' },
    ];
    return this.menuOf({ icon: 'wand', label: 'Styles', title: 'Ready-made styles' }, node => {
      const colors = editor.view.context.colors;
      const looks = rows.flatMap(row => accents.map(accent => { const back = row.fillColor ? cssOf(colors, { scheme: 'bg1' }) : row.fill === 2 ? cssOf(colors, { scheme: accent, tint: 60000 }) : cssOf(colors, { scheme: accent }); return h('button', { type: 'button', title: `${row.name}, ${accent === 'dk1' ? 'dark' : accent.replace('accent', 'accent ')}`, 'aria-label': `${row.name} ${accent}`, onmousedown: keepFocus, style: { background: back, color: row.font === 'lt1' ? cssOf(colors, { scheme: 'bg1' }) : cssOf(colors, { scheme: 'tx1' }), borderColor: row.lineColor ? '#fff' : cssOf(colors, { scheme: accent, ...(row.shade ? { shade: 50000 } : {}) }), boxShadow: row.effect === 3 ? '0 2px 4px rgba(0,0,0,.35)' : 'none' }, onclick: () => { closePopovers(); editor.editShapes('Shape style', shape => { if (shape.name !== 'p:sp' && shape.name !== 'p:cxnSp') return; const properties = propertiesOf(shape); properties.remove('a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill', 'a:ln', 'a:effectLst'); shape.remove('p:style'); const color = (scheme, change = '') => `<a:schemeClr val="${scheme}">${change}</a:schemeClr>`; shape.place(fragment(`<p:style><a:lnRef idx="${row.line}">${color(row.lineColor || accent, row.shade ? '<a:shade val="50000"/>' : '')}</a:lnRef><a:fillRef idx="${row.fill}">${color(row.fillColor ? 'lt1' : accent)}</a:fillRef><a:effectRef idx="${row.effect}">${color(accent)}</a:effectRef><a:fontRef idx="minor">${color(row.font)}</a:fontRef></p:style>`), ORDER.shape); }); } }, 'Abc'); }));
      popover(node, h('div', { className: 'styles' }, looks), { label: 'Ready-made styles' });
    }, () => editor.selection.some(shape => shape.name === 'p:sp' || shape.name === 'p:cxnSp'));
  }
  effectsButton() {
    const { app } = this;
    const { editor } = app;
    const set = effects => () => editor.editShapes('Effects', shape => commands.setEffects(app.part, shape, effects, editor.view.context.effects(shape)));
    const shadow = (blur, distance, direction, strength = 40000) => ({ blur, distance, direction, color: { hex: '000000', alpha: strength }, align: 'ctr' });
    return this.menuOf({ icon: 'effects', title: 'Effects' }, () => [{ heading: 'Shadow' }, { label: 'None', onClick: set({ shadow: null }) }, { label: 'Soft, below', onClick: set({ shadow: shadow(12, 5, 90, 30000) }) }, { label: 'To the lower right', onClick: set({ shadow: shadow(6, 4, 45) }) }, { label: 'All round', onClick: set({ shadow: shadow(14, 0, 0, 35000) }) }, { heading: 'More' }, { label: 'Glow', onClick: set({ glow: { radius: 10, color: { scheme: 'accent2', alpha: 40000 } } }) }, { label: 'Soft edges', onClick: set({ softEdge: { radius: 10 } }) }, { label: 'Reflection', onClick: set({ reflection: { blur: 1, startOpacity: 0.45, endOpacity: 0, endPosition: 0.45, distance: 2 } }) }, { label: 'Remove all effects', onClick: set({ shadow: null, innerShadow: null, glow: null, softEdge: null, reflection: null, blur: null }) }, '-', { label: 'More settings…', onClick: () => { if (app.panel !== 'format') app.showPanel('format'); } }], () => editor.selection.length > 0);
  }
  pictureTab() {
    const { app } = this;
    const { editor } = app;
    const isMedia = editor.single && editor.kindOf(editor.single) === 'media';
    const look = (label, changes) => ({ label, onClick: () => editor.editShapes('Picture', shape => { if (shape.name === 'p:pic') commands.setPictureLook(app.part, shape, changes); }) });
    const frame = this.menuOf({ icon: 'change-shape', label: 'Shape', title: 'Picture shape' }, node => { popover(node, shapeGallery(tool => { if (tool.preset) editor.editShapes('Picture shape', shape => commands.changeGeometry(app.part, shape, tool.preset)); }, { lines: false }), { label: 'Picture shape', className: 'is-shapes' }); });
    const styles = this.menuOf({ icon: 'wand', label: 'Styles', title: 'Picture styles' }, () => [
      ['Plain', 'rect', { fill: { kind: 'none' } }, {}], ['Rounded', 'roundRect', { fill: { kind: 'none' } }, {}], ['Rounded with shadow', 'roundRect', { fill: { kind: 'none' } }, { shadow: { blur: 16, distance: 6, direction: 90, color: { hex: '000000', alpha: 35000 }, align: 'ctr' } }], ['White frame', 'rect', { fill: { kind: 'solid', color: { hex: 'FFFFFF' } }, width: 9 }, { shadow: { blur: 10, distance: 3, direction: 90, color: { hex: '000000', alpha: 35000 }, align: 'ctr' } }], ['Thin line', 'rect', { fill: { kind: 'solid', color: { scheme: 'tx1' } }, width: 1.5 }, {}], ['Circle', 'ellipse', { fill: { kind: 'none' } }, {}], ['Soft edges', 'rect', { fill: { kind: 'none' } }, { softEdge: { radius: 18 } }], ['Reflection', 'rect', { fill: { kind: 'none' } }, { reflection: { blur: 1, startOpacity: 0.45, endOpacity: 0, endPosition: 0.35, distance: 1 } }],
    ].map(([label, preset, line, effects]) => ({ label, onClick: () => editor.editShapes('Picture style', shape => { if (shape.name !== 'p:pic') return; commands.changeGeometry(app.part, shape, preset, preset === 'roundRect' ? { adj: 6000 } : null); commands.setLine(app.part, shape, line); commands.setEffects(app.part, shape, { shadow: null, glow: null, softEdge: null, reflection: null, ...effects }); }) })));
    const crop = this.menuOf({ icon: 'crop', label: 'Crop', title: 'Crop' }, () => [{ label: 'Crop by hand', icon: 'crop', onClick: () => app.run('crop') }, '-', ...[['Square', 1], ['4:3', 4 / 3], ['16:9', 16 / 9], ['3:2', 1.5], ['Upright 3:4', 0.75]].map(([label, ratio]) => ({ label, onClick: () => editor.startCrop(ratio) }))]);
    const adjust = this.menuOf({ icon: 'sun', label: 'Adjust', title: 'Brightness and colour' }, () => [{ heading: 'Brightness' }, look('Brighter', { brightness: 0.2 }), look('Darker', { brightness: -0.2 }), { heading: 'Contrast' }, look('More', { contrast: 0.25 }), look('Less', { contrast: -0.25 }), { heading: 'Colour' }, look('As it is', { recolour: null }), look('Greys', { recolour: 'grayscale' }), look('Black and white', { recolour: 'blackwhite' }), look('Sepia', { recolour: 'sepia' }), look('Theme tint', { recolour: 'accent1' }), '-', look('Reset picture', { reset: true })]);
    return [isMedia ? [this.cmd('playMedia', { label: true }), this.startMenu()] : [this.cmd('editPicture', { label: 'Photo editor' }), crop, adjust, this.cmd('changePicture', { label: 'Change' })], [styles, frame, this.outlineButton(), this.effectsButton()], [this.cmd('front'), this.cmd('back'), this.arrangeButton('Arrange')], [...this.sizeGroup(), isMedia ? null : this.cmd('originalSize')], [this.cmd('formatPanel', { label: 'Format' })]];
  }
  mediaTab() { return this.pictureTab(); }
  startMenu() {
    const { app } = this;
    const node = () => { const id = app.editor.single ? shapeId(app.editor.single) : 0; const timing = app.part.root.child('p:timing'); return timing ? [...timing.descendants('p:cMediaNode')].find(item => item.descendant('p:spTgt') && item.descendant('p:spTgt').number('spid') === id) : null; };
    return this.menuOf({ label: 'Playing', icon: 'loop', title: 'How it plays' }, () => [{ label: 'Start by itself', checked: Boolean(app.editor.single && startsAlone(app.part.root, shapeId(app.editor.single))), onClick: () => app.toggleFilmStart() }, { label: 'Repeat until stopped', checked: Boolean(node() && node().child('p:cTn').get('repeatCount') === 'indefinite'), onClick: () => app.editor.change('Playback', () => { const time = node() && node().child('p:cTn'); if (time) time.set('repeatCount', time.get('repeatCount') === 'indefinite' ? null : 'indefinite'); }) }, { label: 'No sound', checked: Boolean(node() && node().flag('mute')), onClick: () => app.editor.change('Playback', () => { const media = node(); if (media) media.set('mute', media.flag('mute') ? null : '1'); }) }]);
  }

  // ---- Table --------------------------------------------------------------------------------------------------------------------------------
  borders(line, sides, keep = false) {
    const { app } = this;
    const { editor } = app;
    const range = editor.cellRange;
    if (!range) return;
    const make = () => (line.none ? null : fragment(`<a:lnL w="${Math.round((line.width || this.borderWidth || 1) * 12700)}" cap="flat" cmpd="sng" algn="ctr"><a:prstDash val="solid"/><a:round/><a:headEnd type="none" w="med" len="med"/><a:tailEnd type="none" w="med" len="med"/></a:lnL>`));
    editor.change('Borders', () => {
      const grid = new TableGrid(tableOf(range.shape));
      const inner = sides.includes('inside');
      const all = sides.includes('all') || keep;
      for (let row = range.top; row <= range.bottom; row += 1) for (let column = range.left; column <= range.right; column += 1) {
        const cell = grid.cell(row, column);
        if (!cell) continue;
        const want = side => { const edge = { left: column === range.left, right: column === range.right, top: row === range.top, bottom: row === range.bottom }[side]; return all || (edge ? sides.includes(side) || sides.includes('outside') : inner); };
        for (const side of ['left', 'right', 'top', 'bottom']) {
          if (!want(side)) continue;
          const node = make();
          if (node) node.insertAt(0, fillNode({ kind: 'solid', color: line.color || this.memory.line }));
          setCellBorders(cell, [side], node);
          // The neighbour shares this edge.
          const [r, c, other] = { left: [row, column - 1, 'right'], right: [row, column + 1, 'left'], top: [row - 1, column, 'bottom'], bottom: [row + 1, column, 'top'] }[side];
          const neighbour = r >= 0 && c >= 0 ? grid.cell(r, c) : null;
          if (neighbour) setCellBorders(neighbour, [other], node ? node.clone() : null);
        }
      }
    });
  }
  tableTab() {
    const { app } = this;
    const { editor } = app;
    const properties = () => (editor.table ? tableOf(editor.table).child('a:tblPr') : null);
    const part = (label, name) => { const node = checkbox(label, Boolean(properties() && properties().flag(name)), on => editor.change('Table options', () => tableOf(editor.table).ensure('a:tblPr').set(name, on ? '1' : null))); this.controls.push(() => { if (properties()) node.set(properties().flag(name)); }); return node; };
    const styles = this.menuOf({ icon: 'wand', label: 'Styles', title: 'Table styles' }, node => {
      const { context } = editor.view;
      const groups = new Map();
      for (const style of TABLE_STYLES) { const group = style.family; if (!groups.has(group)) groups.set(group, []); groups.get(group).push(style); }
      popover(node, h('div', { className: 'table-styles' }, [...groups].map(([name, list]) => [h('h3', null, name), h('div', null, list.map(style => { const look = tableStylePreview(style.id, context); return h('button', { type: 'button', title: style.name, 'aria-label': style.name, onmousedown: keepFocus, onclick: () => { closePopovers(); editor.change('Table style', () => { registerTableStyle(app.deck, style.id); const holder = tableOf(editor.table).ensure('a:tblPr').ensure('a:tableStyleId', ORDER.tableProperties); holder.textContent = style.id; }); } }, look.map(row => h('i', null, row.map(css => h('em', { style: typeof css === 'string' ? { background: css } : css }))))); }))])), { label: 'Table styles', className: 'is-table-styles' });
    });
    const lines = this.menuOf({ icon: 'borders', label: 'Borders', title: 'Borders' }, () => [{ label: 'All lines', onClick: () => this.borders({}, ['all']) }, { label: 'Outside', onClick: () => this.borders({}, ['outside']) }, { label: 'Inside', onClick: () => this.borders({}, ['inside']) }, { label: 'Top', onClick: () => this.borders({}, ['top']) }, { label: 'Bottom', onClick: () => this.borders({}, ['bottom']) }, { label: 'Left', onClick: () => this.borders({}, ['left']) }, { label: 'Right', onClick: () => this.borders({}, ['right']) }, { label: 'No lines', onClick: () => this.borders({ none: true }, ['all']) }, '-', { label: 'Line width', items: () => [0.5, 1, 1.5, 2.25, 3, 4.5].map(width => ({ label: `${width} pt`, checked: (this.borderWidth || 1) === width, onClick: () => { this.borderWidth = width; } })) }]);
    const anchor = this.menuOf({ icon: 'text-middle', title: 'Place words in the cell' }, () => [['t', 'Top', 'text-top'], ['ctr', 'Middle', 'text-middle'], ['b', 'Bottom', 'text-bottom']].map(([value, label, glyph]) => ({ label, icon: glyph, onClick: () => editor.setAnchor(value) })));
    const margins = this.menuOf({ icon: 'size', title: 'Cell margins' }, () => [['Normal', null], ['None', 0], ['Narrow', 45720], ['Wide', 182880]].map(([label, value]) => ({ label, onClick: () => editor.eachCell('Cell margins', cell => { const holder = cell.ensure('a:tcPr'); for (const name of ['marL', 'marR', 'marT', 'marB']) holder.set(name, value === null ? null : name === 'marT' || name === 'marB' ? Math.round(value / 2) : value); }) })));
    return [[styles, this.fillButton(), lines], [this.cmd('rowAbove'), this.cmd('rowBelow'), this.cmd('columnLeft'), this.cmd('columnRight'), this.cmd('deleteRow'), this.cmd('deleteColumn')], [this.cmd('mergeCells', { label: 'Merge' }), this.cmd('splitCell', { label: 'Split' })], [this.cmd('evenRows'), this.cmd('evenColumns'), anchor, margins], [part('Header row', 'firstRow'), part('Stripes', 'bandRow'), part('First column', 'firstCol'), part('Total row', 'lastRow')], [this.arrangeButton()]];
  }
  chartTab() {
    const { app } = this;
    const { editor } = app;
    const chart = () => app.chartPart;
    const model = () => new ChartModel(chart(), editor.view.context);
    const change = (label, action) => editor.deck.edit(label, () => { action(chart()); chart().touch(); });
    const kinds = this.menuOf({ icon: 'chart', label: 'Chart type', title: 'Chart type' }, node => { popover(node, chartKindGrid(model().kind, kind => { closePopovers(); changeChartKind(app, chart(), kind); }), { label: 'Chart type', className: 'is-kinds' }); });
    const legend = this.menuOf({ label: 'Legend', icon: 'bullets', title: 'Legend' }, () => [[null, 'None'], ['r', 'Right'], ['b', 'Bottom'], ['t', 'Top'], ['l', 'Left']].map(([position, label]) => ({ label, checked: (model().legend ? model().legend.position : null) === position || undefined, onClick: () => change('Legend', part => setChartLegend(part.root, position)) })));
    const labels = button({ label: 'Numbers', icon: 'slide-number', title: 'Show numbers on the chart', onClick: () => change('Chart labels', part => setChartLabels(part.root, !chartHasLabels(part.root))) });
    this.controls.push(() => { if (chart()) labels.setAttribute('aria-pressed', String(chartHasLabels(chart().root))); });
    const title = button({ label: 'Title', icon: 'text-box', title: 'Chart title', onClick: () => change('Chart title', part => setChartTitle(part.root, model().title ? null : 'Chart title')) });
    this.controls.push(() => { if (chart()) title.setAttribute('aria-pressed', String(Boolean(model().title))); });
    return [[this.cmd('chartData', { label: 'Edit data' }), kinds], [title, legend, labels], [this.arrangeButton('Arrange')], this.sizeGroup(), [this.cmd('formatPanel', { label: 'Format' })]];
  }
}
export { describeColor, select };
