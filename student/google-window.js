/*
  THE GOOGLE WINDOW, ON AN iPAD TOO  (v1.0.2, 2 Jan 2027)
  ======================================================
  PolymathGoogleWindow.signIn(auth, provider) is auth.signInWithPopup(provider) for Firebase's
  compat SDK, with one difference: on Apple's browsers the window is opened here, inside the tap.

  Zhi Kai (2 Jan 2027, Papers on his iPad): "it keeps needing me to sign in but nothing happens".
  Safari opens a window only while the tap itself is being handled. Firebase first waits for a
  hidden frame of its own, and only then asks for Google's window; when that wait outlasts the
  tap, Safari refuses it. The old way round a refused window, signInWithRedirect, leaves the page
  for Google and comes back, and cannot finish on Safari (nor on other browsers that keep each
  site's storage apart): the sign-in site is firebaseapp.com and the page is not, so the page came
  back signed out and said nothing. Never use signInWithRedirect on these pages.

  words(error) is what to tell a parent, or '' when a newer press took this one's place.
  The same logic is `signInWindow` in polymathlc/tutor index.html: keep the two in step.
  Call signIn straight from the click, with nothing awaited before it.
  Tests: tools/google-window-tests.mjs.
*/
(function (root) {
  'use strict';
  var VERSION = '1.0.2';
  var ownOpen = null;      // the browser's own window.open while ours stands in for it

  /** Safari, and every browser on an iPhone or iPad (they are all Safari inside). */
  function needsTap(ua) {
    ua = ua || '';
    return /AppleWebKit\//.test(ua) && !/Chrome\/|Chromium\/|Android/.test(ua);
  }

  /**
   * Opened from an iPhone's Home Screen, Firebase presses a link of its own instead of asking for a
   * window, and the Google page it opens can never report back. Until it has asked for ours, it is not
   * told about the Home Screen.
   */
  function homeScreen(told) {
    var nav = root.navigator;
    try {
      if (told) delete nav.standalone;
      else if ('standalone' in nav) Object.defineProperty(nav, 'standalone', { configurable: true, get: function () { return false; } });
    } catch (e) { /* then it is Firebase's own way, as before */ }
  }

  function openInTap() {
    var real = ownOpen || root.open, used = false, w = null;
    // A name of its own each time: Firebase closes the last try's window when a new one starts.
    try { w = real.call(root, '', 'polymathGoogle' + Date.now(), 'width=500,height=600'); } catch (e) { w = null; }
    if (!w) return null;
    try {
      w.document.title = 'Google sign-in';
      w.document.body.innerHTML = '<p style="font:20px/1.5 -apple-system,sans-serif;text-align:center;margin:30vh 24px 0;color:#444">Opening Google…</p>';
    } catch (e) { /* only the waiting words */ }
    function hand(url) {
      if (!/\/auth\/handler\?/.test(String(url))) return real.apply(root, arguments);
      used = true;
      homeScreen(true);
      w.location.replace(url);
      return w;
    }
    ownOpen = real;
    root.open = hand;
    homeScreen(false);
    return function done() {
      if (root.open === hand) { root.open = real; ownOpen = null; homeScreen(true); }
      if (!used) { try { w.close(); } catch (e) { /* gone already */ } }
    };
  }

  function signIn(auth, provider) {
    var done = null;
    if (needsTap(root.navigator && root.navigator.userAgent)) {
      done = openInTap();
      if (!done) return Promise.reject(Object.assign(new Error('The browser stopped the Google window.'), { code: 'auth/popup-blocked' }));
    }
    return auth.signInWithPopup(provider).then(function (result) {
      if (done) done();
      return result;
    }, function (error) {
      if (done) done();
      throw error;
    });
  }

  function words(error) {
    switch (String((error && error.code) || '')) {
      case 'auth/cancelled-popup-request': return '';
      case 'auth/popup-closed-by-user':
      case 'auth/user-cancelled': return 'The Google window was closed before the sign-in finished. Press the Google button to try again.';
      case 'auth/popup-blocked':
      case 'auth/operation-not-supported-in-this-environment':
        return 'This browser stopped the Google window from opening. Press the Google button once more. If it still does not open, allow pop-ups for this site, or sign in with email.';
      case 'auth/web-storage-unsupported': return 'This browser is blocking the cookies Google needs. Allow cookies for this site, or open it in Safari or Chrome.';
      case 'auth/network-request-failed': return 'No connection to Google. Check the wifi and try again.';
      case 'auth/user-disabled': return 'This account has been switched off. Please ask Mr Chung.';
      case 'auth/too-many-requests': return 'Too many tries. Wait a few minutes and try again.';
      default: return 'Google could not sign you in just now. Try again in a moment.';
    }
  }

  var api = { version: VERSION, signIn: signIn, words: words, needsTap: needsTap };
  root.PolymathGoogleWindow = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
