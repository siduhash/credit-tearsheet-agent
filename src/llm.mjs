// One extraction call to an OpenAI-compatible chat endpoint (OpenRouter), shared by the CLI runner
// (src/run.mjs) and the web API (api/extract.js). Strict JSON schema output, one object per field.

export const ANSWER_SCHEMA = {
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

/** Parse a model's JSON answer, tolerating code fences or text around the object. */
export function parseJson(text) {
  const t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  return JSON.parse(t.slice(start, end + 1));
}

/** The request body for one field group. model is an entry of config/models.json. */
export function buildBody(model, cfg, system, user) {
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
  return body;
}

/** POST the request. Returns { text, usage, ms }; throws Error('HTTP <status>: …') on a non-2xx answer. */
export async function callModel({ model, cfg, system, user, key, timeoutMs = 600000, headers = {} }) {
  const t0 = Date.now();
  const res = await fetch(`${cfg.endpoint}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(buildBody(model, cfg, system, user)),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return { text: data.choices?.[0]?.message?.content ?? '', usage: data.usage ?? {}, ms: Date.now() - t0 };
}

/** True when the parsed answer has an entry for every field id. */
export function hasAllFields(parsed, ids) {
  const got = new Set((parsed?.fields ?? []).map((f) => f.field_id));
  return ids.every((id) => got.has(id));
}
