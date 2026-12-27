// Polymath Slides: everything done by dragging on the slide.
//
// A gesture is { move(event), up(event), cancel() }. While it runs, shapes are
// changed live without touching the undo history; letting go records one step.

import { SlideContext, readTransform, transformNode, propertiesOf } from './styles.mjs';
import { shapesIn, shapeId, shapeHolder } from './deck.mjs';
import { shapeGeometry, solveHandle } from './geometry.mjs';
import { finishLayout } from './render.mjs';
import { writeTransform, refitGroups, scaleTable, setAdjustments, setConnection, getConnection, routeConnector, connectorFrame, siteDirection, createShape, createTextBox, createLine, createFreeform, setLine, setCrop } from './commands.mjs';
import { snapMove, snapPoint } from './guides.mjs';
import { TableGrid, tableOf, syncTableFrame } from './table.mjs';
import { fitText } from './text-editor.mjs';
import { rotatePoint, boundsOf, normaliseDegrees, clamp, round } from './units.mjs';

const EMU = 9525;
const linear = matrix => new DOMMatrix([matrix.a, matrix.b, matrix.c, matrix.d, 0, 0]);
// A distance on the slide, in the units of the shape's own container.
function toContainer(frame, dx, dy) {
  const point = linear(frame.parent.matrix).inverse().transformPoint({ x: dx, y: dy });
  return { x: point.x / frame.parent.scaleX, y: point.y / frame.parent.scaleY };
}
export function cornersOf(frame) {
  return [[0, 0], [frame.width, 0], [frame.width, frame.height], [0, frame.height]].map(([x, y]) => frame.matrix.transformPoint({ x, y }));
}
export const boundsOfFrame = frame => boundsOf(cornersOf(frame));
export const isLineShape = shape => { if (shape.name === 'p:cxnSp') return true; const node = shape.name === 'p:sp' && propertiesOf(shape) ? propertiesOf(shape).child('a:prstGeom') : null; return Boolean(node && /^(line|straightConnector1)$/.test(node.get('prst'))); };
export const lineEnds = frame => {
  const start = { x: frame.flipH ? frame.width : 0, y: frame.flipV ? frame.height : 0 };
  const end = { x: frame.width - start.x, y: frame.height - start.y };
  return { start: frame.matrix.transformPoint(start), end: frame.matrix.transformPoint(end) };
};

// ---- moving ------------------------------------------------------------------
export function moveGesture(editor, event, shapes) {
  const start = editor.slidePoint(event);
  const { view } = editor;
  const items = shapes.filter(shape => !editor.isLocked(shape)).map(shape => ({ shape, frame: view.frameOf(shape), element: view.elementOf(shape) })).filter(item => item.frame);
  if (!items.length) return null;
  const box = boundsOf(items.flatMap(item => cornersOf(item.frame)));
  const others = editor.otherBounds(items.map(item => item.shape));
  let shift = { dx: 0, dy: 0 };
  let moved = false;
  return {
    move(now) {
      const point = editor.slidePoint(now);
      let dx = point.x - start.x;
      let dy = point.y - start.y;
      if (!moved && Math.hypot(dx, dy) * editor.zoom < 3) return;
      moved = true;
      if (now.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      let marks = { lines: [], gaps: [] };
      if (!now.metaKey && !now.ctrlKey) {
        const snapped = snapMove({ left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy }, others, view, 6 / editor.zoom, editor.gridStep);
        if (!(now.shiftKey && dx === 0)) dx += snapped.dx;
        if (!(now.shiftKey && dy === 0)) dy += snapped.dy;
        marks = snapped;
      }
      shift = { dx, dy };
      for (const item of items) { const local = linear(item.frame.parent.matrix).inverse().transformPoint({ x: dx, y: dy }); item.element.style.translate = `${local.x}px ${local.y}px`; }
      editor.showGuides(marks);
      editor.nudgeOverlay(dx, dy);
      editor.stage.classList.toggle('is-copying', now.altKey);
      const centimetres = value => round(value * EMU / 360000, 2).toFixed(1);
      editor.showHint(now, `${centimetres(box.left + dx)}, ${centimetres(box.top + dy)} cm`);
    },
    up(now) {
      for (const item of items) item.element.style.translate = '';
      editor.showGuides(null);
      editor.stage.classList.remove('is-copying');
      if (!moved) { editor.drawOverlay(); return false; }
      const { dx, dy } = shift;
      if (now.altKey) editor.duplicate({ dx: dx * EMU, dy: dy * EMU, shapes: items.map(item => item.shape) });
      else if (dx || dy) editor.moveBy(items.map(item => item.shape), dx, dy);
      else editor.drawOverlay();
      return true;
    },
    cancel() { for (const item of items) item.element.style.translate = ''; editor.showGuides(null); editor.drawOverlay(); },
  };
}

// ---- resizing -----------------------------------------------------------------
const SIDES = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0], ne: [1, -1], nw: [-1, -1], se: [1, 1], sw: [-1, 1] };
export function resizeGesture(editor, event, handle, lead) {
  const [sideX, sideY] = SIDES[handle];
  const { view } = editor;
  const shapes = editor.selection.filter(shape => !editor.isLocked(shape) && !isLineShape(shape));
  const start = editor.slidePoint(event);
  const items = shapes.map(shape => ({ shape, frame: view.frameOf(shape), own: shape.name === 'p:grpSp' ? readTransform(transformNode(shape)) : view.context.transform(shape), hadTransform: Boolean(transformNode(shape)), table: tableOf(shape) ? { widths: new TableGrid(tableOf(shape)).widths, heights: new TableGrid(tableOf(shape)).heights } : null }));
  const main = items.find(item => item.shape === lead) || items[0];
  if (!main) return null;
  const others = editor.otherBounds(shapes);
  const keepsShape = shape => shape.name === 'p:pic' || shape.name === 'p:grpSp' || Boolean(shape.path('p:nvSpPr/p:cNvSpPr/a:spLocks') && shape.path('p:nvSpPr/p:cNvSpPr/a:spLocks').flag('noChangeAspect'));
  let changed = false;
  let frameRequest = 0;
  let latest = null;
  const turn = main.frame.rotationTotal;
  const straight = normaliseDegrees(turn) % 90 === 0;

  const applyTo = (item, growX, growY, fromCentre) => {
    const { frame, own, shape } = item;
    const { scaleX, scaleY } = frame.parent;
    let width = own.width + growX / scaleX;
    let height = own.height + growY / scaleY;
    const flipX = width < 0;
    const flipY = height < 0;
    width = Math.max(Math.abs(width), 1);
    height = Math.max(Math.abs(height), 1);
    const signedWidth = flipX ? -width : width;
    const signedHeight = flipY ? -height : height;
    // The opposite side stays put (or the middle does).
    const localX = fromCentre ? 0 : (sideX * (signedWidth - own.width)) / 2;
    const localY = fromCentre ? 0 : (sideY * (signedHeight - own.height)) / 2;
    const middle = rotatePoint(own.x + own.width / 2 + localX, own.y + own.height / 2 + localY, own.x + own.width / 2, own.y + own.height / 2, own.rotation);
    const next = { ...own, x: middle.x - width / 2, y: middle.y - height / 2, width, height, flipH: flipX && !item.table ? !own.flipH : own.flipH, flipV: flipY && !item.table ? !own.flipV : own.flipV };
    writeTransform(shape, next);
    if (item.table) {
      const grid = new TableGrid(tableOf(shape));
      grid.columns.forEach((column, index) => column.set('w', Math.max(91440, Math.round(item.table.widths[index] * (width / own.width)))));
      grid.rows.forEach((row, index) => row.set('h', Math.round(item.table.heights[index] * (height / own.height))));
    }
    const drawn = editor.renderer.refresh(view, shape);
    if (drawn && (item.table || shape.child('p:txBody'))) fitText(editor, shape, null, () => editor.renderer.refresh(view, shape));
    if (item.table) syncTableFrame(shape);
  };
  const run = () => {
    frameRequest = 0;
    const now = latest;
    let point = editor.slidePoint(now);
    let marks = null;
    if (straight && !now.metaKey && !now.ctrlKey) {
      const swapped = Math.round(normaliseDegrees(turn) / 90) % 2 === 1;
      const useX = swapped ? sideY : sideX;
      const useY = swapped ? sideX : sideY;
      const snapped = snapPoint({ x: useX ? point.x : null, y: useY ? point.y : null }, others, view, 6 / editor.zoom, editor.gridStep);
      point = { x: useX ? snapped.x : point.x, y: useY ? snapped.y : point.y };
      marks = snapped;
    }
    const delta = rotatePoint(point.x - start.x, point.y - start.y, 0, 0, -turn);
    const mirrorX = main.frame.mirrorH ? -1 : 1;
    const mirrorY = main.frame.mirrorV ? -1 : 1;
    const fromCentre = now.altKey;
    const factor = fromCentre ? 2 : 1;
    let growX = sideX * delta.x * mirrorX * factor;
    let growY = sideY * delta.y * mirrorY * factor;
    const corner = sideX && sideY;
    const proportional = corner && (keepsShape(main.shape) !== now.shiftKey);
    if (proportional) {
      const ratio = main.frame.height / Math.max(main.frame.width, 0.01);
      const byWidth = growX;
      const byHeight = growY / Math.max(ratio, 0.0001);
      const grow = Math.abs(byWidth) > Math.abs(byHeight) ? byWidth : byHeight;
      growX = grow;
      growY = grow * ratio;
    }
    const relativeX = growX / Math.max(main.frame.width, 0.01);
    const relativeY = growY / Math.max(main.frame.height, 0.01);
    for (const item of items) applyTo(item, item === main ? growX : relativeX * item.frame.width, item === main ? growY : relativeY * item.frame.height, fromCentre);
    editor.showGuides(marks);
    editor.drawOverlay();
    const size = view.frameOf(main.shape);
    editor.showHint(now, `${round(size.width * EMU / 360000, 1).toFixed(1)} × ${round(size.height * EMU / 360000, 1).toFixed(1)} cm`);
  };
  return {
    move(now) { const point = editor.slidePoint(now); if (!changed && Math.hypot(point.x - start.x, point.y - start.y) * editor.zoom < 2) return; changed = true; latest = now; if (!frameRequest) frameRequest = requestAnimationFrame(run); },
    up(now) {
      if (frameRequest) { cancelAnimationFrame(frameRequest); latest = now; run(); }
      editor.showGuides(null);
      if (changed) editor.record('Resize', () => { for (const item of items) { refitGroups(item.shape, view.context); } editor.followConnectors(shapes); });
      return changed;
    },
    cancel() { cancelAnimationFrame(frameRequest); for (const item of items) { if (item.hadTransform) writeTransform(item.shape, item.own); else propertiesOf(item.shape).remove('a:xfrm'); if (item.table) { const grid = new TableGrid(tableOf(item.shape)); grid.columns.forEach((column, index) => column.set('w', item.table.widths[index])); grid.rows.forEach((row, index) => row.set('h', item.table.heights[index])); } editor.renderer.refresh(view, item.shape); } editor.showGuides(null); editor.drawOverlay(); },
  };
}

// ---- turning ------------------------------------------------------------------
export function rotateGesture(editor, event, lead) {
  const { view } = editor;
  const shapes = editor.selection.filter(shape => !editor.isLocked(shape) && shape.name !== 'p:graphicFrame');
  const items = shapes.map(shape => ({ shape, frame: view.frameOf(shape), own: shape.name === 'p:grpSp' ? readTransform(transformNode(shape)) : view.context.transform(shape), element: view.elementOf(shape) }));
  const main = items.find(item => item.shape === lead) || items[0];
  if (!main) return null;
  const middle = main.frame.matrix.transformPoint({ x: main.frame.width / 2, y: main.frame.height / 2 });
  const angleAt = point => Math.atan2(point.y - middle.y, point.x - middle.x) * 180 / Math.PI;
  const first = angleAt(editor.slidePoint(event));
  const mirrored = main.frame.parent.mirrorH !== main.frame.parent.mirrorV;
  let turned = 0;
  let changed = false;
  return {
    move(now) {
      let by = angleAt(editor.slidePoint(now)) - first;
      let result = normaliseDegrees(main.frame.rotationTotal + by);
      if (now.shiftKey) result = Math.round(result / 15) * 15;
      else for (const stop of [0, 90, 180, 270, 360]) if (Math.abs(result - stop) < 2.5) result = stop;
      by = result - main.frame.rotationTotal;
      turned = mirrored ? -by : by;
      changed = true;
      for (const item of items) { writeTransform(item.shape, { ...item.own, rotation: item.own.rotation + turned }); editor.renderer.refresh(view, item.shape); }
      editor.drawOverlay();
      editor.showHint(now, `${Math.round(normaliseDegrees(result))}°`);
    },
    up() { if (changed) editor.record('Rotate', () => { for (const item of items) refitGroups(item.shape, view.context); editor.followConnectors(shapes); }); return changed; },
    cancel() { for (const item of items) { writeTransform(item.shape, item.own); editor.renderer.refresh(view, item.shape); } editor.drawOverlay(); },
  };
}

// ---- the yellow handles ----------------------------------------------------------
export function adjustGesture(editor, event, shape, index) {
  const { view } = editor;
  const frame = view.frameOf(shape);
  const geometryNode = view.context.geometryNode(shape);
  const own = propertiesOf(shape);
  if (geometryNode !== own && !own.child('a:prstGeom')) return null;
  let geometry = shapeGeometry(own, frame.width * EMU, frame.height * EMU);
  let changed = false;
  return {
    move(now) {
      const local = frame.matrix.inverse().transformPoint(editor.slidePoint(now));
      const point = { x: frame.flipH ? frame.width - local.x : local.x, y: frame.flipV ? frame.height - local.y : local.y };
      const values = solveHandle(geometry, index, point.x, point.y);
      setAdjustments({ touch() {} }, shape, values);
      geometry = shapeGeometry(own, frame.width * EMU, frame.height * EMU);
      editor.renderer.refresh(view, shape);
      changed = true;
      editor.drawOverlay();
    },
    up() { if (changed) editor.record('Adjust shape', () => {}); return changed; },
    cancel() { editor.refresh(); },
  };
}

// ---- lines and connectors ---------------------------------------------------------
// Where a line can hold on to a shape, in slide pixels.
export function sitesOf(editor, shape) {
  const { view } = editor;
  const frame = view.frameOf(shape);
  if (!frame || isLineShape(shape) || shape.name === 'p:grpSp') return [];
  const geometry = shape.name === 'p:graphicFrame' ? shapeGeometry(null, frame.width * EMU, frame.height * EMU) : shapeGeometry(view.context.geometryNode(shape), frame.width * EMU, frame.height * EMU);
  return geometry.sites.map((site, index) => {
    const local = { x: frame.flipH ? frame.width - site.x : site.x, y: frame.flipV ? frame.height - site.y : site.y };
    const point = frame.matrix.transformPoint(local);
    return { id: shapeId(shape), site: index, x: point.x, y: point.y, direction: siteDirection(site, frame), box: boundsOfFrame(frame) };
  });
}
export function nearestSite(editor, point, except = null) {
  let best = null;
  for (const shape of shapesIn(editor.deck.tree(editor.part))) {
    if (shape === except) continue;
    for (const site of sitesOf(editor, shape)) { const distance = Math.hypot(site.x - point.x, site.y - point.y) * editor.zoom; if (distance < 14 && (!best || distance < best.distance)) best = { ...site, distance, shape }; }
  }
  return best;
}
const inEmu = point => ({ x: point.x * EMU, y: point.y * EMU, direction: point.direction || null, box: point.box ? { left: point.box.left * EMU, right: point.box.right * EMU, top: point.box.top * EMU, bottom: point.box.bottom * EMU } : null });
export function endGesture(editor, event, shape, which) {
  const { view } = editor;
  const frame = view.frameOf(shape);
  const ends = lineEnds(frame);
  const fixed = which === 'start' ? ends.end : ends.start;
  const fixedConnection = shape.name === 'p:cxnSp' ? getConnection(shape, which === 'start' ? 'end' : 'start') : null;
  const fixedSite = fixedConnection ? editor.siteAt(fixedConnection) : null;
  const top = shape.parent && shape.parent.name !== 'p:grpSp';
  const before = shapeHolder(shape).clone();
  let site = null;
  let changed = false;
  return {
    move(now) {
      let point = editor.slidePoint(now);
      site = shape.name === 'p:cxnSp' && top ? nearestSite(editor, point, shape) : null;
      if (site) point = site;
      else if (now.shiftKey) { const angle = Math.round(Math.atan2(point.y - fixed.y, point.x - fixed.x) / (Math.PI / 12)) * (Math.PI / 12); const length = Math.hypot(point.x - fixed.x, point.y - fixed.y); point = { x: fixed.x + Math.cos(angle) * length, y: fixed.y + Math.sin(angle) * length }; }
      const moving = inEmu(point);
      const still = inEmu(fixedSite || fixed);
      if (top) {
        const [from, to] = which === 'start' ? [moving, still] : [still, moving];
        if (shape.name === 'p:cxnSp') { routeConnector({ touch() {} }, shape, from, to); setConnection(shape, which, site ? { id: site.id, site: site.site } : null); } else { const next = connectorFrame('line', from, to); writeTransform(shape, next); }
      } else {
        const a = toContainer(frame, point.x - frame.parent.matrix.e, point.y - frame.parent.matrix.f);
        const b = toContainer(frame, fixed.x - frame.parent.matrix.e, fixed.y - frame.parent.matrix.f);
        const shifted = value => ({ x: value.x + frame.parent.originX, y: value.y + frame.parent.originY });
        const [from, to] = which === 'start' ? [shifted(a), shifted(b)] : [shifted(b), shifted(a)];
        writeTransform(shape, connectorFrame('line', from, to));
      }
      editor.renderer.refresh(view, shape);
      changed = true;
      editor.showSites(shape.name === 'p:cxnSp' && top ? editor.slidePoint(now) : null, site, shape);
      editor.drawOverlay();
    },
    up() { editor.showSites(null); if (changed) editor.record('Move line end', () => refitGroups(shape, view.context)); return changed; },
    cancel() { editor.showSites(null); const holder = shapeHolder(shape); holder.replaceWith(before); editor.refresh(); },
  };
}

// ---- drawing something new -----------------------------------------------------------
export function createGesture(editor, event, tool) {
  const { view } = editor;
  let start = editor.slidePoint(event);
  const others = editor.otherBounds([]);
  let site = tool.kind === 'line' ? nearestSite(editor, start) : null;
  const startSite = site;
  if (site) start = { x: site.x, y: site.y };
  else if (!event.metaKey && !event.ctrlKey) { const snapped = snapPoint(start, others, view, 6 / editor.zoom, editor.gridStep); start = { x: snapped.x, y: snapped.y }; }
  let end = start;
  let endSite = null;
  let moved = false;
  const frameNow = now => {
    let { x, y } = end;
    if (tool.kind !== 'line' && now.shiftKey) { const size = Math.max(Math.abs(x - start.x), Math.abs(y - start.y)); x = start.x + Math.sign(x - start.x || 1) * size; y = start.y + Math.sign(y - start.y || 1) * size; }
    const centre = now.altKey && tool.kind !== 'line';
    const left = centre ? start.x - Math.abs(x - start.x) : Math.min(start.x, x);
    const top = centre ? start.y - Math.abs(y - start.y) : Math.min(start.y, y);
    const width = Math.abs(x - start.x) * (centre ? 2 : 1);
    const height = Math.abs(y - start.y) * (centre ? 2 : 1);
    return { x: left * EMU, y: top * EMU, width: width * EMU, height: height * EMU, flipH: x < start.x, flipV: y < start.y };
  };
  return {
    move(now) {
      end = editor.slidePoint(now);
      if (Math.hypot(end.x - start.x, end.y - start.y) * editor.zoom > 3) moved = true;
      if (tool.kind === 'line') {
        endSite = nearestSite(editor, end);
        if (endSite) end = { x: endSite.x, y: endSite.y };
        else if (now.shiftKey) { const angle = Math.round(Math.atan2(end.y - start.y, end.x - start.x) / (Math.PI / 4)) * (Math.PI / 4); const length = Math.hypot(end.x - start.x, end.y - start.y); end = { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length }; }
        editor.showSites(editor.slidePoint(now), endSite, null);
        const frame = connectorFrame(tool.route || 'straight', inEmu({ ...start, ...(startSite || {}) }), inEmu({ ...end, ...(endSite || {}) }));
        editor.showDraft({ ...frame, preset: frame.preset, line: true });
      } else {
        if (!now.metaKey && !now.ctrlKey) { const snapped = snapPoint(end, others, view, 6 / editor.zoom, editor.gridStep); end = { x: snapped.x, y: snapped.y }; editor.showGuides(snapped); }
        editor.showDraft({ ...frameNow(now), preset: tool.kind === 'text' ? 'rect' : tool.preset, adjustments: tool.adjustments });
      }
    },
    up(now) {
      editor.showDraft(null);
      editor.showGuides(null);
      editor.showSites(null);
      const { deck, part } = editor;
      let made = null;
      if (tool.kind === 'line') {
        if (!moved) end = { x: start.x + 192, y: start.y };
        const from = inEmu({ ...start, ...(startSite || {}) });
        const to = inEmu({ ...end, ...(endSite || {}) });
        deck.edit('Insert line', () => { const frame = connectorFrame(tool.route || 'straight', from, to); made = createLine(deck, part, frame.preset, frame, { head: tool.head, tail: tool.tail, start: startSite ? { id: startSite.id, site: startSite.site } : null, end: endSite ? { id: endSite.id, site: endSite.site } : null }); });
      } else {
        let frame = frameNow(now);
        if (tool.kind === 'text') {
          const wrap = moved && frame.width > 20 * EMU;
          const height = 369332;
          frame = wrap ? { ...frame, height: Math.max(frame.height, height) } : { x: start.x * EMU, y: start.y * EMU - height / 2, width: 184731, height };
          deck.edit('Insert text box', () => { made = createTextBox(deck, part, { x: frame.x, y: frame.y, width: frame.width, height }, { wrap, vertical: tool.vertical }); });
          editor.select([made]);
          editor.finishTool();
          editor.text.begin(editor.selection[0], { where: 'end' });
          editor.text.fresh = true;
          return true;
        }
        if (!moved) { const size = tool.size || [96, 96]; frame = { x: start.x * EMU - size[0] * EMU / 2, y: start.y * EMU - size[1] * EMU / 2, width: size[0] * EMU, height: size[1] * EMU }; }
        const directional = /[aA]rrow|^rt|[tT]ag|Callout|chevron|homePlate/.test(tool.preset);
        deck.edit('Insert shape', () => { made = createShape(deck, part, tool.preset, { ...frame, flipH: directional ? false : frame.flipH && false, flipV: false }, { adjustments: tool.adjustments }); });
      }
      editor.select([made]);
      editor.finishTool();
      return true;
    },
    cancel() { editor.showDraft(null); editor.showGuides(null); editor.showSites(null); },
  };
}

// ---- choosing with a box ----------------------------------------------------------------
export function marqueeGesture(editor, event) {
  const start = editor.slidePoint(event);
  const before = event.shiftKey || event.metaKey ? [...editor.selection] : [];
  let moved = false;
  return {
    move(now) {
      const point = editor.slidePoint(now);
      if (!moved && Math.hypot(point.x - start.x, point.y - start.y) * editor.zoom < 3) return;
      moved = true;
      const box = { left: Math.min(start.x, point.x), top: Math.min(start.y, point.y), right: Math.max(start.x, point.x), bottom: Math.max(start.y, point.y) };
      const inside = shapesIn(editor.deck.tree(editor.part)).filter(shape => { const frame = editor.view.frameOf(shape); if (!frame || editor.isLocked(shape)) return false; const bounds = boundsOfFrame(frame); return bounds.left >= box.left && bounds.right <= box.right && bounds.top >= box.top && bounds.bottom <= box.bottom; });
      editor.select([...new Set([...before, ...inside])], { quiet: true });
      // After select(): it redraws the overlay, which used to take the box away.
      editor.showMarquee(box);
    },
    up() { editor.showMarquee(null); if (!moved && !before.length) editor.clear(); editor.notifySelection(); return moved; },
    cancel() { editor.showMarquee(null); },
  };
}

// ---- tables ----------------------------------------------------------------------------------
export function cellAt(editor, shape, event) {
  const holder = editor.view.elementOf(shape);
  const target = document.elementsFromPoint(event.clientX, event.clientY).map(node => node.closest('td[data-row]')).find(node => node && holder.contains(node));
  return target ? { row: Number(target.dataset.row), column: Number(target.dataset.column) } : null;
}
export function cellsGesture(editor, shape, first) {
  let ranged = false;
  return {
    passive: true,
    move(now) {
      const cell = cellAt(editor, shape, now);
      if (!cell) return;
      if (!ranged && cell.row === first.row && cell.column === first.column) return;
      if (!ranged) { ranged = true; editor.text.end(); }
      now.preventDefault();
      editor.selectCells(shape, { top: first.row, left: first.column, bottom: cell.row, right: cell.column });
    },
    up() { return ranged; },
    cancel() {},
  };
}
export function tableBorderGesture(editor, event, shape, axis, index) {
  const { view } = editor;
  const grid = new TableGrid(tableOf(shape));
  const sizes = axis === 'column' ? grid.widths : grid.heights;
  const nodes = axis === 'column' ? grid.columns : grid.rows;
  const attribute = axis === 'column' ? 'w' : 'h';
  const start = editor.slidePoint(event);
  const { scaleX, scaleY } = view.frameOf(shape).parent;
  let changed = false;
  return {
    move(now) {
      const point = editor.slidePoint(now);
      let by = axis === 'column' ? (point.x - start.x) / scaleX : (point.y - start.y) / scaleY;
      const least = axis === 'column' ? 182880 : 91440;
      by = Math.max(by, least - sizes[index]);
      const shares = axis === 'column' && index < sizes.length - 1 && !now.shiftKey;
      if (shares) by = Math.min(by, sizes[index + 1] - least);
      nodes[index].set(attribute, Math.round(sizes[index] + by));
      if (shares) nodes[index + 1].set(attribute, Math.round(sizes[index + 1] - by));
      syncTableFrame(shape);
      editor.renderer.refresh(view, shape);
      changed = true;
      editor.drawOverlay();
    },
    up() { if (changed) editor.record(axis === 'column' ? 'Column width' : 'Row height', () => fitText(editor, shape, null, () => editor.renderer.refresh(view, shape))); return changed; },
    cancel() { nodes.forEach((node, position) => node.set(attribute, sizes[position])); syncTableFrame(shape); editor.refresh(); },
  };
}

// ---- cropping ------------------------------------------------------------------------------------
export function cropGesture(editor, event, handle) {
  const { crop, view } = editor;
  const frame = view.frameOf(crop.shape);
  const start = editor.slidePoint(event);
  const was = { box: { ...crop.box }, image: { ...crop.image } };
  return {
    move(now) {
      const point = editor.slidePoint(now);
      const by = rotatePoint(point.x - start.x, point.y - start.y, 0, 0, -frame.rotationTotal);
      if (handle === 'image') { crop.image.x = was.image.x + by.x; crop.image.y = was.image.y + by.y; } else {
        const [sideX, sideY] = SIDES[handle];
        const box = { ...was.box };
        if (sideX < 0) box.left = Math.min(was.box.left + by.x, was.box.right - 8);
        if (sideX > 0) box.right = Math.max(was.box.right + by.x, was.box.left + 8);
        if (sideY < 0) box.top = Math.min(was.box.top + by.y, was.box.bottom - 8);
        if (sideY > 0) box.bottom = Math.max(was.box.bottom + by.y, was.box.top + 8);
        if (crop.ratio && sideX && sideY) { const width = box.right - box.left; const height = width / crop.ratio; if (sideY < 0) box.top = box.bottom - height; else box.bottom = box.top + height; }
        crop.box = box;
      }
      editor.drawOverlay();
    },
    up() { return true; },
    cancel() { Object.assign(crop, was); editor.drawOverlay(); },
  };
}
export function finishCropping(editor) {
  const { crop, view, part } = editor;
  if (!crop) return;
  editor.crop = null;
  const { shape, box, image } = crop;
  const own = view.context.transform(shape);
  const { scaleX, scaleY } = view.frameOf(shape).parent;
  const width = (box.right - box.left) / scaleX;
  const height = (box.bottom - box.top) / scaleY;
  const frame = view.frameOf(shape);
  const changes = [box.left, box.top, frame.width - box.right, frame.height - box.bottom, image.x - crop.first.x, image.y - crop.first.y].some(value => Math.abs(value) > 0.2);
  if (!changes) { editor.refresh(); return; }
  const middle = rotatePoint(own.x + (box.left + box.right) / 2 / scaleX, own.y + (box.top + box.bottom) / 2 / scaleY, own.x + own.width / 2, own.y + own.height / 2, own.rotation);
  let edges = { l: (box.left - image.x) / image.width, t: (box.top - image.y) / image.height, r: (image.x + image.width - box.right) / image.width, b: (image.y + image.height - box.bottom) / image.height };
  if (own.flipH) edges = { ...edges, l: edges.r, r: edges.l };
  if (own.flipV) edges = { ...edges, t: edges.b, b: edges.t };
  editor.deck.edit('Crop', () => { writeTransform(shape, { ...own, x: middle.x - width / 2, y: middle.y - height / 2, width, height }); setCrop(part, shape, edges); refitGroups(shape, view.context); });
}

// ---- drawing by hand -------------------------------------------------------------------------------
export function inkGesture(editor, event, tool) {
  const points = [];
  const add = now => { const point = editor.slidePoint(now); const last = points[points.length - 1]; if (!last || Math.hypot(point.x - last[0], point.y - last[1]) * editor.zoom > 1.5) points.push([point.x, point.y]); };
  add(event);
  if (tool.name === 'eraser') {
    const erase = now => { const point = editor.slidePoint(now); const hit = shapesIn(editor.deck.tree(editor.part)).filter(shape => /^Ink /.test(shape.path('p:nvSpPr/p:cNvPr') ? shape.path('p:nvSpPr/p:cNvPr').get('name', '') : '')).find(shape => { const path = editor.view.elementOf(shape).querySelector('.hit-area'); const frame = editor.view.frameOf(shape); const local = frame.matrix.inverse().transformPoint(point); return path && path.isPointInStroke(new DOMPoint(local.x, local.y)); }); if (hit) { editor.select([hit], { quiet: true }); editor.remove('Erase'); } };
    erase(event);
    return { move: erase, up: () => true, cancel() {} };
  }
  return {
    move(now) { for (const item of now.getCoalescedEvents ? now.getCoalescedEvents() : [now]) add(item); editor.showInk(points, tool); },
    up() {
      editor.showInk(null);
      if (points.length < 2) points.push([points[0][0] + 0.1, points[0][1] + 0.1]);
      const smooth = simplify(points, 0.6 / editor.zoom);
      editor.deck.edit('Draw', () => { const shape = createFreeform(editor.deck, editor.part, smooth.map(([x, y]) => [x * EMU, y * EMU]), { name: 'Ink' }); setLine(editor.part, shape, { fill: { kind: 'solid', color: tool.marker ? { ...tool.color, alpha: 50000 } : tool.color }, width: tool.width, cap: 'rnd', join: 'round' }); });
      return true;
    },
    cancel() { editor.showInk(null); },
  };
}
// Drops points that a straight line would pass through anyway.
export function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const [ax, ay] = points[0];
  const [bx, by] = points[points.length - 1];
  const length = Math.hypot(bx - ax, by - ay) || 1e-9;
  let furthest = 0;
  let index = 0;
  for (let position = 1; position < points.length - 1; position += 1) {
    const [x, y] = points[position];
    const along = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (length * length), 0, 1);
    const distance = Math.hypot(x - (ax + along * (bx - ax)), y - (ay + along * (by - ay)));
    if (distance > furthest) { furthest = distance; index = position; }
  }
  if (furthest <= tolerance) return [points[0], points[points.length - 1]];
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)];
}
export { toContainer, inEmu, SlideContext, finishLayout, scaleTable };
