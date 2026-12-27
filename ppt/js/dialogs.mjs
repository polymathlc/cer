// Polymath Slides: the windows that ask for more than a click.

import { h, button, dialog, field, select, checkbox, numberField, segmented, toast, popover, closePopovers, keepFocus, shortcutLabel, chooseFiles } from './ui.mjs';
import { icon } from './icons.mjs';
import { ChartModel, CHART_KINDS, setChartData, setChartKind, sampleData } from './chart.mjs';
import { parseEquation, renderMath, mathToSource, equationRun } from './math.mjs';
import { presetGeometry } from './geometry.mjs';
import { readLink, safeAddress } from './links.mjs';
import { finishLayout, SlideRenderer } from './render.mjs';
import { MediaStore } from './media.mjs';
import { shapesIn, allShapes, placeholderOf, family } from './deck.mjs';
import { findInBody, bodyText } from './text.mjs';
import { tableOf, TableGrid } from './table.mjs';
import { round } from './units.mjs';

const CM = 360000;

// ---- charts --------------------------------------------------------------------------
const asNumber = text => { const plain = String(text).replace(/[,\s$€£¥%]/g, ''); return plain !== '' && Number.isFinite(Number(plain)) ? Number(plain) : null; };
// Rows in, rows out: a small grid that takes a paste from Excel.
export function dataGrid(rows, { onChange = () => {} } = {}) {
  let data = rows.map(row => row.map(value => (value === null || value === undefined ? '' : String(value))));
  const holder = h('div', { className: 'grid-holder' });
  const paint = (focus = null) => {
    const width = Math.max(...data.map(row => row.length));
    data = data.map(row => [...row, ...Array.from({ length: width - row.length }, () => '')]);
    const table = h('table', { className: 'data-grid' });
    data.forEach((row, r) => {
      table.append(h('tr', null, h('th', null, r ? h('button', { type: 'button', title: 'Remove this row', 'aria-label': `Remove row ${r}`, onclick: () => { if (data.length > 2) { data.splice(r, 1); paint(); onChange(); } }, html: icon('close', 11) }) : ''), row.map((value, c) => {
        const input = h('input', { type: 'text', value, 'aria-label': `Row ${r + 1}, column ${c + 1}`, dataset: { r, c, keepEnter: '1' }, disabled: r === 0 && c === 0, className: r === 0 || c === 0 ? 'is-head' : asNumber(value) === null && value !== '' ? 'is-wrong' : '' });
        input.addEventListener('input', () => { data[r][c] = input.value; if (r && c) input.classList.toggle('is-wrong', input.value !== '' && asNumber(input.value) === null); onChange(); });
        input.addEventListener('paste', event => { const text = event.clipboardData.getData('text/plain'); if (!/[\t\n]/.test(text.trim())) return; event.preventDefault(); text.replace(/\r/g, '').replace(/\n$/, '').split('\n').forEach((line, dr) => line.split('\t').forEach((cell, dc) => { while (data.length <= r + dr) data.push(Array.from({ length: data[0].length }, () => '')); while (data[r + dr].length <= c + dc) data[r + dr].push(''); if (r + dr || c + dc) data[r + dr][c + dc] = cell.trim(); })); paint([r, c]); onChange(); });
        input.addEventListener('keydown', event => { const move = { Enter: [event.shiftKey ? -1 : 1, 0], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[event.key]; if (!move) return; event.preventDefault(); if (event.key === 'Enter' && r === data.length - 1 && !event.shiftKey) { data.push(Array.from({ length: data[0].length }, () => '')); paint([r + 1, c]); return; } const next = holder.querySelector(`input[data-r="${r + move[0]}"][data-c="${c}"]`); if (next) { next.focus(); next.select(); } });
        return h('td', null, input);
      })));
    });
    const feet = h('tr', null, h('th'), data[0].map((name, c) => h('td', { className: 'grid-foot' }, c ? h('button', { type: 'button', title: 'Remove this column', 'aria-label': `Remove column ${c}`, onclick: () => { if (data[0].length > 2) { data = data.map(row => row.filter((value, index) => index !== c)); paint(); onChange(); } }, html: icon('close', 11) }) : '')));
    table.append(feet);
    holder.replaceChildren(table);
    if (focus) { const node = holder.querySelector(`input[data-r="${focus[0]}"][data-c="${focus[1]}"]`); if (node) node.focus(); }
  };
  paint();
  return {
    node: h('div', null, holder, h('div', { className: 'grid-tools' }, button({ label: 'Add row', icon: 'plus', className: 'plain', onClick: () => { data.push(Array.from({ length: data[0].length }, () => '')); paint([data.length - 1, 0]); onChange(); } }), button({ label: 'Add column', icon: 'plus', className: 'plain', onClick: () => { data = data.map((row, index) => [...row, index ? '' : `Series ${row.length}`]); paint([0, data[0].length - 1]); onChange(); } }), h('span', { className: 'hint' }, 'You can paste straight from Excel.'))),
    get rows() { const list = data.filter((row, index) => !index || row.some(value => value.trim())); return list.map((row, r) => row.map((value, c) => (r === 0 ? (c ? value.trim() || `Series ${c}` : '') : c === 0 ? value.trim() : asNumber(value)))); },
    replace(next) { data = next.map(row => row.map(value => (value === null ? '' : String(value)))); paint(); },
  };
}
const chartIcon = kind => { const bars = '<path d="M3 17V8h3v9zM8.5 17V4h3v13zM14 17v-6h3v6z"/>'; const shapes = { column: bars, bar: '<path d="M3 3h9v3H3zM3 8.500h14v3H3zM3 14h6v3H3z"/>', line: '<path d="M3 14l4-5 4 3 6-8" fill="none" stroke="currentColor" stroke-width="2"/>', area: '<path d="M3 17v-4l4-5 4 3 6-7v13z"/>', pie: '<path d="M10 10V3a7 7 0 1 0 7 7z"/><path d="M12 2.500v5.500h5.500A5.5 5.5 0 0 0 12 2.500z"/>', doughnut: '<path d="M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm0 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6z" fill-rule="evenodd"/>', scatter: '<circle cx="5" cy="13" r="1.8"/><circle cx="9" cy="7" r="1.8"/><circle cx="13" cy="11" r="1.8"/><circle cx="16" cy="5" r="1.8"/>', radar: '<path d="M10 2.500l7 5.5-2.7 8.500H5.700L3 8z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 6l3.5 3-1.5 4H7.500L6.5 9z"/>' }; return `<svg width="26" height="26" viewBox="0 0 20 20" fill="currentColor">${(shapes[kind.split('-')[0]] || bars).replace(/(\.\d)00/g, '$1')}</svg>`; };
export const chartKindGrid = (current, onPick) => h('div', { className: 'kind-grid' }, CHART_KINDS.map(kind => h('button', { type: 'button', className: 'kind', 'aria-pressed': String(kind.id === current), onmousedown: keepFocus, onclick: () => onPick(kind.id) }, h('i', { html: chartIcon(kind.id) }), h('span', null, kind.name))));

export function chooseChart() {
  let chosen = 'column';
  const grid = h('div');
  const paint = () => grid.replaceChildren(chartKindGrid(chosen, id => { chosen = id; paint(); }));
  paint();
  return dialog({ title: 'Insert chart', content: grid, wide: true, actions: [{ label: 'Cancel', value: null }, { label: 'Next: your numbers', primary: true, onClick: () => chosen }] }).done;
}
export async function editChartData(app, part, { fresh = false } = {}) {
  const { deck, editor } = app;
  const { context } = editor.view;
  const model = new ChartModel(part, context);
  const grid = dataGrid(model.table.length > 1 ? model.table : sampleData(model.kind || 'column'));
  const answer = await dialog({ title: 'Chart data', content: grid.node, wide: true, className: 'chart-dialog', actions: [{ label: 'Cancel', value: false }, { label: fresh ? 'Insert chart' : 'Update chart', primary: true, value: true }] }).done;
  if (!answer) return false;
  deck.edit('Chart data', () => setChartData(deck, part, grid.rows, context));
  return true;
}
export const changeChartKind = (app, part, kind) => app.deck.edit('Chart type', () => setChartKind(app.deck, part, kind, app.editor.view.context));

// ---- equations --------------------------------------------------------------------------------
const PIECES = [
  ['Common', [['x^{2}', 'x^2'], ['x_{1}', 'x_1'], ['\\frac{a}{b}', '\\frac{a}{b}'], ['\\sqrt{x}', '\\sqrt{x}'], ['\\sqrt[3]{x}', '\\sqrt[3]{x}'], ['\\left( x \\right)', '\\left( x \\right)'], ['\\times', '\\times '], ['\\div', '\\div '], ['\\pm', '\\pm '], ['\\ne', '\\ne '], ['\\le', '\\le '], ['\\ge', '\\ge '], ['\\approx', '\\approx '], ['\\degree', '\\degree '], ['\\pi', '\\pi '], ['\\infty', '\\infty ']]],
  ['Calculus', [['\\int_{a}^{b}', '\\int_{a}^{b} '], ['\\sum_{i=1}^{n}', '\\sum_{i=1}^{n} '], ['\\prod_{i=1}^{n}', '\\prod_{i=1}^{n} '], ['\\lim_{x \\to 0}', '\\lim_{x \\to 0} '], ['\\frac{dy}{dx}', '\\frac{dy}{dx}'], ['\\partial', '\\partial '], ['\\nabla', '\\nabla ']]],
  ['Letters', [['\\alpha', '\\alpha '], ['\\beta', '\\beta '], ['\\gamma', '\\gamma '], ['\\theta', '\\theta '], ['\\lambda', '\\lambda '], ['\\mu', '\\mu '], ['\\sigma', '\\sigma '], ['\\omega', '\\omega '], ['\\Delta', '\\Delta '], ['\\Omega', '\\Omega ']]],
  ['More', [['\\vec{v}', '\\vec{v}'], ['\\overline{AB}', '\\overline{AB}'], ['\\hat{x}', '\\hat{x}'], ['\\begin{matrix}a&b\\\\c&d\\end{matrix}', '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}'], ['\\rightarrow', '\\rightarrow '], ['\\Rightarrow', '\\Rightarrow '], ['\\in', '\\in '], ['\\cup', '\\cup '], ['\\cap', '\\cap ']]],
];
const READY = [['Quadratic formula', 'x=\\frac{-b\\pm\\sqrt{b^{2}-4ac}}{2a}'], ['Pythagoras', 'a^{2}+b^{2}=c^{2}'], ['Area of a circle', 'A=\\pi r^{2}'], ['Speed', 'speed=\\frac{distance}{time}'], ['Percentage', '\\frac{part}{whole}\\times 100\\%'], ['Mean', '\\overline{x}=\\frac{1}{n}\\sum_{i=1}^{n} x_{i}']];
const drawMath = (source, size) => { try { const node = renderMath(parseEquation(source, {})); node.style.fontSize = size; return node; } catch (error) { return null; } };
export function askEquation(source = '') {
  const preview = h('div', { className: 'math-preview', 'aria-live': 'polite' });
  const area = h('textarea', { rows: 3, spellcheck: false, value: source, autofocus: true, 'aria-label': 'Equation', placeholder: 'For example  \\frac{1}{2} + x^2' });
  const paint = () => { const node = area.value.trim() ? drawMath(area.value, '30px') : null; preview.replaceChildren(node || h('span', { className: 'hint' }, area.value.trim() ? 'Keep going…' : 'Your equation appears here')); };
  const add = text => { const { selectionStart: from, selectionEnd: to } = area; area.setRangeText(text, from, to, 'end'); const gap = /\{([a-z])\}/.exec(text); if (gap) { const at = from + gap.index + 1; area.setSelectionRange(at, at + 1); } area.focus(); paint(); };
  area.addEventListener('input', paint);
  area.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); shown.node.querySelector('.primary').click(); } });
  const pieces = PIECES.map(([name, list]) => h('div', { className: 'math-row' }, h('h3', null, name), h('div', null, list.map(([look, text]) => { const node = h('button', { type: 'button', className: 'math-key', title: text.trim(), 'aria-label': text.trim(), onmousedown: keepFocus, onclick: () => add(text) }); node.append(drawMath(look, '17px') || text); return node; }))));
  const ready = h('div', { className: 'math-row' }, h('h3', null, 'Ready made'), h('div', null, READY.map(([name, text]) => button({ label: name, className: 'plain', onClick: () => { area.value = text; paint(); area.focus(); } }))));
  paint();
  const shown = dialog({ title: source ? 'Edit equation' : 'Insert equation', wide: true, content: [preview, area, pieces, ready], actions: [{ label: 'Cancel', value: null }, { label: source ? 'Update' : 'Insert', primary: true, onClick: () => { if (!drawMath(area.value, '')) { toast('That equation is not finished yet.'); return false; } return area.value.trim() || null; } }] });
  return shown.done;
}
export { mathToSource, equationRun };

// ---- symbols --------------------------------------------------------------------------------------
const SYMBOLS = [['Mathematics', '±×÷=≠≈<>≤≥√∛∞∑∏∫∂∆πθαβγδλμσφω∠⊥∥△°′″½⅓⅔¼¾⅛²³⁴₁₂₃₄∈∉⊂∪∩∅∴∵'], ['Arrows', '←→↑↓↔↕↖↗↘↙⇐⇒⇑⇓⇔⟵⟶↩↪↺↻➜➔'], ['Signs', '✓✔✗✘★☆●○■□▲△▼▽◆◇♠♥♦♣☀☁☂☎✉✂✎☞⚠⚡♻'], ['Text', '©®™§¶†‡•…–—“”‘’«»¡¿№℃℉'], ['Money', '$€£¥₩₹฿₫₱¢'], ['Accents', 'àáâäãåæçèéêëìíîïñòóôöõøœùúûüýÿßÀÁÂÄÃÅÆÇÈÉÊËÑÒÓÔÖØÙÚÛÜ'], ['Pinyin', 'āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ'], ['Chemistry', '⇌→↑↓⁺⁻²⁺³⁺₂₃₄₅₆₇₈₉₀Δ·']];
export function symbolPicker(anchor, onPick) {
  return popover(anchor, h('div', { className: 'symbols' }, SYMBOLS.map(([name, list]) => [h('h3', null, name), h('div', null, [...list].map(sign => h('button', { type: 'button', onmousedown: keepFocus, onclick: () => onPick(sign), title: `U+${sign.codePointAt(0).toString(16).toUpperCase()}` }, sign)))])), { label: 'Symbols', className: 'is-symbols' });
}

// ---- shapes -------------------------------------------------------------------------------------------
export const SHAPE_GROUPS = [
  ['Lines', [['line', 'Line', { kind: 'line', route: 'straight' }], ['arrow', 'Arrow', { kind: 'line', route: 'straight', tail: true }], ['double', 'Double arrow', { kind: 'line', route: 'straight', head: true, tail: true }], ['elbow', 'Elbow connector', { kind: 'line', route: 'elbow' }], ['elbow-arrow', 'Elbow arrow', { kind: 'line', route: 'elbow', tail: true }], ['curved', 'Curved connector', { kind: 'line', route: 'curved' }], ['curved-arrow', 'Curved arrow', { kind: 'line', route: 'curved', tail: true }]]],
  ['Rectangles', ['rect', 'roundRect', 'snip1Rect', 'snip2SameRect', 'snip2DiagRect', 'snipRoundRect', 'round1Rect', 'round2SameRect', 'round2DiagRect']],
  ['Basic shapes', ['ellipse', 'triangle', 'rtTriangle', 'parallelogram', 'trapezoid', 'diamond', 'pentagon', 'hexagon', 'heptagon', 'octagon', 'decagon', 'dodecagon', 'pie', 'chord', 'teardrop', 'frame', 'halfFrame', 'corner', 'diagStripe', 'plus', 'plaque', 'can', 'cube', 'bevel', 'donut', 'noSmoking', 'blockArc', 'foldedCorner', 'smileyFace', 'heart', 'lightningBolt', 'sun', 'moon', 'cloud', 'arc', 'bracketPair', 'bracePair', 'leftBracket', 'rightBracket', 'leftBrace', 'rightBrace']],
  ['Block arrows', ['rightArrow', 'leftArrow', 'upArrow', 'downArrow', 'leftRightArrow', 'upDownArrow', 'quadArrow', 'leftRightUpArrow', 'bentArrow', 'uturnArrow', 'leftUpArrow', 'bentUpArrow', 'curvedRightArrow', 'curvedLeftArrow', 'curvedUpArrow', 'curvedDownArrow', 'stripedRightArrow', 'notchedRightArrow', 'homePlate', 'chevron', 'rightArrowCallout', 'downArrowCallout', 'leftArrowCallout', 'upArrowCallout', 'leftRightArrowCallout', 'quadArrowCallout', 'circularArrow']],
  ['Equation shapes', ['mathPlus', 'mathMinus', 'mathMultiply', 'mathDivide', 'mathEqual', 'mathNotEqual']],
  ['Flowchart', ['flowChartProcess', 'flowChartAlternateProcess', 'flowChartDecision', 'flowChartInputOutput', 'flowChartPredefinedProcess', 'flowChartInternalStorage', 'flowChartDocument', 'flowChartMultidocument', 'flowChartTerminator', 'flowChartPreparation', 'flowChartManualInput', 'flowChartManualOperation', 'flowChartConnector', 'flowChartOffpageConnector', 'flowChartPunchedCard', 'flowChartPunchedTape', 'flowChartSummingJunction', 'flowChartOr', 'flowChartCollate', 'flowChartSort', 'flowChartExtract', 'flowChartMerge', 'flowChartOnlineStorage', 'flowChartDelay', 'flowChartMagneticTape', 'flowChartMagneticDisk', 'flowChartMagneticDrum', 'flowChartDisplay']],
  ['Stars and banners', ['irregularSeal1', 'irregularSeal2', 'star4', 'star5', 'star6', 'star7', 'star8', 'star10', 'star12', 'star16', 'star24', 'star32', 'ribbon2', 'ribbon', 'ellipseRibbon2', 'ellipseRibbon', 'verticalScroll', 'horizontalScroll', 'wave', 'doubleWave']],
  ['Callouts', ['wedgeRectCallout', 'wedgeRoundRectCallout', 'wedgeEllipseCallout', 'cloudCallout', 'borderCallout1', 'borderCallout2', 'accentCallout1', 'callout1']],
];
const SHAPE_NAMES = { rect: 'Rectangle', roundRect: 'Rounded rectangle', ellipse: 'Oval', rtTriangle: 'Right triangle', can: 'Cylinder', noSmoking: 'No symbol', homePlate: 'Pentagon arrow', plus: 'Cross', mathNotEqual: 'Not equal', irregularSeal1: 'Explosion', irregularSeal2: 'Explosion 2', wedgeRectCallout: 'Speech bubble, square', wedgeRoundRectCallout: 'Speech bubble, rounded', wedgeEllipseCallout: 'Speech bubble, oval', cloudCallout: 'Thought bubble', corner: 'L shape' };
export const shapeTitle = preset => SHAPE_NAMES[preset] || preset.replace(/^flowChart/, '').replace(/^math/, '').replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/^./, letter => letter.toUpperCase()).replace(/ ([A-Z])/g, (match, letter) => ` ${letter.toLowerCase()}`);
export function shapePreview(preset, size = 26) {
  const wide = /Callout|Arrow$|ribbon|Ribbon|homePlate|chevron|wave|Wave|flowChart/i.test(preset) && !/up|down|Up|Down|quad|bent|uturn|Connector|circular/.test(preset);
  const width = size;
  const height = wide ? size * 0.72 : size;
  const geometry = presetGeometry(preset, null, width * 9525, height * 9525);
  return `<svg width="${size + 4}" height="${size + 4}" viewBox="${-2} ${-2 - (size - height) / 2} ${size + 4} ${size + 4}" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" overflow="visible">${geometry.paths.filter(path => path.d).map(path => `<path d="${path.d}"/>`).join('')}</svg>`;
}
const LINE_PREVIEW = { line: 'M3 23L23 3', arrow: 'M3 23L23 3M23 3l-8 1.5M23 3l-1.5 8', double: 'M3 23L23 3M23 3l-8 1.5M23 3l-1.5 8M3 23l8-1.5M3 23l1.5-8', elbow: 'M3 4h10v18h10', 'elbow-arrow': 'M3 4h10v18h10M23 22l-5-4M23 22l-5 4', curved: 'M3 4c12 0 8 18 20 18', 'curved-arrow': 'M3 4c12 0 8 18 20 18M23 22l-5-4M23 22l-5 4' };
export function shapeGallery(onPick, { lines = true } = {}) {
  return h('div', { className: 'shape-gallery' }, SHAPE_GROUPS.filter(([name]) => lines || name !== 'Lines').map(([name, list]) => [h('h3', null, name), h('div', null, list.map(item => {
    const isLine = Array.isArray(item);
    const title = isLine ? item[1] : shapeTitle(item);
    return h('button', { type: 'button', title, 'aria-label': title, onmousedown: keepFocus, onclick: () => { closePopovers(); onPick(isLine ? item[2] : { kind: 'shape', preset: item }); }, html: isLine ? `<svg width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="1.4">${`<path d="${LINE_PREVIEW[item[0]]}"/>`}</svg>` : shapePreview(item) });
  }))]));
}

// ---- pictograms ---------------------------------------------------------------------------------------------
let pictograms = null;
export async function choosePictograms() {
  if (!pictograms) pictograms = await (await fetch(new URL(`../assets/pictograms.json${new URL(import.meta.url).search}`, import.meta.url))).json();
  const chosen = new Map();
  const list = h('div', { className: 'pictograms' });
  const count = h('span', { className: 'hint' });
  const paint = words => {
    const wanted = words.trim().toLowerCase();
    list.replaceChildren(...pictograms.groups.map(group => {
      const names = Object.keys(group.icons).filter(name => !wanted || `${name} ${group.name}`.toLowerCase().replace(/-/g, ' ').includes(wanted));
      return names.length ? h('section', null, h('h3', null, group.name), h('div', null, names.map(name => h('button', { type: 'button', title: name.replace(/-/g, ' '), 'aria-label': name.replace(/-/g, ' '), 'aria-pressed': String(chosen.has(name)), onclick: event => { if (chosen.has(name)) chosen.delete(name); else chosen.set(name, group.icons[name]); event.currentTarget.setAttribute('aria-pressed', String(chosen.has(name))); count.textContent = chosen.size ? `${chosen.size} chosen` : ''; }, html: `<svg width="34" height="34" viewBox="0 0 256 256" fill="currentColor"><path d="${group.icons[name]}"/></svg>` })))) : null;
    }).filter(Boolean));
    if (!list.children.length) list.append(h('p', { className: 'hint' }, 'Nothing by that name. Try another word.'));
  };
  const search = h('input', { type: 'search', placeholder: 'Search icons', 'aria-label': 'Search icons', oninput: () => paint(search.value) });
  paint('');
  const answer = await dialog({ title: 'Icons', wide: true, content: [search, list, count], actions: [{ label: 'Cancel', value: null }, { label: 'Insert', primary: true, value: true }] }).done;
  return answer ? [...chosen] : [];
}

// ---- links ------------------------------------------------------------------------------------------------------
export function askLink(app, current, { text = null } = {}) {
  const { deck } = app;
  const now = current ? readLink(app.editor.part, current) : null;
  let kind = now ? (now.kind === 'web' ? 'web' : now.kind === 'slide' ? 'slide' : 'jump') : 'web';
  const address = h('input', { type: 'text', value: now && now.kind === 'web' ? now.written || now.address : '', placeholder: 'www.example.com or name@example.com', 'aria-label': 'Address', spellcheck: false });
  const words = text === null ? null : h('input', { type: 'text', value: text, 'aria-label': 'Words to show' });
  const slides = select(deck.slides.map((slide, index) => [index, `${index + 1}. ${slideTitle(deck, slide.part)}`]), now && now.kind === 'slide' ? deck.indexOf(now.part) : 0, () => {}, { label: 'Slide' });
  const jumps = select([['next', 'Next slide'], ['previous', 'Previous slide'], ['first', 'First slide'], ['last', 'Last slide'], ['end', 'End the show']], now && now.kind === 'jump' ? now.to : 'next', () => {}, { label: 'Go to' });
  const body = h('div');
  const paint = () => body.replaceChildren(kind === 'web' ? field('Address', address, { inline: false }) : kind === 'slide' ? field('Slide', slides, { inline: false }) : field('Go to', jumps, { inline: false }));
  paint();
  return dialog({
    title: 'Link', content: [words ? field('Words to show', words, { inline: false }) : null, segmented([['web', 'Web or email'], ['slide', 'A slide'], ['jump', 'An action']], kind, value => { kind = value; paint(); }, 'Kind of link'), body],
    actions: [now ? { label: 'Remove link', value: { remove: true } } : null, { label: 'Cancel', value: null }, { label: 'OK', primary: true, onClick: () => {
      if (kind === 'web') { const safe = safeAddress(address.value); if (!safe) { toast('Type a web address or an email address.'); return false; } return { link: { kind, address: safe }, text: words ? words.value : null }; }
      return { link: kind === 'slide' ? { kind, part: deck.slides[Number(slides.value)].part } : { kind, to: jumps.value }, text: words ? words.value : null };
    } }].filter(Boolean),
  }).done;
}
export function slideTitle(deck, part) {
  const shape = shapesIn(deck.tree(part)).find(item => { const node = placeholderOf(item); return node && family(node) === 'title' && item.child('p:txBody') && bodyText(item.child('p:txBody')).trim(); });
  const words = shape ? bodyText(shape.child('p:txBody')) : (shapesIn(deck.tree(part)).map(item => (item.child('p:txBody') ? bodyText(item.child('p:txBody')).trim() : '')).find(Boolean) || 'Untitled');
  return words.replace(/\s+/g, ' ').slice(0, 60);
}

// ---- header and footer, slide size -----------------------------------------------------------------------------------
export function askFooters(now) {
  const date = checkbox('Date', Boolean(now.date), () => {});
  const fixed = h('input', { type: 'text', value: now.dateText || '', placeholder: 'Leave empty for today’s date', 'aria-label': 'Fixed date' });
  const footer = checkbox('Footer', now.footer !== null, () => {});
  const words = h('input', { type: 'text', value: now.footer || '', placeholder: 'Words at the bottom', 'aria-label': 'Footer words', oninput: () => { footer.set(Boolean(words.value)); } });
  const number = checkbox('Slide number', now.number, () => {});
  const title = checkbox('Not on the title slide', now.skipTitle, () => {});
  const isOn = node => node.querySelector('input').checked;
  const read = all => ({ all, date: isOn(date) ? (fixed.value.trim() ? 'fixed' : 'auto') : null, dateText: fixed.value.trim(), footer: isOn(footer) ? words.value : null, number: isOn(number), skipTitle: isOn(title) });
  return dialog({ title: 'Header and footer', content: h('div', { className: 'form' }, date, fixed, footer, words, number, title), actions: [{ label: 'Cancel', value: null }, { label: 'This slide', onClick: () => read(false) }, { label: 'All slides', primary: true, onClick: () => read(true) }] }).done;
}
export function askSize(deck) {
  const { width, height } = deck.slideSize;
  const w = numberField({ label: 'Width', unit: 'cm', value: width / CM, min: 2.54, max: 142, step: 0.5, onChange() {} });
  const t = numberField({ label: 'Height', unit: 'cm', value: height / CM, min: 2.54, max: 142, step: 0.5, onChange() {} });
  const read = node => Number.parseFloat(node.input.value.replace(',', '.')) * CM;
  const sizes = { '16:9': [33.867, 19.05], '4:3': [25.4, 19.05], '16:10': [25.4, 15.875], a4: [29.7, 21], 'a4p': [21, 29.7], square: [19.05, 19.05], story: [19.05, 33.867] };
  const known = Object.keys(sizes).find(key => Math.abs(sizes[key][0] * CM - width) < 20000 && Math.abs(sizes[key][1] * CM - height) < 20000) || '';
  const preset = select([['', 'My own size'], ['16:9', 'Widescreen (16:9)'], ['4:3', 'Standard (4:3)'], ['16:10', 'On-screen (16:10)'], ['a4', 'A4 across'], ['a4p', 'A4 upright'], ['square', 'Square post'], ['story', 'Phone story (9:16)']], known, key => { if (sizes[key]) { w.set(sizes[key][0]); t.set(sizes[key][1]); } }, { label: 'Slide size' });
  let mode = 'fit';
  return dialog({ title: 'Slide size', content: h('div', { className: 'form' }, field('Size', preset), field('Width', w), field('Height', t), h('h3', null, 'What is already on the slides'), segmented([['fit', 'Make it fit'], ['fill', 'Fill the slide'], ['none', 'Leave it']], mode, value => { mode = value; }, 'Existing shapes')), actions: [{ label: 'Cancel', value: null }, { label: 'OK', primary: true, onClick: () => ({ width: read(w), height: read(t), mode }) }] }).done;
}

// ---- finding -------------------------------------------------------------------------------------------------------------------
export class FindBar {
  constructor(app) { this.app = app; this.node = null; this.found = []; this.at = -1; }
  open(replacing = false) {
    if (!this.node) this.build();
    this.node.classList.toggle('is-replacing', replacing || this.node.classList.contains('is-replacing'));
    const { text } = this.app.editor;
    if (text.active && !text.collapsed) { const { from, to } = text.ordered; if (from.p === to.p) this.input.value = document.getSelection().toString().slice(0, 80); }
    this.input.focus();
    this.input.select();
    this.search();
  }
  build() {
    this.input = h('input', { type: 'search', placeholder: 'Find', 'aria-label': 'Find', oninput: () => this.search(), onkeydown: event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); this.step(event.shiftKey ? -1 : 1); } if (event.key === 'Escape') this.close(); } });
    this.other = h('input', { type: 'text', placeholder: 'Replace with', 'aria-label': 'Replace with', onkeydown: event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); this.replace(); } if (event.key === 'Escape') this.close(); } });
    this.count = h('span', { className: 'find-count', 'aria-live': 'polite' });
    this.matchCase = button({ icon: 'case', title: 'Match capitals', className: 'quiet', pressed: false, onClick: () => this.flip(this.matchCase) });
    this.whole = button({ label: 'Whole word', className: 'quiet', pressed: false, onClick: () => this.flip(this.whole) });
    this.node = h('div', { className: 'find-bar', role: 'search' }, h('div', null, this.input, this.count, button({ icon: 'chevron-up', title: 'Previous', className: 'quiet', onClick: () => this.step(-1) }), button({ icon: 'chevron-down', title: 'Next', className: 'quiet', onClick: () => this.step(1) }), this.matchCase, this.whole, button({ icon: 'replace', title: 'Replace', className: 'quiet', onClick: () => this.node.classList.toggle('is-replacing') }), button({ icon: 'close', title: 'Close', className: 'quiet', onClick: () => this.close() })), h('div', { className: 'find-replace' }, this.other, button({ label: 'Replace', className: 'plain', onClick: () => this.replace() }), button({ label: 'Replace all', className: 'plain', onClick: () => this.replaceAll() })));
    this.app.shell.stage.append(this.node);
  }
  flip(node) { node.setAttribute('aria-pressed', String(node.getAttribute('aria-pressed') !== 'true')); this.search(); }
  close() { if (this.node) this.node.remove(); this.node = null; this.found = []; this.app.editor.scroller.focus(); }
  // Every match in the deck, in reading order.
  search({ keep = false } = {}) {
    const { deck } = this.app;
    const options = { matchCase: this.matchCase.getAttribute('aria-pressed') === 'true', wholeWord: this.whole.getAttribute('aria-pressed') === 'true' };
    this.found = [];
    for (const { part } of deck.slides) for (const shape of allShapes(deck.tree(part))) for (const { body, cell } of bodiesOf(shape)) for (const match of findInBody(body, this.input.value, options)) this.found.push({ part, shape, cell, ...match });
    if (!keep) { const here = this.found.findIndex(item => item.part === this.app.part); this.at = here; }
    this.at = Math.min(this.at, this.found.length - 1);
    this.count.textContent = this.input.value ? `${this.found.length ? this.at + 1 : 0} of ${this.found.length}` : '';
  }
  step(direction) { if (!this.found.length) return; this.search({ keep: true }); if (this.moved) this.at = (this.at + direction + this.found.length) % this.found.length; this.moved = true; this.show(); }
  show() {
    const item = this.found[this.at];
    if (!item) return;
    const { app } = this;
    if (app.part !== item.part) app.chooseSlides([item.part], item.part);
    const { editor } = app;
    editor.select([item.shape]);
    editor.text.begin(item.shape, { cell: item.cell, where: { ...item.from, to: item.to } });
    editor.drawOverlay();
    this.count.textContent = `${this.at + 1} of ${this.found.length}`;
    editor.text.showHighlight(true);
    this.input.focus();
  }
  async replace() {
    if (!this.moved) { this.step(1); return; }
    const item = this.found[this.at];
    if (!item) return;
    const { replaceRange } = await import('./text.mjs');
    this.app.deck.edit('Replace', () => { replaceRange(bodyOf(item), item.from, item.to, this.replacement(item)); item.part.touch(); });
    this.search({ keep: true });
    if (this.at >= 0) this.show(); else this.app.editor.text.end();
  }
  // "Question" becomes "Problem" when "question" is changed to "problem".
  replacement(item) {
    const next = this.other.value;
    if (this.matchCase.getAttribute('aria-pressed') === 'true' || !next) return next;
    const { words } = item;
    if (words.length > 1 && words === words.toUpperCase() && words !== words.toLowerCase()) return next.toUpperCase();
    return /^\p{Lu}/u.test(words) ? next[0].toUpperCase() + next.slice(1) : next;
  }
  async replaceAll() {
    const { replaceRange } = await import('./text.mjs');
    this.search({ keep: true });
    const { found } = this;
    if (!found.length) { toast('Nothing to replace.'); return; }
    this.app.editor.text.end();
    this.app.deck.edit('Replace all', () => { for (const item of [...found].reverse()) { replaceRange(bodyOf(item), item.from, item.to, this.replacement(item)); item.part.touch(); } });
    toast(`${found.length} replaced.`);
    this.moved = false;
    this.search();
  }
}
function bodiesOf(shape) {
  if (shape.child('p:txBody')) return [{ body: shape.child('p:txBody'), cell: null }];
  const table = tableOf(shape);
  if (!table) return [];
  const list = [];
  new TableGrid(table).rows.forEach((row, r) => row.all('a:tc').forEach((cell, c) => { if (cell.child('a:txBody')) list.push({ body: cell.child('a:txBody'), cell: { row: r, column: c } }); }));
  return list;
}
const bodyOf = item => (item.cell ? new TableGrid(tableOf(item.shape)).cell(item.cell.row, item.cell.column).child('a:txBody') : item.shape.child('p:txBody'));

// ---- saving in other forms ---------------------------------------------------------------------------------------------------------
export function askExport(app) {
  const count = app.deck.slides.length;
  let which = 'all';
  const range = () => (which === 'all' ? app.deck.slides.map(slide => slide.part) : which === 'chosen' ? app.deck.slides.map(slide => slide.part).filter(part => app.slideSelection.includes(part)) : [app.part]);
  let format = 'pdf';
  const size = select([['1280', 'Small (1280 wide)'], ['1920', 'Full HD (1920 wide)'], ['3840', '4K (3840 wide)']], '1920', () => {}, { label: 'Picture size' });
  const more = h('div');
  const paint = () => more.replaceChildren(format === 'pdf' ? h('p', { className: 'hint' }, 'A PDF anyone can open. Words can be searched and links work.') : field('Size', size));
  paint();
  return dialog({ title: 'Export', content: h('div', { className: 'form' }, segmented([['pdf', 'PDF'], ['png', 'PNG pictures'], ['jpeg', 'JPEG pictures']], format, value => { format = value; paint(); }, 'Format'), more, field('Slides', select([['all', `All ${count}`], ['chosen', `Chosen (${app.slideSelection.length})`], ['current', 'This one']], which, value => { which = value; }, { label: 'Slides' }))), actions: [{ label: 'Cancel', value: null }, { label: 'Export', primary: true, onClick: () => ({ format, parts: range(), width: Number(size.value) }) }] }).done;
}
export function askPrint(app) {
  let what = 'slides';
  let paper = 'a4';
  let which = 'all';
  const layouts = [['slides', 'Slides, one to a page'], ['notes', 'Notes pages'], ['handout2', 'Handout, 2 to a page'], ['handout3', 'Handout, 3 with lines'], ['handout4', 'Handout, 4 to a page'], ['handout6', 'Handout, 6 to a page'], ['handout9', 'Handout, 9 to a page'], ['outline', 'Outline, words only']];
  return dialog({ title: 'Print', content: h('div', { className: 'form' }, field('Print', select(layouts, what, value => { what = value; }, { label: 'What to print' })), field('Slides', select([['all', 'All'], ['chosen', 'Chosen'], ['current', 'This one']], which, value => { which = value; }, { label: 'Slides' })), field('Paper', select([['a4', 'A4'], ['letter', 'US Letter']], paper, value => { paper = value; }, { label: 'Paper' })), h('p', { className: 'hint' }, 'To keep a PDF, choose Save as PDF in the print window.')), actions: [{ label: 'Cancel', value: null }, { label: 'Print', primary: true, onClick: () => ({ what, paper, parts: app.deck.slides.map(slide => slide.part).filter(part => which === 'all' || (which === 'chosen' ? app.slideSelection.includes(part) : part === app.part)) }) }] }).done;
}

// ---- slides from another file --------------------------------------------------------------------------------------------------------------
export async function chooseSlidesFrom(source, name) {
  const media = new MediaStore();
  const renderer = new SlideRenderer(source, media);
  const chosen = new Set(source.slides.map(slide => slide.part));
  const count = h('span', { className: 'hint' });
  const tell = () => { count.textContent = `${chosen.size} of ${source.slides.length} chosen`; };
  const list = h('div', { className: 'reuse' }, source.slides.map((slide, index) => {
    const thumb = h('div', { className: 'thumb' });
    const node = h('button', { type: 'button', 'aria-pressed': 'true', onclick: () => { if (chosen.has(slide.part)) chosen.delete(slide.part); else chosen.add(slide.part); node.setAttribute('aria-pressed', String(chosen.has(slide.part))); tell(); } }, thumb, h('span', null, String(index + 1)));
    setTimeout(() => { const view = renderer.render(slide.part, 'thumb'); const scale = 180 / view.width; Object.assign(thumb.style, { width: '180px', height: `${view.height * scale}px` }); view.element.style.transform = `scale(${scale})`; view.element.style.transformOrigin = '0 0'; thumb.append(view.element); finishLayout(view.element); }, index * 12);
    return node;
  }));
  tell();
  const design = checkbox('Keep their own design', false, () => {});
  const toggle = button({ label: 'None', className: 'plain', onClick: () => { const all = chosen.size > 0; chosen.clear(); if (!all) for (const slide of source.slides) chosen.add(slide.part); for (const node of list.children) node.setAttribute('aria-pressed', String(!all)); toggle.querySelector('span').textContent = all ? 'All' : 'None'; tell(); } });
  const answer = await dialog({ title: `Slides from ${name}`, wide: true, content: [h('div', { className: 'reuse-tools' }, toggle, count, design), list], actions: [{ label: 'Cancel', value: false }, { label: 'Insert', primary: true, value: true }] }).done;
  media.release();
  return answer && chosen.size ? { parts: source.slides.map(slide => slide.part).filter(part => chosen.has(part)), keepDesign: design.querySelector('input').checked } : null;
}

// ---- help ---------------------------------------------------------------------------------------------------------------------------------------
export function showShortcuts() {
  const groups = [
    ['Files', [['mod+s', 'Save'], ['mod+shift+s', 'Save as'], ['mod+o', 'Open'], ['mod+p', 'Print'], ['mod+z', 'Undo'], ['mod+shift+z', 'Redo']]],
    ['Slides', [['mod+shift+n', 'New slide'], ['mod+d', 'Duplicate'], ['mod+arrowup', 'Move slide up'], ['mod+enter', 'Next box, or a new slide'], ['mod+shift+enter', 'Present from the start'], ['mod+alt+enter', 'Present from this slide']]],
    ['Words', [['mod+b', 'Bold'], ['mod+i', 'Italic'], ['mod+u', 'Underline'], ['mod+shift+.', 'Larger'], ['mod+shift+,', 'Smaller'], ['mod+l', 'Align left'], ['mod+e', 'Centre'], ['mod+r', 'Align right'], ['mod+k', 'Link'], ['mod+shift+v', 'Paste words only']]],
    ['Shapes', [['mod+g', 'Group'], ['mod+shift+g', 'Ungroup'], ['mod+shift+f', 'Bring to front'], ['mod+shift+b', 'Send to back'], ['mod+alt+c', 'Copy the look'], ['mod+alt+v', 'Paste the look'], ['mod+alt+m', 'New comment'], ['mod+f', 'Find'], ['mod+/', 'Search every tool']]],
  ];
  return dialog({ title: 'Keyboard shortcuts', wide: true, content: h('div', { className: 'shortcuts' }, groups.map(([name, list]) => h('section', null, h('h3', null, name), list.map(([keys, what]) => h('div', null, h('span', null, what), h('kbd', null, shortcutLabel(keys))))))), actions: [{ label: 'Done', primary: true }] }).done;
}
// ---- passwords ----------------------------------------------------------------------------------------
const passwordBox = (label, fresh) => h('input', { type: 'password', 'aria-label': label, autocomplete: fresh ? 'new-password' : 'current-password', maxLength: 255 });
export function askPassword(name, again = false) {
  const box = passwordBox('Password', false);
  return dialog({ title: 'This file is locked', content: [h('p', { className: 'dialog-text' }, `Type the password for ${name}.`), box, again ? h('p', { className: 'hint is-warning', role: 'alert' }, 'That password is not right. Capital letters count.') : null], actions: [{ label: 'Cancel', value: null }, { label: 'Open', primary: true, onClick: () => { if (box.value) return box.value; box.focus(); return false; } }] }).done;
}
// Gives { password }, { password: null } to take it off, or null.
export function choosePassword(locked) {
  const [first, second] = [passwordBox('New password', true), passwordBox('The same password again', true)];
  const note = h('p', { className: 'hint', role: 'status' }, 'Keep it somewhere safe. Without it nobody can open the file, and there is no way to get it back.');
  const complain = words => { note.textContent = words; note.classList.add('is-warning'); return false; };
  return dialog({
    title: locked ? 'Change the password' : 'Lock with a password',
    content: [field('New password', first, { inline: false }), field('Again', second, { inline: false }), note],
    actions: [{ label: 'Cancel', value: null }, ...(locked ? [{ label: 'Take it off', onClick: () => ({ password: null }) }] : []), { label: locked ? 'Change' : 'Lock', primary: true, onClick: () => { if (!first.value) { first.focus(); return complain('Type a password first.'); } if (first.value !== second.value) { second.focus(); return complain('The two are not the same.'); } return { password: first.value }; } }],
  }).done;
}

export { chooseFiles, round };
