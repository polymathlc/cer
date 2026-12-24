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

// ---------------------------------------------------------------------------
// Writing one. root: { name: bytes, or another object for a folder }
// ---------------------------------------------------------------------------
const SECTOR = 512;
const MINI = 64;
const SMALL = 4096;            // streams under this share the small sectors
const NOTHING = 0xffffffff;
const order = (a, b) => a.length - b.length || (a.toUpperCase() < b.toUpperCase() ? -1 : 1);

export function writeCompoundFile(root) {
  const entries = [{ name: 'Root Entry', kind: 5, left: NOTHING, right: NOTHING, child: NOTHING, black: 1 }];
  // The things in one folder hang together as a balanced red and black tree.
  const hang = (names, folder, depth, deepest) => {
    if (!names.length) return NOTHING;
    const middle = names.length >> 1;
    const name = names[middle];
    const value = folder[name];
    const entry = { name, kind: value instanceof Uint8Array ? 2 : 1, bytes: value instanceof Uint8Array ? value : null, child: NOTHING, black: depth === deepest && depth > 0 ? 0 : 1 };
    const index = entries.push(entry) - 1;
    entry.left = hang(names.slice(0, middle), folder, depth + 1, deepest);
    entry.right = hang(names.slice(middle + 1), folder, depth + 1, deepest);
    if (!entry.bytes) entry.child = folderOf(value);
    return index;
  };
  const folderOf = folder => { const names = Object.keys(folder).sort(order); return hang(names, folder, 0, Math.floor(Math.log2(names.length || 1))); };
  entries[0].child = folderOf(root);

  // The big streams, then the small ones packed together, then the lists that say where things are.
  const table = [];
  const pieces = [];
  const store = (bytes, sector = SECTOR) => {
    const count = Math.ceil(bytes.length / sector);
    if (!count) return END;
    const start = table.length;
    for (let index = 0; index < count; index += 1) table.push(index === count - 1 ? END : start + index + 1);
    pieces.push([bytes, count * sector]);
    return start;
  };
  const small = [];
  const miniTable = [];
  for (const entry of entries) {
    if (!entry.bytes) { entry.start = entry.kind === 5 ? END : 0; entry.size = 0; continue; }
    entry.size = entry.bytes.length;
    if (entry.size >= SMALL) { entry.start = store(entry.bytes); continue; }
    const count = Math.ceil(entry.size / MINI);
    entry.start = count ? miniTable.length : END;
    for (let index = 0; index < count; index += 1) miniTable.push(index === count - 1 ? END : entry.start + index + 1);
    const padded = new Uint8Array(count * MINI);
    padded.set(entry.bytes);
    small.push(padded);
  }
  const mini = join(small, miniTable.length * MINI);
  entries[0].start = store(mini);
  entries[0].size = mini.length;
  const numbers = (list, sector) => { const bytes = new Uint8Array(Math.ceil(list.length * 4 / sector) * sector).fill(0xff); const view = new DataView(bytes.buffer); list.forEach((value, index) => view.setUint32(index * 4, value, true)); return bytes; };
  const miniList = numbers(miniTable, SECTOR);
  const miniStart = store(miniList);
  const directory = new Uint8Array(Math.ceil(entries.length / 4) * SECTOR);
  const page = new DataView(directory.buffer);
  for (let index = 0; index < directory.length / 128; index += 1) {
    const at = index * 128;
    const entry = entries[index];
    for (const offset of [68, 72, 76]) page.setUint32(at + offset, NOTHING, true);
    if (!entry) continue;
    [...entry.name].forEach((letter, place) => page.setUint16(at + place * 2, letter.charCodeAt(0), true));
    page.setUint16(at + 64, (entry.name.length + 1) * 2, true);
    directory[at + 66] = entry.kind;
    directory[at + 67] = entry.black;
    page.setUint32(at + 68, entry.left, true);
    page.setUint32(at + 72, entry.right, true);
    page.setUint32(at + 76, entry.child, true);
    page.setUint32(at + 116, entry.start, true);
    page.setUint32(at + 120, entry.size, true);
  }
  const directoryStart = store(directory);

  // The table of sectors lists itself too, and past 109 sectors of table its own places need sectors.
  const each = SECTOR / 4;
  let tableSectors = 0;
  let extra = 0;
  for (;;) {
    const need = Math.ceil((table.length + tableSectors + extra) / each);
    const more = need > 109 ? Math.ceil((need - 109) / (each - 1)) : 0;
    if (need === tableSectors && more === extra) break;
    tableSectors = need;
    extra = more;
  }
  const tableStart = table.length;
  const places = Array.from({ length: tableSectors }, (_, index) => tableStart + index);
  for (let index = 0; index < tableSectors; index += 1) table.push(0xfffffffd);
  const extraStart = table.length;
  for (let index = 0; index < extra; index += 1) table.push(0xfffffffc);
  const total = table.length;
  pieces.push([numbers(table, SECTOR), tableSectors * SECTOR]);
  const further = places.slice(109);
  for (let index = 0; index < extra; index += 1) { const list = further.slice(index * (each - 1), (index + 1) * (each - 1)); while (list.length < each - 1) list.push(NOTHING); list.push(index === extra - 1 ? END : extraStart + index + 1); pieces.push([numbers(list, SECTOR), SECTOR]); }

  const file = new Uint8Array(SECTOR * (total + 1));
  const head = new DataView(file.buffer);
  file.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  for (const [offset, value] of [[24, 0x3e], [26, 3], [28, 0xfffe], [30, 9], [32, 6]]) head.setUint16(offset, value, true);
  for (const [offset, value] of [[44, tableSectors], [48, directoryStart], [56, SMALL], [60, miniStart], [64, miniList.length / SECTOR], [68, extra ? extraStart : END], [72, extra]]) head.setUint32(offset, value, true);
  for (let index = 0; index < 109; index += 1) head.setUint32(76 + index * 4, index < places.length ? places[index] : NOTHING, true);
  let at = SECTOR;
  for (const [bytes, room] of pieces) { file.set(bytes, at); at += room; }
  return file;
}
