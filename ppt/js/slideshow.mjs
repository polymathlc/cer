// Polymath Slides: the slide show, on this screen or on a second one with a
// presenter view beside it.

import { readTransition, playTransition } from './transition.mjs';
import { AnimationPlayer } from './animation.mjs';
import { finishLayout, mediaOf, SLIDE_CSS } from './render.mjs';
import { shapeId } from './deck.mjs';
import { readLink, shapeLinkNode, runLinkNode } from './links.mjs';
import { paragraphsOf, runsOf } from './text.mjs';
import { REL } from './opc.mjs';
import { icon } from './icons.mjs';
import { clamp } from './units.mjs';

const INK_COLOURS = ['#E0312E', '#F2B705', '#1B7F4B', '#1D5B9E', '#16212F', '#FFFFFF'];

export const SHOW_CSS = `
.show{position:fixed;inset:0;z-index:4000;background:#000;color:#fff;font:14px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Arial,sans-serif;overflow:hidden;outline:none;-webkit-user-select:none;user-select:none;touch-action:none}
.show.is-idle{cursor:none}
.show-screen{position:absolute;inset:0;overflow:hidden}
.show-stage{position:absolute;left:50%;top:50%;transform-origin:0 0;overflow:hidden;background:#000}
.show-stage>.slide{position:absolute;left:0;top:0}
.show-stage .has-link,.show-stage .is-linked{cursor:pointer}
.show-stage .is-media{cursor:pointer}
.show-stage video{position:absolute;inset:0;width:100%;height:100%;object-fit:fill;background:transparent}
.show-stage .media-badge{opacity:0;transition:opacity .15s}
.show-stage .is-media:hover .media-badge{opacity:1}
.show-stage .is-playing .media-badge{display:none}
.show-ink{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.show-laser{position:absolute;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:radial-gradient(circle,#fff 0 18%,#ff2a1f 32% 55%,rgba(255,42,31,.35) 70%,transparent);pointer-events:none;display:none}
.show-cover{position:absolute;inset:0;display:none;align-items:center;justify-content:center;font-size:18px;color:#c9d1da}
.show-tools{position:absolute;left:20px;bottom:18px;display:flex;gap:4px;padding:5px;border-radius:14px;background:rgba(22,33,47,.82);transition:opacity .2s;z-index:5}
.show.is-idle .show-tools{opacity:0;pointer-events:none}
.show-tools button,.pv button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:40px;height:40px;padding:0 9px;border:0;border-radius:10px;background:transparent;color:#fff;font:inherit;cursor:pointer}
.show-tools button:hover,.pv button:hover{background:rgba(255,255,255,.16)}
.show-tools button[aria-pressed=true],.pv button[aria-pressed=true]{background:#fff;color:#16212f}
.show button:focus-visible{outline:2px solid #fff;outline-offset:1px}
.show-count{display:flex;align-items:center;padding:0 10px;font-variant-numeric:tabular-nums;color:#e6ebf0}
.show-inks{display:none;gap:4px;align-items:center;padding:0 4px}
.show[data-tool=pen] .show-inks,.show[data-tool=marker] .show-inks{display:flex}
.show-inks button{min-width:28px;width:28px;height:28px;padding:0;border-radius:50%;border:2px solid rgba(255,255,255,.35)}
.show-inks button[aria-pressed=true]{border-color:#fff;box-shadow:0 0 0 2px rgba(255,255,255,.4)}
.show[data-tool=pen] .show-screen,.show[data-tool=marker] .show-screen{cursor:crosshair}
.show[data-tool=eraser] .show-screen{cursor:cell}
.show[data-tool=laser] .show-screen{cursor:none}
.show-grid{position:absolute;inset:0;overflow:auto;padding:28px;background:rgba(10,15,22,.96);display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:20px;align-content:start;z-index:6}
.show-grid button{position:relative;padding:0;border:0;background:none;color:#dfe5ec;font:inherit;text-align:left;cursor:pointer}
.show-grid .thumb{display:block;border-radius:6px;overflow:hidden;box-shadow:0 0 0 1px rgba(255,255,255,.2)}
.show-grid button[aria-current=true] .thumb{box-shadow:0 0 0 3px #ff8b62}
.show-grid span{display:block;padding:6px 2px}
.show-timer{position:absolute;left:20px;top:18px;padding:8px 14px;border-radius:12px;background:rgba(22,33,47,.86);font-size:16px;font-variant-numeric:tabular-nums;z-index:5}
.show-jump{position:absolute;left:50%;top:40px;transform:translateX(-50%);padding:10px 18px;border-radius:12px;background:rgba(22,33,47,.9);font-size:20px;z-index:7}
.pv{position:absolute;inset:0;display:grid;grid-template-columns:minmax(0,1.75fr) minmax(280px,1fr);grid-template-rows:auto minmax(0,1fr) auto;gap:14px 18px;padding:16px 18px;background:#11161d}
.pv-head{grid-column:1/3;display:flex;align-items:center;gap:14px}
.pv-clock{font-size:30px;font-weight:600;font-variant-numeric:tabular-nums}
.pv-head .spacer{flex:1}
.pv-now{position:relative;min-height:0}
.pv-side{display:flex;flex-direction:column;gap:12px;min-height:0}
.pv-label{font-size:13px;color:#a9b4c0;margin-bottom:6px}
.pv-next{position:relative;aspect-ratio:var(--ratio,16/9);max-height:36vh;border-radius:8px;overflow:hidden;background:#000}
.pv-notes{flex:1;min-height:0;overflow:auto;padding:14px 16px;border-radius:12px;background:#1b232d;white-space:pre-wrap;line-height:1.5;-webkit-user-select:text;user-select:text}
.pv-foot{grid-column:1/3;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.pv-foot .wide{padding:0 18px;background:#2a3542}
.pv-foot .end{margin-left:auto;background:#a8321f}
.pv-warning{padding:10px 14px;border-radius:10px;background:#3a2d12;color:#ffdf9a}
@media (prefers-reduced-motion:reduce){.show-tools{transition:none}}
`;

// One surface showing the current slide. The audience sees one; the presenter's
// preview is another, kept in step.
class Screen {
  constructor(show, host, { silent = false } = {}) {
    this.show = show;
    this.silent = silent;
    this.host = host;
    const doc = host.ownerDocument;
    host.classList.add('show-screen');
    this.stage = doc.createElement('div');
    this.stage.className = 'show-stage';
    this.ink = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.ink.setAttribute('class', 'show-ink');
    this.laser = doc.createElement('div');
    this.laser.className = 'show-laser';
    this.cover = doc.createElement('div');
    this.cover.className = 'show-cover';
    host.append(this.stage, this.cover);
    this.view = null;
    this.player = null;
    this.media = new Map();
    this.generation = 0;
  }
  fit() {
    const { width, height } = this.show.size;
    const box = this.host.getBoundingClientRect();
    if (!box.width || !box.height) return;
    this.scale = Math.min(box.width / width, box.height / height);
    Object.assign(this.stage.style, { width: `${width}px`, height: `${height}px`, transform: `scale(${this.scale}) translate(-50%,-50%)` });
    this.ink.setAttribute('viewBox', `0 0 ${width} ${height}`);
  }
  async display(part, { transition = null } = {}) {
    const generation = (this.generation += 1);
    const previous = this.view;
    if (this.player) this.player.dispose();
    this.stopMedia();
    const view = this.show.renderer.render(part, 'show');
    this.view = view;
    for (const old of [...this.stage.querySelectorAll(':scope > .slide')]) if (!previous || old !== previous.element) old.remove();
    this.stage.append(view.element, this.ink, this.laser);
    this.fit();
    finishLayout(view.element);
    this.markLinks(view);
    this.player = new AnimationPlayer(view, { onCommand: behaviour => this.command(behaviour) });
    const reduced = this.show.reduced;
    if (transition && transition.type !== 'none') await playTransition(this.stage, previous, view, transition, { reduced });
    if (generation !== this.generation) return false;
    if (previous) previous.element.remove();
    return true;
  }
  markLinks(view) {
    for (const [shape, frame] of view.frames) if (readLink(view.part, shapeLinkNode(shape))) frame.element.classList.add('is-linked');
  }

  // ---- films and sound ---------------------------------------------------------
  playerFor(shape) {
    if (this.media.has(shape)) return this.media.get(shape);
    const media = mediaOf(shape, this.view.part);
    if (!media) return null;
    const source = media.part ? this.show.media.url(media.part) : /^https?:/.test(media.address || '') ? media.address : null;
    if (!source) return null;
    const doc = this.host.ownerDocument;
    const node = doc.createElement(media.kind === 'audio' ? 'audio' : 'video');
    node.src = source;
    node.playsInline = true;
    node.preload = 'auto';
    node.muted = this.silent;
    const element = this.view.elementOf(shape);
    node.addEventListener('play', () => element.classList.add('is-playing'));
    node.addEventListener('pause', () => element.classList.remove('is-playing'));
    if (media.trim) { node.addEventListener('loadedmetadata', () => { node.currentTime = media.trim.number('st') / 1000; }); }
    if (media.kind === 'video') element.append(node);
    this.media.set(shape, node);
    return node;
  }
  command(behaviour) {
    const shape = [...this.view.frames.keys()].find(item => shapeId(item) === behaviour.target.shapeId);
    const node = shape ? this.playerFor(shape) : null;
    if (!node) return;
    if (/^play/i.test(behaviour.command)) { const from = Number((/playFrom\(([\d.]+)\)/.exec(behaviour.command) || [])[1]) || 0; if (from) node.currentTime = from; node.play().catch(() => {}); }
    else if (/togglePause/i.test(behaviour.command)) { if (node.paused) node.play().catch(() => {}); else node.pause(); }
    else node.pause();
  }
  stopMedia() { for (const node of this.media.values()) { node.pause(); node.remove(); } this.media.clear(); }

  drawInk(strokes) {
    this.ink.replaceChildren(...strokes.map(stroke => {
      const line = this.host.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'path');
      line.setAttribute('d', inkPath(stroke.points));
      for (const [name, value] of Object.entries({ fill: 'none', stroke: stroke.color, 'stroke-width': stroke.width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-opacity': stroke.marker ? 0.45 : 1 })) line.setAttribute(name, value);
      return line;
    }));
  }
  showLaser(point) {
    this.laser.style.display = point ? 'block' : 'none';
    if (point) Object.assign(this.laser.style, { left: `${point.x}px`, top: `${point.y}px`, transform: `scale(${1 / (this.scale || 1)})` });
  }
  setCover(color, text = '') { Object.assign(this.cover.style, { display: color ? 'flex' : 'none', background: color || '' }); this.cover.textContent = text; }
  pointFrom(event) {
    const box = this.stage.getBoundingClientRect();
    return { x: (event.clientX - box.left) / this.scale, y: (event.clientY - box.top) / this.scale };
  }
}

// A smooth line through hand-drawn points.
export function inkPath(points) {
  if (points.length < 2) { const [x, y] = points[0] || [0, 0]; return `M${x} ${y}l0.01 0`; }
  let d = `M${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const [x, y] = points[index];
    const [nextX, nextY] = points[index + 1];
    d += `Q${x.toFixed(1)} ${y.toFixed(1)} ${((x + nextX) / 2).toFixed(1)} ${((y + nextY) / 2).toFixed(1)}`;
  }
  const last = points[points.length - 1];
  return `${d}L${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
}

export class SlideShow {
  constructor({ deck, media, renderer, onEnd = () => {}, notify = () => {} }) {
    Object.assign(this, { deck, media, renderer, onEnd, notify });
    this.reduced = globalThis.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)').matches : false;
    this.size = { width: deck.slideSize.width / 9525, height: deck.slideSize.height / 9525 };
    this.inkBySlide = new Map();
    this.tool = 'cursor';
    this.colour = INK_COLOURS[0];
    this.trail = [];
    this.timings = new Map();
    const settings = deck.presentationPart.relatedByType(REL.presProps);
    const showProperties = settings && settings.isXml ? settings.root.child('p:showPr') : null;
    this.loops = Boolean(showProperties && showProperties.flag('loop'));
    this.usesTimings = showProperties ? showProperties.flag('useTimings', true) : true;
  }

  get part() { return this.order[this.index]; }

  async start({ from = 0, presenter = false, rehearse = false } = {}) {
    const slides = this.deck.slides.map(slide => slide.part);
    const first = slides[from] || slides[0];
    this.order = slides.filter(part => part === first || !this.deck.isHiddenSlide(part));
    this.index = Math.max(0, this.order.indexOf(first));
    this.rehearse = rehearse;
    this.startedAt = performance.now();
    this.screens = [];
    this.disposers = [];
    this.root = document.createElement('div');
    this.root.className = 'show';
    this.root.tabIndex = -1;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Slide show');
    document.body.append(this.root);
    let audience = null;
    if (presenter) audience = await this.openAudience();
    if (audience) this.buildPresenter(audience);
    else {
      if (presenter) this.notify('The browser blocked the second window, so the show is on this screen. Allow pop-ups for this site to use presenter view.');
      this.buildSingle(document, this.root);
      if (this.root.requestFullscreen) this.root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
      this.listen(document, 'fullscreenchange', () => { if (!document.fullscreenElement && this.wasFull && !this.over) this.end(); this.wasFull = Boolean(document.fullscreenElement); this.fit(); });
    }
    this.listen(window, 'keydown', event => this.key(event), true);
    this.listen(window, 'resize', () => this.fit());
    this.root.focus();
    this.clock = setInterval(() => this.tick(), 500);
    this.wake();
    await this.go(this.index, { first: true });
  }
  listen(target, name, handler, capture = false) { target.addEventListener(name, handler, capture); this.disposers.push(() => target.removeEventListener(name, handler, capture)); }
  fit() { for (const screen of this.screens) screen.fit(); this.redrawInk(); }

  // ---- the audience's screen ----------------------------------------------------
  buildSingle(doc, root) {
    const host = doc.createElement('div');
    root.append(host);
    const screen = new Screen(this, host);
    this.screens.unshift(screen);
    this.main = screen;
    this.pointer(screen, root);
    const tools = doc.createElement('div');
    tools.className = 'show-tools';
    tools.innerHTML = `<button data-do="previous" title="Previous (←)" aria-label="Previous">${icon('chevron-left')}</button><span class="show-count"></span><button data-do="next" title="Next (→)" aria-label="Next">${icon('chevron-right')}</button>
      <button data-tool="pen" title="Pen (P)" aria-label="Pen">${icon('pen')}</button><button data-tool="marker" title="Highlighter (I)" aria-label="Highlighter">${icon('marker')}</button><button data-tool="laser" title="Laser pointer (L)" aria-label="Laser pointer">${icon('laser')}</button><button data-tool="eraser" title="Eraser (E erases all)" aria-label="Eraser">${icon('eraser')}</button>
      <span class="show-inks">${INK_COLOURS.map(color => `<button data-ink="${color}" style="background:${color}" aria-label="Ink ${color}"></button>`).join('')}</span>
      <button data-do="grid" title="All slides (G)" aria-label="All slides">${icon('sorter')}</button><button data-do="end" title="End show (Esc)" aria-label="End show">${icon('close')}</button>`;
    root.append(tools);
    this.bindButtons(tools);
    this.counters = [tools.querySelector('.show-count')];
    if (this.rehearse) { this.timer = doc.createElement('div'); this.timer.className = 'show-timer'; root.append(this.timer); }
    let idle = 0;
    const stir = () => { root.classList.remove('is-idle'); clearTimeout(idle); idle = setTimeout(() => { if (this.tool === 'cursor') root.classList.add('is-idle'); }, 2600); };
    root.addEventListener('pointermove', stir);
    stir();
  }
  bindButtons(holder) {
    holder.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      event.stopPropagation();
      const { do: action, tool, ink } = button.dataset;
      if (action) this[action]();
      if (tool) this.setTool(this.tool === tool ? 'cursor' : tool);
      if (ink) { this.colour = ink; this.syncTools(); }
      this.root.focus();
    });
    this.toolHolders = [...(this.toolHolders || []), holder];
    this.syncTools();
  }
  syncTools() {
    for (const holder of this.toolHolders || []) {
      for (const button of holder.querySelectorAll('[data-tool]')) button.setAttribute('aria-pressed', String(button.dataset.tool === this.tool));
      for (const button of holder.querySelectorAll('[data-ink]')) button.setAttribute('aria-pressed', String(button.dataset.ink === this.colour));
      for (const button of holder.querySelectorAll('[data-do=black]')) button.setAttribute('aria-pressed', String(this.covered === '#000'));
    }
    for (const node of [this.root, this.audienceRoot]) if (node) node.dataset.tool = this.tool;
  }
  setTool(tool) { this.tool = tool; if (tool !== 'laser') for (const screen of this.screens) screen.showLaser(null); this.syncTools(); }

  // Clicks, ink, laser and swipes on a screen.
  pointer(screen, root) {
    let stroke = null;
    let start = null;
    root.addEventListener('pointerdown', event => {
      if (event.target.closest('button') || event.target.closest('.show-grid') || event.button > 0) return;
      start = { x: event.clientX, y: event.clientY, time: event.timeStamp };
      if (this.tool === 'pen' || this.tool === 'marker') {
        const point = screen.pointFrom(event);
        stroke = { color: this.colour, width: this.tool === 'marker' ? 18 : 3.5, marker: this.tool === 'marker', points: [[point.x, point.y]] };
        this.strokes().push(stroke);
        this.redrawInk();
      }
      if (this.tool === 'eraser') this.eraseAt(screen.pointFrom(event));
      if (this.tool !== 'cursor' && root.setPointerCapture) { try { root.setPointerCapture(event.pointerId); } catch (error) { /* a pen that lifted already */ } }
    });
    root.addEventListener('pointermove', event => {
      const point = screen.pointFrom(event);
      if (this.tool === 'laser') for (const other of this.screens) other.showLaser(point);
      if (stroke) { for (const item of event.getCoalescedEvents ? event.getCoalescedEvents() : [event]) { const next = screen.pointFrom(item); stroke.points.push([next.x, next.y]); } this.redrawInk(); }
      if (start && this.tool === 'eraser') this.eraseAt(point);
    });
    root.addEventListener('pointerleave', () => { if (this.tool === 'laser') for (const other of this.screens) other.showLaser(null); });
    root.addEventListener('pointerup', event => {
      const begun = start;
      start = null;
      if (stroke) { stroke = null; return; }
      if (!begun || this.tool === 'eraser' || this.tool === 'pen' || this.tool === 'marker') return;
      const dx = event.clientX - begun.x;
      const dy = event.clientY - begun.y;
      if (event.pointerType === 'touch' && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) { if (dx < 0) this.next(); else this.previous(); return; }
      if (Math.hypot(dx, dy) > 8) return;
      this.clickAt(screen, event);
    });
    root.addEventListener('contextmenu', event => { event.preventDefault(); if (screen === this.main && !event.target.closest('.show-grid')) this.previous(); });
    root.addEventListener('wheel', event => { if (event.target.closest('.show-grid,.pv-notes') || Math.abs(event.deltaY) < 20) return; const now = Date.now(); if (now - (this.wheeled || 0) < 350) return; this.wheeled = now; if (event.deltaY > 0) this.next(); else this.previous(); }, { passive: true });
  }
  clickAt(screen, event) {
    if (this.covered) { this.uncover(); return; }
    if (this.over) { this.end(); return; }
    const { view } = screen;
    const doc = screen.host.ownerDocument;
    const target = doc.elementFromPoint(event.clientX, event.clientY) || event.target;
    let shape = view ? view.shapeAt(target) : null;
    const run = target.closest ? target.closest('.run.has-link') : null;
    if (shape && run) {
      const paragraph = paragraphsOf(shape.child('p:txBody') || shape)[Number(run.closest('.para').dataset.p)];
      const item = paragraph ? runsOf(paragraph)[Number(run.dataset.r)] : null;
      if (this.follow(readLink(view.part, runLinkNode(item && item.node)))) return;
    }
    while (shape) {
      if (this.follow(readLink(view.part, shapeLinkNode(shape)))) return;
      const id = shapeId(shape);
      let triggered = false;
      for (const other of this.screens) if (other.player && other.player.trigger(id)) triggered = true;
      if (triggered) return;
      const media = mediaOf(shape, view.part);
      if (media) { for (const other of this.screens) { const mine = other === screen ? shape : [...other.view.frames.keys()].find(item => shapeId(item) === id); const node = other.playerFor(mine); if (node) { if (node.paused) node.play().catch(() => {}); else node.pause(); } } return; }
      shape = view.frameOf(shape) ? [...view.frames.keys()].find(item => item.name === 'p:grpSp' && item.contains(shape) && item !== shape) : null;
    }
    if (event.pointerType === 'touch') { const box = screen.host.getBoundingClientRect(); if (event.clientX - box.left < box.width * 0.22) { this.previous(); return; } }
    this.next();
  }
  follow(link) {
    if (!link) return false;
    if (link.kind === 'web') { if (link.address) window.open(link.address, '_blank', 'noopener,noreferrer'); return true; }
    if (link.kind === 'slide') { this.jumpTo(link.part); return true; }
    if (link.to === 'next') this.go(this.index + 1);
    if (link.to === 'previous') this.go(this.index - 1);
    if (link.to === 'first') this.go(0);
    if (link.to === 'last') this.go(this.order.length - 1);
    if (link.to === 'end') this.end();
    if (link.to === 'back') { const before = this.trail.pop(); if (before) this.jumpTo(before, { remember: false }); }
    return true;
  }
  jumpTo(part, { remember = true } = {}) {
    if (!this.order.includes(part)) this.order.splice(this.index + 1, 0, part);
    this.go(this.order.indexOf(part), { remember });
  }

  // ---- moving through the show ----------------------------------------------------
  async go(index, { first = false, back = false, remember = true } = {}) {
    clearTimeout(this.advance);
    this.closeGrid();
    this.uncover();
    if (this.rehearse && !first && !back) this.recordTiming();
    if (index >= this.order.length) {
      if (this.loops) { this.go(0); return; }
      this.over = true;
      for (const screen of this.screens) { screen.stopMedia(); screen.setCover('#000', 'End of slide show. Click to leave.'); }
      this.updateLabels();
      return;
    }
    this.over = false;
    const part = this.order[clamp(index, 0, this.order.length - 1)];
    if (!first && remember && this.part !== part) this.trail.push(this.part);
    this.index = this.order.indexOf(part);
    this.slideStarted = performance.now();
    const transition = back ? null : readTransition(part.root);
    this.updateLabels();
    const results = await Promise.all(this.screens.map(screen => screen.display(part, { transition: screen === this.main ? transition : null })));
    if (!results[0] || this.part !== part) return;
    this.redrawInk();
    if (back) for (const screen of this.screens) screen.player.showEverything();
    else for (const screen of this.screens) if (screen.player.startsAlone) screen.player.next();
    if (transition && transition.after !== null && this.usesTimings && !this.rehearse) this.armAdvance(Math.max(0, transition.after - (performance.now() - this.slideStarted)));
    this.prepareNext();
  }
  armAdvance(wait) {
    clearTimeout(this.advance);
    this.advance = setTimeout(() => {
      const { player } = this.main;
      if (player && player.running) { this.armAdvance(120); return; }
      if (player && player.position < player.steps.length) { for (const screen of this.screens) screen.player.next(); this.armAdvance(120); return; }
      this.go(this.index + 1);
    }, wait);
  }
  next() {
    if (this.covered) { this.uncover(); return; }
    if (this.over) { this.end(); return; }
    if (this.main.player && this.main.player.hasNext) { for (const screen of this.screens) if (screen.player) screen.player.next(); this.updateLabels(); return; }
    this.go(this.index + 1);
  }
  previous() {
    if (this.covered) { this.uncover(); return; }
    if (this.over) { this.over = false; this.go(this.order.length - 1, { back: true }); return; }
    if (this.main.player && (this.main.player.position > (this.main.player.steps[0] && this.main.player.steps[0].automatic ? 1 : 0) || this.main.player.running)) { for (const screen of this.screens) if (screen.player) screen.player.previous(); this.updateLabels(); return; }
    if (this.index > 0) this.go(this.index - 1, { back: true });
  }
  black() { if (this.covered === '#000') this.uncover(); else this.coverWith('#000'); }
  white() { if (this.covered === '#fff') this.uncover(); else this.coverWith('#fff'); }
  coverWith(color) { this.covered = color; for (const screen of this.screens) if (screen === this.main) screen.setCover(color); this.syncTools(); }
  uncover() { if (!this.covered && !this.over) { for (const screen of this.screens) screen.setCover(null); return; } if (!this.over) { this.covered = null; for (const screen of this.screens) screen.setCover(null); } else this.covered = null; if (this.over === false) for (const screen of this.screens) screen.setCover(null); this.syncTools(); }

  key(event) {
    const { key } = event;
    const command = event.metaKey || event.ctrlKey;
    const handled = () => { event.preventDefault(); event.stopImmediatePropagation(); };
    if (command && key.toLowerCase() === 'p') { this.setTool(this.tool === 'pen' ? 'cursor' : 'pen'); handled(); return; }
    if (command && key.toLowerCase() === 'l') { this.setTool(this.tool === 'laser' ? 'cursor' : 'laser'); handled(); return; }
    if (command || event.altKey) return;
    if (/^\d$/.test(key)) { this.typed = `${this.typed || ''}${key}`.slice(-4); this.showJump(this.typed); handled(); return; }
    if (key === 'Enter' && this.typed) { const number = Number(this.typed); this.typed = ''; this.showJump(null); const slide = this.deck.slides[number - 1]; if (slide) this.jumpTo(slide.part); handled(); return; }
    const actions = {
      ArrowRight: 'next', ArrowDown: 'next', ' ': 'next', Enter: 'next', PageDown: 'next', n: 'next', N: 'next', ArrowLeft: 'previous', ArrowUp: 'previous', Backspace: 'previous', PageUp: 'previous',
      b: 'black', B: 'black', '.': 'black', w: 'white', W: 'white', ',': 'white', g: 'grid', G: 'grid', '-': 'grid', Escape: 'escape', Home: 'toFirst', End: 'toLast', e: 'eraseAll', E: 'eraseAll',
    };
    const tools = { p: 'pen', P: 'pen', l: 'laser', L: 'laser', i: 'marker', I: 'marker', a: 'cursor', A: 'cursor' };
    if (tools[key]) { this.setTool(this.tool === tools[key] ? 'cursor' : tools[key]); handled(); return; }
    if (actions[key]) { handled(); this[actions[key]](); return; }
    if (key !== 'Tab') event.stopImmediatePropagation();
  }
  escape() { if (this.gridNode) { this.closeGrid(); return; } if (this.tool !== 'cursor') { this.setTool('cursor'); return; } this.end(); }
  toFirst() { this.go(0); }
  toLast() { this.go(this.order.length - 1); }
  showJump(text) {
    if (this.jumpNode) this.jumpNode.remove();
    this.jumpNode = null;
    if (!text) return;
    this.jumpNode = document.createElement('div');
    this.jumpNode.className = 'show-jump';
    this.jumpNode.textContent = `Go to slide ${text}, press Return`;
    this.root.append(this.jumpNode);
    clearTimeout(this.jumpTimer);
    this.jumpTimer = setTimeout(() => { this.typed = ''; this.showJump(null); }, 2500);
  }

  grid() {
    if (this.gridNode) { this.closeGrid(); return; }
    const holder = document.createElement('div');
    holder.className = 'show-grid';
    this.deck.slides.forEach((slide, index) => {
      const button = document.createElement('button');
      button.setAttribute('aria-current', String(slide.part === this.part));
      const thumb = document.createElement('div');
      thumb.className = 'thumb';
      const view = this.renderer.render(slide.part, 'thumb');
      const scale = 210 / view.width;
      thumb.style.cssText = `width:210px;height:${view.height * scale}px`;
      view.element.style.transform = `scale(${scale})`;
      view.element.style.transformOrigin = '0 0';
      thumb.append(view.element);
      const label = document.createElement('span');
      label.textContent = `${index + 1}${this.deck.isHiddenSlide(slide.part) ? ' (hidden)' : ''}`;
      button.append(thumb, label);
      button.addEventListener('click', event => { event.stopPropagation(); this.jumpTo(slide.part); });
      holder.append(button);
      queueMicrotask(() => finishLayout(view.element));
    });
    this.gridNode = holder;
    this.root.append(holder);
  }
  closeGrid() { if (this.gridNode) this.gridNode.remove(); this.gridNode = null; }

  // ---- ink ------------------------------------------------------------------------
  strokes() { if (!this.inkBySlide.has(this.part)) this.inkBySlide.set(this.part, []); return this.inkBySlide.get(this.part); }
  redrawInk() { if (this.order) for (const screen of this.screens) screen.drawInk(this.inkBySlide.get(this.part) || []); }
  eraseAt(point) {
    const strokes = this.strokes();
    const kept = strokes.filter(stroke => !stroke.points.some(([x, y]) => Math.hypot(x - point.x, y - point.y) < 14 + stroke.width / 2));
    if (kept.length !== strokes.length) { this.inkBySlide.set(this.part, kept); this.redrawInk(); }
  }
  eraseAll() { this.inkBySlide.set(this.part, []); this.redrawInk(); }

  // ---- presenter view -----------------------------------------------------------------
  async openAudience() {
    let features = 'popup,width=1100,height=660';
    if ('getScreenDetails' in window && window.screen.isExtended) {
      try {
        const details = await window.getScreenDetails();
        const other = details.screens.find(item => item !== details.currentScreen);
        if (other) features = `popup,left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`;
      } catch (error) { /* the person said no: the window opens here and can be dragged */ }
    }
    let audience = null;
    try { audience = window.open('', 'polymath-slides-audience', features); } catch (error) { audience = null; }
    if (!audience || audience.closed) return null;
    const doc = audience.document;
    doc.title = 'Slide show';
    doc.head.innerHTML = '';
    for (const link of document.querySelectorAll('link[rel=stylesheet]')) { const copy = doc.createElement('link'); copy.rel = 'stylesheet'; copy.href = link.href; doc.head.append(copy); }
    const style = doc.createElement('style');
    style.textContent = `html,body{margin:0;height:100%;background:#000}${SLIDE_CSS}${SHOW_CSS}`;
    doc.head.append(style);
    doc.body.innerHTML = '';
    this.audience = audience;
    return audience;
  }
  buildPresenter(audience) {
    const doc = audience.document;
    const root = doc.createElement('div');
    root.className = 'show is-idle';
    doc.body.append(root);
    this.audienceRoot = root;
    const host = doc.createElement('div');
    root.append(host);
    this.main = new Screen(this, host);
    this.pointer(this.main, root);
    const hint = doc.createElement('div');
    hint.className = 'show-timer';
    hint.textContent = 'Drag this window to the big screen, then click it to fill the screen.';
    root.append(hint);
    root.addEventListener('pointerdown', event => { if (!doc.fullscreenElement && root.requestFullscreen) { event.stopImmediatePropagation(); root.requestFullscreen().catch(() => {}); } hint.remove(); }, true);
    this.listen(audience, 'keydown', event => this.key(event), true);
    this.listen(audience, 'resize', () => this.fit());
    this.listen(audience, 'pagehide', () => { if (!this.ended) this.end(); });
    this.listen(window, 'pagehide', () => audience.close());

    this.root.innerHTML = `<div class="pv"><div class="pv-head"><div class="pv-clock">0:00</div><button data-do="pauseClock" title="Pause the timer" aria-label="Pause the timer">${icon('stopwatch')}</button><button data-do="resetClock" title="Start the timer again" aria-label="Start the timer again">${icon('reset')}</button><span class="spacer"></span><span class="pv-time"></span></div>
      <div class="pv-now"></div><div class="pv-side"><div><div class="pv-label">Next</div><div class="pv-next" style="--ratio:${this.size.width}/${this.size.height}"></div></div><div class="pv-notes" tabindex="0"></div></div>
      <div class="pv-foot"><button class="wide" data-do="previous">${icon('chevron-left')} Previous</button><span class="show-count"></span><button class="wide" data-do="next">Next ${icon('chevron-right')}</button>
      <button data-tool="pen" title="Pen (P)" aria-label="Pen">${icon('pen')}</button><button data-tool="marker" title="Highlighter (I)" aria-label="Highlighter">${icon('marker')}</button><button data-tool="laser" title="Laser pointer (L)" aria-label="Laser pointer">${icon('laser')}</button><button data-tool="eraser" title="Eraser" aria-label="Eraser">${icon('eraser')}</button>
      <span class="show-inks">${INK_COLOURS.map(color => `<button data-ink="${color}" style="background:${color}" aria-label="Ink ${color}"></button>`).join('')}</span>
      <button data-do="grid" title="All slides (G)" aria-label="All slides">${icon('sorter')}</button><button data-do="black" title="Black screen (B)" aria-label="Black screen">${icon('hide')}</button><button data-do="biggerNotes" title="Bigger notes" aria-label="Bigger notes">${icon('font-up')}</button><button data-do="smallerNotes" title="Smaller notes" aria-label="Smaller notes">${icon('font-down')}</button><button class="wide end" data-do="end">End show</button></div></div>`;
    const preview = new Screen(this, this.root.querySelector('.pv-now'), { silent: true });
    preview.host.style.position = 'relative';
    this.pointer(preview, preview.host);
    this.screens = [this.main, preview];
    this.nextHost = this.root.querySelector('.pv-next');
    this.bindButtons(this.root.querySelector('.pv-foot'));
    this.root.querySelector('.pv-head').addEventListener('click', event => { const button = event.target.closest('button'); if (button) this[button.dataset.do](); });
    this.counters = [this.root.querySelector('.show-count')];
    this.noteSize = 17;
    this.sizeNotes();
  }
  biggerNotes() { this.noteSize = Math.min(40, this.noteSize + 2); this.sizeNotes(); }
  smallerNotes() { this.noteSize = Math.max(11, this.noteSize - 2); this.sizeNotes(); }
  sizeNotes() { this.root.querySelector('.pv-notes').style.fontSize = `${this.noteSize}px`; }
  pauseClock() { if (this.pausedAt) { this.startedAt += performance.now() - this.pausedAt; this.pausedAt = 0; } else this.pausedAt = performance.now(); }
  resetClock() { this.startedAt = performance.now(); this.pausedAt = 0; this.tick(); }
  prepareNext() {
    if (!this.nextHost) return;
    const part = this.order[this.index + 1];
    this.nextHost.replaceChildren();
    if (!part) { this.nextHost.innerHTML = '<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#a9b4c0">End of slide show</div>'; return; }
    const view = this.renderer.render(part, 'thumb');
    const scale = this.nextHost.clientWidth / view.width;
    view.element.style.transform = `scale(${scale})`;
    view.element.style.transformOrigin = '0 0';
    this.nextHost.append(view.element);
    finishLayout(view.element);
  }
  updateLabels() {
    const number = this.deck.indexOf(this.part) + 1;
    for (const node of this.counters || []) node.textContent = `${number} / ${this.deck.slides.length}`;
    const notes = this.root.querySelector('.pv-notes');
    if (notes) { const text = this.deck.notesText(this.part); if (notes.textContent !== text) { notes.textContent = text || 'No notes on this slide.'; notes.scrollTop = 0; } }
  }
  tick() {
    const elapsed = Math.floor(((this.pausedAt || performance.now()) - this.startedAt) / 1000);
    const text = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;
    const clock = this.root.querySelector('.pv-clock');
    if (clock) clock.textContent = text;
    const now = this.root.querySelector('.pv-time');
    if (now) now.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (this.timer) { const here = Math.floor((performance.now() - this.slideStarted) / 1000); this.timer.textContent = `This slide ${Math.floor(here / 60)}:${String(here % 60).padStart(2, '0')}   Total ${text}`; }
  }
  recordTiming() { if (this.part && this.slideStarted) this.timings.set(this.part, (this.timings.get(this.part) || 0) + performance.now() - this.slideStarted); }
  async wake() { try { this.wakeLock = await navigator.wakeLock.request('screen'); } catch (error) { this.wakeLock = null; } }

  end() {
    if (this.ended) return;
    this.ended = true;
    if (this.rehearse && !this.over) this.recordTiming();
    clearTimeout(this.advance);
    clearInterval(this.clock);
    for (const screen of this.screens) { if (screen.player) screen.player.dispose(); screen.stopMedia(); }
    for (const dispose of this.disposers) dispose();
    if (this.wakeLock) this.wakeLock.release().catch(() => {});
    if (this.audience && !this.audience.closed) this.audience.close();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    this.root.remove();
    const ink = [...this.inkBySlide].filter(([, strokes]) => strokes.length);
    this.onEnd({ part: this.part, ink, timings: this.rehearse ? this.timings : null });
  }
}
