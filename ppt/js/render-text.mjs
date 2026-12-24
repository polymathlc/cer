// Polymath Slides: drawing a text body as HTML.
//
// Each paragraph becomes a block and each run a span, marked with their place in
// the file (data-p, data-r) so the caret can be translated in both directions.

import { runsOf, OBJECT } from './text.mjs';
import { numberLabel } from './styles.mjs';
import { fontStack, lineHeightRatio, symbolText, isSymbolFont } from './fonts.mjs';
import { rgbToCss } from './color.mjs';
import { cssGradient } from './paint.mjs';
import { renderMath, isMathRun, mathHolder } from './math.mjs';
import { toPixels, pointsToPixels, round } from './units.mjs';

const ALIGN = { l: 'left', ctr: 'center', r: 'right', just: 'justify', justLow: 'justify', dist: 'justify', thaiDist: 'justify' };
const UNDERLINE_STYLES = { dbl: 'double', dotted: 'dotted', dottedHeavy: 'dotted', dash: 'dashed', dashHeavy: 'dashed', dashLong: 'dashed', dashLongHeavy: 'dashed', dotDash: 'dashed', dotDashHeavy: 'dashed', dotDotDash: 'dashed', dotDotDashHeavy: 'dashed', wavy: 'wavy', wavyHeavy: 'wavy', wavyDbl: 'wavy' };

// ---------------------------------------------------------------------------
// Fields: slide numbers and dates
// ---------------------------------------------------------------------------
const pad = value => String(value).padStart(2, '0');
export function fieldText(node, { slideNumber = null, date = new Date() } = {}) {
  const type = node.get('type', '');
  const written = node.child('a:t') ? node.child('a:t').textContent : '';
  if (type === 'slidenum') return slideNumber === null || slideNumber === undefined ? written || '‹#›' : String(slideNumber);
  const match = /^datetime(\d+)$/.exec(type);
  if (!match) return written;
  const properties = node.child('a:rPr');
  const language = (properties && properties.get('lang')) || 'en-GB';
  const format = options => { try { return new Intl.DateTimeFormat(language, options).format(date); } catch (error) { return new Intl.DateTimeFormat('en-GB', options).format(date); } };
  const time24 = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const time12 = `${date.getHours() % 12 || 12}:${pad(date.getMinutes())} ${date.getHours() < 12 ? 'AM' : 'PM'}`;
  switch (Number(match[1])) {
    case 1: return format({ year: 'numeric', month: 'numeric', day: 'numeric' });
    case 2: return format({ weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    case 3: return `${date.getDate()} ${format({ month: 'long' })} ${date.getFullYear()}`;
    case 4: return format({ year: 'numeric', month: 'long', day: 'numeric' });
    case 5: return `${date.getDate()}-${format({ month: 'short' })}-${pad(date.getFullYear() % 100)}`;
    case 6: return format({ month: 'long', year: '2-digit' });
    case 7: return format({ month: 'short', year: '2-digit' });
    case 8: return `${format({ year: 'numeric', month: 'numeric', day: 'numeric' })} ${time12}`;
    case 9: return `${format({ year: 'numeric', month: 'numeric', day: 'numeric' })} ${time12.replace(' ', `:${pad(date.getSeconds())} `)}`;
    case 10: return time24;
    case 11: return `${time24}:${pad(date.getSeconds())}`;
    case 12: return time12;
    case 13: return time12.replace(' ', `:${pad(date.getSeconds())} `);
    default: return written;
  }
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------
function lineHeightCss(spacing, lineReduction, stack, run) {
  if (spacing.points !== undefined) return `${round(pointsToPixels(spacing.points), 3)}px`;
  const percent = Math.max(0.1, spacing.percent - lineReduction);
  if (Math.abs(percent - 1) < 0.001) return 'normal';
  return String(round(lineHeightRatio(stack, run.bold, run.italic) * percent, 4));
}

export function runCss(run, paragraph, scale = 1, lineReduction = 0) {
  const shifted = run.baseline !== 0;
  const size = pointsToPixels(run.size) * scale;
  const drawn = shifted ? size * 0.66 : size;
  const stack = fontStack(isSymbolFont(run.latin) ? '' : run.latin, run.eastAsian);
  const css = [`font-size:${round(drawn, 3)}px`, `font-family:${stack}`, `line-height:${shifted ? '0' : lineHeightCss(paragraph.lineSpacing, lineReduction, stack, run)}`];
  if (run.bold) css.push('font-weight:700');
  if (run.italic) css.push('font-style:italic');
  const fill = run.fill || { kind: 'none' };
  if (fill.kind === 'solid') css.push(`color:${rgbToCss(fill.color)}`);
  else if (fill.kind === 'gradient') css.push(`background-image:${cssGradient(fill)}`, '-webkit-background-clip:text', 'background-clip:text', 'color:transparent');
  else if (fill.kind === 'pattern') css.push(`color:${rgbToCss(fill.foreground)}`);
  else css.push('color:transparent');
  if (run.spacing) css.push(`letter-spacing:${round(pointsToPixels(run.spacing) * scale, 3)}px`);
  const decorations = [];
  if (run.underline && run.underline !== 'none') decorations.push('underline');
  if (run.strike === 'sngStrike' || run.strike === 'dblStrike') decorations.push('line-through');
  if (decorations.length) {
    css.push(`text-decoration-line:${decorations.join(' ')}`);
    const style = run.strike === 'dblStrike' && decorations.length === 1 ? 'double' : UNDERLINE_STYLES[run.underline];
    if (style) css.push(`text-decoration-style:${style}`);
    if (/heavy/i.test(run.underline)) css.push(`text-decoration-thickness:${round(Math.max(2, size / 9), 1)}px`);
    if (run.underlineColor) css.push(`text-decoration-color:${rgbToCss(run.underlineColor)}`);
    else if (fill.kind === 'gradient') css.push(`text-decoration-color:${rgbToCss(fill.stops[0].color)}`);
  }
  if (run.caps === 'all') css.push('text-transform:uppercase');
  if (run.caps === 'small') css.push('font-variant-caps:small-caps');
  if (shifted) css.push(`vertical-align:${round(run.baseline * size, 2)}px`);
  if (run.highlight) css.push(`background-color:${rgbToCss(run.highlight)}`);
  if (run.outline && run.outline.fill.kind === 'solid') css.push(`-webkit-text-stroke:${round(Math.max(0.3, run.outline.width) * scale, 2)}px ${rgbToCss(run.outline.fill.color)}`, 'paint-order:stroke fill');
  if (run.effects && run.effects.shadow) {
    const { shadow } = run.effects;
    const angle = shadow.direction * Math.PI / 180;
    css.push(`text-shadow:${round(Math.cos(angle) * shadow.distance)}px ${round(Math.sin(angle) * shadow.distance)}px ${round(shadow.blur)}px ${rgbToCss(shadow.color)}`);
  } else if (run.effects && run.effects.glow) {
    const color = rgbToCss(run.effects.glow.color);
    css.push(`text-shadow:0 0 ${round(run.effects.glow.radius)}px ${color},0 0 ${round(run.effects.glow.radius / 2)}px ${color}`);
  }
  return css.join(';');
}

const spacingPixels = (spacing, size, scale) => (spacing.points !== undefined ? pointsToPixels(spacing.points) * scale : spacing.percent * pointsToPixels(size) * 1.2 * scale);

// ---------------------------------------------------------------------------
// Bodies
// ---------------------------------------------------------------------------
// options: { styles, body (properties), context, mode, prompt, media }
export function renderTextBody(textBody, options) {
  const { styles, properties, mode = 'thumb', slideNumber = null, prompt = null, media = null } = options;
  const scale = properties.fontScale || 1;
  const reduction = properties.lineReduction || 0;
  const container = document.createElement('div');
  container.className = 'text-body';
  const paragraphs = textBody ? textBody.all('a:p') : [];
  const counters = [];
  const usePrompt = prompt !== null && paragraphs.every(paragraph => !runsOf(paragraph).length);
  const shown = usePrompt ? prompt : paragraphs.map(node => ({ node }));

  shown.forEach((item, index) => {
    const node = item.node || null;
    const style = item.style || styles.paragraph(node);
    const runs = node ? runsOf(node) : [];
    const block = document.createElement('div');
    block.className = 'para';
    block.dataset.p = usePrompt ? 0 : index;
    const ending = node ? node.child('a:endParaRPr') : null;
    const firstRunProperties = runs.length ? runs[0].node.child('a:rPr') : ending;
    const leading = styles.run(style, firstRunProperties);

    const css = [`text-align:${ALIGN[style.align] || 'left'}`];
    if (style.align === 'dist' || style.align === 'thaiDist') css.push('text-align-last:justify');
    const side = style.rightToLeft ? 'right' : 'left';
    if (style.rightToLeft) css.push('direction:rtl');
    if (style.marginLeft) css.push(`padding-${side}:${round(toPixels(style.marginLeft), 3)}px`);
    if (style.marginRight) css.push(`padding-${side === 'left' ? 'right' : 'left'}:${round(toPixels(style.marginRight), 3)}px`);
    if (style.indent) css.push(`text-indent:${round(toPixels(style.indent), 3)}px`);
    const before = index === 0 && !properties.firstLastSpacing ? 0 : spacingPixels(style.before, leading.size, scale);
    const after = index === shown.length - 1 && !properties.firstLastSpacing ? 0 : spacingPixels(style.after, leading.size, scale);
    if (before) css.push(`padding-top:${round(before, 3)}px`);
    if (after) css.push(`padding-bottom:${round(after, 3)}px`);
    css.push(`tab-size:${round(toPixels(style.defaultTab), 2)}px`);
    block.style.cssText = css.join(';');

    // Bullets are drawn by CSS so that they are never part of the text.
    counters.length = Math.min(counters.length, style.level + 1);
    const { bullet } = style;
    const filled = usePrompt || runs.length > 0;
    let label = null;
    if (bullet.kind === 'char') label = symbolText(bullet.character, bullet.font);
    else if (bullet.kind === 'number' && filled) {
      const current = counters[style.level];
      const continues = current && current.scheme === bullet.scheme && current.start === bullet.start;
      counters[style.level] = { scheme: bullet.scheme, start: bullet.start, value: continues ? current.value + 1 : bullet.start };
      label = numberLabel(bullet.scheme, counters[style.level].value);
    } else if (bullet.kind === 'picture') label = '\u00a0';
    if (bullet.kind !== 'number' && filled) counters[style.level] = null;
    if (label !== null) {
      block.dataset.bullet = label;
      if (!filled) block.classList.add('is-empty');
      const size = bullet.size ? (bullet.size.points !== undefined ? pointsToPixels(bullet.size.points) : pointsToPixels(leading.size) * bullet.size.percent) : pointsToPixels(leading.size);
      const family = bullet.font && !isSymbolFont(bullet.font) ? fontStack(bullet.font, leading.eastAsian) : fontStack(isSymbolFont(leading.latin) ? '' : leading.latin, leading.eastAsian);
      block.style.setProperty('--bullet-size', `${round(size * scale, 2)}px`);
      block.style.setProperty('--bullet-font', family);
      const color = bullet.color || (leading.fill && leading.fill.kind === 'solid' ? leading.fill.color : leading.fill && leading.fill.kind === 'gradient' ? leading.fill.stops[0].color : null);
      if (color) block.style.setProperty('--bullet-color', rgbToCss(color));
      block.style.setProperty('--bullet-width', style.indent < 0 ? `${round(-toPixels(style.indent), 2)}px` : 'auto');
      block.style.setProperty('--bullet-gap', style.indent < 0 ? '0px' : '0.08em');
      if (bullet.kind === 'number') block.style.setProperty('--bullet-weight', leading.bold ? '700' : '400');
      if (bullet.kind === 'picture' && media) {
        const blip = bullet.node.child('a:blip');
        const part = blip ? options.part.related(blip.get('r:embed')) : null;
        if (part) { block.style.setProperty('--bullet-picture', `url("${media.url(part)}")`); block.classList.add('has-picture-bullet'); }
      }
    }

    if (usePrompt) {
      const span = document.createElement('span');
      span.className = 'run prompt';
      span.style.cssText = runCss(styles.run(style, item.runProperties || null), style, scale, reduction);
      span.textContent = item.text;
      block.appendChild(span);
      container.appendChild(block);
      return;
    }

    runs.forEach((run, runIndex) => {
      if (run.kind === 'break') {
        const span = document.createElement('span');
        span.className = 'run';
        span.dataset.r = runIndex;
        span.dataset.kind = 'break';
        span.style.cssText = runCss(styles.run(style, run.node.child('a:rPr')), style, scale, reduction);
        span.appendChild(document.createElement('br'));
        block.appendChild(span);
        return;
      }
      if (isMathRun(run.node)) {
        const span = document.createElement('span');
        span.className = 'run math';
        span.dataset.r = runIndex;
        span.dataset.kind = 'object';
        const holder = mathHolder(run.node);
        const inner = [...holder.descendants('a:rPr')].find(item => item.has('sz') || item.firstOf(['a:solidFill'])) || holder.descendant('a:rPr');
        const look = styles.run(style, inner);
        span.style.cssText = runCss({ ...look, bold: false, italic: false, latin: 'Cambria Math', underline: 'none' }, style, scale, reduction).replace(/font-family:[^;]+/, 'font-family:"STIX Two Math","Cambria Math","Latin Modern Math",math,serif');
        span.appendChild(renderMath(holder));
        block.appendChild(span);
        return;
      }
      const look = styles.run(style, run.node.child('a:rPr'));
      const span = document.createElement('span');
      span.className = 'run';
      span.dataset.r = runIndex;
      span.style.cssText = runCss(look, style, scale, reduction);
      if (look.lang) span.lang = look.lang;
      if (look.link && mode === 'show') { span.classList.add('has-link'); span.dataset.link = '1'; }
      let text = run.text;
      if (run.kind === 'field') {
        span.dataset.kind = 'field';
        text = fieldText(run.node, { slideNumber });
      }
      // A symbol font named only for symbols applies to the private-use characters.
      if (isSymbolFont(look.latin)) text = symbolText(text, look.latin);
      else if (isSymbolFont(look.symbol)) text = text.replace(/[\uf020-\uf0ff]/g, character => symbolText(character, look.symbol));
      if (text.indexOf('\t') >= 0) {
        text.split(/(\t)/).forEach(piece => {
          if (piece === '\t') {
            const tab = document.createElement('span');
            tab.className = 'tab';
            tab.textContent = '\t';
            span.appendChild(tab);
          } else if (piece) span.appendChild(document.createTextNode(piece));
        });
        block.classList.add('has-tabs');
        block.dataset.tabs = JSON.stringify({ stops: (style.tabs || []).map(tab => [round(toPixels(tab.position), 2), tab.align]), step: round(toPixels(style.defaultTab), 2), margin: round(toPixels(style.marginLeft), 2) });
      } else span.textContent = text === OBJECT ? '' : text;
      block.appendChild(span);
    });

    // An empty line, or a line break at the very end, needs something to stand on.
    if (!runs.length || runs[runs.length - 1].kind === 'break') {
      const filler = document.createElement('span');
      filler.className = 'run filler';
      filler.style.cssText = runCss(styles.run(style, ending || (runs.length ? runs[runs.length - 1].node.child('a:rPr') : null)), style, scale, reduction);
      filler.appendChild(document.createElement('br'));
      block.appendChild(filler);
    }
    container.appendChild(block);
  });
  if (!shown.length) {
    const block = document.createElement('div');
    block.className = 'para';
    block.dataset.p = 0;
    container.appendChild(block);
  }
  return container;
}

// Tab stops depend on where the text before them ends, so they are set once the
// text has been laid out.
export function layoutTabs(root) {
  for (const block of root.querySelectorAll('.para.has-tabs')) {
    const { stops, step, margin } = JSON.parse(block.dataset.tabs);
    const box = block.getBoundingClientRect();
    if (!box.width) continue;
    const zoom = box.width / block.offsetWidth || 1;
    const tabs = [...block.querySelectorAll('.tab')];
    for (const tab of tabs) tab.style.width = '0px';
    tabs.forEach((tab, index) => {
      const start = (tab.getBoundingClientRect().left - box.left) / zoom;
      const own = stops.find(stop => stop[0] > start + 0.5);
      let stop = own ? own[0] : null;
      if (stop === null && margin > start + 0.5) stop = margin;
      if (stop === null) stop = (Math.floor((start + 0.5) / step) + 1) * step;
      let width = stop - start;
      if (own && own[1] !== 'l') {
        const range = document.createRange();
        range.setStartAfter(tab);
        if (tabs[index + 1]) range.setEndBefore(tabs[index + 1]); else range.setEndAfter(block.lastChild);
        const following = range.getBoundingClientRect().width / zoom;
        width -= own[1] === 'ctr' ? following / 2 : following;
      }
      tab.style.width = `${Math.max(1, round(width, 2))}px`;
    });
  }
}

export const TEXT_CSS = `
.text-body{position:relative;outline:none;white-space:pre-wrap;overflow-wrap:break-word;word-break:normal;font-kerning:normal;font-size:0;line-height:0;min-width:1px}
.para{font-size:0;line-height:0;position:relative}
.para[data-bullet]::before{content:attr(data-bullet);display:inline-block;box-sizing:border-box;min-width:var(--bullet-width);margin-right:var(--bullet-gap);text-indent:0;text-align:left;font-size:var(--bullet-size);font-family:var(--bullet-font);color:var(--bullet-color);font-weight:var(--bullet-weight,400);line-height:0;white-space:pre}
.para.is-empty[data-bullet]::before{visibility:hidden}
.para.has-picture-bullet::before{background:var(--bullet-picture) left center/contain no-repeat;height:var(--bullet-size)}
.tab{display:inline-block;white-space:pre;overflow:hidden;height:1em;vertical-align:baseline;tab-size:1}
.run.math math{font-family:inherit;line-height:normal}
.run.math{display:inline-block;text-indent:0}
`;
