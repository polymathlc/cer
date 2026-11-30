// 🧭 The guided tutorial (student/tour.js) on a real page, inside a browser test.
//
//   import { tourCheck } from './tour-check.mjs';
//   await tourCheck(page, { id: 'notebook', label: 'desktop', minTargets: 4, shots: SHOTS && path.join(SHOTS, 'tour') });
//
// It is called by the page's own browser test once the page shows its main view
// (signed in, data loaded), so the tutorial is checked against the page as a
// family really sees it. It:
//   • finds the yellow Tutorial button and taps it;
//   • walks every step with Next (never by tapping the page, so the page is left
//     exactly as it was), noting what each step put the glow around;
//   • checks the glow is really on screen, the card fits the screen (phones!)
//     and does not cover the glow, and that at least `minTargets` steps
//     pointed at a real button;
//   • closes the tour and checks nothing of it is left behind;
//   • with `shots`, saves one screenshot per step (<label>-<NN>.png).
// It returns the steps it saw, so a test can check particular ones.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

export async function tourCheck(page, options) {
  const { id, label = 'page', minTargets = 3, shots = '', expect = [], log = true, tapThrough = false } = options || {};
  await page.waitForFunction(() => window.PolymathTour && window.PolymathTour.version, null, { timeout: 10000 });
  const button = page.locator('[data-tour-button="' + id + '"]');
  await button.first().waitFor({ state: 'visible', timeout: 10000 });
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, label + '-' + name + '.png'), animations: 'disabled' }); };
  await shot('00-button');
  await button.first().click();
  await page.waitForSelector('.pt-layer .pt-card');
  const seen = [];
  for (let guard = 0; guard < 40; guard += 1) {
    await page.waitForTimeout(650);   // the smooth scroll and the glow's slide
    const state = await page.evaluate(() => window.PolymathTour._state());
    if (!state) break;
    const geometry = await page.evaluate(() => {
      const card = document.querySelector('.pt-card').getBoundingClientRect();
      const hole = document.querySelector('.pt-hole').getBoundingClientRect();
      const title = document.querySelector('.pt-title').textContent;
      const text = document.querySelector('.pt-text').textContent;
      return { vw: window.innerWidth, vh: window.innerHeight, card: { top: card.top, left: card.left, right: card.right, bottom: card.bottom },
        hole: { top: hole.top, left: hole.left, right: hole.right, bottom: hole.bottom, w: hole.width, h: hole.height }, title, text };
    });
    const g = geometry;
    assert.ok(g.card.left >= 0 && g.card.right <= g.vw + 1, label + ': the tutorial card fits across the screen at "' + g.title + '"');
    assert.ok(g.card.top >= 0 && g.card.bottom <= g.vh + 1, label + ': the tutorial card fits down the screen at "' + g.title + '"');
    if (state.target) {
      assert.ok(g.hole.w > 4 && g.hole.h > 4 && g.hole.bottom > 0 && g.hole.top < g.vh, label + ': the glow is on screen at "' + g.title + '" (' + state.target + ')');
      const overlap = Math.max(0, Math.min(g.card.bottom, g.hole.bottom) - Math.max(g.card.top, g.hole.top)) *
        Math.max(0, Math.min(g.card.right, g.hole.right) - Math.max(g.card.left, g.hole.left));
      const holeArea = g.hole.w * g.hole.h;
      // A very tall target (a whole list) may be partly under the card; a button must not be.
      if (holeArea < g.vw * g.vh * 0.25) {
        assert.ok(overlap < holeArea * 0.35, label + ': the card does not hide the glowing "' + g.title + '" (' + state.target + ')');
      }
    }
    // The yellow "Tap the glowing button" note shows on "tap it" steps only.
    const noteShown = await page.locator('.pt-card .pt-tapnote').isVisible();
    assert.equal(noteShown, !!(state.tap && state.target), label + ': the "tap the glowing button" note matches the step at "' + g.title + '"');
    seen.push({ title: g.title, text: g.text, target: state.target, tap: state.tap, final: state.final, admin: !!state.admin });
    if (log) console.log('   tour ' + label + ' ' + String(seen.length).padStart(2) + '. ' + (state.target ? '[' + state.target + '] ' : '[centre] ') + g.title);
    await shot(String(seen.length).padStart(2, '0'));
    if (state.final) {
      await page.locator('.pt-card [data-pt="next"]').click();
      break;
    }
    // A sign-in step (state.waits) is never tapped here: that would really sign in.
    if (tapThrough && state.tap && state.target && !state.waits) {
      // Do what the card asks: tap the glowing button itself. The tap must reach
      // the page (the glow is a hole in the dimmed layer) and move the tour on.
      const before = state.index;
      const box = await page.evaluate(() => { const r = document.querySelector('.pt-hole').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await page.mouse.click(box.x, box.y);
      await page.waitForFunction((i) => { const st = window.PolymathTour._state(); return !st || st.index !== i; }, before, { timeout: 5000 });
      seen[seen.length - 1].tapped = true;
      continue;
    }
    await page.evaluate(() => window.PolymathTour.next());
  }
  await page.waitForTimeout(100);
  assert.equal(await page.locator('.pt-layer').count(), 0, label + ': the tutorial closes and leaves nothing behind');
  const targets = seen.filter(s => s.target).length;
  assert.ok(targets >= minTargets, label + ': the tutorial pointed at ' + targets + ' real buttons (wanted at least ' + minTargets + ')');
  assert.ok(seen.length && seen[seen.length - 1].final, label + ': the tutorial ends with its "All done" card');
  for (const wanted of expect) {
    assert.ok(seen.some(s => s.title.includes(wanted) || s.target.includes(wanted)), label + ': the tutorial has a step for "' + wanted + '"');
  }
  // The hint bubble never comes back once the tutorial was opened.
  assert.equal(await page.locator('.pt-hint').count(), 0, label + ': the first-visit tip is gone after the tutorial');
  return seen;
}

// While writing a page's steps: every visible button, link, tab and field, with
// what a selector needs (id, classes, data-*), in page order.
export async function dumpControls(page, label = 'page') {
  const rows = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll('button,a[href],[role="tab"],input:not([type="hidden"]),select,textarea,summary,[data-action],[data-act]').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || el.closest('[hidden]')) return;
      const data = Array.from(el.attributes).filter(a => a.name.startsWith('data-')).map(a => a.name + '=' + a.value.slice(0, 30)).join(' ');
      out.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '') +
        (data ? ' [' + data + ']' : '') + ' "' + (el.innerText || el.value || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 50) + '" @' + Math.round(r.top + window.scrollY));
    });
    return out;
  });
  console.log('---- controls on ' + label + ' (' + rows.length + ')\n' + rows.join('\n'));
}
