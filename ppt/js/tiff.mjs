// Polymath Slides: TIFF pictures. PowerPoint on the Mac stores many pasted
// pictures as TIFF, which only Safari can show. This reads the usual kinds into
// plain pixels. Returns { width, height, pixels } (RGBA), or null.

import { inflateByHand } from './zip.mjs';

export function decodeTiff(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const little = view.getUint16(0, false) === 0x4949;
  const read16 = offset => view.getUint16(offset, little);
  const read32 = offset => view.getUint32(offset, little);
  if (read16(2) !== 42) return null;
  const directory = read32(4);
  const tags = new Map();
  const count = read16(directory);
  for (let index = 0; index < count; index += 1) {
    const entry = directory + 2 + index * 12;
    const type = read16(entry + 2);
    const total = read32(entry + 4);
    const size = { 1: 1, 2: 1, 3: 2, 4: 4 }[type];
    if (!size) continue;
    const at = size * total <= 4 ? entry + 8 : read32(entry + 8);
    const values = [];
    for (let item = 0; item < total && at + (item + 1) * size <= bytes.length; item += 1) values.push(size === 1 ? view.getUint8(at + item) : size === 2 ? read16(at + item * 2) : read32(at + item * 4));
    tags.set(read16(entry), values);
  }
  const one = (tag, fallback) => (tags.has(tag) && tags.get(tag).length ? tags.get(tag)[0] : fallback);
  const width = one(256, 0);
  const height = one(257, 0);
  const bits = one(258, 1);
  const compression = one(259, 1);
  const photometric = one(262, 1);
  const samples = one(277, 1);
  const planar = one(284, 1);
  const predictor = one(317, 1);
  const palette = tags.get(320);
  if (!width || !height || width * height > 60e6 || ![1, 8, 16].includes(bits) || planar !== 1) return null;
  const tiled = tags.has(324);
  const offsets = tags.get(tiled ? 324 : 273) || [];
  const lengths = tags.get(tiled ? 325 : 279) || [];
  const blockWidth = tiled ? one(322, width) : width;
  const blockHeight = tiled ? one(323, height) : one(278, height);
  const across = Math.ceil(width / blockWidth);
  const rowBytes = Math.ceil((blockWidth * samples * bits) / 8);
  const pixels = new Uint8ClampedArray(width * height * 4);
  offsets.forEach((offset, block) => {
    const packed = bytes.subarray(offset, offset + (lengths[block] || bytes.length - offset));
    let data;
    if (compression === 1) data = packed;
    else if (compression === 5) data = unpackLzw(packed);
    else if (compression === 32773) data = unpackBits(packed);
    else if (compression === 8 || compression === 32946) data = inflateByHand(packed.subarray(2));
    else return;
    if (predictor === 2 && bits === 8) {
      data = data.slice();
      for (let row = 0; row * rowBytes < data.length; row += 1) for (let index = samples; index < rowBytes; index += 1) data[row * rowBytes + index] = (data[row * rowBytes + index] + data[row * rowBytes + index - samples]) & 255;
    }
    const startX = (block % across) * blockWidth;
    const startY = Math.floor(block / across) * blockHeight;
    const sample = (row, column, channel) => {
      if (bits === 8) return data[row * rowBytes + column * samples + channel];
      if (bits === 16) return data[row * rowBytes + (column * samples + channel) * 2 + (little ? 1 : 0)];
      return (data[row * rowBytes + (column >> 3)] >> (7 - (column & 7))) & 1 ? 255 : 0;
    };
    for (let row = 0; row < blockHeight && startY + row < height; row += 1) {
      for (let column = 0; column < blockWidth && startX + column < width; column += 1) {
        const target = ((startY + row) * width + startX + column) * 4;
        let red;
        let green;
        let blue;
        let alpha = 255;
        if (photometric === 3 && palette) {
          const index = sample(row, column, 0);
          const third = palette.length / 3;
          red = palette[index] >> 8; green = palette[index + third] >> 8; blue = palette[index + third * 2] >> 8;
        } else if (photometric === 5 && samples >= 4) {
          const black = 1 - sample(row, column, 3) / 255;
          red = (255 - sample(row, column, 0)) * black; green = (255 - sample(row, column, 1)) * black; blue = (255 - sample(row, column, 2)) * black;
        } else if (samples >= 3) {
          red = sample(row, column, 0); green = sample(row, column, 1); blue = sample(row, column, 2);
          if (samples >= 4) alpha = sample(row, column, 3);
        } else {
          red = sample(row, column, 0);
          if (photometric === 0) red = 255 - red;
          green = red; blue = red;
          if (samples === 2) alpha = sample(row, column, 1);
        }
        // Colours may be stored already multiplied by their transparency.
        if (alpha > 0 && alpha < 255 && one(338, 0) === 1) { red = (red * 255) / alpha; green = (green * 255) / alpha; blue = (blue * 255) / alpha; }
        pixels[target] = red; pixels[target + 1] = green; pixels[target + 2] = blue; pixels[target + 3] = alpha;
      }
    }
  });
  return { width, height, pixels };
}

function unpackBits(input) {
  const output = [];
  let position = 0;
  while (position < input.length) {
    const code = (input[position] << 24) >> 24;
    position += 1;
    if (code >= 0) { for (let index = 0; index <= code; index += 1) output.push(input[position + index]); position += code + 1; }
    else if (code !== -128) { for (let index = 0; index < 1 - code; index += 1) output.push(input[position]); position += 1; }
  }
  return Uint8Array.from(output);
}

function unpackLzw(input) {
  let output = new Uint8Array(input.length * 4 + 1024);
  let written = 0;
  const push = piece => {
    if (written + piece.length > output.length) { const bigger = new Uint8Array(Math.max(output.length * 2, written + piece.length)); bigger.set(output); output = bigger; }
    output.set(piece, written);
    written += piece.length;
  };
  let table = [];
  const reset = () => { table = []; for (let index = 0; index < 256; index += 1) table.push(Uint8Array.of(index)); table.push(null, null); };
  reset();
  let width = 9;
  let bitPosition = 0;
  let previous = null;
  for (;;) {
    if (bitPosition + width > input.length * 8) break;
    let code = 0;
    for (let bit = 0; bit < width; bit += 1) code = (code << 1) | ((input[(bitPosition + bit) >> 3] >> (7 - ((bitPosition + bit) & 7))) & 1);
    bitPosition += width;
    if (code === 257) break;
    if (code === 256) { reset(); width = 9; previous = null; continue; }
    let entry = table[code];
    if (!entry) { if (!previous) break; entry = new Uint8Array(previous.length + 1); entry.set(previous); entry[previous.length] = previous[0]; }
    push(entry);
    if (previous) { const added = new Uint8Array(previous.length + 1); added.set(previous); added[previous.length] = entry[0]; table.push(added); }
    previous = entry;
    width = table.length >= 2047 ? 12 : table.length >= 1023 ? 11 : table.length >= 511 ? 10 : 9;
  }
  return output.slice(0, written);
}
