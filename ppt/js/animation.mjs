// Polymath Slides: animations.
//
// PowerPoint stores an animation as a tree of small instructions ("move ppt_y from
// 1+#ppt_h/2 to #ppt_y over 500 ms"). The player carries out those instructions
// themselves, so an effect made in PowerPoint plays the way it was made even if
// this app has no name for it. The builder writes the same instructions back.

import { element, fragment } from './xml.mjs';
import { ORDER } from './schema.mjs';
import { shapesIn, shapeId, chosenAlternative } from './deck.mjs';
import { clamp } from './units.mjs';

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------
const delayOf = node => {
  const list = node.child('p:stCondLst');
  const condition = list ? list.all('p:cond').find(item => /^\d+$/.test(item.get('delay', ''))) : null;
  return condition ? condition.number('delay') : 0;
};
const childrenOf = cTn => { const list = cTn ? cTn.child('p:childTnLst') : null; return list ? list.elements : []; };

export function timingRoot(root) {
  const direct = root.child('p:timing');
  if (direct) return direct;
  for (const holder of root.all('mc:AlternateContent')) {
    const chosen = chosenAlternative(holder);
    if (chosen && chosen.child('p:timing')) return chosen.child('p:timing');
  }
  return null;
}
function sequences(root) {
  const timing = timingRoot(root);
  const top = timing ? timing.path('p:tnLst/p:par/p:cTn') : null;
  const found = { timing, main: null, interactive: [], media: [] };
  for (const node of childrenOf(top)) {
    if (node.name === 'p:seq') {
      const cTn = node.child('p:cTn');
      if (cTn && cTn.get('nodeType') === 'interactiveSeq') found.interactive.push({ node, cTn });
      else if (cTn && !found.main) found.main = { node, cTn };
    } else if (node.name === 'p:video' || node.name === 'p:audio') found.media.push(node);
  }
  return found;
}

function targetOf(node) {
  const target = node ? node.descendant('p:spTgt') : null;
  if (!target) return null;
  const range = target.path('p:txEl/p:pRg');
  return { shapeId: target.number('spid'), first: range ? range.number('st') : null, last: range ? range.number('end') : null, background: Boolean(target.child('p:bg')) };
}

// Every effect in the order it plays:
//   { node, shapeId, first, last, presetId, presetClass, subtype, trigger, delay, duration, step }
export function readEffects(root) {
  const { main } = sequences(root);
  const effects = [];
  if (!main) return effects;
  childrenOf(main.cTn).forEach((click, step) => {
    for (const group of childrenOf(click.child('p:cTn'))) {
      const groupTime = group.child('p:cTn');
      for (const node of childrenOf(groupTime)) {
        const cTn = node.child('p:cTn');
        if (!cTn) continue;
        effects.push(describeEffect(node, cTn, step));
      }
    }
  });
  return effects;
}
function describeEffect(node, cTn, step) {
  const target = targetOf(node) || { shapeId: 0, first: null, last: null };
  const type = cTn.get('nodeType', 'clickEffect');
  return {
    node, cTn, step, ...target, presetId: cTn.number('presetID', 0), presetClass: cTn.get('presetClass', ''), subtype: cTn.number('presetSubtype', 0),
    trigger: type.startsWith('with') ? 'with' : type.startsWith('after') ? 'after' : 'click', delay: delayOf(cTn), duration: effectDuration(cTn), repeat: cTn.get('repeatCount'),
  };
}
function behaviourTimes(cTn) {
  const times = [];
  for (const node of cTn.descendants('p:cTn')) {
    const duration = node.get('dur');
    if (duration && /^\d+$/.test(duration)) times.push({ node, start: delayOf(node), duration: Number(duration) });
  }
  return times;
}
export function effectDuration(cTn) {
  return Math.max(0, ...behaviourTimes(cTn).filter(time => time.duration > 1).map(time => time.start + time.duration * (time.node.flag('autoRev') ? 2 : 1)));
}

export const EFFECT_NAMES = {
  entr: { 1: 'Appear', 2: 'Fly In', 3: 'Blinds', 4: 'Box', 5: 'Checkerboard', 6: 'Circle', 7: 'Crawl In', 8: 'Diamond', 9: 'Dissolve In', 10: 'Fade', 12: 'Peek In', 13: 'Plus', 14: 'Random Bars', 15: 'Spiral In', 16: 'Split', 17: 'Stretch', 18: 'Strips', 19: 'Swivel', 20: 'Wedge', 21: 'Wheel', 22: 'Wipe', 23: 'Zoom', 25: 'Boomerang', 26: 'Bounce', 27: 'Colour Typewriter', 28: 'Credits', 30: 'Float', 31: 'Grow & Turn', 34: 'Light Speed', 35: 'Pinwheel', 37: 'Rise Up', 38: 'Swish', 41: 'Unfold', 42: 'Float In', 45: 'Swivel', 47: 'Descend', 49: 'Spinner', 50: 'Ease In', 53: 'Zoom', 55: 'Expand', 56: 'Flip' },
  exit: { 1: 'Disappear', 2: 'Fly Out', 3: 'Blinds', 4: 'Box', 5: 'Checkerboard', 6: 'Circle', 8: 'Diamond', 9: 'Dissolve Out', 10: 'Fade', 12: 'Peek Out', 14: 'Random Bars', 16: 'Split', 18: 'Strips', 20: 'Wedge', 21: 'Wheel', 22: 'Wipe', 23: 'Zoom', 26: 'Bounce', 31: 'Shrink & Turn', 37: 'Sink Down', 42: 'Float Out', 45: 'Swivel', 47: 'Ascend', 53: 'Zoom', 55: 'Contract' },
  emph: { 1: 'Fill Colour', 3: 'Font Colour', 6: 'Grow/Shrink', 7: 'Line Colour', 8: 'Spin', 9: 'Transparency', 10: 'Bold Flash', 14: 'Blast', 15: 'Bold Reveal', 19: 'Colour Pulse', 21: 'Complementary Colour', 24: 'Darken', 25: 'Desaturate', 26: 'Pulse', 27: 'Colour Pulse', 28: 'Grow With Colour', 30: 'Lighten', 32: 'Teeter', 34: 'Wave', 35: 'Blink', 36: 'Shimmer' },
  path: { 0: 'Custom Path', 1: 'Circle', 35: 'Left', 42: 'Down', 49: 'Diagonal', 56: 'Diagonal Up', 63: 'Right', 64: 'Up' },
  mediacall: { 1: 'Play', 2: 'Play', 3: 'Pause' },
};
export function effectName(effect) {
  const names = EFFECT_NAMES[effect.presetClass] || {};
  return names[effect.presetId] || { entr: 'Entrance', exit: 'Exit', emph: 'Emphasis', path: 'Motion Path', mediacall: 'Media' }[effect.presetClass] || 'Effect';
}

// ---------------------------------------------------------------------------
// Playing
// ---------------------------------------------------------------------------
// Small sums such as "1+#ppt_w/2" or "#ppt_y-sin(pi*$)/3".
const FUNCTIONS = { abs: Math.abs, acos: Math.acos, asin: Math.asin, atan: Math.atan, ceil: Math.ceil, cos: Math.cos, cosh: Math.cosh, deg: value => value * 180 / Math.PI, exp: Math.exp, floor: Math.floor, ln: Math.log, max: Math.max, min: Math.min, rad: value => value * Math.PI / 180, rand: () => Math.random(), sin: Math.sin, sinh: Math.sinh, sqrt: Math.sqrt, tan: Math.tan, tanh: Math.tanh };
export function evaluateExpression(source, variables) {
  const tokens = String(source).toLowerCase().match(/#?ppt_[xywhrc]|\d*\.?\d+(?:e[+-]?\d+)?|[a-z]+|\$|[-+*/^%(),]/g) || [];
  let position = 0;
  const peek = () => tokens[position];
  const primary = () => {
    const token = tokens[position];
    position += 1;
    if (token === undefined) return 0;
    if (token === '-') return -primary();
    if (token === '+') return primary();
    if (token === '(') { const inside = sum(); position += 1; return inside; }
    if (token === '$') return variables.$ || 0;
    if (/^#?ppt_/.test(token)) return variables[token.replace('#', '')] || 0;
    if (token === 'pi') return Math.PI;
    if (token === 'e') return Math.E;
    if (FUNCTIONS[token]) {
      const values = [];
      if (peek() === '(') { position += 1; while (peek() !== ')' && peek() !== undefined) { values.push(sum()); if (peek() === ',') position += 1; } position += 1; }
      return FUNCTIONS[token](...values);
    }
    return Number(token) || 0;
  };
  const power = () => { let left = primary(); while (peek() === '^') { position += 1; left **= primary(); } return left; };
  const product = () => { let left = power(); while (peek() === '*' || peek() === '/' || peek() === '%') { const sign = tokens[position]; position += 1; const right = power(); left = sign === '*' ? left * right : sign === '/' ? left / (right || 1e-9) : left % right; } return left; };
  const sum = () => { let left = product(); while (peek() === '+' || peek() === '-') { const sign = tokens[position]; position += 1; const right = product(); left = sign === '+' ? left + right : left - right; } return left; };
  return sum();
}

const readValue = node => {
  const holder = node ? node.child('p:val') || node : null;
  const inner = holder ? holder.elements[0] : null;
  if (!inner) return null;
  if (inner.name === 'p:clrVal') return inner;
  return inner.get('val');
};
function readFilterCurve(text) {
  if (!text) return null;
  const points = text.split(';').map(pair => pair.split(',').map(Number)).filter(pair => pair.length === 2 && pair.every(Number.isFinite));
  return points.length > 1 ? points : null;
}

// Flattens a branch of the tree into behaviours with absolute start times.
function collectBehaviours(node, start, output, inherited = {}) {
  const cTn = node.child('p:cTn');
  if (node.name === 'p:par' || node.name === 'p:seq' || node.name === 'p:excl') {
    if (!cTn) return;
    const begin = start + delayOf(cTn);
    const repeat = cTn.has('repeatCount') ? (cTn.get('repeatCount') === 'indefinite' ? Infinity : cTn.number('repeatCount') / 1000) : inherited.repeat;
    for (const child of childrenOf(cTn)) collectBehaviours(child, begin, output, { ...inherited, repeat, presetClass: cTn.get('presetClass', inherited.presetClass) });
    return;
  }
  const common = node.child('p:cBhvr');
  if (!common) return;
  const time = common.child('p:cTn');
  const target = targetOf(common);
  if (!time || !target) return;
  const duration = time.get('dur') === 'indefinite' ? 1 : time.number('dur', 1);
  const names = common.child('p:attrNameLst') ? common.child('p:attrNameLst').all('p:attrName').map(item => item.textContent) : [];
  const behaviour = {
    kind: { 'p:set': 'set', 'p:anim': 'anim', 'p:animEffect': 'effect', 'p:animScale': 'scale', 'p:animRot': 'rotate', 'p:animMotion': 'motion', 'p:animClr': 'color', 'p:cmd': 'command' }[node.name], node, target, attribute: names[0] || '',
    start: start + delayOf(time), duration, accel: time.number('accel') / 100000, decel: time.number('decel') / 100000, reverse: time.flag('autoRev'), curve: readFilterCurve(time.get('tmFilter')),
    repeat: time.has('repeatCount') ? (time.get('repeatCount') === 'indefinite' ? Infinity : time.number('repeatCount') / 1000) : inherited.repeat || 1, hold: time.get('fill') !== 'remove', presetClass: inherited.presetClass,
  };
  if (!behaviour.kind) return;
  if (behaviour.kind === 'set') behaviour.value = readValue(node.child('p:to'));
  if (behaviour.kind === 'anim') {
    const list = node.child('p:tavLst');
    behaviour.keyframes = (list ? list.all('p:tav') : []).map(item => ({ time: item.get('tm') === 'indefinite' ? 1 : item.number('tm') / 100000, value: readValue(item), formula: item.get('fmla') }));
    if (!behaviour.keyframes.length) {
      const from = node.get('from');
      const to = node.get('to');
      const by = node.get('by');
      behaviour.keyframes = [{ time: 0, value: from === null ? '#base' : from }, { time: 1, value: to === null ? (by === null ? '#base' : `#base+${by}`) : to }];
    }
    behaviour.discrete = node.get('calcmode') === 'discrete';
  }
  if (behaviour.kind === 'effect') { behaviour.filter = (node.get('filter', 'fade') || 'fade').split(';')[0]; behaviour.outward = node.get('transition') === 'out'; behaviour.properties = node.get('prLst'); }
  if (behaviour.kind === 'scale') {
    const read = name => { const item = node.child(name); return item ? { x: item.number('x', 100000) / 100000, y: item.number('y', 100000) / 100000 } : null; };
    behaviour.from = read('p:from'); behaviour.to = read('p:to'); behaviour.by = read('p:by');
  }
  if (behaviour.kind === 'rotate') { behaviour.by = node.number('by') / 60000; behaviour.from = node.has('from') ? node.number('from') / 60000 : 0; if (node.has('to')) behaviour.by = node.number('to') / 60000 - behaviour.from; }
  if (behaviour.kind === 'motion') behaviour.path = node.get('path', '');
  if (behaviour.kind === 'color') behaviour.to = node.child('p:to');
  if (behaviour.kind === 'command') behaviour.command = node.get('cmd', '');
  output.push(behaviour);
}

const keyOf = target => (target.first === null ? `${target.shapeId}` : `${target.shapeId}:${target.first}`);

// Plays the animations of one drawn slide (a SlideView in 'show' mode).
export class AnimationPlayer {
  constructor(view, { onCommand = null } = {}) {
    this.view = view;
    this.onCommand = onCommand;
    this.steps = [];
    this.triggers = [];
    this.position = 0;          // steps finished
    this.running = null;
    this.targets = new Map();
    this.base = new Map();      // state at the end of every finished step
    const found = sequences(view.part.root);
    if (found.main) for (const click of childrenOf(found.main.cTn)) this.steps.push(this.buildStep(click));
    for (const { node, cTn } of found.interactive) {
      const condition = node.descendant('p:spTgt');
      const steps = childrenOf(cTn).map(click => this.buildStep(click));
      const source = cTn.path('p:stCondLst') ? cTn.child('p:stCondLst').descendant('p:spTgt') : null;
      const holder = source || condition;
      if (holder) this.triggers.push({ shapeId: holder.number('spid'), steps, position: 0 });
    }
    this.prepare();
  }

  buildStep(click) {
    const behaviours = [];
    collectBehaviours(click, 0, behaviours);
    const cTn = click.child('p:cTn');
    const automatic = Boolean(cTn && cTn.child('p:stCondLst') && cTn.child('p:stCondLst').all('p:cond').some(item => item.get('evt') === 'onBegin'));
    const duration = Math.max(0, ...behaviours.map(item => item.start + item.duration * (item.reverse ? 2 : 1) * (Number.isFinite(item.repeat) ? item.repeat : 1)));
    return { behaviours, duration, automatic };
  }

  // The page elements a behaviour moves.
  elementsFor(target) {
    const key = keyOf(target);
    if (this.targets.has(key)) return this.targets.get(key);
    const { view } = this;
    const node = [...view.frames.keys()].find(shape => shapeId(shape) === target.shapeId);
    const element_ = node ? view.elementOf(node) : null;
    let elements = [];
    if (element_) {
      if (target.first !== null) elements = [...element_.querySelectorAll('.para')].filter(item => Number(item.dataset.p) >= target.first && Number(item.dataset.p) <= target.last);
      else elements = [element_];
    }
    const { width, height } = view;
    const info = {
      key, elements,
      rest: elements.map(item => {
        const isShape = item === element_;
        const frame = isShape ? view.frameOf(node) : null;
        const box = isShape ? { x: frame.x, y: frame.y, width: frame.width, height: frame.height } : paragraphBox(item, view.element);
        return { x: (box.x + box.width / 2) / width, y: (box.y + box.height / 2) / height, w: Math.max(box.width, 1) / width, h: Math.max(box.height, 1) / height, transform: item.style.transform, opacity: item.style.opacity || '1' };
      }),
    };
    this.targets.set(key, info);
    return info;
  }

  // Everything that is going to arrive starts out of sight.
  prepare() {
    const first = new Map();
    for (const step of [...this.steps, ...this.triggers.flatMap(item => item.steps)]) {
      for (const behaviour of step.behaviours) {
        const info = this.elementsFor(behaviour.target);
        if (!first.has(info.key)) first.set(info.key, behaviour);
      }
    }
    this.initial = new Map();
    for (const [key, behaviour] of first) this.initial.set(key, { visible: !(behaviour.presetClass === 'entr') });
    this.base = cloneStates(this.initial);
    this.paint(this.base);
  }

  get hasNext() { return this.position < this.steps.length || Boolean(this.running); }
  get startsAlone() { return this.position === 0 && this.steps.length > 0 && this.steps[0].automatic; }

  // Runs the next step. If one is still running it is finished first.
  next() {
    if (this.running) { this.finish(); return true; }
    if (this.position >= this.steps.length) return false;
    this.play(this.steps[this.position], () => { this.position += 1; });
    return true;
  }
  trigger(id) {
    const item = this.triggers.find(entry => entry.shapeId === id);
    if (!item || !item.steps.length) return false;
    if (this.running) this.finish();
    this.play(item.steps[item.position % item.steps.length], () => { item.position += 1; });
    return true;
  }
  play(step, done) {
    const started = performance.now();
    const fired = new Set();
    const run = { step, done, frame: 0 };
    this.running = run;
    const tick = now => {
      if (this.running !== run) return;
      const elapsed = now - started;
      for (const behaviour of step.behaviours) if (behaviour.kind === 'command' && elapsed >= behaviour.start && !fired.has(behaviour)) { fired.add(behaviour); if (this.onCommand) this.onCommand(behaviour); }
      if (elapsed >= step.duration) { this.finish(); return; }
      const states = cloneStates(this.base);
      for (const behaviour of step.behaviours) this.apply(states, behaviour, elapsed);
      this.paint(states);
      run.frame = requestAnimationFrame(tick);
    };
    run.frame = requestAnimationFrame(tick);
    run.fired = fired;
  }
  finish() {
    const run = this.running;
    if (!run) return;
    cancelAnimationFrame(run.frame);
    this.running = null;
    for (const behaviour of run.step.behaviours) if (behaviour.kind === 'command' && !run.fired.has(behaviour) && this.onCommand) this.onCommand(behaviour);
    for (const behaviour of run.step.behaviours) this.apply(this.base, behaviour, Infinity);
    this.paint(this.base);
    run.done();
  }
  // Back to how the slide looked before the last step.
  previous() {
    if (this.running) { cancelAnimationFrame(this.running.frame); this.running = null; this.rewindTo(this.position); return true; }
    if (this.position === 0) return false;
    this.rewindTo(this.position - 1);
    return true;
  }
  rewindTo(position) {
    this.position = clamp(position, 0, this.steps.length);
    this.base = cloneStates(this.initial);
    for (const step of this.steps.slice(0, this.position)) for (const behaviour of step.behaviours) this.apply(this.base, behaviour, Infinity);
    this.paint(this.base);
  }
  showEverything() { this.rewindTo(this.steps.length); }

  apply(states, behaviour, elapsed) {
    const local = elapsed - behaviour.start;
    if (local < 0) return;
    const info = this.elementsFor(behaviour.target);
    const state = states.get(info.key) || {};
    states.set(info.key, state);
    const cycle = behaviour.duration * (behaviour.reverse ? 2 : 1);
    const ended = local >= cycle * (Number.isFinite(behaviour.repeat) ? behaviour.repeat : 1) || elapsed === Infinity;
    let progress;
    if (ended) {
      if (!behaviour.hold && behaviour.kind !== 'effect') return;
      progress = behaviour.reverse ? 0 : 1;
    } else {
      const within = (local % cycle) / behaviour.duration;
      progress = within > 1 ? 2 - within : within;
    }
    progress = ease(progress, behaviour);
    switch (behaviour.kind) {
      case 'set': this.applySet(state, behaviour); break;
      case 'anim': this.applyAnimation(state, behaviour, progress, info); break;
      case 'effect': {
        const shown = behaviour.outward ? 1 - progress : progress;
        if (behaviour.filter === 'image') { const match = /opacity:\s*([\d.]+)/.exec(behaviour.properties || ''); if (match) state.opacity = 1 + (Number(match[1]) - 1) * (ended ? 1 : progress); break; }
        if (behaviour.curve && ended) { state.reveal = null; break; }
        state.reveal = shown >= 1 ? null : { filter: behaviour.filter, amount: shown };
        break;
      }
      case 'scale': {
        const from = behaviour.from || { x: 1, y: 1 };
        const to = behaviour.to || (behaviour.by ? { x: from.x * behaviour.by.x, y: from.y * behaviour.by.y } : from);
        const before = state.scaleBase || { x: 1, y: 1 };
        state.scale = { x: before.x * (from.x + (to.x - from.x) * progress), y: before.y * (from.y + (to.y - from.y) * progress) };
        if (ended && elapsed === Infinity) state.scaleBase = state.scale;
        break;
      }
      case 'rotate': {
        const before = state.turnBase || 0;
        state.turn = before + behaviour.from + behaviour.by * progress;
        if (ended) state.turnBase = state.turn;
        break;
      }
      case 'motion': {
        const point = this.pointOnPath(behaviour, progress);
        const before = state.moveBase || { x: 0, y: 0 };
        state.move = { x: before.x + point.x, y: before.y + point.y };
        if (ended && elapsed === Infinity) state.moveBase = state.move;
        break;
      }
      case 'color': {
        const color = this.view.context.colors.resolve(behaviour.to);
        if (color) state.tint = { attribute: behaviour.attribute, color, amount: progress };
        break;
      }
      default: break;
    }
  }
  applySet(state, behaviour) {
    if (/visibility/.test(behaviour.attribute)) state.visible = behaviour.value !== 'hidden';
    else if (/opacity/.test(behaviour.attribute)) state.opacity = Number(behaviour.value);
  }
  applyAnimation(state, behaviour, progress, info) {
    const { keyframes } = behaviour;
    if (!keyframes.length) return;
    const rest = info.rest[0] || { x: 0.5, y: 0.5, w: 0.1, h: 0.1 };
    const variables = { ppt_x: rest.x, ppt_y: rest.y, ppt_w: rest.w, ppt_h: rest.h, ppt_r: 0, ppt_c: 0 };
    let index = 0;
    while (index < keyframes.length - 2 && progress >= keyframes[index + 1].time) index += 1;
    const from = keyframes[index];
    const to = keyframes[index + 1] || from;
    const span = to.time - from.time;
    const local = span > 0 ? clamp((progress - from.time) / span, 0, 1) : 1;
    const base = { ppt_x: rest.x, ppt_y: rest.y, ppt_w: rest.w, ppt_h: rest.h }[behaviour.attribute] || 0;
    const evaluate = item => (typeof item === 'string' ? evaluateExpression(item.replace('#base', String(base)), variables) : 0);
    let result = behaviour.discrete ? evaluate(local >= 1 ? to.value : from.value) : evaluate(from.value) + (evaluate(to.value) - evaluate(from.value)) * local;
    if (from.formula) result = evaluateExpression(from.formula, { ...variables, $: result });
    if (!Number.isFinite(result)) return;
    switch (behaviour.attribute) {
      case 'ppt_x': state.x = result; break;
      case 'ppt_y': state.y = result; break;
      case 'ppt_w': state.w = result; break;
      case 'ppt_h': state.h = result; break;
      case 'ppt_r': case 'r': case 'style.rotation': state.turn = result; break;
      case 'style.opacity': state.opacity = result; break;
      case 'xshear': state.shear = result; break;
      default: break;
    }
  }
  pointOnPath(behaviour, progress) {
    if (!behaviour.line) {
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      line.setAttribute('d', behaviour.path.replace(/[eE]\s*$/, '').replace(/(\d)\s*[eE]\b/g, '$1'));
      behaviour.line = line;
      try { behaviour.length = line.getTotalLength(); } catch (error) { behaviour.length = 0; }
    }
    if (!behaviour.length) return { x: 0, y: 0 };
    const point = behaviour.line.getPointAtLength(behaviour.length * progress);
    return { x: point.x, y: point.y };
  }

  paint(states) {
    for (const [key, state] of states) {
      const info = this.targets.get(key);
      if (!info) continue;
      info.elements.forEach((item, index) => {
        const rest = info.rest[index];
        item.style.visibility = state.visible === false ? 'hidden' : '';
        const opacity = (state.opacity === undefined ? 1 : clamp(state.opacity, 0, 1)) * (state.reveal && /^fade/.test(state.reveal.filter) ? state.reveal.amount : 1);
        item.style.opacity = opacity < 1 ? String(Number(rest.opacity) * opacity) : rest.opacity === '1' ? '' : rest.opacity;
        const moves = [];
        const dx = ((state.x === undefined ? rest.x : state.x) - rest.x + (state.move ? state.move.x : 0)) * this.view.width;
        const dy = ((state.y === undefined ? rest.y : state.y) - rest.y + (state.move ? state.move.y : 0)) * this.view.height;
        if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) moves.push(`translate(${dx.toFixed(2)}px,${dy.toFixed(2)}px)`);
        const turn = state.turn || 0;
        if (turn) moves.push(`rotate(${turn.toFixed(3)}deg)`);
        const scaleX = (state.w === undefined ? 1 : state.w / rest.w) * (state.scale ? state.scale.x : 1);
        const scaleY = (state.h === undefined ? 1 : state.h / rest.h) * (state.scale ? state.scale.y : 1);
        if (Math.abs(scaleX - 1) > 0.0005 || Math.abs(scaleY - 1) > 0.0005) moves.push(`scale(${scaleX.toFixed(4)},${scaleY.toFixed(4)})`);
        item.style.transform = [...moves, rest.transform].filter(Boolean).join(' ');
        paintReveal(item, state.reveal && !/^fade/.test(state.reveal.filter) ? state.reveal : null);
        if (state.tint) paintTint(item, state.tint);
      });
    }
  }
  dispose() { if (this.running) cancelAnimationFrame(this.running.frame); this.running = null; }
}

function cloneStates(states) { return new Map([...states].map(([key, state]) => [key, { ...state }])); }
function paragraphBox(item, slide) {
  const zoom = slide.getBoundingClientRect().width / slide.offsetWidth || 1;
  const outer = slide.getBoundingClientRect();
  const box = item.getBoundingClientRect();
  return { x: (box.left - outer.left) / zoom, y: (box.top - outer.top) / zoom, width: box.width / zoom, height: box.height / zoom };
}
function ease(progress, { accel, decel, curve }) {
  let value = progress;
  if (curve) {
    for (let index = 0; index < curve.length - 1; index += 1) {
      const [x1, y1] = curve[index];
      const [x2, y2] = curve[index + 1];
      if (value <= x2 || index === curve.length - 2) { value = y1 + (y2 - y1) * (x2 === x1 ? 1 : clamp((value - x1) / (x2 - x1), 0, 1)); break; }
    }
  }
  if (accel || decel) {
    const total = 1 - accel / 2 - decel / 2 || 1;
    if (value < accel) value = (value * value) / (2 * accel) / total;
    else if (value > 1 - decel) { const left = 1 - value; value = 1 - (left * left) / (2 * decel) / total; } else value = (value - accel / 2) / total;
  }
  return value;
}

// Partial views of a shape for wipes, splits, wheels and the rest.
export function revealStyle(filter, amount) {
  const [, name, option = ''] = /^(\w+)(?:\(([^)]*)\))?/.exec(filter) || [null, filter];
  const shown = clamp(amount, 0, 1);
  const hiddenPart = `${((1 - shown) * 100).toFixed(2)}%`;
  const halfHidden = `${((1 - shown) * 50).toFixed(2)}%`;
  const percent = value => `${(value * 100).toFixed(2)}%`;
  switch (name) {
    case 'wipe': return { clip: { left: `inset(-10% ${hiddenPart} -10% -10%)`, right: `inset(-10% -10% -10% ${hiddenPart})`, up: `inset(-10% -10% ${hiddenPart} -10%)`, down: `inset(${hiddenPart} -10% -10% -10%)` }[option] || `inset(0 ${hiddenPart} 0 0)` };
    case 'slide': return { clip: `inset(0)`, slide: option };
    case 'barn':
      if (option === 'outVertical') return { clip: `inset(0 ${halfHidden})` };
      if (option === 'outHorizontal') return { clip: `inset(${halfHidden} 0)` };
      if (option === 'inHorizontal') return { mask: `linear-gradient(#000 ${percent(shown / 2)},transparent 0 ${percent(1 - shown / 2)},#000 0)` };
      return { mask: `linear-gradient(90deg,#000 ${percent(shown / 2)},transparent 0 ${percent(1 - shown / 2)},#000 0)` };
    case 'box': case 'plus': {
      if (option !== 'in' && name === 'box') return { clip: `inset(${halfHidden})` };
      const near = option === 'in' ? shown / 2 : (1 - shown) / 2;
      const a = percent(near);
      const b = percent(1 - near);
      if (name === 'plus') return { clip: `polygon(${a} 0,${b} 0,${b} ${a},100% ${a},100% ${b},${b} ${b},${b} 100%,${a} 100%,${a} ${b},0 ${b},0 ${a},${a} ${a})` };
      return { clip: `polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,${a} ${a},${b} ${a},${b} ${b},${a} ${b},${a} ${a})` };
    }
    case 'circle': return option === 'in' ? { mask: `radial-gradient(farthest-corner at center,transparent ${percent(1 - shown)},#000 0)` } : { clip: `ellipse(${percent(shown * 0.71)} ${percent(shown * 0.71)} at 50% 50%)` };
    case 'diamond': {
      const reach = option === 'in' ? 1 - shown : shown;
      const points = `50% ${percent(0.5 - reach)},${percent(0.5 + reach)} 50%,50% ${percent(0.5 + reach)},${percent(0.5 - reach)} 50%`;
      return option === 'in' ? { clip: `polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,${points},50% ${percent(0.5 - reach)})` } : { clip: `polygon(${points})` };
    }
    case 'wheel': { const spokes = Math.max(1, Number(option) || 1); const each = 360 / spokes; return { mask: `repeating-conic-gradient(#000 0 ${(each * shown).toFixed(2)}deg,transparent 0 ${each}deg)` }; }
    case 'wheelReverse': return { mask: `conic-gradient(transparent ${percent(1 - shown)},#000 0)` };
    case 'wedge': return { mask: `conic-gradient(from ${(-180 * shown).toFixed(2)}deg,#000 ${(360 * shown).toFixed(2)}deg,transparent 0)` };
    case 'blinds': return { mask: `repeating-linear-gradient(${option === 'vertical' ? '90deg' : '180deg'},#000 0 ${percent(shown / 6)},transparent 0 ${percent(1 / 6)})` };
    case 'checkerboard': return { mask: `repeating-linear-gradient(${option === 'down' ? '180deg' : '90deg'},#000 0 ${percent(shown / 8)},transparent 0 ${percent(1 / 8)})` };
    case 'randombar': {
      const bars = 48;
      const stops = [];
      for (let index = 0; index < bars; index += 1) { const order = ((index * 37 + 11) % bars) / bars; stops.push(`${order < shown ? '#000' : 'transparent'} ${percent(index / bars)} ${percent((index + 1) / bars)}`); }
      return { mask: `linear-gradient(${option === 'vertical' ? '90deg' : '180deg'},${stops.join(',')})` };
    }
    case 'strips': {
      const angle = { downRight: '135deg', downLeft: '225deg', upRight: '45deg', upLeft: '315deg' }[option] || '225deg';
      return { mask: `linear-gradient(${angle},#000 ${percent(shown)},transparent 0)` };
    }
    default: return { opacity: shown };
  }
}
function paintReveal(item, reveal) {
  const look = reveal ? revealStyle(reveal.filter, reveal.amount) : {};
  item.style.clipPath = look.clip || '';
  item.style.webkitMaskImage = look.mask || '';
  item.style.maskImage = look.mask || '';
  if (look.opacity !== undefined) item.style.opacity = String(look.opacity);
}
function paintTint(item, { attribute, color, amount }) {
  const css = `rgba(${Math.round(color.r)},${Math.round(color.g)},${Math.round(color.b)},${amount})`;
  if (/^style\.color|^fillcolor|^stroke/.test(attribute)) {
    if (attribute === 'style.color') for (const run of item.querySelectorAll('.run')) run.style.color = amount > 0.5 ? css.replace(/[\d.]+\)$/, '1)') : run.style.color;
    else for (const path of item.querySelectorAll('.shape-art path')) if (path.getAttribute(attribute === 'fillcolor' ? 'fill' : 'stroke') !== 'none') path.style[attribute === 'fillcolor' ? 'fill' : 'stroke'] = `rgb(${Math.round(color.r)},${Math.round(color.g)},${Math.round(color.b)})`;
  }
}

// ---------------------------------------------------------------------------
// Making effects
// ---------------------------------------------------------------------------
const range = item => (item.first === null || item.first === undefined ? '' : `<p:txEl><p:pRg st="${item.first}" end="${item.last}"/></p:txEl>`);
const spTarget = item => `<p:tgtEl><p:spTgt spid="${item.shapeId}"${range(item) ? `>${range(item)}</p:spTgt>` : '/>'}</p:tgtEl>`;
const time = (duration, { delay = null, extra = '', fill = '' } = {}) => `<p:cTn id="0" dur="${duration}"${fill ? ` fill="${fill}"` : ''}${extra}${delay === null ? '/>' : `><p:stCondLst><p:cond delay="${delay}"/></p:stCondLst></p:cTn>`}`;
const attributes = names => `<p:attrNameLst>${names.map(name => `<p:attrName>${name}</p:attrName>`).join('')}</p:attrNameLst>`;
const setVisible = (target, visible, delay = 0) => `<p:set><p:cBhvr>${time(1, { delay, fill: 'hold' })}${spTarget(target)}${attributes(['style.visibility'])}</p:cBhvr><p:to><p:strVal val="${visible ? 'visible' : 'hidden'}"/></p:to></p:set>`;
const effectNode = (target, direction, filter, duration, options = {}) => `<p:animEffect transition="${direction}" filter="${filter}"><p:cBhvr>${time(duration, options)}${spTarget(target)}</p:cBhvr></p:animEffect>`;
const track = (target, name, stops, duration, options = {}) => `<p:anim calcmode="lin" valueType="num"><p:cBhvr${options.additive === false ? '' : ' additive="base"'}>${time(duration, { fill: 'hold', ...options })}${spTarget(target)}${attributes([name])}</p:cBhvr><p:tavLst>${stops.map(([at, value, formula]) => `<p:tav tm="${at}"${formula ? ` fmla="${formula}"` : ''}><p:val>${typeof value === 'number' ? `<p:fltVal val="${value}"/>` : `<p:strVal val="${value}"/>`}</p:val></p:tav>`).join('')}</p:tavLst></p:anim>`;
const scaleNode = (target, x, y, duration, extra = '') => `<p:animScale><p:cBhvr>${time(duration, { fill: 'hold', extra })}${spTarget(target)}</p:cBhvr><p:by x="${x}" y="${y}"/></p:animScale>`;
const rotateNode = (target, by, duration, options = {}) => `<p:animRot by="${by}"><p:cBhvr>${time(duration, { fill: 'hold', ...options })}${spTarget(target)}${attributes(['r'])}</p:cBhvr></p:animRot>`;

const FLY = { left: [8, '0-#ppt_w/2', '#ppt_y'], right: [2, '1+#ppt_w/2', '#ppt_y'], top: [1, '#ppt_x', '0-#ppt_h/2'], bottom: [4, '#ppt_x', '1+#ppt_h/2'], 'top-left': [9, '0-#ppt_w/2', '0-#ppt_h/2'], 'top-right': [3, '1+#ppt_w/2', '0-#ppt_h/2'], 'bottom-left': [12, '0-#ppt_w/2', '1+#ppt_h/2'], 'bottom-right': [6, '1+#ppt_w/2', '1+#ppt_h/2'] };
const WIPE = { bottom: [4, 'wipe(down)'], left: [8, 'wipe(left)'], right: [2, 'wipe(right)'], top: [1, 'wipe(up)'] };
const FOUR = [['bottom', 'From bottom'], ['left', 'From left'], ['right', 'From right'], ['top', 'From top']];
const EIGHT = [...FOUR, ['bottom-left', 'From bottom left'], ['bottom-right', 'From bottom right'], ['top-left', 'From top left'], ['top-right', 'From top right']];

const line = (dx, dy) => `M 0 0 L ${dx} ${dy} E`;
const motion = (id, name, path, icon = 'line') => ({ id, name, presetClass: 'path', presetId: 0, duration: 2000, icon, build: (t, d) => [0, `<p:animMotion origin="layout" path="${path}" pathEditMode="relative" ptsTypes="">${`<p:cBhvr>${time(d, { fill: 'hold' })}${spTarget(t)}${attributes(['ppt_x', 'ppt_y'])}</p:cBhvr>`}</p:animMotion>`] });

// build(target, duration, option) → [subtype, xml]
export const EFFECT_LIBRARY = [
  { id: 'appear', name: 'Appear', presetClass: 'entr', presetId: 1, duration: 0, build: t => [0, setVisible(t, true)] },
  { id: 'fade-in', name: 'Fade', presetClass: 'entr', presetId: 10, duration: 500, build: (t, d) => [0, setVisible(t, true) + effectNode(t, 'in', 'fade', d)] },
  { id: 'fly-in', name: 'Fly In', presetClass: 'entr', presetId: 2, duration: 500, options: EIGHT, build: (t, d, o = 'bottom') => { const [subtype, x, y] = FLY[o]; return [subtype, setVisible(t, true) + track(t, 'ppt_x', [[0, x], [100000, '#ppt_x']], d) + track(t, 'ppt_y', [[0, y], [100000, '#ppt_y']], d)]; } },
  { id: 'float-in', name: 'Float In', presetClass: 'entr', presetId: 42, duration: 1000, options: [['up', 'Float up'], ['down', 'Float down']], build: (t, d, o = 'up') => [0, setVisible(t, true) + effectNode(t, 'in', 'fade', d) + track(t, 'ppt_x', [[0, '#ppt_x'], [100000, '#ppt_x']], d, { additive: false }) + track(t, 'ppt_y', [[0, o === 'up' ? '#ppt_y+.1' : '#ppt_y-.1'], [100000, '#ppt_y']], d, { additive: false })] },
  { id: 'wipe-in', name: 'Wipe', presetClass: 'entr', presetId: 22, duration: 500, options: FOUR, build: (t, d, o = 'left') => [WIPE[o][0], setVisible(t, true) + effectNode(t, 'in', WIPE[o][1], d)] },
  { id: 'split-in', name: 'Split', presetClass: 'entr', presetId: 16, duration: 500, options: [['21', 'Vertical in'], ['37', 'Vertical out'], ['26', 'Horizontal in'], ['42', 'Horizontal out']], build: (t, d, o = '21') => [Number(o), setVisible(t, true) + effectNode(t, 'in', { 21: 'barn(inVertical)', 37: 'barn(outVertical)', 26: 'barn(inHorizontal)', 42: 'barn(outHorizontal)' }[o], d)] },
  { id: 'shape-in', name: 'Shape', presetClass: 'entr', presetId: 6, duration: 1000, options: [['32', 'Out'], ['16', 'In']], build: (t, d, o = '32') => [Number(o), setVisible(t, true) + effectNode(t, 'in', o === '16' ? 'circle(in)' : 'circle(out)', d)] },
  { id: 'wheel-in', name: 'Wheel', presetClass: 'entr', presetId: 21, duration: 1000, options: [['1', '1 spoke'], ['2', '2 spokes'], ['4', '4 spokes'], ['8', '8 spokes']], build: (t, d, o = '1') => [Number(o), setVisible(t, true) + effectNode(t, 'in', `wheel(${o})`, d)] },
  { id: 'bars-in', name: 'Random Bars', presetClass: 'entr', presetId: 14, duration: 500, options: [['10', 'Horizontal'], ['5', 'Vertical']], build: (t, d, o = '10') => [Number(o), setVisible(t, true) + effectNode(t, 'in', o === '5' ? 'randombar(vertical)' : 'randombar(horizontal)', d)] },
  { id: 'grow-turn', name: 'Grow & Turn', presetClass: 'entr', presetId: 31, duration: 1000, build: (t, d) => [0, setVisible(t, true) + track(t, 'ppt_w', [[0, 0], [100000, '#ppt_w']], d, { additive: false }) + track(t, 'ppt_h', [[0, 0], [100000, '#ppt_h']], d, { additive: false }) + track(t, 'style.rotation', [[0, 90], [100000, 0]], d, { additive: false }) + effectNode(t, 'in', 'fade', d)] },
  { id: 'zoom-in', name: 'Zoom', presetClass: 'entr', presetId: 53, duration: 500, build: (t, d) => [16, setVisible(t, true) + track(t, 'ppt_w', [[0, 0], [100000, '#ppt_w']], d, { additive: false }) + track(t, 'ppt_h', [[0, 0], [100000, '#ppt_h']], d, { additive: false }) + effectNode(t, 'in', 'fade', d)] },
  { id: 'swivel-in', name: 'Swivel', presetClass: 'entr', presetId: 45, duration: 1000, build: (t, d) => [0, setVisible(t, true) + effectNode(t, 'in', 'fade', d) + track(t, 'ppt_w', [[0, 0, '#ppt_w*sin(2.5*pi*$)'], [100000, 1]], d, { additive: false }) + track(t, 'ppt_h', [[0, '#ppt_h'], [100000, '#ppt_h']], d, { additive: false })] },
  {
    id: 'bounce-in', name: 'Bounce', presetClass: 'entr', presetId: 26, duration: 2000,
    build: (t, d) => {
      const at = value => Math.round((value * d) / 2000);
      const hop = (start, length, divisor, filter) => track(t, 'ppt_y', [[0, 0, `#ppt_y-sin(pi*$)/${divisor}`], [100000, 1]], at(length), { additive: false, fill: '', delay: at(start), extra: ` tmFilter="${filter}"` });
      const soft = '0, 0; 0.125,0.2665; 0.25,0.4; 0.375,0.465; 0.5,0.5; 0.625,0.535; 0.75,0.6; 0.875,0.7335; 1,1';
      return [0, setVisible(t, true) + effectNode(t, 'in', 'wipe(down)', at(580), { delay: 0 }) + track(t, 'ppt_x', [[0, '#ppt_x-0.25'], [100000, '#ppt_x']], at(1822), { additive: false, fill: '', delay: 0, extra: ' tmFilter="0,0; 0.14,0.36; 0.43,0.73; 0.71,0.91; 1.0,1.0"' })
        + track(t, 'ppt_y', [[0, 0.5, '#ppt_y-sin(pi*$)/3'], [100000, 1]], at(664), { additive: false, fill: '', delay: 0, extra: ' tmFilter="0.0,0.0; 0.25,0.07; 0.50,0.2; 0.75,0.467; 1.0,1.0"' }) + hop(664, 664, 9, soft) + hop(1324, 332, 27, soft) + hop(1656, 164, 81, soft)];
    },
  },
  { id: 'pulse', name: 'Pulse', presetClass: 'emph', presetId: 26, duration: 500, build: (t, d) => [0, effectNode(t, 'out', 'fade', d, { extra: ' tmFilter="0, 0; .2, .5; .8, .5; 1, 0"' }) + scaleNode(t, 105000, 105000, Math.round(d / 2), ' autoRev="1"')] },
  { id: 'teeter', name: 'Teeter', presetClass: 'emph', presetId: 32, duration: 1000, build: (t, d) => { const u = Math.round(d / 10); return [0, rotateNode(t, 120000, u, { delay: 0 }) + rotateNode(t, -240000, u * 2, { delay: u * 2 }) + rotateNode(t, 240000, u * 2, { delay: u * 4 }) + rotateNode(t, -240000, u * 2, { delay: u * 6 }) + rotateNode(t, 120000, u * 2, { delay: u * 8 })]; } },
  { id: 'spin', name: 'Spin', presetClass: 'emph', presetId: 8, duration: 2000, options: [['21600000', 'Full turn'], ['10800000', 'Half turn'], ['5400000', 'Quarter turn'], ['-21600000', 'Full turn, other way']], build: (t, d, o = '21600000') => [0, rotateNode(t, Number(o), d)] },
  { id: 'grow', name: 'Grow/Shrink', presetClass: 'emph', presetId: 6, duration: 2000, options: [['150000', 'Larger'], ['200000', 'Huge'], ['50000', 'Smaller'], ['25000', 'Tiny']], build: (t, d, o = '150000') => [0, scaleNode(t, Number(o), Number(o), d)] },
  { id: 'transparency', name: 'Transparency', presetClass: 'emph', presetId: 9, duration: 0, build: t => [0, `<p:set><p:cBhvr rctx="PPT"><p:cTn id="0" dur="indefinite"/>${spTarget(t)}${attributes(['style.opacity'])}</p:cBhvr><p:to><p:strVal val="0.5"/></p:to></p:set>`] },
  { id: 'disappear', name: 'Disappear', presetClass: 'exit', presetId: 1, duration: 0, build: t => [0, setVisible(t, false)] },
  { id: 'fade-out', name: 'Fade', presetClass: 'exit', presetId: 10, duration: 500, build: (t, d) => [0, effectNode(t, 'out', 'fade', d) + setVisible(t, false, d - 1)] },
  { id: 'fly-out', name: 'Fly Out', presetClass: 'exit', presetId: 2, duration: 500, options: [['bottom', 'To bottom'], ['left', 'To left'], ['right', 'To right'], ['top', 'To top']], build: (t, d, o = 'bottom') => { const [subtype, x, y] = FLY[o]; const plain = value => value.replace(/#/g, ''); return [subtype, track(t, 'ppt_x', [[0, 'ppt_x'], [100000, plain(x)]], d, { fill: '' }) + track(t, 'ppt_y', [[0, 'ppt_y'], [100000, plain(y)]], d, { fill: '' }) + setVisible(t, false, d - 1)]; } },
  { id: 'float-out', name: 'Float Out', presetClass: 'exit', presetId: 42, duration: 1000, build: (t, d) => [0, effectNode(t, 'out', 'fade', d) + track(t, 'ppt_y', [[0, 'ppt_y'], [100000, 'ppt_y+.1']], d, { additive: false, fill: '' }) + setVisible(t, false, d - 1)] },
  { id: 'wipe-out', name: 'Wipe', presetClass: 'exit', presetId: 22, duration: 500, options: FOUR, build: (t, d, o = 'left') => [WIPE[o][0], effectNode(t, 'out', WIPE[o][1], d) + setVisible(t, false, d - 1)] },
  { id: 'zoom-out', name: 'Zoom', presetClass: 'exit', presetId: 53, duration: 500, build: (t, d) => [32, track(t, 'ppt_w', [[0, 'ppt_w'], [100000, 0]], d, { additive: false, fill: '' }) + track(t, 'ppt_h', [[0, 'ppt_h'], [100000, 0]], d, { additive: false, fill: '' }) + effectNode(t, 'out', 'fade', d) + setVisible(t, false, d - 1)] },
  { ...motion('path-right', 'Right', line(0.25, 0)), presetId: 63 }, { ...motion('path-left', 'Left', line(-0.25, 0)), presetId: 35 }, { ...motion('path-up', 'Up', line(0, -0.25)), presetId: 64 }, { ...motion('path-down', 'Down', line(0, 0.25)), presetId: 42 },
  { ...motion('path-arc', 'Arc', 'M 0 0 C 0.069 0 0.125 0.056 0.125 0.125 C 0.125 0.194 0.181 0.25 0.25 0.25 E', 'arc') }, { ...motion('path-circle', 'Circle', 'M 0 0 C 0.069 0 0.125 0.099 0.125 0.222 C 0.125 0.345 0.069 0.444 0 0.444 C -0.069 0.444 -0.125 0.345 -0.125 0.222 C -0.125 0.099 -0.069 0 0 0 Z E', 'circle'), presetId: 1 },
];
export const effectById = id => EFFECT_LIBRARY.find(item => item.id === id);

function makeEffect(definition, target, { trigger = 'click', option, duration = definition.duration, isShape = true }) {
  const [subtype, body] = definition.build(target, Math.max(duration, 2), option);
  const type = trigger === 'click' ? 'clickEffect' : trigger === 'with' ? 'withEffect' : 'afterEffect';
  return fragment(`<p:par><p:cTn id="0" presetID="${definition.presetId}" presetClass="${definition.presetClass}" presetSubtype="${subtype}" fill="hold"${isShape ? ' grpId="0"' : ''} nodeType="${type}"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>${body}</p:childTnLst></p:cTn></p:par>`);
}

// ---------------------------------------------------------------------------
// Putting effects into the slide
// ---------------------------------------------------------------------------
// Rebuilds the click-by-click structure round a list of effects. Each effect's own
// node is moved in whole, so nothing inside it is lost.
export function writeEffects(root, effects) {
  let { timing } = sequences(root);
  const { main, interactive, media } = sequences(root);
  if (!effects.length && !interactive.length && !media.length) {
    if (timing) (timing.parent.name === 'mc:Choice' || timing.parent.name === 'mc:Fallback' ? timing.parent.parent : timing).detach();
    return;
  }
  if (!timing) { timing = element('p:timing'); root.place(timing, ORDER.slide); }
  let top = timing.path('p:tnLst/p:par/p:cTn');
  if (!top) {
    timing.remove('p:tnLst');
    timing.insertAt(0, fragment('<p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst/></p:cTn></p:par></p:tnLst>'));
    top = timing.path('p:tnLst/p:par/p:cTn');
  }
  const list = top.ensure('p:childTnLst', ['p:stCondLst', 'p:endCondLst', 'p:endSync', 'p:iterate', 'p:childTnLst', 'p:subTnLst']);
  for (const effect of effects) effect.node.detach();
  let sequence = main ? main.cTn : null;
  if (!sequence && effects.length) {
    const node = fragment('<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst/></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>');
    list.insertAt(0, node);
    sequence = node.child('p:cTn');
  }
  if (sequence) {
    const holder = sequence.ensure('p:childTnLst');
    holder.clear();
    let click = null;
    let group = null;
    let groupStart = 0;
    let groupEnd = 0;
    effects.forEach((effect, index) => {
      const cTn = effect.node.child('p:cTn');
      const media_ = effect.presetClass === 'mediacall';
      cTn.set('nodeType', effect.trigger === 'click' ? 'clickEffect' : effect.trigger === 'with' ? 'withEffect' : 'afterEffect');
      if (!click || effect.trigger === 'click') {
        const alone = index === 0 && effect.trigger !== 'click';
        click = fragment(`<p:par><p:cTn id="0" fill="hold"><p:stCondLst><p:cond delay="indefinite"/>${alone ? '<p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>' : ''}</p:stCondLst><p:childTnLst/></p:cTn></p:par>`);
        holder.append(click);
        group = null;
        groupStart = 0;
        groupEnd = 0;
      }
      if (!group || effect.trigger === 'after') {
        if (group) groupStart = groupEnd;
        group = fragment(`<p:par><p:cTn id="0" fill="hold"><p:stCondLst><p:cond delay="${groupStart}"/></p:stCondLst><p:childTnLst/></p:cTn></p:par>`);
        click.path('p:cTn/p:childTnLst').append(group);
      }
      group.path('p:cTn/p:childTnLst').append(effect.node);
      groupEnd = Math.max(groupEnd, groupStart + delayOf(cTn) + (media_ ? 0 : effectDuration(cTn)));
    });
    if (!effects.length) sequence.parent.detach();
  }
  writeBuildList(root, timing, effects);
  renumber(timing, sequence);
}

// Text boxes that are animated are also listed at the foot of the timing.
function writeBuildList(root, timing, effects) {
  const wanted = new Map();
  for (const effect of effects) {
    if (!effect.cTn || !effect.node.child('p:cTn').has('grpId')) continue;
    const item = wanted.get(effect.shapeId) || { paragraphs: false };
    if (effect.first !== null && effect.first !== undefined) item.paragraphs = true;
    wanted.set(effect.shapeId, item);
  }
  let list = timing.child('p:bldLst');
  const kept = new Map();
  if (list) for (const node of list.elements) { if (node.name === 'p:bldP') { kept.set(node.number('spid'), node); node.detach(); } else if (!effects.some(effect => effect.shapeId === node.number('spid'))) node.detach(); }
  if (!wanted.size) { if (list && !list.elements.length) list.detach(); return; }
  if (!list) { list = element('p:bldLst'); timing.place(list, ['p:tnLst', 'p:bldLst', 'p:extLst']); }
  for (const [id, item] of wanted) {
    const node = kept.get(id) || element('p:bldP', { spid: id, grpId: '0' });
    if (item.paragraphs) { if (!node.has('build')) node.set('build', 'p'); } else { node.set('build', null); node.set('animBg', '1'); }
    list.append(node);
  }
}
function renumber(timing, sequence) {
  const map = new Map();
  let next = 1;
  for (const node of timing.descendants('p:cTn')) {
    const old = node.get('id');
    if (old && old !== '0') map.set(old, String(next));
    node.set('id', next);
    next += 1;
  }
  const main = sequence ? sequence.get('id') : null;
  for (const node of timing.descendants('p:tn')) {
    const parentCondition = node.parent;
    if (main && parentCondition && parentCondition.get('evt') === 'onBegin') node.set('val', main);
    else if (map.has(node.get('val'))) node.set('val', map.get(node.get('val')));
  }
}

export function addEffect(part, shape, definition, options = {}) {
  const effects = readEffects(part.root);
  const id = shapeId(shape);
  const isShape = shape.name === 'p:sp' || shape.name === 'p:cxnSp';
  const make = (target, trigger) => { const node = makeEffect(definition, target, { ...options, trigger, isShape: shape.name === 'p:sp' }); return describeEffect(node, node.child('p:cTn'), 0); };
  const added = [];
  if (options.byParagraph && shape.child('p:txBody')) {
    shape.child('p:txBody').all('a:p').forEach((paragraph, index) => {
      if (!paragraph.elements.some(node => ['a:r', 'a:fld', 'a14:m'].includes(node.name))) return;
      added.push(make({ shapeId: id, first: index, last: index }, options.trigger || 'click'));
    });
  }
  if (!added.length) added.push(make({ shapeId: id, first: null, last: null }, options.trigger || 'click'));
  const at = options.replace ? effects.findIndex(effect => effect.shapeId === id) : -1;
  const kept = options.replace ? effects.filter(effect => effect.shapeId !== id) : effects;
  kept.splice(at < 0 ? kept.length : at, 0, ...added);
  writeEffects(part.root, kept);
  part.touch();
  return isShape;
}
// A film or a sound that starts by itself, as soon as its slide is there.
const PLAY = { presetClass: 'mediacall', presetId: 1, duration: 1000, build: (t, d) => [0, `<p:cmd type="call" cmd="playFrom(0.0)"><p:cBhvr>${time(d, { fill: 'hold' })}${spTarget(t)}</p:cBhvr></p:cmd>`] };
export const startsAlone = (root, id) => readEffects(root).some(effect => effect.shapeId === id && effect.presetClass === 'mediacall' && effect.trigger !== 'click');
export function setStartsAlone(part, id, on, length = PLAY.duration) {
  const effects = readEffects(part.root).filter(effect => effect.shapeId !== id || effect.presetClass !== 'mediacall');
  if (on) { const node = makeEffect(PLAY, { shapeId: id, first: null, last: null }, { trigger: 'after', duration: length, isShape: false }); effects.unshift(describeEffect(node, node.child('p:cTn'), 0)); }
  writeEffects(part.root, effects);
  part.touch();
}
export function setEffectTiming(effect, { duration, delay }) {
  const { cTn } = effect;
  if (delay !== undefined) {
    const list = cTn.ensure('p:stCondLst', ['p:stCondLst', 'p:endCondLst', 'p:endSync', 'p:iterate', 'p:childTnLst']);
    const condition = list.child('p:cond') || list.ensure('p:cond');
    condition.set('delay', Math.max(0, Math.round(delay)));
  }
  if (duration !== undefined && effect.duration > 0) {
    const factor = Math.max(10, duration) / effect.duration;
    for (const item of behaviourTimes(cTn)) {
      if (item.duration > 1) item.node.set('dur', Math.max(2, Math.round(item.duration * factor)));
      const condition = item.node.path('p:stCondLst/p:cond');
      if (condition && item.start > 0) condition.set('delay', item.duration <= 1 ? Math.max(0, Math.round(duration) - 1) : Math.round(item.start * factor));
    }
    effect.duration = effectDuration(cTn);
  }
}
// Drops effects whose shape is gone, or has been put inside a group.
export function pruneTiming(deck, part) {
  const { timing } = sequences(part.root);
  if (!timing) return;
  const present = new Set(shapesIn(deck.tree(part)).map(shapeId));
  const effects = readEffects(part.root);
  const kept = effects.filter(effect => present.has(effect.shapeId));
  const stale = [...timing.descendants('p:spTgt')].some(node => !present.has(node.number('spid')));
  if (kept.length === effects.length && !stale) return;
  const { interactive, media } = sequences(part.root);
  for (const { node } of interactive) if ([...node.descendants('p:spTgt')].some(item => !present.has(item.number('spid')))) node.detach();
  for (const node of media) if ([...node.descendants('p:spTgt')].some(item => !present.has(item.number('spid')))) node.detach();
  writeEffects(part.root, kept);
  const list = timing.child('p:bldLst');
  if (list) { for (const node of [...list.elements]) if (!present.has(node.number('spid'))) node.detach(); if (!list.elements.length) list.detach(); }
  part.touch();
}
