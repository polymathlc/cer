// Polymath Slides: presentations locked with a password. The file you see is a container;
// the real one is inside it, encrypted with AES. The key comes from the password, worked
// through a hash many thousands of times so that guessing is slow. Everything happens on
// this computer. Two kinds are read: "agile" (Office 2010 and later), which is also the
// kind that is written, and "standard" (Office 2007).

import { CompoundFile, isCompoundFile, writeCompoundFile } from './cfb.mjs';
import { HASHES, hashNamed } from './hash.mjs';
import { parseXml } from './xml.mjs';
import { bytesToBase64, base64ToBytes } from './media.mjs';

const PIECE = 4096;
const TURNS = 100000;
const FOR = { check: [0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79], checked: [0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e], key: [0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6], sealKey: [0x5f, 0xb2, 0xad, 0x01, 0x0c, 0xb9, 0xe1, 0xf6], seal: [0xa0, 0x67, 0x7f, 0x02, 0xb2, 0x2c, 0x84, 0x33] };

const joined = (...pieces) => { const whole = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0)); let at = 0; for (const piece of pieces) { whole.set(piece, at); at += piece.length; } return whole; };
const number32 = value => new Uint8Array([value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255]);
const wide = words => { const bytes = new Uint8Array(words.length * 2); for (let index = 0; index < words.length; index += 1) { bytes[index * 2] = words.charCodeAt(index) & 255; bytes[index * 2 + 1] = words.charCodeAt(index) >> 8; } return bytes; };
// Cut to length, or filled up with 0x36.
const fitted = (bytes, length) => { const out = new Uint8Array(length).fill(0x36); out.set(bytes.subarray(0, length)); return out; };
const same = (first, second) => first.length === second.length && first.every((value, index) => value === second[index]);
const chance = length => crypto.getRandomValues(new Uint8Array(length));

// ---- AES in chains, with no padding of its own ----
const NONE = new Uint8Array(16);
const importKey = key => crypto.subtle.importKey('raw', key, 'AES-CBC', false, ['encrypt', 'decrypt']);
async function encrypt(key, iv, bytes) { return new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, bytes)).slice(0, bytes.length); }
async function decrypt(key, iv, bytes) {
  // The browser insists on padding, so a block that decrypts to nothing but padding is added.
  const end = await crypto.subtle.encrypt({ name: 'AES-CBC', iv: bytes.slice(-16) }, key, new Uint8Array(0));
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key, joined(bytes, new Uint8Array(end))));
}

export const isLocked = bytes => { if (!isCompoundFile(bytes)) return false; try { return Boolean(new CompoundFile(bytes).stream('EncryptedPackage')); } catch (error) { return false; } };
export class WrongPassword extends Error { constructor() { super('That password is not right.'); this.name = 'WrongPassword'; } }

// The file inside, as bytes. Throws WrongPassword.
export async function unlock(bytes, password) {
  const container = new CompoundFile(bytes);
  const info = container.stream('EncryptionInfo');
  const secret = container.stream('EncryptedPackage');
  if (!info || !secret || secret.length < 24) throw new Error('This locked file is damaged.');
  const view = new DataView(info.buffer, info.byteOffset, info.byteLength);
  const [major, minor] = [view.getUint16(0, true), view.getUint16(2, true)];
  const size = new DataView(secret.buffer, secret.byteOffset, 8).getUint32(0, true);
  const body = secret.slice(8, 8 + Math.floor((secret.length - 8) / 16) * 16);
  const open = major === 4 && minor === 4 ? await unlockAgile(info.subarray(8), body, password) : minor === 2 && major >= 2 && major <= 4 ? await unlockStandard(info, body, password) : null;
  if (!open) throw new Error('This file is locked in a way that cannot be opened here.');
  return open.slice(0, Math.min(size, open.length));
}

const strengthened = (hash, salt, password, turns) => hash.spin(hash.of(joined(salt, wide(password))), turns);

async function unlockAgile(xml, body, password) {
  const { root } = parseXml(new TextDecoder().decode(xml));
  const data = root.child('keyData');
  const holder = [...root.descendants()].find(node => node.localName === 'encryptedKey');
  const settings = node => ({ hash: hashNamed(node.get('hashAlgorithm')), hashSize: node.number('hashSize'), block: node.number('blockSize', 16), key: node.number('keyBits') / 8, salt: base64ToBytes(node.get('saltValue', '')) });
  if (!data || !holder || !/AES/i.test(data.get('cipherAlgorithm', '')) || !/CBC/i.test(data.get('cipherChaining', ''))) return null;
  const own = settings(holder);
  const file = settings(data);
  if (!own.hash || !file.hash || own.block !== 16) return null;
  const strong = strengthened(own.hash, own.salt, password, holder.number('spinCount'));
  const read = async (use, name) => decrypt(await importKey(fitted(own.hash.of(joined(strong, new Uint8Array(use))), own.key)), fitted(own.salt, 16), base64ToBytes(holder.get(name, '')));
  const check = (await read(FOR.check, 'encryptedVerifierHashInput')).slice(0, own.salt.length);
  const checked = (await read(FOR.checked, 'encryptedVerifierHashValue')).slice(0, own.hashSize);
  if (!same(own.hash.of(check), checked)) throw new WrongPassword();
  const key = await importKey((await read(FOR.key, 'encryptedKeyValue')).slice(0, file.key));
  // All in one go; then each piece's first block is put right, because it had a start of its own.
  const plain = await decrypt(key, NONE, body);
  for (let start = 0, piece = 0; start < plain.length; start += PIECE, piece += 1) {
    const iv = fitted(file.hash.of(joined(file.salt, number32(piece))), 16);
    for (let at = 0; at < 16; at += 1) plain[start + at] ^= iv[at] ^ (start ? body[start - 16 + at] : 0);
  }
  return plain;
}

async function unlockStandard(info, body, password) {
  const view = new DataView(info.buffer, info.byteOffset, info.byteLength);
  const headerSize = view.getUint32(8, true);
  const bits = view.getUint32(12 + 16, true) || 128;
  const algorithm = view.getUint32(12 + 8, true);
  if (![0x660e, 0x660f, 0x6610, 0].includes(algorithm)) return null;
  const at = 12 + headerSize;
  const salt = info.slice(at + 4, at + 20);
  const check = info.slice(at + 20, at + 36);
  const checked = info.slice(at + 40, at + 72);
  const hash = HASHES.SHA1;
  const strong = hash.of(joined(strengthened(hash, salt, password, 50000), number32(0)));
  const spread = value => { const block = new Uint8Array(64).fill(value); strong.forEach((byte, index) => { block[index] ^= byte; }); return hash.of(block); };
  const key = await importKey(joined(spread(0x36), spread(0x5c)).slice(0, bits / 8));
  // Block by block with no chain: undo the chain the browser puts in.
  const single = async bytes => { const plain = await decrypt(key, NONE, bytes); for (let index = 16; index < plain.length; index += 1) plain[index] ^= bytes[index - 16]; return plain; };
  if (!same(hash.of(await single(check)), (await single(checked)).slice(0, 20))) throw new WrongPassword();
  return single(body);
}

// ---------------------------------------------------------------------------
// Locking
// ---------------------------------------------------------------------------
const string = words => { const bytes = wide(words); return joined(number32(bytes.length), bytes, new Uint8Array((4 - bytes.length % 4) % 4)); };
const VERSIONS = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
// What the container says about itself. It is the same in every locked file.
function dataSpaces() {
  const reference = joined(number32(1), number32(0), string('EncryptedPackage'), string('StrongEncryptionDataSpace'));
  const kind = string('{FF9A3F03-56EF-4613-BDD5-5A41C1D07246}');
  return {
    Version: joined(string('Microsoft.Container.DataSpaces'), new Uint8Array(VERSIONS)),
    DataSpaceMap: joined(number32(8), number32(1), number32(reference.length + 4), reference),
    DataSpaceInfo: { StrongEncryptionDataSpace: joined(number32(8), number32(1), string('StrongEncryptionTransform')) },
    TransformInfo: { StrongEncryptionTransform: { '\u0006Primary': joined(number32(kind.length + 8), number32(1), kind, string('Microsoft.Container.EncryptionTransform'), new Uint8Array(VERSIONS), number32(0), number32(0), number32(0), number32(4)) } },
  };
}
// Holds what a password was worked into, so that only the first save takes a moment.
export class Lock {
  static async make(password) {
    const lock = new Lock();
    const hash = HASHES.SHA512;
    const salt = chance(16);
    const strong = strengthened(hash, salt, password, TURNS);
    const key = chance(32);
    const check = chance(16);
    const write = async (use, bytes) => bytesToBase64(await encrypt(await importKey(hash.of(joined(strong, new Uint8Array(use))).slice(0, 32)), salt, bytes));
    lock.key = await importKey(key);
    lock.holder = `<p:encryptedKey spinCount="${TURNS}" saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="${bytesToBase64(salt)}" encryptedVerifierHashInput="${await write(FOR.check, check)}" encryptedVerifierHashValue="${await write(FOR.checked, hash.of(check))}" encryptedKeyValue="${await write(FOR.key, key)}"/>`;
    return lock;
  }
  async close(bytes) {
    const hash = HASHES.SHA512;
    const salt = chance(16);
    const start = use => hash.of(joined(salt, use)).slice(0, 16);
    const count = Math.ceil(bytes.length / PIECE);
    const secret = new Uint8Array(8 + Math.ceil(bytes.length / 16) * 16);
    new DataView(secret.buffer).setUint32(0, bytes.length, true);
    for (let from = 0; from < count; from += 256) await Promise.all(Array.from({ length: Math.min(256, count - from) }, async (_, index) => {
      const piece = from + index;
      const plain = bytes.subarray(piece * PIECE, (piece + 1) * PIECE);
      const whole = plain.length % 16 ? joined(plain, new Uint8Array(16 - plain.length % 16)) : plain;
      secret.set(await encrypt(this.key, start(number32(piece)), whole), 8 + piece * PIECE);
    }));
    // A seal over the whole, so that a file that was tampered with is noticed.
    const sealKey = chance(64);
    const seal = new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', sealKey, { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']), secret));
    const [first, second] = [bytesToBase64(await encrypt(this.key, start(new Uint8Array(FOR.sealKey)), sealKey)), bytesToBase64(await encrypt(this.key, start(new Uint8Array(FOR.seal)), seal))];
    const info = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<encryption xmlns="http://schemas.microsoft.com/office/2006/encryption" xmlns:p="http://schemas.microsoft.com/office/2006/keyEncryptor/password" xmlns:c="http://schemas.microsoft.com/office/2006/keyEncryptor/certificate"><keyData saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="${bytesToBase64(salt)}"/><dataIntegrity encryptedHmacKey="${first}" encryptedHmacValue="${second}"/><keyEncryptors><keyEncryptor uri="http://schemas.microsoft.com/office/2006/keyEncryptor/password">${this.holder}</keyEncryptor></keyEncryptors></encryption>`;
    return writeCompoundFile({ '\u0006DataSpaces': dataSpaces(), EncryptionInfo: joined(new Uint8Array([4, 0, 4, 0, 0x40, 0, 0, 0]), new TextEncoder().encode(info)), EncryptedPackage: secret });
  }
}
