/*
  POLYMATH GUIDED TUTORIAL  (tour.js v1.2.0, 22 December 2026)
  =============================================================
  One script, shared by every student and parent page, exactly like
  access-gate.js and email-sign-in.js. It puts a "Tutorial" button on the page.
  Tapping it starts a walkthrough that dims the page, draws a glowing border
  around ONE real button at a time and explains it in a sentence a primary
  school pupil (or a busy parent on a phone) can follow. Where it helps, the
  step asks the user to tap the glowing button for real: the tour lets that one
  tap through and moves on by itself.

  Asked for by Zhi Kai on 30 Nov 2026 before releasing the sites to families:
  "a tutorial button that literally borders and highlights buttons for
  students to click, to guide them how to use each website".

  HOW A PAGE USES IT
      <script defer src="../student/tour.js?v=1.2.0"></script>
      <script>
        (window.polymathTours = window.polymathTours || []).push({
          id: 'homework',                 // remembers "seen" per page on this device
          name: 'Homework Helper',        // shown on the first card
          button: { mount: '#mapsBtn', where: 'before', compact: true },   // optional: in the page's
                                          // own top bar instead of the bottom-left corner
                                          // (compact: just "?" on phones)
          steps: [
            { title: 'Welcome!', text: 'This quick tour shows you around.' },  // no target → centred card
            { target: '#photoButton', title: 'Take a photo', text: '…', tap: true },
            { target: ['#signedIn .name', '#signInButton'], title: '…', text: '…' },
            { target: () => document.querySelector('…'), when: () => isSignedIn(), … }
          ]
        });
      </script>
  The queue works whichever script runs first. The Ans Key app (another repo)
  loads it from https://polymathlc.github.io/cer/student/tour.js.

  A STEP
    target   CSS selector, a list of selectors (the first VISIBLE match wins) or
             a function returning an element. No target → a card in the middle.
    title    a few words.  text  one or two short sentences (plain text; **bold**
             is allowed and becomes <b>).
    tap      true → the user is asked to tap the glowing thing; that tap goes
             through to the page and the tour moves on after it. Use it ONLY for
             buttons that stay on this page (tabs, menus, filters), never for a
             link that opens another page.
    when     a function; false → the step is skipped this time.
    before   a function run just before the step is shown (e.g. open a tab).
    optional default true: a step whose target is missing or hidden is SKIPPED
             silently, so one step list covers signed-in and signed-out views,
             phones and computers.
    padding  extra space around the glow, in px (default 8).
    scroll   false → do not scroll the element into view.
    signIn   true → a "tap it" step on a sign-in button or form (v1.1.0). The
             tap goes through and the tour WAITS, out of the way, while the
             user signs in (a small "carry on signing in" bar at the bottom).
             Once the tour's signedIn test is true it comes back by itself and
             carries on with the signed-in page. A Google sign-in that reloads
             the page (redirect) is picked up again for 10 minutes.
    waitFor  the same for any other wait: a function; the tour waits after the
             tap until it returns true.  waitText  the words on the bar.
    afterSignIn true → shown only right after such a wait ("You are in!").
    title and text may also be functions (worked out when the step shows).
  A step list should end with a centred "All done" card; one is added if not.

  A TOUR (besides id, name, steps, button, hint)                    v1.1.0
    signedIn   CSS selector(s) or a function: is someone signed in now?
               Pages with a sign-in say how to tell, so the tour knows which
               part of the page the user is in.
    isAdmin    CSS selector(s) or a function: is this the centre's admin view?
    adminSteps the steps shown instead of `steps` when isAdmin is true when
               the tour starts (or right after a sign-in wait), so staff get a
               tour of the admin tools rather than no tutorial at all.
    adminName  the name on the admin tour's first card.
  "AFTER LOGGING IN THE TUTORIAL STOPS" (Zhi Kai, 30 Nov 2026), fixed in v1.1.0:
  • A tour started signed out waits through the sign-in and goes on (signIn).
  • Somebody who saw the signed-out tour (or signs in without it) gets the
    tip bubble once more: "You are signed in! Tap Tutorial to see what you can
    do here now." The same once for the admin view. Each part of the page
    (signed out, signed in, admin) is remembered separately on the device.
  • A tour that ends while still signed out says to tap Tutorial again after
    signing in.

  WHAT IT NEVER DOES
  • It never presses a button by itself, never changes the page's data and
    never signs anybody in. The only thing it stores is two small flags per
    page in localStorage (tutorial seen / hint dismissed), wrapped in try/catch.
  • It stays below the access gate's pop-up (that uses the very top z-index),
    so a student waiting for approval sees the pop-up, not the tour.
  • With prefers-reduced-motion the glow does not pulse and nothing slides.

  FIRST VISIT
  The first time a device opens a page with a tour, a small speech bubble next
  to the Tutorial button says "New here? Tap Tutorial for a quick tour."
  It never starts by itself. The bubble goes away for good once it is closed (✕)
  or the tutorial is opened. A page can turn the bubble off with hint: false.

  Public API (window.PolymathTour):
    add(config)   register a page's tour (same as pushing onto polymathTours)
    start(id?)    start a tour (the first registered one when no id is given)
    stop()        close the running tour
    next(), back()
    isRunning()
    isWaiting()   true while the tour waits for a sign-in
    version
*/
(function () {
  'use strict';

  var VERSION = '1.2.0';
  if (window.PolymathTour && window.PolymathTour.version) {
    // Loaded twice (two tags, or a page and an embedded widget): keep the first copy.
    return;
  }

  var STORE_SEEN = 'polymath-tour-seen-';
  var STORE_HINT = 'polymath-tour-hint-closed-';
  var STORE_WAIT = 'polymath-tour-waiting';      // sessionStorage: a tour waiting for a sign-in
  var WAIT_KEEP_MS = 10 * 60 * 1000;             // a redirect sign-in is picked up for 10 minutes
  var Z_BUTTON = 9980;           // just under the install button (9990); a page's own pop-ups cover it
  var Z_TOUR = 2147483000;
  var PHONE_WIDTH = 640;

  var tours = [];                // registered configs, in the order they arrived
  var running = null;            // { tour, index, history[], el, cleanup[] }
  var styleAdded = false;
  var reduceMotion = false;
  try { reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* fine */ }

  /* ─────────────── small helpers ─────────────── */

  function store(key, value) {
    try {
      if (value === undefined) return window.localStorage.getItem(key);
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch (e) { /* private mode or blocked storage: the tour still works, it just forgets */ }
    return null;
  }

  // The same for sessionStorage (this tab only): a tour waiting for a sign-in
  // that reloads the page.
  function sessionStore(key, value) {
    try {
      if (value === undefined) return window.sessionStorage.getItem(key);
      if (value === null) window.sessionStorage.removeItem(key);
      else window.sessionStorage.setItem(key, value);
    } catch (e) { /* blocked storage: a redirect sign-in then just ends the tour */ }
    return null;
  }

  function escapeHtml(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Plain text with **bold** → safe HTML. Nothing else is interpreted.
  function richText(text) {
    var safe = escapeHtml(text);
    return safe.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
  }

  function isPhone() {
    return (window.innerWidth || document.documentElement.clientWidth || 1024) < PHONE_WIDTH;
  }

  // Is this element really on screen for the user (not hidden, not zero-sized,
  // not inside a closed <details>, not display:none somewhere up the tree)?
  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    // [hidden] on the element or an ancestor is the usual "not now" switch on these pages.
    if (el.closest && el.closest('[hidden]')) return false;
    var rects = el.getClientRects();
    if (!rects || !rects.length) return false;
    var rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    var style = window.getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none') return false;
    if (parseFloat(style.opacity || '1') < 0.05) return false;
    var closedDetails = el.parentElement && el.parentElement.closest('details:not([open])');
    if (closedDetails) {
      var summary = closedDetails.querySelector('summary');
      if (!summary || !summary.contains(el)) return false;
    }
    return true;
  }

  function findTarget(target) {
    if (!target) return null;
    try {
      if (typeof target === 'function') {
        var found = target();
        if (found && found.nodeType === 1 && isVisible(found)) return found;
        if (found && found.length) {
          for (var k = 0; k < found.length; k += 1) if (isVisible(found[k])) return found[k];
        }
        return null;
      }
      var list = Array.isArray(target) ? target : [target];
      for (var i = 0; i < list.length; i += 1) {
        var matches = document.querySelectorAll(list[i]);
        for (var j = 0; j < matches.length; j += 1) {
          if (isVisible(matches[j])) return matches[j];
        }
      }
    } catch (e) {
      // A bad selector in one step must never break the whole tour.
      if (window.console && console.warn) console.warn('[tour] step target failed', target, e);
    }
    return null;
  }

  function stepAllowed(step) {
    if (!step) return false;
    if (step.afterSignIn && !(running && running.didWait)) return false;
    if (typeof step.when === 'function') {
      try { if (!step.when()) return false; } catch (e) { return false; }
    }
    if (!step.target) return true;          // a centred card is always allowed
    return !!findTarget(step.target);
  }

  // A tour's signedIn / isAdmin test: CSS selector(s) (true when one of them
  // is on the screen) or a function. Never throws.
  function test(rule) {
    if (!rule) return false;
    try {
      if (typeof rule === 'function') return !!rule();
      return !!findTarget(rule);
    } catch (e) { return false; }
  }

  // Which part of the page the user is in: '' (a page without a sign-in),
  // 'out' (signed out), 'in' (signed in) or 'admin'.
  function stageOf(tour) {
    if (tour.isAdmin && tour.adminSteps && test(tour.isAdmin)) return 'admin';
    if (!tour.signedIn) return '';
    return test(tour.signedIn) ? 'in' : 'out';
  }

  function seenKey(tour, stage) {
    return STORE_SEEN + tour.id + (stage === 'in' || stage === 'admin' ? '-' + stage : '');
  }

  function hintKey(tour, stage) {
    return STORE_HINT + tour.id + (stage === 'in' || stage === 'admin' ? '-' + stage : '');
  }

  /* ─────────────── styles ─────────────── */

  function addStyles() {
    if (styleAdded) return;
    styleAdded = true;
    var css = [
      /* The Tutorial button */
      '.pt-button{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:7px;',
      'min-height:40px;padding:8px 15px 8px 10px;border-radius:999px;background:#FFE08A;color:#3B2A00;',
      'font:600 14px/1.1 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;letter-spacing:.01em;',
      'cursor:pointer;box-shadow:0 1px 2px rgba(60,40,0,.12),0 4px 14px rgba(60,40,0,.10);white-space:nowrap;-webkit-tap-highlight-color:transparent;',
      'transition:background .15s ease,box-shadow .15s ease}',
      '.pt-button:hover{background:#FFD666;box-shadow:0 1px 2px rgba(60,40,0,.14),0 8px 20px rgba(60,40,0,.14)}',
      '.pt-button:active{background:#FFCB45;box-shadow:0 1px 2px rgba(60,40,0,.16)}',
      '.pt-button:focus-visible{outline:3px solid #1A73E8;outline-offset:3px}',
      '.pt-button .pt-button-icon{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:50%;background:#3B2A00;color:#FFE08A;font-size:13px;font-weight:800}',
      '.pt-button.pt-inline{min-height:36px;padding:6px 12px 6px 8px;font-size:14px;box-shadow:none}',
      '@media (max-width:' + (PHONE_WIDTH - 1) + 'px){.pt-button.pt-compact{padding:6px;min-width:36px}.pt-button.pt-compact .pt-button-words{display:none}}',
      '.pt-floating{position:fixed;left:max(14px,env(safe-area-inset-left));bottom:max(14px,env(safe-area-inset-bottom));z-index:' + Z_BUTTON + '}',
      '@media (max-width:' + (PHONE_WIDTH - 1) + 'px){.pt-floating.pt-mini{width:44px;height:44px;min-height:44px;padding:0}.pt-floating.pt-mini .pt-button-words{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}.pt-floating.pt-mini .pt-button-icon{background:none;color:inherit;font-size:19px}}',
      /* never over an open sheet or dialog */
      'body.sheet-open .pt-floating,body:has(dialog[open]) .pt-floating{visibility:hidden}',
      '.pt-floating.pt-right{left:auto;right:max(14px,env(safe-area-inset-right))}',
      '.pt-floating.pt-top{bottom:auto;top:max(14px,env(safe-area-inset-top))}',
      '@media print{.pt-button,.pt-hint,.pt-layer,.pt-wait{display:none!important}}',

      /* The first-visit hint bubble */
      '.pt-hint{position:fixed;z-index:' + Z_BUTTON + ';max-width:min(270px,calc(100vw - 28px));box-sizing:border-box;',
      'background:#1F2937;color:#fff;border-radius:14px;padding:11px 38px 11px 14px;',
      'font:500 14.5px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.25)}',
      '.pt-hint b{color:#FFC93C}',
      '.pt-hint-close{all:unset;position:absolute;top:6px;right:6px;width:28px;height:28px;display:grid;place-items:center;border-radius:50%;cursor:pointer;color:#cbd5e1;font-size:16px}',
      '.pt-hint-close:hover,.pt-hint-close:focus-visible{background:rgba(255,255,255,.12);color:#fff}',
      '.pt-hint::after{content:"";position:absolute;width:14px;height:14px;background:#1F2937;transform:rotate(45deg)}',
      '.pt-hint.pt-below::after{top:-6px;left:var(--pt-arrow,24px)}',
      '.pt-hint.pt-above::after{bottom:-6px;left:var(--pt-arrow,24px)}',
      '.pt-hint{animation:pt-pop .35s ease both}',

      /* The tour layer */
      '.pt-layer{position:fixed;inset:0;z-index:' + Z_TOUR + ';pointer-events:none}',
      '.pt-layer [hidden],.pt-button[hidden],.pt-layer[hidden],.pt-wait [hidden]{display:none!important}',

      /* v1.1.0: the bar shown while the tour waits for a sign-in */
      '.pt-wait{position:fixed;z-index:' + (Z_BUTTON + 2) + ';left:12px;right:12px;bottom:max(14px,env(safe-area-inset-bottom));margin:0 auto;',
      'box-sizing:border-box;width:fit-content;max-width:min(620px,calc(100vw - 24px));display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px;',
      'background:#1F2937;color:#fff;border-radius:16px;padding:10px 12px 10px 14px;box-shadow:0 12px 32px rgba(0,0,0,.3);',
      'font:500 15px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;animation:pt-pop .3s ease both}',
      '.pt-wait b{color:#FFC93C}',
      '.pt-wait .pt-wait-words{flex:1 1 220px;min-width:0}',
      '.pt-wait .pt-wait-dot{display:inline-block;width:9px;height:9px;margin-right:8px;border-radius:50%;background:#FFC93C;vertical-align:1px;animation:pt-blink 1.2s ease-in-out infinite}',
      '.pt-wait .pt-wait-row{display:flex;gap:6px;margin-left:auto}',
      '.pt-wait button{all:unset;box-sizing:border-box;min-height:38px;padding:8px 12px;border-radius:10px;cursor:pointer;font-weight:700;font-size:14.5px;background:rgba(255,255,255,.12);color:#fff;-webkit-tap-highlight-color:transparent}',
      '.pt-wait button:hover{background:rgba(255,255,255,.2)}',
      '.pt-wait button:focus-visible{outline:3px solid #FFC93C;outline-offset:2px}',
      '@keyframes pt-blink{0%,100%{opacity:1}50%{opacity:.25}}',
      '.pt-block{position:fixed;pointer-events:auto;background:transparent;touch-action:none}',
      '.pt-hole{position:fixed;border-radius:14px;pointer-events:none;',
      'box-shadow:0 0 0 4px #FFC93C,0 0 0 8px rgba(255,201,60,.45),0 0 0 200vmax rgba(15,23,42,.62);',
      'transition:top .25s ease,left .25s ease,width .25s ease,height .25s ease,border-radius .25s ease}',
      '.pt-hole.pt-centre{box-shadow:0 0 0 200vmax rgba(15,23,42,.62);width:0!important;height:0!important}',
      '.pt-hole.pt-tap{animation:pt-pulse 1.4s ease-in-out infinite}',
      '.pt-finger{position:fixed;font-size:34px;line-height:1;pointer-events:none;filter:drop-shadow(0 3px 4px rgba(0,0,0,.35));animation:pt-tapme 1.1s ease-in-out infinite}',
      '.pt-card{position:fixed;pointer-events:auto;box-sizing:border-box;width:min(360px,calc(100vw - 24px));',
      'background:#fff;color:#1F2937;border-radius:18px;padding:18px 18px 14px;',
      'box-shadow:0 18px 50px rgba(0,0,0,.35);font:400 16.5px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;',
      'transition:top .25s ease,left .25s ease;outline:none}',
      '.pt-card.pt-docked{width:auto;left:12px!important;right:12px}',
      '.pt-card .pt-count{display:flex;align-items:center;gap:6px;margin:0 0 8px;font-size:13px;font-weight:700;color:#6B7280;letter-spacing:.02em}',
      '.pt-dots{display:flex;gap:4px;flex-wrap:wrap}',
      '.pt-dots i{display:block;width:7px;height:7px;border-radius:50%;background:#E5E7EB}',
      '.pt-dots i.on{background:#F59E0B}',
      '.pt-dots i.done{background:#FCD34D}',
      '.pt-card h2{margin:0 0 6px;font-size:19px;line-height:1.3;font-weight:800;color:#111827;letter-spacing:0}',
      '.pt-card p{margin:0}',
      '.pt-card p b{color:#B45309}',
      '.pt-tapnote{display:flex;align-items:center;gap:8px;margin:10px 0 0;padding:8px 11px;border-radius:11px;background:#FEF3C7;color:#92400E;font-weight:700;font-size:15px}',
      '.pt-row{display:flex;align-items:center;gap:8px;margin-top:14px}',
      '.pt-row .pt-gap{flex:1}',
      '.pt-btn{all:unset;box-sizing:border-box;min-height:44px;padding:10px 16px;border-radius:12px;cursor:pointer;font-weight:700;font-size:15.5px;text-align:center;-webkit-tap-highlight-color:transparent}',
      '.pt-btn:focus-visible{outline:3px solid #1A73E8;outline-offset:2px}',
      '.pt-main{background:#0F766E;color:#fff;min-width:96px}',
      '.pt-main:hover{background:#115E59}',
      '.pt-quiet{background:#F3F4F6;color:#374151;min-width:72px}',
      '.pt-quiet:hover{background:#E5E7EB}',
      '.pt-btn[disabled]{opacity:.4;cursor:default}',
      '.pt-close{all:unset;position:absolute;top:10px;right:10px;width:34px;height:34px;display:grid;place-items:center;border-radius:50%;cursor:pointer;color:#6B7280;font-size:18px}',
      '.pt-close:hover,.pt-close:focus-visible{background:#F3F4F6;color:#111827}',
      '.pt-card.pt-enter{animation:pt-pop .28s ease both}',
      '@keyframes pt-pop{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}',
      '@keyframes pt-pulse{0%,100%{box-shadow:0 0 0 4px #FFC93C,0 0 0 8px rgba(255,201,60,.45),0 0 0 200vmax rgba(15,23,42,.62)}',
      '50%{box-shadow:0 0 0 5px #FFC93C,0 0 0 16px rgba(255,201,60,.18),0 0 0 200vmax rgba(15,23,42,.62)}}',
      '@keyframes pt-tapme{0%,100%{transform:translate(0,0)}50%{transform:translate(-4px,-8px)}}',
      '@media (prefers-reduced-motion: reduce){.pt-hole,.pt-card{transition:none}.pt-hole.pt-tap,.pt-finger,.pt-card.pt-enter,.pt-hint,.pt-wait,.pt-wait .pt-wait-dot{animation:none}}'
    ].join('');
    var style = document.createElement('style');
    style.id = 'polymath-tour-style';
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }

  /* ─────────────── the Tutorial button and the first-visit hint ─────────────── */

  function makeButton(tour) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'pt-button';
    button.setAttribute('data-tour-button', tour.id);
    button.setAttribute('aria-label', 'Tutorial: show me how to use ' + (tour.name || 'this page'));
    button.title = 'Show me how to use ' + (tour.name || 'this page');
    button.innerHTML = '<span class="pt-button-icon" aria-hidden="true">?</span><span class="pt-button-words">' +
      escapeHtml(tour.buttonText || 'Tutorial') + '</span>';
    button.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      start(tour.id);
    });
    return button;
  }

  function placeButton(tour) {
    if (tour.buttonEl && tour.buttonEl.isConnected) return tour.buttonEl;
    var options = tour.button || {};
    var button = makeButton(tour);
    if (options.className) button.className += ' ' + options.className;
    var mount = null;
    if (options.mount) {
      try { mount = typeof options.mount === 'function' ? options.mount() : document.querySelector(options.mount); } catch (e) { mount = null; }
    }
    if (mount) {
      button.className += ' pt-inline' + (options.compact ? ' pt-compact' : '');
      if (options.where === 'prepend') mount.insertBefore(button, mount.firstChild);
      else if (options.where === 'before') mount.parentNode.insertBefore(button, mount);
      else if (options.where === 'after') mount.parentNode.insertBefore(button, mount.nextSibling);
      else mount.appendChild(button);
    } else {
      button.className += ' pt-floating';
      if (options.corner === 'bottom-right') button.className += ' pt-right';
      if (options.corner === 'top-right') button.className += ' pt-right pt-top';
      if (options.corner === 'top-left') button.className += ' pt-top';
      document.body.appendChild(button);
    }
    tour.buttonEl = button;
    return button;
  }

  // Some pages only show the button once something exists (e.g. after sign-in).
  function refreshButtons() {
    tours.forEach(function (tour) {
      var show = true;
      if (typeof tour.showButton === 'function') {
        try { show = !!tour.showButton(); } catch (e) { show = true; }
      }
      if (show) {
        var mountWanted = tour.button && tour.button.mount;
        // A page that re-renders its header can drop our button: put it back.
        var button = placeButton(tour);
        if (mountWanted && button.classList.contains('pt-floating')) {
          // The mount appeared after we fell back to floating: move it in.
          var mount = null;
          try { mount = typeof mountWanted === 'function' ? mountWanted() : document.querySelector(mountWanted); } catch (e) { mount = null; }
          if (mount) { button.remove(); tour.buttonEl = null; placeButton(tour); }
        }
        tour.buttonEl.hidden = false;
        // v1.1.0: the tip follows the part of the page the user is in (a new
        // "You are signed in!" tip replaces a stale one, and so on).
        var wanted = hintFor(tour);
        if (tour.hintEl && (!wanted || tour.hintEl.getAttribute('data-key') !== wanted.key)) removeHint(tour);
        maybeHint(tour, wanted);
        // v1.2.0: once the tip has been read, a phone shows just the "?" (it was
        // covering the page). The button keeps its name for screen readers.
        tour.buttonEl.classList.toggle('pt-mini', !wanted);
      } else if (tour.buttonEl) {
        tour.buttonEl.hidden = true;
        removeHint(tour);
      }
    });
  }

  function removeHint(tour) {
    if (tour.hintEl) { tour.hintEl.remove(); tour.hintEl = null; }
  }

  // Which tip (if any) the button should carry now:
  //  • never been in the tutorial and never closed the tip → "New here?";
  //  • signed in (or in the admin view) for the first time since → one more
  //    tip for that part of the page, until it is opened or closed.
  function hintFor(tour) {
    if (tour.hint === false) return null;
    var stage = stageOf(tour);
    var staged = stage === 'in' || stage === 'admin';
    var seenAny = store(STORE_SEEN + tour.id) || store(seenKey(tour, 'in')) || store(seenKey(tour, 'admin'));
    if (!seenAny && !store(STORE_HINT + tour.id)) {
      return { key: STORE_HINT + tour.id, stage: stage,
        text: stage === 'admin' ? (tour.adminHint || 'New here? Tap **Tutorial** for a tour of the admin tools.')
          : (tour.hintText || 'New here? Tap **Tutorial** for a quick tour of this page.') };
    }
    if (staged && !store(seenKey(tour, stage)) && !store(hintKey(tour, stage))) {
      return { key: hintKey(tour, stage), stage: stage,
        text: stage === 'admin' ? (tour.adminHint || 'Tap **Tutorial** for a tour of the admin tools.')
          : (tour.signedInHint || 'You are signed in! Tap **Tutorial** to see what you can do here now.') };
    }
    return null;
  }

  function maybeHint(tour, wanted) {
    if (tour.hintEl || running) return;
    if (wanted === undefined) wanted = hintFor(tour);
    if (!wanted) return;
    var button = tour.buttonEl;
    if (!button || !isVisible(button)) return;
    var hint = document.createElement('div');
    hint.className = 'pt-hint';
    hint.setAttribute('role', 'note');
    hint.setAttribute('data-key', wanted.key);
    hint.innerHTML = '<span>' + richText(wanted.text) + '</span>' +
      '<button type="button" class="pt-hint-close" aria-label="Close this tip">✕</button>';
    hint.querySelector('.pt-hint-close').addEventListener('click', function (event) {
      event.stopPropagation();
      // Closing a tip closes it for this part of the page too, so a signed-in
      // user who closes "New here?" is not shown "You are signed in!" next.
      store(wanted.key, '1');
      if (wanted.stage === 'in' || wanted.stage === 'admin') store(hintKey(tour, wanted.stage), '1');
      removeHint(tour);
    });
    hint.addEventListener('click', function (event) {
      if (event.target.closest('.pt-hint-close')) return;
      start(tour.id);
    });
    hint.style.cursor = 'pointer';
    document.body.appendChild(hint);
    tour.hintEl = hint;
    positionHint(tour);
  }

  function positionHint(tour) {
    var hint = tour.hintEl;
    var button = tour.buttonEl;
    if (!hint || !button) return;
    if (!isVisible(button)) { hint.style.display = 'none'; return; }
    hint.style.display = '';
    var b = button.getBoundingClientRect();
    var h = hint.getBoundingClientRect();
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var below = b.top < vh / 2;
    var top = below ? b.bottom + 12 : b.top - h.height - 12;
    var left = Math.min(Math.max(10, b.left + b.width / 2 - 30), vw - h.width - 10);
    hint.classList.toggle('pt-below', below);
    hint.classList.toggle('pt-above', !below);
    hint.style.top = Math.round(top) + 'px';
    hint.style.left = Math.round(left) + 'px';
    hint.style.setProperty('--pt-arrow', Math.round(Math.min(Math.max(14, b.left + b.width / 2 - left - 7), h.width - 28)) + 'px');
  }

  /* ─────────────── running a tour ─────────────── */

  function buildLayer() {
    var layer = document.createElement('div');
    layer.className = 'pt-layer';
    layer.setAttribute('data-polymath-tour', '');
    layer.innerHTML =
      '<div class="pt-hole"></div>' +
      '<div class="pt-block" data-side="top"></div>' +
      '<div class="pt-block" data-side="bottom"></div>' +
      '<div class="pt-block" data-side="left"></div>' +
      '<div class="pt-block" data-side="right"></div>' +
      '<div class="pt-block" data-side="cover"></div>' +
      '<div class="pt-finger" aria-hidden="true" hidden>👆</div>' +
      '<div class="pt-card" role="dialog" aria-modal="true" aria-live="polite" tabindex="-1">' +
        '<button type="button" class="pt-close" aria-label="Close the tutorial">✕</button>' +
        '<div class="pt-count"><span class="pt-count-words"></span><span class="pt-dots" aria-hidden="true"></span></div>' +
        '<h2 class="pt-title"></h2>' +
        '<p class="pt-text"></p>' +
        '<div class="pt-tapnote" hidden><span aria-hidden="true">👆</span><span class="pt-tapnote-words">Tap the glowing button to try it.</span></div>' +
        '<div class="pt-row">' +
          '<button type="button" class="pt-btn pt-quiet" data-pt="back">Back</button>' +
          '<span class="pt-gap"></span>' +
          '<button type="button" class="pt-btn pt-main" data-pt="next">Next</button>' +
        '</div>' +
      '</div>';
    // A tap on the dimmed page outside the glow does nothing (no accidental
    // presses while reading), but it gives the card a little nudge so the
    // user's eyes go back to it.
    Array.prototype.forEach.call(layer.querySelectorAll('.pt-block'), function (block) {
      block.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        nudgeCard();
      });
    });
    layer.querySelector('.pt-close').addEventListener('click', function () { stop(true); });
    layer.querySelector('[data-pt="back"]').addEventListener('click', function () { back(); });
    layer.querySelector('[data-pt="next"]').addEventListener('click', function () { next(); });
    return layer;
  }

  function nudgeCard() {
    if (!running) return;
    var card = running.layer.querySelector('.pt-card');
    card.classList.remove('pt-enter');
    void card.offsetWidth;
    card.classList.add('pt-enter');
  }

  // The step list for this start: the admin tour for the admin view, the
  // normal one otherwise, with the "All done" card at the end. A sign-in step
  // is a "tap it" step that waits for the tour's signedIn test.
  function normaliseSteps(tour, admin) {
    var list = admin && Array.isArray(tour.adminSteps) ? tour.adminSteps : tour.steps;
    var steps = (list || []).filter(Boolean).map(function (step) {
      var copy = {};
      for (var key in step) if (Object.prototype.hasOwnProperty.call(step, key)) copy[key] = step[key];
      if (copy.signIn) {
        copy.tap = true;
        if (typeof copy.waitFor !== 'function') copy.waitFor = function () { return test(tour.signedIn); };
        if (!copy.tapText) copy.tapText = 'Tap the glowing button to sign in.';
        if (!copy.waitText) copy.waitText = '**Sign in now.** The tutorial carries on by itself once you are in.';
      }
      return copy;
    });
    var last = steps[steps.length - 1];
    if (!last || last.target || !last.final) {
      steps.push({
        final: true,
        title: tour.doneTitle || 'All done! 🎉',
        text: function () {
          // Still signed out at the end (the sign-in step was skipped): say
          // how to see the rest.
          if (tour.signedIn && !admin && !test(tour.signedIn)) {
            return tour.doneTextSignedOut || 'Once you have signed in, tap **Tutorial** again: it shows you everything inside.';
          }
          return tour.doneText || 'You can tap **Tutorial** any time to see this again.';
        }
      });
    }
    return steps;
  }

  function start(id, resume) {
    var tour = null;
    if (id) tours.forEach(function (t) { if (t.id === id) tour = t; });
    if (!tour) tour = tours[0];
    if (!tour) return false;
    if (running) stop(false);
    addStyles();
    removeHint(tour);
    var stage = stageOf(tour);
    store(STORE_SEEN + tour.id, String(Date.now()));
    if (stage === 'in' || stage === 'admin') store(seenKey(tour, stage), String(Date.now()));
    var admin = resume ? !!resume.admin : stage === 'admin';
    var resumeAt = resume ? resume.index : -1;

    var layer = buildLayer();
    document.body.appendChild(layer);
    running = {
      tour: tour,
      steps: normaliseSteps(tour, admin),
      admin: admin,
      index: -1,
      history: [],
      layer: layer,
      el: null,
      lastFocus: document.activeElement,
      raf: 0,
      tapHandler: null,
      waiting: null,       // { index, since } while the tour waits for a sign-in
      didWait: false,      // a sign-in wait has just ended (afterSignIn steps)
      waitEl: null
    };
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', schedulePosition, { passive: true });
    window.addEventListener('scroll', schedulePosition, { passive: true, capture: true });
    if (typeof tour.onStart === 'function') { try { tour.onStart(); } catch (e) { /* page hook only */ } }
    if (resumeAt >= 0 && running.steps[resumeAt] && typeof running.steps[resumeAt].waitFor === 'function') {
      // Back after a sign-in that reloaded the page: go on waiting at that step.
      running.index = resumeAt;
      pauseForWait(running.steps[resumeAt]);
    } else if (!goTo(firstAllowed(0, 1), true)) {
      stop(false);
      return false;
    }
    loop();
    return true;
  }

  function firstAllowed(from, direction) {
    var steps = running.steps;
    for (var i = from; i >= 0 && i < steps.length; i += direction) {
      var step = steps[i];
      if (typeof step.before === 'function' && direction > 0 && step.target) {
        // A "before" hook can make the target appear (open a tab, a menu…).
        // Only run it when the step would otherwise be skipped for a missing target.
        if (!findTarget(step.target) && (typeof step.when !== 'function' || safeWhen(step))) {
          try { step.before(); } catch (e) { /* ignore */ }
        }
      }
      if (stepAllowed(step)) return i;
    }
    return -1;
  }

  function safeWhen(step) {
    try { return !!step.when(); } catch (e) { return false; }
  }

  // How many steps will actually show from here (for "Step 2 of 6").
  function countVisible() {
    var steps = running.steps;
    var total = 0;
    var position = 0;
    for (var i = 0; i < steps.length; i += 1) {
      var allowed = i === running.index || stepAllowed(steps[i]) || (steps[i].before && steps[i].target && !(steps[i].when && !safeWhen(steps[i])));
      if (allowed) {
        total += 1;
        if (i <= running.index) position = total;
      }
    }
    return { total: total, position: position };
  }

  function goTo(index, forward) {
    if (!running || index < 0) return false;
    var step = running.steps[index];
    if (forward && running.index >= 0) running.history.push(running.index);
    running.index = index;
    detachTap();
    if (typeof step.before === 'function' && !step.target) { try { step.before(); } catch (e) { /* ignore */ } }
    running.el = step.target ? findTarget(step.target) : null;

    var layer = running.layer;
    var card = layer.querySelector('.pt-card');
    var counts = countVisible();
    layer.querySelector('.pt-count-words').textContent = step.final ? 'Finished' : ('Step ' + counts.position + ' of ' + counts.total);
    var dots = '';
    for (var d = 1; d <= counts.total; d += 1) dots += '<i class="' + (d === counts.position ? 'on' : (d < counts.position ? 'done' : '')) + '"></i>';
    layer.querySelector('.pt-dots').innerHTML = counts.total <= 14 ? dots : '';
    var title = words(step.title);
    var name = running.admin && running.tour.adminName ? running.tour.adminName : running.tour.name;
    if (counts.position === 1 && !step.target && name && !title) title = 'Welcome to ' + name + '!';
    layer.querySelector('.pt-title').textContent = title;
    layer.querySelector('.pt-text').innerHTML = richText(words(step.text));
    var tapNote = layer.querySelector('.pt-tapnote');
    var wantsTap = !!(step.tap && running.el);
    tapNote.hidden = !wantsTap;
    if (wantsTap) layer.querySelector('.pt-tapnote-words').textContent = step.tapText || 'Tap the glowing button to try it.';
    var nextButton = layer.querySelector('[data-pt="next"]');
    var isLast = firstAllowedAfter(index) < 0;
    // On a "tap it" step the real button is the thing to press, so Next turns
    // into a quiet "Skip" (nobody is ever stuck on a step).
    nextButton.textContent = isLast ? 'Finish' : (wantsTap ? 'Skip' : 'Next');
    nextButton.classList.toggle('pt-quiet', wantsTap && !isLast);
    nextButton.classList.toggle('pt-main', !(wantsTap && !isLast));
    layer.querySelector('[data-pt="back"]').disabled = running.history.length === 0;

    var hole = layer.querySelector('.pt-hole');
    hole.classList.toggle('pt-centre', !running.el);
    hole.classList.toggle('pt-tap', wantsTap && !reduceMotion);
    layer.querySelector('.pt-finger').hidden = !wantsTap;

    if (running.el && step.scroll !== false) scrollIntoViewIfNeeded(running.el);
    if (wantsTap) attachTap(step, running.el);

    card.classList.remove('pt-enter');
    void card.offsetWidth;
    card.classList.add('pt-enter');
    position();
    // Focus the card (so screen readers read it) but keep the keyboard on Next.
    setTimeout(function () {
      if (!running) return;
      try { (wantsTap ? card : nextButton).focus({ preventScroll: true }); } catch (e) { /* old browser */ }
    }, 30);
    if (typeof step.onShow === 'function') { try { step.onShow(running.el); } catch (e) { /* page hook only */ } }
    return true;
  }

  // A step's title or text: plain words, or a function worked out now.
  function words(value) {
    if (typeof value === 'function') {
      try { value = value(); } catch (e) { value = ''; }
    }
    return value == null ? '' : String(value);
  }

  function firstAllowedAfter(index) {
    var steps = running.steps;
    for (var i = index + 1; i < steps.length; i += 1) {
      var s = steps[i];
      if (stepAllowed(s)) return i;
      if (s.before && s.target && !(s.when && !safeWhen(s))) return i;   // may appear after its hook
    }
    return -1;
  }

  function scrollIntoViewIfNeeded(el) {
    var rect = el.getBoundingClientRect();
    var clipped = clippedRect(el);
    var vh = window.innerHeight;
    var cardRoom = isPhone() ? 230 : 40;   // on phones the card covers part of the screen
    var sideways = clipped.width < rect.width - 2 || rect.left < 0 || rect.right > window.innerWidth;
    if (rect.top < 70 || rect.bottom > vh - cardRoom || sideways) {
      // A short way glides (the eye can follow it); a long way jumps, so the
      // glow is never drawn around something still sliding into view.
      var far = Math.abs(rect.top + rect.height / 2 - vh / 2) > vh * 1.2;
      try {
        el.scrollIntoView({ block: 'center', inline: sideways ? 'center' : 'nearest', behavior: reduceMotion || far ? 'auto' : 'smooth' });
      } catch (e) {
        el.scrollIntoView();
      }
    }
    if (running) { running.scrolledAt = Date.now(); running.rescrolled = false; }
  }

  // If the element is still off the screen a moment after the step began
  // (a page that scrolls inside a box, or a smooth scroll that was cut short),
  // bring it into view at once, one time.
  function keepInView() {
    if (!running || !running.el || running.rescrolled) return;
    var step = running.steps[running.index];
    if (step.scroll === false || Date.now() - (running.scrolledAt || 0) < 900) return;
    var rect = running.el.getBoundingClientRect();
    var vh = window.innerHeight;
    running.rescrolled = true;
    if (rect.bottom < 8 || rect.top > vh - 8) {
      try { running.el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' }); } catch (e) { running.el.scrollIntoView(); }
    }
  }

  // The one tap we let through: a click (capture phase) inside the glowing
  // element. After the page has handled it, the tour moves on.
  function attachTap(step, el) {
    var handler = function (event) {
      if (!running || running.el !== el) return;
      if (!el.contains(event.target)) return;
      detachTap();
      var index = running.index;
      if (typeof step.waitFor === 'function') {
        // A sign-in (v1.1.0): the tap goes on to the page (it opens Google's
        // window or puts the cursor in the form) and the tour steps aside at
        // once, so every box of the sign-in can be used. It comes back when
        // waitFor says the user is in.
        if (safeCall(step.waitFor)) { setTimeout(function () { if (running && running.index === index) next(); }, step.tapDelay || 450); return; }
        pauseForWait(step);
        return;
      }
      setTimeout(function () {
        if (!running || running.index !== index) return;
        var nextIndex = firstAllowed(index + 1, 1);
        if (nextIndex < 0) stop(true);
        else goTo(nextIndex, true);
      }, step.tapDelay || 450);
    };
    document.addEventListener('click', handler, true);
    running.tapHandler = handler;
  }

  function safeCall(fn) {
    try { return !!fn(); } catch (e) { return false; }
  }

  /* ─────────────── waiting for a sign-in (v1.1.0) ─────────────── */

  function pauseForWait(step) {
    if (!running) return;
    detachTap();
    running.waiting = { index: running.index, since: Date.now() };
    running.layer.hidden = true;
    showWaitBar(step);
    // A Google sign-in may reload the page (redirect on some phones): note
    // where we were, for this tab only, so the tour picks up again.
    sessionStore(STORE_WAIT, JSON.stringify({ id: running.tour.id, index: running.index, admin: !!running.admin, at: Date.now(), path: window.location.pathname }));
  }

  function showWaitBar(step) {
    hideWaitBar();
    var bar = document.createElement('div');
    bar.className = 'pt-wait';
    bar.setAttribute('role', 'status');
    bar.setAttribute('data-polymath-tour-wait', '');
    bar.innerHTML = '<span class="pt-wait-words"><span class="pt-wait-dot" aria-hidden="true"></span>' +
      richText(words(step.waitText) || '**Go ahead.** The tutorial carries on by itself afterwards.') + '</span>' +
      '<span class="pt-wait-row">' +
        '<button type="button" data-pt="again">Show me again</button>' +
        '<button type="button" data-pt="stop">Stop tutorial</button>' +
      '</span>';
    bar.querySelector('[data-pt="again"]').addEventListener('click', function (event) {
      event.stopPropagation();
      if (!running || !running.waiting) return;
      var index = running.waiting.index;
      endWait();
      running.layer.hidden = false;
      goTo(index, false);
    });
    bar.querySelector('[data-pt="stop"]').addEventListener('click', function (event) {
      event.stopPropagation();
      stop(true);
    });
    document.body.appendChild(bar);
    running.waitEl = bar;
  }

  function hideWaitBar() {
    if (running && running.waitEl) { running.waitEl.remove(); running.waitEl = null; }
  }

  function endWait() {
    if (!running) return;
    running.waiting = null;
    hideWaitBar();
    sessionStore(STORE_WAIT, null);
  }

  // Called from the tour's loop while it waits: is the user in yet? (And no
  // access pop-up in front of the page: that makes the page inert.)
  function checkWait() {
    var waiting = running.waiting;
    var step = running.steps[waiting.index];
    if (!step || typeof step.waitFor !== 'function') { stop(false); return; }
    if (document.body && document.body.hasAttribute('inert')) return;
    if (!safeCall(step.waitFor)) {
      waiting.okSince = 0;
      return;
    }
    // Signed in: give the page a moment to draw its signed-in view.
    if (!waiting.okSince) waiting.okSince = Date.now();
    if (Date.now() - waiting.okSince < 700) return;
    var from = waiting.index;
    endWait();
    running.didWait = true;
    var tour = running.tour;
    if (!running.admin && stageOf(tour) === 'admin') {
      // An admin signed in: the admin tour takes over.
      running.steps = normaliseSteps(tour, true);
      running.admin = true;
      running.history = [];
      running.index = -1;
      from = -1;
    }
    store(seenKey(tour, stageOf(tour)), String(Date.now()));
    removeHint(tour);
    running.layer.hidden = false;
    var nextIndex = firstAllowed(from + 1, 1);
    if (nextIndex < 0) { stop(true); return; }
    goTo(nextIndex, from >= 0);
  }

  function detachTap() {
    if (running && running.tapHandler) {
      document.removeEventListener('click', running.tapHandler, true);
      running.tapHandler = null;
    }
  }

  function next() {
    if (!running) return;
    if (running.waiting) { endWait(); running.layer.hidden = false; }
    var nextIndex = firstAllowed(running.index + 1, 1);
    if (nextIndex < 0) { stop(true); return; }
    goTo(nextIndex, true);
  }

  function back() {
    if (!running || running.waiting) return;
    while (running.history.length) {
      var previous = running.history.pop();
      if (stepAllowed(running.steps[previous])) { goTo(previous, false); return; }
    }
  }

  function stop(finished) {
    if (!running) return;
    var tour = running.tour;
    detachTap();
    hideWaitBar();
    sessionStore(STORE_WAIT, null);
    cancelAnimationFrame(running.raf);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', schedulePosition);
    window.removeEventListener('scroll', schedulePosition, true);
    running.layer.remove();
    var focusBack = tour.buttonEl && tour.buttonEl.isConnected ? tour.buttonEl : running.lastFocus;
    running = null;
    try { if (focusBack && focusBack.focus) focusBack.focus({ preventScroll: true }); } catch (e) { /* fine */ }
    if (typeof tour.onEnd === 'function') { try { tour.onEnd(!!finished); } catch (e) { /* page hook only */ } }
  }

  function onKey(event) {
    // While the tour waits for a sign-in the keyboard belongs to the page.
    if (!running || running.waiting) return;
    if (event.key === 'Escape') { event.preventDefault(); stop(true); }
    else if (event.key === 'ArrowRight' && !isTyping(event)) { event.preventDefault(); next(); }
    else if (event.key === 'ArrowLeft' && !isTyping(event)) { event.preventDefault(); back(); }
    else if (event.key === 'Tab') keepFocusInside(event);
  }

  function isTyping(event) {
    var t = event.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  }

  function keepFocusInside(event) {
    var card = running.layer.querySelector('.pt-card');
    var focusables = Array.prototype.filter.call(card.querySelectorAll('button'), function (b) { return !b.disabled; });
    if (running.el && running.tapHandler) focusables.unshift(running.el);
    if (!focusables.length) return;
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    var active = document.activeElement;
    var inside = focusables.indexOf(active) >= 0 || card.contains(active);
    if (!inside) { event.preventDefault(); first.focus(); return; }
    if (event.shiftKey && active === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
  }

  var positionQueued = false;
  function schedulePosition() {
    if (positionQueued) return;
    positionQueued = true;
    requestAnimationFrame(function () { positionQueued = false; position(); });
  }

  // Keeps following the element while it moves (animations, late images,
  // a header that shrinks on scroll). Cheap: one getBoundingClientRect a frame.
  function loop() {
    if (!running) return;
    if (running.waiting) checkWait();
    else { keepInView(); position(); }
    if (!running) return;
    running.raf = requestAnimationFrame(function () { setTimeout(loop, 120); });
  }

  function position() {
    if (!running || running.waiting) return;
    var layer = running.layer;
    var step = running.steps[running.index];
    var hole = layer.querySelector('.pt-hole');
    var card = layer.querySelector('.pt-card');
    var finger = layer.querySelector('.pt-finger');
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var blocks = {};
    Array.prototype.forEach.call(layer.querySelectorAll('.pt-block'), function (b) { blocks[b.getAttribute('data-side')] = b; });

    var el = running.el;
    if (el && !el.isConnected) {
      // The page re-drew the element (a list refreshed): find it again.
      el = running.el = step.target ? findTarget(step.target) : null;
    }
    var phone = isPhone();
    card.classList.toggle('pt-docked', phone);

    if (!el) {
      hole.style.top = (vh / 2) + 'px';
      hole.style.left = (vw / 2) + 'px';
      setBlock(blocks.top, 0, 0, vw, vh);
      hideBlock(blocks.bottom); hideBlock(blocks.left); hideBlock(blocks.right); hideBlock(blocks.cover);
      var ch = card.offsetHeight;
      if (phone) {
        card.style.top = Math.max(12, Math.round((vh - ch) / 2)) + 'px';
        card.style.left = '12px';
      } else {
        card.style.top = Math.max(12, Math.round((vh - ch) / 2)) + 'px';
        card.style.left = Math.round((vw - card.offsetWidth) / 2) + 'px';
      }
      finger.hidden = true;
      return;
    }

    var pad = step.padding == null ? 8 : step.padding;
    var r = clippedRect(el);
    if (r.width < 2 || r.height < 2) r = el.getBoundingClientRect();
    var top = Math.max(2, r.top - pad);
    var left = Math.max(2, r.left - pad);
    var right = Math.min(vw - 2, r.right + pad);
    var bottom = Math.min(vh - 2, r.bottom + pad);
    if (bottom < top) bottom = top;   // scrolled away completely
    if (right < left) right = left;
    var radius = Math.min(16, Math.max(8, parseFloat(window.getComputedStyle(el).borderTopLeftRadius) + pad / 2 || 12));
    hole.style.top = top + 'px';
    hole.style.left = left + 'px';
    hole.style.width = (right - left) + 'px';
    hole.style.height = (bottom - top) + 'px';
    hole.style.borderRadius = radius + 'px';

    // Four blockers around the hole stop accidental taps on the dimmed page.
    setBlock(blocks.top, 0, 0, vw, top);
    setBlock(blocks.bottom, 0, bottom, vw, vh - bottom);
    setBlock(blocks.left, 0, top, left, bottom - top);
    setBlock(blocks.right, right, top, vw - right, bottom - top);
    // The hole itself is covered too unless this step wants the user to tap it.
    if (step.tap && running.tapHandler) hideBlock(blocks.cover);
    else setBlock(blocks.cover, left, top, right - left, bottom - top);

    // The card: on phones it docks to the top or bottom edge (whichever is
    // further from the glow); on computers it sits next to the glow.
    var cw = card.offsetWidth;
    var chh = card.offsetHeight;
    var gap = 16;
    var cardTop;
    var cardLeft;
    if (phone) {
      var spaceBelow = vh - bottom;
      var spaceAbove = top;
      if (spaceBelow >= chh + gap || spaceBelow >= spaceAbove) cardTop = Math.max(bottom + gap, vh - chh - 12);
      else cardTop = Math.min(top - chh - gap, 12);
      if (cardTop + chh > vh - 8) cardTop = vh - chh - 8;
      if (cardTop < 8) cardTop = 8;
      // If the card would still cover the glow, put it on the far edge.
      if (cardTop < bottom && cardTop + chh > top) cardTop = (top + bottom) / 2 > vh / 2 ? 8 : vh - chh - 8;
      cardLeft = 12;
    } else {
      if (vh - bottom >= chh + gap) cardTop = bottom + gap;
      else if (top >= chh + gap) cardTop = top - chh - gap;
      else cardTop = Math.max(12, Math.min(vh - chh - 12, (top + bottom) / 2 - chh / 2));
      cardLeft = (left + right) / 2 - cw / 2;
      var sideways = !(vh - bottom >= chh + gap) && !(top >= chh + gap);
      if (sideways) {
        if (vw - right >= cw + gap) cardLeft = right + gap;
        else if (left >= cw + gap) cardLeft = left - cw - gap;
      }
      cardLeft = Math.max(12, Math.min(vw - cw - 12, cardLeft));
    }
    // Whatever happened above, the card itself always stays on the screen.
    cardTop = Math.max(8, Math.min(vh - chh - 8, cardTop));
    card.style.top = Math.round(cardTop) + 'px';
    card.style.left = Math.round(cardLeft) + 'px';

    // The pointing finger, just below (or above) the middle of the glow.
    if (step.tap && running.tapHandler) {
      var fingerTop = bottom + 2;
      if (fingerTop + 40 > vh || (fingerTop + 40 > cardTop && fingerTop < cardTop + chh)) fingerTop = top - 42;
      finger.style.top = Math.round(fingerTop) + 'px';
      finger.style.left = Math.round(Math.min(vw - 44, Math.max(4, (left + right) / 2 - 12))) + 'px';
      finger.hidden = false;
    } else {
      finger.hidden = true;
    }
  }

  // The part of the element the user can really see: cut by every box around
  // it that hides its overflow (a toolbar that scrolls sideways on a phone).
  function clippedRect(el) {
    var r = el.getBoundingClientRect();
    var top = r.top, left = r.left, right = r.right, bottom = r.bottom;
    for (var node = el.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      var style = window.getComputedStyle(node);
      if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
        var b = node.getBoundingClientRect();
        if (style.overflowX !== 'visible') { left = Math.max(left, b.left); right = Math.min(right, b.right); }
        if (style.overflowY !== 'visible') { top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom); }
      }
      if (style.position === 'fixed') break;
    }
    return { top: top, left: left, right: Math.max(left, right), bottom: Math.max(top, bottom), width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
  }

  function setBlock(block, x, y, w, h) {
    block.style.display = 'block';
    block.style.left = Math.round(x) + 'px';
    block.style.top = Math.round(y) + 'px';
    block.style.width = Math.max(0, Math.round(w)) + 'px';
    block.style.height = Math.max(0, Math.round(h)) + 'px';
  }

  function hideBlock(block) { block.style.display = 'none'; }

  function describe(el) {
    var out = el.tagName.toLowerCase();
    if (el.id) out += '#' + el.id;
    if (el.className && typeof el.className === 'string') out += '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.');
    return out;
  }

  /* ─────────────── registering tours ─────────────── */

  function add(config) {
    if (!config || !config.id || !Array.isArray(config.steps)) return null;
    for (var i = 0; i < tours.length; i += 1) {
      if (tours[i].id === config.id) {
        // Re-registered (a page refreshed its step list): keep the button.
        config.buttonEl = tours[i].buttonEl;
        config.hintEl = tours[i].hintEl;
        tours[i] = config;
        refreshSoon();
        return config;
      }
    }
    tours.push(config);
    refreshSoon();
    resumeIfWaiting(config);
    return config;
  }

  // A tour that was waiting for a sign-in when the page reloaded (Google's
  // redirect sign-in) goes on waiting, in this tab, for up to 10 minutes.
  function resumeIfWaiting(tour) {
    var raw = sessionStore(STORE_WAIT);
    if (!raw) return;
    var record = null;
    try { record = JSON.parse(raw); } catch (e) { record = null; }
    if (!record || record.id !== tour.id) return;
    sessionStore(STORE_WAIT, null);
    if (record.path !== window.location.pathname || !(Date.now() - record.at < WAIT_KEEP_MS)) return;
    setTimeout(function () {
      if (!running && document.body) start(tour.id, { index: record.index, admin: record.admin });
    }, 300);
  }

  var refreshTimer = 0;
  function refreshSoon() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(function () {
      if (!document.body) return;
      addStyles();
      refreshButtons();
    }, 0);
  }

  function whenReady(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  whenReady(function () {
    addStyles();
    var queue = window.polymathTours;
    if (Array.isArray(queue)) queue.forEach(add);
    // From now on a push registers at once.
    window.polymathTours = { push: function () { for (var i = 0; i < arguments.length; i += 1) add(arguments[i]); return tours.length; } };
    refreshButtons();
    // Pages change after load (sign-in, tabs, headers drawn by script): keep
    // the button where it belongs and the hint next to it.
    setInterval(function () {
      if (running) return;
      refreshButtons();
      tours.forEach(positionHint);
    }, 1200);
    window.addEventListener('resize', function () { tours.forEach(positionHint); }, { passive: true });
    window.addEventListener('scroll', function () { tours.forEach(positionHint); }, { passive: true });
    // A link such as …#tutorial opens the tour straight away (handy in emails).
    function hashAsks() { return /(^|&)tutorial($|&)/.test(window.location.hash.slice(1)); }
    if (hashAsks()) setTimeout(function () { start(); }, 600);
    window.addEventListener('hashchange', function () { if (hashAsks() && !running) start(); });
  });

  window.PolymathTour = {
    version: VERSION,
    add: add,
    start: start,
    stop: function () { stop(true); },
    next: next,
    back: back,
    isRunning: function () { return !!running; },
    isWaiting: function () { return !!(running && running.waiting); },
    // For tests only (tools/tour-check.mjs): what the running tour shows now.
    _state: function () {
      if (!running) return null;
      var step = running.steps[running.index];
      return { id: running.tour.id, index: running.index, title: words(step.title), final: !!step.final, tap: !!step.tap,
        target: running.el ? describe(running.el) : '', steps: running.steps.length,
        waits: typeof step.waitFor === 'function', waiting: !!running.waiting, admin: !!running.admin };
    },
    _tours: function () { return tours.map(function (t) { return t.id; }); },
    _stage: function (id) { var t = null; tours.forEach(function (x) { if (x.id === id) t = x; }); return t ? stageOf(t) : null; },
    _isVisible: isVisible,
    _findTarget: findTarget
  };
})();

// My Polymath's header tools. Use the dashboard only, even though this
// guided tutorial is also loaded in the centre's other apps.
(function () {
  if (typeof document === 'undefined' || !document.body?.classList?.contains('pl-student-page')) return;
  const start = () => {
    if (!document.querySelector('nav[data-apps-view]') || document.getElementById('pfTheme')) return;
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'poly-hub.css?v=4';
    const script = document.createElement('script');
    script.src = 'poly-hub.js?v=4';
    document.head.append(css,script);
  };
  if (document.readyState === 'loading' || document.readyState === 'interactive') {
    document.addEventListener('DOMContentLoaded',start,{once:true});
  } else start();
})();
