// Polymath Slides works without a connection. See CLAUDE.md, "/ppt".
//
//   • The page itself always comes from the network when there is one, so a new
//     version shows at once. Without a connection the kept copy opens.
//   • Every other file carries its version in its address, so a kept copy can
//     never be out of date.
// VERSION and FILES are written by tools/ppt-release.mjs. Do not edit by hand.
//
// Cache storage is shared by the whole site: this worker only ever makes and
// removes caches that start with its own prefix.
'use strict';

const VERSION = '1.4.0';
const CACHE_PREFIX = 'polymath-slides-';
const CACHE = CACHE_PREFIX + VERSION;
const FILES = [
  'js/animation.mjs?v=1.4.0',
  'js/app.mjs?v=1.4.0',
  'js/cfb.mjs?v=1.4.0',
  'js/chart.mjs?v=1.4.0',
  'js/clipboard.mjs?v=1.4.0',
  'js/color.mjs?v=1.4.0',
  'js/commands.mjs?v=1.4.0',
  'js/comment-pane.mjs?v=1.4.0',
  'js/comments.mjs?v=1.4.0',
  'js/crypt.mjs?v=1.4.0',
  'js/deck.mjs?v=1.4.0',
  'js/diagram-window.mjs?v=1.4.0',
  'js/diagrams.mjs?v=1.4.0',
  'js/dialogs.mjs?v=1.4.0',
  'js/editor.mjs?v=1.4.0',
  'js/export.mjs?v=1.4.0',
  'js/files.mjs?v=1.4.0',
  'js/fonts.mjs?v=1.4.0',
  'js/geometry.mjs?v=1.4.0',
  'js/gestures.mjs?v=1.4.0',
  'js/guides.mjs?v=1.4.0',
  'js/hash.mjs?v=1.4.0',
  'js/icons.mjs?v=1.4.0',
  'js/links.mjs?v=1.4.0',
  'js/list-pane.mjs?v=1.4.0',
  'js/lists.mjs?v=1.4.0',
  'js/main.mjs?v=1.4.0',
  'js/math.mjs?v=1.4.0',
  'js/media.mjs?v=1.4.0',
  'js/metafile.mjs?v=1.4.0',
  'js/opc.mjs?v=1.4.0',
  'js/paint.mjs?v=1.4.0',
  'js/panes.mjs?v=1.4.0',
  'js/photo-core.mjs?v=1.4.0',
  'js/photo-editor.mjs?v=1.4.0',
  'js/ppt97-read.mjs?v=1.4.0',
  'js/ppt97-shapes.mjs?v=1.4.0',
  'js/ppt97.mjs?v=1.4.0',
  'js/preset-geometry.mjs?v=1.4.0',
  'js/render-text.mjs?v=1.4.0',
  'js/render.mjs?v=1.4.0',
  'js/ribbon.mjs?v=1.4.0',
  'js/schema.mjs?v=1.4.0',
  'js/slideshow.mjs?v=1.4.0',
  'js/start.mjs?v=1.4.0',
  'js/styles.mjs?v=1.4.0',
  'js/svgpath.mjs?v=1.4.0',
  'js/table.mjs?v=1.4.0',
  'js/template.mjs?v=1.4.0',
  'js/text-editor.mjs?v=1.4.0',
  'js/text.mjs?v=1.4.0',
  'js/tiff.mjs?v=1.4.0',
  'js/transition.mjs?v=1.4.0',
  'js/ui.mjs?v=1.4.0',
  'js/units.mjs?v=1.4.0',
  'js/workbook.mjs?v=1.4.0',
  'js/xml.mjs?v=1.4.0',
  'js/zip.mjs?v=1.4.0',
  'ppt.css?v=1.4.0',
  'fonts/fonts.css?v=1.4.0',
  'assets/pictograms.json?v=1.4.0',
  'assets/app-icons/apple-touch-icon.png',
  'assets/app-icons/icon-192.png',
  'assets/app-icons/icon-512.png',
  'assets/app-icons/mark.svg',
  'assets/app-icons/maskable-512.png',
  'fonts/adventor-latin-400-italic.woff2',
  'fonts/adventor-latin-400-normal.woff2',
  'fonts/adventor-latin-700-italic.woff2',
  'fonts/adventor-latin-700-normal.woff2',
  'fonts/caladea-latin-400-italic.woff2',
  'fonts/caladea-latin-400-normal.woff2',
  'fonts/caladea-latin-700-italic.woff2',
  'fonts/caladea-latin-700-normal.woff2',
  'fonts/carlito-latin-400-italic.woff2',
  'fonts/carlito-latin-400-normal.woff2',
  'fonts/carlito-latin-700-italic.woff2',
  'fonts/carlito-latin-700-normal.woff2',
  'fonts/carlito-latin-ext-400-normal.woff2',
  'fonts/carlito-latin-ext-700-normal.woff2',
  'manifest.webmanifest',
];
const ROOT = new URL('./', self.location.href);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(['./', ...FILES].map(file => new Request(new URL(file, ROOT), { cache: 'reload' })));
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

const isPage = request => request.mode === 'navigate';
async function page(request) {
  const cache = await caches.open(CACHE);
  try {
    const answer = await fetch(request);
    if (answer.ok) return answer;
    return (await cache.match(ROOT)) || answer;
  } catch (error) {
    const kept = await cache.match(ROOT);
    if (kept) return kept;
    throw error;
  }
}
async function file(request) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(request);
  return kept || fetch(request);
}
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== ROOT.origin || !url.pathname.startsWith(ROOT.pathname)) return;
  event.respondWith(isPage(request) ? page(request) : file(request));
});
