/*
  POLYMATH PASSWORD RESET — the browser side  (v1.0.0, 14 Dec 2026)
  ===================================================================
  Zhi Kai (14 Dec 2026): parents who did not sign up themselves (an account the
  centre made, or a Google account) must be able to reset their password on their
  own: a "Forgot password?" button, and admin@polymathlc.com.sg emails them a link
  so they can set their own password.

  The server is the polymath-password-reset Cloud Function (polymathlc/cer
  password-reset-function/). This file only talks to it:

      PolymathPasswordReset.request('jon' | 'mum@gmail.com')   → Promise<{ accepted, kind }>
      PolymathPasswordReset.check(token)                       → Promise<{ ok, label, username, google, created, minutesLeft } | { ok:false, error }>
      PolymathPasswordReset.set(token, password)               → Promise<{ ok, signInEmail, label, username } | { ok:false, error }>
      PolymathPasswordReset.message(errorOrCode)               → words for a person
      PolymathPasswordReset.sentText(kind)                     → the "check your inbox" words
      PolymathPasswordReset.verifyConfirm(token)               → Promise<{ ok, email } | { ok:false, error }>   (v1.1.0)

  A failed call rejects with an Error whose .code is the server's code
  ('invalid-id', 'too-many-requests', 'password-too-short', …) or 'network'.

  Used by student-account.js (the "Sign in once" card on /student), by the
  set-a-new-password page reset-password.html, and mirrored in email-sign-in.js.
*/
(function (root) {
  'use strict';

  var ENDPOINT = 'https://us-central1-mathgen--app.cloudfunctions.net/polymathPasswordReset';
  var WHATSAPP_NUMBER = '+65 9645 0588';
  var MIN_PASSWORD = 8;

  var MESSAGES = {
    'invalid-id': 'Please type a username, or a full email address like name@gmail.com.',
    'too-many-requests': 'Too many tries. Please wait an hour and try again, or WhatsApp us on ' + WHATSAPP_NUMBER + '.',
    'password-too-short': 'Please use at least ' + MIN_PASSWORD + ' characters.',
    'password-too-long': 'Please use at most 128 characters.',
    'invalid-password': 'Please choose a password with letters or numbers (no tabs or line breaks).',
    'invalid-token': 'This link is not complete. Please open the newest email from us again, or ask for a new link below.',
    'link-invalid': 'This link is not right. Please ask for a new link below.',
    'link-used': 'This link has already been used. If you still need a new password, ask for a new link below.',
    'link-expired': 'This link has expired (links last 60 minutes). Ask for a new link below.',
    'account-unavailable': 'This account is paused. Please WhatsApp us on ' + WHATSAPP_NUMBER + '.',
    'temporarily-unavailable': 'Our reset service is busy. Please try again in a minute, or WhatsApp us on ' + WHATSAPP_NUMBER + '.',
    'network': 'We could not reach our reset service. Please check the internet and try again, or WhatsApp us on ' + WHATSAPP_NUMBER + '.'
  };

  function message(errorOrCode) {
    var code = typeof errorOrCode === 'string' ? errorOrCode : (errorOrCode && errorOrCode.code);
    return MESSAGES[code] || 'That did not work. Please try again, or WhatsApp us on ' + WHATSAPP_NUMBER + '.';
  }

  function sentText(kind) {
    return kind === 'username'
      ? 'If that username is ours, we have emailed a reset link to the parent\'s email on our records, from admin@polymathlc.com.sg. It works for 60 minutes. No email in 5 minutes? Check spam, or WhatsApp us on ' + WHATSAPP_NUMBER + '.'
      : 'If that email has a Polymath account, we have sent it a reset link from admin@polymathlc.com.sg. It works for 60 minutes. No email in 5 minutes? Check spam, or WhatsApp us on ' + WHATSAPP_NUMBER + '.';
  }

  function fail(code) { var e = new Error(code); e.code = code; return e; }

  function post(body, fetchImpl) {
    var f = fetchImpl || (root.fetch && root.fetch.bind(root));
    if (!f) return Promise.reject(fail('network'));
    return Promise.resolve().then(function () {
      return f(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', credentials: 'omit' });
    }).catch(function () { throw fail('network'); }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        // 410 = a link that is used / expired / unknown: an answer, not a failure.
        if (response.ok || response.status === 410) return data;
        throw fail((data && data.error) || (response.status === 429 ? 'too-many-requests' : 'temporarily-unavailable'));
      });
    });
  }

  function cleanId(raw) { return String(raw == null ? '' : raw).trim(); }

  var api = {
    VERSION: '1.1.0',
    ENDPOINT: ENDPOINT,
    MIN_PASSWORD: MIN_PASSWORD,
    message: message,
    sentText: sentText,
    request: function (id, fetchImpl) {
      var value = cleanId(id);
      if (!value) return Promise.reject(fail('invalid-id'));
      return post({ action: 'request', id: value }, fetchImpl);
    },
    check: function (token, fetchImpl) { return post({ action: 'check', token: String(token || '') }, fetchImpl); },
    set: function (token, password, fetchImpl) {
      if (String(password || '').length < MIN_PASSWORD) return Promise.reject(fail('password-too-short'));
      return post({ action: 'set', token: String(token || ''), password: String(password) }, fetchImpl);
    },
    /** v1.1.0: the "Confirm your email" link's page (confirm-email.html). */
    verifyConfirm: function (token, fetchImpl) { return post({ action: 'verify-confirm', token: String(token || '') }, fetchImpl); },
    /** The token from a link's #t=… (or ?t=…), or ''. */
    tokenFrom: function (href) {
      var m = String(href || '').match(/[#?&]t=([A-Za-z0-9_-]{40,64})/);
      return m ? m[1] : '';
    }
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  root.PolymathPasswordReset = api;
})(typeof window !== 'undefined' ? window : globalThis);
