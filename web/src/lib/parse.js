// Turn a document (EDGAR HTML, an uploaded PDF, HTML or text file) into the parsed agreement the
// extraction works from: numbered sections, defined terms, the title page. Same parser as the evaluation.
import { describeExhibit, headText } from '../../../src/exhibit.mjs';
import { htmlToLinesDom } from '../../../src/html-dom.mjs';
import { flatten, parseLines, textToLines } from '../../../src/parse.mjs';

function finish(lines, extra = {}) {
  const parsed = parseLines(lines);
  const preBody = parsed.sections.length ? parsed.text.slice(0, parsed.sections[0].start) : parsed.text.slice(0, 20000);
  // Page of each section, when we know where the lines fall (PDF uploads).
  if (extra.linePages) {
    const { lineStarts } = flatten(lines);
    for (const s of parsed.sections) {
      let lo = 0;
      let hi = lineStarts.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= s.start) lo = mid; else hi = mid - 1; }
      s.page = extra.linePages[lo];
    }
  }
  const title = describeExhibit(parsed.text.slice(0, 20000));
  return {
    text: parsed.text,
    preBody,
    cover: parsed.cover,
    sections: parsed.sections.map((s) => ({ label: s.label, title: s.title, start: s.start, end: s.end, text: s.text, ...(s.page ? { page: s.page } : {}) })),
    definitions: parsed.definitions,
    stats: { chars: parsed.text.length, sections: parsed.sections.length, definitions: parsed.definitions.length, ...(extra.pages ? { pages: extra.pages } : {}) },
    title,
  };
}

export function parseHtml(html) {
  return finish(htmlToLinesDom(html));
}

export function parseText(text) {
  return finish(textToLines(text));
}

/** Read an uploaded file. onProgress(message) reports each stage. */
export async function parseFile(file, onProgress = () => {}) {
  const name = file.name.toLowerCase();
  if (file.size > 40 * 1024 * 1024) throw new Error('Files up to 40 MB are supported.');
  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    onProgress('Loading the PDF reader');
    const { readPdf } = await import('./pdf.js');
    const { pagesToLines } = await import('../../../src/pdf-lines.mjs');
    const pages = await readPdf(await file.arrayBuffer(), (i, n) => onProgress(`Reading page ${i} of ${n}`));
    const chars = pages.reduce((s, p) => s + p.items.reduce((t, it) => t + it.str.length, 0), 0);
    if (chars < 2000) throw new Error('This PDF has no text layer (it looks scanned). Text-based PDFs work; scanned ones need OCR first.');
    onProgress('Finding sections and defined terms');
    const { lines, linePages } = pagesToLines(pages);
    return { kind: 'pdf', doc: finish(lines, { linePages, pages: pages.length }) };
  }
  const text = await file.text();
  onProgress('Finding sections and defined terms');
  if (/\.(html?|xhtml)$/.test(name) || /<html|<body|<p[\s>]|<div[\s>]/i.test(text.slice(0, 5000))) return { kind: 'html', doc: parseHtml(text) };
  return { kind: 'text', doc: parseText(text) };
}

/** Plain-text first page, for showing what an upload is before it runs. */
export const firstPageText = (doc) => headText(doc.preBody || '').slice(0, 600);
