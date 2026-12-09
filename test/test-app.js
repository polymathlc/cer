/* 🩺 Polymath diagnostic test — polymathlc.com.sg/test (see index.html for the story).
 *
 * Three pages in one:
 *   /test/              the student types the test code the teacher gave them, sits the test one
 *                       question at a time (tap an option, or type and show the working with a
 *                       pen: Study Buddy's ✏️ ink, practice-draw.js), and sees the report at the end
 *   /test/?r=CODE.KEY   the parent's copy of the report (the link in the email)
 *   /test/#admin        the teacher: set up a test, watch it, read and adjust the marks, email
 *                       the report, fill the /diagnostic booking's 📝 Results
 *                       v1.1.0: 📚 choose any question from the bank (replace, add, remove, move),
 *                       🖨 print the test as an A4 worksheet with the cover, and 📷 mark the printed
 *                       worksheet from a scan (PDF or photos) into the same report
 *   /test/#scan=CODE    the QR code on every printed page: the teacher's scan-and-mark panel
 *                       v1.2.0: 📷 Scan any work (any maths or science paper, cover page included:
 *                       name and level filled in from the scan), and the 🔬 analysis on every report
 *
 * Everything goes through two functions: diagnosticTest (the student, no account: the test code
 * opens that one test) and diagnosticTestAdmin (Google sign-in; the function decides who is an
 * admin). The answers never reach this page until the test is marked.
 */
(function () {
  'use strict';

  const TEST_PAGE_VERSION = 'v1.2.0';
  const PAGE_URL = 'https://polymathlc.com.sg/test/';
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
    admin: null, adminTab: 'new', adminTest: null, poolTimer: null, scanCode: ''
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
    'already-in-test': 'That question is already in this test.',
    'already-scanned': 'This worksheet has been marked from a scan, so its questions stay as they are.',
    'question-not-found': 'That question is no longer in the bank.',
    'too-many-questions': 'A test can have at most 40 questions.',
    'last-question': 'A test needs at least one question.',
    'not-printed': 'Print the worksheet first, then scan it.',
    'paper-out-of-date': 'The questions changed after the worksheet was printed. Print it again, then scan the new pages.',
    'invalid-layout': 'The worksheet layout did not save. Please try printing again.',
    'invalid-scan': 'That scanned page is too big or not a picture. Try a smaller photo.',
    'too-many-scans': 'That is a lot of scans for one test. Clear the scans and try once more.',
    'scan-not-found': 'That page has not been scanned.',
    'ai-unavailable': 'The marking AI is not connected right now.',
    'ai-limit': 'The marking AI has done its most for today. Please try again tomorrow.',
    'cancelled': 'This test was cancelled.',
    'nothing-read': 'No questions were found on the scanned pages yet.',
    'page-read-failed': 'Chung GPT could not read that page. Try a clearer photo.',
    'not-scan': 'That is not a scanned-work test.',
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
    if (q.answer.scan) return typed ? 'Read from the ' + (q.label ? 'scan' : 'worksheet') + ': ' + typed : '(nothing could be read on the scan)';
    const read = q.result && q.result.read && q.result.by === 'ai' && (q.answer.inks || []).length ? '\nRead from the working: ' + q.result.read : '';
    return (typed || ((q.answer.inks || []).length ? '(written in the working)' : '(no answer)')) + read;
  }
  function rightText(q) {
    if (q.kind === 'mcq' && !q.right.option) return q.right.text || '';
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
      return '<div class="qr" id="qr-' + q.n + '"><div class="qr-head">' + verdictIcon(r && r.verdict) + '<b>Question ' + q.n + '</b>' + (q.label ? '<span class="small muted">(' + esc(q.label) + ' on the paper)</span>' : '') + '<span class="chip">' + esc(q.topic) + '</span>'
        + (admin && q.result && q.result.error && q.result.error !== 'none' ? '<span class="chip err-chip">' + (ERROR_ICONS[q.result.error] || '') + ' ' + esc(q.result.error) + '</span>' : '')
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
      + (rep.minutes ? '<span class="chip">' + rep.minutes + ' min</span>' : '') + (rep.mode === 'paper' ? '<span class="chip">📝 Done on paper</span>' : '') + (rep.mode === 'scan' ? '<span class="chip">📷 Marked from scanned work</span>' : '')
      + (rep.school ? '<span class="chip">🏫 ' + esc(rep.school) + '</span>' : '') + (rep.className ? '<span class="chip">' + esc(rep.className) + '</span>' : '') + '</div>'
      + (rep.paperTitle ? '<div class="small muted" style="margin-top:4px">' + esc(rep.paperTitle) + '</div>' : '')
      + '<p style="margin-top:10px;font-size:1.25rem"><b>' + fmtMark(nums.got) + ' / ' + fmtMark(nums.total) + ' marks</b> ' + bandChip(nums.band) + '</p>'
      + (nums.pending.length ? '<p class="small" style="color:var(--mid)">' + plural(nums.pending.length, 'question') + ' still to be marked by the teacher.</p>' : '')
      + '</div></div>'
      + (rep.analysis && rep.analysis.headline ? '<p class="headline">' + esc(rep.analysis.headline) + '</p>' : '')
      + (nums.marked ? statTiles(rep) : '')
      + (rep.summary ? '<p style="margin-top:var(--space-md)">' + esc(rep.summary) + '</p>' : '')
      + (rep.note ? '<p class="note-box" style="margin-top:var(--space-sm)"><b>Teacher\'s note:</b> ' + esc(rep.note) + '</p>' : '')
      + '</div>'
      + '<section class="card"><h2>📊 Summary of marks by topic</h2><div class="table-scroll"><table class="marks"><thead><tr><th>Topic</th><th class="num">Questions</th><th class="num">Marks</th><th class="num">%</th><th>Band</th></tr></thead><tbody>'
      + topicRows + totalRow + '</tbody></table></div>'
      + '<p class="small muted" style="margin-top:8px">Strong: 75% and above · Developing: 50% to 74% · Needs work: below 50%</p></section>'
      + (objRows ? breakdownHtml(rep) : '')
      + (nums.marked ? mistakesHtml(rep) : '')
      + planHtml(rep)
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
    auth.onAuthStateChanged(user => { if (location.hash !== '#admin' && !/^#scan=/.test(location.hash)) return; if (user) adminHome(); else adminSignInCard(); });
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
    if (state.scanCode) {
      // Opened from the QR code on a printed page: straight to that test's scan panel.
      const code = state.scanCode;
      state.scanCode = '';
      try {
        openAdminTest(await adminCall('get', { code }));
        const card = $('scan-card');
        if (card) { card.scrollIntoView({ block: 'start' }); card.classList.add('flash'); }
        history.replaceState(null, '', location.pathname + '#admin');
        return;
      } catch (error) { toast(errorText(error), true); }
    }
    drawAdmin();
  }
  function drawAdmin() {
    const A = state.admin;
    const live = A.tests.filter(t => t.status === 'started' || t.status === 'marking').length;
    app.innerHTML = '<div class="row" style="margin-bottom:var(--space-md)"><h1 class="grow" style="margin:0">Diagnostic tests</h1>'
      + '<span class="small muted">' + TEST_PAGE_VERSION + (A.ai ? '' : ' · ⚠️ marking AI not connected') + '</span>'
      + '<button class="btn ghost small" id="sign-out">Sign out</button></div>'
      + '<div class="tabs" role="tablist"><button data-tab="new" class="' + (state.adminTab === 'new' ? 'on' : '') + '">＋ New test</button>'
      + '<button data-tab="scan" class="' + (state.adminTab === 'scan' ? 'on' : '') + '">📷 Scan any work</button>'
      + '<button data-tab="tests" class="' + (state.adminTab === 'tests' ? 'on' : '') + '">📋 Tests (' + A.tests.length + (live ? ', ' + live + ' in progress' : '') + ')</button></div>'
      + '<div id="admin-body"></div>';
    app.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { state.adminTab = b.getAttribute('data-tab'); drawAdmin(); }));
    $('sign-out').addEventListener('click', () => { auth.signOut(); location.hash = ''; location.reload(); });
    if (state.adminTab === 'tests') drawTestList(); else if (state.adminTab === 'scan') drawScanAny(); else drawNewTest();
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
    const words = { ready: 'Not started', started: 'In progress', marking: 'Marking', done: 'Marked', cancelled: 'Cancelled', scanning: 'Being read' };
    return '<span class="status ' + esc(s) + '">' + (words[s] || esc(s)) + '</span>';
  }
  function drawTestList() {
    const A = state.admin;
    const tests = A.tests.filter(t => t.status !== 'cancelled');
    $('admin-body').innerHTML = '<div class="card tight">' + (tests.length ? tests.map(t => '<div class="test-row" data-code="' + esc(t.code) + '" role="button" tabindex="0">'
      + '<span class="mono"><b>' + esc(t.show) + '</b></span>'
      + '<div><b>' + esc(t.student.name || '(name from the scan)') + '</b> <span class="small muted">' + esc((t.level || '') + ' ' + (t.subject === 'math' ? 'Maths' : 'Science') + ' · ' + t.count + ' questions · ' + fmtMoment(t.createdAtMs)) + '</span>'
      + (t.mode === 'scan' ? ' <span class="chip">📷 scanned work</span>' : t.mode === 'paper' ? ' <span class="chip">📝 paper</span>' : '')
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
      + ((t.status === 'ready' || t.status === 'started') && t.mode !== 'scan' ? '<a class="btn primary" href="./?c=' + esc(showCode) + '" target="_blank" rel="noopener">▶ Open the test on this device</a>' : '')
      + '<button class="btn ghost small" id="edit-student">✏️ Name &amp; level</button>'
      + (t.mode !== 'scan' ? '<button class="btn ghost small" id="copy-link">📋 Copy the student link</button>' : '')
      + (t.status !== 'cancelled' && t.mode !== 'scan' ? '<button class="btn small" id="print-paper">🖨 Print as a worksheet</button>' : '')
      + (t.reportLink && t.status === 'done' ? '<button class="btn ghost small" id="copy-report">📋 Copy the parent\'s report link</button>' : '')
      + '</div>'
      + (t.status === 'ready' ? '<p class="small muted" style="margin-top:10px">The student goes to <b>polymathlc.com.sg/test</b> and types <b>' + esc(showCode) + '</b>, or does it on paper: 🖨 print it as a worksheet, then scan it below to mark it. '
        + 'You can change the questions below until they press Start: 🔁 swap one at random, 📚 choose from the bank, move or remove.</p>' : '')
      + (t.status === 'started' ? '<p class="small" style="margin-top:10px">⏳ In progress: ' + saved + ' of ' + t.count + ' answered so far. <button class="btn small ghost" id="mark-now">Hand in &amp; mark now</button></p>' : '')
      + '</div>';
    const totalMarks = rep.questions.reduce((s, q) => s + (Number(q.marks) || 0), 0);
    const scanCard = t.mode === 'scan' ? (t.status !== 'done' ? scanAnyCardHtml(t) : '')
      : t.status !== 'cancelled' && (t.status !== 'done' || t.mode === 'paper') ? scanCardHtml(t) : '';
    if (t.status === 'done') {
      top += adminReportTools(t);
      app.innerHTML = top + scanCard + reportHtml(rep, { admin: true });
      animateReport();
      wireAdminReport(t);
    } else {
      const editable = t.status === 'ready' && t.mode !== 'scan';
      app.innerHTML = top + scanCard + '<section class="card"><div class="row" style="margin-bottom:6px"><h2 class="grow" style="margin:0">The questions</h2>'
        + '<span class="small muted">' + plural(rep.questions.length, 'question') + ' · ' + plural(totalMarks, 'mark') + '</span></div>'
        + rep.questions.map(q => adminQuestionPreview(q, t, rep.questions.length)).join('')
        + (editable && rep.questions.length < (t.maxQuestions || 40) ? '<div class="center" style="margin-top:10px"><button class="btn ghost" type="button" id="add-q">＋ Add a question from the ' + esc(bankName(t.subject)) + ' bank</button></div>' : '')
        + '</section>';
      app.querySelectorAll('[data-swap]').forEach(b => b.addEventListener('click', async () => {
        b.disabled = true; b.innerHTML = '<span class="spinner"></span>';
        try { openAdminTest(await adminCall('swap', { code: t.code, n: Number(b.getAttribute('data-swap')) })); toast('Question swapped.'); }
        catch (error) { toast(errorText(error), true); b.disabled = false; b.textContent = '🔁 Swap'; }
      }));
      app.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => openPicker(t, 'replace', Number(b.getAttribute('data-pick')))));
      const add = $('add-q');
      if (add) add.addEventListener('click', () => openPicker(t, 'add', 0));
      const edit = async (b, action, body, okText) => {
        b.disabled = true;
        try { openAdminTest(await adminCall(action, Object.assign({ code: t.code }, body))); toast(okText); }
        catch (error) { toast(errorText(error), true); b.disabled = false; }
      };
      app.querySelectorAll('[data-up]').forEach(b => b.addEventListener('click', () => { const n = Number(b.getAttribute('data-up')); edit(b, 'move', { n, to: n - 1 }, 'Moved up to Question ' + (n - 1) + '.'); }));
      app.querySelectorAll('[data-down]').forEach(b => b.addEventListener('click', () => { const n = Number(b.getAttribute('data-down')); edit(b, 'move', { n, to: n + 1 }, 'Moved down to Question ' + (n + 1) + '.'); }));
      app.querySelectorAll('[data-remove]').forEach(b => b.addEventListener('click', () => {
        const n = Number(b.getAttribute('data-remove'));
        if (!confirm('Take Question ' + n + ' out of the test?')) return;
        edit(b, 'remove', { n }, 'Question ' + n + ' removed.');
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
    const cl = $('copy-link');
    if (cl) cl.addEventListener('click', () => copy(t.link, 'Student link copied.'));
    $('edit-student').addEventListener('click', () => openStudentEditor(t));
    if ($('any-card')) wireScanAnyCard(t);
    const pp = $('print-paper');
    if (pp) pp.addEventListener('click', () => openPrintDialog(t, rep));
    if ($('scan-card') && t.mode !== 'scan') wireScanCard(t);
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
  function adminQuestionPreview(q, t, count) {
    const editable = t.status === 'ready' && t.mode !== 'scan';
    const tools = editable ? '<span class="aq-tools"><button class="btn ghost small" data-swap="' + q.n + '" title="Swap for another question on the same topic, at random">🔁 Swap</button>'
      + '<button class="btn small" data-pick="' + q.n + '" title="Choose the question to put here">📚 Choose from bank</button>'
      + '<button class="btn ghost small" data-up="' + q.n + '"' + (q.n === 1 ? ' disabled' : '') + ' aria-label="Move up">↑</button>'
      + '<button class="btn ghost small" data-down="' + q.n + '"' + (q.n === count ? ' disabled' : '') + ' aria-label="Move down">↓</button>'
      + '<button class="btn danger small" data-remove="' + q.n + '"' + (count <= 1 ? ' disabled' : '') + ' aria-label="Remove">🗑</button></span>' : '';
    return '<div class="admin-q" id="aq-' + q.n + '"><div class="qr-head"><span class="q-num" style="width:34px;height:34px;font-size:15px">' + q.n + '</span><span class="chip">' + esc(q.topic) + '</span>'
      + '<span class="chip">' + (q.kind === 'mcq' ? 'Options' : 'Written') + ' · ' + plural(q.marks, 'mark') + '</span><span class="small muted">' + esc(q.src === 'math' ? '/math' : '/cer') + ' · ' + esc(q.id) + '</span>'
      + (q.saved ? '<span class="chip" style="background:var(--good-bg);color:var(--good)">answered</span>' : '')
      + (q.level ? '<span class="chip">' + esc(q.level) + '</span>' : '')
      + '<span class="grow"></span>' + tools + '</div>'
      + (q.los.length ? '<div class="small muted">🎯 ' + q.los.map(o => esc(o.text)).join(' · ') + '</div>' : '')
      + '<div class="q-body" style="font-size:15px;margin-top:8px">' + blocksHtml(q.view) + (q.kind === 'mcq' ? '<ol class="small" style="padding-left:20px">' + q.view.options.map(o => '<li>' + esc(o.text) + '</li>').join('') + '</ol>' : '') + '</div>'
      + keyHtml(q) + '</div>';
  }
  function adminQuestionTools(q) {
    const r = q.result || {};
    return '<div class="mark-edit admin-tools" data-q="' + q.n + '">'
      + ((q.answer.inks || []).length ? '<button class="btn ghost small" data-ink="' + q.n + '">✏️ See the handwriting</button>' : '')
      + (q.answer.pages || []).map(p => '<button class="btn ghost small" data-scan-page="' + p + '" data-q="' + q.n + '">📄 See page ' + p + ' of the scan</button>').join('')
      + '<label class="small">Mark <input type="number" min="0" max="' + q.marks + '" step="0.5" value="' + (typeof r.score === 'number' ? r.score : '') + '" data-score="' + q.n + '"> / ' + q.marks + '</label>'
      + '<input type="text" maxlength="300" placeholder="Feedback (optional)" value="' + esc(r.feedback || '') + '" data-feedback="' + q.n + '">'
      + '<button class="btn small" data-set="' + q.n + '">Save mark</button>'
      + '<button class="btn ghost small" data-remark="' + q.n + '" title="Ask the marker again">↻ Re-mark</button>'
      + (r.by ? '<span class="small muted">' + ({ ai: 'Marked by Chung GPT', scan: 'Marked by Chung GPT from the scan', key: 'Marked by the answer key', teacher: 'Marked by the teacher', none: 'Not marked' }[r.by] || '') + '</span>' : '')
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
    $('remark-all').addEventListener('click', e => {
      if (t.mode === 'paper') {
        const rep = state.adminTest.report;
        const pending = rep.numbers.pending.slice();
        if (!pending.length) { toast('Everything is marked.'); return; }
        markFromScan(t, { only: pending });
        return;
      }
      run(e.currentTarget, 'remark', {}, 'Marked again.', { timeoutMs: 300000 });
    });
    app.querySelectorAll('[data-scan-page]').forEach(b => b.addEventListener('click', async () => {
      const page = Number(b.getAttribute('data-scan-page')), n = b.getAttribute('data-q');
      b.disabled = true;
      try {
        const data = await adminCall('scanImage', { code: t.code, page });
        $('ink-' + n).insertAdjacentHTML('beforeend', '<img alt="Scanned page ' + page + '" src="data:image/jpeg;base64,' + data.image + '">');
        b.textContent = '📄 Page ' + page + ' shown below';
      } catch (error) { toast(errorText(error), true); b.disabled = false; }
    }));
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
  // 📚 Choose a question from the bank (replace one, or add one)
  // ═══════════════════════════════════════════════════════════
  // Zhi Kai, 9 Dec 2026: "allow me to replace question by selecting from /math question
  // bank". The test's own bank (/math for Maths, /cer for Science), every level, with
  // search, level, topic and kind filters. Each row shows the question as the student
  // sees it and, for the teacher, the answer.
  const picker = { t: null, mode: 'replace', n: 0, level: '', topic: '', kind: '', q: '', offset: 0, rows: [], total: 0, topics: [], levels: {}, seq: 0, timer: null };
  function bankName(subject) { return subject === 'math' ? '/math' : '/cer'; }
  function openPicker(t, mode, n) {
    const rep = state.adminTest && state.adminTest.report;
    const q = mode === 'replace' && rep ? rep.questions[n - 1] : null;
    Object.assign(picker, { t, mode, n, level: t.level, topic: q ? q.topic : '', kind: '', q: '', offset: 0, rows: [], total: 0, topics: [], levels: {} });
    closePicker();
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.id = 'pick-bg';
    bg.innerHTML = '<div class="modal wide picker" role="dialog" aria-modal="true" aria-labelledby="pick-title">'
      + '<div class="row" style="margin-bottom:6px"><h2 class="grow" id="pick-title" style="margin:0">📚 Choose from the ' + esc(bankName(t.subject)) + ' question bank</h2>'
      + '<button class="icon-btn" type="button" id="pick-close" aria-label="Close">✕</button></div>'
      + '<p class="small muted" id="pick-what">' + (mode === 'replace' && q
        ? 'Replacing <b>Question ' + n + '</b> (' + esc(q.topic) + ' · ' + (q.kind === 'mcq' ? 'Options' : 'Written') + ' · ' + plural(q.marks, 'mark') + '). Pick any question below to put in its place.'
        : 'Adding a question to the end of the test. You can move it up afterwards.') + '</p>'
      + '<div class="pick-filters">'
      + '<input type="text" id="pick-q" placeholder="Search words, question id or objective…" autocomplete="off" aria-label="Search the bank">'
      + '<select id="pick-level" aria-label="Level"></select>'
      + '<select id="pick-topic" aria-label="Topic"></select>'
      + '<div class="seg" id="pick-kind">' + [['', 'All'], ['mcq', 'Options'], ['open', 'Written']].map(([v, l]) => '<button type="button" data-v="' + v + '" class="' + (picker.kind === v ? 'on' : '') + '">' + l + '</button>').join('') + '</div>'
      + '</div>'
      + '<div class="small muted" id="pick-count" style="margin:8px 0" aria-live="polite">Loading the bank…</div>'
      + '<div id="pick-list" class="pick-list"></div>'
      + '<div class="center" id="pick-more" style="margin-top:10px"></div>'
      + '</div>';
    document.body.appendChild(bg);
    document.body.style.overflow = 'hidden';
    bg.addEventListener('click', e => { if (e.target === bg) closePicker(); });
    $('pick-close').addEventListener('click', closePicker);
    document.addEventListener('keydown', pickerKeys);
    $('pick-q').addEventListener('input', () => {
      clearTimeout(picker.timer);
      picker.timer = setTimeout(() => { picker.q = $('pick-q').value.trim(); picker.offset = 0; loadPicker(); }, 320);
    });
    $('pick-level').addEventListener('change', () => { picker.level = $('pick-level').value; picker.topic = ''; picker.offset = 0; loadPicker(); });
    $('pick-topic').addEventListener('change', () => { picker.topic = $('pick-topic').value; picker.offset = 0; loadPicker(); });
    bg.querySelectorAll('#pick-kind [data-v]').forEach(b => b.addEventListener('click', () => {
      picker.kind = b.getAttribute('data-v'); picker.offset = 0;
      bg.querySelectorAll('#pick-kind [data-v]').forEach(x => x.classList.toggle('on', x === b));
      loadPicker();
    }));
    loadPicker();
    setTimeout(() => { const s = $('pick-q'); if (s && window.innerWidth > 700) s.focus(); }, 60);
  }
  function pickerKeys(e) { if (e.key === 'Escape') closePicker(); }
  function closePicker() {
    const bg = $('pick-bg');
    if (bg) bg.remove();
    document.body.style.overflow = '';
    document.removeEventListener('keydown', pickerKeys);
    clearTimeout(picker.timer);
  }
  function drawPickerFilters() {
    const levelSel = $('pick-level'), topicSel = $('pick-topic');
    if (!levelSel) return;
    const levels = (state.admin && state.admin.levels && state.admin.levels[picker.t.subject]) || ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'];
    const all = Object.values(picker.levels).reduce((s, n) => s + n, 0);
    levelSel.innerHTML = '<option value="">All levels' + (all ? ' (' + all + ')' : '') + '</option>'
      + levels.map(l => '<option value="' + l + '"' + (picker.level === l ? ' selected' : '') + '>' + l + (picker.levels[l] ? ' (' + picker.levels[l] + ')' : ' (0)') + (l === picker.t.level ? ' ★' : '') + '</option>').join('');
    topicSel.innerHTML = '<option value="">All topics</option>' + picker.topics.map(tp => '<option value="' + esc(tp.topic) + '"' + (picker.topic === tp.topic ? ' selected' : '') + '>' + esc(tp.topic) + ' (' + tp.count + ')</option>').join('')
      + (picker.topic && !picker.topics.some(tp => tp.topic === picker.topic) ? '<option value="' + esc(picker.topic) + '" selected>' + esc(picker.topic) + ' (0)</option>' : '');
  }
  async function loadPicker(more) {
    const seq = ++picker.seq;
    const list = $('pick-list');
    if (!list) return;
    if (!more) { list.innerHTML = '<div class="center muted small" style="padding:20px"><span class="spinner pick-spin"></span></div>'; $('pick-more').innerHTML = ''; }
    try {
      const data = await adminCall('browse', { code: picker.t.code, level: picker.level, topic: picker.topic, kind: picker.kind, q: picker.q, offset: picker.offset });
      if (seq !== picker.seq || !$('pick-list')) return;
      picker.total = data.total; picker.topics = data.topics; picker.levels = data.levels || {};
      picker.rows = more ? picker.rows.concat(data.rows) : data.rows;
      drawPickerFilters();
      drawPickerRows();
    } catch (error) {
      if (seq !== picker.seq || !$('pick-list')) return;
      list.innerHTML = '<p class="small" style="color:var(--bad);padding:12px">' + esc(errorText(error)) + '</p>';
      $('pick-count').textContent = '';
    }
  }
  function questionSnippet(view) {
    const words = (view.blocks || []).filter(b => b.t === 'text').map(b => (b.part ? b.part + ' ' : '') + b.text).join(' ').replace(/\s+/g, ' ').trim();
    return words.length > 220 ? words.slice(0, 217) + '…' : words || (view.title || '(a picture question)');
  }
  function drawPickerRows() {
    const list = $('pick-list');
    $('pick-count').innerHTML = picker.total ? '<b>' + picker.total + '</b> question' + (picker.total === 1 ? '' : 's') + ' match' + (picker.total === 1 ? 'es' : '')
      + (picker.rows.length < picker.total ? ' · showing ' + picker.rows.length : '') : 'No question matches. Try fewer words, another topic or All levels.';
    list.innerHTML = picker.rows.map((r, i) => {
      const firstImage = (r.view.blocks || []).find(b => b.t === 'image');
      const isCurrent = picker.mode === 'replace' && r.inTest === picker.n;
      return '<div class="pick-row' + (r.inTest ? ' used' : '') + '" data-i="' + i + '">'
        + '<div class="pick-main"><div class="qr-head" style="margin-bottom:4px"><span class="chip">' + esc(r.level) + '</span><span class="chip">' + esc(r.topic) + '</span>'
        + '<span class="chip">' + (r.kind === 'mcq' ? 'Options' : 'Written') + ' · ' + plural(r.marks, 'mark') + '</span>'
        + '<span class="small muted mono">' + esc(r.id) + '</span>'
        + (r.inTest ? '<span class="chip in-test">' + (isCurrent ? 'This question' : 'Already Q' + r.inTest) + '</span>' : '') + '</div>'
        + '<div class="pick-text">' + esc(questionSnippet(r.view)) + '</div>'
        + (r.los.length ? '<div class="small muted">🎯 ' + r.los.map(o => esc(o.text)).join(' · ') + '</div>' : '') + '</div>'
        + (firstImage ? '<img class="pick-thumb" src="' + esc(firstImage.url) + '" alt="" loading="lazy">' : '')
        + '<div class="pick-actions"><button class="btn ghost small" type="button" data-look="' + i + '">👁 Preview</button>'
        + '<button class="btn primary small" type="button" data-use="' + i + '"' + (r.inTest ? ' disabled' : '') + '>' + (picker.mode === 'replace' ? '⇄ Use this' : '＋ Add') + '</button></div>'
        + '<div class="pick-full hidden" id="pick-full-' + i + '"></div></div>';
    }).join('');
    list.querySelectorAll('[data-look]').forEach(b => b.addEventListener('click', () => {
      const i = Number(b.getAttribute('data-look')), r = picker.rows[i], box = $('pick-full-' + i);
      if (!box.innerHTML) box.innerHTML = '<div class="q-body" style="font-size:15px">' + blocksHtml(r.view)
        + (r.kind === 'mcq' ? '<ol class="small" style="padding-left:20px">' + r.view.options.map(o => '<li>' + esc(o.text) + '</li>').join('') + '</ol>' : '') + '</div>' + keyHtml(r);
      box.classList.toggle('hidden');
      b.textContent = box.classList.contains('hidden') ? '👁 Preview' : '🙈 Hide';
    }));
    list.querySelectorAll('[data-use]').forEach(b => b.addEventListener('click', () => usePicked(picker.rows[Number(b.getAttribute('data-use'))], b)));
    const more = $('pick-more');
    more.innerHTML = picker.rows.length < picker.total ? '<button class="btn ghost small" type="button" id="pick-more-btn">Show more (' + (picker.total - picker.rows.length) + ' left)</button>' : '';
    const mb = $('pick-more-btn');
    if (mb) mb.addEventListener('click', () => { mb.disabled = true; picker.offset = picker.rows.length; loadPicker(true); });
  }
  async function usePicked(row, button) {
    const t = picker.t;
    button.disabled = true; button.innerHTML = '<span class="spinner"></span>';
    try {
      const data = picker.mode === 'replace'
        ? await adminCall('replace', { code: t.code, n: picker.n, src: row.src, id: row.id })
        : await adminCall('add', { code: t.code, src: row.src, id: row.id });
      const n = picker.mode === 'replace' ? picker.n : data.report.questions.length;
      closePicker();
      openAdminTest(data);
      toast(picker.mode === 'replace' ? 'Question ' + n + ' replaced.' : 'Added as Question ' + n + '.');
      const el = $('aq-' + n);
      if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('flash'); }
    } catch (error) {
      toast(error.code === 'already-in-test' ? 'That question is already Question ' + ((error.problems || [])[0] || '?') + ' of this test.' : errorText(error), true);
      button.disabled = false; button.textContent = picker.mode === 'replace' ? '⇄ Use this' : '＋ Add';
    }
  }

  // ═══════════════════════════════════════════════════════════
  // 🖨 The printed worksheet (with the cover)
  // ═══════════════════════════════════════════════════════════
  // Zhi Kai, 9 Dec 2026: "allow me to export as worksheet with appropriate cover page. So
  // students can do the worksheet." The worksheet is laid out here, on A4 pages of a fixed
  // size inside a hidden frame, so this page knows which question is on which page; that
  // layout goes to the server, and a scan of the pages can then be marked question by
  // question. The cover is the CER cover (worksheet-cover.js, the Big M design) with the
  // test code; every page has the code, its page number and a QR code that opens the
  // scan-and-mark panel for this test on the teacher's phone.
  const MM = 96 / 25.4;
  const SHEET = { w: 210, h: 297, side: 13, top: 11, head: 17, foot: 9 };
  const COVER_KEY = 'polymath-test-cover-v1';
  const paperOpts = { cover: true, name: true, key: false, qr: true, space: 'normal', coverEdit: null };
  function savedCoverStyle() {
    try { return JSON.parse(localStorage.getItem(COVER_KEY) || 'null') || {}; } catch (e) { return {}; }
  }
  function coverOptions(t) {
    const subjectWord = t.subject === 'math' ? 'Mathematics' : 'Science';
    const base = {
      subject: t.subject, level: t.level, subheader: 'Diagnostic test', title: (t.level ? t.level.replace(/^P/, 'Primary ') + ' ' : '') + subjectWord,
      subtitle: (paperOpts.name && t.student && t.student.name ? 'For ' + t.student.name + ' · ' : '') + plural(t.count, 'question') + ' · ' + plural(t.totalMarks || 0, 'mark') + (t.minutes ? ' · ' + t.minutes + ' minutes' : ''),
      footer: 'Test code ' + t.show, header: 'Polymath Learning Centre', fields: true, score: true, nameLabel: 'Name', dateLabel: 'Date', scoreLabel: 'Score'
    };
    const style = savedCoverStyle();
    ['layout', 'scale', 'opacity', 'textureOpacity', 'facetOpacity', 'coverDesign'].forEach(k => { if (style[k] !== undefined) base[k] = style[k]; });
    return Object.assign(base, paperOpts.coverEdit && paperOpts.coverEdit.code === t.code ? paperOpts.coverEdit.value : {});
  }
  function openPrintDialog(t, rep) {
    t.totalMarks = rep.questions.reduce((s, q) => s + (Number(q.marks) || 0), 0);
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.id = 'print-bg';
    bg.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="print-title"><div class="row"><h2 class="grow" id="print-title" style="margin:0">🖨 Print the worksheet</h2>'
      + '<button class="icon-btn" type="button" id="print-close" aria-label="Close">✕</button></div>'
      + '<p class="small muted" style="margin:6px 0 14px">' + esc(t.student.name) + ' · ' + esc(t.level + ' ' + (t.subject === 'math' ? 'Maths' : 'Science')) + ' · ' + plural(t.count, 'question') + ' · ' + plural(t.totalMarks, 'mark')
      + '. A4, ready to photocopy. In the print window you can also choose <b>Save as PDF</b>.</p>'
      + '<label class="check"><input type="checkbox" id="po-cover"' + (paperOpts.cover ? ' checked' : '') + '><span>Cover page (the Polymath cover, with the test code)</span></label>'
      + '<div style="margin:-6px 0 12px 30px"><button class="btn ghost small" type="button" id="po-edit-cover">✏️ Edit the cover</button></div>'
      + '<label class="check"><input type="checkbox" id="po-name"' + (paperOpts.name ? ' checked' : '') + '><span>Print ' + esc(t.student.name.split(' ')[0]) + '\'s name on the cover (untick to photocopy for a class)</span></label>'
      + '<label class="check"><input type="checkbox" id="po-qr"' + (paperOpts.qr ? ' checked' : '') + '><span>QR code and page number on every page, for marking from a scan</span></label>'
      + '<div class="field" style="margin-bottom:var(--space-md)"><span style="display:block;font-weight:700;font-size:14px;margin-bottom:6px">Space for working</span><div class="seg" id="po-space">'
      + [['less', 'Less'], ['normal', 'Normal'], ['more', 'More']].map(([v, l]) => '<button type="button" data-v="' + v + '" class="' + (paperOpts.space === v ? 'on' : '') + '">' + l + '</button>').join('') + '</div></div>'
      + '<label class="check"><input type="checkbox" id="po-key"' + (paperOpts.key ? ' checked' : '') + '><span>Add the answer key at the back (teacher\'s copy: take those pages out before handing it over)</span></label>'
      + '<div class="row" style="margin-top:6px"><button class="btn primary big grow" type="button" id="po-go">🖨 Print / Save as PDF</button></div>'
      + '<p class="small muted" id="po-status" style="margin-top:10px" aria-live="polite"></p></div>';
    document.body.appendChild(bg);
    const close = () => bg.remove();
    bg.addEventListener('click', e => { if (e.target === bg) close(); });
    $('print-close').addEventListener('click', close);
    bg.querySelectorAll('#po-space [data-v]').forEach(b => b.addEventListener('click', () => {
      paperOpts.space = b.getAttribute('data-v');
      bg.querySelectorAll('#po-space [data-v]').forEach(x => x.classList.toggle('on', x === b));
    }));
    const read = () => { paperOpts.cover = $('po-cover').checked; paperOpts.name = $('po-name').checked; paperOpts.qr = $('po-qr').checked; paperOpts.key = $('po-key').checked; };
    $('po-edit-cover').addEventListener('click', async () => {
      read();
      if (!window.WorksheetCover || !window.WorksheetCover.edit) { toast('The cover editor is still loading. Try again in a moment.', true); return; }
      const value = await window.WorksheetCover.edit(coverOptions(t));
      if (!value) return;
      paperOpts.coverEdit = { code: t.code, value };
      const style = {};
      ['layout', 'scale', 'opacity', 'textureOpacity', 'facetOpacity', 'coverDesign'].forEach(k => { if (value[k] !== undefined) style[k] = value[k]; });
      try { localStorage.setItem(COVER_KEY, JSON.stringify(style)); } catch (e) { /* private mode */ }
      $('po-cover').checked = true;
      toast('Cover updated.');
    });
    $('po-go').addEventListener('click', async () => {
      read();
      const go = $('po-go');
      go.disabled = true; go.innerHTML = '<span class="spinner"></span> Laying out the pages…';
      try {
        const result = await printWorksheet(t, rep, status => { const s = $('po-status'); if (s) s.textContent = status; });
        close();
        toast('Worksheet ready: ' + plural(result.pages, 'page') + (result.keyPages ? ' + ' + plural(result.keyPages, 'answer key page') : '') + '.');
        if (state.adminTest && state.adminTest.test.code === t.code) {
          state.adminTest.test.paper = result.paper;
          const card = $('scan-card');
          if (card) { card.outerHTML = scanCardHtml(state.adminTest.test); wireScanCard(state.adminTest.test); }
        }
      } catch (error) {
        toast(error && error.code ? errorText(error) : 'The worksheet could not be laid out (' + (error && error.message || 'error') + ').', true);
        go.disabled = false; go.textContent = '🖨 Print / Save as PDF';
      }
    });
  }
  // QR codes (qrcodejs, the library /office and /schedule use), loaded the first time.
  let qrLib = null;
  function loadQrLib() {
    if (window.QRCode) return Promise.resolve(true);
    if (qrLib) return qrLib;
    qrLib = new Promise(resolve => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
      s.onload = () => resolve(!!window.QRCode);
      s.onerror = () => { qrLib = null; resolve(false); };
      document.head.appendChild(s);
      setTimeout(() => resolve(!!window.QRCode), 8000);
    });
    return qrLib;
  }
  function qrDataUrl(textValue) {
    if (!window.QRCode) return '';
    const holder = document.createElement('div');
    holder.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(holder);
    try {
      new window.QRCode(holder, { text: textValue, width: 160, height: 160, colorDark: '#000000', colorLight: '#ffffff', correctLevel: window.QRCode.CorrectLevel.M });
      const canvas = holder.querySelector('canvas');
      return canvas ? canvas.toDataURL('image/png') : ((holder.querySelector('img') || {}).src || '');
    } catch (e) { return ''; } finally { holder.remove(); }
  }
  // How tall the working space is for a written question, in mm.
  function workingMm(q) {
    const per = { less: 9, normal: 13, more: 18 }[paperOpts.space] || 13;
    const base = { less: 14, normal: 22, more: 30 }[paperOpts.space] || 22;
    return Math.min(120, base + per * Math.max(1, Number(q.marks) || 1));
  }
  // One question as printed: the question, then the answer space a printed paper has.
  function paperQuestionHtml(q) {
    let imgIndex = 0;
    let usedBoxes = 0;
    const parts = [];
    const boxes = q.view.boxes || [];
    for (const b of q.view.blocks || []) {
      if (b.t === 'text') parts.push('<p class="pq-text">' + (b.part ? '<b class="pq-part">(' + esc(String(b.part).replace(/[()]/g, '')) + ')</b> ' : '') + esc(b.text) + '</p>');
      else if (b.t === 'image') { imgIndex++; parts.push('<div class="pq-fig"><img src="' + esc(b.url) + '" alt=""></div>'); }
      else if (b.t === 'table') parts.push('<table class="pq-table">' + b.rows.map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</table>');
      else if (b.t === 'answer') {
        const box = boxes[usedBoxes++];
        if (box) parts.push(linesHtml(box, q));
      }
    }
    if (q.kind === 'mcq') {
      parts.push('<ol class="pq-options">' + q.view.options.map((o, i) => '<li><span class="pq-opt">(' + (i + 1) + ')</span> ' + esc(o.text)
        + (o.image ? '<br><img src="' + esc(o.image) + '" alt="">' : '') + '</li>').join('') + '</ol>');
      parts.push('<div class="pq-bracket">Ans: <span class="pq-br">(</span><span class="pq-blank"></span><span class="pq-br">)</span></div>');
    } else {
      // Written questions with no answer block of their own (maths): working, then the answer line.
      for (; usedBoxes < boxes.length; usedBoxes++) {
        const box = boxes[usedBoxes];
        if (q.src === 'math' || !box.part) {
          parts.push('<div class="pq-working" style="height:' + workingMm(q) + 'mm"><span>Working</span></div>');
          parts.push('<div class="pq-ans"><span>Ans:</span><span class="pq-ans-line"></span></div>');
        } else parts.push(linesHtml(box, q));
      }
    }
    return '<div class="pq" data-n="' + q.n + '"><div class="pq-head"><span class="pq-num">Question ' + q.n + '</span><span class="pq-marks">[' + plural(q.marks, 'mark') + ']</span></div>'
      + '<div class="pq-body">' + parts.join('') + '</div></div>';
  }
  function linesHtml(box, q) {
    const marks = Number(box.marks) || Number(q.marks) || 1;
    const lines = Math.min(10, Math.max(2, marks * ({ less: 1, normal: 2, more: 3 }[paperOpts.space] || 2)));
    return '<div class="pq-lines">' + (box.part ? '<span class="pq-lines-label">(' + esc(String(box.part).replace(/[()]/g, '')) + ')' + (box.marks ? ' [' + box.marks + ']' : '') + '</span>' : '')
      + Array.from({ length: lines }, () => '<div class="pq-line"></div>').join('') + '</div>';
  }
  function keyPageItem(q) {
    const k = q.key || {};
    const lines = [];
    if (q.kind === 'mcq') lines.push('Option ' + k.option + (q.view.options[k.option - 1] ? ': ' + q.view.options[k.option - 1].text : ''));
    else {
      if (k.model) lines.push(k.model);
      for (const c of k.cer || []) lines.push((c.part ? '(' + String(c.part).replace(/[()]/g, '') + ') ' : '') + ['claim', 'evidence', 'reasoning'].filter(x => c.cer && c.cer[x]).map(x => c.cer[x]).join(' '));
      if (k.guide) lines.push('Marking notes: ' + k.guide);
    }
    return '<div class="pk"><b>Q' + q.n + '</b> <span class="pk-marks">[' + q.marks + ']</span> <span class="pk-topic">' + esc(q.topic) + '</span><div class="pk-text">' + esc(lines.join('\n')) + '</div>'
      + (k.image ? '<img src="' + esc(k.image) + '" alt="">' : '') + '</div>';
  }
  const PAPER_CSS = `
@page{size:A4;margin:0}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff}
body{font-family:'Century Gothic',CenturyGothic,AppleGothic,Arial,sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet{position:relative;width:210mm;height:297mm;overflow:hidden;page-break-after:always;break-after:page;background:#fff}
.sheet:last-child{page-break-after:auto;break-after:auto}
.sheet.cover .wc-cover{height:297mm;min-height:297mm;width:210mm;break-after:auto;page-break-after:auto}
.cover-qr{position:absolute;right:11mm;bottom:20mm;width:27mm;text-align:center;font:600 7.5pt/1.25 Arial,sans-serif;color:#456;z-index:5;background:#fff;padding:1.5mm;border-radius:2mm}
.cover-qr img{width:24mm;height:24mm;display:block;margin:0 auto 1mm}
.page-head{position:absolute;left:13mm;right:13mm;top:11mm;height:15mm;display:flex;align-items:center;gap:4mm;border-bottom:.35mm solid #222;padding-bottom:2mm}
.page-head .ph-logo{height:11mm;width:auto}
.page-head .ph-title{flex:1;min-width:0;font-size:10pt;line-height:1.25}
.page-head .ph-title b{display:block;font-size:11.5pt}
.page-head .ph-name{font-size:9.5pt;white-space:nowrap}
.page-head .ph-name span{display:inline-block;width:42mm;border-bottom:.3mm solid #333;margin-left:1.5mm}
.page-head .ph-code{display:flex;align-items:center;gap:2mm;font:700 8.5pt/1.2 ui-monospace,Menlo,Consolas,monospace;text-align:right}
.page-head .ph-code img{width:14mm;height:14mm}
.page-foot{position:absolute;left:13mm;right:13mm;bottom:7mm;height:6mm;display:flex;justify-content:space-between;align-items:center;font-size:8pt;color:#555;border-top:.2mm solid #bbb;padding-top:1mm}
.page-body{position:absolute;left:13mm;right:13mm;top:30mm;bottom:15mm;overflow:hidden}
.marks-corner{position:absolute;width:6mm;height:6mm;border:1.2mm solid #000}
.mc-tl{left:4mm;top:4mm;border-right:0;border-bottom:0}.mc-tr{right:4mm;top:4mm;border-left:0;border-bottom:0}
.mc-bl{left:4mm;bottom:4mm;border-right:0;border-top:0}.mc-br{right:4mm;bottom:4mm;border-left:0;border-top:0}
.intro{border:.3mm solid #333;border-radius:2mm;padding:3mm 4mm;margin-bottom:4mm;font-size:10pt;line-height:1.45}
.intro b{font-size:11pt}
.intro ul{margin:1.5mm 0 0 5mm;padding:0}
.pq{padding:2.5mm 0 3.5mm;border-bottom:.25mm dashed #aaa}
.pq:last-child{border-bottom:0}
.pq-head{display:flex;align-items:baseline;gap:3mm;margin-bottom:1.5mm}
.pq-num{display:inline-block;font-weight:800;font-size:11pt;border:.4mm solid #111;border-radius:1.5mm;padding:.4mm 2.2mm}
.pq-marks{margin-left:auto;font-size:9.5pt;color:#333}
.pq-body{font-size:11pt;line-height:1.5}
.pq-text{margin:0 0 2mm;white-space:pre-wrap}
.pq-part{font-weight:800}
.pq-fig{margin:1mm 0 2.5mm}
.pq-fig img{max-width:100%;max-height:85mm;display:block}
.pq-table{border-collapse:collapse;margin:1mm 0 3mm;font-size:10pt}
.pq-table td{border:.25mm solid #555;padding:1mm 2.5mm}
.pq-options{list-style:none;margin:1mm 0 0;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:1.5mm 6mm}
.pq-options li{break-inside:avoid}
.pq-options img{max-height:30mm;max-width:100%}
.pq-opt{font-weight:700;margin-right:1mm}
.pq-bracket{text-align:right;margin-top:2mm;font-size:11pt;font-weight:700}
.pq-br{font-size:16pt;font-weight:400}
.pq-blank{display:inline-block;width:14mm}
.pq-working{position:relative;border:.25mm solid #999;border-radius:1.5mm;margin:1.5mm 0 2mm;background:repeating-linear-gradient(0deg,transparent 0,transparent 6.8mm,#ececec 6.8mm,#ececec 7mm)}
.pq-working span{position:absolute;left:2mm;top:1mm;font-size:8pt;color:#777}
.pq-ans{display:flex;justify-content:flex-end;align-items:flex-end;gap:2mm;font-weight:700;font-size:11pt}
.pq-ans-line{display:inline-block;width:62mm;border-bottom:.35mm solid #111;height:6mm}
.pq-lines{margin:1mm 0 2.5mm}
.pq-lines-label{font-size:9pt;font-weight:700;color:#333}
.pq-line{height:8mm;border-bottom:.25mm solid #888}
.key-title{font-size:15pt;font-weight:800;margin:0 0 1mm}
.key-sub{font-size:9.5pt;color:#555;margin:0 0 4mm}
.pk{padding:2mm 0;border-bottom:.2mm solid #ddd;font-size:10pt;break-inside:avoid}
.pk-marks{color:#555}.pk-topic{color:#777;font-size:8.5pt;margin-left:2mm}
.pk-text{white-space:pre-wrap;margin-top:.8mm}
.pk img{max-width:100%;max-height:70mm;display:block;margin-top:1mm}
.measure{position:absolute;left:0;top:0;visibility:hidden}
`;
  function paperHeadHtml(t, page, pages, qr) {
    return '<div class="marks-corner mc-tl"></div><div class="marks-corner mc-tr"></div><div class="marks-corner mc-bl"></div><div class="marks-corner mc-br"></div>'
      + '<div class="page-head"><img class="ph-logo" src="' + esc(LOGO) + '" alt="">'
      + '<div class="ph-title"><b>' + esc(t.level + ' ' + (t.subject === 'math' ? 'Mathematics' : 'Science')) + ' · Diagnostic test</b>Polymath Learning Centre</div>'
      + '<div class="ph-name">Name<span>' + (paperOpts.name ? '&nbsp;' + esc(t.student.name) : '') + '</span></div>'
      + '<div class="ph-code"><div>' + esc(t.show) + '<br>Page ' + page + ' of ' + pages + '</div>' + (qr ? '<img src="' + qr + '" alt="">' : '') + '</div></div>';
  }
  const LOGO = 'https://dl.dropboxusercontent.com/scl/fi/h40yjlyg8ldefwfaa3dib/polymath-logo-sticker.png?rlkey=o1ra4taqy79gt9t8u096v82zj';
  function waitImages(doc, ms) {
    const imgs = [...doc.images].filter(img => !img.complete);
    return Promise.race([
      Promise.all(imgs.map(img => new Promise(r => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); }))),
      new Promise(r => setTimeout(r, ms))
    ]);
  }
  // Lays the worksheet out in a hidden frame, saves the layout, and prints the frame.
  async function printWorksheet(t, rep, status) {
    const questions = rep.questions;
    status('Getting the pictures ready…');
    const wantQr = paperOpts.qr && await loadQrLib();
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0';
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    const coverCss = window.WorksheetCover && window.WorksheetCover.printStyles ? window.WorksheetCover.printStyles : '';
    doc.open();
    doc.write('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(t.student.name + ' · ' + t.level + ' ' + (t.subject === 'math' ? 'Maths' : 'Science') + ' diagnostic worksheet · ' + t.show)
      + '</title><style>' + coverCss + PAPER_CSS + '</style></head><body><div id="out"></div><div class="measure" id="measure"></div></body></html>');
    doc.close();
    const measure = doc.getElementById('measure');
    const bodyW = (SHEET.w - 2 * SHEET.side) * MM;
    const bodyH = (SHEET.h - 30 - 15) * MM;
    measure.style.width = bodyW + 'px';
    // The instructions box goes at the top of the first question page.
    const intro = '<div class="intro"><b>Instructions</b><ul>'
      + '<li>Answer all ' + plural(questions.length, 'question') + '. The marks for each question are shown in brackets [ ].</li>'
      + (questions.some(q => q.kind === 'mcq') ? '<li>For each question with options, write the number of the correct option (1, 2, 3 or 4) in the brackets ( ) provided.</li>' : '')
      + (questions.some(q => q.kind !== 'mcq') ? '<li>For the other questions, show your working clearly in the space provided and write your answer on the line.</li>' : '')
      + (t.minutes ? '<li>Time allowed: ' + t.minutes + ' minutes.</li>' : '')
      + '<li>Write neatly in pen or dark pencil so your work can be scanned.</li></ul>'
      + '<div style="margin-top:1.5mm">Total: <b>' + plural(t.totalMarks || questions.reduce((s, q) => s + q.marks, 0), 'mark') + '</b></div></div>';
    measure.innerHTML = intro + questions.map(paperQuestionHtml).join('');
    status('Loading the question pictures…');
    await waitImages(doc, 12000);
    const blocks = [...measure.children];
    const heights = blocks.map(el => el.getBoundingClientRect().height);
    // Flow the blocks onto pages; a question never splits. One taller than a page is
    // shrunk to fit its own page.
    const pages = [];
    let cur = { html: [], ns: [], used: 0 };
    blocks.forEach((el, i) => {
      const h = heights[i];
      const n = Number(el.getAttribute('data-n')) || 0;
      if (cur.used > 0 && cur.used + h > bodyH) { pages.push(cur); cur = { html: [], ns: [], used: 0 }; }
      let html = el.outerHTML;
      if (h > bodyH) html = '<div style="zoom:' + (bodyH / h).toFixed(3) + '">' + html + '</div>';
      cur.html.push(html);
      if (n) cur.ns.push(n);
      cur.used += Math.min(h, bodyH);
    });
    if (cur.html.length) pages.push(cur);
    // An instructions page with nothing else on it joins the next page's flow only when
    // it fits; otherwise it stays (it carries no questions).
    const cover = !!paperOpts.cover;
    const total = pages.length + (cover ? 1 : 0);
    const layout = (cover ? [[]] : []).concat(pages.map(p => p.ns));
    status('Saving the page layout…');
    const saved = await adminCall('paper', { code: t.code, pages: layout, cover, named: !!paperOpts.name });
    const qrFor = page => (wantQr ? qrDataUrl(PAGE_URL + '#scan=' + t.show + '&p=' + page) : '');
    const sheets = [];
    if (cover) {
      const coverHtml = window.WorksheetCover && window.WorksheetCover.render
        ? window.WorksheetCover.render(coverOptions(t))
        : '<div style="padding:40mm 20mm;text-align:center"><img src="' + esc(LOGO) + '" style="width:40mm" alt=""><h1>' + esc(t.level + ' ' + (t.subject === 'math' ? 'Mathematics' : 'Science')) + '</h1><p>Diagnostic test · ' + esc(t.show) + '</p></div>';
      const q1 = qrFor(1);
      sheets.push('<div class="sheet cover">' + coverHtml + (q1 ? '<div class="cover-qr"><img src="' + q1 + '" alt="">Teacher: scan to mark<br>' + esc(t.show) + '</div>' : '') + '</div>');
    }
    pages.forEach((p, i) => {
      const page = i + 1 + (cover ? 1 : 0);
      sheets.push('<div class="sheet">' + paperHeadHtml(t, page, total, qrFor(page)) + '<div class="page-body">' + p.html.join('') + '</div>'
        + '<div class="page-foot"><span>Polymath Learning Centre · polymathlc.com.sg</span><span>' + esc(t.show) + ' · Page ' + page + ' of ' + total + '</span></div></div>');
    });
    // The answer key, after the worksheet, never in the layout (it is not scanned).
    let keyPages = 0;
    if (paperOpts.key) {
      measure.innerHTML = '<div><p class="key-title">Answer key · ' + esc(t.show) + '</p><p class="key-sub">Teacher\'s copy: ' + esc(t.student.name) + ' · ' + esc(t.level + ' ' + (t.subject === 'math' ? 'Maths' : 'Science')) + '</p></div>'
        + questions.map(keyPageItem).join('');
      await waitImages(doc, 8000);
      const kb = [...measure.children];
      const kh = kb.map(el => el.getBoundingClientRect().height);
      const kp = [];
      let c = { html: [], used: 0 };
      kb.forEach((el, i) => {
        if (c.used > 0 && c.used + kh[i] > bodyH) { kp.push(c); c = { html: [], used: 0 }; }
        c.html.push(el.outerHTML); c.used += kh[i];
      });
      if (c.html.length) kp.push(c);
      keyPages = kp.length;
      kp.forEach((p, i) => sheets.push('<div class="sheet"><div class="page-head"><img class="ph-logo" src="' + esc(LOGO) + '" alt=""><div class="ph-title"><b>Answer key · not for the student</b>' + esc(t.show) + '</div></div>'
        + '<div class="page-body">' + p.html.join('') + '</div><div class="page-foot"><span>Polymath Learning Centre · teacher\'s copy</span><span>Answer key ' + (i + 1) + ' of ' + kp.length + '</span></div></div>'));
    }
    measure.remove();
    doc.getElementById('out').innerHTML = sheets.join('');
    status('Opening the print window…');
    await waitImages(doc, 10000);
    await new Promise(r => setTimeout(r, 250));
    const win = frame.contentWindow;
    const cleanup = () => setTimeout(() => frame.remove(), 1500);
    win.addEventListener('afterprint', cleanup, { once: true });
    setTimeout(() => { if (document.body.contains(frame)) frame.remove(); }, 10 * 60000);
    win.focus();
    if (!window.__polymathNoPrint) win.print(); else window.__polymathLastPaper = { html: doc.documentElement.outerHTML, layout };
    return { pages: total, keyPages, paper: saved.paper };
  }

  // ═══════════════════════════════════════════════════════════
  // 📷 Mark the worksheet from a scan
  // ═══════════════════════════════════════════════════════════
  // Any scan app will do: a PDF of the pages, or photos. Each page goes up as a JPEG
  // (shrunk to fit), then the questions are marked a few at a time, then the report is
  // written, exactly as for a test done on the screen.
  const SCAN_MAX_SIDE = 1700;
  const SCAN_MAX_CHARS = 740000;
  const PDFJS_VER = '4.10.38';
  const PDFJS = [
    { lib: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@' + PDFJS_VER + '/build/pdf.min.mjs', worker: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@' + PDFJS_VER + '/build/pdf.worker.min.mjs' },
    { lib: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/' + PDFJS_VER + '/pdf.min.mjs', worker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/' + PDFJS_VER + '/pdf.worker.min.mjs' }
  ];
  let pdfjs = null;
  async function loadPdfJs() {
    if (pdfjs) return pdfjs;
    for (const src of PDFJS) {
      try {
        const mod = await import(src.lib);
        mod.GlobalWorkerOptions.workerSrc = src.worker;
        pdfjs = mod;
        return mod;
      } catch (e) { /* the next mirror */ }
    }
    throw Object.assign(new Error('pdf'), { code: 'pdf-reader' });
  }
  function canvasJpeg(canvas) {
    let q = 0.82, data = canvas.toDataURL('image/jpeg', q);
    while (data.length > SCAN_MAX_CHARS + 23 && q > 0.35) { q -= 0.1; data = canvas.toDataURL('image/jpeg', q); }
    if (data.length > SCAN_MAX_CHARS + 23) {
      const smaller = document.createElement('canvas');
      smaller.width = Math.round(canvas.width * 0.75); smaller.height = Math.round(canvas.height * 0.75);
      const ctx = smaller.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, smaller.width, smaller.height);
      ctx.drawImage(canvas, 0, 0, smaller.width, smaller.height);
      return canvasJpeg(smaller);
    }
    return data;
  }
  function fitCanvas(source, w, h) {
    const scale = Math.min(1, SCAN_MAX_SIDE / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(source, 0, 0, c.width, c.height);
    return c;
  }
  async function imageFileToJpeg(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('image')); i.src = url; });
      return canvasJpeg(fitCanvas(img, img.naturalWidth, img.naturalHeight));
    } finally { URL.revokeObjectURL(url); }
  }
  async function pdfFileToJpegs(file, progress) {
    const lib = await loadPdfJs();
    const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const out = [];
    for (let p = 1; p <= pdf.numPages && p <= 60; p++) {
      progress('Reading page ' + p + ' of ' + pdf.numPages + ' of the PDF…');
      const page = await pdf.getPage(p);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: SCAN_MAX_SIDE / Math.max(base.width, base.height) });
      const c = document.createElement('canvas');
      c.width = Math.round(viewport.width); c.height = Math.round(viewport.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      out.push(canvasJpeg(c));
    }
    return out;
  }
  function scanCardHtml(t) {
    const p = t.paper;
    if (!p) {
      return '<section class="card no-print" id="scan-card"><h2>📷 Mark a printed worksheet</h2><p class="small muted">Print the worksheet first (🖨 above). Each page then carries a QR code and its page number, '
        + 'so after the student has done it you can scan the pages here (any scan app, a PDF or photos) and the marks, the topic table and the report are done for you.</p></section>';
    }
    const scans = p.scans || [];
    const pageCount = p.pages.length;
    const missing = [];
    for (let i = 1; i <= pageCount; i++) if (!scans.includes(i) && !(p.cover && i === 1)) missing.push(i);
    const marked = t.status === 'done' && t.mode === 'paper';
    return '<section class="card no-print" id="scan-card"><h2>📷 Mark the printed worksheet</h2>'
      + '<p class="small">Printed ' + esc(fmtMoment(p.printedAtMs)) + ': ' + plural(pageCount, 'page') + (p.cover ? ' (cover + ' + (pageCount - 1) + ')' : '') + '. '
      + (scans.length ? 'Scanned: page' + (scans.length === 1 ? ' ' : 's ') + scans.join(', ') + '.' : 'No pages scanned yet.')
      + (missing.length && scans.length ? ' <span style="color:var(--mid)">Still to scan: ' + missing.join(', ') + '.</span>' : '') + '</p>'
      + (!p.upToDate ? '<p class="small" style="color:var(--bad)">The questions changed after this was printed. Print the worksheet again before scanning.</p>' : '')
      + (marked ? '<p class="small" style="color:var(--good)">✓ Marked from the scan ' + esc(fmtMoment(p.markedAtMs)) + '.</p>' : '')
      + '<div class="row" style="margin-top:10px">'
      + '<label class="btn primary small"' + (!p.upToDate ? ' style="pointer-events:none;opacity:.5"' : '') + '>📄 Choose the scan (PDF or photos)<input type="file" id="scan-files" accept="application/pdf,image/*" multiple hidden></label>'
      + '<label class="btn ghost small"' + (!p.upToDate ? ' style="pointer-events:none;opacity:.5"' : '') + '>📸 Take photos<input type="file" id="scan-camera" accept="image/*" capture="environment" multiple hidden></label>'
      + (scans.length && p.upToDate ? '<button class="btn small" type="button" id="scan-mark">✨ ' + (marked ? 'Mark again from the scan' : 'Mark from the scan') + '</button>' : '')
      + (scans.length ? '<button class="btn ghost small" type="button" id="scan-clear">🗑 Clear the scans</button>' : '')
      + '</div>'
      + '<label class="check small" style="margin:10px 0 0"><input type="checkbox" id="scan-auto" checked><span>Mark as soon as the pages are up</span></label>'
      + '<p class="small muted">Scan every page in order, cover included or not. The pages are matched by their order; if you send only some, you will be asked which page the first one is.</p>'
      + '<div id="scan-thumbs" class="scan-thumbs"></div>'
      + '<div id="scan-progress" class="hidden"><div class="bar"><i id="scan-bar" style="width:0%"></i></div><p class="small" id="scan-status" aria-live="polite" style="margin-top:6px"></p></div>'
      + '</section>';
  }
  function wireScanCard(t) {
    const files = $('scan-files'), camera = $('scan-camera');
    const take = input => input && input.addEventListener('change', () => { const list = [...input.files]; input.value = ''; if (list.length) uploadScan(t, list); });
    take(files); take(camera);
    const mark = $('scan-mark');
    if (mark) mark.addEventListener('click', () => markFromScan(t));
    const clear = $('scan-clear');
    if (clear) clear.addEventListener('click', async () => {
      if (!confirm('Remove the scanned pages of this worksheet? The marks stay until you mark again.')) return;
      clear.disabled = true;
      try { openAdminTest(await adminCall('scanClear', { code: t.code })); toast('Scans cleared.'); } catch (error) { toast(errorText(error), true); clear.disabled = false; }
    });
  }
  function scanStatus(text, pct) {
    const box = $('scan-progress');
    if (!box) return;
    box.classList.remove('hidden');
    $('scan-status').textContent = text;
    if (typeof pct === 'number') $('scan-bar').style.width = Math.max(2, Math.min(100, pct)) + '%';
  }
  async function uploadScan(t, list) {
    const p = t.paper;
    const auto = $('scan-auto') ? $('scan-auto').checked : true;
    const buttons = document.querySelectorAll('#scan-card .btn');
    buttons.forEach(b => { b.disabled = true; });
    try {
      // Every file → JPEG pages, in the order chosen (a PDF gives all its pages).
      const sorted = list.slice().sort((a, b) => (a.lastModified - b.lastModified) || a.name.localeCompare(b.name, undefined, { numeric: true }));
      const ordered = list.length > 1 && list.every(f => /^image\//.test(f.type)) ? sorted : list;
      const images = [];
      for (const [i, file] of ordered.entries()) {
        if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) images.push(...await pdfFileToJpegs(file, s => scanStatus(s, 5)));
        else { scanStatus('Preparing photo ' + (i + 1) + ' of ' + ordered.length + '…', 5); images.push(await imageFileToJpeg(file)); }
      }
      if (!images.length) throw new Error('no pages');
      const pageCount = p.pages.length;
      let first = 1;
      if (images.length === pageCount) first = 1;
      else if (p.cover && images.length === pageCount - 1) first = 2;
      else {
        const answer = prompt('The worksheet has ' + pageCount + ' pages' + (p.cover ? ' (page 1 is the cover)' : '') + ' and you chose ' + images.length + '. Which page number is the first one you chose?', p.cover ? '2' : '1');
        if (answer === null) { scanStatus('Nothing was uploaded.', 0); return; }
        first = Math.max(1, Math.min(pageCount, Math.floor(Number(answer)) || 1));
      }
      if (first + images.length - 1 > pageCount) throw Object.assign(new Error('pages'), { code: 'too-many-pages' });
      const thumbs = $('scan-thumbs');
      if (thumbs) thumbs.innerHTML = images.map((src, i) => '<figure><img src="' + src + '" alt="Scanned page ' + (first + i) + '"><figcaption>Page ' + (first + i) + '</figcaption></figure>').join('');
      for (let i = 0; i < images.length; i++) {
        scanStatus('Uploading page ' + (first + i) + ' (' + (i + 1) + ' of ' + images.length + ')…', 10 + 40 * (i / images.length));
        const data = await adminCall('scanPage', { code: t.code, page: first + i, image: images[i].replace(/^data:image\/jpeg;base64,/, '') });
        p.scans = data.scans;
      }
      scanStatus('All ' + plural(images.length, 'page') + ' are up.', 50);
      if (auto) await markFromScan(t, { from: 50 });
      else { openAdminTest(await adminCall('get', { code: t.code })); toast('Scan uploaded. Press ✨ Mark from the scan when ready.'); }
    } catch (error) {
      scanStatus(error.code === 'too-many-pages' ? 'There are more pictures than pages on the worksheet. Check the page number of the first one.' : error.code === 'pdf-reader' ? 'The PDF reader did not load. Try photos instead, or try again.' : errorText(error), 0);
      toast(error.code ? errorText(error) : 'The scan could not be read.', true);
      buttons.forEach(b => { b.disabled = false; });
    }
  }
  async function markFromScan(t, { from = 0, only = null } = {}) {
    const rep = state.adminTest && state.adminTest.report;
    const count = rep ? rep.questions.length : t.count;
    const ns = only || Array.from({ length: count }, (_, i) => i + 1);
    const batch = t.scanBatch || 6;
    document.querySelectorAll('#scan-card .btn, #remark-all').forEach(b => { b.disabled = true; });
    try {
      // The cover first: the name written on it, when the worksheet was printed without one.
      if (!only && t.paper && t.paper.cover && (t.paper.scans || []).includes(1)) {
        scanStatus('Reading the cover…', from + 2);
        try { await adminCall('scanCover', { code: t.code }, { timeoutMs: 120000 }); } catch (e) { /* the marks still come */ }
      }
      for (let i = 0; i < ns.length; i += batch) {
        const chunk = ns.slice(i, i + batch);
        scanStatus('Chung GPT is marking question' + (chunk.length > 1 ? 's ' + chunk[0] + '–' + chunk[chunk.length - 1] : ' ' + chunk[0]) + ' of ' + count + '…', from + (95 - from) * (i / ns.length));
        await adminCall('scanMark', { code: t.code, ns: chunk }, { timeoutMs: 240000 });
      }
      scanStatus('Writing the report…', 96);
      const data = await adminCall('scanFinish', { code: t.code }, { timeoutMs: 120000 });
      openAdminTest(data);
      const pending = data.report.numbers.pending.length;
      toast(pending ? 'Marked. ' + plural(pending, 'question') + ' could not be read: mark ' + (pending === 1 ? 'it' : 'them') + ' by hand below.' : 'Marked from the scan. The report is ready.', !!pending);
    } catch (error) {
      scanStatus(errorText(error), 0);
      toast(errorText(error), true);
      document.querySelectorAll('#scan-card .btn, #remark-all').forEach(b => { b.disabled = false; });
    }
  }

  // ═══════════════════════════════════════════════════════════
  // 🔬 The analysis (on every report)
  // ═══════════════════════════════════════════════════════════
  // Zhi Kai, 9 Dec 2026: "summarise everything under topics and learning objective and
  // give a very impressive table and analysis". Score tiles, then every topic with its
  // learning objectives under it (marks, bar, band and Chung GPT's note), the kinds of
  // mistakes and the marks each cost, the patterns, where the child stands, and a plan.
  const ERROR_ICONS = { concept: '🧠', method: '🧩', careless: '✏️', incomplete: '⏳', misread: '👀', blank: '⬜', other: '•' };
  function pctText(p) { return p === null || p === undefined ? '–' : p + '%'; }
  function bar(row, wide) {
    return row.pct === null || row.pct === undefined ? '' : '<div class="meter' + (wide ? ' wide' : '') + '"><i class="' + row.band + '" style="width:' + Math.max(3, row.pct) + '%"></i></div>';
  }
  // Each objective goes under the topic it shares most questions with.
  function objectivesByTopic(nums) {
    const out = new Map(nums.topics.map(t => [t.topic, []]));
    for (const o of nums.objectives) {
      let best = null, overlap = 0;
      for (const t of nums.topics) {
        const k = o.questions.filter(n => t.questions.includes(n)).length;
        if (k > overlap) { overlap = k; best = t.topic; }
      }
      if (best) out.get(best).push(o);
    }
    return out;
  }
  function statTiles(rep) {
    const nums = rep.numbers;
    const secure = nums.objectives.filter(o => o.band === 'strong').length;
    const strongTopics = nums.topics.filter(t => t.band === 'strong').length;
    const careless = (rep.errors || []).filter(e => e.type === 'careless').reduce((s, e) => s + e.lost, 0);
    const tiles = [
      ['🎯', pctText(nums.pct), 'overall score', nums.band],
      ['✅', (nums.counts.correct || 0) + ' / ' + nums.marked, 'questions fully right', ''],
      ['📚', strongTopics + ' / ' + nums.topics.length, 'topics strong', ''],
      ['🧭', secure + ' / ' + nums.objectives.length, 'learning objectives secure', ''],
      ['✏️', fmtMark(careless), 'marks lost to careless slips', careless ? 'developing' : 'strong']
    ];
    return '<div class="stat-tiles">' + tiles.map(([icon, big, small, band]) => '<div class="stat-tile' + (band ? ' ' + band : '') + '"><span class="st-icon">' + icon + '</span><b>' + esc(big) + '</b><span>' + esc(small) + '</span></div>').join('') + '</div>';
  }
  function breakdownHtml(rep) {
    const nums = rep.numbers, a = rep.analysis || {};
    const topicNote = new Map((a.topics || []).map(t => [t.topic, t.note]));
    const objNote = new Map((a.objectives || []).map(o => [o.id, o.note]));
    const grouped = objectivesByTopic(nums);
    const rows = nums.topics.map(t => {
      const objs = grouped.get(t.topic) || [];
      return '<tbody class="bd-topic"><tr class="bd-head"><td><b>' + esc(t.topic) + '</b>' + bar(t, true) + (topicNote.get(t.topic) ? '<div class="bd-note">💬 ' + esc(topicNote.get(t.topic)) + '</div>' : '') + '</td>'
        + '<td class="num">' + t.questions.map(n => 'Q' + n).join(', ') + '</td><td class="num"><b>' + fmtMark(t.got) + ' / ' + fmtMark(t.total) + '</b></td><td class="num"><b>' + pctText(t.pct) + '</b></td><td>' + bandChip(t.band) + '</td></tr>'
        + objs.map(o => '<tr class="bd-obj"><td><span class="bd-branch">└</span>' + esc(o.text.charAt(0).toUpperCase() + o.text.slice(1))
          + (/^(P\d|[a-z]+-)/.test(o.id) && !/^topic:/.test(o.id) ? '<span class="obj-topic">' + esc(o.id) + '</span>' : '')
          + (objNote.get(o.id) ? '<div class="bd-note">' + esc(objNote.get(o.id)) + '</div>' : '') + bar(o) + '</td>'
          + '<td class="num">' + o.questions.map(n => 'Q' + n).join(', ') + '</td><td class="num">' + fmtMark(o.got) + ' / ' + fmtMark(o.total) + '</td><td class="num">' + pctText(o.pct) + '</td><td>' + bandChip(o.band) + '</td></tr>').join('')
        + '</tbody>';
    }).join('');
    return '<section class="card"><h2>🎯 Learning objectives, topic by topic</h2><p class="small muted">Every question is filed under its topic and the MOE syllabus learning objective it tests. '
      + 'Strong: 75% and above · Developing: 50% to 74% · Needs work: below 50%.</p>'
      + '<div class="table-scroll"><table class="marks breakdown"><thead><tr><th>Topic / learning objective</th><th class="num">Questions</th><th class="num">Marks</th><th class="num">%</th><th>Band</th></tr></thead>'
      + rows + '<tbody><tr class="total"><td>Total</td><td class="num">' + nums.marked + ' marked</td><td class="num">' + fmtMark(nums.got) + ' / ' + fmtMark(nums.total) + '</td><td class="num">' + pctText(nums.pct) + '</td><td>' + bandChip(nums.band) + '</td></tr></tbody></table></div></section>';
  }
  function mistakesHtml(rep) {
    const errors = rep.errors || [];
    const a = rep.analysis || {};
    const lostAll = errors.reduce((s, e) => s + e.lost, 0) || 1;
    const left = '<section class="card"><h2>⚠️ Where the marks went</h2>' + (errors.length
      ? '<div class="err-bars">' + errors.map(e => '<div class="err-row"><div class="err-label">' + (ERROR_ICONS[e.type] || '•') + ' ' + esc(e.label) + '<span class="small muted"> · ' + e.questions.map(n => 'Q' + n).join(', ') + '</span></div>'
        + '<div class="err-track"><i class="err-' + esc(e.type) + '" style="width:' + Math.max(4, Math.round(100 * e.lost / lostAll)) + '%"></i></div><b class="err-lost">−' + fmtMark(e.lost) + '</b></div>').join('') + '</div>'
      : '<p class="muted">No marks lost. Excellent work!</p>') + '</section>';
    const right = '<section class="card"><h2>🔍 Patterns</h2>' + ((a.patterns || []).length ? '<ul class="list-plain">' + a.patterns.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul>' : '<p class="muted">Patterns show up once a few questions are marked.</p>')
      + (a.readiness ? '<p class="readiness"><b>Where ' + esc(rep.student.name.split(' ')[0] || 'the child') + ' stands:</b> ' + esc(a.readiness) + '</p>' : '') + '</section>';
    return '<div class="two-col">' + left + right + '</div>';
  }
  function planHtml(rep) {
    const plan = (rep.analysis && rep.analysis.plan) || [];
    if (!plan.length) return '';
    return '<section class="card"><h2>📅 Study plan</h2><div class="table-scroll"><table class="marks plan"><thead><tr><th>When</th><th>Focus</th><th>How</th></tr></thead><tbody>'
      + plan.map(p => '<tr><td class="nowrap"><b>' + esc(p.weeks) + '</b></td><td><b>' + esc(p.focus) + '</b></td><td>' + esc(p.how) + '</td></tr>').join('') + '</tbody></table></div></section>';
  }

  // ═══════════════════════════════════════════════════════════
  // 📷 Scan any work (a new admin tab)
  // ═══════════════════════════════════════════════════════════
  // The teacher scans a pupil's work (cover page first if there is one): a school paper,
  // a worksheet, an exercise book. Chung GPT reads each page (the name and level from
  // the cover, every question with the pupil's answer), works out and marks every
  // question, and the report is written. Name and level are filled in from the scan
  // unless the teacher typed them.
  const scanForm = { subject: 'auto', name: '', level: '', parentEmail: '', bookingCode: '' };
  function drawScanAny() {
    const A = state.admin;
    const bookingOptions = '<option value="">No booking</option>' + A.bookings.map(b => '<option value="' + esc(b.code) + '"' + (scanForm.bookingCode === b.code ? ' selected' : '') + '>'
      + esc(b.child + ' · ' + b.level + ' ' + b.subject + (b.date ? ' · ' + b.date : '')) + '</option>').join('');
    $('admin-body').innerHTML = '<div class="two-col" style="align-items:start">'
      + '<section class="card" id="any-form"><h2>📷 Scan any work</h2>'
      + '<p class="small muted" style="margin-bottom:var(--space-md)">A school paper, a worksheet, an exercise book: Maths or Science, P1 to P6. Scan the cover too. '
      + 'Chung GPT reads the name and level off the cover, finds every question, works it out, marks the working and writes the report by topic and learning objective.</p>'
      + '<div class="field"><span style="display:block;font-weight:700;font-size:14px;margin-bottom:6px">Subject</span><div class="seg" id="any-subject">'
      + [['auto', '✨ Read from the scan'], ['math', '➗ Maths'], ['science', '🔬 Science']].map(([v, l]) => '<button type="button" data-v="' + v + '" class="' + (scanForm.subject === v ? 'on' : '') + '">' + l + '</button>').join('') + '</div></div>'
      + '<div class="grid2" style="margin-top:var(--space-md)"><label class="field"><span>Student\'s name</span><input id="any-name" type="text" maxlength="60" value="' + esc(scanForm.name) + '" placeholder="Blank: read from the cover"></label>'
      + '<label class="field"><span>Level</span><select id="any-level"><option value="">✨ Read from the scan</option>' + ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'].map(l => '<option' + (scanForm.level === l ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label></div>'
      + '<label class="field"><span>/diagnostic booking (optional)</span><select id="any-booking">' + bookingOptions + '</select></label>'
      + '<label class="field"><span>Parent\'s email (optional)</span><input id="any-email" type="email" maxlength="120" value="' + esc(scanForm.parentEmail) + '" placeholder="For emailing the report"></label>'
      + '<div class="row"><label class="btn primary big grow">📄 Choose the scan (PDF or photos)<input type="file" id="any-files" accept="application/pdf,image/*" multiple hidden></label>'
      + '<label class="btn ghost big">📸 Take photos<input type="file" id="any-camera" accept="image/*" capture="environment" multiple hidden></label></div>'
      + '<p class="small muted" style="margin-top:8px">Pages are read in the order chosen. Photos: one page per photo, flat and in good light.</p></section>'
      + '<section class="card" id="any-live"><h2>What happens</h2><ol class="any-steps">'
      + '<li data-step="1"><b>Upload</b><span>Each page is shrunk to a sharp JPEG and sent up.</span></li>'
      + '<li data-step="2"><b>Read</b><span>Chung GPT reads every page: the cover (name, level, school, class) and every question with the pupil\'s answer.</span></li>'
      + '<li data-step="3"><b>Mark</b><span>Each question is worked out, then the pupil\'s answer and working are marked, with method marks, and filed under its MOE learning objective.</span></li>'
      + '<li data-step="4"><b>Analyse</b><span>Topic and learning objective tables, where the marks went, the patterns and a study plan.</span></li></ol>'
      + '<div id="any-pages" class="any-pages"></div><div id="any-progress" class="hidden"><div class="bar"><i id="any-bar" style="width:0%"></i></div><p class="small" id="any-status" aria-live="polite" style="margin-top:6px"></p></div></section></div>';
    const read = () => { scanForm.name = $('any-name').value.trim(); scanForm.level = $('any-level').value; scanForm.parentEmail = $('any-email').value.trim(); scanForm.bookingCode = $('any-booking').value; };
    document.querySelectorAll('#any-subject [data-v]').forEach(b => b.addEventListener('click', () => {
      scanForm.subject = b.getAttribute('data-v');
      document.querySelectorAll('#any-subject [data-v]').forEach(x => x.classList.toggle('on', x === b));
    }));
    $('any-booking').addEventListener('change', () => {
      read();
      const b = A.bookings.find(x => x.code === scanForm.bookingCode);
      if (b) {
        scanForm.name = scanForm.name || b.child || '';
        scanForm.parentEmail = scanForm.parentEmail || b.email || '';
        scanForm.subject = /sci/i.test(b.subject) ? 'science' : 'math';
      }
      drawScanAny();
    });
    const take = input => input.addEventListener('change', () => { const list = [...input.files]; input.value = ''; if (list.length) { read(); runScanAny(list); } });
    take($('any-files')); take($('any-camera'));
  }
  function anyStep(n, state2) {
    document.querySelectorAll('.any-steps li').forEach(li => {
      const k = Number(li.getAttribute('data-step'));
      li.classList.toggle('done', k < n || (k === n && state2 === 'done'));
      li.classList.toggle('now', k === n && state2 !== 'done');
    });
  }
  function anyStatus(text, pct) {
    const box = $('any-progress');
    if (!box) return;
    box.classList.remove('hidden');
    $('any-status').textContent = text;
    if (typeof pct === 'number') $('any-bar').style.width = Math.max(2, Math.min(100, pct)) + '%';
  }
  async function filesToPages(list, status) {
    const images = [];
    for (const [i, file] of list.entries()) {
      if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) images.push(...await pdfFileToJpegs(file, s => status(s)));
      else { status('Preparing photo ' + (i + 1) + ' of ' + list.length + '…'); images.push(await imageFileToJpeg(file)); }
    }
    return images;
  }
  async function runScanAny(list, existing) {
    document.querySelectorAll('#any-form .btn, #any-form input, #any-form select').forEach(el => { el.disabled = true; });
    let t = existing || null;
    try {
      anyStep(1);
      const images = await filesToPages(list, s => anyStatus(s, 4));
      if (!images.length) throw new Error('no pages');
      if (!t) {
        const made = await adminCall('scanNew', { subject: scanForm.subject, name: scanForm.name, level: scanForm.level, parentEmail: scanForm.parentEmail, bookingCode: scanForm.bookingCode });
        t = made.test;
        state.admin.tests.unshift(made.test);
      }
      const start = existing ? (existing.pagesRead || 0) + 1 : 1;
      const pagesBox = $('any-pages');
      if (pagesBox) pagesBox.innerHTML = images.map((src, i) => '<figure id="anyp-' + (start + i) + '"><img src="' + src + '" alt="Page ' + (start + i) + '"><figcaption>Page ' + (start + i) + '<br><span class="small muted">waiting</span></figcaption></figure>').join('');
      const caption = (p, html) => { const f = $('anyp-' + p); if (f) f.querySelector('figcaption').innerHTML = 'Page ' + p + '<br>' + html; };
      for (let i = 0; i < images.length; i++) {
        anyStatus('Uploading page ' + (i + 1) + ' of ' + images.length + '…', 5 + 15 * (i / images.length));
        await adminCall('scanPage', { code: t.code, page: start + i, image: images[i].replace(/^data:image\/jpeg;base64,/, '') });
        caption(start + i, '<span class="small muted">uploaded</span>');
      }
      anyStep(2);
      let info = null;
      for (let i = 0; i < images.length; i++) {
        const p = start + i;
        anyStatus('Chung GPT is reading page ' + (i + 1) + ' of ' + images.length + '…', 20 + 25 * (i / images.length));
        caption(p, '<span class="small">reading…</span>');
        try {
          info = await adminCall('scanRead', { code: t.code, page: p }, { timeoutMs: 180000 });
          const r = info.reading;
          caption(p, r.kind === 'cover' ? '<span class="small">📘 cover' + (r.student.name ? ': ' + esc(r.student.name) : '') + '</span>'
            : '<span class="small">' + plural(r.questions, 'question') + (r.student.name && r.kind === 'both' ? ' · ' + esc(r.student.name) : '') + '</span>');
        } catch (error) { caption(p, '<span class="small" style="color:var(--bad)">not read</span>'); if (error.code === 'ai-limit' || error.code === 'ai-unavailable') throw error; }
      }
      if (!info || !info.test.count) throw Object.assign(new Error('nothing'), { code: 'nothing-read' });
      const who = info.test;
      anyStatus('Found ' + plural(who.count, 'question') + (who.student.name ? ' for ' + who.student.name : '') + ' · ' + (who.level || 'level not found') + ' ' + (who.subject === 'math' ? 'Maths' : 'Science') + '.', 46);
      toast((who.student.name ? who.student.name : 'The student') + ' · ' + (who.level || '?') + ' ' + (who.subject === 'math' ? 'Maths' : 'Science') + ': ' + plural(who.count, 'question') + ' found.');
      anyStep(3);
      const batch = 6;
      for (let i = 0; i < who.count; i += batch) {
        const ns = Array.from({ length: Math.min(batch, who.count - i) }, (_, k) => i + k + 1);
        anyStatus('Working out and marking question' + (ns.length > 1 ? 's ' + ns[0] + '–' + ns[ns.length - 1] : ' ' + ns[0]) + ' of ' + who.count + '…', 47 + 43 * (i / who.count));
        await adminCall('scanMark', { code: t.code, ns }, { timeoutMs: 240000 });
      }
      anyStep(4);
      anyStatus('Writing the analysis…', 93);
      const data = await adminCall('scanFinish', { code: t.code }, { timeoutMs: 120000 });
      anyStep(4, 'done');
      scanForm.name = ''; scanForm.parentEmail = ''; scanForm.bookingCode = '';
      openAdminTest(data);
      const pending = data.report.numbers.pending.length;
      toast(pending ? 'Marked. ' + plural(pending, 'question') + ' could not be read: mark ' + (pending === 1 ? 'it' : 'them') + ' by hand below.' : 'Marked and analysed. The report is ready.', !!pending);
    } catch (error) {
      anyStatus(error.code === 'nothing-read' ? 'No questions were found on those pages. Try clearer photos, one page per photo.' : error.code === 'pdf-reader' ? 'The PDF reader did not load. Try photos instead.' : errorText(error), 0);
      toast(error.code ? errorText(error) : 'The scan could not be read.', true);
      document.querySelectorAll('#any-form .btn, #any-form input, #any-form select').forEach(el => { el.disabled = false; });
      if (t && !existing) { try { const d = await adminCall('get', { code: t.code }); if (d.test.count) setTimeout(() => openAdminTest(d), 2500); } catch (e) { /* stay */ } }
    }
  }
  // A scanned-work test that has not been marked yet: carry on.
  function scanAnyCardHtml(t) {
    return '<section class="card no-print" id="any-card"><h2>📷 Scanned work</h2>'
      + '<p class="small">' + plural(t.pagesRead || 0, 'page') + ' read · ' + plural(t.count, 'question') + ' found' + (t.school ? ' · ' + esc(t.school) : '') + (t.className ? ' · ' + esc(t.className) : '') + '.</p>'
      + '<div class="row" style="margin-top:8px"><label class="btn ghost small">📄 Add more pages<input type="file" id="any-more" accept="application/pdf,image/*" multiple hidden></label>'
      + (t.count ? '<button class="btn primary small" type="button" id="any-mark">✨ Mark and analyse</button>' : '') + '</div>'
      + '<div id="any-pages" class="any-pages"></div><div id="any-progress" class="hidden"><div class="bar"><i id="any-bar" style="width:0%"></i></div><p class="small" id="any-status" aria-live="polite" style="margin-top:6px"></p></div></section>';
  }
  function wireScanAnyCard(t) {
    const more = $('any-more');
    if (more) more.addEventListener('change', () => { const list = [...more.files]; more.value = ''; if (list.length) runScanAny(list, t); });
    const mark = $('any-mark');
    if (mark) mark.addEventListener('click', async () => {
      mark.disabled = true;
      try {
        for (let i = 0; i < t.count; i += 6) {
          const ns = Array.from({ length: Math.min(6, t.count - i) }, (_, k) => i + k + 1);
          anyStatus('Marking questions ' + ns[0] + '–' + ns[ns.length - 1] + ' of ' + t.count + '…', 90 * (i / t.count));
          await adminCall('scanMark', { code: t.code, ns }, { timeoutMs: 240000 });
        }
        anyStatus('Writing the analysis…', 94);
        openAdminTest(await adminCall('scanFinish', { code: t.code }, { timeoutMs: 120000 }));
        toast('Marked and analysed.');
      } catch (error) { toast(errorText(error), true); mark.disabled = false; }
    });
  }
  // ✏️ The name, level, school and class (read from the scan, or typed), corrected.
  function openStudentEditor(t) {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = '<form class="modal" id="stu-form"><h2>✏️ Student details</h2>'
      + (t.auto && (t.auto.name === false || t.auto.level === false) ? '' : '<p class="small muted" style="margin-bottom:10px">Filled in from the scan. Correct anything Chung GPT misread.</p>')
      + '<label class="field"><span>Name</span><input id="stu-name" type="text" maxlength="60" required value="' + esc(t.student.name) + '"></label>'
      + '<div class="grid2"><label class="field"><span>Level</span><select id="stu-level">' + (t.mode === 'scan' ? ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'] : (state.admin.levels[t.subject] || [])).map(l => '<option' + (t.level === l ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>'
      + '<label class="field"><span>Class</span><input id="stu-class" type="text" maxlength="30" value="' + esc(t.className || '') + '"></label></div>'
      + '<label class="field"><span>School</span><input id="stu-school" type="text" maxlength="80" value="' + esc(t.school || '') + '"></label>'
      + '<div class="row"><button class="btn ghost" type="button" id="stu-cancel">Cancel</button><span class="grow"></span><button class="btn primary" type="submit">Save</button></div></form>';
    document.body.appendChild(bg);
    $('stu-cancel').addEventListener('click', () => bg.remove());
    $('stu-form').addEventListener('submit', async e => {
      e.preventDefault();
      try {
        const data = await adminCall('student', { code: t.code, name: $('stu-name').value.trim(), level: $('stu-level').value, school: $('stu-school').value.trim(), className: $('stu-class').value.trim() });
        bg.remove(); openAdminTest(data); toast('Student details saved.');
      } catch (error) { toast(errorText(error), true); }
    });
  }

  // ═══════════════════════════════════════════════════════════
  // Start
  // ═══════════════════════════════════════════════════════════
  function route() {
    const params = new URLSearchParams(location.search);
    if (location.hash === '#admin') return enterAdmin();
    const scan = /^#scan=([A-Za-z0-9-]{6,8})/.exec(location.hash);
    if (scan) { state.scanCode = scan[1].replace(/-/g, '').toUpperCase(); return enterAdmin(); }
    document.body.classList.remove('is-admin');
    if (params.get('r')) return parentReport(params.get('r'));
    if (params.get('c')) return openCode(params.get('c'));
    return home();
  }
  window.addEventListener('hashchange', () => { if (location.hash === '#admin' || /^#scan=/.test(location.hash) || state.adminTab) route(); });
  window.PolymathTest = { version: TEST_PAGE_VERSION, _state: state, _reportHtml: reportHtml };
  route();
})();
