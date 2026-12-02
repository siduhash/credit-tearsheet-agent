// PDF text -> paragraph lines for the parser. Input is what pdf.js gives per page, reduced to
// { width, height, items: [{ str, x, y, w, h }] } (y grows upward, as in PDF). Pure, so it is testable in Node.
//
// A PDF has no paragraphs, only positioned runs of text. We rebuild visual rows, drop running headers,
// footers and page numbers, then join rows into paragraphs, so a heading such as
// "Section 6.13 Priming Financing/Liability Management Transactions." reads as one line even when it wraps.
import { isPageMarker } from './parse.mjs';

const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** One page's items -> visual rows, top to bottom: { text, y, x0, x1, size }. */
function pageRows(page) {
  const items = page.items.filter((it) => it.str && it.str.trim() !== '' || it.str === ' ');
  items.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const it of items) {
    const size = Math.max(4, it.h || 10);
    const row = rows.find((r) => Math.abs(r.y - it.y) <= Math.max(2, 0.45 * Math.min(size, r.size)));
    if (row) { row.items.push(it); row.size = Math.max(row.size, size); }
    else rows.push({ y: it.y, size, items: [it] });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map((r) => {
    r.items.sort((a, b) => a.x - b.x);
    let text = '';
    let prev = null;
    for (const it of r.items) {
      if (prev) {
        const gap = it.x - (prev.x + prev.w);
        if (gap > 2.5 * r.size) text += ' | ';
        else if (gap > 0.18 * r.size && !/\s$/.test(text) && !/^\s/.test(it.str)) text += ' ';
      }
      text += it.str;
      prev = it;
    }
    const x0 = r.items[0].x;
    const last = r.items[r.items.length - 1];
    return { text: text.replace(/\s+/g, ' ').trim(), y: r.y, x0, x1: last.x + last.w, size: r.size };
  }).filter((r) => r.text);
}

const START = /^(?:(?:SECTION|Section|ARTICLE|Article)\s+[\dIVXL]+|\d{1,2}\.\d{1,2}\.?\s|\([a-zA-Z0-9]{1,5}\)\s|(?:EXHIBIT|SCHEDULE|ANNEX|Exhibit|Schedule|Annex)\s+[A-Z0-9])/;
const ENDS = /[.:;]["”’)]?$/;

/**
 * @returns {{ lines: string[], linePages: number[] }} paragraphs in reading order, with the 1-based page each starts on.
 */
export function pagesToLines(pages) {
  const perPage = pages.map(pageRows);
  // Running headers and footers: the same text (digits ignored) in the top or bottom tenth of many pages.
  const key = (t) => t.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
  const atEdge = (r, pi) => { const h = pages[pi].height || 792; return r.y > 0.9 * h || r.y < 0.1 * h; };
  const counts = new Map();
  perPage.forEach((rows, pi) => {
    const edge = new Set(rows.filter((r) => atEdge(r, pi)).map((r) => key(r.text)));
    for (const k of edge) counts.set(k, (counts.get(k) || 0) + 1);
  });
  const running = new Set(pages.length >= 4 ? [...counts].filter(([, n]) => n >= Math.max(3, 0.4 * pages.length)).map(([k]) => k) : []);

  const lines = [];
  const linePages = [];
  let cur = null;
  let prev = null;
  perPage.forEach((rows, pi) => {
    const kept = rows.filter((r) => !(isPageMarker(r.text) || (atEdge(r, pi) && running.has(key(r.text)))));
    const gaps = [];
    for (let i = 1; i < kept.length; i++) gaps.push(kept[i - 1].y - kept[i].y);
    const lineGap = median(gaps.filter((g) => g > 0)) || 12;
    const left = median(kept.map((r) => r.x0));
    const width = median(kept.map((r) => r.x1 - r.x0));
    kept.forEach((r, i) => {
      const samePage = prev && prev.page === pi;
      const gap = samePage ? prev.y - r.y : 0;
      const newPara = !cur
        || START.test(r.text)
        || (samePage && gap > 1.6 * lineGap)
        || (ENDS.test(cur.text) && (prev.short || r.x0 > left + 12 || !samePage))
        || (!samePage && ENDS.test(cur.text));
      if (newPara) {
        if (cur) { lines.push(cur.text); linePages.push(cur.page + 1); }
        cur = { text: r.text, page: pi };
      } else {
        cur.text = /[a-z]-$/.test(cur.text) && /^[a-z]/.test(r.text) ? cur.text + r.text : `${cur.text} ${r.text}`;
      }
      prev = { y: r.y, page: pi, short: r.x1 - r.x0 < 0.6 * width };
      if (i === kept.length - 1) prev.y = -Infinity;
    });
  });
  if (cur) { lines.push(cur.text); linePages.push(cur.page + 1); }
  return { lines, linePages };
}
