// Polymath Slides: the Comments panel, and the marks on the slide that go with it.

import { h, button, menu, dialog, confirmDialog, toast, setting } from './ui.mjs';
import { drawingProperties, shapeId, shapeName } from './deck.mjs';
import { commentsOf, commentKind, isCommented, addComment, replyTo, rewriteComment, removeComment, resolveComment, moveComment, removeAllComments } from './comments.mjs';
import { clamp } from './units.mjs';

const EMU = 9525;
const FIRST_PLACE = 15875;            // where PowerPoint puts a comment that is about the whole slide …
const NEXT_PLACE = 215900;            // … and the width of its mark: how far the next one moves, so it does not hide the first
const COLOURS = ['#B8401F', '#1D5B9E', '#1F6B45', '#6F3697', '#8A5A00', '#0F665E', '#A0305A', '#4A5568'];
const colourOf = author => COLOURS[author.order % COLOURS.length];

// '5 min ago', '2:05 pm', 'Yesterday, 2:05 pm', '3 Dec', '3 Dec 2025'
export function sinceWords(date, now = new Date()) {
  if (!date) return '';
  const minutes = Math.floor((now - date) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const midnight = day => new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const days = Math.round((midnight(now) - midnight(date)) / 86400000);
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (days < 1) return time;
  if (days === 1) return `Yesterday, ${time}`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

export class CommentPane {
  constructor(app, host) {
    Object.assign(this, { app, host, title: 'Comments', chosen: null, cache: null, signature: null, name: '' });
    this.writing = new Map();          // slide → { mode: 'new' | 'reply' | 'edit', id, place }
    this.words = new Map();            // what has been typed and not posted yet
  }
  get author() { return this.name || setting('author') || ''; }
  set author(name) { this.name = name; setting('author', name); }
  get showsMarks() { return setting('comment-marks') !== false; }
  get now() { return this.writing.get(this.app.part) || null; }

  // The threads on the slide on show, read again only after a change.
  threads() {
    const { deck, part, view } = this.app;
    if (!this.cache || this.cache.deck !== deck || this.cache.part !== part || this.cache.version !== deck.version || this.cache.view !== view) this.cache = { deck, part, view, version: deck.version, list: view === 'master' || !part ? [] : commentsOf(deck, part) };
    return this.cache.list;
  }
  // Every open comment in the presentation, in the order of the slides.
  everywhere() {
    const { deck } = this.app;
    return deck.slides.flatMap(({ part }, slide) => (isCommented(part) ? commentsOf(deck, part).filter(thread => !thread.resolved).map(({ id }) => ({ slide, part, id })) : []));
  }

  // ---- the panel -------------------------------------------------------------------
  refresh() {
    const { part, view } = this.app;
    const threads = this.threads();
    const known = id => threads.some(thread => thread.id === id || thread.replies.some(reply => reply.id === id));
    if (this.chosen && !known(this.chosen)) this.chosen = null;
    if (this.now && this.now.mode !== 'new' && !known(this.now.id)) this.writing.delete(part);
    const elsewhere = threads.length ? 0 : this.everywhere().length;
    const signature = JSON.stringify([part && part.name, view, threads.map(thread => [thread.id, thread.text, thread.resolved, thread.replies.map(reply => [reply.id, reply.text])]), this.now, this.author, elsewhere]);
    if (signature === this.signature && this.host.firstChild) return;
    this.signature = signature;
    const typing = this.host.contains(document.activeElement) && document.activeElement.matches('textarea') ? document.activeElement.dataset.key : null;
    this.draw(threads, elsewhere);
    if (typing) this.focus(typing);
  }
  focus(key = null) {
    const field = [...this.host.querySelectorAll('textarea')].find(node => !key || node.dataset.key === key);
    if (!field) return;
    const name = field.closest('.composer').querySelector('input');
    const first = name && !name.value ? name : field;
    first.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
    field.closest('.composer').scrollIntoView({ block: 'nearest' });
  }
  draw(threads, elsewhere) {
    const { app } = this;
    const tools = h('div', { className: 'panel-tools' },
      button({ icon: 'comment-add', label: 'New comment', className: 'plain', shortcut: 'mod+alt+m', disabled: app.view === 'master' || !app.part, onClick: () => this.start() }), h('span', { className: 'spacer' }),
      button({ icon: 'chevron-up', title: 'Previous comment', className: 'quiet', onClick: () => this.step(-1) }), button({ icon: 'chevron-down', title: 'Next comment', className: 'quiet', onClick: () => this.step(1) }),
      button({ icon: 'more', title: 'More', className: 'quiet', onClick: event => this.more(event.currentTarget) }));
    const open = threads.filter(thread => !thread.resolved);
    const done = threads.filter(thread => thread.resolved);
    const writingNew = this.now && this.now.mode === 'new';
    const parts = [tools];
    if (writingNew) parts.push(this.composer('new'));
    if (open.length) parts.push(h('div', { className: 'threads' }, open.map(thread => this.card(thread))));
    if (!open.length && !writingNew) {
      parts.push(h('div', { className: 'panel-note' }, h('p', null, app.view === 'master' ? 'Comments belong to slides. Close the master view to see them.' : done.length ? 'Everything on this slide is resolved.' : 'No comments on this slide.'),
        elsewhere ? button({ label: elsewhere === 1 ? 'Go to the one on another slide' : `Go to the ${elsewhere} on other slides`, className: 'plain', onClick: () => this.step(1) }) : null));
    }
    if (done.length) parts.push(h('details', { className: 'panel-section resolved' }, h('summary', null, `Resolved (${done.length})`), h('div', { className: 'threads' }, done.map(thread => this.card(thread)))));
    const unfolded = this.host.querySelector('details.resolved[open]');
    this.host.replaceChildren(...parts);
    const fold = this.host.querySelector('details.resolved');
    if (fold && (unfolded || done.some(thread => thread.id === this.chosen))) fold.open = true;
  }
  card(thread) {
    const { now } = this;
    const answering = now && now.mode === 'reply' && now.id === thread.id;
    return h('article', { className: `thread${thread.id === this.chosen ? ' is-chosen' : ''}`, 'aria-label': `Comment by ${thread.author.name}`, dataset: { comment: thread.id }, onclick: () => this.choose(thread.id) },
      this.remark(thread, thread), thread.replies.map(reply => this.remark(thread, reply)),
      answering ? this.composer('reply', thread.id) : h('div', { className: 'thread-tools' },
        thread.resolved ? null : button({ icon: 'reply', label: 'Reply', className: 'quiet small', onClick: () => this.write('reply', thread.id, thread.id) }),
        thread.kind === 'modern' ? button({ icon: thread.resolved ? 'undo' : 'check', label: thread.resolved ? 'Open again' : 'Resolve', className: 'quiet small', onClick: event => { event.stopPropagation(); this.chosen = thread.resolved ? thread.id : null; resolveComment(this.app.deck, this.app.part, thread.id, !thread.resolved); } }) : null));
  }
  remark(thread, item) {
    const { now } = this;
    const { author, date } = item;
    const mine = this.author && author.name === this.author;
    const options = () => [mine ? { label: 'Change the words', icon: 'pen', onClick: () => this.write('edit', item.id, thread.id) } : null, { label: item === thread ? (thread.replies.length ? 'Delete with its replies' : 'Delete') : 'Delete reply', icon: 'trash', onClick: () => this.remove(item.id) }].filter(Boolean);
    return h('div', { className: `remark${item === thread ? '' : ' is-reply'}` },
      h('i', { className: 'face', style: { background: colourOf(author) }, 'aria-hidden': 'true' }, [...author.initials].slice(0, 2).join('')),
      h('div', { className: 'remark-body' },
        h('div', { className: 'remark-head' }, h('b', null, author.name), date ? h('time', { dateTime: date.toISOString(), title: date.toLocaleString() }, sinceWords(date)) : null, button({ icon: 'more', title: 'More', className: 'quiet small', onClick: event => menu(event.currentTarget, options(), { align: 'end', focus: event.detail === 0 }) })),
        now && now.mode === 'edit' && now.id === item.id ? this.composer('edit', item.id, item.text) : h('p', { className: 'remark-words' }, item.text)));
  }
  // The box to write in. The first time it also asks for a name, which this computer remembers.
  composer(mode, id = '', start = '') {
    const key = `${this.app.part.name}|${mode}|${id}`;
    const said = { new: ['New comment', 'Write a comment', 'Post'], reply: ['Reply', 'Write a reply', 'Reply'], edit: ['Comment', '', 'Save'] }[mode];
    const typed = this.words.has(key) ? this.words.get(key) : start;
    const name = mode !== 'edit' && !this.author ? h('input', { type: 'text', placeholder: 'Your name', 'aria-label': 'Your name', autocomplete: 'name', maxLength: 60 }) : null;
    const field = h('textarea', { rows: 3, 'aria-label': said[0], placeholder: said[1], value: typed, dataset: { key }, oninput: () => { this.words.set(key, field.value); main.disabled = !field.value.trim(); } });
    const finish = () => {
      if (!field.value.trim()) return;
      if (name) { if (!name.value.trim()) { name.focus(); name.classList.add('is-missing'); return; } this.author = name.value.trim(); }
      this.words.delete(key);
      this.post(mode, id, field.value);
    };
    const cancel = () => { this.words.delete(key); this.writing.delete(this.app.part); this.refresh(); };
    const main = button({ label: said[2], className: 'primary', disabled: !typed.trim(), onClick: finish });
    const about = mode === 'new' && this.now.place.name ? h('p', { className: 'hint' }, `About: ${this.now.place.name}`) : null;
    return h('div', { className: 'composer', onclick: event => event.stopPropagation(), onkeydown: event => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === 'Escape') { event.preventDefault(); cancel(); }
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); finish(); }
    } }, name, field, about, h('div', { className: 'composer-tools' }, button({ label: 'Cancel', className: 'quiet', onClick: cancel }), main));
  }
  more(anchor) {
    const { app } = this;
    const everywhere = this.everywhere().length + app.deck.slides.reduce((sum, { part }) => sum + (isCommented(part) ? 1 : 0), 0);
    menu(anchor, [
      { label: 'Show marks on the slide', checked: this.showsMarks, onClick: () => { setting('comment-marks', !this.showsMarks); app.editor.drawOverlay(); } },
      { label: this.author ? `Change my name (${this.author})…` : 'Set my name…', icon: 'pen', onClick: () => this.askName() }, '-',
      { label: 'Delete all on this slide', icon: 'trash', disabled: !this.threads().length, onClick: () => removeAllComments(app.deck, [app.part]) },
      { label: 'Delete all in the presentation', icon: 'trash', disabled: !everywhere, onClick: async () => { if (await confirmDialog('Delete every comment?', 'All comments and replies on all slides go, and so do the names of the people who wrote them. Undo brings them back.', { yes: 'Delete all', danger: true })) removeAllComments(app.deck, app.deck.slides.map(slide => slide.part)); } },
    ], { align: 'end' });
  }
  async askName() {
    const field = h('input', { type: 'text', value: this.author, 'aria-label': 'Your name', autocomplete: 'name', maxLength: 60 });
    const name = await dialog({ title: 'Your name on comments', content: [field, h('p', { className: 'hint' }, 'This computer remembers it. Comments already posted keep the name they have.')], actions: [{ label: 'Cancel', value: null }, { label: 'Save', primary: true, onClick: () => field.value.trim() || false }] }).done;
    if (name) { this.author = name; this.refresh(); }
  }

  // ---- doing things ------------------------------------------------------------------
  // Starts a comment about the chosen object, about a point of the slide, or about the whole slide.
  start(point = null) {
    const { app } = this;
    const { editor, deck } = app;
    if (app.view === 'master' || !app.part) return;
    if (app.view === 'sorter') app.setView('normal');
    if (editor.text.active) editor.text.end();
    const place = { shape: null, name: '', x: 0, y: 0 };
    const shape = point ? null : editor.single;
    if (shape) {
      Object.assign(place, { shape: shapeId(shape), name: shapeName(shape) || 'the object you chose' });
      if (commentKind(deck) === 'classic') { const corner = this.cornerOf(place.shape); Object.assign(place, { shape: null, x: Math.max(0, corner.x * EMU - NEXT_PLACE), y: Math.max(0, corner.y * EMU - NEXT_PLACE) }); }
    } else if (point) Object.assign(place, { x: point.x * EMU, y: point.y * EMU });
    if (!shape && !point) { place.x = FIRST_PLACE; place.y = FIRST_PLACE; }
    const taken = this.threads().filter(thread => thread.shape === place.shape);
    while (taken.some(thread => Math.abs(thread.x - place.x) < NEXT_PLACE / 2 && Math.abs(thread.y - place.y) < NEXT_PLACE / 2)) { place.x += NEXT_PLACE; place.y += NEXT_PLACE; }
    this.writing.set(app.part, { mode: 'new', place });
    this.open();
    this.focus();
  }
  write(mode, id, thread) { this.chosen = thread; this.writing.set(this.app.part, { mode, id }); this.refresh(); this.focus(); }
  post(mode, id, text) {
    const { deck, part } = this.app;
    const { place } = this.now;
    this.writing.delete(part);
    const author = { name: this.author };
    if (mode === 'new') this.chosen = addComment(deck, part, { text, author, ...place });
    else if (mode === 'reply') replyTo(deck, part, id, { text, author }); else rewriteComment(deck, part, id, text);
    this.refresh();
    this.choose(this.chosen);
    const card = this.host.querySelector('.thread.is-chosen');
    if (card) card.scrollIntoView({ block: 'nearest' });
  }
  remove(id) { const { deck, part } = this.app; removeComment(deck, part, id); toast('Comment deleted', { action: { label: 'Undo', onClick: () => deck.undo() } }); }
  open() { if (this.app.panel === 'comments') this.refresh(); else this.app.showPanel('comments'); }
  choose(id) {
    this.chosen = id;
    for (const node of this.host.querySelectorAll('.thread')) node.classList.toggle('is-chosen', node.dataset.comment === id);
    this.app.editor.drawOverlay();
  }
  show(id) {
    this.open();
    this.choose(id);
    const card = this.host.querySelector('.thread.is-chosen');
    if (!card) return;
    const fold = card.closest('details');
    if (fold) fold.open = true;
    card.scrollIntoView({ block: 'nearest' });
  }
  step(by) {
    const { app } = this;
    const all = this.everywhere();
    if (!all.length) { toast('There are no open comments in this presentation.'); return; }
    const here = app.slideIndex;
    const at = all.findIndex(item => item.part === app.part && item.id === this.chosen);
    let next = at + by;
    if (at < 0) next = by > 0 ? all.findIndex(item => item.slide >= here) : all.findLastIndex(item => item.slide < here);
    const target = all[at < 0 && next < 0 ? (by > 0 ? 0 : all.length - 1) : (next + all.length) % all.length];
    if (target.part !== app.part) app.chooseSlides([target.part], target.part);
    this.show(target.id);
  }

  // ---- the marks on the slide ------------------------------------------------------------
  cornerOf(id) {
    const { view } = this.app.editor;
    for (const [shape, frame] of view ? view.frames : []) { const own = drawingProperties(shape); if (own && own.get('id') === String(id)) return frame.matrix.transformPoint({ x: 0, y: 0 }); }
    return { x: 0, y: 0 };
  }
  marks() {
    const { app } = this;
    const { editor, deck } = app;
    if (!editor.view || !app.part || app.view === 'master' || !this.showsMarks) return [];
    const [width, height] = [deck.slideSize.width / EMU, deck.slideSize.height / EMU];
    return this.threads().filter(thread => !thread.resolved || thread.id === this.chosen).map(thread => {
      const corner = thread.shape === null ? { x: 0, y: 0 } : this.cornerOf(thread.shape);
      const place = { x: clamp(corner.x + thread.x / EMU, 0, width), y: clamp(corner.y + thread.y / EMU, 0, height) };
      const words = `${thread.author.name}: ${thread.text}`;
      const node = h('button', { type: 'button', className: `comment-mark${thread.shape === null ? '' : ' is-tied'}${thread.id === this.chosen && app.panel === 'comments' ? ' is-chosen' : ''}`, tabIndex: -1, title: words.length > 160 ? `${words.slice(0, 159)}…` : words, 'aria-label': `Comment by ${words}`, dataset: { action: 'comment' }, style: { left: `${place.x * editor.zoom}px`, top: `${place.y * editor.zoom}px`, background: colourOf(thread.author) } }, [...thread.author.initials].slice(0, 2).join(''));
      node.addEventListener('pointerdown', event => this.press(event, node, thread, place));
      return node;
    });
  }
  // A click opens the comment, a drag moves its mark.
  press(event, node, thread, place) {
    if (event.button !== 0) return;
    event.preventDefault();
    const { editor, deck, part } = this.app;
    const start = { x: event.clientX, y: event.clientY };
    const by = now => ({ x: now.clientX - start.x, y: now.clientY - start.y });
    let moved = false;
    node.setPointerCapture(event.pointerId);
    node.onpointermove = now => {
      const { x, y } = by(now);
      if (!moved && Math.hypot(x, y) < 5) return;
      moved = true;
      Object.assign(node.style, { left: `${place.x * editor.zoom + x}px`, top: `${place.y * editor.zoom + y}px` });
    };
    node.onpointercancel = () => { node.onpointermove = null; node.onpointerup = null; editor.drawOverlay(); };
    node.onpointerup = now => {
      node.onpointermove = null;
      node.onpointerup = null;
      const { x, y } = by(now);
      if (!moved) { this.show(thread.id); return; }
      moveComment(deck, part, thread.id, thread.x + x / editor.zoom * EMU, thread.y + y / editor.zoom * EMU);
    };
  }
}
