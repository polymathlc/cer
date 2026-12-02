// ⏸️ Voucher pause (v1.467.0): every voucher is off from December 2026 and comes
// back by itself in February 2027. These checks cut the real helpers out of
// app.js and run them against fixed dates, then check the wiring is in place so
// a later edit cannot quietly start promising (or paying) vouchers again.
// Run: node --test tools/voucher-pause-tests.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'app.js'), 'utf8');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const fps = readFileSync(join(root, 'fps.html'), 'utf8');
const reminders = readFileSync(join(root, 'reminders-function', 'index.js'), 'utf8');

// Pull one top-level `function name(...) {...}` out of app.js by brace matching.
function cutFunction(src, name) {
  const start = src.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'app.js should define ' + name);
  let i = src.indexOf('{', start), depth = 0;
  for (; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error('unbalanced ' + name);
}

const NAMES = ['rpgMonthKey', 'voucherPauseFrom', 'voucherResumeMonth', 'voucherResumeLabel',
  'vouchersPausedFor', 'vouchersPausedNow', 'voucherPauseText', 'voucherPauseNoteHtml', 'voucherCopy', 'rpgPrizeOffFor'];

function sandboxAt(isoDate) {
  const RealDate = Date;
  const fixed = new RealDate(isoDate);
  class FixedDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(fixed.getTime()); }
    static now() { return fixed.getTime(); }
  }
  const ctx = { Date: FixedDate, String, RPG_NO_PRIZE_MONTHS: { td: ['2026-08'], spire: ['2026-08'] } };
  vm.createContext(ctx);
  vm.runInContext(NAMES.map(n => cutFunction(app, n)).join('\n') +
    '\nthis.api = {' + NAMES.join(',') + '};', ctx);
  return ctx.api;
}

test('the pause covers exactly December 2026 and January 2027', () => {
  const api = sandboxAt('2026-12-02T12:00:00');
  assert.equal(api.vouchersPausedFor('2026-11'), false, 'November 2026 prizes are still owed');
  assert.equal(api.vouchersPausedFor('2026-12'), true);
  assert.equal(api.vouchersPausedFor('2027-01'), true);
  assert.equal(api.vouchersPausedFor('2027-02'), false, 'vouchers resume in February 2027');
  assert.equal(api.vouchersPausedFor('2027-06'), false);
  assert.equal(api.vouchersPausedFor('2025-12'), false);
});

test('paused right now, and switches back on by itself on 1 February 2027', () => {
  assert.equal(sandboxAt('2026-11-30T23:00:00').vouchersPausedNow(), false);
  assert.equal(sandboxAt('2026-12-01T00:05:00').vouchersPausedNow(), true);
  assert.equal(sandboxAt('2027-01-31T23:59:00').vouchersPausedNow(), true);
  assert.equal(sandboxAt('2027-02-01T00:01:00').vouchersPausedNow(), false);
});

test('every board is prize-free in a paused month, and only then', () => {
  const api = sandboxAt('2026-12-15T10:00:00');
  for (const tab of [undefined, 'td', 'raid', 'spire', 'legend', 'siege', 'fps', 'tcg', 'duel'])
    assert.equal(api.rpgPrizeOffFor(tab, '2026-12'), true, 'paused: ' + tab);
  assert.equal(api.rpgPrizeOffFor('raid', '2026-11'), false);
  assert.equal(api.rpgPrizeOffFor('raid', '2027-02'), false);
  // The older per-board rule still works.
  assert.equal(api.rpgPrizeOffFor('td', '2026-08'), true);
  assert.equal(api.rpgPrizeOffFor('raid', '2026-08'), false);
});

test('the copy says vouchers resume in February 2027', () => {
  const paused = sandboxAt('2026-12-15T10:00:00');
  assert.match(paused.voucherPauseText(), /resume in February 2027/);
  assert.match(paused.voucherPauseNoteHtml(), /February 2027/);
  assert.match(paused.voucherCopy('win a $10 voucher'), /paused.*February 2027/);
  assert.equal(paused.voucherCopy('win a $10 voucher', 'X'), 'X');
  const live = sandboxAt('2027-02-03T10:00:00');
  assert.equal(live.voucherCopy('win a $10 voucher'), 'win a $10 voucher');
});

test('the leaderboard, claims, streak, quests and admin table all go through the pause', () => {
  assert.match(cutFunction(app, 'rpgPrizeBadge'), /vouchersPausedNow\(\)/);
  assert.match(cutFunction(app, 'rpgRowClass'), /vouchersPausedNow\(\)/);
  assert.match(cutFunction(app, 'rpgBoardNote'), /vouchersPausedNow\(\)/);
  assert.match(cutFunction(app, 'rpgCheckPrizeClaim'), /rpgPrizeOffFor\(c\.tab, prev\)/);
  assert.match(cutFunction(app, 'rpgNoteStreakActivity'), /!vouchersPausedNow\(\)/);
  assert.match(cutFunction(app, 'rpgQuestsHtml'), /vouchersPausedNow\(\)/);
  assert.match(cutFunction(app, '_computePrizeWinners'), /vouchersPausedFor\(key\)\) return out/);
  assert.match(cutFunction(app, 'commCreateQuest'), /vouchersPausedNow\(\)/);
  assert.match(cutFunction(app, 'commOfferQuestPrize'), /quest\.prize !== '\$10 voucher'/);
  assert.match(cutFunction(app, '_reminderEmailTemplate'), /vouchersPausedNow\(\)/);
  assert.match(cutFunction(app, 'rpgRenderLeaderboard'), /rpgApplyVoucherPauseBanner\(\)/);
});

test('the pages carry the pause line', () => {
  assert.match(html, /id="voucherPauseLine"/);
  assert.match(html, /id="rpgBoardSubtitle"/);
  assert.match(fps, /'2026-12' && k < '2027-02'/);
  assert.match(fps, /resume in February 2027/);
  assert.match(reminders, /"2026-12" && k < "2027-02"/);
});

// ⏸️ Held prizes (v1.468.0): prizes already earned before the pause are kept
// and can only be claimed from 1 February 2027.
test('the held month is November 2026 and claims open on 1 February 2027', () => {
  const ctx = { String };
  vm.createContext(ctx);
  vm.runInContext(['voucherPauseFrom', 'voucherResumeLabel', 'voucherHeldMonth', 'voucherClaimsOpenLabel', 'voucherHeldText']
    .map(n => cutFunction(app, n)).join('\n') + '\nthis.api = { voucherHeldMonth, voucherClaimsOpenLabel, voucherHeldText };', ctx);
  assert.equal(ctx.api.voucherHeldMonth(), '2026-11');
  assert.equal(ctx.api.voucherClaimsOpenLabel(), '1 February 2027');
  assert.match(ctx.api.voucherHeldText(), /claimed from 1 February 2027/);
});

// Runs the real claim door with fake DOM/state at a fixed date.
function claimWorldAt(isoDate) {
  const RealDate = Date;
  const fixed = new RealDate(isoDate);
  class FixedDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(fixed.getTime()); }
    static now() { return fixed.getTime(); }
  }
  const els = {};
  const mk = id => (els[id] = els[id] || { id, value: 'x', innerHTML: '', classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, contains(c) { return this.s.has(c); } } });
  const writes = [], toasts = [];
  const ctx = {
    Date: FixedDate, String, Object, console,
    document: { getElementById: mk },
    rpgState: { prizeAck: {} }, currentUser: { uid: 'u1', name: 'Ann', email: 'a@x' },
    rpgSave() {}, showToast(t) { toasts.push(t); }, rpgApplyVoucherPauseBanner() {},
    setDoc: async (ref, data) => { writes.push(data); }, doc: (...p) => p.join('/'), db: 'db',
    _prizeCategoryOf: () => 'questions', rpgCheckPrizeClaim() {}, rpgCheckStreakVoucher() {}, setTimeout() {},
  };
  vm.createContext(ctx);
  const names = ['rpgMonthKey', 'voucherPauseFrom', 'voucherResumeMonth', 'voucherResumeLabel', 'vouchersPausedFor',
    'vouchersPausedNow', 'voucherClaimsOpenLabel', '_openPrizeClaim', 'rpgHoldPrize', 'rpgHeldPrizeCount',
    '_closePrizeClaim', '_prizeClaimRefusedWhilePaused', 'submitPrizeClaim', 'claimPhysical'];
  vm.runInContext('let _prizeClaimCtx = null, _prizePromptShown = false; const _prizeHeldTold = {};\n'
    + names.map(n => (/^(submitPrizeClaim|claimPhysical)$/.test(n) ? 'async ' : '') + cutFunction(app, n)).join('\n')
    + '\nthis.api = { ' + names.join(',') + ', setCtx(c) { _prizeClaimCtx = c; } };', ctx);
  return { api: ctx.api, ctx, els, writes, toasts };
}

test('while paused an earned prize is held, never offered, and no claim can be written', async () => {
  const w = claimWorldAt('2026-12-10T10:00:00');
  const claim = { ackKey: '2026-11', monthKey: '2026-11', rank: 2, value: 40, category: 'questions' };
  assert.equal(w.api._openPrizeClaim(claim, 'You finished 2nd'), false);
  assert.equal(w.els.prizeClaimOverlay, undefined, 'the claim form never opened');
  assert.ok(w.ctx.rpgState.prizeHeld['2026-11'], 'the prize is kept on the student save');
  assert.equal(w.ctx.rpgState.prizeHeld['2026-11'].msg, 'You finished 2nd');
  assert.match(w.toasts[0], /claims open on 1 February 2027/);
  assert.equal(w.api.rpgHeldPrizeCount(), 1);
  // A form opened by any other route still cannot write a claim.
  w.api.setCtx(claim);
  await w.api.submitPrizeClaim();
  await w.api.claimPhysical();
  assert.equal(w.writes.length, 0, 'no prizeClaims doc while paused');
  assert.ok(!w.ctx.rpgState.prizeAck['2026-11'], 'not marked claimed, so it is offered in February');
});

test('from 1 February 2027 the held prize opens the claim form and can be claimed', async () => {
  const w = claimWorldAt('2027-02-01T08:00:00');
  w.ctx.rpgState.prizeHeld = { '2026-11': { ctx: { ackKey: '2026-11' }, msg: 'm' } };
  const claim = { ackKey: '2026-11', monthKey: '2026-11', rank: 2, value: 40, category: 'questions' };
  assert.equal(w.api._openPrizeClaim(claim, 'You finished 2nd'), true);
  assert.ok(w.els.prizeClaimOverlay.classList.contains('active'));
  w.els.prizePhone.value = '9123'; w.els.prizeAddress.value = '1 Road';
  await w.api.submitPrizeClaim();
  assert.equal(w.writes.length, 1);
  assert.equal(w.writes[0].monthKey, '2026-11');
  assert.equal(w.ctx.rpgState.prizeAck['2026-11'], 'claimed');
  assert.ok(!w.ctx.rpgState.prizeHeld['2026-11'], 'no longer held once claimed');
});

test('every claim route goes through the held-prize door', () => {
  assert.match(cutFunction(app, '_showPrizeClaim'), /_openPrizeClaim\(ctx, msg\)/);
  assert.match(cutFunction(app, 'rpgOfferStreakVoucher'), /_openPrizeClaim\(ctx, msg\)/);
  assert.match(cutFunction(app, 'commOfferQuestPrize'), /_openPrizeClaim\(ctx, msg\)/);
  assert.match(cutFunction(app, 'rpgCheckPrizeClaim'), /rpgOfferHeldPrize\(\)/);
  assert.match(cutFunction(app, 'rpgCheckPrizeClaim'), /if \(paused\) \{ _showPrizeClaim/);
  assert.match(cutFunction(app, 'rpgOfferHeldPrize'), /config", "voucherHold"/);
  assert.match(cutFunction(app, 'voucherHoldSnapshot'), /_computePrizeWinners\(rows, held\)/);
  assert.match(cutFunction(app, 'renderPrizeClaims'), /_usageVoucherHold/);
  // The form is never filled by hand any more: only _openPrizeClaim sets the context.
  const outside = app.replace(cutFunction(app, '_openPrizeClaim'), '');
  assert.equal((outside.match(/_prizeClaimCtx = \{/g) || []).length, 0);
});
