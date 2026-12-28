// Polymath Slides: the small set of controls everything on screen is made of.

import { icon, hasIcon } from './icons.mjs';
import { themeVariations, rgbToHex, hexToRgb, colorNode, contrastRatio } from './color.mjs';
import { clamp, round } from './units.mjs';

// h('div', { className, onclick, … }, children…)
export function h(tag, properties = null, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(properties || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name === 'style' && typeof value === 'object') Object.assign(node.style, value);
    else if (name === 'dataset') Object.assign(node.dataset, value);
    else if (name === 'html') node.innerHTML = value;
    else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (name in node && name !== 'list' && !name.startsWith('aria')) node[name] = value;
    else node.setAttribute(name, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) if (child !== null && child !== undefined && child !== false) node.append(child);
  return node;
}
// Small choices kept on this computer: setting('grid') reads, setting('grid', true) writes.
export const setting = (name, value) => { try { if (value === undefined) return JSON.parse(localStorage.getItem(`polymath-slides.${name}`)); localStorage.setItem(`polymath-slides.${name}`, JSON.stringify(value)); } catch (error) { /* private window */ } return null; };
export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
// '⇧⌘G' on a Mac, 'Ctrl+Shift+G' elsewhere. Written as 'mod+shift+g'.
export function shortcutLabel(shortcut) {
  if (!shortcut) return '';
  const parts = shortcut.split('+');
  const key = parts.pop();
  const names = { arrowup: '↑', arrowdown: '↓', enter: isMac ? '↩' : 'Enter', ' ': 'Space', delete: isMac ? '⌫' : 'Del' };
  const shown = names[key] || key.toUpperCase();
  if (isMac) return `${parts.includes('ctrl') ? '⌃' : ''}${parts.includes('alt') ? '⌥' : ''}${parts.includes('shift') ? '⇧' : ''}${parts.includes('mod') ? '⌘' : ''}${shown}`;
  return [...parts.map(part => ({ mod: 'Ctrl', shift: 'Shift', alt: 'Alt', ctrl: 'Ctrl' })[part]), shown].join('+');
}
// Pressing a toolbar button must not take the caret out of the words being edited.
export const keepFocus = event => { if (!event.target.closest('input,textarea,select,[contenteditable]')) event.preventDefault(); };

export function button({ icon: name = null, label = '', title = '', shortcut = '', onClick = null, className = '', menu = false, swatch = null, pressed = undefined, disabled = false }) {
  const spoken = title || label;
  const node = h('button', { type: 'button', className: `btn ${className}${label ? ' has-label' : ''}${menu ? ' has-menu' : ''}`, title: spoken ? `${spoken}${shortcut ? `  ${shortcutLabel(shortcut)}` : ''}` : null, 'aria-label': spoken, disabled, onmousedown: keepFocus, onclick: onClick, 'aria-haspopup': menu ? 'true' : null });
  if (name && hasIcon(name)) node.insertAdjacentHTML('beforeend', icon(name));
  if (swatch) node.append(h('i', { className: 'btn-swatch', style: { background: swatch } }));
  if (label) node.append(h('span', null, label));
  if (menu) node.insertAdjacentHTML('beforeend', `<svg class="caret" width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M1 2.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>`);
  if (pressed !== undefined) node.setAttribute('aria-pressed', String(pressed));
  return node;
}

// ---------------------------------------------------------------------------
// Things that float
// ---------------------------------------------------------------------------
const open = [];
const layer = () => document.querySelector('.float-layer') || document.body.appendChild(h('div', { className: 'float-layer' }));
export function closePopovers(from = 0) { while (open.length > from) { const last = open.pop(); last.node.remove(); if (last.anchor && last.anchor.setAttribute) last.anchor.removeAttribute('aria-expanded'); if (last.onClose) last.onClose(); } }
export const hasPopover = () => open.length > 0;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', event => {
    for (let index = 0; index < open.length; index += 1) {
      const item = open[index];
      if (open.slice(index).some(other => other.node.contains(event.target))) continue;
      const onAnchor = item.anchor && item.anchor.contains && item.anchor.contains(event.target);
      closePopovers(index);
      if (onAnchor) { item.anchor.dataset.justClosed = '1'; setTimeout(() => { delete item.anchor.dataset.justClosed; }, 350); }
      break;
    }
  }, true);
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && open.length) { event.preventDefault(); event.stopImmediatePropagation(); const { anchor } = open[open.length - 1]; closePopovers(open.length - 1); if (anchor && anchor.focus && anchor.matches('button') && document.activeElement === document.body) anchor.focus(); } }, true);
  window.addEventListener('blur', () => { if (document.activeElement && document.activeElement.tagName === 'IFRAME') closePopovers(); });
}
// anchor: an element, or { x, y }. Returns the popover element.
export function popover(anchor, content, { side = 'below', align = 'start', className = '', nested = false, onClose = null, label = '' } = {}) {
  if (anchor.dataset && anchor.dataset.justClosed) return null;
  if (!nested) closePopovers();
  const node = h('div', { className: `popover ${className}`, role: 'dialog', 'aria-label': label || null, onmousedown: keepFocus }, content);
  layer().append(node);
  const isPoint = !(anchor instanceof Element);
  const box = isPoint ? { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y, width: 0 } : anchor.getBoundingClientRect();
  const own = node.getBoundingClientRect();
  const gap = isPoint ? 2 : 6;
  let left = align === 'end' ? box.right - own.width : align === 'centre' ? box.left + box.width / 2 - own.width / 2 : box.left;
  let top = box.bottom + gap;
  if (side === 'right') { left = box.right + 2; top = box.top - 6; if (left + own.width > innerWidth - 8) left = box.left - own.width - 2; }
  if (top + own.height > innerHeight - 8) top = side === 'right' ? innerHeight - own.height - 8 : box.top - own.height - gap > 8 ? box.top - own.height - gap : Math.max(8, innerHeight - own.height - 8);
  left = clamp(left, 8, Math.max(8, innerWidth - own.width - 8));
  Object.assign(node.style, { left: `${left}px`, top: `${Math.max(8, top)}px`, maxHeight: `${innerHeight - 16}px` });
  open.push({ node, anchor: isPoint ? null : anchor, onClose });
  if (!isPoint) anchor.setAttribute('aria-expanded', 'true');
  return node;
}

// items: { label, icon, shortcut, onClick, disabled, checked, items: […] | () => […], note } | '-' | { heading } | { node }
export function menu(anchor, items, options = {}) {
  const list = h('div', { className: 'menu', role: 'menu' });
  const level = open.length;
  let hoverTimer = 0;
  const run = item => { closePopovers(); item.onClick(); };
  for (const item of items.filter(Boolean)) {
    if (item === '-') { if (list.lastChild && !list.lastChild.classList.contains('menu-line')) list.append(h('div', { className: 'menu-line', role: 'separator' })); continue; }
    if (item.heading) { list.append(h('div', { className: 'menu-heading' }, item.heading)); continue; }
    if (item.node) { list.append(item.node); continue; }
    const row = h('button', { type: 'button', className: 'menu-item', role: item.checked === undefined ? 'menuitem' : 'menuitemcheckbox', 'aria-checked': item.checked === undefined ? null : String(item.checked), disabled: item.disabled, 'aria-haspopup': item.items ? 'true' : null, tabIndex: -1 });
    row.insertAdjacentHTML('beforeend', `<i class="menu-icon">${item.checked ? icon('check', 18) : item.icon ? icon(item.icon, 18) : ''}</i>`);
    if (item.swatch) row.querySelector('.menu-icon').replaceChildren(h('i', { className: 'menu-swatch', style: { background: item.swatch } }));
    row.append(h('span', { className: 'menu-label', style: item.font ? { fontFamily: item.font } : null }, item.label, item.note ? h('small', null, item.note) : null));
    if (item.shortcut) row.append(h('kbd', null, shortcutLabel(item.shortcut)));
    if (item.items) {
      row.insertAdjacentHTML('beforeend', icon('chevron-right', 14));
      const expand = () => { closePopovers(level + 1); menu(row, typeof item.items === 'function' ? item.items() : item.items, { side: 'right', nested: true }); };
      row.addEventListener('click', expand);
      row.addEventListener('pointerenter', () => { clearTimeout(hoverTimer); hoverTimer = setTimeout(expand, 140); });
      row.addEventListener('keydown', event => { if (event.key === 'ArrowRight') { event.preventDefault(); expand(); const inner = document.querySelectorAll('.popover'); const first = inner[inner.length - 1].querySelector('.menu-item:not(:disabled)'); if (first) first.focus(); } });
    } else {
      row.addEventListener('click', () => run(item));
      row.addEventListener('pointerenter', () => { clearTimeout(hoverTimer); hoverTimer = setTimeout(() => closePopovers(level + 1), 140); });
    }
    list.append(row);
  }
  list.addEventListener('keydown', event => {
    const rows = [...list.querySelectorAll('.menu-item:not(:disabled)')];
    const at = rows.indexOf(document.activeElement);
    const go = index => { event.preventDefault(); if (rows.length) rows[(index + rows.length) % rows.length].focus(); };
    if (event.key === 'ArrowDown') go(at + 1);
    else if (event.key === 'ArrowUp') go(at < 0 ? rows.length - 1 : at - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(rows.length - 1);
    else if (event.key === 'ArrowLeft' && options.nested) { event.preventDefault(); const { anchor: back } = open[open.length - 1]; closePopovers(open.length - 1); if (back) back.focus(); } else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey) { const next = [...rows.slice(at + 1), ...rows.slice(0, at + 1)].find(row => row.textContent.trim().toLowerCase().startsWith(event.key.toLowerCase())); if (next) next.focus(); }
  });
  const shown = popover(anchor, list, { ...options, className: `is-menu ${options.className || ''}` });
  if (shown && options.focus) { const first = list.querySelector('.menu-item:not(:disabled)'); if (first) first.focus(); }
  return shown;
}
export function menuButton(options, items) {
  const node = button({ ...options, menu: true, onClick: event => menu(node, typeof items === 'function' ? items() : items, { focus: event.detail === 0 }) });
  return node;
}
// A button whose main part acts and whose arrow opens more.
export function splitButton(options, items) {
  const main = button(options);
  const arrow = button({ title: `${options.title || options.label}: more`, className: 'split-arrow', menu: true, onClick: event => { const content = items(arrow); if (Array.isArray(content)) menu(arrow, content, { focus: event.detail === 0 }); } });
  const node = h('div', { className: 'split' }, main, arrow);
  node.main = main;
  return node;
}

// ---------------------------------------------------------------------------
// Dialogs and messages
// ---------------------------------------------------------------------------
export function dialog({ title, content, actions = [], className = '', onClose = null, wide = false }) {
  closePopovers();
  const before = document.activeElement;
  const cover = h('div', { className: 'dialog-cover' });
  const heading = h('h2', { id: `dialog-${Date.now()}` }, title);
  const bar = h('div', { className: 'dialog-actions' });
  const node = h('div', { className: `dialog ${className}${wide ? ' is-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': heading.id }, h('div', { className: 'dialog-head' }, heading, button({ icon: 'close', title: 'Close', className: 'quiet', onClick: () => close(null) })), h('div', { className: 'dialog-body' }, content), actions.length ? bar : null);
  let settled = null;
  const done = new Promise(resolve => { settled = resolve; });
  const close = value => { if (!cover.isConnected) return; cover.remove(); document.removeEventListener('keydown', keys, true); if (before && before.focus && before.isConnected) before.focus({ preventScroll: true }); if (onClose) onClose(value); settled(value); };
  const keys = event => {
    if (open.length) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(null); }
    if (event.key === 'Tab') { const fields = [...node.querySelectorAll('button,input,select,textarea,a[href],[tabindex]')].filter(item => !item.disabled && item.tabIndex >= 0 && item.offsetParent); if (!fields.length) return; const first = fields[0]; const last = fields[fields.length - 1]; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); } }
    if (event.key === 'Enter' && !event.isComposing && event.target.matches && event.target.matches('input:not([type=checkbox]):not([type=radio])') && node.contains(event.target)) { const main = bar.querySelector('.primary'); if (main && !event.target.dataset.keepEnter) { event.preventDefault(); main.click(); } }
  };
  for (const action of actions) bar.append(button({ label: action.label, icon: action.icon, className: action.primary ? 'primary' : action.danger ? 'danger' : 'plain', onClick: async () => { const result = action.onClick ? await action.onClick() : action.value; if (result !== false) close(result === undefined ? action.value ?? true : result); } }));
  cover.append(node);
  cover.addEventListener('pointerdown', event => { if (event.target === cover) close(null); });
  document.body.append(cover);
  document.addEventListener('keydown', keys, true);
  const first = node.querySelector('[autofocus]') || node.querySelector('.dialog-body input,.dialog-body select,.dialog-body textarea') || bar.querySelector('.primary') || node.querySelector('button');
  if (first) { first.focus({ preventScroll: true }); if (first.select && first.type === 'text') first.select(); }
  return { node, close, done };
}
export const confirmDialog = (title, text, { yes = 'OK', no = 'Cancel', danger = false } = {}) => dialog({ title, content: h('p', { className: 'dialog-text' }, text), actions: [{ label: no, value: false }, { label: yes, value: true, primary: !danger, danger }] }).done;

let toastTimer = 0;
export function toast(message, { action = null, time = 4200, tone = '' } = {}) {
  let node = document.querySelector('.toast');
  if (!node) { node = h('div', { className: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(node); }
  node.className = `toast is-shown ${tone ? `is-${tone}` : ''}`;
  node.replaceChildren(h('span', null, message), ...(action ? [button({ label: action.label, className: 'toast-action', onClick: () => { node.classList.remove('is-shown'); action.onClick(); } })] : []));
  clearTimeout(toastTimer);
  if (time) toastTimer = setTimeout(() => node.classList.remove('is-shown'), time);
  return () => node.classList.remove('is-shown');
}
// Shown while something takes a moment.
export function busy(message) {
  const text = h('span', null, message);
  const bar = h('i');
  const node = h('div', { className: 'busy', role: 'status' }, h('div', { className: 'busy-card' }, text, h('div', { className: 'busy-bar' }, bar)));
  document.body.append(node);
  return { say(words, fraction = null) { text.textContent = words; bar.style.width = fraction === null ? '' : `${Math.round(fraction * 100)}%`; bar.classList.toggle('is-moving', fraction === null); }, end() { node.remove(); } };
}
export const pause = () => new Promise(resolve => { setTimeout(resolve, 0); });

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------
// A number with a unit. Typing "2 in", "50 mm" or "12pt" works too.
const UNIT_CM = { cm: 1, mm: 0.1, in: 2.54, '"': 2.54, pt: 2.54 / 72, px: 2.54 / 96 };
export function numberField({ label = '', unit = '', value = 0, min = -Infinity, max = Infinity, step = 1, places = 2, onChange, className = '' }) {
  let current = value;
  const show = number => (number === null || number === undefined || Number.isNaN(number) ? '' : `${round(number, places)}${unit ? (unit === '%' || unit === '°' ? unit : ` ${unit}`) : ''}`);
  const input = h('input', { type: 'text', inputMode: 'decimal', value: show(value), 'aria-label': label, autocomplete: 'off', spellcheck: false });
  const commit = next => { const limited = clamp(next, min, max); if (Number.isFinite(limited) && Math.abs(limited - (current === null ? NaN : current)) > 1e-6 || current === null) { current = limited; onChange(limited); } input.value = show(current); };
  const read = () => { const match = /^\s*(-?[\d.,]+)\s*([a-z"%°]*)/i.exec(input.value); if (!match) return null; let number = Number(match[1].replace(',', '.')); const typed = match[2].toLowerCase(); if (typed && typed !== unit && UNIT_CM[typed] && UNIT_CM[unit]) number = number * UNIT_CM[typed] / UNIT_CM[unit]; return Number.isFinite(number) ? number : null; };
  input.addEventListener('focus', () => input.select());
  input.addEventListener('change', () => { const number = read(); if (number === null) input.value = show(current); else commit(number); });
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); const number = read(); if (number !== null) commit(number); input.select(); } if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); const base = read(); commit((base === null ? 0 : base) + (event.key === 'ArrowUp' ? step : -step) * (event.shiftKey ? 10 : 1)); input.select(); } event.stopPropagation(); });
  const steps = h('div', { className: 'steps' }, h('button', { type: 'button', tabIndex: -1, 'aria-label': `${label} up`, onmousedown: keepFocus, onclick: () => commit((current || 0) + step) }), h('button', { type: 'button', tabIndex: -1, 'aria-label': `${label} down`, onmousedown: keepFocus, onclick: () => commit((current || 0) - step) }));
  const node = h('div', { className: `number ${className}` }, input, steps);
  node.set = next => { if (document.activeElement === input) return; current = next; input.value = show(next); };
  node.input = input;
  return node;
}
export function field(label, control, { inline = true } = {}) { return h('label', { className: `field${inline ? '' : ' is-stacked'}` }, h('span', null, label), control); }
export function select(options, value, onChange, { label = '', className = '' } = {}) {
  const node = h('select', { className: `select ${className}`, 'aria-label': label, onchange: () => onChange(node.value) }, options.map(([key, name]) => h('option', { value: key, selected: String(key) === String(value) }, name)));
  node.set = next => { node.value = next; };
  return node;
}
export function checkbox(label, checked, onChange) {
  const input = h('input', { type: 'checkbox', checked, onchange: () => onChange(input.checked) });
  const node = h('label', { className: 'check' }, input, h('span', null, label));
  node.set = value => { input.checked = value; };
  return node;
}
export function slider({ label, value, min = 0, max = 100, step = 1, unit = '%', onInput, onChange = null }) {
  const read = h('output', null, `${round(value, 1)}${unit}`);
  const input = h('input', { type: 'range', min, max, step, value, 'aria-label': label, oninput: () => { read.textContent = `${round(Number(input.value), 1)}${unit}`; onInput(Number(input.value)); }, onchange: () => { if (onChange) onChange(Number(input.value)); } });
  const node = h('label', { className: 'slider' }, h('span', null, label), input, read);
  node.set = next => { if (document.activeElement === input && input.matches(':active')) return; input.value = next; read.textContent = `${round(next, 1)}${unit}`; };
  return node;
}
// A measurement to feel out by eye: a slider for the usual range, minus and plus for small
// steps, and a box to type an exact number (also "5 mm"). Made for fingers as well.
// reach: where the slider ends; max: the most that can be typed. slide: false for no slider.
export function amount({ label, unit = '', min = 0, max = 100, reach = max, step = 1, places = 2, slide = true, onInput, onDone = () => {} }) {
  let current = min;
  let dragging = false;
  const show = value => `${round(value, places)}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`;
  const name = h('span', { className: 'amount-name' }, label);
  const input = h('input', { type: 'text', inputMode: 'decimal', 'aria-label': label, autocomplete: 'off', spellcheck: false });
  const range = slide ? h('input', { type: 'range', min, max: reach, step, 'aria-label': `${label}, slider` }) : null;
  const go = (value, typed = false) => {
    const next = clamp(round(value, typed ? 3 : places), min, max);
    if (Math.abs(next - current) > 1e-6) { current = next; onInput(next); }
    input.value = show(current);
    if (range && !dragging) range.value = current;
  };
  const read = () => { const match = /^\s*(-?[\d.,]+)\s*([a-z"%]*)/i.exec(input.value); if (!match) return null; let number = Number(match[1].replace(',', '.')); const own = match[2].toLowerCase(); if (own && own !== unit && UNIT_CM[own] && UNIT_CM[unit]) number = number * UNIT_CM[own] / UNIT_CM[unit]; return Number.isFinite(number) ? number : null; };
  const commit = () => { const number = read(); if (number === null) input.value = show(current); else { go(number, true); onDone(); } };
  // From 0.63 the next step is 0.65, not 0.68: round numbers are what people want.
  const nudge = way => { const steps = current / step; go((way > 0 ? Math.floor(steps + 1e-6) + 1 : Math.ceil(steps - 1e-6) - 1) * step); };
  input.addEventListener('focus', () => input.select());
  input.addEventListener('change', commit);
  input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); commit(); input.select(); } if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); nudge(event.key === 'ArrowUp' ? 1 : -1); input.select(); } });
  if (range) {
    range.addEventListener('input', () => { dragging = true; go(Number(range.value)); });
    range.addEventListener('change', () => { dragging = false; onDone(); });
    range.addEventListener('keydown', event => event.stopPropagation());
  }
  const press = (sign, way) => h('button', { type: 'button', className: 'amount-step', 'aria-label': `${label}: ${way > 0 ? 'more' : 'less'}`, onmousedown: keepFocus, onclick: () => nudge(way) }, sign);
  const node = h('div', { className: 'amount', role: 'group', 'aria-label': label }, h('div', { className: 'amount-head' }, name, h('div', { className: 'amount-box' }, press('\u2212', -1), input, press('+', 1))), range);
  node.set = value => { if (dragging) return; current = value; if (document.activeElement !== input) input.value = show(value); if (range) range.value = value; };
  node.name = words => {
    if (name.textContent === words) return;
    name.textContent = words;
    node.setAttribute('aria-label', words);
    input.setAttribute('aria-label', words);
    if (range) range.setAttribute('aria-label', `${words}, slider`);
    const [less, more] = node.querySelectorAll('.amount-step');
    less.setAttribute('aria-label', `${words}: less`);
    more.setAttribute('aria-label', `${words}: more`);
  };
  node.input = input;
  node.range = range;
  return node;
}
export function segmented(options, value, onChange, label = '') {
  const node = h('div', { className: 'segmented', role: 'radiogroup', 'aria-label': label });
  const buttons = options.map(([key, name, glyph]) => { const item = button({ icon: glyph, label: glyph ? '' : name, title: name, onClick: () => { node.set(key); onChange(key); } }); item.setAttribute('role', 'radio'); item.dataset.key = key; return item; });
  node.append(...buttons);
  node.set = next => { for (const item of buttons) item.setAttribute('aria-checked', String(item.dataset.key === String(next))); };
  node.set(value);
  return node;
}

// ---------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------
const STANDARD = [['C00000', 'Dark red'], ['FF0000', 'Red'], ['FFC000', 'Orange'], ['FFFF00', 'Yellow'], ['92D050', 'Light green'], ['00B050', 'Green'], ['00B0F0', 'Light blue'], ['0070C0', 'Blue'], ['002060', 'Dark blue'], ['7030A0', 'Purple']];
const THEME_ORDER = [['bg1', 'Background 1'], ['tx1', 'Text 1'], ['bg2', 'Background 2'], ['tx2', 'Text 2'], ['accent1', 'Accent 1'], ['accent2', 'Accent 2'], ['accent3', 'Accent 3'], ['accent4', 'Accent 4'], ['accent5', 'Accent 5'], ['accent6', 'Accent 6']];
const RECENT = 'polymath-slides.recent-colours';
export const recentColours = () => { try { return JSON.parse(localStorage.getItem(RECENT) || '[]').filter(item => /^[0-9A-F]{6}$/.test(item)).slice(0, 10); } catch (error) { return []; } };
export function rememberColour(hex) { try { localStorage.setItem(RECENT, JSON.stringify([hex, ...recentColours().filter(item => item !== hex)].slice(0, 10))); } catch (error) { /* private window */ } }
export const cssOf = (colors, description) => { const color = colors.resolve(colorNode(description)); return color ? `rgba(${Math.round(color.r)},${Math.round(color.g)},${Math.round(color.b)},${color.a === undefined ? 1 : color.a})` : 'transparent'; };

// colors: the slide's ColorContext. onPick(description | null, { live })
export function colourPicker({ colors, onPick, none = null, automatic = null, current = null }) {
  const pick = (description, close = true) => { if (description && description.hex) rememberColour(description.hex); onPick(description, { live: !close }); if (close) closePopovers(); };
  const chip = (description, name) => h('button', { type: 'button', className: 'chip', title: name, 'aria-label': name, style: { background: cssOf(colors, description) }, onmousedown: keepFocus, onclick: () => pick(description), 'aria-pressed': current && current.scheme === description.scheme && current.hex === description.hex && (current.lumMod || 0) === (description.lumMod || 0) ? 'true' : null });
  const node = h('div', { className: 'colours' });
  if (none) node.append(button({ label: none, className: 'colour-none', onClick: () => pick(null) }));
  if (automatic) node.append(button({ label: automatic.label, className: 'colour-none', swatch: cssOf(colors, automatic.color), onClick: () => pick(automatic.color) }));
  node.append(h('h3', null, 'Theme colours'));
  const columns = THEME_ORDER.map(([scheme, name]) => [{ scheme }, ...themeVariations(colors.schemeColor(scheme)).map(change => ({ scheme, ...change }))].map((description, index) => chip(description, `${name}${index ? `, ${description.lumOff ? `lighter ${Math.round(description.lumOff / 1000)}%` : `darker ${Math.round((100000 - description.lumMod) / 1000)}%`}` : ''}`)));
  node.append(h('div', { className: 'chips is-theme' }, columns.map(column => h('div', null, column))));
  node.append(h('h3', null, 'Standard colours'), h('div', { className: 'chips' }, STANDARD.map(([hex, name]) => chip({ hex }, name))));
  const recent = recentColours();
  if (recent.length) node.append(h('h3', null, 'Recent colours'), h('div', { className: 'chips' }, recent.map(hex => chip({ hex }, `#${hex}`))));
  const start = current ? colors.resolve(colorNode(current)) : { r: 184, g: 64, b: 31 };
  const box = h('input', { type: 'color', value: `#${rgbToHex(start).toLowerCase()}`, 'aria-label': 'Any colour', oninput: () => { hex.value = box.value.slice(1).toUpperCase(); onPick({ hex: hex.value }, { live: true }); }, onchange: () => { rememberColour(box.value.slice(1).toUpperCase()); } });
  const hex = h('input', { type: 'text', className: 'hex', value: rgbToHex(start), maxLength: 7, spellcheck: false, 'aria-label': 'Colour code', dataset: { keepEnter: '1' }, onkeydown: event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); const match = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.value.trim()); if (match) { const full = match[1].length === 3 ? [...match[1]].map(letter => letter + letter).join('') : match[1]; pick({ hex: full.toUpperCase() }); } } } });
  const more = h('div', { className: 'colour-more' }, box, h('span', null, '#'), hex);
  if ('EyeDropper' in globalThis) more.append(button({ icon: 'pick-colour', title: 'Pick a colour from the screen', onClick: async () => { closePopovers(); try { const { sRGBHex } = await new EyeDropper().open(); const found = /^#/.test(sRGBHex) ? sRGBHex.slice(1).toUpperCase() : rgbToHex(Object.fromEntries((sRGBHex.match(/\d+/g) || []).slice(0, 3).map((value, index) => ['rgb'[index], Number(value)]))); rememberColour(found); onPick({ hex: found }, { live: false }); } catch (error) { /* cancelled */ } } }));
  node.append(h('h3', null, 'More'), more);
  return node;
}
export const readableOn = hex => (contrastRatio(hexToRgb(hex), { r: 255, g: 255, b: 255 }) >= 4.5 ? '#fff' : '#16212f');

// Reads what a person typed or dropped, whatever it is.
export function chooseFiles(accept, multiple = false) {
  return new Promise(resolve => {
    const input = h('input', { type: 'file', accept, multiple, style: { display: 'none' }, onchange: () => { resolve([...input.files]); input.remove(); }, oncancel: () => { resolve([]); input.remove(); } });
    document.body.append(input);
    input.click();
  });
}
