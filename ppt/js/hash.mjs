// Polymath Slides: SHA-1, SHA-256, SHA-384 and SHA-512, worked out here and at once.
// The browser has its own, but only one careful step at a time; a locked file asks for
// a hundred thousand in a row.

const bytesOf = (words, length) => { const bytes = new Uint8Array(words.length * 4); const view = new DataView(bytes.buffer); words.forEach((word, index) => view.setInt32(index * 4, word)); return bytes.slice(0, length); };
// The message with its padding: a one, noughts, and the length in bits.
function padded(message, block) {
  const tail = block === 64 ? 8 : 16;
  const size = Math.ceil((message.length + 1 + tail) / block) * block;
  const data = new Uint8Array(size);
  data.set(message);
  data[message.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(size - 4, (message.length * 8) >>> 0);
  view.setUint32(size - 8, Math.floor(message.length / 0x20000000));
  return view;
}

// Each of these takes one block, already in `w`, into the state.
const w1 = new Int32Array(80);
function block1(state) {
  const w = w1;
  for (let i = 16; i < 80; i += 1) { const mixed = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]; w[i] = (mixed << 1) | (mixed >>> 31); }
  let a = state[0]; let b = state[1]; let c = state[2]; let d = state[3]; let e = state[4];
  for (let i = 0; i < 80; i += 1) {
    const mixed = i < 20 ? ((b & c) | (~b & d)) + 0x5a827999 : i < 40 ? (b ^ c ^ d) + 0x6ed9eba1 : i < 60 ? ((b & c) | (b & d) | (c & d)) + 0x8f1bbcdc : (b ^ c ^ d) + 0xca62c1d6;
    const next = (((a << 5) | (a >>> 27)) + mixed + e + w[i]) | 0;
    e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = next;
  }
  state[0] += a; state[1] += b; state[2] += c; state[3] += d; state[4] += e;
}

// The first 32 or 64 bits of the fractional parts of the roots of the first primes.
const primes = count => { const found = []; for (let n = 2; found.length < count; n += 1) if (found.every(prime => n % prime)) found.push(n); return found; };
// The whole-number root of n, by halving.
function rootOf(n, power) { let low = 0n; let high = 1n << BigInt(Math.ceil(n.toString(2).length / Number(power)) + 1); while (high - low > 1n) { const middle = (low + high) >> 1n; if (middle ** power <= n) low = middle; else high = middle; } return low; }
const fraction = (prime, power, bits) => rootOf(BigInt(prime) << (BigInt(bits) * power), power) & ((1n << BigInt(bits)) - 1n);
const pairs = list => { const flat = new Int32Array(list.length * 2); list.forEach((value, index) => { flat[index * 2] = Number(value >> 32n) | 0; flat[index * 2 + 1] = Number(value & 0xffffffffn) | 0; }); return flat; };
let tables = null;
const constants = () => {
  if (!tables) {
    const list = primes(80);
    tables = {
      k256: new Int32Array(list.slice(0, 64).map(prime => Number(fraction(prime, 3n, 32)) | 0)),
      h256: new Int32Array(list.slice(0, 8).map(prime => Number(fraction(prime, 2n, 32)) | 0)),
      k512: pairs(list.map(prime => fraction(prime, 3n, 64))),
      h512: pairs(list.slice(0, 8).map(prime => fraction(prime, 2n, 64))),
      h1: new Int32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]),
      h384: pairs(list.slice(8, 16).map(prime => fraction(prime, 2n, 64))),
    };
  }
  return tables;
};

const turn = (value, by) => (value >>> by) | (value << (32 - by));
const w256 = new Int32Array(64);
function block256(state) {
  const w = w256;
  const { k256: k } = constants();
  for (let i = 16; i < 64; i += 1) w[i] = (w[i - 16] + (turn(w[i - 15], 7) ^ turn(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 7] + (turn(w[i - 2], 17) ^ turn(w[i - 2], 19) ^ (w[i - 2] >>> 10))) | 0;
  let a = state[0]; let b = state[1]; let c = state[2]; let d = state[3]; let e = state[4]; let f = state[5]; let g = state[6]; let h = state[7];
  for (let i = 0; i < 64; i += 1) {
    const first = (h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + k[i] + w[i]) | 0;
    const second = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    h = g; g = f; f = e; e = (d + first) | 0; d = c; c = b; b = a; a = (first + second) | 0;
  }
  state[0] += a; state[1] += b; state[2] += c; state[3] += d; state[4] += e; state[5] += f; state[6] += g; state[7] += h;
}

// 64-bit words are kept as two halves, high then low. Written out at length because
// this is the loop that runs a hundred thousand times.
const w512 = new Int32Array(160);
const carry = sum => (sum / 4294967296) | 0;
function block512(H) {
  const W = w512;
  const { k512: K } = constants();
  for (let i = 32; i < 160; i += 2) {
    const ah = W[i - 30]; const al = W[i - 29]; const bh = W[i - 4]; const bl = W[i - 3];
    const s0h = ((ah >>> 1) | (al << 31)) ^ ((ah >>> 8) | (al << 24)) ^ (ah >>> 7);
    const s0l = ((al >>> 1) | (ah << 31)) ^ ((al >>> 8) | (ah << 24)) ^ ((al >>> 7) | (ah << 25));
    const s1h = ((bh >>> 19) | (bl << 13)) ^ ((bl >>> 29) | (bh << 3)) ^ (bh >>> 6);
    const s1l = ((bl >>> 19) | (bh << 13)) ^ ((bh >>> 29) | (bl << 3)) ^ ((bl >>> 6) | (bh << 26));
    const low = (W[i - 31] >>> 0) + (s0l >>> 0) + (W[i - 13] >>> 0) + (s1l >>> 0);
    W[i + 1] = low | 0;
    W[i] = (W[i - 32] + s0h + W[i - 14] + s1h + carry(low)) | 0;
  }
  let ah = H[0]; let al = H[1]; let bh = H[2]; let bl = H[3]; let ch = H[4]; let cl = H[5]; let dh = H[6]; let dl = H[7];
  let eh = H[8]; let el = H[9]; let fh = H[10]; let fl = H[11]; let gh = H[12]; let gl = H[13]; let hh = H[14]; let hl = H[15];
  for (let i = 0; i < 160; i += 2) {
    const s1h = ((eh >>> 14) | (el << 18)) ^ ((eh >>> 18) | (el << 14)) ^ ((el >>> 9) | (eh << 23));
    const s1l = ((el >>> 14) | (eh << 18)) ^ ((el >>> 18) | (eh << 14)) ^ ((eh >>> 9) | (el << 23));
    const low1 = (hl >>> 0) + (s1l >>> 0) + (((el & fl) ^ (~el & gl)) >>> 0) + (K[i + 1] >>> 0) + (W[i + 1] >>> 0);
    const high1 = (hh + s1h + ((eh & fh) ^ (~eh & gh)) + K[i] + W[i] + carry(low1)) | 0;
    const s0h = ((ah >>> 28) | (al << 4)) ^ ((al >>> 2) | (ah << 30)) ^ ((al >>> 7) | (ah << 25));
    const s0l = ((al >>> 28) | (ah << 4)) ^ ((ah >>> 2) | (al << 30)) ^ ((ah >>> 7) | (al << 25));
    const low2 = (s0l >>> 0) + (((al & bl) ^ (al & cl) ^ (bl & cl)) >>> 0);
    const high2 = (s0h + ((ah & bh) ^ (ah & ch) ^ (bh & ch)) + carry(low2)) | 0;
    hh = gh; hl = gl; gh = fh; gl = fl; fh = eh; fl = el;
    const lowE = (dl >>> 0) + (low1 >>> 0);
    eh = (dh + high1 + carry(lowE)) | 0; el = lowE | 0;
    dh = ch; dl = cl; ch = bh; cl = bl; bh = ah; bl = al;
    const lowA = (low1 >>> 0) + (low2 >>> 0);
    ah = (high1 + high2 + carry(lowA)) | 0; al = lowA | 0;
  }
  const add = (at, high, low) => { const sum = (H[at + 1] >>> 0) + (low >>> 0); H[at] = (H[at] + high + carry(sum)) | 0; H[at + 1] = sum | 0; };
  add(0, ah, al); add(2, bh, bl); add(4, ch, cl); add(6, dh, dl); add(8, eh, el); add(10, fh, fl); add(12, gh, gl); add(14, hh, hl);
}

const KINDS = {
  SHA1: { name: 'SHA-1', size: 20, block: 64, w: w1, step: block1, start: 'h1' },
  SHA256: { name: 'SHA-256', size: 32, block: 64, w: w256, step: block256, start: 'h256' },
  SHA384: { name: 'SHA-384', size: 48, block: 128, w: w512, step: block512, start: 'h384' },
  SHA512: { name: 'SHA-512', size: 64, block: 128, w: w512, step: block512, start: 'h512' },
};
function digest({ size, block, w, step, start }, message) {
  const view = padded(message, block);
  const state = constants()[start].slice();
  for (let at = 0; at < view.byteLength; at += block) { for (let i = 0; i < block / 4; i += 1) w[i] = view.getInt32(at + i * 4); step(state); }
  return bytesOf(state, size);
}
// value = hash(number + value), for number = 0, 1, 2 … The bytes stay words all the way.
function spin({ size, block, w, step, start }, value, count) {
  const first = constants()[start];
  const words = size / 4;
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  const state = first.slice();
  for (let i = 0; i < words; i += 1) state[i] = view.getInt32(i * 4);
  for (let number = 0; number < count; number += 1) {
    w[0] = (number << 24) | ((number & 0xff00) << 8) | ((number >>> 8) & 0xff00) | (number >>> 24);
    for (let i = 0; i < words; i += 1) w[i + 1] = state[i];
    w[words + 1] = 0x80000000;
    for (let i = words + 2; i < block / 4; i += 1) w[i] = 0;
    w[block / 4 - 1] = (size + 4) * 8;
    state.set(first);
    step(state);
  }
  return bytesOf(state, size);
}
export const HASHES = Object.fromEntries(Object.entries(KINDS).map(([key, kind]) => [key, { name: kind.name, size: kind.size, of: message => digest(kind, message), spin: (value, count) => spin(kind, value, count) }]));
export const hashNamed = name => HASHES[String(name || '').toUpperCase().replace(/[^A-Z0-9]/g, '')] || null;
