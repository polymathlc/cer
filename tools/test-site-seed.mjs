// Copies the MOE Primary Science Syllabus 2023 learning objectives out of the CER app
// (app.js SYLLABUS_LO_TOPICS, the list the 🎯 Learning objectives page seeds from)
// into shop-function/functions/science-objectives.json, which the /test
// diagnostic test function reads when the admin has never saved their own list
// (users/{admin}/settings/learningObjectives wins whenever it exists).
//
//   node tools/test-site-seed.mjs          write the file
//   node tools/test-site-seed.mjs --check  fail if the file is out of date (CI)
//
// The Maths objectives need no copy: they are Study Buddy's lo-marks.js
// (MATH_TREE, the maths app's MOE_SYLLABUS ids), copied whole into the function.
import fs from 'node:fs';
import vm from 'node:vm';

const APP = new URL('../app.js', import.meta.url);
const OUT = new URL('../shop-function/functions/science-objectives.json', import.meta.url);

export function readScienceObjectives(source) {
  const start = source.indexOf('const SYLLABUS_LO_TOPICS = [');
  if (start < 0) throw new Error('SYLLABUS_LO_TOPICS was not found in app.js');
  const end = source.indexOf('\n];', start);
  if (end < 0) throw new Error('the end of SYLLABUS_LO_TOPICS was not found in app.js');
  const literal = source.slice(start + 'const SYLLABUS_LO_TOPICS = '.length, end + 3);
  // Plain data: no functions, no calls. Run in an empty context all the same.
  const topics = vm.runInNewContext('(' + literal.replace(/;\s*$/, '') + ')', Object.create(null), { timeout: 2000 });
  if (!Array.isArray(topics) || !topics.length) throw new Error('SYLLABUS_LO_TOPICS is empty');
  const objectives = [];
  const ids = new Set();
  for (const t of topics) {
    for (const lo of Array.isArray(t.los) ? t.los : []) {
      if (!lo || !lo.id || ids.has(lo.id)) continue;
      ids.add(lo.id);
      objectives.push({ id: String(lo.id), title: String(lo.title || ''), obj: String(lo.obj || ''), level: String(t.level || ''),
        theme: String(t.theme || ''), topic: String(t.topic || ''), kw: Array.isArray(lo.kw) ? lo.kw.map(String).slice(0, 20) : [] });
    }
  }
  return { source: 'cer app.js SYLLABUS_LO_TOPICS (MOE Primary Science Syllabus 2023, P3-P6 Standard)', objectives };
}

export function seedText(source) { return JSON.stringify(readScienceObjectives(source), null, 1) + '\n'; }

if (import.meta.url === new URL(process.argv[1], 'file://').href || process.argv[1].endsWith('test-site-seed.mjs')) {
  const text = seedText(fs.readFileSync(APP, 'utf8'));
  if (process.argv.includes('--check')) {
    const now = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (now !== text) { console.error('science-objectives.json is out of date: run node tools/test-site-seed.mjs'); process.exit(1); }
    console.log('science-objectives.json matches app.js (' + JSON.parse(text).objectives.length + ' objectives)');
  } else {
    fs.writeFileSync(OUT, text);
    console.log('wrote ' + JSON.parse(text).objectives.length + ' science objectives');
  }
}
