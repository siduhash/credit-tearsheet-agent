// GET /api/status: what this deployment can do (EDGAR lookups, live extraction) and which models it offers.
import { env, MODELS } from '../server/config.mjs';
import { handler, sendJson } from '../server/http.mjs';

export default handler(async (req, res) => {
  sendJson(res, 200, {
    edgar: Boolean(env.secUserAgent()),
    extraction: Boolean(env.llmKey()),
    defaultModel: MODELS.default_model,
    models: MODELS.models.map((m) => ({
      id: m.label, name: m.name, provider: m.provider, modelId: m.model_id, priceIn: m.price_in_per_m, priceOut: m.price_out_per_m,
    })),
  }, 'public, max-age=60');
});
