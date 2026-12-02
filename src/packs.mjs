// Build one "context pack" per field group: the sections and definitions a model needs for those
// fields, instead of the whole 200-page agreement. Pure functions, so they can run in a workflow step.

const lc = (s) => s.toLowerCase();
const tokens = (s) => lc(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
const isAcronym = (h) => /^[A-Z]{2,6}$/.test(h);

/**
 * Does a hint match a defined term or a section title?
 * - Multi-word hints match when all their words appear in the text ("Incremental Amount" matches
 *   "Incremental Fixed Amount"; "Restricted Payments" matches "Restricted Junior Payments").
 * - Acronyms match as a word ("MFN" matches "MFN Adjustment").
 * - Other single words match only exactly, so "Borrower" doesn't pull in every Borrower-something term.
 */
export function hintMatches(hint, text, { exactSingleWord = true } = {}) {
  const ht = tokens(hint);
  const tt = tokens(text);
  const has = (w) => tt.some((t) => t.startsWith(w)); // prefix, so "prepayment" matches "prepayments"
  if (isAcronym(hint)) return tt.includes(lc(hint));
  if (ht.length === 1) return exactSingleWord ? lc(text).trim() === lc(hint) : has(ht[0]);
  return ht.every(has);
}

function matchDefinitions(doc, hints) {
  const out = [];
  for (const hint of hints) {
    for (const d of doc.definitions) {
      if (hintMatches(hint, d.term) && !out.includes(d)) out.push(d);
    }
  }
  return out;
}

/**
 * Where a defined term does its work: for each section (not already in the pack) that mentions one of
 * the terms, the passages around each mention (merged when they overlap), most mentions first.
 */
function passagesUsing(doc, terms, exclude, radius = 1500) {
  const out = [];
  for (const s of doc.sections) {
    if (exclude.has(s)) continue;
    const low = lc(s.text);
    const spans = [];
    for (const t of terms) {
      const needle = lc(t);
      for (let i = low.indexOf(needle); i !== -1; i = low.indexOf(needle, i + needle.length)) {
        spans.push([Math.max(0, i - radius), Math.min(s.text.length, i + needle.length + radius)]);
      }
    }
    if (!spans.length) continue;
    spans.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const sp of spans) {
      const last = merged[merged.length - 1];
      if (last && sp[0] <= last[1]) last[1] = Math.max(last[1], sp[1]);
      else merged.push([...sp]);
    }
    const text = merged.map(([a, b]) => (a > 0 ? '… ' : '') + s.text.slice(a, b) + (b < s.text.length ? ' …' : '')).join('\n');
    out.push({ section: s, mentions: spans.length, text });
  }
  return out.sort((a, b) => b.mentions - a.mentions);
}

/**
 * @param doc     output of parseAgreement()
 * @param schema  schema/fields.json
 * @param opts    { maxChars: total excerpt budget per pack }
 * @returns array of packs: { group, groupName, fields, excerpts: [{ ref, section, text, truncated }], omitted, chars }
 */
export function buildPacks(doc, schema, opts = {}) {
  const maxChars = opts.maxChars ?? 90000;
  const defSection = doc.sections.find((s) => /defin/i.test(s.title));
  const packs = [];
  for (const [gid, g] of Object.entries(schema.groups)) {
    const fields = schema.fields.filter((f) => f.group === gid);
    const items = [];
    if (g.include_cover_page) items.push({ ref: 'Title page and preamble', section: 'preamble', text: doc.cover });
    const picked = new Set([defSection]);
    for (const s of doc.sections) {
      if (s === defSection) continue;
      if (g.section_title_hints.some((h) => hintMatches(h, s.title, { exactSingleWord: false }))) {
        items.push({ ref: `Section ${s.label} (${s.title})`, section: s.label, text: s.text });
        picked.add(s);
      }
    }
    const defs = matchDefinitions(doc, g.definition_hints);
    for (const d of defs) {
      items.push({ ref: `Definition of “${d.term}” (Section ${d.section})`, section: d.section, term: d.term, text: d.text });
    }
    // Then the sections where the group's key defined terms are used, up to a few, as an analyst would
    // follow a defined term to the covenants that rely on it.
    const usageTerms = (g.usage_terms || []).flatMap((h) => doc.definitions.filter((d) => hintMatches(h, d.term)).map((d) => d.term));
    for (const u of passagesUsing(doc, usageTerms, picked).slice(0, g.usage_sections ?? 6)) {
      items.push({ ref: `Section ${u.section.label} (${u.section.title}), passages mentioning ${usageTerms.map((t) => `“${t}”`).join(', ')}`, section: u.section.label, text: u.text });
      picked.add(u.section);
    }
    // Fit the budget: keep items in priority order, truncate the one that overflows, list the rest as omitted.
    const excerpts = [];
    const omitted = [];
    let used = 0;
    for (const it of items) {
      const room = maxChars - used;
      if (room <= 2000) { omitted.push(it.ref); continue; }
      if (it.text.length <= room) {
        excerpts.push({ ...it, truncated: false });
        used += it.text.length;
      } else {
        excerpts.push({ ...it, text: `${it.text.slice(0, room)} […excerpt truncated…]`, truncated: true });
        used += room;
      }
    }
    packs.push({ group: gid, groupName: g.name, fields, excerpts, omitted, chars: used });
  }
  return packs;
}

/** Render a pack as the user message for the extraction prompt. */
export function renderPack(pack, meta) {
  const fieldLines = pack.fields
    .map((f) => `- ${f.id} ${f.label}: ${f.capture} Format: ${f.format}${f.na_allowed ? ' Use found=false if the agreement has no such term.' : ''}`)
    .join('\n');
  const excerptText = pack.excerpts.map((e) => `[${e.ref}]\n${e.text}`).join('\n\n');
  const omitted = pack.omitted.length ? `\n\nNot included because of length: ${pack.omitted.join('; ')}.` : '';
  return [
    `AGREEMENT: ${meta.company}, ${meta.document} dated ${meta.dated}`,
    `FIELD GROUP ${pack.group}: ${pack.groupName}`,
    '',
    'FIELDS TO FILL:',
    fieldLines,
    '',
    'EXCERPTS FROM THE AGREEMENT:',
    excerptText + omitted,
  ].join('\n');
}
