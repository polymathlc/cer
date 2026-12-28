// Polymath Slides: typing into a shape or a table cell.
//
// The words are edited in place, in the same elements that draw them. Every
// keystroke is applied to the file first and the page is then brought into line,
// so what is on screen is always what will be saved. Input methods (Chinese,
// Japanese, accents, dictation) are left alone until they finish, and then the
// result is read back.

import { element, serializeXml, fragment } from './xml.mjs';
import { ORDER, AUTOFIT_GROUP } from './schema.mjs';
import {
  paragraphsOf, runsOf, paragraphLength, paragraphCharacters, paragraphText, clampPosition, orderedRange, samePosition, startOfBody, endOfBody, insertText, insertBreak, insertRun, splitParagraph, splitParagraphAligned, leadingIndent, onlyIndent,
  deleteRange, formatRuns, formatParagraphs, runPropertiesAt, wordRange, setBullet, copyRange, insertParagraphs, replaceRange, mergeRuns, LINE_BREAK, OBJECT,
} from './text.mjs';
import { finishLayout } from './render.mjs';
import { placeholderOf, family } from './deck.mjs';
import { readTransform, transformNode } from './styles.mjs';
import { writeTransform, refitGroups } from './commands.mjs';
import { syncTableFrame } from './table.mjs';
import { linkNode, safeAddress } from './links.mjs';
import { rotatePoint } from './units.mjs';

// Makes one piece of page look like another while keeping the elements that did
// not change, so that the caret and the input method stay where they are.
export function morph(old, fresh) {
  for (const name of old.getAttributeNames()) if (!fresh.hasAttribute(name) && name !== 'contenteditable' && name !== 'spellcheck') old.removeAttribute(name);
  for (const name of fresh.getAttributeNames()) if (old.getAttribute(name) !== fresh.getAttribute(name)) old.setAttribute(name, fresh.getAttribute(name));
  const wanted = [...fresh.childNodes];
  wanted.forEach((node, index) => {
    const mine = old.childNodes[index];
    if (!mine) { old.appendChild(node); return; }
    if (mine.nodeType !== node.nodeType || mine.nodeName !== node.nodeName || (node.nodeType === 1 && mine.className !== node.className && mine.namespaceURI === 'http://www.w3.org/2000/svg')) { old.replaceChild(node, mine); return; }
    if (node.nodeType === 3) { if (mine.data !== node.data) mine.data = node.data; } else if (node.nodeType === 1) { if (node.namespaceURI === 'http://www.w3.org/2000/svg' || node.namespaceURI === 'http://www.w3.org/1998/Math/MathML') { if (mine.outerHTML !== node.outerHTML) old.replaceChild(node, mine); } else morph(mine, node); }
  });
  while (old.childNodes.length > wanted.length) old.removeChild(old.lastChild);
}

const HIGHLIGHT = 'slides-selection';
const HTML_BLOCKS = new Set(['P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TR', 'BLOCKQUOTE', 'PRE', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'DT', 'DD']);
export const TEXT_MIME = 'application/x-polymath-slides-text';

export class TextEditor {
  constructor(editor) {
    this.editor = editor;
    this.shape = null;
    this.cell = null;
    this.host = null;
    this.saved = null;
    this.pending = null;
    this.composing = null;
    this.handlers = [
      ['beforeinput', event => this.beforeInput(event)], ['input', () => { if (!this.composing && !this.busy) this.syncFromPage(); }],
      ['compositionstart', () => this.compositionStart()], ['compositionend', event => this.compositionEnd(event)],
      ['copy', event => this.copy(event)], ['cut', event => { this.copy(event); if (!this.collapsed) this.remove('Cut'); }], ['paste', event => this.paste(event)],
      ['dragstart', event => event.preventDefault()], ['drop', event => event.preventDefault()],
      ['focus', () => this.showHighlight(false)], ['blur', () => this.showHighlight(true)],
    ];
    document.addEventListener('selectionchange', () => this.noteSelection());
  }
  get active() { return Boolean(this.shape); }
  get deck() { return this.editor.deck; }
  get part() { return this.editor.part; }
  get body() {
    if (!this.shape) return null;
    if (!this.cell) return this.shape.child('p:txBody');
    const row = this.shape.path('a:graphic/a:graphicData/a:tbl').all('a:tr')[this.cell.row];
    const node = row ? row.all('a:tc')[this.cell.column] : null;
    return node ? node.child('a:txBody') : null;
  }

  // ---- starting and stopping ---------------------------------------------------
  // where: 'end' | 'start' | 'all' | 'keep' (the browser is about to place the caret) | { p, o }
  begin(shape, { cell = null, where = 'end' } = {}) {
    if (this.shape === shape && this.sameCell(cell)) { if (where !== 'keep') this.placeCaret(where); return true; }
    this.end();
    if (!cell && !shape.child('p:txBody')) {
      if (shape.name !== 'p:sp') return false;
      shape.place(fragment('<p:txBody><a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:endParaRPr lang="en-GB"/></a:p></p:txBody>'), ORDER.shape);
    }
    this.shape = shape;
    this.cell = cell;
    this.editor.view.editingShape = shape;
    if (where !== 'keep' || !this.pageBody() || this.pageBody().classList.contains('is-prompt')) this.redraw();
    this.attach();
    this.changedAtAll = false;
    if (where !== 'keep') { this.host.focus({ preventScroll: true }); this.placeCaret(where); }
    this.editor.notifySelection();
    return true;
  }
  sameCell(cell) { return (!cell && !this.cell) || Boolean(cell && this.cell && cell.row === this.cell.row && cell.column === this.cell.column); }
  attach() {
    const host = this.pageBody();
    if (!host) return;
    if (this.host && this.host !== host) this.detach();
    if (this.host === host) return;
    this.host = host;
    host.contentEditable = 'true';
    host.spellcheck = this.editor.spelling !== false;
    host.setAttribute('role', 'textbox');
    host.setAttribute('aria-multiline', 'true');
    host.setAttribute('aria-label', 'Text');
    this.editor.view.elementOf(this.shape).classList.add('is-editing');
    for (const [name, handler] of this.handlers) host.addEventListener(name, handler);
  }
  detach() {
    if (!this.host) return;
    for (const [name, handler] of this.handlers) this.host.removeEventListener(name, handler);
    this.host.removeAttribute('contenteditable');
    this.host.removeAttribute('role');
    this.host = null;
  }
  end() {
    if (!this.shape) return;
    const { shape } = this;
    const element_ = this.editor.view ? this.editor.view.elementOf(shape) : null;
    if (element_) element_.classList.remove('is-editing');
    this.showHighlight(false);
    this.detach();
    this.shape = null;
    this.cell = null;
    this.saved = null;
    this.pending = null;
    if (this.editor.view) this.editor.view.editingShape = null;
    this.deck.breakMerge();
    const selection = document.getSelection();
    if (selection) selection.removeAllRanges();
    this.editor.afterTextEditing(shape);
  }
  pageBody() {
    const holder = this.editor.view ? this.editor.view.elementOf(this.shape) : null;
    if (!holder) return null;
    if (!this.cell) return holder.querySelector(':scope > .text-frame > .text-body');
    const cell = holder.querySelector(`td[data-row="${this.cell.row}"][data-column="${this.cell.column}"]`);
    return cell ? cell.querySelector('.text-body') : null;
  }
  // The page was drawn again from scratch (undo, a change elsewhere): carry on in the new elements.
  reattach(shape) {
    const range = this.saved;
    this.detach();
    this.shape = shape;
    this.editor.view.editingShape = shape;
    if (!this.body) { this.shape = null; this.cell = null; return; }
    this.redraw();
    this.attach();
    if (!this.host) return;
    this.host.focus({ preventScroll: true });
    if (range) this.setRange(clampPosition(this.body, range.anchor), clampPosition(this.body, range.focus));
  }

  // ---- positions -----------------------------------------------------------------
  toModel(node, offset) {
    const { host, body } = this;
    if (!host || !body || !host.contains(node)) return null;
    if (node === host) { const paragraphs = paragraphsOf(body); return offset < host.children.length ? { p: offset, o: 0 } : { p: Math.max(0, paragraphs.length - 1), o: paragraphs.length ? paragraphLength(paragraphs[paragraphs.length - 1]) : 0 }; }
    const base = node.nodeType === 1 ? node : node.parentElement;
    const block = base.closest('.para');
    if (!block) return null;
    const p = [...host.children].indexOf(block);
    const paragraph = paragraphsOf(body)[p];
    if (!paragraph) return null;
    const runs = runsOf(paragraph);
    const length = paragraphLength(paragraph);
    if (node === block) {
      const child = block.children[offset];
      if (!child || child.dataset.r === undefined) return { p, o: length };
      return { p, o: runs[child.dataset.r] ? runs[child.dataset.r].start : length };
    }
    const holder = base.closest('.run');
    if (!holder || holder.dataset.r === undefined) return { p, o: length };
    const run = runs[holder.dataset.r];
    if (!run) return { p, o: length };
    const range = document.createRange();
    range.setStart(holder, 0);
    range.setEnd(node, offset);
    const before = range.toString().length;
    if (run.kind === 'text') return { p, o: run.start + Math.min(before, run.length) };
    if (run.kind === 'break') return { p, o: run.start + (node === holder && offset > 0 ? 1 : 0) };
    return { p, o: run.start + (before * 2 > holder.textContent.length ? 1 : 0) };
  }
  toPage(position) {
    const { host, body } = this;
    const block = host.children[position.p];
    if (!block) return { node: host, offset: 0 };
    const paragraph = paragraphsOf(body)[position.p];
    const runs = paragraph ? runsOf(paragraph) : [];
    const spanOf = index => block.querySelector(`:scope > .run[data-r="${index}"]`);
    for (let index = 0; index < runs.length; index += 1) {
      const run = runs[index];
      const end = run.start + run.length;
      if (position.o > end) continue;
      const span = spanOf(index);
      if (!span) continue;
      if (run.kind === 'text') {
        if (position.o === end && runs[index + 1] && runs[index + 1].kind === 'text' && run.length === 0) continue;
        let left = position.o - run.start;
        const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
        let text = walker.nextNode();
        while (text) { if (left <= text.length) return { node: text, offset: left }; left -= text.length; text = walker.nextNode(); }
        return { node: span, offset: span.childNodes.length };
      }
      if (position.o === run.start) return run.kind === 'break' ? { node: span, offset: 0 } : { node: block, offset: [...block.childNodes].indexOf(span) };
      const next = runs[index + 1];
      if (next && next.kind === 'text') continue;
      if (next && next.kind === 'break') { const following = spanOf(index + 1); if (following) return { node: following, offset: 0 }; }
      const filler = block.querySelector(':scope > .filler');
      if (filler) return { node: filler, offset: 0 };
      return { node: block, offset: [...block.childNodes].indexOf(span) + 1 };
    }
    const filler = block.querySelector(':scope > .filler');
    return filler ? { node: filler, offset: 0 } : { node: block, offset: block.childNodes.length };
  }
  noteSelection() {
    if (!this.host || this.busy) return;
    const selection = document.getSelection();
    if (!selection || !selection.anchorNode || !this.host.contains(selection.anchorNode)) return;
    const anchor = this.toModel(selection.anchorNode, selection.anchorOffset);
    const focus = this.toModel(selection.focusNode, selection.focusOffset);
    if (!anchor || !focus) return;
    const moved = !this.saved || !samePosition(this.saved.anchor, anchor) || !samePosition(this.saved.focus, focus);
    this.saved = { anchor, focus };
    if (moved && !this.composing) { if (!this.typing) { this.pending = null; this.deck.breakMerge(); } this.editor.notifySelection(); }
  }
  // Reads the page first: the browser reports a moved caret a moment late.
  get range() {
    if (this.forced) return this.forced;
    if (!this.busy && !this.composing && this.host && document.activeElement === this.host) this.noteSelection();
    return this.saved || { anchor: startOfBody(), focus: startOfBody() };
  }
  get ordered() { return orderedRange(this.range.anchor, this.range.focus); }
  get collapsed() { return samePosition(this.range.anchor, this.range.focus); }
  setRange(anchor, focus = anchor) {
    this.forced = null;
    this.saved = { anchor, focus };
    if (!this.host) return;
    const from = this.toPage(anchor);
    const to = this.toPage(focus);
    const selection = document.getSelection();
    try { selection.setBaseAndExtent(from.node, from.offset, to.node, to.offset); } catch (error) { /* the element has just gone */ }
  }
  placeCaret(where) {
    const { body } = this;
    if (!body) return;
    if (where === 'all') this.setRange(startOfBody(), endOfBody(body));
    else if (where === 'start') this.setRange(startOfBody());
    else if (where === 'end') this.setRange(endOfBody(body));
    else if (where && where.p !== undefined) this.setRange(clampPosition(body, where), clampPosition(body, where.to || where));
  }
  selectAll() { this.placeCaret('all'); }
  // Keeps the selection visible while a toolbar control has the keyboard.
  showHighlight(on) {
    if (!globalThis.CSS || !CSS.highlights) return;
    CSS.highlights.delete(HIGHLIGHT);
    if (!on || !this.host || this.collapsed) return;
    const { from, to } = this.ordered;
    const start = this.toPage(from);
    const end = this.toPage(to);
    try { const range = document.createRange(); range.setStart(start.node, start.offset); range.setEnd(end.node, end.offset); CSS.highlights.set(HIGHLIGHT, new Highlight(range)); } catch (error) { /* nothing to show */ }
  }
  focus() { if (this.host && document.activeElement !== this.host) { this.host.focus({ preventScroll: true }); this.setRange(this.range.anchor, this.range.focus); } }

  // ---- changing --------------------------------------------------------------------
  // action(body) changes the text and returns the new caret or { anchor, focus }.
  apply(label, action, { merge = null } = {}) {
    if (!this.body) return;
    let next = null;
    this.busy = true;
    try {
      this.editor.quietly(() => this.deck.edit(label, () => {
        next = action(this.body);
        this.part.touch();
        this.redraw();
        this.fit();
      }, { merge }));
      const range = !next ? this.range : next.anchor ? next : { anchor: next, focus: next };
      this.setRange(clampPosition(this.body, range.anchor), clampPosition(this.body, range.focus));
    } finally { this.busy = false; }
    this.editor.afterTextChange();
  }
  redraw() {
    const { view, renderer } = this.editor;
    const old = view.elementOf(this.shape);
    if (!old) return;
    const { parent } = view.frameOf(this.shape);
    const fresh = renderer.renderShape(this.shape, view.context, view, parent, null);
    const frame = view.frameOf(this.shape);
    if (!fresh) return;
    if (old.classList.contains('is-editing')) fresh.classList.add('is-editing');
    morph(old, fresh);
    view.register(this.shape, old, frame);
    finishLayout(old);
    if (this.host && !old.contains(this.host)) { this.detach(); this.attach(); }
  }

  // Keeps the box and its words the right size for each other.
  fit() { fitText(this.editor, this.shape, this.cell, () => this.redraw()); }

  typed(text) {
    const { from, to } = this.ordered;
    const { pending } = this;
    this.typing = true;
    this.apply('Typing', body => {
      let at = from;
      if (!samePosition(from, to)) {
        const kept = pending || (runPropertiesAt(body, { p: from.p, o: from.o + 1 }) || null);
        const properties = kept ? kept.clone() : null;
        at = deleteRange(body, from, to);
        return insertText(body, at, text, properties);
      }
      return insertText(body, at, text, pending);
    }, { merge: 'typing' });
    this.pending = null;
    this.typing = false;
    if (text.length <= 2) this.autocorrect(text);
  }
  remove(label = 'Delete') { const { from, to } = this.ordered; this.apply(label, body => deleteRange(body, from, to), { merge: label === 'Delete' ? 'deleting' : null }); }

  beforeInput(event) {
    if (this.composing || event.isComposing || event.inputType === 'insertCompositionText') return;
    event.preventDefault();
    try { this.takeInput(event); } finally { this.forced = null; }
  }
  takeInput(event) {
    const { inputType } = event;
    const [target] = event.getTargetRanges ? event.getTargetRanges() : [];
    if (target) {
      const anchor = this.toModel(target.startContainer, target.startOffset);
      const focus = this.toModel(target.endContainer, target.endOffset);
      const natural = /^delete/.test(inputType) || inputType === 'insertReplacementText' || inputType === 'insertText';
      // What the browser means to replace, unless the selection itself is going.
      if (anchor && focus && natural && !(/^delete/.test(inputType) && !this.collapsed)) this.forced = { anchor, focus };
    }
    const text = event.data !== null && event.data !== undefined ? event.data : event.dataTransfer ? event.dataTransfer.getData('text/plain') : '';
    switch (inputType) {
      case 'insertText': case 'insertReplacementText': case 'insertFromYank': case 'insertTranspose': if (text) this.typed(text); break;
      case 'insertParagraph': this.newParagraph(); break;
      case 'insertLineBreak': this.apply('Typing', body => insertBreak(body, samePosition(this.ordered.from, this.ordered.to) ? this.ordered.from : deleteRange(body, this.ordered.from, this.ordered.to)), { merge: 'typing' }); break;
      case 'insertFromDrop': if (text) this.typed(text); break;
      case 'formatBold': this.editor.toggleText('bold'); break;
      case 'formatItalic': this.editor.toggleText('italic'); break;
      case 'formatUnderline': this.editor.toggleText('underline'); break;
      case 'historyUndo': this.deck.undo(); break;
      case 'historyRedo': this.deck.redo(); break;
      default:
        if (/^delete/.test(inputType)) this.deleting(inputType);
    }
  }
  deleting(inputType) {
    const { from, to } = this.ordered;
    if (!samePosition(from, to)) { this.remove(); return; }
    // Nothing before the caret: take away the bullet, then the indent.
    if (/Backward/.test(inputType)) this.removeBullet(from);
  }
  removeBullet(at) {
    const style = this.editor.textStylesFor(this.shape, this.cell).paragraph(paragraphsOf(this.body)[at.p]);
    if (style.bullet.kind !== 'none') this.apply('Remove bullet', body => { formatParagraphs(body, at, at, properties => { setBullet(properties, null); properties.set('marL', style.marginLeft + Math.min(0, style.indent)); properties.set('indent', 0); }); return at; });
    else if (style.level > 0) this.changeLevel(-1);
  }
  newParagraph() {
    const { from, to } = this.ordered;
    const paragraph = paragraphsOf(this.body)[from.p];
    const style = this.editor.textStylesFor(this.shape, this.cell).paragraph(paragraph);
    // Return on an empty list item steps out of the list.
    if (samePosition(from, to) && paragraph && !paragraphLength(paragraph) && style.bullet.kind !== 'none' && paragraphsOf(this.body).length > 1) { if (style.level > 0) this.changeLevel(-1); else this.removeBullet(from); return; }
    // Lining up with the line above (Correct as I type): the new line starts as far in as
    // this one. Return on a line that holds only that indent takes it away instead, the way
    // Return on an empty bullet steps out of the list, so the next words start at the edge.
    const aligning = this.editor.corrects !== false;
    if (aligning && samePosition(from, to) && onlyIndent(paragraph) && from.o === paragraphLength(paragraph) && from.p > 0) {
      this.apply('Typing', body => deleteRange(body, { p: from.p, o: 0 }, from), { merge: 'typing' });
      return;
    }
    this.apply('Typing', body => { const at = samePosition(from, to) ? from : deleteRange(body, from, to); return aligning ? splitParagraphAligned(body, at) : splitParagraph(body, at); }, { merge: 'typing' });
    const carried = aligning ? leadingIndent(paragraphsOf(this.body)[this.range.focus.p]).length : 0;
    this.linkBefore(1, this.range.focus.o === carried ? carried : 0);
  }

  // Bullets, dashes, quotes and links as they are typed.
  autocorrect(text) {
    if (this.editor.corrects === false || !this.collapsed) return;
    const at = this.range.focus;
    const paragraph = paragraphsOf(this.body)[at.p];
    if (!paragraph) return;
    const before = paragraphCharacters(paragraph).slice(0, at.o);
    const swap = (count, replacement) => this.apply('Autocorrect', body => replaceRange(body, { p: at.p, o: at.o - count }, at, replacement));
    const last = text[text.length - 1];
    if (last === '"' || last === "'") { const previous = before[before.length - 2]; const opens = !previous || /[\s([{\u2014\u2013\v]/.test(previous); swap(1, last === '"' ? (opens ? '\u201c' : '\u201d') : opens ? '\u2018' : '\u2019'); return; }
    if (last === ' ') {
      const isTitle = placeholderOf(this.shape) && family(placeholderOf(this.shape)) === 'title';
      const list = isTitle ? null : /^([-*\u2022]|\d{1,2}[.)]|[aAiI][.)]) $/.exec(before);
      if (list) {
        const mark = list[1];
        const bullet = /^[-*\u2022]$/.test(mark) ? { character: mark === '-' ? '-' : '\u2022', font: 'Arial' } : { scheme: `${/^\d/.test(mark) ? 'arabic' : /^[aA]/.test(mark) ? (mark[0] === 'a' ? 'alphaLc' : 'alphaUc') : mark[0] === 'i' ? 'romanLc' : 'romanUc'}${mark.endsWith(')') ? 'ParenR' : 'Period'}`, start: /^\d/.test(mark) ? Number.parseInt(mark, 10) : 1, font: '+mj-lt' };
        this.apply('Autocorrect', body => { const start = deleteRange(body, { p: at.p, o: 0 }, at); this.listParagraphs(body, start, start, bullet); return start; });
        return;
      }
      const dash = /(\S) (-{1,2}) $/.exec(before);
      if (dash) { swap(dash[2].length + 1, '\u2013 '); return; }
      this.linkBefore(1);
      return;
    }
    for (const [typed, better] of [['(c)', '\u00a9'], ['(r)', '\u00ae'], ['(tm)', '\u2122'], ['...', '\u2026'], ['->', '\u2192'], ['<-', '\u2190'], ['=>', '\u21d2'], ['<=', '\u2264'], ['>=', '\u2265'], ['!=', '\u2260'], ['+-', '\u00b1']]) if (before.toLowerCase().endsWith(typed)) { swap(typed.length, better); return; }
    const dashes = /[^\s-]--([^\s-])$/.exec(before);
    if (dashes) swap(3, `\u2014${dashes[1]}`);
  }
  // indent: how many spaces or tabs Return carried onto the new line, so the caret after
  // them still counts as the start of the line.
  linkBefore(skip, indent = 0) {
    if (this.editor.corrects === false) return;
    const at = this.range.focus;
    const p = skip && at.o === indent && at.p > 0 ? at.p - 1 : at.p;
    const paragraph = paragraphsOf(this.body)[p];
    const characters = paragraphCharacters(paragraph).slice(0, p === at.p ? at.o : undefined);
    const match = /(?:^|\s)((?:https?:\/\/|www\.)[^\s]+?)([.,;:!?)]*)\s?$/.exec(characters);
    if (!match) return;
    const address = safeAddress(match[1]);
    if (!address) return;
    const start = characters.lastIndexOf(match[1]);
    const known = runsOf(paragraph).find(run => run.start <= start && run.start + run.length > start);
    if (known && known.node.path('a:rPr/a:hlinkClick')) return;
    this.apply('Link', body => { formatRuns(body, { p, o: start }, { p, o: start + match[1].length }, properties => { properties.remove('a:hlinkClick'); properties.place(linkNode(this.part, { kind: 'web', address }), ORDER.run); }); return at; });
  }

  // ---- input methods -------------------------------------------------------------------
  compositionStart() { const { from, to } = this.ordered; this.composing = { from, to, pending: this.pending }; }
  compositionEnd(event) {
    const { from, to, pending } = this.composing || { from: this.ordered.from, to: this.ordered.to, pending: null };
    this.composing = null;
    const text = event.data || '';
    this.typing = true;
    this.apply('Typing', body => { const at = samePosition(from, to) ? from : deleteRange(body, from, to); return text ? insertText(body, at, text, pending) : at; }, { merge: 'typing' });
    this.typing = false;
    this.pending = null;
  }
  // Something changed the page without asking (dictation, a writing helper).
  syncFromPage() {
    const { host, body } = this;
    if (!host || !body) return;
    const paragraphs = paragraphsOf(body);
    const read = block => [...block.childNodes].map(node => { if (node.nodeType === 3) return node.data; if (node.dataset && node.dataset.kind === 'break') return LINE_BREAK; if (node.dataset && (node.dataset.kind === 'object' || node.dataset.kind === 'field')) return OBJECT; return node.classList && node.classList.contains('filler') && !node.textContent ? '' : node.textContent; }).join('');
    const blocks = [...host.children];
    if (blocks.length !== paragraphs.length) { this.reattach(this.shape); return; }
    const changes = [];
    blocks.forEach((block, p) => {
      const now = read(block);
      const was = paragraphCharacters(paragraphs[p]);
      if (now === was) return;
      let start = 0;
      while (start < was.length && start < now.length && was[start] === now[start]) start += 1;
      let end = 0;
      while (end < was.length - start && end < now.length - start && was[was.length - 1 - end] === now[now.length - 1 - end]) end += 1;
      changes.push({ p, from: start, to: was.length - end, text: now.slice(start, now.length - end) });
    });
    if (changes.length) this.apply('Typing', () => { let caret = null; for (const change of changes) caret = replaceRange(this.body, { p: change.p, o: change.from }, { p: change.p, o: change.to }, change.text); return caret; }, { merge: 'typing' });
  }

  // ---- formatting ----------------------------------------------------------------------
  // change(rPr) on the selected words, the word at the caret, or what is typed next.
  format(label, change) {
    let { from, to } = this.ordered;
    if (samePosition(from, to)) {
      const word = wordRange(this.body, from);
      if (word.from.o < from.o && word.to.o > from.o) ({ from, to } = word);
      else {
        const base = this.pending || runPropertiesAt(this.body, from);
        this.pending = base ? base.clone() : element('a:rPr', { lang: 'en-GB' });
        this.pending.name = 'a:rPr';
        change(this.pending);
        const empty = !paragraphLength(paragraphsOf(this.body)[from.p]);
        if (empty) { const { pending } = this; this.apply(label, body => { formatRuns(body, from, from, change); return from; }); this.pending = pending; }
        this.focus();
        this.editor.notifySelection();
        return;
      }
    }
    const keep = this.range;
    this.apply(label, body => { formatRuns(body, from, to, change); return keep; });
    this.focus();
  }
  formatParagraphs(label, change) { const { from, to } = this.ordered; const keep = this.range; this.apply(label, body => { formatParagraphs(body, from, to, change); return keep; }); this.focus(); }
  listParagraphs(body, from, to, bullet) {
    const styles = this.editor.textStylesFor(this.shape, this.cell);
    formatParagraphs(body, from, to, (properties, paragraph) => applyBullet(properties, bullet, styles.paragraph(paragraph)));
  }
  changeLevel(step) {
    this.formatParagraphs(step > 0 ? 'Indent more' : 'Indent less', properties => { const level = Math.min(8, Math.max(0, properties.number('lvl', 0) + step)); properties.set('lvl', level || null); for (const name of ['marL', 'indent']) properties.set(name, null); });
  }

  key(event) {
    if (this.composing || event.isComposing) return false;
    const { key } = event;
    if (key === 'Tab') {
      event.preventDefault();
      if (this.cell) { this.editor.nextCell(event.shiftKey ? -1 : 1); return true; }
      const { from, to } = this.ordered;
      const paragraph = paragraphsOf(this.body)[from.p];
      const listed = this.editor.textStylesFor(this.shape, this.cell).paragraph(paragraph).bullet.kind !== 'none' || Boolean(placeholderOf(this.shape) && family(placeholderOf(this.shape)) === 'body');
      if (event.shiftKey) this.changeLevel(-1);
      else if (from.p !== to.p || (from.o === 0 && listed)) this.changeLevel(1);
      else this.typed('\t');
      return true;
    }
    if (key === 'Escape') { event.preventDefault(); this.end(); return true; }
    // Leaving a cell with the arrow keys.
    if (this.cell && ['ArrowUp', 'ArrowDown'].includes(key) && !event.shiftKey && !event.metaKey && !event.altKey && this.collapsed && this.onEdgeLine(key === 'ArrowUp' ? 'top' : 'bottom')) { event.preventDefault(); this.editor.moveCell(key === 'ArrowUp' ? -1 : 1); return true; }
    return false;
  }
  onEdgeLine(edge) {
    const selection = document.getSelection();
    if (!selection.rangeCount) return false;
    const caret = selection.getRangeAt(0).getClientRects()[0];
    const box = this.host.getBoundingClientRect();
    if (!caret) return true;
    return edge === 'top' ? caret.top - box.top < caret.height * 0.8 : box.bottom - caret.bottom < caret.height * 0.8;
  }

  // ---- clipboard ------------------------------------------------------------------------
  copy(event) {
    if (this.collapsed) return;
    event.preventDefault();
    const { from, to } = this.ordered;
    const paragraphs = copyRange(this.body, from, to);
    const plain = paragraphs.map(paragraphText).join('\n');
    event.clipboardData.setData('text/plain', plain);
    event.clipboardData.setData('text/html', `<meta charset="utf-8">${paragraphsToHtml(paragraphs)}`);
    event.clipboardData.setData(TEXT_MIME, JSON.stringify(paragraphs.map(node => { const copy = node.clone(); for (const link of [...copy.descendants('a:hlinkClick')]) link.detach(); return serializeXml(copy, { declaration: false }); })));
  }
  paste(event) {
    event.preventDefault();
    const data = event.clipboardData;
    const { from, to } = this.ordered;
    const start = body => (samePosition(from, to) ? from : deleteRange(body, from, to));
    if (this.editor.pastePlain) { this.editor.pastePlain = false; const text = data.getData('text/plain'); if (text) this.apply('Paste', body => insertText(body, start(body), text)); return; }
    const own = data.getData(TEXT_MIME);
    if (own) { const paragraphs = JSON.parse(own).map(source => fragment(source)); this.apply('Paste', body => insertParagraphs(body, start(body), paragraphs, { keepParagraphs: paragraphs.length > 1 })); return; }
    if (this.editor.pasteIntoText && this.editor.pasteIntoText(data)) return;
    const html = data.getData('text/html');
    const paragraphs = html ? paragraphsFromHtml(html, this.part) : null;
    if (paragraphs && paragraphs.length) { this.apply('Paste', body => { const at = start(body); const look = runPropertiesAt(body, at); for (const paragraph of paragraphs) for (const run of runsOf(paragraph)) blendRun(run.node, look); return insertParagraphs(body, at, paragraphs, { keepParagraphs: paragraphs.length > 1 }); }); return; }
    const text = data.getData('text/plain');
    if (text) this.apply('Paste', body => insertText(body, start(body), text.replace(/\n$/, '')));
  }
  insertField(node, label = 'Insert') { const { from, to } = this.ordered; this.apply(label, body => insertRun(body, samePosition(from, to) ? from : deleteRange(body, from, to), node)); this.focus(); }
  insertWords(text, label = 'Insert') { const { from, to } = this.ordered; this.apply(label, body => insertText(body, samePosition(from, to) ? from : deleteRange(body, from, to), text, this.pending)); this.focus(); }
}

// Pasted words take on the look of the text around them.
function blendRun(node, look) {
  const properties = node.child('a:rPr');
  if (!properties || !look) return;
  const own = {};
  for (const name of ['b', 'i', 'u', 'strike', 'baseline']) if (properties.has(name)) own[name] = properties.get(name);
  const link = properties.child('a:hlinkClick');
  const copy = look.clone();
  copy.name = 'a:rPr';
  copy.remove('a:hlinkClick', 'a:hlinkMouseOver');
  for (const [name, value] of Object.entries(own)) copy.set(name, value);
  if (link) copy.place(link.clone(), ORDER.run);
  properties.replaceWith(copy);
}

// Lists hang by the width their level already has, or a sensible quarter inch.
export function applyBullet(properties, bullet, style) {
  setBullet(properties, bullet);
  if (bullet) {
    if (style.indent >= 0) { const hang = bullet.scheme ? 342900 : 285750; properties.set('marL', Math.round(style.marginLeft + hang)); properties.set('indent', -hang); }
  } else if (style.indent < 0) { properties.set('marL', Math.round(Math.max(0, style.marginLeft + style.indent))); properties.set('indent', 0); }
}

const FIT_STEPS = [[1, 0], [0.925, 0.1], [0.925, 0.2], [0.85, 0.2], [0.775, 0.2], [0.7, 0.2], [0.625, 0.2], [0.55, 0.2], [0.475, 0.2], [0.4, 0.2], [0.325, 0.2], [0.25, 0.2]];
// Shrinks words that no longer fit, or grows the box round them, as the shape asks.
export function fitText(editor, shape, cell, redraw) {
  const { view } = editor;
  const holder = view.elementOf(shape);
  if (!holder) return;
  if (shape.name === 'p:graphicFrame') {
    const rows = [...holder.querySelectorAll(':scope > table > tbody > tr, :scope > table > tr, :scope table > tbody > tr')];
    if (!rows.length) return;
    const scaleY = view.frameOf(shape).parent.scaleY || 1 / 9525;
    const before = shape.path('p:xfrm/a:ext').get('cy');
    syncTableFrame(shape, rows.map(row => row.offsetHeight / scaleY));
    if (shape.path('p:xfrm/a:ext').get('cy') !== before) redraw();
    return;
  }
  const body = shape.child('p:txBody');
  const frame = holder.querySelector(':scope > .text-frame');
  const text = frame ? frame.firstElementChild : null;
  if (!body || !text) return;
  const properties = view.context.bodyProperties(shape, body);
  if (properties.autofit === 'none') return;
  const style = getComputedStyle(frame);
  const paddingY = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
  const paddingX = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
  if (properties.autofit === 'grow') {
    if (properties.vertical !== 'horz' || !transformNode(shape)) return;
    const own = readTransform(transformNode(shape));
    const { scaleX, scaleY } = view.frameOf(shape).parent;
    const outside = own.height * scaleY - frame.offsetHeight;
    const wantedHeight = (text.offsetHeight + paddingY + outside) / scaleY;
    const wantedWidth = properties.wrap ? own.width : (text.offsetWidth + paddingX + 1) / scaleX;
    if (Math.abs(wantedHeight - own.height) < 9525 && Math.abs(wantedWidth - own.width) < 9525) return;
    const lift = properties.anchor === 'b' ? 1 : properties.anchor === 'ctr' ? 0.5 : 0;
    const align = text.firstElementChild ? getComputedStyle(text.firstElementChild).textAlign : 'left';
    const slide = properties.wrap ? 0 : align === 'center' ? 0.5 : align === 'right' ? 1 : 0;
    // The corner that should stay still, stays still, also when the box is turned.
    const oldPoint = { x: own.x + own.width * slide, y: own.y + own.height * lift };
    const fixed = rotatePoint(oldPoint.x, oldPoint.y, own.x + own.width / 2, own.y + own.height / 2, own.rotation);
    const next = { ...own, width: wantedWidth, height: wantedHeight };
    const offset = rotatePoint(wantedWidth * slide - wantedWidth / 2, wantedHeight * lift - wantedHeight / 2, 0, 0, own.rotation);
    next.x = fixed.x - offset.x - wantedWidth / 2;
    next.y = fixed.y - offset.y - wantedHeight / 2;
    writeTransform(shape, next);
    refitGroups(shape, view.context);
    redraw();
    return;
  }
  // Shrink on overflow.
  const node = body.child('a:bodyPr');
  const set = ([scale, reduction]) => {
    const fitted = element('a:normAutofit', { fontScale: scale === 1 ? null : Math.round(scale * 100000), lnSpcReduction: reduction ? Math.round(reduction * 100000) : null });
    node.replaceGroup(AUTOFIT_GROUP, fitted, ORDER.body);
    redraw();
  };
  const fits = () => { const now = view.elementOf(shape).querySelector(':scope > .text-frame'); return now.firstElementChild.offsetHeight + paddingY <= now.offsetHeight + 1; };
  const scaled = properties.fontScale !== 1 || properties.lineReduction !== 0;
  if (!scaled && fits()) return;
  for (const step of FIT_STEPS) { set(step); if (fits()) return; }
}

// ---------------------------------------------------------------------------
// To and from web text
// ---------------------------------------------------------------------------
const escape = text => text.replace(/[&<>]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[character]);
export function paragraphsToHtml(paragraphs) {
  return paragraphs.map(paragraph => `<p>${runsOf(paragraph).map(run => {
    if (run.kind === 'break') return '<br>';
    const properties = run.node.child('a:rPr');
    let text = escape(run.kind === 'text' ? run.text : paragraphText({ children: [run.node] }));
    if (properties) { if (properties.flag('b')) text = `<b>${text}</b>`; if (properties.flag('i')) text = `<i>${text}</i>`; if (properties.has('u') && properties.get('u') !== 'none') text = `<u>${text}</u>`; }
    return text;
  }).join('') || '<br>'}</p>`).join('');
}
export function paragraphsFromHtml(html, part) {
  const page = new DOMParser().parseFromString(html, 'text/html');
  for (const node of page.querySelectorAll('script,style,meta,link,title')) node.remove();
  const paragraphs = [];
  let current = null;
  const open = level => { current = element('a:p'); if (level !== null) { const properties = element('a:pPr', { lvl: level || null }); setBulletFor(properties, level); current.append(properties); } paragraphs.push(current); };
  const setBulletFor = (properties, level) => { const hang = 285750; properties.set('marL', hang + level * 457200); properties.set('indent', -hang); setBullet(properties, listKinds[listKinds.length - 1] === 'OL' ? { scheme: 'arabicPeriod', font: '+mj-lt' } : { character: '•', font: 'Arial' }); };
  const listKinds = [];
  const walk = (node, look) => {
    if (node.nodeType === 3) {
      const text = node.data.replace(/[ \t\r\n]+/g, ' ');
      if (!text || (text === ' ' && (!current || !runsOf(current).length))) return;
      if (!current) open(null);
      const properties = element('a:rPr', { lang: 'en-GB', b: look.b ? '1' : null, i: look.i ? '1' : null, u: look.u ? 'sng' : null });
      if (look.link) properties.append(linkNode(part, { kind: 'web', address: look.link }));
      const holder = element('a:t');
      holder.textContent = text;
      current.append(element('a:r', null, [properties, holder]));
      return;
    }
    if (node.nodeType !== 1) return;
    const { tagName } = node;
    if (tagName === 'BR') { if (current && node.nextSibling) insertBreakAt(current); return; }
    const style = node.style || {};
    const next = { ...look };
    if (/^(B|STRONG|H[1-6])$/.test(tagName)) next.b = true;
    if (style.fontWeight) next.b = Number(style.fontWeight) >= 600 || style.fontWeight === 'bold';
    if (/^(I|EM)$/.test(tagName) || style.fontStyle === 'italic') next.i = true;
    if (tagName === 'U' || /underline/.test(style.textDecoration || '')) next.u = tagName !== 'A';
    if (tagName === 'A') { next.link = safeAddress(node.getAttribute('href')); next.u = false; }
    const isList = tagName === 'UL' || tagName === 'OL';
    if (isList) listKinds.push(tagName);
    const block = HTML_BLOCKS.has(tagName);
    if (block) { if (tagName === 'LI') open(Math.min(8, listKinds.length - 1 < 0 ? 0 : listKinds.length - 1)); else if (current && runsOf(current).length) current = null; }
    for (const child of node.childNodes) walk(child, next);
    if (block) current = null;
    if (isList) listKinds.pop();
  };
  walk(page.body, {});
  const kept = paragraphs.filter(paragraph => runsOf(paragraph).length);
  for (const paragraph of kept) { const runs = runsOf(paragraph); const tail = runs[runs.length - 1]; if (tail.kind === 'text') tail.node.child('a:t').textContent = tail.text.replace(/\s+$/, ''); mergeRuns(paragraph); }
  return kept;
}
function insertBreakAt(paragraph) { paragraph.append(element('a:br', null, [element('a:rPr', { lang: 'en-GB' })])); }
