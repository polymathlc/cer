// Polymath Slides: drawing a slide.
//
// A slide is drawn as ordinary page elements: HTML for text (so it can be typed
// into), SVG for outlines. The same drawing is used by the editor, the slide
// list, the slide show, printing and picture export, so they always agree.

import { shapesIn, placeholderOf, shapeId, shapeName, isHidden, isEmptyPlaceholder, applicationProperties, family } from './deck.mjs';
import { SlideContext, readTransform, transformNode, propertiesOf } from './styles.mjs';
import { shapeGeometry } from './geometry.mjs';
import { SvgPainter, svgElement, strokeAttributes, effectFilters, reflectionStyle, innerEffectFilter, pictureBox, trimPath, arrowInset, uniqueId, pictureFilterSteps } from './paint.mjs';
import { renderTextBody, layoutTabs, TEXT_CSS } from './render-text.mjs';
import { paragraphText } from './text.mjs';
import { renderTable } from './table.mjs';
import { renderChart } from './chart.mjs';
import { REL } from './opc.mjs';
import { toPixels, round, normaliseDegrees } from './units.mjs';

const px = value => `${round(value, 3)}px`;

export const SLIDE_CSS = `
.slide{position:relative;overflow:hidden;background:#fff;color:#000;text-align:left;direction:ltr;-webkit-text-size-adjust:none;text-size-adjust:none}
.slide *,.slide *::before{box-sizing:border-box}
.slide-background{position:absolute;inset:0;overflow:hidden}
.slide-background>svg,.slide-background>img{position:absolute;display:block}
.shape{position:absolute;transform-origin:50% 50%}
.shape-art{position:absolute;left:0;top:0;overflow:visible;display:block}
.shape-look{position:absolute;inset:0}
.text-frame{position:absolute;display:flex;flex-direction:column}
.picture-clip{position:absolute;inset:0;overflow:hidden}
.picture-clip>img{position:absolute;display:block;max-width:none;-webkit-user-drag:none;user-select:none}
.media-badge{position:absolute;left:50%;top:50%;width:72px;height:72px;margin:-36px 0 0 -36px;display:flex;align-items:center;justify-content:center;border-radius:50%;background:rgba(22,33,47,.6);pointer-events:none}
.media-badge svg{width:36px;height:36px}
[data-media=audio] .media-badge{display:none}
.table-frame table{border-collapse:separate;border-spacing:0;table-layout:fixed}
.table-frame td{position:relative;padding:0;vertical-align:top}
${TEXT_CSS}`;

function box(className, styles = {}) {
  const node = document.createElement('div');
  node.className = className;
  Object.assign(node.style, styles);
  return node;
}

export class SlideRenderer {
  constructor(deck, media) {
    this.deck = deck;
    this.media = media;
  }

  // mode: 'edit' | 'thumb' | 'show' | 'print'. Returns a SlideView.
  render(part, mode = 'thumb') {
    const { width, height } = this.deck.slideSize;
    const context = SlideContext.of(this.deck, part);
    const view = new SlideView(part, context, toPixels(width), toPixels(height), mode);
    view.element = box('slide', { width: px(view.width), height: px(view.height) });
    view.element.dataset.mode = mode;
    view.element.appendChild(this.renderBackground(context, view));

    const showsMaster = part.root.flag('showMasterSp', true);
    if (view.kind === 'slide' || view.kind === 'layout') {
      const behind = box('slide-behind');
      behind.style.cssText = 'position:absolute;inset:0;pointer-events:none';
      if (view.kind === 'slide' && showsMaster) {
        if (context.layout && context.layout.root.flag('showMasterSp', true)) this.renderInherited(context.master, view, behind);
        this.renderInherited(context.layout, view, behind);
      } else if (view.kind === 'layout' && showsMaster) this.renderInherited(context.master, view, behind);
      if (behind.childNodes.length) view.element.appendChild(behind);
    }
    view.stage = box('slide-stage');
    view.stage.style.cssText = 'position:absolute;inset:0';
    const frame = rootFrame();
    for (const shape of shapesIn(this.deck.tree(part))) {
      const drawn = this.renderShape(shape, context, view, frame, null);
      if (drawn) view.stage.appendChild(drawn);
    }
    view.element.appendChild(view.stage);
    return view;
  }

  // Shapes that belong to the layout or master and show through.
  renderInherited(part, view, target) {
    if (!part) return;
    const context = part === view.part ? view.context : inheritedContext(this.deck, part, view.context);
    const quiet = { ...view, mode: view.mode === 'edit' ? 'thumb' : view.mode, frames: new Map(), nodes: new WeakMap(), register() {} };
    for (const shape of shapesIn(this.deck.tree(part))) {
      if (placeholderOf(shape)) continue;
      const drawn = this.renderShape(shape, context, quiet, rootFrame(), null);
      if (drawn) target.appendChild(drawn);
    }
  }

  renderBackground(context, view) {
    const holder = box('slide-background');
    const { fill } = context.background();
    if (fill.kind === 'none') return holder;
    if (fill.kind === 'solid') { holder.style.backgroundColor = cssColor(fill.color); return holder; }
    const painter = new SvgPainter(this.media);
    const svg = svgElement('svg', { width: view.width, height: view.height, viewBox: `0 0 ${view.width} ${view.height}` });
    const paint = painter.paint(fill, view.width, view.height);
    svg.appendChild(painter.defs);
    svg.appendChild(svgElement('rect', { width: view.width, height: view.height, fill: paint.paint, 'fill-opacity': paint.opacity < 1 ? paint.opacity : null }));
    holder.appendChild(svg);
    return holder;
  }

  // ---- one shape -------------------------------------------------------------
  renderShape(shape, context, view, parentFrame, groupFill) {
    if (isHidden(shape) && view.mode !== 'edit') return null;
    if (view.mode !== 'edit' && view.kind === 'slide' && isEmptyPlaceholder(shape) && !hasOwnLook(shape)) return null;
    const transform = shape.name === 'p:grpSp' ? readGroupTransform(shape) : context.transform(shape);
    if (!transform) return null;
    const frame = placeFrame(transform, parentFrame);
    const element = box('shape', { left: px(frame.x), top: px(frame.y), width: px(frame.width), height: px(frame.height) });
    if (frame.rotation) element.style.transform = `rotate(${round(frame.rotation, 4)}deg)`;
    element.dataset.id = shapeId(shape);
    if (isHidden(shape)) element.style.opacity = '0.25';
    view.register(shape, element, frame);
    try {
      if (shape.name === 'p:grpSp') this.fillGroup(element, shape, context, view, frame, groupFill);
      else if (shape.name === 'p:pic') this.fillPicture(element, shape, context, view, frame);
      else if (shape.name === 'p:graphicFrame') this.fillGraphic(element, shape, context, view, frame);
      else this.fillShape(element, shape, context, view, frame, groupFill);
    } catch (error) {
      // One damaged shape must not take the rest of the slide with it.
      if (globalThis.console) console.warn('A shape could not be drawn:', shapeName(shape), error);
      element.appendChild(box('shape-error', { position: 'absolute', inset: '0', border: '1px dashed #cfd6de' }));
    }
    return element;
  }

  fillGroup(element, shape, context, view, frame, groupFill) {
    const properties = shape.child('p:grpSpPr');
    const own = properties ? context.fill(shape, groupFill) : { kind: 'none' };
    if (frame.flipH || frame.flipV) element.style.transform = `${element.style.transform || ''} scale(${frame.flipH ? -1 : 1},${frame.flipV ? -1 : 1})`.trim();
    const effects = context.effects(shape);
    const filter = effectFilters(effects, frame.rotation);
    if (filter) element.style.filter = filter;
    const inner = groupFrame(frame, readGroupTransform(shape));
    for (const child of shapesIn(shape)) {
      const drawn = this.renderShape(child, context, view, inner, own.kind === 'none' ? groupFill : own);
      if (drawn) element.appendChild(drawn);
    }
  }

  fillShape(element, shape, context, view, frame, groupFill) {
    const geometryNode = context.geometryNode(shape);
    const isLine = shape.name === 'p:cxnSp';
    const geometry = shapeGeometry(geometryNode, frame.width * 9525, frame.height * 9525, isLine ? 'line' : 'rect');
    const fill = context.fill(shape, groupFill);
    const line = context.line(shape);
    const effects = context.effects(shape);
    const look = box('shape-look');
    element.appendChild(look);
    const visible = fill.kind !== 'none' || line.fill.kind !== 'none';
    if (visible || view.mode === 'edit') look.appendChild(this.drawArt(geometry, fill, line, effects, frame, view.mode === 'edit'));
    const textBody = shape.child('p:txBody');
    const filter = effectFilters(effects, frame.rotation);
    if (filter && visible) look.style.filter = filter;
    const reflection = reflectionStyle(effects);
    if (reflection) element.style.webkitBoxReflect = reflection;
    if (isLine) return;
    const placeholder = placeholderOf(shape);
    const isEmpty = isEmptyPlaceholder(shape);
    if (view.mode === 'edit' && isEmpty) element.classList.add('is-placeholder');
    if (view.mode === 'edit' && fill.kind === 'none') element.classList.add('is-open');
    if (textBody || (view.mode === 'edit' && !isLine)) {
      const text = this.renderText(shape, textBody, context, view, frame, geometry.textBox, { prompt: isEmpty && view.mode === 'edit' && view.kind === 'slide' && view.editingShape !== shape ? promptFor(shape, placeholder, context) : null });
      if (text) {
        if (filter && !visible) text.style.filter = filter;
        element.appendChild(text);
      }
    }
    if (isEmpty && view.mode === 'edit' && view.kind === 'slide') {
      const actions = view.editingShape === shape ? [] : placeholderActions(placeholder);
      if (actions.length) element.dataset.actions = actions.join(' ');
    }
  }

  drawArt(geometry, fill, line, effects, frame, needsHitArea) {
    const painter = new SvgPainter(this.media);
    // One SVG unit is one pixel. A straight line has no height, and an SVG with no
    // height is not drawn at all, so it is given at least a pixel.
    const svg = svgElement('svg', { class: 'shape-art', style: `width:${round(Math.max(frame.width, 1), 3)}px;height:${round(Math.max(frame.height, 1), 3)}px` });
    if (frame.flipH || frame.flipV) svg.style.transform = `scale(${frame.flipH ? -1 : 1},${frame.flipV ? -1 : 1})`;
    const paint = painter.paint(fill, frame.width, frame.height, frame.rotation);
    const stroke = strokeAttributes(painter, line, frame.width, frame.height, frame.rotation);
    const group = svgElement('g');
    const inner = innerEffectFilter(painter, effects);
    if (inner) group.setAttribute('filter', `url(#${inner})`);
    const open = geometry.paths.some(path => path.stroke && !/Z\s*$/.test(path.d));
    const head = line.head && open && stroke.stroke !== 'none' ? painter.arrow(line.head, line, true) : null;
    const tail = line.tail && open && stroke.stroke !== 'none' ? painter.arrow(line.tail, line, false) : null;
    for (const path of geometry.paths) {
      if (!path.d) continue;
      const filled = path.fill !== 'none' && paint.paint !== 'none';
      if (filled) {
        group.appendChild(svgElement('path', { d: path.d, fill: paint.paint, 'fill-opacity': paint.opacity < 1 ? round(paint.opacity, 3) : null, 'fill-rule': 'evenodd' }));
        const shade = { darken: ['#000', 0.4], darkenLess: ['#000', 0.2], lighten: ['#fff', 0.4], lightenLess: ['#fff', 0.2] }[path.fill];
        if (shade) group.appendChild(svgElement('path', { d: path.d, fill: shade[0], 'fill-opacity': shade[1], 'fill-rule': 'evenodd' }));
      }
    }
    if (stroke.stroke !== 'none') {
      for (const path of geometry.paths) {
        if (!path.stroke || !path.d) continue;
        const closed = /Z\s*$/.test(path.d);
        let d = path.d;
        if (!closed && (head || tail)) d = trimPath(d, head ? arrowInset(line.head, line.width) : 0, tail ? arrowInset(line.tail, line.width) : 0);
        if (line.compound !== 'sng' && line.width >= 2.5) this.drawCompound(group, painter, d, stroke, line, frame);
        else group.appendChild(svgElement('path', { d, fill: 'none', ...stroke }));
        // The arrowheads sit on the untrimmed ends.
        if (!closed && (head || tail)) group.appendChild(svgElement('path', { d: path.d, fill: 'none', stroke: 'transparent', 'stroke-width': 0.01, 'marker-start': head ? `url(#${head})` : null, 'marker-end': tail ? `url(#${tail})` : null }));
      }
    }
    if (needsHitArea) {
      // Something to click on: the inside of a filled shape, a generous band along any line.
      const filled = fill.kind !== 'none';
      for (const path of geometry.paths) {
        if (!path.d) continue;
        group.appendChild(svgElement('path', { d: path.d, class: 'hit-area', fill: 'transparent', stroke: 'transparent', 'stroke-width': Math.max(12, line.width + 8), 'pointer-events': filled && path.fill !== 'none' ? 'all' : 'stroke' }));
      }
    }
    if (painter.hasDefinitions()) svg.appendChild(painter.defs);
    svg.appendChild(group);
    return svg;
  }

  // Double and triple lines are one thick line with gaps cut out of it.
  drawCompound(group, painter, d, stroke, line, frame) {
    const id = uniqueId('compound');
    const gaps = { dbl: [0.34], tri: [0.62, -0.2], thickThin: [0.3], thinThick: [0.3] }[line.compound] || [0.34];
    const reach = line.width * 2;
    const mask = svgElement('mask', { id, maskUnits: 'userSpaceOnUse', x: -reach, y: -reach, width: frame.width + reach * 2, height: frame.height + reach * 2 }, [
      svgElement('rect', { x: -reach, y: -reach, width: frame.width + reach * 2, height: frame.height + reach * 2, fill: '#fff' }),
      ...gaps.map(gap => svgElement('path', { d, fill: 'none', stroke: gap > 0 ? '#000' : '#fff', 'stroke-width': round(Math.abs(gap) * line.width, 3), 'stroke-linejoin': line.join })),
    ]);
    painter.defs.appendChild(mask);
    group.appendChild(svgElement('path', { d, fill: 'none', ...stroke, mask: `url(#${id})` }));
  }

  // ---- text ------------------------------------------------------------------
  renderText(shape, textBody, context, view, frame, area, { prompt = null } = {}) {
    const properties = context.bodyProperties(shape, textBody);
    const styles = context.textStyles(shape, textBody);
    const override = shape.child('p:txXfrm');
    let rectangle = area;
    // SmartArt turns the text back by its own amount.
    const ownTurn = override ? override.number('rot') / 60000 : 0;
    if (override && override.child('a:off')) {
      const own = readTransform(transformNode(shape));
      const text = readTransform(override);
      rectangle = { left: toPixels(text.x - own.x), top: toPixels(text.y - own.y), right: toPixels(text.x - own.x + text.width), bottom: toPixels(text.y - own.y + text.height) };
    }
    const holder = box('text-frame');
    const width = Math.max(0, rectangle.right - rectangle.left);
    const height = Math.max(0, rectangle.bottom - rectangle.top);
    const insets = { left: toPixels(properties.left), top: toPixels(properties.top), right: toPixels(properties.right), bottom: toPixels(properties.bottom) };
    const sideways = properties.vertical === 'vert' || properties.vertical === 'vert270';
    let left = rectangle.left;
    let top = rectangle.top;
    let innerWidth = width;
    let innerHeight = height;
    const turns = [];
    if (sideways) {
      // The text is laid out along the shape's height, then turned.
      innerWidth = height;
      innerHeight = width;
      left += (width - innerWidth) / 2;
      top += (height - innerHeight) / 2;
      turns.push(`rotate(${properties.vertical === 'vert' ? 90 : -90}deg)`);
      const { left: l, top: t, right: r, bottom: b } = insets;
      if (properties.vertical === 'vert') Object.assign(insets, { left: t, top: r, right: b, bottom: l });
      else Object.assign(insets, { left: b, top: l, right: t, bottom: r });
    }
    const upsideDown = Boolean(frame.flipV) !== Boolean(frame.mirrorV);
    const scaleX = (frame.mirrorH ? -1 : 1) * (upsideDown ? -1 : 1);
    const scaleY = (frame.mirrorV ? -1 : 1) * (upsideDown ? -1 : 1);
    if (scaleX < 0 || scaleY < 0) turns.unshift(`scale(${scaleX},${scaleY})`);
    if (properties.rotation || ownTurn) turns.unshift(`rotate(${properties.rotation + ownTurn}deg)`);
    if (properties.upright && frame.rotation) turns.unshift(`rotate(${-frame.rotation}deg)`);
    Object.assign(holder.style, {
      left: px(left), top: px(top), width: px(innerWidth), height: px(innerHeight),
      padding: `${px(insets.top)} ${px(insets.right)} ${px(insets.bottom)} ${px(insets.left)}`,
      justifyContent: { t: 'flex-start', ctr: 'center', b: 'flex-end', just: 'space-between', dist: 'space-between' }[properties.anchor] || 'flex-start',
    });
    if (turns.length) holder.style.transform = turns.join(' ');
    const body = renderTextBody(textBody, { styles, properties, mode: view.mode, slideNumber: view.slideNumber, prompt, media: this.media, part: context.part });
    if (properties.vertical === 'eaVert' || properties.vertical === 'mongolianVert') { holder.style.writingMode = properties.vertical === 'eaVert' ? 'vertical-rl' : 'vertical-lr'; body.style.textOrientation = 'mixed'; }
    if (properties.vertical === 'wordArtVert' || properties.vertical === 'wordArtVertRtl') { holder.style.writingMode = 'vertical-rl'; body.style.textOrientation = 'upright'; }
    if (!properties.wrap) {
      body.style.whiteSpace = 'pre';
      body.style.width = 'max-content';
      const first = body.firstChild ? body.firstChild.style.textAlign : 'left';
      body.style.alignSelf = first === 'center' || properties.anchorCenter ? 'center' : first === 'right' ? 'flex-end' : 'flex-start';
    } else if (properties.anchorCenter) { body.style.alignSelf = 'center'; body.style.maxWidth = '100%'; body.style.width = 'max-content'; }
    if (properties.columns > 1) {
      body.style.columnCount = properties.columns;
      body.style.columnGap = px(toPixels(properties.columnGap));
      body.style.columnFill = 'auto';
      body.style.height = '100%';
    }
    if (prompt) body.classList.add('is-prompt');
    holder.appendChild(body);
    return holder;
  }

  // ---- pictures --------------------------------------------------------------
  fillPicture(element, shape, context, view, frame) {
    const source = shape.child('p:blipFill');
    const fill = source ? context.readPictureFill(source, context.part) : { kind: 'none' };
    const geometryNode = context.geometryNode(shape);
    const geometry = shapeGeometry(geometryNode, frame.width * 9525, frame.height * 9525);
    const line = context.line(shape);
    const behind = propertiesOf(shape) && propertiesOf(shape).firstOf(['a:solidFill', 'a:gradFill', 'a:pattFill']) ? context.fill(shape) : { kind: 'none' };
    const effects = context.effects(shape);
    const look = box('shape-look');
    element.appendChild(look);
    const preset = geometryNode ? geometryNode.child('a:prstGeom') : null;
    const isRectangle = !geometryNode || (preset ? preset.get('prst') === 'rect' : !geometryNode.child('a:custGeom'));
    if (behind.kind !== 'none') look.appendChild(this.drawArt(geometry, behind, { fill: { kind: 'none' }, width: 0 }, {}, frame, false));
    if (fill.kind === 'picture') {
      const clip = box('picture-clip');
      if (!isRectangle) clip.style.clipPath = `path("${geometry.paths.map(path => path.d).join(' ')}")`;
      if (frame.flipH || frame.flipV) clip.style.transform = `scale(${frame.flipH ? -1 : 1},${frame.flipV ? -1 : 1})`;
      const image = document.createElement('img');
      image.alt = '';
      image.draggable = false;
      image.decoding = view.mode === 'thumb' ? 'async' : 'auto';
      this.media.show(image, fill);
      const placed = pictureBox(fill, frame.width, frame.height);
      Object.assign(image.style, { left: px(placed.x), top: px(placed.y), width: px(placed.width), height: px(placed.height) });
      if (fill.opacity < 1) image.style.opacity = round(fill.opacity, 3);
      const steps = pictureFilterSteps(fill);
      const inner = effects.softEdge || effects.innerShadow;
      if (steps.length || inner) {
        const painter = new SvgPainter(this.media);
        const holder = svgElement('svg', { width: 0, height: 0, style: 'position:absolute' }, [painter.defs]);
        const filters = [];
        if (steps.length) filters.push(`url(#${painter.pictureFilter(fill)})`);
        if (filters.length) image.style.filter = filters.join(' ');
        if (inner) clip.style.filter = `url(#${innerEffectFilter(painter, effects)})`;
        look.appendChild(holder);
      }
      clip.appendChild(image);
      look.appendChild(clip);
    }
    if (line.fill.kind !== 'none') look.appendChild(this.drawArt(geometry, { kind: 'none' }, line, {}, frame, false));
    if (view.mode === 'edit') {
      const hit = svgElement('svg', { class: 'shape-art', style: `width:${round(Math.max(frame.width, 1), 3)}px;height:${round(Math.max(frame.height, 1), 3)}px` });
      for (const path of geometry.paths) hit.appendChild(svgElement('path', { d: path.d, class: 'hit-area', fill: 'transparent', 'pointer-events': 'all' }));
      look.appendChild(hit);
    }
    const filter = effectFilters(effects, frame.rotation);
    if (filter) look.style.filter = filter;
    const reflection = reflectionStyle(effects);
    if (reflection) element.style.webkitBoxReflect = reflection;
    const media = mediaOf(shape, context.part);
    if (media) {
      element.classList.add('is-media');
      element.dataset.media = media.kind;
      if (view.mode !== 'print') {
        const badge = box('media-badge');
        badge.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M8 5v14l11-7z" fill="#fff"/></svg>';
        element.appendChild(badge);
      }
    }
  }

  // ---- tables, charts, diagrams, embedded objects ------------------------------
  fillGraphic(element, shape, context, view, frame) {
    const data = shape.path('a:graphic/a:graphicData');
    if (!data) return;
    const table = data.child('a:tbl');
    if (table) {
      element.classList.add('table-frame');
      element.appendChild(renderTable(table, shape, context, view, frame, this));
      return;
    }
    const chart = data.child('c:chart');
    if (chart) {
      const part = context.part.related(chart.get('r:id'));
      if (part) {
        element.classList.add('chart-frame');
        element.appendChild(renderChart(part, frame.width, frame.height, context, { media: this.media }));
        this.addHitBox(element, view);
        return;
      }
    }
    const diagram = data.child('dgm:relIds');
    if (diagram) {
      const tree = diagramShapes(diagram, context.part);
      if (tree) {
        element.classList.add('diagram-frame');
        const quiet = { ...view, mode: view.mode === 'edit' ? 'thumb' : view.mode, kind: 'diagram', register() {} };
        const inner = { ...rootFrame(), mirrorH: frame.mirrorH, mirrorV: frame.mirrorV };
        const diagramContext = Object.create(context, { part: { value: tree.part } });
        diagramContext.chains = new Map();
        for (const item of shapesIn(tree.root)) {
          const drawn = this.renderShape(item, diagramContext, quiet, inner, null);
          if (drawn) element.appendChild(drawn);
        }
        this.addHitBox(element, view);
        return;
      }
    }
    // An embedded object or anything newer: show the picture kept beside it.
    const picture = data.descendant('p:pic');
    const embedded = data.descendant('p:oleObj');
    if (picture || embedded) {
      const source = picture ? picture.child('p:blipFill') : null;
      const image = source ? null : legacyPicture(context.part, embedded ? embedded.get('spid') : null);
      const fill = source ? context.readPictureFill(source, context.part) : image ? { kind: 'picture', image, opacity: 1 } : null;
      if (fill && fill.kind === 'picture') {
        const clip = box('picture-clip');
        const image = document.createElement('img');
        image.alt = '';
        image.draggable = false;
        this.media.show(image, fill);
        const placed = pictureBox(fill, frame.width, frame.height);
        Object.assign(image.style, { left: px(placed.x), top: px(placed.y), width: px(placed.width), height: px(placed.height) });
        clip.appendChild(image);
        element.appendChild(clip);
        this.addHitBox(element, view);
        return;
      }
    }
    const note = box('unsupported-object', { position: 'absolute', inset: '0', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px dashed #cfd6de', background: '#f7f8fa', color: '#4a5768', font: '14px -apple-system, sans-serif', textAlign: 'center', padding: '8px' });
    note.textContent = `${shapeName(shape) || 'This object'} is kept in the file but cannot be shown here`;
    element.appendChild(note);
    this.addHitBox(element, view);
  }

  addHitBox(element, view) {
    if (view.mode !== 'edit') return;
    element.appendChild(box('hit-box', { position: 'absolute', inset: '0', pointerEvents: 'all' }));
  }

  // Redraws one shape in place, leaving the rest of the slide alone.
  refresh(view, shape) {
    const old = view.elementOf(shape);
    const frame = view.frameOf(shape);
    if (!old || !frame) return null;
    const drawn = this.renderShape(shape, view.context, view, frame.parent, null);
    if (drawn) { old.replaceWith(drawn); finishLayout(drawn); }
    return drawn;
  }
}

export class SlideView {
  constructor(part, context, width, height, mode) {
    this.part = part;
    this.context = context;
    this.width = width;
    this.height = height;
    this.mode = mode;
    this.kind = context.kind === 'notesMaster' ? 'master' : context.kind;
    this.slideNumber = context.deck.slideNumber(part);
    this.frames = new Map();
    this.nodes = new WeakMap();
    this.element = null;
    this.stage = null;
  }
  register(shape, element, frame) {
    this.frames.set(shape, { ...frame, element });
    this.nodes.set(element, shape);
  }
  frameOf(shape) { return this.frames.get(shape) || null; }
  elementOf(shape) { const frame = this.frames.get(shape); return frame ? frame.element : null; }
  // The shape a page element belongs to, innermost first.
  shapeAt(target) {
    let node = target;
    while (node && node !== this.element) {
      if (this.nodes.has(node)) return this.nodes.get(node);
      node = node.parentNode;
    }
    return null;
  }
}

// Work that has to wait until the drawing is on the page.
export function finishLayout(root) { layoutTabs(root); }

// ---------------------------------------------------------------------------
// Frames: where a shape sits, in slide pixels
// ---------------------------------------------------------------------------
export function rootFrame() {
  return { matrix: new DOMMatrix(), scaleX: 1 / 9525, scaleY: 1 / 9525, originX: 0, originY: 0, mirrorH: false, mirrorV: false, rotationTotal: 0 };
}
export function placeFrame(transform, parent) {
  const quarter = normaliseDegrees(transform.rotation) % 180;
  const swapped = quarter >= 45 && quarter < 135;
  const width = transform.width * (swapped ? parent.scaleY : parent.scaleX);
  const height = transform.height * (swapped ? parent.scaleX : parent.scaleY);
  const centreX = (transform.x + transform.width / 2 - parent.originX) * parent.scaleX;
  const centreY = (transform.y + transform.height / 2 - parent.originY) * parent.scaleY;
  const x = centreX - width / 2;
  const y = centreY - height / 2;
  const matrix = parent.matrix.translate(x, y).translate(width / 2, height / 2).rotate(transform.rotation).translate(-width / 2, -height / 2);
  const mirrored = parent.mirrorH !== parent.mirrorV;
  return {
    x, y, width, height, rotation: transform.rotation, flipH: transform.flipH, flipV: transform.flipV,
    mirrorH: parent.mirrorH, mirrorV: parent.mirrorV, matrix, parent,
    rotationTotal: normaliseDegrees(parent.rotationTotal + (mirrored ? -transform.rotation : transform.rotation)),
  };
}
export function groupFrame(frame, transform) {
  let { matrix } = frame;
  if (frame.flipH || frame.flipV) matrix = matrix.translate(frame.width / 2, frame.height / 2).scale(frame.flipH ? -1 : 1, frame.flipV ? -1 : 1).translate(-frame.width / 2, -frame.height / 2);
  return {
    matrix, scaleX: transform.childWidth ? frame.width / transform.childWidth : 1 / 9525, scaleY: transform.childHeight ? frame.height / transform.childHeight : 1 / 9525,
    originX: transform.childX, originY: transform.childY, mirrorH: frame.mirrorH !== frame.flipH, mirrorV: frame.mirrorV !== frame.flipV, rotationTotal: frame.rotationTotal,
  };
}
export function readGroupTransform(shape) {
  const node = transformNode(shape);
  if (node && node.child('a:off') && node.child('a:ext')) return readTransform(node);
  return { x: 0, y: 0, width: 0, height: 0, rotation: 0, flipH: false, flipV: false, childX: 0, childY: 0, childWidth: 0, childHeight: 0 };
}

// ---------------------------------------------------------------------------
// Bits and pieces
// ---------------------------------------------------------------------------
function cssColor(color) { return `rgba(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)}, ${round(color.a, 3)})`; }

function hasOwnLook(shape) {
  const properties = propertiesOf(shape);
  return Boolean(properties && properties.elements.some(node => /Fill$|^a:ln$/.test(node.name) && node.name !== 'a:noFill' && !(node.name === 'a:ln' && node.child('a:noFill'))));
}

// The layout and master are drawn with the slide's own colour map.
function inheritedContext(deck, part, slideContext) {
  const context = Object.create(SlideContext.of(deck, part));
  context.colors = slideContext.colors;
  context.chains = new Map();
  return context;
}

const PROMPTS = { title: 'Click to add title', ctrTitle: 'Click to add title', subTitle: 'Click to add subtitle', body: 'Click to add text', obj: 'Click to add text', pic: 'Click the icon to add a picture', chart: 'Click the icon to add a chart', tbl: 'Click the icon to add a table', media: 'Click the icon to add media', dgm: 'Click to add text', clipArt: 'Click the icon to add a picture' };
function promptFor(shape, placeholder, context) {
  const chain = context.chain(shape);
  const source = chain[1] ? chain[1].shape : null;
  const type = placeholder.get('type', 'obj');
  const custom = source && placeholderOf(source) && placeholderOf(source).flag('hasCustomPrompt');
  const body = source ? source.child('p:txBody') : null;
  let text = PROMPTS[type] || 'Click to add text';
  if (custom && body) text = body.all('a:p').map(paragraphText).filter(Boolean)[0] || text;
  const styles = context.textStyles(shape, shape.child('p:txBody'));
  return [{ text, style: styles.paragraph(shape.path('p:txBody/a:p')) }];
}
function placeholderActions(placeholder) {
  const type = placeholder.get('type', 'obj');
  if (type === 'obj') return ['table', 'chart', 'diagram', 'picture', 'video'];
  if (type === 'pic' || type === 'clipArt') return ['picture'];
  if (type === 'chart') return ['chart'];
  if (type === 'tbl') return ['table'];
  if (type === 'media') return ['video'];
  if (type === 'dgm') return ['diagram'];
  return [];
}
export const isTitleShape = shape => { const placeholder = placeholderOf(shape); return Boolean(placeholder && family(placeholder) === 'title'); };

// { kind: 'video'|'audio', part, address } when a picture is really a film or sound.
export function mediaOf(shape, part) {
  const properties = applicationProperties(shape);
  if (!properties) return null;
  const node = properties.firstOf(['a:videoFile', 'a:audioFile', 'a:wavAudioFile', 'a:quickTimeFile']);
  if (!node) return null;
  const kind = node.name === 'a:audioFile' || node.name === 'a:wavAudioFile' ? 'audio' : 'video';
  const embedded = properties.descendant('p14:media');
  const target = embedded ? part.related(embedded.get('r:embed')) : null;
  const relation = part.relation(node.get('r:link') || node.get('r:embed'));
  const linked = relation && !relation.external ? part.owner.part(relation.target) : null;
  return { kind, part: target || linked, address: relation && relation.external ? relation.target : null, trim: embedded ? embedded.child('p14:trim') : null };
}

// Decks from 2007 keep the picture of an embedded object in a VML drawing.
const VML_DRAWING = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing';
function legacyPicture(part, id) {
  if (!id) return null;
  for (const relation of part.relationsOf(VML_DRAWING)) {
    const drawing = part.owner.part(relation.target);
    if (!drawing) continue;
    const source = new TextDecoder().decode(drawing.bytes);
    const start = source.search(new RegExp(`<v:shape\\s[^>]*id="${id.replace(/[^\w]/g, '')}"`));
    if (start < 0) continue;
    const match = /<v:imagedata[^>]*?(?:o:relid|r:id)="([^"]+)"/.exec(source.slice(start));
    if (match) return drawing.related(match[1]);
  }
  return null;
}

// SmartArt keeps a ready-drawn copy of itself as a separate part.
const DIAGRAM_NAMES = /^dsp:/;
const diagramCache = new WeakMap();
export function diagramShapes(relationIds, part) {
  const data = part.related(relationIds.get('r:dm'));
  let drawing = null;
  if (data) {
    const extension = data.root.descendant('dsp:dataModelExt');
    if (extension) drawing = part.related(extension.get('relId'));
  }
  if (!drawing) {
    const candidates = part.relationsOf(REL.diagramDrawing);
    if (candidates.length === 1) drawing = part.owner.part(candidates[0].target);
  }
  if (!drawing) return null;
  if (!diagramCache.has(drawing.root)) {
    const copy = drawing.root.clone();
    const rename = node => {
      node.name = node.name.replace(DIAGRAM_NAMES, 'p:');
      for (const child of node.children) if (child.name) rename(child);
    };
    rename(copy);
    diagramCache.set(drawing.root, copy.child('p:spTree'));
  }
  const root = diagramCache.get(drawing.root);
  return root ? { root, part: drawing } : null;
}
