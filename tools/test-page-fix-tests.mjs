// 📐 /test page straightening (test/page-fix.js): slanted, tilted and perspective photos
// of a worksheet come out flat and level. Zhi Kai, 16 Dec 2026: "implement and test it with
// slanted photos". The photos are drawn here: a white sheet with lines of print and a
// diagram box, on a dark wooden table, held at an angle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const F = require('../test/page-fix.js');

const PW = 600, PH = 840;
// The sheet: margins, 14 lines of print (dashes like words), a framed "diagram" lower down.
function sheetInk(u, v) {
  if (u < 0 || v < 0 || u >= PW || v >= PH) return null;
  const inBox = u > 160 && u < 440 && v > 560 && v < 760;
  if (inBox && (u < 164 || u > 436 || v < 564 || v > 756 || Math.abs((u - 160) * 0.7 - (v - 560)) < 2)) return 20;
  if (u > 50 && u < 550 && v > 60 && v < 520) {
    const row = (v - 60) % 32;
    if (row < 9 && ((u + Math.floor((v - 60) / 32) * 37) % 70) < 52) return 25;
  }
  return 248;
}
// A photo W×H: the sheet's corners land on `quad` (tl, tr, br, bl); the rest is table.
function photo(W, H, quad, { table = [96, 66, 44] } = {}) {
  const m = F.homography(quad, [[0, 0], [PW, 0], [PW, PH], [0, PH]]);
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const z = m[6] * x + m[7] * y + m[8];
    const u = (m[0] * x + m[1] * y + m[2]) / z, v = (m[3] * x + m[4] * y + m[5]) / z;
    const ink = sheetInk(u, v), i = (y * W + x) * 4;
    const grain = ((x * 7 + y * 13) % 11) - 5;
    if (ink === null) { data[i] = table[0] + grain; data[i + 1] = table[1] + grain; data[i + 2] = table[2] + grain; }
    else { const shade = ink - (y / H) * 18; data[i] = data[i + 1] = data[i + 2] = shade; }
    data[i + 3] = 255;
  }
  return { width: W, height: H, data };
}
const rot = (pts, deg, cx, cy) => { const a = deg * Math.PI / 180; return pts.map(([x, y]) => [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)]); };
const grey = (img, x, y) => { const i = (Math.round(y) * img.width + Math.round(x)) * 4; return (img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3; };
// How level the print is: the residual tilt the fixer itself would still find.
const residual = img => Math.abs(F.inkTilt(img));
// No table left at the edges of the result.
function tableLeft(img) {
  let dark = 0, n = 0;
  for (let k = 0; k < 200; k++) {
    const t = k / 199;
    for (const [x, y] of [[t * (img.width - 1), 3], [t * (img.width - 1), img.height - 4], [3, t * (img.height - 1)], [img.width - 4, t * (img.height - 1)]]) {
      const i = (Math.round(y) * img.width + Math.round(x)) * 4;
      const r = img.data[i], b = img.data[i + 2];
      n++; if (r - b > 25 && r < 160) dark++;   // brown, not grey print
    }
  }
  return dark / n;
}

test('a flat scan that is already straight is left as it is', () => {
  const img = photo(PW, PH, [[0, 0], [PW, 0], [PW, PH], [0, PH]]);
  const r = F.fixPage(img);
  assert.equal(r.flattened, false);
  assert.equal(r.turned, 0);
  assert.equal(r.img, img, 'the same picture, not a copy made worse');
});

test('a scan tilted by 6° is turned level', () => {
  const W = 700, H = 950;
  const quad = rot([[50, 55], [650, 55], [650, 895], [50, 895]], 6, W / 2, H / 2);
  const img = photo(W, H, quad, { table: [250, 250, 250] });   // a white scanner lid: no table to see
  assert.ok(residual(img) > 4, 'the print really slopes before');
  const r = F.fixPage(img);
  assert.ok(residual(r.img) <= 0.5, 'level after: ' + F.inkTilt(r.img));
});

test('a phone photo held at an angle: the table is cut away and the sheet flattened and levelled', () => {
  const W = 900, H = 1200;
  // Perspective: the top edge further away (narrower), the sheet turned 9°.
  const quad = rot([[230, 170], [700, 200], [810, 1080], [120, 1050]], 9, W / 2, H / 2);
  const img = photo(W, H, quad);
  assert.ok(tableLeft(img) > 0.5, 'the photo shows plenty of table');
  const r = F.fixPage(img, { maxSide: 1700 });
  assert.equal(r.flattened, true);
  assert.ok(r.sheet.coverage > 0.3 && r.sheet.coverage < 0.8);
  assert.ok(tableLeft(r.img) < 0.05, 'no table at the edges: ' + tableLeft(r.img));
  assert.ok(residual(r.img) <= 0.5, 'level: ' + F.inkTilt(r.img));
  // The page's shape comes back near A4 (600 × 840 ≈ 1 : 1.4).
  const ratio = r.img.height / r.img.width;
  assert.ok(ratio > 1.25 && ratio < 1.6, 'shape ' + r.img.width + '×' + r.img.height);
  // The diagram's frame lies flat: its top edge is at the same height left and right.
  const yAt = xFrac => { const x = xFrac * r.img.width; for (let y = Math.round(r.img.height * 0.55); y < r.img.height * 0.95; y++) if (grey(r.img, x, y) < 120) return y / r.img.height; return -1; };
  const left = yAt(0.32), right = yAt(0.68);
  assert.ok(left > 0 && right > 0 && Math.abs(left - right) < 0.012, 'the diagram frame is level: ' + left + ' / ' + right);
});

test('tilted the other way, and a strong slant of 11°', () => {
  for (const deg of [-7, 11]) {
    const W = 900, H = 1200;
    const quad = rot([[180, 160], [720, 160], [720, 1040], [180, 1040]], deg, W / 2, H / 2);
    const r = F.fixPage(photo(W, H, quad));
    assert.equal(r.flattened, true, deg + '°');
    assert.ok(residual(r.img) <= 0.5, deg + '°: ' + F.inkTilt(r.img));
    assert.ok(tableLeft(r.img) < 0.05, deg + '°: table ' + tableLeft(r.img));
  }
});

test('a picture with no sheet and no print is not touched', () => {
  const W = 300, H = 200, data = new Uint8ClampedArray(W * H * 4);
  let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < data.length; i += 4) { const n = rnd() * 40; data[i] = 110 + n; data[i + 1] = 80 + n; data[i + 2] = 55 + n; data[i + 3] = 255; }
  const img = { width: W, height: H, data };
  const r = F.fixPage(img);
  assert.equal(r.flattened, false);
  assert.equal(r.turned, 0);
});

test('the corner map takes the rectangle exactly onto the sheet', () => {
  const quad = [[10, 20], [300, 40], [320, 400], [5, 380]];
  const m = F.homography([[0, 0], [100, 0], [100, 200], [0, 200]], quad);
  const at = (u, v) => { const z = m[6] * u + m[7] * v + m[8]; return [(m[0] * u + m[1] * v + m[2]) / z, (m[3] * u + m[4] * v + m[5]) / z]; };
  [[0, 0], [100, 0], [100, 200], [0, 200]].forEach(([u, v], i) => { const [x, y] = at(u, v); assert.ok(Math.abs(x - quad[i][0]) < 1e-6 && Math.abs(y - quad[i][1]) < 1e-6); });
});
