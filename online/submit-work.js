/* 📤 Submit for marking (online v1.40.0) — Zhi Kai, 1 Jan 2027: "I want you to add a submit
   worksheet for marking button where students can upload, either use the camera, launch the
   camera to take a photo of their answers, or they can upload a PDF or upload some picture in
   which you automatically compile for me." He chose the spot: under each class's print buttons.

   Three parts, all here so portal.js only needs a few hooks:
     SENDER   open() is the sheet a student or parent uses: take photos one after another with
              the camera, choose pictures, or add a PDF, in any mix. Every page becomes one
              straightened JPEG; pages can be turned, moved and removed; Send uploads them one
              by one and carries on after a dropped line. Unsent pages are kept on the device
              (IndexedDB) for three days, so a closed tab loses nothing.
     SENT     mine() / lastSentHtml(): what this account has sent.
     TEACHER  adminTabHtml(): every submission, marked by Chung GPT first. Check marking opens
              the marking screen (submit-mark.js); the PDF has the marks as they stand.

   Nothing is written from the browser: the onlineSubmissions function (submit-function/) checks
   who is asking and keeps the pages where no browser can read them. Rules: submit-core.js. */
(function () {
  'use strict';
  var SC = window.PolymathSubmitCore;
  var API = window.POLYMATH_SUBMIT_API || 'https://us-central1-mathgen--app.cloudfunctions.net/onlineSubmissions';
  var L = SC.LIMITS;

  function create(env) {
    // env: { h, toast, fail, busy, done, getUser, loadPdfJs, formatDay, formatClock, repaint }
    var h = env.h;
    var icon = function (name) { return '<span class="pl-icon pl-' + name + '" aria-hidden="true"></span>'; };
    var when = function (ms) { return env.formatDay(ms) + ', ' + env.formatClock(ms); };

    /* ================= Talking to the function ================= */
    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    // Off line: wait for the line to come back (or a while) instead of using up the tries.
    function online(ms) {
      if (navigator.onLine !== false) return Promise.resolve();
      return new Promise(function (resolve) {
        var t = setTimeout(go, ms);
        function go() { clearTimeout(t); window.removeEventListener('online', go); resolve(); }
        window.addEventListener('online', go);
      });
    }
    async function once(body, blobType) {
      var user = env.getUser();
      if (!user || typeof user.getIdToken !== 'function') throw Object.assign(new Error('Please sign in again.'), { status: 401 });
      var token = await user.getIdToken();
      var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 90000);
      try {
        var res;
        try {
          res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body), signal: stop.signal });
          if (res.ok && blobType) return new Blob([await res.arrayBuffer()], { type: blobType });
        } catch (e) { throw Object.assign(new Error('The connection dropped.'), { status: 0 }); }
        var data = await res.json().catch(function () { return null; });
        if (!res.ok || !data || !data.ok) throw Object.assign(new Error((data && data.error) || 'Something went wrong. Please try again.'), { status: res.ok ? 500 : res.status, code: data && data.code, missing: data && data.missing });
        return data;
      } finally { clearTimeout(timer); }
    }
    async function call(body, opts) {
      var tries = (opts && opts.tries) || 1;
      for (var attempt = 0; ; attempt++) {
        try { return await once(body, opts && (opts.pdf ? 'application/pdf' : opts.blob)); } catch (e) {
          if (attempt + 1 >= tries || !SC.retryable(e) || (opts && opts.stopped && opts.stopped())) throw e;
          if (opts && opts.onRetry) opts.onRetry();
          await wait(SC.backoff(attempt) * (window.POLYMATH_SUBMIT_FAST ? 0.05 : 1));
          await online(20000);
        }
      }
    }

    /* ================= Pictures ================= */
    function canvasOf(w, hh) { var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hh)); return c; }
    function drawn(source, w, hh, side) {
      var s = SC.fitScale(w, hh, side), c = canvasOf(w * s, hh * s), ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, 0, 0, c.width, c.height);
      return c;
    }
    function toBlob(canvas, q) {
      return new Promise(function (resolve, reject) { canvas.toBlob(function (b) { if (b) resolve(b); else reject(new Error('This device ran out of room for the picture.')); }, 'image/jpeg', q); });
    }
    // One page's JPEG, always under the limit: lower quality first, then a smaller picture.
    async function encode(canvas) {
      var c = canvas.width > L.pageSide || canvas.height > L.pageSide ? drawn(canvas, canvas.width, canvas.height, L.pageSide) : canvas;
      for (;;) {
        for (var q = 0.86; q > 0.5; q -= 0.1) { var b = await toBlob(c, q); if (b.size <= L.pageBytes) return { blob: b, w: c.width, h: c.height }; }
        c = drawn(c, c.width, c.height, Math.max(c.width, c.height) * 0.8);
      }
    }
    // An <img> turns a photo the way its camera says it was held, in every browser.
    function loadImage(blob) {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(blob), img = new Image();
        img.onload = function () { resolve({ img: img, free: function () { URL.revokeObjectURL(url); } }); };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
        img.src = url;
      });
    }
    // The sheet of paper cut out of a photo and levelled, or null when it is not sure enough.
    function straighten(canvas) {
      var F = window.PolymathPageFix;
      if (!F) return null;
      try {
        var d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        var img = { width: d.width, height: d.height, data: d.data };
        var sheet = F.findSheet(img);
        if (!SC.trustSheet(sheet, img.width, img.height)) return null;
        var flat = F.flatten(img, sheet.quad, L.pageSide);
        if (!flat) return null;
        var tilt = F.inkTilt(flat);
        if (Math.abs(tilt) >= 0.4 && Math.abs(tilt) <= 3) flat = F.rotate(flat, -tilt);
        var c = canvasOf(flat.width, flat.height);
        c.getContext('2d').putImageData(new ImageData(flat.data, flat.width, flat.height), 0, 0);
        return c;
      } catch (e) { return null; }
    }
    async function pageFrom(canvas, photo) {
      var page = { key: SC.newId(), turn: 0, useFlat: false, flat: null, full: null };
      var flat = photo ? straighten(canvas) : null;
      page.full = (await encode(canvas)).blob;
      if (flat) { page.flat = (await encode(flat)).blob; page.useFlat = true; }
      await settle(page);
      return page;
    }
    // The picture that is shown and sent: straightened or whole, turned the way it was asked.
    async function settle(page) {
      var base = page.useFlat && page.flat ? page.flat : page.full;
      var got = await loadImage(base), W = got.img.naturalWidth, H = got.img.naturalHeight, out = { blob: base, w: W, h: H };
      if (page.turn) {
        var side = page.turn % 180 !== 0, c = canvasOf(side ? H : W, side ? W : H), ctx = c.getContext('2d');
        ctx.translate(c.width / 2, c.height / 2); ctx.rotate(page.turn * Math.PI / 180); ctx.drawImage(got.img, -W / 2, -H / 2);
        out = await encode(c);
      }
      got.free();
      if (page.url) URL.revokeObjectURL(page.url);
      page.blob = out.blob; page.w = out.w; page.h = out.h; page.url = URL.createObjectURL(out.blob);
    }
    function base64(blob) {
      return new Promise(function (resolve, reject) {
        var r = new FileReader();
        r.onload = function () { resolve(String(r.result).split(',')[1] || ''); };
        r.onerror = function () { reject(new Error('This page could not be read. Please take it again.')); };
        r.readAsDataURL(blob);
      });
    }

    /* ================= Unsent pages, kept on this device ================= */
    var DB = 'polymath-online-submit', STORE = 'drafts';
    function idb(mode, work) {
      return new Promise(function (resolve, reject) {
        var open = indexedDB.open(DB, 1);
        open.onupgradeneeded = function () { open.result.createObjectStore(STORE, { keyPath: 'key' }); };
        open.onerror = function () { reject(open.error); };
        open.onsuccess = function () {
          var db = open.result, tx = db.transaction(STORE, mode), req = work(tx.objectStore(STORE));
          tx.oncomplete = function () { db.close(); resolve(req && req.result); };
          tx.onerror = tx.onabort = function () { db.close(); reject(tx.error); };
        };
      });
    }
    // Writes go one after another, and `wiped` goes up at sign-out: a save that was still
    // waiting then is dropped, so it cannot bring the pages back.
    var wiped = 0, writes = Promise.resolve();
    function inTurn(work) { writes = writes.then(work, work); return writes; }
    var draftStore = {
      get: function (key) { return idb('readonly', function (s) { return s.get(key); }).catch(function () { return null; }); },
      put: function (draft, mark) { return inTurn(function () { return mark !== wiped ? false : idb('readwrite', function (s) { return s.put(draft); }).then(function () { return true; }).catch(function () { return false; }); }); },
      drop: function (key) { return inTurn(function () { return idb('readwrite', function (s) { return s.delete(key); }).catch(function () {}); }); },
      // A shared family computer: signing out leaves nobody's homework behind.
      clear: function () { wiped++; return inTurn(function () { return idb('readwrite', function (s) { return s.clear(); }).catch(function () {}); }); }
    };

    /* ================= The sheet ================= */
    var live = null;     // the open sheet
    function openSheet(job) {
      // job: { course, title, childKey, childName, worksheets: [{ id, name, tag }], worksheetId, preview }
      if (live) return;
      var user = env.getUser();
      var s = {
        job: job, worksheetId: job.worksheetId, pages: [], working: 0, workText: '', phase: 'pages', // pages | sending | sent
        error: '', note: '', sent: 0, retrying: false, sendId: '', sendSign: '', draftKey: SC.draftKey(user && user.uid, job.childKey, job.course.id),
        closed: false, result: null, mark: wiped
      };
      var back = document.createElement('div');
      back.className = 'sw-back';
      back.innerHTML = '<div class="sw-sheet" role="dialog" aria-modal="true" aria-labelledby="swTitle">' +
        '<header class="sw-head"><div><h2 id="swTitle">Submit for marking</h2><p id="swWho"></p></div>' +
        '<button type="button" class="sw-x" data-sw="close" aria-label="Close">×</button></header>' +
        '<div class="sw-body" id="swBody"></div><footer class="sw-foot" id="swFoot"></footer>' +
        '<input type="file" id="swShoot" accept="image/*" capture="environment" hidden>' +
        '<input type="file" id="swPics" accept="image/*" multiple hidden>' +
        '<input type="file" id="swPdf" accept="application/pdf,.pdf" multiple hidden>' +
        '<div class="sw-say" role="status" aria-live="polite" id="swSay"></div></div>';
      var $ = function (sel) { return back.querySelector(sel); };
      var opener = document.activeElement;
      document.body.appendChild(back);
      document.documentElement.classList.add('sw-open');
      live = s;
      $('#swWho').textContent = [job.childName, job.title].filter(Boolean).join(' · ');

      function say(text) { $('#swSay').textContent = text; }
      function current() { return job.worksheets.filter(function (w) { return w.id === s.worksheetId; })[0] || job.worksheets[0]; }

      function addHtml(first) {
        return '<div class="sw-add' + (first ? ' is-first' : '') + '">' +
          '<button type="button" class="sw-way' + (first ? ' is-main' : '') + '" data-sw="camera">' + icon('camera') + '<span><b>' + (first ? 'Take photos' : 'Take more') + '</b>' + (first ? '<small>Use the camera, one page after another</small>' : '') + '</span></button>' +
          '<button type="button" class="sw-way" data-sw="pictures">' + icon('image') + '<span><b>' + (first ? 'Choose pictures' : 'Pictures') + '</b>' + (first ? '<small>Photos already on this device</small>' : '') + '</span></button>' +
          '<button type="button" class="sw-way" data-sw="pdf">' + icon('worksheets') + '<span><b>' + (first ? 'Upload a PDF' : 'PDF') + '</b>' + (first ? '<small>A scan or a file you wrote on</small>' : '') + '</span></button></div>';
      }
      function pageHtml(p, i) {
        var n = i + 1, wide = p.w > p.h;
        return '<li class="sw-page" data-key="' + p.key + '"><button type="button" class="sw-thumb" data-sw="look" aria-label="Look at page ' + n + '"><img src="' + p.url + '" alt="Page ' + n + '"><span class="sw-n">' + n + '</span>' +
          (wide && !p.turn ? '<span class="sw-side">Sideways? Tap turn</span>' : '') + '</button>' +
          '<div class="sw-tools"><button type="button" data-sw="left"' + (i ? '' : ' disabled') + ' aria-label="Move page ' + n + ' earlier">' + icon('prev') + '</button>' +
          '<button type="button" data-sw="right"' + (i < s.pages.length - 1 ? '' : ' disabled') + ' aria-label="Move page ' + n + ' later">' + icon('next') + '</button>' +
          '<button type="button" data-sw="turn" aria-label="Turn page ' + n + '">' + icon('redo') + '</button>' +
          '<button type="button" data-sw="remove" aria-label="Remove page ' + n + '">' + icon('trash') + '</button></div></li>';
      }
      function sentNote() {
        var was = SC.sentFor(box.items, job.course.id, job.childKey).filter(function (x) { return x.worksheetId === s.worksheetId; })[0];
        return was ? '<p class="sw-was">' + icon('check') + ' You sent this worksheet on ' + h(when(was.sentAt)) + ' (' + SC.pagesWord(was.pages) + '). Sending it again adds another copy.</p>' : '';
      }
      function bodyHtml() {
        if (s.phase === 'sent') {
          return '<div class="sw-done"><div class="sw-tick">' + icon('check') + '</div><h3>Sent for marking</h3>' +
            '<p>' + h(s.result.worksheetName) + '<br>' + SC.pagesWord(s.result.pages) + ' · ' + h(when(s.result.sentAt)) + '</p>' +
            '<button type="button" class="btn" data-sw="open-sent">' + icon('open') + ' See what was sent</button></div>';
        }
        if (s.phase === 'sending') {
          var total = s.pages.length, pct = Math.round(100 * s.sent / total);
          return '<div class="sw-sending"><h3>' + (s.sent < total ? 'Sending page ' + (s.sent + 1) + ' of ' + total : 'Putting it together') + '</h3>' +
            '<div class="sw-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="Sending"><span style="width:' + pct + '%"></span></div>' +
            '<p>' + (s.retrying ? 'The connection is slow. Still trying, and nothing is lost.' : 'Keep this page open until it says Sent.') + '</p></div>';
        }
        var tag = function (w) { return w.name + (w.tag ? ' (' + w.tag + ')' : ''); };
        return (job.preview ? '<p class="sw-info">Preview: this is what a student sees. Nothing is sent from here.</p>' : '') +
          '<label class="sw-label" for="swSheet">Which worksheet is it?</label><select id="swSheet" class="sw-select">' +
          job.worksheets.map(function (w) { return '<option value="' + h(w.id) + '"' + (w.id === s.worksheetId ? ' selected' : '') + '>' + h(tag(w)) + '</option>'; }).join('') + '</select>' + sentNote() +
          (s.note ? '<p class="sw-info" id="swNote"><span>' + h(s.note) + '</span><button type="button" class="sw-link" data-sw="again">Start again</button></p>' : '') +
          (s.error ? '<p class="sw-error" role="alert">' + h(s.error) + '</p>' : '') +
          (s.pages.length || s.working
            ? '<ol class="sw-pages">' + s.pages.map(pageHtml).join('') + (s.working ? '<li class="sw-page is-working"><div class="sw-thumb"><span class="sw-spin"></span></div><div class="sw-wait">' + h(s.workText || 'Getting the page ready') + '</div></li>' : '') + '</ol>' + addHtml(false)
            : addHtml(true) + '<p class="sw-hint">One page to a photo, in good light, with the whole page in view.</p>');
      }
      function footHtml() {
        if (s.phase === 'sent') return '<button type="button" class="btn btn-primary sw-send" data-sw="close">Done</button>';
        if (s.phase === 'sending') return '<button type="button" class="btn sw-send" data-sw="stop">Stop sending</button>';
        if (!s.pages.length) return '';
        return '<button type="button" class="btn btn-primary sw-send" data-sw="send"' + (s.working || job.preview ? ' disabled' : '') + '>' + icon('upload') + ' Send ' + SC.pagesWord(s.pages.length) + ' for marking</button>';
      }
      function paint() {
        if (s.closed) return;
        var body = $('#swBody'), top = body.scrollTop, focus = document.activeElement, at = focus && back.contains(focus) && focus.closest('[data-key]');
        var again = focus && back.contains(focus) && focus.dataset ? { key: at && at.dataset.key, sw: focus.dataset.sw, id: focus.id } : null;
        body.innerHTML = bodyHtml();
        $('#swFoot').innerHTML = footHtml();
        $('#swFoot').hidden = !footHtml();
        body.scrollTop = top;
        if (again && !back.contains(document.activeElement)) {
          var next = again.id ? $('#' + again.id) : again.key ? $('[data-key="' + again.key + '"] [data-sw="' + again.sw + '"]') : again.sw ? $('[data-sw="' + again.sw + '"]') : null;
          if (!next || next.disabled) next = $('.sw-x');
          next.focus({ preventScroll: true });
        }
      }

      /* ---- Keeping the unsent pages ---- */
      var saveTimer = 0;
      function keep() {
        clearTimeout(saveTimer);
        if (job.preview) return;
        saveTimer = setTimeout(function () {
          if (s.phase === 'sent' || s.mark !== wiped) return;
          if (!s.pages.length) { draftStore.drop(s.draftKey); return; }
          draftStore.put({ key: s.draftKey, at: Date.now(), worksheetId: s.worksheetId, sendId: s.sendId, sendSign: s.sendSign,
            pages: s.pages.map(function (p) { return { key: p.key, turn: p.turn, useFlat: p.useFlat, flat: p.flat, full: p.full }; }) }, s.mark);
        }, 250);
      }
      async function restore() {
        var draft = await draftStore.get(s.draftKey);
        if (!SC.draftFresh(draft, Date.now())) { if (draft) draftStore.drop(s.draftKey); return; }
        s.working++; paint();
        var got = [];
        for (var i = 0; i < draft.pages.length; i++) {
          var p = Object.assign({}, draft.pages[i]);
          try { await settle(p); got.push(p); } catch (e) { /* a page this device could not keep */ }
        }
        s.working--;
        if (s.closed || !got.length) { paint(); return; }
        s.pages = got.concat(s.pages);
        if (job.worksheets.some(function (w) { return w.id === draft.worksheetId; })) s.worksheetId = draft.worksheetId;
        if (got.length === draft.pages.length) { s.sendId = draft.sendId || ''; s.sendSign = draft.sendSign || ''; }
        s.note = 'We kept the ' + SC.pagesWord(got.length) + ' you have not sent yet.';
        paint();
      }

      /* ---- Adding pages ---- */
      var line = Promise.resolve();   // one picture at a time: a phone has little memory
      function queue(text, work) {
        s.working++; s.workText = text; s.error = ''; paint();
        line = line.then(function () { return wait(0); }).then(work).catch(function (e) { s.error = (e && e.message) || 'That page could not be read. Please try again.'; })
          .then(function () { s.working--; if (!s.closed) { paint(); keep(); } });
        return line;
      }
      function push(page) { if (s.closed) { URL.revokeObjectURL(page.url); return; } s.pages.push(page); say('Page ' + s.pages.length + ' added'); paint(); }
      function full() { s.error = 'One submission can hold up to ' + L.pages + ' pages. Send these first, then send the rest.'; }
      function addFiles(files) {
        Array.prototype.forEach.call(files || [], function (file) {
          var kind = SC.fileKind(file);
          if (kind === 'image') queue('Getting the page ready', function () { return addPicture(file); });
          else if (kind === 'pdf') queue('Reading the PDF', function () { return addPdf(file); });
          else { s.error = '“' + file.name + '” is not a picture or a PDF.'; paint(); }
        });
      }
      async function addPicture(file) {
        if (s.pages.length >= L.pages) return full();
        var got;
        try { got = await loadImage(file); } catch (e) {
          throw new Error(/hei[cf]/i.test(file.type + file.name) ? 'This browser cannot open iPhone HEIC pictures. Send it from the iPhone instead, or save it as a JPG first.' : '“' + file.name + '” could not be opened. Please choose another picture.');
        }
        var c = drawn(got.img, got.img.naturalWidth, got.img.naturalHeight, L.workSide);
        got.free();
        push(await pageFrom(c, true));
      }
      async function addPdf(file) {
        if (file.size > L.pdfBytes) throw new Error('“' + file.name + '” is too large. Please send a PDF under 60 MB.');
        var lib, pdf;
        try { lib = await env.loadPdfJs(); } catch (e) { throw new Error('The PDF reader could not load. Check your connection and try again.'); }
        try { pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise; } catch (e) {
          throw new Error(e && e.name === 'PasswordException' ? '“' + file.name + '” is locked with a password. Please save a copy without one.' : '“' + file.name + '” could not be opened. Please check the file.');
        }
        try {
          var room = SC.roomFor(s.pages.length, pdf.numPages);
          for (var n = 1; n <= room && !s.closed; n++) {
            s.workText = 'Reading page ' + n + ' of ' + pdf.numPages; paint();
            var page = await pdf.getPage(n), base = page.getViewport({ scale: 1 });
            var view = page.getViewport({ scale: L.pageSide / Math.max(base.width, base.height) });
            var c = canvasOf(view.width, view.height), ctx = c.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
            await page.render({ canvasContext: ctx, viewport: view }).promise;
            push(await pageFrom(c, false));
          }
          if (room < pdf.numPages) full();
        } finally { try { pdf.destroy(); } catch (e) { /* already gone */ } }
      }

      /* ---- The camera: page after page without leaving it ---- */
      function camera() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $('#swShoot').click(); return; }
        var cam = document.createElement('div'), stream = null, off = false;
        cam.className = 'sw-cam';
        cam.setAttribute('role', 'dialog'); cam.setAttribute('aria-modal', 'true'); cam.setAttribute('aria-label', 'Camera');
        cam.innerHTML = '<video playsinline muted autoplay></video><div class="sw-cam-top"><span id="swCamHint">Starting the camera…</span></div>' +
          '<div class="sw-cam-foot"><div class="sw-cam-count" id="swCamCount" aria-live="polite"></div>' +
          '<button type="button" class="sw-shutter" data-cam="shoot" aria-label="Take the photo" disabled></button>' +
          '<button type="button" class="sw-cam-done" data-cam="done">Done</button></div>';
        back.appendChild(cam);
        var video = cam.querySelector('video'), shutter = cam.querySelector('.sw-shutter');
        function count() {
          var n = s.pages.length + s.working, last = s.pages[s.pages.length - 1];
          cam.querySelector('#swCamCount').innerHTML = n ? (last ? '<img src="' + last.url + '" alt="">' : '') + '<span>' + SC.pagesWord(n) + '</span>' : '';
        }
        function end() {
          if (off) return;
          off = true; s.cameraEnd = null;
          if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
          document.removeEventListener('visibilitychange', hidden);
          cam.remove(); paint();
          var b = $('[data-sw="send"]:not([disabled])') || $('[data-sw="camera"]') || $('.sw-x');
          if (b) b.focus({ preventScroll: true });
        }
        // Leaving the app lets go of the camera; coming back finds the pages already taken.
        function hidden() { if (document.visibilityState === 'hidden') end(); }
        document.addEventListener('visibilitychange', hidden);
        s.cameraEnd = end;
        count();
        cam.addEventListener('click', function (e) {
          var b = e.target.closest('[data-cam]');
          e.stopPropagation();
          if (!b) return;
          if (b.dataset.cam === 'done') { end(); return; }
          if (!video.videoWidth) return;
          if (s.pages.length + s.working >= L.pages) { full(); end(); return; }
          var shot = drawn(video, video.videoWidth, video.videoHeight, L.workSide);
          cam.classList.remove('is-flash'); void cam.offsetWidth; cam.classList.add('is-flash');
          queue('Getting the page ready', async function () { push(await pageFrom(shot, true)); if (!off) count(); }).then(function () { if (!off) count(); });
          count();
          cam.querySelector('#swCamHint').textContent = 'Got it. Turn to the next page, or tap Done.';
        });
        navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1920 } } }).then(function (got) {
          stream = got;
          if (off) { got.getTracks().forEach(function (t) { t.stop(); }); return; }
          video.srcObject = got;
          video.onloadedmetadata = function () {
            video.play().catch(function () {});
            shutter.disabled = false; shutter.focus({ preventScroll: true });
            cam.querySelector('#swCamHint').textContent = Math.max(video.videoWidth, video.videoHeight) < 1280
              ? 'This camera is not very sharp. A phone gives clearer pages.' : 'Fit the whole page in view, then tap the button.';
          };
        }).catch(function (err) {
          end();
          s.error = err && err.name === 'NotAllowedError'
            ? 'The camera is blocked for this page. Allow it in your browser settings, or use the buttons below.'
            : 'The camera could not start here. You can use the buttons below instead.';
          paint();
          // The phone's own camera app needs no permission from this page.
          var way = $('.sw-add');
          if (way && !$('#swOwnCamera')) way.insertAdjacentHTML('beforebegin', '<button type="button" class="btn sw-own" id="swOwnCamera" data-sw="own-camera">' + icon('camera') + ' Use the phone’s own camera</button>');
        });
      }

      /* ---- One page, large ---- */
      function look(key) {
        var p = s.pages.filter(function (x) { return x.key === key; })[0];
        if (!p) return;
        var v = document.createElement('div');
        v.className = 'sw-look'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true'); v.setAttribute('aria-label', 'Page ' + (s.pages.indexOf(p) + 1));
        function draw() {
          v.innerHTML = '<div class="sw-look-pic"><img src="' + p.url + '" alt="Page ' + (s.pages.indexOf(p) + 1) + '"></div><div class="sw-look-foot">' +
            (p.flat ? '<button type="button" class="btn" data-look="whole">' + (p.useFlat ? 'Show the whole photo' : 'Straighten the page') + '</button>' : '') +
            '<button type="button" class="btn" data-look="turn">' + icon('redo') + ' Turn</button><button type="button" class="btn btn-primary" data-look="close">Done</button></div>';
        }
        function end() { v.remove(); s.lookEnd = null; paint(); var t = $('[data-key="' + key + '"] .sw-thumb'); if (t) t.focus({ preventScroll: true }); }
        v.addEventListener('click', async function (e) {
          e.stopPropagation();
          var b = e.target.closest('[data-look]');
          if (!b) return;
          if (b.dataset.look === 'close') { end(); return; }
          b.disabled = true;
          if (b.dataset.look === 'whole') p.useFlat = !p.useFlat; else p.turn = (p.turn + 90) % 360;
          await settle(p); draw(); keep();
          var same = v.querySelector('[data-look="' + b.dataset.look + '"]'); if (same) same.focus();
        });
        draw(); back.appendChild(v); s.lookEnd = end;
        v.querySelector('[data-look="close"]').focus();
      }

      /* ---- Sending ---- */
      function sign() { return s.worksheetId + ':' + s.pages.map(function (p) { return p.key + p.turn + (p.useFlat ? 'f' : ''); }).join(','); }
      async function send() {
        if (!s.pages.length || s.working || job.preview || s.phase === 'sending') return;
        // The same pages sent again carry on where they stopped; changed pages are a new send.
        if (s.sendSign !== sign() || !s.sendId) { s.sendId = SC.newId(); s.sendSign = sign(); }
        keep();
        var run = s.run = { stopped: false }, pages = s.pages.slice(), id = s.sendId;
        var opts = { tries: 6, stopped: function () { return run.stopped; }, onRetry: function () { if (!run.stopped && !s.retrying) { s.retrying = true; paint(); } } };
        s.phase = 'sending'; s.sent = 0; s.error = ''; s.note = ''; s.retrying = false; paint();
        try {
          var begun = await call({ action: 'start', id: id, courseId: job.course.id, worksheetId: s.worksheetId, child: job.childKey, pages: pages.length }, opts);
          var have = {};
          (begun.have || []).forEach(function (n) { have[n] = true; });
          if (begun.state !== 'sent') {
            var round = async function () {
              var left = pages.map(function (_, i) { return i + 1; }).filter(function (n) { return !have[n]; });
              s.sent = pages.length - left.length; paint();
              var next = 0;
              var worker = async function () {
                while (next < left.length && !run.stopped) {
                  var n = left[next++];
                  await call({ action: 'page', id: id, n: n, jpeg: await base64(pages[n - 1].blob) }, opts);
                  have[n] = true;
                  if (!run.stopped) { s.sent++; s.retrying = false; paint(); }
                }
              };
              await Promise.all([worker(), worker()]);
            };
            await round();
            if (run.stopped) return;
            var end;
            try { end = await call({ action: 'finish', id: id, pages: pages.length }, opts); } catch (e) {
              if (e.code !== 'pages-missing') throw e;
              (e.missing || []).forEach(function (n) { delete have[n]; });
              await round();
              end = await call({ action: 'finish', id: id, pages: pages.length }, opts);
            }
          } else end = await call({ action: 'finish', id: id, pages: pages.length }, opts);
          s.result = end.submission; s.phase = 'sent'; s.retrying = false;
          clearTimeout(saveTimer);
          await draftStore.drop(s.draftKey);
          box.items = [end.submission].concat(box.items.filter(function (x) { return x.id !== end.submission.id; }));
          paint(); say('Sent for marking');
          env.repaint();
          var d = $('.sw-send'); if (d) d.focus({ preventScroll: true });
        } catch (e) {
          if (run.stopped) return;
          run.stopped = true;
          s.phase = 'pages'; s.retrying = false;
          s.error = SC.retryable(e) ? 'The connection dropped, so this has not been sent yet. Your pages are safe here. Tap Send to carry on.' : e.message;
          paint(); $('#swBody').scrollTop = 0;
        }
      }
      function stop() { if (s.run) s.run.stopped = true; s.phase = 'pages'; s.retrying = false; s.error = 'Stopped. This has not been sent. Your pages are still here.'; paint(); }

      /* ---- Closing ---- */
      function close() {
        if (s.phase === 'sending') { if (!window.confirm('Your worksheet is still being sent. Stop sending it?')) return; if (s.run) s.run.stopped = true; }
        if (s.cameraEnd) s.cameraEnd();
        var left = s.phase !== 'sent' && s.pages.length && !job.preview;
        s.closed = true; live = null;
        back.remove();
        document.documentElement.classList.remove('sw-open');
        document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('beforeunload', leaving);
        s.pages.forEach(function (p) { URL.revokeObjectURL(p.url); });
        if (left) env.toast('Not sent yet. Your ' + SC.pagesWord(s.pages.length) + (s.pages.length === 1 ? ' is' : ' are') + ' kept on this device for 3 days.');
        if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
        else { var b = document.querySelector('[data-action="submit-work"][data-id="' + job.course.id + '"]'); if (b) b.focus({ preventScroll: true }); }
      }
      s.close = close;
      function leaving(e) { if (s.phase === 'sending') { e.preventDefault(); e.returnValue = ''; } }
      function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (s.lookEnd) s.lookEnd(); else if (s.cameraEnd) s.cameraEnd(); else close(); return; }
        if (e.key !== 'Tab') return;
        var area = back.querySelector('.sw-cam, .sw-look') || $('.sw-sheet');
        var stops = Array.prototype.filter.call(area.querySelectorAll('button, select, input, a[href]'), function (x) { return !x.disabled && x.offsetParent !== null; });
        if (!stops.length) return;
        var at = stops.indexOf(document.activeElement);
        if (e.shiftKey ? at <= 0 : at === stops.length - 1 || at < 0) { e.preventDefault(); stops[e.shiftKey ? stops.length - 1 : 0].focus(); }
      }
      document.addEventListener('keydown', onKey, true);
      window.addEventListener('beforeunload', leaving);

      back.addEventListener('change', function (e) {
        var el = e.target;
        if (el.id === 'swSheet') { s.worksheetId = el.value; paint(); keep(); return; }
        if (el.type === 'file') { var files = Array.prototype.slice.call(el.files || []); el.value = ''; if (files.length) addFiles(files); }
      });
      ['dragover', 'drop'].forEach(function (t) {
        back.addEventListener(t, function (e) { e.preventDefault(); if (t === 'drop' && s.phase === 'pages' && e.dataTransfer) addFiles(e.dataTransfer.files); });
      });
      back.addEventListener('click', function (e) {
        var b = e.target.closest('[data-sw]');
        if (!b || b.disabled) return;
        var row = b.closest('[data-key]'), key = row && row.dataset.key, at = s.pages.findIndex(function (p) { return p.key === key; });
        switch (b.dataset.sw) {
          case 'close': close(); break;
          case 'camera': camera(); break;
          case 'own-camera': $('#swShoot').click(); break;
          case 'pictures': $('#swPics').click(); break;
          case 'pdf': $('#swPdf').click(); break;
          case 'look': look(key); break;
          case 'left': case 'right': s.pages = SC.move(s.pages, at, b.dataset.sw === 'left' ? -1 : 1); paint(); keep(); break;
          case 'turn': if (at >= 0) { var p = s.pages[at]; p.turn = (p.turn + 90) % 360; b.disabled = true; settle(p).then(function () { paint(); keep(); }); } break;
          case 'remove':
            if (at < 0) break;
            URL.revokeObjectURL(s.pages[at].url); s.pages.splice(at, 1); s.error = ''; if (!s.pages.length) s.note = '';
            paint(); keep(); say('Page removed'); break;
          case 'again':
            if (!window.confirm('Remove these ' + SC.pagesWord(s.pages.length) + ' and start again?')) break;
            s.pages.forEach(function (x) { URL.revokeObjectURL(x.url); }); s.pages = []; s.note = ''; s.error = ''; paint(); keep(); break;
          case 'send': send(); break;
          case 'stop': stop(); break;
          case 'open-sent': openPdf(s.result, b); break;
        }
      });
      paint();
      $('.sw-x').focus({ preventScroll: true });
      if (!job.preview) restore();
      return s;
    }

    /* ================= One submission as a PDF ================= */
    function openPdf(x, button) {
      // Opened at the tap itself, or a phone's pop-up blocker stops it.
      var win = window.open('', '_blank');
      try { if (win) { win.document.title = 'Opening…'; win.document.body.innerHTML = '<p style="font:16px system-ui;padding:32px;color:#4A5768">Opening the worksheet…</p>'; } } catch (e) { /* the tab is not ours to write in */ }
      env.busy(button, true);
      return call({ action: 'pdf', id: x.id }, { tries: 3, pdf: true }).then(function (blob) {
        var url = URL.createObjectURL(blob);
        if (win && !win.closed) win.location.href = url; else save(url, x);
        setTimeout(function () { URL.revokeObjectURL(url); }, 10 * 60000);
      }).catch(function (e) { if (win) win.close(); env.fail('Could not open the worksheet', e); }).then(function () { env.busy(button, false); });
    }
    function save(url, x) { var a = document.createElement('a'); a.href = url; a.download = SC.pdfName(x); document.body.appendChild(a); a.click(); a.remove(); }
    function downloadPdf(x, button) {
      env.busy(button, true);
      return call({ action: 'pdf', id: x.id }, { tries: 3, pdf: true }).then(function (blob) {
        var url = URL.createObjectURL(blob);
        save(url, x);
        setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
        env.busy(button, false); env.done(button, 'Saved');
      }).catch(function (e) { env.busy(button, false); env.fail('Could not download', e); });
    }

    /* ================= What this account has sent ================= */
    var box = { items: [], uid: '', at: 0 };
    function loadMine() {
      var user = env.getUser();
      if (!user || (box.uid === user.uid && Date.now() - box.at < 5 * 60000)) return;
      if (box.uid !== user.uid) box.items = [];
      box.uid = user.uid; box.at = Date.now();
      call({ action: 'mine' }, { tries: 2 }).then(function (r) { if (box.uid === user.uid) { box.items = r.items || []; if (box.items.length) env.repaint(); } })
        .catch(function (e) { console.warn('What was sent could not be read', e && e.message); });
    }
    // The button under a class's print buttons, and the newest thing sent from there.
    function barHtml(course, title, childKey, preview) {
      var sent = preview ? [] : SC.sentFor(box.items, course.id, childKey), back = SC.newestReturned(sent);
      return '<div class="submit-bar"><button type="button" class="btn submit-btn" data-action="submit-work" data-id="' + h(course.id) + '" aria-label="' + h('Submit for marking · ' + title) + '">' +
        icon('camera') + '<span class="submit-text"><b>Submit for marking</b><small>Take photos, or upload pictures or a PDF</small></span></button>' +
        (back ? '<div class="submit-back"><span><b>' + h(back.worksheetName) + '</b> is marked' + (back.score && back.score.of ? ': <b>' + SC.scoreWords(back.score) + '</b>' : '') + '</span><button type="button" class="btn" data-action="submit-open" data-id="' + h(back.id) + '" aria-label="' + h('See the marked worksheet: ' + back.worksheetName) + '">See it</button></div>' : '') +
        (sent.length ? '<details class="submit-sent" id="submit-sent-' + h(course.id) + '"><summary>' + icon('check') + '<span>Last sent: <b>' + h(sent[0].worksheetName) + '</b>, ' + h(when(sent[0].sentAt)) + '</span></summary><ul>' +
          sent.slice(0, 20).map(function (x) {
            return '<li><span><b>' + h(x.worksheetName) + '</b><small>' + SC.pagesWord(x.pages) + ' · ' + h(when(x.sentAt)) + (x.returned ? ' · marked' + (x.score && x.score.of ? ' ' + SC.scoreWords(x.score) : '') : '') + '</small></span><button type="button" class="btn btn-sm" data-action="submit-open" data-id="' + h(x.id) + '" aria-label="' + h('Open what was sent: ' + x.worksheetName) + '">Open</button></li>';
          }).join('') + '</ul></details>' : '') + '</div>';
    }

    /* ================= The teacher's tab ================= */
    var VIEW = 'polymathOnline.submittedView';
    var desk = { items: [], more: 0, loaded: false, loading: false, error: '', at: 0, view: SC.cleanView(readView()) };
    function readView() { try { var v = JSON.parse(localStorage.getItem(VIEW) || '{}'); delete v.find; return v; } catch (e) { return {}; } }
    function setView(change) {
      desk.view = SC.cleanView(Object.assign({}, desk.view, change));
      try { localStorage.setItem(VIEW, JSON.stringify({ show: desk.view.show, sort: desk.view.sort, group: desk.view.group })); } catch (e) { /* this visit only */ }
    }
    function loadDesk(older) {
      if (desk.loading) return Promise.resolve();
      desk.loading = true; desk.error = '';
      return call({ action: 'list', before: older ? desk.more : 0 }, { tries: 3 }).then(function (r) {
        var have = {}, keepOld = older ? desk.items : [];
        (r.items || []).forEach(function (x) { have[x.id] = true; });
        desk.items = keepOld.filter(function (x) { return !have[x.id]; }).concat(r.items || []);
        desk.more = r.more || 0; desk.loaded = true; desk.at = Date.now();
      }).catch(function (e) { desk.error = e.message; }).then(function () { desk.loading = false; env.repaint(); });
    }
    // Called on every admin render: reads the list on arrival, then at most every two minutes.
    // While Chung GPT is marking something, more often: its row says when it is ready.
    var deskTimer = 0;
    function beingMarked() { return desk.items.some(function (x) { return x.ai && (x.ai.state === 'queued' || x.ai.state === 'marking'); }); }
    function watchDesk() {
      if (!deskTimer) deskTimer = setInterval(function () { if (document.visibilityState === 'visible' && desk.at) watchDesk(); }, 15000);
      if (!desk.loading && Date.now() - desk.at > (beingMarked() ? 14000 : 120000)) { desk.at = Date.now(); loadDesk(); }
    }
    var Mark = window.PolymathSubmitMark.create({
      h: h, toast: env.toast, fail: env.fail, call: call, formatDay: env.formatDay, formatClock: env.formatClock,
      changed: function (x) { desk.items = desk.items.map(function (y) { return y.id === x.id ? x : y; }); env.repaint(); },
      next: function (id) { return SC.nextToMark(SC.teacherRows(desk.items, Object.assign({}, desk.view, { show: 'todo' })), id); }
    });
    function aiChip(x) {
      var c = SC.aiState(x);
      return '<div><span class="sub-ai' + (c.kind ? ' is-' + c.kind : '') + '">' + (c.kind === 'wait' ? '<span class="sw-spin" aria-hidden="true"></span>' : '') + h(c.text) + '</span></div>';
    }
    function rowHtml(x) {
      return '<li class="sub-row' + (x.marked ? ' is-marked' : '') + '"><div class="sub-main"><div class="sub-name">' + h(x.childName) + '<span class="chip chip-' + (x.subject === 'math' ? 'math' : 'science') + '">' + h(SC.classWord(x)) + '</span></div>' +
        '<div class="sub-sheet">' + h(x.worksheetName) + '</div><div class="sub-when">' + SC.pagesWord(x.pages) + ' · sent ' + h(when(x.sentAt)) + (x.marked && x.markedAt && !x.returned ? ' · marked ' + h(env.formatDay(x.markedAt)) : '') + '</div>' + aiChip(x) + '</div>' +
        '<div class="sub-acts"><button type="button" class="btn' + (x.marked ? '' : ' btn-primary') + '" data-action="sub-check" data-id="' + h(x.id) + '" aria-label="' + h('Check marking: ' + x.childName + ', ' + x.worksheetName) + '">' + icon('pencil') + ' Check marking</button>' +
        '<button type="button" class="btn" data-action="sub-open" data-id="' + h(x.id) + '" aria-label="' + h('Open ' + x.childName + ', ' + x.worksheetName) + '">' + icon('open') + ' Open PDF</button>' +
        '<button type="button" class="btn" data-action="sub-download" data-id="' + h(x.id) + '" aria-label="' + h('Download ' + x.childName + ', ' + x.worksheetName) + '">' + icon('download') + ' Download</button>' +
        '<button type="button" class="btn sub-mark" data-action="sub-mark" data-id="' + h(x.id) + '" aria-pressed="' + !!x.marked + '" aria-label="' + h((x.marked ? 'Put back in To mark: ' : 'Marked: ') + x.childName + ', ' + x.worksheetName) + '"><span class="sub-box" aria-hidden="true">' + (x.marked ? icon('check') : '') + '</span> Marked</button></div></li>';
    }
    function rowsHtml() {
      if (!desk.loaded) return desk.error ? '<div class="empty"><p>' + h(desk.error) + '</p><button type="button" class="btn" data-action="sub-refresh">Try again</button></div>' : '<div class="loader"><div class="spinner" aria-hidden="true"></div><div>Getting the worksheets…</div></div>';
      var rows = SC.teacherRows(desk.items, desk.view);
      if (!rows.length) {
        var none = !desk.items.length ? ['Nothing sent yet', 'When a student taps Submit for marking, their worksheet appears here as one PDF.']
          : desk.view.show === 'todo' && !desk.view.group && !desk.view.find ? ['All marked', 'Nothing is waiting for you.'] : ['Nothing here', 'No worksheet fits these choices.'];
        return '<div class="empty"><h3>' + none[0] + '</h3><p>' + none[1] + '</p></div>';
      }
      return '<ol class="sub-rows">' + rows.map(rowHtml).join('') + '</ol>';
    }
    function adminTabHtml() {
      var v = desk.view, opt = function (list, on) { return list.map(function (x) { return '<option value="' + h(x[0]) + '"' + (x[0] === on ? ' selected' : '') + '>' + h(x[1]) + '</option>'; }).join(''); };
      var counts = { todo: SC.toMark(desk.items), done: desk.items.length - SC.toMark(desk.items), all: desk.items.length };
      var groups = [['', 'All classes']].concat(SC.groups(desk.items).map(function (g) { return [g.value, g.value + (g.todo ? ' (' + g.todo + ' to mark)' : '')]; }));
      if (v.group && !groups.some(function (g) { return g[0] === v.group; })) groups.push([v.group, v.group]);
      return '<div class="section reveal" id="submittedTab"><div class="section-head"><div><h2 class="section-heading">Submitted work</h2>' +
        '<div class="section-note">Chung GPT marks each worksheet first. Check it, change what you like, then return it. Students see nothing until you do.</div></div>' +
        '<button type="button" class="btn btn-sm" data-action="sub-refresh">' + icon('refresh') + ' Refresh</button></div>' +
        '<div class="sub-tools"><div class="sub-show" role="group" aria-label="Show">' + SC.SHOW.map(function (x) {
          return '<button type="button" data-action="sub-show" data-value="' + x[0] + '" aria-pressed="' + (v.show === x[0]) + '">' + x[1] + '<span>' + counts[x[0]] + '</span></button>';
        }).join('') + '</div>' +
        '<label><span>Class</span><select id="subGroup">' + opt(groups, v.group) + '</select></label>' +
        '<label><span>Sort</span><select id="subSort">' + opt(SC.SORT, v.sort) + '</select></label>' +
        '<label class="sub-find"><span>Find</span><input id="subFind" type="search" placeholder="Child or worksheet" value="' + h(v.find) + '" autocomplete="off"></label></div>' +
        (desk.loaded && desk.error ? '<p class="sw-error">' + h(desk.error) + '</p>' : '') +
        '<div class="card" id="subRows">' + rowsHtml() + '</div>' +
        (desk.more ? '<div class="sub-older"><button type="button" class="btn" data-action="sub-older">Show older ones</button></div>' : '') + '</div>';
    }
    function mark(x, button) {
      env.busy(button, true);
      call({ action: 'mark', id: x.id, marked: !x.marked }, { tries: 3 }).then(function (r) {
        desk.items = desk.items.map(function (y) { return y.id === x.id ? r.submission : y; });
        env.repaint();
        env.toast(r.submission.marked ? x.childName + '’s worksheet is now under Marked.' : x.childName + '’s worksheet is back in To mark.');
      }).catch(function (e) { env.busy(button, false); env.fail('Could not save that', e); });
    }
    function byId(list, id) { return list.filter(function (x) { return x.id === id; })[0]; }

    // Every data-action here that portal.js does not know. True when it was one of these.
    function onAction(action, id, el) {
      var x;
      switch (action) {
        case 'submit-open': x = byId(box.items, id); if (x) openPdf(x, el); return true;
        case 'sub-check': x = byId(desk.items, id); if (x) Mark.open(x); return true;
        case 'sub-open': x = byId(desk.items, id); if (x) openPdf(x, el); return true;
        case 'sub-download': x = byId(desk.items, id); if (x) downloadPdf(x, el); return true;
        case 'sub-mark': x = byId(desk.items, id); if (x) mark(x, el); return true;
        case 'sub-show': setView({ show: el.dataset.value }); env.repaint(); return true;
        case 'sub-refresh': env.busy(el, true); loadDesk(); return true;
        case 'sub-older': env.busy(el, true); loadDesk(true); return true;
      }
      return false;
    }
    document.addEventListener('change', function (e) {
      if (e.target.id === 'subGroup') { setView({ group: e.target.value }); env.repaint(); }
      if (e.target.id === 'subSort') { setView({ sort: e.target.value }); env.repaint(); }
    });
    document.addEventListener('input', function (e) {
      if (e.target.id !== 'subFind') return;
      setView({ find: e.target.value });
      var rows = document.getElementById('subRows');
      if (rows) rows.innerHTML = rowsHtml();
    });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && desk.loaded && Date.now() - desk.at > 60000) loadDesk(); });

    function signedOut() {
      if (live) { live.phase = 'pages'; live.close(); }
      Mark.close();
      box = { items: [], uid: '', at: 0 };
      desk.items = []; desk.loaded = false; desk.at = 0; desk.more = 0;
    }
    return { open: openSheet, barHtml: barHtml, loadMine: loadMine, adminTabHtml: adminTabHtml, watchDesk: watchDesk, toMark: function () { return SC.toMark(desk.items); },
      onAction: onAction, signedOut: signedOut, clearDrafts: draftStore.clear, _desk: desk };
  }

  window.PolymathSubmitWork = { create: create };
})();
