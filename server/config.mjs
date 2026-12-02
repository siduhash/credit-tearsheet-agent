// Server-side configuration: model list, field schema and the extraction prompt (read once per instance).
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

export const MODELS = JSON.parse(read('../config/models.json'));
export const SCHEMA = JSON.parse(read('../schema/fields.json'));
export const SYSTEM_PROMPT = read('../prompts/extract_group.md');

export const env = {
  secUserAgent: () => process.env.SEC_USER_AGENT || '',
  llmKey: () => process.env.OPENROUTER_API_KEY || process.env.LLM_API_KEY || '',
};
