// POST /api/extract { model, group, input }: one field group through the model, with the fixed extraction
// prompt and JSON schema. The browser builds `input` (the field list and the agreement excerpts for the
// group) with the same pack builder the evaluation used, then checks every quote itself.
import { env, MODELS, SCHEMA, SYSTEM_PROMPT } from '../server/config.mjs';
import { HttpError, clientIp, handler, jsonBody, rateLimit, sendJson } from '../server/http.mjs';
import { callModel, hasAllFields, parseJson } from '../src/llm.mjs';

const MAX_INPUT = 130_000; // characters; packs are capped at 90,000 characters of excerpts
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default handler(async (req, res) => {
  const body = await jsonBody(req);
  const model = MODELS.models.find((m) => m.label === body.model);
  if (!model) throw new HttpError(400, 'bad_model', `model must be one of: ${MODELS.models.map((m) => m.label).join(', ')}.`);
  const group = SCHEMA.groups[body.group] ? body.group : null;
  if (!group) throw new HttpError(400, 'bad_group', 'Unknown field group.');
  const input = typeof body.input === 'string' ? body.input : '';
  if (input.length < 200 || input.length > MAX_INPUT) throw new HttpError(400, 'bad_input', `input must be 200 to ${MAX_INPUT} characters.`);
  if (!input.includes(`FIELD GROUP ${group}:`)) throw new HttpError(400, 'bad_input', 'input does not match the field group.');
  const key = env.llmKey();
  if (!key) throw new HttpError(503, 'not_configured', 'Live extraction is not configured on this server (set OPENROUTER_API_KEY).');
  rateLimit(`extract:${clientIp(req)}`, 70, 60 * 60_000); // about ten agreements an hour per visitor
  rateLimit('extract:all', 700, 60 * 60_000);

  const ids = SCHEMA.fields.filter((f) => f.group === group).map((f) => f.id);
  const attempts = [];
  const t0 = Date.now();
  for (let i = 0; i < 3; i++) {
    let r;
    try {
      r = await callModel({ model, cfg: MODELS, system: SYSTEM_PROMPT, user: input, key, timeoutMs: 240_000,
        headers: { 'HTTP-Referer': 'https://github.com/siduhash/credit-tearsheet-agent', 'X-Title': 'Tearsheet Agent' } });
    } catch (e) {
      attempts.push({ ms: 0, error: e.message.slice(0, 200) });
      const retryable = e.status === 429 || e.status === 402 || e.status >= 500 || e.name === 'TimeoutError';
      if (!retryable || Date.now() - t0 > 150_000) break;
      await sleep(4000 * (i + 1));
      continue;
    }
    const usage = { inputTokens: r.usage.prompt_tokens ?? 0, outputTokens: r.usage.completion_tokens ?? 0, cost: r.usage.cost ?? null };
    let parsed = null;
    try { parsed = parseJson(r.text); } catch { /* retried below */ }
    if (parsed && hasAllFields(parsed, ids)) {
      attempts.push({ ms: r.ms, ...usage });
      const fields = ids.map((id) => parsed.fields.find((f) => f.field_id === id));
      return sendJson(res, 200, { group, model: model.label, modelId: model.model_id, fields, attempts, ms: Date.now() - t0 });
    }
    attempts.push({ ms: r.ms, ...usage, error: parsed ? 'missing fields' : 'invalid JSON' });
    if (Date.now() - t0 > 150_000) break;
  }
  throw Object.assign(new HttpError(502, 'model_failed', `The model did not return a valid answer for this group (${attempts.length} attempts).`), { attempts });
}, { methods: ['POST'] });
