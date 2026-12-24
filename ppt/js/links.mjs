// Polymath Slides: links on shapes and words.

import { element } from './xml.mjs';
import { REL } from './opc.mjs';
import { drawingProperties } from './deck.mjs';
import { ORDER } from './schema.mjs';

// Only addresses that open a page, a mail or a call may be followed.
const SAFE_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:', 'sms:', 'ftp:']);
export function safeAddress(address) {
  const text = String(address || '').trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    return SAFE_SCHEMES.has(url.protocol) ? url.href : null;
  } catch (error) {
    if (/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(text)) return `mailto:${text}`;
    if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(text)) return `https://${text}`;
    return null;
  }
}

const JUMPS = { nextslide: 'next', previousslide: 'previous', firstslide: 'first', lastslide: 'last', lastslideviewed: 'back', endshow: 'end' };

// What a link does: { kind: 'web', address } | { kind: 'slide', part } | { kind: 'jump', to } | null
export function readLink(part, node) {
  if (!node) return null;
  const action = node.get('action', '').toLowerCase();
  const relation = part.relation(node.get('r:id'));
  const tip = node.get('tooltip', '');
  if (action.startsWith('ppaction://hlinkshowjump')) {
    const to = JUMPS[(/jump=(\w+)/.exec(action) || [])[1]];
    return to ? { kind: 'jump', to, tip } : null;
  }
  if (relation && !relation.external && (action.startsWith('ppaction://hlinksldjump') || relation.type === REL.slide)) {
    const target = part.owner.part(relation.target);
    return target ? { kind: 'slide', part: target, tip } : null;
  }
  if (relation && relation.external) {
    const address = safeAddress(relation.target);
    return { kind: 'web', address, written: relation.target, tip };
  }
  return null;
}

export const shapeLinkNode = shape => { const properties = drawingProperties(shape); return properties ? properties.child('a:hlinkClick') : null; };
export const runLinkNode = run => { const properties = run ? run.child('a:rPr') : null; return properties ? properties.child('a:hlinkClick') : null; };

// Builds the element for a link description, adding the relationship it needs.
export function linkNode(part, link) {
  if (!link) return null;
  if (link.kind === 'web') return element('a:hlinkClick', { 'r:id': part.relate(link.address, REL.hyperlink, { external: true }), tooltip: link.tip || null });
  if (link.kind === 'slide') return element('a:hlinkClick', { 'r:id': part.relate(link.part, REL.slide), action: 'ppaction://hlinksldjump', tooltip: link.tip || null });
  const name = Object.keys(JUMPS).find(key => JUMPS[key] === link.to);
  return element('a:hlinkClick', { 'r:id': '', action: `ppaction://hlinkshowjump?jump=${name}`, tooltip: link.tip || null });
}
export function setShapeLink(part, shape, link) {
  const properties = drawingProperties(shape);
  const old = properties.child('a:hlinkClick');
  if (old) old.detach();
  const node = linkNode(part, link);
  if (node) properties.place(node, ORDER.nonVisual);
  part.touch();
}
