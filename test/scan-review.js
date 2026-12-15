// The printed report and both versions of the parent email use the same
// question-level evidence. Never include staff comments or the answer key.
(function (build) {
  if (typeof module === 'object' && module.exports) module.exports = build;
  else window.polymathScanReview = build;
})(function scanReview(subject, questions) {
  'use strict';
  // Scan covers are derived from the current marks every time the report opens.
  // Keep original page / question numbers untouched, including subparts on uploads.
  function scanCounts(questions) {
    const marked = questions.filter(q => Number.isFinite(q.result?.score));
    const done = marked.filter(q => q.result.verdict !== 'blank');
    return {
      done, blank: marked.length - done.length, pending: questions.length - marked.length,
      got: marked.reduce((v, q) => v + q.result.score, 0),
      total: marked.reduce((v, q) => v + (q.result.outOf || q.marks), 0)
    };
  }
  function scanRef(q) {
    const label = (q.label || '').trim();
    return label ? (/^\d/.test(label) ? 'Q' : '') + label : 'Q' + q.n;
  }
  function topicFindings(done, limit) {
    const groups = new Map();
    for (const q of done) {
      const topic = q.topic || 'Mixed questions';
      if (!groups.has(topic)) groups.set(topic, []);
      groups.get(topic).push(q);
    }
    const topics = Array.from(groups, ([title, qs]) => {
      const { got, total } = scanCounts(qs);
      const full = qs.filter(q => q.result.score >= (q.result.outOf || q.marks));
      const missed = qs.filter(q => !full.includes(q));
      return { title, full, missed, count: qs.length, rate: got / total, lost: total - got };
    });
    const strengths = topics.filter(t => t.full.length).sort((a, b) => b.rate - a.rate || b.full.length - a.full.length)
      .slice(0, limit).map(t => ({
        title: t.title, q: t.full[0],
        note: 'You earned full marks on ' + t.full.length + ' of ' + t.count + ' attempted ' + (t.count === 1 ? 'question.' : 'questions.')
      }));
    const weaknesses = topics.filter(t => t.missed.length).sort((a, b) => b.lost - a.lost)
      .slice(0, limit).map(t => {
        const q = t.missed[0];
        const action = {
          concept: 'Explain the key idea before trying again.', method: 'Check how you set up the first step.',
          careless: 'Check the values and units against the question.', misread: 'Underline what the question asks for.',
          incomplete: 'Check that you answered every part.'
        }[q.result.error] || (q.kind === 'mcq' ? 'Explain why the correct option fits.' : 'Compare your working with the solution.');
        const feedback = q.result.feedback || '';
        const tip = feedback && feedback.length <= 88 && !/look at this|look at that/i.test(feedback) ? feedback : action;
        return { title: t.title, q, note: t.lost + (t.lost === 1 ? ' mark' : ' marks') + ' lost. ' + tip };
      });
    return { strengths, weaknesses };
  }

  const TECHNIQUE_NAMES = {
    comparison: 'Comparing', specificity: 'Being specific', evidence: 'Quoting evidence',
    reasoning: 'Explaining cause and effect', focus: 'Answering the question'
  };
  function techniqueFindings(done) {
    // Prefer repeated observations. The example always cites the exact question
    // the marker was looking at, even when another answer shows the opposite.
    function examples(type) {
      const skills = new Map();
      for (const q of done) {
        for (const t of q.result.techniques || []) {
          if (t.type !== type || !TECHNIQUE_NAMES[t.skill] || !t.note) continue;
          if (!skills.has(t.skill)) skills.set(t.skill, { title: TECHNIQUE_NAMES[t.skill], q, note: t.note, count: 0 });
          skills.get(t.skill).count++;
        }
      }
      return [...skills.values()].sort((a, b) => b.count - a.count).slice(0, 3);
    }
    const strengths = examples('strength'), weaknesses = examples('improve');
    // Older scans and manual marks can lack technique observations. Cite a real
    // result and offer a practice prompt without attributing an unobserved skill.
    const full = done.find(q => q.result.score >= (q.result.outOf || q.marks));
    const missed = done.find(q => q.result.score < (q.result.outOf || q.marks));
    if (!strengths.length && full) {
      strengths.push({ title: 'Full credit', q: full, note: 'Use this answer as an example when revising ' + full.topic + '.' });
    }
    if (!weaknesses.length && missed) {
      const question = (missed.view?.blocks || []).map(b => b.text || '').join(' ');
      const [title, note] = /\b(compar\w*|difference|differ|similarit\w*)\b/i.test(question)
        ? ['Comparing', 'Compare both items using the same property. Say which has more or less.']
        : /\b(evidence|results|graph|table|readings)\b/i.test(question)
          ? ['Quoting evidence', 'Use a relevant observation or pair of readings with units to support your answer.']
          : /\b(explain|why)\b/i.test(question)
            ? ['Explaining cause and effect', 'Name the cause and explain how it leads to the observed result.']
            : ['Being specific', 'Name the object or process and use the precise scientific term.'];
      const feedback = missed.result.by === 'teacher' && missed.result.feedback;
      weaknesses.push(feedback && feedback.length <= 110 ? { title: 'Teacher feedback', q: missed, note: feedback }
        : { title: 'Practise ' + title.toLowerCase(), q: missed, note });
    }
    return { strengths, weaknesses };
  }

  function section(title, rows, kind) {
    const { done, blank, pending, got, total } = scanCounts(rows);
    const { strengths, weaknesses } = kind === 'oeq' ? techniqueFindings(done) : topicFindings(done, kind === 'math' ? 3 : 2);
    const status = !rows.length ? 'No questions of this type in the scan.'
      : !done.length ? (pending ? 'Awaiting a readable, marked answer.' : 'All answers were left blank.') : '';
    const credit = done.find(q => q.result.score > 0);
    const positive = credit ? 'You earned partial credit on ' + scanRef(credit) + '. Check which steps earned marks.'
      : 'No marks earned on these answers yet.';
    const improve = blank ? 'Go back to the ' + blank + ' blank question' + (blank === 1 ? '.' : 's.')
      : pending ? 'Check again after marking is complete.' : 'Full marks on every answer in this section.';
    function column(heading, items, empty) {
      return { heading, rows: items.map(row => ({ title: row.title, ref: scanRef(row.q), note: row.note })),
        empty: items.length ? '' : status || empty };
    }
    const score = total ? got + ' / ' + total + ' marks' : pending ? 'Pending' : 'Not assessed';
    return { title, summary: (rows.length ? done.length + ' of ' + rows.length + ' done · ' : '') + score,
      columns: [column('Strengths', strengths, positive), column('Weaknesses', weaknesses, improve)] };
  }

  const { done, blank, pending } = scanCounts(questions);
  const notes = [];
  if (blank) notes.push(blank + (blank === 1 ? ' question' : ' questions') + ' left blank.');
  if (pending) notes.push(pending + (pending === 1 ? ' question' : ' questions') + ' awaiting review. Only marked questions count towards the score.');
  const sections = subject === 'science'
    ? [section('MCQ · Multiple-choice questions', questions.filter(q => q.kind === 'mcq'), 'mcq'),
       section('OEQ · Answering techniques', questions.filter(q => q.kind !== 'mcq'), 'oeq')]
    : [section('Maths · Topic review', questions, 'math')];
  // Keep every supported correction in the email and question details. Put the
  // highest mark losses first on the single-page cover, preserving paper order on ties.
  const concepts = subject !== 'science' ? [] : done
    .filter(q => q.result.concept && q.result.score < (q.result.outOf || q.marks))
    .sort((a, b) => (b.result.outOf - b.result.score) - (a.result.outOf - a.result.score))
    .map(q => ({ ref: scanRef(q), kind: q.kind === 'mcq' ? 'MCQ' : 'OEQ', note: q.result.concept }));
  return { done: done.length, count: questions.length, pending, notes: notes.join(' '), sections, concepts };
});
