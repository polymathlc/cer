// Polymath Slides: working out what something looks like.
//
// Very little on a slide says outright how it looks. A title takes its place from
// the layout, its font from the master, its colour from the theme. This module
// follows those chains the way PowerPoint does and returns plain values.

import { shapesIn, placeholderOf, family } from './deck.mjs';
import { REL } from './opc.mjs';
import { hexToRgb } from './color.mjs';
import { FILL_GROUP } from './schema.mjs';
import { toPixels, degrees, pointsToPixels, EMU_PER_PIXEL } from './units.mjs';

export class SlideContext {
  constructor(deck, part) {
    this.deck = deck;
    this.part = part;
    this.kind = deck.kindOf(part);
    this.layout = this.kind === 'slide' ? deck.layoutOf(part) : null;
    this.master = deck.masterOf(part);
    this.theme = deck.themeOf(part);
    this.themePart = deck.themePartOf(part);
    this.colors = deck.colorsOf(part);
    this.chains = new Map();
    this.placeholderIndex = new Map();
    this.textStyleRoots = this.readTextStyleRoots();
  }

  static of(deck, part) {
    if (!deck.caches.contexts.has(part)) deck.caches.contexts.set(part, new SlideContext(deck, part));
    return deck.caches.contexts.get(part);
  }

  readTextStyleRoots() {
    const roots = { default: this.deck.presentation.child('p:defaultTextStyle'), title: null, body: null, other: null, notes: null };
    if (this.master) {
      const styles = this.master.root.child('p:txStyles');
      if (styles) {
        roots.title = styles.child('p:titleStyle');
        roots.body = styles.child('p:bodyStyle');
        roots.other = styles.child('p:otherStyle');
      }
      roots.notes = this.master.root.child('p:notesStyle');
    }
    return roots;
  }

  // The same placeholder on the layout and the master, nearest first.
  chain(shape) {
    if (this.chains.has(shape)) return this.chains.get(shape);
    const chain = [{ shape, part: this.part }];
    let placeholder = placeholderOf(shape);
    if (placeholder) {
      const parents = this.kind === 'slide' ? [this.layout, this.master] : this.kind === 'master' || this.kind === 'notesMaster' ? [] : [this.master];
      for (const part of parents) {
        if (!part || part === this.part) continue;
        const match = this.findPlaceholder(part, placeholder, part === this.master && this.kind !== 'notes');
        if (match) {
          chain.push({ shape: match, part });
          placeholder = placeholderOf(match) || placeholder;
        }
      }
    }
    this.chains.set(shape, chain);
    return chain;
  }

  findPlaceholder(part, wanted, onMaster) {
    if (!this.placeholderIndex.has(part)) {
      this.placeholderIndex.set(part, shapesIn(this.deck.tree(part)).map(shape => ({ shape, placeholder: placeholderOf(shape) })).filter(item => item.placeholder));
    }
    const candidates = this.placeholderIndex.get(part);
    const type = wanted.get('type', 'obj');
    const index = wanted.get('idx', '0');
    const group = family(wanted);
    if (onMaster) {
      const target = group === 'title' ? 'title' : ['dt', 'ftr', 'sldNum'].includes(type) ? type : 'body';
      const match = candidates.find(item => family(item.placeholder) === target);
      return match ? match.shape : null;
    }
    if (group === 'title') {
      const match = candidates.find(item => family(item.placeholder) === 'title');
      return match ? match.shape : null;
    }
    const match = candidates.find(item => item.placeholder.get('idx', '0') === index && item.placeholder.get('type', 'obj') === type)
      || (wanted.has('idx') ? candidates.find(item => item.placeholder.get('idx', '0') === index && family(item.placeholder) !== 'title') : null)
      || candidates.find(item => item.placeholder.get('type', 'obj') === type)
      || candidates.find(item => family(item.placeholder) === group);
    return match ? match.shape : null;
  }

  // ---- position --------------------------------------------------------------
  transform(shape) {
    for (const link of this.chain(shape)) {
      const node = transformNode(link.shape);
      if (node && node.child('a:off') && node.child('a:ext')) return { ...readTransform(node), inherited: link.shape !== shape };
    }
    return null;
  }

  // ---- look ------------------------------------------------------------------
  propertiesChain(shape) {
    return this.chain(shape).map(link => ({ node: propertiesOf(link.shape), part: link.part })).filter(link => link.node);
  }
  geometryNode(shape) {
    for (const link of this.propertiesChain(shape)) if (link.node.child('a:prstGeom') || link.node.child('a:custGeom')) return link.node;
    return propertiesOf(shape);
  }
  // Nearest first: what the shape says itself, then its own quick style, then the
  // same two questions of the layout's and the master's version of it.
  fill(shape, groupFill = null) {
    for (const link of this.chain(shape)) {
      const properties = propertiesOf(link.shape);
      const node = properties ? properties.firstOf(FILL_GROUP) : null;
      // A gradient with no colours of its own only turns the style's gradient.
      if (node && !(node.name === 'a:gradFill' && !node.child('a:gsLst'))) {
        if (node.name === 'a:grpFill') return groupFill || { kind: 'none' };
        return this.readFill(node, link.part);
      }
      const reference = link.shape.path('p:style/a:fillRef');
      if (reference) return this.themeFill(reference.number('idx', 0), this.colors.resolve(reference));
    }
    return { kind: 'none' };
  }
  themeFill(index, color) {
    const node = this.theme.fill(index);
    return node ? this.readFill(node, this.themePart, this.colors.withPlaceholder(color)) : { kind: 'none' };
  }
  line(shape) {
    const layers = [];
    for (const link of [...this.chain(shape)].reverse()) {
      const reference = link.shape.path('p:style/a:lnRef');
      if (reference) {
        const themeLine = this.theme.line(reference.number('idx', 0));
        if (themeLine) layers.push({ node: themeLine, part: this.themePart, colors: this.colors.withPlaceholder(this.colors.resolve(reference)) });
      }
      const properties = propertiesOf(link.shape);
      const node = properties ? properties.child('a:ln') : null;
      if (node) layers.push({ node, part: link.part, colors: this.colors });
    }
    return this.readLine(layers);
  }
  effects(shape) {
    for (const link of this.chain(shape)) {
      const properties = propertiesOf(link.shape);
      const node = properties ? properties.child('a:effectLst') : null;
      if (node) return this.readEffects(node, this.colors);
      if (properties && properties.child('a:effectDag')) return {};
      const reference = link.shape.path('p:style/a:effectRef');
      if (reference) {
        const style = this.theme.effects(reference.number('idx', 0));
        return style ? this.readEffects(style, this.colors.withPlaceholder(this.colors.resolve(reference))) : {};
      }
    }
    return {};
  }

  // The slide's background: its own, or the layout's, or the master's.
  background() {
    for (const part of [this.part, this.layout, this.master]) {
      if (!part) continue;
      const node = part.root.path('p:cSld/p:bg');
      if (!node) continue;
      const properties = node.child('p:bgPr');
      if (properties) {
        const fill = properties.firstOf(FILL_GROUP);
        return { fill: fill ? this.readFill(fill, part) : { kind: 'none' }, part };
      }
      const reference = node.child('p:bgRef');
      if (reference) return { fill: this.themeFill(reference.number('idx', 0), this.colors.resolve(reference)), part };
    }
    return { fill: { kind: 'solid', color: this.colors.schemeColor('bg1') }, part: null };
  }

  // ---- reading fills, lines and effects --------------------------------------
  readFill(node, part, colors = this.colors) {
    if (!node) return { kind: 'none' };
    if (node.name === 'a:solidFill') {
      const color = colors.resolve(node);
      return color ? { kind: 'solid', color } : { kind: 'none' };
    }
    if (node.name === 'a:gradFill') {
      const list = node.child('a:gsLst');
      const stops = (list ? list.all('a:gs') : []).map(stop => ({ position: stop.number('pos') / 100000, color: colors.resolve(stop) || hexToRgb('000000') }));
      if (!stops.length) return { kind: 'none' };
      stops.sort((a, b) => a.position - b.position);
      if (stops.length === 1) return { kind: 'solid', color: stops[0].color };
      const linear = node.child('a:lin');
      const path = node.child('a:path');
      const focus = path ? path.child('a:fillToRect') : null;
      const fraction = (item, name) => (item ? item.number(name, 0) / 100000 : 0);
      return {
        kind: 'gradient', stops,
        path: path ? path.get('path', 'circle') : null,
        angle: linear ? degrees(linear.number('ang')) : 0,
        scaled: linear ? linear.flag('scaled') : false,
        focus: { l: fraction(focus, 'l'), t: fraction(focus, 't'), r: fraction(focus, 'r'), b: fraction(focus, 'b') },
        withShape: node.flag('rotWithShape', true),
      };
    }
    if (node.name === 'a:blipFill' || node.name === 'p:blipFill') return this.readPictureFill(node, part, colors);
    if (node.name === 'a:pattFill') {
      return {
        kind: 'pattern', preset: node.get('prst', 'pct50'),
        foreground: colors.resolve(node.child('a:fgClr')) || hexToRgb('000000'), background: colors.resolve(node.child('a:bgClr')) || hexToRgb('FFFFFF'),
      };
    }
    return { kind: 'none' };
  }

  readPictureFill(node, part, colors = this.colors) {
    const blip = node.child('a:blip');
    if (!blip) return { kind: 'none' };
    const vector = [...blip.descendants('asvg:svgBlip')][0];
    const vectorPart = vector ? part.related(vector.get('r:embed')) : null;
    const image = part.related(blip.get('r:embed'));
    const linked = blip.has('r:link') ? part.relation(blip.get('r:link')) : null;
    const crop = node.child('a:srcRect');
    const stretch = node.child('a:stretch');
    const inset = stretch ? stretch.child('a:fillRect') : null;
    const tile = node.child('a:tile');
    const edges = item => (item ? { l: item.number('l') / 100000, t: item.number('t') / 100000, r: item.number('r') / 100000, b: item.number('b') / 100000 } : null);
    const opacity = blip.child('a:alphaModFix');
    const brightness = blip.child('a:lum');
    const duotone = blip.child('a:duotone');
    const corrections = [...blip.descendants('a14:brightnessContrast')][0];
    const saturation = [...blip.descendants('a14:saturation')][0];
    const change = blip.child('a:clrChange');
    return {
      kind: 'picture', image: vectorPart || image, raster: image, address: !image && linked && linked.external ? linked.target : null,
      crop: edges(crop), inset: edges(inset),
      tile: tile ? { x: toPixels(tile.number('tx')), y: toPixels(tile.number('ty')), scaleX: tile.number('sx', 100000) / 100000, scaleY: tile.number('sy', 100000) / 100000, flip: tile.get('flip', 'none'), align: tile.get('algn', 'tl') } : null,
      opacity: opacity ? opacity.number('amt', 100000) / 100000 : 1,
      grayscale: Boolean(blip.child('a:grayscl')),
      blackAndWhite: blip.child('a:biLevel') ? blip.child('a:biLevel').number('thresh', 50000) / 100000 : null,
      brightness: (brightness ? brightness.number('bright') / 100000 : 0) + (corrections ? corrections.number('bright') / 100000 : 0),
      contrast: (brightness ? brightness.number('contrast') / 100000 : 0) + (corrections ? corrections.number('contrast') / 100000 : 0),
      saturation: saturation ? saturation.number('sat', 100000) / 100000 : 1,
      duotone: duotone ? duotone.elements.map(item => colors.resolve(item)).filter(Boolean) : null,
      transparentColor: change && change.child('a:clrTo') && [...change.child('a:clrTo').descendants('a:alpha')].some(item => item.number('val') === 0) ? colors.resolve(change.child('a:clrFrom')) : null,
      withShape: node.flag('rotWithShape', true),
    };
  }

  // layers: lowest priority first; each overrides only what it mentions.
  readLine(layers) {
    const line = { width: toPixels(9525), fill: { kind: 'none' }, dash: 'solid', cap: 'flat', join: 'round', compound: 'sng', head: null, tail: null };
    let present = false;
    for (const { node, part, colors } of layers) {
      if (node.has('w')) line.width = node.number('w') / EMU_PER_PIXEL;
      if (node.has('cap')) line.cap = node.get('cap');
      if (node.has('cmpd')) line.compound = node.get('cmpd');
      const fill = node.firstOf(FILL_GROUP);
      if (fill) { line.fill = this.readFill(fill, part, colors); present = true; }
      const preset = node.child('a:prstDash');
      if (preset) line.dash = preset.get('val', 'solid');
      const custom = node.child('a:custDash');
      if (custom) line.dash = custom.all('a:ds').flatMap(item => [item.number('d') / 100000, item.number('sp') / 100000]);
      if (node.child('a:round')) line.join = 'round';
      if (node.child('a:bevel')) line.join = 'bevel';
      if (node.child('a:miter')) line.join = 'miter';
      for (const [key, name] of [['head', 'a:headEnd'], ['tail', 'a:tailEnd']]) {
        const end = node.child(name);
        if (end) line[key] = end.get('type', 'none') === 'none' ? null : { type: end.get('type'), width: end.get('w', 'med'), length: end.get('len', 'med') };
      }
    }
    if (!present) line.fill = { kind: 'none' };
    return line;
  }

  readEffects(node, colors) {
    const effects = {};
    const outer = node.child('a:outerShdw') || node.child('a:prstShdw');
    if (outer) {
      effects.shadow = {
        blur: toPixels(outer.number('blurRad')), distance: toPixels(outer.number('dist')), direction: degrees(outer.number('dir')),
        color: colors.resolve(outer) || { r: 0, g: 0, b: 0, a: 0.4 }, scaleX: outer.number('sx', 100000) / 100000, scaleY: outer.number('sy', 100000) / 100000,
        align: outer.get('algn', 'b'), skewX: degrees(outer.number('kx')), withShape: outer.flag('rotWithShape', true),
      };
    }
    const inner = node.child('a:innerShdw');
    if (inner) effects.innerShadow = { blur: toPixels(inner.number('blurRad')), distance: toPixels(inner.number('dist')), direction: degrees(inner.number('dir')), color: colors.resolve(inner) || { r: 0, g: 0, b: 0, a: 0.5 } };
    const glow = node.child('a:glow');
    if (glow) effects.glow = { radius: toPixels(glow.number('rad')), color: colors.resolve(glow) || hexToRgb('FFC000') };
    const soft = node.child('a:softEdge');
    if (soft) effects.softEdge = { radius: toPixels(soft.number('rad')) };
    const blur = node.child('a:blur');
    if (blur) effects.blur = { radius: toPixels(blur.number('rad')) };
    const reflection = node.child('a:reflection');
    if (reflection) {
      effects.reflection = {
        blur: toPixels(reflection.number('blurRad')), distance: toPixels(reflection.number('dist')),
        startOpacity: reflection.number('stA', 100000) / 100000, endOpacity: reflection.number('endA', 0) / 100000, endPosition: reflection.number('endPos', 100000) / 100000,
      };
    }
    return effects;
  }

  // ---- text ------------------------------------------------------------------
  // Everything that shapes a text body's look, lowest priority first.
  textStyles(shape, textBody, { base = null } = {}) {
    const placeholder = placeholderOf(shape);
    const layers = [];
    const push = node => { if (node) layers.push({ list: node }); };
    if (this.kind === 'notes' || this.kind === 'notesMaster') push(this.textStyleRoots.notes);
    else if (placeholder) {
      const group = family(placeholder);
      if (group === 'title') push(this.textStyleRoots.title);
      else if (['dt', 'ftr', 'sldNum', 'hdr'].includes(group)) push(this.textStyleRoots.other);
      else push(this.textStyleRoots.body);
    } else push(this.textStyleRoots.default || this.textStyleRoots.other);
    if (base) layers.push({ run: base });
    const chain = this.chain(shape);
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      const reference = chain[index].shape.path('p:style/a:fontRef');
      if (reference) {
        const run = {};
        const color = this.colors.resolve(reference);
        if (color) run.fill = { kind: 'solid', color };
        if (reference.get('idx') === 'major') { run.latin = this.theme.majorFont.lt; run.eastAsian = this.theme.majorFont.ea; }
        if (reference.get('idx') === 'minor') { run.latin = this.theme.minorFont.lt; run.eastAsian = this.theme.minorFont.ea; }
        layers.push({ run });
      }
      if (index > 0) push(listStyleOf(chain[index].shape));
    }
    push(textBody ? textBody.child('a:lstStyle') : listStyleOf(shape));
    return new TextStyles(this, layers);
  }

  // Body properties: margins, anchoring, wrapping, autofit, columns, direction.
  bodyProperties(shape, textBody = null) {
    const result = {
      left: 91440, top: 45720, right: 91440, bottom: 45720, anchor: 't', anchorCenter: false, wrap: true, vertical: 'horz', rotation: 0, upright: false,
      columns: 1, columnGap: 0, fontScale: 1, lineReduction: 0, autofit: 'none', overflow: 'overflow', firstLastSpacing: false,
    };
    const nodes = this.chain(shape).map(link => { const body = link.shape.child('p:txBody'); return body ? body.child('a:bodyPr') : null; });
    if (textBody) nodes[0] = textBody.child('a:bodyPr');
    for (const node of nodes.reverse()) {
      if (!node) continue;
      if (node.has('lIns')) result.left = node.number('lIns');
      if (node.has('tIns')) result.top = node.number('tIns');
      if (node.has('rIns')) result.right = node.number('rIns');
      if (node.has('bIns')) result.bottom = node.number('bIns');
      if (node.has('anchor')) result.anchor = node.get('anchor');
      if (node.has('anchorCtr')) result.anchorCenter = node.flag('anchorCtr');
      if (node.has('wrap')) result.wrap = node.get('wrap') !== 'none';
      if (node.has('vert')) result.vertical = node.get('vert');
      if (node.has('rot')) result.rotation = degrees(node.number('rot'));
      if (node.has('upright')) result.upright = node.flag('upright');
      if (node.has('numCol')) result.columns = Math.max(1, node.number('numCol', 1));
      if (node.has('spcCol')) result.columnGap = node.number('spcCol');
      if (node.has('spcFirstLastPara')) result.firstLastSpacing = node.flag('spcFirstLastPara');
      if (node.child('a:noAutofit')) { result.autofit = 'none'; result.fontScale = 1; result.lineReduction = 0; }
      const shrink = node.child('a:normAutofit');
      if (shrink) { result.autofit = 'shrink'; result.fontScale = shrink.number('fontScale', 100000) / 100000; result.lineReduction = shrink.number('lnSpcReduction', 0) / 100000; }
      if (node.child('a:spAutoFit')) { result.autofit = 'grow'; result.fontScale = 1; result.lineReduction = 0; }
      const warp = node.child('a:prstTxWarp');
      if (warp) result.warp = warp.get('prst', 'textNoShape');
    }
    return result;
  }
}

export const propertiesOf = shape => shape.child('p:spPr') || shape.child('p:grpSpPr');
export const listStyleOf = shape => { const body = shape.child('p:txBody'); return body ? body.child('a:lstStyle') : null; };
export function transformNode(shape) {
  if (shape.name === 'p:graphicFrame' || shape.name === 'p:contentPart') return shape.child('p:xfrm') || shape.child('p14:xfrm');
  const properties = propertiesOf(shape);
  return properties ? properties.child('a:xfrm') : null;
}
export function readTransform(node) {
  const offset = node.child('a:off');
  const extent = node.child('a:ext');
  const childOffset = node.child('a:chOff');
  const childExtent = node.child('a:chExt');
  const transform = {
    x: offset ? offset.number('x') : 0, y: offset ? offset.number('y') : 0,
    width: extent ? extent.number('cx') : 0, height: extent ? extent.number('cy') : 0,
    rotation: degrees(node.number('rot')), flipH: node.flag('flipH'), flipV: node.flag('flipV'),
  };
  transform.childX = childOffset ? childOffset.number('x') : transform.x;
  transform.childY = childOffset ? childOffset.number('y') : transform.y;
  transform.childWidth = childExtent ? childExtent.number('cx') : transform.width;
  transform.childHeight = childExtent ? childExtent.number('cy') : transform.height;
  return transform;
}

// ---------------------------------------------------------------------------
// Paragraph and run looks
// ---------------------------------------------------------------------------
const spacingOf = node => {
  if (!node) return null;
  const percent = node.child('a:spcPct');
  if (percent) return { percent: percent.number('val', 100000) / 100000 };
  const points = node.child('a:spcPts');
  return points ? { points: points.number('val', 0) / 100 } : null;
};

export class TextStyles {
  constructor(context, layers) {
    this.context = context;
    this.layers = layers;
    this.levels = new Map();
  }

  base(level) {
    if (this.levels.has(level)) return this.levels.get(level);
    const style = {
      level, align: 'l', marginLeft: 0, marginRight: 0, indent: 0, lineSpacing: { percent: 1 }, before: { points: 0 }, after: { points: 0 },
      bullet: { kind: 'none', color: null, size: null, font: null }, tabs: null, defaultTab: 914400, rightToLeft: false, fontAlign: 'auto',
      run: { size: 18, bold: false, italic: false, underline: 'none', strike: 'noStrike', caps: 'none', spacing: 0, baseline: 0, latin: this.context.theme.minorFont.lt, eastAsian: this.context.theme.minorFont.ea, fill: { kind: 'solid', color: this.context.colors.schemeColor('tx1') }, lang: '' },
    };
    for (const layer of this.layers) {
      if (layer.run) { Object.assign(style.run, layer.run); continue; }
      const node = layer.list.child(`a:lvl${level + 1}pPr`) || (level === 0 ? layer.list.child('a:defPPr') : null);
      if (node) this.applyParagraph(style, node);
      const defaults = node ? node.child('a:defRPr') : null;
      if (defaults) this.applyRun(style.run, defaults);
    }
    this.levels.set(level, style);
    return style;
  }

  applyParagraph(style, node) {
    if (node.has('algn')) style.align = node.get('algn');
    if (node.has('marL')) style.marginLeft = node.number('marL');
    if (node.has('marR')) style.marginRight = node.number('marR');
    if (node.has('indent')) style.indent = node.number('indent');
    if (node.has('defTabSz')) style.defaultTab = node.number('defTabSz');
    if (node.has('rtl')) style.rightToLeft = node.flag('rtl');
    if (node.has('fontAlgn')) style.fontAlign = node.get('fontAlgn');
    style.lineSpacing = spacingOf(node.child('a:lnSpc')) || style.lineSpacing;
    style.before = spacingOf(node.child('a:spcBef')) || style.before;
    style.after = spacingOf(node.child('a:spcAft')) || style.after;
    const tabs = node.child('a:tabLst');
    if (tabs) style.tabs = tabs.all('a:tab').map(tab => ({ position: tab.number('pos'), align: tab.get('algn', 'l') }));
    const bullet = { ...style.bullet };
    let changed = false;
    for (const child of node.elements) {
      switch (child.name) {
        case 'a:buNone': bullet.kind = 'none'; changed = true; break;
        case 'a:buChar': bullet.kind = 'char'; bullet.character = child.get('char', '•'); changed = true; break;
        case 'a:buAutoNum': bullet.kind = 'number'; bullet.scheme = child.get('type', 'arabicPeriod'); bullet.start = child.number('startAt', 1); changed = true; break;
        case 'a:buBlip': bullet.kind = 'picture'; bullet.node = child; changed = true; break;
        case 'a:buClr': bullet.color = this.context.colors.resolve(child); changed = true; break;
        case 'a:buClrTx': bullet.color = null; changed = true; break;
        case 'a:buSzPct': bullet.size = { percent: child.number('val', 100000) / 100000 }; changed = true; break;
        case 'a:buSzPts': bullet.size = { points: child.number('val', 1800) / 100 }; changed = true; break;
        case 'a:buSzTx': bullet.size = null; changed = true; break;
        case 'a:buFont': bullet.font = this.context.theme.font(child.get('typeface', '')); changed = true; break;
        case 'a:buFontTx': bullet.font = null; changed = true; break;
        default: break;
      }
    }
    if (changed) style.bullet = bullet;
  }

  applyRun(run, node) {
    if (node.has('sz')) run.size = node.number('sz') / 100;
    if (node.has('b')) run.bold = node.flag('b');
    if (node.has('i')) run.italic = node.flag('i');
    if (node.has('u')) run.underline = node.get('u');
    if (node.has('strike')) run.strike = node.get('strike');
    if (node.has('cap')) run.caps = node.get('cap');
    if (node.has('spc')) run.spacing = node.number('spc') / 100;
    if (node.has('baseline')) run.baseline = node.number('baseline') / 100000;
    if (node.has('lang')) run.lang = node.get('lang');
    if (node.has('noProof')) run.noProof = node.flag('noProof');
    for (const child of node.elements) {
      switch (child.name) {
        case 'a:latin': run.latin = this.context.theme.font(child.get('typeface', '')) || run.latin; break;
        case 'a:ea': run.eastAsian = this.context.theme.font(child.get('typeface', '')); break;
        case 'a:cs': run.complex = this.context.theme.font(child.get('typeface', '')); break;
        case 'a:sym': run.symbol = this.context.theme.font(child.get('typeface', '')); break;
        case 'a:solidFill': case 'a:gradFill': case 'a:pattFill': case 'a:blipFill': case 'a:noFill':
          run.fill = this.context.readFill(child, this.context.part); break;
        case 'a:ln': run.outline = this.context.readLine([{ node: child, part: this.context.part, colors: this.context.colors }]); break;
        case 'a:highlight': run.highlight = this.context.colors.resolve(child); break;
        case 'a:effectLst': run.effects = this.context.readEffects(child, this.context.colors); break;
        case 'a:uFill': run.underlineColor = this.context.colors.resolve(child.child('a:solidFill')); break;
        case 'a:uLn': run.underlineColor = this.context.colors.resolve(child.child('a:solidFill')) || run.underlineColor; break;
        case 'a:hlinkClick': run.link = child; break;
        default: break;
      }
    }
  }

  paragraph(node) {
    const properties = node ? node.child('a:pPr') : null;
    const level = Math.min(8, Math.max(0, properties ? properties.number('lvl', 0) : 0));
    const base = this.base(level);
    if (!properties) return base;
    const style = { ...base, run: base.run };
    this.applyParagraph(style, properties);
    return style;
  }

  run(paragraphStyle, properties) {
    if (!properties) return paragraphStyle.run;
    const run = { ...paragraphStyle.run };
    this.applyRun(run, properties);
    if (run.link && !hasOwnLinkColor(run.link)) {
      if (run.link.has('r:id') || run.link.has('action')) {
        run.fill = { kind: 'solid', color: this.context.colors.schemeColor('hlink') };
        if (run.underline === 'none') run.underline = 'sng';
      }
    }
    return run;
  }
}

function hasOwnLinkColor(link) {
  for (const node of link.descendants('ahyp:hlinkClr')) if (node.get('val') === 'tx') return true;
  return false;
}

// "1.", "a)", "IV." and the rest of PowerPoint's numbering styles.
const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const CIRCLED_BLACK = '❶❷❸❹❺❻❼❽❾❿⓫⓬⓭⓮⓯⓰⓱⓲⓳⓴';
function letters(value) {
  let text = '';
  let number = value;
  while (number > 0) { number -= 1; text = String.fromCharCode(97 + (number % 26)) + text; number = Math.floor(number / 26); }
  return text;
}
export function roman(value) {
  let text = '';
  let number = value;
  for (const [size, sign] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) {
    while (number >= size) { text += sign; number -= size; }
  }
  return text;
}
function chineseNumber(value) {
  const digits = '零一二三四五六七八九';
  if (value <= 10) return value === 10 ? '十' : digits[value];
  if (value < 20) return '十' + digits[value % 10];
  if (value < 100) return digits[Math.floor(value / 10)] + '十' + (value % 10 ? digits[value % 10] : '');
  return String(value).split('').map(digit => digits[Number(digit)]).join('');
}
export function numberLabel(scheme, value) {
  let body;
  if (scheme.startsWith('alphaLc')) body = letters(value);
  else if (scheme.startsWith('alphaUc')) body = letters(value).toUpperCase();
  else if (scheme.startsWith('romanLc')) body = roman(value);
  else if (scheme.startsWith('romanUc')) body = roman(value).toUpperCase();
  else if (scheme.startsWith('circleNumWdBlack')) return CIRCLED_BLACK[value - 1] || String(value);
  else if (scheme.startsWith('circleNum')) return CIRCLED[value - 1] || String(value);
  else if (/^ea1(Chs|Cht|Jpn)/.test(scheme)) body = chineseNumber(value);
  else body = String(value);
  if (/ParenBoth$/.test(scheme)) return `(${body})`;
  if (/ParenR$/.test(scheme)) return `${body})`;
  if (/Period$/.test(scheme)) return `${body}.`;
  if (/Minus$/.test(scheme)) return `${body}-`;
  return body;
}

export const sizeToPixels = points => pointsToPixels(points);
export const relationTypes = REL;
