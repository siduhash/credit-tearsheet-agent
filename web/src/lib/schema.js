// The field schema and model list, shared with the server and the evaluation.
import schema from '../../../schema/fields.json';
import modelsCfg from '../../../config/models.json';

export const SCHEMA = schema;
export const FIELDS = schema.fields;
export const FIELD = Object.fromEntries(schema.fields.map((f) => [f.id, f]));
export const GROUPS = Object.entries(schema.groups).map(([id, g]) => ({
  id,
  name: g.name.replace(/\s*\(stretch\)\s*$/i, ''),
  stretch: /stretch/i.test(g.name),
  fields: schema.fields.filter((f) => f.group === id).map((f) => f.id),
}));
export const MODELS = modelsCfg.models.map((m) => ({ id: m.label, name: m.name, provider: m.provider, modelId: m.model_id, priceIn: m.price_in_per_m, priceOut: m.price_out_per_m }));
export const MODEL = Object.fromEntries(MODELS.map((m) => [m.id, m]));
export const DEFAULT_MODEL = modelsCfg.default_model;
