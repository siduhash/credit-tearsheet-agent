#!/usr/bin/env node
// Run the extraction for one model over the agreements, then verify quotes and route each answer.
//   node src/run.mjs --model anthropic                 (needs LLM_API_KEY; endpoint from config/models.json)
//   node src/run.mjs --model anthropic --dry-run       (no API calls: prints token and cost estimates)
//   node src/run.mjs --model anthropic --agreements sinclair_2025
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAgreements, loadParsed } from './cli.mjs';
import { buildPacks, renderPack } from './packs.mjs';
import { route, verifyQuote } from './verify.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, []),
);
const cfg = JSON.parse(readFileSync(join(ROOT, 'config', 'models.json'), 'utf8'));
const model = cfg.models.find((m) => m.label === args.model);
if (!model) { console.error(`--model must be one of: ${cfg.models.map((m) => m.label).join(', ')}`); process.exit(1); }
const dry = Boolean(args['dry-run']);
const schema = JSON.parse(readFileSync(join(ROOT, 'schema', 'fields.json'), 'utf8'));
const system = readFileSync(join(ROOT, 'prompts', 'extract_group.md'), 'utf8');
const wanted = args.agreements ? String(args.agreements).split(',') : null;
const agreements = loadAgreements().filter((a) => !wanted || wanted.includes(a.slug));
const OUTPUT_TOKENS_PER_FIELD = 160; // estimate used only for dry-run costs
const MAX_ATTEMPTS = 3;
const ANSWER_SCHEMA = {
  type: 'object',
  properties: {
    fields: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          field_id: { type: 'string' },
          found: { type: 'boolean' },
          value: { type: 'string' },
          section: { type: 'string' },
          quote: { type: 'string' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          note: { type: 'string' },
        },
        required: ['field_id', 'found', 'value', 'section', 'quote', 'confidence', 'note'],
        additionalProperties: false,
      },
    },
  },
  required: ['fields'],
  additionalProperties: false,
};

function parseJson(text) {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  return JSON.parse(t.slice(start, end + 1));
}

async function callModel(user) {
  const key = process.env.LLM_API_KEY;
  if (!key) throw new Error('Set LLM_API_KEY (or use --dry-run).');
  const body = {
    model: model.model_id,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    response_format: { type: 'json_schema', json_schema: { name: 'tearsheet_fields', strict: true, schema: ANSWER_SCHEMA } },
    max_tokens: model.max_tokens ?? cfg.defaults?.max_tokens ?? 20000,
  };
  if (model.temperature != null) body.temperature = model.temperature;
  const effort = model.reasoning_effort ?? cfg.defaults?.reasoning_effort;
  if (effort) body.reasoning = { effort, exclude: true };
  if (cfg.endpoint.includes('openrouter')) body.usage = { include: true };
  const t0 = Date.now();
  const res = await fetch(`${cfg.endpoint}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(600000),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  return { text: data.choices?.[0]?.message?.content ?? '', usage: data.usage ?? {}, ms: Date.now() - t0 };
}

const totals = { inTok: 0, outTok: 0, cost: 0, calls: 0, retries: 0 };
for (const a of agreements) {
  const doc = loadParsed(a.slug);
  const packs = buildPacks(doc, schema);
  const dir = join(ROOT, 'runs', model.label, a.slug);
  mkdirSync(dir, { recursive: true });
  const answers = [];
  const results = new Map();
  const wantedGroups = args.groups ? String(args.groups).split(',') : null;
  const todo = packs.filter((p) => !wantedGroups || wantedGroups.includes(p.group));
  const conc = Number(args.concurrency || 3);
  const runPack = async (p) => {
    const user = renderPack(p, a);
    if (dry) {
      const inTok = Math.round((system.length + user.length) / 4);
      const outTok = OUTPUT_TOKENS_PER_FIELD * p.fields.length;
      totals.inTok += inTok; totals.outTok += outTok; totals.calls += 1;
      return;
    }
    const attempts = [];
    let parsed = null;
    for (let i = 0; i < MAX_ATTEMPTS && !parsed; i++) {
      let r;
      try { r = await callModel(user); } catch (e) {
        attempts.push({ ms: 0, usage: {}, error: e.message });
        totals.retries += 1;
        if (/HTTP (429|402)/.test(e.message)) await new Promise((res) => setTimeout(res, 30000 * (i + 1))); // rate limit or credit reservation: back off
        continue;
      }
      attempts.push({ ms: r.ms, usage: r.usage });
      totals.inTok += r.usage.prompt_tokens ?? 0;
      totals.outTok += r.usage.completion_tokens ?? 0;
      totals.cost += r.usage.cost ?? 0;
      totals.calls += 1;
      try {
        const j = parseJson(r.text);
        const ids = new Set((j.fields ?? []).map((f) => f.field_id));
        if (p.fields.every((f) => ids.has(f.id))) parsed = j;
        else attempts.at(-1).error = 'missing fields';
      } catch (e) {
        attempts.at(-1).error = `invalid JSON: ${e.message}`;
      }
      if (!parsed) totals.retries += 1;
      attempts.at(-1).raw = r.text;
    }
    writeFileSync(join(dir, `${p.group}.json`), JSON.stringify({ group: p.group, model: model.model_id, ran_at: new Date().toISOString(), attempts, parsed }, null, 2));
    results.set(p.group, parsed);
    console.log(`${model.label} ${a.slug} ${p.group}: ${attempts.length} call(s), ${attempts.reduce((s, x) => s + x.ms, 0)} ms${parsed ? '' : ' (no valid response)'}`);
  };
  // Small worker pool so a model's packs run a few at a time.
  const queue = [...todo];
  await Promise.all(Array.from({ length: Math.min(conc, queue.length) }, async () => {
    while (queue.length) {
      const p = queue.shift();
      try { await runPack(p); } catch (e) { console.error(`${model.label} ${a.slug} ${p.group}: ${e.message}`); }
    }
  }));
  // Assemble answers from every group file on disk, so a re-run of one failed group (--groups G) completes the set.
  const groupFile = (g) => join(dir, `${g}.json`);
  const haveAll = packs.every((p) => existsSync(groupFile(p.group)));
  for (const p of haveAll ? packs : todo) {
    const parsed = results.get(p.group) ?? (existsSync(groupFile(p.group)) ? JSON.parse(readFileSync(groupFile(p.group), 'utf8')).parsed : null);
    for (const f of p.fields) {
      const ans = parsed?.fields.find((x) => x.field_id === f.id) ?? { field_id: f.id, found: false, value: '', section: '', quote: '', confidence: 'low', note: 'no valid response' };
      const check = verifyQuote(doc, ans);
      answers.push({ ...ans, check, route: route(ans, check) });
    }
  }
  if (!dry && haveAll) {
    writeFileSync(join(dir, 'answers.json'), JSON.stringify({ agreement: a.slug, model: model.model_id, provider: model.provider, answers }, null, 2));
    const auto = answers.filter((x) => x.route === 'auto').length;
    const verified = answers.filter((x) => x.check.status === 'verified').length;
    console.log(`${a.slug}: ${answers.length} fields, ${verified} quotes verified in the cited section, ${auto} auto-accepted, ${answers.length - auto} sent to review`);
  }
}
const price = (tok, perM) => (perM == null ? null : (tok / 1e6) * perM);
const estCost = price(totals.inTok, model.price_in_per_m) != null && price(totals.outTok, model.price_out_per_m) != null
  ? price(totals.inTok, model.price_in_per_m) + price(totals.outTok, model.price_out_per_m)
  : null;
console.log(JSON.stringify({
  model: model.label,
  mode: dry ? 'dry-run estimate' : 'actual',
  calls: totals.calls,
  retries: totals.retries,
  input_tokens: totals.inTok,
  output_tokens: totals.outTok,
  cost_usd: dry ? (estCost == null ? 'set prices in config/models.json' : Number(estCost.toFixed(2))) : Number(totals.cost.toFixed(4)),
}, null, 2));
