// 🖼️ PRINT LOGO (v1.491.0) — every exported page prints the Polymath logo in
// the bottom-left footer, with Chrome's "Background graphics" UNTICKED and with
// no network at all.
//
// Owner report (2026-12-09): a worksheet exported from the PSLE section printed
// an empty outlined square where the footer logo belongs, beside the
// "© Polymath Learning Centre LLP…" line, on every page. Cause: the footer logo
// was a Dropbox link, and the footers are only created when the pages are
// rebuilt — AFTER autoscaleAndPrint has finished waiting for the worksheet's
// pictures — so nothing waited for it. Chrome snapshotted the print preview with
// the logo still downloading (or blocked: Dropbox is slow on some networks and
// can be retired), which prints as an empty box. Now the logo is a small PNG
// data URI baked into app.js (PRINT_LOGO_SRC), used by the footer and both
// worksheet headers, and _printAndRestore waits for every picture in the output
// (_printWhenImagesReady) before it opens the print dialog.
//
// This check prints for real. It lifts the shipped PRINT_LOGO_* constants,
// _printLogoImg, _createPrintPageFooter and _printWhenImagesReady out of app.js,
// builds three sheets the way doScaleAndPrint does (page → content → footer, a
// worksheet header on the first), BLOCKS EVERY NETWORK REQUEST, waits with the
// shipped readiness gate, and has Chromium print to PDF with
// printBackground:false (= "Background graphics" unticked). It then reads each
// PDF page's drawing operations with pdfjs and asserts that a picture is
// painted on every page that carries the footer text, in the bottom-left area.
//
// A negative control prints the same sheets with the OLD footer (the Dropbox
// link, which the blocked network can never deliver) and asserts that it does
// NOT paint a logo — proving the detector can tell the two apart.
//
// Run: PW=/path/to/playwright/index.mjs PDFJS=/path/to/pdfjs-dist node tools/print-footer-logo-browser.mjs
// (PDFJS: a pdfjs-dist 3.x package folder; default node_modules/pdfjs-dist.)
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import assert from 'assert/strict';
import { createRequire } from 'module';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const require = createRequire(import.meta.url);

const modulePath = process.env.PLAYWRIGHT_MODULE || process.env.PW;
const { chromium } = modulePath ? await import(pathToFileURL(modulePath).href) : await import('playwright');

const pdfjsDir = process.env.PDFJS || path.join(root, 'node_modules/pdfjs-dist');
const pdfjs = require(path.join(pdfjsDir, 'legacy/build/pdf.js'));

const INDEX = read('index.html');
const APP = read('app.js');

function topFn(source, name) {
  const at = source.indexOf(`\nfunction ${name}(`);
  assert.ok(at >= 0, `Missing shipped function ${name}`);
  let end = source.indexOf('\n}', at);
  while (end > 0) {
    const candidate = source.slice(at, end + 2);
    try { new vm.Script(candidate); return candidate.trim(); } catch { end = source.indexOf('\n}', end + 2); }
  }
  throw new Error(`Unterminated function ${name}`);
}
function topConst(source, name) {
  const m = new RegExp(`\\nconst ${name} = [^\\n]*;`).exec(source);
  assert.ok(m, `Missing shipped const ${name}`);
  return m[0].trim();
}

let failures = 0;
async function check(name, fn) {
  try { await fn(); console.log(`ok - ${name}`); }
  catch (e) { failures++; console.log(`not ok - ${name}`); console.log('  ' + String(e && e.stack || e).split('\n').join('\n  ')); }
}

// ── Static checks on the shipped source ─────────────────────────────────────
const footerFn = topFn(APP, '_createPrintPageFooter');
const logoConst = topConst(APP, 'PRINT_LOGO_SRC');

await check('the footer logo never depends on a remote host', () => {
  assert.ok(!/dropbox/i.test(footerFn), '_createPrintPageFooter must not load the logo from Dropbox');
  assert.ok(!/https?:\/\//.test(footerFn.replace(/\/\/[^\n]*/g, '')), '_createPrintPageFooter must not fetch anything over the network');
  assert.match(footerFn, /_printLogoImg\(/, 'the footer uses the shared print logo');
});

await check('PRINT_LOGO_SRC is a real, small PNG data URI', () => {
  const m = /'data:image\/png;base64,([A-Za-z0-9+/=]+)'/.exec(logoConst);
  assert.ok(m, 'PRINT_LOGO_SRC is a base64 PNG data URI');
  const bytes = Buffer.from(m[1], 'base64');
  assert.equal(bytes.slice(1, 4).toString('latin1'), 'PNG', 'decodes to a PNG file');
  assert.ok(bytes.length > 1500, 'not a placeholder pixel');
  assert.ok(bytes.length < 20000, `small enough to repeat on every page (${bytes.length} bytes)`);
  const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20);
  const W = Number(/const PRINT_LOGO_W = (\d+);/.exec(APP)[1]);
  const H = Number(/const PRINT_LOGO_H = (\d+);/.exec(APP)[1]);
  assert.equal(w, W, 'PRINT_LOGO_W matches the PNG');
  assert.equal(h, H, 'PRINT_LOGO_H matches the PNG');
});

await check('both printed worksheet headers use the shared print logo', () => {
  const headerImgs = [...APP.matchAll(/<img class="print-worksheet-header-logo"[^>]*>/g)];
  assert.equal(headerImgs.length, 0, 'no hand-written header <img> (with a remote src) is left in app.js');
  const uses = (APP.match(/\$\{_printLogoImg\('print-worksheet-header-logo'\)\}/g) || []).length;
  assert.ok(uses >= 2, `worksheet header builders use _printLogoImg (found ${uses})`);
});

await check('the print dialog waits for the pages\' pictures', () => {
  const restore = topFn(APP, '_printAndRestore');
  assert.match(restore, /_printWhenImagesReady\(output,/, '_printAndRestore waits for pictures first');
  assert.ok(restore.indexOf('_printWhenImagesReady') < restore.indexOf('window.print()'), 'the wait comes before window.print()');
});

await check('the logo prints as an <img>, never a CSS background', () => {
  // Chrome drops background-image when "Background graphics" is unticked; the
  // logo must never be moved into one.
  const css = [...INDEX.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');
  const footerRules = [...css.matchAll(/\.print-page-footer[^{]*\{[^}]*\}/g)].map((m) => m[0]).join('\n');
  assert.ok(!/background(-image)?\s*:\s*url\(/i.test(footerRules), 'no footer rule draws the logo as a background image');
});

// ── Real print to PDF ───────────────────────────────────────────────────────
const kitJs = [
  topConst(APP, 'PRINT_LOGO_SRC'),
  topConst(APP, 'PRINT_LOGO_W'),
  topConst(APP, 'PRINT_LOGO_H'),
  topFn(APP, '_printLogoImg'),
  footerFn,
  topFn(APP, '_printWhenImagesReady'),
].join('\n');

// The OLD footer, verbatim in shape: a remote logo created at page-build time.
const OLD_FOOTER_JS = `function _createPrintPageFooter() {
  const footer = document.createElement('div');
  footer.className = 'print-page-footer';
  footer.innerHTML = '<img src="https://dl.dropboxusercontent.com/scl/fi/h40yjlyg8ldefwfaa3dib/polymath-logo-sticker.png?rlkey=o1ra4taqy79gt9t8u096v82zj" alt="Polymath"><span class="print-footer-text">\\u00A9 Polymath Learning Centre LLP. No parts of the intellectual property of Polymath Learning Centre can be reproduced in any form without permission from Polymath Learning Centre LLP.</span>';
  return footer;
}`;

const styles = [...INDEX.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)].map((m) => m[0]).join('\n');

function pageHtml(kit, { oldHeader } = {}) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${styles}
<style>body{margin:0;background:#fff;}</style></head>
<body class="printing"><div id="printOutput"></div>
<script>${kit}
(function build() {
  const output = document.getElementById('printOutput');
  for (let i = 0; i < 3; i++) {
    const page = document.createElement('div');
    page.className = 'print-question-page';
    const content = document.createElement('div');
    content.className = 'print-page-content';
    let html = '';
    if (i === 0) {
      html += ${oldHeader ? `'<div class="print-worksheet-header"><img class="print-worksheet-header-logo" src="https://dl.dropboxusercontent.com/x.png" alt="Polymath">'` : `'<div class="print-worksheet-header">' + _printLogoImg('print-worksheet-header-logo')`} +
        '<div class="print-worksheet-header-text"><h1>LOGO CHECK</h1><p>Polymath Learning Centre</p></div></div>';
    }
    html += '<div class="print-question-chunk"><h3>Question ' + (i + 1) + '</h3><p>Which force acts on the toy?</p></div>';
    content.innerHTML = html;
    page.appendChild(content);
    page.appendChild(_createPrintPageFooter());
    output.appendChild(page);
  }
  window.__ready = new Promise((res) => {
    if (typeof _printWhenImagesReady === 'function') _printWhenImagesReady(output, 3000, res);
    else setTimeout(res, 300);
  });
})();
</script></body></html>`;
}

async function printPdf(browser, html) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  // No network at all, and the kind of "no network" from the report: a request
  // that HANGS (slow or filtered host) rather than failing fast, so the old
  // remote logo is still "loading" when the page is printed. The new logo must
  // not need the network at all.
  await page.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith('data:') || u === 'about:blank') return route.continue();
    // Never answered: stays in flight until the context closes.
  });
  await page.setContent(html, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => window.__ready);
  const pdf = await page.pdf({ format: 'A4', printBackground: false, preferCSSPageSize: true });
  await ctx.close().catch(() => {});
  return pdf;
}

async function analyse(pdfBytes) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdfBytes), disableFontFace: true, verbosity: 0 }).promise;
  const out = [];
  const IMG_OPS = new Set([pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageMaskXObject]);
  for (let n = 1; n <= doc.numPages; n++) {
    const p = await doc.getPage(n);
    const [w, h] = [p.view[2], p.view[3]];
    // Chrome splits glyph runs; compare with every space removed.
    const text = (await p.getTextContent()).items.map((it) => it.str).join('').replace(/\s+/g, '');
    const ops = await p.getOperatorList();
    // Track the current transform so we know WHERE each picture lands.
    const stack = [];
    let ctm = [1, 0, 0, 1, 0, 0];
    const mul = (a, b) => [
      a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
      a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
      a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
    ];
    const images = [];
    ops.fnArray.forEach((fn, i) => {
      if (fn === pdfjs.OPS.save) stack.push(ctm);
      else if (fn === pdfjs.OPS.restore) ctm = stack.pop() || ctm;
      else if (fn === pdfjs.OPS.transform) ctm = mul(ctm, ops.argsArray[i]);
      else if (IMG_OPS.has(fn)) {
        // An image is drawn into the unit square under the CTM.
        const xs = [ctm[4], ctm[4] + ctm[0], ctm[4] + ctm[2], ctm[4] + ctm[0] + ctm[2]];
        const ys = [ctm[5], ctm[5] + ctm[1], ctm[5] + ctm[3], ctm[5] + ctm[1] + ctm[3]];
        images.push({ x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) });
      }
    });
    out.push({ n, w, h, text, images });
  }
  return out;
}

const browser = await chromium.launch();
try {
  const freshPdf = await printPdf(browser, pageHtml(kitJs));
  if (process.env.SAVE_PDF) fs.writeFileSync(process.env.SAVE_PDF, freshPdf);
  const fresh = await analyse(freshPdf);
  const footerPages = fresh.filter((p) => /PolymathLearningCentreLLP/.test(p.text));

  await check('every sheet carries the footer text', () => {
    assert.ok(footerPages.length >= 3, `footer text on ${footerPages.length} of ${fresh.length} pages`);
  });

  await check('every footer page prints the logo with Background graphics OFF and no network', () => {
    assert.ok(footerPages.length >= 3, 'needs the footer pages found above');
    footerPages.forEach((p) => {
      // PDF y runs upward: the footer logo sits in the bottom-left quarter.
      const bottomLeft = p.images.filter((im) => im.x1 < p.w * 0.5 && im.y0 < p.h * 0.5);
      assert.ok(bottomLeft.length >= 1,
        `page ${p.n}: expected a picture in the bottom-left footer area, found ${p.images.length} picture(s) at ` +
        JSON.stringify(p.images.map((im) => [Math.round(im.x0), Math.round(im.y0)])));
      const im = bottomLeft[0];
      const side = Math.max(im.x1 - im.x0, im.y1 - im.y0);
      assert.ok(side > 10 && side < 60, `page ${p.n}: footer logo is footer-sized (${side.toFixed(1)}pt)`);
    });
  });

  await check('the first sheet also prints the header logo', () => {
    const first = footerPages[0];
    const top = first.images.filter((im) => im.y1 > first.h * 0.5);
    assert.ok(top.length >= 1, 'a picture is painted in the top half of page 1 (worksheet header logo)');
  });

  const old = await analyse(await printPdf(browser, pageHtml(kitJs.replace(footerFn, OLD_FOOTER_JS), { oldHeader: true })));
  await check('negative control: the OLD remote footer logo prints nothing when it cannot load in time', () => {
    const pagesWithFooter = old.filter((p) => /PolymathLearningCentreLLP/.test(p.text));
    assert.ok(pagesWithFooter.length >= 3, 'old footer text still present');
    pagesWithFooter.forEach((p) => {
      assert.equal(p.images.length, 0, `page ${p.n}: the old footer should paint no logo here (detector sanity)`);
    });
  });
} finally {
  await browser.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall print logo checks passed');
process.exit(failures ? 1 : 0);
