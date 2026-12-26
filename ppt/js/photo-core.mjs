// Polymath Slides: the rules of the Photo editor, without a screen.
//
// Everything here works on plain arrays so it can be checked in Node:
//   • the tools and actions, each with its name, what it does (the hover helper),
//     the shortcut it suggests and its icon;
//   • keyboard shortcuts: reading a key press, suggesting a free shortcut, giving a
//     shortcut to one item only, and the person's own choices (hidden icons, the
//     shortcut bar, their own keys);
//   • picking pixels: flood fill and the magic wand (by colour, touching or not),
//     the edges of a selection for the moving dashed line;
//   • changing pixels: brightness and contrast, hue and saturation, greys, invert,
//     threshold, posterise, auto contrast, levels, sharpen and box blur.
// Pixels are RGBA, 4 bytes each, rows top to bottom, as in ImageData.

// ---------------------------------------------------------------------------
// Tools (one is chosen at a time) and actions (run once)
// ---------------------------------------------------------------------------
// `keys` are the shortcuts suggested first, in order; the first is the default.
export const TOOLS = [
  { id: 'move', name: 'Move', icon: 'move-tool', group: 'select', keys: ['v'], help: 'Drag to move the chosen layer. With a selection, moves only the selected pixels. Arrow keys nudge by one pixel (Shift: ten).' },
  { id: 'marquee', name: 'Rectangular marquee', icon: 'marquee', group: 'select', keys: ['m'], help: 'Drag a rectangle to select part of the picture. Hold Shift as you start to add, Alt to take away. Hold Shift while dragging for a square.' },
  { id: 'ellipse-marquee', name: 'Elliptical marquee', icon: 'marquee-ellipse', group: 'select', keys: ['shift+m'], help: 'Drag an oval to select part of the picture. Hold Shift as you start to add, Alt to take away. Hold Shift while dragging for a circle.' },
  { id: 'lasso', name: 'Lasso', icon: 'lasso', group: 'select', keys: ['l'], help: 'Draw round an area by hand to select it. Let go to close the shape.' },
  { id: 'polygon-lasso', name: 'Polygonal lasso', icon: 'poly-lasso', group: 'select', keys: ['shift+l'], help: 'Click corner after corner to select an area with straight sides. Double-click, or click the first corner, to close it.' },
  { id: 'wand', name: 'Magic wand', icon: 'magic-wand', group: 'select', keys: ['w'], help: 'Click a colour to select every pixel of a similar colour around it. Tolerance sets how similar; untick Contiguous to select that colour everywhere.' },
  { id: 'crop', name: 'Crop', icon: 'crop', group: 'select', keys: ['c'], help: 'Drag the part of the picture to keep, then press Enter or Apply crop. Escape cancels.' },
  { id: 'eyedropper', name: 'Eyedropper', icon: 'pick-colour', group: 'select', keys: ['i'], help: 'Click to take a colour from the picture as the foreground colour. Alt-click takes it as the background colour.' },
  { id: 'brush', name: 'Brush', icon: 'paint-brush', group: 'paint', keys: ['b'], help: 'Paint soft strokes in the foreground colour. Set size, hardness and opacity above. [ and ] make the brush smaller or bigger.' },
  { id: 'pencil', name: 'Pencil', icon: 'pencil-tool', group: 'paint', keys: ['n'], help: 'Draw crisp, hard-edged lines pixel by pixel in the foreground colour. Good for pixel art and fine fixes.' },
  { id: 'eraser', name: 'Eraser', icon: 'eraser', group: 'paint', keys: ['e'], help: 'Rub out pixels on the chosen layer so what is underneath shows through.' },
  { id: 'clone', name: 'Clone stamp', icon: 'clone-stamp', group: 'paint', keys: ['s'], help: 'Alt-click (Option-click on a Mac) to pick a source spot, then paint to copy that spot somewhere else. Great for hiding marks and copying texture.' },
  { id: 'history', name: 'History stamp', icon: 'history-brush', group: 'paint', keys: ['y'], help: 'Paint back an earlier state of the picture. Choose which state in the History panel by clicking the stamp beside it (the opening picture to begin with).' },
  { id: 'bucket', name: 'Fill (paint bucket)', icon: 'fill', group: 'paint', keys: ['g'], help: 'Click to fill an area of similar colour with the foreground colour. Inside a selection, only the selection is filled.' },
  { id: 'gradient', name: 'Gradient', icon: 'gradient', group: 'paint', keys: ['shift+g'], help: 'Drag to blend from the foreground colour to the background colour (or to clear). Choose straight or round above.' },
  { id: 'blur', name: 'Blur', icon: 'blur-tool', group: 'retouch', keys: ['r'], help: 'Paint to soften the picture where you brush. Strength sets how much.' },
  { id: 'sharpen', name: 'Sharpen', icon: 'sharpen-tool', group: 'retouch', keys: ['shift+r'], help: 'Paint to make edges crisper where you brush. Strength sets how much.' },
  { id: 'smudge', name: 'Smudge', icon: 'smudge', group: 'retouch', keys: ['j'], help: 'Drag to push colours along, like a finger through wet paint.' },
  { id: 'dodge', name: 'Dodge (lighten)', icon: 'dodge', group: 'retouch', keys: ['o'], help: 'Paint to lighten parts of the picture. Exposure sets how much.' },
  { id: 'burn', name: 'Burn (darken)', icon: 'burn', group: 'retouch', keys: ['shift+o'], help: 'Paint to darken parts of the picture. Exposure sets how much.' },
  { id: 'text', name: 'Text', icon: 'type-tool', group: 'draw', keys: ['t'], help: 'Click where the words should go and type. Press Enter to place them on a new layer, Shift+Enter for a new line, Escape to cancel.' },
  { id: 'rectangle', name: 'Rectangle', icon: 'rect-tool', group: 'draw', keys: ['u'], help: 'Drag to draw a rectangle on a new layer. Hold Shift for a square. Fill and outline are set above.' },
  { id: 'ellipse', name: 'Ellipse', icon: 'ellipse-tool', group: 'draw', keys: ['shift+u'], help: 'Drag to draw an oval on a new layer. Hold Shift for a circle.' },
  { id: 'line', name: 'Line', icon: 'line-tool', group: 'draw', keys: ['k'], help: 'Drag to draw a straight line on a new layer. Hold Shift to keep it level, upright or at 45°.' },
  { id: 'hand', name: 'Hand', icon: 'hand', group: 'view', keys: ['h'], help: 'Drag to move round the picture when zoomed in. Hold the Space bar to use it for a moment with any tool.' },
  { id: 'zoom', name: 'Zoom', icon: 'zoom-in', group: 'view', keys: ['z'], help: 'Click to zoom in, Alt-click to zoom out. Ctrl/⌘ + 0 fits the picture to the window.' },
];

export const ACTIONS = [
  { id: 'undo', name: 'Undo', icon: 'undo', group: 'Edit', keys: ['mod+z'], help: 'Take back the last change. Every change is also listed in the History panel.' },
  { id: 'redo', name: 'Redo', icon: 'redo', group: 'Edit', keys: ['mod+shift+z', 'mod+y'], help: 'Put back the change you took back.' },
  { id: 'cut', name: 'Cut', icon: 'cut', group: 'Edit', keys: ['mod+x'], help: 'Copy the selected pixels and clear them from the layer.' },
  { id: 'copy', name: 'Copy', icon: 'copy', group: 'Edit', keys: ['mod+c'], help: 'Copy the selected pixels (or the whole layer) so they can be pasted.' },
  { id: 'paste', name: 'Paste as new layer', icon: 'paste', group: 'Edit', keys: ['mod+v'], help: 'Paste copied pixels, or a picture copied from elsewhere, as a new layer.' },
  { id: 'clear', name: 'Delete selected pixels', icon: 'trash', group: 'Edit', keys: ['delete', 'backspace'], help: 'Clear the selected pixels on the chosen layer to transparent.' },
  { id: 'fillSelection', name: 'Fill with foreground colour', icon: 'fill', group: 'Edit', keys: ['alt+backspace', 'alt+delete'], help: 'Fill the selection (or the whole layer) with the foreground colour.' },
  { id: 'fillBackground', name: 'Fill with background colour', icon: 'background', group: 'Edit', keys: ['mod+backspace', 'mod+delete'], help: 'Fill the selection (or the whole layer) with the background colour.' },
  { id: 'strokeSelection', name: 'Outline the selection', icon: 'outline', group: 'Edit', keys: [], help: 'Draw a line round the edge of the selection in the foreground colour, as wide as the brush.' },
  { id: 'swapColours', name: 'Swap colours', icon: 'swap-colours', group: 'Edit', keys: ['x'], help: 'Swap the foreground and background colours.' },
  { id: 'defaultColours', name: 'Black and white', icon: 'default-colours', group: 'Edit', keys: ['d'], help: 'Set the foreground to black and the background to white.' },
  { id: 'brushSmaller', name: 'Smaller brush', icon: 'minus', group: 'Edit', keys: ['['], help: 'Make the brush (and every painting tool) smaller.' },
  { id: 'brushBigger', name: 'Bigger brush', icon: 'plus', group: 'Edit', keys: [']'], help: 'Make the brush (and every painting tool) bigger.' },
  { id: 'selectAll', name: 'Select all', icon: 'marquee', group: 'Select', keys: ['mod+a'], help: 'Select the whole picture.' },
  { id: 'deselect', name: 'Deselect', icon: 'deselect', group: 'Select', keys: ['mod+d'], help: 'Remove the selection, so tools work on the whole layer again.' },
  { id: 'reselect', name: 'Reselect', icon: 'marquee', group: 'Select', keys: ['mod+shift+d'], help: 'Bring back the selection you last removed.' },
  { id: 'invertSelection', name: 'Invert selection', icon: 'invert-selection', group: 'Select', keys: ['mod+shift+i'], help: 'Select everything that is not selected now, and nothing that is.' },
  { id: 'featherSelection', name: 'Feather selection…', icon: 'feather', group: 'Select', keys: ['shift+f6'], help: 'Soften the edge of the selection so changes fade in and out.' },
  { id: 'growSelection', name: 'Expand selection by 1 px', icon: 'plus', group: 'Select', keys: [], help: 'Make the selection a pixel bigger all round.' },
  { id: 'selectLayer', name: 'Select layer pixels', icon: 'layers', group: 'Select', keys: [], help: 'Select every pixel of the chosen layer that is not clear.' },
  { id: 'newLayer', name: 'New layer', icon: 'new-layer', group: 'Layer', keys: ['mod+shift+n'], help: 'Add an empty layer above the chosen one, to paint on without touching the picture below.' },
  { id: 'duplicateLayer', name: 'Duplicate layer', icon: 'duplicate', group: 'Layer', keys: ['mod+j'], help: 'Copy the chosen layer. With a selection, copies only the selected pixels to a new layer.' },
  { id: 'deleteLayer', name: 'Delete layer', icon: 'trash', group: 'Layer', keys: [], help: 'Remove the chosen layer.' },
  { id: 'mergeDown', name: 'Merge down', icon: 'merge', group: 'Layer', keys: ['mod+e'], help: 'Join the chosen layer with the one below it.' },
  { id: 'flatten', name: 'Flatten image', icon: 'flatten', group: 'Layer', keys: ['mod+shift+e'], help: 'Join every visible layer into one.' },
  { id: 'layerUp', name: 'Bring layer forward', icon: 'chevron-up', group: 'Layer', keys: ['mod+]'], help: 'Move the chosen layer one step up, in front of the one above.' },
  { id: 'layerDown', name: 'Send layer backward', icon: 'chevron-down', group: 'Layer', keys: ['mod+['], help: 'Move the chosen layer one step down, behind the one below.' },
  { id: 'imageSize', name: 'Image size…', icon: 'image-size', group: 'Image', keys: ['mod+alt+i'], help: 'Make the whole picture bigger or smaller (resample).' },
  { id: 'canvasSize', name: 'Canvas size…', icon: 'slide-size', group: 'Image', keys: ['mod+alt+c'], help: 'Add space round the picture, or trim it, without stretching anything.' },
  { id: 'cropToSelection', name: 'Crop to selection', icon: 'crop', group: 'Image', keys: [], help: 'Cut the picture down to the box round the selection.' },
  { id: 'trim', name: 'Trim clear edges', icon: 'fit', group: 'Image', keys: [], help: 'Cut away clear rows and columns round the edge of the picture.' },
  { id: 'rotateRight', name: 'Rotate 90° right', icon: 'rotate-right', group: 'Image', keys: [], help: 'Turn the whole picture a quarter turn clockwise.' },
  { id: 'rotateLeft', name: 'Rotate 90° left', icon: 'rotate-left', group: 'Image', keys: [], help: 'Turn the whole picture a quarter turn anticlockwise.' },
  { id: 'flipAcross', name: 'Flip horizontal', icon: 'flip-across', group: 'Image', keys: [], help: 'Mirror the whole picture left to right.' },
  { id: 'flipDown', name: 'Flip vertical', icon: 'flip-down', group: 'Image', keys: [], help: 'Mirror the whole picture top to bottom.' },
  { id: 'flipLayer', name: 'Flip layer horizontal', icon: 'flip-across', group: 'Layer', keys: [], help: 'Mirror only the chosen layer left to right.' },
  { id: 'brightness', name: 'Brightness and contrast…', icon: 'sun', group: 'Adjust', keys: [], help: 'Make the chosen layer (or selection) lighter, darker, or punchier.' },
  { id: 'hue', name: 'Hue and saturation…', icon: 'palette', group: 'Adjust', keys: ['mod+u'], help: 'Shift the colours round the colour wheel, make them stronger or paler, lighter or darker.' },
  { id: 'levels', name: 'Levels…', icon: 'adjust', group: 'Adjust', keys: ['mod+l'], help: 'Set the darkest and lightest points and the midtones.' },
  { id: 'autoContrast', name: 'Auto contrast', icon: 'adjust', group: 'Adjust', keys: ['mod+alt+shift+l'], help: 'Stretch the tones so the darkest pixel becomes black and the lightest white.' },
  { id: 'greys', name: 'Black and white (greys)', icon: 'greyscale', group: 'Adjust', keys: ['mod+shift+u'], help: 'Take the colour out, leaving shades of grey.' },
  { id: 'invertColours', name: 'Invert colours', icon: 'invert-colours', group: 'Adjust', keys: ['mod+i'], help: 'Turn every colour into its opposite, like a negative.' },
  { id: 'threshold', name: 'Threshold…', icon: 'adjust', group: 'Adjust', keys: [], help: 'Turn every pixel pure black or pure white.' },
  { id: 'posterise', name: 'Posterise…', icon: 'palette', group: 'Adjust', keys: [], help: 'Use only a few shades of each colour, like a poster.' },
  { id: 'blurFilter', name: 'Blur…', icon: 'blur-tool', group: 'Filter', keys: [], help: 'Soften the chosen layer (or selection) all at once.' },
  { id: 'sharpenFilter', name: 'Sharpen…', icon: 'sharpen-tool', group: 'Filter', keys: [], help: 'Make edges crisper on the chosen layer (or selection) all at once.' },
  { id: 'noise', name: 'Add noise…', icon: 'grid', group: 'Filter', keys: [], help: 'Sprinkle fine grain over the chosen layer (or selection).' },
  { id: 'placePicture', name: 'Place a picture as a layer…', icon: 'picture', group: 'File', keys: ['mod+shift+p'], help: 'Open a picture from your computer as a new layer.' },
  { id: 'downloadPng', name: 'Download as PNG', icon: 'download', group: 'File', keys: ['mod+shift+s'], help: 'Save the picture to your computer as a PNG file (clear parts stay clear).' },
  { id: 'downloadJpeg', name: 'Download as JPEG', icon: 'download', group: 'File', keys: [], help: 'Save the picture to your computer as a smaller JPEG file.' },
  { id: 'snapshot', name: 'New snapshot', icon: 'camera', group: 'History', keys: [], help: 'Keep this state in the History panel for good, to come back to or to paint back with the History stamp.' },
  { id: 'zoomIn', name: 'Zoom in', icon: 'zoom-in', group: 'View', keys: ['mod+='], help: 'Look closer, centred on the middle of the window.' },
  { id: 'zoomOut', name: 'Zoom out', icon: 'zoom-out', group: 'View', keys: ['mod+-'], help: 'See more of the picture.' },
  { id: 'zoomFit', name: 'Fit on screen', icon: 'fit', group: 'View', keys: ['mod+0'], help: 'Show the whole picture as big as the window allows.' },
  { id: 'zoomActual', name: 'Actual pixels', icon: 'size', group: 'View', keys: ['mod+1'], help: 'Show the picture at 100%, one screen pixel per picture pixel.' },
  { id: 'toggleGrid', name: 'Pixel grid', icon: 'grid', group: 'View', keys: ["mod+'"], help: 'Show a grid between pixels when zoomed right in.' },
  { id: 'customise', name: 'Customise tools and shortcuts…', icon: 'keyboard', group: 'View', keys: ['mod+alt+k'], help: 'Hide icons you do not need, choose what goes on the shortcut bar, and set your own keyboard shortcuts.' },
  { id: 'apply', name: 'Save to slide', icon: 'check', group: 'File', keys: ['mod+enter'], help: 'Put the edited picture back on the slide and close the Photo editor.' },
];

export const ITEMS = [...TOOLS.map(item => ({ ...item, kind: 'tool' })), ...ACTIONS.map(item => ({ ...item, kind: 'action' }))];
export const ITEM = Object.fromEntries(ITEMS.map(item => [item.id, item]));
// What sits on the shortcut bar before anyone changes it.
export const DEFAULT_BAR = ['undo', 'redo', 'deselect', 'invertSelection', 'newLayer', 'swapColours', 'hue', 'zoomFit'];
// Keys the browser keeps for itself, or that would surprise: never suggested.
export const RESERVED = new Set(['mod+w', 'mod+t', 'mod+n', 'mod+q', 'mod+r', 'mod+shift+r', 'mod+shift+t', 'mod+shift+w', 'mod+p', 'mod+f', 'mod+h', 'mod+m', 'mod+tab', 'escape', 'tab', 'enter', 'shift+enter', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift+arrowup', 'shift+arrowdown', 'shift+arrowleft', 'shift+arrowright', 'f5', 'f11', 'f12']);

// ---------------------------------------------------------------------------
// Keyboard shortcuts
// ---------------------------------------------------------------------------
const SHIFTED = { '>': '.', '<': ',', '?': '/', '+': '=', '}': ']', '{': '[', '_': '-', '|': '\\', ':': ';', '"': "'", '~': '`', '!': '1', '@': '2', '#': '3', $: '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0' };
const CODES = { BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Backquote: '`', Space: ' ' };
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn', 'OS', 'AltGraph']);
// A key press as 'mod+alt+shift+k' (mod is ⌘ on a Mac, Ctrl elsewhere), the same
// way the rest of Polymath Slides writes shortcuts. Null for a modifier on its own.
export function comboOf(event, mac = false) {
  if (!event || MODIFIERS.has(event.key)) return null;
  const command = mac ? event.metaKey : event.ctrlKey;
  let key = '';
  const code = event.code || '';
  let match = /^Key([A-Z])$/.exec(code);
  if (match) key = match[1].toLowerCase();
  else if ((match = /^Digit(\d)$/.exec(code))) key = match[1];
  else if ((match = /^Numpad(\d)$/.exec(code))) key = match[1];
  else if (CODES[code]) key = CODES[code];
  else if (code === 'NumpadAdd') key = '=';
  else if (code === 'NumpadSubtract') key = '-';
  else { const raw = event.key || ''; key = SHIFTED[raw] || raw.toLowerCase(); }
  if (key === 'del') key = 'delete';
  if (key === 'esc') key = 'escape';
  if (!key) return null;
  return [command ? 'mod' : '', event.altKey ? 'alt' : '', event.shiftKey ? 'shift' : '', key].filter(Boolean).join('+');
}
// Puts the parts of a typed shortcut in the usual order: "Shift+Ctrl+K" → 'mod+shift+k'.
export function normaliseCombo(text) {
  if (!text) return '';
  const parts = String(text).toLowerCase().replace(/\s+/g, '').split('+').filter(Boolean);
  if (!parts.length) return String(text) === ' ' ? ' ' : '';
  const key = parts.pop();
  const has = name => parts.some(part => (name === 'mod' ? ['mod', 'ctrl', 'cmd', 'command', 'control', 'meta', '⌘'] : name === 'alt' ? ['alt', 'option', 'opt', '⌥'] : ['shift', '⇧']).includes(part));
  return [has('mod') ? 'mod' : '', has('alt') ? 'alt' : '', has('shift') ? 'shift' : '', key].filter(Boolean).join('+');
}
// '⇧⌘K' on a Mac, 'Ctrl+Shift+K' elsewhere.
export function comboLabel(combo, mac = false) {
  if (!combo) return '';
  const parts = combo.split('+');
  let key = parts.pop();
  if (key === '' && combo.endsWith('+')) key = '+';
  const names = { arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', enter: mac ? '↩' : 'Enter', ' ': 'Space', delete: mac ? '⌦' : 'Del', backspace: mac ? '⌫' : 'Backspace', escape: 'Esc' };
  const shown = names[key] || (key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1));
  if (mac) return `${parts.includes('alt') ? '⌥' : ''}${parts.includes('shift') ? '⇧' : ''}${parts.includes('mod') ? '⌘' : ''}${shown}`;
  return [...parts.map(part => ({ mod: 'Ctrl', shift: 'Shift', alt: 'Alt' })[part]), shown].join('+');
}

// The person's own choices, kept on this computer:
//   { hidden: [ids], bar: [ids], keys: { id: combo or '' } }
// `keys` holds only what was changed: an item that is not there keeps its default,
// '' means "no shortcut".
export function readPrefs(saved) {
  const prefs = saved && typeof saved === 'object' ? saved : {};
  const known = id => Object.hasOwn(ITEM, id);
  const hidden = Array.isArray(prefs.hidden) ? [...new Set(prefs.hidden.filter(known))] : [];
  const bar = Array.isArray(prefs.bar) ? [...new Set(prefs.bar.filter(known))] : [...DEFAULT_BAR];
  const keys = {};
  if (prefs.keys && typeof prefs.keys === 'object') for (const [id, combo] of Object.entries(prefs.keys)) if (known(id) && typeof combo === 'string') keys[id] = normaliseCombo(combo) || (combo === ' ' ? ' ' : '');
  return { hidden, bar, keys };
}
// Every item's shortcut now: the person's own key, else the default unless another
// item has taken it. Returns { id: combo } with '' for none.
export function shortcutsOf(prefs) {
  const result = {};
  const owned = new Map();
  // The person's own choices win.
  for (const [id, combo] of Object.entries(prefs.keys || {})) { result[id] = combo; if (combo) owned.set(combo, id); }
  for (const item of ITEMS) {
    if (Object.hasOwn(result, item.id)) continue;
    const combo = item.keys[0] || '';
    result[item.id] = combo && !owned.has(combo) ? combo : '';
    if (result[item.id]) owned.set(combo, item.id);
  }
  return result;
}
// Extra keys that also run an item (Ctrl+Y for redo, Backspace for delete…), when free.
export function alsoKeysOf(prefs, shortcuts = shortcutsOf(prefs)) {
  const taken = new Set(Object.values(shortcuts).filter(Boolean));
  const result = new Map();
  for (const item of ITEMS) {
    if (Object.hasOwn(prefs.keys || {}, item.id)) continue;      // the person chose
    for (const combo of item.keys.slice(1)) if (!taken.has(combo)) { result.set(combo, item.id); taken.add(combo); }
  }
  return result;
}
// Which item a key press runs.
export function keyMap(prefs) {
  const shortcuts = shortcutsOf(prefs);
  const map = new Map();
  for (const [id, combo] of Object.entries(shortcuts)) if (combo) map.set(combo, id);
  for (const [combo, id] of alsoKeysOf(prefs, shortcuts)) if (!map.has(combo)) map.set(combo, id);
  return map;
}
// Gives `combo` to `id` and takes it from any other item. Returns the new prefs and
// the item that lost it, if any.
export function assignShortcut(prefs, id, combo) {
  const next = { hidden: [...prefs.hidden], bar: [...prefs.bar], keys: { ...prefs.keys } };
  const wanted = normaliseCombo(combo) || (combo === ' ' ? ' ' : '');
  let bumped = null;
  if (wanted) {
    const now = shortcutsOf(prefs);
    for (const [other, owned] of Object.entries(now)) if (other !== id && owned === wanted) { bumped = other; next.keys[other] = ''; }
  }
  const item = ITEM[id];
  if (item && wanted === (item.keys[0] || '') && !bumped && !Object.values(next.keys).includes(wanted)) delete next.keys[id];
  else next.keys[id] = wanted;
  return { prefs: next, bumped };
}
// A good free shortcut for an item: the ones it suggests itself first, then the
// first letter of each word, then every other letter of its name, each on its own,
// with Shift, then with Alt; actions try Ctrl/⌘ with Shift or Alt too. Never a key
// the browser keeps, never one already taken (unless `taken` is ignored for this id).
export function suggestShortcut(id, taken = new Set()) {
  const item = ITEM[id];
  if (!item) return '';
  const free = combo => combo && !taken.has(combo) && !RESERVED.has(combo);
  for (const combo of item.keys) if (free(combo)) return combo;
  const name = item.name.toLowerCase().replace(/[^a-z0-9 ]/g, ' ');
  const words = name.split(/\s+/).filter(Boolean);
  const letters = [...new Set([...words.map(word => word[0]), ...name.replace(/[^a-z0-9]/g, '')])];
  const shapes = item.kind === 'tool'
    ? [key => key, key => `shift+${key}`, key => `alt+${key}`, key => `alt+shift+${key}`]
    : [key => `mod+shift+${key}`, key => `mod+alt+${key}`, key => `alt+shift+${key}`, key => `shift+${key}`, key => key, key => `alt+${key}`];
  for (const shape of shapes) for (const letter of letters) { const combo = shape(letter); if (free(combo)) return combo; }
  for (let digit = 1; digit <= 9; digit += 1) for (const shape of shapes) { const combo = shape(String(digit)); if (free(combo)) return combo; }
  for (let number = 1; number <= 12; number += 1) { const combo = `f${number}`; if (free(combo)) return combo; }
  return '';
}
// Suggests a shortcut for each item in `ids` that has none, keeping every key that is
// already set. Returns new prefs and the list of { id, combo } it gave.
export function suggestAll(prefs, ids = ITEMS.map(item => item.id), { replace = false } = {}) {
  let next = { hidden: [...prefs.hidden], bar: [...prefs.bar], keys: { ...prefs.keys } };
  const given = [];
  const current = shortcutsOf(next);
  const taken = new Set(Object.entries(current).filter(([id, combo]) => combo && !(replace && ids.includes(id))).map(([, combo]) => combo));
  for (const id of ids) {
    if (current[id] && !replace) continue;
    const combo = suggestShortcut(id, taken);
    if (!combo) continue;
    taken.add(combo);
    next = assignShortcut(next, id, combo).prefs;
    given.push({ id, combo });
  }
  return { prefs: next, given };
}
export function toggleHidden(prefs, id, hide = !prefs.hidden.includes(id)) {
  const hidden = prefs.hidden.filter(other => other !== id);
  if (hide) hidden.push(id);
  return { ...prefs, hidden };
}
export function toggleBar(prefs, id, pin = !prefs.bar.includes(id), at = null) {
  const bar = prefs.bar.filter(other => other !== id);
  if (pin) { if (at === null || at < 0 || at > bar.length) bar.push(id); else bar.splice(at, 0, id); }
  return { ...prefs, bar };
}
export function moveOnBar(prefs, id, to) {
  if (!prefs.bar.includes(id)) return prefs;
  const bar = prefs.bar.filter(other => other !== id);
  bar.splice(Math.max(0, Math.min(bar.length, to)), 0, id);
  return { ...prefs, bar };
}

// ---------------------------------------------------------------------------
// Picking pixels
// ---------------------------------------------------------------------------
// How far apart two pixels are: the biggest difference of any channel, 0 to 255.
const distance = (data, at, r, g, b, a) => Math.max(Math.abs(data[at] - r), Math.abs(data[at + 1] - g), Math.abs(data[at + 2] - b), Math.abs(data[at + 3] - a));
// Pixels like the one at (x, y): 255 where chosen, 0 elsewhere. Contiguous: only
// those that touch it (left, right, up, down), as the paint bucket and wand do.
export function floodMask(data, width, height, x, y, { tolerance = 32, contiguous = true } = {}) {
  const mask = new Uint8Array(width * height);
  x = Math.floor(x); y = Math.floor(y);
  if (x < 0 || y < 0 || x >= width || y >= height) return mask;
  const start = (y * width + x) * 4;
  const r = data[start]; const g = data[start + 1]; const b = data[start + 2]; const a = data[start + 3];
  const like = index => distance(data, index * 4, r, g, b, a) <= tolerance;
  if (!contiguous) { for (let index = 0; index < width * height; index += 1) if (like(index)) mask[index] = 255; return mask; }
  // Scanline fill: whole runs at a time, a small stack.
  const stack = [x, y];
  while (stack.length) {
    const sy = stack.pop(); let sx = stack.pop();
    let index = sy * width + sx;
    if (mask[index] || !like(index)) continue;
    while (sx > 0 && !mask[index - 1] && like(index - 1)) { sx -= 1; index -= 1; }
    let above = false; let below = false;
    while (sx < width && !mask[index] && like(index)) {
      mask[index] = 255;
      if (sy > 0) { const up = index - width; if (!mask[up] && like(up)) { if (!above) { stack.push(sx, sy - 1); above = true; } } else above = false; }
      if (sy < height - 1) { const down = index + width; if (!mask[down] && like(down)) { if (!below) { stack.push(sx, sy + 1); below = true; } } else below = false; }
      sx += 1; index += 1;
    }
  }
  return mask;
}
// Joins a new selection to the one there is: 'new', 'add', 'subtract' or 'intersect'.
export function combineMasks(base, next, mode = 'new') {
  const result = new Uint8Array(next.length);
  for (let index = 0; index < next.length; index += 1) {
    const had = base ? base[index] : 0;
    const put = next[index];
    if (mode === 'add') result[index] = Math.max(had, put);
    else if (mode === 'subtract') result[index] = Math.round(had * (255 - put) / 255);
    else if (mode === 'intersect') result[index] = Math.round(had * put / 255);
    else result[index] = put;
  }
  return result;
}
export const invertMask = mask => mask.map(value => 255 - value);
export const maskIsEmpty = mask => { for (let index = 0; index < mask.length; index += 1) if (mask[index] >= 128) return false; return true; };
// The box round the chosen pixels, or null when nothing is chosen.
export function maskBounds(mask, width, height, threshold = 1) {
  let left = width; let top = height; let right = -1; let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) if (mask[row + x] >= threshold) { if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; bottom = y; }
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}
// The same for the pixels of a layer that are not clear.
export function opaqueBounds(data, width, height) {
  const alpha = new Uint8Array(width * height);
  for (let index = 0; index < alpha.length; index += 1) alpha[index] = data[index * 4 + 3];
  return maskBounds(alpha, width, height, 1);
}
// The edge of a selection, as straight segments [x1, y1, x2, y2] between chosen and
// unchosen pixels (half and more counts as chosen). Runs along a row or column are
// joined into one segment, so the dashed line moves smoothly.
export function maskEdges(mask, width, height, limit = 400000) {
  const inside = (x, y) => x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] >= 128;
  const segments = [];
  // Edges above each row of pixels (horizontal), then left of each column (vertical).
  for (let y = 0; y <= height; y += 1) {
    let start = -1;
    for (let x = 0; x <= width; x += 1) {
      const edge = x < width && inside(x, y) !== inside(x, y - 1);
      if (edge && start < 0) start = x;
      if (!edge && start >= 0) { segments.push([start, y, x, y]); start = -1; if (segments.length > limit) return segments; }
    }
  }
  for (let x = 0; x <= width; x += 1) {
    let start = -1;
    for (let y = 0; y <= height; y += 1) {
      const edge = y < height && inside(x, y) !== inside(x - 1, y);
      if (edge && start < 0) start = y;
      if (!edge && start >= 0) { segments.push([x, start, x, y]); start = -1; if (segments.length > limit) return segments; }
    }
  }
  return segments;
}
// Grows a selection by `by` pixels (a square reach, done one pixel at a time).
export function growMask(mask, width, height, by = 1) {
  let current = mask;
  for (let step = 0; step < by; step += 1) {
    const next = new Uint8Array(current);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (current[index] >= 128) continue;
      let best = current[index];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx; const ny = y + dy; if (nx >= 0 && ny >= 0 && nx < width && ny < height) best = Math.max(best, current[ny * width + nx]); }
      next[index] = best;
    }
    current = next;
  }
  return current;
}

// ---------------------------------------------------------------------------
// Brush strokes
// ---------------------------------------------------------------------------
// Points from `from` to `to`, `spacing` apart, not counting `from` itself. `left`
// carries what was left over from the last piece so the dabs stay evenly spaced.
export function dabsBetween(from, to, spacing, left = 0) {
  const dx = to.x - from.x; const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  const points = [];
  if (spacing <= 0) return { points: [to], left: 0 };
  let at = spacing - left;
  while (at <= length) { points.push({ x: from.x + dx * at / length, y: from.y + dy * at / length }); at += spacing; }
  return { points, left: length - (at - spacing) };
}
// Keeps a line level, upright or at 45° when Shift is held.
export function snapAngle(from, to) {
  const dx = to.x - from.x; const dy = to.y - from.y;
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const length = Math.hypot(dx, dy);
  return { x: from.x + Math.round(Math.cos(angle) * length * 1000) / 1000, y: from.y + Math.round(Math.sin(angle) * length * 1000) / 1000 };
}
// A box from two corners; Shift makes it square (or round).
export function boxFrom(a, b, square = false, fromCentre = false) {
  let dx = b.x - a.x; let dy = b.y - a.y;
  if (square) { const side = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx || 1) * side; dy = Math.sign(dy || 1) * side; }
  if (fromCentre) return { x: a.x - Math.abs(dx), y: a.y - Math.abs(dy), width: Math.abs(dx) * 2, height: Math.abs(dy) * 2 };
  return { x: Math.min(a.x, a.x + dx), y: Math.min(a.y, a.y + dy), width: Math.abs(dx), height: Math.abs(dy) };
}

// ---------------------------------------------------------------------------
// Changing pixels (in place; the alpha channel is left alone)
// ---------------------------------------------------------------------------
const clampByte = value => (value < 0 ? 0 : value > 255 ? 255 : Math.round(value));
// brightness and contrast from -100 to 100.
export function brightnessContrast(data, brightness = 0, contrast = 0) {
  const shift = brightness * 2.55;
  const c = Math.max(-99.9, Math.min(100, contrast)) * 2.55;
  const factor = (259 * (c + 255)) / (255 * (259 - c));
  for (let index = 0; index < data.length; index += 4) for (let channel = 0; channel < 3; channel += 1) data[index + channel] = clampByte(factor * (data[index + channel] + shift - 128) + 128);
  return data;
}
export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0); else if (max === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
  return [h * 60, s, l];
}
export function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  if (s === 0) { const v = l * 255; return [v, v, v]; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const part = t => { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
  return [part(h + 1 / 3) * 255, part(h) * 255, part(h - 1 / 3) * 255];
}
// hue in degrees (-180 to 180), saturation and lightness from -100 to 100.
export function hueSaturation(data, hue = 0, saturation = 0, lightness = 0) {
  for (let index = 0; index < data.length; index += 4) {
    let [h, s, l] = rgbToHsl(data[index], data[index + 1], data[index + 2]);
    h += hue;
    s = saturation >= 0 ? s + (1 - s) * (saturation / 100) * s : s * (1 + saturation / 100);
    l = lightness >= 0 ? l + (1 - l) * (lightness / 100) : l * (1 + lightness / 100);
    const [r, g, b] = hslToRgb(h, Math.max(0, Math.min(1, s)), Math.max(0, Math.min(1, l)));
    data[index] = clampByte(r); data[index + 1] = clampByte(g); data[index + 2] = clampByte(b);
  }
  return data;
}
export function greys(data) {
  for (let index = 0; index < data.length; index += 4) { const v = clampByte(0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2]); data[index] = v; data[index + 1] = v; data[index + 2] = v; }
  return data;
}
export function invert(data) {
  for (let index = 0; index < data.length; index += 4) { data[index] = 255 - data[index]; data[index + 1] = 255 - data[index + 1]; data[index + 2] = 255 - data[index + 2]; }
  return data;
}
export function threshold(data, level = 128) {
  for (let index = 0; index < data.length; index += 4) { const v = 0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2] >= level ? 255 : 0; data[index] = v; data[index + 1] = v; data[index + 2] = v; }
  return data;
}
export function posterise(data, levels = 4) {
  const steps = Math.max(2, Math.min(255, Math.round(levels))) - 1;
  for (let index = 0; index < data.length; index += 4) for (let channel = 0; channel < 3; channel += 1) data[index + channel] = clampByte(Math.round(data[index + channel] / 255 * steps) / steps * 255);
  return data;
}
// black and white points (0 to 255) and gamma (0.1 to 10, 1 = as it is).
export function levels(data, black = 0, white = 255, gamma = 1) {
  const span = Math.max(1, white - black);
  const table = new Uint8Array(256);
  for (let value = 0; value < 256; value += 1) table[value] = clampByte(255 * Math.pow(Math.max(0, Math.min(1, (value - black) / span)), 1 / gamma));
  for (let index = 0; index < data.length; index += 4) { data[index] = table[data[index]]; data[index + 1] = table[data[index + 1]]; data[index + 2] = table[data[index + 2]]; }
  return data;
}
// Stretches the tones, ignoring the darkest and lightest 0.1% (and clear pixels).
export function autoContrast(data) {
  const counts = new Uint32Array(256);
  let total = 0;
  for (let index = 0; index < data.length; index += 4) { if (data[index + 3] < 8) continue; counts[Math.round(0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2])] += 1; total += 1; }
  if (!total) return data;
  const cut = Math.floor(total * 0.001);
  let black = 0; let seen = 0;
  while (black < 255 && seen + counts[black] <= cut) { seen += counts[black]; black += 1; }
  let white = 255; seen = 0;
  while (white > 0 && seen + counts[white] <= cut) { seen += counts[white]; white -= 1; }
  if (white <= black) return data;
  return levels(data, black, white, 1);
}
// Seeded so a test gets the same grain every time.
export function addNoise(data, amount = 20, seed = 1) {
  let state = seed >>> 0 || 1;
  const random = () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return ((state >>> 0) / 4294967296); };
  for (let index = 0; index < data.length; index += 4) { const shift = (random() - 0.5) * 2 * amount; data[index] = clampByte(data[index] + shift); data[index + 1] = clampByte(data[index + 1] + shift); data[index + 2] = clampByte(data[index + 2] + shift); }
  return data;
}
// A box blur of `radius` pixels, run three times (close to a Gaussian). Works on
// colours weighted by how solid each pixel is, so clear edges do not go dark.
export function boxBlur(data, width, height, radius = 2, passes = 3) {
  radius = Math.max(0, Math.round(radius));
  if (!radius) return data;
  const premultiplied = new Float32Array(data.length);
  for (let index = 0; index < data.length; index += 4) { const a = data[index + 3] / 255; premultiplied[index] = data[index] * a; premultiplied[index + 1] = data[index + 1] * a; premultiplied[index + 2] = data[index + 2] * a; premultiplied[index + 3] = data[index + 3]; }
  let source = premultiplied;
  let target = new Float32Array(data.length);
  const size = radius * 2 + 1;
  for (let pass = 0; pass < passes; pass += 1) {
    for (const across of [true, false]) {
      const lines = across ? height : width; const length = across ? width : height;
      for (let line = 0; line < lines; line += 1) {
        const at = position => (across ? (line * width + position) : (position * width + line)) * 4;
        const sums = [0, 0, 0, 0];
        for (let offset = -radius; offset <= radius; offset += 1) { const p = at(Math.max(0, Math.min(length - 1, offset))); for (let c = 0; c < 4; c += 1) sums[c] += source[p + c]; }
        for (let position = 0; position < length; position += 1) {
          const out = at(position);
          for (let c = 0; c < 4; c += 1) target[out + c] = sums[c] / size;
          const leaving = at(Math.max(0, position - radius)); const coming = at(Math.min(length - 1, position + radius + 1));
          for (let c = 0; c < 4; c += 1) sums[c] += source[coming + c] - source[leaving + c];
        }
      }
      [source, target] = [target, source];
    }
  }
  for (let index = 0; index < data.length; index += 4) {
    const a = source[index + 3];
    data[index + 3] = clampByte(a);
    if (a > 0) { const k = 255 / a; data[index] = clampByte(source[index] * k); data[index + 1] = clampByte(source[index + 1] * k); data[index + 2] = clampByte(source[index + 2] * k); }
  }
  return data;
}
// Unsharp mask: the picture plus `amount` times (picture minus its blur).
export function sharpen(data, width, height, amount = 0.8, radius = 1) {
  const blurred = boxBlur(new Uint8ClampedArray(data), width, height, radius, 1);
  for (let index = 0; index < data.length; index += 4) for (let channel = 0; channel < 3; channel += 1) data[index + channel] = clampByte(data[index + channel] + amount * (data[index + channel] - blurred[index + channel]));
  return data;
}
// Turns pixels a quarter turn. Returns new pixels and the new width and height.
export function rotatePixels(data, width, height, clockwise = true) {
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const nx = clockwise ? height - 1 - y : y; const ny = clockwise ? x : width - 1 - x;
    const from = (y * width + x) * 4; const to = (ny * height + nx) * 4;
    out[to] = data[from]; out[to + 1] = data[from + 1]; out[to + 2] = data[from + 2]; out[to + 3] = data[from + 3];
  }
  return { data: out, width: height, height: width };
}

// ---------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------
export const hexOf = (r, g, b) => `#${[r, g, b].map(value => clampByte(value).toString(16).padStart(2, '0')).join('')}`;
export function rgbOf(hex) {
  const text = String(hex || '').replace('#', '');
  const full = text.length === 3 ? text.split('').map(c => c + c).join('') : text.padEnd(6, '0').slice(0, 6);
  return { r: parseInt(full.slice(0, 2), 16) || 0, g: parseInt(full.slice(2, 4), 16) || 0, b: parseInt(full.slice(4, 6), 16) || 0 };
}
// The size a picture is edited at: never more than `limit` pixels on its long side.
export function workingSize(width, height, limit = 4096) {
  width = Math.max(1, Math.round(width)); height = Math.max(1, Math.round(height));
  const scale = Math.min(1, limit / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
}
