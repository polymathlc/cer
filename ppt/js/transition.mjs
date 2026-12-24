// Polymath Slides: transitions from one slide to the next.

import { element, fragment } from './xml.mjs';
import { ORDER } from './schema.mjs';
import { chosenAlternative, shapesIn, shapeName, shapeId } from './deck.mjs';
import { revealStyle } from './animation.mjs';
import { bodyText } from './text.mjs';

const FOUR = [['l', 'From right'], ['r', 'From left'], ['u', 'From bottom'], ['d', 'From top']];
const EIGHT = [...FOUR, ['lu', 'From bottom right'], ['ru', 'From bottom left'], ['ld', 'From top right'], ['rd', 'From top left']];
// needs: the newer PowerPoint namespace a transition belongs to, if any.
export const TRANSITIONS = [
  { id: 'none', name: 'None', group: 'Subtle' },
  { id: 'morph', name: 'Morph', group: 'Subtle', needs: 'p159', duration: 2000, xml: () => '<p159:morph option="byObject"/>' },
  { id: 'fade', name: 'Fade', group: 'Subtle', duration: 700, options: [['', 'Smoothly'], ['black', 'Through black']], xml: o => (o === 'black' ? '<p:fade thruBlk="1"/>' : '<p:fade/>') },
  { id: 'push', name: 'Push', group: 'Subtle', duration: 1000, options: [['u', 'From bottom'], ['l', 'From right'], ['r', 'From left'], ['d', 'From top']], xml: o => `<p:push dir="${o || 'u'}"/>` },
  { id: 'wipe', name: 'Wipe', group: 'Subtle', duration: 1000, options: FOUR, xml: o => `<p:wipe dir="${o || 'l'}"/>` },
  { id: 'split', name: 'Split', group: 'Subtle', duration: 1500, options: [['vert-out', 'Vertical out'], ['vert-in', 'Vertical in'], ['horz-out', 'Horizontal out'], ['horz-in', 'Horizontal in']], xml: o => { const [orient, dir] = (o || 'vert-out').split('-'); return `<p:split orient="${orient}" dir="${dir}"/>`; } },
  { id: 'cut', name: 'Cut', group: 'Subtle', duration: 100, xml: () => '<p:cut/>' },
  { id: 'cover', name: 'Cover', group: 'Subtle', duration: 1000, options: EIGHT, xml: o => `<p:cover dir="${o || 'l'}"/>` },
  { id: 'pull', name: 'Uncover', group: 'Subtle', duration: 1000, options: EIGHT, xml: o => `<p:pull dir="${o || 'l'}"/>` },
  { id: 'randomBar', name: 'Random Bars', group: 'Subtle', duration: 1000, options: [['vert', 'Vertical'], ['horz', 'Horizontal']], xml: o => `<p:randomBar dir="${o || 'vert'}"/>` },
  { id: 'circle', name: 'Circle', group: 'Subtle', duration: 1000, xml: () => '<p:circle/>' },
  { id: 'diamond', name: 'Diamond', group: 'Subtle', duration: 1000, xml: () => '<p:diamond/>' },
  { id: 'plus', name: 'Plus', group: 'Subtle', duration: 1000, xml: () => '<p:plus/>' },
  { id: 'wheel', name: 'Clock', group: 'Exciting', duration: 1000, options: [['1', 'Clockwise'], ['4', 'Four hands'], ['8', 'Eight hands']], xml: o => `<p:wheel spokes="${o || '1'}"/>` },
  { id: 'wedge', name: 'Wedge', group: 'Exciting', duration: 1000, xml: () => '<p:wedge/>' },
  { id: 'zoom', name: 'Zoom', group: 'Exciting', duration: 1000, options: [['in', 'In'], ['out', 'Out']], xml: o => `<p:zoom dir="${o || 'in'}"/>` },
  { id: 'blinds', name: 'Blinds', group: 'Exciting', duration: 1600, options: [['vert', 'Vertical'], ['horz', 'Horizontal']], xml: o => `<p:blinds dir="${o || 'vert'}"/>` },
  { id: 'checker', name: 'Checkerboard', group: 'Exciting', duration: 1600, options: [['horz', 'Across'], ['vert', 'Down']], xml: o => `<p:checker dir="${o || 'horz'}"/>` },
  { id: 'dissolve', name: 'Dissolve', group: 'Exciting', duration: 1200, xml: () => '<p:dissolve/>' },
  { id: 'flip', name: 'Flip', group: 'Exciting', needs: 'p14', duration: 1200, options: [['r', 'Right'], ['l', 'Left']], xml: o => `<p14:flip dir="${o || 'r'}"/>` },
  { id: 'prism', name: 'Cube', group: 'Exciting', needs: 'p14', duration: 1200, options: FOUR, xml: o => `<p14:prism${o ? ` dir="${o}"` : ''}/>` },
  { id: 'gallery', name: 'Gallery', group: 'Exciting', needs: 'p14', duration: 1600, options: [['l', 'From right'], ['r', 'From left']], xml: o => `<p14:gallery dir="${o || 'l'}"/>` },
  { id: 'doors', name: 'Doors', group: 'Exciting', needs: 'p14', duration: 1400, options: [['vert', 'Vertical'], ['horz', 'Horizontal']], xml: o => `<p14:doors dir="${o || 'vert'}"/>` },
  { id: 'reveal', name: 'Reveal', group: 'Exciting', needs: 'p14', duration: 3400, options: [['l', 'From right'], ['r', 'From left']], xml: o => `<p14:reveal dir="${o || 'l'}"/>` },
];
const NEEDS = { p14: 'http://schemas.microsoft.com/office/powerpoint/2010/main', p159: 'http://schemas.microsoft.com/office/powerpoint/2015/09/main' };

function transitionNodes(root) {
  const nodes = root.all('p:transition').map(node => ({ holder: node, node }));
  for (const holder of root.all('mc:AlternateContent')) {
    const chosen = chosenAlternative(holder);
    const node = (chosen && chosen.child('p:transition')) || holder.descendant('p:transition');
    if (node) nodes.push({ holder, node });
  }
  return nodes;
}

export function readTransition(root) {
  const [found] = transitionNodes(root);
  const result = { type: 'none', option: '', duration: 700, onClick: true, after: null, known: true };
  if (!found) return result;
  const { node } = found;
  result.onClick = node.flag('advClick', true);
  result.after = node.has('advTm') ? node.number('advTm') : null;
  const effect = node.elements.find(item => !['p:sndAc', 'p:extLst'].includes(item.name));
  const speed = { fast: 500, med: 750, slow: 1000 }[node.get('spd', 'fast')];
  result.duration = node.has('p14:dur') ? node.number('p14:dur', 700) : speed;
  if (!effect) return result;
  const name = effect.localName;
  result.type = name === 'comb' ? 'blinds' : name === 'strips' ? 'wipe' : name === 'newsflash' ? 'zoom' : name === 'random' ? 'fade' : name;
  if (name === 'fade') result.option = effect.flag('thruBlk') ? 'black' : '';
  else if (name === 'split') result.option = `${effect.get('orient', 'horz')}-${effect.get('dir', 'out')}`;
  else if (name === 'wheel') result.option = effect.get('spokes', '4');
  else if (name === 'cover' || name === 'pull' || name === 'push' || name === 'wipe') result.option = effect.get('dir', 'l');
  else result.option = effect.get('dir', '');
  result.known = TRANSITIONS.some(item => item.id === result.type);
  return result;
}

export function writeTransition(root, { type, option = '', duration = null, onClick = true, after = null }) {
  let sound = null;
  for (const { holder, node } of transitionNodes(root)) { sound = sound || node.child('p:sndAc'); holder.detach(); }
  const definition = TRANSITIONS.find(item => item.id === type);
  const timing = `${onClick ? '' : ' advClick="0"'}${after === null ? '' : ` advTm="${Math.round(after)}"`}`;
  if ((!definition || type === 'none') && !timing) return;
  const length = Math.round(duration || (definition && definition.duration) || 700);
  const speed = length <= 500 ? 'fast' : length <= 750 ? 'med' : 'slow';
  const place = node => root.place(node, ORDER.slide);
  if (!definition || type === 'none') { place(fragment(`<p:transition${timing}/>`)); return; }
  const body = definition.xml(option);
  const choice = fragment(`<p:transition spd="${speed}" p14:dur="${length}"${timing}>${body}</p:transition>`);
  const fallback = fragment(`<p:transition spd="${speed}"${timing}>${definition.needs ? '<p:fade/>' : body}</p:transition>`);
  if (sound) { choice.append(sound.clone()); fallback.append(sound.clone()); }
  const required = definition.needs || 'p14';
  const holder = element('mc:AlternateContent', { 'xmlns:mc': 'http://schemas.openxmlformats.org/markup-compatibility/2006' }, [
    element('mc:Choice', { ...(required === 'p159' ? { 'xmlns:p159': NEEDS.p159 } : { 'xmlns:p14': NEEDS.p14 }), Requires: required }, [choice]),
    element('mc:Fallback', null, [fallback]),
  ]);
  if (required === 'p159') choice.set('xmlns:p14', NEEDS.p14);
  place(holder);
}

// ---------------------------------------------------------------------------
// Playing
// ---------------------------------------------------------------------------
const shift = { l: [1, 0], r: [-1, 0], u: [0, 1], d: [0, -1], lu: [1, 1], ru: [-1, 1], ld: [1, -1], rd: [-1, -1] };
const animate = (node, frames, options) => (node.animate ? node.animate(frames, { fill: 'both', easing: 'cubic-bezier(.4,0,.2,1)', ...options }).finished.catch(() => {}) : Promise.resolve());

// from and to are SlideViews already on the page, one on top of the other.
export async function playTransition(stage, from, to, transition, { reduced = false } = {}) {
  const { type, option } = transition;
  const duration = Math.max(1, transition.duration);
  const incoming = to.element;
  const outgoing = from ? from.element : null;
  const settle = () => { for (const node of [incoming, outgoing]) if (node) { for (const item of node.getAnimations()) item.cancel(); for (const name of ['clipPath', 'maskImage', 'webkitMaskImage', 'transform', 'opacity', 'zIndex', 'backfaceVisibility', 'transformOrigin']) node.style[name] = ''; } stage.style.perspective = ''; };
  if (type === 'none' || type === 'cut' || !stage.isConnected) return;
  if (reduced || !outgoing) { await animate(incoming, [{ opacity: 0 }, { opacity: 1 }], { duration: Math.min(duration, 300) }); settle(); return; }
  incoming.style.zIndex = 2;
  outgoing.style.zIndex = 1;
  const [dx, dy] = shift[option] || shift.l;
  const away = (x, y) => `translate(${x * 100}%,${y * 100}%)`;
  switch (type) {
    case 'morph': await playMorph(from, to, duration); break;
    case 'push': await Promise.all([animate(incoming, [{ transform: away(dx, dy) }, { transform: 'none' }], { duration }), animate(outgoing, [{ transform: 'none' }, { transform: away(-dx, -dy) }], { duration })]); break;
    case 'cover': await animate(incoming, [{ transform: away(dx, dy) }, { transform: 'none' }], { duration }); break;
    case 'pull': incoming.style.zIndex = 1; outgoing.style.zIndex = 2; await animate(outgoing, [{ transform: 'none' }, { transform: away(-dx, -dy) }], { duration }); break;
    case 'zoom':
      if (option === 'out') { incoming.style.zIndex = 1; outgoing.style.zIndex = 2; await animate(outgoing, [{ transform: 'none', opacity: 1 }, { transform: 'scale(2.4)', opacity: 0 }], { duration }); } else await Promise.all([animate(incoming, [{ transform: 'scale(.35)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration }), animate(outgoing, [{ transform: 'none' }, { transform: 'scale(1.2)' }], { duration })]);
      break;
    case 'flip': {
      stage.style.perspective = '2200px';
      const turn = option === 'l' ? -1 : 1;
      await animate(outgoing, [{ transform: 'none' }, { transform: `rotateY(${turn * 90}deg)` }], { duration: duration / 2, easing: 'ease-in' });
      outgoing.style.opacity = 0;
      await animate(incoming, [{ transform: `rotateY(${-turn * 90}deg)` }, { transform: 'none' }], { duration: duration / 2, easing: 'ease-out' });
      break;
    }
    case 'prism': case 'gallery': {
      stage.style.perspective = '2200px';
      const depth = to.width / 2;
      const side = dx || 1;
      const place = angle => ({ transform: `translateZ(${-depth}px) rotateY(${angle}deg) translateZ(${depth}px)` });
      incoming.style.backfaceVisibility = 'hidden';
      outgoing.style.backfaceVisibility = 'hidden';
      await Promise.all([animate(incoming, [place(90 * side), place(0)], { duration }), animate(outgoing, [place(0), place(-90 * side)], { duration })]);
      break;
    }
    case 'doors': {
      const vertical = option !== 'horz';
      const copy = outgoing.cloneNode(true);
      outgoing.parentNode.insertBefore(copy, outgoing.nextSibling);
      incoming.style.zIndex = 1;
      outgoing.style.zIndex = 2;
      copy.style.zIndex = 2;
      const halves = vertical ? ['inset(0 50% 0 0)', 'inset(0 0 0 50%)'] : ['inset(0 0 50% 0)', 'inset(50% 0 0 0)'];
      outgoing.style.clipPath = halves[0];
      copy.style.clipPath = halves[1];
      const open = amount => (vertical ? `translateX(${amount}%)` : `translateY(${amount}%)`);
      await Promise.all([animate(outgoing, [{ transform: 'none' }, { transform: open(-52) }], { duration }), animate(copy, [{ transform: 'none' }, { transform: open(52) }], { duration }), animate(incoming, [{ transform: 'scale(.86)' }, { transform: 'none' }], { duration })]);
      copy.remove();
      break;
    }
    case 'reveal': await Promise.all([animate(incoming, [{ opacity: 0, transform: `translateX(${dx * 6}%)` }, { opacity: 0, offset: 0.45, transform: `translateX(${dx * 6}%)` }, { opacity: 1, transform: 'none' }], { duration }), animate(outgoing, [{ opacity: 1, transform: 'none' }, { opacity: 0, offset: 0.5, transform: `translateX(${-dx * 6}%)` }, { opacity: 0 }], { duration })]); break;
    case 'fade':
      if (option === 'black') { incoming.style.opacity = 0; await animate(outgoing, [{ opacity: 1 }, { opacity: 0 }], { duration: duration / 2 }); outgoing.style.opacity = 0; await animate(incoming, [{ opacity: 0 }, { opacity: 1 }], { duration: duration / 2 }); } else await animate(incoming, [{ opacity: 0 }, { opacity: 1 }], { duration, easing: 'linear' });
      break;
    default: {
      const filter = {
        wipe: { l: 'wipe(right)', r: 'wipe(left)', u: 'wipe(down)', d: 'wipe(up)' }[option] || 'wipe(right)', split: { 'vert-out': 'barn(outVertical)', 'vert-in': 'barn(inVertical)', 'horz-out': 'barn(outHorizontal)', 'horz-in': 'barn(inHorizontal)' }[option] || 'barn(outVertical)',
        circle: 'circle(out)', diamond: 'diamond(out)', plus: 'plus(out)', wedge: 'wedge', wheel: `wheel(${option || 1})`, randomBar: option === 'horz' ? 'randombar(horizontal)' : 'randombar(vertical)', blinds: option === 'horz' ? 'blinds(horizontal)' : 'blinds(vertical)', checker: option === 'vert' ? 'checkerboard(down)' : 'checkerboard(across)',
      }[type];
      if (!filter) { await animate(incoming, [{ opacity: 0 }, { opacity: 1 }], { duration }); break; }
      await new Promise(resolve => {
        const started = performance.now();
        const frame = now => {
          const progress = Math.min(1, (now - started) / duration);
          const look = revealStyle(filter, progress);
          incoming.style.clipPath = look.clip || '';
          incoming.style.webkitMaskImage = look.mask || '';
          incoming.style.maskImage = look.mask || '';
          if (progress < 1 && incoming.isConnected) requestAnimationFrame(frame); else resolve();
        };
        frame(started);
      });
    }
  }
  settle();
}

// Morph: whatever is on both slides glides from one place to the other; the rest fades.
async function playMorph(from, to, duration) {
  const describe = view => shapesIn(view.context.deck.tree(view.part)).filter(shape => view.elementOf(shape)).map(shape => ({ shape, name: shapeName(shape), id: shapeId(shape), type: shape.name, text: shape.child('p:txBody') ? bodyText(shape.child('p:txBody')).trim() : '', picture: shape.descendant('a:blip') ? pictureKey(shape, view) : '', frame: view.frameOf(shape), element: view.elementOf(shape) }));
  const before = describe(from);
  const after = describe(to);
  const used = new Set();
  const pairs = [];
  const match = test => { for (const item of after) { if (pairs.some(pair => pair.to === item)) continue; const other = before.find(candidate => !used.has(candidate) && candidate.type === item.type && test(candidate, item)); if (other) { used.add(other); pairs.push({ from: other, to: item }); } } };
  match((a, b) => a.name.startsWith('!!') && a.name === b.name);
  match((a, b) => a.picture !== '' && a.picture === b.picture);
  match((a, b) => a.id === b.id && a.name === b.name);
  match((a, b) => a.text !== '' && a.text === b.text);
  const work = [];
  const options = { duration, easing: 'cubic-bezier(.45,0,.2,1)' };
  const background = to.element.querySelector('.slide-background');
  if (background) work.push(animate(background, [{ opacity: 0 }, { opacity: 1 }], options));
  const behind = to.element.querySelector('.slide-behind');
  if (behind) work.push(animate(behind, [{ opacity: 0 }, { opacity: 1 }], options));
  for (const pair of pairs) {
    const a = pair.from.frame;
    const b = pair.to.frame;
    const place = (box, other) => `translate(${other.x + other.width / 2 - box.x - box.width / 2}px,${other.y + other.height / 2 - box.y - box.height / 2}px) rotate(${other.rotation}deg) scale(${other.width / Math.max(box.width, 0.5)},${other.height / Math.max(box.height, 0.5)})`;
    const own = box => `translate(0px,0px) rotate(${box.rotation}deg) scale(1,1)`;
    const same = Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1 && pair.from.element.innerHTML.length === pair.to.element.innerHTML.length;
    work.push(animate(pair.to.element, [{ transform: place(b, a), opacity: same ? 1 : 0 }, { transform: own(b), opacity: 1 }], options));
    if (same) pair.from.element.style.visibility = 'hidden';
    else work.push(animate(pair.from.element, [{ transform: own(a), opacity: 1 }, { transform: place(a, b), opacity: 0 }], options));
  }
  for (const item of after) if (!pairs.some(pair => pair.to === item)) work.push(animate(item.element, [{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], options));
  for (const item of before) if (!used.has(item)) work.push(animate(item.element, [{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], options));
  await Promise.all(work);
  for (const item of [...before, ...after]) { for (const running of item.element.getAnimations()) running.cancel(); }
  for (const node of [background, behind]) if (node) for (const running of node.getAnimations()) running.cancel();
  for (const item of before) item.element.style.visibility = '';
}
function pictureKey(shape, view) {
  const part = view.part.related(shape.descendant('a:blip').get('r:embed'));
  return part ? part.name : '';
}
