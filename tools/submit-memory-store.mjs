// An in-memory stand-in for submit-function/functions/store.js, for the tests and the browser
// check: the same calls, nothing kept. `onQueued(id)` stands in for the Firestore trigger.
import { MARKING } from '../submit-function/functions/marker.js';

export function memoryStore({ sender, course, worksheetName, keySource = async () => null, keyPdf = async () => Buffer.from('%PDF-1.4 key'), onQueued = () => {}, now = Date.now } = {}) {
  const items = new Map(), pages = new Map(), marking = new Map(), first = new Map(), final = new Map(), keys = new Map(), spend = new Map(), log = [];
  const copy = (v) => (v === undefined ? undefined : structuredClone(v));
  const rows = (f) => [...items].filter(([, d]) => f(d)).map(([id, d]) => ({ id, data: copy(d) }));
  const write = (id, d) => {
    const before = items.get(id);
    for (const v of Object.values(d)) if (v === undefined) throw new Error('Firestore refuses undefined');
    items.set(id, d);
    if (d.ai && d.ai.state === 'queued' && !(before && before.ai && before.ai.state === 'queued' && before.ai.turn === d.ai.turn)) queueMicrotask(() => onQueued(id));
  };
  const store = {
    sender, course, worksheetName, keySource, keyPdf,
    async get(id) { return items.has(id) ? copy(items.get(id)) : null; },
    async create(id, d) { if (items.has(id)) throw new Error('exists'); write(id, copy(d)); pages.set(id, new Map()); marking.set(id, new Map()); },
    async update(id, d) { write(id, { ...items.get(id), ...copy(d) }); },
    async remove(id) { items.delete(id); pages.delete(id); marking.delete(id); log.push('removed ' + id); },
    async byUid(uid) { return rows((d) => d.uid === uid); },
    async unmarked() { return rows((d) => d.marked === false); },
    async recent(before, limit) { return rows((d) => d.sentAt > 0 && (!before || d.sentAt < before)).sort((a, b) => b.data.sentAt - a.data.sentAt).slice(0, limit); },
    async putPage(id, n, p) { pages.get(id).set(n, p); log.push('page ' + n); },
    async pageNumbers(id) { return [...(pages.get(id) || new Map()).keys()].sort((a, b) => a - b); },
    async pages(id) { return [...pages.get(id)].sort((a, b) => a[0] - b[0]).map(([, p]) => ({ ...p })); },
    async page(id, n) { const p = pages.get(id) && pages.get(id).get(n); return p ? { ...p } : null; },
    async pageSizes(id) { return [...pages.get(id)].sort((a, b) => a[0] - b[0]).map(([n, p]) => ({ n, w: p.w, h: p.h })); },
    async marking(id) { return [...(marking.get(id) || new Map()).values()].sort((a, b) => a.n - b.n).map(copy); },
    async putMarking(id, n, d) { JSON.stringify(d); marking.get(id).set(n, copy(d)); first.set(id + '/' + d.run + '-' + n, copy(d)); },
    async firstMarking(id) { return [...first].filter(([k]) => k.startsWith(id + '/')).map(([, v]) => copy(v)).sort((a, b) => a.run - b.run || a.n - b.n); },
    async keepFinal(id, list) { for (const p of list) final.set(id + '/' + (p.run || 0) + '-' + p.n, copy(p)); },
    async saveMarking(id, rev, list, change, firsts = []) {
      const d = items.get(id);
      if (!d || (d.rev || 0) !== rev) return false;
      for (const p of firsts) { const k = id + '/' + p.run + '-' + p.n; if (!first.has(k)) first.set(k, copy(p)); }
      for (const p of list) marking.get(id).set(p.n, copy(p));
      write(id, { ...d, ...copy(change), rev: rev + 1 });
      return true;
    },
    async claimMarking(id, at) {
      const d = items.get(id);
      if (!d || d.state !== 'sent' || !d.ai || d.ai.state !== 'queued') return null;
      const runs = (d.ai.runs || 0) + 1;
      if (runs > MARKING.runs) { write(id, { ...d, ai: { ...d.ai, state: 'failed', code: 'stopped' } }); return null; }
      write(id, { ...d, ai: { ...d.ai, state: 'marking', startedAt: at, runs } });
      return copy(items.get(id));
    },
    async endMarking(id, run, { state, score, ...more }) {
      const d = items.get(id);
      if (!d || !d.ai || d.ai.run !== run) return;
      write(id, { ...d, ai: { ...d.ai, ...more, state }, ...(score ? { score, edited: false, rev: (d.rev || 0) + 1 } : {}) });
    },
    async requeue(id, run, more = {}) {
      const d = items.get(id);
      if (!d || !d.ai || d.ai.run !== run) return;
      write(id, { ...d, ai: { ...d.ai, ...more, state: 'queued', turn: (d.ai.turn || 0) + 1, at: now() } });
    },
    async selfTestKey() { return null; }, async removeSelfTestKey() {},
    async getKey(id) { return copy(keys.get(id)) || null; },
    async putKey(id, d) { keys.set(id, copy(d)); },
    async spend(day) { return spend.get(day) || 0; },
    async addSpend(day, usd) { spend.set(day, (spend.get(day) || 0) + usd); },
  };
  return { store, items, pages, marking, first, final, keys, spend, log };
}
