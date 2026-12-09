/* 🩺 Polymath diagnostic test — polymathlc.com.sg/test (see index.html for the story).
 *
 * Three pages in one:
 *   /test/              the student types the test code the teacher gave them, sits the test one
 *                       question at a time (tap an option, or type and show the working with a
 *                       pen: Study Buddy's ✏️ ink, practice-draw.js), and sees the report at the end
 *   /test/?r=CODE.KEY   the parent's copy of the report (the link in the email)
 *   /test/#admin        the teacher: set up a test, watch it, read and adjust the marks, email
 *                       the report, fill the /diagnostic booking's 📝 Results
 *
 * Everything goes through two functions: diagnosticTest (the student, no account: the test code
 * opens that one test) and diagnosticTestAdmin (Google sign-in; the function decides who is an
 * admin). The answers never reach this page until the test is marked.
 */
(function () {
  'use strict';

  const TEST_PAGE_VERSION = 'v1.0.0';
  const FUNCTIONS = 'https://us-central1-mathgen--app.cloudfunctions.net/';
  const ENDPOINT = FUNCTIONS + 'diagnosticTest';
  const ADMIN_ENDPOINT = FUNCTIONS + 'diagnosticTestAdmin';
  const SAVE_DELAY_MS = 1200;
  const INK_MAX_CHARS = 230000;
  const STROKE_MAX_CHARS = 88000;
  const LAST_CODE_KEY = 'polymath-test-code';
  const WHATSAPP = 'https://wa.me/6596450588';
  const firebaseConfig = {
    apiKey: 'AIzaSyAUSI3Uh28IeqASEp0JhH4QPaVt-O3meBo', authDomain: 'mathgen--app.firebaseapp.com', projectId: 'mathgen--app',
    storageBucket: 'mathgen--app.firebasestorage.app', messagingSenderId: '165654161198', appId: '1:165654161198:web:16c8bd60eb3a2aa7edbcbf'
  };

  const app = document.getElementById('app');
  const $ = id => document.getElementById(id);
  const state = {
    code: '', test: null, questions: [], answers: {}, current: 1,
    dirty: new Set(), saveTimer: null, saving: null, ink: null,
    deadlineAt: 0, clockTimer: null, submitting: false, report: null,
    admin: null, adminTab: 'new', adminTest: null, poolTimer: null
  };

  // ─── Small helpers ───
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function toast(message, bad) {
    document.querySelectorAll('.toast').forEach(t => t.remove());
    const t = document.createElement('div');
    t.className = 'toast' + (bad ? ' bad' : '');
    t.textContent = message;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), bad ? 5200 : 3200);
  }
  function setSubject(subject) {
    document.body.classList.toggle('subject-math', subject === 'math');
    document.body.classList.toggle('subject-science', subject === 'science');
  }
  function fmtDate(ms) {
    if (!ms) return '';
    return new Intl.DateTimeFormat('en-SG', { timeZone: 'Asia/Singapore', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(ms));
  }
  function fmtMoment(ms) {
    if (!ms) return '';
    return new Intl.DateTimeFormat('en-SG', { timeZone: 'Asia/Singapore', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
  }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  const OPTION_LABELS = ['1', '2', '3', '4', '5', '6'];
  const BAND_INFO = { strong: { label: 'Strong', icon: '✓' }, developing: { label: 'Developing', icon: '◐' }, needs: { label: 'Needs work', icon: '!' } };
  function bandChip(band) {
    const b = BAND_INFO[band];
    return b ? '<span class="band ' + band + '">' + b.icon + ' ' + b.label + '</span>' : '<span class="band none">Not marked</span>';
  }
  function fmtMark(n) {
    const v = Math.round((Number(n) || 0) * 10) / 10;
    return Number.isInteger(v) ? String(v) : (v % 1 === 0.5 ? (Math.floor(v) || '') + '½' : String(v));
  }

  const ERRORS = {
    'test-not-found': 'We could not find that test code. Check the code with your teacher and try again.',
    'too-many-attempts': 'Too many tries from this device. Please wait a while and try again.',
    'not-started': 'This test has not started yet.',
    'test-finished': 'This test has already been handed in.',
    'time-up': 'Time is up for this test.',
    'report-not-found': 'This report link is not working. Ask Polymath for a new link.',
    'marking-failed': 'The marking stopped part-way. Your answers are safe; your teacher will finish the marking.',
    'not-enough-questions': 'The question bank does not have enough questions for that level yet.',
    'sign-in-required': 'Please sign in with your Google account.',
    'admin-only': 'This Google account is not a Polymath admin.',
    'invalid-email': 'That email address does not look right.',
    'email-just-sent': 'The report was just emailed. Please wait a minute before sending again.',
    'already-started': 'The student has started, so questions can no longer be swapped.',
    'no-other-question': 'There is no other question on this topic to swap in.',
    'not-marked': 'This test has not been marked yet.',
    'booking-not-found': 'That /diagnostic booking was not found.',
    'too-many-tests': 'That is the most tests for one day. Please try again tomorrow.',
    'too-large': 'That answer is too big to save. Try rubbing out some of the drawing.',
    'origin-not-allowed': 'This page must be opened at polymathlc.com.sg/test.',
    'temporarily-unavailable': 'The test service is busy. Please try again in a moment.'
  };
  function errorText(error) {
    const code = error && error.code;
    return ERRORS[code] || (error && error.offline ? 'No connection. Check the Wi-Fi and try again.' : 'Something went wrong (' + (code || 'error') + '). Please try again.');
  }

  async function call(url, body, { token = '', timeoutMs = 60000 } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = 'Bearer ' + token;
      response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal });
    } catch (e) {
      throw Object.assign(new Error('offline'), { offline: true, code: e && e.name === 'AbortError' ? 'timeout' : 'offline' });
    } finally { clearTimeout(timer); }
    let data = null;
    try { data = await response.json(); } catch (e) { data = null; }
    if (!response.ok || !data || data.ok === false) {
      throw Object.assign(new Error((data && data.error) || 'http-' + response.status), { code: (data && data.error) || 'http-' + response.status, status: response.status, problems: data && data.problems });
    }
    return data;
  }
  const api = (action, body = {}, opts) => call(ENDPOINT, Object.assign({ action }, body), opts);

  // ═══════════════════════════════════════════════════════════
  // Question rendering (shared by the test, the review and the report)
  // ═══════════════════════════════════════════════════════════
  // blocks → HTML. Images carry data-ink="imgN" so the pen can be laid over them.
  // Answer blocks become answer boxes (or a placeholder when not interactive).
  function blocksHtml(view, { interactive = false, answer = null, boxesUsed = { i: 0 } } = {}) {
    let imgIndex = 0;
    const parts = [];
    for (const b of view.blocks || []) {
      if (b.t === 'text') {
        parts.push('<p class="q-text">' + (b.part ? '<span class="q-part">' + esc(b.part) + '</span>' : '') + esc(b.text) + '</p>');
      } else if (b.t === 'image') {
        const key = imgIndex < 4 ? 'img' + imgIndex : '';
        imgIndex++;
        parts.push('<div class="q-figure"><img class="q-img" src="' + esc(b.url) + '" alt="Picture for this question"' + (key ? ' data-ink="' + key + '"' : '') + ' loading="eager"></div>');
      } else if (b.t === 'table') {
        parts.push('<table class="q-table">' + b.rows.map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</table>');
      } else if (b.t === 'answer') {
        const i = boxesUsed.i++;
        const box = (view.boxes || [])[i];
        if (!box) continue;
        parts.push(interactive ? answerBoxHtml(box, i, answer) : '');
      }
    }
    return parts.join('');
  }
  function answerBoxHtml(box, i, answer) {
    const value = answer && answer.texts ? answer.texts[i] || '' : '';
    const label = (box.part ? 'Your answer for ' + box.part : 'Your answer') + (box.marks ? ' <small>[' + plural(box.marks, 'mark') + ']</small>' : '');
    return '<label class="answer-box"><span>' + label + '</span><textarea data-box="' + i + '" rows="3" placeholder="Type your answer here…">' + esc(value) + '</textarea></label>';
  }

  // ─── The working paper: a faint grid the pen writes on ───
  let paperUrl = '';
  function paper() {
    if (paperUrl) return paperUrl;
    const c = document.createElement('canvas');
    c.width = 1000; c.height = 640;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#eef1f4'; ctx.lineWidth = 1;
    for (let x = 25; x < c.width; x += 25) { ctx.beginPath(); ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, c.height); ctx.stroke(); }
    for (let y = 25; y < c.height; y += 25) { ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(c.width, y + .5); ctx.stroke(); }
    ctx.fillStyle = '#c9cfd6'; ctx.font = '22px Century Gothic, Arial, sans-serif';
    ctx.fillText('Working', 16, 34);
    paperUrl = c.toDataURL('image/png');
    return paperUrl;
  }

  // The picture WITH the ink, as base64 JPEG for the marker (Study Buddy's composite,
  // with a smaller size so a whole test stays light). A picture from a server that
  // sends no CORS header taints the canvas: then the ink alone goes, on white.
  function inkPicture(img, strokes) {
    if (!img || !strokes || !strokes.length || !window.PracDraw) return '';
    const nw = img.naturalWidth || img.width, nh = img.naturalHeight || img.height;
    if (!nw || !nh) return '';
    for (const side of [1000, 800, 600, 450]) {
      const f = Math.min(1, side / Math.max(nw, nh));
      const W = Math.max(1, Math.round(nw * f)), H = Math.max(1, Math.round(nh * f));
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      let ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      try { ctx.drawImage(img, 0, 0, W, H); } catch (e) { /* ink alone */ }
      window.PracDraw.paint(ctx, strokes, W, H);
      let data = '';
      try { data = c.toDataURL('image/jpeg', 0.72); }
      catch (e) {
        c.width = W; ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
        window.PracDraw.paint(ctx, strokes, W, H);
        try { data = c.toDataURL('image/jpeg', 0.72); } catch (e2) { data = ''; }
      }
      const b64 = data.split(',')[1] || '';
      if (b64 && b64.length <= INK_MAX_CHARS) return b64;
    }
    return '';
  }
  function compactStrokes(list) {
    const out = (list || []).map(s => ({ t: s.t, c: s.c, w: Math.round(s.w * 10000) / 10000,
      p: s.p.map(p => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000, Math.round((p[2] || .5) * 10) / 10]) }));
    let json = JSON.stringify(out);
    // Too long: thin the points (every other one) until it fits.
    while (json.length > STROKE_MAX_CHARS && out.some(s => s.p.length > 4)) {
      out.forEach(s => { if (s.p.length > 4) s.p = s.p.filter((p, i) => i % 2 === 0 || i === s.p.length - 1); });
      json = JSON.stringify(out);
    }
    return json.length <= STROKE_MAX_CHARS ? json : '';
  }

  // ═══════════════════════════════════════════════════════════
  // Student: the start
  // ═══════════════════════════════════════════════════════════
  function home(message) {
    stopClock();
    setSubject('');
    $('header-sub').textContent = 'Polymath Learning Centre';
    $('print-btn').classList.add('hidden');
    let last = '';
    try { last = localStorage.getItem(LAST_CODE_KEY) || ''; } catch (e) { last = ''; }
    app.className = '';
    app.innerHTML = '<div class="fade-in">'
      + '<div class="card center" style="margin-top:var(--space-xl)">'
      + '<div class="hero-mark" style="background:var(--accent)">🩺</div>'
      + '<h1>Diagnostic test</h1>'
      + '<p class="lead">Type the test code your teacher gave you.</p>'
      + '<form id="code-form" style="max-width:340px;margin:var(--space-lg) auto 0">'
      + '<label class="field"><span class="hidden">Test code</span><input id="code-in" class="code-input" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="9" placeholder="ABC-DEF" value="' + esc(last) + '" aria-label="Test code"></label>'
      + '<button class="btn primary big" style="width:100%" type="submit" id="code-go">Open my test</button>'
      + (message ? '<p class="small" style="color:var(--bad);margin-top:var(--space-sm)">' + esc(message) + '</p>' : '')
      + '</form></div>'
      + '<p class="center small muted">Teachers: <a href="#admin">sign in here</a> to set up a test.</p>'
      + '</div>';
    const input = $('code-in');
    input.addEventListener('input', () => {
      const raw = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      input.value = raw.length > 3 ? raw.slice(0, 3) + '-' + raw.slice(3) : raw;
    });
    $('code-form').addEventListener('submit', e => { e.preventDefault(); openCode(input.value); });
    if (!last) input.focus();
  }

  async function openCode(raw) {
    const code = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 6) { toast('A test code has 6 letters and numbers, like ABC-DEF.', true); return; }
    const go = $('code-go');
    if (go) { go.disabled = true; go.innerHTML = '<span class="spinner"></span> Opening…'; }
    try {
      const data = await api('open', { code });
      state.code = code;
      try { localStorage.setItem(LAST_CODE_KEY, code.slice(0, 3) + '-' + code.slice(3)); } catch (e) { /* private mode */ }
      if (history.replaceState) history.replaceState(null, '', '?c=' + code.slice(0, 3) + '-' + code.slice(3));
      takeTest(data);
    } catch (error) {
      home(errorText(error));
    }
  }

  function takeTest(data) {
    state.test = data.test;
    setSubject(data.test.subject);
    $('header-sub').textContent = data.test.student.name + ' · ' + data.test.levelName + ' ' + data.test.subjectName;
    if (data.test.status === 'ready') return lobby();
    if (data.test.status === 'started') { loadQuestions(data); return runTest(firstUnanswered()); }
    if (data.test.status === 'marking' || data.marking) return markingScreen(true);
    if (data.report) return showReport(data.report);
    return finishedCard();
  }
  function loadQuestions(data) {
    state.questions = data.questions || [];
    state.answers = {};
    for (const q of state.questions) {
      const saved = (data.answers || {})[q.n] || {};
      const strokes = {};
      for (const [k, json] of Object.entries(saved.strokes || {})) {
        try { const list = JSON.parse(json); if (Array.isArray(list)) strokes[k] = list; } catch (e) { /* drop */ }
      }
      state.answers[q.n] = { choice: saved.choice || null, texts: (saved.texts || []).slice(), strokes };
    }
    state.deadlineAt = typeof data.timeLeftMs === 'number' ? Date.now() + data.timeLeftMs : 0;
  }

  function lobby() {
    const t = state.test;
    app.className = '';
    app.innerHTML = '<div class="fade-in">'
      + '<div class="card center"><div class="hero-mark">' + (t.subject === 'math' ? '➗' : '🔬') + '</div>'
      + '<h1>Hi ' + esc(t.student.name.split(' ')[0]) + '!</h1>'
      + '<p class="lead">This is your ' + esc(t.levelName + ' ' + t.subjectName) + ' diagnostic test. It shows your teacher what you already know well and what to work on next. Just do your best.</p>'
      + '<div class="facts"><div class="fact"><b>' + t.count + '</b><span>questions</span></div>'
      + '<div class="fact"><b>' + (t.minutes ? t.minutes : '∞') + '</b><span>' + (t.minutes ? 'minutes' : 'no time limit') + '</span></div>'
      + '<div class="fact"><b>' + esc(t.subjectName) + '</b><span>' + esc(t.levelName) + '</span></div></div></div>'
      + '<div class="card"><h2>How it works</h2><ul class="how">'
      + '<li><i>👆</i><div><b>Options:</b> tap the answer you choose.</div></li>'
      + '<li><i>⌨️</i><div><b>Written answers:</b> type your answer in the box.</div></li>'
      + '<li><i>✏️</i><div><b>Show your working</b> on the working paper with your finger, a stylus or the mouse. You can also draw on the pictures. Your teacher\'s marker reads your working, so you can get marks for good steps.</div></li>'
      + '<li><i>💾</i><div>Everything is saved as you go. Use the numbers at the top to jump between questions.</div></li>'
      + '<li><i>🏁</i><div>When you are done, press <b>Finish</b>. Your test is marked straight away.</div></li>'
      + '</ul><div class="center" style="margin-top:var(--space-lg)"><button class="btn subject big" id="start-btn">Start the test</button></div></div>'
      + '</div>';
    $('start-btn').addEventListener('click', async () => {
      const b = $('start-btn');
      b.disabled = true; b.innerHTML = '<span class="spinner"></span> Starting…';
      try {
        const data = await api('start', { code: state.code });
        state.test = data.test;
        loadQuestions(data);
        runTest(1);
      } catch (error) { toast(errorText(error), true); b.disabled = false; b.textContent = 'Start the test'; }
    });
  }
  function finishedCard() {
    app.innerHTML = '<div class="card center fade-in" style="margin-top:var(--space-xl)">'
      + '<svg class="check-svg" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" fill="#dcfce7"/><path d="M15 27l7 7 15-16" fill="none" stroke="#15803d" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      + '<h1>All done!</h1><p class="lead">Your test has been handed in and marked. Your teacher will go through the report with you.</p></div>';
  }

  // ═══════════════════════════════════════════════════════════
  // Student: the test
  // ═══════════════════════════════════════════════════════════
  function firstUnanswered() {
    const q = state.questions.find(x => !answered(x.n));
    return q ? q.n : 1;
  }
  function answered(n) {
    const a = state.answers[n];
    if (!a) return false;
    return !!(a.choice || (a.texts || []).some(t => t && t.trim()) || Object.values(a.strokes || {}).some(l => l && l.length));
  }
  function runTest(n) {
    app.className = '';
    app.innerHTML = '<div class="progress-wrap no-print"><div class="dots" id="dots"></div><div class="bar"><i id="bar-fill" style="width:0"></i></div></div>'
      + '<div id="q-area"></div>';
    startClock();
    window.addEventListener('beforeunload', flushOnLeave);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(state.current); });
    showQuestion(n);
  }
  function drawDots() {
    const dots = $('dots');
    if (!dots) return;
    dots.innerHTML = state.questions.map(q => '<button type="button" class="dot' + (answered(q.n) ? ' done' : '') + (q.n === state.current ? ' now' : '')
      + '" data-go="' + q.n + '" aria-label="Question ' + q.n + (answered(q.n) ? ', answered' : '') + '">' + q.n + '</button>').join('')
      + '<button type="button" class="dot" data-go="review" aria-label="Review and finish" title="Review and finish" style="width:auto;padding:0 10px">🏁</button>';
    dots.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
      const go = b.getAttribute('data-go');
      if (go === 'review') review(); else showQuestion(Number(go));
    }));
    const done = state.questions.filter(q => answered(q.n)).length;
    $('bar-fill').style.width = Math.round(done / Math.max(1, state.questions.length) * 100) + '%';
  }

  function showQuestion(n) {
    if (state.current && state.current !== n) saveNow(state.current);
    state.current = n;
    const q = state.questions[n - 1];
    if (!q) return;
    const a = state.answers[n] || (state.answers[n] = { choice: null, texts: [], strokes: {} });
    const area = $('q-area');
    const used = { i: 0 };
    let body = blocksHtml(q.view, { interactive: true, answer: a, boxesUsed: used });
    if (q.kind === 'open') {
      // Boxes with no place in the question go after it (every maths written answer).
      for (let i = used.i; i < (q.view.boxes || []).length; i++) body += answerBoxHtml(q.view.boxes[i], i, a);
    }
    const options = q.kind === 'mcq' ? '<div class="options" role="radiogroup" aria-label="Options">' + q.view.options.map((o, i) =>
      '<button type="button" class="option' + (a.choice === i + 1 ? ' on' : '') + '" data-choice="' + (i + 1) + '" role="radio" aria-checked="' + (a.choice === i + 1) + '">'
      + '<b>' + OPTION_LABELS[i] + '</b><span>' + esc(o.text) + (o.image ? '<br><img src="' + esc(o.image) + '" alt="Option ' + (i + 1) + '">' : '') + '</span></button>').join('') + '</div>' : '';
    const working = '<div class="working"><h3>✏️ Working <span class="small muted" style="font-weight:400">' + (q.kind === 'open' ? 'Show your steps here. Good working earns marks.' : 'Space for rough work.') + '</span></h3>'
      + '<div id="pd-bar"></div><img id="pad" alt="Working paper" src="' + paper() + '" style="width:100%;display:block"></div>';
    area.innerHTML = '<article class="card fade-in" aria-labelledby="q-title">'
      + '<div class="q-head"><span class="q-num">' + n + '</span><div class="grow"><b id="q-title">Question ' + n + ' of ' + state.questions.length + '</b>'
      + '<div class="small muted">' + (q.kind === 'mcq' ? 'Choose one option' : 'Write your answer') + '</div></div>'
      + '<span class="chip">' + plural(q.marks, 'mark') + '</span></div>'
      + '<div class="q-body">' + body + options + '</div>'
      + working
      + '<div class="q-nav no-print"><button class="btn ghost" id="prev"' + (n === 1 ? ' disabled' : '') + '>← Back</button>'
      + '<span class="saved" id="saved"></span>'
      + (n < state.questions.length ? '<button class="btn subject" id="next">Next →</button>' : '<button class="btn primary" id="next">Review &amp; finish 🏁</button>')
      + '</div></article>';
    // Options
    area.querySelectorAll('[data-choice]').forEach(b => b.addEventListener('click', () => {
      a.choice = Number(b.getAttribute('data-choice'));
      area.querySelectorAll('[data-choice]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); });
      changed(n);
    }));
    // Typed answers
    area.querySelectorAll('textarea[data-box]').forEach(t => t.addEventListener('input', () => {
      a.texts[Number(t.getAttribute('data-box'))] = t.value.slice(0, 1500);
      changed(n);
    }));
    // The pen: one Study Buddy ink session per question, so 🗑 rubs out only this one.
    if (window.PracDraw) {
      const S = window.PracDraw.session({ tool: 'pen', onChange: () => { a.strokes = copyInks(S.inks); changed(n); } });
      S.inks = copyInks(a.strokes);
      state.ink = S;
      $('pd-bar').appendChild(S.toolbar(document));
      S.attach($('pad'), 'pad', { full: true });
      area.querySelectorAll('img[data-ink]').forEach(img => S.attach(img, img.getAttribute('data-ink')));
      S.redraw();
    }
    $('prev').addEventListener('click', () => showQuestion(n - 1));
    $('next').addEventListener('click', () => (n < state.questions.length ? showQuestion(n + 1) : review()));
    drawDots();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function copyInks(inks) {
    const out = {};
    for (const [k, list] of Object.entries(inks || {})) if (Array.isArray(list) && list.length) out[k] = list.map(s => ({ t: s.t, c: s.c, w: s.w, p: s.p.slice() }));
    return out;
  }
  function changed(n) {
    state.dirty.add(n);
    const s = $('saved');
    if (s) { s.className = 'saved'; s.textContent = 'Saving…'; }
    drawDots();
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => saveNow(n), SAVE_DELAY_MS);
  }
  // The picture for each inked key: the working paper, or the question's own picture.
  function inkFor(n, key) {
    if (n !== state.current) return '';
    const img = key === 'pad' ? $('pad') : document.querySelector('#q-area img[data-ink="' + key + '"]');
    return inkPicture(img, (state.answers[n].strokes || {})[key]);
  }
  async function saveNow(n) {
    if (!state.dirty.has(n)) return;
    clearTimeout(state.saveTimer);
    state.dirty.delete(n);
    const a = state.answers[n];
    const answer = { choice: a.choice || null, texts: (a.texts || []).map(t => t || ''), strokes: {}, inks: {} };
    for (const [key, list] of Object.entries(a.strokes || {})) {
      if (!list || !list.length) continue;
      const json = compactStrokes(list);
      if (json) answer.strokes[key] = json;
      const picture = inkFor(n, key);
      if (picture) answer.inks[key] = picture;
      else if (a.inksCache && a.inksCache[key]) answer.inks[key] = a.inksCache[key];
    }
    a.inksCache = answer.inks;
    const saving = (state.saving || Promise.resolve()).then(async () => {
      try {
        const r = await api('save', { code: state.code, n, answer });
        if (typeof r.timeLeftMs === 'number') state.deadlineAt = Date.now() + r.timeLeftMs;
        const s = $('saved');
        if (s && state.current === n) { s.className = 'saved ok'; s.textContent = '✓ Saved'; }
      } catch (error) {
        if (error.code === 'test-finished' || error.code === 'time-up') return;
        state.dirty.add(n);
        const s = $('saved');
        if (s) { s.className = 'saved bad'; s.textContent = error.offline ? 'Not saved yet: no connection. Keep going; it will try again.' : errorText(error); }
        clearTimeout(state.saveTimer);
        state.saveTimer = setTimeout(() => saveNow(n), 5000);
      }
    });
    state.saving = saving;
    return saving;
  }
  function flushOnLeave(e) {
    if (state.dirty.size && !state.submitting) { saveNow(state.current); e.preventDefault(); e.returnValue = ''; }
  }
  async function flushAll() {
    for (const n of [...state.dirty]) await saveNow(n);
    await state.saving;
  }

  // ─── The clock ───
  function startClock() {
    stopClock();
    const timer = $('timer');
    if (!state.deadlineAt) { timer.classList.add('hidden'); return; }
    timer.classList.remove('hidden');
    const tick = () => {
      const left = Math.max(0, state.deadlineAt - Date.now());
      const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
      timer.textContent = '⏱ ' + m + ':' + String(s).padStart(2, '0');
      timer.classList.toggle('low', left < 5 * 60000);
      if (left <= 0 && !state.submitting) { stopClock(); toast('Time is up! Handing in your test…'); submit(true); }
    };
    tick();
    state.clockTimer = setInterval(tick, 1000);
  }
  function stopClock() {
    clearInterval(state.clockTimer);
    state.clockTimer = null;
    const t = $('timer');
    if (t) t.classList.add('hidden');
  }

  // ─── Review and finish ───
  function review() {
    saveNow(state.current);
    state.current = 0;
    drawDots();
    const blanks = state.questions.filter(q => !answered(q.n));
    $('q-area').innerHTML = '<div class="card fade-in"><h2>Ready to hand in?</h2>'
      + '<p>' + (blanks.length ? 'You have <b>' + plural(blanks.length, 'question') + '</b> without an answer (in pink). Tap one to go back, or finish now.' : 'You have answered every question. Well done!') + '</p>'
      + '<div class="review-grid">' + state.questions.map(q => '<button type="button" class="review-item' + (answered(q.n) ? '' : ' blank') + '" data-go="' + q.n + '"><b>Question ' + q.n + '</b>'
        + '<span class="small muted">' + (answered(q.n) ? (q.kind === 'mcq' ? 'Option ' + state.answers[q.n].choice : 'Answered') : 'No answer yet') + '</span></button>').join('') + '</div>'
      + '<div class="q-nav"><button class="btn ghost" id="back-last">← Back to the questions</button><button class="btn primary big" id="finish">Finish &amp; hand in 🏁</button></div></div>';
    $('q-area').querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => showQuestion(Number(b.getAttribute('data-go')))));
    $('back-last').addEventListener('click', () => showQuestion(state.questions.length));
    $('finish').addEventListener('click', () => confirmFinish(blanks.length));
  }
  function confirmFinish(blanks) {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="fin-title"><h2 id="fin-title">Hand in your test?</h2>'
      + '<p>' + (blanks ? 'There ' + (blanks === 1 ? 'is 1 question' : 'are ' + blanks + ' questions') + ' without an answer. ' : '') + 'After you hand in, you cannot change your answers.</p>'
      + '<div class="row" style="margin-top:var(--space-lg);justify-content:flex-end"><button class="btn ghost" id="fin-no">Not yet</button><button class="btn primary" id="fin-yes">Yes, hand in</button></div></div>';
    document.body.appendChild(bg);
    bg.querySelector('#fin-no').addEventListener('click', () => bg.remove());
    bg.addEventListener('click', e => { if (e.target === bg) bg.remove(); });
    bg.querySelector('#fin-yes').addEventListener('click', () => { bg.remove(); submit(false); });
  }

  async function submit(timeUp) {
    if (state.submitting) return;
    state.submitting = true;
    stopClock();
    markingScreen(false, timeUp);
    try { await flushAll(); } catch (e) { /* the server has what it has */ }
    try {
      const data = await api('submit', { code: state.code }, { timeoutMs: 290000 });
      if (data.marking) return pollMarking();
      finishWith(data);
    } catch (error) {
      if (error.offline || error.code === 'timeout') return pollMarking();
      state.submitting = false;
      app.innerHTML = '<div class="card center"><h2>Your test is handed in</h2><p>' + esc(errorText(error)) + '</p></div>';
    }
  }
  function finishWith(data) {
    window.removeEventListener('beforeunload', flushOnLeave);
    if (data.report) showReport(data.report, { celebrate: true });
    else if (data.marking) pollMarking();
    else finishedCard();
  }
  function markingScreen(poll, timeUp) {
    stopClock();
    app.className = '';
    const steps = ['Collecting your answers', 'Checking the options', 'Reading your working', 'Adding up the marks by topic', 'Writing your report'];
    app.innerHTML = '<div class="card marking fade-in"><div class="big-spin" aria-hidden="true"></div>'
      + '<h1>' + (timeUp ? 'Time is up!' : 'Well done!') + '</h1><p class="lead">Your test is being marked. This takes about a minute, so please keep this page open.</p>'
      + '<ol id="mark-steps">' + steps.map((s, i) => '<li' + (i === 0 ? ' class="on"' : '') + '>' + (i + 1) + '. ' + s + '</li>').join('') + '</ol></div>';
    let i = 0;
    const timer = setInterval(() => {
      const items = document.querySelectorAll('#mark-steps li');
      if (!items.length) { clearInterval(timer); return; }
      i = Math.min(items.length - 1, i + 1);
      items[i].classList.add('on');
    }, 9000);
    if (poll) pollMarking();
  }
  async function pollMarking() {
    for (let tries = 0; tries < 80; tries++) {
      await new Promise(r => setTimeout(r, 6000));
      try {
        const data = await api('open', { code: state.code });
        if (data.test.status === 'done') { state.submitting = false; return finishWith(data); }
      } catch (e) { /* try again */ }
    }
    state.submitting = false;
    finishedCard();
  }

  // ═══════════════════════════════════════════════════════════
  // The report (student, parent, teacher)
  // ═══════════════════════════════════════════════════════════
  function ringHtml(pct, band) {
    const r = 62, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, Number(pct) || 0));
    const colour = band === 'strong' ? '#22c55e' : band === 'developing' ? '#f59e0b' : '#f43f5e';
    return '<div class="ring"><svg width="150" height="150" viewBox="0 0 150 150"><circle class="track" cx="75" cy="75" r="' + r + '"/>'
      + '<circle class="val" cx="75" cy="75" r="' + r + '" stroke="' + colour + '" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + c.toFixed(1) + '" data-to="' + (c * (1 - p / 100)).toFixed(1) + '"/></svg>'
      + '<div class="ring-text"><b>' + (pct === null || pct === undefined ? '–' : pct + '%') + '</b><span>overall</span></div></div>';
  }
  function meter(row) {
    return row.pct === null || row.pct === undefined ? '' : '<div class="meter"><i class="' + row.band + '" style="width:' + Math.max(3, row.pct) + '%"></i></div>';
  }
  function answerText(q) {
    if (q.kind === 'mcq') return q.answer.choice ? 'Option ' + q.answer.choice + (q.view.options[q.answer.choice - 1] ? ': ' + q.view.options[q.answer.choice - 1].text : '') : '(no answer)';
    const typed = (q.answer.texts || []).map((t, i) => ((q.view.boxes || [])[i] && q.view.boxes[i].part ? q.view.boxes[i].part + ' ' : '') + (t || '')).filter(t => t.trim()).join('\n');
    const read = q.result && q.result.read && q.result.by === 'ai' && (q.answer.inks || []).length ? '\nRead from the working: ' + q.result.read : '';
    return (typed || ((q.answer.inks || []).length ? '(written in the working)' : '(no answer)')) + read;
  }
  function rightText(q) {
    if (q.kind === 'mcq') return 'Option ' + q.right.option + (q.view.options[q.right.option - 1] ? ': ' + q.view.options[q.right.option - 1].text : '');
    return q.right.text || '';
  }
  function verdictIcon(v) {
    return '<span class="verdict ' + esc(v || 'unmarked') + '" aria-label="' + esc(v || 'not marked') + '">' + ({ correct: '✓', partial: '½', wrong: '✗', blank: '–' }[v] || '?') + '</span>';
  }
  function reportHtml(rep, { admin = false } = {}) {
    const nums = rep.numbers;
    const name = rep.student.name;
    const totalRow = '<tr class="total"><td>Total</td><td class="num">' + nums.marked + '</td><td class="num">' + fmtMark(nums.got) + ' / ' + fmtMark(nums.total) + '</td><td class="num">' + (nums.pct === null ? '–' : nums.pct + '%') + '</td><td>' + bandChip(nums.band) + '</td></tr>';
    const topicRows = nums.topics.map(t => '<tr><td><b>' + esc(t.topic) + '</b>' + meter(t) + '</td><td class="num">' + t.questions.map(n => 'Q' + n).join(', ') + '</td>'
      + '<td class="num">' + fmtMark(t.got) + ' / ' + fmtMark(t.total) + '</td><td class="num">' + (t.pct === null ? '–' : t.pct + '%') + '</td><td>' + bandChip(t.band) + '</td></tr>').join('');
    const objRows = nums.objectives.map(o => '<tr><td>' + esc(o.text.charAt(0).toUpperCase() + o.text.slice(1)) + '<span class="obj-topic">' + esc(o.topic) + (/^(P\d|[a-z]+-)/.test(o.id) && !/^topic:/.test(o.id) ? ' · ' + esc(o.id) : '') + '</span></td>'
      + '<td class="num">' + o.questions.map(n => 'Q' + n).join(', ') + '</td><td class="num">' + fmtMark(o.got) + ' / ' + fmtMark(o.total) + '</td><td>' + bandChip(o.band) + '</td></tr>').join('');
    const qs = rep.questions.map(q => {
      const r = q.result;
      return '<div class="qr" id="qr-' + q.n + '"><div class="qr-head">' + verdictIcon(r && r.verdict) + '<b>Question ' + q.n + '</b><span class="chip">' + esc(q.topic) + '</span>'
        + '<span class="qr-mark">' + (r && typeof r.score === 'number' ? fmtMark(r.score) + ' / ' + q.marks : 'not marked yet') + '</span></div>'
        + (q.los.length ? '<div class="small muted">🎯 ' + q.los.map(o => esc(o.text)).join(' · ') + '</div>' : '')
        + '<div class="qr-answers"><div><small>' + esc(name.split(' ')[0]) + '\'s answer</small>' + esc(answerText(q)) + '</div><div><small>Answer</small>' + esc(rightText(q)) + '</div></div>'
        + (r && r.feedback ? '<p class="small" style="margin-top:8px">💬 ' + esc(r.feedback) + '</p>' : '')
        + (admin && r && r.mistake ? '<p class="small muted">For the teacher: ' + esc(r.mistake) + '</p>' : '')
        + '<details><summary>See the question</summary><div class="q-body">' + blocksHtml(q.view) + (q.kind === 'mcq' ? '<ol class="small" style="padding-left:20px">' + q.view.options.map(o => '<li>' + esc(o.text) + '</li>').join('') + '</ol>' : '') + '</div></details>'
        + (admin ? adminQuestionTools(q) : '')
        + '</div>';
    }).join('');
    return '<div class="fade-in" id="report">'
      + '<div class="card"><div class="report-head">' + ringHtml(nums.pct, nums.band)
      + '<div class="grow"><div class="small muted">Diagnostic test report</div><h1 style="margin-bottom:4px">' + esc(name) + '</h1>'
      + '<div class="row small"><span class="chip">' + esc(rep.levelName + ' ' + rep.subjectName) + '</span><span class="chip">' + esc(fmtDate(rep.dateMs)) + '</span>'
      + (rep.minutes ? '<span class="chip">' + rep.minutes + ' min</span>' : '') + '</div>'
      + '<p style="margin-top:10px;font-size:1.25rem"><b>' + fmtMark(nums.got) + ' / ' + fmtMark(nums.total) + ' marks</b> ' + bandChip(nums.band) + '</p>'
      + (nums.pending.length ? '<p class="small" style="color:var(--mid)">' + plural(nums.pending.length, 'question') + ' still to be marked by the teacher.</p>' : '')
      + '</div></div>'
      + (rep.summary ? '<p style="margin-top:var(--space-md)">' + esc(rep.summary) + '</p>' : '')
      + (rep.note ? '<p class="note-box" style="margin-top:var(--space-sm)"><b>Teacher\'s note:</b> ' + esc(rep.note) + '</p>' : '')
      + '</div>'
      + '<section class="card"><h2>📊 Summary of marks by topic</h2><div class="table-scroll"><table class="marks"><thead><tr><th>Topic</th><th class="num">Questions</th><th class="num">Marks</th><th class="num">%</th><th>Band</th></tr></thead><tbody>'
      + topicRows + totalRow + '</tbody></table></div>'
      + '<p class="small muted" style="margin-top:8px">Strong: 75% and above · Developing: 50% to 74% · Needs work: below 50%</p></section>'
      + '<section class="card"><h2>🎯 Learning objectives</h2><p class="small muted">Each question is filed under the MOE syllabus learning objective it tests.</p><div class="table-scroll"><table class="marks"><thead><tr><th>Learning objective</th><th class="num">Questions</th><th class="num">Marks</th><th>Band</th></tr></thead><tbody>'
      + objRows + '</tbody></table></div></section>'
      + '<div class="two-col">'
      + '<section class="card"><h2>💪 Strengths</h2>' + (nums.strengths.length ? '<ul class="list-plain">' + nums.strengths.map(s => '<li>' + esc(s) + '</li>').join('') + '</ul>' : '<p class="muted">Keep going: strengths show up as topics reach 75%.</p>') + '</section>'
      + '<section class="card"><h2>🧭 Next steps</h2>' + (rep.next.length ? '<ol style="padding-left:20px;display:grid;gap:6px">' + rep.next.map(s => '<li>' + esc(s) + '</li>').join('') + '</ol>' : '<p class="muted">—</p>') + '</section>'
      + '</div>'
      + '<section class="card"><h2>📝 Question by question</h2>' + qs + '</section>'
      + (admin ? '' : '<div class="card center no-print"><p>Want help with the topics to work on? Polymath classes go topic by topic.</p><div class="row" style="justify-content:center;margin-top:var(--space-sm)">'
        + '<a class="btn primary" href="../schedule/">See classes</a><a class="btn ghost" href="' + WHATSAPP + '" target="_blank" rel="noopener">WhatsApp us</a><button class="btn ghost" type="button" onclick="window.print()">🖨 Print</button></div></div>')
      + '</div>';
  }
  function animateReport() {
    requestAnimationFrame(() => document.querySelectorAll('.ring .val').forEach(c => { c.style.strokeDashoffset = c.getAttribute('data-to'); }));
  }
  function showReport(rep, { celebrate = false } = {}) {
    stopClock();
    state.report = rep;
    setSubject(rep.subject);
    $('header-sub').textContent = rep.student.name + ' · ' + rep.levelName + ' ' + rep.subjectName;
    $('print-btn').classList.remove('hidden');
    app.className = '';
    app.innerHTML = (celebrate ? '<div class="card center fade-in no-print"><svg class="check-svg" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" fill="#dcfce7"/><path d="M15 27l7 7 15-16" fill="none" stroke="#15803d" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      + '<h2>Test handed in and marked</h2><p class="muted">Here is your report. Your teacher will go through it with you.</p></div>' : '') + reportHtml(rep);
    animateReport();
    window.scrollTo({ top: 0 });
  }
  async function parentReport(param) {
    const [code, key] = String(param).split('.');
    app.innerHTML = '<div class="card center" style="margin-top:var(--space-xl)"><span class="spinner" style="display:inline-block;width:28px;height:28px;border:3px solid var(--deep);border-right-color:transparent;border-radius:50%;animation:spin .8s linear infinite"></span><p class="muted" style="margin-top:10px">Opening the report…</p></div>';
    try {
      const data = await api('report', { code: (code || '').replace(/[^A-Z0-9]/gi, '').toUpperCase(), key: key || '' });
      showReport(data.report);
    } catch (error) {
      app.innerHTML = '<div class="card center" style="margin-top:var(--space-xl)"><h2>Report not found</h2><p>' + esc(errorText(error)) + '</p><p style="margin-top:var(--space-md)"><a class="btn ghost" href="' + WHATSAPP + '">WhatsApp Polymath</a></p></div>';
    }
  }

  // ═══════════════════════════════════════════════════════════
  // Teacher (/test/#admin)
  // ═══════════════════════════════════════════════════════════
  let auth = null;
  function firebaseReady() {
    if (auth) return true;
    if (!window.firebase || !firebase.initializeApp) return false;
    if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
    auth = firebase.auth();
    return true;
  }
  async function adminCall(action, body = {}, opts = {}) {
    if (!firebaseReady() || !auth.currentUser) throw Object.assign(new Error('sign-in-required'), { code: 'sign-in-required' });
    const token = await auth.currentUser.getIdToken();
    return call(ADMIN_ENDPOINT, Object.assign({ action }, body), Object.assign({ token, timeoutMs: 120000 }, opts));
  }
  function adminSignInCard(message) {
    document.body.classList.add('is-admin');
    $('header-sub').textContent = 'Teacher';
    app.className = '';
    app.innerHTML = '<div class="card center" style="margin-top:var(--space-xl)"><div class="hero-mark" style="background:var(--accent)">🩺</div><h1>Diagnostic tests</h1>'
      + '<p class="lead">Sign in with your Polymath Google account to set up and read diagnostic tests.</p>'
      + (message ? '<p class="small" style="color:var(--bad)">' + esc(message) + '</p>' : '')
      + '<button class="btn primary big" id="g-in" style="margin-top:var(--space-md)">Sign in with Google</button></div>';
    $('g-in').addEventListener('click', async () => {
      if (!firebaseReady()) { toast('Sign-in is still loading. Please try again in a moment.', true); return; }
      try { await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); adminHome(); }
      catch (e) { toast('Sign-in did not finish. Please try again.', true); }
    });
  }
  function enterAdmin() {
    stopClock();
    setSubject('');
    document.body.classList.add('is-admin');
    if (!firebaseReady()) { setTimeout(enterAdmin, 400); return; }
    auth.onAuthStateChanged(user => { if (location.hash !== '#admin') return; if (user) adminHome(); else adminSignInCard(); });
  }
  async function adminHome(tab) {
    if (tab) state.adminTab = tab;
    app.className = 'wide';
    app.innerHTML = '<div class="card center"><span class="spinner" style="display:inline-block;width:24px;height:24px;border:3px solid var(--deep);border-right-color:transparent;border-radius:50%;animation:spin .8s linear infinite"></span></div>';
    try {
      state.admin = await adminCall('load');
    } catch (error) {
      if (error.code === 'admin-only' || error.code === 'sign-in-required') { if (auth) auth.signOut().catch(() => {}); return adminSignInCard(errorText(error)); }
      app.innerHTML = '<div class="card"><p>' + esc(errorText(error)) + '</p><button class="btn" id="retry">Try again</button></div>';
      $('retry').addEventListener('click', () => adminHome());
      return;
    }
    $('header-sub').textContent = 'Teacher · ' + state.admin.admin;
    drawAdmin();
  }
  function drawAdmin() {
    const A = state.admin;
    const live = A.tests.filter(t => t.status === 'started' || t.status === 'marking').length;
    app.innerHTML = '<div class="row" style="margin-bottom:var(--space-md)"><h1 class="grow" style="margin:0">Diagnostic tests</h1>'
      + '<span class="small muted">' + TEST_PAGE_VERSION + (A.ai ? '' : ' · ⚠️ marking AI not connected') + '</span>'
      + '<button class="btn ghost small" id="sign-out">Sign out</button></div>'
      + '<div class="tabs" role="tablist"><button data-tab="new" class="' + (state.adminTab === 'new' ? 'on' : '') + '">＋ New test</button>'
      + '<button data-tab="tests" class="' + (state.adminTab === 'tests' ? 'on' : '') + '">📋 Tests (' + A.tests.length + (live ? ', ' + live + ' in progress' : '') + ')</button></div>'
      + '<div id="admin-body"></div>';
    app.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { state.adminTab = b.getAttribute('data-tab'); drawAdmin(); }));
    $('sign-out').addEventListener('click', () => { auth.signOut(); location.hash = ''; location.reload(); });
    if (state.adminTab === 'tests') drawTestList(); else drawNewTest();
  }

  // ─── New test ───
  const form = { name: '', subject: 'math', level: 'P5', count: 15, minutes: 0, earlier: false, showReport: true, parentEmail: '', bookingCode: '', school: '' };
  function drawNewTest() {
    const A = state.admin;
    const levels = A.levels[form.subject];
    if (!levels.includes(form.level)) form.level = levels[levels.length - 2] || levels[0];
    const bookingOptions = '<option value="">No booking</option>' + A.bookings.map(b => '<option value="' + esc(b.code) + '"' + (form.bookingCode === b.code ? ' selected' : '') + '>'
      + esc(b.child + ' · ' + b.level + ' ' + b.subject + (b.date ? ' · ' + b.date : '') + (b.sent ? ' · report sent' : '')) + '</option>').join('');
    $('admin-body').innerHTML = '<div class="two-col" style="align-items:start">'
      + '<form class="card" id="new-form"><h2>Set up a test</h2>'
      + '<label class="field"><span>/diagnostic booking (optional)</span><select id="f-booking">' + bookingOptions + '</select><small>Picking a booking fills in the student, subject, level and parent\'s email, and lets the marks fill that booking\'s 📝 Results.</small></label>'
      + '<label class="field"><span>Student\'s name</span><input id="f-name" type="text" maxlength="60" required value="' + esc(form.name) + '" placeholder="e.g. Ryan Tan"></label>'
      + '<div class="field"><span style="display:block;font-weight:700;font-size:14px;margin-bottom:6px">Subject</span><div class="seg" id="f-subject">'
      + ['math', 'science'].map(s => '<button type="button" data-v="' + s + '" class="' + (form.subject === s ? 'on' : '') + '">' + (s === 'math' ? '➗ Maths' : '🔬 Science') + '</button>').join('') + '</div></div>'
      + '<div class="field" style="margin-top:var(--space-md)"><span style="display:block;font-weight:700;font-size:14px;margin-bottom:6px">Level of the questions</span><div class="seg" id="f-level">'
      + levels.map(l => '<button type="button" data-v="' + l + '" class="' + (form.level === l ? 'on' : '') + '">' + l + '</button>').join('') + '</div>'
      + '<small class="muted" style="display:block;margin-top:4px">For a child going into P5 next year, a P4 test shows what they bring with them.</small></div>'
      + '<label class="check" style="margin-top:var(--space-md)"><input type="checkbox" id="f-earlier"' + (form.earlier ? ' checked' : '') + '><span>Also use questions from the level below</span></label>'
      + '<div class="grid2"><label class="field"><span>Questions</span><select id="f-count">'
      + [5, 8, 10, 12, 15, 18, 20, 25, 30].filter(n => n >= A.limits.minQuestions && n <= A.limits.maxQuestions).map(n => '<option' + (n === form.count ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label>'
      + '<label class="field"><span>Time limit</span><select id="f-minutes">' + A.limits.minutes.map(m => '<option value="' + m + '"' + (m === form.minutes ? ' selected' : '') + '>' + (m ? m + ' minutes' : 'No time limit') + '</option>').join('') + '</select></label></div>'
      + '<label class="field"><span>Parent\'s email (optional)</span><input id="f-email" type="email" maxlength="120" value="' + esc(form.parentEmail) + '" placeholder="For emailing the report"></label>'
      + '<label class="check"><input type="checkbox" id="f-show"' + (form.showReport ? ' checked' : '') + '><span>Show the report to the student when they finish</span></label>'
      + '<button class="btn primary big" type="submit" id="f-go" style="width:100%">Make the test</button></form>'
      + '<div class="card" id="pool-card"><h2>What the bank has</h2><p class="muted small">Loading…</p></div></div>';
    const body = $('admin-body');
    const readForm = () => {
      form.name = $('f-name').value.trim(); form.count = Number($('f-count').value); form.minutes = Number($('f-minutes').value);
      form.earlier = $('f-earlier').checked; form.showReport = $('f-show').checked; form.parentEmail = $('f-email').value.trim(); form.bookingCode = $('f-booking').value;
    };
    body.querySelectorAll('#f-subject [data-v]').forEach(b => b.addEventListener('click', () => { readForm(); form.subject = b.getAttribute('data-v'); drawNewTest(); }));
    body.querySelectorAll('#f-level [data-v]').forEach(b => b.addEventListener('click', () => { readForm(); form.level = b.getAttribute('data-v'); drawNewTest(); }));
    $('f-earlier').addEventListener('change', () => { readForm(); loadPool(); });
    $('f-booking').addEventListener('change', () => {
      readForm();
      const b = A.bookings.find(x => x.code === form.bookingCode);
      if (b) {
        form.name = b.child || form.name;
        form.parentEmail = b.email || form.parentEmail;
        form.subject = /sci/i.test(b.subject) ? 'science' : 'math';
        const m = /(\d)/.exec(b.level || '');
        // The level the child is going INTO next year; the test checks the year before.
        if (m) { const lv = Math.max(Number(m[1]) - 1, form.subject === 'science' ? 3 : 1); form.level = 'P' + lv; }
      }
      drawNewTest();
    });
    $('new-form').addEventListener('submit', async e => {
      e.preventDefault();
      readForm();
      if (!form.name) { toast('Type the student\'s name.', true); return; }
      const go = $('f-go');
      go.disabled = true; go.innerHTML = '<span class="spinner"></span> Picking questions…';
      try {
        const data = await adminCall('create', { name: form.name, subject: form.subject, level: form.level, count: form.count, minutes: form.minutes,
          earlier: form.earlier, showReport: form.showReport, parentEmail: form.parentEmail, bookingCode: form.bookingCode });
        form.name = ''; form.parentEmail = ''; form.bookingCode = '';
        state.admin.tests.unshift(data.test);
        openAdminTest(data);
      } catch (error) {
        toast(error.code === 'not-enough-questions' ? 'The bank has only ' + ((error.problems || [])[0] || 'a few') + ' questions for ' + form.level + ' ' + (form.subject === 'math' ? 'Maths' : 'Science') + '. Try ticking "level below" or another level.' : errorText(error), true);
        go.disabled = false; go.textContent = 'Make the test';
      }
    });
    loadPool();
  }
  async function loadPool() {
    const card = $('pool-card');
    if (!card) return;
    const subject = form.subject, level = form.level, earlier = $('f-earlier') ? $('f-earlier').checked : false;
    try {
      const p = await adminCall('pool', { subject, level, earlier });
      if (!$('pool-card') || form.subject !== subject || form.level !== level) return;
      card.innerHTML = '<h2>What the bank has</h2><p class="small muted">' + p.total + ' ready questions for ' + level + ' ' + (subject === 'math' ? 'Maths (from /math)' : 'Science (from /cer)')
        + (earlier ? ' and the level below' : '') + '. A test takes questions from every topic, about half of them options.</p>'
        + '<table class="marks pool-table"><thead><tr><th>Topic</th><th class="num">Options</th><th class="num">Written</th></tr></thead><tbody>'
        + p.topics.map(t => '<tr><td>' + esc(t.topic) + '</td><td class="num">' + t.mcq + '</td><td class="num">' + t.open + '</td></tr>').join('') + '</tbody></table>'
        + (p.total < 5 ? '<p class="small" style="color:var(--bad);margin-top:8px">Not enough questions for a test at this level yet.</p>' : '');
    } catch (error) {
      card.innerHTML = '<h2>What the bank has</h2><p class="small" style="color:var(--bad)">' + esc(errorText(error)) + '</p>';
    }
  }

  // ─── Test list ───
  function statusChip(s) {
    const words = { ready: 'Not started', started: 'In progress', marking: 'Marking', done: 'Marked', cancelled: 'Cancelled' };
    return '<span class="status ' + esc(s) + '">' + (words[s] || esc(s)) + '</span>';
  }
  function drawTestList() {
    const A = state.admin;
    const tests = A.tests.filter(t => t.status !== 'cancelled');
    $('admin-body').innerHTML = '<div class="card tight">' + (tests.length ? tests.map(t => '<div class="test-row" data-code="' + esc(t.code) + '" role="button" tabindex="0">'
      + '<span class="mono"><b>' + esc(t.show) + '</b></span>'
      + '<div><b>' + esc(t.student.name) + '</b> <span class="small muted">' + esc(t.level + ' ' + (t.subject === 'math' ? 'Maths' : 'Science') + ' · ' + t.count + ' questions · ' + fmtMoment(t.createdAtMs)) + '</span>'
      + (t.status === 'done' ? '<div class="small">' + fmtMark(t.got) + ' / ' + fmtMark(t.total) + ' (' + t.pct + '%)' + (t.pending ? ' · ' + t.pending + ' to mark' : '') + (t.emailedAtMs ? ' · emailed' : '') + '</div>' : '') + '</div>'
      + statusChip(t.status) + '</div>').join('') : '<p class="muted center">No tests yet. Set one up in ＋ New test.</p>') + '</div>';
    $('admin-body').querySelectorAll('[data-code]').forEach(row => {
      const open = async () => {
        row.style.opacity = '.5';
        try { openAdminTest(await adminCall('get', { code: row.getAttribute('data-code') })); } catch (error) { row.style.opacity = ''; toast(errorText(error), true); }
      };
      row.addEventListener('click', open);
      row.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
    });
  }

  // ─── One test ───
  function openAdminTest(data) {
    state.adminTest = data;
    const t = data.test, rep = data.report;
    setSubject(t.subject);
    app.className = 'wide';
    const showCode = t.show;
    const saved = rep.questions.filter(q => q.saved).length;
    let top = '<div class="row no-print" style="margin-bottom:var(--space-md)"><button class="btn ghost small" id="back">← All tests</button><span class="grow"></span>'
      + '<button class="btn ghost small" id="refresh">↻ Refresh</button></div>'
      + '<div class="card"><div class="row" style="align-items:flex-start"><div class="grow"><div class="small muted">Test code</div><div class="code-big">' + esc(showCode) + '</div>'
      + '<div><b>' + esc(t.student.name) + '</b> · ' + esc(t.level + ' ' + (t.subject === 'math' ? 'Maths' : 'Science')) + ' · ' + plural(t.count, 'question') + (t.minutes ? ' · ' + t.minutes + ' min' : ' · no time limit') + '</div>'
      + '<div class="small muted">Made ' + esc(fmtMoment(t.createdAtMs)) + (t.startedAtMs ? ' · started ' + esc(fmtMoment(t.startedAtMs)) : '') + (t.submittedAtMs ? ' · handed in ' + esc(fmtMoment(t.submittedAtMs)) : '') + '</div></div>'
      + statusChip(t.status) + '</div>'
      + '<div class="row admin-tools" style="margin-top:var(--space-md)">'
      + (t.status === 'ready' || t.status === 'started' ? '<a class="btn primary" href="./?c=' + esc(showCode) + '" target="_blank" rel="noopener">▶ Open the test on this device</a>' : '')
      + '<button class="btn ghost small" id="copy-link">📋 Copy the student link</button>'
      + (t.reportLink && t.status === 'done' ? '<button class="btn ghost small" id="copy-report">📋 Copy the parent\'s report link</button>' : '')
      + '</div>'
      + (t.status === 'ready' ? '<p class="small muted" style="margin-top:10px">The student goes to <b>polymathlc.com.sg/test</b> and types <b>' + esc(showCode) + '</b>. You can swap any question below until they press Start.</p>' : '')
      + (t.status === 'started' ? '<p class="small" style="margin-top:10px">⏳ In progress: ' + saved + ' of ' + t.count + ' answered so far. <button class="btn small ghost" id="mark-now">Hand in &amp; mark now</button></p>' : '')
      + '</div>';
    if (t.status === 'done') {
      top += adminReportTools(t);
      app.innerHTML = top + reportHtml(rep, { admin: true });
      animateReport();
      wireAdminReport(t);
    } else {
      app.innerHTML = top + '<section class="card"><h2>The questions</h2>' + rep.questions.map(q => adminQuestionPreview(q, t)).join('') + '</section>';
      app.querySelectorAll('[data-swap]').forEach(b => b.addEventListener('click', async () => {
        b.disabled = true; b.innerHTML = '<span class="spinner"></span>';
        try { openAdminTest(await adminCall('swap', { code: t.code, n: Number(b.getAttribute('data-swap')) })); toast('Question swapped.'); }
        catch (error) { toast(errorText(error), true); b.disabled = false; b.textContent = '🔁 Swap'; }
      }));
      const markNow = $('mark-now');
      if (markNow) markNow.addEventListener('click', async () => {
        if (!confirm('Hand in ' + t.student.name + '\'s test now and mark it?')) return;
        markNow.disabled = true; markNow.innerHTML = '<span class="spinner"></span> Marking…';
        try { openAdminTest(await adminCall('remark', { code: t.code }, { timeoutMs: 300000 })); } catch (error) { toast(errorText(error), true); markNow.disabled = false; }
      });
    }
    $('back').addEventListener('click', () => adminHome('tests'));
    $('refresh').addEventListener('click', async () => { try { openAdminTest(await adminCall('get', { code: t.code })); toast('Up to date.'); } catch (error) { toast(errorText(error), true); } });
    $('copy-link').addEventListener('click', () => copy(t.link, 'Student link copied.'));
    const cr = $('copy-report');
    if (cr) cr.addEventListener('click', () => copy(t.reportLink, 'Parent\'s report link copied.'));
    window.scrollTo({ top: 0 });
  }
  function copy(textValue, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(textValue).then(() => toast(done), () => prompt('Copy this link:', textValue));
    else prompt('Copy this link:', textValue);
  }
  function keyHtml(q) {
    const k = q.key || {};
    const lines = [];
    if (q.kind === 'mcq') lines.push('Answer: option ' + k.option);
    else {
      if (k.model) lines.push('Answer: ' + k.model);
      if (k.guide) lines.push('Marking notes: ' + k.guide);
    }
    return '<div class="key">' + esc(lines.join('\n')) + (k.image ? '<br><a href="' + esc(k.image) + '" target="_blank" rel="noopener">Answer key picture</a>' : '') + '</div>';
  }
  function adminQuestionPreview(q, t) {
    return '<div class="admin-q"><div class="qr-head"><span class="q-num" style="width:34px;height:34px;font-size:15px">' + q.n + '</span><span class="chip">' + esc(q.topic) + '</span>'
      + '<span class="chip">' + (q.kind === 'mcq' ? 'Options' : 'Written') + ' · ' + plural(q.marks, 'mark') + '</span><span class="small muted">' + esc(q.src === 'math' ? '/math' : '/cer') + ' · ' + esc(q.id) + '</span>'
      + (q.saved ? '<span class="chip" style="background:var(--good-bg);color:var(--good)">answered</span>' : '')
      + '<span class="grow"></span>' + (t.status === 'ready' ? '<button class="btn ghost small" data-swap="' + q.n + '">🔁 Swap</button>' : '') + '</div>'
      + (q.los.length ? '<div class="small muted">🎯 ' + q.los.map(o => esc(o.text)).join(' · ') + '</div>' : '')
      + '<div class="q-body" style="font-size:15px;margin-top:8px">' + blocksHtml(q.view) + (q.kind === 'mcq' ? '<ol class="small" style="padding-left:20px">' + q.view.options.map(o => '<li>' + esc(o.text) + '</li>').join('') + '</ol>' : '') + '</div>'
      + keyHtml(q) + '</div>';
  }
  function adminQuestionTools(q) {
    const r = q.result || {};
    return '<div class="mark-edit admin-tools" data-q="' + q.n + '">'
      + ((q.answer.inks || []).length ? '<button class="btn ghost small" data-ink="' + q.n + '">✏️ See the handwriting</button>' : '')
      + '<label class="small">Mark <input type="number" min="0" max="' + q.marks + '" step="0.5" value="' + (typeof r.score === 'number' ? r.score : '') + '" data-score="' + q.n + '"> / ' + q.marks + '</label>'
      + '<input type="text" maxlength="300" placeholder="Feedback (optional)" value="' + esc(r.feedback || '') + '" data-feedback="' + q.n + '">'
      + '<button class="btn small" data-set="' + q.n + '">Save mark</button>'
      + '<button class="btn ghost small" data-remark="' + q.n + '" title="Ask the marker again">↻ Re-mark</button>'
      + (r.by ? '<span class="small muted">' + ({ ai: 'Marked by Chung GPT', key: 'Marked by the answer key', teacher: 'Marked by the teacher', none: 'Not marked' }[r.by] || '') + '</span>' : '')
      + '</div><div class="ink-shots" id="ink-' + q.n + '"></div>' + keyHtml(q);
  }
  function adminReportTools(t) {
    const A = state.admin;
    const bookings = '<option value="">Choose a booking…</option>' + (A ? A.bookings : []).map(b => '<option value="' + esc(b.code) + '"' + (t.bookingCode === b.code ? ' selected' : '') + '>'
      + esc(b.child + ' · ' + b.level + ' ' + b.subject + (b.date ? ' · ' + b.date : '')) + '</option>').join('');
    return '<div class="two-col admin-tools no-print">'
      + '<section class="card"><h2>📧 Send to the parent</h2><label class="field"><span>Parent\'s email</span><input type="email" id="mail-to" value="' + esc(t.parentEmail) + '"></label>'
      + '<button class="btn primary" id="mail-go">Email the report</button>' + (t.emailedAtMs ? '<p class="small muted" style="margin-top:6px">Last emailed ' + esc(fmtMoment(t.emailedAtMs)) + '</p>' : '') + '</section>'
      + '<section class="card"><h2>🩺 /diagnostic booking</h2><p class="small muted">Puts these topic marks into the booking\'s 📝 Results on /diagnostic/#admin, where you add the study plan and class and send it as before.</p>'
      + '<label class="field"><select id="diag-booking">' + bookings + '</select></label><button class="btn" id="diag-go">Fill /diagnostic results</button>'
      + (t.diagnosticAtMs ? '<p class="small muted" style="margin-top:6px">Filled ' + esc(fmtMoment(t.diagnosticAtMs)) + '</p>' : '') + '</section>'
      + '<section class="card"><h2>✍️ Teacher\'s note</h2><label class="field"><textarea id="note-in" maxlength="1200" placeholder="Shown on the report and in the email">' + esc(t.note || '') + '</textarea></label>'
      + '<label class="check"><input type="checkbox" id="note-show"' + (t.showReport ? ' checked' : '') + '><span>The student sees the report on their screen</span></label><button class="btn" id="note-go">Save note</button></section>'
      + '<section class="card"><h2>⚙️ More</h2><div class="row"><button class="btn ghost small" id="remark-all">↻ Mark again what is not marked</button>'
      + '<button class="btn ghost small" id="reopen">↩ Let the student carry on</button><button class="btn danger small" id="delete">🗑 Delete test</button></div></section>'
      + '</div>';
  }
  function wireAdminReport(t) {
    const run = async (button, action, body, okText, opts) => {
      const label = button.innerHTML;
      button.disabled = true; button.innerHTML = '<span class="spinner"></span>';
      try { const data = await adminCall(action, Object.assign({ code: t.code }, body), opts); if (data.test) openAdminTest(data); toast(okText); return data; }
      catch (error) { toast(errorText(error), true); button.disabled = false; button.innerHTML = label; return null; }
    };
    $('mail-go').addEventListener('click', e => run(e.currentTarget, 'email', { to: $('mail-to').value.trim() }, 'Report emailed.'));
    $('diag-go').addEventListener('click', e => {
      const code = $('diag-booking').value;
      if (!code) { toast('Choose the booking first.', true); return; }
      run(e.currentTarget, 'diagnostic', { bookingCode: code }, 'Done. Open 📝 Results on /diagnostic/#admin to finish and send.');
    });
    $('note-go').addEventListener('click', e => run(e.currentTarget, 'note', { note: $('note-in').value, showReport: $('note-show').checked }, 'Note saved.'));
    $('remark-all').addEventListener('click', e => run(e.currentTarget, 'remark', {}, 'Marked again.', { timeoutMs: 300000 }));
    $('reopen').addEventListener('click', e => {
      const extra = prompt('Let ' + t.student.name + ' carry on with the test. How many more minutes? (0 = no time limit)', '10');
      if (extra === null) return;
      run(e.currentTarget, 'reopen', { minutes: Math.max(0, Math.min(120, Number(extra) || 0)) }, 'The student can carry on. They press Finish again when done.');
    });
    $('delete').addEventListener('click', async e => {
      if (!confirm('Delete ' + t.student.name + '\'s test and all the answers? This cannot be undone.')) return;
      const data = await run(e.currentTarget, 'delete', {}, 'Test deleted.');
      if (data) adminHome('tests');
    });
    app.querySelectorAll('[data-set]').forEach(b => b.addEventListener('click', () => {
      const n = b.getAttribute('data-set');
      const score = Number(app.querySelector('[data-score="' + n + '"]').value);
      run(b, 'setMark', { n: Number(n), score, feedback: app.querySelector('[data-feedback="' + n + '"]').value.trim() }, 'Mark saved.');
    }));
    app.querySelectorAll('[data-remark]').forEach(b => b.addEventListener('click', () => run(b, 'remark', { n: Number(b.getAttribute('data-remark')) }, 'Marked again.', { timeoutMs: 120000 })));
    app.querySelectorAll('button[data-ink]').forEach(b => b.addEventListener('click', async () => {
      const n = b.getAttribute('data-ink');
      b.disabled = true;
      try {
        const data = await adminCall('ink', { code: t.code, n: Number(n) });
        $('ink-' + n).innerHTML = Object.entries(data.inks || {}).map(([k, v]) => '<img alt="' + (k === 'pad' ? 'Working paper' : 'Drawing on the picture') + '" src="data:image/jpeg;base64,' + v + '">').join('');
        b.textContent = '✏️ Handwriting shown below';
      } catch (error) { toast(errorText(error), true); b.disabled = false; }
    }));
  }

  // ═══════════════════════════════════════════════════════════
  // Start
  // ═══════════════════════════════════════════════════════════
  function route() {
    const params = new URLSearchParams(location.search);
    if (location.hash === '#admin') return enterAdmin();
    document.body.classList.remove('is-admin');
    if (params.get('r')) return parentReport(params.get('r'));
    if (params.get('c')) return openCode(params.get('c'));
    return home();
  }
  window.addEventListener('hashchange', () => { if (location.hash === '#admin' || state.adminTab) route(); });
  window.PolymathTest = { version: TEST_PAGE_VERSION, _state: state, _reportHtml: reportHtml };
  route();
})();
