// 🧠 ChungGPT trainer — every step, in order.
//
// A LEARNING ROUND                                        stage
//   ChungGPT answers a CER question first                 answer
//   he edits it, typed or spoken, and says why            → lessons it thinks it learnt
//   he accepts, rewords or drops each lesson              lesson
//   he marks three made-up answers, seeing no marks       mark
//   ChungGPT's own marks appear beside his                 compare (he says why where they differ)
//   → lessons about marking, accepted or dropped          lesson2
//                                                         done
// A HIDDEN ROUND (one in four, on questions it never learns from) is only mark → done: the
// bank's own answer is the key, nothing is learnt, and it is the only fair exam. The same
// answers are also marked with nothing learnt at all ("plain"), so the score page shows
// what his teaching really added.
//
// ChungGPT marks before his marks are in, from what it had learnt by then, and the page is
// told nothing until his are kept. So the score can never be helped by his answer.
import {
  LIMITS, TrainerError, bad, modelOf, marksBy, clean, line, changed, cleanWords, fixedWords, cleanMark, isHidden, roundKind, pickPart, nearest, lessonsFor, tally, scoreboard, day, month,
} from './core.js';
import { picturesOf, pictureType } from './bank.js';
import { AiError, MODEL, targets } from './ai.js';
import { GATE, gate, pack, shown } from './publish.js';
import Taught from './taught.cjs';
import Sec1 from './sec1.cjs';

const SAID = {
  'no-credit': 'ChatGPT is out of credit. Top up the OpenAI account, then try again.',
  'no-key': 'ChungGPT cannot reach ChatGPT with the centre\'s key.',
  busy: 'ChatGPT is busy. Please try again in a minute.', slow: 'That took too long. Please try again.', unreachable: 'ChatGPT cannot be reached just now. Please try again.',
  unreadable: 'ChungGPT\'s reply could not be read. Please try again.',
};
export const aiTrouble = (e) => Object.assign(new TrainerError(503, 'ai-' + e.code, SAID[e.code] || 'ChungGPT could not answer that one. Please try again.'), { detail: e.detail });

export function createService({ store, makeAi, model = MODEL, objectives = [], fetchImpl = fetch, now = Date.now, random = Math.random, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const keys = () => [day(now()), month(now())];
  const ai = makeAi({
    spent: (usd) => store.addSpend(keys(), usd).catch(() => {}),
    allowed: async () => {
      const [today, thisMonth] = await store.spend(keys());
      if (thisMonth >= LIMITS.monthUsd) throw new TrainerError(429, 'month-limit', 'This month\'s limit of US$' + LIMITS.monthUsd + ' is used up. It starts again on the 1st.');
      if (today >= LIMITS.dayUsd) throw new TrainerError(429, 'day-limit', 'Today\'s limit of US$' + LIMITS.dayUsd + ' is used up. It starts again at midnight.');
    },
  });
  const nearObjectives = (part) => nearest(part.topic + ' ' + part.ask + ' ' + part.answer, objectives, (o) => o.topic + ' ' + o.title + ' ' + o.obj + ' ' + (o.kw || []).join(' '), 3).map((x) => x.item);

  // Pictures go as data, so a link that has died is found out here and not half way through a round.
  async function load(part) {
    return Promise.all(picturesOf(part).map(async (url) => {
      const r = await fetchImpl(url, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error('picture');
      const bytes = Buffer.from(await r.arrayBuffer()), type = pictureType(bytes);
      if (!type || bytes.length > 8 * 1024 * 1024) throw new Error('picture');
      return 'data:' + type + ';base64,' + bytes.toString('base64');
    }));
  }
  async function bank() {
    const kept = await store.bankList().catch(() => null);
    if (kept && kept.parts.length && now() - kept.at < LIMITS.bankMs) return kept;
    return await store.readBank(now()) || kept || { parts: [], questions: 0 };
  }

  /* ---- what it knows ---- */
  const memory = async () => { const [lessons, marks] = await Promise.all([store.lessons(), store.marks()]); return { lessons, marks }; };
  /** His past marks most like this answer. Hidden questions are never among them. */
  const examplesFor = (marks, part, text) => nearest(part.ask + ' ' + text, marks.filter((m) => m.kind === 'learn' && Number.isFinite(m.his) && m.qid !== undefined), (m) => m.ask + ' ' + m.text + ' ' + (m.why || ''), LIMITS.examples).map((x) => x.item);
  function marking(part, key, images, mem, { taught = true } = {}) {
    const near = nearObjectives(part), lessons = taught ? lessonsFor(mem.lessons, 'mark', part.topic) : [];
    return (text) => ai.mark({ part, key, images, objectives: near, lessons, text, examples: taught ? examplesFor(mem.marks, part, text) : [] });
  }

  /* ---- what the apps may use ---- */
  // Written again after every change, whole, so the apps never see half of one.
  async function publish() {
    const [{ lessons, marks }, rounds, tests, s, list] = await Promise.all([memory(), store.doneRounds(), store.tests(), store.state(), store.bankList().catch(() => null)]);
    const doc = pack({ lessons, marks, rounds, tests, model, off: s.off || {}, at: now(), topics: list ? list.parts.map((p) => p.topic) : [] });
    await store.setTaught(doc);
    return shown(doc, gate({ marks, lessons, tests, model }));
  }
  // His step never fails because of it: the Score page writes it again each time it is opened.
  const tell = () => publish().catch(() => null);

  /* ---- making a round ---- */
  async function make() {
    const list = await bank();
    if (!list.parts.length) throw new TrainerError(409, 'no-questions', 'No open-ended questions with an answer were found in the CER bank.');
    const [mem, before] = await Promise.all([memory(), store.doneRounds()]);
    const used = new Set(before.map((r) => r.partKey)), skipped = new Set(before.filter((r) => r.stage === 'skipped').map((r) => r.partKey));
    const byTopic = {};
    for (const m of marksBy(mem.marks, model)) (byTopic[m.topic] = byTopic[m.topic] || []).push(m);
    for (const t of Object.keys(byTopic)) byTopic[t] = tally(byTopic[t]);
    const wanted = gate({ marks: mem.marks, lessons: mem.lessons, tests: [], model }).filter((r) => r.learnt && r.n < GATE.answers).map((r) => r.topic);
    const kind = roundKind(before.filter((r) => r.stage === 'done').length, list.parts);
    // Some questions turn out unusable: a picture that is gone, or an answer that must be drawn.
    for (let tries = 0; tries < 6; tries++) {
      const pick = pickPart(list.parts, kind, { used, skipped, byTopic, wanted, random }) || pickPart(list.parts, 'learn', { used, skipped, byTopic, random });
      if (!pick) break;
      skipped.add(pick.key);
      const part = await store.part(pick.qid, pick.key);
      if (!part) continue;
      let images;
      try { images = await load(part); } catch (_) { continue; }
      const hidden = isHidden(part.qid), wants = targets(part.marks, random);
      const pairs = hidden ? [] : nearest(part.topic + ' ' + part.ask, before.filter((r) => r.kind === 'learn' && r.after && changed(r.before, r.after)), (r) => r.part.topic + ' ' + r.part.ask, LIMITS.pairs)
        .map(({ item: r }) => ({ ask: r.part.ask, before: r.before, after: r.after, why: r.why }));
      const [answer, students] = await Promise.all([
        hidden ? null : ai.answer({ part, images, objectives: nearObjectives(part), lessons: lessonsFor(mem.lessons, 'answer', part.topic), pairs }),
        ai.students({ part, images, wants }),
      ]);
      if (answer && (answer.drawing || !answer.text)) continue;
      return store.addRound({ kind: hidden ? 'test' : 'learn', stage: hidden ? 'mark' : 'answer', at: now(), part, partKey: part.key,
        before: answer ? answer.text : '', students: students.map((text, i) => ({ text, want: wants[i] })) });
    }
    throw new TrainerError(409, 'no-questions', 'No usable question came up this time. Please try again.');
  }
  /* ---- a Secondary 1 question made ready before they were hidden (sec1.cjs) ---- */
  // Set aside if he has not begun on it. Once he has written or marked anything it is his work: it
  // stays, and he can finish it. Nothing is removed either way.
  const begun = (r) => !['answer', 'mark'].includes(r.stage) || !!r.after || !!r.his;
  async function setAside(r) {
    if (!r || r.stage === 'done' || r.stage === 'skipped' || begun(r) || !await store.hides(r.part.qid)) return false;
    await store.setRound(r.id, { stage: 'skipped', hidden: 'sec1', doneAt: now() });
    return true;
  }
  /** The round that is open, or null. */
  async function opened(s) {
    const r = s.open ? await store.round(s.open) : null;
    if (!r || r.stage === 'done' || r.stage === 'skipped') return null;
    if (await setAside(r)) { await store.setState({ open: '' }); return null; }
    return r;
  }
  async function ready() {
    const s = await store.state();
    if (s.next && !await setAside(await store.round(s.next))) return s.next;
    if (!await store.claim(now(), LIMITS.makingMs)) {
      // Somebody (the page, a moment ago) is already making it.
      for (let i = 0; i < 60; i++) {
        await wait(2000);
        const again = await store.state();
        if (again.next) return again.next;
        if (!again.making) break;
      }
      throw new TrainerError(409, 'making', 'The next question is still being prepared. Please try again in a moment.');
    }
    try { if (s.next) await store.setState({ next: '' }); const id = await make(); await store.setState({ next: id, making: 0 }); return id; } catch (e) { await store.setState({ making: 0 }); throw e; }
  }

  /* ---- what the page is told ---- */
  const KINDS = ['answer', 'mark', 'both'];
  const proposed = (p, usual) => (p ? { understood: p.understood, lessons: p.lessons.map((l, i) => ({ i, text: l.text, here: l.here, old: l.old || '', kind: l.kind || usual })) } : null);
  function view(r) {
    const seen = !!r.his;
    return {
      id: r.id, kind: r.kind, stage: r.stage, part: { topic: r.part.topic, label: r.part.label, marks: r.part.marks, shown: r.part.shown, ask: r.part.ask },
      before: r.before, after: r.after || '', why: r.why || '', key: r.stage === 'answer' ? '' : r.after || r.part.answer, proposed: r.stage === 'lesson' ? proposed(r.proposed, 'answer') : r.stage === 'lesson2' ? proposed(r.proposed2, 'mark') : null,
      students: r.students.map((s, i) => ({ text: s.text, ...(seen ? { his: r.his[i], ai: r.ai[i].mark, reason: r.ai[i].reason, sure: r.ai[i].sure, why: (r.whys || [])[i] || '' } : {}) })),
    };
  }
  async function open(id, stages) {
    const r = typeof id === 'string' && /^[A-Za-z0-9]{10,40}$/.test(id) ? await store.round(id) : null;
    if (!r) throw new TrainerError(404, 'no-round', 'That question is not open any more. Please reload the page.');
    if (stages && !stages.includes(r.stage)) throw new TrainerError(409, 'moved-on', 'That step is already done. Please reload the page.');
    return r;
  }
  const change = async (r, more) => { await store.setRound(r.id, more); return { round: view({ ...r, ...more }) }; };

  /** ChungGPT marks the three answers, before his marks are in, and nobody is told. */
  async function think(r) {
    // Marks another model had ready before a change are made afresh (his are never part of the request).
    if (r.ai && modelOf(r) === model) return r;
    const mem = await memory(), images = await load(r.part).catch(() => []), key = r.after || r.part.answer;
    const taught = marking(r.part, key, images, mem), plain = r.kind === 'test' ? marking(r.part, key, images, mem, { taught: false }) : null;
    const [got, bare] = await Promise.all([Promise.all(r.students.map((s) => taught(s.text))), plain ? Promise.all(r.students.map((s) => plain(s.text))) : null]);
    const more = { model, ai: got, ...(bare ? { plain: bare.map((x) => x.mark) } : {}), knew: { lessons: mem.lessons.filter((l) => l.on !== false).length, examples: mem.marks.filter((m) => m.kind === 'learn').length } };
    await store.setRound(r.id, more);
    return { ...r, ...more };
  }
  async function finish(r, more = {}) {
    const end = { ...more, stage: 'done', doneAt: now() };
    for (let i = 0; i < r.students.length; i++) {
      await store.putMark(r.id + '-' + i, { kind: r.kind, qid: r.part.qid, partKey: r.partKey, round: r.id, i, topic: r.part.topic, ask: r.part.ask, max: r.part.marks, text: r.students[i].text, at: r.markedAt || now(),
        his: r.his[i], ai: r.ai[i].mark, reason: r.ai[i].reason, why: (more.whys || r.whys || [])[i] || '', ...(r.plain ? { plain: r.plain[i] } : {}), model: modelOf(r) });
    }
    const s = await store.state();
    await store.setState({ open: s.open === r.id ? '' : s.open || '', rounds: (s.rounds || 0) + 1 });
    const out = await change(r, end);
    await tell();
    return out;
  }
  /** What he said to each proposed lesson. */
  async function decide(list, proposal, kind, r) {
    const kept = [];
    for (const l of (proposal && proposal.lessons) || []) {
      const d = (Array.isArray(list) ? list : []).find((x) => x && x.i === proposal.lessons.indexOf(l)) || {};
      const text = line(d.text === undefined ? l.text : d.text, LIMITS.lesson);
      if (d.keep !== true || !text) continue;
      if (l.replaces) await store.setLesson(l.replaces, { on: false, replacedAt: now() }).catch(() => {});
      kept.push(await store.addLesson({ text, kind: KINDS.includes(d.kind) ? d.kind : l.kind || kind, topic: d.here === undefined ? (l.here ? r.part.topic : '') : d.here === true ? r.part.topic : '', on: true, at: now(), round: r.id, own: changed(text, l.text) }));
    }
    return kept;
  }

  const actions = {
    /** Everything the front page shows. */
    async state() {
      const [s, marks, lessons, spend] = await Promise.all([store.state(), store.marks(), store.lessons(), store.spend(keys())]);
      const due = marks.filter((m) => Number.isFinite(m.his) && !Number.isFinite(m.again) && now() - m.at >= LIMITS.remarkAfterMs && !Sec1.hide({ topic: m.topic })).length;
      const last = await opened(s);
      return { open: last ? view(last) : null, rounds: s.rounds || 0, marked: marks.length, lessons: lessons.filter((l) => l.on !== false).length,
        due: Math.min(due, LIMITS.remark), score: tally(marksBy(marks, model).slice(-30)), spend: { month: spend[1], limit: LIMITS.monthUsd }, words: s.words || [], voice: voiceOf(s), ready: !!s.next };
    },
    async next() {
      const s = await store.state();
      const last = await opened(s);
      if (last) return { round: view(last) };
      const id = await ready();
      await store.setState({ open: id, next: '' });
      return { round: view(await store.round(id)) };
    },
    /** The next one is made while he is busy with this one's last screen. */
    async prepare() { await ready(); return { ready: true }; },
    async skip({ id }) {
      const r = await open(id, ['answer', 'lesson', 'mark']);
      await store.setRound(r.id, { stage: 'skipped', doneAt: now() });
      await store.setState({ open: '' });
      return { skipped: true };
    },
    async answer({ id, text, why, heard }) {
      const r = await open(id, ['answer']), after = clean(text, LIMITS.answer), reason = clean(why, LIMITS.why);
      if (after.length < 2) throw bad('empty', 'Please write the answer first.');
      const fixed = fixedWords(heard, after + ' ' + reason);
      if (fixed.length) { const s = await store.state(); await store.setState({ words: cleanWords([...fixed, ...(s.words || [])]) }); }
      const teaches = changed(r.before, after) || reason;
      // What he changed is kept even if the next step fails.
      await store.setRound(r.id, { after, why: reason });
      let p = null;
      if (teaches) { const all = lessonsFor(await store.lessons(), 'answer', r.part.topic); p = await ai.editLessons({ part: r.part, before: r.before, after, why: reason, lessons: all }); }
      return change({ ...r, after, why: reason }, p && p.lessons.length ? { stage: 'lesson', proposed: p } : { stage: 'mark', proposed: p });
    },
    async lesson({ id, lessons }) {
      const r = await open(id, ['lesson', 'lesson2']), second = r.stage === 'lesson2';
      const learnt = await decide(lessons, second ? r.proposed2 : r.proposed, second ? 'mark' : 'answer', r);
      if (learnt.length && !second) await tell();
      return second ? finish(r) : change(r, { stage: 'mark' });
    },
    /** Asked by the page as soon as the three answers are on screen. Tells it nothing. */
    async think({ id }) { const r = await open(id, ['mark']); await think(r); return { thought: true }; },
    async marks({ id, marks }) {
      let r = await open(id, ['mark']);
      if (!Array.isArray(marks) || marks.length !== r.students.length) throw bad('mark', 'Please mark every answer.');
      const his = marks.map((m) => cleanMark(m, r.part.marks));
      if (!r.his) { await store.firstMarks(r.id, his, now()); r = await store.round(r.id); }
      r = await think(r);
      if (r.kind === 'test') return finish(r);
      return change(r, { stage: 'compare' });
    },
    async why({ id, whys }) {
      const r = await open(id, ['compare']), said = r.students.map((_, i) => clean((Array.isArray(whys) ? whys : [])[i], LIMITS.why));
      const rows = r.students.map((s, i) => ({ text: s.text, his: r.his[i], ai: r.ai[i].mark, reason: r.ai[i].reason, why: said[i] })).filter((x) => x.his !== x.ai || x.why);
      await store.setRound(r.id, { whys: said });
      let p = null;
      if (rows.length) { const all = lessonsFor(await store.lessons(), 'mark', r.part.topic); p = await ai.markLessons({ part: r.part, key: r.after || r.part.answer, rows, lessons: all }); }
      const next = { ...r, whys: said };
      return p && p.lessons.length ? change(next, { stage: 'lesson2', proposed2: p }) : finish(next, { whys: said });
    },

    /* ---- what it has learnt ---- */
    async lessons() { return { lessons: (await store.lessons()).filter((l) => !l.replacedAt).reverse().map(({ id, text, kind, topic, on, at }) => ({ id, text, kind, topic, on: on !== false, at })) }; },
    async setLesson({ id, text, on, kind, remove }) {
      const l = (await store.lessons()).find((x) => x.id === id);
      if (!l) throw new TrainerError(404, 'no-lesson', 'That lesson is gone.');
      if (remove === true) await store.removeLesson(id);
      else {
        const t = text === undefined ? l.text : line(text, LIMITS.lesson);
        if (!t) throw bad('empty', 'A lesson needs words.');
        await store.setLesson(id, { text: t, on: on === undefined ? l.on !== false : on === true, kind: KINDS.includes(kind) ? kind : l.kind });
      }
      await tell();
      return actions.lessons();
    },
    async addLesson({ text, kind }) {
      const t = line(text, LIMITS.lesson);
      if (!t) throw bad('empty', 'A lesson needs words.');
      if ((await store.lessons()).filter((l) => l.on !== false).length >= LIMITS.lessons) throw bad('full', 'There are ' + LIMITS.lessons + ' lessons already. Please remove a few first.');
      await store.addLesson({ text: t, kind: KINDS.includes(kind) ? kind : 'both', topic: '', on: true, at: now(), own: true });
      await tell();
      return actions.lessons();
    },

    /** His own copy, since the nightly backup leaves this folder out. */
    async copy() {
      const [lessons, marks] = await memory().then((m) => [m.lessons, m.marks]);
      return { copy: { lessons: lessons.map(({ text, kind, topic, on, at }) => ({ text, kind, topic, on: on !== false, at })), marks: marks.map(({ id: _id, qid: _q, partKey: _p, round: _r, i: _i, ...m }) => m) } };
    },

    /* ---- the score ---- */
    async scores() { const [marks, tests] = await Promise.all([store.marks(), store.tests()]); return { scores: scoreboard(marks, tests.filter((t) => t.done), model) }; },
    /** The whole exam again with all it knows today, a few answers a call so that no call is long. */
    async test({ id }) {
      const mem = await memory(), hidden = mem.marks.filter((m) => m.kind === 'test' && Number.isFinite(m.his)).slice(-LIMITS.testMost);
      if (!hidden.length) throw new TrainerError(409, 'no-test', 'There are no hidden answers yet. One question in four is a hidden one.');
      let t = id ? await store.test(String(id)) : null;
      if (!t || t.done || modelOf(t) !== model) {
        t = { model, at: now(), got: {}, done: false, lessons: mem.lessons.filter((l) => l.on !== false).length, examples: mem.marks.filter((m) => m.kind === 'learn').length, ids: hidden.map((m) => m.id) };
        t.id = await store.addTest(t);
      }
      const left = t.ids.filter((x) => !(x in t.got)).slice(0, LIMITS.testStep), byId = new Map(mem.marks.map((m) => [m.id, m]));
      const parts = new Map();
      await Promise.all(left.map(async (x) => {
        const m = byId.get(x), r = m && (parts.get(m.round) || parts.set(m.round, store.round(m.round)).get(m.round));
        const round = r && await r;
        if (!round) { t.got[x] = null; return; }
        const images = await load(round.part).catch(() => []);
        // After a change of model, "nothing taught" is marked afresh too, so that both bars are the same model's.
        const stale = (m.plainModel || modelOf(m)) !== model;
        const [taught, bare] = await Promise.all([marking(round.part, round.part.answer, images, mem)(m.text), stale ? marking(round.part, round.part.answer, images, mem, { taught: false })(m.text) : null]);
        if (bare) await store.setMark(x, { plain: bare.mark, plainModel: model });
        t.got[x] = taught.mark;
      }));
      const done = t.ids.every((x) => x in t.got);
      const score = tally(t.ids.filter((x) => Number.isFinite(t.got[x]) && byId.has(x)).map((x) => ({ ai: t.got[x], his: byId.get(x).his, max: byId.get(x).max })));
      await store.setTest(t.id, { got: t.got, done, tally: score });
      if (done) await tell();
      return { test: { id: t.id, done, marked: Object.keys(t.got).length, of: t.ids.length, tally: score } };
    },

    /* ---- in his apps ---- */
    async apps() { return { apps: await publish() }; },
    /** One switch: { app, on } or { topic, on }. Off means the apps use nothing of it. */
    async setUse({ app, topic, on }) {
      const s = await store.state(), off = { apps: { ...((s.off || {}).apps || {}) }, topics: { ...((s.off || {}).topics || {}) } };
      const t = line(topic, 90);
      if (app !== undefined ? !Object.hasOwn(Taught.APPS, String(app)) : !t) throw bad('switch', 'That switch is not known.');
      if (app !== undefined) off.apps[app] = on !== true; else off.topics[t] = on !== true;
      await store.setState({ off });
      return actions.apps();
    },

    /* ---- himself against himself ---- */
    async old() {
      const m = (await store.marks()).filter((x) => Number.isFinite(x.his) && !Number.isFinite(x.again) && now() - x.at >= LIMITS.remarkAfterMs);
      let pick = null;
      // Never an answer to a hidden Secondary 1 question: that mark stays as he gave it.
      for (let tries = 0; m.length && !pick && tries < 25; tries++) { const [x] = m.splice(Math.floor(random() * m.length), 1); if (!await store.hides(x.qid)) { pick = x; m.push(x); } }
      if (!pick) return { old: null, left: 0 };
      const r = await store.round(pick.round);
      if (!r) return { old: null, left: 0 };
      return { old: { id: pick.id, text: pick.text, part: view(r).part, key: r.after || r.part.answer }, left: Math.min(m.length, LIMITS.remark) };
    },
    async again({ id, mark }) {
      const m = typeof id === 'string' && /^[A-Za-z0-9]{10,40}-\d$/.test(id) ? await store.mark(id) : null;
      if (!m || Number.isFinite(m.again) || now() - m.at < LIMITS.remarkAfterMs) throw new TrainerError(409, 'moved-on', 'That answer is not waiting to be marked again.');
      await store.setMark(id, { again: cleanMark(mark, m.max), againAt: now() });
      return actions.old();
    },

    /* ---- his voice ---- */
    async words({ words }) { const list = cleanWords(words); await store.setState({ words: list }); return { words: list }; },
    async transcribe({ audio, mime, seconds, topic }) {
      const type = String(mime || '').split(';')[0], m = /^[A-Za-z0-9+/]+=*$/.test(String(audio || '')) ? Buffer.from(audio, 'base64') : null;
      if (!m || !m.length || !/^audio\/(webm|ogg|mp4|mpeg|wav)$/.test(type)) throw bad('audio', 'That recording could not be read. Please try again.');
      if (m.length > LIMITS.audioBytes) throw new TrainerError(413, 'audio-long', 'That recording is too long. Please keep it under five minutes.');
      const s = await store.state(), v = voiceOf(s), input = { audio: m, mime: type, seconds: Math.min(600, Number(seconds) || 0), topic: line(topic, 90) };
      // His own words first, then the syllabus words of the topic. Never the answer to this question.
      input.expect = cleanWords([...(s.words || []), ...nearest(input.topic, objectives, (o) => o.topic + ' ' + o.title, 6).flatMap((x) => x.item.kw || [])]).slice(0, 100);
      const trying = v.heard < LIMITS.voiceTrial, two = trying || v.best === 'b';
      const [a, b] = await Promise.all([ai.transcribe(input).catch((e) => e), two ? ai.transcribeTwo(input).catch((e) => e) : '']);
      if (typeof a !== 'string' && (typeof b !== 'string' || !b)) throw a;
      const first = typeof a === 'string' ? a : '', second = typeof b === 'string' ? b : '';
      if (!first && !second) return { text: '', choices: [] };
      // While it is still being settled which of the two hears him better, he picks where they differ.
      if (trying && first && second && changed(first, second)) return { text: '', choices: [{ which: 'a', text: first }, { which: 'b', text: second }].sort(() => random() - 0.5) };
      if (trying && first && second) await store.setState({ voice: { ...v, heard: v.heard + 1 } });
      return { text: (v.best === 'b' && second) || first || second, choices: [] };
    },
    async heard({ which }) {
      const v = voiceOf(await store.state());
      if (which === 'a' || which === 'b') await store.setState({ voice: { heard: v.heard + 1, a: v.a + (which === 'a' ? 1 : 0), b: v.b + (which === 'b' ? 1 : 0) } });
      return { voice: voiceOf(await store.state()) };
    },
  };
  function voiceOf(s) { const v = s.voice || {}, a = v.a || 0, b = v.b || 0; return { heard: v.heard || 0, a, b, best: b > a ? 'b' : 'a' }; }

  return async function run(body) {
    const name = String((body && body.action) || '');
    if (!Object.hasOwn(actions, name)) throw bad('action', 'That is not something this page can do.');
    try { return await actions[name](body); } catch (e) { if (e instanceof AiError) throw aiTrouble(e); throw e; }
  };
}
