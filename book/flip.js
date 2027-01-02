/* =====================================================================
   THE PAGE FLIP
   Turns paper, and knows nothing about what is printed on it.

   Coordinates. Everything is measured from the spine of the open book:
   x = 0 is the spine, the right-hand page covers 0 to W and the left-hand
   page covers -W to 0. y runs down from the top edge, 0 to H.

   One sheet turns at a time. `edge` is where its free edge is: W when the
   sheet lies flat on the right, -W when it lies flat on the left. The paper
   folds half-way between the free edge and where that edge used to be, so

        fold = (edge + W) / 2

   and the part past the fold is seen from behind, mirrored in the fold line.
   `tilt` leans the fold line, which is what makes a corner lift first.

   Everything that moves during a turn is a transform or an opacity, so the
   phone's graphics chip does the work and the page text is never redrawn.

   Two ways to read:
     single  one page at a time (phones, an iPad held upright)
     spread  two facing pages (an iPad on its side, a laptop)
   ===================================================================== */

export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const smooth = amount => { const t = clamp(amount, 0, 1); return t * t * (3 - 2 * t); };

/* ---------- Rules with no page needed (tested in node) ---------- */

/** How big is a page, and do we show one or two? */
export function layoutFor(width, height) {
  const spread = width >= 900 && height >= 430 && width > height * 1.2;
  if (spread) {
    const pageHeight = Math.floor(height - 28);
    const pageWidth = Math.floor(Math.min(pageHeight * 0.76, (width - 132) / 2));
    return { mode: 'spread', pageWidth, pageHeight, left: Math.round(width / 2), top: 14, scrolls: false };
  }
  // A phone on its side is too short for a page, so the page keeps a readable size and scrolls.
  if (height < 400) {
    const pageWidth = Math.floor(Math.min(width - 24, 620));
    return { mode: 'single', pageWidth, pageHeight: Math.floor(height - 8), left: Math.round((width - pageWidth) / 2), top: 6, scrolls: true };
  }
  const phone = width < 600;
  const pageHeight = Math.floor(height - (phone ? 8 : 30));
  const pageWidth = Math.floor(phone ? width - 9 : Math.min(width - 56, pageHeight * 0.76));
  return { mode: 'single', pageWidth, pageHeight, left: phone ? 0 : Math.round((width - pageWidth) / 2), top: phone ? 6 : 14, scrolls: false };
}

/** Everything the screen needs to draw a folded sheet. */
export function foldAt(pageWidth, pageHeight, edge, tilt) {
  const free = clamp(edge, -pageWidth, pageWidth);
  const fold = (free + pageWidth) / 2;
  // The sheet is sewn into the spine, so the fold may never cross it. It also
  // starts and ends square, or the page would jump as it is picked up.
  const leaving = smooth((pageWidth - free) / (pageWidth * 0.35));
  const most = Math.atan((2 * fold * 0.94) / pageHeight);
  const angle = clamp(tilt * leaving, -most, most);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const middle = pageHeight / 2;
  const distance = fold * cos + middle * sin;             // fold line: x cos + y sin = distance
  const reach = 2 * (pageWidth * cos - distance);
  return {
    fold, angle, middle,
    progress: (pageWidth - free) / (2 * pageWidth),       // 0 flat on the right, 1 flat on the left
    flapX: pageWidth - reach * cos,                       // where the top-left corner of the back lands
    flapY: -reach * sin,
    flapAngle: 2 * angle
  };
}

/** Where does a point of the turning sheet land on the screen? (Only the tests need this.) */
export function landing(pageWidth, pageHeight, edge, tilt, x, y) {
  const f = foldAt(pageWidth, pageHeight, edge, tilt);
  const cos = Math.cos(f.angle);
  const sin = Math.sin(f.angle);
  const past = x * cos + y * sin - (f.fold * cos + f.middle * sin);
  if (past <= 0) return { x, y, folded: false };
  return { x: x - 2 * past * cos, y: y - 2 * past * sin, folded: true };
}

/** The free edge that puts the paper under the finger. */
export function edgeForFinger({ mode, pageWidth, from, fingerX, moved }) {
  const x = clamp(fingerX, mode === 'single' ? 0 : -pageWidth, pageWidth);
  // On a phone the finger runs out of screen at the spine, so the paper runs a little ahead of it.
  const wanted = mode === 'single' ? x - 0.8 * (pageWidth - x) : x;
  return from + (wanted - from) * smooth(Math.abs(moved) / (pageWidth * 0.3));
}

/** Let go: does the page go over, or fall back? speed is in pixels a millisecond, leftwards negative. */
export function goesOver({ forward, progress, speed }) {
  const along = forward ? -speed : speed;
  const done = forward ? progress : 1 - progress;
  if (along > 0.35) return true;
  if (along < -0.25) return false;
  return done > 0.36;
}

/** Which pages lie open at a place in the book? */
export function pagesAt(pages, mode, place) {
  if (mode === 'single') {
    const list = pages.map((_, i) => i).filter(i => !pages[i].spreadOnly);
    return { left: null, right: list[place] ?? null, last: list.length - 1 };
  }
  return {
    left: place > 0 ? 2 * place - 1 : null,
    right: 2 * place < pages.length ? 2 * place : null,
    last: Math.ceil(pages.length / 2)
  };
}

/** The place that shows a given page. */
export function placeOf(pages, mode, index) {
  if (mode === 'spread') return Math.ceil(index / 2);
  const list = pages.map((_, i) => i).filter(i => !pages[i].spreadOnly);
  let place = list.indexOf(index);
  for (let i = index; place < 0 && i < pages.length; i += 1) place = list.indexOf(i);
  return place < 0 ? list.length - 1 : place;
}

/* ---------- On the screen ---------- */

const HOLD = '[data-hold], button, a, input, select, textarea, video, audio, iframe, label, summary';
const make = (className, parent) => {
  const node = document.createElement('div');
  node.className = className;
  if (parent) parent.append(node);
  return node;
};

export class FlipBook {
  /**
   * stage    the element the book lies on
   * pages    [{ hard, spreadOnly, ... }] in reading order, the front cover first
   * render   (page, index, element) => { show(), hide(), destroy() } or nothing
   * onPlace  ({ left, right, place, last, mode }) after every turn
   */
  constructor(stage, { pages, render, onPlace = () => {}, onTurn = () => {}, start = 0 }) {
    Object.assign(this, { stage, pages, render, onPlace, onTurn });
    this.slots = new Map();
    this.turn = null;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    this.book = make('flip-book', stage);
    this.edgesLeft = make('flip-edges flip-edges-left', this.book);
    this.edgesRight = make('flip-edges flip-edges-right', this.book);
    this.castBox = make('flip-cast-box', this.book);
    this.cast = make('flip-cast', this.castBox);
    this.plainBack = this.makeSlot('flip-plain');
    this.reading = start;                                 // the page being read, kept when the screen turns
    this.measure();
    this.place = placeOf(pages, this.layout.mode, start);
    this.rest();
    this.listen();
  }

  /* ----- size ----- */

  measure() {
    const width = this.stage.clientWidth;
    const height = this.stage.clientHeight;
    const layout = layoutFor(width, height);
    this.layout = layout;
    const { pageWidth: W, pageHeight: H } = layout;
    const unit = clamp(Math.min(W / 390, layout.scrolls ? 1.05 : H / 560), 0.8, 1.55);
    const style = this.stage.style;
    style.setProperty('--page-w', `${W}px`);
    style.setProperty('--page-h', `${H}px`);
    style.setProperty('--unit', unit.toFixed(4));
    style.setProperty('--clip', `${Math.ceil((W + H) * 2.2)}px`);
    this.stage.dataset.mode = layout.mode;
    this.stage.classList.toggle('scrolls', layout.scrolls);
    this.stage.classList.toggle('full-bleed', layout.mode === 'single' && layout.left === 0);
    this.book.style.top = `${layout.top}px`;
  }

  resize() {
    const before = this.layout;
    const width = this.stage.clientWidth;
    const height = this.stage.clientHeight;
    const next = layoutFor(width, height);
    if (next.mode === before.mode && next.pageWidth === before.pageWidth && next.pageHeight === before.pageHeight && next.left === before.left) return;
    this.finish();
    this.measure();
    this.place = placeOf(this.pages, this.layout.mode, this.reading);
    this.rest();
  }

  /* ----- one slot holds one page: clip (cuts along the fold) > unclip > leaf ----- */

  makeSlot(extra = '') {
    const clip = make(`flip-clip ${extra}`.trim(), this.book);
    const unclip = make('flip-unclip', clip);
    const leaf = make('flip-leaf', unclip);
    const content = make('flip-content', leaf);
    make('flip-gutter', leaf);
    const sheen = make('flip-sheen', leaf);
    return { clip, unclip, leaf, content, sheen };
  }

  slot(index) {
    let slot = this.slots.get(index);
    if (slot) return slot;
    slot = this.makeSlot();
    const page = this.pages[index];
    slot.clip.classList.toggle('is-hard', Boolean(page.hard));
    slot.clip.dataset.page = String(index);
    this.slots.set(index, slot);
    slot.parts = this.render(page, index, slot.content) || {};
    return slot;
  }

  drop(index) {
    const slot = this.slots.get(index);
    if (!slot) return;
    slot.parts.destroy?.();
    slot.clip.remove();
    this.slots.delete(index);
  }

  side(slot, left) { slot.clip.classList.toggle('on-left', left); }

  /* ----- lying still ----- */

  /** How far the closed book is pushed over so that its one cover sits in the middle. */
  shiftFor(place) {
    if (this.layout.mode === 'single') return 0;
    const { last } = pagesAt(this.pages, 'spread', place);
    if (place === 0) return -this.layout.pageWidth / 2;
    return place === last ? this.layout.pageWidth / 2 : 0;
  }

  moveBook(shift) { this.book.style.transform = `translate3d(${(this.layout.left + shift).toFixed(2)}px, 0, 0)`; }

  drawEdges(place, last) {
    // The block of pages seen from the side: thick on the right at the start, thick on the left at the end.
    const spread = this.layout.mode === 'spread';
    const most = spread ? 9 : 7;
    const closed = place === 0 || place === last;
    const right = place === last ? 0 : Math.max(2, Math.round(most * (1 - place / last)));
    const left = place === 0 ? 0 : Math.max(2, Math.round(most * (place / last)));
    this.edgesRight.style.width = `${closed && spread ? 0 : right}px`;
    this.edgesLeft.style.width = `${!spread || closed ? 0 : left}px`;
  }

  rest() {
    const { mode } = this.layout;
    const open = pagesAt(this.pages, mode, this.place);
    const showing = [open.left, open.right].filter(index => index !== null);
    showing.forEach(index => this.slot(index));
    this.book.classList.remove('is-turning', 'is-board');
    this.plainBack.clip.classList.remove('is-seen', 'is-moving');
    this.plainBack.clip.style.cssText = '';
    this.plainBack.leaf.style.cssText = '';
    this.castBox.style.opacity = '0';
    for (const [index, slot] of this.slots) {
      const seen = showing.includes(index);
      slot.clip.classList.remove('is-moving');
      slot.clip.classList.toggle('is-seen', seen);
      slot.clip.style.cssText = '';
      slot.unclip.style.transform = '';
      slot.leaf.style.cssText = '';
      slot.sheen.style.opacity = '0';
      slot.leaf.inert = !seen;
      this.side(slot, mode === 'spread' && index % 2 === 1);
      if (!seen && slot.shown) { slot.shown = false; slot.parts.hide?.(); }
    }
    this.moveBook(this.shiftFor(this.place));
    this.drawEdges(this.place, open.last);
    // Keep the page being read when a spread shows two: stay on it if it is open, else take the first one.
    if (!showing.includes(this.reading)) this.reading = this.firstOf(this.place);
    for (const index of showing) {
      const slot = this.slots.get(index);
      if (!slot.shown) { slot.shown = true; slot.parts.show?.(); }
    }
    this.onPlace({ ...open, place: this.place, mode, reading: this.reading, showing });
    clearTimeout(this.tidy);
    this.tidy = setTimeout(() => this.prepare(), 60);
  }

  /** Get the neighbours ready, so that the next turn starts at once, and let far pages go. */
  prepare() {
    if (this.turn) return;
    const { mode } = this.layout;
    const near = new Set();
    for (const place of [this.place - 1, this.place, this.place + 1]) {
      const { left, right, last } = pagesAt(this.pages, mode, place);
      if (place < 0 || place > last) continue;
      [left, right].forEach(index => { if (index !== null) near.add(index); });
    }
    for (const index of near) { const slot = this.slot(index); slot.leaf.inert = !slot.shown; this.side(slot, mode === 'spread' && index % 2 === 1); }
    for (const index of [...this.slots.keys()]) if (!near.has(index)) this.drop(index);
  }

  /* ----- turning ----- */

  last() { return pagesAt(this.pages, this.layout.mode, this.place).last; }

  /** Set up the sheet that carries us from this place to another one, near or far. */
  begin(target, hint = false) {
    this.finish();
    if (target === this.place || target < 0 || target > this.last()) return null;
    const { mode, pageWidth: W } = this.layout;
    const forward = target > this.place;
    const here = pagesAt(this.pages, mode, this.place);
    const there = pagesAt(this.pages, mode, target);
    const [before, after] = forward ? [here, there] : [there, here];
    const sheet = { front: before.right, back: mode === 'spread' ? after.left : null, underLeft: mode === 'spread' ? before.left : null, underRight: after.right };
    const turn = {
      target, forward, sheet, hint,
      hard: [sheet.front, sheet.back].some(index => index !== null && this.pages[index].hard),
      edge: forward ? W : -W, tilt: 0,
      shiftBefore: this.shiftFor(forward ? this.place : target),
      shiftAfter: this.shiftFor(forward ? target : this.place)
    };
    this.turn = turn;
    for (const index of Object.values(sheet)) if (index !== null) this.slot(index);
    for (const [index, slot] of this.slots) {
      const role = Object.keys(sheet).find(name => sheet[name] === index);
      slot.clip.classList.toggle('is-seen', Boolean(role));
      slot.clip.classList.toggle('is-moving', role === 'front' || role === 'back');
      slot.clip.style.zIndex = role === 'front' ? '4' : role === 'back' ? '5' : '1';
      this.side(slot, role === 'back' || role === 'underLeft');
      slot.leaf.inert = true;
      if (slot.shown) slot.parts.pause?.();
    }
    turn.front = this.slots.get(sheet.front);
    turn.back = sheet.back === null ? this.plainBack : this.slots.get(sheet.back);
    if (turn.back === this.plainBack) {
      this.plainBack.clip.classList.add('is-seen', 'is-moving');
      this.plainBack.clip.style.zIndex = '5';
      this.side(this.plainBack, true);
    }
    this.book.classList.add('is-turning');
    this.book.classList.toggle('is-board', turn.hard);
    this.onTurn(turn);
    this.draw();
    return turn;
  }

  draw() {
    const { turn } = this;
    const { pageWidth: W, pageHeight: H, mode } = this.layout;
    const f = foldAt(W, H, turn.edge, turn.tilt);
    const swell = Math.sin(Math.PI * f.progress);
    this.moveBook(turn.shiftBefore + (turn.shiftAfter - turn.shiftBefore) * f.progress);
    if (turn.hard) { this.drawBoard(f, swell); return; }

    // The clip is a big box whose right-hand side lies on the fold. Its page is turned back by as much, so it stays put.
    const cut = `translate3d(${f.fold.toFixed(2)}px, 0, 0) rotate(${f.angle.toFixed(5)}rad)`;
    const uncut = `rotate(${(-f.angle).toFixed(5)}rad) translate3d(${(-f.fold).toFixed(2)}px, 0, 0)`;
    for (const slot of [turn.front, turn.back]) {
      slot.clip.style.transform = cut;
      slot.unclip.style.transform = uncut;
    }
    turn.front.leaf.style.transform = 'translate3d(0, 0, 0)';
    turn.back.leaf.style.transform = `translate3d(${f.flapX.toFixed(2)}px, ${f.flapY.toFixed(2)}px, 0) rotate(${f.flapAngle.toFixed(5)}rad)`;
    // One page in the middle of an iPad has no left-hand side to land on, so the sheet fades as it leaves.
    // On a phone it simply goes off the screen.
    const fading = mode === 'single' && this.layout.left > 0 ? clamp(f.fold / (W * 0.16), 0, 1).toFixed(3) : '1';
    turn.back.leaf.style.opacity = fading;
    turn.front.leaf.style.opacity = fading;
    // The round of the paper: dark in the bend, a soft light beside it, then nothing.
    const width = clamp((W - f.fold) * 0.9, 1, W * 0.5);
    turn.back.sheen.style.transform = `translate3d(${(W - f.fold).toFixed(2)}px, ${f.middle.toFixed(2)}px, 0) rotate(${(-f.angle).toFixed(5)}rad) scaleX(${(width / 100).toFixed(4)})`;
    turn.back.sheen.style.opacity = clamp(swell * 1.5, 0, 1).toFixed(3);
    // The shadow it throws on the page below.
    this.castBox.style.opacity = clamp(swell * 1.35, 0, 1).toFixed(3);
    this.cast.style.transform = `translate3d(${f.fold.toFixed(2)}px, ${f.middle.toFixed(2)}px, 0) rotate(${f.angle.toFixed(5)}rad) scaleX(${((0.06 + 0.26 * swell) * W / 100).toFixed(4)})`;
  }

  /** The covers are boards: they swing on the spine and never bend. */
  drawBoard(f, swell) {
    const { turn } = this;
    const { pageWidth: W } = this.layout;
    const angle = Math.acos(clamp(turn.edge / W, -1, 1)) * 180 / Math.PI;
    const lens = `perspective(${Math.round(W * 9)}px)`;
    const opened = angle > 90;
    turn.front.leaf.style.transform = `${lens} rotateY(${(-angle).toFixed(3)}deg)`;
    turn.front.leaf.style.visibility = opened ? 'hidden' : 'visible';
    turn.back.leaf.style.transform = `${lens} rotateY(${(180 - angle).toFixed(3)}deg) translate3d(${-W}px, 0, 0)`;
    turn.back.leaf.style.visibility = opened ? 'visible' : 'hidden';
    turn.back.leaf.style.opacity = this.layout.mode === 'single' ? String(clamp((1 - f.progress) / 0.2, 0, 1).toFixed(3)) : '1';
    turn.front.sheen.style.opacity = '0';
    turn.back.sheen.style.opacity = '0';
    this.castBox.style.opacity = (swell * 0.75).toFixed(3);
    this.cast.style.transform = `translate3d(0, ${f.middle.toFixed(2)}px, 0) scaleX(${(W / 100).toFixed(4)})`;
  }

  /** Carry the sheet to one side by itself, then call it a turn. */
  settle(over, { time, gentle } = {}) {
    const { turn } = this;
    const { pageWidth: W } = this.layout;
    const from = turn.edge;
    const lean = turn.tilt;
    const to = (turn.forward ? over : !over) ? -W : W;
    const length = time || clamp(Math.abs(to - from) / (2 * W) * 620, 190, 560);
    const began = performance.now();
    turn.over = over;
    const step = now => {
      if (this.turn !== turn) return;
      const t = clamp((now - began) / length, 0, 1);
      const eased = gentle ? (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2) : 1 - (1 - t) ** 3;
      turn.edge = from + (to - from) * eased;
      turn.tilt = gentle ? gentle * Math.sin(Math.PI * eased) : lean * (1 - eased);
      this.draw();
      if (t < 1) turn.frame = requestAnimationFrame(step); else this.finish();
    };
    turn.frame = requestAnimationFrame(step);
  }

  /** End the turn now, wherever it is. Used at the end of the glide and when somebody is faster than it. */
  finish() {
    const { turn } = this;
    if (!turn) return;
    cancelAnimationFrame(turn.frame);
    this.turn = null;
    if (turn.over) this.place = turn.target;
    if (turn.over) this.reading = turn.reading ?? this.firstOf(turn.target);
    this.rest();
  }

  firstOf(place) {
    const { left, right } = pagesAt(this.pages, this.layout.mode, place);
    return [left, right].find(index => index !== null && !this.pages[index].spreadOnly) ?? left ?? right;
  }

  /** Turn to a place by itself (buttons, keys, the contents page). */
  go(target, reading) {
    const place = clamp(target, 0, this.last());
    if (place === (this.turn?.over ? this.turn.target : this.place)) { if (reading !== undefined) this.reading = reading; return; }
    if (this.calm.matches) { this.fade(place, reading); return; }
    const turn = this.begin(place);
    if (!turn) return;
    this.settle(true, { time: turn.hard ? 820 : 640, gentle: 0.2 });
    if (reading !== undefined) turn.reading = reading;
  }

  fade(place, reading) {
    this.finish();
    this.place = place;
    this.reading = reading ?? this.firstOf(place);
    this.rest();
    this.book.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
  }

  next() { this.go((this.turn?.over ? this.turn.target : this.place) + 1); }
  previous() { this.go((this.turn?.over ? this.turn.target : this.place) - 1); }
  goToPage(index) { this.go(placeOf(this.pages, this.layout.mode, index), index); }

  /** Lift the corner for a moment, to show that the page can be dragged. */
  hint() {
    if (this.turn || this.calm.matches || this.place >= this.last()) return;
    const turn = this.begin(this.place + 1, true);
    if (!turn) return;
    const { pageWidth: W } = this.layout;
    const began = performance.now();
    const step = now => {
      if (this.turn !== turn) return;
      const t = clamp((now - began) / 1300, 0, 1);
      const lift = Math.sin(Math.PI * t) ** 1.4;
      turn.edge = W - (turn.hard ? 0.16 : 0.44) * W * lift;
      turn.tilt = 0.42 * lift;
      this.draw();
      if (t < 1) turn.frame = requestAnimationFrame(step); else this.finish();
    };
    turn.frame = requestAnimationFrame(step);
  }

  /* ----- the finger ----- */

  listen() {
    const { stage } = this;
    const fingers = new Set();
    let hold = null;

    const zoomed = () => (window.visualViewport?.scale || 1) > 1.04;
    const spineX = () => stage.getBoundingClientRect().left + this.layout.left;

    const release = (event, cancelled) => {
      fingers.delete(event.pointerId);
      if (!hold || hold.id !== event.pointerId) return;
      const done = hold;
      hold = null;
      stage.classList.remove('is-held');
      if (!done.turn || this.turn !== done.turn) {
        if (done.flat && !cancelled && Math.abs(event.clientX - done.x) > 40) { if (event.clientX < done.x) this.next(); else this.previous(); }
        return;
      }
      cancelAnimationFrame(done.turn.frame);
      const recent = done.trail.filter(point => event.timeStamp - point.time < 90);
      const first = recent[0];
      const last = done.trail[done.trail.length - 1];
      const speed = first && last && last.time > first.time ? (last.x - first.x) / (last.time - first.time) : 0;
      const progress = (this.layout.pageWidth - done.wanted) / (2 * this.layout.pageWidth);
      this.settle(!cancelled && goesOver({ forward: done.turn.forward, progress, speed }));
    };

    stage.addEventListener('pointerdown', event => {
      fingers.add(event.pointerId);
      if (fingers.size > 1) {                              // a second finger is a pinch, not a page turn
        if (hold) release({ pointerId: hold.id, clientX: hold.x, timeStamp: event.timeStamp }, true);
        fingers.add(event.pointerId);
        return;
      }
      if (event.button !== 0 || zoomed() || event.target.closest(HOLD)) return;
      hold = { id: event.pointerId, x: event.clientX, y: event.clientY, trail: [] };
    });

    stage.addEventListener('pointermove', event => {
      if (!hold || hold.id !== event.pointerId) return;
      const dx = event.clientX - hold.x;
      const dy = event.clientY - hold.y;
      if (!hold.turn && !hold.flat) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx) * 1.3) { hold = null; return; }   // reading down the page
        if (Math.abs(dx) < 7 || Math.abs(dx) < Math.abs(dy)) return;
        if (this.calm.matches) { hold.flat = true; return; }
        const turn = this.begin((this.turn?.over ? this.turn.target : this.place) + (dx < 0 ? 1 : -1));
        if (!turn) { hold = null; return; }
        turn.held = true;
        hold.turn = turn;
        hold.wanted = turn.edge;
        hold.lean = 0;
        stage.classList.add('is-held');
        try { stage.setPointerCapture(event.pointerId); } catch { /* the finger has already gone */ }
        this.follow(hold);
      }
      if (hold.flat) return;
      const { mode, pageWidth: W, pageHeight: H } = this.layout;
      const { turn } = hold;
      let x = event.clientX - spineX();
      // While the closed book opens it also slides to the middle. Allow for that, so the cover stays under the finger.
      if (turn.shiftBefore) x = (x + W / 4) / 0.75;
      if (turn.shiftAfter) x = (x - W / 4) / 0.75;
      const from = turn.forward ? W : -W;
      hold.wanted = edgeForFinger({ mode, pageWidth: W, from, fingerX: x, moved: dx });
      const grabbed = (hold.y - stage.getBoundingClientRect().top - this.layout.top) / H - 0.5;
      hold.lean = clamp(Math.atan2(-dy, Math.max(W - hold.wanted, W * 0.5)) + grabbed * 0.34, -0.6, 0.6);
      hold.trail.push({ x: event.clientX, time: event.timeStamp });
      if (hold.trail.length > 24) hold.trail.shift();
    });

    stage.addEventListener('pointerup', event => release(event, false));
    stage.addEventListener('pointercancel', event => release(event, true));
    stage.addEventListener('dragstart', event => event.preventDefault());

    // Two fingers sideways on a laptop's touchpad.
    let swept = 0;
    let quiet = 0;
    stage.addEventListener('wheel', event => {
      if (event.ctrlKey || Math.abs(event.deltaX) < Math.abs(event.deltaY) * 1.5) return;
      event.preventDefault();
      clearTimeout(quiet);
      quiet = setTimeout(() => { swept = 0; }, 160);
      if (swept === null) return;
      swept += event.deltaX;
      if (Math.abs(swept) > 70) { const forward = swept > 0; swept = null; if (forward) this.next(); else this.previous(); }
    }, { passive: false });
  }

  /** Every frame while it is held, the paper moves to the finger. */
  follow(hold) {
    let before = performance.now();
    const step = now => {
      if (this.turn !== hold.turn) return;
      const closer = 1 - Math.exp(-Math.min(now - before, 50) / 26);
      before = now;
      hold.turn.edge += (hold.wanted - hold.turn.edge) * closer;
      hold.turn.tilt += (hold.lean - hold.turn.tilt) * closer;
      this.draw();
      hold.turn.frame = requestAnimationFrame(step);
    };
    hold.turn.frame = requestAnimationFrame(step);
  }
}
