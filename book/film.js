/* =====================================================================
   A FILM ON A PAGE, for any topic.
   Nothing is fetched until somebody presses play: the page shows a picture.
   It plays inside the page on a phone (playsInline), and stops when the
   page is turned. Turned back to, it waits at the same place.
   ===================================================================== */
import { ICONS } from './icons.js?v=1.0.0';

const places = new Map();                                 // film address -> seconds, until the book is closed
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export function film(frame, { source, poster, title, length, moments, list = [] }) {
  let video = null;

  frame.innerHTML = `<button type="button" class="start" aria-label="Play the video: ${title}"><span>${ICONS.play}Play, ${length}</span></button>`;
  const start = frame.querySelector('.start');
  start.style.backgroundImage = `url("${poster}")`;

  const mark = () => {
    if (!moments || !video) return;
    let now = -1;
    list.forEach(([at], index) => { if (video.currentTime >= at - 0.3) now = index; });
    [...moments.children].forEach((button, index) => { if (index === now) button.setAttribute('aria-current', 'true'); else button.removeAttribute('aria-current'); });
  };

  const trouble = () => {
    frame.querySelector('.trouble')?.remove();
    const note = document.createElement('div');
    note.className = 'trouble';
    note.innerHTML = '<p>The video did not load. Check your connection.</p><button type="button" class="button">Try again</button>';
    note.querySelector('button').addEventListener('click', () => { const at = video.currentTime; note.remove(); video.remove(); video = null; play(at); });
    frame.append(note);
  };

  /** Called straight from the tap, because an iPhone only lets a tap start a film with sound. */
  function play(at) {
    if (!video) {
      video = document.createElement('video');
      video.controls = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.preload = 'auto';
      video.poster = poster;
      video.title = title;
      video.src = source;
      const mine = video;                                 // after the page is taken down its last events must do nothing
      video.addEventListener('timeupdate', () => { if (video !== mine) return; places.set(source, mine.currentTime); mark(); });
      video.addEventListener('ended', () => places.delete(source));
      video.addEventListener('error', () => { if (video === mine) trouble(); });
      frame.append(video);
      start.hidden = true;
    }
    const go = at ?? places.get(source) ?? 0;
    if (video.readyState >= 1) video.currentTime = go;
    else if (go) video.addEventListener('loadedmetadata', () => { video.currentTime = go; }, { once: true });
    video.play()?.catch(() => { /* the controls are there to press */ });
  }

  start.addEventListener('click', () => play());
  if (moments) {
    moments.innerHTML = list.map(([at, name]) => `<button type="button" data-at="${at}"><span>${clock(at)}</span>${name}</button>`).join('');
    moments.addEventListener('click', event => { const button = event.target.closest('[data-at]'); if (button) play(Number(button.dataset.at)); });
  }

  return {
    pause() { video?.pause(); },
    hide() { video?.pause(); },
    destroy() { if (!video) return; const old = video; video = null; old.pause(); old.removeAttribute('src'); old.load(); }
  };
}
