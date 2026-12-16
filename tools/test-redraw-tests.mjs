// 🩺 A MISTAKE SENT FROM /test IS ALWAYS REDRAWN (v1.500.0, /test v1.9.0).
// Run: node --test tools/test-redraw-tests.mjs
//
// Zhi Kai's rule for /test: "Identified mistakes should always be regenerated",
// the diagram cut out and redrawn without colour by Gemini's best image model
// (Nano Banana 3), ChatGPT Images as the alternative, slotted into the question
// with no button. These tests run the REAL functions out of app.js with only
// the pixel and network work stubbed:
//   · every figure of a /test question is redrawn: no cap of three, and no
//     "clean source keeps its pixels" shortcut;
//   · the redraw is told to leave out the question's own sentence that the cut
//     caught at an edge (Q18's "A shown." over the truck), and is handed the
//     wording to recognise it by;
//   · Nano Banana 3 leads; a refusal falls through to the usual Gemini list,
//     and the engine order puts ChatGPT Images behind;
//   · an unfaithful redraw gets one more try on ChatGPT Images before the
//     crop is kept;
//   · everything else in /cer is exactly as it was: the plain prompt, the cap
//     of three, no engine steering.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const RAW = 'data:image/png;base64,T1JJR0lOQUw=';
const CROP = 'data:image/png;base64,Q1JPUA==';
const GEMINI = 'data:image/png;base64,R0VNSU5J';
const OPENAI = 'data:image/png;base64,T1BFTkFJ';

function functionText(name) {
  const pattern = new RegExp('(?:async )?function ' + name + '\\(');
  const start = src.search(pattern);
  const end = src.indexOf('\n}', start);
  assert.ok(start >= 0 && end >= start, 'missing real function ' + name);
  return src.slice(start, end + 2);
}
function constText(name) {
  const start = src.indexOf('const ' + name + ' =');
  assert.ok(start >= 0, 'missing const ' + name);
  const end = src.indexOf(';\n', start);
  return src.slice(start, end + 2);
}

// The real _fillBlocksFromAiBoxes, the real test prompt and job options.
function world({ crops = 1, faithful = () => true, enhance } = {}) {
  const H = { calls: [], faithfulCalls: 0, uploads: [] };
  const api = new Function('H', 'faithful', 'enhance', `
    let seq = 0;
    const _imgEnhanceState = {};
    const _BW_ENHANCE_PROMPT = 'PLAIN BW PROMPT.';
    function imageAiReady() { return true; }
    async function _cropBoxFromScreenshotEx() { return { dataUrl: '${CROP}' }; }
    function decisionsGateOn() { return false; } function _canAuthor() { return true; }
    async function _aiRefineCrop(value) { return value; }
    async function generateCleanEnhancedImage(prompt, media, imageOpts) {
      H.calls.push({ prompt, imageOpts: imageOpts || null });
      return enhance ? enhance(prompt, media, imageOpts) : (imageOpts && imageOpts.prefer === 'openai' ? '${OPENAI}' : '${GEMINI}');
    }
    async function _rapidRedrawFaithful(crop, redraw) { H.faithfulCalls++; return faithful(redraw); }
    async function uploadImageDataUrl(value) { H.uploads.push(value); return 'https://images.test/' + (++seq); }
    ${functionText('_rapidFigureMap')}
    ${functionText('_rememberCropSource')}
    ${constText('TEST_REDRAW_WORDING_CHARS')}
    ${functionText('_bwRedrawPromptForTest')}
    ${constText('TEST_REDRAW_IMAGE')}
    ${constText('TEST_REDRAW_JOB')}
    ${functionText('_fillBlocksFromAiBoxes')}
    return { _fillBlocksFromAiBoxes, _bwRedrawPromptForTest, TEST_REDRAW_JOB, TEST_REDRAW_IMAGE, state: _imgEnhanceState };
  `)(H, faithful, enhance);
  const blocks = Array.from({ length: crops }, (_, i) => ({ id: 'img-' + i, type: 'image', url: '' }));
  const boxes = Array.from({ length: crops }, () => [100, 100, 600, 900]);
  return { H, api, blocks, boxes };
}
const page = { mimeType: 'image/png', data: RAW.split(',')[1] };
const WORDING = 'Truck A travels along the road as shown. Which force acts on it?';

test('a /test question has EVERY figure redrawn: no cap of three', async () => {
  const w = world({ crops: 5 });
  const opts = Object.assign({ checkRedraw: true, keepOriginals: false, wording: WORDING }, w.api.TEST_REDRAW_JOB);
  const filled = await w.api._fillBlocksFromAiBoxes(w.blocks, w.boxes, page.mimeType, page.data, null, opts);
  assert.equal(filled, 5);
  assert.equal(w.H.calls.length, 5, 'only ' + w.H.calls.length + ' of 5 figures were redrawn');
  assert.ok(w.blocks.every(b => /^https:\/\//.test(b.url)), 'a figure was not slotted into its question');
});

test('…while every other Rapid add keeps its cap of three and its plain prompt', async () => {
  const w = world({ crops: 5 });
  await w.api._fillBlocksFromAiBoxes(w.blocks, w.boxes, page.mimeType, page.data, null, { checkRedraw: true, wording: WORDING });
  assert.equal(w.H.calls.length, 3);
  assert.ok(w.H.calls.every(c => c.prompt === 'PLAIN BW PROMPT.' && c.imageOpts === null), 'an ordinary redraw was steered or re-worded');
});

test('the /test redraw leaves the stray sentence out, keeps the labels, stays black and white', async () => {
  const w = world();
  await w.api._fillBlocksFromAiBoxes(w.blocks, w.boxes, page.mimeType, page.data, null, Object.assign({ wording: WORDING, checkRedraw: true }, w.api.TEST_REDRAW_JOB));
  const p = w.H.calls[0].prompt;
  assert.ok(p.startsWith('PLAIN BW PROMPT. ONE EXCEPTION'), 'the B&W prompt is not the base of the /test prompt');
  assert.match(p, /A shown\./, 'the prompt does not name the kind of fragment to leave out');
  assert.match(p, /Keep every label, letter, number, unit, key and caption that belongs to the diagram/);
  assert.match(p, /no colour/i);
  assert.ok(p.includes(WORDING), 'the question wording is not handed to the redraw');
  // Long wording is cut, and a double quote can not close the quoted wording early.
  const long = w.api._bwRedrawPromptForTest('x"y '.repeat(400));
  assert.ok(long.length < 'PLAIN BW PROMPT.'.length + 1400, 'the wording is not capped');
  assert.ok(!/x"y/.test(long), 'a double quote in the wording was passed on raw');
  assert.equal(w.api._bwRedrawPromptForTest(''), w.api._bwRedrawPromptForTest('   '));
  assert.ok(!/typed beside the picture/.test(w.api._bwRedrawPromptForTest('')), 'an empty wording still prints the wording sentence');
});

test('Gemini Nano Banana 3 leads the /test redraw', async () => {
  const w = world();
  await w.api._fillBlocksFromAiBoxes(w.blocks, w.boxes, page.mimeType, page.data, null, Object.assign({ wording: WORDING, checkRedraw: true }, w.api.TEST_REDRAW_JOB));
  assert.deepEqual(w.H.calls[0].imageOpts, { prefer: 'gemini', bestGemini: true });
  assert.equal(w.H.uploads.includes(GEMINI), true);
});

test('an unfaithful first redraw gets ONE more try on ChatGPT Images, and is used when that one is faithful', async () => {
  const w = world({ faithful: redraw => redraw === OPENAI });
  await w.api._fillBlocksFromAiBoxes(w.blocks, w.boxes, page.mimeType, page.data, null, Object.assign({ wording: WORDING, checkRedraw: true }, w.api.TEST_REDRAW_JOB));
  assert.equal(w.H.calls.length, 2);
  assert.deepEqual(w.H.calls[1].imageOpts, { prefer: 'openai' });
  assert.equal(w.H.calls[1].prompt, w.H.calls[0].prompt, 'the retry was asked something different');
  assert.ok(w.H.uploads.includes(OPENAI) && !w.H.uploads.includes(CROP));
  assert.equal(w.blocks[0].figureRetried, true);
  assert.equal(w.blocks[0].figureKept, undefined);
});

test('…and when both are unfaithful the sharp crop is kept and says why', async () => {
  const w = world({ faithful: () => false });
  await w.api._fillBlocksFromAiBoxes(w.blocks, w.boxes, page.mimeType, page.data, null, Object.assign({ wording: WORDING, checkRedraw: true }, w.api.TEST_REDRAW_JOB));
  assert.equal(w.H.calls.length, 2);
  assert.ok(w.H.uploads.includes(CROP));
  assert.equal(w.blocks[0].figureKept, 'redraw-unfaithful');
});

test('an ordinary Rapid add gets no retry: an unfaithful redraw keeps the crop at once', async () => {
  const w = world({ faithful: () => false });
  await w.api._fillBlocksFromAiBoxes(w.blocks, w.boxes, page.mimeType, page.data, null, { wording: WORDING, checkRedraw: true });
  assert.equal(w.H.calls.length, 1);
  assert.equal(w.blocks[0].figureKept, 'redraw-unfaithful');
});

test('a redraw that fails on every engine still slots the sharp crop in', async () => {
  const w = world({ enhance: async () => { throw new Error('quota'); } });
  const filled = await w.api._fillBlocksFromAiBoxes(w.blocks, w.boxes, page.mimeType, page.data, null, Object.assign({ wording: WORDING, checkRedraw: true }, w.api.TEST_REDRAW_JOB));
  assert.equal(filled, 1);
  assert.ok(w.H.uploads.includes(CROP));
});

test('the Rapid job: a /test job is never a "clean source", and hands the redraw options on', () => {
  const job = functionText('processRapidJob');
  assert.match(job, /const keepCleanP = \(isImg && !o\.fromTest && typeof _rapidKeepOriginals === 'function'\)/);
  assert.match(job, /const testRedraw = o\.fromTest \? TEST_REDRAW_JOB : \{\};/);
  assert.match(job, /wording: _cropWordingOf\(\(payload && payload\.blocks\) \|\| q\.blocks\) \}, testRedraw\)\);/);
  assert.match(job, /generateCleanEnhancedImage\(_BW_ENHANCE_PROMPT, \[\{ mimeType: file\.type, data: b64 \}\], o\.fromTest \? TEST_REDRAW_IMAGE : undefined\)/);
});

// The raw Gemini route, with the models stubbed.
function geminiRoute({ bestFails = false, best = true } = {}) {
  const tried = [];
  const mk = id => ({ model: 'models/' + id, async generateContent() { tried.push(id); if (bestFails && id === 'gemini-nano-banana-3') throw new Error('not enabled'); return { id }; } });
  const fn = new Function('mk', 'best', `
    let _imgRouteModel = '';
    ${constText('AI_IMAGE_MODELS')}
    ${constText('AI_IMAGE_BEST_MODEL')}
    const geminiImageModels = AI_IMAGE_MODELS.map(mk);
    const geminiImageBest = best ? mk(AI_IMAGE_BEST_MODEL) : null;
    function imageAiReady() { return true; }
    function _parseImageDataUrl() { return { mime: 'image/png' }; }
    function extractInlineImage(result) { return { mimeType: 'image/png', data: btoa(result.id) }; }
    ${functionText('generateImageDataUrlGemini')}
    return async (opts) => { const out = await generateImageDataUrlGemini('p', ['${RAW}'], opts); return { out, model: _imgRouteModel }; };
  `)(mk, best);
  return { run: fn, tried };
}

test('the Gemini route tries Nano Banana 3 first ONLY when asked', async () => {
  const a = geminiRoute();
  const r1 = await a.run({ bestGemini: true });
  assert.deepEqual(a.tried, ['gemini-nano-banana-3']);
  assert.equal(r1.model, 'gemini-nano-banana-3', 'the badge does not name Nano Banana 3');
  const b = geminiRoute();
  const r2 = await b.run({});
  assert.deepEqual(b.tried, ['gemini-nano-banana-2.1'], 'an ordinary picture now tries Nano Banana 3');
  assert.equal(r2.model, 'gemini-nano-banana-2.1');
});

test('a Nano Banana 3 refusal falls through to the usual Gemini models', async () => {
  const a = geminiRoute({ bestFails: true });
  const r = await a.run({ bestGemini: true });
  assert.deepEqual(a.tried, ['gemini-nano-banana-3', 'gemini-nano-banana-2.1']);
  assert.equal(r.model, 'gemini-nano-banana-2.1');
  const none = geminiRoute({ best: false });
  await none.run({ bestGemini: true });
  assert.deepEqual(none.tried, ['gemini-nano-banana-2.1'], 'a project without Nano Banana 3 is not handled');
});

test('the engine order: Gemini leads when asked, ChatGPT Images stays behind it', () => {
  const order = new Function(`
    const AI_IMAGE_ENGINES = ['openai', 'gemini'];
    function aiImageEngineSetting() { return 'openai'; }
    function getOpenAiKey() { return ''; }
    const geminiImageModels = [1];
    function aiEngineIsDown() { return false; }
    ${functionText('_imgRoutesFor')}
    ${functionText('imageEngineOrder')}
    return imageEngineOrder;
  `)();
  assert.deepEqual(order({ prefer: 'gemini', bestGemini: true }), ['imgGemini', 'imgServer']);
  assert.deepEqual(order({}), ['imgServer', 'imgGemini'], 'an ordinary picture lost ChatGPT Images first');
  assert.deepEqual(order({ prefer: 'nonsense' }), ['imgServer', 'imgGemini']);
});
