// Build one "context pack" per field group: the sections and definitions a model needs for those
// fields, instead of the whole 200-page agreement. Pure functions, so they can run in a workflow step.

const lc = (s) => s.toLowerCase();

function matchDefinitions(doc, hints) {
  const out = [];
  for (const hint of hints) {
    const h = lc(hint);
    for (const d of doc.definitions) {
      const t = lc(d.term);
      const hit = t === h || (h.length >= 6 && t.includes(h));
      if (hit && !out.includes(d)) out.push(d);
    }
  }
  return out;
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
    for (const s of doc.sections) {
      if (s === defSection) continue;
      if (g.section_title_hints.some((h) => lc(s.title).includes(lc(h)))) {
        items.push({ ref: `Section ${s.label} (${s.title})`, section: s.label, text: s.text });
      }
    }
    for (const d of matchDefinitions(doc, g.definition_hints)) {
      items.push({ ref: `Definition of “${d.term}” (Section ${d.section})`, section: d.section, term: d.term, text: d.text });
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
