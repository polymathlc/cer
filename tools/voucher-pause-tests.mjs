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
