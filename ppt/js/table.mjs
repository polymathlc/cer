// Polymath Slides: tables.
//
// Three parts: the built-in table styles (files name them by number, and
// PowerPoint alone knows what the numbers mean), drawing, and editing.

import { element, fragment } from './xml.mjs';
import { ORDER, FILL_GROUP } from './schema.mjs';
import { REL, TYPE } from './opc.mjs';
import { TextStyles } from './styles.mjs';
import { renderTextBody } from './render-text.mjs';
import { fillPreviewCss, cssGradient, patternPreview, DASHES } from './paint.mjs';
import { rgbToCss, rgbToHex } from './color.mjs';
import { toPixels, round } from './units.mjs';
import { DEFAULT_LANGUAGE } from './text.mjs';

// ---------------------------------------------------------------------------
// Built-in styles
// ---------------------------------------------------------------------------
const STYLE_IDS = {
  'Themed Style 1': '2D5ABB26-0587-4C30-8999-92F81FD0307C 3C2FFA5D-87B4-456A-9821-1D502468CF0F 284E427A-3D55-4303-BF80-6455036E1DE7 69C7853C-536D-4A76-A0AE-DD22124D55A5 775DCB02-9BB8-47FD-8907-85C794F793BA 35758FB7-9AC5-4552-8A53-C91805E547FA 08FB837D-C827-4EFA-A057-4D05807E0F7C',
  'Themed Style 2': '5940675A-B579-460E-94D1-54222C63F5DA D113A9D2-9D6B-4929-AA2D-F23B5EE8CBE7 18603FDC-E32A-4AB5-989C-0864C3EAD2B8 306799F8-075E-4A3A-A7F6-7FBC6576F1A4 E269D01E-BC32-4049-B463-5C60D7B0CCD2 327F97BB-C833-4FB7-BDE5-3F7075034690 638B1855-1B75-4FBE-930C-398BA8C253C6',
  'Light Style 1': '9D7B26C5-4107-4FEC-AEDC-1716B250A1EF 3B4B98B0-60AC-42C2-AFA5-B58CD77FA1E5 0E3FDE45-AF77-4B5C-9715-49D594BDF05E C083E6E3-FA7D-4D7B-A595-EF9225AFEA82 D27102A9-8310-4765-A935-A1911B00CA55 5FD0F851-EC5A-4D38-B0AD-8093EC10F338 68D230F3-CF80-4859-8CE7-A43EE81993B5',
  'Light Style 2': '7E9639D4-E3E2-4D34-9284-5A2195B3D0D7 69012ECD-51FC-41F1-AA8D-1B2483CD663E 72833802-FEF1-4C79-8D5D-14CF1EAF98D9 F2DE63D5-997A-4646-A377-4702673A728D 17292A2E-F333-43FB-9621-5CBBE7FDCDCB 5A111915-BE36-4E01-A7E5-04B1672EAD32 912C8C85-51F0-491E-9774-3900AFEF0FD7',
  'Light Style 3': '616DA210-FB5B-4158-B5E0-FEB733F419BA BC89EF96-8CEA-46FF-86C4-4CE0E7609802 5DA37D80-6434-44D0-A028-1B22A696006F 8799B23B-EC83-4686-B30A-512413B5E67A ED083AE6-46FA-4A59-8FB0-9F97EB10719F BDBED569-4797-4DF1-A0F4-6AAB3CD982D8 E8B1032C-EA38-4F05-BA0D-38AFFFC7BED3',
  'Medium Style 1': '793D81CF-94F2-401A-BA57-92F5A7B2D0C5 B301B821-A1FF-4177-AEE7-76D212191A09 9DCAF9ED-07DC-4A11-8D7F-57B35C25682E 1FECB4D8-DB02-4DC6-A0A2-4F2EBAE1DC90 1E171933-4619-4E11-9A3F-F7608DF75F80 FABFCF23-3B69-468F-B69F-88F6DE6A72F2 10A1B5D5-9B99-4C35-A422-299274C87663',
  'Medium Style 2': '073A0DAA-6AF3-43AB-8588-CEC1D06C72B9 5C22544A-7EE6-4342-B048-85BDC9FD1C3A 21E4AEA4-8DFA-4A89-87EB-49C32662AFE0 F5AB1C69-6EDB-4FF4-983F-18BD219EF322 00A15C55-8517-42AA-B614-E9B94910E393 7DF18680-E054-41AD-8BC1-D1AEF772440D 93296810-A885-4BE3-A3E7-6D5BEEA58F35',
  'Medium Style 3': '8EC20E35-A176-4012-BC5E-935CFFF8708E 6E25E649-3F16-4E02-A733-19D2CDBF48F0 85BE263C-DBD7-4A20-BB59-AAB30ACAA65A EB344D84-9AFB-497E-A393-DC336BA19D2E EB9631B5-78F2-41C9-869B-9F39066F8104 74C1A8A3-306A-4EB7-A6B1-4F7E0EB9C5D6 2A488322-F2BA-4B5B-9748-0D474271808F',
  'Medium Style 4': 'D7AC3CCA-C797-4891-BE02-D94E43425B78 69CF1AB2-1976-4502-BF36-3FF5EA218861 8A107856-5554-42FB-B03E-39F5DBC370BA 0505E3EF-67EA-436B-97B2-0124C06EBD24 C4B1156A-380E-4F78-BDF5-A606A8083BF9 22838BEF-8BB2-4498-84A7-C5851F593DF1 16D9F66E-5EB9-4882-86FB-DCBF35E3C3E4',
  'Dark Style 1': 'E8034E78-7F5D-4C2E-B375-FC64B27BC917 125E5076-3810-47DD-B79F-674D7AD40C01 37CE84F3-28C3-443E-9E96-99CF82512B78 D03447BB-5D67-496B-8E87-E561075AD55C E929F9F4-4A8F-4326-A1B4-22849713DDAB 8FD4443E-F989-4FC4-A0C8-D5A2AF1F390B AF606853-7671-496A-8E4F-DF71F8EC918B',
  'Dark Style 2': '5202B0CA-FC54-4496-8BCA-5EF66A818D29 0660B408-B3CF-4A94-85FC-2B1E0A45F4A2 - 91EBBBCC-DAD2-459C-BE2E-F6DE35CF9A28 - 46F890A9-2807-4EBB-B81D-B2AA78EC7F39 -',
};

export const TABLE_STYLES = [];
for (const [family, list] of Object.entries(STYLE_IDS)) {
  list.split(' ').forEach((id, accent) => {
    if (id === '-') return;
    let name = accent ? `${family} - Accent ${accent}` : family;
    if (family === 'Themed Style 1' && !accent) name = 'No Style, No Grid';
    if (family === 'Themed Style 2' && !accent) name = 'No Style, Table Grid';
    if (family === 'Dark Style 2' && accent) name = `Dark Style 2 - Accent ${accent}/Accent ${accent + 1}`;
    TABLE_STYLES.push({ id: `{${id}}`, name, family, accent });
  });
}
export const DEFAULT_TABLE_STYLE = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}';

const colour = (name, change = '') => `<a:schemeClr val="${name}">${change}</a:schemeClr>`;
const solid = (name, change = '') => `<a:fill><a:solidFill>${colour(name, change)}</a:solidFill></a:fill>`;
const edge = (side, name, width = 12700, extra = '', change = '') => `<a:${side}><a:ln w="${width}" cmpd="${extra || 'sng'}"><a:solidFill>${colour(name, change)}</a:solidFill></a:ln></a:${side}>`;
const noEdge = side => `<a:${side}><a:ln><a:noFill/></a:ln></a:${side}>`;
const words = (name, bold = false) => `<a:tcTxStyle${bold ? ' b="on"' : ''}><a:fontRef idx="minor"><a:prstClr val="black"/></a:fontRef>${colour(name)}</a:tcTxStyle>`;
const region = (name, text, borders, fill = '') => `<a:${name}>${text}<a:tcStyle><a:tcBdr>${borders}</a:tcBdr>${fill}</a:tcStyle></a:${name}>`;
const tint = value => `<a:tint val="${value}"/>`;
const shade = value => `<a:shade val="${value}"/>`;
const alpha = value => `<a:alpha val="${value}"/>`;

function styleXml(style) {
  const { family, accent } = style;
  const main = accent ? `accent${accent}` : 'dk1';
  const all = (name, width) => ['left', 'right', 'top', 'bottom', 'insideH', 'insideV'].map(side => edge(side, name, width)).join('');
  const parts = [];
  if (style.name === 'No Style, No Grid') parts.push(region('wholeTbl', words('tx1'), ['left', 'right', 'top', 'bottom', 'insideH', 'insideV'].map(noEdge).join(''), '<a:fill><a:noFill/></a:fill>'));
  else if (style.name === 'No Style, Table Grid') parts.push(region('wholeTbl', words('tx1'), all('tx1', 12700), '<a:fill><a:noFill/></a:fill>'));
  else if (family === 'Themed Style 1') {
    parts.push(region('wholeTbl', words('dk1'), all(main, 9525), '<a:fill><a:noFill/></a:fill>'), region('band1H', '', '', solid(main, alpha(40000))), region('band1V', '', '', solid(main, alpha(40000))),
      region('lastCol', words('dk1', true), ''), region('firstCol', words('dk1', true), ''), region('lastRow', words('dk1', true), edge('top', main, 19050)), region('firstRow', words('lt1', true), edge('bottom', 'lt1', 19050), solid(main)));
  } else if (family === 'Themed Style 2') {
    parts.push(region('wholeTbl', words('lt1'), ['left', 'right', 'top', 'bottom'].map(side => edge(side, main, 9525, '', tint(50000))).join(''), solid(main)), region('band1H', '', '', solid('lt1', alpha(20000))), region('band1V', '', '', solid('lt1', alpha(20000))),
      region('lastCol', words('lt1', true), edge('left', 'lt1', 12700)), region('firstCol', words('lt1', true), edge('right', 'lt1', 12700)), region('lastRow', words('lt1', true), edge('top', 'lt1', 12700)), region('firstRow', words('lt1', true), edge('bottom', 'lt1', 12700)));
  } else if (family === 'Light Style 1') {
    parts.push(region('wholeTbl', words('tx1'), noEdge('left') + noEdge('right') + edge('top', accent ? main : 'tx1') + edge('bottom', accent ? main : 'tx1') + noEdge('insideH') + noEdge('insideV'), '<a:fill><a:noFill/></a:fill>'), region('band1H', '', '', solid(accent ? main : 'tx1', alpha(20000))), region('band1V', '', '', solid(accent ? main : 'tx1', alpha(20000))),
      region('lastCol', words('tx1', true), ''), region('firstCol', words('tx1', true), ''), region('lastRow', words('tx1', true), edge('top', accent ? main : 'tx1'), '<a:fill><a:noFill/></a:fill>'), region('firstRow', words('tx1', true), edge('bottom', accent ? main : 'tx1'), '<a:fill><a:noFill/></a:fill>'));
  } else if (family === 'Light Style 2') {
    const line = accent ? main : 'tx1';
    parts.push(region('wholeTbl', words('tx1'), edge('left', line) + edge('right', line) + edge('top', line) + edge('bottom', line) + noEdge('insideH') + noEdge('insideV'), '<a:fill><a:noFill/></a:fill>'), region('band1H', '', edge('top', line) + edge('bottom', line)), region('band1V', '', edge('left', line) + edge('right', line)),
      region('lastCol', words('tx1', true), ''), region('firstCol', words('tx1', true), ''), region('lastRow', words('tx1', true), edge('top', line, 50800, 'dbl')), region('firstRow', words('bg1', true), '', solid(line)));
  } else if (family === 'Light Style 3') {
    const line = accent ? main : 'tx1';
    parts.push(region('wholeTbl', words('tx1'), all(line, 12700), '<a:fill><a:noFill/></a:fill>'), region('band1H', '', '', solid(line, alpha(20000))), region('band1V', '', '', solid(line, alpha(20000))),
      region('lastCol', words('tx1', true), ''), region('firstCol', words('tx1', true), ''), region('lastRow', words('tx1', true), edge('top', line, 50800, 'dbl'), '<a:fill><a:noFill/></a:fill>'), region('firstRow', words(line, true), edge('bottom', line, 25400), '<a:fill><a:noFill/></a:fill>'));
  } else if (family === 'Medium Style 1') {
    parts.push(region('wholeTbl', words('dk1'), edge('left', main) + edge('right', main) + edge('top', main) + edge('bottom', main) + edge('insideH', main) + noEdge('insideV'), solid('lt1')), region('band1H', '', '', solid(main, tint(20000))), region('band1V', '', '', solid(main, tint(20000))),
      region('lastCol', words('dk1', true), ''), region('firstCol', words('dk1', true), ''), region('lastRow', words('dk1', true), edge('top', main, 50800, 'dbl'), solid('lt1')), region('firstRow', words('lt1', true), '', solid(main)));
  } else if (family === 'Medium Style 2') {
    parts.push(region('wholeTbl', words('dk1'), all('lt1', 12700), solid(main, tint(20000))), region('band1H', '', '', solid(main, tint(40000))), region('band2H', '', ''), region('band1V', '', '', solid(main, tint(40000))), region('band2V', '', ''),
      region('lastCol', words('lt1', true), '', solid(main)), region('firstCol', words('lt1', true), '', solid(main)), region('lastRow', words('lt1', true), edge('top', 'lt1', 38100), solid(main)), region('firstRow', words('lt1', true), edge('bottom', 'lt1', 38100), solid(main)));
  } else if (family === 'Medium Style 3') {
    parts.push(region('wholeTbl', words('dk1'), noEdge('left') + noEdge('right') + edge('top', 'dk1', 25400) + edge('bottom', 'dk1', 25400) + noEdge('insideH') + noEdge('insideV'), solid('lt1')), region('band1H', '', '', solid('dk1', tint(20000))), region('band1V', '', '', solid('dk1', tint(20000))),
      region('lastCol', words('lt1', true), '', solid(main)), region('firstCol', words('lt1', true), '', solid(main)), region('lastRow', words('dk1', true), edge('top', 'dk1', 50800, 'dbl'), solid('lt1')), region('firstRow', words('lt1', true), edge('bottom', 'dk1', 25400), solid(main)));
  } else if (family === 'Medium Style 4') {
    parts.push(region('wholeTbl', words('dk1'), all(main, 12700), solid(main, tint(20000))), region('band1H', '', '', solid(main, tint(40000))), region('band1V', '', '', solid(main, tint(40000))),
      region('lastCol', words('dk1', true), ''), region('firstCol', words('dk1', true), ''), region('lastRow', words('dk1', true), edge('top', main, 25400), solid(main, tint(20000))), region('firstRow', words('dk1', true), '', solid(main, tint(20000))));
  } else if (family === 'Dark Style 1') {
    const base = accent ? solid(main) : solid('dk1', tint(20000));
    parts.push(region('wholeTbl', words(accent ? 'lt1' : 'lt1'), ['left', 'right', 'top', 'bottom', 'insideH', 'insideV'].map(noEdge).join(''), accent ? base : solid('dk1', tint(60000))), region('band1H', '', '', accent ? solid(main, shade(60000)) : solid('dk1', tint(40000))), region('band1V', '', '', accent ? solid(main, shade(60000)) : solid('dk1', tint(40000))),
      region('lastCol', words('lt1', true), edge('left', 'lt1', 25400), solid(main, shade(60000))), region('firstCol', words('lt1', true), edge('right', 'lt1', 25400), solid(main, shade(60000))), region('lastRow', words('lt1', true), edge('top', 'lt1', 25400), solid(main, shade(40000))), region('firstRow', words('lt1', true), edge('bottom', 'lt1', 25400), solid('dk1')));
  } else {
    const second = accent ? `accent${accent + 1}` : 'dk1';
    parts.push(region('wholeTbl', words('dk1'), ['left', 'right', 'top', 'bottom', 'insideH', 'insideV'].map(noEdge).join(''), solid(main, tint(20000))), region('band1H', '', '', solid(main, tint(40000))), region('band1V', '', '', solid(main, tint(40000))),
      region('lastCol', words('dk1', true), ''), region('firstCol', words('dk1', true), ''), region('lastRow', words('dk1', true), edge('top', 'dk1', 50800, 'dbl'), solid(main, tint(20000))), region('firstRow', words('lt1', true), '', solid(second)));
  }
  return `<a:tblStyle styleId="${style.id}" styleName="${style.name}">${parts.join('')}</a:tblStyle>`;
}

const builtInCache = new Map();
export function builtInTableStyle(id) {
  const wanted = String(id || '').toUpperCase();
  if (!builtInCache.has(wanted)) {
    const style = TABLE_STYLES.find(item => item.id === wanted);
    builtInCache.set(wanted, style ? fragment(styleXml(style)) : null);
  }
  return builtInCache.get(wanted);
}
export function tableStyleNode(deck, id) {
  if (!id) return null;
  const part = deck.presentationPart.relatedByType(REL.tableStyles);
  const own = part ? part.root.all('a:tblStyle').find(node => node.get('styleId', '').toUpperCase() === id.toUpperCase()) : null;
  return own || builtInTableStyle(id);
}
// PowerPoint wants every style a deck uses written into tableStyles.xml.
export function registerTableStyle(deck, id) {
  const definition = builtInTableStyle(id);
  if (!definition) return;
  let part = deck.presentationPart.relatedByType(REL.tableStyles);
  if (!part) {
    part = deck.package.addXml('/ppt/tableStyles.xml', TYPE.tableStyles, element('a:tblStyleLst', { 'xmlns:a': 'http://schemas.openxmlformats.org/drawingml/2006/main', def: DEFAULT_TABLE_STYLE }));
    deck.presentationPart.relate(part, REL.tableStyles);
  }
  if (part.root.all('a:tblStyle').some(node => node.get('styleId', '').toUpperCase() === id.toUpperCase())) return;
  part.root.append(definition.clone());
  part.touch();
}

// ---------------------------------------------------------------------------
// Reading the grid
// ---------------------------------------------------------------------------
export class TableGrid {
  constructor(table) {
    this.table = table;
    this.properties = table.child('a:tblPr');
    this.columns = (table.child('a:tblGrid') ? table.child('a:tblGrid').all('a:gridCol') : []);
    this.rows = table.all('a:tr');
    this.widths = this.columns.map(column => column.number('w'));
    this.heights = this.rows.map(row => row.number('h'));
  }
  get rowCount() { return this.rows.length; }
  get columnCount() { return this.columns.length; }
  cell(row, column) { return this.rows[row] ? this.rows[row].all('a:tc')[column] || null : null; }
  // The cell that owns a position, for merged cells.
  owner(row, column) {
    let r = row;
    let c = column;
    let cell = this.cell(r, c);
    while (cell && cell.flag('hMerge') && c > 0) { c -= 1; cell = this.cell(r, c); }
    while (cell && cell.flag('vMerge') && r > 0) { r -= 1; cell = this.cell(r, c); }
    while (cell && cell.flag('hMerge') && c > 0) { c -= 1; cell = this.cell(r, c); }
    return { row: r, column: c, cell };
  }
  span(row, column) {
    const cell = this.cell(row, column);
    return { rows: cell ? Math.max(1, cell.number('rowSpan', 1)) : 1, columns: cell ? Math.max(1, cell.number('gridSpan', 1)) : 1 };
  }
  flag(name) { return Boolean(this.properties && this.properties.flag(name)); }
  get styleId() { const node = this.properties ? this.properties.child('a:tableStyleId') : null; return node ? node.textContent.trim() : null; }
}

// ---------------------------------------------------------------------------
// Working out how each cell looks
// ---------------------------------------------------------------------------
const SIDES = { left: 'a:lnL', right: 'a:lnR', top: 'a:lnT', bottom: 'a:lnB' };

export class TableLook {
  constructor(grid, context) {
    this.grid = grid;
    this.context = context;
    const inline = grid.properties ? grid.properties.child('a:tableStyle') : null;
    this.style = inline || tableStyleNode(context.deck, grid.styleId);
  }

  // The style's regions that cover a cell, weakest first.
  regions(row, column) {
    const { grid, style } = this;
    if (!style) return [];
    const last = { row: grid.rowCount - 1, column: grid.columnCount - 1 };
    const firstRow = grid.flag('firstRow') && row === 0;
    const lastRow = grid.flag('lastRow') && row === last.row && row > 0;
    const firstColumn = grid.flag('firstCol') && column === 0;
    const lastColumn = grid.flag('lastCol') && column === last.column && column > 0;
    const names = ['a:wholeTbl'];
    if (grid.flag('bandRow') && !firstRow && !lastRow) names.push((row - (grid.flag('firstRow') ? 1 : 0)) % 2 === 0 ? 'a:band1H' : 'a:band2H');
    if (grid.flag('bandCol') && !firstColumn && !lastColumn) names.push((column - (grid.flag('firstCol') ? 1 : 0)) % 2 === 0 ? 'a:band1V' : 'a:band2V');
    if (firstColumn) names.push('a:firstCol');
    if (lastColumn) names.push('a:lastCol');
    if (firstRow) names.push('a:firstRow');
    if (lastRow) names.push('a:lastRow');
    if (firstRow && firstColumn) names.push('a:nwCell');
    if (firstRow && lastColumn) names.push('a:neCell');
    if (lastRow && firstColumn) names.push('a:swCell');
    if (lastRow && lastColumn) names.push('a:seCell');
    return names.map(name => ({ name, node: style.child(name) })).filter(item => item.node);
  }

  fill(row, column) {
    const cell = this.grid.cell(row, column);
    const properties = cell ? cell.child('a:tcPr') : null;
    const own = properties ? properties.firstOf(FILL_GROUP) : null;
    if (own) return this.context.readFill(own, this.context.part);
    for (const { node } of this.regions(row, column).reverse()) {
      const holder = node.child('a:tcStyle');
      if (!holder) continue;
      const fill = holder.child('a:fill');
      const inner = fill ? fill.firstOf(FILL_GROUP) : null;
      if (inner) return this.context.readFill(inner, this.context.part);
      const reference = holder.child('a:fillRef');
      if (reference) return this.context.themeFill(reference.number('idx'), this.context.colors.resolve(reference));
    }
    const background = this.style ? this.style.child('a:tblBg') : null;
    if (background) {
      const fill = background.child('a:fill') ? background.child('a:fill').firstOf(FILL_GROUP) : null;
      if (fill) return this.context.readFill(fill, this.context.part);
      const reference = background.child('a:fillRef');
      if (reference) return this.context.themeFill(reference.number('idx'), this.context.colors.resolve(reference));
    }
    return { kind: 'none' };
  }

  text(row, column) {
    const run = {};
    for (const { node } of this.regions(row, column)) {
      const text = node.child('a:tcTxStyle');
      if (!text) continue;
      if (text.has('b')) run.bold = text.get('b') === 'on';
      if (text.has('i')) run.italic = text.get('i') === 'on';
      const color = this.context.colors.resolve(text);
      if (color) run.fill = { kind: 'solid', color };
      const reference = text.child('a:fontRef');
      if (reference && reference.get('idx') === 'major') run.latin = this.context.theme.majorFont.lt;
      if (reference && reference.get('idx') === 'minor') run.latin = this.context.theme.minorFont.lt;
    }
    return run;
  }

  // The line drawn on one side of a cell, or null.
  ownBorder(row, column, side) {
    const cell = this.grid.cell(row, column);
    const node = cell && cell.child('a:tcPr') ? cell.child('a:tcPr').child(SIDES[side]) : null;
    if (!node || !node.elements.length) return undefined;
    return this.readBorder(node);
  }
  readBorder(node, colors = this.context.colors) {
    const line = this.context.readLine([{ node, part: this.context.part, colors }]);
    return line.fill.kind === 'none' ? null : line;
  }
  styleBorder(row, column, side) {
    const { grid } = this;
    const atEdge = { left: column === 0, right: column === grid.columnCount - 1, top: row === 0, bottom: row === grid.rowCount - 1 };
    let border = null;
    for (const { name, node } of this.regions(row, column)) {
      const holder = node.path('a:tcStyle/a:tcBdr');
      if (!holder) continue;
      let wanted;
      if (name === 'a:wholeTbl') wanted = atEdge[side] ? side : side === 'left' || side === 'right' ? 'insideV' : 'insideH';
      else if (name === 'a:firstRow' || name === 'a:lastRow' || name === 'a:band1H' || name === 'a:band2H') wanted = side === 'top' || side === 'bottom' ? side : atEdge[side] ? side : 'insideV';
      else if (name === 'a:firstCol' || name === 'a:lastCol' || name === 'a:band1V' || name === 'a:band2V') wanted = side === 'left' || side === 'right' ? side : atEdge[side] ? side : 'insideH';
      else wanted = side;
      const item = holder.child('a:' + wanted);
      if (!item) continue;
      const line = item.child('a:ln');
      const reference = item.child('a:lnRef');
      if (line) border = line.elements.length ? this.readBorder(line) : border;
      else if (reference) {
        const themeLine = this.context.theme.line(reference.number('idx'));
        border = themeLine ? this.readBorder(themeLine, this.context.colors.withPlaceholder(this.context.colors.resolve(reference))) : null;
      }
    }
    return border;
  }
  // Between two cells either may speak for the shared line.
  border(row, column, side) {
    const opposite = { left: [0, -1, 'right'], right: [0, 1, 'left'], top: [-1, 0, 'bottom'], bottom: [1, 0, 'top'] }[side];
    const own = this.ownBorder(row, column, side);
    const otherRow = row + opposite[0];
    const otherColumn = column + opposite[1];
    const hasNeighbour = otherRow >= 0 && otherColumn >= 0 && otherRow < this.grid.rowCount && otherColumn < this.grid.columnCount;
    const neighbour = hasNeighbour ? this.ownBorder(otherRow, otherColumn, opposite[2]) : undefined;
    if (own !== undefined && own) return own;
    if (neighbour !== undefined && neighbour) return neighbour;
    if (own === null || neighbour === null) return null;
    const styled = this.styleBorder(row, column, side);
    const across = hasNeighbour ? this.styleBorder(otherRow, otherColumn, opposite[2]) : null;
    if (styled && across) return across.width > styled.width ? across : styled;
    return styled || across;
  }
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------
export function cellMargins(cell) {
  const properties = cell.child('a:tcPr');
  const read = (name, fallback) => (properties ? properties.number(name, fallback) : fallback);
  return { left: read('marL', 91440), right: read('marR', 91440), top: read('marT', 45720), bottom: read('marB', 45720) };
}

function borderElement(line, side) {
  const node = document.createElement('div');
  const width = Math.max(line.width, 0.75);
  const color = line.fill.kind === 'solid' ? rgbToCss(line.fill.color) : line.fill.kind === 'gradient' ? rgbToCss(line.fill.stops[0].color) : '#000';
  const horizontal = side === 'top' || side === 'bottom';
  node.className = 'cell-border';
  const style = [`position:absolute;pointer-events:none;z-index:1;${side}:${round(-width / 2, 2)}px`];
  if (horizontal) style.push(`left:${round(-width / 2, 2)}px;right:${round(-width / 2, 2)}px;height:${round(width, 2)}px`);
  else style.push(`top:${round(-width / 2, 2)}px;bottom:${round(-width / 2, 2)}px;width:${round(width, 2)}px`);
  const dash = Array.isArray(line.dash) ? line.dash : DASHES[line.dash];
  if (dash) {
    const stops = [];
    let at = 0;
    dash.forEach((length, index) => { const next = at + length * width; stops.push(`${index % 2 ? 'transparent' : color} ${round(at, 2)}px ${round(next, 2)}px`); at = next; });
    style.push(`background:repeating-linear-gradient(${horizontal ? '90deg' : '180deg'},${stops.join(',')})`);
  } else if (line.compound === 'dbl' && width >= 2.5) style.push(`background:linear-gradient(${horizontal ? '180deg' : '90deg'},${color} 33%,transparent 33% 67%,${color} 67%)`);
  else style.push(`background:${color}`);
  node.style.cssText = style.join(';');
  return node;
}

export function cellTextStyles(cell, context, base) {
  const body = cell.child('a:txBody');
  const layers = [];
  const defaults = context.textStyleRoots.default || context.textStyleRoots.other;
  if (defaults) layers.push({ list: defaults });
  layers.push({ run: base });
  const own = body ? body.child('a:lstStyle') : null;
  if (own) layers.push({ list: own });
  return new TextStyles(context, layers);
}

export function renderTable(table, shape, context, view, frame, renderer = null) {
  const grid = new TableGrid(table);
  const look = new TableLook(grid, context);
  const total = grid.widths.reduce((sum, width) => sum + width, 0) || 1;
  // A table inside a scaled group follows the group.
  const scale = frame.width / toPixels(total) || 1;
  const node = document.createElement('table');
  node.style.cssText = `width:${round(toPixels(total) * scale, 3)}px;position:absolute;left:0;top:0;${grid.flag('rtl') ? 'direction:rtl;' : ''}`;
  const columns = document.createElement('colgroup');
  for (const width of grid.widths) {
    const column = document.createElement('col');
    column.style.width = `${round(toPixels(width) * scale, 3)}px`;
    columns.appendChild(column);
  }
  node.appendChild(columns);
  const body = document.createElement('tbody');
  grid.rows.forEach((row, rowIndex) => {
    const line = document.createElement('tr');
    line.style.height = `${round(toPixels(grid.heights[rowIndex]) * scale, 3)}px`;
    for (let columnIndex = 0; columnIndex < grid.columnCount; columnIndex += 1) {
      const cell = grid.cell(rowIndex, columnIndex);
      if (!cell || cell.flag('hMerge') || cell.flag('vMerge')) continue;
      const span = grid.span(rowIndex, columnIndex);
      const item = document.createElement('td');
      item.dataset.row = rowIndex;
      item.dataset.column = columnIndex;
      if (span.columns > 1) item.colSpan = span.columns;
      if (span.rows > 1) item.rowSpan = span.rows;
      const height = grid.heights.slice(rowIndex, rowIndex + span.rows).reduce((sum, value) => sum + value, 0);
      const margins = cellMargins(cell);
      const properties = cell.child('a:tcPr');
      const anchor = properties ? properties.get('anchor', 't') : 't';
      const css = [`height:${round(toPixels(height) * scale, 3)}px`, `padding:${round(toPixels(margins.top), 2)}px ${round(toPixels(margins.right), 2)}px ${round(toPixels(margins.bottom), 2)}px ${round(toPixels(margins.left), 2)}px`, `vertical-align:${anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : 'top'}`];
      const fill = look.fill(rowIndex, columnIndex);
      if (fill.kind === 'solid') css.push(`background-color:${rgbToCss(fill.color)}`);
      else if (fill.kind === 'gradient') css.push(`background-image:${cssGradient(fill)}`);
      else if (fill.kind === 'pattern') css.push(`background-image:${patternPreview(fill.preset, '#' + rgbToHex(fill.foreground), '#' + rgbToHex(fill.background))}`);
      else if (fill.kind === 'picture' && fill.image && renderer) css.push(`background:url("${renderer.media.url(fill.image)}") center/100% 100% no-repeat`);
      item.style.cssText = css.join(';');
      const textBody = cell.child('a:txBody');
      const styles = cellTextStyles(cell, context, look.text(rowIndex, columnIndex));
      const text = renderTextBody(textBody, { styles, properties: { fontScale: 1, lineReduction: 0 }, mode: view.mode, slideNumber: view.slideNumber, part: context.part });
      const direction = properties ? properties.get('vert', 'horz') : 'horz';
      if (direction === 'vert' || direction === 'eaVert') text.style.writingMode = 'vertical-rl';
      if (direction === 'vert270') { text.style.writingMode = 'vertical-rl'; text.style.transform = 'rotate(180deg)'; }
      if (direction === 'wordArtVert') { text.style.writingMode = 'vertical-rl'; text.style.textOrientation = 'upright'; }
      if (properties && properties.flag('anchorCtr')) { text.style.width = 'max-content'; text.style.maxWidth = '100%'; text.style.margin = '0 auto'; }
      item.appendChild(text);
      const lastRow = rowIndex + span.rows - 1;
      const lastColumn = columnIndex + span.columns - 1;
      const drawBorder = (r, c, side) => { const border = look.border(r, c, side); if (border) item.appendChild(borderElement(border, side)); };
      drawBorder(rowIndex, columnIndex, 'top');
      drawBorder(rowIndex, columnIndex, 'left');
      if (lastColumn >= grid.columnCount - 1 || span.columns > 1) drawBorder(rowIndex, lastColumn, 'right');
      if (lastRow >= grid.rowCount - 1 || span.rows > 1) drawBorder(lastRow, columnIndex, 'bottom');
      for (const [name, from] of [['a:lnTlToBr', 0], ['a:lnBlToTr', 1]]) {
        const diagonal = properties ? properties.child(name) : null;
        const drawn = diagonal ? look.readBorder(diagonal) : null;
        if (drawn) {
          const mark = document.createElement('div');
          const color = drawn.fill.kind === 'solid' ? rgbToCss(drawn.fill.color) : '#000';
          mark.style.cssText = `position:absolute;inset:0;pointer-events:none;background:linear-gradient(to ${from ? 'bottom right' : 'top right'},transparent calc(50% - ${drawn.width / 2}px),${color} calc(50% - ${drawn.width / 2}px) calc(50% + ${drawn.width / 2}px),transparent calc(50% + ${drawn.width / 2}px))`;
          item.appendChild(mark);
        }
      }
      line.appendChild(item);
    }
    body.appendChild(line);
  });
  node.appendChild(body);
  return node;
}

// ---------------------------------------------------------------------------
// Making and editing
// ---------------------------------------------------------------------------
export function newCell(source = null) {
  const cell = element('a:tc', null, [element('a:txBody', null, [element('a:bodyPr'), element('a:lstStyle'), element('a:p', null, [element('a:endParaRPr', { lang: DEFAULT_LANGUAGE })])])]);
  if (source) {
    const properties = source.child('a:tcPr');
    if (properties) cell.append(properties.clone());
    const body = source.child('a:txBody');
    const paragraph = body ? body.child('a:p') : null;
    if (paragraph) {
      const target = cell.path('a:txBody/a:p');
      const look = paragraph.child('a:pPr');
      if (look) target.insertAt(0, look.clone());
      const run = paragraph.child('a:r');
      const kept = run && run.child('a:rPr') ? run.child('a:rPr').clone() : paragraph.child('a:endParaRPr') ? paragraph.child('a:endParaRPr').clone() : null;
      if (kept) { kept.name = 'a:endParaRPr'; kept.remove('a:hlinkClick', 'a:hlinkMouseOver'); target.child('a:endParaRPr').replaceWith(kept); }
    }
  }
  if (!cell.child('a:tcPr')) cell.append(element('a:tcPr'));
  return cell;
}

export function createTable(rows, columns, width, { rowHeight = 370840, styleId = DEFAULT_TABLE_STYLE } = {}) {
  const table = element('a:tbl', null, [
    element('a:tblPr', { firstRow: '1', bandRow: '1' }, [element('a:tableStyleId')]),
    element('a:tblGrid'),
  ]);
  table.path('a:tblPr/a:tableStyleId').textContent = styleId;
  const each = Math.floor(width / columns);
  for (let column = 0; column < columns; column += 1) table.child('a:tblGrid').append(element('a:gridCol', { w: column === columns - 1 ? width - each * (columns - 1) : each }));
  for (let row = 0; row < rows; row += 1) table.append(element('a:tr', { h: rowHeight }, Array.from({ length: columns }, () => newCell())));
  return table;
}

// The frame around a table is as big as its columns and rows.
export function syncTableFrame(shape, heights = null) {
  const table = shape.path('a:graphic/a:graphicData/a:tbl');
  const extent = shape.path('p:xfrm/a:ext');
  if (!table || !extent) return;
  const grid = new TableGrid(table);
  if (heights) heights.forEach((height, index) => { if (grid.rows[index] && height > grid.rows[index].number('h')) grid.rows[index].set('h', Math.round(height)); });
  extent.set('cx', grid.widths.reduce((sum, width) => sum + width, 0));
  extent.set('cy', grid.rows.reduce((sum, row) => sum + row.number('h'), 0));
}
const dropIdentity = node => node.remove('a:extLst');

export function insertRow(table, index, copyFrom) {
  const grid = new TableGrid(table);
  const source = grid.rows[copyFrom];
  const row = element('a:tr', { h: source.number('h') });
  source.all('a:tc').forEach((cell, column) => {
    const fresh = newCell(cell);
    // A row pushed into the middle of a merged cell joins it.
    if (index > 0 && index < grid.rowCount) {
      const below = grid.cell(index, column);
      if (below && below.flag('vMerge')) {
        fresh.set('vMerge', '1');
        const owner = grid.owner(index, column);
        if (owner.column === column) owner.cell.set('rowSpan', owner.cell.number('rowSpan', 1) + 1);
        if (below.has('gridSpan')) fresh.set('gridSpan', below.get('gridSpan'));
        if (below.flag('hMerge')) fresh.set('hMerge', '1');
        row.append(fresh);
        return;
      }
    }
    if (!cell.flag('vMerge')) {
      if (cell.has('gridSpan')) fresh.set('gridSpan', cell.get('gridSpan'));
      if (cell.flag('hMerge')) fresh.set('hMerge', '1');
    }
    row.append(fresh);
  });
  if (index >= grid.rowCount) table.insertAfter(grid.rows[grid.rowCount - 1], row);
  else table.insertBefore(grid.rows[index], row);
}

export function insertColumn(table, index, copyFrom) {
  const grid = new TableGrid(table);
  const width = grid.widths[copyFrom];
  const column = element('a:gridCol', { w: width });
  const holder = table.child('a:tblGrid');
  if (index >= grid.columnCount) holder.append(column); else holder.insertBefore(grid.columns[index], column);
  grid.rows.forEach((row, rowIndex) => {
    const cells = row.all('a:tc');
    const source = cells[copyFrom];
    const fresh = newCell(source);
    const right = cells[index];
    if (right && right.flag('hMerge')) {
      fresh.set('hMerge', '1');
      const owner = grid.owner(rowIndex, index);
      if (owner.row === rowIndex) owner.cell.set('gridSpan', owner.cell.number('gridSpan', 1) + 1);
      if (right.flag('vMerge')) fresh.set('vMerge', '1');
    } else if (source && !source.flag('hMerge')) {
      if (source.has('rowSpan')) fresh.set('rowSpan', source.get('rowSpan'));
      if (source.flag('vMerge')) fresh.set('vMerge', '1');
    }
    if (index >= cells.length) row.insertAfter(cells[cells.length - 1], fresh); else row.insertBefore(cells[index], fresh);
  });
  dropIdentity(column);
}

export function deleteRows(table, from, to) {
  for (let index = to; index >= from; index -= 1) {
    const grid = new TableGrid(table);
    if (grid.rowCount <= 1) return;
    const row = grid.rows[index];
    row.all('a:tc').forEach((cell, column) => {
      if (cell.flag('vMerge')) {
        const owner = grid.owner(index, column);
        if (owner.column === column) shrink(owner.cell, 'rowSpan');
      } else if (cell.number('rowSpan', 1) > 1) {
        // The owner of a merged cell is going: the row below takes over.
        const below = grid.cell(index + 1, column);
        if (below) {
          below.set('vMerge', null);
          const left = cell.number('rowSpan', 1) - 1;
          below.set('rowSpan', left > 1 ? left : null);
          const text = cell.child('a:txBody');
          if (text && below.child('a:txBody')) below.child('a:txBody').replaceWith(text.clone());
        }
      }
    });
    row.detach();
  }
}
const shrink = (cell, name) => { const left = cell.number(name, 1) - 1; cell.set(name, left > 1 ? left : null); };

export function deleteColumns(table, from, to) {
  for (let index = to; index >= from; index -= 1) {
    const grid = new TableGrid(table);
    if (grid.columnCount <= 1) return;
    grid.rows.forEach((row, rowIndex) => {
      const cell = row.all('a:tc')[index];
      if (!cell) return;
      if (cell.flag('hMerge')) {
        const owner = grid.owner(rowIndex, index);
        if (owner.row === rowIndex) shrink(owner.cell, 'gridSpan');
      } else if (cell.number('gridSpan', 1) > 1) {
        const next = row.all('a:tc')[index + 1];
        if (next) {
          next.set('hMerge', null);
          const left = cell.number('gridSpan', 1) - 1;
          next.set('gridSpan', left > 1 ? left : null);
          if (cell.has('rowSpan')) next.set('rowSpan', cell.get('rowSpan'));
          const text = cell.child('a:txBody');
          if (text && next.child('a:txBody')) next.child('a:txBody').replaceWith(text.clone());
        }
      }
      cell.detach();
    });
    grid.columns[index].detach();
  }
}

export function mergeCells(table, range) {
  const grid = new TableGrid(table);
  const { top, left, bottom, right } = expandRange(grid, range);
  const owner = grid.cell(top, left);
  const texts = [];
  for (let row = top; row <= bottom; row += 1) {
    for (let column = left; column <= right; column += 1) {
      const cell = grid.cell(row, column);
      cell.set('gridSpan', null); cell.set('rowSpan', null); cell.set('hMerge', null); cell.set('vMerge', null);
      if (row === top && column === left) continue;
      const body = cell.child('a:txBody');
      if (body) for (const paragraph of body.all('a:p')) if (paragraph.elements.some(node => node.name !== 'a:pPr' && node.name !== 'a:endParaRPr')) texts.push(paragraph.clone());
      if (body) { body.remove('a:p'); body.append(element('a:p', null, [element('a:endParaRPr', { lang: DEFAULT_LANGUAGE })])); }
      if (column > left) cell.set('hMerge', '1');
      if (row > top) cell.set('vMerge', '1');
      if (column === left && right > left) cell.set('gridSpan', right - left + 1);
      if (row === top && bottom > top) cell.set('rowSpan', bottom - top + 1);
    }
  }
  if (right > left) owner.set('gridSpan', right - left + 1);
  if (bottom > top) owner.set('rowSpan', bottom - top + 1);
  const body = owner.child('a:txBody');
  if (texts.length && body) {
    const first = body.all('a:p');
    if (first.length === 1 && !first[0].elements.some(node => node.name !== 'a:pPr' && node.name !== 'a:endParaRPr')) first[0].detach();
    for (const paragraph of texts) body.append(paragraph);
  }
}
export function splitMerged(table, row, column) {
  const grid = new TableGrid(table);
  const owner = grid.owner(row, column);
  const span = grid.span(owner.row, owner.column);
  for (let r = owner.row; r < owner.row + span.rows; r += 1) {
    for (let c = owner.column; c < owner.column + span.columns; c += 1) {
      const cell = grid.cell(r, c);
      if (cell) for (const name of ['gridSpan', 'rowSpan', 'hMerge', 'vMerge']) cell.set(name, null);
    }
  }
}
// Grows a selection until it cuts through no merged cell.
export function expandRange(grid, range) {
  let top = Math.min(range.top, range.bottom);
  let bottom = Math.max(range.top, range.bottom);
  let left = Math.min(range.left, range.right);
  let right = Math.max(range.left, range.right);
  for (let changed = true; changed;) {
    changed = false;
    for (let row = top; row <= bottom; row += 1) {
      for (let column = left; column <= right; column += 1) {
        const owner = grid.owner(row, column);
        const span = grid.span(owner.row, owner.column);
        const next = { top: Math.min(top, owner.row), left: Math.min(left, owner.column), bottom: Math.max(bottom, owner.row + span.rows - 1), right: Math.max(right, owner.column + span.columns - 1) };
        if (next.top !== top || next.left !== left || next.bottom !== bottom || next.right !== right) { ({ top, left, bottom, right } = next); changed = true; }
      }
    }
  }
  return { top, left, bottom, right };
}

export function setCellFill(cell, fill) {
  const properties = cell.ensure('a:tcPr');
  properties.replaceGroup(FILL_GROUP, fill, ORDER.cell);
}
// sides: any of left, right, top, bottom; line: an <a:ln> to copy, or null for none
export function setCellBorders(cell, sides, line) {
  const properties = cell.ensure('a:tcPr');
  for (const side of sides) {
    properties.remove(SIDES[side]);
    let node;
    if (line) { node = line.clone(); node.name = SIDES[side]; } else node = element(SIDES[side], { w: 12700 }, [element('a:noFill')]);
    properties.place(node, ORDER.cell);
  }
}
export const tableOf = shape => (shape.name === 'p:graphicFrame' ? shape.path('a:graphic/a:graphicData/a:tbl') : null);
export const tableStylePreview = (id, context) => {
  const table = createTable(3, 3, 300, { styleId: id });
  const look = new TableLook(new TableGrid(table), context);
  return [0, 1, 2].map(row => [0, 1, 2].map(column => fillPreviewCss(look.fill(row, column))));
};
