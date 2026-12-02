// Build demo/data/ for the demo page: each agreement's sections (to show the source clause), the exact
// model input for each field group (for live runs), and each model's recorded run (for replays).
//
//   node scripts/build_demo_data.mjs            recorded runs labelled A, B, C (while grading is blind)
//   node scripts/build_demo_data.mjs --reveal   recorded runs named, with cost and time
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAgreements, loadParsed } from '../src/cli.mjs';
import { buildPacks, renderPack } from '../src/packs.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const reveal = process.argv.includes('--reveal');
const schema = JSON.parse(readFileSync(join(ROOT, 'schema', 'fields.json'), 'utf8'));
const models = JSON.parse(readFileSync(join(ROOT, 'config', 'models.json'), 'utf8')).models;
const system = readFileSync(join(ROOT, 'prompts', 'extract_group.md'), 'utf8');
const out = join(ROOT, 'demo', 'data');
mkdirSync(out, { recursive: true });

const NAMES = { anthropic: ['Claude Sonnet 5.5', 'Anthropic'], openai: ['GPT-6.2 Sol', 'OpenAI'], google: ['Gemini 4 Neon', 'Google'] };

// Run keys and labels. Blind: a random order, labelled A, B, C, with the key kept out of the page.
const labels = models.map((m) => m.label);
const order = reveal ? labels : [...labels];
if (!reveal) for (let i = order.length - 1; i > 0; i--) { const j = randomInt(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
const runs = order.map((label, i) => {
  if (reveal) return { label, key: label, name: NAMES[label][0], sub: `${NAMES[label][1]}, recorded` };
  const letter = String.fromCharCode(65 + i);
  return { label, key: `run-${letter.toLowerCase()}`, name: `Recorded run ${letter}`, sub: 'model named after grading' };
});
if (!reveal) writeFileSync(join(ROOT, 'demo', '.blind_runs.json'), JSON.stringify(Object.fromEntries(runs.map((r) => [r.key, r.label])), null, 2));

const index = [];
for (const a of loadAgreements()) {
  const doc = loadParsed(a.slug);
  const packs = buildPacks(doc, schema);
  const recorded = {};
  for (const r of runs) {
    const dir = join(ROOT, 'runs', r.label, a.slug);
    if (!existsSync(join(dir, 'answers.json'))) throw new Error(`missing run: ${dir}`);
    const run = JSON.parse(readFileSync(join(dir, 'answers.json'), 'utf8'));
    const groups = {};
    let cost = 0;
    for (const p of packs) {
      const g = JSON.parse(readFileSync(join(dir, `${p.group}.json`), 'utf8'));
      const ok = g.attempts.filter((x) => !x.error);
      // ms: the attempt whose answer was used (paces the replay); msAll: every attempt that got a response.
      groups[p.group] = { ms: ok.length ? ok[ok.length - 1].ms || 0 : 0, msAll: ok.reduce((s, x) => s + (x.ms || 0), 0) };
      cost += g.attempts.reduce((s, x) => s + ((x.usage && x.usage.cost) || 0), 0);
    }
    recorded[r.key] = {
      groups,
      ...(reveal ? { model: models.find((m) => m.label === r.label).model_id, cost: Number(cost.toFixed(4)) } : {}),
      answers: run.answers.map((x) => ({
        id: x.field_id, found: x.found, value: x.value, section: x.section, quote: x.quote,
        confidence: x.confidence, note: x.note, check: x.check.status, where: x.check.where ?? null, route: x.route,
      })),
    };
  }
  const data = {
    slug: a.slug, company: a.company, document: a.document, dated: a.dated, agent: a.agent, structure: a.structure, url: a.edgar_url,
    stats: { chars: doc.text.length, definitions: doc.definitions.length, packChars: packs.reduce((s, p) => s + p.chars, 0) },
    preBody: doc.sections.length ? doc.text.slice(0, doc.sections[0].start) : '',
    sections: doc.sections.map((s) => ({ label: s.label, title: s.title, text: s.text })),
    packs: packs.map((p) => ({ group: p.group, fields: p.fields.map((f) => f.id), input: renderPack(p, a) })),
    recorded,
  };
  const json = JSON.stringify(data);
  writeFileSync(join(out, `${a.slug}.json`), json);
  const short = a.slug.split('_')[0].replace(/^./, (c) => c.toUpperCase());
  index.push({ slug: a.slug, short, company: a.company, document: a.document, dated: a.dated, bytes: Buffer.byteLength(json) });
  console.log(`${a.slug}: ${(Buffer.byteLength(json) / 1e6).toFixed(2)} MB`);
}
const fields = schema.fields.map((f) => ({ id: f.id, group: f.group, label: f.label }));
const groups = Object.fromEntries(Object.entries(schema.groups).map(([k, g]) => [k, g.name.replace(/\s*\(stretch\)\s*$/i, '')]));
writeFileSync(join(out, 'meta.json'), JSON.stringify({
  blind: !reveal, runs: runs.map(({ key, name, sub }) => ({ key, name, sub })), agreements: index, fields, groups, system,
}));
console.log(`meta.json written (${reveal ? 'models named' : 'blind: runs labelled A, B, C'})`);
