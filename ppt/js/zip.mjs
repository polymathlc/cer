// Polymath Slides: reading and writing the ZIP container of a .pptx file.
//
// Uses the browser's own (native) compression. Entries that were not changed are
// written back byte for byte in their original compressed form, so saving a
// 200 MB deck after fixing one typo is quick and cannot disturb anything else.

const textDecoder = new TextDecoder('utf-8');
const textEncoder = new TextEncoder();

const CRC_TABLES = (() => {
  const tables = [];
  for (let slice = 0; slice < 4; slice += 1) tables.push(new Uint32Array(256));
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
    tables[0][index] = value >>> 0;
  }
  for (let index = 0; index < 256; index += 1) {
    for (let slice = 1; slice < 4; slice += 1) {
      const previous = tables[slice - 1][index];
      tables[slice][index] = (previous >>> 8) ^ tables[0][previous & 255];
    }
  }
  return tables;
})();

export function crc32(bytes) {
  const [t0, t1, t2, t3] = CRC_TABLES;
  let crc = 0xffffffff;
  let index = 0;
  const quads = bytes.length - (bytes.length % 4);
  for (; index < quads; index += 4) {
    crc ^= bytes[index] | (bytes[index + 1] << 8) | (bytes[index + 2] << 16) | (bytes[index + 3] << 24);
    crc = t3[crc & 255] ^ t2[(crc >>> 8) & 255] ^ t1[(crc >>> 16) & 255] ^ t0[crc >>> 24];
  }
  for (; index < bytes.length; index += 1) crc = (crc >>> 8) ^ t0[(crc ^ bytes[index]) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

async function throughStream(bytes, stream) {
  const writer = stream.writable.getWriter();
  const failed = writer.write(bytes).then(() => writer.close());
  failed.catch(() => {});
  const reader = stream.readable.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; }
  return output;
}

let nativeDeflate = null;
function hasNativeDeflate() {
  if (nativeDeflate === null) {
    try {
      nativeDeflate = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function'
        && Boolean(new CompressionStream('deflate-raw')) && Boolean(new DecompressionStream('deflate-raw'));
    } catch (error) { nativeDeflate = false; }
  }
  return nativeDeflate;
}

export async function inflate(bytes, expectedSize = 0) {
  if (hasNativeDeflate()) {
    try { return await throughStream(bytes, new DecompressionStream('deflate-raw')); } catch (error) { /* trailing bytes: read it by hand */ }
  }
  return inflateByHand(bytes, expectedSize);
}

export async function deflate(bytes) {
  if (!hasNativeDeflate()) return null;
  return throughStream(bytes, new CompressionStream('deflate-raw'));
}

// A plain inflate for browsers without DecompressionStream('deflate-raw')
// (Safari before 16.4) and for streams with bytes after the end marker.
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DISTANCE_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function buildHuffman(lengths) {
  const counts = new Uint16Array(16);
  for (const length of lengths) counts[length] += 1;
  counts[0] = 0;
  const offsets = new Uint16Array(16);
  for (let index = 1; index < 16; index += 1) offsets[index] = offsets[index - 1] + counts[index - 1];
  const symbols = new Uint16Array(lengths.length);
  lengths.forEach((length, symbol) => { if (length) { symbols[offsets[length]] = symbol; offsets[length] += 1; } });
  return { counts, symbols };
}

// `partly` hands back what could be read when the data is cut short.
export function inflateByHand(bytes, expectedSize = 0, partly = false) {
  let output = new Uint8Array(Math.max(expectedSize || bytes.length * 4, 1024));
  let written = 0;
  let position = 0;
  let bitBuffer = 0;
  let bitCount = 0;
  const reserve = extra => {
    if (written + extra <= output.length) return;
    const bigger = new Uint8Array(Math.max(output.length * 2, written + extra));
    bigger.set(output.subarray(0, written));
    output = bigger;
  };
  const readBits = count => {
    while (bitCount < count) {
      if (position >= bytes.length) throw new Error('The compressed data ends too early.');
      bitBuffer |= bytes[position] << bitCount;
      position += 1;
      bitCount += 8;
    }
    const value = bitBuffer & ((1 << count) - 1);
    bitBuffer >>>= count;
    bitCount -= count;
    return value;
  };
  const readSymbol = table => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let length = 1; length < 16; length += 1) {
      code |= readBits(1);
      const count = table.counts[length];
      if (code - count < first) return table.symbols[index + (code - first)];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error('The compressed data is damaged.');
  };
  let fixedLiterals = null;
  let fixedDistances = null;
  let last = false;
  try {
    while (!last) {
      last = readBits(1) === 1;
      const type = readBits(2);
      if (type === 0) {
        bitBuffer = 0;
        bitCount = 0;
        const length = bytes[position] | (bytes[position + 1] << 8);
        position += 4;
        reserve(length);
        output.set(bytes.subarray(position, position + length), written);
        written += length;
        position += length;
        continue;
      }
      let literals;
      let distances;
      if (type === 1) {
        if (!fixedLiterals) {
          const lengths = [];
          for (let index = 0; index < 288; index += 1) lengths.push(index < 144 ? 8 : index < 256 ? 9 : index < 280 ? 7 : 8);
          fixedLiterals = buildHuffman(lengths);
          fixedDistances = buildHuffman(new Array(30).fill(5));
        }
        literals = fixedLiterals;
        distances = fixedDistances;
      } else if (type === 2) {
        const literalCount = readBits(5) + 257;
        const distanceCount = readBits(5) + 1;
        const codeCount = readBits(4) + 4;
        const codeLengths = new Array(19).fill(0);
        for (let index = 0; index < codeCount; index += 1) codeLengths[CODE_LENGTH_ORDER[index]] = readBits(3);
        const codeTable = buildHuffman(codeLengths);
        const lengths = [];
        while (lengths.length < literalCount + distanceCount) {
          const symbol = readSymbol(codeTable);
          if (symbol < 16) lengths.push(symbol);
          else {
            const previous = symbol === 16 ? lengths[lengths.length - 1] : 0;
            let repeat = symbol === 16 ? 3 + readBits(2) : symbol === 17 ? 3 + readBits(3) : 11 + readBits(7);
            while (repeat > 0) { lengths.push(previous); repeat -= 1; }
          }
        }
        literals = buildHuffman(lengths.slice(0, literalCount));
        distances = buildHuffman(lengths.slice(literalCount));
      } else throw new Error('The compressed data is damaged.');
      for (;;) {
        const symbol = readSymbol(literals);
        if (symbol === 256) break;
        if (symbol < 256) {
          reserve(1);
          output[written] = symbol;
          written += 1;
        } else {
          const length = LENGTH_BASE[symbol - 257] + readBits(LENGTH_EXTRA[symbol - 257]);
          const distanceSymbol = readSymbol(distances);
          const distance = DISTANCE_BASE[distanceSymbol] + readBits(DISTANCE_EXTRA[distanceSymbol]);
          reserve(length);
          for (let copied = 0; copied < length; copied += 1) {
            output[written] = output[written - distance];
            written += 1;
          }
        }
      }
    }
  } catch (error) { if (!partly || !written) throw error; }
  return output.slice(0, written);
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------
export function isZip(bytes) {
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 3 || bytes[2] === 5);
}

// Returns [{ name, method, crc, size, compressed }] without expanding anything.
export function readZipDirectory(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  const earliest = Math.max(0, bytes.length - 65557);
  for (let index = bytes.length - 22; index >= earliest; index -= 1) {
    if (view.getUint32(index, true) === 0x06054b50) { end = index; break; }
  }
  if (end < 0) throw new Error('This is not a complete PowerPoint file. It may have been cut off while downloading.');
  let entryCount = view.getUint16(end + 10, true);
  let directoryOffset = view.getUint32(end + 16, true);
  if (directoryOffset === 0xffffffff || entryCount === 0xffff) {
    const locator = end - 20;
    if (locator >= 0 && view.getUint32(locator, true) === 0x07064b50) {
      const record = Number(view.getBigUint64(locator + 8, true));
      entryCount = Number(view.getBigUint64(record + 32, true));
      directoryOffset = Number(view.getBigUint64(record + 48, true));
    }
  }
  const entries = [];
  let position = directoryOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (position + 46 > bytes.length || view.getUint32(position, true) !== 0x02014b50) break;
    const method = view.getUint16(position + 10, true);
    const crc = view.getUint32(position + 16, true);
    let compressedSize = view.getUint32(position + 20, true);
    let size = view.getUint32(position + 24, true);
    const nameLength = view.getUint16(position + 28, true);
    const extraLength = view.getUint16(position + 30, true);
    const commentLength = view.getUint16(position + 32, true);
    let headerOffset = view.getUint32(position + 42, true);
    const name = textDecoder.decode(bytes.subarray(position + 46, position + 46 + nameLength));
    if (size === 0xffffffff || compressedSize === 0xffffffff || headerOffset === 0xffffffff) {
      let extra = position + 46 + nameLength;
      const extraEnd = extra + extraLength;
      while (extra + 4 <= extraEnd) {
        const id = view.getUint16(extra, true);
        const length = view.getUint16(extra + 2, true);
        if (id === 1) {
          let cursor = extra + 4;
          if (size === 0xffffffff) { size = Number(view.getBigUint64(cursor, true)); cursor += 8; }
          if (compressedSize === 0xffffffff) { compressedSize = Number(view.getBigUint64(cursor, true)); cursor += 8; }
          if (headerOffset === 0xffffffff) headerOffset = Number(view.getBigUint64(cursor, true));
        }
        extra += 4 + length;
      }
    }
    position += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith('/')) continue;
    if (headerOffset + 30 > bytes.length || view.getUint32(headerOffset, true) !== 0x04034b50) continue;
    const dataStart = headerOffset + 30 + view.getUint16(headerOffset + 26, true) + view.getUint16(headerOffset + 28, true);
    entries.push({ name, method, crc, size, compressed: bytes.subarray(dataStart, dataStart + compressedSize) });
  }
  return entries;
}

export async function expandEntry(entry) {
  if (entry.method === 0) return entry.compressed;
  if (entry.method === 8) return inflate(entry.compressed, entry.size);
  throw new Error('“' + entry.name + '” uses a kind of compression this app cannot read.');
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------
const ALREADY_COMPRESSED = /\.(png|jpe?g|gif|webp|heic|mp4|m4v|m4a|mov|mp3|aac|avi|wmv|wma|zip|docx|xlsx|pptx|xlsb|xlsm|woff2?|fntdata)$/i;

// A small archive made in one go, without compression (chart data sheets).
export function zipStored(files) {
  const chunks = [];
  const directory = [];
  let offset = 0;
  for (const file of files) {
    const name = textEncoder.encode(file.name);
    const crc = crc32(file.bytes);
    const fields = (view, at) => {
      view.setUint16(at, 20, true);
      view.setUint16(at + 2, 0x0800, true);
      view.setUint16(at + 8, 0x21, true);
      view.setUint32(at + 10, crc, true);
      view.setUint32(at + 14, file.bytes.length, true);
      view.setUint32(at + 18, file.bytes.length, true);
      view.setUint16(at + 22, name.length, true);
    };
    const header = new Uint8Array(30 + name.length);
    const headerView = new DataView(header.buffer);
    headerView.setUint32(0, 0x04034b50, true);
    fields(headerView, 4);
    header.set(name, 30);
    const record = new Uint8Array(46 + name.length);
    const recordView = new DataView(record.buffer);
    recordView.setUint32(0, 0x02014b50, true);
    recordView.setUint16(4, 20, true);
    fields(recordView, 6);
    recordView.setUint32(42, offset, true);
    record.set(name, 46);
    directory.push(record);
    chunks.push(header, file.bytes);
    offset += header.length + file.bytes.length;
  }
  const size = directory.reduce((sum, record) => sum + record.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, size, true);
  endView.setUint32(16, offset, true);
  const output = new Uint8Array(offset + size + 22);
  let position = 0;
  for (const chunk of [...chunks, ...directory, end]) { output.set(chunk, position); position += chunk.length; }
  return output;
}

// entries: [{ name, bytes }] for new content, or [{ name, original }] to copy an
// entry from the opened file as it was.
export async function writeZip(entries, onProgress = null) {
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const chunks = [];
  const directory = [];
  let offset = 0;
  let finished = 0;
  for (const entry of entries) {
    const name = textEncoder.encode(entry.name);
    let method;
    let crc;
    let size;
    let data;
    if (entry.original) {
      ({ method, crc, size, compressed: data } = entry.original);
    } else {
      crc = crc32(entry.bytes);
      size = entry.bytes.length;
      method = 0;
      data = entry.bytes;
      if (size > 64 && !ALREADY_COMPRESSED.test(entry.name)) {
        const packed = await deflate(entry.bytes);
        if (packed && packed.length < size) { method = 8; data = packed; }
      }
    }
    const header = new Uint8Array(30 + name.length);
    const headerView = new DataView(header.buffer);
    headerView.setUint32(0, 0x04034b50, true);
    headerView.setUint16(4, 20, true);
    headerView.setUint16(6, 0x0800, true);
    headerView.setUint16(8, method, true);
    headerView.setUint16(10, time, true);
    headerView.setUint16(12, date, true);
    headerView.setUint32(14, crc, true);
    headerView.setUint32(18, data.length, true);
    headerView.setUint32(22, size, true);
    headerView.setUint16(26, name.length, true);
    header.set(name, 30);
    chunks.push(header, data);

    const record = new Uint8Array(46 + name.length);
    const recordView = new DataView(record.buffer);
    recordView.setUint32(0, 0x02014b50, true);
    recordView.setUint16(4, 20, true);
    recordView.setUint16(6, 20, true);
    recordView.setUint16(8, 0x0800, true);
    recordView.setUint16(10, method, true);
    recordView.setUint16(12, time, true);
    recordView.setUint16(14, date, true);
    recordView.setUint32(16, crc, true);
    recordView.setUint32(20, data.length, true);
    recordView.setUint32(24, size, true);
    recordView.setUint16(28, name.length, true);
    recordView.setUint32(42, offset, true);
    record.set(name, 46);
    directory.push(record);
    offset += header.length + data.length;
    finished += 1;
    if (onProgress) onProgress(finished / entries.length);
  }
  let directorySize = 0;
  for (const record of directory) { chunks.push(record); directorySize += record.length; }
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, directory.length, true);
  endView.setUint16(10, directory.length, true);
  endView.setUint32(12, directorySize, true);
  endView.setUint32(16, offset, true);
  chunks.push(end);
  const output = new Uint8Array(offset + directorySize + 22);
  let position = 0;
  for (const chunk of chunks) { output.set(chunk, position); position += chunk.length; }
  return output;
}
