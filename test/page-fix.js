/*
 * 📐 /test page straightening (v1.10.0)
 *
 * Zhi Kai, 16 Dec 2026: "incorporate automatic cropping and deskew/perspective correction
 * into /test so a casually taken, slanted worksheet photo is properly oriented and the
 * diagram is cropped cleanly."
 *
 * Every photo (and every PDF page) is run through fixPage before it is saved:
 *   1. find the sheet of paper: the largest bright region, its four corners;
 *   2. when the sheet is not already the whole picture, cut it out and flatten it
 *      (a perspective warp of the four corners to a rectangle), so the table, the
 *      fingers and the slant of a phone held at an angle are gone;
 *   3. straighten what is left: the angle at which the lines of print lie flattest
 *      (a projection profile, ±12°), rotated back, with white paper in the corners.
 * Nothing leaves the page and no AI is used. The image is never made worse on purpose:
 * a sheet that cannot be found is only straightened, and a tilt under 0.4° is left alone.
 *
 * Works on ImageData-like objects { width, height, data: RGBA } so node tests can run it
 * (tools/test-page-fix-tests.mjs); in the page, fixCanvas wraps it for a <canvas>.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PolymathPageFix = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DETECT_SIDE = 420;     // the sheet is looked for on a small copy
  const ANGLE_SIDE = 700;      // the slant is measured on a small copy
  const MAX_TILT = 12;         // degrees either way
  const MIN_TILT = 0.4;        // smaller than this is left as it is
  const MIN_SHEET = 0.18;      // the sheet must cover this much of the picture
  const FULL_FRAME = 0.035;    // corners this close to the picture's corners: the sheet is the picture

  function blank(width, height) {
    const data = new Uint8ClampedArray(width * height * 4);
    data.fill(255);
    return { width, height, data };
  }

  // A grey copy whose longer side is at most `side`.
  function greySmall(img, side) {
    const scale = Math.min(1, side / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
    const g = new Uint8Array(w * h);
    const sx = img.width / w, sy = img.height / h, d = img.data;
    for (let y = 0; y < h; y++) {
      const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
      for (let x = 0; x < w; x++) {
        const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
        let sum = 0, n = 0;
        // A few samples per cell are enough and keep it fast on a phone.
        const stepY = Math.max(1, (y1 - y0) >> 1), stepX = Math.max(1, (x1 - x0) >> 1);
        for (let yy = y0; yy < y1; yy += stepY) for (let xx = x0; xx < x1; xx += stepX) {
          const i = (yy * img.width + xx) * 4;
          sum += d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; n++;
        }
        g[y * w + x] = n ? sum / n : 255;
      }
    }
    return { w, h, g, scale };
  }

  function otsu(g) {
    const hist = new Float64Array(256);
    for (let i = 0; i < g.length; i++) hist[g[i]]++;
    const total = g.length;
    let sum = 0;
    for (let t = 0; t < 256; t++) sum += t * hist[t];
    let sumB = 0, wB = 0, best = 0, thr = 127;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; thr = t; }
    }
    return thr;
  }

  // ── 1. The sheet: the largest bright region and its four corners ──
  function findSheet(img) {
    const { w, h, g, scale } = greySmall(img, DETECT_SIDE);
    // The paper is bright; print on it is dark but enclosed, so a little blur joins it up.
    const t = otsu(g);
    const bright = new Uint8Array(w * h);
    for (let i = 0; i < g.length; i++) bright[i] = g[i] > t ? 1 : 0;
    // Close small dark holes (letters) so the sheet is one piece: a 3×3 majority pass.
    const solid = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let n = 0, k = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const yy = y + dy, xx = x + dx;
        if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue;
        n++; k += bright[yy * w + xx];
      }
      solid[y * w + x] = k * 3 >= n ? 1 : 0;
    }
    // The largest 4-connected bright piece.
    const label = new Int32Array(w * h);
    const queue = new Int32Array(w * h);
    let bestLabel = 0, bestSize = 0, next = 0;
    for (let start = 0; start < w * h; start++) {
      if (!solid[start] || label[start]) continue;
      next++;
      let head = 0, tail = 0, size = 0;
      queue[tail++] = start; label[start] = next;
      while (head < tail) {
        const i = queue[head++]; size++;
        const x = i % w, y = (i - x) / w;
        if (x > 0 && solid[i - 1] && !label[i - 1]) { label[i - 1] = next; queue[tail++] = i - 1; }
        if (x < w - 1 && solid[i + 1] && !label[i + 1]) { label[i + 1] = next; queue[tail++] = i + 1; }
        if (y > 0 && solid[i - w] && !label[i - w]) { label[i - w] = next; queue[tail++] = i - w; }
        if (y < h - 1 && solid[i + w] && !label[i + w]) { label[i + w] = next; queue[tail++] = i + w; }
      }
      if (size > bestSize) { bestSize = size; bestLabel = next; }
    }
    if (!bestLabel || bestSize < MIN_SHEET * w * h) return null;
    // A sheet of paper: light, and clearly lighter than what lies around it.
    let inSum = 0, inN = 0, outSum = 0, outN = 0;
    for (let i = 0; i < w * h; i++) { if (label[i] === bestLabel) { inSum += g[i]; inN++; } else { outSum += g[i]; outN++; } }
    const inMean = inSum / Math.max(1, inN), outMean = outN ? outSum / outN : 0;
    if (inMean < 150 || (outN > 0.05 * w * h && inMean - outMean < 40)) return null;
    // Corners: the extreme points of x+y and x−y (a sheet tilted less than 45°).
    let tl = null, tr = null, br = null, bl = null;
    let sMin = Infinity, sMax = -Infinity, dMin = Infinity, dMax = -Infinity;
    for (let i = 0; i < w * h; i++) {
      if (label[i] !== bestLabel) continue;
      const x = i % w, y = (i - x) / w;
      const s = x + y, dd = x - y;
      if (s < sMin) { sMin = s; tl = [x, y]; }
      if (s > sMax) { sMax = s; br = [x + 1, y + 1]; }
      if (dd > dMax) { dMax = dd; tr = [x + 1, y]; }
      if (dd < dMin) { dMin = dd; bl = [x, y + 1]; }
    }
    const quad = [tl, tr, br, bl].map(([x, y]) => [x / scale, y / scale]);
    const area = quadArea(quad);
    if (area < MIN_SHEET * img.width * img.height || !convex(quad)) return null;
    return { quad, coverage: area / (img.width * img.height), fullFrame: isFullFrame(quad, img.width, img.height) };
  }
  function quadArea(q) {
    let a = 0;
    for (let i = 0; i < 4; i++) { const [x1, y1] = q[i], [x2, y2] = q[(i + 1) % 4]; a += x1 * y2 - x2 * y1; }
    return Math.abs(a) / 2;
  }
  function convex(q) {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = q[i], [bx, by] = q[(i + 1) % 4], [cx, cy] = q[(i + 2) % 4];
      const z = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
      if (Math.abs(z) < 1e-6) continue;
      if (!sign) sign = Math.sign(z); else if (Math.sign(z) !== sign) return false;
    }
    return true;
  }
  function isFullFrame(q, W, H) {
    const corners = [[0, 0], [W, 0], [W, H], [0, H]], m = FULL_FRAME * Math.max(W, H);
    return q.every((p, i) => Math.abs(p[0] - corners[i][0]) <= m && Math.abs(p[1] - corners[i][1]) <= m);
  }

  // ── 2. Flatten: the four corners to a rectangle ──
  // The 3×3 map that takes (u, v) in the rectangle to (x, y) in the photo.
  function homography(from, to) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [u, v] = from[i], [x, y] = to[i];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
    }
    const h = solve(A, b);
    return h ? h.concat([1]) : null;
  }
  function solve(A, b) {
    const n = b.length, M = A.map((row, i) => row.concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((row, i) => row[n] / row[i]);
  }
  function sample(img, x, y, out, o) {
    const W = img.width, H = img.height, d = img.data;
    if (x < 0 || y < 0 || x > W - 1 || y > H - 1) { out[o] = out[o + 1] = out[o + 2] = 255; out[o + 3] = 255; return; }
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1);
    const fx = x - x0, fy = y - y0;
    const i00 = (y0 * W + x0) * 4, i10 = (y0 * W + x1) * 4, i01 = (y1 * W + x0) * 4, i11 = (y1 * W + x1) * 4;
    for (let c = 0; c < 3; c++) {
      const top = d[i00 + c] + (d[i10 + c] - d[i00 + c]) * fx, bottom = d[i01 + c] + (d[i11 + c] - d[i01 + c]) * fx;
      out[o + c] = top + (bottom - top) * fy;
    }
    out[o + 3] = 255;
  }
  function flatten(img, quad, maxSide) {
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let W = Math.max(dist(quad[0], quad[1]), dist(quad[3], quad[2]));
    let H = Math.max(dist(quad[0], quad[3]), dist(quad[1], quad[2]));
    const s = Math.min(1, (maxSide || Math.max(img.width, img.height)) / Math.max(W, H));
    W = Math.max(1, Math.round(W * s)); H = Math.max(1, Math.round(H * s));
    const m = homography([[0, 0], [W, 0], [W, H], [0, H]], quad);
    if (!m) return null;
    const out = blank(W, H);
    for (let v = 0; v < H; v++) {
      for (let u = 0; u < W; u++) {
        const z = m[6] * (u + 0.5) + m[7] * (v + 0.5) + m[8];
        sample(img, (m[0] * (u + 0.5) + m[1] * (v + 0.5) + m[2]) / z - 0.5, (m[3] * (u + 0.5) + m[4] * (v + 0.5) + m[5]) / z - 0.5, out.data, (v * W + u) * 4);
      }
    }
    return out;
  }

  // ── 3. Straighten: the angle at which the lines of print lie flattest ──
  function inkTilt(img) {
    const { w, h, g } = greySmall(img, ANGLE_SIDE);
    const t = Math.min(otsu(g), 170);
    const xs = [], ys = [];
    // Ink away from the edges (a shadow at the edge is not print).
    const mx = Math.round(w * 0.03), my = Math.round(h * 0.03);
    for (let y = my; y < h - my; y++) for (let x = mx; x < w - mx; x++) if (g[y * w + x] < t) { xs.push(x - w / 2); ys.push(y - h / 2); }
    if (xs.length < 200 || xs.length > 0.45 * w * h) return 0;
    const step = Math.max(1, Math.floor(xs.length / 60000));
    const bins = new Float64Array(Math.ceil(Math.hypot(w, h)) + 4);
    const score = deg => {
      const a = deg * Math.PI / 180, sn = Math.sin(a), cs = Math.cos(a), off = bins.length / 2;
      bins.fill(0);
      for (let i = 0; i < xs.length; i += step) {
        const k = Math.round(ys[i] * cs - xs[i] * sn + off);
        if (k >= 0 && k < bins.length) bins[k]++;
      }
      let s = 0;
      for (let k = 0; k < bins.length; k++) s += bins[k] * bins[k];
      return s;
    };
    let best = 0, bestScore = score(0);
    for (let d = -MAX_TILT; d <= MAX_TILT; d += 1) { const s = score(d); if (s > bestScore * 1.0001) { bestScore = s; best = d; } }
    const coarse = best;
    for (let d = coarse - 1; d <= coarse + 1.0001; d += 0.1) { const s = score(d); if (s > bestScore) { bestScore = s; best = d; } }
    // Flat profiles (a picture with no lines of print) say nothing: leave it.
    const flat = score(coarse + 6);
    if (bestScore < flat * 1.08) return 0;
    return Math.round(best * 10) / 10;
  }
  // Turn the picture by `deg` (positive: clockwise on screen), white in the corners, same size.
  function rotate(img, deg) {
    const a = deg * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
    const W = img.width, H = img.height, cx = W / 2, cy = H / 2;
    const out = blank(W, H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        sample(img, cs * dx + sn * dy + cx - 0.5, -sn * dx + cs * dy + cy - 0.5, out.data, (y * W + x) * 4);
      }
    }
    return out;
  }

  // The whole fix. Returns the new picture and what was done to it.
  function fixPage(img, { maxSide = 0, flattenSheet = true } = {}) {
    let out = img, sheet = null, flattened = false;
    try { sheet = flattenSheet ? findSheet(img) : null; } catch (e) { sheet = null; }
    if (sheet && !sheet.fullFrame) {
      const flat = flatten(img, sheet.quad, maxSide);
      if (flat) { out = flat; flattened = true; }
    }
    // inkTilt says how far the lines of print slope (y grows to the right when positive):
    // turning the picture back by that much makes them level.
    const tilt = inkTilt(out);
    let turned = 0;
    if (Math.abs(tilt) >= MIN_TILT) { out = rotate(out, -tilt); turned = -tilt; }
    return { img: out, flattened, turned, sheet: sheet ? { quad: sheet.quad, coverage: sheet.coverage, fullFrame: sheet.fullFrame } : null, tilt };
  }

  // In the page: a canvas in, a (new or the same) canvas out.
  function fixCanvas(canvas, opts) {
    if (typeof document === 'undefined') return { canvas, flattened: false, turned: 0 };
    const ctx = canvas.getContext('2d');
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const r = fixPage({ width: data.width, height: data.height, data: data.data }, opts);
    if (r.img === data || (!r.flattened && !r.turned)) return { canvas, flattened: false, turned: 0, tilt: r.tilt };
    const c = document.createElement('canvas');
    c.width = r.img.width; c.height = r.img.height;
    c.getContext('2d').putImageData(new ImageData(r.img.data, r.img.width, r.img.height), 0, 0);
    return { canvas: c, flattened: r.flattened, turned: r.turned, tilt: r.tilt };
  }

  return { fixPage, fixCanvas, findSheet, flatten, inkTilt, rotate, homography, otsu, greySmall, blank };
});
