// Polymath Slides: copying and pasting shapes, pictures and tables.

import { packShapes, unpackShapes, createTextBox, createGraphicFrame } from './commands.mjs';
import { allShapes, isEmptyPlaceholder } from './deck.mjs';
import { createTable, syncTableFrame, tableOf, TableGrid } from './table.mjs';
import { insertParagraphs, insertText, bodyText, startOfBody, setBodyText } from './text.mjs';
import { paragraphsFromHtml, TEXT_MIME } from './text-editor.mjs';
import { fragment } from './xml.mjs';

export const SHAPES_MIME = 'application/x-polymath-slides-shapes';
const TABLE_URI = 'http://schemas.openxmlformats.org/drawingml/2006/table';

export function copyShapes(editor, data) {
  const packed = packShapes(editor.deck, editor.part, editor.selection);
  data.setData(SHAPES_MIME, JSON.stringify(packed));
  const words = editor.selection.flatMap(shape => [...allShapes({ children: [shape] })]).map(shape => (shape.child('p:txBody') ? bodyText(shape.child('p:txBody')) : tableOf(shape) ? new TableGrid(tableOf(shape)).rows.map(row => row.all('a:tc').map(cell => bodyText(cell.child('a:txBody'))).join('\t')).join('\n') : '')).filter(Boolean).join('\n');
  data.setData('text/plain', words || ' ');
  editor.pasteCount = 0;
}

// Pastes whatever is on the clipboard onto the slide. Returns true if it knew what to do.
export async function pasteOnto(editor, data, { addPicture }) {
  const { deck, part } = editor;
  const own = data.getData(SHAPES_MIME);
  if (own) {
    const packed = JSON.parse(own);
    editor.pasteCount = (editor.pasteCount || 0) + 1;
    const same = packed.positions.some(position => position && [...editor.view.frames.keys()].some(shape => { const frame = editor.view.frameOf(shape); return Math.abs(frame.x * 9525 - position.x) < 2 && Math.abs(frame.y * 9525 - position.y) < 2; }));
    const shift = same ? 228600 * editor.pasteCount : 0;
    const made = editor.change('Paste', () => unpackShapes(deck, part, packed, { dx: shift, dy: shift }));
    editor.select(made);
    return true;
  }
  const files = [...(data.files || [])];
  const pictures = files.filter(file => file.type.startsWith('image/'));
  const html = data.getData('text/html');
  if (pictures.length && !/<table/i.test(html || '')) { for (const file of pictures) await addPicture(file); return true; }
  if (html && /<table/i.test(html)) { const made = pasteTable(editor, html); if (made) return true; }
  const plain = data.getData('text/plain');
  if (/^\s*<svg[\s>]/i.test(plain) && /<\/svg>\s*$/i.test(plain)) { await addPicture(new File([plain], 'Picture.svg', { type: 'image/svg+xml' })); return true; }
  if (/\t/.test(plain) && /\n/.test(plain.trim())) { makeTable(editor, plain.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(line => line.split('\t'))); return true; }
  const saved = data.getData(TEXT_MIME);
  const paragraphs = saved ? JSON.parse(saved).map(source => fragment(source)) : html ? paragraphsFromHtml(html, part) : null;
  if (!plain.trim() && !(paragraphs && paragraphs.length)) return false;
  const { width, height } = deck.slideSize;
  const [shape] = [editor.single].filter(item => item && item.child('p:txBody') && isEmptyPlaceholder(item));
  const long = plain.length > 60;
  const target = editor.change('Paste', () => {
    const box = shape || createTextBox(deck, part, { x: width * 0.2, y: height * 0.38, width: long ? width * 0.6 : width * 0.4, height: 369332 }, { wrap: true });
    const body = box.child('p:txBody');
    if (paragraphs && paragraphs.length) insertParagraphs(body, startOfBody(), paragraphs, { keepParagraphs: paragraphs.length > 1 }); else insertText(body, startOfBody(), plain.replace(/\r/g, '').replace(/\n$/, ''));
    return box;
  });
  editor.select([target]);
  editor.editShapes('Paste', () => {}, { merge: null });
  return true;
}
function pasteTable(editor, html) {
  const table = new DOMParser().parseFromString(html, 'text/html').querySelector('table');
  if (!table) return null;
  const rows = [...table.querySelectorAll('tr')].map(row => [...row.children].filter(cell => /^T[DH]$/.test(cell.tagName)).flatMap(cell => [cell.innerText !== undefined ? cell.textContent.replace(/\s+/g, ' ').trim() : '', ...Array.from({ length: Math.max(0, (cell.colSpan || 1) - 1) }, () => '')])).filter(row => row.length);
  if (!rows.length || (rows.length === 1 && rows[0].length === 1)) return null;
  return makeTable(editor, rows);
}
export function makeTable(editor, rows, { shape = null, headed = true } = {}) {
  const { deck, part } = editor;
  const columns = Math.min(75, Math.max(...rows.map(row => row.length)));
  const count = Math.min(75, rows.length);
  const { width, height } = deck.slideSize;
  const area = shape || { x: width * 0.08, y: height * 0.28, width: width * 0.84 };
  const made = editor.change('Insert table', () => {
    const table = createTable(count, columns, Math.round(area.width));
    if (!headed) table.child('a:tblPr').set('firstRow', null);
    table.all('a:tr').forEach((row, r) => row.all('a:tc').forEach((cell, c) => { const text = rows[r] && rows[r][c]; if (text) setBodyText(cell.child('a:txBody'), String(text)); }));
    const frame = createGraphicFrame(deck, part, { x: area.x, y: area.y, width: area.width, height: count * 370840 }, 'Table', TABLE_URI, table);
    syncTableFrame(frame);
    return frame;
  });
  editor.select([made]);
  editor.editShapes('Insert table', () => {}, { merge: null });
  return made;
}
