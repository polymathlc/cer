// Polymath Slides: lines that appear when things line up.
//
// Boxes are { left, top, right, bottom } in slide pixels.

const middle = (box, axis) => (axis === 'x' ? (box.left + box.right) / 2 : (box.top + box.bottom) / 2);
const edges = (box, axis) => (axis === 'x' ? [box.left, middle(box, 'x'), box.right] : [box.top, middle(box, 'y'), box.bottom]);

function nearest(points, targets, tolerance) {
  let best = null;
  for (const point of points) for (const target of targets) {
    const difference = target.at - point;
    if (Math.abs(difference) <= tolerance && (!best || Math.abs(difference) < Math.abs(best))) best = difference;
  }
  return best;
}
function targetsOf(others, page, axis) {
  const size = axis === 'x' ? page.width : page.height;
  const list = [{ at: 0, page: true }, { at: size / 2, page: true }, { at: size, page: true }];
  for (const box of others) for (const at of edges(box, axis)) list.push({ at, box });
  return list;
}
function linesFor(box, others, page, axis) {
  const lines = [];
  for (const point of edges(box, axis)) {
    const matching = targetsOf(others, page, axis).filter(target => Math.abs(target.at - point) < 0.05);
    if (!matching.length) continue;
    const across = axis === 'x' ? ['top', 'bottom'] : ['left', 'right'];
    let low = box[across[0]];
    let high = box[across[1]];
    for (const { box: other, page: whole } of matching) { low = Math.min(low, whole ? 0 : other[across[0]]); high = Math.max(high, whole ? (axis === 'x' ? page.height : page.width) : other[across[1]]); }
    if (!lines.some(line => Math.abs(line.at - point) < 0.05)) lines.push({ axis, at: point, from: low, to: high });
  }
  return lines;
}

// Even spacing with the neighbours on either side.
function evenGap(box, others, axis, tolerance) {
  const [low, high, crossLow, crossHigh] = axis === 'x' ? ['left', 'right', 'top', 'bottom'] : ['top', 'bottom', 'left', 'right'];
  const row = others.filter(other => other[crossLow] < box[crossHigh] && other[crossHigh] > box[crossLow]);
  const before = row.filter(other => other[high] <= box[low] + tolerance).sort((a, b) => b[high] - a[high]);
  const after = row.filter(other => other[low] >= box[high] - tolerance).sort((a, b) => a[low] - b[low]);
  const options = [];
  if (before[0] && after[0]) { const gap = (after[0][low] - before[0][high] - (box[high] - box[low])) / 2; if (gap > 0) options.push({ shift: before[0][high] + gap - box[low], gaps: [[before[0], null], [null, after[0]]] }); }
  if (before[0] && before[1]) { const gap = before[0][low] - before[1][high]; if (gap > 0) options.push({ shift: before[0][high] + gap - box[low], gaps: [[before[1], before[0]], [before[0], null]] }); }
  if (after[0] && after[1]) { const gap = after[1][low] - after[0][high]; if (gap > 0) options.push({ shift: after[0][low] - gap - box[high], gaps: [[null, after[0]], [after[0], after[1]]] }); }
  return options.filter(option => Math.abs(option.shift) <= tolerance).sort((a, b) => Math.abs(a.shift) - Math.abs(b.shift))[0] || null;
}

const shifted = (box, dx, dy) => ({ left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy });

export function snapMove(box, others, page, tolerance, grid = 0) {
  let moved = box;
  const marks = { lines: [], gaps: [] };
  let dx = nearest(edges(moved, 'x'), targetsOf(others, page, 'x'), tolerance);
  let dy = nearest(edges(moved, 'y'), targetsOf(others, page, 'y'), tolerance);
  let evenX = null;
  let evenY = null;
  if (dx === null) { evenX = evenGap(moved, others, 'x', tolerance); if (evenX) dx = evenX.shift; }
  if (dy === null) { evenY = evenGap(moved, others, 'y', tolerance); if (evenY) dy = evenY.shift; }
  if (dx === null && grid) dx = Math.round(box.left / grid) * grid - box.left;
  if (dy === null && grid) dy = Math.round(box.top / grid) * grid - box.top;
  moved = shifted(box, dx || 0, dy || 0);
  marks.lines.push(...linesFor(moved, others, page, 'x'), ...linesFor(moved, others, page, 'y'));
  for (const [even, axis] of [[evenX, 'x'], [evenY, 'y']]) {
    if (!even) continue;
    const [low, high, crossLow, crossHigh] = axis === 'x' ? ['left', 'right', 'top', 'bottom'] : ['top', 'bottom', 'left', 'right'];
    for (const [first, second] of even.gaps) { const a = first || moved; const b = second || moved; marks.gaps.push({ axis, from: a[high], to: b[low], across: (Math.max(a[crossLow], b[crossLow]) + Math.min(a[crossHigh], b[crossHigh])) / 2 }); }
  }
  return { dx: dx || 0, dy: dy || 0, ...marks };
}

// Snaps one or two moving edges. point: { x|null, y|null }
export function snapPoint(point, others, page, tolerance, grid = 0) {
  const lines = [];
  const result = { x: point.x, y: point.y };
  for (const axis of ['x', 'y']) {
    if (point[axis] === null || point[axis] === undefined) continue;
    const difference = nearest([point[axis]], targetsOf(others, page, axis), tolerance);
    if (difference !== null) {
      result[axis] = point[axis] + difference;
      const matching = targetsOf(others, page, axis).filter(target => Math.abs(target.at - result[axis]) < 0.05);
      const across = axis === 'x' ? ['top', 'bottom'] : ['left', 'right'];
      const other = axis === 'x' ? point.y : point.x;
      let low = other === null || other === undefined ? Infinity : other;
      let high = other === null || other === undefined ? -Infinity : other;
      for (const { box, page: whole } of matching) { low = Math.min(low, whole ? 0 : box[across[0]]); high = Math.max(high, whole ? (axis === 'x' ? page.height : page.width) : box[across[1]]); }
      lines.push({ axis, at: result[axis], from: low, to: high });
    } else if (grid) result[axis] = Math.round(point[axis] / grid) * grid;
  }
  return { ...result, lines, gaps: [] };
}
