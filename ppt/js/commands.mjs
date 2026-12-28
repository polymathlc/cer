// Polymath Slides: what can be done to the shapes on a slide.
//
// These functions change the file and know nothing about the screen, so each one
// can be tested on its own. Callers wrap them in deck.edit().

import { element, fragment, textElement, serializeXml, cloneWithNamespaces } from './xml.mjs';
import { REL, TYPE, extensionOf } from './opc.mjs';
import { ORDER, FILL_GROUP } from './schema.mjs';
import { shapesIn, shapeHolder, allShapes, shapeId, shapeName, drawingProperties, applicationProperties, placeholderOf, isEmptyPlaceholder, samePlaceholder, family } from './deck.mjs';
import { SlideContext, readTransform, transformNode, propertiesOf } from './styles.mjs';
import { colorNode, describeColor } from './color.mjs';
import { shapeGeometry, customGeometry } from './geometry.mjs';
import { pruneTiming } from './animation.mjs';
import { bytesToBase64, base64ToBytes } from './media.mjs';
import { rotatePoint, boundsOf, normaliseDegrees, toAngle, clamp } from './units.mjs';

const whole = value => Math.round(value);

// ---------------------------------------------------------------------------
// Position and size (EMU)
// ---------------------------------------------------------------------------
export function visibleBounds(transform) {
  const { x, y, width, height, rotation } = transform;
  const corners = [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
  return boundsOf(corners.map(([px, py]) => rotatePoint(px, py, x + width / 2, y + height / 2, rotation || 0)));
}
export function writeTransform(shape, transform) {
  let node = transformNode(shape);
  if (!node) {
    if (shape.name === 'p:graphicFrame') node = shape.ensure('p:xfrm', ['p:nvGraphicFramePr', 'p:xfrm', 'a:graphic', 'p:extLst']);
    else node = propertiesOf(shape).ensure('a:xfrm', ORDER.shapeProperties);
  }
  const order = ['a:off', 'a:ext', 'a:chOff', 'a:chExt'];
  const offset = node.ensure('a:off', order);
  offset.set('x', whole(transform.x));
  offset.set('y', whole(transform.y));
  const extent = node.ensure('a:ext', order);
  extent.set('cx', Math.max(0, whole(transform.width)));
  extent.set('cy', Math.max(0, whole(transform.height)));
  const turn = toAngle(normaliseDegrees(transform.rotation || 0));
  node.set('rot', turn ? turn : null);
  node.set('flipH', transform.flipH ? '1' : null);
  node.set('flipV', transform.flipV ? '1' : null);
  if (shape.name === 'p:grpSp' && transform.childWidth !== undefined) {
    const childOffset = node.ensure('a:chOff', order);
    childOffset.set('x', whole(transform.childX));
    childOffset.set('y', whole(transform.childY));
    const childExtent = node.ensure('a:chExt', order);
    childExtent.set('cx', whole(transform.childWidth));
    childExtent.set('cy', whole(transform.childHeight));
  }
}
// A group always fits its contents exactly.
export function refitGroups(shape, context) {
  let group = shape.parent;
  while (group && group.name !== 'p:spTree') {
    if (group.name === 'p:grpSp') refitGroup(group, context);
    group = group.parent;
  }
}
function refitGroup(group, context) {
  const node = transformNode(group);
  if (!node) return;
  const own = readTransform(node);
  const boxes = shapesIn(group).map(child => (child.name === 'p:grpSp' ? readTransform(transformNode(child)) : context.transform(child))).filter(Boolean).map(visibleBounds);
  if (!boxes.length) return;
  const box = boundsOf(boxes.flatMap(item => [{ x: item.left, y: item.top }, { x: item.right, y: item.bottom }]));
  const scaleX = own.childWidth ? own.width / own.childWidth : 1;
  const scaleY = own.childHeight ? own.height / own.childHeight : 1;
  const width = box.width * scaleX;
  const height = box.height * scaleY;
  let shiftX = (box.left - own.childX) * scaleX + width / 2 - own.width / 2;
  let shiftY = (box.top - own.childY) * scaleY + height / 2 - own.height / 2;
  if (own.flipH) shiftX = -shiftX;
  if (own.flipV) shiftY = -shiftY;
  const centre = rotatePoint(own.x + own.width / 2 + shiftX, own.y + own.height / 2 + shiftY, own.x + own.width / 2, own.y + own.height / 2, own.rotation);
  writeTransform(group, { ...own, x: centre.x - width / 2, y: centre.y - height / 2, width, height, childX: box.left, childY: box.top, childWidth: box.width, childHeight: box.height });
}

// ---------------------------------------------------------------------------
// Order, grouping, removing
// ---------------------------------------------------------------------------
const inOrder = shapes => {
  const holders = shapes.map(shapeHolder);
  const byParent = new Map();
  for (const holder of holders) { if (!byParent.has(holder.parent)) byParent.set(holder.parent, []); byParent.get(holder.parent).push(holder); }
  for (const [parent, list] of byParent) list.sort((a, b) => parent.children.indexOf(a) - parent.children.indexOf(b));
  return byParent;
};
const isDrawable = node => Boolean(node.name) && (shapeNamesIn(node));
const shapeNamesIn = node => ['p:sp', 'p:pic', 'p:graphicFrame', 'p:grpSp', 'p:cxnSp', 'p:contentPart', 'mc:AlternateContent'].includes(node.name);

export function reorder(shapes, direction) {
  for (const [parent, holders] of inOrder(shapes)) {
    const siblings = () => parent.children.filter(isDrawable);
    if (direction === 'front') { for (const holder of holders) { holder.detach(); insertLast(parent, holder); } } else if (direction === 'back') { const first = siblings()[0]; for (const holder of holders) { if (holder === first) continue; holder.detach(); const target = siblings().find(node => !holders.includes(node)); if (target) parent.insertBefore(target, holder); else insertLast(parent, holder); } } else if (direction === 'forward') {
      const list = siblings();
      const next = list.slice(list.indexOf(holders[holders.length - 1]) + 1)[0];
      if (next) { let after = next; for (const holder of holders) { holder.detach(); parent.insertAfter(after, holder); after = holder; } }
    } else {
      const list = siblings();
      const before = list[list.indexOf(holders[0]) - 1];
      if (before) for (const holder of holders) { holder.detach(); parent.insertBefore(before, holder); }
    }
  }
}
export function insertLast(container, node) {
  const extension = container.children.filter(isDrawable).pop();
  if (extension) container.insertAfter(extension, node);
  else {
    const head = container.child('p:grpSpPr') || container.child('p:nvGrpSpPr');
    if (head) container.insertAfter(head, node); else container.append(node);
  }
  return node;
}

export function groupShapes(deck, part, shapes) {
  const context = SlideContext.of(deck, part);
  const boxes = shapes.map(shape => visibleBounds(shape.name === 'p:grpSp' ? readTransform(transformNode(shape)) : context.transform(shape)));
  const box = boundsOf(boxes.flatMap(item => [{ x: item.left, y: item.top }, { x: item.right, y: item.bottom }]));
  const id = deck.nextShapeId(part);
  const group = fragment(`<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="Group ${id - 1}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${whole(box.left)}" y="${whole(box.top)}"/><a:ext cx="${whole(box.width)}" cy="${whole(box.height)}"/><a:chOff x="${whole(box.left)}" y="${whole(box.top)}"/><a:chExt cx="${whole(box.width)}" cy="${whole(box.height)}"/></a:xfrm></p:grpSpPr></p:grpSp>`);
  for (const shape of shapes) if (placeholderOf(shape)) detachPlaceholder(shape, context);
  const [[parent, holders]] = [...inOrder(shapes)];
  parent.insertAfter(holders[holders.length - 1], group);
  for (const holder of holders) { holder.detach(); group.append(holder); }
  part.touch();
  return group;
}

export function ungroupShape(part, group) {
  const own = readTransform(transformNode(group));
  const scaleX = own.childWidth ? own.width / own.childWidth : 1;
  const scaleY = own.childHeight ? own.height / own.childHeight : 1;
  const groupFill = propertiesOf(group).firstOf(FILL_GROUP);
  const released = [];
  const holder = shapeHolder(group);
  let after = holder;
  for (const child of shapesIn(group)) {
    const childHolder = shapeHolder(child);
    const node = transformNode(child);
    if (node) {
      const inner = readTransform(node);
      const quarter = normaliseDegrees(inner.rotation) % 180;
      const swapped = quarter >= 45 && quarter < 135;
      const width = inner.width * (swapped ? scaleY : scaleX);
      const height = inner.height * (swapped ? scaleX : scaleY);
      let centreX = own.x + (inner.x + inner.width / 2 - own.childX) * scaleX;
      let centreY = own.y + (inner.y + inner.height / 2 - own.childY) * scaleY;
      let { rotation, flipH, flipV } = inner;
      const middleX = own.x + own.width / 2;
      const middleY = own.y + own.height / 2;
      if (own.flipH) { centreX = 2 * middleX - centreX; flipH = !flipH; rotation = -rotation; }
      if (own.flipV) { centreY = 2 * middleY - centreY; flipV = !flipV; rotation = -rotation; }
      const centre = rotatePoint(centreX, centreY, middleX, middleY, own.rotation);
      writeTransform(child, { ...inner, x: centre.x - width / 2, y: centre.y - height / 2, width, height, rotation: rotation + own.rotation, flipH, flipV });
    }
    const properties = propertiesOf(child);
    if (groupFill && properties && properties.child('a:grpFill')) properties.replaceGroup(FILL_GROUP, groupFill.clone(), child.name === 'p:grpSp' ? ORDER.groupProperties : ORDER.shapeProperties);
    childHolder.detach();
    after.parent.insertAfter(after, childHolder);
    after = childHolder;
    released.push(child);
  }
  holder.detach();
  part.touch();
  return released;
}

// Relationships used by a piece of the slide.
function* relationIds(node) {
  for (const [name, value] of Object.entries(node.attributes)) if (/^r:/.test(name) && value) yield value;
  for (const child of node.elements) yield* relationIds(child);
}
export function removeShapes(deck, part, shapes) {
  const gone = [];
  for (const shape of shapes) {
    const holder = shapeHolder(shape);
    if (!holder.parent) continue;
    const ids = [...relationIds(holder)];
    const diagram = holder.descendant('dgm:relIds');
    const data = diagram ? part.related(diagram.get('r:dm')) : null;
    const extension = data ? data.root.descendant('dsp:dataModelExt') : null;
    if (extension) ids.push(extension.get('relId'));
    gone.push(...ids);
    const parent = holder.parent;
    holder.detach();
    let group = parent;
    while (group && group.name === 'p:grpSp') {
      const above = group.parent;
      const inside = shapesIn(group);
      if (!inside.length) shapeHolder(group).detach();
      else refitGroup(group, SlideContext.of(deck, part));
      group = above;
    }
  }
  releaseRelations(part, gone);
  dropBrokenConnections(part);
  pruneTiming(deck, part);
  part.touch();
}
export function releaseRelations(part, ids) {
  const used = new Set(relationIds(part.root));
  for (const id of new Set(ids)) if (id && !used.has(id) && part.relation(id)) part.unrelate(id);
}
function dropBrokenConnections(part) {
  const present = new Set([...part.root.descendants('p:cNvPr')].map(node => node.get('id')));
  for (const name of ['a:stCxn', 'a:endCxn']) for (const node of [...part.root.descendants(name)]) if (!present.has(node.get('id'))) node.detach();
}

// ---------------------------------------------------------------------------
// Lining up
// ---------------------------------------------------------------------------
// items: [{ shape, transform }], area: bounds to line up with, or null for each other.
export function alignShapes(items, edge, area = null) {
  const boxes = items.map(item => visibleBounds(item.transform));
  const target = area || boundsOf(boxes.flatMap(box => [{ x: box.left, y: box.top }, { x: box.right, y: box.bottom }]));
  items.forEach((item, index) => {
    const box = boxes[index];
    let dx = 0;
    let dy = 0;
    if (edge === 'left') dx = target.left - box.left;
    if (edge === 'right') dx = target.right - box.right;
    if (edge === 'centre') dx = (target.left + target.right - box.left - box.right) / 2;
    if (edge === 'top') dy = target.top - box.top;
    if (edge === 'bottom') dy = target.bottom - box.bottom;
    if (edge === 'middle') dy = (target.top + target.bottom - box.top - box.bottom) / 2;
    writeTransform(item.shape, { ...item.transform, x: item.transform.x + dx, y: item.transform.y + dy });
  });
}
export function distributeShapes(items, axis, area = null) {
  const [low, high, size] = axis === 'across' ? ['left', 'right', 'width'] : ['top', 'bottom', 'height'];
  const list = items.map(item => ({ ...item, box: visibleBounds(item.transform) })).sort((a, b) => (a.box[low] + a.box[high]) - (b.box[low] + b.box[high]));
  const start = area ? area[low] : list[0].box[low];
  const end = area ? area[high] : Math.max(...list.map(item => item.box[high]));
  const used = list.reduce((sum, item) => sum + item.box[size], 0);
  const gap = (end - start - used) / (area ? list.length + 1 : list.length - 1);
  let position = start + (area ? gap : 0);
  for (const item of list) {
    const move = position - item.box[low];
    writeTransform(item.shape, { ...item.transform, x: item.transform.x + (axis === 'across' ? move : 0), y: item.transform.y + (axis === 'across' ? 0 : move) });
    position += item.box[size] + gap;
  }
}

// ---------------------------------------------------------------------------
// New shapes
// ---------------------------------------------------------------------------
const place = ({ x, y, width, height, rotation = 0, flipH = false, flipV = false }) => `<a:xfrm${rotation ? ` rot="${toAngle(normaliseDegrees(rotation))}"` : ''}${flipH ? ' flipH="1"' : ''}${flipV ? ' flipV="1"' : ''}><a:off x="${whole(x)}" y="${whole(y)}"/><a:ext cx="${Math.max(0, whole(width))}" cy="${Math.max(0, whole(height))}"/></a:xfrm>`;
const SHAPE_STYLE = '<p:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>';
const LINE_STYLE = '<p:style><a:lnRef idx="1"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="0"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="tx1"/></a:fontRef></p:style>';

export function addToSlide(deck, part, node) {
  insertLast(deck.tree(part), node);
  part.touch();
  return node;
}
export function adjustmentsXml(adjustments) {
  const list = Object.entries(adjustments || {});
  return list.length ? `<a:avLst>${list.map(([name, value]) => `<a:gd name="${name}" fmla="val ${whole(value)}"/>`).join('')}</a:avLst>` : '<a:avLst/>';
}
// A theme can say how new shapes, lines and text boxes should look.
function themeDefault(deck, part, name) {
  const theme = deck.themePartOf(part);
  return theme ? theme.root.path(`a:objectDefaults/${name}`) : null;
}
function applyThemeDefault(shape, defaults) {
  if (!defaults) return;
  const source = defaults.child('a:spPr');
  const properties = propertiesOf(shape);
  if (source) for (const node of source.elements) if (!['a:xfrm', 'a:prstGeom', 'a:custGeom'].includes(node.name)) { properties.remove(node.name); properties.place(node.clone(), ORDER.shapeProperties); }
  const body = shape.child('p:txBody');
  for (const name of ['a:bodyPr', 'a:lstStyle']) {
    const wanted = defaults.child(name);
    if (body && wanted) { const old = body.child(name); if (old) old.replaceWith(wanted.clone()); else body.place(wanted.clone(), ORDER.textBody); }
  }
  const style = defaults.child('a:style');
  if (style) { const old = shape.child('p:style'); const copy = style.clone(); copy.name = 'p:style'; if (old) old.replaceWith(copy); else shape.place(copy, ORDER.shape); }
}

const NAMES = { rect: 'Rectangle', roundRect: 'Rounded Rectangle', ellipse: 'Oval', triangle: 'Triangle', line: 'Straight Connector', rightArrow: 'Right Arrow', leftArrow: 'Left Arrow', star5: '5-Point Star', diamond: 'Diamond', wedgeRoundRectCallout: 'Speech Bubble' };
export const readableName = preset => NAMES[preset] || preset.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/^./, letter => letter.toUpperCase());

export function createShape(deck, part, preset, frame, { adjustments = null, text = '' } = {}) {
  const id = deck.nextShapeId(part);
  const shape = fragment(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${readableName(preset)} ${id - 1}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${place(frame)}<a:prstGeom prst="${preset}">${adjustmentsXml(adjustments)}</a:prstGeom></p:spPr>${SHAPE_STYLE}<p:txBody><a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:endParaRPr lang="en-GB"/></a:p></p:txBody></p:sp>`);
  applyThemeDefault(shape, themeDefault(deck, part, 'a:spDef'));
  if (text) shape.path('p:txBody/a:p').insertBefore(shape.path('p:txBody/a:p/a:endParaRPr'), element('a:r', null, [element('a:rPr', { lang: 'en-GB' }), textElement('a:t', text)]));
  return addToSlide(deck, part, shape);
}
export function createTextBox(deck, part, frame, { text = '', wrap = true, vertical = false } = {}) {
  const id = deck.nextShapeId(part);
  const run = text ? `<a:r><a:rPr lang="en-GB"/><a:t/></a:r>` : '<a:endParaRPr lang="en-GB"/>';
  const shape = fragment(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="TextBox ${id - 1}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${place(frame)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="${wrap ? 'square' : 'none'}"${vertical ? ' vert="vert"' : ''} rtlCol="0"><a:spAutoFit/></a:bodyPr><a:lstStyle/><a:p>${run}</a:p></p:txBody></p:sp>`);
  applyThemeDefault(shape, themeDefault(deck, part, 'a:txDef'));
  if (text) shape.descendant('a:t').replaceWith(textElement('a:t', text));
  return addToSlide(deck, part, shape);
}
export function createLine(deck, part, preset, frame, { head = false, tail = false, start = null, end = null } = {}) {
  const id = deck.nextShapeId(part);
  const ends = `${head ? '<a:headEnd type="triangle"/>' : ''}${tail ? '<a:tailEnd type="triangle"/>' : ''}`;
  const kind = /^curved/.test(preset) ? 'Curved Connector' : /^bent/.test(preset) ? 'Elbow Connector' : head || tail ? 'Straight Arrow Connector' : 'Straight Connector';
  const shape = fragment(`<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="${kind} ${id - 1}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${place(frame)}<a:prstGeom prst="${preset}">${adjustmentsXml(frame.adjustments)}</a:prstGeom>${ends ? `<a:ln>${ends}</a:ln>` : ''}</p:spPr>${LINE_STYLE}</p:cxnSp>`);
  const defaults = themeDefault(deck, part, 'a:lnDef');
  if (defaults) { applyThemeDefault(shape, defaults); if (ends) { const line = propertiesOf(shape).ensure('a:ln', ORDER.shapeProperties); for (const node of fragment(`<a:ln>${ends}</a:ln>`).elements) { line.remove(node.name); line.place(node.clone(), ORDER.line); } } }
  setConnection(shape, 'start', start);
  setConnection(shape, 'end', end);
  return addToSlide(deck, part, shape);
}
// connection: { id, site } or null
export function setConnection(connector, which, connection) {
  const holder = connector.path('p:nvCxnSpPr/p:cNvCxnSpPr');
  if (!holder) return;
  const name = which === 'start' ? 'a:stCxn' : 'a:endCxn';
  holder.remove(name);
  if (connection) holder.place(element(name, { id: connection.id, idx: connection.site }), ['a:cxnSpLocks', 'a:stCxn', 'a:endCxn', 'a:extLst']);
}
export function getConnection(connector, which) {
  const node = connector.path(`p:nvCxnSpPr/p:cNvCxnSpPr/${which === 'start' ? 'a:stCxn' : 'a:endCxn'}`);
  return node ? { id: node.number('id'), site: node.number('idx') } : null;
}

// points: [[x, y], …] in EMU on the slide. commands may carry curves: {type, points}
export function createFreeform(deck, part, points, { closed = false, name = 'Freeform', line = null, fill = null } = {}) {
  const box = boundsOf(points.map(([x, y]) => ({ x, y })));
  const width = Math.max(1, whole(box.width));
  const height = Math.max(1, whole(box.height));
  const at = ([x, y]) => `<a:pt x="${whole(x - box.left)}" y="${whole(y - box.top)}"/>`;
  const steps = points.slice(1).map(point => `<a:lnTo>${at(point)}</a:lnTo>`).join('');
  return createCustom(deck, part, { x: box.left, y: box.top, width, height }, `<a:path w="${width}" h="${height}"><a:moveTo>${at(points[0])}</a:moveTo>${steps}${closed ? '<a:close/>' : ''}</a:path>`, { name, line, fill: closed ? fill : fill || { kind: 'none' } });
}
export function createCustom(deck, part, frame, pathXml, { name = 'Freeform', line = null, fill = null } = {}) {
  const id = deck.nextShapeId(part);
  const shape = fragment(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name} ${id - 1}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${place(frame)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>${pathXml}</a:pathLst></a:custGeom></p:spPr>${SHAPE_STYLE}<p:txBody><a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:endParaRPr lang="en-GB"/></a:p></p:txBody></p:sp>`);
  addToSlide(deck, part, shape);
  if (fill) setFill(part, shape, fill);
  if (line) setLine(part, shape, line);
  return shape;
}

const SVG_EXTENSION = '{96DAC541-7B7A-43D3-8B79-37D633B846F1}';
// picture: { bytes, extension, type, svg?: bytes }
export function addPicturePart(deck, part, picture) {
  const media = deck.package.addMedia(picture.bytes, picture.extension, picture.type);
  const relationId = part.relate(media, REL.image);
  let vector = null;
  if (picture.svg) vector = part.relate(deck.package.addMedia(picture.svg, 'svg', 'image/svg+xml'), REL.image);
  return { relationId, vector };
}
const blipXml = ({ relationId, vector }) => (vector ? `<a:blip r:embed="${relationId}"><a:extLst><a:ext uri="${SVG_EXTENSION}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${vector}"/></a:ext></a:extLst></a:blip>` : `<a:blip r:embed="${relationId}"/>`);
// The picture of a picture bullet: a link to it, ready for a:buBlip.
export const pictureBlip = (deck, part, picture) => fragment(blipXml(addPicturePart(deck, part, picture)));
export function createPicture(deck, part, picture, frame, { name = 'Picture', description = '', crop = null } = {}) {
  const ids = addPicturePart(deck, part, picture);
  const id = deck.nextShapeId(part);
  const shape = fragment(`<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${name} ${id - 1}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill>${blipXml(ids)}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${place(frame)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`);
  if (description) drawingProperties(shape).set('descr', description);
  addToSlide(deck, part, shape);
  if (crop) setCrop(part, shape, crop);
  return shape;
}
export function replacePicture(deck, part, shape, picture) {
  const source = shape.child('p:blipFill');
  const before = [...relationIds(source)];
  const ids = addPicturePart(deck, part, picture);
  const blip = source.child('a:blip');
  const next = fragment(blipXml(ids));
  for (const node of blip ? blip.elements : []) if (node.name !== 'a:extLst') next.place(node.clone(), ORDER.blip);
  if (blip) blip.replaceWith(next); else source.insertAt(0, next);
  source.remove('a:srcRect');
  releaseRelations(part, before);
  part.touch();
}
export function setCrop(part, shape, crop) {
  const source = shape.child('p:blipFill');
  source.remove('a:srcRect');
  const edges = Object.entries({ l: crop.l, t: crop.t, r: crop.r, b: crop.b }).filter(([, value]) => Math.abs(value) > 0.00001);
  if (edges.length) source.place(element('a:srcRect', Object.fromEntries(edges.map(([key, value]) => [key, whole(value * 100000)]))), ORDER.blipFill);
  part.touch();
}

// film: { bytes, extension, type }, poster: { bytes, extension, type }
export function createFilm(deck, part, film, poster, frame, { kind = 'video', name = 'Video' } = {}) {
  const media = deck.package.addMedia(film.bytes, film.extension, film.type);
  const linkId = part.relate(media, kind === 'audio' ? REL.audio : REL.video);
  const mediaId = part.relate(media, REL.media);
  const shape = createPicture(deck, part, poster, frame, { name });
  drawingProperties(shape).append(element('a:hlinkClick', { 'r:id': '', action: 'ppaction://media' }));
  const properties = applicationProperties(shape);
  properties.append(element(kind === 'audio' ? 'a:audioFile' : 'a:videoFile', { 'r:link': linkId }));
  properties.append(fragment(`<p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}"><p14:media xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" r:embed="${mediaId}"/></p:ext></p:extLst>`));
  let timing = part.root.child('p:timing');
  if (!timing) { timing = fragment('<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst/></p:cTn></p:par></p:tnLst></p:timing>'); part.root.place(timing, ORDER.slide); }
  const list = timing.path('p:tnLst/p:par/p:cTn') ? timing.path('p:tnLst/p:par/p:cTn').ensure('p:childTnLst') : null;
  let highest = 0;
  for (const node of timing.descendants('p:cTn')) highest = Math.max(highest, node.number('id'));
  if (list) list.append(fragment(`<p:${kind}><p:cMediaNode vol="80000"><p:cTn id="${highest + 1}" fill="hold" display="0"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="${shapeId(shape)}"/></p:tgtEl></p:cMediaNode></p:${kind}>`));
  part.touch();
  return shape;
}

export function createGraphicFrame(deck, part, frame, name, uri, body) {
  const id = deck.nextShapeId(part);
  const shape = fragment(`<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="${name} ${id - 1}"/><p:cNvGraphicFramePr>${uri.endsWith('table') ? '<a:graphicFrameLocks noGrp="1"/>' : ''}</p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${whole(frame.x)}" y="${whole(frame.y)}"/><a:ext cx="${whole(frame.width)}" cy="${whole(frame.height)}"/></p:xfrm><a:graphic><a:graphicData uri="${uri}"/></a:graphic></p:graphicFrame>`);
  shape.path('a:graphic/a:graphicData').append(body);
  return addToSlide(deck, part, shape);
}

// ---------------------------------------------------------------------------
// Fill, line and effects
// ---------------------------------------------------------------------------
// fill: {kind:'none'} | {kind:'solid', color} | {kind:'gradient', type, angle, stops:[{position, color}]}
//     | {kind:'pattern', preset, foreground, background} | {kind:'picture', picture|relationId, opacity, tile}
export function fillNode(fill, deck = null, part = null) {
  if (!fill || fill.kind === 'none') return element('a:noFill');
  if (fill.kind === 'group') return element('a:grpFill');
  if (fill.kind === 'solid') return element('a:solidFill', null, [colorNode(fill.color)]);
  if (fill.kind === 'gradient') {
    const node = element('a:gradFill', { flip: 'none', rotWithShape: '1' }, [element('a:gsLst', null, [...fill.stops].sort((a, b) => a.position - b.position).map(stop => element('a:gs', { pos: whole(clamp(stop.position, 0, 1) * 100000) }, [colorNode(stop.color)])))]);
    const type = fill.type || 'linear';
    if (type === 'linear') node.append(element('a:lin', { ang: toAngle(normaliseDegrees(fill.angle || 0)), scaled: '0' }));
    else { const focus = fill.focus || { l: 0.5, t: 0.5, r: 0.5, b: 0.5 }; node.append(element('a:path', { path: type }, [element('a:fillToRect', Object.fromEntries(Object.entries(focus).map(([key, value]) => [key, whole(value * 100000)])))])); }
    return node;
  }
  if (fill.kind === 'pattern') return element('a:pattFill', { prst: fill.preset }, [element('a:fgClr', null, [colorNode(fill.foreground)]), element('a:bgClr', null, [colorNode(fill.background)])]);
  if (fill.kind === 'picture') {
    const ids = fill.picture ? addPicturePart(deck, part, fill.picture) : { relationId: fill.relationId, vector: null };
    const node = fragment(`<a:blipFill dpi="0" rotWithShape="1">${blipXml(ids)}<a:srcRect/>${fill.tile ? `<a:tile tx="0" ty="0" sx="${whole((fill.tile.scaleX || 1) * 100000)}" sy="${whole((fill.tile.scaleY || 1) * 100000)}" flip="none" algn="tl"/>` : '<a:stretch><a:fillRect/></a:stretch>'}</a:blipFill>`);
    if (fill.opacity !== undefined && fill.opacity < 1) node.child('a:blip').place(element('a:alphaModFix', { amt: whole(fill.opacity * 100000) }), ORDER.blip);
    return node;
  }
  return element('a:noFill');
}
const orderFor = shape => (shape.name === 'p:grpSp' ? ORDER.groupProperties : ORDER.shapeProperties);
export function setFill(part, shape, fill, deck = null) {
  if (shape.name === 'p:grpSp' && fill && fill.kind !== 'group') { for (const child of shapesIn(shape)) setFill(part, child, fill, deck); return; }
  if (shape.name === 'p:cxnSp' || shape.name === 'p:graphicFrame') return;
  const properties = propertiesOf(shape);
  const before = [...relationIds(properties)];
  properties.replaceGroup(FILL_GROUP, fillNode(fill, deck, part), orderFor(shape));
  releaseRelations(part, before);
  part.touch();
}
// line: any of { fill, width (px), dash, compound, cap, join, head, tail }
export function changeLineNode(node, line) {
  if (line.width !== undefined) node.set('w', whole(line.width * 9525));
  if (line.cap !== undefined) node.set('cap', line.cap);
  if (line.compound !== undefined) node.set('cmpd', line.compound);
  if (line.fill) node.replaceGroup(FILL_GROUP, fillNode(line.fill), ORDER.line);
  if (line.dash !== undefined) node.replaceGroup(['a:prstDash', 'a:custDash'], element('a:prstDash', { val: line.dash }), ORDER.line);
  if (line.join !== undefined) node.replaceGroup(['a:round', 'a:bevel', 'a:miter'], line.join === 'miter' ? element('a:miter', { lim: '800000' }) : element(`a:${line.join}`), ORDER.line);
  for (const [key, name] of [['head', 'a:headEnd'], ['tail', 'a:tailEnd']]) {
    if (line[key] === undefined) continue;
    node.remove(name);
    node.place(line[key] ? element(name, { type: line[key].type, w: line[key].width || 'med', len: line[key].length || 'med' }) : element(name, { type: 'none' }), ORDER.line);
  }
}
export function setLine(part, shape, line) {
  if (shape.name === 'p:grpSp') { for (const child of shapesIn(shape)) setLine(part, child, line); return; }
  if (shape.name === 'p:graphicFrame') return;
  changeLineNode(propertiesOf(shape).ensure('a:ln', ORDER.shapeProperties), line);
  part.touch();
}
// effects: { shadow, innerShadow, glow, softEdge, reflection, blur }, each null to remove
export function setEffects(part, shape, effects, current = {}) {
  if (shape.name === 'p:grpSp' || shape.name === 'p:graphicFrame') { if (shape.name === 'p:grpSp') for (const child of shapesIn(shape)) setEffects(part, child, effects); return; }
  const properties = propertiesOf(shape);
  let list = properties.child('a:effectLst');
  if (!list) {
    list = element('a:effectLst');
    // Keep what the shape's style was already giving it.
    for (const node of effectNodes(current)) list.place(node, ORDER.effects);
    properties.remove('a:effectDag');
    properties.place(list, orderFor(shape));
  }
  const tags = { shadow: ['a:outerShdw', 'a:prstShdw'], innerShadow: ['a:innerShdw'], glow: ['a:glow'], softEdge: ['a:softEdge'], reflection: ['a:reflection'], blur: ['a:blur'] };
  for (const key of Object.keys(effects)) for (const tag of tags[key] || []) list.remove(tag);
  for (const node of effectNodes(effects)) list.place(node, ORDER.effects);
  part.touch();
}
const asColor = color => (color.scheme || color.hex ? color : { hex: [color.r, color.g, color.b].map(value => Math.round(value).toString(16).padStart(2, '0')).join('').toUpperCase(), alpha: Math.round((color.a === undefined ? 1 : color.a) * 100000) });
function effectNodes(effects) {
  const nodes = [];
  const { shadow, innerShadow, glow, softEdge, reflection, blur } = effects;
  if (shadow) nodes.push(element('a:outerShdw', { blurRad: whole(shadow.blur * 9525), dist: whole(shadow.distance * 9525), dir: toAngle(normaliseDegrees(shadow.direction || 0)), sx: shadow.scaleX && shadow.scaleX !== 1 ? whole(shadow.scaleX * 100000) : null, sy: shadow.scaleY && shadow.scaleY !== 1 ? whole(shadow.scaleY * 100000) : null, kx: shadow.skewX ? toAngle(shadow.skewX) : null, algn: shadow.align || 'ctr', rotWithShape: '0' }, [colorNode(asColor(shadow.color))]));
  if (innerShadow) nodes.push(element('a:innerShdw', { blurRad: whole(innerShadow.blur * 9525), dist: whole(innerShadow.distance * 9525), dir: toAngle(normaliseDegrees(innerShadow.direction || 0)) }, [colorNode(asColor(innerShadow.color))]));
  if (glow) nodes.push(element('a:glow', { rad: whole(glow.radius * 9525) }, [colorNode(asColor(glow.color))]));
  if (softEdge) nodes.push(element('a:softEdge', { rad: whole(softEdge.radius * 9525) }));
  if (reflection) nodes.push(element('a:reflection', { blurRad: whole((reflection.blur || 0) * 9525), stA: whole((reflection.startOpacity === undefined ? 0.5 : reflection.startOpacity) * 100000), endA: whole((reflection.endOpacity || 0) * 100000), endPos: whole((reflection.endPosition || 0.5) * 100000), dist: whole((reflection.distance || 0) * 9525), dir: '5400000', sy: '-100000', algn: 'bl', rotWithShape: '0' }));
  if (blur) nodes.push(element('a:blur', { rad: whole(blur.radius * 9525), grow: '0' }));
  return nodes;
}
// changes: any of { opacity, brightness, contrast, saturation, grayscale, duotone, blackAndWhite }
export function setPictureLook(part, shape, changes) {
  const blip = shape.path('p:blipFill/a:blip');
  if (!blip) return;
  if (changes.reset) for (const name of ['a:alphaModFix', 'a:lum', 'a:grayscl', 'a:biLevel', 'a:duotone', 'a:clrChange']) blip.remove(name);
  if (changes.opacity !== undefined) { blip.remove('a:alphaModFix'); if (changes.opacity < 1) blip.place(element('a:alphaModFix', { amt: whole(changes.opacity * 100000) }), ORDER.blip); }
  if (changes.brightness !== undefined || changes.contrast !== undefined) {
    const old = blip.child('a:lum');
    const bright = changes.brightness !== undefined ? changes.brightness : old ? old.number('bright') / 100000 : 0;
    const contrast = changes.contrast !== undefined ? changes.contrast : old ? old.number('contrast') / 100000 : 0;
    blip.remove('a:lum');
    if (bright || contrast) blip.place(element('a:lum', { bright: bright ? whole(bright * 100000) : null, contrast: contrast ? whole(contrast * 100000) : null }), ORDER.blip);
  }
  if (changes.recolour !== undefined) {
    for (const name of ['a:grayscl', 'a:biLevel', 'a:duotone']) blip.remove(name);
    const { recolour } = changes;
    if (recolour === 'grayscale') blip.place(element('a:grayscl'), ORDER.blip);
    else if (recolour === 'blackwhite') blip.place(element('a:biLevel', { thresh: '50000' }), ORDER.blip);
    else if (recolour === 'sepia') blip.place(fragment('<a:duotone><a:prstClr val="black"/><a:srgbClr val="D9C3A5"><a:tint val="50000"/><a:satMod val="180000"/></a:srgbClr></a:duotone>'), ORDER.blip);
    else if (recolour) blip.place(element('a:duotone', null, [element('a:schemeClr', { val: recolour }, [element('a:shade', { val: '45000' }), element('a:satMod', { val: '135000' })]), element('a:prstClr', { val: 'white' })]), ORDER.blip);
  }
  part.touch();
}

// A picture given a different outline, or any shape turned into another.
export function changeGeometry(part, shape, preset, adjustments = null) {
  const properties = propertiesOf(shape);
  properties.remove('a:custGeom', 'a:prstGeom');
  properties.place(fragment(`<a:prstGeom prst="${preset}">${adjustmentsXml(adjustments)}</a:prstGeom>`), ORDER.shapeProperties);
  part.touch();
}
export function setAdjustments(part, shape, adjustments) {
  const node = propertiesOf(shape).child('a:prstGeom');
  if (!node) return;
  const list = node.ensure('a:avLst');
  list.clear();
  for (const [name, value] of Object.entries(adjustments)) list.append(element('a:gd', { name, fmla: `val ${whole(value)}` }));
  part.touch();
}

// ---------------------------------------------------------------------------
// Placeholders
// ---------------------------------------------------------------------------
// Turns a placeholder into an ordinary shape that looks the same.
// A look copied from the master may use a picture (as a bullet, say). The copy
// needs its own link to that picture.
function borrow(node, from, to) {
  const copy = node.clone();
  if (!from || from === to) return copy;
  for (const picture of [...copy.descendants('a:blip')]) for (const name of ['r:embed', 'r:link']) {
    if (!picture.has(name)) continue;
    const relation = from.relation(picture.get(name));
    const target = relation && !relation.external ? from.owner.part(relation.target) : null;
    picture.set(name, target ? to.relate(target, relation.type) : relation && relation.external ? to.relate(relation.target, relation.type, { external: true }) : null);
  }
  return copy;
}
export function detachPlaceholder(shape, context) {
  const placeholder = placeholderOf(shape);
  if (!placeholder) return;
  const chain = context.chain(shape);
  const transform = context.transform(shape);
  const properties = propertiesOf(shape);
  if (transform && !transformNode(shape)) writeTransform(shape, transform);
  if (shape.name === 'p:sp' && properties) {
    for (const link of chain.slice(1)) {
      const source = propertiesOf(link.shape);
      if (!source) continue;
      const have = names => properties.elements.some(node => names.includes(node.name));
      for (const node of source.elements) {
        if (node.name === 'a:xfrm') continue;
        const group = ['a:prstGeom', 'a:custGeom'].includes(node.name) ? ['a:prstGeom', 'a:custGeom'] : FILL_GROUP.includes(node.name) ? FILL_GROUP : [node.name];
        if (!have(group)) properties.place(borrow(node, link.part, context.part), ORDER.shapeProperties);
      }
    }
    if (!properties.child('a:prstGeom') && !properties.child('a:custGeom')) properties.place(fragment('<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'), ORDER.shapeProperties);
    const body = shape.child('p:txBody');
    if (body) {
      const own = body.ensure('a:bodyPr', ORDER.textBody);
      for (const link of chain.slice(1)) {
        const source = link.shape.path('p:txBody/a:bodyPr');
        if (!source) continue;
        for (const [name, value] of Object.entries(source.attributes)) if (!own.has(name)) own.set(name, value);
        if (!own.elements.some(node => /[aA]utofit$|AutoFit$/.test(node.name))) for (const node of source.elements) if (/[aA]utofit$|AutoFit$/.test(node.name)) own.place(node.clone(), ORDER.body);
      }
      body.ensure('a:lstStyle', ORDER.textBody).replaceWith(flattenListStyle(shape, context));
    }
  }
  placeholder.detach();
  context.chains.delete(shape);
}
// One list style holding everything the placeholder was inheriting.
function flattenListStyle(shape, context) {
  const group = family(placeholderOf(shape));
  const roots = context.textStyleRoots;
  const layers = [{ list: group === 'title' ? roots.title : ['dt', 'ftr', 'sldNum', 'hdr'].includes(group) ? roots.other : roots.body, part: context.master }];
  for (const link of context.chain(shape).slice().reverse()) { const body = link.shape.child('p:txBody'); if (body && body.child('a:lstStyle')) layers.push({ list: body.child('a:lstStyle'), part: link.part }); }
  const result = element('a:lstStyle');
  for (const layer of layers) {
    for (const own of layer.list ? layer.list.elements : []) {
      if (!/^a:lvl\dpPr$/.test(own.name)) continue;
      const level = borrow(own, layer.part, context.part);
      const mine = result.child(level.name);
      if (!mine) { result.place(level, ORDER.listStyle); continue; }
      mergeProperties(mine, level, ORDER.paragraph);
    }
  }
  return result;
}
const GROUPS = [FILL_GROUP, ['a:buNone', 'a:buAutoNum', 'a:buChar', 'a:buBlip'], ['a:buClrTx', 'a:buClr'], ['a:buSzTx', 'a:buSzPct', 'a:buSzPts'], ['a:buFontTx', 'a:buFont'], ['a:effectLst', 'a:effectDag']];
function mergeProperties(target, source, order) {
  for (const [name, value] of Object.entries(source.attributes)) target.set(name, value);
  for (const node of source.elements) {
    if (node.name === 'a:defRPr' && target.child('a:defRPr')) { mergeProperties(target.child('a:defRPr'), node, ORDER.run); continue; }
    const group = GROUPS.find(names => names.includes(node.name)) || [node.name];
    target.replaceGroup(group, node.clone(), order);
  }
}

export function setFooters(deck, parts, { date = null, dateText = '', footer = null, number = false, skipTitle = false }) {
  for (const part of parts) {
    const layout = deck.layoutOf(part);
    if (!layout) continue;
    const isTitle = layout.root.get('type') === 'title';
    const tree = deck.tree(part);
    for (const shape of shapesIn(tree)) { const node = placeholderOf(shape); if (node && ['dt', 'ftr', 'sldNum'].includes(node.get('type'))) shapeHolder(shape).detach(); }
    if (!(skipTitle && isTitle)) {
      const sources = [...shapesIn(deck.tree(layout)), ...shapesIn(deck.tree(deck.masterOf(part)))];
      const add = (type, name, body) => {
        const source = sources.map(placeholderOf).find(node => node && node.get('type') === type);
        if (!source) return;
        const id = deck.nextShapeId(part);
        insertLast(tree, fragment(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name} ${id - 1}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${type}"${source.has('sz') ? ` sz="${source.get('sz')}"` : ''}${source.has('idx') ? ` idx="${source.get('idx')}"` : ''}/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${body}</a:p></p:txBody></p:sp>`));
      };
      if (date === 'auto') add('dt', 'Date Placeholder', `<a:fld id="{B2A1F3C4-5D6E-4F70-8A9B-0C1D2E3F4A5B}" type="datetime1"><a:rPr lang="en-GB"/><a:t>${new Date().toLocaleDateString('en-GB')}</a:t></a:fld><a:endParaRPr lang="en-GB"/>`);
      if (date === 'fixed') add('dt', 'Date Placeholder', '<a:r><a:rPr lang="en-GB"/><a:t/></a:r>');
      if (footer !== null) add('ftr', 'Footer Placeholder', '<a:r><a:rPr lang="en-GB"/><a:t/></a:r>');
      if (number) add('sldNum', 'Slide Number Placeholder', `<a:fld id="{7C3B2A19-8E4D-4C5F-9A6B-1D2E3F4A5B6C}" type="slidenum"><a:rPr lang="en-GB"/><a:t>${deck.slideNumber(part) || ''}</a:t></a:fld><a:endParaRPr lang="en-GB"/>`);
      for (const shape of shapesIn(tree)) {
        const node = placeholderOf(shape);
        const text = node && node.get('type') === 'ftr' ? footer : node && node.get('type') === 'dt' && date === 'fixed' ? dateText : null;
        const target = text !== null ? shape.descendant('a:t') : null;
        if (target) target.replaceWith(textElement('a:t', text));
      }
    }
    part.touch();
  }
}

// ---------------------------------------------------------------------------
// Backgrounds and slide size
// ---------------------------------------------------------------------------
export function setBackground(deck, part, fill) {
  const data = part.root.child('p:cSld');
  const before = data.child('p:bg') ? [...relationIds(data.child('p:bg'))] : [];
  data.remove('p:bg');
  if (fill) data.place(element('p:bg', null, [element('p:bgPr', null, [fillNode(fill, deck, part), element('a:effectLst')])]), ORDER.slideData);
  releaseRelations(part, before);
  part.touch();
}

// mode: 'fit' keeps everything visible, 'fill' lets edges run over, 'none' leaves shapes alone.
export function resizeSlides(deck, width, height, mode = 'fit') {
  const old = deck.slideSize;
  const size = deck.presentation.ensure('p:sldSz', ORDER.presentation);
  size.set('cx', whole(width));
  size.set('cy', whole(height));
  const ratio = width / height;
  size.set('type', Math.abs(ratio - 4 / 3) < 0.005 ? 'screen4x3' : null);
  deck.presentationPart.touch();
  if (mode === 'none') return;
  const scale = mode === 'fill' ? Math.max(width / old.width, height / old.height) : Math.min(width / old.width, height / old.height);
  const shiftX = (width - old.width * scale) / 2;
  const shiftY = (height - old.height * scale) / 2;
  for (const part of [...deck.masters, ...deck.layouts, ...deck.slides.map(slide => slide.part)]) {
    const isSlide = deck.kindOf(part) === 'slide';
    for (const shape of shapesIn(deck.tree(part))) {
      const node = transformNode(shape);
      if (!node || !node.child('a:off') || !node.child('a:ext')) continue;
      const own = readTransform(node);
      // Layouts stretch to the new page. A slide's own pictures and shapes keep their proportions.
      const stretch = !isSlide;
      const next = stretch
        ? { ...own, x: own.x * (width / old.width), y: own.y * (height / old.height), width: own.width * (width / old.width), height: own.height * (height / old.height) }
        : { ...own, x: own.x * scale + shiftX, y: own.y * scale + shiftY, width: own.width * scale, height: own.height * scale };
      writeTransform(shape, next);
      if (shape.name === 'p:graphicFrame') scaleTable(shape, stretch ? width / old.width : scale, stretch ? height / old.height : scale);
    }
    part.touch();
  }
}
export function scaleTable(shape, scaleX, scaleY) {
  const table = shape.path('a:graphic/a:graphicData/a:tbl');
  if (!table) return;
  for (const column of table.child('a:tblGrid').all('a:gridCol')) column.set('w', Math.max(9525, whole(column.number('w') * scaleX)));
  for (const row of table.all('a:tr')) row.set('h', Math.max(0, whole(row.number('h') * scaleY)));
}

// ---------------------------------------------------------------------------
// Connectors
// ---------------------------------------------------------------------------
// start and end: { x, y, direction: 'left'|'right'|'up'|'down'|null, box } in EMU.
const STEP = { right: [1, 0], left: [-1, 0], down: [0, 1], up: [0, -1] };
const OPPOSITE = { right: 'left', left: 'right', up: 'down', down: 'up' };
export function directionOf(angle) {
  const turn = normaliseDegrees(angle);
  if (turn < 45 || turn >= 315) return 'right';
  if (turn < 135) return 'down';
  return turn < 225 ? 'left' : 'up';
}

// A route of level and upright stretches from one point to the other that leaves
// and arrives the right way and goes round the two shapes.
export function elbowRoute(start, end, margin = 228600) {
  const horizontal = Math.abs(end.x - start.x) >= Math.abs(end.y - start.y);
  const from = start.direction || (horizontal ? (end.x >= start.x ? 'right' : 'left') : end.y >= start.y ? 'down' : 'up');
  const to = end.direction || OPPOSITE[start.direction ? (Math.abs(end.x - start.x) >= Math.abs(end.y - start.y) ? (end.x >= start.x ? 'right' : 'left') : end.y >= start.y ? 'down' : 'up') : from];
  const boxes = [start.box, end.box].filter(Boolean);
  const xs = new Set([start.x, end.x, (start.x + end.x) / 2]);
  const ys = new Set([start.y, end.y, (start.y + end.y) / 2]);
  for (const box of boxes) { xs.add(box.left - margin); xs.add(box.right + margin); ys.add(box.top - margin); ys.add(box.bottom + margin); }
  if (boxes.length === 2) {
    const [a, b] = boxes;
    if (a.right < b.left) xs.add((a.right + b.left) / 2); if (b.right < a.left) xs.add((b.right + a.left) / 2);
    if (a.bottom < b.top) ys.add((a.bottom + b.top) / 2); if (b.bottom < a.top) ys.add((b.bottom + a.top) / 2);
  }
  for (const point of [start, end]) { for (const sign of [-1, 1]) { xs.add(point.x + sign * margin); ys.add(point.y + sign * margin); } }
  const columns = [...xs].sort((a, b) => a - b);
  const rows = [...ys].sort((a, b) => a - b);
  const inside = (x1, y1, x2, y2) => boxes.some(box => Math.max(x1, x2) > box.left + 1 && Math.min(x1, x2) < box.right - 1 && Math.max(y1, y2) > box.top + 1 && Math.min(y1, y2) < box.bottom - 1);
  const goal = `${columns.indexOf(end.x)},${rows.indexOf(end.y)}`;
  const middleX = (start.x + end.x) / 2;
  const middleY = (start.y + end.y) / 2;
  // Dijkstra over the grid, with a price for every corner.
  const queue = [{ c: columns.indexOf(start.x), r: rows.indexOf(start.y), heading: from, cost: 0, before: null }];
  const best = new Map();
  let found = null;
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const here = queue.shift();
    const key = `${here.c},${here.r},${here.heading}`;
    if (best.has(key) && best.get(key) <= here.cost) continue;
    best.set(key, here.cost);
    if (`${here.c},${here.r}` === goal && here.before && here.heading === OPPOSITE[to]) { found = here; break; }
    for (const [heading, [dx, dy]] of Object.entries(STEP)) {
      if (heading === OPPOSITE[here.heading] || (!here.before && heading !== from)) continue;
      const c = here.c + dx;
      const r = here.r + dy;
      if (c < 0 || r < 0 || c >= columns.length || r >= rows.length) continue;
      const [x1, y1, x2, y2] = [columns[here.c], rows[here.r], columns[c], rows[r]];
      const length = Math.abs(x2 - x1) + Math.abs(y2 - y1);
      const turn = heading === here.heading ? 0 : margin * 3 + (dx ? Math.abs(y1 - middleY) : Math.abs(x1 - middleX)) * 0.01;
      queue.push({ c, r, heading, cost: here.cost + length + turn + (inside(x1, y1, x2, y2) ? length * 6 + margin * 4 : 0), before: here });
    }
  }
  if (!found) return [[start.x, start.y], [end.x, start.y], [end.x, end.y]];
  const points = [];
  for (let node = found; node; node = node.before) points.unshift([columns[node.c], rows[node.r]]);
  return points.filter((point, index) => index === 0 || index === points.length - 1 || !((points[index - 1][0] === point[0] && points[index + 1][0] === point[0]) || (points[index - 1][1] === point[1] && points[index + 1][1] === point[1])));
}

// The frame, preset and adjustments that draw a route with PowerPoint's connectors.
export function connectorFrame(kind, start, end) {
  const straight = () => ({ preset: kind === 'line' ? 'line' : 'straightConnector1', x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y), rotation: 0, flipH: end.x < start.x, flipV: end.y < start.y, adjustments: {} });
  if (kind === 'line' || kind === 'straight') return straight();
  const route = elbowRoute(start, end);
  const pieces = route.length - 1;
  const stem = kind === 'curved' ? 'curvedConnector' : 'bentConnector';
  if (pieces <= 1) return { ...straight(), preset: `${stem}3`, adjustments: { adj1: 50000 } };
  const count = Math.min(5, pieces);
  // Turned so that the first stretch runs along the shape's own x axis.
  const upright = route[0][0] === route[1][0];
  const local = ([x, y]) => (upright ? [y, -x] : [x, y]);      // a quarter turn back
  const points = route.map(local);
  const [sx, sy] = points[0];
  const [ex, ey] = points[points.length - 1];
  const width = Math.abs(ex - sx);
  const height = Math.abs(ey - sy);
  const flipH = ex < sx;
  const flipV = ey < sy;
  const along = value => whole(((value - sx) * (flipH ? -1 : 1)) / Math.max(width, 1) * 100000);
  const down = value => whole(((value - sy) * (flipV ? -1 : 1)) / Math.max(height, 1) * 100000);
  const adjustments = {};
  if (count >= 3) adjustments.adj1 = along(points[1][0]);
  if (count >= 4) adjustments.adj2 = down(points[2][1]);
  if (count >= 5) adjustments.adj3 = along(points[3][0]);
  const centreX = (start.x + end.x) / 2;
  const centreY = (start.y + end.y) / 2;
  return { preset: `${stem}${count}`, x: centreX - width / 2, y: centreY - height / 2, width, height, rotation: upright ? 90 : 0, flipH, flipV, adjustments };
}
export function routeConnector(part, connector, start, end) {
  const properties = propertiesOf(connector);
  const node = properties.child('a:prstGeom');
  const old = node ? node.get('prst') : 'line';
  const kind = /^curved/.test(old) ? 'curved' : /^bent/.test(old) ? 'elbow' : old === 'line' ? 'line' : 'straight';
  const frame = connectorFrame(kind, start, end);
  writeTransform(connector, frame);
  changeGeometry(part, connector, frame.preset, frame.adjustments);
}
export function siteDirection(site, transform) {
  let { angle } = site;
  if (transform.flipH) angle = 180 - angle;
  if (transform.flipV) angle = -angle;
  return directionOf(angle + (transform.rotationTotal || 0));
}

// ---------------------------------------------------------------------------
// Copying shapes between slides, decks and windows
// ---------------------------------------------------------------------------
function packPart(part, seen) {
  if (seen.has(part.name)) return part.name;
  seen.set(part.name, null);
  const relations = part.relationships.filter(item => ![REL.slide, REL.slideLayout, REL.notesSlide].includes(item.type));
  seen.set(part.name, { type: part.contentType, data: bytesToBase64(part.contentBytes()), relations: relations.map(item => ({ id: item.id, type: item.type, target: item.target, external: Boolean(item.external) })) });
  for (const item of relations) { const other = item.external ? null : part.owner.part(item.target); if (other) packPart(other, seen); }
  return part.name;
}
// Everything needed to put these shapes somewhere else, as plain data.
export function packShapes(deck, part, shapes) {
  const context = SlideContext.of(deck, part);
  const parts = new Map();
  const relations = {};
  const nodes = [...inOrder(shapes).values()].flat().map(holder => {
    const copy = cloneWithNamespaces(holder);
    for (const id of relationIds(holder)) {
      const relation = part.relation(id);
      if (!relation || relations[id]) continue;
      relations[id] = { type: relation.type, external: Boolean(relation.external), target: relation.target };
      const other = relation.external || relation.type === REL.slide ? null : part.owner.part(relation.target);
      if (other) packPart(other, parts);
    }
    const drawing = holder.descendant('dgm:relIds');
    const data = drawing ? part.related(drawing.get('r:dm')) : null;
    const extension = data ? data.root.descendant('dsp:dataModelExt') : null;
    if (extension && part.relation(extension.get('relId'))) { const relation = part.relation(extension.get('relId')); relations[relation.id] = { type: relation.type, external: false, target: relation.target }; packPart(part.owner.part(relation.target), parts); }
    return serializeXml(copy);
  });
  const positions = shapes.map(shape => { const transform = shape.name === 'p:grpSp' ? readTransform(transformNode(shape)) : context.transform(shape); return transform ? { x: transform.x, y: transform.y, width: transform.width, height: transform.height } : null; });
  return { kind: 'polymath-slides', version: 1, slide: deck.slideSize, nodes, positions, relations, parts: Object.fromEntries(parts) };
}
export function unpackShapes(deck, part, packed, { dx = 0, dy = 0, keepPlaceholders = false } = {}) {
  const made = new Map();
  const build = name => {
    if (made.has(name)) return made.get(name);
    const source = packed.parts[name];
    if (!source) return null;
    const bytes = base64ToBytes(source.data);
    if (/^(image|audio|video)\//.test(source.type) || name.startsWith('/ppt/media/')) { const media = deck.package.addMedia(bytes, extensionOf(name), source.type); made.set(name, media); return media; }
    const stem = name.replace(/\d*\.[^./]+$/, '');
    const copy = deck.package.addBytes(deck.package.nextName(stem, name.slice(name.lastIndexOf('.'))), source.type, bytes);
    made.set(name, copy);
    for (const relation of source.relations) {
      const target = relation.external ? null : build(relation.target);
      if (relation.external || target) copy.relationships.push({ id: relation.id, type: relation.type, target: target ? target.name : relation.target, external: relation.external });
    }
    return copy;
  };
  const ids = new Map();
  for (const [id, relation] of Object.entries(packed.relations)) {
    if (relation.type === REL.slide) { const target = deck.package.part(relation.target); if (target) ids.set(id, part.relate(target, REL.slide)); continue; }
    if (relation.external) { ids.set(id, part.relate(relation.target, relation.type, { external: true })); continue; }
    const target = build(relation.target);
    if (target) ids.set(id, part.relate(target, relation.type));
  }
  for (const [, target] of made) for (const node of target.contentType.includes('diagramData') ? target.root.descendants('dsp:dataModelExt') : []) if (ids.has(node.get('relId'))) { node.set('relId', ids.get(node.get('relId'))); target.touch(); }
  const added = [];
  const renumber = new Map();
  const nodes = packed.nodes.map(source => fragment(source));
  let next = deck.nextShapeId(part);
  for (const node of nodes) for (const properties of node.descendants('p:cNvPr')) { const old = properties.get('id'); if (!renumber.has(old)) { renumber.set(old, String(next)); next += 1; } }
  nodes.forEach((node, index) => {
    for (const item of [node, ...node.descendants()]) {
      if (!item.name) continue;
      for (const [name, value] of Object.entries(item.attributes)) if (/^r:/.test(name) && value) { if (ids.has(value)) item.set(name, ids.get(value)); else if (name === 'r:id') item.set(name, ''); else item.set(name, null); }
      if (item.name === 'p:cNvPr') item.set('id', renumber.get(item.get('id')));
      if (item.name === 'a:stCxn' || item.name === 'a:endCxn') { if (renumber.has(item.get('id'))) item.set('id', renumber.get(item.get('id'))); else item.dropMe = true; }
    }
    for (const item of [...node.descendants()].filter(child => child.dropMe)) item.detach();
    const holder = insertLast(deck.tree(part), node);
    const shapes = holder.name === 'mc:AlternateContent' ? shapesIn({ children: [holder] }) : [holder];
    for (const shape of shapes) {
      const placeholder = placeholderOf(shape);
      if (placeholder && !keepPlaceholders) {
        const twin = shapesIn(deck.tree(part)).find(other => other !== shape && placeholderOf(other) && samePlaceholder(placeholderOf(other), placeholder));
        const context = SlideContext.of(deck, part);
        const home = context.chain(shape).length > 1;
        if (twin && isEmptyPlaceholder(twin) && home) { shapeHolder(twin).replaceWith(shapeHolder(shape).detach() || shape); } else if (twin || !home) {
          const position = packed.positions[index];
          if (!transformNode(shape) && position) writeTransform(shape, { ...position, rotation: 0 });
          detachPlaceholder(shape, context);
        }
      }
      const transform = transformNode(shape);
      if (transform && (dx || dy)) { const own = readTransform(transform); writeTransform(shape, { ...own, x: own.x + dx, y: own.y + dy }); }
      if (shape.parent) added.push(shape);
    }
  });
  part.touch();
  return added;
}

// ---------------------------------------------------------------------------
// Carrying a look from one shape to another
// ---------------------------------------------------------------------------
export function copyLook(shape) {
  const properties = propertiesOf(shape);
  const body = shape.child('p:txBody');
  const paragraph = body ? body.child('a:p') : null;
  const run = paragraph ? paragraph.child('a:r') || paragraph.child('a:fld') : null;
  // Links and picture bullets belong to where they are; only the look travels.
  const plain = node => { if (node) node.remove('a:hlinkClick', 'a:hlinkMouseOver', 'a:buBlip'); return node; };
  return {
    kind: shape.name, style: shape.child('p:style') ? shape.child('p:style').clone() : null,
    look: properties ? properties.elements.filter(node => FILL_GROUP.includes(node.name) || ['a:ln', 'a:effectLst', 'a:scene3d', 'a:sp3d'].includes(node.name)).map(node => node.clone()) : [],
    paragraph: paragraph && paragraph.child('a:pPr') ? plain(paragraph.child('a:pPr').clone()) : null,
    run: plain(run && run.child('a:rPr') ? run.child('a:rPr').clone() : paragraph && paragraph.child('a:endParaRPr') ? renamed(paragraph.child('a:endParaRPr'), 'a:rPr') : null),
  };
}
const renamed = (node, name) => { const copy = node.clone(); copy.name = name; return copy; };
export function pasteLook(part, shape, look) {
  if (shape.name === 'p:grpSp') { for (const child of shapesIn(shape)) pasteLook(part, child, look); return; }
  if (shape.name === 'p:graphicFrame') return;
  const properties = propertiesOf(shape);
  const line = shape.name === 'p:cxnSp';
  for (const name of [...(line ? [] : FILL_GROUP), 'a:ln', 'a:effectLst', 'a:scene3d', 'a:sp3d']) properties.remove(name);
  for (const node of look.look) if (!(line && FILL_GROUP.includes(node.name)) && node.name !== 'a:blipFill') properties.place(node.clone(), ORDER.shapeProperties);
  if (look.style && shape.name !== 'p:pic') { shape.remove('p:style'); shape.place(look.style.clone(), ORDER.shape); }
  const body = shape.child('p:txBody');
  if (body) for (const paragraph of body.all('a:p')) pasteTextLook(paragraph, look);
  part.touch();
}
export function pasteTextLook(paragraph, look) {
  if (look.paragraph) {
    const level = paragraph.child('a:pPr') ? paragraph.child('a:pPr').get('lvl') : null;
    paragraph.remove('a:pPr');
    const copy = look.paragraph.clone();
    copy.set('lvl', level);
    paragraph.insertAt(0, copy);
  }
  if (look.run) for (const run of paragraph.elements) if (['a:r', 'a:fld', 'a:br'].includes(run.name)) {
    const link = run.path('a:rPr/a:hlinkClick');
    run.remove('a:rPr');
    const copy = look.run.clone();
    copy.remove('a:hlinkClick', 'a:hlinkMouseOver');
    if (link) copy.place(link.clone(), ORDER.run);
    run.insertAt(0, copy);
  }
}

export { allShapes, shapeName, describeColor, customGeometry, shapeGeometry, TYPE };
