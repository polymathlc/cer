// Polymath Slides: new presentations, designs and notes pages.
//
// A design is a small description (colours, fonts, a few shapes). From it the app
// writes a complete slide master with the eleven usual layouts, the same set
// PowerPoint makes, so a deck started here behaves like one started there.

import { element, fragment, textElement } from './xml.mjs';
import { Package, REL, TYPE } from './opc.mjs';
import { Deck, shapesIn, placeholderOf, shapeHolder, newGuid } from './deck.mjs';
import { ORDER } from './schema.mjs';
import { fillNode, createShape, createGraphicFrame, setFill, setLine } from './commands.mjs';
import { escapeHtml } from './units.mjs';
import { DEFAULT_TABLE_STYLE, createTable } from './table.mjs';
import { setBodyText } from './text.mjs';

export const WIDE = { width: 12192000, height: 6858000 };
export const NAMESPACES = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const solid = (scheme, more = {}) => ({ kind: 'solid', color: { scheme, ...more } });
const inch = value => Math.round(value * 914400);

// Shapes drawn on a master or layout: [preset, x, y, width, height (inches), fill, extras]
export const DESIGNS = [
  { id: 'office', name: 'Plain', colors: ['000000', 'FFFFFF', '44546A', 'E7E6E6', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72'], fonts: ['Calibri Light', 'Calibri'], title: { size: 44 }, opening: {}, section: {} },
  {
    id: 'polymath', name: 'Polymath', colors: ['16212F', 'FFFFFF', '135E53', 'EEF5F3', '135E53', 'E07A3F', 'F2B84B', '1D5B9E', '6F3697', '5C8A3A', '1D5B9E', '6F3697'], fonts: ['Century Gothic', 'Century Gothic'],
    title: { size: 34, bold: true, color: 'tx2' }, body: { size: 22, bullet: 'accent2' },
    opening: { background: solid('tx2'), shapes: [['ellipse', 8.6, -1.4, 6.6, 6.6, solid('accent2', { alpha: 100000 })], ['ellipse', 10.3, 3.3, 4.6, 4.6, solid('accent3', { alpha: 100000 })]], title: { x: 0.9, y: 1.7, w: 7.6, h: 2.4, align: 'l', color: 'bg1', size: 46, bold: true }, subtitle: { x: 0.9, y: 4.3, w: 7.2, h: 1.2, align: 'l', color: 'bg1', size: 22 } },
    section: { background: solid('bg2'), shapes: [['ellipse', 10.2, 4.0, 5.2, 5.2, solid('accent3')]], title: { x: 0.9, y: 1.9, w: 9.4, h: 2.2, align: 'l', size: 42, bold: true }, subtitle: { x: 0.9, y: 4.2, w: 8.4, h: 1.2, align: 'l', size: 20 } },
  },
  {
    id: 'classroom', name: 'Classroom', colors: ['1F2A44', 'FFFFFF', '1D4E89', 'FFF4D6', '1D7FC4', 'F26B38', 'F7B32B', '3BA55C', '8E5BD0', 'D9447A', '1D5B9E', '8E5BD0'], fonts: ['Trebuchet MS', 'Trebuchet MS'],
    title: { size: 36, bold: true, color: 'tx2' }, body: { size: 24, bullet: 'accent2' },
    opening: { background: solid('accent3'), shapes: [['ellipse', -1.4, 4.6, 4.6, 4.6, solid('accent2')], ['roundRect', 10.4, -0.9, 3.8, 3.8, solid('accent1')], ['triangle', 10.6, 5.1, 2.2, 2.0, solid('accent4')]], title: { x: 1.6, y: 1.8, w: 10.1, h: 2.3, align: 'ctr', size: 54, bold: true }, subtitle: { x: 1.9, y: 4.2, w: 9.5, h: 1.1, align: 'ctr', size: 26, color: 'tx1' } },
    section: { background: solid('accent1'), shapes: [['ellipse', 10.7, 4.8, 4.2, 4.2, solid('accent3')]], title: { x: 1, y: 2, w: 10, h: 2, align: 'l', size: 48, bold: true, color: 'bg1' }, subtitle: { x: 1, y: 4.1, w: 9, h: 1.1, align: 'l', size: 24, color: 'bg1' } },
  },
  {
    id: 'boardroom', name: 'Boardroom', colors: ['1C2430', 'FFFFFF', '24364B', 'EDF0F3', '24364B', '2A7F8E', 'C98B2B', '7A8794', '9C4A3C', '5E7C4B', '1F6FA8', '6B5B95'], fonts: ['Arial', 'Arial'],
    title: { size: 30, bold: true, color: 'tx2' }, body: { size: 20, bullet: 'accent2' },
    opening: { shapes: [['rect', 0, 0, 7.4, 7.5, solid('tx2')]], title: { x: 0.8, y: 1.6, w: 5.9, h: 2.8, align: 'l', color: 'bg1', size: 40, bold: true }, subtitle: { x: 0.8, y: 4.6, w: 5.9, h: 1.3, align: 'l', color: 'bg1', size: 20 } },
    section: { background: solid('tx2'), title: { x: 0.8, y: 2.3, w: 10, h: 1.9, align: 'l', color: 'bg1', size: 40, bold: true }, subtitle: { x: 0.8, y: 4.3, w: 9, h: 1.1, align: 'l', color: 'bg1', size: 20 } },
  },
  {
    id: 'editorial', name: 'Editorial', colors: ['1B1B1B', 'FFFFFF', '7A1F2B', 'F3F1EE', '7A1F2B', '2F4858', 'C59B4B', '5F7A61', '8A6F9E', 'B4552D', '7A1F2B', '5B4B6B'], fonts: ['Georgia', 'Calibri'],
    title: { size: 38, color: 'tx1' }, body: { size: 22, bullet: 'accent1' },
    opening: { background: solid('bg2'), title: { x: 0.9, y: 0.9, w: 10.6, h: 3.4, align: 'l', anchor: 't', size: 64 }, subtitle: { x: 0.95, y: 5.4, w: 8, h: 1.1, align: 'l', size: 22, color: 'accent1' } },
    section: { background: solid('accent1'), title: { x: 0.9, y: 0.9, w: 10.6, h: 3, align: 'l', anchor: 't', size: 54, color: 'bg1' }, subtitle: { x: 0.95, y: 5.4, w: 8, h: 1.1, align: 'l', size: 22, color: 'bg1' } },
  },
  {
    id: 'midnight', name: 'Midnight', dark: true, colors: ['0E1621', 'FFFFFF', '1A2737', 'DCE5EE', '4CC3B0', 'FF8A5C', 'FFD166', '6FA8FF', 'C792EA', '8BD17C', '7FD6FF', 'C9A7FF'], fonts: ['Calibri', 'Calibri'],
    title: { size: 38, bold: true }, body: { size: 24, bullet: 'accent1' },
    opening: { shapes: [['ellipse', 7.9, 0.4, 7.6, 7.6, solid('bg2')], ['ellipse', 10.1, 2.7, 3.4, 3.4, solid('accent1')]], title: { x: 0.9, y: 2, w: 8.2, h: 2.3, align: 'l', size: 52, bold: true }, subtitle: { x: 0.9, y: 4.4, w: 7, h: 1.1, align: 'l', size: 22, color: 'tx2' } },
    section: { background: solid('bg2'), title: { x: 0.9, y: 2.3, w: 10, h: 1.9, align: 'l', size: 46, bold: true }, subtitle: { x: 0.9, y: 4.3, w: 9, h: 1.1, align: 'l', size: 22, color: 'accent1' } },
  },
  {
    id: 'studio', name: 'Studio', colors: ['201A2B', 'FFFFFF', '4A2C6D', 'F6F1FA', 'E4475B', '4A2C6D', 'F5A623', '2E9CCA', '3AA17E', '9B6BB3', 'B8324A', '4A2C6D'], fonts: ['Arial', 'Arial'],
    title: { size: 34, bold: true }, body: { size: 22, bullet: 'accent1' },
    opening: { background: solid('accent1'), shapes: [['rtTriangle', 6.6, 0, 6.74, 7.5, solid('tx2'), { flipH: true }]], title: { x: 0.8, y: 3.3, w: 7.4, h: 2.4, align: 'l', anchor: 'b', color: 'bg1', size: 54, bold: true }, subtitle: { x: 0.8, y: 5.8, w: 6.4, h: 0.9, align: 'l', color: 'bg1', size: 20 } },
    section: { background: solid('tx2'), title: { x: 0.8, y: 3.3, w: 10.4, h: 2.2, align: 'l', anchor: 'b', color: 'bg1', size: 48, bold: true }, subtitle: { x: 0.8, y: 5.6, w: 9, h: 0.9, align: 'l', color: 'accent3', size: 20 } },
  },
  {
    id: 'field', name: 'Field notes', colors: ['20302A', 'FFFFFF', '2F5D46', 'EFF3EC', '2F5D46', '8BA84F', 'D9A441', '4B7F9E', '9A5B3C', '6E6A9E', '2F6F8F', '7B5E8A'], fonts: ['Cambria', 'Calibri'],
    title: { size: 36, bold: true, color: 'tx2' }, body: { size: 22, bullet: 'accent2' },
    opening: { background: solid('bg2'), shapes: [['ellipse', 7.7, 4.4, 8.6, 6.2, solid('accent2')], ['ellipse', 3.4, 5.5, 8.6, 5.4, solid('accent1')]], title: { x: 1, y: 1.1, w: 10.4, h: 2, align: 'l', size: 52, bold: true, color: 'tx2' }, subtitle: { x: 1, y: 3.2, w: 8, h: 1, align: 'l', size: 24 } },
    section: { background: solid('accent1'), title: { x: 1, y: 2.3, w: 10, h: 1.9, align: 'l', size: 46, bold: true, color: 'bg1' }, subtitle: { x: 1, y: 4.3, w: 9, h: 1.1, align: 'l', size: 22, color: 'bg1' } },
  },
  {
    id: 'harbour', name: 'Harbour', colors: ['13293D', 'FFFFFF', '006494', 'E8F1F2', '006494', '1B98E0', 'F4A259', '5B8E7D', 'BC4B51', '8CB369', '006494', '6A4C93'], fonts: ['Calibri', 'Calibri'],
    title: { size: 38, bold: true, color: 'tx2' }, body: { size: 24, bullet: 'accent2' },
    opening: { background: { kind: 'gradient', type: 'linear', angle: 45, stops: [{ position: 0, color: { scheme: 'tx1' } }, { position: 1, color: { scheme: 'accent1' } }] }, title: { x: 1.2, y: 2, w: 10.9, h: 2, align: 'ctr', anchor: 'b', size: 54, bold: true, color: 'bg1' }, subtitle: { x: 1.8, y: 4.2, w: 9.7, h: 1.1, align: 'ctr', size: 24, color: 'bg1' } },
    section: { background: solid('bg2'), title: { x: 1.2, y: 2, w: 10.9, h: 2, align: 'ctr', anchor: 'b', size: 46, bold: true }, subtitle: { x: 1.8, y: 4.2, w: 9.7, h: 1.1, align: 'ctr', size: 22 } },
  },
];
export const designById = id => DESIGNS.find(design => design.id === id) || DESIGNS[0];

export const FONT_PAIRS = [['Calibri Light', 'Calibri'], ['Century Gothic', 'Century Gothic'], ['Arial', 'Arial'], ['Georgia', 'Calibri'], ['Cambria', 'Calibri'], ['Trebuchet MS', 'Trebuchet MS'], ['Helvetica Neue', 'Helvetica Neue'], ['Times New Roman', 'Times New Roman'], ['Verdana', 'Verdana'], ['Aptos Display', 'Aptos'], ['Palatino Linotype', 'Palatino Linotype'], ['Avenir Next', 'Avenir Next']];

const COLOR_NAMES = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
export function colorSchemeXml(name, colors) {
  return `<a:clrScheme name="${escapeHtml(name)}">${COLOR_NAMES.map((key, index) => `<a:${key}><a:srgbClr val="${colors[index]}"/></a:${key}>`).join('')}</a:clrScheme>`;
}
export function fontSchemeXml(name, [major, minor]) {
  const face = font => `<a:latin typeface="${escapeHtml(font)}"/><a:ea typeface=""/><a:cs typeface=""/>`;
  return `<a:fontScheme name="${escapeHtml(name)}"><a:majorFont>${face(major)}</a:majorFont><a:minorFont>${face(minor)}</a:minorFont></a:fontScheme>`;
}
export function themeXml(design) {
  const wash = (first, second, third) => `<a:gradFill rotWithShape="1"><a:gsLst>${[[0, first], [50000, second], [100000, third]].map(([at, change]) => `<a:gs pos="${at}"><a:schemeClr val="phClr">${change}</a:schemeClr></a:gs>`).join('')}</a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill>`;
  const line = width => `<a:ln w="${width}" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln>`;
  const plain = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  return `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${escapeHtml(design.name)}"><a:themeElements>${colorSchemeXml(design.name, design.colors)}${fontSchemeXml(design.name, design.fonts)}<a:fmtScheme name="Office"><a:fillStyleLst>${plain}${wash('<a:lumMod val="110000"/><a:satMod val="105000"/><a:tint val="67000"/>', '<a:lumMod val="105000"/><a:satMod val="103000"/><a:tint val="73000"/>', '<a:lumMod val="105000"/><a:satMod val="109000"/><a:tint val="81000"/>')}${wash('<a:satMod val="103000"/><a:lumMod val="102000"/><a:tint val="94000"/>', '<a:satMod val="110000"/><a:lumMod val="100000"/><a:shade val="100000"/>', '<a:lumMod val="99000"/><a:satMod val="120000"/><a:shade val="78000"/>')}</a:fillStyleLst><a:lnStyleLst>${line(6350)}${line(12700)}${line(19050)}</a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst><a:outerShdw blurRad="57150" dist="19050" dir="5400000" algn="ctr" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="63000"/></a:srgbClr></a:outerShdw></a:effectLst></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst>${plain}<a:solidFill><a:schemeClr val="phClr"><a:tint val="95000"/><a:satMod val="170000"/></a:schemeClr></a:solidFill>${wash('<a:tint val="93000"/><a:satMod val="150000"/><a:shade val="98000"/><a:lumMod val="102000"/>', '<a:tint val="98000"/><a:satMod val="130000"/><a:shade val="90000"/><a:lumMod val="103000"/>', '<a:shade val="63000"/><a:satMod val="120000"/>')}</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
}

// ---------------------------------------------------------------------------
// Master and layouts
// ---------------------------------------------------------------------------
export const TREE_HEAD = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const frameXml = frame => (frame ? `<a:xfrm><a:off x="${frame[0]}" y="${frame[1]}"/><a:ext cx="${frame[2]}" cy="${frame[3]}"/></a:xfrm>` : '');
const color = (scheme, change = '') => `<a:solidFill><a:schemeClr val="${scheme}">${change}</a:schemeClr></a:solidFill>`;
const TITLES = { title: 'Title', ctrTitle: 'Title', subTitle: 'Subtitle', body: 'Text Placeholder', obj: 'Content Placeholder', pic: 'Picture Placeholder', dt: 'Date Placeholder', ftr: 'Footer Placeholder', sldNum: 'Slide Number Placeholder' };

function placeholderXml(id, type, { idx = null, size = null, orient = null, frame = null, body = '', list = '', text = null, geometry = false } = {}) {
  const attributes = `${type === 'obj' ? '' : ` type="${type}"`}${orient ? ` orient="${orient}"` : ''}${size ? ` sz="${size}"` : ''}${idx === null ? '' : ` idx="${idx}"`}`;
  const levels = ['Click to edit Master text styles', 'Second level', 'Third level', 'Fourth level', 'Fifth level'];
  const words = text !== null ? text
    : ['title', 'ctrTitle'].includes(type) ? '<a:p><a:r><a:rPr lang="en-GB"/><a:t>Click to edit Master title style</a:t></a:r><a:endParaRPr lang="en-GB"/></a:p>'
      : type === 'subTitle' ? '<a:p><a:r><a:rPr lang="en-GB"/><a:t>Click to edit Master subtitle style</a:t></a:r><a:endParaRPr lang="en-GB"/></a:p>'
        : type === 'dt' ? '<a:p><a:endParaRPr lang="en-GB"/></a:p>' : type === 'ftr' ? '<a:p><a:endParaRPr lang="en-GB"/></a:p>'
          : type === 'sldNum' ? '<a:p><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="en-GB"/><a:t>‹#›</a:t></a:fld><a:endParaRPr lang="en-GB"/></a:p>'
            : type === 'pic' ? '<a:p><a:endParaRPr lang="en-GB"/></a:p>' : levels.map((line, level) => `<a:p><a:pPr lvl="${level}"/><a:r><a:rPr lang="en-GB"/><a:t>${line}</a:t></a:r></a:p>`).join('');
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${TITLES[type] || 'Placeholder'} ${id - 1}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${attributes}/></p:nvPr></p:nvSpPr><p:spPr>${frameXml(frame)}${geometry ? '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' : ''}</p:spPr><p:txBody><a:bodyPr${body.startsWith('<') ? `>${body}</a:bodyPr>` : `${body}/>`}${list ? `<a:lstStyle>${list}</a:lstStyle>` : '<a:lstStyle/>'}${words}</p:txBody></p:sp>`;
}
const footers = start => ['dt', 'ftr', 'sldNum'].map((type, index) => placeholderXml(start + index, type, { size: type === 'ftr' ? 'quarter' : type === 'dt' ? 'half' : 'quarter', idx: 10 + index })).join('');
const allLevels = make => Array.from({ length: 9 }, (_, level) => make(level)).join('');

const LAYOUTS = [
  { type: 'title', name: 'Title Slide' }, { type: 'obj', name: 'Title and Content' }, { type: 'secHead', name: 'Section Header' }, { type: 'twoObj', name: 'Two Content' }, { type: 'twoTxTwoObj', name: 'Comparison' }, { type: 'titleOnly', name: 'Title Only' }, { type: 'blank', name: 'Blank' },
  { type: 'objTx', name: 'Content with Caption' }, { type: 'picTx', name: 'Picture with Caption' }, { type: 'vertTx', name: 'Title and Vertical Text' }, { type: 'vertTitleAndTx', name: 'Vertical Title and Text' },
];

function headline(part, fallback) { return { ...fallback, ...part }; }
function openingShapes(design, which, defaults) {
  const spec = design[which] || {};
  const title = headline(spec.title, defaults.title);
  const subtitle = headline(spec.subtitle, defaults.subtitle);
  const box = item => [inch(item.x), inch(item.y), inch(item.w), inch(item.h)];
  const run = item => `<a:defRPr sz="${item.size * 100}"${item.bold === undefined ? '' : ` b="${item.bold ? 1 : 0}"`}>${item.color ? color(item.color) : ''}</a:defRPr>`;
  return placeholderXml(2, defaults.titleType, { frame: box(title), body: ` anchor="${title.anchor || 'b'}"`, list: `<a:lvl1pPr algn="${title.align}">${run(title)}</a:lvl1pPr>` })
    + placeholderXml(3, defaults.subtitleType, { idx: 1, frame: box(subtitle), body: ' anchor="t"', list: allLevels(level => `<a:lvl${level + 1}pPr marL="${defaults.subtitleType === 'subTitle' ? level * 457200 : level * 457200}" indent="0" algn="${subtitle.align}"><a:buNone/><a:defRPr sz="${Math.max(1400, (subtitle.size - level * 2) * 100)}">${subtitle.color ? color(subtitle.color) : defaults.subtitleColor}</a:defRPr></a:lvl${level + 1}pPr>`), text: defaults.subtitleType === 'body' ? '<a:p><a:pPr lvl="0"/><a:r><a:rPr lang="en-GB"/><a:t>Click to edit Master text styles</a:t></a:r></a:p>' : null })
    + footers(4);
}
function layoutShapes(type, design) {
  const title = (id, options = {}) => placeholderXml(id, 'title', options);
  const smaller = (sizes, rest = '') => allLevels(level => `<a:lvl${level + 1}pPr${rest}><a:defRPr sz="${sizes[Math.min(level, sizes.length - 1)] * 100}"/></a:lvl${level + 1}pPr>`);
  const caption = allLevels(level => `<a:lvl${level + 1}pPr marL="${level * 457200}" indent="0"><a:buNone/><a:defRPr sz="${[1600, 1400, 1200, 1000][Math.min(level, 3)]}"/></a:lvl${level + 1}pPr>`);
  const heading = allLevels(level => `<a:lvl${level + 1}pPr marL="${level * 457200}" indent="0"><a:buNone/><a:defRPr sz="${[2400, 2000, 1800, 1600][Math.min(level, 3)]}" b="1"/></a:lvl${level + 1}pPr>`);
  const one = '<a:p><a:pPr lvl="0"/><a:r><a:rPr lang="en-GB"/><a:t>Click to edit Master text styles</a:t></a:r></a:p>';
  switch (type) {
    case 'title': return openingShapes(design, 'opening', { titleType: 'ctrTitle', subtitleType: 'subTitle', subtitleColor: '', title: { x: 1.667, y: 1.227, w: 10, h: 2.611, align: 'ctr', anchor: 'b', size: 60 }, subtitle: { x: 1.667, y: 3.939, w: 10, h: 1.811, align: 'ctr', size: 24 } });
    case 'secHead': return openingShapes(design, 'section', { titleType: 'title', subtitleType: 'body', subtitleColor: color('tx1', '<a:lumMod val="65000"/><a:lumOff val="35000"/>'), title: { x: 0.91, y: 1.87, w: 11.5, h: 3.12, align: 'l', anchor: 'b', size: 60 }, subtitle: { x: 0.91, y: 5.02, w: 11.5, h: 1.64, align: 'l', size: 24 } });
    case 'obj': return title(2) + placeholderXml(3, 'obj', { idx: 1 }) + footers(4);
    case 'twoObj': return title(2) + placeholderXml(3, 'obj', { idx: 1, size: 'half', frame: [838200, 1825625, 5181600, 4351338] }) + placeholderXml(4, 'obj', { idx: 2, size: 'half', frame: [6172200, 1825625, 5181600, 4351338] }) + footers(5);
    case 'twoTxTwoObj': return title(2, { frame: [839788, 365125, 10515600, 1325563] }) + placeholderXml(3, 'body', { idx: 1, frame: [839788, 1681163, 5157787, 823912], body: ' anchor="b"', list: heading, text: one }) + placeholderXml(4, 'obj', { idx: 2, size: 'half', frame: [839788, 2505075, 5157787, 3684588] }) + placeholderXml(5, 'body', { idx: 3, size: 'quarter', frame: [6172200, 1681163, 5183188, 823912], body: ' anchor="b"', list: heading, text: one }) + placeholderXml(6, 'obj', { idx: 4, size: 'quarter', frame: [6172200, 2505075, 5183188, 3684588] }) + footers(7);
    case 'titleOnly': return title(2) + footers(3);
    case 'blank': return footers(2);
    case 'objTx': return title(2, { frame: [839788, 457200, 3932237, 1600200], body: ' anchor="b"', list: '<a:lvl1pPr><a:defRPr sz="3200"/></a:lvl1pPr>' }) + placeholderXml(3, 'obj', { idx: 1, frame: [5183188, 987425, 6172200, 4873625], list: smaller([28, 24, 20, 18]) }) + placeholderXml(4, 'body', { idx: 2, size: 'half', frame: [839788, 2057400, 3932237, 3811588], list: caption, text: one }) + footers(5);
    case 'picTx': return title(2, { frame: [839788, 457200, 3932237, 1600200], body: ' anchor="b"', list: '<a:lvl1pPr><a:defRPr sz="3200"/></a:lvl1pPr>' }) + placeholderXml(3, 'pic', { idx: 1, frame: [5183188, 987425, 6172200, 4873625], list: allLevels(level => `<a:lvl${level + 1}pPr marL="${level * 457200}" indent="0"><a:buNone/><a:defRPr sz="${[2800, 2400, 2000][Math.min(level, 2)]}"/></a:lvl${level + 1}pPr>`) }) + placeholderXml(4, 'body', { idx: 2, size: 'half', frame: [839788, 2057400, 3932237, 3811588], list: caption, text: one }) + footers(5);
    case 'vertTx': return title(2) + placeholderXml(3, 'body', { idx: 1, orient: 'vert', body: ' vert="eaVert"' }) + footers(4);
    default: return title(2, { orient: 'vert', frame: [8724900, 365125, 2628900, 5811838], body: ' vert="eaVert"' }) + placeholderXml(3, 'body', { idx: 1, orient: 'vert', frame: [838200, 365125, 7734300, 5811838], body: ' vert="eaVert"' }) + footers(4);
  }
}

function textStyles(design) {
  const { title = {}, body = {} } = design;
  const size = body.size || 28;
  const sizes = [size, size - 4, size - 8, size - 10, size - 10].map(value => Math.max(value, 14));
  const bullet = body.bullet ? `<a:buClr><a:schemeClr val="${body.bullet}"/></a:buClr>` : '';
  const face = kind => `<a:latin typeface="+${kind}-lt"/><a:ea typeface="+${kind}-ea"/><a:cs typeface="+${kind}-cs"/>`;
  const level = (index, inside) => `<a:lvl${index + 1}pPr marL="${228600 + index * 457200}" indent="-228600" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1">${inside}</a:lvl${index + 1}pPr>`;
  return `<p:txStyles><p:titleStyle><a:lvl1pPr algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPct val="0"/></a:spcBef><a:buNone/><a:defRPr sz="${(title.size || 44) * 100}"${title.bold ? ' b="1"' : ''} kern="1200">${color(title.color || 'tx1')}${face('mj')}</a:defRPr></a:lvl1pPr></p:titleStyle>
  <p:bodyStyle>${allLevels(index => level(index, `<a:lnSpc><a:spcPct val="${body.size && body.size < 26 ? 100 : 90}000"/></a:lnSpc><a:spcBef><a:spcPts val="${index ? 500 : 1000}"/></a:spcBef>${bullet}<a:buFont typeface="Arial" panose="020B0604020202020204" pitchFamily="34" charset="0"/><a:buChar char="•"/><a:defRPr sz="${(sizes[index] || sizes[4]) * 100}" kern="1200">${color('tx1')}${face('mn')}</a:defRPr>`))}</p:bodyStyle>
  <p:otherStyle><a:defPPr><a:defRPr lang="en-GB"/></a:defPPr>${allLevels(index => `<a:lvl${index + 1}pPr marL="${index * 457200}" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1800" kern="1200">${color('tx1')}${face('mn')}</a:defRPr></a:lvl${index + 1}pPr>`)}</p:otherStyle></p:txStyles>`;
}

const backgroundXml = () => '<p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>';
function decorate(deck, part, spec) {
  if (!spec) return;
  if (spec.background) {
    const data = part.root.child('p:cSld');
    data.remove('p:bg');
    data.place(element('p:bg', null, [element('p:bgPr', null, [fillNode(spec.background), element('a:effectLst')])]), ORDER.slideData);
  }
  const tree = deck.tree(part);
  const first = shapesIn(tree)[0];
  for (const [preset, x, y, w, h, fill, extra = {}] of spec.shapes || []) {
    const shape = createShape(deck, part, preset, { x: inch(x), y: inch(y), width: inch(w), height: inch(h), ...extra });
    setFill(part, shape, fill);
    setLine(part, shape, { fill: { kind: 'none' } });
    if (first) tree.insertBefore(first, shape);
  }
}

// Adds a master with its layouts and theme to a deck. Returns the master part.
export function addDesign(deck, design) {
  const pack = deck.package;
  const { width, height } = deck.slideSize;
  const themePart = pack.addXml(pack.nextName('/ppt/theme/theme', '.xml'), TYPE.theme, fragment(themeXml(design)));
  const map = design.dark ? 'bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2"' : 'bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2"';
  const titleBox = [838200, 365125, 10515600, 1325563];
  const small = align => `<a:lvl1pPr algn="${align}"><a:defRPr sz="1200">${color('tx1', '<a:lumMod val="65000"/><a:lumOff val="35000"/>')}</a:defRPr></a:lvl1pPr>`;
  const master = pack.addXml(pack.nextName('/ppt/slideMasters/slideMaster', '.xml'), TYPE.slideMaster, fragment(`<p:sldMaster ${NAMESPACES}><p:cSld>${backgroundXml()}<p:spTree>${TREE_HEAD}${placeholderXml(2, 'title', { frame: titleBox, geometry: true, body: ' vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0" anchor="ctr"' }).replace('anchor="ctr"/>', 'anchor="ctr"><a:normAutofit/></a:bodyPr>')}${placeholderXml(3, 'body', { idx: 1, frame: [838200, 1825625, 10515600, 4351338], geometry: true, body: ' vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"' }).replace('rtlCol="0"/>', 'rtlCol="0"><a:normAutofit/></a:bodyPr>')}${placeholderXml(4, 'dt', { idx: 2, size: 'half', frame: [838200, 6356350, 2743200, 365125], geometry: true, body: ' vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0" anchor="ctr"', list: small('l') })}${placeholderXml(5, 'ftr', { idx: 3, size: 'quarter', frame: [4038600, 6356350, 4114800, 365125], geometry: true, body: ' vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0" anchor="ctr"', list: small('ctr') })}${placeholderXml(6, 'sldNum', { idx: 4, size: 'quarter', frame: [8610600, 6356350, 2743200, 365125], geometry: true, body: ' vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0" anchor="ctr"', list: small('r') })}</p:spTree></p:cSld><p:clrMap ${map} accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst/>${textStyles(design)}</p:sldMaster>`));
  const presentation = deck.presentation;
  const masterList = presentation.ensure('p:sldMasterIdLst', ORDER.presentation);
  let nextId = 2147483648;
  for (const node of masterList.all('p:sldMasterId')) nextId = Math.max(nextId, node.number('id') + 1);
  for (const other of deck.masters) for (const node of other.root.descendants('p:sldLayoutId')) nextId = Math.max(nextId, node.number('id') + 1);
  masterList.append(element('p:sldMasterId', { id: nextId, 'r:id': deck.presentationPart.relate(master, REL.slideMaster) }));
  const layoutList = master.root.child('p:sldLayoutIdLst');
  for (const { type, name } of LAYOUTS) {
    nextId += 1;
    const layout = pack.addXml(pack.nextName('/ppt/slideLayouts/slideLayout', '.xml'), TYPE.slideLayout, fragment(`<p:sldLayout ${NAMESPACES} type="${type}" preserve="1"><p:cSld name="${name}"><p:spTree>${TREE_HEAD}${layoutShapes(type, design)}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`));
    layout.relate(master, REL.slideMaster);
    layoutList.append(element('p:sldLayoutId', { id: nextId, 'r:id': master.relate(layout, REL.slideLayout) }));
    if (type === 'title') decorate(deck, layout, design.opening);
    if (type === 'secHead') decorate(deck, layout, design.section);
  }
  master.relate(themePart, REL.theme);
  decorate(deck, master, design.master);
  deck.presentationPart.touch();
  // The measurements above are for a 13.33 by 7.5 inch slide.
  if (width !== WIDE.width || height !== WIDE.height) for (const part of [master, ...deck.layoutsOf(master)]) stretch(deck, part, width / WIDE.width, height / WIDE.height);
  return master;
}
function stretch(deck, part, scaleX, scaleY) {
  for (const shape of shapesIn(deck.tree(part))) {
    const node = shape.path('p:spPr/a:xfrm');
    if (!node) continue;
    const offset = node.child('a:off');
    const extent = node.child('a:ext');
    offset.set('x', Math.round(offset.number('x') * scaleX)); offset.set('y', Math.round(offset.number('y') * scaleY));
    extent.set('cx', Math.round(extent.number('cx') * scaleX)); extent.set('cy', Math.round(extent.number('cy') * scaleY));
  }
}

// Gives the whole deck (or some slides) another design.
export function applyDesign(deck, design, parts = null) {
  return deck.edit(`Design: ${design.name}`, () => {
    const all = !parts;
    const targets = parts || deck.slides.map(slide => slide.part);
    const old = new Set(targets.map(part => deck.masterOf(part)).filter(Boolean));
    const master = addDesign(deck, design);
    const layouts = deck.layoutsOf(master);
    for (const part of targets) {
      const current = deck.layoutOf(part);
      const type = current ? current.root.get('type', '') : 'obj';
      const name = current ? deck.layoutName(current) : '';
      const same = layouts.find(layout => layout.root.get('type') === type) || layouts.find(layout => deck.layoutName(layout) === name) || layouts[guessLayout(deck, part)];
      deck.applyLayout([part], same);
    }
    for (const part of old) if (all || !deck.slides.some(slide => deck.masterOf(slide.part) === part)) removeMaster(deck, part);
    return master;
  });
}
function guessLayout(deck, part) {
  const kinds = shapesIn(deck.tree(part)).map(placeholderOf).filter(Boolean).map(node => node.get('type', 'obj')).filter(type => !['dt', 'ftr', 'sldNum'].includes(type));
  const titles = kinds.filter(type => /[tT]itle$/.test(type) && type !== 'subTitle').length;
  if (kinds.includes('ctrTitle') || kinds.includes('subTitle')) return 0;
  const others = kinds.length - titles;
  if (!titles && !others) return 6;
  return others === 0 ? 5 : others === 1 ? 1 : 3;
}
export function removeMaster(deck, master) {
  if (deck.masters.length < 2 || deck.slides.some(slide => deck.masterOf(slide.part) === master)) return false;
  const list = deck.presentation.child('p:sldMasterIdLst');
  for (const node of [...list.all('p:sldMasterId')]) {
    if (deck.presentationPart.related(node.get('r:id')) !== master) continue;
    deck.presentationPart.unrelate(node.get('r:id'));
    node.detach();
  }
  const theme = master.relatedByType(REL.theme);
  for (const layout of deck.layoutsOf(master)) deck.package.removePart(layout);
  deck.package.removePart(master);
  if (theme && ![...deck.package.parts.values()].some(part => part.relationships.some(relation => relation.target === theme.name))) deck.package.removePart(theme);
  deck.presentationPart.touch();
  return true;
}

export function setThemeColors(deck, master, name, colors) {
  const theme = master.relatedByType(REL.theme);
  theme.root.child('a:themeElements').child('a:clrScheme').replaceWith(fragment(colorSchemeXml(name, colors)));
  theme.touch();
}
export function setThemeFonts(deck, master, name, fonts) {
  const theme = master.relatedByType(REL.theme);
  const scheme = theme.root.child('a:themeElements').child('a:fontScheme');
  scheme.set('name', name);
  [['a:majorFont', fonts[0]], ['a:minorFont', fonts[1]]].forEach(([tag, font]) => { const latin = scheme.child(tag).child('a:latin'); latin.set('typeface', font); latin.set('panose', null); });
  theme.touch();
}
export function readThemeColors(deck, master) {
  const scheme = deck.themeOf(master);
  return COLOR_NAMES.map(name => scheme.colors ? scheme.colors[name] : null);
}

// ---------------------------------------------------------------------------
// A new file
// ---------------------------------------------------------------------------
const xml = source => fragment(source);
// A presentation with nothing in it yet: no design, no slides.
export function emptyDeck({ size = WIDE, notes = { width: 6858000, height: 9144000 }, title = 'Presentation', defaultStyle = null } = {}) {
  const pack = new Package();
  const usual = allLevels(level => `<a:lvl${level + 1}pPr marL="${level * 457200}" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1800" kern="1200">${color('tx1')}<a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${level + 1}pPr>`);
  const presentation = pack.addXml('/ppt/presentation.xml', TYPE.presentation, xml(`<p:presentation ${NAMESPACES} saveSubsetFonts="1" autoCompressPictures="0"><p:sldMasterIdLst/><p:sldIdLst/><p:sldSz cx="${size.width}" cy="${size.height}"/><p:notesSz cx="${notes.width}" cy="${notes.height}"/><p:defaultTextStyle><a:defPPr><a:defRPr lang="en-GB"/></a:defPPr>${defaultStyle || usual}</p:defaultTextStyle></p:presentation>`));
  pack.root.relate(presentation, REL.officeDocument);
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const core = pack.addXml('/docProps/core.xml', TYPE.coreProperties, xml(`<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escapeHtml(title)}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`));
  pack.root.relate(core, REL.coreProperties);
  const application = pack.addXml('/docProps/app.xml', TYPE.extendedProperties, xml('<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Polymath Slides</Application></Properties>'));
  pack.root.relate(application, REL.extendedProperties);
  return new Deck(pack);
}
// The settings every presentation carries. They come after the masters.
export function addSettings(deck) {
  const { package: pack, presentationPart: presentation } = deck;
  const add = (name, type, relation, source) => presentation.relate(pack.addXml(name, type, xml(source)), relation);
  add('/ppt/presProps.xml', TYPE.presProps, REL.presProps, `<p:presentationPr ${NAMESPACES}/>`);
  add('/ppt/viewProps.xml', TYPE.viewProps, REL.viewProps, `<p:viewPr ${NAMESPACES}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`);
  add('/ppt/tableStyles.xml', TYPE.tableStyles, REL.tableStyles, `<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="${DEFAULT_TABLE_STYLE}"/>`);
}
export function newDeck({ design = DESIGNS[0], size = WIDE, title = 'Presentation' } = {}) {
  const deck = emptyDeck({ size, title });
  addDesign(deck, design);
  addSettings(deck);
  deck.settle();
  return deck;
}
export const layoutByType = (deck, type, master = deck.masters[0]) => deck.layoutsOf(master).find(layout => layout.root.get('type') === type) || deck.layoutsOf(master)[0];

// ---------------------------------------------------------------------------
// Notes pages
// ---------------------------------------------------------------------------
export function notesMasterOf(deck) {
  const existing = deck.presentationPart.relatedByType(REL.notesMaster);
  if (existing) return existing;
  const pack = deck.package;
  const theme = pack.addXml(pack.nextName('/ppt/theme/theme', '.xml'), TYPE.theme, fragment(themeXml(DESIGNS[0])));
  const { width, height } = deck.notesSize;
  const at = (x, y, w, h) => [Math.round(x * width), Math.round(y * height), Math.round(w * width), Math.round(h * height)];
  const slide = deck.slideSize;
  const imageHeight = Math.min(height * 0.3375, width * 0.8 * slide.height / slide.width);
  const imageWidth = imageHeight * slide.width / slide.height;
  const small = align => `<a:lvl1pPr algn="${align}"><a:defRPr sz="1200"/></a:lvl1pPr>`;
  const image = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr>${frameXml([Math.round((width - imageWidth) / 2), Math.round(height * 0.125), Math.round(imageWidth), Math.round(imageHeight)])}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln w="12700"><a:solidFill><a:prstClr val="black"/></a:solidFill></a:ln></p:spPr></p:sp>`;
  const master = pack.addXml(pack.nextName('/ppt/notesMasters/notesMaster', '.xml'), TYPE.notesMaster, fragment(`<p:notesMaster ${NAMESPACES}><p:cSld>${backgroundXml()}<p:spTree>${TREE_HEAD}${image}${placeholderXml(3, 'body', { size: 'quarter', idx: 3, frame: at(0.1, 0.481, 0.8, 0.394), geometry: true })}${placeholderXml(4, 'sldNum', { size: 'quarter', idx: 5, frame: at(0.566, 0.95, 0.433, 0.05), geometry: true, body: ' anchor="b"', list: small('r') })}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:notesStyle>${allLevels(level => `<a:lvl${level + 1}pPr marL="${level * 457200}" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1200" kern="1200">${color('tx1')}<a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${level + 1}pPr>`)}</p:notesStyle></p:notesMaster>`));
  master.relate(theme, REL.theme);
  const list = deck.presentation.ensure('p:notesMasterIdLst', ORDER.presentation);
  list.append(element('p:notesMasterId', { 'r:id': deck.presentationPart.relate(master, REL.notesMaster) }));
  deck.presentationPart.touch();
  return master;
}
export function createNotes(deck, slidePart) {
  const master = notesMasterOf(deck);
  const pack = deck.package;
  const notes = pack.addXml(pack.nextName('/ppt/notesSlides/notesSlide', '.xml'), TYPE.notesSlide, fragment(`<p:notes ${NAMESPACES}><p:cSld><p:spTree>${TREE_HEAD}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-GB"/></a:p></p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`));
  notes.relate(master, REL.notesMaster);
  notes.relate(slidePart, REL.slide);
  slidePart.relate(notes, REL.notesSlide);
  return notes;
}

// ---------------------------------------------------------------------------
// Starter presentations
// ---------------------------------------------------------------------------
export const STARTERS = [
  {
    id: 'lesson', name: 'Lesson', note: 'Goals, teaching, practice, answers', design: 'polymath',
    slides: [
      { layout: 'title', title: 'Topic of the lesson', subtitle: 'Primary 5 Science  |  Lesson 1' },
      { layout: 'obj', title: 'By the end of today', body: ['Explain the main idea in your own words', 'Use the key words correctly', 'Answer a structured question for full marks'] },
      { layout: 'twoObj', title: 'Let us find out', body: ['What do you already know?', 'What do you notice in the picture?'], second: ['Put a picture or diagram here'] },
      { layout: 'titleOnly', title: 'Key words', table: [['Key word', 'What it means', 'Used in a sentence'], ['', '', ''], ['', '', ''], ['', '', '']] },
      { layout: 'secHead', title: 'Your turn', subtitle: 'Try it on your own first, then compare with a partner.' },
      { layout: 'twoTxTwoObj', title: 'Practice', headings: ['Question', 'Answer'], body: ['Type the question here'], second: ['Type the model answer here'], notes: 'Animate the answer so that it appears on a click: choose the answer box, then Animations, then Fade.' },
      { layout: 'obj', title: 'What we learnt', body: ['One thing to remember', 'One mistake to avoid', 'Homework for next lesson'] },
    ],
  },
  {
    id: 'training', name: 'Training session', note: 'Agenda, demo, activity, next steps', design: 'boardroom',
    slides: [
      { layout: 'title', title: 'Working faster with AI', subtitle: 'Half-day session for your team' },
      { layout: 'obj', title: 'What we will cover', body: ['Where AI helps in your daily work', 'Live demonstration on real tasks', 'Hands-on practice in pairs', 'Keeping company data safe'] },
      { layout: 'titleOnly', title: 'How the session runs', steps: ['Learn', 'Watch', 'Try', 'Share'] },
      { layout: 'twoTxTwoObj', title: 'Before and after', headings: ['Today', 'With AI'], body: ['How the task is done now', 'How long it takes'], second: ['How the task could be done', 'What people still check'] },
      { layout: 'secHead', title: 'Your turn', subtitle: 'Pick one task you do every week.' },
      { layout: 'obj', title: 'Next steps', body: ['Choose one task to change this week', 'Share what worked with the team', 'Questions: add your contact here'] },
    ],
  },
  {
    id: 'proposal', name: 'Proposal', note: 'Problem, plan, price, timeline', design: 'editorial',
    slides: [
      { layout: 'title', title: 'A clear, short promise', subtitle: 'Prepared for the client  |  Month and year' },
      { layout: 'obj', title: 'The problem today', body: ['What is happening', 'What it costs', 'Why it matters now'] },
      { layout: 'twoObj', title: 'What we propose', body: ['What we will do', 'What you will have at the end'], second: ['What we need from you'] },
      { layout: 'titleOnly', title: 'Timeline', steps: ['Plan', 'Build', 'Test', 'Launch'] },
      { layout: 'titleOnly', title: 'Price', table: [['Item', 'What is included', 'Price'], ['', '', ''], ['', '', ''], ['Total', '', '']] },
      { layout: 'obj', title: 'To go ahead', body: ['Agree the scope', 'Sign and return', 'We start on the date you choose'] },
    ],
  },
];
export function newFromStarter(starter, options = {}) {
  const deck = newDeck({ design: designById(starter.design), title: starter.name, ...options });
  deck.edit('New presentation', () => {
    starter.slides.forEach((spec, index) => {
      const part = deck.addSlide(layoutByType(deck, spec.layout), index);
      const bodies = shapesIn(deck.tree(part)).filter(shape => placeholderOf(shape));
      const isTitle = shape => /itle$/.test(placeholderOf(shape).get('type', '')) && placeholderOf(shape).get('type') !== 'subTitle';
      const title = bodies.find(isTitle);
      if (title && spec.title) setBodyText(title.child('p:txBody'), spec.title);
      const rest = bodies.filter(shape => !isTitle(shape));
      const texts = spec.headings ? [spec.headings[0], spec.body.join('\n'), spec.headings[1], spec.second.join('\n')] : [spec.subtitle || (spec.body ? spec.body.join('\n') : ''), spec.second ? spec.second.join('\n') : ''];
      rest.forEach((shape, position) => { if (texts[position]) setBodyText(shape.child('p:txBody'), texts[position]); });
      if (spec.table) {
        const table = createTable(spec.table.length, spec.table[0].length, 10515600, { rowHeight: 640080 });
        const frame = createGraphicFrame(deck, part, { x: 838200, y: 1825625, width: 10515600, height: 640080 * spec.table.length }, 'Table', 'http://schemas.openxmlformats.org/drawingml/2006/table', table);
        frame.descendant('a:tbl').all('a:tr').forEach((row, r) => row.all('a:tc').forEach((cell, c) => { if (spec.table[r][c]) setBodyText(cell.child('a:txBody'), spec.table[r][c]); }));
      }
      if (spec.steps) {
        const each = 2400300;
        const gap = Math.round((10515600 - each * spec.steps.length) / (spec.steps.length - 1));
        spec.steps.forEach((step, position) => { const shape = createShape(deck, part, 'homePlate', { x: 838200 + position * (each + gap), y: 2743200, width: each, height: 1097280 }, { text: step, adjustments: { adj: 28000 } }); setFill(part, shape, solid('accent1')); setLine(part, shape, { fill: { kind: 'none' } }); });
      }
      if (spec.notes) deck.setNotes(part, spec.notes, createNotes);
      part.touch();
    });
  });
  deck.settle();
  return deck;
}
export { textElement, shapeHolder, newGuid };
