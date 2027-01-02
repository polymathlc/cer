// 🚫 Secondary 1 questions are hidden in every app, never deleted (trainer-function/functions/sec1.cjs).
//   node --test tools/sec1-tests.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { scienceQuestionIsSec1, SCIENCE_SEC1_RETIRED } from '../science-feed-core.js';
import { TOPIC_LEVELS, questionServable, questionIsSec1 } from '../mindmap/mindmap-core.mjs';

const require = createRequire(import.meta.url), read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const Sec1 = require('../trainer-function/functions/sec1.cjs'), D = require('../shop-function/functions/diagnostic-test.js');
const q = (more) => ({ id: 'q', blocks: [{ type: 'text', content: 'x' }], ...more });
const CUSTOM = { 'Pressure at school': 'S1', Fungi: 'P5', 'Ray Model of Light': 'P4' };
const SEC = [{ level: 'S1' }, { level: 'Sec 1', topic: 'Heat' }, { level: 'S1', topic: 'Heat' }, { level: 'Secondary 1' }, { level: 'P6 / Sec 1' }, { topic: 'Atoms and Molecules' }, { topic: 'Heat', topic2: 'Separation Techniques' },
  { topic: 'Atoms and Molecules', topic2: 'Heat' }, { topic: 'Pressure at school' }, { level: 'P6', topic: 'Cells — The Basic Unit of Life' }];
const PRI = [{ topic: 'Heat' }, { topic: 'Forces' }, { topic: 'Fungi' }, { level: 'P3', topic: 'Magnets' }, { level: 'Primary 6', topic: 'Living Together' }, { topic: 'Ray Model of Light' }, { level: 'P5 second attempt', topic: 'Water and its 3 States' }];

test('one rule, one file: the copies are the same, and it is switched on everywhere', () => {
  assert.equal(read('shop-function/functions/sec1.cjs'), read('trainer-function/functions/sec1.cjs'));
  assert.equal(Sec1.HIDDEN, true); assert.equal(SCIENCE_SEC1_RETIRED, true);
  assert.match(read('app.js'), /^const SEC1_RETIRED = true;/m); assert.match(read('fps.html'), /^const SEC1_RETIRED = true;/m);
  const app = read('app.js'), map = app.slice(app.indexOf('const topicLevelMap = {'), app.indexOf('// ── Custom topic management'));
  assert.deepEqual([...map.matchAll(/'([^']+)': 'S1'/g)].map((m) => m[1]), [...Sec1.TOPICS], 'the Science page\'s own Sec 1 topics');
});
test('every door answers the same: Sec 1 by its label, its topic, its second topic or his own topic', () => {
  const topicLevels = { ...TOPIC_LEVELS, ...CUSTOM }, test_ = { ...D.CER_TOPIC_LEVELS, ...CUSTOM }, now = Date.UTC(2027, 0, 2);
  for (const x of SEC) {
    const s = JSON.stringify(x);
    assert.ok(Sec1.hide(q(x), CUSTOM), 'the rule ' + s); assert.ok(scienceQuestionIsSec1(q(x), { topicLevels }), 'the Science page ' + s);
    assert.ok(questionIsSec1(q(x), topicLevels) && !questionServable(q(x), { topicLevels }), 'the mind map and the Question of the Day ' + s); assert.ok(!D.cerServable(q(x), now, test_), '/test ' + s);
  }
  for (const x of PRI) {
    const s = JSON.stringify(x);
    assert.ok(!Sec1.hide(q(x), CUSTOM), 'the rule ' + s); assert.ok(!scienceQuestionIsSec1(q(x), { topicLevels }), 'the Science page ' + s);
    assert.ok(questionServable(q(x), { topicLevels }), 'the mind map ' + s); assert.ok(D.cerServable(q(x), now, test_), '/test ' + s);
  }
});
test('words that only look like a level are not one', () => {
  for (const l of ['', null, undefined, 'P6', 'PSLE', 'P3 to P6', 'Class 1', 'P6s1', 'lesson 1']) assert.ok(!Sec1.levelIsSec1(l), String(l));
  for (const l of ['s1', 'SEC1', 'Sec. 1', 'sec', 'Lower Secondary', 'S 2', ['P6', 'S1']]) assert.ok(Sec1.levelIsSec1(l), String(l));
  assert.equal(Sec1.hide(null), false);
});
test('the vetting list and a scheduled release cannot put one back, and nothing is deleted', () => {
  const app = read('app.js');
  assert.match(app, /if \(SEC1_RETIRED && _isSec1Question\(q\)\) return;\n\s+vettingList\.unshift/); assert.match(app, /if \(!\(SEC1_RETIRED && _isSec1Question\(q\)\)\) questionBank\.push/);
  assert.match(app, /await _sec1LoadTopics\(\);\n\s+_sec1StripLoaded\(\);/);
  assert.ok(!/delete|set\(|update\(/i.test(read('trainer-function/functions/sec1.cjs').replace(/\/\/.*$/gm, '').replace('new Set(', '')));
});
