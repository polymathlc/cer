// Polymath Slides: pictures, PDF and paper.

import { SlideRenderer, SLIDE_CSS, finishLayout } from './render.mjs';
import { MediaStore, bytesToBase64, base64ToBytes } from './media.mjs';
import { zipStored } from './zip.mjs';
import { readLink, shapeLinkNode, runLinkNode } from './links.mjs';
import { paragraphsOf, runsOf } from './text.mjs';
import { boundsOfFrame } from './gestures.mjs';
import { pause } from './ui.mjs';

// The app's own fonts, written into a picture that has to stand alone.
let fontRules = null;
async function embeddedFonts(used) {
  if (!fontRules) {
    const link = [...document.querySelectorAll('link[rel=stylesheet]')].find(node => /fonts\/fonts\.css/.test(node.href));
    if (!link) return '';
    const source = await (await fetch(link.href)).text();
    fontRules = await Promise.all((source.match(/@font-face\s*{[^}]+}/g) || []).map(async rule => {
      const family = (/font-family:\s*["']?([^;"']+)/.exec(rule) || [])[1];
      const address = (/url\(["']?([^)"']+)/.exec(rule) || [])[1];
      return { family, rule, address: new URL(address, link.href).href, data: null };
    }));
  }
  const wanted = fontRules.filter(item => used.includes(item.family));
  await Promise.all(wanted.map(async item => { if (!item.data) item.data = `data:font/woff2;base64,${bytesToBase64(new Uint8Array(await (await fetch(item.address)).arrayBuffer()))}`; }));
  return wanted.map(item => item.rule.replace(/url\(["']?[^)"']+["']?\)/, `url("${item.data}")`)).join('\n');
}

export class Exporter {
  constructor(deck) {
    this.deck = deck;
    this.media = new MediaStore();
    this.media.inline = true;
    this.renderer = new SlideRenderer(deck, this.media);
    this.bench = document.createElement('div');
    this.bench.style.cssText = 'position:fixed;left:-30000px;top:0;visibility:visible;pointer-events:none';
    document.body.append(this.bench);
  }
  dispose() { this.bench.remove(); this.media.release(); }

  // Draws one slide on a canvas `width` pixels wide.
  async canvas(part, width = 1920) {
    const view = this.renderer.render(part, 'print');
    this.bench.replaceChildren(view.element);
    finishLayout(view.element);
    await this.media.settled();
    await Promise.all([...view.element.querySelectorAll('img')].map(image => image.decode().catch(() => {})));
    const markup = new XMLSerializer().serializeToString(view.element);
    const fonts = await embeddedFonts(markup);
    const height = Math.round(width * view.height / view.width);
    const scale = width / view.width;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${view.width} ${view.height}"><foreignObject x="0" y="0" width="${view.width}" height="${view.height}"><div xmlns="http://www.w3.org/1999/xhtml"><style>${(SLIDE_CSS + fonts).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>${markup}</div></foreignObject></svg>`;
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    // Safari paints embedded pictures and fonts only the second time round.
    if (/^((?!chrome|android).)*safari/i.test(navigator.userAgent)) { await new Promise(resolve => { setTimeout(resolve, 120); }); context.drawImage(image, 0, 0, width, height); }
    return { canvas, view, scale };
  }
  async picture(part, { width = 1920, type = 'image/png', quality = 0.92 } = {}) {
    const { canvas } = await this.canvas(part, width);
    const blob = await new Promise(resolve => { canvas.toBlob(resolve, type, quality); });
    return new Uint8Array(await blob.arrayBuffer());
  }
  async pictures(parts, options, onProgress = () => {}) {
    const extension = options.type === 'image/jpeg' ? 'jpg' : 'png';
    const files = [];
    for (const [index, part] of parts.entries()) { onProgress(index, parts.length); files.push({ name: `Slide ${String(this.deck.indexOf(part) + 1).padStart(2, '0')}.${extension}`, bytes: await this.picture(part, options) }); await pause(); }
    return files.length === 1 ? { bytes: files[0].bytes, extension, type: options.type } : { bytes: zipStored(files), extension: 'zip', type: 'application/zip' };
  }

  // Each slide is a sharp picture with its words behind it, so the PDF can be
  // searched and copied from, and its links still work.
  async pdf(parts, { width = 2560, title = '' } = {}, onProgress = () => {}) {
    const pdf = new PdfWriter(title);
    for (const [index, part] of parts.entries()) {
      onProgress(index, parts.length);
      const { canvas, view } = await this.canvas(part, width);
      const jpeg = base64ToBytes(canvas.toDataURL('image/jpeg', 0.93).split(',')[1]);
      pdf.addPage({ width: view.width * 0.75, height: view.height * 0.75, jpeg, pixelWidth: canvas.width, pixelHeight: canvas.height, words: wordsOn(view), links: linksOn(view, parts) });
      await pause();
    }
    return pdf.finish();
  }
}

// Every run of text with its place on the slide, in points from the top left.
function wordsOn(view) {
  const origin = view.element.getBoundingClientRect();
  const words = [];
  for (const run of view.element.querySelectorAll('.run')) {
    const walker = document.createTreeWalker(run, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const range = document.createRange();
      let start = 0;
      let line = null;
      const flush = end => { if (line && end > start) { const text = node.data.slice(start, end).replace(/\s+/g, ' '); if (text.trim()) words.push({ text, x: (line.left - origin.left) * 0.75, y: (line.top - origin.top) * 0.75, width: (line.right - line.left) * 0.75, height: (line.bottom - line.top) * 0.75 }); } };
      for (let index = 0; index < node.data.length; index += 1) {
        range.setStart(node, index);
        range.setEnd(node, index + 1);
        const box = range.getClientRects()[0];
        if (!box || !box.width) continue;
        if (line && Math.abs(box.top - line.top) < box.height * 0.5) { line.right = Math.max(line.right, box.right); line.left = Math.min(line.left, box.left); } else { flush(index); start = index; line = { left: box.left, right: box.right, top: box.top, bottom: box.bottom }; }
      }
      flush(node.data.length);
      node = walker.nextNode();
    }
  }
  return words;
}
function linksOn(view, parts) {
  const links = [];
  const add = (link, box) => { if (!link) return; if (link.kind === 'web' && link.address) links.push({ ...box, address: link.address }); else if (link.kind === 'slide' && parts.includes(link.part)) links.push({ ...box, page: parts.indexOf(link.part) }); };
  const points = box => ({ x: box.left * 0.75, y: box.top * 0.75, width: (box.right - box.left) * 0.75, height: (box.bottom - box.top) * 0.75 });
  const origin = view.element.getBoundingClientRect();
  for (const [shape, frame] of view.frames) {
    add(readLink(view.part, shapeLinkNode(shape)), points(boundsOfFrame(frame)));
    const body = shape.child('p:txBody');
    if (!body || !body.descendant('a:hlinkClick')) continue;
    const blocks = frame.element.querySelectorAll('.para');
    paragraphsOf(body).forEach((paragraph, p) => runsOf(paragraph).forEach((run, r) => {
      const node = runLinkNode(run.node);
      const span = node && blocks[p] ? blocks[p].querySelector(`.run[data-r="${r}"]`) : null;
      if (span) for (const box of span.getClientRects()) add(readLink(view.part, node), points({ left: box.left - origin.left, right: box.right - origin.left, top: box.top - origin.top, bottom: box.bottom - origin.top }));
    }));
  }
  return links;
}

const latin = text => { const bytes = new Uint8Array(text.length); for (let index = 0; index < text.length; index += 1) bytes[index] = text.charCodeAt(index) & 255; return bytes; };
const number = value => String(Math.round(value * 1000) / 1000);
class PdfWriter {
  constructor(title) { this.objects = []; this.pages = []; this.title = title; }
  reserve() { this.objects.push(null); return this.objects.length; }
  set(id, head, stream = null) { this.objects[id - 1] = { head, stream }; return id; }
  add(head, stream = null) { return this.set(this.reserve(), head, stream); }
  addPage(page) { this.pages.push(page); }
  finish() {
    const catalog = this.reserve();
    const tree = this.reserve();
    const unicode = this.add('', latin('/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfrange <0000> <FFFF> <0000> endbfrange endcmap CMapName currentdict /CMap defineresource pop end end'));
    const inner = this.add('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Helvetica /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 500 /FontDescriptor ' + `${this.add('<< /Type /FontDescriptor /FontName /Helvetica /Flags 32 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>')} 0 R >>`);
    const font = this.add(`<< /Type /Font /Subtype /Type0 /BaseFont /Helvetica /Encoding /Identity-H /DescendantFonts [${inner} 0 R] /ToUnicode ${unicode} 0 R >>`);
    const ids = this.pages.map(() => this.reserve());
    this.pages.forEach((page, index) => {
      const image = this.add(`<< /Type /XObject /Subtype /Image /Width ${page.pixelWidth} /Height ${page.pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, page.jpeg);
      const hex = text => [...text].map(character => { const code = character.codePointAt(0); return (code > 0xffff ? 0xfffd : code).toString(16).padStart(4, '0'); }).join('');
      const words = page.words.map(word => { const size = Math.max(1, word.height * 0.8); const natural = [...word.text].length * size * 0.5; return `${number(natural ? word.width / natural * 100 : 100)} Tz /F1 ${number(size)} Tf 1 0 0 1 ${number(word.x)} ${number(page.height - word.y - word.height * 0.8)} Tm <${hex(word.text)}> Tj`; }).join('\n');
      const content = this.add('<<', latin(`q ${number(page.width)} 0 0 ${number(page.height)} 0 0 cm /Im0 Do Q\n${words ? `BT 3 Tr\n${words}\nET` : ''}`));
      const marks = page.links.map(link => this.add(`<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${[link.x, page.height - link.y - link.height, link.x + link.width, page.height - link.y].map(number).join(' ')}] ${link.address ? `/A << /S /URI /URI (${link.address.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, encodeURIComponent)}) >>` : `/Dest [${ids[link.page]} 0 R /Fit]`} >>`));
      this.set(ids[index], `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${number(page.width)} ${number(page.height)}] /Resources << /XObject << /Im0 ${image} 0 R >> /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R${marks.length ? ` /Annots [${marks.map(id => `${id} 0 R`).join(' ')}]` : ''} >>`);
    });
    this.set(tree, `<< /Type /Pages /Count ${ids.length} /Kids [${ids.map(id => `${id} 0 R`).join(' ')}] >>`);
    this.set(catalog, `<< /Type /Catalog /Pages ${tree} 0 R >>`);
    const title = `FEFF${[...this.title].map(character => character.charCodeAt(0).toString(16).padStart(4, '0')).join('')}`;
    const info = this.add(`<< /Title <${title}> /Producer (Polymath Slides) >>`);
    const chunks = [latin('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n')];
    let length = chunks[0].length;
    const push = bytes => { chunks.push(bytes); length += bytes.length; };
    const offsets = this.objects.map((object, index) => {
      const offset = length;
      const { head, stream } = object;
      if (stream) { push(latin(`${index + 1} 0 obj\n${head.startsWith('<<') ? head : '<<'} /Length ${stream.length} >>\nstream\n`)); push(stream); push(latin('\nendstream\nendobj\n')); } else push(latin(`${index + 1} 0 obj\n${head}\nendobj\n`));
      return offset;
    });
    const start = length;
    push(latin(`xref\n0 ${this.objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${this.objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${start}\n%%EOF`));
    const file = new Uint8Array(length);
    let at = 0;
    for (const chunk of chunks) { file.set(chunk, at); at += chunk.length; }
    return file;
  }
}

// ---------------------------------------------------------------------------
// Paper
// ---------------------------------------------------------------------------
// what: 'slides' | 'notes' | 'handout2' | 'handout3' | 'handout4' | 'handout6' | 'handout9' | 'outline'
export async function printDeck(deck, media, parts, what, { paper = 'a4', title = '', outline = null } = {}) {
  const renderer = new SlideRenderer(deck, media);
  const { width, height } = deck.slideSize;
  const slideWidth = width / 9525;
  const slideHeight = height / 9525;
  const whole = what === 'slides';
  const root = document.createElement('div');
  root.id = 'print-root';
  const page = paper === 'letter' ? [816, 1056] : [794, 1123];
  const across = what === 'handout2' || what === 'handout3' ? 1 : what === 'handout4' || what === 'handout6' ? 2 : 3;
  const each = Number((/handout(\d)/.exec(what) || [])[1]) || 1;
  const style = document.createElement('style');
  style.textContent = `@media print{body>*:not(#print-root){display:none!important}html,body{background:#fff!important;overflow:visible!important;height:auto!important;margin:0}#print-root{display:block!important}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{size:${whole ? `${slideWidth}px ${slideHeight}px` : `${paper === 'letter' ? 'letter' : 'A4'} portrait`};margin:0}}
  #print-root{display:none;color:#16212f;font:13px/1.5 -apple-system,Arial,sans-serif}.sheet{position:relative;overflow:hidden;break-after:page;box-sizing:border-box}.sheet:last-child{break-after:auto}.print-slide{position:relative;overflow:hidden}.print-slide>.slide{transform-origin:0 0}.is-framed{box-shadow:0 0 0 1px #9aa6b2}
  .print-notes{white-space:pre-wrap;margin-top:28px;font-size:14px}.print-lines i{display:block;border-bottom:1px solid #b8c1cb;height:26px}.print-foot{position:absolute;right:48px;bottom:26px;font-size:11px;color:#637082}`;
  const slide = (part, targetWidth, framed) => {
    const view = renderer.render(part, 'print');
    const scale = targetWidth / slideWidth;
    const holder = document.createElement('div');
    holder.className = `print-slide${framed ? ' is-framed' : ''}`;
    holder.style.cssText = `width:${targetWidth}px;height:${slideHeight * scale}px`;
    view.element.style.transform = `scale(${scale})`;
    holder.append(view.element);
    return holder;
  };
  const sheet = (index, css) => { const node = document.createElement('div'); node.className = 'sheet'; node.style.cssText = css; if (index !== null) { const foot = document.createElement('div'); foot.className = 'print-foot'; foot.textContent = `${title ? `${title}  ` : ''}${index}`; node.append(foot); } root.append(node); return node; };
  const text = (className, words) => { const node = document.createElement('div'); node.className = className; node.textContent = words; return node; };
  if (whole) for (const part of parts) sheet(null, `width:${slideWidth}px;height:${slideHeight}px`).append(slide(part, slideWidth, false));
  else if (what === 'notes') parts.forEach((part, index) => { const node = sheet(index + 1, `width:${page[0]}px;height:${page[1] - 2}px;padding:56px 72px`); node.classList.add('is-notes'); node.append(slide(part, page[0] - 144, true), text('print-notes', deck.notesText(part))); });
  else if (what === 'outline') sheet(null, `width:${page[0]}px;padding:56px 72px`).append(outline);
  else {
    const gap = 26;
    const usable = page[0] - 96;
    const rows = Math.ceil(each / across);
    let slideAcross = what === 'handout3' ? usable * 0.46 : (usable - gap * (across - 1)) / across;
    slideAcross = Math.min(slideAcross, ((page[1] - 130 - gap * (rows - 1)) / rows) * slideWidth / slideHeight);
    for (let start = 0; start < parts.length; start += each) {
      const node = sheet(start / each + 1, `width:${page[0]}px;height:${page[1] - 2}px;padding:52px 48px`);
      const grid = document.createElement('div');
      grid.style.cssText = `display:grid;gap:${gap}px;grid-template-columns:${what === 'handout3' ? `${slideAcross}px 1fr` : `repeat(${across},${slideAcross}px)`};justify-content:${across === 1 && what !== 'handout3' ? 'center' : 'start'}`;
      for (const part of parts.slice(start, start + each)) { grid.append(slide(part, slideAcross, true)); if (what === 'handout3') { const lines = document.createElement('div'); lines.className = 'print-lines'; lines.innerHTML = '<i></i>'.repeat(Math.max(3, Math.floor(slideAcross * slideHeight / slideWidth / 26))); grid.append(lines); } }
      node.append(grid);
    }
  }
  document.head.append(style);
  document.body.append(root);
  root.style.cssText = 'display:block;position:fixed;left:-30000px;top:0';
  finishLayout(root);
  // Long notes run on to another page instead of being cut.
  for (const node of root.querySelectorAll('.is-notes')) if (node.scrollHeight > page[1]) { node.style.height = 'auto'; node.style.overflow = 'visible'; node.querySelector('.print-foot').style.position = 'static'; }
  await media.settled();
  await Promise.all([...root.querySelectorAll('img')].map(image => image.decode().catch(() => {})));
  if (document.fonts) await document.fonts.ready;
  root.style.cssText = '';
  await new Promise(resolve => {
    const done = () => { window.removeEventListener('afterprint', done); setTimeout(() => { root.remove(); style.remove(); resolve(); }, 300); };
    window.addEventListener('afterprint', done);
    window.print();
  });
}
