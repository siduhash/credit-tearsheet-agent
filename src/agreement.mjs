// Node entry point for parsing an EDGAR credit agreement (HTML). The parsing itself lives in parse.mjs,
// which the browser app shares; this file adds the cheerio-based HTML reader.
import { htmlToLines } from './html-node.mjs';
import { parseLines } from './parse.mjs';

export * from './parse.mjs';
export { htmlToLines };

/** Full parse of an HTML agreement: { text, cover, sections, definitions }. */
export function parseAgreement(html) {
  return parseLines(htmlToLines(html));
}
