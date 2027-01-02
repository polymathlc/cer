/* =====================================================================
   THE READER: binds the topics into one book, and runs the bar under it.

   The book is, in order:
     front cover, its lining (spread only), contents,
     every topic's pages,
     two linings (spread only), back cover.
   A printed page number is a page's place after the lining, so page 1 is the
   contents and every topic starts on a left-hand (even) page.

   Kept on the device: the page you were on, and nothing else.
   ===================================================================== */
import { FlipBook } from './flip.js?v=1.0.1';
import { ICONS } from './icons.js?v=1.0.1';
import { TOPICS } from './topics.js?v=1.0.1';

export const VERSION = '1.0.1';
const PLACE_KEY = 'polymath_book_page';
const LOGO = '../assets/branding/polymath-learning-centre-320.png';
const KINDS = { notes: 'Notes', app: 'Try it', video: 'Video' };
const byId = id => document.getElementById(id);

/* ---------- Binding ---------- */

/** The printed contents page leaves out the pages marked toc: false. The contents sheet has them all. */
function contentsHtml(here, all = true) {
  return TOPICS.map(topic => `
    <div class="chapter-name"><span>${topic.title}</span><span>${topic.level}</span></div>
    <div class="contents-list">${topic.pages.filter(page => page.title && (all || page.toc !== false)).map(page => {
      const index = book.findIndex(other => other.key === `${topic.id}/${page.id}`);
      return `<button type="button" data-go="${index}"${index === here ? ' aria-current="page"' : ''}><span class="kind">${ICONS[page.kind] || ICONS.notes}</span><span class="name">${page.title}</span><span class="at">${index - 1}</span></button>`;
    }).join('')}</div>`).join('');
}

const cover = {
  key: 'cover', hard: true, name: 'Front cover',
  html: `<div class="board">
    <img class="photo" src="${TOPICS[0].cover}" alt="">
    <div class="cover-words"><h1>The Polymath Science Book</h1>${TOPICS.map(topic => `<p>${topic.level}<br>${topic.title}</p>`).join('')}</div>
    <div class="cover-foot"><img src="${LOGO}" alt="Polymath Learning Centre"><button type="button" class="open" data-turn="next">Open ${ICONS.on}</button></div>
  </div>`
};
const lining = (key, hard) => ({ key, hard, spreadOnly: true, name: 'Inside the cover', html: '<div class="endpaper"></div>' });
const contents = {
  key: 'contents', name: 'Contents', kind: 'notes', running: 'The Polymath Science Book',
  html: () => `<h2>Contents</h2><div>${contentsHtml(-1, false)}</div>
    <p class="small rest">Drag a page to turn it. Use the arrows below if you like.</p>`
};
const backCover = {
  key: 'back', hard: true, name: 'Back cover',
  html: `<div class="board"><div class="back-words"><img src="${LOGO}" alt="Polymath Learning Centre"><a href="https://polymathlc.com.sg/">polymathlc.com.sg</a></div></div>`
};

const book = [
  cover, lining('lining-front', true), contents,
  ...TOPICS.flatMap(topic => topic.pages.map(page => ({ ...page, key: `${topic.id}/${page.id}`, name: page.title || topic.title, running: topic.title, topic }))),
  lining('lining-back-left', false), lining('lining-back-right', true), backCover
];
export { book };

const numberOf = index => (index >= 2 && !book[index].spreadOnly && !book[index].hard ? index - 1 : null);
const lastNumber = Math.max(...book.map((_, index) => numberOf(index) || 0));

/* ---------- Printing a page onto its leaf ---------- */

/** A picture that did not arrive is asked for again, three times in all. After that the dark frame stays, never a broken picture. */
function askAgain(image) {
  const tries = Number(image.dataset.tries || 0) + 1;
  image.dataset.tries = String(tries);
  image.style.visibility = 'hidden';
  if (tries > 3) return;
  image.addEventListener('load', () => { image.style.visibility = ''; }, { once: true });
  setTimeout(() => { const address = new URL(image.src); address.searchParams.set('again', tries); image.src = address.href; }, 400 * tries ** 2);
}

function render(page, index, element) {
  const html = typeof page.html === 'function' ? page.html() : page.html;
  if (page.hard || page.spreadOnly || page.bare) element.innerHTML = html;
  else {
    element.innerHTML = `<article class="page page-${page.kind}" aria-label="Page ${numberOf(index)}: ${page.name}">
      <div class="page-head"><span>${page.running}</span><span>${page.key === 'contents' ? '' : KINDS[page.kind]}</span></div>
      <div class="page-body">${html}</div>
      <div class="page-foot">${numberOf(index)}</div>
    </article>`;
  }
  element.querySelectorAll('img').forEach(image => {
    image.draggable = false;
    image.addEventListener('error', () => askAgain(image));
  });
  return page.mount ? page.mount(element) : null;
}

/* ---------- Where you are ---------- */

const remember = key => { try { localStorage.setItem(PLACE_KEY, key); } catch { /* a private window keeps nothing */ } };
function startPage() {
  const asked = /^#p(\d+)$/.exec(location.hash);
  if (asked && Number(asked[1]) >= 1 && Number(asked[1]) <= lastNumber) return Number(asked[1]) + 1;
  let kept = null;
  try { kept = localStorage.getItem(PLACE_KEY); } catch { /* nothing kept */ }
  const index = book.findIndex(page => page.key === kept);
  return index > 0 && !book[index].spreadOnly ? index : 0;
}

const bar = { back: byId('goBack'), on: byId('goOn'), title: byId('whereTitle'), number: byId('whereNumber'), through: byId('through') };
let seenOnce = false;
let tip = null;                                           // "Drag the page to turn it", the first time only

function showPlace({ left, right, place, last, showing, reading }) {
  const numbers = showing.map(numberOf).filter(Boolean);
  const main = book[reading];
  const words = numbers.length ? `${numbers.length > 1 ? 'Pages' : 'Page'} ${numbers.join(' and ')} of ${lastNumber}` : main.name;
  bar.title.textContent = numbers.length ? (main.topic ? main.topic.title : main.name) : 'The Polymath Science Book';
  bar.number.textContent = words;
  bar.back.disabled = place === 0;
  bar.on.disabled = place === last;
  bar.through.style.transform = `scaleX(${(place / last).toFixed(4)})`;
  remember(main.key);
  const address = numbers.length ? `#p${numbers[0]}` : ' ';
  try { history.replaceState(null, '', address === ' ' ? location.pathname + location.search : address); } catch { /* not allowed in a frame */ }
  if (seenOnce) byId('spoken').textContent = `${words}. ${showing.map(index => book[index].name).join(', ')}`;
  seenOnce = true;
  if (place > 0) dropTip();
}

/* ---------- The bar, the keys and the contents sheet ---------- */

for (const [id, icon] of [['openContents', 'contents'], ['goBack', 'back'], ['goOn', 'on'], ['closeContents', 'close']]) byId(id).insertAdjacentHTML('afterbegin', ICONS[icon]);
byId('printBook').insertAdjacentHTML('afterbegin', ICONS.print);

const flip = new FlipBook(byId('stage'), { pages: book, render, onPlace: showPlace, onTurn: turn => { if (!turn.hint) dropTip(); }, start: startPage() });
window.PolymathBook = { flip, book, version: VERSION, topics: TOPICS };

bar.back.addEventListener('click', () => flip.previous());
bar.on.addEventListener('click', () => flip.next());

const sheet = byId('contentsSheet');
byId('openContents').addEventListener('click', () => {
  byId('contentsInside').innerHTML = `<div class="contents-list"><button type="button" data-go="0"><span class="name">Front cover</span></button></div>${contentsHtml(flip.reading)}<p class="version">Version ${VERSION}</p>`;
  sheet.showModal();
  sheet.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
});
byId('closeContents').addEventListener('click', () => sheet.close());
sheet.addEventListener('click', event => { if (event.target === sheet) sheet.close(); });

document.addEventListener('click', event => {
  const go = event.target.closest('[data-go]');
  if (go) { if (sheet.open) sheet.close(); flip.goToPage(Number(go.dataset.go)); return; }
  if (event.target.closest('[data-turn="next"]')) flip.next();
});

document.addEventListener('keydown', event => {
  if (sheet.open || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.target.closest?.('input, select, textarea, video, [data-arrows]')) return;    // the arrows belong to the slider or the film
  if (event.key === 'ArrowRight' || event.key === 'PageDown') { event.preventDefault(); flip.next(); }
  else if (event.key === 'ArrowLeft' || event.key === 'PageUp') { event.preventDefault(); flip.previous(); }
  else if (event.key === 'Home') flip.go(0);
});

window.addEventListener('hashchange', () => {
  const asked = /^#p(\d+)$/.exec(location.hash);
  if (asked) flip.goToPage(Math.min(lastNumber, Math.max(1, Number(asked[1]))) + 1);
});

/* ---------- Size, zoom ---------- */

let waiting = 0;
const fit = () => { cancelAnimationFrame(waiting); waiting = requestAnimationFrame(() => flip.resize()); };
new ResizeObserver(fit).observe(byId('stage'));
window.visualViewport?.addEventListener('resize', () => document.body.classList.toggle('is-zoomed', window.visualViewport.scale > 1.04));

/* ---------- The first time: show that the page can be dragged ---------- */

function dropTip() { if (!tip) return; const old = tip; tip = null; old.classList.add('is-going'); setTimeout(() => old.remove(), 260); }
if (flip.place === 0) {
  tip = document.createElement('div');
  tip.className = 'drag-tip';
  tip.innerHTML = `${ICONS.drag}<span>Drag the page to turn it</span>`;
  setTimeout(() => { if (tip) { byId('stage').append(tip); flip.hint(); } }, 1000);
}

/* ---------- On paper ---------- */

byId('printBook').addEventListener('click', async () => {
  sheet.close();
  byId('printPages')?.remove();
  const paper = document.createElement('div');
  paper.id = 'printPages';
  paper.className = 'print-pages';
  const parts = [];
  book.forEach((page, index) => {
    if (!page.topic) return;
    const leaf = document.createElement('div');
    leaf.className = 'print-leaf';
    paper.append(leaf);
    parts.push(render(page, index, leaf));
  });
  document.body.append(paper);
  await Promise.all([...paper.querySelectorAll('img')].map(image => image.decode().catch(() => {})));
  window.addEventListener('afterprint', () => { parts.forEach(part => part?.destroy?.()); paper.remove(); }, { once: true });
  window.print();
});
