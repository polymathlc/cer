// Polymath Slides: starts the app.
import { App } from './app.mjs';

const root = document.querySelector('.app');
const app = new App(root);
window.polymathSlides = app;
const ready = app.showStart();
document.documentElement.dataset.ready = 'loading';
ready.then(() => { document.documentElement.dataset.ready = 'yes'; });
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.search === '?offline')) navigator.serviceWorker.register('./sw.js').catch(() => {});
