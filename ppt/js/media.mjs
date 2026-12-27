// Polymath Slides: pictures and other media held in the file.

import { MEDIA_TYPES, extensionOf } from './opc.mjs';
import { metafileToSvg } from './metafile.mjs';
import { decodeTiff } from './tiff.mjs';

const byte = (bytes, offset) => bytes[offset] || 0;
const big16 = (bytes, offset) => (byte(bytes, offset) << 8) | byte(bytes, offset + 1);
const little16 = (bytes, offset) => byte(bytes, offset) | (byte(bytes, offset + 1) << 8);
const big32 = (bytes, offset) => ((byte(bytes, offset) << 24) | (byte(bytes, offset + 1) << 16) | (byte(bytes, offset + 2) << 8) | byte(bytes, offset + 3)) >>> 0;
const little32 = (bytes, offset) => (byte(bytes, offset) | (byte(bytes, offset + 1) << 8) | (byte(bytes, offset + 2) << 16) | (byte(bytes, offset + 3) << 24)) >>> 0;
const textOf = (bytes, start, length) => String.fromCharCode(...bytes.subarray(start, start + length));

// What a picture really is, whatever its name says: { type, extension }.
export function sniffMedia(bytes) {
  if (byte(bytes, 0) === 0x89 && textOf(bytes, 1, 3) === 'PNG') return { type: 'image/png', extension: 'png' };
  if (byte(bytes, 0) === 0xff && byte(bytes, 1) === 0xd8) return { type: 'image/jpeg', extension: 'jpeg' };
  if (textOf(bytes, 0, 4) === 'GIF8') return { type: 'image/gif', extension: 'gif' };
  if (textOf(bytes, 0, 4) === 'RIFF' && textOf(bytes, 8, 4) === 'WEBP') return { type: 'image/webp', extension: 'webp' };
  if (textOf(bytes, 0, 2) === 'BM') return { type: 'image/bmp', extension: 'bmp' };
  if (little32(bytes, 0) === 0x9ac6cdd7 || (little16(bytes, 0) === 1 && little16(bytes, 2) === 9)) return { type: 'image/x-wmf', extension: 'wmf' };
  if (little32(bytes, 0) === 1 && textOf(bytes, 40, 4) === ' EMF') return { type: 'image/x-emf', extension: 'emf' };
  if (textOf(bytes, 0, 4) === 'II*\0' || textOf(bytes, 0, 4) === 'MM\0*') return { type: 'image/tiff', extension: 'tiff' };
  if (textOf(bytes, 4, 4) === 'ftyp') {
    const brand = textOf(bytes, 8, 4);
    if (/hei|mif1|msf1/.test(brand)) return { type: 'image/heic', extension: 'heic' };
    if (/avi[fs]/.test(brand)) return { type: 'image/avif', extension: 'avif' };
    if (brand === 'qt  ') return { type: 'video/quicktime', extension: 'mov' };
    if (/M4A/.test(brand)) return { type: 'audio/mp4', extension: 'm4a' };
    return { type: 'video/mp4', extension: 'mp4' };
  }
  const start = textOf(bytes, 0, Math.min(400, bytes.length)).replace(/^\ufeff|^\xef\xbb\xbf/, '').trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(start)) return { type: 'image/svg+xml', extension: 'svg' };
  return null;
}

// Natural size in pixels, read from the header.
export function imageSize(bytes, type) {
  if (type === 'image/png') return { width: big32(bytes, 16), height: big32(bytes, 20) };
  if (type === 'image/gif') return { width: little16(bytes, 6), height: little16(bytes, 8) };
  if (type === 'image/bmp') return { width: little32(bytes, 18), height: Math.abs(little32(bytes, 22) | 0) };
  if (type === 'image/jpeg') {
    let position = 2;
    let turned = false;
    while (position < bytes.length - 9) {
      if (bytes[position] !== 0xff) { position += 1; continue; }
      const marker = bytes[position + 1];
      if (marker === 0xe1 && textOf(bytes, position + 4, 4) === 'Exif') turned = exifIsTurned(bytes, position + 10);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        const height = big16(bytes, position + 5);
        const width = big16(bytes, position + 7);
        return turned ? { width: height, height: width } : { width, height };
      }
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) position += 2;
      else position += 2 + big16(bytes, position + 2);
    }
  }
  if (type === 'image/svg+xml') {
    const source = new TextDecoder().decode(bytes.subarray(0, 4000));
    const tag = /<svg[^>]*>/i.exec(source);
    if (tag) {
      const read = name => { const match = new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)(px|pt|in|cm|mm)?\\s*["']`, 'i').exec(tag[0]); return match ? Number(match[1]) * ({ pt: 4 / 3, in: 96, cm: 37.8, mm: 3.78 }[match[2]] || 1) : 0; };
      const view = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(tag[0]);
      const width = read('width') || (view ? Number(view[1]) : 0);
      const height = read('height') || (view ? Number(view[2]) : 0);
      if (width && height) return { width, height };
    }
    return { width: 300, height: 150 };
  }
  if (type === 'image/x-emf') return { width: Math.max(1, (little32(bytes, 32) - little32(bytes, 24)) * 96 / 2540), height: Math.max(1, (little32(bytes, 36) - little32(bytes, 28)) * 96 / 2540) };
  if (type === 'image/x-wmf' && little32(bytes, 0) === 0x9ac6cdd7) {
    const signed = offset => (little16(bytes, offset) << 16) >> 16;
    const inch = little16(bytes, 14) || 1440;
    return { width: Math.abs(signed(10) - signed(6)) * 96 / inch, height: Math.abs(signed(12) - signed(8)) * 96 / inch };
  }
  return null;
}
function exifIsTurned(bytes, start) {
  const little = textOf(bytes, start, 2) === 'II';
  const read16 = offset => (little ? little16(bytes, offset) : big16(bytes, offset));
  const read32 = offset => (little ? little32(bytes, offset) : big32(bytes, offset));
  const directory = start + read32(start + 4);
  const count = read16(directory);
  for (let index = 0; index < Math.min(count, 64); index += 1) {
    const entry = directory + 2 + index * 12;
    if (read16(entry) === 0x112) return read16(entry + 8) >= 5;
  }
  return false;
}

export function bytesToBase64(bytes) {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}
export function base64ToBytes(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

const MISSING_PICTURE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100" preserveAspectRatio="none"><rect width="160" height="100" fill="#f1f3f6"/><path d="M0 0L160 100M160 0L0 100" stroke="#cfd6de"/></svg>')}`;

async function clearColour(address, { r, g, b }, slack) {
  const image = new Image();
  image.src = address;
  await image.decode();
  const wide = image.naturalWidth || 800;
  const tall = image.naturalHeight || 600;
  const scale = Math.min(1, 2000 / Math.max(wide, tall));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(wide * scale));
  canvas.height = Math.max(1, Math.round(tall * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = pixels;
  for (let at = 0; at < data.length; at += 4) if (Math.abs(data[at] - r) <= slack && Math.abs(data[at + 1] - g) <= slack && Math.abs(data[at + 2] - b) <= slack) data[at + 3] = 0;
  context.putImageData(pixels, 0, 0);
  return canvas.toDataURL('image/png');
}

// Hands out addresses for the media parts of one open file.
export class MediaStore {
  constructor() {
    this.addresses = new Map();
    this.sizes = new Map();
    this.inline = false;          // data: addresses, for pictures of slides that must stand alone
    this.inlineAddresses = new Map();
    this.cleared = new Map();
    this.waiting = new Set();     // pictures still being repainted; an export waits for these
  }
  typeOf(part) {
    const sniffed = part.bytes ? sniffMedia(part.bytes) : null;
    return sniffed ? sniffed.type : part.contentType || MEDIA_TYPES[extensionOf(part.name)] || 'application/octet-stream';
  }
  contentOf(part) {
    const type = this.typeOf(part);
    if (type === 'image/x-emf' || type === 'image/x-wmf') {
      try {
        const svg = metafileToSvg(part.bytes);
        if (svg) return { type: 'image/svg+xml', bytes: new TextEncoder().encode(svg) };
      } catch (error) { /* shown as a crossed box instead */ }
      return null;
    }
    if (type === 'image/tiff') {
      try {
        const picture = decodeTiff(part.bytes);
        if (picture) {
          const canvas = document.createElement('canvas');
          canvas.width = picture.width;
          canvas.height = picture.height;
          canvas.getContext('2d').putImageData(new ImageData(picture.pixels, picture.width, picture.height), 0, 0);
          return { type: 'image/png', bytes: base64ToBytes(canvas.toDataURL('image/png').split(',')[1]) };
        }
      } catch (error) { /* left to the browser, which on a Mac may manage it */ }
    }
    return { type, bytes: part.bytes };
  }
  url(part) {
    if (!part || !part.bytes) return MISSING_PICTURE;
    const cache = this.inline ? this.inlineAddresses : this.addresses;
    const known = cache.get(part.bytes);
    if (known) return known;
    const content = this.contentOf(part);
    let address = MISSING_PICTURE;
    if (content) address = this.inline ? `data:${content.type};base64,${bytesToBase64(content.bytes)}` : URL.createObjectURL(new Blob([content.bytes], { type: content.type }));
    cache.set(part.bytes, address);
    return address;
  }
  // Puts a picture into an <img>. One colour may be asked to be clear: that
  // copy is painted once and remembered.
  show(image, fill) {
    const plain = fill.image ? this.url(fill.image) : fill.address || this.url(null);
    image.src = plain;
    const clear = fill.transparentColor;
    if (!clear || !fill.image || !fill.image.bytes || plain === MISSING_PICTURE) return;
    if (!this.cleared.has(fill.image.bytes)) this.cleared.set(fill.image.bytes, new Map());
    const copies = this.cleared.get(fill.image.bytes);
    const key = [clear.r, clear.g, clear.b].map(Math.round).join();
    if (!copies.has(key)) copies.set(key, clearColour(this.url(fill.image), clear, this.typeOf(fill.image) === 'image/jpeg' ? 14 : 3).catch(() => null));
    const work = copies.get(key).then(address => { if (address) image.src = address; });
    this.waiting.add(work);
    work.finally(() => this.waiting.delete(work));
  }
  async settled() { while (this.waiting.size) await Promise.all([...this.waiting]); }
  size(part) {
    if (!part || !part.bytes) return null;
    if (!this.sizes.has(part.bytes)) this.sizes.set(part.bytes, imageSize(part.bytes, this.typeOf(part)));
    return this.sizes.get(part.bytes);
  }
  release() {
    for (const address of this.addresses.values()) if (address.startsWith('blob:')) URL.revokeObjectURL(address);
    this.addresses.clear();
    this.inlineAddresses.clear();
    this.cleared.clear();
  }
}
