// Analyses live in this browser (IndexedDB): the parsed agreement, the model's answers and your review.
// An in-memory copy drives the UI; writes to disk are batched while a run is in progress.
import { createStore, del, get, keys, set } from 'idb-keyval';
import { parseDefinitions } from '../../../src/parse.mjs';
import { FIELDS } from './schema.js';

let full = null;
let index = null;
try {
  full = createStore('tearsheet-agent-analyses', 'analyses');
  index = createStore('tearsheet-agent-index', 'index');
} catch { /* storage unavailable: keep everything in memory */ }

const mem = new Map();
const subs = new Set();
const timers = new Map();

export function subscribe(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}
const emit = (id) => { for (const fn of subs) fn(id); };

export const newId = () => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** Field status after the model and the reviewer: auto | review | absent | approved | edited | rejected | failed | pending. */
export function fieldStatus(a, fid) {
  const r = a.review?.[fid];
  if (r) return r.status;
  const x = a.answers?.[fid];
  if (!x) return 'pending';
  if (x.failed) return 'failed';
  if (!x.found) return 'absent';
  return x.route === 'auto' ? 'auto' : 'review';
}
export const finalValue = (a, fid) => {
  const r = a.review?.[fid];
  if (r?.status === 'edited') return r.value;
  if (r?.status === 'rejected') return '';
  const x = a.answers?.[fid];
  return x && x.found && !x.failed ? x.value : '';
};

export function counts(a) {
  const c = { auto: 0, review: 0, absent: 0, approved: 0, edited: 0, rejected: 0, failed: 0, pending: 0, total: FIELDS.length };
  for (const f of FIELDS) c[fieldStatus(a, f.id)] += 1;
  c.open = c.review + c.absent + c.failed;
  c.done = c.auto + c.approved + c.edited + c.rejected;
  return c;
}

function summary(a) {
  return {
    id: a.id, title: a.title, company: a.meta?.company, document: a.meta?.document, dated: a.meta?.dated,
    source: a.source?.type, model: a.model, status: a.status, counts: counts(a), createdAt: a.createdAt, updatedAt: a.updatedAt,
  };
}

/** Drop what can be rebuilt (section texts, definitions) before writing to disk. */
function toDisk(a) {
  if (!a.doc) return a;
  const { sections, definitions, text, ...rest } = a.doc;
  return { ...a, doc: { ...rest, text, sections: sections.map(({ text: t, ...s }) => s) } };
}
function fromDisk(a) {
  if (!a?.doc?.text || !a.doc.sections) return a;
  const text = a.doc.text;
  const sections = a.doc.sections.map((s) => ({ ...s, text: text.slice(s.start, s.end).trim() }));
  const defSection = sections.find((s) => /defin/i.test(s.title)) || sections[0];
  return { ...a, doc: { ...a.doc, sections, definitions: parseDefinitions(defSection) } };
}

async function persist(id) {
  const a = mem.get(id);
  if (!a || !full) return;
  try {
    await set(id, toDisk(a), full);
    await set(id, summary(a), index);
  } catch { /* quota or private mode: the analysis stays in memory for this session */ }
}

export function save(a, { now = false } = {}) {
  a.updatedAt = new Date().toISOString();
  mem.set(a.id, a);
  emit(a.id);
  clearTimeout(timers.get(a.id));
  if (now) persist(a.id);
  else timers.set(a.id, setTimeout(() => persist(a.id), 600));
}

export async function load(id) {
  if (mem.has(id)) return mem.get(id);
  if (!full) return null;
  try {
    const a = fromDisk(await get(id, full));
    if (a) mem.set(id, a);
    return a || null;
  } catch { return null; }
}

export async function list() {
  const out = new Map();
  if (index) {
    try {
      for (const k of await keys(index)) {
        const s = await get(k, index);
        if (s) out.set(k, s);
      }
    } catch { /* ignore */ }
  }
  for (const a of mem.values()) out.set(a.id, summary(a));
  return [...out.values()].sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)));
}

export async function remove(id) {
  mem.delete(id);
  if (full) { try { await del(id, full); await del(id, index); } catch { /* ignore */ } }
  emit(id);
}

/** An earlier finished analysis of the same document with the same model, if any. */
export async function findExisting(sourceKey, model) {
  for (const s of await list()) {
    if (s.model !== model || s.status !== 'done') continue;
    const a = await load(s.id);
    if (a?.source?.key === sourceKey) return a;
  }
  return null;
}
