// Polymath Slides: turns an SVG outline into a PowerPoint freeform, so that a
// pictogram arrives as a real shape that can be recoloured and edited.

// Absolute [command, …numbers] with only M, L, C and Z left.
export function flattenPath(source) {
  const tokens = source.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [];
  const output = [];
  let at = 0;
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let command = '';
  let lastControl = null;
  let lastKind = '';
  const next = () => { const value = Number(tokens[at]); at += 1; return value; };
  const curve = (x1, y1, x2, y2, endX, endY) => { output.push(['C', x1, y1, x2, y2, endX, endY]); lastControl = [x2, y2]; x = endX; y = endY; };
  while (at < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[at])) { command = tokens[at]; at += 1; }
    const relative = command === command.toLowerCase();
    const baseX = relative ? x : 0;
    const baseY = relative ? y : 0;
    const kind = command.toUpperCase();
    if (kind === 'Z') { output.push(['Z']); x = startX; y = startY; lastKind = 'Z'; if (at < tokens.length && !/[a-zA-Z]/.test(tokens[at])) at += 1; continue; }
    if (kind === 'M') { x = baseX + next(); y = baseY + next(); startX = x; startY = y; output.push(['M', x, y]); command = relative ? 'l' : 'L'; } else if (kind === 'L') { x = baseX + next(); y = baseY + next(); output.push(['L', x, y]); } else if (kind === 'H') { x = baseX + next(); output.push(['L', x, y]); } else if (kind === 'V') { y = baseY + next(); output.push(['L', x, y]); } else if (kind === 'C') curve(baseX + next(), baseY + next(), baseX + next(), baseY + next(), baseX + next(), baseY + next());
    else if (kind === 'S') { const [cx, cy] = lastKind === 'C' || lastKind === 'S' ? [2 * x - lastControl[0], 2 * y - lastControl[1]] : [x, y]; curve(cx, cy, baseX + next(), baseY + next(), baseX + next(), baseY + next()); } else if (kind === 'Q' || kind === 'T') {
      let qx;
      let qy;
      if (kind === 'Q') { qx = baseX + next(); qy = baseY + next(); } else [qx, qy] = lastKind === 'Q' || lastKind === 'T' ? [2 * x - lastControl[0], 2 * y - lastControl[1]] : [x, y];
      const endX = baseX + next();
      const endY = baseY + next();
      curve(x + (qx - x) * 2 / 3, y + (qy - y) * 2 / 3, endX + (qx - endX) * 2 / 3, endY + (qy - endY) * 2 / 3, endX, endY);
      lastControl = [qx, qy];
    } else if (kind === 'A') {
      const radiusX = next();
      const radiusY = next();
      const turn = next();
      // The two flags may be written without a space after them.
      const flag = () => { const token = tokens[at]; if (token.length > 1 && /^[01]/.test(token)) { tokens[at] = token.slice(1); return Number(token[0]); } at += 1; return Number(token); };
      const large = flag();
      const sweep = flag();
      const endX = baseX + next();
      const endY = baseY + next();
      for (const piece of arcToCurves(x, y, radiusX, radiusY, turn, large, sweep, endX, endY)) curve(...piece);
      x = endX;
      y = endY;
    } else break;
    lastKind = kind;
  }
  return output;
}
function arcToCurves(x1, y1, rx, ry, turn, large, sweep, x2, y2) {
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [[x1, y1, x2, y2, x2, y2]];
  const phi = turn * Math.PI / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const px = cos * (x1 - x2) / 2 + sin * (y1 - y2) / 2;
  const py = -sin * (x1 - x2) / 2 + cos * (y1 - y2) / 2;
  let a = Math.abs(rx);
  let b = Math.abs(ry);
  const big = (px * px) / (a * a) + (py * py) / (b * b);
  if (big > 1) { a *= Math.sqrt(big); b *= Math.sqrt(big); }
  const under = Math.max(0, (a * a * b * b - a * a * py * py - b * b * px * px) / (a * a * py * py + b * b * px * px));
  const factor = (large === sweep ? -1 : 1) * Math.sqrt(under);
  const cx = factor * a * py / b;
  const cy = -factor * b * px / a;
  const centreX = cos * cx - sin * cy + (x1 + x2) / 2;
  const centreY = sin * cx + cos * cy + (y1 + y2) / 2;
  const start = Math.atan2((py - cy) / b, (px - cx) / a);
  let sweepAngle = Math.atan2((-py - cy) / b, (-px - cx) / a) - start;
  if (sweep && sweepAngle < 0) sweepAngle += 2 * Math.PI;
  if (!sweep && sweepAngle > 0) sweepAngle -= 2 * Math.PI;
  const pieces = Math.max(1, Math.ceil(Math.abs(sweepAngle) / (Math.PI / 2) - 1e-6));
  const each = sweepAngle / pieces;
  const handle = 4 / 3 * Math.tan(each / 4);
  const point = (u, v) => [centreX + a * u * cos - b * v * sin, centreY + a * u * sin + b * v * cos];
  const curves = [];
  for (let index = 0; index < pieces; index += 1) {
    const from = start + index * each;
    const to = from + each;
    curves.push([...point(Math.cos(from) - handle * Math.sin(from), Math.sin(from) + handle * Math.cos(from)), ...point(Math.cos(to) + handle * Math.sin(to), Math.sin(to) - handle * Math.cos(to)), ...point(Math.cos(to), Math.sin(to))]);
  }
  return curves;
}
export function pathBounds(commands) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const [, ...numbers] of commands) for (let index = 0; index < numbers.length; index += 2) { left = Math.min(left, numbers[index]); right = Math.max(right, numbers[index]); top = Math.min(top, numbers[index + 1]); bottom = Math.max(bottom, numbers[index + 1]); }
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}
// The <a:path> for a freeform, in units of 1/100 of the drawing's own.
export function drawingPath(source, scale = 100) {
  const list = flattenPath(source);
  const box = pathBounds(list);
  const point = (x, y) => `<a:pt x="${Math.round((x - box.left) * scale)}" y="${Math.round((y - box.top) * scale)}"/>`;
  const body = list.map(([kind, ...n]) => (kind === 'M' ? `<a:moveTo>${point(n[0], n[1])}</a:moveTo>` : kind === 'L' ? `<a:lnTo>${point(n[0], n[1])}</a:lnTo>` : kind === 'C' ? `<a:cubicBezTo>${point(n[0], n[1])}${point(n[2], n[3])}${point(n[4], n[5])}</a:cubicBezTo>` : '<a:close/>')).join('');
  return { box, xml: `<a:path w="${Math.max(1, Math.round(box.width * scale))}" h="${Math.max(1, Math.round(box.height * scale))}">${body}</a:path>` };
}
