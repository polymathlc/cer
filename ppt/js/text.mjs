// Polymath Slides: editing text.
//
// Works directly on a text body (<p:txBody>, <a:txBody>) as PowerPoint stores it:
// paragraphs of runs. A position is { p, o }: which paragraph, and how many
// characters in. A line break, a field (a slide number, a date) or an equation
// counts as one character, because the caret steps over it in one go.

import { element, textElement, serializeXml, cleanText } from './xml.mjs';
import { ORDER, FILL_GROUP, BULLET_GROUP } from './schema.mjs';

export const LINE_BREAK = '\v';
export const OBJECT = '\ufffc';
const RUN_NAMES = new Set(['a:r', 'a:br', 'a:fld', 'a14:m', 'mc:AlternateContent']);

export const DEFAULT_LANGUAGE = 'en-GB';

export function paragraphsOf(body) { return body.all('a:p'); }

// [{ node, start, length, text, kind }]
export function runsOf(paragraph) {
  const runs = [];
  let start = 0;
  for (const node of paragraph.children) {
    if (!node.name || !RUN_NAMES.has(node.name)) continue;
    let text;
    let kind;
    if (node.name === 'a:r') { kind = 'text'; const holder = node.child('a:t'); text = holder ? holder.textContent : ''; }
    else if (node.name === 'a:br') { kind = 'break'; text = LINE_BREAK; }
    else { kind = node.name === 'a:fld' ? 'field' : 'object'; text = OBJECT; }
    runs.push({ node, start, length: text.length, text, kind });
    start += text.length;
  }
  return runs;
}
export function paragraphLength(paragraph) {
  let length = 0;
  for (const run of runsOf(paragraph)) length += run.length;
  return length;
}
// The paragraph as characters, with one character for each break or field.
export function paragraphCharacters(paragraph) { return runsOf(paragraph).map(run => run.text).join(''); }

// The paragraph as a person reads it.
export function paragraphText(paragraph) {
  return runsOf(paragraph).map(run => {
    if (run.kind === 'break') return '\n';
    if (run.kind === 'field') { const text = run.node.child('a:t'); return text ? text.textContent : ''; }
    if (run.kind === 'object') return [...run.node.descendants('m:t')].map(node => node.textContent).join('');
    return run.text;
  }).join('');
}
export function bodyText(body) { return body ? paragraphsOf(body).map(paragraphText).join('\n') : ''; }

export const comparePositions = (a, b) => a.p - b.p || a.o - b.o;
export const samePosition = (a, b) => a.p === b.p && a.o === b.o;
export function orderedRange(anchor, focus) {
  return comparePositions(anchor, focus) <= 0 ? { from: anchor, to: focus } : { from: focus, to: anchor };
}
export function clampPosition(body, position) {
  const paragraphs = paragraphsOf(body);
  if (!paragraphs.length) return { p: 0, o: 0 };
  const p = Math.min(Math.max(0, position.p), paragraphs.length - 1);
  return { p, o: Math.min(Math.max(0, position.o), paragraphLength(paragraphs[p])) };
}
export const startOfBody = () => ({ p: 0, o: 0 });
export function endOfBody(body) {
  const paragraphs = paragraphsOf(body);
  return { p: Math.max(0, paragraphs.length - 1), o: paragraphs.length ? paragraphLength(paragraphs[paragraphs.length - 1]) : 0 };
}

function ensureParagraph(body) {
  if (!body.child('a:p')) body.append(element('a:p', null, [element('a:endParaRPr', { lang: DEFAULT_LANGUAGE })]));
}

const asRunProperties = (node, name) => {
  if (!node) return element(name, { lang: DEFAULT_LANGUAGE });
  const copy = node.clone();
  copy.name = name;
  copy.set('dirty', null);
  copy.set('err', null);
  return copy;
};

// Makes sure a run starts exactly at `offset`, and returns the child to insert before.
function splitAt(paragraph, offset) {
  for (const run of runsOf(paragraph)) {
    if (run.start >= offset) return run.node;
    if (offset < run.start + run.length) {
      const holder = run.node.child('a:t');
      const right = run.node.clone();
      right.child('a:t').textContent = run.text.slice(offset - run.start);
      holder.textContent = run.text.slice(0, offset - run.start);
      paragraph.insertAfter(run.node, right);
      return right;
    }
  }
  return paragraph.child('a:endParaRPr');
}

// The formatting new text takes at a position: that of the character before it,
// or after it at the start of a paragraph.
export function runPropertiesAt(body, position) {
  const paragraph = paragraphsOf(body)[position.p];
  if (!paragraph) return null;
  const runs = runsOf(paragraph);
  const usable = runs.filter(run => run.kind === 'text' || run.kind === 'field' || run.kind === 'break');
  const before = usable.filter(run => run.start < position.o && run.start + run.length >= position.o).pop();
  const chosen = before || usable.find(run => run.start >= position.o) || usable[usable.length - 1];
  if (chosen && chosen.node.child('a:rPr')) return chosen.node.child('a:rPr');
  if (chosen) return null;
  return paragraph.child('a:endParaRPr');
}

export function insertText(body, position, text, properties = null) {
  ensureParagraph(body);
  let at = clampPosition(body, position);
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  lines.forEach((line, index) => {
    if (index) at = splitParagraph(body, at);
    // Line breaks travel as vertical tabs, which XML itself forbids, so split first.
    const pieces = line.split(LINE_BREAK).map(cleanText);
    pieces.forEach((piece, pieceIndex) => {
      if (pieceIndex) at = insertBreak(body, at);
      if (piece) at = insertPlain(body, at, piece, properties);
    });
  });
  return at;
}

function insertPlain(body, position, text, properties) {
  const paragraph = paragraphsOf(body)[position.p];
  const runs = runsOf(paragraph);
  if (!properties) {
    const host = runs.filter(run => run.kind === 'text' && run.start <= position.o && run.start + run.length >= position.o);
    const run = host.find(item => item.start < position.o) || (host.length && host[0].start === 0 ? host[0] : null);
    // Typing just after a link should not extend the link.
    const link = run && run.node.child('a:rPr') ? run.node.child('a:rPr').child('a:hlinkClick') : null;
    if (run && !(link && position.o === run.start + run.length)) {
      const local = position.o - run.start;
      run.node.child('a:t').textContent = run.text.slice(0, local) + text + run.text.slice(local);
      return { p: position.p, o: position.o + text.length };
    }
  }
  const source = properties || runPropertiesAt(body, position);
  const runProperties = asRunProperties(source, 'a:rPr');
  if (!properties) runProperties.remove('a:hlinkClick', 'a:hlinkMouseOver');
  const node = element('a:r', null, [runProperties, textElement('a:t', text)]);
  const before = splitAt(paragraph, position.o);
  if (before) paragraph.insertBefore(before, node); else paragraph.append(node);
  return { p: position.p, o: position.o + text.length };
}

export function insertBreak(body, position) {
  const at = clampPosition(body, position);
  const paragraph = paragraphsOf(body)[at.p];
  const properties = asRunProperties(runPropertiesAt(body, at), 'a:rPr');
  properties.remove('a:hlinkClick', 'a:hlinkMouseOver');
  const node = element('a:br', null, [properties]);
  const before = splitAt(paragraph, at.o);
  if (before) paragraph.insertBefore(before, node); else paragraph.append(node);
  return { p: at.p, o: at.o + 1 };
}

// Puts a ready-made run (a field, an equation) at a position.
export function insertRun(body, position, node) {
  ensureParagraph(body);
  const at = clampPosition(body, position);
  const paragraph = paragraphsOf(body)[at.p];
  const before = splitAt(paragraph, at.o);
  if (before) paragraph.insertBefore(before, node); else paragraph.append(node);
  const holder = node.name === 'a:r' && node.child('a:t') ? node.child('a:t').textContent.length : 1;
  return { p: at.p, o: at.o + holder };
}

export function splitParagraph(body, position) {
  ensureParagraph(body);
  const at = clampPosition(body, position);
  const paragraph = paragraphsOf(body)[at.p];
  const ending = asRunProperties(runPropertiesAt(body, at), 'a:endParaRPr');
  ending.remove('a:hlinkClick', 'a:hlinkMouseOver');
  const next = element('a:p');
  const properties = paragraph.child('a:pPr');
  if (properties) next.append(properties.clone());
  const first = splitAt(paragraph, at.o);
  if (first && first.name !== 'a:endParaRPr') {
    const index = paragraph.children.indexOf(first);
    for (const node of paragraph.children.slice(index)) if (node.name) next.append(node);
  }
  if (!next.child('a:endParaRPr')) next.append(ending);
  if (!paragraph.child('a:endParaRPr') && !runsOf(paragraph).length) paragraph.append(ending.clone());
  body.insertAfter(paragraph, next);
  return { p: at.p + 1, o: 0 };
}

// The spaces and tabs a paragraph starts with: how far in its words begin. Ordinary,
// no-break and full-width (Chinese) spaces all count, as do tabs.
const INDENT = /^[ \t\u00a0\u3000]*/;
export function leadingIndent(paragraph) { return paragraph ? INDENT.exec(paragraphCharacters(paragraph))[0] : ''; }

// True when a paragraph holds nothing but its indent: spaces or tabs and no words.
export function onlyIndent(paragraph) {
  const characters = paragraph ? paragraphCharacters(paragraph) : '';
  return Boolean(characters) && INDENT.exec(characters)[0].length === characters.length;
}

// Return as in PowerPoint: the new paragraph keeps the alignment, level, indent and bullet
// of the one it came from (splitParagraph copies a:pPr), and when the line was pushed
// in with spaces or tabs, the new line starts just as far in, under the first word.
// A caret still inside the indent splits plainly, so Return there moves the line down.
export function splitParagraphAligned(body, position) {
  const at = clampPosition(body, position);
  const indent = leadingIndent(paragraphsOf(body)[at.p]);
  const next = splitParagraph(body, at);
  if (!indent || at.o < indent.length) return next;
  return insertText(body, next, indent);
}

export function deleteRange(body, start, end) {
  const { from, to } = orderedRange(clampPosition(body, start), clampPosition(body, end));
  if (samePosition(from, to)) return from;
  const paragraphs = paragraphsOf(body);
  const first = paragraphs[from.p];
  const last = paragraphs[to.p];
  const kept = runPropertiesAt(body, { p: from.p, o: from.o + 1 }) || runPropertiesAt(body, from);
  const keptProperties = kept ? asRunProperties(kept, 'a:endParaRPr') : null;
  if (from.p === to.p) {
    splitAt(first, to.o);
    splitAt(first, from.o);
    for (const run of runsOf(first)) if (run.start >= from.o && run.start + run.length <= to.o && (run.length || run.start > from.o)) run.node.detach();
  } else {
    const firstWasEmpty = paragraphLength(first) === 0;
    splitAt(first, from.o);
    for (const run of runsOf(first)) if (run.start >= from.o) run.node.detach();
    splitAt(last, to.o);
    const ending = first.child('a:endParaRPr');
    for (const run of runsOf(last)) {
      if (run.start < to.o) continue;
      if (ending) first.insertBefore(ending, run.node); else first.append(run.node);
    }
    if (firstWasEmpty) {
      first.remove('a:pPr');
      const properties = last.child('a:pPr');
      if (properties) first.insertAt(0, properties.clone());
    }
    for (let index = from.p + 1; index <= to.p; index += 1) paragraphs[index].detach();
  }
  if (!runsOf(first).length && keptProperties) {
    keptProperties.remove('a:hlinkClick', 'a:hlinkMouseOver');
    const ending = first.child('a:endParaRPr');
    if (ending) ending.replaceWith(keptProperties); else first.append(keptProperties);
  }
  return from;
}

// ---- formatting --------------------------------------------------------------
const signature = node => {
  if (!node) return '';
  const copy = node.clone();
  for (const name of ['dirty', 'err', 'smtClean']) copy.set(name, null);
  copy.name = 'a:rPr';
  return serializeXml(copy, { declaration: false });
};
export function mergeRuns(paragraph) {
  const runs = runsOf(paragraph);
  for (let index = runs.length - 1; index > 0; index -= 1) {
    const left = runs[index - 1];
    const right = runs[index];
    if (left.kind !== 'text' || right.kind !== 'text') continue;
    if (signature(left.node.child('a:rPr')) !== signature(right.node.child('a:rPr'))) continue;
    left.node.child('a:t').textContent = left.node.child('a:t').textContent + right.node.child('a:t').textContent;
    right.node.detach();
  }
}

const isWordCharacter = character => Boolean(character) && /[\p{L}\p{N}_'’]/u.test(character);
export function wordRange(body, position) {
  const paragraph = paragraphsOf(body)[position.p];
  if (!paragraph) return { from: position, to: position };
  const characters = paragraphCharacters(paragraph);
  let start = position.o;
  let end = position.o;
  while (start > 0 && isWordCharacter(characters[start - 1])) start -= 1;
  while (end < characters.length && isWordCharacter(characters[end])) end += 1;
  return { from: { p: position.p, o: start }, to: { p: position.p, o: end } };
}

// change(rPr) is called for every run between two positions, and for the
// paragraph-end marks the range covers so that later typing matches.
export function formatRuns(body, start, end, change) {
  const { from, to } = orderedRange(clampPosition(body, start), clampPosition(body, end));
  const paragraphs = paragraphsOf(body);
  for (let index = from.p; index <= to.p; index += 1) {
    const paragraph = paragraphs[index];
    const length = paragraphLength(paragraph);
    const first = index === from.p ? from.o : 0;
    const last = index === to.p ? to.o : length;
    if (last > first) {
      splitAt(paragraph, last);
      splitAt(paragraph, first);
      for (const run of runsOf(paragraph)) {
        if (run.start < first || run.start + run.length > last || run.kind === 'object') continue;
        let properties = run.node.child('a:rPr');
        if (!properties) {
          properties = element('a:rPr', { lang: DEFAULT_LANGUAGE });
          run.node.insertAt(0, properties);
        }
        change(properties);
      }
    }
    if (last === length && (index < to.p || first === 0)) {
      let ending = paragraph.child('a:endParaRPr');
      if (!ending) {
        const runs = runsOf(paragraph);
        ending = asRunProperties(runs.length ? runs[runs.length - 1].node.child('a:rPr') : null, 'a:endParaRPr');
        ending.remove('a:hlinkClick', 'a:hlinkMouseOver');
        paragraph.append(ending);
      }
      change(ending);
    }
    mergeRuns(paragraph);
  }
}

export function formatParagraphs(body, start, end, change) {
  const { from, to } = orderedRange(clampPosition(body, start), clampPosition(body, end));
  const paragraphs = paragraphsOf(body);
  for (let index = from.p; index <= to.p; index += 1) {
    const paragraph = paragraphs[index];
    let properties = paragraph.child('a:pPr');
    if (!properties) {
      properties = element('a:pPr');
      paragraph.insertAt(0, properties);
    }
    change(properties, paragraph, index);
    if (!Object.keys(properties.attributes).length && !properties.children.length) properties.detach();
  }
}

export const setRunFill = (properties, fillNode) => properties.replaceGroup(FILL_GROUP, fillNode, ORDER.run);
export function setRunFont(properties, typeface) {
  properties.remove('a:latin', 'a:ea', 'a:cs', 'a:sym');
  if (!typeface) return;
  properties.place(element('a:latin', { typeface }), ORDER.run);
  if (/[\u3000-\u9fff\uac00-\ud7af]/.test(typeface) || /PingFang|Songti|Kaiti|Heiti|YaHei|SimSun|SimHei|Hiragino|CJK/i.test(typeface)) {
    properties.place(element('a:ea', { typeface }), ORDER.run);
  } else if (!typeface.startsWith('+')) properties.place(element('a:cs', { typeface }), ORDER.run);
}
export function setSpacing(properties, name, value) {
  properties.remove(name);
  if (!value) return;
  const inner = value.percent !== undefined ? element('a:spcPct', { val: Math.round(value.percent * 100000) }) : element('a:spcPts', { val: Math.round(value.points * 100) });
  properties.place(element(name, null, [inner]), ORDER.paragraph);
}
// bullet: null (none), { character, font }, or { scheme, start }
export function setBullet(properties, bullet) {
  properties.remove(...BULLET_GROUP, 'a:buFont', 'a:buFontTx');
  if (!bullet) {
    properties.place(element('a:buNone'), ORDER.paragraph);
    return;
  }
  if (bullet.font) properties.place(element('a:buFont', { typeface: bullet.font }), ORDER.paragraph);
  if (bullet.scheme) {
    const node = element('a:buAutoNum', { type: bullet.scheme });
    if (bullet.start && bullet.start !== 1) node.set('startAt', bullet.start);
    properties.place(node, ORDER.paragraph);
  } else properties.place(element('a:buChar', { char: bullet.character }), ORDER.paragraph);
}

const CLEARABLE_RUN_ATTRIBUTES = ['sz', 'b', 'i', 'u', 'strike', 'kern', 'cap', 'spc', 'normalizeH', 'baseline'];
export function clearRunFormatting(properties) {
  for (const name of CLEARABLE_RUN_ATTRIBUTES) properties.set(name, null);
  for (const node of [...properties.elements]) if (!['a:hlinkClick', 'a:hlinkMouseOver', 'a:extLst'].includes(node.name)) node.detach();
}

// ---- case --------------------------------------------------------------------
export function changeCase(body, start, end, mode) {
  const { from, to } = orderedRange(clampPosition(body, start), clampPosition(body, end));
  const paragraphs = paragraphsOf(body);
  for (let index = from.p; index <= to.p; index += 1) {
    const paragraph = paragraphs[index];
    const characters = paragraphCharacters(paragraph);
    const first = index === from.p ? from.o : 0;
    const last = index === to.p ? to.o : characters.length;
    let startOfSentence = true;
    const convert = (character, offset) => {
      const previous = characters[offset - 1];
      switch (mode) {
        case 'upper': return character.toLocaleUpperCase();
        case 'lower': return character.toLocaleLowerCase();
        case 'title': return isWordCharacter(previous) ? character.toLocaleLowerCase() : character.toLocaleUpperCase();
        case 'toggle': return character === character.toLocaleUpperCase() ? character.toLocaleLowerCase() : character.toLocaleUpperCase();
        case 'sentence': {
          const letter = /\p{L}/u.test(character);
          const result = letter ? (startOfSentence ? character.toLocaleUpperCase() : character.toLocaleLowerCase()) : character;
          if (letter || /\p{N}/u.test(character)) startOfSentence = false;
          if (/[.!?\v]/.test(character)) startOfSentence = true;
          return result;
        }
        default: return character;
      }
    };
    for (const run of runsOf(paragraph)) {
      if (run.kind !== 'text') continue;
      let text = '';
      for (let offset = 0; offset < run.length; offset += 1) {
        const position = run.start + offset;
        const converted = position >= first && position < last ? convert(run.text[offset], position) : run.text[offset];
        text += converted.length === 1 ? converted : run.text[offset];
      }
      run.node.child('a:t').textContent = text;
    }
  }
}

// ---- moving paragraphs in and out of a selection -------------------------------
// The selected paragraphs as their own nodes, for the clipboard.
export function copyRange(body, start, end) {
  const { from, to } = orderedRange(clampPosition(body, start), clampPosition(body, end));
  const copy = body.clone();
  deleteRange(copy, to, endOfBody(copy));
  const trimmed = deleteRange(copy, startOfBody(), { p: from.p, o: from.o });
  if (from.p > 0 && trimmed) {
    const source = paragraphsOf(body)[from.p].child('a:pPr');
    const target = paragraphsOf(copy)[0];
    target.remove('a:pPr');
    if (source) target.insertAt(0, source.clone());
  }
  return paragraphsOf(copy);
}
export function insertParagraphs(body, position, paragraphs, { keepParagraphs = true } = {}) {
  ensureParagraph(body);
  let at = clampPosition(body, position);
  paragraphs.forEach((source, index) => {
    if (index) at = splitParagraph(body, at);
    const target = paragraphsOf(body)[at.p];
    const wasEmpty = paragraphLength(target) === 0;
    const properties = source.child('a:pPr');
    if (keepParagraphs && properties && (wasEmpty || index)) {
      target.remove('a:pPr');
      target.insertAt(0, properties.clone());
    }
    for (const run of runsOf(source)) at = insertRun(body, at, run.node.clone());
    mergeRuns(target);
  });
  return at;
}

// ---- find and replace ----------------------------------------------------------
export function findInBody(body, needle, { matchCase = false, wholeWord = false } = {}) {
  const found = [];
  if (!needle) return found;
  const wanted = matchCase ? needle : needle.toLocaleLowerCase();
  paragraphsOf(body).forEach((paragraph, p) => {
    const characters = paragraphCharacters(paragraph);
    const searched = matchCase ? characters : characters.toLocaleLowerCase();
    if (searched.length !== characters.length) return;
    let index = searched.indexOf(wanted);
    while (index >= 0) {
      const end = index + wanted.length;
      if (!wholeWord || (!isWordCharacter(characters[index - 1]) && !isWordCharacter(characters[end]))) found.push({ from: { p, o: index }, to: { p, o: end }, words: characters.slice(index, end) });
      index = searched.indexOf(wanted, Math.max(end, index + 1));
    }
  });
  return found;
}
export function replaceRange(body, from, to, text) {
  const properties = runPropertiesAt(body, { p: from.p, o: from.o + 1 });
  const kept = properties ? properties.clone() : null;
  const at = deleteRange(body, from, to);
  const end = text ? insertText(body, at, text, kept) : at;
  mergeRuns(paragraphsOf(body)[end.p]);
  return end;
}

// Replaces everything, keeping the look of the first paragraph and run.
export function setBodyText(body, text) {
  const first = body.child('a:p');
  const properties = first ? first.child('a:pPr') : null;
  const runs = first ? runsOf(first) : [];
  const runProperties = runs.length ? runs[0].node.child('a:rPr') : first ? first.child('a:endParaRPr') : null;
  const kept = runProperties ? asRunProperties(runProperties, 'a:rPr') : element('a:rPr', { lang: DEFAULT_LANGUAGE });
  body.remove('a:p');
  for (const line of cleanText(text).split('\n')) {
    const paragraph = element('a:p');
    if (properties) paragraph.append(properties.clone());
    if (line) paragraph.append(element('a:r', null, [kept.clone(), textElement('a:t', line)]));
    else paragraph.append(asRunProperties(kept, 'a:endParaRPr'));
    body.append(paragraph);
  }
}
