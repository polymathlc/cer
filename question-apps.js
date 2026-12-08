/* Shared, dependency-free question-app rendering. QR generation uses the local MIT library. */
(function (root) {
  'use strict';
  const VIEWER_URL = 'https://polymathlc.github.io/cer/question-app.html';
  const STORAGE_BUCKET = 'mathgen--app.firebasestorage.app';
  const MAX_PAYLOAD_BYTES = 600000;
  const ID_RE = /^[a-f0-9]{64}$/;
  const TOKEN_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
  const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'";

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
  }
  function normalizeTokenLimit(value) {
    const number = Number(value);
    return value === '' || value == null || !Number.isFinite(number) ? 4096 : Math.max(1024, Math.min(32000, Math.floor(number)));
  }
  function normalizeHeight(value) {
    const number = Number(value);
    return value === '' || value == null || !Number.isFinite(number) ? 560 : Math.max(240, Math.min(900, Math.floor(number)));
  }
  function sandboxDocument(html) {
    // The trusted head is parsed before all author-supplied content, including a
    // complete HTML document. A later CSP can tighten, but cannot relax this one.
    return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + escapeHtml(CSP) + '"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>' + String(html || '') + '</body></html>';
  }
  function frame(block) {
    block = block || {};
    return '<iframe class="question-app-frame" title="' + escapeHtml(block.title || 'Explore this question') + '" sandbox="allow-scripts" referrerpolicy="no-referrer" loading="lazy" style="display:block;width:100%;height:' + normalizeHeight(block.height) + 'px;border:1px solid #d8e2ef;border-radius:12px;background:white" srcdoc="' + escapeHtml(sandboxDocument(block.html)) + '"></iframe>';
  }
  function contentHash(html) {
    // This is only a synchronous stale-publication guard, never authorization.
    // Storage object names use a separate SHA-256 digest in the editor.
    const source = String(html || '');
    let hash = 2166136261;
    for (let i = 0; i < source.length; i++) { hash ^= source.charCodeAt(i); hash = Math.imul(hash, 16777619); }
    return 'v1-' + source.length + '-' + (hash >>> 0).toString(16).padStart(8, '0');
  }
  function sourceHash(block) {
    block = block || {};
    return contentHash(JSON.stringify({html:String(block.html || ''), title:String(block.title || 'Explore this question').slice(0, 120), height:normalizeHeight(block.height)}));
  }
  function parseShareHash(hash) {
    const parameters = new URLSearchParams(String(hash || '').replace(/^#/, ''));
    if (Array.from(parameters.keys()).length !== 2 || parameters.getAll('id').length !== 1 || parameters.getAll('token').length !== 1) return null;
    const id = parameters.get('id'), token = parameters.get('token');
    return ID_RE.test(id || '') && TOKEN_RE.test(token || '') ? {id, token} : null;
  }
  function viewerUrl(id, token) {
    if (!ID_RE.test(String(id || '')) || !TOKEN_RE.test(String(token || ''))) return '';
    return VIEWER_URL + '#id=' + id + '&token=' + token;
  }
  function validViewerUrl(value) {
    try {
      const url = new URL(value);
      if (url.origin + url.pathname !== VIEWER_URL || url.search || url.username || url.password) return '';
      const data = parseShareHash(url.hash);
      return data ? viewerUrl(data.id, data.token) : '';
    } catch (_) { return ''; }
  }
  function storageUrlFromHash(hash) {
    const data = parseShareHash(hash);
    return data ? 'https://firebasestorage.googleapis.com/v0/b/' + STORAGE_BUCKET + '/o/' + encodeURIComponent('cer-images/question-app-' + data.id + '.json') + '?alt=media&token=' + data.token : '';
  }
  function publishedUrl(block) {
    return block && String(block.html || '').trim() && block.appSourceHash === sourceHash(block) ? validViewerUrl(block.appUrl) : '';
  }
  function printBlock(block) {
    if (!block || !String(block.html || '').trim()) return '';
    const url = publishedUrl(block);
    const title = escapeHtml(block && block.title || 'Explore this question');
    const style = 'break-inside:avoid;page-break-inside:avoid;display:flex;align-items:center;gap:14px;border:1px solid #cbd5e1;border-radius:8px;padding:10px;margin:10px 0;color:#17283e;background:white';
    if (!url) return '<div class="question-app-print question-app-unpublished" style="' + style + '"><div><strong>' + title + '</strong><div style="font-size:11px;margin-top:4px">Publish app in question editor before printing a QR code.</div></div></div>';
    let svg = '';
    if (typeof root.qrcode === 'function') {
      const qr = root.qrcode(0, 'M');
      qr.addData(url, 'Byte');
      qr.make();
      // A four-module quiet zone and a vector image survive worksheet/PDF scaling.
      svg = qr.createSvgTag({cellSize:2, margin:8, scalable:true}).replace('<svg ', '<svg role="img" aria-label="Scan to explore this question" width="128" height="128" style="width:128px;height:128px;min-width:128px;flex:none" ');
    }
    return '<div class="question-app-print" style="' + style + '">' + svg + '<div><strong>' + title + '</strong><div style="font-size:11px;margin:4px 0">After finishing the question, scan to explore the app.</div><a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer" style="font-size:12px;color:#124d96;text-decoration:underline">Explore this question</a>' + (svg ? '' : '<div style="font-size:10px">QR code unavailable. Open the link in the digital worksheet.</div>') + '</div></div>';
  }

  // ── 🧩 ALL APPS ON ONE PAGE: the worksheet's short link (v1.487.0) ──────────
  // A printed worksheet whose questions carry apps also prints ONE short link,
  // polymathlc.com.sg/apps#<code>, that opens every app of that worksheet on one
  // page (apps/index.html). The code is a hash of the apps' own published ids
  // and tokens (each id is already the SHA-256 of that app's bytes), so the
  // same set of apps always prints the same code, and the page refuses a pack
  // whose list does not hash back to the code it was opened with. The pack is
  // ONE Firestore document, `questionAppPacks/{code}`, read signed out.
  const PACK_URL = 'https://polymathlc.com.sg/apps';
  const PACK_SHORT = 'polymathlc.com.sg/apps';
  const PACK_COLLECTION = 'questionAppPacks';
  const PACK_CODE_RE = /^[0-9a-z]{10}$/;
  const PACK_MAX_ITEMS = 80;
  const PACK_LABEL_MAX = 12;
  // Two FNV-1a passes with different multipliers, written in base 36. It must
  // run synchronously while a sheet is being built. Not a secret: the apps it
  // points at are verified byte for byte against their own ids when opened.
  function packHash(text) {
    const source = String(text == null ? '' : text);
    let first = 0x811c9dc5, second = 0x01000193 ^ 0x5bd1e995;
    for (let i = 0; i < source.length; i++) {
      const code = source.charCodeAt(i);
      first ^= code; first = Math.imul(first, 16777619);
      second ^= code; second = Math.imul(second, 2246822519) ^ (second >>> 15);
    }
    return (first >>> 0).toString(36).padStart(7, '0') + (second >>> 0).toString(36).padStart(7, '0');
  }
  function cleanPackItem(item) {
    if (!item || typeof item !== 'object') return null;
    const id = String(item.id || ''), token = String(item.token || '');
    if (!ID_RE.test(id) || !TOKEN_RE.test(token)) return null;
    const label = String(item.n == null ? '' : item.n).replace(/\s+/g, ' ').trim().slice(0, PACK_LABEL_MAX);
    const title = String(item.title || 'Explore this question').replace(/\s+/g, ' ').trim().slice(0, 160) || 'Explore this question';
    return {n: label, id, token: token.toLowerCase(), title, height: normalizeHeight(item.height)};
  }
  function packItems(list) {
    const out = [];
    (Array.isArray(list) ? list : []).forEach(item => {
      const clean = cleanPackItem(item);
      if (clean && out.length < PACK_MAX_ITEMS) out.push(clean);
    });
    return out;
  }
  function packCode(list) {
    const items = packItems(list);
    if (!items.length) return '';
    return packHash(JSON.stringify(['qa-pack-1'].concat(items.map(item => [item.n, item.id, item.token])))).slice(0, 10);
  }
  function validPackCode(code) { return PACK_CODE_RE.test(String(code || '')); }
  function packUrl(code) { return validPackCode(code) ? PACK_URL + '#' + code : ''; }
  function packShortText(code) { return validPackCode(code) ? PACK_SHORT + '#' + code : ''; }
  function parsePackHash(hash) {
    const text = String(hash || '').replace(/^#/, '').trim().toLowerCase();
    return validPackCode(text) ? text : '';
  }
  // The published viewer link of one app → {id, token}, or null.
  function appRef(block) {
    const url = publishedUrl(block);
    if (!url) return null;
    try { return parseShareHash(new URL(url).hash); } catch (_) { return null; }
  }
  // A Firestore REST document → plain values (strings, numbers, arrays, maps).
  function firestoreValue(value) {
    if (!value || typeof value !== 'object') return null;
    if ('stringValue' in value) return String(value.stringValue);
    if ('integerValue' in value) return Number(value.integerValue);
    if ('doubleValue' in value) return Number(value.doubleValue);
    if ('booleanValue' in value) return !!value.booleanValue;
    if ('timestampValue' in value) return String(value.timestampValue);
    if ('nullValue' in value) return null;
    if ('arrayValue' in value) return ((value.arrayValue && value.arrayValue.values) || []).map(firestoreValue);
    if ('mapValue' in value) {
      const fields = (value.mapValue && value.mapValue.fields) || {}, out = {};
      Object.keys(fields).forEach(key => { out[key] = firestoreValue(fields[key]); });
      return out;
    }
    return null;
  }
  function packFromFirestore(documentJson) {
    const fields = (documentJson && documentJson.fields) || {}, plain = {};
    Object.keys(fields).forEach(key => { plain[key] = firestoreValue(fields[key]); });
    return plain;
  }
  // The pack a page may show: only when its apps hash back to the code.
  function verifiedPack(code, raw) {
    if (!validPackCode(code) || !raw || typeof raw !== 'object') return null;
    const items = packItems(raw.items);
    if (!items.length || packCode(items) !== code) return null;
    const title = String(raw.title || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    return {code, title, items};
  }
  function packFirestoreUrl(code) {
    return validPackCode(code) ? 'https://firestore.googleapis.com/v1/projects/mathgen--app/databases/(default)/documents/' + PACK_COLLECTION + '/' + code : '';
  }
  function packQrSvg(url, size) {
    if (typeof root.qrcode !== 'function' || !url) return '';
    try {
      const qr = root.qrcode(0, 'M');
      qr.addData(url, 'Byte');
      qr.make();
      return qr.createSvgTag({cellSize:2, margin:8, scalable:true}).replace('<svg ', '<svg role="img" aria-label="Scan to open every app of this worksheet" width="' + size + '" height="' + size + '" style="width:' + size + 'px;height:' + size + 'px;min-width:' + size + 'px;flex:none" ');
    } catch (_) { return ''; }
  }
  // The strip printed once, under the worksheet's header. Inline styles only:
  // the printer, the A4 preview and the page planner all measure the same HTML.
  function packPrintBlock(pack) {
    const items = packItems(pack && pack.items);
    const code = pack && pack.code && validPackCode(pack.code) ? pack.code : packCode(items);
    const url = packUrl(code);
    if (!items.length || !url) return '';
    const labels = [];
    items.forEach(item => { if (item.n && labels.indexOf(item.n) < 0) labels.push(item.n); });
    const count = items.length;
    const which = labels.length ? ' (question' + (labels.length === 1 ? ' ' : 's ') + labels.slice(0, 12).join(', ') + (labels.length > 12 ? ', …' : '') + ')' : '';
    const svg = packQrSvg(url, 84);
    const style = 'break-inside:avoid;page-break-inside:avoid;display:flex;align-items:center;gap:12px;border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;margin:8px 0 12px;color:#17283e;background:white';
    return '<div class="question-app-pack-print print-apps-link" data-apps-code="' + code + '" style="' + style + '">' + svg
      + '<div style="min-width:0"><strong>🧩 All ' + count + ' interactive app' + (count === 1 ? '' : 's') + ' on one page' + escapeHtml(which) + '</strong>'
      + '<div style="font-size:11px;margin:3px 0;line-height:1.35">After the worksheet, scan the code or type this short link to explore every app. Make them bigger on a phone or tablet with the size buttons.</div>'
      + '<a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer" style="font-size:14px;font-weight:700;color:#124d96;text-decoration:none;letter-spacing:.01em;word-break:break-all">' + escapeHtml(packShortText(code)) + '</a></div></div>';
  }
  // Fetch one published app and check its bytes against its id, exactly as
  // the single-app viewer does. Resolves {title, html, height}.
  async function loadApp(item, options) {
    const ref = item && ID_RE.test(String(item.id || '')) && TOKEN_RE.test(String(item.token || '')) ? item : null;
    if (!ref) throw new Error('This app link is incomplete.');
    const url = storageUrlFromHash('#id=' + ref.id + '&token=' + ref.token);
    const response = await fetch(url, {credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', signal: options && options.signal});
    if (!response.ok) throw new Error('This app is unavailable. Ask your teacher to publish it again.');
    if (Number(response.headers.get('Content-Length')) > MAX_PAYLOAD_BYTES) throw new Error('This app is too large to open.');
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > MAX_PAYLOAD_BYTES) throw new Error('This app is too large to open.');
    const digest = new Uint8Array(await root.crypto.subtle.digest('SHA-256', buffer));
    const sha256 = Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
    if (sha256 !== ref.id) throw new Error('This app has changed since the worksheet was printed. Ask your teacher for a new link.');
    const payload = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer)));
    if (!payload || typeof payload !== 'object' || typeof payload.html !== 'string' || !payload.html.trim()) throw new Error('This app has no activity yet.');
    return {title: typeof payload.title === 'string' ? payload.title.slice(0, 160) : '', html: payload.html, height: payload.height};
  }

  // ── ↔ RESIZABLE APP WINDOWS (v1.487.0) ─────────────────────────────────────
  // Apps looked small on some phones and tablets. Every student-facing app can
  // now be made bigger or smaller (A− / A+, which zooms the app like the
  // browser's own zoom, so it lays itself out again at the bigger size), taller
  // or shorter (drag the bar under it, or ↑/↓ on it), and opened full screen.
  // The zoom is the iframe scaled with a CSS transform, so the app keeps its
  // state: nothing is reloaded. The chosen zoom is remembered on the device.
  const ZOOM_STEPS = [0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.5];
  const ZOOM_KEY = 'polymath-question-app-zoom';
  const HEIGHT_MIN = 200, HEIGHT_MAX = 2400;
  function clampZoom(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 1;
    let best = 1, gap = Infinity;
    ZOOM_STEPS.forEach(step => { const d = Math.abs(step - number); if (d < gap) { gap = d; best = step; } });
    return best;
  }
  function nextZoom(value, direction) {
    const index = ZOOM_STEPS.indexOf(clampZoom(value));
    return ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, index + (direction > 0 ? 1 : -1)))];
  }
  function clampStageHeight(value) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(HEIGHT_MIN, Math.min(HEIGHT_MAX, Math.round(number))) : 560;
  }
  function savedZoom() {
    try { return clampZoom(root.localStorage && root.localStorage.getItem(ZOOM_KEY) || 1); } catch (_) { return 1; }
  }
  function saveZoom(value) {
    try { if (root.localStorage) root.localStorage.setItem(ZOOM_KEY, String(clampZoom(value))); } catch (_) { /* private mode */ }
  }
  // What the iframe needs for a stage of `stageHeight` CSS px at `zoom`.
  function frameGeometry(zoom, stageHeight) {
    const z = clampZoom(zoom), h = clampStageHeight(stageHeight);
    return {zoom: z, stageHeight: h, frameWidth: (100 / z).toFixed(4).replace(/\.?0+$/, '') + '%', frameHeight: Math.round(h / z)};
  }
  const BTN = 'font:inherit;font-size:13px;font-weight:700;min-width:40px;min-height:36px;padding:4px 10px;border:1px solid #c9d6e6;border-radius:9px;background:white;color:#17304c;cursor:pointer;touch-action:manipulation';
  function resizableFrame(block, options) {
    block = block || {};
    options = options || {};
    const zoom = options.zoom == null ? savedZoom() : clampZoom(options.zoom);
    const geometry = frameGeometry(zoom, normalizeHeight(block.height) * zoom);
    const title = escapeHtml(block.title || 'Explore this question');
    return '<div class="qa-shell" data-qa-shell data-qa-zoom="' + geometry.zoom + '" data-qa-height="' + geometry.stageHeight + '" style="position:relative;background:white">'
      + '<div class="qa-bar" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:6px;padding:6px 6px 8px">'
      + '<span style="font-size:12px;color:#5c7087;margin-right:auto">Size</span>'
      + '<button type="button" data-qa-act="out" aria-label="Make the app smaller" title="Make the app smaller" style="' + BTN + '">A−</button>'
      + '<span data-qa-zoom-label aria-live="polite" style="font-size:12px;min-width:44px;text-align:center;color:#17304c">' + Math.round(geometry.zoom * 100) + '%</span>'
      + '<button type="button" data-qa-act="in" aria-label="Make the app bigger" title="Make the app bigger" style="' + BTN + '">A+</button>'
      + '<button type="button" data-qa-act="full" aria-label="Show the app full screen" title="Full screen" style="' + BTN + '">⛶ Full screen</button>'
      + '</div>'
      + '<div class="qa-stage" data-qa-stage style="position:relative;overflow:hidden;width:100%;height:' + geometry.stageHeight + 'px;border:1px solid #d8e2ef;border-radius:12px;background:white">'
      + '<iframe class="question-app-frame" title="' + title + '" sandbox="allow-scripts" referrerpolicy="no-referrer" loading="lazy" style="display:block;border:0;background:white;width:' + geometry.frameWidth + ';height:' + geometry.frameHeight + 'px;transform:scale(' + geometry.zoom + ');transform-origin:0 0" srcdoc="' + escapeHtml(sandboxDocument(block.html)) + '"></iframe>'
      + '</div>'
      + '<div class="qa-grip" data-qa-grip role="slider" tabindex="0" aria-label="App height: drag, or press the up and down arrows" aria-valuemin="' + HEIGHT_MIN + '" aria-valuemax="' + HEIGHT_MAX + '" aria-valuenow="' + geometry.stageHeight + '" title="Drag to make the app taller or shorter" style="display:flex;align-items:center;justify-content:center;gap:8px;height:26px;margin-top:2px;cursor:ns-resize;touch-action:none;user-select:none;-webkit-user-select:none;color:#7a8ca0;font-size:11px"><span style="display:block;width:48px;height:5px;border-radius:3px;background:#c9d6e6"></span>drag to resize<span style="display:block;width:48px;height:5px;border-radius:3px;background:#c9d6e6"></span></div>'
      + '</div>';
  }
  function shellParts(shell) {
    return {stage: shell.querySelector('[data-qa-stage]'), frame: shell.querySelector('[data-qa-stage] iframe'), label: shell.querySelector('[data-qa-zoom-label]'), grip: shell.querySelector('[data-qa-grip]'), bar: shell.querySelector('.qa-bar'), full: shell.querySelector('[data-qa-act="full"]')};
  }
  function isFull(shell) { return shell.getAttribute('data-qa-full') === '1'; }
  function layoutShell(shell) {
    const parts = shellParts(shell);
    if (!parts.stage || !parts.frame) return;
    const zoom = clampZoom(shell.getAttribute('data-qa-zoom'));
    let height = clampStageHeight(shell.getAttribute('data-qa-height'));
    if (isFull(shell)) {
      const viewport = (root.visualViewport && root.visualViewport.height) || root.innerHeight || 600;
      height = Math.max(HEIGHT_MIN, Math.round(viewport - (parts.bar ? parts.bar.offsetHeight : 52) - 16));
    }
    const geometry = frameGeometry(zoom, height);
    parts.stage.style.height = (isFull(shell) ? height : geometry.stageHeight) + 'px';
    parts.frame.style.width = geometry.frameWidth;
    parts.frame.style.height = Math.round(height / geometry.zoom) + 'px';
    parts.frame.style.transform = 'scale(' + geometry.zoom + ')';
    if (parts.label) parts.label.textContent = Math.round(geometry.zoom * 100) + '%';
    if (parts.grip) { parts.grip.setAttribute('aria-valuenow', String(geometry.stageHeight)); parts.grip.style.display = isFull(shell) ? 'none' : 'flex'; }
  }
  function setZoom(shell, zoom) {
    const old = clampZoom(shell.getAttribute('data-qa-zoom')), z = clampZoom(zoom);
    if (z === old) return;
    // The window grows with the app, so zooming in does not hide its bottom.
    shell.setAttribute('data-qa-height', String(clampStageHeight(clampStageHeight(shell.getAttribute('data-qa-height')) * z / old)));
    shell.setAttribute('data-qa-zoom', String(z));
    saveZoom(z);
    layoutShell(shell);
  }
  const FULL_STYLE = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483000;padding:8px;background:white;overflow:auto';
  function setFull(shell, on) {
    const parts = shellParts(shell);
    const doc = shell.ownerDocument;
    if (on) {
      shell.setAttribute('data-qa-full', '1');
      shell.setAttribute('data-qa-style', shell.getAttribute('style') || '');
      shell.setAttribute('style', FULL_STYLE);
      if (parts.full) { parts.full.textContent = '✕ Close'; parts.full.setAttribute('aria-label', 'Close full screen'); }
      try { if (doc.body) { shell.setAttribute('data-qa-overflow', doc.body.style.overflow || ''); doc.body.style.overflow = 'hidden'; } } catch (_) {}
      // The real full screen where the browser has it (not on iPhone): the
      // fixed overlay above is already full-window either way.
      try { if (shell.requestFullscreen && !doc.fullscreenElement) shell.requestFullscreen().catch(() => {}); } catch (_) {}
    } else {
      shell.removeAttribute('data-qa-full');
      shell.setAttribute('style', shell.getAttribute('data-qa-style') || 'position:relative;background:white');
      if (parts.full) { parts.full.textContent = '⛶ Full screen'; parts.full.setAttribute('aria-label', 'Show the app full screen'); }
      try { if (doc.body) doc.body.style.overflow = shell.getAttribute('data-qa-overflow') || ''; } catch (_) {}
      try { if (doc.fullscreenElement === shell && doc.exitFullscreen) doc.exitFullscreen().catch(() => {}); } catch (_) {}
    }
    layoutShell(shell);
  }
  function wireResizable(doc) {
    if (!doc || doc.__qaResizeWired) return;
    doc.__qaResizeWired = true;
    doc.addEventListener('click', event => {
      const button = event.target && event.target.closest ? event.target.closest('[data-qa-act]') : null;
      const shell = button && button.closest('[data-qa-shell]');
      if (!shell) return;
      event.preventDefault();
      const act = button.getAttribute('data-qa-act');
      if (act === 'in' || act === 'out') setZoom(shell, nextZoom(shell.getAttribute('data-qa-zoom'), act === 'in' ? 1 : -1));
      else if (act === 'full') setFull(shell, !isFull(shell));
    });
    doc.addEventListener('pointerdown', event => {
      const grip = event.target && event.target.closest ? event.target.closest('[data-qa-grip]') : null;
      const shell = grip && grip.closest('[data-qa-shell]');
      if (!shell || isFull(shell)) return;
      event.preventDefault();
      const startY = event.clientY, startHeight = clampStageHeight(shell.getAttribute('data-qa-height'));
      const stage = shellParts(shell).stage;
      // While dragging, the iframe must not swallow the pointer.
      if (stage) stage.style.pointerEvents = 'none';
      try { grip.setPointerCapture(event.pointerId); } catch (_) {}
      const move = e => { shell.setAttribute('data-qa-height', String(clampStageHeight(startHeight + e.clientY - startY))); layoutShell(shell); };
      const end = () => {
        if (stage) stage.style.pointerEvents = '';
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', end);
        grip.removeEventListener('pointercancel', end);
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', end);
      grip.addEventListener('pointercancel', end);
    });
    doc.addEventListener('keydown', event => {
      const target = event.target;
      if (event.key === 'Escape') {
        const open = doc.querySelector('[data-qa-shell][data-qa-full="1"]');
        if (open) { setFull(open, false); return; }
      }
      if (!target || !target.matches || !target.matches('[data-qa-grip]')) return;
      const shell = target.closest('[data-qa-shell]');
      const step = event.shiftKey ? 160 : 40;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        shell.setAttribute('data-qa-height', String(clampStageHeight(clampStageHeight(shell.getAttribute('data-qa-height')) + (event.key === 'ArrowDown' ? step : -step))));
        layoutShell(shell);
      }
    });
    doc.addEventListener('fullscreenchange', () => {
      // Leaving the browser's full screen (Esc, a swipe) closes ours too.
      if (!doc.fullscreenElement) doc.querySelectorAll('[data-qa-shell][data-qa-full="1"]').forEach(shell => setFull(shell, false));
    });
    const relayout = () => doc.querySelectorAll('[data-qa-shell][data-qa-full="1"]').forEach(layoutShell);
    try { (doc.defaultView || root).addEventListener('resize', relayout); } catch (_) {}
    try { if (root.visualViewport) root.visualViewport.addEventListener('resize', relayout); } catch (_) {}
  }
  if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') wireResizable(document);

  const api = {VIEWER_URL, STORAGE_BUCKET, MAX_PAYLOAD_BYTES, escapeHtml, normalizeTokenLimit, normalizeHeight, sandboxDocument, frame, contentHash, sourceHash, viewerUrl, validViewerUrl, parseShareHash, storageUrlFromHash, publishedUrl, printBlock,
    PACK_URL, PACK_SHORT, PACK_COLLECTION, PACK_MAX_ITEMS, packHash, packItems, packCode, validPackCode, packUrl, packShortText, parsePackHash, appRef, packFromFirestore, verifiedPack, packFirestoreUrl, packPrintBlock, loadApp,
    ZOOM_STEPS, clampZoom, nextZoom, clampStageHeight, frameGeometry, resizableFrame, layoutShell, setZoom, setFull, wireResizable};
  root.QuestionApps = Object.freeze(api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
