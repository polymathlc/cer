// Polymath Slides: opening, saving and remembering files.
//
// Nothing is uploaded. In Chrome and Edge a file is opened and saved in place on
// the Mac, like any other app. In Safari, which cannot do that, Save downloads
// the file and a working copy is kept in the browser.

import { Deck, shapesIn, placeholderOf } from './deck.mjs';
import { REL, TYPE } from './opc.mjs';
import { element } from './xml.mjs';
import { ORDER } from './schema.mjs';
import { isZip } from './zip.mjs';

export const canSaveInPlace = () => typeof globalThis.showSaveFilePicker === 'function';
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const OPEN_TYPES = [{ description: 'PowerPoint', accept: { [PPTX]: ['.pptx', '.potx', '.ppsx', '.pptm', '.ppsm', '.potm'], 'application/vnd.ms-powerpoint': ['.ppt', '.pps', '.pot'] } }];
export const OPEN_ACCEPT = '.pptx,.potx,.ppsx,.pptm,.ppsm,.potm,.ppt,.pps,.pot';
export const isSlidesName = name => /\.(pptx|potx|ppsx|pptm|ppsm|potm|ppt|pps|pot)$/i.test(name);

// { name, bytes, handle }
export async function pickFile() {
  if (typeof globalThis.showOpenFilePicker === 'function') {
    let handles;
    try { handles = await showOpenFilePicker({ types: OPEN_TYPES, multiple: false }); } catch (error) { if (error.name === 'AbortError') return null; throw error; }
    return readHandle(handles[0]);
  }
  const { chooseFiles } = await import('./ui.mjs');
  const [file] = await chooseFiles(OPEN_ACCEPT);
  return file ? readFile(file) : null;
}
export async function readFile(file, handle = null) { return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), handle }; }
export async function readHandle(handle) { return readFile(await handle.getFile(), handle); }
export async function mayUse(handle, mode = 'read') {
  if (!handle.queryPermission) return true;
  if (await handle.queryPermission({ mode }) === 'granted') return true;
  return await handle.requestPermission({ mode }) === 'granted';
}

// Turns whatever was opened into a deck. Old .ppt files are converted on the way in.
// askPassword(again) gives the password of a locked file, or null to stop. Returns null then.
export async function openBytes(bytes, { onStep = () => {}, askPassword = async () => null } = {}) {
  if (isZip(bytes)) return { deck: await Deck.open(bytes), converted: false, lock: null };
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    const { isLocked, unlock, Lock } = await import('./crypt.mjs');
    if (isLocked(bytes)) {
      for (let again = false; ; again = true) {
        const password = await askPassword(again);
        if (password === null) return null;
        let open = null;
        try { open = await unlock(bytes, password); } catch (error) { if (error.name === 'WrongPassword') continue; throw error; }
        if (!isZip(open)) throw new Error('This is not a PowerPoint file.');
        return { deck: await Deck.open(open), converted: false, lock: await Lock.make(password) };
      }
    }
    onStep('Converting from the old PowerPoint format');
    const { convertPpt } = await import('./ppt97.mjs');
    return { deck: await convertPpt(bytes), converted: true, lock: null };
  }
  throw new Error('This is not a PowerPoint file.');
}
// A template or a show that is opened to be edited is saved as an ordinary presentation.
export function asPresentation(deck) {
  const { presentationPart } = deck;
  if (presentationPart.contentType === TYPE.template || presentationPart.contentType === TYPE.slideshow) { presentationPart.contentType = TYPE.presentation; presentationPart.touch(); return true; }
  return false;
}

export async function writeHandle(handle, bytes) {
  const stream = await handle.createWritable();
  await stream.write(bytes);
  await stream.close();
}
export async function pickSaveHandle(name) {
  try { return await showSaveFilePicker({ suggestedName: name, types: [{ description: 'PowerPoint presentation', accept: { [PPTX]: ['.pptx'] } }] }); } catch (error) { if (error.name === 'AbortError') return null; throw error; }
}
export function download(bytes, name, type = PPTX) {
  const address = URL.createObjectURL(new Blob([bytes], { type }));
  const link = document.createElement('a');
  link.href = address;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(address), 60000);
}
export const tidyName = name => name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Presentation';
export const withoutExtension = name => name.replace(/\.(pptx|potx|ppsx|pptm|ppsm|potm|ppt|pps|pot)$/i, '');

// ---------------------------------------------------------------------------
// Remembering
// ---------------------------------------------------------------------------
const DATABASE = 'polymath-slides';
let opening = null;
function database() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => { const base = request.result; if (!base.objectStoreNames.contains('recent')) base.createObjectStore('recent', { keyPath: 'id' }); if (!base.objectStoreNames.contains('drafts')) base.createObjectStore('drafts', { keyPath: 'id' }); };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    opening.catch(() => { opening = null; });
  }
  return opening;
}
async function store(name, mode, action) {
  try {
    const base = await database();
    return await new Promise((resolve, reject) => {
      const transaction = base.transaction(name, mode);
      const request = action(transaction.objectStore(name));
      transaction.oncomplete = () => resolve(request ? request.result : undefined);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } catch (error) { return undefined; }     // private windows have no storage: the app works without
}
const newest = list => (list || []).sort((a, b) => b.time - a.time);
export const recents = async () => newest(await store('recent', 'readonly', table => table.getAll())).slice(0, 12);
export async function rememberRecent({ id, name, handle = null, thumb = null, locked = false }) {
  const all = await recents();
  for (const old of all) if (old.id !== id && handle && old.handle && old.handle.isSameEntry && await old.handle.isSameEntry(handle).catch(() => false)) await store('recent', 'readwrite', table => table.delete(old.id));
  await store('recent', 'readwrite', table => table.put({ id, name, handle, thumb, locked, time: Date.now() }));
  for (const old of all.slice(11)) await store('recent', 'readwrite', table => table.delete(old.id));
}
export const forgetRecent = id => store('recent', 'readwrite', table => table.delete(id));

// Working copies, in case the window closes before the file is saved.
export const drafts = async () => newest(await store('drafts', 'readonly', table => table.getAll()));
export const keepDraft = draft => store('drafts', 'readwrite', table => table.put({ ...draft, time: Date.now() }));
export const dropDraft = id => store('drafts', 'readwrite', table => table.delete(id));
export async function askToKeepStorage() { try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (error) { /* not offered here */ } }

// ---------------------------------------------------------------------------
// Slides from another presentation
// ---------------------------------------------------------------------------
// Copies slides in at `index`. With keepDesign their own master comes too.
export function importSlides(deck, source, parts, index, { keepDesign = false } = {}) {
  return deck.edit(parts.length > 1 ? 'Insert slides' : 'Insert slide', () => {
    const masters = new Map();
    const made = [];
    parts.forEach((part, offset) => {
      const layout = source.layoutOf(part);
      const master = source.masterOf(part);
      let target = null;
      if (keepDesign && master) { if (!masters.has(master)) masters.set(master, copyMaster(deck, source, master)); target = masters.get(master).get(layout); }
      if (!target) target = matchLayout(deck, source, layout, deck.slides[Math.max(0, index - 1)]);
      const copy = source.clonePart(part, deck, { keepLayout: false });
      for (const relation of [...copy.relationships]) if ([REL.notesSlide].includes(relation.type) && !deck.package.part(relation.target)) copy.unrelate(relation.id);
      const old = copy.relationships.findIndex(relation => relation.type === REL.slideLayout);
      if (old >= 0) copy.relationships[old].target = target.name;
      else {
        // Keep the id the slide used for its layout, in case something refers to it.
        const was = part.relationships.find(relation => relation.type === REL.slideLayout);
        copy.relationships.push({ id: was && !copy.relation(was.id) ? was.id : copy.nextRelationshipId(), type: REL.slideLayout, target: target.name, external: false });
      }
      const notes = copy.relatedByType(REL.notesSlide);
      if (notes) { const master_ = deck.presentationPart.relatedByType(REL.notesMaster); notes.relationships = notes.relationships.filter(relation => relation.type !== REL.notesMaster); if (master_) notes.relate(master_, REL.notesMaster); else { copy.relationships = copy.relationships.filter(relation => relation.type !== REL.notesSlide); deck.package.removePart(notes); } }
      deck.stampCreation(copy);
      deck.insertSlidePart(copy, index + offset);
      made.push(copy);
    });
    return made;
  });
}
function matchLayout(deck, source, layout, neighbour) {
  const master = (neighbour && deck.masterOf(neighbour.part)) || deck.masters[0];
  const layouts = deck.layoutsOf(master);
  const type = layout ? layout.root.get('type') : null;
  const name = layout ? source.layoutName(layout) : '';
  const kinds = item => shapesIn((item === layout ? source : deck).tree(item)).map(placeholderOf).filter(Boolean).filter(node => !['dt', 'ftr', 'sldNum'].includes(node.get('type'))).length;
  return layouts.find(item => deck.layoutName(item) === name && item.root.get('type') === type) || (type && layouts.find(item => item.root.get('type') === type)) || layouts.find(item => deck.layoutName(item) === name) || (layout && layouts.find(item => kinds(item) === kinds(layout))) || layouts.find(item => item.root.get('type') === 'obj') || layouts[0];
}
// Brings a whole master across with its theme and layouts. Returns old layout → new layout.
export function copyMaster(deck, source, master) {
  const pack = deck.package;
  const clone = (part, stem) => { const copy = pack.addXml(pack.nextName(stem, '.xml'), part.contentType, part.root.clone()); return copy; };
  const copyRelations = (from, to, skip) => { for (const relation of from.relationships) { if (skip.includes(relation.type)) continue; if (relation.external) { to.relationships.push({ ...relation }); continue; } const other = from.owner.part(relation.target); if (other) to.relationships.push({ ...relation, target: /^(image|video|audio)\//.test(other.contentType) ? pack.addMedia(other.bytes, other.name.split('.').pop().toLowerCase(), other.contentType).name : source.clonePart(other, deck).name }); } };
  const copy = clone(master, '/ppt/slideMasters/slideMaster');
  copyRelations(master, copy, [REL.slideLayout, REL.theme]);
  const theme = master.relatedByType(REL.theme);
  if (theme) { const fresh = clone(theme, '/ppt/theme/theme'); copyRelations(theme, fresh, []); const was = master.relationships.find(relation => relation.type === REL.theme); copy.relationships.push({ id: was.id, type: REL.theme, target: fresh.name, external: false }); }
  const list = deck.presentation.ensure('p:sldMasterIdLst', ORDER.presentation);
  let nextId = 2147483648;
  for (const node of list.all('p:sldMasterId')) nextId = Math.max(nextId, node.number('id') + 1);
  for (const other of deck.masters) for (const node of other.root.descendants('p:sldLayoutId')) nextId = Math.max(nextId, node.number('id') + 1);
  list.append(element('p:sldMasterId', { id: nextId, 'r:id': deck.presentationPart.relate(copy, REL.slideMaster) }));
  const map = new Map();
  const holder = copy.root.child('p:sldLayoutIdLst');
  if (holder) holder.clear();
  for (const layout of source.layoutsOf(master)) {
    nextId += 1;
    const fresh = clone(layout, '/ppt/slideLayouts/slideLayout');
    copyRelations(layout, fresh, [REL.slideMaster]);
    const was = layout.relationships.find(relation => relation.type === REL.slideMaster);
    fresh.relationships.push({ id: was ? was.id : fresh.nextRelationshipId(), type: REL.slideMaster, target: copy.name, external: false });
    copy.root.ensure('p:sldLayoutIdLst', ORDER.master).append(element('p:sldLayoutId', { id: nextId, 'r:id': copy.relate(fresh, REL.slideLayout, { reuse: false }) }));
    map.set(layout, fresh);
  }
  deck.presentationPart.touch();
  return map;
}
