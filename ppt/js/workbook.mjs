// Polymath Slides: the little Excel workbook behind a chart. PowerPoint opens it
// when someone chooses "Edit Data", so a chart without one cannot be edited there.

import { zipStored, readZipDirectory, expandEntry } from './zip.mjs';
import { parseXml, escapeAttribute, cleanText } from './xml.mjs';

const encoder = new TextEncoder();
const HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export function columnName(index) {
  let name = '';
  for (let number = index + 1; number > 0; number = Math.floor((number - 1) / 26)) name = String.fromCharCode(65 + ((number - 1) % 26)) + name;
  return name;
}
const columnIndex = name => [...name].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;

// rows: arrays of strings, numbers or null
export function buildWorkbook(rows) {
  const cells = rows.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((value, index) => {
    const reference = `${columnName(index)}${rowIndex + 1}`;
    if (value === null || value === undefined || value === '') return '';
    if (typeof value === 'number') return `<c r="${reference}"><v>${value}</v></c>`;
    return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${escapeAttribute(cleanText(String(value)))}</t></is></c>`;
  }).join('')}</row>`).join('');
  const files = {
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml': '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="20" customWidth="1"/></cols><sheetData>${cells}</sheetData></worksheet>`,
  };
  return zipStored(Object.entries(files).map(([name, content]) => ({ name, bytes: encoder.encode(HEADER + content) })));
}

// The first sheet of an .xlsx as rows of values, for dropping a spreadsheet on a chart or slide.
export async function readWorkbook(bytes) {
  const entries = new Map(readZipDirectory(bytes).map(entry => [entry.name, entry]));
  const read = async name => (entries.has(name) ? parseXml(new TextDecoder().decode(await expandEntry(entries.get(name)))).root : null);
  const strings = [];
  const shared = await read('xl/sharedStrings.xml');
  if (shared) for (const item of shared.elements) strings.push([...item.descendants()].filter(node => node.localName === 't').map(node => node.textContent).join(''));
  const name = [...entries.keys()].filter(key => /^xl\/worksheets\/sheet\d*\.xml$/.test(key)).sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
  const sheet = await read(name);
  const rows = [];
  if (!sheet) return rows;
  for (const row of [...sheet.descendants()].filter(node => node.localName === 'row')) {
    const values = [];
    for (const cell of row.elements) {
      const match = /^([A-Z]+)(\d+)$/.exec(cell.get('r', ''));
      const index = match ? columnIndex(match[1]) : values.length;
      const type = cell.get('t', 'n');
      const content = cell.elements.find(node => node.localName === 'v');
      const inline = cell.elements.find(node => node.localName === 'is');
      let value = content ? content.textContent : inline ? inline.textContent : null;
      if (value !== null && type === 's') value = strings[Number(value)];
      else if (value !== null && type === 'n') value = Number(value);
      while (values.length < index) values.push(null);
      values[index] = value;
    }
    const position = Number(row.get('r', rows.length + 1)) - 1;
    while (rows.length < position) rows.push([]);
    rows[position] = values;
  }
  return rows;
}
