// Polymath Slides: the first screen. Start something new, or pick up where you left off.

import { h, button, menu, toast } from './ui.mjs';
import { icon } from './icons.mjs';
import { SlideRenderer, finishLayout } from './render.mjs';
import { MediaStore } from './media.mjs';
import { DESIGNS, STARTERS, newDeck, newFromStarter, layoutByType, designById } from './template.mjs';
import * as files from './files.mjs';
import { shapesIn, placeholderOf } from './deck.mjs';
import { setBodyText } from './text.mjs';

const pictures = new Map();
// A real first slide of the design, drawn by the same code that draws every slide.
function firstSlide(key, make, width) {
  const holder = h('div', { className: 'thumb', style: { width: `${width}px`, height: `${width * 9 / 16}px` } });
  requestAnimationFrame(() => {
    if (!pictures.has(key)) pictures.set(key, make());
    const deck = pictures.get(key);
    const view = new SlideRenderer(deck, new MediaStore()).render(deck.slides[0].part, 'thumb');
    const scale = width / view.width;
    view.element.style.transform = `scale(${scale})`;
    view.element.style.transformOrigin = '0 0';
    holder.append(view.element);
    finishLayout(view.element);
  });
  return holder;
}
const sample = design => () => {
  const deck = newDeck({ design });
  const part = deck.addSlide(layoutByType(deck, 'title'));
  const words = { ctrTitle: design.name === 'Plain' ? 'Blank' : design.name, subTitle: 'A subtitle goes here' };
  for (const shape of shapesIn(deck.tree(part))) { const type = placeholderOf(shape).get('type'); if (words[type]) setBodyText(shape.child('p:txBody'), words[type]); }
  return deck;
};
const when = time => { const minutes = (Date.now() - time) / 60000; if (minutes < 1.5) return 'Just now'; if (minutes < 60) return `${Math.round(minutes)} minutes ago`; const date = new Date(time); const today = new Date(); return date.toDateString() === today.toDateString() ? `Today, ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : date.toLocaleDateString([], { day: 'numeric', month: 'short', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' }); };

export async function renderStart(app, host) {
  const card = (thumb, title, note, onClick) => h('button', { type: 'button', className: 'start-card', onclick: onClick }, thumb, h('span', null, h('b', null, title), note ? h('small', null, note) : null));
  const fresh = h('div', { className: 'start-grid' }, card(h('div', { className: 'thumb is-blank', html: icon('plus', 30) }), 'Blank', 'White slides, Calibri', () => app.startNew(null, DESIGNS[0])), STARTERS.map(starter => card(firstSlide(starter.id, () => newFromStarter(starter), 208), starter.name, starter.note, () => app.startNew(starter))));
  const designs = h('div', { className: 'start-grid is-small' }, DESIGNS.slice(1).map(design => card(firstSlide(`design-${design.id}`, sample(design), 158), design.name, '', () => app.startNew(null, design))));
  const recent = h('div', { className: 'recent' });
  const open = button({ label: 'Open a PowerPoint file', icon: 'folder', className: 'primary large', onClick: () => app.run('open') });
  host.replaceChildren(h('div', { className: 'start-page' },
    h('header', { className: 'start-head' }, h('img', { src: './assets/app-icons/mark.svg', alt: '', width: 44, height: 44 }), h('div', null, h('h1', null, 'Polymath Slides'), h('p', null, 'Open, edit and save PowerPoint files. They stay on your computer.')), h('div', { className: 'start-actions' }, app.deck ? button({ label: `Back to ${app.file.name}`, className: 'plain large', onClick: () => app.resume() }) : null, open)),
    h('section', null, h('h2', null, 'Start with'), fresh), recent, h('section', null, h('h2', null, 'Or a design'), designs),
    h('p', { className: 'start-foot' }, 'You can also drop a .pptx or .ppt file anywhere on this page.')));
  await showRecent(app, recent);
}
async function showRecent(app, host) {
  const [kept, list] = [await files.drafts(), await files.recents()];
  const rows = [];
  for (const draft of kept) rows.push({ id: draft.id, name: draft.name, thumb: draft.thumb, locked: draft.locked, time: draft.time, note: 'Not saved yet', draft });
  for (const item of list) if (!kept.some(draft => draft.id === item.id)) rows.push({ ...item, note: item.handle ? '' : 'Downloaded file' });
  rows.sort((a, b) => b.time - a.time);
  if (!rows.length) { host.replaceChildren(); return; }
  const openRow = async row => {
    if (app.deck && app.file.id === row.id) { app.resume(); return; }
    if (row.draft) { await app.openFile({ name: `${row.name}.pptx`, bytes: row.draft.bytes, handle: row.draft.handle || null }, { draft: row.draft }); return; }
    if (!row.handle) { toast('Choose the file from your Downloads folder.'); app.run('open'); return; }
    try { if (!(await files.mayUse(row.handle))) return; await app.openFile(await files.readHandle(row.handle)); } catch (error) { toast('That file has been moved or deleted.'); await files.forgetRecent(row.id); showRecent(app, host); }
  };
  const item = row => { const more = button({ icon: 'more', title: `More about ${row.name}`, className: 'quiet', onClick: event => { event.stopPropagation(); menu(more, [{ label: 'Open', icon: 'folder', onClick: () => openRow(row) }, row.draft ? { label: 'Download a copy', icon: 'download', onClick: () => files.download(row.draft.bytes, `${row.name}.pptx`) } : null, { label: row.draft ? 'Discard the changes' : 'Remove from this list', icon: 'trash', onClick: async () => { await files.forgetRecent(row.id); if (row.draft) await files.dropDraft(row.id); showRecent(app, host); } }].filter(Boolean), { align: 'end' }); } }); return h('div', { className: 'recent-row' }, h('button', { type: 'button', className: 'recent-open', onclick: () => openRow(row) }, row.thumb ? h('img', { src: row.thumb, alt: '' }) : h('i', { html: icon(row.locked ? 'lock' : 'file', 24) }), h('span', null, h('b', null, row.name), h('small', null, [row.note, when(row.time)].filter(Boolean).join('  ·  ')))), more); };
  host.replaceChildren(h('section', null, h('h2', null, 'Recent'), h('div', { className: 'recent-list' }, rows.slice(0, 10).map(item))));
}
export { designById };
