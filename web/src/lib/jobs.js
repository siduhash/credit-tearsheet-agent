// The agent's pipeline in the browser: read the document, build one excerpt pack per field group,
// send the packs to the model (through /api/extract), then check every quote against the agreement
// and route each field to auto-accept or a person.
import { buildPacks, renderPack } from '../../../src/packs.mjs';
import { route, verifyQuote } from '../../../src/verify.mjs';
import { api } from './api.js';
import { prettyName } from './format.js';
import { parseFile, parseHtml } from './parse.js';
import { FIELD, GROUPS, SCHEMA } from './schema.js';
import { load, newId, save } from './store.js';

const running = new Map(); // id -> AbortController

export const isRunning = (id) => running.has(id);
export function cancel(id) { running.get(id)?.abort(); }

function fresh({ title, source, meta, model }) {
  const now = new Date().toISOString();
  return { id: newId(), createdAt: now, updatedAt: now, title, source, meta, model, status: 'reading', stage: 'Starting', doc: null, groups: {}, answers: {}, review: {} };
}

/** Start from a document the EDGAR search found. Returns the new analysis id at once; work continues in the background. */
export function startFromEdgar({ entity: raw, candidate, search, candidates, laterAmendments, model }) {
  const entity = { ...raw, name: prettyName(raw.name) };
  const a = fresh({
    title: entity.name,
    model,
    meta: { company: entity.name, document: candidate.title || 'Credit agreement', dated: candidate.dated || candidate.filed },
    source: {
      type: 'edgar', key: candidate.url, url: candidate.url, cik: entity.cik, entity: entity.name, filed: candidate.filed, form: candidate.form,
      exhibit: candidate.exhibit, title: candidate.title, dated: candidate.dated, agent: candidate.agent, search, candidates, laterAmendments,
    },
  });
  save(a, { now: true });
  (async () => {
    try {
      a.stage = 'Downloading the agreement from SEC EDGAR';
      save(a);
      const html = await api.document(candidate.url);
      a.stage = 'Finding sections and defined terms';
      save(a);
      await new Promise((r) => setTimeout(r, 20));
      a.doc = parseHtml(html);
      await extract(a);
    } catch (e) { fail(a, e); }
  })();
  return a.id;
}

/** Start from an uploaded file. */
export function startFromUpload(file, model) {
  const base = file.name.replace(/\.[a-z0-9]+$/i, '');
  const a = fresh({
    title: base, model,
    meta: { company: base, document: 'Credit agreement', dated: 'date not stated' },
    source: { type: 'upload', key: `${file.name}:${file.size}:${file.lastModified}`, fileName: file.name, fileSize: file.size },
  });
  save(a, { now: true });
  (async () => {
    try {
      const { kind, doc } = await parseFile(file, (msg) => { a.stage = msg; save(a); });
      a.source.fileKind = kind;
      a.doc = doc;
      if (doc.title?.title) a.meta.document = doc.title.title;
      if (doc.title?.dated) a.meta.dated = doc.title.dated;
      if (doc.stats.sections < 12) {
        a.status = 'needs-confirm';
        a.stage = `Only ${doc.stats.sections} numbered sections found. This may not be a credit agreement.`;
        save(a, { now: true });
        return;
      }
      await extract(a);
    } catch (e) { fail(a, e); }
  })();
  return a.id;
}

function fail(a, e) {
  if (e?.name === 'AbortError') return;
  a.status = 'failed';
  a.error = e?.message || 'Something went wrong.';
  save(a, { now: true });
}

/** Run (or re-run) the extraction on an analysis whose document is parsed. groups: only these group ids. */
export async function extract(a, { model = a.model, groups = null } = {}) {
  const ctrl = new AbortController();
  running.set(a.id, ctrl);
  a.model = model;
  a.status = 'extracting';
  a.error = null;
  a.stage = 'Extracting fields';
  const doc = a.doc;
  const packs = buildPacks(doc, SCHEMA);
  const todo = packs.filter((p) => !groups || groups.includes(p.group));
  if (!groups) { a.answers = {}; a.review = {}; a.groups = {}; a.startedAt = new Date().toISOString(); }
  for (const p of todo) {
    a.groups[p.group] = {
      state: 'waiting', chars: p.chars, excerpts: p.excerpts.length, truncated: p.excerpts.some((e) => e.truncated), omitted: p.omitted.length,
    };
    for (const f of p.fields) delete a.answers[f.id];
  }
  save(a);
  const verifyDoc = doc;
  const runOne = async (p) => {
    const g = a.groups[p.group];
    g.state = 'running';
    g.startedAt = Date.now();
    save(a);
    try {
      const r = await api.extract({ model, group: p.group, input: renderPack(p, a.meta) }, ctrl.signal);
      for (const ans of r.fields) {
        const check = verifyQuote(verifyDoc, ans);
        a.answers[ans.field_id] = {
          found: ans.found, value: ans.value, section: ans.section, quote: ans.quote, confidence: ans.confidence, note: ans.note,
          check: check.status, where: check.where || null, route: route(ans, check),
        };
      }
      Object.assign(g, {
        state: 'done', ms: r.ms, attempts: r.attempts.length,
        inputTokens: r.attempts.reduce((s, x) => s + (x.inputTokens || 0), 0),
        outputTokens: r.attempts.reduce((s, x) => s + (x.outputTokens || 0), 0),
        cost: r.attempts.reduce((s, x) => s + (x.cost || 0), 0),
      });
    } catch (e) {
      if (e.name === 'AbortError') { g.state = 'stopped'; return; }
      Object.assign(g, { state: 'failed', error: e.message, ms: Date.now() - g.startedAt });
      for (const f of p.fields) a.answers[f.id] = { failed: true, found: false, value: '', section: '', quote: '', confidence: 'low', note: e.message, check: 'no_answer', route: 'review' };
    }
    save(a);
  };
  const queue = [...todo];
  await Promise.all(Array.from({ length: Math.min(7, queue.length) }, async () => { while (queue.length) await runOne(queue.shift()); }));
  running.delete(a.id);
  const states = Object.values(a.groups).map((g) => g.state);
  a.finishedAt = new Date().toISOString();
  if (states.includes('stopped')) { a.status = 'stopped'; a.stage = 'Stopped'; }
  else if (states.every((s) => s === 'failed')) { a.status = 'failed'; a.error = a.groups[todo[0].group]?.error || 'Extraction failed.'; }
  else { a.status = 'done'; a.stage = 'Done'; }
  const borrower = a.answers.A1;
  if (borrower?.found && borrower.value && a.source.type === 'upload') a.title = borrower.value.split(';')[0].trim();
  save(a, { now: true });
}

export async function confirmAndRun(id) {
  const a = await load(id);
  if (a?.doc) extract(a);
}
export async function rerun(id, model) {
  const a = await load(id);
  if (a?.doc && !running.has(id)) extract(a, { model });
}
export async function retryFailed(id) {
  const a = await load(id);
  if (!a?.doc || running.has(id)) return;
  const groups = GROUPS.filter((g) => ['failed', 'stopped'].includes(a.groups[g.id]?.state) || g.fields.some((f) => !a.answers[f])).map((g) => g.id);
  if (groups.length) extract(a, { model: a.model, groups });
}

/** Record a reviewer decision on one field. */
export async function review(id, fid, status, value) {
  const a = await load(id);
  if (!a) return;
  if (status === 'reset') delete a.review[fid];
  else a.review[fid] = { status, ...(status === 'edited' ? { value } : {}), at: new Date().toISOString() };
  save(a, { now: true });
}
export const fieldLabel = (fid) => FIELD[fid]?.label || fid;
