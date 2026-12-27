// Polymath Slides: comments.
//
// A file holds one of two kinds, and PowerPoint only ever shows one of them.
//   classic  a list for each slide, authors in commentAuthors.xml. Every version
//            of PowerPoint opens it, so a presentation without comments gets it.
//   modern   threads that can be resolved and tied to an object (PowerPoint 2021
//            and Microsoft 365). A file that has this kind keeps it.
// Everything here goes by an id, never by a node: undo makes new nodes.

import { element, textElement, NAMESPACES } from './xml.mjs';
import { REL, TYPE } from './opc.mjs';
import { ORDER } from './schema.mjs';
import { newGuid } from './units.mjs';

const UNIT = 1587.5;                 // classic places count in 576ths of an inch
const REPLY_STEP = 96 * UNIT;        // PowerPoint puts each reply this much further down
const THREADING = '{C676402C-5697-4E1C-873F-D02D1690AC5C}';
const SLIDE_LINK = '{6950BFC3-D8DA-4A85-94F7-54DA5524770B}';
const CREATION = '{BB962C8B-B14F-4D97-AF65-F5344CB8AC3E}';
const MONIKERS = { 'p:sp': 'ac:spMk', 'p:pic': 'ac:picMk', 'p:graphicFrame': 'ac:graphicFrameMk', 'p:cxnSp': 'ac:cxnSpMk', 'p:grpSp': 'ac:grpSpMk' };
const OBJECTS = new Set(Object.values(MONIKERS));
const NOBODY = { name: 'Someone', initials: '?', order: 0 };

const rootOf = part => { try { return part ? part.root : null; } catch (error) { return null; } };
const freeName = (pack, stem) => (pack.part(`${stem}.xml`) ? pack.nextName(stem, '.xml') : `${stem}.xml`);
const hexadecimal = value => Number(value || 0).toString(16).toUpperCase();

export function initialsOf(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  const chosen = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return chosen.map(word => [...word][0]).join('').toUpperCase() || '?';
}

// ---- times ------------------------------------------------------------------
// Classic comments hold the writer's own clock and how far it was from universal
// time (universal = local + bias). Modern ones hold universal time.
function readStamp(text, bias) {
  const match = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,3})\d*)?)?(Z|[+-]\d\d:\d\d)?$/.exec(text || '');
  if (!match) return null;
  if (match[8]) return new Date(text);
  const numbers = [Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6] || 0), Number((match[7] || '0').padEnd(3, '0'))];
  return bias === null ? new Date(...numbers) : new Date(Date.UTC(...numbers) + bias * 60000);
}
const universalStamp = date => date.toISOString().slice(0, 23);
const localStamp = date => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 23);

// ---- reading ------------------------------------------------------------------
const authorsPart = (deck, kind) => deck.presentationPart.relatedByType(kind === 'modern' ? REL.modernAuthors : REL.commentAuthors);
const listOf = (part, kind) => part.relatedByType(kind === 'modern' ? REL.modernComments : REL.comments);
const key = id => String(id).toUpperCase();

function authorsOf(deck) {
  const authors = new Map();
  const names = [];
  for (const [kind, tag] of [['classic', 'p:cmAuthor'], ['modern', 'p188:author']]) {
    const root = rootOf(authorsPart(deck, kind));
    for (const node of root ? root.all(tag) : []) {
      const name = node.get('name', '').trim() || NOBODY.name;
      if (!names.includes(name)) names.push(name);
      authors.set(key(node.get('id')), { name, initials: node.get('initials', '').trim() || initialsOf(name), order: names.indexOf(name), node });
    }
  }
  return authors;
}

const wordsOf = body => (body ? body.all('a:p').map(paragraph => paragraph.elements.map(node => {
  if (node.name === 'a:br') return '\n';
  const words = node.name === 'a:r' || node.name === 'a:fld' ? node.child('a:t') : null;
  return words ? words.textContent : '';
}).join('')).join('\n') : '');

function readClassic(root, who) {
  const items = new Map();
  for (const node of root ? root.all('p:cm') : []) {
    const threading = [...node.descendants('p15:threadingInfo')][0] || null;
    const above = threading && threading.child('p15:parentCm');
    const place = node.child('p:pos');
    const words = node.child('p:text');
    let id = `${node.get('authorId')}:${node.get('idx')}`;
    while (items.has(id)) id += '+';
    items.set(id, {
      id, node, kind: 'classic', author: who(node.get('authorId')), text: words ? words.textContent.replace(/\s+$/, '') : '',
      date: readStamp(node.get('dt'), threading ? threading.number('timeZoneBias', 0) : null),
      x: place ? place.number('x') * UNIT : 0, y: place ? place.number('y') * UNIT : 0,
      shape: null, resolved: false, replies: [], above: above ? `${above.get('authorId')}:${above.get('idx')}` : null,
    });
  }
  const threads = [];
  for (const item of items.values()) {
    let top = item;
    const passed = new Set();
    while (top.above && items.has(top.above) && !passed.has(top)) { passed.add(top); top = items.get(top.above); }
    if (top === item || passed.has(top)) threads.push(item); else top.replies.push(item);
  }
  return threads;
}

function readModern(root, who) {
  const common = node => ({ id: node.get('id'), node, author: who(node.get('authorId')), date: readStamp(node.get('created'), 0), text: wordsOf(node.child('p188:txBody')).replace(/\s+$/, '') });
  return (root ? root.all('p188:cm') : []).map(node => {
    const place = node.child('p188:pos');
    const anchor = node.firstOf(['ac:deMkLst', 'ac:txMkLst']);
    // The path runs from the presentation down; the last object on it is the one meant.
    const object = anchor ? anchor.elements.filter(item => OBJECTS.has(item.name)).pop() : null;
    const replies = node.child('p188:replyLst');
    return {
      ...common(node), kind: 'modern', x: place ? place.number('x') : 0, y: place ? place.number('y') : 0,
      shape: object ? object.get('id') : null, resolved: ['resolved', 'closed'].includes(node.get('status')),
      replies: replies ? replies.all('p188:reply').map(common) : [],
    };
  });
}

// The threads on a slide, in the order of the file. x and y are in EMU, counted
// from the object with the number `shape`, or from the slide when that is null.
export function commentsOf(deck, part) {
  if (!part || deck.kindOf(part) !== 'slide') return [];
  const [classic, modern] = [listOf(part, 'classic'), listOf(part, 'modern')];
  if (!classic && !modern) return [];
  const authors = authorsOf(deck);
  const who = id => authors.get(key(id)) || NOBODY;
  return [...readClassic(rootOf(classic), who), ...readModern(rootOf(modern), who)];
}
export const isCommented = part => Boolean(listOf(part, 'classic') || listOf(part, 'modern'));
export const hasComments = deck => deck.slides.some(slide => isCommented(slide.part));
export function commentKind(deck) {
  for (const kind of ['modern', 'classic']) if (deck.slides.some(slide => listOf(slide.part, kind))) return kind;
  return authorsPart(deck, 'modern') ? 'modern' : 'classic';
}
function find(deck, part, id) {
  for (const thread of commentsOf(deck, part)) {
    if (thread.id === id) return { thread, item: thread };
    const item = thread.replies.find(reply => reply.id === id);
    if (item) return { thread, item };
  }
  throw new Error('That comment is no longer there.');
}

// ---- writing: the parts around the comments -------------------------------------
function ensureAuthors(deck, kind) {
  const existing = authorsPart(deck, kind);
  if (existing) return existing;
  const modern = kind === 'modern';
  const part = deck.package.addXml(freeName(deck.package, modern ? '/ppt/authors' : '/ppt/commentAuthors'), modern ? TYPE.modernAuthors : TYPE.commentAuthors, element(modern ? 'p188:authorLst' : 'p:cmAuthorLst'));
  deck.presentationPart.relate(part, modern ? REL.modernAuthors : REL.commentAuthors);
  return part;
}
// Each classic comment has a number of its own among those of its author.
function classicAuthor(deck, author) {
  const part = ensureAuthors(deck, 'classic');
  const authors = part.root.all('p:cmAuthor');
  let node = authors.find(item => item.get('name') === author.name && item.get('initials') === author.initials);
  if (!node) {
    node = element('p:cmAuthor', { id: Math.max(0, ...authors.map(item => item.number('id'))) + 1, name: author.name, initials: author.initials, lastIdx: 0, clrIdx: authors.length });
    part.root.append(node);
  }
  const index = node.number('lastIdx') + 1;
  node.set('lastIdx', index);
  part.touch();
  return { id: node.get('id'), index };
}
function modernAuthor(deck, author) {
  const part = ensureAuthors(deck, 'modern');
  const [user, provider] = author.node && author.node.name === 'p188:author' ? [author.node.get('userId'), author.node.get('providerId')] : [author.name, 'None'];
  let node = part.root.all('p188:author').find(item => item === author.node || (item.get('name') === author.name && (!author.node || item.get('userId') === user)));
  if (!node) {
    node = element('p188:author', { id: newGuid(), name: author.name, initials: author.initials, userId: user, providerId: provider });
    part.root.append(node);
    part.touch();
  }
  return node.get('id');
}

function creationOf(part) {
  const list = part.root.path('p:cSld/p:extLst');
  const extension = list && list.all('p:ext').find(node => node.get('uri') === CREATION);
  const mark = extension && extension.child('p14:creationId');
  return mark ? mark.get('val') : null;
}
// A slide names its list of modern comments once more in its own extensions.
function linkToSlide(part, relationId) {
  const extensions = part.root.ensure('p:extLst', ORDER.slide);
  let extension = extensions.all('p:ext').find(node => node.get('uri') === SLIDE_LINK);
  if (!extension) { extension = element('p:ext', { uri: SLIDE_LINK }); extensions.append(extension); }
  extension.clear().append(element('p188:commentRel', { 'xmlns:p188': NAMESPACES.p188, 'r:id': relationId }));
  part.touch();
}
function unlinkFromSlide(part) {
  const extensions = part.root.child('p:extLst');
  const extension = extensions && extensions.all('p:ext').find(node => node.get('uri') === SLIDE_LINK);
  if (!extension) return;
  extension.detach();
  if (!extensions.elements.length) extensions.detach();
  part.touch();
}
function ensureList(deck, part, kind) {
  const existing = listOf(part, kind);
  if (existing) return existing;
  const { package: pack } = deck;
  if (kind === 'classic') {
    const list = pack.addXml(pack.nextName('/ppt/comments/comment', '.xml'), TYPE.comments, element('p:cmLst'));
    part.relate(list, REL.comments);
    return list;
  }
  if (!creationOf(part)) { deck.stampCreation(part); part.touch(); }
  const slide = deck.slides.find(item => item.part === part);
  const list = pack.addXml(freeName(pack, `/ppt/comments/modernComment_${hexadecimal(slide ? slide.id : 0)}_${hexadecimal(creationOf(part))}`), TYPE.modernComments, element('p188:cmLst'));
  linkToSlide(part, part.relate(list, REL.modernComments));
  return list;
}
function dropList(deck, part, kind) {
  for (const relation of part.relationsOf(kind === 'modern' ? REL.modernComments : REL.comments)) {
    const list = deck.package.part(relation.target);
    part.unrelate(relation.id);
    if (list) deck.package.removePart(list);
  }
  if (kind === 'modern') unlinkFromSlide(part);
}

// ---- writing: the comments themselves ----------------------------------------------
function classicNode(deck, { author, text, date, x, y }, above = null) {
  const { id, index } = classicAuthor(deck, author);
  const threading = element('p15:threadingInfo', { 'xmlns:p15': NAMESPACES.p15, timeZoneBias: date.getTimezoneOffset() }, above ? [element('p15:parentCm', { authorId: above.get('authorId'), idx: above.get('idx') })] : null);
  return element('p:cm', { authorId: id, dt: localStamp(date), idx: index }, [
    element('p:pos', { x: Math.round(x / UNIT), y: Math.round(y / UNIT) }), textElement('p:text', text),
    element('p:extLst', null, [element('p:ext', { uri: THREADING }, [threading])]),
  ]);
}
const modernBody = text => element('p188:txBody', null, [element('a:bodyPr'), element('a:lstStyle'), ...text.split('\n').map(line => element('a:p', null, line ? [element('a:r', null, [textElement('a:t', line)])] : null))]);
const modernFacts = (deck, { author, date }) => ({ id: newGuid(), authorId: modernAuthor(deck, author), created: universalStamp(date) });
function modernNode(deck, part, { author, text, date, x, y, shape, resolved, replies }) {
  const slide = deck.slides.find(item => item.part === part);
  const path = [element('pc:docMk'), element('pc:sldMk', { cId: creationOf(part) || 0, sldId: slide ? slide.id : 0 })];
  const object = shape === null || shape === undefined ? null : [...part.root.descendants('p:cNvPr')].find(node => node.get('id') === String(shape));
  const moniker = object && object.parent && object.parent.parent ? MONIKERS[object.parent.parent.name] : null;
  if (moniker) { const made = object.descendant('a16:creationId'); path.push(element(moniker, { id: object.get('id'), creationId: made ? made.get('id') : null })); }
  const anchor = moniker ? element('ac:deMkLst', { 'xmlns:ac': NAMESPACES.ac, 'xmlns:pc': NAMESPACES.pc }, path) : element('pc:sldMkLst', { 'xmlns:pc': NAMESPACES.pc }, path);
  return element('p188:cm', { ...modernFacts(deck, { author, date }), status: resolved ? 'resolved' : null }, [
    anchor, element('p188:pos', { x: Math.round(x), y: Math.round(y) }),
    replies.length ? element('p188:replyLst', null, replies.map(reply => element('p188:reply', modernFacts(deck, reply), [modernBody(reply.text)]))) : null, modernBody(text),
  ]);
}
// Writes a whole thread and gives back its id.
function writeThread(deck, part, thread, kind) {
  const list = ensureList(deck, part, kind);
  let node;
  if (kind === 'modern') { node = modernNode(deck, part, thread); list.root.append(node); } else {
    node = classicNode(deck, thread);
    list.root.append(node, ...thread.replies.map((reply, index) => classicNode(deck, { ...reply, x: thread.x, y: thread.y + (index + 1) * REPLY_STEP }, node)));
  }
  list.touch();
  return kind === 'modern' ? node.get('id') : `${node.get('authorId')}:${node.get('idx')}`;
}
const tidy = text => String(text).replace(/\r\n?/g, '\n').trim();
const writer = author => { const name = String(author.name || '').trim() || NOBODY.name; return { name, initials: author.initials || initialsOf(name) }; };

// ---- what a person does ----------------------------------------------------------------
export function addComment(deck, part, { text, author, x = 0, y = 0, shape = null, date = new Date() }) {
  return deck.edit('Comment', () => writeThread(deck, part, { text: tidy(text), author: writer(author), x, y, shape, date, replies: [], resolved: false }, commentKind(deck)));
}
export function replyTo(deck, part, id, { text, author, date = new Date() }) {
  return deck.edit('Reply', () => {
    const { thread } = find(deck, part, id);
    const reply = { text: tidy(text), author: writer(author), date };
    const list = listOf(part, thread.kind);
    let node;
    if (thread.kind === 'modern') {
      let replies = thread.node.child('p188:replyLst');
      if (!replies) { replies = element('p188:replyLst'); thread.node.insertBefore(thread.node.firstOf(['p188:txBody', 'p188:extLst']), replies); }
      node = element('p188:reply', modernFacts(deck, reply), [modernBody(reply.text)]);
      replies.append(node);
      thread.node.set('status', null);     // an answer opens the talk again
    } else {
      node = classicNode(deck, { ...reply, x: thread.x, y: thread.y + (thread.replies.length + 1) * REPLY_STEP }, thread.node);
      const last = thread.replies.length ? thread.replies[thread.replies.length - 1].node : thread.node;
      list.root.insertAfter(last, node);
    }
    list.touch();
    return thread.kind === 'modern' ? node.get('id') : `${node.get('authorId')}:${node.get('idx')}`;
  });
}
export function rewriteComment(deck, part, id, text) {
  deck.edit('Change comment', () => {
    const { thread, item } = find(deck, part, id);
    if (thread.kind === 'modern') {
      const body = item.node.child('p188:txBody');
      if (body) body.replaceWith(modernBody(tidy(text))); else item.node.insertBefore(item.node.child('p188:extLst'), modernBody(tidy(text)));
    } else item.node.child('p:text').textContent = tidy(text);
    listOf(part, thread.kind).touch();
  });
}
export function removeComment(deck, part, id) {
  deck.edit('Delete comment', () => {
    const { thread, item } = find(deck, part, id);
    const list = listOf(part, thread.kind);
    for (const gone of item === thread && thread.kind === 'classic' ? [thread, ...thread.replies] : [item]) {
      // Whatever answered this one now answers the first of the thread.
      if (thread.kind === 'classic') for (const reply of thread.replies) if (reply.above === gone.id && gone !== thread) { const link = reply.node.descendant('p15:parentCm'); link.set('authorId', thread.node.get('authorId')); link.set('idx', thread.node.get('idx')); }
      gone.node.detach();
    }
    const replies = thread.kind === 'modern' ? thread.node.child('p188:replyLst') : null;
    if (replies && !replies.elements.length) replies.detach();
    list.touch();
    if (!list.root.elements.length) dropList(deck, part, thread.kind);
  });
}
export function resolveComment(deck, part, id, resolved = true) {
  deck.edit(resolved ? 'Resolve comment' : 'Open comment again', () => {
    const { thread } = find(deck, part, id);
    if (thread.kind !== 'modern') return;
    thread.node.set('status', resolved ? 'resolved' : null);
    listOf(part, 'modern').touch();
  });
}
export function moveComment(deck, part, id, x, y) {
  deck.edit('Move comment', () => {
    const { thread } = find(deck, part, id);
    if (thread.kind === 'modern') {
      let place = thread.node.child('p188:pos');
      if (!place) { place = element('p188:pos'); thread.node.insertBefore(thread.node.firstOf(['p188:replyLst', 'p188:txBody', 'p188:extLst']), place); }
      place.set('x', Math.round(x)).set('y', Math.round(y));
    } else {
      const [across, down] = [Math.round((x - thread.x) / UNIT), Math.round((y - thread.y) / UNIT)];
      for (const { node } of [thread, ...thread.replies]) { const place = node.child('p:pos'); if (place) place.set('x', place.number('x') + across).set('y', place.number('y') + down); }
    }
    listOf(part, thread.kind).touch();
  });
}
// Every comment on these slides. When none are left at all, the names of the
// people who wrote them go as well.
export function removeAllComments(deck, parts) {
  deck.edit('Delete comments', () => {
    for (const part of parts) for (const kind of ['classic', 'modern']) if (listOf(part, kind)) dropList(deck, part, kind);
    if (hasComments(deck)) return;
    for (const type of [REL.commentAuthors, REL.modernAuthors]) for (const relation of deck.presentationPart.relationsOf(type)) {
      const list = deck.package.part(relation.target);
      deck.presentationPart.unrelate(relation.id);
      if (list) deck.package.removePart(list);
    }
  });
}

// ---- comments travel with their slide -------------------------------------------------
function placeOfObject(part, id) {
  const object = [...part.root.descendants('p:cNvPr')].find(node => node.get('id') === String(id));
  const corner = object && object.parent && object.parent.parent && (object.parent.parent.path('p:spPr/a:xfrm/a:off') || object.parent.parent.path('p:grpSpPr/a:xfrm/a:off') || object.parent.parent.path('p:xfrm/a:off'));
  return corner ? { x: corner.number('x'), y: corner.number('y') } : { x: 0, y: 0 };
}
export function copyComments(from, part, to, copy) {
  unlinkFromSlide(copy);
  const threads = commentsOf(from, part);
  if (!threads.length) return;
  const kind = hasComments(to) ? commentKind(to) : threads[0].kind;
  for (const thread of threads) {
    const usesLinks = [thread.node, ...thread.node.descendants()].some(node => Object.keys(node.attributes).some(name => name.startsWith('r:')));
    if (kind === 'modern' && thread.kind === 'modern' && !usesLinks) {
      const node = thread.node.clone();
      const authors = authorsOf(from);
      for (const item of [node, ...node.descendants('p188:reply')]) { item.set('id', newGuid()); item.set('authorId', modernAuthor(to, authors.get(key(item.get('authorId'))) || NOBODY)); }
      if (from !== to) for (const extra of [...node.descendants('p188:extLst')]) extra.detach();
      const list = ensureList(to, copy, 'modern');
      list.root.append(node);
      list.touch();
      continue;
    }
    // Between the two kinds only the words, the people, the times and the place can go across.
    const corner = kind === 'classic' && thread.shape !== null ? placeOfObject(part, thread.shape) : { x: 0, y: 0 };
    const now = new Date();
    writeThread(to, copy, { ...thread, x: thread.x + corner.x, y: thread.y + corner.y, date: thread.date || now, replies: thread.replies.map(reply => ({ ...reply, date: reply.date || now })) }, kind);
  }
}
// Modern comments name the slide they are on by number; a copy has a new one.
export function pointComments(part, slideId) {
  const list = listOf(part, 'modern');
  const root = rootOf(list);
  if (!root) return;
  for (const node of root.descendants('pc:sldMk')) node.set('sldId', slideId).set('cId', creationOf(part) || 0);
  list.touch();
}
