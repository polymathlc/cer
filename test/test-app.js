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

  const TEST_PAGE_VERSION = 'v1.10.0';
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
    'no-pages': 'No pages are saved yet. Add the pages first.',
    'page-read-failed': 'Chung GPT could not read that page. Try a clearer photo.',
    'not-scan': 'That is not a scanned-work test.',
    'booking-not-found': 'That /diagnostic booking was not found.',
    'too-many-tests': 'That is the most tests for one day. Please try again tomorrow.',
    'too-large': 'That answer is too big to save. Try rubbing out some of the drawing.',
    'origin-not-allowed': 'This page must be opened at polymathlc.com.sg/test.',
    'temporarily-unavailable': 'The test service is busy. Please try again in a moment.',
    'student-login-failed': 'That login ID and PIN do not match. Check them with your teacher and try again.',
    'signed-out': 'Please sign in again.',
    'too-many-tries': 'That is a lot of tries for today. Come back tomorrow for more.',
    'student-not-found': 'That student account was not found.',
    'invalid-student': 'That login ID does not look right.',
    'too-many-students': 'That is the most new accounts for one day. Please try again tomorrow.',
    'invalid-answer': 'Choose an option or write an answer first.',
    'invalid-level': 'Choose a level.',
    'no-mistakes': 'There are no mistakes left to practise. Well done!',
    'mixed-subjects': 'A practice sheet is one subject: Maths or Science.',
    'storage-unavailable': 'Pictures cannot be saved right now. Please try again later.',
    'invalid-error-type': 'Choose one of the mistake types.',
    'invalid-question': 'That question is not in the test any more.',
    'rapid-app-not-ready': 'The /math window did not answer. Sign in there with your admin account, keep it open, and press ⚡ Rapid add again.',
    'rapid-frame-not-ready': 'The Science app did not start inside this page. Check the connection, reload /test and press ⚡ Rapid add again.',
    'rapid-frame-refused': 'Rapid add needs your admin account signed in to the Science app on this browser. Sign in with the same Google account you use in /cer, then press ⚡ again.'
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
        // 🎨 A cut picture with a redrawn copy (v1.10.0): Redrawn first, Original one press away.
        if (b.redrawn) {
          parts.push('<div class="q-figure pic-pair" data-show="redrawn"><img class="q-img" src="' + esc(b.redrawn) + '" data-redrawn="' + esc(b.redrawn) + '" data-original="' + esc(b.url) + '" alt="Picture for this question (redrawn)"' + (key ? ' data-ink="' + key + '"' : '') + ' loading="eager">'
            + '<div class="pic-tabs no-print" role="group" aria-label="Which picture"><button type="button" class="pic-tab on" data-pic="redrawn" aria-pressed="true">✏️ Redrawn</button><button type="button" class="pic-tab" data-pic="original" aria-pressed="false">📷 Original</button></div></div>');
        } else parts.push('<div class="q-figure"><img class="q-img" src="' + esc(b.url) + '" alt="Picture for this question"' + (key ? ' data-ink="' + key + '"' : '') + ' loading="eager"></div>');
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
      + (savedStudent()
        ? '<div class="card center tight mc-card"><p><b>🎓 Signed in as ' + esc(savedStudent().name || savedStudent().id) + '</b></p><button class="btn small" type="button" id="mc-go" style="margin-top:6px">← My dashboard</button></div>'
        : '<div class="card center tight mc-card"><p><b>🎓 Master Class student?</b> Sign in to see your tests, your progress and your mistake bank.</p><button class="btn small" type="button" id="mc-go" style="margin-top:6px">Sign in with my login ID</button></div>')
      + '<p class="center small muted">Teachers: <a href="#admin">sign in here</a> to set up a test.</p>'
      + '</div>';
    $('mc-go').addEventListener('click', () => { if (history.replaceState) history.replaceState(null, '', location.pathname + '?me'); if (savedStudent()) studentDashboard('tests'); else studentSignIn(); });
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
  function scanSection(section) {
    const columns = section.columns.map(c => '<div><h3>' + esc(c.heading) + '</h3>' + (c.rows.length
      ? '<ul>' + c.rows.map(row => '<li><div>' + esc(row.title) + ' <span>· ' + esc(row.ref) + '</span></div>' + esc(row.note) + '</li>').join('') + '</ul>'
      : '<p>' + esc(c.empty) + '</p>') + '</div>');
    return '<section class="scan-section"><div class="scan-section-head"><h2>' + esc(section.title) + '</h2><span>'
      + esc(section.summary) + '</span></div><div class="scan-columns">' + columns.join('') + '</div></section>';
  }
  function scanCoverHtml(rep, admin) {
    const nums = rep.numbers;
    const { done, count, pending, notes, sections, concepts } = window.polymathScanReview(rep.subject, rep.questions);
    const name = rep.student.name.trim();
    const score = nums.total ? fmtMark(nums.got) + ' / ' + fmtMark(nums.total) + ' <small>· ' + pctText(nums.pct) + '</small>' : 'Pending';
    return '<article class="card scan-cover" aria-label="Scanned work report">'
      + '<div class="scan-brand">Polymath Learning Centre <span>Scan report</span></div>'
      + '<div class="scan-who"><div><div class="scan-caption">Student name</div><h1>' + esc(name || 'Name not recorded') + '</h1></div>'
      + '<span>' + esc([rep.levelName, rep.subjectName].filter(Boolean).join(' ')) + '</span></div>'
      + (admin && !name ? '<button class="btn small primary" id="scan-add-name">Add student name</button>' : '')
      + '<dl class="scan-stats"><div><dt>Date</dt><dd>' + esc(fmtDate(rep.dateMs) || 'Not recorded') + '</dd></div>'
      + '<div><dt>Score' + (pending && nums.total ? ' so far' : '') + '</dt><dd>' + score + '</dd></div>'
      + '<div><dt>Questions done</dt><dd>' + done + ' of ' + count + '</dd></div></dl>'
      + (notes.length ? '<p class="scan-flags">' + esc(notes) + '</p>' : '')
      + sections.map(scanSection).join('')
      + (concepts.length ? '<section class="scan-section scan-concepts"><div class="scan-section-head"><h2>Concepts to revisit</h2>'
        + (concepts.length > 3 ? '<span>3 of ' + concepts.length + ' shown · See each question for the rest</span>' : '') + '</div><ul>'
        + concepts.slice(0, 3).map(c => '<li><span>' + esc(c.ref) + ' · ' + c.kind + '</span> ' + esc(c.note) + '</li>').join('')
        + '</ul></section>' : '')
      + '<footer>Question references follow the paper labels where available. Each separately marked part counts as one question.</footer></article>';
  }

  function reportHtml(rep, { admin = false, controls = '' } = {}) {
    const scanned = rep.mode === 'scan' || rep.mode === 'paper';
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
        + (scanned && r?.concept ? '<div class="scan-concept-detail"><div>Concept to revisit</div>' + esc(r.concept) + '</div>' : '')
        + (admin && r && r.mistake ? '<p class="small muted no-print">For the teacher: ' + esc(r.mistake) + '</p>' : '')
        + '<details><summary>See the question</summary><div class="q-body">' + blocksHtml(q.view) + (q.kind === 'mcq' ? '<ol class="small" style="padding-left:20px">' + q.view.options.map(o => '<li>' + esc(o.text) + '</li>').join('') + '</ol>' : '') + '</div></details>'
        + (admin ? adminQuestionTools(q, scanned && rep.subject === 'science') : '')
        + '</div>';
    }).join('');
    return '<div class="fade-in' + (scanned ? ' scan-report' : '') + '" id="report">'
      + (scanned ? scanCoverHtml(rep, admin) : '') + controls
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
        + (savedStudent() ? '<a class="btn primary" href="./?me">← My dashboard</a>' : '')
        + '<a class="btn ' + (savedStudent() ? 'ghost' : 'primary') + '" href="../schedule/">See classes</a><a class="btn ghost" href="' + WHATSAPP + '" target="_blank" rel="noopener">WhatsApp us</a><button class="btn ghost" type="button" onclick="window.print()">🖨 Print</button></div></div>')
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
    auth.onAuthStateChanged(user => { if (location.hash !== '#admin' && !/^#(scan|q)=/.test(location.hash)) return; if (user) adminHome(); else adminSignInCard(); });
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
        if (card && !$('scan-print')) { card.scrollIntoView({ block: 'start' }); card.classList.add('flash'); }
        history.replaceState(null, '', location.pathname + '#admin');
        return;
      } catch (error) { toast(errorText(error), true); }
    }
    drawAdmin();
    if (state.openQuestion) {
      // Opened from a question link: the teacher's page, with the question on top.
      const q = state.openQuestion;
      state.openQuestion = null;
      history.replaceState(null, '', location.pathname + '#admin');
      openRecordQuestion(q.code, q.n);
    }
  }
  function drawAdmin() {
    const A = state.admin;
    const live = A.tests.filter(t => t.status === 'started' || t.status === 'marking').length;
    app.innerHTML = '<div class="row" style="margin-bottom:var(--space-md)"><h1 class="grow" style="margin:0">Diagnostic tests</h1>'
      + '<span class="small muted">' + TEST_PAGE_VERSION + (A.ai ? '' : ' · ⚠️ marking AI not connected') + '</span>'
      + '<button class="btn ghost small" id="sign-out">Sign out</button></div>'
      + '<div class="tabs" role="tablist"><button data-tab="new" class="' + (state.adminTab === 'new' ? 'on' : '') + '">＋ New test</button>'
      + '<button data-tab="scan" class="' + (state.adminTab === 'scan' ? 'on' : '') + '">📷 Scan any work</button>'
      + '<button data-tab="tests" class="' + (state.adminTab === 'tests' ? 'on' : '') + '">📋 Tests (' + A.tests.length + (live ? ', ' + live + ' in progress' : '') + ')</button>'
      + '<button data-tab="students" class="' + (state.adminTab === 'students' ? 'on' : '') + '">👥 Students (' + (A.students || []).filter(x => x.active !== false).length + ')</button></div>'
      + '<div id="admin-body"></div>';
    app.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { state.adminTab = b.getAttribute('data-tab'); drawAdmin(); }));
    $('sign-out').addEventListener('click', () => { auth.signOut(); location.hash = ''; location.reload(); });
    if (state.adminTab === 'tests') drawTestList(); else if (state.adminTab === 'scan') drawScanAny(); else if (state.adminTab === 'students') drawStudents(); else drawNewTest();
  }

  // ─── New test ───
  const form = { name: '', subject: 'math', level: 'P5', count: 15, minutes: 0, earlier: false, showReport: true, parentEmail: '', bookingCode: '', school: '', studentId: '' };
  function drawNewTest() {
    const A = state.admin;
    const levels = A.levels[form.subject];
    if (!levels.includes(form.level)) form.level = levels[levels.length - 2] || levels[0];
    const bookingOptions = '<option value="">No booking</option>' + A.bookings.map(b => '<option value="' + esc(b.code) + '"' + (form.bookingCode === b.code ? ' selected' : '') + '>'
      + esc(b.child + ' · ' + b.level + ' ' + b.subject + (b.date ? ' · ' + b.date : '') + (b.sent ? ' · report sent' : '')) + '</option>').join('');
    $('admin-body').innerHTML = '<div class="two-col" style="align-items:start">'
      + '<form class="card" id="new-form"><h2>Set up a test</h2>'
      + ((A.students || []).length ? '<label class="field"><span>👥 Master Class student (optional)</span><select id="f-student">' + studentOptions(form.studentId, { none: 'Not one of my students' }) + '</select><small>Picking a student fills in the name and level, puts the test on their record and emails the result to admin@.</small></label>' : '')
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
    const pickStudent = $('f-student');
    if (pickStudent) pickStudent.addEventListener('change', () => {
      readForm();
      form.studentId = pickStudent.value;
      const s = findStudent(form.studentId);
      if (s) {
        form.name = s.name; form.parentEmail = s.parentEmail || form.parentEmail; form.school = s.school || '';
        if (s.subjects && s.subjects.length === 1) form.subject = s.subjects[0];
        if ((A.levels[form.subject] || []).includes(s.level)) form.level = s.level;
      }
      drawNewTest();
    });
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
          earlier: form.earlier, showReport: form.showReport, parentEmail: form.parentEmail, bookingCode: form.bookingCode, studentId: form.studentId });
        form.name = ''; form.parentEmail = ''; form.bookingCode = ''; form.studentId = ''; studentRows = null;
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
      + (t.practice ? ' <span class="chip">📕 mistake practice</span>' : '')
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
    const scanned = t.status === 'done' && (rep.mode === 'scan' || rep.mode === 'paper');
    const nav = '<div class="row no-print" style="margin-bottom:var(--space-md)"><button class="btn ghost small" id="back">← All tests</button><span class="grow"></span>'
      + (scanned ? '<button class="btn primary small" id="scan-email">Email parent</button><button class="btn small" id="scan-mistakes">Mistake bank</button><button class="btn small" id="scan-print">Print report</button>' : '')
      + '<button class="btn ghost small" id="refresh">↻ Refresh</button></div>';
    let top = '<div class="card"><div class="row" style="align-items:flex-start"><div class="grow"><div class="small muted">Test code</div><div class="code-big">' + esc(showCode) + '</div>'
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
      + (scanned ? '' : studentLinkHtml(t))
      + (t.status === 'ready' ? '<p class="small muted" style="margin-top:10px">The student goes to <b>polymathlc.com.sg/test</b> and types <b>' + esc(showCode) + '</b>, or does it on paper: 🖨 print it as a worksheet, then scan it below to mark it. '
        + 'You can change the questions below until they press Start: 🔁 swap one at random, 📚 choose from the bank, move or remove.</p>' : '')
      + (t.status === 'started' ? '<p class="small" style="margin-top:10px">⏳ In progress: ' + saved + ' of ' + t.count + ' answered so far. <button class="btn small ghost" id="mark-now">Hand in &amp; mark now</button></p>' : '')
      + '</div>';
    const totalMarks = rep.questions.reduce((s, q) => s + (Number(q.marks) || 0), 0);
    const scanCard = t.mode === 'scan' ? (t.status !== 'done' ? scanAnyCardHtml(t, data) : '')
      : t.status !== 'cancelled' && (t.status !== 'done' || t.mode === 'paper') ? scanCardHtml(t) : '';
    if (t.status === 'done') {
      top += adminReportTools(t, scanned);
      if (scanned) {
        const controls = '<div class="no-print">' + scanActions(t, rep) + top + scanCard + '</div>';
        app.innerHTML = nav + reportHtml(rep, { admin: true, controls });
        $('scan-email').addEventListener('click', () => {
          $('parent-report').scrollIntoView({ block: 'center' });
          $('mail-to').focus({ preventScroll: true });
        });
        $('scan-mistakes').addEventListener('click', () => {
          // 📕 Linked to a student: every mistake they have, to practise online.
          if (t.studentId) { openMistakeBankAdmin(t.studentId); return; }
          $('scan-bank').scrollIntoView({ block: 'center' });
          $('scan-bank').focus({ preventScroll: true });
        });
        $('bank-create')?.addEventListener('click', e => createScanStudent(t, e.currentTarget));
        $('bank-open')?.addEventListener('click', () => openMistakeBankAdmin(t.studentId));
        repairPictures(data);
        $('bank-link')?.addEventListener('click', () => copy(PAGE_URL + '?s=' + encodeURIComponent(t.studentId) + '&practice=1', 'Practice link copied. The student signs in with their PIN.'));
        $('scan-print').addEventListener('click', () => rep.student.name.trim() ? window.print() : openStudentEditor(t));
        $('scan-add-name')?.addEventListener('click', () => openStudentEditor(t));
      } else {
        app.innerHTML = nav + top + scanCard + reportHtml(rep, { admin: true });
      }
      animateReport();
      wireAdminReport(t);
    } else {
      const editable = t.status === 'ready' && t.mode !== 'scan';
      app.innerHTML = nav + top + scanCard + '<section class="card"><div class="row" style="margin-bottom:6px"><h2 class="grow" style="margin:0">The questions</h2>'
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
    wireStudentLink(t);
    if ($('any-card')) wireScanAnyCard(t);
    const pp = $('print-paper');
    if (pp) pp.addEventListener('click', () => openPrintDialog(t, rep));
    if ($('scan-card') && t.mode !== 'scan') wireScanCard(t);
    // ☁️ Still reading or marking in the cloud: watch it here. Just finished in the cloud
    // (nobody was here to see it): send the mistakes on to Rapid add now.
    const cloud = data.cloud;
    if (cloud && (cloud.state === 'queued' || cloud.state === 'running')) watchCloud(t.code, cloud);
    else if (cloudWatch && cloudWatch.code !== t.code) stopCloudWatch();
    if (cloud && cloud.state === 'done' && t.status === 'done' && t.mode === 'scan') autoRapidMistakes(data);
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
  function adminQuestionTools(q, scienceScan) {
    const r = q.result || {};
    return '<div class="mark-edit admin-tools" data-q="' + q.n + '">'
      + ((q.answer.inks || []).length ? '<button class="btn ghost small" data-ink="' + q.n + '">✏️ See the handwriting</button>' : '')
      + (q.answer.pages || []).map(p => '<button class="btn ghost small" data-scan-page="' + p + '" data-q="' + q.n + '">📄 See page ' + p + ' of the scan</button>').join('')
      + (q.crop ? '<button class="btn ghost small" data-crop="' + q.n + '">✂️ ' + (q.crop.url ? 'Change the picture' : 'Cut out a picture') + '</button>' : '')
      + '<label class="small">Mark <input type="number" min="0" max="' + q.marks + '" step="0.5" value="' + (typeof r.score === 'number' ? r.score : '') + '" data-score="' + q.n + '"> / ' + q.marks + '</label>'
      + '<input type="text" maxlength="300" placeholder="Feedback (optional)" value="' + esc(r.feedback || '') + '" data-feedback="' + q.n + '">'
      + (scienceScan ? '<label class="small" style="flex-basis:100%">Concept to revisit · visible to the family'
        + '<input type="text" maxlength="160" placeholder="What science idea was missing or incorrect?" value="' + esc(r.concept || '') + '" data-concept="' + q.n + '"></label>' : '')
      + '<button class="btn small" data-set="' + q.n + '">Save mark</button>'
      + '<button class="btn ghost small" data-remark="' + q.n + '" title="Ask the marker again">↻ Re-mark</button>'
      + (r.by ? '<span class="small muted">' + ({ ai: 'Marked by Chung GPT', scan: 'Marked by Chung GPT from the scan', key: 'Marked by the answer key', teacher: 'Marked by the teacher', none: 'Not marked' }[r.by] || '') + '</span>' : '')
      + '</div><div class="ink-shots" id="ink-' + q.n + '"></div>' + keyHtml(q);
  }
  function parentEmailCard(t) {
    const owner = findStudent(t.studentId);
    const email = t.parentEmail || owner?.parentEmail || '';
    return '<section class="card" id="parent-report"><h2>Email parent</h2>'
      + '<p class="small">Send ' + esc(t.student.name || 'the student') + '’s results and a private link to the full report.'
      + (t.studentId && !t.practice && (t.mode === 'scan' || t.mode === 'paper') ? ' If there are mistakes, the email includes a practice link. The PIN stays private.' : '') + '</p>'
      + '<label class="field"><span>Parent’s email</span><input type="email" required maxlength="254" id="mail-to" value="' + esc(email) + '"></label>'
      + '<button class="btn primary" id="mail-go">Email the report</button>'
      + (t.emailedAtMs ? '<p class="small muted" style="margin-top:6px">Last queued ' + esc(fmtMoment(t.emailedAtMs))
        + (t.emailedTo ? ' for ' + esc(t.emailedTo) : '') + '</p>' : '') + '</section>';
  }
  function scanActions(t, rep) {
    const missed = rep.questions.filter(q => Number.isFinite(q.result?.score) && q.result.score < q.result.outOf);
    const owner = findStudent(t.studentId);
    const who = owner?.name || t.student.name || 'the student';
    const status = t.practice ? 'Practice updates the original mistakes without adding a second copy.'
      : !t.studentId ? 'Choose a student below or create a login. The bank follows the selected student record.'
      : missed.length ? plural(missed.length, 'question') + ' saved for ' + who + '.'
      : 'No marked questions need another attempt.';
    return '<div class="two-col admin-tools scan-actions">' + parentEmailCard(t)
      + '<section class="card" id="scan-bank" tabindex="-1"><h2>Mistake bank</h2><p>' + esc(status) + '</p>'
      + (t.scanEngines?.length ? '<p class="small muted">Rapid Add Plus · ' + esc(t.scanEngines.join(', ')) + '</p>' : '')
      + (!t.practice && missed.length ? '<p class="small">Incorrect, partial and blank answers · '
        + missed.map(q => esc(q.label || 'Q' + q.n)).join(', ') + '</p>' : '')
      + studentLinkHtml(t)
      + (t.studentId ? '<button class="btn primary small" id="bank-open">📕 Open the mistake bank</button> <button class="btn small" id="bank-link">Copy practice link</button>'
        : '<button class="btn small" id="bank-create">Create student login and link scan</button>')
      + '</section></div>';
  }
  async function createScanStudent(t, button) {
    if (!t.student.name || !t.level) {
      toast('Enter the student’s name and level first.');
      openStudentEditor(t);
      return;
    }
    const email = $('mail-to').value.trim();
    if (email && !$('mail-to').reportValidity()) return;
    if (!confirm('Create a new login for ' + t.student.name + ' (' + t.level + ') and link this scan? If this student already has a login, select it from Student record instead.')) return;
    button.disabled = true;
    let made;
    try {
      made = await adminCall('studentCreate', { name: t.student.name, level: t.level, subjects: [t.subject],
        parentEmail: email, school: t.school || '', group: 'Master Class' });
      syncStudent(made.student);
      studentRows = null;
      const linked = await adminCall('studentLink', { code: t.code, id: made.student.id });
      if (state.adminTest?.test.code === t.code && button.isConnected) openAdminTest(linked);
      autoRapidMistakes(linked);
    } catch (error) {
      button.disabled = false;
      if (made && button.isConnected) {
        $('t-student').innerHTML = studentOptions('');
        toast('Login created. Select it under Student record to retry linking.', true);
      } else toast(errorText(error), true);
    } finally {
      if (made) showPinCard(made.student, made.pin, made.loginUrl, true);
    }
  }

  function adminReportTools(t, scanned) {
    const A = state.admin;
    const bookings = '<option value="">Choose a booking…</option>' + (A ? A.bookings : []).map(b => '<option value="' + esc(b.code) + '"' + (t.bookingCode === b.code ? ' selected' : '') + '>'
      + esc(b.child + ' · ' + b.level + ' ' + b.subject + (b.date ? ' · ' + b.date : '')) + '</option>').join('');
    return '<div class="two-col admin-tools no-print">'
      + (scanned ? '' : parentEmailCard(t))
      + '<section class="card"><h2>🩺 /diagnostic booking</h2><p class="small muted">Puts these topic marks into the booking\'s 📝 Results on /diagnostic/#admin, where you add the study plan and class and send it as before.</p>'
      + '<label class="field"><select id="diag-booking">' + bookings + '</select></label><button class="btn" id="diag-go">Fill /diagnostic results</button>'
      + (t.diagnosticAtMs ? '<p class="small muted" style="margin-top:6px">Filled ' + esc(fmtMoment(t.diagnosticAtMs)) + '</p>' : '') + '</section>'
      + '<section class="card"><h2>✍️ Teacher\'s note</h2><label class="field"><textarea id="note-in" maxlength="1200" placeholder="Shown on the report and in the email">' + esc(t.note || '') + '</textarea></label>'
      + '<label class="check"><input type="checkbox" id="note-show"' + (t.showReport ? ' checked' : '') + '><span>The student sees the report on their screen</span></label><button class="btn" id="note-go">Save note</button></section>'
      + (state.adminTest && state.adminTest.report && state.adminTest.report.questions.some(q => q.src === 'scan' && !q.rebuilt && q.crop)
        ? '<section class="card"><h2>Optional bank export</h2><p class="small muted">Students can practise linked mistakes directly. To edit a separate copy, Rapid add in ' + (t.subject === 'math' ? '/math' : '/cer') + ' rebuilds each one exactly as the app makes questions (picture, options, answer), into its vetting list. The marks and the scan stay.</p>'
          + (t.subject === 'math' ? '' : rapidModeHtml('report'))
          + '<button class="btn primary" id="rapid-all">⚡ Rebuild ' + plural(state.adminTest.report.questions.filter(q => q.src === 'scan' && !q.rebuilt && q.crop).length, 'question') + ' with Rapid add</button></section>' : '')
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
    $('mail-go').addEventListener('click', e => {
      if (!t.student.name.trim()) { openStudentEditor(t); return; }
      if (!$('mail-to').reportValidity()) return;
      const to = $('mail-to').value.trim();
      run(e.currentTarget, 'email', { to }, 'Report queued to be emailed to ' + to + '.');
    });
    $('diag-go').addEventListener('click', e => {
      const code = $('diag-booking').value;
      if (!code) { toast('Choose the booking first.', true); return; }
      run(e.currentTarget, 'diagnostic', { bookingCode: code }, 'Done. Open 📝 Results on /diagnostic/#admin to finish and send.');
    });
    const rapidAll = $('rapid-all');
    if (rapidAll) rapidAll.addEventListener('click', () => {
      rapidAll.disabled = true;
      sendToRapidAdd(state.adminTest.report.questions.filter(q => q.src === 'scan' && !q.rebuilt && q.crop).slice(0, 40)
        .map(q => ({ code: t.code, n: q.n, subject: t.subject === 'math' ? 'math' : 'science', level: q.level || t.level || '', pages: q.crop.page ? [q.crop.page] : (q.answer.pages || []), box: q.crop.box, label: q.label })));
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
    app.querySelectorAll('[data-crop]').forEach(b => b.addEventListener('click', () => {
      const q = state.adminTest.report.questions[Number(b.getAttribute('data-crop')) - 1];
      if (q) openCropEditor(t, q);
    }));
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
      const concept = app.querySelector('[data-concept="' + n + '"]');
      run(b, 'setMark', { n: Number(n), score, feedback: app.querySelector('[data-feedback="' + n + '"]').value.trim(),
        concept: concept?.value.trim() }, 'Mark saved.');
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
  function isPractice(t) { return !!(t && (t.practice || (t.student && t.student.title === 'Mistake practice'))); }
  // A sheet from the question record can hold Maths and Science together ('mixed').
  function subjectLong(t) { return t.subject === 'math' ? 'Mathematics' : t.subject === 'science' ? 'Science' : 'Mathematics & Science'; }
  function subjectShort(t) { return t.subject === 'math' ? 'Maths' : t.subject === 'science' ? 'Science' : 'Maths & Science'; }
  function sheetKind(t) { return t.sheetTitle || (isPractice(t) ? 'Mistake practice' : 'Diagnostic test'); }
  function coverOptions(t) {
    const subjectWord = subjectLong(t);
    const base = {
      subject: t.subject === 'mixed' ? 'math' : t.subject, level: t.level, subheader: sheetKind(t), title: (t.level ? t.level.replace(/^P/, 'Primary ') + ' ' : '') + subjectWord,
      subtitle: (paperOpts.name && t.student && t.student.name ? 'For ' + t.student.name + ' · ' : '') + plural(t.count, 'question') + ' · ' + plural(t.totalMarks || 0, 'mark') + (t.minutes ? ' · ' + t.minutes + ' minutes' : ''),
      footer: (t.record ? '' : 'Test code ') + t.show, header: 'Polymath Learning Centre', fields: true, score: true, nameLabel: 'Name', dateLabel: 'Date', scoreLabel: 'Score'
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
      else if (b.t === 'image') { imgIndex++; parts.push('<div class="pq-fig"><img src="' + esc(b.redrawn || b.url) + '" alt=""></div>'); }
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
      + '<div class="ph-title"><b>' + esc(t.level + ' ' + subjectLong(t)) + ' · ' + esc(sheetKind(t)) + '</b>Polymath Learning Centre</div>'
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
  async function printWorksheet(t, rep, status, saveLayout = null) {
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
    doc.write('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(t.student.name + ' · ' + t.level + ' ' + subjectShort(t) + ' ' + (t.record ? sheetKind(t).toLowerCase() : 'diagnostic worksheet') + ' · ' + t.show)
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
    const saved = saveLayout ? await saveLayout(layout, cover) : await adminCall('paper', { code: t.code, pages: layout, cover, named: !!paperOpts.name });
    const qrFor = page => (wantQr ? qrDataUrl(PAGE_URL + '#scan=' + t.show + '&p=' + page) : '');
    const sheets = [];
    if (cover) {
      const coverHtml = window.WorksheetCover && window.WorksheetCover.render
        ? window.WorksheetCover.render(coverOptions(t))
        : '<div style="padding:40mm 20mm;text-align:center"><img src="' + esc(LOGO) + '" style="width:40mm" alt=""><h1>' + esc(t.level + ' ' + subjectLong(t)) + '</h1><p>' + esc(sheetKind(t)) + ' · ' + esc(t.show) + '</p></div>';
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
      measure.innerHTML = '<div><p class="key-title">Answer key · ' + esc(t.show) + '</p><p class="key-sub">Teacher\'s copy: ' + esc(t.student.name) + ' · ' + esc(t.level + ' ' + subjectShort(t)) + '</p></div>'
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
      return canvasJpeg(straighten(fitCanvas(img, img.naturalWidth, img.naturalHeight)));
    } finally { URL.revokeObjectURL(url); }
  }
  // 📐 A slanted photo flattened and levelled before it is saved (page-fix.js): the table
  // round the sheet cut away, the perspective taken out, the lines of print made level.
  const pageFixLog = [];
  function straighten(canvas) {
    const F = window.PolymathPageFix;
    if (!F || window.__polymathPageFixOff) return canvas;
    try {
      const r = F.fixCanvas(canvas, { maxSide: SCAN_MAX_SIDE });
      pageFixLog.push({ flattened: r.flattened, turned: r.turned, w: r.canvas.width, h: r.canvas.height });
      window.__polymathPageFix = pageFixLog;
      return r.canvas;
    } catch (e) { return canvas; }
  }
  async function pdfPageCount(file) {
    const lib = await loadPdfJs();
    const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    return Math.min(60, pdf.numPages);
  }
  // onPage: each page is handed over as soon as it is drawn (and not kept), so it can be
  // saved before the next one is made: an interrupted upload keeps what was saved.
  async function pdfFileToJpegs(file, progress, onPage = null) {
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
      const fixed = straighten(c);
      if (onPage) await onPage(canvasJpeg(fixed)); else out.push(canvasJpeg(fixed));
    }
    return out;
  }
  // ☁️ Every picture (and every page of a PDF) made and handed to onPage one at a time.
  async function eachPage(list, status, onPage) {
    for (const [i, file] of list.entries()) {
      if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) await pdfFileToJpegs(file, s => status(s), onPage);
      else { status('Preparing photo ' + (i + 1) + ' of ' + list.length + '…'); await onPage(await imageFileToJpeg(file)); }
    }
  }
  async function countPages(list) {
    let n = 0;
    for (const file of list) n += file.type === 'application/pdf' || /\.pdf$/i.test(file.name) ? await pdfPageCount(file) : 1;
    return n;
  }
  // One page saved on the server, tried again twice if the line drops (not if refused).
  async function savePage(code, page, jpeg) {
    for (let tries = 0; ; tries++) {
      try { return await adminCall('scanPage', { code, page, image: jpeg.replace(/^data:image\/jpeg;base64,/, '') }); }
      catch (error) {
        if (tries >= 2 || (error.status && error.status < 500 && error.status !== 429)) throw error;
        await new Promise(r => setTimeout(r, 1500 * (tries + 1)));
      }
    }
  }

  // ═══════════════════════════════════════════════════════════
  // ☁️ Reading and marking in the cloud (v1.10.0)
  // ═══════════════════════════════════════════════════════════
  // Zhi Kai, 16 Dec 2026: "prioritize uploading and saving the worksheet first, then ensure
  // the remaining processing can run in the cloud so it continues if the browser closes".
  // The pages go up one by one; then scanCloud starts a job on the server that reads every
  // saved page, marks and writes the analysis, one step at a time (diagnosticScanStep).
  // This page only watches it: close it, and the job carries on; open the test again, and
  // the watch picks up where it is.
  let cloudWatch = null;
  let cloudEveryMs = window.__polymathCloudEveryMs || 4000;
  function cloudPct(c) {
    if (!c) return 0;
    if (c.step === 'read') return 20 + 25 * ((c.pagesRead || 0) / Math.max(1, c.pagesToRead || 1));
    if (c.step === 'cover') return 22;
    if (c.step === 'mark') return 47 + 43 * ((c.marked || 0) / Math.max(1, c.total || 1));
    return 93;
  }
  function cloudLine(c) {
    if (!c) return '';
    if (c.state === 'failed') return '⚠️ The cloud stopped: ' + (c.error ? errorText({ code: c.error }) : 'it could not finish') + ' Press ✨ to try again.';
    if (c.state === 'done') return '';
    return '☁️ ' + (c.said || 'Working in the cloud…') + ' You can close this page: reading and marking carry on in the cloud.';
  }
  function showCloud(c) {
    const text = cloudLine(c), pct = cloudPct(c);
    anyStatus(text, pct);
    scanStatus(text, pct);
    const line = $('cloud-line');
    if (line) { line.textContent = text; line.classList.toggle('hidden', !text); }
    if (c && c.step && document.querySelector('.any-steps')) anyStep(c.step === 'mark' ? 3 : c.step === 'finish' ? 4 : 2);
  }
  function stopCloudWatch() { if (cloudWatch) { clearTimeout(cloudWatch.timer); cloudWatch = null; } }
  function watchCloud(code, first) {
    if (cloudWatch && cloudWatch.code === code) return;
    stopCloudWatch();
    const me = cloudWatch = { code, timer: 0 };
    const here = () => cloudWatch === me && (!state.adminTest || state.adminTest.test.code === code || document.querySelector('#any-form'));
    const tick = async () => {
      if (!here()) return;
      let job = null;
      try { job = await adminCall('scanJob', { code }); } catch (error) { if (here()) me.timer = setTimeout(tick, cloudEveryMs * 2); return; }
      if (!here()) return;
      const c = job.cloud;
      if (c && (c.state === 'queued' || c.state === 'running')) { showCloud(c); me.timer = setTimeout(tick, cloudEveryMs); return; }
      stopCloudWatch();
      const data = await adminCall('get', { code }).catch(() => null);
      if (!data) return;
      openAdminTest(data);
      if (c && c.state === 'failed') { toast(cloudLine(c), true); return; }
      const pending = data.report.numbers.pending.length;
      const paper = data.test.mode === 'paper';
      toast(pending ? 'Marked. ' + plural(pending, 'question') + ' could not be read: mark ' + (pending === 1 ? 'it' : 'them') + ' by hand below.'
        : paper ? 'Marked from the scan. The report is ready.' : 'Marked and analysed. The report is ready.', !!pending);
    };
    if (first) showCloud(first);
    me.timer = setTimeout(tick, first ? cloudEveryMs : 0);
  }
  async function startCloud(code) {
    const job = await adminCall('scanCloud', { code });
    watchCloud(code, job.cloud);
    return job;
  }
  window.__polymathCloud = { watchCloud, stopCloudWatch, setEvery: ms => { cloudEveryMs = ms; } };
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
      + (() => { const c = state.adminTest && state.adminTest.test.code === t.code ? state.adminTest.cloud : null; const line = cloudLine(c); return '<p class="small' + (line ? '' : ' hidden') + '" id="cloud-line" aria-live="polite">' + esc(line) + '</p>'; })()
      + '<div class="row" style="margin-top:10px">'
      + '<label class="btn primary small"' + (!p.upToDate ? ' style="pointer-events:none;opacity:.5"' : '') + '>📄 Choose the scan (PDF or photos)<input type="file" id="scan-files" accept="application/pdf,image/*" multiple hidden></label>'
      + '<button class="btn small" type="button" id="scan-tray"' + (!p.upToDate ? ' disabled' : '') + '>📸 Photos: camera or gallery</button>'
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
    const files = $('scan-files');
    if (files) files.addEventListener('change', () => { const list = [...files.files]; files.value = ''; if (list.length) uploadScan(t, list); });
    const tray = $('scan-tray');
    if (tray) tray.addEventListener('click', () => openPageTray({ title: '📸 Scan the worksheet', action: 'Upload and mark', onDone: list => uploadScan(t, list) }));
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
    let saved = 0;
    try {
      // Every file → JPEG pages, in the order chosen (a PDF gives all its pages).
      const sorted = list.slice().sort((a, b) => (a.lastModified - b.lastModified) || a.name.localeCompare(b.name, undefined, { numeric: true }));
      const ordered = list.length > 1 && list.every(f => /^image\//.test(f.type)) ? sorted : list;
      scanStatus('Counting the pages…', 3);
      const count = await countPages(ordered);
      if (!count) throw new Error('no pages');
      const pageCount = p.pages.length;
      let first = 1;
      if (count === pageCount) first = 1;
      else if (p.cover && count === pageCount - 1) first = 2;
      else {
        const answer = prompt('The worksheet has ' + pageCount + ' pages' + (p.cover ? ' (page 1 is the cover)' : '') + ' and you chose ' + count + '. Which page number is the first one you chose?', p.cover ? '2' : '1');
        if (answer === null) { scanStatus('Nothing was uploaded.', 0); buttons.forEach(b => { b.disabled = false; }); return; }
        first = Math.max(1, Math.min(pageCount, Math.floor(Number(answer)) || 1));
      }
      if (first + count - 1 > pageCount) throw Object.assign(new Error('pages'), { code: 'too-many-pages' });
      const thumbs = $('scan-thumbs');
      if (thumbs) thumbs.innerHTML = '';
      // ☁️ Each page is made and saved before the next one: what is saved stays saved.
      await eachPage(ordered, s => scanStatus(s, 5 + 40 * (saved / count)), async jpeg => {
        const n = first + saved;
        if (thumbs) thumbs.insertAdjacentHTML('beforeend', '<figure id="scanp-' + n + '"><img src="' + jpeg + '" alt="Scanned page ' + n + '"><figcaption>Page ' + n + '<br><span class="small muted">saving…</span></figcaption></figure>');
        scanStatus('Saving page ' + n + ' (' + (saved + 1) + ' of ' + count + ')…', 5 + 40 * (saved / count));
        const data = await savePage(t.code, n, jpeg);
        p.scans = data.scans;
        saved++;
        const f = $('scanp-' + n);
        if (f) f.querySelector('figcaption').innerHTML = 'Page ' + n + '<br><span class="small" style="color:var(--good)">saved ✓</span>';
      });
      scanStatus('All ' + plural(saved, 'page') + ' are saved.', 45);
      if (auto) await startCloud(t.code);
      else { openAdminTest(await adminCall('get', { code: t.code })); toast('Scan saved. Press ✨ Mark from the scan when ready.'); }
    } catch (error) {
      const kept = saved ? ' ' + plural(saved, 'page') + ' were saved and stay saved: add the rest, or press ✨ Mark from the scan.' : '';
      scanStatus((error.code === 'too-many-pages' ? 'There are more pictures than pages on the worksheet. Check the page number of the first one.' : error.code === 'pdf-reader' ? 'The PDF reader did not load. Try photos instead, or try again.' : errorText(error)) + kept, 0);
      toast((error.code ? errorText(error) : 'The scan could not be read.') + kept, true);
      buttons.forEach(b => { b.disabled = false; });
      if (saved) { try { const d = await adminCall('get', { code: t.code }); setTimeout(() => openAdminTest(d), 2500); } catch (e) { /* stay */ } }
    }
  }
  async function markFromScan(t, { from = 0, only = null } = {}) {
    const rep = state.adminTest && state.adminTest.report;
    const count = rep ? rep.questions.length : t.count;
    const ns = only || Array.from({ length: count }, (_, i) => i + 1);
    const batch = t.scanBatch || 6;
    document.querySelectorAll('#scan-card .btn, #remark-all').forEach(b => { b.disabled = true; });
    if (!only) {
      // ☁️ The whole worksheet: marked in the cloud, so closing the page stops nothing.
      try { scanStatus('Starting in the cloud…', from + 2); await startCloud(t.code); }
      catch (error) { scanStatus(errorText(error), 0); toast(errorText(error), true); document.querySelectorAll('#scan-card .btn, #remark-all').forEach(b => { b.disabled = false; }); }
      return;
    }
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
  const scanForm = { subject: 'auto', name: '', level: '', parentEmail: '', bookingCode: '', studentId: '' };
  function drawScanAny() {
    const A = state.admin;
    const bookingOptions = '<option value="">No booking</option>' + A.bookings.map(b => '<option value="' + esc(b.code) + '"' + (scanForm.bookingCode === b.code ? ' selected' : '') + '>'
      + esc(b.child + ' · ' + b.level + ' ' + b.subject + (b.date ? ' · ' + b.date : '')) + '</option>').join('');
    $('admin-body').innerHTML = '<div class="two-col" style="align-items:start">'
      + '<section class="card" id="any-form"><h2>📷 Scan any work</h2>'
      + '<p class="small muted" style="margin-bottom:var(--space-md)">A school paper, a worksheet, an exercise book: Maths or Science, P1 to P6. Scan the cover too. '
      + 'Rapid Add Plus reads the questions and diagrams. Choose a student to save incorrect, partial and blank answers to their mistake bank automatically. You can also link the scan after marking.</p>'
      + '<label class="check" style="margin-bottom:var(--space-md)"><input type="checkbox" id="any-auto"' + (rapidAutoOn() ? ' checked' : '') + '><span>Make e-questions after marking: Science mistakes go to Rapid add by themselves, in the /cer format</span></label>'
      + '<div class="field"><span style="display:block;font-weight:700;font-size:14px;margin-bottom:6px">Subject</span><div class="seg" id="any-subject">'
      + [['auto', '✨ Read from the scan'], ['math', '➗ Maths'], ['science', '🔬 Science']].map(([v, l]) => '<button type="button" data-v="' + v + '" class="' + (scanForm.subject === v ? 'on' : '') + '">' + l + '</button>').join('') + '</div></div>'
      + ((A.students || []).length ? '<label class="field" style="margin-top:var(--space-md)"><span>Student mistake bank (optional)</span><select id="any-student">' + studentOptions(scanForm.studentId, { none: 'Link after scanning' }) + '</select></label>' : '')
      + '<div class="grid2" style="margin-top:var(--space-md)"><label class="field"><span>Student\'s name</span><input id="any-name" type="text" maxlength="60" value="' + esc(scanForm.name) + '" placeholder="Blank: read from the cover"></label>'
      + '<label class="field"><span>Level</span><select id="any-level"><option value="">✨ Read from the scan</option>' + ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'].map(l => '<option' + (scanForm.level === l ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label></div>'
      + '<label class="field"><span>/diagnostic booking (optional)</span><select id="any-booking">' + bookingOptions + '</select></label>'
      + '<label class="field"><span>Parent\'s email (optional)</span><input id="any-email" type="email" maxlength="120" value="' + esc(scanForm.parentEmail) + '" placeholder="For emailing the report"></label>'
      + '<div class="row"><label class="btn primary big grow">📄 Choose the scan (PDF or photos)<input type="file" id="any-files" accept="application/pdf,image/*" multiple hidden></label>'
      + '<button class="btn big" type="button" id="any-tray">📸 Photos: camera or gallery</button></div>'
      + '<p class="small muted" style="margin-top:8px">Pages are read in the order chosen. Photos: one page per photo, flat and in good light.</p></section>'
      + '<section class="card" id="any-live"><h2>What happens</h2><ol class="any-steps">'
      + '<li data-step="1"><b>Upload</b><span>Each page is shrunk to a sharp JPEG and sent up.</span></li>'
      + '<li data-step="2"><b>Read</b><span>Chung GPT reads every page: the cover (name, level, school, class) and every question with the pupil\'s answer.</span></li>'
      + '<li data-step="3"><b>Mark</b><span>Each question is worked out, then the pupil\'s answer and working are marked, with method marks, and filed under its MOE learning objective.</span></li>'
      + '<li data-step="4"><b>Analyse</b><span>Topic and learning objective tables, where the marks went, the patterns and a study plan.</span></li></ol>'
      + '<div id="any-pages" class="any-pages"></div><div id="any-progress" class="hidden"><div class="bar"><i id="any-bar" style="width:0%"></i></div><p class="small" id="any-status" aria-live="polite" style="margin-top:6px"></p></div></section></div>';
    const read = () => { scanForm.name = $('any-name').value.trim(); scanForm.level = $('any-level').value; scanForm.parentEmail = $('any-email').value.trim(); scanForm.bookingCode = $('any-booking').value; };
    const autoBox = $('any-auto');
    if (autoBox) autoBox.addEventListener('change', () => { setRapidAuto(autoBox.checked); toast(autoBox.checked ? '✨ Science mistakes become e-questions after marking.' : 'Mistakes stay in the mistake bank only. ⚡ Rebuild still makes e-questions.'); });
    document.querySelectorAll('#any-subject [data-v]').forEach(b => b.addEventListener('click', () => {
      scanForm.subject = b.getAttribute('data-v');
      document.querySelectorAll('#any-subject [data-v]').forEach(x => x.classList.toggle('on', x === b));
    }));
    $('any-booking').addEventListener('change', () => {
      read();
      const b = A.bookings.find(x => x.code === scanForm.bookingCode);
      if (b) {
        scanForm.studentId = '';
        scanForm.name = b.child || '';
        scanForm.parentEmail = b.email || '';
        scanForm.subject = /sci/i.test(b.subject) ? 'science' : 'math';
      }
      drawScanAny();
    });
    const anyStudent = $('any-student');
    if (anyStudent) anyStudent.addEventListener('change', () => {
      read();
      scanForm.studentId = anyStudent.value;
      scanForm.bookingCode = ''; scanForm.name = ''; scanForm.level = ''; scanForm.parentEmail = ''; scanForm.subject = 'auto';
      const s = findStudent(scanForm.studentId);
      if (s) {
        scanForm.name = s.name; scanForm.level = s.level || ''; scanForm.parentEmail = s.parentEmail || '';
        if (s.subjects && s.subjects.length === 1) scanForm.subject = s.subjects[0];
      }
      drawScanAny();
    });
    const take = input => input.addEventListener('change', () => { const list = [...input.files]; input.value = ''; if (list.length) { read(); runScanAny(list); } });
    take($('any-files'));
    $('any-tray').addEventListener('click', () => openPageTray({ title: '📸 Scan the pages', action: 'Read, mark and analyse', onDone: list => { read(); runScanAny(list); } }));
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
    document.querySelectorAll('#any-form .btn, #any-form input, #any-form select, #any-card .btn').forEach(el => { el.disabled = true; });
    let t = existing || null, saved = 0;
    try {
      anyStep(1);
      // ☁️ Saved first, one page at a time: the test is made before the first page goes up,
      // and each page is saved before the next is prepared. Closing the page, or a dropped
      // line, keeps every page already saved (Zhi Kai, 16 Dec 2026).
      const start = existing ? nextScanPage(existing) : 1;
      const pagesBox = $('any-pages');
      if (pagesBox) pagesBox.innerHTML = '';
      const caption = (p, html) => { const f = $('anyp-' + p); if (f) f.querySelector('figcaption').innerHTML = 'Page ' + p + '<br>' + html; };
      await eachPage(list, s => anyStatus(s, 4 + 14 * Math.min(1, saved / Math.max(1, list.length))), async jpeg => {
        if (!t) {
          anyStatus('Making the test…', 3);
          const made = await adminCall('scanNew', { subject: scanForm.subject, name: scanForm.name, level: scanForm.level, parentEmail: scanForm.parentEmail, bookingCode: scanForm.bookingCode, studentId: scanForm.studentId });
          t = made.test;
          scanForm.studentId = ''; studentRows = null;
          state.admin.tests.unshift(made.test);
        }
        const p = start + saved;
        if (pagesBox) pagesBox.insertAdjacentHTML('beforeend', '<figure id="anyp-' + p + '"><img src="' + jpeg + '" alt="Page ' + p + '"><figcaption>Page ' + p + '<br><span class="small muted">saving…</span></figcaption></figure>');
        anyStatus('Saving page ' + (saved + 1) + '…', 5 + 14 * Math.min(1, saved / Math.max(1, list.length)));
        await savePage(t.code, p, jpeg);
        saved++;
        caption(p, '<span class="small" style="color:var(--good)">saved ✓</span>');
      });
      if (!saved) throw new Error('no pages');
      scanForm.name = ''; scanForm.parentEmail = ''; scanForm.bookingCode = '';
      anyStep(2);
      anyStatus('All ' + plural(saved, 'page') + ' saved. Starting in the cloud…', 20);
      await startCloud(t.code);
      toast('☁️ ' + plural(saved, 'page') + ' saved. Reading and marking carry on in the cloud, even if you close this page.');
    } catch (error) {
      const kept = saved ? ' ' + plural(saved, 'page') + ' were saved and stay saved: add the rest, or read and mark the saved pages.' : '';
      anyStatus((error.code === 'pdf-reader' ? 'The PDF reader did not load. Try photos instead.' : errorText(error)) + kept, 0);
      toast((error.code ? errorText(error) : 'The scan could not be saved.') + kept, true);
      document.querySelectorAll('#any-form .btn, #any-form input, #any-form select, #any-card .btn').forEach(el => { el.disabled = false; });
      if (t && saved) { try { const d = await adminCall('get', { code: t.code }); setTimeout(() => openAdminTest(d), 2500); } catch (e) { /* stay */ } }
    }
  }
  // The next page number: after every page already saved (read or not), so adding more
  // never writes over a saved page that has not been read yet.
  function nextScanPage(t) {
    const saved = (state.adminTest && state.adminTest.test.code === t.code && state.adminTest.scansSaved) || [];
    return Math.max(saved.length ? Math.max(...saved) : 0, t.pagesRead || 0) + 1;
  }
  // A scanned-work test that has not been marked yet: carry on.
  function scanAnyCardHtml(t, data) {
    const saved = (data && data.scansSaved) || [];
    const c = data && data.cloud;
    const busy = c && (c.state === 'queued' || c.state === 'running');
    const unread = saved.length > (t.pagesRead || 0);
    const line = cloudLine(c);
    return '<section class="card no-print" id="any-card"><h2>📷 Scanned work</h2>'
      + '<p class="small">' + plural(saved.length, 'page') + ' saved · ' + plural(t.pagesRead || 0, 'page') + ' read · ' + plural(t.count, 'question') + ' found' + (t.school ? ' · ' + esc(t.school) : '') + (t.className ? ' · ' + esc(t.className) : '') + '.</p>'
      + (c && c.failedPages && c.failedPages.length ? '<p class="small" style="color:var(--bad)">Not read: page' + (c.failedPages.length > 1 ? 's ' : ' ') + c.failedPages.join(', ') + '. Add a clearer photo of ' + (c.failedPages.length > 1 ? 'them' : 'it') + '.</p>' : '')
      + '<p class="small' + (line ? '' : ' hidden') + '" id="cloud-line" aria-live="polite">' + esc(line) + '</p>'
      + '<div class="row" style="margin-top:8px"><label class="btn ghost small">📄 Add more pages<input type="file" id="any-more" accept="application/pdf,image/*" multiple hidden></label>'
      + '<button class="btn ghost small" type="button" id="any-more-tray">📸 Add photos</button>'
      + (!busy && (unread || t.count) ? '<button class="btn primary small" type="button" id="any-mark">✨ ' + (unread ? 'Read and mark the saved pages' : 'Mark and analyse') + '</button>' : '') + '</div>'
      + '<div id="any-pages" class="any-pages"></div><div id="any-progress" class="hidden"><div class="bar"><i id="any-bar" style="width:0%"></i></div><p class="small" id="any-status" aria-live="polite" style="margin-top:6px"></p></div></section>';
  }
  function wireScanAnyCard(t) {
    const more = $('any-more');
    if (more) more.addEventListener('change', () => { const list = [...more.files]; more.value = ''; if (list.length) runScanAny(list, t); });
    const moreTray = $('any-more-tray');
    if (moreTray) moreTray.addEventListener('click', () => openPageTray({ title: '📸 Add more pages', action: 'Save these pages', onDone: list => runScanAny(list, t) }));
    const mark = $('any-mark');
    if (mark) mark.addEventListener('click', async () => {
      mark.disabled = true;
      try { await startCloud(t.code); toast('☁️ Reading and marking in the cloud. You can close this page.'); }
      catch (error) { toast(errorText(error), true); mark.disabled = false; }
    });
  }
  // ✏️ The name, level, school and class (read from the scan, or typed), corrected.
  function openStudentEditor(t) {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = '<form class="modal" id="stu-form"><h2>✏️ Student details</h2>'
      + (t.auto && (t.auto.name === false || t.auto.level === false) ? '' : '<p class="small muted" style="margin-bottom:10px">Filled in from the scan. Correct anything Chung GPT misread.</p>')
      + '<label class="field"><span>Name</span><input id="stu-name" type="text" maxlength="60" required value="' + esc(t.student.name) + '"></label>'
      + '<div class="grid2"><label class="field"><span>Level</span><select id="stu-level">' + (t.level ? '' : '<option value="">Not recorded</option>') + (t.mode === 'scan' ? ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'] : (state.admin.levels[t.subject] || [])).map(l => '<option' + (t.level === l ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>'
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
  // 📸 The page tray: many photos in a row, or many from the gallery
  // ═══════════════════════════════════════════════════════════
  // Zhi Kai, 9 Dec 2026: "the scan should allow me to take many pictures or choose
  // multiple pictures from my gallery." A phone's file picker with capture takes ONE
  // photo per tap, so the tray collects pages: 📸 a live camera in the page with a
  // shutter for page after page (falls back to the phone's camera, one shot per tap,
  // where the browser has no camera access), 🖼 many photos from the gallery at once,
  // 📄 PDFs. Pages can be reordered and removed, then all go to be marked together.
  const TRAY_MAX = 40;
  function openPageTray({ title = 'Scan the pages', action = 'Mark these pages', start = null, onDone }) {
    const pages = [];   // { file, url }
    const bg = document.createElement('div');
    bg.className = 'modal-bg tray-bg';
    bg.innerHTML = '<div class="modal wide tray" role="dialog" aria-modal="true" aria-labelledby="tray-title">'
      + '<div class="row" style="align-items:center"><h2 class="grow" id="tray-title" style="margin:0">' + esc(title) + '</h2><button class="icon-btn" type="button" id="tray-x" aria-label="Close">✕</button></div>'
      + '<p class="small muted" style="margin:4px 0 var(--space-md)">Add the pages in order (cover first if there is one). Take them one after another, pick many from the gallery, or add a PDF. Use the arrows to fix the order.</p>'
      + '<div class="tray-add">'
      + '<button class="btn primary" type="button" id="tray-cam">📸 Take photos</button>'
      + '<label class="btn">🖼 Choose from gallery<input type="file" id="tray-gallery" accept="image/*" multiple hidden></label>'
      + '<label class="btn ghost">📄 PDF or files<input type="file" id="tray-files" accept="application/pdf,image/*" multiple hidden></label>'
      + '<label class="hidden"><input type="file" id="tray-snap" accept="image/*" capture="environment"></label></div>'
      + '<div id="tray-grid" class="tray-grid" aria-live="polite"></div>'
      + '<div class="row tray-foot"><span class="small muted grow" id="tray-count"></span><button class="btn ghost" type="button" id="tray-cancel">Cancel</button>'
      + '<button class="btn primary big" type="button" id="tray-go" disabled>✨ ' + esc(action) + '</button></div></div>';
    document.body.appendChild(bg);
    document.body.classList.add('tray-open');
    const grid = $('tray-grid');
    const isPdf = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
    const draw = () => {
      grid.innerHTML = pages.length ? pages.map((p, i) => '<figure class="tray-page" data-i="' + i + '">'
        + (isPdf(p.file) ? '<div class="tray-pdf">📄<span>' + esc((p.file.name || 'PDF').slice(0, 24)) + '</span></div>' : '<img src="' + p.url + '" alt="Page ' + (i + 1) + '">')
        + '<figcaption><b>' + (isPdf(p.file) ? 'PDF' : 'Page ' + (i + 1)) + '</b></figcaption>'
        + '<div class="tray-tools"><button type="button" data-move="-1" aria-label="Move earlier"' + (i === 0 ? ' disabled' : '') + '>◀</button>'
        + '<button type="button" data-del aria-label="Remove">✕</button>'
        + '<button type="button" data-move="1" aria-label="Move later"' + (i === pages.length - 1 ? ' disabled' : '') + '>▶</button></div></figure>').join('')
        : '<div class="tray-empty">No pages yet. Tap <b>📸 Take photos</b> to snap page after page, or choose several from the gallery.</div>';
      const photos = pages.filter(p => !isPdf(p.file)).length, pdfs = pages.length - photos;
      $('tray-count').textContent = pages.length ? [photos ? plural(photos, 'photo') : '', pdfs ? plural(pdfs, 'PDF') : ''].filter(Boolean).join(' + ') + ' ready' : '';
      $('tray-go').disabled = !pages.length;
      grid.querySelectorAll('[data-i]').forEach(fig => {
        const i = Number(fig.getAttribute('data-i'));
        fig.querySelector('[data-del]').addEventListener('click', () => { URL.revokeObjectURL(pages[i].url); pages.splice(i, 1); draw(); });
        fig.querySelectorAll('[data-move]').forEach(b => b.addEventListener('click', () => {
          const j = i + Number(b.getAttribute('data-move'));
          if (j < 0 || j >= pages.length) return;
          [pages[i], pages[j]] = [pages[j], pages[i]];
          draw();
        }));
      });
    };
    const add = files => {
      let skipped = 0;
      for (const file of files) {
        if (!file) continue;
        if (pages.length >= TRAY_MAX) { skipped++; continue; }
        if (!isPdf(file) && !/^image\//.test(file.type || 'image/')) { skipped++; continue; }
        pages.push({ file, url: URL.createObjectURL(file) });
      }
      if (skipped) toast(skipped + ' file' + (skipped === 1 ? ' was' : 's were') + ' left out (pictures and PDFs only, ' + TRAY_MAX + ' at most).', true);
      draw();
      grid.lastElementChild && grid.lastElementChild.scrollIntoView && grid.lastElementChild.scrollIntoView({ block: 'nearest' });
    };
    const pick = input => input.addEventListener('change', () => { const list = [...input.files]; input.value = ''; add(list); });
    pick($('tray-gallery')); pick($('tray-files'));
    // The phone's own camera, one shot per tap: the tray comes back after each page.
    const snap = $('tray-snap');
    snap.addEventListener('change', () => { const list = [...snap.files]; snap.value = ''; add(list); if (list.length) toast('Page ' + pages.length + ' added. Tap 📸 again for the next page.'); });
    $('tray-cam').addEventListener('click', () => {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.isSecureContext !== false) openLiveCamera({ count: () => pages.length, add: f => add([f]), fallback: () => snap.click() });
      else snap.click();
    });
    const close = () => {
      pages.forEach(p => URL.revokeObjectURL(p.url));
      bg.remove();
      document.body.classList.remove('tray-open');
    };
    $('tray-x').addEventListener('click', close);
    $('tray-cancel').addEventListener('click', () => { if (pages.length && !confirm('Leave without these ' + plural(pages.length, 'page') + '?')) return; close(); });
    $('tray-go').addEventListener('click', () => {
      const files = pages.map(p => p.file);
      close();
      onDone(files);
    });
    if (start) add(start);
    else draw();
    return { add, close };
  }
  // A live camera inside the page: tap the shutter for each page, as fast as you like.
  async function openLiveCamera({ count, add, fallback }) {
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1920 } } });
    } catch (error) {
      if (error && error.name === 'NotAllowedError') toast('Camera not allowed, so the phone\'s camera opens instead (one page per tap).', true);
      return fallback();
    }
    const box = document.createElement('div');
    box.className = 'cam';
    box.innerHTML = '<video id="cam-video" playsinline muted autoplay></video><div class="cam-frame" aria-hidden="true"></div><div class="cam-flash" id="cam-flash"></div>'
      + '<div class="cam-top"><span id="cam-count" class="cam-pill"></span><span class="cam-tip">Fill the frame with one page, flat and in good light</span></div>'
      + '<div class="cam-bar"><button type="button" class="cam-side" id="cam-done">✓ Done</button>'
      + '<button type="button" class="cam-shutter" id="cam-shot" aria-label="Take this page"><i></i></button>'
      + '<div class="cam-side cam-last" id="cam-last" aria-hidden="true"></div></div>';
    document.body.appendChild(box);
    const video = $('cam-video');
    video.srcObject = stream;
    try { await video.play(); } catch (e) { /* autoplay with muted is allowed */ }
    const showCount = () => { const n = count(); $('cam-count').textContent = n ? plural(n, 'page') + ' so far' : 'Page 1'; };
    showCount();
    let busy = false;
    const shoot = async () => {
      if (busy || !video.videoWidth) return;
      busy = true;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0);
      const flash = $('cam-flash');
      flash.classList.remove('on'); void flash.offsetWidth; flash.classList.add('on');
      if (navigator.vibrate) navigator.vibrate(30);
      const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.9));
      if (blob) {
        const n = count() + 1;
        add(new File([blob], 'page-' + n + '.jpg', { type: 'image/jpeg', lastModified: Date.now() }));
        const last = $('cam-last');
        last.style.backgroundImage = 'url(' + canvas.toDataURL('image/jpeg', 0.4) + ')';
        last.textContent = String(count());
      }
      showCount();
      busy = false;
    };
    const stop = () => {
      stream.getTracks().forEach(tr => tr.stop());
      box.remove();
      document.removeEventListener('keydown', keys);
    };
    const keys = e => { if (e.key === 'Escape') stop(); else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); shoot(); } };
    document.addEventListener('keydown', keys);
    $('cam-shot').addEventListener('click', shoot);
    $('cam-done').addEventListener('click', stop);
  }

  // ═══════════════════════════════════════════════════════════
  // ✂️ Cutting each scanned question's picture out of the page
  // ═══════════════════════════════════════════════════════════
  // Like CER's ⚡ Rapid add: Chung GPT gives a rectangle round each question's diagram
  // ([ymin, xmin, ymax, xmax] out of 1000), the page cuts it out, grows it out of any
  // ink it would slice through, and the JPEG becomes the question's picture. The
  // teacher can move or resize the rectangle afterwards (✂️ Picture).
  function loadImg(src) {
    return new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('image')); i.src = src; });
  }
  function boxToRect(box, W, H, margin) {
    const [y0, x0, y1, x1] = box;
    const mx = W * margin, my = H * margin;
    const x = Math.max(0, x0 / 1000 * W - mx), y = Math.max(0, y0 / 1000 * H - my);
    return { x, y, w: Math.min(W - x, (x1 - x0) / 1000 * W + 2 * mx), h: Math.min(H - y, (y1 - y0) / 1000 * H + 2 * my) };
  }
  // Grows the rectangle while its edge still runs through ink (a clipped label or line).
  function growOutOfInk(ctx, r, W, H) {
    const dark = (x, y, w, h) => {
      if (w < 1 || h < 1) return false;
      const d = ctx.getImageData(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 < 120) n++;
      return n > Math.max(2, (d.length / 4) * 0.004);
    };
    const step = Math.max(3, Math.round(Math.min(W, H) * 0.004));
    const maxX = W * 0.06, maxY = H * 0.04;
    let gl = 0, gr = 0, gt = 0, gb = 0;
    for (let round = 0; round < 40; round++) {
      let moved = false;
      if (gt < maxY && r.y > 0 && dark(r.x, r.y, r.w, 2)) { r.y = Math.max(0, r.y - step); r.h += step; gt += step; moved = true; }
      if (gb < maxY && r.y + r.h < H && dark(r.x, r.y + r.h - 2, r.w, 2)) { r.h = Math.min(H - r.y, r.h + step); gb += step; moved = true; }
      if (gl < maxX && r.x > 0 && dark(r.x, r.y, 2, r.h)) { r.x = Math.max(0, r.x - step); r.w += step; gl += step; moved = true; }
      if (gr < maxX && r.x + r.w < W && dark(r.x + r.w - 2, r.y, 2, r.h)) { r.w = Math.min(W - r.x, r.w + step); gr += step; moved = true; }
      if (!moved) break;
    }
    return r;
  }
  // The cut picture as a JPEG data URL (white frame round it), or '' when it cannot be cut.
  async function cutBox(pageSrc, box, { grow = true, margin = 0.012, info = null } = {}) {
    if (!Array.isArray(box) || box.length !== 4) return '';
    const img = await loadImg(pageSrc);
    const W = img.naturalWidth, H = img.naturalHeight;
    if (!W || !H) return '';
    const full = document.createElement('canvas');
    full.width = W; full.height = H;
    const ctx = full.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    let r = boxToRect(box, W, H, margin);
    if (r.w < 20 || r.h < 20) return '';
    if (grow) r = growOutOfInk(ctx, r, W, H);
    const scale = Math.min(1, 1400 / Math.max(r.w, r.h));
    const pad = 14;
    const out = document.createElement('canvas');
    out.width = Math.round(r.w * scale) + 2 * pad; out.height = Math.round(r.h * scale) + 2 * pad;
    const o = out.getContext('2d');
    o.fillStyle = '#fff'; o.fillRect(0, 0, out.width, out.height);
    o.drawImage(full, r.x, r.y, r.w, r.h, pad, pad, Math.round(r.w * scale), Math.round(r.h * scale));
    if (info) Object.assign(info, { r, scale, pad, W, H, w: out.width, h: out.height });
    return out.toDataURL('image/jpeg', 0.86);
  }
  async function uploadCrop(code, id, dataUrl, box, cut) {
    const body = { code, id, image: dataUrl ? dataUrl.replace(/^data:image\/jpeg;base64,/, '') : '', box: box || null };
    if (cut) body.cut = cut;
    return adminCall('scanCrop', body, { timeoutMs: 60000 });
  }
  // ── ✂️ The diagram alone (/test v1.10.0) ──
  // Zhi Kai, 16 Dec 2026: "In the current Diagnostic Test question 3, the image contains
  // the question number and duplicated wording ("John placed a pack...") as well as the
  // sausage diagram. The image should contain only the sausage diagram and its labels".
  // The reader's box is a first cut. A second, close look at that cut (scanFigure) finds
  // the drawing with its own labels, and the picture is cut again there: the question
  // number and the question's sentences stay out, because they are typed beside it.
  // The teacher's own ✂️ box is never cut again ('manual').
  const NOTE_TEXT = '[There is a diagram on the scanned page.]';
  function wordingOf(view) {
    return ((view && view.blocks) || []).filter(b => b.t === 'text').map(b => String(b.text || '').replace(NOTE_TEXT, '').trim()).filter(Boolean).join(' ').slice(0, 600);
  }
  async function cutInside(dataUrl, inner, padFrac = 0.015) {
    const img = await loadImg(dataUrl);
    const W = img.naturalWidth, H = img.naturalHeight;
    const y0 = Math.max(0, inner[0] / 1000 - padFrac), x0 = Math.max(0, inner[1] / 1000 - padFrac);
    const y1 = Math.min(1, inner[2] / 1000 + padFrac), x1 = Math.min(1, inner[3] / 1000 + padFrac);
    const sx = Math.round(x0 * W), sy = Math.round(y0 * H), sw = Math.max(1, Math.round((x1 - x0) * W)), sh = Math.max(1, Math.round((y1 - y0) * H));
    const pad = 14;
    const c = document.createElement('canvas');
    c.width = sw + 2 * pad; c.height = sh + 2 * pad;
    const o = c.getContext('2d');
    o.fillStyle = '#fff'; o.fillRect(0, 0, c.width, c.height);
    o.drawImage(img, sx, sy, sw, sh, pad, pad, sw, sh);
    return { dataUrl: c.toDataURL('image/jpeg', 0.88), part: [y0, x0, y1, x1] };
  }
  // → { dataUrl, box, tight } : the picture to keep, its box on the page, and whether the
  // second look took anything off. Any failure keeps the first cut.
  async function cleanCut(code, id, pageSrc, box) {
    const info = {};
    const first = await cutBox(pageSrc, box, { info });
    if (!first || window.__polymathTightCutOff) return { dataUrl: first, box, tight: false };
    let found = null;
    try { found = (await adminCall('scanFigure', { code, id, image: first.replace(/^data:image\/jpeg;base64,/, '') }, { timeoutMs: 70000 })).box; }
    catch (error) { if (error && (error.code === 'ai-limit' || error.code === 'too-many-scans')) throw error; found = null; }
    if (!Array.isArray(found) || found.length !== 4) return { dataUrl: first, box, tight: false };
    const area = ((found[2] - found[0]) * (found[3] - found[1])) / 1e6;
    if (!(area > 0.02 && area < 0.92)) return { dataUrl: first, box, tight: false };
    const inner = await cutInside(first, found);
    // Where that sits on the page, for the teacher's ✂️ editor next time.
    const { r, scale, pad, W, H, w, h } = info;
    const px = f => (f * w - pad) / scale, py = f => (f * h - pad) / scale;
    const pageBox = [
      Math.round(1000 * Math.max(0, r.y + py(inner.part[0])) / H), Math.round(1000 * Math.max(0, r.x + px(inner.part[1])) / W),
      Math.round(1000 * Math.min(H, r.y + py(inner.part[2])) / H), Math.round(1000 * Math.min(W, r.x + px(inner.part[3])) / W)];
    return { dataUrl: inner.dataUrl, box: pageBox, tight: true };
  }
  // ── 🎨 Every cut picture redrawn as a 2D worksheet diagram (/test v1.10.0) ──
  // Zhi Kai, 16 Dec 2026: "whenever a question image is cropped, automatically process it
  // using the /cer system … Use AI to generate a 2D diagram suitable for the worksheet. In
  // the student practice view, provide two buttons for each cropped image to toggle
  // between the original and processed versions."
  // The Science app in the hidden frame (the same one Rapid add uses, signed in with the
  // admin's account) redraws it: Nano Banana 3 first, ChatGPT Images behind it. The
  // redrawn picture is saved beside the original (scanRedrawn); students see Redrawn,
  // with an Original button.
  const redrawQ = { jobs: [], keys: new Set(), busy: false, told: false, done: 0, onDone: null };
  window.__polymathRedraw = redrawQ;
  function redrawPicture(code, id, dataUrl, of, wording, onDone) {
    if (window.__polymathRedrawOff || !dataUrl || !of) return;
    const key = code + ':' + id + ':' + of;
    if (redrawQ.keys.has(key)) return;
    redrawQ.keys.add(key);
    redrawQ.jobs.push({ code, id, dataUrl, of, wording });
    if (onDone) redrawQ.onDone = onDone;
    runRedraws();
  }
  function askFrameToRedraw(el, job) {
    return new Promise((resolve, reject) => {
      const stop = setTimeout(() => { window.removeEventListener('message', onMsg); reject(Object.assign(new Error('redraw-timeout'), { code: 'redraw-timeout' })); }, window.__polymathRedrawWaitMs || 240000);
      function onMsg(e) {
        if (e.source !== el.contentWindow || e.origin !== location.origin || !e.data || e.data.type !== 'polymath-test-redraw-done' || e.data.id !== job.id) return;
        clearTimeout(stop); window.removeEventListener('message', onMsg);
        if (typeof e.data.dataUrl === 'string' && /^data:image\/(png|jpeg);base64,/.test(e.data.dataUrl)) resolve(e.data.dataUrl);
        else reject(Object.assign(new Error(String(e.data.error || 'redraw-failed')), { code: 'redraw-failed', said: String(e.data.error || '') }));
      }
      window.addEventListener('message', onMsg);
      el.contentWindow.postMessage({ type: 'polymath-test-redraw', id: job.id, dataUrl: job.dataUrl, wording: job.wording || '' }, location.origin);
    });
  }
  async function toJpeg(dataUrl, maxSide = 1400) {
    const img = await loadImg(dataUrl);
    const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const o = c.getContext('2d');
    o.fillStyle = '#fff'; o.fillRect(0, 0, c.width, c.height);
    o.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.88);
  }
  async function runRedraws() {
    if (redrawQ.busy) return;
    redrawQ.busy = true;
    const codes = new Set();
    try {
      while (redrawQ.jobs.length) {
        const job = redrawQ.jobs.shift();
        try {
          const el = await rapidFrameReady();
          const drawn = await toJpeg(await askFrameToRedraw(el, job));
          await adminCall('scanRedrawn', { code: job.code, id: job.id, image: drawn.replace(/^data:image\/jpeg;base64,/, ''), of: job.of }, { timeoutMs: 60000 });
          redrawQ.done++; codes.add(job.code);
        } catch (error) {
          // A picture cut again since stays as it is; anything else is said once.
          if (error && error.code === 'picture-changed') continue;
          if (!redrawQ.told) { redrawQ.told = true; toast('🎨 A picture could not be redrawn: ' + (error && error.said ? error.said : errorText(error)) + ' The original picture stays.', true); }
          if (error && (error.code === 'rapid-frame-not-ready' || error.code === 'ai-limit')) { redrawQ.jobs.length = 0; break; }
        }
      }
    } finally { redrawQ.busy = false; }
    if (codes.size) {
      toast('🎨 ' + plural(redrawQ.done, 'picture') + ' redrawn as worksheet diagrams. Students see Redrawn, with an Original button.');
      redrawQ.done = 0;
      const cb = redrawQ.onDone;
      if (cb) { try { cb([...codes]); } catch (e) { /* the next refresh shows it */ } }
    }
  }
  // After reading: every question with a diagram gets its picture cut from its page.
  async function cropPages(code, boxesByPage, imageOf, status) {
    const jobs = [];
    // 🖼 A question the reader saw a diagram in but drew no box round (b.whole) is cut
    // whole, so it never shows "[There is a diagram on the scanned page.]" without it.
    for (const [page, list] of boxesByPage) for (const b of list) if (b.figure || (b.whole && b.box)) jobs.push({ page, b, box: b.figure || b.box });
    let done = 0;
    for (const job of jobs) {
      status('✂️ Cutting out picture ' + (done + 1) + ' of ' + jobs.length + ' (Q' + (job.b.label || job.b.n) + ')…', done / Math.max(1, jobs.length));
      try {
        const src = imageOf(job.page);
        const cut = src ? await cleanCut(code, job.b.id, src, job.box) : null;
        if (cut && cut.dataUrl) {
          const saved = await uploadCrop(code, job.b.id, cut.dataUrl, cut.box, cut.tight ? 'tight' : '');
          redrawPicture(code, job.b.id, cut.dataUrl, saved && saved.url, wordingOf({ blocks: (job.b.text ? [{ t: 'text', text: job.b.text }] : []) }), redrawRefresh);
        }
      } catch (error) { if (error && (error.code === 'too-many-scans' || error.code === 'ai-limit')) break; /* a picture that will not cut stays as text */ }
      done++;
    }
    return jobs.length;
  }

  // The teacher's ✂️ Picture: the page, a rectangle to move and resize, Save.
  async function openCropEditor(t, q) {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal wide crop-modal" role="dialog" aria-modal="true"><div class="row" style="align-items:center"><h2 class="grow" style="margin:0">✂️ Picture for question ' + q.n + (q.label ? ' (' + esc(q.label) + ')' : '') + '</h2>'
      + '<button class="icon-btn" type="button" id="crop-x" aria-label="Close">✕</button></div>'
      + '<p class="small muted" style="margin:4px 0 10px">Drag the box over the diagram (or the whole question); drag a corner to resize. The picture is what students see in the report, the mistake bank and practice sheets.</p>'
      + '<div class="crop-stage" id="crop-stage"><div class="center muted" style="padding:40px"><span class="spinner"></span> Loading page ' + q.crop.page + '…</div></div>'
      + '<div class="row" style="margin-top:var(--space-md)">'
      + (q.crop.box ? '<button class="btn ghost small" type="button" id="crop-whole">▭ Whole question</button>' : '')
      + (q.crop.figure ? '<button class="btn ghost small" type="button" id="crop-fig">🖼 Diagram only</button>' : '')
      + (q.crop.url ? '<button class="btn danger small" type="button" id="crop-del">🗑 No picture</button>' : '')
      + '<span class="grow"></span><button class="btn primary" type="button" id="crop-save" disabled>Save picture</button></div></div>';
    document.body.appendChild(bg);
    const close = () => bg.remove();
    $('crop-x').addEventListener('click', close);
    let page = '';
    try { page = 'data:image/jpeg;base64,' + (await adminCall('scanImage', { code: t.code, page: q.crop.page })).image; }
    catch (error) { toast(errorText(error), true); close(); return; }
    const stage = $('crop-stage');
    stage.innerHTML = '<img id="crop-img" alt="Scanned page ' + q.crop.page + '" src="' + page + '"><div class="crop-box" id="crop-box">'
      + ['nw', 'ne', 'sw', 'se'].map(c => '<i class="crop-h ' + c + '" data-h="' + c + '"></i>').join('') + '</div>';
    await loadImg(page);
    const boxEl = $('crop-box'), imgEl = $('crop-img');
    let b = (q.crop.figure || q.crop.box || [300, 200, 600, 800]).slice();
    const draw = () => {
      boxEl.style.top = (b[0] / 10) + '%'; boxEl.style.left = (b[1] / 10) + '%';
      boxEl.style.height = ((b[2] - b[0]) / 10) + '%'; boxEl.style.width = ((b[3] - b[1]) / 10) + '%';
    };
    draw();
    $('crop-save').disabled = false;
    let drag = null;
    const toUnits = e => { const r = imgEl.getBoundingClientRect(); return [(e.clientY - r.top) / r.height * 1000, (e.clientX - r.left) / r.width * 1000]; };
    boxEl.addEventListener('pointerdown', e => {
      e.preventDefault();
      boxEl.setPointerCapture(e.pointerId);
      drag = { h: e.target.getAttribute('data-h') || 'move', at: toUnits(e), start: b.slice() };
    });
    boxEl.addEventListener('pointermove', e => {
      if (!drag) return;
      const [y, x] = toUnits(e);
      const dy = y - drag.at[0], dx = x - drag.at[1], s = drag.start, clamp = v => Math.max(0, Math.min(1000, v));
      if (drag.h === 'move') {
        const h = s[2] - s[0], w = s[3] - s[1];
        const top = Math.max(0, Math.min(1000 - h, s[0] + dy)), left = Math.max(0, Math.min(1000 - w, s[1] + dx));
        b = [top, left, top + h, left + w];
      } else {
        const nb = s.slice();
        if (drag.h.includes('n')) nb[0] = Math.min(clamp(s[0] + dy), s[2] - 20);
        if (drag.h.includes('s')) nb[2] = Math.max(clamp(s[2] + dy), s[0] + 20);
        if (drag.h.includes('w')) nb[1] = Math.min(clamp(s[1] + dx), s[3] - 20);
        if (drag.h.includes('e')) nb[3] = Math.max(clamp(s[3] + dx), s[1] + 20);
        b = nb;
      }
      draw();
    });
    const end = () => { drag = null; };
    boxEl.addEventListener('pointerup', end);
    boxEl.addEventListener('pointercancel', end);
    const whole = $('crop-whole'); if (whole) whole.addEventListener('click', () => { b = q.crop.box.slice(); draw(); });
    const fig = $('crop-fig'); if (fig) fig.addEventListener('click', () => { b = q.crop.figure.slice(); draw(); });
    const done = async (dataUrl, okText) => {
      try {
        const saved = await uploadCrop(t.code, q.id, dataUrl, dataUrl ? b.map(Math.round) : null, dataUrl ? 'manual' : '');
        if (dataUrl) redrawPicture(t.code, q.id, dataUrl, saved && saved.url, wordingOf(q.view), redrawRefresh);
        close();
        openAdminTest(await adminCall('get', { code: t.code }));
        toast(okText);
      } catch (error) { toast(errorText(error), true); $('crop-save').disabled = false; }
    };
    const del = $('crop-del'); if (del) del.addEventListener('click', () => done('', 'Picture removed.'));
    $('crop-save').addEventListener('click', async () => {
      $('crop-save').disabled = true; $('crop-save').innerHTML = '<span class="spinner"></span> Saving…';
      const cut = await cutBox(page, b.map(Math.round), { grow: false, margin: 0 });
      if (!cut) { toast('That box is too small.', true); $('crop-save').disabled = false; $('crop-save').textContent = 'Save picture'; return; }
      done(cut, 'Picture saved.');
    });
  }

  // ═══════════════════════════════════════════════════════════
  // 📝 Practice sheets from the mistake bank
  // ═══════════════════════════════════════════════════════════
  // The student (or the teacher) picks mistakes; they become a new test on the
  // student's record: done on the screen with the pen, or printed as an A4 worksheet
  // with the cover and scanned. When it is marked, each one moves on: fixed, mastered.
  function practiceCandidates(subject, topic) {
    const H = student.home;
    return H.mistakes.filter(m => m.status !== 'mastered' && (!subject || m.subject === subject) && (!topic || m.topic === topic))
      .sort((a, b) => (a.status === b.status ? 0 : a.status === 'open' ? -1 : 1));
  }
  function openPracticeMaker() {
    const H = student.home, f = student.filter;
    const subjects = [...new Set(H.mistakes.filter(m => m.status !== 'mastered').map(m => m.subject))];
    if (!subjects.length) { toast('Nothing to practise: every mistake is mastered. 🎉'); return; }
    const pick = { subject: f.subject && subjects.includes(f.subject) ? f.subject : subjects[0], topic: f.topic || '', count: 10 };
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    const draw = () => {
      const topics = [...new Set(practiceCandidates(pick.subject, '').map(m => m.topic))].sort();
      if (pick.topic && !topics.includes(pick.topic)) pick.topic = '';
      const list = practiceCandidates(pick.subject, pick.topic);
      const n = Math.min(pick.count, list.length);
      bg.innerHTML = '<div class="modal" role="dialog" aria-modal="true"><div class="row" style="align-items:center"><h2 class="grow" style="margin:0">📝 Make a practice sheet</h2><button class="icon-btn" type="button" id="pm-x" aria-label="Close">✕</button></div>'
        + '<p class="small muted" style="margin:6px 0 12px">Your mistakes become a new worksheet. Do it here with the pen, or print it with the cover. When it is marked, the ones you get right move on to 🔧 fixed and 🏆 mastered.</p>'
        + (subjects.length > 1 ? '<div class="seg" id="pm-subject" style="margin-bottom:10px">' + subjects.map(s => '<button type="button" data-v="' + s + '" class="' + (pick.subject === s ? 'on' : '') + '">' + (s === 'math' ? '➗ Maths' : '🔬 Science') + '</button>').join('') + '</div>' : '')
        + '<div class="grid2"><label class="field"><span>Topic</span><select id="pm-topic"><option value="">All topics</option>' + topics.map(t => '<option' + (pick.topic === t ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></label>'
        + '<label class="field"><span>Questions</span><select id="pm-count">' + [5, 8, 10, 12, 15, 20].map(c => '<option' + (c === pick.count ? ' selected' : '') + '>' + c + '</option>').join('') + '</select></label></div>'
        + '<p class="small">' + (n ? '<b>' + plural(n, 'question') + '</b>: ' + list.slice(0, n).filter(m => m.status === 'open').length + ' to fix, ' + list.slice(0, n).filter(m => m.status === 'fixed').length + ' to master.' : 'No mistakes left on this topic.') + '</p>'
        + '<div class="row" style="margin-top:var(--space-md)"><button class="btn ghost" type="button" id="pm-cancel">Cancel</button><span class="grow"></span><button class="btn primary" type="button" id="pm-go"' + (n ? '' : ' disabled') + '>Make the sheet</button></div></div>';
      $('pm-x').addEventListener('click', () => bg.remove());
      $('pm-cancel').addEventListener('click', () => bg.remove());
      bg.querySelectorAll('#pm-subject [data-v]').forEach(b => b.addEventListener('click', () => { pick.subject = b.getAttribute('data-v'); pick.topic = ''; draw(); }));
      $('pm-topic').addEventListener('change', () => { pick.topic = $('pm-topic').value; draw(); });
      $('pm-count').addEventListener('change', () => { pick.count = Number($('pm-count').value); draw(); });
      $('pm-go').addEventListener('click', async () => {
        const go = $('pm-go');
        go.disabled = true; go.innerHTML = '<span class="spinner"></span> Making it…';
        try {
          const data = await studentCall('practice', { keys: list.slice(0, n).map(m => m.key) });
          bg.remove();
          practiceReady(data.code, n);
          studentDashboard('tests', { quiet: true }).catch(() => {});
        } catch (error) { toast(errorText(error), true); go.disabled = false; go.textContent = 'Make the sheet'; }
      });
    };
    document.body.appendChild(bg);
    draw();
  }
  function practiceReady(code, n) {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal center" role="dialog" aria-modal="true"><div class="hero-mark" style="background:var(--good-bg)">📝</div><h2>Your practice sheet is ready</h2>'
      + '<p class="muted">' + plural(n, 'question') + ' from your mistake bank · code <b class="mono">' + esc(code) + '</b></p>'
      + '<div class="row" style="justify-content:center;margin-top:var(--space-md)"><a class="btn primary" href="./?c=' + esc(code) + '">✏️ Do it here with the pen</a>'
      + '<button class="btn" type="button" id="pr-print">🖨 Print / PDF worksheet</button></div>'
      + '<p class="small muted" style="margin-top:10px">Printed? Hand it to your teacher to scan, and it is marked the same way.</p>'
      + '<button class="btn ghost small" type="button" id="pr-close" style="margin-top:8px">Later</button></div>';
    document.body.appendChild(bg);
    $('pr-close').addEventListener('click', () => bg.remove());
    $('pr-print').addEventListener('click', async e => { e.currentTarget.disabled = true; await printPractice(code); bg.remove(); });
  }
  // The student prints a practice sheet: the same A4 worksheet, the cover, the QR codes
  // (so the teacher can scan it), no answer key.
  async function printPractice(code) {
    try {
      const data = await api('open', { code: code.replace(/-/g, '') });
      const t = Object.assign({}, data.test, { code: code.replace(/-/g, ''), show: data.test.code, totalMarks: data.questions.reduce((s, q) => s + (Number(q.marks) || 0), 0) });
      const saved = Object.assign({}, paperOpts);
      Object.assign(paperOpts, { cover: true, name: true, qr: true, key: false, coverEdit: null });
      toast('Laying out the worksheet…');
      try {
        const me = student.me || savedStudent();
        const result = await printWorksheet(t, { questions: data.questions }, () => {},
          (pages, cover) => api('practicePrint', { id: me.id, session: me.session, code: t.code, pages, cover }));
        toast('Worksheet ready: ' + plural(result.pages, 'page') + '. Choose Save as PDF to keep it.');
      } finally { Object.assign(paperOpts, saved); }
    } catch (error) { toast(error && error.code ? errorText(error) : 'The worksheet could not be laid out.', true); }
  }

  // ═══════════════════════════════════════════════════════════
  // 👥 Master Class students
  // ═══════════════════════════════════════════════════════════
  // The teacher makes each Master Class student an account (👥 Students): a login ID
  // like ava482 and a 6-digit PIN. The student signs in at /test and sees their tests,
  // their progress by topic and learning objective over every test, and a mistake bank
  // to try again (open → fixed → mastered, like the tutor app). Every marked result of a
  // student goes to admin@polymathlc.com.sg (the server sends it).
  const STUDENT_KEY = 'polymath-test-student-v1';
  const STUDENT_LEVELS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'];
  const SUBJECT_WORD = { math: 'Maths', science: 'Science' };
  const MISTAKE_INFO = {
    open: { icon: '📕', label: 'To fix', tip: 'Not right yet. Try it again.' },
    fixed: { icon: '🔧', label: 'Fixed once', tip: 'Right once. Get it right again on another day to master it.' },
    mastered: { icon: '🏆', label: 'Mastered', tip: 'Right twice. This mistake will not happen again.' }
  };
  const ERROR_WORDS = { concept: 'Concept', method: 'Method', careless: 'Careless slip', incomplete: 'Not finished', misread: 'Misread the question', blank: 'Left blank', other: 'Other' };
  const student = { me: null, home: null, tab: 'tests', filter: { status: 'open', subject: '', topic: '' }, open: '' };

  function savedStudent() {
    try {
      const v = JSON.parse(localStorage.getItem(STUDENT_KEY) || 'null');
      return v && typeof v.id === 'string' && typeof v.session === 'string' ? v : null;
    } catch (e) { return null; }
  }
  function keepStudent(v) {
    try { if (v) localStorage.setItem(STUDENT_KEY, JSON.stringify(v)); else localStorage.removeItem(STUDENT_KEY); } catch (e) { /* private mode */ }
  }
  function levelWord(l) { return /^P\d$/.test(l || '') ? 'Primary ' + l.slice(1) : (l || ''); }
  function pctOf(v) { return v === null || v === undefined ? '–' : v + '%'; }
  function bandOfPct(p) { return p === null || p === undefined ? '' : p >= 75 ? 'strong' : p >= 50 ? 'developing' : 'needs'; }
  function changeChip(n, unit) {
    if (n === null || n === undefined) return '<span class="change none">first try</span>';
    const cls = n > 0 ? 'up' : n < 0 ? 'down' : 'flat';
    return '<span class="change ' + cls + '">' + (n > 0 ? '▲ +' + n : n < 0 ? '▼ ' + Math.abs(n) : '＝ 0') + (unit || '') + '</span>';
  }
  function spinnerCard(textValue) {
    return '<div class="card center" style="margin-top:var(--space-xl)"><span class="spinner" style="display:inline-block;width:28px;height:28px;border:3px solid var(--deep);border-right-color:transparent;border-radius:50%;animation:spin .8s linear infinite"></span>'
      + (textValue ? '<p class="muted" style="margin-top:10px">' + esc(textValue) + '</p>' : '') + '</div>';
  }

  // ─── Charts (plain SVG, no library) ───
  // The score line: one dot per marked test, 0 to 100%, coloured by band.
  function scoreChart(timeline, { height = 220 } = {}) {
    const pts = (timeline || []).filter(t => t.pct !== null && t.pct !== undefined);
    if (!pts.length) return '<p class="muted small">The score line starts after the first marked test.</p>';
    const W = 640, H = height, L = 40, R = 16, T = 16, B = 46;
    const x = i => pts.length === 1 ? (L + (W - R)) / 2 : L + i * ((W - L - R) / (pts.length - 1));
    const y = p => T + (100 - p) * ((H - T - B) / 100);
    const grid = [0, 25, 50, 75, 100].map(g => '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(g) + '" y2="' + y(g) + '" class="grid' + (g === 75 || g === 50 ? ' band-line' : '') + '"/>'
      + '<text x="' + (L - 8) + '" y="' + (y(g) + 4) + '" text-anchor="end">' + g + '%</text>').join('');
    const bands = '<rect x="' + L + '" y="' + y(100) + '" width="' + (W - L - R) + '" height="' + (y(75) - y(100)) + '" class="zone strong"/>'
      + '<rect x="' + L + '" y="' + y(75) + '" width="' + (W - L - R) + '" height="' + (y(50) - y(75)) + '" class="zone developing"/>'
      + '<rect x="' + L + '" y="' + y(50) + '" width="' + (W - L - R) + '" height="' + (y(0) - y(50)) + '" class="zone needs"/>';
    const line = pts.length > 1 ? '<polyline class="score-line" points="' + pts.map((p, i) => x(i).toFixed(1) + ',' + y(p.pct).toFixed(1)).join(' ') + '"/>' : '';
    const every = Math.max(1, Math.ceil(pts.length / 8));
    const anchor = i => pts.length > 1 && i === 0 ? 'start' : pts.length > 1 && i === pts.length - 1 ? 'end' : 'middle';
    const dots = pts.map((p, i) => '<g class="pt"><circle cx="' + x(i).toFixed(1) + '" cy="' + y(p.pct).toFixed(1) + '" r="6" class="dot-' + (p.band || bandOfPct(p.pct)) + '"/>'
      + '<text x="' + x(i).toFixed(1) + '" y="' + (y(p.pct) - 11).toFixed(1) + '" text-anchor="middle" class="val">' + p.pct + '%</text>'
      + (i % every === 0 || i === pts.length - 1 ? '<text x="' + x(i).toFixed(1) + '" y="' + (H - B + 18) + '" text-anchor="' + anchor(i) + '">' + esc(new Date(p.dateMs || 0).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })) + '</text>'
        + '<text x="' + x(i).toFixed(1) + '" y="' + (H - B + 34) + '" text-anchor="' + anchor(i) + '" class="sub">' + esc((SUBJECT_WORD[p.subject] || '') + ' ' + (p.level || '')) + '</text>' : '')
      + '<title>' + esc(fmtDate(p.dateMs) + ' · ' + (SUBJECT_WORD[p.subject] || '') + ' ' + (p.level || '') + ' · ' + fmtMark(p.got) + '/' + fmtMark(p.total) + ' (' + p.pct + '%)') + '</title></g>').join('');
    return '<svg class="score-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Score in each test">' + bands + grid + line + dots + '</svg>';
  }
  // A tiny trend line for a table row.
  function sparkline(history) {
    const pts = (history || []).filter(h => h.pct !== null && h.pct !== undefined);
    if (pts.length < 2) return '';
    const W = 72, H = 22;
    const xy = pts.map((h, i) => (i * (W - 4) / (pts.length - 1) + 2).toFixed(1) + ',' + (H - 2 - h.pct * (H - 4) / 100).toFixed(1));
    const last = pts[pts.length - 1];
    return '<svg class="spark" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true"><polyline points="' + xy.join(' ') + '"/>'
      + '<circle cx="' + xy[xy.length - 1].split(',')[0] + '" cy="' + xy[xy.length - 1].split(',')[1] + '" r="2.6" class="dot-' + bandOfPct(last.pct) + '"/></svg>';
  }

  // ─── Progress (the same view for the student and the teacher) ───
  function progressHtml(p, { who = 'you', counts = null } = {}) {
    if (!p || !p.tests) {
      return '<section class="card center"><div class="hero-mark" style="background:var(--line-soft)">📈</div><h2>No marked tests yet</h2>'
        + '<p class="muted">' + (who === 'you' ? 'Your progress shows here after your first test is marked.' : 'Progress shows here once a test linked to this student is marked.') + '</p></section>';
    }
    const subjects = [...new Set(p.topics.map(t => t.subject))];
    const tiles = '<div class="stat-tiles">'
      + '<div class="stat-tile"><b>' + p.tests + '</b><span>' + (p.tests === 1 ? 'test marked' : 'tests marked') + '</span></div>'
      + '<div class="stat-tile ' + bandOfPct(p.average) + '"><b>' + pctOf(p.average) + '</b><span>average over all tests</span></div>'
      + '<div class="stat-tile ' + bandOfPct(p.latest) + '"><b>' + pctOf(p.latest) + '</b><span>latest test ' + (p.change === null || p.change === undefined ? '' : changeChip(p.change, ' pts since the first')) + '</span></div>'
      + '<div class="stat-tile strong"><b>' + p.secure + '<small> / ' + p.objectives.length + '</small></b><span>learning objectives secure</span></div>'
      + (counts ? '<div class="stat-tile"><b>' + counts.mastered + '<small> / ' + counts.total + '</small></b><span>mistakes mastered</span></div>' : '')
      + '</div>';
    const weak = p.weakest && p.weakest.length ? '<p class="small" style="margin-top:var(--space-sm)">🎯 <b>Work on next:</b> ' + p.weakest.map(esc).join(' · ') + '</p>' : '<p class="small" style="margin-top:var(--space-sm)">🌟 Every topic tested is strong in the latest test.</p>';
    const topicTable = subj => {
      const rows = p.topics.filter(t => t.subject === subj);
      return '<div class="table-scroll"><table class="marks progress-table"><thead><tr><th>' + esc(SUBJECT_WORD[subj] || subj) + ' topic</th><th class="num">Tests</th><th class="num">Latest</th><th class="num">Best</th><th class="num">All tests</th><th>Change</th><th>Trend</th><th>Now</th></tr></thead><tbody>'
        + rows.map(t => '<tr><td><b>' + esc(t.topic) + '</b>' + meter({ pct: t.latest, band: t.band }) + '</td><td class="num">' + t.tests + '</td><td class="num">' + pctOf(t.latest) + '</td><td class="num">' + pctOf(t.best) + '</td>'
          + '<td class="num">' + fmtMark(t.got) + ' / ' + fmtMark(t.total) + '</td><td>' + (t.tests > 1 ? changeChip(t.change, '') : '<span class="change none">once</span>') + '</td><td>' + sparkline(t.history) + '</td><td>' + bandChip(t.band) + '</td></tr>').join('')
        + '</tbody></table></div>';
    };
    const objectiveTable = subj => {
      const rows = p.objectives.filter(o => o.subject === subj);
      if (!rows.length) return '';
      const groups = new Map();
      for (const o of rows) { if (!groups.has(o.topic)) groups.set(o.topic, []); groups.get(o.topic).push(o); }
      return '<details class="lo-details"' + (rows.length <= 12 ? ' open' : '') + '><summary>🎯 ' + esc(SUBJECT_WORD[subj] || subj) + ' learning objectives (' + rows.length + ', ' + rows.filter(o => o.band === 'strong').length + ' secure)</summary>'
        + '<div class="table-scroll"><table class="marks progress-table"><thead><tr><th>Learning objective</th><th class="num">Tests</th><th class="num">Latest</th><th class="num">Best</th><th>Change</th><th>Now</th></tr></thead><tbody>'
        + [...groups.entries()].map(([topic, list]) => '<tr class="group-row"><td colspan="6">' + esc(topic) + '</td></tr>'
          + list.map(o => '<tr><td>' + esc(o.text.charAt(0).toUpperCase() + o.text.slice(1)) + (/^(P\d|[a-z]+-)/.test(o.id) ? '<span class="obj-topic">' + esc(o.id) + '</span>' : '') + '</td>'
            + '<td class="num">' + o.tests + '</td><td class="num">' + pctOf(o.latest) + '</td><td class="num">' + pctOf(o.best) + '</td><td>' + (o.tests > 1 ? changeChip(o.change, '') : '<span class="change none">once</span>') + '</td><td>' + bandChip(o.band) + '</td></tr>').join('')).join('')
        + '</tbody></table></div></details>';
    };
    return '<section class="card"><h2>📈 Progress over every test</h2>' + tiles + scoreChart(p.timeline) + weak + '</section>'
      + subjects.map(s => '<section class="card"><h2>' + (s === 'math' ? '➗' : '🔬') + ' ' + esc(SUBJECT_WORD[s] || s) + ' by topic and learning objective</h2>' + topicTable(s) + objectiveTable(s)
        + '<p class="small muted" style="margin-top:8px">Latest = the most recent test with that topic. Strong: 75% and above · Developing: 50% to 74% · Needs work: below 50%</p></section>').join('');
  }

  // ═══════════════════════════════════════════════════════════
  // The student's side: sign in, dashboard, mistake bank
  // ═══════════════════════════════════════════════════════════
  async function studentCall(action, body = {}) {
    const me = student.me || savedStudent();
    if (!me) throw Object.assign(new Error('signed-out'), { code: 'signed-out' });
    try {
      return await api(action, Object.assign({ id: me.id, session: me.session }, body));
    } catch (error) {
      if (error.code === 'signed-out') { keepStudent(null); student.me = null; }
      throw error;
    }
  }
  function studentSignIn(message, prefill) {
    stopClock();
    setSubject('');
    document.body.classList.remove('is-admin');
    $('header-sub').textContent = 'Master Class';
    $('print-btn').classList.add('hidden');
    app.className = '';
    const last = savedStudent();
    app.innerHTML = '<div class="fade-in"><form class="card center" id="stu-in" style="margin-top:var(--space-xl)">'
      + '<div class="hero-mark" style="background:var(--accent)">🎓</div><h1>Master Class sign in</h1>'
      + '<p class="lead">Your teacher gave you a login ID and a 6-digit PIN.</p>'
      + '<div style="max-width:340px;margin:var(--space-lg) auto 0;text-align:left">'
      + '<label class="field"><span>Login ID</span><input id="stu-id" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="15" placeholder="e.g. ava482" value="' + esc(prefill || (last && last.id) || '') + '"></label>'
      + '<label class="field"><span>PIN</span><input id="stu-pin" class="pin-input" type="password" inputmode="numeric" autocomplete="current-password" maxlength="6" placeholder="••••••"></label>'
      + '<button class="btn primary big" style="width:100%" type="submit" id="stu-go">Sign in</button>'
      + (message ? '<p class="small" style="color:var(--bad);margin-top:var(--space-sm)">' + esc(message) + '</p>' : '')
      + '</div></form>'
      + '<p class="center small muted">Forgot your PIN? Ask your teacher for a new one. · Have a test code? <a href="./" id="to-code">Type it here</a></p></div>';
    $('to-code').addEventListener('click', e => { e.preventDefault(); if (history.replaceState) history.replaceState(null, '', location.pathname); home(); });
    const pin = $('stu-pin');
    pin.addEventListener('input', () => { pin.value = pin.value.replace(/\D/g, '').slice(0, 6); });
    $('stu-in').addEventListener('submit', async e => {
      e.preventDefault();
      const id = $('stu-id').value.trim().toLowerCase().replace(/\s+/g, '');
      if (!/^[a-z]{1,12}\d{3}$/.test(id)) { toast('A login ID is letters then 3 numbers, like ava482.', true); return; }
      if (!/^\d{6}$/.test(pin.value)) { toast('The PIN has 6 numbers.', true); return; }
      const go = $('stu-go');
      go.disabled = true; go.innerHTML = '<span class="spinner"></span> Signing in…';
      try {
        const data = await api('login', { id, pin: pin.value });
        student.me = { id: data.id, session: data.session, name: data.student.name };
        keepStudent(student.me);
        const practice = new URLSearchParams(location.search).get('practice') === '1';
        if (history.replaceState) history.replaceState(null, '', location.pathname + (practice ? '?me&practice=1' : '?me'));
        studentDashboard(practice ? 'mistakes' : 'tests');
      } catch (error) {
        go.disabled = false; go.textContent = 'Sign in';
        pin.value = '';
        toast(errorText(error), true);
      }
    });
    (prefill || (last && last.id) ? pin : $('stu-id')).focus();
  }
  async function studentDashboard(tab, { quiet = false } = {}) {
    if (tab) student.tab = tab;
    student.me = student.me || savedStudent();
    if (!student.me) return studentSignIn();
    stopClock();
    document.body.classList.remove('is-admin');
    $('print-btn').classList.add('hidden');
    app.className = 'wide';
    if (!quiet || !student.home) app.innerHTML = spinnerCard('Opening your dashboard…');
    try {
      student.home = await studentCall('home');
    } catch (error) {
      if (error.code === 'signed-out') return studentSignIn('Please sign in again.');
      app.innerHTML = '<div class="card center"><p>' + esc(errorText(error)) + '</p><button class="btn" id="retry">Try again</button></div>';
      $('retry').addEventListener('click', () => studentDashboard());
      return;
    }
    drawStudentDashboard();
  }
  function drawStudentDashboard() {
    const H = student.home, s = H.student;
    setSubject('');
    $('header-sub').textContent = s.name + ' · ' + (s.group || 'Master Class');
    const toDo = H.tests.filter(t => t.canSit).length;
    const first = s.name.split(' ')[0];
    app.innerHTML = '<div class="card student-hero"><div class="row" style="align-items:center">'
      + '<div class="avatar">' + esc(first.charAt(0).toUpperCase()) + '</div>'
      + '<div class="grow"><div class="small muted">' + esc(s.group || 'Master Class') + ' · ' + esc(levelWord(s.level)) + '</div><h1 style="margin:0">Hi ' + esc(first) + '!</h1>'
      + '<div class="small">' + (toDo ? '📝 ' + plural(toDo, 'test') + ' to do · ' : '') + '📕 ' + plural(H.counts.open, 'mistake') + ' to fix · 🏆 ' + H.counts.mastered + ' mastered</div></div>'
      + '<button class="btn ghost small" id="stu-code">Type a test code</button><button class="btn ghost small" id="stu-out">Sign out</button></div></div>'
      + '<div class="tabs" role="tablist">'
      + '<button data-stab="tests" class="' + (student.tab === 'tests' ? 'on' : '') + '">📝 My tests' + (toDo ? ' <span class="count-pill">' + toDo + '</span>' : '') + '</button>'
      + '<button data-stab="progress" class="' + (student.tab === 'progress' ? 'on' : '') + '">📈 Progress</button>'
      + '<button data-stab="mistakes" class="' + (student.tab === 'mistakes' ? 'on' : '') + '">📕 Mistake bank' + (H.counts.open ? ' <span class="count-pill bad">' + H.counts.open + '</span>' : '') + '</button></div>'
      + '<div id="stu-body"></div>';
    app.querySelectorAll('[data-stab]').forEach(b => b.addEventListener('click', () => { student.tab = b.getAttribute('data-stab'); drawStudentDashboard(); }));
    $('stu-out').addEventListener('click', async () => {
      try { await studentCall('logout'); } catch (e) { /* signed out anyway */ }
      keepStudent(null); student.me = null; student.home = null;
      if (history.replaceState) history.replaceState(null, '', location.pathname);
      home();
    });
    $('stu-code').addEventListener('click', () => { if (history.replaceState) history.replaceState(null, '', location.pathname); home(); });
    if (student.tab === 'progress') $('stu-body').innerHTML = '<div class="fade-in">' + progressHtml(H.progress, { who: 'you', counts: H.counts }) + '</div>';
    else if (student.tab === 'mistakes') drawMistakeBank();
    else drawStudentTests();
  }
  function studentTestRow(t) {
    const what = (t.practice ? '📝 ' : '') + esc((SUBJECT_WORD[t.subject] || '') + ' · ' + levelWord(t.level)) + (t.title ? ' · ' + esc(t.title) : '');
    let right = '';
    if (t.canSit) right = '<a class="btn primary small" href="./?c=' + esc(t.show) + '">' + (t.status === 'started' ? '▶ Carry on' : '▶ Start') + '</a>'
      + (t.practice && t.status === 'ready' ? ' <button class="btn ghost small" type="button" data-print-practice="' + esc(t.show) + '">🖨 Print</button>' : '');
    else if (t.status === 'done' && t.reportKey) right = '<a class="btn small" href="./?r=' + esc(t.code + '.' + t.reportKey) + '">📊 See the report</a>';
    else if (t.status === 'done') right = '<span class="small muted">Your teacher will go through it with you</span>';
    else if (t.mode === 'paper' && t.status === 'ready') right = '<span class="chip">📝 On paper</span>';
    else if (t.status === 'marking' || t.status === 'scanning') right = '<span class="chip">⏳ Being marked</span>';
    return '<div class="stu-test' + (t.canSit ? ' todo' : '') + '"><div class="stu-test-icon ' + esc(t.subject) + '">' + (t.subject === 'math' ? '➗' : '🔬') + '</div>'
      + '<div class="grow"><b>' + what + '</b><div class="small muted">' + esc(fmtDate(t.dateMs || t.createdAtMs)) + ' · ' + plural(t.count, 'question') + (t.minutes ? ' · ' + t.minutes + ' min' : '')
      + (t.mode === 'paper' ? ' · on paper' : t.mode === 'scan' ? ' · scanned work' : '') + '</div>'
      + (t.practice && t.practice.applied ? '<div class="small" style="margin-top:2px">📕 ' + (t.practice.fixed ? '🔧 ' + t.practice.fixed + ' fixed ' : '') + (t.practice.mastered ? '🏆 ' + t.practice.mastered + ' mastered' : '') + (t.practice.fixed || t.practice.mastered ? '' : 'Keep going: try these again') + '</div>' : '')
      + (t.headline && !t.practice ? '<div class="small" style="margin-top:2px">' + esc(t.headline) + '</div>' : '') + '</div>'
      + (t.status === 'done' && t.pct !== null ? '<div class="stu-score ' + esc(t.band || '') + '"><b>' + t.pct + '%</b><span>' + fmtMark(t.got) + '/' + fmtMark(t.total) + '</span></div>' : '')
      + '<div class="stu-test-go">' + right + '</div></div>';
  }
  function drawStudentTests() {
    const H = student.home;
    const todo = H.tests.filter(t => t.canSit), rest = H.tests.filter(t => !t.canSit);
    $('stu-body').innerHTML = '<div class="fade-in">'
      + (todo.length ? '<section class="card"><h2>📝 To do</h2>' + todo.map(studentTestRow).join('') + '</section>' : '')
      + '<section class="card"><h2>' + (todo.length ? '🗂 Done' : '📝 My tests') + '</h2>'
      + (rest.length ? rest.map(studentTestRow).join('') : '<p class="muted">' + (todo.length ? 'Nothing finished yet.' : 'No tests yet. Your teacher will set one for you.') + '</p>') + '</section>'
      + (H.counts.open ? '<div class="card center nudge"><p><b>📕 ' + plural(H.counts.open, 'mistake') + ' waiting in your mistake bank.</b> Fix them so they never happen again.</p>'
        + '<div class="row" style="justify-content:center;margin-top:8px"><button class="btn primary" id="go-mistakes">Fix my mistakes</button><button class="btn" id="go-practice">📝 Make a practice sheet</button></div></div>' : '')
      + '</div>';
    const go = $('go-mistakes');
    if (go) go.addEventListener('click', () => { student.tab = 'mistakes'; student.filter.status = 'open'; drawStudentDashboard(); });
    const gp = $('go-practice'); if (gp) gp.addEventListener('click', openPracticeMaker);
    $('stu-body').querySelectorAll('[data-print-practice]').forEach(b => b.addEventListener('click', async () => { b.disabled = true; await printPractice(b.getAttribute('data-print-practice')); b.disabled = false; }));
  }

  // ─── 📕 The mistake bank ───
  function mistakeMatches(m) {
    const f = student.filter;
    return (!f.status || m.status === f.status) && (!f.subject || m.subject === f.subject) && (!f.topic || m.topic === f.topic);
  }
  function drawMistakeBank() {
    const H = student.home, c = H.counts, f = student.filter;
    const list = H.mistakes.filter(mistakeMatches);
    const subjects = [...new Set(H.mistakes.map(m => m.subject))];
    const topics = [...new Set(H.mistakes.filter(m => !f.subject || m.subject === f.subject).map(m => m.topic))].sort();
    if (f.topic && !topics.includes(f.topic)) f.topic = '';
    const done = c.total ? Math.round(100 * c.mastered / c.total) : 0;
    $('stu-body').innerHTML = '<div class="fade-in">'
      + '<section class="card"><div class="row" style="align-items:center"><div class="grow"><h2 style="margin:0">📕 My mistake bank</h2>'
      + '<p class="small muted" style="margin:4px 0 0">Every question that was not fully right in a marked test. Get it right once to fix it, and again on another day to master it.</p></div>'
      + '<div class="mastery-ring" style="--p:' + done + '"><b>' + done + '%</b><span>mastered</span></div></div>'
      + (c.open + c.fixed ? '<div class="row" style="margin-top:var(--space-sm)"><button class="btn primary" type="button" id="mb-practice">📝 Make a practice sheet</button><span class="small muted">On the screen with the pen, or printed with a cover.</span></div>' : '')
      + '<div class="seg" id="mb-status" style="margin-top:var(--space-md)">'
      + [['open', '📕 To fix', c.open], ['fixed', '🔧 Fixed once', c.fixed], ['mastered', '🏆 Mastered', c.mastered], ['', 'All', c.total]].map(([v, l, n]) => '<button type="button" data-v="' + v + '" class="' + (f.status === v ? 'on' : '') + '">' + l + ' <small>' + n + '</small></button>').join('') + '</div>'
      + '<div class="row" style="margin-top:var(--space-sm)">'
      + (subjects.length > 1 ? '<select id="mb-subject" aria-label="Subject"><option value="">All subjects</option>' + subjects.map(s => '<option value="' + s + '"' + (f.subject === s ? ' selected' : '') + '>' + esc(SUBJECT_WORD[s] || s) + '</option>').join('') + '</select>' : '')
      + (topics.length > 1 ? '<select id="mb-topic" aria-label="Topic"><option value="">All topics</option>' + topics.map(t => '<option' + (f.topic === t ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select>' : '')
      + '</div></section>'
      + (H.topics.length ? '<section class="card tight"><div class="table-scroll"><table class="marks mb-topics"><thead><tr><th>Topic</th><th class="num">📕 To fix</th><th class="num">🔧 Fixed</th><th class="num">🏆 Mastered</th></tr></thead><tbody>'
        + H.topics.map(t => '<tr data-topic="' + esc(t.topic) + '" class="' + (f.topic === t.topic ? 'on' : '') + '"><td><b>' + esc(t.topic) + '</b></td><td class="num">' + (t.open || '–') + '</td><td class="num">' + (t.fixed || '–') + '</td><td class="num">' + (t.mastered || '–') + '</td></tr>').join('')
        + '</tbody></table></div></section>' : '')
      + '<div id="mb-list">' + (list.length ? list.map(mistakeCardHtml).join('') : '<div class="card center"><p class="muted">' + (c.total ? (f.status === 'open' ? '🎉 Nothing left to fix here. Well done!' : 'Nothing here yet.') : 'No mistakes yet. Mistakes from your marked tests show up here.') + '</p></div>') + '</div>'
      + '</div>';
    $('stu-body').querySelectorAll('#mb-status [data-v]').forEach(b => b.addEventListener('click', () => { f.status = b.getAttribute('data-v'); drawMistakeBank(); }));
    const sel = $('mb-subject'); if (sel) sel.addEventListener('change', () => { f.subject = sel.value; drawMistakeBank(); });
    const top = $('mb-topic'); if (top) top.addEventListener('change', () => { f.topic = top.value; drawMistakeBank(); });
    $('stu-body').querySelectorAll('[data-topic]').forEach(r => r.addEventListener('click', () => { const t = r.getAttribute('data-topic'); f.topic = f.topic === t ? '' : t; f.status = ''; drawMistakeBank(); }));
    $('stu-body').querySelectorAll('[data-redo]').forEach(b => b.addEventListener('click', () => openRedo(b.getAttribute('data-redo'))));
    const mp = $('mb-practice'); if (mp) mp.addEventListener('click', openPracticeMaker);
  }
  function mistakeCardHtml(m) {
    const info = MISTAKE_INFO[m.status] || MISTAKE_INFO.open;
    const words = (m.view.blocks || []).filter(b => b.t === 'text').map(b => b.text).join(' ').replace(/\s+/g, ' ').trim();
    return '<article class="card mistake ' + esc(m.status) + '" id="mk-' + esc(m.key) + '">'
      + '<div class="row" style="align-items:center"><span class="mk-status ' + esc(m.status) + '">' + info.icon + ' ' + info.label + '</span>'
      + '<span class="chip">' + esc(m.topic) + '</span><span class="small muted grow">' + esc((SUBJECT_WORD[m.subject] || '') + ' ' + (m.level || '') + ' · ' + fmtDate(m.dateMs) + ' · ' + (m.label || 'Q' + m.n)) + '</span>'
      + '<span class="small muted">' + (m.tries ? plural(m.tries, 'try', 'tries').replace('trys', 'tries') : 'not tried yet') + '</span></div>'
      + '<p class="mk-snippet">' + esc(words.length > 220 ? words.slice(0, 217) + '…' : words || '(a question with a picture)') + '</p>'
      + '<div class="small"><span class="mk-first">First time: ' + fmtMark(m.first.score) + ' / ' + fmtMark(m.first.outOf) + '</span>'
      + (m.first.error && m.first.error !== 'none' ? ' · ' + (ERROR_ICONS[m.first.error] || '') + ' ' + esc(ERROR_WORDS[m.first.error] || m.first.error) : '') + '</div>'
      + (m.first.feedback && m.kind !== 'mcq' ? '<p class="small" style="margin-top:6px">💬 ' + esc(m.first.feedback) + '</p>' : '')
      + (m.los && m.los.length ? '<p class="small muted" style="margin-top:4px">🎯 ' + m.los.map(o => esc(o.text)).join(' · ') + '</p>' : '')
      + '<div class="row" style="margin-top:var(--space-sm)"><button class="btn ' + (m.status === 'mastered' ? 'ghost' : 'primary') + ' small" data-redo="' + esc(m.key) + '">'
      + (m.status === 'open' ? '✍️ Try it again' : m.status === 'fixed' ? '🔁 Try again to master it' : '🔁 Practise again') + '</button></div></article>';
  }
  // One mistake, tried again: the question, then an option or a typed answer.
  function openRedo(key) {
    const m = student.home.mistakes.find(x => x.key === key);
    if (!m) return;
    setSubject(m.subject);
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    let choice = null;
    const options = m.kind === 'mcq' ? '<div class="options" role="radiogroup" aria-label="Options">' + (m.view.options || []).map((o, i) =>
      '<button type="button" class="option" data-choice="' + (i + 1) + '" role="radio" aria-checked="false"><b>' + OPTION_LABELS[i] + '</b><span>' + esc(o.text)
      + (o.image ? '<br><img src="' + esc(o.image) + '" alt="Option ' + (i + 1) + '">' : '') + '</span></button>').join('') + '</div>' : '';
    const typed = m.kind === 'mcq' ? '' : '<label class="answer-box"><span>Your answer' + (m.marks ? ' <small>[' + plural(m.marks, 'mark') + ']</small>' : '') + '</span>'
      + '<textarea id="redo-text" rows="4" maxlength="1500" placeholder="Write your answer and the main steps…"></textarea></label>';
    bg.innerHTML = '<div class="modal wide redo" role="dialog" aria-modal="true" aria-labelledby="redo-title">'
      + '<div class="row" style="align-items:center;margin-bottom:var(--space-sm)"><h2 class="grow" id="redo-title" style="margin:0">✍️ Try it again</h2><span class="chip">' + esc(m.topic) + '</span>'
      + '<button class="icon-btn" type="button" id="redo-close" aria-label="Close">✕</button></div>'
      + '<div class="q-body">' + blocksHtml(m.view) + options + '</div>' + typed
      + '<div id="redo-result" aria-live="polite"></div>'
      + '<details id="redo-sol"><summary>👀 Show the solution (it still counts if you try after reading)</summary><div class="sol">'
      + (m.right ? esc(m.right.option ? (/^option/i.test(m.right.text || '') ? m.right.text : 'Option ' + m.right.option + (m.view.options && m.view.options[m.right.option - 1] ? ': ' + m.view.options[m.right.option - 1].text : '') + (m.right.text && m.right.text !== String(m.right.option) ? '\n' + m.right.text : '')) : m.right.text || 'Ask your teacher.') : '') + '</div>'
      + (m.first.read ? '<p class="small muted" style="margin-top:6px">What you wrote the first time: ' + esc(m.first.read) + '</p>' : '') + '</details>'
      + '<div class="row" style="margin-top:var(--space-md)"><button class="btn ghost" type="button" id="redo-cancel">Close</button><span class="grow"></span>'
      + '<button class="btn primary" type="button" id="redo-check">Check my answer</button></div></div>';
    document.body.appendChild(bg);
    const close = () => { bg.remove(); setSubject(''); document.removeEventListener('keydown', esc2); };
    const esc2 = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc2);
    $('redo-close').addEventListener('click', close);
    $('redo-cancel').addEventListener('click', close);
    bg.addEventListener('click', e => { if (e.target === bg) close(); });
    bg.querySelectorAll('[data-choice]').forEach(b => b.addEventListener('click', () => {
      choice = Number(b.getAttribute('data-choice'));
      bg.querySelectorAll('[data-choice]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); });
    }));
    $('redo-check').addEventListener('click', async () => {
      const textValue = m.kind === 'mcq' ? '' : $('redo-text').value.trim();
      if (m.kind === 'mcq' && !choice) { toast('Choose an option first.', true); return; }
      if (m.kind !== 'mcq' && !textValue) { toast('Write your answer first.', true); return; }
      const go = $('redo-check');
      go.disabled = true; go.innerHTML = '<span class="spinner"></span> Checking…';
      try {
        const r = await studentCall('redo', { key: m.key, choice: choice || 0, text: textValue });
        const before = m.status;
        m.status = r.status; m.tries = r.tries; m.lastRight = r.right;
        const counts = student.home.counts;
        if (before !== r.status) { counts[before]--; counts[r.status]++; }
        const topicRow = student.home.topics.find(t => t.topic === m.topic);
        if (topicRow && before !== r.status) { topicRow[before]--; topicRow[r.status]++; }
        const info = MISTAKE_INFO[r.status];
        $('redo-result').innerHTML = '<div class="redo-result ' + (r.right ? 'good' : 'bad') + '"><b>' + (r.right ? '✓ ' : '✗ ') + esc(r.feedback) + '</b>'
          + '<div class="small" style="margin-top:4px">' + fmtMark(r.score) + ' / ' + fmtMark(r.outOf) + ' · now ' + info.icon + ' ' + esc(info.label) + ' — ' + esc(info.tip) + '</div></div>';
        if (r.status === 'mastered' && before !== 'mastered') celebrate();
        $('redo-sol').open = true;
        go.textContent = 'Done';
        go.disabled = false;
        go.replaceWith(go.cloneNode(true));
        $('redo-check').addEventListener('click', () => { close(); drawStudentDashboard(); });
      } catch (error) {
        go.disabled = false; go.textContent = 'Check my answer';
        if (error.code === 'signed-out') { close(); return studentSignIn('Please sign in again.'); }
        toast(errorText(error), true);
      }
    });
  }
  function celebrate() {
    const box = document.createElement('div');
    box.className = 'confetti';
    box.setAttribute('aria-hidden', 'true');
    const colours = ['#22c55e', '#f59e0b', '#3b82f6', '#ec4899', '#14b8a6'];
    for (let i = 0; i < 40; i++) {
      const p = document.createElement('i');
      p.style.left = Math.random() * 100 + '%';
      p.style.background = colours[i % colours.length];
      p.style.animationDelay = (Math.random() * 0.4) + 's';
      p.style.transform = 'rotate(' + Math.round(Math.random() * 360) + 'deg)';
      box.appendChild(p);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 2400);
  }

  // ═══════════════════════════════════════════════════════════
  // 👥 Students (the teacher's tab)
  // ═══════════════════════════════════════════════════════════
  const newStudent = { name: '', level: 'P5', subjects: ['math', 'science'], parentEmail: '', school: '', group: 'Master Class' };
  let studentRows = null;
  function studentOptions(selected, { none = 'No student record' } = {}) {
    const list = (state.admin && state.admin.students) || [];
    return '<option value="">' + esc(none) + '</option>' + list.filter(s => s.active !== false || s.id === selected).map(s => '<option value="' + esc(s.id) + '"' + (selected === s.id ? ' selected' : '') + '>'
      + esc(s.name + ' · ' + s.level + ' · ' + s.id) + '</option>').join('');
  }
  function findStudent(id) { return ((state.admin && state.admin.students) || []).find(s => s.id === id) || null; }
  async function drawStudents() {
    const body = $('admin-body');
    body.innerHTML = '<div class="two-col" style="align-items:start">'
      + '<form class="card" id="ns-form"><h2>＋ New student account</h2>'
      + '<p class="small muted" style="margin-bottom:var(--space-md)">The student gets a login ID and a 6-digit PIN for polymathlc.com.sg/test. No email or Google account needed. Every marked test of theirs is emailed to admin@polymathlc.com.sg.</p>'
      + '<label class="field"><span>Name</span><input id="ns-name" type="text" maxlength="60" required placeholder="e.g. Ava Lim" value="' + esc(newStudent.name) + '"></label>'
      + '<div class="grid2"><label class="field"><span>Level</span><select id="ns-level">' + STUDENT_LEVELS.map(l => '<option' + (newStudent.level === l ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>'
      + '<label class="field"><span>Group</span><input id="ns-group" type="text" maxlength="40" value="' + esc(newStudent.group) + '"></label></div>'
      + '<div class="field"><span style="display:block;font-weight:700;font-size:14px;margin-bottom:6px">Subjects</span><div class="row">'
      + ['math', 'science'].map(s => '<label class="check" style="margin:0 var(--space-md) 0 0"><input type="checkbox" data-subj="' + s + '"' + (newStudent.subjects.includes(s) ? ' checked' : '') + '><span>' + (s === 'math' ? '➗ Maths' : '🔬 Science') + '</span></label>').join('') + '</div></div>'
      + '<label class="field"><span>Parent\'s email (optional)</span><input id="ns-email" type="email" maxlength="120" value="' + esc(newStudent.parentEmail) + '"></label>'
      + '<label class="field"><span>School (optional)</span><input id="ns-school" type="text" maxlength="80" value="' + esc(newStudent.school) + '"></label>'
      + '<button class="btn primary big" type="submit" id="ns-go" style="width:100%">Make the account</button></form>'
      + '<section class="card" id="st-list"><h2>👥 Students</h2><p class="muted small">Loading…</p></section></div>';
    const read = () => {
      newStudent.name = $('ns-name').value.trim(); newStudent.level = $('ns-level').value; newStudent.group = $('ns-group').value.trim() || 'Master Class';
      newStudent.parentEmail = $('ns-email').value.trim(); newStudent.school = $('ns-school').value.trim();
      newStudent.subjects = [...body.querySelectorAll('[data-subj]')].filter(x => x.checked).map(x => x.getAttribute('data-subj'));
    };
    $('ns-form').addEventListener('submit', async e => {
      e.preventDefault();
      read();
      if (!newStudent.name) { toast('Type the student\'s name.', true); return; }
      if (!newStudent.subjects.length) { toast('Tick at least one subject.', true); return; }
      const go = $('ns-go');
      go.disabled = true; go.innerHTML = '<span class="spinner"></span> Making the account…';
      try {
        const data = await adminCall('studentCreate', Object.assign({}, newStudent));
        state.admin.students = (state.admin.students || []).concat([data.student]).sort((a, b) => a.name.localeCompare(b.name));
        newStudent.name = ''; newStudent.parentEmail = ''; newStudent.school = '';
        studentRows = null;
        showPinCard(data.student, data.pin, data.loginUrl, true);
        drawStudents();
      } catch (error) {
        toast(errorText(error), true);
        go.disabled = false; go.textContent = 'Make the account';
      }
    });
    try {
      if (!studentRows) studentRows = (await adminCall('studentList')).students;
    } catch (error) {
      const card = $('st-list');
      if (card) card.innerHTML = '<h2>👥 Students</h2><p class="small" style="color:var(--bad)">' + esc(errorText(error)) + '</p>';
      return;
    }
    drawStudentRows();
  }
  function drawStudentRows() {
    const card = $('st-list');
    if (!card) return;
    const rows = studentRows || [];
    const active = rows.filter(s => s.active !== false);
    card.innerHTML = '<div class="row" style="align-items:center;margin-bottom:var(--space-sm)"><h2 class="grow" style="margin:0">👥 Students (' + active.length + ')</h2>'
      + '<input id="st-find" type="search" placeholder="Find a student" style="max-width:200px" aria-label="Find a student"></div>'
      + (rows.length ? '<div class="table-scroll"><table class="marks st-table"><thead><tr><th>Student</th><th class="num">Tests</th><th class="num">Average</th><th class="num">Latest</th><th class="num">📕 To fix</th><th>Last test</th></tr></thead><tbody>'
        + rows.map(s => '<tr data-sid="' + esc(s.id) + '" tabindex="0" class="' + (s.active === false ? 'off' : '') + '" data-find="' + esc((s.name + ' ' + s.id + ' ' + s.level + ' ' + s.school).toLowerCase()) + '">'
          + '<td><b>' + esc(s.name) + '</b>' + (s.active === false ? ' <span class="chip">paused</span>' : '') + '<div class="small muted mono">' + esc(s.id) + ' · ' + esc(s.level) + ' · ' + esc((s.subjects || []).map(x => SUBJECT_WORD[x]).join(' + ')) + '</div></td>'
          + '<td class="num">' + s.done + (s.tests > s.done ? '<small class="muted"> +' + (s.tests - s.done) + '</small>' : '') + '</td>'
          + '<td class="num">' + (s.average === null ? '–' : '<span class="pct ' + bandOfPct(s.average) + '">' + s.average + '%</span>') + '</td>'
          + '<td class="num">' + (s.latest === null ? '–' : s.latest + '% ' + (s.change === null ? '' : changeChip(s.change, ''))) + '</td>'
          + '<td class="num">' + (s.mistakesOpen || '–') + '</td><td class="small">' + (s.lastTestMs ? esc(fmtDate(s.lastTestMs)) : '–') + '</td></tr>').join('')
        + '</tbody></table></div>' : '<p class="muted center">No students yet. Make the first account on the left.</p>');
    card.querySelectorAll('[data-sid]').forEach(r => {
      const open = () => openStudentAdmin(r.getAttribute('data-sid'));
      r.addEventListener('click', open);
      r.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
    });
    const find = $('st-find');
    if (find) find.addEventListener('input', () => {
      const q = find.value.trim().toLowerCase();
      card.querySelectorAll('[data-find]').forEach(r => { r.style.display = !q || r.getAttribute('data-find').includes(q) ? '' : 'none'; });
    });
  }
  // The login ID and PIN, shown once, with a printable card.
  function showPinCard(s, pin, loginUrl, isNew) {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal" role="dialog" aria-modal="true"><h2>' + (isNew ? '🎉 Account made for ' : '🔑 New PIN for ') + esc(s.name) + '</h2>'
      + '<p class="small muted">Write the PIN down or print the card now: it is shown only this once. You can always make a new PIN.</p>'
      + '<div class="login-card"><div><small>Website</small><b>polymathlc.com.sg/test</b></div><div><small>Login ID</small><b class="mono" id="pc-id">' + esc(s.id) + '</b></div><div><small>PIN</small><b class="mono" id="pc-pin">' + esc(pin) + '</b></div></div>'
      + '<div class="row" style="margin-top:var(--space-md)"><button class="btn ghost small" id="pc-copy">📋 Copy</button><button class="btn small" id="pc-print">🖨 Print the login card</button><span class="grow"></span><button class="btn primary" id="pc-done">Done</button></div></div>';
    document.body.appendChild(bg);
    $('pc-done').addEventListener('click', () => bg.remove());
    $('pc-copy').addEventListener('click', () => copy('Polymath Master Class\nSign in at ' + loginUrl + '\nLogin ID: ' + s.id + '\nPIN: ' + pin, 'Copied.'));
    $('pc-print').addEventListener('click', () => printLoginCard(s, pin, loginUrl));
  }
  async function printLoginCard(s, pin, loginUrl) {
    const qr = (await loadQrLib()) ? qrDataUrl(loginUrl) : '';
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0';
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    doc.open();
    doc.write('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(s.name) + ' · Master Class login</title><style>'
      + '@page{size:A4;margin:14mm}body{font-family:Inter,Arial,sans-serif;color:#1a1a1a}'
      + '.card{border:2px dashed #9ca3af;border-radius:6mm;padding:8mm 10mm;width:150mm;margin:0 auto;display:flex;gap:8mm;align-items:center}'
      + '.logo{width:16mm;height:16mm;border-radius:4mm}.head{display:flex;gap:4mm;align-items:center;margin-bottom:5mm}.head b{font-size:15pt;display:block}.head span{font-size:10pt;color:#555}'
      + '.f{margin:2.5mm 0}.f small{display:block;font-size:8.5pt;color:#666;text-transform:uppercase;letter-spacing:.08em}.f b{font-size:16pt}.mono{font-family:Menlo,Consolas,monospace;letter-spacing:.12em}'
      + '.qr img{width:36mm;height:36mm}.qr p{font-size:8pt;text-align:center;color:#555;margin:1mm 0 0}.tip{font-size:9pt;color:#555;margin-top:4mm}'
      + '</style></head><body><div class="card"><div class="grow" style="flex:1"><div class="head"><img class="logo" src="' + esc(LOGO) + '" alt=""><div><b>' + esc(s.group || 'Master Class') + '</b><span>Polymath Learning Centre</span></div></div>'
      + '<div class="f"><small>Name</small><b>' + esc(s.name) + '</b></div>'
      + '<div class="f"><small>Website</small><b>polymathlc.com.sg/test</b></div>'
      + '<div class="f"><small>Login ID</small><b class="mono">' + esc(s.id) + '</b></div>'
      + '<div class="f"><small>PIN</small><b class="mono">' + esc(pin) + '</b></div>'
      + '<div class="tip">Your tests, your progress and your mistake bank. Keep your PIN secret.</div></div>'
      + (qr ? '<div class="qr"><img src="' + qr + '" alt=""><p>Scan to sign in</p></div>' : '') + '</div></body></html>');
    doc.close();
    await waitImages(doc, 5000);
    const win = frame.contentWindow;
    win.addEventListener('afterprint', () => setTimeout(() => frame.remove(), 1500), { once: true });
    setTimeout(() => { if (document.body.contains(frame)) frame.remove(); }, 10 * 60000);
    win.focus();
    if (!window.__polymathNoPrint) win.print(); else window.__polymathLastCard = doc.documentElement.outerHTML;
  }
  async function openStudentAdmin(id, data) {
    setSubject('');
    app.className = 'wide';
    if (!data) {
      app.innerHTML = spinnerCard('Opening the student…');
      try { data = await adminCall('studentGet', { id }); } catch (error) { toast(errorText(error), true); return adminHome('students'); }
    }
    const s = data.student, p = data.progress, c = data.mistakes;
    state.adminStudent = data;
    app.innerHTML = '<div class="row no-print" style="margin-bottom:var(--space-md)"><button class="btn ghost small" id="st-back">← All students</button><span class="grow"></span>'
      + '<button class="btn ghost small" id="st-refresh">↻ Refresh</button></div>'
      + '<div class="card"><div class="row" style="align-items:flex-start"><div class="avatar big">' + esc(s.name.charAt(0).toUpperCase()) + '</div>'
      + '<div class="grow"><div class="small muted">' + esc(s.group) + (s.active ? '' : ' · ⏸ paused') + '</div><h1 style="margin:0">' + esc(s.name) + '</h1>'
      + '<div class="row small" style="margin-top:4px"><span class="chip mono">🔑 ' + esc(s.id) + '</span><span class="chip">' + esc(levelWord(s.level)) + '</span>'
      + '<span class="chip">' + esc(s.subjects.map(x => SUBJECT_WORD[x]).join(' + ')) + '</span>' + (s.school ? '<span class="chip">🏫 ' + esc(s.school) + '</span>' : '')
      + (s.parentEmail ? '<span class="chip">✉️ ' + esc(s.parentEmail) + '</span>' : '') + '</div>'
      + '<div class="small muted" style="margin-top:4px">Account made ' + esc(fmtDate(s.createdAtMs)) + ' · ' + (s.lastLoginMs ? 'last signed in ' + esc(fmtMoment(s.lastLoginMs)) : 'not signed in yet') + '</div></div></div>'
      + '<div class="row admin-tools" style="margin-top:var(--space-md)">'
      + '<button class="btn primary small" id="st-new">＋ New test for ' + esc(s.name.split(' ')[0]) + '</button>'
      + '<button class="btn small" id="st-scan">📷 Scan their work</button>'
      + (c.open + c.fixed ? '<button class="btn small" id="st-practice">📝 Practice sheet from mistakes</button>' : '')
      + '<button class="btn ghost small" id="st-edit">✏️ Edit</button>'
      + '<button class="btn ghost small" id="st-pin">🔑 New PIN</button>'
      + '<button class="btn ghost small" id="st-link">📋 Copy sign-in link</button>'
      + '<button class="btn ghost small" id="st-active">' + (s.active ? '⏸ Pause account' : '▶ Turn account back on') + '</button>'
      + '<button class="btn danger small" id="st-delete">🗑 Delete</button></div>'
      + '<p class="small muted" style="margin-top:8px">✉️ Every marked test linked to ' + esc(s.name.split(' ')[0]) + ' is emailed to admin@polymathlc.com.sg.</p></div>'
      + progressHtml(p, { who: 'teacher', counts: c })
      + '<section class="card"><div class="row" style="align-items:center"><h2 class="grow" style="margin:0">📕 Mistake bank</h2>'
      + (c.total ? '<button class="btn primary small" id="st-bank">📕 Open all ' + plural(c.total, 'mistake') + '</button>' : '') + '</div>'
      + '<div class="stat-tiles bank-tiles" style="margin-top:var(--space-sm)">' + [['open', 'needs', c.open, 'to fix'], ['fixed', 'developing', c.fixed, 'fixed once'], ['mastered', 'strong', c.mastered, 'mastered'], ['', '', c.total, 'mistakes in all']]
        .map(([v, cls, n, word]) => (c.total ? '<button type="button" class="stat-tile ' + cls + '" data-bank="' + v + '" title="Open these mistakes">' : '<div class="stat-tile ' + cls + '">') + '<b>' + n + '</b><span>' + word + '</span>' + (c.total ? '</button>' : '</div>')).join('') + '</div>'
      + (data.mistakeTopics.length ? '<div class="table-scroll"><table class="marks"><thead><tr><th>Topic</th><th class="num">📕 To fix</th><th class="num">🔧 Fixed</th><th class="num">🏆 Mastered</th></tr></thead><tbody>'
        + data.mistakeTopics.map(t => '<tr><td>' + esc(t.topic) + '</td><td class="num">' + (t.open || '–') + '</td><td class="num">' + (t.fixed || '–') + '</td><td class="num">' + (t.mastered || '–') + '</td></tr>').join('') + '</tbody></table></div>' : '<p class="muted small">No mistakes yet.</p>')
      + '</section>'
      + recordSectionHtml()
      + '<section class="card"><h2>📝 Tests (' + data.tests.length + ')</h2>'
      + (data.tests.length ? data.tests.map(t => '<div class="test-row" data-code="' + esc(t.code) + '" role="button" tabindex="0"><span class="mono"><b>' + esc(t.show) + '</b></span>'
        + '<div><b>' + esc((SUBJECT_WORD[t.subject] || '') + ' ' + (t.level || '')) + '</b> <span class="small muted">' + esc(plural(t.count, 'question') + ' · ' + fmtMoment(t.createdAtMs)) + '</span>'
        + (t.mode === 'scan' ? ' <span class="chip">📷 scanned work</span>' : t.mode === 'paper' ? ' <span class="chip">📝 paper</span>' : '')
        + (t.status === 'done' && t.pct !== null ? '<div class="small">' + fmtMark(t.got) + ' / ' + fmtMark(t.total) + ' (' + t.pct + '%)' + (t.headline ? ' · ' + esc(t.headline) : '') + '</div>' : '') + '</div>'
        + statusChip(t.status) + '</div>').join('') : '<p class="muted">No tests yet. Use ＋ New test or 📷 Scan their work.</p>')
      + '</section>';
    animateReport();
    loadRecord(s, { keep: true });
    const reload = async (action, body, okText) => {
      try { const d = await adminCall(action, Object.assign({ id: s.id }, body || {})); studentRows = null; syncStudent(d.student); openStudentAdmin(s.id, d); if (okText) toast(okText); return d; }
      catch (error) { toast(errorText(error), true); return null; }
    };
    $('st-back').addEventListener('click', () => { state.adminTab = 'students'; drawAdmin(); });
    $('st-refresh').addEventListener('click', () => openStudentAdmin(s.id));
    $('st-new').addEventListener('click', () => {
      Object.assign(form, { studentId: s.id, name: s.name, parentEmail: s.parentEmail, school: s.school, bookingCode: '' });
      if (s.subjects.length === 1) form.subject = s.subjects[0];
      const levels = state.admin.levels[form.subject] || [];
      if (levels.includes(s.level)) form.level = s.level;
      state.adminTab = 'new'; drawAdmin();
    });
    $('st-scan').addEventListener('click', () => {
      Object.assign(scanForm, { studentId: s.id, name: s.name, level: s.level, parentEmail: s.parentEmail, bookingCode: '' });
      if (s.subjects.length === 1) scanForm.subject = s.subjects[0];
      state.adminTab = 'scan'; drawAdmin();
    });
    $('st-bank')?.addEventListener('click', () => openMistakeBankAdmin(s.id));
    app.querySelectorAll('[data-bank]').forEach(b => b.addEventListener('click', () => openMistakeBankAdmin(s.id, { status: b.getAttribute('data-bank') })));
    const sp = $('st-practice');
    if (sp) sp.addEventListener('click', async () => {
      sp.disabled = true; sp.innerHTML = '<span class="spinner"></span> Making it…';
      try { const d = await adminCall('studentPractice', { id: s.id, count: 12 }); studentRows = null; openAdminTest(d); toast('Practice sheet made: print it or let ' + s.name.split(' ')[0] + ' do it on the screen.'); }
      catch (error) { toast(errorText(error), true); sp.disabled = false; sp.textContent = '📝 Practice sheet from mistakes'; }
    });
    $('st-edit').addEventListener('click', () => openStudentForm(s, d => { syncStudent(d.student); studentRows = null; openStudentAdmin(s.id, d); toast('Saved.'); }));
    $('st-pin').addEventListener('click', async () => {
      if (!confirm('Make a new PIN for ' + s.name + '? The old PIN stops working and they are signed out everywhere.')) return;
      const d = await reload('studentPin');
      if (d && d.pin) showPinCard(d.student, d.pin, d.loginUrl, false);
    });
    $('st-link').addEventListener('click', () => copy(data.loginUrl, 'Sign-in link copied (it fills in the login ID).'));
    $('st-active').addEventListener('click', () => reload('studentUpdate', { active: !s.active }, s.active ? 'Account paused: they cannot sign in.' : 'Account back on.'));
    $('st-delete').addEventListener('click', async () => {
      if (!confirm('Delete ' + s.name + '\'s account? Their tests and reports stay, but are no longer linked to a student, and the mistake bank is lost.')) return;
      try {
        await adminCall('studentDelete', { id: s.id });
        state.admin.students = (state.admin.students || []).filter(x => x.id !== s.id);
        studentRows = null;
        toast('Account deleted.');
        state.adminTab = 'students'; drawAdmin();
      } catch (error) { toast(errorText(error), true); }
    });
    app.querySelectorAll('[data-code]').forEach(row => {
      const open = async () => {
        row.style.opacity = '.5';
        try { openAdminTest(await adminCall('get', { code: row.getAttribute('data-code') })); } catch (error) { row.style.opacity = ''; toast(errorText(error), true); }
      };
      row.addEventListener('click', open);
      row.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
    });
    window.scrollTo({ top: 0 });
  }
  // ═══════════════════════════════════════════════════════════
  // 📕 The mistake bank, opened (v1.9.0)
  // ═══════════════════════════════════════════════════════════
  // Zhi Kai, 16 Dec 2026: "a clickable mistake bank in /test that opens all of a
  // student's mistakes and offers a button to practise them online. Use the CER Rapid
  // Add e-questions with their generated diagrams and auto-marking."
  //
  // Every mistake of one student: the question as it is now (the e-question with its
  // redrawn diagram once Rapid add made it; the scan until then), where it stands, and
  // ▶ Practise online, which makes a practice test of the ticked ones (or of every one
  // to fix shown) and opens it on this device. A practice test is marked as it is
  // handed in: options by the key, written answers by Chung GPT. A sheet made before
  // Rapid add finished turns into the e-questions when it is opened.
  const bankView = { id: '', data: null, status: 'open', subject: '', ticked: new Set(), timer: 0, looks: 0, bg: null };
  function bankRowHtml(m) {
    const info = MISTAKE_INFO[m.status] || MISTAKE_INFO.open;
    const badge = m.rebuilt ? '<span class="chip ebadge">✨ e-question' + (m.rebuilt.where === 'vetting' ? ' · waiting in ' + (m.rebuilt.bank === 'math' ? '/math' : '/cer') + ' vetting' : '') + '</span>'
      : m.making ? '<span class="chip">⏳ Rapid add is making it</span>'
      : m.scan ? '<span class="chip">📷 scanned</span>' : '';
    const right = m.right ? (m.right.option ? 'Option ' + m.right.option + (m.view.options && m.view.options[m.right.option - 1] ? ': ' + m.view.options[m.right.option - 1].text : '') + (m.right.text && m.right.text !== String(m.right.option) && !/^option/i.test(m.right.text) ? '. ' + m.right.text : '') : m.right.text) : '';
    const options = m.kind === 'mcq' && m.view.options ? '<ol class="bank-options">' + m.view.options.map((o, i) => '<li class="' + (m.right && m.right.option === i + 1 ? 'right' : '') + '">' + esc(o.text || '')
      + (o.image ? '<br><img src="' + esc(o.image) + '" alt="Option ' + (i + 1) + '">' : '') + '</li>').join('') + '</ol>' : '';
    return '<article class="card mistake bank-row ' + esc(m.status) + '" data-key="' + esc(m.key) + '">'
      + '<div class="row" style="align-items:center"><label class="check" style="margin:0"><input type="checkbox" data-tick="' + esc(m.key) + '"' + (bankView.ticked.has(m.key) ? ' checked' : '') + ' aria-label="Choose ' + esc(m.label || 'Q' + m.n) + '"></label>'
      + '<span class="mk-status ' + esc(m.status) + '">' + info.icon + ' ' + info.label + '</span><span class="chip">' + esc(m.topic) + '</span>' + badge
      + '<span class="small muted grow">' + esc((SUBJECT_WORD[m.subject] || '') + ' ' + (m.level || '') + ' · ' + fmtDate(m.dateMs) + ' · ' + m.show + ' ' + (m.label || 'Q' + m.n)) + '</span>'
      + '<span class="small muted">' + (m.tries ? m.tries + (m.tries === 1 ? ' try' : ' tries') : 'not tried yet') + '</span></div>'
      + '<div class="q-body bank-q">' + blocksHtml(m.view) + options + '</div>'
      + (m.noPicture ? '<p class="small" style="color:var(--bad)">🖼 The picture is not cut out yet: open the test once and it is cut from the scan.</p>' : '')
      + '<div class="small">First time: ' + fmtMark(m.first.score) + ' / ' + fmtMark(m.first.outOf) + (m.first.error && m.first.error !== 'none' ? ' · ' + (ERROR_ICONS[m.first.error] || '') + ' ' + esc(ERROR_WORDS[m.first.error] || m.first.error) : '')
      + (m.first.read ? ' · wrote: ' + esc(m.first.read) : '') + '</div>'
      + (right ? '<details class="small" style="margin-top:4px"><summary>Answer</summary>' + esc(right) + '</details>' : '')
      + '</article>';
  }
  function bankShown() {
    const d = bankView.data;
    return d.mistakes.filter(m => (!bankView.status || m.status === bankView.status) && (!bankView.subject || m.subject === bankView.subject));
  }
  function drawBankView() {
    const d = bankView.data, c = d.counts, bg = bankView.bg;
    if (!bg || !bg.isConnected) return;
    const subjects = [...new Set(d.mistakes.map(m => m.subject))];
    if (bankView.subject && !subjects.includes(bankView.subject)) bankView.subject = '';
    const list = bankShown();
    const making = d.mistakes.filter(m => m.making).length;
    const ticked = [...bankView.ticked].filter(k => d.mistakes.some(m => m.key === k));
    bg.querySelector('.modal').innerHTML = '<div class="row" style="align-items:center;margin-bottom:var(--space-sm)"><h2 class="grow" id="bank-title" style="margin:0">📕 ' + esc(d.student.name) + '\'s mistake bank</h2>'
      + '<button class="btn ghost small" type="button" id="bank-refresh">↻ Refresh</button><button class="icon-btn" type="button" id="bank-x" aria-label="Close">✕</button></div>'
      + '<div class="seg small" id="bank-status">' + [['open', '📕 To fix', c.open], ['fixed', '🔧 Fixed once', c.fixed], ['mastered', '🏆 Mastered', c.mastered], ['', 'All', c.total]]
        .map(([v, l, n]) => '<button type="button" data-v="' + v + '" class="' + (bankView.status === v ? 'on' : '') + '">' + l + ' <small>' + n + '</small></button>').join('') + '</div>'
      + (subjects.length > 1 ? '<select id="bank-subject" aria-label="Subject" style="margin-top:var(--space-sm)"><option value="">All subjects</option>' + subjects.map(x => '<option value="' + x + '"' + (bankView.subject === x ? ' selected' : '') + '>' + esc(SUBJECT_WORD[x] || x) + '</option>').join('') + '</select>' : '')
      + (making ? '<p class="small muted" style="margin-top:6px">⏳ Rapid add is still making ' + plural(making, 'e-question') + '. They show here as soon as they are ready; a practice test made now turns into them when it is opened.</p>' : '')
      + '<div class="bank-bar row"><span class="small grow" id="bank-count">' + (ticked.length ? plural(ticked.length, 'question') + ' ticked' : plural(Math.min(list.filter(m => m.status !== 'mastered').length, d.practiceMax), 'question') + ' to practise (the ones to fix shown)') + '</span>'
      + '<button class="btn ghost small" type="button" id="bank-all">' + (ticked.length ? 'Clear ticks' : 'Tick all shown') + '</button>'
      + '<button class="btn primary" type="button" id="bank-go">▶ Practise online</button></div>'
      + '<div id="bank-list">' + (list.length ? list.map(bankRowHtml).join('') : '<div class="card center"><p class="muted">' + (c.total ? 'Nothing here. Try another tab.' : 'No mistakes yet.') + '</p></div>') + '</div>';
    bg.querySelector('#bank-x').addEventListener('click', closeBankView);
    bg.querySelector('#bank-refresh').addEventListener('click', () => loadBankView(bankView.id));
    bg.querySelectorAll('#bank-status [data-v]').forEach(b => b.addEventListener('click', () => { bankView.status = b.getAttribute('data-v'); drawBankView(); }));
    bg.querySelector('#bank-subject')?.addEventListener('change', e => { bankView.subject = e.target.value; drawBankView(); });
    bg.querySelectorAll('[data-tick]').forEach(b => b.addEventListener('change', () => { const k = b.getAttribute('data-tick'); if (b.checked) bankView.ticked.add(k); else bankView.ticked.delete(k); drawBankView(); }));
    bg.querySelector('#bank-all').addEventListener('click', () => { if (ticked.length) bankView.ticked.clear(); else list.slice(0, d.practiceMax).forEach(m => bankView.ticked.add(m.key)); drawBankView(); });
    bg.querySelector('#bank-go').addEventListener('click', e => practiseOnline(e.currentTarget));
    if (window.MathJax && MathJax.typesetPromise) MathJax.typesetPromise([bg]).catch(() => {});
  }
  // The ticked questions, or the ones to fix (and fixed once) shown, one subject at a time.
  function bankPicks() {
    const d = bankView.data;
    const ticked = d.mistakes.filter(m => bankView.ticked.has(m.key));
    const pool = ticked.length ? ticked : bankShown().filter(m => m.status !== 'mastered');
    const subjects = [...new Set(pool.map(m => m.subject))];
    if (subjects.length > 1 && ticked.length) return { error: 'Practice is one subject at a time: tick only Maths or only Science questions.' };
    const subject = subjects[0] || '';
    const keys = pool.filter(m => m.subject === subject).slice(0, d.practiceMax).map(m => m.key);
    return keys.length ? { keys, subject, cut: pool.length > keys.length } : { error: 'Nothing to practise here: every mistake shown is mastered.' };
  }
  async function practiseOnline(button) {
    const pick = bankPicks();
    if (pick.error) { toast(pick.error, true); return; }
    button.disabled = true; button.innerHTML = '<span class="spinner"></span> Making it…';
    let d;
    try { d = await adminCall('studentPractice', { id: bankView.id, keys: pick.keys }); }
    catch (error) { toast(errorText(error), true); button.disabled = false; button.textContent = '▶ Practise online'; return; }
    studentRows = null;
    const show = d.test.show, first = (bankView.data.student.name || '').split(' ')[0] || 'the student';
    const m = bankView.bg && bankView.bg.querySelector('.modal');
    if (m) m.innerHTML = '<div class="center"><h2 style="margin-top:0">▶ Practice ready: ' + plural(pick.keys.length, 'question') + '</h2>'
      + '<div class="code-big">' + esc(show) + '</div>'
      + '<p>' + esc(first) + ' does it on the screen and it is marked as it is handed in: options by the answer key, written answers by Chung GPT. Each right answer moves its mistake on.</p>'
      + (pick.cut ? '<p class="small muted">' + plural(pick.keys.length, 'question') + ' is the most one practice holds; make another for the rest.</p>' : '')
      + '<div class="row" style="justify-content:center;margin-top:var(--space-md)"><a class="btn primary" id="bank-open-now" href="./?c=' + encodeURIComponent(show) + '" target="_blank" rel="noopener">▶ Open it on this device</a>'
      + '<button class="btn" type="button" id="bank-copy">📋 Copy the student link</button><button class="btn ghost" type="button" id="bank-see">See the test</button>'
      + '<button class="btn ghost" type="button" id="bank-back">← Back to the bank</button></div>'
      + '<p class="small muted" style="margin-top:var(--space-sm)">It is also under ' + esc(first) + '\'s tests when they sign in.</p></div>';
    toast('▶ Practice ' + show + ' made from ' + plural(pick.keys.length, 'mistake') + '.');
    bankView.ticked.clear();
    m?.querySelector('#bank-copy')?.addEventListener('click', () => copy(d.test.link || (PAGE_URL + '?c=' + encodeURIComponent(show)), 'Student link copied.'));
    m?.querySelector('#bank-see')?.addEventListener('click', () => { closeBankView(); openAdminTest(d); });
    m?.querySelector('#bank-back')?.addEventListener('click', () => loadBankView(bankView.id));
  }
  function closeBankView() {
    clearTimeout(bankView.timer);
    if (bankView.bg) bankView.bg.remove();
    bankView.bg = null;
    document.removeEventListener('keydown', bankKey);
  }
  function bankKey(e) { if (e.key === 'Escape') closeBankView(); }
  async function loadBankView(id) {
    clearTimeout(bankView.timer);
    try { bankView.data = await adminCall('studentMistakes', { id }); }
    catch (error) { toast(errorText(error), true); if (!bankView.data) closeBankView(); return; }
    drawBankView();
    // While Rapid add is still making some, look again now and then (at most 20 times).
    if (bankView.data.mistakes.some(m => m.making) && bankView.looks++ < 20) bankView.timer = setTimeout(() => { if (bankView.bg && bankView.bg.isConnected && bankView.bg.querySelector('#bank-list')) loadBankView(id); }, 30000);
  }
  function openMistakeBankAdmin(id, { status = 'open' } = {}) {
    closeBankView();
    Object.assign(bankView, { id, data: null, status, subject: '', looks: 0 });
    bankView.ticked = new Set();
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal wide bank-modal" role="dialog" aria-modal="true" aria-labelledby="bank-title"><div class="center muted" style="padding:40px"><span class="spinner"></span> Opening the mistake bank…</div></div>';
    bg.addEventListener('click', e => { if (e.target === bg) closeBankView(); });
    document.body.appendChild(bg);
    document.addEventListener('keydown', bankKey);
    bankView.bg = bg;
    return loadBankView(id);
  }
  // 🖼 A scanned question that says it has a diagram but has no picture: cut it from its
  // page now (the diagram's box, or the whole question), quietly, once a page visit.
  const picturesRepaired = new Set();
  async function repairPictures(data) {
    const t = data && data.test, rep = data && data.report;
    if (!t || t.mode !== 'scan' || !rep || picturesRepaired.has(t.code)) return 0;
    picturesRepaired.add(t.code);
    const NOTE = NOTE_TEXT;
    const blocksOf = q => (q.view && q.view.blocks) || [];
    const scanQs = rep.questions.filter(q => q.src === 'scan' && !q.rebuilt && q.crop);
    // 🖼 Missing: the reader saw a diagram, the question still says so, and no picture was cut.
    const missing = q => !q.crop.url && (q.crop.figure || q.crop.box) && !blocksOf(q).some(b => b.t === 'image' && b.url)
      && blocksOf(q).some(b => b.t === 'text' && String(b.text || '').endsWith(NOTE));
    // ✂️ Cut before v1.10.0 (no second look yet): cut again round the diagram alone.
    // A teacher's ✂️ box from before then (not the reader's own box) is theirs: left alone.
    const same = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === 4 && a.every((v, i) => Math.abs(v - b[i]) <= 2);
    const loose = q => q.crop.url && !q.crop.cut && (q.crop.figure || q.crop.box)
      && (!q.crop.box2 || same(q.crop.box2, q.crop.figure) || same(q.crop.box2, q.crop.box));
    let fixed = 0, tightened = 0;
    const fresh = new Map();
    for (const q of scanQs) {
      if (!missing(q) && !loose(q)) continue;
      try {
        const src = await scanPageUrl(t.code, q.crop.page);
        const box = q.crop.figure || q.crop.box2 || q.crop.box;
        const cut = src ? await cleanCut(t.code, q.id, src, box) : null;
        if (!cut || !cut.dataUrl) continue;
        // An old picture with nothing to take off stays exactly as it is, marked as looked at.
        if (!missing(q) && !cut.tight) { await uploadCrop(t.code, q.id, cut.dataUrl, cut.box, 'checked'); continue; }
        const saved = await uploadCrop(t.code, q.id, cut.dataUrl, cut.box, cut.tight ? 'tight' : 'checked');
        if (missing(q)) fixed++; else tightened++;
        if (saved && saved.url) fresh.set(q.id, { url: saved.url, dataUrl: cut.dataUrl });
      } catch (error) { if (error && (error.code === 'too-many-scans' || error.code === 'ai-limit')) break; }
    }
    // 🎨 Every picture with no redrawn copy yet goes to the Science app to be redrawn.
    if (!window.__polymathRedrawOff) {
      for (const q of scanQs) {
        const f = fresh.get(q.id);
        const url = f ? f.url : q.crop.url;
        if (!url || (!f && q.crop.redrawn)) continue;
        try {
          let dataUrl = f && f.dataUrl;
          if (!dataUrl) {
            const box = q.crop.box2 || q.crop.figure || q.crop.box;
            const src = await scanPageUrl(t.code, q.crop.page);
            dataUrl = src && box ? await cutBox(src, box, { grow: false, margin: 0 }) : '';
          }
          if (dataUrl) redrawPicture(t.code, q.id, dataUrl, url, wordingOf(q.view), redrawRefresh);
        } catch (error) { /* this one stays as it is */ }
      }
    }
    if (fixed || tightened) {
      toast('🖼 ' + [fixed ? plural(fixed, 'missing picture') + ' cut out of the scan' : '', tightened ? plural(tightened, 'picture') + ' cut down to the diagram alone' : ''].filter(Boolean).join(', ') + '.');
      await redrawRefresh([t.code]);
    }
    return fixed + tightened;
  }
  // After a picture is saved or redrawn, the open test shows it.
  async function redrawRefresh(codes) {
    if (state.adminTest && (codes || []).includes(state.adminTest.test.code)) {
      try { openAdminTest(await adminCall('get', { code: state.adminTest.test.code })); } catch (e) { /* the next refresh shows it */ }
    }
  }
  window.__polymathMistakeBank = { open: openMistakeBankAdmin, repairPictures };
  // ✏️ Redrawn / 📷 Original on a picture: swap the one picture, wherever it is drawn.
  document.addEventListener('click', e => {
    const btn = e.target && e.target.closest ? e.target.closest('.pic-pair [data-pic]') : null;
    if (!btn) return;
    e.preventDefault();
    const pair = btn.closest('.pic-pair'), img = pair.querySelector('img.q-img');
    const want = btn.getAttribute('data-pic') === 'original' ? 'original' : 'redrawn';
    if (!img || pair.getAttribute('data-show') === want) return;
    pair.setAttribute('data-show', want);
    img.src = img.getAttribute(want === 'original' ? 'data-original' : 'data-redrawn');
    img.alt = 'Picture for this question (' + (want === 'original' ? 'original scan' : 'redrawn') + ')';
    pair.querySelectorAll('[data-pic]').forEach(b => { const on = b.getAttribute('data-pic') === want; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  });
  // ═══════════════════════════════════════════════════════════
  // 📋 Question record: every question a student has done (v1.5.0)
  // ═══════════════════════════════════════════════════════════
  // Zhi Kai, 10 Dec 2026: "I want a table under each students account that can be
  // printed with: S/n, date, topic, concept, mistake type, marks obtained, full marks
  // (auto assign if needed), question link (I click and I can access the question, I can
  // click multiple to export for printing), original (for original screenshot)".
  //
  // Under 📕 Mistake bank on the student's page. One row per question of every test on
  // the student's record that was handed in, oldest first (the S/n). Filters (subject,
  // topic, mistakes only, mistake type, dates, search) narrow the rows; the tick boxes
  // choose rows to print:
  //   🖨 Print the table        A4 landscape: the rows shown (or only the ticked ones),
  //                             optionally with a small picture of the original work
  //   📝 Print as a worksheet   the ticked questions as a fresh A4 worksheet (cover,
  //                             working space, answer key at the back), to do again
  //   🔍 Print a review sheet   the ticked questions with what the student wrote (the
  //                             original), the marks, the mistake type, the answer and
  //                             the feedback, to go through together
  //   ⬇ CSV                     the same columns, for Excel or Google Sheets
  // The question link (/test/#q=ABC-DEF.3) opens the question in place; with Ctrl or ⌘ it
  // opens in a new tab, and it is a live link in a saved PDF. 📄 Original shows the
  // scanned page cut to the question, the printed page, or the pen working.
  const RECORD_ERRORS = [['concept', '🧠 Concept'], ['method', '🧩 Method'], ['careless', '✏️ Careless'], ['incomplete', '⏳ Incomplete'], ['misread', '👀 Misread'], ['blank', '⬜ Left blank']];
  const RECORD_ERROR_LABEL = Object.fromEntries(RECORD_ERRORS);
  const RECORD_SHOW = [['all', 'All questions'], ['mistakes', 'Mistakes only'], ['right', 'Full marks only'], ['unsorted', 'Mistakes with no type yet'], ['unmarked', 'Not marked yet']];
  const record = { id: '', student: null, data: null, ticked: new Set(), newestFirst: false, filter: { subject: '', topic: '', show: 'all', error: '', from: '', to: '', q: '' } };
  const pageCache = new Map();
  const RECORD_PRINT = { rows: 'shown', originals: true, questions: false };
  function dayKey(ms) {
    if (!ms) return '';
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
    return p;
  }
  function shortDate(ms) {
    if (!ms) return '';
    return new Intl.DateTimeFormat('en-SG', { timeZone: 'Asia/Singapore', day: 'numeric', month: 'short', year: '2-digit' }).format(new Date(ms));
  }
  function recordErrorText(row) {
    if (!row.marked) return '';
    if (row.score >= row.outOf) return '';
    return row.error ? RECORD_ERROR_LABEL[row.error] || row.errorShort || row.error : '';
  }
  function plainQuestion(view, max = 160) {
    const t = (view && view.blocks || []).filter(b => b.t === 'text').map(b => (b.part ? b.part + ' ' : '') + b.text).join(' ').replace(/\s+/g, ' ').trim();
    return t.length > max ? t.slice(0, max - 1) + '…' : t;
  }
  function recordRows() {
    const D = record.data;
    if (!D) return [];
    const f = record.filter;
    const words = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rows = D.rows.filter(r => {
      if (f.subject && r.subject !== f.subject) return false;
      if (f.topic && r.topic !== f.topic) return false;
      if (f.error && r.error !== f.error) return false;
      if (f.from && dayKey(r.dateMs) < f.from) return false;
      if (f.to && dayKey(r.dateMs) > f.to) return false;
      const wrong = r.marked && r.score < r.outOf;
      if (f.show === 'mistakes' && !wrong) return false;
      if (f.show === 'right' && !(r.marked && r.score >= r.outOf)) return false;
      if (f.show === 'unsorted' && !(wrong && !r.error)) return false;
      if (f.show === 'unmarked' && r.marked) return false;
      if (words.length) {
        const hay = (r.topic + ' ' + r.concept + ' ' + r.show + ' q' + r.n + ' ' + (r.label || '') + ' ' + plainQuestion(r.view, 400) + ' ' + recordErrorText(r)).toLowerCase();
        if (!words.every(w => hay.includes(w))) return false;
      }
      return true;
    });
    return record.newestFirst ? rows.slice().reverse() : rows;
  }
  function recordTicked() {
    const D = record.data;
    return D ? D.rows.filter(r => record.ticked.has(r.key)) : [];
  }
  function recordSectionHtml() {
    return '<section class="card" id="record-card"><div class="row" style="align-items:center"><h2 class="grow" style="margin:0">📋 Question record</h2>'
      + '<span class="small muted no-print" id="rec-count"></span></div>'
      + '<div id="record-body"><div class="center" style="padding:var(--space-md)"><span class="pick-spin"></span><p class="small muted">Gathering every question…</p></div></div></section>';
  }
  async function loadRecord(s, { keep = false } = {}) {
    if (record.id !== s.id || !keep) {
      if (record.id !== s.id) { record.ticked = new Set(); record.filter = { subject: '', topic: '', show: 'all', error: '', from: '', to: '', q: '' }; record.newestFirst = false; }
      record.id = s.id;
    }
    record.student = s;
    try {
      const data = await adminCall('studentRecord', { id: s.id });
      if (record.id !== s.id) return;
      record.data = data;
      const keys = new Set(data.rows.map(r => r.key));
      record.ticked = new Set([...record.ticked].filter(k => keys.has(k)));
      drawRecord();
    } catch (error) {
      const body = $('record-body');
      if (body) body.innerHTML = '<p class="small" style="color:var(--bad)">' + esc(errorText(error)) + '</p><button class="btn small" id="rec-retry">Try again</button>';
      const b = $('rec-retry');
      if (b) b.addEventListener('click', () => loadRecord(s, { keep: true }));
    }
  }
  function recordSummaryHtml(sum) {
    const tiles = '<div class="stat-tiles rec-tiles">'
      + '<div class="stat-tile"><b>' + sum.questions + '</b><span>questions in ' + plural(sum.tests, 'test') + '</span></div>'
      + '<div class="stat-tile ' + (sum.pct === null ? '' : bandOfPct(sum.pct)) + '"><b>' + (sum.pct === null ? '–' : sum.pct + '%') + '</b><span>' + fmtMark(sum.got) + ' / ' + fmtMark(sum.total) + ' marks</span></div>'
      + '<div class="stat-tile strong"><b>' + sum.right + '</b><span>full marks</span></div>'
      + '<div class="stat-tile needs"><b>' + (sum.marked - sum.right) + '</b><span>mistakes</span></div>'
      + '<div class="stat-tile"><b>' + (sum.questions - sum.marked) + '</b><span>not marked yet</span></div></div>';
    const types = sum.types.length ? '<div class="rec-types">' + sum.types.map(t => '<button type="button" class="chip rec-type err-' + esc(t.type) + (record.filter.error === t.type ? ' on' : '') + '" data-rec-type="' + esc(t.type) + '" title="Show only these">'
      + esc(RECORD_ERROR_LABEL[t.type] || t.label) + ' <b>' + t.count + '</b><span class="muted">· −' + fmtMark(t.lost) + '</span></button>').join('') + '</div>' : '';
    return tiles + types;
  }
  function recordFiltersHtml() {
    const D = record.data, f = record.filter;
    const subjects = [...new Set(D.rows.map(r => r.subject))];
    const topics = [...new Set(D.rows.filter(r => !f.subject || r.subject === f.subject).map(r => r.topic).filter(Boolean))].sort();
    return '<div class="rec-filters no-print">'
      + (subjects.length > 1 ? '<label class="field"><span>Subject</span><select id="rf-subject"><option value="">Maths and Science</option>' + subjects.map(x => '<option value="' + x + '"' + (f.subject === x ? ' selected' : '') + '>' + esc(SUBJECT_WORD[x] || x) + '</option>').join('') + '</select></label>' : '')
      + '<label class="field"><span>Topic</span><select id="rf-topic"><option value="">All topics</option>' + topics.map(x => '<option' + (f.topic === x ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></label>'
      + '<label class="field"><span>Show</span><select id="rf-show">' + RECORD_SHOW.map(([v, l]) => '<option value="' + v + '"' + (f.show === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>'
      + '<label class="field"><span>Mistake type</span><select id="rf-error"><option value="">Any</option>' + RECORD_ERRORS.map(([v, l]) => '<option value="' + v + '"' + (f.error === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>'
      + '<label class="field"><span>From</span><input type="date" id="rf-from" value="' + esc(f.from) + '"></label>'
      + '<label class="field"><span>To</span><input type="date" id="rf-to" value="' + esc(f.to) + '"></label>'
      + '<label class="field rf-search"><span>Search</span><input type="search" id="rf-q" placeholder="Topic, concept, code, words…" value="' + esc(f.q) + '"></label>'
      + '</div>';
  }
  function recordToolsHtml(shown) {
    const n = record.ticked.size;
    return '<div class="rec-tools no-print"><div class="row">'
      + '<button class="btn ghost small" type="button" id="rec-tick-all">☑ Tick all ' + shown.length + ' shown</button>'
      + '<button class="btn ghost small" type="button" id="rec-tick-mistakes">☑ Tick the mistakes shown</button>'
      + (n ? '<button class="btn ghost small" type="button" id="rec-untick">✕ Untick all</button>' : '')
      + '<button class="btn ghost small" type="button" id="rec-order">' + (record.newestFirst ? '↑ Oldest first' : '↓ Newest first') + '</button>'
      + '<span class="grow"></span>'
      + '<button class="btn ghost small" type="button" id="rec-csv">⬇ CSV</button>'
      + '<button class="btn small" type="button" id="rec-print">🖨 Print the table</button></div>'
      + '<div class="rec-ticked' + (n ? ' on' : '') + '" id="rec-ticked" aria-live="polite">' + recordTickedBarHtml() + '</div></div>';
  }
  function recordTickedBarHtml() {
    const n = record.ticked.size;
    if (!n) return '<span class="small muted">Tick questions (☐) to print them as a worksheet or a review sheet.</span>';
    const rows = recordTicked();
    const marks = rows.reduce((s, r) => s + (Number(r.outOf) || 0), 0);
    return '<b>' + plural(n, 'question') + ' ticked</b><span class="small muted"> · ' + plural(marks, 'mark') + '</span><span class="grow"></span>'
      + '<button class="btn primary small" type="button" id="rec-worksheet">📝 Print as a worksheet</button>'
      + '<button class="btn small" type="button" id="rec-review">🔍 Print a review sheet</button>'
      + '<button class="btn ghost small" type="button" id="rec-print-ticked">🖨 Table of these</button>'
      + (rows.some(r => r.scanned && !r.rebuilt) ? '<button class="btn small rapid-btn" type="button" id="rec-rapid">⚡ Rapid add the ' + plural(rows.filter(r => r.scanned && !r.rebuilt).length, 'scanned one') + '</button>' : '');
  }
  function marksCell(r) {
    if (!r.marked) return '<span class="muted">–</span>';
    const cls = r.score >= r.outOf ? 'good' : r.score > 0 ? 'mid' : 'bad';
    return '<span class="rec-mark ' + cls + '">' + fmtMark(r.score) + '</span>';
  }
  function errorCell(r) {
    if (!r.marked) return '<span class="muted small">not marked</span>';
    if (r.score >= r.outOf) return '<span class="muted">—</span>';
    return '<select class="rec-error' + (r.error ? '' : ' unsorted') + '" data-rec-error="' + esc(r.key) + '" aria-label="Mistake type for S/n ' + r.sn + '">'
      + '<option value="">' + (r.error ? '(clear)' : 'Choose…') + '</option>'
      + RECORD_ERRORS.map(([v, l]) => '<option value="' + v + '"' + (r.error === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>'
      + '<span class="print-only">' + esc(recordErrorText(r) || '—') + '</span>'
      + (r.errorBy === 'teacher' ? '<span class="rec-by" title="Set by the teacher">✓</span>' : '')
      + (r.status ? '<span class="mk-status ' + esc(r.status) + ' rec-status" title="' + esc(MISTAKE_INFO[r.status].tip) + '">' + MISTAKE_INFO[r.status].icon + '</span>' : '');
  }
  function originalLabel(r) {
    const o = r.original || {};
    if (o.kind === 'scan') return '📷 p' + (o.pages || []).join(',');
    if (o.kind === 'paper') return '📄 p' + (o.pages || []).join(',');
    return '✏️ Pen';
  }
  function originalTitle(r) {
    const o = r.original || {};
    if (o.kind === 'scan') return 'The scanned work, page ' + (o.pages || []).join(', ') + (o.box ? ', cut to the question' : '');
    if (o.kind === 'paper') return 'The printed worksheet as scanned, page ' + (o.pages || []).join(', ');
    return 'What was written with the pen and typed on the screen';
  }
  function recordRowHtml(r) {
    const on = record.ticked.has(r.key);
    return '<tr data-rec="' + esc(r.key) + '" class="' + (on ? 'ticked ' : '') + (r.marked && r.score < r.outOf ? 'wrong' : r.marked ? 'right' : 'unmarked') + '">'
      + '<td class="rec-tick no-print"><input type="checkbox" data-rec-tick="' + esc(r.key) + '"' + (on ? ' checked' : '') + ' aria-label="Tick S/n ' + r.sn + '"></td>'
      + '<td class="num">' + r.sn + '</td>'
      + '<td class="rec-date">' + esc(shortDate(r.dateMs)) + (r.practice ? '<div class="small muted">practice</div>' : '') + '</td>'
      + '<td>' + esc(r.topic || '—') + '<div class="small muted">' + esc((SUBJECT_WORD[r.subject] || '') + ' ' + (r.level || '')) + '</div></td>'
      + '<td class="rec-concept">' + (r.concept ? esc(r.concept.charAt(0).toUpperCase() + r.concept.slice(1)) : '<span class="muted">—</span>') + '</td>'
      + '<td class="rec-err">' + errorCell(r) + '</td>'
      + '<td class="num">' + marksCell(r) + '</td>'
      + '<td class="num">' + fmtMark(r.outOf) + (r.autoFull ? ' <span class="rec-auto" title="This question had no marks, so they were assigned: 1 for a Maths option question, 2 for Science, 1 per answer part for written ones (at least 2)">auto</span>' : '') + '</td>'
      + '<td class="rec-link"><a href="' + esc(r.link) + '" data-rec-open="' + esc(r.key) + '" title="Open the question (Ctrl/⌘-click: new tab)">' + esc(r.show) + ' · Q' + r.n + '</a>'
      + (r.label ? '<div class="small muted">' + esc(r.label) + ' on the paper</div>' : '') + rebuiltChip(r) + '</td>'
      + '<td class="rec-orig"><button class="btn ghost small" type="button" data-rec-orig="' + esc(r.key) + '" title="' + esc(originalTitle(r)) + '">' + originalLabel(r) + '</button></td></tr>';
  }
  function drawRecord() {
    const body = $('record-body');
    if (!body || !record.data) return;
    const D = record.data;
    const shown = recordRows();
    const count = $('rec-count');
    if (count) count.textContent = shown.length === D.rows.length ? plural(D.rows.length, 'question') : shown.length + ' of ' + D.rows.length + ' questions shown';
    if (!D.rows.length) {
      body.innerHTML = '<p class="muted">No questions yet. Once ' + esc(record.student.name.split(' ')[0]) + ' hands in a test (on the screen, on paper or scanned), every question shows here with the topic, concept, mistake type and marks.</p>';
      return;
    }
    const scrollY = window.scrollY;
    const focusId = document.activeElement && document.activeElement.id;
    body.innerHTML = recordSummaryHtml(D.summary)
      + (D.summary.autoFull ? '<p class="small muted" style="margin-top:6px"><span class="rec-auto">auto</span> ' + plural(D.summary.autoFull, 'question') + ' had no marks on the paper, so full marks were assigned.</p>' : '')
      + (D.summary.unsorted ? '<p class="small" style="margin-top:6px;color:var(--mid)">' + plural(D.summary.unsorted, 'mistake') + ' have no mistake type yet. Choose one in the table (<a href="#" id="rec-show-unsorted">show them</a>).</p>' : '')
      + (D.rows.some(r => r.scanned && !r.rebuilt && !r.asked) ? '<div class="rapid-note no-print"><span>📷 <b>' + plural(D.rows.filter(r => r.scanned && !r.rebuilt && !r.asked).length, 'question') + '</b> came from scans as words only. ⚡ Rapid add rebuilds them in /cer or /math, so they look exactly as they do in the app, picture and all.</span>'
        + '<button class="btn small rapid-btn" type="button" id="rec-rapid-all">⚡ Rapid add them</button></div>' : '')
      + (D.rows.some(r => r.asked) ? '<p class="small muted no-print">⚡ ' + plural(D.rows.filter(r => r.asked).length, 'question') + ' on its way from Rapid add. They show here as soon as they are made.</p>' : '')
      + recordFiltersHtml() + recordToolsHtml(shown)
      + '<div class="table-scroll rec-scroll"><table class="marks rec-table"><thead><tr><th class="rec-tick no-print"><input type="checkbox" id="rec-tick-head" aria-label="Tick all shown"' + (shown.length && shown.every(r => record.ticked.has(r.key)) ? ' checked' : '') + '></th>'
      + '<th class="num">S/n</th><th>Date</th><th>Topic</th><th>Concept</th><th>Mistake type</th><th class="num">Marks obtained</th><th class="num">Full marks</th><th>Question</th><th>Original</th></tr></thead><tbody>'
      + (shown.length ? shown.map(recordRowHtml).join('') : '<tr><td colspan="10" class="muted center">No questions match. <a href="#" id="rec-clear">Clear the filters</a></td></tr>')
      + '</tbody>' + (shown.length ? recordFootHtml(shown) : '') + '</table></div>';
    wireRecord(shown);
    if (focusId && $(focusId)) { const el = $(focusId); el.focus(); if (el.type === 'search') { const v = el.value; el.setSelectionRange(v.length, v.length); } }
    if (Math.abs(window.scrollY - scrollY) > 2) window.scrollTo({ top: scrollY });
  }
  function recordFootHtml(rows) {
    const marked = rows.filter(r => r.marked);
    const got = marked.reduce((s, r) => s + r.score, 0), total = marked.reduce((s, r) => s + r.outOf, 0);
    return '<tfoot><tr class="total"><td class="no-print"></td><td colspan="5">Total of ' + plural(rows.length, 'question') + (marked.length < rows.length ? ' (' + marked.length + ' marked)' : '') + '</td>'
      + '<td class="num">' + fmtMark(got) + '</td><td class="num">' + fmtMark(total) + '</td><td colspan="2">' + (total ? Math.round(got / total * 100) + '%' : '') + '</td></tr></tfoot>';
  }
  function findRecordRow(key) { return record.data ? record.data.rows.find(r => r.key === key) || null : null; }
  function wireRecord(shown) {
    const f = record.filter;
    const D_HAS_ASKED = () => { const list = record.data.rows.filter(r => r.asked); list.forEach(r => rapidWatch.codes.add(r.code)); return list.length > 0; };
    const redraw = () => drawRecord();
    const bind = (id, key, ev = 'change') => { const el = $(id); if (el) el.addEventListener(ev, () => { f[key] = el.value; if (key === 'subject') f.topic = ''; redraw(); }); };
    bind('rf-subject', 'subject'); bind('rf-topic', 'topic'); bind('rf-show', 'show'); bind('rf-error', 'error'); bind('rf-from', 'from'); bind('rf-to', 'to');
    const q = $('rf-q');
    let timer = null;
    if (q) q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { f.q = q.value; redraw(); }, 250); });
    const clear = $('rec-clear');
    if (clear) clear.addEventListener('click', e => { e.preventDefault(); record.filter = { subject: '', topic: '', show: 'all', error: '', from: '', to: '', q: '' }; redraw(); });
    const rall = $('rec-rapid-all');
    if (rall) rall.addEventListener('click', () => {
      const list = record.data.rows.filter(r => r.scanned && !r.rebuilt && !r.asked);
      if (list.length > 40 && !confirm('Send all ' + list.length + ' scanned questions to Rapid add? Each one costs an AI read.')) return;
      sendToRapidAdd(list.slice(0, 40).map(rapidTargetOfRow));
    });
    if (D_HAS_ASKED()) watchRebuilds(null);
    const unsorted = $('rec-show-unsorted');
    if (unsorted) unsorted.addEventListener('click', e => { e.preventDefault(); Object.assign(f, { show: 'unsorted', error: '' }); redraw(); });
    app.querySelectorAll('[data-rec-type]').forEach(b => b.addEventListener('click', () => { const t = b.getAttribute('data-rec-type'); f.error = f.error === t ? '' : t; if (f.error && f.show === 'right') f.show = 'all'; redraw(); }));
    const tickAll = on => { shown.forEach(r => { if (on) record.ticked.add(r.key); else record.ticked.delete(r.key); }); redraw(); };
    $('rec-tick-all').addEventListener('click', () => tickAll(true));
    $('rec-tick-mistakes').addEventListener('click', () => { shown.filter(r => r.marked && r.score < r.outOf).forEach(r => record.ticked.add(r.key)); redraw(); });
    const untick = $('rec-untick');
    if (untick) untick.addEventListener('click', () => { record.ticked.clear(); redraw(); });
    const head = $('rec-tick-head');
    if (head) head.addEventListener('change', () => tickAll(head.checked));
    $('rec-order').addEventListener('click', () => { record.newestFirst = !record.newestFirst; redraw(); });
    $('rec-csv').addEventListener('click', () => downloadRecordCsv(shown));
    $('rec-print').addEventListener('click', () => openRecordPrint(shown));
    app.querySelectorAll('[data-rec-tick]').forEach(box => box.addEventListener('change', () => {
      const key = box.getAttribute('data-rec-tick');
      if (box.checked) record.ticked.add(key); else record.ticked.delete(key);
      const tr = box.closest('tr');
      if (tr) tr.classList.toggle('ticked', box.checked);
      const bar = $('rec-ticked');
      if (bar) { bar.innerHTML = recordTickedBarHtml(); bar.classList.toggle('on', record.ticked.size > 0); wireTickedBar(); }
      if (head) head.checked = shown.length > 0 && shown.every(r => record.ticked.has(r.key));
    }));
    // A click on a row (not on a control) ticks it, like a list in a mail app.
    app.querySelectorAll('tr[data-rec]').forEach(tr => tr.addEventListener('click', e => {
      if (e.target.closest('a, button, select, input, label')) return;
      const box = tr.querySelector('[data-rec-tick]');
      if (box) { box.checked = !box.checked; box.dispatchEvent(new Event('change')); }
    }));
    app.querySelectorAll('[data-rec-error]').forEach(sel => sel.addEventListener('change', () => setRecordError(sel.getAttribute('data-rec-error'), sel.value, sel)));
    app.querySelectorAll('[data-rec-open]').forEach(a => a.addEventListener('click', e => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
      e.preventDefault();
      const r = findRecordRow(a.getAttribute('data-rec-open'));
      if (r) openRecordQuestion(r.code, r.n, r);
    }));
    app.querySelectorAll('[data-rec-orig]').forEach(b => b.addEventListener('click', () => {
      const r = findRecordRow(b.getAttribute('data-rec-orig'));
      if (r) openOriginal(r);
    }));
    wireTickedBar();
  }
  function wireTickedBar() {
    const w = $('rec-worksheet'), rv = $('rec-review'), pt = $('rec-print-ticked');
    if (w) w.addEventListener('click', () => openRecordWorksheet(recordTicked()));
    if (rv) rv.addEventListener('click', () => openRecordReview(recordTicked()));
    if (pt) pt.addEventListener('click', () => openRecordPrint(recordTicked(), { ticked: true }));
    const ra = $('rec-rapid');
    if (ra) ra.addEventListener('click', () => sendToRapidAdd(recordTicked().filter(r => r.scanned && !r.rebuilt).map(rapidTargetOfRow)));
  }
  async function setRecordError(key, value, sel) {
    const r = findRecordRow(key);
    if (!r) return;
    sel.disabled = true;
    try {
      const data = await adminCall('recordError', { code: r.code, n: r.n, error: value });
      Object.assign(r, data.row, { sn: r.sn });
      // The summary's mistake types move with it.
      recomputeRecordSummary();
      toast(value ? 'S/n ' + r.sn + ': ' + RECORD_ERROR_LABEL[value].replace(/^\S+\s/, '') + '.' : 'S/n ' + r.sn + ': mistake type cleared.');
      drawRecord();
    } catch (error) { toast(errorText(error), true); sel.disabled = false; }
  }
  function recomputeRecordSummary() {
    const D = record.data;
    const rows = D.rows, marked = rows.filter(r => r.marked);
    const got = Math.round(marked.reduce((s, r) => s + r.score, 0) * 10) / 10, total = Math.round(marked.reduce((s, r) => s + r.outOf, 0) * 10) / 10;
    const types = {};
    for (const r of marked) if (r.error && r.score < r.outOf) { const e = types[r.error] || { type: r.error, label: RECORD_ERROR_LABEL[r.error], count: 0, lost: 0 }; e.count++; e.lost = Math.round((e.lost + r.outOf - r.score) * 10) / 10; types[r.error] = e; }
    D.summary = Object.assign({}, D.summary, { questions: rows.length, marked: marked.length, right: marked.filter(r => r.score >= r.outOf).length, got, total,
      pct: total > 0 ? Math.round(got / total * 100) : null, unsorted: marked.filter(r => r.score < r.outOf && !r.error).length, types: Object.values(types).sort((a, b) => b.lost - a.lost) });
  }

  // ─── The CSV ───
  function csvCell(v) { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function downloadRecordCsv(rows) {
    const s = record.student;
    const head = ['S/n', 'Date', 'Subject', 'Level', 'Topic', 'Concept', 'Mistake type', 'Marks obtained', 'Full marks', 'Full marks assigned', 'Test', 'Question', 'Question link', 'Original', 'Mistake bank'];
    const lines = [head.map(csvCell).join(',')].concat(rows.map(r => [r.sn, dayKey(r.dateMs), SUBJECT_WORD[r.subject] || r.subject, r.level, r.topic, r.concept, recordErrorText(r).replace(/^\S+\s/, ''),
      r.marked ? r.score : '', r.outOf, r.autoFull ? 'auto' : '', r.show, 'Q' + r.n + (r.label ? ' (' + r.label + ')' : ''), r.link, originalTitle(r), r.status ? MISTAKE_INFO[r.status].label : ''].map(csvCell).join(',')));
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (s.name.replace(/[^A-Za-z0-9]+/g, '-') + '-question-record-' + dayKey(Date.now()) + '.csv').toLowerCase();
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast('CSV saved: ' + plural(rows.length, 'row') + '.');
  }

  // ─── The original work ───
  async function scanPageUrl(code, page) {
    const k = code + ':' + page;
    if (!pageCache.has(k)) {
      pageCache.set(k, adminCall('scanImage', { code, page }).then(d => 'data:image/jpeg;base64,' + d.image).catch(e => { pageCache.delete(k); throw e; }));
    }
    return pageCache.get(k);
  }
  // The pictures of what the student wrote, each { src, caption }. A scanned question
  // with a box is cut to it (the whole page follows); a printed page is shown whole; on
  // the screen it is the pen work (the working paper, drawings on the pictures).
  async function originalPictures(r, { cutOnly = false } = {}) {
    const o = r.original || {};
    const out = [];
    if (o.kind === 'scan' || o.kind === 'paper') {
      for (const page of (o.pages || []).slice(0, 3)) {
        const src = await scanPageUrl(r.code, page);
        let cut = '';
        if (o.box && o.pages.length === 1) { try { cut = await cutBox(src, o.box, { grow: true, margin: 0.02 }); } catch (e) { cut = ''; } }
        if (cut) out.push({ src: cut, caption: 'Question ' + (r.label || r.n) + ', cut from page ' + page + ' of the scan', cut: true });
        if (!cut || !cutOnly) out.push({ src, caption: 'Page ' + page + ' of the ' + (o.kind === 'scan' ? 'scan' : 'printed worksheet, as scanned'), page: true });
      }
      return out;
    }
    const detail = await recordDetail(r.code, r.n);
    const inks = detail.question.answer.inks || [];
    if (inks.length) {
      const data = await adminCall('ink', { code: r.code, n: r.n });
      for (const [k, v] of Object.entries(data.inks || {})) out.push({ src: 'data:image/jpeg;base64,' + v, caption: k === 'pad' ? 'The working paper' : 'Drawn on the picture' });
    }
    return out;
  }
  const detailCache = new Map();
  function recordDetail(code, n) {
    const k = code + ':' + n;
    if (!detailCache.has(k)) detailCache.set(k, adminCall('recordQuestion', { code, n }).catch(e => { detailCache.delete(k); throw e; }));
    return detailCache.get(k);
  }
  function studentAnswerText(q) {
    if (q.kind === 'mcq') {
      if (q.answer.choice) return 'Option ' + q.answer.choice + (q.options[q.answer.choice - 1] ? ': ' + q.options[q.answer.choice - 1] : '');
      return q.read ? q.read : '(no option chosen)';
    }
    const typed = (q.answer.texts || []).map((t, i) => ((q.view.boxes || [])[i] && q.view.boxes[i].part ? q.view.boxes[i].part + ' ' : '') + (t || '')).filter(t => t.trim()).join('\n');
    if (typed) return typed + (q.read && q.answer.inks.length ? '\nRead from the working: ' + q.read : '');
    if (q.read) return 'Read from the work: ' + q.read;
    return q.answer.inks.length ? '(written in the working)' : '(no answer)';
  }
  function rightAnswerText(q) {
    const k = q.answerKey || {};
    if (q.kind === 'mcq' && k.option) {
      const opt = q.view.options && q.view.options[k.option - 1] ? q.view.options[k.option - 1].text : '';
      const extra = k.model && k.model.trim() !== opt.trim() && !/^option\s*\d/i.test(k.model.trim()) ? '\n' + k.model : '';
      return 'Option ' + k.option + (opt ? ': ' + opt : '') + extra;
    }
    const lines = [];
    if (k.model) lines.push(k.model);
    for (const c of k.cer || []) lines.push((c.part ? '(' + String(c.part).replace(/[()]/g, '') + ') ' : '') + ['claim', 'evidence', 'reasoning'].filter(x => c.cer && c.cer[x]).map(x => c.cer[x]).join(' '));
    if (!lines.length && q.right && q.right.text) lines.push(q.right.text);
    return lines.join('\n') || '(no answer key: the marker worked it out)';
  }
  function picturesHtml(pics) {
    if (!pics.length) return '<p class="small muted">Nothing was written with the pen for this question.</p>';
    return '<div class="orig-pics">' + pics.map(p => '<figure class="' + (p.cut ? 'cut' : p.page ? 'page' : '') + '"><img src="' + esc(p.src) + '" alt="' + esc(p.caption) + '"><figcaption>' + esc(p.caption) + '</figcaption></figure>').join('') + '</div>';
  }
  function modalShell(title, inner, { wide = true } = {}) {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal' + (wide ? ' rec-modal' : '') + '" role="dialog" aria-modal="true"><div class="row" style="align-items:center"><h2 class="grow" style="margin:0">' + title + '</h2>'
      + '<button class="icon-btn" type="button" data-close aria-label="Close">✕</button></div><div class="rec-modal-body">' + inner + '</div></div>';
    const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    bg.addEventListener('click', e => { if (e.target === bg) close(); });
    bg.querySelector('[data-close]').addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    document.body.appendChild(bg);
    return { bg, close, body: bg.querySelector('.rec-modal-body') };
  }
  async function openOriginal(r) {
    const m = modalShell('📄 Original · S/n ' + r.sn + ' · ' + esc(r.show) + ' Q' + r.n, '<div class="center" style="padding:var(--space-lg)"><span class="pick-spin"></span><p class="small muted">Getting the original…</p></div>');
    try {
      const [detail, pics] = await Promise.all([recordDetail(r.code, r.n), originalPictures(r)]);
      const q = detail.question;
      m.body.innerHTML = '<p class="small muted" style="margin:6px 0 10px">' + esc(shortDate(r.dateMs) + ' · ' + r.topic + (r.concept ? ' · ' + r.concept : '')) + ' · '
        + (r.marked ? fmtMark(r.score) + ' / ' + fmtMark(r.outOf) + ' marks' : 'not marked') + (recordErrorText(r) ? ' · ' + esc(recordErrorText(r)) : '') + '</p>'
        + picturesHtml(pics)
        + '<div class="qr-answers" style="margin-top:10px"><div><small>' + esc(record.student ? record.student.name.split(' ')[0] : 'Student') + '\'s answer</small>' + esc(studentAnswerText(q)) + '</div>'
        + '<div><small>Answer</small>' + esc(rightAnswerText(q)) + '</div></div>'
        + '<div class="row" style="margin-top:var(--space-md)"><button class="btn small" type="button" id="orig-q">❓ Open the question</button>'
        + (pics.length ? '<button class="btn ghost small" type="button" id="orig-print">🖨 Print this</button>' : '') + '</div>';
      $('orig-q').addEventListener('click', () => { m.close(); openRecordQuestion(r.code, r.n, r); });
      const p = $('orig-print');
      if (p) p.addEventListener('click', () => printRecordReview([r], { originals: true, answers: true, status: () => {} }));
    } catch (error) {
      m.body.innerHTML = '<p style="color:var(--bad)">' + esc(errorText(error)) + '</p>';
    }
  }

  // ─── One question (the link) ───
  async function openRecordQuestion(codeRaw, n, rowHint) {
    const code = String(codeRaw).replace(/-/g, '').toUpperCase();
    const m = modalShell('❓ ' + esc((rowHint ? rowHint.show : code.slice(0, 3) + '-' + code.slice(3)) + ' · Question ' + n), '<div class="center" style="padding:var(--space-lg)"><span class="pick-spin"></span></div>');
    try {
      const d = await recordDetail(code, n);
      const q = d.question, t = d.test;
      const r = rowHint || q;
      m.body.innerHTML = '<div class="row small" style="margin:6px 0 10px;gap:6px">'
        + (t.studentName ? '<span class="chip">👤 ' + esc(t.studentName) + '</span>' : '')
        + '<span class="chip">' + esc((SUBJECT_WORD[t.subject] || '') + ' ' + (q.level || t.level || '')) + '</span><span class="chip">' + esc(shortDate(q.dateMs)) + '</span>'
        + '<span class="chip">' + esc(q.topic || '—') + '</span>'
        + (q.marked ? '<span class="chip">' + fmtMark(q.score) + ' / ' + fmtMark(q.outOf) + (q.autoFull ? ' (auto)' : '') + '</span>' : '<span class="chip">not marked</span>')
        + (recordErrorText(q) ? '<span class="chip err-chip">' + esc(recordErrorText(q)) + '</span>' : '')
        + (q.mode === 'scan' ? '<span class="chip">📷 scanned work</span>' : q.mode === 'paper' ? '<span class="chip">📝 paper</span>' : '') + '</div>'
        + (q.concepts.length ? '<p class="small muted">🎯 ' + q.concepts.map(o => esc(o.text)).join(' · ') + '</p>' : '')
        + '<div class="q-body rec-q">' + blocksHtml(q.view) + (q.kind === 'mcq' ? '<ol class="rec-options">' + (q.view.options || []).map((o, i) => '<li class="' + (q.answerKey && q.answerKey.option === i + 1 ? 'key' : '') + (q.answer.choice === i + 1 ? ' chose' : '') + '">' + esc(o.text) + (o.image ? '<br><img src="' + esc(o.image) + '" alt="">' : '') + '</li>').join('') + '</ol>' : '') + '</div>'
        + '<div class="qr-answers"><div><small>' + esc((t.studentName || 'Student').split(' ')[0]) + '\'s answer</small>' + esc(studentAnswerText(q)) + '</div><div><small>Answer</small>' + esc(rightAnswerText(q)) + '</div></div>'
        + (q.answerKey && q.answerKey.image ? '<img class="rec-key-img" src="' + esc(q.answerKey.image) + '" alt="Worked answer">' : '')
        + (q.feedback ? '<p class="small" style="margin-top:8px">💬 ' + esc(q.feedback) + '</p>' : '')
        + (q.mistake ? '<p class="small muted">For the teacher: ' + esc(q.mistake) + '</p>' : '')
        + (q.rebuilt ? '<p class="small rapid-line">⚡ Rebuilt by ' + esc(q.rebuilt.bank === 'math' ? '/math' : '/cer') + ' Rapid add' + (q.rebuilt.where === 'vetting' ? ', waiting in vetting for you to approve' : '') + '. The marks and the scan are as they were.</p>'
          : q.scanned ? '<p class="small rapid-line">📷 Read off the scan as words only. <button class="btn small rapid-btn" type="button" id="rq-rapid">⚡ Rebuild with ' + esc(q.subject === 'math' ? '/math' : '/cer') + ' Rapid add</button></p>' : '')
        + '<div id="rq-orig" class="rq-orig"><button class="btn ghost small" type="button" id="rq-orig-go">' + originalLabel(q) + ': show the original</button></div>'
        + '<div class="row" style="margin-top:var(--space-md)"><button class="btn small" type="button" id="rq-test">📝 Open the whole test</button>'
        + (t.studentId ? '<button class="btn ghost small" type="button" id="rq-student">👤 ' + esc(t.studentName.split(' ')[0]) + '\'s record</button>' : '')
        + '<button class="btn ghost small" type="button" id="rq-copy">🔗 Copy link</button>'
        + '<button class="btn ghost small" type="button" id="rq-print">🖨 Print it</button></div>';
      $('rq-orig-go').addEventListener('click', async e => {
        e.currentTarget.disabled = true; e.currentTarget.innerHTML = '<span class="spinner"></span> Getting the original…';
        try { $('rq-orig').innerHTML = picturesHtml(await originalPictures(Object.assign({}, q, { code, n }))); }
        catch (error) { $('rq-orig').innerHTML = '<p class="small" style="color:var(--bad)">' + esc(errorText(error)) + '</p>'; }
      });
      $('rq-test').addEventListener('click', async e => {
        e.currentTarget.disabled = true;
        try { const data = await adminCall('get', { code }); m.close(); openAdminTest(data); setTimeout(() => { const el = $('qr-' + n); if (el) { el.scrollIntoView({ block: 'start' }); el.classList.add('flash'); } }, 300); }
        catch (error) { toast(errorText(error), true); e.currentTarget.disabled = false; }
      });
      const st = $('rq-student');
      if (st) st.addEventListener('click', () => { m.close(); openStudentAdmin(t.studentId); });
      const rr = $('rq-rapid');
      if (rr) rr.addEventListener('click', () => { rr.disabled = true; sendToRapidAdd([rapidTargetOfRow(Object.assign({}, q, { code, n }))]); });
      $('rq-copy').addEventListener('click', () => copy(q.link, 'Link to this question copied.'));
      $('rq-print').addEventListener('click', () => {
        const row = Object.assign({}, q, { sn: r.sn || 1, code, n, show: t.show });
        printRecordReview([row], { originals: true, answers: true, status: () => {} });
      });
    } catch (error) {
      m.body.innerHTML = '<p style="color:var(--bad)">' + esc(errorText(error)) + '</p>';
    }
  }

  // ─── Printing ───
  // A document in a hidden frame, printed; the browser lays out the pages (the table's
  // head repeats on every page). In the browser checks the page is kept, not printed.
  // The frame has the paper's width, so the browser lays the page out at the size it
  // prints (a portrait sheet laid out 297 mm wide ran off the right edge, 10 Dec 2026).
  async function printDocument(title, css, html, { landscape = false } = {}) {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;border:0;' + (landscape ? 'width:277mm;height:190mm' : 'width:184mm;height:271mm');
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    doc.open();
    doc.write('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>' + css + '</style></head><body>' + html + '</body></html>');
    doc.close();
    await waitImages(doc, 12000);
    await new Promise(r => setTimeout(r, 200));
    const win = frame.contentWindow;
    win.addEventListener('afterprint', () => setTimeout(() => frame.remove(), 1500), { once: true });
    setTimeout(() => { if (document.body.contains(frame)) frame.remove(); }, 10 * 60000);
    if (window.__polymathNoPrint) { window.__polymathLastPrint = { title, html: doc.documentElement.outerHTML, width: frame.style.width, overflow: doc.documentElement.scrollWidth - frame.clientWidth }; frame.remove(); return; }
    win.focus();
    win.print();
  }
  const RECORD_PRINT_CSS = `
*{box-sizing:border-box}
body{margin:0;font-family:'Century Gothic',CenturyGothic,AppleGothic,Arial,sans-serif;color:#111;font-size:9.5pt;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.head{display:flex;align-items:center;gap:4mm;border-bottom:.4mm solid #222;padding-bottom:2.5mm;margin-bottom:3mm}
.head img{height:12mm}
.head .t{flex:1}
.head .t b{display:block;font-size:14pt}
.head .who{text-align:right;font-size:9pt;line-height:1.35}
.sum{display:flex;flex-wrap:wrap;gap:2mm 5mm;margin:0 0 3mm;font-size:9pt}
.sum span b{font-size:10.5pt}
table{width:100%;border-collapse:collapse}
thead{display:table-header-group}
tfoot{display:table-row-group}
th{background:#056c76;color:#fff;font-size:8.5pt;text-align:left;padding:1.6mm 1.8mm;border:.2mm solid #056c76}
td{border:.2mm solid #bbb;padding:1.4mm 1.8mm;vertical-align:top}
tr{break-inside:avoid;page-break-inside:avoid}
tbody tr:nth-child(even) td{background:#f6f8f9}
td.num,th.num{text-align:center;white-space:nowrap}
td.bad{color:#be123c;font-weight:800} td.good{color:#15803d;font-weight:800} td.mid{color:#b45309;font-weight:800}
.sub{display:block;color:#666;font-size:7.5pt}
.auto{display:inline-block;font-size:6.5pt;border:.2mm solid #999;border-radius:1mm;padding:0 .8mm;color:#555;margin-left:.8mm;vertical-align:middle}
a{color:#056c76;text-decoration:none;font-weight:700}
.orig img{max-width:50mm;max-height:24mm;display:block;border:.2mm solid #ccc}
td.date,td.q{white-space:nowrap}
.qtext{display:block;color:#333;font-size:7.5pt;margin-top:.6mm}
tr.total td{font-weight:800;background:#e0f2f1 !important}
.foot{margin-top:3mm;font-size:7.5pt;color:#666;display:flex;justify-content:space-between}
`;
  function openRecordPrint(rows, { ticked = false } = {}) {
    if (!rows.length) { toast('No questions to print.', true); return; }
    const anyPictures = rows.some(r => r.original && r.original.kind !== 'screen');
    const m = modalShell('🖨 Print the table', '<p class="small muted" style="margin:6px 0 12px">' + plural(rows.length, 'question') + (ticked ? ' ticked' : ' shown') + ' · A4 landscape. In the print window you can choose <b>Save as PDF</b>; the question links stay clickable in the PDF.</p>'
      + '<label class="check"><input type="checkbox" id="rp-orig"' + (RECORD_PRINT.originals ? ' checked' : '') + '><span>A small picture of the original work in the Original column' + (anyPictures ? '' : ' (pen work from the screen)') + '</span></label>'
      + '<label class="check"><input type="checkbox" id="rp-q"' + (RECORD_PRINT.questions ? ' checked' : '') + '><span>The first words of each question under the concept</span></label>'
      + '<div class="row" style="margin-top:6px"><button class="btn primary big grow" type="button" id="rp-go">🖨 Print / Save as PDF</button></div>'
      + '<p class="small muted" id="rp-status" style="margin-top:10px" aria-live="polite"></p>', { wide: false });
    $('rp-go').addEventListener('click', async () => {
      RECORD_PRINT.originals = $('rp-orig').checked; RECORD_PRINT.questions = $('rp-q').checked;
      const go = $('rp-go');
      go.disabled = true; go.innerHTML = '<span class="spinner"></span> Laying out…';
      try {
        await printRecordTable(rows, { originals: RECORD_PRINT.originals, questions: RECORD_PRINT.questions, status: s => { const el = $('rp-status'); if (el) el.textContent = s; } });
        m.close();
        toast('Table ready: ' + plural(rows.length, 'row') + '.');
      } catch (error) {
        toast(error && error.code ? errorText(error) : 'The table could not be laid out.', true);
        go.disabled = false; go.textContent = '🖨 Print / Save as PDF';
      }
    });
  }
  // A whole scanned page has wide white margins: cut them off for the printed sheets.
  async function trimWhite(src, { pad = 0.015 } = {}) {
    const img = await loadImg(src);
    const W = img.naturalWidth, H = img.naturalHeight;
    if (!W || !H) return src;
    const scale = Math.min(1, 900 / Math.max(W, H));
    const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    let d;
    try { d = ctx.getImageData(0, 0, w, h).data; } catch (e) { return src; }
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      if (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 < 170) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return src;
    const px = Math.round(w * pad), py = Math.round(h * pad);
    x0 = Math.max(0, x0 - px); y0 = Math.max(0, y0 - py); x1 = Math.min(w, x1 + px); y1 = Math.min(h, y1 + py);
    if ((x1 - x0) * (y1 - y0) > w * h * 0.92) return src;
    const k = 1 / scale;
    const out = document.createElement('canvas');
    const cw = Math.round((x1 - x0) * k), ch = Math.round((y1 - y0) * k);
    const f = Math.min(1, 1400 / Math.max(cw, ch));
    out.width = Math.max(1, Math.round(cw * f)); out.height = Math.max(1, Math.round(ch * f));
    const o = out.getContext('2d');
    o.fillStyle = '#fff'; o.fillRect(0, 0, out.width, out.height);
    o.drawImage(img, x0 * k, y0 * k, cw, ch, 0, 0, out.width, out.height);
    return out.toDataURL('image/jpeg', 0.86);
  }
  async function thumbnailFor(r) {
    try {
      const pics = await originalPictures(r, { cutOnly: true });
      const pick = pics.find(p => p.cut) || pics[0];
      if (!pick) return '';
      // Shrink: a whole page goes in as a thumbnail, not megabytes.
      const img = await loadImg(pick.page ? await trimWhite(pick.src) : pick.src);
      const scale = Math.min(1, 520 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.8);
    } catch (e) { return ''; }
  }
  async function printRecordTable(rows, { originals = true, questions = false, status = () => {} } = {}) {
    const s = record.student;
    const thumbs = {};
    if (originals) {
      let done = 0;
      for (const r of rows) {
        status('Getting the original work: ' + (done + 1) + ' of ' + rows.length + '…');
        thumbs[r.key] = await thumbnailFor(r);
        done++;
      }
    }
    status('Laying out the table…');
    const marked = rows.filter(r => r.marked);
    const got = marked.reduce((a, r) => a + r.score, 0), total = marked.reduce((a, r) => a + r.outOf, 0);
    const types = {};
    marked.forEach(r => { if (r.score < r.outOf && r.error) types[r.error] = (types[r.error] || 0) + 1; });
    const f = record.filter;
    const filterWords = [f.subject && SUBJECT_WORD[f.subject], f.topic, f.show !== 'all' && (RECORD_SHOW.find(x => x[0] === f.show) || [])[1], f.error && RECORD_ERROR_LABEL[f.error].replace(/^\S+\s/, ''),
      f.from && 'from ' + f.from, f.to && 'to ' + f.to, f.q && '"' + f.q + '"'].filter(Boolean);
    const html = '<div class="head"><img src="' + esc(LOGO) + '" alt=""><div class="t"><b>Question record · ' + esc(s.name) + '</b>Polymath Learning Centre · ' + esc(s.group || 'Master Class') + '</div>'
      + '<div class="who">' + esc(levelWord(s.level)) + (s.school ? ' · ' + esc(s.school) : '') + '<br>Login ID ' + esc(s.id) + '<br>Printed ' + esc(fmtDate(Date.now())) + '</div></div>'
      + '<div class="sum"><span><b>' + rows.length + '</b> questions</span><span><b>' + fmtMark(got) + ' / ' + fmtMark(total) + '</b> marks' + (total ? ' (' + Math.round(got / total * 100) + '%)' : '') + '</span>'
      + '<span><b>' + marked.filter(r => r.score < r.outOf).length + '</b> mistakes</span>'
      + Object.entries(types).map(([k, v]) => '<span>' + esc(RECORD_ERROR_LABEL[k].replace(/^\S+\s/, '')) + ': <b>' + v + '</b></span>').join('')
      + (filterWords.length ? '<span style="color:#666">Showing: ' + esc(filterWords.join(' · ')) + '</span>' : '') + '</div>'
      + '<table><thead><tr><th class="num">S/n</th><th>Date</th><th>Topic</th><th>Concept</th><th>Mistake type</th><th class="num">Marks obtained</th><th class="num">Full marks</th><th>Question</th><th>Original</th></tr></thead><tbody>'
      + rows.map(r => {
        const cls = !r.marked ? '' : r.score >= r.outOf ? 'good' : r.score > 0 ? 'mid' : 'bad';
        return '<tr><td class="num">' + r.sn + '</td><td class="date">' + esc(shortDate(r.dateMs)) + (r.practice ? '<span class="sub">practice</span>' : '') + '</td>'
          + '<td>' + esc(r.topic || '—') + '<span class="sub">' + esc((SUBJECT_WORD[r.subject] || '') + ' ' + (r.level || '')) + '</span></td>'
          + '<td>' + esc(r.concept ? r.concept.charAt(0).toUpperCase() + r.concept.slice(1) : '—') + (questions ? '<span class="qtext">' + esc(plainQuestion(r.view, 140)) + '</span>' : '') + '</td>'
          + '<td>' + esc(r.marked ? (r.score >= r.outOf ? '—' : (recordErrorText(r).replace(/^\S+\s/, '') || '')) : 'not marked') + '</td>'
          + '<td class="num ' + cls + '">' + (r.marked ? fmtMark(r.score) : '–') + '</td><td class="num">' + fmtMark(r.outOf) + (r.autoFull ? '<span class="auto">auto</span>' : '') + '</td>'
          + '<td class="q"><a href="' + esc(r.link) + '">' + esc(r.show) + ' · Q' + r.n + '</a>' + (r.label ? '<span class="sub">' + esc(r.label) + ' on the paper</span>' : '') + '</td>'
          + '<td class="orig">' + (thumbs[r.key] ? '<img src="' + thumbs[r.key] + '" alt="">' : r.original && r.original.kind === 'screen' ? (r.read ? 'Wrote: ' + esc(r.read) : 'On the screen') : esc(originalTitle(r))) + '</td></tr>';
      }).join('')
      + '<tr class="total"><td colspan="5">Total</td><td class="num">' + fmtMark(got) + '</td><td class="num">' + fmtMark(total) + '</td><td colspan="2">' + (total ? Math.round(got / total * 100) + '%' : '') + '</td></tr>'
      + '</tbody></table><div class="foot"><span>Polymath Learning Centre · polymathlc.com.sg/test</span><span>Full marks marked "auto" were assigned because the question had none.</span></div>';
    await printDocument(s.name + ' · question record · ' + dayKey(Date.now()), '@page{size:A4 landscape;margin:10mm 10mm 12mm}' + RECORD_PRINT_CSS, html, { landscape: true });
  }

  // The ticked questions as a fresh worksheet: the same A4 worksheet as a test (cover,
  // working space, the answer key at the back), not saved as a test and with no QR.
  function openRecordWorksheet(rows) {
    if (!rows.length) { toast('Tick some questions first.', true); return; }
    const s = record.student;
    const subjects = [...new Set(rows.map(r => r.subject))];
    const t = recordSheetTest(rows);
    const m = modalShell('📝 Print as a worksheet', '<p class="small muted" style="margin:6px 0 12px">' + plural(rows.length, 'question') + ' · ' + plural(t.totalMarks, 'mark')
      + (subjects.length > 1 ? ' · Maths and Science together' : '') + '. A4, the same layout as a test. In the print window you can also choose <b>Save as PDF</b>.</p>'
      + '<label class="check"><input type="checkbox" id="rw-cover"' + (paperOpts.cover ? ' checked' : '') + '><span>Cover page</span></label>'
      + '<label class="check"><input type="checkbox" id="rw-name"' + (paperOpts.name ? ' checked' : '') + '><span>Print ' + esc(s.name.split(' ')[0]) + '\'s name on it</span></label>'
      + '<label class="field"><span>Title</span><input type="text" id="rw-title" maxlength="60" value="' + esc(t.sheetTitle) + '"></label>'
      + '<div class="field" style="margin-bottom:var(--space-md)"><span style="display:block;font-weight:700;font-size:14px;margin-bottom:6px">Space for working</span><div class="seg" id="rw-space">'
      + [['less', 'Less'], ['normal', 'Normal'], ['more', 'More']].map(([v, l]) => '<button type="button" data-v="' + v + '" class="' + (paperOpts.space === v ? 'on' : '') + '">' + l + '</button>').join('') + '</div></div>'
      + '<label class="check"><input type="checkbox" id="rw-key"' + (paperOpts.key ? ' checked' : '') + '><span>Answer key at the back (teacher\'s copy)</span></label>'
      + '<div class="row" style="margin-top:6px"><button class="btn primary big grow" type="button" id="rw-go">🖨 Print / Save as PDF</button></div>'
      + '<p class="small muted" id="rw-status" style="margin-top:10px" aria-live="polite"></p>', { wide: false });
    m.bg.querySelectorAll('#rw-space [data-v]').forEach(b => b.addEventListener('click', () => {
      paperOpts.space = b.getAttribute('data-v');
      m.bg.querySelectorAll('#rw-space [data-v]').forEach(x => x.classList.toggle('on', x === b));
    }));
    $('rw-go').addEventListener('click', async () => {
      paperOpts.cover = $('rw-cover').checked; paperOpts.name = $('rw-name').checked; paperOpts.key = $('rw-key').checked;
      t.sheetTitle = $('rw-title').value.trim() || 'Question practice';
      const go = $('rw-go');
      go.disabled = true; go.innerHTML = '<span class="spinner"></span> Laying out the pages…';
      const savedQr = paperOpts.qr, savedEdit = paperOpts.coverEdit;
      paperOpts.qr = false; paperOpts.coverEdit = null;
      try {
        const rep = { questions: rows.map((r, i) => ({ n: i + 1, kind: r.kind, marks: r.outOf, view: r.view, topic: r.topic, src: r.src, key: r.answerKey || {}, los: r.concepts || [] })) };
        const result = await printWorksheet(t, rep, st => { const el = $('rw-status'); if (el) el.textContent = st; }, async () => ({ paper: null }));
        m.close();
        toast('Worksheet ready: ' + plural(result.pages, 'page') + (result.keyPages ? ' + ' + plural(result.keyPages, 'answer key page') : '') + '.');
      } catch (error) {
        toast(error && error.code ? errorText(error) : 'The worksheet could not be laid out (' + (error && error.message || 'error') + ').', true);
        go.disabled = false; go.textContent = '🖨 Print / Save as PDF';
      } finally { paperOpts.qr = savedQr; paperOpts.coverEdit = savedEdit; }
    });
  }
  function recordSheetTest(rows) {
    const s = record.student;
    const subjects = [...new Set(rows.map(r => r.subject))];
    const levels = [...new Set(rows.map(r => r.level).filter(Boolean))].sort();
    return { code: 'RECORD', show: s.id.toUpperCase() + ' · ' + dayKey(Date.now()), student: { name: s.name }, subject: subjects.length === 1 ? subjects[0] : 'mixed',
      level: levels.length === 1 ? levels[0] : (s.level || ''), count: rows.length, minutes: 0, totalMarks: rows.reduce((a, r) => a + (Number(r.outOf) || 0), 0), sheetTitle: 'Question practice', record: true };
  }

  // The review sheet: each ticked question with the student's original work, the marks,
  // the mistake type, the answer and the feedback.
  function openRecordReview(rows) {
    if (!rows.length) { toast('Tick some questions first.', true); return; }
    const m = modalShell('🔍 Print a review sheet', '<p class="small muted" style="margin:6px 0 12px">' + plural(rows.length, 'question') + ', each with what ' + esc(record.student.name.split(' ')[0]) + ' wrote, the marks and the mistake type. A4 portrait.</p>'
      + '<label class="check"><input type="checkbox" id="rv-orig" checked><span>The original work (the scan cut to the question, or the pen working)</span></label>'
      + '<label class="check"><input type="checkbox" id="rv-ans" checked><span>The answer and the feedback (untick to hand it to the student to try first)</span></label>'
      + '<div class="row" style="margin-top:6px"><button class="btn primary big grow" type="button" id="rv-go">🖨 Print / Save as PDF</button></div>'
      + '<p class="small muted" id="rv-status" style="margin-top:10px" aria-live="polite"></p>', { wide: false });
    $('rv-go').addEventListener('click', async () => {
      const go = $('rv-go');
      go.disabled = true; go.innerHTML = '<span class="spinner"></span> Laying out…';
      try {
        await printRecordReview(rows, { originals: $('rv-orig').checked, answers: $('rv-ans').checked, status: st => { const el = $('rv-status'); if (el) el.textContent = st; } });
        m.close();
        toast('Review sheet ready: ' + plural(rows.length, 'question') + '.');
      } catch (error) {
        toast(error && error.code ? errorText(error) : 'The review sheet could not be laid out.', true);
        go.disabled = false; go.textContent = '🖨 Print / Save as PDF';
      }
    });
  }
  const REVIEW_CSS = `
@page{size:A4;margin:12mm 13mm 14mm}
*{box-sizing:border-box}
body{margin:0;font-family:'Century Gothic',CenturyGothic,AppleGothic,Arial,sans-serif;color:#111;font-size:10.5pt;line-height:1.45;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.head{display:flex;align-items:center;gap:4mm;border-bottom:.4mm solid #222;padding-bottom:2.5mm;margin-bottom:4mm}
.head img{height:12mm}.head .t{flex:1}.head .t b{display:block;font-size:14pt}.head .who{text-align:right;font-size:9pt}
.rq{border:.3mm solid #999;border-radius:2mm;padding:3mm 4mm;margin-bottom:4mm;max-width:100%;overflow-wrap:anywhere}
.rq + .rq{break-before:auto}
html,body{width:100%;max-width:100%}
.rq-head{display:flex;flex-wrap:wrap;gap:1.5mm 3mm;align-items:baseline;border-bottom:.2mm solid #ddd;padding-bottom:1.5mm;margin-bottom:2mm}
.rq-head .n{font-weight:800;font-size:11.5pt;border:.35mm solid #111;border-radius:1.5mm;padding:0 2mm}
.rq-head .m{margin-left:auto;font-weight:800}
.rq-head .m.bad{color:#be123c}.rq-head .m.good{color:#15803d}.rq-head .m.mid{color:#b45309}
.tag{font-size:8.5pt;background:#eef2f3;border-radius:1.5mm;padding:.2mm 1.6mm}
.tag.err{background:#fef3c7;color:#7a4a00}
.concept{font-size:9pt;color:#444;margin-bottom:1.5mm}
p.qt{margin:0 0 1.5mm;white-space:pre-wrap}
.fig img{max-width:100%;max-height:70mm;display:block;margin:1mm 0}
table.qt{border-collapse:collapse;margin:1mm 0 2mm;font-size:9.5pt}table.qt td{border:.25mm solid #555;padding:.8mm 2mm}
ol.opts{margin:1mm 0 2mm 5mm;padding:0}ol.opts li.key{font-weight:800;color:#15803d}ol.opts li.chose{text-decoration:underline}
.orig{margin:2mm 0}.orig b,.box b{display:block;font-size:8.5pt;color:#555;text-transform:uppercase;letter-spacing:.04em}
.orig{break-inside:avoid;page-break-inside:avoid}
.orig img{width:100%;height:auto;max-height:165mm;object-fit:contain;object-position:left top;border:.25mm solid #ccc;display:block;margin-top:1mm}
.two,.rq-head{break-inside:avoid;page-break-inside:avoid}
.two{display:grid;grid-template-columns:1fr 1fr;gap:3mm;margin-top:2mm}
.box{background:#f6f8f9;border-radius:1.5mm;padding:2mm 3mm;white-space:pre-wrap;font-size:9.5pt}
.box.ans{background:#e8f7ee}
.fb{font-size:9.5pt;margin-top:1.5mm}
.link{font-size:8pt;color:#056c76}
.foot{margin-top:3mm;font-size:7.5pt;color:#666}
`;
  async function printRecordReview(rows, { originals = true, answers = true, status = () => {} } = {}) {
    const s = record.student || { name: '', id: '', level: '', group: 'Master Class' };
    const items = [];
    let i = 0;
    for (const r of rows) {
      i++;
      status('Getting question ' + i + ' of ' + rows.length + '…');
      let detail = null, pics = [];
      try { detail = (await recordDetail(r.code, r.n)).question; } catch (e) { detail = null; }
      if (originals) {
        try {
          pics = await originalPictures(r, { cutOnly: true });
          for (const p of pics) if (p.page) p.src = await trimWhite(p.src);
        } catch (e) { pics = []; }
      }
      items.push({ r, q: detail || r, pics });
    }
    status('Laying out…');
    const html = '<div class="head"><img src="' + esc(LOGO) + '" alt=""><div class="t"><b>Review sheet' + (s.name ? ' · ' + esc(s.name) : '') + '</b>Polymath Learning Centre · ' + plural(rows.length, 'question') + '</div>'
      + '<div class="who">' + esc(levelWord(s.level)) + (s.id ? '<br>Login ID ' + esc(s.id) : '') + '<br>' + esc(fmtDate(Date.now())) + '</div></div>'
      + items.map(({ r, q, pics }) => {
        const cls = !r.marked ? '' : r.score >= r.outOf ? 'good' : r.score > 0 ? 'mid' : 'bad';
        const view = q.view || r.view || { blocks: [] };
        const blocks = (view.blocks || []).map(b => b.t === 'text' ? '<p class="qt">' + (b.part ? '<b>' + esc(b.part) + '</b> ' : '') + esc(b.text) + '</p>'
          : b.t === 'image' ? '<div class="fig"><img src="' + esc(b.redrawn || b.url) + '" alt=""></div>'
          : b.t === 'table' ? '<table class="qt">' + b.rows.map(row => '<tr>' + row.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</table>' : '').join('');
        const key = (q.answerKey || r.answerKey || {});
        const chose = q.answer ? q.answer.choice : null;
        const opts = r.kind === 'mcq' ? '<ol class="opts">' + (view.options || []).map((o, k) => '<li class="' + (answers && key.option === k + 1 ? 'key' : '') + (chose === k + 1 ? ' chose' : '') + '">' + esc(o.text) + '</li>').join('') + '</ol>' : '';
        const errText = recordErrorText(r).replace(/^\S+\s/, '');
        return '<div class="rq"><div class="rq-head"><span class="n">S/n ' + r.sn + '</span><span>' + esc(shortDate(r.dateMs)) + '</span><span class="tag">' + esc(r.topic || '—') + '</span>'
          + (errText ? '<span class="tag err">' + esc(errText) + '</span>' : '') + '<a class="link" href="' + esc(r.link) + '">' + esc(r.show) + ' · Q' + r.n + '</a>'
          + '<span class="m ' + cls + '">' + (r.marked ? fmtMark(r.score) + ' / ' + fmtMark(r.outOf) : '– / ' + fmtMark(r.outOf)) + '</span></div>'
          + (r.concept ? '<div class="concept">🎯 ' + esc(r.concept) + '</div>' : '')
          + blocks + opts
          + (originals ? '<div class="orig"><b>What ' + esc((s.name || 'the student').split(' ')[0]) + ' wrote</b>' + (pics.length ? pics.map(p => '<img src="' + esc(p.src) + '" alt="">').join('') : '<div class="box">' + esc(q.answer ? studentAnswerText(q) : (r.read || '(not kept)')) + '</div>') + '</div>' : '')
          + (answers ? '<div class="two"><div class="box"><b>Their answer</b>' + esc(q.answer ? studentAnswerText(q) : (r.read || '—')) + '</div><div class="box ans"><b>Answer</b>' + esc(rightAnswerText(q.answerKey ? q : r)) + '</div></div>'
            + (r.feedback ? '<div class="fb">💬 ' + esc(r.feedback) + '</div>' : '') : '')
          + '</div>';
      }).join('')
      + '<div class="foot">Polymath Learning Centre · polymathlc.com.sg/test</div>';
    await printDocument((s.name || 'Question') + ' · review sheet · ' + dayKey(Date.now()), REVIEW_CSS, html);
  }
  // ═══════════════════════════════════════════════════════════
  // ⚡ Rebuild scanned questions with the app's own Rapid add (v1.6.0, inside /test v1.8.0)
  // ═══════════════════════════════════════════════════════════
  // Zhi Kai, 10 Dec 2026: "Questions use the rapid add technology of the /math and
  // /cer to generate a new question they will appear exactly as it would in CER or
  // math app. Then I can practice them with the students."
  // Zhi Kai, 16 Dec 2026: "For polymathlc.com.sg/test, I do not want you to redirect to
  // the CER Rapid Add function. I want the Rapid Add function to either sync
  // internally with /test or build a similar system in /test … The exact same format
  // as /cer."
  //
  // A scanned question is only the words Chung GPT read off the page. ⚡ Rapid add
  // cuts the question out of the scanned page and hands the picture to the app's
  // own Rapid add (startRapidJob in /cer's app.js, the door every Rapid add route
  // uses), into its vetting list, stamped fromTest { code, n }.
  //  • Science never leaves this page (v1.8.0). The Science app is this same site's
  //    home page (polymathlc.com.sg/ is /cer, synced by sync-website.yml), so it is
  //    loaded in a hidden frame from THIS origin at #rapid-from-test: same sign-in,
  //    same code, the same question. The ⚡ panel at the bottom right shows each
  //    question as the app reads it, and the record shows it as soon as it is made.
  //  • Maths still opens /math (another origin, its own sign-in) at #rapid-from-test.
  // This page then asks the server (rebuildSync) until the app's question is in; from
  // then on the record, the question link, the review sheet, printed worksheets,
  // practice sheets and the mistake bank show it as the app does. The marks and the
  // scan (the original) stay as they were.
  const RAPID_APP_ORIGIN = 'https://polymathlc.github.io';
  const RAPID_APPS = { science: RAPID_APP_ORIGIN + '/cer/#rapid-from-test', math: RAPID_APP_ORIGIN + '/math/#rapid-from-test' };
  const RAPID_APP_NAME = { science: '/cer', math: '/math' };
  // The Science app, on this page's own origin, inside the page.
  const RAPID_FRAME_URL = () => window.__polymathRapidFrameUrl || (location.origin + '/#rapid-from-test');
  const rapidWatch = { codes: new Set(), timer: null, until: 0, seen: new Set() };
  // A target: { code, n, subject, level, pages, box, label }.
  function rapidTargetOfRow(r) {
    return { code: r.code, n: r.n, subject: r.subject === 'math' ? 'math' : 'science', level: r.level || '', pages: (r.original && r.original.pages) || [], box: r.original && r.original.box, label: r.label || '' };
  }
  async function rapidPicture(t) {
    if (!t.pages.length) throw Object.assign(new Error('no-scan'), { code: 'scan-not-found' });
    const src = await scanPageUrl(t.code, t.pages[0]);
    let pic = '';
    if (t.box && t.pages.length === 1) { try { pic = await cutBox(src, t.box, { grow: true, margin: 0.015 }); } catch (e) { pic = ''; } }
    if (!pic) pic = await trimWhite(src);
    return pic;
  }
  // Maths opens the app now, inside the click, so no pop-up blocker stops it.
  // Science goes to the frame on this page.
  function sendToRapidAdd(targets, { onDone = null, plus = rapidPlusOn(), auto = false } = {}) {
    const list = targets.filter(t => t && t.code && t.n && t.pages && t.pages.length);
    if (!list.length) { if (!auto) toast('Only questions read off a scan can go to Rapid add: the others are already the app\'s own questions.', true); return; }
    const groups = {};
    for (const t of list) (groups[t.subject] = groups[t.subject] || []).push(t);
    for (const [subject, items] of Object.entries(groups)) {
      if (subject === 'science') { rapidInPage(items, onDone, { plus: plus === true, auto }).catch(error => toast(errorText(error), true)); continue; }
      // A window can only be opened inside a click, so automatic conversion never opens /math.
      if (auto) continue;
      const opener = window.__polymathRapidOpen || ((url, name) => window.open(url, name));
      const win = opener(RAPID_APPS[subject], 'polymath-rapid-' + subject);
      if (!win) { toast('The browser blocked the ' + RAPID_APP_NAME[subject] + ' window. Allow pop-ups for polymathlc.com.sg and press ⚡ again.', true); continue; }
      handOver(subject, items, win, onDone).catch(error => toast(errorText(error), true));
    }
  }
  async function cutPictures(items, name, { quiet = false } = {}) {
    if (!quiet) toast('⚡ Cutting ' + plural(items.length, 'question') + ' out of the scans for ' + name + ' Rapid add…');
    const payload = [];
    for (const t of items) {
      try { payload.push({ code: t.code, n: t.n, level: t.level, dataUrl: await rapidPicture(t) }); }
      catch (e) { toast('Q' + t.n + ' (' + showCodeOf(t.code) + '): the scanned page could not be opened.', true); }
    }
    return payload;
  }
  // The server keeps what was asked, so the record keeps looking even after a reload.
  async function askRebuild(payload) {
    const byCode = {};
    payload.forEach(p => { (byCode[p.code] = byCode[p.code] || []).push(p.n); });
    for (const [code, ns] of Object.entries(byCode)) await adminCall('rebuildAsk', { code, ns });
    return byCode;
  }
  async function handOver(subject, items, win, onDone) {
    const name = RAPID_APP_NAME[subject];
    const payload = await cutPictures(items, name);
    if (!payload.length) return;
    const byCode = await askRebuild(payload);
    await new Promise((resolve, reject) => {
      let sent = false;
      const stop = setTimeout(() => { window.removeEventListener('message', onMsg); if (!sent) reject(Object.assign(new Error('app-not-ready'), { code: 'rapid-app-not-ready' })); else resolve(); }, sent ? 30000 : 120000);
      function onMsg(e) {
        if (e.origin !== RAPID_APP_ORIGIN || e.source !== win || !e.data) return;
        if (e.data.type === 'polymath-test-rapid-ready' && !sent) {
          sent = true;
          win.postMessage({ type: 'polymath-test-rapid', items: payload }, RAPID_APP_ORIGIN);
        } else if (e.data.type === 'polymath-test-rapid-status') {
          if (e.data.state === 'signing-in') toast('⚡ ' + name + ' is open: sign in there with your admin account if it asks.');
          else if (e.data.state === 'failed') { clearTimeout(stop); window.removeEventListener('message', onMsg); toast(e.data.error || name + ' could not take the questions.', true); resolve(); }
          else if (e.data.state === 'queued') {
            clearTimeout(stop); window.removeEventListener('message', onMsg);
            toast('⚡ ' + plural(e.data.count || payload.length, 'question') + ' in ' + name + ' Rapid add. They show here as soon as they are made (a minute or two).');
            resolve();
          }
        }
      }
      window.addEventListener('message', onMsg);
    });
    Object.keys(byCode).forEach(c => rapidWatch.codes.add(c));
    watchRebuilds(onDone);
  }

  // ── 🧩 Science's Rapid add, inside this page (v1.8.0) ──
  // One hidden frame for as long as the page is open; batches go to it one at a time.
  const rapidFrame = { el: null, ready: null, live: false, queue: Promise.resolve(), items: new Map(), seq: 0, onDone: null };
  function rapidFrameReady() {
    if (rapidFrame.ready && rapidFrame.el && rapidFrame.el.isConnected) return rapidFrame.ready;
    rapidFrame.live = false;
    rapidFrame.ready = new Promise((resolve, reject) => {
      const el = document.createElement('iframe');
      el.id = 'rapid-frame';
      el.title = 'Science Rapid add';
      el.setAttribute('aria-hidden', 'true');
      el.tabIndex = -1;
      el.className = 'rapid-frame';
      el.src = RAPID_FRAME_URL();
      const fail = setTimeout(() => {
        window.removeEventListener('message', onReady);
        el.remove(); rapidFrame.el = null; rapidFrame.ready = null;
        reject(Object.assign(new Error('frame-not-ready'), { code: 'rapid-frame-not-ready' }));
      }, window.__polymathRapidFrameWaitMs || 90000);
      function onReady(e) {
        if (e.source !== el.contentWindow || e.origin !== location.origin || !e.data || e.data.type !== 'polymath-test-rapid-ready') return;
        clearTimeout(fail);
        window.removeEventListener('message', onReady);
        rapidFrame.live = true;
        resolve(el);
      }
      window.addEventListener('message', onReady);
      rapidFrame.el = el;
      document.body.appendChild(el);
    });
    return rapidFrame.ready;
  }
  // Everything the frame says about a question lands here, whichever batch it is in.
  window.addEventListener('message', e => {
    if (!rapidFrame.el || e.source !== rapidFrame.el.contentWindow || e.origin !== location.origin || !e.data || e.data.type !== 'polymath-test-rapid-status') return;
    const d = e.data;
    const key = String(d.code || '') + ':' + Math.floor(Number(d.n));
    const it = rapidFrame.items.get(key);
    if (!it) return;
    if (d.state === 'progress' && it.state === 'reading') { it.said = String(d.said || '').slice(0, 140); paintRapidDock(); }
    else if (d.state === 'done') {
      it.state = 'made';
      // A Plus question that Astra could not read says which backup did: never "Astra" when it was not.
      it.fell = !!(it.plus && d.read && d.read.engine && d.read.engine !== 'openai');
      it.fellTo = it.fell ? (d.read.engine === 'kimi' ? 'Kimi' : 'Gemini') : '';
      it.said = (it.plus ? (it.fell ? 'Made by Rapid add Plus, read by ' + (d.read.engine === 'kimi' ? 'Kimi' : 'Gemini') + ' (' + RAPID_PLUS_LABEL + ' was unavailable)' : 'Made by Rapid add Plus (' + RAPID_PLUS_LABEL + ')') : 'Made by Rapid add')
        + ', in /cer vetting. Bringing it into the test…';
      paintRapidDock();
      // The question is saved: fetch it now rather than at the next 15-second tick.
      rapidSyncNow(it.code);
    } else if (d.state === 'error') { it.state = 'error'; it.said = String(d.error || 'Rapid add could not read this one.').slice(0, 200); paintRapidDock(); }
  });
  async function rapidInPage(items, onDone, { plus = false, auto = false } = {}) {
    const payload = await cutPictures(items, 'Science', { quiet: auto });
    if (!payload.length) return;
    for (const p of payload) rapidFrame.items.set(p.code + ':' + p.n, { code: p.code, n: p.n, state: 'waiting', plus, auto, said: 'Waiting for the Science app…', at: Date.now() });
    if (onDone) rapidFrame.onDone = onDone;
    paintRapidDock();
    const byCode = await askRebuild(payload);
    Object.keys(byCode).forEach(c => rapidWatch.codes.add(c));
    watchRebuilds(onDone);
    // One batch at a time: the app takes the next once it has queued this one.
    rapidFrame.queue = rapidFrame.queue.then(() => sendToFrame(payload, { plus, auto })).catch(error => {
      for (const p of payload) { const it = rapidFrame.items.get(p.code + ':' + p.n); if (it && it.state !== 'made' && it.state !== 'in') { it.state = 'error'; it.said = errorText(error); } }
      paintRapidDock();
      toast(errorText(error), true);
    });
    return rapidFrame.queue;
  }
  async function sendToFrame(payload, { plus = false, auto = false } = {}) {
    const el = await rapidFrameReady();
    const batch = 'b' + (++rapidFrame.seq) + '-' + Date.now().toString(36);
    await new Promise((resolve, reject) => {
      const stop = setTimeout(() => { window.removeEventListener('message', onMsg); reject(Object.assign(new Error('app-not-ready'), { code: 'rapid-frame-not-ready' })); }, window.__polymathRapidFrameWaitMs || 90000);
      function onMsg(e) {
        if (e.source !== el.contentWindow || e.origin !== location.origin || !e.data || e.data.type !== 'polymath-test-rapid-status' || e.data.batch !== batch) return;
        if (e.data.state === 'signing-in') {
          for (const p of payload) { const it = rapidFrame.items.get(p.code + ':' + p.n); if (it && it.state === 'waiting') it.said = 'Opening the Science app with your admin account…'; }
          paintRapidDock();
        } else if (e.data.state === 'failed') {
          clearTimeout(stop); window.removeEventListener('message', onMsg);
          reject(Object.assign(new Error(e.data.error || 'failed'), { code: 'rapid-frame-refused', said: e.data.error }));
        } else if (e.data.state === 'queued') {
          clearTimeout(stop); window.removeEventListener('message', onMsg);
          const took = new Set((e.data.items || []).map(x => x.code + ':' + x.n));
          for (const p of payload) {
            const it = rapidFrame.items.get(p.code + ':' + p.n);
            if (!it || it.state !== 'waiting') continue;
            if (took.has(p.code + ':' + p.n)) { it.state = 'reading'; it.said = plus ? RAPID_PLUS_LABEL + ' is reading the question…' : 'AI is reading the question…'; }
            else { it.state = 'error'; it.said = 'The Science app could not take this picture.'; }
          }
          paintRapidDock();
          toast((plus ? '✨ ' : '⚡ ') + plural(e.data.count || 0, auto ? 'mistake' : 'question') + (auto ? ' going into e-questions' : '') + ' with Science Rapid add' + (plus ? ' Plus' : '') + ', right here. Keep this page open until they are made (a minute or two each).');
          resolve();
        }
      }
      window.addEventListener('message', onMsg);
      // ✨ Only boolean true is Plus (v1.9.0); a Normal batch sends no flag at all, as before.
      el.contentWindow.postMessage(plus ? { type: 'polymath-test-rapid', batch, items: payload, plus: true } : { type: 'polymath-test-rapid', batch, items: payload }, location.origin);
    });
  }
  function rapidSyncNow(code) {
    rapidWatch.codes.add(code);
    rapidWatch.until = Math.max(rapidWatch.until, Date.now() + 20 * 60000);
    rapidTick(rapidFrame.onDone, [code]);
    watchRebuilds(rapidFrame.onDone);
  }
  // The ⚡ panel: one line per question sent to Science's Rapid add in this page.
  function paintRapidDock() {
    let dock = $('rapid-dock');
    const list = [...rapidFrame.items.values()];
    if (!list.length) { if (dock) dock.remove(); return; }
    if (!dock) {
      dock = document.createElement('aside');
      dock.id = 'rapid-dock';
      dock.className = 'rapid-dock no-print';
      dock.setAttribute('aria-live', 'polite');
      document.body.appendChild(dock);
      dock.addEventListener('click', e => {
        if (e.target.closest('[data-rapid-hide]')) { dock.classList.toggle('small'); return; }
        if (e.target.closest('[data-rapid-clear]')) {
          for (const [k, it] of rapidFrame.items) if (it.state === 'in' || it.state === 'error') rapidFrame.items.delete(k);
          paintRapidDock();
        }
      });
    }
    const open = list.filter(it => it.state === 'waiting' || it.state === 'reading' || it.state === 'made').length;
    const icon = { waiting: '⏳', reading: '🔎', made: '✅', in: '✅', error: '⚠' };
    dock.innerHTML = '<div class="rapid-dock-head"><b>' + (list.some(it => it.plus) ? '✨' : '⚡') + ' Science Rapid add</b><span class="small muted">' + (open ? plural(open, 'question') + ' in progress' : 'All done') + '</span>'
      + '<button class="icon-btn" type="button" data-rapid-hide title="Make smaller or bigger" aria-label="Make the Rapid add panel smaller or bigger">▾</button></div>'
      + '<ul>' + list.map(it => '<li class="rd-' + it.state + (it.fell ? ' rd-fell' : '') + '"><span>' + icon[it.state] + '</span><span><b>' + esc(showCodeOf(it.code)) + ' Q' + it.n + '</b> '
        + '<span class="rd-mode' + (it.plus ? ' plus' : '') + '">' + (it.plus ? '✨ Plus' : 'Normal') + (it.auto ? ' · auto' : '') + '</span> ' + esc(it.said || '') + '</span></li>').join('') + '</ul>'
      + rapidModeHtml('dock')
      + (open ? '<p class="small muted">The same Rapid add as /cer, running inside this page. Keep it open until they are made.</p>' : '')
      + (list.some(it => it.state === 'in' || it.state === 'error') ? '<button class="btn small" type="button" data-rapid-clear>Clear finished</button>' : '');
  }
  // Leaving while the app is still making questions would stop them.
  window.addEventListener('beforeunload', e => {
    if ([...rapidFrame.items.values()].some(it => it.state === 'waiting' || it.state === 'reading')) { e.preventDefault(); e.returnValue = ''; }
  });

  // ── ✨ Rapid add Plus and automatic e-questions (v1.9.0) ──
  // Once in the test, a Plus question that a backup read still says so.
  function inTestWords(it) { return 'In the test now, as the app makes it.' + (it.fellTo ? ' Plus was read by ' + it.fellTo + ' (' + RAPID_PLUS_LABEL + ' was unavailable).' : ''); }
  // Zhi Kai, 16 Dec 2026: "Please upgrade the /test Rapid Add e-question conversion to
  // Plus, including automatic conversion of mistakes after marking … Keep normal checking
  // and the existing Normal workflow usable."
  //  • ⚡ Rapid add from /test asks for Rapid add Plus (GPT-6.3 Astra reads the question;
  //    checks and picture clean-ups stay on the usual AI, exactly as /cer's ✨ button).
  //    The ✨ Plus | Normal switch, remembered on this browser, brings Normal back.
  //    The mode is taken when a batch is sent, so switching never changes queued work.
  //  • Automatic: when a Science scan linked to a student is marked (or linked after
  //    marking), its incorrect, partial and blank answers go to Rapid add by themselves,
  //    in the mode the switch shows. Maths never opens /math by itself (a window needs a
  //    click): its ⚡ button stays. The switch "Make e-questions after marking" turns it off.
  //  • Marking, the report and the mistake bank are exactly as they were: this only adds
  //    the app's own copy of each question, as ⚡ always did.
  const RAPID_PLUS_LABEL = 'GPT-6.3 Astra';
  const RAPID_MODE_KEY = 'polymath-test-rapid-mode';   // 'plus' (default) | 'normal'
  const RAPID_AUTO_KEY = 'polymath-test-rapid-auto';   // '1' (default) | '0'
  function rapidPlusOn() { try { return localStorage.getItem(RAPID_MODE_KEY) !== 'normal'; } catch (e) { return true; } }
  function rapidAutoOn() { try { return localStorage.getItem(RAPID_AUTO_KEY) !== '0'; } catch (e) { return true; } }
  function setRapidMode(plus) {
    try { localStorage.setItem(RAPID_MODE_KEY, plus ? 'plus' : 'normal'); } catch (e) { /* private browsing: this page only */ }
    document.querySelectorAll('[data-rapid-mode]').forEach(b => { const on = (b.getAttribute('data-rapid-mode') === 'plus') === !!plus; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    document.querySelectorAll('[data-rapid-mode-note]').forEach(n => { n.textContent = rapidModeNote(); });
    toast(plus ? '✨ Rapid add Plus: ' + RAPID_PLUS_LABEL + ' reads the next questions.' : '⚡ Normal Rapid add: the usual AI reads the next questions.');
  }
  function setRapidAuto(on) { try { localStorage.setItem(RAPID_AUTO_KEY, on ? '1' : '0'); } catch (e) { /* this page only */ } }
  function rapidModeNote() {
    return rapidPlusOn() ? RAPID_PLUS_LABEL + ' reads each question (about US$0.10 to $0.20 each). If it is unavailable, Gemini reads it and the panel says so.'
      : 'The usual AI reads each question (GPT-6.1 Sol, then Gemini, then Kimi), as /cer\'s ⚡ button does.';
  }
  function rapidModeHtml(where) {
    const plus = rapidPlusOn();
    return '<div class="rapid-mode no-print" data-where="' + esc(where) + '"><span class="small"><b>Rapid add</b></span><div class="seg small" role="group" aria-label="Rapid add mode">'
      + '<button type="button" data-rapid-mode="plus" aria-pressed="' + plus + '" class="' + (plus ? 'on' : '') + '">✨ Plus</button>'
      + '<button type="button" data-rapid-mode="normal" aria-pressed="' + !plus + '" class="' + (plus ? '' : 'on') + '">⚡ Normal</button></div>'
      + (where === 'dock' ? '' : '<p class="small muted" data-rapid-mode-note>' + esc(rapidModeNote()) + '</p>') + '</div>';
  }
  // Questions this page has already sent by itself, so a re-open never sends them twice.
  const rapidAutoSent = new Set();
  // The mistakes of a marked test that are still only words off the scan.
  function rapidMistakesOf(data) {
    const t = data && data.test, rep = data && data.report;
    if (!t || !rep || !Array.isArray(rep.questions)) return [];
    const asked = new Set(t.rebuildAsked || []);
    return rep.questions.filter(q => q.src === 'scan' && !q.rebuilt && q.crop && q.result
      && typeof q.result.score === 'number' && q.result.score < q.result.outOf && !asked.has(q.n));
  }
  function autoRapidMistakes(data) {
    const t = data && data.test;
    if (!t || !rapidAutoOn() || !t.studentId || t.status !== 'done' || t.practice) return 0;
    const mistakes = rapidMistakesOf(data);
    if (!mistakes.length) return 0;
    if (t.subject === 'math') {
      toast('➗ ' + plural(mistakes.length, 'Maths mistake') + ' saved to the mistake bank. Press ⚡ Rebuild to make /math e-questions of them.');
      return 0;
    }
    const fresh = mistakes.filter(q => !rapidAutoSent.has(t.code + ':' + q.n)).slice(0, 40);
    if (!fresh.length) return 0;
    fresh.forEach(q => rapidAutoSent.add(t.code + ':' + q.n));
    sendToRapidAdd(fresh.map(q => ({ code: t.code, n: q.n, subject: 'science', level: q.level || t.level || '', pages: q.crop.page ? [q.crop.page] : (q.answer.pages || []), box: q.crop.box, label: q.label })),
      { auto: true, plus: rapidPlusOn() });
    return fresh.length;
  }
  // One listener for every ✨ Plus | ⚡ Normal switch (the report's and the panel's).
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.rapid-mode [data-rapid-mode]');
    if (b) setRapidMode(b.getAttribute('data-rapid-mode') === 'plus');
  });
  window.__polymathRapidTest = { rapidMistakesOf, autoRapidMistakes, rapidPlusOn, rapidAutoOn };

  function showCodeOf(code) { const c = String(code || '').replace(/-/g, ''); return c.length === 6 ? c.slice(0, 3) + '-' + c.slice(3) : c; }
  async function rapidTick(onDone, only) {
    for (const code of only || [...rapidWatch.codes]) {
      try {
        const d = await adminCall('rebuildSync', { code });
        if (d.rebuilt && d.rebuilt.length) {
          toast('⚡ Rebuilt by Rapid add: ' + d.rebuilt.map(n => showCodeOf(code) + ' Q' + n).join(', ') + '.');
          for (const n of d.rebuilt) { const it = rapidFrame.items.get(code + ':' + n); if (it) { it.state = 'in'; it.said = inTestWords(it); } }
          paintRapidDock();
          rapidRefresh(code);
          if (onDone) try { onDone(code, d.rebuilt); } catch (e) { /* the page moved on */ }
        }
        // A question the app made is in already, even if this read saw it before (another tick).
        (d.questions || []).forEach(q => { const it = rapidFrame.items.get(code + ':' + q.n); if (it && q.rebuilt && it.state === 'made') { it.state = 'in'; it.said = inTestWords(it); paintRapidDock(); } });
        if (!d.pending || !d.pending.length) rapidWatch.codes.delete(code);
      } catch (e) { /* try again on the next tick */ }
    }
  }
  function watchRebuilds(onDone) {
    rapidWatch.until = Date.now() + 20 * 60000;
    if (rapidWatch.timer) return;
    const tick = async () => {
      if (!rapidWatch.codes.size || Date.now() > rapidWatch.until) { clearInterval(rapidWatch.timer); rapidWatch.timer = null; return; }
      await rapidTick(onDone);
    };
    rapidWatch.timer = setInterval(tick, window.__polymathRapidPollMs || 15000);
  }
  // Whatever is on the screen shows the new question.
  async function rapidRefresh(code) {
    detailCache.forEach((v, k) => { if (k.startsWith(code + ':')) detailCache.delete(k); });
    if (record.student && $('record-card')) loadRecord(record.student, { keep: true });
    if (state.adminTest && state.adminTest.test && state.adminTest.test.code === code && !$('record-card')) {
      try { openAdminTest(await adminCall('get', { code })); } catch (e) { /* stays as it is */ }
    }
  }
  function rebuiltChip(r) {
    if (r.rebuilt) return '<span class="chip rapid-chip done" title="Rebuilt by ' + esc(RAPID_APP_NAME[r.subject === 'math' ? 'math' : 'science']) + ' Rapid add' + (r.rebuilt.where === 'vetting' ? ' (in vetting)' : '') + '">⚡ ' + esc(r.rebuilt.bank === 'math' ? '/math' : '/cer') + '</span>';
    if (r.asked) return '<span class="chip rapid-chip wait" title="Sent to Rapid add: it shows here as soon as it is made">⚡ on its way</span>';
    if (r.scanned) return '<span class="chip rapid-chip scan" title="Read off a scan as words only. Tick it and press ⚡ Rapid add to rebuild it as the app does">📷 words only</span>';
    return '';
  }
  function syncStudent(card) {
    if (!card || !state.admin) return;
    const list = state.admin.students || (state.admin.students = []);
    const i = list.findIndex(x => x.id === card.id);
    if (i >= 0) list[i] = card; else list.push(card);
  }
  function openStudentForm(s, done) {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = '<form class="modal" id="se-form"><h2>✏️ ' + esc(s.name) + '</h2>'
      + '<label class="field"><span>Name</span><input id="se-name" type="text" maxlength="60" required value="' + esc(s.name) + '"></label>'
      + '<div class="grid2"><label class="field"><span>Level</span><select id="se-level">' + STUDENT_LEVELS.map(l => '<option' + (s.level === l ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>'
      + '<label class="field"><span>Group</span><input id="se-group" type="text" maxlength="40" value="' + esc(s.group) + '"></label></div>'
      + '<div class="field"><div class="row">' + ['math', 'science'].map(x => '<label class="check" style="margin:0 var(--space-md) 0 0"><input type="checkbox" data-se="' + x + '"' + (s.subjects.includes(x) ? ' checked' : '') + '><span>' + (x === 'math' ? '➗ Maths' : '🔬 Science') + '</span></label>').join('') + '</div></div>'
      + '<label class="field"><span>Parent\'s email</span><input id="se-email" type="email" maxlength="120" value="' + esc(s.parentEmail) + '"></label>'
      + '<label class="field"><span>School</span><input id="se-school" type="text" maxlength="80" value="' + esc(s.school) + '"></label>'
      + '<div class="row"><button class="btn ghost" type="button" id="se-cancel">Cancel</button><span class="grow"></span><button class="btn primary" type="submit">Save</button></div></form>';
    document.body.appendChild(bg);
    $('se-cancel').addEventListener('click', () => bg.remove());
    $('se-form').addEventListener('submit', async e => {
      e.preventDefault();
      const subjects = [...bg.querySelectorAll('[data-se]')].filter(x => x.checked).map(x => x.getAttribute('data-se'));
      if (!subjects.length) { toast('Tick at least one subject.', true); return; }
      try {
        const d = await adminCall('studentUpdate', { id: s.id, name: $('se-name').value.trim(), level: $('se-level').value, group: $('se-group').value.trim(),
          subjects, parentEmail: $('se-email').value.trim(), school: $('se-school').value.trim() });
        bg.remove(); done(d);
      } catch (error) { toast(errorText(error), true); }
    });
  }
  // On a test's page: which student it belongs to (or none), and the admin@ email.
  function studentLinkHtml(t) {
    if (!state.admin) return '';
    const s = findStudent(t.studentId);
    return '<div class="student-link no-print"><label class="row" style="gap:8px"><span class="small"><b>👥 Student record</b></span>'
      + '<select id="t-student" aria-label="Student record">' + studentOptions(t.studentId || '') + '</select></label>'
      + (s ? '<button class="btn ghost small" id="t-student-open">Open ' + esc(s.name.split(' ')[0]) + '\'s progress</button>' : '')
      + (t.studentId ? '<span class="small muted">' + (t.adminMailedAtMs ? '✉️ Result sent to admin@ ' + esc(fmtMoment(t.adminMailedAtMs)) : '✉️ The result goes to admin@ when it is marked') + '</span>' : '')
      + '</div>';
  }
  function wireStudentLink(t) {
    const sel = $('t-student');
    if (!sel) return;
    sel.addEventListener('change', async () => {
      sel.disabled = true;
      try {
        const data = await adminCall('studentLink', { code: t.code, id: sel.value });
        studentRows = null;
        openAdminTest(data);
        if (sel.value) autoRapidMistakes(data);
        toast(sel.value ? 'Linked to ' + ((findStudent(sel.value) || {}).name || 'the student') + (t.status === 'done' ? '. The result was sent to admin@.' : '.') : 'No longer linked to a student.');
      } catch (error) { sel.disabled = false; toast(errorText(error), true); }
    });
    const open = $('t-student-open');
    if (open) open.addEventListener('click', () => openStudentAdmin(t.studentId));
  }

  // ═══════════════════════════════════════════════════════════
  // Start
  // ═══════════════════════════════════════════════════════════
  function route() {
    const params = new URLSearchParams(location.search);
    if (location.hash === '#admin') return enterAdmin();
    // A question link from the question record: /test/#q=ABC-DEF.3
    const ql = /^#q=([A-Za-z0-9-]{6,8})\.(\d{1,2})$/.exec(location.hash);
    if (ql) {
      const target = { code: ql[1].replace(/-/g, '').toUpperCase(), n: Number(ql[2]) };
      if (state.admin && auth && auth.currentUser) { history.replaceState(null, '', location.pathname + '#admin'); openRecordQuestion(target.code, target.n); return; }
      state.openQuestion = target;
      return enterAdmin();
    }
    const scan = /^#scan=([A-Za-z0-9-]{6,8})/.exec(location.hash);
    if (scan) { state.scanCode = scan[1].replace(/-/g, '').toUpperCase(); return enterAdmin(); }
    document.body.classList.remove('is-admin');
    if (params.get('r')) return parentReport(params.get('r'));
    if (params.get('c')) return openCode(params.get('c'));
    const me = savedStudent();
    const landing = params.get('practice') === '1' ? 'mistakes' : 'tests';
    if (params.has('s')) {
      const id = String(params.get('s') || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      return me && me.id === id ? studentDashboard(landing) : studentSignIn('', id);
    }
    if (params.has('me')) return me ? studentDashboard(landing) : studentSignIn();
    if (me) return studentDashboard('tests');
    return home();
  }
  window.addEventListener('hashchange', () => { if (location.hash === '#admin' || /^#(scan|q)=/.test(location.hash) || (state.adminTab && !/^#q=/.test(location.hash))) route(); });
  window.PolymathTest = { version: TEST_PAGE_VERSION, _state: state, _reportHtml: reportHtml };
  route();
})();
