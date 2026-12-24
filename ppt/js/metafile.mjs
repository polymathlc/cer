// Polymath Slides: Windows metafiles (.wmf, .emf).
//
// Clip art, equations and charts pasted into older decks are stored as lists of
// Windows drawing commands that no browser can show. This replays them as SVG.
// The file itself is left as it is.

import { symbolText, isSymbolFont, fontStack } from './fonts.mjs';

const hex = value => value.toString(16).padStart(2, '0');
const colorRef = value => `#${hex(value & 255)}${hex((value >> 8) & 255)}${hex((value >> 16) & 255)}`;
const tidy = value => String(Math.round(value * 100) / 100);
const escapeXml = text => text.replace(/[&<>"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]);

function toBase64(bytes) {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

// A device-independent bitmap needs only a file header to become a .bmp.
function bitmapAddress(view, infoOffset, bitsOffset, bitsSize, usage = 0) {
  const headerSize = view.getUint32(infoOffset, true);
  if (headerSize < 12) return null;
  const isCore = headerSize === 12;
  const bitCount = isCore ? view.getUint16(infoOffset + 10, true) : view.getUint16(infoOffset + 14, true);
  const compression = isCore ? 0 : view.getUint32(infoOffset + 16, true);
  const bits = new Uint8Array(view.buffer, view.byteOffset + bitsOffset, Math.min(bitsSize, view.byteLength - bitsOffset));
  if (compression === 4 || compression === 5) return `data:image/${compression === 4 ? 'jpeg' : 'png'};base64,${toBase64(bits)}`;
  let colors = isCore ? 0 : view.getUint32(infoOffset + 32, true);
  if (!colors && bitCount <= 8) colors = 1 << bitCount;
  const paletteSize = bitCount <= 8 ? colors * (isCore ? 3 : usage === 1 ? 2 : 4) : compression === 3 ? 12 : 0;
  const info = new Uint8Array(view.buffer, view.byteOffset + infoOffset, headerSize + paletteSize);
  const file = new Uint8Array(14 + info.length + bits.length);
  const fileView = new DataView(file.buffer);
  file[0] = 0x42; file[1] = 0x4d;
  fileView.setUint32(2, file.length, true);
  fileView.setUint32(10, 14 + info.length, true);
  file.set(info, 14);
  file.set(bits, 14 + info.length);
  return `data:image/bmp;base64,${toBase64(file)}`;
}

class Canvas {
  constructor() {
    this.output = [];
    this.objects = [];
    this.state = {
      pen: { style: 0, width: 1, color: '#000000' }, brush: { style: 0, color: '#ffffff' }, font: { size: 12, family: 'Arial', bold: false, italic: false, underline: false, angle: 0 },
      textColor: '#000000', background: '#ffffff', opaque: true, align: 0, winding: false, x: 0, y: 0,
      windowX: 0, windowY: 0, windowWidth: 1, windowHeight: 1, viewX: 0, viewY: 0, viewWidth: 1, viewHeight: 1, world: [1, 0, 0, 1, 0, 0], mapMode: 1,
    };
    this.stack = [];
    this.path = null;
    this.bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  }
  point(x, y) {
    const { state } = this;
    const [a, b, c, d, e, f] = state.world;
    const worldX = a * x + c * y + e;
    const worldY = b * x + d * y + f;
    const scaled = state.mapMode === 7 || state.mapMode === 8;
    const outX = scaled ? (worldX - state.windowX) * (state.viewWidth / (state.windowWidth || 1)) + state.viewX : worldX - state.windowX + state.viewX;
    const outY = scaled ? (worldY - state.windowY) * (state.viewHeight / (state.windowHeight || 1)) + state.viewY : worldY - state.windowY + state.viewY;
    this.bounds.left = Math.min(this.bounds.left, outX);
    this.bounds.right = Math.max(this.bounds.right, outX);
    this.bounds.top = Math.min(this.bounds.top, outY);
    this.bounds.bottom = Math.max(this.bounds.bottom, outY);
    return [outX, outY];
  }
  get scale() {
    const { state } = this;
    const scaled = state.mapMode === 7 || state.mapMode === 8;
    const base = scaled ? Math.abs(state.viewHeight / (state.windowHeight || 1)) : 1;
    return base * Math.hypot(state.world[2], state.world[3]);
  }
  xy(x, y) { const [px, py] = this.point(x, y); return `${tidy(px)} ${tidy(py)}`; }
  penStyle() {
    const { pen } = this.state;
    if (pen.style === 5) return 'stroke="none"';
    const width = Math.max(pen.width * this.scale, this.hairline || 1);
    const dash = { 1: [3, 1], 2: [1, 1], 3: [3, 1, 1, 1], 4: [3, 1, 1, 1, 1, 1] }[pen.style];
    const round = pen.join === undefined || pen.join === 0;
    return `stroke="${pen.color}" stroke-width="${tidy(width)}" stroke-linejoin="${round ? 'round' : 'miter'}" stroke-linecap="${round ? 'round' : 'butt'}"${dash ? ` stroke-dasharray="${dash.map(item => tidy(item * width * 3)).join(' ')}"` : ''}`;
  }
  brushStyle() {
    const { brush } = this.state;
    if (brush.style === 1) return 'fill="none"';
    return `fill="${brush.color}"${brush.style === 2 ? ' fill-opacity="0.5"' : ''} fill-rule="${this.state.winding ? 'nonzero' : 'evenodd'}"`;
  }
  draw(d, { fill = true, stroke = true } = {}) {
    if (this.path) { this.path.push(d); return; }
    const paint = `${fill ? this.brushStyle() : 'fill="none"'} ${stroke ? this.penStyle() : 'stroke="none"'}`;
    if (/fill="none" stroke="none"/.test(paint)) return;
    this.output.push(`<path d="${d}" ${paint}/>`);
  }
  polygon(points, close, fill = close) { if (points.length) this.draw(`M${points.map(([x, y]) => this.xy(x, y)).join('L')}${close ? 'Z' : ''}`, { fill }); }
  bezier(points) {
    if (points.length < 4) return;
    let d = `M${this.xy(...points[0])}`;
    for (let index = 1; index + 2 < points.length; index += 3) d += `C${this.xy(...points[index])} ${this.xy(...points[index + 1])} ${this.xy(...points[index + 2])}`;
    this.draw(d, { fill: false });
  }
  lineTo(points, curve = false) {
    const start = this.path && this.path.length ? '' : `M${this.xy(this.state.x, this.state.y)}`;
    let d = start;
    if (curve) for (let index = 0; index + 2 < points.length; index += 3) d += `C${this.xy(...points[index])} ${this.xy(...points[index + 1])} ${this.xy(...points[index + 2])}`;
    else d += points.map(point => `L${this.xy(...point)}`).join('');
    const last = points[points.length - 1];
    if (last) { [this.state.x, this.state.y] = last; }
    this.draw(d, { fill: false });
  }
  moveTo(x, y) {
    this.state.x = x;
    this.state.y = y;
    if (this.path) this.path.push(`M${this.xy(x, y)}`);
  }
  ellipse(left, top, right, bottom) {
    const middle = (top + bottom) / 2;
    const [x1, y1] = this.point(left, middle);
    const [x2] = this.point(right, middle);
    const [, topY] = this.point(left, top);
    const [, bottomY] = this.point(left, bottom);
    const rx = tidy(Math.abs(x2 - x1) / 2);
    const ry = tidy(Math.abs(bottomY - topY) / 2);
    this.draw(`M${tidy(x1)} ${tidy(y1)}A${rx} ${ry} 0 1 0 ${tidy(x2)} ${tidy(y1)}A${rx} ${ry} 0 1 0 ${tidy(x1)} ${tidy(y1)}Z`);
  }
  arc(left, top, right, bottom, startX, startY, endX, endY, kind) {
    const centreX = (left + right) / 2;
    const centreY = (top + bottom) / 2;
    const rx = Math.abs(right - left) / 2 || 1;
    const ry = Math.abs(bottom - top) / 2 || 1;
    const from = Math.atan2((startY - centreY) / ry, (startX - centreX) / rx);
    let to = Math.atan2((endY - centreY) / ry, (endX - centreX) / rx);
    if (to >= from) to -= 2 * Math.PI;
    const steps = Math.max(4, Math.ceil(Math.abs(to - from) / (Math.PI / 16)));
    const points = [];
    for (let step = 0; step <= steps; step += 1) { const angle = from + ((to - from) * step) / steps; points.push([centreX + rx * Math.cos(angle), centreY + ry * Math.sin(angle)]); }
    if (kind === 'pie') points.push([centreX, centreY]);
    this.polygon(points, kind !== 'arc');
  }
  roundRect(left, top, right, bottom, width, height) {
    const [x1, y1] = this.point(left, top);
    const [x2, y2] = this.point(right, bottom);
    const rx = Math.min(Math.abs(x2 - x1) / 2, Math.abs(this.scale * width / 2));
    const ry = Math.min(Math.abs(y2 - y1) / 2, Math.abs(this.scale * height / 2));
    this.output.push(`<rect x="${tidy(Math.min(x1, x2))}" y="${tidy(Math.min(y1, y2))}" width="${tidy(Math.abs(x2 - x1))}" height="${tidy(Math.abs(y2 - y1))}" rx="${tidy(rx)}" ry="${tidy(ry)}" ${this.brushStyle()} ${this.penStyle()}/>`);
  }
  text(x, y, text, advances) {
    const { state } = this;
    const { font } = state;
    const useCurrent = state.align & 1;
    const originX = useCurrent ? state.x : x;
    const originY = useCurrent ? state.y : y;
    const [px, py] = this.point(originX, originY);
    const size = Math.max(1, font.size * this.scale);
    const vertical = state.align & 24;
    const offset = vertical === 24 ? 0 : vertical === 8 ? -size * 0.22 : size * 0.89;
    const horizontal = state.align & 6;
    const anchor = horizontal === 6 ? 'middle' : horizontal === 2 ? 'end' : 'start';
    const symbol = isSymbolFont(font.family);
    const shown = symbol ? symbolText(text, font.family) : text;
    if (!shown.trim()) return;
    const angle = font.angle ? ` transform="rotate(${tidy(-font.angle)} ${tidy(px)} ${tidy(py)})"` : '';
    let positions = tidy(px);
    if (advances && advances.length && anchor === 'start' && [...shown].length === advances.length && !font.angle) {
      const scaleX = this.point(originX + 1000, originY)[0] / 1 - px;
      let running = 0;
      positions = advances.map(advance => { const at = tidy(px + (running * scaleX) / 1000); running += advance; return at; }).join(' ');
    }
    this.output.push(`<text x="${positions}" y="${tidy(py + offset)}" font-family="${escapeXml(fontStack(symbol ? 'Times New Roman' : font.family).replace(/"/g, "'"))}" font-size="${tidy(size)}"${font.bold ? ' font-weight="700"' : ''}${font.italic ? ' font-style="italic"' : ''}${font.underline ? ' text-decoration="underline"' : ''} text-anchor="${anchor}" fill="${state.textColor}" xml:space="preserve"${angle}>${escapeXml(shown)}</text>`);
  }
  image(address, x, y, width, height) {
    if (!address) return;
    const [x1, y1] = this.point(x, y);
    const [x2, y2] = this.point(x + width, y + height);
    this.output.push(`<image href="${address}" x="${tidy(Math.min(x1, x2))}" y="${tidy(Math.min(y1, y2))}" width="${tidy(Math.abs(x2 - x1))}" height="${tidy(Math.abs(y2 - y1))}" preserveAspectRatio="none"/>`);
  }
  save() { this.stack.push(JSON.stringify(this.state)); }
  restore(level) {
    let count = level < 0 ? -level : 1;
    while (count > 0 && this.stack.length) { const saved = this.stack.pop(); count -= 1; if (!count || !this.stack.length) this.state = JSON.parse(saved); }
  }
  addObject(object, index = null) {
    if (index !== null) { this.objects[index] = object; return; }
    let slot = this.objects.findIndex(item => item === null || item === undefined);
    if (slot < 0) slot = this.objects.length;
    this.objects[slot] = object;
  }
  select(index) {
    const object = this.objects[index];
    if (object && object.kind) this.state[object.kind] = object;
  }
  svg(left, top, width, height) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${tidy(left)} ${tidy(top)} ${tidy(width)} ${tidy(height)}" width="${tidy(width)}" height="${tidy(height)}" preserveAspectRatio="none">${this.output.join('')}</svg>`;
  }
}

const windows1252 = bytes => { try { return new TextDecoder('windows-1252').decode(bytes); } catch (error) { return String.fromCharCode(...bytes); } };

export function metafileToSvg(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(0, true) === 1 ? replayEmf(view) : replayWmf(view, bytes);
}

// ---------------------------------------------------------------------------
// WMF: 16-bit records, parameters mostly written last to first
// ---------------------------------------------------------------------------
function replayWmf(view, bytes) {
  let position = 0;
  let frame = null;
  if (view.getUint32(0, true) === 0x9ac6cdd7) {
    frame = { left: view.getInt16(6, true), top: view.getInt16(8, true), right: view.getInt16(10, true), bottom: view.getInt16(12, true) };
    position = 22;
  }
  position += view.getUint16(position + 2, true) * 2;
  const canvas = new Canvas();
  const { state } = canvas;
  // The window in force when drawing starts is the picture. Later changes of
  // window or viewport move and stretch what follows inside that picture.
  let started = false;
  let viewport = null;
  const start = () => {
    started = true;
    const now = canvas.state;
    if (now.windowWidth === 1 && now.windowHeight === 1 && !viewport) { if (frame) canvas.hairline = Math.max(1, Math.abs(frame.bottom - frame.top) / 400); return; }
    const box = viewport || { width: now.windowWidth, height: now.windowHeight };
    canvas.window = { width: box.width, height: box.height };
    canvas.hairline = Math.max(1, Math.abs(box.height) / 400);
    for (const state of [now, ...canvas.stack]) Object.assign(state, { mapMode: 8, viewX: 0, viewY: 0, viewWidth: box.width, viewHeight: box.height });
  };
  const QUIET = new Set([0x0103, 0x020b, 0x020c, 0x020d, 0x020e, 0x02fa, 0x02fc, 0x02fb, 0x0142, 0x01f9, 0x00f7, 0x06ff, 0x00f8, 0x01f0, 0x012d, 0x0209, 0x0201, 0x0102, 0x012e, 0x0106, 0x0104, 0x0105, 0x0107, 0x0108, 0x020a, 0x0626, 0x001e, 0x0127]);
  while (position + 6 <= view.byteLength) {
    const size = view.getUint32(position, true) * 2;
    const command = view.getUint16(position + 4, true);
    if (size < 6 || command === 0) break;
    const at = position + 6;
    const end = Math.min(position + size, view.byteLength);
    const short = index => (at + index * 2 + 2 <= end ? view.getInt16(at + index * 2, true) : 0);
    const points = (start, count) => Array.from({ length: Math.min(count, Math.floor((end - start) / 4)) }, (_, index) => [view.getInt16(start + index * 4, true), view.getInt16(start + index * 4 + 2, true)]);
    if (!started && !QUIET.has(command)) start();
    const now = canvas.state;
    switch (command) {
      case 0x0103: break;
      case 0x020b: now.windowX = short(1); now.windowY = short(0); break;
      case 0x020c: now.windowWidth = short(1) || 1; now.windowHeight = short(0) || 1; break;
      case 0x020d: if (started) { now.viewX = short(1); now.viewY = short(0); } break;
      case 0x020e: if (started) { now.viewWidth = short(1) || 1; now.viewHeight = short(0) || 1; } else viewport = { width: short(1) || 1, height: short(0) || 1 }; break;
      case 0x020f: now.windowX += short(1); now.windowY += short(0); break;
      case 0x0211: now.viewX += short(1); now.viewY += short(0); break;
      case 0x0410: now.windowWidth = now.windowWidth * short(3) / (short(2) || 1) || 1; now.windowHeight = now.windowHeight * short(1) / (short(0) || 1) || 1; break;
      case 0x0412: now.viewWidth = now.viewWidth * short(3) / (short(2) || 1) || 1; now.viewHeight = now.viewHeight * short(1) / (short(0) || 1) || 1; break;
      case 0x02fa: canvas.addObject({ kind: 'pen', style: view.getUint16(at, true) & 15, width: short(1), color: colorRef(view.getUint32(at + 6, true)) }); break;
      case 0x02fc: canvas.addObject({ kind: 'brush', style: view.getUint16(at, true), color: colorRef(view.getUint32(at + 2, true)) }); break;
      case 0x02fb: {
        const height = short(0);
        const name = windows1252(bytes.subarray(at + 18, Math.min(at + 50, end))).split('\0')[0];
        canvas.addObject({ kind: 'font', size: Math.abs(height) * (height > 0 ? 0.88 : 1) || 12, angle: short(2) / 10, bold: short(4) >= 600, italic: Boolean(view.getUint8(at + 10)), underline: Boolean(view.getUint8(at + 11)), family: name || 'Arial' });
        break;
      }
      case 0x0142: case 0x01f9: case 0x00f7: case 0x06ff: case 0x00f8: canvas.addObject({ kind: command === 0x0142 || command === 0x01f9 ? 'brush' : null, style: 0, color: '#c0c0c0' }); break;
      case 0x01f0: canvas.objects[short(0)] = null; break;
      case 0x012d: canvas.select(short(0)); break;
      case 0x0209: now.textColor = colorRef(view.getUint32(at, true)); break;
      case 0x0102: now.opaque = short(0) === 2; break;
      case 0x012e: now.align = view.getUint16(at, true); break;
      case 0x0106: now.winding = short(0) === 2; break;
      case 0x0214: canvas.moveTo(short(1), short(0)); break;
      case 0x0213: canvas.lineTo([[short(1), short(0)]]); break;
      case 0x0324: canvas.polygon(points(at + 2, short(0)), true); break;
      case 0x0325: canvas.polygon(points(at + 2, short(0)), false); break;
      case 0x0538: {
        const count = view.getUint16(at, true);
        let cursor = at + 2 + count * 2;
        let d = '';
        for (let index = 0; index < count; index += 1) { const total = view.getUint16(at + 2 + index * 2, true); d += `M${points(cursor, total).map(([x, y]) => canvas.xy(x, y)).join('L')}Z`; cursor += total * 4; }
        canvas.draw(d);
        break;
      }
      case 0x041b: canvas.polygon([[short(3), short(2)], [short(1), short(2)], [short(1), short(0)], [short(3), short(0)]], true); break;
      case 0x061c: canvas.roundRect(short(5), short(4), short(3), short(2), short(1), short(0)); break;
      case 0x0418: canvas.ellipse(short(3), short(2), short(1), short(0)); break;
      case 0x0817: case 0x081a: case 0x0830: canvas.arc(short(7), short(6), short(5), short(4), short(3), short(2), short(1), short(0), command === 0x0817 ? 'arc' : command === 0x081a ? 'pie' : 'chord'); break;
      case 0x0521: {
        const length = short(0);
        const text = windows1252(bytes.subarray(at + 2, at + 2 + length));
        const after = at + 2 + length + (length % 2);
        canvas.text(view.getInt16(after + 2, true), view.getInt16(after, true), text, null);
        break;
      }
      case 0x0a32: {
        const length = short(2);
        const options = short(3);
        const start = at + 8 + (options & 6 ? 8 : 0);
        const text = windows1252(bytes.subarray(start, Math.min(start + length, end)));
        const advanceAt = start + length + (length % 2);
        const advances = advanceAt + length * 2 <= end ? Array.from({ length }, (_, index) => view.getInt16(advanceAt + index * 2, true)) : null;
        canvas.text(short(1), short(0), text, advances);
        break;
      }
      case 0x0f43: {
        const info = at + 22;
        const headerSize = view.getUint32(info, true);
        const bitCount = view.getUint16(info + 14, true);
        const colors = view.getUint32(info + 32, true) || (bitCount <= 8 ? 1 << bitCount : 0);
        const bits = info + headerSize + (bitCount <= 8 ? colors * 4 : 0);
        canvas.image(bitmapAddress(view, info, bits, end - bits), short(10), short(9), short(8), short(7));
        break;
      }
      case 0x0b41: case 0x0940: {
        const stretched = command === 0x0b41;
        const info = at + (stretched ? 20 : 16);
        if (info + 40 < end) {
          const headerSize = view.getUint32(info, true);
          const bitCount = view.getUint16(info + 14, true);
          const colors = view.getUint32(info + 32, true) || (bitCount <= 8 ? 1 << bitCount : 0);
          const bits = info + headerSize + (bitCount <= 8 ? colors * 4 : 0);
          if (stretched) canvas.image(bitmapAddress(view, info, bits, end - bits), short(9), short(8), short(7), short(6));
          else canvas.image(bitmapAddress(view, info, bits, end - bits), short(7), short(6), short(5), short(4));
        }
        break;
      }
      case 0x001e: canvas.save(); break;
      case 0x0127: canvas.restore(short(0)); break;
      default: break;
    }
    position += size;
  }
  if (!canvas.output.length) return null;
  let left = 0;
  let top = 0;
  let width;
  let height;
  if (canvas.window) { width = canvas.window.width; height = canvas.window.height; }
  else if (frame) { left = frame.left - state.windowX; top = frame.top - state.windowY; width = frame.right - frame.left; height = frame.bottom - frame.top; }
  else { const { bounds } = canvas; left = bounds.left; top = bounds.top; width = bounds.right - bounds.left; height = bounds.bottom - bounds.top; }
  const drawing = canvas.svg(width < 0 ? width : left, height < 0 ? height : top, Math.abs(width) || 1, Math.abs(height) || 1);
  if (width < 0 || height < 0) return drawing.replace('>', `><g transform="translate(${width < 0 ? width : 0} ${height < 0 ? height : 0}) scale(${width < 0 ? -1 : 1} ${height < 0 ? -1 : 1})">`).replace(/<\/svg>$/, '</g></svg>');
  return drawing;
}

// ---------------------------------------------------------------------------
// EMF: 32-bit records
// ---------------------------------------------------------------------------
const STOCK = {
  0: { kind: 'brush', style: 0, color: '#ffffff' }, 1: { kind: 'brush', style: 0, color: '#c0c0c0' }, 2: { kind: 'brush', style: 0, color: '#808080' }, 3: { kind: 'brush', style: 0, color: '#404040' }, 4: { kind: 'brush', style: 0, color: '#000000' }, 5: { kind: 'brush', style: 1, color: '#000000' },
  6: { kind: 'pen', style: 0, width: 0, color: '#ffffff' }, 7: { kind: 'pen', style: 0, width: 0, color: '#000000' }, 8: { kind: 'pen', style: 5, width: 0, color: '#000000' },
};

function replayEmf(view) {
  const canvas = new Canvas();
  const bounds = { left: view.getInt32(8, true), top: view.getInt32(12, true), right: view.getInt32(16, true), bottom: view.getInt32(20, true) };
  canvas.hairline = Math.max(0.5, Math.abs(bounds.bottom - bounds.top) / 500);
  let position = 0;
  while (position + 8 <= view.byteLength) {
    const type = view.getUint32(position, true);
    const size = view.getUint32(position + 4, true);
    if (size < 8 || position + size > view.byteLength) break;
    const at = position + 8;
    const end = position + size;
    const int = index => (at + index * 4 + 4 <= end ? view.getInt32(at + index * 4, true) : 0);
    const unsigned = index => (at + index * 4 + 4 <= end ? view.getUint32(at + index * 4, true) : 0);
    const float = index => (at + index * 4 + 4 <= end ? view.getFloat32(at + index * 4, true) : 0);
    const longs = (start, count) => Array.from({ length: Math.min(count, Math.floor((end - start) / 8)) }, (_, index) => [view.getInt32(start + index * 8, true), view.getInt32(start + index * 8 + 4, true)]);
    const shorts = (start, count) => Array.from({ length: Math.min(count, Math.floor((end - start) / 4)) }, (_, index) => [view.getInt16(start + index * 4, true), view.getInt16(start + index * 4 + 2, true)]);
    const now = canvas.state;
    const many = (read, step, close) => {
      const groups = unsigned(4);
      let cursor = at + 24 + groups * 4;
      let d = '';
      for (let index = 0; index < groups; index += 1) { const total = view.getUint32(at + 24 + index * 4, true); const list = read(cursor, total); if (list.length) d += `M${list.map(([x, y]) => canvas.xy(x, y)).join('L')}${close ? 'Z' : ''}`; cursor += total * step; }
      if (d) canvas.draw(d, { fill: close });
    };
    switch (type) {
      case 2: canvas.bezier(longs(at + 20, unsigned(4))); break;
      case 3: canvas.polygon(longs(at + 20, unsigned(4)), true); break;
      case 4: canvas.polygon(longs(at + 20, unsigned(4)), false); break;
      case 5: canvas.lineTo(longs(at + 20, unsigned(4)), true); break;
      case 6: canvas.lineTo(longs(at + 20, unsigned(4))); break;
      case 7: many(longs, 8, false); break;
      case 8: many(longs, 8, true); break;
      case 9: now.windowWidth = int(0) || 1; now.windowHeight = int(1) || 1; break;
      case 10: now.windowX = int(0); now.windowY = int(1); break;
      case 11: now.viewWidth = int(0) || 1; now.viewHeight = int(1) || 1; break;
      case 12: now.viewX = int(0); now.viewY = int(1); break;
      case 14: position = view.byteLength; break;
      case 17: now.mapMode = int(0); break;
      case 18: now.opaque = int(0) === 2; break;
      case 19: now.winding = int(0) === 2; break;
      case 22: now.align = unsigned(0); break;
      case 24: now.textColor = colorRef(unsigned(0)); break;
      case 27: canvas.moveTo(int(0), int(1)); break;
      case 33: canvas.save(); break;
      case 34: canvas.restore(int(0)); break;
      case 35: now.world = [float(0), float(1), float(2), float(3), float(4), float(5)]; break;
      case 36: {
        const mode = unsigned(6);
        const m = [float(0), float(1), float(2), float(3), float(4), float(5)];
        const multiply = (p, q) => [p[0] * q[0] + p[1] * q[2], p[0] * q[1] + p[1] * q[3], p[2] * q[0] + p[3] * q[2], p[2] * q[1] + p[3] * q[3], p[4] * q[0] + p[5] * q[2] + q[4], p[4] * q[1] + p[5] * q[3] + q[5]];
        if (mode === 1) now.world = [1, 0, 0, 1, 0, 0];
        else if (mode === 2) now.world = multiply(m, now.world);
        else if (mode === 3) now.world = multiply(now.world, m);
        else if (mode === 4) now.world = m;
        break;
      }
      case 37: { const index = unsigned(0); if (index & 0x80000000) { const stock = STOCK[index & 0xff]; if (stock) now[stock.kind] = stock; } else canvas.select(index); break; }
      case 38: canvas.addObject({ kind: 'pen', style: unsigned(1) & 15, width: int(2), color: colorRef(unsigned(4)) }, unsigned(0)); break;
      case 39: canvas.addObject({ kind: 'brush', style: unsigned(1), color: colorRef(unsigned(2)) }, unsigned(0)); break;
      case 93: case 94: canvas.addObject({ kind: 'brush', style: 0, color: '#c0c0c0' }, unsigned(0)); break;
      case 95: canvas.addObject({ kind: 'pen', style: unsigned(5) & 15, width: unsigned(6), color: colorRef(unsigned(8)), join: (unsigned(5) >> 12) & 15 }, unsigned(0)); break;
      case 40: canvas.objects[unsigned(0)] = null; break;
      case 82: {
        const height = int(1);
        let name = '';
        for (let index = 0; index < 32; index += 1) { const code = at + 32 + index * 2 + 2 <= end ? view.getUint16(at + 32 + index * 2, true) : 0; if (!code) break; name += String.fromCharCode(code); }
        canvas.addObject({ kind: 'font', size: Math.abs(height) * (height > 0 ? 0.88 : 1) || 12, angle: int(3) / 10, bold: int(5) >= 600, italic: Boolean(view.getUint8(at + 24)), underline: Boolean(view.getUint8(at + 25)), family: name || 'Arial' }, unsigned(0));
        break;
      }
      case 42: canvas.ellipse(int(0), int(1), int(2), int(3)); break;
      case 43: canvas.polygon([[int(0), int(1)], [int(2), int(1)], [int(2), int(3)], [int(0), int(3)]], true); break;
      case 44: canvas.roundRect(int(0), int(1), int(2), int(3), int(4), int(5)); break;
      case 45: case 46: case 47: canvas.arc(int(0), int(1), int(2), int(3), int(4), int(5), int(6), int(7), type === 45 ? 'arc' : type === 46 ? 'chord' : 'pie'); break;
      case 54: canvas.lineTo([[int(0), int(1)]]); break;
      case 59: canvas.path = []; break;
      case 60: canvas.finished = canvas.path ? canvas.path.join('') : ''; canvas.path = null; break;
      case 61: if (canvas.path) canvas.path.push('Z'); break;
      case 62: case 63: case 64: if (canvas.finished) canvas.draw(canvas.finished.startsWith('M') ? canvas.finished : `M${canvas.xy(now.x, now.y)}${canvas.finished}`, { fill: type !== 64, stroke: type !== 62 }); canvas.finished = ''; break;
      case 76: case 77: case 114: {
        const infoOffset = unsigned(type === 76 ? 19 : 19);
        const bitsOffset = unsigned(type === 76 ? 21 : 21);
        const bitsSize = unsigned(22);
        if (infoOffset && bitsOffset && bitsSize) canvas.image(bitmapAddress(view, position + infoOffset, position + bitsOffset, bitsSize), int(4), int(5), int(6), int(7));
        else if (type === 76 && unsigned(8) === 0xf00021) canvas.draw(`M${canvas.xy(int(4), int(5))}L${canvas.xy(int(4) + int(6), int(5))}L${canvas.xy(int(4) + int(6), int(5) + int(7))}L${canvas.xy(int(4), int(5) + int(7))}Z`, { stroke: false });
        break;
      }
      case 81: if (unsigned(10) && unsigned(12)) canvas.image(bitmapAddress(view, position + unsigned(10), position + unsigned(12), unsigned(13)), int(4), int(5), int(16), int(17)); break;
      case 83: case 84: {
        const wide = type === 84;
        const count = unsigned(9);
        const stringAt = position + unsigned(10);
        const advanceAt = position + unsigned(16);
        let text = '';
        for (let index = 0; index < count && stringAt + (wide ? index * 2 + 2 : index + 1) <= end; index += 1) text += wide ? String.fromCharCode(view.getUint16(stringAt + index * 2, true)) : windows1252(new Uint8Array(view.buffer, view.byteOffset + stringAt + index, 1));
        const advances = unsigned(16) && advanceAt + count * 4 <= end ? Array.from({ length: count }, (_, index) => view.getInt32(advanceAt + index * 4, true)) : null;
        canvas.text(int(7), int(8), text, advances);
        break;
      }
      case 85: canvas.bezier(shorts(at + 20, unsigned(4))); break;
      case 86: canvas.polygon(shorts(at + 20, unsigned(4)), true); break;
      case 87: canvas.polygon(shorts(at + 20, unsigned(4)), false); break;
      case 88: canvas.lineTo(shorts(at + 20, unsigned(4)), true); break;
      case 89: canvas.lineTo(shorts(at + 20, unsigned(4))); break;
      case 90: many(shorts, 4, false); break;
      case 91: many(shorts, 4, true); break;
      default: break;
    }
    position += size;
  }
  if (!canvas.output.length) return null;
  const width = bounds.right - bounds.left;
  const height = bounds.bottom - bounds.top;
  if (width > 0 && height > 0) return canvas.svg(bounds.left, bounds.top, width, height);
  const own = canvas.bounds;
  return canvas.svg(own.left, own.top, Math.max(1, own.right - own.left), Math.max(1, own.bottom - own.top));
}
