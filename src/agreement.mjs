// Parse an EDGAR credit agreement (HTML) into clean text, numbered sections and defined terms.
// No file or network access here, so the same code can run inside a workflow "Run Code" step.
import * as cheerio from 'cheerio';

const BLOCK_TAGS = ['p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'table', 'center', 'blockquote', 'pre'];

// Words that may stay lowercase inside a heading ("Limitation on Liens").
const SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'of', 'on', 'or', 'the', 'to',
  'under', 'upon', 'with', 'without', 'etc', 'vs', 'per', 'other', 'than', 'certain', 'its', 'their', 'not']);

/** HTML -> array of visual lines, with table cells joined by " | " and page-number lines dropped. */
export function htmlToLines(html) {
  const $ = cheerio.load(html);
  $('script,style').remove();
  $('br').replaceWith('\n');
  $('td,th').append(' | ');
  for (const t of BLOCK_TAGS) $(t).append('\n');
  const text = $.root().text().replace(/ /g, ' ');
  return text
    .split('\n')
    .map((l) => l.replace(/[ \t\r\f\v]+/g, ' ').replace(/^[\s|]+|[\s|]+$/g, '').trim())
    .filter((l) => l && !isPageMarker(l));
}

function isPageMarker(line) {
  return /^-?\s*\d{1,3}\s*-?$/.test(line) || /^[ivxlc]{1,6}$/i.test(line) || /^page \d{1,3}( of \d{1,3})?$/i.test(line);
}

/** Join lines into one string and remember where each line starts. */
export function flatten(lines) {
  const starts = [];
  let pos = 0;
  const parts = [];
  for (const l of lines) {
    starts.push(pos);
    parts.push(l);
    pos += l.length + 1;
  }
  return { text: parts.join(' '), lineStarts: starts };
}

const HEADING = /^(?:SECTION|Section)?\s*(\d{1,2})\.(\d{1,2})\.?\s+([A-Z[][^.]{1,140}?)\.(?=\s|$)/;

function looksLikeTitle(title) {
  const t = title.trim();
  if (t.startsWith('[')) return true; // "[Reserved]"
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 14) return false;
  const significant = words.filter((w) => !SMALL_WORDS.has(w.toLowerCase().replace(/[^a-z]/g, '')));
  if (significant.length === 0) return false;
  const capitalized = significant.filter((w) => /^[A-Z0-9"“(\[]/.test(w));
  return capitalized.length / significant.length >= 0.75;
}

/** Longest chain of candidates whose (article, section) numbers strictly increase. */
function longestIncreasingChain(cands) {
  const n = cands.length;
  const best = new Array(n).fill(1);
  const prev = new Array(n).fill(-1);
  const key = (c) => c.art * 1000 + c.sec;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      if (key(cands[j]) < key(cands[i]) && best[j] + 1 > best[i]) {
        best[i] = best[j] + 1;
        prev[i] = j;
      }
    }
  }
  let end = 0;
  for (let i = 1; i < n; i++) if (best[i] >= best[end]) end = i; // prefer the later chain on ties (body, not TOC)
  const chain = [];
  for (let i = end; i !== -1; i = prev[i]) chain.push(cands[i]);
  return chain.reverse();
}

/** Read "6.13 Title" entries from the table of contents (the text before the first body section). */
export function parseToc(preBodyText) {
  const re = /(?:SECTION|Section)?\s*\b(\d{1,2})\.(\d{1,2})\.?\s+([A-Z[][^|]*?)(?=\s+(?:\|\s*)?(?:\d{1,3}\s+)?(?:(?:SECTION|Section)\s+)?\d{1,2}\.\d{1,2}\b|\s+ARTICLE|\s+Article|\s+SECTION \d+\.?\s|\s+EXHIBITS?|\s+SCHEDULES?|$)/g;
  const toc = new Map();
  let m;
  while ((m = re.exec(preBodyText)) !== null) {
    const label = `${Number(m[1])}.${Number(m[2])}`;
    const title = m[3].replace(/\s*\|?\s*\d{1,3}$/, '').replace(/[\s|.]+$/, '').trim();
    if (!toc.has(label) && !/^(EX-|Exhibit)/i.test(title)) toc.set(label, { art: Number(m[1]), sec: Number(m[2]), title });
  }
  return toc;
}

const norm = (s) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();

/**
 * Some agreements drop the number from a body heading (the title is underlined but unnumbered).
 * For each section listed in the table of contents but missing from the chain, look for its title
 * at the start of a line between its neighbours and add it.
 */
function recoverFromToc(text, lineStarts, chain) {
  if (!chain.length) return;
  const toc = parseToc(text.slice(0, chain[0].pos));
  const have = new Set(chain.map((c) => `${c.art}.${c.sec}`));
  const key = (c) => c.art * 1000 + c.sec;
  for (const [label, entry] of toc) {
    if (have.has(label) || /^\[?reserved\]?$/i.test(entry.title.replace(/[[\]]/g, ''))) continue;
    const prev = [...chain].reverse().find((c) => key(c) < key(entry));
    const next = chain.find((c) => key(c) > key(entry));
    if (!prev) continue;
    const lo = prev.pos;
    const hi = next ? next.pos : text.length;
    const want = norm(entry.title);
    const hit = lineStarts.find((p) => p > lo && p < hi && norm(text.slice(p, p + want.length + 2)).startsWith(want) &&
      /^[.:]/.test(text.slice(p + want.length).trimStart().slice(0, 1) || '.'));
    if (hit !== undefined) {
      chain.push({ pos: hit, art: entry.art, sec: entry.sec, title: entry.title, headLen: entry.title.length + 1, recovered: true });
      have.add(label);
    }
  }
  chain.sort((a, b) => a.pos - b.pos);
}

/** Find numbered section headings in the flattened text. */
export function findSections(flat) {
  const { text, lineStarts } = flat;
  const cands = [];
  for (const start of lineStarts) {
    const m = HEADING.exec(text.slice(start, start + 220));
    if (!m) continue;
    if (!looksLikeTitle(m[3])) continue;
    cands.push({ pos: start, art: Number(m[1]), sec: Number(m[2]), title: m[3].trim().replace(/\s+/g, ' '), headLen: m[0].length });
  }
  // Drop table-of-contents entries: a heading followed almost immediately by another heading.
  const spaced = cands.filter((c, i) => {
    const next = cands[i + 1];
    return !next || next.pos - c.pos >= 100;
  });
  const chain = longestIncreasingChain(spaced);
  recoverFromToc(text, lineStarts, chain);
  // The body ends at the signature pages.
  const lastPos = chain.length ? chain[chain.length - 1].pos : 0;
  const sigIdx = (() => {
    const re = /IN WITNESS WHEREOF/g;
    re.lastIndex = lastPos;
    const m = re.exec(text);
    return m ? m.index : text.length;
  })();
  return chain.map((c, i) => {
    const end = i + 1 < chain.length ? chain[i + 1].pos : sigIdx;
    return {
      id: `${c.art}.${String(c.sec).padStart(2, '0')}`,
      label: `${c.art}.${c.sec}`,
      title: c.title,
      start: c.pos,
      end,
      text: text.slice(c.pos, end).trim(),
    };
  });
}

const DEF_START = /“([A-Z0-9][^”]{0,150})”\s*,?\s*(?=(?:when used|means|shall mean|has the meaning|have the meaning|shall have the meaning|has the meanings|refers to|as used|with respect to|, as to))/g;

/** Parse defined terms out of the definitions section (1.01 / 1.1). */
export function parseDefinitions(defSection) {
  if (!defSection) return [];
  const text = defSection.text;
  const starts = [];
  let m;
  DEF_START.lastIndex = 0;
  while ((m = DEF_START.exec(text)) !== null) {
    starts.push({ term: m[1].replace(/\s+/g, ' ').replace(/[,;:.]+$/, '').trim(), at: m.index });
  }
  return starts.map((s, i) => ({
    term: s.term,
    text: text.slice(s.at, i + 1 < starts.length ? starts[i + 1].at : text.length).trim(),
    section: defSection.label,
  }));
}

/** Full parse: lines -> flat text -> sections -> definitions. */
export function parseAgreement(html) {
  const lines = htmlToLines(html);
  const flat = flatten(lines);
  const sections = findSections(flat);
  const defSection = sections.find((s) => /defin/i.test(s.title)) || sections[0];
  const definitions = parseDefinitions(defSection);
  // Parties and date live on the title page and in the preamble just before Section 1.01.
  const s0 = sections.length ? sections[0].start : 6000;
  const titlePage = flat.text.slice(0, Math.min(2500, s0));
  const preamble = flat.text.slice(Math.max(2500, s0 - 4000), s0);
  const cover = preamble ? `${titlePage} … ${preamble}` : titlePage;
  return { text: flat.text, cover, sections, definitions };
}
