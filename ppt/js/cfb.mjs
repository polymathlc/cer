// Polymath Slides: compound files, the container that old Office files
// (.ppt, .doc, .xls) are kept in: a small file system inside one file.

const END = 0xfffffffe;

export const isCompoundFile = bytes => bytes.length > 512 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;

export class CompoundFile {
  constructor(bytes) {
    if (!isCompoundFile(bytes)) throw new Error('This is not an Office file.');
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const { view } = this;
    this.sectorSize = 1 << Math.min(Math.max(view.getUint16(30, true), 7), 16);
    this.miniSize = 1 << Math.min(Math.max(view.getUint16(32, true), 4), 12);
    this.miniLimit = view.getUint32(56, true);
    this.table = this.readTable();
    this.entries = this.readDirectory(view.getUint32(48, true));
    const root = this.entries.find(entry => entry.kind === 5);
    this.miniStream = root ? this.follow(root.start, root.size) : new Uint8Array(0);
    const small = this.follow(view.getUint32(60, true), view.getUint32(64, true) * this.sectorSize);
    this.miniTable = new Uint32Array(small.buffer.slice(small.byteOffset, small.byteOffset + (small.byteLength & ~3)));
  }
  sector(index) {
    const start = (index + 1) * this.sectorSize;
    return this.bytes.subarray(start, Math.min(start + this.sectorSize, this.bytes.length));
  }
  // The table that says, for each sector, which one comes next.
  readTable() {
    const { view, sectorSize } = this;
    const places = [];
    for (let index = 0; index < 109; index += 1) places.push(view.getUint32(76 + index * 4, true));
    let next = view.getUint32(68, true);
    const seen = new Set();
    while (next < END && !seen.has(next)) {
      seen.add(next);
      const start = (next + 1) * sectorSize;
      if (start + sectorSize > this.bytes.length) break;
      for (let at = 0; at < sectorSize - 4; at += 4) places.push(view.getUint32(start + at, true));
      next = view.getUint32(start + sectorSize - 4, true);
    }
    const used = places.filter(place => place < END && (place + 1) * sectorSize < this.bytes.length);
    const table = new Uint32Array(used.length * sectorSize / 4).fill(0xffffffff);
    used.forEach((place, index) => {
      const start = (place + 1) * sectorSize;
      for (let at = 0; at < sectorSize && start + at + 4 <= this.bytes.length; at += 4) table[(index * sectorSize + at) / 4] = view.getUint32(start + at, true);
    });
    return table;
  }
  follow(start, size = Infinity) {
    const pieces = [];
    let total = 0;
    let at = start;
    const seen = new Set();
    while (at < END && !seen.has(at) && total < size) {
      seen.add(at);
      const piece = this.sector(at);
      if (!piece.length) break;
      pieces.push(piece);
      total += piece.length;
      at = at < this.table.length ? this.table[at] : END;
    }
    return join(pieces, Math.min(total, size));
  }
  readDirectory(start) {
    const data = this.follow(start);
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const entries = [];
    for (let at = 0; at + 128 <= data.length; at += 128) {
      const length = Math.min(view.getUint16(at + 64, true), 64);
      let name = '';
      for (let index = 0; index + 2 < length; index += 2) name += String.fromCharCode(view.getUint16(at + index, true));
      entries.push({ name, kind: data[at + 66], start: view.getUint32(at + 116, true), size: view.getUint32(at + 120, true) });
    }
    return entries;
  }
  stream(name) {
    const entry = this.entries.find(item => item.kind === 2 && item.name.toLowerCase() === name.toLowerCase());
    if (!entry) return null;
    if (entry.size >= this.miniLimit) return this.follow(entry.start, entry.size);
    const pieces = [];
    let at = entry.start;
    let total = 0;
    const seen = new Set();
    while (at < END && !seen.has(at) && total < entry.size) {
      seen.add(at);
      const piece = this.miniStream.subarray(at * this.miniSize, (at + 1) * this.miniSize);
      if (!piece.length) break;
      pieces.push(piece);
      total += piece.length;
      at = at < this.miniTable.length ? this.miniTable[at] : END;
    }
    return join(pieces, Math.min(total, entry.size));
  }
}
function join(pieces, size) {
  const whole = new Uint8Array(size);
  let at = 0;
  for (const piece of pieces) { if (at >= size) break; whole.set(piece.length > size - at ? piece.subarray(0, size - at) : piece, at); at += piece.length; }
  return whole;
}
