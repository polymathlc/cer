// Polymath Slides: charts.
//
// Charts in a deck are data plus instructions; there is no picture of them in the
// file. This reads the instructions, draws the chart as SVG, makes new charts, and
// changes the numbers in existing ones without disturbing how they look.

import { element, fragment, textElement } from './xml.mjs';
import { REL, TYPE } from './opc.mjs';
import { SvgPainter, svgElement, strokeAttributes } from './paint.mjs';
import { rgbToHex, rgbToHsl, hslToRgb } from './color.mjs';
import { fontStack } from './fonts.mjs';
import { pointsToPixels, clamp, round, degrees } from './units.mjs';
import { buildWorkbook, columnName } from './workbook.mjs';

const PLOT_TYPES = {
  'c:barChart': 'bar', 'c:bar3DChart': 'bar', 'c:lineChart': 'line', 'c:line3DChart': 'line', 'c:pieChart': 'pie', 'c:pie3DChart': 'pie', 'c:ofPieChart': 'pie', 'c:doughnutChart': 'doughnut',
  'c:areaChart': 'area', 'c:area3DChart': 'area', 'c:scatterChart': 'scatter', 'c:bubbleChart': 'bubble', 'c:radarChart': 'radar', 'c:stockChart': 'line',
};
const value = (node, name, fallback = null) => { const child = node ? node.child(name) : null; return child ? child.get('val', fallback) : fallback; };
const amount = (node, name, fallback = null) => { const child = node ? node.child(name) : null; return child && child.has('val') ? child.number('val') : fallback; };
const isOn = (node, name, fallback = false) => { const child = node ? node.child(name) : null; return child ? child.flag('val', true) : fallback; };

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function formatNumber(input, code = 'General') {
  if (input === null || input === undefined || Number.isNaN(input)) return '';
  if (typeof input !== 'number') return String(input);
  let format = String(code || 'General').split(';')[input < 0 && String(code).includes(';') ? 1 : 0];
  const negativeSection = input < 0 && String(code).includes(';');
  format = format.replace(/\[[^\]]*\]/g, '').replace(/_./g, '').replace(/\*./g, '');
  if (/general/i.test(format) || format === '') {
    const rounded = Math.abs(input) >= 1e15 || (Math.abs(input) < 1e-9 && input !== 0) ? input.toExponential(2) : String(Math.round(input * 1e10) / 1e10);
    return rounded;
  }
  if (/[ymdhs]/i.test(format.replace(/"[^"]*"/g, '')) && !/[0#]/.test(format)) return formatDate(input, format);
  const literal = format.replace(/"([^"]*)"/g, (whole, text) => text.replace(/[0#.,%]/g, character => `\\${character}`));
  const match = /((?:\\.|[^0#\\])*)([0#][0#,.]*)((?:.|\n)*)/.exec(literal);
  if (!match) return literal.replace(/\\/g, '');
  const percent = /%/.test(literal.replace(/\\%/g, ''));
  const core = match[2];
  const decimals = core.includes('.') ? core.split('.')[1].replace(/[^0#]/g, '') : '';
  const thousands = /,(?=[0#])/.test(core);
  const scaledDown = /,+$/.exec(core.split('.')[0]);
  let magnitude = Math.abs(input) * (percent ? 100 : 1);
  if (scaledDown) magnitude /= 1000 ** scaledDown[0].length;
  let text = magnitude.toFixed(decimals.length);
  const optional = /#*$/.exec(decimals)[0].length;
  if (optional) text = text.replace(new RegExp(`0{1,${optional}}$`), '').replace(/\.$/, '');
  const minimum = core.split('.')[0].replace(/[^0]/g, '').length;
  let [whole, fraction] = text.split('.');
  whole = whole.padStart(minimum, '0');
  if (thousands) whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const clean = part => part.replace(/\\(.)/g, '$1');
  return `${input < 0 && !negativeSection ? '-' : ''}${clean(match[1])}${whole}${fraction ? '.' + fraction : ''}${clean(match[3])}`;
}
function formatDate(serial, format) {
  const date = new Date(Math.round((serial - 25569) * 86400000));
  const two = number => String(number).padStart(2, '0');
  return format.replace(/\\(.)|"([^"]*)"|yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|AM\/PM/gi, (token, escaped, quoted) => {
    if (escaped !== undefined) return escaped;
    if (quoted !== undefined) return quoted;
    switch (token.toLowerCase()) {
      case 'yyyy': return date.getUTCFullYear();
      case 'yy': return two(date.getUTCFullYear() % 100);
      case 'mmmm': return MONTHS[date.getUTCMonth()];
      case 'mmm': return MONTHS[date.getUTCMonth()].slice(0, 3);
      case 'mm': return two(date.getUTCMonth() + 1);
      case 'm': return date.getUTCMonth() + 1;
      case 'dddd': return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][date.getUTCDay()];
      case 'ddd': return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getUTCDay()];
      case 'dd': return two(date.getUTCDate());
      case 'd': return date.getUTCDate();
      case 'hh': return two(date.getUTCHours());
      case 'h': return date.getUTCHours();
      case 'ss': return two(date.getUTCSeconds());
      case 's': return date.getUTCSeconds();
      default: return date.getUTCHours() < 12 ? 'AM' : 'PM';
    }
  });
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------
function readPoints(node) {
  if (!node) return { values: [], format: null };
  const holder = node.firstOf(['c:numRef', 'c:strRef', 'c:multiLvlStrRef']) || node;
  const cache = holder.firstOf(['c:numCache', 'c:strCache', 'c:multiLvlStrCache', 'c:numLit', 'c:strLit']);
  const formula = holder.child('c:f') ? holder.child('c:f').textContent : null;
  if (!cache) return { values: [], format: null, formula };
  const numeric = cache.name === 'c:numCache' || cache.name === 'c:numLit';
  const count = amount(cache, 'c:ptCount', 0);
  const values = new Array(Math.min(count, 20000)).fill(null);
  const level = cache.name === 'c:multiLvlStrCache' ? cache.child('c:lvl') || cache : cache;
  for (const point of level.all('c:pt')) {
    const text = point.child('c:v') ? point.child('c:v').textContent : '';
    const number = Number(text);
    values[point.number('idx')] = numeric ? (text === '' || Number.isNaN(number) ? null : number) : text;
  }
  const format = cache.child('c:formatCode') ? cache.child('c:formatCode').textContent : null;
  return { values, format, numeric, formula };
}

export class ChartModel {
  constructor(part, context) {
    this.part = part;
    this.context = context;
    this.root = part.root;
    this.chart = this.root.child('c:chart');
    this.plotArea = this.chart ? this.chart.child('c:plotArea') : null;
    this.baseText = this.readText(this.root.child('c:txPr'), { size: 10, bold: false, italic: false, color: context ? context.colors.schemeColor('tx1') : null, font: context ? context.theme.minorFont.lt : 'Calibri', rotation: null });
    // Chart styles 3 to 8 of every eight use one accent in shades; 1 is greys.
    const alternate = this.root.child('mc:AlternateContent');
    const modern = alternate ? alternate.descendant('c14:style') : null;
    const styleNumber = modern ? modern.number('val', 102) - 100 : amount(this.root, 'c:style', 2);
    this.paletteRow = ((styleNumber - 1) % 8 + 8) % 8;
    this.seriesTotal = this.plotArea ? [...this.plotArea.descendants('c:ser')].length : 0;
    this.plots = [];
    this.axes = new Map();
    let colourIndex = 0;
    for (const node of this.plotArea ? this.plotArea.elements : []) {
      if (PLOT_TYPES[node.name]) {
        const plot = this.readPlot(node, colourIndex);
        colourIndex += plot.series.length;
        this.plots.push(plot);
      } else if (['c:catAx', 'c:valAx', 'c:dateAx', 'c:serAx'].includes(node.name)) {
        const axis = this.readAxis(node);
        this.axes.set(axis.id, axis);
      }
    }
  }

  readText(node, base) {
    const style = { ...base };
    if (!node) return style;
    const body = node.child('a:bodyPr');
    if (body && body.has('rot')) style.rotation = degrees(body.number('rot'));
    const defaults = node.path('a:p/a:pPr/a:defRPr');
    if (defaults) this.applyRun(style, defaults);
    return style;
  }
  applyRun(style, node) {
    if (node.has('sz')) style.size = node.number('sz') / 100;
    if (node.has('b')) style.bold = node.flag('b');
    if (node.has('i')) style.italic = node.flag('i');
    const fill = node.child('a:solidFill');
    if (fill && this.context) style.color = this.context.colors.resolve(fill) || style.color;
    const latin = node.child('a:latin');
    if (latin && this.context) style.font = this.context.theme.font(latin.get('typeface')) || style.font;
    return style;
  }
  readTitle(holder, base) {
    const node = holder ? holder.child('c:title') : null;
    if (!node) return null;
    const style = this.readText(node.child('c:txPr'), { ...base });
    const rich = node.path('c:tx/c:rich');
    let text = null;
    if (rich) {
      const first = rich.path('a:p/a:pPr/a:defRPr');
      if (first) this.applyRun(style, first);
      const body = rich.child('a:bodyPr');
      if (body && body.has('rot')) style.rotation = degrees(body.number('rot'));
      const run = rich.descendant('a:r');
      if (run && run.child('a:rPr')) this.applyRun(style, run.child('a:rPr'));
      text = rich.all('a:p').map(paragraph => paragraph.elements.map(item => (item.name === 'a:br' ? '\n' : item.child('a:t') ? item.child('a:t').textContent : '')).join('')).join('\n');
    } else if (node.path('c:tx/c:strRef')) text = readPoints(node.child('c:tx')).values.join(' ');
    return { text, style, layout: readLayout(node), overlay: isOn(node, 'c:overlay') };
  }

  readPlot(node, colourStart) {
    const type = PLOT_TYPES[node.name];
    const plot = {
      node, type, horizontal: value(node, 'c:barDir') === 'bar', grouping: value(node, 'c:grouping', type === 'bar' ? 'clustered' : 'standard'), varyColors: isOn(node, 'c:varyColors', false),
      gap: amount(node, 'c:gapWidth', 150), overlap: amount(node, 'c:overlap', 0), hole: amount(node, 'c:holeSize', 50), firstAngle: amount(node, 'c:firstSliceAng', 0),
      scatterStyle: value(node, 'c:scatterStyle', 'lineMarker'), radarStyle: value(node, 'c:radarStyle', 'marker'), bubbleScale: amount(node, 'c:bubbleScale', 100),
      axisIds: node.all('c:axId').map(item => item.get('val')), labels: this.readLabels(node.child('c:dLbls'), null), showMarkers: isOn(node, 'c:marker', type !== 'line'), highLow: Boolean(node.child('c:hiLowLines')),
    };
    if (plot.grouping === 'stacked' || plot.grouping === 'percentStacked') plot.overlap = node.child('c:overlap') ? plot.overlap : 100;
    plot.series = node.all('c:ser').map((series, index) => this.readSeries(series, plot, colourStart + index));
    return plot;
  }

  accent(index, total = this.seriesTotal) {
    const { colors } = this.context;
    if (this.paletteRow !== 1) {
      const base = colors.schemeColor(this.paletteRow === 0 ? 'dk1' : `accent${this.paletteRow - 1}`);
      const change = ((index + 1) / (total + 1)) * 1.4 - 0.7;
      const hsl = rgbToHsl(base);
      hsl.l = change < 0 ? hsl.l * (1 + change) : hsl.l * (1 - change) + change;
      return { ...hslToRgb(hsl), a: 1 };
    }
    const base = colors.schemeColor(`accent${(index % 6) + 1}`);
    const cycle = Math.floor(index / 6);
    if (!cycle) return base;
    const factor = cycle % 2 ? 0.6 : 1.3;
    return { r: clamp(base.r * factor, 0, 255), g: clamp(base.g * factor, 0, 255), b: clamp(base.b * factor, 0, 255), a: 1 };
  }

  readSeries(node, plot, position) {
    const index = amount(node, 'c:idx', position);
    const isXY = plot.type === 'scatter' || plot.type === 'bubble';
    const names = readPoints(node.child('c:tx')).values;
    const literal = node.child('c:tx') && node.child('c:tx').child('c:v');
    const categories = readPoints(node.child(isXY ? 'c:xVal' : 'c:cat'));
    const values = readPoints(node.child(isXY ? 'c:yVal' : 'c:val'));
    const properties = node.child('c:spPr');
    const colour = this.accent(index);
    const lineLike = plot.type === 'line' || plot.type === 'scatter' || (plot.type === 'radar' && plot.radarStyle !== 'filled');
    const series = {
      node, index, order: amount(node, 'c:order', position), name: literal ? literal.textContent : names.length ? names.join(' ') : `Series ${position + 1}`,
      categories: categories.values, categoryFormat: categories.format, categoriesNumeric: Boolean(categories.numeric), values: values.values, format: values.format, colour,
      sizes: readPoints(node.child('c:bubbleSize')).values, explosion: amount(node, 'c:explosion', 0), smooth: isOn(node, 'c:smooth', false),
      fill: this.readFill(properties) || { kind: 'solid', color: colour }, line: this.readLine(properties, lineLike ? { kind: 'solid', color: colour } : { kind: 'none' }, lineLike ? 3 : 1),
      points: new Map(), labels: this.readLabels(node.child('c:dLbls'), plot.labels), trend: node.all('c:trendline').map(item => ({ type: value(item, 'c:trendlineType', 'linear'), line: this.readLine(item.child('c:spPr'), { kind: 'solid', color: colour }, 1.5) })),
    };
    const marker = node.child('c:marker');
    const symbol = marker ? value(marker, 'c:symbol', null) : null;
    const automatic = ['circle', 'square', 'diamond', 'triangle', 'x', 'star'][index % 6];
    series.marker = {
      symbol: symbol === 'auto' || symbol === null ? (plot.type === 'line' && !plot.showMarkers && !marker ? 'none' : automatic) : symbol,
      size: marker ? amount(marker, 'c:size', 5) : 5,
      fill: (marker && this.readFill(marker.child('c:spPr'))) || { kind: 'solid', color: colour },
      line: this.readLine(marker ? marker.child('c:spPr') : null, { kind: 'solid', color: colour }, 1),
    };
    if (plot.type === 'radar' && plot.radarStyle !== 'marker' && !marker) series.marker.symbol = 'none';
    for (const point of node.all('c:dPt')) {
      const look = point.child('c:spPr');
      series.points.set(amount(point, 'c:idx', 0), {
        fill: this.readFill(look), line: look && look.child('a:ln') ? this.readLine(look, { kind: 'none' }, 1) : null, explosion: amount(point, 'c:explosion', null),
        markerFill: point.child('c:marker') ? this.readFill(point.child('c:marker').child('c:spPr')) : null,
      });
    }
    return series;
  }
  readFill(properties) {
    const node = properties ? properties.firstOf(['a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill']) : null;
    return node ? this.context.readFill(node, this.part) : null;
  }
  readLine(properties, fallbackFill, fallbackWidth) {
    const node = properties ? properties.child('a:ln') : null;
    const line = this.context.readLine(node ? [{ node, part: this.part, colors: this.context.colors }] : []);
    if (!node || !node.firstOf(['a:noFill', 'a:solidFill', 'a:gradFill', 'a:pattFill'])) line.fill = fallbackFill;
    if (!node || !node.has('w')) line.width = fallbackWidth;
    return line;
  }
  readLabels(node, inherited) {
    if (!node) return inherited;
    if (isOn(node, 'c:delete')) return null;
    const labels = {
      value: isOn(node, 'c:showVal'), category: isOn(node, 'c:showCatName'), series: isOn(node, 'c:showSerName'), percent: isOn(node, 'c:showPercent'), size: isOn(node, 'c:showBubbleSize'),
      position: value(node, 'c:dLblPos'), format: node.child('c:numFmt') && !node.child('c:numFmt').flag('sourceLinked') ? node.child('c:numFmt').get('formatCode') : null,
      separator: node.child('c:separator') ? node.child('c:separator').textContent : ', ', style: this.readText(node.child('c:txPr'), this.baseText), fill: this.readFill(node.child('c:spPr')), single: new Map(),
    };
    for (const item of node.all('c:dLbl')) {
      const at = amount(item, 'c:idx', 0);
      if (isOn(item, 'c:delete')) { labels.single.set(at, null); continue; }
      const own = this.readLabels({ ...item, child: name => item.child(name) || (name === 'c:txPr' ? node.child(name) : null), all: () => [] }, labels);
      const rich = item.path('c:tx/c:rich');
      if (own && rich) own.text = rich.all('a:p').map(paragraph => paragraph.elements.map(run => (run.child('a:t') ? run.child('a:t').textContent : '')).join('')).join('\n');
      labels.single.set(at, own);
    }
    return labels.value || labels.category || labels.series || labels.percent || labels.size || labels.single.size ? labels : null;
  }

  readAxis(node) {
    const scaling = node.child('c:scaling');
    const gridlines = node.child('c:majorGridlines');
    const minor = node.child('c:minorGridlines');
    const grey = { kind: 'solid', color: { r: 134, g: 134, b: 134, a: 1 } };
    const labels = value(node, 'c:tickLblPos', 'nextTo');
    return {
      node, id: value(node, 'c:axId'), crossId: value(node, 'c:crossAx'), kind: node.name === 'c:valAx' ? 'value' : node.name === 'c:dateAx' ? 'date' : 'category', position: value(node, 'c:axPos', 'l'), hidden: isOn(node, 'c:delete'),
      minimum: amount(scaling, 'c:min'), maximum: amount(scaling, 'c:max'), log: amount(scaling, 'c:logBase'), reversed: value(scaling, 'c:orientation') === 'maxMin', step: amount(node, 'c:majorUnit'),
      format: node.child('c:numFmt') ? node.child('c:numFmt').get('formatCode', 'General') : 'General', linked: node.child('c:numFmt') ? node.child('c:numFmt').flag('sourceLinked') : true,
      grid: gridlines ? this.readLine(gridlines.child('c:spPr'), grey, 1) : null, minorGrid: minor ? this.readLine(minor.child('c:spPr'), grey, 0.5) : null,
      line: this.readLine(node.child('c:spPr'), grey, 1),
      labels, style: this.readText(node.child('c:txPr'), this.baseText), title: this.readTitle(node, { ...this.baseText, bold: true }), crosses: value(node, 'c:crosses', 'autoZero'), crossesAt: amount(node, 'c:crossesAt'),
      between: value(node, 'c:crossBetween', 'between') === 'between', tick: value(node, 'c:majorTickMark', 'out'), skip: amount(node, 'c:tickLblSkip'),
    };
  }

  get title() {
    if (!this.chart) return null;
    const title = this.readTitle(this.chart, { ...this.baseText, size: this.baseText.size * 1.2, bold: true });
    if (title && title.text === null) {
      const only = this.plots.length === 1 && this.plots[0].series.length === 1 ? this.plots[0].series[0] : null;
      title.text = only ? only.name : 'Chart Title';
    }
    if (!title && !isOn(this.chart, 'c:autoTitleDeleted') && this.plots.length === 1 && this.plots[0].series.length === 1 && ['pie', 'doughnut'].includes(this.plots[0].type)) {
      return { text: this.plots[0].series[0].name, style: { ...this.baseText, size: this.baseText.size * 1.2, bold: true }, layout: null, overlay: false };
    }
    return title;
  }
  get legend() {
    const node = this.chart ? this.chart.child('c:legend') : null;
    if (!node) return null;
    return { position: value(node, 'c:legendPos', 'r'), overlay: isOn(node, 'c:overlay'), layout: readLayout(node), style: this.readText(node.child('c:txPr'), this.baseText), removed: new Set(node.all('c:legendEntry').filter(item => isOn(item, 'c:delete')).map(item => amount(item, 'c:idx', 0))) };
  }
  // Rows for the data grid: a heading row, then a row for each category.
  get table() {
    const series = this.plots.flatMap(plot => plot.series);
    const isXY = this.plots.some(plot => plot.type === 'scatter' || plot.type === 'bubble');
    const longest = Math.max(0, ...series.map(item => Math.max(item.values.length, item.categories.length)));
    const source = series.find(item => item.categories.length) || { categories: [], categoryFormat: null };
    const rows = [['', ...series.map(item => item.name)]];
    for (let index = 0; index < longest; index += 1) {
      const category = source.categories[index];
      const shown = category === null || category === undefined ? (isXY ? index + 1 : '') : !isXY && typeof category === 'number' && source.categoryFormat && /[ymd]/i.test(source.categoryFormat) ? formatNumber(category, source.categoryFormat) : category;
      rows.push([shown, ...series.map(item => (item.values[index] === undefined ? null : item.values[index]))]);
    }
    return rows;
  }
  get kind() {
    const [plot] = this.plots;
    if (!plot) return null;
    if (plot.type === 'bar') return `${plot.horizontal ? 'bar' : 'column'}${plot.grouping === 'stacked' ? '-stacked' : plot.grouping === 'percentStacked' ? '-percent' : ''}`;
    if (plot.type === 'line') return plot.series.some(series => series.marker.symbol !== 'none') ? 'line-markers' : 'line';
    if (plot.type === 'area') return plot.grouping === 'stacked' ? 'area-stacked' : 'area';
    if (plot.type === 'scatter') return plot.series.every(series => series.line.fill.kind === 'none') ? 'scatter' : 'scatter-lines';
    return plot.type;
  }
}

function readLayout(node) {
  const manual = node ? node.path('c:layout/c:manualLayout') : null;
  if (!manual) return null;
  return { x: amount(manual, 'c:x'), y: amount(manual, 'c:y'), width: amount(manual, 'c:w'), height: amount(manual, 'c:h'), edgeX: value(manual, 'c:xMode') === 'edge', edgeY: value(manual, 'c:yMode') === 'edge', inner: value(manual, 'c:layoutTarget') === 'inner' };
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------
let measuringContext = null;
function measureText(text, style) {
  if (!measuringContext) measuringContext = document.createElement('canvas').getContext('2d');
  measuringContext.font = `${style.italic ? 'italic ' : ''}${style.bold ? '700 ' : ''}${pointsToPixels(style.size)}px ${fontStack(style.font)}`;
  return measuringContext.measureText(text).width;
}
const lineHeight = style => pointsToPixels(style.size) * 1.2;

export function renderChart(part, width, height, context, { media = null } = {}) {
  const model = new ChartModel(part, context);
  return new ChartDrawing(model, width, height, media).draw();
}

class ChartDrawing {
  constructor(model, width, height, media) {
    this.model = model;
    this.width = width;
    this.height = height;
    this.painter = new SvgPainter(media);
    this.svg = svgElement('svg', { class: 'chart', width: round(width), height: round(height), viewBox: `0 0 ${round(width)} ${round(height)}`, style: 'position:absolute;left:0;top:0;overflow:visible' });
  }
  add(node) { this.svg.appendChild(node); return node; }
  shape(name, attributes, fill, line, box = null) {
    const paint = this.painter.paint(fill, box ? box.width : this.width, box ? box.height : this.height);
    const stroke = line ? strokeAttributes(this.painter, line, this.width, this.height) : { stroke: 'none' };
    return this.add(svgElement(name, { ...attributes, fill: paint.paint, 'fill-opacity': paint.opacity < 1 ? round(paint.opacity, 3) : null, ...stroke }));
  }
  path(d, line) { return this.add(svgElement('path', { d, fill: 'none', ...strokeAttributes(this.painter, line, this.width, this.height) })); }
  text(content, x, y, style, { anchor = 'middle', rotation = 0, baseline = 'middle' } = {}) {
    const lines = String(content).split('\n');
    const size = pointsToPixels(style.size);
    const node = svgElement('text', {
      x: round(x), y: round(y), 'text-anchor': anchor, 'font-size': round(size), 'font-family': fontStack(style.font), 'font-weight': style.bold ? 700 : null, 'font-style': style.italic ? 'italic' : null,
      fill: style.color ? '#' + rgbToHex(style.color) : '#000', transform: rotation ? `rotate(${rotation} ${round(x)} ${round(y)})` : null,
    });
    const first = baseline === 'middle' ? 0.35 - (lines.length - 1) * 0.6 : baseline === 'top' ? 0.9 : 0;
    lines.forEach((line, index) => {
      const span = svgElement('tspan', { x: round(x), dy: index ? '1.2em' : `${first}em` });
      span.textContent = line;
      node.appendChild(span);
    });
    return this.add(node);
  }

  draw() {
    const { model } = this;
    const space = model.root.child('c:spPr');
    const background = model.readFill(space);
    if (background && background.kind !== 'none') this.shape('rect', { x: 0, y: 0, width: this.width, height: this.height }, background, null);
    const border = space && space.child('a:ln') ? model.readLine(space, { kind: 'none' }, 1) : null;
    if (border && border.fill.kind !== 'none') this.shape('rect', { x: 0, y: 0, width: this.width, height: this.height }, { kind: 'none' }, border);

    const padding = Math.max(6, Math.min(this.width, this.height) * 0.02);
    const area = { left: padding, top: padding, right: this.width - padding, bottom: this.height - padding };
    const { title, legend } = model;
    if (title && title.text) {
      const lines = this.wrap(title.text, title.style, this.width * 0.9);
      const block = lines.length * lineHeight(title.style);
      const x = title.layout && title.layout.x !== null ? title.layout.x * this.width + Math.max(...lines.map(line => measureText(line, title.style))) / 2 : this.width / 2;
      const y = title.layout && title.layout.y !== null ? title.layout.y * this.height + block / 2 : area.top + block / 2;
      this.text(lines.join('\n'), x, y, title.style);
      if (!title.overlay) area.top = Math.max(area.top, (title.layout && title.layout.y !== null ? y + block / 2 : area.top + block) + padding);
    }
    if (legend) this.drawLegend(legend, area, padding);
    const layout = readLayout(model.plotArea);
    const round_ = model.plots.length && ['pie', 'doughnut', 'radar'].includes(model.plots[0].type);
    if (!model.plots.length) this.text('This chart type cannot be shown here yet', this.width / 2, this.height / 2, { ...model.baseText, size: 12 });
    else if (round_) {
      const box = layout && layout.width ? { left: layout.x * this.width, top: layout.y * this.height, right: (layout.x + layout.width) * this.width, bottom: (layout.y + layout.height) * this.height } : area;
      if (model.plots[0].type === 'radar') this.drawRadar(model.plots[0], box); else this.drawPie(model.plots[0], box);
    } else this.drawAxesAndPlots(area, layout);
    if (this.painter.hasDefinitions()) this.svg.insertBefore(this.painter.defs, this.svg.firstChild);
    return this.svg;
  }

  wrap(text, style, limit) {
    const output = [];
    for (const paragraph of text.split('\n')) {
      let line = '';
      for (const word of paragraph.split(' ')) {
        const longer = line ? `${line} ${word}` : word;
        if (line && measureText(longer, style) > limit) { output.push(line); line = word; } else line = longer;
      }
      output.push(line);
    }
    return output;
  }

  legendEntries() {
    const { plots } = this.model;
    const entries = [];
    if (plots.length === 1 && (['pie', 'doughnut'].includes(plots[0].type) || (plots[0].varyColors && plots[0].series.length === 1 && plots[0].type === 'bar'))) {
      const [series] = plots[0].series;
      if (!series) return entries;
      series.values.forEach((_, index) => entries.push({ label: this.categoryLabel(series, index), fill: this.pointFill(plots[0], series, index), kind: 'box' }));
      return entries;
    }
    for (const plot of plots) {
      const list = plot.type === 'bar' && plot.horizontal && plot.grouping === 'clustered' ? plot.series.slice().reverse() : plot.series;
      for (const series of list) entries.push({ label: series.name, fill: series.fill, line: series.line, marker: series.marker, kind: ['line', 'scatter'].includes(plot.type) || (plot.type === 'radar' && plot.radarStyle !== 'filled') ? 'line' : 'box', index: series.order });
    }
    return entries;
  }
  drawLegend(legend, area, padding) {
    const entries = this.legendEntries().filter((entry, index) => !legend.removed.has(entry.index === undefined ? index : entry.index));
    if (!entries.length) return;
    const { style } = legend;
    const row = lineHeight(style) * 1.15;
    const size = pointsToPixels(style.size);
    const widths = entries.map(entry => measureText(entry.label, style) + size * (entry.kind === 'line' ? 2.6 : 1.4));
    const vertical = legend.position === 'r' || legend.position === 'l' || legend.position === 'tr';
    let x;
    let y;
    const drawEntry = (entry, left, middle) => {
      if (entry.kind === 'line') {
        if (entry.line.fill.kind !== 'none') this.path(`M${round(left)} ${round(middle)}H${round(left + size * 2)}`, { ...entry.line, width: Math.min(entry.line.width, 4) });
        this.marker(entry.marker, left + size, middle);
        this.text(entry.label, left + size * 2.4, middle, style, { anchor: 'start' });
      } else {
        this.shape('rect', { x: round(left), y: round(middle - size * 0.36), width: round(size * 0.72), height: round(size * 0.72) }, entry.fill, null, { width: size, height: size });
        this.text(entry.label, left + size, middle, style, { anchor: 'start' });
      }
    };
    if (vertical) {
      const blockWidth = Math.min(Math.max(...widths), this.width * 0.45);
      const blockHeight = row * entries.length;
      x = legend.layout && legend.layout.x !== null ? legend.layout.x * this.width : legend.position === 'l' ? area.left : area.right - blockWidth;
      y = legend.layout && legend.layout.y !== null ? legend.layout.y * this.height : legend.position === 'tr' ? area.top : Math.max(area.top, (area.top + area.bottom - blockHeight) / 2);
      entries.forEach((entry, index) => drawEntry(entry, x, y + row * (index + 0.5)));
      if (!legend.overlay) { if (legend.position === 'l') area.left = x + blockWidth + padding; else area.right = Math.min(area.right, x - padding); }
      return;
    }
    const lines = [[]];
    let used = 0;
    const limit = area.right - area.left;
    entries.forEach((entry, index) => {
      if (used + widths[index] > limit && lines[lines.length - 1].length) { lines.push([]); used = 0; }
      lines[lines.length - 1].push(index);
      used += widths[index] + size;
    });
    const blockHeight = lines.length * row;
    y = legend.layout && legend.layout.y !== null ? legend.layout.y * this.height : legend.position === 't' ? area.top : area.bottom - blockHeight;
    lines.forEach((line, lineIndex) => {
      const total = line.reduce((sum, index) => sum + widths[index], 0) + size * (line.length - 1);
      x = (area.left + area.right - total) / 2;
      for (const index of line) { drawEntry(entries[index], x, y + row * (lineIndex + 0.5)); x += widths[index] + size; }
    });
    if (!legend.overlay) { if (legend.position === 't') area.top = y + blockHeight + padding; else area.bottom = Math.min(area.bottom, y - padding); }
  }

  categoryLabel(series, index) {
    const item = series.categories[index];
    if (item === null || item === undefined) return series.categories.length ? '' : String(index + 1);
    return typeof item === 'number' ? formatNumber(item, series.categoryFormat || 'General') : String(item);
  }
  pointFill(plot, series, index) {
    const point = series.points.get(index);
    if (point && point.fill) return point.fill;
    if ((plot.varyColors || ['pie', 'doughnut'].includes(plot.type)) && (plot.series.length === 1 || ['pie', 'doughnut'].includes(plot.type)) && !(plot.type === 'bar' && series.node.child('c:spPr'))) return { kind: 'solid', color: this.model.accent(index, series.values.length) };
    return series.fill;
  }
  marker(marker, x, y, fill = null) {
    if (!marker || marker.symbol === 'none') return;
    const half = pointsToPixels(marker.size) / 2;
    const paint = fill || marker.fill;
    const line = marker.line;
    const at = (dx, dy) => `${round(x + dx * half)} ${round(y + dy * half)}`;
    switch (marker.symbol) {
      case 'square': this.shape('rect', { x: round(x - half), y: round(y - half), width: round(half * 2), height: round(half * 2) }, paint, line); break;
      case 'diamond': this.shape('path', { d: `M${at(0, -1.2)}L${at(1.2, 0)}L${at(0, 1.2)}L${at(-1.2, 0)}Z` }, paint, line); break;
      case 'triangle': this.shape('path', { d: `M${at(0, -1.1)}L${at(1.1, 0.9)}L${at(-1.1, 0.9)}Z` }, paint, line); break;
      case 'x': this.path(`M${at(-1, -1)}L${at(1, 1)}M${at(1, -1)}L${at(-1, 1)}`, { ...line, width: Math.max(1.4, line.width) }); break;
      case 'star': this.path(`M${at(-1, -1)}L${at(1, 1)}M${at(1, -1)}L${at(-1, 1)}M${at(0, -1)}L${at(0, 1)}`, { ...line, width: Math.max(1.2, line.width) }); break;
      case 'plus': this.path(`M${at(-1, 0)}L${at(1, 0)}M${at(0, -1)}L${at(0, 1)}`, { ...line, width: Math.max(1.4, line.width) }); break;
      case 'dash': case 'dot': this.shape('rect', { x: round(x - half), y: round(y - half / 3), width: round(half * (marker.symbol === 'dot' ? 1 : 2)), height: round(half * 0.66) }, paint, line); break;
      default: this.shape('circle', { cx: round(x), cy: round(y), r: round(half) }, paint, line);
    }
  }

  labelText(labels, series, index, share) {
    if (!labels) return null;
    const single = labels.single.has(index) ? labels.single.get(index) : undefined;
    if (single === null) return null;
    const look = single || labels;
    if (look.text) return { text: look.text, look };
    const parts = [];
    if (look.series) parts.push(series.name);
    if (look.category) parts.push(this.categoryLabel(series, index));
    if (look.value && series.values[index] !== null && series.values[index] !== undefined) parts.push(formatNumber(series.values[index], look.format || series.format || 'General'));
    if (look.percent && share !== undefined) parts.push(formatNumber(share, look.format && look.format.includes('%') ? look.format : '0%'));
    return parts.length ? { text: parts.join(look.separator === '\n' ? '\n' : look.separator || ', '), look } : null;
  }

  // ---- pies --------------------------------------------------------------------
  drawPie(plot, area) {
    const outside = plot.series.some(series => series.labels && (series.labels.position === 'outEnd' || series.labels.position === 'bestFit'));
    const labelRoom = outside ? lineHeight(this.model.baseText) * 1.4 : 0;
    const centreX = (area.left + area.right) / 2;
    const centreY = (area.top + area.bottom) / 2;
    const explosion = Math.max(0, ...plot.series.map(series => Math.max(series.explosion, ...[...series.points.values()].map(point => point.explosion || 0))));
    const radius = Math.max(4, (Math.min(area.right - area.left, area.bottom - area.top) / 2 - labelRoom) / (1 + explosion / 100));
    const rings = plot.type === 'doughnut' ? plot.series.length : 1;
    const hole = plot.type === 'doughnut' ? (radius * plot.hole) / 100 : 0;
    plot.series.slice(0, rings).forEach((series, ring) => {
      const outer = hole + ((radius - hole) * (ring + 1)) / rings;
      const inner = plot.type === 'doughnut' ? hole + ((radius - hole) * ring) / rings : 0;
      const amounts = series.values.map(item => Math.abs(item || 0));
      const total = amounts.reduce((sum, item) => sum + item, 0);
      if (!total) return;
      let angle = (plot.firstAngle - 90) * Math.PI / 180;
      const labels = [];
      amounts.forEach((item, index) => {
        if (!item) return;
        const sweep = (item / total) * Math.PI * 2;
        const middle = angle + sweep / 2;
        const point = series.points.get(index);
        const push = ((point && point.explosion !== null && point.explosion !== undefined ? point.explosion : series.explosion) / 100) * radius;
        const cx = centreX + Math.cos(middle) * push;
        const cy = centreY + Math.sin(middle) * push;
        const at = (r, a) => `${round(cx + Math.cos(a) * r)} ${round(cy + Math.sin(a) * r)}`;
        const end = angle + Math.min(sweep, Math.PI * 2 - 0.0001);
        const large = sweep > Math.PI ? 1 : 0;
        const d = inner ? `M${at(outer, angle)}A${round(outer)} ${round(outer)} 0 ${large} 1 ${at(outer, end)}L${at(inner, end)}A${round(inner)} ${round(inner)} 0 ${large} 0 ${at(inner, angle)}Z` : `M${round(cx)} ${round(cy)}L${at(outer, angle)}A${round(outer)} ${round(outer)} 0 ${large} 1 ${at(outer, end)}Z`;
        this.shape('path', { d }, this.pointFill(plot, series, index), (point && point.line) || (series.line.fill.kind !== 'none' ? series.line : null));
        const label = this.labelText(series.labels, series, index, item / total);
        if (label) labels.push({ label, middle, cx, cy });
        angle += sweep;
      });
      for (const { label, middle, cx, cy } of labels) {
        const place = label.look.position || (inner ? 'ctr' : 'bestFit');
        const style = label.look.style;
        const wide = measureText(label.text.split('\n').sort((a, b) => b.length - a.length)[0], style);
        const fits = wide < outer * 0.75;
        const distance = place === 'outEnd' || (place === 'bestFit' && !fits) ? outer + lineHeight(style) * 0.75 : place === 'inEnd' ? outer * 0.8 : inner ? (inner + outer) / 2 : outer * (place === 'ctr' ? 0.5 : 0.65);
        const x = cx + Math.cos(middle) * distance;
        const anchor = distance > outer ? (Math.cos(middle) > 0.25 ? 'start' : Math.cos(middle) < -0.25 ? 'end' : 'middle') : 'middle';
        this.text(label.text, x, cy + Math.sin(middle) * distance, style, { anchor });
      }
    });
  }

  drawRadar(plot, area) {
    const count = Math.max(3, ...plot.series.map(series => series.values.length));
    const [first] = plot.series;
    const axis = [...this.model.axes.values()].find(item => item.kind === 'value');
    const style = this.model.baseText;
    const radius = Math.min(area.right - area.left, area.bottom - area.top) / 2 - lineHeight(style) * 1.6;
    const centreX = (area.left + area.right) / 2;
    const centreY = (area.top + area.bottom) / 2;
    const scale = valueScale(plot.series.flatMap(series => series.values), axis || {}, radius);
    const at = (index, amountValue) => {
      const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
      const distance = radius * clamp((amountValue - scale.low) / (scale.high - scale.low || 1), 0, 1);
      return [centreX + Math.cos(angle) * distance, centreY + Math.sin(angle) * distance];
    };
    const ring = values => `M${values.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}Z`;
    const grid = (axis && axis.grid) || { fill: { kind: 'solid', color: { r: 217, g: 217, b: 217, a: 1 } }, width: 1, dash: 'solid', cap: 'flat', join: 'round' };
    for (const tick of scale.ticks) this.path(ring(Array.from({ length: count }, (_, index) => at(index, tick))), grid);
    for (let index = 0; index < count; index += 1) {
      const [x, y] = at(index, scale.high);
      this.path(`M${round(centreX)} ${round(centreY)}L${round(x)} ${round(y)}`, grid);
      const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
      if (first) this.text(this.categoryLabel(first, index), centreX + Math.cos(angle) * (radius + lineHeight(style) * 0.7), centreY + Math.sin(angle) * (radius + lineHeight(style) * 0.7), style, { anchor: Math.cos(angle) > 0.2 ? 'start' : Math.cos(angle) < -0.2 ? 'end' : 'middle' });
    }
    for (const series of plot.series) {
      const points = Array.from({ length: count }, (_, index) => at(index, series.values[index] || scale.low));
      if (plot.radarStyle === 'filled') this.shape('path', { d: ring(points) }, series.fill, series.line); else this.path(ring(points), series.line);
      if (plot.radarStyle !== 'filled') points.forEach(([x, y]) => this.marker(series.marker, x, y));
    }
    if (axis && !axis.hidden && axis.labels !== 'none') for (const tick of scale.ticks) { const [x, y] = at(0, tick); this.text(formatNumber(tick, axis.linked && first && first.format ? first.format : axis.format), x - 6, y, axis.style, { anchor: 'end' }); }
  }

  // ---- everything with axes ------------------------------------------------------
  drawAxesAndPlots(area, layout) {
    const { model } = this;
    const groups = [];
    for (const plot of model.plots) {
      const axes = plot.axisIds.map(id => model.axes.get(id)).filter(Boolean);
      const isXY = plot.type === 'scatter' || plot.type === 'bubble';
      let across = axes.find(axis => axis.kind !== 'value') || null;
      let along = axes.find(axis => axis.kind === 'value' && axis !== across) || null;
      if (isXY) { across = axes.find(axis => axis.position === 'b' || axis.position === 't') || axes[0]; along = axes.find(axis => axis !== across) || axes[1]; }
      let group = groups.find(item => item.along === along);
      if (!group) { group = { across, along, plots: [], isXY }; groups.push(group); }
      group.plots.push(plot);
    }
    const horizontal = groups.some(group => group.plots.some(plot => plot.type === 'bar' && plot.horizontal));
    const [primary] = groups;
    const lead = model.plots.flatMap(plot => plot.series).find(series => series.categories.length) || model.plots.flatMap(plot => plot.series)[0];
    const count = Math.max(1, ...model.plots.flatMap(plot => plot.series).map(series => Math.max(series.values.length, series.categories.length)));

    for (const group of groups) {
      const values = [];
      for (const plot of group.plots) values.push(...plotValues(plot, count));
      group.isPercent = group.plots.some(plot => plot.grouping === 'percentStacked');
      group.scale = valueScale(values, group.along || {}, horizontal ? area.right - area.left : area.bottom - area.top, group.isPercent, group.plots.some(plot => plot.type === 'bar' || plot.type === 'area'));
      const source = group.plots.flatMap(plot => plot.series).find(series => series.format);
      group.format = group.along ? (group.isPercent ? '0%' : group.along.linked && source ? source.format : group.along.format) : 'General';
      if (group.isPercent && group.along && !/%/.test(group.format)) group.format = '0%';
      if (group.isXY) group.scaleX = valueScale(group.plots.flatMap(plot => plot.series.flatMap(series => (series.categories.length && series.categoriesNumeric ? series.categories : series.values.map((_, index) => index + 1)))), group.across || {}, area.right - area.left);
    }

    // Room for axis labels and titles.
    const box = { ...area };
    const showLabels = axis => axis && !axis.hidden && axis.labels !== 'none';
    const categoryAxis = primary.across;
    const labelsOf = group => group.scale.ticks.map(tick => formatNumber(tick, group.format));
    let categoryAngle = 0;
    if (!(layout && layout.width && layout.inner)) {
      for (const [index, group] of groups.entries()) {
        const axis = group.along;
        const longest = showLabels(axis) ? Math.max(...labelsOf(group).map(text => measureText(text, axis.style))) : 0;
        const titleRoom = axis && !axis.hidden && axis.title && axis.title.text ? lineHeight(axis.title.style) * 1.2 : 0;
        if (horizontal) {
          const room = (showLabels(axis) ? lineHeight(axis.style) * 1.3 : 0) + titleRoom;
          if (index === 0) box.bottom -= room; else box.top += room;
          if (longest) { box.right -= longest / 3; }
        } else if (index === 0 && !(axis && axis.position === 'r')) box.left += (longest ? longest + 8 : 0) + titleRoom;
        else box.right -= (longest ? longest + 8 : 0) + titleRoom;
        if (!horizontal && showLabels(axis)) box.top += lineHeight(axis.style) * 0.4;
      }
      if (categoryAxis && !categoryAxis.hidden) {
        const titleRoom = categoryAxis.title && categoryAxis.title.text ? lineHeight(categoryAxis.title.style) * 1.2 : 0;
        const names = primary.isXY ? [] : Array.from({ length: count }, (_, index) => (lead ? this.categoryLabel(lead, index) : String(index + 1)));
        if (horizontal) box.left += (showLabels(categoryAxis) ? Math.min(this.width * 0.4, Math.max(0, ...names.map(name => measureText(name, categoryAxis.style)))) + 8 : 0) + titleRoom;
        else if (showLabels(categoryAxis)) {
          const each = (box.right - box.left) / count;
          const widest = Math.max(0, ...names.map(name => measureText(name, categoryAxis.style)));
          const wrapped = names.map(name => this.wrap(name, categoryAxis.style, each * 0.95));
          const wrapsWell = wrapped.every(lines => lines.length <= 3 && lines.every(line => measureText(line, categoryAxis.style) <= each));
          if (categoryAxis.style.rotation) categoryAngle = categoryAxis.style.rotation;
          else if (!primary.isXY && widest > each && !wrapsWell && categoryAxis.style.rotation !== 0) categoryAngle = widest > each * 2.5 ? -90 : -45;
          const lines = categoryAngle ? 1 : Math.max(1, ...wrapped.map(item => item.length));
          const tall = categoryAngle ? Math.min(this.height * 0.35, widest * Math.abs(Math.sin(categoryAngle * Math.PI / 180)) + lineHeight(categoryAxis.style) * 0.7) : lines * lineHeight(categoryAxis.style);
          box.bottom -= tall + lineHeight(categoryAxis.style) * 0.4 + titleRoom;
        } else box.bottom -= titleRoom;
      }
    }
    if (layout && layout.width) {
      const manual = { left: layout.x * this.width, top: layout.y * this.height, right: (layout.x + layout.width) * this.width, bottom: (layout.y + layout.height) * this.height };
      if (layout.inner) Object.assign(box, manual);
      else { box.left += manual.left - area.left; box.top += manual.top - area.top; box.right -= area.right - manual.right; box.bottom -= area.bottom - manual.bottom; }
    }
    box.right = Math.max(box.left + 10, box.right);
    box.bottom = Math.max(box.top + 10, box.bottom);
    const plotFill = model.readFill(model.plotArea.child('c:spPr'));
    if (plotFill && plotFill.kind !== 'none') this.shape('rect', { x: round(box.left), y: round(box.top), width: round(box.right - box.left), height: round(box.bottom - box.top) }, plotFill, null);

    const between = !model.plots.every(plot => plot.type === 'area') || Boolean(primary.along && primary.along.between);
    const reversedCategories = Boolean(categoryAxis && categoryAxis.reversed);
    const span = horizontal ? box.bottom - box.top : box.right - box.left;
    const step = between ? span / count : span / Math.max(1, count - 1);
    // Along a bar chart's side the first category is at the bottom.
    const categoryAt = index => {
      const offset = between ? (index + 0.5) * step : index * step;
      const forward = horizontal ? reversedCategories : !reversedCategories;
      return horizontal ? (forward ? box.top + offset : box.bottom - offset) : forward ? box.left + offset : box.right - offset;
    };
    const valueAt = (group, item) => {
      const position = group.scale.position(item);
      const reversed = group.along && group.along.reversed;
      const part = reversed ? 1 - position : position;
      return horizontal ? box.left + part * (box.right - box.left) : box.bottom - part * (box.bottom - box.top);
    };
    const xAt = (group, item) => box.left + (group.across && group.across.reversed ? 1 - group.scaleX.position(item) : group.scaleX.position(item)) * (box.right - box.left);

    for (const group of groups) {
      if (group.along && group.along.grid) for (const tick of group.scale.ticks) { const at = round(valueAt(group, tick)); this.path(horizontal ? `M${at} ${round(box.top)}V${round(box.bottom)}` : `M${round(box.left)} ${at}H${round(box.right)}`, group.along.grid); }
      if (group.isXY && group.across && group.across.grid) for (const tick of group.scaleX.ticks) { const at = round(xAt(group, tick)); this.path(`M${at} ${round(box.top)}V${round(box.bottom)}`, group.across.grid); }
    }
    if (categoryAxis && categoryAxis.grid && !primary.isXY) for (let index = 0; index <= count; index += 1) { const at = round((horizontal ? box.top : box.left) + (index * span) / count); this.path(horizontal ? `M${round(box.left)} ${at}H${round(box.right)}` : `M${at} ${round(box.top)}V${round(box.bottom)}`, categoryAxis.grid); }

    const labels = [];
    for (const kind of ['area', 'bar', 'line', 'scatter', 'bubble']) {
      for (const group of groups) for (const plot of group.plots) {
        if (plot.type !== kind) continue;
        if (kind === 'bar') this.drawBars(plot, group, { categoryAt, valueAt, step: span / count, horizontal, box }, labels);
        else if (kind === 'area') this.drawAreas(plot, group, { categoryAt, valueAt }, labels);
        else if (kind === 'line') this.drawLines(plot, group, { categoryAt, valueAt }, labels);
        else this.drawScatter(plot, group, { xAt, valueAt, box }, labels);
      }
    }

    // Axis lines, labels and titles go over the data.
    const zeroOf = group => clamp(0, Math.min(group.scale.low, group.scale.high), Math.max(group.scale.low, group.scale.high));
    if (categoryAxis && !categoryAxis.hidden) {
      const crossing = primary.along && primary.along.crosses === 'max' ? primary.scale.high : primary.along && primary.along.crosses === 'min' ? primary.scale.low : primary.scale.log ? primary.scale.low : zeroOf(primary);
      const at = round(valueAt(primary, crossing));
      if (categoryAxis.line.fill.kind !== 'none') this.path(horizontal ? `M${at} ${round(box.top)}V${round(box.bottom)}` : `M${round(box.left)} ${at}H${round(box.right)}`, categoryAxis.line);
      if (showLabels(categoryAxis)) {
        const { style } = categoryAxis;
        if (primary.isXY) for (const tick of primary.scaleX.ticks) this.text(formatNumber(tick, categoryAxis.format), xAt(primary, tick), box.bottom + lineHeight(style) * 0.75, style);
        else {
          const names = Array.from({ length: count }, (_, index) => (lead ? this.categoryLabel(lead, index) : String(index + 1)));
          const each = span / count;
          const needed = horizontal ? lineHeight(style) : categoryAngle ? lineHeight(style) : Math.max(1, ...names.map(name => this.wrap(name, style, each * 0.95).reduce((most, line) => Math.max(most, measureText(line, style)), 0)));
          const skip = categoryAxis.skip || Math.max(1, Math.ceil(needed / Math.max(each, 0.5) - 0.15));
          names.forEach((name, index) => {
            if (index % skip || !name) return;
            const position = categoryAt(index);
            if (horizontal) this.text(name, (categoryAxis.labels === 'low' || crossing <= primary.scale.low ? box.left : Math.min(at, box.left + (categoryAxis.labels === 'nextTo' ? at - box.left : 0))) - 6, position, style, { anchor: 'end' });
            else {
              const base = categoryAxis.labels === 'low' || categoryAxis.labels === 'nextTo' && at >= box.bottom - 1 ? box.bottom : categoryAxis.labels === 'high' ? box.top - lineHeight(style) * 1.2 : at;
              if (categoryAngle) this.text(name, position, base + lineHeight(style) * 0.5, style, { anchor: categoryAngle < 0 ? 'end' : 'start', rotation: categoryAngle });
              else { const lines = this.wrap(name, style, each * 0.95 * skip); this.text(lines.join('\n'), position, base + lineHeight(style) * (0.25 + lines.length / 2), style); }
            }
          });
        }
      }
      if (categoryAxis.title && categoryAxis.title.text) {
        const { style, text } = categoryAxis.title;
        if (horizontal) this.text(text, area.left + lineHeight(style) * 0.5, (box.top + box.bottom) / 2, style, { rotation: style.rotation === null ? -90 : style.rotation });
        else this.text(text, (box.left + box.right) / 2, area.bottom - lineHeight(style) * 0.5, style);
      }
    }
    groups.forEach((group, index) => {
      const axis = group.along;
      if (!axis || axis.hidden) return;
      const atRight = !horizontal && (axis.position === 'r' || index > 0);
      const edge = horizontal ? (index > 0 ? box.top : box.bottom) : atRight ? box.right : box.left;
      if (axis.line.fill.kind !== 'none' && axis.node.child('c:spPr')) this.path(horizontal ? `M${round(box.left)} ${round(edge)}H${round(box.right)}` : `M${round(edge)} ${round(box.top)}V${round(box.bottom)}`, axis.line);
      if (showLabels(axis)) for (const tick of group.scale.ticks) {
        const at = valueAt(group, tick);
        const text = formatNumber(tick, group.format);
        if (horizontal) this.text(text, at, edge + (index > 0 ? -1 : 1) * lineHeight(axis.style) * 0.75, axis.style);
        else this.text(text, edge + (atRight ? 6 : -6), at, axis.style, { anchor: atRight ? 'start' : 'end' });
      }
      if (axis.title && axis.title.text) {
        const { style, text } = axis.title;
        if (horizontal) this.text(text, (box.left + box.right) / 2, index > 0 ? area.top + lineHeight(style) * 0.5 : area.bottom - lineHeight(style) * 0.5, style);
        else this.text(text, atRight ? area.right - lineHeight(style) * 0.5 : area.left + lineHeight(style) * 0.5, (box.top + box.bottom) / 2, style, { rotation: style.rotation === null || style.rotation === -90 ? -90 : style.rotation });
      }
    });
    for (const item of labels) this.text(item.text, item.x, item.y, item.style, { anchor: item.anchor || 'middle' });
  }

  drawBars(plot, group, { categoryAt, valueAt, step, horizontal, box }, labels) {
    const stacked = plot.grouping === 'stacked' || plot.grouping === 'percentStacked';
    const across = stacked ? 1 : plot.series.length;
    const overlap = stacked ? 1 : plot.overlap / 100;
    const thickness = step / (across - (across - 1) * overlap + plot.gap / 100);
    const total = thickness * (across - (across - 1) * overlap);
    const count = Math.max(...plot.series.map(series => series.values.length), 0);
    for (let index = 0; index < count; index += 1) {
      let positive = 0;
      let negative = 0;
      const sum = plot.series.reduce((running, series) => running + Math.abs(series.values[index] || 0), 0) || 1;
      plot.series.forEach((series, position) => {
        const raw = series.values[index];
        if (raw === null || raw === undefined) return;
        const item = plot.grouping === 'percentStacked' ? raw / sum : raw;
        let from = group.scale.log ? group.scale.low : clamp(0, group.scale.low, group.scale.high);
        let to = item;
        if (stacked) { if (item >= 0) { from = positive; positive += item; to = positive; } else { from = negative; negative += item; to = negative; } }
        const start = valueAt(group, from);
        const end = valueAt(group, to);
        const slot = stacked ? 0 : position * thickness * (1 - overlap);
        // Bars in a sideways chart stack upwards, so the first series is lowest.
        const edge = horizontal && !(group.across && group.across.reversed) ? categoryAt(index) + total / 2 - slot - thickness : categoryAt(index) - total / 2 + slot;
        const rectangle = horizontal ? { x: Math.min(start, end), y: edge, width: Math.abs(end - start), height: thickness } : { x: edge, y: Math.min(start, end), width: thickness, height: Math.abs(end - start) };
        const point = series.points.get(index);
        const drawn = this.shape('rect', { x: round(rectangle.x, 3), y: round(rectangle.y, 3), width: round(Math.max(rectangle.width, 0), 3), height: round(Math.max(rectangle.height, 0), 3) }, this.pointFill(plot, series, index), (point && point.line) || (series.line.fill.kind !== 'none' ? series.line : null), rectangle);
        const paint = drawn.getAttribute('fill');
        if (paint.startsWith('url(')) { drawn.setAttribute('x', 0); drawn.setAttribute('y', 0); drawn.setAttribute('transform', `translate(${round(rectangle.x, 3)} ${round(rectangle.y, 3)})`); }
        const label = this.labelText(series.labels, series, index);
        if (label) {
          const place = label.look.position || (stacked ? 'ctr' : 'outEnd');
          const { style } = label.look;
          const direction = end >= start ? 1 : -1;
          if (horizontal) {
            const inside = place === 'ctr' || place === 'inEnd' || place === 'inBase';
            const x = place === 'ctr' ? (start + end) / 2 : place === 'inEnd' ? end - direction * 5 : place === 'inBase' ? start + direction * 5 : end + direction * 5;
            labels.push({ text: label.text, x, y: rectangle.y + thickness / 2, style, anchor: place === 'ctr' ? 'middle' : (direction > 0) === !inside || place === 'inBase' ? 'start' : 'end' });
          } else {
            const up = end <= start ? -1 : 1;
            const y = place === 'ctr' ? (start + end) / 2 : place === 'inEnd' ? end - up * lineHeight(style) * 0.6 : place === 'inBase' ? start + up * lineHeight(style) * 0.6 : end + up * lineHeight(style) * 0.6;
            labels.push({ text: label.text, x: rectangle.x + thickness / 2, y: Math.max(box.top - lineHeight(style) * 0.3, y), style });
          }
        }
      });
    }
  }

  stackedSeries(plot) {
    if (plot.grouping !== 'stacked' && plot.grouping !== 'percentStacked') return plot.series.map(series => ({ series, values: series.values, base: null }));
    const length = Math.max(0, ...plot.series.map(series => series.values.length));
    const totals = Array.from({ length }, (_, index) => plot.series.reduce((sum, series) => sum + Math.abs(series.values[index] || 0), 0) || 1);
    let running = new Array(length).fill(0);
    return plot.series.map(series => {
      const base = running;
      running = running.map((item, index) => item + (series.values[index] || 0) / (plot.grouping === 'percentStacked' ? totals[index] : 1));
      return { series, values: running, base };
    });
  }
  linePath(points, smooth) {
    let d = '';
    let run = [];
    const flush = () => {
      if (run.length === 1) d += `M${round(run[0][0])} ${round(run[0][1])}h0.01`;
      else if (run.length && !smooth) d += `M${run.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}`;
      else if (run.length) {
        d += `M${round(run[0][0])} ${round(run[0][1])}`;
        for (let index = 0; index < run.length - 1; index += 1) {
          const before = run[Math.max(0, index - 1)];
          const from = run[index];
          const to = run[index + 1];
          const after = run[Math.min(run.length - 1, index + 2)];
          d += `C${round(from[0] + (to[0] - before[0]) / 6)} ${round(from[1] + (to[1] - before[1]) / 6)} ${round(to[0] - (after[0] - from[0]) / 6)} ${round(to[1] - (after[1] - from[1]) / 6)} ${round(to[0])} ${round(to[1])}`;
        }
      }
      run = [];
    };
    for (const point of points) { if (point) run.push(point); else flush(); }
    flush();
    return d;
  }
  drawLines(plot, group, { categoryAt, valueAt }, labels) {
    const stacked = this.stackedSeries(plot);
    if (plot.highLow && plot.series.length > 1) {
      const length = Math.max(...plot.series.map(series => series.values.length));
      for (let index = 0; index < length; index += 1) {
        const items = plot.series.map(series => series.values[index]).filter(item => item !== null && item !== undefined);
        if (items.length) this.path(`M${round(categoryAt(index))} ${round(valueAt(group, Math.min(...items)))}V${round(valueAt(group, Math.max(...items)))}`, { fill: { kind: 'solid', color: { r: 80, g: 80, b: 80, a: 1 } }, width: 1.3, dash: 'solid', cap: 'flat', join: 'round' });
      }
    }
    for (const { series, values } of stacked) {
      const points = values.map((item, index) => (item === null || item === undefined ? null : [categoryAt(index), valueAt(group, item)]));
      if (series.line.fill.kind !== 'none') this.path(this.linePath(points, series.smooth), { ...series.line, cap: 'rnd' });
      this.drawTrend(series, points.map((point, index) => (point ? [index, series.values[index], point] : null)).filter(Boolean), group, index => categoryAt(index), valueAt);
      points.forEach((point, index) => {
        if (!point) return;
        const own = series.points.get(index);
        this.marker(series.marker, point[0], point[1], own ? own.markerFill || own.fill : null);
        this.pointLabel(series, index, point, labels);
      });
    }
  }
  pointLabel(series, index, [x, y], labels) {
    const label = this.labelText(series.labels, series, index);
    if (!label) return;
    const { style } = label.look;
    const place = label.look.position || 'r';
    const gap = pointsToPixels(series.marker ? series.marker.size : 5) / 2 + 4;
    if (place === 't') labels.push({ text: label.text, x, y: y - gap - lineHeight(style) * 0.4, style });
    else if (place === 'b') labels.push({ text: label.text, x, y: y + gap + lineHeight(style) * 0.4, style });
    else if (place === 'l') labels.push({ text: label.text, x: x - gap, y, style, anchor: 'end' });
    else if (place === 'ctr') labels.push({ text: label.text, x, y, style });
    else labels.push({ text: label.text, x: x + gap, y, style, anchor: 'start' });
  }
  drawTrend(series, points, group, xOf, valueAt) {
    if (!series.trend.length || points.length < 2) return;
    const count = points.length;
    const meanX = points.reduce((sum, [x]) => sum + x, 0) / count;
    const meanY = points.reduce((sum, [, y]) => sum + y, 0) / count;
    const spread = points.reduce((sum, [x]) => sum + (x - meanX) ** 2, 0) || 1;
    const slope = points.reduce((sum, [x, y]) => sum + (x - meanX) * (y - meanY), 0) / spread;
    const xs = points.map(([x]) => x);
    const from = Math.min(...xs);
    const to = Math.max(...xs);
    for (const trend of series.trend) if (trend.type === 'linear') this.path(`M${round(xOf(from))} ${round(valueAt(group, meanY + slope * (from - meanX)))}L${round(xOf(to))} ${round(valueAt(group, meanY + slope * (to - meanX)))}`, trend.line);
  }
  drawAreas(plot, group, { categoryAt, valueAt }, labels) {
    const zero = clamp(0, group.scale.low, group.scale.high);
    for (const { series, values, base } of this.stackedSeries(plot).reverse()) {
      if (!values.length) continue;
      const top = values.map((item, index) => [categoryAt(index), valueAt(group, item || 0)]);
      const bottom = values.map((_, index) => [categoryAt(index), valueAt(group, base ? base[index] : zero)]).reverse();
      this.shape('path', { d: `M${[...top, ...bottom].map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}Z` }, series.fill, series.line.fill.kind !== 'none' ? series.line : null);
      top.forEach((point, index) => { if (series.values[index] !== null) this.pointLabel({ ...series, marker: null }, index, point, labels); });
    }
  }
  drawScatter(plot, group, { xAt, valueAt, box }, labels) {
    const largest = Math.max(1e-9, ...plot.series.flatMap(series => series.sizes.map(item => Math.abs(item || 0))));
    const biggest = (Math.min(box.right - box.left, box.bottom - box.top) / 8) * (plot.bubbleScale / 100);
    for (const series of plot.series) {
      const points = series.values.map((item, index) => {
        const x = series.categoriesNumeric && series.categories.length ? series.categories[index] : index + 1;
        return item === null || item === undefined || x === null || x === undefined ? null : [xAt(group, x), valueAt(group, item), x];
      });
      if (plot.type === 'scatter' && series.line.fill.kind !== 'none' && plot.scatterStyle !== 'marker') this.path(this.linePath(points, series.smooth || /smooth/i.test(plot.scatterStyle) && series.node.child('c:smooth') === null), { ...series.line, cap: 'rnd' });
      this.drawTrend(series, points.map((point, index) => (point ? [point[2], series.values[index], point] : null)).filter(Boolean), group, x => xAt(group, x), valueAt);
      points.forEach((point, index) => {
        if (!point) return;
        const own = series.points.get(index);
        if (plot.type === 'bubble') this.shape('circle', { cx: round(point[0]), cy: round(point[1]), r: round(biggest * Math.sqrt(Math.abs(series.sizes[index] || 0) / largest)) }, (own && own.fill) || series.fill, series.line.fill.kind !== 'none' ? series.line : null);
        else this.marker(series.marker, point[0], point[1], own ? own.markerFill || own.fill : null);
        this.pointLabel(series, index, point, labels);
      });
    }
  }
}

function plotValues(plot, count) {
  const stacked = plot.grouping === 'stacked' || plot.grouping === 'percentStacked';
  if (plot.grouping === 'percentStacked') return [0, 1];
  if (!stacked) return plot.series.flatMap(series => series.values).filter(item => item !== null && item !== undefined);
  const values = [];
  for (let index = 0; index < count; index += 1) {
    let positive = 0;
    let negative = 0;
    for (const series of plot.series) { const item = series.values[index] || 0; if (item >= 0) positive += item; else negative += item; }
    values.push(positive, negative);
  }
  return values;
}

// The end points and steps a person would choose for an axis.
export function valueScale(input, axis, length, isPercent = false, fromZero = false) {
  const values = input.filter(item => typeof item === 'number' && Number.isFinite(item));
  let low = values.length ? Math.min(...values) : 0;
  let high = values.length ? Math.max(...values) : 1;
  if (axis.log) {
    const base = axis.log;
    low = axis.minimum || base ** Math.floor(Math.log(Math.max(low, 1e-9)) / Math.log(base));
    high = axis.maximum || base ** Math.ceil(Math.log(Math.max(high, low * base)) / Math.log(base));
    const ticks = [];
    for (let tick = low; tick <= high * 1.0001; tick *= base) ticks.push(tick);
    return { low, high, ticks, log: true, position: item => Math.log(Math.max(item, 1e-12) / low) / Math.log(high / low) };
  }
  if (isPercent) { low = 0; high = 1; }
  if (low === high) { if (low === 0) high = 1; else if (low > 0) low = 0; else high = 0; }
  if (low > 0 && (fromZero || (high - low) / high > 1 / 6)) low = 0;
  if (high < 0 && (fromZero || (high - low) / -low > 1 / 6)) high = 0;
  const wanted = clamp(length / 45, 3, 10);
  const nice = range => { const power = 10 ** Math.floor(Math.log10(range / wanted)); const part = range / wanted / power; return (part <= 1 ? 1 : part <= 2 ? 2 : part <= 5 ? 5 : 10) * power; };
  const step = axis.step || nice(((axis.maximum !== null && axis.maximum !== undefined ? axis.maximum : high) - (axis.minimum !== null && axis.minimum !== undefined ? axis.minimum : low)) || 1);
  if (axis.minimum !== null && axis.minimum !== undefined) low = axis.minimum;
  else low = low === 0 ? 0 : Math.floor((low - (low < 0 ? (high - low) * 0.05 : 0)) / step + 1e-9) * step;
  if (axis.maximum !== null && axis.maximum !== undefined) high = axis.maximum;
  else high = isPercent ? 1 : high === 0 ? 0 : Math.ceil((high + (high > 0 ? (high - low) * 0.05 : 0)) / step - 1e-9) * step;
  if (high <= low) high = low + step;
  const ticks = [];
  for (let index = 0; index <= 200; index += 1) { const tick = low + step * index; if (tick > high + step * 1e-6) break; ticks.push(Math.round(tick * 1e10) / 1e10); }
  return { low, high, ticks, log: false, position: item => (item - low) / (high - low) };
}

// ---------------------------------------------------------------------------
// Making charts
// ---------------------------------------------------------------------------
export const CHART_KINDS = [
  { id: 'column', name: 'Column', group: 'Column' }, { id: 'column-stacked', name: 'Stacked column', group: 'Column' }, { id: 'column-percent', name: '100% stacked column', group: 'Column' },
  { id: 'bar', name: 'Bar', group: 'Bar' }, { id: 'bar-stacked', name: 'Stacked bar', group: 'Bar' }, { id: 'bar-percent', name: '100% stacked bar', group: 'Bar' },
  { id: 'line', name: 'Line', group: 'Line' }, { id: 'line-markers', name: 'Line with markers', group: 'Line' }, { id: 'area', name: 'Area', group: 'Line' }, { id: 'area-stacked', name: 'Stacked area', group: 'Line' },
  { id: 'pie', name: 'Pie', group: 'Pie' }, { id: 'doughnut', name: 'Doughnut', group: 'Pie' },
  { id: 'scatter', name: 'Scatter', group: 'Scatter' }, { id: 'scatter-lines', name: 'Scatter with lines', group: 'Scatter' }, { id: 'radar', name: 'Radar', group: 'Scatter' },
];
export function sampleData(kind) {
  if (kind === 'pie' || kind === 'doughnut') return [['', 'Sales'], ['1st Qtr', 8.2], ['2nd Qtr', 3.2], ['3rd Qtr', 1.4], ['4th Qtr', 1.2]];
  if (kind.startsWith('scatter')) return [['', 'Y values'], [0.7, 2.7], [1.8, 3.2], [2.6, 0.8]];
  return [['', 'Series 1', 'Series 2', 'Series 3'], ['Category 1', 4.3, 2.4, 2], ['Category 2', 2.5, 4.4, 2], ['Category 3', 3.5, 1.8, 3], ['Category 4', 4.5, 2.8, 5]];
}

const quiet = change => `<a:schemeClr val="tx1">${change}</a:schemeClr>`;
const GREY_LINE = `<a:ln w="9525" cap="flat" cmpd="sng" algn="ctr"><a:solidFill>${quiet('<a:lumMod val="15000"/><a:lumOff val="85000"/>')}</a:solidFill><a:round/></a:ln>`;
const textProperties = (size, extra = '') => `<c:txPr><a:bodyPr${extra}/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="0">${`<a:solidFill>${quiet('<a:lumMod val="65000"/><a:lumOff val="35000"/>')}</a:solidFill>`}<a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:pPr><a:endParaRPr lang="en-GB"/></a:p></c:txPr>`;

function pointsNode(name, reference, items, numeric, format = 'General') {
  const cache = element(numeric ? 'c:numCache' : 'c:strCache');
  if (numeric) cache.append(textElement('c:formatCode', format));
  cache.append(element('c:ptCount', { val: items.length }));
  items.forEach((item, index) => { if (item !== null && item !== undefined && item !== '') cache.append(element('c:pt', { idx: index }, [textElement('c:v', String(item))])); });
  return element(name, null, [element(numeric ? 'c:numRef' : 'c:strRef', null, [textElement('c:f', reference), cache])]);
}
function fillSeries(node, rows, column, isXY) {
  const last = rows.length;
  const letter = columnName(column);
  node.remove('c:tx', 'c:cat', 'c:val', 'c:xVal', 'c:yVal');
  const name = pointsNode('c:tx', `Sheet1!$${letter}$1`, [rows[0][column] === null || rows[0][column] === undefined ? '' : String(rows[0][column])], false);
  node.insertAfter(node.child('c:order'), name);
  const categories = rows.slice(1).map(row => row[0]);
  const numericCategories = isXY || (categories.length > 0 && categories.every(item => typeof item === 'number'));
  const across = pointsNode(isXY ? 'c:xVal' : 'c:cat', `Sheet1!$A$2:$A$${last}`, categories, numericCategories);
  const values = pointsNode(isXY ? 'c:yVal' : 'c:val', `Sheet1!$${letter}$2:$${letter}$${last}`, rows.slice(1).map(row => (typeof row[column] === 'number' ? row[column] : null)), true, node.dataFormat || 'General');
  const after = node.firstOf(['c:smooth', 'c:shape', 'c:bubbleSize', 'c:bubble3D', 'c:extLst']);
  if (after) { node.insertBefore(after, across); node.insertBefore(after, values); } else node.append(across, values);
}
const ACCENT_CYCLE = ['', '<a:lumMod val="60000"/>', '<a:lumMod val="80000"/><a:lumOff val="20000"/>', '<a:lumMod val="80000"/>', '<a:lumMod val="60000"/><a:lumOff val="40000"/>'];
const accentXml = index => `<a:schemeClr val="accent${(index % 6) + 1}">${ACCENT_CYCLE[Math.floor(index / 6) % ACCENT_CYCLE.length]}</a:schemeClr>`;

function seriesShell(kind, index) {
  const colour = accentXml(index);
  const type = kind.split('-')[0];
  let look = `<c:spPr><a:solidFill>${colour}</a:solidFill></c:spPr>`;
  let extra = '';
  if (type === 'line') {
    look = `<c:spPr><a:ln w="28575" cap="rnd"><a:solidFill>${colour}</a:solidFill><a:round/></a:ln></c:spPr>`;
    extra = kind === 'line-markers' ? `<c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr><a:solidFill>${colour}</a:solidFill><a:ln w="9525"><a:solidFill>${colour}</a:solidFill></a:ln></c:spPr></c:marker>` : '<c:marker><c:symbol val="none"/></c:marker>';
  } else if (type === 'radar') {
    look = `<c:spPr><a:ln w="28575" cap="rnd"><a:solidFill>${colour}</a:solidFill><a:round/></a:ln></c:spPr>`;
    extra = '<c:marker><c:symbol val="none"/></c:marker>';
  } else if (type === 'scatter') {
    look = `<c:spPr><a:ln w="${kind === 'scatter-lines' ? 19050 : 25400}" cap="rnd">${kind === 'scatter-lines' ? `<a:solidFill>${colour}</a:solidFill>` : '<a:noFill/>'}<a:round/></a:ln></c:spPr>`;
    extra = `<c:marker><c:symbol val="circle"/><c:size val="7"/><c:spPr><a:solidFill>${colour}</a:solidFill><a:ln w="9525"><a:solidFill>${colour}</a:solidFill></a:ln></c:spPr></c:marker>`;
  } else if (type === 'column' || type === 'bar') extra = '<c:invertIfNegative val="0"/>';
  const node = element('c:ser', null, [element('c:idx', { val: index }), element('c:order', { val: index })]);
  if (type !== 'pie' && type !== 'doughnut') node.append(fragment(look));
  if (extra) node.append(fragment(extra));
  if (type === 'line' || type === 'scatter') node.append(element('c:smooth', { val: '0' }));
  return node;
}
function addPiePoints(node, count) {
  node.remove('c:dPt');
  const before = node.firstOf(['c:dLbls', 'c:cat', 'c:val', 'c:extLst']);
  for (let index = 0; index < count; index += 1) {
    const point = fragment(`<c:dPt><c:idx val="${index}"/><c:bubble3D val="0"/><c:spPr><a:solidFill>${accentXml(index)}</a:solidFill><a:ln w="19050"><a:solidFill><a:schemeClr val="bg1"/></a:solidFill></a:ln></c:spPr></c:dPt>`);
    if (before) node.insertBefore(before, point); else node.append(point);
  }
}

function plotNode(kind, rows) {
  const [type, variant] = kind.split('-');
  const isXY = type === 'scatter';
  const isPie = type === 'pie' || type === 'doughnut';
  const names = { column: 'c:barChart', bar: 'c:barChart', line: 'c:lineChart', area: 'c:areaChart', pie: 'c:pieChart', doughnut: 'c:doughnutChart', scatter: 'c:scatterChart', radar: 'c:radarChart' };
  const node = element(names[type]);
  const grouping = variant === 'stacked' ? 'stacked' : variant === 'percent' ? 'percentStacked' : type === 'column' || type === 'bar' ? 'clustered' : 'standard';
  if (type === 'column' || type === 'bar') node.append(element('c:barDir', { val: type === 'bar' ? 'bar' : 'col' }), element('c:grouping', { val: grouping }));
  if (type === 'line' || type === 'area') node.append(element('c:grouping', { val: grouping }));
  if (type === 'scatter') node.append(element('c:scatterStyle', { val: 'lineMarker' }));
  if (type === 'radar') node.append(element('c:radarStyle', { val: 'marker' }));
  node.append(element('c:varyColors', { val: isPie ? '1' : '0' }));
  const columns = isPie ? 1 : rows[0].length - 1;
  for (let index = 0; index < columns; index += 1) {
    const series = seriesShell(kind, index);
    fillSeries(series, rows, index + 1, isXY);
    if (isPie) addPiePoints(series, rows.length - 1);
    node.append(series);
  }
  if (type === 'column' || type === 'bar') node.append(element('c:gapWidth', { val: variant ? 150 : 100 }), element('c:overlap', { val: variant ? 100 : -10 }));
  if (type === 'line') node.append(element('c:marker', { val: '1' }));
  if (isPie) node.append(element('c:firstSliceAng', { val: '0' }));
  if (type === 'doughnut') node.append(element('c:holeSize', { val: '60' }));
  if (!isPie) node.append(element('c:axId', { val: '504480000' }), element('c:axId', { val: '504480001' }));
  return node;
}
function axisNodes(kind) {
  const [type, variant] = kind.split('-');
  const sideways = type === 'bar';
  const isXY = type === 'scatter';
  const grid = `<c:majorGridlines><c:spPr>${GREY_LINE}</c:spPr></c:majorGridlines>`;
  const format = variant === 'percent' ? '0%' : 'General';
  const across = isXY
    ? `<c:valAx><c:axId val="504480000"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr>${GREY_LINE}</c:spPr>${textProperties(1200)}<c:crossAx val="504480001"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>`
    : `<c:catAx><c:axId val="504480000"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${sideways ? 'l' : 'b'}"/>${type === 'radar' ? grid : ''}<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr>${GREY_LINE}</c:spPr>${textProperties(1200)}<c:crossAx val="504480001"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`;
  const along = `<c:valAx><c:axId val="504480001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${sideways ? 'b' : 'l'}"/>${grid}<c:numFmt formatCode="${format}" sourceLinked="${variant === 'percent' ? 0 : 1}"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${textProperties(1200)}<c:crossAx val="504480000"/><c:crosses val="autoZero"/><c:crossBetween val="${isXY || type === 'area' ? 'midCat' : 'between'}"/></c:valAx>`;
  return [fragment(across), fragment(along)];
}

export function chartRoot(kind, rows, { title = null } = {}) {
  const isPie = kind === 'pie' || kind === 'doughnut';
  const root = fragment(`<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:date1904 val="0"/><c:roundedCorners val="0"/><c:chart><c:autoTitleDeleted val="${title ? 0 : 1}"/><c:plotArea><c:layout/></c:plotArea>${rows[0].length > 2 || isPie ? `<c:legend><c:legendPos val="b"/><c:overlay val="0"/>${textProperties(1200)}</c:legend>` : ''}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200"/></a:pPr><a:endParaRPr lang="en-GB"/></a:p></c:txPr></c:chartSpace>`);
  const area = root.path('c:chart/c:plotArea');
  area.append(plotNode(kind, rows));
  if (!isPie) area.append(...axisNodes(kind));
  area.append(fragment('<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>'));
  if (title) setChartTitle(root, title);
  return root;
}
export function setChartTitle(root, text) {
  const chart = root.child('c:chart');
  const existing = chart.child('c:title');
  const deleted = chart.ensure('c:autoTitleDeleted', ['c:title', 'c:autoTitleDeleted', 'c:pivotFmts', 'c:view3D', 'c:floor', 'c:sideWall', 'c:backWall', 'c:plotArea']);
  if (!text) {
    if (existing) existing.detach();
    deleted.set('val', '1');
    return;
  }
  deleted.set('val', '0');
  if (existing && existing.path('c:tx/c:rich')) {
    const run = existing.descendant('a:r');
    if (run) {
      run.child('a:t').textContent = text;
      const paragraph = run.parent;
      for (const other of paragraph.all('a:r')) if (other !== run) other.detach();
      for (const other of paragraph.parent.all('a:p')) if (other !== paragraph) other.detach();
      return;
    }
  }
  if (existing) existing.detach();
  const title = fragment(`<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1800" b="0"><a:solidFill>${quiet('<a:lumMod val="75000"/><a:lumOff val="25000"/>')}</a:solidFill></a:defRPr></a:pPr><a:r><a:rPr lang="en-GB" sz="1800" b="0"><a:solidFill>${quiet('<a:lumMod val="75000"/><a:lumOff val="25000"/>')}</a:solidFill></a:rPr><a:t/></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`);
  title.descendant('a:t').textContent = text;
  chart.insertAt(0, title);
}

// Adds a chart part with its workbook to the package, related to `owner`.
export function addChartPart(deck, owner, kind, rows, options = {}) {
  const pack = deck.package;
  const part = pack.addXml(pack.nextName('/ppt/charts/chart', '.xml'), TYPE.chart, chartRoot(kind, rows, options));
  attachWorkbook(deck, part, rows);
  return owner.relate(part, REL.chart, { reuse: false });
}
function attachWorkbook(deck, part, rows) {
  const pack = deck.package;
  const bytes = buildWorkbook(rows);
  const external = part.root.child('c:externalData');
  const existing = external ? part.related(external.get('r:id')) : null;
  if (existing) {
    existing.touch();
    existing.bytes = bytes;
    existing.contentType = TYPE.workbook;
    return;
  }
  const workbook = pack.addBytes(pack.nextName('/ppt/embeddings/Microsoft_Excel_Worksheet', '.xlsx'), TYPE.workbook, bytes);
  const id = part.relate(workbook, REL.package, { reuse: false });
  if (external) external.detach();
  const node = element('c:externalData', { 'r:id': id }, [element('c:autoUpdate', { val: '0' })]);
  const after = part.root.firstOf(['c:printSettings', 'c:userShapes', 'c:extLst']);
  if (after) part.root.insertBefore(after, node); else part.root.append(node);
}

// New numbers for an existing chart. Series that stay keep their look.
export function setChartData(deck, part, rows, context) {
  const model = new ChartModel(part, context);
  part.touch();
  const series = model.plots.flatMap(plot => plot.series.map(item => ({ ...item, plot })));
  const wanted = Math.max(1, rows[0].length - 1);
  const kind = model.kind || 'column';
  const isPie = kind === 'pie' || kind === 'doughnut';
  for (let index = 0; index < Math.max(wanted, series.length); index += 1) {
    const current = series[index];
    if (index >= wanted) { current.node.detach(); continue; }
    if (isPie && index > 0 && !current) break;
    let node = current ? current.node : null;
    const isXY = (current || series[0]).plot.type === 'scatter' || (current || series[0]).plot.type === 'bubble';
    if (!node) {
      node = seriesShell(kind, index);
      const plot = model.plots[model.plots.length - 1].node;
      const previous = plot.all('c:ser').pop();
      if (previous) plot.insertAfter(previous, node); else plot.append(node);
    }
    if (current && current.format) node.dataFormat = current.format;
    fillSeries(node, rows, index + 1, isXY);
    if (isPie) {
      const present = node.all('c:dPt').length;
      if (present < rows.length - 1) addPiePoints(node, rows.length - 1);
      for (const point of node.all('c:dPt')) if (amount(point, 'c:idx', 0) >= rows.length - 1) point.detach();
    }
  }
  attachWorkbook(deck, part, rows);
}

// Changes a chart to another kind, keeping its data, title, legend and colours.
export function setChartKind(deck, part, kind, context) {
  const model = new ChartModel(part, context);
  let rows = model.table;
  const { title } = model;
  // A scatter chart measures along the bottom too, so names become 1, 2, 3.
  if (kind.startsWith('scatter') && !model.kind.startsWith('scatter') && rows.slice(1).some(row => typeof row[0] !== 'number')) rows = rows.map((row, index) => [index ? index : 'X', ...row.slice(1)]);
  part.touch();
  const area = part.root.path('c:chart/c:plotArea');
  const spare = area.child('c:spPr');
  for (const node of [...area.elements]) if (node.name !== 'c:layout' && node.name !== 'c:spPr') node.detach();
  const parts = [plotNode(kind, rows), ...(kind === 'pie' || kind === 'doughnut' ? [] : axisNodes(kind))];
  for (const node of parts) { if (spare) area.insertBefore(spare, node); else area.append(node); }
  part.root.child('c:chart').remove('c:view3D', 'c:floor', 'c:sideWall', 'c:backWall');
  if (!title) setChartTitle(part.root, null);
  attachWorkbook(deck, part, rows);
}
export function setChartLegend(root, position) {
  const chart = root.child('c:chart');
  chart.remove('c:legend');
  if (!position) return;
  chart.insertAfter(chart.child('c:plotArea'), fragment(`<c:legend><c:legendPos val="${position}"/><c:overlay val="0"/>${textProperties(1200)}</c:legend>`));
}
const LABEL_ORDER_BEFORE = ['c:trendline', 'c:errBars', 'c:cat', 'c:val', 'c:xVal', 'c:yVal', 'c:smooth', 'c:shape', 'c:extLst'];
export function setChartLabels(root, show) {
  for (const type of Object.keys(PLOT_TYPES)) {
    for (const plot of root.path('c:chart/c:plotArea').all(type)) {
      const isPie = PLOT_TYPES[type] === 'pie' || PLOT_TYPES[type] === 'doughnut';
      const stacked = value(plot, 'c:grouping') === 'stacked' || value(plot, 'c:grouping') === 'percentStacked';
      plot.remove('c:dLbls');
      for (const series of plot.all('c:ser')) {
        series.remove('c:dLbls');
        if (!show) continue;
        const position = PLOT_TYPES[type] === 'bar' ? `<c:dLblPos val="${stacked ? 'ctr' : 'outEnd'}"/>` : PLOT_TYPES[type] === 'line' || PLOT_TYPES[type] === 'scatter' ? '<c:dLblPos val="t"/>' : PLOT_TYPES[type] === 'pie' ? '<c:dLblPos val="outEnd"/>' : '';
        const labels = fragment(`<c:dLbls><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${textProperties(1200)}${position}<c:showLegendKey val="0"/><c:showVal val="${isPie ? 0 : 1}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="${isPie ? 1 : 0}"/><c:showBubbleSize val="0"/></c:dLbls>`);
        const before = series.firstOf(LABEL_ORDER_BEFORE);
        if (before) series.insertBefore(before, labels); else series.append(labels);
      }
    }
  }
}
export function chartHasLabels(root) { return [...root.descendants('c:dLbls')].some(node => isOn(node, 'c:showVal') || isOn(node, 'c:showPercent')); }
