// 🤖 Polymath Online — the hourly run that finds the questions in every lesson
// video and saves their timestamps (onlineVideoMarks/{recording id}).
// The rules are in tools/online-video-marks-core.mjs (tested offline).
//
//   VIDEO_DEPS=<dir with node_modules/{firebase-admin,pdfjs-dist,@napi-rs/canvas}>
//   node tools/online-video-marks.mjs [--dry-run] [--max N] [--only <recording id>]
//
//   --dry-run   count what is waiting, read nothing else, save nothing
//   --max N     videos this run reads (default 4)
//   --only ID   read this one recording now (again, if it was read before)
//
// Needs ffmpeg and ffprobe on the PATH, GOOGLE_APPLICATION_CREDENTIALS for the
// Admin SDK, and Chung GPT's OpenAI key (OPENAI_API_KEY, else an admin's key
// saved in Ans Key's AI Engine dialog, as the Question of the Day run does).
// This repository is public: the log shows counts and recording ids only —
// never a worksheet's name, a student, or a word the teacher said.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import * as M from './online-video-marks-core.mjs';

const localRequire = createRequire(import.meta.url);
const { createChungGpt, parseJson } = localRequire('../shop-function/functions/daily-question-ai.js');

const ADMIN_EMAILS = ['chungzhikai@gmail.com', 'admin@polymathlc.com.sg'];
const RUN_BUDGET_MS = 42 * 60 * 1000;      // start no new video after this
const TRANSCRIBE_URL = 'https://api.openai.com/v1/audio/transcriptions';
const TRANSCRIBE_MODELS = ['whisper-1'];
const FRAME_WIDTH = 896;

function log(line) { console.log(line); }
// ask(…, { json: true }) hands back the parsed reply; a string is read here.
function asJson(out) { return typeof out === 'string' ? parseJson(out) : out; }
function run(cmd, args, { capture = false, timeoutMs = 60 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', capture ? 'pipe' : 'ignore', 'pipe'] });
    const out = [], err = [];
    if (capture) p.stdout.on('data', d => out.push(d));
    p.stderr.on('data', d => { if (err.length < 200) err.push(d); });
    const timer = setTimeout(() => { p.kill('SIGKILL'); }, timeoutMs);
    p.on('error', e => { clearTimeout(timer); reject(e); });
    p.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out));
      else reject(Object.assign(new Error(cmd + ' exited ' + code), { code: cmd + '-' + code, detail: Buffer.concat(err).toString().slice(-400) }));
    });
  });
}

/* ═════════ Firebase ═════════ */
async function openFirebase() {
  const deps = process.env.VIDEO_DEPS;
  if (!deps) throw new Error('Set VIDEO_DEPS to a folder whose node_modules has firebase-admin, pdfjs-dist and @napi-rs/canvas.');
  const require = createRequire(join(deps, 'noop.js'));
  const admin = require('firebase-admin');
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.applicationDefault(), projectId: 'mathgen--app', storageBucket: 'mathgen--app.firebasestorage.app' });
  return { admin, require, deps, db: admin.firestore() };
}
async function openPdfKit(require, deps) {
  const canvasMod = require('@napi-rs/canvas');
  Object.assign(globalThis, { DOMMatrix: canvasMod.DOMMatrix, ImageData: canvasMod.ImageData, Path2D: canvasMod.Path2D });
  const pdfjs = await import(pathToFileURL(join(deps, 'node_modules/pdfjs-dist/legacy/build/pdf.mjs')).href);
  const STANDARD_FONTS = join(deps, 'node_modules/pdfjs-dist/standard_fonts/');
  const CMAPS = join(deps, 'node_modules/pdfjs-dist/cmaps/');
  class CanvasFactory {
    create(width, height) { const canvas = canvasMod.createCanvas(width, height); return { canvas, context: canvas.getContext('2d') }; }
    reset(target, width, height) { target.canvas.width = width; target.canvas.height = height; }
    destroy(target) { target.canvas.width = 0; target.canvas.height = 0; target.canvas = null; target.context = null; }
  }
  return {
    async open(bytes) {
      return pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, CanvasFactory, standardFontDataUrl: STANDARD_FONTS, cMapUrl: CMAPS, cMapPacked: true }).promise;
    },
    async pageJpeg(doc, p, px) {
      const page = await doc.getPage(p), original = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(3, px / Math.max(original.width, original.height)) });
      const canvas = canvasMod.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport, background: 'white' }).promise;
      page.cleanup();
      return (await canvas.encode('jpeg', 82)).toString('base64');
    }
  };
}

// The OpenAI key: the functions' secret, else an admin's saved key.
async function openAiKey(admin, db) {
  let apiKey = String(process.env.OPENAI_API_KEY || '').trim(), model = String(process.env.VIDEO_MARKS_MODEL || '').trim();
  let from = apiKey ? 'secret' : '';
  if (!apiKey) {
    for (const email of ADMIN_EMAILS) {
      let uid = '';
      try { uid = (await admin.auth().getUserByEmail(email)).uid; } catch { continue; }
      const s = await db.collection('adminSettings').doc(uid).get();
      const d = s.exists ? s.data() : null;
      if (d && d.openAiKey) { apiKey = String(d.openAiKey).trim(); from = 'admin settings'; if (!model && /^gpt-6/.test(String(d.model || '')) && !/^gpt-6(\.1-sol|-astra)$/.test(String(d.model))) model = String(d.model); break; }
    }
  }
  return { apiKey, model: model || 'gpt-6.3-astra', from };
}

/* ═════════ Every lesson video on an /online worksheet ═════════ */
async function readAnnotations(admin, d) {
  if (!d.annotationsPath) return d.annotations || '[]';
  if (!String(d.annotationsPath).startsWith('pdf-annotator/')) return '[]';
  const [bytes] = await admin.storage().bucket('mathgen--app.firebasestorage.app').file(d.annotationsPath).download();
  return bytes.toString('utf8');
}
async function listLessons(admin, db) {
  const courses = await db.collection('onlineCourses').get();
  const wsIds = new Set();
  courses.forEach(c => { const ids = (c.data() || {}).worksheetIds; if (Array.isArray(ids)) ids.forEach(id => { if (M.WS_RE.test(String(id))) wsIds.add(String(id)); }); });
  const lessons = new Map(), sheets = new Map();
  const ids = [...wsIds];
  for (let i = 0; i < ids.length; i += 20) {
    const group = ids.slice(i, i + 20);
    const snaps = await Promise.all(group.map(id => db.collection('pdfAnnotator').doc(id).get().catch(() => null)));
    for (const snap of snaps) {
      if (!snap || !snap.exists) continue;
      const d = snap.data() || {};
      let annotations;
      try { annotations = await readAnnotations(admin, d); } catch { continue; }
      const found = M.lessonsIn(annotations);
      if (!found.length) continue;
      sheets.set(snap.id, { id: snap.id, name: String(d.name || ''), storagePath: String(d.storagePath || ''), pageCount: Number(d.pageCount) || 0 });
      for (const l of found) {
        const had = lessons.get(l.id);
        if (had) { had.wss.push(snap.id); continue; }
        lessons.set(l.id, Object.assign(l, { ws: snap.id, wss: [snap.id] }));
      }
    }
  }
  return { lessons: [...lessons.values()], sheets, courses: courses.size, worksheets: wsIds.size };
}
async function readMarkDocs(db) {
  const snap = await db.collection(M.COLLECTION).get();
  const out = {};
  snap.forEach(d => { out[d.id] = d.data() || {}; });
  return out;
}

/* ═════════ One video ═════════ */
async function download(admin, bucketName, path, dest) {
  await admin.storage().bucket(bucketName || 'mathgen--app.firebasestorage.app').file(path).download({ destination: dest });
}
async function probeSeconds(file) {
  try {
    const out = (await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { capture: true, timeoutMs: 120000 })).toString().trim();
    const n = Number(out);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch { return 0; }
}
async function hasVideoStream(file) {
  try {
    const out = (await run('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=index', '-of', 'csv=p=0', file], { capture: true, timeoutMs: 120000 })).toString().trim();
    return out.length > 0;
  } catch { return false; }
}
async function hasAudioStream(file) {
  try {
    const out = (await run('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file], { capture: true, timeoutMs: 120000 })).toString().trim();
    return out.length > 0;
  } catch { return false; }
}
// A picture every SAMPLE_EVERY_S seconds, big (for the AI) and tiny (to see changes), in one pass.
async function takePictures(file, dir) {
  const every = M.SAMPLE_EVERY_S;
  await run('ffmpeg', ['-v', 'error', '-y', '-i', file, '-filter_complex',
    `[0:v]fps=1/${every},split=2[a][b];[a]scale=${FRAME_WIDTH}:-2[big];[b]scale=${M.THUMB_W}:${M.THUMB_H},format=gray[small]`,
    '-map', '[big]', '-q:v', '5', join(dir, 'f%05d.jpg'),
    '-map', '[small]', '-f', 'rawvideo', join(dir, 'thumbs.gray')], { timeoutMs: 50 * 60 * 1000 });
  const thumbs = M.splitThumbs(readFileSync(join(dir, 'thumbs.gray')));
  const files = readdirSync(dir).filter(f => /^f\d{5}\.jpg$/.test(f)).sort();
  const n = Math.min(thumbs.length, files.length);
  const kept = M.keepFrames(thumbs.slice(0, n), every);
  // fps=1/N puts frame k at about k·N seconds.
  return kept.map(i => ({ t: i * every, file: join(dir, files[i]) }));
}
async function transcribe(file, dir, durationS, apiKey) {
  const all = [];
  for (const piece of M.audioPieces(durationS)) {
    const out = join(dir, 'a' + Math.floor(piece.from) + '.mp3');
    try {
      await run('ffmpeg', ['-v', 'error', '-y', '-ss', String(piece.from), '-t', String(piece.length), '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '32k', out], { timeoutMs: 20 * 60 * 1000 });
    } catch { continue; }
    if (!statSync(out).size) continue;
    let got = null;
    for (const model of TRANSCRIBE_MODELS) {
      const form = new FormData();
      form.append('file', new Blob([readFileSync(out)], { type: 'audio/mpeg' }), 'lesson.mp3');
      form.append('model', model);
      form.append('response_format', 'verbose_json');
      form.append('timestamp_granularities[]', 'segment');
      // Singapore classroom English, with maths and science words.
      form.append('prompt', 'A Singapore primary school maths or science lesson. Question 1, question 2, part (a), part (b), page 3, worksheet, model drawing, units, ratio, fraction, percentage.');
      try {
        const res = await fetch(TRANSCRIBE_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + apiKey }, body: form, signal: AbortSignal.timeout(10 * 60 * 1000) });
        if (!res.ok) continue;
        got = await res.json();
        break;
      } catch { /* try the next model, or go on without words */ }
    }
    rmSync(out, { force: true });
    if (got) all.push(...M.cleanTranscript(got, piece.from));
  }
  return all;
}
async function questionIndex(ai, pdfKit, admin, sheet) {
  if (!sheet || !/^pdf-annotator\/[A-Za-z0-9_-]{1,80}\.pdf$/.test(sheet.storagePath)) return { index: [], pageCount: 0 };
  const [bytes] = await admin.storage().bucket('mathgen--app.firebasestorage.app').file(sheet.storagePath).download();
  const doc = await pdfKit.open(bytes);
  const count = Math.min(doc.numPages, M.INDEX_PAGES_MAX);
  const lists = [];
  for (let from = 1; from <= count; from += 4) {
    const to = Math.min(count, from + 3);
    const images = [];
    for (let p = from; p <= to; p++) images.push({ mimeType: 'image/jpeg', data: await pdfKit.pageJpeg(doc, p, 1500) });
    try {
      const out = await ai.ask(M.indexPrompt(sheet.name, from, to, doc.numPages), { images, json: true, effort: 'low', maxTokens: 6000, timeoutMs: 180000, detail: 'high' });
      lists.push(M.cleanIndex(asJson(out), from, to));
    } catch (err) { log('  question index pages ' + from + '-' + to + ': ' + M.errorCode(err)); }
  }
  return { index: M.mergeIndex(lists), pageCount: doc.numPages };
}
async function readManifest(admin, lesson) {
  if (!lesson.manifestPath) return null;
  try {
    const [bytes] = await admin.storage().bucket(lesson.bucket || 'mathgen--app.firebasestorage.app').file(lesson.manifestPath).download();
    if (bytes.length > 40 * 1024 * 1024) return null;
    return JSON.parse(bytes.toString('utf8'));
  } catch { return null; }
}

// 📝 The lesson summary (null when nothing was said, or the AI could not).
async function summarise(ai, { name, index, words, marks, durationS }) {
  if (!words || !words.length) return null;
  try {
    const out = await ai.ask(M.summaryPrompt({ name, index, words, marks, durationS }), { json: true, effort: 'medium', maxTokens: 8000, timeoutMs: 300000 });
    return M.cleanSummary(asJson(out), durationS, index);
  } catch (err) {
    log('  summary: ' + M.errorCode(err));
    return null;
  }
}

async function readOne({ admin, db, ai, ai_model, apiKey, pdfKit, lesson, sheet, indexCache }) {
  const ref = db.collection(M.COLLECTION).doc(lesson.id);
  const FV = admin.firestore.FieldValue;
  await ref.set({ status: 'working', startedAt: FV.serverTimestamp(), wss: FV.arrayUnion(...lesson.wss), kind: lesson.kind }, { merge: true });
  const dir = mkdtempSync(join(tmpdir(), 'vmarks-'));
  try {
    const file = join(dir, 'video');
    await download(admin, lesson.bucket, lesson.path, file);
    let durationS = await probeSeconds(file);
    if (!durationS && lesson.durationMs) durationS = lesson.durationMs / 1000;

    // The worksheet's questions (once per worksheet per run).
    let idx = indexCache.get(lesson.ws);
    if (!idx) {
      idx = await questionIndex(ai, pdfKit, admin, sheet).catch(err => { log('  worksheet unreadable: ' + M.errorCode(err)); return { index: [], pageCount: 0 }; });
      indexCache.set(lesson.ws, idx);
    }
    const manifest = await readManifest(admin, lesson);
    const hints = manifest ? M.manifestHints(manifest) : { pages: [], steps: [] };

    // 📝 v2: a video whose question marks were found by v1 only needs its summary.
    if (lesson.mode === 'summary' && Array.isArray(lesson.oldMarks)) {
      const words = await hasAudioStream(file) ? await transcribe(file, dir, durationS, apiKey) : [];
      const summary = await summarise(ai, { name: sheet && sheet.name, index: idx.index, words, marks: lesson.oldMarks, durationS });
      await ref.set({ status: 'done', v: M.VERSION, summary: summary || null, words: words.length, redo: false, error: '', summaryAt: FV.serverTimestamp(), triedAt: FV.serverTimestamp() }, { merge: true });
      return { status: 'done', questions: lesson.oldMarks.length, pages: 0, frames: 0, words: words.length, summary: summary ? summary.points.length : 0 };
    }

    let frames = [];
    if (M.picturesHelp(lesson.kind) && await hasVideoStream(file)) {
      frames = await takePictures(file, dir);
      if (!durationS && frames.length) durationS = frames[frames.length - 1].t + M.SAMPLE_EVERY_S;
    }
    const words = await hasAudioStream(file) ? await transcribe(file, dir, durationS, apiKey) : [];
    if (!frames.length && !words.length && !hints.pages.length && !hints.steps.length) {
      await ref.set({ status: 'skipped', v: M.VERSION, redo: false, error: 'nothing-to-read', triedAt: FV.serverTimestamp() }, { merge: true });
      return { status: 'skipped' };
    }

    const wins = M.windowsOf(durationS, frames, words);
    const chunks = [];
    let prev = null, failed = 0;
    for (const win of wins) {
      const images = win.frames.map(f => ({ mimeType: 'image/jpeg', data: readFileSync(f.file).toString('base64') }));
      const prompt = M.chunkPrompt({ name: sheet && sheet.name, index: idx.index, kind: lesson.kind, win, prev, hints, durationS });
      try {
        const out = await ai.ask(prompt, { images, json: true, effort: 'medium', maxTokens: 6000, timeoutMs: 240000, detail: 'high' });
        const chunk = M.cleanChunk(asJson(out), win, idx.index, idx.pageCount);
        chunks.push(chunk);
        prev = M.lastPlace(chunk, prev);
      } catch (err) {
        failed++;
        log('  part ' + M.clock(win.from) + ': ' + M.errorCode(err));
      }
    }
    if (failed && failed === wins.length) throw Object.assign(new Error('every part failed'), { code: 'ai-failed' });
    const merged = M.mergeMarks(chunks, idx.index, durationS * 1000);
    // 📝 v2: the lesson summary, from what the teacher said.
    const summary = await summarise(ai, { name: sheet && sheet.name, index: idx.index, words, marks: merged.marks, durationS });
    const doc = M.doneDoc({ lesson, wss: lesson.wss, marks: merged.marks, pages: merged.pages, model: ai_model,
      durationMs: durationS * 1000, frames: frames.length, words: words.length, indexSize: idx.index.length, summary });
    await ref.set(Object.assign(doc, { wss: FV.arrayUnion(...doc.wss), doneAt: FV.serverTimestamp(), triedAt: FV.serverTimestamp(), partsFailed: failed }), { merge: true });
    return { status: 'done', questions: merged.marks.length, pages: merged.pages.length, frames: frames.length, words: words.length, summary: summary ? summary.points.length : 0 };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/* ═════════ The run ═════════ */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const known = ['--dry-run', '--max', '--only'];
  for (const a of args) if (a.startsWith('--') && !known.includes(a)) throw new Error('Unknown option ' + a);
  const value = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback; };
  const dry = args.includes('--dry-run');
  const only = String(value('--only', '') || '').trim();
  if (only && !M.REC_RE.test(only)) throw new Error('--only takes a recording id.');
  const max = Math.max(1, Math.min(20, Math.floor(Number(value('--max', M.LESSONS_PER_RUN)) || M.LESSONS_PER_RUN)));
  const started = Date.now();

  const { admin, require, deps, db } = await openFirebase();
  const { lessons, sheets, courses, worksheets } = await listLessons(admin, db);
  const docs = await readMarkDocs(db);
  const done = lessons.filter(l => docs[l.id] && docs[l.id].status === 'done').length;
  const todo = M.pickTodo(lessons, docs, Date.now(), { max, only });
  for (const l of todo) if (l.mode === 'summary') l.oldMarks = (docs[l.id] && docs[l.id].marks) || [];
  log(`${courses} classes, ${worksheets} worksheets, ${lessons.length} lesson videos: ${done} have AI timestamps, ${M.backlog(lessons, docs, Date.now())} waiting. This run reads ${todo.length}.`);
  if (only && !todo.length) log('::warning::Recording ' + only + ' is not on any /online worksheet.');
  if (dry || !todo.length) process.exit(0);

  const key = await openAiKey(admin, db);
  if (!key.apiKey) { log('::error::Chung GPT has no key: neither the OPENAI_API_KEY secret nor an admin\'s saved OpenAI key could be read.'); process.exit(1); }
  log('Chung GPT: ' + key.model + ' (key from ' + key.from + ').');
  const ai = createChungGpt({ apiKey: key.apiKey, model: key.model });
  const pdfKit = await openPdfKit(require, deps);
  const indexCache = new Map();
  let ok = 0, bad = 0;
  for (const lesson of todo) {
    if (Date.now() - started > RUN_BUDGET_MS) { log('Out of time for this run; the rest wait for the next one.'); break; }
    const t0 = Date.now();
    log(`Video ${lesson.id} (${lesson.kind}, ${M.clock(lesson.durationMs / 1000)}):`);
    try {
      const r = await readOne({ admin, db, ai, ai_model: key.model, apiKey: key.apiKey, pdfKit, lesson, sheet: sheets.get(lesson.ws), indexCache });
      ok++;
      log(`  ${r.status}${r.status === 'done' ? `: ${r.questions} question marks, ${r.pages} page marks from ${r.frames} pictures and ${r.words} lines of speech; summary of ${r.summary} points` : ''} (${Math.round((Date.now() - t0) / 1000)} s).`);
    } catch (err) {
      bad++;
      const code = M.errorCode(err);
      log(`  failed: ${code} (${Math.round((Date.now() - t0) / 1000)} s).`);
      const FV = admin.firestore.FieldValue;
      await db.collection(M.COLLECTION).doc(lesson.id).set({ status: 'failed', error: code, redo: false, attempts: FV.increment(1), triedAt: FV.serverTimestamp() }, { merge: true }).catch(() => {});
    }
  }
  const u = ai.usage;
  log(`Done: ${ok} read, ${bad} failed. Chung GPT: ${u.calls} calls, ${u.failures} failed, ${Math.round(u.ms / 1000)} s.`);
  process.exit(0);
}
export { takePictures, probeSeconds, hasVideoStream, hasAudioStream, transcribe, questionIndex, openPdfKit, readOne };
