// HTML -> lines with a DOM (the browser's DOMParser, or any implementation passed in). Same steps as
// html-node.mjs, so an EDGAR exhibit parses the same way in the browser as in the evaluation.
import { textToLines } from './parse.mjs';

const BLOCK = 'p,div,li,h1,h2,h3,h4,h5,h6,tr,table,center,blockquote,pre';

export function htmlToLinesDom(html, DOMParserImpl = globalThis.DOMParser) {
  const doc = new DOMParserImpl().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style').forEach((n) => n.remove());
  doc.querySelectorAll('br').forEach((n) => n.replaceWith(doc.createTextNode('\n')));
  doc.querySelectorAll('td,th').forEach((n) => n.append(doc.createTextNode(' | ')));
  doc.querySelectorAll(BLOCK).forEach((n) => n.append(doc.createTextNode('\n')));
  return textToLines(doc.documentElement ? doc.documentElement.textContent || '' : '');
}
